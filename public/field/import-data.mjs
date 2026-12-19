import { TRACK_LIMIT, UNKNOWN, validateData } from "./model.mjs";

const FILE_LIMIT = 12 * 1024 * 1024;
const RECORD_LIMIT = 500;
const numberPattern = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;

export function parseCoordinate(value, axis) {
  if (!["lat","lng"].includes(axis)) throw new Error("坐标轴无效。");
  let text = String(value ?? "").normalize("NFKC").replace(/−/g,"-").replace(/([北南])纬|([东西])经/g, (_,lat,lng) => lat || lng).trim().toUpperCase();
  if (!text) throw new Error("坐标为空。");
  const directions = text.match(/[NSEW北南东西]/g) || [];
  if (directions.length > 1) throw new Error("坐标含多个方位。");
  const direction = directions[0];
  if (direction && !(axis === "lat" ? /[NS北南]/ : /[EW东西]/).test(direction)) throw new Error("坐标方位与经纬度列不符。");
  text = text.replace(/[NSEW北南东西]/g, "").replace(/[°º˚度′’'″”“分秒:"]/g, " ").trim();
  const parts = text.split(/\s+/);
  if (!parts.length || parts.length > 3 || parts.some(part => !numberPattern.test(part))) throw new Error("无法识别坐标格式。");
  const values = parts.map(Number);
  if (values.some(value => !Number.isFinite(value)) || parts.slice(1).some(part => /^[+-]/.test(part))) throw new Error("坐标数值无效。");
  if (values.slice(1).some(value => value < 0 || value >= 60)) throw new Error("坐标的分、秒须在 0 至 60 之间。");
  if ((parts.length > 1 && !Number.isInteger(values[0])) || (parts.length > 2 && !Number.isInteger(values[1]))) throw new Error("度分秒格式含重复的小数部分。");
  const negative = /^[−-]/.test(parts[0]);
  const positive = /^\+/.test(parts[0]);
  const southWest = direction && /[SW南西]/.test(direction);
  if (direction && ((negative && !southWest) || (positive && southWest))) throw new Error("坐标正负号与方位冲突。");
  let coordinate = Math.abs(values[0]) + (values[1] || 0) / 60 + (values[2] || 0) / 3600;
  if (negative || southWest) coordinate = -coordinate;
  if (Math.abs(coordinate) > (axis === "lat" ? 90 : 180)) throw new Error("坐标超出经纬度范围，不能自动交换或转换投影坐标。");
  return coordinate;
}

export function parseDelimited(text) {
  text = String(text).replace(/^\uFEFF/, "");
  let quoted = false, comma = 0, tab = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"') {
      if (quoted && text[i + 1] === '"') i++;
      else quoted = !quoted;
    } else if (!quoted && /[\r\n]/.test(text[i])) break;
    else if (!quoted && text[i] === ",") comma++;
    else if (!quoted && text[i] === "\t") tab++;
  }
  const delimiter = tab > comma ? "\t" : ",";
  const rows = [];
  let cells = [], cell = "", line = 1, start = 1, closed = false;
  quoted = false;
  const finishCell = () => { cells.push(cell); cell = ""; closed = false; };
  const finishRow = () => { finishCell(); if (cells.some(value => value.trim())) rows.push({line:start,cells}); cells = []; start = line + 1; };
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; }
        else { quoted = false; closed = true; }
      } else if (char === "\r" || char === "\n") {
        if (char === "\r" && text[i + 1] === "\n") i++;
        cell += "\n"; line++;
      } else cell += char;
    } else if (char === delimiter) finishCell();
    else if (char === "\r" || char === "\n") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      finishRow(); line++;
    } else if (char === '"') {
      if (cell || closed) throw new Error("第 " + line + " 行的引号格式无效。");
      quoted = true;
    } else {
      if (closed && char.trim()) throw new Error("第 " + line + " 行引号结束后有多余文字。");
      if (!closed) cell += char;
    }
  }
  if (quoted) throw new Error("第 " + start + " 行的引号未闭合。");
  if (cell || cells.length || closed) finishRow();
  return rows;
}

