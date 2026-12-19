import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import worker from "../dist/server/index.js";
import { previewBindings } from "./preview.mjs";
import { makeQuickGroup } from "../public/field/quick-sampling.mjs";
import { verifyOriginalDrafts } from "../public/field/storage.mjs";
import {makeExifPhoto} from "./fixtures/photo-exif.mjs";
import {parsePhotoGPS} from "../public/field/photo-gps-data.mjs";
import {makePhotoGPSRecords} from "../public/field/photo-gps.mjs";

// Synthetic isolated API/SQLite/R2 fixtures only; never posted to the live site.
const origin="https://field.example",owner="field-flow-qa",stamp="2026-11-29T00:00:00Z",uuid=()=>crypto.randomUUID(),hash=value=>createHash("sha256").update(value).digest("hex");
function request(path,{method="GET",body,bytes,account=owner,headers={}}={}){return new Request(origin+"/api/field/"+path,{method,headers:{origin,...(account?{"oai-authenticated-user-id":account,"x-survey-account":account}:{}),"oai-authenticated-user-full-name":encodeURIComponent("合成回归测试人员"),"oai-authenticated-user-full-name-encoding":"percent-encoded-utf-8",...(!bytes?{"content-type":"application/json"}:{}),...headers},...(bytes?{body:bytes}:body?{body:JSON.stringify(body)}:{})});}
async function api(env,path,settings={}){const response=await worker.fetch(request(path,settings),env);return {status:response.status,body:await response.json()};}
const operation=(kind,data,{id=uuid(),base=0}={})=>({kind,id,base,operation:uuid(),action:base?"更新":"创建",data});
async function save(env,op){const result=await api(env,"record",{method:"POST",body:op});assert.equal(result.status,200,JSON.stringify(result.body));return result.body.record;}
const rejected=(result,pattern)=>{assert.ok([409,422].includes(result.status),JSON.stringify(result));if(pattern)assert.match(result.body.error,pattern);};
async function count(env,kind){return Number((await env.DB.prepare("SELECT COUNT(*) AS n FROM survey_records WHERE account=? AND kind=?").bind(owner,kind).first()).n);}
async function upload(env,name,bytes,account=owner){const file={id:uuid(),name,type:name.endsWith(".png")?"image/png":"text/csv",size:bytes.length};const answer=await api(env,"file/"+file.id,{method:"PUT",account,bytes,headers:{"content-type":file.type,"x-file-name":encodeURIComponent(name),"x-file-size":String(file.size),"content-length":String(file.size)}});assert.equal(answer.status,200,JSON.stringify(answer.body));return {file,sha256:hash(bytes)};}
async function context({type="RS",pair=false}={}){
 const env=previewBindings(),point=await save(env,operation("point",{code:"SYNTHETIC-POINT"})),event=await save(env,operation("samplingEvent",{code:"EVENT-"+uuid(),pointId:point.id,startedAt:stamp,eventStatus:"进行中",people:"合成测试人员",samplingTeam:"合成测试队",pendingWaypointName:"原航点名-待回传",files:[]}));
 const policy=await api(env,"labels/formal-range",{method:"POST",body:{operation:uuid(),target:3800,team:"项目预编号",reason:"合成隔离测试正式范围",confirm:true}});assert.equal(policy.status,200,JSON.stringify(policy.body));
 const assignment=await api(env,"labels/teams",{method:"POST",body:{operation:uuid(),from:1,to:100,team:"合成测试队",reason:"合成隔离测试标签交接"}});assert.equal(assignment.status,200,JSON.stringify(assignment.body));
 const made=makeQuickGroup({rows:[point,event],event,sampleTypeCode:type,pair,substrate:"土壤",depthCm:5}),records=[];
 for(const row of made.records)records.push(await save(env,operation(row.kind,row.data,{id:row.id})));
 return {env,point,event,records,slots:records.filter(row=>row.kind==="samplingSlot")};
}
async function sampleData(ctx,slot,serial){const lookup=await api(ctx.env,"labels/lookup?code="+String(serial).padStart(4,"0")+"&team="+encodeURIComponent("合成测试队"));assert.equal(lookup.status,200,JSON.stringify(lookup.body));return {...slot.data,code:String(serial).padStart(4,"0"),samplingSlotId:slot.id,labelId:lookup.body.label.id,serial,originalClass:"待核实",sampleLifeStatus:"已采集",sampleStatus:"已采集",material:slot.data.sampleTypeCode==="WT"?"水体":"根际土壤",samplingTeam:"合成测试队",labelConfirmation:"已核对实体标签",role:"常规样",date:"2026-11-29",files:[]};}
const batchData=(extra={})=>({code:"INSTRUMENT-"+uuid(),title:"合成隔离原始读数",instrumentKind:"soil",sourceMode:"手工录入",importedAt:stamp,metadata:{deviceFileValidated:false},files:[],...extra});
const readingData=(ctx,batch,extra={})=>({code:"READING-"+uuid(),batchId:batch.id,instrumentKind:"soil",parameterId:"ph",parameterLabel:"pH",measurementKind:"直接测量",value:0,textValue:"",unit:"无量纲",basis:"原位",qualifier:"",limitValue:null,rawParameter:"pH",rawValue:"0",rawUnit:"",rawTime:"",measuredAt:"",sourceSheet:"",sourceRow:null,sourceColumn:null,encoding:"",rawRow:{synthetic:true},eventId:ctx.event.id,pointId:ctx.point.id,sharing:"共享读数",confirmationStatus:"已人工确认",confirmedBy:"合成测试核对人",confirmedAt:stamp,files:[],...extra});

