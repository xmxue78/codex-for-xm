import { UUID, OPTIONS, known } from "./model.mjs";
import { currentPlanPoints } from "./plan.mjs";
import { badge, btn, csv, download, empty, esc, localDateTime, options, table, valuesList } from "./ui.mjs";
import { fileDraft } from "./storage.mjs";
import { MONITORING_OPTIONS, MONITORING_STATUSES, validateMonitoringRecord } from "./monitoring-schema.mjs";

export const MONITORING_SITE_COUNT=52;
export const MONITORING_VISITS_PER_SITE=4;
export const MONITORING_TASK_COUNT=208;
const monitoringNormalize=value=>String(value??"").normalize("NFKC").trim().toLowerCase();
const monitoringDone=status=>["已提交","待审核","已审核","已监测未检出"].includes(status);
const monitoringLabel=value=>esc(known(value)?value:"待补充");

function monitoringPoints(rows) {
  const points=currentPlanPoints(rows).filter(row=>known(row.data.fungalCode)),groups=new Map(),warnings=[];
  for (const point of points) {const code=String(point.data.fungalCode).trim();groups.set(code,[...(groups.get(code)||[]),point]);}
  const unique=[];
  for (const [code,matches] of groups) {
    if (matches.length!==1 || !UUID.test(matches[0].id)) warnings.push("原监测编号 "+code+" 的位点对应关系需核对，未自动生成新任务。");
    else unique.push(matches[0]);
  }
  return {points:unique.sort((a,b)=>a.data.fungalCode.localeCompare(b.data.fungalCode,"zh-CN",{numeric:true})),warnings};
}

export async function monitoringVisitId(pointId,visitNumber) {
  const bytes=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode("wuyi-monitoring-v1:"+pointId+":"+visitNumber))).slice(0,16);
  bytes[6]=(bytes[6]&15)|128;bytes[8]=(bytes[8]&63)|128;
  const hex=[...bytes].map(value=>value.toString(16).padStart(2,"0")).join("");
  return hex.slice(0,8)+"-"+hex.slice(8,12)+"-"+hex.slice(12,16)+"-"+hex.slice(16,20)+"-"+hex.slice(20);
}

export async function prepareMonitoringVisits(rows) {
  const {points,warnings}=monitoringPoints(rows),records=[],existing=rows.filter(row=>row.kind==="monitoringVisit");
  for (const point of points) for (let visitNumber=1;visitNumber<=4;visitNumber++) {
    const fungalCode=point.data.fungalCode,code=fungalCode+"-M"+String(visitNumber).padStart(2,"0"),id=await monitoringVisitId(point.id,visitNumber);
    const matches=existing.filter(row=>row.id===id || row.data.code===code || row.data.pointId===point.id && row.data.visitNumber===visitNumber);
    if (!matches.length) records.push({id,kind:"monitoringVisit",selected:true,warnings:[],source:"原真菌监测位点 "+fungalCode,data:{code,pointId:point.id,fungalCode,visitNumber,monitoringStatus:"未监测",monitoringBoundaryStatus:"现场待确定",files:[]}});
    else if (matches.length!==1 || matches[0].data.pointId!==point.id || matches[0].data.fungalCode!==fungalCode || matches[0].data.visitNumber!==visitNumber || matches[0].data.code!==code) warnings.push("监测任务 "+code+" 存在编号或关联冲突，已保留原记录。");
  }
  return {records,warnings};
}

function monitoringSpeciesKey(observation,aliases) {
  const d=observation.data;
  if (d.idStatus!=="已确认") return "";
  const latin=monitoringNormalize(d.latin),name=monitoringNormalize(d.species);
  if (latin && !/\b(?:sp|spp|cf|aff)\.?\b/.test(latin)) {const match=latin.match(/^([a-z][a-z-]+)\s+([a-z][a-z-]+)(?:\s|$)/);if(match) return "latin:"+match[1]+" "+match[2];}
  if (name && !/未定|待鉴定|未知|未鉴定|[属科]$|unknown|unidentified/.test(name) && /[\u3400-\u9fff]/.test(name)) {
    const candidates=aliases?.get(name);
    return candidates?.size===1?[...candidates][0]:candidates?.size>1?"":"name:"+name;
  }
  return "";
}

