import {quickControllerDocument,confirmQuickSave} from "./fixtures/quick-controller-dom.mjs";
import {archivedGroup} from "./fixtures/archived-point.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {IDBFactory,forceCloseDatabase} from "fake-indexeddb";
import {createQuickSamplingController,quickGroupSlots} from "../public/field/quick-sampling.mjs";
import {probeOfflineStorage} from "../public/field/offline.mjs";
import {prepareOfflineData,offlineLocalData} from "../public/field/offline.mjs";
import {PLANNED_POINTS} from "../public/field/planned-points.mjs";
import {makeExifPhoto} from "./fixtures/photo-exif.mjs";
import {parsePhotoGPS} from "../public/field/photo-gps-data.mjs";
import {makePhotoGPSRecords} from "../public/field/photo-gps.mjs";
import {makePhoneWaypoint,checkedPhoneFix} from "../public/field/phone-location.mjs";
import {readFile} from "node:fs/promises";
import {quickPointChoices} from "../public/field/quick-points.mjs";
import {renderQuickSamplingPage} from "../public/field/quick-sampling.mjs";

const registry="wuyishan-field-local-state",fresh=()=>import("../public/field/storage.mjs?qa="+crypto.randomUUID());
const request=req=>new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
function setup(t){
  const names=["indexedDB","localStorage","navigator","document","addEventListener","BroadcastChannel","setInterval"],original=new Map(names.map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)])),saved=new Map(),listeners=new Map(),state={rows:[],quick:{entries:{}}},factory=new IDBFactory(),connections=[],controllers=[];
  const open=factory.open.bind(factory);factory.open=(...args)=>{const req=open(...args);req.addEventListener("success",()=>{if(String(args[0]).startsWith("wuyishan-field-v1-"))connections.push(req.result);});return req;};
  const globals={indexedDB:factory,localStorage:{getItem:key=>saved.get(key)||null,setItem:(key,value)=>saved.set(key,value),removeItem:key=>saved.delete(key)},navigator:{onLine:true},document:quickControllerDocument({listeners}),addEventListener:()=>{},BroadcastChannel:class{postMessage(){}},setInterval:()=>0};
  for(const [name,value]of Object.entries(globals))Object.defineProperty(globalThis,name,{value,writable:true,configurable:true});
  let account="offline-fixture-account",fetches=0,network=true;
  t.mock.method(globalThis,"fetch",async url=>{fetches++;if(!network)throw new Error("network disconnected");const path=String(url);if(path.endsWith("/session"))return Response.json({account,actor:"合成测试人员"});if(path.includes("/pull?"))return Response.json({records:[],events:[],cursor:0,more:false});throw new Error("unexpected network call: "+path);});
  t.after(()=>{for(const controller of controllers)controller.dispose();for(const db of connections)try{db.close();}catch{}for(const [name,descriptor]of original)if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];});
  async function boot(storage){return storage.initialize({onUpdate:async()=>{state.rows=(await storage.snapshot()).records;},onStatus:()=>{}});}
  async function prepare(){const store=await fresh();await boot(store);await store.saveLocalBatch([structuredClone(PLANNED_POINTS[0])]);network=false;globals.navigator.onLine=false;fetches=0;return store;}
  function controller(storage,options={}){const modals=[],messages=[];const c=createQuickSamplingController({getState:()=>state,modal:(...args)=>modals.push(args),canPersist:storage.active,ensureStorage:storage.restoreLocalWorkspace,saveRecord:storage.saveLocal,saveBatch:storage.saveLocalBatch,onChange:()=>{},toast:message=>messages.push(message),readCache:storage.readMeta,writeCache:storage.writeMeta,...options});controllers.push(c);return {c,modals,messages};}
  return {state,saved,factory,connections,listeners,boot,prepare,controller,fetches:()=>fetches,setAccount:value=>{account=value;},setOnline:value=>{network=value;globals.navigator.onLine=value;}};
}

test("offline start and group creation wait for real IndexedDB restoration without a sync modal or network",async t=>{
  const f=setup(t);await f.prepare();f.saved.delete("wuyishan-field-account");const store=await fresh(),boot=f.boot(store),ui=f.controller(store);f.state.quick={pointChoice:PLANNED_POINTS[0].id,entries:{},sampleTypeCode:"RS"};
  await ui.c.handle("quick-common");await boot;assert.equal(ui.modals.length,0);assert.equal(f.state.rows.filter(row=>row.kind==="samplingEvent").length,1);
  for(const [type,expected]of [["RS",3],["FUNGAL_SET",12],["WATER_SET",9]]){f.state.quick.sampleTypeCode=type;await ui.c.handle("quick-add-group");assert.equal(quickGroupSlots(f.state.rows,f.state.quick.groupId).length,expected);}
  assert.equal(f.fetches(),0);assert.ok((await store.snapshot()).queue.length>0);assert.equal(ui.modals.length,0);
});

