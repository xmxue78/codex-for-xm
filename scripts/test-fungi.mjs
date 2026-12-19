import assert from "node:assert/strict";
import test from "node:test";
import { buildFungiCatalog, renderFungiCatalog, renderFungusDetail, renderPointSamples } from "../public/field/fungi.mjs";

const point=(code="P1",data={})=>({kind:"point",id:crypto.randomUUID(),data:{code,lat:27.7,lng:117.9,...data}});
const image=(name="photo.jpg",type="image/jpeg")=>({id:crypto.randomUUID(),name,type,size:128});
const sample=(data={})=>({kind:"sample",id:crypto.randomUUID(),data:{code:"1",organismGroup:"大型真菌",species:"香菇",latin:"Lentinula edodes",idStatus:"已确认",sampleType:"子实体",replicate:1,sampleStatus:"已采集",files:[],...data}});
const context=rows=>({rows,filters:{},page:0,find:(kind,id)=>rows.find(row=>row.kind===kind&&row.id===id)});

test("confirmed collected lichens share the 400-species target and require four positioned photos",()=>{
  const p=point(),fungus=sample({pointId:p.id,files:Array.from({length:4},()=>image())});
  const lichen=sample({code:"2",organismGroup:"地衣",species:"",latin:"Parmotrema testense",pointId:p.id,files:Array.from({length:4},()=>image())});
  const pending=sample({code:"3",organismGroup:"地衣",species:"",latin:"Cladonia testensis",idStatus:"初步鉴定",pointId:p.id,files:Array.from({length:4},()=>image())});
  const rows=[p,fungus,lichen,pending],result=buildFungiCatalog(rows);
  assert.equal(result.summary.confirmedSpecies,2);assert.equal(result.summary.completeSpecies,2);assert.equal(result.summary.remainingSpecies,398);
  const located=renderPointSamples(p,context([p,lichen]));
  assert.ok(located.includes(lichen.data.files[0].id));
  assert.match(located,/4 张大型真菌与地衣照片/);
  const markup=renderFungiCatalog(context(rows));assert.match(markup,/大型真菌与地衣/);
});

test("fungal species target counts only confirmed explicit species and unique located images",()=>{
  const p=point(),photos=Array.from({length:4},()=>image()),a=sample({pointId:p.id,files:[...photos,image("notes.pdf","application/pdf")]}),b=sample({code:"2",pointId:p.id,files:[photos[0]]});
  const {groups,summary}=buildFungiCatalog([p,a,b]);
  assert.equal(groups.length,1); assert.equal(groups[0].photoCount,4); assert.equal(groups[0].locatedPhotoCount,4);
  assert.equal(groups[0].photos[0].sources.length,2); assert.equal(groups[0].complete,true);
  assert.equal(groups[0].collectedLocatedPhotoCount,4);
  assert.equal(summary.targetSpecies,400); assert.equal(summary.targetPhotosPerSpecies,4); assert.equal(summary.confirmedSpecies,1);
  assert.equal(summary.completeSpecies,1); assert.equal(summary.remainingSpecies,399); assert.equal(summary.photoCount,4);
});

test("missing points and incomplete coordinates never count as located photos",()=>{
  const p=point("P2",{lng:null}),photos=Array.from({length:4},()=>image()),a=sample({pointId:p.id,files:photos}),b=sample({code:"2",pointId:"missing",files:[image()]});
  const {groups,summary}=buildFungiCatalog([p,a,b]);
  assert.equal(groups[0].photoCount,5); assert.equal(groups[0].locatedPhotoCount,0); assert.equal(groups[0].complete,false);
  assert.equal(summary.missingLocationPhotoCount,5);
  const markup=renderFungusDetail(groups[0],context([p,a,b]));
  assert.match(markup,/坐标待补充/); assert.doesNotMatch(markup,/data-action="map-point"/);
});

