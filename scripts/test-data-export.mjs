import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import * as XLSX from "../public/field/vendor/xlsx.mjs";
import {allDataAttachments,allDataAttachmentBatches,createAllDataSnapshot,createAllDataWorkbook,createAllDataAttachmentArchive,createDataExportController} from "../public/field/data-export.mjs";
const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0"),hash=bytes=>createHash("sha256").update(bytes).digest("hex");
function fixture(){
  const bytes=Buffer.from("synthetic-original-csv\n0,7\n"),file={id:id(4),name:"仪器原始值.csv",type:"text/csv",size:bytes.length};
  const records=[{id:id(1),kind:"point",revision:1,data:{code:"12",files:[]}},{id:id(2),kind:"samplingEvent",revision:2,data:{code:"EVENT-fixture",pointId:id(1),habitat:"常绿阔叶林",reviewerName:"合成审核人",files:[]}},{id:id(3),kind:"sample",revision:1,data:{code:"0007",pointId:id(1),eventId:id(2),dualOmicsPlan:"双宏",dualOmicsReason:"生境代表性与样品质量",sampleLifeStatus:"已采集",files:[file]}},{id:id(5),kind:"measurementBatch",revision:1,data:{code:"RAW-fixture",sourceFileName:file.name,sourceFileHash:hash(bytes),files:[file]}}];
  return {bytes,file,records};
}
test("full snapshots preserve every record, audit, pending operation, omics rationale and unsaved draft",()=>{
  const f=fixture(),ledger={records:f.records,queue:[{operation:id(9),data:{value:0}}],events:[{action:"审核",note:"原始修改说明"}]},data=createAllDataSnapshot(ledger,{quickDraft:{entries:{[id(8)]:"0008"}},labels:[{serial:7}],lastSync:"2026-12-03T00:00:00Z"});
  assert.equal(data.records.length,4);assert.equal(data.records[2].data.dualOmicsReason,"生境代表性与样品质量");assert.equal(data.queue[0].data.value,0);assert.equal(data.attachments.length,1);assert.equal(data.attachments[0].records.length,2);assert.equal(data.attachments[0].sha256,hash(f.bytes));assert.equal(data.scope.includesAttachmentBytes,false);
  data.records[0].data.code="changed";assert.equal(f.records[0].data.code,"12");
});
test("real Excel workbooks retain leading zero numbers, joined habitat and reviewer plus complete long Unicode JSON",async()=>{
  const f=fixture(),ledger={records:f.records,queue:[],events:[]},data=createAllDataSnapshot(ledger,{quickDraft:{notes:"现场🌳".repeat(10000)}}),blob=await createAllDataWorkbook(data),book=XLSX.read(new Uint8Array(await blob.arrayBuffer()),{type:"array"});
  const name=book.SheetNames.find(name=>name.endsWith("样品")),table=XLSX.utils.sheet_to_json(book.Sheets[name],{header:1,defval:""});assert.ok(table[1].includes("0007"));assert.ok(table[1].includes("常绿阔叶林"));assert.ok(table[1].includes("合成审核人"));assert.ok(table[1].includes("双宏"));
  const chunks=XLSX.utils.sheet_to_json(book.Sheets["完整JSON分块"],{header:1}).slice(1);assert.ok(chunks.length>1);assert.deepEqual(JSON.parse(chunks.map(row=>row[1]).join("")),data);
});
test("all original file batches retain exact bytes, original names, record links and SHA256",async()=>{
  const f=fixture(),files=allDataAttachments(f.records),zip=await createAllDataAttachmentArchive(files,async()=>new Blob([f.bytes])),archive=XLSX.CFB.read(new Uint8Array(await zip.arrayBuffer()),{type:"buffer"});
  assert.deepEqual(Buffer.from(XLSX.CFB.find(archive,f.file.id+".csv").content),f.bytes);const manifest=new TextDecoder().decode(XLSX.CFB.find(archive,"manifest.csv").content);assert.match(manifest,/仪器原始值.csv/);assert.ok(manifest.includes(hash(f.bytes)));assert.ok(manifest.includes("RAW-fixture"));
  await assert.rejects(createAllDataAttachmentArchive(files,async()=>null),/未完整取得/);await assert.rejects(createAllDataAttachmentArchive(files,async()=>new Blob(["x".repeat(f.bytes.length)])),/校验失败/);
});
test("attachment export deduplicates shared files, rejects conflicting metadata and bounds each download",()=>{
  const f=fixture(),bad=structuredClone(f.records);bad[3].data.files=[{...bad[3].data.files[0],size:bad[3].data.files[0].size+1}];assert.throws(()=>allDataAttachments(bad),/元数据不一致/);
  const files=Array.from({length:18},(_,index)=>({id:id(index+100),name:"fixture.png",type:"image/png",size:4*1024*1024})),batches=allDataAttachmentBatches(files);assert.equal(batches.flat().length,18);assert.ok(batches.every(batch=>batch.length<=8&&batch.reduce((sum,file)=>sum+file.size,0)<=24*1024*1024));
});
test("the export window produces a complete local JSON without a network request",async t=>{
  const f=fixture(),downloads=[],modals=[],meta=new Map([["sessionInfo",{account:"synthetic-account"}],["quickSamplingDraft",{entries:{[id(7)]:"17"}}]]),fetch=t.mock.method(globalThis,"fetch",()=>{throw new Error("offline");});
  const controller=createDataExportController({getState:()=>({labels:[],referenceEntries:[]}),snapshot:async()=>({records:f.records,queue:[],events:[]}),readMeta:async key=>meta.get(key),readAttachment:async()=>new Blob([f.bytes]),download:(name,blob)=>downloads.push({name,blob}),modal:(...args)=>modals.push(args),toast:()=>{},syncNow:async()=>{},refresh:async()=>{}});
  await controller.handle("all-data-export");assert.match(modals[0][1],/所有记录|Excel／JSON/);assert.match(modals[0][1],/双宏分析计划/);await controller.handle("data-export-json");const data=JSON.parse(await downloads[0].blob.text());assert.equal(data.records.length,4);assert.equal(data.quickSamplingDraft.entries[id(7)],"17");assert.equal(fetch.mock.callCount(),0);
});
test("Munsell observations, estimate provenance and soil-color drafts survive Excel and JSON export",async()=>{
  const f=fixture();Object.assign(f.records[2].data,{soilMunsellCode:"10YR 4/3",soilColorCondition:"湿",soilColorStatus:"人工填写",soilColorEstimatedCode:"10YR 3/3",soilColorDeltaE:0,soilColorMethod:"合成导出测试"});const data=createAllDataSnapshot({records:f.records},{quickDraft:{soilColors:{[id(8)]:{soilMunsellCode:"5YR 3/2"}}}}),blob=await createAllDataWorkbook(data),book=XLSX.read(new Uint8Array(await blob.arrayBuffer()),{type:"array"}),name=book.SheetNames.find(name=>name.endsWith("样品")),rows=XLSX.utils.sheet_to_json(book.Sheets[name],{header:1,defval:""});assert.equal(rows[1][rows[0].indexOf("孟塞尔土壤色度")],"10YR 4/3");assert.equal(rows[1][rows[0].indexOf("比色时土壤状态")],"湿");assert.equal(rows[1][rows[0].indexOf("与PDF色块的色差ΔE00")],0);const chunks=XLSX.utils.sheet_to_json(book.Sheets["完整JSON分块"],{header:1}).slice(1),restored=JSON.parse(chunks.map(row=>row[1]).join(""));assert.deepEqual(restored,data);assert.equal(restored.quickSamplingDraft.soilColors[id(8)].soilMunsellCode,"5YR 3/2");
});
test("Excel joins shared terrain and confirmed photo coordinates to samples without dropping real zero",async()=>{
  const f=fixture();Object.assign(f.records[1].data,{slopeDegrees:0,slopeAspect:"北",aspectAzimuth:0,slopeMeasureMethod:"手机重力倾角",aspectMeasureMethod:"手机罗盘",aspectNorthReference:"磁北（未校正）",gpsWaypointId:id(8)});f.records.push({kind:"gpsWaypoint",id:id(8),revision:1,data:{waypointName:"合成照片定位",lat:0,lng:0,fixTime:"2026-12-12T02:20:30Z",positionSource:"照片EXIF"}});const blob=await createAllDataWorkbook(createAllDataSnapshot({records:f.records})),book=XLSX.read(new Uint8Array(await blob.arrayBuffer()),{type:"array"}),name=book.SheetNames.find(name=>name.endsWith("样品")),rows=XLSX.utils.sheet_to_json(book.Sheets[name],{header:1,defval:""});for(const key of ["位点坡度（°）","坡向方位角（°）","定位纬度","定位经度"])assert.equal(rows[1][rows[0].indexOf(key)],0);assert.equal(rows[1][rows[0].indexOf("定位已核对时刻")],"2026-12-12T02:20:30Z");assert.equal(rows[1][rows[0].indexOf("定位来源")],"照片EXIF");
});
