import { known, shown } from "./model.mjs";
import { badge, btn, display, empty, esc, table, viewRecord } from "./ui.mjs";

const PAGE_SIZE=25;
const ASSAYS=[
  {key:"amplicon",label:"高通量扩增子",target:3600,minGb:0},
  {key:"metagenome",label:"宏基因组",target:360,minGb:12},
  {key:"metatranscriptome",label:"宏转录组",target:360,minGb:15}
];
const ANALYTES=["pH","土壤含水量","总有机碳","溶解性有机碳","碱解氮","有效磷","原位微气候温度","有效态Cd","有效态As","有机磷农药","有机氯农药"];
const UNITS={pH:["pH"],土壤含水量:["%"],总有机碳:["g/kg","mg/kg","mg/L"],溶解性有机碳:["mg/kg","mg/L"],碱解氮:["mg/kg","mg/L"],有效磷:["mg/kg","mg/L"],原位微气候温度:["℃"],有效态Cd:["mg/kg","μg/kg","mg/L"],有效态As:["mg/kg","μg/kg","mg/L"],有机磷农药:["mg/kg","μg/kg","mg/L"],有机氯农药:["mg/kg","μg/kg","mg/L"]};
const normalize=value=>String(value??"").normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase();
const field=value=>known(value)&&String(value).trim()?String(value).trim():"";
const sampleCode=row=>normalize(row.data.code).replace(/^0+(?=\d+$)/,"");
const actual=row=>row?.data.sampleStatus==="已采集";
const link=value=>{
  try {const url=new URL(String(value).trim());return url.protocol==="https:"&&!url.username&&!url.password?url.href:"";} catch {return "";}
};
const reference=(data,key)=>!!field(data[key+"Id"])||!!link(data[key+"Link"]);
const returned=(row,key)=>actual(row)&&["已回传","质控通过"].includes(row.data[key+"Status"]);
const passed=(row,assay)=>actual(row)&&row.data[assay.key+"Status"]==="质控通过"&&reference(row.data,assay.key)&&(!assay.minGb||Number.isFinite(row.data[assay.key+"Gb"])&&row.data[assay.key+"Gb"]>=assay.minGb);

function groupedSamples(rows) {
  const groups=new Map();
  for (const row of rows.filter(row=>row.kind==="sample")) {
    if (!field(row.data.code)) continue;
    const code=sampleCode(row);
    groups.set(code,[...(groups.get(code)||[]),row]);
  }
  return [...groups.values()];
}

function measurementFormatValid(row,samples) {
  const d=row.data,sample=samples.get(d.sampleId);
  if (!actual(sample)||!UNITS[d.analyte]?.includes(d.unit)) return false;
  if (["有机磷农药","有机氯农药"].includes(d.analyte)&&(!field(d.compound)||ANALYTES.includes(d.compound))) return false;
  if (d.qualifier==="未检出") return Number.isFinite(d.lod)&&d.lod>0;
  if (d.qualifier==="低于定量限") return Number.isFinite(d.loq)&&d.loq>0;
  if (d.qualifier!=="定量结果"||!Number.isFinite(d.value)) return false;
  if (d.analyte==="pH") return d.value>=0&&d.value<=14;
  if (d.analyte==="土壤含水量") return d.value>=0&&d.value<=100;
  if (d.analyte==="原位微气候温度") return d.value>=-100&&d.value<=100;
  return d.value>=0;
}

