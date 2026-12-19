import { instrumentParameter } from "./instrument-data.mjs";

export const INSTRUMENT_FIELDS={
  measurementBatch:["code","title","instrumentKind","deviceModel","deviceId","sourceMode","encoding","delimiter","decimalSeparator","sourceFileName","sourceFileHash","importedAt","method","pretreatment","calibration","operator","metadata","notes","files"],
  instrumentReading:["code","batchId","instrumentKind","parameterId","parameterLabel","measurementKind","value","textValue","unit","basis","qualifier","limitValue","rawParameter","rawValue","rawUnit","rawTime","measuredAt","sourceSheet","sourceRow","sourceColumn","encoding","rawRow","eventId","samplingGroupId","samplingBodyId","sampleId","pointId","sharing","confirmationStatus","confirmedBy","confirmedAt","notes","files"]
};
export const INSTRUMENT_OPTIONS={instrumentKind:["soil","water"],sourceMode:["文件导入","手工录入"],measurementKind:["直接测量","仪器计算","人工记录","未核实"],basis:["原位","水样","提取液","土壤干重","土壤鲜重","未核实"],sharing:["独立读数","共享读数","待确认"],confirmationStatus:["待确认","已人工确认"],qualifier:["","<","<=",">",">=","非数值标记"]};
export const INSTRUMENT_RELATIONS={batchId:"measurementBatch",eventId:"samplingEvent",samplingGroupId:"samplingGroup",samplingBodyId:"samplingBody",sampleId:"sample",pointId:"point"};
export const INSTRUMENT_FIELD_NAMES={instrumentKind:"土壤／水质",deviceModel:"仪器实际型号",deviceId:"仪器编号",sourceMode:"录入方式",sourceFileName:"原始文件名",sourceFileHash:"原始文件 SHA-256",importedAt:"登记时间",method:"实际检测方法",pretreatment:"实际前处理",calibration:"实际校准记录",operator:"操作人员",metadata:"原始文件信息",batchId:"仪器批次",parameterId:"检测项目",parameterLabel:"检测项目名称",measurementKind:"测量／计算口径",value:"实际数值",textValue:"文字读数",unit:"原始单位",basis:"读数基准",qualifier:"限定符",limitValue:"限定阈值",rawParameter:"原始项目名",rawValue:"原始读数",rawUnit:"原始单位文字",rawTime:"原始时间文字",measuredAt:"已确认的测量时间",sourceSheet:"源工作表",sourceRow:"源物理行号",sourceColumn:"源物理列号",encoding:"文件编码",rawRow:"原始行及单元格",eventId:"采样事件",samplingGroupId:"采样组",samplingBodyId:"实际独立单元",sampleId:"实际样品",pointId:"实际位点",sharing:"共享／独立",confirmationStatus:"人工确认状态",confirmedBy:"确认人员",confirmedAt:"确认时间"};
export const INSTRUMENT_NUMERIC={value:[-1e15,1e15,"any"],limitValue:[-1e15,1e15,"any"],sourceRow:[1,1000000,1],sourceColumn:[1,16384,1]};
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const present=value=>value!==undefined&&value!==null&&value!=="";
const fileTypes={csv:"text/csv",tsv:"text/tab-separated-values",txt:"text/plain",xlsx:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",xls:"application/vnd.ms-excel",pdf:"application/pdf",jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",webp:"image/webp",heic:"image/heic",heif:"image/heif",tif:"image/tiff",tiff:"image/tiff"};
function plainJson(value,depth=0) {
  if(depth>7)throw new Error("仪器原始信息嵌套过深。");
  if(value===null||typeof value==="boolean"||typeof value==="string"&&value.length<=4000||typeof value==="number"&&Number.isFinite(value))return value;
  if(Array.isArray(value)&&value.length<=500)return value.map(item=>plainJson(item,depth+1));
  if(value&&Object.getPrototypeOf(value)===Object.prototype&&Object.keys(value).length<=100) {
    const result={};for(const [key,item] of Object.entries(value)){if(key.length>200||["__proto__","constructor","prototype"].includes(key))throw new Error("仪器原始信息字段无效。");result[key]=plainJson(item,depth+1);}return result;
  }
  throw new Error("仪器原始信息须为有限数值、文字或普通 JSON。");
}
function filesOf(files=[]) {
  if(!Array.isArray(files)||files.length>16)throw new Error("每条仪器记录最多16个附件。");
  const seen=new Set();return files.map(file=>{
    const ext=typeof file?.name==="string"?file.name.split(".").at(-1).toLowerCase():"";
    if(!file||!UUID.test(file.id||"")||seen.has(file.id)||!file.name||file.name.length>230||fileTypes[ext]!==file.type||!Number.isSafeInteger(file.size)||file.size<1||file.size>20*1024*1024)throw new Error("仪器附件元数据无效，单文件最大20MB。");
    seen.add(file.id);return {id:file.id,name:file.name,type:file.type,size:file.size};
  });
}
function iso(value) {return /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value.slice(0,10)+"T00:00:00Z").toISOString().slice(0,10)===value.slice(0,10);}
export function validateInstrumentData(kind,value) {
  if(!INSTRUMENT_FIELDS[kind]||!value||typeof value!=="object"||Array.isArray(value))throw new Error("仪器记录类型或内容无效。");
  const data={files:filesOf(value.files)},structured=kind==="measurementBatch"?"metadata":"rawRow";
  for(const key of INSTRUMENT_FIELDS[kind]) {
    if(key==="files")continue;
    if(key===structured){data[key]=plainJson(value[key]??{});if(JSON.stringify(data[key]).length>24000)throw new Error("单条仪器原始信息超过24KB，请保留原文件并减少预览列。");continue;}
    if(INSTRUMENT_NUMERIC[key]){const raw=value[key];if(!present(raw)){data[key]=null;continue;}const [min,max,step]=INSTRUMENT_NUMERIC[key];if(typeof raw!=="number"||!Number.isFinite(raw)||raw<min||raw>max||step===1&&!Number.isSafeInteger(raw))throw new Error("仪器数值或源行列号无效。");data[key]=raw;continue;}
    const raw=value[key]??"";if(typeof raw!=="string"||raw.length>(["notes","calibration","pretreatment","method"].includes(key)?4000:key==="rawValue"?1000:500))throw new Error("仪器文字字段格式或长度无效。");data[key]=raw.trim();
    if(INSTRUMENT_OPTIONS[key]&&!INSTRUMENT_OPTIONS[key].includes(data[key]))throw new Error("仪器字段选项无效："+key);
    if(INSTRUMENT_RELATIONS[key]&&data[key]&&!UUID.test(data[key]))throw new Error("仪器关联须使用真实记录 UUID。");
  }
  if(!data.code)throw new Error("请填写仪器记录编号。");
  if(kind==="measurementBatch") {
    if(!data.title||!iso(data.importedAt))throw new Error("仪器批次名称和登记时间无效。");
    if(data.sourceFileHash&&!/^[a-f0-9]{64}$/.test(data.sourceFileHash))throw new Error("原文件 SHA-256 无效。");
    if(data.sourceMode==="文件导入"&&(!data.sourceFileName||!data.sourceFileHash||!data.files.length))throw new Error("文件导入须保留原始文件及其 SHA-256。");
    return data;
  }
  const parameter=instrumentParameter(data.parameterId);
  if(!data.batchId||!parameter||!parameter.kinds.includes(data.instrumentKind))throw new Error("请选择仪器批次和适用的检测项目。");
  if(!data.parameterLabel||!data.rawParameter)throw new Error("请保留检测项目名称和原始项目名。");
  for(const key of ["measuredAt","confirmedAt"])if(data[key]&&!iso(data[key]))throw new Error("测量或确认时间须包含明确时区。");
  if(data.qualifier&&data.value!==null)throw new Error("限定或错误标记不能当作确定的实际数值。");
  if(["<","<=",">",">="].includes(data.qualifier)&&data.limitValue===null)throw new Error("限定读数须保留阈值。");
  if(data.value!==null&&data.limitValue!==null)throw new Error("实际数值与限定阈值不能同时填写。");
  if(data.value!==null&&data.textValue)throw new Error("数值与文字读数不能同时填写。");
  if(data.confirmationStatus==="已人工确认") {
    if(!data.confirmedBy||!data.confirmedAt||data.sharing==="待确认")throw new Error("人工确认须具名、记录时间并明确共享口径。");
    if(!data.rawValue&&!data.textValue)throw new Error("请保留实际原始读数。");
    if(data.parameterId!=="other"&&(!parameter.units.includes(data.unit)||data.value===null&&!data.textValue&&!data.qualifier))throw new Error("标准项目须有适用的明确单位和有效读数；异常值可保存待确认。");
    if(data.parameterId==="soil_color"&&!data.textValue)throw new Error("土色须填写实际标准色卡文字记录。");
    if(data.basis==="未核实"&&["potassium_ion","sodium_ion","calcium_ion","nitrate","nitrate_nitrogen"].includes(data.parameterId))throw new Error("离子浓度须先确认原位、提取液或土壤质量基准。");
    if(!(data.eventId||data.samplingGroupId||data.samplingBodyId||data.sampleId||data.pointId))throw new Error("人工确认前请关联真实采样对象。");
  }
  return data;
}
export function validateInstrumentCollection(kind,value,rows=[],{id}={}) {
  const data=validateInstrumentData(kind,value);
  for(const [key,relatedKind] of Object.entries(INSTRUMENT_RELATIONS))if(data[key]&&!rows.some(row=>row.kind===relatedKind&&row.id===data[key]))throw new Error("关联记录不存在："+INSTRUMENT_FIELD_NAMES[key]);
  if(kind!=="instrumentReading")return data;
  const selected=Object.entries(INSTRUMENT_RELATIONS).filter(([key])=>key!=="batchId"&&data[key]).map(([key,relatedKind])=>rows.find(row=>row.kind===relatedKind&&row.id===data[key]));
  for(const row of selected)for(const key of ["eventId","samplingGroupId","samplingBodyId","pointId"])if(data[key]&&row.data?.[key]&&row.data[key]!==data[key])throw new Error("关联采样事件、位点或独立单元互不对应。");
  if(data.sharing==="独立读数"&&!data.sampleId&&!data.samplingBodyId&&data.confirmationStatus==="已人工确认")throw new Error("事件、采样组或位点共用读数须标为共享；独立读数需关联实际样品或独立单元。");
  const batch=rows.find(row=>row.kind==="measurementBatch"&&row.id===data.batchId);
  if(batch?.data.instrumentKind!==data.instrumentKind)throw new Error("仪器批次与读数类型不一致。");
  if(rows.some(row=>row.kind===kind&&row.id!==id&&row.data.batchId===data.batchId&&data.sourceRow&&(row.data.sourceSheet||"")===data.sourceSheet&&row.data.sourceRow===data.sourceRow&&row.data.sourceColumn===data.sourceColumn&&row.data.parameterId===data.parameterId))throw new Error("同一批次源单元格已存在，请核对重复导入。");
  return data;
}
