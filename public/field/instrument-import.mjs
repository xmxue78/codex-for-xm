import {currentFieldRows} from "./plan.mjs";
let XLSX;
export async function loadInstrumentExcel(){
 if(!XLSX){
   const [book,cp]=await Promise.all([import("./vendor/xlsx.mjs"),import("./vendor/cpexcel.full.mjs")]);
   book.set_cptable(cp);XLSX=book;
 }
 return XLSX;
}
import { INSTRUMENT_PARAMETERS, instrumentParameter, INSTRUMENT_SOURCES, INSTRUMENT_CAPABILITY_NOTE } from "./instrument-data.mjs";
import { INSTRUMENT_OPTIONS, INSTRUMENT_RELATIONS, validateInstrumentData, validateInstrumentCollection } from "./instrument-schema.mjs";
import { btn, badge, esc, options, table, valuesList, download, csv, timeLabel } from "./ui.mjs";
import { fileDraft } from "./storage.mjs";

const MAX_READINGS=400,MAX_ROWS=10000,MAX_COLUMNS=100;
const normalized=value=>String(value??"").normalize("NFKC").trim().toLowerCase().replace(/[\s_]+/g,"");
const metaAliases={sample:["sample","sample id","sample number","sample code","样品编号","样品号"],date:["date","日期"],time:["time","时间"],datetime:["datetime","timestamp","date time","测量时间","检测时间"],lot:["lot","lot name","批次","批次名称"],parameter:["parameter","analyte","项目","指标","检测项目"],value:["value","reading","读数","数值"],unit:["unit","units","单位"]};
const unitList=[...new Set(INSTRUMENT_PARAMETERS.flatMap(item=>item.units))];
export function normalizeInstrumentUnit(value) {
  const unit=String(value??"").trim().replace(/µ/g,"μ").replace(/°C/gi,"℃").replace(/°F/gi,"℉").replace(/uS\/cm/g,"μS/cm").replace(/\s*\/\s*/g,"/");
  // SI prefixes are case sensitive: mΩ must never become MΩ.
  return unitList.includes(unit)?unit:({fnu:"FNU",psu:"PSU",ph:"无量纲"})[unit.toLowerCase()]||unit;
}
function headerParts(value) {
  const raw=String(value??"").trim(),match=raw.match(/^(.*?)[(（\[]([^()（）\[\]]+)[)）\]]\s*$/);
  if(match)return {name:match[1].trim(),unit:normalizeInstrumentUnit(match[2]),rawUnit:match[2].trim()};
  // Hanna absolute EC may carry a small A after its conductivity unit (manual §7.2).
  const absolute=raw.match(/^(.*?)\s+(μS\/cm|µS\/cm|mS\/cm)\s*A$/i);
  if(absolute)return {name:"absolute EC",unit:normalizeInstrumentUnit(absolute[2]),rawUnit:absolute[2]+" A"};
  return {name:raw,unit:"",rawUnit:""};
}
export function matchInstrumentHeader(raw,instrumentKind="water") {
  const parts=headerParts(raw),name=normalized(parts.name);
  const meta=Object.entries(metaAliases).find(([,aliases])=>aliases.some(alias=>normalized(alias)===name));
  if(meta)return {...parts,meta:meta[0],parameterId:""};
  let parameter=INSTRUMENT_PARAMETERS.find(item=>item.kinds.includes(instrumentKind)&&[item.id,item.label,...item.aliases].some(alias=>normalized(alias)===name));
  if(!parameter&&name==="do")parameter=instrumentParameter(parts.unit==="%"?"do_saturation":["mg/L","ppm"].includes(parts.unit)?"do_concentration":"other");
  if(instrumentKind==="soil"&&["temperature","temp"].includes(name))parameter=instrumentParameter("soil_temperature");
  return {...parts,parameterId:parameter?.id||"",meta:""};
}
export function parseInstrumentValue(raw,{decimalSeparator=".",text=false}={}) {
  const original=String(raw??"").trim();
  if(!original)return {value:null,textValue:"",qualifier:"",limitValue:null};
  if(text)return {value:null,textValue:original,qualifier:"",limitValue:null};
  let source=original.replace(/−/g,"-");
  if(decimalSeparator===",")source=source.replace(",",".");
  const number="[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?";
  const censored=source.match(new RegExp("^(<=|>=|<|>|≤|≥)\\s*("+number+")$"));
  if(censored){const limit=Number(censored[2]);return Number.isFinite(limit)?{value:null,textValue:"",qualifier:({"≤":"<=","≥":">="})[censored[1]]||censored[1],limitValue:limit}:{value:null,textValue:"",qualifier:"非数值标记",limitValue:null};}
  if(new RegExp("^"+number+"$").test(source)&&Number.isFinite(Number(source)))return {value:Number(source),textValue:"",qualifier:"",limitValue:null};
  return {value:null,textValue:"",qualifier:"非数值标记",limitValue:null};
}
export function parseInstrumentTime(raw,timezone="") {
  let text=String(raw??"").trim();
  if(!text)return "";
  text=text.replace(/^(\d{4}-\d{2}-\d{2}) /,"$1T");
  if(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?$/.test(text)&&/^[+-](?:0\d|1[0-4]):[0-5]\d$/.test(timezone))text+=timezone;
  const match=text.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2})(\.\d{1,3})?)?(Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/i);
  if(!match||Number(match[2])>23||Number(match[3])>59||Number(match[4]||0)>59)return "";
  const date=new Date(match[1]+"T00:00:00Z");
  if(!Number.isFinite(+date)||date.toISOString().slice(0,10)!==match[1]||!Number.isFinite(Date.parse(text)))return "";
  return new Date(text).toISOString();
}
export function matchInstrumentSample(raw,rows=[]) {
  const code=String(raw??"").trim(),uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(code),decimal=/^\d{1,4}$/.test(code)&&Number(code)>=1&&Number(code)<=3600;
  const matches=rows.filter(row=>row.kind==="sample"&&(uuid?row.id.toLowerCase()===code.toLowerCase():/^\d{4}$/.test(code)&&Number(code)>=1&&Number(code)<=3800&&row.data?.code===code||decimal&&row.data.numberingMode==="manual-3600"&&Number(row.data.code)===Number(code)));
  return matches.length===1?matches[0]:null;
}

