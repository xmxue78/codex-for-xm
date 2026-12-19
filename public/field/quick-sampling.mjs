import {parseFieldNumber,fieldNumberCode,sampleDisplayCode,fillGroupNumbers,nextGroupNumber,groupNumberGaps,allDraftNumberEntries} from "./numbering.mjs";
import {fieldStatusBadge} from "./field-status.mjs";
import {renderStepLocation} from "./two-step.mjs";
import { displayPlanRecord, activeDraft, currentFieldRows, findPlanPoint, isPreviousPlan, isPreviousPointId, planPointLabel } from "./plan.mjs";
import { btn,badge,esc,options,today,downloadBlob,csv,timeLabel } from "./ui.mjs";
import { fileDraft,readMeta,writeMeta,attachmentBlob } from "./storage.mjs";
import { MICROBE_SAMPLE_TYPES, microbePairingSpec, fieldPointSamplingProgress, validateMicrobeRecord } from "./microbe-schema.mjs";
import { QUICK_OPTIONS,validateQuickData,validateQuickLinks,quickManualCode } from "./quick-sampling-schema.mjs";
import { quickPhotoBatches,createQuickPhotoArchive } from "./quick-photo-export.mjs";
import { activeCode,resolveQuickPoint,renderQuickPointPicker,matchesPlan } from "./quick-points.mjs";
import { parseLabel } from "./labels.mjs";
import jsQR from "./vendor/jsqr.mjs";
import { WUYI_VEGETATION,WUYI_HABITATS,WUYI_HABITAT_SOURCE,QUICK_SAMPLING_CHOICES,QUICK_UPLOAD_TEMPLATES } from "./field-options.mjs";
import { isSoilSample,soilColorValues,validateSoilColor } from "./soil-color-schema.mjs";
import { analyzeSoilPhoto,applySoilPhotoEstimate } from "./soil-color.mjs";
import { renderQuickSoilColor,soilColorReferenceLinks } from "./soil-color-ui.mjs";
import { TERRAIN_FIELDS,terrainManualPatch,validateTerrainData } from "./terrain-schema.mjs";

import {renderWeatherSnippet} from "./weather-view.mjs";
export const QUICK_MATERIALS={RS:"根际土",BS:"非根际土",WT:"水体",LF:"植物叶片",BK:"树皮",RK:"岩石表面",RKS:"岩石周边土壤",DW:"腐木",CAP:"菌盖",STI:"菌柄",FSB:"真菌着生基质",FSC:"着生基质对照",SED:"底泥",SHS:"岸边土壤",MYC:"菌际土"};
const qRows=(rows,kind)=>quickIndex(rows).kind.get(kind)||[];
const qId=()=>crypto.randomUUID();
const qCandidate=(kind,data,id=qId())=>({id,kind,data,selected:true});
const qLabel=value=>typeof value==="string"&&/^\d{4}$/.test(value)&&Number(value)>=1&&Number(value)<=3600;
const qCollected=row=>row.data.sampleStatus==="已采集"||["已采集","已入库","审核合格"].includes(row.data.sampleLifeStatus);
const qActive=row=>row.kind==="sample"&&!["作废","不适用"].includes(row.data.sampleLifeStatus);
import {quickIndex,slotReport,activeSample,quickTotals} from "./quick-index.mjs";
export function makeQuickGroup({rows,event,sampleTypeCode,pair=false,mode,substrate="",microhabitat="",depthCm=null}) {
  if(!event||event.kind!=="samplingEvent"||event.data.eventStatus==="已结束")throw new Error("请先选择采样点并开启本次采样事件。");
  validateQuickData("samplingEvent",event.data);if(!rows.some(row=>row.kind==="point"&&row.id===event.data.pointId))throw new Error("本次采样事件的采样点不存在。");
  const scheme=mode==="water"||sampleTypeCode==="WATER_SET"?"water3":pair||mode==="fungal"||sampleTypeCode==="FUNGAL_SET"?"fungal4":"",spec=scheme?microbePairingSpec({pairingScheme:scheme}):null,codes=spec?.codes||[sampleTypeCode];
  const coverage=fieldPointSamplingProgress([quickIndex(rows).byKey.get("point:"+event.data.pointId),...(quickIndex(rows).point.get(event.data.pointId)||[])],event.data.pointId),types=new Set([...coverage.types.map(type=>type.code),...codes]);if(types.size>10)throw new Error("每个位点选择6–10种类型；新增这组会超过10种，请核对已有采样组。");
  const base={pointId:event.data.pointId,eventId:event.id,date:today(event.data.startedAt),people:event.data.people||"",samplingTeam:event.data.samplingTeam||"",substrate,microhabitat,depthCm,files:[]},records=[],repeats=spec?.replicates||3;
  const pairing=spec?qCandidate("pairingGroup",{...base,code:"TEMP-"+qId(),pairingScheme:scheme,groupStatus:"计划中"}):null;
  if(pairing)records.push(pairing);
  const bodies=spec?Array.from({length:repeats},(_,index)=>qCandidate("samplingBody",{...base,code:"TEMP-"+qId(),pairingGroupId:pairing.id,bodyOrdinal:index+1,bodyStatus:"待现场选择",independenceBasis:""})):[];
  records.push(...bodies);
  for(const code of codes){
    const type=MICROBE_SAMPLE_TYPES.find(item=>item.code===code);if(!type||type.legacy)throw new Error("请选择本次实际采样类型。");
    const sampleType=code==="LF"?"植物叶片":type.name,group=qCandidate("samplingGroup",{...base,code:"TEMP-"+qId(),sampleType,sampleTypeCode:code,targetReplicates:repeats,groupStatus:"计划中",pairingGroupId:pairing?.id||""});records.push(group);
    for(let replicate=1;replicate<=repeats;replicate++)records.push(qCandidate("samplingSlot",{...base,code:"SLOT-"+qId(),samplingGroupId:group.id,pairingGroupId:pairing?.id||"",samplingBodyId:bodies[replicate-1]?.id||"",sampleType,sampleTypeCode:code,replicate,slotStatus:"待采样",missingReason:""}));
  }
  const collection=[...rows,...records];for(const row of records){if(row.kind==="samplingSlot")validateQuickData(row.kind,row.data);else validateMicrobeRecord(row.kind,row.data,collection);validateQuickLinks(row.kind,row.data,collection);}
  return {records,selectedId:pairing?.id||records.find(row=>row.kind==="samplingGroup").id};
}
export function quickGroupSlots(rows,id) {
  if(!id)return [];
  return [...(quickIndex(rows).slots.get(id)||[])].sort((a,b)=>a.data.replicate-b.data.replicate||["RS","BS","CAP","STI","FSB","MYC","WT","SED","SHS"].indexOf(a.data.sampleTypeCode)-["RS","BS","CAP","STI","FSB","MYC","WT","SED","SHS"].indexOf(b.data.sampleTypeCode));
}
export function makeQuickSamples({slots,rows,entries,omics={},soilColors={},team,confirmed,independent,people,season="干季",time=new Date().toISOString()}) {
  if(!confirmed)throw new Error("请先核对本次手填样品编号及实际样品。");
  if(new Set(slots.map(slot=>slot.data.eventId)).size>1||new Set(slots.map(slot=>slot.data.pointId)).size>1)throw new Error("一次快速保存须属于同一实际采样事件和位点。");
  const used=new Set(),records=[];
  for(const slot of slots){
    const entered=String(entries[slot.id]||"").trim();if(!entered)continue;
    const parsed=parseFieldNumber(entered),code=parsed?.code;if(!code)throw new Error("样品编号的数字尾号须为1–3600，可保留字母前缀。");
    if(used.has(code)||quickIndex(rows).code.has(code))throw new Error("样品编号重复："+code+"，请核对已有样品。");used.add(code);
    if(quickIndex(rows).sample.has(slot.id))throw new Error("该重复位置已有实体样品，请核对原记录。");
    const event=quickIndex(rows).byKey.get("samplingEvent:"+slot.data.eventId);if(!event||event.data.eventStatus!=="进行中")throw new Error("本次采样事件已结束或未找到，请重新选择实际事件。");
    if(slot.data.slotStatus==="作废")throw new Error("该待采样位置已作废。");
    const soil=isSoilSample(slot)?validateSoilColor(soilColorValues(soilColors[slot.id])):{};
    const groupData=quickIndex(rows).byKey.get((slot.data.pairingGroupId?"pairingGroup:":"samplingGroup:")+(slot.data.pairingGroupId||slot.data.samplingGroupId))?.data||{},environment=Object.fromEntries(["substrate","microhabitat","depthCm"].filter(k=>Object.hasOwn(groupData,k)&&groupData[k]!==undefined).map(k=>[k,groupData[k]]));
    const candidate=qCandidate("sample",{...slot.data,...environment,...soil,code,...(parsed.label!==code?{fieldLabel:parsed.label}:{}),season,serial:Number(code),numberingMode:"manual-3600",dualOmicsPlan:omics[slot.id]?.selected?"双宏":"不纳入",dualOmicsReason:omics[slot.id]?.reason||"",samplingSlotId:slot.id,sampleStatus:"已采集",sampleLifeStatus:"已采集",originalClass:independent?"独立原始样品":"待核实",independenceBasis:independent?"调查人员现场核对为独立采样单元，非同一样品分装":"",labelConfirmation:"已核对手填编号",samplingTeam:team||"",material:QUICK_MATERIALS[slot.data.sampleTypeCode],role:"常规样",organismGroup:"其他",date:today(time),people:people||"",files:[]});validateQuickLinks("sample",candidate.data,rows);records.push(candidate);
  }
  if(!records.length)throw new Error("请至少填写一个实际已采样品的编号1–3600；缺少其余重复可后补。");
  return records;
}
export const quickSamplingSummary=quickTotals;
export function quickCoreComplete(rows,event,common={}){
  const shared={...event?.data,...common};
  if(shared.habitat&&shared.habitat!=="待核实")return true;
  if(rows.some(r=>r.kind==="fieldPhoto"&&r.data.eventId===event?.id&&r.data.files?.some(f=>f.type?.startsWith("image/"))))return true;
  const waypoint=rows.find(r=>r.kind==="gpsWaypoint"&&r.id===shared.gpsWaypointId&&r.data.pointId===event?.data.pointId&&r.data.positionSource==="照片EXIF");
  const batch=waypoint&&rows.find(r=>r.kind==="gpsImportBatch"&&r.id===waypoint.data.importBatchId);
  return !!waypoint&&[...(waypoint.data.files||[]),...(batch?.data.files||[])].some(f=>f.type?.startsWith("image/"));
}
export function quickPhotosForSample(rows,sampleId) {const sample=rows.find(row=>row.kind==="sample"&&row.id===sampleId);return sample?qRows(rows,"fieldPhoto").filter(row=>row.data.sampleId===sample.id||sample.data.samplingSlotId&&row.data.samplingSlotId===sample.data.samplingSlotId):[];}
export function quickPhotoTarget(rows,event,target="event") {
  if(!event)throw new Error("请先选择实际采样事件。");const data={pointId:event.data.pointId,eventId:event.id};if(target==="event")return data;
  const [kind,id]=target.split(":"),row=rows.find(item=>item.kind===kind&&item.id===id);if(!row||row.data.eventId!==event.id||row.data.pointId!==event.data.pointId)throw new Error("照片归档目标与当前采样事件不一致。");
  if(kind==="samplingGroup")return {...data,samplingGroupId:id,pairingGroupId:row.data.pairingGroupId||""};if(kind==="pairingGroup")return {...data,pairingGroupId:id};
  if(!["samplingSlot","sample"].includes(kind))throw new Error("请选择事件、采样组、待采位置或实体样品。");
  return {...data,samplingGroupId:row.data.samplingGroupId||"",pairingGroupId:row.data.pairingGroupId||"",samplingBodyId:row.data.samplingBodyId||"",samplingSlotId:kind==="samplingSlot"?id:row.data.samplingSlotId||"",sampleId:kind==="sample"?id:""};
}
function photoScope(photo,rows) {const d=photo.data,sample=rows.find(row=>row.kind==="sample"&&(row.id===d.sampleId||d.samplingSlotId&&row.data.samplingSlotId===d.samplingSlotId)&&qActive(row)),slot=rows.find(row=>row.kind==="samplingSlot"&&row.id===d.samplingSlotId);return sample?"样品 "+sampleDisplayCode(sample):slot?"R"+slot.data.replicate+" · "+QUICK_MATERIALS[slot.data.sampleTypeCode]+" · 待采位置":d.samplingGroupId?"当前采样组照片":d.pairingGroupId?"成套配对组":"公共生境";}
export function quickPhotoChoices(rows,event) {
  const targets=event?rows.filter(row=>["samplingGroup","pairingGroup","samplingSlot","sample"].includes(row.kind)&&row.data.eventId===event.id&&!(row.kind==="sample"&&!qActive(row))):[];
  const top=targets.filter(r=>r.kind==="pairingGroup"||r.kind==="samplingGroup"&&!r.data.pairingGroupId);
  return [["event","本次采样点环境"],...targets.map(row=>{
    const index=top.findIndex(g=>g.id===(row.data.pairingGroupId||row.data.samplingGroupId||row.id));
    const prefix=index<0?"":"第 "+(index+1)+" 组 · ";
    return [row.kind+":"+row.id,prefix+(row.kind==="sample"?"样品 "+sampleDisplayCode(row):row.kind==="samplingSlot"?"R"+row.data.replicate+" · "+QUICK_MATERIALS[row.data.sampleTypeCode]+"（待采位置）":row.kind==="pairingGroup"?microbePairingSpec(row).label:QUICK_MATERIALS[row.data.sampleTypeCode]+"采样组")];
  })];
}
function photoTargetKey(data){
  const target=data.samplingSlotId?"slot:"+data.samplingSlotId:data.sampleId?"sample:"+data.sampleId:data.samplingGroupId?"group:"+data.samplingGroupId:data.pairingGroupId?"pair:"+data.pairingGroupId:"event";
  return data.pointId+":"+data.eventId+":"+target;
}
function photoPanel(ctx,point,event,draft) {
  const photos=event?qRows(ctx.rows,"fieldPhoto").filter(row=>row.data.eventId===event.id):[],batches=quickPhotoBatches(photos);
  const link=photo=>btn("照片与环境详情","detail",{style:"small",attrs:{"data-kind":"fieldPhoto","data-id":photo.id}});
  return '<section id="quick-photo-section" class="q-card q-photos" tabindex="-1" aria-labelledby="quick-photo-heading"><div class="q-h"><h2 id="quick-photo-heading">采样照片</h2><span class="q-count">'+photos.length+' 张已保存</span></div><p class="q-field-note">一次上传，读取GPS和拍摄时间、查询历史气象，并保存原图。样品照片可在下方选择关联对象。</p><photo-environment data-point="'+esc(point.id)+'"></photo-environment>'+qSections('已保存照片 · '+photos.length,'<p class="fine muted">原图保留，照片与环境详情显示各自的定位、时间和数据来源。</p>'+btn("照片归属与保存说明","quick-help",{style:"small",attrs:{"data-kind":"photos"}})+(photos.length?'<div class="actions">'+btn("加载最近12张缩略图","quick-photo-previews")+'<label>导出批次 <select data-quick="photoExportBatch">'+options(batches.map((batch,index)=>[String(index),"第 "+(index+1)+" 批 · "+batch.length+" 张"]),String(draft.photoExportBatch||0))+'</select></label>'+btn("导出本批原图ZIP","quick-photo-export")+'</div><p class="fine muted">每批最多8张／24 MiB；原文件名及关联信息保存在包内清单。</p><div class="q-photo-grid">'+photos.slice(0,12).map(photo=>{const file=photo.data.files[0],preview=draft.previews?.[file.id];return '<article class="card card-pad">'+(preview?.url?'<img width="160" height="120" style="object-fit:contain" src="'+esc(preview.url)+'" alt="'+esc(photo.data.photoCategory)+'真实缩略图">':'<p class="fine muted">'+esc(preview?.error||"缩略图尚未加载")+'</p>')+'<p>'+esc(photo.data.photoCategory)+' · '+esc(photoScope(photo,ctx.rows))+'</p>'+link(photo)+btn("打开原图 "+file.name,"open-file",{style:"small",attrs:{"data-file":file.id}})+'</article>';}).join("")+'</div>'+(photos.length>12?'<details><summary>其余 '+(photos.length-12)+' 张照片</summary>'+photos.slice(12).map(photo=>'<p>'+esc(photo.data.files[0].name)+' · '+esc(photoScope(photo,ctx.rows))+link(photo)+'</p>').join("")+'</details>':""):'<p class="q-hint">本次访问尚未保存照片。</p>'),"photos")+'</section>';
}

