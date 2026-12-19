import { KIND_LABELS,FIELD_NAMES } from "./model.mjs";
import { displayPlanRecord, isPreviousPlan } from "./plan.mjs";
import { btn,csv,esc,options,today } from "./ui.mjs";

export function allDataAttachments(records) {
  const files=new Map();
  for(const row of records)for(const file of row.data.files||[]){
    const hash=String(row.data.sha256||((row.kind==="gpsImportBatch"||row.kind==="weatherStation"||row.kind==="measurementBatch")&&row.data.sourceFileName===file.name?row.data.sourceFileHash:"")||"").toLowerCase();
    let entry=files.get(file.id);
    if(entry&&(entry.size!==file.size||entry.type!==file.type||entry.sha256&&hash&&entry.sha256!==hash))throw new Error("原附件元数据不一致，请核对后导出："+file.name);
    if(!entry){entry={...file,sha256:hash||"",records:[]};files.set(file.id,entry);}
    if(hash)entry.sha256=hash;entry.records.push({kind:row.kind,id:row.id,code:row.data.code||"",eventId:row.data.eventId||"",pointId:row.data.pointId||""});
  }
  return [...files.values()];
}
export function allDataAttachmentBatches(files) {
  const batches=[];let current=[],size=0;
  for(const file of files){
    if(!Number.isSafeInteger(file.size)||file.size<1||file.size>24*1024*1024)throw new Error("附件大小无效或超过单批24 MiB，请先核对："+file.name);
    if(current.length&&(current.length===8||size+file.size>24*1024*1024)){batches.push(current);current=[];size=0;}
    current.push(file);size+=file.size;
  }
  if(current.length)batches.push(current);return batches;
}
export function createAllDataSnapshot({records=[],queue=[],events=[]},{labels=[],references=[],quickDraft=null,alternateQuickDrafts=[],trackDraft=null,lastSync=null,online=false,account="",weatherCache={}}={}) {
  return {format:"wuyishan-all-data-v1",exportedAt:new Date().toISOString(),account,scope:{source:"当前账号本机完整台账",online,lastSync,pendingOperations:queue.length,includesAttachmentBytes:false,attachmentExport:"原始附件按清单分批ZIP导出",cloudHistory:"云端完整修改前后快照可另导出历史备份"},records:structuredClone(records),queue:structuredClone(queue),events:structuredClone(events),labels:structuredClone(labels),references:structuredClone(references),quickSamplingDraft:structuredClone(quickDraft),alternateQuickDrafts:structuredClone(alternateQuickDrafts),trackDraft:structuredClone(trackDraft),weatherCache:structuredClone(weatherCache),attachments:allDataAttachments(records)};
}
const cell=value=>value==null?"":typeof value==="object"?JSON.stringify(value):value;
const bounded=value=>typeof value==="string"&&value.length>32000?"内容较长，完整内容见完整JSON分块工作表":value;
export async function createAllDataWorkbook(data) {
  const XLSX=await import("./vendor/xlsx.mjs"),book=XLSX.utils.book_new();
  const sheet=(name,rows)=>{const table=XLSX.utils.aoa_to_sheet(rows.map(row=>row.map(value=>bounded(cell(value)))));table["!freeze"]={xSplit:0,ySplit:1};XLSX.utils.book_append_sheet(book,table,name);};
  sheet("导出说明",[["项目","内容"],["格式",data.format],["时间",data.exportedAt],["范围",data.scope],["附件",data.attachments.length],["双宏目标","至少360份样品同时纳入宏基因组＋宏转录组计划；实际完成状态分别记录"]]);
  const kinds=[...new Set(data.records.map(row=>row.kind))].sort(),points=new Map(data.records.filter(row=>row.kind==="point").map(row=>[row.id,displayPlanRecord(row)])),events=new Map(data.records.filter(row=>row.kind==="samplingEvent").map(row=>[row.id,row]));
  const gpsRecords=new Map(data.records.filter(row=>row.kind==="gpsWaypoint").map(row=>[row.id,row]));
  const sampleContextHeaders=["位点编号","位点记录ID","位点方案标识","位点方案类别","本次公共生境","审核人姓名","位点坡度（°）","位点坡向","坡向方位角（°）","坡度测量来源","坡向测量来源","坡向北向基准","关联定位名称","定位纬度","定位经度","定位已核对时刻","定位来源"];
  const sampleContext=row=>{const event=events.get(row.data.eventId)?.data||{},gps=gpsRecords.get(row.data.gpsWaypointId||event.gpsWaypointId)?.data||{};const point=points.get(row.data.pointId);return [point?.data.code||"",row.data.pointId||"",point?.data.plannedId||"",isPreviousPlan(point)?"历史采样记录":point?.data.plannedId?"当前方案":"现场新增点",event.habitat||"",event.reviewerName||"",event.slopeDegrees??"",event.slopeAspect||"",event.aspectAzimuth??"",event.slopeMeasureMethod||"",event.aspectMeasureMethod||"",event.aspectNorthReference||"",gps.waypointName||"",gps.lat??"",gps.lng??"",gps.fixTime||"",gps.positionSource||""];};
  for(const [index,kind] of kinds.entries()){
    const rows=data.records.filter(row=>row.kind===kind).map(displayPlanRecord),fields=[...new Set(rows.flatMap(row=>Object.keys(row.data)))],joined=kind==="sample"?sampleContextHeaders:[];
    sheet(String(index+1)+"-"+(KIND_LABELS[kind]||kind).replace(/[\\/?*\[\]:]/g," ").slice(0,25),[["记录ID","版本","创建时间","修改时间",...joined,...fields.map(field=>FIELD_NAMES[field]||field)],...rows.map(row=>[row.id,row.revision,row.createdAt,row.updatedAt,...(kind==="sample"?sampleContext(row):[]),...fields.map(field=>row.data[field])])]);
  }
  for(const [name,values] of [["变更日志",data.events],["待同步队列",data.queue],["原始附件清单",data.attachments],["实体标签",data.labels]]){
    const fields=[...new Set(values.flatMap(row=>Object.keys(row)))];sheet(name,[fields,...values.map(row=>fields.map(field=>row[field]))]);
  }
  // Excel cells are limited in length. Chunk the complete JSON as well so
  // tracks, original rows, drafts and nested metadata remain recoverable.
  const full=JSON.stringify(data),chunks=[];for(let offset=0;offset<full.length;){let end=Math.min(offset+30000,full.length);if(end<full.length&&/[\uD800-\uDBFF]/.test(full[end-1])&&/[\uDC00-\uDFFF]/.test(full[end]))end--;chunks.push([chunks.length+1,full.slice(offset,end)]);offset=end;}
  sheet("完整JSON分块",[["按序拼接分块编号","完整JSON文本"],...chunks]);
  return new Blob([XLSX.writeXLSX(book,{bookType:"xlsx",type:"array",compression:true})],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
}
export async function createAllDataAttachmentArchive(files,readAttachment) {
  if(!files.length||allDataAttachmentBatches(files).length!==1)throw new Error("请选择一个附件批次，每批最多8个文件、24 MiB。");
  const {CFB}=await import("./vendor/xlsx.mjs"),archive=CFB.utils.cfb_new(),manifest=[["包内文件名","原始文件名","文件ID","字节数","SHA256","关联记录"]];
  for(const file of files){
    if(!/^[a-f0-9-]{36}$/i.test(file.id))throw new Error("原始附件标识无效。");
    const blob=await readAttachment(file);if(!(blob instanceof Blob)||blob.size!==file.size)throw new Error(file.name+"未完整取得，本批ZIP未生成；请联网取得原件后重试。");
    const bytes=new Uint8Array(await blob.arrayBuffer()),hash=[...new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))].map(value=>value.toString(16).padStart(2,"0")).join("");
    if(file.sha256&&hash!==file.sha256.toLowerCase())throw new Error(file.name+"原件校验失败，本批ZIP未生成。");
    const extension=file.name.split(".").at(-1).toLowerCase(),name=file.id+"."+(/^[a-z0-9]{1,8}$/.test(extension)?extension:"bin");
    CFB.utils.cfb_add(archive,name,bytes);manifest.push([name,file.name,file.id,file.size,hash,JSON.stringify(file.records)]);
  }
  CFB.utils.cfb_add(archive,"manifest.csv",new TextEncoder().encode(csv(manifest)));
  return new Blob([CFB.write(archive,{fileType:"zip",type:"array",compression:false})],{type:"application/zip"});
}

