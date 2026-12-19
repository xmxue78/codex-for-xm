import { toStoredPlanData, isPreviousPlan, hasPreviousIdentity } from "./plan.mjs";
import { validateData, validateFieldCollection, diffRecord, FILE_LIMIT, fileType, known, UUID, relationsFor, UNIQUE_CODE_KINDS } from "./model.mjs";
import { validateProjectParameterData } from "./project-parameters-schema.mjs";
import { STANDARD_KINDS, validateStandardData } from "./standard-gallery-schema.mjs";
import { orderCandidates } from "./batch-model.mjs";
import { matchesAcknowledgedRecord } from "./sync-model.mjs";
import { MONITORING_FIELDS } from "./monitoring-schema.mjs";
import { rememberLocalAccount,recoverLocalAccount } from "./local-account.mjs";
import { workspaceSnapshot,importDeviceWorkspace } from "./device-workspace.mjs";
export { rememberLocalAccount };
export const DEVICE_ACCOUNT="__wuyishan_device_offline__";
const deviceAccount=id=>id===DEVICE_ACCOUNT||typeof id==="string"&&id.startsWith(DEVICE_ACCOUNT+"-");

const API = "/api/field";
let database;
let account;
let opening,restoring,recoverableAccount="",switching;
let writes=0;const writeWaiters=[];
async function beginWrite(){while(switching)await switching;writes++;}
function endWrite(){writes--;if(!writes)for(const resolve of writeWaiters.splice(0))resolve();}
async function acquireSwitch(){while(switching||writes){if(switching)await switching;else await new Promise(resolve=>writeWaiters.push(resolve));}let release;switching=new Promise(resolve=>{release=resolve;});return ()=>{switching=null;release();};}
async function waitForSwitch(){while(switching)await switching;}
let running = false,syncAgain=false;
let channel;
let schedule;
let report = () => {};
let update = () => {};
const accountKey = "wuyishan-field-account";

const result = req => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
const committed = tx => new Promise((resolve, reject) => {
  tx.oncomplete = resolve;
  tx.onabort = () => reject(tx.error || new Error("本地保存中断。"));
  tx.onerror = () => reject(tx.error);
});

export const rowKey = (kind,id) => kind + ":" + id;
const keyOf = row => rowKey(row.kind,row.id);

async function connect(id) {
  if (database && account === id) return;
  if(opening){await opening;return connect(id);}
  opening=openAccount(id);try{await opening;}finally{opening=null;}
}
async function openLedger(id){
  const req = indexedDB.open("wuyishan-field-v1-" + id, 1);
  req.onupgradeneeded = () => {
    const db = req.result;
    db.createObjectStore("records", { keyPath:"key" });
    const outbox = db.createObjectStore("outbox", { keyPath:"seq", autoIncrement:true });
    outbox.createIndex("row", "key");
    db.createObjectStore("events", { keyPath:"operation" });
    db.createObjectStore("blobs", { keyPath:"id" });
    db.createObjectStore("meta", { keyPath:"key" });
  };
  return new Promise((resolve,reject)=>{let finished=false;const timer=setTimeout(()=>{finished=true;reject(new Error("本机台账建立超时，请关闭旧页面后重新启用本机台账。"));},15000);req.onsuccess=()=>{if(finished){req.result.close();return;}clearTimeout(timer);resolve(req.result);};req.onerror=()=>{clearTimeout(timer);reject(req.error);};req.onblocked=()=>{clearTimeout(timer);finished=true;reject(new Error("本机台账被旧页面占用，请关闭旧页面后重试。"));};});
}
async function bindAccount(next,id){
  const previous=database;database=next;account=id;recoverableAccount="";if(previous!==next)previous?.close();
  const closed=()=>{if(database===next){database=undefined;recoverableAccount="";}};
  next.onclose=closed;next.onversionchange=()=>{next.close();closed();};
  if(await rememberLocalAccount(id))recoverableAccount=id;
  try{localStorage.setItem(accountKey,id);}catch{}
}
async function openAccount(id){const release=await acquireSwitch();try{await bindAccount(await openLedger(id),id);}finally{release();}}
export const localOnly=()=>deviceAccount(account);