const qSelect=(title,key,values,value)=>{
  const choices=[["","未记录"],...values];
  if(value&&!choices.some(item=>(Array.isArray(item)?item[0]:item)===value))choices.push([value,value+"（原记录）"]);
  return '<label class="field"><span>'+esc(title)+'</span><select data-quick="'+key+'">'+options(choices,value||"")+'</select></label>';
};
const qInput=(title,key,value,type="text")=>'<label class="field"><span>'+esc(title)+'</span><input data-quick="'+key+'" type="'+type+'" '+(type==="number"?'step="any" inputmode="decimal"':"maxlength=300")+' value="'+esc(value??"")+'"></label>';
const idAttrsQ=id=>({"data-id":id});
const qsTitle=g=>g.kind==="pairingGroup"?microbePairingSpec(g).label:QUICK_MATERIALS[g.data.sampleTypeCode]||g.data.sampleType;
const namedGroup=(g,groups)=>"第 "+(groups.indexOf(g)+1)+" 组 · "+qsTitle(g);
const qSections=(title,body,key="",open=false)=>'<details class="q-section" data-q-section="'+key+'"'+(open?' open':'')+'><summary>'+title+'</summary><div class="q-fold">'+body+'</div></details>';
const pointMark='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.8"/></svg>';
function qSlot(ctx,slot,sample,index,report) {
 const draft=ctx.quick||{},id=slot.id,d=slot.data,err=report.errors.get(id),value=draft.entries?.[id]||"";
 const name=(QUICK_MATERIALS[d.sampleTypeCode]||d.sampleType)+" · 重复 "+d.replicate;
 const input=sample?'<strong>'+esc(sampleDisplayCode(sample))+'</strong>'+btn("修改记录","edit",{style:"small",attrs:{"data-kind":"sample","data-id":sample.id}}):
 '<input type="text" autocomplete="off" inputmode="'+(/[A-Za-z]/.test(value)?'text':'numeric')+'" enterkeyhint="next" maxlength="96" data-quick-code="'+id+'" id="q-'+id+'" aria-label="第'+(index+1)+'组 '+esc(name)+' 样品编号" aria-describedby="err-'+id+'" aria-invalid="'+!!err+'" value="'+esc(value)+'" placeholder="填写首号后顺填">'+
 '<button type="button" class="q-forward" aria-label="下一格" data-action="quick-forward" data-id="'+id+'">下一格</button>';
 const extra=sample?'<span>'+esc(sample.data.dualOmicsPlan==="双宏"?"双宏 · "+(sample.data.dualOmicsReason||"依据待补充"):"已保存")+'</span>':
 '<label class="inline"><input type="checkbox" data-quick-omics="'+id+'"'+(draft.omics?.[id]?.selected?' checked':'')+'>纳入双宏分析</label><label class="field"><span>双宏选样依据</span><input type="text" data-quick-omics-reason="'+id+'" maxlength="2000" value="'+esc(draft.omics?.[id]?.reason||'')+'"></label>';
 const slotName=d.pairingGroupId?esc(QUICK_MATERIALS[d.sampleTypeCode])+' · 第'+d.replicate+'套':'重复 '+d.replicate;
 return '<div class="q-slot" data-q-slot="'+id+'"><div class="q-row"><label for="q-'+id+'">'+slotName+'</label>'+input+'</div><div class="q-err" id="err-'+id+'">'+esc(err||'')+'</div>'+
   (!sample?'<div class="q-number-tools"><small>'+(draft.autoEntries?.[id]?'顺填号，可手改':'')+'</small>'+btn("以此顺排后续","quick-reflow",{style:"small",attrs:{"data-id":id}})+'</div>':'')+
   (d.slotStatus==="待补采"||d.slotStatus==="缺失"?'<small>'+esc(d.slotStatus)+' '+esc(d.missingReason)+'</small>':'')+
   '<details class="q-extra" data-q-section="'+id+'"><summary>单份照片'+(isSoilSample(slot)?'、土色':'')+'与双宏</summary><p>关联 '+esc(name)+(sample?' · 样品 '+esc(sampleDisplayCode(sample)):' · 本次访问的重复位置')+'</p>'+
   btn(isSoilSample(slot)?"添加此份照片并估测土色":"添加此份照片","quick-photo-open",{style:"small",attrs:{"data-photo-target":(sample?"sample:"+sample.id:"samplingSlot:"+id),"data-photo-category":isSoilSample(slot)?"土壤样品":"样品"}})+extra+renderQuickSoilColor(slot,sample,draft)+'</details></div>';
}
function groupEnvironment(g,draft){
 const env={...g.data,...draft.groupEnvs?.[g.id]},control=html=>html.replaceAll('data-quick="','data-group-env="');
 return '<fieldset class="q-group-env" data-group-env-id="'+g.id+'"><legend>本组基质、微生境与深度</legend><div class="form-grid">'+
 control(qSelect("基质","substrate",["土壤","腐木","枯落物","树皮","岩石","活体植物","水体","底泥","其他"],env.substrate))+
 control(qInput("微生境","microhabitat",env.microhabitat))+control(qInput("深度（cm）","depthCm",env.depthCm,"number"))+'</div><small>未测深度留空；离开输入框后保存本组环境。</small></fieldset>';
}
function qGroup(ctx,g,index,report,ix){
 const d=ctx.quick,open=d.groupId===g.id,spec=g.kind==="pairingGroup",slots=quickGroupSlots(ctx.rows,g.id).filter(s=>s.data.slotStatus!=="作废");
 const m=report.groups.get(g.id)||{done:0,total:0,bad:0};
 const label=m.mixed?"季节或访问待核对":m.bad?'请核对 '+m.bad+' 项':m.done===m.total?'已录齐':'待补 '+(m.total-m.done);
 const next=nextGroupNumber(ctx.rows,allDraftNumberEntries(d),d.lastNumber),empty=slots.some(s=>!ix.sample.has(s.id)&&!d.entries?.[s.id]);
 const env={...g.data,...d.groupEnvs?.[g.id]},meta=[env.substrate,env.microhabitat,Number.isFinite(env.depthCm)?env.depthCm+' cm':''].filter(Boolean).join(' · ');
 const gaps=groupNumberGaps(slots.map(s=>sampleDisplayCode(ix.sample.get(s.id))||d.entries?.[s.id]));
 const body=open?'<div class="q-inside">'+groupEnvironment(g,d)+'<div class="actions q-number-actions">'+btn("填写首号／前缀","quick-prefix",{style:"small",attrs:{"data-id":g.id}})+btn("编号说明","quick-help",{style:"small",attrs:{"data-kind":"numbering"}})+'</div>'+slots.map(s=>qSlot(ctx,s,ix.sample.get(s.id),index,report)).join("")+
  '<p id="q-gap-'+g.id+'" class="q-number-gap">'+(gaps.length?'本组尾号间隙 '+gaps.join('、')+'；仅提示，不补造样品。':'')+'</p>'+
  '<div id="q-next-'+g.id+'">'+(next?btn((empty?'从 ':'下一组从 ')+next+' 继续','quick-continue',{attrs:{"data-id":g.id,"data-code":next}}):'')+'</div>'+
  '<div class="actions">'+btn("记录缺样原因","quick-missing",{style:"small"})+btn(spec?"核对配套单元":"核对本组重复",spec?"microbe-pair-detail":"microbe-group",{style:"small",attrs:idAttrsQ(g.id)})+'</div></div>':'';
 return '<article class="q-group" data-q-group="'+g.id+'"><button class="q-ghead" type="button" data-action="quick-toggle" data-id="'+g.id+'" aria-expanded="'+open+'"><span><strong>'+esc(qsTitle(g))+'</strong>'+'<small data-env-summary>'+esc(meta)+'</small>'+'</span><b data-tally>'+m.done+'/'+m.total+'</b><span data-gap>'+label+'</span><span class="q-chevron" aria-hidden="true"></span></button>'+body+'</article>';
}

