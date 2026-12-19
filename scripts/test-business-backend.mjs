import test from "node:test";
import assert from "node:assert/strict";
import worker from "../dist/server/index.js";
import { previewBindings } from "./preview.mjs";
import { PLANNED_POINTS } from "../public/field/planned-points.mjs";
import { toStoredPlanData } from "../public/field/plan.mjs";
import { ensurePlanUpdateBackup } from "../worker/plan-update.mjs";
import { ensureAuditSnapshots } from "../worker/audit.mjs";
const origin="https://field.example",account="business-backend-qa",uuid=()=>crypto.randomUUID(),day="2026-11-28";
function request(path,body,owner=account){return new Request(origin+"/api/field/"+path,{method:body?"POST":"GET",headers:{origin,"content-type":"application/json",...(owner?{"oai-authenticated-user-id":owner,"x-survey-account":owner}:{}),"oai-authenticated-user-full-name":encodeURIComponent("具名回归测试人"),"oai-authenticated-user-full-name-encoding":"percent-encoded-utf-8"},...(body?{body:JSON.stringify(body)}:{})});}
async function call(env,path,body,owner=account){const response=await worker.fetch(request(path,body,owner),env);return {status:response.status,body:await response.json()};}
const operation=(kind,data,{id=uuid(),base=0,operation=uuid()}={})=>({kind,id,base,operation,data,action:base?"更新":"创建"});
async function save(env,op,owner=account){const result=await call(env,"record",op,owner);assert.equal(result.status,200,JSON.stringify(result.body));return result.body.record;}
const rejected=result=>assert.ok([409,422].includes(result.status),JSON.stringify(result));

