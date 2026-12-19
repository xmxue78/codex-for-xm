import {installEnvironment,history as photoHistory} from "./photo-environment.mjs";
import { currentFieldRows, displayPlanRecord, isPreviousPlan, isPreviousPointId, planPointLabel } from "./plan.mjs";
import { createOfflineController,offlineLocalData,prepareOfflineData,probeOfflineStorage,renderOfflineNotice } from "./offline.mjs";
import {createSiteUpdateController,renderSiteUpdate} from "./site-updates.mjs";
import { KIND_LABELS, FIELDS, FIELD_NAMES, UNKNOWN, DATETIMES, known, shown } from "./model.mjs";
import { badge, btn, csv, display, download, downloadBlob, esc, icon, idAttrs, textBtn, timeLabel, today, valuesList } from "./ui.mjs";
import { editorData, newEditor, renderFiles, updateTargets } from "./editor.mjs";
import { createGPX, mountMap, reverseSegments } from "./map.mjs";
import { active, attachmentBlob, fileDraft, fieldAPI, initialize, localOnly, offlineAvailable, readMeta, rememberLocalAccount, restoreLocalWorkspace, rowKey, saveLocal, saveLocalBatch, snapshot, syncNow, useCloud, writeMeta, probeLocalPhotoStorage, localAttachmentStatus } from "./storage.mjs";
import { detailView, exportTable, filtered, listResults, mapRecordRows, NAV, NAV_LINKS, renderView, reportText } from "./views.mjs";
import { createBatchImporter } from "./batch.mjs";
import { createSamplingPlanner } from "./sampling.mjs";
import { buildFungiCatalog, renderFungusDetail } from "./fungi.mjs";
import { MONITOR_INSTITUTION } from "./outputs.mjs";
import {pointProgressStatus,samplingReminderSummary,filteredProgressEntries,progressScope,progressExportRows} from "./core-progress.mjs";
import {FIELD_STATUS_HELP} from "./field-status.mjs";
import {renderWorkspaceStatus} from "./workspace-status.mjs";

import { referenceExportTable, renderReferenceDetail, searchReferences } from "./reference-library.mjs";
import { createParameterController } from "./project-parameters.mjs";
import { createLabelController } from "./labels.mjs";
import { createStandardGalleryController } from "./standard-gallery.mjs";
import { createMicrobeSamplingController } from "./microbe-sampling.mjs";
import { createInventoryController } from "./inventory.mjs";
import { createTrainingController } from "./training.mjs";

import { createDataExportController } from "./data-export.mjs";
import { createQuickSamplingController } from "./quick-sampling.mjs";
import { createInstrumentController } from "./instrument-import.mjs";
import { createGPSWaypointController } from "./gps-waypoints.mjs";
import { isSoilSample,SOIL_COLOR_FIELDS } from "./soil-color-schema.mjs";
import { analyzeSoilPhoto,applySoilPhotoEstimate,removeSoilPhotoEstimate } from "./soil-color.mjs";
import { soilColorEstimateNote } from "./soil-color-ui.mjs";
import { createTerrainController } from "./terrain-sensors.mjs";
import { createPhotoGPSController } from "./photo-gps.mjs";
import { createFieldKitController } from "./field-kit.mjs";
import { createStepController } from "./two-step.mjs";
import { createWeatherController } from "./weather-ui.mjs";
import { wxRenderResult,wxRenderBatch,renderWeatherSnippet } from "./weather-view.mjs";

const $ = selector => document.querySelector(selector);
const main = $("#workspace");
const dialog = $("#dialog");
const filters = new Map();
const state = {
  rows:[], fieldRows:[], queue:[], events:[], view:"quick", filters:{}, page:0, moreFilters:false, qaMode:"issues",
  progressUI:{pageSize:50,selected:[]},selectedPoint:"", selectedTrack:"", reverse:false, onlineLayer:true, trackDraft:null,progressStatus:"",planWarning:"",
  referenceEntries:[],referenceVersion:"",referenceState:"pending",
  labels:[],labelLookup:"",
  find(kind,id) { return lookup.get(rowKey(kind,id)); },
};
let lookup = new Map();
let status = "connecting";
let syncMessage = "";
let lastSync;
let offlineStorageState={ready:false,error:""},offlineStoragePending;
let siteUpdateController;
const offlineController=createOfflineController({build:document.querySelector('meta[name="field-build"]').content,getLocalState:()=>({...offlineLocalData(state.rows),storageReady:offlineStorageState.ready&&offlineAvailable(),storageError:offlineStorageState.error,localOnly:localOnly(),authRequired:status==="auth",dataError:state.planWarning||""}),onChange:()=>renderOfflineStatus()});
let editor;
let terrainController,photoGPSController,fieldKitController,weatherController;
let editorExtra;
let dialogState;
let dialogOpener;
let map;
let toastTimer;
let fileObject;
let bootstrapDone = false;
let preparingOfflineData = false;
let referenceLoaded;
function ensureReferences(){
 return referenceLoaded??=import("./reference-catalog.mjs").then(({REFERENCE_LIBRARY:lib})=>{
    if(state.referenceState==="pending"){
      state.referenceEntries=lib.entries;state.referenceVersion=lib.version;state.referenceState="local";
    }
 }).catch(e=>{referenceLoaded=undefined;throw e});
}
let labelsInitialized=false,labelsRemoteLoaded=false;
let quickInitialized=false;
const photoURLs=new Map();
const parameterController=createParameterController({modal,getRows:()=>state.fieldRows,saveRecord:saveLocal,onSaved:async()=>{await refresh();toast("参数版本已保存到本机，联网后同步。");}});
const labelController=createLabelController({getState:()=>state,modal,onChange:()=>{if(state.view==="labels")render({chrome:false});if(state.labelLookup && state.labels.some(label=>label.id===state.labelLookup)){const id=state.labelLookup;state.labelLookup="";labelController.bind(id);}},onSample:async(id,prefill)=>{if(id)showDetail("sample",id);else {await quickController.useLabel(prefill);if(dialog.open)dialog.close();go("quick");}},toast});
const savedModule=async()=>{await refresh();toast("已保存到本机，联网后同步。");};
const standardController=createStandardGalleryController({modal,getRows:()=>state.fieldRows,saveRecord:saveLocal,onSaved:savedModule});
const microbeController=createMicrobeSamplingController({modal,getRows:()=>state.fieldRows,saveBatch:saveLocalBatch,onSaved:savedModule});
const inventoryController=createInventoryController({modal,getRows:()=>state.fieldRows,saveRecord:saveLocal,onSaved:savedModule});
const trainingController=createTrainingController({modal,getRows:()=>state.fieldRows,saveRecord:saveLocal,onSaved:savedModule});
let analysisModule;
const analysisController={async handle(action,button){
  if(!action?.startsWith("analysis-"))return false;
  const ctl=await (analysisModule??=import("./ecology-analysis.mjs").then(m=>m.createEcologyAnalysisController({modal,getRows:()=>state.fieldRows,saveRecord:saveLocal,onSaved:savedModule})).catch(e=>{analysisModule=null;throw e}));
  return ctl.handle(action,button);
}};
const saveQuickRecord=async request=>{const row=await saveLocal(request);await refresh();await weatherController?.queueContext(row);return row;};
const saveQuickBatch=async(records,files)=>{const saved=await saveLocalBatch(records,files);await refresh();for(const row of saved)await weatherController?.queueContext(row);return saved;};
const instrumentController=createInstrumentController({modal,getRows:()=>state.fieldRows,saveRecord:saveQuickRecord,saveBatch:saveQuickBatch,onSaved:savedModule});
const gpsController=createGPSWaypointController({modal,getRows:()=>state.fieldRows,saveRecord:saveQuickRecord,saveBatch:saveQuickBatch,onSaved:savedModule,mountMap});
const quickController=createQuickSamplingController({getState:()=>state,modal,saveRecord:saveQuickRecord,saveBatch:saveQuickBatch,onChange:options=>render(options),canPersist:active,ensureStorage:restoreLocalWorkspace,toast,onGPS:()=>gpsController.openFor({pointId:state.quick?.eventId?state.find("samplingEvent",state.quick.eventId)?.data.pointId:state.quick?.pointChoice}),onInstrument:context=>instrumentController.openFor(context),onGPSFile:(file,context)=>gpsController.importFile(file,context),onGPSPhotoFile:(file,context)=>photoGPSController.importFile(file,context),onInstrumentFile:(file,context)=>instrumentController.importFile(file,context)});
installEnvironment(quickController,state,saveQuickRecord,toast);
async function saveDraftBeforePageUpdate(){
  if(dialog.open&&!['sync','field-kit'].includes(dialogState?.type))throw Error("请先保存或关闭正在编辑的窗口，再更新页面。");
  if(active()){
    if(!quickInitialized||!state.quick)throw Error("正在恢复本机资料，请稍候再更新。");
    await quickController.flushDraft();
  }else if(state.quick)throw Error("本机台账尚未就绪，暂不刷新页面。请先完成本机保存。");
}
siteUpdateController=createSiteUpdateController({build:document.querySelector('meta[name="field-build"]').content,prepareDraft:saveDraftBeforePageUpdate,onChange:()=>renderOfflineStatus()});
const dataExportController=createDataExportController({getState:()=>state,snapshot,readMeta,readAttachment:attachmentBlob,download:downloadBlob,modal,toast,syncNow,refresh});
terrainController=createTerrainController({modal,onApply:(patch,scope)=>quickController.applyTerrain(patch,scope),toast});
photoGPSController=createPhotoGPSController({modal,getRows:()=>state.fieldRows,getScope:()=>quickController.terrainContext(),getPerson:()=>state.quick?.common?.people||state.find("samplingEvent",state.quick?.eventId)?.data.people||"",saveBatch:saveQuickBatch,onAssociate:context=>quickController.associatePhotoGPS(context),onSaved:savedModule});
const stepController=createStepController({
  modal,toast,getRows:()=>state.fieldRows,
  getScope:()=>{
    const scope=quickController.terrainContext();
    return {...scope,switching:!!(scope.eventId&&state.quick.pointChoice&&state.quick.pointChoice!==scope.pointId)};
  },
  getPerson:()=>state.quick?.common?.people||state.find("samplingEvent",state.quick?.eventId)?.data.people||"",
  saveBatch:saveQuickBatch,onAssociate:scope=>quickController.associatePhotoGPS(scope),onSaved:savedModule
});
fieldKitController=createFieldKitController({modal,getOffline:()=>offlineController.getState(),getState:()=>state,prepare:()=>clickHandlers["prepare-offline"](),probePhotos:probeLocalPhotoStorage,attachmentStatus:localAttachmentStatus,readAttachment:attachmentBlob,readMeta,writeMeta,build:document.querySelector('meta[name="field-build"]').content});
weatherController=createWeatherController({getState:()=>state,modal,saveRecord:saveQuickRecord,readMeta,writeMeta,syncNow,api:fieldAPI,onChange:options=>render({chrome:false,...options}),toast,ensureStorage:restoreLocalWorkspace});
const samplingPlanner=createSamplingPlanner({
  modal,getRows:()=>state.fieldRows,
  saveSet:({point,types,records,season})=>saveLocalBatch(records,[],{pointUpdate:{id:point.id,base:point.revision,types,season}}),
  onSaved:records=>{toast("已生成 "+records.length+" 份计划样品；实际采集后更新采集状态。");go("samples");}
});
const batchImporter = createBatchImporter({
  modal,getRows:()=>state.fieldRows,gpsOnly:true,
  onSaved:records=>{
    toast("已保存 "+records.length+" 条记录到本机，联网后自动同步。");
    const track=records.find(row=>row.kind==="track"),point=records.find(row=>row.kind==="point");
    state.selectedTrack=track?.id||"";state.selectedPoint=track?"":point?.id||"";state.reverse=false;
    if (state.selectedPoint) {state.filters={mapLayer:"added"};filters.set("map",state.filters);}
    go("map");
  }
});

