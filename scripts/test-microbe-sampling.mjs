import assert from "node:assert/strict";
import test from "node:test";
import { PLANNED_POINTS } from "../public/field/planned-points.mjs";
import { freshProjectParameters } from "../public/field/project-parameters-schema.mjs";
import { fungalPairingProgress, makeFungalPairingGroup, makeMicrobeGroup, microbeGroupProgress, microbeSamplingSummary, renderMicrobeSamplingPage } from "../public/field/microbe-sampling.mjs";
import { MICROBE_SAMPLE_TYPES, validateMicrobeRecord } from "../public/field/microbe-schema.mjs";

const point=()=>({id:crypto.randomUUID(),kind:"point",data:{code:"111",fungalCode:""}});
const sample=(data={})=>({id:crypto.randomUUID(),kind:"sample",data:{code:"legacy-preserved",sampleType:"根际土",sampleTypeCode:"RS",sampleStatus:"已采集",sampleLifeStatus:"已采集",originalClass:"独立原始样品",role:"常规样",...data}});
const collect=row=>({...row,data:{...row.data,sampleStatus:"已采集",sampleLifeStatus:"已采集"}});

test("current and historical sample types keep their names and create three ordinary repeats",()=>{
  const p=point(),rows=[p];assert.equal(MICROBE_SAMPLE_TYPES.filter(type=>!type.legacy).length,14);
  for(const type of MICROBE_SAMPLE_TYPES){const result=makeMicrobeGroup({rows,pointId:p.id,sampleType:type.name});assert.equal(result.records.length,4);const samples=result.records.filter(row=>row.kind==="sample");assert.equal(samples.length,3);assert.deepEqual(samples.map(row=>row.data.replicate),[1,2,3]);assert.ok(samples.every(row=>row.data.sampleStatus==="计划采样" && row.data.sampleLifeStatus==="待采集" && row.data.sampleTypeCode===type.code));assert.ok(samples.every(row=>row.data.serial===undefined && row.data.labelId===undefined && row.data.date==="" && row.data.code==="TEMP-"+row.id));rows.push(...result.records);}
  const summary=microbeSamplingSummary(rows);assert.equal(summary.planned,MICROBE_SAMPLE_TYPES.length*3);assert.equal(summary.collected,0);assert.equal(summary.independentOriginalCollected,0);assert.equal(summary.formal,null);
});

test("all 163 points remain usable, including independent grid points without fungal roles",()=>{
  const grid=PLANNED_POINTS.find(row=>!row.data.fungalCode);assert.ok(grid);
  const result=makeMicrobeGroup({rows:PLANNED_POINTS,pointId:grid.id,sampleType:"水体"});assert.ok(result.records.every(row=>row.data.pointId===grid.id));
  assert.equal(result.records[0].data.visitId,"");assert.equal(result.records[0].data.parameterVersionId,"");
});

test("three fungal bodies produce nine original samples with exact body and CAP/STI/MYC pairing",()=>{
  const p=point(),result=makeFungalPairingGroup({rows:[p],pointId:p.id}),samples=result.records.filter(row=>row.kind==="sample"),bodies=result.records.filter(row=>row.kind==="samplingBody"),groups=result.records.filter(row=>row.kind==="samplingGroup");
  assert.equal(result.records.length,16);assert.equal(samples.length,9);assert.equal(bodies.length,3);assert.equal(groups.length,3);assert.equal(new Set(result.records.map(row=>row.id)).size,16);
  for(let n=1;n<=3;n++){const sameBody=samples.filter(row=>row.data.replicate===n);assert.equal(sameBody.length,3);assert.deepEqual(sameBody.map(row=>row.data.sampleTypeCode).sort(),["CAP","MYC","STI"]);assert.equal(new Set(sameBody.map(row=>row.data.samplingBodyId)).size,1);assert.equal(sameBody[0].data.samplingBodyId,bodies.find(body=>body.data.bodyOrdinal===n).id);}
  assert.ok(bodies.every(row=>row.data.bodyStatus==="待现场选择" && row.data.lat===undefined && row.data.lng===undefined && row.data.distanceFromFirst===undefined));
  assert.equal(microbeSamplingSummary(result.records).collected,0);assert.equal(fungalPairingProgress(result.records[0],result.records).unselectedBodies,3);
});

