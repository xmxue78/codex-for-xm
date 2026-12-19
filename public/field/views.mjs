import {renderStepMap} from "./two-step.mjs";
import { currentPlanPoints, isPreviousPlan, planPointName, renderPlanSource } from "./plan.mjs";
import { mapCatalog, renderMapGroups, renderMapPoint } from "./map-plan.mjs";
import { CHECKS, CHECK_GROUPS, OPTIONS, KIND_LABELS, DATETIMES, RELATIONS, FIELDS, FIELD_NAMES, OMICS_FIELDS, UNKNOWN, shown, known, coordinate } from "./model.mjs";
import { badge, btn, display, empty, esc, fieldLabel, go, icon, idAttrs, options, table, textBtn, timeLabel, valuesList, viewRecord } from "./ui.mjs";
import { pathLength } from "./map.mjs";
import { renderFiles } from "./editor.mjs";
import { pointSamplingProgress, samplingSummary } from "./sampling.mjs";
import { buildFungiCatalog, renderFungiCatalog, renderPointSamples } from "./fungi.mjs";
import { renderParkReference } from "./park-reference.mjs";
import { renderResearchGoals, renderResearchPage, renderEnvironmentPage } from "./research.mjs";
import { strainSummary, renderStrainsPage } from "./strains.mjs";
import { outputSummary, renderOutputsPage, requirementLabel } from "./outputs.mjs";
import { renderSamplingProgress, renderSamplingReminder, samplingReminderSummary, pointProgressStatus } from "./core-progress.mjs";
import { renderReferenceLibrary } from "./reference-library.mjs";
import { renderParameterPage } from "./project-parameters.mjs";
import { renderLabelsPage } from "./labels.mjs";
import { renderStandardGallery, standardSummary } from "./standard-gallery.mjs";
import { renderMicrobeSamplingPage, microbeSamplingSummary, microbeGroupProgress, fungalPairingProgress } from "./microbe-sampling.mjs";
import { renderInventoryPage, inventoryLookup } from "./inventory.mjs";
import { renderTrainingPage } from "./training.mjs";

import { renderQuickSamplingPage, quickSamplingSummary, quickPhotosForSample } from "./quick-sampling.mjs";
import { renderInstrumentPage } from "./instrument-import.mjs";
import { renderGPSWaypointsPage } from "./gps-waypoints.mjs";

import { renderWeatherPage,renderWeatherSnippet } from "./weather-view.mjs";

export const NAV = [
  ["野外调查",[
    ["quick","快速采样","plus"],
    ["weather","历史气象数据","cloud"],
    ["progress","待采位点提醒","shield"],
    ["map","武夷山国家公园地图","map"]
  ]]
];
export const NAV_LINKS = NAV.flatMap(([,items])=>items);
const SPATIAL = ["region","elevationBand","vegetation","habitat","transect","plot","grid"];
const SAMPLE_ONLY = ["species","code","season","sampleType","replicate","sampleStatus","organismGroup","taxonCode","role","material","idStatus","dnaStatus","seqStatus"];
const COMMON = ["region","people","transect","plot","grid"];
const FILTERS = {
  task:[...COMMON,"surveyMethod","taskStatus"],
  point:[...SPATIAL,"seasonPlan","people","surveyMethod","reviewStatus"],
  sample:[...SPATIAL,"people",...SAMPLE_ONLY,"reviewStatus"],
  issue:["issueStatus","targetKind","reviewer"],
};
const PAGE_SIZE = 25;
const recordsOf = (ctx,kind) => kind==="point" ? (ctx.mapPoints || currentPlanPoints(ctx.rows)) : ctx.rows.filter(row=>row.kind===kind);
const recordName = row => shown(row?.data.code || row?.data.title);
const makeEdit = (label,kind,extra={}) => btn(label,"edit",{style:"primary",icon:"plus",attrs:{...idAttrs(kind),...extra}});
const makeExport = (label,kind) => btn(label,"export",{icon:"down",attrs:{"data-kind":kind}});
const quickCount = (x,total) => total ? Math.round(100*x/total) : 0;

function personValues(value) {
  return known(value) ? String(value).split(/[、，,；;\n]/).map(item=>item.trim()).filter(Boolean) : [UNKNOWN];
}

function optionValue(row,field,ctx) {
  if (row.kind==="sample" && [...SPATIAL,"lat","lng"].includes(field)) return ctx.find("point",row.data.pointId)?.data[field];
  if (field==="species") return [row.data.species,row.data.latin].filter(known).join(" · ");
  return row.data[field];
}

export function filtered(ctx,kind,filter = ctx.filters) {
  const fields = FILTERS[kind] || [];
  const needle = String(filter.q || "").trim().toLocaleLowerCase();
  const pointCode = kind==="point" && /^(g\d{3}|l[1-5]-\d{2})$/.test(needle);
  return recordsOf(ctx,kind).filter(row=>{
    if (filter.dateUnknown && known(row.data.date)) return false;
    if ((filter.dateStart || filter.dateEnd) && !known(row.data.date)) return false;
    if (filter.dateStart && row.data.date < filter.dateStart) return false;
    if (filter.dateEnd && row.data.date > filter.dateEnd) return false;
    if (fields.some(key=>filter[key] && (key==="people"?!personValues(row.data.people).includes(filter[key]):shown(optionValue(row,key,ctx))!==filter[key]))) return false;
    if (!needle) return true;
    if (pointCode) return [row.data.code,row.data.fungalCode].some(code=>code?.toLowerCase()===needle);
    const point = row.kind==="sample" ? ctx.find("point",row.data.pointId) : null;
    const searchable = [row.data,point?.data].filter(Boolean).flatMap(data=>Object.values(data).filter(x=>["string","number"].includes(typeof x)));
    return searchable.some(value=>String(value).toLocaleLowerCase().includes(needle));
  });
}

function selectFilter(ctx,kind,field) {
  const label = field==="code" && kind==="sample" ? "样品编号" : fieldLabel(kind,field);
  const values = new Set([UNKNOWN,...(OPTIONS[field] || []),...recordsOf(ctx,kind).flatMap(row=>field==="people"?personValues(row.data.people):[shown(optionValue(row,field,ctx))])]);
  if (ctx.filters[field]) values.add(ctx.filters[field]);
  const sorted = Array.from(values).filter(x=>x!==UNKNOWN).sort((a,b)=>a.localeCompare(b,"zh-CN",{numeric:true}));
  const list = [["","全部"],UNKNOWN,...sorted.map(x=>field==="targetKind"?[x,KIND_LABELS[x]||UNKNOWN]:x)];
  return '<label class="field"><span>'+esc(label)+'</span><select data-filter="'+field+'">'+options(list,ctx.filters[field]||"")+'</select></label>';
}

export function filterBar(ctx,kind) {
  const filters = FILTERS[kind];
  if (!filters) return "";
  const active = Object.values(ctx.filters).filter(Boolean).length;
  return '<section class="card filter-card" aria-label="筛选记录"><div class="filter-top"><label class="searchbox">'+icon("search")+'<input type="search" aria-label="搜索编号、地点或关键字" placeholder="搜索编号、地点或关键字" data-filter="q" value="'+esc(ctx.filters.q)+'"></label><div class="actions">'+
    '<button type="button" class="button" data-action="filters" aria-expanded="'+ctx.moreFilters+'">'+icon("filter")+'筛选'+(active ? " · "+active : "")+'</button>'+
    '<span id="filter-reset"'+(active?"":" hidden")+'>'+textBtn("清空筛选","reset-filters")+'</span></div></div>'+
    '<div class="filter-extra"'+(ctx.moreFilters?"":" hidden")+'>'+filters.map(key=>selectFilter(ctx,kind,key)).join("")+
    '<label class="field"><span>日期从</span><input data-filter="dateStart" type="date" value="'+esc(ctx.filters.dateStart)+'"></label><label class="field"><span>日期至</span><input data-filter="dateEnd" type="date" value="'+esc(ctx.filters.dateEnd)+'"></label><label class="inline filter-foot"><input type="checkbox" data-filter="dateUnknown"'+(ctx.filters.dateUnknown?" checked":"")+'><span>仅日期待核实</span></label></div></section>';
}

