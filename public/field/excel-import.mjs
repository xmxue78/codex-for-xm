import { DATES, FIELD_NAMES, FIELDS, NUMERIC, OPTIONS, TEXT_AREAS, UNKNOWN, known } from "./model.mjs";
import { normalizedCode } from "./batch-model.mjs";
import { parseCoordinate } from "./import-data.mjs";
import * as XLSX from "./vendor/xlsx.mjs";
import * as cptable from "./vendor/cpexcel.full.mjs";

const FILE_LIMIT = 12 * 1024 * 1024, RECORD_LIMIT = 500;
XLSX.set_cptable(cptable);
const key = value => String(value ?? "").normalize("NFKC").toLowerCase().replace(/[（(][^()（）]*[）)]/g,"").replace(/[\s_\-./:：%℃°]/g,"");
const aliases = {
  code:["样品编号","样本编号","标本编号","样品号","样本号","标本号","samplecode","sampleid","specimenid","specimencode"],
  pointId:["样点编号","样点号","采样点编号","采样点号","采集点编号","点位编号","点号","pointcode","pointid","siteid","sitecode","samplingpoint"],
  sampleType:["采样类型","样品类型","样本类型","采样类别","七类样品","sampletype","samplingtype","samplecategory"],
  replicate:["重复序号","重复编号","重复号","重复","平行号","replicate","replicatenumber"],
  sampleStatus:["采集状态","采样状态","collectionstatus"],
  organismGroup:["生物类别","生物类群","调查类群","organismgroup"],
  taxonCode:["物种档案号","物种编号","物种号","taxonid","taxoncode"],
  season:["采样季节","采样季","季节","season","samplingseason"],
  seasonPlan:["位点采样季节安排","季节安排","seasonplan"],
  pointClass:["监测点类别","点位类别","样点类别","pointclass"],
  pesticideScope:["茶园农药监测范围","pesticidescope"],
  ampliconStatus:["扩增子测序状态","扩增子状态"],ampliconId:["扩增子数据编号","扩增子编号"],ampliconLink:["扩增子数据链接"],ampliconDate:["扩增子回传日期"],ampliconTargets:["扩增子覆盖类群"],
  metagenomeStatus:["宏基因组测序状态","宏基因组状态"],metagenomeId:["宏基因组数据编号","宏基因组编号"],metagenomeLink:["宏基因组数据链接"],metagenomeDate:["宏基因组回传日期"],metagenomeGb:["宏基因组数据量","宏基因组Gb"],
  metatranscriptomeStatus:["宏转录组测序状态","宏转录组状态"],metatranscriptomeId:["宏转录组数据编号","宏转录组编号"],metatranscriptomeLink:["宏转录组数据链接"],metatranscriptomeDate:["宏转录组回传日期"],metatranscriptomeGb:["宏转录组数据量","宏转录组Gb"],
  date:["日期","采样日期","采集日期","采集时间","collectiondate","samplingdate"],
  people:["调查人员","采样人员","采样人","采集人","采集者","人员","collector","collectors","operator"],
  batch:["采样批次","采样批号","批次","批号","samplingbatch"],
  groupCode:["同源组号","同源组编号","同源组","组号","groupid","sourcegroup"],
  relatedId:["对应样品","对应样品编号","关联样品编号","关联样品","relatedsample","relatedsampleid","parentsample","parentsampleid"],
  material:["样品材料","材料","采样材料","samplematerial"],
  role:["质控类型","质控","样品角色","质控样类型","qctype","qualitycontrol","samplerole"],
  species:["物种名称","物种","菌种","中文名","中文名称","种名","菌名","菌种名称","speciesname","commonname"],
  latin:["学名","拉丁名","拉丁名称","拉丁学名","scientificname","latinname"],
  storage:["保存位置","存放位置","库位","样品位置","storageposition","storagelocation"],
  preservation:["保存方式与条件","保存方式","保存条件","保存方法","储存条件","preservationmethod","storageconditions"],
  idStatus:["鉴定状态","鉴定进度","identificationstatus"],
  identifier:["鉴定人","鉴定者","鉴定人员","identifiedby"],
  idDate:["鉴定日期","identificationdate"], idBasis:["鉴定依据","鉴定方法","identificationbasis","identificationmethod"],
  dnaStatus:["DNA提取进度","DNA提取状态","提取进度","提取状态","dnaextractionstatus","extractionstatus"],
  extractId:["DNA提取编号","DNA编号","提取编号","提取样品编号","extractionid","dnaid"],
  extractDate:["提取日期","DNA提取日期","extractiondate"],
  seqStatus:["测序进度","测序状态","sequencingstatus"], seqId:["送测或结果编号","送测编号","测序编号","结果编号","sequencingid","sequenceid"],
  seqDate:["测序记录日期","测序日期","送测日期","sequencingdate"],
  reviewStatus:["数据审核状态","审核状态","reviewstatus"], reviewer:["核查人","审核人","复核人","reviewedby"],
  notes:["备注","说明","注释","note","comments","comment","remark","remarks"], files:["证据附件","附件","附件名称","图片","照片","attachment","attachments","photos"],
  taskId:["关联任务","任务名称","任务编号","taskcode","taskname"],
  lat:["纬度","北纬","latitude"], lng:["经度","东经","lon","long","longitude"],
  region:["调查区域","采样地点","采集地点","采样地","采集地","地点","区域","location","locality"],
  elevationBand:["海拔梯度","海拔带","altitudeband"], vegetation:["植被类型","植被","vegetationtype"],
  habitat:["典型生境","生境","栖息地"], transect:["样线","样线编号","transectid"], plot:["样地","样地编号","plotid"], grid:["网格","网格编号","gridid"],
  surveyMethod:["调查方式","调查方法","surveymethod"], accuracy:["定位精度","精度","gpsaccuracy"], coordSource:["坐标来源","coordinatesource"],
  fixTime:["定位时间","gps时间","fixtime"], elevation:["海拔","高程","高度","altitude","ele"],
  closure:["林分郁闭度","郁闭度","canopyclosure"], coverage:["植被盖度","盖度","vegetationcoverage"],
  airTemp:["气温","空气温度","airtemperature"], humidity:["相对湿度","空气湿度","relativehumidity"],
  soilTemp:["土温","土壤温度","soiltemperature"], soilMoisture:["土壤含水量","土壤湿度","soilwatercontent"],
  ph:["土壤pH","pH值","土壤pH值"], substrate:["基质","生长基质"], measures:["测定方法与其他环境因子","环境测定方法","其他环境因子","测定方法","environmentalnotes"]
};
const aliasMap = new Map();
for (const [field,names] of Object.entries(aliases)) for (const name of [field,...names]) aliasMap.set(key(name),field);
const genericCodes = new Set(["编号","code","id"]);
const pointOnly = new Set(FIELDS.point.filter(field => !FIELDS.sample.includes(field) && field !== "code"));
const sampleSpecific = new Set(FIELDS.sample.filter(field => !FIELDS.point.includes(field) && field !== "pointId"));
const cellPresent = cell => !!cell && (cell.f || cell.v !== undefined && cell.v !== null && String(cell.v).trim() !== "");
const label = field => FIELD_NAMES[field] || field;

