import assert from "node:assert/strict";
import test from "node:test";
import { previewBindings } from "./preview.mjs";
import { PROJECT_ACCESS_ROLES, fileAccess, listProjectMembers, mutationAccess, readPayload, removeProjectMember, resolveProjectAccess, upsertProjectMember } from "../worker/project-access.mjs";
import { createAccessController, renderAccessPage } from "../public/field/project-access.mjs";

const settings={PROJECT_OWNER_ACCOUNT:"configured-owner-qa"};
const owner=(db)=>resolveProjectAccess(db,settings.PROJECT_OWNER_ACCOUNT,settings);
const grant=(actor,role="只读访问人员",extra={})=>({actor,role,shareProject:false,preciseCoordinates:false,reason:"隔离测试中的明确最小授权依据",...extra});

test("legacy compatibility preserves own-account operations without bootstrapping any sharing manager",async()=>{
  const {DB}=previewBindings(),access=await resolveProjectAccess(DB,"legacy-researcher",{});
  assert.equal(access.account,"legacy-researcher");assert.equal(access.canWrite,true);assert.equal(access.canReview,true);assert.equal(access.preciseCoordinates,true);assert.equal(access.canManage,false);assert.equal(access.shareProject,false);assert.equal(access.legacy,true);
  assert.equal((await upsertProjectMember(DB,access,{},grant("someone"))).status,403);
});

test("only the verified configured owner initially manages access; a new signed-in viewer sees own namespace",async()=>{
  const {DB}=previewBindings(),admin=await owner(DB),viewer=await resolveProjectAccess(DB,"existing-platform-viewer",settings);
  assert.equal(admin.actor,settings.PROJECT_OWNER_ACCOUNT);assert.equal(admin.account,settings.PROJECT_OWNER_ACCOUNT);assert.equal(admin.role,"系统管理员");assert.equal(admin.canManage,true);assert.equal(admin.canWrite,true);assert.equal(admin.preciseCoordinates,true);
  assert.equal(viewer.account,"existing-platform-viewer");assert.equal(viewer.role,"只读访问人员");assert.equal(viewer.canWrite,false);assert.equal(viewer.canReview,false);assert.equal(viewer.canManage,false);assert.equal(viewer.preciseCoordinates,false);assert.equal(viewer.shareProject,false);
  assert.deepEqual((await listProjectMembers(DB,admin,settings)).body.members,[]);
});

test("nine roles do not automatically grant project sharing, precision or membership management",async()=>{
  const {DB}=previewBindings(),admin=await owner(DB);assert.equal(PROJECT_ACCESS_ROLES.length,9);
  for(let index=0;index<PROJECT_ACCESS_ROLES.length;index++) {
    const actor="role-qa-"+index,role=PROJECT_ACCESS_ROLES[index],saved=await upsertProjectMember(DB,admin,settings,grant(actor,role));assert.equal(saved.status,200);
    const access=await resolveProjectAccess(DB,actor,settings);assert.equal(access.account,actor);assert.equal(access.shareProject,false);assert.equal(access.preciseCoordinates,false);assert.equal(access.canManage,false);
    assert.equal(access.canWrite,!["科研分析人员","只读访问人员"].includes(role));assert.equal(access.canReview,["系统管理员","项目负责人","大型真菌分类专家","数据审核人员"].includes(role));
  }
});

test("project sharing and precision require separate explicit booleans, not role assumptions or truthy strings",async()=>{
  const {DB}=previewBindings(),admin=await owner(DB);
  assert.equal((await upsertProjectMember(DB,admin,settings,{actor:"field-qa",role:"野外调查人员",reason:"未勾选共享和精确位置"})).status,200);
  let access=await resolveProjectAccess(DB,"field-qa",settings);assert.equal(access.account,"field-qa");assert.equal(access.preciseCoordinates,false);
  assert.equal((await upsertProjectMember(DB,admin,settings,grant("field-qa","野外调查人员",{shareProject:true,base:1}))).status,200);
  access=await resolveProjectAccess(DB,"field-qa",settings);assert.equal(access.account,settings.PROJECT_OWNER_ACCOUNT);assert.equal(access.preciseCoordinates,false);assert.equal(fileAccess(access).status,403);
  assert.equal((await upsertProjectMember(DB,admin,settings,grant("field-qa","野外调查人员",{shareProject:true,preciseCoordinates:true,base:2}))).status,200);
  access=await resolveProjectAccess(DB,"field-qa",settings);assert.equal(fileAccess(access).allowed,true);assert.equal(access.preciseCoordinates,true);
  assert.equal((await upsertProjectMember(DB,admin,settings,grant("not-boolean","野外调查人员",{shareProject:"true"}))).status,422);
  assert.equal((await resolveProjectAccess(DB,"not-boolean",settings)).account,"not-boolean");
});

