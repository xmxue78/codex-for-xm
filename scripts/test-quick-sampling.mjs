import test from "node:test";
import {quickControllerDocument} from "./fixtures/quick-controller-dom.mjs";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {makeQuickGroup,makeQuickSamples,quickGroupSlots,quickSamplingSummary,quickPhotoTarget,quickPhotosForSample,renderQuickSamplingPage,createQuickSamplingController} from "../public/field/quick-sampling.mjs";
import {validateQuickData,validateQuickLinks} from "../public/field/quick-sampling-schema.mjs";
import {quickPhotoBatches,createQuickPhotoArchive,QUICK_PHOTO_BATCH_BYTES} from "../public/field/quick-photo-export.mjs";
import {CFB} from "../public/field/vendor/xlsx.mjs";
import {PLANNED_POINTS} from "../public/field/planned-points.mjs";
import {quickPointChoices,resolveQuickPoint} from "../public/field/quick-points.mjs";
import {SOIL_COLOR_CHIPS} from "../public/field/soil-color-reference.mjs";
import {nearestSoilColor} from "../public/field/soil-color.mjs";
const uuid=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0"),hash=bytes=>createHash("sha256").update(bytes).digest("hex");
function context(pair=false){const point={...structuredClone(PLANNED_POINTS[0]),revision:1},event={kind:"samplingEvent",id:uuid(2),revision:1,data:validateQuickData("samplingEvent",{code:"EVENT-1",pointId:point.id,startedAt:"2026-11-28T17:00:00Z",eventStatus:"进行中",habitat:"常绿阔叶林",samplingTeam:"甲队",people:"真实调查员",pendingWaypointName:"GPS-待回传",files:[]})},made=makeQuickGroup({rows:[point,event],event,sampleTypeCode:"RS",pair,substrate:"土壤",depthCm:5}),rows=[point,event,...made.records.map(row=>({...row,revision:1}))],slots=quickGroupSlots(rows,made.selectedId),labels=Array.from({length:30},(_,index)=>({id:uuid(100+index),serial:index+1,status:"未绑定",sample_id:null,team:"甲队"}));return {point,event,made,rows,slots,labels};}
const sampleInput=c=>({slots:c.slots,rows:c.rows,labels:c.labels,entries:{[c.slots[0].id]:"0001"},team:"甲队",confirmed:true,independent:true,people:"真实调查员",time:"2026-11-28T17:10:00Z"});
function photo(c,id=300,extra={}){const bytes=Buffer.from("synthetic-original-byte-fixture"),file={id:uuid(id+1),name:"原图测试.png",type:"image/png",size:bytes.length};return {row:{kind:"fieldPhoto",id:uuid(id),revision:1,data:validateQuickData("fieldPhoto",{code:"PHOTO-"+id,pointId:c.point.id,eventId:c.event.id,photoCategory:"样品",date:"2026-11-29",people:"真实调查员",sha256:hash(bytes),files:[file],...extra})},bytes,file};}

test("ordinary and fungal actions create only three/twelve slots, preserving actual context without phantom samples",()=>{
  for(const paired of [false,true]){const c=context(paired);assert.equal(quickGroupSlots(c.rows,"").length,0);assert.equal(c.made.records.filter(row=>row.kind==="sample").length,0);assert.equal(c.slots.length,paired?12:3);assert.equal(quickSamplingSummary(c.rows).actual,0);assert.ok(c.slots.every(row=>row.data.date==="2026-11-29"&&row.data.depthCm===5));if(paired)for(let n=1;n<=4;n++){const set=c.slots.filter(row=>row.data.replicate===n);assert.deepEqual(set.map(row=>row.data.sampleTypeCode),["CAP","STI","FSB"]);assert.equal(new Set(set.map(row=>row.data.samplingBodyId)).size,1);}}
});

test("partial nonconsecutive physical labels are allowed; unchecked units and missing measurements stay unverified",()=>{
  const c=context(),input=sampleInput(c);input.entries[c.slots[1].id]="0009";input.independent=false;const samples=makeQuickSamples(input);assert.deepEqual(samples.map(row=>row.data.code),["0001","0009"]);assert.ok(samples.every(row=>row.data.originalClass==="待核实"&&row.data.independenceBasis===""&&row.data.date==="2026-11-29"));assert.ok(samples.every(row=>row.data.lat===undefined&&row.data.value===undefined));assert.equal(samples[0].data.eventId,c.event.id);assert.equal(samples[0].data.samplingSlotId,c.slots[0].id);
  const rows=[...c.rows,...samples];assert.equal(quickSamplingSummary(rows).actual,2);assert.equal(quickSamplingSummary(rows.map(r=>r.id===samples[0].id?{...r,data:{...r.data,sampleLifeStatus:"作废"}}:r)).actual,1);
});

test("manual numbers require confirmation, enforce 1–3600, normalize leading zeros and protect live slots",()=>{
  const c=context(),input=sampleInput(c);assert.throws(()=>makeQuickSamples({...input,confirmed:false}),/核对/);assert.doesNotThrow(()=>makeQuickSamples({...input,team:""}));assert.throws(()=>makeQuickSamples({...input,entries:{[c.slots[0].id]:"3601"}}),/1–3600/);assert.throws(()=>makeQuickSamples({...input,entries:{[c.slots[0].id]:"1",[c.slots[1].id]:"0001"}}),/重复/);
  const existing=makeQuickSamples(input)[0];assert.throws(()=>makeQuickSamples({...input,rows:[...c.rows,existing],entries:{[c.slots[0].id]:"0002"}}),/已有实体样品/);c.labels[0].status="已删除";assert.doesNotThrow(()=>makeQuickSamples({...input,labels:[]}));assert.equal(existing.data.numberingMode,"manual-3600");assert.equal(existing.data.labelId,undefined);
});

test("date rollover, attachment metadata, parent redirects and original-photo replacement are rejected",()=>{
  const c=context(),p=photo(c);assert.throws(()=>validateQuickData("samplingEvent",{...c.event.data,startedAt:"2026-02-30T10:00:00Z"}),/实际开始时间/);assert.throws(()=>validateQuickData("samplingEvent",{...c.event.data,startedAt:"2026-11-28T10:00:00"}),/实际开始时间/);assert.throws(()=>validateQuickData("fieldPhoto",{...p.row.data,files:[{...p.file,size:0}]}),/附件信息/);assert.throws(()=>validateQuickData("fieldPhoto",{...p.row.data,sha256:"f".repeat(64)},p.row.data),/不可覆盖替换/);assert.throws(()=>validateQuickData("samplingSlot",{...c.slots[0].data,eventId:uuid(999)},c.slots[0].data),/不能改挂/);
});

test("photos have explicit event/group/slot/sample targets and pre-bind slot photos follow the later physical sample",()=>{
  const c=context(),slot=c.slots[0],target=quickPhotoTarget(c.rows,c.event,"samplingSlot:"+slot.id),p=photo(c,300,target);validateQuickLinks("fieldPhoto",p.row.data,c.rows);const sample=makeQuickSamples(sampleInput(c))[0];const rows=[...c.rows,p.row,sample];assert.equal(quickPhotosForSample(rows,sample.id)[0].id,p.row.id);assert.equal(p.row.data.sampleId,"");assert.equal(p.row.data.samplingSlotId,slot.id);assert.equal(quickPhotoTarget(rows,c.event,"sample:"+sample.id).sampleId,sample.id);
  assert.throws(()=>quickPhotoTarget(rows,{...c.event,id:uuid(900)},"samplingSlot:"+slot.id),/当前采样事件/);assert.throws(()=>validateQuickLinks("fieldPhoto",{...p.row.data,sampleId:uuid(999)},rows),/照片与实际样品/);
});