function monitoringNameAliases(rows) {
  const names=new Map();
  for (const row of rows.filter(row=>row.kind==="monitorObservation" && row.data.idStatus==="已确认")) {
    const key=monitoringSpeciesKey(row),name=monitoringNormalize(row.data.species);
    if (key.startsWith("latin:") && name && /[\u3400-\u9fff]/.test(name)) {if(!names.has(name))names.set(name,new Set());names.get(name).add(key);}
  }
  return names;
}

export function monitoringVisitSummary(visit,rows) {
  const observations=visit?rows.filter(row=>row.kind==="monitorObservation" && row.data.visitId===visit.id):[];
  const status=visit?.data.monitoringStatus||"未监测",metadataReady=known(visit?.data.date)&&known(visit?.data.people),noDetection=status==="已监测未检出" && !observations.length && metadataReady && known(visit?.data.notes);
  const countable=row=>["准确计数","估算计数"].includes(row.data.countMethod) && Number.isInteger(row.data.bodyCount) && row.data.bodyCount>0;
  const aliases=monitoringNameAliases(rows),confirmed=observations.map(row=>monitoringSpeciesKey(row,aliases)).filter(Boolean),knownBodies=observations.filter(countable).reduce((n,row)=>n+row.data.bodyCount,0);
  return {status,surveyed:monitoringDone(status)&&metadataReady,observations,observationCount:observations.length,
    speciesCount:status==="未监测"?null:noDetection?0:observations.length?new Set(confirmed).size:null,
    bodyCount:status==="未监测"?null:noDetection?0:observations.length && observations.every(countable)?knownBodies:null,
    knownBodyCount:knownBodies,estimated:observations.some(row=>row.data.countMethod==="估算计数"),unidentified:observations.length-confirmed.length,
    photoCount:visit?rows.filter(row=>row.kind==="monitorPhoto" && row.data.visitId===visit.id).length:0,
    inconsistent:["未监测","已监测未检出"].includes(status) && observations.length>0 || monitoringDone(status) && !metadataReady || status==="已监测未检出" && !known(visit?.data.notes)};
}

export function monitoringMatrix(rows) {
  const {points,warnings}=monitoringPoints(rows),visits=rows.filter(row=>row.kind==="monitoringVisit"),matrix=points.map(point=>({point,slots:Array.from({length:4},(_,index)=>{
    const matches=visits.filter(row=>row.data.pointId===point.id && row.data.visitNumber===index+1),visit=matches.length===1?matches[0]:null;
    if (matches.length>1) warnings.push(point.data.fungalCode+" 第 "+(index+1)+" 次存在重复监测任务，需核对。");
    return {visit,visitNumber:index+1,duplicate:matches.length>1,...monitoringVisitSummary(visit,rows)};
  })}));
  const slots=matrix.flatMap(item=>item.slots),statusCounts=Object.fromEntries(MONITORING_STATUSES.map(status=>[status,slots.filter(slot=>slot.status===status && !slot.duplicate).length]));
  return {matrix,warnings,summary:{sites:points.length,plannedTasks:slots.filter(slot=>slot.visit).length,targetSites:52,targetTasks:208,statusCounts,observations:rows.filter(row=>row.kind==="monitorObservation").length,photos:rows.filter(row=>row.kind==="monitorPhoto").length,submitted:slots.filter(slot=>slot.surveyed && !slot.inconsistent && !slot.duplicate).length}};
}

