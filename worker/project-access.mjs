export const PROJECT_ACCESS_ROLES=["系统管理员","项目负责人","野外调查人员","调查小组负责人","大型真菌分类专家","微生物实验人员","数据审核人员","科研分析人员","只读访问人员"];
const accessWriterRoles=new Set(PROJECT_ACCESS_ROLES.filter(role=>!["科研分析人员","只读访问人员"].includes(role)));
const accessReviewerRoles=new Set(["系统管理员","项目负责人","大型真菌分类专家","数据审核人员"]);
const accessDatabases=new WeakMap();
const accessActor=value=>typeof value==="string" && value.length>0 && value.length<=200 && !/[\s\u0000-\u001f\u007f]/.test(value);
const accessFailure=(status,error,code="access")=>({status,body:{error,code}});

export async function ensureProjectAccess(db) {
  if(!accessDatabases.has(db))accessDatabases.set(db,(async()=>{
    await db.prepare(`CREATE TABLE IF NOT EXISTS survey_project_members (
      actor TEXT PRIMARY KEY,role TEXT NOT NULL,share_project INTEGER NOT NULL DEFAULT 0 CHECK(share_project IN (0,1)),
      precise_coordinates INTEGER NOT NULL DEFAULT 0 CHECK(precise_coordinates IN (0,1)),
      assigned_by TEXT NOT NULL,assigned_at TEXT NOT NULL,reason TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 1
    )`).bind().run();
    await db.prepare(`CREATE TABLE IF NOT EXISTS survey_project_access_events (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,actor TEXT NOT NULL,target_actor TEXT NOT NULL,action TEXT NOT NULL,
      previous_payload TEXT NOT NULL,new_payload TEXT NOT NULL,occurred_at TEXT NOT NULL
    )`).bind().run();
  })().catch(error=>{accessDatabases.delete(db);throw error;}));
  await accessDatabases.get(db);
}

function projectOwner(env) {
  const value=env?.PROJECT_OWNER_ACCOUNT;
  if(value===undefined || value===null || value==="")return null;
  return accessActor(value)?value:false;
}
const accessViewer=(actor,extra={})=>({actor,account:actor,role:"只读访问人员",canWrite:false,canReview:false,canManage:false,preciseCoordinates:false,shareProject:false,configured:true,...extra});
function projectMember(row) {
  return {actor:row.actor,role:row.role,shareProject:row.share_project===1,preciseCoordinates:row.precise_coordinates===1,assignedBy:row.assigned_by,assignedAt:row.assigned_at,reason:row.reason,revision:row.revision};
}

export async function resolveProjectAccess(db,actor,env={}) {
  if(!accessActor(actor))return accessViewer("",{configurationError:"缺少有效登录身份。"});
  const owner=projectOwner(env);
  if(owner===false)return accessViewer(actor,{configurationError:"项目所有者配置无效，权限按只读处理。"});
  if(owner===null)return {actor,account:actor,role:"系统管理员",canWrite:true,canReview:true,canManage:false,preciseCoordinates:true,shareProject:false,configured:false,legacy:true};
  if(actor===owner)return {actor,account:actor,role:"系统管理员",canWrite:true,canReview:true,canManage:true,preciseCoordinates:true,shareProject:false,configured:true};
  try {
    await ensureProjectAccess(db);
    const row=await db.prepare("SELECT * FROM survey_project_members WHERE actor=?").bind(actor).first();
    if(!row)return accessViewer(actor);
    if(!PROJECT_ACCESS_ROLES.includes(row.role))return accessViewer(actor,{configurationError:"成员角色需由所有者核对。"});
    const member=projectMember(row);
    return {actor,account:member.shareProject?owner:actor,role:member.role,canWrite:accessWriterRoles.has(member.role),canReview:accessReviewerRoles.has(member.role),canManage:false,preciseCoordinates:member.preciseCoordinates,shareProject:member.shareProject,configured:true,assignment:member};
  } catch {return accessViewer(actor,{configurationError:"暂时无法核对成员授权，按本人台账只读处理。"});}
}

async function projectManager(db,access,env) {
  const current=await resolveProjectAccess(db,access?.actor,env);
  return current.canManage && access?.canManage && current.actor===projectOwner(env);
}