test("real photo archives retain exact original bytes, UTF8 manifest and reject missing or mismatched originals",async()=>{
  const c=context(),p=photo(c),zip=await createQuickPhotoArchive([p.row],async()=>new Blob([p.bytes],{type:p.file.type})),parsed=CFB.read(new Uint8Array(await zip.arrayBuffer()),{type:"buffer"}),name=p.row.id+".png";assert.deepEqual(Buffer.from(CFB.find(parsed,name).content),p.bytes);const manifest=new TextDecoder().decode(CFB.find(parsed,"manifest.csv").content);assert.match(manifest,/原图测试.png/);assert.ok(manifest.includes(p.row.data.sha256));assert.equal(zip.type,"application/zip");
  await assert.rejects(createQuickPhotoArchive([p.row],async()=>null),/未完整取得/);await assert.rejects(createQuickPhotoArchive([p.row],async()=>new Blob(["x".repeat(p.bytes.length)])),/校验失败/);
});

test("photo ZIP batches bound bytes and count without dropping any actual record",()=>{
  const c=context(),photos=Array.from({length:17},(_,n)=>photo(c,300+n*2).row),batches=quickPhotoBatches(photos);assert.deepEqual(batches.map(batch=>batch.length),[8,8,1]);assert.equal(batches.flat().length,17);const huge=structuredClone(photos[0]);huge.data.files[0].size=QUICK_PHOTO_BATCH_BYTES+1;assert.throws(()=>quickPhotoBatches([huge]),/大小限制/);
});

function browser(t,c=context(),{stale=false,beforeSave,canPersist=true,analyzeSoil,onGPSPhotoFile}={}) {
  const original={document:globalThis.document,FormData:globalThis.FormData},listeners=new Map(),checkbox={checked:true},inputs=new Map(),state={rows:c.rows,labels:c.labels,quick:{pointChoice:c.point.id,eventId:c.event.id,groupId:c.made.selectedId,entries:{},common:{}}},cache=new Map(),operations=[],messages=[],downloads=[],instruments=[],renderChanges=[],batches=[],stored=new Map(c.rows.map(row=>[row.kind+":"+row.id,row])),blobs=new Map();
  globalThis.document={addEventListener:(name,handler)=>listeners.set(name,handler),removeEventListener:name=>listeners.delete(name),querySelector:selector=>selector==='[data-quick="confirmed"]'?checkbox:selector.startsWith('[data-quick-code="')?inputs.get(selector):null};
  globalThis.FormData=class extends Map {constructor(form){super(Object.entries(form.values));}};
  async function saveRecord(op){operations.push(op);await beforeSave?.(op);const key=op.kind+":"+op.id,prior=stored.get(key);assert.equal(op.base,prior?.revision||0,"must use actual revision");const row={kind:op.kind,id:op.id,revision:op.base+1,data:op.data};stored.set(key,row);for(const file of op.files||[])blobs.set(file.id,file.blob);if(!stale){const index=state.rows.findIndex(item=>item.kind===row.kind&&item.id===row.id);state.rows=index<0?[...state.rows,row]:state.rows.map((r,i)=>i===index?row:r);}return row;}
  const nodes=new Map([["q-number",{value:c.point.data.code,focus(){},select(){},scrollIntoView(){}}],["q-original",checkbox]]),modals=[];
  globalThis.document=quickControllerDocument({listeners,nodes,query:globalThis.document.querySelector});
  const controller=createQuickSamplingController({getState:()=>state,modal:(...args)=>modals.push(args),saveRecord,analyzeSoil,onGPSPhotoFile,canPersist:()=>canPersist,saveBatch:async(records,files=[])=>{batches.push(records);const saved=[];for(const row of records)saved.push(await saveRecord({kind:row.kind,id:row.id,base:0,data:row.data,files:files.filter(file=>row.data.files?.some(meta=>meta.id===file.id))}));return saved;},onChange:options=>renderChanges.push(options),onInstrument:context=>instruments.push(context),toast:text=>messages.push(text),readCache:async key=>cache.get(key),writeCache:async(key,value)=>cache.set(key,structuredClone(value)),readAttachment:async file=>blobs.get(file.id),download:(name,blob)=>downloads.push({name,blob})});
  t.after(()=>{controller.dispose();globalThis.document=original.document;globalThis.FormData=original.FormData;});return {controller,modals,nodes,async save(action="quick-save-page"){await controller.handle(action);if(modals.at(-1)?.[2]?.type==="q-review"&&(state.quick.confirmed||!Object.values(state.quick.entries||{}).some(Boolean)))await controller.handle("quick-commit");},listeners,checkbox,inputs,state,cache,operations,messages,stored,downloads,blobs,instruments,renderChanges,batches};
}

test("manual edits and external scans cancel the visible confirmation checkbox; pending label flows into a later group",async t=>{
  const c=context(),b=browser(t,c);b.state.quick.confirmed=true;const slot=c.slots[0];await b.listeners.get("input")({type:"input",target:{dataset:{quickCode:slot.id},value:"0009"}});assert.equal(b.checkbox.checked,false);assert.equal(b.state.quick.confirmed,false);
  b.state.quick.groupId="";b.state.quick.entries={};b.checkbox.checked=true;await b.controller.useLabel({serial:1,labelId:c.labels[0].id});assert.ok(b.state.quick.pendingLabel);assert.equal(b.checkbox.checked,false);b.state.quick.sampleTypeCode="BS";await b.controller.handle("quick-add-group");const slots=quickGroupSlots(b.state.rows,b.state.quick.groupId);assert.equal(b.state.quick.entries[slots[0].id],"0001");assert.equal(b.state.quick.pendingLabel,undefined);assert.equal(b.state.rows.filter(row=>row.kind==="sample").length,0);
});

test("update checkpoints keep unsaved sample numbers and common habitat without creating formal samples",async t=>{
  const c=context(),b=browser(t,c);b.state.quick.entries[c.slots[0].id]="0009";b.state.quick.common={habitat:"常绿阔叶林",microhabitat:"现场草稿"};
  await b.controller.flushDraft();const saved=b.cache.get("quickSamplingDraft");
  assert.equal(saved.entries[c.slots[0].id],"0009");assert.equal(saved.common.habitat,"常绿阔叶林");assert.equal(saved.eventId,c.event.id);assert.equal(b.operations.length,0);
});

test("common save returns its actual new revision so end-event does not depend on UI refresh timing",async t=>{
  const c=context(),b=browser(t,c,{stale:true});b.state.quick.common={weather:"晴"};await b.save("quick-end");assert.deepEqual(b.operations.map(op=>op.base),[1,2]);assert.equal(b.stored.get("samplingEvent:"+c.event.id).revision,3);assert.equal(b.stored.get("samplingEvent:"+c.event.id).data.eventStatus,"已结束");assert.equal(b.messages.some(text=>text.includes("版本未返回")),false);
});