test("same image shared by samples keeps every actual association without double counting",()=>{
  const p=point(),photo=image(),a=sample({pointId:p.id,files:[photo]}),b=sample({code:"2",files:[photo]});
  const {groups}=buildFungiCatalog([p,a,b]);
  assert.equal(groups[0].photoCount,1); assert.equal(groups[0].locatedPhotoCount,1);
  assert.equal(groups[0].photos[0].sources[0].point.id,p.id); assert.equal(groups[0].photos[0].sources[1].point,undefined);
  const markup=renderFungusDetail(groups[0],context([p,a,b]));
  assert.match(markup,new RegExp('data-id="'+p.id+'"')); assert.match(markup,/样品 1/); assert.match(markup,/样品 2/);
});

test("non-fungal, provisional, genus-only and unidentified records do not fill the 400 species goal",()=>{
  const rows=[sample({organismGroup:"其他"}),sample({organismGroup:"待核实"}),sample({latin:"Russula sp.",species:"红菇属",idStatus:"已确认"}),sample({latin:"",species:"未定种",idStatus:"已确认"}),sample({latin:"Russula",species:"",idStatus:"已确认"}),sample({latin:"Amanita muscaria",species:"毒蝇鹅膏",idStatus:"初步鉴定"})];
  const {summary}=buildFungiCatalog(rows);
  assert.equal(summary.fungalSamples,4); assert.equal(summary.confirmedSpecies,0); assert.equal(summary.unidentifiedSamples,3);
});

test("planned samples cannot fill confirmed species or located photo targets",()=>{
  const p=point(),a=sample({sampleStatus:"计划采样",pointId:p.id,files:Array.from({length:4},()=>image())});
  const {groups,summary}=buildFungiCatalog([p,a]);
  assert.equal(groups.length,1); assert.equal(summary.confirmedSpecies,0); assert.equal(summary.completeSpecies,0); assert.equal(summary.photoCount,4); assert.equal(summary.collectedLocatedPhotoCount,0);
});

test("unverified and missing collection states preserve photos and links without contributing completion",()=>{
  const p=point(),a=sample({sampleStatus:"待核实",pointId:p.id,files:Array.from({length:4},()=>image())}),b=sample({code:"2",sampleStatus:undefined,pointId:p.id,files:[image()]});
  const rows=[p,a,b],{groups,summary}=buildFungiCatalog(rows),group=groups[0];
  assert.equal(group.photos.length,5); assert.equal(group.locatedPhotoCount,5); assert.equal(group.collectedLocatedPhotoCount,0);
  assert.equal(summary.confirmedSpecies,0); assert.equal(summary.completeSpecies,0); assert.equal(summary.pendingSamples,2);
  const detail=renderFungusDetail(group,context(rows)),pointMarkup=renderPointSamples(p,context(rows));
  assert.match(detail,/不计入完成量/); assert.match(detail,new RegExp('data-id="'+p.id+'"')); assert.match(detail,/采样状态 待核实/);
  assert.match(pointMarkup,/data-photo-id=/); assert.match(renderFungiCatalog(context(rows)),/尚未确认已采集/);
  const actual=sample({code:"3",pointId:p.id,files:[image()]});
  const mixed=buildFungiCatalog([...rows,actual]);
  assert.equal(mixed.summary.confirmedSpecies,1); assert.equal(mixed.groups[0].collectedLocatedPhotoCount,1); assert.equal(mixed.summary.completeSpecies,0);
});

test("a shared photo needs collection status and coordinate on the same source sample",()=>{
  const p=point(),photo=image(),a=sample({sampleStatus:"待核实",pointId:p.id,files:[photo]}),b=sample({code:"2",files:[photo]});
  const {groups}=buildFungiCatalog([p,a,b]);
  assert.equal(groups[0].photoCount,1); assert.equal(groups[0].locatedPhotoCount,1); assert.equal(groups[0].collectedLocatedPhotoCount,0);
});

test("explicit taxon codes preserve distinct species while equal codes combine records",()=>{
  const a=sample({taxonCode:"F001"}),b=sample({code:"2",taxonCode:"F002"}),c=sample({code:"3",taxonCode:" f001 ",latin:""});
  const {groups}=buildFungiCatalog([a,b,c]);
  assert.equal(groups.length,2); assert.equal(groups.find(group=>group.key==="code:f001").samples.length,2);
  const conflict=buildFungiCatalog([a,sample({code:"4",taxonCode:"F001",latin:"Ganoderma lingzhi"})]).groups[0];
  assert.equal(conflict.nameConflict,true); assert.equal(conflict.confirmed,false);
});