export async function listProjectMembers(db,access,env={}) {
  if(!await projectManager(db,access,env))return accessFailure(403,"仅已配置的项目所有者可查看成员授权列表。");
  try {await ensureProjectAccess(db);const result=await db.prepare("SELECT * FROM survey_project_members ORDER BY assigned_at DESC,actor").bind().all();return {status:200,body:{members:result.results.map(projectMember)}};}
  catch{return accessFailure(503,"成员授权存储暂不可用，请稍后重试。","access_storage");}
}

export async function upsertProjectMember(db,access,env,input) {
  if(!await projectManager(db,access,env))return accessFailure(403,"仅项目所有者可明确授予成员角色或共享项目数据。");
  if(!input || typeof input!=="object" || Array.isArray(input) || !accessActor(input.actor) || !PROJECT_ACCESS_ROLES.includes(input.role))return accessFailure(422,"请填写真实登录账号标识，并选择项目九类角色之一。");
  if(input.actor===projectOwner(env))return accessFailure(422,"项目所有者由服务端配置，不能通过成员表改写。");
  if(["shareProject","preciseCoordinates"].some(key=>input[key]!==undefined && typeof input[key]!=="boolean"))return accessFailure(422,"共享项目数据及精确坐标授权须使用明确的勾选值。");
  if(typeof input.reason!=="string" || !input.reason.trim() || input.reason.length>2000)return accessFailure(422,"请填写此次授权的真实依据，最多2000字。");
  const member={actor:input.actor,role:input.role,shareProject:input.shareProject===true,preciseCoordinates:input.preciseCoordinates===true,assignedBy:access.actor,assignedAt:new Date().toISOString(),reason:input.reason.trim()};
  try {
    await ensureProjectAccess(db);const old=await db.prepare("SELECT * FROM survey_project_members WHERE actor=?").bind(member.actor).first();
    if(input.base!==undefined && (!Number.isInteger(input.base) || input.base<0 || input.base!==(old?.revision||0)))return accessFailure(409,"成员授权刚刚变化，请刷新后核对，避免覆盖其他管理操作。","revision");
    const revision=(old?.revision||0)+1;
    await db.batch([
      db.prepare(`INSERT INTO survey_project_members(actor,role,share_project,precise_coordinates,assigned_by,assigned_at,reason,revision)
        VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(actor) DO UPDATE SET role=excluded.role,share_project=excluded.share_project,
        precise_coordinates=excluded.precise_coordinates,assigned_by=excluded.assigned_by,assigned_at=excluded.assigned_at,reason=excluded.reason,revision=excluded.revision`).bind(member.actor,member.role,Number(member.shareProject),Number(member.preciseCoordinates),member.assignedBy,member.assignedAt,member.reason,revision),
      db.prepare("INSERT INTO survey_project_access_events(actor,target_actor,action,previous_payload,new_payload,occurred_at) VALUES(?,?,?,?,?,?)").bind(access.actor,member.actor,old?"更新授权":"创建授权",JSON.stringify(old?projectMember(old):null),JSON.stringify({...member,revision}),member.assignedAt)
    ]);
    return {status:200,body:{member:{...member,revision}}};
  } catch{return accessFailure(503,"成员授权未保存，请稍后重试。","access_storage");}
}

export async function removeProjectMember(db,access,env,input) {
  if(!await projectManager(db,access,env))return accessFailure(403,"仅项目所有者可撤销成员授权。");
  const actor=typeof input==="string"?input:input?.actor;
  if(!accessActor(actor) || actor===projectOwner(env))return accessFailure(422,"不能通过成员表撤销项目所有者。");
  const reason=typeof input==="object"?input.reason:"";
  if(typeof reason!=="string" || !reason.trim() || reason.length>2000)return accessFailure(422,"撤销授权需填写原因，历史调查记录不会删除。");
  try {
    await ensureProjectAccess(db);const prior=await db.prepare("SELECT * FROM survey_project_members WHERE actor=?").bind(actor).first();
    if(!prior)return {status:200,body:{removed:false}};
    if(input.base!==undefined && input.base!==prior.revision)return accessFailure(409,"成员授权刚刚变化，请刷新后核对。","revision");
    const now=new Date().toISOString();await db.batch([
      db.prepare("DELETE FROM survey_project_members WHERE actor=?").bind(actor),
      db.prepare("INSERT INTO survey_project_access_events(actor,target_actor,action,previous_payload,new_payload,occurred_at) VALUES(?,?,?,?,?,?)").bind(access.actor,actor,"撤销授权",JSON.stringify(projectMember(prior)),JSON.stringify({reason:reason.trim()}),now)
    ]);
    return {status:200,body:{removed:true}};
  }catch{return accessFailure(503,"授权撤销未完成，请稍后重试。","access_storage");}
}

