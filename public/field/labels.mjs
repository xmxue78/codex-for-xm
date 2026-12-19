import { qrcodegen } from "./vendor/qrcodegen.mjs";
import jsQR from "./vendor/jsqr.mjs";
import { UUID } from "./model.mjs";
import { btn, csv, download, downloadBlob, esc, options } from "./ui.mjs";
import { fieldAPI, readMeta, writeMeta } from "./storage.mjs";
import { labelExportRows } from "./labels-export.mjs";

export const serialLabel=serial=>Number.isSafeInteger(serial)?String(serial).padStart(4,"0"):"待联网分配";
export function labelURL(id,origin) {
  if (!UUID.test(id)) throw new Error("标签标识无效。");
  return new URL("/#labels/"+id,origin).href;
}
export function parseLabel(value,origin) {
  try {const url=new URL(value);const id=url.hash.slice(8);return url.origin===new URL(origin).origin && url.hash.startsWith("#labels/") && UUID.test(id)?id:null;}
  catch {return null;}
}
export function qrMatrix(payload) {return qrcodegen.QrCode.encodeText(payload,qrcodegen.QrCode.Ecc.MEDIUM);}
export function labelSVG(id,origin) {
  const qr=qrMatrix(labelURL(id,origin)),border=4,size=qr.size+border*2,paths=[];
  for (let y=0;y<qr.size;y++) for (let x=0;x<qr.size;x++) if (qr.getModule(x,y)) paths.push("M"+(x+border)+","+(y+border)+"h1v1h-1z");
  return '<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="样品永久标签二维码" viewBox="0 0 '+size+' '+size+'" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="'+paths.join(" ")+'" fill="black"/></svg>';
}
function labelCard(label,ctx) {
  const sample=ctx.rows.find(row=>row.kind==="sample" && row.data.labelId===label.id);
  return '<article class="sample-label" aria-label="样品标签 '+serialLabel(label.serial)+'"><strong>'+serialLabel(label.serial)+'</strong>'+labelSVG(label.id,location.origin)+
    '<div class="label-controls">'+btn(sample?"查看样品":"绑定样品","label-bind",{style:"small",attrs:{"data-id":label.id}})+btn("SVG","label-svg",{style:"small",attrs:{"data-id":label.id}})+'</div></article>';
}
export async function createLabelExcel(labels,rows,origin) {
  const XLSX=await import("./vendor/xlsx.mjs"),data=labelExportRows(labels,rows,origin),sheet=XLSX.utils.aoa_to_sheet(data);
  sheet["!cols"]=data[0].map((title,index)=>({wch:index===0?12:index===1?38:index===2?85:/备注|说明|依据/.test(title)?40:18}));
  sheet["!autofilter"]={ref:XLSX.utils.encode_range({s:{r:0,c:0},e:{r:data.length-1,c:data[0].length-1}})};
  for(let r=1;r<data.length;r++){const cell=sheet[XLSX.utils.encode_cell({r,c:0})];cell.t="s";cell.z="@";}
  const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,sheet,"二维码与样品信息");
  return XLSX.writeXLSX(book,{bookType:"xlsx",type:"array",compression:true});
}
export function renderLabelsPage(ctx) {
  const all=(ctx.labels||[]).filter(label=>label.serial<=3800&&label.status!=="已删除"),needle=String(ctx.filters.q||"").trim().toLowerCase();
  const labels=all.filter(label=>!needle || [serialLabel(label.serial),label.team,label.id,ctx.rows.find(row=>row.kind==="sample"&&row.data.labelId===label.id)?.data.code].some(value=>String(value||"").toLowerCase().includes(needle)));
  const page=Math.min(Math.max(0,ctx.page||0),Math.max(0,Math.ceil(labels.length/100)-1));
  const completeRange=new Set(all.filter(label=>label.serial>=1&&label.serial<=3800).map(label=>label.serial)).size===3800;
  return '<div class="page-head"><div><h1>样品流水编号与二维码</h1><p>一张标签对应一个永久标识。标签仅显示编号和二维码，其他信息在Excel中逐行关联。</p></div><div class="actions">'+btn("应用3800编号规则","label-ensure",{style:"primary"})+btn("按队伍分配编号","label-teams")+btn("备份标签记录","label-backup")+btn("刷新标签","label-refresh")+btn("扫描二维码","label-scan")+btn("下载Excel信息表","label-excel")+btn("CSV","label-export")+'</div></div>'+
    (completeRange?'<p class="callout">0001–3800 共3800张正式编号标签已就绪。3801–4000不再用于采样。扫码可查看或绑定样品；未采集信息留空，不自动生成实采记录。</p>':"")+
    '<p class="callout">编号数 '+all.length+'，已绑定 '+all.filter(label=>ctx.rows.some(row=>row.kind==="sample"&&row.data.labelId===label.id)).length+'。预编号、补打和最大流水号不计为已采集样品；正式验收规则待确认。</p>'+
    '<section class="card card-pad"><label class="searchbox"><input type="search" data-filter="q" aria-label="查找流水号、业务编号或调查小组" value="'+esc(ctx.filters.q)+'" placeholder="流水号、业务编号或调查小组"></label><div class="actions pad-top"><label>参考规格 <select id="label-size">'+options([['50,30','50×30 mm'],['30,20','30×20 mm'],['40,30','40×30 mm'],['50,40','50×40 mm'],['60,40','60×40 mm']],'50,30')+'</select></label>'+btn("打印当前页（可另存PDF）","label-print")+'</div><p class="fine muted">每页最多100张；请用实际打印机校准缩放并试扫，当前尚未进行真机验收。离线时可打印与绑定已缓存的标签。二维码只含本站和随机永久标识，不含坐标或密钥。</p></section>'+
    '<div class="print-labels">'+labels.slice(page*100,(page+1)*100).map(label=>labelCard(label,ctx)).join("")+'</div>'+
    '<div class="table-foot"><span>共 '+labels.length+' 张 · 第 '+(page+1)+' 页</span><div class="actions"><label>编号页 <select data-change="label-page">'+options(Array.from({length:Math.ceil(labels.length/100)},(_,index)=>[String(index),serialLabel(labels[index*100].serial)+"–"+serialLabel(labels[Math.min(labels.length-1,(index+1)*100-1)].serial)]),String(page))+'</select></label>'+(page?btn("上一页","page",{attrs:{"data-page":page-1}}):"")+(labels.length>(page+1)*100?btn("下一页","page",{attrs:{"data-page":page+1}}):"")+'</div></div>';
}