test("missing form actually saves the reason without creating a fictitious sample",async t=>{
  const c=context(),b=browser(t,c),error={textContent:""},button={disabled:false},dialog={open:true,close(){this.open=false;}},form={id:"quick-missing-form",values:{slot:c.slots[1].id,status:"待补采",reason:"现场数量不足，保留实际缺样"},querySelector:selector=>selector==="#quick-missing-error"?error:button,closest:()=>dialog};await b.listeners.get("submit")({preventDefault(){},target:form});assert.equal(error.textContent,"");assert.equal(dialog.open,false);assert.equal(b.operations[0].kind,"samplingSlot");assert.equal(b.operations[0].data.slotStatus,"待补采");assert.match(b.operations[0].data.missingReason,/现场数量不足/);assert.equal(b.state.rows.filter(row=>row.kind==="sample").length,0);
});

test("actual file upload is handled once, preserves its blob/hash and archives an unsaved sample through its slot",async t=>{
  const c=context(),b=browser(t,c),file=new File(["synthetic-actual-upload"],"现场样品.png",{type:"image/png"});b.state.quick.photoTarget="samplingSlot:"+c.slots[0].id;b.state.quick.photoCategory="样品基质";const input={id:"quick-photos",dataset:{},files:[file],value:"selected"};await b.listeners.get("input")({type:"input",target:input});assert.equal(b.operations.length,0);await b.listeners.get("change")({type:"change",target:input});const uploaded=b.operations.filter(op=>op.kind==="fieldPhoto");assert.equal(uploaded.length,1);assert.equal(uploaded[0].files[0].blob,file);assert.equal(uploaded[0].data.sha256,hash(Buffer.from(await file.arrayBuffer())));assert.equal(uploaded[0].data.samplingSlotId,c.slots[0].id);assert.equal(uploaded[0].data.sampleId,"");assert.equal(input.value,"");await b.controller.handle("quick-photo-export");assert.equal(b.downloads.length,1);assert.equal(b.downloads[0].blob.type,"application/zip");
});

test("preselected point survives rendering and photographed original names are escaped",()=>{
  const c=context(),p=photo(c);p.row.data.files[0].name='<img src=x onerror="bad">.png';const plain=renderQuickSamplingPage({rows:[c.point],quick:{pointChoice:c.point.id}});assert.ok(plain.includes(c.point.data.code));const page=renderQuickSamplingPage({rows:[...c.rows,p.row],quick:{pointChoice:c.point.id,eventId:c.event.id,groupId:c.made.selectedId}});assert.ok(page.includes("&lt;img"));assert.ok(!page.includes('<img src=x'));assert.match(page,/本批原图ZIP/);assert.match(page,/原图保留|不改原图/);
});


test("ending saves the current confirmed physical labels first and keeps an unconfirmed event open",async t=>{
  const c=context(),b=browser(t,c);b.state.quick.entries[c.slots[0].id]="0001";
  await b.save("quick-end");assert.equal(b.state.rows.filter(row=>row.kind==="sample").length,0);assert.equal(b.stored.get("samplingEvent:"+c.event.id).data.eventStatus,"进行中");assert.equal(b.state.quick.entries[c.slots[0].id],"0001");assert.equal(b.modals.at(-1)[2].type,"q-review");
  b.state.quick.confirmed=true;await b.save("quick-end");const samples=b.state.rows.filter(row=>row.kind==="sample");assert.equal(samples.length,1);assert.equal(samples[0].data.code,"0001");assert.equal(samples[0].data.samplingSlotId,c.slots[0].id);assert.equal(b.stored.get("samplingEvent:"+c.event.id).data.eventStatus,"已结束");assert.equal(b.state.quick.eventId,c.event.id);
});

test("all groups remain on one page and ending saves every confirmed entered group together",async t=>{
  const c=context(),b=browser(t,c);b.state.quick.entries[c.slots[0].id]="0001";b.state.quick.sampleTypeCode="BS";await b.controller.handle("quick-add-group");const second=b.state.quick.groupId,secondSlot=quickGroupSlots(b.state.rows,second)[0];b.state.quick.entries[secondSlot.id]="0009";
  const html=renderQuickSamplingPage(b.state);assert.ok(html.includes('data-q-group="'+c.made.selectedId+'"'));assert.ok(html.includes('data-quick-code="'+secondSlot.id+'"'));assert.ok(!html.includes('data-quick-code="'+c.slots[0].id+'"'));
  b.state.quick.confirmed=true;await b.save("quick-end");assert.deepEqual(b.state.rows.filter(row=>row.kind==="sample").map(row=>row.data.code),["0001","0009"]);assert.equal(b.stored.get("samplingEvent:"+c.event.id).data.eventStatus,"已结束");assert.equal(b.state.quick.eventId,c.event.id);
});

test("resuming another visit saves draft ownership and requires explicit switch confirmation",async t=>{
 const c=context(),other={...c.event,id:uuid(700),data:{...c.event.data,code:"EVENT-other"}};c.rows.push(other);const b=browser(t,c);
 b.state.quick.common={weather:"晴"};b.state.quick.entries[c.slots[0].id]="1";
 await b.controller.openEvent({eventId:other.id});assert.equal(b.state.quick.eventId,c.event.id);assert.equal(b.operations.length,0);
 assert.equal(b.cache.get("quickSamplingDraft").entries[c.slots[0].id],"1");
 await b.controller.handle("quick-accept-switch");assert.equal(b.state.quick.eventId,other.id);assert.deepEqual(b.state.quick.common,{});
 await b.controller.openEvent({eventId:c.event.id});await b.controller.handle("quick-accept-switch");
 assert.equal(b.state.quick.common.weather,"晴");assert.equal(b.state.quick.entries[c.slots[0].id],"1");
});

test("a repeated save click cannot unlock the in-flight save or change its pending labels",async t=>{
  let release;const gate=new Promise(resolve=>{release=resolve;}),c=context(),b=browser(t,c,{beforeSave:()=>gate});b.state.quick.common={weather:"晴"};const saving=b.controller.handle("quick-common");await b.controller.handle("quick-common");await b.controller.handle("quick-common");await b.listeners.get("input")({type:"input",target:{dataset:{quickCode:c.slots[0].id},value:"0009"}});await new Promise(setImmediate);assert.equal(b.operations.length,1);assert.equal(b.state.quick.entries[c.slots[0].id],undefined);assert.ok(b.messages.some(text=>text.includes("正在保存")));release();await saving;b.state.quick.common={weather:"阴"};await b.controller.handle("quick-common");assert.equal(b.operations.length,2);
});

test("opening quick sampling without a point only opens selection and never creates an event",async t=>{
  const c=context(),b=browser(t,c);b.state.quick={entries:{}};await b.controller.openFor();assert.equal(b.operations.length,0);assert.equal(b.state.quick.eventId,undefined);await b.controller.openFor({pointId:c.point.id});assert.equal(b.state.quick.pointChoice,c.point.id);assert.equal(b.operations.length,0);await assert.rejects(b.controller.openFor({pointId:uuid(999)}),/已核对的方案/);
});


test("a requested different point preserves the current page until confirmed",async t=>{
 const c=context(),other={...structuredClone(PLANNED_POINTS[1]),revision:1};c.rows.push(other);const b=browser(t,c);
 await b.controller.openFor({pointId:other.id});assert.equal(b.state.quick.pointChoice,c.point.id);assert.equal(b.state.quick.eventId,c.event.id);assert.equal(b.operations.length,0);
 await b.controller.handle("quick-accept-switch");assert.equal(b.state.quick.pointChoice,other.id);assert.ok(!b.state.quick.eventId);assert.equal(b.operations.length,0);
});