test("same-account reviewers can update completed point pages with reviewer identity and audit history",async()=>{
  const env=previewBindings(),point=await save(env,operation("point",{code:"REVIEW-FIXTURE"})),event=await save(env,operation("samplingEvent",{code:"EVENT-"+uuid(),pointId:point.id,startedAt:stamp,endedAt:"2026-11-29T01:00:00Z",eventStatus:"已结束",files:[]}));
  const review=await save(env,{...operation("samplingEvent",{...event.data,reviewerName:"合成审核人员",reviewerNotes:"核对生境与现场记录",reviewedAt:"2026-12-03T00:00:00Z",weather:"阴"},{id:event.id,base:event.revision}),action:"审核",note:"审核人：合成审核人员"});
  assert.equal(review.data.reviewerName,"合成审核人员");assert.equal(review.data.reviewerNotes,"核对生境与现场记录");assert.equal(review.data.eventStatus,"已结束");assert.equal(review.data.weather,"阴");
  const pulled=await api(env,"pull?after=0");assert.equal(pulled.body.records.find(row=>row.id===event.id).data.reviewerName,"合成审核人员");assert.ok(pulled.body.events.some(row=>row.action==="审核"&&row.note.includes("合成审核人员")));
  const other=await api(env,"pull?after=0",{account:"different-fixture-account"});assert.equal(other.body.records.length,0);
});

test("dual-omics plan and selection rationale survive actual API storage and later review edits",async()=>{
  const ctx=await context(),data={...await sampleData(ctx,ctx.slots[0],1),dualOmicsPlan:"双宏",dualOmicsReason:"生境代表性与样品质量"},sample=await save(ctx.env,operation("sample",data));
  assert.equal(sample.data.dualOmicsPlan,"双宏");assert.equal(sample.data.dualOmicsReason,"生境代表性与样品质量");
  const reviewed=await save(ctx.env,{...operation("sample",{...sample.data,dualOmicsReason:"审核补充：对应实际材料与环境梯度"},{id:sample.id,base:sample.revision}),action:"审核"});assert.equal(reviewed.data.dualOmicsPlan,"双宏");assert.equal(reviewed.data.dualOmicsReason,"审核补充：对应实际材料与环境梯度");
  const pulled=await api(ctx.env,"pull?after=0");assert.equal(pulled.body.records.find(row=>row.id===sample.id).data.dualOmicsPlan,"双宏");
});