export function createLabelController({getState,modal,onChange,onSample,toast}) {
  let stream,frame,reserving=false;
  function stop() {if(frame)cancelAnimationFrame(frame);frame=null;stream?.getTracks().forEach(track=>track.stop());stream=null;}
  document.querySelector("#dialog").addEventListener("close",stop);
  async function load(remote=true) {
    const state=getState();state.labels=await readMeta("labels")||state.labels||[];
    if (remote) {
      const labels=[];let after=0;
      do {const page=await fieldAPI("/labels?after="+after+"&limit=500");labels.push(...page.labels);after=page.next;} while(after!==null);
      state.labels=labels;await writeMeta("labels",labels);
      if(state.labelLookup&&!labels.some(label=>label.id===state.labelLookup)){try{await fieldAPI("/labels/lookup?id="+encodeURIComponent(state.labelLookup));}catch(error){toast(error.message);}state.labelLookup="";}
    }
    onChange();
  }
  function bind(id) {
    const state=getState(),label=state.labels?.find(item=>item.id===id);
    if (!label) {toast("该标签尚未缓存在此设备，请联网刷新标签。");return;}
    const sample=state.rows.find(row=>row.kind==="sample"&&row.data.labelId===id);
    if(label.serial>3800||["已删除","作废","停用"].includes(label.status)){toast("该编号已删除或超出0001–3800正式范围，不能绑定新样品。");return;}
    onSample(sample?.id,{labelId:id,serial:label.serial,code:sample?.data.code||serialLabel(label.serial),samplingTeam:label.team==="项目预编号"?"":label.team,labelConfirmation:"待核对"});
  }
  function scanResult(value) {const id=parseLabel(value,location.origin);if (!id) throw new Error("这不是本站的有效样品标签。");stop();bind(id);}
  async function camera() {
    stop();modal("离线扫码绑定",'<div class="modal-body"><video id="label-camera" autoplay muted playsinline></video><p id="scan-message">正在准备相机；照片留在本设备处理。</p><label class="field"><span>或选择二维码图片</span><input id="label-qr-image" type="file" accept="image/*" capture="environment"></label><label class="field"><span>也可粘贴标签链接</span><input id="label-link" type="url"></label>'+btn("读取链接","label-read-link")+'</div>',{type:"label-camera"});
    try {
      stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:"environment"},audio:false});
      const video=document.querySelector("#label-camera");if(!video){stop();return;}video.srcObject=stream;await video.play();
      const canvas=document.createElement("canvas"),context=canvas.getContext("2d",{willReadFrequently:true});
      const scan=()=>{
        if (!document.querySelector("#label-camera") || !stream) {stop();return;}
        if (video.readyState>=2) {
          const scale=Math.min(1,900/video.videoWidth);canvas.width=Math.round(video.videoWidth*scale);canvas.height=Math.round(video.videoHeight*scale);
          context.drawImage(video,0,0,canvas.width,canvas.height);const data=context.getImageData(0,0,canvas.width,canvas.height);
          const result=jsQR(data.data,data.width,data.height,{inversionAttempts:"dontInvert"});
          if(result) {try {scanResult(result.data);return;} catch(error){document.querySelector("#scan-message").textContent=error.message;}}
        }
        frame=requestAnimationFrame(scan);
      };frame=requestAnimationFrame(scan);
    } catch(error) {const note=document.querySelector("#scan-message");if(note)note.textContent="相机未可用，可选择二维码图片或粘贴链接。";}
  }
  const actions={
    "label-refresh":()=>load(true),"label-bind":({id})=>bind(id),"label-scan":camera,
    "label-read-link":()=>scanResult(document.querySelector("#label-link").value),
    "label-svg":({id})=>{const label=getState().labels.find(item=>item.id===id);if(label)download("武夷山-"+serialLabel(label.serial)+".svg",labelSVG(id,location.origin),"image/svg+xml");},
    "label-export":()=>download("武夷山-二维码信息表.csv",csv(labelExportRows(getState().labels.filter(label=>label.serial<=3800&&label.status!=="已删除"),getState().rows,location.origin)),"text/csv;charset=utf-8"),
    "label-excel":async()=>{const state=getState();if(!state.labels?.length)throw new Error("请先联网生成或读取标签。");const labels=state.labels.filter(label=>label.serial<=3800&&label.status!=="已删除"),bytes=await createLabelExcel(labels,state.rows,location.origin);downloadBlob("武夷山-二维码与样品信息-"+serialLabel(labels[0].serial)+"-"+serialLabel(labels.at(-1).serial)+".xlsx",new Blob([bytes],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));},
    "label-ensure":()=>modal("正式编号0001–3800",'<form id="ensure-labels"><div class="modal-body"><p>保留0001–3800的永久标识。3801–4000从可用标签与默认导出移除，保留删除记录，不再绑定或重新分配。</p><label class="field"><span>标签批次</span><input name="team" value="项目预编号" required maxlength="160"></label><label class="field"><span>操作依据</span><textarea name="reason" required maxlength="2000">按更新采样方案，正式实体编号限定0001–3800，删除3801–4000。</textarea></label><label class="inline"><input name="confirm" type="checkbox" required>已备份标签记录，确认应用正式范围</label><p id="label-error" role="alert"></p></div><div class="modal-foot">'+btn("取消","close")+'<button class="button primary" type="submit">应用3800范围并移除旧号</button></div></form>',{type:"label-range"}),
    "label-backup":async()=>{const backup=await fieldAPI("/labels/backup");download("武夷山-标签修改前备份.json",JSON.stringify(backup,null,2),"application/json;charset=utf-8");},
    "label-teams":()=>modal("按实际队伍分配编号区间",'<form id="label-teams"><div class="modal-body"><p>同一编号不能分给不同队伍。这里只管理本账号下的队伍范围，不扩大其他账号的数据访问权限。</p><label class="field"><span>实际采样队伍</span><input name="team" required maxlength="160"></label><label class="field"><span>起始四位编号</span><input name="from" value="0001" inputmode="numeric" pattern="[0-9]{4}" required></label><label class="field"><span>结束四位编号</span><input name="to" value="0100" inputmode="numeric" pattern="[0-9]{4}" required></label><label class="field"><span>分配依据</span><textarea name="reason" required maxlength="2000"></textarea></label><p id="label-error" role="alert"></p></div><div class="modal-foot">'+btn("取消","close")+'<button class="button primary" type="submit">保存实际队伍区间</button></div></form>',{type:"label-teams"}),
    "label-reserve":()=>modal("预分配全局流水标签",'<form id="reserve-labels"><div class="modal-body"><p>每批最多500张，可连续预分配超过3600张。此操作分配真实永久编号，不增加采集数量。</p><label class="field"><span>调查小组</span><input name="team" required maxlength="160"></label><label class="field"><span>标签数量</span><input name="count" type="number" min="1" max="500" value="100" required></label><p id="label-error" role="alert"></p></div><div class="modal-foot">'+btn("取消","close")+'<button class="button primary" type="submit">联网分配并缓存</button></div></form>',{type:"label-reservation"}),
    "label-print":()=>{const [width,height]=document.querySelector("#label-size").value.split(",").map(Number);document.documentElement.style.setProperty("--label-width",width+"mm");document.documentElement.style.setProperty("--label-height",height+"mm");document.body.classList.add("printing-labels");window.print();document.body.classList.remove("printing-labels");}
  };
  document.addEventListener("submit",async event=>{
    if(!["reserve-labels","ensure-labels","label-teams"].includes(event.target.id))return;event.preventDefault();if(reserving)return;reserving=true;
    const form=event.target,button=form.querySelector('button[type="submit"]');button.disabled=true;
    try {
      const range=form.id==="ensure-labels",teamForm=form.id==="label-teams",key=range?"labelFormalReservation":teamForm?"labelTeamReservation":"labelReservation";
      let pending=await readMeta(key);const data=new FormData(form),count=range?3800:Number(data.get("count")),team=String(data.get("team")).trim();
      if(!pending||pending.team!==team||(range?pending.target:pending.count)!==count){pending={operation:crypto.randomUUID(),...(range?{target:count}:{count}),team};await writeMeta(key,pending);}
      if(range)pending={...pending,confirm:data.get("confirm")==="on",reason:String(data.get("reason")||"").trim()};
      if(teamForm)pending={operation:crypto.randomUUID(),team,from:Number(data.get("from")),to:Number(data.get("to")),reason:String(data.get("reason")||"").trim()};
      await fieldAPI(range?"/labels/formal-range":teamForm?"/labels/teams":"/labels/reserve",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(pending)});
      await load(true);await writeMeta(key,null);document.querySelector("#dialog").close();toast(range?"正式编号已更新为0001–3800，旧号已移除。":teamForm?"队伍编号区间已保存。":"永久标签已缓存，可以打印并带入野外。");
    } catch(error) {form.querySelector("#label-error").textContent=error.message;}
    finally {reserving=false;if(button.isConnected)button.disabled=false;}
  });
  document.addEventListener("change",async event=>{
    if(event.target.dataset.change==="label-page"){getState().page=Number(event.target.value)||0;onChange();return;}
    if(event.target.id!=="label-qr-image"||!event.target.files[0])return;
    try {const bitmap=await createImageBitmap(event.target.files[0]),canvas=document.createElement("canvas"),scale=Math.min(1,1800/bitmap.width);canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);const context=canvas.getContext("2d");context.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();const image=context.getImageData(0,0,canvas.width,canvas.height),decoded=jsQR(image.data,image.width,image.height);if(!decoded)throw new Error("未读取到二维码，请用清晰原图重试。");scanResult(decoded.data);}catch(error){toast(error.message);}
  });
  return {load,bind,handle:(action,data)=>{if(!actions[action])return false;Promise.resolve(actions[action](data)).catch(error=>toast(error.message));return true;},stop};
}