const aliases = {
  lat:["lat","latitude","纬度","北纬"], lng:["lng","lon","long","longitude","经度","东经"],
  code:["code","样点编号","航点编号","编号","点号","id","name","名称","航点名称"],
  elevation:["ele","alt","altitude","elevation","海拔","高程","高度"],
  time:["time","datetime","timestamp","时间","定位时间","采集时间","记录时间"],
  date:["date","日期","采样日期","采集日期"], people:["people","operator","人员","调查人员","采样人"],
  region:["region","location","地点","调查区域","采样地点"], notes:["notes","comment","description","备注","说明","描述"]
};
const headerKey = value => value.normalize("NFKC").toLowerCase().replace(/[（(][^()（）]*[）)]/g, "").replace(/[\s_\-]/g, "");
const nodes = (parent, name) => [...parent.getElementsByTagNameNS("*", name)];
const get = (element, name) => nodes(element, name)[0]?.textContent?.trim() || "";
const dateInChina = time => new Date(Date.parse(time) + 8 * 60 * 60 * 1000).toISOString().slice(0,10);

function parseTime(value, warnings) {
  const text = String(value || "").trim();
  if (!text) return "";
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/i.test(text) || isNaN(Date.parse(text)) || new Date(text.slice(0,10) + "T00:00:00Z").toISOString().slice(0,10) !== text.slice(0,10)) {
    warnings.push("时间“" + text + "”未明确包含时区或格式无效，未填写定位时间。");
    return "";
  }
  return new Date(text).toISOString();
}

function elevation(value, warnings, point = true) {
  if (value == null || !String(value).trim()) return null;
  const text = String(value).trim().replace(/\s*(m|米)$/i, "");
  const result = numberPattern.test(text) ? Number(text) : NaN;
  if (!Number.isFinite(result) || (point && (result < -500 || result > 9000))) {
    warnings.push("海拔“" + value + "”无法转换或超出平台录入范围，未填写海拔。");
    return null;
  }
  return result;
}

function addRecord(output, kind, data, source, warnings, context = "") {
  if (output.records.length >= RECORD_LIMIT) throw new Error("一次最多导入 500 条记录，请拆分文件。");
  const note = "GPS 文件来源：" + source + (context ? "\n原始记录：" + context : "") + (warnings.length ? "\n待核实：" + warnings.join("；") : "");
  const key = kind === "track" ? "returnNotes" : "notes";
  if (note.length > 5000) warnings.push("来源说明过长，已截取前 5000 字，请保留原文件。");
  data[key] = note.slice(0,5000);
  output.records.push({kind, data:validateData(kind,data), warnings, source});
}

function csvRecords(text, name, output) {
  const rows = parseDelimited(text);
  if (!rows.length) throw new Error("表格为空。");
  if (rows.length - 1 > RECORD_LIMIT) throw new Error("一次最多导入 500 条记录，请拆分表格。");
  const headers = rows[0].cells.map(headerKey);
  const columns = {};
  for (const [key, names] of Object.entries(aliases)) {
    const matches = headers.map((header,index) => names.includes(header) ? index : -1).filter(index => index >= 0);
    if (matches.length > 1 && key !== "code") throw new Error("表格中存在多个“" + key + "”对应列，请保留唯一列后导入。");
    columns[key] = key === "code" ? names.map(name => headers.indexOf(name)).find(index => index >= 0) : matches[0];
  }
  if (columns.lat == null || columns.lng == null) throw new Error("未找到经纬度列。请使用“纬度 / 经度”或“latitude / longitude”列名；投影坐标不能直接导入。");
  output.warnings.push("CSV/TSV 未声明坐标系：保存前请确认原始数据为 WGS84；未对 GCJ-02、BD-09 或投影坐标自动转换。");
  for (const row of rows.slice(1)) {
    const source = name + " · 第 " + row.line + " 行";
    try {
      if (row.cells.length !== headers.length) throw new Error("列数与表头不一致。");
      const value = key => row.cells[columns[key]]?.trim() || "";
      const warnings = [];
      const fixTime = parseTime(value("time"),warnings);
      const data = {lat:parseCoordinate(value("lat"),"lat"),lng:parseCoordinate(value("lng"),"lng"),coordSource:UNKNOWN};
      for (const key of ["code","people","region"]) if (value(key)) data[key] = value(key);
      const height = elevation(value("elevation"),warnings);
      if (height != null) data.elevation = height;
      if (fixTime) { data.fixTime = fixTime; data.date = dateInChina(fixTime); }
      if (value("date")) {
        const date = value("date").replace(/[/.]/g,"-");
        if (/^\d{4}-\d{2}-\d{2}$/.test(date) && !isNaN(Date.parse(date)) && new Date(date).toISOString().slice(0,10) === date) data.date = date;
        else warnings.push("采样日期格式无效，原值保留在来源说明中。");
      }
      addRecord(output,"point",data,source,warnings,rows[0].cells.map((header,i) => header + "=" + row.cells[i]).join("；"));
    } catch (error) { output.warnings.push(source + "：" + error.message + " 该行未导入。"); }
  }
}

