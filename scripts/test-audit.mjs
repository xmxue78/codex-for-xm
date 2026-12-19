import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { ensureAuditSnapshots, auditSnapshotStatement, readRecordHistory, exportAccountBackup, validateAccountBackup, restoreAccountBackupIntoEmptyDatabase } from "../worker/audit.mjs";

// Isolated in-memory databases only: no dist imports, network or production writes.
const uuid=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0"),account="audit-account-a",at="2026-11-28T01:23:45.000Z";
function isolated(t) {
  const sqlite=new DatabaseSync(":memory:");sqlite.exec(readFileSync(new URL("../drizzle/0000_field_records.sql",import.meta.url),"utf8"));t.after(()=>sqlite.close());
  const db={sqlite,beforeBatch:null,prepare(sql){const statement=sqlite.prepare(sql);return {bind(...params){return {
    first:async()=>statement.get(...params)||null,all:async()=>({results:statement.all(...params)}),
    run:()=>statement.columns().length?{results:statement.all(...params)}:{results:[],meta:statement.run(...params)}
  };}};},async batch(statements){if(db.beforeBatch){const run=db.beforeBatch;db.beforeBatch=null;await run();}sqlite.exec("BEGIN");try{const result=statements.map(statement=>statement.run());sqlite.exec("COMMIT");return result;}catch(error){sqlite.exec("ROLLBACK");throw error;}}};return db;
}
function mutation(db,{owner=account,id=uuid(1),operation=uuid(10),base=0,before=null,after={code:"QA-1",notes:"真实台账测试"},actor="具名测试操作人"}={}) {
  const kind="sample",payload=JSON.stringify(after);
  return [db.prepare(`INSERT INTO survey_records(account,kind,id,code_key,revision,payload,created_at,updated_at,last_operation)
    VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(account,kind,id) DO UPDATE SET revision=excluded.revision,payload=excluded.payload,updated_at=excluded.updated_at,last_operation=excluded.last_operation WHERE survey_records.revision=?`).bind(owner,kind,id,null,base+1,payload,at,at,operation,base),
    db.prepare(`INSERT OR IGNORE INTO survey_events(account,operation,kind,record_id,revision,action,note,changes,correction,actor,occurred_at)
      SELECT account,last_operation,kind,id,revision,?,?,?,?,?,updated_at FROM survey_records WHERE account=? AND kind=? AND id=? AND last_operation=?`).bind(base?"更新":"创建","原始操作说明",JSON.stringify(Object.keys(after)),"[]",actor,owner,kind,id,operation),
    auditSnapshotStatement(db,{account:owner,operation,kind,id,before,after,actor,at})];
}
async function initial(t) {const db=isolated(t);await ensureAuditSnapshots(db);await db.batch(mutation(db));return db;}
const count=async(db,table)=>Number((await db.prepare("SELECT COUNT(*) AS total FROM "+table).bind().first()).total);

test("create and update retain complete before/after snapshots with actual operation attribution",async t=>{
  const db=await initial(t),before={code:"QA-1",notes:"真实台账测试"},after={code:"QA-1",notes:"补充实际内容",nullable:null,values:[1,2]};
  await db.batch(mutation(db,{operation:uuid(11),base:1,before,after,actor:"第二位具名操作人"}));
  const history=await readRecordHistory(db,account,"sample",uuid(1));assert.equal(history.snapshots.length,2);assert.equal(history.snapshots[0].before,null);assert.deepEqual(history.snapshots[1].before,before);assert.deepEqual(history.snapshots[1].after,after);assert.equal(history.snapshots[1].actor,"第二位具名操作人");assert.equal(history.snapshots[1].at,at);assert.equal(history.more,false);
  assert.equal((await db.prepare("SELECT revision FROM survey_records WHERE account=?").bind(account).first()).revision,2);
});

test("snapshot binding copies source data before caller mutation; stored history has no mutable aliases",async t=>{
  const db=await initial(t),before={code:"QA-1",notes:"真实台账测试"},after={code:"QA-1",notes:"原提交内容"},statements=mutation(db,{operation:uuid(11),base:1,before,after});before.notes="迟到的覆盖";after.notes="迟到的覆盖";await db.batch(statements);
  const history=await readRecordHistory(db,account,"sample",uuid(1));assert.equal(history.snapshots[1].before.notes,"真实台账测试");assert.equal(history.snapshots[1].after.notes,"原提交内容");history.snapshots[1].before.notes="修改返回对象";assert.equal((await readRecordHistory(db,account,"sample",uuid(1))).snapshots[1].before.notes,"真实台账测试");
});

