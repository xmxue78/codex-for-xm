import test from "node:test";
import assert from "node:assert/strict";
import {checkedPhoneFix,makePhoneWaypoint,createPhoneLocationSession,createPhoneLocationController} from "../public/field/phone-location.mjs";
import {inspectDeviceStorage,fieldKitChecklist,createFieldKitController} from "../public/field/field-kit.mjs";
const stamp=Date.parse("2026-12-12T04:00:00Z"),point={kind:"point",id:"00000000-0000-4000-8000-000000000001",data:{code:"1"}},scope={pointId:point.id,pointCode:"1",eventId:""};
const position=(extra={},timestamp=stamp)=>({coords:{latitude:27.7,longitude:117.6,altitude:null,accuracy:6,...extra},timestamp});
test("phone fixes preserve real zeros, nullable altitude, meter accuracy and actual device time",()=>{
  const f=checkedPhoneFix(position({latitude:0,longitude:0,accuracy:0,altitude:0}),stamp);assert.deepEqual([f.lat,f.lng,f.elevation,f.accuracy],[0,0,0,0]);assert.equal(f.fixTime,"2026-12-12T04:00:00.000Z");assert.equal(checkedPhoneFix(position(),stamp).elevation,null);
  for(const p of [position({latitude:null}),position({longitude:181}),position({accuracy:null}),position({accuracy:-1}),position({},stamp-30001),position({},stamp+5001)])assert.throws(()=>checkedPhoneFix(p,stamp));
});
test("named field confirmation and low accuracy acceptance are required without replacing planned coordinates",()=>{
  const params={fix:checkedPhoneFix(position(),stamp),scope,person:"合成核对人",confirmed:true,rows:[point],now:stamp};
  const record=makePhoneWaypoint(params);assert.equal(record.data.positionSource,"手机GPS备用");assert.equal(record.data.accuracyUnit,"m");assert.equal(record.data.pointId,point.id);assert.equal(record.data.rawFields.timestampMs,stamp);assert.equal(point.data.lat,undefined);
  assert.throws(()=>makePhoneWaypoint({...params,confirmed:false}),/确认/);assert.throws(()=>makePhoneWaypoint({...params,person:""}),/人员/);const poor=checkedPhoneFix(position({accuracy:50}),stamp);assert.throws(()=>makePhoneWaypoint({...params,fix:poor}),/30米/);assert.match(makePhoneWaypoint({...params,fix:poor,acceptLowAccuracy:true}).data.notes,/接受/);assert.throws(()=>makePhoneWaypoint({...params,now:stamp+30001}),/过期/);
});
function session(){let success,error,time=stamp,tick,requests=0;const cleared=[],states=[],geo={watchPosition(a,b,options){requests++;success=a;error=b;assert.deepEqual(options,{enableHighAccuracy:true,maximumAge:0,timeout:60000});return 0;},clearWatch:id=>cleared.push(id)},c=createPhoneLocationSession({navigator:{onLine:false,geolocation:geo},now:()=>time,timers:{setInterval:fn=>{tick=fn;return 0;},clearInterval(){}},onChange:value=>states.push(value)});return {c,success:p=>success(p),error:e=>error(e),requests:()=>requests,cleared,states,setTime:value=>{time=value;},tick:()=>tick()};}
test("offline location starts only on click, retains improved fresh fixes and cancels watch zero on stop",()=>{
  const f=session();assert.equal(f.requests(),0);f.c.start();assert.equal(f.requests(),1);f.success(position({accuracy:10}));f.success(position({accuracy:20}));assert.equal(f.c.getFix().accuracy,10);f.c.stop();assert.deepEqual(f.cleared,[0]);f.success(position({accuracy:1}));assert.equal(f.c.getFix().accuracy,10);f.c.reset();assert.throws(()=>f.c.getFix(),/尚未/);
});
test("stale best fixes are replaced, old callbacks cannot enter a restarted session, and timeout stops listeners",()=>{
  let callback;const callbacks=[],cleared=[];let now=stamp;const c=createPhoneLocationSession({navigator:{geolocation:{watchPosition(fn){callbacks.push(fn);return callbacks.length;},clearWatch:id=>cleared.push(id)}},onChange(){},now:()=>now,timers:{setInterval:fn=>{callback=fn;return 1;},clearInterval(){}}});c.start();callbacks[0](position({accuracy:1}));now+=11000;callbacks[0](position({accuracy:15},now));assert.equal(c.getFix().accuracy,15);c.start();callbacks[0](position({accuracy:0},now));assert.throws(()=>c.getFix(),/尚未/);callbacks[1](position({},now));now+=90000;callback();assert.equal(c.state().active,false);assert.deepEqual(cleared,[1,2]);assert.throws(()=>c.getFix(),/过期/);
});
test("permission denial stops the watch and never fabricates a coordinate",()=>{
  const f=session();f.c.start();f.error({code:1});assert.equal(f.c.state().active,false);assert.match(f.c.state().message,/权限/);assert.throws(()=>f.c.getFix(),/尚未/);assert.deepEqual(f.cleared,[0]);
});
test("reopening phone location for a new point resets the old reading and requests no permission",()=>{
  const listeners=new Map(),live={},save={},dialog={addEventListener(){},removeEventListener(){}},doc={querySelector:s=>s==="#dialog"?dialog:s==="#phone-gps-live"?live:s==="[data-phone-gps-save]"?save:null,addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener(){}},pages=[];let cb,requests=0;
  const c=createPhoneLocationController({doc,window:{addEventListener(){},removeEventListener(){}},navigator:{geolocation:{watchPosition:fn=>{requests++;cb=fn;return 1;},clearWatch(){}}},now:()=>stamp,getScope:()=>scope,getRows:()=>[point],modal:(...args)=>pages.push(args)});c.open();assert.equal(requests,0);assert.equal(save.disabled,true);c.handle("phone-gps-start");cb(position());assert.equal(save.disabled,false);c.open();assert.equal(save.disabled,true);assert.equal(requests,1);assert.match(pages.at(-1)[1],/iPhone 16/);c.dispose();
});
test("field kit readiness distinguishes the cached page, all 163 points and actual photo blob readback",()=>{
  const ready={cacheReady:true,controlled:true,storageReady:true,dataReady:true,points:163,totalPoints:163,total:90,completed:90};assert.equal(fieldKitChecklist(ready,false).every(([,ok])=>ok),false);assert.equal(fieldKitChecklist(ready,true).every(([,ok])=>ok),true);assert.equal(fieldKitChecklist({...ready,outdated:true},true)[0][1],false);
});
test("Safari quota or persistence APIs being absent or denied do not disable local sampling",async()=>{
  assert.deepEqual(await inspectDeviceStorage({}),{usage:null,quota:null,persistent:null});assert.deepEqual(await inspectDeviceStorage({storage:{estimate:async()=>({usage:100,quota:1000}),persisted:async()=>false,persist:async()=>false}},{requestPersistence:true}),{usage:100,quota:1000,persistent:false});assert.equal((await inspectDeviceStorage({storage:{persisted:async()=>{throw new Error("not supported");}}})).persistent,null);
});
test("offline kit verifies actual storage, persists the build probe and reports interrupted attachment downloads",async()=>{
  const meta=new Map(),pages=[],files=[{id:"a",name:"a.jpg"},{id:"b",name:"b.jpg"}];let read=0,probes=0;
  const c=createFieldKitController({doc:{querySelector:()=>null},navigator:{onLine:true},build:"build-test",modal:(...args)=>pages.push(args),getOffline:()=>({ready:true,cacheReady:true,controlled:true,storageReady:true,dataReady:true,points:163,totalPoints:163}),getState:()=>({rows:[],queue:[]}),prepare:async()=>{},probePhotos:async()=>{probes++;},readMeta:async key=>meta.get(key),writeMeta:async(key,value)=>meta.set(key,value),attachmentStatus:async()=>({total:2,local:read,localBytes:read,missing:files.slice(read),pending:0}),readAttachment:async()=>{if(read===1)throw new Error("合成下载中断");read++;}});await c.open();await c.handle("field-kit-download");assert.equal(probes,1);assert.equal(meta.get("fieldKitPhotoProbe").build,"build-test");await c.handle("field-kit-files");assert.equal(read,1);assert.match(pages.at(-1)[1],/合成下载中断/);c.suspend();const count=pages.length;c.notify();assert.equal(pages.length,count);c.dispose();
});
