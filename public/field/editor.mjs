import { currentFieldRows, planPointLabel } from "./plan.mjs";
import { FIELDS, CHECK_GROUPS, CHECK_STATUS, KIND_LABELS, OPTIONS, UNKNOWN, RELATIONS, NUMERIC, TEXT_AREAS, DATES, DATETIMES, known, shown } from "./model.mjs";
import { attrs, btn, dateValue, display, esc, fieldLabel, icon, options } from "./ui.mjs";
import { pathLength } from "./map.mjs";
import { OUTPUT_REQUIREMENTS, requirementLabel } from "./outputs.mjs";
import { MICROBE_SAMPLE_TYPES } from "./microbe-schema.mjs";
import { isSoilSample } from "./soil-color-schema.mjs";
import { soilColorEditorHelp } from "./soil-color-ui.mjs";

const sections = {
  referenceReview:[
    ["参照资料",["title"]],
    ["复核意见",["referenceStatus","reviewer","date","notes"]]
  ],
  samplingGroup:[
    ["实际采样组与位点",["code","pointId","visitId","pairingGroupId","sampleType","sampleTypeCode","date","people"]],
    ["独立重复与缺样原因",["groupStatus","independenceBasis","missingReason"]],
    ["当时采用的版本及证据",["parameterVersionId","sopVersion","notes","files"]]
  ],
  pairingGroup:[
    ["成套采样与原始观察",["code","pointId","visitId","observationId","species","latin","date","people"]],
    ["独立性与客观限制",["groupStatus","independenceBasis","missingReason"]],
    ["参数、审核与来源",["parameterVersionId","sopVersion","reviewStatus","reviewer","notes","files"]]
  ],
  samplingBody:[
    ["配对组与实际采样单元",["code","pointId","pairingGroupId","observationId","bodyOrdinal","bodyStatus","bodyFieldCode"]],
    ["真实位置与独立性依据",["lat","lng","elevation","substrate","distanceFromFirst","independenceBasis"]],
    ["现场记录与缺样原因",["date","people","missingReason","notes","files"]]
  ],
  task: [
    ["任务安排",["title","region","date","until","people","taskStatus","surveyMethod","transect","plot","grid","objectives"]],
    ["路线与联络",["route","evacuation","turnaround","checkpoint","emergency"]],
    ["资料与备注",["notes","files"]]
  ],
  point: [
    ["样点与调查信息",["code","taskId","pointClass","sourceRole","fungalCode","boundaryStatus","pesticideScope","seasonPlan","date","people","region","elevationBand","vegetation","habitat","surveyMethod","transect","plot","grid"]],
    ["实际坐标与高程",["gps","lat","lng","accuracy","coordSource","fixTime","elevation"]],
    ["环境因子",["closure","coverage","airTemp","humidity","soilTemp","soilMoisture","ph","substrate","measures"]],
    ["核查与照片",["reviewStatus","reviewer","notes","files"]]
  ],
  sample: [
    ["样品、位点与重复",["code","pointId","season","sampleType","replicate","sampleStatus","date","people","samplingTeam","labelConfirmation","dualOmicsPlan","dualOmicsReason","batch","groupCode","relatedId","material","role"]],
    ["保存与现场照片",["storage","preservation","notes","files"]],
    ["大型真菌、地衣与物种鉴定",["organismGroup","taxonCode","species","latin","idStatus","identifier","idDate","idBasis"]],
    ["DNA 提取与测序",["dnaStatus","extractId","extractDate","seqStatus","seqId","seqDate"]],
    ["数据审核",["reviewStatus","reviewer"]],
    ["扩增子测序",["ampliconStatus","ampliconId","ampliconLink","ampliconDate","ampliconTargets"]],
    ["宏基因组 · 保留原12 Gb/样品任务口径",["metagenomeStatus","metagenomeId","metagenomeLink","metagenomeDate","metagenomeGb"]],
    ["宏转录组 · 保留原15 Gb/样品任务口径",["metatranscriptomeStatus","metatranscriptomeId","metatranscriptomeLink","metatranscriptomeDate","metatranscriptomeGb"]],
    ["统一流水、九类材料与实际采集状态",["serial","labelId","sampleTypeCode","originalClass","sampleLifeStatus"]],
    ["生物学重复与成套关系",["samplingGroupId","pairingGroupId","samplingBodyId","independenceBasis","notApplicableReason","parameterVersionId","sopVersion"]]
  ],
  transfer: [
    ["交接登记",["sampleId","transferType","time","from","to","destination","condition","notes","files"]]
  ],
  issue: [
    ["核查事项",["title","targetKind","targetId","description","issueStatus","reviewer","date","resolution","files"]]
  ],
  track: [
    ["轨迹记录",["title","taskId","date","people","trackSource","trackPurpose","returnNotes","track-summary"]]
  ],
  measurement:[
    ["样品与指标",["sampleId","analyte","compound","qualifier","value","unit"]],
    ["测定记录与质量信息",["lod","loq","method","lab","date","evidenceLink","notes","files"]]
  ],
  strain:[
    ["菌株与来源",["code","sourceSampleId","strainKingdom","species","latin","date","people"]],
    ["序列鉴定与功能特征",["idStatus","sequenceId","sequenceLink","functionClass","functionStatus","functionEvidence"]],
    ["核心菌株与全基因组",["coreStrain","genomeStatus","genomeAccession","genomeLink","genomeProof","similarityMethod","comparisonSet","maxSimilarity","similarityProof"]],
    ["国家级保藏与官方证明",["nationalDepositStatus","nationalCenter","nationalAccession","nationalDepositor","nationalAddress","nationalProof"]],
    ["实施单位异地备份",["localDepositStatus","localInstitution","localStorage","localAddress","localProof","backupReview"]],
    ["证据附件",["notes","files"]]
  ],
  deliverable:[
    ["成果与任务",["code","title","requirement","outputStatus","date","owner","versionLabel","referenceNo","link"]],
    ["专利与论文条件",["patentType","patentStatus","paperStatus","journalTier","doi","fundingAcknowledged","monitorInstitution","monitorRole"]],
    ["官方媒体",["outlet","officialOutlet"]],
    ["成果与证明文件",["notes","files"]]
  ]
};

