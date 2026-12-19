import { PLAN_IDENTITIES } from "../public/field/plan-identities.mjs";
import { MICROBE_FIELDS, MICROBE_PAIRED_CODES, microbePairingSpec, validateMicrobeRecord } from "../public/field/microbe-schema.mjs";
import { INVENTORY_FIELDS, validateInventoryCollection } from "../public/field/inventory-schema.mjs";
import { QUICK_FIELDS, validateQuickLinks } from "../public/field/quick-sampling-schema.mjs";
import { formalLabelPolicyActive } from "./labels.mjs";
const readyDatabases=new WeakMap(),plannedIds=new Map(PLAN_IDENTITIES.map(row=>[row.id,row])),plannedKeys=new Map(PLAN_IDENTITIES.map(row=>[row.data.plannedId,row]));
const temporary=code=>typeof code==="string"&&code.startsWith("TEMP-");
const parentKinds={pointId:"point",visitId:"monitoringVisit",observationId:"monitorObservation",samplingGroupId:"samplingGroup",pairingGroupId:"pairingGroup",samplingBodyId:"samplingBody",parameterVersionId:"projectParameter",eventId:"samplingEvent",samplingSlotId:"samplingSlot",sampleId:"sample",gpsWaypointId:"gpsWaypoint"};
const identityFields={samplingGroup:["targetReplicates","pointId","visitId","pairingGroupId","sampleTypeCode","sampleType","eventId"],pairingGroup:["pairingScheme","pointId","visitId","observationId","eventId"],samplingBody:["pointId","pairingGroupId","observationId","bodyOrdinal","eventId"],sample:["pointId","samplingGroupId","pairingGroupId","samplingBodyId","sampleTypeCode","replicate","eventId","samplingSlotId"]};
const rowRecord=row=>({id:row.id,kind:row.kind,data:JSON.parse(row.payload)});
const equal=(a,b)=>String(a??"")===String(b??"");

