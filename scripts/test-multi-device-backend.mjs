import {quickControllerDocument,confirmQuickSave} from "./fixtures/quick-controller-dom.mjs";
import {archivedGroup} from "./fixtures/archived-point.mjs";
import {DOMParser} from "@xmldom/xmldom";
import {buildStepPosition,readStepFile} from "../public/field/two-step-data.mjs";
import {wxResolveContext} from "../public/field/weather-core.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {IDBFactory} from "fake-indexeddb";
import worker from "../dist/server/index.js";
import {previewBindings} from "./preview.mjs";
import {createQuickSamplingController,quickGroupSlots} from "../public/field/quick-sampling.mjs";
import {PLANNED_POINTS} from "../public/field/planned-points.mjs";
import {prepareOfflineData} from "../public/field/offline.mjs";
import {readFile} from "node:fs/promises";
import {currentPlanPoints,displayPlanRecord} from "../public/field/plan.mjs";

async function setup(t){
  const names=["indexedDB","localStorage","navigator","document","addEventListener","BroadcastChannel","setInterval"],prior=new Map(names.map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)])),env=previewBindings(),account="shared-project-fixture",controllers=[],devices=[];
  let signedIn=true,intercept=async response=>response;
  const globals={navigator:{onLine:true},document:quickControllerDocument(),addEventListener:()=>{},BroadcastChannel:class{postMessage(){}},setInterval:()=>0};
  for(const [name,value]of Object.entries(globals))Object.defineProperty(globalThis,name,{value,writable:true,configurable:true});
  t.mock.method(globalThis,"fetch",async(path,options={})=>{const headers=new Headers(options.headers);if(signedIn)headers.set("oai-authenticated-user-id",account);headers.set("oai-authenticated-user-full-name","synthetic shared-account user");const response=await worker.fetch(new Request("https://field.example"+path,{...options,headers}),env);return intercept(response,path,options);});
  t.after(()=>{for(const c of controllers)c.dispose();for(const [name,descriptor]of prior)if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];});
  async function device(name){
    const saved=new Map(),factory=new IDBFactory(),local={getItem:key=>saved.get(key)||null,setItem:(key,value)=>saved.set(key,value)},state={rows:[],quick:{entries:{}}},messages=[];
    const select=()=>{Object.defineProperty(globalThis,"indexedDB",{value:factory,writable:true,configurable:true});Object.defineProperty(globalThis,"localStorage",{value:local,writable:true,configurable:true});};select();
    const store=await import("../public/field/storage.mjs?device="+crypto.randomUUID());await store.initialize({onUpdate:async()=>{state.rows=(await store.snapshot()).records;},onStatus:()=>{}});
    const controller=createQuickSamplingController({getState:()=>state,canPersist:store.active,ensureStorage:store.restoreLocalWorkspace,saveRecord:store.saveLocal,saveBatch:store.saveLocalBatch,onChange(){},toast:message=>messages.push(message),modal(title,body,info){if(!["q-review","q-switch"].includes(info?.type))throw new Error("unexpected modal");},readCache:store.readMeta,writeCache:store.writeMeta});controllers.push(controller);
    const result={store,state,controller,messages,select,name,saved,factory,local};devices.push(result);return result;
  }
  async function collect(d,code,point=PLANNED_POINTS[0]){d.select();if(!(await d.store.snapshot()).records.some(r=>r.kind==="point"&&r.id===point.id))await d.store.saveLocalBatch([structuredClone(point)],[],{bootstrap:true});d.state.quick={pointChoice:point.id,entries:{},sampleTypeCode:"RS",common:{people:d.name,habitat:"常绿阔叶林"}};await d.controller.handle("quick-add-group");const slot=quickGroupSlots(d.state.rows,d.state.quick.groupId)[0];assert.ok(slot,d.messages.join(";"));d.state.quick.entries[slot.id]=code;d.state.quick.confirmed=true;d.state.quick.independent=true;await confirmQuickSave(d.controller);assert.ok((await d.store.snapshot()).records.some(row=>row.kind==="sample"),d.messages.join(";"));}
  async function count(){return Number((await env.DB.prepare("SELECT COUNT(*) AS n FROM survey_records WHERE account=? AND kind='sample'").bind(account).first()).n);}
  return {device,collect,count,intercept:fn=>{intercept=fn;},auth:value=>{signedIn=value;},offline:()=>{globals.navigator.onLine=false;},online:()=>{globals.navigator.onLine=true;}};
}