function separatedRows(text,delimiter) {
  // Same quote/physical-line rules as import-data; explicit delimiters also support locale CSV.
  const rows=[];let quoted=false,closed=false,line=1,start=1,cell="",cells=[];
  const finishCell=()=>{cells.push(cell);cell="";closed=false;};
  const finishRow=()=>{finishCell();if(cells.some(value=>value.trim()))rows.push({line:start,cells});cells=[];start=line+1;};
  text=String(text).replace(/^\uFEFF/,"");
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){
      if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}
      else if(c==="\r"||c==="\n"){if(c==="\r"&&text[i+1]==="\n")i++;cell+="\n";line++;}else cell+=c;
    }else if(c===delimiter)finishCell();
    else if(c==="\r"||c==="\n"){if(c==="\r"&&text[i+1]==="\n")i++;finishRow();line++;}
    else if(c==='"'){if(cell||closed)throw new Error("第"+line+"行引号格式无效。");quoted=true;}
    else{if(closed&&c.trim())throw new Error("第"+line+"行引号结束后存在多余文字。");if(!closed)cell+=c;}
  }
  if(quoted)throw new Error("第"+start+"行引号未闭合。");if(cell||cells.length||closed)finishRow();return rows;
}
export function decodeInstrumentText(bytes,encoding="auto") {
  bytes=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
  let actual=encoding;
  if(encoding==="auto")actual=bytes[0]===255&&bytes[1]===254?"utf-16le":bytes[0]===254&&bytes[1]===255?"utf-16be":"utf-8";
  if(!["utf-8","gb18030","utf-16le","utf-16be"].includes(actual))throw new Error("请选择 UTF-8、GB18030 或 UTF-16 编码。");
  try{return {text:new TextDecoder(actual,{fatal:true}).decode(bytes).replace(/^\uFEFF/,""),encoding:actual};}catch{throw new Error("文件不能按所选编码解码，请明确选择实际编码；未替换或丢弃原始字符。");}
}
export function instrumentTableFromText(text,{delimiter="auto"}={}) {
  if(!["auto",",","\t",";"].includes(delimiter))throw new Error("分隔符无效。");
  // Check several physical lines so a one-cell calibration preamble does not hide a TSV header.
  if(delimiter==="auto"){
    const counts={",":0,"\t":0};let quoted=false;
    for(const c of text.split(/\r?\n/).slice(0,40).join("\n")){if(c==='"')quoted=!quoted;else if(!quoted&&Object.hasOwn(counts,c))counts[c]++;}
    delimiter=counts["\t"]>counts[","]?"\t":",";
  }
  const rows=separatedRows(text,delimiter);
  if(rows.length>MAX_ROWS||rows.some(row=>row.cells.length>MAX_COLUMNS))throw new Error("文件超过10000行或100列，请分批导出。");
  return rows.map(row=>({...row,rawCells:row.cells.map(value=>({value,display:value})),sheet:""}));
}
function cellRecord(cell) {
  if(!cell)return {value:null,display:""};
  const value=typeof cell.v==="number"||typeof cell.v==="boolean"||typeof cell.v==="string"?cell.v:null;
  return {value,display:String(cell.w??XLSX.utils.format_cell(cell)??value??""),...(cell.f?{formula:cell.f,cachedValueOnly:true}:{}),...(cell.t==="e"?{error:true}:{}),...(cell.z?{format:cell.z}:{})};
}
export function instrumentTablesFromWorkbook(workbook) {
  return workbook.SheetNames.map(name=>{
    const sheet=workbook.Sheets[name];if(!sheet?.["!ref"])return {sheet:name,rows:[]};
    const range=XLSX.utils.decode_range(sheet["!ref"]);
    if(range.e.r>=MAX_ROWS||range.e.c>=MAX_COLUMNS)throw new Error("工作表超过10000行或100列，请分批导出。");
    const rows=[];for(let r=range.s.r;r<=range.e.r;r++){
      const rawCells=Array.from({length:range.e.c+1},(_,c)=>cellRecord(sheet[XLSX.utils.encode_cell({r,c})]));
      if(rawCells.some(cell=>cell.display.trim()||cell.formula))rows.push({line:r+1,sheet:name,cells:rawCells.map(cell=>cell.display),rawCells});
    }return {sheet:name,rows};
  });
}
export function extractInstrumentReadings(tableRows,{instrumentKind="water",headerRow,mapping={},decimalSeparator=".",timezone="",rows:records=[]}={}) {
  if(!["soil","water"].includes(instrumentKind)||![".",","].includes(decimalSeparator))throw new Error("仪器类型或小数符号无效。");
  let headerIndex=headerRow?tableRows.findIndex(row=>row.line===Number(headerRow)):-1;
  if(!headerRow){let score=0;tableRows.slice(0,40).forEach((row,index)=>{const next=row.cells.reduce((n,cell)=>{const m=matchInstrumentHeader(cell,instrumentKind);return n+(m.parameterId?3:m.meta?1:0);},0);if(next>score){score=next;headerIndex=index;}});}
  if(headerIndex<0)throw new Error("未识别到表头，请填写实际表头物理行号并逐列映射。");
  const header=tableRows[headerIndex],columns=header.cells.map((raw,index)=>({...matchInstrumentHeader(raw,instrumentKind),column:index+1,raw,...mapping[index+1]}));
  const metadata=Object.fromEntries(Object.keys(metaAliases).map(name=>[name,columns.findIndex(column=>column.meta===name)]));
  const longFormat=metadata.parameter>=0&&metadata.value>=0;
  const candidates=[],warnings=[];
  const append=(row,column,rawValue,parameterRaw,unitRaw)=>{
    const parameterId=column.parameterId||"other",parameter=instrumentParameter(parameterId),unit=normalizeInstrumentUnit(unitRaw||(parameterId==="ph"?"无量纲":parameterId==="soil_color"?"文字":""));
    const parsed=parseInstrumentValue(rawValue,{decimalSeparator,text:parameterId==="soil_color"});
    if(!String(rawValue??"").trim())return;
    const sampleRaw=metadata.sample<0?"":row.cells[metadata.sample],sample=matchInstrumentSample(sampleRaw,records);
    const rawTime=metadata.datetime>=0?row.cells[metadata.datetime]:[metadata.date>=0?row.cells[metadata.date]:"",metadata.time>=0?row.cells[metadata.time]:""].filter(Boolean).join(" ");
    const measuredAt=parseInstrumentTime(rawTime,timezone),flags=[];
    if(!unit||parameterId!=="other"&&!parameter.units.includes(unit))flags.push("单位未确认或与项目口径不一致");
    if(parsed.qualifier==="非数值标记")flags.push("非数值标记，未作为0或实测数值");
    if(rawTime&&!measuredAt)flags.push("原始时间格式或时区未确认");
    if(sampleRaw&&!sample)flags.push("样品编号或 UUID 未唯一匹配已有样品，请核对原始文件");
    if(column.raw.includes("A")&&parameterId==="ec")flags.push("请核对是否绝对电导率");
    if(row.rawCells?.[column.column-1]?.formula)flags.push("公式单元格仅保留已有缓存结果，未重算");
    candidates.push({id:crypto.randomUUID(),selected:true,warnings:flags,sampleRaw:sampleRaw||"",data:{instrumentKind,parameterId,parameterLabel:parameter.label,measurementKind:parameter.measurementKind,...parsed,unit,basis:"未核实",rawParameter:String(parameterRaw),rawValue:String(rawValue),rawUnit:String(column.rawUnit||unitRaw||""),rawTime,measuredAt,sourceSheet:row.sheet||"",sourceRow:row.line,sourceColumn:column.column,rawRow:{cells:row.rawCells||row.cells.map(value=>({value,display:value}))},sampleId:sample?.id||"",eventId:sample?.data.eventId||"",samplingGroupId:sample?.data.samplingGroupId||"",samplingBodyId:sample?.data.samplingBodyId||"",pointId:sample?.data.pointId||"",sharing:"待确认",confirmationStatus:"待确认",confirmedBy:"",confirmedAt:"",notes:"",files:[]}});
  };
  for(const row of tableRows.slice(headerIndex+1)) {
    if(longFormat) {
      const project=row.cells[metadata.parameter],match=matchInstrumentHeader(project,instrumentKind),valueColumn=columns[metadata.value];
      append(row,{...valueColumn,parameterId:match.parameterId||"other"},row.cells[metadata.value],project,metadata.unit>=0?row.cells[metadata.unit]:match.rawUnit);
    }else for(const column of columns)if(column.parameterId&&column.parameterId!=="ignore")append(row,column,row.cells[column.column-1],column.raw,column.unit);
    if(candidates.length>MAX_READINGS)throw new Error("每批最多400个实际项目读数，请分批导出；未截断原始数据。");
  }
  const unmapped=columns.filter(column=>!column.parameterId&&!column.meta);
  if(unmapped.length)warnings.push("未映射列保留在原文件与原始行中："+unmapped.map(column=>column.raw).join("、"));
  return {columns,candidates,warnings,headerRow:header.line,preamble:tableRows.slice(0,headerIndex).map(row=>({line:row.line,cells:row.cells})),longFormat};
}
export async function parseInstrumentFile(file,settings={}) {
  if(!file?.size||file.size>20*1024*1024)throw new Error("请选择不超过20MB的原始文件。");
  const bytes=new Uint8Array(await file.arrayBuffer()),extension=file.name.split(".").at(-1).toLowerCase();
  let tables,encoding="",delimiter=settings.delimiter||"auto";
  if(["xlsx","xls"].includes(extension)){
    if(extension==="xlsx"&&!(bytes[0]===80&&bytes[1]===75)||extension==="xls"&&!(bytes[0]===208&&bytes[1]===207))throw new Error("文件内容与Excel扩展名不一致。");
    await loadInstrumentExcel();const workbook=XLSX.read(bytes,{type:"array",cellFormula:true,cellNF:true,cellText:true,cellDates:false});tables=instrumentTablesFromWorkbook(workbook);encoding="Excel二进制/工作簿编码";
  }else if(["csv","tsv","txt"].includes(extension)){
    const decoded=decodeInstrumentText(bytes,settings.encoding||"auto");encoding=decoded.encoding;
    tables=[{sheet:"",rows:instrumentTableFromText(decoded.text,{delimiter})}];
  }else throw new Error("仪器读数导入支持CSV、TSV、TXT、XLSX或XLS；PDF和照片请作为原始证据附件。");
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),byte=>byte.toString(16).padStart(2,"0")).join("");
  const chosen=tables.find(table=>table.sheet===settings.sheet)||tables[0];
  if(!chosen?.rows.length)throw new Error("所选工作表没有实际内容。");
  return {...extractInstrumentReadings(chosen.rows,settings),tables,sheet:chosen.sheet,encoding,delimiter,hash,fileName:file.name,deviceFileValidated:false};
}

