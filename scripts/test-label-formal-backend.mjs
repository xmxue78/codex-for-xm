import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { ensureLabels, ensureLabelRange, ensureFormalLabelRange, assignLabelTeamRange, lookupLabel, suggestConsecutiveLabels, readLabels, labelForSample, bindSampleLabel, reserveLabels, exportLabelBackup, formalLabelPolicyActive, LABEL_CONFIRMATION } from "../worker/labels.mjs";
const owner="formal-label-owner",uuid=()=>crypto.randomUUID(),policy=()=>({operation:uuid(),team:"项目预编号",actor:"具名操作人",reason:"按最新采样方案将正式实体编号改为0001至3800，并删除其余未绑定预编号",confirm:true}),range=(team="甲队",from=1,to=100)=>({operation:uuid(),team,from,to,actor:"具名调度人",reason:"已确认实体标签交接给该队伍"});
function isolated(t) {
  const sqlite=new DatabaseSync(":memory:");sqlite.exec(readFileSync(new URL("../drizzle/0000_field_records.sql",import.meta.url),"utf8"));t.after(()=>sqlite.close());
  const db={sqlite,beforeBatch:null,prepare(sql){const statement=sqlite.prepare(sql);return {bind(...params){return {first:async()=>statement.get(...params)||null,all:async()=>({results:statement.all(...params)}),run:()=>statement.columns().length?{results:statement.all(...params)}:statement.run(...params)};}};},async batch(statements){if(db.beforeBatch){const run=db.beforeBatch;db.beforeBatch=null;await run();}sqlite.exec("BEGIN");try{const rows=statements.map(statement=>statement.run());sqlite.exec("COMMIT");return rows;}catch(error){sqlite.exec("ROLLBACK");throw error;}}};return db;
}
async function baseline(t){const db=isolated(t),old=await ensureLabelRange(db,owner,{operation:uuid(),team:"项目预编号"});assert.equal(old.status,200);assert.equal(old.labels.length,4000);return {db,old};}
async function activated(t){const state=await baseline(t),request=policy(),result=await ensureFormalLabelRange(state.db,owner,request);assert.equal(result.status,200,result.error);return {...state,result,request};}
const count=async(db,table="survey_labels")=>Number((await db.prepare("SELECT COUNT(*) AS n FROM "+table).bind().first()).n);
async function saveSample(db,id,data,previous=null,account=owner){const assigned=await labelForSample(db,account,id,data,previous);if(assigned.error)throw new Error(assigned.error);const now=new Date().toISOString(),statements=assigned.label?[bindSampleLabel(db,account,id,assigned.label)]:[];statements.push(db.prepare(`INSERT INTO survey_records(account,kind,id,code_key,revision,payload,created_at,updated_at,last_operation) VALUES(?,'sample',?,?,?,?,?,?,?) ON CONFLICT(account,kind,id) DO UPDATE SET payload=excluded.payload,revision=excluded.revision,last_operation=excluded.last_operation`).bind(account,id,assigned.data.code,(previous?.revision||0)+1,JSON.stringify(assigned.data),now,now,uuid()));await db.batch(statements);return {id,revision:(previous?.revision||0)+1,payload:JSON.stringify(assigned.data),data:assigned.data};}
const confirmed=(code,team="甲队",extra={})=>({code,samplingTeam:team,labelConfirmation:LABEL_CONFIRMATION,...extra});