test("the GPS selector only offers confirmed WGS84 actual waypoints of the current point",()=>{
  const c=context(),gps=(n,data={})=>({kind:"gpsWaypoint",id:uuid(n),data:{pointId:c.point.id,waypointName:"GPS-"+n,matchStatus:"已人工确认",coordinateSystem:"WGS84",lat:0,lng:117,...data}}),valid=gps(901),unmatched=gps(902,{matchStatus:"需核查"}),other=gps(903,{pointId:uuid(999)}),unknownCrs=gps(904,{coordinateSystem:"未记录"}),noFix=gps(905,{lat:null});const page=renderQuickSamplingPage({rows:[...c.rows,valid,unmatched,other,unknownCrs,noFix],quick:{commonEditing:true,pointChoice:c.point.id,eventId:c.event.id,groupId:c.made.selectedId}});assert.ok(page.includes(valid.id));for(const row of [unmatched,other,unknownCrs,noFix])assert.ok(!page.match(/<select data-quick="gpsWaypointId">([\s\S]*?)<\/select>/)[1].includes(row.id));assert.ok(page.includes('data-action="microbe-group"'));
  const paired=context(true),pairedPage=renderQuickSamplingPage({rows:paired.rows,quick:{eventId:paired.event.id,groupId:paired.made.selectedId}});assert.ok(pairedPage.includes('data-action="microbe-pair-detail"'));assert.match(pairedPage,/真菌|四套|4套/);
});

test("water sampling opens water instrumentation while ordinary soil groups retain soil scope",async t=>{
  const c=context(),b=browser(t,c);await b.controller.handle("quick-instrument");assert.equal(b.instruments[0].instrumentKind,"soil");assert.equal(b.instruments[0].samplingGroupId,c.made.selectedId);b.state.quick.sampleTypeCode="WATER_SET";await b.controller.handle("quick-add-group");const wt=b.state.rows.find(r=>r.kind==="samplingGroup"&&r.data.pairingGroupId===b.state.quick.groupId&&r.data.sampleTypeCode==="WT");b.state.quick.groupId=wt.id;await b.controller.handle("quick-instrument");assert.equal(b.instruments[1].instrumentKind,"water");assert.equal(b.instruments[1].eventId,c.event.id);
});

test("opening a linked live visit preserves the original unsaved draft before confirmation",async t=>{
 const c=context(),point={...structuredClone(PLANNED_POINTS[1]),revision:1},other={...c.event,id:uuid(811),data:{...c.event.data,code:"EVENT-other",pointId:point.id}};c.rows.push(point,other);const b=browser(t,c);
 b.state.quick.entries[c.slots[0].id]="8";b.state.quick.common={weather:"阴"};
 await b.controller.openEvent({eventId:other.id});assert.equal(b.state.quick.eventId,c.event.id);assert.equal(b.operations.length,0);
 await b.controller.handle("quick-accept-switch");assert.equal(b.state.quick.eventId,other.id);assert.equal(b.state.quick.pointChoice,point.id);
 await b.controller.openEvent({eventId:c.event.id});await b.controller.handle("quick-accept-switch");assert.equal(b.state.quick.entries[c.slots[0].id],"8");assert.equal(b.state.quick.common.weather,"阴");
});

test("common habitat and dynamic sampling remain editable before any event is started",()=>{
  const c=context();
  for(const quick of [{pointChoice:c.point.id,common:{weather:"晴",habitat:"常绿阔叶林"},sampleTypeCode:"BK"}]){
    const html=renderQuickSamplingPage({rows:[c.point],quick}),fieldsets=html.match(/<fieldset\b[^>]*class="quick-fields"[^>]*>/g)||[];
    assert.ok(fieldsets.every(tag=>!tag.includes("disabled")));assert.ok(fieldsets.every(tag=>!tag.includes("disabled")));
    assert.match(html,/data-quick="habitat"/);assert.match(html,/data-quick="sampleTypeCode"/);
  }
});

test("saving prefilled habitat creates one event automatically and subsequent saves reuse it",async t=>{
  const c=context();c.rows=[c.point];const b=browser(t,c);b.state.quick={pointChoice:c.point.id,entries:{},common:{habitat:"常绿阔叶林",weather:"晴",people:"现场填写人员"}};
  await b.controller.handle("quick-common");
  const events=b.state.rows.filter(row=>row.kind==="samplingEvent");assert.equal(events.length,1);assert.equal(events[0].data.pointId,c.point.id);assert.equal(events[0].data.habitat,"常绿阔叶林");assert.equal(events[0].data.people,"现场填写人员");assert.equal(events[0].id,b.state.quick.eventId);assert.equal(b.state.rows.filter(row=>row.kind==="sample").length,0);
  b.state.quick.common={weather:"多云"};await b.controller.handle("quick-common");assert.equal(b.operations.filter(op=>op.kind==="samplingEvent"&&op.base===0).length,1);assert.equal(b.stored.get("samplingEvent:"+events[0].id).data.weather,"多云");
});

test("creating a sampling group resumes the selected point's live event without an extra start click",async t=>{
  const c=context(),b=browser(t,c);b.state.quick={pointChoice:c.point.id,entries:{},common:{habitat:"竹林／毛竹林",weather:"阴"},sampleTypeCode:"BK"};
  await b.controller.handle("quick-add-group");const group=b.state.rows.find(row=>row.kind==="samplingGroup"&&row.id===b.state.quick.groupId);
  assert.equal(b.state.quick.eventId,c.event.id);assert.equal(b.operations.filter(op=>op.kind==="samplingEvent"&&op.base===0).length,0);assert.equal(group.data.eventId,c.event.id);assert.equal(group.data.sampleTypeCode,"BK");assert.equal(quickGroupSlots(b.state.rows,group.id).length,3);assert.equal(b.stored.get("samplingEvent:"+c.event.id).data.habitat,"竹林／毛竹林");
});

test("starting explicitly after filling the enabled form preserves its draft until it is saved",async t=>{
  const c=context();c.rows=[c.point];const b=browser(t,c);b.state.quick={pointChoice:c.point.id,entries:{},common:{habitat:"溪流／河流",weather:"小雨"},sampleTypeCode:"WATER_SET"};
  await b.controller.handle("quick-start");assert.equal(b.state.quick.common.habitat,"溪流／河流");assert.equal(b.state.quick.sampleTypeCode,"WATER_SET");
  await b.controller.handle("quick-add-group");assert.equal(quickGroupSlots(b.state.rows,b.state.quick.groupId).length,9);assert.equal(b.stored.get("samplingEvent:"+b.state.quick.eventId).data.habitat,"溪流／河流");
});

test("saving without a selected point preserves editable drafts and creates no records",async t=>{
  const c=context();c.rows=[c.point];const b=browser(t,c);b.state.quick={entries:{},common:{habitat:"茶园",weather:"雾"},sampleTypeCode:"RS"};
  await b.controller.handle("quick-common");await b.controller.handle("quick-add-group");assert.equal(b.operations.length,0);assert.equal(b.state.quick.common.habitat,"茶园");assert.equal(b.state.quick.sampleTypeCode,"RS");assert.ok(b.messages.some(message=>message.includes("已核对的方案")));
});