const evidence = kind=>'<label class="field full"><span>证据附件</span><input class="file-input" data-files type="file" multiple accept=".jpg,.jpeg,.png,.webp,.gif,.heic,.heif,.tif,.tiff,.pdf,.xlsx,.xls,.docx,.csv,.tsv,.txt,.gpx"><small>每个文件最大 20 MB。保留采样照片与原始附件；公共环境照片可在快速采样中按事件关联。</small></label>';

function choiceList(rows, kind, selfId) {
  const records = currentFieldRows(rows).filter(row=>row.kind===kind && row.id!==selfId);
  const names = new Map();
  for (const row of records) {
    const label = shown(row.kind==="point"?planPointLabel(row):row.data.code || row.data.title);
    names.set(label,(names.get(label)||0)+1);
  }
  return [["",UNKNOWN], ...records.map(row=>{
    let label = shown(row.kind==="point"?planPointLabel(row):row.data.code || row.data.title);
    if (names.get(label)>1 || label===UNKNOWN) label += " · " + row.id.slice(0,6);
    return [row.id,label];
  })];
}

export function renderFiles(files, saving = true) {
  if (!files.length) return '<span class="fine muted">附件记录待核实</span>';
  return files.map(file=>'<div class="file-row"><span>'+icon(file.type.startsWith("image/")?"photo":"note")+' '+esc(file.name)+'</span>'+
    (saving ? btn("移除","remove-file",{style:"small",attrs:{"data-file":file.id}}) : btn("打开","open-file",{style:"small",attrs:{"data-file":file.id}}))+'</div>').join("");
}

