import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import worker from "../dist/server/index.js";
import { previewBindings } from "./preview.mjs";

// All names, dates, manual approvals and images below are synthetic isolated
// backend fixtures. They are never uploaded to the published survey database
// and measure database/business constraints, not identification accuracy.
const ORIGIN="https://field.example",ACCOUNT="standard-backend-qa",DAY="2026-11-28";
const ROLES=["外部形态","产孢结构","完整子实体及基部","生境与基质"];
let imageSequence=0;
const sha256=bytes=>createHash("sha256").update(bytes).digest("hex");
const uuid=()=>crypto.randomUUID();
const temporary=id=>"TEMP-"+id;

function crc32(bytes) {
  let crc=0xffffffff;
  for(const byte of bytes){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
  return (crc^0xffffffff)>>>0;
}
function pngChunk(type,bytes) {
  const tag=Buffer.from(type),length=Buffer.alloc(4),checksum=Buffer.alloc(4);length.writeUInt32BE(bytes.length);checksum.writeUInt32BE(crc32(Buffer.concat([tag,bytes])));
  return Buffer.concat([length,tag,bytes,checksum]);
}
function syntheticPNG() {
  const n=++imageSequence,header=Buffer.alloc(13);header.writeUInt32BE(1,0);header.writeUInt32BE(1,4);header[8]=8;header[9]=6;
  const pixel=Buffer.from([0,n&255,(n>>8)&255,(n>>16)&255,255]);
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),pngChunk("IHDR",header),pngChunk("IDAT",deflateSync(pixel)),pngChunk("IEND",Buffer.alloc(0))]);
}
function apiRequest(path,{account=ACCOUNT,method="GET",body,bytes,headers={}}={}) {
  const h={origin:ORIGIN,...(bytes?{}:{"content-type":"application/json"}),...headers};
  if(account){h["oai-authenticated-user-id"]=account;h["x-survey-account"]=account;}
  return new Request(ORIGIN+"/api/field/"+path,{method,headers:h,...(bytes?{body:bytes}:body?{body:JSON.stringify(body)}:{})});
}
const op=(kind,id,data,{base=0,action=base?"更新":"创建",operation=uuid()}={})=>({kind,id,data,base,action,operation});
async function result(response) {
  const text=await response.text();let body;
  try{body=JSON.parse(text);}catch{body={error:text.slice(0,300)};}
  return {status:response.status,body};
}
const send=(env,operation,account=ACCOUNT)=>worker.fetch(apiRequest("record",{account,method:"POST",body:operation}),env).then(result);
async function mustSave(env,operation,account=ACCOUNT) {
  const answer=await send(env,operation,account);
  assert.equal(answer.status,200,JSON.stringify(answer.body));assert.ok(answer.body.record,"successful mutation must return its persisted record");
  return answer.body.record;
}
const update=(env,row,data,account=ACCOUNT)=>mustSave(env,op(row.kind,row.id,{...row.data,...data},{base:row.revision}),account);
function rejected(answer,pattern) {
  assert.ok([409,422].includes(answer.status),"Expected a business-rule rejection, got "+answer.status+" "+JSON.stringify(answer.body));
  if(pattern)assert.match(String(answer.body.error),pattern);
}
async function upload(env,bytes=syntheticPNG(),account=ACCOUNT,id=uuid()) {
  const file={id,name:"synthetic-qa-"+id+".png",type:"image/png",size:bytes.byteLength};
  const response=await worker.fetch(apiRequest("file/"+id,{account,method:"PUT",bytes,headers:{"content-type":file.type,"x-file-name":encodeURIComponent(file.name),"x-file-size":String(file.size),"content-length":String(file.size)}}),env);
  const answer=await result(response);assert.equal(answer.status,200,JSON.stringify(answer.body));
  return {file,bytes,sha256:sha256(bytes)};
}
function speciesData(id,name="Testfungus alpha") {
  return {code:temporary(id),acceptedName:name,latin:name,species:"合成规则测试物种",taxonomyKey:"qa:"+id,aliases:[],organismGroup:"大型真菌",standardStatus:"候选",representativeBodyId:"",expert:"",reviewDate:"",basis:"",notes:"合成后端测试；不是真实物种成果。"};
}
function bodyData(id,speciesId,pointId,{confirmed=true}={}) {
  return {code:temporary(id),speciesId,pointId,date:DAY,people:"QA测试人员",lat:27.7,lng:117.9,elevation:700,sameBodyConfirmed:confirmed?"是":"待确认",notes:"合成子实体，仅验证关联约束。"};
}
function photoData(id,speciesId,bodyId,image,role,{approved=true}={}) {
  return {code:temporary(id),speciesId,bodyId,photoRole:role,roleAdjustment:role==="类群调整"?"合成特殊形态第5部位，用于验证数据库上限":"",sha256:image.sha256,pHash:"",photoStatus:approved?"有效":"待审核",photoQuality:approved?"已人工核对":"待人工核对",qualityReviewer:approved?"QA人工质量测试":"",qualityDate:approved?DAY:"",qualityNotes:approved?"合成1像素PNG，仅验证审核规则，不代表实际科研图像合格":"",notes:"合成文件存储及数据库规则测试",files:[image.file]};
}
async function setup(env,name="Testfungus alpha",{photoCount=4,approved=true,confirmed=true,account=ACCOUNT}={}) {
  const pointId=uuid(),point=await mustSave(env,op("point",pointId,{code:"QA-P-"+pointId,fungalCode:"L1-01",lat:27.7,lng:117.9}),account);
  const speciesId=uuid(),species=await mustSave(env,op("standardSpecies",speciesId,speciesData(speciesId,name)),account);
  const bodyId=uuid(),body=await mustSave(env,op("standardBody",bodyId,bodyData(bodyId,species.id,point.id,{confirmed})),account),photos=[];
  for(let n=0;n<photoCount;n++){const image=await upload(env,syntheticPNG(),account),id=uuid();photos.push(await mustSave(env,op("standardPhoto",id,photoData(id,species.id,body.id,image,ROLES[n],{approved})),account));}
  return {point,species,body,photos};
}
const approval=(species,body)=>({...species.data,standardStatus:"正式",representativeBodyId:body.id,expert:"QA具名审核测试",reviewDate:DAY,basis:"合成约束测试，非真实物种鉴定或项目成果。"});
async function stored(env,kind,id,account=ACCOUNT) {
  const row=await env.DB.prepare("SELECT revision,payload FROM survey_records WHERE account=? AND kind=? AND id=?").bind(account,kind,id).first();
  return row?{revision:row.revision,data:JSON.parse(row.payload)}:null;
}