test("unnamed samples stay separate and do not disappear into one invented taxon",()=>{
  const {groups,summary}=buildFungiCatalog([sample({species:"",latin:""}),sample({code:"2",species:"待核实",latin:""})]);
  assert.equal(groups.length,2); assert.equal(summary.namedSpecies,0); assert.equal(summary.confirmedSpecies,0);
});

test("400 confirmed species each with four located photos meets the goal without loading all images",()=>{
  const p=point(),rows=[p,...Array.from({length:400},(_,i)=>sample({code:String(i+1),taxonCode:"F"+(i+1),species:"合成物种"+(i+1),latin:"",pointId:p.id,files:Array.from({length:4},()=>image())}))];
  const {summary}=buildFungiCatalog(rows);
  assert.equal(summary.confirmedSpecies,400); assert.equal(summary.completeSpecies,400); assert.equal(summary.photoCount,1600); assert.equal(summary.remainingSpecies,0);
  const markup=renderFungiCatalog(context(rows));
  assert.equal((markup.match(/data-photo-id=/g)||[]).length,12); assert.match(markup,/400 \/ 400/);
});

test("same scientific species across taxon archives counts once and cannot combine incomplete photo sets",()=>{
  const p=point(),a=sample({taxonCode:"F1",pointId:p.id,files:[image(),image()]}),b=sample({code:"2",taxonCode:"F2",latin:"Lentinula edodes (Berk.) Pegler",pointId:p.id,files:[image(),image()]});
  const {groups,summary}=buildFungiCatalog([p,a,b]);
  assert.equal(groups.length,2); assert.equal(summary.confirmedSpecies,1); assert.equal(summary.completeSpecies,0);
  assert.equal(summary.duplicateScientificGroups,2); assert.ok(groups.every(group=>group.duplicateScientificName && !group.complete));
  assert.match(renderFungusDetail(groups[0],context([p,a,b])),/不会跨档案自动凑数/);
  const combined=buildFungiCatalog([p,a,{...b,data:{...b.data,taxonCode:"F1"}}]);
  assert.equal(combined.groups.length,1); assert.equal(combined.summary.confirmedSpecies,1); assert.equal(combined.summary.completeSpecies,1);
});

test("the same normalized Chinese species across taxon codes counts once and requires archive reconciliation",()=>{
  const p=point(),a=sample({taxonCode:"F1",latin:"",pointId:p.id,files:Array.from({length:4},()=>image())}),b=sample({code:"2",taxonCode:"F2",species:" 香 菇 ",latin:"",pointId:p.id,files:Array.from({length:4},()=>image())});
  const {groups,summary}=buildFungiCatalog([p,a,b]);
  assert.equal(groups.length,2); assert.equal(summary.confirmedSpecies,1); assert.equal(summary.completeSpecies,0);
  assert.equal(summary.duplicateSpeciesGroups,2); assert.ok(groups.every(group=>group.duplicateSpeciesName&&!group.complete));
  assert.match(renderFungiCatalog(context([p,a,b])),/规范中文种名/);
  const incomplete=buildFungiCatalog([p,{...a,data:{...a.data,files:a.data.files.slice(0,2)}},{...b,data:{...b.data,files:b.data.files.slice(0,2)}}]);
  assert.equal(incomplete.summary.completeSpecies,0);
});

test("matching Chinese names with and without a scientific name share one species identity without pooling photos",()=>{
  const p=point(),a=sample({taxonCode:"F1",pointId:p.id,files:Array.from({length:4},()=>image())}),b=sample({code:"2",taxonCode:"F2",species:" 香 菇 ",latin:"",pointId:p.id,files:Array.from({length:4},()=>image())});
  const {groups,summary}=buildFungiCatalog([p,a,b]);
  assert.equal(groups.length,2); assert.equal(summary.confirmedSpecies,1); assert.equal(summary.completeSpecies,0);
  assert.equal(new Set(groups.map(group=>group.speciesKey)).size,1); assert.ok(groups.every(group=>group.duplicateSpeciesName&&!group.complete));
  assert.equal(groups.find(group=>group.key==="code:f2").latin,"");
  const incomplete=buildFungiCatalog([p,{...a,data:{...a.data,files:a.data.files.slice(0,2)}},{...b,data:{...b.data,files:b.data.files.slice(0,2)}}]);
  assert.equal(incomplete.summary.confirmedSpecies,1); assert.equal(incomplete.summary.completeSpecies,0);
});

