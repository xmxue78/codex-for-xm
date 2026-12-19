export const GPS_FIELDS={
  gpsImportBatch:["code","title","format","sourceFileName","sourceFileHash","importedAt","encoding","coordinateSystem","deviceName","notes","files"],
  gpsWaypoint:["code","pointId","importBatchId","waypointName","rawLat","rawLng","rawElevation","rawTime","coordinateSystem","lat","lng","elevation","fixTime","date","timePrecision","accuracy","accuracyUnit","hdop","deviceName","positionSource","matchStatus","matchedBy","matchedAt","sourceRow","sourceSheet","sourceIndex","rawFields","notes","files"]
};
export const GPS_OPTIONS={coordinateSystem:["WGS84","GCJ-02","BD-09","其他","未记录"],positionSource:["手持GPS","手机GPS备用","手工登记"],matchStatus:["未关联","待补坐标","已人工确认","需核查"],timePrecision:["未记录","仅日期","明确时区时刻","原文待核查"],accuracyUnit:["","m"]};
export const GPS_NUMERIC={lat:[-90,90,"any"],lng:[-180,180,"any"],elevation:[-15000,20000,"any"],accuracy:[0,10000000,"any"],hdop:[0,10000000,"any"],sourceRow:[1,1000000,1],sourceIndex:[1,1000000,1]};
export const GPS_RELATIONS={pointId:"point",importBatchId:"gpsImportBatch"};
export const GPS_FIELD_NAMES={importBatchId:"GPS原件批次",waypointName:"实际航点名称",rawLat:"原始纬度文字",rawLng:"原始经度文字",rawElevation:"原始海拔文字",rawTime:"原始时间文字",coordinateSystem:"原始／人工核实坐标系",fixTime:"已确认带时区时刻",timePrecision:"时间精度",accuracy:"实际定位精度",accuracyUnit:"实际精度单位",hdop:"HDOP（不等于米）",deviceName:"实际GPS设备",positionSource:"航点来源",matchStatus:"关联核对状态",matchedBy:"关联核对人员",matchedAt:"关联核对时间",sourceRow:"原始物理行",sourceSheet:"原始工作表",sourceIndex:"文件中航点次序",rawFields:"原始字段与单元格",sourceFileName:"GPS原始文件名",sourceFileHash:"GPS原文件SHA-256",importedAt:"GPS导入时间",format:"原始文件格式",encoding:"原始文本编码"};
export const GPS_TEXT_AREAS=["notes"];
GPS_OPTIONS.positionSource.push("照片EXIF","照片人工补录","两步路");
const gpsUUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const gpsHas=value=>value!==undefined&&value!==null&&value!=="";
function gpsISO(value){return typeof value==="string"&&/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value.slice(0,10)+"T00:00:00Z").toISOString().slice(0,10)===value.slice(0,10);}
function gpsJSON(value,depth=0){if(depth>6)throw new Error("GPS原始信息嵌套过深。");if(value===null||typeof value==="boolean"||typeof value==="number"&&Number.isFinite(value)||typeof value==="string"&&value.length<=4000)return value;if(Array.isArray(value)&&value.length<=200)return value.map(item=>gpsJSON(item,depth+1));if(value&&Object.getPrototypeOf(value)===Object.prototype&&Object.keys(value).length<=120){const out={};for(const [key,item]of Object.entries(value)){if(key.length>200||["__proto__","constructor","prototype"].includes(key))throw new Error("GPS原始字段无效。");out[key]=gpsJSON(item,depth+1);}return out;}throw new Error("GPS原始信息须为有限值及普通JSON。");}
function gpsFiles(files=[]){if(!Array.isArray(files)||files.length>4)throw new Error("每条GPS记录最多4个附件。");const types={csv:"text/csv",tsv:"text/tab-separated-values",txt:"text/plain",gpx:"application/gpx+xml",kml:"application/vnd.google-earth.kml+xml",xlsx:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",xls:"application/vnd.ms-excel",jpg:"image/jpeg",jpeg:"image/jpeg",heic:"image/heic",heif:"image/heif",png:"image/png",webp:"image/webp",tif:"image/tiff",tiff:"image/tiff"};const seen=new Set();return files.map(file=>{if(!gpsUUID.test(file?.id||"")||seen.has(file.id)||typeof file.name!=="string"||file.name.length>230||!file.name.trim()||types[file.name.split(".").at(-1).toLowerCase()]!==file.type||!Number.isSafeInteger(file.size)||file.size<1||file.size>20*1024*1024)throw new Error("GPS原件附件无效或超过20MB。");seen.add(file.id);return {id:file.id,name:file.name,type:file.type,size:file.size};});}
export function validateGPSRecord(kind,value,rows,{id,previous}={}){
  if(!GPS_FIELDS[kind]||!value||typeof value!=="object"||Array.isArray(value))throw new Error("GPS记录内容无效。");
  const data={};for(const key of GPS_FIELDS[kind]){
    const raw=value[key];if(key==="files"){data.files=gpsFiles(raw);continue;}
    if(key==="rawFields"){data[key]=gpsJSON(raw??{});if(JSON.stringify(data[key]).length>24000)throw new Error("GPS单条原始信息超过24KB，请拆分原文件。");continue;}
    if(GPS_NUMERIC[key]){if(!gpsHas(raw)){data[key]=null;continue;}const [min,max,step]=GPS_NUMERIC[key];if(typeof raw!=="number"||!Number.isFinite(raw)||raw<min||raw>max||step===1&&!Number.isSafeInteger(raw))throw new Error("GPS数值或源行号无效。");data[key]=raw;continue;}
    if(raw!=null&&(typeof raw!=="string"||raw.length>(key==="notes"?4000:1000)))throw new Error("GPS文字字段无效或过长。");data[key]=String(raw??"").trim();
    if(GPS_OPTIONS[key]&&!GPS_OPTIONS[key].includes(data[key]))throw new Error("GPS选项无效："+key);
    if(GPS_RELATIONS[key]&&data[key]&&!gpsUUID.test(data[key]))throw new Error("GPS关联标识无效。");
  }
  if(!data.code)throw new Error("请保留GPS记录唯一业务编号。");
  if(kind==="gpsImportBatch"){
    if(!data.title||!data.sourceFileName||!/^[a-f0-9]{64}$/.test(data.sourceFileHash)||!gpsISO(data.importedAt)||!data.files.length||!["GPX","KML","CSV","TSV","TXT","XLSX","XLS","PHOTO"].includes(data.format))throw new Error("GPS批次须保存真实原文件、SHA-256、格式及导入时刻。");
  }else{
    if(!data.waypointName)throw new Error("请填写实际航点名称；无坐标时可先保存名称。");
    if(Number.isFinite(data.lat)!==Number.isFinite(data.lng))throw new Error("GPS标准经纬度须同时填写或同时留空。");
    if(data.coordinateSystem!=="WGS84"&&(data.lat!==null||data.lng!==null))throw new Error("仅明确WGS84的坐标可进入标准地图；其他坐标保留原文待核查。");
    if(data.fixTime&&!gpsISO(data.fixTime)||data.matchedAt&&!gpsISO(data.matchedAt))throw new Error("GPS已确认时刻必须包含实际时区。");
    if(data.date&&!/^\d{4}-\d{2}-\d{2}$/.test(data.date))throw new Error("GPS日期格式无效。");
    if(data.date&&(!Number.isFinite(Date.parse(data.date+"T00:00:00Z"))||new Date(data.date+"T00:00:00Z").toISOString().slice(0,10)!==data.date))throw new Error("GPS日期不存在。");
    if(data.accuracy!==null&&data.accuracyUnit!=="m")throw new Error("GPS精度必须带明确米单位；HDOP需另列，不能当作米。");
    if(data.matchStatus==="已人工确认"&&(!data.pointId||!data.matchedBy||!data.matchedAt||data.lat===null))throw new Error("人工确认须关联真实位点、实际WGS84坐标、具名人员和时间。");
    if(data.importBatchId&&!Number.isSafeInteger(data.sourceIndex))throw new Error("导入航点须保留其在原文件中的真实次序。");
  }
  const prior=previous?.data||previous;if(prior){
    const fixed=kind==="gpsImportBatch"?["code","sourceFileName","sourceFileHash","importedAt","format","files"]:["code","importBatchId",...(prior.importBatchId?["rawLat","rawLng","rawElevation","rawTime","sourceRow","sourceSheet","sourceIndex","rawFields"]:[])];
    if(fixed.some(key=>JSON.stringify(prior[key]??null)!==JSON.stringify(data[key]??null)))throw new Error("GPS原件及导入原始字段不可覆盖；请保留原件并在备注解释人工核对。");
  }
  if(rows){for(const [key,target]of Object.entries(GPS_RELATIONS))if(data[key]&&!rows.some(row=>row.kind===target&&row.id===data[key]))throw new Error("GPS关联记录不存在或不属于当前账号。");
    if(kind==="gpsImportBatch"&&rows.some(row=>row.kind===kind&&row.id!==id&&row.data.sourceFileHash===data.sourceFileHash))throw new Error("该GPS原文件已导入，请核对已有批次而不要重复登记。");
    if(kind==="gpsWaypoint"&&data.importBatchId&&rows.some(row=>row.kind===kind&&row.id!==id&&row.data.importBatchId===data.importBatchId&&row.data.sourceIndex===data.sourceIndex))throw new Error("该原文件航点次序已登记，不能重复导入。");
  }
  return data;
}