test("real API creates only pending slots until confirmed physical labels are saved; partial nonconsecutive samples persist",async()=>{
 const ctx=await context();assert.equal(ctx.slots.length,3);assert.equal(await count(ctx.env,"sample"),0);assert.equal(await count(ctx.env,"samplingSlot"),3);
 for(const [index,serial]of [[0,1],[2,9]]){const row=await save(ctx.env,operation("sample",await sampleData(ctx,ctx.slots[index],serial)));assert.equal(row.data.code,String(serial).padStart(4,"0"));assert.equal(row.data.eventId,ctx.event.id);assert.equal(row.data.samplingSlotId,ctx.slots[index].id);}
 assert.equal(await count(ctx.env,"sample"),2);assert.equal(await count(ctx.env,"samplingSlot"),3);
 const foreign=await api(ctx.env,"record",{method:"POST",account:"foreign-qa",body:operation("samplingEvent",{...ctx.event.data,code:"FOREIGN-EVENT"})});rejected(foreign,/关联/);
 const session=await api(ctx.env,"session");assert.equal(session.body.actor,"合成回归测试人员");
});

test("same live slot rejects concurrent second physical entity even when original classification remains unverified",async()=>{
 const ctx=await context(),data=await Promise.all([sampleData(ctx,ctx.slots[0],1),sampleData(ctx,ctx.slots[0],2)]),outcomes=await Promise.all(data.map(data=>api(ctx.env,"record",{method:"POST",body:operation("sample",data)})));
 assert.equal(outcomes.filter(row=>row.status===200).length,1,JSON.stringify(outcomes));outcomes.filter(row=>row.status!==200).forEach(row=>rejected(row));assert.equal(await count(ctx.env,"sample"),1);
 const ids=await ctx.env.DB.prepare("SELECT status,sample_id FROM survey_labels WHERE serial IN (1,2)").bind().all();assert.equal(ids.results.filter(row=>row.sample_id).length,1,"losing transaction must not consume its physical label");
});

test("four fungal bodies and twelve slots preserve real pairing, while cross-point and mismatched slots are rejected",async()=>{
 const ctx=await context({pair:true});assert.equal(ctx.slots.length,12);assert.equal(await count(ctx.env,"samplingBody"),4);assert.equal(await count(ctx.env,"sample"),0);
 const slot=ctx.slots[0],data=await sampleData(ctx,slot,1),other=await save(ctx.env,operation("point",{code:"SYNTHETIC-OTHER"}));
 rejected(await api(ctx.env,"record",{method:"POST",body:operation("sample",{...data,pointId:other.id})}),/位点|不一致|对应/);
 rejected(await api(ctx.env,"record",{method:"POST",body:operation("sample",{...data,replicate:slot.data.replicate===1?2:1})}),/重复|套次|不一致/);
 assert.equal(await count(ctx.env,"sample"),0);
});

test("uploaded original photo is verified against actual R2 bytes and retains its pre-bind slot relationship",async()=>{
 const ctx=await context(),bytes=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==","base64"),image=await upload(ctx.env,"synthetic-original.png",bytes),id=uuid(),data={code:"PHOTO-"+id,pointId:ctx.point.id,eventId:ctx.event.id,samplingGroupId:ctx.slots[0].data.samplingGroupId,samplingSlotId:ctx.slots[0].id,photoCategory:"样品",sha256:image.sha256,files:[image.file]};
 rejected(await api(ctx.env,"record",{method:"POST",body:operation("fieldPhoto",{...data,sha256:"0".repeat(64)},{id})}),/校验/);assert.equal(await count(ctx.env,"fieldPhoto"),0);
 const photo=await save(ctx.env,operation("fieldPhoto",data,{id}));assert.equal(photo.data.samplingSlotId,ctx.slots[0].id);assert.equal(photo.data.sampleId,"");
 const sample=await save(ctx.env,operation("sample",await sampleData(ctx,ctx.slots[0],1)));assert.equal(photo.data.samplingSlotId,sample.data.samplingSlotId);
 rejected(await api(ctx.env,"record",{method:"POST",body:operation("fieldPhoto",{...photo.data,sha256:"f".repeat(64)},{id:photo.id,base:photo.revision})}),/原件|原图|覆盖/);
});