function head(title,copy,actions = "") {
  return '<div class="page-head"><div><h1>'+esc(title)+'</h1>'+(copy?'<p>'+esc(copy)+'</p>':"")+'</div><div class="actions">'+actions+'</div></div>';
}

function cardHead(title,copy = "",action = "") {
  return '<div class="card-head"><div><h2>'+esc(title)+'</h2>'+(copy?'<p>'+esc(copy)+'</p>':"")+'</div>'+action+'</div>';
}

function rowBadge(row,ctx) {
  const pending = ctx.queue.filter(op=>op.key===row.key);
  if (pending.some(op=>op.problem)) return badge("同步待核实","warn");
  return pending.length ? badge("待同步","info") : "";
}

const countCheck = task => CHECKS.filter(x=>["已确认","不适用"].includes(task?.data.checks?.[x.id]?.status)).length;

export function dashboard(ctx) {
  const tasks=recordsOf(ctx,"task"), points=recordsOf(ctx,"point"), samples=recordsOf(ctx,"sample"), issues=recordsOf(ctx,"issue");
  const done=tasks.filter(t=>t.data.taskStatus==="已完成").length;
  const unresolved=issues.filter(t=>t.data.issueStatus!=="已核实").length;
  const reviewed=samples.filter(t=>t.data.reviewStatus==="已通过").length;
  const located=points.filter(p=>coordinate(p.data)).length;
  const results=samples.filter(s=>s.data.seqStatus==="已回传").length;
  const named=samples.filter(s=>s.data.idStatus==="已确认").length;
  const attention=samples.length-reviewed+points.filter(p=>p.data.reviewStatus!=="已通过").length;
  const latestTask = tasks.find(t=>t.data.taskStatus==="调查中") || tasks.find(t=>t.data.taskStatus==="计划中") || tasks[0];
  const microbe=microbeSamplingSummary(ctx.rows),standards=standardSummary(ctx.rows,{queue:ctx.queue});
  const planned=samplingReminderSummary(ctx.rows);
  const metric = (title,n,copy,glyph,view,warn=false) =>
    '<button class="metric" type="button" data-action="go" data-view="'+view+'"><span class="metric-top"><span class="metric-icon'+(warn?" attention":"")+'">'+icon(glyph)+'</span>'+title+'</span><strong>'+n+'</strong><small>'+copy+'</small></button>';
  const progress = (label,number,total) => '<div class="progress-row"><span>'+label+'</span><div class="progress-track" role="progressbar" aria-label="'+label+'" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+quickCount(number,total)+'"><div class="progress-fill" style="width:'+quickCount(number,total)+'%"></div></div><span class="progress-count">'+number+' / '+total+'</span></div>';
  const recent = ctx.rows.filter(r=>["point","sample","transfer","issue"].includes(r.kind)).slice(0,6);
  const recCells = recent.map(row=>[badge(KIND_LABELS[row.kind],"info"),viewRecord(row,row.kind==="transfer"?"交接 · "+recordName(ctx.find("sample",row.data.sampleId)):undefined),display(row.data.people || row.data.reviewer || row.data.to),esc(timeLabel(row.updatedAt)),rowBadge(row,ctx) || badge("已同步")]);
  return '<section class="hero" aria-label="武夷山国家公园野外调查"><div class="content"><div class="context">'+icon("pin")+'武夷山国家公园</div><h1>野外调查与样品管理</h1><p>大型真菌及其他微生物资源调查</p><div class="actions">'+
    go("快速采样","quick","inverse","plus")+btn("绑定实体样品","edit",{style:"inverse",icon:"box",attrs:idAttrs("sample")})+btn("Excel 批量导入","excel-import",{style:"inverse",icon:"upload"})+go("真菌与地衣鉴定参照库","reference","inverse","lab")+go("国家公园地图","map","inverse","map")+
    '</div></div><span class="hero-credit">森林意象图</span></section>'+fieldProgress(ctx)+
    '<section class="metrics" aria-label="调查统计">'+metric("调查任务",tasks.length,"已完成 "+done+" 项","task","tasks")+metric("采样点",points.length,"已登记坐标 "+located+" 处","pin","points")+
    metric("样品总数",samples.length,"质控样 "+samples.filter(s=>["重复样","空白对照"].includes(s.data.role)).length+" 份","box","samples")+
    metric("待核查事项",unresolved,"另有 "+attention+" 条记录待审核","shield","review",true)+'</section>'+
    '<section class="sampling-goals card card-pad"><h2>独立采集目标</h2><div class="goal-grid"><div><b>正式标准物种 '+standards.completedSpecies+' / 400</b><p>含地衣；同一代表子实体恰好4张标准照片，已审核 '+standards.validPhotos+' / 1600 张。</p>'+go("标准照片采集","standards","small")+'</div><div><b>独立原始样品 '+microbe.independentOriginalCollected+' / 至少3600</b><p>已登记实际采集 '+microbe.collected+' 份；正式有效数量待验收规则确认。</p>'+go("九类样品与三重复","microbes","small")+'</div></div><p class="fine muted">163个计划位点采用新版WGS84坐标。九类样品无固定类别配额，按已建采样组核对三个独立生物学重复；真菌配对为三个实际子实体各取CAP/STI/MYC。标准图库与原始样品分别统计。</p><div class="actions">'+btn("创建三重复采样组","sampling-plan",{style:"small"})+go("查看未完成位点","progress","small")+'</div></section>'+renderResearchGoals(ctx.rows)+projectGoals(ctx)+
    (ctx.planWarning?'<p class="callout warn">'+esc(ctx.planWarning)+'</p>':'')+renderSamplingReminder(ctx)+
    '<div class="workspace-grid"><section class="card card-pad">'+cardHead("调查进度","已完成数量 / 已登记总量",go("统计与报告","reports","small","chart"))+
    progress("任务完成",done,tasks.length)+progress("样点坐标",located,points.length)+progress("物种鉴定",named,samples.length)+progress("测序回传",results,samples.length)+progress("样品审核",reviewed,samples.length)+
    '</section><section class="card card-pad">'+cardHead("进山准备",latestTask?recordName(latestTask)+" · "+countCheck(latestTask)+"/"+CHECKS.length+" 项已确认或不适用":"",latestTask?
      btn("检查清单","edit",{style:"small",attrs:{...idAttrs("task",latestTask.id),"data-mode":"checks"}}):go("野外任务","tasks","small","task"))+
    (latestTask?'<div class="ready-list">'+CHECK_GROUPS.map(([name,items],index)=>{
      const handled=items.filter((_,i)=>["已确认","不适用"].includes(latestTask.data.checks?.["c"+index+"_"+i]?.status)).length;
      return '<div class="ready-row">'+icon(handled===items.length?"check":"unchecked")+'<span>'+esc(name)+'</span>'+badge(handled===0?"待核实":handled+" / "+items.length,handled===items.length?"ok":undefined)+'</div>';
    }).join("")+'</div>':
      '<p class="mini-empty">先建调查任务，即可安排采样路线、联络和进山安全检查。</p><div class="pad-top">'+makeEdit("新建任务","task")+'</div>')+
    '</section><section class="card full">'+
    '<div class="table-head">'+cardHead("最近更新","",go("样品台账","samples","small"))+'</div>'+
    (recent.length?table(["类型","记录","登记人员","更新时间","同步状态"],recCells,"最近更新记录"):
      empty("等待第一条调查记录","开始录入后，最近更新的样点、样品与交接将在此显示。",go("查看样点与环境","points","small"),"pin"))+
    '</section></div>';
}