function xmlPoint(element, warnings) {
  const height = elevation(get(element,"ele"),warnings,false);
  const time = parseTime(get(element,"time"),warnings);
  return [parseCoordinate(element.getAttribute("lat"),"lat"),parseCoordinate(element.getAttribute("lon"),"lng"),height,time,null];
}

function pointData(point, code, warnings) {
  const [lat,lng,height,time] = point;
  const data = {lat,lng,coordSource:"轨迹航点"};
  if (code) data.code = code;
  if (height != null) {
    if (height >= -500 && height <= 9000) data.elevation = height;
    else warnings.push("海拔“" + height + "”超出平台样点录入范围，未填写海拔。");
  }
  if (time) { data.fixTime = time; data.date = dateInChina(time); }
  return data;
}

function trackData(segments, title, format, purpose = UNKNOWN) {
  const count = segments.reduce((sum,segment) => sum + segment.length,0);
  if (!count || count > TRACK_LIMIT) throw new Error("每条轨迹须含 1 至 8000 个坐标点，请拆分原文件。");
  const data = {title,segments,trackSource:format === "GPX" ? "GPX 导入" : UNKNOWN,trackPurpose:purpose};
  const time = segments.flat().find(point => point[3])?.[3];
  if (time) data.date = dateInChina(time);
  return data;
}

function gpxRecords(xml, name, output) {
  const waypoints = nodes(xml,"wpt");
  if (waypoints.length + nodes(xml,"trk").length + nodes(xml,"rte").length > RECORD_LIMIT) throw new Error("一次最多导入 500 条记录，请拆分 GPX 文件。");
  for (const [index,element] of waypoints.entries()) {
    const source = name + " · 航点 " + (index+1);
    try {
      const warnings = [];
      const point = xmlPoint(element,warnings);
      addRecord(output,"point",pointData(point,get(element,"name"),warnings),source,warnings,"lat=" + element.getAttribute("lat") + "; lon=" + element.getAttribute("lon") + "; " + element.textContent.trim());
    } catch (error) { output.warnings.push(source + "：" + error.message + " 该航点未导入。"); }
  }
  for (const kind of ["trk","rte"]) {
    for (const [index,element] of nodes(xml,kind).entries()) {
      const source = name + " · " + (kind === "trk" ? "轨迹 " : "计划路线 ") + (index+1);
      try {
        const warnings = [];
        const segments = kind === "trk" ? nodes(element,"trkseg").map(segment => nodes(segment,"trkpt").map(point => xmlPoint(point,warnings))) : [nodes(element,"rtept").map(point => xmlPoint(point,warnings))];
        if (segments.some(segment => !segment.length)) warnings.push("文件中的空轨迹段未包含坐标点。");
        const title = get(element,"name") || name.replace(/\.[^.]+$/, "");
        const data = trackData(segments.filter(segment => segment.length),title,"GPX",kind === "rte" ? "计划采样路线" : UNKNOWN);
        addRecord(output,"track",data,source,warnings,get(element,"desc") + " " + get(element,"cmt"));
      } catch (error) { output.warnings.push(source + "：" + error.message + " 整条路线未导入，未连接或跳过无效坐标点。"); }
    }
  }
}

