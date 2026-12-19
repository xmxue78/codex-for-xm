import {PLANNED_POINTS} from "../public/field/planned-points.mjs";
import {quickControllerDocument} from "./fixtures/quick-controller-dom.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { detailView, renderView, mapRecordRows } from "../public/field/views.mjs";
import { renderInstrumentPage } from "../public/field/instrument-import.mjs";
import { createQuickSamplingController } from "../public/field/quick-sampling.mjs";

const uuid=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const row=(kind,n,data)=>({kind,id:uuid(n),key:kind+":"+uuid(n),revision:1,createdAt:"2026-11-29T00:00:00Z",updatedAt:"2026-11-29T00:00:00Z",data:{files:[],...data}});
function context(rows,extra={}) {
  const lookup=new Map(rows.map(item=>[item.kind+":"+item.id,item]));
  return {rows,queue:[],events:[],labels:[],view:"home",filters:{},qaMode:"issues",page:0,progressStatus:"",referenceEntries:[],referenceState:"local",selectedPoint:"",selectedTrack:"",reverse:false,onlineLayer:false,currentPosition:null,trackDraft:null,tracking:false,trackMessage:"",find:(kind,id)=>lookup.get(kind+":"+id),...extra};
}
function fixture() {
  const point=row("point",1,{code:"原方案P01",lat:27.1,lng:117.1,boundaryStatus:"现场已核对"});
  const gpsA=row("gpsWaypoint",2,{pointId:point.id,code:"GPS-A",waypointName:"实测航点A",lat:27.21,lng:117.21,coordinateSystem:"WGS84",matchStatus:"已人工确认",positionSource:"手持GPS"});
  const gpsB=row("gpsWaypoint",3,{pointId:point.id,code:"GPS-B",waypointName:"实测航点B",lat:27.32,lng:117.32,coordinateSystem:"WGS84",matchStatus:"已人工确认",positionSource:"手持GPS"});
  const eventA=row("samplingEvent",4,{code:"事件A",pointId:point.id,gpsWaypointId:gpsA.id,eventStatus:"进行中",startedAt:"2026-11-29T00:00:00Z",people:"甲队调查员",weather:"晴",habitat:"常绿阔叶林"});
  const eventB=row("samplingEvent",5,{code:"事件B",pointId:point.id,gpsWaypointId:gpsB.id,eventStatus:"进行中",startedAt:"2026-11-29T02:00:00Z",people:"乙队调查员",weather:"阴",habitat:"茶园"});
  const groupA=row("samplingGroup",6,{code:"组A",pointId:point.id,eventId:eventA.id,sampleType:"根际土",sampleTypeCode:"RS"});
  const groupB=row("samplingGroup",7,{code:"组B",pointId:point.id,eventId:eventB.id,sampleType:"根际土",sampleTypeCode:"RS"});
  const slot=(n,event,group,replicate)=>row("samplingSlot",n,{code:"待采位置"+n,pointId:point.id,eventId:event.id,samplingGroupId:group.id,sampleType:"根际土",sampleTypeCode:"RS",replicate,slotStatus:"待采样"});
  const slotA=slot(8,eventA,groupA,1),slotA2=slot(9,eventA,groupA,2),slotB=slot(10,eventB,groupB,1);
  const sample=(n,code,event,group,slot)=>row("sample",n,{code,pointId:point.id,eventId:event.id,samplingGroupId:group.id,samplingSlotId:slot.id,replicate:slot.data.replicate,sampleType:"根际土",sampleTypeCode:"RS",material:"根际土壤",sampleStatus:"已采集",sampleLifeStatus:"已采集",originalClass:"独立原始样品",independenceBasis:"合成测试夹具中的不同采样单元",role:"常规样"});
  const sampleA=sample(11,"0001",eventA,groupA,slotA),sampleA2=sample(12,"0009",eventA,groupA,slotA2),sampleB=sample(13,"0021",eventB,groupB,slotB);
  const photo=(n,event,extra={})=>row("fieldPhoto",n,{code:"照片"+n,pointId:point.id,eventId:event.id,photoCategory:"样品",sha256:"a".repeat(64),files:[{id:uuid(n+100),name:"合成图片"+n+".png",type:"image/png",size:20}],...extra});
  const photoA=photo(20,eventA,{sampleId:sampleA.id,samplingSlotId:slotA.id}),photoSlotA=photo(21,eventA,{samplingSlotId:slotA.id}),photoA2=photo(22,eventA,{sampleId:sampleA2.id}),photoB=photo(23,eventB,{sampleId:sampleB.id,samplingSlotId:slotB.id}),environmentA=photo(24,eventA,{photoCategory:"采样点环境"}),environmentB=photo(25,eventB,{photoCategory:"采样点环境"});
  const batch=row("measurementBatch",30,{code:"仪器批次A",title:"合成仪器批次",instrumentKind:"soil",sourceMode:"手工录入"});
  const reading=row("instrumentReading",31,{code:"事件共享pH原读数",batchId:batch.id,instrumentKind:"soil",pointId:point.id,eventId:eventA.id,parameterId:"ph",parameterLabel:"共享事件pH",value:5.3,rawValue:"5.3",unit:"无量纲",measurementKind:"直接测量",sharing:"共享读数",basis:"原位",confirmationStatus:"已人工确认"});
  return {point,gpsA,gpsB,eventA,eventB,groupA,groupB,slotA,slotA2,slotB,sampleA,sampleA2,sampleB,photoA,photoSlotA,photoA2,photoB,environmentA,environmentB,batch,reading,rows:[point,gpsA,gpsB,eventA,eventB,groupA,groupB,slotA,slotA2,slotB,sampleA,sampleA2,sampleB,photoA,photoSlotA,photoA2,photoB,environmentA,environmentB,batch,reading]};
}
const images=html=>[...html.matchAll(/data-photo-id="([^"]+)"/g)].map(match=>match[1]);
function section(html,title) {const start=html.indexOf("<h3>"+title+"</h3>");assert.ok(start>=0,"missing visible section "+title);return html.slice(start,html.indexOf("</section>",start));}
function buttons(html) {
  return [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map(match=>({attrs:Object.fromEntries([...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(part=>[part[1],part[2]])),text:match[2].replace(/<[^>]*>/g,"")}));
}

test("two GPS positions sharing a plan point display only their own event samples and photographs",()=>{
  const f=fixture(),before=structuredClone(f.rows);
  for(const [gps,own,foreign,environment] of [[f.gpsA,[f.photoA,f.photoSlotA,f.photoA2],f.photoB,f.environmentA],[f.gpsB,[f.photoB],f.photoA,f.environmentB]]) {
    const html=renderView(context(f.rows,{view:"map",selectedPoint:gps.id}));
    assert.match(html,/实采位置/);assert.ok(html.includes(gps.data.waypointName));assert.ok(html.includes(String(gps.data.lat))&&html.includes(String(gps.data.lng)));
    const actual=new Set(images(html));assert.deepEqual(actual,new Set([...own,environment].map(photo=>photo.data.files[0].id)));assert.ok(!actual.has(foreign.data.files[0].id));
  }
  assert.deepEqual(f.rows,before,"rendering must not manufacture records or change their location");
});

test("a sample detail keeps its own slot photos, event habitat and shared instrument reference",()=>{
  const f=fixture(),ctx=context(f.rows),a=detailView(f.sampleA,ctx),b=detailView(f.sampleB,ctx);
  assert.deepEqual(new Set(images(a)),new Set([f.photoA,f.photoSlotA].map(photo=>photo.data.files[0].id)));assert.deepEqual(images(b),[f.photoB.data.files[0].id]);
  const habitat=section(a,"本次公共生境（引用事件原记录）");assert.ok(habitat.includes("事件A")&&habitat.includes("常绿阔叶林"));assert.ok(!habitat.includes("事件B")&&!habitat.includes("茶园"));
  const ownGPS=section(a,"关联实采位置");assert.ok(ownGPS.includes("实测航点A"));assert.ok(!ownGPS.includes("实测航点B"));
  assert.match(section(a,"仪器原始读数与共享口径"),/共享事件pH/);assert.ok(!section(b,"仪器原始读数与共享口径").includes("共享事件pH"));
});

test("sample map actions prefer an actual body, then actual GPS, and name the plan-only fallback",()=>{
  const f=fixture(),body=row("samplingBody",40,{code:"实体A",pointId:f.point.id,eventId:f.eventA.id,lat:27.456,lng:117.456,bodyStatus:"已现场确认"}),withBody={...f.sampleA,data:{...f.sampleA.data,samplingBodyId:body.id}};
  let ctx=context([...f.rows,body]),button=buttons(detailView(withBody,ctx)).find(item=>item.attrs["data-action"]==="map-point");assert.equal(button.attrs["data-id"],body.id);assert.equal(button.text,"照片与样品的实际地图位置");
  button=buttons(detailView(f.sampleA,ctx)).find(item=>item.attrs["data-action"]==="map-point");assert.equal(button.attrs["data-id"],f.gpsA.id);assert.equal(button.text,"照片与样品的实际地图位置");
  const legacy={...f.sampleA,data:{...f.sampleA.data,eventId:"",gpsWaypointId:""}};button=buttons(detailView(legacy,ctx)).find(item=>item.attrs["data-action"]==="map-point");assert.equal(button.attrs["data-id"],f.point.id);assert.equal(button.text,"查看计划采样点");
});

test("an independently located fruiting body keeps its photos off the event GPS panel",()=>{
  const f=fixture(),body=row("samplingBody",41,{code:"独立位置实体",pointId:f.point.id,eventId:f.eventA.id,lat:27.456,lng:117.456,bodyStatus:"已现场确认"});
  const rows=f.rows.map(item=>item.id===f.sampleA.id?{...item,data:{...item.data,samplingBodyId:body.id}}:item);rows.push(body);
  const gpsPhotos=new Set(images(renderView(context(rows,{view:"map",selectedPoint:f.gpsA.id}))));
  assert.ok(!gpsPhotos.has(f.photoA.data.files[0].id));assert.ok(!gpsPhotos.has(f.photoSlotA.data.files[0].id));assert.ok(gpsPhotos.has(f.environmentA.data.files[0].id));assert.ok(gpsPhotos.has(f.photoA2.data.files[0].id));
  const bodyPhotos=new Set(images(renderView(context(rows,{view:"map",selectedPoint:body.id}))));assert.deepEqual(bodyPhotos,new Set([f.photoA,f.photoSlotA].map(photo=>photo.data.files[0].id)));assert.ok(!bodyPhotos.has(f.environmentA.data.files[0].id));
});

test("shared instrument measurement stays one stored row while two samples reference the same evidence",()=>{
  const f=fixture(),before=structuredClone(f.rows),ctx=context(f.rows),page=renderInstrumentPage(ctx);
  assert.equal((page.match(/共享事件pH/g)||[]).length,1);assert.match(page,/实际项目读数<\/h3><strong>1<\/strong>/);
  for(const sample of [f.sampleA,f.sampleA2]){const evidence=section(detailView(sample,ctx),"仪器原始读数与共享口径");assert.equal((evidence.match(/共享事件pH/g)||[]).length,1);assert.match(evidence,/共享读数/);assert.match(evidence,/公共事件或位点引用/);}
  assert.deepEqual(f.rows,before);assert.equal(f.rows.filter(item=>item.kind==="instrumentReading").length,1);
});

test("ended events, pending slots and original photographs do not offer a generic edit of their own record",()=>{
  const f=fixture(),ended={...f.eventA,data:{...f.eventA.data,eventStatus:"已结束",endedAt:"2026-11-29T01:00:00Z"}},ctx=context([...f.rows,ended]);
  for(const item of [ended,f.slotA,f.photoA]){const own=buttons(detailView(item,ctx)).filter(button=>button.attrs["data-action"]==="edit"&&button.attrs["data-kind"]===item.kind&&button.attrs["data-id"]===item.id);assert.equal(own.length,0,item.kind);}
  const live=buttons(detailView(f.eventA,ctx)).find(button=>button.attrs["data-action"]==="edit"&&button.attrs["data-kind"]==="samplingEvent"&&button.attrs["data-id"]===f.eventA.id);assert.equal(live.text,"继续此采样事件");
});

test("map records include actual GPS and bodies, preserving the chosen point filter",()=>{
  const f=fixture(),otherPoint=row("point",50,{code:"方案P02",lat:28,lng:118,region:"其他区域"}),body=row("samplingBody",51,{pointId:f.point.id,code:"实体A",lat:27.8,lng:117.8}),otherGPS=row("gpsWaypoint",52,{pointId:otherPoint.id,waypointName:"其他位点实际航点",lat:28.2,lng:118.2}),ctx=context([...f.rows,otherPoint,body,otherGPS]);
  assert.ok(mapRecordRows(ctx).some(item=>item.id===f.gpsA.id));assert.ok(mapRecordRows(ctx).some(item=>item.id===body.id));
  f.point.data.region="目标区域";ctx.filters={mapLayer:"added",region:"目标区域"};const ids=new Set(mapRecordRows(ctx).map(item=>item.id));assert.ok(ids.has(f.point.id)&&ids.has(f.gpsA.id)&&ids.has(body.id));assert.ok(!ids.has(otherPoint.id)&&!ids.has(otherGPS.id));
});

test("the quick controller exposes an explicit live-event opening method used by the app integration",async()=>{
  const f=fixture();Object.assign(f.point,structuredClone(PLANNED_POINTS[0]));f.eventA.data.pointId=f.point.id;const state=context(f.rows,{quick:{pointChoice:f.point.id,eventId:f.eventA.id,entries:{}}}),oldDocument=globalThis.document;
  globalThis.document=quickControllerDocument();
  const controller=createQuickSamplingController({getState:()=>state,modal(){},saveRecord(){throw new Error("same-event opening must not save");},saveBatch(){throw new Error("same-event opening must not create samples");},onChange(){},toast(){},readCache:async()=>null,writeCache:async()=>{}});
  try {assert.equal(typeof controller.openEvent,"function");await controller.openEvent({eventId:f.eventA.id});assert.equal(state.quick.pointChoice,f.point.id);assert.equal(state.quick.eventId,f.eventA.id);}finally{controller.dispose();globalThis.document=oldDocument;}
});
