import { UUID, known } from "./model.mjs";
import { badge, btn, display, empty, esc, options, table } from "./ui.mjs";
import { currentProjectParameter } from "./project-parameters-schema.mjs";
import { MICROBE_SAMPLE_TYPES, MICROBE_PAIRED_CODES, microbeGroupTarget, microbePairingSpec, validateMicrobeRecord } from "./microbe-schema.mjs";

export const MICROBE_MINIMUM_SAMPLES=3600;
const microbeType=value=>MICROBE_SAMPLE_TYPES.find(type=>type.name===value || type.code===value);
const microbeCollected=row=>row.data.sampleStatus==="已采集" || ["已采集","已入库","审核合格"].includes(row.data.sampleLifeStatus);
const microbeVoid=row=>row.data.sampleLifeStatus==="作废";
const microbeNA=row=>row.data.sampleLifeStatus==="不适用";
const microbeClass=row=>row.data.role==="空白对照"?"空白对照":known(row.data.originalClass)?row.data.originalClass:"待核实";
const microbeOriginal=row=>microbeClass(row)==="独立原始样品";
const microbeSamples=rows=>[...new Map(rows.filter(row=>row.kind==="sample").map(row=>[row.id,row])).values()];
const microbeActive=row=>!microbeVoid(row) && !microbeNA(row);
const microbeStored=row=>["已入库","审核合格"].includes(row.data.sampleLifeStatus);
const microbeReviewed=row=>row.data.sampleLifeStatus==="审核合格" || row.data.reviewStatus==="已通过";

function microbeContext({rows,pointId,visitId="",observationId="",date="",people="",independenceBasis="",parameterVersionId="",sopVersion=""}) {
  const point=rows.find(row=>row.kind==="point" && row.id===pointId);
  if(!point || !UUID.test(point.id))throw new Error("请选择现有的实际采样位点，可使用全部163个位点。");
  const observation=observationId?rows.find(row=>row.kind==="monitorObservation" && row.id===observationId):null;
  if(observationId && !observation)throw new Error("关联的真菌观察记录未找到。");
  const actualVisitId=visitId||observation?.data.visitId||"",visit=actualVisitId?rows.find(row=>row.kind==="monitoringVisit" && row.id===actualVisitId):null;
  if(actualVisitId && (!visit || visit.data.pointId!==pointId || observation && observation.data.visitId!==actualVisitId))throw new Error("实际位点、监测批次和真菌观察记录不对应。");
  const version=parameterVersionId?rows.find(row=>row.kind==="projectParameter" && row.id===parameterVersionId):currentProjectParameter(rows);
  if(parameterVersionId && (!version || version.data.parameterStatus!=="published"))throw new Error("请选择已发布的实际参数版本，未发布的草稿不能作为采样依据。");
  return {point,visit,observation,base:{pointId,visitId:actualVisitId,date,people,independenceBasis,parameterVersionId:version?.id||"",sopVersion}};
}

const microbeCandidate=(kind,data,id=crypto.randomUUID())=>({id,kind,data,selected:true,warnings:[],source:"九类样品实际采样组"});
const microbeTemporary=(prefix,id)=>"TEMP-"+prefix+"-"+id;
function microbePlannedSample(type,group,replicate,extra={}) {
  const id=crypto.randomUUID(),material=({RS:"土壤",BS:"土壤",CAP:"菌盖",STI:"菌柄",MYC:"菌际",WT:"水体"})[type.code]||"其他微生物样品";
  return microbeCandidate("sample",{code:"TEMP-"+id,pointId:group.data.pointId,sampleType:type.name,sampleTypeCode:type.code,samplingGroupId:group.id,groupCode:group.data.code,replicate,sampleStatus:"计划采样",sampleLifeStatus:"待采集",originalClass:"独立原始样品",role:"常规样",organismGroup:"其他",material,
    date:group.data.date||"",people:group.data.people||"",independenceBasis:group.data.independenceBasis||"",parameterVersionId:group.data.parameterVersionId||"",sopVersion:group.data.sopVersion||"",files:[],...extra},id);
}

