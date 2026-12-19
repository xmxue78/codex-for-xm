import {PLANNED_POINTS} from "../public/field/planned-points.mjs";
import {quickControllerDocument} from "./fixtures/quick-controller-dom.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { makeQuickGroup,makeQuickSamples,quickGroupSlots,quickSamplingSummary,renderQuickSamplingPage,createQuickSamplingController } from "../public/field/quick-sampling.mjs";
import { fieldPointSamplingProgress,microbePairingSpec } from "../public/field/microbe-schema.mjs";
import { validateData,validateFieldCollection } from "../public/field/model.mjs";
import { parseInstrumentFile,createInstrumentController,matchInstrumentSample } from "../public/field/instrument-import.mjs";
import { createGPSWaypointController } from "../public/field/gps-waypoints.mjs";
const id=()=>crypto.randomUUID();
function fixture(){const point=structuredClone(PLANNED_POINTS[0]),event={kind:"samplingEvent",id:id(),revision:1,data:{code:"EVENT-TEST",pointId:point.id,startedAt:"2026-12-03T00:00:00Z",eventStatus:"进行中",files:[]}};return {point,event,rows:[point,event]};}
function add(f,code){const result=makeQuickGroup({rows:f.rows,event:f.event,sampleTypeCode:code});f.rows.push(...result.records);return result;}
function collect(f,group,start=1){const slots=quickGroupSlots(f.rows,group.selectedId),entries=Object.fromEntries(slots.map((row,index)=>[row.id,String(start+index)])),samples=makeQuickSamples({rows:f.rows,slots,entries,confirmed:true,independent:true});f.rows.push(...samples);return samples;}
test("new fungal and water bundles retain exact units, material identities and repeat counts through model validation",()=>{
  for(const [code,repeats,materials] of [["FUNGAL_SET",4,["CAP","STI","FSB"]],["WATER_SET",3,["WT","SED","SHS"]]]){
    const f=fixture(),group=add(f,code),slots=quickGroupSlots(f.rows,group.selectedId),pair=group.records[0];
    assert.equal(slots.length,repeats*3);assert.equal(group.records.filter(row=>row.kind==="samplingBody").length,repeats);assert.equal(microbePairingSpec(pair).replicates,repeats);
    for(let replicate=1;replicate<=repeats;replicate++){const set=slots.filter(row=>row.data.replicate===replicate);assert.deepEqual(set.map(row=>row.data.sampleTypeCode),materials);assert.equal(new Set(set.map(row=>row.data.samplingBodyId)).size,1);}
    const cleaned=group.records.map(row=>({...row,data:validateData(row.kind,row.data)}));for(const row of cleaned)validateFieldCollection(row.kind,row.data,[...f.rows,...cleaned],{id:row.id});
    assert.equal(quickSamplingSummary(f.rows).actual,0);
  }
});
test("manual 1–3600 numbers need no label cache or team allocation, never replace old samples and retain normalized identity",()=>{
  const f=fixture(),g=add(f,"BK"),slots=quickGroupSlots(f.rows,g.selectedId);
  const samples=makeQuickSamples({rows:f.rows,slots,entries:{[slots[0].id]:"1",[slots[2].id]:"3600"},confirmed:true,independent:true});
  assert.deepEqual(samples.map(row=>[row.data.code,row.data.serial]),[["0001",1],["3600",3600]]);assert.ok(samples.every(row=>row.data.numberingMode==="manual-3600"&&!row.data.labelId));
  for(const row of samples)validateFieldCollection("sample",validateData("sample",row.data),[...f.rows,...samples],{id:row.id});
  for(const value of ["0","3601","1.5","-1"]){assert.throws(()=>makeQuickSamples({rows:f.rows,slots,entries:{[slots[0].id]:value},confirmed:true}),/1–3600/);}
  assert.throws(()=>makeQuickSamples({rows:[...f.rows,{kind:"sample",id:id(),data:{code:"1",sampleLifeStatus:"作废"}}],slots,entries:{[slots[1].id]:"0001"},confirmed:true}),/重复/);
});
test("point completion requires 6–10 selected types and their actual independent repeats; pending groups never count toward 3600",()=>{
  const f=fixture();let serial=1;
  for(const code of ["RS","BS","LF","BK","RK"]){const g=add(f,code);serial+=collect(f,g,serial).length;}
  assert.equal(fieldPointSamplingProgress(f.rows,f.point.id).complete,false);
  const sixth=add(f,"RKS");assert.equal(fieldPointSamplingProgress(f.rows,f.point.id).typeCount,6);assert.equal(fieldPointSamplingProgress(f.rows,f.point.id).complete,false);assert.equal(quickSamplingSummary(f.rows).independent,15);
  collect(f,sixth,serial);assert.equal(fieldPointSamplingProgress(f.rows,f.point.id).complete,true);assert.equal(quickSamplingSummary(f.rows).independent,18);
  add(f,"FUNGAL_SET");assert.equal(fieldPointSamplingProgress(f.rows,f.point.id).types.find(type=>type.code==="FSB").expected,4);add(f,"FSC");assert.throws(()=>add(f,"WATER_SET"),/超过10种/);
});
test("quick page exposes habitat and three real upload controls before sampling, preserves old habitats and scopes records to the selected point",()=>{
  const f=fixture(),other={kind:"point",id:id(),data:{code:"OTHER"}},otherGPS={kind:"gpsWaypoint",id:id(),data:{pointId:other.id,waypointName:"不得串到当前位点"}};
  const empty=renderQuickSamplingPage({rows:[],quick:{}});for(const text of ["当前采样点","确认位点","本次采样组"])assert.ok(empty.includes(text));
  const page=renderQuickSamplingPage({rows:[...f.rows,other,otherGPS],quick:{pointChoice:f.point.id,eventId:f.event.id,common:{habitat:"旧记录生境"}}});assert.match(page,/旧记录生境（原记录）/);assert.match(page,/常绿和落叶阔叶混交林/);assert.match(page,/亚热带山地草甸/);assert.ok(!page.includes(otherGPS.id));assert.ok(!page.includes('data-action="quick-prefill"'));assert.ok(!page.includes('data-action="quick-camera"'));
});
test("soil CSV recognizes manual numbers, measured zeros and distinct laboratory properties without changing units",async()=>{
  const f=fixture(),g=add(f,"RS"),sample=collect(f,g)[0];assert.equal(matchInstrumentSample("1",f.rows),sample);
  const file=new File(["样品编号,pH,有机质(g/kg),全氮(g/kg),全磷(g/kg),全钾(g/kg)\n1,0,15.2,1.3,0.4,5.1\n"],"土壤理化.csv",{type:"text/csv"}),parsed=await parseInstrumentFile(file,{instrumentKind:"soil",rows:f.rows});
  assert.equal(parsed.candidates.length,5);assert.equal(parsed.candidates[0].data.value,0);assert.ok(parsed.candidates.every(row=>row.data.sampleId===sample.id));assert.deepEqual(parsed.candidates.slice(1).map(row=>row.data.parameterId),["soil_organic_matter","soil_total_nitrogen","soil_total_phosphorus","soil_total_potassium"]);assert.ok(parsed.candidates.slice(1).every(row=>row.data.unit==="g/kg"));
});
test("selecting GPS, soil or water files invokes the connected parser with a snapshot of the current sampling context",async t=>{
  const previous=globalThis.document,listeners=new Map(),calls=[],f=fixture(),g=add(f,"RS"),state={rows:f.rows,quick:{pointChoice:f.point.id,eventId:f.event.id,groupId:g.selectedId,soilScope:"samplingGroup:"+g.selectedId,waterScope:"event",entries:{}}};globalThis.document=quickControllerDocument({listeners});
  const controller=createQuickSamplingController({getState:()=>state,modal:()=>{},saveRecord:()=>{},saveBatch:()=>{},onChange:()=>{},toast:()=>{},onGPSFile:async(file,context)=>calls.push({file,context}),onInstrumentFile:async(file,context)=>calls.push({file,context}),readCache:async()=>undefined,writeCache:async()=>{}});t.after(()=>{controller.dispose();globalThis.document=previous;});
  for(const kind of ["gps","soil","water"]){const file=new File(["synthetic"],kind+".csv"),target={dataset:{quickUpload:kind},files:[file],value:"selected"};await listeners.get("change")({type:"change",target});assert.equal(target.value,"");assert.equal(calls.at(-1).file,file);assert.equal(calls.at(-1).context.pointId,f.point.id);assert.equal(calls.at(-1).context.eventId,f.event.id);if(kind!=="gps")assert.equal(calls.at(-1).context.instrumentKind,kind);if(kind==="water")assert.equal(calls.at(-1).context.samplingGroupId,"");if(kind==="soil")assert.equal(calls.at(-1).context.samplingGroupId,g.selectedId);}
  assert.equal(calls.length,3);
});
test("direct GPS and instrument file imports produce real previews with source values and current point association",async t=>{
  const previous=globalThis.document;globalThis.document={addEventListener:()=>{},removeEventListener:()=>{},querySelector:()=>null};const f=fixture(),previews=[],modal=(title,body)=>previews.push({title,body}),instrument=createInstrumentController({modal,getRows:()=>f.rows,saveRecord:()=>{},saveBatch:()=>{}}),gps=createGPSWaypointController({modal,getRows:()=>f.rows,saveRecord:()=>{},saveBatch:()=>{}});t.after(()=>{gps.dispose();globalThis.document=previous;});
  await instrument.importFile(new File(["pH,水温(℃)\n0,18\n"],"water.csv",{type:"text/csv"}),{pointId:f.point.id,eventId:f.event.id,instrumentKind:"water"});assert.match(previews.at(-1).body,/2 个项目读数/);assert.ok(previews.at(-1).body.includes(f.point.id));assert.match(previews.at(-1).body,/18/);
  await gps.importFile(new File(["航点名称,纬度,经度,坐标系\n真实原件航点,27.75,117.75,WGS84\n"],"sample.csv",{type:"text/csv"}),{pointId:f.point.id});assert.match(previews.at(-1).body,/1 个独立航点/);assert.match(previews.at(-1).body,/真实原件航点/);assert.match(previews.at(-1).body,/G001/);assert.match(previews.at(-1).body,/27.75/);
});