test("permanent FSP species/body/photo codes persist through changes and identical operations are idempotent",async()=>{
  const env=previewBindings(),id=uuid(),create=op("standardSpecies",id,speciesData(id));
  const first=await mustSave(env,create),repeat=await mustSave(env,create);
  assert.equal(first.data.code,"FSP-001");assert.equal(repeat.data.code,first.data.code);assert.equal(repeat.revision,first.revision);
  const pointId=uuid(),point=await mustSave(env,op("point",pointId,{code:"QA-point",fungalCode:"L1-01"})),bodyId=uuid();
  let body=await mustSave(env,op("standardBody",bodyId,bodyData(bodyId,first.id,point.id)));
  assert.match(body.data.code,/^FSP-001-B\d{3,}$/);
  const image=await upload(env),photoId=uuid();let photo=await mustSave(env,op("standardPhoto",photoId,photoData(photoId,first.id,body.id,image,ROLES[0],{approved:false})));
  assert.match(photo.data.code,/^FSP-001(?:-B\d{3,})?-IMG\d{2,}$/);
  const codes=[first.data.code,body.data.code,photo.data.code];
  const species=await update(env,first,{species:"修改中文名但保留编号"});body=await update(env,body,{notes:"补充现场说明"});photo=await update(env,photo,{notes:"补充原图说明"});
  assert.deepEqual([species.data.code,body.data.code,photo.data.code],codes);
  const events=await env.DB.prepare("SELECT COUNT(*) AS total FROM survey_events WHERE account=? AND kind='standardSpecies' AND record_id=?").bind(ACCOUNT,id).first();assert.equal(events.total,2);
});

