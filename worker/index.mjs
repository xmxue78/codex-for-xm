import { WEATHER_FIELDS, validateWeatherRecord } from "../public/field/weather-schema.mjs";
import { ensurePlanUpdateBackup } from "./plan-update.mjs";
import { ensureWeatherDatabase, photoClimate, weatherRoute } from "./weather.mjs";
import { ACTIONS, FIELDS, RELATIONS, relationsFor, UUID, UNKNOWN, CODE_LABELS, UNIQUE_CODE_KINDS, FILE_LIMIT, fileType, known, validateData, validateFieldCollection, diffRecord } from "../public/field/model.mjs";
import { INSTRUMENT_FIELDS } from "../public/field/instrument-schema.mjs";
import { GPS_FIELDS } from "../public/field/gps-waypoints-schema.mjs";
import { validateSoilColorPhoto } from "../public/field/soil-color-schema.mjs";
import { validateProjectParameterData } from "../public/field/project-parameters-schema.mjs";
import { MONITORING_FIELDS } from "../public/field/monitoring-schema.mjs";
import { ASSETS } from "./assets.mjs";
import { readReferenceLibrary, validReferenceReview } from "./reference-library.mjs";
import { reserveLabels, ensureLabelRange, ensureFormalLabelRange, assignLabelTeamRange, lookupLabel, suggestConsecutiveLabels, exportLabelBackup, readLabels, labelForSample, bindSampleLabel } from "./labels.mjs";
import { prepareStandardMutation, standardStorageError } from "./standard-gallery.mjs";
import { lookupAttachment, storeAttachment } from "./files.mjs";
import { ensureAuditSnapshots, auditSnapshotStatement, readRecordHistory, exportAccountBackup } from "./audit.mjs";
import { ensureBusinessConstraints, prepareBusinessMutation, businessStorageError } from "./business-codes.mjs";

const API = "/api/field";
const SECURITY = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "geolocation=(), camera=(self), microphone=(), accelerometer=(self), gyroscope=(self), magnetometer=(self)"
};