test("two devices under one project account can independently sample offline and merge different samples",async t=>{
  const f=await setup(t),a=await f.device("合成甲组"),b=await f.device("合成乙组");f.offline();await f.collect(a,"101");await f.collect(b,"102");assert.equal(await f.count(),0);
  f.online();await Promise.all([a.store.syncNow(),b.store.syncNow()]);await Promise.all([a.store.syncNow(),b.store.syncNow()]);assert.equal(await f.count(),2);
  for(const d of [a,b]){const data=await d.store.snapshot();assert.equal(data.queue.length,0,JSON.stringify(data.queue.map(op=>({kind:op.kind,problem:op.problem,changedKeys:Object.keys(op.data).filter(key=>JSON.stringify(op.data[key])!==JSON.stringify(op.problem?.record?.data?.[key]))}))));assert.deepEqual(data.records.filter(row=>row.kind==="sample").map(row=>row.data.code).sort(),["0101","0102"]);}
});

test("duplicate physical numbers from separate offline devices are retained as conflicts instead of overwriting",async t=>{
  const f=await setup(t),a=await f.device("合成甲组"),b=await f.device("合成乙组");f.offline();await f.collect(a,"201");await f.collect(b,"201");f.online();await a.store.syncNow();await b.store.syncNow();assert.equal(await f.count(),1);
  const data=await b.store.snapshot(),pending=data.queue.find(op=>op.kind==="sample");assert.ok(pending?.problem);assert.equal(pending.data.code,"0201");assert.equal(pending.data.people,"合成乙组");assert.ok(data.records.some(row=>row.kind==="sample"&&row.id===pending.id));
});

test("concurrent offline edits to one saved page preserve the later device's changes for review",async t=>{
  const f=await setup(t),a=await f.device("合成甲组");f.offline();await f.collect(a,"301");f.online();await a.store.syncNow();const b=await f.device("合成乙组"),original=(await b.store.snapshot()).records.find(row=>row.kind==="samplingEvent");f.offline();
  for(const [d,weather]of [[a,"晴"],[b,"阴"]]){const row=(await d.store.snapshot()).records.find(row=>row.id===original.id);await d.store.saveLocal({kind:row.kind,id:row.id,base:row.revision,data:{...row.data,weather},action:"更新"});}
  f.online();await a.store.syncNow();await b.store.syncNow();const pending=(await b.store.snapshot()).queue.find(op=>op.id===original.id);assert.equal(pending.problem.code,"revision");assert.equal(pending.data.weather,"阴");assert.equal(pending.problem.record.data.weather,"晴");
});

test("a first device can collect with unavailable login, then upload its complete local data after sign-in",async t=>{
  const f=await setup(t);f.auth(false);const d=await f.device("合成本机采样人员");assert.equal(d.store.localOnly(),true);f.offline();await f.collect(d,"401");assert.equal(await f.count(),0);
  const sample=(await d.store.snapshot()).records.find(row=>row.kind==="sample"),bytes=new TextEncoder().encode("synthetic device original"),file={id:crypto.randomUUID(),name:"本机原图.png",type:"image/png",size:bytes.length},sha256=[...new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))].map(value=>value.toString(16).padStart(2,"0")).join("");
  await d.store.saveLocal({kind:"fieldPhoto",id:crypto.randomUUID(),base:0,action:"创建",data:{code:"PHOTO-"+crypto.randomUUID(),pointId:sample.data.pointId,eventId:sample.data.eventId,sampleId:sample.id,photoCategory:"样品",date:"2026-12-03",sha256,files:[file]},files:[{id:file.id,blob:new Blob([bytes])}]});
  f.online();f.auth(true);await d.store.syncNow();assert.equal(d.store.localOnly(),false);assert.equal(await f.count(),1);const saved=await d.store.snapshot();assert.equal(saved.queue.length,0);assert.equal(saved.records.find(row=>row.id===sample.id).data.people,"合成本机采样人员");assert.deepEqual(new Uint8Array(await (await d.store.fieldAPI("/file/"+file.id,{raw:true})).arrayBuffer()),bytes);
  d.select();const reopened=await import("../public/field/storage.mjs?reopened="+crypto.randomUUID());await reopened.initialize({onUpdate(){},onStatus(){}});assert.equal(reopened.localOnly(),false);assert.equal((await reopened.snapshot()).records.filter(row=>row.kind==="sample").length,1);assert.equal(await f.count(),1);
});