test("plan update transaction preserves exact original records and long weather payloads before new point writes",async()=>{
  const env=previewBindings(),large="x".repeat(24000),at="2024-03-01T00:00:00Z";
  await ensureAuditSnapshots(env.DB);
  await env.DB.prepare("CREATE TABLE weather_checks(id TEXT PRIMARY KEY,raw_json TEXT)").bind().run();
  await env.DB.prepare("INSERT INTO weather_checks(id,raw_json) VALUES (?,?)").bind("old-weather",large).run();
  const original=operation("point",{code:"ORIGINAL-BACKUP",lat:27.5,lng:117.5,notes:large});await historicalRecord(env,original);
  const before=(await env.DB.prepare("SELECT * FROM survey_records").bind().all()).results;
  await ensurePlanUpdateBackup(env.DB);
  assert.deepEqual((await env.DB.prepare("SELECT * FROM plan_backup_f2a99c87_survey_records").bind().all()).results,before);
  assert.equal((await env.DB.prepare("SELECT raw_json FROM plan_backup_f2a99c87_weather_checks").bind().first()).raw_json,large);
  assert.equal((await env.DB.prepare("SELECT * FROM plan_install_backup WHERE table_name='__complete__'").bind().first()).version,"f2a99c87");
  await env.DB.prepare("UPDATE survey_records SET updated_at=?").bind(at).run();await ensurePlanUpdateBackup(env.DB);
  assert.deepEqual((await env.DB.prepare("SELECT * FROM plan_backup_f2a99c87_survey_records").bind().all()).results,before);
});
// Retained monitoring parents are historical isolated fixtures, not new writes
// through the retired production endpoint. Existing sampling links must survive.
async function historicalRecord(env,op) {
  const at="2026-11-28T00:00:00.000Z",payload=JSON.stringify(op.data);await ensureAuditSnapshots(env.DB);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO survey_records(account,kind,id,code_key,revision,payload,created_at,updated_at,last_operation) VALUES(?,?,?,?,?,?,?,?,?)").bind(account,op.kind,op.id,op.data.code.toLowerCase(),1,payload,at,at,op.operation),
    env.DB.prepare("INSERT INTO survey_events(account,operation,kind,record_id,revision,action,note,changes,correction,actor,occurred_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(account,op.operation,op.kind,op.id,1,"创建","历史隔离测试夹具","{}","{}","历史测试人",at),
    env.DB.prepare("INSERT INTO survey_record_snapshots(account,operation,kind,record_id,before_payload,after_payload,actor,occurred_at) VALUES(?,?,?,?,?,?,?,?)").bind(account,op.operation,op.kind,op.id,null,payload,"历史测试人",at),
  ]);
  return {kind:op.kind,id:op.id,revision:1,data:op.data,createdAt:at,updatedAt:at};
}
async function context(env,{monitor=true,observation=false}={}) {
  const point=await save(env,operation("point",{code:"QA-POINT",fungalCode:"L1-01"}));
  const visit=monitor?await historicalRecord(env,operation("monitoringVisit",{code:"L1-01-M01",pointId:point.id,fungalCode:"L1-01",visitNumber:1,monitoringStatus:"监测中",date:day,people:"测试调查员"})):null;
  const obs=observation?await historicalRecord(env,operation("monitorObservation",{code:"L1-01-M01-F001",visitId:visit.id,morphotype:"形态测试单元",bodyCount:1,countMethod:"准确计数",idStatus:"待鉴定"})):null;
  return {point,visit,obs};
}
function groupData(ctx,type="RS",name="根际土",extra={}){return {code:"TEMP-G-"+uuid(),pointId:ctx.point.id,visitId:ctx.visit?.id||"",sampleTypeCode:type,sampleType:name,groupStatus:"计划中",date:day,people:"实际测试采样人",...extra};}
function sampleData(group,replicate=1,extra={}){return {code:"TEMP-"+uuid(),pointId:group.data.pointId,sampleType:group.data.sampleType,sampleTypeCode:group.data.sampleTypeCode,samplingGroupId:group.id,groupCode:"TEMP-旧的排队说明",replicate,originalClass:"独立原始样品",sampleLifeStatus:"待采集",sampleStatus:"计划采样",...extra};}
async function pairing(env,ctx){const pair=await save(env,operation("pairingGroup",{code:"TEMP-P-"+uuid(),pointId:ctx.point.id,visitId:ctx.visit?.id||"",observationId:ctx.obs?.id||"",groupStatus:"计划中"})),body=await save(env,operation("samplingBody",{code:"TEMP-B-"+uuid(),pointId:ctx.point.id,pairingGroupId:pair.id,observationId:ctx.obs?.id||"",bodyOrdinal:1,bodyStatus:"待现场选择"}));return {pair,body};}

test("ordinary groups and R01-R03 samples use actual parent codes and queued TEMP updates retain permanent identities",async()=>{
  const env=previewBindings(),ctx=await context(env),group=await save(env,operation("samplingGroup",groupData(ctx)));assert.equal(group.data.code,"L1-01-M01-RS001");
  const samples=[];for(let n=1;n<=3;n++)samples.push(await save(env,operation("sample",sampleData(group,n))));assert.deepEqual(samples.map(row=>row.data.code),["L1-01-M01-RS001-R01","L1-01-M01-RS001-R02","L1-01-M01-RS001-R03"]);assert.equal(new Set(samples.map(row=>row.data.serial)).size,3);assert.ok(samples.every(row=>row.data.groupCode===group.data.code));
  const original=samples[0],queued=await save(env,operation("sample",{...original.data,code:"TEMP-"+original.id,groupCode:"TEMP-G-outdated",notes:"排队补充"},{id:original.id,base:original.revision}));assert.equal(queued.id,original.id);assert.equal(queued.data.code,original.data.code);assert.equal(queued.data.labelId,original.data.labelId);assert.equal(queued.data.groupCode,group.data.code);
  const second=await save(env,operation("samplingGroup",groupData(ctx)));assert.equal(second.data.code,"L1-01-M01-RS002");
});

