import test from "node:test";
import assert from "node:assert/strict";
import {parseFieldNumber,incrementFieldNumber,fillGroupNumbers,nextGroupNumber,groupNumberGaps,allDraftNumberEntries} from "../public/field/numbering.mjs";
import {makeQuickGroup,makeQuickSamples,quickGroupSlots,quickCoreComplete} from "../public/field/quick-sampling.mjs";
import {slotReport} from "../public/field/quick-index.mjs";
import {validateData} from "../public/field/model.mjs";
import {matchesAcknowledgedRecord} from "../public/field/sync-model.mjs";
import {FIELD_STATUSES,fieldStatus} from "../public/field/field-status.mjs";
import {renderWorkspaceStatus} from "../public/field/workspace-status.mjs";
import {samplingReminderSummary,filteredProgressEntries,progressScope,progressExportRows,renderSamplingProgress} from "../public/field/core-progress.mjs";
import {weatherRequestState,weatherPointState,weatherComparisonRows} from "../public/field/weather-review.mjs";
import {createWeatherController} from "../public/field/weather-ui.mjs";
import {wxIdentity,wxQuery,wxCombine,wxDecodeSource,wxStatistics,wxLinkFor,wxContextFingerprint,wxResolveContext} from "../public/field/weather-core.mjs";
import {wxExportTables,wxCSV,wxWorkbook} from "../public/field/weather-data.mjs";
import {PLANNED_POINTS} from "../public/field/planned-points.mjs";
import {WEATHER_TEST_QUERY as base,weatherResponse} from "./fixtures/weather.mjs";

const id=()=>crypto.randomUUID();
function fixture(code="RS"){
  const point=structuredClone(PLANNED_POINTS[0]),event={kind:"samplingEvent",id:id(),revision:1,data:{code:"EVENT-TEST",pointId:point.id,startedAt:"2024-03-01T00:00:00Z",eventStatus:"进行中",habitat:"常绿阔叶林",files:[]}};
  const made=makeQuickGroup({rows:[point,event],event,sampleTypeCode:code}),rows=[point,event,...made.records.map(r=>({...r,revision:1}))];
  return {point,event,rows,slots:quickGroupSlots(rows,made.selectedId)};
}
const samplesFor=(f,entries)=>makeQuickSamples({slots:f.slots,rows:f.rows,entries,confirmed:true,independent:true,time:"2024-03-01T01:00:00Z"});
const dailyFor=q=>wxCombine(q,["era5","era5_land"].map(model=>wxDecodeSource(weatherResponse(q,model),q,model))).daily;
const datasetFor=q=>{const daily=dailyFor(q);return {query:q,daily,summary:wxStatistics(daily,q.date),status:"完整",version:1,flags:[],sources:[],license:{status:"已核对"},fetchedAt:"2026-12-18T00:00:00Z"};};