class ResponseError extends Error {
  constructor(status, message, code = "invalid", details = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function json(value, status = 200) {
  return Response.json(value, { status, headers: { ...SECURITY, "cache-control": "no-store" } });
}

function requireAccount(request) {
  const account = request.headers.get("oai-authenticated-user-id");
  if (!account) throw new ResponseError(401, "请登录后同步数据。", "auth");
  const expected = request.headers.get("x-survey-account");
  if (expected && expected !== account) throw new ResponseError(401, "登录账号已改变，请重新打开工作台。", "account");
  if (request.method !== "GET") {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) throw new ResponseError(403, "来源校验失败。");
    if (expected !== account) throw new ResponseError(403, "请刷新后重试。");
  }
  return account;
}
function sessionActor(request) {
  let actor=request.headers.get("oai-authenticated-user-full-name")||"";
  if(request.headers.get("oai-authenticated-user-full-name-encoding")==="percent-encoded-utf-8")try{actor=decodeURIComponent(actor);}catch{actor="";}
  return actor.trim().slice(0,160);
}

function rowRecord(row, source = "payload") {
  if (!row) return null;
  return { id: row.record_id ?? row.id, kind: row.kind, revision: row.record_revision ?? row.revision, updatedAt: row.updated_at, createdAt: row.created_at, data: JSON.parse(row[source]) };
}

async function findRecord(db, account, kind, id) {
  return db.prepare("SELECT * FROM survey_records WHERE account=? AND kind=? AND id=?").bind(account, kind, id).first();
}

async function pull(db, account, after) {
  const page = await db.prepare(`
    SELECT e.seq, e.operation, e.kind, e.record_id, e.revision, e.action, e.note, e.actor, e.occurred_at, e.changes, e.correction,
           r.revision AS record_revision, r.payload, r.created_at, r.updated_at
    FROM survey_events e JOIN survey_records r
      ON r.account=e.account AND r.kind=e.kind AND r.id=e.record_id
    WHERE e.account=? AND e.seq>?
    ORDER BY e.seq LIMIT 40
  `).bind(account, after).all();
  const rows = page.results;
  const records = new Map();
  const events = rows.map(row => {
    records.set(row.kind + ":" + row.record_id, rowRecord(row));
    return { seq: row.seq, operation: row.operation, kind: row.kind, id: row.record_id, revision: row.revision, action: row.action, note: row.note, actor: row.actor, at: row.occurred_at, changes: JSON.parse(row.changes), correction: JSON.parse(row.correction) };
  });
  return json({ records: [...records.values()], events, cursor: rows.at(-1)?.seq ?? after, more: rows.length === 40 });
}

async function mutate(request, env, account) {
  const body = await request.text();
  if (body.length > 820000) throw new ResponseError(413, "记录过大，请缩短内容或拆分轨迹。");
  let op;
  try { op = JSON.parse(body); } catch { throw new ResponseError(400, "记录格式无效。"); }
  if (!op || !UUID.test(op.operation) || !UUID.test(op.id) || !Object.hasOwn(FIELDS, op.kind) || !Number.isInteger(op.base) || op.base < 0 || !ACTIONS.includes(op.action)) throw new ResponseError(400, "记录标识或版本无效。");
  const db = env.DB;
  await ensurePlanUpdateBackup(db);
  if(Object.hasOwn(WEATHER_FIELDS,op.kind))await ensureWeatherDatabase(db);
  const prior = await db.prepare("SELECT kind, record_id FROM survey_events WHERE account=? AND operation=?").bind(account, op.operation).first();
  if (prior) {
    if (prior.kind !== op.kind || prior.record_id !== op.id) throw new ResponseError(409, "同步操作标识已使用。");
    return json({ record: rowRecord(await findRecord(db, account, op.kind, op.id)) });
  }
  if (Object.hasOwn(MONITORING_FIELDS,op.kind)) throw new ResponseError(410, "此监测功能已从本站移除，原记录保留。", "retired-monitoring");
  const previous = await findRecord(db, account, op.kind, op.id);
  if ((previous?.revision ?? 0) !== op.base) throw new ResponseError(409, "该记录已在其他设备更新，请核对两个版本。", "revision", { record: rowRecord(previous) });
  let data;
  try { data = validateData(op.kind, op.data, previous?JSON.parse(previous.payload):null); } catch (error) { throw new ResponseError(422, error.message); }
  if (op.kind==="referenceReview" && !validReferenceReview(data)) throw new ResponseError(422, "参照资料版本已改变，请刷新参照库后重新核对。", "reference");
  const note = typeof op.note === "string" ? op.note.trim() : "";
  if (note.length > 2000 || (["补正","同步补正"].includes(op.action) && !known(note))) throw new ResponseError(422, "补正需要填写原因，最多 2000 字。");
  const standard=await prepareStandardMutation(db,account,op,data,previous);
  if(standard.error)throw new ResponseError(422,standard.error,"standard");
  data=standard.data;
  const business=await prepareBusinessMutation(db,account,op,data,previous);
  if(business.error)throw new ResponseError(422,business.error,"business");
  data=business.data;
  if (op.kind==="projectParameter") {
    try {validateProjectParameterData(data,previous?JSON.parse(previous.payload):null);} catch(error){throw new ResponseError(422,error.message,"parameters");}
  }

  if(Object.hasOwn(WEATHER_FIELDS,op.kind)){const ids=[["point",data.pointId],["weatherRequest",data.requestId],[data.targetKind,data.targetId]].filter(([k,id])=>k&&id),rows=[];for(const [kind,id]of ids){const row=await findRecord(db,account,kind,id);if(row)rows.push(rowRecord(row));}try{validateWeatherRecord(op.kind,data,rows,{previous:previous?JSON.parse(previous.payload):null});}catch(error){throw new ResponseError(422,error.message,"weather");}}
  let sampleLabel;
  if (op.kind==="sample") {
    const assigned=await labelForSample(db,account,op.id,data,previous);
    if (assigned.error) throw new ResponseError(422,assigned.error,"label");
    sampleLabel=assigned.label;data=assigned.data;
  }
  const links = Object.entries(relationsFor(op.kind)).filter(([key]) => data[key]).map(([key, kind]) => [kind, data[key]]);
  if (data.targetId) links.push([data.targetKind, data.targetId]);
  if (links.some(([kind,id]) => kind === op.kind && id === op.id)) throw new ResponseError(422, "不能关联本条记录。", "link");
  for (const [kind, id] of links) {
    if (!await findRecord(db, account, kind, id)) throw new ResponseError(422, "关联记录尚未同步，请先核对和同步对应记录。", "link");
  }
  if(op.kind==="sample"&&data.soilColorPhotoId){
    const photos=await db.prepare("SELECT * FROM survey_records WHERE account=? AND kind='fieldPhoto' AND EXISTS (SELECT 1 FROM json_each(payload,'$.files') AS file WHERE json_extract(file.value,'$.id')=?) LIMIT 2").bind(account,data.soilColorPhotoId).all();
    try{validateSoilColorPhoto(data,photos.results.map(row=>rowRecord(row)),{id:op.id});}catch(error){throw new ResponseError(422,error.message,"soil-color");}
  }
  if(Object.hasOwn(INSTRUMENT_FIELDS,op.kind)||Object.hasOwn(GPS_FIELDS,op.kind)) {
    await ensureBusinessConstraints(db);
    const records=[];
    for(const [kind,id] of links){const row=await findRecord(db,account,kind,id);if(row)records.push(rowRecord(row));}
    if(op.kind==="instrumentReading"){
      const readings=await db.prepare("SELECT * FROM survey_records WHERE account=? AND kind='instrumentReading' AND json_extract(payload,'$.batchId')=?").bind(account,data.batchId).all();records.push(...readings.results.map(row=>rowRecord(row)));
    }
    if(op.kind==="gpsImportBatch"||op.kind==="gpsWaypoint"){
      const siblings=await db.prepare("SELECT * FROM survey_records WHERE account=? AND kind=? AND "+(op.kind==="gpsImportBatch"?"json_extract(payload,'$.sourceFileHash')=?":"json_extract(payload,'$.importBatchId')=?")).bind(account,op.kind,op.kind==="gpsImportBatch"?data.sourceFileHash:data.importBatchId).all();records.push(...siblings.results.map(row=>rowRecord(row)));
      if(op.kind==="gpsWaypoint"&&previous&&JSON.parse(previous.payload).pointId!==data.pointId){
        const dependent=await db.prepare("SELECT id FROM survey_records WHERE account=? AND kind IN ('samplingEvent','sample') AND json_extract(payload,'$.gpsWaypointId')=? AND coalesce(json_extract(payload,'$.pointId'),'')!=? LIMIT 1").bind(account,op.id,data.pointId).first();
        if(dependent)throw new ResponseError(422,"此GPS航点已被其他位点的采样记录引用，请先核对原关联，不能直接改挂。","gps");
      }
    }
    try{validateFieldCollection(op.kind,data,records,{id:op.id,previous:previous?JSON.parse(previous.payload):null});}catch(error){throw new ResponseError(422,error.message,Object.hasOwn(GPS_FIELDS,op.kind)?"gps":"instrument");}
  }
  if (data.files?.length) {
    if (!env.BUCKET) throw new ResponseError(503, "附件存储暂不可用。", "storage");
    const files = await Promise.all(data.files.map(file => lookupAttachment(env,account,file.id)));
    if (files.some((file,i) => !file || file.size !== data.files[i].size || file.httpMetadata.contentType !== data.files[i].type || file.customMetadata?.name&&file.customMetadata.name!==data.files[i].name)) throw new ResponseError(422, "部分附件尚未上传或原始信息不一致，请重试同步。", "attachment");
    if (["monitorPhoto","standardPhoto","fieldPhoto"].includes(op.kind) && files[0].customMetadata?.sha256!==data.sha256.toLowerCase()) throw new ResponseError(422,"照片校验码与服务器原文件不一致，请重新选择原图上传。","attachment");
    if(op.kind==="gpsImportBatch"||op.kind==="weatherStation"||op.kind==="measurementBatch"&&data.sourceMode==="文件导入"){
      const source=data.files.findIndex(file=>file.name===data.sourceFileName);
      if(source<0||files[source].customMetadata?.sha256!==data.sourceFileHash)throw new ResponseError(422,"导入来源文件SHA-256与服务器原件不一致。","attachment");
    }
  }
  const code = UNIQUE_CODE_KINDS.includes(op.kind) && known(data.code) ? data.code.normalize("NFKC").toLowerCase() : null;
  const now = new Date().toISOString();
  let actor = request.headers.get("oai-authenticated-user-full-name") || "";
  if (request.headers.get("oai-authenticated-user-full-name-encoding") === "percent-encoded-utf-8") {
    try { actor = decodeURIComponent(actor); } catch { actor = ""; }
  }
  actor = actor.trim().slice(0, 160) || "登录用户";
  const old = previous ? JSON.parse(previous.payload) : {};
  const { changes, correction } = diffRecord(old,data,["补正","同步补正"].includes(op.action));
  await ensureAuditSnapshots(db);
  try {
    await db.batch([
      ...(sampleLabel?[bindSampleLabel(db,account,op.id,sampleLabel)]:[]),
      db.prepare(`
        INSERT INTO survey_records (account,kind,id,code_key,revision,payload,created_at,updated_at,last_operation)
        VALUES (?,?,?,?,?,?,?,?,?)
        ON CONFLICT(account,kind,id) DO UPDATE SET code_key=excluded.code_key, revision=excluded.revision,
          payload=excluded.payload, updated_at=excluded.updated_at, last_operation=excluded.last_operation
        WHERE survey_records.revision=?
      `).bind(account,op.kind,op.id,code,op.base + 1,JSON.stringify(data),now,now,op.operation,op.base),
      db.prepare(`
        INSERT OR IGNORE INTO survey_events (account,operation,kind,record_id,revision,action,note,changes,correction,actor,occurred_at)
        SELECT account,last_operation,kind,id,revision,?,?,?,?,?,updated_at FROM survey_records
        WHERE account=? AND kind=? AND id=? AND last_operation=?
      `).bind(op.action,note,JSON.stringify(changes),JSON.stringify(correction),actor,account,op.kind,op.id,op.operation),
      auditSnapshotStatement(db,{account,operation:op.operation,kind:op.kind,id:op.id,before:previous?old:null,after:data,actor,at:now}),
      ...standard.statements,
    ]);
  } catch (error) {
    const standardError=standardStorageError(error);if(standardError)throw new ResponseError(409,standardError,"standard");
    const businessError=businessStorageError(error);if(businessError)throw new ResponseError(409,businessError,"business");
    if (/label_binding_invalid/.test(String(error))) throw new ResponseError(409,"标签刚刚绑定到其他样品，请核对后选择未用标签。","label");
    if (/unique constraint|constraint_unique/i.test(String(error))) throw new ResponseError(409, CODE_LABELS[op.kind] + "已存在，请核对编号。", "duplicate");
    throw error;
  }
  const saved = await db.prepare("SELECT operation FROM survey_events WHERE account=? AND operation=?").bind(account, op.operation).first();
  const record = rowRecord(await findRecord(db, account, op.kind, op.id));
  if (!saved) throw new ResponseError(409, "该记录已在其他设备更新，请核对两个版本。", "revision", { record });
  return json({ record });
}

async function attachment(request, env, account, id) {
  if (!UUID.test(id)) throw new ResponseError(404, "附件未找到。");
  if (!env.BUCKET) throw new ResponseError(503, "附件存储暂不可用。", "storage");
  if (request.method === "PUT") {
    let name;
    try { name = decodeURIComponent(request.headers.get("x-file-name") || ""); } catch { throw new ResponseError(400, "附件名称无效。"); }
    const type = fileType(name);
    const expectedSize = Number(request.headers.get("x-file-size"));
    const expectedHash=request.headers.get("x-file-sha256")||"";
    if(expectedHash&&!/^[a-f0-9]{64}$/.test(expectedHash))throw new ResponseError(422,"附件SHA-256格式无效。","attachment");
    if (name.length > 230 || !type || !Number.isInteger(expectedSize) || expectedSize < 1 || expectedSize > FILE_LIMIT) throw new ResponseError(422, "附件格式或大小无效。");
    const existing = await lookupAttachment(env,account,id);
    if (existing) {
      if (existing.size === expectedSize && existing.customMetadata?.name === name) {
        let sha256=existing.customMetadata?.sha256;
        if(!sha256){const original=await lookupAttachment(env,account,id,true),bytes=await new Response(original.body).arrayBuffer();sha256=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),n=>n.toString(16).padStart(2,"0")).join("");}
        if(expectedHash&&sha256!==expectedHash)throw new ResponseError(409,"附件标识已绑定不同原件；本机文件与队列须保留待核对。","attachment");
        return json({id,sha256});
      }
      throw new ResponseError(409, "附件标识已使用。");
    }
    const size = Number(request.headers.get("content-length"));
    if (size && size !== expectedSize) throw new ResponseError(422, "附件大小与记录不一致。");
    const bytes = await request.arrayBuffer();
    if (bytes.byteLength !== expectedSize) throw new ResponseError(422, "附件大小与记录不一致。");
    if(expectedHash){const actual=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),n=>n.toString(16).padStart(2,"0")).join("");if(actual!==expectedHash)throw new ResponseError(422,"附件传输校验失败，请重试原文件。","attachment");}
    const stored=await storeAttachment(env,account,id,bytes,name,type);
    if(stored.error)throw new ResponseError(409,stored.error,"attachment");
    return json(stored);
  }
  const object = await lookupAttachment(env,account,id,true);
  if (!object) throw new ResponseError(404, "附件未找到。");
  const type = object.httpMetadata?.contentType || "application/octet-stream";
  const name = encodeURIComponent(object.customMetadata?.name || "attachment").replace(/'/g,"%27");
  const safeImage = /^image\/(jpeg|png|webp|gif)$/.test(type);
  return new Response(object.body, {
    headers: {
      ...SECURITY,
      "content-type": type,
      "content-disposition": (safeImage ? "inline" : "attachment") + "; filename*=UTF-8''" + name,
      "content-security-policy": "default-src 'none'; sandbox",
      "cache-control": "private, no-store"
    }
  });
}

