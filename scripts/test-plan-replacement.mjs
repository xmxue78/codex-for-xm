import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PLANNED_POINTS,PLAN_INFO,PREVIOUS_PLAN} from "../public/field/planned-points.mjs";
import {PLAN_IDENTITIES} from "../public/field/plan-identities.mjs";
import {currentPlanPoints,displayPlanRecord,findPlanPoint,isPreviousPlan,preparePlannedPoints,toStoredPlanData} from "../public/field/plan.mjs";
import {quickPointChoices,resolveQuickPoint,renderQuickPointPicker} from "../public/field/quick-points.mjs";
import {offlineLocalData} from "../public/field/offline.mjs";
import {mapRecordRows,renderView,NAV_LINKS} from "../public/field/views.mjs";
import {samplingReminderSummary} from "../public/field/core-progress.mjs";
import {monitoringMatrix} from "../public/field/monitoring.mjs";
import {wxResolveContext} from "../public/field/weather-core.mjs";
import {wxRenderForm} from "../public/field/weather-view.mjs";
import {wxExportTables} from "../public/field/weather-data.mjs";
const previous=JSON.parse(await readFile(new URL("../data/plans/previous-163.json",import.meta.url))).points;
const stored=PLANNED_POINTS.map(row=>({...row,data:toStoredPlanData(row.kind,row.id,row.data)}));

test("new plan identities never reuse an old physical point or infer equivalence from its name",()=>{
  assert.deepEqual(PREVIOUS_PLAN,Object.fromEntries(previous.map(row=>[row.id,row.data.plannedId])));
  assert.equal(new Set([...previous,...stored].map(row=>row.id)).size,326);
  assert.equal(new Set([...previous,...stored].map(row=>row.data.code)).size,326);
  const identities=new Map(PLAN_IDENTITIES.map(row=>[row.id,row]));
  for(const row of [...previous,...stored])assert.deepEqual(identities.get(row.id).data,{code:row.data.code,plannedId:row.data.plannedId,fungalCode:row.data.fungalCode});
  assert.equal(offlineLocalData(previous).points,0);
  assert.equal(preparePlannedPoints(previous).records.length,163);
  assert.equal(offlineLocalData([...previous,...stored]).dataReady,true);
  assert.equal(preparePlannedPoints([...previous,...stored]).records.length,0);
  const manual={...previous[0],id:crypto.randomUUID()};assert.equal(isPreviousPlan(manual),false);
  assert.equal(isPreviousPlan({...previous[0],data:{...previous[0].data,plannedId:"manually-created"}}),false);
});

test("all active views use the new 163 coordinates, 52 fungal aliases and 13 shared roles with a full legacy ledger",()=>{
  const rows=[...previous,...stored],before=structuredClone(rows),active=currentPlanPoints(rows);
  assert.equal(active.length,163);assert.equal(quickPointChoices(rows).length,163);
  assert.equal(mapRecordRows({rows,filters:{}}).filter(row=>row.kind==="point").length,163);
  assert.equal(samplingReminderSummary(rows).total,163);
  assert.equal(monitoringMatrix(rows).summary.sites,52);assert.deepEqual(monitoringMatrix(rows).warnings,[]);
  for(const point of PLANNED_POINTS){
    assert.equal(resolveQuickPoint(rows,point.data.code).id,point.id);
    if(point.data.fungalCode)assert.equal(resolveQuickPoint(rows,point.data.fungalCode).id,point.id);
    const weather=wxResolveContext(rows,"point",point.id);
    assert.deepEqual([weather.lat,weather.lng],[point.data.lat,point.data.lng]);
    assert.equal(weather.date,"","a bundled plan without a sampling date must never inherit today's date");
    assert.equal(findPlanPoint(rows,point.id).data.code,point.data.code);
  }
  assert.equal(resolveQuickPoint(rows,"L2-13").data.code,"G001");
  assert.notEqual(resolveQuickPoint(rows,"L3-03").id,resolveQuickPoint(rows,"G003").id);
  assert.deepEqual([resolveQuickPoint(rows,"L3-03").data.lng,resolveQuickPoint(rows,"L3-03").data.lat],[117.469166667,27.544166667]);
  assert.deepEqual(rows,before);assert.equal(PLAN_INFO.coordinateSystem,"WGS84");
});