function sourceOptions(ctx,kind) {
 const d=ctx.quick,ix=quickIndex(ctx.rows),event=ix.byKey.get('samplingEvent:'+d.eventId);
 if(!event)return [];
 const all=ix.event.get(event.id)||[],current=all.find(r=>r.id===d.groupId);
 const candidates=all.filter(r=>r.kind==="samplingGroup"&&current&&(r.id===current.id||r.data.pairingGroupId===current.id));
 const out=[["event","本次访问 · 共享"],["point","当前位点 · 共享"]];
 for(const g of candidates){
   const code=g.data.sampleTypeCode;
   if(kind==="water"?code!=="WT":!["RS","BS","RKS","FSB","FSC","SED","SHS","MYC"].includes(code))continue;
   const label=QUICK_MATERIALS[code]||g.data.sampleType;
   out.push(["samplingGroup:"+g.id,label+"组 · 共享"]);
   for(const s of ix.group.get(g.id)||[])if(activeSample(s)&&s.data.eventId===event.id&&s.data.pointId===event.data.pointId)
     out.push(["sample:"+s.id,label+" · 样品 "+sampleDisplayCode(s)+" · 独立"]);
 }
 return out;
}
export function quickSamplingContext(ctx,instrumentKind) {
 const d=ctx.quick||{},ix=quickIndex(ctx.rows),event=ix.byKey.get("samplingEvent:"+d.eventId),pointId=event?.data.pointId||d.pointChoice||"";
 if(!instrumentKind)return {pointId,eventId:event?.id||"",samplingGroupId:""};
 if(!event||event.data.eventStatus!=="进行中"||event.data.pointId!==d.pointChoice||!matchesPlan(ix.byKey.get("point:"+pointId)))throw Error("请先核对位点并开始本次访问。");
 const choice=sourceOptions(ctx,instrumentKind).find(([id])=>id===d[instrumentKind+"Scope"]);
 if(!choice)throw Error("请先选择本次读数的实际关联对象。");
 const [type,id]=choice[0].split(":"),r=ix.byKey.get(type+":"+id);
 const point=ix.byKey.get("point:"+pointId);
 return {instrumentKind,pointId,eventId:type==="point"?"":event.id,samplingGroupId:type==="samplingGroup"?id:r?.data.samplingGroupId||"",samplingBodyId:r?.data.samplingBodyId||"",sampleId:type==="sample"?id:"",
   sharing:type==="sample"?"独立读数":"共享读数",quickScope:activeCode(point)+" · "+(type==="point"?"":timeLabel(event.data.startedAt)+" · ")+choice[1]};
}
function qScope(ctx,kind) {
 const d=ctx.quick,opts=sourceOptions(ctx,kind);
 return '<label class="field"><span>读数关联对象</span><select data-quick="'+kind+'Scope">'+options([["","先选关联范围"],...opts],d[kind+'Scope']||"")+'</select></label><small>共用读数只记一次。单份实测请先保存样品，再选其编号。未测项留空。</small>';
}
export function renderQuickUploadWindows(ctx) {
  const context=quickSamplingContext(ctx),point=ctx.rows.find(row=>row.kind==="point"&&row.id===context.pointId),disabled=!point;
  const gps=ctx.rows.filter(row=>row.kind==="gpsWaypoint"&&row.data.pointId===context.pointId),readings=ctx.rows.filter(row=>row.kind==="instrumentReading"&&row.data.pointId===context.pointId&&(!context.eventId||!row.data.eventId||row.data.eventId===context.eventId));
  const fileControl=(kind,label,accept)=>'<label class="quick-upload-input"><span>'+label+'</span><input type="file" data-quick-upload="'+kind+'" accept="'+accept+'"'+(disabled||(['water','soil'].includes(kind)&&!ctx.quick?.[kind+'Scope'])?' disabled':'')+'></label>';
  const instrument=(kind,title)=>{
    const rows=readings.filter(row=>row.data.instrumentKind===kind&&(!row.data.eventId||row.data.eventId===context.eventId));
    return '<section class="card card-pad quick-upload"><h2>'+title+'</h2><p>选择CSV或Excel文件后自动解析，核对后保存并同步；原始文件随批次保留。</p>'+qScope(ctx,kind)+fileControl(kind,kind==="soil"?"上传土壤理化性质文件":"上传水体性质文件",".csv,.tsv,.txt,.xlsx,.xls")+'<div class="actions">'+btn("导入选项／手工补录","quick-upload-options",{style:"small",attrs:{"data-kind":kind,disabled}})+btn("下载空白CSV模板","quick-upload-template",{style:"small",attrs:{"data-kind":kind}})+'</div><p class="fine muted">本次关联 '+rows.length+' 条读数 · 已确认 '+rows.filter(row=>row.data.confirmationStatus==="已人工确认").length+' 条</p><ul class="quick-upload-records">'+rows.slice(0,4).map(row=>'<li><span>'+esc(row.data.parameterLabel)+' · '+esc(row.data.value??row.data.textValue??row.data.rawValue)+' '+esc(row.data.unit)+'</span>'+btn(row.data.confirmationStatus==="已人工确认"?"查看":"核对","instrument-review",{style:"small",attrs:{"data-id":row.id}})+'</li>').join("")+'</ul>'+(rows.length>4?'<details><summary>查看其余 '+(rows.length-4)+' 条读数</summary>'+rows.slice(4).map(row=>'<p>'+esc(row.data.parameterLabel)+" "+esc(row.data.rawValue)+" "+esc(row.data.unit)+btn("核对","instrument-review",{style:"small",attrs:{"data-id":row.id}})+'</p>').join("")+'</details>':"")+'</section>';
  };
  return '<section class="quick-section" aria-label="采样数据自动上传"><div class="card-head"><div><h2>采样数据上传</h2><p>'+(point?'文件关联采样点 '+esc(planPointLabel(point))+(context.eventId?'及当前采样事件。':'。'):'先选择采样点，再上传对应文件。')+'</p></div></div><div class="quick-upload-grid"><section class="card card-pad quick-upload"><h2>已有定位资料</h2><p>查看或核对已有航点；上传照片请使用上方“采样照片”。</p><div class="actions">'+btn("补录或查看其它定位资料","quick-gps",{style:"small",attrs:{disabled}})+'</div><p class="fine muted">本位点照片／定位记录 '+gps.length+' 条，已核对 '+gps.filter(row=>row.data.matchStatus==="已人工确认").length+' 条</p><ul class="quick-upload-records">'+gps.slice(0,4).map(row=>'<li><span>'+esc(row.data.waypointName)+'<small>'+esc(row.data.matchStatus)+(row.data.fixTime?' · '+esc(timeLabel(row.data.fixTime)):'')+(Number.isFinite(row.data.lat)?' · '+esc(row.data.lat.toFixed(5))+', '+esc(row.data.lng.toFixed(5)):"")+'</small></span>'+btn("核对","gps-review",{style:"small",attrs:{"data-id":row.id}})+'</li>').join("")+'</ul>'+(gps.length>4?'<details><summary>查看其余 '+(gps.length-4)+' 个航点</summary>'+gps.slice(4).map(row=>'<p>'+esc(row.data.waypointName)+btn("核对","gps-review",{style:"small",attrs:{"data-id":row.id}})+'</p>').join("")+'</details>':"")+'</section>'+instrument("soil","土壤理化性质")+instrument("water","水质读数")+'</div></section>';
}

function quickCommon(d,gps,event,point){return `<section class="quick-section q-common-form"><p class="q-field-note">${event?'本次访问的公共生境只填写一次，供本点各采样组共用。':'确认位点后填写公共生境，保存或建立采样组时开启本次访问。'}</p><fieldset class="quick-fields"><div class="actions q-core-save">${btn("保存并共享本次生境","quick-common")}</div>
  <div class="q-field-block"><h3>人员与生境</h3><div class="form-grid q-habitat-grid">${qSelect("生境类型","habitat",WUYI_HABITATS,d.habitat)}${qSelect("天气","weather",QUICK_OPTIONS.weather,d.weather)}${qInput("实际采样人员","people",d.people)}${qInput("实际采样队伍（可选）","samplingTeam",d.samplingTeam)}${qSelect("植被类型","vegetation",WUYI_VEGETATION,d.vegetation)}${qInput("优势树种","dominantTrees",d.dominantTrees)}</div></div>
  <div class="q-field-block"><h3>植被与地形</h3><div class="form-grid q-measure-grid">${qInput("郁闭度（%）","canopyPercent",d.canopyPercent,"number")}${qInput("植被盖度（%）","vegetationCoverPercent",d.vegetationCoverPercent,"number")}${qInput("坡度（°）","slopeDegrees",d.slopeDegrees,"number")}${qSelect("坡向","slopeAspect",QUICK_OPTIONS.slopeAspect,d.slopeAspect)}${qInput("坡向方位角（°）","aspectAzimuth",d.aspectAzimuth,"number")}${qSelect("人为干扰","disturbance",QUICK_OPTIONS.disturbance,d.disturbance)}</div><div class="actions">${btn("手机测量坡度／坡向","terrain-open",{style:"primary"})}</div><p class="fine muted">测量前可在窗口内查看苹果手机操作步骤。${d.slopeMeasureMethod?"坡度来源："+esc(d.slopeMeasureMethod)+"。":""}${d.aspectMeasureMethod?"坡向来源："+esc(d.aspectMeasureMethod)+"；"+esc(d.aspectNorthReference||"人工北向依据待记录")+"。":""}</p></div>
  <div class="q-field-block"><h3>实采位置关联（可后补）</h3><div class="form-grid"><div id="quick-location-choice">${qSelect("关联已核对的实采位置","gpsWaypointId",gps.map(row=>[row.id,(row.data.waypointName||row.data.code)+" · "+row.data.lng+", "+row.data.lat]),d.gpsWaypointId)}</div>${qInput("待补坐标的两步路标注名（可选）","pendingWaypointName",d.pendingWaypointName)}</div></div>
  <div class="actions q-common-save">${btn("保存公共信息","quick-common")}</div></fieldset><p class="fine muted">选项依据<a href="${WUYI_HABITAT_SOURCE.url}" target="_blank" rel="noopener">《${WUYI_HABITAT_SOURCE.title}》</a>整理；按本次现场观察选择。</p></section>`}