test("server recomputes actual original-file SHA256 and verifies files before registering photographs",async()=>{
  const env=previewBindings(),fixture=await setup(env,"Testfungus hashcheck",{photoCount:0}),image=await upload(env),id=uuid();
  const mismatch=await send(env,op("standardPhoto",id,{...photoData(id,fixture.species.id,fixture.body.id,image,ROLES[0]),sha256:"0".repeat(64)}));
  assert.equal(mismatch.status,422);assert.match(String(mismatch.body.error),/哈希|校验|SHA|原图/i);assert.equal(await stored(env,"standardPhoto",id),null);
  const missing={...image,file:{...image.file,id:uuid()}},missingId=uuid();rejected(await send(env,op("standardPhoto",missingId,photoData(missingId,fixture.species.id,fixture.body.id,missing,ROLES[0]))));
  const saved=await mustSave(env,op("standardPhoto",id,photoData(id,fixture.species.id,fixture.body.id,image,ROLES[0])));
  assert.equal(saved.data.sha256,image.sha256);
  const response=await worker.fetch(apiRequest("file/"+image.file.id),env);assert.equal(response.status,200);assert.deepEqual(Buffer.from(await response.arrayBuffer()),image.bytes);
});

test("same original content is stored once and duplicate standard-photo registration is rejected",async()=>{
  const env=previewBindings(),fixture=await setup(env,"Testfungus dedup",{photoCount:0}),bytes=syntheticPNG(),originalPut=env.BUCKET.put.bind(env.BUCKET);let imageWrites=0;
  env.BUCKET.put=async(key,body,options)=>{if(Buffer.compare(Buffer.from(body),bytes)===0)imageWrites++;return originalPut(key,body,options);};
  const a=await upload(env,bytes),b=await upload(env,bytes);assert.equal(imageWrites,1,"duplicate file aliases must share one stored original image body");
  for(const image of [a,b]){const response=await worker.fetch(apiRequest("file/"+image.file.id),env);assert.equal(response.status,200);assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);}
  const firstId=uuid();await mustSave(env,op("standardPhoto",firstId,photoData(firstId,fixture.species.id,fixture.body.id,a,ROLES[0])));
  const duplicateId=uuid();rejected(await send(env,op("standardPhoto",duplicateId,photoData(duplicateId,fixture.species.id,fixture.body.id,b,ROLES[1]))),/重复|登记|原图/);
  assert.equal(await stored(env,"standardPhoto",duplicateId),null);
});

test("concurrent fourth and fifth photographs cannot exceed four active images per physical body",async()=>{
  const env=previewBindings(),fixture=await setup(env,"Testfungus photoquota",{photoCount:3}),a=await upload(env),b=await upload(env),aId=uuid(),bId=uuid();
  const attempts=await Promise.all([send(env,op("standardPhoto",aId,photoData(aId,fixture.species.id,fixture.body.id,a,ROLES[3]))),send(env,op("standardPhoto",bId,photoData(bId,fixture.species.id,fixture.body.id,b,"类群调整")))]);
  assert.equal(attempts.filter(answer=>answer.status===200).length,1);for(const answer of attempts.filter(answer=>answer.status!==200))rejected(answer,/4|四|上限|数量/);
  const active=await env.DB.prepare("SELECT COUNT(*) AS total FROM survey_records WHERE account=? AND kind='standardPhoto' AND json_extract(payload,'$.bodyId')=? AND json_extract(payload,'$.photoStatus')!='停用'").bind(ACCOUNT,fixture.body.id).first();assert.equal(active.total,4);
});

test("a distinct replacement body can retain a separate complete candidate set without overwriting original evidence",async()=>{
  const env=previewBindings(),fixture=await setup(env,"Testfungus replacement"),id=uuid(),body=await mustSave(env,op("standardBody",id,bodyData(id,fixture.species.id,fixture.point.id)));
  assert.notEqual(body.data.code,fixture.body.data.code);const created=[];
  for(const role of ROLES){const image=await upload(env),photoId=uuid();created.push(await mustSave(env,op("standardPhoto",photoId,photoData(photoId,fixture.species.id,body.id,image,role))));}
  assert.equal(created.length,4);for(const original of fixture.photos)assert.ok(await stored(env,"standardPhoto",original.id));
  assert.equal((await stored(env,"standardSpecies",fixture.species.id)).data.standardStatus,"候选");
  const original=fixture.photos[0];rejected(await send(env,op("standardPhoto",original.id,{...original.data,bodyId:body.id},{base:original.revision})),/不可|覆盖|子实体|原图/);
});