test("historical coordinates stay exportable by UUID but are never inserted in live map or pickers",()=>{
  const old=previous.find(row=>row.data.code==="L5-09"),next=PLANNED_POINTS.find(row=>row.data.code==="L5-09"),sample={kind:"sample",id:crypto.randomUUID(),data:{code:"0081",pointId:old.id,date:"2024-03-01",sampleStatus:"已采集"}},rows=[...previous,...stored,sample];
  assert.notEqual(old.id,next.id);
  const context=wxResolveContext(rows,"sample",sample.id);assert.equal(context.pointId,old.id);
  assert.deepEqual([context.lng,context.lat],[old.data.lng,old.data.lat]);
  const form=wxRenderForm({rows,weatherUI:{...context,contextKind:"sample",contextId:sample.id}});
  assert.ok(!form.includes(old.id)&&!form.includes(sample.id)&&!form.includes(String(old.data.lat)));
  assert.ok(form.includes(next.id)&&!form.includes('value="'+next.id+'" selected'));
  const picker=renderQuickPointPicker({rows,quick:{pointChoice:old.id}});
  assert.ok(picker.includes('id="q-number"'));assert.ok(!picker.includes("<select"));assert.ok(!picker.includes(old.id));assert.doesNotMatch(picker,/旧方案|继续原页面/);
  const markers=mapRecordRows({rows,filters:{},selectedPoint:old.id});assert.equal(markers.length,163);
  assert.ok(!markers.some(p=>p.id===old.id));assert.equal(markers.find(p=>p.id===next.id).data.lat,next.data.lat);
  assert.equal(displayPlanRecord(sample),sample);
  const request={kind:"weatherRequest",id:crypto.randomUUID(),data:{pointId:old.id,date:"2024-03-01",lat:old.data.lat,lng:old.data.lng,elevation:null,soilLayer:"0_to_7cm",cacheKey:"a".repeat(64)}},tables=wxExportTables([request],{},[...rows,request]);
  assert.equal(tables.统计[0].采样点ID,old.id);assert.equal(tables.统计[0].位点方案标识,old.data.plannedId);assert.equal(tables.统计[0].位点方案类别,"历史采样记录");
  assert.equal(tables.样品联合分析[0].样品ID,sample.id);assert.equal(tables.样品联合分析[0].经度_WGS84,old.data.lng);
  assert.equal(wxResolveContext([...rows,{...sample,id:"sample-without-date",data:{...sample.data,date:undefined}}],"sample","sample-without-date").date,"");
});

function siteContext(rows,view,extra={}) {
  return {rows,view,filters:{},queue:[],events:[],labels:[],onlineLayer:false,find:(kind,id)=>rows.find(r=>r.kind===kind&&r.id===id),...extra};
}

