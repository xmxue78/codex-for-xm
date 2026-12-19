const validBuild=value=>typeof value==="string"&&/^[a-f0-9]{16}$/.test(value);
const esc=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const safeView=value=>["#quick","#weather","#progress","#map"].includes(value)?value:"#quick";
async function bounded(promise,timeoutMs=30000){let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("联网更新超时，请在网络稳定后重试。原有资料仍保留。")),timeoutMs);})]);}finally{clearTimeout(timer);}}
export const recoveryPath=view=>"/update.html?view="+encodeURIComponent(safeView(view));

export async function readSiteRelease(fetcher=globalThis.fetch,timeoutMs=10000) {
  const controller=new AbortController();let timer;
  try {
    const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(new Error("更新检查超时，请在网络稳定后重试。"));},timeoutMs);});
    const request=(async()=>{
      const response=await fetcher("/field-release.json?check="+Date.now(),{cache:"no-store",credentials:"same-origin",signal:controller.signal});
      if(!response.ok||!response.headers.get("content-type")?.includes("application/json"))throw Error("暂时无法取得网站版本，请联网重试。");
      const release=await response.json();
      if(!validBuild(release.build))throw Error("网站版本信息不完整，请稍后重试。");
      return release;
    })();
    return await Promise.race([request,timeout]);
  } finally {clearTimeout(timer);}
}

export function renderSiteUpdate(info) {
  const message=info.updating?"正在保存本机草稿…":info.checking?"正在检查网站更新…":info.available?"网站有新版，请保存草稿后更新":info.offline?"离线使用中，联网后检查更新":info.checked?"已是最新界面":"现场资料展开版";
  return '<section class="site-update-bar'+(info.available?' has-update':'')+'" aria-label="网站版本更新"><div><strong>'+message+'</strong><small>页面版本 '+esc(info.build?.slice(0,8))+'</small>'+(info.error?'<p role="alert">'+esc(info.error)+'</p>':'')+'</div><div class="actions"><button type="button" class="button small" data-action="site-check-update"'+(info.checking||info.updating?' disabled':'')+'>检查网站更新</button>'+(info.available?'<button type="button" class="button primary small" data-action="site-apply-update"'+(info.updating?' disabled':'')+'>保存草稿并更新</button>':'')+'</div></section>';
}

export function createSiteUpdateController({build,fetcher=globalThis.fetch,onChange=()=>{},prepareDraft=async()=>{},navigate=url=>globalThis.location.assign(url),view=()=>globalThis.location.hash,online=()=>globalThis.navigator?.onLine!==false,window:win=globalThis.window,document:doc=globalThis.document,navigator:nav=globalThis.navigator,now=Date.now,throttleMs=30000,intervalMs=300000}) {
  let disposed=false,pending,lastAttempt=-Infinity,interval;
  const cleanups=[],state={build,latest:"",checked:false,checking:false,updating:false,offline:false,error:""};
  const getState=()=>({...state,available:!!state.latest&&state.latest!==build});
  const emit=()=>{if(!disposed)onChange(getState());};
  async function check({force=false}={}) {
    if(disposed)return getState();
    if(!online()){state.offline=true;emit();return getState();}
    if(pending)return pending;
    if(!force&&now()-lastAttempt<throttleMs)return getState();
    lastAttempt=now();state.offline=false;state.error="";state.checking=true;emit();
    pending=(async()=>{
      try {
        const release=await readSiteRelease(fetcher);
        if(!disposed){state.latest=release.build;state.checked=true;}
        try{const registration=await nav?.serviceWorker?.getRegistration?.("/");void Promise.resolve(registration?.update?.()).catch(()=>{});}catch{}
      } catch(error){if(!disposed)state.error=error.message||"更新检查未完成，已有离线资料仍保留。";}
      finally {pending=null;state.checking=false;emit();}
      return getState();
    })();
    return pending;
  }
  async function update() {
    if(disposed||state.updating)return false;
    if(!online()){state.offline=true;state.error="请联网后更新。现有离线资料继续保留。";emit();return false;}
    state.updating=true;state.error="";emit();
    try {await prepareDraft();navigate(recoveryPath(view()));return true;}
    catch(error){state.error=error.message||"草稿未能保存，更新已暂停。";return false;}
    finally {state.updating=false;emit();}
  }
  function listen(target,name,handler){target?.addEventListener?.(name,handler);cleanups.push(()=>target?.removeEventListener?.(name,handler));}
  function start(){
    if(disposed||interval)return;
    const foreground=()=>{if(!doc?.hidden)void check();};
    listen(win,"pageshow",foreground);listen(win,"online",()=>void check({force:true}));listen(doc,"visibilitychange",foreground);
    interval=setInterval(foreground,intervalMs);interval.unref?.();void check();
  }
  return {getState,check,update,start,dispose(){disposed=true;clearInterval(interval);for(const cleanup of cleanups)cleanup();}};
}

