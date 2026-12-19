import { terrainDirection } from "./terrain-math.mjs";
export const TERRAIN_SLOPE_FIELDS=["slopeMeasureMethod","slopeMeasuredAt","slopeReadingSpread","slopeSensorCount"];
export const TERRAIN_ASPECT_FIELDS=["aspectAzimuth","aspectMeasureMethod","aspectMeasuredAt","aspectNorthReference","aspectCompassAccuracy","aspectReadingSpread","aspectSensorCount"];
export const TERRAIN_FIELDS=[...TERRAIN_SLOPE_FIELDS,...TERRAIN_ASPECT_FIELDS];
export const TERRAIN_NUMERIC={aspectAzimuth:[0,359.999999,"any"],slopeReadingSpread:[0,90,"any"],slopeSensorCount:[1,10000,1],aspectCompassAccuracy:[0,180,"any"],aspectReadingSpread:[0,180,"any"],aspectSensorCount:[1,10000,1]};
export const TERRAIN_OPTIONS={slopeMeasureMethod:["人工填写","手机重力倾角","手机姿态倾角"],aspectMeasureMethod:["人工填写","手机罗盘","浏览器绝对方向"],aspectNorthReference:["磁北（未校正）","设备北向（未核定）"]};
export const TERRAIN_FIELD_NAMES={aspectAzimuth:"坡向方位角（°）",slopeMeasureMethod:"坡度测量来源",slopeMeasuredAt:"坡度采读时间",slopeReadingSpread:"坡度读数波动（°，非测量精度）",slopeSensorCount:"坡度稳定窗口读数数目",aspectMeasureMethod:"坡向测量来源",aspectMeasuredAt:"坡向采读时间",aspectNorthReference:"坡向北向基准",aspectCompassAccuracy:"设备报告罗盘误差（°）",aspectReadingSpread:"坡向读数波动（°，非测量精度）",aspectSensorCount:"坡向稳定窗口读数数目"};
export function terrainManualPatch(key,value){
  const numeric=new Set(Object.keys(TERRAIN_NUMERIC)),fields=key==="slopeDegrees"?TERRAIN_SLOPE_FIELDS:TERRAIN_ASPECT_FIELDS,patch=Object.fromEntries(fields.map(field=>[field,numeric.has(field)?null:""]));
  patch[key]=value;patch[key==="slopeDegrees"?"slopeMeasureMethod":"aspectMeasureMethod"]="人工填写";
  if(key==="aspectAzimuth"&&typeof value==="number"&&Number.isFinite(value)&&value>=0&&value<=360){patch.aspectAzimuth=value===360?0:value;patch.slopeAspect=terrainDirection(patch.aspectAzimuth);}
  return patch;
}
export function preserveTerrainFields(value,previous){
  const prior=previous?.data||previous;if(!prior||TERRAIN_FIELDS.some(key=>Object.hasOwn(value,key)))return value;
  const next={...value};
  for(const [primary,fields]of [["slopeDegrees",TERRAIN_SLOPE_FIELDS],["slopeAspect",TERRAIN_ASPECT_FIELDS]]){
    if(!Object.hasOwn(next,primary)&&prior[primary]!==undefined)next[primary]=prior[primary];
    if(JSON.stringify(next[primary]??null)===JSON.stringify(prior[primary]??null))for(const key of fields){if(prior[key]!==undefined)next[key]=prior[key];}
    else Object.assign(next,terrainManualPatch(primary,next[primary]));
  }
  return next;
}
export function validateTerrainData(data){
  for(const field of ["slopeSensorCount","aspectSensorCount"])if(data[field]!=null&&!Number.isInteger(data[field]))throw new Error("传感器读数数目须为整数。");
  for(const field of ["slopeMeasuredAt","aspectMeasuredAt"])if(data[field]&&(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(data[field])||!Number.isFinite(Date.parse(data[field]))||new Date(data[field]).toISOString().slice(0,10)!==data[field].slice(0,10)))throw new Error("地形采读时间须保留明确的UTC时刻。");
  if(["手机重力倾角","手机姿态倾角"].includes(data.slopeMeasureMethod)&&(!Number.isFinite(data.slopeDegrees)||!data.slopeMeasuredAt||!Number.isInteger(data.slopeSensorCount)||data.slopeSensorCount<8||!Number.isFinite(data.slopeReadingSpread)))throw new Error("手机坡度须保留实际倾角、采读时间及稳定窗口信息。");
  if(["手机罗盘","浏览器绝对方向"].includes(data.aspectMeasureMethod)&&(!Number.isFinite(data.aspectAzimuth)||data.slopeAspect!==terrainDirection(data.aspectAzimuth)||!data.aspectMeasuredAt||!data.aspectNorthReference||!Number.isInteger(data.aspectSensorCount)||data.aspectSensorCount<8||!Number.isFinite(data.aspectReadingSpread)))throw new Error("手机坡向须保留绝对方位角、北向基准、采读时间及稳定窗口信息。");
  return data;
}
