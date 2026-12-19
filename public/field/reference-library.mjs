import { badge, btn, empty, esc, options, valuesList } from "./ui.mjs";

const PAGE_SIZE=12;
const normalize=value=>String(value??"").normalize("NFKC").trim().toLowerCase();
const filled=value=>value!==null && value!==undefined && value!=="" && value!=="待补充";
const text=value=>Array.isArray(value)?value.map(text).filter(Boolean).join("；"):value && typeof value==="object"?Object.entries(value).filter(([,v])=>filled(v)).map(([k,v])=>k+"："+text(v)).join("；"):filled(value)?String(value):"";
const show=value=>esc(text(value)||"待补充");

export function safeReferenceURL(value,{image=false}={}) {
  if (typeof value!=="string" || /[\u0000-\u0020]/.test(value)) return "";
  if (image && /^\/reference-images\/[a-f0-9]{16,64}\.(?:webp|png|jpe?g)$/.test(value)) return value;
  try { const url=new URL(value); return (url.protocol==="https:" || (!image && url.protocol==="http:")) && !url.username && !url.password?url.href:""; } catch { return ""; }
}

function link(label,url) {
  const safe=safeReferenceURL(url);
  return safe?'<a href="'+esc(safe)+'" target="_blank" rel="noopener noreferrer">'+esc(label)+'</a>':esc(label);
}

function usableImages(entry) {
  return (entry.images||[]).filter(image=>safeReferenceURL(image.url,{image:true}) && /^(?:CC BY(?:-SA)?(?: [1-4]\.0)?|CC0(?: 1\.0)?)$/i.test(image.license||""));
}

const entrySearch=entry=>normalize(text([entry.scientificName,entry.chineseName,entry.synonyms,entry.taxonomy,entry.morphology,entry.microscopy,entry.ecology,entry.diagnosis,entry.confusable,entry.regionEvidence,entry.molecular,entry.observationReferences]));
const locality=entry=>normalize(text([entry.regionEvidence,entry.ecology?.distribution,entry.ecology?.locality]));
const hasFields=value=>!!text(value);

export function searchReferences(entries,filters={}) {
  const words=normalize(filters.q).split(/\s+/).filter(Boolean);
  return entries.filter(entry=>{
    if (filters.referenceGroup && (entry.referenceGroup||"大型真菌")!==filters.referenceGroup) return false;
    if(filters.referenceSource==="observation"&&!entry.observationReferences?.length)return false;
    if(filters.referenceSource==="publication"&&!(entry.sources||[]).some(source=>source.sourceType!=="community-observation"))return false;
    if (filters.family && normalize(entry.taxonomy?.family)!==normalize(filters.family)) return false;
    if (filters.locality && !locality(entry).includes(normalize(filters.locality))) return false;
    if (filters.completeness==="morphology" && !hasFields(entry.morphology)) return false;
    if (filters.completeness==="images" && !usableImages(entry).length) return false;
    if (filters.completeness==="molecular" && !hasFields(entry.molecular)) return false;
    const haystack=entrySearch(entry);
    return words.every(word=>haystack.includes(word));
  });
}

function latestReviews(reviews=[]) {
  const result=new Map();
  for (const row of reviews) {
    const review=row.data||row, previous=result.get(review.referenceId);
    if (!previous || String(row.updatedAt||"")>String(previous.updatedAt||"")) result.set(review.referenceId,{...review,updatedAt:row.updatedAt});
  }
  return result;
}

function reviewFor(entry,reviews) {
  const review=latestReviews(reviews).get(entry.id);
  const outdated=!!review && !!entry.version && review.referenceVersion!==entry.version;
  return {review,outdated,status:outdated?"资料已更新，待复核":review?.referenceStatus||review?.status||"待复核"};
}