export async function ensureBusinessConstraints(db) {
  if(!readyDatabases.has(db))readyDatabases.set(db,(async()=>{
    await db.prepare(`CREATE TABLE IF NOT EXISTS survey_business_codes (
      id TEXT PRIMARY KEY,account TEXT NOT NULL,kind TEXT NOT NULL,parent_id TEXT NOT NULL,scope_key TEXT NOT NULL,ordinal INTEGER NOT NULL,
      UNIQUE(account,kind,parent_id,scope_key,ordinal)
    )`).bind().run();
    await db.prepare("DROP INDEX IF EXISTS microbe_original_slot").bind().run();
    for(const [name,expression,condition] of [
      ["inventory_active_well","account,json_extract(payload,'$.boxId'),upper(json_extract(payload,'$.wellCode'))","kind='inventoryPlacement' AND json_extract(payload,'$.placementStatus')='在库'"],
      ["inventory_active_sample","account,json_extract(payload,'$.sampleId')","kind='inventoryPlacement' AND json_extract(payload,'$.placementStatus')='在库'"],
      ["microbe_body_ordinal","account,json_extract(payload,'$.pairingGroupId'),json_extract(payload,'$.bodyOrdinal')","kind='samplingBody'"],
      ["microbe_pair_type","account,json_extract(payload,'$.pairingGroupId'),json_extract(payload,'$.sampleTypeCode')","kind='samplingGroup' AND length(json_extract(payload,'$.pairingGroupId'))>0"],
      ["microbe_original_active_slot","account,json_extract(payload,'$.samplingGroupId'),json_extract(payload,'$.replicate')","kind='sample' AND length(json_extract(payload,'$.samplingGroupId'))>0 AND json_extract(payload,'$.originalClass')='独立原始样品' AND coalesce(json_extract(payload,'$.sampleLifeStatus'),'') NOT IN ('作废','不适用')"],
      ["physical_active_sampling_slot","account,json_extract(payload,'$.samplingSlotId')","kind='sample' AND length(json_extract(payload,'$.samplingSlotId'))>0 AND coalesce(json_extract(payload,'$.sampleLifeStatus'),'') NOT IN ('作废','不适用')"],
      ["quick_group_repeat_slot","account,json_extract(payload,'$.samplingGroupId'),json_extract(payload,'$.replicate')","kind='samplingSlot'"],
      ["instrument_import_source","account,json_extract(payload,'$.instrumentKind'),json_extract(payload,'$.sourceFileHash'),coalesce(json_extract(payload,'$.metadata.sheet'),'')","kind='measurementBatch' AND json_extract(payload,'$.sourceMode')='文件导入' AND length(json_extract(payload,'$.sourceFileHash'))=64"],
      ["instrument_source_cell","account,json_extract(payload,'$.batchId'),coalesce(json_extract(payload,'$.sourceSheet'),''),json_extract(payload,'$.sourceRow'),coalesce(json_extract(payload,'$.sourceColumn'),0),json_extract(payload,'$.parameterId')","kind='instrumentReading' AND json_extract(payload,'$.sourceRow')>0"],
      ["gps_import_source","account,json_extract(payload,'$.sourceFileHash')","kind='gpsImportBatch'"],
      ["gps_source_waypoint","account,json_extract(payload,'$.importBatchId'),json_extract(payload,'$.sourceIndex')","kind='gpsWaypoint' AND length(json_extract(payload,'$.importBatchId'))>0"],
      ["monitoring_visit_slot","account,json_extract(payload,'$.pointId'),json_extract(payload,'$.visitNumber')","kind='monitoringVisit'"]
    ])await db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS "+name+" ON survey_records("+expression+") WHERE "+condition).bind().run();
    await db.prepare(`CREATE TRIGGER IF NOT EXISTS planned_identity_protected BEFORE UPDATE ON survey_records
      WHEN OLD.kind='point' AND json_extract(OLD.payload,'$.plannedId') LIKE 'wuyi-fj-163:%' AND (
        coalesce(json_extract(OLD.payload,'$.code'),'')!=coalesce(json_extract(NEW.payload,'$.code'),'') OR
        coalesce(json_extract(OLD.payload,'$.fungalCode'),'')!=coalesce(json_extract(NEW.payload,'$.fungalCode'),'') OR
        coalesce(json_extract(OLD.payload,'$.plannedId'),'')!=coalesce(json_extract(NEW.payload,'$.plannedId'),''))
      BEGIN SELECT RAISE(ABORT,'planned_identity_protected'); END`).bind().run();
    await db.prepare(`CREATE TRIGGER IF NOT EXISTS planned_identity_protected_v2 BEFORE UPDATE ON survey_records
      WHEN OLD.kind='point' AND json_extract(OLD.payload,'$.plannedId') LIKE 'wuyi-fj-%' AND (
        coalesce(json_extract(OLD.payload,'$.code'),'')!=coalesce(json_extract(NEW.payload,'$.code'),'') OR
        coalesce(json_extract(OLD.payload,'$.fungalCode'),'')!=coalesce(json_extract(NEW.payload,'$.fungalCode'),'') OR
        coalesce(json_extract(OLD.payload,'$.plannedId'),'')!=coalesce(json_extract(NEW.payload,'$.plannedId'),''))
      BEGIN SELECT RAISE(ABORT,'planned_identity_protected'); END`).bind().run();
    await db.prepare(`CREATE TRIGGER IF NOT EXISTS monitoring_identity_protected BEFORE UPDATE ON survey_records
      WHEN OLD.kind='monitoringVisit' AND (
        coalesce(json_extract(OLD.payload,'$.pointId'),'')!=coalesce(json_extract(NEW.payload,'$.pointId'),'') OR
        coalesce(json_extract(OLD.payload,'$.visitNumber'),'')!=coalesce(json_extract(NEW.payload,'$.visitNumber'),'') OR
        coalesce(json_extract(OLD.payload,'$.code'),'')!=coalesce(json_extract(NEW.payload,'$.code'),'') OR
        coalesce(json_extract(OLD.payload,'$.fungalCode'),'')!=coalesce(json_extract(NEW.payload,'$.fungalCode'),''))
      BEGIN SELECT RAISE(ABORT,'monitoring_identity_protected'); END`).bind().run();
  })().catch(error=>{readyDatabases.delete(db);throw error;}));await readyDatabases.get(db);
}