test("one shared instrument zero remains one persisted observation, with distinct scope and immutable source cells",async()=>{
 const ctx=await context(),batch=await save(ctx.env,operation("measurementBatch",batchData())),data=readingData(ctx,batch,{sourceRow:2,sourceColumn:3,rawRow:{cells:[{value:0}]}}),reading=await save(ctx.env,operation("instrumentReading",data));assert.equal(reading.data.value,0);assert.equal(reading.data.sharing,"共享读数");assert.equal(await count(ctx.env,"instrumentReading"),1);
 const same=await Promise.all([4,4].map(sourceColumn=>api(ctx.env,"record",{method:"POST",body:operation("instrumentReading",{...data,code:"READING-"+uuid(),sourceColumn})})));assert.equal(same.filter(row=>row.status===200).length,1);assert.equal(await count(ctx.env,"instrumentReading"),2);
 rejected(await api(ctx.env,"record",{method:"POST",body:operation("instrumentReading",{...reading.data,sourceRow:99},{id:reading.id,base:reading.revision})}),/源单元格|原始/);
 const other=await save(ctx.env,operation("point",{code:"INSTRUMENT-OTHER"}));rejected(await api(ctx.env,"record",{method:"POST",body:operation("instrumentReading",readingData(ctx,batch,{pointId:other.id}))}),/对应|不一致/);
 rejected(await api(ctx.env,"record",{method:"POST",body:operation("instrumentReading",readingData(ctx,batch,{sharing:"独立读数"}))}),/独立/);
 const updated=await save(ctx.env,operation("instrumentReading",{...reading.data,notes:"合成人工解释补充"},{id:reading.id,base:reading.revision}));assert.equal(updated.data.rawRow.cells[0].value,0);
});

test("instrument CSV batch verifies actual source hash and duplicate concurrent import cannot register twice",async()=>{
 const env=previewBindings(),bytes=Buffer.from("sample,pH\n0001,0\n"),source=await upload(env,"synthetic-instrument.csv",bytes),data=batchData({sourceMode:"文件导入",sourceFileName:source.file.name,sourceFileHash:source.sha256,metadata:{deviceFileValidated:false,sheet:""},files:[source.file]});
 rejected(await api(env,"record",{method:"POST",body:operation("measurementBatch",{...data,sourceFileHash:"0".repeat(64)})}),/SHA/);
 const outcomes=await Promise.all([0,1].map(()=>api(env,"record",{method:"POST",body:operation("measurementBatch",{...data,code:"INSTRUMENT-"+uuid()})})));assert.equal(outcomes.filter(row=>row.status===200).length,1,JSON.stringify(outcomes));assert.equal(await count(env,"measurementBatch"),1);
 const batch=outcomes.find(row=>row.status===200).body.record;rejected(await api(env,"record",{method:"POST",body:operation("measurementBatch",{...batch.data,sourceFileName:"rewritten.csv"},{id:batch.id,base:batch.revision})}),/原始|来源/);
});

test("GPS original imports preserve raw CRS/time and require manual WGS84 confirmation before event association",async()=>{
 const ctx=await context(),bytes=Buffer.from("name,lat,lng,CRS\nSYN-GPS,27.7,117.9,GCJ-02\n"),source=await upload(ctx.env,"synthetic-gps.csv",bytes),batch=await save(ctx.env,operation("gpsImportBatch",{code:"GPS-BATCH-"+uuid(),title:"合成GPS原件",format:"CSV",sourceFileName:source.file.name,sourceFileHash:source.sha256,importedAt:stamp,coordinateSystem:"GCJ-02",files:[source.file]}));
 const data={code:"GPS-WAY-"+uuid(),pointId:ctx.point.id,importBatchId:batch.id,waypointName:"SYN-GPS",rawLat:"27.7",rawLng:"117.9",rawElevation:"",rawTime:"仅日期2026-11-29",coordinateSystem:"GCJ-02",lat:null,lng:null,elevation:null,fixTime:"",date:"2026-11-29",timePrecision:"仅日期",accuracy:null,accuracyUnit:"",hdop:null,positionSource:"手持GPS",matchStatus:"需核查",sourceRow:2,sourceSheet:"",sourceIndex:1,rawFields:{CRS:"GCJ-02",synthetic:true},files:[]},waypoint=await save(ctx.env,operation("gpsWaypoint",data));
 assert.equal(waypoint.data.lat,null);assert.equal(waypoint.data.fixTime,"");assert.equal(waypoint.data.rawTime,data.rawTime);
 rejected(await api(ctx.env,"record",{method:"POST",body:operation("samplingEvent",{...ctx.event.data,gpsWaypointId:waypoint.id},{id:ctx.event.id,base:ctx.event.revision})}),/人工确认|WGS84/);
 rejected(await api(ctx.env,"record",{method:"POST",body:operation("gpsWaypoint",{...waypoint.data,rawLat:"28.5"},{id:waypoint.id,base:waypoint.revision})}),/原始|覆盖/);
 const confirmed=await save(ctx.env,operation("gpsWaypoint",{...waypoint.data,coordinateSystem:"WGS84",lat:27.701,lng:117.901,matchStatus:"已人工确认",matchedBy:"合成坐标核对人员",matchedAt:stamp,notes:"合成已确认WGS84值，非真实现场记录"},{id:waypoint.id,base:waypoint.revision}));
 const linked=await save(ctx.env,operation("samplingEvent",{...ctx.event.data,gpsWaypointId:confirmed.id},{id:ctx.event.id,base:ctx.event.revision}));assert.equal(linked.data.gpsWaypointId,confirmed.id);
 const other=await save(ctx.env,operation("point",{code:"GPS-OTHER"}));rejected(await api(ctx.env,"record",{method:"POST",body:operation("gpsWaypoint",{...confirmed.data,pointId:other.id},{id:confirmed.id,base:confirmed.revision})}),/改挂|原关联/);
 const duplicates=await api(ctx.env,"record",{method:"POST",body:operation("gpsImportBatch",{...batch.data,code:"GPS-BATCH-duplicate"})});rejected(duplicates,/重复|已导入/);
 const point=await ctx.env.DB.prepare("SELECT payload FROM survey_records WHERE account=? AND kind='point' AND id=?").bind(owner,ctx.point.id).first();assert.equal(JSON.parse(point.payload).lat,undefined,"actual waypoint never overwrites original point coordinates");
});

