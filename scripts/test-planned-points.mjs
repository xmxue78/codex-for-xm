import test from "node:test";
import assert from "node:assert/strict";
import { PLANNED_POINTS, PLAN_INFO } from "../public/field/planned-points.mjs";
import { preparePlannedPoints } from "../public/field/plan.mjs";
import { validateData, UUID } from "../public/field/model.mjs";

test("updated workbook keeps 163 unique WGS84 locations, 52 fungal roles, 13 shared points and 163 boundary reviews",()=>{
  assert.equal(PLANNED_POINTS.length,163);
  assert.equal(new Set(PLANNED_POINTS.map(row=>row.data.code)).size,163);
  assert.equal(new Set(PLANNED_POINTS.map(row=>row.id)).size,163);
  assert.equal(new Set(PLANNED_POINTS.map(row=>[row.data.lat,row.data.lng].join(","))).size,163);
  assert.equal(PLANNED_POINTS.filter(row=>row.data.pointClass==="核心区域监测样地").length,52);
  assert.equal(PLANNED_POINTS.filter(row=>row.data.pointClass==="网格调查点").length,111);
  assert.equal(PLANNED_POINTS.filter(row=>row.data.fungalCode).length,52);
  assert.equal(PLANNED_POINTS.filter(row=>row.data.sourceRole==="网格与真菌共用").length,13);
  assert.equal(PLANNED_POINTS.filter(row=>row.data.boundaryStatus==="待核实").length,163);
  assert.equal(PLAN_INFO.gridRoles,124);
  assert.equal(PLAN_INFO.priorityReview,44);
  for (const row of PLANNED_POINTS) {assert.ok(UUID.test(row.id));validateData("point",row.data);assert.equal(row.data.seasonPlan,"仅干季");assert.ok(!row.data.sampleTypes);}
  assert.equal(PLAN_INFO.coordinateSystem,"WGS84");
});
test("planned points are idempotent and preserve conflicting existing records",()=>{
  const fresh=preparePlannedPoints([]);
  assert.equal(fresh.records.length,163);assert.equal(fresh.warnings.length,0);
  assert.equal(preparePlannedPoints(PLANNED_POINTS).records.length,0);
  const first=PLANNED_POINTS[0];
  const conflict={...first,data:{...first.data,lat:first.data.lat+.01}};
  const rows=[conflict],before=structuredClone(rows);
  const result=preparePlannedPoints(rows);
  assert.equal(result.records.length,162);assert.equal(result.warnings.length,1);assert.deepEqual(rows,before);
  assert.equal(result.records.filter(row=>row.kind==="sample").length,0);
  assert.equal(preparePlannedPoints([{...conflict,data:{...conflict.data,coordSource:"设备定位"}}]).warnings.length,0);
});
