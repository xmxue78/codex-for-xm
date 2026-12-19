import { known } from "./model.mjs";
import { badge, btn, display, empty, esc, table, viewRecord } from "./ui.mjs";

export const MONITOR_INSTITUTION = "武夷山国家公园福建科研监测中心";
export const OUTPUT_REQUIREMENTS = [
  {key:"db_fungi",label:"武夷山国家公园大型真菌样本分类数据库",category:"数据库",target:1,scope:"52 个核心区域监测样地的样本采集信息和物种鉴定名录"},
  {key:"db_microbes",label:"武夷山国家公园多生境微生物群落多样性及宏基因组数据库",category:"数据库",target:1,scope:"52 个核心样地及 111 个网格调查点；细菌、古菌、微型真菌多样性数据及 80 株核心功能菌株全基因组序列"},
  {key:"db_strains",label:"武夷山国家公园微生物资源库",category:"数据库",target:1,scope:"5000 株来源、序列鉴定与功能记录；至少 80 株核心菌株的官方保藏证明和异地双备份"},
  {key:"report_2027",label:"武夷山国家公园大型真菌及其他微生物年度监测报告（2027年）",category:"报告",target:1},
  {key:"report_monitor",label:"武夷山国家公园大型真菌及其他微生物监测报告",category:"报告",target:1},
  {key:"report_metabolic",label:"武夷山国家公园微生物代谢潜力评估报告",category:"报告",target:1},
  {key:"report_health",label:"基于微生物群落特征的武夷山国家公园环境健康评估报告",category:"报告",target:1},
  {key:"report_final",label:"项目结题的总结报告",category:"报告",target:1},
  {key:"atlas_fungi_distribution",label:"武夷山国家公园大型真菌及优势功能群空间分布",category:"图集图谱",target:1},
  {key:"atlas_indicators",label:"武夷山国家公园环境健康指示微生物图谱",category:"图集图谱",target:1},
  {key:"atlas_diversity_health",label:"武夷山国家公园土壤微生物多样性与生态健康等级空间分布图",category:"图集图谱",target:1},
  {key:"atlas_photos",label:"大型真菌原位照片图集",category:"图集图谱",target:1,scope:"400 种（按本项目口径含地衣），每种同一代表子实体4张正式照片，共1600张；标准图库审核与实际拍摄位置另行核对"},
  {key:"patents",label:"国家发明专利申请",category:"知识产权",target:3,scope:"至少 3 项国家发明专利申请，登记申请号及申请凭证"},
  {key:"papers",label:"中文核心或 SCI 学术论文",category:"学术论文",target:3,scope:"至少 3 篇，已录用、在线或正式发表，均注明项目资助；其中至少 2 篇以本中心为第一作者或通讯作者单位"},
  {key:"media",label:"正规官方媒体报道监测成果",category:"媒体报道",target:1,max:2,scope:"计划 1–2 次，登记媒体名称、报道日期、官方来源链接及核验状态"},
];
const requirements=new Map(OUTPUT_REQUIREMENTS.map(item=>[item.key,item]));
const normalize=value=>String(value ?? "").normalize("NFKC").trim().replace(/\s+/g,"").toLowerCase();
const has=value=>known(value) && typeof value==="string" && !!value.trim();

export const requirementLabel = key => requirements.get(key)?.label || "成果要求待归类";

export function safeOutputLink(value) {
  if (!has(value)) return "";
  try {
    const url=new URL(value.trim());
    return url.protocol==="https:" && !url.username && !url.password ? url.href : "";
  } catch { return ""; }
}

function datePresent(value) {
  return typeof value==="string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;
}
function hasEvidence(data) {
  return !!safeOutputLink(data.link) || (data.files || []).some(file=>has(file?.id) && has(file.name) && Number.isFinite(file.size) && file.size>0);
}
function baseComplete(row) {
  return has(row.data.title) && datePresent(row.data.date) && hasEvidence(row.data);
}
function qualifies(row) {
  const d=row.data;
  if (!baseComplete(row)) return false;
  if (d.requirement==="patents") return d.patentType==="国家发明专利" && has(d.referenceNo) && ["已申请","已授权"].includes(d.patentStatus);
  if (d.requirement==="papers") return ["已录用","在线发表","正式发表"].includes(d.paperStatus) && ["中文核心","SCI"].includes(d.journalTier) && d.fundingAcknowledged==="已注明";
  if (d.requirement==="media") return has(d.outlet) && !!safeOutputLink(d.link) && d.officialOutlet==="已核验" && d.outputStatus==="已完成";
  return requirements.has(d.requirement) && d.outputStatus==="已完成";
}
function doiKey(value) {
  const text=String(value || "").trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,"").replace(/^doi:\s*/i,"").replace(/\/$/,"");
  return /^10\.\d{4,9}\/\S+$/i.test(text) ? text.toLowerCase() : "";
}
function mediaKey(value) {
  const url=new URL(safeOutputLink(value));
  url.hash="";
  for (const name of [...url.searchParams.keys()]) if (/^utm_/i.test(name)) url.searchParams.delete(name);
  url.searchParams.sort();
  return url.href;
}