test("the first group action starts the point and saves its habitat before creating a fungal bundle",async t=>{
  const c=context();c.rows=[c.point];const b=browser(t,c);b.state.quick={pointChoice:c.point.id,entries:{},common:{habitat:"常绿阔叶林",people:"现场人员"},sampleTypeCode:"FUNGAL_SET"};
  await b.controller.handle("quick-add-group");const events=b.state.rows.filter(row=>row.kind==="samplingEvent"),pair=b.state.rows.find(row=>row.kind==="pairingGroup"&&row.id===b.state.quick.groupId);
  assert.equal(events.length,1);assert.equal(events[0].data.habitat,"常绿阔叶林");assert.equal(pair.data.eventId,events[0].id);assert.equal(quickGroupSlots(b.state.rows,pair.id).length,12);assert.equal(b.state.rows.filter(row=>row.kind==="sample").length,0);
});

test("typing a point does not create a visit until confirmation and collection",async t=>{
 const c=context();c.rows=[c.point];const b=browser(t,c);b.state.quick={entries:{}};
 b.nodes.get("q-number").value=c.point.data.code;await b.controller.handle("quick-start");
 assert.equal(b.state.quick.pointChoice,c.point.id);assert.equal(b.operations.length,0);assert.ok(!b.state.quick.eventId);
 b.state.quick.sampleTypeCode="RS";await b.controller.handle("quick-add-group");assert.equal(quickGroupSlots(b.state.rows,b.state.quick.groupId).length,3);
});
test("uninitialized field storage shows a manual point input and rejects unverified local plans",async t=>{
 const c=context();c.rows=[];const b=browser(t,c,{canPersist:false});b.state.quick={entries:{}};
 const page=renderQuickSamplingPage(b.state);assert.match(page,/id="q-number"/);assert.doesNotMatch(page,/<select data-quick="pointChoice"/);
 assert.throws(()=>resolveQuickPoint([],"G001"),/版本或坐标未核对/);await b.controller.handle("quick-save-page");assert.equal(b.operations.length,0);
});

test("manual point matching is exact and retains site IDs and field notes",()=>{
 const original=PLANNED_POINTS.find(r=>r.data.fungalCode==="L1-01"),edited={...structuredClone(original),revision:8};edited.data.notes="现场修改";
 assert.equal(quickPointChoices([edited]).length,163);assert.equal(resolveQuickPoint([edited],"l1－01").id,edited.id);assert.equal(resolveQuickPoint([edited],edited.data.code).data.notes,"现场修改");
 assert.throws(()=>resolveQuickPoint([edited],"L1"),/没有此编号/);assert.throws(()=>resolveQuickPoint([edited],"9999"),/没有此编号/);
});

test("group creation requires the locally prepared real plan and never invents a missing point",async t=>{
 const c=context();c.rows=[];const b=browser(t,c);b.state.quick={pointChoice:PLANNED_POINTS[0].id,sampleTypeCode:"RS",entries:{}};
 await b.controller.handle("quick-add-group");assert.equal(b.operations.length,0);assert.ok(b.messages.some(m=>m.includes("已核对的方案")));
});

test("all ordinary, fungal and water positions can be entered on one point page and saved in one sample batch",async t=>{
  const c=context(),b=browser(t,c);for(const type of ["BS","FUNGAL_SET","WATER_SET"]){b.state.quick.sampleTypeCode=type;await b.controller.handle("quick-add-group");}
  const slots=b.state.rows.filter(row=>row.kind==="samplingSlot"),page=renderQuickSamplingPage(b.state);assert.equal(slots.length,27);
  assert.equal((page.match(/class="q-group"/g)||[]).length,4);assert.equal((page.match(/class="q-inside"/g)||[]).length,1);for(const [index,slot] of slots.entries())b.state.quick.entries[slot.id]=String(index+1);
  b.state.quick.confirmed=true;b.state.quick.independent=true;await b.save("quick-save-page");
  const samples=b.state.rows.filter(row=>row.kind==="sample");assert.equal(samples.length,27);assert.equal(new Set(samples.map(row=>row.data.code)).size,27);assert.ok(samples.every(row=>row.data.pointId===c.point.id&&row.data.eventId===c.event.id));
  assert.equal(b.batches.filter(batch=>batch.every(row=>row.kind==="sample")).length,1);assert.equal(Object.keys(b.state.quick.entries).length,0);assert.ok(b.state.quick.lastSavedAt);
  await b.save("quick-save-page");assert.equal(b.state.rows.filter(row=>row.kind==="sample").length,27);
});

test("cross-group duplicate or unconfirmed numbers leave every sample unsaved and keep the complete page draft",async t=>{
  const c=context(),b=browser(t,c);b.state.quick.sampleTypeCode="BS";await b.controller.handle("quick-add-group");const second=quickGroupSlots(b.state.rows,b.state.quick.groupId)[0];
  b.state.quick.entries={[c.slots[0].id]:"3",[second.id]:"0003"};b.state.quick.confirmed=true;await b.save("quick-save-page");
  assert.equal(b.state.rows.filter(row=>row.kind==="sample").length,0);assert.equal(Object.keys(b.state.quick.entries).length,2);assert.ok(b.messages.some(message=>/重号|已在台账/.test(message)));
  b.state.quick.entries[second.id]="4";b.state.quick.confirmed=false;await b.save("quick-end");assert.equal(b.state.quick.eventId,c.event.id);assert.equal(b.state.rows.filter(row=>row.kind==="sample").length,0);
});

test("confirmed end saves all groups and keeps the saved visit available before manual next-point selection",async t=>{
  const c=context(),b=browser(t,c);b.state.quick.sampleTypeCode="BS";await b.controller.handle("quick-add-group");const second=quickGroupSlots(b.state.rows,b.state.quick.groupId)[0];
  b.state.quick.entries={[c.slots[0].id]:"11",[second.id]:"12"};b.state.quick.confirmed=true;await b.save("quick-end");
  assert.deepEqual(b.state.rows.filter(row=>row.kind==="sample").map(row=>row.data.code),["0011","0012"]);assert.equal(b.stored.get("samplingEvent:"+c.event.id).data.eventStatus,"已结束");assert.equal(b.state.quick.eventId,c.event.id);
});

test("a completed point page can be reopened for same-account review without creating another event",async t=>{
  const c=context(),b=browser(t,c);await b.save("quick-end");await b.controller.openEvent({eventId:c.event.id});b.state.quick.common={reviewerName:"合成审核人员",reviewerNotes:"核对本页生境",weather:"阴"};
  await b.save("quick-review-save");const saved=b.stored.get("samplingEvent:"+c.event.id);assert.equal(saved.data.reviewerName,"合成审核人员");assert.equal(saved.data.reviewerNotes,"核对本页生境");assert.equal(saved.data.weather,"阴");assert.equal(saved.data.eventStatus,"已结束");assert.ok(saved.data.reviewedAt);
  assert.equal(b.state.rows.filter(row=>row.kind==="samplingEvent").length,1);assert.equal(b.operations.at(-1).action,"审核");assert.match(b.operations.at(-1).note,/合成审核人员/);
  b.state.quick={entries:{}};await b.controller.load();assert.equal(b.state.quick.eventId,c.event.id);assert.match(renderQuickSamplingPage(b.state),/合成审核人员/);
});