test("field numbering preserves suffix width and prefix, normalizes Unicode, and never extends 1–3600",()=>{
  assert.equal(parseFieldNumber("１").label,"0001");
  assert.equal(incrementFieldNumber("G001-F-0001"),"G001-F-0002");
  assert.equal(incrementFieldNumber("L2-13-T-0099"),"L2-13-T-0100");
  assert.equal(incrementFieldNumber("G001-F-9"),"G001-F-10");
  for(const value of ["0000","3601","X-3601","<script>1","1.2","-0001","1-0001","X-1 2"])assert.equal(parseFieldNumber(value),null,value);
  assert.equal(incrementFieldNumber("3600"),null);
});
test("all ordinary/fungal/water positions receive distinct sequential labels without producing samples",()=>{
  for(const [code,count]of [["RS",3],["FUNGAL_SET",12],["WATER_SET",9]]){
    const f=fixture(code),r=fillGroupNumbers({slots:f.slots,startId:f.slots[0].id,value:"G001-F-0001"});
    assert.equal(f.slots.length,count);assert.equal(r.filled,count-1);
    assert.deepEqual(f.slots.map(s=>r.entries[s.id]),Array.from({length:count},(_,n)=>"G001-F-"+String(n+1).padStart(4,"0")));
    assert.equal(f.rows.filter(r=>r.kind==="sample").length,0);
  }
});
test("manual cells and saved slots survive explicit reflow, while auto cells alone may change",()=>{
  const f=fixture(),[a,b,c]=f.slots.map(s=>s.id),r=fillGroupNumbers({slots:f.slots,startId:a,value:"0001"});
  r.entries[b]="0050";
  const next=fillGroupNumbers({slots:f.slots,entries:r.entries,automatic:r.automatic,startId:a,value:"0010",rearrange:true});
  assert.deepEqual(next.entries,{[a]:"0010",[b]:"0050",[c]:"0012"});
  const saved=fillGroupNumbers({slots:f.slots,entries:r.entries,automatic:r.automatic,saved:new Set([c]),startId:a,value:"3599",rearrange:true});
  assert.equal(saved.entries[c],"0003");assert.equal(saved.entries[b],"0050");
  const bounded=fillGroupNumbers({slots:f.slots,startId:a,value:"3600"});
  assert.equal(bounded.overflow,true);assert.equal(Object.keys(bounded.entries).length,1);
});
test("continuation includes other visits without reusing an old point prefix; gaps are warnings only",()=>{
  const entries=allDraftNumberEntries({entries:{now:"0005"},visits:{old:{entries:{earlier:"G002-F-0010"}}}});
  assert.equal(nextGroupNumber([],entries),"0011");assert.equal(nextGroupNumber([],entries,"G001-F-0005"),"G001-F-0011");
  assert.deepEqual(groupNumberGaps(["0001","0003","X-0005"]),["0002","0004"]);
});
test("labels persist separately from canonical global codes and older client acknowledgements retain them",()=>{
  const f=fixture(),sample=samplesFor(f,{[f.slots[0].id]:"G001-F-0001"})[0];
  assert.equal(sample.data.code,"0001");assert.equal(sample.data.serial,1);assert.equal(sample.data.fieldLabel,"G001-F-0001");
  const clean=validateData("sample",sample.data);assert.equal(clean.fieldLabel,"G001-F-0001");
  const older={...clean};delete older.fieldLabel;
  const retained=validateData("sample",older,clean);assert.equal(retained.fieldLabel,clean.fieldLabel);
  assert.equal(matchesAcknowledgedRecord({kind:"sample",id:sample.id,base:1,data:older},{...sample,revision:2,data:retained}),true);
  assert.throws(()=>validateData("sample",{...clean,fieldLabel:"G002-F-0002"}),/尾号|编号/);
  assert.throws(()=>samplesFor({...f,rows:[...f.rows,sample]},{[f.slots[1].id]:"G002-F-0001"}),/重复/);
});
test("duplicate suffixes are caught within the page, across visits and against the full ledger",()=>{
  const f=fixture(),[a,b]=f.slots.map(s=>s.id),draft={eventId:f.event.id,entries:{[a]:"G001-F-0001",[b]:"OTHER-0001"}};
  assert.equal(slotReport(f.rows,draft).errors.size,2);
  draft.entries={[a]:"0005"};draft.visits={old:{entries:{other:"OLD-0005"}}};assert.match(slotReport(f.rows,draft).errors.get(a),/另一访问/);
  const saved=samplesFor(f,{[a]:"0009"})[0];assert.match(slotReport([...f.rows,saved],{eventId:f.event.id,entries:{[b]:"X-0009"}}).errors.get(b),/编号已存在/);
});
test("core field gate accepts observed habitat or a retained event photo, never weather alone",()=>{
  const f=fixture();assert.equal(quickCoreComplete(f.rows,f.event),true);
  const event={...f.event,data:{...f.event.data,habitat:""}};assert.equal(quickCoreComplete([],event,{weather:"晴"}),false);
  assert.equal(quickCoreComplete([{kind:"fieldPhoto",data:{eventId:event.id,files:[{type:"image/jpeg"}]}}],event),true);
  assert.equal(quickCoreComplete([{kind:"fieldPhoto",data:{eventId:id(),files:[{type:"image/jpeg"}]}}],event),false);
});
test("canonical states distinguish draft, missing, review, boundary and completion",()=>{
  assert.deepEqual([fieldStatus({hasDraft:true}),fieldStatus({actualSamples:1}),fieldStatus({actualSamples:3,registered:true}),fieldStatus({boundaryReview:true}),fieldStatus({actualSamples:3,registered:true,approved:true})],FIELD_STATUSES);
});
test("progress filters, pagination and crosspage scope use only the requested actual points",()=>{
  const rows=structuredClone(PLANNED_POINTS),ctx={rows,weatherCache:{},weatherCacheRevision:0,filters:{},progressUI:{pageSize:100,selected:[]},page:1};
  assert.equal(samplingReminderSummary(rows,{},0).total,163);
  let html=renderSamplingProgress(ctx);assert.equal((html.match(/data-progress-point=/g)||[]).length,63);assert.match(html,/第 2 \/ 2页/);
  ctx.progressUI.region=rows[0].data.region;assert.ok(filteredProgressEntries(ctx).every(e=>e.point.data.region===ctx.progressUI.region));
  ctx.progressUI.route=rows[0].data.transect;assert.ok(filteredProgressEntries(ctx).every(e=>e.point.data.transect===ctx.progressUI.route));
  ctx.progressUI.selected=[rows[162].id,rows[0].id];const scope=progressScope(ctx);assert.equal(scope.length,2);
  const exported=progressExportRows(scope);assert.equal(exported.length,2);assert.ok(exported.every(r=>r.经度_WGS84!==undefined&&r.纬度_WGS84!==undefined));
  ctx.progressUI.selected=[];ctx.filters.q="NO-SUCH-SITE";assert.equal(progressScope(ctx).length,0);
});
test("shared status strip keeps safe update visible outside collapsed operations and retains emergency export",()=>{
  const html=renderWorkspaceStatus({offline:{ready:true},update:{available:true},pending:17,conflicts:2,syncLabel:"有冲突"});
  assert.match(html,/待上传 <b>17/);assert.match(html,/冲突 <b>2/);assert.match(html,/all-data-export/);assert.match(html,/sync-panel/);
  assert.ok(html.indexOf('workspace-update-alert')>html.indexOf('</details>'));assert.match(html,/site-apply-update/);
  const preparing=renderWorkspaceStatus({offline:{phase:"storage"},update:{}});assert.doesNotMatch(preparing,/<details class="workspace-status" open/);
  const error=renderWorkspaceStatus({offline:{phase:"error"},update:{}});assert.match(error,/<details class="workspace-status" open/);
});
test("weather task state never calls temporary, missing or failed datasets complete",()=>{
  const request={kind:"weatherRequest",id:id(),data:{cacheKey:"key"}},cache={key:{dataset:{summary:{overall:1},status:"临时数据"}}};
  assert.equal(weatherRequestState(request,{weatherCache:cache}).phase,"临时数据");
  cache.key.dataset.status="完整";assert.equal(weatherRequestState(request,{weatherCache:cache}).phase,"已完成");
  cache.key.job={last_error:"API暂不可用"};assert.equal(weatherRequestState(request,{weatherCache:cache}).phase,"失败待重试");
  assert.equal(weatherRequestState(request,{queue:[{kind:"weatherRequest",id:request.id}],weatherCache:cache}).phase,"待上传");
});