export function createDataExportController({getState,snapshot,readMeta,readAttachment,download,modal,toast,syncNow,refresh}) {
  let busy=false,exportData;
  async function capture(){const state=getState(),[ledger,lastSync,session,quickDraft,trackDraft,alternateQuickDrafts]=await Promise.all([snapshot(),readMeta("lastSync"),readMeta("sessionInfo"),readMeta("quickSamplingDraft"),readMeta("trackDraft"),readMeta("alternateQuickDrafts")]);const weatherKeys=await readMeta("weatherKeys")||[],weatherCache={};for(const key of weatherKeys)weatherCache[key]=await readMeta("weather:"+key);return createAllDataSnapshot(ledger,{weatherCache,labels:state.labels,references:state.referenceEntries,quickDraft:quickDraft||state.quick,alternateQuickDrafts,trackDraft,lastSync,online:globalThis.navigator?.onLine===true,account:session?.account||""});}
  async function open(){
    const data=await capture(),batches=allDataAttachmentBatches(data.attachments),samples=data.records.filter(row=>row.kind==="sample"),dual=samples.filter(row=>!["作废","不适用"].includes(row.data.sampleLifeStatus)&&row.data.dualOmicsPlan==="双宏").length;exportData=data;
    modal("所有数据导出",'<div class="modal-body"><p>当前账号本机台账：'+data.records.length+' 条记录，'+samples.length+' 份样品；其中 '+dual+' 份纳入双宏分析计划（目标至少360份）。待同步 '+data.queue.length+' 次，原始附件 '+data.attachments.length+' 个。</p><p>Excel／JSON包含所有记录、公共生境、采样组、样品、双宏选样依据、GPS、理化读数、审核、变更日志、待同步队列和草稿。原始附件按下方清单分批导出。</p><div class="actions">'+btn("全部本机数据 Excel","data-export-xlsx",{style:"primary"})+btn("全部本机数据 JSON","data-export-json")+btn("先同步最新数据","data-export-sync")+btn("云端完整历史 JSON","ledger-backup")+'</div><p class="fine muted">离线可导出本机已有的全部数据；若需汇总其他设备刚上传的内容，请先联网同步。云端历史备份包含修改前后快照，原始文件通过附件ZIP导出。</p><h3>原始附件导出</h3>'+(batches.length?'<label class="field"><span>附件批次</span><select id="all-data-attachment-batch">'+options(batches.map((batch,index)=>[String(index),"第 "+(index+1)+" 批 · "+batch.length+" 个文件 · "+(batch.reduce((sum,file)=>sum+file.size,0)/1024/1024).toFixed(1)+" MiB"]),"0")+'</select></label><div class="actions">'+btn("导出所选原始附件ZIP","data-export-attachments")+btn("导出全部附件清单","data-export-manifest")+'</div><p class="fine muted">每批最多8个文件／24 MiB，清单保留原文件名、关联记录和SHA256。缺少原件或校验失败会提示，本批不会生成不完整的ZIP。</p>':'<p>本机台账未登记附件。</p>')+'<p id="all-data-export-message" role="status"></p></div><div class="modal-foot">'+btn("关闭","close")+'</div>',{type:"all-data-export"});
  }
  return {open,async handle(action){
    if(!action.startsWith("data-export-")&&action!=="all-data-export")return false;if(busy){toast("正在导出，请稍候。");return true;}busy=true;
    try{
      if(action==="all-data-export")await open();
      else if(action==="data-export-sync"){await syncNow();await refresh();await open();}
      else{const data=exportData||await capture(),session=await readMeta("sessionInfo"),name="武夷山-全部数据-"+today();if(data.account&&session?.account&&data.account!==session.account)throw new Error("账号已切换，请重新打开导出窗口。");
        if(action==="data-export-json")download(name+".json",new Blob([JSON.stringify(data,null,2)],{type:"application/json;charset=utf-8"}));
        else if(action==="data-export-xlsx")download(name+".xlsx",await createAllDataWorkbook(data));
        else if(action==="data-export-manifest")download(name+"-附件清单.json",new Blob([JSON.stringify(data.attachments,null,2)],{type:"application/json;charset=utf-8"}));
        else if(action==="data-export-attachments"){const index=Number(document.querySelector("#all-data-attachment-batch")?.value||0),batch=allDataAttachmentBatches(data.attachments)[index];if(!batch)throw new Error("附件批次已变化，请重新打开导出窗口。");download(name+"-原始附件-第"+(index+1)+"批.zip",await createAllDataAttachmentArchive(batch,readAttachment));}
        else return false;
        toast("所选数据已生成并开始下载。");
      }
    }catch(error){const node=document.querySelector("#all-data-export-message");if(node)node.textContent=error.message;toast(error.message);}finally{busy=false;}
    return true;
  }};
}