test("viewer self-escalation and forged management claims cannot create permissions",async()=>{
  const {DB}=previewBindings(),viewer=await resolveProjectAccess(DB,"self-qa",settings),forged={...viewer,role:"系统管理员",canManage:true,canWrite:true};
  assert.equal((await upsertProjectMember(DB,viewer,settings,grant(viewer.actor,"系统管理员",{shareProject:true,preciseCoordinates:true}))).status,403);
  assert.equal((await upsertProjectMember(DB,forged,settings,grant(viewer.actor,"系统管理员",{shareProject:true}))).status,403);
  assert.equal((await listProjectMembers(DB,viewer,settings)).status,403);assert.equal((await removeProjectMember(DB,viewer,settings,{actor:settings.PROJECT_OWNER_ACCOUNT,reason:"伪造撤销"})).status,403);
  assert.equal((await resolveProjectAccess(DB,viewer.actor,settings)).canManage,false);
});

test("owner identity stays server-defined and invalid configuration fails closed",async()=>{
  const {DB}=previewBindings(),admin=await owner(DB);
  assert.equal((await upsertProjectMember(DB,admin,settings,grant(settings.PROJECT_OWNER_ACCOUNT,"只读访问人员"))).status,422);
  assert.equal((await removeProjectMember(DB,admin,settings,{actor:settings.PROJECT_OWNER_ACCOUNT,reason:"不能移除所有者"})).status,422);
  const broken=await resolveProjectAccess(DB,"someone",{PROJECT_OWNER_ACCOUNT:"invalid owner with whitespace"});assert.equal(broken.canWrite,false);assert.equal(broken.canManage,false);assert.equal(broken.preciseCoordinates,false);assert.ok(broken.configurationError);
  const anonymous=await resolveProjectAccess(DB,"",settings);assert.equal(anonymous.canWrite,false);assert.equal(anonymous.account,"");
});

test("grant changes and revocation keep a complete audit trail and never delete research records",async()=>{
  const {DB}=previewBindings(),admin=await owner(DB),recordId=crypto.randomUUID(),now=new Date().toISOString();
  await DB.prepare("INSERT INTO survey_records(account,kind,id,code_key,revision,payload,created_at,updated_at,last_operation) VALUES(?,?,?,?,?,?,?,?,?)").bind(settings.PROJECT_OWNER_ACCOUNT,"point",recordId,"retained",1,JSON.stringify({code:"retained",lat:27.123456,lng:117.987654}),now,now,crypto.randomUUID()).run();
  assert.equal((await upsertProjectMember(DB,admin,settings,grant("member-qa","野外调查人员",{shareProject:true,preciseCoordinates:true,assignedBy:"forged-source"}))).status,200);
  const first=(await listProjectMembers(DB,admin,settings)).body.members[0];assert.equal(first.assignedBy,admin.actor);assert.equal(first.revision,1);
  assert.equal((await upsertProjectMember(DB,admin,settings,grant("member-qa","只读访问人员",{base:0}))).status,409);
  assert.equal((await upsertProjectMember(DB,admin,settings,grant("member-qa","只读访问人员",{base:1}))).status,200);
  assert.equal((await removeProjectMember(DB,admin,settings,{actor:"member-qa",base:2,reason:"实际工作结束，撤销共享"})).status,200);
  assert.equal((await resolveProjectAccess(DB,"member-qa",settings)).account,"member-qa");
  const audit=await DB.prepare("SELECT * FROM survey_project_access_events WHERE target_actor=? ORDER BY seq").bind("member-qa").all();assert.deepEqual(audit.results.map(row=>row.action),["创建授权","更新授权","撤销授权"]);
  assert.equal(JSON.parse(audit.results[1].previous_payload).shareProject,true);assert.equal(JSON.parse(audit.results[1].new_payload).shareProject,false);
  const retained=await DB.prepare("SELECT payload FROM survey_records WHERE id=?").bind(recordId).first();assert.equal(JSON.parse(retained.payload).lat,27.123456);
});