test("repeated operation is idempotent and a lost optimistic write produces neither false event nor snapshot",async t=>{
  const db=await initial(t);await db.batch(mutation(db));assert.equal(await count(db,"survey_record_snapshots"),1);
  await db.batch(mutation(db,{operation:uuid(11),base:1,before:{code:"QA-1",notes:"真实台账测试"},after:{code:"QA-1",notes:"获胜版本"}}));
  await db.batch(mutation(db,{operation:uuid(12),base:1,before:{code:"QA-1",notes:"真实台账测试"},after:{code:"QA-1",notes:"过期版本"}}));assert.equal(await count(db,"survey_events"),2);assert.equal(await count(db,"survey_record_snapshots"),2);
  const row=await db.prepare("SELECT payload FROM survey_records WHERE account=?").bind(account).first();assert.equal(JSON.parse(row.payload).notes,"获胜版本");
  await db.batch([auditSnapshotStatement(db,{account,operation:uuid(11),kind:"sample",id:uuid(1),before:null,after:{notes:"不匹配的快照"},actor:"测试者",at})]);assert.equal(await count(db,"survey_record_snapshots"),2);
});

test("record history pagination is account-scoped and foreign records never leak",async t=>{
  const db=await initial(t);await db.batch(mutation(db,{owner:"audit-account-b",operation:uuid(20),after:{code:"B",notes:"他人私有数据"}}));await db.batch(mutation(db,{operation:uuid(11),base:1,before:{code:"QA-1",notes:"真实台账测试"},after:{code:"QA-1",notes:"第二条"}}));
  const first=await readRecordHistory(db,account,"sample",uuid(1),0,1);assert.equal(first.snapshots.length,1);assert.equal(first.more,true);const second=await readRecordHistory(db,account,"sample",uuid(1),first.cursor,1);assert.equal(second.snapshots[0].after.notes,"第二条");assert.equal(second.more,false);assert.ok(second.cursor>first.cursor+1);
  assert.equal((await readRecordHistory(db,"unknown-account","sample",uuid(1))).snapshots.length,0);assert.equal((await readRecordHistory(db,"audit-account-b","sample",uuid(1))).snapshots[0].after.notes,"他人私有数据");
  for(const [after,limit] of [[-1,1],[0,0],[0,51],[0,1.5]])await assert.rejects(readRecordHistory(db,account,"sample",uuid(1),after,limit),/范围无效/);
});

test("failed mutation batch rolls back both actual record and its audit rows",async t=>{
  const db=await initial(t),statements=mutation(db,{operation:uuid(11),base:1,before:{code:"QA-1",notes:"真实台账测试"},after:{code:"QA-1",notes:"不得持久化"}});statements.push(db.prepare("INSERT INTO survey_events(account,operation,kind,record_id,revision,action,note,changes,correction,actor,occurred_at) SELECT account,operation,kind,record_id,revision,action,note,changes,correction,actor,occurred_at FROM survey_events WHERE operation=?").bind(uuid(10)));
  await assert.rejects(db.batch(statements),/UNIQUE/);assert.equal(await count(db,"survey_record_snapshots"),1);assert.equal(JSON.parse((await db.prepare("SELECT payload FROM survey_records WHERE account=?").bind(account).first()).payload).notes,"真实台账测试");
});

