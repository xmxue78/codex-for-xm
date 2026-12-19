const version = "__VERSION__";
const cacheName = "wuyi-shell-" + version;
const urls = ["__PRECACHE__"];
const optionalUrls = ["__OPTIONAL__"];
const shell = "/field/index.html";
let preparing;
const clientBuilds=new Map();
async function pruneUnusedShells(){
  try{
  if(!self.clients.matchAll)return;
  if(self.registration?.installing||self.registration?.waiting)return;
  const clients=await self.clients.matchAll({type:"window",includeUncontrolled:true});
  // Older tabs may still need their lazy modules to save a draft. Keep their
  // complete shell until every open application tab reports the current build.
  if(clients.some(client=>clientBuilds.get(client.id)!==version))return;
  const names=await caches.keys();
  await Promise.all(names.filter(name=>name.startsWith("wuyi-shell-")&&name!==cacheName).map(name=>caches.delete(name)));
  }catch{} // Cache housekeeping must never prevent a verified offline shell.
}
function validCachedType(url,response){
  if(!response?.ok)return false;const type=response.headers.get("content-type")||"";
  if(/\.m?js$/.test(url))return /(?:java|ecma)script/i.test(type);
  if(/\.css$/.test(url))return type.includes("text/css");
  if(/\.pdf$/.test(url))return type.includes("application/pdf");
  if(/\.png$/.test(url))return type.includes("image/png");
  if(url===shell)return type.includes("text/html");
  return true;
}

async function cachedResponse(request,response){
  const range=request.headers.get("range");
  if(!range||!response.headers.get("content-type")?.includes("application/pdf"))return response;
  const match=/^bytes=(\d*)-(\d*)$/.exec(range);if(!match||!match[1]&&!match[2])return response;
  const bytes=new Uint8Array(await response.arrayBuffer()),size=bytes.length;
  const start=match[1]?Number(match[1]):Math.max(0,size-Number(match[2])),end=match[1]&&match[2]?Math.min(size-1,Number(match[2])):size-1;
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>=size||end<start)return new Response(null,{status:416,headers:{"content-range":"bytes */"+size}});
  const headers=new Headers(response.headers);headers.set("accept-ranges","bytes");headers.set("content-range","bytes "+start+"-"+end+"/"+size);headers.set("content-length",String(end-start+1));
  return new Response(bytes.slice(start,end+1),{status:206,headers});
}

async function status() {
  const cache=await caches.open(cacheName),available=await Promise.all(urls.map(url=>cache.match(url)));
  const completed=available.filter((response,i)=>validCachedType(urls[i],response)).length;
  return {version,ready:completed===urls.length,completed,total:urls.length};
}
async function notify(detail) {
  if(!self.clients.matchAll)return;
  try{const clients=await self.clients.matchAll({type:"window",includeUncontrolled:true});for(const client of clients)try{client.postMessage({type:"FIELD_OFFLINE_PROGRESS",version,...detail});}catch{}}catch{}
}
async function resource(url) {
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),45000);
  try{
    const response=await fetch(url,{cache:"reload",credentials:"same-origin",signal:controller.signal});
    if(!response.ok)throw new Error("离线资源下载失败（HTTP "+response.status+"）。请保持联网并重试。");
    const type=response.headers.get("content-type")||"";
    if(!validCachedType(url,response))throw new Error("离线文件返回了登录页或错误页面，请先登录后重试。");
    if(url===shell&&(!type.includes("text/html")||!(await response.clone().text()).includes('content="'+version+'"')))throw new Error("页面版本尚未更新，请联网刷新后重试。");
    await response.clone().arrayBuffer();return response;
  }catch(error){if(error.name==="AbortError")throw new Error("离线资源下载超时，请保持联网后重试。");throw error;}finally{clearTimeout(timeout);}
}
function prepare() {
  if(preparing)return preparing;
  preparing=(async()=>{
    const cache=await caches.open(cacheName);let completed=0,index=0,failed=false;
    await notify({phase:"preparing",completed,total:urls.length});
    async function next(){
      while(!failed&&index<urls.length){
        const url=urls[index++],hit=await cache.match(url);
        try{if(!validCachedType(url,hit))await cache.put(url,await resource(url));}catch(error){failed=true;throw error;}
        if(failed)return;completed++;await notify({phase:"preparing",completed,total:urls.length});
      }
    }
    const results=await Promise.allSettled(Array.from({length:Math.min(4,urls.length)},next)),failure=results.find(result=>result.status==="rejected");if(failure)throw failure.reason;
    const result=await status();if(!result.ready)throw new Error("部分离线页面尚未完整保存，请重试。");
    await notify({phase:"cached",completed:result.completed,total:result.total});return result;
  })().catch(async error=>{await notify({phase:"error",error:error.message});throw error;}).finally(()=>{preparing=null;});
  return preparing;
}
self.addEventListener("install",event=>{
  event.waitUntil(prepare().then(()=>self.skipWaiting()));
});
self.addEventListener("activate",event=>{
  event.waitUntil(status().then(async result=>{
    if(!result.ready)throw new Error("离线资源尚未完整保存。");
    await pruneUnusedShells();
    await self.clients.claim();
  }));
});
self.addEventListener("message",event=>{
  const port=event.ports?.[0];
  if(event.source?.id&&typeof event.data?.clientBuild==="string")clientBuilds.set(event.source.id,event.data.clientBuild);
  if(event.data?.type==="FIELD_VERSION"){port?.postMessage({version});return;}
  if(event.data?.type==="FIELD_ACTIVATE_UPDATE"){
    const work=status().then(async result=>{if(result.ready)await self.skipWaiting();port?.postMessage(result);});event.waitUntil?.(work);return work;
  }
  if(["FIELD_OFFLINE_STATUS","FIELD_PREPARE_OFFLINE","FIELD_CLAIM_CLIENTS"].includes(event.data?.type)){
    const work=(async()=>{if(event.data.type==="FIELD_CLAIM_CLIENTS")await self.clients.claim();const result=await(event.data.type==="FIELD_PREPARE_OFFLINE"?prepare():status());if(result.ready)await pruneUnusedShells();return result;})().then(result=>port?.postMessage(result),error=>port?.postMessage({version,ready:false,error:error.message}));
    event.waitUntil?.(work);return work;
  }
});
self.addEventListener("fetch",event=>{
  const request=event.request,url=new URL(request.url);
  if(request.method!=="GET"||url.origin!==location.origin)return;
  if(url.pathname==="/update.html"||url.pathname==="/field-release.json"){
    event.respondWith(fetch(request,{cache:"no-store"}));
  }else if(request.mode==="navigate"&&(url.pathname==="/"||url.pathname===shell)){
    // The installed, versioned shell is complete. Open it immediately, including
    // on a weak connection that never settles. register/update checks upgrades.
    event.respondWith(caches.match(shell,{cacheName}).then(hit=>hit||fetch(request)));
  }else if(urls.includes(url.pathname)||optionalUrls.includes(url.pathname)){
    event.respondWith(caches.match(url.pathname,{cacheName}).then(async hit=>{
      if(hit)return cachedResponse(request,hit);const response=await fetch(request);
      if(response.ok&&!(response.headers.get("content-type")||"").includes("text/html")){const cache=await caches.open(cacheName);await cache.put(url.pathname,response.clone());}
      return response;
    }));
  }else if(url.pathname.startsWith("/field/")){
    event.respondWith(caches.match(url.pathname).then(hit=>hit?cachedResponse(request,hit):fetch(request)));
  }
});
