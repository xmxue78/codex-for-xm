import test from "node:test";
import assert from "node:assert/strict";
import { researchSummary, renderResearchGoals, renderResearchPage, renderEnvironmentPage } from "../public/field/research.mjs";

const point=(data={})=>({id:crypto.randomUUID(),kind:"point",data:{code:"P1",pointClass:"核心区域监测样地",...data}});
const sample=(data={})=>({id:crypto.randomUUID(),kind:"sample",data:{code:"1",sampleStatus:"已采集",season:"干季",sampleType:"土壤",replicate:1,...data}});
const measurement=(sampleId,data={})=>({id:crypto.randomUUID(),kind:"measurement",data:{sampleId,analyte:"pH",value:6.5,unit:"pH",qualifier:"定量结果",method:"电位法",lab:"QA实验室",date:"2026-11-28",evidenceLink:"https://example.test/lab/report",...data}});
const ctx=rows=>({rows,filters:{},page:0,find:(kind,id)=>rows.find(row=>row.kind===kind&&row.id===id)});
const allPass={ampliconStatus:"质控通过",ampliconId:"A1",metagenomeStatus:"质控通过",metagenomeId:"G1",metagenomeGb:12,metatranscriptomeStatus:"质控通过",metatranscriptomeId:"T1",metatranscriptomeGb:15};

