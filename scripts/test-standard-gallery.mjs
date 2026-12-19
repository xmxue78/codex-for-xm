import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { STANDARD_OPTIONS, validateStandardData, validateStandardCollection, standardEligibility, standardSummary } from "../public/field/standard-gallery-schema.mjs";
import { renderStandardGallery, createStandardGalleryController } from "../public/field/standard-gallery.mjs";

const uuid=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0"),sha=n=>n.toString(16).padStart(64,"0");
function species(status="候选",number=1) {return {kind:"standardSpecies",id:uuid(number),revision:1,data:validateStandardData("standardSpecies",{code:"FSP-"+String(number).padStart(3,"0"),acceptedName:"Russula rosea",latin:"Russula rosea Pers.",species:"中文名待核实",taxonomyKey:"",aliases:[],organismGroup:"大型真菌",standardStatus:status,representativeBodyId:status==="正式"?uuid(2):"",expert:status==="正式"?"鉴定专家":"",reviewDate:status==="正式"?"2026-11-28":"",basis:status==="正式"?"形态与参考序列证据核查":""})};}
function body(number=2,speciesId=uuid(1)) {return {kind:"standardBody",id:uuid(number),revision:1,data:validateStandardData("standardBody",{code:"FSP-001-B"+String(number-1).padStart(3,"0"),speciesId,pointId:"",date:"2026-11-28",people:"调查人员",lat:27.7,lng:117.7,elevation:350,sameBodyConfirmed:"是"})};}
function photo(index=0,bodyId=uuid(2),offset=0) {return {kind:"standardPhoto",id:uuid(10+index+offset),revision:1,data:validateStandardData("standardPhoto",{code:"FSP-001-B"+(bodyId===uuid(2)?"001":"002")+"-IMG"+String(index+1).padStart(2,"0"),speciesId:uuid(1),bodyId,photoRole:STANDARD_OPTIONS.photoRole[index],roleAdjustment:"",sha256:sha(index+offset+1),pHash:"",photoStatus:"有效",photoQuality:"已人工核对",qualityReviewer:"照片核对人",qualityDate:"2026-11-28",qualityNotes:"实际核对清晰度、曝光、遮挡、比例尺及关键形态",files:[{id:uuid(30+index+offset),name:"photo.jpg",type:"image/jpeg",size:1}]})};}
const complete=()=>[species("正式"),body(),...[0,1,2,3].map(index=>photo(index))];

test("formal standard gallery excludes legacy sample, monitoring and reference photos",()=>{
  const rows=[species(),{kind:"sample",id:uuid(90),data:{idStatus:"已确认",files:[1,2,3,4]}},{kind:"fungusObservation",data:{species:"Russula rosea",photos:[1,2,3,4]}},{kind:"referenceReview",data:{referenceStatus:"可作形态参照"}}];
  const summary=standardSummary(rows);assert.equal(summary.completedSpecies,0);assert.equal(summary.validPhotos,0);assert.equal(summary.candidates,1);
});

test("only four reviewed unique photos on one confirmed body plus expert evidence count",()=>{
  const rows=complete(),summary=standardSummary(rows);assert.equal(summary.completedSpecies,1);assert.equal(summary.validPhotos,4);assert.equal(summary.remainingSpecies,399);
  for (const change of [r=>r[0].data.standardStatus="候选",r=>r[0].data.expert="",r=>r[1].data.sameBodyConfirmed="待确认",r=>r[2].data.photoQuality="待人工核对",r=>r[2].data.qualityNotes="",r=>r[0].data.acceptedName="Russula sp."]) {
    const changed=structuredClone(rows);change(changed);assert.equal(standardSummary(changed).completedSpecies,0);
  }
});

test("two bodies cannot pool two photos each into a standard set",()=>{
  const rows=complete();rows.push(body(3));rows[4].data.bodyId=uuid(3);rows[5].data.bodyId=uuid(3);
  assert.equal(standardSummary(rows).completedSpecies,0);
  assert.throws(()=>validateStandardCollection("standardSpecies",rows[0].data,rows,{id:rows[0].id}),/恰好4张/);
});

test("fifth active photo and repeated required view are blocked",()=>{
  const rows=complete(),fifth={...photo(0,uuid(2),100).data,photoRole:"类群调整",roleAdjustment:"特殊形态第五部位"};
  assert.throws(()=>validateStandardCollection("standardPhoto",fifth,rows,{id:uuid(110)}),/已有4张/);
  assert.throws(()=>validateStandardCollection("standardPhoto",photo(0,uuid(2),100).data,rows.slice(0,3),{id:uuid(110)}),/相同照片类型/);
});

test("exact SHA-256 duplicate is rejected across bodies, including retained retired evidence",()=>{
  const rows=[...complete(),body(3)],copy=photo(0,uuid(3),100).data;copy.sha256=rows[2].data.sha256;rows[2].data.photoStatus="停用";
  assert.throws(()=>validateStandardCollection("standardPhoto",copy,rows,{id:uuid(110)}),/原图已经登记/);
});

