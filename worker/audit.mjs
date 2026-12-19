const readyDatabases=new WeakMap();
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const columns={
  survey_records:["account","kind","id","code_key","revision","payload","created_at","updated_at","last_operation"],
  survey_events:["seq","account","operation","kind","record_id","revision","action","note","changes","correction","actor","occurred_at"],
  survey_record_snapshots:["seq","account","operation","kind","record_id","before_payload","after_payload","actor","occurred_at"]
};
const tables=Object.keys(columns),sections=["records","events","snapshots"];
const emptyGuard="(SELECT COUNT(*) FROM survey_records)+(SELECT COUNT(*) FROM survey_events)+(SELECT COUNT(*) FROM survey_record_snapshots)";
const text=value=>typeof value==="string"&&!!value.trim();
const plain=value=>value!==null&&typeof value==="object"&&!Array.isArray(value);
const timestamp=value=>text(value)&&/^\d{4}-\d{2}-\d{2}T/.test(value)&&/(?:Z|[+-]\d{2}:\d{2})$/.test(value)&&!isNaN(Date.parse(value));
function accountName(account){if(!text(account)||account.length>300)throw new Error("账号标识无效。");return account;}
function identity(account,kind,id){accountName(account);if(!text(kind)||kind.length>100||!UUID.test(id||""))throw new Error("记录标识无效。");}
function payload(value){if(!plain(value))throw new Error("审计快照须为完整记录数据。");return JSON.stringify(value);}
function parseJSON(value,object=false){let parsed;try{if(typeof value!=="string")throw new Error();parsed=JSON.parse(value);}catch{throw new Error("备份中的 JSON 数据无效。");}if(object&&!plain(parsed))throw new Error("备份中的记录数据格式无效。");return parsed;}

export async function ensureAuditSnapshots(db) {
  if(!readyDatabases.has(db))readyDatabases.set(db,(async()=>{
    await db.prepare(`CREATE TABLE IF NOT EXISTS survey_record_snapshots (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,account TEXT NOT NULL,operation TEXT NOT NULL,
      kind TEXT NOT NULL,record_id TEXT NOT NULL,before_payload TEXT,after_payload TEXT NOT NULL,
      actor TEXT NOT NULL,occurred_at TEXT NOT NULL,UNIQUE(account,operation)
    )`).bind().run();
    await db.prepare("CREATE INDEX IF NOT EXISTS survey_record_snapshot_history ON survey_record_snapshots(account,kind,record_id,seq)").bind().run();
  })().catch(error=>{readyDatabases.delete(db);throw error;}));
  await readyDatabases.get(db);
}

// Add after the record/event statements in the SAME mutation batch; never run separately.
export function auditSnapshotStatement(db,{account,operation,kind,id,before,after,actor,at}) {
  identity(account,kind,id);
  if(!UUID.test(operation||"")||!text(actor)||!timestamp(at))throw new Error("审计操作、人员或时间无效。");
  const prior=before==null?null:payload(before),next=payload(after);
  return db.prepare(`INSERT OR IGNORE INTO survey_record_snapshots
    (account,operation,kind,record_id,before_payload,after_payload,actor,occurred_at)
    SELECT ?,?,?,?,?,?,?,? WHERE EXISTS (
      SELECT 1 FROM survey_records WHERE account=? AND kind=? AND id=? AND last_operation=? AND payload=?
    )`).bind(account,operation,kind,id,prior,next,actor,at,account,kind,id,operation,next);
}

export async function readRecordHistory(db,account,kind,id,after=0,limit=50) {
  identity(account,kind,id);
  if(!Number.isSafeInteger(after)||after<0||!Number.isInteger(limit)||limit<1||limit>50)throw new Error("历史记录读取范围无效。");
  await ensureAuditSnapshots(db);
  const page=await db.prepare("SELECT * FROM survey_record_snapshots WHERE account=? AND kind=? AND record_id=? AND seq>? ORDER BY seq LIMIT ?").bind(account,kind,id,after,limit+1).all();
  const rows=page.results.slice(0,limit);
  return {snapshots:rows.map(row=>({seq:row.seq,operation:row.operation,kind:row.kind,id:row.record_id,before:row.before_payload===null?null:JSON.parse(row.before_payload),after:JSON.parse(row.after_payload),actor:row.actor,at:row.occurred_at})),cursor:rows.at(-1)?.seq??after,more:page.results.length>limit};
}