test("assays count collected QC-passed independent samples at exact per-sample thresholds",()=>{
  const p=point(),s=sample({...allPass,pointId:p.id,ampliconTargets:"细菌、古菌、微型真菌"}),sum=researchSummary([p,s]);
  assert.equal(sum.amplicon.target,3600);assert.equal(sum.metagenome.target,360);assert.equal(sum.metatranscriptome.target,360);
  for(const key of ["amplicon","metagenome","metatranscriptome"]) assert.equal(sum[key].complete,1);
  assert.equal(sum.metagenome.shortfall,359);assert.equal(sum.metagenome.minGb,12);assert.equal(sum.metatranscriptome.minGb,15);
  assert.equal(sum.pointCoverage.core.registered,1);assert.equal(sum.pointCoverage.core.amplicon,1);assert.equal(sum.pointCoverage.grid.target,111);
  assert.deepEqual(sum.microbialCoverage,{细菌:1,古菌:1,微型真菌:1});
});
test("project totals cannot compensate for one under-threshold sample",()=>{
  const first=sample({...allPass,metagenomeGb:100,metatranscriptomeGb:200}),second=sample({...allPass,code:"2",metagenomeGb:11.99,metatranscriptomeGb:14.99});
  const sum=researchSummary([first,second]);
  assert.equal(sum.amplicon.complete,2);assert.equal(sum.metagenome.complete,1);assert.equal(sum.metatranscriptome.complete,1);
  assert.equal(sum.metagenome.insufficientGb,1);assert.equal(sum.metatranscriptome.insufficientGb,1);
  const missing=researchSummary([sample({...allPass,metagenomeGb:undefined,metatranscriptomeGb:NaN})]);
  assert.equal(missing.metagenome.complete,0);assert.equal(missing.metagenome.insufficientGb,1);assert.equal(missing.metatranscriptome.complete,0);
});
test("planned, unverified, merely returned, and missing-reference samples do not fill goals",()=>{
  const rows=[sample({...allPass,sampleStatus:"计划采样"}),sample({...allPass,code:"2",sampleStatus:"待核实"}),sample({...allPass,code:"3",ampliconStatus:"已回传",metagenomeStatus:"已回传",metatranscriptomeStatus:"已回传"}),sample({code:"4",ampliconStatus:"质控通过",metagenomeStatus:"质控通过",metatranscriptomeStatus:"质控通过",metagenomeGb:12,metatranscriptomeGb:15})];
  const sum=researchSummary(rows);
  for(const key of ["amplicon","metagenome","metatranscriptome"]) assert.equal(sum[key].complete,0);
  assert.equal(sum.amplicon.returned,2);
});
test("sample codes are normalized and duplicate libraries do not become more samples",()=>{
  const a=sample({...allPass,code:" Ｓ-１ "}),b=sample({...allPass,code:"s-1"}),c=sample({...allPass,code:"0002"}),d=sample({...allPass,code:"2"});
  const sum=researchSummary([a,b,c,d,sample({...allPass,code:""})]);
  assert.equal(sum.amplicon.complete,2);assert.equal(sum.duplicateSampleCodes,2);
});
test("ambiguous duplicate-code positions do not claim two monitored sites",()=>{
  const p=point(),q=point({code:"P2"}),a=sample({...allPass,pointId:p.id}),b=sample({...allPass,pointId:q.id});
  const sum=researchSummary([p,q,a,b]);
  assert.equal(sum.amplicon.complete,1);assert.equal(sum.pointCoverage.core.amplicon,0);
  const partial=sample({...allPass,metagenomeGb:11}),planned=sample({...allPass,sampleStatus:"计划采样",metagenomeGb:99});
  assert.equal(researchSummary([partial,planned]).metagenome.insufficientGb,1);
});
test("HTTPS data links are allowed without exposing executable or credential-bearing URLs",()=>{
  const a=sample({ampliconStatus:"质控通过",ampliconLink:"https://example.test/data/1"}),b=sample({code:"2",ampliconStatus:"质控通过",ampliconLink:"javascript:alert(1)"}),c=sample({code:"3",ampliconStatus:"质控通过",ampliconLink:"https://user:secret@example.test/file"});
  const rows=[a,b,c],sum=researchSummary(rows),markup=renderResearchPage(ctx(rows));
  assert.equal(sum.amplicon.complete,1);assert.match(markup,/href="https:\/\/example.test\/data\/1"/);assert.match(markup,/rel="noopener noreferrer"/);
  assert.doesNotMatch(markup,/href="javascript:|user:secret/);
});
test("microbial group coverage requires explicit labels rather than inferred marker biology",()=>{
  const rows=[sample({...allPass,ampliconTargets:"16S"}),sample({...allPass,code:"2",ampliconTargets:"不含古菌"}),sample({...allPass,code:"3",ampliconTargets:"细菌/微型真菌"})];
  assert.deepEqual(researchSummary(rows).microbialCoverage,{细菌:1,古菌:0,微型真菌:1});
});
test("environment results keep units and do not turn non-detects into zero",()=>{
  const s=sample(),nd=measurement(s.id,{analyte:"有效态Cd",unit:"mg/kg",qualifier:"未检出",value:0,lod:0.01}),below=measurement(s.id,{analyte:"有效态As",unit:"μg/kg",qualifier:"低于定量限",loq:2,value:0}),valid=measurement(s.id),rows=[s,nd,below,valid];
  const sum=researchSummary(rows).measurementSummary,markup=renderEnvironmentPage(ctx(rows));
  assert.equal(sum.complete,3);assert.equal(sum.byAnalyte.find(x=>x.analyte==="有效态Cd").notDetected,1);
  assert.equal(sum.byAnalyte.find(x=>x.analyte==="有效态As").belowQuantification,1);
  assert.match(markup,/未检出（检出限 0.01 mg\/kg）/);assert.match(markup,/低于定量限（2 μg\/kg）/);
  assert.doesNotMatch(markup,/0 mg\/kg<\/td>|0 μg\/kg<\/td>/);
});
test("invalid units, absent detection limits, missing samples, and planned sources remain pending",()=>{
  const s=sample(),planned=sample({code:"2",sampleStatus:"计划采样"}),rows=[s,planned,measurement(s.id,{unit:"mg/kg"}),measurement(s.id,{value:15}),measurement(s.id,{qualifier:"未检出"}),measurement(s.id,{qualifier:"低于定量限"}),measurement("missing"),measurement(planned.id)];
  const sum=researchSummary(rows).measurementSummary;
  assert.equal(sum.registered,6);assert.equal(sum.complete,0);assert.equal(sum.invalid,6);
});
test("measurement source details are required beyond a correctly formatted value",()=>{
  const s=sample(),bare=measurement(s.id,{method:"",lab:"",date:"",evidenceLink:""});
  const missing=[bare,measurement(s.id,{method:"待核实"}),measurement(s.id,{lab:""}),measurement(s.id,{date:"2026-02-30"}),measurement(s.id,{evidenceLink:"javascript:alert(1)"})];
  const sum=researchSummary([s,...missing]).measurementSummary,markup=renderEnvironmentPage(ctx([s,bare]));
  assert.equal(sum.registered,5);assert.equal(sum.formatComplete,5);assert.equal(sum.complete,0);assert.equal(sum.invalid,5);
  assert.match(markup,/来源待补/);assert.doesNotMatch(markup,/已完成实测|有效结果条数/);
  const attachment=measurement(s.id,{evidenceLink:"",files:[{id:crypto.randomUUID(),name:"测定报告.pdf"}]});
  assert.equal(researchSummary([s,attachment]).measurementSummary.complete,1);
});
test("pesticide coverage uses actual compounds and explicit tea-area assignment",()=>{
  const p=point({pesticideScope:"茶园及周边"}),other=point({code:"P2",region:"茶园",pesticideScope:"待核实"}),a=sample({pointId:p.id}),b=sample({code:"2",pointId:other.id});
  const rows=[p,other,a,b,measurement(a.id,{analyte:"有机磷农药",compound:"毒死蜱",unit:"mg/kg",value:0.1}),measurement(a.id,{analyte:"有机氯农药",compound:"六六六",unit:"μg/kg",qualifier:"未检出",lod:0.01}),measurement(b.id,{analyte:"有机磷农药",compound:"有机磷农药",unit:"mg/kg"})];
  const sum=researchSummary(rows).measurementSummary;
  assert.equal(sum.teaSamples,1);assert.equal(sum.teaBoth,1);assert.equal(sum.complete,2);assert.equal(sum.invalid,1);
});
test("measurement coverage deduplicates sample identity while retaining separate reports",()=>{
  const a=sample(),b=sample({code:"0001"}),rows=[a,b,measurement(a.id),measurement(a.id),measurement(b.id)];
  const ph=researchSummary(rows).measurementSummary.byAnalyte.find(x=>x.analyte==="pH");
  assert.equal(ph.complete,3);assert.equal(ph.samples,1);
});
test("pages stay bounded, searchable and escaped at target-scale sample counts",()=>{
  const rows=Array.from({length:3600},(_,i)=>sample({...allPass,code:String(i+1)}));
  const sum=researchSummary(rows),markup=renderResearchPage(ctx(rows));
  assert.equal(sum.amplicon.complete,3600);assert.equal(sum.amplicon.shortfall,0);assert.equal((markup.match(/data-mode="omics"/g)||[]).length,25);
  assert.match(markup,/第 1 \/ 144 页/);assert.match(renderResearchGoals(rows),/每份 12 Gb、15 Gb/);
  const danger=sample({...allPass,code:'<img src=x onerror=alert(1)>'}),context=ctx([danger]);context.filters.q="onerror";
  assert.match(renderResearchPage(context),/&lt;img/);assert.doesNotMatch(renderResearchPage(context),/<img src=x/);
});
