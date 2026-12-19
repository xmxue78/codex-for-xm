import assert from "node:assert/strict";
import test from "node:test";
import worker from "../dist/server/index.js";
import { previewBindings } from "./preview.mjs";
const origin="https://field.example";
function call(env,path,body,account="label-a"){
 const headers={"oai-authenticated-user-id":account,"x-survey-account":account,origin,"content-type":"application/json"};
 return worker.fetch(new Request(origin+"/api/field/"+path,{method:body?"POST":"GET",headers,...(body?{body:JSON.stringify(body)}:{})}),env);
}
test("global reservation is idempotent and independent accounts cannot reuse serials",async()=>{
 const env=previewBindings(),body={operation:crypto.randomUUID(),count:100,team:"QA一组"};
 const one=await(await call(env,"labels/reserve",body)).json();assert.equal(one.labels.length,100);assert.equal(one.labels[0].serial,1);
 const twice=await(await call(env,"labels/reserve",body)).json();assert.deepEqual(twice.labels,one.labels);
 const other=await(await call(env,"labels/reserve",{...body,operation:crypto.randomUUID(),team:"QA二组"},"label-b")).json();
 assert.equal(new Set([...one.labels,...other.labels].map(label=>label.serial)).size,200);
 const own=await(await call(env,"labels")).json();assert.equal(own.labels.length,100);
 assert.equal((await call(env,"labels/reserve",{...body,count:101})).status,409);
});
test("one physical sample permanently binds one reserved label under concurrent requests",async()=>{
 const env=previewBindings(),reserved=await(await call(env,"labels/reserve",{operation:crypto.randomUUID(),count:1,team:"QA组"})).json(),label=reserved.labels[0];
 const op=code=>({operation:crypto.randomUUID(),id:crypto.randomUUID(),kind:"sample",base:0,action:"创建",data:{code,labelId:label.id,serial:label.serial,sampleStatus:"已采集"}});
 const a=op("原业务号A"),b=op("原业务号B"),results=await Promise.all([call(env,"record",a),call(env,"record",b)]);
 assert.equal(results.filter(response=>response.status===200).length,1);assert.ok(results.some(response=>[409,422].includes(response.status)));
 const owner=await env.DB.prepare("SELECT sample_id FROM survey_labels WHERE id=?").bind(label.id).first();assert.ok([a.id,b.id].includes(owner.sample_id));
 const replay=owner.sample_id===a.id?a:b;assert.equal((await call(env,"record",replay)).status,200);
 const forbidden={...op("跨账号"),data:{code:"跨账号",labelId:label.id}};assert.equal((await call(env,"record",forbidden,"label-b")).status,422);
});
test("labels can extend beyond 3600 while reservations never become sample records",async()=>{
 const env=previewBindings();
 for(let i=0;i<8;i++){const result=await call(env,"labels/reserve",{operation:crypto.randomUUID(),count:500,team:"QA批量"});assert.equal(result.status,200);}
 const stored=await env.DB.prepare("SELECT COUNT(*) AS n,MAX(serial) AS largest FROM survey_labels").bind().first();assert.equal(stored.n,4000);assert.equal(stored.largest,4000);
 assert.equal((await env.DB.prepare("SELECT COUNT(*) AS n FROM survey_records").bind().first()).n,0);
});
test("fixed 0001-4000 route persists all permanent labels and paginates without creating samples",async()=>{
 const env=previewBindings(),body={operation:crypto.randomUUID(),target:4000,team:"QA连续编号"};
 const response=await call(env,"labels/ensure-range",body);assert.equal(response.status,200);
 const result=await response.json();assert.equal(result.labels.length,4000);assert.equal(result.labels[0].serial,1);assert.equal(result.labels.at(-1).serial,4000);assert.equal(new Set(result.labels.map(label=>label.id)).size,4000);
 const retry=await(await call(env,"labels/ensure-range",body)).json();assert.deepEqual(retry.labels,result.labels);
 const fetched=[];let after=0;do{const page=await(await call(env,"labels?after="+after+"&limit=500")).json();fetched.push(...page.labels);after=page.next;}while(after!==null);
 assert.deepEqual(fetched,result.labels);assert.equal((await env.DB.prepare("SELECT COUNT(*) AS n FROM survey_records").bind().first()).n,0);
 assert.equal((await call(env,"labels/ensure-range",{...body,operation:crypto.randomUUID()},"other-account")).status,409);
});