test("coarse payloads round structured positions without mutating original coordinates or laboratory precision",()=>{
  const original={lat:27.123456,lng:117.987654,photoLat:27.765432,photoLng:117.123456,pointLat:null,ph:6.123456,notes:"pH为6.123456，原始测定精度保留",geometry:{type:"Point",coordinates:[117.123456,27.765432,700]},segments:[[[27.123456,117.987654,711,"2026-11-28T01:00:00Z",3]]],sourceData:{lat:"27.123456"},exif:{GPSLatitude:27.123456},files:[{id:"original-file",name:"27.123456_117.987654.jpg",type:"image/jpeg",size:100}]},before=structuredClone(original);
  const coarse=readPayload(original,{preciseCoordinates:false});assert.equal(coarse.lat,27.12);assert.equal(coarse.lng,117.99);assert.equal(coarse.photoLat,27.77);assert.equal(coarse.photoLng,117.12);assert.equal(coarse.pointLat,null);assert.equal(coarse.ph,6.123456);assert.equal(coarse.notes,original.notes);
  assert.deepEqual(coarse.geometry.coordinates,[117.12,27.77,700]);assert.deepEqual(coarse.segments[0][0].slice(0,2),[27.12,117.99]);assert.equal(coarse.exif,undefined);assert.equal(coarse.sourceData,undefined);assert.doesNotMatch(coarse.files[0].name,/27\.123456/);assert.deepEqual(original,before);
  const precise=readPayload(original,{preciseCoordinates:true});assert.deepEqual(precise,original);assert.notEqual(precise,original);
  const embedded=readPayload({boundaryGeoJSON:'{"type":"Point","coordinates":[117.123456,27.765432]}',notes:"实际GPS：27.123456，117.987654"},{preciseCoordinates:false});assert.deepEqual(embedded.boundaryGeoJSON.coordinates,[117.12,27.77]);assert.doesNotMatch(embedded.notes,/27\.123456/);
});

test("coarse original-file access and coordinate writeback are blocked; review remains role-scoped",()=>{
  const field={canWrite:true,canReview:false,preciseCoordinates:false},viewer={canWrite:false,canReview:false,preciseCoordinates:true};
  assert.equal(fileAccess(field,"GET").allowed,false);assert.equal(fileAccess(field,"PUT").allowed,false);assert.equal(fileAccess(viewer,"GET").allowed,true);assert.equal(fileAccess(viewer,"PUT").allowed,false);
  assert.equal(mutationAccess(viewer,{kind:"point",data:{notes:"不能写"}}).allowed,false);
  assert.equal(mutationAccess(field,{kind:"point",data:{lat:27.12,lng:117.99}}).allowed,false);assert.equal(mutationAccess(field,{kind:"monitoringVisit",data:{geometry:{type:"Point",coordinates:[117.12,27.12]}}}).allowed,false);
  assert.equal(mutationAccess(field,{kind:"sample",data:{notes:"真实非空间信息"}}).allowed,true);assert.equal(mutationAccess(field,{kind:"sample",data:{reviewStatus:"已通过"}}).allowed,false);
  assert.equal(mutationAccess({canWrite:true,canReview:true,preciseCoordinates:true},{kind:"sample",data:{reviewStatus:"已通过"}}).allowed,true);
});

test("access UI defaults new grants to readonly with both sensitive scopes unchecked",()=>{
  const old=globalThis.document;let html="";
  globalThis.document={addEventListener(){}};
  try{const controller=createAccessController({modal(_title,markup){html=markup;},api:async()=>({})});controller.openMember();assert.match(html,/<option value="只读访问人员" selected>/);assert.doesNotMatch(html,/name="shareProject" type="checkbox" checked/);assert.doesNotMatch(html,/name="preciseCoordinates" type="checkbox" checked/);}finally{if(old===undefined)delete globalThis.document;else globalThis.document=old;}
  const page=renderAccessPage({access:{actor:"viewer",role:"只读访问人员",account:"viewer",canWrite:false,canManage:false,preciseCoordinates:false,shareProject:false}});assert.doesNotMatch(page,/data-action="access-add"/);assert.match(page,/本账号自己的台账/);
});
