import { quickManualCode } from "../public/field/quick-sampling-schema.mjs";
import { UUID } from "../public/field/model.mjs";
const labelDatabases=new WeakMap();
export async function ensureLabels(db) {
  if (!labelDatabases.has(db)) labelDatabases.set(db,(async()=>{
    await db.prepare(`CREATE TABLE IF NOT EXISTS survey_labels (
      serial INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT NOT NULL UNIQUE,account TEXT NOT NULL,
      reservation_id TEXT NOT NULL,ordinal INTEGER NOT NULL,team TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '未绑定',sample_id TEXT,reason TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,
      UNIQUE(account,reservation_id,ordinal),UNIQUE(account,sample_id)
    )`).bind().run();
    await db.prepare(`CREATE TABLE IF NOT EXISTS survey_label_reservations (
      account TEXT NOT NULL,operation TEXT NOT NULL,requested INTEGER NOT NULL,team TEXT NOT NULL,created_at TEXT NOT NULL,
      PRIMARY KEY(account,operation)
    )`).bind().run();
    await createFormalLabelSchema(db);
    for (const event of ["INSERT","UPDATE"]) await db.prepare(`CREATE TRIGGER IF NOT EXISTS survey_sample_label_${event.toLowerCase()}
      BEFORE ${event} ON survey_records WHEN NEW.kind='sample' AND json_extract(NEW.payload,'$.labelId') IS NOT NULL
      BEGIN SELECT CASE WHEN NOT EXISTS(
        SELECT 1 FROM survey_labels l WHERE l.id=json_extract(NEW.payload,'$.labelId') AND l.account=NEW.account
        AND l.sample_id=NEW.id AND l.serial=json_extract(NEW.payload,'$.serial') AND l.status!='作废'
      ) THEN RAISE(ABORT,'label_binding_invalid') END; END`).bind().run();
  })().catch(error=>{labelDatabases.delete(db);throw error;}));
  await labelDatabases.get(db);
}

export async function reserveLabels(db,account,body) {
  if (!UUID.test(body?.operation) || !Number.isInteger(body.count) || body.count<1 || body.count>500 || typeof body.team!=="string" || !body.team.trim() || body.team.length>160) return {status:422,error:"每批预分配1至500个标签，须填写调查小组。"};
  await ensureLabels(db);
  if(await formalPolicyActive(db)) {
    const old=await db.prepare("SELECT requested,team FROM survey_label_reservations WHERE account=? AND operation=?").bind(account,body.operation).first();
    if(!old)return {status:409,error:"正式编号限0001–3800，禁止追加或自动扩大编号。"};
    if(old.requested!==body.count||old.team!==body.team)return {status:409,error:"旧预分配操作参数不匹配。"};
    const labels=await db.prepare("SELECT * FROM survey_labels WHERE account=? AND reservation_id=? AND serial BETWEEN 1 AND 3800 AND status!='已删除' ORDER BY ordinal").bind(account,body.operation).all();
    return {status:200,labels:labels.results,reservation:body.operation,legacyRangeRetired:true};
  }
  const now=new Date().toISOString(),operation=body.operation;
  const prior=await db.prepare("SELECT requested,team FROM survey_label_reservations WHERE account=? AND operation=?").bind(account,operation).first();
  if (prior && (prior.requested!==body.count || prior.team!==body.team)) return {status:409,error:"该预分配操作已使用，请核对原批次。"};
  if (!prior) await db.batch([
    db.prepare("INSERT OR IGNORE INTO survey_label_reservations (account,operation,requested,team,created_at) VALUES (?,?,?,?,?)").bind(account,operation,body.count,body.team,now),
    db.prepare(`INSERT INTO survey_labels (id,account,reservation_id,ordinal,team,created_at)
      SELECT j.value,?,?,CAST(j.key AS INTEGER),?,? FROM json_each(?) j
      WHERE EXISTS (SELECT 1 FROM survey_label_reservations WHERE account=? AND operation=? AND requested=? AND team=?)
      AND NOT EXISTS (SELECT 1 FROM survey_labels l WHERE l.account=? AND l.reservation_id=? AND l.ordinal=CAST(j.key AS INTEGER))
      ORDER BY CAST(j.key AS INTEGER)
    `).bind(account,operation,body.team,now,JSON.stringify(Array.from({length:body.count},()=>crypto.randomUUID())),account,operation,body.count,body.team,account,operation)
  ]);
  const reservation=await db.prepare("SELECT requested,team FROM survey_label_reservations WHERE account=? AND operation=?").bind(account,operation).first();
  if (reservation.requested!==body.count || reservation.team!==body.team) return {status:409,error:"预分配操作参数冲突，请重新读取原批次。"};
  const result=await db.prepare("SELECT * FROM survey_labels WHERE account=? AND reservation_id=? ORDER BY ordinal").bind(account,operation).all();
  return {status:200,labels:result.results,reservation:operation};
}

