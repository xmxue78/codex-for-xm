import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import vm from "node:vm";
import {createHash} from "node:crypto";
import {SOIL_COLOR_REFERENCE} from "../public/field/soil-color-reference.mjs";
import test, { before } from "node:test";

const root = fileURLToPath(new URL("../",import.meta.url));
const origin = "https://field.example";
let worker, html, version, prefix, entry, serviceWorker;

const requestFor = (path,navigate = false,headers={}) => {
  const request = new Request(new URL(path,origin),{headers});
  // Node cannot construct a navigation request; this is the browser-only field used by the SW.
  if (navigate) Object.defineProperty(request,"mode",{value:"navigate"});
  return request;
};
const network = request => worker.fetch(request instanceof Request ? request : requestFor(request),{});
const attributes = tag => Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(([,name,a,b])=>[name,a??b]));

async function asset(path) {
  const response = await network(requestFor(path));
  assert.equal(response.status,200,path);
  return response;
}

before(async () => {
  await promisify(execFile)(process.execPath,["scripts/build.mjs"],{cwd:root});
  worker = (await import(pathToFileURL(root+"dist/server/index.js").href+"?cache-update-test="+Date.now())).default;
  html = await (await asset("/")).text();
  const meta = [...html.matchAll(/<meta\b[^>]*>/g)].map(([tag])=>attributes(tag)).find(tag=>tag.name==="field-build");
  assert.match(meta?.content??"",/^[a-f0-9]{16}$/,"HTML identifies its build");
  version = meta.content;
  prefix = "/field/"+version+"/";
  entry = [...html.matchAll(/<script\b[^>]*>/g)].map(([tag])=>attributes(tag)).find(tag=>tag.type==="module")?.src;
  assert.equal(entry,prefix+"app.mjs");
  serviceWorker = await (await asset("/field-sw.js")).text();
});