function input(kind,key,data,rows,id) {
  if(key==="soil-color-help")return soilColorEditorHelp(data);
  if (key === "gps") return '<p class="fine muted full">请核实两步路中的 WGS 84 坐标及来源。采样实测位置可在快速采样页面单独关联，请保留计划点坐标。</p>';
  if (key === "files") return '<div class="full">'+evidence(kind) +
    (["sample","point"].includes(kind)?'<label class="field pad-top"><span>现场拍照</span><input class="file-input" data-files type="file" accept="image/*" capture="environment"></label>':"")+
    '<div class="file-list" id="editor-files">'+renderFiles(data.files || [])+'</div></div>';
  if (key === "track-summary") {
    if (!data.segments?.length) return '<div class="callout warn full">轨迹坐标待核实。请先导入 GPX。</div>';
    const length = pathLength(data.segments);
    return '<div class="callout full">'+data.segments.length+' 段 · '+data.segments.flat().length+' 个坐标点 · '+(length/1000).toFixed(2)+' km</div>';
  }
  const name = fieldLabel(kind,key);
  const field = attrs({ name:key,id:"field-"+key });
  const value = dateValue(key,data[key]);
  let control;
  if (kind==="sample" && ["serial","labelId"].includes(key)) {
    control='<input'+field+attrs({type:"text",value:known(data[key])?data[key]:"",readonly:true,placeholder:key==="serial"?"待服务器或预分配标签分配":"待绑定永久标签"})+'><small>由服务器或已缓存预分配标签绑定，不在此手工改号。</small>';
  } else if (key==="requirement") {
    control='<select'+field+'>'+options([["",UNKNOWN],...OUTPUT_REQUIREMENTS.map(item=>[item.key,requirementLabel(item.key)])],value)+'</select>';
  } else if (key==="sampleType") {
    const point=rows.find(row=>row.kind==="point" && row.id===data.pointId);
    const names=[...new Set([...MICROBE_SAMPLE_TYPES.map(type=>type.name),...(point?.data.sampleTypes||[]),...rows.filter(row=>row.kind==="sample").map(row=>row.data.sampleType).filter(known)])];
    control='<input'+field+attrs({value,maxlength:60,list:"sample-types",placeholder:"按真实材料选择；历史类型保留"})+'><datalist id="sample-types">'+names.map(name=>'<option value="'+esc(name)+'"></option>').join("")+'</datalist>';
  } else if (kind==="sample" && key==="sampleLifeStatus") {
    control='<select'+field+'>'+options([[UNKNOWN,"待核实（保留原采样状态）"],...OPTIONS.sampleLifeStatus],value||UNKNOWN)+'</select>';
  } else if (OPTIONS[key]) {
    control = '<select'+field+'>'+options(OPTIONS[key],value || UNKNOWN)+'</select>';
  } else if (RELATIONS[key] || key==="targetId") {
    control = '<select'+field+(key==="sampleId"?" required":"")+'>'+options(choiceList(rows,RELATIONS[key] || data.targetKind, key==="relatedId"?id:null),value)+'</select>';
  } else if (key==="targetKind") {
    const kinds = Object.entries(KIND_LABELS).filter(([type])=>type!=="issue");
    control = '<select'+field+' data-change="target-kind">'+options([["",UNKNOWN],...kinds],value)+'</select>';
  } else if (TEXT_AREAS.has(key)) {
    control = '<textarea'+field+' rows="2" maxlength="5000" placeholder="待核实">'+esc(value)+'</textarea>';
  } else if (NUMERIC[key]) {
    const [min,max] = NUMERIC[key];
    control = '<input'+field+attrs({type:"number",step:"any",inputmode:"decimal",min,max,value:Number.isFinite(value) ? value : "",placeholder:UNKNOWN})+'>';
  } else {
    const type = DATES.has(key) ? "date" : DATETIMES.has(key) ? "datetime-local" : "text";
    control = '<input'+field+attrs({ type,value,maxlength:300,placeholder:type==="text"?UNKNOWN:undefined })+'>';
  }
  return '<label class="field '+(TEXT_AREAS.has(key)?"full":"")+'"><span>'+esc(name)+'</span>'+control+(key==='people'?'<small>多名人员可用顿号分隔。</small>':'')+'</label>';
}

function section(caption,fields,kind,data,rows,id) {
  return '<fieldset class="form-section"><legend>'+esc(caption)+'</legend><div class="form-grid">'+fields.map(key=>input(kind,key,data,rows,id)).join("")+'</div></fieldset>';
}

export function checklist(data) {
  return CHECK_GROUPS.map(([heading,items],group) =>
    '<details class="check-section" '+(group===0?"open":"")+'><summary>'+esc(heading)+'</summary><div class="check-items">'+
    items.map((label,index)=>{
      const key = "c"+group+"_"+index;
      const value = data.checks?.[key] || {};
      return '<div class="check-item"><label for="check-'+key+'">'+esc(label)+'</label><select id="check-'+key+'" name="check-'+key+'">'+options(CHECK_STATUS,value.status || UNKNOWN)+'</select><input type="text" aria-label="'+esc(label)+'的核查说明" name="note-'+key+'" maxlength="2000" value="'+esc(value.note)+'" placeholder="说明（可选）"></div>';
    }).join("")+'</div></details>'
  ).join("");
}