function quickMore(ctx,point,event,draft,d,progress) {
 const s=quickTotals(ctx.rows);
 return '<section class="q-more"><h3>全项目统计</h3><div class="q-numbers"><span>独立原样 <b>'+s.independent+'</b> / 至少 3600</span><span>空白对照 <b>'+s.blanks+'</b></span><span>双宏选样 <b>'+s.dualOmics+'</b> / 至少 360</span><span>待补实采位置 <b>'+s.gpsMissing+'</b></span><span>待补重复 <b>'+s.pendingSlots+'</b></span><span>已录样品 <b>'+s.actual+'</b></span><span>其余非空白样品 <b>'+Math.max(0,s.actual-s.independent-s.blanks)+'</b></span></div>'+
 '<p>已建 '+s.events+' 次访问，其中 '+s.openEvents+' 次进行中。共 '+s.photos+' 张现场照片。样品编号限 1–3600，空白对照单列。</p>'+
 (point?'<p>当前位点 '+progress.typeCount+' / 6–10 类 · 已采 '+progress.collected+' 份 · 重复达标 '+progress.readyTypes+' 类 · 已建组待补 '+progress.missing+' 份</p>':'')+
 btn('所有数据导出','all-data-export')+(event?`<section class="card card-pad quick-section"><h2>审核人</h2><p>审核人登录同一账号，联网同步后可在上方打开已保存的位点页面，修改公共信息或点击样品“修改记录”。</p><div class="form-grid">${qInput("审核人姓名","reviewerName",d.reviewerName)}<label class="field"><span>审核修改说明</span><textarea data-quick="reviewerNotes" maxlength="2000">${esc(d.reviewerNotes||"")}</textarea></label></div><div class="actions">${btn("保存审核修改","quick-review-save")}</div>${d.reviewedAt?'<p class="fine muted">最近审核保存：'+esc(timeLabel(d.reviewedAt))+'</p>':""}</section>`:'')+
 '<p>'+soilColorReferenceLinks()+'</p></section>';
}
export function renderQuickSamplingPage(ctx) {
 const ix=quickIndex(ctx.rows),draft=ctx.quick||{};
 const event=ix.byKey.get("samplingEvent:"+draft.eventId);
 let point=ix.byKey.get("point:"+(event?.data.pointId||draft.pointChoice));
 if(!matchesPlan(point))point=null;else point=displayPlanRecord(point);
 const effective=point&&event?.data.pointId===point.id?event:null;
 const local=point?ix.point.get(point.id)||[]:[],events=local.filter(r=>r.kind==="samplingEvent");
 const rows=effective?ix.event.get(effective.id)||[]:[];
 const groups=rows.filter(r=>r.kind==="pairingGroup"||r.kind==="samplingGroup"&&!r.data.pairingGroupId);
 const d={...effective?.data,...draft.common},report=slotReport(ctx.rows,draft);
 const gps=local.filter(r=>r.kind==="gpsWaypoint"&&r.data.matchStatus==="已人工确认"&&r.data.coordinateSystem==="WGS84"&&Number.isFinite(r.data.lat)&&Number.isFinite(r.data.lng));
 const progress=fieldPointSamplingProgress(point?[point,...local]:[],point?.id);
 const visit=effective?timeLabel(effective.data.startedAt):"";
 const wet=point?.data.seasonPlan==="干湿两季";
 const season=effective?rows.find(r=>r.kind==="sample"&&["干季","湿季"].includes(r.data.season))?.data.season||draft.season||'干季':draft.season||'干季';
 const closed=effective?.data.eventStatus==="已结束";
 const more=qSections("更多",quickMore(ctx,point,effective,draft,d,progress),"more");
 const picker='<div class="q-card q-pick"><div class="q-h"><h1>'+pointMark+'当前采样点</h1>'+more+'</div>'+renderQuickPointPicker({...ctx,quick:draft})+(draft.storageWarning?'<p class="q-err">'+esc(draft.storageWarning)+'</p>':"")+
  (point?'<div class="q-sub">'+(effective?'本次访问 · '+esc(visit)+' · '+season+' · '+esc(effective.data.eventStatus):'位点已确认，可先添加照片或建立采样组。')+'</div>':'<p class="q-hint">输入物理点号或真菌样线号，确认后开始录入。</p>')+'</div>';
 const onPoint=point?'<div class="q-active">'+pointMark+'<span>当前正在录入：<strong>'+esc(activeCode(point))+'</strong></span></div>':'';
 const network=ctx.queue?.some(x=>x.problem)?"有冲突":ctx.queue?.length?"待同步":ctx.quickSynced?"已同步":"同步待核对";
 const bottom='<div class="q-dock"><div class="q-dock-in"><div class="q-states"><span id="q-local" role="status">'+(ctx.quickLocal||"本机草稿")+'</span><button type="button" data-action="sync-panel" id="q-net">'+network+'</button></div><button type="button" class="q-primary" id="q-save" data-action="quick-save-page" '+(!point||closed?'disabled':'')+'>核对并保存</button></div></div>';
 const opener='<div id="q-work" class="q-work">'+onPoint+'<div class="q-layout"><div class="q-side">'+picker;
 if(!point)return opener+'</div><div class="q-wait"><svg width="78" height="64" viewBox="0 0 78 64" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-width="2" aria-hidden="true"><path d="M4 49 23 17 39 39 51 25 74 52H4Z" fill="#e1f1e9"/><path d="m16 29 7 4 6-6m-5 25 17-16M57 6v9M52 10h10M8 58h48"/></svg><h2>本次采样组</h2><p>确认位点后，在这里逐组录入样品。</p><p>也可上传照片，自动识别采样环境。</p></div></div>'+bottom+'</div>';
 const previous=events.length?qSections("本点访问记录 · "+events.length,events.map(e=>'<div class="q-visit"><span>'+esc(timeLabel(e.data.startedAt))+' · '+esc(e.data.eventStatus)+'</span>'+btn(e.id===effective?.id?'当前':'打开','quick-resume',{style:'small',attrs:{"data-id":e.id,disabled:e.id===effective?.id}})+'</div>').join('')+(effective?btn(closed?'继续本次访问':'结束本次访问',closed?'quick-reopen':'quick-end'):'')+btn('开启另一次访问','quick-new-visit'),"history"):"";
 const gpsBlock=qSections("现场定位与气象",renderStepLocation(point,gps.find(r=>r.id===d.gpsWaypointId),false)+'<div id="quick-weather">'+(effective?renderWeatherSnippet(ctx,"samplingEvent",effective.id):renderWeatherSnippet(ctx,"point",point.id))+'</div>',"location");
 const config=wet&&!groups.length?qSelect("本次季节","season",["干季","湿季"],season):'';
 const choices=season==="湿季"?QUICK_SAMPLING_CHOICES.filter(c=>c[0]==="BS"&&wet):QUICK_SAMPLING_CHOICES;
 const add='<div class="q-add">'+config+'<div class="q-type-choice">'+qSelect("选择采样类型即建组","sampleTypeCode",choices,draft.sampleTypeCode)+'</div><div class="q-add-actions">'+btn("再建同类型组","quick-add-group",{style:"small"})+'</div><p class="q-hint">普通组3份；真菌4套12份；水域3套9份。'+(draft.numberSeed?'下一组首号 '+esc(draft.numberSeed):'')+'</p></div>';
 const sub={...ctx,rows:[point,...local],quick:draft};
 const currentGroup=groups.find(g=>g.id===draft.groupId);
 const photos=photoPanel(sub,point,effective,draft);
 const card='<div class="q-card q-collect"><div class="q-h"><h2>本次采样组</h2><span class="q-count">'+groups.length+' 组</span></div>'+
 (closed?'<p>本次访问已结束。</p>'+btn("继续本次访问","quick-reopen"):add)+
 groups.map((g,i)=>qGroup(ctx,g,i,report,ix)).join("")+
 (!groups.length?'<p class="q-hint">只录入实际采到的样品，未采的重复可留空待补。</p>':'')+
 (effective?'<div class="q-links"><p>'+esc(activeCode(point))+' · '+esc(visit)+(currentGroup?' · '+esc(namedGroup(currentGroup,groups)):'')+'</p></div>':'')+'</div>';
 const saved=draft.lastSavedAt&&!report.filled;
 const summary='<div class="q-card q-review"><div class="q-h"><h2>核对保存</h2>'+(saved?btn("下一位点","quick-next",{style:"primary"}):"")+'</div><p id="q-counts">'+countLabel(report)+'</p>'+(saved?'<p role="status">已保存到本机 · '+esc(timeLabel(draft.lastSavedAt))+'</p>':'')+'<p id="q-feedback" role="alert"></p></div>';
 const habitatSaved=!!effective&&["habitat","weather","vegetation","dominantTrees","slopeDegrees"].some(k=>effective.data[k]!==null&&effective.data[k]!==undefined&&effective.data[k]!=="");
 const habitat=habitatSaved&&!draft.commonEditing?'<section class="q-shared-habitat"><div class="q-h"><h2>本次公共生境</h2>'+btn("修改","quick-common-edit",{style:"small"})+btn("测坡度／坡向","terrain-open",{style:"small"})+'</div><p>本次访问共享'+(draft.common&&Object.keys(draft.common).length?' · 修改待保存':'')+'</p><dl>'+[["天气",d.weather],["生境",d.habitat],["植被",d.vegetation],["优势树种",d.dominantTrees],["郁闭／盖度",[d.canopyPercent,d.vegetationCoverPercent].map(n=>Number.isFinite(n)?n+'%':'未测').join(' / ')],["坡度／坡向",[Number.isFinite(d.slopeDegrees)?d.slopeDegrees+'°':'',d.slopeAspect].filter(Boolean).join(' / ')],["干扰",d.disturbance]].map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+esc(v||'待补')+'</dd></div>').join('')+'</dl></section>':qSections('本次公共生境'+(d.habitat?' · '+esc(d.habitat):''),quickCommon(d,gps,effective,point),'habitat',true);
 const followup='<div class="q-card q-followup">'+qSections('回住地后补充','<p class="q-field-note">定位关联、联网气象、仪器读数和访问记录可稍后核对补全。</p>'+gpsBlock+previous+(effective?qSections("土壤、水质读数与定位原件",renderQuickUploadWindows(sub),"readings"):'') ,'followup')+'</div>';
 return opener+photos+'<div class="q-card q-options">'+habitat+'</div></div><div class="q-body">'+card+summary+followup+'</div></div>'+bottom+'</div>';
}
function countLabel(m) {return '已填 '+m.filled+' 份　待补 '+m.missing+' 份　已保存 '+m.saved+' 份'+(m.errors.size?'　需核对 '+m.errors.size+' 项':'')}