function toast(message) {
  const node = $("#toast");
  node.textContent = message;
  node.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.hidden=true,3900);
}

const safeFilename = text => text.replace(/[<>:"/\\|?*\u0000-\u001f]/g,"_").slice(0,100);
const name = row => shown(row?.kind==="point"?planPointLabel(row):row?.data.code || row?.data.title || row?.data.analyte);
const selectedSegments = () => {
  const data = state.find("track",state.selectedTrack)?.data;
  return data ? (state.reverse?reverseSegments(data.segments):data.segments) : state.trackDraft?.segments || [];
};
const problems = () => [...new Map(state.queue.filter(op=>op.problem).map(op=>[op.key,op])).values()];

function labels() {
  const pending = state.queue.length;
  let current = { connecting:"正在连接本机台账", syncing:"正在同步", offline:"离线记录", auth:"云端同步待登录", storage:"云端暂不可用", online:pending?"待同步 "+pending:"在线 · 已同步" }[status];
  if (status==="online" && problems().length) current = "同步待核实";
  const style = problems().length ? "attention" : (status==="storage"?"offline":status);
  return { current,pending,style };
}

async function checkOfflineStorage(force=false) {
  if(offlineStoragePending)return offlineStoragePending;
  if(!active()||!force&&offlineStorageState.ready&&offlineAvailable())return;
  offlineStoragePending=probeOfflineStorage({active:active(),readMeta,writeMeta,rememberAccount:rememberLocalAccount}).then(result=>{offlineStorageState=result;offlineController.refresh();}).finally(()=>{offlineStoragePending=null;});
  return offlineStoragePending;
}
function renderOfflineStatus() {
  const info=offlineController.getState(),holder=$("#offline-status"),opened=holder?.querySelector("details.workspace-status")?.open;
  if(holder){
    const update=siteUpdateController?.getState()||{build:document.querySelector('meta[name="field-build"]').content};
    const html=renderWorkspaceStatus({offline:info,update,pending:state.queue.length,conflicts:state.queue.filter(q=>q.problem).length,syncLabel:labels().current,localLabel:state.quickLocal||"本机台账",opened});
    if(holder.qStatus!==html){holder.qStatus=html;holder.innerHTML=html;if(opened&&holder.querySelector("details"))holder.querySelector("details").open=true;}
  }
  state.quickSynced=!!lastSync&&status!=="auth"&&!localOnly();
  const net=$("#q-net");
  if(net)net.textContent=state.queue.some(x=>x.problem)?"有冲突":state.queue.length?"待同步":state.quickSynced?"已同步":"同步待核对";
  const {pending}=labels();
  $("#sidebar-foot").innerHTML='<button class="sidebar-status" type="button" data-action="sync-panel">'+icon(info.ready?"offline":"cloud")+'<span><b>'+(info.ready?"离线工作已就绪":"同步与离线")+'</b><small>'+(pending?pending+" 次变更待同步":lastSync?"已同步 "+timeLabel(lastSync).split(" ").at(-1):"查看离线准备进度")+'</small></span></button>';
  if(dialogState?.type==="sync")$("#sync-body").outerHTML=syncContent();
  if(dialogState?.type==="field-kit")fieldKitController?.notify();
}
function renderChrome() {
  const { current,pending,style } = labels();
  $("#breadcrumb").textContent = NAV_LINKS.find(item=>item[0]===state.view)?.[1] || "快速采样";
  if($("#nav").dataset.view!==state.view){$("#nav").dataset.view=state.view;$("#nav").innerHTML = NAV.map(([heading,items])=>'<section class="nav-group"><h2 class="nav-label">'+heading+'</h2>'+
    items.map(([view,title,glyph])=>'<a class="nav-link" href="#'+view+'"'+(state.view===view?' aria-current="page"':"")+'>'+icon(glyph)+title+'</a>').join("")+'</section>').join("");
  }
  $("#top-actions").innerHTML =
    '<button type="button" class="icon-button" data-action="sync-panel" aria-label="账户与同步">'+icon("cloud")+'</button>';
  renderOfflineStatus();
}

function renderMap() {
  map?.destroy();
  const container = $("#field-map");
  if (!container) { map=null; return; }
  const points=mapRecordRows(state);
  map=mountMap(container,{
    points, pointStates:new Map(points.filter(row=>row.kind==="point").map(row=>[row.id,pointProgressStatus(row,state.fieldRows)])),reverse:state.reverse, selected:state.selectedPoint,
    segments:selectedSegments(),online:state.onlineLayer, onPoint:id=>{state.selectedPoint=id;render({chrome:false});}
  });
  if (state.selectedPoint && !state.selectedTrack) {
    const p = points.find(row=>row.id===state.selectedPoint);
    if (p) map.focus(p);
  }
}

function render({ chrome = true, pointSelection = false, preserveQuickFocus = false, weatherSelection = false } = {}) {
  if (chrome) renderChrome();
  const focused = document.activeElement;
  document.body.classList.toggle("is-quick",state.view==="quick");
  document.body.classList.toggle("is-review",["progress","weather"].includes(state.view));
  const quick=state.view==="quick",root=main.querySelector("#q-work");
  const samePoint=root&&root.dataset.activePoint===(state.quick?.pointChoice||"");
  const sameVisit=samePoint&&root.dataset.visit===(state.quick?.eventId||"");
  if(quick&&preserveQuickFocus&&sameVisit&&focused?.closest?.('[data-env],[data-quick],[data-quick-code],[data-quick-point-search],[data-quick-soil],[data-group-env],.q-file'))return;
  const folds=quick&&sameVisit?[...main.querySelectorAll("details[data-q-section][open]")].map(e=>e.dataset.qSection):[];
  if(state.view==="weather"&&!weatherSelection&&focused?.closest?.("#wx-query-form")){const result=main.querySelector(".wx-result");if(result)result.innerHTML=wxRenderResult(state);const batch=main.querySelector("#wx-batch-status");if(batch)batch.innerHTML=wxRenderBatch(state);const message=main.querySelector(".wx-live-message");if(message)message.textContent=state.weatherMessage||"";return;}
  const key = focused?.dataset?.filter;
  const caret = key==="q" ? [focused.selectionStart,focused.selectionEnd] : [];
  main.innerHTML = renderView(state);
  if(quick){
    quickController.hydratePreviews();
    const host=main.querySelector("#q-work");
    host.dataset.activePoint=state.quick?.pointChoice||"";host.dataset.visit=state.quick?.eventId||"";
    for(const fold of host.querySelectorAll("details[data-q-section]"))if(folds.includes(fold.dataset.qSection))fold.open=true;
  }
  if (key) {
    const field = main.querySelector('[data-filter="'+key+'"]');
    if (field) {
      field.focus({preventScroll:true});
      if (caret.length && field.setSelectionRange) field.setSelectionRange(...caret);
    }
  }
  renderMap();
  hydratePhotos();
}

function hydratePhotos() {
  const images=[...document.querySelectorAll("img[data-photo-id]")];
  const needed=new Set(images.map(node=>node.dataset.photoId));
  for (const [id,url] of photoURLs) if (!needed.has(id)) {URL.revokeObjectURL(url);photoURLs.delete(id);}
  if(!images.length)return;
  const files=new Map(state.rows.flatMap(row=>row.data.files||[]).map(file=>[file.id,file]));
  for (const node of images) {
    const id=node.dataset.photoId;
    if (photoURLs.has(id)) {node.src=photoURLs.get(id);continue;}
    const file=files.get(id);
    if (!file) continue;
    attachmentBlob(file).then(blob=>{
      if (!node.isConnected) return;
      let url=photoURLs.get(id);
      if (!url) {url=URL.createObjectURL(blob);photoURLs.set(id,url);}
      node.src=url;
    }).catch(()=>{if(node.isConnected){node.alt="照片暂不可用，请联网同步后重试："+file.name;node.classList.add("photo-unavailable");}});
  }
}

function updateFilterOutput() {
  const holder = $("#list-results");
  if (!holder) { render({chrome:false}); return; }
  holder.innerHTML = listResults(state);
  const count = Object.values(state.filters).filter(Boolean).length;
  const button = main.querySelector('[data-action="filters"]');
  if (button) button.innerHTML = icon("filter") + "筛选" + (count?" · "+count:"");
  const reset = $("#filter-reset");
  if (reset) reset.hidden = !count;
}

function chooseView() {
  const next = location.hash.slice(1);
  const requested=next.startsWith("labels/")?"labels":next;
  if(next.startsWith("labels/"))state.labelLookup=next.slice(7);
  const view = NAV_LINKS.some(x=>x[0]===requested) ? requested : "quick";
  if (next && next!==view && next!=="workspace") history.replaceState(null,"","#"+view);
  if (view!==state.view) {
    if(state.view==="quick")quickController.stop();
    state.page=0;
    state.view=view;
    state.filters=filters.get(view)||{};
    state.moreFilters=Object.values(state.filters).some(Boolean);
    window.scrollTo(0,0);
  }
  closeMenu();
  render();
}

function go(view) {
  if (location.hash.slice(1)===view) chooseView();
  else location.hash = view;
}
async function startQuick(pointId) {
  await restoreLocalWorkspace();if(!active()){toast("本机台账尚未启用，请点击“启用本机台账”，或在Safari普通浏览窗口重新打开。");return;}
  if(dialog.open)dialog.close();
  await quickController.openFor({pointId});
  go("quick");
}
addEventListener("hashchange",chooseView);

function modal(title,body,info = {}) {
  if(info.type!=="terrain")terrainController?.stop();
  if(info.type!=="photo-gps")photoGPSController?.release();
  if(info.type!=="field-kit")fieldKitController?.suspend();
  if (!dialog.open) dialogOpener=document.activeElement;
  if (fileObject && info.type!=="file") { URL.revokeObjectURL(fileObject); fileObject=null; }
  dialogState=info;
  dialog.classList.toggle("narrow",!!info.narrow);
  dialog.innerHTML='<div class="modal-head"><h2 id="dialog-title">'+esc(title)+'</h2>'+
    '<button class="icon-button" type="button" aria-label="关闭" data-action="close">'+icon("cross")+'</button></div>'+body;
  if (!dialog.open) dialog.showModal();
  document.body.classList.add("modal-open");
  dialog.scrollTop = 0;
  hydratePhotos();
}

dialog.addEventListener("close",() => {
  document.body.classList.remove("modal-open");
  dialogState=null;
  editor=null;
  editorExtra=null;
  if (fileObject) { URL.revokeObjectURL(fileObject); fileObject=null; }
  if (dialogOpener?.isConnected) dialogOpener.focus();
});

function formError(message) {
  const node = $("#form-error");
  if (!node) { toast(message); return; }
  node.textContent=message;
  node.hidden=false;
  node.scrollIntoView({block:"nearest"});
}

function showDetail(kind,id) {
  const row=state.find(kind,id);
  if (!row) { toast("记录待核实，请检查同步状态。"); return; }
  if(isPreviousPlan(row)||isPreviousPointId(state.rows,row.data.pointId)){toast("这条记录已归档，完整数据可在“所有数据导出”中查看。");return;}
  if(kind==="projectParameter"){parameterController.handle("parameter-view",id);return;}
  if(["monitoringVisit","monitorObservation","monitorPhoto"].includes(kind)){toast("此监测功能已从本站移除，原记录保留。");return;}
  if(kind==="standardSpecies"){standardController.handle("standard-view",id);return;}
  if(kind==="samplingGroup"){microbeController.openGroupDetail(id);return;}
  if(kind==="pairingGroup"){microbeController.openPairingDetail(id);return;}
  if(kind==="storageBox"){inventoryController.handle("inventory-box",id);return;}
  if(kind==="inventoryPlacement"){inventoryController.handle("inventory-placement",id);return;}
  if(kind==="trainingRecord"){void trainingController.handle("training-record",id).catch(error=>toast(error.message));return;}
  if(kind==="analysisRun"){void analysisController.handle("analysis-view",id).catch(error=>toast(error.message));return;}
  if(kind==="instrumentReading"||kind==="measurementBatch"){void instrumentController.handle(kind==="instrumentReading"?"instrument-review":"instrument-batch",{dataset:{id}}).catch(error=>toast(error.message));return;}
  if(kind==="gpsWaypoint"){void gpsController.handle("gps-review",{dataset:{id}}).catch(error=>toast(error.message));return;}
  const heading = kind==="transfer" ? "样品交接" : KIND_LABELS[kind]+" · "+name(row);
  modal(heading,detailView(row,state)+photoHistory(row,state.rows),{type:"detail",kind,id});
}

function openEditor(kind,id,extra = {}) {
  if (!active()) { showSync(); return; }
  if (!Object.hasOwn(FIELDS,kind)) return;
  const row=id?state.find(kind,id):null;
  if (id && !row) throw new Error("记录未找到。");
  if(kind==="projectParameter"){parameterController.handle(row?"parameter-edit":"parameter-new",id);return;}
  if(["monitoringVisit","monitorObservation","monitorPhoto"].includes(kind)){toast("此监测功能已从本站移除，原记录保留。");return;}
  if(kind.startsWith("standard")){standardController.handle("standard-"+({standardSpecies:row?"edit-species":"new-species",standardBody:"edit-body",standardPhoto:"edit-photo"})[kind],id);return;}
  if(["storageBox","inventoryPlacement","coldChain"].includes(kind)){inventoryController.handle("inventory-"+({storageBox:row?"edit-box":"new-box",inventoryPlacement:row?"edit-placement":"new-placement",coldChain:row?"edit-cold":"new-cold"})[kind],id);return;}
  if(kind==="trainingRecord"){void trainingController.handle(row?"training-record":"training-new",id).catch(error=>toast(error.message));return;}
  if(kind==="analysisRun"){go("analysis");return;}
  if(["instrumentReading","measurementBatch"].includes(kind)){row?showDetail(kind,id):instrumentController.openFor();return;}
  if(kind==="gpsWaypoint"){row?showDetail(kind,id):gpsController.openFor();return;}
  if(kind==="gpsImportBatch"){if(row)showDetail(kind,id);else go("gps");return;}
  if(kind==="samplingEvent"&&row?.data.eventStatus==="进行中"){void quickController.openEvent({eventId:id}).then(()=>{dialog.close();go("quick");}).catch(error=>toast(error.message));return;}
  if(["samplingEvent","samplingSlot","fieldPhoto"].includes(kind)){if(row)showDetail(kind,id);return;}
  if(!row&&["samplingGroup","pairingGroup"].includes(kind)){void startQuick(extra.prefill?.pointId).catch(error=>toast(error.message));return;}
  const blocked = row && problems().find(op=>op.key===row.key);
  if (blocked && extra.mode!=="sync") { showConflict(blocked); return; }
  if (kind==="sample" && !row && !extra.prefill?.labelId) {if(dialog.open)dialog.close();go("labels");toast("请先选择或扫描0001–3800实体标签，再绑定实际样品。");return;}
  if (kind==="point" && !row) extra={...extra,prefill:{seasonPlan:"仅干季",...extra.prefill}};
  if (["strain","deliverable"].includes(kind) && !row) {
    const prefix=kind==="strain"?"WYS-C":"WYS-O";
    const highest=state.rows.filter(item=>item.kind===kind).reduce((value,item)=>Math.max(value,Number(String(item.data.code||"").replace(prefix,""))||0),0);
    extra={...extra,prefill:{code:prefix+String(highest+1).padStart(5,"0"),...extra.prefill}};
  }
  editor=newEditor(state.rows,kind,row,{...extra,fieldOnly:true});
  editorExtra=extra;
  const label = { new:"新建",edit:"编辑",checks:"进山检查",lab:"鉴定与测序",omics:"三类测序",review:"登记审核",correction:"数据补正",sync:"核对后修改" }[editor.mode];
  modal(label+" · "+KIND_LABELS[kind]+(row&&known(row.data.code||row.data.title)?" "+name(row):""),editor.markup(),{type:"edit"});
}

function setEditorSoilColor(current,color,message=""){
  if(editor!==current)return;const form=$("#record-form");
  for(const field of SOIL_COLOR_FIELDS){delete current.data[field];if(color[field]!==undefined)current.data[field]=color[field];if(form?.elements[field])form.elements[field].value=color[field]??"";}
  const note=$("#editor-soil-color-note");if(note)note.innerHTML=soilColorEstimateNote(color)+(message?'<p class="fine" role="status">'+esc(message)+'</p>':"");
}
async function submitRecord(form) {
  const next=editor;
  const extra=editorExtra;
  if (!next) return;
  if(next.soilPhotoBusy){formError("正在估测土壤色度，请稍候再保存。");return;}
  const submit=form.querySelector('button[type="submit"]');
  submit.disabled=true;
  try {
    const { data,note } = editorData(next,form);
    const action={new:"创建",edit:"更新",checks:"安全检查",lab:"鉴定与测序",omics:"鉴定与测序",review:"审核",correction:"补正",sync:"同步补正"}[next.mode];
    const row=await saveLocal({kind:next.kind,id:next.id,base:next.base,data,action,note,files:next.files,conflict:next.mode==="sync"});
    await weatherController?.queueContext(row);
    if (extra.trackDraft) {
      state.trackDraft=null;
      try { await writeMeta("trackDraft",null); }
      catch { toast("轨迹已保存，草稿尚未清理。"); }
    }
    if (row.kind==="track") {
      state.selectedTrack=row.id;
      state.selectedPoint="";
      state.reverse=false;
      if (state.view==="map") render();
    }
    toast("已保存到本机"+(navigator.onLine?" · 等待云端同步":" · 离线待同步"));
    if (dialog.open && editor===next) showDetail(row.kind,row.id);
  } catch (error) {
    formError(error.name==="QuotaExceededError"?"本机存储空间不足，记录尚未保存。":error.message);
  } finally { if (submit.isConnected) submit.disabled=false; }
}

function syncContent() {
  const { current,pending,style } = labels();
  const pendingIssues=problems(),offline=offlineController.getState();
  const issue=pendingIssues.filter(op=>op.problem.code!=="retired-monitoring");
  const held=pendingIssues.length-issue.length;
  const pendingOriginals=new Set(state.queue.flatMap(op=>(op.data.files||[]).map(file=>file.id))).size;
  return '<div class="modal-body" id="sync-body">'+
    '<div class="pills">'+badge(current,style==="offline"||style==="attention"||style==="auth"?"warn":"info")+badge(pending+" 次变更待同步","info")+'</div>'+
    valuesList([["最近同步（北京时间）",esc(timeLabel(lastSync))],["离线页面",offline.cacheReady?"已缓存":"待准备"],["当前页面离线接管",offline.controlled?"已启用":"待启用"],["本机台账",offline.storageReady?"已核验":"待核验"],["离线位点",offline.points+" / "+offline.totalPoints],["待同步原始附件",pendingOriginals+" 份"]])+
    '<p class="fine muted">请保持页面前台直到待同步为0且无待核对事项。每份原件按校验码核对，记录获服务器确认后移出队列；未点击保存的表单草稿不算已上传。</p>'+
    '<div class="callout">'+esc(offline.title)+'：'+esc(offline.message)+'</div><div class="callout">首次联网打开网站后会自动建立本机台账并缓存页面，显示“离线工作已就绪”即可断网采样。采样和保存不等待云端登录；联网登录项目账号后，本机记录和附件会同步上传。请在同一设备、同一浏览器继续使用。</div>'+
    (syncMessage?'<div class="callout warn">'+esc(syncMessage)+'</div>':"")+
    (held?'<div class="callout warn">有 '+held+' 条归档记录仅保存在本机。服务器已停止接收此类记录，其他采样数据可继续同步。请导出本机台账和附件备份。<div class="actions">'+btn("所有数据导出","all-data-export",{style:"small"})+'</div></div>':"")+
    (issue.length?'<section class="summary-block"><h3>同步待核实</h3><div class="file-list">'+issue.map(op=>{
      const row=state.find(op.kind,op.id);
      return '<div class="file-row"><span>'+esc(KIND_LABELS[op.kind])+' · '+esc(name(row))+'<br><small>'+esc(op.problem.message)+'</small></span>'+
      btn("核对","conflict",{style:"small",attrs:{"data-key":op.key}})+'</div>';
    }).join("")+'</div></section>':"")+
    '<div class="actions">'+btn("iPhone离线调查准备","field-kit-open")+btn("重新准备离线","prepare-offline",{icon:"offline"})+btn("立即同步","sync-now",{style:"primary",icon:"sync",attrs:{ disabled:status==="syncing" }})+
    (status==="auth"?'<a class="button" href="/signin-with-chatgpt?return_to=/" target="_top">登录 ChatGPT</a>':"")+'</div></div>';
}

function showSync() {
  modal("同步与离线",syncContent(),{type:"sync",narrow:true});
}

function syncStatus(next,message = "") {
  if(next==="syncing"&&status==="online"&&bootstrapDone&&!state.queue.length&&!dialogState)return;
  if(next===status&&message===syncMessage&&!dialogState&&active())return;
  status=next;
  if(next==="online")lastSync=new Date().toISOString();
  syncMessage=message;
  if(!active()&&/本地存储暂不可用|本机存储|indexeddb|quota|securityerror|insecure/i.test(message))offlineStorageState={ready:false,error:"浏览器未能打开本机台账，请在Safari普通浏览窗口直接打开网站后重试。"};
  renderChrome();
  if (dialogState?.type==="sync") $("#sync-body").outerHTML=syncContent();
  if(active()&&!bootstrapDone&&["online","offline","auth","storage"].includes(next))void refresh();
  if(next==="online")weatherController?.onSynced();
  if(next==="online"&&!labelsRemoteLoaded){labelsRemoteLoaded=true;labelController.load(true).catch(()=>{if(state.view==="labels")toast("云端标签暂不可用，可使用已缓存标签。");});}
  if(dialogState?.type==="field-kit")void fieldKitController?.refresh();
}

async function loadReferenceLibrary() {
  try {
    const response=await fetch("/api/field/reference-library",{cache:"no-store"});
    if (!response.ok) throw new Error("参照库暂不可用。");
    const library=await response.json();
    if (!Array.isArray(library.entries) || !library.version || library.storage!=="D1") throw new Error("参照库返回格式无效。");
    state.referenceEntries=library.entries;
    state.referenceVersion=library.version;
    state.referenceState="online";
  } catch { state.referenceState="unavailable"; }
  if (state.view==="reference") render({chrome:false});
}

function versionValue(data,key) {
  if (data[key]===null||data[key]===undefined) return UNKNOWN;
  if (key==="files") return data.files.map(file=>file.name).join("、") || UNKNOWN;
  if (key==="segments") return data.segments.flat().length+" 个坐标点";
  if (key==="checks") return Object.values(data.checks).map(item=>item.status+" "+shown(item.note)).join("、") || UNKNOWN;
  if (DATETIMES.has(key)) return timeLabel(data[key]);
  const relatedType = ({ taskId:"task",pointId:"point",sampleId:"sample",relatedId:"sample",targetId:data.targetKind })[key];
  if (relatedType) return name(state.find(relatedType,data[key]));
  return shown(data[key]);
}

function showConflict(op) {
  const local=state.find(op.kind,op.id);
  const remote=op.problem.record;
  const diff=remote?Object.keys(local.data).filter(key=>JSON.stringify(local.data[key])!==JSON.stringify(remote.data[key])):[];
  modal("同步待核实 · "+name(local),'<div class="modal-body"><p class="callout warn">'+esc(op.problem.message)+'</p>'+
    (remote?valuesList([["本机更新时间",esc(timeLabel(local.updatedAt))],["云端更新时间",esc(timeLabel(remote.updatedAt))]]):"")+
    (diff.length?'<div class="table-scroll"><table><thead><tr><th>字段</th><th>本机内容</th><th>云端内容</th></tr></thead><tbody>'+
      diff.map(key=>'<tr><td>'+esc(FIELD_NAMES[key]||key)+'</td><td>'+esc(versionValue(local.data,key))+'</td><td>'+esc(versionValue(remote.data,key))+'</td></tr>').join("")+'</tbody></table></div>':"")+
    '<div class="actions">'+btn("核对并补正","edit",{style:"primary",attrs:{...idAttrs(op.kind,op.id),"data-mode":"sync"}})+
    (remote?btn("采用云端版本","ask-cloud",{attrs:{"data-key":op.key}}):"")+'</div></div>',{type:"conflict"});
}

function confirmCloud(key) {
  const op=problems().find(item=>item.key===key);
  if (!op) return showSync();
  modal("采用云端版本",'<div class="modal-body"><p>采用云端版本后，此设备上这条记录尚未同步的更改会被替换。</p>'+
    '<div class="actions">'+btn("返回核对","conflict",{attrs:{"data-key":key}})+btn("确认采用云端","use-cloud",{style:"primary",attrs:{"data-key":key}})+'</div></div>',
    {type:"confirm",narrow:true});
}

function trackSave() {
  if (state.view==="map") render({chrome:false});
  const draft=state.trackDraft;
  if (!draft?.segments.flat().length) { toast("该草稿没有可保存的轨迹点。"); return; }
  openEditor("track",null,{trackDraft:true,prefill:{
    date:today(draft.startedAt),trackSource:"现场记录",trackPurpose:"现场实测轨迹",segments:draft.segments.filter(segment=>segment.length)
  }});
}

async function showAttachment(id) {
  const file=state.rows.flatMap(row=>row.data.files||[]).find(item=>item.id===id);
  if (!file) throw new Error("附件待核实。");
  const previous=dialogState;
  const wasOpen=dialog.open;
  toast("正在读取附件…");
  const blob=await attachmentBlob(file);
  if (dialogState!==previous || wasOpen&&!dialog.open) return;
  if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) { downloadBlob(file.name,blob); return; }
  if (fileObject) URL.revokeObjectURL(fileObject);
  fileObject=URL.createObjectURL(blob);
  modal(file.name,'<div class="modal-body"><img class="file-preview" src="'+esc(fileObject)+'" alt="'+esc(file.name)+'"><div class="actions">'+
    (previous?.type==="detail"?btn("返回记录","detail",{attrs:idAttrs(previous.kind,previous.id)}):"")+
    btn("下载照片","download-photo",{icon:"down",attrs:{"data-file":id}})+'</div></div>',{type:"file"});
}

function closeMenu() {
  $("#sidebar").classList.remove("open");
  $("#mobile-backdrop").hidden=true;
  $(".mobile-menu").setAttribute("aria-expanded","false");
}
function toggleMenu() {
  if ($("#sidebar").classList.toggle("open")) {
    $("#mobile-backdrop").hidden=false;
    $(".mobile-menu").setAttribute("aria-expanded","true");
  } else closeMenu();
}
$("#mobile-backdrop").addEventListener("click",closeMenu);

async function persistProgressUI(){await writeMeta("progressUI",structuredClone(state.progressUI));}
function reviewScope(){const entries=progressScope(state);if(!entries.length)throw Error("当前没有可操作的位点，请先调整筛选或选择。");return entries;}
async function exportProgress(format){
 const entries=reviewScope(),rows=progressExportRows(entries),date=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Shanghai"}).format(new Date());
 if(format==="csv"){const keys=Object.keys(rows[0]);download("武夷山-位点核查-"+date+".csv",csv([keys,...rows.map(r=>keys.map(k=>r[k]??""))]),"text/csv;charset=utf-8");}
 else{const {wxWorkbook}=await import("./weather-data.mjs");downloadBlob("武夷山-位点核查-"+date+".xlsx",await wxWorkbook({位点核查:rows},{format:"wuyishan-review-v1",pointIds:entries.map(e=>e.point.id),exportedAt:new Date().toISOString()}));}
}
async function selectReviewPage(all=false){
 const entries=filteredProgressEntries(state),size=[25,50,100].includes(Number(state.progressUI.pageSize))?Number(state.progressUI.pageSize):50,page=Math.min(Math.max(0,state.page||0),Math.max(0,Math.ceil(entries.length/size)-1));
 state.progressUI.selected=all?entries.map(e=>e.point.id):[...new Set([...(state.progressUI.selected||[]),...entries.slice(page*size,(page+1)*size).map(e=>e.point.id)])];await persistProgressUI();render({chrome:false});
}
const clickHandlers = {
  go:({view})=>go(view),
  menu:toggleMenu,
  close:()=>dialog.close(),
  "sync-panel":showSync,
  "workspace-shortcuts":()=>modal("桌面快捷操作",'<div class="modal-body"><dl><dt>Ctrl／⌘ + S</dt><dd>快速采样页核对并保存，仍需人工确认。</dd><dt>Alt + F</dt><dd>定位到位点搜索或气象选择。</dd><dt>Alt + E</dt><dd>导出当前位点筛选清单CSV；气象页导出当前批次CSV。</dd></dl><p>快捷键仅在宽度≥1024的桌面启用，不会清空记录。</p></div><div class="modal-foot">'+btn("关闭","close")+'</div>',{type:"shortcuts",narrow:true}),
  "progress-help":()=>modal("现场状态与统计口径",'<div class="modal-body"><p>'+esc(FIELD_STATUS_HELP)+'</p><p>“已登记待核”不表示正式科研验收完成。正式科研验收标准待项目确认，界面不把临时气象数据或不同季节的重复合并为完成。</p></div><div class="modal-foot">'+btn("关闭","close")+'</div>',{type:"progress-help"}),
  "progress-select-page":()=>selectReviewPage(false),
  "progress-select-filtered":()=>selectReviewPage(true),
  "progress-clear-selection":async()=>{state.progressUI.selected=[];await persistProgressUI();render({chrome:false});},
  "progress-export-csv":()=>exportProgress("csv"),
  "progress-export-xlsx":()=>exportProgress("xlsx"),
  "progress-weather-point":async({id})=>{await weatherController.selectPoint(id);go("weather");},
  "progress-weather-batch":async()=>{const ids=reviewScope().map(e=>e.point.id);go("weather");await weatherController.batchForPoints(ids);},
  "progress-weather-compare":async()=>{const ids=reviewScope().map(e=>e.point.id);await weatherController.compareForPoints(ids);go("weather");},

  "prepare-offline":async()=>{await restoreLocalWorkspace();await refresh({forceOfflinePreparation:true});await checkOfflineStorage(true);if(navigator.onLine)void syncNow();await offlineController.start({repair:true});},
  "offline-reload":async()=>{await saveDraftBeforePageUpdate();location.reload();},
  "site-check-update":()=>siteUpdateController.check({force:true}),
  "site-apply-update":()=>siteUpdateController.update(),
  "sync-now":syncNow,
  conflict:({key})=>{const op=problems().find(x=>x.key===key); if (op) showConflict(op); else showSync();},
  "ask-cloud":({key})=>confirmCloud(key),
  "use-cloud":async ({key})=>{await useCloud(key);showSync();toast("已采用云端版本。");},
  edit:({kind,id,mode,link,target,requirement})=>{
    let prefill;
    if (link) prefill = ({point:{taskId:link},sample:{pointId:link},transfer:{sampleId:link},measurement:{sampleId:link},strain:{sourceSampleId:link},issue:{targetKind:target,targetId:link}})[kind];
    if (!id && kind==="deliverable") prefill={...prefill,requirement};
    if (!id && kind==="strain") prefill={nationalDepositor:MONITOR_INSTITUTION,...prefill};
    openEditor(kind,id,{mode,prefill});
  },
  detail:({kind,id})=>showDetail(kind,id),
  "remove-file":({file})=>{
    if(editor.soilPhotoBusy){toast("正在估测土壤色度，请稍候再移除照片。");return;}
    if(editor.kind==="sample"&&editor.data.soilColorPhotoId===file){const form=$("#record-form"),data=form?editorData(editor,form).data:editor.data;setEditorSoilColor(editor,removeSoilPhotoEstimate(data,file));}
    editor.data.files=(editor.data.files||[]).filter(item=>item.id!==file);
    editor.files=editor.files.filter(item=>item.id!==file);
    $("#editor-files").innerHTML=renderFiles(editor.data.files);
  },
  "open-file":({file})=>showAttachment(file),
  "download-photo":async ({file})=>{
    const item=state.rows.flatMap(row=>row.data.files||[]).find(x=>x.id===file);
    if (item) downloadBlob(item.name,await attachmentBlob(item));
  },
  filters:()=>{
    state.moreFilters=!state.moreFilters;
    $(".filter-extra").hidden=!state.moreFilters;
    main.querySelector('[data-action="filters"]').setAttribute("aria-expanded",String(state.moreFilters));
  },
  "reset-filters":()=>{if(state.view==="map")state.selectedPoint="";state.filters={};filters.set(state.view,state.filters);state.page=0;render();},
  page:({page})=>{state.page=Number(page);updateFilterOutput();},
  "review-tab":({tab})=>{state.qaMode=tab;state.page=0;state.filters={};filters.set(state.view,state.filters);render();},
  "toggle-map":()=>{state.onlineLayer=!state.onlineLayer;render({chrome:false});},
  "map-layer":({layer})=>{
    state.selectedPoint="";
    state.filters=layer?{mapLayer:layer}:{};
    filters.set("map",state.filters);
    state.moreFilters=false;
    render({chrome:false});
  },
  "map-point":({id})=>{
    if (dialog.open) dialog.close();
    state.selectedPoint=id;state.selectedTrack="";state.reverse=false;
    const position=state.fieldRows.find(row=>row.id===id);
    state.filters=position?.kind==="point"&&!position.data.plannedId?{mapLayer:"added"}:{};
    filters.set("map",state.filters);
    go("map");
  },
  "map-track":({id})=>{if (dialog.open) dialog.close();state.selectedTrack=id;state.selectedPoint="";state.reverse=false;go("map");},
  "map-body":({id})=>clickHandlers["map-point"]({id}),
  "map-focus":({id})=>{
    if(!mapRecordRows(state).some(row=>row.id===id))return;
    state.selectedPoint=id;
    render({chrome:false});
    document.querySelector(".map-point-card")?.scrollIntoView({block:"nearest"});
  },
  "track-import":()=>batchImporter.open({tracks:true}),
  "batch-import":()=>batchImporter.open(),
  "excel-import":()=>batchImporter.open(),
  "sampling-plan":({id})=>startQuick(id),
  "legacy-sampling-plan":({id})=>{if (!active()) {showSync();return;}samplingPlanner.open(id);},
  "microbe-new":({id})=>startQuick(id),
  "microbe-pair":({id})=>startQuick(id),
  "microbe-group":({id})=>microbeController.openGroupDetail(id),
  "microbe-pair-detail":({id})=>microbeController.openPairingDetail(id),
  "fungus-detail":({key,page})=>{
    const group=buildFungiCatalog(state.rows).groups.find(item=>item.key===key);
    if (group) modal(group.label+" · 照片与采样位置",renderFungusDetail(group,state,{page:Number(page)||0}),{type:"fungus",key});
  },
  "fungus-photo-page":({key,page})=>clickHandlers["fungus-detail"]({key,page}),
  "reference-detail":({id})=>{
    const entry=state.referenceEntries.find(item=>item.id===id);
    if (entry) modal(entry.chineseName||entry.scientificName,renderReferenceDetail(entry,state),{type:"reference",id});
  },
  "reference-review":({id})=>{
    const entry=state.referenceEntries.find(item=>item.id===id);
    if (!entry) return;
    const prior=state.rows.find(row=>row.kind==="referenceReview" && row.data.referenceId===id);
    openEditor("referenceReview",prior?.id,{prefill:{title:entry.scientificName,referenceId:id,referenceVersion:entry.version,referenceStatus:prior?.data.referenceStatus||"待复核",date:today()}});
  },
  "reference-export":()=>download("武夷山-大型真菌鉴定参照库-"+today()+".csv",csv(referenceExportTable(searchReferences(state.referenceEntries,state.filters))),"text/csv;charset=utf-8"),
  "reference-apply":({id})=>{
    const entry=state.referenceEntries.find(item=>item.id===id);
    if (!entry) return;
    const samples=state.rows.filter(row=>row.kind==="sample" && row.data.organismGroup===(entry.referenceGroup||"大型真菌") && row.data.idStatus!=="已确认");
    modal("关联参照资料到待鉴定样品",'<div class="modal-body"><p>选用 '+esc(entry.scientificName)+' 作为人工核对的候选资料，下一步需核对并保存样品鉴定记录。</p><p class="fine muted">已确认的样品不在此处改写；需要补正时请从样品详情处理。</p><label class="field"><span>样品编号</span><select id="reference-sample">'+samples.map(row=>'<option value="'+esc(row.id)+'">'+esc(row.data.code||row.id)+'</option>').join("")+'</select></label></div><div class="modal-foot">'+btn("取消","close")+btn("编辑待复核鉴定","reference-use",{style:"primary",attrs:{"data-id":id,disabled:!samples.length}})+'</div>',{type:"reference-link",id});
  },
  "reference-use":({id})=>{
    const entry=state.referenceEntries.find(item=>item.id===id),sample=state.find("sample",$("#reference-sample")?.value);
    if (!entry || !sample || sample.data.organismGroup!==(entry.referenceGroup||"大型真菌") || sample.data.idStatus==="已确认") throw new Error("请选择同类群且尚未确认鉴定的样品。");
    const citation=entry.sources.map(source=>[source.title,source.doi,source.pages,source.url].filter(Boolean).join("；")).join("\n");
    openEditor("sample",sample.id,{mode:"lab",prefill:{referenceId:id,referenceVersion:entry.version,latin:entry.scientificName,species:entry.chineseName||"",idStatus:"初步鉴定",idBasis:"人工选用文献候选，尚未完成物种鉴定。\n参照资料："+id+" / "+entry.version+"\n"+citation}});
  },
  "track-save":trackSave,
  "track-reverse":()=>{state.reverse=!state.reverse;render({chrome:false});},
  "track-export":()=>{
    const row=state.find("track",state.selectedTrack);
    if (!row) return;
    const label=name(row)+(state.reverse?"-返航":"");
    download(safeFilename(label)+".gpx",createGPX(label,selectedSegments()),"application/gpx+xml;charset=utf-8");
  },
  export:({kind})=>{
    const rows=exportTable(state,kind);
    if (rows.length) download("武夷山-"+(KIND_LABELS[kind]||"变更日志")+"-"+today()+".csv",csv(rows),"text/csv;charset=utf-8");
  },
  "field-export":async()=>{
    const XLSX=await import("./vendor/xlsx.mjs"),book=XLSX.utils.book_new();
    const datasets=[["样品台账","sample"],["采样事件","samplingEvent"],["GPS航点","gpsWaypoint"],["GPS原文件批次","gpsImportBatch"],["土壤读数","instrumentReading","soil"],["水质读数","instrumentReading","water"],["仪器批次","measurementBatch"],["三重复采样组","samplingGroup"],["真菌成套配对","pairingGroup"],["实际子实体","samplingBody"],["待采位置及缺样","samplingSlot"],["照片关联清单","fieldPhoto"],["交接链路","transfer"]];
    for(const [title,kind,instrumentKind] of datasets){
      if(!FIELDS[kind])continue;
      const ctx={...state,filters:{},rows:instrumentKind?state.rows.filter(row=>row.kind!==kind||row.data.instrumentKind===instrumentKind):state.rows},data=exportTable(ctx,kind),sheet=XLSX.utils.aoa_to_sheet(data);
      for(const [address,cell] of Object.entries(sheet))if(!address.startsWith("!")&&cell.t==="s")cell.z="@";
      sheet["!cols"]=data[0].map(()=>({wch:22}));
      sheet["!autofilter"]={ref:XLSX.utils.encode_range({s:{r:0,c:0},e:{r:Math.max(0,data.length-1),c:data[0].length-1}})};
      XLSX.utils.book_append_sheet(book,sheet,title);
    }
    const bytes=XLSX.writeXLSX(book,{bookType:"xlsx",type:"array",compression:true});
    downloadBlob("武夷山-实际采样与检测关联台账-"+today()+".xlsx",new Blob([bytes],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));
  },
  "report-download":()=>download("武夷山-调查台账汇总-"+today()+".txt",reportText(state)),
  "record-history":async({kind,id})=>{
    const result=await fieldAPI("/history?kind="+encodeURIComponent(kind)+"&id="+encodeURIComponent(id));
    modal("服务器修改前后记录",'<div class="modal-body"><p class="fine muted">历史版本升级前未保存的快照不会补造。下方显示最近请求范围内至多50条记录。</p>'+result.snapshots.map(item=>'<details class="summary-block"><summary>'+esc(item.at)+" · "+esc(item.actor)+'</summary><h3>修改前</h3><pre class="report-text">'+esc(item.before?JSON.stringify(item.before,null,2):"首次创建，无修改前数据")+'</pre><h3>修改后</h3><pre class="report-text">'+esc(JSON.stringify(item.after,null,2))+'</pre></details>').join("")+(result.snapshots.length?"":'<p>该记录尚无服务器快照；本机日志仍保留在原记录详情内。</p>')+(result.more?'<p>仍有后续快照，可下载账号台账备份查看完整数据。</p>':"")+'</div><div class="modal-foot">'+btn("关闭","close")+'</div>',{type:"history"});
  },
  "ledger-backup":async()=>{
    const backup=await fieldAPI("/backup");
    download("武夷山-账号台账备份-"+today()+".json",JSON.stringify(backup,null,2),"application/json;charset=utf-8");
    toast("台账已导出；附件原文件、标签及其他服务表不在此备份中。");
  },
  "copy-report":async ()=>{
    try { await navigator.clipboard.writeText(reportText(state)); toast("报告正文已复制。"); }
    catch {
      const node=$("#report-text");
      if (!node) return;
      const range=document.createRange();
      range.selectNodeContents(node);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      toast("已选中报告正文，可直接复制。");
    }
  }
};

document.addEventListener("click",async event=>{
  const handler=event.target.closest("[data-action]");
  if (!handler) return;
  try {
    if(handler.dataset.action==="terrain-open"){terrainController.open(quickController.terrainContext());return;}
    if(handler.dataset.action.startsWith("terrain-")){await terrainController.handle(handler.dataset.action);return;}
    if(handler.dataset.action.startsWith("bulu-")){await stepController.handle(handler.dataset.action,handler);return;}
    if(handler.dataset.action.startsWith("field-kit-")){await fieldKitController.handle(handler.dataset.action);return;}
    if(handler.dataset.action.startsWith("wx-")){await weatherController.handle(handler.dataset.action,handler);return;}
    if(await photoGPSController.handle(handler.dataset.action,handler))return;
    if(parameterController.handle(handler.dataset.action,handler))return;
    if(labelController.handle(handler.dataset.action,handler.dataset))return;
    if(await quickController.handle(handler.dataset.action,handler))return;
    if(/^(all-data-export|data-export-|reference-)/.test(handler.dataset.action))await ensureReferences();
    if(await dataExportController.handle(handler.dataset.action,handler))return;
    if(await instrumentController.handle(handler.dataset.action,handler))return;
    if(await gpsController.handle(handler.dataset.action,handler))return;
    if(standardController.handle(handler.dataset.action,handler))return;
    if(inventoryController.handle(handler.dataset.action,handler))return;
    if(await trainingController.handle(handler.dataset.action,handler))return;
    if(await analysisController.handle(handler.dataset.action,handler))return;
    await clickHandlers[handler.dataset.action]?.(handler.dataset,handler);
  }
  catch (error) { toast(error.message || "操作待重试。"); }
});

document.addEventListener("submit",event=>{
  if (event.target.id==="record-form") { event.preventDefault(); void submitRecord(event.target); }
});

document.addEventListener("input",event=>{
  if(event.target.name==="soilMunsellCode"&&event.target.form?.id==="record-form"){const status=event.target.form.elements.soilColorStatus;if(status)status.value=event.target.value.trim()?"人工填写":"待核实";}
  if (event.target.dataset.filter!=="q") return;
  if(state.view==="map")state.selectedPoint="";
  state.filters.q=event.target.value;
  filters.set(state.view,state.filters);
  state.page=0;
  updateFilterOutput();
});
document.addEventListener("change",async event=>{
  const target=event.target;
  if (target.dataset.change==="progress-status") {state.progressStatus=target.value;state.progressUI.status=target.value;state.page=0;await persistProgressUI();render({chrome:false});}
  if(target.dataset.progressPoint){const selected=new Set(state.progressUI.selected||[]);target.checked?selected.add(target.dataset.progressPoint):selected.delete(target.dataset.progressPoint);state.progressUI.selected=[...selected];await persistProgressUI();render({chrome:false});}
  if(target.dataset.progressFilter){state.progressUI[target.dataset.progressFilter]=target.value;state.page=0;await persistProgressUI();render({chrome:false});}
  if(target.dataset.change==="progress-size"){state.progressUI.pageSize=Number(target.value);state.page=0;await persistProgressUI();render({chrome:false});}
  if(target.dataset.change==="progress-page"){state.page=Number(target.value);render({chrome:false});}
  if (target.dataset.filter && target.dataset.filter!=="q") {
    if(state.view==="map")state.selectedPoint="";
    state.filters[target.dataset.filter]=target.type==="checkbox"?target.checked:target.value;
    if (target.dataset.filter==="dateUnknown"&&target.checked) { state.filters.dateStart=""; state.filters.dateEnd=""; }
    if (["dateStart","dateEnd"].includes(target.dataset.filter)&&target.value) state.filters.dateUnknown=false;
    filters.set(state.view,state.filters);
    state.page=0;
    render({chrome:false});
  }
  if (target.dataset.change==="track-select") { state.selectedTrack=target.value;state.selectedPoint="";state.reverse=false;render({chrome:false}); }
  if (target.dataset.change==="target-kind") updateTargets(target.form,state.rows);
  if (target.hasAttribute("data-files") && editor) {
    const current=editor,form=target.form,submit=form?.querySelector('button[type="submit"]');
    if(current.soilPhotoBusy){formError("正在处理上一张土壤照片，请稍候。");target.value="";return;}
    try {
      const draft=Array.from(target.files).map(fileDraft);
      if ((editor.data.files?.length||0)+draft.length>16) throw new Error("每条记录最多可添加 16 个附件。");
      editor.files.push(...draft);
      editor.data.files=[...(editor.data.files||[]),...draft.map(({blob,...meta})=>meta)];
      $("#editor-files").innerHTML=renderFiles(editor.data.files);
      const photo=draft.find(file=>file.type.startsWith("image/"));
      if(photo&&current.kind==="sample"&&isSoilSample(current.data)&&form){
        current.soilPhotoBusy=true;if(submit)submit.disabled=true;
        try{const estimate=await analyzeSoilPhoto(photo.blob);if(editor===current&&form.isConnected)setEditorSoilColor(current,applySoilPhotoEstimate(editorData(current,form).data,estimate,photo.id),estimate.warning);}
        catch(error){if(editor===current&&form.isConnected)setEditorSoilColor(current,editorData(current,form).data,"原图已加入本页附件，色度未更新："+error.message);}
      }
    } catch(error) { formError(error.message); }
    finally{current.soilPhotoBusy=false;if(submit?.isConnected)submit.disabled=false;target.value="";}
  }
});

async function refresh({forceOfflinePreparation=false}={}) {
  const { records,queue,events } = await snapshot();
  const syncAt=await readMeta("lastSync");
  state.rows=records.map(displayPlanRecord).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
  lookup=new Map(state.rows.map(row=>[row.key,row]));
  state.fieldRows=currentFieldRows(state.rows);
  state.queue=queue;
  state.events=events;
  lastSync=syncAt;
  if (!bootstrapDone && active()) {
    bootstrapDone=true;
    state.trackDraft=await readMeta("trackDraft") || null;
    state.progressUI={pageSize:50,selected:[],...await readMeta("progressUI")};
  }
  // Bundled sampling points are prepared locally even while cloud authentication waits.
  // Bootstrap outbox entries yield to existing server records during pull.
  if(active()&&!preparingOfflineData){
    preparingOfflineData=true;
    try {
      const planned=await prepareOfflineData(state.rows);
      state.planWarning=planned.pointWarnings;
      if(planned.records.length)await saveLocalBatch(planned.records,[],{bootstrap:true});
    }catch(error){state.planWarning="本机位点尚未全部准备完成，可点击重新准备离线重试。"+error.message;}
    finally{preparingOfflineData=false;}
  }
  if(!labelsInitialized&&active()){labelsInitialized=true;await labelController.load(false);}
  if(!quickInitialized&&active()){quickInitialized=true;await quickController.load();}
  await checkOfflineStorage();
  await weatherController?.load();
  render({preserveQuickFocus:true});
  if (dialogState?.type==="sync") $("#sync-body").outerHTML=syncContent();
  if (dialogState?.type==="field-kit")void fieldKitController?.refresh();
}

chooseView();
initialize({onUpdate:refresh,onStatus:syncStatus}).catch(error=>{if(!active()&&["SecurityError","QuotaExceededError","InvalidStateError"].includes(error.name))offlineStorageState={ready:false,error:"浏览器暂时无法保存本机台账，请在Safari普通窗口打开网站后重试。"};syncStatus("offline",error.message);});
void offlineController.start();
siteUpdateController.start();
addEventListener("pageshow",()=>{void checkOfflineStorage(true);void offlineController.check();});
document.addEventListener("visibilitychange",()=>{if(!document.hidden){void checkOfflineStorage(true);void offlineController.check();}});


// Safari may resize the visual viewport without changing the layout viewport.
function adjustQuickKeyboard(){
  const v=window.visualViewport,input=document.activeElement;
  const typing=state.view==="quick"&&input?.matches("input,textarea")&&main.contains(input);
  const h=typing&&v?Math.max(0,window.innerHeight-v.height-v.offsetTop):0;
  document.documentElement.style.setProperty("--q-keyboard",Math.round(h)+"px");
  if(!typing||!v)return;
  const r=input.getBoundingClientRect(),top=v.offsetTop+104,bottom=v.offsetTop+v.height-98;
  if(r.bottom>bottom||r.top<top)window.scrollBy(0,r.top-(top+Math.max(0,(bottom-top-r.height)/2)));
}
window.visualViewport?.addEventListener("resize",adjustQuickKeyboard);
window.visualViewport?.addEventListener("scroll",adjustQuickKeyboard);
document.addEventListener("focusin",()=>requestAnimationFrame(adjustQuickKeyboard));
document.addEventListener("focusout",()=>requestAnimationFrame(adjustQuickKeyboard));

// Desktop shortcuts never bypass the review dialog or a modal being edited.
document.addEventListener("keydown",event=>{
 if(window.innerWidth<1024||event.isComposing||dialog.open)return;
 const key=event.key.toLowerCase();
 if((event.ctrlKey||event.metaKey)&&key==="s"&&state.view==="quick"){event.preventDefault();void quickController.handle("quick-save-page");}
 else if(event.altKey&&key==="f"){const input=state.view==="progress"?$("#progress-search"):state.view==="weather"?document.querySelector('[data-wx="pointId"]'):$("#q-number");if(input){event.preventDefault();input.focus();}}
 else if(event.altKey&&key==="e"&&["progress","weather"].includes(state.view)){event.preventDefault();void(state.view==="progress"?exportProgress("csv"):weatherController.handle("wx-export-scope-csv")).catch(error=>toast(error.message));}
});
