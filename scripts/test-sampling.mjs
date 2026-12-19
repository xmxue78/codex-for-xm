import assert from "node:assert/strict";
import test from "node:test";
import { makeSamplingSet, nextSampleNumber, plannedSeasons, pointSamplingProgress, samplingSummary } from "../public/field/sampling.mjs";

const types=Array.from({length:7},(_,i)=>"测试类型 "+(i+1));
const point=()=>({kind:"point",id:crypto.randomUUID(),data:{code:"P",sampleTypes:types}});
const sample=(code,data={})=>({kind:"sample",id:crypto.randomUUID(),data:{code,...data}});

test("one point creates 21 individually numbered planned samples",()=>{
  const p=point(),rows=[p],before=JSON.stringify(rows);
  const records=makeSamplingSet({point:p,types,rows,date:"2026-11-27",people:"采样员"});
  assert.equal(records.length,21); assert.equal(new Set(records.map(row=>row.id)).size,21);
  assert.deepEqual(records.map(row=>row.data.code),Array.from({length:21},(_,i)=>String(i+1)));
  for (const name of types) assert.deepEqual(records.filter(row=>row.data.sampleType===name).map(row=>row.data.replicate),[1,2,3]);
  assert.ok(records.every(row=>row.data.pointId===p.id && row.data.season==="干季" && row.data.sampleStatus==="计划采样" && !row.data.material && !row.data.organismGroup));
  assert.equal(JSON.stringify(rows),before);
});

test("numeric allocation preserves old identifiers and guards unsafe numbers",()=>{
  const rows=[sample("0009"),sample("S999"),sample("100"),sample("０１２")];
  assert.equal(nextSampleNumber(rows),101); assert.equal(nextSampleNumber([]),1);
  assert.equal(nextSampleNumber([sample("0"),sample("unknown")]),1);
  assert.throws(()=>nextSampleNumber([sample("9007199254740991")]),/安全/);
  const p=point();
  assert.throws(()=>makeSamplingSet({point:p,types,rows:[p,sample("9007199254740990")]}),/安全/);
});

test("partially filled point only creates missing type/replicate slots",()=>{
  const p=point(),first=makeSamplingSet({point:p,types,rows:[p]});
  const old=first.filter((_,i)=>i!==2 && i!==20),rows=[p,...old],before=JSON.stringify(rows);
  const remaining=makeSamplingSet({point:p,types,rows});
  assert.equal(remaining.length,2); assert.deepEqual(remaining.map(row=>[row.data.sampleType,row.data.replicate]),[[types[0],3],[types[6],3]]);
  assert.deepEqual(remaining.map(row=>row.data.code),["21","22"]); assert.equal(JSON.stringify(rows),before);
  assert.equal(makeSamplingSet({point:p,types,rows:[p,...first]}).length,0);
  assert.throws(()=>makeSamplingSet({point:p,types,rows:[p,...first,{...first[0],id:crypto.randomUUID()}]}),/相同类型、相同重复号/);
});

test("requires seven distinct named types and a real existing point",()=>{
  const p=point();
  assert.throws(()=>makeSamplingSet({point:p,types,rows:[]}),/已登记/);
  assert.throws(()=>makeSamplingSet({point:{...p,id:"P-1"},types,rows:[p]}),/已登记/);
  assert.throws(()=>makeSamplingSet({point:p,types:types.slice(1),rows:[p]}),/7 种/);
  assert.throws(()=>makeSamplingSet({point:p,types:[...types.slice(0,6),""],rows:[p]}),/名称/);
  assert.throws(()=>makeSamplingSet({point:p,types:[...types.slice(0,6)," 测试类型 1 "],rows:[p]}),/不能重复/);
  assert.throws(()=>makeSamplingSet({point:p,types,rows:[p],date:"2026-02-30"}),/日期无效/);
});

test("planned samples never count as collected; duplicate slots are explicit",()=>{
  const p=point(),records=makeSamplingSet({point:p,types,rows:[p]});
  let progress=pointSamplingProgress(p,[p,...records]);
  assert.equal(progress.registered,21);assert.equal(progress.collected,0);assert.equal(progress.missing,0);
  records[0].data.sampleStatus="已采集";
  progress=pointSamplingProgress(p,[p,...records,sample("22",{pointId:p.id})]);
  assert.equal(progress.collected,1);assert.equal(progress.unassigned.length,1);
  assert.equal(samplingSummary([p,...records]).completePoints,0);
  records.forEach(row=>row.data.sampleStatus="已采集");
  assert.equal(samplingSummary([p,...records]).completePoints,1);
  progress=pointSamplingProgress(p,[p,...records,{...records[0],id:crypto.randomUUID()}]);
  assert.equal(progress.duplicates,1);assert.equal(progress.collected,20);assert.equal(progress.types[0].slots[0].status,"重复");
  assert.equal(pointSamplingProgress({...p,data:{}},[p,...records]).hasPlan,false);
});