export async function restoreLocalWorkspace(){
  await waitForSwitch();if(restoring)return restoring;
  if(active()){try{const tx=database.transaction("meta"),adopted=localOnly()?(await result(tx.objectStore("meta").get("localAdoptedBy")))?.value:null;if(adopted){await connect(adopted);await changed(false);}return true;}catch{try{database.close();}catch{}database=undefined;recoverableAccount="";}}
  restoring=(async()=>{
    let cached;try{cached=localStorage.getItem(accountKey);}catch{}
    const recovered=cached?"":await recoverLocalAccount(),saved=cached||recovered||DEVICE_ACCOUNT;
    await connect(saved);
    const session=await readMeta("sessionInfo"),adopted=await readMeta("localAdoptedBy");
    if(deviceAccount(saved)&&adopted){
      if(cached||recovered)await connect(adopted);
      else{const fresh=DEVICE_ACCOUNT+"-"+crypto.randomUUID();await connect(fresh);await writeMeta("sessionInfo",{account:fresh,actor:"",localOnly:true});}
    }else if(!session)await writeMeta("sessionInfo",{account:saved,actor:"",localOnly:deviceAccount(saved)});
    await changed(false);return active();
  })();
  try{return await restoring;}finally{restoring=null;}
}

export function active() {
  return !!database;
}

export function offlineAvailable() {
  if(database&&recoverableAccount===account)return true;
  try { return !!database && localStorage.getItem(accountKey) === account; }
  catch { return false; }
}

function txFor(names, mode = "readonly") {
  if (!database) throw new Error("本机台账尚未连接，请重新准备离线后再保存。");
  return database.transaction(names,mode);
}

export async function readMeta(key) {
  if (!database) return undefined;
  return (await result(txFor("meta").objectStore("meta").get(key)))?.value;
}

export async function writeMeta(key,value){await beginWrite();try{return await writeMetaValue(key,value);}finally{endWrite();}}
async function writeMetaValue(key,value) {
  const quick = key === "quickSamplingDraft";
  const tx = txFor(quick ? ["meta","records"] : "meta","readwrite");
  const done = committed(tx), meta = tx.objectStore("meta");
  done.catch(() => {});
  try {
    // Do not overwrite a previous device's draft on the first edit in the
    // current plan. Move an exact copy to the existing exportable draft list
    // in the same transaction. A failed write leaves the original untouched.
    if (quick) {
      const prior = (await result(meta.get(key)))?.value;
      if (prior && (prior.eventId !== value?.eventId || prior.pointChoice !== value?.pointChoice)) {
        const records = tx.objectStore("records");
        const event = prior.eventId && await result(records.get(rowKey("samplingEvent", prior.eventId)));
        const id = event?.data?.pointId || prior.pointChoice;
        if (hasPreviousIdentity(id)) {
          const parent = await result(records.get(rowKey("point", id)));
          if (!parent || isPreviousPlan(parent)) {
            const backupKey = "alternateQuickDrafts";
            const copies = (await result(meta.get(backupKey)))?.value || [];
            if (!copies.some(copy => JSON.stringify(copy) === JSON.stringify(prior))) {
              meta.put({key:backupKey, value:[...copies, prior]});
            }
          }
        }
      }
    }
    meta.put({key, value});
    await done;
  } catch (error) {
    try { tx.abort(); } catch {}
    throw error;
  }
}