function kmlCoordinates(text, warnings) {
  if (!text.trim()) throw new Error("缺少坐标。");
  return text.trim().split(/\s+/).map(tuple => {
    const values = tuple.split(",");
    if (values.length < 2 || values.length > 3) throw new Error("KML 坐标须为 经度,纬度[,海拔]。");
    return [parseCoordinate(values[1],"lat"),parseCoordinate(values[0],"lng"),elevation(values[2],warnings,false),"",null];
  });
}

function kmlRecords(xml, name, output) {
  if (nodes(xml,"Point").length + nodes(xml,"Placemark").filter(element => nodes(element,"LineString").length).length > RECORD_LIMIT) throw new Error("一次最多导入 500 条记录，请拆分 KML 文件。");
  for (const [index,element] of nodes(xml,"Placemark").entries()) {
    const title = get(element,"name");
    const prefix = name + " · 地标 " + (index+1);
    const points = nodes(element,"Point");
    const lines = nodes(element,"LineString");
    if (nodes(element,"Polygon").length || nodes(element,"Track").length || nodes(element,"Model").length) output.warnings.push(prefix + "：含不支持的多边形、gx:Track 或模型；这些几何未导入。");
    for (const [i,point] of points.entries()) {
      const source = prefix + " · 点 " + (i+1);
      try {
        const warnings = [];
        const coordinates = kmlCoordinates(get(point,"coordinates"),warnings);
        if (coordinates.length !== 1) throw new Error("Point 几何包含多个坐标。");
        addRecord(output,"point",pointData(coordinates[0],title,warnings),source,warnings,get(element,"description") + " 坐标=" + get(point,"coordinates"));
      } catch (error) { output.warnings.push(source + "：" + error.message + " 该点未导入。"); }
    }
    if (lines.length) {
      const source = prefix + " · 路线";
      try {
        const warnings = [];
        const segments = lines.map(line => kmlCoordinates(get(line,"coordinates"),warnings));
        addRecord(output,"track",trackData(segments,title || name.replace(/\.[^.]+$/, ""),"KML"),source,warnings,get(element,"description"));
      } catch (error) { output.warnings.push(source + "：" + error.message + " 整条路线未导入，未连接或跳过无效坐标点。"); }
    }
    if (!points.length && !lines.length && !nodes(element,"Polygon").length && !nodes(element,"Track").length && !nodes(element,"Model").length) output.warnings.push(prefix + "：没有可识别的 Point 或 LineString 坐标，未导入。");
  }
}

export async function importGPS(file) {
  if (file.size > FILE_LIMIT) throw new Error("GPS 文件超过 12 MB，请拆分后导入。");
  const extension = file.name.split(".").at(-1).toLowerCase();
  if (!["gpx","kml","csv","tsv"].includes(extension)) throw new Error("请选择 GPX、KML、CSV 或 TSV 文件。");
  const text = await file.text();
  const output = {records:[],warnings:[]};
  if (["csv","tsv"].includes(extension)) csvRecords(text,file.name,output);
  else {
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error("不支持包含文档类型或实体声明的 XML 文件。");
    const xml = new DOMParser().parseFromString(text,"application/xml");
    if (nodes(xml,"parsererror").length || xml.documentElement.localName !== extension) throw new Error("无法读取 " + extension.toUpperCase() + " 文件，请检查文件格式。");
    if (extension === "gpx") gpxRecords(xml,file.name,output);
    else kmlRecords(xml,file.name,output);
  }
  if (!output.records.length) throw new Error("没有可导入的有效记录。" + (output.warnings.length ? "\n" + output.warnings.join("\n") : ""));
  return output;
}