export function makeMicrobeGroup(input) {
  const {base}=microbeContext(input),type=microbeType(input.sampleType);
  if(!type)throw new Error("请选择本次实际采集的九类样品之一，不分配固定类别配额。");
  const id=crypto.randomUUID(),group=microbeCandidate("samplingGroup",{...base,code:microbeTemporary("G",id),sampleType:type.name,sampleTypeCode:type.code,groupStatus:"计划中",files:[]},id);
  const records=[group,...[1,2,3].map(replicate=>microbePlannedSample(type,group,replicate))];
  for(const row of records)validateMicrobeRecord(row.kind,row.data,[...input.rows,...records]);
  return {records,groupId:id,warnings:MICROBE_PAIRED_CODES.includes(type.code)?["菌盖、菌柄及菌际土需要成套关系；本组可先保存实际记录，后续核对并关联同一实际子实体，不能以无关材料凑数。"]:[]};
}

export function makeFungalPairingGroup(input) {
  const {base,observation}=microbeContext(input),id=crypto.randomUUID(),pair=microbeCandidate("pairingGroup",{...base,code:microbeTemporary("P",id),observationId:observation?.id||"",species:input.species||observation?.data.species||"",latin:input.latin||observation?.data.latin||"",groupStatus:"计划中",files:[]},id);
  const bodies=[1,2,3].map(bodyOrdinal=>{const bodyId=crypto.randomUUID();return microbeCandidate("samplingBody",{code:pair.data.code+"-B"+String(bodyOrdinal).padStart(3,"0"),pointId:base.pointId,pairingGroupId:id,observationId:observation?.id||"",bodyOrdinal,bodyStatus:"待现场选择",independenceBasis:base.independenceBasis,date:base.date,people:base.people,files:[]},bodyId);});
  const groups=MICROBE_PAIRED_CODES.map(code=>{const type=microbeType(code),groupId=crypto.randomUUID();return microbeCandidate("samplingGroup",{...base,code:pair.data.code+"-"+code,pairingGroupId:id,sampleType:type.name,sampleTypeCode:code,groupStatus:"计划中",files:[]},groupId);});
  const samples=groups.flatMap(group=>bodies.map(body=>microbePlannedSample(microbeType(group.data.sampleTypeCode),group,body.data.bodyOrdinal,{pairingGroupId:id,samplingBodyId:body.id})));
  const records=[pair,...bodies,...groups,...samples];
  for(const row of records)validateMicrobeRecord(row.kind,row.data,[...input.rows,...records]);
  return {records,groupId:id,warnings:["三个子实体位置待现场选择并确认；空间上不同不等于不同遗传个体。9条记录目前均为待采集，不计入实际采集量。"]};
}

export function microbeSamplingSummary(rows) {
  const all=microbeSamples(rows),active=all.filter(microbeActive),collected=active.filter(microbeCollected),original=collected.filter(microbeOriginal);
  const countClass=name=>all.filter(row=>microbeClass(row)===name).length;
  const byType=MICROBE_SAMPLE_TYPES.map(type=>{const typed=active.filter(row=>(row.data.sampleType===type.name||type.code==="LF"&&row.data.sampleType==="植物叶片") && row.data.sampleTypeCode===type.code && microbeOriginal(row));return {...type,planned:typed.filter(row=>!microbeCollected(row)).length,collected:typed.filter(microbeCollected).length,stored:typed.filter(row=>microbeCollected(row)&&microbeStored(row)).length,reviewPassed:typed.filter(row=>microbeCollected(row)&&microbeReviewed(row)).length};});
  return {target:MICROBE_MINIMUM_SAMPLES,totalRecords:all.length,allocated:all.filter(row=>Number.isSafeInteger(row.data.serial)&&row.data.serial>0).length,planned:active.filter(row=>!microbeCollected(row) && (row.data.sampleLifeStatus==="待采集" || row.data.sampleStatus==="计划采样")).length,
    collected:collected.length,independentOriginalCollected:original.length,stored:collected.filter(microbeStored).length,reviewPassed:collected.filter(microbeReviewed).length,formal:null,formalReason:"正式有效样品认定标准和验收计数规则待确定；实际采集量不能提前作为验收数量。",
    void:all.filter(microbeVoid).length,notApplicable:all.filter(microbeNA).length,blanks:countClass("空白对照"),technical:countClass("技术重复"),aliquots:countClass("分装样品"),repeatDNA:countClass("重复DNA提取"),repeatSequencing:countClass("重复测序"),
    biologicalReplicates:original.filter(row=>row.data.samplingGroupId && [1,2,3,4].includes(row.data.replicate)).length,legacyUnclassified:all.filter(row=>microbeClass(row)==="待核实").length,
    independenceUnverified:original.filter(row=>!known(row.data.independenceBasis)).length,unknownType:original.filter(row=>!MICROBE_SAMPLE_TYPES.some(type=>(type.name===row.data.sampleType||type.code==="LF"&&row.data.sampleType==="植物叶片") && type.code===row.data.sampleTypeCode)).length,
    remainingActualOriginal:Math.max(0,MICROBE_MINIMUM_SAMPLES-original.length),byType};
}