function measurementValid(row,samples) {
  const d=row.data;
  const date=field(d.date);
  const validDate=/^\d{4}-\d{2}-\d{2}$/.test(date)&&!isNaN(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date;
  const evidence=!!link(d.evidenceLink)||(d.files||[]).some(file=>field(file?.id)&&field(file?.name));
  return measurementFormatValid(row,samples)&&!!field(d.method)&&!!field(d.lab)&&validDate&&evidence;
}

export function researchSummary(rows) {
  const samples=rows.filter(row=>row.kind==="sample"),groups=groupedSamples(rows);
  const points=rows.filter(row=>row.kind==="point"),byPoint=new Map(points.map(row=>[row.id,row]));
  const assays=Object.fromEntries(ASSAYS.map(assay=>{
    const complete=groups.filter(group=>group.some(row=>passed(row,assay))).length;
    return [assay.key,{target:assay.target,minGb:assay.minGb,complete,returned:groups.filter(group=>group.some(row=>returned(row,assay.key))).length,
      shortfall:Math.max(0,assay.target-complete),insufficientGb:assay.minGb?groups.filter(group=>group.some(row=>returned(row,assay.key)&&reference(row.data,assay.key))&&!group.some(row=>returned(row,assay.key)&&reference(row.data,assay.key)&&Number.isFinite(row.data[assay.key+"Gb"])&&row.data[assay.key+"Gb"]>=assay.minGb)).length:0}];
  }));
  const classCoverage=(name,target)=>({registered:points.filter(row=>row.data.pointClass===name).length,target,
    ...Object.fromEntries(ASSAYS.map(assay=>[assay.key,new Set(groups.flatMap(group=>{
      const ids=[...new Set(group.filter(row=>passed(row,assay)).map(row=>row.data.pointId))];
      return ids.length===1&&byPoint.get(ids[0])?.data.pointClass===name?ids:[];
    })).size]))});
  const microbialCoverage=Object.fromEntries(["细菌","古菌","微型真菌"].map(name=>[name,groups.filter(group=>group.some(row=>passed(row,ASSAYS[0])&&String(row.data.ampliconTargets||"").split(/[、，,；;\/|\s]+/).includes(name))).length]));
  const sampleMap=new Map(samples.map(row=>[row.id,row])),measurements=rows.filter(row=>row.kind==="measurement"),valid=measurements.filter(row=>measurementValid(row,sampleMap));
  const distinctMeasured=items=>new Set(items.map(row=>sampleCode(sampleMap.get(row.data.sampleId))).filter(Boolean)).size;
  const tea=groups.filter(group=>group.some(row=>actual(row)&&byPoint.get(row.data.pointId)?.data.pesticideScope==="茶园及周边"));
  const covered=(group,analyte)=>valid.some(row=>row.data.analyte===analyte&&group.some(sample=>sample.id===row.data.sampleId));
  return {...assays,pointCoverage:{core:classCoverage("核心区域监测样地",52),grid:classCoverage("网格调查点",111),unclassified:points.filter(row=>!["核心区域监测样地","网格调查点"].includes(row.data.pointClass)).length},microbialCoverage,
    duplicateSampleCodes:groups.filter(group=>new Set(group.map(row=>row.id)).size>1).length,
    measurementSummary:{registered:measurements.length,complete:valid.length,formatComplete:measurements.filter(row=>measurementFormatValid(row,sampleMap)).length,invalid:measurements.length-valid.length,
      byAnalyte:ANALYTES.map(analyte=>{const items=valid.filter(row=>row.data.analyte===analyte);return {analyte,complete:items.length,samples:distinctMeasured(items),notDetected:items.filter(row=>row.data.qualifier==="未检出").length,belowQuantification:items.filter(row=>row.data.qualifier==="低于定量限").length};}),
      teaSamples:tea.length,teaOrganophosphorus:tea.filter(group=>covered(group,"有机磷农药")).length,teaOrganochlorine:tea.filter(group=>covered(group,"有机氯农药")).length,
      teaBoth:tea.filter(group=>covered(group,"有机磷农药")&&covered(group,"有机氯农药")).length}};
}

export function renderResearchGoals(rows) {
  const summary=researchSummary(rows);
  return '<section class="card card-pad"><h2>测序交付目标</h2><div class="goal-grid">'+ASSAYS.map(assay=>{
    const value=summary[assay.key];
    return '<div><b>'+assay.label+' '+value.complete+' / '+value.target+' 份</b><p>已回传 '+value.returned+' 份 · 缺口 '+value.shortfall+' 份'+(assay.minGb?' · 每样至少 '+assay.minGb+' Gb':'')+'</p></div>';
  }).join("")+'</div><p class="fine muted">按独立样品编号去重；只有已采集、登记测序编号或 HTTPS 数据链接且质控通过的样品计入完成，宏基因组和宏转录组还须分别满足每份 12 Gb、15 Gb。Gb 为数据量单位，不自动换算成 GB。</p></section>';
}

function search(ctx,rows,extra=()=>[]) {
  const needle=normalize(ctx.filters?.q);
  return rows.filter(row=>!needle||normalize([...Object.values(row.data).filter(value=>["string","number"].includes(typeof value)),...extra(row)].join(" ")).includes(needle));
}
function pager(ctx,rows,headers,item,caption) {
  if (!rows.length) return empty("暂无匹配记录","可调整搜索条件，或先登记样品与检测结果。");
  const pages=Math.ceil(rows.length/PAGE_SIZE),page=Math.min(pages-1,Math.max(0,ctx.page||0));
  return table(headers,rows.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE).map(item),caption)+'<div class="table-foot"><span>共 '+rows.length+' 条 · 第 '+(page+1)+' / '+pages+' 页</span><div class="actions">'+(page?btn("上一页","page",{style:"small",attrs:{"data-page":page-1}}):"")+(page<pages-1?btn("下一页","page",{style:"small",attrs:{"data-page":page+1}}):"")+'</div></div>';
}
const searchBox=(ctx,placeholder)=>'<section class="card card-pad"><label class="searchbox"><input type="search" data-filter="q" aria-label="'+placeholder+'" placeholder="'+placeholder+'" value="'+esc(ctx.filters?.q)+'"></label></section>';
function sequenceCell(row,assay) {
  const d=row.data,href=link(d[assay.key+"Link"]);
  return badge(d[assay.key+"Status"],passed(row,assay)?"ok":undefined)+
    (assay.minGb?'<small>'+display(d[assay.key+"Gb"])+(Number.isFinite(d[assay.key+"Gb"])?" Gb":"")+' / ≥'+assay.minGb+' Gb</small>':"")+
    (field(d[assay.key+"Id"])?'<small>'+display(d[assay.key+"Id"])+'</small>':"")+
    (href?'<a href="'+esc(href)+'" target="_blank" rel="noopener noreferrer">数据链接</a>':"");
}