export function monitoringComparison(pointId,rows) {
  const visits=Array.from({length:4},(_,index)=>{
    const matches=rows.filter(row=>row.kind==="monitoringVisit" && row.data.pointId===pointId && row.data.visitNumber===index+1);
    return matches.length===1?matches[0]:null;
  }),taxa=new Map(),aliases=monitoringNameAliases(rows);
  for (const visit of visits) for (const observation of monitoringVisitSummary(visit,rows).observations) {
    const key=monitoringSpeciesKey(observation,aliases);
    if (key && !taxa.has(key)) taxa.set(key,{key,label:observation.data.species||observation.data.latin,latin:observation.data.latin||""});
  }
  const items=[...taxa.values()].map(taxon=>({...taxon,cells:visits.map(visit=>{
    const summary=monitoringVisitSummary(visit,rows),observed=summary.observations.filter(row=>monitoringSpeciesKey(row,aliases)===taxon.key);
    let count=null,state="未完成监测";
    if (summary.surveyed && !summary.inconsistent) {
      if (observed.length) {const allKnown=observed.every(row=>row.data.countMethod!=="无法计数" && Number.isInteger(row.data.bodyCount) && row.data.bodyCount>0);count=allKnown?observed.reduce((n,row)=>n+row.data.bodyCount,0):null;state=allKnown?"已记录":"已记录，数量待核实";}
      else if (summary.status==="已监测未检出" || summary.observations.length && !summary.unidentified) {count=0;state="本次未检出";}
      else state=summary.unidentified?"尚有未定记录":"观察资料待补充";
    }
    return {count,state,estimated:observed.some(row=>row.data.countMethod==="估算计数"),substrates:[...new Set(observed.map(row=>row.data.substrate).filter(known))],growthStages:[...new Set(observed.map(row=>row.data.growthStage).filter(known))]};
  })}));
  const intervals=visits.map((visit,index)=>index && known(visit?.data.date) && known(visits[index-1]?.data.date)?Math.round((Date.parse(visit.data.date)-Date.parse(visits[index-1].data.date))/86400000):null);
  return {visits,items,intervals};
}

export function monitoringExportTable(rows) {
  const visits=new Map(rows.filter(row=>row.kind==="monitoringVisit").map(row=>[row.id,row]));
  return [["位点原编号","监测编号","监测状态","调查日期","观察编号","中文名","学名","临时形态种","子实体编号","子实体数量","计数方式","纬度","经度","海拔m","基质","生长状态","鉴定状态","调查人员","照片记录数"],...rows.filter(row=>row.kind==="monitorObservation").map(row=>{
    const d=row.data,v=visits.get(d.visitId)?.data||{};
    return [v.fungalCode,v.code,v.monitoringStatus,v.date,d.code,d.species,d.latin,d.morphotype,d.bodyId,Number.isFinite(d.bodyCount)?d.bodyCount:"待核实",d.countMethod,d.lat,d.lng,d.elevation,d.substrate,d.growthStage,d.idStatus,d.people,rows.filter(photo=>photo.kind==="monitorPhoto" && photo.data.observationId===row.id).length];
  })];
}

export function renderMonitoringPage(ctx) {
  const {matrix,warnings,summary:s}=monitoringMatrix(ctx.rows),query=monitoringNormalize(ctx.filters?.q),items=matrix.filter(item=>!query || monitoringNormalize([item.point.data.fungalCode,item.point.data.code,item.point.data.habitat,item.point.data.region,...item.slots.map(slot=>slot.status)].join(" ")).includes(query));
  const cell=slot=>slot.duplicate?badge("重复任务待核对","warn"):slot.visit?btn(slot.status,"monitor-visit",{style:"small",attrs:{"data-id":slot.visit.id}})+'<p class="fine muted">'+(slot.speciesCount===null?"种数待调查":slot.speciesCount+" 个已确认种")+' · '+(slot.bodyCount===null?"数量待核实":(slot.estimated?"约 ":"")+slot.bodyCount+" 个子实体")+'</p>':badge("任务待初始化","warn");
  return '<div class="page-head"><div><h1>52 个固定真菌位点 · 四次动态监测</h1><p>保留原监测编号；每个位点独立开展四次，实际日期及范围现场填写。</p></div><div class="actions">'+btn("导出观察记录","monitor-export",{icon:"down"})+'</div></div>'+
    '<section class="fungi-metrics">'+[[s.sites+" / 52","已关联原监测位点"],[s.submitted+" / 208","已提交监测结果"],[s.observations,"观察记录"]].map(([value,label])=>'<div class="card card-pad"><span>'+label+'</span><strong>'+value+'</strong></div>').join("")+'</section>'+
    '<p class="callout">未监测不记为零物种或零子实体。仅实际开展并记录日期、人员和说明后，才可标为“已监测未检出”。监测照片及物种数量按本次实际观察记录。</p>'+
    (s.sites!==52?'<p class="callout warn">当前找到 '+s.sites+' 个唯一原真菌编号，目标52个；请核对位点同步与原编号，不会用网格编号代替真菌编号。</p>':"")+
    warnings.map(message=>'<p class="callout warn">'+esc(message)+'</p>').join("")+
    '<section class="card card-pad"><label class="searchbox"><input type="search" data-filter="q" aria-label="搜索原监测编号、区域或状态" value="'+esc(ctx.filters?.q)+'" placeholder="原监测编号、区域或状态"></label><div class="pills">'+Object.entries(s.statusCounts).map(([status,n])=>badge(status+" "+n,status==="已审核"?"ok":"info")).join("")+'</div></section>'+
    (items.length?'<section class="card">'+table(["原真菌位点 / 物理采样点","第1次监测","第2次监测","第3次监测","第4次监测"],items.map(item=>['<b>'+esc(item.point.data.fungalCode)+'</b><p class="fine muted">物理位点 '+monitoringLabel(item.point.data.code)+'</p>'+btn("地图定位","map-point",{style:"small",attrs:{"data-id":item.point.id}})+btn("四次对比","monitor-comparison",{style:"small",attrs:{"data-id":item.point.id}}),...item.slots.map(cell)]),"52个位点四次监测任务矩阵")+'</section>':empty("暂无匹配监测位点","请核对原位点同步或减少筛选词。"))+
    '<p class="fine muted">累计子实体观察数量不等于不同真菌遗传个体数。未部署AI模型，当前物种与计数由人员录入、复核，不生成模拟识别结果。</p>';
}

