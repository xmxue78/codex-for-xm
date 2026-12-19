import { coordinate, known, shown } from "./model.mjs";
import { badge, btn, display, empty, esc, textBtn, viewRecord } from "./ui.mjs";

export const FUNGI_TARGET = 400;
export const PHOTOS_PER_SPECIES = 4;
const PAGE_SIZE = 12;
const normalize = value => String(value ?? "").normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase();
const nameOf = sample => shown(sample.data.code);
const images = sample => (sample.data.files || []).filter(file=>file.type?.startsWith("image/"));
const field = value => known(value) && String(value).trim() ? String(value).trim() : "";

function speciesName(value, latin = false) {
  const text=field(value);
  if (!text || /未定|待鉴定|未知|未鉴定|未命名|unknown|unidentified|[属科]$/i.test(text) || /\b(?:sp|spp|cf|aff)\.?(?=\s|$)/i.test(text)) return false;
  if (latin || !/[\u3400-\u9fff]/.test(text)) return /^[A-Za-z][A-Za-z-]+\s+[a-z][a-z-]+(?:\s|$)/.test(text);
  return true;
}

const scientificKey = value => speciesName(value,true) ? normalize(field(value).match(/^([A-Za-z][A-Za-z-]+)\s+([a-z][a-z-]+)(?:\s|$)/).slice(1,3).join(" ")) : "";
const chineseKey = value => speciesName(value) && /[\u3400-\u9fff]/.test(value) ? normalize(value).replace(/\s/g,"") : "";

export function buildFungiCatalog(rows) {
  const points=new Map(rows.filter(row=>row.kind==="point").map(row=>[row.id,row]));
  const samples=rows.filter(row=>row.kind==="sample" && ["大型真菌","地衣"].includes(row.data.organismGroup));
  const byKey=new Map();
  for (const sample of samples) {
    const d=sample.data, code=field(d.taxonCode), latin=field(d.latin), species=field(d.species);
    const key=code?"code:"+normalize(code):latin?"latin:"+normalize(latin):species?"name:"+normalize(species):"unknown:"+sample.id;
    if (!byKey.has(key)) byKey.set(key,{key,taxonCode:code,species,latin,samples:[],photos:[],photoIndex:new Map(),latinNames:new Set(),hasName:false,confirmed:false});
    const group=byKey.get(key);
    group.species ||= species; group.latin ||= latin;
    if (latin) group.latinNames.add(scientificKey(latin)||normalize(latin));
    const named=speciesName(latin,true) || speciesName(species);
    group.hasName ||= named;
    group.confirmed ||= named && d.idStatus==="已确认" && d.sampleStatus==="已采集";
    group.samples.push(sample);
    const point=points.get(d.pointId);
    for (const file of images(sample)) {
      if (!group.photoIndex.has(file.id)) {
        const photo={file,sources:[],located:false,collectedLocated:false}; group.photoIndex.set(file.id,photo); group.photos.push(photo);
      }
      const photo=group.photoIndex.get(file.id);
      if (!photo.sources.some(source=>source.sample.id===sample.id)) photo.sources.push({sample,point,located:coordinate(point?.data),collected:d.sampleStatus==="已采集"});
      photo.located ||= coordinate(point?.data);
      photo.collectedLocated ||= coordinate(point?.data) && d.sampleStatus==="已采集";
    }
  }
  const groups=[...byKey.values()].map(group=>{
    group.nameConflict=group.latinNames.size>1;
    group.scientificKey=group.nameConflict?"":scientificKey(group.latin)||scientificKey(group.species);
    group.speciesKey=group.scientificKey || (chineseKey(group.species)?"chinese:"+chineseKey(group.species):group.key);
    group.confirmed &&= !group.nameConflict;
    group.label=group.species || group.latin || (group.taxonCode?"物种号 "+group.taxonCode:"未定种 · 样品 "+nameOf(group.samples[0]));
    group.photoCount=group.photos.length;
    group.locatedPhotoCount=group.photos.filter(photo=>photo.located).length;
    group.collectedLocatedPhotoCount=group.photos.filter(photo=>photo.collectedLocated).length;
    group.pendingSamples=group.samples.filter(sample=>sample.data.sampleStatus!=="已采集").length;
    group.missingLocationPhotoCount=group.photoCount-group.locatedPhotoCount;
    group.complete=group.confirmed && group.collectedLocatedPhotoCount>=PHOTOS_PER_SPECIES;
    delete group.photoIndex; delete group.latinNames;
    return group;
  }).sort((a,b)=>a.label.localeCompare(b.label,"zh-CN",{numeric:true}) || a.key.localeCompare(b.key));
  const commonScientificNames=new Map();
  for (const sample of samples) {
    const common=chineseKey(sample.data.species), scientific=scientificKey(sample.data.latin);
    if (!common || !scientific) continue;
    if (!commonScientificNames.has(common)) commonScientificNames.set(common,new Set());
    commonScientificNames.get(common).add(scientific);
  }
  for (const group of groups) {
    const names=commonScientificNames.get(chineseKey(group.species));
    group.ambiguousSpeciesName=!group.scientificKey && names?.size>1;
    if (group.ambiguousSpeciesName) { group.confirmed=false; group.complete=false; }
    else if (!group.scientificKey && names?.size===1) group.speciesKey=[...names][0];
  }
  const speciesGroups=new Map();
  for (const group of groups) speciesGroups.set(group.speciesKey,[...(speciesGroups.get(group.speciesKey)||[]),group]);
  for (const group of groups) {
    group.duplicateSpeciesName=speciesGroups.get(group.speciesKey).length>1;
    group.duplicateScientificName=!!group.scientificKey && group.duplicateSpeciesName;
    if (group.duplicateSpeciesName) group.complete=false;
  }
  const photos=new Map();
  for (const group of groups) for (const photo of group.photos) {
    const previous=photos.get(photo.file.id);
    photos.set(photo.file.id,{located:previous?.located||photo.located,collectedLocated:previous?.collectedLocated||photo.collectedLocated});
  }
  const countSpecies=predicate=>new Set(groups.filter(predicate).map(group=>group.speciesKey)).size;
  const confirmedSpecies=countSpecies(group=>group.confirmed), completeSpecies=countSpecies(group=>group.complete);
  return {groups,summary:{
    targetSpecies:FUNGI_TARGET,targetPhotosPerSpecies:PHOTOS_PER_SPECIES,fungalSamples:samples.length,
    namedSpecies:groups.filter(group=>group.hasName).length,confirmedSpecies,completeSpecies,
    photoCount:photos.size,locatedPhotoCount:[...photos.values()].filter(photo=>photo.located).length,
    collectedLocatedPhotoCount:[...photos.values()].filter(photo=>photo.collectedLocated).length,
    missingLocationPhotoCount:[...photos.values()].filter(photo=>!photo.located).length,
    duplicateScientificGroups:groups.filter(group=>group.duplicateScientificName).length,
    duplicateSpeciesGroups:groups.filter(group=>group.duplicateSpeciesName).length,
    ambiguousSpeciesGroups:groups.filter(group=>group.ambiguousSpeciesName).length,
    pendingSamples:samples.filter(sample=>sample.data.sampleStatus!=="已采集").length,
    unidentifiedSamples:samples.filter(sample=>!speciesName(sample.data.latin,true)&&!speciesName(sample.data.species)).length,
    remainingSpecies:Math.max(0,FUNGI_TARGET-confirmedSpecies),remainingCompleteSpecies:Math.max(0,FUNGI_TARGET-completeSpecies)
  }};
}