test("explicit activation preserves 4000 UUIDs and recoverably deletes exactly 3801–4000, without manufacturing samples",async t=>{
  const {db,old}=await baseline(t),before=await exportLabelBackup(db,owner);assert.equal(before.formalPolicyActive,false);assert.equal(before.tables.survey_labels.length,4000);assert.equal(before.tables.survey_label_tombstones.length,0);
  const result=await ensureFormalLabelRange(db,owner,policy());assert.equal(result.status,200,result.error);assert.equal(result.labels.length,3800);assert.equal(result.deletedLabels,200);assert.equal(result.sampleRecordsCreated,0);assert.equal(await count(db),4000);assert.equal(await count(db,"survey_records"),0);
  const all=(await db.prepare("SELECT * FROM survey_labels ORDER BY serial").bind().all()).results;for(let i=0;i<4000;i++){assert.equal(all[i].id,old.labels[i].id);assert.equal(all[i].serial,i+1);assert.equal(all[i].account,owner);assert.equal(all[i].status,i<3800?"未绑定":"已删除");}
  const tomb=(await db.prepare("SELECT * FROM survey_label_tombstones ORDER BY serial").bind().all()).results;assert.equal(tomb.length,200);assert.equal(tomb[0].serial,3801);assert.equal(tomb[0].label_id,old.labels[3800].id);assert.equal(tomb[0].prior_status,"未绑定");assert.ok(tomb[0].deleted_at);assert.equal(tomb[0].actor,"具名操作人");
});

test("policy activation and its deletions are idempotent under concurrent retry",async t=>{
  const {db}=await baseline(t),request=policy(),results=await Promise.all([ensureFormalLabelRange(db,owner,request),ensureFormalLabelRange(db,owner,request)]);assert.ok(results.every(result=>result.status===200));assert.equal(await count(db,"survey_label_policies"),1);assert.equal(await count(db,"survey_label_actions"),1);assert.equal(await count(db,"survey_label_tombstones"),200);assert.deepEqual(results[0].labels,results[1].labels);
  assert.equal((await ensureFormalLabelRange(db,owner,{...request,reason:"更换原操作含义"})).status,409);
});

test("default reads and legacy range no longer expose 200 retired labels as usable; deleted UUID lookup returns 410",async t=>{
  const {db,old}=await activated(t),rows=[];let after=0;do{const page=await readLabels(db,owner,new URL("https://x/labels?after="+after));rows.push(...page.labels);after=page.next;}while(after!==null);assert.equal(rows.length,3800);assert.equal(rows.at(-1).serial,3800);
  assert.equal((await lookupLabel(db,owner,{id:old.labels[3800].id})).status,410);assert.equal((await lookupLabel(db,"foreign-account",{id:old.labels[3800].id})).status,404);const legacy=await ensureLabelRange(db,owner,{operation:uuid(),team:"项目预编号"});assert.equal(legacy.legacyRangeRetired,true);assert.equal(legacy.labels.length,3800);assert.equal(await count(db),4000);
  const bySerial=await readLabels(db,owner,new URL("https://x/labels?serial=1"));assert.equal(bySerial.code,"0001");assert.equal(bySerial.labels[0].id,old.labels[0].id);
});

test("activation is Site-wide: neither owner nor another account can auto-allocate 4001 or extend reservations",async t=>{
  const {db}=await activated(t);for(const account of [owner,"foreign-account"]){const result=await labelForSample(db,account,uuid(),{code:"TEMP-"+uuid()},null);assert.ok(result.error);assert.equal((await reserveLabels(db,account,{operation:uuid(),count:1,team:"新增"})).status,409);}assert.equal(await count(db),4000);assert.equal(await formalLabelPolicyActive(db),true);
  const before=await exportLabelBackup(db,owner);assert.equal((await ensureFormalLabelRange(db,"foreign-account",policy())).status,409);const after=await exportLabelBackup(db,owner);assert.deepEqual(after.tables,before.tables);
});

test("team range assignment is audited and overlapping concurrent different teams cannot partially acquire labels",async t=>{
  const {db}=await activated(t),a=range("甲队",1,100),b=range("乙队",50,150),results=await Promise.all([assignLabelTeamRange(db,owner,a),assignLabelTeamRange(db,owner,b)]);assert.equal(results.filter(result=>result.status===200).length,1);assert.equal(results.filter(result=>result.status===409).length,1);assert.equal(await count(db,"survey_label_team_ranges"),1);
  const winner=results[0].status===200?a:b;assert.equal((await assignLabelTeamRange(db,owner,winner)).status,200);assert.equal((await assignLabelTeamRange(db,"foreign-account",range("外队",200,220))).status,409);
  const outside=winner.team==="甲队"?125:25;assert.equal((await db.prepare("SELECT team FROM survey_labels WHERE serial=?").bind(outside).first()).team,"项目预编号");const backup=await exportLabelBackup(db,owner);assert.equal(backup.tables.survey_label_team_ranges[0].actor,"具名调度人");
});

