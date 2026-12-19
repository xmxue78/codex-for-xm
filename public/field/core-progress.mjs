import {FIELD_STATUSES,FIELD_STATUS_HELP,fieldStatus,fieldStatusBadge} from "./field-status.mjs";
import {weatherPointState} from "./weather-review.mjs";
import {quickIndex,blank} from "./quick-index.mjs";
import { fieldPointSamplingProgress } from "./microbe-schema.mjs";
import { currentPlanPoints } from "./plan.mjs";
import { coordinate, known } from "./model.mjs";
import { badge, btn, display, empty, esc, go, options, table, viewRecord } from "./ui.mjs";
import { microbeGroupProgress, fungalPairingProgress } from "./microbe-sampling.mjs";

const text=value=>String(value??"").normalize("NFKC").trim().toLowerCase();
const collected=row=>row.data.sampleStatus==="已采集" || ["已采集","已入库","审核合格"].includes(row.data.sampleLifeStatus);
const statuses=["全部","未开始","进行中","已登记待核","信息待补","边界待核"];

export function pointProgressStatus(point,rows,index=quickIndex(rows)) {
  rows=[point,...(index.point.get(point.id)||[])];
  const samples=rows.filter(row=>row.kind==="sample" && row.data.pointId===point.id && !["作废","不适用"].includes(row.data.sampleLifeStatus));
  const groups=rows.filter(row=>row.kind==="samplingGroup" && row.data.pointId===point.id && !row.data.pairingGroupId).map(row=>microbeGroupProgress(row,rows));
  const pairs=rows.filter(row=>row.kind==="pairingGroup" && row.data.pointId===point.id).map(row=>fungalPairingProgress(row,rows));
  const sampling=fieldPointSamplingProgress(rows,point.id);
  const actualSamples=samples.filter(r=>collected(r)&&!blank(r)).length,missing=Math.max(sampling.missing,[...groups,...pairs].reduce((n,g)=>n+g.missing,0));
  const reviewReasons=[];
  if([...groups,...pairs].some(g=>g.mixed))reviewReasons.push("组内访问或季节不一致");
  if(sampling.unconfigured)reviewReasons.push("存在方案外的季节记录，请核对");
  if(sampling.types.some(t=>t.duplicates))reviewReasons.push("同一组的重复位置有多条原样");
  if(sampling.unassigned)reviewReasons.push("有未归组或重复号不明的原样");
  if(known(point.data.plannedId)&&(index.plans.get(text(point.data.plannedId))?.length||0)>1)reviewReasons.push("方案位点标识重复，原记录待核对");
  if(samples.some(row=>!known(row.data.originalClass)))reviewReasons.push("历史样品原始/衍生分类待核实");
  if(pairs.some(pair=>pair.unselectedBodies))reviewReasons.push("配套采样单元待现场确认");
  const started=actualSamples>0,registered=started && sampling.complete && !missing && (groups.length+pairs.length>0);
  const boundaryReview=!["近似园界内","现场已核对"].includes(point.data.boundaryStatus),approved=actualSamples>0&&point.data.boundaryStatus==="现场已核对"&&samples.filter(r=>collected(r)&&!blank(r)).every(r=>r.data.sampleLifeStatus==="审核合格");
  return {sampling,status:reviewReasons.length?"信息待补":registered?"已登记待核":started?"进行中":"未开始",fieldStatus:fieldStatus({boundaryReview,actualSamples,registered,reviewReasons,approved,hasDraft:rows.some(r=>r.kind==="samplingEvent")}),actualSamples,plannedSamples:samples.filter(r=>!blank(r)&&!collected(r)).length,groups,pairs,missing,reviewReasons,boundaryReview};
}

