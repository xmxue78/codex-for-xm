import { coordinate, known } from "./model.mjs";
import { badge, btn, display, empty, esc, go, options, table, viewRecord } from "./ui.mjs";
import { POINT_TARGET, SAMPLES_PER_POINT, pointSamplingProgress } from "./sampling.mjs";

const normalize=value=>String(value ?? "").normalize("NFKC").trim().toLowerCase();
const present=value=>known(value) && !!String(value).trim();
const STATUSES=["全部","未开始","进行中","信息待补","已完成","边界待核"];
const PAGE_SIZE=25;
const boundaryNeedsReview=point=>!["近似园界内","现场已核对"].includes(point.data.boundaryStatus);

export function pointProgressStatus(point,rows) {
  const progress=pointSamplingProgress(point,rows);
  const samples=rows.filter(row=>row.kind==="sample" && row.data.pointId===point.id);
  const actualSamples=samples.filter(row=>row.data.sampleStatus==="已采集").length;
  const unknownStates=samples.filter(row=>!["计划采样","已采集"].includes(row.data.sampleStatus)).length;
  const duplicatePlannedId=present(point.data.plannedId) && rows.some(row=>row.kind==="point" && row.id!==point.id && normalize(row.data.plannedId)===normalize(point.data.plannedId));
  const reviewReasons=[];
  if (duplicatePlannedId) reviewReasons.push("方案位点标识重复");
  if (progress.duplicates) reviewReasons.push(progress.duplicates+" 个类型与重复位置有多份记录");
  if (progress.unassigned.length) reviewReasons.push(progress.unassigned.length+" 份样品的季节、类型或重复未归入计划");
  if (unknownStates) reviewReasons.push(unknownStates+" 份样品的采集状态待核实");
  if (actualSamples && !progress.hasPlan) reviewReasons.push("已有采集样品，但尚未设置七类样品计划");
  const status=reviewReasons.length?"信息待补":progress.hasPlan && progress.collected===progress.total?"已完成":actualSamples?"进行中":"未开始";
  const dry=progress.seasons.find(item=>item.season==="干季"),wet=progress.seasons.find(item=>item.season==="湿季");
  return {...progress,status,actualSamples,unknownStates,duplicatePlannedId,reviewReasons,dry,wet,
    missingDry:Math.max(0,SAMPLES_PER_POINT-(dry?.collected||0)),missingWet:wet?Math.max(0,SAMPLES_PER_POINT-wet.collected):0,
    boundaryReview:boundaryNeedsReview(point)};
}

export function samplingReminderSummary(rows) {
  const all=rows.filter(row=>row.kind==="point"),planned=all.filter(point=>present(point.data.plannedId));
  const usesPlannedPoints=planned.length>0,selected=usesPlannedPoints?planned:all;
  const seen=new Set(),points=selected.filter(point=>{
    const key=usesPlannedPoints?normalize(point.data.plannedId):point.id;
    if (seen.has(key)) return false;
    seen.add(key);return true;
  });
  const entries=points.map(point=>({point,...pointProgressStatus(point,rows)}));
  const count=status=>entries.filter(entry=>entry.status===status).length;
  return {target:POINT_TARGET,total:entries.length,complete:count("已完成"),notStarted:count("未开始"),inProgress:count("进行中"),needsReview:count("信息待补"),
    uncompleted:entries.filter(entry=>entry.status!=="已完成").length,boundaryReview:entries.filter(entry=>entry.boundaryReview).length,
    missingDry:entries.reduce((sum,entry)=>sum+entry.missingDry,0),missingWet:entries.reduce((sum,entry)=>sum+entry.missingWet,0),
    duplicatePlannedIds:entries.filter(entry=>entry.duplicatePlannedId).length,usesPlannedPoints,scope:usesPlannedPoints?"已载入的方案位点":"全部已登记位点（尚未载入方案）",entries};
}

const rank=entry=>(entry.boundaryReview?0:10)+({进行中:0,信息待补:1,未开始:2,已完成:3}[entry.status]);
const ordered=entries=>entries.slice().sort((a,b)=>rank(a)-rank(b) || String(a.point.data.code||"").localeCompare(String(b.point.data.code||""),"zh-CN",{numeric:true}));
const statusBadge=entry=>badge(entry.status,entry.status==="已完成"?"ok":entry.status==="信息待补"?"warn":entry.status==="进行中"?"info":undefined);
const actions=point=>(coordinate(point.data)?btn("地图定位","map-point",{style:"small",attrs:{"data-id":point.id}}):badge("坐标待补","warn"))+btn("采样计划","sampling-plan",{style:"small",attrs:{"data-id":point.id}});
const seasonText=(season,planned=true)=>planned?(season?.collected||0)+" / "+SAMPLES_PER_POINT+"<small>已登记 "+(season?.registered||0)+" 份样品</small>":"未安排";