test("account export retains exact original columns and empty isolated restore round-trips all three tables",async t=>{
  const db=await initial(t);await db.batch(mutation(db,{owner:"foreign-account",operation:uuid(30),after:{private:"不得导出"}}));await db.batch(mutation(db,{id:uuid(2),operation:uuid(21),after:{code:"QA-2",files:[{id:uuid(88),name:"actual.csv",type:"text/csv",size:10}]}}));
  const backup=await exportAccountBackup(db,account);assert.equal(backup.records.length,2);assert.equal(backup.events.length,2);assert.equal(backup.snapshots.length,2);assert.equal(backup.scope.includesAttachments,false);assert.ok(!JSON.stringify(backup).includes("不得导出"));assert.ok(backup.scope.excluded.includes("R2原始附件"));
  const target=isolated(t),restored=await restoreAccountBackupIntoEmptyDatabase(target,account,backup);assert.deepEqual(restored,{records:2,events:2,snapshots:2,attachmentsRestored:false});
  const again=await exportAccountBackup(target,account);for(const section of ["records","events","snapshots"])assert.deepEqual(again[section],backup[section]);
  await target.batch(mutation(target,{operation:uuid(90),base:1,before:{code:"QA-1",notes:"真实台账测试"},after:{code:"QA-1",notes:"恢复后的测试更新"}}));assert.ok((await readRecordHistory(target,account,"sample",uuid(1))).cursor>Math.max(...backup.snapshots.map(row=>row.seq)));
});

test("restore rejects cross-account, duplicate and inconsistent input before inserting any rows",async t=>{
  const source=await initial(t),backup=await exportAccountBackup(source,account),target=isolated(t);await ensureAuditSnapshots(target);
  const corruptions=[b=>b.account="another-account",b=>b.records[0].account="another-account",b=>b.records.push(structuredClone(b.records[0])),b=>b.events.push({...b.events[0],seq:20}),b=>b.snapshots.push({...b.snapshots[0],seq:20}),b=>b.records[0].payload="broken JSON",b=>b.records[0].last_operation=uuid(99),b=>b.snapshots[0].operation=uuid(99),b=>b.events[0].revision=8,b=>b.records[0].injected="unexpected column"];
  for(const corrupt of corruptions){const changed=structuredClone(backup);corrupt(changed);await assert.rejects(restoreAccountBackupIntoEmptyDatabase(target,account,changed));assert.equal(await count(target,"survey_records"),0);assert.equal(await count(target,"survey_events"),0);assert.equal(await count(target,"survey_record_snapshots"),0);}
  assert.deepEqual(validateAccountBackup(account,backup).records,JSON.parse(JSON.stringify(backup.records)));
});

test("nonempty target, including another account's records, cannot be overwritten",async t=>{
  const source=await initial(t),backup=await exportAccountBackup(source,account),target=isolated(t);await ensureAuditSnapshots(target);await target.batch(mutation(target,{owner:"foreign-existing",operation:uuid(70),after:{notes:"必须保留"}}));
  await assert.rejects(restoreAccountBackupIntoEmptyDatabase(target,account,backup),/隔离空库/);assert.equal(await count(target,"survey_records"),1);assert.equal(await count(target,"survey_events"),1);assert.equal(await count(target,"survey_record_snapshots"),1);assert.equal(JSON.parse((await target.prepare("SELECT payload FROM survey_records").bind().first()).payload).notes,"必须保留");
});

test("transactional empty guard catches a write arriving after the preliminary emptiness check",async t=>{
  const source=await initial(t),backup=await exportAccountBackup(source,account),target=isolated(t);await ensureAuditSnapshots(target);
  target.beforeBatch=()=>target.sqlite.prepare("INSERT INTO survey_records(account,kind,id,code_key,revision,payload,created_at,updated_at,last_operation) VALUES(?,?,?,?,?,?,?,?,?)").run("racing-account","sample",uuid(71),null,1,JSON.stringify({notes:"并发先到的数据"}),at,at,uuid(72));
  await assert.rejects(restoreAccountBackupIntoEmptyDatabase(target,account,backup),/空库.*回滚/);assert.equal(await count(target,"survey_records"),1);assert.equal(await count(target,"survey_events"),0);assert.equal(await count(target,"survey_record_snapshots"),0);assert.equal((await target.prepare("SELECT account FROM survey_records").bind().first()).account,"racing-account");
});

test("legacy events remain exportable without fabricating unavailable before/after history",async t=>{
  const db=isolated(t);await ensureAuditSnapshots(db);await db.batch(mutation(db).slice(0,2));assert.equal((await readRecordHistory(db,account,"sample",uuid(1))).snapshots.length,0);const backup=await exportAccountBackup(db,account);assert.equal(backup.events.length,1);assert.equal(backup.snapshots.length,0);const target=isolated(t);assert.equal((await restoreAccountBackupIntoEmptyDatabase(target,account,backup)).snapshots,0);
});