async function relatedRows(db,account,data) {
  const rows=[];
  for(const [field,kind] of Object.entries(parentKinds))if(data[field]){const row=await db.prepare("SELECT * FROM survey_records WHERE account=? AND kind=? AND id=?").bind(account,kind,data[field]).first();if(row)rows.push(rowRecord(row));}
  for(const row of [...rows])for(const [field,kind] of Object.entries(parentKinds))if(row.data[field]&&!rows.some(parent=>parent.kind===kind&&parent.id===row.data[field])){const parent=await db.prepare("SELECT * FROM survey_records WHERE account=? AND kind=? AND id=?").bind(account,kind,row.data[field]).first();if(parent)rows.push(rowRecord(parent));}
  return rows;
}
function parentCode(row){if(!row||!row.data.code||temporary(row.data.code))throw new Error("请先同步实际父级记录，取得其永久业务编号。");return row.data.code;}
async function nextCode(db,account,op,parent,scope,prefix,width=3,firstCode="") {
  const existing=await db.prepare("SELECT payload FROM survey_records WHERE account=? AND kind=?").bind(account,op.kind).all();
  let legacyMax=0;
  for(const row of existing.results){const code=JSON.parse(row.payload).code||"",suffix=code.startsWith(prefix)?code.slice(prefix.length):"";if(firstCode&&code===firstCode)legacyMax=Math.max(legacyMax,1);else if(/^\d+$/.test(suffix))legacyMax=Math.max(legacyMax,Number(suffix));}
  await db.prepare(`INSERT OR IGNORE INTO survey_business_codes(id,account,kind,parent_id,scope_key,ordinal)
    SELECT ?,?,?,?,?,max(coalesce(max(ordinal),0),?)+1 FROM survey_business_codes WHERE account=? AND kind=? AND parent_id=? AND scope_key=?`
  ).bind(op.id,account,op.kind,parent,scope,legacyMax,account,op.kind,parent,scope).run();
  const row=await db.prepare("SELECT * FROM survey_business_codes WHERE id=?").bind(op.id).first();
  if(!row||row.account!==account||row.kind!==op.kind||row.parent_id!==parent||row.scope_key!==scope)throw new Error("预留业务编号与实际父级不匹配。");
  return firstCode&&row.ordinal===1?firstCode:prefix+String(row.ordinal).padStart(width,"0");
}