export function librarySummary(entries,reviews=[]) {
  const sources=new Set(entries.flatMap(entry=>(entry.sources||[]).map(source=>source.doi||source.url||source.id)).filter(Boolean));
  return {species:entries.length,macrofungi:entries.filter(entry=>entry.referenceGroup!=="地衣").length,lichens:entries.filter(entry=>entry.referenceGroup==="地衣").length,sources:sources.size,illustrated:entries.filter(entry=>usableImages(entry).length).length,
    observations:new Set(entries.flatMap(entry=>(entry.observationReferences||[]).map(item=>item.observationId))).size,
    publications:new Set(entries.flatMap(entry=>(entry.sources||[]).filter(source=>source.sourceType!=="community-observation").map(source=>source.doi||source.url||source.id))).size,
    morphological:entries.filter(entry=>hasFields(entry.morphology)).length,
    reviewed:entries.filter(entry=>reviewFor(entry,reviews).status==="可作形态参照").length};
}

const LABELS={
  kingdom:"界",phylum:"门",class:"纲",order:"目",family:"科",genus:"属",species:"种",authority:"命名信息",
  fruitingBody:"子实体形态",capSize:"菌盖大小",capShape:"菌盖形状",capColor:"菌盖颜色",surface:"表面特征",flesh:"菌肉",gills:"菌褶",tubes:"菌管",pores:"菌孔",stipe:"菌柄",ring:"菌环",volva:"菌托",bruising:"伤变颜色",odor:"气味",sporePrint:"孢子印颜色",
  spores:"孢子形态与大小",basidia:"担子",cystidia:"囊状体",hyphae:"菌丝结构",clampConnections:"锁状联合",other:"其他特征",
  habitat:"生境",vegetation:"植被类型",host:"宿主植物",trophicMode:"营养类型",mycorrhiza:"菌根类型",substrate:"基质",elevation:"海拔",season:"发生季节",distribution:"地理分布",locality:"来源标本产地",
  gene:"基因",marker:"基因位点",accession:"登录号",sequence:"序列",sourceId:"来源",name:"名称",difference:"主要区别",voucher:"凭证标本",verification:"核验状态",database:"数据库",field:"字段",description:"说明",evidence:"依据",url:"序列记录链接"
};
const MORPH_FIELDS=["fruitingBody","capSize","capShape","capColor","surface","flesh","gills","tubes","pores","stipe","ring","volva","bruising","odor","sporePrint"];
const MICRO_FIELDS=["spores","basidia","cystidia","hyphae","clampConnections","other"];
const LICHEN_FIELDS=["地衣体","体色","裂片与分枝","粉芽","裂芽","子囊盘与子囊壳","附着结构","显色反应","次生代谢物"];
const ECO_FIELDS=["habitat","vegetation","host","trophicMode","mycorrhiza","substrate","elevation","season","distribution"];

function fieldSection(title,data={},defaults=[]) {
  if (!data || typeof data!=="object" || Array.isArray(data)) return '<section class="reference-section"><h3>'+esc(title)+'</h3><p>'+show(data)+'</p></section>';
  const keys=[...defaults,...Object.keys(data).filter(key=>!defaults.some(item=>item===key || LABELS[item]===key))];
  return '<details class="reference-section" open><summary>'+esc(title)+'</summary>'+valuesList(keys.map(key=>[LABELS[key]||key,show(data[key]??data[LABELS[key]])]))+'</details>';
}

function readable(value) {
  if (Array.isArray(value)) return value.map(readable).filter(Boolean).join("；");
  if (value && typeof value==="object") return Object.entries(value).filter(([key,v])=>filled(v) && !(key==="marker" && value.gene===v)).map(([key,v])=>(LABELS[key]||key)+"："+readable(v)).join("；");
  return text(value);
}

function sourceLocation(source,locator) {
  const pages=text(source.pages),location=text(locator);
  return location && !pages.includes(location)?[pages,location].filter(Boolean).join("；"):pages;
}