const summaryCache=new WeakMap();
export function samplingReminderSummary(rows,weatherCache={},revision) {
  const cached=summaryCache.get(rows);if(revision!==undefined&&cached?.weatherCache===weatherCache&&cached.revision===revision)return cached.result;
  const all=currentPlanPoints(rows),planned=all.filter(row=>known(row.data.plannedId)),points=planned.length?planned:all;
  const seen=new Set(),unique=points.filter(point=>{const key=known(point.data.plannedId)?text(point.data.plannedId):point.id;if(seen.has(key))return false;seen.add(key);return true;});
  const index=quickIndex(rows),entries=unique.map(point=>({point,...pointProgressStatus(point,rows,index),weather:weatherPointState(point,index.point.get(point.id)||[],weatherCache)})),count=status=>entries.filter(entry=>entry.status===status).length;
  const result={total:entries.length,target:163,entries,states:Object.fromEntries(FIELD_STATUSES.map(s=>[s,entries.filter(e=>e.fieldStatus===s).length])),notStarted:count("未开始"),inProgress:count("进行中"),registered:count("已登记待核"),needsReview:count("信息待补"),boundaryReview:entries.filter(entry=>entry.boundaryReview).length,missingRegistered:entries.reduce((n,entry)=>n+entry.missing,0)};
  if(revision!==undefined)summaryCache.set(rows,{weatherCache,revision,result});return result;
}
const actions=entry=>'<div class="actions">'+(coordinate(entry.point.data)?btn("地图定位","map-point",{style:"small",attrs:{"data-id":entry.point.id}}):"")+btn("快速采样","sampling-plan",{style:"small",attrs:{"data-id":entry.point.id}})+'</div>';
function visitBreakdown(entry) {
  const {types}=entry.sampling;
  if(!types.some(t=>t.season==="湿季")&&new Set(types.map(t=>t.code)).size===types.length)return "";
  const visits=[...new Set(types.map(t=>t.eventId).filter(Boolean))];
  const groups=[...new Set(types.map(t=>t.groupId).filter(Boolean))];
  return '<details><summary>按访问和季节核对</summary>'+types.map(t=>'<small>'+
      (t.eventId?"访问 "+(visits.indexOf(t.eventId)+1):t.groupId?"访问待核对":"待安排访问")+" · "+esc(t.season)+
      (t.groupId?" · 组 "+(groups.indexOf(t.groupId)+1):"")+" · "+esc(t.name)+" "+t.confirmed+"/"+t.expected+
      (t.duplicates?" · 重复位置待核对":"")+"</small>").join("")+'</details>';
}
const cells=entry=>[viewRecord(entry.point)+"<small>"+display(entry.point.data.fungalCode)+" · "+display(entry.point.data.region)+"</small>",entry.actualSamples+" 份已采<small>"+entry.plannedSamples+" 份待采记录 · 空白 "+entry.sampling.blanks+" 份</small>"+visitBreakdown(entry),entry.sampling.typeCount+" / 6–10 类<small>重复达标 "+entry.sampling.readyTypes+" 类；已建组待补 "+entry.missing+" 项</small>",fieldStatusBadge(entry.fieldStatus||"待补")+(entry.reviewReasons.length?"<small>"+esc(entry.reviewReasons.join("；"))+"</small>":""),badge(entry.point.data.boundaryStatus,entry.boundaryReview?"warn":undefined),actions(entry)];

export function filteredProgressEntries(ctx,summary=samplingReminderSummary(ctx.rows,ctx.weatherCache,ctx.weatherCacheRevision??0)){
 const ui=ctx.progressUI||{},needle=text(ctx.filters?.q),status=ui.status||ctx.progressStatus||"全部";
 return summary.entries.filter(e=>(!needle||text(JSON.stringify(e.point.data)).includes(needle))&&(!ui.region||e.point.data.region===ui.region)&&(!ui.route||e.point.data.transect===ui.route)&&
  (status==="全部"||(FIELD_STATUSES.includes(status)?e.fieldStatus===status:status==="有待补项"?e.missing>0||e.reviewReasons.length||e.status==="未开始":status==="已采未核气象"?e.actualSamples>0&&!e.weather.verified:e.status===status)));
}
export function progressScope(ctx){
 const summary=samplingReminderSummary(ctx.rows,ctx.weatherCache,ctx.weatherCacheRevision??0),selected=new Set(ctx.progressUI?.selected||[]);
 return selected.size?summary.entries.filter(e=>selected.has(e.point.id)):filteredProgressEntries(ctx,summary);
}
export function progressExportRows(entries){return entries.map(e=>({位点编号:e.point.data.code,真菌别名:e.point.data.fungalCode||"",位点ID:e.point.id,片区:e.point.data.region||"",路线:e.point.data.transect||"",现场状态:e.fieldStatus,实际采样日期_北京时间:e.weather.dates.join("；"),已采份数:e.actualSamples,空白对照份数:e.sampling.blanks,采样类型数:e.sampling.typeCount,已建组数:e.groups.length+e.pairs.length,已建组待补:e.missing,重复达标类型数:e.sampling.readyTypes,边界状态:e.point.data.boundaryStatus,气象状态:e.weather.label,气象共享查询数:e.weather.requestIds.length,待核原因:e.reviewReasons.join("；"),经度_WGS84:e.point.data.lng,纬度_WGS84:e.point.data.lat}));}
function reviewCells(entry,selected){return [
 '<input type="checkbox" data-progress-point="'+entry.point.id+'" aria-label="选择位点 '+esc(entry.point.data.code)+'"'+(selected.has(entry.point.id)?' checked':'')+'>',
 viewRecord(entry.point)+'<small>'+esc([entry.point.data.fungalCode,entry.point.data.transect,entry.point.data.region].filter(Boolean).join(' · '))+'</small>',
 fieldStatusBadge(entry.fieldStatus,entry.reviewReasons.join('；')),
 entry.actualSamples+'份<small>空白 '+entry.sampling.blanks+'份 · '+entry.groups.length+'组／'+entry.pairs.length+'配套组</small>',
 entry.sampling.typeCount+' / 6–10类<small>重复达标 '+entry.sampling.readyTypes+'类 · 待补 '+entry.missing+'项</small>'+visitBreakdown(entry),
 esc(entry.weather.label)+'<small>'+esc(entry.weather.dates.join('、')||'实际日期待补')+'</small>',
 esc(entry.point.data.boundaryStatus||'待核对'),
 '<div class="actions">'+btn('采样','sampling-plan',{style:'small',attrs:{'data-id':entry.point.id}})+btn('气象','progress-weather-point',{style:'small',attrs:{'data-id':entry.point.id}})+btn('详情','detail',{style:'small',attrs:{'data-kind':'point','data-id':entry.point.id}})+'</div>'
 ];}