const photoImage = (photo,alt) => '<img data-photo-id="'+esc(photo.file.id)+'" alt="'+esc(alt)+'" loading="lazy" decoding="async">';
const status = group => badge(group.complete?"照片与位置齐全":group.nameConflict?"物种名冲突":group.ambiguousSpeciesName?"同名物种待核实":group.duplicateSpeciesName?"同种重复档案":group.confirmed?"照片或位置待补":"采集或鉴定待确认",group.complete?"ok":"warn");
const sampleDetails = sample => '季节 '+display(sample.data.season)+' · '+display(sample.data.sampleType)+' · '+(known(sample.data.replicate)?'重复 '+esc(sample.data.replicate):'重复待核实');

export function renderFungiCatalog(ctx) {
  const {groups,summary:s}=buildFungiCatalog(ctx.rows);
  const needle=normalize(ctx.filters?.q);
  const matches=groups.filter(group=>!needle || normalize([group.label,group.latin,group.taxonCode,...group.samples.map(sample=>sample.data.code),...group.photos.flatMap(photo=>photo.sources.map(source=>source.point?.data.code))].join(" ")).includes(needle));
  const pages=Math.max(1,Math.ceil(matches.length/PAGE_SIZE)), page=Math.min(pages-1,Math.max(0,ctx.page||0));
  const items=matches.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE);
  return '<div class="page-head"><div><h1>大型真菌与地衣图鉴</h1><p>大型真菌与地衣合计目标 400 种；同一物种累计至少 4 张照片，每张关联实际样品与采样位点。</p></div></div>'+
    '<section class="fungi-metrics" aria-label="大型真菌调查目标"><div class="card card-pad"><span>已采集并确认的物种</span><strong>'+s.confirmedSpecies+' / '+FUNGI_TARGET+'</strong></div><div class="card card-pad"><span>照片与位置齐全的物种</span><strong>'+s.completeSpecies+' / '+FUNGI_TARGET+'</strong></div><div class="card card-pad"><span>已采集且有坐标的照片</span><strong>'+s.collectedLocatedPhotoCount+' / '+s.photoCount+'</strong></div></section>'+
    '<p class="fine muted">同一照片在同一物种中只计一次；只有标为“已采集”的样品及其照片计入完成量，计划采样与状态待核实的记录仍保留供核对。未定种和未确认鉴定不计入已确认物种。统一物种号用于合并同种样品；未填写时按学名或物种名称分组。</p>'+
    '<section class="card card-pad"><label class="searchbox"><input type="search" data-filter="q" aria-label="搜索物种、样品编号或位点" placeholder="搜索物种、样品编号或位点" value="'+esc(ctx.filters?.q)+'"></label></section>'+
    (s.unidentifiedSamples?'<div class="callout warn">'+s.unidentifiedSamples+' 份大型真菌或地衣样品尚无明确种名，请在鉴定后补充；这些记录不会充入 400 种目标。</div>':"")+
    (s.pendingSamples?'<div class="callout warn">'+s.pendingSamples+' 份样品尚未确认已采集，请核对采样状态；其照片可查看，但不计入完成量。</div>':"")+
    (s.duplicateSpeciesGroups?'<div class="callout warn">'+s.duplicateSpeciesGroups+' 个档案存在相同明确学名或规范中文种名，目标种数已去重；请核对并统一物种号。分散档案的照片不会合并凑足 4 张。</div>':"")+
    (s.ambiguousSpeciesGroups?'<div class="callout warn">'+s.ambiguousSpeciesGroups+' 个档案的中文种名对应多个不同明确学名，且本档案缺少明确学名。请核实鉴定，暂不计为新增物种。</div>':"")+
    (items.length?'<div class="fungi-grid">'+items.map(group=>'<article class="card fungus-card">'+
      (group.photos[0]?'<div class="fungus-cover">'+photoImage(group.photos[0],group.label+' · '+group.photos[0].file.name)+'</div>':'<div class="fungus-cover fungus-no-photo">尚未上传照片</div>')+
      '<div class="card-pad"><h2>'+esc(group.label)+'</h2>'+(group.latin?'<p class="fine"><i>'+esc(group.latin)+'</i></p>':"")+
      (group.taxonCode?'<p class="fine muted">统一物种号 '+esc(group.taxonCode)+'</p>':"")+status(group)+
      '<p>'+group.samples.length+' 份样品 · '+group.photoCount+' 张照片<br>已采集且有位置 '+group.collectedLocatedPhotoCount+' / 至少 '+PHOTOS_PER_SPECIES+' 张'+(group.missingLocationPhotoCount?' · '+group.missingLocationPhotoCount+' 张待补位置':"")+'</p>'+
      btn("照片与位点","fungus-detail",{style:"small",attrs:{"data-key":group.key}})+'</div></article>').join("")+'</div>':empty(needle?"没有匹配的真菌记录":"暂无大型真菌或地衣档案","在样品中将生物类群设为“大型真菌”或“地衣”，补充种名、照片及关联位点。"))+
    '<div class="table-foot"><span>共 '+matches.length+' 个档案 · 第 '+(page+1)+' / '+pages+' 页</span><div class="actions">'+(page?btn("上一页","page",{style:"small",attrs:{"data-page":page-1}}):"")+(page<pages-1?btn("下一页","page",{style:"small",attrs:{"data-page":page+1}}):"")+'</div></div>';
}