// Probe the same Blob store used for original photos, not just a text marker.
export async function probeLocalPhotoStorage(){
  await beginWrite();
  const id="offline-probe-"+crypto.randomUUID(),bytes=new Uint8Array([87,89,73,16,0,255]);
  try{
    let tx=txFor("blobs","readwrite"),done=committed(tx);tx.objectStore("blobs").put({id,blob:new Blob([bytes],{type:"application/octet-stream"})});await done;
    const saved=await localBlob(id),read=saved&&new Uint8Array(await saved.arrayBuffer());
    if(!read||read.length!==bytes.length||read.some((n,i)=>n!==bytes[i]))throw new Error("原图本机写入／读回核验未通过，暂不能确认拍照离线保存。");
    return true;
  }finally{try{const tx=txFor("blobs","readwrite"),done=committed(tx);tx.objectStore("blobs").delete(id);await done;}finally{endWrite();}}
}

export async function localAttachmentStatus(){
  const {records,queue}=await snapshot(),files=new Map(),pending=new Set();
  for(const row of [...records,...queue])for(const file of row.data.files||[])files.set(file.id,file);
  for(const op of queue)for(const file of op.data.files||[])pending.add(file.id);
  if(!database)return {total:0,local:0,totalBytes:0,localBytes:0,missing:[],pending:0,pendingMissing:0};
  const tx=txFor("blobs"),done=committed(tx),store=tx.objectStore("blobs"),list=[...files.values()];
  const available=await Promise.all(list.map(async file=>(await result(store.get(file.id)))?.blob?.size===file.size));await done;
  const missing=list.filter((file,i)=>!available[i]),absent=new Set(missing.map(file=>file.id));
  return {total:list.length,local:list.length-missing.length,totalBytes:list.reduce((n,f)=>n+f.size,0),localBytes:list.reduce((n,f)=>n+(absent.has(f.id)?0:f.size),0),missing,pending:pending.size,pendingMissing:[...pending].filter(id=>absent.has(id)).length};
}

export async function snapshot() {
  if (!database) return { records:[], queue:[], events:[] };
  const tx = txFor(["records","outbox","events"]);
  const [records,queue,events] = await Promise.all(["records","outbox","events"].map(name => result(tx.objectStore(name).getAll())));
  return { records,queue,events };
}

export function fileDraft(file) {
  const type = fileType(file.name);
  if (file.name.length > 230 || !type || !file.size || file.size > FILE_LIMIT) throw new Error("不支持此附件格式或文件超过 20 MB。");
  return { id: crypto.randomUUID(), name:file.name, type,size:file.size, blob:file };
}
export async function verifyOriginalDrafts(kind,data,files=[],readCached=localBlob) {
  const metadata=data.files||[],drafts=new Map(files.map(file=>[file.id,file.blob]));
  for(const file of metadata){const blob=drafts.get(file.id);if(blob&&(!(blob instanceof Blob)||blob.size!==file.size))throw new Error("原始附件大小与记录不一致。");}
  const expected=kind==="fieldPhoto"?data.sha256:kind==="gpsImportBatch"||kind==="weatherStation"||kind==="measurementBatch"&&data.sourceMode==="文件导入"?data.sourceFileHash:"";
  if(!expected)return;
  const file=kind==="fieldPhoto"?metadata[0]:metadata.find(file=>file.name===data.sourceFileName);
  if(!file)throw new Error("原始文件与来源名称不一致。");
  const blob=drafts.get(file.id)||await readCached(file.id);if(!blob)throw new Error("原始附件未保存在本机，请重新选择原文件。");
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await blob.arrayBuffer())),value=>value.toString(16).padStart(2,"0")).join("");
  if(hash!==String(expected).toLowerCase())throw new Error("原始附件SHA-256与记录不一致，未保存。");
}

async function changed(broadcast = true) {
  if (broadcast) channel?.postMessage("refresh");
  await update();
}