function displayed(cell, XLSX) {
  if (!cell || cell.v === undefined || cell.v === null || cell.t === "e") return "";
  return String(cell.w ?? XLSX.utils.format_cell(cell) ?? cell.v).trim();
}
function headerField(parent, child) {
  const parentKey=key(parent), childKey=key(child), value=childKey || parentKey;
  const pointContext = /样点|点位|采样点|site|point/.test(parentKey);
  if (genericCodes.has(value)) return pointContext ? "pointId" : "code";
  const field = aliasMap.get(value) || aliasMap.get(parentKey+childKey);
  if (pointContext && ["date","people","notes","reviewStatus","reviewer","files"].includes(field)) return "point."+field;
  return field;
}
function findHeader(sheet, rowMap, XLSX) {
  const merges=sheet["!merges"] || [];
  const at=(r,c) => {
    const own=rowMap.get(r)?.get(c);
    if (cellPresent(own)) return displayed(own,XLSX);
    const merge=merges.find(item => item.s.r<=r && item.e.r>=r && item.s.c<=c && item.e.c>=c);
    return merge ? displayed(rowMap.get(merge.s.r)?.get(merge.s.c),XLSX) : "";
  };
  let best;
  const columns=[...new Set([...rowMap.values()].flatMap(row => [...row.keys()]))].sort((a,b)=>a-b);
  for (let row=0;row<30;row++) for (const depth of [1,2]) {
    const mappings=columns.map(c => {
      const parent=at(row,c), child=depth===2?at(row+1,c):"";
      return {c,title:[parent,child].filter((v,i,a)=>v && a.indexOf(v)===i).join(" / "),field:headerField(parent,child)};
    });
    const fields=mappings.map(item=>item.field).filter(Boolean);
    const explicit=mappings.some(item=>item.field==="code" && !genericCodes.has(key(item.title)));
    const hasSample=fields.includes("code") && (explicit || fields.some(field=>sampleSpecific.has(field)));
    const hasPoint=!hasSample && fields.includes("pointId") && fields.some(field=>pointOnly.has(field));
    if (!hasSample && !hasPoint) continue;
    const score=new Set(fields).size*4+(explicit?3:0)+(depth===1?1:0);
    if (!best || score>best.score) best={row,depth,mappings,kind:hasSample?"sample":"point",score};
  }
  return best;
}
function parseDate(cell, text, date1904, XLSX) {
  let year,month,day;
  const compact=String(cell?.t==="n"?cell.v:text).match(/^(\d{4})(\d{2})(\d{2})$/);
  if (compact) [year,month,day]=compact.slice(1).map(Number);
  else if (cell?.t === "n") {
    const date=XLSX.SSF.parse_date_code(cell.v,{date1904});
    if (!date || !date1904 && Math.floor(cell.v)===60) return "";
    ({y:year,m:month,d:day}=date);
  } else {
    const match=text.match(/^(\d{4})(?:[-/.年])(\d{1,2})(?:[-/.月])(\d{1,2})(?:日)?(?:[ T]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/);
    if (!match) return "";
    [year,month,day]=match.slice(1,4).map(Number);
  }
  if (year<1000 || year>9999) return "";
  const result=String(year).padStart(4,"0")+"-"+String(month).padStart(2,"0")+"-"+String(day).padStart(2,"0");
  return !isNaN(Date.parse(result)) && new Date(result).toISOString().slice(0,10)===result ? result : "";
}
function converted(field, cell, text, warnings, date1904, XLSX) {
  if (!text) return undefined;
  if (DATES.has(field)) {
    const date=parseDate(cell,text,date1904,XLSX);
    if (!date) warnings.push(label(field)+"“"+text+"”日期不明确或无效，未填写；不推断缺失年份或月日顺序。");
    return date || undefined;
  }
  if (field === "fixTime") {
    if (/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/i.test(text) && !isNaN(Date.parse(text)) && parseDate(null,text,false,XLSX)) return new Date(text).toISOString();
    warnings.push("定位时间“"+text+"”未明确包含时区或无效，原值保留在备注。"); return undefined;
  }
  if (NUMERIC[field]) {
    try {
      const numberText=text.normalize("NFKC").replace(/\s*(?:%|℃|°C|米|m)$/i,"");
      const percent=["humidity","closure","coverage","soilMoisture"].includes(field) && /%/.test(text.normalize("NFKC"));
      const numeric=cell?.t==="n" ? cell.v*(percent?100:1) : /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(numberText) ? Number(numberText) : NaN;
      const value=["lat","lng"].includes(field) ? parseCoordinate(cell?.t==="n"?String(cell.v):text,field) : numeric;
      const [min,max]=NUMERIC[field];
      if (!Number.isFinite(value) || value<min || value>max || field==="replicate" && !Number.isInteger(value)) throw new Error("数值超出平台范围或重复序号不是整数");
      return value;
    } catch(error) { warnings.push(label(field)+"“"+text+"”未填写："+error.message+"。"); return undefined; }
  }
  if (OPTIONS[field]) {
    const value=text.normalize("NFKC");
    if (OPTIONS[field].includes(value)) return value;
    warnings.push(label(field)+"“"+text+"”不是平台选项，设为待核实，原值保留在备注。"); return UNKNOWN;
  }
  const limit=TEXT_AREAS.has(field)?5000:300;
  if (text.length>limit) warnings.push(label(field)+"超过 "+limit+" 字，字段已截取；完整信息请核对作为证据保存的原工作簿。");
  return text.slice(0,limit);
}
function appendNotes(record, text) {
  const full=[record.data.notes,text].filter(Boolean).join("\n");
  if (full.length>5000 && !record.warnings.some(message=>message.includes("备注超过 5000"))) record.warnings.push("备注超过 5000 字，已截取；部分原始信息仅保留在原工作簿，请保留并查看原工作簿证据附件。");
  record.data.notes=full.slice(0,5000);
}
function indexRecords(rows,kind) {
  const result=new Map();
  for (const row of rows.filter(row=>row.kind===kind && row.selected!==false)) {
    const code=normalizedCode(kind==="task"?row.data?.title:row.data?.code);
    if (code) result.set(code,[...(result.get(code)||[]),row]);
  }
  return result;
}
function sameValue(a,b) { return typeof a==="number" && typeof b==="number" ? Math.abs(a-b)<1e-9 : normalizedCode(a)===normalizedCode(b); }

export async function importExcel(file,{existing=[],pending=[]}={}) {
  if (file.size>FILE_LIMIT) throw new Error("Excel 文件超过 12 MB，请拆分后导入。");
  if (!/\.(?:xlsx|xls)$/i.test(file.name)) throw new Error("请选择 .xlsx 或 .xls Excel 工作簿。");
  const bytes=new Uint8Array(await file.arrayBuffer());
  const zip=bytes[0]===0x50 && bytes[1]===0x4b && bytes[2]===3 && bytes[3]===4;
  const compound=[0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1].every((value,i)=>bytes[i]===value);
  const biff=bytes[0]===9 && [0,2,4,8].includes(bytes[1]);
  if (!zip && !compound && !biff) throw new Error("无法读取 Excel 文件：文件损坏或并非真正的 XLSX/XLS 工作簿。");
  let workbook;
  try { workbook=XLSX.read(bytes,{type:"array",cellDates:false,cellFormula:true,cellText:true,cellNF:true,sheetStubs:true}); }
  catch(error) {
    if (/password|encrypt|filepass/i.test(error.message)) throw new Error("工作簿已加密或受密码保护，请先在 Excel 中解密并另存后导入。");
    throw new Error("无法读取 Excel 工作簿，请检查文件是否损坏。"+error.message);
  }
  if (!workbook.SheetNames?.length) throw new Error("Excel 工作簿没有可读取的工作表。");
  const output={records:[],warnings:[],sheets:[]};
  const pointIndex=indexRecords([...existing,...pending],"point"), newPoints=new Map(), relationRequests=[];
  const taskIndex=indexRecords([...existing,...pending],"task");
  const date1904=!!workbook.Workbook?.WBProps?.date1904;
  const add=(kind,data,source,warnings) => {
    if (output.records.length>=RECORD_LIMIT) throw new Error("一次最多导入 500 条候选记录（含样品和新增样点），请拆分工作簿。");
    const row={id:crypto.randomUUID(),kind,data:{...data,files:[]},source,warnings,selected:true};
    output.records.push(row); return row;
  };
  for (const [sheetIndex,name] of workbook.SheetNames.entries()) {
    const info={name,headerRow:null,mappings:[],unmapped:[],count:0}; output.sheets.push(info);
    if (workbook.Workbook?.Sheets?.[sheetIndex]?.Hidden) {
      info.skippedReason="隐藏工作表未自动读入；如需导入，请先在原工作簿中取消隐藏。";
      output.warnings.push(name+"："+info.skippedReason); continue;
    }
    const sheet=workbook.Sheets[name], rowMap=new Map();
    for (const address of Object.keys(sheet)) if (/^[A-Z]+\d+$/.test(address) && cellPresent(sheet[address])) {
      const {r,c}=XLSX.utils.decode_cell(address);
      if (!rowMap.has(r)) rowMap.set(r,new Map());
      rowMap.get(r).set(c,sheet[address]);
    }
    const header=findHeader(sheet,rowMap,XLSX);
    if (!header) {
      info.skippedReason="前 30 行未识别到可靠的样品表头（须含样品编号，或编号及其他样品字段）或样点表头，已跳过。";
      output.warnings.push(name+"："+info.skippedReason); continue;
    }
    info.headerRow=header.row+1; info.headerRows=Array.from({length:header.depth},(_,i)=>header.row+i+1);
    for (const column of header.mappings) {
      column.column=XLSX.utils.encode_col(column.c)+" · "+(column.title || "无表头");
      if (column.field) info.mappings.push({column:column.column,field:column.field}); else info.unmapped.push(column.column);
    }
    if (info.unmapped.length) output.warnings.push(name+"：未识别列已保留在各行备注中："+info.unmapped.join("、")+"。");
    let previous=header.row+header.depth-1, empty=0;
    for (const [r,cells] of [...rowMap.entries()].sort((a,b)=>a[0]-b[0])) {
      if (r<header.row+header.depth) continue;
      empty+=r-previous-1; previous=r;
      const source=file.name+" · "+name+" · Excel 第 "+(r+1)+" 行";
      const raw=header.mappings.map(column=>({column,cell:cells.get(column.c),text:displayed(cells.get(column.c),XLSX)}));
      const first=raw[0]?.text || "";
      if (/^(?:合计|总计|小计|汇总|total|subtotal|grand\s+total)(?:\s*[:：]\s*\d+(?:\.\d+)?|\s+\d+(?:\.\d+)?)?$/i.test(first)) { output.warnings.push(source+"：合计/汇总行已跳过。"); continue; }
      if (raw.some(item=>item.column.field==="code" && aliases.code.some(alias=>key(alias)===key(item.text)))) { output.warnings.push(source+"：重复表头行已跳过。"); continue; }
      const warnings=[],sample={},point={}, values=new Map();
      if (raw.some(item=>["样品名称","样本名称","标本名称","samplename","specimenname","名称","name"].includes(key(item.column.title.split(" / ").at(-1))) && item.text)) warnings.push("样品/标本名称可能是记录标签，仅保留原文；未自动作为物种名称或鉴定结论。");
      const rawText=raw.filter(item=>cellPresent(item.cell)).map(item=>item.column.column+"="+(item.cell?.t==="e"?"[Excel 错误值 "+item.cell.v+"]":item.text)+(item.cell?.f?" [公式：="+item.cell.f+"；缓存："+(item.text || "无")+"]":"")).join("；");
      for (const {column,cell,text} of raw) {
        if (cell?.f) warnings.push(column.column+"含公式；仅使用缓存值，不执行计算，请在原表重算后核对。"+(!text?"该公式无可用缓存值，字段未填写。":""));
        if (cell?.t==="e") warnings.push(column.column+"含 Excel 错误值，字段未填写，原文保留。");
        if (!column.field || !text) continue;
        const field=column.field;
        if (values.has(field)) {
          if (!sameValue(values.get(field).text,text)) warnings.push("多个“"+label(field.replace(/^point\./,""))+"”列值冲突，仅填写首个非空值；所有列原文保留。");
          continue;
        }
        values.set(field,{cell,text,columnTitle:column.title});
        if ((["code","pointId","relatedId","extractId","seqId","groupCode"].includes(field)) && cell.t==="n" && (!Number.isSafeInteger(cell.v) || Math.abs(cell.v)>=1e15 || /e[+-]\d+/i.test(text))) warnings.push(column.column+"为长数字或科学计数编号，Excel 可能已损失精度；请对照原始标签核实。");
      }
      let pointCode=values.get("pointId")?.text || "";
      for (const [mapped,{cell,text,columnTitle}] of values) {
        const field=mapped.replace(/^point\./,"");
        if (mapped==="pointId" || mapped==="relatedId" || mapped==="taskId") continue;
        if (["metagenomeGb","metatranscriptomeGb"].includes(field) && /GB/.test(columnTitle)) {warnings.push(label(field)+"的原列标注 GB，不能直接当作 Gb；未自动换算，原值保留在备注。");continue;}
        if (field==="files") { warnings.push("附件列仅保留原文，未自动读取本地路径或网址，请另行添加证据附件。"); continue; }
        const target=header.kind==="point" || mapped.startsWith("point.") || pointOnly.has(field) ? point : sample;
        const value=converted(field,cell,text,warnings,date1904,XLSX);
        if (value!==undefined) target[field]=value;
      }
      if (header.kind==="point") { pointCode ||= point.code || ""; delete point.code; }
      let sampleRecord;
      if (header.kind==="sample") {
        sample.code ||= "";
        if (!sample.code || sample.code===UNKNOWN) warnings.push("样品编号缺失，已保留为候选，请填写原始样品编号后保存。");
        sample.idStatus ||= UNKNOWN;
        sampleRecord=add("sample",sample,source,warnings);
        if (values.has("relatedId")) relationRequests.push({record:sampleRecord,code:values.get("relatedId").text,field:"relatedId"});
      }
      let pointRecord;
      if (pointCode && pointCode!==UNKNOWN) {
        const code=normalizedCode(pointCode), matches=pointIndex.get(code) || [];
        if (matches.length>1) warnings.push("样点编号“"+pointCode+"”匹配到多个现有或待导入样点，未自动关联，请人工核对。");
        else if (matches.length===1) {
          pointRecord=matches[0];
          for (const [field,value] of Object.entries(point)) if (field!=="notes" && known(value) && known(pointRecord.data?.[field]) && !sameValue(pointRecord.data[field],value)) warnings.push("样点“"+pointCode+"”的"+label(field)+"与已有记录冲突；仅关联，不覆盖，原值保留在备注。");
          if (Object.keys(point).some(field=>known(point[field]) && !known(pointRecord.data?.[field]))) warnings.push("样点“"+pointCode+"”已存在；本行环境信息仅保留在备注，未补写已有样点。");
        } else if (newPoints.has(code)) {
          pointRecord=newPoints.get(code);
          for (const [field,value] of Object.entries(point)) {
            if (!known(pointRecord.data[field])) pointRecord.data[field]=value;
            else if (field!=="notes" && known(value) && !sameValue(pointRecord.data[field],value)) {
              const message="同一样点“"+pointCode+"”的"+label(field)+"存在冲突；保留首个非空值，冲突原文已保留。";
              warnings.push(message); pointRecord.warnings.push(message);
            }
          }
        } else {
          pointRecord=add("point",{...point,code:pointCode},source,[]); newPoints.set(code,pointRecord);
        }
        if (sampleRecord && pointRecord) sampleRecord.data.pointId=pointRecord.id;
        if (pointRecord && newPoints.has(code)) {
          if ((Number.isFinite(point.lat) || Number.isFinite(point.lng)) && !pointRecord.warnings.some(message=>message.includes("WGS84"))) pointRecord.warnings.push("坐标按原表录入；请确认原表为 WGS84，未自动转换坐标系。");
          if (values.has("taskId")) {
            const taskCode=values.get("taskId").text, tasks=taskIndex.get(normalizedCode(taskCode)) || [];
            if (tasks.length===1) {
              if (!known(pointRecord.data.taskId)) pointRecord.data.taskId=tasks[0].id;
              else if (pointRecord.data.taskId!==tasks[0].id) warnings.push("同一样点关联任务冲突；保留首个非空关联，原任务名称保留在备注。");
            } else warnings.push("关联任务“"+taskCode+"”未唯一匹配，原文保留，请人工关联。");
          }
          pointRecord.warnings.push(...warnings);
          appendNotes(pointRecord,"Excel 来源："+source+"\n原始行："+rawText+(warnings.length?"\n待核实："+warnings.join("；"):""));
        }
      } else if (Object.keys(point).length) warnings.push("本行有坐标或环境信息但无明确样点编号；原值保留在备注，未推断样点编号或实验单位。");
      if (sampleRecord) appendNotes(sampleRecord,"Excel 来源："+source+"\n原始行："+rawText+(warnings.length?"\n待核实："+warnings.join("；"):""));
      else if (!pointRecord || !newPoints.has(normalizedCode(pointCode))) output.warnings.push(source+"："+(warnings.join("；") || "对应已有样点，未新增或覆盖。")+" 原始行："+rawText);
      info.count++;
    }
    if (empty) output.warnings.push(name+"：已跳过 "+empty+" 个完全空行。");
  }
  for (const record of newPoints.values()) {
    if (Number.isFinite(record.data.lat)!==Number.isFinite(record.data.lng)) {
      delete record.data.lat; delete record.data.lng;
      const message="经纬度未成对或部分无效，坐标字段已留空，原始坐标保留在备注。";
      record.warnings.push(message); appendNotes(record,"待核实："+message);
    }
  }
  const samples=indexRecords([...existing,...pending,...output.records],"sample");
  for (const request of relationRequests) {
    const matches=(samples.get(normalizedCode(request.code)) || []).filter(row=>row.id!==request.record.id);
    if (matches.length===1) request.record.data[request.field]=matches[0].id;
    else {
      const message="对应样品“"+request.code+"”未唯一匹配，未自动关联，原编号保留在备注。";
      request.record.warnings.push(message); appendNotes(request.record,"待核实："+message);
    }
  }
  for (const record of output.records) record.warnings=[...new Set(record.warnings)];
  return output;
}