// This entry bypasses the cached application shell. It never opens, deletes or
// migrates IndexedDB, photos or the synchronization queue.
export async function runSiteRecovery({fetcher=globalThis.fetch,navigator:nav=globalThis.navigator,onProgress=()=>{},navigate=url=>globalThis.location.replace(url),view="#quick",channelFactory=()=>new MessageChannel(),now=Date.now,wait=ms=>new Promise(resolve=>setTimeout(resolve,ms)),timeoutMs=180000}) {
  if(nav?.onLine===false)throw Error("当前没有网络，请联网后重试。原有离线资料仍保留。");
  if(!nav?.serviceWorker)throw Error("请在 Safari 普通窗口直接打开本站后重试。");
  onProgress({phase:"checking",message:"正在联网核对最新界面…"});
  const release=await readSiteRelease(fetcher),target=release.build;
  let failure;
  const progress=event=>{const d=event.data;if(d?.type!=="FIELD_OFFLINE_PROGRESS"||d.version!==target)return;if(d.phase==="error")failure=Error(d.error||"下载中断，请联网重试。");onProgress({phase:"preparing",build:target,completed:d.completed||0,total:d.total||0,message:"正在保存最新离线页面和调查资料…"});};
  const ask=(worker,type)=>new Promise((resolve,reject)=>{
    const channel=channelFactory();let settled=false;
    const finish=(error,data)=>{if(settled)return;settled=true;clearTimeout(timer);channel.port1.close();error?reject(error):resolve(data);};
    const timer=setTimeout(()=>finish(Error("页面更新响应超时，请重试。")),5000);
    channel.port1.onmessage=e=>finish(null,e.data);
    try{worker.postMessage({type,clientBuild:target},[channel.port2]);}catch(error){finish(error);}
  });
  nav.serviceWorker.addEventListener("message",progress);
  try {
    onProgress({phase:"preparing",build:target,message:"正在下载最新离线页面，请保持本页打开…"});
    const registration=await bounded(nav.serviceWorker.register("/field-sw.js?release="+target,{scope:"/",updateViaCache:"none"}));
    await bounded(registration.update());
    const deadline=now()+timeoutMs;
    while(now()<deadline){
      if(failure)throw failure;
      for(const worker of [registration.waiting,registration.active].filter(Boolean)){
        let info;try{info=await ask(worker,"FIELD_OFFLINE_STATUS");}catch{continue;}
        if(info.version!==target||!info.ready)continue;
        if(worker===registration.waiting){await ask(worker,"FIELD_ACTIVATE_UPDATE");continue;}
        await ask(worker,"FIELD_CLAIM_CLIENTS");
        const controller=nav.serviceWorker.controller;
        if(!controller)continue;
        const controlled=await ask(controller,"FIELD_OFFLINE_STATUS");
        if(controlled.version!==target||!controlled.ready)continue;
        onProgress({phase:"ready",build:target,completed:controlled.completed,total:controlled.total,message:"新版离线资料已就绪，正在返回采样页面…"});
        const destination="/?field_update="+target+safeView(view);navigate(destination);
        return {build:target,ready:true,destination};
      }
      await wait(1000);
    }
    throw Error("更新未能完成，请在稳定网络下重试；原有台账与照片未清除。");
  } finally {nav.serviceWorker.removeEventListener("message",progress);}
}
