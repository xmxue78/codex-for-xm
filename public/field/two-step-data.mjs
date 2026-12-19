import { PLANNED_POINTS } from "./planned-points.mjs";
import { planPointName, isPreviousPlan } from "./plan.mjs";
import { importGPS, parseCoordinate } from "./import-data.mjs";
import { gpsTime, parseGPSWaypointFile, PLAN_MARKER } from "./gps-waypoint-import.mjs";
import { validateGPSRecord } from "./gps-waypoints-schema.mjs";
import { fileDraft } from "./storage.mjs";
import { distance } from "./map.mjs";
import { esc, today } from "./ui.mjs";

const appName="两步路";

const referenceKeys=new Set(PLANNED_POINTS.map(p=>p.data.lng+","+p.data.lat));
export const planById=id=>PLANNED_POINTS.find(p=>p.id===id);
export function planGroup(layer=""){
  if(!layer||layer==="added")return PLANNED_POINTS;
  if(layer==="grid")return PLANNED_POINTS.filter(p=>/^G\d{3}$/.test(p.data.code));
  const points=PLANNED_POINTS.filter(p=>p.data.transect===layer);
  if(!points.length)throw new Error("请先选择有效样线。");
  return points.sort((a,b)=>a.data.fungalCode.localeCompare(b.data.fungalCode));
}
export function planFile(format,layer=""){
  const points=planGroup(layer),group=!layer||layer==="added"?"全部":layer==="grid"?"网格":layer;
  const title="武夷山-"+group+"-"+points.length+"个计划点-WGS84";
  const xml='<?xml version="1.0" encoding="UTF-8"?>\n';
  const isKML=format==="kml";
  if(!isKML&&format!=="gpx")throw new Error("请选择 KML 或 GPX。");
  const content=points.map(point=>{
    const {lat,lng,region}=point.data,name=esc(planPointName(point));
    const note=esc(PLAN_MARKER+" · 计划点，非实采标注 · "+(region||"武夷山")+" · 请核实园界及通行许可");
    return isKML?'<Placemark><name>'+name+'</name><description>'+note+'</description><Point><coordinates>'+lng+','+lat+'</coordinates></Point></Placemark>':
      '<wpt lat="'+lat+'" lon="'+lng+'"><name>'+name+'</name><desc>'+note+'</desc></wpt>';
  }).join("\n");
  return {name:title+"."+format,count:points.length,type:isKML?"application/vnd.google-earth.kml+xml":"application/gpx+xml",
    text:xml+(isKML?'<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>'+title+'</name>\n'+content+'\n</Document></kml>':
      '<gpx creator="Wuyishan" version="1.1" xmlns="http://www.topografix.com/GPX/1/1"><metadata><name>'+title+'</name></metadata>\n'+content+'\n</gpx>')};
}