test("manual four-digit labels and nonconsecutive repeats require assigned team and explicit physical confirmation",async t=>{
  const {db}=await activated(t);assert.equal((await assignLabelTeamRange(db,owner,range())).status,200);
  for(const data of [{code:"0001",samplingTeam:"甲队"},confirmed("0001","乙队"),confirmed("3801"),confirmed("0002","甲队",{labelId:(await lookupLabel(db,owner,{code:"0001"})).label.id})])assert.ok((await labelForSample(db,owner,uuid(),data,null)).error);
  const label=(await lookupLabel(db,owner,{code:"0001"})).label;
  for(const code of ["3801","4000","abc",""]){const result=await labelForSample(db,owner,uuid(),confirmed(code,"甲队",{labelId:label.id,serial:1}),null);assert.ok(result.error,"invalid manual code must be rejected even with a valid label UUID: "+JSON.stringify(code));assert.equal(result.data,undefined);}
  assert.equal((await lookupLabel(db,owner,{id:label.id})).label.sample_id,null);assert.equal(await count(db,"survey_records"),0);
  const saved=[];for(const code of ["0001","0009","0021"])saved.push(await saveSample(db,uuid(),confirmed(code)));assert.deepEqual(saved.map(row=>row.data.code),["0001","0009","0021"]);assert.ok(saved.every(row=>typeof row.data.code==="string"));assert.equal(await count(db,"survey_records"),3);assert.equal(await count(db),4000);
  const updated=await saveSample(db,saved[0].id,{...saved[0].data,notes:"补充记录"},saved[0]);assert.equal(updated.data.code,"0001");assert.ok((await labelForSample(db,owner,uuid(),confirmed("0001"),null)).error);
});

test("consecutive prefill is a proposal only and never binds or substitutes unavailable labels",async t=>{
  const {db}=await activated(t);await assignLabelTeamRange(db,owner,range());const proposed=await suggestConsecutiveLabels(db,owner,{start:"0001",team:"甲队"});assert.equal(proposed.requiresConfirmation,true);assert.deepEqual(proposed.suggestions.map(row=>row.code),["0001","0002","0003"]);assert.ok(proposed.suggestions.every(row=>row.available));assert.equal(await count(db,"survey_records"),0);
  await saveSample(db,uuid(),confirmed("0002"));const second=await suggestConsecutiveLabels(db,owner,{start:"0001",team:"甲队"});assert.equal(second.suggestions[1].available,false);assert.equal(second.suggestions[1].code,"0002");assert.equal((await suggestConsecutiveLabels(db,owner,{start:"3799",team:"甲队"})).status,422);
});

test("one confirmed physical number cannot bind two original entities under concurrent requests or direct invalid SQL",async t=>{
  const {db}=await activated(t);await assignLabelTeamRange(db,owner,range());const outcomes=await Promise.allSettled([saveSample(db,uuid(),confirmed("0001")),saveSample(db,uuid(),confirmed("0001"))]);assert.equal(outcomes.filter(result=>result.status==="fulfilled").length,1);assert.equal(await count(db,"survey_records"),1);
  assert.throws(()=>db.sqlite.prepare("INSERT INTO survey_records(account,kind,id,revision,payload,created_at,updated_at,last_operation) VALUES(?,'sample',?,1,?,?,?,?)").run(owner,uuid(),JSON.stringify({code:"4001"}),new Date().toISOString(),new Date().toISOString(),uuid()),/label_binding_invalid/);
});