test("accepted-name authority, explicit synonyms and taxonomy IDs detect duplicate species",()=>{
  const first=species();first.data.aliases=["Russula rosacea"];
  for (const name of ["Russula rosea Pers.","Russula rosacea"]) {
    const incoming=species().data;incoming.code="FSP-002";incoming.acceptedName=name;incoming.latin=name;
    assert.throws(()=>validateStandardCollection("standardSpecies",incoming,[first],{id:uuid(50)}),/异名或分类标识/);
  }
  first.data.taxonomyKey="GBIF:123";const incoming={...species().data,code:"FSP-002",acceptedName:"Lactarius deliciosus",latin:"Lactarius deliciosus",taxonomyKey:"gbif:123"};
  assert.throws(()=>validateStandardCollection("standardSpecies",incoming,[first],{id:uuid(50)}),/分类标识/);
  assert.equal(standardSummary([...complete(),{...species("正式",50),data:{...species("正式",50).data,aliases:["Russula rosea"]}}]).completedSpecies,1);
});

test("formal cap rejects species 401 while preserving unlimited candidates",()=>{
  const alpha=n=>String.fromCharCode(97+Math.floor(n/26))+String.fromCharCode(97+n%26);
  const existing=Array.from({length:400},(_,index)=>({kind:"standardSpecies",id:uuid(1000+index),data:{standardStatus:"正式",acceptedName:"Genus a"+alpha(index),aliases:[]}}));
  const incoming=species("正式").data;incoming.acceptedName="Genus novum";incoming.latin="Genus novum";
  assert.throws(()=>validateStandardCollection("standardSpecies",incoming,existing,{id:uuid(1)}),/已达400种/);
  incoming.standardStatus="候选";assert.equal(validateStandardCollection("standardSpecies",incoming,existing,{id:uuid(1)}).standardStatus,"候选");
});

test("replacement waits for a new complete body; old evidence remains separate",()=>{
  const rows=complete(),replacement=body(3);rows.push(replacement,photo(0,replacement.id,100),photo(1,replacement.id,100));
  const updated={...rows[0].data,representativeBodyId:replacement.id};
  assert.throws(()=>validateStandardCollection("standardSpecies",updated,rows,{id:rows[0].id}),/恰好4张/);
  assert.equal(standardSummary(rows).validPhotos,4);
  rows.push(photo(2,replacement.id,100),photo(3,replacement.id,100));
  rows[0].data=validateStandardCollection("standardSpecies",updated,rows,{id:rows[0].id});
  assert.equal(standardSummary(rows).validPhotos,4);assert.equal(standardSummary(rows).photos.length,8);
});

test("image replacement, cross-species attachment and malformed review fail",()=>{
  const original=photo().data;
  assert.throws(()=>validateStandardData("standardPhoto",{...original,sha256:sha(888)},original),/不可覆盖替换/);
  assert.throws(()=>validateStandardData("standardPhoto",{...original,files:[]}),/一张原始图片/);
  assert.throws(()=>validateStandardData("standardPhoto",{...original,qualityReviewer:""}),/质量核对人/);
  assert.throws(()=>validateStandardData("standardPhoto",{...original,pHash:"未计算"}),/未计算时请留空/);
  assert.throws(()=>validateStandardCollection("standardPhoto",{...original,speciesId:uuid(55)},[body()],{id:uuid(10)}),/关联不一致/);
});

test("standard upload computes the actual file hash and saves a blob without inventing quality",async t=>{
  const oldDocument=globalThis.document,oldFormData=globalThis.FormData,listeners=new Map(),rows=[species(),body()];
  globalThis.document={addEventListener:(name,handler)=>listeners.set(name,handler),removeEventListener:name=>listeners.delete(name)};
  globalThis.FormData=class extends Map {constructor(form){super(Object.entries(form.values));}};
  t.after(()=>{globalThis.document=oldDocument;globalThis.FormData=oldFormData;});
  const file=new File([new Uint8Array([255,216,255,217])],"actual.jpg",{type:"image/jpeg"});let saved;
  const controller=createStandardGalleryController({modal:()=>{},getRows:()=>rows,saveRecord:async operation=>{saved=operation;rows.push({kind:operation.kind,id:operation.id,revision:1,data:operation.data});return rows.at(-1);},onSaved:()=>{}});
  controller.handle("standard-new-photo",uuid(2));
  const error={hidden:true},button={disabled:false},dialog={open:true,close(){this.open=false;}};
  await listeners.get("submit")({preventDefault(){},target:{id:"standard-form",values:{photo:file,photoRole:"外部形态",roleAdjustment:"",notes:"现场上传"},querySelector:selector=>selector==="#standard-error"?error:button,closest:()=>dialog}});
  assert.equal(error.hidden,true,error.textContent);assert.equal(dialog.open,false);
  assert.equal(saved.data.sha256,createHash("sha256").update(Buffer.from(await file.arrayBuffer())).digest("hex"));
  assert.equal(saved.files[0].blob,file);assert.equal(saved.data.photoStatus,"待审核");assert.equal(saved.data.photoQuality,"待人工核对");assert.equal(saved.data.pHash,"");assert.equal(standardSummary(rows).completedSpecies,0);
  controller.dispose();assert.equal(listeners.size,0);
});

test("gallery escapes user-entered names and keeps standard and monitoring instructions distinct",()=>{
  const row=species();row.data.species='<img src=x onerror="bad">';const page=renderStandardGallery({rows:[row]});
  assert.ok(page.includes("&lt;img"));assert.ok(!page.includes('<img src=x'));assert.ok(page.includes("固定监测照片"));assert.ok(page.includes("同一代表子实体4张"));
});