function photoSource(source) {
  const {sample,point,located,collected}=source;
  return '<div class="photo-source">'+viewRecord(sample,'样品 '+nameOf(sample))+' · '+(point?viewRecord(point,'位点 '+shown(point.data.code)):"采样位点待关联")+
    '<p class="fine muted">'+sampleDetails(sample)+'</p>'+
    '<p class="fine muted">采样状态 '+display(sample.data.sampleStatus)+(collected?"":" · 不计入完成量，请核实是否已采集")+'</p>'+
    '<p class="fine muted">'+(located?'WGS84：'+point.data.lat.toFixed(6)+'，'+point.data.lng.toFixed(6):"坐标待补充；暂不计入有位置的照片")+'</p>'+
    (located?btn("在地图定位","map-point",{style:"small",icon:"map",attrs:{"data-id":point.id}}):"")+'</div>';
}

export function renderFungusDetail(group,ctx,{page=0}={}) {
  const pages=Math.max(1,Math.ceil(group.photos.length/PAGE_SIZE));
  page=Math.min(pages-1,Math.max(0,page));
  const photos=group.photos.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE);
  return '<div class="modal-body"><div class="pills">'+status(group)+badge(group.samples.length+' 份样品',"info")+'</div>'+
    '<p>'+display(group.species)+(group.latin?' · <i>'+esc(group.latin)+'</i>':"")+(group.taxonCode?' · 统一物种号 '+esc(group.taxonCode):"")+'</p>'+
    '<div class="callout">'+group.photoCount+' 张不同照片，其中 '+group.collectedLocatedPhotoCount+' 张来自已采集样品并关联有效采样坐标。每种要求至少 '+PHOTOS_PER_SPECIES+' 张已采集且有位置的照片。</div>'+
    (group.nameConflict?'<div class="callout warn">同一统一物种号下有不同学名，请核对鉴定与物种号后再计入目标。</div>':"")+
    (group.duplicateSpeciesName?'<div class="callout warn">此明确种名出现在多个档案，已按一个物种计数；请核对并统一物种号。照片完整目标需在统一档案后核对，不会跨档案自动凑数。</div>':"")+
    (group.ambiguousSpeciesName?'<div class="callout warn">此中文种名对应多个不同明确学名，本档案尚无明确学名可确定对应关系。请核实鉴定，暂不计为新增物种，照片与位点仍保留。</div>':"")+
    (group.pendingSamples?'<div class="callout warn">'+group.pendingSamples+' 份样品尚未确认已采集；照片及位点关联仍保留，完成量待核实。</div>':"")+
    '<section class="summary-block"><h3>样品与采样位点</h3><ul class="note-list">'+group.samples.map(sample=>{
      const point=ctx.find("point",sample.data.pointId);
      return '<li>'+viewRecord(sample,'样品 '+nameOf(sample))+' · '+sampleDetails(sample)+' · '+(point?viewRecord(point,'位点 '+shown(point.data.code)):"采样位点待关联")+'</li>';
    }).join("")+'</ul></section>'+
    (photos.length?'<div class="fungus-photos">'+photos.map(photo=>'<figure class="fungus-photo">'+photoImage(photo,group.label+' · '+photo.file.name)+'<figcaption><b>'+esc(photo.file.name)+'</b>'+photo.sources.map(photoSource).join("")+'<div class="pad-top">'+btn("打开原图","open-file",{style:"small",attrs:{"data-file":photo.file.id}})+'</div></figcaption></figure>').join("")+'</div>':'<p class="mini-empty">尚未上传该物种的样品照片。请在对应样品中上传。</p>')+
    '<div class="table-foot"><span>照片第 '+(page+1)+' / '+pages+' 页</span><div class="actions">'+(page?btn("上一页照片","fungus-photo-page",{style:"small",attrs:{"data-key":group.key,"data-page":page-1}}):"")+(page<pages-1?btn("下一页照片","fungus-photo-page",{style:"small",attrs:{"data-key":group.key,"data-page":page+1}}):"")+'</div></div></div>';
}