test("point-only groups do not invent monitoring batches and legacy business codes remain unchanged",async()=>{
  const env=previewBindings(),ctx=await context(env,{monitor:false}),group=await save(env,operation("samplingGroup",groupData(ctx,"WT","水体")));assert.equal(group.data.code,"QA-POINT-WT001");assert.ok(!group.data.code.includes("M01"));
  const legacy=await save(env,operation("sample",{code:"原网站历史编号-007",pointId:ctx.point.id,sampleStatus:"已采集"})),updated=await save(env,operation("sample",{...legacy.data,notes:"追加流水并保留原编号"},{id:legacy.id,base:legacy.revision}));assert.equal(updated.data.code,"原网站历史编号-007");assert.equal(updated.id,legacy.id);rejected(await call(env,"record",operation("sample",{...updated.data,code:"重新编号"},{id:updated.id,base:updated.revision})));
});

test("paired sample codes come from the actual observation and actual body; mismatched group/body/repeat parents are rejected",async()=>{
  const env=previewBindings(),ctx=await context(env,{observation:true}),a=await pairing(env,ctx),group=await save(env,operation("samplingGroup",groupData(ctx,"CAP","大型真菌菌盖",{pairingGroupId:a.pair.id})));assert.equal(a.pair.data.code,"L1-01-M01-F001");assert.equal(a.body.data.code,"L1-01-M01-F001-B001");assert.equal(group.data.code,"L1-01-M01-F001-CAP");
  const data=sampleData(group,1,{pairingGroupId:a.pair.id,samplingBodyId:a.body.id}),sample=await save(env,operation("sample",data));assert.equal(sample.data.code,"L1-01-M01-F001-B001-CAP01");
  const b=await pairing(env,ctx);assert.equal(b.pair.data.code,"L1-01-M01-F001-P002");
  rejected(await call(env,"record",operation("sample",{...data,code:"TEMP-"+uuid(),replicate:2})));
  rejected(await call(env,"record",operation("sample",{...data,code:"TEMP-"+uuid(),pairingGroupId:b.pair.id,samplingBodyId:b.body.id})));
  rejected(await call(env,"record",operation("sample",{...sample.data,code:sample.data.code,pairingGroupId:b.pair.id,samplingBodyId:b.body.id},{id:sample.id,base:sample.revision})));
  rejected(await call(env,"record",operation("samplingGroup",groupData(ctx,"RS","根际土",{pairingGroupId:a.pair.id}))));
});

test("concurrent group creation allocates distinct permanent codes and duplicate biological slots cannot inflate counts",async()=>{
  const env=previewBindings(),ctx=await context(env),results=await Promise.all([call(env,"record",operation("samplingGroup",groupData(ctx))),call(env,"record",operation("samplingGroup",groupData(ctx)))]);assert.ok(results.every(result=>result.status===200),JSON.stringify(results));const codes=results.map(result=>result.body.record.data.code);assert.equal(new Set(codes).size,2);
  const group=results[0].body.record,samples=await Promise.all([call(env,"record",operation("sample",sampleData(group))),call(env,"record",operation("sample",sampleData(group)))]);assert.equal(samples.filter(result=>result.status===200).length,1);samples.filter(result=>result.status!==200).forEach(rejected);assert.equal((await env.DB.prepare("SELECT COUNT(*) AS n FROM survey_records WHERE kind='sample'").bind().first()).n,1);
});

test("paired body ordinal and type slots are unique, and cross-account parents are unusable",async()=>{
  const env=previewBindings(),ctx=await context(env),a=await pairing(env,ctx);
  rejected(await call(env,"record",operation("samplingBody",{code:"TEMP-B-"+uuid(),pointId:ctx.point.id,pairingGroupId:a.pair.id,bodyOrdinal:1,bodyStatus:"待现场选择"})));
  const group=await save(env,operation("samplingGroup",groupData(ctx,"STI","大型真菌菌柄",{pairingGroupId:a.pair.id})));rejected(await call(env,"record",operation("samplingGroup",groupData(ctx,"STI","大型真菌菌柄",{pairingGroupId:a.pair.id}))));
  rejected(await call(env,"record",operation("sample",sampleData(group,1,{pairingGroupId:a.pair.id,samplingBodyId:a.body.id})),"foreign-account"));
});

