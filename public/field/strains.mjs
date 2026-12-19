import { coordinate, known, shown } from "./model.mjs";
import { badge, btn, display, empty, esc, table, viewRecord } from "./ui.mjs";

export const STRAIN_TARGET=5000;
export const CORE_STRAIN_TARGET=80;
export const NATIONAL_DEPOSITOR="武夷山国家公园福建科研监测中心";
const PAGE_SIZE=25;
const text=value=>known(value) && String(value).trim()?String(value).trim():"";
const normalize=value=>text(value).normalize("NFKC").replace(/\s+/g," ").toLowerCase();
const institution=value=>normalize(value).replace(/\s/g,"");
const sequenceFile=file=>/\.(?:fa|fasta|fna|ffn|gb|gbk)$/i.test(file?.name || "");

function https(value) {
  try {
    const url=new URL(text(value));
    return url.protocol==="https:" && !url.username && !url.password?url.href:"";
  } catch {return "";}
}

function proof(row,value) {
  const url=https(value);
  if (url) return "url:"+url;
  const name=text(value);
  if (!name) return "";
  const file=(row.data.files || []).find(file=>file.id===name || file.name===name);
  return file?"file:"+file.id:"";
}

function sequenceEvidence(row,link) {
  return !!https(link) || (row.data.files || []).some(sequenceFile);
}

function genomeEvidence(row) {
  const reference=text(row.data.genomeProof);
  return !!https(row.data.genomeLink) || !!reference && (row.data.files || []).some(file=>sequenceFile(file) && (file.id===reference || file.name===reference));
}

export function strainSummary(rows) {
  const samples=new Map(rows.filter(row=>row.kind==="sample").map(row=>[row.id,row]));
  const points=new Map(rows.filter(row=>row.kind==="point").map(row=>[row.id,row]));
  const strains=rows.filter(row=>row.kind==="strain");
  const codes=new Map();
  for (const row of strains) {
    const code=normalize(row.data.code);
    if (code) codes.set(code,[...(codes.get(code)||[]),row]);
  }
  const entries=strains.map(row=>{
    const d=row.data,code=normalize(d.code),sample=samples.get(d.sourceSampleId),point=points.get(sample?.data.pointId);
    const duplicate=!!code && codes.get(code).length>1;
    const eligible=!!code && !duplicate;
    const sourced=eligible && sample?.data.sampleStatus==="已采集" && !!point;
    const identified=sourced && ["细菌","古菌","真菌"].includes(d.strainKingdom) && !!(text(d.species) || text(d.latin)) && d.idStatus==="已确认" && !!text(d.sequenceId) && sequenceEvidence(row,d.sequenceLink);
    const functionCharacterized=sourced && d.functionStatus==="实验证实" && !!text(d.functionClass) && !!text(d.functionEvidence);
    const core=d.coreStrain==="是";
    const genome=core && identified && functionCharacterized && d.genomeStatus==="质控通过" && !!text(d.genomeAccession) && genomeEvidence(row);
    const national=sourced && core && d.nationalDepositStatus==="已保藏" && !!text(d.nationalCenter) && !!text(d.nationalAccession) && institution(d.nationalDepositor)===institution(NATIONAL_DEPOSITOR) && !!proof(row,d.nationalProof);
    const local=d.localDepositStatus==="已入库" && !!text(d.localInstitution) && !!text(d.localStorage) && !!proof(row,d.localProof);
    const dualBackup=national && local && d.backupReview==="已核对异地双备份" && !!text(d.nationalAddress) && !!text(d.localAddress) && institution(d.nationalCenter)!==institution(d.localInstitution) && institution(d.nationalAddress)!==institution(d.localAddress);
    const similarity=sourced && core && Number.isFinite(d.maxSimilarity) && d.maxSimilarity>=0 && d.maxSimilarity<97 && !!text(d.similarityMethod) && !!text(d.comparisonSet) && !!proof(row,d.similarityProof);
    const comparisonKey=similarity?JSON.stringify([normalize(d.comparisonSet),normalize(d.similarityMethod),proof(row,d.similarityProof)]):"";
    const issues=[];
    if (!code) issues.push("菌株编号待填写");
    if (duplicate) issues.push("菌株编号重复，暂不计入完成量");
    if (!sourced) issues.push("需关联已采集样品及其实际采样位点");
    if (!identified) issues.push("序列鉴定状态、序列编号或序列证据待补");
    if (!functionCharacterized) issues.push("功能实验证据待补；基因或文献推测不计实证");
    if (core && !genome) issues.push("核心菌株全基因组资料待补");
    if (core && !national) issues.push("国家级保藏编号、指定名义或官方证明待补");
    if (core && !dualBackup) issues.push("实施单位库位、证明或异地双备份核对待补");
    if (core && !similarity) issues.push("低于 97% 的比对方法、同组结果或证明待补");
    return {row,code,sample,point,duplicate,sourced,identified,functionCharacterized,core,genome,national,local,dualBackup,similarity,comparisonKey,
      complete:sourced && identified && functionCharacterized,coreComplete:genome && national && dualBackup && similarity,issues};
  });
  const count=field=>entries.filter(entry=>entry[field]).length;
  const genomeKey=entry=>normalize(entry.row.data.genomeAccession);
  const depositKey=entry=>JSON.stringify([institution(entry.row.data.nationalCenter),normalize(entry.row.data.nationalAccession)]);
  const genomeUses=new Map(),depositUses=new Map();
  for (const entry of entries) {
    if (entry.genome) genomeUses.set(genomeKey(entry),(genomeUses.get(genomeKey(entry))||0)+1);
    if (entry.national) depositUses.set(depositKey(entry),(depositUses.get(depositKey(entry))||0)+1);
  }
  const comparisonGroups=new Map(),coreGroups=new Map();
  for (const entry of entries) if (entry.similarity) {
    comparisonGroups.set(entry.comparisonKey,[...(comparisonGroups.get(entry.comparisonKey)||[]),entry]);
    if (entry.coreComplete && genomeUses.get(genomeKey(entry))===1 && depositUses.get(depositKey(entry))===1) coreGroups.set(entry.comparisonKey,[...(coreGroups.get(entry.comparisonKey)||[]),entry]);
  }
  const distinctGenomes=new Set(entries.filter(entry=>entry.genome).map(genomeKey));
  const deposits=new Set(entries.filter(entry=>entry.national).map(depositKey));
  const backups=new Set(entries.filter(entry=>entry.dualBackup).map(depositKey));
  const largest=groups=>Math.max(0,...[...groups.values()].map(group=>group.length));
  return {target:STRAIN_TARGET,coreTarget:CORE_STRAIN_TARGET,registered:strains.length,total:codes.size,
    missingCodes:strains.filter(row=>!normalize(row.data.code)).length,duplicateCodes:[...codes.values()].filter(group=>group.length>1).length,
    sourced:count("sourced"),identified:count("identified"),functionCharacterized:count("functionCharacterized"),completeStrains:count("complete"),
    coreCandidates:entries.filter(entry=>entry.core && entry.code && !entry.duplicate).length,
    genomes:distinctGenomes.size,nationalDeposits:deposits.size,dualBackups:backups.size,similarityEvidence:count("similarity"),
    duplicateGenomeAccessions:[...genomeUses.values()].filter(value=>value>1).length,duplicateNationalAccessions:[...depositUses.values()].filter(value=>value>1).length,
    largestComparisonSet:largest(comparisonGroups),coreComplete:largest(coreGroups),remaining:Math.max(0,STRAIN_TARGET-count("complete")),
    entries,comparisonGroups:[...comparisonGroups.values()].map(group=>({comparisonSet:group[0].row.data.comparisonSet,method:group[0].row.data.similarityMethod,count:group.length}))};
}