test("a force-closed local connection is reopened before sampling actions and retains saved records",async t=>{
  const f=setup(t),store=await f.prepare(),ui=f.controller(store);forceCloseDatabase(f.connections.at(-1));await new Promise(setImmediate);assert.equal(store.active(),false);
  f.state.quick={pointChoice:PLANNED_POINTS[0].id,entries:{},sampleTypeCode:"BK"};await ui.c.handle("quick-add-group");assert.equal(ui.modals.length,0);assert.equal(quickGroupSlots(f.state.rows,f.state.quick.groupId).length,3);assert.equal(f.fetches(),0);
});

test("a stale closed database handle is detected even when the browser emits no close event",async t=>{
  const f=setup(t),store=await f.prepare(),ui=f.controller(store);f.connections.at(-1).close();assert.equal(store.active(),true);
  f.state.quick={pointChoice:PLANNED_POINTS[0].id,entries:{},sampleTypeCode:"RS",common:{habitat:"常绿阔叶林"}};await ui.c.handle("quick-add-group");assert.equal(quickGroupSlots(f.state.rows,f.state.quick.groupId).length,3);assert.equal(ui.modals.length,0);assert.equal(f.fetches(),0);
});

test("legacy account ledgers can be recovered when both old localStorage marker and new index are absent",async t=>{
  const f=setup(t);await f.prepare();f.saved.clear();await request(f.factory.deleteDatabase(registry));const store=await fresh();assert.equal(await store.restoreLocalWorkspace(),true);assert.ok((await store.snapshot()).records.some(row=>row.id===PLANNED_POINTS[0].id));assert.equal(f.fetches(),0);
});

test("save-and-next commits every entered sample offline, survives reload and starts the next selected point",async t=>{
  const f=setup(t),store=await f.prepare(),ui=f.controller(store);f.state.quick={pointChoice:PLANNED_POINTS[0].id,entries:{},sampleTypeCode:"RS",common:{habitat:"常绿阔叶林"}};
  await ui.c.handle("quick-add-group");const eventId=f.state.quick.eventId,slots=quickGroupSlots(f.state.rows,f.state.quick.groupId);for(const [index,slot]of slots.entries())f.state.quick.entries[slot.id]=String(51+index);f.state.quick.confirmed=true;await confirmQuickSave(ui.c,"quick-end");
  assert.equal(f.state.quick.eventId,eventId);const saved=await store.snapshot();assert.equal(saved.records.filter(row=>row.kind==="sample").length,3);assert.equal(saved.records.find(row=>row.id===eventId).data.eventStatus,"已结束");assert.equal(saved.records.find(row=>row.id===eventId).data.habitat,"常绿阔叶林");
  const restored=await fresh();await f.boot(restored);const nextUI=f.controller(restored);await nextUI.c.load();assert.equal(f.state.quick.eventId,eventId);
  await restored.saveLocalBatch([structuredClone(PLANNED_POINTS[1])],[],{bootstrap:true});await nextUI.c.openFor({pointId:PLANNED_POINTS[1].id});await nextUI.c.handle("quick-accept-switch");await nextUI.c.handle("quick-common");const rows=(await restored.snapshot()).records;assert.equal(rows.filter(row=>row.kind==="sample").length,3);assert.equal(rows.filter(row=>row.kind==="samplingEvent").length,2);assert.equal(rows.find(row=>row.id===f.state.quick.eventId).data.pointId,PLANNED_POINTS[1].id);assert.equal(f.fetches(),0);assert.ok([...ui.modals,...nextUI.modals].every(m=>["q-review","q-switch"].includes(m[2]?.type)));
});

test("blocked localStorage still allows durable account recovery and storage readiness through IndexedDB",async t=>{
  const f=setup(t);await f.prepare();Object.defineProperty(globalThis,"localStorage",{get(){throw Object.assign(new Error("blocked"),{name:"SecurityError"});},configurable:true});const store=await fresh();await f.boot(store);
  assert.equal(store.active(),true);assert.equal(store.offlineAvailable(),true);assert.deepEqual(await probeOfflineStorage({active:true,readMeta:store.readMeta,writeMeta:store.writeMeta,rememberAccount:store.rememberLocalAccount}),{ready:true,error:""});assert.equal(f.fetches(),0);
});

