import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { ensureLabels, ensureLabelRange, reserveLabels, labelForSample } from "../worker/labels.mjs";
const account="label-range-qa",uuid=()=>crypto.randomUUID(),body=()=>({operation:uuid(),team:"项目预编号"});
function isolated(t) {
  const sqlite=new DatabaseSync(":memory:");sqlite.exec(readFileSync(new URL("../drizzle/0000_field_records.sql",import.meta.url),"utf8"));t.after(()=>sqlite.close());
  const db={sqlite,beforeBatch:null,prepare(sql){const statement=sqlite.prepare(sql);return {bind(...params){return {first:async()=>statement.get(...params)||null,all:async()=>({results:statement.all(...params)}),run:()=>statement.columns().length?{results:statement.all(...params)}:statement.run(...params)};}};},async batch(statements){if(db.beforeBatch){const run=db.beforeBatch;db.beforeBatch=null;await run();}sqlite.exec("BEGIN");try{const result=statements.map(statement=>statement.run());sqlite.exec("COMMIT");return result;}catch(error){sqlite.exec("ROLLBACK");throw error;}}};return db;
}
const count=async(db,table="survey_labels")=>Number((await db.prepare("SELECT COUNT(*) AS n FROM "+table).bind().first()).n);
const serials=result=>result.labels.map(row=>row.serial);
function assertRange(result){assert.equal(result.status,200,result.error);assert.equal(result.labels.length,4000);assert.deepEqual(serials(result),Array.from({length:4000},(_,i)=>i+1));assert.equal(new Set(result.labels.map(row=>row.id)).size,4000);assert.ok(result.labels.every(row=>row.account===account));assert.equal(result.sampleRecordsCreated,0);}

test("empty database produces exactly 4000 real permanent UUID labels and no sample/event records",async t=>{
  const db=isolated(t),result=await ensureLabelRange(db,account,body());assertRange(result);assert.equal(await count(db),4000);assert.equal(await count(db,"survey_records"),0);assert.equal(await count(db,"survey_events"),0);assert.ok(result.labels.every(row=>row.status==="未绑定"&&row.sample_id===null));
  const next=await labelForSample(db,account,uuid(),{code:"后续真实样品"},null);assert.equal(next.label.serial,4001);
});

test("retry and concurrent replay preserve every UUID and do not consume the next serial",async t=>{
  const db=isolated(t),request=body(),results=await Promise.all([ensureLabelRange(db,account,request),ensureLabelRange(db,account,request)]);results.forEach(assertRange);assert.deepEqual(results[0].labels,results[1].labels);const repeated=await ensureLabelRange(db,account,request);assert.deepEqual(repeated.labels,results[0].labels);assert.equal(await count(db),4000);
  const after=await reserveLabels(db,account,{operation:uuid(),count:1,team:"下一批"});assert.equal(after.labels[0].serial,4001);
});

test("concurrent different range operations of the same account reuse one 1-4000 set",async t=>{
  const db=isolated(t),results=await Promise.all([ensureLabelRange(db,account,body()),ensureLabelRange(db,account,body())]);results.forEach(assertRange);assert.deepEqual(results[0].labels,results[1].labels);assert.equal(await count(db),4000);assert.equal((await db.prepare("SELECT seq FROM sqlite_sequence WHERE name='survey_labels'").bind().first()).seq,4000);
});

test("existing own UUIDs, teams, statuses, reasons and sample bindings are preserved while genuine gaps are filled",async t=>{
  const db=isolated(t),existing=await reserveLabels(db,account,{operation:uuid(),count:3,team:"原调查小组"});const first=existing.labels[0],boundSample=uuid();await db.prepare("UPDATE survey_labels SET sample_id=?,status='已绑定',reason='原绑定说明' WHERE id=?").bind(boundSample,first.id).run();await db.prepare("UPDATE survey_labels SET status='作废',reason='原作废说明' WHERE id=?").bind(existing.labels[1].id).run();
  // Reproduce an old ignored AUTOINCREMENT attempt: serial 4 was skipped but no label existed there.
  await db.prepare("INSERT OR IGNORE INTO survey_labels(id,account,reservation_id,ordinal,team,created_at) SELECT id,account,reservation_id,ordinal,team,created_at FROM survey_labels WHERE id=?").bind(first.id).run();
  const before=(await db.prepare("SELECT * FROM survey_labels ORDER BY serial").bind().all()).results,result=await ensureLabelRange(db,account,body());assertRange(result);assert.deepEqual(result.labels.slice(0,3),before);assert.equal(result.labels[0].sample_id,boundSample);assert.equal(result.labels[1].status,"作废");assert.equal(result.labels[3].serial,4);
});

