import {matchesPlan} from "./quick-points.mjs";
import {PLAN_INFO} from "./planned-points.mjs";
import { PLANNED_POINTS } from "./planned-points.mjs";
import { btn,esc } from "./ui.mjs";
import { preparePlannedPoints } from "./plan.mjs";

// Preparing bundled sampling points must not depend on a successful network sync.
export async function prepareOfflineData(rows) {
  const points=preparePlannedPoints(rows);
  return {records:points.records,pointWarnings:points.warnings.join(" ")};
}

const checkedPlans=new WeakMap();
export function offlineLocalData(rows,plan=PLANNED_POINTS) {
  if(plan===PLANNED_POINTS && checkedPlans.has(rows))return checkedPlans.get(rows);
  const ids=new Map();
  for(const p of rows)if(p.kind==="point")ids.set(p.id,ids.has(p.id)?null:p);
  const count=plan.filter(p=>p.id&&p.data.plannedId&&matchesPlan(ids.get(p.id),p)).length;
  const result={points:count,totalPoints:plan.length,dataReady:count===plan.length,planVerified:count===plan.length,planVersion:PLAN_INFO.sha256.slice(0,12)};
  if(plan===PLANNED_POINTS)checkedPlans.set(rows,result);
  return result;
}
export async function probeOfflineStorage({active,readMeta,writeMeta,storage,rememberAccount}) {
  if(!active)return {ready:false,error:""};
  try {
    const session=await readMeta("sessionInfo");if(!session?.account)return {ready:false,error:""};
    let marker=false;
    try{const local=storage??globalThis.localStorage;local.setItem("wuyishan-field-account",session.account);marker=local.getItem("wuyishan-field-account")===session.account;}catch{}
    if(!marker&&!(await rememberAccount?.(session.account)))throw new Error("账户信息未能保存在本机。");
    const probe=Date.now()+":"+Math.random().toString(16).slice(2);
    await writeMeta("offlineStorageProbe",probe);
    if(await readMeta("offlineStorageProbe")!==probe)throw new Error("本机台账未能完成写入核验。");
    return {ready:true,error:""};
  }catch(error){return {ready:false,error:error.name==="QuotaExceededError"?"本机存储空间不足，请释放空间后重新准备离线。":"浏览器暂时无法保存网站数据，请在Safari普通浏览窗口直接打开网站后重试。"};}
}
export function offlineView(cache,local={}) {
  const result={...cache,...local,canRecord:!!(cache.cacheReady&&cache.controlled&&!cache.outdated&&local.storageReady&&!local.storageError&&!cache.error),ready:false,title:"正在准备离线页面",message:cache.total?"正在保存离线页面："+cache.completed+" / "+cache.total+" 项。":"正在检查离线页面和本机存储。",phase:"preparing"};
  if(cache.unsupported)return {...result,phase:"unsupported",title:"当前页面无法启用离线",message:cache.error};
  if(cache.error||local.storageError)return {...result,phase:"error",title:"离线准备未完成",message:local.storageError||cache.error};
  if(cache.outdated)return {...result,phase:"reload",title:"离线页面版本已更新，请刷新",message:"刷新页面后会继续核验当前版本的离线准备状态。"};
  if(!cache.cacheReady)return result;
  if(!local.storageReady)return {...result,phase:"storage",title:"正在建立本机离线台账",message:"页面已缓存，正在建立可读写的本机台账，不依赖云端登录。若长时间未完成，请点击“启用本机台账”重试。"};
  if(!local.dataReady&&local.dataError)return {...result,phase:"error",title:"离线位点尚未准备完成",message:local.dataError};
  if(!local.dataReady)return {...result,phase:"data",title:"正在准备离线位点",message:"计划位点 "+(local.points||0)+" / "+local.totalPoints+"。正在保存内置方案，请保持本页打开。"};
  if(!cache.controlled)return {...result,phase:"reload",title:"离线页面已保存，请刷新启用",message:"点击刷新后即可核验离线页面是否已接管当前网站。"};
  return {...result,ready:true,phase:"ready",title:"离线工作已就绪",message:local.localOnly?"本机台账和位点已准备，可在线或离线采样；联网登录项目账号后，本机数据将转入账号并同步上传。":"页面和采样位点已保存到本机，可在同一设备、同一浏览器断网采样；联网后自动同步。"};
}
export function renderOfflineNotice(info) {
  const action=(info.phase==="reload"?"":btn(info.ready?"检查离线准备":info.phase==="storage"?"启用本机台账":"重新准备离线","prepare-offline",{style:"small"}))+btn("刷新启用离线","offline-reload",{style:"small"});
  return '<section class="offline-notice '+(info.ready?'ready':info.phase==='error'||info.phase==='unsupported'?'warn':'preparing')+'" aria-label="离线准备状态"><div class="offline-notice-main"><h2>'+esc(info.title)+'</h2><p>'+esc(info.message)+'</p>'+(info.phase==="preparing"&&info.total?'<progress max="'+info.total+'" value="'+info.completed+'" aria-label="离线页面下载进度"></progress>':"")+'</div><div class="actions">'+action+(info.authRequired||info.localOnly?'<a class="button small" href="/signin-with-chatgpt?return_to=/" target="_top">登录后同步上传</a>':"")+btn("iPhone离线调查准备","field-kit-open",{style:"small"})+btn("查看详情","sync-panel",{style:"small"})+'</div>'+(!info.ready?'<details class="offline-safari-help"><summary>Safari离线准备步骤</summary><p>使用Safari普通浏览窗口直接打开网站，先保持本页打开完成本机台账和页面缓存，直到上方显示“离线工作已就绪”。也可通过Safari分享菜单添加到主屏幕。请使用同一浏览器继续离线采样。多人可使用同一项目账号，在各自设备完成离线准备后同时采样；本机分别保存，回网后同步合并。样品编号请事先分工，重号或同时修改同一记录会列入待核对，不直接覆盖。</p></details>':"")+'</section>';
}
export function createOfflineController({build,getLocalState,onChange,navigator:nav=globalThis.navigator,secureContext=globalThis.isSecureContext!==false,channelFactory=()=>new MessageChannel(),timeoutMs=15000,stallMs=90000}) {
  let registration,disposed=false,epoch=0,stall,repairing=false;
  const state={cacheReady:false,controlled:false,completed:0,total:0,error:"",unsupported:false,outdated:false};
  const watched=new WeakSet(),cleanups=[];
  const getState=()=>offlineView(state,getLocalState());
  const emit=()=>{if(!disposed)onChange(getState());};
  const fail=error=>{clearTimeout(stall);state.error=typeof error==="string"?error:error?.message||"离线页面暂时未准备完成，请保持联网后重试。";emit();};
  function arm(){clearTimeout(stall);if(!state.cacheReady&&!disposed)stall=setTimeout(()=>fail("离线下载长时间未完成，请保持联网后点击重新准备。"),stallMs);}
  function ask(worker,type,limit=timeoutMs) {
    return new Promise((resolve,reject)=>{
      const channel=channelFactory();let done=false;
      const finish=(error,value)=>{if(done)return;done=true;clearTimeout(timer);channel.port1.close();error?reject(error):resolve(value);};
      const timer=setTimeout(()=>finish(new Error("离线页面响应超时，请保持本页打开后重试。")),limit);
      channel.port1.onmessage=event=>finish(null,event.data);
      try{worker.postMessage({type,clientBuild:build},[channel.port2]);}catch(error){finish(error);}
    });
  }
  async function check({repair=false}={}) {
    const controller=nav?.serviceWorker?.controller,worker=controller||registration?.active;if(!worker||disposed){emit();return getState();}
    const current=++epoch;
    try{
      let info=await ask(worker,"FIELD_OFFLINE_STATUS");if(disposed||current!==epoch)return getState();
      if(info.version!==build){state.cacheReady=false;state.controlled=false;state.outdated=!registration?.installing&&!registration?.waiting;if(state.outdated)clearTimeout(stall);emit();return getState();}
      if(!info.ready&&repair&&!repairing){repairing=true;try{info=await ask(worker,"FIELD_PREPARE_OFFLINE",120000);}finally{repairing=false;}}
      if(info.ready&&!controller){try{await ask(worker,"FIELD_CLAIM_CLIENTS");}catch{}if(disposed||current!==epoch)return getState();if(nav.serviceWorker.controller)return check();}
      if(disposed||current!==epoch)return getState();
      if(info.error)throw new Error(info.error);
      // Some browsers return a fresh wrapper from each controller getter.
      // The checked worker was the captured controller; controllerchange bumps
      // epoch, so a response from a superseded controller cannot mark ready.
      state.outdated=false;state.cacheReady=!!info.ready;state.controlled=state.cacheReady&&!!controller&&!!nav.serviceWorker.controller;state.completed=info.completed||0;state.total=info.total||0;state.error="";
      if(state.cacheReady)clearTimeout(stall);else arm();emit();
    }catch(error){if(!disposed&&current===epoch)fail(error);}
    return getState();
  }
  function watch(worker){
    if(!worker||watched.has(worker))return;watched.add(worker);
    const change=()=>{if(worker.state==="activated")void check();else if(worker.state==="redundant"&&!state.cacheReady)fail(state.error||"离线页面安装未完成，请保持联网后重试。");};
    worker.addEventListener?.("statechange",change);cleanups.push(()=>worker.removeEventListener?.("statechange",change));if(worker.state==="redundant")change();
  }
  const controllerChange=()=>{void check();};
  const progress=event=>{
    const data=event.data;if(disposed||data?.type!=="FIELD_OFFLINE_PROGRESS"||data.version!==build)return;
    if(data.phase==="error"){fail(data.error);return;}
    state.error="";state.outdated=false;state.completed=data.completed||0;state.total=data.total||0;arm();emit();
    if(data.phase==="cached")void check();
  };
  nav?.serviceWorker?.addEventListener?.("controllerchange",controllerChange);
  nav?.serviceWorker?.addEventListener?.("message",progress);
  async function start({repair=false}={}) {
    if(disposed)return getState();state.error="";
    if(!secureContext||!nav?.serviceWorker){state.unsupported=true;fail("此页面不支持离线缓存，请使用Safari普通窗口直接打开网站。在线功能仍可使用。");return getState();}
    arm();emit();
    try{
      try{registration=await nav.serviceWorker.register("/field-sw.js?release="+encodeURIComponent(build),{scope:"/",updateViaCache:"none"});}
      catch(error){registration=await nav.serviceWorker.getRegistration?.("/");if(!registration&&!nav.serviceWorker.controller)throw error;}
      if(disposed)return getState();
      const update=()=>watch(registration?.installing);registration?.addEventListener?.("updatefound",update);cleanups.push(()=>registration?.removeEventListener?.("updatefound",update));
      watch(registration?.installing);watch(registration?.waiting);watch(registration?.active);
      if(!registration?.active&&!nav.serviceWorker.controller)nav.serviceWorker.ready?.then(()=>{if(!disposed)void check({repair});}).catch(error=>{if(!disposed)fail(error);});
      const result=await check({repair});
      if(repair&&registration?.update)registration.update().catch(error=>{if(!state.cacheReady)fail(error);});
      return result;
    }catch(error){fail(error);return getState();}
  }
  return {start,check,getState,refresh:emit,dispose(){disposed=true;epoch++;clearTimeout(stall);nav?.serviceWorker?.removeEventListener?.("controllerchange",controllerChange);nav?.serviceWorker?.removeEventListener?.("message",progress);for(const cleanup of cleanups)cleanup();}};
}