test("an ambiguous Chinese name cannot add an extra species when multiple scientific species use it",()=>{
  const p=point(),a=sample({taxonCode:"F1",pointId:p.id,files:Array.from({length:4},()=>image())}),b=sample({code:"2",taxonCode:"F2",latin:"Pleurotus ostreatus",pointId:p.id,files:Array.from({length:4},()=>image())}),c=sample({code:"3",taxonCode:"F3",latin:"",pointId:p.id,files:Array.from({length:4},()=>image())});
  const rows=[p,a,b,c],{groups,summary}=buildFungiCatalog(rows),unknown=groups.find(group=>group.key==="code:f3");
  assert.equal(groups.length,3); assert.equal(summary.confirmedSpecies,2); assert.equal(summary.completeSpecies,2);
  assert.equal(summary.ambiguousSpeciesGroups,1); assert.equal(unknown.confirmed,false); assert.equal(unknown.complete,false);
  assert.equal(unknown.photos.length,4); assert.match(renderFungusDetail(unknown,context(rows)),/暂不计为新增物种/);
  assert.match(renderFungiCatalog(context(rows)),/中文种名对应多个不同明确学名/);
});

test("season is displayed for photos and point samples without inferring missing values",()=>{
  const p=point(),a=sample({season:"干季",pointId:p.id,files:[image()]}),b=sample({code:"2",season:"湿季",pointId:p.id,files:[image()]}),c=sample({code:"3",pointId:p.id,files:[image()]}),ctx=context([p,a,b,c]);
  const {groups}=buildFungiCatalog(ctx.rows);
  assert.equal(groups.length,1); assert.equal(groups[0].photoCount,3);
  const detail=renderFungusDetail(groups[0],ctx),pointMarkup=renderPointSamples(p,ctx);
  for (const markup of [detail,pointMarkup]) {
    assert.match(markup,/季节 干季/); assert.match(markup,/季节 湿季/); assert.match(markup,/季节 待核实/);
  }
});

test("detail photo pages and point previews are bounded and keep sample-position links",()=>{
  const p=point(),a=sample({pointId:p.id,files:Array.from({length:16},()=>image())}),ctx=context([p,a]),group=buildFungiCatalog(ctx.rows).groups[0];
  const first=renderFungusDetail(group,ctx),second=renderFungusDetail(group,ctx,{page:1});
  assert.equal((first.match(/data-photo-id=/g)||[]).length,12); assert.equal((second.match(/data-photo-id=/g)||[]).length,4);
  assert.match(first,/fungus-photo-page/); assert.match(first,/下一页照片/); assert.match(second,/上一页照片/);
  const pointMarkup=renderPointSamples(p,ctx);
  assert.equal((pointMarkup.match(/data-photo-id=/g)||[]).length,4); assert.match(pointMarkup,/子实体 · 重复 1/);
});

test("catalog search matches species, sample and point, and content is escaped",()=>{
  const p=point('<P>'),a=sample({code:'<1>',species:'<script>alert(1)</script>',latin:"",pointId:p.id,files:[image('<x>.jpg')]}),ctx=context([p,a]);
  ctx.filters.q='<P>';
  const markup=renderFungiCatalog(ctx),detail=renderFungusDetail(buildFungiCatalog(ctx.rows).groups[0],ctx);
  assert.match(markup,/&lt;script&gt;/); assert.doesNotMatch(markup,/<script>/);
  assert.match(detail,/&lt;x&gt;\.jpg/); assert.match(detail,/&lt;P&gt;/); assert.match(detail,/&lt;1&gt;/);
  ctx.filters.q='no-match'; assert.match(renderFungiCatalog(ctx),/没有匹配/);
});