const act=(label,name,id,style="small")=>btn(label,"instrument-"+name,{style,attrs:id?{"data-id":id}:{}});
const field=(name,label,value="",type="text")=>'<label class="field"><span>'+esc(label)+'</span><input name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+(type==="number"?'step="any"':'maxlength="500"')+'></label>';
const choice=(name,label,items,value="")=>'<label class="field"><span>'+esc(label)+'</span><select name="'+name+'">'+options(items,value)+'</select></label>';
const area=(name,label,value="")=>'<label class="field full"><span>'+esc(label)+'</span><textarea name="'+name+'" rows="2" maxlength="4000">'+esc(value)+'</textarea></label>';
const recordLabel=row=>row.data?.code||row.data?.title||row.id.slice(0,8);
const scopeKeys=Object.keys(INSTRUMENT_RELATIONS).filter(key=>key!=="batchId");
const scopeLabels={eventId:"采样事件",samplingGroupId:"采样组",samplingBodyId:"实际独立单元",sampleId:"样品",pointId:"位点"};
function scopes(rows,context={}) {
 if(context.quickScope)return '<p class="callout full">本次关联 '+esc(context.quickScope)+'</p>'+scopeKeys.map(key=>'<input type="hidden" name="'+key+'" value="'+esc(context[key]||"")+'">').join("");
 rows=currentFieldRows(rows);return scopeKeys.map(key=>choice(key,scopeLabels[key],[["","待关联"],...rows.filter(row=>row.kind===INSTRUMENT_RELATIONS[key]).map(row=>[row.id,recordLabel(row)])],context[key]||"")).join("");}