export async function ensureLabelRange(db,account,body) {
  const target=4000;
  if(typeof account!=="string"||!account.trim()||!UUID.test(body?.operation)||body.target!=null&&body.target!==target||typeof body.team!=="string"||!body.team.trim()||body.team.length>160)return {status:422,error:"连续预编号固定为0001至4000，须提供有效操作标识和调查小组。"};
  await ensureLabels(db);
  if(await formalPolicyActive(db)) {
    const labels=await db.prepare("SELECT * FROM survey_labels WHERE account=? AND serial BETWEEN 1 AND 3800 AND status!='已删除' ORDER BY serial").bind(account).all();
    return {status:200,labels:labels.results,range:{from:1,to:3800},legacyRangeRetired:true,sampleRecordsCreated:0,message:"旧4000范围已作废；仅返回正式3800范围，不追加编号。"};
  }
  const operation="range:"+body.operation,team=body.team.trim(),now=new Date().toISOString();
  const prior=await db.prepare("SELECT requested,team FROM survey_label_reservations WHERE account=? AND operation=?").bind(account,operation).first();
  if(prior&&(prior.requested!==target||prior.team!==team))return {status:409,error:"该连续预编号操作已使用，请沿用原参数。"};
  const existing=await db.prepare("SELECT serial,account FROM survey_labels WHERE serial BETWEEN 1 AND ? ORDER BY serial").bind(target).all();
  if(existing.results.some(label=>label.account!==account))return {status:409,error:"0001至4000中存在其他账号的永久标签，已停止整批补号；不会更改原UUID或归属。"};
  const occupied=new Set(existing.results.map(label=>label.serial));
  const missing=Array.from({length:target},(_,index)=>index+1).filter(serial=>!occupied.has(serial)).map(serial=>({serial,id:crypto.randomUUID()}));
  await db.batch([
    db.prepare(`INSERT OR IGNORE INTO survey_label_reservations(account,operation,requested,team,created_at)
      SELECT ?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM survey_labels WHERE serial BETWEEN 1 AND ? AND account!=?)`
    ).bind(account,operation,target,team,now,target,account),
    db.prepare(`INSERT INTO survey_labels(serial,id,account,reservation_id,ordinal,team,created_at)
      SELECT CAST(json_extract(j.value,'$.serial') AS INTEGER),json_extract(j.value,'$.id'),?,?,CAST(json_extract(j.value,'$.serial') AS INTEGER)-1,?,?
      FROM json_each(?) j
      WHERE EXISTS(SELECT 1 FROM survey_label_reservations WHERE account=? AND operation=? AND requested=? AND team=?)
      AND NOT EXISTS(SELECT 1 FROM survey_labels WHERE serial BETWEEN 1 AND ? AND account!=?)
      AND NOT EXISTS(SELECT 1 FROM survey_labels WHERE serial=CAST(json_extract(j.value,'$.serial') AS INTEGER))
      ORDER BY CAST(json_extract(j.value,'$.serial') AS INTEGER)`
    ).bind(account,operation,team,now,JSON.stringify(missing),account,operation,target,team,target,account)
  ]);
  const reserved=await db.prepare("SELECT requested,team FROM survey_label_reservations WHERE account=? AND operation=?").bind(account,operation).first();
  const result=await db.prepare("SELECT * FROM survey_labels WHERE serial BETWEEN 1 AND ? ORDER BY serial").bind(target).all();
  if(result.results.some(label=>label.account!==account))return {status:409,error:"区间刚被其他账号占用，整批补号已停止；原标签归属和绑定保持不变。"};
  if(!reserved||reserved.requested!==target||reserved.team!==team)return {status:409,error:"连续预编号操作参数冲突，请重新核对原请求。"};
  if(result.results.length!==target||result.results.some((label,index)=>label.serial!==index+1))return {status:409,error:"实际永久标签区间不完整，请刷新后重试原操作。"};
  return {status:200,labels:result.results,reservation:body.operation,range:{from:1,to:target},sampleRecordsCreated:0};
}

