import test from "node:test";
import assert from "node:assert/strict";
import worker from "../dist/server/index.js";
import { previewBindings } from "./preview.mjs";
import { makeQuickGroup,quickGroupSlots } from "../public/field/quick-sampling.mjs";
const id=()=>crypto.randomUUID(),origin="https://field.example",owner="manual-field-plan-qa";
async function api(env,path,data){const response=await worker.fetch(new Request(origin+"/api/field/"+path,{method:"POST",headers:{origin,"content-type":"application/json","oai-authenticated-user-id":owner,"x-survey-account":owner,"oai-authenticated-user-full-name":encodeURIComponent("隔离测试人员"),"oai-authenticated-user-full-name-encoding":"percent-encoded-utf-8"},body:JSON.stringify(data)}),env);return {status:response.status,body:await response.json()};}
const op=(kind,data,extra={})=>({kind,id:id(),base:0,operation:id(),action:"创建",data,...extra});
async function save(env,operation){const result=await api(env,"record",operation);assert.equal(result.status,200,JSON.stringify(result.body));return result.body.record;}
async function fixture(code="RS",formal=false){const env=previewBindings();if(formal){const result=await api(env,"labels/formal-range",{operation:id(),target:3800,team:"原标签批次",confirm:true,reason:"隔离回归测试原政策"});assert.equal(result.status,200,JSON.stringify(result.body));}const point=await save(env,op("point",{code:"MANUAL-TEST"})),event=await save(env,op("samplingEvent",{code:"EVENT-"+id(),pointId:point.id,startedAt:"2026-12-03T00:00:00Z",eventStatus:"进行中",files:[]})),group=makeQuickGroup({rows:[point,event],event,sampleTypeCode:code}),rows=[point,event];for(const row of group.records)rows.push(await save(env,op(row.kind,row.data,{id:row.id})));return {env,point,event,rows,slots:quickGroupSlots(rows,group.selectedId)};}
const sample=(slot,n)=>({...slot.data,code:String(n).padStart(4,"0"),serial:n,numberingMode:"manual-3600",samplingSlotId:slot.id,sampleStatus:"已采集",sampleLifeStatus:"已采集",originalClass:"独立原始样品",independenceBasis:"合成测试中的独立来源",labelConfirmation:"已核对手填编号",material:"其他微生物样品",role:"常规样",files:[]});
const rejected=result=>assert.ok([409,422].includes(result.status),JSON.stringify(result));
test("manual numbers persist with no label allocation, including under the existing formal-label policy",async()=>{
 for(const formal of [false,true]){const f=await fixture("BK",formal),before=formal?3800:0,row=await save(f.env,op("sample",sample(f.slots[0],3600)));assert.equal(row.data.code,"3600");assert.equal(row.data.serial,3600);assert.equal(row.data.labelId,undefined);assert.equal(row.data.numberingMode,"manual-3600");assert.equal((await f.env.DB.prepare("SELECT count(*) AS n FROM survey_labels").bind().first()).n,before);
 const result=await api(f.env,"record",op("sample",sample(f.slots[1],3601)));rejected(result);rejected(await api(f.env,"record",op("sample",{...row.data,code:"3599",serial:3599},{id:row.id,base:row.revision})));}
});
test("concurrent repeated manual numbers cannot create two samples or reuse an existing number",async()=>{
 const f=await fixture(),results=await Promise.all([0,1].map(index=>api(f.env,"record",op("sample",sample(f.slots[index],1)))));assert.equal(results.filter(result=>result.status===200).length,1,JSON.stringify(results));for(const result of results.filter(result=>result.status!==200))rejected(result);rejected(await api(f.env,"record",op("sample",sample(f.slots[2],1))));assert.equal((await f.env.DB.prepare("SELECT count(*) AS n FROM survey_records WHERE kind='sample'").bind().first()).n,1);
});
test("the fourth fungal unit and three aquatic units survive the API without changing their component identities",async()=>{
 for(const [code,count,material] of [["FUNGAL_SET",12,"FSB"],["WATER_SET",9,"SED"]]){const f=await fixture(code),slot=f.slots.find(row=>row.data.sampleTypeCode===material&&row.data.replicate===(code==="FUNGAL_SET"?4:3));assert.equal(f.slots.length,count);assert.ok(slot);const row=await save(f.env,op("sample",sample(slot,1)));assert.equal(row.data.sampleTypeCode,material);assert.equal(row.data.replicate,code==="FUNGAL_SET"?4:3);assert.equal(row.data.samplingBodyId,slot.data.samplingBodyId);rejected(await api(f.env,"record",op("sample",{...sample(slot,2),replicate:1})));}
});
test("server validation prevents an eleventh type and rejects changing a saved bundle's repeat scheme",async()=>{
 const f=await fixture();for(const code of ["BS","LF","BK","RK","RKS","DW","FSC","WT","SED"]){const made=makeQuickGroup({rows:f.rows,event:f.event,sampleTypeCode:code});for(const row of made.records)f.rows.push(await save(f.env,op(row.kind,row.data,{id:row.id})));}
 assert.equal(new Set(f.rows.filter(row=>row.kind==="samplingGroup").map(row=>row.data.sampleTypeCode)).size,10);
 rejected(await api(f.env,"record",op("samplingGroup",{code:"TEMP-"+id(),pointId:f.point.id,eventId:f.event.id,sampleType:"岸边土壤",sampleTypeCode:"SHS",targetReplicates:3,groupStatus:"计划中"})));
 const paired=await fixture("FUNGAL_SET"),parent=paired.rows.find(row=>row.kind==="pairingGroup");rejected(await api(paired.env,"record",op("pairingGroup",{...parent.data,pairingScheme:"water3"},{id:parent.id,base:parent.revision})));
});

test("prefixed field labels survive server persistence, older clients and idempotent retries without relaxing the global serial",async()=>{
  const f=await fixture(),create=op("sample",{...sample(f.slots[0],1),fieldLabel:"G001-F-0001"}),row=await save(f.env,create),replayed=await save(f.env,create);
  assert.equal(row.data.code,"0001");assert.equal(row.data.fieldLabel,"G001-F-0001");assert.equal(replayed.id,row.id);assert.equal(replayed.revision,row.revision);
  rejected(await api(f.env,"record",op("sample",{...sample(f.slots[1],1),fieldLabel:"G002-F-0001"})));
  rejected(await api(f.env,"record",op("sample",{...sample(f.slots[1],2),fieldLabel:"G002-F-0003"})));
  const older={...row.data,notes:"旧手机补录说明"};delete older.fieldLabel;
  const updated=await save(f.env,op("sample",older,{id:row.id,base:row.revision}));assert.equal(updated.data.fieldLabel,"G001-F-0001");assert.equal(updated.data.notes,"旧手机补录说明");
  const conflict=await api(f.env,"record",op("sample",{...row.data,notes:"另一设备未核对的修改"},{id:row.id,base:row.revision}));assert.equal(conflict.status,409);
  assert.equal((await f.env.DB.prepare("SELECT count(*) AS n FROM survey_records WHERE kind='sample'").bind().first()).n,1);
});