function sourceMarkup(source,locator) {
  return '<li><b>'+link(source.title||"来源题名待补充",source.url)+'</b><p>'+show(source.authors)+(source.year?' · '+esc(source.year):"")+'</p><p>页码与条目定位：'+show(sourceLocation(source,locator))+' · DOI：'+(source.doi?link(source.doi,"https://doi.org/"+source.doi):"待补充")+'</p><p>许可：'+link(source.license||"待核实",source.licenseUrl)+' · 核查日期：'+show(source.accessedAt)+'</p></li>';
}

function imageMarkup(image,entry) {
  return '<figure class="reference-image"><a href="'+esc(safeReferenceURL(image.url,{image:true}))+'" target="_blank" rel="noopener noreferrer"><img src="'+esc(safeReferenceURL(image.url,{image:true}))+'" alt="'+esc(image.caption||entry.scientificName+' 原文图版')+'" loading="lazy" decoding="async"></a><figcaption><b>'+show(image.figure)+'</b> '+show(image.caption)+'<br>作者：'+show(image.creator)+' · '+link(image.license,image.licenseUrl)+'<br>来源：'+show(image.sourceId)+(image.originalUrl?' · '+link("查看原始高清图版",image.originalUrl):"")+'</figcaption></figure>';
}

export function renderReferenceLibrary(ctx) {
  const entries=ctx.referenceEntries||[],reviews=ctx.referenceReviews||ctx.rows?.filter(row=>row.kind==="referenceReview")||[],filters=ctx.filters||{};
  const s=librarySummary(entries,reviews),matches=searchReferences(entries,filters),pages=Math.max(1,Math.ceil(matches.length/PAGE_SIZE)),page=Math.min(pages-1,Math.max(0,ctx.page||0));
  const families=[...new Set(entries.map(entry=>entry.taxonomy?.family).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
  const stateLabel=ctx.referenceState==="online"?"已连接参照库数据库":ctx.referenceState==="unavailable"?"服务器暂不可用，使用本机参照资料":"本机参照资料可检索";
  return '<div class="page-head"><div><h1>大型真菌与地衣鉴定参照库</h1><p>查阅分类学文献和东亚自然观察照片；名称、图片、产地与来源逐条对应。</p></div><div class="actions">'+btn("导出当前筛选","reference-export",{icon:"down"})+'</div></div>'+
    '<div class="callout">文献参照物种不计入项目采集的 400 种。这里提供资料检索，暂未启用 AI 图像鉴定；匹配到文字不代表已经确定物种。不得据此判断食用安全。</div>'+
    '<section class="reference-metrics" aria-label="参照库资料统计">'+[[s.species,"参照物种"],[s.sources,"来源资料"],[s.illustrated,"附授权图像的物种"],[s.reviewed,"人工标记可参照"]].map(([number,label])=>'<div class="card card-pad"><span>'+label+'</span><strong>'+number+'</strong></div>').join("")+'</section>'+
    (s.observations?'<p class="callout">文献 '+s.publications+' 篇 · iNaturalist东亚观察 '+s.observations+' 条。研究级是平台数据等级，不等同项目专家确认；外部观察不计入400种采集目标。自然观察照片需联网，离线仍可检索名称与来源。</p>':"")+
    '<p class="fine muted">大型真菌 '+s.macrofungi+' 种 · 地衣 '+s.lichens+' 种。'+esc(stateLabel)+(ctx.referenceVersion?' · 资料版本 '+esc(ctx.referenceVersion):"")+'。项目采集目标合计 400 种（含地衣）；参照资料与实采、审核记录分别保存。</p>'+
    '<section class="card card-pad reference-filters"><label class="searchbox"><input type="search" data-filter="q" aria-label="搜索参照物种名称与已填特征" placeholder="学名、中文名、形态或生境关键词" value="'+esc(filters.q)+'"></label><div class="reference-selects">'+
      '<label class="field"><span>类群</span><select data-filter="referenceGroup">'+options([["","全部类群"],"大型真菌","地衣"],filters.referenceGroup||"")+'</select></label>'+
      '<label class="field"><span>资料来源</span><select data-filter="referenceSource">'+options([["","全部资料"],["publication","分类学文献"],["observation","iNaturalist自然观察"]],filters.referenceSource||"")+'</select></label>'+
      '<label class="field"><span>科</span><select data-filter="family">'+options([["","全部科"],...families],filters.family||"")+'</select></label>'+
      '<label class="field"><span>来源产地证据</span><select data-filter="locality">'+options([["","全部产地"],...["武夷山","福建","江西","浙江","湖北","湖南","广东","广西","海南","贵州","云南","四川","安徽","中国","日本","韩国","朝鲜","蒙古","台湾地区"].filter(place=>entries.some(entry=>locality(entry).includes(place))).map(place=>[place,"含"+place+"产地记录"])],filters.locality||"")+'</select></label>'+
      '<label class="field"><span>已有资料</span><select data-filter="completeness">'+options([["","全部资料"],["morphology","有宏观形态"],["images","有授权图版"],["molecular","有分子信息"]],filters.completeness||"")+'</select></label></div><p class="fine muted">仅按资料中已填特征检索；多个关键词需同时出现。未记载的特征保留为“待补充”。产地为原文标本记录，不能推定当前样品分布。</p></section>'+
    (matches.length?'<div class="reference-grid">'+matches.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE).map(entry=>{
      const review=reviewFor(entry,reviews),picture=usableImages(entry)[0],source=entry.sources?.[0];
      return '<article class="card reference-card">'+(picture?'<div class="reference-cover"><img src="'+esc(safeReferenceURL(picture.url,{image:true}))+'" alt="'+esc(picture.caption||entry.scientificName+' 原文图版')+'" loading="lazy" decoding="async"></div>':'<div class="reference-cover reference-no-image">授权图版待补充</div>')+
        '<div class="card-pad reference-content"><header class="reference-name"><h2>'+(filled(entry.chineseName)?esc(entry.chineseName):'<i>'+show(entry.scientificName)+'</i>')+'</h2>'+(filled(entry.chineseName)?'<p class="reference-latin"><i>'+show(entry.scientificName)+'</i></p>':"")+'</header><p class="reference-taxonomy"><span>科：'+show(entry.taxonomy?.family)+'</span><span>属：'+show(entry.taxonomy?.genus)+'</span></p><div class="pills">'+badge(entry.referenceGroup||"大型真菌","info")+badge(review.status,review.status==="可作形态参照"?"info":"warn")+'</div>'+(hasFields(entry.sourceCautions)?'<p class="callout warn">原文待核查：'+show(readable(entry.sourceCautions))+'</p>':"")+'<p class="reference-snippet"><b>简要特征：</b>'+show(entry.diagnosis||entry.morphology)+'</p><p class="fine muted">原文产地：'+show(entry.regionEvidence)+'</p><p class="fine muted">来源：'+esc(source?.title||"待补充")+'</p>'+btn("查看特征与来源","reference-detail",{attrs:{"data-id":entry.id}})+'</div></article>';
    }).join("")+'</div>':empty("未找到符合条件的参照资料","可减少关键词或清空筛选；缺失的信息不会自动补猜。",btn("清空筛选","reset-filters"),"search"))+
    '<div class="table-foot"><span>共 '+matches.length+' 个物种 · 第 '+(page+1)+' / '+pages+' 页</span><div class="actions">'+(page?btn("上一页","page",{attrs:{"data-page":page-1}}):"")+(page<pages-1?btn("下一页","page",{attrs:{"data-page":page+1}}):"")+'</div></div>';
}

export function renderReferenceDetail(entry,ctx={}) {
  const {review,outdated,status}=reviewFor(entry,ctx.referenceReviews||ctx.rows?.filter(row=>row.kind==="referenceReview")||[]),pictures=usableImages(entry);
  const sourceNames=(entry.sources||[]).map(source=>source.title).filter(Boolean).join("；");
  const hasFungalSample=ctx.rows?.some(row=>row.kind==="sample" && row.data.organismGroup===(entry.referenceGroup||"大型真菌"));
  return '<div class="modal-body reference-detail"><div class="pills">'+badge(status,status==="可作形态参照"?"info":"warn")+badge(entry.observationReferences?.length?"含自然观察照片参照":"文献参照资料")+'</div><h3>'+show(entry.chineseName)+' · <i>'+show(entry.scientificName)+'</i></h3>'+
    '<div class="callout">参照资料用于核对形态和选择后续检查。它不是当前样品的鉴定结论，也不计入项目采集成果；不用于判断食用安全。</div>'+
    (outdated?'<p class="callout warn">资料版本已更新，之前的审核意见保留；请重新复核当前版本。</p>':"")+
    (hasFields(entry.sourceCautions)?'<div class="callout warn"><b>原文待核查</b><p>'+show(readable(entry.sourceCautions))+'</p></div>':"")+
    '<section class="reference-section"><h3>名称与来源</h3>'+valuesList([["中文名称",show(entry.chineseName)],["拉丁学名",show(entry.scientificName)],["异名",show(entry.synonyms)],["论文中 MycoBank 编号",show(entry.nomenclature?.paperMycoBankNumber)],["名称核验状态",show(entry.nomenclature?.status)],["资料版本",show(entry.version||ctx.referenceVersion)],["来源文献",show(sourceNames)],["原文产地证据",show(entry.regionEvidence)]])+'</section>'+
    fieldSection("分类地位",entry.taxonomy,["phylum","class","order","family","genus","species","authority"])+
    (entry.observationReferences?.length?'<section class="reference-section"><h3>东亚自然观察来源</h3>'+entry.observationReferences.map(item=>valuesList([["观察记录",link("iNaturalist #"+item.observationId,item.url)],["分类单元",link(item.taxonId+" · "+item.rank,item.taxonUrl)],["地区与日期",show(item.region)+" · "+show(item.observedOn)],["观察者",show(item.observer)],["平台等级",show(item.qualityGrade)+"（社区鉴定，项目专家尚未确认）"],["数据许可",show(item.observationLicense)],["照片及许可",link("照片 #"+item.photoId,item.photoUrl)+" · "+show(item.photoLicense)],["指定分组",item.vaginataeSection?link("Amanita sect. Vaginatae（组级，不作为一个种）","https://www.inaturalist.org/taxa/906594-Vaginatae"):"无额外组级标记"],["核查日期",show(item.accessedAt)]])).join("")+'</section>':"")+
    '<section class="reference-section"><h3>关键鉴别特征</h3><p>'+show(entry.diagnosis)+'</p><h3>易混淆物种与区别</h3><p>'+show(entry.confusable)+'</p></section>'+
    (pictures.length?'<section class="reference-section"><h3>授权照片与原文图版</h3><p class="fine muted">每张图保留物种、观察或图号、作者与许可；自然观察照片需联网，文献图版保留本地副本。两者均不充作项目野外采集照片。</p><div class="reference-images">'+pictures.map(image=>imageMarkup(image,entry)).join("")+'</div></section>':'<p class="mini-empty">尚无可在站内展示的授权图版，请查看下方原始文献。</p>')+
    '<p class="fine muted">综合描述保留原文摘录；细分字段尚未拆解时显示待补充，不表示原文没有记载。</p>'+fieldSection(entry.referenceGroup==="地衣"?"地衣体与鉴别反应":"宏观形态",entry.morphology,entry.referenceGroup==="地衣"?LICHEN_FIELDS:MORPH_FIELDS)+fieldSection("微观形态",entry.microscopy,entry.referenceGroup==="地衣"?["子囊","子囊孢子","组织结构"]:MICRO_FIELDS)+fieldSection("生态与分布",entry.ecology,ECO_FIELDS)+
    '<section class="reference-section"><h3>分子生物学信息</h3>'+(entry.molecular?.length?'<ul class="note-list">'+entry.molecular.map(record=>'<li>'+show(readable(record))+'</li>').join("")+'</ul>':'<p>基因序列与登录号待补充。</p>')+'</section>'+
    '<section class="reference-section"><h3>毒性资料</h3><p>'+show(entry.toxicity)+'</p><p class="fine muted">原文未记载毒性不表示可食。</p></section>'+
    '<section class="reference-section"><h3>待补充与待核查</h3>'+(entry.missingFields?.length?'<ul class="note-list">'+entry.missingFields.map(item=>'<li>'+show(readable(item))+'</li>').join("")+'</ul>':'<p>请以原文和专家复核为准，未记载的字段仍为待补充。</p>')+'</section>'+
    '<section class="reference-section"><h3>参考文献与许可</h3>'+((entry.sources||[]).length?'<ol class="reference-sources">'+entry.sources.map((source,index)=>sourceMarkup(source,index===0?entry.locator:null)).join("")+'</ol>':'<p>来源待补充。</p>')+'</section>'+
    '<section class="reference-section"><h3>本账号审核记录</h3>'+valuesList([["人工标记",show(status)],["复核人员",show(review?.reviewer)],["意见",show(review?.notes??review?.note)],["记录日期",show(review?.date||review?.updatedAt)]])+'<p class="fine muted">人工标记仅表示本账号对参照资料的审核意见，不能自动确认项目样品的种名。</p>'+btn("登记复核或更正意见","reference-review",{attrs:{"data-id":entry.id}})+'</section>'+
    '<section class="reference-section"><h3>关联野外样品</h3><p class="fine muted">将参照资料关联到样品后，仍需核对形态与必要的分子证据，不会自动完成物种确认。</p>'+(hasFungalSample?btn("关联到样品待复核","reference-apply",{attrs:{"data-id":entry.id}}):'<p class="mini-empty">采样后可关联样品。</p>')+'</section></div>';
}

export function referenceExportTable(entries) {
  return [["参照ID","学名","中文名","异名","门","纲","目","科","属","宏观形态","微观形态","生态信息","关键鉴别特征","易混淆物种","原文产地证据","分子信息","毒性资料","文献","DOI","页码","图号","许可","核查日期","资料版本","原文疑点","待补充字段","论文中MycoBank编号","名称核验状态","类群"],...entries.map(entry=>[
    entry.id,entry.scientificName,entry.chineseName,text(entry.synonyms),entry.taxonomy?.phylum,entry.taxonomy?.class,entry.taxonomy?.order,entry.taxonomy?.family,entry.taxonomy?.genus,
    text(entry.morphology),text(entry.microscopy),text(entry.ecology),text(entry.diagnosis),text(entry.confusable),text(entry.regionEvidence),readable(entry.molecular),text(entry.toxicity),
    (entry.sources||[]).map(source=>[source.title,source.url].filter(Boolean).join(" · ")).join("；"),(entry.sources||[]).map(source=>source.doi||"").filter(Boolean).join("；"),(entry.sources||[]).map((source,index)=>sourceLocation(source,index===0?entry.locator:null)).filter(Boolean).join("；"),
    (entry.images||[]).map(image=>image.figure||"").filter(Boolean).join("；"),(entry.sources||[]).map(source=>source.license||"").filter(Boolean).join("；"),(entry.sources||[]).map(source=>source.accessedAt||"").filter(Boolean).join("；"),entry.version,
    readable(entry.sourceCautions),readable(entry.missingFields),entry.nomenclature?.paperMycoBankNumber,entry.nomenclature?.status,entry.referenceGroup||"大型真菌"
  ].map(value=>filled(value)?value:"待补充"))];
}