test("void labels never recycle; existing legacy sample code remains editable without automatic numbering",async t=>{
  const {db}=await baseline(t),legacyId=uuid(),now=new Date().toISOString();await db.prepare("INSERT INTO survey_records(account,kind,id,revision,payload,created_at,updated_at,last_operation) VALUES(?,'sample',?,1,?,?,?,?)").bind(owner,legacyId,JSON.stringify({code:"历史业务号-ABC",notes:"原记录"}),now,now,uuid()).run();
  await ensureFormalLabelRange(db,owner,policy());await assignLabelTeamRange(db,owner,range());await db.prepare("UPDATE survey_labels SET status='作废',reason='真实作废原因' WHERE serial=3").bind().run();assert.ok((await labelForSample(db,owner,uuid(),confirmed("0003"),null)).error);const prior={revision:1,payload:JSON.stringify({code:"历史业务号-ABC",notes:"原记录"})},updated=await saveSample(db,legacyId,{code:"历史业务号-ABC",labelId:"",notes:"补充历史记录"},prior);assert.equal(updated.data.code,"历史业务号-ABC");assert.equal(updated.data.labelId,undefined);assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM survey_labels WHERE sample_id IS NOT NULL").bind().first()).n,0);
});

test("foreign conflict arising inside activation transaction prevents partial policy, deletion or range insertion",async t=>{
  const db=isolated(t);await ensureLabels(db);db.beforeBatch=()=>db.sqlite.prepare("INSERT INTO survey_labels(serial,id,account,reservation_id,ordinal,created_at) VALUES(7,?,'other-owner','conflict',0,?)").run(uuid(),new Date().toISOString());const result=await ensureFormalLabelRange(db,owner,policy());assert.equal(result.status,409);assert.equal(await count(db),1);assert.equal(await count(db,"survey_label_policies"),0);assert.equal(await count(db,"survey_label_tombstones"),0);assert.equal(await formalLabelPolicyActive(db),false);
});

test("label backup contains all six raw tables, including deleted originals and authorization history, scoped to the authenticated account",async t=>{
  const {db}=await activated(t);await assignLabelTeamRange(db,owner,range());const backup=await exportLabelBackup(db,owner);assert.equal(backup.format,"wuyishan-label-backup-v1");assert.equal(backup.tables.survey_labels.length,4000);assert.equal(backup.tables.survey_label_tombstones.length,200);assert.equal(backup.tables.survey_label_actions.length,1);assert.equal(backup.tables.survey_label_team_ranges.length,1);assert.equal(backup.includesAttachments,false);const foreign=await exportLabelBackup(db,"foreign-account");assert.equal(foreign.formalPolicyActive,true);assert.ok(Object.values(foreign.tables).every(rows=>rows.length===0));
});

test("already-bound out-of-range legacy samples retain their original UUID, serial and business code for historical updates",async t=>{
  const {db}=await baseline(t),legacy=await saveSample(db,uuid(),{code:"历史标本-WY"});assert.equal(legacy.data.serial,4001);const originalId=legacy.data.labelId;await ensureFormalLabelRange(db,owner,policy());const label=await db.prepare("SELECT * FROM survey_labels WHERE id=?").bind(originalId).first();assert.equal(label.status,"已绑定");assert.equal(label.sample_id,legacy.id);assert.equal((await lookupLabel(db,owner,{id:originalId})).status,410);
  const updated=await saveSample(db,legacy.id,{...legacy.data,notes:"只补充历史说明"},legacy);assert.equal(updated.data.code,"历史标本-WY");assert.equal(updated.data.serial,4001);assert.equal(updated.data.labelId,originalId);assert.ok((await labelForSample(db,owner,uuid(),confirmed("4001","甲队",{labelId:originalId}),null)).error);
});

test("schema reads and incomplete policy requests do not activate deletion or silently change label ownership",async t=>{
  const {db}=await baseline(t);for(const change of [{confirm:false},{actor:""},{reason:""},{target:4000},{operation:"invalid"}]){assert.equal((await ensureFormalLabelRange(db,owner,{...policy(),...change})).status,422);assert.equal(await formalLabelPolicyActive(db),false);assert.equal(await count(db,"survey_label_tombstones"),0);}assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM survey_labels WHERE status='未绑定'").bind().first()).n,4000);
});
