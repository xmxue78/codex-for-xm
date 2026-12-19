import { FIELDS, FIELD_NAMES, OPTIONS, NUMERIC, DATES, DATETIMES, RELATIONS, KIND_LABELS, validateData, known } from "./model.mjs";
import { btn, esc, options } from "./ui.mjs";
import { active, fileDraft, readMeta, writeMeta, saveLocalBatch } from "./storage.mjs";
import { readStepTracks } from "./two-step-data.mjs";
import { importGPS } from "./import-data.mjs";
const importExcel=async (...args)=>(await import("./excel-import.mjs")).importExcel(...args);
import { candidateErrors } from "./batch-model.mjs";

const $ = selector => document.querySelector(selector);
const metadata = ({blob,role,...file}) => file;
const label = row => row.data.code || row.data.title || "编号待补充";
const fieldLabel = field => field==="code"?"样品编号":field.startsWith("point.")?"样点"+(FIELD_NAMES[field.slice(6)]||field.slice(6)):FIELD_NAMES[field]||field;

export function createBatchImporter({modal,getRows,onSaved,gpsOnly=false}) {
  let tracksOnly=false,hasPrior=false,cacheKey;
  let draft;
  let busy = false;
  let confirmed = false;
  let editing;
  let urls = [];
  let message = "";

  const selected = () => draft.records.filter(row => row.selected);
  async function persist() { await writeMeta(cacheKey,draft); }
  function cleanURLs() { urls.forEach(url => URL.revokeObjectURL(url)); urls=[]; }
  function photoList() {
    return draft.files.filter(file => file.role==="photo").map(file => {
      const url=URL.createObjectURL(file.blob);
      urls.push(url);
      return '<figure class="batch-photo"><a href="'+url+'" target="_blank" rel="noopener"><img src="'+url+'" alt="'+esc(file.name)+'" loading="lazy"></a><figcaption>'+esc(file.name)+'</figcaption>'+btn("移除照片","batch-remove-photo",{style:"small",attrs:{'data-file':file.id,disabled:busy}})+'</figure>';
    }).join("");
  }

  function render(force = false) {
    const dialog=$("#dialog");
    if (!force && (!dialog.open || (!$("#batch-body") && !$("#batch-edit-form")))) return;
    const scroll=force?0:dialog.scrollTop;
    cleanURLs();
    const errors=candidateErrors(draft.records,getRows());
    const rows=selected();
    const invalid=rows.filter(row => errors.get(row.id)?.length).length;
    const photos=draft.files.filter(file => file.role==="photo");
    const warnings=draft.warnings;
    const unattachedPhotos=photos.length>0&&!rows.some(row=>["point","sample"].includes(row.kind));
    const disabled=busy||!confirmed||!rows.length||invalid>0||unattachedPhotos;
    modal(tracksOnly?"导入两步路轨迹":gpsOnly?"恢复未保存的导入草稿":"Excel 与 GPS 批量导入",'<div class="modal-body batch-body" id="batch-body">'+
      (tracksOnly?'<p>只读取 GPX 或 KML 轨迹线。标注请在“快速采样”中录入。请核对轨迹来源、日期和 WGS 84 坐标。</p>'+(hasPrior?btn("查看本机未保存的导入草稿","batch-restore",{style:"small"}):""):gpsOnly?'<p>保留了本机未完成的导入，请逐条核对。</p>':'<p>Excel 自动匹配样品表头，GPS 文件自动整理为样点和轨迹。先核对，再整批保存；已有记录不会被覆盖。</p>')+
      '<div class="batch-inputs">'+(gpsOnly?"":'<label class="field"><span>Excel 样品表 · 可多选</span><input type="file" class="file-input" id="batch-excel" accept=".xlsx,.xls" multiple'+(busy?' disabled':'')+'><small>支持 XLSX、XLS 和多个工作表，自动识别样品编号、日期、物种、材料、保存及实验进度。</small></label>')+
      (tracksOnly?'<label class="field"><span>两步路轨迹文件 · 可多选</span><input type="file" class="file-input" id="batch-gps" multiple'+(busy?' disabled':'')+'><small>每份不超过 12 MB，每条轨迹最多 8000 个坐标点。</small></label>':gpsOnly?"":'<label class="field"><span>GPS 文件 · 可多选</span><input type="file" class="file-input" id="batch-gps" accept=".gpx,.kml,.csv,.tsv" multiple'+(busy?' disabled':'')+'><small>GPX、KML、CSV、TSV；单个文件不超过 12 MB，每批最多 500 条记录。</small></label>')+
      (gpsOnly?"":'<label class="field"><span>相关照片 · 可多选（可选）</span><input type="file" class="file-input" id="batch-photos" accept="image/*" multiple'+(busy?' disabled':'')+'><small>最多 10 张，每张不超过 20 MB。统一关联所选样品、样点；不识别手写文字。</small></label>')+'</div>'+
      '<p class="batch-note">文件在本机解析，断网也可导入。请核对编号、日期和坐标。经纬度以 WGS84 保存，未知坐标系不会自动换算。</p>'+
      '<p class="callout" id="batch-message" role="status"'+(message?'':' hidden')+'>'+esc(message)+'</p>'+
      ((draft.sheets||[]).length?'<details class="callout" open><summary>Excel 字段识别结果</summary>'+draft.sheets.map(sheet=>'<div class="summary-block"><b>'+esc(sheet.file)+' · '+esc(sheet.name)+'</b><span>'+esc(sheet.skippedReason||'表头第 '+sheet.headerRow+' 行 · '+sheet.count+' 行数据')+'</span>'+(sheet.mappings?.length?'<p>'+sheet.mappings.map(item=>esc(item.column)+' → '+esc(fieldLabel(item.field))).join('；')+'</p>':'')+(sheet.unmapped?.length?'<p>未匹配列（保留备注）：'+sheet.unmapped.map(esc).join('、')+'</p>':'')+'</div>').join('')+'</details>':'')+
      (draft.files.length?'<details><summary>本机已保存 '+draft.files.length+' 个来源文件</summary><ul class="note-list">'+draft.files.map(file=>'<li>'+esc(file.name)+'</li>').join('')+'</ul></details>':'')+
      (photos.length?'<div class="batch-photos">'+photoList()+'</div>':'')+
      (warnings.length?'<details class="callout warn" open><summary>导入提醒 · '+warnings.length+' 项</summary><ul class="note-list">'+warnings.map(w=>'<li>'+esc(w)+'</li>').join('')+'</ul></details>':'')+
      '<div class="batch-summary"><b>'+draft.records.length+' 条候选记录 · 已选 '+rows.length+' 条</b><span>'+(gpsOnly?"":rows.filter(r=>r.kind==="sample").length+' 份样品 / ')+rows.filter(r=>r.kind==="point").length+' 个样点 / '+rows.filter(r=>r.kind==="track").length+' 条轨迹</span></div>'+
      (draft.records.length?'<div class="table-scroll"><table class="batch-table"><caption class="sr-only">待导入的样品和 GPS 记录</caption><thead><tr><th><label class="inline"><input type="checkbox" id="batch-all" aria-label="选择全部记录"'+(draft.records.every(row=>row.selected)?' checked':'')+(busy?' disabled':'')+'>选择</label></th><th>类型 / 编号或名称</th><th>样品信息 / 坐标</th><th>来源与核对</th><th>修改</th></tr></thead><tbody>'+draft.records.map(row=>{
        const issues=errors.get(row.id)||[];
        const notices=[...issues,...(row.warnings||[])];
        const point=[...getRows(),...draft.records].find(item=>item.kind==="point"&&item.id===row.data.pointId);
        const location=row.kind==="sample"?[row.data.season,row.data.sampleType,Number.isInteger(row.data.replicate)?'重复 '+row.data.replicate:'',row.data.species||row.data.latin,row.data.material,point?'样点 '+label(point):'关联样点待核实',row.data.storage].filter(known).join(' · '):row.kind==="track"?row.data.segments.flat().length+' 个点 / '+row.data.segments.length+' 段':Number.isFinite(row.data.lat)&&Number.isFinite(row.data.lng)?'纬度 '+row.data.lat.toFixed(6)+'，经度 '+row.data.lng.toFixed(6):'坐标待补充';
        return '<tr><td><input type="checkbox" data-batch-select="'+row.id+'" aria-label="选择 '+esc(label(row))+'"'+(row.selected?' checked':'')+(busy?' disabled':'')+'></td><td><small>'+KIND_LABELS[row.kind]+'</small><br><b>'+esc(label(row))+'</b>'+(row.data.date?'<br><small>'+esc(row.data.date)+'</small>':'')+'</td><td>'+esc(location)+'</td><td><small>'+esc(row.source)+'</small>'+(notices.length?'<details class="batch-issues"'+(issues.length?' open':'')+'><summary>'+notices.length+' 项'+(issues.length?'需处理':'提醒')+'</summary><ul>'+notices.map(t=>'<li>'+esc(t)+'</li>').join('')+'</ul></details>':'')+'</td><td>'+btn("编辑字段","batch-edit",{style:"small",attrs:{'data-id':row.id,disabled:busy}})+'</td></tr>';
      }).join('')+'</tbody></table></div>':'<div class="callout">'+(gpsOnly?'选择文件后，请核对轨迹信息。':'选择 Excel 样品表或 GPS 文件后，识别结果将在这里显示。原始文件会关联到样品、样点作为来源证据。')+'</div>')+
      '<label class="inline batch-confirm"><input type="checkbox" id="batch-confirm"'+(confirmed?' checked':'')+(busy?' disabled':'')+'><span>我已核对所选记录的编号、日期、样点关联、坐标基准及所有导入提醒。</span></label>'+
      (invalid?'<p class="form-error">'+invalid+' 条所选记录需修改或取消选择，才能保存。</p>':'')+
      (unattachedPhotos?'<p class="form-error">照片需要关联至少一条所选样品或样点。请选择记录，或移除照片后保存轨迹。</p>':'')+
      '</div><div class="modal-foot">'+btn("清空本批草稿","batch-clear",{attrs:{disabled:busy}})+btn("保存所选 "+rows.length+" 条","batch-save",{style:"primary",attrs:{disabled}})+'</div>',{type:"batch"});
    dialog.scrollTop=scroll;
  }

  async function loadGPS(files) {
    if (files.length>20) throw new Error("每次最多选择 20 个 GPS 文件。");
    busy=true; confirmed=false; message=tracksOnly?"正在读取两步路轨迹…":"正在读取 GPS 文件…"; render();
    try {
      for (const file of files) {
        try {
          const parsed=await (tracksOnly?readStepTracks(file):importGPS(file));
          if (draft.records.length+parsed.records.length>500) throw new Error("合计超过每批 500 条，请分批导入。");
          const source=tracksOnly?null:{...fileDraft(file),role:"gps"};
          const incoming=parsed.records.map(record=>({ ...record,id:crypto.randomUUID(),selected:true,data:{...record.data,...(record.kind==="point"?{files:[metadata(source)]}:{})} }));
          draft.records.push(...incoming);
          if (incoming.length&&!tracksOnly) draft.files.push(source);
          draft.warnings.push(...parsed.warnings.map(w=>file.name+"："+w));
        } catch (error) { draft.warnings.push(file.name+"："+error.message); }
      }
      await persist();
      message="解析结果已保存在本机。请核对提醒和候选记录；尚未保存为正式台账。";
    } catch(error) { message="草稿暂未成功保存，请勿关闭页面。"+error.message; }
    finally {busy=false;render();}
  }

  async function loadExcel(files) {
    if (files.length>10) throw new Error("每次最多选择 10 个 Excel 文件。");
    busy=true;confirmed=false;message="正在识别 Excel 工作表和样品字段…";
    const note=$("#batch-message");note.textContent=message;note.hidden=false;
    $("#batch-body").querySelectorAll("input,button").forEach(node=>node.disabled=true);
    try {
      for (const file of files) {
        try {
          const parsed=await importExcel(file,{existing:getRows(),pending:draft.records});
          if (draft.records.length+parsed.records.length>500) throw new Error("样品和新增样点合计超过每批 500 条，请分批导入。");
          const source={...fileDraft(file),role:"excel"};
          const incoming=parsed.records.map(record=>({...record,data:{...record.data,files:[...(record.data.files||[]),metadata(source)]}}));
          draft.records.push(...incoming);
          if (incoming.length) draft.files.push(source);
          draft.sheets.push(...parsed.sheets.map(sheet=>({...sheet,file:file.name})));
          draft.warnings.push(...parsed.warnings.map(w=>file.name+"："+w));
        } catch(error) {draft.warnings.push(file.name+"："+error.message);}
      }
      await persist();
      message="Excel 识别结果已保存在本机草稿。请核对字段匹配、样点关联和导入提醒，再批量保存。";
    } catch(error) {message="草稿暂未成功保存，请勿关闭页面。"+error.message;}
    finally {busy=false;render();}
  }

  async function loadPhotos(files) {
    const count=draft.files.filter(file=>file.role==="photo").length;
    if (count+files.length>10) throw new Error("每批最多关联 10 张照片。");
    const photos=files.map(file=>{
      const item=fileDraft(file);
      if (!item.type.startsWith("image/")) throw new Error("请选择图片文件。");
      return {...item,role:"photo"};
    });
    draft.files.push(...photos); confirmed=false;
    try { await persist();message="照片已保存在本机草稿中，保存所选样品和样点时会一并关联。"; }
    catch(error) {message="照片暂未成功保存，请勿关闭页面。"+error.message;}
    render();
  }

  function edit(id) {
    const row=draft.records.find(item=>item.id===id);
    if (!row) return;
    editing=row;
    const all=[...getRows(),...draft.records];
    const fields=FIELDS[row.kind].filter(field=>!["files","segments","checks","sampleTypes"].includes(field)&&(!gpsOnly||field!=="taskId"));
    modal("核对 "+KIND_LABELS[row.kind]+" · "+label(row),'<form id="batch-edit-form"><div class="modal-body"><p class="fine">修改只作用于本批草稿，返回列表后统一保存。</p><div class="form-error" id="batch-edit-error" role="alert" hidden></div><div class="form-grid">'+fields.map(field=>{
      const value=row.data[field]??"";
      const name=field==="code"?KIND_LABELS[row.kind]+"编号":FIELD_NAMES[field];
      let input;
      if (OPTIONS[field]) input='<select name="'+field+'">'+options(OPTIONS[field],value)+'</select>';
      else if (RELATIONS[field]) input='<select name="'+field+'">'+options([["","待核实"],...all.filter(r=>r.kind===RELATIONS[field]&&r.id!==row.id).map(r=>[r.id,label(r)])],value)+'</select>';
      else if (["notes","returnNotes","measures","preservation"].includes(field)) input='<textarea name="'+field+'" rows="4">'+esc(value)+'</textarea>';
      else input='<input name="'+field+'" value="'+esc(value)+'" type="'+(NUMERIC[field]?'number':DATES.has(field)?'date':DATETIMES.has(field)?'text':'text')+'"'+(NUMERIC[field]?' step="any" min="'+NUMERIC[field][0]+'" max="'+NUMERIC[field][1]+'"':'')+'>';
      return '<label class="field"><span>'+esc(name)+'</span>'+input+'</label>';
    }).join('')+'</div></div><div class="modal-foot">'+btn("返回列表","batch-back")+'<button type="submit" class="button primary">保留修改</button></div></form>',{type:"batch-edit"});
  }

  async function save() {
    const records=selected();
    const errors=candidateErrors(draft.records,getRows());
    if (!confirmed||!records.length||records.some(row=>errors.get(row.id)?.length)) throw new Error("请先处理错误，并勾选核对确认。");
    if (draft.files.some(file=>file.role==="photo")&&!records.some(row=>["point","sample"].includes(row.kind))) throw new Error("照片需要关联至少一条所选样品或样点。");
    busy=true;message="正在保存整批记录…";render();
    try {
      const photos=draft.files.filter(file=>file.role==="photo").map(metadata);
      const values=records.map(row=>({...row,data:{...row.data,...(["point","sample"].includes(row.kind)?{files:[...(row.data.files||[]),...photos]}:{})}}));
      const saved=await saveLocalBatch(values,draft.files,{clearImportDraft:cacheKey});
      draft={records:[],files:[],warnings:[],sheets:[]};confirmed=false;cleanURLs();
      $("#dialog").close();
      onSaved(saved);
    } catch(error) {message="本批未新增记录："+(error.name==="QuotaExceededError"?"本机存储空间不足，请减少照片后重试。":error.message);}
    finally {busy=false;render();}
  }

  document.addEventListener("click",async event=>{
    const button=event.target.closest('[data-action^="batch-"]');
    if (!button||busy) return;
    try {
      const action=button.dataset.action;
      if (action==="batch-restore") return open();
      if (action==="batch-edit") edit(button.dataset.id);
      if (action==="batch-back") render();
      if (action==="batch-save") await save();
      if (action==="batch-remove-photo") {draft.files=draft.files.filter(file=>file.id!==button.dataset.file);confirmed=false;await persist();render();}
      if (action==="batch-clear") {draft={records:[],files:[],warnings:[],sheets:[]};confirmed=false;message="本批草稿已清空，正式台账保持原样。";await persist();render();}
    } catch(error) {message=error.message;render();}
  });
  document.addEventListener("change",async event=>{
    const input=event.target;
    try {
      if (input.id==="batch-excel") await loadExcel(Array.from(input.files));
      else if (input.id==="batch-gps") await loadGPS(Array.from(input.files));
      else if (input.id==="batch-photos") await loadPhotos(Array.from(input.files));
      else if (input.id==="batch-confirm") {confirmed=input.checked;render();}
      else if (input.id==="batch-all"||input.hasAttribute("data-batch-select")) {
        if (input.id==="batch-all") draft.records.forEach(row=>row.selected=input.checked);
        else draft.records.find(row=>row.id===input.dataset.batchSelect).selected=input.checked;
        confirmed=false;await persist();render();
      }
    } catch(error) {message=error.message;render();}
  });
  document.addEventListener("submit",async event=>{
    if (event.target.id!=="batch-edit-form") return;
    event.preventDefault();
    try {
      const data={...editing.data};
      for (const [field,raw] of new FormData(event.target)) data[field]=NUMERIC[field]?(known(raw)?Number(raw):null):String(raw).trim();
      editing.data=validateData(editing.kind,data);
      confirmed=false;await persist();render();
    } catch(error) {const node=$("#batch-edit-error");node.textContent=error.message;node.hidden=false;}
  });

  async function open({tracks=false}={}) {
    if (!active()) throw new Error("请先联网登录并初始化本机台账。");
    tracksOnly=!!(gpsOnly&&tracks);
    cacheKey=tracksOnly?"bulu-track-import":gpsOnly?"map-gps-import":"batch-import";
    hasPrior=tracksOnly&&!!(await readMeta("map-gps-import"))?.records?.length;
    draft=await readMeta(cacheKey)||{records:[],files:[],warnings:[]};
    draft.sheets ||= [];
    confirmed=false;message="";render(true);
  }
  return {open};
}