export function renderPointSamples(point,ctx) {
  if (!point) return '<p class="mini-empty">点击地图上的位点，查看其样品类型、重复和真菌照片。</p>';
  const samples=ctx.rows.filter(row=>row.kind==="sample"&&row.data.pointId===point.id).sort((a,b)=>String(a.data.code).localeCompare(String(b.data.code),"zh-CN",{numeric:true}));
  const photos=new Map();
  for (const sample of samples.filter(row=>["大型真菌","地衣"].includes(row.data.organismGroup))) for (const file of images(sample)) if (!photos.has(file.id)) photos.set(file.id,{file,sample});
  return '<section class="point-samples"><h3>位点 '+esc(shown(point.data.code))+' 的样品</h3><p class="fine muted">'+samples.length+' 份样品 · '+photos.size+' 张大型真菌与地衣照片'+(coordinate(point.data)?' · WGS84 '+point.data.lat.toFixed(6)+'，'+point.data.lng.toFixed(6):' · 位点坐标待补')+'</p>'+
    (samples.length?'<ul class="point-sample-list">'+samples.map(sample=>'<li>'+viewRecord(sample,'样品 '+nameOf(sample))+'<span>'+sampleDetails(sample)+'</span>'+badge(sample.data.sampleStatus)+'<small>'+display(sample.data.species)+'</small></li>').join("")+'</ul>':'<p class="mini-empty">该位点尚无关联样品。</p>')+
    (photos.size?'<div class="point-photo-grid">'+[...photos.values()].slice(0,4).map(({file,sample})=>'<figure>'+photoImage({file},shown(sample.data.species)+' · 样品 '+nameOf(sample))+'<figcaption>'+viewRecord(sample,'样品 '+nameOf(sample))+'<br>'+textBtn("查看原图","open-file",{"data-file":file.id})+'</figcaption></figure>').join("")+'</div>':"")+'</section>';
}
