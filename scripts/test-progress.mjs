import test from "node:test";
import assert from "node:assert/strict";
import { makeSamplingSet } from "../public/field/sampling.mjs";
import { pointProgressStatus, samplingReminderSummary, renderSamplingProgress, renderSamplingReminder } from "../public/field/progress.mjs";

const types=Array.from({length:7},(_,i)=>"QA类型"+(i+1));
const point=(data={})=>({id:crypto.randomUUID(),kind:"point",data:{code:"P1",plannedId:"PLAN-1",sampleTypes:types,seasonPlan:"仅干季",boundaryStatus:"近似园界内",lat:27.7,lng:117.7,...data}});
function samples(p,season="干季",status="已采集") {
  return makeSamplingSet({point:p,types,season,rows:[p]}).map(row=>({...row,data:{...row.data,sampleStatus:status}}));
}
const context=(rows,extra={})=>({rows,filters:{},page:0,...extra});

test("only 21 actual dry-season slots complete a dry-only point; plans never count as actual collection",()=>{
  const p=point(),plans=samples(p,"干季","计划采样");
  const before=pointProgressStatus(p,[p,...plans]);
  assert.equal(before.status,"未开始");assert.equal(before.registered,21);assert.equal(before.collected,0);assert.equal(before.missingDry,21);
  const complete=pointProgressStatus(p,[p,...samples(p)]);
  assert.equal(complete.status,"已完成");assert.equal(complete.missingDry,0);assert.equal(complete.missingWet,0);
});

test("wet-season points need separate complete dry and wet slots",()=>{
  const p=point({seasonPlan:"干湿两季"}),dry=samples(p),wet=samples(p,"湿季");
  const one=pointProgressStatus(p,[p,...dry]);
  assert.equal(one.status,"进行中");assert.equal(one.total,42);assert.equal(one.missingDry,0);assert.equal(one.missingWet,21);
  assert.equal(pointProgressStatus(p,[p,...dry,...wet]).status,"已完成");
  assert.equal(pointProgressStatus(p,[p,...wet]).status,"进行中");
});

test("unknown seasons, unplanned wet collections and missing type plans remain information pending",()=>{
  const p=point(),dry=samples(p),unknown={...dry[0],id:crypto.randomUUID(),data:{...dry[0].data,season:"待核实"}};
  assert.equal(pointProgressStatus(p,[p,...dry,unknown]).status,"信息待补");
  assert.equal(pointProgressStatus(p,[p,...dry,...samples(p,"湿季")]).status,"信息待补");
  const missing=point({sampleTypes:undefined});
  const legacy={...dry[0],data:{...dry[0].data,pointId:missing.id}};
  assert.equal(pointProgressStatus(missing,[missing,legacy]).status,"信息待补");
  assert.equal(pointProgressStatus(missing,[missing]).status,"未开始");
  assert.equal(pointProgressStatus(missing,[missing]).missingDry,21);
});

test("duplicate slots and unverified collection states prevent a completed point",()=>{
  const p=point(),dry=samples(p),duplicate={...dry[0],id:crypto.randomUUID()};
  const progress=pointProgressStatus(p,[p,...dry,duplicate]);
  assert.equal(progress.status,"信息待补");assert.equal(progress.duplicates,1);assert.equal(progress.collected,20);
  const unknown=samples(p,"干季","待核实");
  assert.equal(pointProgressStatus(p,[p,...unknown]).status,"信息待补");
});

test("163 planned source points and 11 boundary reviews exclude ad hoc points",()=>{
  const planned=Array.from({length:163},(_,i)=>point({code:"P"+(i+1),plannedId:"PLAN-"+(i+1),boundaryStatus:i<11?"近似园界外，待核定":"近似园界内",seasonPlan:i<9?"干湿两季":"仅干季"}));
  const extra=point({code:"ADHOC",plannedId:undefined});
  const summary=samplingReminderSummary([...planned,extra,...samples(extra)]);
  assert.equal(summary.total,163);assert.equal(summary.target,163);assert.equal(summary.boundaryReview,11);
  assert.equal(summary.complete,0);assert.equal(summary.notStarted,163);assert.equal(summary.needsReview,0);
  assert.equal(summary.missingDry,3423);assert.equal(summary.missingWet,189);assert.equal(summary.usesPlannedPoints,true);
  assert.ok(!summary.entries.some(entry=>entry.point.id===extra.id));
});

test("no loaded plan falls back explicitly, while duplicate planned IDs cannot inflate totals or completion",()=>{
  const p=point({plannedId:undefined}),fallback=samplingReminderSummary([p]);
  assert.equal(fallback.total,1);assert.equal(fallback.usesPlannedPoints,false);assert.match(fallback.scope,/尚未载入方案/);
  const a=point(),b=point({code:"P2",plannedId:" ｐｌａｎ－１ "});
  const duplicate=samplingReminderSummary([a,b,...samples(a),...samples(b)]);
  assert.equal(duplicate.total,1);assert.equal(duplicate.complete,0);assert.equal(duplicate.needsReview,1);assert.equal(duplicate.duplicatePlannedIds,1);
});

test("progress search covers grid, fungal code and source role, and filters sample and boundary states",()=>{
  const a=point({code:"P1",grid:"GRID-A",fungalCode:"FUNGI-9",sourceRole:"网格与真菌共用"}),b=point({code:"P2",plannedId:"PLAN-2",sourceRole:"真菌独立点",boundaryStatus:"近似园界外，待核定"});
  const rows=[a,b,...samples(a)];
  for (const q of ["GRID-A","FUNGI-9","网格与真菌共用"]) {
    const html=renderSamplingProgress(context(rows,{filters:{q}}));
    assert.match(html,/共 1 处/);assert.ok(html.includes('data-id="'+a.id+'"'));assert.ok(!html.includes('data-id="'+b.id+'"'));
  }
  assert.match(renderSamplingProgress(context(rows,{progressStatus:"已完成"})),/共 1 处/);
  const boundary=renderSamplingProgress(context(rows,{progressStatus:"边界待核"}));
  assert.ok(boundary.includes('data-id="'+b.id+'"'));assert.ok(!boundary.includes('data-id="'+a.id+'"'));
});

test("pages stay bounded and reminder prioritizes boundaries and active work, without external notifications",()=>{
  const points=Array.from({length:30},(_,i)=>point({code:"P"+(i+1),plannedId:"PLAN-"+(i+1),boundaryStatus:i===29?"近似园界外，待核定":"近似园界内"}));
  const rows=[...points,...samples(points[28]).slice(0,1)];
  const full=renderSamplingProgress(context(rows));
  assert.equal((full.match(/data-action="sampling-plan"/g)||[]).length,25);assert.match(full,/第 1 \/ 2 页/);
  const reminder=renderSamplingReminder(context(rows));
  assert.equal((reminder.match(/data-action="sampling-plan"/g)||[]).length,8);
  assert.ok(reminder.indexOf('data-id="'+points[29].id+'"')<reminder.indexOf('data-id="'+points[28].id+'"'));
  assert.match(reminder,/提醒仅在本站展示/);assert.match(reminder,/href="#progress"/);
});

test("point labels and region text are escaped and missing coordinates never get a map action",()=>{
  const p=point({code:'<img src=x onerror=alert(1)>',region:'<script>bad</script>',lat:undefined,lng:undefined});
  const html=renderSamplingProgress(context([p]));
  assert.match(html,/&lt;img/);assert.match(html,/&lt;script&gt;/);assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('data-action="map-point"'));assert.match(html,/坐标待补/);
});