test("device data joins an existing account without replacing edited canonical points",async t=>{
  const f=await setup(t),a=await f.device("合成已有账号");f.offline();await f.collect(a,"501");let point=(await a.store.snapshot()).records.find(row=>row.kind==="point");await a.store.saveLocal({kind:"point",id:point.id,base:point.revision,action:"更新",data:{...point.data,notes:"云端已核实的现场记录"}});f.online();await a.store.syncNow();
  f.offline();const d=await f.device("合成离线新设备");await d.store.saveLocalBatch([structuredClone(PLANNED_POINTS[0])],[],{bootstrap:true});await f.collect(d,"502");f.online();await d.store.syncNow();
  const data=await d.store.snapshot();assert.equal(data.queue.length,0);assert.equal(data.records.find(row=>row.kind==="point").data.notes,"云端已核实的现场记录");assert.deepEqual(data.records.filter(row=>row.kind==="sample").map(row=>row.data.code).sort(),["0501","0502"]);assert.equal(await f.count(),2);
});

test("sampling writes during the first cloud login finish before device data is adopted",async t=>{
  const f=await setup(t);f.offline();const d=await f.device("合成断续联网设备");await f.collect(d,"601");const sample=(await d.store.snapshot()).records.find(row=>row.kind==="sample");f.online();
  await Promise.all([d.store.syncNow(),d.store.saveLocal({kind:"sample",id:sample.id,base:sample.revision,data:{...sample.data,notes:"登录同步期间继续填写的现场备注"},action:"更新"})]);await d.store.syncNow();const data=await d.store.snapshot();assert.equal(data.queue.length,0);assert.equal(data.records.find(row=>row.id===sample.id).data.notes,"登录同步期间继续填写的现场备注");assert.equal(await f.count(),1);
});