export async function saveLocal(request){await beginWrite();try{return await saveLocalValue(request);}finally{endWrite();}}
async function saveLocalValue({ kind,id,base,data,action,note = "",files = [],conflict = false }) {
  if (["补正","同步补正"].includes(action) && !known(note.trim())) throw new Error("请填写补正原因。");
  if (note.length > 2000) throw new Error("说明最多 2000 字。");
  await verifyOriginalDrafts(kind,data,files);
  const key = rowKey(kind,id);
  const tx = txFor(["records","outbox","blobs"],"readwrite");
  const done = committed(tx);
  done.catch(() => {});
  const records = tx.objectStore("records");
  const outbox = tx.objectStore("outbox");
  const [prior,queued] = await Promise.all([result(records.get(key)),result(outbox.index("row").getAll(key))]);
  try {
  const clean = validateData(kind,toStoredPlanData(kind,id,data),prior?.data);
  validateFieldCollection(kind,clean,await result(records.getAll()),{id,previous:prior?.data});
  if(kind==="projectParameter") validateProjectParameterData(clean,prior?.data);
  if(STANDARD_KINDS.includes(kind))validateStandardData(kind,clean,prior?.data);
  if ((prior?.revision ?? 0) !== base) throw new Error("此记录刚刚更新，请重新打开后核对。");
  if (clean.relatedId === id || (clean.targetKind === kind && clean.targetId === id)) throw new Error("不能关联本条记录。");
  if (UNIQUE_CODE_KINDS.includes(kind) && known(clean.code)) {
    const normalized = clean.code.normalize("NFKC").toLowerCase();
    const all = await result(records.getAll());
    if (all.some(r => r.kind === kind && r.id !== id && known(r.data.code) && r.data.code.normalize("NFKC").toLowerCase() === normalized)) {
      throw new Error("编号已存在，请核对后保存。");
    }
  }
  const problem = queued.find(entry => entry.problem);
  if (problem && !conflict && problem.problem.code !== "link") throw new Error("此记录有同步待核实事项，请从同步面板处理。");
  if (conflict) {
    if (!problem) throw new Error("此同步事项已变化，请重新打开核对。");
    base = problem.problem.record?.revision ?? (problem.problem.code === "duplicate" && !prior?.createdAt ? 0 : queued[0].base);
    for (const entry of queued) outbox.delete(entry.seq);
  }
  const operation = crypto.randomUUID();
  const now = new Date().toISOString();
  const row = { key,kind,id,revision:base+1,data:clean,createdAt:prior?.createdAt || now,updatedAt:now };
  const { changes, correction } = diffRecord(prior?.data,clean,["补正","同步补正"].includes(action));
  const op = { key,kind,id,operation,base,data:clean,action,note,changes,correction,at:now };
  for (const file of files) {
    if (clean.files?.some(item => item.id === file.id)) tx.objectStore("blobs").put({ id:file.id, blob:file.blob });
  }
  records.put(row);
  outbox.add(op);
  await done;
  await changed();
  enqueueSync();
  return row;
  }catch(error){try{tx.abort();}catch{}throw error;}
}

export async function useCloud(key) {
  const tx = txFor(["records","outbox"],"readwrite");
  const done = committed(tx);
  const outbox = tx.objectStore("outbox");
  const queued = await result(outbox.index("row").getAll(key));
  const record = queued.find(entry => entry.problem?.record)?.problem.record;
  if (!record) throw new Error("没有可采用的云端版本。");
  for (const op of queued) outbox.delete(op.seq);
  tx.objectStore("records").put({ ...record,key });
  await done;
  await changed();
  enqueueSync();
}