function microbeSlot(samples) {
  if(samples.length>1)return {status:"重复记录待核对",records:samples,collected:false,resolved:false};
  const row=samples[0];if(!row)return {status:"缺少记录",records:[],collected:false,resolved:false};
  if(microbeVoid(row))return {status:"作废，待补采",records:samples,collected:false,resolved:false};
  if(microbeNA(row))return {status:known(row.data.notApplicableReason)&&microbeReviewed(row)?"已审核不适用":"不适用待审核",records:samples,collected:false,resolved:known(row.data.notApplicableReason)&&microbeReviewed(row)};
  if(!microbeOriginal(row))return {status:microbeClass(row)==="待核实"?"材料类别待核实":"对照或衍生材料，不能替代生物重复",records:samples,collected:false,resolved:false};
  const collected=microbeCollected(row);return {status:collected?"已采集":"待采集",records:samples,collected,resolved:collected};
}

function mixedScope(group,samples) {
  const keys=new Set();
  for(const s of samples){
    if(microbeVoid(s)||s.data.role==="空白对照"||s.data.originalClass==="空白对照")continue;
    const a=group.data,d=s.data;
    const expected=a.eventId||a.visitId,visit=d.eventId||d.visitId||expected;
    if(a.pointId&&a.pointId!==d.pointId||expected&&visit!==expected)return true;
    keys.add(JSON.stringify([d.pointId,visit,d.season||"待核实"]));
  }
  return keys.size>1;
}
function scopedSlot(samples,mixed) {
  return mixed?{status:"访问或季节不一致，待核对",records:samples,collected:false,resolved:false}:microbeSlot(samples);
}
export function microbeGroupProgress(group,rows) {
  const samples=microbeSamples(rows).filter(row=>row.data.samplingGroupId===group.id),mixed=mixedScope(group,samples),slots=Array.from({length:microbeGroupTarget(group,rows)},(_,index)=>index+1).map(replicate=>({replicate,...scopedSlot(samples.filter(row=>row.data.replicate===replicate),mixed)}));
  return {group,slots,mixed,collected:slots.filter(slot=>slot.collected).length,complete:slots.every(slot=>slot.collected),resolved:slots.every(slot=>slot.resolved),missing:slots.filter(slot=>!slot.resolved).length};
}

export function fungalPairingProgress(pair,rows) {
  const samples=microbeSamples(rows).filter(row=>row.data.pairingGroupId===pair.id),mixed=mixedScope(pair,samples),bodies=rows.filter(row=>row.kind==="samplingBody" && row.data.pairingGroupId===pair.id);
  const spec=microbePairingSpec(pair),sets=Array.from({length:spec.replicates},(_,index)=>index+1).map(replicate=>{const matches=bodies.filter(row=>row.data.bodyOrdinal===replicate),body=matches.length===1?matches[0]:null;return {replicate,body,duplicateBody:matches.length>1,slots:spec.codes.map(code=>({code,...scopedSlot(samples.filter(row=>row.data.replicate===replicate && row.data.sampleTypeCode===code && body && row.data.samplingBodyId===body.id),mixed)}))};});
  const slots=sets.flatMap(set=>set.slots),confirmedBodies=sets.every(set=>set.body?.data.bodyStatus==="已现场确认"),resolvedBodies=sets.every(set=>set.body?.data.bodyStatus==="已现场确认" || set.body?.data.bodyStatus==="无法取得" && known(set.body.data.missingReason));
  return {pair,sets,spec,mixed,target:spec.replicates*spec.codes.length,collected:slots.filter(slot=>slot.collected).length,complete:slots.every(slot=>slot.collected)&&confirmedBodies,resolved:slots.every(slot=>slot.resolved)&&resolvedBodies,unselectedBodies:sets.filter(set=>set.body?.data.bodyStatus!=="已现场确认").length,missing:slots.filter(slot=>!slot.resolved).length};
}