test("a first offline visit creates a writable device ledger and allows sampling without cloud login",async t=>{
  const f=setup(t);f.setOnline(false);const store=await fresh();await f.boot(store);const ui=f.controller(store);await store.saveLocalBatch([structuredClone(PLANNED_POINTS[0])],[],{bootstrap:true});f.state.quick={pointChoice:PLANNED_POINTS[0].id,entries:{},sampleTypeCode:"RS",common:{habitat:"常绿阔叶林"}};
  await ui.c.handle("quick-common");await ui.c.handle("quick-add-group");assert.equal(ui.modals.length,0);assert.equal(store.active(),true);assert.equal(store.localOnly(),true);assert.equal(f.state.rows.find(row=>row.kind==="samplingEvent").data.habitat,"常绿阔叶林");assert.equal(quickGroupSlots(f.state.rows,f.state.quick.groupId).length,3);assert.equal(f.fetches(),0);
});

test("a first device prepares 163 points without retired monitoring tasks and reopens a saved local-only page",async t=>{
  const f=setup(t);f.setOnline(false);const store=await fresh();await f.boot(store);const planned=await prepareOfflineData((await store.snapshot()).records);assert.equal(planned.records.length,163);assert.ok(planned.records.every(row=>row.kind==="point"));await store.saveLocalBatch(planned.records,[],{bootstrap:true});assert.equal(offlineLocalData((await store.snapshot()).records).dataReady,true);
  const ui=f.controller(store);f.state.quick={pointChoice:PLANNED_POINTS[0].id,entries:{},sampleTypeCode:"RS",common:{habitat:"常绿阔叶林"}};await ui.c.handle("quick-add-group");const slot=quickGroupSlots(f.state.rows,f.state.quick.groupId)[0];f.state.quick.entries[slot.id]="91";f.state.quick.confirmed=true;await confirmQuickSave(ui.c,"quick-end");
  const reopened=await fresh();await f.boot(reopened);assert.equal(reopened.localOnly(),true);assert.equal((await reopened.snapshot()).records.filter(row=>row.kind==="sample").length,1);assert.equal(offlineLocalData((await reopened.snapshot()).records).dataReady,true);assert.equal(f.fetches(),0);
});