test("missing repeats never prohibit saving the one actual independently collected sample",()=>{
  const p=point(),result=makeMicrobeGroup({rows:[p],pointId:p.id,sampleType:"根际土"}),group=result.records[0],first=collect(result.records[1]),rows=[p,group,first];
  assert.doesNotThrow(()=>validateMicrobeRecord(first.kind,first.data,rows));
  const progress=microbeGroupProgress(group,rows);assert.equal(progress.collected,1);assert.equal(progress.missing,2);assert.equal(progress.complete,false);
  assert.equal(microbeSamplingSummary(rows).independentOriginalCollected,1);
});

test("blank controls, technical repeats, aliquots and repeated laboratory processing are distinct",()=>{
  const rows=[sample(),sample({originalClass:"空白对照"}),sample({originalClass:"技术重复"}),sample({originalClass:"分装样品"}),sample({originalClass:"重复DNA提取"}),sample({originalClass:"重复测序"}),sample({originalClass:"独立原始样品",role:"空白对照"})],s=microbeSamplingSummary(rows);
  assert.equal(s.collected,7);assert.equal(s.independentOriginalCollected,1);assert.equal(s.blanks,2);assert.equal(s.technical,1);assert.equal(s.aliquots,1);assert.equal(s.repeatDNA,1);assert.equal(s.repeatSequencing,1);assert.equal(s.formal,null);
});

test("maximum serial, void records and unknown legacy classifications never inflate original collection",()=>{
  const old=sample({code:"0123-old",serial:999999,sampleType:"旧表材料",sampleTypeCode:undefined,originalClass:undefined}),voided=sample({serial:1000000,sampleLifeStatus:"作废",notes:"真实作废原因"}),valid=sample({serial:1});
  const before=structuredClone(old),s=microbeSamplingSummary([old,voided,valid,valid]);
  assert.equal(s.allocated,3);assert.equal(s.void,1);assert.equal(s.collected,2);assert.equal(s.independentOriginalCollected,1);assert.equal(s.legacyUnclassified,1);assert.equal(s.formal,null);assert.deepEqual(old,before);
});

test("3600 is an uncapped minimum and formal acceptance stays unknown without approved evaluation rules",()=>{
  const rows=Array.from({length:3601},()=>sample({independenceBasis:"现场真实独立单元依据"})),params={id:crypto.randomUUID(),kind:"projectParameter",data:{code:"v1",parameterStatus:"published",publishedDate:"2026-11-28",parameters:freshProjectParameters()}};
  params.data.parameters.pending.acceptanceCriteria="负责人另附标准文本";params.data.parameters.pending.acceptanceCounting="负责人另附计数说明";
  const s=microbeSamplingSummary([...rows,params]);assert.equal(s.independentOriginalCollected,3601);assert.equal(s.remainingActualOriginal,0);assert.equal(s.formal,null);
  const p=point();assert.equal(makeMicrobeGroup({rows:[p,...rows],pointId:p.id,sampleType:"腐木"}).records.filter(row=>row.kind==="sample").length,3);
});

test("not-applicable components require reasons and human review and do not become collected samples",()=>{
  const p=point(),result=makeFungalPairingGroup({rows:[p],pointId:p.id}),s=result.records.find(row=>row.kind==="sample" && row.data.sampleTypeCode==="MYC"),rows=[p,...result.records];
  assert.throws(()=>validateMicrobeRecord("sample",{...s.data,sampleLifeStatus:"不适用"},rows),/真实原因/);
  const na={...s,data:{...s.data,sampleLifeStatus:"不适用",notApplicableReason:"木生，现场无适合菌际土，未取无关土壤",reviewStatus:"待审核"}},pendingRows=rows.map(row=>row.id===s.id?na:row);
  assert.doesNotThrow(()=>validateMicrobeRecord(na.kind,na.data,pendingRows));assert.equal(fungalPairingProgress(result.records[0],pendingRows).sets[0].slots[2].status,"不适用待审核");assert.equal(microbeSamplingSummary(pendingRows).notApplicable,1);assert.equal(microbeSamplingSummary(pendingRows).collected,0);
  na.data.reviewStatus="已通过";assert.equal(fungalPairingProgress(result.records[0],pendingRows).sets[0].slots[2].status,"已审核不适用");
});