test("review saving requires a reviewer name and saved samples expose their existing edit action",async t=>{
  const c=context(),b=browser(t,c);await b.save("quick-review-save");assert.equal(b.operations.length,0);assert.ok(b.messages.some(message=>message.includes("审核人姓名")));
  b.state.quick.entries[c.slots[0].id]="25";b.state.quick.confirmed=true;await b.save("quick-save-page");const sample=b.state.rows.find(row=>row.kind==="sample"),html=renderQuickSamplingPage(b.state);assert.ok(html.includes('data-action="edit" data-kind="sample" data-id="'+sample.id+'"'));
});

test("proposing the next point cannot redirect the current page save",async t=>{
 const c=context(),next=structuredClone(PLANNED_POINTS[1]);c.rows.push(next);const b=browser(t,c);b.state.quick.entries[c.slots[0].id]="31";b.state.quick.confirmed=true;
 await b.controller.openFor({pointId:next.id});await b.save("quick-save-page");
 const sample=b.state.rows.find(r=>r.kind==="sample");assert.equal(sample.data.pointId,c.point.id);assert.equal(sample.data.eventId,c.event.id);assert.equal(b.state.quick.pointChoice,c.point.id);
});

test("dual-omics choices and rationale save with the exact sample and count only registered live samples",async t=>{
  const c=context(),b=browser(t,c),slot=c.slots[0];
  await b.listeners.get("change")({type:"change",target:{dataset:{quickOmics:slot.id},checked:true}});await b.listeners.get("input")({type:"input",target:{dataset:{quickOmicsReason:slot.id},value:"生境代表性与样品质量"}});
  assert.equal(quickSamplingSummary(b.state.rows).dualOmics,0);assert.match(renderQuickSamplingPage(b.state),/360/);b.state.quick.entries[slot.id]="47";b.state.quick.confirmed=true;await b.save("quick-save-page");
  const sample=b.state.rows.find(row=>row.kind==="sample");assert.equal(sample.data.dualOmicsPlan,"双宏");assert.equal(sample.data.dualOmicsReason,"生境代表性与样品质量");assert.equal(quickSamplingSummary(b.state.rows).dualOmics,1);assert.equal(quickSamplingSummary(b.state.rows).dualOmicsTarget,360);assert.equal(sample.data.metagenomeStatus,undefined);assert.equal(sample.data.metatranscriptomeStatus,undefined);
  b.state.rows=b.state.rows.map(r=>r.id===sample.id?{...r,data:{...r.data,sampleLifeStatus:"作废"}}:r);assert.equal(quickSamplingSummary(b.state.rows).dualOmics,0);
});