export function renderMicrobeSamplingPage(ctx) {
  const s=microbeSamplingSummary(ctx.rows),groups=ctx.rows.filter(row=>row.kind==="samplingGroup" && !row.data.pairingGroupId),pairs=ctx.rows.filter(row=>row.kind==="pairingGroup"),q=String(ctx.filters?.q||"").trim().toLowerCase(),match=row=>!q||JSON.stringify(row.data).toLowerCase().includes(q);
  return '<div class="page-head"><div><h1>九类微生物样品 · 三重复与成套采集</h1><p>全163个位点均可登记；按现场实际选类型，每类不设固定配额，3600为最低目标。</p></div><div class="actions">'+btn("创建三重复采样组","microbe-new",{style:"primary"})+btn("创建三套真菌配对","microbe-pair")+'</div></div>'+
    '<section class="fungi-metrics">'+[[s.independentOriginalCollected+" / 至少3600","已登记独立原始采集样品"],[s.stored,"已明确登记入库"],["待认定","正式验收有效样品"]].map(([value,label])=>'<div class="card card-pad"><span>'+label+'</span><strong>'+value+'</strong></div>').join("")+'</section>'+
    '<p class="callout">'+esc(s.formalReason)+' 已有流水的样品记录 '+s.allocated+' 条，待采集 '+s.planned+' 条，实际采集记录 '+s.collected+' 条，审核合格 '+s.reviewPassed+' 条。流水最大值不作为样品数量。</p>'+
    '<section class="card">'+table(["九类实际样品","业务代码","待采集原始记录","已采集原始样品","已入库","审核合格"],s.byType.map(type=>[esc(type.name),type.code,type.planned,type.collected,type.stored,type.reviewPassed]),"九类样品实际数量，不设置类别配额")+'</section>'+
    '<p class="fine muted">空白对照 '+s.blanks+'；技术重复 '+s.technical+'；分装 '+s.aliquots+'；重复DNA提取 '+s.repeatDNA+'；重复测序 '+s.repeatSequencing+'；作废 '+s.void+'；不适用 '+s.notApplicable+'。上述材料不默认作为额外的独立原始样品。</p>'+
    (s.legacyUnclassified?'<p class="callout warn">'+s.legacyUnclassified+' 条历史样品尚未明确原始/衍生材料分类，保留原编号与内容，待核实后再进入九类原始样品统计。</p>':"")+
    (s.independenceUnverified?'<p class="callout warn">'+s.independenceUnverified+' 条已采原始记录的独立采样依据待补充；同一样品分三管不能作为三个生物学重复。</p>':"")+
    '<section class="card card-pad"><label class="searchbox"><input type="search" data-filter="q" aria-label="搜索三重复或配对组" placeholder="搜索采样组、位点或物种" value="'+esc(ctx.filters?.q)+'"></label></section><h2>三个生物学重复</h2>'+
    (groups.filter(match).length?'<section class="card">'+table(["采样组 / 类型","已采重复","重复1","重复2","重复3","核对"],groups.filter(match).map(group=>{const p=microbeGroupProgress(group,ctx.rows);return [esc(group.data.code)+"<br>"+display(group.data.sampleType),p.collected+" / 3",...p.slots.map(slot=>microbeSampleLink(slot)),btn("采样组详情","microbe-group",{attrs:{"data-id":group.id}})];}),"三重复采集完整性")+'</section>':empty("尚无三重复采样组","创建三个待采记录后，现场逐一采集并绑定标签；缺少其他重复不会阻止保存已有真实样品。"))+
    '<h2>三个实际子实体 × 菌盖、菌柄、菌际土</h2>'+(pairs.filter(match).length?'<section class="card">'+table(["配对组","已采原始样品","待现场确认子实体","待补或待审核项","操作"],pairs.filter(match).map(pair=>{const p=fungalPairingProgress(pair,ctx.rows);return [esc(pair.data.code)+"<br>"+display(pair.data.species||pair.data.latin),p.collected+" / 9",p.unselectedBodies,p.missing,btn("配对详情","microbe-pair-detail",{attrs:{"data-id":pair.id}})];}),"大型真菌三套成对样品")+'</section>':empty("尚无三套配对组","每个子实体一套CAP/STI/MYC，共九个原始样品；不适用部件填写原因并提交审核。"))+
    '<p class="fine muted">同一样品分装、重复DNA提取或重复测序不能替代生物学重复。待选择子实体没有预置坐标。记录实际位置、基质及独立性依据；不同位置不自动解释为不同遗传个体。保存方法、采集量、距离和正式验收口径采用已发布参数，未确定项留空。</p>';
}