function projectGoals(ctx) {
  const strains=strainSummary(ctx.rows),outputs=outputSummary(ctx.rows);
  return '<section class="card card-pad project-goals"><h2>资源与成果交付</h2><div class="goal-grid"><div><b>菌株资料 '+strains.completeStrains+' / 5000</b><p>核心全基因组 '+strains.genomes+' / 80 · 异地双备份 '+strains.dualBackups+' / 80</p>'+go("菌株资源与证明","strains","small")+'</div><div><b>数据库 '+outputs.databases.count+' / 3 · 报告 '+outputs.reports.count+' / 5</b><p>图集图谱 '+outputs.atlases.count+' / 4 · 国家发明申请 '+outputs.patents.count+' / 3</p>'+go("成果与验收清单","outputs","small")+'</div><div><b>论文 '+outputs.papers.count+' / 3</b><p>中心第一或通讯单位 '+outputs.monitorPapers.count+' / 2 · 官方媒体 '+outputs.media.count+' / 1–2</p></div></div><p class="fine muted">按已登记实体、质控字段及证明材料核对；材料登记不替代成果内容的专家验收。</p></section>';
}
function fieldProgress(ctx) {
  const summary=quickSamplingSummary(ctx.rows),samples=ctx.rows.filter(row=>row.kind==="sample"&&!["作废","不适用"].includes(row.data.sampleLifeStatus)&&[row.data.sampleStatus,row.data.sampleLifeStatus].some(value=>["已采集","已入库","审核合格"].includes(value)));
  const hasReadings=sample=>ctx.rows.some(row=>row.kind==="instrumentReading"&&row.data.confirmationStatus==="已人工确认"&&readingApplies(row.data,sample.data,sample.id));
  const photos=samples.filter(sample=>quickPhotosForSample(ctx.rows,sample.id).length||sample.data.files?.some(file=>file.type.startsWith("image/"))).length;
  return '<section class="card card-pad pad-top"><div class="card-head"><div><h2>现场记录与待补资料</h2><p>已采 '+samples.length+' 份 · 已建组待采位置 '+summary.pendingSlots+' 个 · 待补位置 '+summary.gpsMissing+' 份</p></div>'+go("继续快速采样","quick","small")+'</div><p>样品照片已关联 '+photos+' / '+samples.length+'；关联已确认仪器读数 '+samples.filter(hasReadings).length+' / '+samples.length+'。共同读数通过原事件或采样组引用，不增加独立检测次数。必测项目与正式完整性标准尚未配置。</p><div class="actions">'+go("核对仪器资料","instruments","small")+go("队伍编号区间","labels","small")+btn("下载采样与检测Excel台账","field-export",{style:"small",icon:"down"})+'</div></section>';
}
function readingApplies(reading,data,id) {
  const keys=["pointId","eventId","samplingGroupId","samplingBodyId"];
  return !!(reading.sampleId===id||keys.some(key=>reading[key]))&&(!reading.sampleId||reading.sampleId===id)&&keys.every(key=>!reading[key]||reading[key]===data[key]);
}

function paged(ctx, rows, headers, item, caption, fallback) {
  if (!rows.length) return fallback;
  const pages = Math.ceil(rows.length/PAGE_SIZE);
  const page = Math.min(pages-1,ctx.page);
  const buttons = (page > 0 ? btn("上一页","page",{style:"small",attrs:{"data-page":page-1}}) : "")+
    (page < pages-1 ? btn("下一页","page",{style:"small",attrs:{"data-page":page+1}}) : "");
  return table(headers,rows.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE).map(item),caption)+
    '<div class="table-foot"><span>共 '+rows.length+' 条 · 第 '+(page+1)+' / '+pages+' 页</span><div class="actions">'+buttons+'</div></div>';
}

const noRows = (ctx,kind,title,copy) => Object.values(ctx.filters).some(Boolean)
  ? empty("无符合筛选条件的记录","可调整筛选条件，或清空筛选。",btn("清空筛选","reset-filters",{style:"small"}),"filter")
  : empty(title,copy,kind ? makeEdit("新建"+KIND_LABELS[kind],kind) : "",kind==="point"?"pin":kind==="task"?"task":"box");

function taskList(ctx) {
  return paged(ctx,filtered(ctx,"task"),["任务名称","调查区域 / 方式","计划日期","调查人员","任务状态","进山检查"],row=>{
    const d=row.data;
    return [viewRecord(row)+rowBadge(row,ctx),display(d.region)+"<small>"+display(d.surveyMethod)+"</small>",display(d.date)+(known(d.until)?"<small>至 "+display(d.until)+"</small>":""),display(d.people),badge(d.taskStatus),
      textBtn(countCheck(row)+"/"+CHECKS.length+" 项","edit",{...idAttrs("task",row.id),"data-mode":"checks"})];
  },"野外任务",noRows(ctx,"task","暂无野外任务","按调查区域、样线、样地或网格建立任务和路线。"));
}

function pointList(ctx) {
  return paged(ctx,filtered(ctx,"point"),["原样点编号","调查区域 / 生境","实际采集 / 登记状态","WGS84 经纬度","采样日期 / 人员","采样登记"],row=>{
    const d=row.data,p=pointProgressStatus(row,ctx.rows);
    return [viewRecord(row)+rowBadge(row,ctx)+(known(d.fungalCode)?"<small>真菌监测 "+display(d.fungalCode)+"</small>":""),display(d.region)+"<small>"+display(d.habitat)+"</small>",p.actualSamples+" 份已采集<small>"+esc(p.status)+"</small>",coordinate(d)?textBtn(d.lat.toFixed(6)+", "+d.lng.toFixed(6),"map-point",idAttrs("point",row.id)):display(null),display(d.date)+"<small>"+display(d.people)+"</small>",btn("创建三重复组","sampling-plan",{style:"small",attrs:{"data-id":row.id}})];
  },"样点与环境",noRows(ctx,"point","暂无采样点","录入两步路坐标、环境因子和现场照片。可核对坐标或手工填入坐标。"));
}