test("map and route list use all 163 original WGS84 coordinates, even on a cold, stale or partially synced device",()=>{
  const geo=p=>[p.id,p.data.code,p.data.fungalCode,p.data.lat,p.data.lng];
  for(const rows of [[],previous,[...stored.slice(70),...previous], [...stored,...previous].reverse()]){
    const ctx=siteContext(rows,"map",{selectedPoint:previous[0].id});
    assert.deepEqual(mapRecordRows(ctx).map(geo),PLANNED_POINTS.map(geo));
    const html=renderView(ctx);
    assert.deepEqual([...html.matchAll(/data-action="map-focus" data-id="([^"]+)"/g)].map(m=>m[1]),PLANNED_POINTS.map(p=>p.id));
    assert.match(html,/163 个计划定位点/);assert.ok(html.includes("G001 / L2-13"));
    assert.ok(!html.includes(previous[0].id));
  }
  const edited=structuredClone(stored[0]);edited.data.lat=27.1;edited.data.lng=117.1;
  const ctx=siteContext([edited],"map",{selectedPoint:edited.id});
  assert.deepEqual(geo(mapRecordRows(ctx)[0]),geo(PLANNED_POINTS[0]));
  assert.match(renderView(ctx),/27\.536053291° N，117\.510149658° E/);
  assert.equal(edited.data.lat,27.1);
});

test("route filters cover 124 grid and 52 transect roles with 13 shared locations, keeping field tracks separate",()=>{
  const rows=[...previous,...stored],ctx=siteContext(rows,"map");
  const points=filters=>mapRecordRows({...ctx,filters}).filter(p=>p.kind==="point");
  const grid=points({mapLayer:"grid"});assert.equal(grid.length,124);
  const traversed=[];
  for(const [index,count] of [20,15,5,2,10].entries()){
    const line="L"+(index+1),sites=points({mapLayer:line});
    assert.deepEqual(sites.map(p=>p.data.fungalCode),Array.from({length:count},(_,i)=>line+"-"+String(i+1).padStart(2,"0")));
    traversed.push(...sites);
  }
  assert.equal(traversed.filter(p=>grid.some(g=>g.id===p.id)).length,13);
  assert.equal(new Set([...grid,...traversed].map(p=>p.id)).size,163);
  for(const point of PLANNED_POINTS){
    assert.deepEqual(points({q:point.data.code}).map(p=>p.id),[point.id]);
    if(point.data.fungalCode)assert.deepEqual(points({q:point.data.fungalCode}).map(p=>p.id),[point.id]);
    const html=renderView({...ctx,selectedPoint:point.id,filters:{q:point.data.code}});
    assert.ok(html.includes("离路直距")&&html.includes("首联 ")&&html.includes("接驳 "));
    assert.ok(html.includes('data-action="sampling-plan" data-id="'+point.id+'"'));
    assert.ok(!html.includes('data-action="track-export"'));
  }
});

test("all four screens exclude retired selections, records, overlays, filter suggestions and cached weather",()=>{
  const old=previous[0],point={...old,data:{...old.data,region:"禁止回显的区域",vegetation:"禁止回显的植被"}};
  const attached=(kind,extra)=>({kind,id:crypto.randomUUID(),data:{pointId:old.id,code:"不应显示",...extra}});
  const event=attached("samplingEvent",{eventStatus:"进行中",startedAt:"2025-03-01T04:00:00Z"}),gps=attached("gpsWaypoint",{lat:27.55,lng:117.41,waypointName:"不应显示的航点"});
  const request=attached("weatherRequest",{date:"2025-03-01",cacheKey:"prior-weather"}),rows=[point,...previous.slice(1),...stored,event,gps,request];
  const extra={quick:{eventId:event.id,pointChoice:old.id,common:{people:"不应显示的人员"}},selectedPoint:gps.id,
    weatherUI:{pointId:old.id,contextId:event.id,contextKind:"samplingEvent",lat:old.data.lat,lng:old.data.lng,date:"2025-03-01",key:request.data.cacheKey},
    weatherBatch:{requestIds:[request.id],skipped:[{code:"不应显示的编号"}]}};
  for(const [view] of NAV_LINKS){
    const html=renderView(siteContext(rows,view,extra));
    assert.doesNotMatch(html,/旧方案|原方案|旧位点|原163|继续原页面|禁止回显|不应显示|WYS-f2a99c87-|2025-03-01/);
    for(const id of [...previous.map(p=>p.id),gps.id,event.id,request.id])assert.ok(!html.includes(id),view+" leaked a retired parent or child");
  }
  assert.equal(mapRecordRows(siteContext(rows,"map",extra)).length,163);
  assert.equal(mapRecordRows(siteContext(rows,"map",{filters:{q:"禁止回显"}})).length,0);
});

test("GPS, instrument, sample editor and station selectors cannot reinsert retired points from the full ledger",async t=>{
  const {createGPSWaypointController}=await import("../public/field/gps-waypoints.mjs");
  const {createInstrumentController}=await import("../public/field/instrument-import.mjs");
  const {createWeatherController}=await import("../public/field/weather-ui.mjs");
  const {newEditor}=await import("../public/field/editor.mjs");
  const prior=globalThis.document,dialogs=[];
  globalThis.document={querySelector:()=>null,addEventListener(){},removeEventListener(){}};
  const rows=[...previous,...PLANNED_POINTS],state={rows,queue:[]},config={modal:(_,html)=>dialogs.push(html),getRows:()=>rows,getState:()=>state,
    readMeta:async key=>key==="weatherUI"?{pointId:previous[0].id,lat:previous[0].data.lat,lng:previous[0].data.lng}:null,onChange(){},toast:msg=>assert.fail(msg)};
  const wx=createWeatherController(config),gps=createGPSWaypointController(config),inst=createInstrumentController(config);
  t.after(()=>{try{wx.dispose();gps.dispose?.();inst.dispose();}finally{globalThis.document=prior;}});
  await gps.handle("gps-manual");await inst.handle("instrument-manual");await wx.handle("wx-station-open");
  assert.ok(!state.weatherUI.pointId&&!state.weatherUI.lat);
  dialogs.push(newEditor(rows,"sample",null,{fieldOnly:true}).markup());
  assert.equal(dialogs.length,4);
  for(const html of dialogs){
    assert.doesNotMatch(html,/旧方案|原方案|继续原页面/);
    assert.equal(previous.filter(p=>html.includes(p.id)).length,0);
    assert.equal(PLANNED_POINTS.filter(p=>html.includes(p.id)).length,163);
  }
});

test("weather point changes render all 163 unsaved locations and empty/new selections without a cached query",async t=>{
  const {createWeatherController}=await import("../public/field/weather-ui.mjs");
  const {currentWeatherSelection,wxRenderResult}=await import("../public/field/weather-view.mjs");
  const rows=[...previous,...stored.map(displayPlanRecord)], state=siteContext(rows,"weather");
  const meta=new Map(), handlers=new Map();
  const doc={querySelector:()=>null,addEventListener:(key,fn)=>handlers.set(key,fn),removeEventListener(){}};
  let rendered="",selected="";
  const controller=createWeatherController({doc,getState:()=>state,navigator:{onLine:false},
    readMeta:async key=>meta.get(key),writeMeta:async (key,value)=>meta.set(key,value),
    onChange:()=>{rendered=renderView(state);selected=wxRenderResult(state);},
    saveRecord:()=>assert.fail("changing a point alone cannot save a sampling or weather record")});
  t.after(()=>controller.dispose());
  await controller.load();
  async function select(value){
    const target={name:"pointId",dataset:{wx:"pointId"},value,closest:()=>({querySelectorAll:()=>[target]})};
    await handlers.get("change")({target});
    const saved=meta.get("weatherUI");
    assert.deepEqual(currentWeatherSelection(rows,saved),saved);
    assert.match(selected,/选择位点及实际日期/);
    return saved;
  }
  for(const point of PLANNED_POINTS) {
    const selection=await select(point.id);
    assert.equal(selection.pointId,point.id);
    assert.equal(selection.key,"");
    assert.deepEqual([selection.lat,selection.lng,selection.date],[point.data.lat,point.data.lng,""]);
    assert.ok(rendered.includes('value="'+point.data.lat+'"')&&rendered.includes('value="'+point.data.lng+'"'));
    assert.ok(!rendered.includes("。。"));
    assert.equal(selection.elevation,null);
    assert.match(rendered,/计划点 DEM 估算高程 [0-9.]+ m（仅供参考）/);
    if (point.data.code==="G001") assert.ok(rendered.includes("估算高程 475 m"));
    assert.ok(!wxRenderForm({...state,weatherUI:{...selection,lat:0}}).includes("估算高程"));
  }
  assert.equal((await select("__new__")).lat,"");
  assert.match(rendered,/新增采样点编号/);
  assert.equal((await select("")).pointId,undefined);
  assert.deepEqual(currentWeatherSelection(rows,{contextId:"",key:""}),{contextId:"",key:""});
  assert.equal(currentWeatherSelection(rows,{pointId:previous[0].id,contextId:"",key:""}).pointId,undefined);
  assert.doesNotThrow(()=>currentWeatherSelection(rows,null));
});

test("an upgraded weather form uses current wording for a cached plan source without editing archived metadata",()=>{
  const point=PLANNED_POINTS[0],rows=[...previous,...PLANNED_POINTS];
  const weatherUI={...wxResolveContext(rows,"point",point.id),contextKind:"point",contextId:point.id,
    key:"",coordinateSource:"原方案WGS84（请现场核对）",date:"2024-03-01"};
  const original=structuredClone(weatherUI);
  const html=renderView(siteContext(rows,"weather",{weatherUI}));
  assert.ok(!html.includes("原方案"));
  assert.ok(html.includes("位点 WGS84（请现场核对）"));
  assert.ok(html.includes("27.536053291")&&html.includes("117.510149658")&&html.includes("2024-03-01"));
  assert.deepEqual(weatherUI,original);
  const gps=wxRenderForm({rows,weatherUI:{...weatherUI,coordinateSource:"已确认GPS",lng:117.59}});
  assert.ok(gps.includes("已确认GPS")&&!gps.includes("估算高程"));
});