test("dry and wet seasons have independent slots; unknown season is never assigned",()=>{
  const p=point(),rows=[p];
  const dry=makeSamplingSet({point:p,types,rows});rows.push(...dry);
  const wet=makeSamplingSet({point:p,types,rows,season:"湿季"});rows.push(...wet);
  assert.equal(wet.length,21);assert.equal(wet[0].data.code,"22");assert.ok(wet.every(row=>row.data.season==="湿季"));
  assert.equal(makeSamplingSet({point:p,types,rows,season:"湿季"}).length,0);
  assert.equal(makeSamplingSet({point:p,types,rows,season:"干季"}).length,0);
  const dual={...p,data:{...p.data,seasonPlan:"干湿两季"}};
  assert.deepEqual(plannedSeasons(p),["干季"]);assert.deepEqual(plannedSeasons(dual),["干季","湿季"]);
  let progress=pointSamplingProgress(dual,rows);
  assert.equal(progress.total,42);assert.equal(progress.registered,42);assert.equal(progress.seasons.length,2);
  dry[0].data.sampleStatus="已采集";wet[0].data.sampleStatus="已采集";
  const unknown=sample("43",{pointId:p.id,sampleType:types[0],replicate:1,sampleStatus:"已采集"});
  rows.push(unknown);
  progress=pointSamplingProgress(dual,rows);
  assert.equal(progress.unassigned.length,1);assert.equal(progress.collected,2);assert.equal(progress.seasons[0].collected,1);assert.equal(progress.seasons[1].collected,1);
  assert.equal(progress.duplicates,0);
  assert.equal(makeSamplingSet({point:p,types,rows:[p,unknown],season:"干季"}).length,21);
  const summary=samplingSummary(rows);
  assert.equal(summary.dryCollected,1);assert.equal(summary.wetCollected,1);assert.equal(summary.unknownSeasonCollected,1);
  assert.throws(()=>makeSamplingSet({point:p,types,rows,season:"待核实"}),/干季或湿季/);
  assert.throws(()=>makeSamplingSet({point:p,types,rows:[...rows,{...wet[0],id:crypto.randomUUID()}],season:"湿季"}),/同一季节/);
});

test("existing typed samples lock the same seven type names and order across seasons",()=>{
  const p=point(),dry=makeSamplingSet({point:p,types,rows:[p]}),rows=[p,...dry];
  const renamed=["新名称",...types.slice(1)];
  assert.throws(()=>makeSamplingSet({point:p,types:renamed,rows,season:"湿季"}),/沿用原有 7 种类型及顺序/);
  assert.throws(()=>makeSamplingSet({point:p,types:[...types].reverse(),rows,season:"湿季"}),/沿用原有/);
  assert.equal(makeSamplingSet({point:p,types:types.map(name=>" "+name+" "),rows,season:"湿季"}).length,21);
  assert.equal(makeSamplingSet({point:p,types:renamed,rows:[p],season:"湿季"}).length,21);
  const unset={...p,data:{code:"P"}};
  assert.equal(makeSamplingSet({point:unset,types:renamed,rows:[unset,...dry],season:"湿季"}).length,21);
  assert.equal(makeSamplingSet({point:p,types:renamed,rows:[p,sample("22",{pointId:p.id})],season:"湿季"}).length,21);
});

test("163 dry-season points plus 9 wet-season revisits reach 3612 with unique numbers",()=>{
  const rows=[];
  for (let i=0;i<163;i++) {
    const p=point();if (i<9) p.data.seasonPlan="干湿两季";rows.push(p);
    rows.push(...makeSamplingSet({point:p,types,rows}));
    if (i<9) rows.push(...makeSamplingSet({point:p,types,rows,season:"湿季"}));
  }
  const summary=samplingSummary(rows);
  assert.equal(summary.total,3612);assert.equal(summary.targetPoints,163);assert.equal(summary.dryTarget,3423);
  assert.equal(summary.wetPointsCount,9);assert.equal(summary.minimumWetPoints,9);assert.equal(summary.plannedTotal,3612);assert.equal(summary.fullSetTarget,3612);
  assert.equal(summary.collected,0);assert.equal(summary.remaining,3600);assert.equal(nextSampleNumber(rows),3613);
  assert.equal(new Set(rows.filter(row=>row.kind==="sample").map(row=>row.data.code)).size,3612);
  const allDry=samplingSummary(rows.map(row=>row.kind==="point"?{...row,data:{...row.data,seasonPlan:"仅干季"}}:row));
  assert.equal(allDry.plannedTotal,3423);assert.equal(allDry.wetPointsCount,0);
});