function asset(path, method) {
  const key = path === "/" ? "/field/index.html" : path;
  const item = Object.hasOwn(ASSETS, key) ? ASSETS[key] : null;
  if (!item || !["GET","HEAD"].includes(method)) return new Response("页面不存在", { status: 404 });
  const [type, bytes] = item;
  return new Response(method === "HEAD" ? null : Uint8Array.from(atob(bytes), c => c.charCodeAt(0)), {
    headers: {
      ...SECURITY, "content-type": type, "cache-control": ["/field/index.html","/field-sw.js","/field-release.json","/update.html"].includes(key)?"no-store":"no-cache",
      "content-security-policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data: https://tile.openstreetmap.org https://inaturalist-open-data.s3.amazonaws.com; connect-src 'self'; frame-src https://www.forestry.gov.cn; object-src 'none'; base-uri 'none'; form-action 'self'; worker-src 'self'",
      ...(key === "/field-sw.js" ? { "service-worker-allowed": "/" } : {})
    }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // Additive installation snapshots the original tables before the new UI is
    // used. A migration failure must not take existing sampling pages offline.
    if(url.pathname==="/"&&env.DB)try{await ensurePlanUpdateBackup(env.DB);await ensureWeatherDatabase(env.DB);}catch(error){console.error("Field preparation deferred",error?.name);}
    if (!url.pathname.startsWith(API + "/")) return asset(url.pathname, request.method);
    try {
      const account = requireAccount(request);
      if (request.method === "GET" && url.pathname === API + "/session") return json({ account,actor:sessionActor(request) });
      if (!env.DB) throw new ResponseError(503, "云端数据存储暂不可用。", "storage");
      if(request.method==="GET"&&url.pathname===API+"/weather/photo")return json(await photoClimate(url,env));
      if(url.pathname.startsWith(API+"/weather/")){const result=await weatherRoute(request,env,account);return json(result.body,result.status);}
      if (request.method === "GET" && url.pathname === API + "/reference-library") return json(await readReferenceLibrary(env.DB));
      if (request.method === "GET" && url.pathname === API + "/history") {
        const kind=url.searchParams.get("kind"),id=url.searchParams.get("id"),after=Number(url.searchParams.get("after")||0),limit=Number(url.searchParams.get("limit")||50);
        if(!Object.hasOwn(FIELDS,kind)||!UUID.test(id||"")||!Number.isSafeInteger(after)||after<0||!Number.isInteger(limit)||limit<1||limit>50)throw new ResponseError(422,"历史记录查询范围无效。");
        return json(await readRecordHistory(env.DB,account,kind,id,after,limit));
      }
      if (request.method === "GET" && url.pathname === API + "/backup") return json(await exportAccountBackup(env.DB,account));
      if (request.method === "GET" && url.pathname === API + "/labels") {
        const result=await readLabels(env.DB,account,url);return json(result,result.status);
      }
      if(request.method==="GET"&&url.pathname===API+"/labels/backup")return json(await exportLabelBackup(env.DB,account));
      if(request.method==="GET"&&url.pathname===API+"/labels/lookup"){const result=await lookupLabel(env.DB,account,Object.fromEntries(url.searchParams));return json(result,result.status);}
      if(request.method==="GET"&&url.pathname===API+"/labels/suggest"){const result=await suggestConsecutiveLabels(env.DB,account,Object.fromEntries(url.searchParams));return json(result,result.status);}
      if(request.method==="POST"&&[API+"/labels/formal-range",API+"/labels/teams"].includes(url.pathname)){
        let body;try{body=await request.json();}catch{throw new ResponseError(400,"标签政策请求格式无效。");}
        body={...body,actor:sessionActor(request)};
        const result=await (url.pathname.endsWith("formal-range")?ensureFormalLabelRange:assignLabelTeamRange)(env.DB,account,body);return json(result,result.status);
      }
      if (request.method === "POST" && url.pathname === API + "/labels/reserve") {
        let body;try {body=await request.json();} catch {throw new ResponseError(400,"标签预分配请求格式无效。");}
        const result=await reserveLabels(env.DB,account,body);return json(result,result.status);
      }
      if (request.method === "POST" && url.pathname === API + "/labels/ensure-range") {
        let body;try {body=await request.json();} catch {throw new ResponseError(400,"标签生成请求格式无效。");}
        const result=await ensureLabelRange(env.DB,account,body);return json(result,result.status);
      }
      if (request.method === "GET" && url.pathname === API + "/pull") {
        const after = Number(url.searchParams.get("after"));
        return await pull(env.DB, account, Number.isSafeInteger(after) && after >= 0 ? after : 0);
      }
      if (request.method === "POST" && url.pathname === API + "/record") return await mutate(request, env, account);
      if (["GET","PUT"].includes(request.method) && url.pathname.startsWith(API + "/file/")) return await attachment(request, env, account, url.pathname.slice((API + "/file/").length));
      return json({ error: "页面不存在。" }, 404);
    } catch (error) {
      if (error instanceof ResponseError) return json({ error: error.message, code: error.code, ...error.details }, error.status);
      console.error("Field API operation failed", url.pathname, error?.name, String(error?.message).slice(0, 360));
      return json({ error: "暂时无法连接云端存储，请稍后同步。", code: "server" }, 503);
    }
  }
};