function sampleList(ctx,lab = false) {
  const rows=filtered(ctx,"sample").sort((a,b)=>String(a.data.code||"").localeCompare(String(b.data.code||""),"zh-CN",{numeric:true}));
  return paged(ctx,rows,lab?
    ["样品编号","物种 / 学名","鉴定状态","DNA 提取","测序进度","操作"]:
    ["样品编号 / 季节","采样位点 / 调查区域","采样类型 / 重复","物种 / 材料","采集状态","保存位置"],row=>{
    const d=row.data;
    const point=ctx.find("point",d.pointId);
    return lab ?
      [viewRecord(row)+rowBadge(row,ctx),display(d.species)+"<small>"+display(d.latin)+"</small>",badge(d.idStatus),badge(d.dnaStatus),badge(d.seqStatus),textBtn("记录进度","edit",{...idAttrs("sample",row.id),"data-mode":"lab"})] :
      [viewRecord(row)+rowBadge(row,ctx)+"<small>流水 "+(Number.isSafeInteger(d.serial)?String(d.serial).padStart(4,"0"):"待绑定")+" · "+display(d.season)+"</small>",viewRecord(point)+"<small>"+display(point?.data.region)+"</small>",display(d.sampleType)+"<small>重复 "+display(d.replicate)+" · "+display(d.role)+"</small>",display(d.species)+"<small>"+display(d.material)+"</small>",badge(d.sampleStatus),display(d.storage)];
  },lab?"鉴定与测序":"样品台账",noRows(ctx,lab?null:"sample",lab?"暂无鉴定与测序记录":"暂无样品记录",lab?"登记样品后，可在这里录入鉴定、DNA 提取和测序进度。":"用样点、同源组号和对应样品关联菌盖、菌柄、菌际及土壤。"));
}

export function eventTimeline(ctx,kind,id) {
  const durable = new Set(ctx.events.map(event=>event.operation));
  return [...ctx.events,...ctx.queue.filter(op=>!durable.has(op.operation)).map(op=>({...op,actor:"本机待同步",revision:op.base+1}))]
    .filter(event=>(!kind||event.kind===kind)&&(!id||event.id===id))
    .sort((a,b)=>(b.at||"").localeCompare(a.at||"")||(b.seq||0)-(a.seq||0));
}

function correctionDetail(event) {
  if (!event.correction?.length) return "";
  return '<details class="audit-correction"><summary>查看补正前后</summary><dl>'+event.correction.map(([key,old,value])=>
    '<dt>'+esc(FIELD_NAMES[key]||key)+'</dt><dd><b>补正前</b> '+esc(old)+'</dd><dd><b>补正后</b> '+esc(value)+'</dd>'
  ).join("")+'</dl></details>';
}

function reviewList(ctx) {
  if (ctx.qaMode==="records") {
    const records = [...filtered(ctx,"sample"),...filtered(ctx,"point")].filter(row=>row.data.reviewStatus!=="已通过");
    return paged(ctx,records,["记录","类型","审核状态","核查人","操作"],row=>[
      viewRecord(row)+rowBadge(row,ctx),badge(KIND_LABELS[row.kind],"info"),badge(row.data.reviewStatus),display(row.data.reviewer),
      '<div class="actions">'+textBtn("登记审核","edit",{...idAttrs(row.kind,row.id),"data-mode":"review"})+textBtn("数据补正","edit",{...idAttrs(row.kind,row.id),"data-mode":"correction"})+'</div>'
    ],"待审核的数据",empty("暂无待审核数据","待审核的样点和样品将在这里显示。",go("样品台账","samples","small"),"shield"));
  }
  if (ctx.qaMode==="log") {
    const events = eventTimeline(ctx);
    return paged(ctx,events,["操作时间","记录","操作","人员","说明"],event=>{
      const row=ctx.find(event.kind,event.id);
      return [esc(timeLabel(event.at)),viewRecord(row,row?KIND_LABELS[event.kind]+" · "+recordName(row):undefined),badge(event.action,"info"),display(event.actor),
        display(event.note)+(event.changes.length?"<small>"+esc(event.changes.map(key=>FIELD_NAMES[key]||key).join("、"))+"</small>":"")+correctionDetail(event)];
    },"核查与补正日志",empty("暂无核查日志","保存记录、审核、补正及核查事项的变更会在这里留痕。","","shield"));
  }
  return paged(ctx,filtered(ctx,"issue"),["核查事项","关联记录","核查状态","核查人","核查日期","操作"],row=>{
    const d=row.data;
    return [viewRecord(row)+rowBadge(row,ctx),viewRecord(ctx.find(d.targetKind,d.targetId)),badge(d.issueStatus),display(d.reviewer),display(d.date),textBtn("填写核查","edit",idAttrs("issue",row.id))];
  },"核查事项",noRows(ctx,"issue","暂无核查事项","可登记缺失信息、疑似重复编号、鉴定分歧或证据缺项。"));
}

// One projection drives every visible pin, the side list, selected card,
// filter options and bounds. Never append a point from an unfiltered lookup.
function mapProjection(ctx) {
  const catalog=mapCatalog(ctx);
  const points=filtered({...ctx,mapPoints:catalog.chosen},"point",ctx.filters||{});
  const ids=new Set(points.map(row=>row.id)),limited=Object.values(ctx.filters||{}).some(Boolean);
  const observations=catalog.active.filter(row=>["standardBody","samplingBody","gpsWaypoint"].includes(row.kind)
    && (!limited||ids.has(row.data.pointId)));
  const markers=[...points,...observations];
  return {catalog,points,markers,selected:markers.find(r=>r.id===ctx.selectedPoint)};
}
export function mapRecordRows(ctx) {
  return mapProjection(ctx).markers;
}
function renderMapBox(ctx,points,layer) {
  const count=points.filter(p=>coordinate(p.data)).length;
  const outside = ctx.selectedTrack || ctx.trackDraft?.segments?.length;
  return '<div class="map-container" id="field-map"><div class="tile-layer" aria-hidden="true"></div><canvas tabindex="0" aria-label="WGS84 采样点与轨迹地图。方向键平移，加减号缩放。"></canvas><div class="pin-layer"></div><div class="map-tools">'+
    '<button type="button" class="icon-button" data-zoom-in aria-label="放大">'+icon("plus")+'</button><button type="button" class="icon-button" data-zoom-out aria-label="缩小">'+icon("minus")+'</button><button type="button" class="icon-button" data-fit aria-label="适配全部点和轨迹">'+icon("target")+'</button><button type="button" class="button small" data-park-fit>查看全园</button></div>'+
    ((!count && !outside) ? '<div class="map-hint">未找到匹配的位点，请调整筛选条件</div>':"")+
    '<div class="map-legend"><span>WGS84</span><span>'+count+(layer==="added"?' 个现场新增点':' 个计划定位点')+'</span>'+(ctx.reverse?"<span>返航视图</span>":"")+'<span data-tile-warning hidden>在线底图不可用</span></div>'+
    (ctx.onlineLayer&&navigator.onLine?'<a class="map-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>':"")+'</div>';
}