test("opening a saved page restores its alternate account draft after local-device adoption",async t=>{
  const c=context(),b=browser(t,c),other={kind:"samplingEvent",id:uuid(881),revision:1,data:{...c.event.data,code:"EVENT-alternate",eventStatus:"已结束",endedAt:"2026-12-03T01:00:00Z"}};b.state.rows.push(other);
  b.cache.set("alternateQuickDrafts",[{eventId:other.id,pointChoice:c.point.id,common:{reviewerNotes:"登录前另一页的待审核说明"},entries:{[uuid(882)]:"82"}}]);
  await b.controller.openEvent({eventId:other.id});await b.controller.handle("quick-accept-switch");assert.equal(b.state.quick.common.reviewerNotes,"登录前另一页的待审核说明");assert.equal(b.state.quick.entries[uuid(882)],"82");assert.equal(b.cache.get("alternateQuickDrafts").length,0);assert.equal(b.cache.get("quickSamplingDraft").eventId,other.id);
});
test("a specific soil photo fills only its repetition and saves Munsell provenance with the whole page",async t=>{
  const c=context(),reference=SOIL_COLOR_CHIPS.find(row=>row[0]==="10YR 4/3"),estimate=nearestSoilColor(reference.slice(1,4)),b=browser(t,c,{analyzeSoil:async()=>estimate}),file=new File(["isolated-soil-photo-byte-fixture"],"soil-fixture.jpg",{type:"image/jpeg"}),slot=c.slots[1];
  const target={dataset:{quickSoilPhoto:slot.id},files:[file],value:"photo"};await b.listeners.get("change")({type:"change",target});assert.equal(target.value,"");assert.equal(b.state.quick.soilColors[slot.id].soilMunsellCode,reference[0]);assert.equal(b.state.quick.soilColors[c.slots[0].id],undefined);
  const photo=b.state.rows.find(row=>row.kind==="fieldPhoto");assert.equal(photo.data.photoCategory,"土壤样品");assert.equal(photo.data.samplingSlotId,slot.id);assert.equal(photo.data.sha256,hash(Buffer.from(await file.arrayBuffer())));assert.equal(await b.blobs.get(photo.data.files[0].id).text(),await file.text());
  b.state.quick.entries={[slot.id]:"137"};b.state.quick.confirmed=true;await b.save("quick-end");const sample=b.state.rows.find(row=>row.kind==="sample");assert.equal(sample.data.code,"0137");assert.equal(sample.data.soilMunsellCode,reference[0]);assert.equal(sample.data.soilColorPhotoId,photo.data.files[0].id);assert.equal(sample.data.soilColorStatus,"照片估测");assert.equal(b.state.quick.eventId,c.event.id);assert.equal(b.cache.get("quickSamplingDraft").eventId,c.event.id);
});
test("new photos keep the saved soil sample's manual observation and retain the candidate separately",async t=>{
  const c=context(),sample=makeQuickSamples(sampleInput(c))[0];sample.revision=1;Object.assign(sample.data,{soilMunsellCode:"5YR 3/2",soilColorStatus:"已对照色卡确认",soilColorCondition:"湿"});c.rows.push(sample);const b=browser(t,c,{analyzeSoil:async()=>({code:"10YR 4/3",rgb:[130,100,60],delta:2})});b.state.quick.photoCategory="样品";b.state.quick.photoTarget="sample:"+sample.id;
  await b.listeners.get("change")({type:"change",target:{id:"quick-photos",dataset:{},files:[new File(["isolated-new-photo"],"soil-second.jpg",{type:"image/jpeg"})],value:"photo"}});
  const saved=b.stored.get("sample:"+sample.id);assert.equal(saved.data.soilMunsellCode,"5YR 3/2");assert.equal(saved.data.soilColorStatus,"已对照色卡确认");assert.equal(saved.data.soilColorEstimatedCode,"10YR 4/3");assert.equal(saved.data.soilColorCondition,"湿");assert.ok(b.messages.some(text=>text.includes("人工色度已保留")));
});
test("a decoder failure keeps the soil original and does not fabricate a Munsell color",async t=>{
  const c=context(),b=browser(t,c,{analyzeSoil:async()=>{throw new Error("fixture decoder unavailable");}}),target={dataset:{quickSoilPhoto:c.slots[0].id},files:[new File(["isolated-raw-photo"],"soil-bad.jpg",{type:"image/jpeg"})],value:"photo"};await b.listeners.get("change")({type:"change",target});
  assert.equal(b.state.rows.filter(row=>row.kind==="fieldPhoto").length,1);assert.equal(b.state.quick.soilColors[c.slots[0].id].soilMunsellCode,undefined);assert.match(b.state.quick.soilColors[c.slots[0].id].estimateError,/decoder/);assert.ok(b.messages.some(text=>text.includes("原图已保留")));
});
test("manual Munsell edits and card confirmation persist with their own soil repetition",async t=>{
  const c=context(),b=browser(t,c),id=c.slots[0].id;
  for(const [field,value]of [["soilMunsellCode","5yr 3/2"],["soilColorCondition","湿"],["soilColorStatus","已对照色卡确认"]])await b.listeners.get("change")({type:"change",target:{dataset:{quickSoil:field,soilSlot:id},value}});
  assert.equal(b.cache.get("quickSamplingDraft").soilColors[id].soilColorCondition,"湿");b.state.quick.entries[id]="144";b.state.quick.confirmed=true;await b.save("quick-save-page");const sample=b.state.rows.find(row=>row.kind==="sample");assert.equal(sample.data.soilMunsellCode,"5YR 3/2");assert.equal(sample.data.soilColorStatus,"已对照色卡确认");assert.equal(sample.data.soilColorCondition,"湿");assert.equal(sample.data.soilColorPhotoId,undefined);
});
test("sensor captures fill the current public habitat draft and retain provenance through save; stale scopes cannot write another point",async t=>{
  const c=context(),b=browser(t,c),scope=b.controller.terrainContext(),patch={slopeDegrees:30,slopeMeasureMethod:"手机重力倾角",slopeMeasuredAt:"2026-12-12T00:00:00Z",slopeReadingSpread:.3,slopeSensorCount:10};await b.controller.applyTerrain(patch,scope);assert.equal(b.cache.get("quickSamplingDraft").common.slopeDegrees,30);await b.controller.handle("quick-common");assert.equal(b.stored.get("samplingEvent:"+c.event.id).data.slopeMeasureMethod,"手机重力倾角");await assert.rejects(b.controller.applyTerrain(patch,{...scope,pointId:uuid(999)}),/已改变/);
  await b.listeners.get("change")({type:"change",target:{dataset:{quick:"slopeDegrees"},type:"number",value:"20"}});assert.equal(b.state.quick.common.slopeMeasureMethod,"人工填写");await b.controller.handle("quick-common");assert.equal(b.stored.get("samplingEvent:"+c.event.id).data.slopeSensorCount,null);
});
test("the replacement photo upload routes only to the photo parser and confirmed photo GPS associates with this event",async t=>{
  const c=context(),uploads=[],b=browser(t,c,{onGPSPhotoFile:async(file,scope)=>uploads.push({file,scope})}),file=new File(["isolated routing fixture"],"point.jpg",{type:"image/jpeg"});await b.listeners.get("change")({type:"change",target:{dataset:{quickUpload:"gpsPhoto"},files:[file],value:"photo"}});assert.equal(uploads.length,1);assert.equal(uploads[0].file,file);assert.equal(uploads[0].scope.pointId,c.point.id);assert.equal(b.instruments.length,0);
  const gps={id:uuid(880),kind:"gpsWaypoint",revision:1,data:{code:"GPS-PHOTO",waypointName:"原图",pointId:c.point.id,lat:27.7,lng:117.6,coordinateSystem:"WGS84",matchStatus:"已人工确认",fixTime:"2026-12-12T02:20:30Z",positionSource:"照片EXIF"}};b.state.rows.push(gps);await b.controller.associatePhotoGPS({pointId:c.point.id,eventId:c.event.id,waypointId:gps.id});assert.equal(b.stored.get("samplingEvent:"+c.event.id).data.gpsWaypointId,gps.id);const html=renderQuickSamplingPage(b.state);assert.match(html,/已有定位资料/);assert.doesNotMatch(html,/data-quick-upload="gpsPhoto"/);assert.equal((html.match(/<photo-environment /g)||[]).length,1);assert.doesNotMatch(html,/data-slot-photo=|data-quick-soil-photo=|id="quick-photos/);assert.doesNotMatch(html,/GPS自动上传窗口/);assert.match(html,/data-action="terrain-open"/);
});

test("finishing the first code fills empty positions once; manual edits and explicit reflow preserve other manual cells",async t=>{
  const c=context(),b=browser(t,c),[a,m,z]=c.slots.map(s=>s.id);
  const change=async(type,id,value)=>b.listeners.get(type)({type,target:{dataset:{quickCode:id},value}});
  await change("input",a,"G001-F-0001");assert.equal(Object.keys(b.state.quick.entries).length,1);
  await change("change",a,"G001-F-0001");assert.deepEqual(c.slots.map(s=>b.state.quick.entries[s.id]),["G001-F-0001","G001-F-0002","G001-F-0003"]);
  await change("input",m,"G001-F-0020");await change("change",m,"G001-F-0020");
  await change("input",a,"G001-F-0100");await change("change",a,"G001-F-0100");assert.equal(b.state.quick.entries[z],"G001-F-0003");
  await b.controller.handle("quick-reflow",{dataset:{id:a}});assert.equal(b.state.quick.entries[m],"G001-F-0020");assert.equal(b.state.quick.entries[z],"G001-F-0102");
  assert.equal(b.operations.length,0);assert.equal(b.cache.get("quickSamplingDraft").entries[z],"G001-F-0102");await b.controller.handle("quick-save-page");assert.match(b.modals.at(-1)[1],/G001-F-0102/);
});
test("type selection creates the actual nine aquatic slots; saved shared habitat opens only through Modify",async t=>{
  const c=context(),b=browser(t,c);await b.listeners.get("input")({type:"input",target:{tagName:"SELECT",dataset:{quick:"sampleTypeCode"},value:"WATER_SET"}});assert.equal(b.state.rows.filter(r=>r.kind==="samplingSlot").length,3);
  await b.listeners.get("change")({type:"change",target:{tagName:"SELECT",dataset:{quick:"sampleTypeCode"},value:"WATER_SET"}});assert.equal(quickGroupSlots(b.state.rows,b.state.quick.groupId).length,9);
  let html=renderQuickSamplingPage(b.state);assert.match(html,/q-shared-habitat/);assert.doesNotMatch(html,/class="quick-section q-common-form"/);assert.match(html,/q-group-env/);
  await b.controller.handle("quick-common-edit");html=renderQuickSamplingPage(b.state);assert.match(html,/class="quick-section q-common-form"/);
  b.state.quick.common={habitat:"溪流及河岸",weather:"晴"};await b.controller.handle("quick-common");assert.equal(b.state.quick.commonEditing,false);assert.match(renderQuickSamplingPage(b.state),/q-shared-habitat/);
});
test("group metadata defaults affect new samples only, preserving previously registered depths",async t=>{
  const c=context(),b=browser(t,c),[a,z]=c.slots;b.state.quick.entries[a.id]="0001";b.state.quick.confirmed=true;await b.save();
  const old=b.state.rows.find(r=>r.kind==="sample");assert.equal(old.data.depthCm,5);
  for(const [key,value,type] of [["substrate","新组基质","text"],["microhabitat","树下","text"],["depthCm","12","number"]])await b.listeners.get("change")({type:"change",target:{dataset:{groupEnv:key},value,type,closest:()=>({dataset:{groupEnvId:c.made.selectedId}})}});
  b.state.quick.entries[z.id]="0002";b.state.quick.confirmed=true;await b.save();
  const newer=b.state.rows.find(r=>r.kind==="sample"&&r.data.code==="0002");assert.equal(newer.data.depthCm,12);assert.equal(newer.data.substrate,"新组基质");assert.equal(newer.data.microhabitat,"树下");
  assert.equal(b.stored.get("sample:"+old.id).data.depthCm,5);assert.equal(b.stored.get("samplingSlot:"+z.id).data.depthCm,5);
  await b.listeners.get("input")({type:"input",target:{dataset:{groupEnv:"depthCm"},value:"",type:"number",closest:()=>({dataset:{groupEnvId:c.made.selectedId}})}});
  b.state.quick.entries[c.slots[2].id]="0003";b.state.quick.confirmed=true;await b.save();assert.equal(b.state.rows.find(r=>r.kind==="sample"&&r.data.code==="0003").data.depthCm,null);
  assert.equal(b.stored.get("sample:"+newer.id).data.depthCm,12);
});
test("missing core observation preserves local code drafts and a retained photo unlocks formal registration",async t=>{
  const c=context();c.event.data.habitat="";const b=browser(t,c);b.state.quick.entries[c.slots[0].id]="0001";b.state.quick.confirmed=true;await b.save();
  assert.equal(b.operations.length,0);assert.equal(b.cache.get("quickSamplingDraft").entries[c.slots[0].id],"0001");assert.ok(b.messages.some(s=>s.includes("公共生境或现场照片")));
  b.state.rows=[...b.state.rows,photo(c).row];b.state.quick.confirmed=true;await b.save();assert.equal(b.state.rows.filter(r=>r.kind==="sample").length,1);
});


test("one photo section replaces per-slot and GPS upload zones while shortcuts select the exact sample",async t=>{
  const c=context(),b=browser(t,c);
  const html=renderQuickSamplingPage(b.state);
  assert.equal((html.match(/id="quick-photo-section"/g)||[]).length,1);
  assert.equal((html.match(/<photo-environment /g)||[]).length,1);
  assert.doesNotMatch(html,/data-slot-photo=|data-quick-soil-photo=|id="quick-photos|data-quick-upload="gpsPhoto"/);
  assert.ok(html.includes('data-photo-target="samplingSlot:'+c.slots[1].id+'"'));
  await b.controller.handle("quick-photo-open",{dataset:{photoTarget:"samplingSlot:"+c.slots[1].id,photoCategory:"土壤样品"}});
  const selection=b.controller.photoSelection();
  assert.equal(selection.target,"samplingSlot:"+c.slots[1].id);
  assert.equal(selection.category,"土壤样品");assert.match(selection.label,/R2/);
  await assert.rejects(b.controller.setPhotoSelection("samplingSlot:"+uuid(999),"土壤样品"),/本次访问/);
  assert.equal(b.controller.photoSelection().target,selection.target);
});

test("unified photo save keeps per-photo targets, estimates soil color and reuses repeat originals with manual metadata intact",async t=>{
  const {makeExifPhoto}=await import("./fixtures/photo-exif.mjs");
  const {parsePhotoGPS}=await import("../public/field/photo-gps-data.mjs");
  const {identify,correct}=await import("../public/field/photo-environment.mjs");
  const c=context(),reference=SOIL_COLOR_CHIPS.find(row=>row[0]==="10YR 4/3"),b=browser(t,c,{analyzeSoil:async()=>nearestSoilColor(reference.slice(1,4))});
  const blob=new File([makeExifPhoto()],"unified-original.jpg",{type:"image/jpeg"});
  const p=identify(await parsePhotoGPS(blob),c.point.data);p.primary=true;correct(p,"temperature_2m",12);
  const slot=c.slots[0],entry={id:uuid(760),blob,p,target:"samplingSlot:"+slot.id,category:"土壤样品"};
  // Changing the destination for later uploads must not change this photo's saved association.
  await b.controller.setPhotoSelection("samplingSlot:"+c.slots[2].id,"样品");
  const result=await b.controller.saveEnvironment(b.controller.terrainContext(),[entry]);
  assert.equal(result.saved,1);assert.equal(result.reused,0);
  const original=b.state.rows.find(r=>r.id===entry.id),file=original.data.files[0];
  assert.equal(original.data.samplingSlotId,slot.id);assert.equal(original.data.photoCategory,"土壤样品");
  assert.equal(b.blobs.get(file.id),blob);assert.equal(original.data.sha256,hash(Buffer.from(await blob.arrayBuffer())));
  assert.equal(b.state.quick.soilColors[slot.id].soilColorPhotoId,file.id);
  assert.equal(b.state.quick.soilColors[slot.id].soilMunsellCode,"10YR 4/3");
  const different={...entry,id:uuid(761),target:"samplingSlot:"+c.slots[1].id,p:{...structuredClone(p),primary:false}};
  const again={...entry,id:uuid(762),p:structuredClone(p)};correct(again.p,"temperature_2m",99);
  const second=await b.controller.saveEnvironment(b.controller.terrainContext(),[again,different]);
  assert.equal(second.saved,1);assert.equal(second.reused,1);
  assert.equal(b.state.rows.filter(r=>r.kind==="fieldPhoto").length,2);
  const kept=b.state.rows.find(r=>r.id===original.id);
  assert.deepEqual(kept.data.files,original.data.files);
  assert.equal(JSON.parse(kept.data.photoEnvironment).values.temperature_2m,12);
  assert.equal(b.state.rows.find(r=>r.kind==="samplingEvent").data.environmentPhotoId,original.id);
  const sample=makeQuickSamples(sampleInput(c))[0];b.state.rows=[...b.state.rows,sample];b.stored.set("sample:"+sample.id,sample);
  const bySample=await b.controller.saveEnvironment(b.controller.terrainContext(),[{...entry,id:uuid(763),target:"sample:"+sample.id}]);
  assert.equal(bySample.saved,0);assert.equal(bySample.reused,1);
  assert.equal(quickPhotosForSample(b.state.rows,sample.id).length,1);
});

test("legacy archived originals gain environment metadata without replacing their original ID, file or category",async t=>{
  const {identify}=await import("../public/field/photo-environment.mjs"),{parsePhotoGPS}=await import("../public/field/photo-gps-data.mjs");
  const c=context(),b=browser(t,c),fixture=photo(c,780);
  b.state.rows=[...b.state.rows,fixture.row];b.stored.set("fieldPhoto:"+fixture.row.id,fixture.row);b.blobs.set(fixture.file.id,new Blob([fixture.bytes]));
  const blob=new File([fixture.bytes],fixture.file.name,{type:fixture.file.type}),p=identify(await parsePhotoGPS(blob),c.point.data);p.primary=true;
  const result=await b.controller.saveEnvironment(b.controller.terrainContext(),[{id:uuid(782),p,blob,target:"event",category:"植被及生境"}]);
  assert.equal(result.saved,0);assert.equal(result.reused,1);
  const saved=b.stored.get("fieldPhoto:"+fixture.row.id);
  assert.deepEqual(saved.data.files,fixture.row.data.files);assert.equal(saved.data.photoCategory,fixture.row.data.photoCategory);
  assert.equal(JSON.parse(saved.data.photoEnvironment).original.hash,fixture.row.data.sha256);
  assert.equal(b.stored.get("samplingEvent:"+c.event.id).data.environmentPhotoId,fixture.row.id);
});