export const saveProjectMember=upsertProjectMember;
export const deleteProjectMember=removeProjectMember;

export function fileAccess(access,method="GET") {
  if(!access?.preciseCoordinates)return {allowed:false,status:403,error:"原始附件可能含EXIF精确位置，当前权限不能读取或上传原图；请由所有者明确授权。"};
  if(!["GET","HEAD"].includes(method) && !access.canWrite)return {allowed:false,status:403,error:"当前角色没有附件写入权限。"};
  return {allowed:true,status:200};
}

export function mutationAccess(access,{kind,action,data={}}={}) {
  if(!access?.canWrite)return {allowed:false,status:403,error:"当前角色只可读取已授权的台账。"};
  const review=["审核","同步补正"].includes(action) || ["referenceReview","projectParameter"].includes(kind) || data.standardStatus==="正式" || data.monitoringStatus==="已审核" || data.reviewStatus==="已通过" || data.sampleLifeStatus==="审核合格" || data.photoStatus==="有效";
  if(review && !access.canReview)return {allowed:false,status:403,error:"当前角色没有项目复核或正式确认权限。"};
  if(!access.preciseCoordinates && Object.keys(data).some(key=>(accessCoordinateKeys.has(key.toLowerCase()) || /segments|coordinates|geometry|geojson/i.test(key)) && data[key]!==undefined && data[key]!==null && data[key]!==""))return {allowed:false,status:403,error:"本次记录含精确位置字段，不能将降精度概览写回原始调查记录。"};
  return {allowed:true,status:200};
}

const accessCoordinateKeys=new Set(["lat","lng","latitude","longitude","pointlat","pointlng","photolat","photolng","observationlat","observationlng","decimallatitude","decimallongitude","gpslatitude","gpslongitude"]);
const accessHiddenSourceKeys=new Set(["exif","rawexif","originalmetadata","rawgps","rawhistory","sourcedata","sourcecoordinates"]);
const accessRound=value=>Number.isFinite(value)?Math.round((value+Number.EPSILON)*100)/100:value;
function accessGeometry(value) {
  if(!Array.isArray(value))return value;
  if(value.length>=2 && value.slice(0,2).every(Number.isFinite))return value.map((item,index)=>index<2?accessRound(item):item);
  return value.map(accessGeometry);
}
export function readPayload(payload,access) {
  if(access?.preciseCoordinates)return structuredClone(payload);
  function redact(value,key="") {
    if(value===null || value===undefined)return value;
    const normalized=key.toLowerCase();
    if(typeof value==="string" && /geojson/.test(normalized)) {try{return redact(JSON.parse(value));}catch{return "原始空间内容需精确位置权限";}}
    if(accessCoordinateKeys.has(normalized)) {
      if(typeof value==="number")return accessRound(value);
      if(typeof value==="string" && /^-?\d+(?:\.\d+)?$/.test(value))return Number(value).toFixed(2);
      return null;
    }
    if(normalized==="coordinates")return Array.isArray(value)?accessGeometry(value):"原始空间内容需精确位置权限";
    if(normalized==="segments" && Array.isArray(value))return value.map(segment=>Array.isArray(segment)?segment.map(point=>Array.isArray(point)?point.map((v,index)=>index<2?accessRound(v):v):point):segment);
    if(Array.isArray(value))return value.map(item=>redact(item));
    if(typeof value==="string" && (/(?:WGS\s*84|GPS|经度|纬度|经纬度)[\s\S]*[-+]?\d{1,3}\.\d{3,}/i.test(value) || /[-+]?\d{1,3}\.\d{3,}\s*[,，;；/]\s*[-+]?\d{1,3}\.\d{3,}/.test(value)))return "含精确位置格式的原始文本需授权显示";
    if(typeof value!=="object")return value;
    return Object.fromEntries(Object.entries(value).filter(([field])=>!accessHiddenSourceKeys.has(field.toLowerCase())).map(([field,item])=>[field,field==="files"&&Array.isArray(item)?item.map(file=>({id:file.id,type:file.type,size:file.size,name:"原始附件（需精确位置权限）"})):redact(item,field)]));
  }
  return redact(payload);
}
