import test from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "../public/field/vendor/xlsx.mjs";
import { matchInstrumentHeader,parseInstrumentValue,parseInstrumentTime,matchInstrumentSample,decodeInstrumentText,instrumentTableFromText,extractInstrumentReadings,instrumentTablesFromWorkbook,parseInstrumentFile,renderInstrumentPage } from "../public/field/instrument-import.mjs";
import { validateInstrumentData,validateInstrumentCollection } from "../public/field/instrument-schema.mjs";
import { INSTRUMENT_PARAMETERS,INSTRUMENT_SOURCES } from "../public/field/instrument-data.mjs";
const ids={batch:"10000000-0000-4000-8000-000000000001",event:"10000000-0000-4000-8000-000000000002",sample:"10000000-0000-4000-8000-000000000003",point:"10000000-0000-4000-8000-000000000004",body:"10000000-0000-4000-8000-000000000005"};
const sample={kind:"sample",id:ids.sample,data:{code:"0001",eventId:ids.event,pointId:ids.point}},event={kind:"samplingEvent",id:ids.event,data:{pointId:ids.point}},point={kind:"point",id:ids.point,data:{code:"P001"}};
const batch={code:"B001",title:"合成单元测试批次",instrumentKind:"water",sourceMode:"手工录入",importedAt:"2026-11-28T00:00:00Z",metadata:{deviceFileValidated:false},files:[]};
const rows=[sample,event,point,{kind:"measurementBatch",id:ids.batch,data:batch}];
const reading={code:"R001",batchId:ids.batch,instrumentKind:"water",parameterId:"ph",parameterLabel:"pH",measurementKind:"未核实",value:0,textValue:"",unit:"无量纲",basis:"水样",qualifier:"",limitValue:null,rawParameter:"pH",rawValue:"0",rawUnit:"",rawTime:"",measuredAt:"",rawRow:{manual:true},sharing:"共享读数",confirmationStatus:"待确认",files:[],eventId:ids.event};