// An acceptance record without a DOI remains the same paper when a later record adds its DOI.
function paperGroups(rows) {
  const groups=[],aliases=new Map();
  for (const row of rows) {
    const keys=["title:"+normalize(row.data.title),...(doiKey(row.data.doi)?["doi:"+doiKey(row.data.doi)]:[])];
    const matches=[...new Set(keys.map(key=>aliases.get(key)).filter(Boolean))];
    const group=matches[0] || new Set();
    if (!matches.length) groups.push(group);
    for (const previous of matches.slice(1)) {
      for (const item of previous) group.add(item);
      groups.splice(groups.indexOf(previous),1);
      for (const [key,value] of aliases) if (value===previous) aliases.set(key,group);
    }
    group.add(row);
    keys.forEach(key=>aliases.set(key,group));
  }
  return groups;
}
function uniqueQualified(rows,key) {
  if (key==="papers") return paperGroups(rows).map(group=>[...group]);
  const groups=new Map();
  for (const row of rows) {
    const id=key==="patents"?normalize(row.data.referenceNo):key==="media"?mediaKey(row.data.link):row.id;
    groups.set(id,[...(groups.get(id)||[]),row]);
  }
  return [...groups.values()];
}

export function outputSummary(rows=[]) {
  const records=rows.filter(row=>row.kind==="deliverable" && row.data);
  const byRequirement={};
  for (const item of OUTPUT_REQUIREMENTS) {
    const matching=records.filter(row=>row.data.requirement===item.key);
    const qualifiedRecords=matching.filter(qualifies);
    const materialCount=uniqueQualified(qualifiedRecords,item.key).length;
    const count=["数据库","报告","图集图谱"].includes(item.category)?Math.min(1,materialCount):materialCount;
    byRequirement[item.key]={...item,count,materialCount,remaining:Math.max(0,item.target-count),met:count>=item.target,records:matching,qualifiedRecords};
  }
  const fixed=category=>{
    const items=Object.values(byRequirement).filter(item=>item.category===category);
    const count=items.filter(item=>item.met).length;
    return {count,target:items.length,remaining:items.length-count,met:count===items.length};
  };
  const monitorPapers=paperGroups(byRequirement.papers.qualifiedRecords).filter(group=>[...group].some(row=>row.data.monitorInstitution?.trim()===MONITOR_INSTITUTION && ["第一作者单位","通讯作者单位","第一及通讯作者单位"].includes(row.data.monitorRole))).length;
  return {byRequirement,databases:fixed("数据库"),reports:fixed("报告"),atlases:fixed("图集图谱"),
    patents:byRequirement.patents,papers:byRequirement.papers,monitorPapers:{count:monitorPapers,target:2,remaining:Math.max(0,2-monitorPapers),met:monitorPapers>=2},
    media:{...byRequirement.media,withinPlannedRange:byRequirement.media.count>=1 && byRequirement.media.count<=2},
    unclassified:records.filter(row=>!requirements.has(row.data.requirement)).length,records};
}

function missingEvidence(row) {
  const d=row.data,missing=[];
  if (!has(d.title)) missing.push("题名");
  if (!datePresent(d.date)) missing.push("日期");
  if (!hasEvidence(d)) missing.push("附件或 HTTPS 证明链接");
  if (d.requirement==="patents") {
    if (d.patentType!=="国家发明专利") missing.push("国家发明专利类型");
    if (!has(d.referenceNo)) missing.push("专利申请号");
    if (!["已申请","已授权"].includes(d.patentStatus)) missing.push("申请状态");
  } else if (d.requirement==="papers") {
    if (!["已录用","在线发表","正式发表"].includes(d.paperStatus)) missing.push("录用或发表状态");
    if (!["中文核心","SCI"].includes(d.journalTier)) missing.push("期刊层次");
    if (d.fundingAcknowledged!=="已注明") missing.push("项目资助标注");
  } else if (d.requirement==="media") {
    if (!has(d.outlet)) missing.push("媒体名称");
    if (!safeOutputLink(d.link)) missing.push("官方报道 HTTPS 链接");
    if (d.officialOutlet!=="已核验") missing.push("官方媒体核验");
    if (d.outputStatus!=="已完成") missing.push("完成状态");
  } else if (requirements.has(d.requirement) && d.outputStatus!=="已完成") missing.push("完成状态");
  if (!requirements.has(d.requirement)) missing.push("成果归类");
  return missing;
}

