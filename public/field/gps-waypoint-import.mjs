import {loadInstrumentExcel} from "./instrument-import.mjs";
import { decodeInstrumentText, instrumentTableFromText, instrumentTablesFromWorkbook } from "./instrument-import.mjs";
import { parseCoordinate } from "./import-data.mjs";
const gpsNorm=value=>String(value??"").normalize("NFKC").trim().toLowerCase().replace(/[\s_()（）\[\]度米°]+/g,"");
const aliases={waypointName:["name","waypoint","waypoint name","wpt","航点","航点名","航点名称","点名","名称"],lat:["lat","latitude","纬度","北纬"],lng:["lon","lng","longitude","经度","东经"],elevation:["ele","elevation","altitude","海拔","高程","海拔(m)","高程(m)"],time:["time","datetime","timestamp","时间","采集时间","定位时间","日期时间","日期"],accuracy:["accuracy","accuracy m","水平精度m","定位精度m","精度(m)"],hdop:["hdop","水平精度因子"],crs:["crs","datum","coordinate system","坐标系","坐标系统"],pointCode:["point code","point id","样点编号","采样点编号","原位点编号","位点编号"],device:["device","device name","gps设备","设备名称"]};
export function gpsCoordinateSystem(value){const raw=String(value??"").trim(),key=raw.toUpperCase().replace(/[\s_]/g,"");return !raw?"未记录":["WGS84","WGS-84","EPSG:4326","EPSG4326"].includes(key)?"WGS84":["GCJ02","GCJ-02"].includes(key)?"GCJ-02":["BD09","BD-09"].includes(key)?"BD-09":"其他";}
export function gpsTime(raw){const text=String(raw??"").trim(),date=/^\d{4}-\d{2}-\d{2}$/.test(text)?text:"",iso=/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.test(text)&&Number.isFinite(Date.parse(text));if((date||iso)&&Number.isFinite(Date.parse(text.slice(0,10)+"T00:00:00Z"))&&new Date(text.slice(0,10)+"T00:00:00Z").toISOString().slice(0,10)===text.slice(0,10))return {fixTime:iso?new Date(text).toISOString():"",date:iso?text.slice(0,10):date,timePrecision:iso?"明确时区时刻":"仅日期"};return {fixTime:"",date:"",timePrecision:text?"原文待核查":"未记录"};}
const gpsNumber=raw=>/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(String(raw??"").trim())&&Number.isFinite(Number(raw))?Number(raw):null;
export function gpsCandidate(raw,{index=1,coordinateSystem="未记录",deviceName="",sourceRow=null,sourceSheet="",rawFields={},elevationUnit="",accuracyUnit=""}={}){
  const warnings=[],crs=raw.crs?gpsCoordinateSystem(raw.crs):gpsCoordinateSystem(coordinateSystem),rawLat=String(raw.lat??""),rawLng=String(raw.lng??""),rawElevation=String(raw.elevation??""),rawTime=String(raw.time??"");let lat=null,lng=null;
  if(rawLat||rawLng){if(crs!=="WGS84")warnings.push("坐标系尚非明确WGS84，原始坐标未进入标准地图");else try{lat=parseCoordinate(rawLat,"lat");lng=parseCoordinate(rawLng,"lng");}catch(error){lat=null;lng=null;warnings.push(error.message);}}
  const accuracy=accuracyUnit==="m"?gpsNumber(raw.accuracy):null,hdop=gpsNumber(raw.hdop),elevation=gpsNumber(rawElevation),clock=gpsTime(rawTime);
  if(rawTime&&clock.timePrecision==="原文待核查")warnings.push("时间原文保留，未猜测时区或日期格式");
  if(accuracy!==null&&accuracy<0||hdop!==null&&hdop<0)warnings.push("精度或HDOP为负，未作为有效精度保存");
  const name=String(raw.waypointName??"").trim();if(!name)warnings.push("原件未提供航点名，显示来源次序占位，需人工核对");
  return {id:String(index),pointCode:String(raw.pointCode??"").trim(),warnings,data:{waypointName:name||"未命名航点（源次序"+index+"）",rawLat,rawLng,rawElevation,rawTime,coordinateSystem:crs,lat,lng,elevation:elevationUnit==="m"&&elevation!==null&&elevation>=-15000&&elevation<=20000?elevation:null,...clock,accuracy:accuracy!==null&&accuracy>=0?accuracy:null,accuracyUnit:accuracy!==null&&accuracy>=0?"m":"",hdop:hdop!==null&&hdop>=0?hdop:null,deviceName:String(raw.device||deviceName||""),positionSource:"手持GPS",matchStatus:lat===null?"待补坐标":"未关联",matchedBy:"",matchedAt:"",pointId:"",sourceRow,sourceSheet,sourceIndex:index,rawFields:{...rawFields,sourceValues:Object.fromEntries(Object.entries(raw).map(([key,value])=>[key,String(value??"")]))},notes:warnings.join("；"),files:[]}};
}
export function gpsTablesToCandidates(tables,settings={}){
  const candidates=[],warnings=[];let index=0;
  for(const table of tables){if(!table.rows.length)continue;let header=settings.headerRow?table.rows.find(row=>row.line===Number(settings.headerRow)):table.rows.find(row=>row.cells.some(cell=>aliases.lat.some(alias=>gpsNorm(alias)===gpsNorm(cell)))&&row.cells.some(cell=>aliases.lng.some(alias=>gpsNorm(alias)===gpsNorm(cell))));
    if(!header)header=table.rows.find(row=>row.cells.some(cell=>aliases.waypointName.some(alias=>gpsNorm(alias)===gpsNorm(cell))));
    if(!header){warnings.push((table.sheet||"文本文件")+"未识别到航点表头，未导入该工作表");continue;}
    const columns={};header.cells.forEach((name,column)=>{const manual=settings.mapping?.[column+1],key=manual||Object.keys(aliases).find(key=>aliases[key].some(alias=>gpsNorm(alias)===gpsNorm(name)));if(key&&key!=="ignore"){if(Object.hasOwn(columns,key))throw new Error("多个列对应同一GPS字段，请用列映射明确选择："+key);columns[key]=column;}});
    if(!Object.keys(columns).length)throw new Error("未识别GPS列，请检查列名或提供人工列映射。");
    for(const row of table.rows.filter(row=>row.line>header.line)){const raw=Object.fromEntries(Object.entries(columns).map(([key,column])=>[key,row.cells[column]??""]));if(!Object.values(raw).some(value=>String(value).trim()))continue;if(++index>499)throw new Error("单批GPS航点超过499个，请拆分文件；未截断或部分保存。");candidates.push(gpsCandidate(raw,{index,coordinateSystem:settings.coordinateSystem,deviceName:settings.deviceName,sourceRow:row.line,sourceSheet:table.sheet,elevationUnit:settings.elevationUnit||(/[（(\[]\s*m\s*[）)\]]|米/i.test(header.cells[columns.elevation]||"")?"m":""),accuracyUnit:settings.accuracyUnit||(/[（(\[]\s*m\s*[）)\]]|米/i.test(header.cells[columns.accuracy]||"")?"m":""),rawFields:{header:header.cells,cells:row.rawCells||row.cells}}));}
  }
  return {candidates,warnings};
}
const xmlChildren=(node,name)=>Array.from(node.children||node.childNodes||[]).filter(child=>child.nodeType===1||child.nodeType==null).filter(child=>child.localName===name);
const xmlText=(node,name)=>xmlChildren(node,name)[0]?.textContent?.trim()||"";
export const PLAN_MARKER="WYS-PLAN-WGS84";
export function gpsXMLToCandidates(text,format,{deviceName="",DOMParserClass=globalThis.DOMParser}={}){
  if(/<!DOCTYPE|<!ENTITY/i.test(text))throw new Error("GPS XML含不支持的DTD或实体，未解析。");
  if(typeof DOMParserClass!=="function")throw new Error("当前环境没有XML解析器，请在网站浏览器内解析GPX/KML。");
  const document=new DOMParserClass().parseFromString(text,"application/xml");if(document.getElementsByTagName("parsererror").length)throw new Error("GPX/KML XML格式无效。");
  const candidates=[],nodes=Array.from(document.getElementsByTagNameNS("*",format==="GPX"?"wpt":"Placemark")),warnings=[];
  for(const node of nodes){let raw={},rawFields={};
    if(format==="GPX"){raw={waypointName:xmlText(node,"name"),lat:node.getAttribute("lat")||"",lng:node.getAttribute("lon")||"",elevation:xmlText(node,"ele"),time:xmlText(node,"time"),hdop:xmlText(node,"hdop")};rawFields={element:"wpt",attributes:{lat:raw.lat,lon:raw.lng},children:Array.from(node.children||node.childNodes||[]).filter(child=>child.nodeType===1||child.nodeType==null).filter(child=>child.localName!=="extensions").map(child=>({name:child.localName,text:child.textContent?.trim()||""}))};}
    else {const points=Array.from(node.getElementsByTagNameNS("*","Point"));if(!points.length)continue;if(points.length!==1){warnings.push("一个Placemark含多个Point，未把它们猜成一个实际航点");continue;}const coords=xmlText(points[0],"coordinates"),parts=coords.trim().split(/\s+/);if(parts.length!==1)throw new Error("KML Point包含多组坐标，需核对原文件。");const values=parts[0].split(",");raw={waypointName:xmlText(node,"name"),lng:values[0]||"",lat:values[1]||"",elevation:values[2]||"",time:xmlText(xmlChildren(node,"TimeStamp")[0]||{},"when")};rawFields={element:"Placemark/Point",coordinates:coords,altitudeMode:xmlText(points[0],"altitudeMode")||"clampToGround",description:xmlText(node,"description")};}
    if(candidates.length>=499)throw new Error("单批GPS航点超过499个，请拆分文件；未截断或部分保存。");const candidate=gpsCandidate(raw,{index:candidates.length+1,coordinateSystem:"WGS84",deviceName,rawFields,elevationUnit:format==="GPX"||rawFields.altitudeMode==="absolute"?"m":""});if(format==="KML"&&raw.elevation&&rawFields.altitudeMode!=="absolute")candidate.warnings.push("KML高程不是明确absolute模式，保留原文，不当作绝对海拔");candidates.push(candidate);
  }
  const actual=candidates.filter(c=>!JSON.stringify(c.data.rawFields).includes(PLAN_MARKER));
  const skippedPlans=candidates.length-actual.length;
  if(skippedPlans&&!actual.length)throw new Error("文件只有计划点，请另选两步路现场新建的实采标注。");
  if(skippedPlans)warnings.push("已排除 "+skippedPlans+" 个计划点。");
  if(!candidates.length)throw new Error(format==="GPX"?"GPX内没有独立wpt航点。轨迹点不会被当成采样点，请到地图页导入两步路轨迹。":"KML内没有独立Point航点；线和面不会被当成采样点。");return {candidates:actual,warnings,skippedPlans};
}
export async function parseGPSWaypointFile(file,settings={}){
  if(!file||typeof file.arrayBuffer!=="function"||!Number.isSafeInteger(file.size)||file.size<1||file.size>20*1024*1024)throw new Error("请选择不超过20MB的实际GPS文件。");
  const ext=String(file.name).split(".").at(-1).toLowerCase();if(!["gpx","kml","csv","tsv","txt","xlsx","xls"].includes(ext))throw new Error("支持GPX、KML、CSV、TSV、Excel实际航点文件。");
  const bytes=new Uint8Array(await file.arrayBuffer()),hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),n=>n.toString(16).padStart(2,"0")).join("");let result,encoding="",tables;
  if(["xlsx","xls"].includes(ext)){if(ext==="xlsx"&&(bytes[0]!==0x50||bytes[1]!==0x4b)||ext==="xls"&&!(bytes[0]===0xd0&&bytes[1]===0xcf))throw new Error("文件内容与Excel扩展名不匹配。");const XLSX=await loadInstrumentExcel();const book=XLSX.read(bytes,{type:"array",cellDates:false,cellFormula:true,cellNF:true});tables=instrumentTablesFromWorkbook(book);result=gpsTablesToCandidates(tables,settings);}
  else {const decoded=decodeInstrumentText(bytes,settings.encoding||"auto");encoding=decoded.encoding;if(["gpx","kml"].includes(ext))result=gpsXMLToCandidates(decoded.text,ext.toUpperCase(),settings);else {tables=[{sheet:"",rows:instrumentTableFromText(decoded.text,{delimiter:ext==="tsv"?"\t":settings.delimiter||"auto"})}];result=gpsTablesToCandidates(tables,settings);}}
  if(!result.candidates.length)throw new Error("没有可预览的GPS航点，请检查表头、列映射与原文件。");return {...result,hash,fileName:file.name,format:ext.toUpperCase(),encoding,tables};
}
