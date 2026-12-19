import test from "node:test";
import assert from "node:assert/strict";
import {readSiteRelease,createSiteUpdateController,renderSiteUpdate,recoveryPath,runSiteRecovery} from "../public/field/site-updates.mjs";
const old="1111111111111111",latest="2222222222222222";
const response=build=>Response.json({build});
function events(){const handlers=new Map();return {handlers,addEventListener:(type,fn)=>handlers.set(type,fn),removeEventListener:type=>handlers.delete(type),emit:type=>handlers.get(type)?.()};}
const channels=()=>{const port1={onmessage:null,close(){}},port2={send:data=>queueMicrotask(()=>port1.onmessage?.({data}))};return {port1,port2};};

test("server release checks bypass HTTP caches and reject login HTML, invalid versions and hung bodies",async()=>{
  const calls=[];
  assert.equal((await readSiteRelease(async(url,options)=>{calls.push({url,options});return response(latest);})).build,latest);
  assert.match(calls[0].url,/^\/field-release\.json\?check=/);assert.equal(calls[0].options.cache,"no-store");
  await assert.rejects(readSiteRelease(async()=>new Response("sign in",{headers:{"content-type":"text/html"}})),/版本/);
  await assert.rejects(readSiteRelease(async()=>response("wrong")),/不完整/);
  await assert.rejects(readSiteRelease(async()=>({ok:true,headers:new Headers({"content-type":"application/json"}),json:()=>new Promise(()=>{})}),5),/超时/);
});

test("Safari foreground and reconnection check the server rather than trusting the installed shell",async t=>{
  const win=events(),doc={...events(),hidden:false};let clock=0,target=old,queries=0,updates=0;
  const ctl=createSiteUpdateController({build:old,window:win,document:doc,navigator:{serviceWorker:{getRegistration:async()=>({update(){updates++;return new Promise(()=>{});}})}},now:()=>clock,fetcher:async()=>{queries++;return response(target);}});t.after(()=>ctl.dispose());
  ctl.start();await ctl.check();assert.equal(ctl.getState().available,false);
  target=latest;clock=31000;win.emit("pageshow");await ctl.check();assert.equal(ctl.getState().available,true);assert.equal(queries,2);assert.equal(updates,2);
  clock=31001;doc.emit("visibilitychange");await ctl.check();assert.equal(queries,2);
  win.emit("online");await ctl.check();assert.equal(queries,3);
  assert.match(renderSiteUpdate(ctl.getState()),/保存草稿并更新/);assert.ok(!renderSiteUpdate(ctl.getState()).includes("<details"));
});

test("offline checks keep the current shell and never request a destructive browser reset",async t=>{
  let queried=false,navigated=false;
  const ctl=createSiteUpdateController({build:old,online:()=>false,fetcher:async()=>{queried=true;},navigate:()=>{navigated=true;}});t.after(()=>ctl.dispose());
  await ctl.check({force:true});assert.equal(queried,false);assert.equal(ctl.getState().offline,true);assert.equal(await ctl.update(),false);assert.equal(navigated,false);
});

test("update navigation waits for the latest draft checkpoint and stops if it cannot be saved",async t=>{
  let finish;const gate=new Promise(resolve=>{finish=resolve;}),destinations=[];
  const ctl=createSiteUpdateController({build:old,online:()=>true,prepareDraft:()=>gate,navigate:url=>destinations.push(url),view:()=>"#weather"});t.after(()=>ctl.dispose());
  const work=ctl.update();assert.equal(destinations.length,0);finish();assert.equal(await work,true);assert.equal(destinations[0],"/update.html?view=%23weather");
  const failed=createSiteUpdateController({build:old,online:()=>true,prepareDraft:async()=>{throw Error("本机存储空间不足");},navigate:url=>destinations.push(url)});t.after(()=>failed.dispose());
  assert.equal(await failed.update(),false);assert.equal(destinations.length,1);assert.match(failed.getState().error,/空间不足/);
  assert.equal(recoveryPath("https://example.org/"),"/update.html?view=%23quick");
});

function recoveryFixture({ready=true,claim=true,waiting=false,registerError}={}) {
  const nav={onLine:true,serviceWorker:{...events()}},calls=[],destinations=[],messages=[];let clock=0;
  const makeWorker=(version,isReady)=>({postMessage(message,[port]){calls.push(message.type);if(message.type==="FIELD_CLAIM_CLIENTS"&&claim)nav.serviceWorker.controller=this;if(message.type==="FIELD_ACTIVATE_UPDATE"){reg.waiting=null;reg.active=current;}port.send({version,ready:isReady,completed:isReady?3:2,total:3});}});
  const previous=makeWorker(old,true),current=makeWorker(latest,ready),reg={active:waiting?previous:current,waiting:waiting?current:null,async update(){}};
  nav.serviceWorker.controller=previous;
  nav.serviceWorker.register=async(url,opts)=>{calls.push([url,opts]);if(registerError)throw registerError;return reg;};
  return {nav,calls,destinations,options:{navigator:nav,fetcher:async()=>response(latest),channelFactory:channels,navigate:url=>destinations.push(url),onProgress:info=>messages.push(info),now:()=>clock,wait:async ms=>{clock+=ms;},timeoutMs:2000},messages};
}
test("independent recovery activates a complete waiting build and verifies control before returning",async()=>{
  const f=recoveryFixture({waiting:true});const result=await runSiteRecovery({...f.options,view:"#quick"});
  assert.equal(result.ready,true);assert.equal(f.destinations[0],"/?field_update="+latest+"#quick");
  assert.deepEqual(f.calls[0],["/field-sw.js?release="+latest,{scope:"/",updateViaCache:"none"}]);assert.ok(f.calls.includes("FIELD_ACTIVATE_UPDATE"));assert.equal(f.messages.at(-1).phase,"ready");
});
test("recovery never returns to a stale controller or an incomplete download",async()=>{
  for(const config of [{ready:false},{claim:false}]){
    const f=recoveryFixture(config);await assert.rejects(runSiteRecovery(f.options),/更新未能完成/);assert.equal(f.destinations.length,0);assert.equal(f.messages.some(m=>m.phase==="ready"),false);
  }
});
test("recovery reports offline and registration failures without claiming success",async()=>{
  const offline=recoveryFixture();offline.nav.onLine=false;await assert.rejects(runSiteRecovery(offline.options),/没有网络/);assert.equal(offline.calls.length,0);
  const failed=recoveryFixture({registerError:Error("network unavailable")});await assert.rejects(runSiteRecovery(failed.options),/network unavailable/);assert.equal(failed.destinations.length,0);
});