export async function prepareBusinessMutation(db,account,op,input,previous) {
  const inventory=Object.hasOwn(INVENTORY_FIELDS,op.kind),microbe=Object.hasOwn(MICROBE_FIELDS,op.kind)||op.kind==="sample",quick=Object.hasOwn(QUICK_FIELDS,op.kind)||!!input.eventId||!!input.samplingSlotId||!!input.gpsWaypointId,prior=previous?JSON.parse(previous.payload):null;
  if(!inventory&&!microbe&&!quick&&!["point","monitoringVisit"].includes(op.kind))return {data:input};
  await ensureBusinessConstraints(db);let data={...input};
  try {
    if(op.kind==="point") {
      const canonical=plannedIds.get(op.id)||plannedKeys.get(data.plannedId);
      if(canonical&&(canonical.id!==op.id||["code","fungalCode","plannedId"].some(field=>!equal(data[field],canonical.data[field]))))throw new Error("计划位点须保留原 UUID、位点编号及真菌监测编号，不能改号或重定向。");
      if(prior?.plannedId?.startsWith("wuyi-fj-")&&["code","fungalCode","plannedId"].some(field=>!equal(data[field],prior[field])))throw new Error("计划位点原始编号和真菌监测关系不可覆盖修改。");
    }
    if(op.kind==="monitoringVisit"&&prior&&["pointId","visitNumber","code","fungalCode"].some(field=>!equal(data[field],prior[field])))throw new Error("已有监测任务不能重定向到其他位点、监测次数或编号。");
    if(inventory) {
      const rows=await db.prepare("SELECT * FROM survey_records WHERE account=? AND kind IN ('sample','storageBox','inventoryPlacement','transfer')").bind(account).all();
      return {data:validateInventoryCollection(op.kind,data,rows.results.map(rowRecord),{id:op.id,previous:prior})};
    }
    const rows=await relatedRows(db,account,data),find=(kind,id)=>rows.find(row=>row.kind===kind&&row.id===id);
    if(quick)validateQuickLinks(op.kind,data,rows);
    if(!previous&&data.eventId&&["samplingGroup","pairingGroup"].includes(op.kind)) {
      const existing=await db.prepare("SELECT DISTINCT json_extract(payload,'$.sampleTypeCode') AS sample_type FROM survey_records WHERE account=? AND kind IN ('samplingGroup','samplingSlot','sample') AND json_extract(payload,'$.pointId')=? AND coalesce(json_extract(payload,'$.sampleLifeStatus'),'') NOT IN ('作废','不适用')").bind(account,data.pointId).all();
      const types=new Set(existing.results.map(row=>row.sample_type).filter(Boolean));
      for(const code of op.kind==="pairingGroup"?microbePairingSpec(data).codes:[data.sampleTypeCode])types.add(code);
      if(types.size>10)throw new Error("每个位点选择6–10种采样类型；当前新增会超过10种，请核对已有采样组。");
    }
    if(!microbe)return {data};
    if(prior?.code&&!temporary(prior.code)) {
      if(temporary(data.code)||data.code===prior.code)data.code=prior.code;else throw new Error("已有样品及采样组业务编号须保留，不能重新编号。");
      if((op.kind!=="sample"||prior.samplingGroupId||prior.pairingGroupId)&&identityFields[op.kind].some(field=>!equal(data[field],prior[field])))throw new Error("已有采样业务编号的实际父级、样品类型或重复套次不可重定向。");
    }
    validateMicrobeRecord(op.kind,data,rows);
    const group=find("samplingGroup",data.samplingGroupId),pair=find("pairingGroup",data.pairingGroupId),body=find("samplingBody",data.samplingBodyId);
    if(data.parameterVersionId&&!['published','archived'].includes(find("projectParameter",data.parameterVersionId)?.data.parameterStatus))throw new Error("采样依据须为已发布的实际项目参数版本，不能使用未发布草稿。");
    if(op.kind==="sample") {
      if(data.samplingBodyId&&!data.pairingGroupId)throw new Error("子实体采样须同时关联原配对组，不能丢失套次关系。");
      if(group&&!equal(group.data.pairingGroupId,data.pairingGroupId))throw new Error("样品的三重复组与实际配对组不一致。");
      if(pair&&(!group||!body||body.data.pointId!==data.pointId))throw new Error("成套样品须保留同一位点的实际采样组与子实体。");
      if(group)data.groupCode=parentCode(group);
    }
    if(op.kind==="samplingGroup"&&pair&&(!equal(data.visitId,pair.data.visitId)||!microbePairingSpec(pair).codes.includes(data.sampleTypeCode)))throw new Error("成套采样组须沿用原配对组的实际批次和配套材料类型。");
    if(op.kind==="samplingBody"&&pair&&!equal(data.observationId,pair.data.observationId))throw new Error("实际子实体须沿用原配对组的观察记录。");
    // The old policy remains readable for historical migrations. Under the formal policy,
    // only the permanent physical label assigns sample.code; group codes remain descriptive.
    if(op.kind==="sample"&&await formalLabelPolicyActive(db))return {data};
    if(!temporary(data.code))return {data};
    const point=find("point",data.pointId),visit=find("monitoringVisit",data.visitId),observation=find("monitorObservation",data.observationId);
    if(op.kind==="pairingGroup")data.code=await nextCode(db,account,op,observation?.id||visit?.id||point?.id,"P",parentCode(observation||visit||point)+"-P",3,observation?parentCode(observation):"");
    else if(op.kind==="samplingBody")data.code=parentCode(pair)+"-B"+String(data.bodyOrdinal).padStart(3,"0");
    else if(op.kind==="samplingGroup")data.code=pair?parentCode(pair)+"-"+data.sampleTypeCode:await nextCode(db,account,op,visit?.id||point?.id,data.sampleTypeCode,parentCode(visit||point)+"-"+data.sampleTypeCode);
    else if(op.kind==="sample") {
      const derivative=({"空白对照":"BLK","技术重复":"TECH","分装样品":"ALI","重复DNA提取":"DNA","重复测序":"SEQ"})[data.originalClass];
      const base=body?parentCode(body)+"-"+data.sampleTypeCode:group?parentCode(group)+"-R"+String(data.replicate).padStart(2,"0"):parentCode(point)+"-S";
      const originalCode=body?base+"01":base;
      data.code=derivative?await nextCode(db,account,op,body?.id||group?.id||point?.id,base+"-"+derivative,base+"-"+derivative,3):body||group?await nextCode(db,account,op,body?.id||group.id,originalCode,originalCode+"-RES",3,originalCode):await nextCode(db,account,op,point.id,"S",base);
    }
    return {data};
  } catch(error){return {error:error.message};}
}

export function businessStorageError(error) {
  const message=String(error);
  if(/inventory_active_well|inventory_active_sample/.test(message))return "该样品或冻存孔位刚刚被占用，请刷新后核对；移库须先出库。";
  if(/microbe_body_ordinal|microbe_pair_type|microbe_original_active_slot|physical_active_sampling_slot|quick_group_repeat_slot/.test(message))return "该配对套次、采样类型或原始样品重复位置已登记，不能用第二条记录重复计数。";
  if(/planned_identity_protected/.test(message))return "计划位点原始编号与真菌监测关系不可修改。";
  if(/monitoring_identity_protected|monitoring_visit_slot/.test(message))return "监测任务的位点、次数及编号关系不可重定向或重复登记。";
  if(/instrument_import_source|instrument_source_cell/.test(message))return "该仪器原文件工作表或原始读数单元格已登记，请从原记录核对，避免重复导入。";
  if(/gps_import_source|gps_source_waypoint/.test(message))return "该GPS原文件或其中的航点已登记，请核对原批次，避免重复导入。";
  return null;
}