test("legacy recovery never guesses among multiple accounts when their last-account index is missing",async t=>{
  const f=setup(t);await f.prepare();f.setOnline(true);f.setAccount("another-offline-fixture");await f.boot(await fresh());f.setOnline(false);f.saved.clear();await request(f.factory.deleteDatabase(registry));const store=await fresh();assert.equal(await store.restoreLocalWorkspace(),true);assert.equal(store.active(),true);assert.equal(store.localOnly(),true);assert.equal((await store.snapshot()).records.length,0);
});
test("soil photo estimates, original bytes and the saved page survive an offline IndexedDB restart",async t=>{
  const f=setup(t),store=await f.prepare(),ui=f.controller(store,{analyzeSoil:async()=>({code:"10YR 4/3",rgb:[128,100,60],delta:1.2})});f.state.quick={pointChoice:PLANNED_POINTS[0].id,entries:{},sampleTypeCode:"RS",common:{habitat:"常绿阔叶林"}};await ui.c.handle("quick-add-group");const slot=quickGroupSlots(f.state.rows,f.state.quick.groupId)[0],file=new File(["isolated offline soil original"],"offline-soil.jpg",{type:"image/jpeg"});
  await f.listeners.get("change")({type:"change",target:{dataset:{quickSoilPhoto:slot.id},files:[file],value:"photo"}});assert.equal(f.state.quick.soilColors[slot.id].soilMunsellCode,"10YR 4/3");
  const restart=await fresh();await f.boot(restart);const resumed=f.controller(restart);await resumed.c.load();assert.equal(f.state.quick.soilColors[slot.id].soilMunsellCode,"10YR 4/3");f.state.quick.entries[slot.id]="139";f.state.quick.confirmed=true;await confirmQuickSave(resumed.c,"quick-end");
  const ledger=await restart.snapshot(),sample=ledger.records.find(row=>row.kind==="sample");assert.equal(sample.data.soilMunsellCode,"10YR 4/3");assert.equal(sample.data.soilColorStatus,"照片估测");const photo=ledger.records.find(row=>row.kind==="fieldPhoto");assert.equal(sample.data.soilColorPhotoId,photo.data.files[0].id);assert.equal(await (await restart.attachmentBlob(photo.data.files[0])).text(),await file.text());assert.equal(f.fetches(),0);assert.ok([...ui.modals,...resumed.modals].every(m=>m[2]?.type==="q-review"));
});
test("terrain and confirmed photo coordinates save offline with original bytes and survive a real IndexedDB reopen",async t=>{
  const f=setup(t),store=await f.prepare(),ui=f.controller(store);f.state.quick={pointChoice:PLANNED_POINTS[0].id,entries:{},sampleTypeCode:"RS",common:{habitat:"常绿阔叶林"}};await ui.c.handle("quick-add-group");const scope=ui.c.terrainContext();await ui.c.applyTerrain({slopeDegrees:0,slopeMeasureMethod:"手机重力倾角",slopeMeasuredAt:"2026-12-12T00:00:00Z",slopeReadingSpread:.1,slopeSensorCount:12},scope);
  const photo=new File([makeExifPhoto()],"offline-point.jpg",{type:"image/jpeg"}),parsed=await parsePhotoGPS(photo),file={id:crypto.randomUUID(),name:photo.name,type:photo.type,size:photo.size},made=makePhotoGPSRecords({parsed,file,rows:f.state.rows,pointId:scope.pointId,values:{mode:"confirmed",confirmed:true,matchedBy:"合成离线核对人",coordinateSystem:"WGS84",lat:parsed.data.lat,lng:parsed.data.lng,elevation:500,takenLocal:parsed.clock.local,takenOffset:parsed.clock.offset}});await store.saveLocalBatch(made.records,[{id:file.id,blob:photo}]);await ui.c.associatePhotoGPS({...scope,waypointId:made.waypointId});const slot=quickGroupSlots(f.state.rows,f.state.quick.groupId)[0];f.state.quick.entries[slot.id]="152";f.state.quick.confirmed=true;await confirmQuickSave(ui.c,"quick-end");
  const reopened=await fresh();await f.boot(reopened);const snapshot=await reopened.snapshot(),event=snapshot.records.find(row=>row.kind==="samplingEvent"&&row.id===scope.eventId),gps=snapshot.records.find(row=>row.id===made.waypointId);assert.equal(event.data.slopeDegrees,0);assert.equal(event.data.slopeMeasureMethod,"手机重力倾角");assert.equal(event.data.gpsWaypointId,made.waypointId);assert.equal(gps.data.fixTime,"2026-12-12T02:20:30.000Z");assert.equal(gps.data.matchStatus,"已人工确认");assert.deepEqual(new Uint8Array(await (await reopened.attachmentBlob(file)).arrayBuffer()),new Uint8Array(await photo.arrayBuffer()));assert.equal(f.fetches(),0);
});
test("photo-store readback probe changes no records and cleans up its synthetic blob",async t=>{
  const f=setup(t),store=await f.prepare(),before=await store.snapshot();assert.equal(await store.probeLocalPhotoStorage(),true);assert.deepEqual(await store.snapshot(),before);assert.deepEqual(await store.localAttachmentStatus(),{total:0,local:0,totalBytes:0,localBytes:0,missing:[],pending:0,pendingMissing:0});assert.equal(f.fetches(),0);
});
test("offline live phone position, page samples, soil estimate and original photo reopen together",async t=>{
  const f=setup(t),store=await f.prepare(),ui=f.controller(store,{analyzeSoil:async()=>({code:"10YR 4/3",rgb:[128,100,60],delta:1.2})});f.state.quick={pointChoice:PLANNED_POINTS[0].id,entries:{},sampleTypeCode:"RS",common:{people:"合成手机调查人员"}};await ui.c.handle("quick-add-group");const scope=ui.c.terrainContext(),time=Date.now(),fix=checkedPhoneFix({coords:{latitude:27.7,longitude:117.6,altitude:null,accuracy:8},timestamp:time},time),request=makePhoneWaypoint({fix,scope,person:"合成核对人",confirmed:true,rows:f.state.rows,now:time});await store.saveLocal(request);await ui.c.associatePhotoGPS({...scope,waypointId:request.id});
  const slot=quickGroupSlots(f.state.rows,f.state.quick.groupId)[0],file=new File(["synthetic offline iPhone soil original"],"phone-soil.jpg",{type:"image/jpeg"});await f.listeners.get("change")({type:"change",target:{dataset:{quickSoilPhoto:slot.id},files:[file],value:"photo"}});f.state.quick.entries[slot.id]="160";f.state.quick.confirmed=true;await confirmQuickSave(ui.c,"quick-end");const status=await store.localAttachmentStatus();assert.equal(status.total,1);assert.equal(status.local,1);assert.equal(status.pending,1);assert.equal(status.pendingMissing,0);
  const reopened=await fresh();await f.boot(reopened);const rows=(await reopened.snapshot()).records,event=rows.find(row=>row.id===scope.eventId),sample=rows.find(row=>row.kind==="sample"),gps=rows.find(row=>row.id===request.id),photo=rows.find(row=>row.kind==="fieldPhoto");assert.equal(event.data.gpsWaypointId,gps.id);assert.equal(gps.data.accuracy,8);assert.equal(gps.data.rawFields.timestampMs,time);assert.equal(sample.data.soilMunsellCode,"10YR 4/3");assert.equal(await (await reopened.attachmentBlob(photo.data.files[0])).text(),await file.text());assert.equal(f.fetches(),0);
});