test("an existing account can initialize all bundled plans offline and later keep authoritative cloud edits",async t=>{
  const f=await setup(t),blank=await f.device("合成空白缓存设备"),a=await f.device("合成已有记录设备");f.offline();await f.collect(a,"701");const point=(await a.store.snapshot()).records.find(row=>row.kind==="point");await a.store.saveLocal({kind:"point",id:point.id,base:point.revision,data:{...point.data,notes:"已联网确认的原位点资料"},action:"更新"});f.online();await a.store.syncNow();
  f.offline();blank.select();const plan=await prepareOfflineData((await blank.store.snapshot()).records);await blank.store.saveLocalBatch(plan.records,[],{bootstrap:true});f.online();await blank.store.syncNow();const data=await blank.store.snapshot();assert.equal(data.queue.length,0);assert.equal(data.records.find(row=>row.id===point.id).data.notes,"已联网确认的原位点资料");assert.equal(data.records.filter(row=>row.kind==="sample").length,1);
});
test("a lost original-file receipt retains local bytes and the outbox, then resumes with checksum confirmation",async t=>{
  const f=await setup(t),d=await f.device("合成iPhone离线设备");f.offline();await f.collect(d,"801");const sample=(await d.store.snapshot()).records.find(row=>row.kind==="sample"),blob=new Blob(["synthetic original after interrupted mountain network"]),file={id:crypto.randomUUID(),name:"interrupted.jpg",type:"image/jpeg",size:blob.size},sha256=[...new Uint8Array(await crypto.subtle.digest("SHA-256",await blob.arrayBuffer()))].map(n=>n.toString(16).padStart(2,"0")).join("");
  await d.store.saveLocal({kind:"fieldPhoto",id:crypto.randomUUID(),base:0,action:"创建",data:{code:"PHOTO-"+crypto.randomUUID(),pointId:sample.data.pointId,eventId:sample.data.eventId,sampleId:sample.id,photoCategory:"土壤样品",sha256,files:[file]},files:[{id:file.id,blob}]});let lost=false,uploads=0;f.intercept(async(response,path,options)=>{if(path.includes("/file/")&&options.method==="PUT"){uploads++;assert.equal(new Headers(options.headers).get("x-file-sha256"),sha256);if(!lost){lost=true;throw new Error("synthetic response lost after server storage");}}return response;});f.online();await d.store.syncNow();let ledger=await d.store.snapshot();assert.ok(ledger.queue.some(op=>op.kind==="fieldPhoto"));assert.equal(await (await d.store.attachmentBlob(file)).text(),await blob.text());
  await d.store.syncNow();ledger=await d.store.snapshot();assert.equal(ledger.queue.length,0);assert.equal(ledger.records.filter(row=>row.kind==="fieldPhoto").length,1);assert.equal(uploads,2);assert.equal(await (await d.store.fieldAPI("/file/"+file.id,{raw:true})).text(),await blob.text());assert.equal((await d.store.localAttachmentStatus()).local,1);
});
test("an incomplete server record receipt never removes the pending change and can retry idempotently",async t=>{
  const f=await setup(t),d=await f.device("合成回执中断设备");f.offline();await f.collect(d,"802");let broken=false;f.intercept(async(response,path,options)=>{if(!broken&&path.endsWith("/record")&&options.method==="POST"){broken=true;return Response.json({});}return response;});f.online();await d.store.syncNow();assert.ok((await d.store.snapshot()).queue.length>0);await d.store.syncNow();assert.equal((await d.store.snapshot()).queue.length,0);assert.equal(await f.count(),1);
});
test("a wrong original checksum receipt leaves the photo pending even after the server accepted its bytes",async t=>{
  const f=await setup(t),d=await f.device("合成校验设备");f.offline();await f.collect(d,"803");const sample=(await d.store.snapshot()).records.find(row=>row.kind==="sample"),blob=new Blob(["synthetic checksum original"]),file={id:crypto.randomUUID(),name:"checksum.jpg",type:"image/jpeg",size:blob.size},sha256=[...new Uint8Array(await crypto.subtle.digest("SHA-256",await blob.arrayBuffer()))].map(n=>n.toString(16).padStart(2,"0")).join("");await d.store.saveLocal({kind:"fieldPhoto",id:crypto.randomUUID(),base:0,action:"创建",data:{code:"PHOTO-"+crypto.randomUUID(),pointId:sample.data.pointId,eventId:sample.data.eventId,sampleId:sample.id,photoCategory:"样品",sha256,files:[file]},files:[{id:file.id,blob}]});
  f.intercept(async(response,path,options)=>path.includes("/file/")&&options.method==="PUT"?Response.json({id:file.id,sha256:"0".repeat(64)}):response);f.online();await d.store.syncNow();assert.ok((await d.store.snapshot()).queue.some(op=>op.kind==="fieldPhoto"));assert.equal(await (await d.store.attachmentBlob(file)).text(),await blob.text());f.intercept(async response=>response);await d.store.syncNow();assert.equal((await d.store.snapshot()).queue.length,0);
});