export function renderOutputsPage(ctx) {
  const summary=outputSummary(ctx.rows),needle=normalize(ctx.filters?.q);
  const all=summary.records.filter(row=>!needle || normalize([row.data.title,row.data.code,requirementLabel(row.data.requirement),row.data.owner,row.data.referenceNo,row.data.doi,row.data.outlet].join(" ")).includes(needle));
  const pages=Math.max(1,Math.ceil(all.length/25)),page=Math.min(pages-1,Math.max(0,Number(ctx.page)||0));
  const metric=(label,item,unit="")=>'<section class="card card-pad"><h3>'+label+'</h3><strong>'+item.count+' / '+item.target+unit+'</strong><p class="fine muted">'+(item.met?"已登记所需材料":"待补 "+item.remaining+unit)+'</p></section>';
  return '<div class="page-head"><div><h1>成果与验收材料</h1><p>按三类数据库、五份报告、四个图集图谱及知识产权、论文、媒体逐项登记。</p></div><div class="actions">'+btn("登记成果材料","edit",{style:"primary",icon:"plus",attrs:{"data-kind":"deliverable"}})+'</div></div>'+
    '<div class="stat-grid">'+metric("数据库材料",summary.databases,"个")+metric("报告材料",summary.reports,"份")+metric("图集图谱材料",summary.atlases,"个")+metric("发明专利申请",summary.patents,"项")+metric("核心或 SCI 论文",summary.papers,"篇")+metric("中心第一或通讯作者单位论文",summary.monitorPapers,"篇")+'</div>'+
    '<div class="callout">官方媒体报道已登记 '+summary.media.count+' 次，计划 1–2 次。材料统计要求有题名、有效日期及证明；论文还核对期刊层次和项目资助标注。这里只记录任务及材料完备性，科学内容、媒体性质和证明真实性仍需人工核查。</div>'+
    '<div class="stack pad-top">'+OUTPUT_REQUIREMENTS.map(item=>{
      const progress=summary.byRequirement[item.key], latest=progress.records.slice().sort((a,b)=>(b.updatedAt||"").localeCompare(a.updatedAt||""))[0];
      return '<section class="card card-pad"><div class="card-head"><div><span class="fine muted">'+esc(item.category)+'</span><h2>'+esc(item.label)+'</h2></div>'+badge(progress.met?"已登记完成材料":"材料待补",progress.met?"ok":"warn")+'</div>'+
        (item.scope?'<p class="fine muted">'+esc(item.scope)+'</p>':"")+'<p>'+progress.count+' / '+(item.max?item.target+'–'+item.max:item.target)+' '+(item.key==="papers"?"篇":item.key==="patents"?"项":item.key==="media"?"次":"项材料")+' · 已登记 '+progress.records.length+' 条记录'+(latest?' · 最近状态 '+display(latest.data.outputStatus):"")+'</p>'+
        btn("登记本项材料","edit",{style:"small",attrs:{"data-kind":"deliverable","data-requirement":item.key}})+'</section>';
    }).join("")+'</div>'+
    '<section class="card card-pad pad-top"><h2>成果记录</h2><label class="searchbox"><input type="search" data-filter="q" aria-label="搜索成果题名、编号或要求" placeholder="搜索成果题名、编号或要求" value="'+esc(ctx.filters?.q)+'"></label>'+
    (all.length?table(["成果 / 归类","登记状态 / 日期","负责人 / 版本","证明与缺项","操作"],all.slice(page*25,(page+1)*25).map(row=>{
      const d=row.data,link=safeOutputLink(d.link),missing=missingEvidence(row);
      return [viewRecord(row,d.title || d.code)+"<small>"+esc(requirementLabel(d.requirement))+"</small>",badge(d.outputStatus)+"<small>"+display(d.date)+"</small>",display(d.owner)+"<small>"+display(d.versionLabel)+"</small>",
        (link?'<a href="'+esc(link)+'" target="_blank" rel="noopener noreferrer">打开证明链接</a>':"")+(d.files?.length?'<small>'+d.files.length+' 个附件</small>':"")+"<small>"+(missing.length?"待补："+esc(missing.join("、")):"登记条件已具备")+"</small>",
        btn("编辑材料","edit",{style:"small",attrs:{"data-kind":"deliverable","data-id":row.id}})];
    }),"项目成果记录"):empty(needle?"没有匹配的成果记录":"尚未登记成果材料","可在上方选择对应任务，登记文件、数据库入口、申请凭证或发表证明。"))+
    '<div class="table-foot"><span>共 '+all.length+' 条 · 第 '+(page+1)+' / '+pages+' 页</span><div class="actions">'+(page?btn("上一页","page",{style:"small",attrs:{"data-page":page-1}}):"")+(page<pages-1?btn("下一页","page",{style:"small",attrs:{"data-page":page+1}}):"")+'</div></div></section>';
}