export function renderInstrumentPage(ctx={}) {
  const rows=ctx.rows||[],readings=rows.filter(row=>row.kind==="instrumentReading"),batches=rows.filter(row=>row.kind==="measurementBatch");
  return '<div class="page-head"><div><h1>土壤与水质仪器读数</h1><p>保留原始文件、实际单位和人工确认记录；一个共用测量仅登记一次。</p></div><div class="actions">'+act("导入原始数据","import",null,"primary")+act("手工录入／读数照片","manual")+act("导出实际读数CSV","export")+'</div></div><p class="callout">'+esc(INSTRUMENT_CAPABILITY_NOTE)+'</p><div class="stat-grid">'+[["仪器批次",batches.length],["实际项目读数",readings.length],["待人工确认",readings.filter(row=>row.data.confirmationStatus!=="已人工确认").length],["未关联采样对象",readings.filter(row=>!scopeKeys.some(key=>row.data[key])).length]].map(([label,n])=>'<section class="card card-pad"><h3>'+label+'</h3><strong>'+n+'</strong></section>').join("")+'</div><section class="card card-pad"><h2>读数与待补资料</h2>'+(readings.length?table(["项目／原始读数","实际数值／单位","测量／共享口径","关联／时间","状态／操作"],readings.map(row=>{const d=row.data;return [esc(d.parameterLabel)+'<small>'+esc(d.rawValue)+'</small>',esc(d.value??(d.qualifier?d.qualifier+(d.limitValue??""):d.textValue||"未取得确定数值"))+" "+esc(d.unit||"单位待确认"),esc(d.measurementKind)+"<small>"+esc(d.sharing)+" · "+esc(d.basis)+"</small>",esc(scopeKeys.map(key=>rows.find(item=>item.kind===INSTRUMENT_RELATIONS[key]&&item.id===d[key])).filter(Boolean).map(recordLabel).join(" / ")||"待关联")+"<small>"+esc(d.measuredAt?timeLabel(d.measuredAt):d.rawTime||"时间待补")+"</small>",badge(d.confirmationStatus)+act("核对／补充","review",row.id)];}),"实际仪器读数"):"<p>尚无仪器读数。可先保存原照片和待确认读数，稍后补充单位、校准与关联信息。</p>")+'</section><section class="card card-pad pad-top"><h2>仪器批次与原始证据</h2>'+batches.map(row=>'<p>'+esc(recordLabel(row))+" · "+esc(row.data.deviceModel||"型号待补")+" · "+esc(row.data.sourceMode)+" "+(row.data.files||[]).map(file=>btn(file.name,"open-file",{style:"small",attrs:{"data-file":file.id}})).join("")+act("查看批次信息","batch",row.id)+'</p>').join("")+'</section>';
}
export function createInstrumentController({modal,getRows,saveRecord,saveBatch,onSaved}) {
  let state=null,busy=false;
  const form=(body,submitLabel)=>'<form id="instrument-form"><div class="modal-body"><p class="callout">'+esc(INSTRUMENT_CAPABILITY_NOTE)+'</p><div id="instrument-error" class="form-error" role="alert" hidden></div>'+body+'</div><div class="modal-foot">'+btn("取消","close")+'<button type="submit" class="button primary">'+submitLabel+'</button></div></form>';
  const deviceFields=d=>field("deviceModel","仪器实际型号",d.deviceModel||"")+field("deviceId","仪器编号",d.deviceId||"")+field("operator","实际操作人员",d.operator||"")+area("method","实际检测方法／温度补偿与TDS系数",d.method||"")+area("pretreatment","实际前处理／提取液／稀释信息",d.pretreatment||"")+area("calibration","实际校准记录（未知留空）",d.calibration||"");
  const readingFields=d=>choice("parameterId","检测项目",INSTRUMENT_PARAMETERS.filter(p=>p.kinds.includes(d.instrumentKind)).map(p=>[p.id,p.label]),d.parameterId||"")+field("rawParameter","原始项目名称",d.rawParameter||"")+field("rawValue","原始读数（保留 <、OL 等标记）",d.rawValue||"")+field("unit","原始单位；不作数值换算",d.unit||"")+field("rawTime","原始时间／带时区ISO时间",d.rawTime||"")+field("timezone","无时区ISO日期的实际UTC偏移（可选）","")+choice("measurementKind","测量／计算口径",INSTRUMENT_OPTIONS.measurementKind,d.measurementKind||"未核实")+choice("basis","实际读数基准",INSTRUMENT_OPTIONS.basis,d.basis||"未核实")+choice("sharing","共用与独立口径",INSTRUMENT_OPTIONS.sharing,d.sharing||"待确认")+scopes(getRows(),d)+choice("confirmationStatus","人工核对状态",INSTRUMENT_OPTIONS.confirmationStatus,d.confirmationStatus||"待确认")+field("confirmedBy","人工核对人员",d.confirmedBy||"")+area("notes","读数备注／异常原因",d.notes||"");
  function openFor(context={}) {state={mode:"start",context:{...context,instrumentKind:context.instrumentKind||"soil"}};modal("仪器读数登记",'<div class="modal-body"><p>'+esc(context.quickScope||"")+'</p><p>'+esc(INSTRUMENT_CAPABILITY_NOTE)+'</p></div><div class="modal-foot">'+act("导入CSV／Excel","import")+act("手工读数与原照片","manual")+btn("关闭","close")+'</div>',{type:"instrument"});}
  async function importFile(file,context={}) {
    if(busy)throw new Error("仪器文件正在处理，请稍候。");busy=true;
    state={mode:"preview",file,context:{...context},settings:{instrumentKind:context.instrumentKind||"soil",encoding:"auto",delimiter:"auto",decimalSeparator:".",timezone:""}};
    try{state.parsed=await parseInstrumentFile(file,{...state.settings,rows:getRows()});preview();}catch(error){state=null;throw error;}finally{busy=false;}
  }
  function openInput(mode) {
    const context=state?.context||{instrumentKind:"soil"};state={mode,context};
    const head=context.quickScope?'<p class="full">'+(context.instrumentKind==="water"?"水质":"土壤")+' · '+esc(context.quickScope)+'</p><input type="hidden" name="instrumentKind" value="'+context.instrumentKind+'">':choice("instrumentKind","土壤／水质",[["soil","土壤"],["water","水质"]],context.instrumentKind);
    const body=mode==="import"?head+'<label class="field full"><span>原始CSV / Excel（最大20MB，原件随批次保存）</span><input name="source" type="file" required accept=".csv,.tsv,.txt,.xlsx,.xls"></label>'+choice("encoding","文本编码",[["auto","BOM识别；无BOM严格UTF-8"],["utf-8","UTF-8"],["gb18030","GB18030"],["utf-16le","UTF-16 LE"],["utf-16be","UTF-16 BE"]],"auto")+choice("delimiter","分隔符",[["auto","自动逗号／制表符"],[";","分号"]],"auto")+choice("decimalSeparator","小数符号",[[".","点（.）"],[",","逗号（,）"]],".")+field("headerRow","实际表头物理行号（自动识别失败时填写）","","number")+field("timezone","无时区ISO时间的实际UTC偏移（如 +08:00；可留空）",""):
      head+readingFields({...context,parameterId:"other"})+deviceFields({})+'<label class="field full"><span>原始读数照片／校准证据（OCR未启用，每个最大20MB）</span><input name="evidence" type="file" multiple accept=".jpg,.jpeg,.png,.webp,.heic,.heif,.pdf"></label>';
    modal(mode==="import"?"导入仪器原始数据":"手工读数与原始证据",form('<div class="form-grid">'+body+'</div>',mode==="import"?"解析并人工核对":"保存实际读数"),{type:"instrument"});
  }
  function preview() {
    const parsed=state.parsed;
    const columnMapping=parsed.columns.map(column=>'<tr><td>'+esc(column.column)+" · "+esc(column.raw)+'</td><td><select name="map-'+column.column+'">'+options([["",column.meta?"元数据："+column.meta:"不作为检测项目"],["ignore","忽略为读数"],...INSTRUMENT_PARAMETERS.filter(p=>p.kinds.includes(state.settings.instrumentKind)).map(p=>[p.id,p.label])],column.parameterId)+'</select></td><td><input name="unit-'+column.column+'" value="'+esc(column.unit)+'" maxlength="80" aria-label="原始列单位"></td></tr>').join("");
    const body='<p>实际解析 '+parsed.candidates.length+' 个项目读数。原始读数先保存为待确认；核对单位、关联对象及测量口径后标记已确认。</p><div class="form-grid">'+choice("sheet","工作表",parsed.tables.map(t=>[t.sheet,t.sheet||"文本文件"]),parsed.sheet)+field("headerRow","表头物理行号",parsed.headerRow,"number")+deviceFields({})+scopes(getRows(),state.context)+choice("sharing","本批读数的共享口径",INSTRUMENT_OPTIONS.sharing,state.context.sharing||"待确认")+choice("basis","实际读数基准",INSTRUMENT_OPTIONS.basis,"未核实")+'</div><h3>列映射（不改变原文件）</h3><div class="table-scroll"><table><thead><tr><th>原列</th><th>检测项目</th><th>原单位</th></tr></thead><tbody>'+columnMapping+'</tbody></table></div>'+act("按映射重新解析","remap")+'<p>'+esc(parsed.warnings.join("；"))+'</p>'+table(["选择","来源行列","项目","原始读数／单位","自动匹配／待核对"],parsed.candidates.map(c=>['<input type="checkbox" name="selected" value="'+c.id+'" checked aria-label="选择实际读数">',esc((c.data.sourceSheet?c.data.sourceSheet+" · ":"")+c.data.sourceRow+":"+c.data.sourceColumn),esc(c.data.parameterLabel),esc(c.data.rawValue)+" "+esc(c.data.unit||"单位待确认"),esc(c.sampleRaw||"未带样品号")+"<small>"+esc(c.warnings.join("；"))+"</small>"]),"实际文件读数预览");
    modal("人工核对仪器文件",form(body,"保存所选读数为待确认"),{type:"instrument"});
  }
  async function reparse(node) {
    const values=new FormData(node),mapping={};for(const column of state.parsed.columns)mapping[column.column]={parameterId:String(values.get("map-"+column.column)||""),unit:String(values.get("unit-"+column.column)||"")};
    state.settings={...state.settings,sheet:String(values.get("sheet")||""),headerRow:Number(values.get("headerRow"))||undefined,mapping};state.parsed=await parseInstrumentFile(state.file,{...state.settings,rows:getRows()});preview();
  }
  function scopeData(values,fallback={}) {return Object.fromEntries(scopeKeys.map(key=>[key,String(values.get(key)||fallback[key]||"")]));}
  function batchData(values,{files=[],parsed,instrumentKind,mode="手工录入"}={}) {return {code:"仪器-"+new Date().toISOString().replace(/[-:.TZ]/g,"")+"-"+crypto.randomUUID().slice(0,6),title:mode==="文件导入"?parsed.fileName:"手工仪器读数",instrumentKind,sourceMode:mode,deviceModel:String(values.get("deviceModel")||""),deviceId:String(values.get("deviceId")||""),operator:String(values.get("operator")||""),method:String(values.get("method")||""),pretreatment:String(values.get("pretreatment")||""),calibration:String(values.get("calibration")||""),sourceFileName:parsed?.fileName||"",sourceFileHash:parsed?.hash||"",encoding:parsed?.encoding||"",delimiter:parsed?.delimiter||"",decimalSeparator:state.settings?.decimalSeparator||".",importedAt:new Date().toISOString(),metadata:parsed?{deviceFileValidated:false,parserVersion:"instrument-import-1",headerRow:parsed.headerRow,preamble:parsed.preamble,sheet:parsed.sheet,warnings:parsed.warnings}: {deviceFileValidated:false},notes:"",files};}
  async function saveNew(batch,readings,files) {
    if(typeof saveBatch!=="function")throw new Error("仪器批量保存接口尚未接入，请联系维护人员；未执行部分保存。");
    if(state.context?.quickScope){
      for(const r of readings)if(r.sharing!==state.context.sharing||scopeKeys.some(k=>(r[k]||"")!==(state.context[k]||"")))throw Error("关联范围或共享口径已改变，请返回快采重新选择。");
    }
    const batchId=crypto.randomUUID(),allRows=[...getRows(),{kind:"measurementBatch",id:batchId,data:batch}],cleanBatch=validateInstrumentData("measurementBatch",batch);
    const records=[{kind:"measurementBatch",id:batchId,base:0,data:cleanBatch,action:"创建",note:"保存原始仪器批次"}];
    for(const [index,data] of readings.entries()){const id=crypto.randomUUID(),clean=validateInstrumentCollection("instrumentReading",{...data,batchId,code:batch.code+"-"+String(index+1).padStart(3,"0")},allRows,{id});records.push({kind:"instrumentReading",id,base:0,data:clean,action:"创建",note:"实际读数登记"});allRows.push({kind:"instrumentReading",id,data:clean});}
    await saveBatch(records,files);return records;
  }
  async function submit(event) {
    if(event.target.id!=="instrument-form")return;event.preventDefault();if(busy||!state)return;
    const node=event.target,values=new FormData(node),error=node.querySelector("#instrument-error"),submitButton=node.querySelector('[type="submit"]');busy=true;submitButton.disabled=true;
    try {
      if(state.mode==="import"){
        state.file=values.get("source");state.settings=Object.fromEntries(["instrumentKind","encoding","delimiter","decimalSeparator","timezone","headerRow"].map(key=>[key,String(values.get(key)||"")]));state.context.instrumentKind=state.settings.instrumentKind;
        state.parsed=await parseInstrumentFile(state.file,{...state.settings,rows:getRows()});state.mode="preview";preview();return;
      }
      let saved;
      if(state.mode==="preview"){
        const selected=new Set(values.getAll("selected")),candidates=state.parsed.candidates.filter(c=>selected.has(c.id));if(!candidates.length)throw new Error("请选择至少一个实际读数。");
        if(getRows().some(row=>row.kind==="measurementBatch"&&row.data.sourceFileHash===state.parsed.hash&&(row.data.metadata?.sheet||"")===state.parsed.sheet))throw new Error("相同原文件的工作表已登记，请从已有批次核对，避免重复导入。");
        const draft=fileDraft(state.file),{blob,...metadata}=draft,batch=batchData(values,{files:[metadata],parsed:state.parsed,instrumentKind:state.settings.instrumentKind,mode:"文件导入"});
        const explicit=scopeData(values);
        if(state.context.quickScope&&candidates.some(c=>scopeKeys.some(k=>c.data[k]&&c.data[k]!==explicit[k])||(c.sampleRaw&&!c.data.sampleId)))throw Error("原文件中的样品关联与所选范围不一致，请逐份核对。");
        const readings=candidates.map(c=>({...c.data,...Object.fromEntries(scopeKeys.map(key=>[key,explicit[key]||c.data[key]])),sharing:String(values.get("sharing")||"待确认"),basis:String(values.get("basis")||"未核实"),encoding:state.parsed.encoding}));
        saved=await saveNew(batch,readings,[{id:draft.id,blob}]);
      }else {
        const kind=state.mode==="review"?state.row.data.instrumentKind:String(values.get("instrumentKind")||"soil"),parameter=instrumentParameter(String(values.get("parameterId")||"other"));
        const rawValue=String(values.get("rawValue")||""),rawTime=String(values.get("rawTime")||""),status=String(values.get("confirmationStatus")||"待确认");
        const reading={...(state.row?.data||{}),instrumentKind:kind,parameterId:parameter.id,parameterLabel:parameter.label,rawParameter:String(values.get("rawParameter")||parameter.label),rawValue,rawUnit:state.row?.data.rawUnit??String(values.get("unit")||""),unit:normalizeInstrumentUnit(values.get("unit")),...parseInstrumentValue(rawValue,{text:parameter.id==="soil_color"}),rawTime,measuredAt:parseInstrumentTime(rawTime,String(values.get("timezone")||"")),...scopeData(values),measurementKind:String(values.get("measurementKind")||"未核实"),basis:String(values.get("basis")||"未核实"),sharing:String(values.get("sharing")||"待确认"),confirmationStatus:status,confirmedBy:String(values.get("confirmedBy")||""),confirmedAt:status==="已人工确认"?new Date().toISOString():"",notes:String(values.get("notes")||""),files:[...(state.row?.data.files||[])]};
        if(state.mode==="review"){
          const current=getRows().find(row=>row.kind==="instrumentReading"&&row.id===state.row.id);if(!current||current.revision!==state.row.revision)throw new Error("读数已更新，请重新打开核对。");
          const drafts=values.getAll("evidence").filter(file=>file?.size).map(file=>fileDraft(file));reading.files.push(...drafts.map(({blob,...metadata})=>metadata));
          const data=validateInstrumentCollection("instrumentReading",reading,getRows(),{id:current.id});saved=await saveRecord({kind:"instrumentReading",id:current.id,base:current.revision,data,action:"更新",note:"人工核对仪器读数",files:drafts.map(d=>({id:d.id,blob:d.blob}))});
        }else {
          const drafts=values.getAll("evidence").filter(file=>file?.size).map(file=>fileDraft(file)),metadata=drafts.map(({blob,...meta})=>meta),batch=batchData(values,{files:metadata,instrumentKind:kind});
          saved=await saveNew(batch,[{sourceRow:null,sourceColumn:null,rawRow:{manual:true},...reading}],drafts.map(d=>({id:d.id,blob:d.blob})));
        }
      }
      state=null;node.closest("dialog")?.close();await onSaved?.(saved);
    }catch(e){error.textContent=e.message;error.hidden=false;}finally{busy=false;submitButton.disabled=false;}
  }
  function typeChanged(event) {
    if(event.target.name!=="instrumentKind"||event.target.form?.id!=="instrument-form"||state?.mode!=="manual")return;
    const select=event.target.form.elements.parameterId;select.innerHTML=options(INSTRUMENT_PARAMETERS.filter(p=>p.kinds.includes(event.target.value)).map(p=>[p.id,p.label]),"other");
  }
  document.addEventListener("submit",submit);document.addEventListener("change",typeChanged);
  return {openFor,importFile,async handle(action,button={}) {
    if(!action.startsWith("instrument-"))return false;const mode=action.slice(11),id=button.dataset?.id;
    if(["import","manual"].includes(mode)){openInput(mode);return true;}
    if(mode==="remap"){const form=document.getElementById("instrument-form");try{await reparse(form);}catch(e){const error=form.querySelector("#instrument-error");error.textContent=e.message;error.hidden=false;}return true;}
    if(mode==="review"){
      const row=getRows().find(r=>r.kind==="instrumentReading"&&r.id===id);if(!row)throw new Error("实际读数不存在。");state={mode:"review",row,context:{instrumentKind:row.data.instrumentKind}};
      modal("核对实际读数",form('<p>原始来源：'+esc(row.data.sourceSheet||"手工／文本")+" · 行 "+esc(row.data.sourceRow||"无")+" · 列 "+esc(row.data.sourceColumn||"无")+'</p><div class="form-grid">'+readingFields(row.data)+'<label class="field full"><span>补充原读数照片／证据（OCR未启用）</span><input name="evidence" type="file" multiple accept=".jpg,.jpeg,.png,.webp,.heic,.heif,.pdf"></label></div>'+(row.data.files||[]).map(file=>btn(file.name,"open-file",{style:"small",attrs:{"data-file":file.id}})).join(""),"保存人工核对"),{type:"instrument"});return true;
    }
    if(mode==="batch"){
      const row=getRows().find(r=>r.kind==="measurementBatch"&&r.id===id);if(!row)throw new Error("仪器批次不存在。");
      modal("仪器原始批次",'<div class="modal-body">'+valuesList(Object.entries(row.data).filter(([key])=>!["files","metadata"].includes(key)).map(([key,value])=>[key,esc(value||"未填写")]))+'<details><summary>原始文件信息</summary><pre>'+esc(JSON.stringify(row.data.metadata,null,2))+'</pre></details></div><div class="modal-foot">'+btn("关闭","close")+'</div>',{type:"instrument"});return true;
    }
    if(mode==="export"){
      const headers=["读数UUID","项目","数值","文字读数","限定符","阈值","单位","原始读数","原始单位","口径","基准","共享","状态","实际时间","原始时间","批次UUID","事件UUID","采样组UUID","独立单元UUID","样品UUID","位点UUID","源工作表","源行","源列"];
      const keys=["parameterLabel","value","textValue","qualifier","limitValue","unit","rawValue","rawUnit","measurementKind","basis","sharing","confirmationStatus","measuredAt","rawTime","batchId","eventId","samplingGroupId","samplingBodyId","sampleId","pointId","sourceSheet","sourceRow","sourceColumn"];
      download("土壤水质实际读数.csv",csv([headers,...getRows().filter(r=>r.kind==="instrumentReading").map(r=>[r.id,...keys.map(key=>r.data[key]??"")])]),"text/csv;charset=utf-8");return true;
    }
    return false;
  },dispose(){document.removeEventListener("submit",submit);document.removeEventListener("change",typeChanged);}};
}