test("new devices share exactly one new plan while an older offline device uploads its own legacy samples and original bytes",async t=>{
  const f=await setup(t),old=await f.device("合成旧方案离线设备"),a=await f.device("合成新版甲设备"),b=await f.device("合成新版乙设备"),previous=JSON.parse(await readFile(new URL("../data/plans/previous-163.json",import.meta.url))).points,legacy=previous.find(row=>row.data.code==="L5-09");
  f.offline();old.select();await old.store.saveLocalBatch(previous,[],{bootstrap:true});await archivedGroup(old.store,legacy,old.name,"901");
  const sample=(await old.store.snapshot()).records.find(row=>row.kind==="sample"),blob=new Blob(["synthetic pre-upgrade original bytes"]),file={id:crypto.randomUUID(),name:"legacy-offline.jpg",type:"image/jpeg",size:blob.size},sha256=[...new Uint8Array(await crypto.subtle.digest("SHA-256",await blob.arrayBuffer()))].map(n=>n.toString(16).padStart(2,"0")).join("");
  await old.store.saveLocal({kind:"fieldPhoto",id:crypto.randomUUID(),base:0,action:"创建",data:{code:"PHOTO-"+crypto.randomUUID(),pointId:legacy.id,eventId:sample.data.eventId,sampleId:sample.id,photoCategory:"样品",sha256,files:[file]},files:[{id:file.id,blob}]});
  for(const device of [a,b]){device.select();const plan=await prepareOfflineData((await device.store.snapshot()).records);await device.store.saveLocalBatch(plan.records,[],{bootstrap:true});}
  f.online();await a.store.syncNow();await b.store.syncNow();await old.store.syncNow();await a.store.syncNow();await b.store.syncNow();
  for(const device of [old,a,b]){const ledger=await device.store.snapshot();assert.equal(ledger.queue.length,0,JSON.stringify(ledger.queue.map(op=>({id:op.id,problem:op.problem}))));assert.equal(ledger.records.filter(row=>row.kind==="point").length,326);assert.equal(currentPlanPoints(ledger.records).length,163);assert.equal(ledger.records.find(row=>row.id===sample.id).data.pointId,legacy.id);assert.equal(ledger.records.find(row=>row.id===legacy.id).data.lat,legacy.data.lat);const next=ledger.records.find(row=>row.kind==="point"&&displayPlanRecord(row).data.code==="L5-09"&&row.id!==legacy.id);assert.ok(next);assert.notEqual(next.data.code,legacy.data.code);}
  assert.equal(await (await old.store.fieldAPI("/file/"+file.id,{raw:true})).text(),await blob.text());assert.equal(await f.count(),1);
});

test("a retired visit with no server copy remains in the outbox without blocking later field samples",async t=>{
  const f=await setup(t);
  f.offline();
  const d=await f.device("离线回归设备");
  const previous=JSON.parse(await readFile(new URL("../data/plans/previous-163.json",import.meta.url))).points;
  const old=previous.find(p=>p.data.fungalCode);
  const {monitoringVisitId}=await import("../public/field/monitoring.mjs");
  const visit={kind:"monitoringVisit",id:await monitoringVisitId(old.id,1),data:{
    code:old.data.fungalCode+"-M01",pointId:old.id,fungalCode:old.data.fungalCode,
    visitNumber:1,monitoringStatus:"未监测",monitoringBoundaryStatus:"待核实",files:[]}};
  await d.store.saveLocalBatch([old,visit],[],{bootstrap:true});
  const pending=(await d.store.snapshot()).queue.find(op=>op.id===visit.id);
  await f.collect(d,"906");
  f.online();await d.store.syncNow();
  assert.equal(await f.count(),1,"subsequent samples must reach the server even if a visit was rejected");
  const saved=await d.store.snapshot();
  assert.deepEqual(saved.queue.map(op=>op.operation),[pending.operation]);
  assert.deepEqual(saved.queue[0].data,pending.data);
  assert.equal(saved.queue[0].problem.code,"retired-monitoring");
  assert.deepEqual(saved.records.find(row=>row.id===visit.id).data,pending.data);
  await d.store.syncNow();
  assert.equal((await d.store.snapshot()).queue[0].operation,pending.operation);
  assert.equal(await f.count(),1);
});