function mapPage(ctx) {
  const row=ctx.find("track",ctx.selectedTrack);
  const segments=row?.data.segments || [];
  const {catalog,points,selected}=mapProjection(ctx);
  const tracks=recordsOf(ctx,"track");
  const preview = ctx.trackDraft?.segments?.flat().length || 0;
  const point=selected?.kind==="point"?selected:null,body=selected?.kind==="standardBody"?selected:null;
  const actual=["gpsWaypoint","samplingBody"].includes(selected?.kind)?selected:null;
  return head("武夷山国家公园地图","按网格或样线选择位点，查看坐标、接驳信息、样品和照片。",
    btn("导出全部计划点 KML","bulu-export",{style:"primary",icon:"down",attrs:{"data-format":"kml","data-layer":""}}))+
    '<div class="stack">'+filterBar({...ctx,mapPoints:catalog.chosen},"point")+
    (preview?'<div class="callout">本机轨迹草稿 · '+preview+' 点 · '+textBtn("保存草稿为轨迹","track-save")+'</div>':"")+
    '<div class="map-split"><section class="card card-pad">'+cardHead("样点与路线",ctx.onlineLayer&&navigator.onLine?"在线参考底图 · WGS 84":"离线经纬网 · WGS 84",
      btn(ctx.onlineLayer?"切换离线经纬网":"加载在线底图","toggle-map",{style:"small",icon:"layers"}))+
    renderMapGroups(catalog)+renderMapBox(ctx,points,catalog.layer)+
    '<p class="map-reading">样线按点号排列，实际路线请以实测轨迹和保护站核实结果为准。</p>'+
    '<details class="map-key"><summary>查看图例</summary><p>灰色为未开始，橙色为进行中，绿色为已登记待核，红圈为边界待核。蓝色表示实际航点或采样子实体，紫色表示标准照片子实体。</p></details>'+
    (point?renderMapPoint(point,ctx):"")+
    '</section><div class="stack">'+renderStepMap(catalog.layer)+
    (tracks.length?'<section class="card card-pad">'+cardHead("已保存的轨迹",tracks.length+" 条")+
    '<label class="field"><span>选择轨迹</span><select class="select-flat" data-change="track-select">'+options([["","选择轨迹"],...tracks.map(r=>[r.id,recordName(r)])],ctx.selectedTrack||"")+'</select></label>'+
    (row?'<div class="summary-block pad-top"><h3>'+esc(recordName(row))+'</h3><p class="fine muted">'+segments.length+' 段 · '+segments.flat().length+' 点 · '+display(row.data.trackPurpose)+' · '+(pathLength(segments)/1000).toFixed(2)+' km</p>'+
      '<p class="fine muted">返航备注 '+display(row.data.returnNotes)+'</p>'+
      '<div class="actions">'+btn(ctx.reverse?"查看正向轨迹":"查看返航顺序","track-reverse",{style:"small subtle",icon:"trail"})+
      btn(ctx.reverse?"导出返航 GPX":"导出 GPX","track-export",{style:"small",icon:"down"})+textBtn("编辑轨迹信息","edit",idAttrs("track",row.id))+'</div></div>':
      '<p class="mini-empty">可查看已导入的轨迹。实地导航和返航请使用两步路。</p>')+
    '</section>':"")+'<section class="card card-pad">'+cardHead("样点定位",points.length+" 条筛选结果")+
    (actual?renderActualMapPosition(actual,ctx):body?renderStandardMapBody(body,ctx):point?renderPointSamples(point,ctx):'<p class="fine muted">在地图或下方列表选择位点，即可查看对应样品与真菌照片。</p>')+
    (points.length?'<div class="map-list pad-top">'+points.map(p=>'<button type="button" class="'+(p.id===ctx.selectedPoint?"active":"")+'" data-action="map-focus" data-id="'+p.id+'"><b>'+esc(planPointName(p))+'</b><span>'+esc(coordinate(p.data)?p.data.lat.toFixed(5)+", "+p.data.lng.toFixed(5):UNKNOWN)+'</span></button>').join("")+"</div>":'<p class="mini-empty">没有匹配的位点，请调整筛选条件。</p>')+
    '</section></div></div>'+renderPlanSource()+renderParkReference()+'</div>';
}

function renderStandardMapBody(body,ctx) {
  const species=ctx.find("standardSpecies",body.data.speciesId),photos=recordsOf(ctx,"standardPhoto").filter(row=>row.data.bodyId===body.id && row.data.photoStatus!=="停用");
  return '<section class="summary-block"><h3>标准图库子实体实际位置</h3><p>'+display(species?.data.species||species?.data.acceptedName)+' · '+display(body.data.code)+'</p><p>'+display(body.data.date)+' · '+display(body.data.people)+'</p><p>实际WGS84：'+display(body.data.lat)+', '+display(body.data.lng)+' · 海拔 '+display(body.data.elevation)+' m</p><div class="reference-images">'+photos.map(photo=>'<figure class="reference-image">'+(photo.data.files||[]).map(file=>'<img data-photo-id="'+esc(file.id)+'" alt="'+esc(photo.data.photoRole)+'" loading="lazy">').join("")+'<figcaption>'+display(photo.data.photoRole)+' · '+display(photo.data.photoStatus)+'</figcaption></figure>').join("")+'</div>'+'</section>';
}
function renderActualMapPosition(position,ctx) {
  const gps=position.kind==="gpsWaypoint",eventIds=new Set(recordsOf(ctx,"samplingEvent").filter(row=>row.data.gpsWaypointId===position.id).map(row=>row.id));
  const samples=recordsOf(ctx,"sample").filter(row=>gps?!coordinate(ctx.find("samplingBody",row.data.samplingBodyId)?.data)&&(row.data.gpsWaypointId===position.id||!row.data.gpsWaypointId&&eventIds.has(row.data.eventId)):row.data.samplingBodyId===position.id),sampleIds=new Set(samples.map(row=>row.id)),slotIds=new Set(samples.map(row=>row.data.samplingSlotId).filter(Boolean));
  const photos=recordsOf(ctx,"fieldPhoto").filter(row=>sampleIds.has(row.data.sampleId)||slotIds.has(row.data.samplingSlotId)||!gps&&row.data.samplingBodyId===position.id||gps&&eventIds.has(row.data.eventId)&&!["samplingGroupId","pairingGroupId","samplingBodyId","samplingSlotId","sampleId"].some(key=>row.data[key]));
  return '<section class="summary-block"><h3>'+ (gps?"实采位置":"实际采样子实体位置")+'</h3><p>'+display(position.data.waypointName||position.data.code)+' · '+display(position.data.positionSource||position.data.bodyStatus)+' · '+display(position.data.matchStatus)+'</p><p>WGS84：'+display(position.data.lat)+', '+display(position.data.lng)+' · 海拔 '+display(position.data.elevation)+' m</p><p>'+viewRecord(ctx.find("point",position.data.pointId))+'</p><p>'+samples.map(row=>viewRecord(row)).join(" · ")+'</p><div class="reference-images">'+photos.map(photo=>'<figure class="reference-image">'+photo.data.files.map(file=>'<img data-photo-id="'+esc(file.id)+'" alt="'+esc(photo.data.photoCategory)+'" loading="lazy">').join("")+'<figcaption>'+display(photo.data.photoCategory)+'</figcaption></figure>').join("")+'</div><p class="fine muted">仅显示引用本实际位置的样品及其照片；公共环境照片按事件关联。</p>'+btn("查看原始位置记录","detail",{style:"small",attrs:idAttrs(position.kind,position.id)})+'</section>';
}

function fieldValue(row,key,ctx) {
  const val = row.data[key];
  if (key==="requirement") return display(requirementLabel(val));
  if (RELATIONS[key]) return viewRecord(ctx.find(RELATIONS[key],val));
  if (key==="targetId") return viewRecord(ctx.find(row.data.targetKind,val));
  if (key==="targetKind") return display(KIND_LABELS[val]);
  if (DATETIMES.has(key)) return esc(timeLabel(val));
  if (OPTIONS[key]) return badge(val);
  if(val&&typeof val==="object")return '<pre class="report-text">'+esc(JSON.stringify(val,null,2))+'</pre>';
  return display(val);
}

function sectionData(title,row,keys,ctx) {
  return '<section class="summary-block"><h3>'+title+'</h3>'+valuesList(keys.map(key=>[fieldLabel(row.kind,key),fieldValue(row,key,ctx)]))+'</section>';
}

