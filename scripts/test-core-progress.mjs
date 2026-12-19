import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pointProgressStatus, samplingReminderSummary, renderSamplingProgress } from "../public/field/core-progress.mjs";
import { NAV_LINKS, renderView } from "../public/field/views.mjs";
import { PLANNED_POINTS } from "../public/field/planned-points.mjs";
import { makeMicrobeGroup, makeFungalPairingGroup, microbeSamplingSummary } from "../public/field/microbe-sampling.mjs";
import { prepareMonitoringVisits } from "../public/field/monitoring.mjs";
import { createStandardGalleryController } from "../public/field/standard-gallery.mjs";

const gridPoint=()=>structuredClone(PLANNED_POINTS.find(row=>!row.data.fungalCode));
function context(rows,extra={}) {
  const lookup=new Map(rows.map(row=>[row.kind+":"+row.id,row]));
  return {rows,queue:[],events:[],labels:[],view:"home",filters:{},qaMode:"issues",page:0,progressStatus:"",referenceEntries:[],referenceState:"local",selectedPoint:"",selectedTrack:"",reverse:false,onlineLayer:false,currentPosition:null,trackDraft:null,tracking:false,trackMessage:"",find:(kind,id)=>lookup.get(kind+":"+id),...extra};
}
const collected=records=>records.map(row=>row.kind==="sample"?{...row,data:{...row.data,sampleStatus:"已采集",sampleLifeStatus:"已采集",independenceBasis:"测试夹具记录的三个独立来源"}}:row);