export function renderResearchPage(ctx) {
  const summary=researchSummary(ctx.rows),coverage=summary.pointCoverage;
  const points=new Map(ctx.rows.filter(row=>row.kind==="point").map(row=>[row.id,row]));
  const samples=search(ctx,ctx.rows.filter(row=>row.kind==="sample"),row=>{const p=points.get(row.data.pointId);return [p?.data.code,p?.data.region];}).sort((a,b)=>String(a.data.code||"").localeCompare(String(b.data.code||""),"zh-CN",{numeric:true}));
  return '<div class="page-head"><div><h1>扩增子与多组学测序</h1><p>分别管理扩增子、宏基因组、宏转录组的送测、回传、数据量与质控。</p></div></div>'+renderResearchGoals(ctx.rows)+
    '<section class="card card-pad"><h2>监测覆盖</h2><p>已登记核心区域监测样地 '+coverage.core.registered+' / 52 处，网格调查点 '+coverage.grid.registered+' / 111 处；'+coverage.unclassified+' 处位点类型待核对。</p>'+table(["位点类别","扩增子质控覆盖","宏基因组达标覆盖","宏转录组达标覆盖"],[["核心区域监测样地",String(coverage.core.amplicon),String(coverage.core.metagenome),String(coverage.core.metatranscriptome)],["网格调查点",String(coverage.grid.amplicon),String(coverage.grid.metagenome),String(coverage.grid.metatranscriptome)]],"已达标测序覆盖位点数")+
    '<p class="fine muted">扩增子中明确登记的类群标记：细菌 '+summary.microbialCoverage.细菌+' 份、古菌 '+summary.microbialCoverage.古菌+' 份、微型真菌 '+summary.microbialCoverage.微型真菌+' 份。此处统计登记覆盖，不推断物种组成、功能或代谢活性。</p></section>'+
    (summary.duplicateSampleCodes?'<p class="callout warn">有 '+summary.duplicateSampleCodes+' 个重复样品编号，完成量已去重，请核对来源记录。</p>':"")+
    (summary.metagenome.insufficientGb||summary.metatranscriptome.insufficientGb?'<p class="callout warn">已回传但每样数据量不足或待填：宏基因组 '+summary.metagenome.insufficientGb+' 份，宏转录组 '+summary.metatranscriptome.insufficientGb+' 份。</p>':"")+
    searchBox(ctx,"搜索样品编号、位点或测序编号")+pager(ctx,samples,["样品 / 采集状态","位点 / 季节 / 类型","扩增子","宏基因组","宏转录组","操作"],row=>{
      const p=points.get(row.data.pointId);
      return [viewRecord(row)+"<small>"+display(row.data.sampleStatus)+"</small>",viewRecord(p)+"<small>"+display(row.data.season)+" · "+display(row.data.sampleType)+" · 重复 "+display(row.data.replicate)+"</small>",...ASSAYS.map(assay=>sequenceCell(row,assay)),btn("登记测序与质控","edit",{style:"small",attrs:{"data-kind":"sample","data-id":row.id,"data-mode":"omics"}})];
    },"三类测序样品台账");
}