function chainSection(title,items,fallback) {
  return '<section class="summary-block"><h3>'+title+'</h3>'+(items.length?'<ul class="chain">'+items.map(item=>'<li>'+icon(item.icon)+'<span>'+item.html+'</span>'+(item.label?badge(item.label):"")+'</li>').join("")+'</ul>':'<p class="fine muted">'+fallback+'</p>')+'</section>';
}

const sampleCore = ["serial","labelId","code","pointId","eventId","samplingSlotId","gpsWaypointId","pendingWaypointName","season","sampleType","sampleTypeCode","replicate","samplingGroupId","pairingGroupId","samplingBodyId","originalClass","sampleLifeStatus","independenceBasis","sampleStatus","date","people","samplingTeam","material","substrate","microhabitat","depthCm","role","batch","groupCode","relatedId","storage","preservation","reviewStatus","reviewer","notes"];
const sampleLab = ["organismGroup","taxonCode","species","latin","idStatus","identifier","idDate","idBasis","dnaStatus","extractId","extractDate","seqStatus","seqId","seqDate"];
const pointCore = ["code","pointClass","sourceRole","fungalCode","boundaryStatus","pesticideScope","seasonPlan","date","people","region","elevationBand","vegetation","habitat","surveyMethod","transect","plot","grid"];
const pointGeo = ["lat","lng","accuracy","coordSource","fixTime","elevation","closure","coverage","airTemp","humidity","soilTemp","soilMoisture","ph","substrate","measures","reviewStatus","reviewer","notes"];

function pointSamplingDetail(point,ctx) {
  const p=pointProgressStatus(point,ctx.rows),groups=[...p.groups.map(group=>[viewRecord(group.group),group.collected+" / "+group.slots.length,group.missing]),...p.pairs.map(pair=>[viewRecord(pair.pair),pair.collected+" / "+pair.target,pair.missing])];
  return '<section class="summary-block"><h3>当前实际采样组</h3><p>'+p.actualSamples+'份实际采集。正式验收口径待确认。</p>'+(groups.length?table(["采样组","已采重复","待补项"],groups,"本位点实际采样组"):'<p class="fine muted">尚未建立三重复或真菌配对组，不推算每点固定样品配额。</p>')+'</section>';
}

function samplingMatrix(point,ctx) {
  const progress=pointSamplingProgress(point,ctx.rows);
  if (!progress.hasPlan) return '<section class="summary-block"><h3>历史七类干湿季采样矩阵</h3><p>尚未设置本位点的七类样品。请先填写实际类型，系统再分别核对每季的三个重复。</p>'+btn("查看历史七类计划","legacy-sampling-plan",{style:"small",attrs:{"data-id":point.id}})+'</section>';
  return '<section class="summary-block"><h3>历史七类干湿季采样矩阵</h3>'+progress.seasons.map(season=>'<h4>'+esc(season.season)+' · 已采集 '+season.collected+' / 21</h4>'+table(["采样类型","重复 1","重复 2","重复 3"],season.types.map(type=>[esc(type.name),...type.slots.map(slot=>slot.records.length?slot.records.map(row=>viewRecord(row,"编号 "+row.data.code)+" "+badge(row.data.sampleStatus)).join("<br>"):badge("未登记","warn"))]),season.season+"七类样品与重复")).join("")+
    (progress.unassigned.length?'<p class="callout warn">另有 '+progress.unassigned.length+' 份样品的季节、类型或重复尚未归入矩阵，请逐条核对。</p>':'')+'</section>';
}
function sampleFieldContext(sample,ctx) {
  const data=sample.data,event=ctx.find("samplingEvent",data.eventId),gps=ctx.find("gpsWaypoint",data.gpsWaypointId||event?.data.gpsWaypointId),photos=quickPhotosForSample(ctx.rows,sample.id),readings=recordsOf(ctx,"instrumentReading").filter(row=>readingApplies(row.data,data,sample.id));
  return (event?sectionData("本次公共生境（引用事件原记录）",event,["code","startedAt","endedAt","eventStatus","people","samplingTeam","weather","habitat","vegetation","dominantTrees","canopyPercent","vegetationCoverPercent","slopeDegrees","slopeAspect","disturbance","pendingWaypointName"],ctx):"")+
    (gps?sectionData("关联实采位置",gps,["waypointName","lat","lng","elevation","coordinateSystem","fixTime","accuracy"],ctx):'<p class="fine muted">实采位置尚未关联。计划位点坐标不替代本次采样位置。</p>')+
    '<section class="summary-block"><h3>本样品现场照片</h3>'+(photos.length?'<div class="reference-images">'+photos.map(photo=>'<figure class="reference-image">'+photo.data.files.map(file=>'<img data-photo-id="'+esc(file.id)+'" alt="'+esc(photo.data.photoCategory)+'" loading="lazy">').join("")+'<figcaption>'+esc(photo.data.photoCategory)+' · '+viewRecord(photo)+'</figcaption></figure>').join("")+'</div>':'<p class="fine muted">尚未关联独立样品照片，可在快速采样页补充。</p>')+'</section>'+
    chainSection("仪器原始读数与共享口径",readings.map(reading=>({icon:"note",html:viewRecord(reading,reading.data.parameterLabel+" · "+(reading.data.value??reading.data.rawValue)+" "+reading.data.unit)+"<small>"+esc(reading.data.sharing)+" · "+esc(reading.data.confirmationStatus)+" · "+esc(reading.data.measurementKind)+"</small>",label:reading.data.sampleId?"样品关联":reading.data.samplingBodyId?"独立单元关联":reading.data.samplingGroupId?"采样组引用":"公共事件或位点引用"})),"尚无关联仪器读数；是否必测待项目规则确认。");
}