export async function saveLocalBatch(...args){await beginWrite();try{return await saveLocalBatchValue(...args);}finally{endWrite();}}
async function saveLocalBatchValue(candidates, files = [], { pointUpdate, clearImportDraft=false,bootstrap=false } = {}) {
  if (!candidates.length || candidates.length > 500) throw new Error("每批请选择 1 至 500 条记录。");
  const now = new Date().toISOString();
  const rows = orderCandidates(candidates).map(item => {
    if (!["sample","point","track","monitoringVisit","samplingGroup","pairingGroup","samplingBody","samplingEvent","samplingSlot","fieldPhoto","measurementBatch","instrumentReading","gpsImportBatch","gpsWaypoint"].includes(item.kind) || !UUID.test(item.id) || item.base&&item.base!==0) throw new Error("导入记录标识无效，批次仅支持创建新记录。");
    return { key:rowKey(item.kind,item.id),id:item.id,kind:item.kind,revision:1,data:validateData(item.kind,toStoredPlanData(item.kind,item.id,item.data)),createdAt:now,updatedAt:now };
  });
  if (files.some(file=>file.type?.startsWith("image/"))&&!rows.some(row=>["point","sample","fieldPhoto","measurementBatch","instrumentReading"].includes(row.kind))) throw new Error("照片需要关联至少一条所选样品或样点。");
  for(const row of rows)await verifyOriginalDrafts(row.kind,row.data,files);
  const tx = txFor(["records","outbox","blobs","meta"],"readwrite");
  const done = committed(tx);
  done.catch(() => {});
  try {
    const store = tx.objectStore("records");
    const existing = await result(store.getAll());
    if (pointUpdate) {
      const previous=existing.find(row=>row.kind==="point" && row.id===pointUpdate.id);
      if (!previous || previous.revision!==pointUpdate.base) throw new Error("样点刚刚更新，请重新打开采样计划后核对。");
      const queued=await result(tx.objectStore("outbox").index("row").getAll(previous.key));
      if (queued.some(op=>op.problem)) throw new Error("该样点有同步待核实事项，请先处理后生成采样计划。");
      const data=validateData("point",{...previous.data,sampleTypes:pointUpdate.types,seasonPlan:pointUpdate.season==="湿季" || previous.data.seasonPlan==="干湿两季"?"干湿两季":"仅干季"});
      const hasSamples=existing.some(row=>row.kind==="sample" && row.data.pointId===previous.id && known(row.data.sampleType) && Number.isInteger(row.data.replicate));
      const typeKey=types=>JSON.stringify(types.map(name=>name.normalize("NFKC").trim().toLowerCase()));
      if (hasSamples && previous.data.sampleTypes?.length===7 && typeKey(previous.data.sampleTypes)!==typeKey(data.sampleTypes)) throw new Error("该位点已有采样记录，干湿两季须沿用同一套七类名称，请先核对原记录。");
      if (JSON.stringify(previous.data.sampleTypes)!==JSON.stringify(data.sampleTypes) || previous.data.seasonPlan!==data.seasonPlan) {
        const operation=crypto.randomUUID();
        const {changes,correction}=diffRecord(previous.data,data);
        store.put({...previous,data,revision:previous.revision+1,updatedAt:now});
        tx.objectStore("outbox").add({key:previous.key,kind:"point",id:previous.id,operation,base:previous.revision,data,action:"更新",note:"设置七类样品及三个重复的采样计划",changes,correction,at:now});
      }
    }
    const keys = new Set(existing.map(row => row.key));
    const codes = new Set(existing.filter(row => UNIQUE_CODE_KINDS.includes(row.kind) && known(row.data.code)).map(row => row.kind+":"+row.data.code.normalize("NFKC").trim().toLowerCase()));
    for (const row of rows) {
      if (keys.has(row.key)) throw new Error("此批记录已保存，请重新核对导入列表。");
      keys.add(row.key);
      if (UNIQUE_CODE_KINDS.includes(row.kind)) {
        if (!known(row.data.code)) throw new Error("请先补充所有样点、样品编号。");
        const code = row.kind+":"+row.data.code.normalize("NFKC").trim().toLowerCase();
        if (codes.has(code)) throw new Error("编号重复："+row.data.code+"。已有记录不会被覆盖。");
        codes.add(code);
      }
    }
    const blobs = new Map(files.map(file => [file.id,file]));
    const usedFiles = new Set();
    for (const row of rows) {
      validateFieldCollection(row.kind,row.data,[...existing,...rows],{id:row.id});
      for (const [field,kind] of Object.entries(relationsFor(row.kind))) {
        if (row.kind===kind && row.data[field]===row.id) throw new Error("不能关联本条记录。");
        if (row.data[field] && !keys.has(rowKey(kind,row.data[field]))) throw new Error("关联记录未选择或不存在，请核对样点与样品的关联。");
      }
      for (const file of row.data.files || []) {
        if (!blobs.has(file.id)) throw new Error("来源附件缺失，请重新选择原文件。");
        if(blobs.get(file.id).blob?.size!==file.size)throw new Error("来源附件大小不一致。");
        usedFiles.add(file.id);
      }
    }
    for (const id of usedFiles) tx.objectStore("blobs").put({id,blob:blobs.get(id).blob});
    for (const row of rows) {
      const operation = crypto.randomUUID();
      const { changes,correction } = diffRecord({},row.data);
      store.add(row);
      tx.objectStore("outbox").add({key:row.key,kind:row.kind,id:row.id,operation,base:0,data:row.data,action:"创建",note:"批量导入后人工核对",bootstrap,changes,correction,at:now});
    }
    if (clearImportDraft) tx.objectStore("meta").delete(typeof clearImportDraft==="string"?clearImportDraft:"batch-import");
    await done;
  } catch (error) {
    try { tx.abort(); } catch {}
    throw error;
  }
  await changed();
  enqueueSync();
  return rows;
}

