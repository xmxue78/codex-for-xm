import test from "node:test";
import assert from "node:assert/strict";
import { offlineLocalData,offlineView,prepareOfflineData,probeOfflineStorage,renderOfflineNotice,createOfflineController } from "../public/field/offline.mjs";
import { PLANNED_POINTS } from "../public/field/planned-points.mjs";
import { prepareMonitoringVisits } from "../public/field/monitoring.mjs";
import { validateData,validateFieldCollection } from "../public/field/model.mjs";
import { orderCandidates } from "../public/field/batch-model.mjs";
const cache={cacheReady:true,controlled:true,completed:3,total:3,error:""},local={storageReady:true,dataReady:true,points:163,totalPoints:163};
test("an empty offline ledger prepares all 163 point choices without recreating retired monitoring tasks",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>{throw new Error("offline");});
  const prepared=await prepareOfflineData([]),rows=orderCandidates(prepared.records).map(row=>({...row,data:validateData(row.kind,row.data)}));
  assert.equal(rows.length,163);assert.equal(rows.filter(row=>row.kind==="point").length,163);assert.equal(rows.filter(row=>row.kind==="monitoringVisit").length,0);
  for(const row of rows)validateFieldCollection(row.kind,row.data,rows,{id:row.id});
  assert.equal(offlineLocalData(rows).dataReady,true);assert.equal(fetch.mock.callCount(),0);
  assert.deepEqual((await prepareOfflineData(rows)).records,[]);
});
test("offline point repair preserves field edits and historical monitoring records while filling only missing points",async()=>{
  const point={...structuredClone(PLANNED_POINTS.find(row=>row.data.fungalCode)),revision:4};point.data.coordSource="手持GPS";point.data.lat+=0.001;point.data.notes="现场核实后的记录";
  const initial=await prepareOfflineData([point]),visit={...(await prepareMonitoringVisits([point])).records[0],revision:3};visit.data.monitoringStatus="待补采";const rows=[point,...initial.records,visit],original=structuredClone(visit);
  const missing=rows.find(row=>row.kind==="point"&&row.id!==point.id),repaired=await prepareOfflineData(rows.filter(row=>row.id!==missing.id));
  assert.deepEqual(repaired.records.map(row=>row.id),[missing.id]);assert.equal(point.revision,4);assert.equal(point.data.notes,"现场核实后的记录");assert.deepEqual(visit,original);
});
test("readiness requires cached pages, active control, verified storage and actual point data",()=>{
  assert.equal(offlineView(cache,local).ready,true);
  for(const partial of [{...cache,cacheReady:false},{...cache,controlled:false}])assert.equal(offlineView(partial,local).ready,false);
  for(const partial of [{...local,storageReady:false},{...local,dataReady:false,points:0}])assert.equal(offlineView(cache,partial).ready,false);
  assert.equal(offlineView({...cache,controlled:false},local).phase,"reload");assert.match(offlineView(cache,{...local,storageError:"无法保存"}).message,/无法保存/);
});
test("a writable device ledger is ready for field work even when cloud login is unavailable",()=>{
  const info=offlineView(cache,{...local,localOnly:true,authRequired:true});assert.equal(info.ready,true);assert.match(info.message,/登录项目账号后/);const html=renderOfflineNotice(info);assert.match(html,/刷新启用离线/);assert.match(html,/登录后同步上传/);
  const waiting=offlineView(cache,{...local,storageReady:false,authRequired:true});assert.equal(waiting.phase,"storage");assert.match(renderOfflineNotice(waiting),/启用本机台账/);assert.match(renderOfflineNotice(waiting),/刷新启用离线/);assert.ok(!waiting.message.includes("请先联网登录"));
});
test("offline readiness ignores retained monitoring tasks and only requires the 163 planned points",async()=>{
  const rows=structuredClone(PLANNED_POINTS),visits=(await prepareMonitoringVisits(rows)).records;
  const expected={points:163,totalPoints:163,dataReady:true,planVerified:true,planVersion:offlineLocalData(rows).planVersion};assert.deepEqual(offlineLocalData(rows),expected);
  const all=[...rows,...visits],before=structuredClone(all);assert.deepEqual(offlineLocalData(all),expected);assert.deepEqual(offlineLocalData([...all,visits[0]]),expected);
  assert.equal(offlineLocalData([...rows.slice(1),...visits]).dataReady,false);assert.deepEqual(all,before);
});
test("local storage probing verifies account recovery and actual database readback without deleting existing data",async()=>{
  const saved=new Map([["existing-photo","keep"]]),meta=new Map([["sessionInfo",{account:"account-fixture"}]]),storage={setItem:(key,value)=>saved.set(key,value),getItem:key=>saved.get(key)},readMeta=async key=>meta.get(key),writeMeta=async(key,value)=>meta.set(key,value);
  assert.deepEqual(await probeOfflineStorage({active:true,readMeta,writeMeta,storage}),{ready:true,error:""});assert.equal(saved.get("existing-photo"),"keep");assert.equal(saved.get("wuyishan-field-account"),"account-fixture");assert.ok(meta.has("offlineStorageProbe"));
  assert.equal((await probeOfflineStorage({active:true,readMeta,writeMeta:async()=>{},storage})).ready,false);
});
test("Safari-like blocked or full storage is reported instead of being shown as ready",async()=>{
  for(const name of ["SecurityError","QuotaExceededError"]){const result=await probeOfflineStorage({active:true,readMeta:async()=>({account:"fixture"}),writeMeta:async()=>{},storage:{setItem(){throw Object.assign(new Error("blocked"),{name});}}});assert.equal(result.ready,false);assert.ok(result.error);}
  let touched=false;const result=await probeOfflineStorage({active:false,readMeta:async()=>{touched=true;},writeMeta:async()=>{}});assert.equal(result.ready,false);assert.equal(touched,false);
});
function fixture(t,{delay=0,ready=true,version="build",controlled=true,registerError,repairError}={}){
  const handlers=new Map(),statuses=[],calls=[],info={version,ready,completed:ready?3:2,total:3},worker={state:"activated",postMessage(message,[port]){calls.push(message.type);if(message.type==="FIELD_PREPARE_OFFLINE"){if(repairError){port.send({version,ready:false,error:repairError});return;}info.ready=true;info.completed=3;}const response={...info};setTimeout(()=>port.send(response),delay);}},registration={active:worker,addEventListener(){},removeEventListener(){},async update(){}},sw={controller:controlled?worker:null,ready:Promise.resolve(registration),async register(){if(registerError)throw registerError;return registration;},async getRegistration(){return registration;},addEventListener:(type,fn)=>handlers.set(type,fn),removeEventListener:type=>handlers.delete(type)},channelFactory=()=>{const port1={onmessage:null,close(){}},port2={send:data=>port1.onmessage?.({data})};return {port1,port2};};
  const controller=createOfflineController({build:"build",navigator:{serviceWorker:sw},getLocalState:()=>local,onChange:state=>statuses.push(state),channelFactory,timeoutMs:Math.max(500,delay+500),stallMs:5000});t.after(()=>controller.dispose());return {controller,sw,worker,handlers,statuses,calls,info};
}
test("a delayed Safari-style worker reply beyond two seconds can still complete offline preparation",async t=>{
  const f=fixture(t,{delay:2100});await f.controller.start();assert.equal(f.controller.getState().ready,true);
});
test("missing cached resources can be repaired without discarding records",async t=>{
  const f=fixture(t,{ready:false});await f.controller.start({repair:true});assert.equal(f.controller.getState().ready,true);assert.ok(f.calls.includes("FIELD_PREPARE_OFFLINE"));
});
test("Safari activation without control displays an explicit reload action and becomes ready when control arrives",async t=>{
  const f=fixture(t,{controlled:false});await f.controller.start();assert.equal(f.controller.getState().phase,"reload");assert.match(renderOfflineNotice(f.controller.getState()),/offline-reload/);f.sw.controller=f.worker;await f.controller.check();assert.equal(f.controller.getState().ready,true);
});
test("equivalent fresh controller wrappers do not keep Safari stuck on the reload prompt",async t=>{
  const f=fixture(t);Object.defineProperty(f.sw,"controller",{get:()=>({...f.worker}),configurable:true});await f.controller.start();assert.equal(f.controller.getState().ready,true);
});
test("cached active workers are asked to claim the page before requiring a manual refresh",async t=>{
  const f=fixture(t,{controlled:false});await f.controller.start();assert.ok(f.calls.includes("FIELD_CLAIM_CLIENTS"));assert.equal(f.controller.getState().phase,"reload");
});
test("old worker versions, cache failures and unsupported browser contexts never claim readiness",async t=>{
  const old=fixture(t,{version:"old"});await old.controller.start();assert.equal(old.controller.getState().ready,false);assert.equal(old.controller.getState().phase,"reload");
  const failed=fixture(t,{ready:false,repairError:"网络中断"});await failed.controller.start({repair:true});assert.equal(failed.controller.getState().phase,"error");assert.match(failed.controller.getState().message,/网络中断/);
  const unsupported=createOfflineController({build:"build",navigator:{},getLocalState:()=>local,onChange:()=>{}});t.after(()=>unsupported.dispose());await unsupported.start();assert.equal(unsupported.getState().phase,"unsupported");assert.match(renderOfflineNotice(unsupported.getState()),/Safari普通浏览窗口/);
});
test("cache progress and installation errors remain visible outside the mobile navigation",async t=>{
  const f=fixture(t,{ready:false});await f.controller.start();f.handlers.get("message")({data:{type:"FIELD_OFFLINE_PROGRESS",version:"build",phase:"error",error:"HTTP 403，请先登录"}});const html=renderOfflineNotice(f.controller.getState());assert.match(html,/离线准备未完成/);assert.match(html,/HTTP 403/);assert.match(html,/prepare-offline/);assert.ok(!html.includes(" hidden"));
});