export function detailView(row,ctx) {
  const {kind,id,data:d} = row;
  const readOnly=["fieldPhoto","samplingSlot","gpsImportBatch"].includes(kind)||kind==="samplingEvent"&&d.eventStatus!=="进行中";
  let actions = (readOnly?"":btn(kind==="samplingEvent"?"继续此采样事件":"编辑","edit",{icon:"edit",attrs:idAttrs(kind,id)}))+btn("修改前后记录","record-history",{attrs:idAttrs(kind,id)});
  let content = "";
  const linked = (child,caption) => ({ icon:"box",html:viewRecord(child,caption),label:child.data.material });
  if (kind==="sample") {
    const point=ctx.find("point",d.pointId);
    const related=recordsOf(ctx,"sample").filter(r=>r.id!==id&&(r.id===d.relatedId||r.data.relatedId===id||
      (known(d.groupCode)&&d.groupCode===r.data.groupCode&&known(d.pointId)&&d.pointId===r.data.pointId)));
    const event=ctx.find("samplingEvent",d.eventId),gps=ctx.find("gpsWaypoint",d.gpsWaypointId||event?.data.gpsWaypointId),body=ctx.find("samplingBody",d.samplingBodyId),actualPosition=coordinate(body?.data)?body:coordinate(gps?.data)?gps:point;
    if (!isPreviousPlan(point) && coordinate(actualPosition?.data)) actions+=btn(actualPosition===point?"查看计划采样点":"照片与样品的实际地图位置","map-point",{icon:"map",attrs:{"data-id":actualPosition.id}});
    content=sectionData("样品信息",row,sampleCore,ctx)+sampleFieldContext(row,ctx)+
      (point?sectionData("样点空间信息",point,SPATIAL,ctx):"")+
      chainSection("关联采样记录",related.map(r=>linked(r,recordName(r)+" · "+shown(r.data.role))),"暂无关联采样记录。");
  } else if (kind==="point") {
    if (!isPreviousPlan(row)) actions+=btn("快速采样","sampling-plan",{icon:"plus",attrs:{"data-id":id}})+
      (coordinate(d)?btn("在地图查看","map-point",{icon:"map",attrs:{"data-id":id}}):"");
    content=sectionData("样点信息",row,pointCore,ctx)+pointSamplingDetail(row,ctx)+sectionData("坐标与环境",row,pointGeo,ctx)+
      chainSection("采样点关联样品",recordsOf(ctx,"sample").filter(r=>r.data.pointId===id).map(r=>linked(r,recordName(r))),"关联样品待核实。");
  } else if (kind==="task") {
    const tracks=recordsOf(ctx,"track").filter(r=>r.data.taskId===id);
    actions+=btn("进山检查","edit",{icon:"shield",attrs:{...idAttrs(kind,id),"data-mode":"checks"}})+btn("登记关联样点","edit",{icon:"pin",attrs:{"data-kind":"point","data-link":id}});
    content=sectionData("任务和路线",row,FIELDS.task.filter(key=>!["files","checks"].includes(key)),ctx)+
      '<section class="summary-block"><h3>进山检查 · '+countCheck(row)+' / '+CHECKS.length+' 项</h3>'+
      CHECK_GROUPS.map(([name,labels],g)=>'<details class="check-section"><summary>'+esc(name)+'</summary><div class="check-items">'+
        labels.map((label,i)=>'<div class="ready-row">'+icon("check")+'<span>'+esc(label)+(d.checks?.["c"+g+"_"+i]?.note?" · "+display(d.checks["c"+g+"_"+i].note):"")+'</span>'+badge(d.checks?.["c"+g+"_"+i]?.status)+'</div>').join("")+'</div></details>').join("")+
      '</section>'+
      chainSection("任务样点与轨迹",[
        ...recordsOf(ctx,"point").filter(r=>r.data.taskId===id).map(r=>({icon:"pin",html:viewRecord(r)})),
        ...tracks.map(r=>({icon:"trail",html:textBtn(recordName(r),"map-track",idAttrs("track",r.id))}))
      ],"关联样点与轨迹待核实。");
  } else if (kind==="track") {
    actions+=btn("查看地图","map-track",{icon:"map",attrs:idAttrs(kind,id)});
    content=sectionData("轨迹信息",row,FIELDS.track.filter(key=>!["segments","taskId"].includes(key)),ctx);
  } else {
    content=sectionData(kind==="transfer"?"交接详情":kind==="referenceReview"?"参照资料复核":"核查记录",row,FIELDS[kind].filter(key=>key!=="files"),ctx);
  }
  if (FIELDS[kind].includes("files")) content+='<section class="summary-block"><h3>照片与证据附件</h3><div class="file-list">'+renderFiles(d.files || [],false)+'</div></section>';
  const timeline=eventTimeline(ctx,kind,id);
  content+=chainSection("变更与核查日志",timeline.map(event=>({
    icon:event.action.includes("补正")?"edit":"clock",
    html:esc(timeLabel(event.at))+" · "+esc(event.action)+" · "+display(event.actor)+
      (known(event.note)?"<br><small>"+display(event.note)+"</small>":"")+
      (event.changes.length?"<br><small>"+esc(event.changes.map(key=>FIELD_NAMES[key]||key).join("、"))+"</small>":"")+correctionDetail(event)
  })),"日志待同步。");
  return '<div class="modal-body"><div class="pills">'+badge(KIND_LABELS[kind],"info")+rowBadge(row,ctx)+'<span class="fine muted">更新于 '+esc(timeLabel(row.updatedAt))+'</span></div>'+
    '<div class="actions">'+actions+'</div>'+content+(["point","sample","samplingEvent"].includes(kind)?renderWeatherSnippet(ctx,kind,row.id):"")+'</div>';
}

function breakdown(rows,field,ctx) {
  const map=new Map();
  for (const row of rows) {
    const value=shown(optionValue(row,field,ctx));
    map.set(value,(map.get(value)||0)+1);
  }
  return [...map].sort((a,b)=>b[1]-a[1] || a[0].localeCompare(b[0],"zh-CN"));
}
const synopsis = (rows,field,ctx) => breakdown(rows,field,ctx).map(([v,n])=>v+"（"+n+"）").join("、") || UNKNOWN;
export function reportDataset(ctx) {
  const samples=filtered(ctx,"sample");
  const allPointFilters=Object.fromEntries(Object.entries(ctx.filters).filter(([key])=>!SAMPLE_ONLY.includes(key)));
  let points=filtered(ctx,"point",allPointFilters);
  if (SAMPLE_ONLY.some(key=>ctx.filters[key])) {
    const ids=new Set(samples.map(row=>row.data.pointId));
    points=points.filter(row=>ids.has(row.id));
  }
  const taskIds=new Set(points.map(row=>row.data.taskId).filter(known));
  const matchedData=Object.values(ctx.filters).some(Boolean);
  const tasks=matchedData?recordsOf(ctx,"task").filter(row=>taskIds.has(row.id)):recordsOf(ctx,"task");
  const sampleIds=new Set(samples.map(row=>row.id));
  const pointIds=new Set(points.map(row=>row.id));
  const transfers=recordsOf(ctx,"transfer").filter(row=>!matchedData || sampleIds.has(row.data.sampleId));
  const issues=recordsOf(ctx,"issue").filter(row=>!matchedData || (row.data.targetKind==="sample"&&sampleIds.has(row.data.targetId)) || (row.data.targetKind==="point"&&pointIds.has(row.data.targetId)) || (row.data.targetKind==="task"&&taskIds.has(row.data.targetId)));
  return { points,samples,tasks,transfers,issues };
}