function api(path, options = {}, requestAccount=account) {
  const headers = new Headers(options.headers);
  if (requestAccount && path !== "/session") headers.set("x-survey-account",requestAccount);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(),options.timeoutMs || (options.method === "PUT" ? 65000 : 14000));
  return fetch(API + path,{ ...options,headers,cache:"no-store",credentials:"same-origin",signal:controller.signal })
    .then(async response => {
      const type = response.headers.get("content-type") || "";
      if (options.raw && response.ok && !type.includes("text/html")) return await response.blob();
      const data = type.includes("application/json") ? await response.json() : {};
      if (!response.ok || !type.includes("application/json")) {
        const status = response.redirected || type.includes("text/html") ? 401 : response.status;
        const error = new Error(data.error || (status === 401 ? "请联网重新登录后同步。" : "暂时无法连接服务器。"));
        error.status = status;
        error.details = data;
        throw error;
      }
      return data;
    }).catch(error => {
      if (error.name === "AbortError") throw new Error("网络连接超时。");
      throw error;
    }).finally(() => clearTimeout(timeout));
}
export { api as fieldAPI };

async function localBlob(id) {
  return (await result(txFor("blobs").objectStore("blobs").get(id)))?.blob;
}

export async function attachmentBlob(file) {
  const target=database,targetAccount=account;
  const blob = await localBlob(file.id);
  if (blob?.size===file.size) return new Blob([blob],{ type:file.type });
  const remote = await api("/file/" + file.id,{ raw:true },targetAccount);
  if(database!==target||account!==targetAccount)throw new Error("账号已切换，请重新打开当前账号的附件。");
  if(remote.size!==file.size)throw new Error("服务器原件大小与记录不一致，未缓存此附件。");
  try {
    const tx = txFor("blobs","readwrite");
    const done = committed(tx);
    tx.objectStore("blobs").put({ id:file.id,blob:remote });
    await done;
  } catch { /* Opening a synced attachment also works without caching it. */ }
  return remote;
}

async function uploadFiles(operation, sentFiles) {
  for (const file of operation.data.files || []) {
    if (sentFiles.has(file.id)) continue;
    const blob = await attachmentBlob(file);
    const sha256=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await blob.arrayBuffer())),n=>n.toString(16).padStart(2,"0")).join("");
    await verifyOriginalDrafts(operation.kind,operation.data);
    const receipt=await api("/file/" + file.id, { method:"PUT",body:blob,headers:{ "x-file-name":encodeURIComponent(file.name),"x-file-size":String(file.size),"x-file-sha256":sha256 } });
    if(receipt.id!==file.id||receipt.sha256!==sha256)throw new Error("服务器尚未确认原文件校验码；附件与记录继续保留在本机待同步。");
    sentFiles.add(file.id);
  }
}

