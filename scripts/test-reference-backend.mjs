import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import worker from "../dist/server/index.js";
import { previewBindings } from "./preview.mjs";
import { REFERENCE_LIBRARY } from "../public/field/reference-catalog.mjs";
import { validateData } from "../public/field/model.mjs";

const origin="https://field.example";
function request(path,{account="researcher-a",method="GET",body}={}) {
  const headers={"content-type":"application/json",origin};
  if (account) {headers["oai-authenticated-user-id"]=account;headers["x-survey-account"]=account;}
  return new Request(origin+"/api/field/"+path,{method,headers,...(body?{body:JSON.stringify(body)}:{})});
}
const operation=(kind,data,extra={})=>({id:crypto.randomUUID(),operation:crypto.randomUUID(),kind,base:0,action:"创建",data,...extra});
const reviewData=()=>({title:REFERENCE_LIBRARY.entries[0].scientificName,referenceId:REFERENCE_LIBRARY.entries[0].id,referenceVersion:REFERENCE_LIBRARY.entries[0].version,referenceStatus:"可作形态参照",reviewer:"QA复核人",date:"2026-11-28",notes:"仅测试复核链路；不用于物种准确率评价。"});

test("reference database is authenticated, idempotent and preserves existing survey records",async()=>{
  const env=previewBindings();
  assert.equal((await worker.fetch(request("reference-library",{account:null}),env)).status,401);
  const sample=operation("sample",{code:"legacy-001",species:"待核实",sampleStatus:"计划采样"});
  assert.equal((await worker.fetch(request("record",{method:"POST",body:sample}),env)).status,200);
  for (let repeat=0;repeat<2;repeat++) {
    const response=await worker.fetch(request("reference-library"),env);
    assert.equal(response.status,200);
    const body=await response.json();
    assert.equal(body.storage,"D1");assert.equal(body.cloudAI,false);
    assert.equal(body.entries.length,REFERENCE_LIBRARY.entries.length);
  }
  assert.equal((await env.DB.prepare("SELECT COUNT(*) AS total FROM survey_reference_taxa").bind().first()).total,REFERENCE_LIBRARY.entries.length);
  const retained=await env.DB.prepare("SELECT payload FROM survey_records WHERE id=?").bind(sample.id).first();
  assert.equal(JSON.parse(retained.payload).code,"legacy-001");
});

test("review updates persist audit history per account and never alter reference trust or sample outcomes",async()=>{
  const env=previewBindings(),data=reviewData(),op=operation("referenceReview",{...data,trainingEligible:true});
  const first=await worker.fetch(request("record",{method:"POST",body:op}),env);
  assert.equal(first.status,200);assert.equal((await first.json()).record.data.trainingEligible,undefined);
  const updated=operation("referenceReview",{...data,referenceStatus:"需更正",notes:"发现原文描述冲突，暂不采用该特征。"},{id:op.id,base:1,action:"更新"});
  assert.equal((await worker.fetch(request("record",{method:"POST",body:updated}),env)).status,200);
  const own=await (await worker.fetch(request("pull?after=0"),env)).json();
  assert.equal(own.events.length,2);assert.equal(own.records[0].data.referenceStatus,"需更正");
  assert.ok(own.events[1].changes.includes("notes"));
  const other=await (await worker.fetch(request("pull?after=0",{account:"researcher-b"}),env)).json();
  assert.equal(other.records.length,0);
  const library=await (await worker.fetch(request("reference-library"),env)).json();
  assert.ok(library.entries.every(entry=>entry.trainingEligible===false && entry.expertReview==="pending" && entry.projectObservation===false));
  assert.equal(own.records.some(row=>row.kind==="sample"),false);
});

test("unknown or stale reference versions and unsupported review claims are rejected",async()=>{
  const env=previewBindings();
  for (const data of [
    {...reviewData(),referenceId:"ref-0000000000000000"},
    {...reviewData(),referenceVersion:"0000000000000000"},
    {...reviewData(),reviewer:""},{...reviewData(),notes:""},
    {...reviewData(),referenceStatus:"AI已确认物种"}
  ]) assert.equal((await worker.fetch(request("record",{method:"POST",body:operation("referenceReview",data)}),env)).status,422);
  assert.throws(()=>validateData("sample",{code:"1",referenceId:"bad"}),/参照资料/);
  assert.equal(validateData("sample",{code:"legacy-no-reference"}).code,"legacy-no-reference");
});

test("publication figures stay local; observation metadata is cached while remote photos keep explicit source and license",async()=>{
  const serviceWorker=await (await worker.fetch(new Request(origin+"/field-sw.js"),{})).text();
  assert.ok(serviceWorker.includes("reference-data.mjs"));
  assert.ok(serviceWorker.includes("reference-catalog.mjs"));
  assert.ok(serviceWorker.includes("reference-observations-data.mjs"));
  for (const entry of REFERENCE_LIBRARY.entries) {
    assert.ok(entry.sources.every(source=>source.url && source.license && source.accessedAt && (source.sourceType==="community-observation"?source.doi===null:source.doi)));
    for (const image of entry.images) {
      if(image.remote){assert.equal(new URL(image.url).origin,"https://inaturalist-open-data.s3.amazonaws.com");assert.ok(image.creator);assert.ok(image.licenseUrl.startsWith("https://www.inaturalist.org/photos/"));assert.equal(serviceWorker.includes(image.url),false);continue;}
      const response=await worker.fetch(new Request(origin+image.url),{});
      assert.equal(response.status,200);assert.match(response.headers.get("content-type"),/^image\//);
      assert.ok(serviceWorker.includes(image.url));
      assert.ok((await response.arrayBuffer()).byteLength>1000);
    }
  }
  const original=JSON.parse(await readFile(new URL("../data/reference-source-records.json",import.meta.url)));
  assert.equal(new Set(original.species.map(entry=>entry.scientificName)).size,REFERENCE_LIBRARY.entries.filter(entry=>entry.sources.some(source=>source.sourceType!=="community-observation")).length);
  const conflict=REFERENCE_LIBRARY.entries.find(entry=>entry.scientificName==="Lactarius pallidobrunneus");
  assert.ok(conflict.sourceCautions.length>0);
});