test("formal approval requires exactly four distinct roles, reviewed quality, same body and actual expert evidence",async()=>{
  const env=previewBindings(),fixture=await setup(env,"Testfungus approval",{photoCount:3,approved:false,confirmed:false});let species=fixture.species,body=fixture.body;
  rejected(await send(env,op("standardSpecies",species.id,approval(species,body),{base:species.revision})),/4|四|质量|子实体/);
  const image=await upload(env),id=uuid();fixture.photos.push(await mustSave(env,op("standardPhoto",id,photoData(id,species.id,body.id,image,ROLES[3],{approved:false}))));
  rejected(await send(env,op("standardSpecies",species.id,approval(species,body),{base:species.revision})),/质量|审核|子实体/);
  for(let index=0;index<fixture.photos.length;index++)fixture.photos[index]=await update(env,fixture.photos[index],{photoStatus:"有效",photoQuality:"已人工核对",qualityReviewer:"QA质量审核",qualityDate:DAY,qualityNotes:"合成后端规则测试，非真实质量验收"});
  rejected(await send(env,op("standardSpecies",species.id,approval(species,body),{base:species.revision})),/同一|子实体|现场确认/);
  body=await update(env,body,{sameBodyConfirmed:"是"});rejected(await send(env,op("standardSpecies",species.id,{...approval(species,body),expert:""},{base:species.revision})),/专家|审核/);
  species=await mustSave(env,op("standardSpecies",species.id,approval(species,body),{base:species.revision}));assert.equal(species.data.standardStatus,"正式");
});

test("registered aliases cannot be approved as a second distinct formal species",async()=>{
  const env=previewBindings(),a=await setup(env,"Testfungus aliasone"),b=await setup(env,"Testfungus aliastwo");
  await mustSave(env,op("standardSpecies",a.species.id,approval(a.species,a.body),{base:a.species.revision}));
  const answer=await send(env,op("standardSpecies",b.species.id,{...approval(b.species,b.body),aliases:["Testfungus aliasone"]},{base:b.species.revision}));
  rejected(answer,/异名|重复|现有物种|接受名/);assert.equal((await stored(env,"standardSpecies",b.species.id)).data.standardStatus,"候选");
});

function seedLetters(number) {let text="";do{text=String.fromCharCode(97+number%26)+text;number=Math.floor(number/26)-1;}while(number>=0);return text;}
async function seedFormalSpecies(env,pointId,count) {
  const statements=[],now=new Date().toISOString(),insert=(kind,id,data)=>{
    statements.push(env.DB.prepare("INSERT INTO survey_records(account,kind,id,code_key,revision,payload,created_at,updated_at,last_operation) VALUES(?,?,?,?,?,?,?,?,?)").bind(ACCOUNT,kind,id,data.code.toLowerCase(),1,JSON.stringify(data),now,now,uuid()));
  };
  for(let n=0;n<count;n++) {
    const id=uuid(),bodyId=uuid(),code="FSP-"+String(1001+n),candidate={...speciesData(id,"Fixturetaxon seed"+seedLetters(n)),code},body={...bodyData(bodyId,id,pointId),code:code+"-B001"};
    insert("standardSpecies",id,candidate);insert("standardBody",bodyId,body);
    for(let role=0;role<4;role++) {
      const image={sha256:sha256(Buffer.from("isolated-cap-fixture:"+n+":"+role)),file:{id:uuid(),name:"synthetic-seed.png",type:"image/png",size:1}},photoId=uuid();
      insert("standardPhoto",photoId,{...photoData(photoId,id,bodyId,image,ROLES[role]),code:code+"-IMG"+String(role+1).padStart(2,"0")});
    }
    const formal=approval({data:candidate},{id:bodyId});statements.push(env.DB.prepare("UPDATE survey_records SET payload=?,revision=2,updated_at=?,last_operation=? WHERE account=? AND kind='standardSpecies' AND id=?").bind(JSON.stringify(formal),now,uuid(),ACCOUNT,id));
  }
  await env.DB.batch(statements);
}