function weatherFixture(t,points=PLANNED_POINTS.slice(0,2)){
  const state={rows:structuredClone(points),queue:[],weatherCache:{},weatherUI:{}},meta=new Map([["sessionInfo",{account:"isolated-workflow"}]]),downloads=[],listeners=new Map(),writes=[];
  const doc={addEventListener:(k,v)=>listeners.set(k,v),removeEventListener:k=>listeners.delete(k),querySelector:()=>null};
  const controller=createWeatherController({getState:()=>state,modal(){},saveRecord:async op=>{writes.push(op);const row={kind:op.kind,id:op.id,revision:op.base+1,data:op.data};state.rows=state.rows.filter(r=>r.id!==row.id).concat(row);return row;},readMeta:async key=>meta.get(key),writeMeta:async(k,v)=>meta.set(k,structuredClone(v)),syncNow:async()=>{},api:async()=>{throw Error("An offline fixture must not call the API");},onChange(){},toast(){},doc,navigator:{onLine:false},download:(name,blob)=>downloads.push({name,blob})});
  t.after(()=>controller.dispose());return {state,meta,controller,downloads,listeners,writes};
}
test("offline scoped batch shares queries but links all visits and repetitions regardless of row order",async t=>{
  const f=weatherFixture(t),point=f.state.rows[0],event={kind:"samplingEvent",id:id(),data:{pointId:point.id,startedAt:"2024-03-01T01:00:00Z"}},samples=[1,2,3].map(n=>({kind:"sample",id:id(),data:{code:String(n).padStart(4,"0"),pointId:point.id,eventId:event.id,date:"2024-03-01",sampleStatus:"已采集"}}));
  f.state.rows.push(...samples,event);await assert.rejects(f.controller.batchForPoints([]),/至少一个/);await assert.rejects(f.controller.compareForPoints([]),/至少一个/);
  await f.controller.batchForPoints([point.id]);
  assert.equal(f.state.rows.filter(r=>r.kind==="weatherRequest").length,1);assert.equal(f.state.weatherBatch.totalPoints,1);
  for(const s of samples)assert.ok(wxLinkFor(f.state.rows,"sample",s.id));
  const before=f.writes.length;await f.controller.batchForPoints([point.id]);assert.equal(f.writes.length,before);
  await f.controller.selectPoint(point.id);assert.equal(f.state.weatherUI.date,"2024-03-01");
  assert.equal(f.meta.get("weatherBatch").requestIds.length,1);assert.equal(f.state.rows.filter(r=>r.kind==="sample").length,3);
});
test("same location/date shares data, but differing actual dates remain distinct and absent dates stay missing",async t=>{
  const f=weatherFixture(t),[a,b]=f.state.rows;
  f.state.rows.push(...["2024-03-01","2024-03-02"].map(date=>({kind:"samplingEvent",id:id(),data:{pointId:a.id,startedAt:date+"T00:00:00Z"}})));
  await f.controller.batchForPoints([a.id,b.id]);assert.equal(f.state.weatherBatch.requestIds.length,2);assert.equal(f.state.weatherBatch.skipped.length,1);
  assert.match(f.state.weatherBatch.skipped[0].reason,/没有实际采样日期/);
});
test("saved rain thresholds export independently with field labels, WGS84, dates, depth and correct statistics",async()=>{
  const f=fixture(),samples=samplesFor(f,{[f.slots[0].id]:"G001-F-0001",[f.slots[1].id]:"G001-F-0002"}),q=wxQuery({...base,pointId:f.point.id,lat:f.point.data.lat,lng:f.point.data.lng}),identity=await wxIdentity(q),request={kind:"weatherRequest",id:identity.id,data:{...q,cacheKey:identity.key}},links=samples.map((sample,n)=>({kind:"weatherLink",id:id(),data:{targetKind:"sample",targetId:sample.id,requestId:request.id,pointId:q.pointId,date:q.date,dateMode:"actual",rainThreshold:n?.5:.1,contextFingerprint:wxContextFingerprint(wxResolveContext([...f.rows,...samples],"sample",sample.id))}}));
  const records=[...f.rows,...samples,request,...links],cache={[identity.key]:{dataset:datasetFor(q)}};for(const row of cache[identity.key].dataset.daily)row.rain=.2;const tables=wxExportTables([request],cache,records,.1,{thresholdMode:"saved"});
  assert.deepEqual(tables.统计.map(r=>r["rain_days_30_天"]),[30,0]);assert.equal(tables.统计.length,2);assert.deepEqual(tables.统计.map(r=>r.降雨阈值_mm),[.1,.5]);
  assert.deepEqual(tables.统计.map(r=>r.样品编号),["G001-F-0001","G001-F-0002"]);
  assert.equal(tables.逐日.length,180);assert.equal(tables.样品联合分析.length,2);assert.ok(tables.统计.every(r=>r.统计结束==="2024-02-29"&&r.土层==="0_to_7cm"&&r.经度_WGS84===q.lng));
  assert.match(wxCSV(tables),/G001-F-0001/);const book=await wxWorkbook({统计:tables.统计,样品联合分析:tables.样品联合分析},{requests:[request]});assert.ok(book.size>1000);
});
test("station batch quality checks retain RMSE, bias and unpaired depth; missing is never zero",async()=>{
  const point=structuredClone(PLANNED_POINTS[0]),q=wxQuery({...base,pointId:point.id}),identity=await wxIdentity(q),request={kind:"weatherRequest",id:identity.id,data:{...q,cacheKey:identity.key}},dataset=datasetFor(q),station={kind:"weatherStation",id:id(),data:{pointId:point.id,stationName:"合成站",lat:q.lat,lng:q.lng,soilLayer:"7_to_28cm",rows:[{date:"2024-02-29",rain:3,temp:null,soilTemp:11}]}};
  const ctx={rows:[point,request,station],weatherCache:{[identity.key]:{dataset}}},rows=weatherComparisonRows(ctx,{pointIds:[point.id]});
  assert.equal(rows.find(r=>r.variable==="rain").bias,-2);assert.equal(rows.find(r=>r.variable==="rain").rmse,2);
  assert.equal(rows.find(r=>r.variable==="temp").rmse,null);assert.equal(rows.find(r=>r.variable==="soilTemp").pairedDays,0);
  assert.equal(weatherComparisonRows(ctx,{pointIds:[]}).length,0);
});