test("another account already owning any serial causes refusal without partial inserts or ownership changes",async t=>{
  const db=isolated(t),foreign=await reserveLabels(db,"other-account",{operation:uuid(),count:1,team:"他人小组"}),result=await ensureLabelRange(db,account,body());assert.equal(result.status,409);assert.equal(await count(db),1);assert.deepEqual((await db.prepare("SELECT * FROM survey_labels").bind().all()).results,foreign.labels);assert.equal(await count(db,"survey_label_reservations"),1);assert.ok(!JSON.stringify(result).includes(foreign.labels[0].id));
});

test("two accounts racing for an empty range cannot split ownership or partially allocate 4000 labels",async t=>{
  const db=isolated(t),results=await Promise.all([ensureLabelRange(db,account,body()),ensureLabelRange(db,"other-account",body())]);assert.equal(results.filter(result=>result.status===200).length,1);assert.equal(results.filter(result=>result.status===409).length,1);assert.equal(await count(db),4000);const owners=await db.prepare("SELECT account,COUNT(*) AS n FROM survey_labels GROUP BY account").bind().all();assert.equal(owners.results.length,1);assert.equal(owners.results[0].n,4000);
});

test("transaction rechecks foreign ownership if a conflicting label appears after the preliminary read",async t=>{
  const db=isolated(t);await ensureLabels(db);const foreignId=uuid();db.beforeBatch=()=>db.sqlite.prepare("INSERT INTO survey_labels(serial,id,account,reservation_id,ordinal,team,created_at) VALUES(7,?,'other-account','foreign-race',0,'原小组',?)").run(foreignId,new Date().toISOString());const result=await ensureLabelRange(db,account,body());assert.equal(result.status,409);assert.equal(await count(db),1);assert.equal(await count(db,"survey_label_reservations"),0);assert.equal((await db.prepare("SELECT id FROM survey_labels WHERE serial=7").bind().first()).id,foreignId);
});

test("bad requests and reused operation parameters are rejected without changing existing labels",async t=>{
  const db=isolated(t);await ensureLabels(db);for(const request of [{operation:"bad",team:"项目预编号"},{operation:uuid(),team:""},{operation:uuid(),team:"x".repeat(161)},{...body(),target:3999},{...body(),target:4001}]){assert.equal((await ensureLabelRange(db,account,request)).status,422);assert.equal(await count(db),0);}
  const request=body(),first=await ensureLabelRange(db,account,request);assertRange(first);assert.equal((await ensureLabelRange(db,account,{...request,team:"不同小组"})).status,409);assert.equal(await count(db),4000);
});

test("legacy reserve and auto-label concurrent replays no longer burn AUTOINCREMENT serials",async t=>{
  const db=isolated(t),request={operation:uuid(),count:25,team:"旧预分配接口"},first=await Promise.all([reserveLabels(db,account,request),reserveLabels(db,account,request)]);assert.deepEqual(first[0].labels,first[1].labels);assert.equal(await count(db),25);const second=await reserveLabels(db,account,{...request,operation:uuid(),count:1});assert.equal(second.labels[0].serial,26);
  const sampleId=uuid(),auto=await Promise.all([labelForSample(db,account,sampleId,{code:"真实样品"},null),labelForSample(db,account,sampleId,{code:"真实样品"},null)]);assert.equal(auto[0].label.id,auto[1].label.id);assert.equal(auto[0].label.serial,27);const last=await reserveLabels(db,account,{...request,operation:uuid(),count:1});assert.equal(last.labels[0].serial,28);
});