test("void or reviewed-not-applicable slots permit recollection with a fresh code and serial while retaining old evidence",async()=>{
  for(const status of ["作废","不适用"]) {
    const env=previewBindings(),ctx=await context(env),group=await save(env,operation("samplingGroup",groupData(ctx))),original=await save(env,operation("sample",sampleData(group)));
    const retired=await save(env,operation("sample",{...original.data,sampleLifeStatus:status,notes:"真实补采原因",notApplicableReason:status==="不适用"?"现场材料条件不适用":"",reviewStatus:status==="不适用"?"已通过":"待审核"},{id:original.id,base:original.revision}));
    const replacement=await save(env,operation("sample",sampleData(group)));assert.equal(retired.data.code,original.data.code);assert.match(replacement.data.code,/-R01-RES\d{3}$/);assert.notEqual(replacement.id,original.id);assert.notEqual(replacement.data.serial,original.data.serial);assert.equal((await env.DB.prepare("SELECT COUNT(*) AS n FROM survey_records WHERE kind='sample'").bind().first()).n,2);
    const history=await call(env,"history?kind=sample&id="+original.id);assert.equal(history.body.snapshots.length,2);assert.equal(history.body.snapshots[1].after.sampleLifeStatus,status);
  }
});

test("planned identities stay protected while retired monitoring writes preserve historical records and audit",async()=>{
  const env=previewBindings(),planned=PLANNED_POINTS.find(row=>row.data.fungalCode);rejected(await call(env,"record",operation("point",{...planned.data,code:"错误改号"},{id:planned.id})));const point=await save(env,operation("point",toStoredPlanData("point",planned.id,planned.data),{id:planned.id}));
  for(const change of [{code:"新号"},{fungalCode:"L9-99"},{plannedId:""}])rejected(await call(env,"record",operation("point",{...point.data,...change},{id:point.id,base:point.revision})));
  const originalOp=operation("monitoringVisit",{code:point.data.fungalCode+"-M01",pointId:point.id,fungalCode:point.data.fungalCode,visitNumber:1,monitoringStatus:"未监测"}),visit=await historicalRecord(env,originalOp),before=(await call(env,"backup")).body;
  const acknowledgement=await call(env,"record",originalOp);assert.equal(acknowledgement.status,200);assert.equal(acknowledgement.body.record.id,visit.id);
  for(const kind of ["monitoringVisit","monitorObservation","monitorPhoto"]){const result=await call(env,"record",operation(kind,{code:"RETIRED-"+kind}));assert.equal(result.status,410);assert.equal(result.body.code,"retired-monitoring");}
  const changed=await call(env,"record",operation("monitoringVisit",{...visit.data,visitNumber:2,code:point.data.fungalCode+"-M02"},{id:visit.id,base:visit.revision}));assert.equal(changed.status,410);
  const after=(await call(env,"backup")).body;for(const section of ["records","events","snapshots"])assert.deepEqual(after[section],before[section]);
  const feed=await call(env,"pull?after=0");assert.ok(feed.body.records.some(row=>row.kind==="monitoringVisit"&&row.id===visit.id));
  const history=await call(env,"history?kind=monitoringVisit&id="+visit.id);assert.equal(history.status,200);assert.equal(history.body.snapshots.length,1);assert.equal(history.body.snapshots[0].after.code,visit.data.code);
  assert.throws(()=>env.DB.prepare("UPDATE survey_records SET payload=? WHERE account=? AND kind='point' AND id=?").bind(JSON.stringify({...point.data,fungalCode:"L9-99"}),account,point.id).run(),/planned_identity_protected/);
});

