import assert from "node:assert/strict";
import test from "node:test";
import { PLANNED_POINTS } from "../public/field/planned-points.mjs";
import { monitoringComparison, monitoringExportTable, monitoringMatrix, monitoringVisitId, monitoringVisitSummary, prepareMonitoringVisits, renderMonitoringPage } from "../public/field/monitoring.mjs";
import { MONITORING_FIELDS, validateMonitoringRecord } from "../public/field/monitoring-schema.mjs";

const point=()=>({id:crypto.randomUUID(),kind:"point",data:{code:"99",fungalCode:"L1-01"}});
const visit=(p,data={})=>({id:crypto.randomUUID(),kind:"monitoringVisit",revision:1,data:{code:p.data.fungalCode+"-M01",pointId:p.id,fungalCode:p.data.fungalCode,visitNumber:1,monitoringStatus:"监测中",files:[],...data}});
const observation=(v,data={})=>({id:crypto.randomUUID(),kind:"monitorObservation",revision:1,data:{code:v.data.code+"-F001",visitId:v.id,latin:"Russula testensis",bodyCount:3,countMethod:"准确计数",idStatus:"已确认",idBasis:"合成测试记录的明确依据",files:[],...data}});
const photo=(v,o,data={})=>({id:crypto.randomUUID(),kind:"monitorPhoto",data:{code:o.data.code+"-IMG001",visitId:v.id,observationId:o.id,sha256:"a".repeat(64),files:[{id:crypto.randomUUID(),name:"现场.jpg",type:"image/jpeg",size:30}],...data}});

test("52 fungal roles retain deterministic associations at the new shared G-code locations",async()=>{
  const result=await prepareMonitoringVisits(PLANNED_POINTS);
  assert.equal(PLANNED_POINTS.length,163);assert.equal(result.records.length,208);assert.deepEqual(result.warnings,[]);
  assert.equal(new Set(result.records.map(row=>row.id)).size,208);
  const repeated=await prepareMonitoringVisits(PLANNED_POINTS);
  assert.deepEqual(repeated.records.map(row=>row.id),result.records.map(row=>row.id));
  for(const row of result.records){assert.match(row.data.code,/^L\d+-\d+-M0[1-4]$/);assert.equal(row.data.monitoringStatus,"未监测");assert.equal(row.data.date,undefined);assert.equal(row.data.startedAt,undefined);assert.equal(row.data.surveyArea,undefined);}
  const shared=PLANNED_POINTS.find(row=>row.data.fungalCode && /^G\d+$/.test(row.data.code));
  assert.ok(shared);assert.ok(result.records.some(row=>row.data.pointId===shared.id && row.data.code===shared.data.fungalCode+"-M01"));
  assert.equal(PLANNED_POINTS.find(row=>row.id===shared.id).data.code,shared.data.code);
});

test("existing monitoring records and actual dates are never replaced by plan preparation",async()=>{
  const p=point(),id=await monitoringVisitId(p.id,1),prior={...visit(p,{date:"2027-07-03",monitoringStatus:"已审核",notes:"真实记录"}),id};
  const before=structuredClone(prior),result=await prepareMonitoringVisits([p,prior]);
  assert.equal(result.records.length,3);assert.deepEqual(prior,before);assert.ok(result.records.every(row=>row.id!==id));
  const all=await prepareMonitoringVisits([p,prior,...result.records]);assert.equal(all.records.length,0);
});

test("duplicate fungal role or mismatched existing task warns without silently merging or renumbering",async()=>{
  const p=point(),dup={...point(),data:{...p.data,code:"100"}},result=await prepareMonitoringVisits([p,dup]);
  assert.equal(result.records.length,0);assert.equal(result.warnings.length,1);
  const wrong=visit(p,{pointId:crypto.randomUUID()}),conflict=await prepareMonitoringVisits([p,wrong]);
  assert.equal(conflict.records.length,3);assert.match(conflict.warnings.join(""),/关联冲突/);assert.equal(wrong.data.code,"L1-01-M01");
});

test("unmonitored and completed nondetection remain different from zero invented counts",()=>{
  const p=point(),unmonitored=visit(p,{monitoringStatus:"未监测"}),done=visit(p,{monitoringStatus:"已监测未检出",date:"2027-07-03",people:"甲",notes:"调查后未检出"});
  assert.equal(monitoringVisitSummary(unmonitored,[p,unmonitored]).speciesCount,null);assert.equal(monitoringVisitSummary(unmonitored,[p,unmonitored]).bodyCount,null);
  assert.equal(monitoringVisitSummary(done,[p,done]).speciesCount,0);assert.equal(monitoringVisitSummary(done,[p,done]).bodyCount,0);
  const pending=visit(p,{monitoringStatus:"已提交"});assert.equal(monitoringVisitSummary(pending,[p,pending]).speciesCount,null);
  const incompleteNone=visit(p,{monitoringStatus:"已监测未检出"});assert.equal(monitoringVisitSummary(incompleteNone,[p,incompleteNone]).speciesCount,null);assert.equal(monitoringVisitSummary(incompleteNone,[p,incompleteNone]).surveyed,false);assert.equal(monitoringVisitSummary(incompleteNone,[p,incompleteNone]).inconsistent,true);
  const bad=observation(unmonitored);assert.equal(monitoringVisitSummary(unmonitored,[unmonitored,bad]).speciesCount,null);assert.equal(monitoringVisitSummary(unmonitored,[unmonitored,bad]).inconsistent,true);
});