// Deliberately accept just two coordinate values. Never parse numbers out
// of a shared web link or silently interpret an ambiguous coordinate order.
export function splitPosition(text){
  const s=String(text).normalize("NFKC").trim();
  const parts=s.split(/\s*[,;、\n]\s*/);
  if(parts.length===1&&/^[+-]?\d+(?:\.\d+)?\s+[+-]?\d+(?:\.\d+)?$/.test(s))parts.splice(0,1,...s.split(/\s+/));
  if(parts.length!==2||parts.some(p=>!p.trim()))return null;
  const axis=p=>/经度|东经|西经|[EW]/i.test(p)?"lng":/纬度|北纬|南纬|[NS]/i.test(p)?"lat":"";
  const clean=p=>p.trim().replace(/^(经度|纬度)\s*:?\s*/,"").trim();
  const a=axis(parts[0]),b=axis(parts[1]);
  if(a&&b&&a===b)return null;
  const both=parts.map(clean);
  const choices=[];
  for(const i of [0,1]){
    if((i===0&&(a==="lat"||b==="lng"))||(i===1&&(a==="lng"||b==="lat")))continue;
    try{parseCoordinate(both[i],"lng");parseCoordinate(both[1-i],"lat");choices.push({lng:both[i],lat:both[1-i]});}catch{}
  }
  return choices.length===1?choices[0]:null;
}
export function positionCheck(point,fields){
  const lng=parseCoordinate(fields.lng,"lng"),lat=parseCoordinate(fields.lat,"lat");
  const d=planById(point.id)?.data||point.data;
  const metres=Number.isFinite(d.lat)&&Number.isFinite(d.lng)?Math.round(distance([d.lat,d.lng],[lat,lng])):null;
  const exact=referenceKeys.has(lng+","+lat);
  return {lat,lng,metres,exact,warning:exact?"坐标与计划点完全相同，请确认来自现场独立标注。":
    metres!==null&&metres>500?"距计划点超过 500 米，请复核点号、经纬顺序和坐标系。":""};
}
export async function readStepFile(file,settings={}){
  if(!/\.(gpx|kml)$/i.test(file?.name||""))throw new Error("请选择两步路导出的 KML 或 GPX 标注文件。");
  const parsed=await parseGPSWaypointFile(file,{...settings,deviceName:appName});
  const usable=parsed.candidates.filter(({data})=>Number.isFinite(data.lat)&&Number.isFinite(data.lng)
    &&!referenceKeys.has(data.lng+","+data.lat));
  if(!usable.length)throw new Error("没有独立的实采标注。计划点不能回导为实采位置，请导出两步路现场标注。");
  return {...parsed,candidates:usable,skipped:(parsed.skippedPlans||0)+parsed.candidates.length-usable.length,file};
}
export async function readStepTracks(file){
  if(!/\.(kml|gpx)$/i.test(file?.name||""))throw new Error("请选择 GPX 或 KML 轨迹文件。");
  const parsed=await importGPS(file),records=parsed.records.filter(r=>r.kind==="track");
  if(!records.length)throw new Error("文件中没有轨迹线。请在快速采样中录入两步路实采标注。");
  const skipped=parsed.records.length-records.length;
  if(skipped)parsed.warnings.push("已跳过 "+skipped+" 个点标注，仅保留轨迹线。");
  return {...parsed,records};
}
function fieldTime(raw){
  if(!raw)return gpsTime("");
  const clock=gpsTime(raw+"+08:00");
  if(!clock.fixTime)throw new Error("请核对标注时间，或留空待补。");
  return clock;
}
export function buildStepPosition({rows,scope,values,parsed,now=new Date().toISOString()}){
  const point=rows.find(p=>p.kind==="point"&&p.id===scope.pointId);
  if(!point||isPreviousPlan(point))throw new Error("请先选择有效采样点。");
  const person=String(values.person||"").trim();
  if(!person||values.confirmed!=="on")throw new Error("请填写核对人员，确认是现场取得的 WGS 84 坐标。");
  const from=parsed?.candidates.find(c=>c.id===values.mark)?.data;
  if(parsed&&!from)throw new Error("请在文件中选择当前位点的实采标注。");
  const {lat,lng,warning}=positionCheck(point,from||values);
  if(warning&&values.rechecked!=="on")throw new Error(warning);
  const height=String(values.elevation??"").trim();
  const elevation=from?from.elevation:height?Number(height):null;
  if(elevation!==null&&(!Number.isFinite(elevation)||elevation< -500||elevation>9000))throw new Error("海拔须为 −500 至 9000 米，未知请留空。");
  const rawTime=String(values.time||"").trim();
  const clock=from?{fixTime:from.fixTime,date:from.date,timePrecision:from.timePrecision}:fieldTime(rawTime);
  if(clock.fixTime)clock.date=today(clock.fixTime);
  const existing=parsed&&rows.find(r=>r.kind==="gpsImportBatch"&&r.data.sourceFileHash===parsed.hash);
  const files=[],records=[],batchId=parsed?(existing?.id||crypto.randomUUID()):"";
  if(existing){
    const previous=rows.find(r=>r.kind==="gpsWaypoint"&&r.data.importBatchId===batchId&&r.data.sourceIndex===from.sourceIndex);
    if(previous){
      if(previous.data.pointId!==point.id||previous.data.matchStatus!=="已人工确认"||previous.data.lat!==lat||previous.data.lng!==lng)throw new Error("该标注已登记，请核对关联的位点和坐标。");
      return {records,files,waypointId:previous.id};
    }
  }else if(parsed){
    const {blob,...file}=fileDraft(parsed.file);
    files.push({id:file.id,blob});
    const data=validateGPSRecord("gpsImportBatch",{code:"GPSFILE-"+batchId,title:parsed.fileName,format:parsed.format,
      sourceFileName:parsed.fileName,sourceFileHash:parsed.hash,importedAt:now,encoding:parsed.encoding,
      coordinateSystem:"WGS84",deviceName:appName,notes:"仅关联逐条核对过的两步路实采标注。",files:[file]});
    records.push({kind:"gpsImportBatch",id:batchId,base:0,action:"创建",data});
  }
  const id=crypto.randomUUID(),waypointName=String(from?.waypointName||values.name||"").trim()||point.data.code+" · 两步路现场标注";
  const raw=from||{rawLat:values.lat,rawLng:values.lng,rawTime,rawElevation:height,
    accuracyUnit:"",rawFields:{input:"两步路手动录入",timeZone:"Asia/Shanghai"}};
  const data=validateGPSRecord("gpsWaypoint",{...raw,...clock,code:"BULU-"+id,waypointName,pointId:point.id,importBatchId:batchId,
    lat,lng,elevation,coordinateSystem:"WGS84",deviceName:appName,positionSource:"两步路",matchedBy:person,
    matchedAt:now,matchStatus:"已人工确认",notes:[from?.notes,warning].filter(Boolean).join(" "),files:[]},[...rows,...records],{id});
  records.push({kind:"gpsWaypoint",id,base:0,action:"创建",data});
  return {records,files,waypointId:id};
}