export async function readLabels(db,account,url) {
  await ensureLabels(db);
  if(url.searchParams.has("code")||url.searchParams.has("serial")||url.searchParams.has("id")) {
    const serial=url.searchParams.get("serial"),result=await lookupLabel(db,account,{id:url.searchParams.get("id"),code:url.searchParams.get("code")||(serial&&/^\d{1,4}$/.test(serial)?String(Number(serial)).padStart(4,"0"):serial),team:url.searchParams.get("team")});
    return {...result,labels:result.label?[result.label]:[],next:null};
  }
  const after=Number(url.searchParams.get("after")||0),limit=Number(url.searchParams.get("limit")||500);
  if (!Number.isSafeInteger(after) || after<0 || !Number.isInteger(limit) || limit<1 || limit>500) return {status:422,error:"标签读取范围无效。"};
  const formal=await formalPolicyActive(db),result=await db.prepare("SELECT * FROM survey_labels WHERE account=? AND serial>?"+(formal?" AND serial<=3800 AND status!='已删除'":"")+" ORDER BY serial LIMIT ?").bind(account,after,limit+1).all();
  const labels=result.results.slice(0,limit);
  return {status:200,labels,next:result.results.length>limit?labels.at(-1).serial:null};
}

export async function labelForSample(db,account,id,data,previous) {
  await ensureLabels(db);
  const prior=previous?JSON.parse(previous.payload):{};
  if(prior.numberingMode==="manual-3600"&&data.numberingMode!=="manual-3600")return {error:"已有手填编号样品须保留其编号方式。"};
  if(data.numberingMode==="manual-3600") {
    const code=quickManualCode(data.code);
    if(!code||code!==data.code||data.serial!==Number(code)||data.labelConfirmation!=="已核对手填编号"||!data.samplingSlotId||!data.eventId)return {error:"手填编号须为1–3600，并关联本次实际采样位置、核对编号。"};
    if(data.labelId||prior.labelId||previous&&(prior.numberingMode!=="manual-3600"||prior.code!==code||prior.serial!==Number(code)))return {error:"已有样品编号与永久标签不可更换或改挂。"};
    const duplicate=await db.prepare("SELECT id FROM survey_records WHERE account=? AND kind='sample' AND id!=? AND length(trim(code_key)) BETWEEN 1 AND 4 AND trim(code_key) NOT GLOB '*[^0-9]*' AND CAST(code_key AS INTEGER)=? LIMIT 1").bind(account,id,Number(code)).first();
    if(duplicate)return {error:"样品编号重复："+code+"，请核对已有样品。"};
    const manual={...data,code,serial:Number(code)};delete manual.labelId;return {data:manual};
  }
  if(previous&&!prior.labelId&&!data.labelId) {
    if(data.serial&&data.serial!==prior.serial)return {error:"历史样品不能手工伪造标签流水。"};
    const legacy={...data,code:prior.code};delete legacy.labelId;if(!prior.serial)delete legacy.serial;
    return {data:legacy};
  }
  if(await formalPolicyActive(db))return formalLabelForSample(db,account,id,data,prior);
  if (prior.labelId && data.labelId && prior.labelId!==data.labelId) return {error:"样品已绑定永久标签，不能更换其唯一标识。"};
  const labelId=data.labelId||prior.labelId||id;
  if (!UUID.test(labelId)) return {error:"标签标识无效。"};
  let label=await db.prepare("SELECT * FROM survey_labels WHERE id=?").bind(labelId).first();
  if (!label) {
    if (data.labelId && data.labelId!==id) return {error:"该预编号尚未在服务器预分配，请联网获取本调查小组的标签。"};
    await db.prepare(`INSERT INTO survey_labels (id,account,reservation_id,ordinal,team,created_at)
      SELECT ?,?,?,0,'',? WHERE NOT EXISTS(SELECT 1 FROM survey_labels WHERE id=?)`).bind(labelId,account,"auto:"+id,new Date().toISOString(),labelId).run();
    label=await db.prepare("SELECT * FROM survey_labels WHERE id=?").bind(labelId).first();
  }
  if (label.account!==account || label.status==="作废" || (label.sample_id && label.sample_id!==id)) return {error:"该标签已绑定、已作废或不属于当前账号。"};
  if (data.serial && data.serial!==label.serial) return {error:"流水序号须与服务器预分配标签一致，不能手动改号。"};
  return {label,data:{...data,labelId:label.id,serial:label.serial}};
}