async function acknowledge(op, record) {
  const tx = txFor(["records","outbox"],"readwrite");
  const done = committed(tx);
  const outbox = tx.objectStore("outbox");
  const [queued,local] = await Promise.all([
    result(outbox.index("row").getAll(op.key)),
    result(tx.objectStore("records").get(op.key)),
  ]);
  if (queued.some(entry => entry.operation === op.operation)) {
    outbox.delete(op.seq);
    if (queued.length === 1 && record && (local?.revision ?? 0) <= record.revision) tx.objectStore("records").put({ ...record,key:op.key });
  }
  await done;
  syncTouched=true;
}

async function flag(op, error) {
  const tx = txFor("outbox","readwrite");
  const done = committed(tx);
  const box = tx.objectStore("outbox");
  const existing = await result(box.get(op.seq));
  if (existing?.operation === op.operation) box.put({ ...op,problem:{ code:error.details?.code || "invalid",message:error.message,record:error.details?.record || null } });
  await done;
  syncTouched=true;
}

// On a failed poll only refresh after a local commit or account change.
let syncTouched=false;
async function pull(target=database,targetAccount=account) {
  let cursor = (await result(target.transaction("meta").objectStore("meta").get("cursor")))?.value || 0;
  let more = true, received = false;
  while (more) {
    const packet = await api("/pull?after=" + cursor,{},targetAccount);
    if(!packet.records.length&&!packet.events.length&&packet.cursor===cursor&&!packet.more)break;
    received ||= !!(packet.records.length || packet.events.length);
    const tx = target.transaction(["meta","records","outbox","events"],"readwrite");
    const done = committed(tx);
    const recordStore = tx.objectStore("records");
    const eventStore = tx.objectStore("events");
    const [queue, previousCursor] = await Promise.all([
      result(tx.objectStore("outbox").getAll()),
      result(tx.objectStore("meta").get("cursor"))
    ]);
    const pending = new Set(queue.map(op => op.key));
    for (const record of packet.records) {
      const key = keyOf(record);
      if(pending.has(key)){
        const operations=queue.filter(op=>op.key===key);
        if(!operations.every(op=>op.bootstrap&&op.base===0))continue;
        for(const operation of operations)tx.objectStore("outbox").delete(operation.seq);
      }
      const previous = await result(recordStore.get(key));
      if (!previous || previous.revision <= record.revision) recordStore.put({ ...record,key });
    }
    for (const event of packet.events) eventStore.put(event);
    tx.objectStore("meta").put({ key:"cursor",value:Math.max(previousCursor?.value || 0,packet.cursor) });
    await done;
    if(received && target===database)syncTouched=true;
    cursor = packet.cursor;
    more = packet.more;
  }
  return received;
}