export function createQuickSamplingController({getState,modal,saveRecord,saveBatch,onChange,toast,onGPS,onInstrument,onGPSFile,onGPSPhotoFile,onInstrumentFile,readCache=readMeta,writeCache=writeMeta,canPersist=()=>true,ensureStorage,readAttachment=attachmentBlob,download=downloadBlob,analyzeSoil=analyzeSoilPhoto}) {
  let stream,frame,busy=false,lastScan="",lastScanAt=0,previewBusy=false;
  const state=()=>getState(),draft=()=>state().quick||(state().quick={entries:{}}),rows=()=>state().rows;
  let writeChain=Promise.resolve(),envWrites=Promise.resolve(),writeTicket=0,switchRequest=null,reviewRequest=null;
  const localLabel=msg=>{state().quickLocal=msg;const span=document.querySelector("#q-local");if(span)span.textContent=msg};
  function snapshotDraft(value=draft()) {
    const {previews,pointQuery,pendingPointChoice,confirmed,storageWarning,...data}=value;
    return structuredClone(data);
  }
  async function persist() {
    if(!canPersist()){localLabel("本机草稿未保存");throw Error("本机台账尚未就绪，草稿暂未写入。")}
    const data=snapshotDraft(),ticket=++writeTicket;
    localLabel("正在存草稿");
    const op=writeChain.catch(()=>{}).then(()=>writeCache("quickSamplingDraft",data));
    writeChain=op;
    try {await op;if(ticket===writeTicket)localLabel("草稿已存本机")}
    catch(err){if(ticket===writeTicket)localLabel("草稿未存，请重试");throw err}
  }
  const visitKey=v=>v.eventId||("point:"+v.pointChoice);
  const findPoint=id=>quickIndex(rows()).byKey.get("point:"+id);
  function requirePoint(id) {
    const p=findPoint(id);
    if(!matchesPlan(p))throw Error("当前位点不属于已核对的方案，请核对编号和坐标。");
    return displayPlanRecord(p);
  }
  function focusInput(input){
    if(!input)return;
    input.focus({preventScroll:true});
    if(input.select)input.select();
    input.scrollIntoView?.({block:"center",behavior:"instant"});
  }
  function fillNumbers(id,value,{rearrange=false}={}){
    const slot=quickIndex(rows()).byKey.get("samplingSlot:"+id);if(!slot||slot.data.eventId!==draft().eventId)throw Error("请选择当前访问的重复位置。");
    const slots=quickGroupSlots(rows(),slot.data.pairingGroupId||slot.data.samplingGroupId).filter(s=>s.data.slotStatus!=="作废"),ix=quickIndex(rows());
    const result=fillGroupNumbers({slots,entries:draft().entries,automatic:draft().autoEntries,saved:new Set(ix.sample.keys()),startId:id,value,rearrange});
    draft().entries=result.entries;draft().autoEntries=result.automatic;draft().lastNumber=value;draft().numberComplete={...draft().numberComplete,[id]:true};clearConfirmation();
    for(const input of document.querySelectorAll("[data-quick-code]")){const v=draft().entries?.[input.dataset.quickCode];if(v!==undefined)input.value=v;}
    updateCounts();if(result.overflow)toast("后续编号将超出3600，已停止顺填，请核对。");return result;
  }
  function saveGroupEnvironment(id){
    const snapshot=structuredClone(draft().groupEnvs?.[id]||{});
    envWrites=envWrites.catch(()=>{}).then(async()=>{
      const group=rows().find(r=>r.id===id&&["samplingGroup","pairingGroup"].includes(r.kind)&&r.data.eventId===draft().eventId);
      if(!group)throw Error("采样组已变化，请重新打开。");
      if(Object.keys(snapshot).every(k=>JSON.stringify(snapshot[k])===JSON.stringify(group.data[k])))return;
      const saved=await saveRecord({kind:group.kind,id:group.id,base:group.revision,data:{...group.data,...snapshot},action:"更新",note:"保存本组实际基质、微生境和深度；历史样品不改写"});const label=document.querySelector('[data-q-group="'+id+'"] [data-env-summary]');if(label)label.textContent=[saved.data.substrate,saved.data.microhabitat,Number.isFinite(saved.data.depthCm)?saved.data.depthCm+" cm":""].filter(Boolean).join(" · ");
    });return envWrites;
  }
  function nextCell(id) {
    if(!draft().numberEdited?.[id]&&parseFieldNumber(draft().entries?.[id])){fillNumbers(id,draft().entries[id]);void persist().catch(e=>toast(e.message));}
    const nodes=Array.from(document.querySelectorAll("[data-quick-code]"));
    const next=nodes[nodes.findIndex(n=>n.dataset.quickCode===id)+1];
    if(next)focusInput(next);
    else {document.activeElement?.blur();document.querySelector("#q-save")?.focus({preventScroll:true})}
  }
  function keydown(e){
    if(e.key==="Enter"&&e.target.dataset?.quickCode&&!e.isComposing){e.preventDefault();nextCell(e.target.dataset.quickCode)}
  }
  function updateCounts(){
    const m=slotReport(rows(),draft()),label=document.querySelector("#q-counts");
    if(label)label.textContent=countLabel(m);
    for(const el of document.querySelectorAll("[data-q-group]")){
      const g=m.groups.get(el.dataset.qGroup);if(!g)continue;
      el.querySelector("[data-tally]").textContent=g.done+"/"+g.total;
      el.querySelector("[data-gap]").textContent=g.mixed?'季节或访问待核对':g.bad?"请核对 "+g.bad+" 项":g.done===g.total?"已录齐":"待补 "+(g.total-g.done);
    }
    for(const [gid] of m.groups){
      const slots=quickGroupSlots(rows(),gid),ix=quickIndex(rows()),gaps=groupNumberGaps(slots.map(s=>sampleDisplayCode(ix.sample.get(s.id))||draft().entries?.[s.id])),label=document.getElementById("q-gap-"+gid);
      if(label)label.textContent=gaps.length?"本组尾号间隙 "+gaps.join("、")+"；仅提示，不补造样品。":"";
      const next=nextGroupNumber(rows(),allDraftNumberEntries(draft()),draft().lastNumber),target=document.getElementById("q-next-"+gid),empty=slots.some(s=>!ix.sample.has(s.id)&&!draft().entries?.[s.id]);
      if(target)target.innerHTML=next?btn((empty?"从 ":"下一组从 ")+next+" 继续","quick-continue",{attrs:{"data-id":gid,"data-code":next}}):"";
    }
    for(const el of document.querySelectorAll("[data-quick-code]")){
      const err=m.errors.get(el.dataset.quickCode)||"";
      el.setAttribute("aria-invalid",String(!!err));
      const msg=document.getElementById("err-"+el.dataset.quickCode);if(msg)msg.textContent=err;
    }
    return m;
  }
  function goError(m){
    const [id,msg]=m.errors.entries().next().value;
    const slot=quickIndex(rows()).byKey.get("samplingSlot:"+id);
    draft().groupId=slot.data.pairingGroupId||slot.data.samplingGroupId;
    onChange();focusInput(document.getElementById("q-"+id));toast(msg);
  }
  function clearQuery(){
    draft().pointQuery="";
    const box=document.getElementById("q-number");if(box)box.value="";
    const msg=document.getElementById("q-point-error");if(msg)msg.textContent="";
  }
  function finishDialog(){const dlg=document.querySelector("#dialog");if(dlg?.open)dlg.close()}
  async function switchTo({pointId,eventId="",fresh=false}){
    const point=requirePoint(pointId),before=draft(),prev=snapshotDraft();
    const visits={...prev.visits};delete prev.visits;
    const recent={...prev.recent};delete prev.recent;
    if(prev.pointChoice){visits[visitKey(prev)]=prev;recent[prev.pointChoice]=visitKey(prev)}
    const selectedKey=eventId||(!fresh&&recent[pointId]);
    const saved=selectedKey?visits[selectedKey]:null;
    const available=(quickIndex(rows()).point.get(pointId)||[]).filter(r=>r.kind==="samplingEvent");
    const active=available.filter(r=>r.data.eventStatus==="进行中");
    const chosen=eventId||saved?.eventId;
    let selected=chosen?available.find(r=>r.id===chosen):!fresh&&!saved&&active.length===1?active[0]:null;
    if(chosen&&!selected)throw Error("原访问尚未载入，请核对同步状态。");
    const session=await readCache("sessionInfo");
    const next={entries:{},common:!selected&&session?.actor?{people:session.actor}:{},groupId:"",photoTarget:"event",...(saved?.pointChoice===point.id?saved:{}),pointChoice:point.id,eventId:selected?.id||"",confirmed:false,pointQuery:"",visits,recent};
    if(fresh)next.forceVisit=true;
    if(!chosen&&active.length>1&&!fresh&&!saved)next.pickVisit=true;
    if(selected&&!next.groupId)next.groupId=rows().find(r=>r.data.eventId===selected.id&&(r.kind==="pairingGroup"||r.kind==="samplingGroup"&&!r.data.pairingGroupId))?.id||"";
    delete visits[visitKey(next)];
    if(!prev.pointChoice&&prev.pendingLabel)next.pendingLabel=prev.pendingLabel;
    state().quick=next;
    try{await persist()}catch(error){state().quick=before;throw error}
    stop();
    for(const p of Object.values(before.previews||{}))if(p.url)URL.revokeObjectURL(p.url);
    if(selected){await restoreAlternateDraft(selected.id);applyPendingLabel();await persist()}
    onChange();
    if(next.pickVisit)toast("此点有多次进行中的访问，请在本点访问记录里选定一次。");
  }
  async function choosePoint(pointId,{eventId="",fresh=false}={}){
    await envWrites;
    const point=requirePoint(pointId);
    await requireStorage();
    const old=event()?.data.pointId||draft().pointChoice;
    const change=old&&(old!==pointId||fresh||eventId&&eventId!==draft().eventId);
    if(!change){
      clearQuery();
      if(!old||!draft().pointChoice)await switchTo({pointId,eventId,fresh});
      else onChange();
      return;
    }
    const source=findPoint(old),report=slotReport(rows(),draft());
    clearQuery();await persist();
    switchRequest={pointId,eventId,fresh,old,prior:draft().eventId};
    const target=activeCode(point);
    modal(fresh?"另开一次访问":"确认切换",'<div class="modal-body q-check"><p>正在录入 <strong>'+esc(matchesPlan(source)?activeCode(displayPlanRecord(source)):'原访问（方案待核对）')+'</strong></p><p>原访问的 '+report.filled+' 份待存编号、公共生境和关联信息已存为本机草稿。返回原访问可继续填写。</p><p>将切换至 <strong>'+esc(target)+'</strong>'+(fresh?' 的新访问':'')+'，不会携带原点的记录。</p></div><div class="modal-foot">'+btn("取消","close")+btn(fresh?"确认另开":"确认切换","quick-accept-switch",{style:"primary"})+'</div>',{type:"q-switch",narrow:true});
  }
  async function confirmTyped(){
    if(busy)return;
    busy=true;try{
      const q=document.getElementById("q-number")?.value??draft().pointQuery;
      const point=resolveQuickPoint(rows(),q);
      await choosePoint(point.id);
    }catch(error){
      const msg=document.getElementById("q-point-error");if(msg)msg.textContent=error.message;else toast(error.message);
      focusInput(document.getElementById("q-number"));
    }finally{busy=false}
  }
  function verifySeason(season,code) {
    if(season==="湿季"&&(requirePoint(draft().pointChoice).data.seasonPlan!=="干湿两季"||code!=="BS"))
      throw Error("湿季仅可录入本位点已配置的非根际土补采。");
  }
  function currentSeason(){
    const known=new Set((quickIndex(rows()).event.get(draft().eventId)||[]).filter(r=>r.kind==="sample"&&["干季","湿季"].includes(r.data.season)).map(r=>r.data.season));
    if(known.size>1)throw Error("本次访问已有不同季节的记录，请先核对。");
    return [...known][0]||draft().season||"干季";
  }
  async function reviewSave(action) {
    await envWrites;await requireStorage();
    for(const id of Object.keys(draft().groupEnvs||{}))await saveGroupEnvironment(id);
    const current=event(),p=requirePoint(draft().pointChoice);
    if(!current||current.data.pointId!==p.id)throw Error("请先建立本次采样组或保存本次公共生境。");
    if(current.data.eventStatus!=="进行中"&&action!=="quick-review-save")throw Error("请先继续本次访问。");
    const m=updateCounts();
    if(m.filled&&!quickCoreComplete(rows(),current,draft().common)){await persist();throw Error("本次公共生境或现场照片至少填写一项。当前编号已存本机草稿，请补充后再登记。");}
    if([...m.groups.values()].some(g=>g.mixed))throw Error("有重复位置关联了不同访问或季节，请先核对原始记录。");
    if(m.errors.size){goError(m);return}
    if(action==="quick-review-save"&&!String(draft().common?.reviewerName??current.data.reviewerName??"").trim())throw Error("请填写审核人姓名。");
    const missingInfo=m.slots.filter(s=>String(draft().entries?.[s.id]||"").trim()).map(s=>{
      verifySeason(currentSeason(),s.data.sampleTypeCode);
      return '<li>'+esc(QUICK_MATERIALS[s.data.sampleTypeCode])+' · R'+s.data.replicate+'　<b>'+esc(parseFieldNumber(draft().entries[s.id])?.label||draft().entries[s.id])+'</b></li>';
    }).join("");
    await persist();
    reviewRequest={action,id:current.id,pointId:p.id,entries:JSON.stringify(draft().entries||{}),revision:current.revision};
    modal(action==="quick-end"?"核对并结束访问":"核对本次采样",'<div class="modal-body q-check"><h3>'+esc(activeCode(p))+' · '+currentSeason()+'</h3><p>'+countLabel(m)+'</p><ul>'+missingInfo+'</ul>'+
       (m.filled?'<label class="inline"><input type="checkbox" id="q-original">已核对本批均为独立原样，非分装或空白对照</label><small>未勾选时原样类别保留待核实。空白位置不算已采。</small>':'<p>本次没有新编号，仅保存访问资料。</p>')+'</div><div class="modal-foot">'+btn("返回修改","close")+btn(action==="quick-end"?"确认并结束":"确认保存","quick-commit",{style:"primary"})+'</div>',{type:"q-review",narrow:true});
  }
  async function commitReview(){
    const request=reviewRequest;reviewRequest=null;
    const target=event(),independent=!!document.getElementById("q-original")?.checked;
    finishDialog();
    if(!request||target?.id!==request.id||target.revision!==request.revision||request.pointId!==draft().pointChoice||target.data.pointId!==request.pointId||request.entries!==JSON.stringify(draft().entries||{}))throw Error("访问或编号有变化，请重新核对。");
    requirePoint(request.pointId);
    const m=updateCounts();if([...m.groups.values()].some(g=>g.mixed))throw Error("关联有变化，请重新核对原始记录。");if(m.errors.size){goError(m);return}
    const shared={...target.data,...draft().common},review=request.action==="quick-review-save";
    const prepared=m.filled?makeQuickSamples({slots:m.slots,rows:rows(),entries:draft().entries||{},omics:draft().omics||{},soilColors:draft().soilColors||{},team:shared.samplingTeam,confirmed:true,independent,people:shared.people,season:currentSeason()}):[];
    if(review)draft().common={...draft().common,reviewedAt:new Date().toISOString()};
    const current=await saveCommon(target,review);
    if(prepared.length)await saveEntered(current,prepared);
    if(request.action==="quick-end"&&current.data.eventStatus!=="已结束")await saveRecord({kind:current.kind,id:current.id,base:current.revision,action:"更新",data:{...current.data,eventStatus:"已结束",endedAt:new Date().toISOString()}});
    draft().commonEditing=false;draft().lastSavedAt=new Date().toISOString();draft().lastSavedCount=prepared.length;
    await persist();onChange();toast("已保存到本机 · 新增样品 "+prepared.length+" 份");
    document.querySelector(".q-review")?.scrollIntoView?.({block:"nearest"});
  }
  const event=()=>quickIndex(rows()).byKey.get("samplingEvent:"+draft().eventId);
  function terrainContext(){const current=event(),pointId=current?.data.pointId||draft().pointChoice||"",point=findPlanPoint(rows(),pointId);return {pointId,eventId:current?.id||"",pointCode:point?.data.code||""};}
  async function applyTerrain(patch,scope){await requireStorage();const actual=terrainContext();if(actual.pointId!==scope.pointId||actual.eventId!==scope.eventId)throw new Error("当前采样点已改变，请重新打开测量窗口。");const allowed=new Set(["slopeDegrees","slopeAspect",...TERRAIN_FIELDS]);if(Object.keys(patch).some(key=>!allowed.has(key)))throw new Error("地形测量字段无效。");validateTerrainData({...event()?.data,...draft().common,...patch});draft().common={...draft().common,...patch};await persist();onChange({preserveQuickFocus:true});}
  async function associatePhotoGPS({pointId,eventId,waypointId}){await requireStorage();const scope=terrainContext();if(scope.pointId!==pointId||scope.eventId!==eventId)throw new Error("当前采样事件已改变；定位已保存，请重新核对关联。");const waypoint=rows().find(row=>row.kind==="gpsWaypoint"&&row.id===waypointId);if(!waypoint||waypoint.data.pointId!==pointId||waypoint.data.matchStatus!=="已人工确认"||waypoint.data.coordinateSystem!=="WGS84")throw new Error("请先具名核对实际WGS84定位。");draft().common={...draft().common,gpsWaypointId:waypointId,pendingWaypointName:""};await persist();if(event()){const current=event(),data=validateQuickData("samplingEvent",{...current.data,gpsWaypointId:waypointId,pendingWaypointName:""},current.data);validateQuickLinks("samplingEvent",data,rows());await saveRecord({kind:current.kind,id:current.id,base:current.revision,data,action:"更新",note:"核对现场定位后关联当前采样事件"});}onChange();}
  function stop(){if(frame)cancelAnimationFrame(frame);frame=null;stream?.getTracks().forEach(track=>track.stop());stream=null;}
  function clearConfirmation(){draft().confirmed=false;const box=document.querySelector('[data-quick="confirmed"]');if(box)box.checked=false;}
  function pageSlots(){return slotReport(rows(),draft()).slots}
  function availableSlots(){if(!draft().groupId)return [];return pageSlots().filter(s=>s.data.samplingGroupId===draft().groupId||s.data.pairingGroupId===draft().groupId)}
  async function requireStorage(){
    let failure="";try{if(ensureStorage)await ensureStorage();}catch(error){failure=error.name==="QuotaExceededError"?"本设备存储空间不足，请释放空间后重新准备离线。":"本设备未能恢复离线记录，请在Safari普通窗口重新准备离线。";}
    if(failure||!canPersist()){draft().storageWarning=failure||"本设备尚未建立可保存的台账，请点击页面上方“启用本机台账”；本机存储受限时请在Safari普通窗口打开。";onChange({pointSelection:true});throw new Error(draft().storageWarning);}
    delete draft().storageWarning;
  }
  async function ensurePoint(pointId){
    await requireStorage();
    const point=requirePoint(pointId);
    return point;
  }
  async function restoreAlternateDraft(eventId){
    if(!eventId||!currentFieldRows(rows()).some(r=>r.kind==="samplingEvent"&&r.id===eventId))return;
    const alternatives=await readCache("alternateQuickDrafts")||[],index=alternatives.findIndex(item=>item.eventId===eventId);if(index<0)return;
    const saved=alternatives[index];
    // Never consume an archive holding another visit or overwrite a different local value.
    const clash=["entries","common","omics","soilColors"].some(k=>Object.entries(saved[k]||{}).some(([id,v])=>
      Object.hasOwn(draft()[k]||{},id)&&JSON.stringify(draft()[k][id])!==JSON.stringify(v)));
    if(clash||Object.keys(saved.visits||{}).length){
      toast("另有历史草稿待核对。已保留在全量导出中，当前草稿未覆盖。");return;
    }
    draft().entries={...draft().entries,...saved.entries};draft().omics={...draft().omics,...saved.omics};draft().soilColors={...draft().soilColors,...saved.soilColors};draft().common={...saved.common,...draft().common};
    if(saved.groupId&&rows().some(row=>row.id===saved.groupId&&row.data.eventId===eventId))draft().groupId=saved.groupId;
    clearConfirmation();await persist();await writeCache("alternateQuickDrafts",alternatives.filter((_,position)=>position!==index));
  }
  function applyPendingLabel(){const pending=draft().pendingLabel;if(!pending)return false;const code=String(pending.serial).padStart(4,"0");if(!qLabel(code))throw new Error("待填标签超出0001–3600正式范围。");if(Object.values(draft().entries||{}).includes(code)){delete draft().pendingLabel;clearConfirmation();return false;}const slot=availableSlots().find(item=>!draft().entries?.[item.id]);if(!slot)return false;draft().entries={...draft().entries,[slot.id]:code};delete draft().pendingLabel;clearConfirmation();const input=document.querySelector('[data-quick-code="'+slot.id+'"]');if(input)input.value=code;return true;}
  async function ensureCurrentEvent() {
    const current=event();await requireStorage();
    const pointId=draft().pointChoice||current?.data.pointId;
    await ensurePoint(pointId);
    if(current&&current.data.pointId===pointId)return current;
    if(current)throw Error("位点已变化，请先确认切换。");
    if(draft().pickVisit)throw Error("请先在本点访问记录中选择一次访问。");
    const openVisits=(quickIndex(rows()).point.get(pointId)||[]).filter(r=>r.kind==="samplingEvent"&&r.data.eventStatus==="进行中");
    if(!draft().forceVisit&&openVisits.length>1)throw Error("存在多次访问，请先选择本次访问。");
    let selected=!draft().forceVisit&&openVisits[0];
    if(!selected){
      const id=qId(),session=await readCache("sessionInfo"),commonDraft=draft().common||{},data=validateQuickData("samplingEvent",{...commonDraft,code:"EVENT-"+id,pointId,startedAt:new Date().toISOString(),eventStatus:"进行中",people:commonDraft.people??session?.actor??"",samplingTeam:commonDraft.samplingTeam||"",files:[]});
      validateQuickLinks("samplingEvent",data,rows());
      selected=await saveRecord({kind:"samplingEvent",id,base:0,action:"创建",data});
      if(!selected||selected.id!==id||!Number.isInteger(selected.revision)||selected.revision<1)throw new Error("采样事件保存后的实际记录未返回，请刷新后核对。");
    }
    delete draft().forceVisit;draft().eventId=selected.id;draft().pointChoice=pointId;draft().groupId="";draft().photoTarget="event";
    await restoreAlternateDraft(selected.id);await persist();return selected;
  }
  async function saveCommon(current,review=false){
    if(!review&&Object.keys(draft().common||{}).every(k=>draft().common[k]===current.data[k]))return current;
    const snapshot=structuredClone(draft().common||{}),data=validateQuickData("samplingEvent",{...current.data,...snapshot},current.data);validateQuickLinks("samplingEvent",data,rows());const saved=await saveRecord({kind:current.kind,id:current.id,base:current.revision,data,action:review?"审核":"更新",note:review?("审核人："+data.reviewerName+"；"+(data.reviewerNotes||"保存本页审核修改")):""});if(!saved||!Number.isInteger(saved.revision)||saved.revision<=current.revision)throw new Error("公共信息保存后的实际版本未返回，请刷新后核对。");for(const key of Object.keys(snapshot))if(JSON.stringify(draft().common?.[key])===JSON.stringify(snapshot[key]))delete draft().common[key];await persist();return saved;}
  async function common(review=false){return saveCommon(await ensureCurrentEvent(),review);}
  async function add(pair,mode){
    if(!pair&&!mode&&!QUICK_SAMPLING_CHOICES.some(([code])=>code===draft().sampleTypeCode))throw Error("请选择本组采样类型。");
    verifySeason(currentSeason(),draft().sampleTypeCode);
    const current=await common(),made=makeQuickGroup({rows:rows(),event:current,sampleTypeCode:draft().sampleTypeCode,pair,mode,substrate:draft().substrate||"",microhabitat:draft().microhabitat||"",depthCm:draft().depthCm??null});await saveBatch(made.records);draft().groupId=made.selectedId;draft().soilScope=draft().waterScope="";delete draft().lastSavedAt;draft().entries=draft().entries||{};draft().photoTarget="event";clearConfirmation();applyPendingLabel();if(draft().numberSeed){const first=quickGroupSlots(rows(),made.selectedId).find(r=>!draft().entries?.[r.id]);if(first)fillNumbers(first.id,draft().numberSeed);delete draft().numberSeed;}await persist();onChange();
    focusInput(document.querySelector("[data-quick-code]"));}
  async function saveEntered(current,prepared){const records=prepared||makeQuickSamples({slots:pageSlots(),rows:rows(),labels:state().labels||[],entries:draft().entries||{},omics:draft().omics||{},soilColors:draft().soilColors||{},team:current.data.samplingTeam,confirmed:draft().confirmed,independent:draft().independent,people:current.data.people});await saveBatch(records);for(const row of records){delete draft().entries[row.data.samplingSlotId];if(draft().soilColors)delete draft().soilColors[row.data.samplingSlotId];}clearConfirmation();await persist();return records;}
  function scanValue(value){const id=parseLabel(value,location.origin),label=state().labels?.find(item=>item.id===id);if(!label||label.serial<1||label.serial>3600||label.status!=="未绑定"||label.sample_id)throw new Error("请扫描已缓存、未使用的0001–3600本站实体标签。");const code=String(label.serial).padStart(4,"0");if(Object.values(draft().entries||{}).includes(code))return;const slot=availableSlots().find(item=>!draft().entries?.[item.id]);if(!slot)throw new Error("本组已填满或未选择，请核对后保存。");draft().entries={...draft().entries,[slot.id]:code};clearConfirmation();void persist().catch(error=>toast(error.message));const input=document.querySelector('[data-quick-code="'+slot.id+'"]');if(input)input.value=code;toast("已读取 "+code+"，保存前仍须核对实体标签。");}
  async function camera(){stop();const holder=document.querySelector("#quick-camera-holder");holder.innerHTML='<video id="quick-camera" autoplay muted playsinline></video><p>连续扫描本组标签，完成后关闭相机并核对编号。</p>'+btn("关闭相机","quick-camera-stop");try{stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:"environment"},audio:false});const video=document.querySelector("#quick-camera");video.srcObject=stream;await video.play();const canvas=document.createElement("canvas"),context=canvas.getContext("2d",{willReadFrequently:true});const tick=()=>{if(!stream||!document.querySelector("#quick-camera")){stop();return;}if(video.readyState>=2){const scale=Math.min(1,900/video.videoWidth);canvas.width=Math.round(video.videoWidth*scale);canvas.height=Math.round(video.videoHeight*scale);context.drawImage(video,0,0,canvas.width,canvas.height);const pixels=context.getImageData(0,0,canvas.width,canvas.height),code=jsQR(pixels.data,pixels.width,pixels.height);if(code&&(code.data!==lastScan||Date.now()-lastScanAt>2500)){lastScan=code.data;lastScanAt=Date.now();try{scanValue(code.data);}catch(error){toast(error.message);}}}frame=requestAnimationFrame(tick);};frame=requestAnimationFrame(tick);}catch{holder.innerHTML='<p class="callout">相机未开启，可直接输入四位标签号；此功能不依赖浏览器蓝牙。</p>';}}
  async function previewImage(blob){
    if(typeof createImageBitmap==="function")try{return await createImageBitmap(blob);}catch{}
    const image=document.createElement("img"),url=URL.createObjectURL(blob);
    try{image.src=url;if(image.decode)await image.decode();else await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(Error("无法读取此图片格式"));});image.width=image.naturalWidth;image.height=image.naturalHeight;image.close=()=>URL.revokeObjectURL(url);return image;}catch(error){URL.revokeObjectURL(url);throw error;}
  }
  async function refreshPreviews(){
    const pending=qRows(rows(),"fieldPhoto").filter(r=>r.data.eventId===event()?.id).slice(0,12);if(!pending.some(p=>!draft().previews?.[p.data.files[0].id]))return;
    if(previewBusy)return;previewBusy=true;draft().previews=draft().previews||{};
    const photos=qRows(rows(),"fieldPhoto").filter(row=>row.data.eventId===event()?.id).slice(0,12),keep=new Set(photos.map(row=>row.data.files[0].id));
    for(const [id,preview] of Object.entries(draft().previews))if(!keep.has(id)){if(preview.url)URL.revokeObjectURL(preview.url);delete draft().previews[id];}
    try{for(const photo of photos){const file=photo.data.files[0];if(draft().previews[file.id])continue;
      let bitmap;try{const blob=await readAttachment(file);bitmap=await previewImage(blob);const scale=Math.min(1,360/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));canvas.getContext("2d").drawImage(bitmap,0,0,canvas.width,canvas.height);const small=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",0.75));if(!small)throw new Error("浏览器未生成缩略图");draft().previews[file.id]={url:URL.createObjectURL(small)};}catch(error){draft().previews[file.id]={error:"原图暂不能预览："+error.message};}finally{bitmap?.close();}onChange();}
    }finally{previewBusy=false;onChange();}
  }
  async function colorFromPhoto(file,target,photoId){
    const sample=rows().find(row=>qActive(row)&&(target.sampleId?row.id===target.sampleId:target.samplingSlotId&&row.data.samplingSlotId===target.samplingSlotId)),slot=rows().find(row=>row.kind==="samplingSlot"&&row.id===(target.samplingSlotId||sample?.data.samplingSlotId)),subject=sample||slot;
    if(!subject||!isSoilSample(subject))return "";
    try{
      const estimate=await analyzeSoil(file),latest=sample?rows().find(row=>row.kind==="sample"&&row.id===sample.id):null;
      if(latest){const data=applySoilPhotoEstimate(latest.data,estimate,photoId);await saveRecord({kind:"sample",id:latest.id,base:latest.revision,data,action:"更新",note:"土壤照片本机估测；人工色度记录保留"});if(slot&&draft().soilColors?.[slot.id])delete draft().soilColors[slot.id].estimateError;await persist();}
      else if(slot){draft().soilColors={...draft().soilColors,[slot.id]:applySoilPhotoEstimate(draft().soilColors?.[slot.id]||{},estimate,photoId)};await persist();}
      return (latest?.data.soilMunsellCode&&latest.data.soilColorStatus!=="照片估测"?"人工色度已保留，照片估测候选已记录。":"照片估测已填入对应土壤样品，请核对色号。");
    }catch(error){if(slot){draft().soilColors={...draft().soilColors,[slot.id]:{...draft().soilColors?.[slot.id],estimateError:error.message}};await persist();}return "原图已保留；色度未更新："+error.message;}
  }
  async function savePhotos(files,soilSlotId="",single=""){
    if(busy)throw new Error("正在保存，请稍后拍照。");busy=true;
    try{const current=await common(),target=quickPhotoTarget(rows(),current,single?single:soilSlotId?"samplingSlot:"+soilSlotId:draft().photoTarget||"event"),category=single?"样品":soilSlotId?"土壤样品":draft().photoCategory||QUICK_OPTIONS.photoCategory[0];let colorMessage="";
      for(const [index,file] of files.entries()){const upload=fileDraft(file);if(!upload.type.startsWith("image/"))throw new Error("拍照归档只接受实际图片。");const bytes=await file.arrayBuffer(),sha256=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),n=>n.toString(16).padStart(2,"0")).join(""),id=qId(),data=validateQuickData("fieldPhoto",{code:"PHOTO-"+id,...target,photoCategory:category,date:today(),people:current.data.people||"",sha256,files:[{id:upload.id,name:upload.name,type:upload.type,size:upload.size}]});validateQuickLinks("fieldPhoto",data,rows());await saveRecord({kind:"fieldPhoto",id,base:0,data,files:[{id:upload.id,blob:upload.blob}],action:"创建"});if(index===0&&["样品","样品基质","土壤样品"].includes(category))colorMessage=await colorFromPhoto(file,target,upload.id);}
      toast(colorMessage||"原图已保存到本机上传队列；未同步的原件仍在本设备。");onChange();await refreshPreviews();
    }finally{busy=false;}
  }
  async function exportPhotos(){const current=event();if(!current)throw new Error("请先选择实际采样事件。");const batches=quickPhotoBatches(qRows(rows(),"fieldPhoto").filter(row=>row.data.eventId===current.id)),index=Number(draft().photoExportBatch||0),batch=batches[index];if(!batch)throw new Error("照片批次已变化，请重新选择。");const blob=await createQuickPhotoArchive(batch,readAttachment);download("武夷山-事件照片-"+current.id+"-第"+(index+1)+"批.zip",blob);toast("本批实际原图及关联清单已导出。");}
  async function missingSubmit(e){
    if(e.target.id==="quick-number-start"){
      e.preventDefault();if(busy)return;const form=e.target,groupId=form.dataset.groupId,slots=quickGroupSlots(rows(),groupId),first=slots.find(s=>!quickIndex(rows()).sample.has(s.id)&&!draft().entries?.[s.id])||slots.find(s=>!quickIndex(rows()).sample.has(s.id));
      try{const value=new FormData(form).get("number");if(!parseFieldNumber(value))throw Error("数字尾号须为1–3600，支持G001-F-0001等现场编号。");if(!first)throw Error("本组已登记，请在样品记录内核对。");fillNumbers(first.id,value);await persist();finishDialog();onChange();}catch(error){const note=form.querySelector('[role="alert"]');if(note)note.textContent=error.message;}
      return;
    }
    if(e.target.id==="quick-point-search-form"){e.preventDefault();await confirmTyped();return}
    if(e.target.id!=="quick-missing-form")return;e.preventDefault();if(busy)return;busy=true;
    const form=e.target,values=new FormData(form),error=form.querySelector("#quick-missing-error"),button=form.querySelector('[type="submit"]');if(button)button.disabled=true;
    try{const slot=availableSlots().find(row=>row.id===values.get("slot"));if(!slot)throw new Error("待采样位置已变化，请重新核对。");const data=validateQuickData("samplingSlot",{...slot.data,slotStatus:String(values.get("status")||""),missingReason:String(values.get("reason")||"").trim()},slot.data);validateQuickLinks("samplingSlot",data,rows());await saveRecord({kind:slot.kind,id:slot.id,base:slot.revision,data,action:"更新",note:data.missingReason});if(draft().entries)delete draft().entries[slot.id];clearConfirmation();await persist();const dialog=form.closest("dialog");if(dialog?.open)dialog.close();toast("实际缺样原因已保存，其余真实样品可继续采集。");onChange();
    }catch(problem){if(error)error.textContent=problem.message;else toast(problem.message);}finally{busy=false;if(button)button.disabled=false;}
  }
  document.addEventListener("input",change);document.addEventListener("change",change);document.addEventListener("submit",missingSubmit);
  async function change(e){try{const target=e.target,key=target.dataset.quick;
    if(target.tagName==="SELECT"&&e.type==="input")return;
    if(target.dataset.quickOmics||target.dataset.quickOmicsReason){if(busy)throw new Error("正在保存，请稍候。");const id=target.dataset.quickOmics||target.dataset.quickOmicsReason;draft().omics={...draft().omics,[id]:{...draft().omics?.[id],...(target.dataset.quickOmics?{selected:target.checked}:{reason:target.value})}};await persist();return;}
    if("quickPointSearch" in target.dataset){
      draft().pointQuery=target.value;
      const msg=document.getElementById("q-point-error");if(msg)msg.textContent="";
      return;
    }
    if(target.dataset.slotPhoto&&e.type==="change"&&target.files?.length){
      const scope=target.dataset.sample?"sample:"+target.dataset.sample:"samplingSlot:"+target.dataset.slotPhoto;
      try{await savePhotos(Array.from(target.files),"",scope)}finally{target.value=""}
      return;
    }
    if(target.dataset.quickUpload&&e.type==="change"&&target.files?.length){
      if(busy)throw new Error("正在保存或解析，请稍候。");const kind=target.dataset.quickUpload,context=quickSamplingContext(state(),["gps","gpsPhoto"].includes(kind)?undefined:kind);
      if(!context.pointId)throw new Error("请先选择当前采样点。");busy=true;toast("正在读取并解析原始文件…");
      try{const callback=kind==="gps"?onGPSFile:kind==="gpsPhoto"?onGPSPhotoFile:onInstrumentFile;if(typeof callback!=="function")throw new Error("文件上传入口尚未接入。");await callback(target.files[0],context);}finally{busy=false;target.value="";}return;
    }
if(busy&&(key||target.dataset.groupEnv||target.dataset.quickCode||target.dataset.quickSoil||target.dataset.quickSoilPhoto||["quick-photos","quick-photos-library"].includes(target.id))){toast("正在保存，请稍候再修改。");onChange();return;}if(target.dataset.quickSoilPhoto&&e.type==="change"&&target.files?.length){try{await savePhotos(Array.from(target.files),target.dataset.quickSoilPhoto);}finally{target.value="";}return;}
    if(target.dataset.quickSoil){const id=target.dataset.soilSlot,field=target.dataset.quickSoil,slot=pageSlots().find(row=>row.id===id);if(!slot||!isSoilSample(slot)||!["soilMunsellCode","soilColorCondition","soilColorStatus"].includes(field))throw new Error("请从当前土壤样品填写色度。");const color={...draft().soilColors?.[id],[field]:target.value};if(field==="soilMunsellCode"){color.soilColorStatus=target.value.trim()?"人工填写":"待核实";const status=document.querySelector('[data-quick-soil="soilColorStatus"][data-soil-slot="'+id+'"]');if(status)status.value=color.soilColorStatus;}draft().soilColors={...draft().soilColors,[id]:color};await persist();return;}
    if(target.dataset.groupEnv){
      const id=target.closest('[data-group-env-id]')?.dataset.groupEnvId,key=target.dataset.groupEnv;
      if(!id||!["substrate","microhabitat","depthCm"].includes(key))throw Error("采样组环境关联无效。");
      const value=target.type==="number"?(target.value===""?null:Number(target.value)):target.value;
      draft().groupEnvs={...draft().groupEnvs,[id]:{...draft().groupEnvs?.[id],[key]:value}};const saving=e.type==="change"?saveGroupEnvironment(id):null;await persist();if(saving)await saving;return;
    }
    if(target.dataset.quickCode){
      const id=target.dataset.quickCode;
      if(!pageSlots().some(slot=>slot.id===id))throw Error("重复位置已变更，请重新核对。");
      const edited=!!draft().autoEntries?.[id]||!!draft().numberComplete?.[id]||!!draft().numberEdited?.[id];draft().entries={...draft().entries,[id]:target.value};if(edited)draft().numberEdited={...draft().numberEdited,[id]:true};if(draft().autoEntries)delete draft().autoEntries[id];delete draft().lastSavedAt;clearConfirmation();if(e.type==="change"&&parseFieldNumber(target.value)){if(!draft().numberEdited?.[id])fillNumbers(id,target.value);draft().numberComplete={...draft().numberComplete,[id]:true};}updateCounts();
      document.querySelector('[data-action="quick-next"]')?.setAttribute("hidden","");
      await persist();return;
    }
    if(key){
      const value=target.type==="checkbox"?target.checked:target.type==="number"?(target.value===""?null:Number(target.value)):target.value;
      if(["reviewerName","reviewerNotes","gpsWaypointId","pendingWaypointName","people","samplingTeam","weather","habitat","vegetation","dominantTrees","canopyPercent","vegetationCoverPercent","slopeDegrees","slopeAspect","aspectAzimuth","disturbance"].includes(key)){
        draft().common={...draft().common,...(["slopeDegrees","slopeAspect","aspectAzimuth"].includes(key)?terrainManualPatch(key,value):{[key]:value})};
      }else draft()[key]=value;
      if(key==="season")draft().sampleTypeCode=value==="湿季"?"BS":"";
      if(["soilScope","waterScope"].includes(key)){
        const upload=document.querySelector('[data-quick-upload="'+key.replace("Scope","")+'"]');
        if(upload)upload.disabled=!value;
      }
      if(["season","gpsWaypointId"].includes(key))onChange();
      await persist();if(key==="sampleTypeCode"&&e.type==="change"&&value){busy=true;try{await add(false);}finally{busy=false;}}return;
    }
    if(["quick-photos","quick-photos-library"].includes(target.id)&&e.type==="change"&&target.files?.length){
      try{await savePhotos(Array.from(target.files))}finally{target.value=""}
    }
  }catch(error){toast(error.message)}}
  document.addEventListener("keydown",keydown);
  function photoSelection(){
    const choices=quickPhotoChoices(rows(),event()),target=choices.some(([id])=>id===draft().photoTarget)?draft().photoTarget:"event";
    return {target,category:QUICK_OPTIONS.photoCategory.includes(draft().photoCategory)?draft().photoCategory:QUICK_OPTIONS.photoCategory[0],label:choices.find(([id])=>id===target)[1],choices,categories:QUICK_OPTIONS.photoCategory};
  }
  async function setPhotoSelection(target,category){
    if(busy)throw Error("正在保存，请稍候选择照片归属。");
    if(!quickPhotoChoices(rows(),event()).some(([id])=>id===target)||!QUICK_OPTIONS.photoCategory.includes(category))throw Error("请选择本次访问内的照片归属和类别。");
    draft().photoTarget=target;draft().photoCategory=category;await persist();
  }
  async function saveEnvironment(scope,list){
    if(busy||scope.pointId!==terrainContext().pointId||scope.eventId!==terrainContext().eventId)throw Error("请重新确认当前访问");
    if(!list.length)throw Error("请先选择照片。");
    busy=true;
    try{
      const current=await common();
      if(current.data.pointId!==scope.pointId||scope.eventId&&scope.eventId!==current.id)throw Error("访问发生变化");
      const files=[],records=[],upgrades=[],resolved=[],soil=new Map();
      let reused=0,colorMessage="";
      for(const entry of list){
        const {id,p,blob}=entry,target=quickPhotoTarget(rows(),current,entry.target||"event"),category=entry.category||QUICK_OPTIONS.photoCategory[0];
        if(!QUICK_OPTIONS.photoCategory.includes(category))throw Error("请选择有效的照片类别。");
        const prior=[...rows(),...records].find(r=>r.kind==="fieldPhoto"&&r.data.sha256===p.original.hash&&photoTargetKey(r.data)===photoTargetKey(target));
        let row=prior,file;
        if(prior){
          reused++;file=prior.data.files[0];
          if(!prior.data.photoEnvironment&&!upgrades.some(r=>r.id===prior.id))upgrades.push({...prior,data:{...prior.data,photoEnvironment:JSON.stringify(p)}});
        }else{
          const {blob:raw,...metadata}=fileDraft(blob);file=metadata;
          const data=validateQuickData("fieldPhoto",{code:"PHOTO-"+id,...target,photoCategory:category,date:p.values.time?.slice(0,10)||"",people:current.data.people,sha256:p.original.hash,files:[file],photoEnvironment:JSON.stringify(p)});
          validateQuickLinks("fieldPhoto",data,rows());
          row={id,kind:"fieldPhoto",base:0,data};records.push(row);files.push({id:file.id,blob:raw});
        }
        resolved.push({entry,row});
        const key=photoTargetKey(target);
        if(!soil.has(key)&&(!prior||!prior.data.photoEnvironment)&&["样品","样品基质","土壤样品"].includes(category))soil.set(key,{blob,target,photoId:file.id});
      }
      if(records.length)await saveBatch(records,files);
      for(const row of upgrades)await saveRecord({kind:row.kind,id:row.id,base:row.revision,data:row.data,action:"更新",note:"复用原图并补充照片环境；保留原归属和附件"});
      for(const {blob,target,photoId} of soil.values())colorMessage=await colorFromPhoto(blob,target,photoId)||colorMessage;
      const latest=rows().find(r=>r.kind==="samplingEvent"&&r.id===current.id),primary=resolved.find(x=>x.entry.p.primary);
      if(latest&&primary&&!latest.data.environmentPhotoId){
        await saveRecord({kind:"samplingEvent",id:latest.id,base:latest.revision,action:"更新",data:{...latest.data,environmentPhotoId:primary.row.id},note:"关联主要环境参考原图"});
      }
      onChange();await refreshPreviews();
      return {saved:records.length,reused,colorMessage};
    }finally{busy=false}
  }
  return {saveEnvironment,photoSelection,setPhotoSelection,terrainContext,applyTerrain,associatePhotoGPS,hydratePreviews(){if(state().view==="quick")void refreshPreviews();},
    async openEvent({eventId}={}){
      if(busy)throw Error("正在保存，请稍候。");
      const selected=quickIndex(rows()).byKey.get("samplingEvent:"+eventId);
      if(!selected)throw Error("访问不存在。");
      await choosePoint(selected.data.pointId,{eventId});
    },
    async openFor({pointId,pair=false}={}){if(busy)throw Error("正在保存，请稍候。");if(pointId)await choosePoint(pointId);draft().suggestPair=!!pair;},
    async load(){
      const stored=await readCache("quickSamplingDraft");
      const d=activeDraft(rows(),stored)||{entries:{}};
      const active=rows().find(r=>r.kind==="samplingEvent"&&r.id===d.eventId);
      if(active)d.pointChoice=active.data.pointId;
      state().quick={entries:{},...d,numberComplete:{...Object.fromEntries(Object.entries(d.entries||{}).filter(([,v])=>parseFieldNumber(v)).map(([id])=>[id,true])),...d.numberComplete},pointQuery:"",confirmed:false};
      if(stored) localLabel("草稿已存本机");
      if(applyPendingLabel())await persist();onChange();
    },
    async flushDraft(){await envWrites;if(busy)throw Error("采样记录或照片正在保存，请完成后再更新。");await persist();let pending;do{pending=writeChain;await pending;}while(pending!==writeChain);if(busy)throw Error("采样记录或照片正在保存，请完成后再更新。");},
    async useLabel(prefill){if(!Number.isSafeInteger(prefill?.serial)||prefill.serial<1||prefill.serial>3600)throw new Error("实体标签须在0001–3600范围。");draft().pendingLabel={labelId:prefill.labelId,serial:prefill.serial};clearConfirmation();applyPendingLabel();await persist();toast("已读取 "+String(prefill.serial).padStart(4,"0")+"，请选择采样组并核对实体标签。");onChange();},async handle(action,button={}){if(!action.startsWith("quick-"))return false;if(busy){toast("正在保存，请稍候。");return true;}try{if(action==="quick-soil-use-estimate"){const id=button.dataset?.id,color=draft().soilColors?.[id];if(!pageSlots().some(row=>row.id===id&&isSoilSample(row))||!color?.soilColorEstimatedCode)throw new Error("请先上传当前土壤样品的照片。");draft().soilColors[id]={...color,soilMunsellCode:color.soilColorEstimatedCode,soilColorStatus:"照片估测"};await persist();onChange();}
    else if(action==="quick-photo-open"){
      const selected=photoSelection();
      if(button.dataset.photoTarget)await setPhotoSelection(button.dataset.photoTarget,button.dataset.photoCategory||selected.category);
      const host=document.querySelector("photo-environment");host?.refreshSelection?.();
      document.getElementById("quick-photo-section")?.scrollIntoView({behavior:"smooth",block:"start"});
      host?.querySelector('input[type="file"]')?.focus({preventScroll:true});
      toast("已选择 "+photoSelection().label+"，请在采样照片区添加原图。");
    }
    else if(action==="quick-common-edit"){draft().commonEditing=true;await persist();onChange();}
    else if(action==="quick-reflow"){const id=button.dataset.id,value=draft().entries?.[id];if(!parseFieldNumber(value))throw Error("请先填写本格编号。");fillNumbers(id,value,{rearrange:true});await persist();onChange();}
    else if(action==="quick-prefix"){
      const group=rows().find(r=>r.id===button.dataset.id&&r.data.eventId===draft().eventId),slots=group&&quickGroupSlots(rows(),group.id);if(!group)throw Error("请选择本次采样组。");
      modal("填写本组起始编号",'<form id="quick-number-start" data-group-id="'+group.id+'"><div class="modal-body"><p>'+esc(qsTitle(group))+' · '+slots.length+' 份。顺填只补空格，手改号保留。</p><label class="field"><span>起始编号</span><input name="number" type="text" maxlength="96" autocomplete="off" placeholder="0001 或 G001-F-0001" required></label><p role="alert"></p></div><div class="modal-foot"><button class="button primary" type="submit">填入并顺排空格</button></div></form>',{type:"quick-number",narrow:true});
    }
    else if(action==="quick-continue"){
      const id=button.dataset.id,slots=quickGroupSlots(rows(),id),first=slots.find(s=>!quickIndex(rows()).sample.has(s.id)&&!draft().entries?.[s.id]);
      if(first)fillNumbers(first.id,button.dataset.code);else{draft().numberSeed=button.dataset.code;toast("请选择下一组类型，首号将从 "+draft().numberSeed+" 继续。");}
      await persist();onChange();
    }
    else if(action==="quick-help"){
      const text=button.dataset.kind==="photos"?"照片统一在“采样照片”区添加。先选本次环境、采样组、待采位置或实体样品，再选原图。同一对象的重复原图会复用；每张照片的定位、时间与归属分别保留。单份样品按钮会跳转并预选对应位置，土壤照片保存后继续估测土色。原图与记录一起归档，已有人工数据保留。":"填完任意一格并离开后，本组后续空格按数字尾号顺填。普通组3份、真菌4套12份、水域3套9份。手改一格只改变自身；重排只修改空格或仍保留顺填原值的格。带前缀编号作为现场标签完整保留，1–3600流水号始终唯一。红框重号会阻止登记；编号间隙仅提醒，不补造样品。";
      modal("现场填写说明",'<div class="modal-body"><p>'+esc(text)+'</p></div><div class="modal-foot">'+btn("关闭","close")+'</div>',{type:"quick-help",narrow:true});
    }
    else if(action==="quick-upload-options"){onInstrument?.(quickSamplingContext(state(),button.dataset?.kind||"soil"));}
    else if(action==="quick-upload-template"){const kind=button.dataset?.kind,header=QUICK_UPLOAD_TEMPLATES[kind];if(!header)throw new Error("请选择有效的上传类型。");download("武夷山-"+({soil:"土壤理化性质",water:"水体性质",gps:"GPS航点"})[kind]+"-空白模板.csv",new Blob([csv([header])],{type:"text/csv;charset=utf-8"}));}
    else if(action==="quick-accept-switch"){
      busy=true;const req=switchRequest;switchRequest=null;finishDialog();
      if(!req||req.old!==draft().pointChoice||req.prior!==draft().eventId)throw Error("当前访问有变化，请重新确认。");
      await switchTo(req);focusInput(document.querySelector("#q-work select[data-quick=sampleTypeCode]"));
    }
    else if(action==="quick-resume"||action==="quick-new-visit"){
      busy=true;const fresh=action==="quick-new-visit";
      await choosePoint(draft().pointChoice,{eventId:fresh?"":button.dataset.id,fresh});
    }
    else if(action==="quick-forward")nextCell(button.dataset.id);
    else if(action==="quick-toggle"){
      const group=quickIndex(rows()).event.get(draft().eventId)?.find(r=>r.id===button.dataset.id);
      if(!group)throw Error("该组不属于本次访问。");
      draft().groupId=draft().groupId===group.id?"":group.id;
      draft().waterScope=draft().soilScope="";draft().photoTarget="event";
      await persist();onChange();document.querySelector('[data-q-group="'+group.id+'"]')?.scrollIntoView?.({block:"nearest"});
    }
    else if(action==="quick-next"){clearQuery();focusInput(document.getElementById("q-number"))}
    else if(action==="quick-start")await confirmTyped();
    else if(action==="quick-reopen"){busy=true;await requireStorage();const current=event();if(!current)throw new Error("请先打开已保存的位点页面。");await saveRecord({kind:current.kind,id:current.id,base:current.revision,data:{...current.data,eventStatus:"进行中",endedAt:""},action:"更新",note:"继续本位点采样与补录"});await persist();onChange();}
    else if(action==="quick-common"){busy=true;await common();draft().commonEditing=false;await persist();toast("本次公共信息已保存并共享给本次访问各组。");onChange();}
    else if(["quick-add-group","quick-add-pair","quick-add-water"].includes(action)){busy=true;await add(action==="quick-add-pair",action==="quick-add-water"?"water":undefined);}
    else if(["quick-save","quick-save-page","quick-review-save","quick-end"].includes(action)){busy=true;await reviewSave(action)}
    else if(action==="quick-commit"){busy=true;await commitReview()}
    else if(action==="quick-camera")await camera();else if(action==="quick-camera-stop"){stop();const holder=document.querySelector("#quick-camera-holder");if(holder)holder.innerHTML="";}
    else if(action==="quick-photo-previews"){draft().previews=Object.fromEntries(Object.entries(draft().previews||{}).filter(([,p])=>p.url));await refreshPreviews();}else if(action==="quick-photo-export"){busy=true;await exportPhotos();}else if(action==="quick-gps")onGPS?.();else if(action==="quick-instrument"){const group=rows().find(row=>row.kind==="samplingGroup"&&row.id===draft().groupId&&row.data.eventId===event()?.id);onInstrument?.({eventId:event()?.id,pointId:event()?.data.pointId,samplingGroupId:group?.id||"",instrumentKind:group?.data.sampleTypeCode==="WT"?"water":"soil"});}
    else if(action==="quick-missing"){const slots=availableSlots();if(!slots.length)throw new Error("本组没有仍待采样的位置。");modal("记录缺样或待补采",'<form id="quick-missing-form"><div class="modal-body"><label class="field"><span>待采样位置</span><select name="slot">'+options(slots.map(row=>[row.id,"R"+row.data.replicate+" · "+QUICK_MATERIALS[row.data.sampleTypeCode]]),"")+'</select></label><label class="field"><span>状态</span><select name="status">'+options(["缺失","待补采","作废"],"缺失")+'</select></label><label class="field"><span>实际原因</span><textarea name="reason" required maxlength="2000"></textarea></label><p id="quick-missing-error" role="alert"></p></div><div class="modal-foot">'+btn("取消","close")+'<button class="button primary" type="submit">保存实际缺样原因</button></div></form>',{type:"quick-missing"});}
    else return false;return true;}catch(error){const feedback=document.getElementById("q-feedback");if(feedback)feedback.textContent=error.message;toast(error.message);return true;}finally{busy=false;}},stop,dispose(){document.removeEventListener("keydown",keydown);stop();document.removeEventListener("input",change);document.removeEventListener("change",change);document.removeEventListener("submit",missingSubmit);for(const preview of Object.values(draft().previews||{}))if(preview.url)URL.revokeObjectURL(preview.url);}};
}