export function bindSampleLabel(db,account,id,label) {
  return db.prepare(`UPDATE survey_labels SET sample_id=?,status=CASE WHEN sample_id IS NULL THEN '已绑定' ELSE status END
    WHERE id=? AND account=? AND status NOT IN ('作废','已删除','停用') AND (sample_id IS NULL OR sample_id=?)
    AND (NOT EXISTS(SELECT 1 FROM survey_label_policies WHERE target=3800) OR serial BETWEEN 1 AND 3800 OR sample_id=?)`).bind(id,label.id,account,id,id);
}

export const LABEL_FORMAL_LIMIT=3800;
export const LABEL_CONFIRMATION="已核对实体标签";
const labelText=value=>typeof value==="string"&&!!value.trim();
const formalCode=serial=>String(serial).padStart(4,"0");
const formalSerial=code=>typeof code==="string"&&/^\d{4}$/.test(code)&&Number(code)>=1&&Number(code)<=3800?Number(code):null;
const labelActionValid=body=>UUID.test(body?.operation||"")&&labelText(body.team)&&body.team.length<=160&&labelText(body.actor)&&body.actor.length<=160&&labelText(body.reason)&&body.reason.length<=2000;
async function formalPolicyActive(db){return !!await db.prepare("SELECT account FROM survey_label_policies WHERE target=3800 LIMIT 1").bind().first();}
export async function formalLabelPolicyActive(db){await ensureLabels(db);return formalPolicyActive(db);}
async function createFormalLabelSchema(db) {
  for(const sql of [
    `CREATE TABLE IF NOT EXISTS survey_label_policies(account TEXT PRIMARY KEY,target INTEGER NOT NULL,operation TEXT NOT NULL,actor TEXT NOT NULL,reason TEXT NOT NULL,applied_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS survey_label_actions(account TEXT NOT NULL,operation TEXT NOT NULL,action TEXT NOT NULL,team TEXT NOT NULL,first_serial INTEGER NOT NULL,last_serial INTEGER NOT NULL,actor TEXT NOT NULL,reason TEXT NOT NULL,occurred_at TEXT NOT NULL,PRIMARY KEY(account,operation))`,
    `CREATE TABLE IF NOT EXISTS survey_label_tombstones(account TEXT NOT NULL,label_id TEXT NOT NULL,serial INTEGER NOT NULL,operation TEXT NOT NULL,prior_status TEXT NOT NULL,prior_reason TEXT NOT NULL,deleted_at TEXT NOT NULL,reason TEXT NOT NULL,actor TEXT NOT NULL,PRIMARY KEY(account,label_id))`,
    `CREATE TABLE IF NOT EXISTS survey_label_team_ranges(account TEXT NOT NULL,operation TEXT NOT NULL,team TEXT NOT NULL,first_serial INTEGER NOT NULL,last_serial INTEGER NOT NULL,actor TEXT NOT NULL,reason TEXT NOT NULL,assigned_at TEXT NOT NULL,PRIMARY KEY(account,operation))`
  ])await db.prepare(sql).bind().run();
  await db.prepare(`CREATE TRIGGER IF NOT EXISTS formal_label_registry_guard BEFORE INSERT ON survey_labels
    WHEN EXISTS(SELECT 1 FROM survey_label_policies WHERE target=3800) AND (NEW.serial<1 OR NEW.serial>3800)
    BEGIN SELECT RAISE(ABORT,'formal_label_range_invalid'); END`).bind().run();
  const formal=`EXISTS(SELECT 1 FROM survey_labels l WHERE l.account=NEW.account AND l.id=json_extract(NEW.payload,'$.labelId') AND l.sample_id=NEW.id
    AND l.serial=json_extract(NEW.payload,'$.serial') AND l.serial BETWEEN 1 AND 3800 AND l.status='已绑定'
    AND json_extract(NEW.payload,'$.samplingTeam')=l.team AND json_extract(NEW.payload,'$.labelConfirmation')='已核对实体标签'
    AND EXISTS(SELECT 1 FROM survey_label_team_ranges g WHERE g.account=l.account AND g.team=l.team AND l.serial BETWEEN g.first_serial AND g.last_serial))`;
  const manual=`json_extract(NEW.payload,'$.numberingMode')='manual-3600' AND json_type(NEW.payload,'$.serial')='integer' AND json_extract(NEW.payload,'$.serial') BETWEEN 1 AND 3600 AND json_extract(NEW.payload,'$.code')=printf('%04d',json_extract(NEW.payload,'$.serial')) AND coalesce(json_extract(NEW.payload,'$.labelId'),'')='' AND length(coalesce(json_extract(NEW.payload,'$.samplingSlotId'),''))=36 AND json_extract(NEW.payload,'$.labelConfirmation')='已核对手填编号'`;
  for(const event of ["INSERT","UPDATE"])await db.prepare(`CREATE TRIGGER IF NOT EXISTS manual_sample_range_${event.toLowerCase()} BEFORE ${event} ON survey_records WHEN NEW.kind='sample' AND json_extract(NEW.payload,'$.numberingMode')='manual-3600' BEGIN SELECT CASE WHEN NOT coalesce((${manual}),0) THEN RAISE(ABORT,'manual_sample_number_invalid') END; END`).bind().run();
  await db.prepare("DROP TRIGGER IF EXISTS formal_label_insert_guard").bind().run();
  await db.prepare(`CREATE TRIGGER IF NOT EXISTS formal_label_insert_guard_v2 BEFORE INSERT ON survey_records WHEN NEW.kind='sample' AND EXISTS(SELECT 1 FROM survey_label_policies WHERE target=3800)
    BEGIN SELECT CASE WHEN NOT (
      coalesce((${manual}),0) OR EXISTS(SELECT 1 FROM survey_records r WHERE r.account=NEW.account AND r.kind='sample' AND r.id=NEW.id
        AND json_extract(r.payload,'$.code')=json_extract(NEW.payload,'$.code')
        AND coalesce(json_extract(r.payload,'$.labelId'),'')=coalesce(json_extract(NEW.payload,'$.labelId'),'')
        AND coalesce(json_extract(r.payload,'$.serial'),0)=coalesce(json_extract(NEW.payload,'$.serial'),0)) OR
      (${formal} AND (json_extract(NEW.payload,'$.code')=printf('%04d',json_extract(NEW.payload,'$.serial')) OR
        EXISTS(SELECT 1 FROM survey_records r WHERE r.account=NEW.account AND r.kind='sample' AND r.id=NEW.id AND json_extract(r.payload,'$.code')=json_extract(NEW.payload,'$.code'))))
    ) THEN RAISE(ABORT,'label_binding_invalid') END; END`).bind().run();
  await db.prepare(`CREATE TRIGGER IF NOT EXISTS formal_label_update_guard BEFORE UPDATE ON survey_records WHEN NEW.kind='sample' AND EXISTS(SELECT 1 FROM survey_label_policies WHERE target=3800)
    BEGIN SELECT CASE WHEN json_extract(NEW.payload,'$.code')!=json_extract(OLD.payload,'$.code') OR (
      coalesce(json_extract(OLD.payload,'$.labelId'),'')!='' AND coalesce(json_extract(OLD.payload,'$.labelId'),'')!=coalesce(json_extract(NEW.payload,'$.labelId'),''))
      THEN RAISE(ABORT,'label_binding_invalid') END; END`).bind().run();
}