async function synchronize() {
  const session = await api("/session");
  if (typeof session.account !== "string" || !session.account || session.account.length > 240) throw new Error("未能识别登录会话。");
  const different = !database || session.account !== account;
  const adopted=localOnly()?await readMeta("localAdoptedBy"):null;
  if(different&&localOnly()&&(!adopted||adopted===session.account)){
    const source=database,target=await openLedger(session.account);
    try{
      await pull(target,session.account);
      const release=await acquireSwitch();
      try{
        await importDeviceWorkspace(await workspaceSnapshot(source),target);
        const tx=source.transaction("meta","readwrite"),done=committed(tx);tx.objectStore("meta").put({key:"localAdoptedBy",value:session.account});await done;
        await bindAccount(target,session.account);
      }finally{release();}
    }catch(error){if(database!==target)target.close();throw error;}
  }else if(different)await connect(session.account);
  if(different)syncTouched=true;
  await writeMeta("sessionInfo",{account:session.account,actor:typeof session.actor==="string"?session.actor:"",localOnly:false});
  if(different)await changed(false);
  const pending=()=>result(database.transaction("outbox").objectStore("outbox").getAll());
  let queue=await pending(),dirty=different;
  if(queue.some(op=>op.bootstrap)){dirty=(await pull())||dirty;queue=await pending();}
  // Keep dependencies in insertion order within each group. A retired task
  // (or its attachment) must never hold up a current field upload.
  const retired = op => Object.hasOwn(MONITORING_FIELDS,op.kind);
  queue.sort((a,b) => Number(retired(a))-Number(retired(b)));
  const blocked = new Set();
  const sent = new Set();
  for (const op of queue) {
    if (blocked.has(op.key)) continue;
    if (op.problem?.code==="revision" && matchesAcknowledgedRecord(op,op.problem.record)) {dirty=true;await acknowledge(op,op.problem.record);continue;}
    if (op.problem && !["link","attachment"].includes(op.problem.code)) {
      blocked.add(op.key);
      continue;
    }
    dirty=true;
    try {
      await uploadFiles(op,sent);
      const { record } = await api("/record", {
        method:"POST",headers:{ "content-type":"application/json" },
        body:JSON.stringify({ kind:op.kind,id:op.id,operation:op.operation,base:op.base,action:op.action,note:op.note,data:op.data })
      });
      if(!record||record.kind!==op.kind||record.id!==op.id||!Number.isInteger(record.revision)||record.revision<op.base+1||!record.data)throw new Error("服务器确认信息不完整，本机记录及队列已保留，可重新同步。");
      if(!matchesAcknowledgedRecord(op,record)){const error=new Error("服务器返回的记录尚未核验一致，本机版本与待同步队列已保留。");error.status=409;error.details={code:"revision",record};throw error;}
      await acknowledge(op,record);
    } catch (error) {
      // A retired endpoint may still acknowledge an already accepted write.
      // A specific 410 rejection is permanent, not a network outage. Retain
      // the original operation, record and files for the local backup.
      const held = retired(op) && error.status===410 && error.details?.code==="retired-monitoring";
      if (!held && ![409,422].includes(error.status)) throw error;
      if (error.status===409 && matchesAcknowledgedRecord(op,error.details?.record)) {await acknowledge(op,error.details.record);continue;}
      await flag(op,error);
      blocked.add(op.key);
    }
  }
  dirty=(await pull())||dirty;
  await writeMeta("lastSync",new Date().toISOString());
  if(dirty)await changed();
  report("online");
}

export async function syncNow() {
  if (running) {syncAgain=true;return;}
  if (!navigator.onLine) { report("offline"); return; }
  running = true;
  syncTouched=false;
  report("syncing");
  try {
    await restoreLocalWorkspace();
    if (navigator.locks) await navigator.locks.request("wuyishan-field-sync",synchronize);
    else await synchronize();
  } catch (error) {
    try{if(syncTouched)await changed(false);}catch{ /* A closed IndexedDB connection must not discard the outbox or cause an unhandled retry. */ }
    report(error.status === 401 ? "auth" : error.status === 503 ? "storage" : "offline",error.status ? error.message : "连接中断，待同步记录保存在本机。");
  } finally {
    running = false;if(syncAgain){syncAgain=false;enqueueSync();}
  }
}

function enqueueSync() {
  clearTimeout(schedule);
  if (navigator.onLine) schedule = setTimeout(syncNow,420);
}

export async function initialize({ onUpdate,onStatus }) {
  report = onStatus;
  update = onUpdate;
  if ("BroadcastChannel" in globalThis) {
    channel = new BroadcastChannel("wuyishan-field-updates");
    channel.onmessage = () => changed(false);
  }
  try{await restoreLocalWorkspace();}catch{report("offline","浏览器本地存储暂不可用。");}
  addEventListener("online",syncNow);
  addEventListener("offline",() => report("offline"));
  document.addEventListener("visibilitychange",() => { if (!document.hidden) syncNow(); });
  setInterval(() => { if (!document.hidden) syncNow(); },35000);
  await syncNow();
}