export function editorForm(editor,rows) {
  const { kind,id,data,mode } = editor;
  let form = sections[kind];
  if (mode==="lab") form = [...sections.sample.slice(2,4),["证据材料",["files"]]];
  if (mode==="omics") form = [["采集状态与样品",["code","pointId","season","sampleStatus"]],["双宏选样计划",["dualOmicsPlan","dualOmicsReason"]],...sections.sample.slice(5,8),["数据与质控证据",["files","notes"]]];
  if (mode==="review") form = [["审核结果",["reviewStatus","reviewer","notes","files"]]];
  if (mode==="new" && kind==="sample") form = [...sections.sample.slice(0,3),...sections.sample.slice(8)];
  if (editor.fieldOnly) {
    form=kind==="sample"?sections.sample.filter((_,index)=>[0,1,8,9].includes(index)):sections[kind];
    form=form.map(([caption,keys])=>[caption,keys.filter(key=>!["taskId","parameterVersionId","sopVersion"].includes(key))]);
  }
  if(kind==="sample"&&isSoilSample(data)&&!["lab","omics","review"].includes(mode))form=[form[0],["孟塞尔土壤色度",["soilMunsellCode","soilColorCondition","soilColorStatus","soil-color-help"]],...form.slice(1)];
  const hint = mode==="omics" ? "保留原三类测序记录与原任务口径；新正式测序方案待项目参数发布，不自动套用全部新样品。Gb 为十亿碱基，区别于GB字节；按真实数据登记登录号、链接及质控状态。" : kind==="measurement" ? "一个样品、一个指标对应一条测定记录。农药填写具体化合物；未检出请登记检出限，不以 0 代替。" : kind==="strain" ? "关联真实来源样品；相似性保留比对方法、完整矩阵与证据，基因推测不替代功能实证。证明字段可填写准确附件名或 HTTPS 链接。" : mode==="checks" ? "逐项记录确认状态和现场依据。" :
    mode==="lab" ? "登记已取得的鉴定和实验记录。" : "未填项目会显示为“待核实”。涉及时刻的字段按北京时间记录。";
  return '<form id="record-form" class="record-form"><div class="modal-body"><p class="fine muted">'+hint+'</p><div id="form-error" class="form-error" role="alert" hidden></div>'+
    (mode==="checks" ? '<div>'+checklist(data)+'</div>' : form.map(([caption,keys])=>section(caption,keys,kind,data,rows,id)).join(""))+
    (mode==="correction" || mode==="sync" || mode==="review" ? '<label class="field"><span>'+ (mode==="review"?"审核意见":"补正原因")+'</span><textarea name="_note" maxlength="2000" '+(mode==="review"?"":"required")+' placeholder="填写依据及处理说明"></textarea></label>':"")+
    '</div><div class="modal-foot">'+btn("取消","close")+'<button type="submit" class="button primary">'+icon("check")+'保存记录</button></div></form>';
}

export function updateTargets(form,rows) {
  const kind = form.elements.targetKind?.value;
  const field = form.elements.targetId;
  if (field) field.innerHTML = options(choiceList(rows,kind,null),"");
}

export function editorData(editor,form) {
  const { data,kind,mode } = editor;
  const values = new FormData(form);
  const next = { ...data };
  for (const key of FIELDS[kind]) {
    if (!values.has(key)) continue;
    const raw = String(values.get(key)).trim();
    if (NUMERIC[key]) next[key] = known(raw) ? Number(raw) : null;
    else if (DATETIMES.has(key)) {
      const original = data[key];
      next[key] = raw ? (dateValue(key,original) === raw ? original : new Date(raw + "+08:00").toISOString()) : "";
    } else next[key] = raw;
  }
  if (mode==="checks") {
    next.checks = {};
    for (const [group,[,items]] of CHECK_GROUPS.entries()) {
      items.forEach((_,index) => {
        const id = "c"+group+"_"+index;
        const status = values.get("check-"+id);
        const note = String(values.get("note-"+id) || "").trim();
        if (status!==UNKNOWN || note) next.checks[id] = { status,note };
      });
    }
  }
  return { data:next, note:String(values.get("_note") || "").trim() };
}

export function newEditor(rows,kind,row,extra = {}) {
  const data = { ...row?.data, ...extra.prefill };
  if ("files" in data) data.files = data.files.slice();
  const mode = extra.mode || (row?"edit":"new");
  return {
    kind,data,mode,fieldOnly:!!extra.fieldOnly,id:row?.id || crypto.randomUUID(),base:row?.revision || 0,
    files:[], markup() { return editorForm(this,rows); }
  };
}