test("a real old-plan IndexedDB draft, pending operations and original photo survive plan replacement and save-and-next",async t=>{
  const f=setup(t);f.setOnline(false);const store=await fresh();await f.boot(store);
  const old=JSON.parse(await readFile(new URL("../data/plans/previous-163.json",import.meta.url))).points.find(row=>row.data.code==="L5-09");
  await store.saveLocalBatch([structuredClone(old)],[],{bootstrap:true});
  const people="合成旧设备调查员",{eventId,slot,groupId}=await archivedGroup(store,old,people);
  const original=new File(["synthetic unsynced pre-upgrade photo"],"legacy-original.jpg",{type:"image/jpeg"});
  const file={id:crypto.randomUUID(),name:original.name,type:original.type,size:original.size};
  const sha256=Buffer.from(await crypto.subtle.digest("SHA-256",await original.arrayBuffer())).toString("hex");
  await store.saveLocal({kind:"fieldPhoto",id:crypto.randomUUID(),base:0,action:"创建",
    data:{code:"PHOTO-"+crypto.randomUUID(),pointId:old.id,eventId,samplingGroupId:groupId,samplingSlotId:slot.id,photoCategory:"土壤样品",sha256,files:[file]},
    files:[{id:file.id,blob:original}]});
  await store.writeMeta("quickSamplingDraft",{pointChoice:old.id,eventId,groupId,sampleTypeCode:"RS",
    common:{people,habitat:"竹林／毛竹林"},entries:{[slot.id]:"87"},soilColors:{[slot.id]:{soilMunsellCode:"10YR 4/3"}}});
  const before=await store.snapshot(),draftBefore=await store.readMeta("quickSamplingDraft"),photo=before.records.find(row=>row.kind==="fieldPhoto");
  const plan=await prepareOfflineData(before.records);await store.saveLocalBatch(plan.records,[],{bootstrap:true});
  const upgraded=await store.snapshot();for(const row of before.records)assert.deepEqual(upgraded.records.find(r=>r.kind===row.kind&&r.id===row.id),row);
  for(const op of before.queue)assert.deepEqual(upgraded.queue.find(r=>r.operation===op.operation),op);
  assert.deepEqual(await store.readMeta("quickSamplingDraft"),draftBefore);assert.equal(quickPointChoices(upgraded.records).length,163);assert.equal(offlineLocalData(upgraded.records).dataReady,true);
  const reopened=await fresh();await f.boot(reopened);const resumed=f.controller(reopened);await resumed.c.load();
  assert.equal(resumed.c.terrainContext().pointId,"");assert.ok(!f.state.quick.eventId);
  const html=renderQuickSamplingPage(f.state);assert.doesNotMatch(html,/旧方案|继续原页面|合成旧设备调查员/);
  assert.ok(!html.includes(old.id)&&!html.includes(eventId));
  assert.deepEqual(await reopened.readMeta("quickSamplingDraft"),draftBefore);
  await resumed.c.handle("quick-common");assert.deepEqual(await reopened.snapshot(),upgraded);
  await assert.rejects(resumed.c.openEvent({eventId}),/已核对的方案/);
  await assert.rejects(resumed.c.openFor({pointId:old.id}),/已核对的方案/);
  const next=PLANNED_POINTS.find(p=>p.data.code===old.data.code);
  await f.listeners.get("change")({type:"change",target:{tagName:"SELECT",dataset:{quick:"pointChoice"},value:next.id}});
  assert.deepEqual(await reopened.readMeta("alternateQuickDrafts"),[draftBefore]);
  f.state.quick.sampleTypeCode="RS";await resumed.c.handle("quick-add-group");
  assert.equal(resumed.c.terrainContext().pointId,next.id);
  const nextSlot=quickGroupSlots(f.state.rows,f.state.quick.groupId)[0];
  f.state.quick.entries[nextSlot.id]="88";f.state.quick.confirmed=true;f.state.quick.common={...f.state.quick.common,habitat:"常绿阔叶林"};await confirmQuickSave(resumed.c,"quick-end");
  const saved=await reopened.snapshot(),sample=saved.records.find(row=>row.kind==="sample");
  assert.equal(sample.data.pointId,next.id);assert.notEqual(sample.data.eventId,eventId);assert.equal(sample.data.code,"0088");
  assert.equal(saved.records.filter(r=>r.kind==="sample").length,1);
  assert.equal(await (await reopened.attachmentBlob(photo.data.files[0])).text(),await original.text());
  for(const row of before.records)assert.deepEqual(saved.records.find(r=>r.kind===row.kind&&r.id===row.id),row);
  for(const op of before.queue)assert.deepEqual(saved.queue.find(r=>r.operation===op.operation),op);
  assert.deepEqual(await reopened.readMeta("alternateQuickDrafts"),[draftBefore]);
  assert.equal(f.fetches(),0);
});