function resultText(d) {
  if (d.qualifier==="未检出") return "未检出"+(Number.isFinite(d.lod)?"（检出限 "+esc(d.lod)+" "+display(d.unit)+"）":"（检出限待补）");
  if (d.qualifier==="低于定量限") return "低于定量限"+(Number.isFinite(d.loq)?"（"+esc(d.loq)+" "+display(d.unit)+"）":"（定量限待补）");
  return display(d.value)+" "+display(d.unit);
}

export function renderEnvironmentPage(ctx) {
  const summary=researchSummary(ctx.rows).measurementSummary,samples=new Map(ctx.rows.filter(row=>row.kind==="sample").map(row=>[row.id,row]));
  const points=new Map(ctx.rows.filter(row=>row.kind==="point").map(row=>[row.id,row]));
  const rows=search(ctx,ctx.rows.filter(row=>row.kind==="measurement"),row=>{const s=samples.get(row.data.sampleId),p=points.get(s?.data.pointId);return [s?.data.code,s?.data.season,p?.data.code,p?.data.region];});
  return '<div class="page-head"><div><h1>微生境与毒性胁迫因子</h1><p>按样品关联季节与位点，分别记录环境测定、重金属有效态和具体农药残留。</p></div><div class="actions">'+btn("登记环境测定","edit",{style:"primary",attrs:{"data-kind":"measurement"}})+'</div></div>'+
    '<section class="card card-pad"><h2>测定记录完整性</h2><p>已登记 '+summary.registered+' 条结果；'+summary.formatComplete+' 条结果格式符合要求，其中 '+summary.complete+' 条还已补齐方法、实验室、测定日期与来源凭证；'+summary.invalid+' 条记录仍待补充或核对。</p>'+table(["测定指标","来源与格式完整条数","覆盖独立样品数","未检出 / 低于定量限"],summary.byAnalyte.map(item=>[esc(item.analyte),String(item.complete),String(item.samples),item.notDetected+" / "+item.belowQuantification]),"环境因子测定覆盖")+
    '<p>已采集的茶园及周边样品 '+summary.teaSamples+' 份；其中 '+summary.teaBoth+' 份同时登记了具体有机磷、有机氯农药且来源完整的结果。</p><p class="fine muted">保留原单位，不自动换算；未检出须填写检出限，低于定量限须填写定量限，均不按零处理。农药须登记具体化合物名称；位点是否属于茶园及周边以显式设置为准。此处只检查记录、来源与格式，不代表实测任务已经完成或实验室结果已经复核。</p></section>'+
    searchBox(ctx,"搜索样品、位点、测定指标或农药名称")+pager(ctx,rows,["指标 / 化合物","样品 / 位点 / 季节","检测结果","方法 / 实验室 / 日期","记录状态","操作"],row=>{
      const d=row.data,s=samples.get(d.sampleId),p=points.get(s?.data.pointId);
      const href=link(d.evidenceLink);
      return [display(d.analyte)+(field(d.compound)?"<small>"+display(d.compound)+"</small>":""),viewRecord(s)+"<small>"+display(p?.data.code)+" · "+display(s?.data.season)+"</small>",resultText(d),display(d.method)+"<small>"+display(d.lab)+" · "+display(d.date)+"</small>"+(href?'<a href="'+esc(href)+'" target="_blank" rel="noopener noreferrer">来源凭证</a>':""),badge(measurementValid(row,samples)?"来源与格式完整":measurementFormatValid(row,samples)?"来源待补":"待核对",measurementValid(row,samples)?"ok":"warn"),viewRecord(row,"查看测定来源")+btn("核对测定结果","edit",{style:"small",attrs:{"data-kind":"measurement","data-id":row.id}})];
    },"环境与胁迫测定记录");
}