export async function ensureFormalLabelRange(db,account,body) {
  if(!labelText(account)||!labelActionValid(body)||body.confirm!==true||body.target!=null&&body.target!==3800)return {status:422,error:"应用0001–3800政策需有效操作、具名人员、原因及明确确认。"};
  await ensureLabels(db);
  const prior=await db.prepare("SELECT * FROM survey_label_actions WHERE account=? AND operation=?").bind(account,body.operation).first(),team=body.team.trim(),reason=body.reason.trim();
  if(prior&&(prior.action!=="formal3800"||prior.team!==team||prior.reason!==reason))return {status:409,error:"该政策操作标识已用于不同参数。"};
  const existing=await db.prepare("SELECT serial,account FROM survey_labels WHERE serial BETWEEN 1 AND 3800").bind().all();
  if(existing.results.some(row=>row.account!==account))return {status:409,error:"正式区间存在其他账号标签，未应用政策或删除任何标签。"};
  const now=new Date().toISOString(),occupied=new Set(existing.results.map(row=>row.serial)),missing=Array.from({length:3800},(_,i)=>i+1).filter(serial=>!occupied.has(serial)).map(serial=>({serial,id:crypto.randomUUID()}));
  const gate="EXISTS(SELECT 1 FROM survey_label_actions WHERE account=? AND operation=? AND action='formal3800' AND team=? AND reason=?) AND NOT EXISTS(SELECT 1 FROM survey_labels WHERE serial BETWEEN 1 AND 3800 AND account!=?)",args=[account,body.operation,team,reason,account];
  await db.batch([
    db.prepare(`INSERT OR IGNORE INTO survey_label_actions(account,operation,action,team,first_serial,last_serial,actor,reason,occurred_at)
      SELECT ?,?,'formal3800',?,1,3800,?,?,? WHERE NOT EXISTS(SELECT 1 FROM survey_labels WHERE serial BETWEEN 1 AND 3800 AND account!=?)`).bind(account,body.operation,team,body.actor.trim(),reason,now,account),
    db.prepare(`INSERT OR IGNORE INTO survey_label_policies(account,target,operation,actor,reason,applied_at) SELECT ?,3800,?,?,?,? WHERE ${gate}`).bind(account,body.operation,body.actor.trim(),reason,now,...args),
    db.prepare(`INSERT INTO survey_labels(serial,id,account,reservation_id,ordinal,team,created_at)
      SELECT CAST(json_extract(j.value,'$.serial') AS INTEGER),json_extract(j.value,'$.id'),?,?,CAST(json_extract(j.value,'$.serial') AS INTEGER)-1,?,? FROM json_each(?) j
      WHERE ${gate} AND NOT EXISTS(SELECT 1 FROM survey_labels WHERE serial=CAST(json_extract(j.value,'$.serial') AS INTEGER)) ORDER BY CAST(json_extract(j.value,'$.serial') AS INTEGER)`
    ).bind(account,"formal:"+body.operation,team,now,JSON.stringify(missing),...args),
    db.prepare(`INSERT OR IGNORE INTO survey_label_tombstones(account,label_id,serial,operation,prior_status,prior_reason,deleted_at,reason,actor)
      SELECT account,id,serial,?,status,reason,?,?,? FROM survey_labels WHERE account=? AND serial>3800 AND sample_id IS NULL AND status!='已删除' AND ${gate}`).bind(body.operation,now,reason,body.actor.trim(),account,...args),
    db.prepare(`UPDATE survey_labels SET status='已删除' WHERE account=? AND serial>3800 AND sample_id IS NULL AND status!='已删除' AND ${gate}`).bind(account,...args)
  ]);
  const rows=await db.prepare("SELECT * FROM survey_labels WHERE serial BETWEEN 1 AND 3800 ORDER BY serial").bind().all();
  if(rows.results.length!==3800||rows.results.some((row,i)=>row.serial!==i+1||row.account!==account))return {status:409,error:"正式区间发生账号冲突，未执行部分补号，请重新核对。"};
  const policy=await db.prepare("SELECT * FROM survey_label_policies WHERE account=?").bind(account).first();if(!policy)return {status:409,error:"政策未应用，请核对原操作。"};
  const deleted=await db.prepare("SELECT COUNT(*) AS total FROM survey_label_tombstones WHERE account=?").bind(account).first();
  return {status:200,labels:rows.results,range:{from:1,to:3800},policy,deletedLabels:Number(deleted.total),sampleRecordsCreated:0};
}