export function reportText(ctx) {
  const {points,samples,tasks,transfers,issues}=reportDataset(ctx);
  const dates=[...points,...samples].map(r=>r.data.date).filter(known).sort();
  const date=dates.length ? (dates[0]===dates.at(-1)?dates[0]:dates[0]+"至"+dates.at(-1)) : UNKNOWN;
  const approved = samples.filter(r=>r.data.reviewStatus==="已通过").length;
  const confirmed = samples.filter(r=>r.data.idStatus==="已确认").length;
  const knownSpecies = [...new Set(samples.filter(r=>r.data.idStatus==="已确认").map(r=>known(r.data.latin)?r.data.latin:r.data.species).filter(known))];
  const repeats=samples.filter(r=>r.data.role==="重复样").length, blanks=samples.filter(r=>r.data.role==="空白对照").length;
  const location=points.filter(r=>coordinate(r.data)).length;
  const closed=tasks.filter(r=>r.data.taskStatus==="已完成").length;
  const fixes=issues.filter(r=>r.data.issueStatus==="已核实").length;
  const intro=points.length||samples.length
    ? "根据当前台账及筛选条件，本批次已登记 "+points.length+" 个采样点、"+samples.length+" 份样品。已登记采样日期为"+date+"。"
    : "当前筛选范围内暂无已登记的采样点和样品，调查时段及实施情况待核实。";
  const scope = Object.values(ctx.filters).some(Boolean) ? Object.entries(ctx.filters).filter(([,v])=>v).map(([key,v])=>
    key==="dateUnknown"?"仅日期待核实":(({"q":"关键词","dateStart":"起始日期","dateEnd":"截至日期","code":"样品编号"})[key]||FIELD_NAMES[key]||key)+"为"+v
  ).join("，") : "全部已登记记录";
  return [
    "武夷山国家公园大型真菌及其他微生物资源调查台账汇总",
    "统计范围为"+scope+"。",
    "一、调查进展\n"+intro+"当前范围关联野外任务 "+tasks.length+" 项，其中已登记完成 "+closed+" 项。"+location+" 个采样点已登记 WGS84 坐标。调查区域及点数为"+synopsis(points,"region",ctx)+"，调查方式及点数为"+synopsis(points,"surveyMethod",ctx)+"。\n按已登记样点计，海拔梯度为"+synopsis(points,"elevationBand",ctx)+"，植被类型为"+synopsis(points,"vegetation",ctx)+"，典型生境为"+synopsis(points,"habitat",ctx)+"。",
    "二、样品与质控\n样品材料及份数为"+synopsis(samples,"material",ctx)+"。其中，已登记重复样 "+repeats+" 份、空白对照 "+blanks+" 份，交接 "+transfers.length+" 次。样品保存位置、同源组及交接详情见样品台账。",
    "三、鉴定、提取与测序\n已登记鉴定确认样品 "+confirmed+" 份。已确认样品中登记的物种名称为"+(knownSpecies.join("、")||UNKNOWN)+"。DNA 提取进度及份数为"+synopsis(samples,"dnaStatus",ctx)+"，测序进度及份数为"+synopsis(samples,"seqStatus",ctx)+"。",
    "四、数据审核与核查\n已通过数据审核的样品 "+approved+" 份，其余 "+(samples.length-approved)+" 份处于其他审核状态或待核实。核查事项共 "+issues.length+" 项，其中已核实 "+fixes+" 项。未填或无法确认的信息统一列为“待核实”。"
  ].join("\n\n");
}

function statCard(title,rows,field,ctx) {
  const items=breakdown(rows,field,ctx);
  return '<section class="card card-pad"><h3>'+title+'</h3><div class="stat-list">'+(items.length?items.map(([key,n])=>'<div><span>'+esc(key)+'</span><b>'+n+'</b></div>').join(""):'<span class="fine muted">暂无已登记数据</span>')+'</div></section>';
}

function reportContent(ctx) {
  const {points,samples,tasks,transfers,issues}=reportDataset(ctx);
  return '<div class="stat-grid">'+statCard("样点 · 调查区域",points,"region",ctx)+statCard("样点 · 海拔梯度",points,"elevationBand",ctx)+statCard("样点 · 植被类型",points,"vegetation",ctx)+
    statCard("样点 · 典型生境",points,"habitat",ctx)+statCard("样品 · 材料与组织",samples,"material",ctx)+statCard("样品 · 质控类型",samples,"role",ctx)+
    statCard("样品 · 鉴定状态",samples,"idStatus",ctx)+statCard("样品 · DNA 提取",samples,"dnaStatus",ctx)+statCard("样品 · 测序进度",samples,"seqStatus",ctx)+
    '</div><section class="card card-pad">'+cardHead("调查报告表述","根据当前筛选下的已登记记录自动更新。",
    '<div class="actions">'+btn("复制正文","copy-report",{style:"small"})+btn("下载报告","report-download",{style:"small",icon:"down"})+'</div>')+
    '<article class="report-text" id="report-text">'+esc(reportText(ctx))+'</article></section>'+
    '<section class="card card-pad">'+cardHead("导出调查表","CSV 使用 UTF-8 编码，可用 WPS 或 Excel 打开。")+'<div class="actions">'+btn("下载账号台账备份","ledger-backup")+
    makeExport("任务 "+tasks.length,"task")+makeExport("样点 "+points.length,"point")+makeExport("样品 "+samples.length,"sample")+makeExport("交接 "+transfers.length,"transfer")+makeExport("核查事项 "+issues.length,"issue")+makeExport("环境测定 "+recordsOf(ctx,"measurement").length,"measurement")+makeExport("菌株 "+recordsOf(ctx,"strain").length,"strain")+makeExport("成果 "+recordsOf(ctx,"deliverable").length,"deliverable")+makeExport("变更日志","log")+'</div></section>';
}

export function exportTable(ctx,kind) {
  const report = reportDataset(ctx);
  const lists = { task:report.tasks,point:report.points,sample:report.samples,transfer:report.transfers,issue:report.issues };
  for (const type of Object.keys(FIELDS)) if(!lists[type])lists[type]=recordsOf(ctx,type);
  if (ctx.view!=="reports") {
    for (const k of ["task","point","sample","issue"]) lists[k] = filtered(ctx,k);
  }
  if (kind==="log") {
    const related = new Set(Object.values(lists).flat().map(row=>row.key));
    const log=eventTimeline(ctx).filter(e=>!Object.values(ctx.filters).some(Boolean)||related.has(e.kind+":"+e.id));
    return [["操作时间（北京时间）","记录类型","记录名称","操作","人员","变更字段","说明","补正前后"],...log.map(e=>[
      timeLabel(e.at),KIND_LABELS[e.kind],recordName(ctx.find(e.kind,e.id)),e.action,shown(e.actor),e.changes.map(key=>FIELD_NAMES[key]||key).join("、")||UNKNOWN,shown(e.note),e.correction?.map(([key,old,value])=>(FIELD_NAMES[key]||key)+"（补正前 "+old+"，补正后 "+value+"）").join("、")||UNKNOWN])];
  }
  const keys = FIELDS[kind];
  if (!keys) return [];
  const space = kind==="sample" ? [...SPATIAL,"lat","lng"] : [];
  const format = (row,key) => {
    const data=row.data;
    if (key==="files") return data.files?.map(f=>f.name).join("、") || UNKNOWN;
    if (key==="checks") return CHECKS.map(x=>x.label+" "+shown(data.checks?.[x.id]?.status)+(known(data.checks?.[x.id]?.note)?"（"+data.checks[x.id].note+"）":"")).join("、");
    if (DATETIMES.has(key)) return timeLabel(data[key]);
    if (RELATIONS[key]) return recordName(ctx.find(RELATIONS[key],data[key]));
    if (key==="targetId") return recordName(ctx.find(data.targetKind,data.targetId));
    if (key==="targetKind") return shown(KIND_LABELS[data[key]]);
    if (key==="requirement") return requirementLabel(data[key]);
    if(data[key]&&typeof data[key]==="object")return JSON.stringify(data[key]);
    return shown(data[key]);
  };
  return [[...keys.map(key=>fieldLabel(kind,key)),...space.map(key=>FIELD_NAMES[key]),"系统记录 ID","同步状态"],...(lists[kind]||[]).map(row=>[
    ...keys.map(key=>format(row,key)),...space.map(key=>shown(optionValue(row,key,ctx))),row.id,
    ctx.queue.some(op=>op.key===row.key)?"待同步":"已同步"])];
}

export function listResults(ctx) {
  if (ctx.view==="tasks") return taskList(ctx);
  if (ctx.view==="points") return pointList(ctx);
  if (ctx.view==="samples"||ctx.view==="lab") return sampleList(ctx,ctx.view==="lab");
  if (ctx.view==="review") return reviewList(ctx);
  if (ctx.view==="reports") return reportContent(ctx);
  return "";
}

export function renderView(ctx) {
  if(ctx.view==="weather")return renderWeatherPage(ctx);
  if (ctx.view==="map") return mapPage(ctx);
  if (ctx.view==="progress") return renderSamplingProgress(ctx);
  return renderQuickSamplingPage(ctx);
}