function microbeSampleLink(slot) {
  return badge(slot.status,slot.collected?"ok":"warn")+slot.records.map(row=>btn(row.data.serial?"流水 "+String(row.data.serial).padStart(4,"0"):"编辑待绑定样品","edit",{style:"small",attrs:{"data-kind":"sample","data-id":row.id}})).join("");
}

export function createMicrobeSamplingController({modal,getRows,saveBatch,onSaved=()=>{}}) {
  let mode="group",pointId="",draft={},preview=null,busy=false,message="";
  const field=(label,key,value="")=>'<label class="field"><span>'+esc(label)+'</span><input name="'+key+'" value="'+esc(value)+'" maxlength="300"></label>';
  function renderForm() {
    const rows=getRows(),points=rows.filter(row=>row.kind==="point"),visits=rows.filter(row=>row.kind==="monitoringVisit" && row.data.pointId===pointId),observations=rows.filter(row=>row.kind==="monitorObservation" && visits.some(visit=>visit.id===row.data.visitId));
    modal(mode==="pair"?"三个实际子实体 · 三套配对":"九类样品 · 三个独立重复",'<form id="microbe-group-form"><div class="modal-body">'+(message?'<p class="form-error" role="alert">'+esc(message)+'</p>':"")+
      (preview?'<p class="callout">将新建 '+preview.records.filter(row=>row.kind==="sample").length+' 条待采样品，均未计作已采集。业务编号为本机永久UUID临时代码；全项目流水由服务器或预分配标签提供，保留所有历史编号。</p>'+preview.warnings.map(warning=>'<p class="callout warn">'+esc(warning)+'</p>').join("")+table(["真实类型","重复序号","当前状态"],preview.records.filter(row=>row.kind==="sample").map(row=>[esc(row.data.sampleType),row.data.replicate,"待采集"]),"拟建立的待采记录"):
      '<p>按实际采样选择位点和类型；没有各类固定配额。日期和独立性依据可在真实开展后补充，不会因缺少重复禁止保存已采样品。</p><div class="form-grid"><label class="field"><span>实际采样位点（全部已登记位点）</span><select name="pointId" id="microbe-point" required>'+options([["","请选择"],...points.map(point=>[point.id,point.data.code+(point.data.fungalCode?' · 真菌角色 '+point.data.fungalCode:"")])],pointId)+'</select></label><label class="field"><span>关联监测批次（可选）</span><select name="visitId">'+options([["","不关联固定监测批次"],...visits.map(visit=>[visit.id,visit.data.code])],draft.visitId||"")+'</select></label>'+
      (mode==="group"?'<label class="field"><span>本次实际样品类型</span><select name="sampleType">'+options(MICROBE_SAMPLE_TYPES.map(type=>[type.name,type.name+" · "+type.code]),draft.sampleType||MICROBE_SAMPLE_TYPES[0].name)+'</select></label>':'<label class="field"><span>关联真菌观察（可选）</span><select name="observationId">'+options([["","现场尚无观察记录"],...observations.map(row=>[row.id,row.data.code+" · "+(row.data.species||row.data.latin||row.data.morphotype||"待鉴定")])],draft.observationId||"")+'</select></label>'+field("关联大型真菌中文名（可待定）","species",draft.species)+field("关联大型真菌学名（可待定）","latin",draft.latin))+
      '<label class="field"><span>实际采样日期（可后补）</span><input name="date" type="date" value="'+esc(draft.date)+'"></label>'+field("采样人员","people",draft.people)+'<label class="field full"><span>三个独立采样单元的真实依据（可后补）</span><textarea name="independenceBasis" maxlength="5000" rows="3">'+esc(draft.independenceBasis)+'</textarea></label>'+field("正式SOP版本（未定请留空）","sopVersion",draft.sopVersion)+'</div><p class="fine muted">'+(mode==="pair"?'建立三个待现场选择的子实体位置，分别关联菌盖、菌柄和菌际土；无适宜部件时记录不适用原因，不能补以无关土壤。':'同一样品分装、重复DNA提取或重复测序均不能替代三个独立生物学重复。')+'</p>')+
      '</div><div class="modal-foot">'+btn("关闭","close",{attrs:{disabled:busy}})+(preview?btn("返回修改","microbe-back",{attrs:{disabled:busy}})+btn("保存待采组","microbe-save",{style:"primary",attrs:{disabled:busy}}):'<button type="submit" class="button primary">核对实际组别与重复</button>')+'</div></form>',{type:"microbe-sampling"});
  }
  function readDraft(form) {draft=Object.fromEntries([...new FormData(form)].map(([key,value])=>[key,String(value).trim()]));pointId=draft.pointId||"";}
  function showGroup(id,pairMode=false) {
    const rows=getRows(),group=rows.find(row=>row.kind===(pairMode?"pairingGroup":"samplingGroup") && row.id===id);if(!group)throw new Error("采样组尚未同步。");
    let content;
    if(pairMode) {
      const progress=fungalPairingProgress(group,rows),spec=progress.spec;content='<p>'+esc(spec.label)+'：已采 '+progress.collected+' / '+progress.target+' 份；'+progress.unselectedBodies+' 个'+spec.unitLabel+'待现场确认。</p>'+table(["套次","实际采样单元与状态",...spec.codes.map(code=>MICROBE_SAMPLE_TYPES.find(type=>type.code===code).name)],progress.sets.map(set=>["第 "+set.replicate+" 套",set.body?display(set.body.data.bodyStatus)+"<br>"+(Number.isFinite(set.body.data.lat)&&Number.isFinite(set.body.data.lng)?esc(set.body.data.lat+", "+set.body.data.lng):"实际坐标待填写")+btn("确认实际"+spec.unitLabel,"edit",{style:"small",attrs:{"data-kind":"samplingBody","data-id":set.body.id}}):"采样单元待核对",...set.slots.map(microbeSampleLink)]),"成套采样材料与实际单元");
    } else {const progress=microbeGroupProgress(group,rows);content='<p>'+progress.collected+' / '+progress.slots.length+' 个生物学重复已采集；实际缺样允许保存，后续登记原因和补采安排。</p>'+table(["重复序号","实际样品状态"],progress.slots.map(slot=>["R"+String(slot.replicate).padStart(2,"0"),microbeSampleLink(slot)]),"实际采样组与重复");}
    modal(group.data.code+' · '+(pairMode?"配对核查":"重复核查"),'<div class="modal-body">'+content+'<div class="actions">'+btn("编辑组信息与缺样原因","edit",{attrs:{"data-kind":group.kind,"data-id":group.id}})+btn("地图定位","map-point",{attrs:{"data-id":group.data.pointId}})+'</div><p class="fine muted">实际位置不同不证明遗传个体不同。审核与正式验收规则仍由项目确定。</p></div>',{type:"microbe-sampling"});
  }
  document.addEventListener("change",event=>{if(event.target.id!=="microbe-point" || busy)return;readDraft(event.target.form);draft.visitId="";draft.observationId="";renderForm();});
  document.addEventListener("submit",event=>{
    if(event.target.id!=="microbe-group-form")return;event.preventDefault();if(busy||preview)return;
    readDraft(event.target);try{preview=(mode==="pair"?makeFungalPairingGroup:makeMicrobeGroup)({rows:getRows(),...draft});message="";}catch(error){message=error.message;}renderForm();
  });
  document.addEventListener("click",async event=>{
    const button=event.target.closest('[data-action^="microbe-"]');if(!button || busy)return;const d=button.dataset;
    if(d.action==="microbe-new"||d.action==="microbe-pair"){mode=d.action==="microbe-pair"?"pair":"group";pointId=d.point||"";draft={pointId};preview=null;message="";renderForm();}
    if(d.action==="microbe-back"){preview=null;message="";renderForm();}
    if(d.action==="microbe-group"||d.action==="microbe-pair-detail")try{showGroup(d.id,d.action==="microbe-pair-detail");}catch(error){modal("采样组待核实",'<div class="modal-body"><p>'+esc(error.message)+'</p></div>');}
    if(d.action!=="microbe-save" || !preview)return;
    busy=true;renderForm();try{const rows=getRows();for(const row of preview.records)validateMicrobeRecord(row.kind,row.data,[...rows,...preview.records]);const saved=await saveBatch(preview.records);const groupId=preview.groupId,pairMode=mode==="pair";await onSaved(saved);preview=null;busy=false;showGroup(groupId,pairMode);}catch(error){message=error.message;busy=false;renderForm();}finally{busy=false;}
  });
  const open=(selectedPoint="",pairMode=false)=>{mode=pairMode?"pair":"group";pointId=selectedPoint;draft={pointId};preview=null;message="";renderForm();};
  return {open(point=""){open(point);},openGroup(point=""){open(point);},openPairing(point=""){open(point,true);},openGroupDetail(id){showGroup(id);},openPairingDetail(id){showGroup(id,true);}};
}