test("photo environment: offline originals, event links, history, UTC, location fallback and manual protection",async t=>{
 const {identify,enrich,correct,history}=await import("../public/field/photo-environment.mjs");
 const h=setup(t),store=await h.prepare(),{c}=h.controller(store);
 const point=PLANNED_POINTS[0];
 h.state.quick.pointChoice=point.id;
 const list=[];
 for(const [i,opts] of [{time:"2024:05:01 23:20:30",offset:"+00:00"},{gps:false,time:"2024:06:01 13:17:00"}].entries()){
  const blob=new File([makeExifPhoto(opts)],i+".jpg",{type:"image/jpeg"});
  const p=identify(await parsePhotoGPS(blob),point.data);
  p.primary=!i;
  if(!i){assert.equal(p.values.time,"2024-05-02T07:20:30");assert.equal(p.values.elevation,500);assert.equal(p.values.lat,27.7);correct(p,"temperature_2m",12)}
  else assert.equal(p.sources.lat.source,"继承监测点坐标");
  await enrich(p);assert.equal(p.pending,true);
  list.push({id:crypto.randomUUID(),p,blob});
 }
 await c.saveEnvironment(c.terrainContext(),list);
 const photos=h.state.rows.filter(r=>r.kind==="fieldPhoto"),event=h.state.rows.find(r=>r.kind==="samplingEvent");
 assert.equal(photos.length,2);assert.ok(photos.every(r=>r.data.eventId===event.id));
 assert.match(history(event,h.state.rows),/2024-05-02T07:20:30/);
 for(const r of photos){
  const p=JSON.parse(r.data.photoEnvironment),day=p.values.time.slice(0,10);
  assert.deepEqual(await (await store.attachmentBlob(r.data.files[0])).arrayBuffer(),await list.find(x=>x.id===r.id).blob.arrayBuffer());
  await enrich(p,async path=>{
   const q=new URL(path,"https://example.org").searchParams;
   if(q.get("model")!=="dem")assert.equal(q.get("date"),p.primary?"2024-05-02":"2024-06-01");
   return {raw:{hourly:{time:[day+(p.primary?"T07:00":"T13:00")],temperature_2m:[20],relative_humidity_2m:[75]}}}
  },true);
  assert.equal(p.values.temperature_2m,p.primary?12:20);assert.equal(p.values.relative_humidity_2m,75);
  await store.saveLocal({kind:r.kind,id:r.id,base:r.revision,data:{...r.data,photoEnvironment:JSON.stringify(p)},action:"更新"});
 }
 assert.equal(h.state.rows.filter(r=>r.kind==="fieldPhoto").length,2);
 assert.match(history(event,h.state.rows),/已自动查询/);
});
