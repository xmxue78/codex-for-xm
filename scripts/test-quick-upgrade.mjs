import test from 'node:test';
import assert from 'node:assert/strict';
import {PLANNED_POINTS} from '../public/field/planned-points.mjs';
import {resolveQuickPoint} from '../public/field/quick-points.mjs';
import {fieldPointSamplingProgress} from '../public/field/microbe-schema.mjs';
import {quickIndex,slotReport,quickTotals} from '../public/field/quick-index.mjs';
import {makeQuickGroup} from '../public/field/quick-sampling.mjs';
const row=(kind,data)=>({kind,id:crypto.randomUUID(),revision:1,data});
function fixture(){
 const point=structuredClone(PLANNED_POINTS[0]);point.data.seasonPlan='干湿两季';
 const visit=row('samplingEvent',{code:'EVENT-isolated',pointId:point.id,startedAt:'2026-08-20T08:00:00Z',eventStatus:'进行中'});
 const group=makeQuickGroup({rows:[point,visit],event:visit,sampleTypeCode:'BS'}).records;
 return {point,visit,group,rows:[point,visit,...group],slots:group.filter(r=>r.kind==='samplingSlot'),id:group.find(r=>r.kind==='samplingGroup').id};
}
const sample=(slot,code,season='干季',extra={})=>row('sample',{...slot.data,code,season,samplingSlotId:slot.id,sampleStatus:'已采集',sampleLifeStatus:'已采集',originalClass:'独立原始样品',role:'常规样',...extra});

test('all 163 physical identifiers and 52 fungal aliases resolve exactly with shared and independent point IDs',()=>{
 let aliases=0;
 for(const p of PLANNED_POINTS){assert.equal(resolveQuickPoint(PLANNED_POINTS,p.data.code).id,p.id);if(p.data.fungalCode){aliases++;assert.equal(resolveQuickPoint(PLANNED_POINTS,p.data.fungalCode.toLowerCase()).id,p.id)}}
 assert.equal(aliases,52);assert.equal(resolveQuickPoint(PLANNED_POINTS,'G001').id,resolveQuickPoint(PLANNED_POINTS,'L2-13').id);
 assert.notEqual(resolveQuickPoint(PLANNED_POINTS,'G003').id,resolveQuickPoint(PLANNED_POINTS,'L3-03').id);
 for(const code of ['G00','1','L2','G999'])assert.throws(()=>resolveQuickPoint(PLANNED_POINTS,code));
});
test('two dry samples and one wet sample stay 2/3 and 1/3 even under one historical group',()=>{
 const f=fixture(),samples=f.slots.map((slot,i)=>sample(slot,String(i+1),i===2?'湿季':'干季'));
 const p=fieldPointSamplingProgress([...f.rows,...samples],f.point.id);
 assert.deepEqual(p.types.map(t=>[t.season,t.confirmed,t.expected]),[['干季',2,3],['湿季',1,3]]);
 assert.equal(p.readyTypes,0);assert.equal(p.complete,false);
 const report=slotReport([...f.rows,...samples],{eventId:f.visit.id,entries:{}});
 assert.equal(report.groups.get(f.id).mixed,true);assert.equal(report.groups.get(f.id).done,0);
});
test('same material stays scoped to visits, groups and distinct repeat positions',()=>{
 const f=fixture(),other=row('samplingEvent',{...f.visit.data,code:'EVENT-other'});
 const group=makeQuickGroup({rows:[...f.rows,other],event:other,sampleTypeCode:'BS'}).records;
 const later=group.filter(r=>r.kind==='samplingSlot'),saved=[sample(f.slots[0],'1'),sample(f.slots[1],'2'),sample(later[0],'3')];
 const p=fieldPointSamplingProgress([...f.rows,other,...group,...saved],f.point.id);
 assert.deepEqual(p.types.filter(t=>t.season==="干季").map(t=>[t.eventId,t.confirmed]),[[f.visit.id,2],[other.id,1]]);
 const duplicate=sample(f.slots[0],'4');
 const check=fieldPointSamplingProgress([...f.rows,...saved.slice(0,2),duplicate],f.point.id);
 assert.equal(check.types.find(t=>t.season==='干季').confirmed,1);assert.equal(check.types.find(t=>t.season==='干季').duplicates,1);
});
test('blank controls remain separate from independent originals and never complete ordinary repeat progress',()=>{
 const f=fixture(),saved=f.slots.map((s,i)=>sample(s,String(i+1),'干季',{role:'空白对照',originalClass:'空白对照'})),rows=[...f.rows,...saved];
 assert.equal(quickTotals(rows).blanks,3);assert.equal(quickTotals(rows).independent,0);
 const p=fieldPointSamplingProgress(rows,f.point.id);assert.equal(p.blanks,3);assert.equal(p.confirmed,0);assert.equal(p.complete,false);
 const report=slotReport(rows,{eventId:f.visit.id,entries:{}});assert.equal(report.saved,3);assert.equal(report.groups.get(f.id).done,0);assert.equal(report.missing,3);
});
test('snapshot indexes are reused until a new storage snapshot changes a record at the same length',()=>{
 const f=fixture();const a=sample(f.slots[0],'1'),rows=[...f.rows,a];
 assert.equal(quickIndex(rows),quickIndex(rows));assert.equal(quickTotals(rows).independent,1);
 const next=rows.map(r=>r.id===a.id?{...r,data:{...r.data,sampleLifeStatus:'作废'}}:r);
 assert.notEqual(quickIndex(rows),quickIndex(next));assert.equal(quickTotals(next).independent,0);assert.equal(quickTotals(rows).independent,1);
});
