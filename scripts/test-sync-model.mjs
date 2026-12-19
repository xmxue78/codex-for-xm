import test from "node:test";
import assert from "node:assert/strict";
import { matchesRemoteRecord,matchesAcknowledgedRecord } from "../public/field/sync-model.mjs";
const op={kind:"point",id:crypto.randomUUID(),data:{code:"1",lat:27.5,lng:117.5,files:[],notes:"计划位点"}};
const remote={kind:op.kind,id:op.id,revision:1,data:{notes:"计划位点",files:[],lng:117.5,lat:27.5,code:"1"}};
test("an already saved identical point may reuse its cloud record despite property order",()=>assert.equal(matchesRemoteRecord(op,remote),true));
test("coordinate, notes, attachment and extra-field differences remain protected conflicts",()=>{
  for (const data of [{...remote.data,lat:27.6},{...remote.data,notes:"现场已更正"},{...remote.data,files:[{id:"new-evidence"}]},{...remote.data,people:"现场人员"}]) assert.equal(matchesRemoteRecord(op,{...remote,data}),false);
  assert.equal(matchesRemoteRecord(op,{...remote,id:crypto.randomUUID()}),false);
  assert.equal(matchesRemoteRecord(op,{...remote,kind:"sample"}),false);
  assert.equal(matchesRemoteRecord(op,null),false);
});
test("receipt matching permits only server-assigned group identifiers and derived group codes",()=>{
  const group={kind:"samplingGroup",id:crypto.randomUUID(),base:0,data:{code:"TEMP-abc",pointId:op.id,sampleTypeCode:"RS",files:[]}},saved={kind:group.kind,id:group.id,revision:1,data:{...group.data,code:"1-RS001"}};assert.equal(matchesAcknowledgedRecord(group,saved),true);assert.equal(matchesAcknowledgedRecord(group,{...saved,data:{...saved.data,sampleTypeCode:"BS"}}),false);
  const sample={kind:"sample",id:crypto.randomUUID(),base:0,data:{code:"0001",numberingMode:"manual-3600",samplingGroupId:group.id,files:[]}},remote={kind:sample.kind,id:sample.id,revision:1,data:{...sample.data,groupCode:"1-RS001"}};assert.equal(matchesAcknowledgedRecord(sample,remote),true);assert.equal(matchesAcknowledgedRecord(sample,{...remote,data:{...remote.data,code:"0002"}}),false);assert.equal(matchesAcknowledgedRecord(sample,{...remote,revision:0}),false);assert.equal(matchesAcknowledgedRecord(sample,null),false);assert.equal(matchesAcknowledgedRecord(sample,{...remote,data:{...remote.data,lat:27.7}}),false);
});