// Ledger-only export. R2 originals, label registries and other service tables need separate backups.
export async function exportAccountBackup(db,account) {
  accountName(account);await ensureAuditSnapshots(db);
  const result=await db.batch(tables.map(table=>db.prepare("SELECT "+columns[table].join(",")+" FROM "+table+" WHERE account=? ORDER BY "+(table==="survey_records"?"kind,id":"seq")).bind(account)));
  if(result.some(page=>!Array.isArray(page.results)))throw new Error("数据库未返回事务备份结果。");
  const weatherNames=["weather_jobs","weather_versions","weather_checks"],existingTables=(await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").bind().all()).results.map(row=>row.name),weather={};for(const name of weatherNames.filter(n=>existingTables.includes(n)))weather[name]=(await db.prepare("SELECT * FROM "+name+" WHERE account=?").bind(account).all()).results;
  return {weather,format:"wuyishan-ledger-backup-v1",account,exportedAt:new Date().toISOString(),scope:{tables:[...tables],includesAttachments:false,excluded:["R2原始附件","标签预分配与绑定表","编号与分类名称索引","文献参照表"]},...Object.fromEntries(sections.map((key,index)=>[key,result[index].results]))};
}

export function validateAccountBackup(account,backup) {
  accountName(account);
  if(!plain(backup)||backup.format!=="wuyishan-ledger-backup-v1"||backup.account!==account||!timestamp(backup.exportedAt))throw new Error("备份格式或所属账号不匹配。");
  const sets=sections.map(key=>{if(!Array.isArray(backup[key]))throw new Error("备份缺少原始数据表。");return backup[key];});
  const recordKeys=new Map(),operations=new Map(),snapshotOps=new Set(),sequences=[new Set(),new Set()];
  for(const [index,rows] of sets.entries())for(const row of rows) {
    const fields=columns[tables[index]];
    if(!plain(row)||Object.keys(row).length!==fields.length||fields.some(field=>!Object.hasOwn(row,field))||row.account!==account)throw new Error("备份原始列或账号不匹配。");
    identity(account,row.kind,index===0?row.id:row.record_id);
    if(index===0) {
      if(!UUID.test(row.last_operation||"")||!Number.isSafeInteger(row.revision)||row.revision<1||!(row.code_key===null||typeof row.code_key==="string")||!timestamp(row.created_at)||!timestamp(row.updated_at))throw new Error("备份记录版本或时间无效。");
      parseJSON(row.payload,true);const key=row.kind+":"+row.id;if(recordKeys.has(key))throw new Error("备份包含重复记录标识。");recordKeys.set(key,row);
    } else {
      if(!UUID.test(row.operation||"")||!Number.isSafeInteger(row.seq)||row.seq<1||!text(row.actor)||!timestamp(row.occurred_at))throw new Error("备份操作、序号、人员或时间无效。");
      if(sequences[index-1].has(row.seq))throw new Error("备份包含重复审计序号。");sequences[index-1].add(row.seq);
      if(index===1) {
        if(operations.has(row.operation)||!Number.isSafeInteger(row.revision)||row.revision<1||!text(row.action)||typeof row.note!=="string")throw new Error("备份包含重复操作或无效事件。");
        parseJSON(row.changes);parseJSON(row.correction);operations.set(row.operation,row);
      } else {
        if(snapshotOps.has(row.operation)||!(row.before_payload===null||typeof row.before_payload==="string"))throw new Error("备份包含重复操作或无效快照。");
        if(row.before_payload!==null)parseJSON(row.before_payload,true);parseJSON(row.after_payload,true);snapshotOps.add(row.operation);
      }
    }
  }
  for(const row of sets[1]){const record=recordKeys.get(row.kind+":"+row.record_id);if(!record||row.revision>record.revision)throw new Error("备份事件与记录不匹配。");}
  for(const row of sets[2]){const event=operations.get(row.operation);if(!event||event.kind!==row.kind||event.record_id!==row.record_id)throw new Error("备份快照与原操作不匹配。");}
  for(const row of sets[0]){const event=operations.get(row.last_operation);if(!event||event.kind!==row.kind||event.record_id!==row.id||event.revision!==row.revision)throw new Error("备份缺少记录的最后操作。");}
  return Object.fromEntries(sections.map((section,index)=>[section,sets[index].map(row=>Object.fromEntries(columns[tables[index]].map(field=>[field,row[field]])))]));
}

// Offline administrator/test helper only. Never expose as a production mutation endpoint.
export async function restoreAccountBackupIntoEmptyDatabase(db,account,backup) {
  const clean=validateAccountBackup(account,backup);await ensureAuditSnapshots(db);
  if(Number((await db.prepare("SELECT "+emptyGuard+" AS total").bind().first()).total)!==0)throw new Error("恢复目标必须为隔离空库，已有数据时禁止恢复。");
  // SQLite evaluates CASE lazily: malformed JSON deliberately aborts the whole batch if a concurrent write filled the target after the check.
  const statements=[db.prepare("SELECT CASE WHEN "+emptyGuard+"=0 THEN 1 ELSE json('restore_target_not_empty') END AS restore_empty_guard").bind()];
  for(const [index,section] of sections.entries())for(const row of clean[section])statements.push(db.prepare("INSERT INTO "+tables[index]+" ("+columns[tables[index]].join(",")+") VALUES ("+columns[tables[index]].map(()=>"?").join(",")+")").bind(...columns[tables[index]].map(field=>row[field])));
  try {await db.batch(statements);}catch(error){throw new Error("恢复失败，目标必须为空库且数据约束须一致；事务已回滚。",{cause:error});}
  return {records:clean.records.length,events:clean.events.length,snapshots:clean.snapshots.length,attachmentsRestored:false};
}