test("two-step markers are saved offline with the original file and linked to samples after sync on another device",async t=>{
  const f=await setup(t),d=await f.device("合成离线采样组"),point=PLANNED_POINTS[0];f.offline();
  await d.store.saveLocalBatch([structuredClone(point)],[],{bootstrap:true});
  d.state.quick={pointChoice:point.id,entries:{},sampleTypeCode:"RS",common:{people:d.name,habitat:"常绿阔叶林"}};
  await d.controller.handle("quick-common");
  const scope=d.controller.terrainContext();
  assert.ok(scope.eventId,d.messages.join(","));
  const file=new File(['<gpx><wpt lat="27.536" lon="117.5101"><name>实采甲</name><ele>451</ele><time>2026-06-09T20:12:16Z</time></wpt></gpx>'],"实采.gpx");
  const parsed=await readStepFile(file,{DOMParserClass:DOMParser});
  const set=buildStepPosition({rows:d.state.rows,scope,parsed,values:{mark:parsed.candidates[0].id,confirmed:"on",person:d.name}});
  await d.store.saveLocalBatch(set.records,set.files);
  await d.controller.associatePhotoGPS({...scope,waypointId:set.waypointId});
  await d.controller.handle("quick-add-group");
  const slot=quickGroupSlots(d.state.rows,d.state.quick.groupId)[0];
  assert.ok(slot,d.messages.join(","));
  d.state.quick.entries[slot.id]="907";d.state.quick.confirmed=true;d.state.quick.independent=true;
  await confirmQuickSave(d.controller);
  const before=await d.store.snapshot();
  assert.ok(before.queue.length>0);assert.equal(await f.count(),0);
  function check(snapshot){
    const rows=snapshot.records,event=rows.find(r=>r.id===scope.eventId),sample=rows.find(r=>r.kind==="sample"&&r.data.code==="0907");
    assert.equal(event.data.gpsWaypointId,set.waypointId);assert.ok(sample,d.messages.join(","));
    assert.equal(sample.data.eventId,event.id);
    assert.equal(rows.find(r=>r.id===point.id).data.lng,point.data.lng);
    assert.equal(rows.find(r=>r.id===set.waypointId).data.positionSource,"两步路");
    const ctx=wxResolveContext(rows,"sample",sample.id);
    assert.deepEqual([ctx.lng,ctx.lat,ctx.elevation],[117.5101,27.536,451]);
    return rows.find(r=>r.kind==="gpsImportBatch").data.files[0];
  }
  assert.equal(await (await d.store.attachmentBlob(check(before))).text(),await file.text());
  f.online();await d.store.syncNow();
  const sync=await d.store.snapshot();
  assert.equal(sync.queue.length,0,JSON.stringify(sync.queue.map(o=>[o.kind,o.problem?.message])));
  assert.equal(await f.count(),1);
  const second=await f.device("合成复核组");await second.store.syncNow();
  const attachment=check(await second.store.snapshot());
  assert.equal(await (await second.store.attachmentBlob(attachment)).text(),await file.text());
});

test("selecting another point before starting sampling will not carry over a manual two-step marker",async t=>{
  const f=await setup(t),d=await f.device("合成手填组"),point=PLANNED_POINTS[0];f.offline();
  await d.store.saveLocalBatch([structuredClone(point)],[],{bootstrap:true});
  d.state.quick={pointChoice:point.id,entries:{},sampleTypeCode:"RS",common:{people:d.name,habitat:"常绿阔叶林"}};
  const scope=d.controller.terrainContext();
  const set=buildStepPosition({rows:d.state.rows,scope,values:{lng:"117.5101",lat:"27.536",person:d.name,confirmed:"on"}});
  await d.store.saveLocalBatch(set.records,set.files);
  await d.controller.associatePhotoGPS({...scope,waypointId:set.waypointId});
  assert.equal(d.state.quick.common.gpsWaypointId,set.waypointId);
  await d.store.saveLocalBatch([structuredClone(PLANNED_POINTS[1])],[],{bootstrap:true});await d.controller.openFor({pointId:PLANNED_POINTS[1].id});await d.controller.handle("quick-accept-switch");
  assert.ok(!d.state.quick.common.gpsWaypointId);
  assert.equal((await d.store.snapshot()).records.find(r=>r.id===set.waypointId).data.pointId,point.id);
});