test("submitted results need actual date and people; nondetection needs explanation and no observed records",()=>{
  const p=point(),v=visit(p,{monitoringStatus:"已提交"});assert.throws(()=>validateMonitoringRecord(v.kind,v.data,[p]),/实际调查日期和人员/);
  const none=visit(p,{monitoringStatus:"已监测未检出",date:"2027-07-03",people:"甲"});assert.throws(()=>validateMonitoringRecord(none.kind,none.data,[p]),/未检出说明/);
  none.data.notes="已开展调查，没有检出子实体";assert.doesNotThrow(()=>validateMonitoringRecord(none.kind,none.data,[p,none]));
  assert.throws(()=>validateMonitoringRecord(none.kind,none.data,[p,none,observation(none)]),/已有观察记录/);
});

test("counting preserves accurate, estimated and uncountable observations without replacing missing by zero",()=>{
  const p=point(),v=visit(p),a=observation(v),b=observation(v,{code:v.data.code+"-F002",bodyCount:10,countMethod:"估算计数"});
  assert.equal(monitoringVisitSummary(v,[v,a,b]).bodyCount,13);assert.equal(monitoringVisitSummary(v,[v,a,b]).estimated,true);
  const c=observation(v,{bodyCount:undefined,countMethod:"无法计数",idStatus:"未鉴定",latin:"",morphotype:"Morph-0001"});
  assert.equal(monitoringVisitSummary(v,[v,a,c]).bodyCount,null);assert.equal(monitoringVisitSummary(v,[v,a,c]).knownBodyCount,3);assert.equal(monitoringVisitSummary(v,[v,a,c]).unidentified,1);
  assert.doesNotThrow(()=>validateMonitoringRecord(c.kind,c.data,[p,v]));
  assert.throws(()=>validateMonitoringRecord(c.kind,{...c.data,bodyCount:0},[p,v]),/应留空/);
  assert.throws(()=>validateMonitoringRecord(a.kind,{...a.data,bodyCount:0},[p,v]),/正整数/);
  assert.throws(()=>validateMonitoringRecord(a.kind,{...a.data,bodyCount:1.5},[p,v]),/正整数/);
});

test("observations cannot invent species names, attach one coordinate only, or attach to an unstarted visit",()=>{
  const p=point(),v=visit(p),a=observation(v);
  assert.throws(()=>validateMonitoringRecord(a.kind,{...a.data,latin:"",species:"",morphotype:""},[p,v]),/临时形态种/);
  assert.throws(()=>validateMonitoringRecord(a.kind,{...a.data,lat:27.7},[p,v]),/同时填写/);
  assert.throws(()=>validateMonitoringRecord(a.kind,a.data,[p,{...v,data:{...v.data,monitoringStatus:"未监测"}}]),/先将任务设为监测中/);
});

test("one file per photo record permits more than four or sixteen photographs per observation",()=>{
  const p=point(),v=visit(p),o=observation(v),photos=Array.from({length:24},(_,i)=>photo(v,o,{code:o.data.code+"-IMG"+String(i+1).padStart(3,"0"),sha256:i.toString(16).padStart(64,"0")}));
  for(const row of photos)assert.doesNotThrow(()=>validateMonitoringRecord(row.kind,row.data,[p,v,o,...photos]));
  assert.equal(monitoringVisitSummary(v,[p,v,o,...photos]).photoCount,24);
  assert.throws(()=>validateMonitoringRecord("monitorPhoto",{...photos[0].data,files:[...photos[0].data.files,...photos[1].data.files]},[p,v,o]),/对应一张原图/);
});

test("a photo cannot be mislinked across monitoring visits or reuse a historical visit photo",()=>{
  const p=point(),v=visit(p),o=observation(v),v2=visit(p,{visitNumber:2,code:"L1-01-M02"}),o2=observation(v2),im=photo(v,o);
  assert.throws(()=>validateMonitoringRecord(im.kind,{...im.data,visitId:v2.id},[p,v,v2,o,o2]),/同一次监测/);
  assert.throws(()=>validateMonitoringRecord(im.kind,{...im.data,visitId:v2.id,observationId:o2.id},[p,v,v2,o,o2,im]),/不能冒充本次/);
  const sameVisit=observation(v,{code:"L1-01-M01-F002"});assert.doesNotThrow(()=>validateMonitoringRecord(im.kind,{...im.data,observationId:sameVisit.id},[p,v,o,sameVisit,im]));
});