test("新版 HTML、模块依赖、CSS 和 manifest 资源属于同一版本目录", async () => {
  assert.equal(await (await asset("/field/index.html")).text(),html);
  assert.ok(html.indexOf('id="offline-status"')>html.indexOf('</aside>'));assert.ok(html.indexOf('id="offline-status"')<html.indexOf('<main id="workspace"'));
  const references = [...html.matchAll(/\b(?:src|href)\s*=\s*["'](\/field\/[^"']+)["']/g)].map(([,path])=>path);
  assert.ok(references.length>=4);
  for (const path of references) {
    assert.ok(path.startsWith(prefix),path+" must bypass the legacy SW cache");
    await asset(path);
    await asset(path.replace(prefix,"/field/"));
  }
  const seen = new Set();
  async function visit(path) {
    if (seen.has(path)) return;
    seen.add(path);
    assert.ok(path.startsWith(prefix),path);
    const response = await asset(path);
    assert.match(response.headers.get("content-type"),/javascript/);
    const source = await response.text();
    for (const [,relative] of source.matchAll(/\b(?:from\s*|import\s*(?:\(\s*)?)["'](\.[^"']+\.mjs)["']/g)) {
      await visit(new URL(relative,new URL(path,origin)).pathname);
    }
  }
  await visit(entry);
  assert.ok(seen.size>=8,"the entry's transitive module graph is checked");
  const css = await (await asset(prefix+"style.css")).text();
  const images = [...css.matchAll(/url\(\s*["']?(\/field\/[^"')\s]+)/g)].map(([,path])=>path);
  assert.ok(images.length>0,"the background image is checked");
  for (const path of images) { assert.ok(path.startsWith(prefix),path); await asset(path); }
  const manifest = await (await asset(prefix+"app.webmanifest")).json();
  assert.equal(manifest.start_url,"/");
  assert.equal(manifest.scope,"/");
  for (const icon of manifest.icons) { assert.ok(icon.src.startsWith(prefix),icon.src); await asset(icon.src); }
});

// Only the CacheStorage operations used by these workers are modeled. Responses are native clones.
function cacheStorage(fetchAsset) {
  const stores = new Map();
  const key = input => new URL(input instanceof Request?input.url:input,origin).href;
  return {
    async open(name) {
      if (!stores.has(name)) stores.set(name,new Map());
      const entries = stores.get(name);
      return {
        async put(input,response) { entries.set(key(input),response.clone()); },
        async match(input) { return entries.get(key(input))?.clone(); },
        async addAll(inputs) {
          const responses = await Promise.all(inputs.map(async input=>{
            const response = await fetchAsset(requestFor(input));
            if (!response.ok) throw new Error("Precache HTTP "+response.status);
            return [key(input),response.clone()];
          }));
          for (const [url,response] of responses) entries.set(url,response);
        }
      };
    },
    async match(input,options = {}) {
      const names = options.cacheName?[options.cacheName]:[...stores.keys()];
      for (const name of names) {
        const response = stores.get(name)?.get(key(input));
        if (response) return response.clone();
      }
    },
    async keys() { return [...stores.keys()]; },
    async delete(name) { return stores.delete(name); }
  };
}

function runWorker(source,caches,fetchAsset,windows=[],registration={}) {
  const handlers = new Map();
  const calls = {skipWaiting:0,claim:0};
  const self = {
    registration,
    addEventListener(type,handler) { handlers.set(type,handler); },
    async skipWaiting() { calls.skipWaiting++; },
    clients:{async claim() { calls.claim++; },async matchAll(){return typeof windows==="function"?windows():windows;}}
  };
  vm.runInNewContext(source,{self,caches,fetch:(input,options)=>fetchAsset(input instanceof Request?input:requestFor(input),options),URL,Response,Headers,AbortController,setTimeout,clearTimeout,location:new URL(origin)});
  return {
    calls,
    async lifecycle(type) {
      let work;
      handlers.get(type)({waitUntil(promise) { work=promise; }});
      await work;
    },
    fetch(request) {
      let response;
      handlers.get("fetch")({request,respondWith(value) { response=Promise.resolve(value); }});
      return {intercepted:!!response,response:response??fetchAsset(request)};
    },
    message(data,port,source) { return handlers.get("message")({data,ports:[port],source}); }
  };
}

async function legacyCache(caches) {
  const cache = await caches.open("wuyi-shell-legacy");
  await cache.put("/field/index.html",new Response("legacy shell"));
  await cache.put("/field/app.mjs",new Response("legacy module"));
  await cache.put("/field/model.mjs",new Response("legacy model"));
}

test("原版 SW 的查询参数仍命中旧缓存，而新目录模块在首次联网导航时直接取新版", async () => {
  const caches = cacheStorage(network);
  await legacyCache(caches);
  const fixture = await readFile(new URL("./fixtures/legacy-field-sw.js",import.meta.url),"utf8");
  const source = fixture.replace('"__VERSION__"',JSON.stringify("legacy"))
    .replace('["__PRECACHE__"]',JSON.stringify(["/field/index.html","/field/app.mjs","/field/model.mjs"]));
  const legacy = runWorker(source,caches,network);
  const navigation = legacy.fetch(requestFor("/",true));
  assert.equal(navigation.intercepted,true);
  assert.equal(await (await navigation.response).text(),html);
  for (const path of ["/field/app.mjs","/field/app.mjs?v="+version]) {
    const result = legacy.fetch(requestFor(path));
    assert.equal(result.intercepted,true);
    assert.equal(await (await result.response).text(),"legacy module");
  }
  for (const path of [entry,prefix+"model.mjs"]) {
    const result = legacy.fetch(requestFor(path));
    assert.equal(result.intercepted,false,path);
    assert.equal(await (await result.response).text(),await (await asset(path)).text());
  }
});

test("新版 SW 激活后断网仍能打开新版入口和模块，并回复缓存版本", async () => {
  let online = true;
  const fetchAsset = request => online?network(request):Promise.reject(new Error("offline"));
  const caches = cacheStorage(fetchAsset);
  await legacyCache(caches);
  await (await caches.open("unrelated-cache")).put("/keep",new Response("keep"));
  const current = runWorker(serviceWorker,caches,fetchAsset);
  await current.lifecycle("install");
  assert.equal(current.calls.skipWaiting,1);
  await current.lifecycle("activate");
  assert.equal(current.calls.claim,1);
  assert.ok((await caches.keys()).includes("unrelated-cache"));
  online=false;
  for (const path of ["/","/field/index.html"]) {
    const result = current.fetch(requestFor(path,true));
    assert.equal(result.intercepted,true);
    assert.equal(await (await result.response).text(),html);
  }
  for (const path of [entry,prefix+"model.mjs"]) {
    const result = current.fetch(requestFor(path));
    assert.equal(result.intercepted,true);
    assert.equal(await (await result.response).text(),await (await asset(path)).text());
  }
  let reply;
  current.message({type:"FIELD_VERSION"},{postMessage(value) { reply=value; }});
  assert.equal(reply?.version,version);
});

test("新版资源预缓存失败时保留旧离线入口与模块，且不抢占现有 worker", async () => {
  let failed = false;
  const fetchAsset = request => {
    if (new URL(request.url).pathname===entry) { failed=true; return Promise.reject(new Error("offline during upgrade")); }
    return network(request);
  };
  const caches = cacheStorage(fetchAsset);
  await legacyCache(caches);
  const current = runWorker(serviceWorker,caches,fetchAsset);
  await assert.rejects(current.lifecycle("install"),/offline during upgrade/);
  assert.equal(failed,true);
  assert.equal(current.calls.skipWaiting,0);
  assert.equal(current.calls.claim,0);
  assert.ok((await caches.keys()).includes("wuyi-shell-legacy"));
  assert.equal(await (await caches.match("/field/index.html",{cacheName:"wuyi-shell-legacy"})).text(),"legacy shell");
  assert.equal(await (await caches.match("/field/app.mjs",{cacheName:"wuyi-shell-legacy"})).text(),"legacy module");
});

test("非必要图库图片失败不会阻止离线采样页面准备，API和附件不进入页面缓存",async()=>{
  const requested=[],fetchAsset=request=>{const path=new URL(request.url).pathname;requested.push(path);if(path.startsWith("/reference-images/")||/\.(png|jpg)$/.test(path)&&path!==prefix+"planned-map.png")return Promise.reject(new Error("optional image offline"));return network(request);};
  const caches=cacheStorage(fetchAsset),current=runWorker(serviceWorker,caches,fetchAsset);await current.lifecycle("install");await current.lifecycle("activate");let result;await current.message({type:"FIELD_OFFLINE_STATUS"},{postMessage:value=>{result=value;}});assert.equal(result.ready,true);assert.equal(result.completed,result.total);assert.ok(requested.includes(prefix+"planned-map.png"));assert.ok(requested.every(path=>!path.startsWith("/api/")&&!path.startsWith("/reference-images/")&&(!/\.(png|jpg)$/.test(path)||path===prefix+"planned-map.png")));
  assert.equal(current.fetch(requestFor("/api/field/session")).intercepted,false);
});
test("登录页不能被当作脚本缓存，准备失败时保留旧离线页面",async()=>{
  const caches=cacheStorage(network);await legacyCache(caches);const current=runWorker(serviceWorker,caches,request=>new URL(request.url).pathname===entry?Promise.resolve(new Response("login",{headers:{"content-type":"text/html"}})):network(request));await assert.rejects(current.lifecycle("install"),/登录页|错误页面/);assert.equal(current.calls.skipWaiting,0);assert.ok((await caches.keys()).includes("wuyi-shell-legacy"));
});
test("离线状态检查真实缓存完整性，缺项后可重新准备",async()=>{
  const caches=cacheStorage(network),current=runWorker(serviceWorker,caches,network);let result;await current.message({type:"FIELD_OFFLINE_STATUS"},{postMessage:value=>{result=value;}});assert.equal(result.ready,false);assert.equal(result.completed,0);await current.message({type:"FIELD_PREPARE_OFFLINE"},{postMessage:value=>{result=value;}});assert.equal(result.ready,true);assert.equal(result.completed,result.total);assert.equal(await (await caches.match(entry,{cacheName:"wuyi-shell-"+version})).text(),await (await asset(entry)).text());
});
test("the complete Munsell PDF is served as PDF and remains byte-identical after an offline cache read",async()=>{
  const path=prefix+"references/munsell-soil-color.pdf",online=await asset(path);assert.equal(online.headers.get("content-type"),"application/pdf");const bytes=Buffer.from(await online.arrayBuffer());assert.equal(createHash("sha256").update(bytes).digest("hex"),SOIL_COLOR_REFERENCE.sha256);
  const caches=cacheStorage(network),active=runWorker(serviceWorker,caches,network);await active.lifecycle("install");await active.lifecycle("activate");const offline=runWorker(serviceWorker,caches,async()=>{throw new Error("offline fixture");}),result=offline.fetch(requestFor(path));assert.equal(result.intercepted,true);const response=await result.response;assert.equal(response.status,200);assert.equal(response.headers.get("content-type"),"application/pdf");assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);
});
test("offline cache includes local EXIF and terrain modules, with sensor permission limited to this origin",async()=>{
  const response=await asset("/"),policy=response.headers.get("permissions-policy");assert.ok(policy.includes("geolocation=()"));for(const name of ["accelerometer","gyroscope","magnetometer"])assert.ok(policy.includes(name+"=(self)"));
  const caches=cacheStorage(network),installed=runWorker(serviceWorker,caches,network);await installed.lifecycle("install");await installed.lifecycle("activate");const offline=runWorker(serviceWorker,caches,async()=>{throw new Error("offline fixture");});for(const module of ["terrain-math.mjs","terrain-sensors.mjs","photo-gps-data.mjs","photo-gps.mjs","vendor/exifr.mjs"]){const result=offline.fetch(requestFor(prefix+module));assert.equal(result.intercepted,true);assert.equal((await result.response).status,200);}
});
test("installed field shell reopens immediately without touching a hanging or captive network",async()=>{
  const caches=cacheStorage(network),installed=runWorker(serviceWorker,caches,network);await installed.lifecycle("install");await installed.lifecycle("activate");let fetches=0;const hanging=runWorker(serviceWorker,caches,()=>{fetches++;return new Promise(()=>{});});assert.equal(await (await hanging.fetch(requestFor("/",true)).response).text(),html);assert.equal(fetches,0);
});
test("the offline plan image and local field tools are available on the first disconnected open",async()=>{
  const caches=cacheStorage(network),installed=runWorker(serviceWorker,caches,network);await installed.lifecycle("install");await installed.lifecycle("activate");const offline=runWorker(serviceWorker,caches,async()=>{throw new Error("offline");});for(const path of ["planned-map.png","planned-points.mjs","map-plan.mjs","map.mjs","plan.mjs","quick-points.mjs","field-kit.mjs","two-step.mjs","two-step-data.mjs"]){const result=offline.fetch(requestFor(prefix+path));assert.equal((await result.response).status,200);}
});
test("offline soil PDF supports Safari single byte-range reads without network",async()=>{
  const caches=cacheStorage(network),installed=runWorker(serviceWorker,caches,network);await installed.lifecycle("install");await installed.lifecycle("activate");const path=prefix+"references/munsell-soil-color.pdf",bytes=Buffer.from(await (await asset(path)).arrayBuffer()),offline=runWorker(serviceWorker,caches,async()=>{throw new Error("offline");});
  for(const [range,from,to]of [["bytes=0-99",0,100],["bytes=-64",bytes.length-64,bytes.length],["bytes=100-",100,bytes.length]]){const response=await offline.fetch(requestFor(path,false,{range})).response;assert.equal(response.status,206);assert.equal(response.headers.get("content-range"),"bytes "+from+"-"+(to-1)+"/"+bytes.length);assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes.subarray(from,to));}
  assert.equal((await offline.fetch(requestFor(path,false,{range:"bytes="+bytes.length+"-"})).response).status,416);
});
test("an HTML response cannot masquerade as the offline reference PDF",async()=>{
  const caches=cacheStorage(network),current=runWorker(serviceWorker,caches,request=>new URL(request.url).pathname.endsWith("munsell-soil-color.pdf")?Promise.resolve(new Response("sign in",{headers:{"content-type":"text/html"}})):network(request));await assert.rejects(current.lifecycle("install"),/登录页|错误页面/);assert.equal(current.calls.skipWaiting,0);
});

test("cache-first Safari shells still reach the independent recovery page and uncached version descriptor",async()=>{
  const caches=cacheStorage(network),oldVersion="1111111111111111";
  const old=await readFile(new URL("./fixtures/cache-first-field-sw.js",import.meta.url),"utf8");
  const previous=runWorker(old.replace('"__VERSION__"',JSON.stringify(oldVersion)).replace('["__PRECACHE__"]',JSON.stringify(["/field/index.html"])).replace('["__OPTIONAL__"]','[]'),caches,network);
  await(await caches.open("wuyi-shell-"+oldVersion)).put("/field/index.html",new Response("previous cached page",{headers:{"content-type":"text/html"}}));
  assert.equal(await(await previous.fetch(requestFor("/",true)).response).text(),"previous cached page");
  for(const path of ["/update.html","/field-release.json"]){
    const result=previous.fetch(requestFor(path,path.endsWith("html")));assert.equal(result.intercepted,false);
    const response=await result.response;assert.equal(response.status,200);assert.equal(response.headers.get("cache-control"),"no-store");
    if(path.endsWith("json"))assert.equal((await response.json()).build,version);
    else {const page=await response.text();assert.match(page,/无需清除 Safari 网站数据/);assert.ok(page.includes(prefix+"update-page.mjs"));}
  }
});

test("old tabs retain their lazy modules until they report the new build; unrelated caches stay intact",async()=>{
  const caches=cacheStorage(network),oldVersion="1111111111111111",path="/field/"+oldVersion+"/lazy.mjs";
  await(await caches.open("wuyi-shell-"+oldVersion)).put(path,new Response("old lazy module",{headers:{"content-type":"text/javascript"}}));
  await(await caches.open("unrelated-cache")).put("/keep",new Response("keep"));
  const client={id:"existing-tab",url:origin+"/#quick"},current=runWorker(serviceWorker,caches,network,[client]);
  await current.lifecycle("install");await current.lifecycle("activate");
  assert.ok((await caches.keys()).includes("wuyi-shell-"+oldVersion));
  assert.equal(await(await current.fetch(requestFor(path)).response).text(),"old lazy module");
  await current.message({type:"FIELD_OFFLINE_STATUS",clientBuild:oldVersion},{postMessage(){}},client);
  assert.ok((await caches.keys()).includes("wuyi-shell-"+oldVersion));
  await current.message({type:"FIELD_OFFLINE_STATUS",clientBuild:version},{postMessage(){}},client);
  assert.ok(!(await caches.keys()).includes("wuyi-shell-"+oldVersion));assert.ok((await caches.keys()).includes("unrelated-cache"));
});

test("recovery requests stay network-only even if a stale recovery response exists in an old cache",async()=>{
  const caches=cacheStorage(network);await(await caches.open("wuyi-shell-old")).put("/field-release.json",Response.json({build:"stale"}));
  const current=runWorker(serviceWorker,caches,network);
  assert.equal((await(await current.fetch(requestFor("/field-release.json")).response).json()).build,version);
  assert.equal((await asset("/")).headers.get("cache-control"),"no-store");assert.equal((await asset("/field-sw.js")).headers.get("cache-control"),"no-store");
});

test("a future installing shell is not removed by a ready tab's status checks",async()=>{
  const caches=cacheStorage(network),future="wuyi-shell-3333333333333333";
  await(await caches.open(future)).put("/future-part",new Response("partial download"));
  const client={id:"current-tab",url:origin+"/#quick"},current=runWorker(serviceWorker,caches,network,[client],{installing:{state:"installing"}});
  await current.lifecycle("install");await current.lifecycle("activate");
  await current.message({type:"FIELD_OFFLINE_STATUS",clientBuild:version},{postMessage(){}},client);
  assert.ok((await caches.keys()).includes(future));assert.equal(await(await caches.match("/future-part",{cacheName:future})).text(),"partial download");
});

test("Safari client-enumeration failures do not block a complete shell or discard its predecessor",async()=>{
  const caches=cacheStorage(network);await legacyCache(caches);
  const current=runWorker(serviceWorker,caches,network,()=>{throw Error("Safari client enumeration unavailable");});
  await current.lifecycle("install");await current.lifecycle("activate");let status;
  await current.message({type:"FIELD_OFFLINE_STATUS"},{postMessage:value=>{status=value;}});
  assert.equal(status.ready,true);assert.equal(current.calls.claim,1);assert.ok((await caches.keys()).includes("wuyi-shell-legacy"));
});