export function renderSamplingProgress(ctx) {
 const s=samplingReminderSummary(ctx.rows,ctx.weatherCache,ctx.weatherCacheRevision??0),ui=ctx.progressUI||{},entries=filteredProgressEntries(ctx,s),selected=new Set(ui.selected||[]),size=[25,50,100].includes(Number(ui.pageSize))?Number(ui.pageSize):50;
 const pages=Math.max(1,Math.ceil(entries.length/size)),page=Math.min(pages-1,Math.max(0,Number(ctx.page)||0)),scope=progressScope(ctx),regions=[...new Set(s.entries.map(e=>e.point.data.region).filter(Boolean))].sort(),routes=[...new Set(s.entries.map(e=>e.point.data.transect).filter(Boolean))].sort();
 return '<div class="page-head"><div><h1>待采位点提醒</h1><p>163个位点 · 每点6–10种实际材料，按访问、季节、组和重复位置核查。</p></div><div class="actions">'+btn('状态说明','progress-help')+btn('快捷键','workspace-shortcuts')+'</div></div><div class="review-layout"><aside class="review-filter card card-pad"><h2>筛选与统计</h2><div class="review-stats">'+FIELD_STATUSES.map(label=>'<div>'+fieldStatusBadge(label)+'<b>'+s.states[label]+'</b></div>').join('')+'</div><label class="field"><span>搜索位点／别名</span><input id="progress-search" type="search" data-filter="q" aria-label="搜索位点" value="'+esc(ctx.filters?.q)+'" placeholder="G001、L2-13或片区"></label><label class="field"><span>状态／待办</span><select data-change="progress-status">'+options(['全部',...FIELD_STATUSES,'有待补项','已采未核气象'],ui.status||ctx.progressStatus||'全部')+'</select></label><label class="field"><span>片区</span><select data-progress-filter="region">'+options([['','全部片区'],...regions],ui.region||'')+'</select></label><label class="field"><span>路线／样线</span><select data-progress-filter="route">'+options([['','全部路线'],...routes],ui.route||'')+'</select></label><p>筛选 '+entries.length+'处 · 已选择 '+selected.size+'处</p><div class="actions">'+btn('选择本页','progress-select-page',{style:'small'})+btn('选择筛选结果','progress-select-filtered',{style:'small'})+btn('取消选择','progress-clear-selection',{style:'small'})+'</div></aside><section class="review-results"><div class="card card-pad review-toolbar"><h2>'+(selected.size?'所选':'筛选结果')+' '+scope.length+' 个位点</h2><div class="actions">'+btn('导出CSV','progress-export-csv')+btn('导出Excel','progress-export-xlsx')+btn('批量气象查询','progress-weather-batch',{style:'primary'})+btn('批量站点对照','progress-weather-compare')+'</div><small>批量动作使用所选位点；未勾选时使用当前筛选结果。“已登记待核”不表示验收完成；正式科研验收标准待确认。</small></div>'+
 (entries.length?table(['选择','位点／路线','现场状态','样品与组','类型／重复','气象核查','边界','操作'],entries.slice(page*size,(page+1)*size).map(e=>reviewCells(e,selected)),'实际位点采样核查'):empty('没有匹配位点','请调整筛选条件。'))+
 '<div class="table-foot"><span>共 '+entries.length+'处 · 第 '+(page+1)+' / '+pages+'页</span><div class="actions"><label>每页 <select data-change="progress-size">'+options([['25','25条'],['50','50条'],['100','100条']],String(size))+'</select></label><label>跳至 <select data-change="progress-page">'+options(Array.from({length:pages},(_,i)=>[String(i),'第'+(i+1)+'页']),String(page))+'</select></label>'+(page?btn('上一页','page',{style:'small',attrs:{'data-page':page-1}}):'')+(page<pages-1?btn('下一页','page',{style:'small',attrs:{'data-page':page+1}}):'')+'</div></div></section></div>';
}

export function renderSamplingReminder(ctx) {
  const s=samplingReminderSummary(ctx.rows),entries=s.entries.filter(entry=>entry.status!=="已登记待核").sort((a,b)=>Number(b.boundaryReview)-Number(a.boundaryReview)||b.missing-a.missing).slice(0,8);
  return '<section class="card card-pad"><div class="card-head"><div><h2>采样待办提醒</h2><p>未开始 '+s.notStarted+' 处 · 进行中 '+s.inProgress+' 处 · 信息待补 '+s.needsReview+' 处</p></div>'+go("全部位点与待办","progress","small")+'</div><p class="fine muted">提醒随实际登记更新；仅在本站显示。验收完成口径待项目确认。</p>'+(entries.length?table(["位点 / 区域","实际样品","已建组待办","登记状态","边界核对","操作"],entries.map(cells),"优先核对位点"):empty("当前无待办位点","请继续核对真实采样与验收记录。"))+'</section>';
}