test("reference range must be the same point's confirmed first visit and changes require a reason",()=>{
  const p=point(),first=visit(p,{monitoringBoundaryStatus:"现场已确认",monitoringRange:"现场边界说明"}),second=visit(p,{code:"L1-01-M02",visitNumber:2,monitoringBoundaryStatus:"参考首次范围",referenceVisitId:first.id});
  assert.doesNotThrow(()=>validateMonitoringRecord(second.kind,second.data,[p,first,second]));
  assert.throws(()=>validateMonitoringRecord(second.kind,second.data,[p,{...first,data:{...first.data,monitoringBoundaryStatus:"现场待确定"}},second]),/现场已确认的首次/);
  assert.throws(()=>validateMonitoringRecord(second.kind,{...second.data,monitoringBoundaryStatus:"本次调整范围",rangeAdjustmentReason:""},[p,first]),/调整原因/);
});

test("four visit comparison leaves unmonitored cells null and supports only actual closed-visit changes",()=>{
  const p=point(),v1=visit(p,{monitoringStatus:"已提交",date:"2027-03-01",people:"甲"}),v2=visit(p,{code:"L1-01-M02",visitNumber:2,monitoringStatus:"已监测未检出",date:"2027-04-01",people:"甲",notes:"实际调查未检出"}),v3=visit(p,{code:"L1-01-M03",visitNumber:3,monitoringStatus:"监测中"}),a=observation(v1);
  const result=monitoringComparison(p.id,[p,v1,v2,v3,a]);assert.equal(result.items.length,1);assert.deepEqual(result.items[0].cells.map(cell=>cell.count),[3,0,null,null]);assert.deepEqual(result.intervals,[null,31,null,null]);
  const unknown=observation(v2,{idStatus:"未鉴定",latin:"",morphotype:"Morph-X",bodyCount:2}),v2pending={...v2,data:{...v2.data,monitoringStatus:"已提交"}};
  const caution=monitoringComparison(p.id,[p,v1,v2pending,a,unknown]);assert.equal(caution.items[0].cells[1].count,null);assert.equal(caution.items[0].cells[1].state,"尚有未定记录");
});

test("temporary genus-level names never count as confirmed species and synonyms with authors normalize",()=>{
  const p=point(),v=visit(p),a=observation(v),b=observation(v,{latin:"Russula testensis Author"}),c=observation(v,{latin:"Russula sp.",species:"红菇属"});
  const summary=monitoringVisitSummary(v,[v,a,b,c]);assert.equal(summary.speciesCount,1);assert.equal(summary.unidentified,1);
});

test("Chinese-only names merge only when their explicit scientific association is unambiguous",()=>{
  const p=point(),v=visit(p),a=observation(v,{species:"测试红菇"}),b=observation(v,{species:"测试红菇",latin:""});
  assert.equal(monitoringVisitSummary(v,[v,a,b]).speciesCount,1);
  const conflict=observation(v,{species:"测试红菇",latin:"Russula diversa"});
  const summary=monitoringVisitSummary(v,[v,a,b,conflict]);assert.equal(summary.speciesCount,2);assert.equal(summary.unidentified,1);
  assert.throws(()=>validateMonitoringRecord(a.kind,{...a.data,idBasis:""},[p,v]),/真实鉴定依据/);
});

test("matrix and CSV show actual evidence without sharing standard-library photos or genetic-individual claims",async()=>{
  const {records}=await prepareMonitoringVisits(PLANNED_POINTS),rows=[...PLANNED_POINTS,...records],result=monitoringMatrix(rows),html=renderMonitoringPage({rows,filters:{}});
  assert.equal(result.matrix.length,52);assert.equal(result.summary.targetTasks,208);assert.equal(result.summary.statusCounts["未监测"],208);assert.equal(result.summary.submitted,0);
  assert.match(html,/未监测不记为零物种或零子实体/);assert.match(html,/监测照片及物种数量按本次实际观察记录/);assert.match(html,/不等于不同真菌遗传个体数/);assert.match(html,/种数待调查/);
  const p=point(),v=visit(p),a=observation(v,{bodyCount:undefined,countMethod:"无法计数"}),exported=monitoringExportTable([p,v,a]);assert.equal(exported[1][9],"待核实");assert.equal(exported[1].length,exported[0].length);
  assert.ok(MONITORING_FIELDS.monitorPhoto.includes("observationId"));assert.ok(MONITORING_FIELDS.monitorObservation.includes("morphotype"));
});