test("the database enforces the 400-formal-species limit during concurrent approvals",async()=>{
  const env=previewBindings(),a=await setup(env,"Testfungus finalslota"),b=await setup(env,"Testfungus finalslotb");
  await seedFormalSpecies(env,a.point.id,399);
  const count=async()=>Number((await env.DB.prepare("SELECT COUNT(*) AS total FROM survey_records WHERE kind='standardSpecies' AND json_extract(payload,'$.standardStatus')='正式'").bind().first()).total);
  assert.equal(await count(),399);
  const attempts=await Promise.all([send(env,op("standardSpecies",a.species.id,approval(a.species,a.body),{base:a.species.revision})),send(env,op("standardSpecies",b.species.id,approval(b.species,b.body),{base:b.species.revision}))]);
  assert.equal(attempts.filter(answer=>answer.status===200).length,1,JSON.stringify(attempts));for(const answer of attempts.filter(answer=>answer.status!==200))rejected(answer,/400|上限|正式图库|数量/);
  assert.equal(await count(),400);
});

test("historical monitoring photos survive retirement independently from the four-photo standard channel",async()=>{
  const env=previewBindings(),fixture=await setup(env,"Testfungus separatechannel"),visitId=uuid(),observationId=uuid(),at="2026-11-28T00:00:00.000Z";
  // Only isolated historical fixtures bypass the removed mutation endpoint.
  async function historical(kind,id,data){const operation=uuid(),payload=JSON.stringify(data);await env.DB.batch([
    env.DB.prepare("INSERT INTO survey_records(account,kind,id,code_key,revision,payload,created_at,updated_at,last_operation) VALUES(?,?,?,?,?,?,?,?,?)").bind(ACCOUNT,kind,id,data.code.toLowerCase(),1,payload,at,at,operation),
    env.DB.prepare("INSERT INTO survey_events(account,operation,kind,record_id,revision,action,note,changes,correction,actor,occurred_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(ACCOUNT,operation,kind,id,1,"创建","历史隔离测试夹具","{}","{}","历史测试人",at),
    env.DB.prepare("INSERT INTO survey_record_snapshots(account,operation,kind,record_id,before_payload,after_payload,actor,occurred_at) VALUES(?,?,?,?,?,?,?,?)").bind(ACCOUNT,operation,kind,id,null,payload,"历史测试人",at),
  ]);}
  await historical("monitoringVisit",visitId,{code:"L1-01-M01",pointId:fixture.point.id,fungalCode:"L1-01",visitNumber:1,monitoringStatus:"监测中",date:DAY,people:"QA测试人员",files:[]});
  await historical("monitorObservation",observationId,{code:"L1-01-M01-F001",visitId,morphotype:"Morph-QA",bodyCount:1,countMethod:"准确计数",idStatus:"待鉴定",files:[]});
  for(let n=1;n<=18;n++){const image=await upload(env),id=uuid();await historical("monitorPhoto",id,{code:"L1-01-M01-F001-IMG"+String(n).padStart(3,"0"),title:image.file.name,visitId,observationId,sha256:image.sha256,files:[image.file]});}
  const blocked=await send(env,op("monitorPhoto",uuid(),{code:"L1-01-M01-F001-IMG019"}));assert.equal(blocked.status,410);assert.equal(blocked.body.code,"retired-monitoring");
  const counts=await env.DB.prepare("SELECT kind,COUNT(*) AS total FROM survey_records WHERE account=? AND kind IN ('standardPhoto','monitorPhoto') GROUP BY kind").bind(ACCOUNT).all(),byKind=Object.fromEntries(counts.results.map(row=>[row.kind,Number(row.total)]));
  assert.deepEqual(byKind,{monitorPhoto:18,standardPhoto:4});
  const backup=await result(await worker.fetch(apiRequest("backup"),env));assert.equal(backup.status,200);assert.equal(backup.body.records.filter(row=>row.kind==="monitorPhoto").length,18);
});

test("foreign-account records and original files cannot be linked into another account's standard gallery",async()=>{
  const env=previewBindings(),fixture=await setup(env,"Testfungus accountisolation",{photoCount:1}),other="another-standard-qa",id=uuid();
  rejected(await send(env,op("standardBody",id,bodyData(id,fixture.species.id,fixture.point.id)),other),/关联|不存在|找到/);
  const foreignImage=fixture.photos[0].data.files[0],response=await worker.fetch(apiRequest("file/"+foreignImage.id,{account:other}),env);assert.equal(response.status,404);
  const foreignRows=await env.DB.prepare("SELECT COUNT(*) AS total FROM survey_records WHERE account=? AND kind IN ('standardSpecies','standardBody','standardPhoto')").bind(other).first();assert.equal(foreignRows.total,0);
});