export function createMonitoringController({modal,getRows,saveRecord,onSaved=()=>{}}) {
  let current=null,busy=false,error="",photoProgress="";
  const find=(kind,id)=>getRows().find(row=>row.kind===kind && row.id===id);
  const input=(label,key,value="",type="text",extra="")=>'<label class="field"><span>'+esc(label)+'</span><input name="'+key+'" type="'+type+'" value="'+esc(value)+'" '+extra+'></label>';
  const area=(label,key,value="")=>'<label class="field full"><span>'+esc(label)+'</span><textarea name="'+key+'" rows="3" maxlength="5000">'+esc(value)+'</textarea></label>';
  const select=(label,key,choices,value)=>'<label class="field"><span>'+esc(label)+'</span><select name="'+key+'">'+options(choices,value)+'</select></label>';
  const notice=()=>error?'<p class="form-error" role="alert">'+esc(error)+'</p>':"";
  const foot=()=>'<div class="modal-foot">'+btn("关闭","close",{attrs:{disabled:busy}})+'<button type="submit" class="button primary"'+(busy?' disabled':"")+'>'+(busy?"正在保存":"保存真实记录")+'</button></div>';
  function visitForm(id) {
    const row=find("monitoringVisit",id);if(!row) throw new Error("监测任务尚未同步。");
    current={type:"visit",id};const d=row.data,summary=monitoringVisitSummary(row,getRows()),reference=getRows().filter(other=>other.kind==="monitoringVisit" && other.data.pointId===d.pointId && other.data.visitNumber===1 && other.data.monitoringBoundaryStatus==="现场已确认" && other.id!==row.id);
    modal(d.code+" · 监测任务",'<form id="monitor-visit-form"><div class="modal-body">'+notice()+'<div class="pills">'+badge(d.monitoringStatus)+badge("原位点 "+d.fungalCode)+'</div><p>调查日期、时间、面积与范围均按现场实际填写。第一次确认的范围可供后续三次参考，调整原因和原记录保留。</p><div class="form-grid">'+
      select("监测状态","monitoringStatus",MONITORING_STATUSES,d.monitoringStatus)+input("实际调查日期","date",d.date,"date")+input("调查人员","people",d.people)+input("实际开始时间","startedAt",localDateTime(d.startedAt),"datetime-local")+input("实际结束时间","endedAt",localDateTime(d.endedAt),"datetime-local")+input("天气","weather",d.weather)+input("植被类型","vegetation",d.vegetation)+input("生境","habitat",d.habitat)+input("实际调查面积（m²）","surveyArea",d.surveyArea,"number",'min="0.001" step="any"')+input("实际调查方法","monitoringMethod",d.monitoringMethod)+select("范围确认状态","monitoringBoundaryStatus",MONITORING_OPTIONS.monitoringBoundaryStatus,d.monitoringBoundaryStatus)+select("参考同位点首次已确认范围","referenceVisitId",[["","不引用"],...reference.map(other=>[other.id,other.data.code])],d.referenceVisitId||"")+area("本次实际范围与边界说明","monitoringRange",d.monitoringRange)+area("范围调整原因（保留旧记录）","rangeAdjustmentReason",d.rangeAdjustmentReason)+input("审核人员（正式责任人待项目确认）","reviewer",d.reviewer)+area("审核意见与依据","reviewNote",d.reviewNote)+area("调查说明 / 未检出说明","notes",d.notes)+'</div><div class="actions">'+btn("登记观察记录","monitor-observation",{attrs:{"data-visit":id,disabled:["未监测","已监测未检出"].includes(d.monitoringStatus)}})+btn("地图定位","map-point",{attrs:{"data-id":d.pointId}})+'</div><h3>本次真实观察记录</h3><p>'+summary.observationCount+' 条观察 · '+summary.photoCount+' 条照片记录；新增资料后请重新提交复核。</p>'+
      (summary.observations.length?'<ul class="note-list">'+summary.observations.map(observation=>'<li>'+btn(observation.data.code+" · "+(observation.data.species||observation.data.latin||observation.data.morphotype),"monitor-observation",{attrs:{"data-visit":id,"data-id":observation.id}})+' '+btn("监测照片","monitor-photos",{attrs:{"data-visit":id,"data-id":observation.id}})+'</li>').join("")+'</ul>':'<p class="mini-empty">尚无观察记录；这不代表零物种。</p>')+'</div>'+foot()+'</form>',{type:"monitoring"});
  }
  function nextCode(kind,prefix,rows=getRows()) {
    const max=rows.filter(row=>row.kind===kind && row.data.code?.startsWith(prefix)).reduce((n,row)=>Math.max(n,Number(row.data.code.slice(prefix.length))||0),0);
    return prefix+String(max+1).padStart(3,"0");
  }
  function observationForm(visitId,id) {
    const visit=find("monitoringVisit",visitId);if(!visit) throw new Error("监测任务未找到。");
    const row=id?find("monitorObservation",id):null;if(id && (!row || row.data.visitId!==visitId)) throw new Error("观察记录不属于本次监测。");
    const d=row?.data||{code:nextCode("monitorObservation",visit.data.code+"-F"),visitId,countMethod:"无法计数",idStatus:"待鉴定",date:visit.data.date||"",people:visit.data.people||""};current={type:"observation",visitId,id:row?.id||crypto.randomUUID(),draft:d};
    modal(d.code+" · 真菌观察",'<form id="monitor-observation-form"><div class="modal-body">'+notice()+'<p>仅登记本次实际观察。未知名称使用临时形态种编号；准确计数、估算及无法计数分别保留。坐标是观察位置，不会自动复制位点中心。</p><div class="form-grid">'+input("观察编号","code",d.code,"text","readonly")+input("中文名称（可待定）","species",d.species)+input("拉丁学名（可待定）","latin",d.latin)+input("临时形态种编号","morphotype",d.morphotype)+input("子实体编号 / 同一对象说明","bodyId",d.bodyId)+select("计数方式","countMethod",MONITORING_OPTIONS.countMethod,d.countMethod)+input("子实体数量（无法计数请留空）","bodyCount",d.bodyCount,"number",'min="1" step="1"')+input("实际基质","substrate",d.substrate)+select("生长状态","growthStage",[["","待确认"],...MONITORING_OPTIONS.growthStage],d.growthStage||"")+input("观察纬度 WGS84","lat",d.lat,"number",'min="-90" max="90" step="any"')+input("观察经度 WGS84","lng",d.lng,"number",'min="-180" max="180" step="any"')+input("观察海拔（m）","elevation",d.elevation,"number",'min="-500" max="9000" step="any"')+input("实际观察日期","date",d.date,"date")+input("调查人员","people",d.people)+select("人工鉴定状态","idStatus",OPTIONS.idStatus,d.idStatus)+area("鉴定依据 / 待补充检查","idBasis",d.idBasis)+area("备注与计数范围","notes",d.notes)+'</div><p class="fine muted">照片可见数量不代表整个样地总量；菌盖和菌柄不得分别计为两个子实体。AI识别未启用。</p></div>'+foot()+'</form>',{type:"monitoring"});
  }
  function photoForm(visitId,observationId) {
    const visit=find("monitoringVisit",visitId),observation=find("monitorObservation",observationId);if(!visit || !observation || observation.data.visitId!==visitId) throw new Error("请先保存本次监测的观察记录。");
    current={type:"photos",visitId,observationId};
    const photos=getRows().filter(row=>row.kind==="monitorPhoto" && row.data.observationId===observationId);
    modal(observation.data.code+" · 监测照片",'<form id="monitor-photo-form"><div class="modal-body">'+notice()+'<p>本通道照片不限总张数。每张照片独立保存并关联本次观察；每个原文件仍受20 MB存储限制。当前 '+photos.length+' 张。</p><label class="field full"><span>选择本次现场照片，可批量选择</span><input name="photos" type="file" multiple accept="image/*" required></label><div class="form-grid">'+input("同一子实体编号（如已确认）","bodyId",observation.data.bodyId)+input("实际拍摄时间（不自动猜测）","photoTime","","datetime-local")+input("照片拍摄纬度 WGS84","photoLat","","number",'min="-90" max="90" step="any"')+input("照片拍摄经度 WGS84","photoLng","","number",'min="-180" max="180" step="any"')+input("照片拍摄海拔（m）","photoElevation","","number",'min="-500" max="9000" step="any"')+area("照片来源、元数据或补充说明","notes","")+'</div><p class="fine muted">本次填写的拍摄信息用于所选照片；各照片信息不同时请分批登记。原图保留；尚未自动解析EXIF、生成AI框或推断拍摄位置。</p><p id="monitor-photo-progress" role="status">'+esc(photoProgress)+'</p>'+(photos.length?'<ul class="note-list">'+photos.map(photo=>'<li>'+esc(photo.data.code)+' · '+btn(photo.data.files[0]?.name||"原图","open-file",{attrs:{"data-file":photo.data.files[0]?.id}})+'</li>').join("")+'</ul>':"")+'</div>'+foot()+'</form>',{type:"monitoring"});
  }
  function comparisonModal(pointId) {
    const point=find("point",pointId);if(!point)return;
    const {visits,items,intervals}=monitoringComparison(pointId,getRows());
    const cell=item=>item.count===null?esc(item.state):(item.estimated?"约 ":"")+item.count+'<p class="fine muted">'+esc([item.substrates.join("、"),item.growthStages.join("、")].filter(Boolean).join(" · "))+'</p>';
    modal(point.data.fungalCode+" · 四次监测对比",'<div class="modal-body"><p>仅对已提交监测结果中的明确确认物种作对比。未监测、尚未完成和未定记录均保留未知；不能把累计子实体观察数解释为遗传个体数。</p>'+valuesList(visits.map((visit,index)=>['第'+(index+1)+'次实际日期',monitoringLabel(visit?.data.date)+(intervals[index]===null?"":intervals[index]<0?' · 日期先后需核对':' · 间隔 '+intervals[index]+' 天')]))+
      (items.length?table(["已确认物种","第1次","第2次","第3次","第4次","相邻监测变化"],items.map(item=>[monitoringLabel(item.label),...item.cells.map(cell),esc(item.cells.slice(1).map((value,index)=>{const prev=item.cells[index];return prev.count===null||value.count===null?"第"+(index+2)+"次：待比较":prev.count===0&&value.count>0?"第"+(index+2)+"次：新出现":prev.count>0&&value.count===0?"第"+(index+2)+"次：未检出":prev.count>0&&value.count>0?"第"+(index+2)+"次：连续出现，数量变化 "+(value.count-prev.count):"第"+(index+2)+"次：均未检出";}).join("；"))]),"四次监测的已确认物种比较"):'<p class="mini-empty">尚无明确到种的已确认观察，不能生成物种变化结论。</p>')+'</div>',{type:"monitoring"});
  }
  function formValues(form,base,numeric=[],times=[]) {
    const result={...base},formData=new FormData(form);
    for(const [key,value] of formData)if(typeof value==="string")result[key]=value.trim();
    for(const key of numeric) {if(!result[key] && result[key]!==0)delete result[key];else result[key]=Number(result[key]);}
    for(const key of times) {if(result[key])result[key]=new Date(result[key]).toISOString();else delete result[key];}
    return result;
  }
  document.addEventListener("click",event=>{
    const button=event.target.closest('[data-action^="monitor-"]');if(!button || busy)return;
    const d=button.dataset;error="";
    try {
      if(d.action==="monitor-visit")visitForm(d.id);
      if(d.action==="monitor-observation")observationForm(d.visit,d.id);
      if(d.action==="monitor-photos"){photoProgress="";photoForm(d.visit,d.id);}
      if(d.action==="monitor-comparison")comparisonModal(d.id);
      if(d.action==="monitor-export")download("武夷山-固定真菌监测观察记录.csv",csv(monitoringExportTable(getRows())),"text/csv;charset=utf-8");
    } catch(e){modal("监测记录待核实",'<div class="modal-body"><p class="form-error">'+esc(e.message)+'</p></div>');}
  });
  document.addEventListener("submit",async event=>{
    if(!["monitor-visit-form","monitor-observation-form","monitor-photo-form"].includes(event.target.id))return;
    event.preventDefault();if(busy || !current)return;busy=true;error="";const form=event.target,context={...current};form.querySelector('button[type="submit"]').disabled=true;
    try {
      if(context.type==="photos") {
        const metadata=formValues(form,{},["photoLat","photoLng","photoElevation"],["photoTime"]),files=[...form.elements.photos.files],working=[...getRows()];let saved=0,duplicates=0;
        for(const file of files) {
          const sha256=[...new Uint8Array(await crypto.subtle.digest("SHA-256",await file.arrayBuffer()))].map(value=>value.toString(16).padStart(2,"0")).join("");
          if(working.some(row=>row.kind==="monitorPhoto" && row.data.sha256===sha256 && row.data.observationId===context.observationId)){duplicates++;continue;}
          const existing=working.find(row=>row.kind==="monitorPhoto" && row.data.sha256===sha256),draft=existing?null:fileDraft(file),attachment=existing?.data.files[0]||(({blob,...meta})=>meta)(draft),observation=find("monitorObservation",context.observationId);
          const data={...metadata,code:nextCode("monitorPhoto",observation.data.code+"-IMG",working),title:file.name,visitId:context.visitId,observationId:context.observationId,sha256,files:[attachment]};
          validateMonitoringRecord("monitorPhoto",data,working);
          const row=await saveRecord({kind:"monitorPhoto",id:crypto.randomUUID(),base:0,data,action:"创建",note:"",files:draft?[draft]:[]});working.push(row);saved++;
          const node=document.querySelector("#monitor-photo-progress");if(node)node.textContent="已保存 "+saved+" 张，跳过 "+duplicates+" 张同观察重复照片。";
        }
        photoProgress="已保存 "+saved+" 张照片，跳过 "+duplicates+" 张重复；原文件及关联等待正常同步。";await onSaved();busy=false;photoForm(context.visitId,context.observationId);return;
      }
      const kind=context.type==="visit"?"monitoringVisit":"monitorObservation",prior=find(kind,context.id),base=prior?.data||context.draft;
      const data=formValues(form,base,kind==="monitoringVisit"?["surveyArea"]:["bodyCount","lat","lng","elevation"],kind==="monitoringVisit"?["startedAt","endedAt"]:[]);
      validateMonitoringRecord(kind,data,getRows());
      const row=await saveRecord({kind,id:context.id,base:prior?.revision||0,data,action:prior?"更新":"创建",note:"",files:[]});await onSaved(row);busy=false;
      if(kind==="monitoringVisit")visitForm(context.id);else observationForm(context.visitId,row.id);
    } catch(e){error=e.message;const node=document.createElement("p");node.className="form-error";node.setAttribute("role","alert");node.textContent=error;form.querySelector(".modal-body").prepend(node);}
    finally {busy=false;const submit=form.querySelector('button[type="submit"]');if(submit?.isConnected)submit.disabled=false;}
  });
  return {openVisit(id){error="";visitForm(id);},openObservation(visitId,id){error="";observationForm(visitId,id);},openPhotos(visitId,id){error="";photoProgress="";photoForm(visitId,id);}};
}