async function inventoryContext(env){const samples=[await save(env,operation("sample",{code:"INV-S1"})),await save(env,operation("sample",{code:"INV-S2"}))],box=await save(env,operation("storageBox",{code:"INV-BOX",lab:"真实库房",layoutRows:9,layoutColumns:9,actualTemperature:-196}));return {samples,box};}
const placementData=(sample,box,wellCode="A01")=>({sampleId:sample.id,boxId:box.id,wellCode,placementStatus:"在库",quantity:null,unit:"",receivedAt:"2026-11-28T00:00:00Z",people:"实际接收测试人"});
test("inventory active-well database constraint survives concurrent placements; exit then receipt retains history",async()=>{
  const env=previewBindings(),{samples,box}=await inventoryContext(env),attempts=await Promise.all(samples.map(sample=>call(env,"record",operation("inventoryPlacement",placementData(sample,box,"a1")))));assert.equal(attempts.filter(result=>result.status===200).length,1);attempts.filter(result=>result.status!==200).forEach(rejected);
  const stored=attempts.find(result=>result.status===200).body.record;assert.equal(stored.data.wellCode,"A01");const released=await save(env,operation("inventoryPlacement",{...stored.data,placementStatus:"已出库",releasedAt:"2026-11-28T01:00:00Z",releasedBy:"实际出库人",releaseReason:"真实移库"},{id:stored.id,base:stored.revision}));
  await save(env,operation("inventoryPlacement",placementData(samples.find(row=>row.id===stored.data.sampleId),box,"A02")));assert.equal(released.data.placementStatus,"已出库");assert.equal((await env.DB.prepare("SELECT COUNT(*) AS n FROM survey_records WHERE kind='inventoryPlacement'").bind().first()).n,2);assert.equal((await env.DB.prepare("SELECT COUNT(*) AS n FROM survey_records WHERE kind='sample'").bind().first()).n,2);
});

test("inventory active-sample constraint rejects concurrent different wells and real layouts reject out-of-range wells",async()=>{
  const env=previewBindings(),{samples,box}=await inventoryContext(env),attempts=await Promise.all(["A01","A02"].map(well=>call(env,"record",operation("inventoryPlacement",placementData(samples[0],box,well)))));assert.equal(attempts.filter(result=>result.status===200).length,1);attempts.filter(result=>result.status!==200).forEach(rejected);
  rejected(await call(env,"record",operation("inventoryPlacement",placementData(samples[1],box,"J01"))));const foreign=await call(env,"record",operation("inventoryPlacement",placementData(samples[1],box,"B01")),"foreign-account");rejected(foreign);
});

test("authenticated history and ledger backup expose only actual own-account snapshots and remain read-only",async()=>{
  const env=previewBindings(),op=operation("point",{code:"AUDIT-POINT",notes:"原始内容"}),point=await save(env,op);await save(env,operation("point",{...point.data,notes:"修改内容"},{id:point.id,base:point.revision}));await call(env,"record",op);
  const first=await call(env,"history?kind=point&id="+point.id+"&limit=1");assert.equal(first.status,200);assert.equal(first.body.more,true);assert.equal(first.body.snapshots[0].before,null);assert.equal(first.body.snapshots[0].actor,"具名回归测试人");const second=await call(env,"history?kind=point&id="+point.id+"&after="+first.body.cursor);assert.equal(second.body.snapshots[0].before.notes,"原始内容");assert.equal(second.body.snapshots[0].after.notes,"修改内容");assert.equal(second.body.more,false);
  assert.equal((await call(env,"history?kind=point&id="+point.id,null,"foreign-account")).body.snapshots.length,0);assert.equal((await call(env,"history?kind=point&id="+point.id,null,null)).status,401);assert.equal((await call(env,"history?kind=point&id="+point.id+"&limit=51")).status,422);
  const backup=await call(env,"backup");assert.equal(backup.status,200);assert.equal(backup.body.records.length,1);assert.equal(backup.body.events.length,2);assert.equal(backup.body.snapshots.length,2);assert.equal(backup.body.scope.includesAttachments,false);assert.equal((await call(env,"backup",null,"foreign-account")).body.records.length,0);assert.equal((await call(env,"restore",backup.body)).status,404);
});