export async function assignLabelTeamRange(db,account,body) {
  if(!labelActionValid(body)||!Number.isInteger(body.from)||!Number.isInteger(body.to)||body.from<1||body.to>3800||body.from>body.to)return {status:422,error:"队伍区间需在0001–3800内，并填写具名人员及分配原因。"};
  await ensureLabels(db);const team=body.team.trim(),reason=body.reason.trim(),now=new Date().toISOString();if(!await formalPolicyActive(db))return {status:409,error:"请先显式应用正式编号政策。"};
  const prior=await db.prepare("SELECT * FROM survey_label_team_ranges WHERE account=? AND operation=?").bind(account,body.operation).first();
  if(prior&&[prior.team!==team,prior.first_serial!==body.from,prior.last_serial!==body.to,prior.reason!==reason].some(Boolean))return {status:409,error:"区间操作已使用，请沿用原参数。"};
  const conflict="EXISTS(SELECT 1 FROM survey_label_team_ranges WHERE account=? AND team!=? AND first_serial<=? AND last_serial>=?) OR EXISTS(SELECT 1 FROM survey_labels WHERE serial BETWEEN ? AND ? AND (account!=? OR team NOT IN ('','项目预编号',?)))",args=[account,team,body.to,body.from,body.from,body.to,account,team];
  if((await db.prepare("SELECT "+conflict+" AS blocked").bind(...args).first()).blocked)return {status:409,error:"区间包含其他账号或队伍标签，未更改任何归属。"};
  await db.batch([
    db.prepare(`INSERT OR IGNORE INTO survey_label_team_ranges(account,operation,team,first_serial,last_serial,actor,reason,assigned_at)
      SELECT ?,?,?,?,?,?,?,? WHERE NOT (${conflict})`).bind(account,body.operation,team,body.from,body.to,body.actor.trim(),reason,now,...args),
    db.prepare(`UPDATE survey_labels SET team=? WHERE account=? AND serial BETWEEN ? AND ? AND sample_id IS NULL AND status='未绑定' AND team IN ('','项目预编号',?)
      AND EXISTS(SELECT 1 FROM survey_label_team_ranges WHERE account=? AND operation=? AND team=? AND first_serial=? AND last_serial=?) AND NOT (${conflict})`
    ).bind(team,account,body.from,body.to,team,account,body.operation,team,body.from,body.to,...args)
  ]);
  const saved=await db.prepare("SELECT * FROM survey_label_team_ranges WHERE account=? AND operation=?").bind(account,body.operation).first();if(!saved)return {status:409,error:"区间刚被其他队伍占用，未部分分配。"};
  return {status:200,assignment:saved,message:"已登记同账号队伍范围；未扩大跨账号项目数据权限。"};
}
async function labelAvailability(db,account,label,team) {
  if(label.serial>3800||['已删除','停用'].includes(label.status))return {available:false,reason:"已删除或超出正式范围"};
  if(label.sample_id||label.status!=="未绑定")return {available:false,reason:"已绑定或已作废，不能复用"};
  const grant=await db.prepare("SELECT operation FROM survey_label_team_ranges WHERE account=? AND team=? AND ? BETWEEN first_serial AND last_serial LIMIT 1").bind(account,team||"",label.serial).first();
  return grant&&label.team===team?{available:true,reason:"待核对实体标签"}:{available:false,reason:"未分配给当前采样队伍"};
}
export async function lookupLabel(db,account,{id,code,team}={}) {
  await ensureLabels(db);let label;
  if(id){if(!UUID.test(id))return {status:422,error:"标签标识无效。"};label=await db.prepare("SELECT * FROM survey_labels WHERE account=? AND id=?").bind(account,id).first();}
  else {if(typeof code!=="string"||!/^\d{4}$/.test(code)||Number(code)<1)return {status:422,error:"请输入保留前导零的四位编号。"};label=await db.prepare("SELECT * FROM survey_labels WHERE account=? AND serial=?").bind(account,Number(code)).first();}
  if(!label)return {status:404,error:"未找到本账号的实际标签。"};
  if(await formalPolicyActive(db)&&(label.serial>3800||['已删除','停用'].includes(label.status)))return {status:410,error:"此旧标签已删除或超出正式0001–3800范围，不能新绑定。",code:formalCode(label.serial),deleted:true};
  return {status:200,label,code:formalCode(label.serial),...await labelAvailability(db,account,label,team)};
}
export async function suggestConsecutiveLabels(db,account,{start,team}={}) {
  const first=formalSerial(start);if(!first||first+2>3800||!labelText(team))return {status:422,error:"连续预填需真实队伍及0001–3798的四位起始编号。"};
  const suggestions=[];for(let serial=first;serial<first+3;serial++)suggestions.push(await lookupLabel(db,account,{code:formalCode(serial),team}));
  return {status:200,suggestions,requiresConfirmation:true,message:"仅预填候选，须逐一核对实体标签；可使用非连续编号，尚未绑定。"};
}
async function formalLabelForSample(db,account,id,data,prior) {
  if(prior.code&&data.code!==prior.code&&!String(data.code||"").startsWith("TEMP-"))return {error:"历史样品原业务编号必须保留。"};
  if(prior.labelId&&data.labelId&&prior.labelId!==data.labelId)return {error:"正式绑定标签不可修改或复用。"};
  let label;
  const labelId=data.labelId||prior.labelId;
  if(labelId){if(!UUID.test(labelId))return {error:"标签标识无效。"};label=await db.prepare("SELECT * FROM survey_labels WHERE account=? AND id=?").bind(account,labelId).first();}
  else {const serial=formalSerial(data.code);if(!serial)return {error:"请选择或输入已预分配的0001–3800实体标签，禁止自动追加编号。"};label=await db.prepare("SELECT * FROM survey_labels WHERE account=? AND serial=?").bind(account,serial).first();}
  if(!label)return {error:"未找到本账号已预分配正式标签。"};if(data.serial&&data.serial!==label.serial)return {error:"编号与实际标签流水不一致。"};
  if(prior.labelId===label.id&&label.sample_id===id)return {label,data:{...data,code:prior.code,labelId:label.id,serial:label.serial,samplingTeam:prior.samplingTeam||label.team,labelConfirmation:prior.labelConfirmation||data.labelConfirmation}};
  if(!String(data.code||"").startsWith("TEMP-")&&(!formalSerial(data.code)||Number(data.code)!==label.serial))return {error:"手工编号须在0001–3800内并与实体标签一致。"};
  if(data.labelConfirmation!==LABEL_CONFIRMATION)return {error:"必须明确核对实体标签后才能正式绑定。"};
  const available=await labelAvailability(db,account,label,data.samplingTeam);if(!available.available)return {error:available.reason};
  return {label,data:{...data,code:prior.code||formalCode(label.serial),labelId:label.id,serial:label.serial,samplingTeam:label.team}};
}
export async function exportLabelBackup(db,account) {
  await ensureLabels(db);
  const tables=["survey_labels","survey_label_reservations","survey_label_policies","survey_label_tombstones","survey_label_team_ranges","survey_label_actions"];
  const pages=await db.batch(tables.map(table=>db.prepare("SELECT * FROM "+table+" WHERE account=? ORDER BY "+(table==="survey_labels"?"serial":table==="survey_label_tombstones"?"serial":"operation")).bind(account)));
  if(pages.some(page=>!Array.isArray(page.results)))throw new Error("数据库未返回完整标签备份结果。");
  return {format:"wuyishan-label-backup-v1",account,exportedAt:new Date().toISOString(),formalPolicyActive:await formalPolicyActive(db),includesAttachments:false,tables:Object.fromEntries(tables.map((table,index)=>[table,pages[index].results]))};
}