test("different fruiting bodies and unrelated locations cannot silently form paired sets",()=>{
  const p=point(),a=makeFungalPairingGroup({rows:[p],pointId:p.id}),b=makeFungalPairingGroup({rows:[p],pointId:p.id}),rows=[p,...a.records,...b.records],one=a.records.find(row=>row.kind==="sample"),otherBody=b.records.find(row=>row.kind==="samplingBody");
  assert.throws(()=>validateMicrobeRecord(one.kind,{...one.data,samplingBodyId:otherBody.id},rows),/不能混配/);
  const samePairWrongBody=a.records.find(row=>row.kind==="samplingBody" && row.data.bodyOrdinal===2);assert.throws(()=>validateMicrobeRecord(one.kind,{...one.data,samplingBodyId:samePairWrongBody.id},rows),/不能混配/);
  const missing=rows.filter(row=>row.id!==one.id);assert.equal(fungalPairingProgress(a.records[0],missing).sets[0].slots[0].status,"缺少记录");
});

test("nine recorded samples do not confirm three physical bodies without field confirmation",()=>{
  const p=point(),result=makeFungalPairingGroup({rows:[p],pointId:p.id}),rows=result.records.map(row=>row.kind==="sample"?collect(row):row),pair=rows[0];
  assert.equal(fungalPairingProgress(pair,rows).collected,9);assert.equal(fungalPairingProgress(pair,rows).complete,false);
  for(const body of rows.filter(row=>row.kind==="samplingBody"))body.data.bodyStatus="已现场确认";
  assert.equal(fungalPairingProgress(pair,rows).complete,true);
  const split=rows.find(row=>row.kind==="sample");split.data.originalClass="分装样品";assert.equal(fungalPairingProgress(pair,rows).complete,false);assert.equal(fungalPairingProgress(pair,rows).collected,8);
});

test("real monitoring context and only published parameter versions can be linked",()=>{
  const p=point(),other=point(),visit={id:crypto.randomUUID(),kind:"monitoringVisit",data:{pointId:p.id}},obs={id:crypto.randomUUID(),kind:"monitorObservation",data:{visitId:visit.id,species:"原观察中的待定名称"}},version={id:crypto.randomUUID(),kind:"projectParameter",data:{code:"v1",parameterStatus:"published",publishedDate:"2026-11-28"}},rows=[p,other,visit,obs,version];
  const result=makeFungalPairingGroup({rows,pointId:p.id,observationId:obs.id});assert.equal(result.records[0].data.visitId,visit.id);assert.equal(result.records[0].data.observationId,obs.id);assert.equal(result.records[0].data.species,obs.data.species);assert.equal(result.records[0].data.parameterVersionId,version.id);
  assert.throws(()=>makeFungalPairingGroup({rows,pointId:other.id,observationId:obs.id}),/不对应/);
  assert.throws(()=>makeMicrobeGroup({rows:[p,{...version,data:{...version.data,parameterStatus:"draft"}}],pointId:p.id,sampleType:"根际土",parameterVersionId:version.id}),/已发布/);
});

test("the page reports real separate counts, preserves uncertainty, and provides corrections",()=>{
  const p=point(),a=makeMicrobeGroup({rows:[p],pointId:p.id,sampleType:"根际土"}),b=makeFungalPairingGroup({rows:[p],pointId:p.id}),html=renderMicrobeSamplingPage({rows:[p,...a.records,...b.records],filters:{}});
  assert.match(html,/每类不设固定配额/);assert.match(html,/正式验收有效样品/);assert.match(html,/待认定/);assert.match(html,/同一样品分三管不能作为三个生物学重复|同一样品分装/);assert.match(html,/不能提前作为验收数量/);assert.match(html,/不同位置不自动解释为不同遗传个体/);assert.match(html,/data-kind="sample"/);assert.match(html,/data-action="microbe-pair-detail"/);
});