test("163 planned points show the 6–10 type goal without inventing collected samples",()=>{
  const rows=structuredClone(PLANNED_POINTS),before=structuredClone(rows),summary=samplingReminderSummary(rows);
  assert.equal(summary.total,163);assert.equal(summary.notStarted,163);assert.equal(summary.registered,0);assert.equal(summary.missingRegistered,0);
  assert.ok(summary.entries.every(entry=>entry.actualSamples===0 && entry.plannedSamples===0 && entry.missing===0));
  const html=renderSamplingProgress(context(rows));
  assert.match(html,/6–10种实际材料/);assert.match(html,/验收标准待确认/);
  assert.ok(!html.includes("3423 项待补") && !html.includes("缺少 3423"));
  assert.deepEqual(rows,before);
});
test("only actually registered group slots become missing; one actual repeat is saveable and counted separately",()=>{
  const point=gridPoint(),plan=makeMicrobeGroup({rows:[point],pointId:point.id,sampleType:"根际土"}),rows=[point,...plan.records];
  const planned=pointProgressStatus(point,rows);assert.equal(planned.missing,3);assert.equal(planned.plannedSamples,3);assert.equal(planned.actualSamples,0);
  const first=plan.records.find(row=>row.kind==="sample"),one=rows.map(row=>row.id===first.id?{...row,data:{...row.data,sampleStatus:"已采集",sampleLifeStatus:"已采集"}}:row),partial=pointProgressStatus(point,one);
  assert.equal(partial.actualSamples,1);assert.equal(partial.plannedSamples,2);assert.equal(partial.missing,2);assert.equal(partial.status,"进行中");
  const fullRows=[point,...collected(plan.records)],complete=pointProgressStatus(point,fullRows);
  assert.equal(complete.missing,0);assert.equal(complete.actualSamples,3);assert.equal(complete.status,"进行中");assert.equal(complete.sampling.typeCount,1);
  const summary=microbeSamplingSummary(fullRows);assert.equal(summary.formal,null);assert.match(summary.formalReason,/待确定/);
  assert.match(renderSamplingProgress(context(fullRows)),/“已登记待核”不表示验收完成/);
});
test("retained monitoring records neither start sampling progress nor block point registration",async()=>{
  const point=structuredClone(PLANNED_POINTS.find(row=>row.data.fungalCode)),prepared=await prepareMonitoringVisits([point]);
  const initial=[point,...prepared.records],baseline=pointProgressStatus(point,[point]),before=structuredClone(initial);
  assert.deepEqual(pointProgressStatus(point,initial),baseline);assert.equal(baseline.status,"未开始");
  const historic=initial.map(row=>row.kind==="monitoringVisit"?{...row,data:{...row.data,monitoringStatus:"已审核",date:"",people:""}}:row);
  assert.deepEqual(pointProgressStatus(point,historic),baseline);assert.deepEqual(initial,before);
  let sampled=[point];for(const sampleType of ["根际土","非根际土","植物","树皮","岩石表面","腐木"]){const group=makeMicrobeGroup({rows:sampled,pointId:point.id,sampleType});sampled.push(...collected(group.records));}
  const complete=pointProgressStatus(point,sampled);assert.equal(complete.sampling.complete,true);assert.equal(complete.status,"已登记待核");
  assert.deepEqual(pointProgressStatus(point,[...sampled,...prepared.records]),complete);
  assert.ok(!renderSamplingProgress(context(initial)).includes('href="#monitoring"'));
});
test("nine collected paired materials do not complete three unconfirmed fruiting bodies",()=>{
  const point=gridPoint(),plan=makeFungalPairingGroup({rows:[point],pointId:point.id,species:"测试形态种"}),rows=[point,...collected(plan.records)],progress=pointProgressStatus(point,rows);
  assert.equal(progress.actualSamples,9);assert.equal(progress.pairs[0].collected,9);assert.equal(progress.pairs[0].complete,false);
  assert.equal(progress.pairs[0].unselectedBodies,3);assert.equal(progress.status,"信息待补");
  assert.ok(progress.reviewReasons.some(reason=>reason.includes("采样单元待现场确认")));
  const confirmed=rows.map(row=>row.kind==="samplingBody"?{...row,data:{...row.data,bodyStatus:"已现场确认"}}:row),done=pointProgressStatus(point,confirmed);
  assert.equal(done.pairs[0].complete,true);assert.equal(done.status,"进行中");assert.equal(done.sampling.typeCount,3);assert.equal(microbeSamplingSummary(confirmed).formal,null);
});
test("normalized duplicate planned source identities cannot inflate 163 sites or become accepted completion",()=>{
  const rows=structuredClone(PLANNED_POINTS),point=rows[0],duplicate={...structuredClone(point),id:crypto.randomUUID(),data:{...point.data,code:"duplicate-test",plannedId:" "+point.data.plannedId.toUpperCase()+" "}};
  const all=[...rows,duplicate],summary=samplingReminderSummary(all);
  assert.equal(summary.total,163);assert.equal(all.length,164);
  assert.ok(summary.entries.some(entry=>entry.reviewReasons.some(reason=>reason.includes("重复"))));
  assert.equal(pointProgressStatus(duplicate,all).status,"信息待补");
  assert.ok(!summary.entries.some(entry=>entry.status==="已完成"));
});
test("every NAV page renders empty and all 163 source points without missing module exports",t=>{
  assert.equal(new Set(NAV_LINKS.map(([id])=>id)).size,NAV_LINKS.length);
  assert.deepEqual(NAV_LINKS.map(([id])=>id),["quick","weather","progress","map"]);
  const timings=[];
  for(const rows of [[],structuredClone(PLANNED_POINTS)])for(const [view] of NAV_LINKS){
    const start=performance.now(),html=renderView(context(rows,{view})),elapsed=performance.now()-start;
    assert.equal(typeof html,"string",view);assert.ok(html.length>100,view);
    assert.ok(html.length<1000000,"bounded output for "+view);
    timings.push({view,rows:rows.length,ms:elapsed,characters:html.length});
  }
  const slowest=[...timings].sort((a,b)=>b.ms-a.ms)[0];
  t.diagnostic(NAV_LINKS.length+" NAV views × empty/163 points rendered; slowest "+slowest.view+" "+slowest.ms.toFixed(1)+" ms (Node; browser timing not claimed).");
});
test("root app and views named imports resolve against the actual current module exports",async()=>{
  for(const file of ["app.mjs","views.mjs"]){
    const url=new URL("../public/field/"+file,import.meta.url),source=await readFile(url,"utf8");
    for(const match of source.matchAll(/^import\s+\{([^}]+)\}\s+from\s+["'](\.\/[^"']+)["'];?/gm)){
      const module=await import(new URL(match[2],url));
      for(const item of match[1].split(",")){const name=item.trim().split(/\s+as\s+/)[0];assert.ok(Object.hasOwn(module,name),file+" import "+name+" from "+match[2]);}
    }
  }
});
test("a selected actual standard body GPS panel links exactly its active photos, preserving body boundaries",()=>{
  const point=gridPoint(),species={id:crypto.randomUUID(),kind:"standardSpecies",data:{code:"FSP001",acceptedName:"Russula testensis",species:"测试种",organismGroup:"大型真菌",standardStatus:"候选",aliases:[]}},
    body={id:crypto.randomUUID(),kind:"standardBody",data:{code:"FSP001-B001",speciesId:species.id,pointId:point.id,date:"2027-07-01",people:"调查甲",sameBodyConfirmed:"是",lat:27.725123,lng:117.812345,elevation:811}},
    otherBody={id:crypto.randomUUID(),kind:"standardBody",data:{code:"FSP001-B002",speciesId:species.id,pointId:point.id,lat:27.9,lng:117.9}};
  const photo=(parent,index,status="待审核")=>({id:crypto.randomUUID(),kind:"standardPhoto",data:{code:"test-photo-"+parent.id+"-"+index,speciesId:species.id,bodyId:parent.id,photoRole:["外部形态","产孢结构","完整子实体及基部","生境与基质"][index%4],photoStatus:status,photoQuality:"待人工核对",files:[{id:crypto.randomUUID(),name:"原图"+index+".jpg",type:"image/jpeg",size:100}]}});
  const active=[0,1,2,3].map(index=>photo(body,index)),retired=photo(body,4,"停用"),foreign=photo(otherBody,0),rows=[point,species,body,otherBody,...active,retired,foreign];
  const html=renderView(context(rows,{view:"map",selectedPoint:body.id})),panel=html.slice(html.indexOf("标准图库子实体实际位置")).split("</section>")[0];
  assert.match(panel,/FSP001-B001/);assert.ok(panel.includes("27.725123") && panel.includes("117.812345"),"actual body coordinates are visible for checking");
  assert.equal([...panel.matchAll(/data-photo-id=/g)].length,4);
  for(const row of active)assert.ok(panel.includes(row.data.files[0].id));
  assert.ok(!panel.includes(retired.data.files[0].id));assert.ok(!panel.includes(foreign.data.files[0].id));
});
test("standard gallery routes a real body to map and shows its own source coordinates without saving",()=>{
  const species={id:crypto.randomUUID(),kind:"standardSpecies",data:{code:"FSP001",acceptedName:"Russula testensis",standardStatus:"候选",aliases:[]}},body={id:crypto.randomUUID(),kind:"standardBody",data:{code:"FSP001-B001",speciesId:species.id,lat:27.725123,lng:117.812345}};
  const oldDocument=globalThis.document,modals=[];globalThis.document={addEventListener(){},removeEventListener(){}};
  try{
    const controller=createStandardGalleryController({modal:(...args)=>modals.push(args),getRows:()=>[species,body],saveRecord:()=>{throw new Error("view must not save");}});
    assert.equal(controller.handle("standard-view",species.id),true);
    const html=modals[0][1];assert.ok(html.includes("27.725123") && html.includes("117.812345"));
    assert.ok(html.includes('data-action="map-body"') && html.includes('data-id="'+body.id+'"'));
    controller.dispose();
  }finally{globalThis.document=oldDocument;}
});