test("项目目录区分硝酸根、硝态氮、pH电位与ORP；不猜泛称钾或含水量",()=>{
  assert.equal(matchInstrumentHeader("NO3- (mg/L)","soil").parameterId,"nitrate");
  assert.equal(matchInstrumentHeader("NO3-N (mg/L)","soil").parameterId,"nitrate_nitrogen");
  assert.equal(matchInstrumentHeader("钾","soil").parameterId,"");
  assert.equal(matchInstrumentHeader("含水量 (%)","soil").parameterId,"");
  assert.equal(matchInstrumentHeader("VWC (%)","soil").parameterId,"volumetric_moisture");
  assert.equal(matchInstrumentHeader("mV pH","water").parameterId,"ph_mv");
  assert.equal(matchInstrumentHeader("ORP (mV)","water").parameterId,"orp");
  assert.equal(matchInstrumentHeader("DO (mg/L)","water").parameterId,"do_concentration");
  assert.equal(matchInstrumentHeader("DO (%)","water").parameterId,"do_saturation");
  assert.equal(matchInstrumentHeader("DO","water").parameterId,"other");
});
test("零、空缺、限定值和设备错误标记保持不同",()=>{
  assert.equal(parseInstrumentValue("0").value,0);
  assert.equal(parseInstrumentValue("").value,null);
  assert.deepEqual(parseInstrumentValue("<0.01"),{value:null,textValue:"",qualifier:"<",limitValue:0.01});
  for(const raw of ["!","!!","OL","NaN","1,000","12 mg/L"]){assert.equal(parseInstrumentValue(raw).value,null);assert.equal(parseInstrumentValue(raw).qualifier,"非数值标记");}
  assert.equal(parseInstrumentValue("1,25",{decimalSeparator:","}).value,1.25);
  assert.equal(parseInstrumentValue("1.2e-3").value,.0012);
  assert.equal(parseInstrumentValue("10YR 4/3",{text:true}).textValue,"10YR 4/3");
});
test("时间只接受明确ISO与时区，原始歧义不自动按中国时间猜测",()=>{
  assert.equal(parseInstrumentTime("2026-11-28 08:30:00"),"");
  assert.equal(parseInstrumentTime("2026-11-28 08:30:00","+08:00"),"2026-11-28T00:30:00.000Z");
  assert.equal(parseInstrumentTime("2026-11-28T00:30Z"),"2026-11-28T00:30:00.000Z");
  for(const raw of ["11/12/2026 08:30","2026-02-30T08:30:00Z","2026-11-28T25:30:00Z"])assert.equal(parseInstrumentTime(raw,"+08:00"),"");
});
test("只匹配0001–3800正式编号或实际UUID；不补零、不匹配legacy serial",()=>{
  const samples=[sample,{kind:"sample",id:ids.body,data:{serial:2,code:"legacy-0002"}}];
  assert.equal(matchInstrumentSample("0001",samples),sample);
  assert.equal(matchInstrumentSample(ids.sample,samples),sample);
  for(const raw of ["1","0000","3801","4000","0002","legacy-0002"])assert.equal(matchInstrumentSample(raw,samples),null);
  assert.equal(matchInstrumentSample("0001",[...samples,{...sample,id:ids.point}]),null);
});
test("文本严格解码、BOM与所选编码保留，不静默替换字符",()=>{
  const decoded=decodeInstrumentText(new TextEncoder().encode("pH,水温"));assert.equal(decoded.encoding,"utf-8");assert.equal(decoded.text,"pH,水温");
  assert.throws(()=>decodeInstrumentText(new Uint8Array([0xff,0xff,0x61])),/编码/);
  const utf16=new Uint8Array([255,254,112,0,72,0,44,0,48,0]);assert.equal(decodeInstrumentText(utf16).text,"pH,0");
});
test("逗号、分号、引号换行保留物理行号和原读数",()=>{
  const comma=instrumentTableFromText('Lot,Sample ID,pH,Temperature (°C)\r\n"lot\r\none",0001,0,20\r\nlot2,3801,7.1,21');
  assert.deepEqual(comma.map(row=>row.line),[1,2,4]);assert.equal(comma[1].cells[0],"lot\none");
  const data=extractInstrumentReadings(comma,{rows,instrumentKind:"water"});
  assert.equal(data.candidates.length,4);assert.equal(data.candidates[0].data.value,0);assert.equal(data.candidates[0].data.sampleId,ids.sample);assert.equal(data.candidates[2].data.sampleId,"");
  assert.equal(data.candidates[0].data.sourceRow,2);assert.equal(data.candidates[0].data.unit,"无量纲");
  const semi=instrumentTableFromText('Sample ID;pH;Temperature (°C)\n0001;7,25;20,5',{delimiter:";"});
  const converted=extractInstrumentReadings(semi,{instrumentKind:"water",decimalSeparator:","});assert.equal(converted.candidates[0].data.value,7.25);assert.equal(converted.candidates[1].data.value,20.5);
});
test("前言、未映射列与源单元格保留，NTU不伪装FNU，不提取TN作HI实测",()=>{
  const parsed=extractInstrumentReadings(instrumentTableFromText("Calibration: unknown\nSample ID,Turbidity (NTU),TDS (mg/L),TN (mg/L)\n0001,0,100,9"),{instrumentKind:"water"});
  assert.equal(parsed.headerRow,2);assert.equal(parsed.preamble[0].cells[0],"Calibration: unknown");
  assert.equal(parsed.candidates.length,2);assert.equal(parsed.candidates[0].data.unit,"NTU");assert.ok(parsed.candidates[0].warnings.some(value=>value.includes("单位")));
  assert.equal(parsed.candidates[1].data.measurementKind,"仪器计算");assert.match(parsed.warnings.join(),/TN/);
  assert.equal(parsed.candidates[0].data.rawRow.cells[3].value,"9");
});
test("长表每一真实检测行一读数，NO3和NO3-N分开且不作质量换算",()=>{
  const parsed=extractInstrumentReadings(instrumentTableFromText("Sample ID,Parameter,Value,Unit,Timestamp\n0001,NO3-,12,mg/L,2026-11-28T08:30:00+08:00\n0001,NO3-N,12,mg/L,2026-11-28T08:30:00+08:00"),{instrumentKind:"soil",rows});
  assert.equal(parsed.longFormat,true);assert.equal(parsed.candidates.length,2);assert.deepEqual(parsed.candidates.map(c=>c.data.parameterId),["nitrate","nitrate_nitrogen"]);assert.deepEqual(parsed.candidates.map(c=>c.data.value),[12,12]);assert.equal(parsed.candidates[0].data.measuredAt,"2026-11-28T00:30:00.000Z");
});
test("人工列映射真实生效；未知单位留空不预填",()=>{
  const parsed=extractInstrumentReadings(instrumentTableFromText("Unknown,Sample ID\n7.3,0001"),{instrumentKind:"water",headerRow:1,mapping:{1:{parameterId:"ph",unit:"无量纲"}}});assert.equal(parsed.candidates[0].data.value,7.3);
  const temp=extractInstrumentReadings(instrumentTableFromText("Temperature\n20"),{instrumentKind:"water"});assert.equal(temp.candidates[0].data.unit,"");assert.ok(temp.candidates[0].warnings.length);
});
test("Excel实际SheetJS往返保留四位显示码、公式缓存及真实行列；不执行公式",async()=>{
  const sheet={A3:{t:"s",v:"Sample ID"},B3:{t:"s",v:"pH"},C3:{t:"s",v:"Turbidity (FNU)"},A4:{t:"n",v:1,z:"0000"},B4:{t:"n",v:7,f:"3+4"},C4:{t:"n",v:0},"!ref":"A3:C4"},book={SheetNames:["Readings"],Sheets:{Readings:sheet}};
  const bytes=XLSX.write(book,{type:"array",bookType:"xlsx"}),file=new File([bytes],"synthetic-unit-fixture.xlsx");
  const result=await parseInstrumentFile(file,{instrumentKind:"water",rows});assert.equal(result.candidates.length,2);assert.equal(result.candidates[0].data.sampleId,ids.sample);assert.equal(result.candidates[0].data.sourceRow,4);assert.equal(result.candidates[0].data.sourceColumn,2);assert.equal(result.candidates[0].data.rawRow.cells[1].formula,"3+4");assert.equal(result.candidates[0].data.value,7);assert.equal(result.candidates[1].data.value,0);assert.equal(result.deviceFileValidated,false);assert.match(result.hash,/^[a-f0-9]{64}$/);
  assert.throws(()=>instrumentTablesFromWorkbook({SheetNames:["bad"],Sheets:{bad:{"!ref":"A1:ZZ10001"}}}),/10000/);
});
test("扩展名欺骗与过多读数拒绝，不截断后冒充完整导入",async()=>{
  await assert.rejects(parseInstrumentFile(new File(["pH\n7"],"not-excel.xlsx")),/内容/);
  const text="pH\n"+Array.from({length:401},()=>"7").join("\n");assert.throws(()=>extractInstrumentReadings(instrumentTableFromText(text),{instrumentKind:"water"}),/400/);
});
test("schema保留零与空缺、严格JSON及files元数据，拒绝字符串数值",()=>{
  assert.equal(validateInstrumentData("instrumentReading",reading).value,0);
  assert.equal(validateInstrumentData("instrumentReading",{...reading,value:null,rawValue:""}).value,null);
  assert.throws(()=>validateInstrumentData("instrumentReading",{...reading,value:"0"}),/数值/);
  assert.throws(()=>validateInstrumentData("instrumentReading",{...reading,rawRow:{x:Infinity}}),/JSON/);
  assert.throws(()=>validateInstrumentData("instrumentReading",{...reading,rawRow:new Date()}),/JSON/);
  for(const files of [{},[null],[{id:ids.batch,name:"x.csv",type:"image/jpeg",size:2}]])assert.throws(()=>validateInstrumentData("instrumentReading",{...reading,files}),/附件/);
  assert.throws(()=>validateInstrumentData("measurementBatch",{...batch,sourceMode:"文件导入"}),/原始文件/);
});
test("共享事件读数不变成3条；独立记录须真实单元，冲突关联与重复源单元格拒绝",()=>{
  const confirmed={...reading,confirmationStatus:"已人工确认",confirmedBy:"测试人员",confirmedAt:"2026-11-28T00:00:00Z"};
  const clean=validateInstrumentCollection("instrumentReading",confirmed,rows);assert.equal(clean.sharing,"共享读数");assert.equal(clean.value,0);
  assert.throws(()=>validateInstrumentCollection("instrumentReading",{...confirmed,sharing:"独立读数"},rows),/独立读数/);
  assert.throws(()=>validateInstrumentCollection("instrumentReading",{...confirmed,pointId:ids.body},rows),/不存在/);
  const other={kind:"point",id:ids.body,data:{code:"P2"}};assert.throws(()=>validateInstrumentCollection("instrumentReading",{...confirmed,pointId:ids.body},[...rows,other]),/不对应/);
  const first={...reading,sourceRow:2,sourceColumn:3};assert.throws(()=>validateInstrumentCollection("instrumentReading",first,[...rows,{kind:"instrumentReading",id:ids.body,data:first}]),/重复/);
});
test("确认拒绝错误单位和限定值误作确定数值，离子基准须核实",()=>{
  const confirmed={...reading,confirmationStatus:"已人工确认",confirmedBy:"核对人员",confirmedAt:"2026-11-28T00:00:00Z"};
  assert.throws(()=>validateInstrumentData("instrumentReading",{...confirmed,parameterId:"turbidity",unit:"NTU"}),/单位/);
  assert.throws(()=>validateInstrumentData("instrumentReading",{...confirmed,qualifier:"<",limitValue:.01}),/确定/);
  assert.throws(()=>validateInstrumentData("instrumentReading",{...confirmed,instrumentKind:"soil",parameterId:"potassium_ion",unit:"mg/L",basis:"未核实"}),/基准/);
  const parsed=parseInstrumentValue("<0.01");assert.equal(validateInstrumentData("instrumentReading",{...confirmed,...parsed,rawValue:"<0.01"}).value,null);
});
test("真实空数据界面与有数据界面可渲染，来源和计算声明完整",()=>{
  assert.match(renderInstrumentPage({rows:[]}),/尚无仪器读数/);
  assert.match(renderInstrumentPage({rows:[...rows,{kind:"instrumentReading",id:ids.body,data:reading}]}),/共享读数/);
  assert.equal(INSTRUMENT_PARAMETERS.find(p=>p.id==="tds").measurementKind,"仪器计算");
  assert.equal(INSTRUMENT_PARAMETERS.find(p=>p.id==="do_concentration").measurementKind,"仪器计算");
  for(const source of INSTRUMENT_SOURCES)assert.equal(new URL(source.url).protocol,"https:");
});