const evidenceLabel=(yes,yesText="已登记")=>badge(yes?yesText:"待补",yes?"ok":"warn");
const goal=(label,value,target,copy)=>'<section class="card card-pad"><h3>'+label+'</h3><p><strong>'+value+' / '+target+'</strong></p><p class="fine muted">'+copy+'</p></section>';

export function renderStrainsPage(ctx) {
  const summary=strainSummary(ctx.rows),needle=normalize(ctx.filters?.q);
  const matches=summary.entries.filter(entry=>!needle || normalize([entry.row.data.code,entry.row.data.species,entry.row.data.latin,entry.row.data.functionClass,entry.row.data.sequenceId,entry.row.data.nationalAccession,entry.sample?.data.code,entry.point?.data.code].join(" ")).includes(needle))
    .sort((a,b)=>a.code.localeCompare(b.code,"zh-CN",{numeric:true}));
  const pages=Math.max(1,Math.ceil(matches.length/PAGE_SIZE)),page=Math.min(pages-1,Math.max(0,Number(ctx.page)||0));
  const items=matches.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE);
  const content=items.map(entry=>{
    const d=entry.row.data;
    return [viewRecord(entry.row)+"<small>"+(entry.core?"核心候选菌株":"一般菌株")+"</small>",
      (entry.sample?viewRecord(entry.sample,"样品 "+shown(entry.sample.data.code)):display(null))+"<small>季节 "+display(entry.sample?.data.season)+"</small>"+
        (entry.point?viewRecord(entry.point,"位点 "+shown(entry.point.data.code)):"<small>采样位点待关联</small>")+
        (coordinate(entry.point?.data)?'<div class="pad-top">'+btn("地图定位","map-point",{style:"small",attrs:{"data-id":entry.point.id}})+'</div>':""),
      display(d.strainKingdom)+"<small>"+display(d.species)+" · "+display(d.latin)+"</small>"+evidenceLabel(entry.identified,"鉴定资料齐备"),
      display(d.functionClass)+"<small>"+display(d.functionStatus)+"</small>"+evidenceLabel(entry.functionCharacterized,"功能实验证据已登记"),
      "WGS "+evidenceLabel(entry.genome)+"<br>国家保藏 "+evidenceLabel(entry.national)+"<br>异地双备份 "+evidenceLabel(entry.dualBackup),
      (Number.isFinite(d.maxSimilarity)?esc(d.maxSimilarity)+"%":display(null))+"<small>"+display(d.similarityMethod)+" · "+display(d.comparisonSet)+"</small>"+evidenceLabel(entry.similarity,"比对证据已登记"),
      btn("编辑资料","edit",{style:"small",attrs:{"data-kind":"strain","data-id":entry.row.id}})+
        (entry.issues.length?'<details class="pad-top"><summary>'+entry.issues.length+' 项待核对</summary><ul class="note-list">'+entry.issues.map(issue=>'<li>'+esc(issue)+'</li>').join("")+'</ul></details>':"")];
  });
  return '<div class="page-head"><div><h1>微生物菌株资源库</h1><p>逐株追溯采样来源、序列鉴定、功能特征、全基因组与保藏证明。</p></div><div class="actions">'+btn("登记菌株","edit",{style:"primary",icon:"plus",attrs:{"data-kind":"strain"}})+'</div></div>'+
    '<div class="stat-grid">'+goal("来源、鉴定和功能资料齐备",summary.completeStrains,STRAIN_TARGET,"共登记 "+summary.total+" 个不同菌株编号；来源可追溯 "+summary.sourced+" 株，序列鉴定 "+summary.identified+" 株，功能实证 "+summary.functionCharacterized+" 株。")+
    goal("核心菌株全基因组",summary.genomes,CORE_STRAIN_TARGET,"按不同全基因组登录号统计；须已质控通过并关联专属全基因组链接或附件，鉴定用标记序列不自动充入。")+
    goal("国家级保藏资料",summary.nationalDeposits,CORE_STRAIN_TARGET,"须登记保藏号、官方证明及“"+NATIONAL_DEPOSITOR+"”名义。")+
    goal("异地双备份资料",summary.dualBackups,CORE_STRAIN_TARGET,"须同时有国家中心与实施单位的机构、地址、库位及证明，并人工核对异地双备份。")+
    goal("同组低于 97% 的比对证据",summary.largestComparisonSet,CORE_STRAIN_TARGET,"须为同一比对组、方法及证明来源；已登记证据 "+summary.similarityEvidence+" 株。")+
    goal("核心资料同时齐备",summary.coreComplete,CORE_STRAIN_TARGET,"同一比对组内同时具备全基因组、指定名义国藏及异地双备份资料。")+'</div>'+
    '<p class="callout">相似性低于 97% 的指标和比对方法须按项目要求明确记录，并保留完整比较矩阵或报告。系统只核对登记字段及证明关联，不从菌株名称、基因注释或单个百分数推断功能或菌株互异性。</p>'+
    (summary.duplicateCodes?'<p class="callout warn">'+summary.duplicateCodes+' 个菌株编号存在重复，请先核对；重复编号的记录暂不计入资料完成量。</p>':"")+
    (summary.duplicateGenomeAccessions || summary.duplicateNationalAccessions?'<p class="callout warn">全基因组或保藏登录号存在多株共用，请核对记录；相关菌株暂不计入“核心资料同时齐备”。</p>':"")+
    '<section class="card card-pad"><label class="searchbox"><input type="search" data-filter="q" aria-label="搜索菌株、功能、样品或位点" placeholder="搜索菌株、功能、样品或位点" value="'+esc(ctx.filters?.q)+'"></label></section>'+
    (items.length?table(["菌株编号","样品与采样来源","分类与序列鉴定","功能特征","核心与保藏","相似性证据","操作"],content,"菌株来源及保藏台账"):empty(needle?"没有匹配的菌株":"暂无菌株记录","先登记菌株编号及其对应的已采集样品。"))+
    '<div class="table-foot"><span>共 '+matches.length+' 条 · 第 '+(page+1)+' / '+pages+' 页</span><div class="actions">'+(page?btn("上一页","page",{style:"small",attrs:{"data-page":page-1}}):"")+(page<pages-1?btn("下一页","page",{style:"small",attrs:{"data-page":page+1}}):"")+'</div></div>';
}