export function renderSamplingProgress(ctx) {
  const summary=samplingReminderSummary(ctx.rows),needle=normalize(ctx.filters?.q);
  const selected=STATUSES.includes(ctx.progressStatus)?ctx.progressStatus:"全部";
  const matches=ordered(summary.entries.filter(entry=>{
    if (selected==="边界待核"?!entry.boundaryReview:selected!=="全部" && entry.status!==selected) return false;
    return !needle || normalize([entry.point.data.code,entry.point.data.region,entry.point.data.grid,entry.point.data.fungalCode,entry.point.data.sourceRole].join(" ")).includes(needle);
  }));
  const pages=Math.max(1,Math.ceil(matches.length/PAGE_SIZE)),page=Math.min(pages-1,Math.max(0,Number(ctx.page)||0));
  const metric=(label,value,copy="")=>'<section class="card card-pad"><h3>'+label+'</h3><strong>'+value+'</strong>'+(copy?'<p class="fine muted">'+copy+'</p>':"")+'</section>';
  return '<div class="page-head"><div><h1>采样进度与未完成清单</h1><p>逐个位点核对干湿季、七类样品及三个重复；计划记录不代表实际采集。</p></div></div>'+
    '<div class="stat-grid">'+metric("方案位点",summary.total+" / "+summary.target)+metric("采样已完成",summary.complete)+metric("进行中",summary.inProgress)+metric("未开始",summary.notStarted)+metric("信息待补",summary.needsReview)+metric("边界待核",summary.boundaryReview,"近似园界外或边界信息未核实")+'</div>'+
    '<p class="callout">统计口径：'+esc(summary.scope)+'。干季尚有 '+summary.missingDry+' 份样品未完成，已安排的湿季尚有 '+summary.missingWet+' 份未完成。这里的缺口按每季 21 份样品减去已采集样品计算，包含尚未实际采集的计划记录。</p>'+
    (summary.duplicatePlannedIds?'<p class="callout warn">有 '+summary.duplicatePlannedIds+' 个方案标识对应多条位点记录，暂按一个位点列入信息待补，请核对重复记录。</p>':"")+
    '<section class="card card-pad"><div class="form-grid"><label class="searchbox"><input type="search" data-filter="q" aria-label="搜索位点、区域、网格或真菌编号" placeholder="搜索位点、区域、网格或真菌编号" value="'+esc(ctx.filters?.q)+'"></label><label class="field"><span>进度筛选</span><select data-change="progress-status">'+options(STATUSES,selected)+'</select></label></div></section>'+
    (matches.length?table(["位点 / 区域","监测类别 / 来源角色","干季已采集","湿季已采集","待采或待核样品","采样状态","边界状态","操作"],matches.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE).map(entry=>{
      const point=entry.point,d=point.data;
      return [viewRecord(point)+"<small>"+display(d.region)+"</small>",display(d.pointClass)+"<small>"+display(d.sourceRole)+"</small>"+(present(d.fungalCode)?"<small>真菌编号 "+display(d.fungalCode)+"</small>":"")+(present(d.grid)?"<small>网格 "+display(d.grid)+"</small>":""),
        seasonText(entry.dry),seasonText(entry.wet,!!entry.wet),String(entry.missingDry+entry.missingWet)+(entry.unassigned.length?"<small>另有 "+entry.unassigned.length+" 份待归类</small>":""),
        statusBadge(entry)+(entry.reviewReasons.length?"<small>"+esc(entry.reviewReasons.join("；"))+"</small>":!entry.hasPlan?"<small>七类名称待设置</small>":""),badge(d.boundaryStatus,entry.boundaryReview?"warn":undefined),'<div class="actions">'+actions(point)+'</div>'];
    }),"位点采样进度与缺口"):empty(summary.total?"没有匹配的位点":"尚未载入位点","可调整筛选条件，或先载入方案位点。"))+
    '<div class="table-foot"><span>共 '+matches.length+' 处 · 第 '+(page+1)+' / '+pages+' 页</span><div class="actions">'+(page?btn("上一页","page",{style:"small",attrs:{"data-page":page-1}}):"")+(page<pages-1?btn("下一页","page",{style:"small",attrs:{"data-page":page+1}}):"")+'</div></div>';
}

export function renderSamplingReminder(ctx) {
  const summary=samplingReminderSummary(ctx.rows),remaining=ordered(summary.entries.filter(entry=>entry.status!=="已完成")).slice(0,8);
  return '<section class="card card-pad"><div class="card-head"><div><h2>采样进度提醒</h2><p>未完成 '+summary.uncompleted+' 处 · 信息待补 '+summary.needsReview+' 处 · 边界待核 '+summary.boundaryReview+' 处</p></div>'+go("查看全部进度","progress","small")+'</div><p class="fine muted">'+esc(summary.scope)+'；优先显示边界待核和正在采样的位点。提醒仅在本站展示。</p>'+
    (remaining.length?table(["位点","待办","操作"],remaining.map(entry=>[
      viewRecord(entry.point),statusBadge(entry)+"<small>干季待完成 "+entry.missingDry+(entry.wet?" · 湿季待完成 "+entry.missingWet:"")+"</small>"+(entry.boundaryReview?"<small>边界位置需核对</small>":""),'<div class="actions">'+actions(entry.point)+'</div>'
    ]),"优先核对的未完成位点"):empty(summary.total?"当前位点采样均已完成":"等待载入采样位点",summary.total?"可在进度页继续核对边界状态与来源信息。":"载入方案后，将显示各位点的实际采样缺口。"))+'</section>';
}
