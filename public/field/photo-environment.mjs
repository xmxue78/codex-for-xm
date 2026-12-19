import {thumbnail} from "./vendor/exifr.mjs";
import {parsePhotoGPS} from "./photo-gps-data.mjs";
import {options} from "./ui.mjs";
import {fieldAPI,readMeta,writeMeta,attachmentBlob} from "./storage.mjs";
const labels={time:"拍摄时间（北京）",lat:"纬度 °",lng:"经度 °",accuracy:"精度 m",elevation:"海拔 m",direction:"拍摄方向 °",slope:"坡度 °",aspect:"坡向 °",terrain:"地形位置",temperature_2m:"气温 ℃",relative_humidity_2m:"相对湿度 %",precipitation:"前一小时降水 mm",precipitation_sum:"日降水 mm",wind_speed_10m:"风速 m/s",wind_direction_10m:"风向 °",surface_pressure:"气压 hPa",cloud_cover:"云量 %",sunshine_duration:"日照 h",temperature_2m_max:"日最高气温 ℃",temperature_2m_min:"日最低气温 ℃"};
const wx=Object.keys(labels).slice(9),finite=Number.isFinite;
const esc=v=>String(v??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll('"',"&quot;");
const valid=v=>finite(v.lat)&&finite(v.lng)&&Math.abs(v.lat)<=90&&Math.abs(v.lng)<=180;
const beijing=t=>new Date(Date.parse(t)+28800000).toISOString().slice(0,19);
const now=()=>new Date().toISOString();
function put(p,k,value,source,status="已自动识别"){
 if(value==null||value===""||p.manual[k]||p.values[k]!=null)return;
 p.values[k]=value;p.sources[k]={source,status};
}
export function identify(result,point={},common={}){
 const {clock,data:d}=result,p={version:1,original:result,values:{},sources:{},manual:{},changes:[],responses:{},pending:true};
 const ex="照片EXIF原始数据";
 if(clock.fixTime)put(p,"time",beijing(clock.fixTime),clock.source+" "+clock.offset);
 if(valid(d)){
   for(const k of ["lat","lng","accuracy"])put(p,k,d[k],"照片GPS原始记录");
 }else if(valid(point)){
   for(const k of ["lat","lng","accuracy"])put(p,k,point[k],"继承监测点坐标");
 }
 put(p,"elevation",d.elevation,ex);
 put(p,"direction",d.rawFields.exif.GPSImgDirection,ex);
 put(p,"slope",common.slopeDegrees,common.slopeMeasureMethod||"人工填写");
 put(p,"aspect",common.aspectAzimuth,common.aspectMeasureMethod||"人工填写");
 return p;
}
function reset(p,location){
 if(Object.keys(p.responses).length)(p.priorQueries??=[]).push(p.responses);
 p.responses=location?{}:p.responses.dem?{dem:p.responses.dem}:{};
 for(const k of [...wx,...(location?["accuracy","elevation","slope","aspect","terrain"]:[])])
 if(!p.manual[k]&&(wx.includes(k)||k==="accuracy"||p.sources[k]?.source.startsWith("DEM"))){delete p.values[k];delete p.sources[k]}
 p.pending=true;
}
export function correct(p,k,value,source="人工填写"){
 if(p.values[k]===value)return;
 p.changes.push({at:now(),key:k,before:p.values[k],source:p.sources[k],after:value,by:source});
 if(["lat","lng","time"].includes(k))reset(p,k!=="time");
 p.values[k]=value;p.manual[k]=true;p.sources[k]={source,status:source==="人工填写"?"人工修正":"已自动识别"};
}
const cache=new Map();
async function request(path){
 if(cache.has(path))return cache.get(path);
 const job=(async()=>{for(let i=0;i<2;i++)try{return await fieldAPI(path)}catch(e){if(i||!navigator.onLine||[401,403,429].includes(e.status))throw e}})();
 cache.set(path,job);
 try{const result=await job;setTimeout(()=>cache.delete(path),3600000);return result}catch(e){cache.delete(path);throw e}
}
export async function enrich(p,get=request,online=navigator.onLine){
 const v=p.values,day=v.time?.slice(0,10);
 p.failed=false;
 if(!valid(v)||!online){p.pending=true;return p}
 const models=day?["dem","era5_land","era5"]:["dem"];
 await Promise.all(models.map(async model=>{
   try{
    const path="/weather/photo?"+new URLSearchParams({lat:v.lat,lng:v.lng,date:model==="dem"?"":day,model});
    const r=p.responses[model]??await get(path);
    p.responses[model]=r;
   }catch{p.failed=true}
 }));
 const z=p.responses.dem?.raw?.elevation;
 if(z?.length===5&&z.every(finite)){
   const [h,n,s,e,w]=z,x=(e-w)/222.4,y=(n-s)/222.4,g=Math.hypot(x,y);
   const dem=(k,a)=>put(p,k,a,"DEM 高程估算 · Copernicus GLO-90 模型计算","已自动查询");
   dem("elevation",h);dem("slope",+((Math.atan(g)*180/Math.PI).toFixed(2)));
   if(g)dem("aspect",+((Math.atan2(-x,-y)*180/Math.PI+360)%360).toFixed(2)%360);
   if(h>Math.max(n,s,e,w))dem("terrain","局部高地");
   if(h<Math.min(n,s,e,w))dem("terrain","局部低地");
 }
 for(const m of ["era5_land","era5"]){
   const r=p.responses[m];if(!r||!day)continue;
   for(const group of ["hourly","daily"]){
    const a=r.raw[group],i=a?.time?.indexOf(group==="daily"?day:v.time.slice(0,13)+":00");
    if(!(i>=0))continue;
    for(const k of wx)if(finite(a[k]?.[i]))put(p,k,k==="sunshine_duration"?+(a[k][i]/3600).toFixed(3):a[k][i],"Open-Meteo "+(m==="era5_land"?"ERA5-Land":"ERA5")+" 再分析 "+r.resolution,"已自动查询");
   }
 }
 p.pending=wx.some(k=>v[k]==null);
 return p;
}
function report(p,edit=false){
 const o=p.original;
 return '<p>'+esc(o.fileName)+' · '+(Object.keys(o.data.rawFields.exif).length?"EXIF 已读取":"EXIF 待补充")+'<br>原始时间 '+esc(o.clock.raw)+' '+esc(o.clock.offset)+'</p>'+
 (o.warnings.length?'<p>'+esc(o.warnings.join(" "))+'</p>':"")+
 '<p>'+(p.pending?(navigator.onLine?"气象数据待补充":"待联网查询"):"气象已填写")+(p.failed?" · 查询失败":"")+'</p>'+
 '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(145px,100%),1fr));gap:10px">'+
 Object.entries(labels).map(([k,label])=>{
 const s=p.sources[k],v=p.values[k];
 return '<label style="min-width:0;overflow-wrap:anywhere">'+label+(edit?'<input style="width:100%;min-width:0" data-env="'+k+'" type="'+(k==="time"?"datetime-local":k==="terrain"?"text":"number")+'" step="'+(k==="time"?1:"any")+'" value="'+esc(v)+'">':'<br><b>'+esc(v)+'</b>')+'<br><small>'+esc(s?s.source+" · "+s.status:"待补充")+'</small></label>'
 }).join("")+'</div><p>按北京时间整点匹配，小时降水为整点前 1 小时，日统计为当日 00–24 时。再分析网格值，非现场实测或预报。</p>';
}
export function history(row,rows){
 const id=row.kind==="samplingEvent"?row.id:row.data.eventId;
 if(!id)return "";
 const ref=rows.find(r=>r.kind==="samplingEvent"&&r.id===id)?.data.environmentPhotoId;
 return rows.filter(r=>r.kind==="fieldPhoto"&&r.data.photoEnvironment&&(row.kind==="fieldPhoto"?r.id===row.id:r.data.eventId===id)).map(r=>{
 try{const p=JSON.parse(r.data.photoEnvironment);return '<details class="q-card"><summary>'+esc((ref?ref===r.id:p.primary)?"主要定位参考 · ":"现场环境 · ")+esc(r.data.files[0].name)+'</summary><env-original data-id="'+esc(r.id)+'"></env-original>'+report(p)+'<details><summary>原始数据与修改记录</summary><pre style="white-space:pre-wrap;overflow-wrap:anywhere">'+esc(JSON.stringify(p,null,2))+'</pre></details></details>'}catch{return ""}
 }).join("");
}
const uid=()=>crypto.randomUUID();
const current=p=>p.values.time&&Math.abs(Date.now()-Date.parse(p.values.time+"+08:00"))<120000;
export function installEnvironment(controller,state,save,toast){
 customElements.define("env-original",class extends HTMLElement{
 connectedCallback(){
  this.innerHTML='<button type="button">查看原图</button>';
  this.onclick=async()=>{try{
   const file=state.rows.find(r=>r.id===this.dataset.id&&r.kind==="fieldPhoto").data.files[0];
   const blob=await attachmentBlob(file);if(!this.isConnected)return;
   this.url=URL.createObjectURL(blob);
   this.innerHTML='<img style="width:100%" src="'+this.url+'"><a download="'+esc(file.name)+'" href="'+this.url+'">下载原件</a>';this.onclick=null;
  }catch(e){toast(e.message)}}
 }
 disconnectedCallback(){if(this.url)URL.revokeObjectURL(this.url)}
 });
 const sessions=new Map();
 customElements.define("photo-environment",class extends HTMLElement{
 async connectedCallback(){
  const session=await readMeta("sessionInfo");
  if(!this.isConnected)return;
  const scope=controller.terrainContext(),key="env:"+scope.pointId+":"+scope.eventId;
  if(scope.pointId!==this.dataset.point)return;
  const handle=session?.account+"|"+key;
  if(!sessions.has(handle))sessions.set(handle,readMeta(key).then(list=>({list:list||[],urls:[],writes:Promise.resolve()})));
  const b=await sessions.get(handle);if(!this.isConnected)return;
  const point=state.rows.find(r=>r.kind==="point"&&r.id===scope.pointId)?.data||{};
  const common=()=>({...state.rows.find(r=>r.kind==="samplingEvent"&&r.id===scope.eventId)?.data,...state.quick?.common});
  const persist=()=>{
   const copy=structuredClone(b.list);
   b.writes=b.writes.catch(()=>{}).then(async()=>{if((await readMeta("sessionInfo"))?.account!==session?.account)throw Error("账号已切换");await writeMeta(key,copy)});
   return b.writes;
  };
  const entryLabel=i=>{
   const entry=b.list[i],target=entry.target||"event",choices=controller.photoSelection().choices;
   return (choices.find(([id])=>id===target)?.[1]||entry.targetLabel||"原归属待核对")+" · "+(entry.category||"采样点环境");
  };
  const redraw=()=>{
   for(const url of b.urls)URL.revokeObjectURL(url);b.urls=[];
   const list=b.list,selection=controller.photoSelection();
   this.innerHTML='<div class="photo-upload"><div class="form-grid"><label class="field"><span>新添加照片关联到</span><select data-photo-selection="target">'+options(selection.choices,selection.target)+'</select></label><label class="field"><span>照片类别</span><select data-photo-selection="category">'+options(selection.categories,selection.category)+'</select></label></div><label class="field photo-upload-input"><span>上传照片，自动识别采样环境</span><input id="quick-photo-upload" type="file" multiple accept="image/*,.heic,.heif,.tif,.tiff" aria-label="拍照或选择现场原图"></label><p class="fine muted">手机可选择拍照或图库，多张可一次选入，每张 ≤20 MB。原图、GPS和拍摄时间分别保留。同一对象重复选择的原图将复用，已有环境记录保留。环境查询只向 Open-Meteo 发送坐标和日期。</p>'+
    (b.busy?'<p role="status">正在处理，请稍候…</p>':"")+
    list.map(({blob,p,id},i)=>{
     const url=URL.createObjectURL(blob);b.urls.push(url);
     return '<details data-index="'+i+'" '+(i===b.index||!i&&!b.index?"open":"")+'><summary><img alt="原图预览" style="width:72px;height:64px;object-fit:cover;vertical-align:middle;border-radius:8px" src="'+url+'"> '+esc(blob.name)+(p.primary?" · 主参考":"")+'</summary>'+
     '<p class="photo-draft-scope">'+esc(entryLabel(i))+'</p><button type="button" name="assign">改为上方选择的归属</button> <button type="button" name="primary">设为主要定位参考</button> <button type="button" name="remove">移除草稿</button>'+
     (!p.values.time&&p.original.clock.local?'<button type="button" name="zone">确认原始时间为北京时间</button>':"")+
     (!valid(p.values)&&current(p)?'<button type="button" name="device">授权设备实时定位（确认仍在现场）</button>':"")+
     report(p,true)+'</details>'
    }).join("")+
    (list.length?'<div style="display:flex;flex-wrap:wrap;gap:8px"><button type="button" name="read">重新识别</button><button type="button" name="query">查询历史气象</button><button class="primary" type="button" name="fill">填入采样记录</button></div>'+(b.ready?'<h3>采样记录 · '+esc(scope.pointCode)+'</h3>'+report(list.find(x=>x.p.primary).p)+'<p>'+list.map((entry,i)=>esc(entryLabel(i))).join("<br>")+'</p><button type="button" class="primary" name="save">确认保存照片与环境</button>':""):"")+
    '</div>';
   this.querySelectorAll("summary img").forEach((img,i)=>{
    img.onerror=async()=>{img.onerror=null;try{
      const bytes=await thumbnail(await list[i].blob.arrayBuffer());
      if(!bytes||!img.isConnected)return;
      const thumb=URL.createObjectURL(new Blob([bytes],{type:"image/jpeg"}));b.urls.push(thumb);img.src=thumb;
    }catch{}};
   });
   if(b.busy)this.querySelectorAll("button,input,select").forEach(el=>el.disabled=true);
  };
  b.draw=redraw;
  this.refreshSelection=redraw;
  const run=async fn=>{
   if(b.busy)return;b.busy=true;redraw();
   try{await fn()}catch(e){toast(e.message)}finally{b.busy=false;b.draw()}
  };
  const query=async()=>{
   await persist();
   for(const x of b.list){await enrich(x.p);await persist()}
  };
  this.onchange=e=>{
   const el=e.target;
   if(el.dataset.photoSelection){
    const selected=controller.photoSelection();
    controller.setPhotoSelection(el.dataset.photoSelection==="target"?el.value:selected.target,el.dataset.photoSelection==="category"?el.value:selected.category).catch(e=>toast(e.message));
   }else if(el.type==="file"){
    const files=[...el.files],selection=controller.photoSelection();run(async()=>{
     b.ready=false;
     for(const blob of files){
      const result=await parsePhotoGPS(blob);
      if(b.list.some(x=>x.p.original.hash===result.hash&&(x.target||"event")===selection.target)){toast("同一归属的重复原图已跳过。");continue;}
      const p=identify(result,point,common());p.primary=!b.list.length;
      b.list.push({id:uid(),blob,p,target:selection.target,category:selection.category,targetLabel:selection.label});await persist();
     }
     await query()
    });
   }else if(el.dataset.env){
    const i=+el.closest("details").dataset.index,k=el.dataset.env;
    b.index=i;correct(b.list[i].p,k,el.value===""?null:el.type==="number"?el.valueAsNumber:el.value);
    b.ready=false;this.querySelector('[name=save]')?.remove();
    persist().catch(e=>toast(e.message));
   }
  };
  this.onclick=e=>{
   const button=e.target.closest("button[name]");if(!button)return;
   const action=button.name,i=Number(button.closest("details")?.dataset.index),entry=b.list[i];
   run(async()=>{
    if(action==="save"){
     if(!b.ready)return;
     const result=await controller.saveEnvironment(scope,b.list);
     b.list=[];b.ready=false;await persist();sessions.delete(handle);
     toast("已保存 "+result.saved+" 张照片"+(result.reused?"，复用 "+result.reused+" 张已有原图，保留其已存环境记录":"")+"。"+(result.colorMessage||"原图与环境已进入本机同步队列。"));return;
    }
    b.ready=false;
    if(entry)b.index=i;
    if(action==="remove"){b.list.splice(i,1);if(entry.p.primary&&b.list.length)b.list[0].p.primary=true}
    if(action==="assign"){
     const selection=controller.photoSelection();
     Object.assign(entry,{target:selection.target,category:selection.category,targetLabel:selection.label});
    }
    if(action==="primary")b.list.forEach(x=>x.p.primary=x===entry);
    if(action==="zone")correct(entry.p,"time",entry.p.original.clock.local);
    if(action==="device"){
     const pos=await new Promise((ok,no)=>navigator.geolocation.getCurrentPosition(ok,no,{enableHighAccuracy:true,timeout:15000,maximumAge:0}));
     if(!current(entry.p)||Math.abs(pos.timestamp-Date.parse(entry.p.values.time+"+08:00"))>120000)throw Error("时间不一致，请人工核对位置");
     entry.p.deviceAt=new Date(pos.timestamp).toISOString();
     for(const [k,v] of Object.entries({lat:pos.coords.latitude,lng:pos.coords.longitude,accuracy:pos.coords.accuracy}))correct(entry.p,k,v,"设备实时定位");
    }
    if(action==="read")for(const x of b.list){
     const result=await parsePhotoGPS(x.blob);
     x.p.original=result;
     const fresh=identify(result,point,common());
     for(const [k,v]of Object.entries(fresh.values))put(x.p,k,v,fresh.sources[k].source);
    }
    if(["query","read","zone","device","fill"].includes(action))await query();
    if(action==="fill"){
     const data=common();
     for(const {p} of b.list){
      for(const [k,v,method] of [["slope",data.slopeDegrees,data.slopeMeasureMethod],["aspect",data.aspectAzimuth,data.aspectMeasureMethod]]){
       if(finite(v)&&!p.manual[k]){
        p.values[k]=v;p.sources[k]={source:method||"人工填写",status:"已自动识别"};
       }
      }
     }
     const main=b.list.find(x=>x.p.primary).p;
     for(const {p}of b.list){
      if((p.values.lat!=null||p.values.lng!=null)&&!valid(p.values))throw Error("请核对经纬度范围并成对填写");
      if(p.deviceAt&&(!p.values.time||Math.abs(Date.parse(p.deviceAt)-Date.parse(p.values.time+"+08:00"))>120000))throw Error("实时定位与拍摄时间不一致，请移除该照片重新核对");
     }
     if((b.list.length>1||valid(point)&&valid(main.values)&&Math.hypot(point.lat-main.values.lat,point.lng-main.values.lng)>.0005)&&!confirm("照片可能属于不同采样点。已逐张核对位置和时间，确认全部属于 "+scope.pointCode+" 本次访问？"))return;
     b.ready=true;
    }
    await persist();
   });
  };
  this.resume=()=>{if(b.list.some(x=>x.p.pending))run(query)};
  window.addEventListener("online",this.resume);redraw();
  if(b.list.some(x=>x.p.pending)&&navigator.onLine)this.resume();
 }
 disconnectedCallback(){window.removeEventListener("online",this.resume)}
 });
 let running=false;
 async function resume(){
  if(running||!navigator.onLine)return;running=true;
  try{
   for(const r of state.fieldRows||[]){
    if(r.kind!=="fieldPhoto"||!r.data.photoEnvironment)continue;
    try{
     const p=JSON.parse(r.data.photoEnvironment);
     if(!p.pending||!valid(p.values)||!p.values.time)continue;
     for(const model of ["era5_land","era5"]){
      const r=p.responses[model];
      if(r&&Date.now()-Date.parse(r.queriedAt)>3600000){
        (p.priorQueries??=[]).push({[model]:r});delete p.responses[model];
      }
     }
     const before=JSON.stringify(p.values);await enrich(p);
     if(before===JSON.stringify(p.values))continue;
     if(!state.rows.some(x=>x.kind===r.kind&&x.id===r.id&&x.revision===r.revision))continue;
     await attachmentBlob(r.data.files[0]);
     await save({kind:r.kind,id:r.id,base:r.revision,data:{...r.data,photoEnvironment:JSON.stringify(p)},action:"更新",note:"联网补充照片环境"});
    }catch{}
   }
  }finally{running=false}
 }
 window.addEventListener("online",()=>setTimeout(resume,1500));
 setTimeout(resume,6000);setInterval(resume,900000);
}