test("local original draft validation hashes actual blobs before persistence and refuses missing or altered sources",async()=>{
 const blob=new Blob(["actual-synthetic-source"]),file={id:uuid(),name:"source.csv",type:"text/csv",size:blob.size},data={sourceFileName:file.name,sourceFileHash:hash(Buffer.from(await blob.arrayBuffer())),files:[file]};
 await verifyOriginalDrafts("gpsImportBatch",data,[{id:file.id,blob}]);await verifyOriginalDrafts("measurementBatch",{...data,sourceMode:"文件导入"},[],async()=>blob);
 await assert.rejects(verifyOriginalDrafts("gpsImportBatch",{...data,sourceFileHash:"0".repeat(64)},[{id:file.id,blob}]),/SHA/);
 await assert.rejects(verifyOriginalDrafts("gpsImportBatch",data,[],async()=>null),/未保存在本机/);
});
test("soil Munsell estimates retain the actual original photo and survive reviewer edits and account sync",async()=>{
  const ctx=await context(),bytes=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==","base64"),image=await upload(ctx.env,"synthetic-soil-color.png",bytes),slot=ctx.slots[0],photo=await save(ctx.env,operation("fieldPhoto",{code:"PHOTO-"+uuid(),pointId:ctx.point.id,eventId:ctx.event.id,samplingGroupId:slot.data.samplingGroupId,samplingSlotId:slot.id,photoCategory:"土壤样品",sha256:image.sha256,files:[image.file]}));
  const sample=await save(ctx.env,operation("sample",{...await sampleData(ctx,slot,1),soilMunsellCode:"10yr4/3",soilColorCondition:"湿",soilColorStatus:"照片估测",soilColorEstimatedCode:"10YR 4/3",soilColorPhotoId:image.file.id,soilColorRGB:"#806c4a",soilColorDeltaE:0,soilColorMethod:"合成测试：PDF扫描色块近似匹配"}));
  assert.equal(sample.data.soilMunsellCode,"10YR 4/3");assert.equal(sample.data.soilColorPhotoId,photo.data.files[0].id);assert.equal(sample.data.soilColorDeltaE,0);
  const otherData={...await sampleData(ctx,ctx.slots[1],2),soilMunsellCode:"10YR 4/3",soilColorStatus:"照片估测",soilColorEstimatedCode:"10YR 4/3",soilColorPhotoId:image.file.id};rejected(await api(ctx.env,"record",{method:"POST",body:operation("sample",otherData)}),/该份样品|实际照片/);
  const reviewed=await save(ctx.env,{...operation("sample",{...sample.data,soilMunsellCode:"5YR 3/2",soilColorStatus:"已对照色卡确认"},{id:sample.id,base:sample.revision}),action:"审核",note:"合成测试：人工色卡修订"});assert.equal(reviewed.data.soilColorEstimatedCode,"10YR 4/3");
  const pulled=await api(ctx.env,"pull?after=0"),row=pulled.body.records.find(row=>row.id===sample.id);assert.equal(row.data.soilMunsellCode,"5YR 3/2");assert.equal(row.data.soilColorCondition,"湿");assert.ok(pulled.body.events.some(event=>event.note?.includes("人工色卡修订")));
  const original=await worker.fetch(request("file/"+image.file.id),ctx.env);assert.equal(original.status,200);assert.deepEqual(Buffer.from(await original.arrayBuffer()),bytes);
});
test("sensor provenance and photo EXIF originals survive actual API sync and named point association",async()=>{
  const ctx=await context(),bytes=makeExifPhoto(),photo=new File([bytes],"synthetic-point.jpg",{type:"image/jpeg"}),parsed=await parsePhotoGPS(photo),file={id:uuid(),name:photo.name,type:photo.type,size:photo.size},stored=await api(ctx.env,"file/"+file.id,{method:"PUT",bytes,headers:{"content-type":file.type,"x-file-name":encodeURIComponent(file.name),"x-file-size":String(file.size),"content-length":String(file.size)}});assert.equal(stored.status,200,JSON.stringify(stored.body));
  const made=makePhotoGPSRecords({parsed,file,rows:[ctx.point],pointId:ctx.point.id,values:{mode:"confirmed",confirmed:true,matchedBy:"合成核对人",coordinateSystem:"WGS84",lat:parsed.data.lat,lng:parsed.data.lng,takenLocal:parsed.clock.local,takenOffset:parsed.clock.offset}});for(const row of made.records)await save(ctx.env,operation(row.kind,row.data,{id:row.id}));
  const event=await save(ctx.env,operation("samplingEvent",{...ctx.event.data,gpsWaypointId:made.waypointId,slopeDegrees:30,slopeMeasureMethod:"手机重力倾角",slopeMeasuredAt:"2026-12-12T00:00:00Z",slopeReadingSpread:.2,slopeSensorCount:10,aspectAzimuth:0,slopeAspect:"北",aspectMeasureMethod:"手机罗盘",aspectMeasuredAt:"2026-12-12T00:00:03Z",aspectNorthReference:"磁北（未校正）",aspectCompassAccuracy:3,aspectReadingSpread:1,aspectSensorCount:10},{id:ctx.event.id,base:ctx.event.revision}));assert.equal(event.data.aspectAzimuth,0);assert.equal(event.data.gpsWaypointId,made.waypointId);
  const pulled=await api(ctx.env,"pull?after=0"),waypoint=pulled.body.records.find(row=>row.id===made.waypointId);assert.equal(waypoint.data.fixTime,"2026-12-12T02:20:30.000Z");assert.equal(waypoint.data.rawFields.exif.DateTimeOriginal,"2026:12:12 10:20:30");assert.equal(waypoint.data.matchedBy,"合成核对人");const raw=await worker.fetch(request("file/"+file.id),ctx.env);assert.equal(raw.status,200);assert.deepEqual(Buffer.from(await raw.arrayBuffer()),bytes);
});
test("original-file upload verifies supplied SHA-256 and rejects same-size id reuse with changed bytes",async()=>{
  const env=previewBindings(),bytes=Buffer.from("synthetic-original-1"),id=uuid(),headers={"x-file-name":"field.jpg","x-file-size":String(bytes.length),"x-file-sha256":hash(bytes)},first=await api(env,"file/"+id,{method:"PUT",bytes,headers});assert.equal(first.status,200);assert.equal(first.body.sha256,hash(bytes));const retry=await api(env,"file/"+id,{method:"PUT",bytes,headers});assert.equal(retry.status,200);assert.equal(retry.body.sha256,hash(bytes));
  const changed=Buffer.from("synthetic-original-2");rejected(await api(env,"file/"+id,{method:"PUT",bytes:changed,headers:{...headers,"x-file-sha256":hash(changed)}}),/不同原件/);rejected(await api(env,"file/"+uuid(),{method:"PUT",bytes,headers:{...headers,"x-file-sha256":"0".repeat(64)}}),/校验失败/);
});
