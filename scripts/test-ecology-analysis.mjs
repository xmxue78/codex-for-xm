import test from "node:test";
import assert from "node:assert/strict";
import { ecologyAlpha, jaccardSimilarity, brayCurtisDissimilarity, ecologyMonitoringMatrix, parseEcologyCountMatrix, analyzeEcologyMatrix, ecologyAnalysisRecord, renderEcologyAnalysisPage, createEcologyAnalysisController } from "../public/field/ecology-analysis.mjs";
import { validateAnalysisData, ANALYSIS_VERSION } from "../public/field/ecology-analysis-schema.mjs";
import { PLANNED_POINTS } from "../public/field/planned-points.mjs";
import { prepareMonitoringVisits } from "../public/field/monitoring.mjs";
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-12,actual+" != "+expected);
const point=code=>({id:crypto.randomUUID(),kind:"point",revision:1,data:{code,fungalCode:"L1-"+code}});
const visit=(p,n,status="已提交",extra={})=>({id:crypto.randomUUID(),kind:"monitoringVisit",revision:2,data:{code:p.data.fungalCode+"-M0"+n,pointId:p.id,fungalCode:p.data.fungalCode,visitNumber:n,monitoringStatus:status,date:"2027-07-"+String(n).padStart(2,"0"),people:"甲",notes:"实际测试夹具",...extra}});
const obs=(v,latin,count,extra={})=>({id:crypto.randomUUID(),kind:"monitorObservation",revision:3,data:{visitId:v.id,code:v.data.code+"-"+crypto.randomUUID(),latin,idStatus:"已确认",idBasis:"测试用已确认依据",bodyCount:count,countMethod:"准确计数",...extra}});
test("known diversity reference values use natural log, Simpson 1-D and bounded evenness",()=>{
  const result=ecologyAlpha([1,1,2]);
  assert.equal(result.richness,3);assert.equal(result.total,4);
  near(result.shannon,1.0397207708399179);near(result.simpson,0.625);near(result.pielou,1.0397207708399179/Math.log(3));
  const one=ecologyAlpha([2,0]);assert.equal(one.richness,1);near(one.shannon,0);assert.equal(one.simpson,0);assert.equal(one.pielou,null);
});
test("surveyed zero, unavailable and uncountable detection remain different",()=>{
  const zero=ecologyAlpha([0,0]);assert.equal(zero.richness,0);assert.equal(zero.total,0);assert.equal(zero.shannon,null);assert.equal(zero.simpson,null);assert.equal(zero.pielou,null);
  const unavailable=ecologyAlpha([null,null],{available:false});assert.equal(unavailable.richness,null);assert.equal(unavailable.observedRichness,null);
  const detected=ecologyAlpha([null,3],{presence:[1,1]});assert.equal(detected.richness,2);assert.equal(detected.total,null);assert.equal(detected.shannon,null);
  assert.equal(ecologyAlpha([3,0],{taxonomyComplete:false}).richness,null);
  assert.throws(()=>ecologyAlpha([-1,2]),/非负/);assert.throws(()=>ecologyAlpha([NaN]),/有限/);
});
test("Jaccard and Bray-Curtis match hand calculations without dropping missing taxa",()=>{
  near(jaccardSimilarity([1,1,0],[1,0,1]),1/3);
  near(brayCurtisDissimilarity([1,2,0],[1,0,3]),5/7);
  assert.equal(jaccardSimilarity([0,0],[1,0]),0);assert.equal(brayCurtisDissimilarity([0,0],[1,0]),1);
  assert.equal(jaccardSimilarity([0,0],[0,0]),null);assert.equal(brayCurtisDissimilarity([0,0],[0,0]),null);
  assert.equal(jaccardSimilarity([1,null],[1,0]),null);assert.equal(brayCurtisDissimilarity([2,null],[2,0]),null);
  assert.throws(()=>brayCurtisDissimilarity([-1],[1]),/非负/);
  assert.throws(()=>jaccardSimilarity([2],[1]),/出现/);
});
test("52 original points retain 208 unmonitored slots, never 208 observed zeros",async()=>{
  const tasks=await prepareMonitoringVisits(PLANNED_POINTS),input=ecologyMonitoringMatrix([...PLANNED_POINTS,...tasks.records]),result=analyzeEcologyMatrix(input);
  assert.equal(input.units.length,208);assert.equal(input.taxa.length,0);assert.equal(result.summary.observedUnits,0);
  assert.ok(result.alpha.every(a=>a.richness===null && a.total===null));assert.equal(result.accumulation.length,0);assert.equal(result.pair,null);
});
test("monitoring preserves confirmed species, estimates, no-detection zeros and same-point repeated visits",()=>{
  const p=point("01"),q=point("02"),v1=visit(p,1),v2=visit(p,2,"已监测未检出"),v3=visit(p,3),v4=visit(p,4,"未监测",{date:"",people:""}),q1=visit(q,1);
  const a=obs(v1,"Russula testensis",2),b=obs(v1,"Amanita testensis",1,{countMethod:"估算计数"}),unknownCount=obs(v3,"Russula testensis",undefined,{countMethod:"无法计数"}),unidentified=obs(q1,"",undefined,{idStatus:"待鉴定",morphotype:"M01",countMethod:"无法计数"});
  const rows=[p,q,v1,v2,v3,v4,q1,a,b,unknownCount,unidentified],input=ecologyMonitoringMatrix(rows),result=analyzeEcologyMatrix(input);
  assert.equal(input.units.length,8);assert.equal(input.taxa.length,2);
  const u1=input.units.find(u=>u.id===v1.id),u2=input.units.find(u=>u.id===v2.id),u3=input.units.find(u=>u.id===v3.id),u4=input.units.find(u=>u.id===v4.id),uq=input.units.find(u=>u.id===q1.id);
  assert.equal(u1.estimated,true);assert.deepEqual(u2.counts,[0,0]);assert.ok(u4.counts.every(v=>v===null));assert.equal(uq.taxonomyComplete,false);assert.ok(uq.counts.every(v=>v===null));
  const ri=input.taxa.findIndex(t=>t.id==="latin:russula testensis");assert.equal(u3.presence[ri],1);assert.equal(u3.counts[ri],null);
  const a3=result.alpha.find(v=>v.unitId===v3.id);assert.equal(a3.richness,1);assert.equal(a3.shannon,null);
  const repeated=analyzeEcologyMatrix(input,{pairIds:[v1.id,v2.id]});assert.equal(repeated.pair.samePoint,true);assert.equal(repeated.pair.brayCurtisDissimilarity,1);
  assert.equal(result.summary.pointGroups,2);assert.equal(result.summary.observedUnits,4);assert.equal(result.summary.repeatedGroupUnits,2);
  assert.ok(input.sourceIds.includes("monitorObservation:"+a.id+"@3"));
});
test("incomplete submitted metadata and duplicate monitoring tasks remain unavailable",()=>{
  const p=point("01"),a=visit(p,1,"已提交",{date:""}),b=visit(p,2),c=visit(p,2),rows=[p,a,b,c,obs(a,"Russula testensis",3),obs(b,"Russula testensis",2)];
  const input=ecologyMonitoringMatrix(rows);
  assert.equal(input.units.find(u=>u.id===a.id).available,false);
  assert.ok(input.units.find(u=>u.visitNumber===2).status.includes("重复"));
  assert.equal(input.taxa.length,0);
});
test("scope uses actual dates and monitoring order without changing raw records",()=>{
  const p=point("01"),a=visit(p,1),b=visit(p,2),rows=[p,a,b,obs(a,"Russula testensis",2),obs(b,"Russula testensis",1)],before=structuredClone(rows);
  const input=ecologyMonitoringMatrix(rows,{pointId:p.id,visitNumber:"2",from:"2027-07-02",to:"2027-07-02"});
  assert.equal(input.units.length,1);assert.equal(input.units[0].id,b.id);assert.deepEqual(rows,before);
  assert.throws(()=>ecologyMonitoringMatrix(rows,{from:"2027-02-30"}),/日期/);
});
test("CSV preserves explicit zeros, missing cells, external labels and repeated point metadata",()=>{
  const text="sample_id,point_id,visit,date,ASV1,ASV2\ns1,P1,1,2027-07-01,0,\ns2,P1,2,2027-07-02,2,4\n";
  const input=parseEcologyCountMatrix(text),result=analyzeEcologyMatrix(input);
  assert.deepEqual(input.units[0].counts,[0,null]);assert.deepEqual(input.units[0].presence,[0,null]);assert.deepEqual(input.unknownIds,["s1","s2"]);
  assert.equal(result.alpha[0].richness,null);assert.equal(result.alpha[1].richness,2);
  assert.equal(result.summary.pointGroups,1);assert.equal(result.summary.repeatedGroupUnits,1);
  assert.match(input.warnings[0],/不创建或覆盖/);
});
test("CSV refuses invalid numbers, duplicate columns/rows, unknown sample labels and inconsistent known associations",()=>{
  assert.throws(()=>parseEcologyCountMatrix("sample_id,ASV1\ns1,-1"),/非负/);
  assert.throws(()=>parseEcologyCountMatrix("sample_id,ASV1\ns1,Infinity"),/非负/);
  assert.throws(()=>parseEcologyCountMatrix("sample_id,ASV1,asv1\ns1,1,2"),/重复列/);
  assert.throws(()=>parseEcologyCountMatrix("sample_id,ASV1\ns1,1\nS1,2"),/标识重复/);
  assert.throws(()=>parseEcologyCountMatrix("sample_id,ASV1\nunknown,1"),/未确定/);
  assert.throws(()=>parseEcologyCountMatrix("sample_id,ASV1"),/一行实际/);
  const sample={id:crypto.randomUUID(),kind:"sample",revision:1,data:{code:"s1",pointId:"point-a"}};
  assert.throws(()=>parseEcologyCountMatrix("sample_id,point_id,ASV1\ns1,point-b,2",{knownSamples:[sample]}),/关联不一致/);
  const input=parseEcologyCountMatrix("sample_id,ASV1\ns1,2",{knownSamples:[sample]});assert.equal(input.unknownIds.length,0);assert.equal(input.units[0].pointId,"point-a");
});
test("occurrence uses per-taxon observable denominators rather than filling missing absences",()=>{
  const input=parseEcologyCountMatrix("sample_id,A,B\ns1,2,\ns2,0,4"),result=analyzeEcologyMatrix(input);
  assert.equal(result.occurrence[0].frequency,0.5);assert.equal(result.occurrence[0].assessed,2);
  assert.equal(result.occurrence[1].frequency,1);assert.equal(result.occurrence[1].assessed,1);assert.equal(result.occurrence[1].unassessed,1);
  assert.equal(result.pair.brayCurtisDissimilarity,null);
});
test("reproducible run stores actual input, version and descriptive scope; invalid JSON/methods rejected",()=>{
  const result=analyzeEcologyMatrix(parseEcologyCountMatrix("sample_id,A,B\ns1,1,1\ns2,0,2"));
  const run=ecologyAnalysisRecord(result,{code:"ANL-0001",title:"手工参照矩阵",date:"2026-11-28"});
  assert.equal(run.libraryVersion,ANALYSIS_VERSION);assert.deepEqual(run.results.matrix.units[0].counts,[1,1]);assert.equal(run.parameters.missingPolicy,"保留缺失，不补零");
  assert.equal(run.parameters.inference,"描述性分析；不进行独立样本检验");
  assert.throws(()=>validateAnalysisData({...run,method:"PCA"}),/未接入/);
  assert.throws(()=>validateAnalysisData({...run,parameters:{...run.parameters,x:Infinity}}),/非有限/);
  assert.throws(()=>validateAnalysisData({...run,sourceIds:["same","same"]}),/重复/);
  assert.throws(()=>validateAnalysisData({...run,results:{...result,matrix:{...result.matrix,units:[{...result.matrix.units[0],counts:[-1,2]}]}}}),/无效丰度/);
});
test("rendered empty page makes no demo result or independence claim; opening upload does not save",async()=>{
  const html=renderEcologyAnalysisPage({rows:[]});assert.match(html,/当前没有可纳入/);assert.match(html,/尚未接入PCA/);assert.ok(!html.includes("p值"));
  const oldDocument=globalThis.document,listeners=new Map(),saves=[],modals=[];
  globalThis.document={addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name)};
  try{
    const controller=createEcologyAnalysisController({modal:(...args)=>modals.push(args),getRows:()=>[],saveRecord:async row=>saves.push(row)});
    await controller.handle("analysis-upload");assert.equal(saves.length,0);assert.equal(modals.length,1);
    await assert.rejects(controller.handle("analysis-save"),/没有实际单元/);
    assert.equal(await controller.handle("unrelated"),false);controller.dispose();assert.equal(listeners.size,0);
  }finally{globalThis.document=oldDocument;}
});
test("main page actions reset a previously viewed CSV to the actually displayed live monitoring scope",async()=>{
  const result=analyzeEcologyMatrix(parseEcologyCountMatrix("sample_id,A\ns1,1\ns2,2"));
  const saved={id:"saved",kind:"analysisRun",data:ecologyAnalysisRecord(result,{code:"ANL-1",title:"CSV快照",date:"2026-11-28"})};
  const oldDocument=globalThis.document;globalThis.document={addEventListener(){},removeEventListener(){}};
  try{
    const controller=createEcologyAnalysisController({modal(){},getRows:()=>[saved],saveRecord:async()=>{throw new Error("不可写入");}});
    await controller.handle("analysis-view","saved");
    await assert.rejects(controller.handle("analysis-save","live:{}"),/没有实际单元/);
    controller.dispose();
  }finally{globalThis.document=oldDocument;}
});

