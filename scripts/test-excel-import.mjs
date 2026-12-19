import assert from "node:assert/strict";
import test from "node:test";
import * as XLSX from "../public/field/vendor/xlsx.mjs";
import * as cptable from "../public/field/vendor/cpexcel.full.mjs";
import { importExcel } from "../public/field/excel-import.mjs";
import { candidateErrors } from "../public/field/batch-model.mjs";
import { FIELDS, UNKNOWN, validateData } from "../public/field/model.mjs";
XLSX.set_cptable(cptable);
const sheet=rows=>XLSX.utils.aoa_to_sheet(rows);
function file(sheets,{bookType="xlsx",date1904=false,hidden=[]}={}) {
  const workbook=XLSX.utils.book_new();
  for (const [name,data] of Object.entries(sheets)) XLSX.utils.book_append_sheet(workbook,data,name);
  workbook.Workbook={WBProps:{date1904},Sheets:Object.keys(sheets).map((name,i)=>({name,Hidden:hidden.includes(i)?1:0}))};
  return new File([XLSX.write(workbook,{type:"array",bookType})],"样品清单."+(bookType==="xlsx"?"xlsx":"xls"));
}
const ofKind=(output,kind)=>output.records.filter(row=>row.kind===kind);
const row=(kind,code,data={})=>({id:crypto.randomUUID(),kind,data:{code,...data},selected:true});
const notices=output=>[...output.warnings,...output.records.flatMap(row=>row.warnings)].join("\n");

test("sequencing data amounts preserve Gb and never silently treat GB as bases",async()=>{
  const output=await importExcel(file({测序:sheet([["样品编号","宏基因组数据量（Gb）","宏转录组数据量（GB）"],["1",12,15]])}));
  assert.equal(output.records[0].data.metagenomeGb,12);
  assert.ok(!output.records[0].data.metatranscriptomeGb);
  assert.match(notices(output),/不能直接当作 Gb/);
});

test("Chinese aliases, multiple sheets, leading zeros, unknown columns and all sample fields",async()=>{
  const first=sheet([["样本编号","物种名称","学名","样品材料","鉴定状态","新字段"],[12,"红菇","Russula sp.","未分类材料","已命名","保留我"]]);
  first.A2.z="000000";
  const second=sheet([["sample id","species name"],["S-2","Agaricus sp."]]);
  const output=await importExcel(file({中文:first,English:second,说明:sheet([["说明"],["无数据"]]),隐藏:sheet([["样品编号"],["SECRET"]])},{hidden:[3]}));
  const samples=ofKind(output,"sample");
  assert.equal(samples.length,2); assert.equal(samples[0].data.code,"000012");
  assert.equal(samples[0].data.material,UNKNOWN); assert.equal(samples[0].data.idStatus,UNKNOWN);
  assert.match(samples[0].data.notes,/新字段=保留我/); assert.match(samples[0].source,/样品清单\.xlsx.*中文.*第 2 行/);
  assert.ok(output.sheets[2].skippedReason); assert.match(output.sheets[3].skippedReason,/隐藏/);
  assert.ok(output.sheets[0].unmapped.some(value=>value.includes("新字段")));
  assert.ok(samples.every(row=>row.id && row.selected));
  const excluded=new Set(["code","pointId","relatedId","files"]);
  const all=FIELDS.sample.filter(field=>!excluded.has(field));
  const values={season:"干季",sampleType:"土壤",replicate:1,sampleStatus:"已采集",organismGroup:"大型真菌",taxonCode:"F1",date:"2026年11月27日",people:"张三",batch:"B",groupCode:"G",material:"土壤",role:"常规样",species:"物种",latin:"Name sp.",storage:"冰箱",preservation:"冷藏",idStatus:"待鉴定",identifier:"李四",idDate:"2026-11-27",idBasis:"形态",dnaStatus:"待提取",extractId:"DNA1",extractDate:"2026-11-27",seqStatus:"待送测",seqId:"SEQ1",seqDate:"2026-11-27",reviewStatus:"待审核",reviewer:"王五",notes:"原备注"};
  const full=await importExcel(file({全字段:sheet([["specimen code",...all],["A",...all.map(field=>values[field])]])}));
  for (const field of all.filter(field=>values[field]!==undefined)) assert.ok(full.records[0].data[field],field);
  validateData("sample",full.records[0].data);
});

test("title and merged two-row headers retain Excel original row numbers",async()=>{
  const merged=sheet([["武夷山采样清单"],[],["样品信息",null,"样点信息",null,null],["编号","物种名称","编号","纬度","经度"],["S-01","红菇","P-01","27°30′N","117°45′E"]]);
  merged["!merges"]=[{s:{r:0,c:0},e:{r:0,c:4}},{s:{r:2,c:0},e:{r:2,c:1}},{s:{r:2,c:2},e:{r:2,c:4}}];
  const output=await importExcel(file({采样:merged}));
  assert.equal(output.sheets[0].headerRow,3); assert.deepEqual(output.sheets[0].headerRows,[3,4]);
  assert.equal(output.records.length,2);
  const sample=ofKind(output,"sample")[0],point=ofKind(output,"point")[0];
  assert.equal(sample.data.code,"S-01"); assert.equal(point.data.code,"P-01");
  assert.equal(sample.data.pointId,point.id); assert.equal(point.data.lat,27.5); assert.equal(point.data.lng,117.75);
  assert.match(sample.source,/第 5 行/); assert.equal(candidateErrors(output.records).size,0);
});

test("1900 and 1904 date serials, invalid leap day and ambiguous text dates",async()=>{
  for (const [date1904,serial,expected] of [[false,1,"1900-01-01"],[true,0,"1904-01-01"],[false,61,"1900-03-01"]]) {
    const output=await importExcel(file({日期:sheet([["样品编号","采样日期"],["S",serial]])},{date1904}));
    assert.equal(output.records[0].data.date,expected);
  }
  const output=await importExcel(file({日期:sheet([["标本编号","采集日期"],["A",60],["B","03/04"],["C","03/04/2026"],["D","2026年2月30日"],["E","2026/2/3"]])}));
  assert.ok(output.records.slice(0,4).every(row=>!row.data.date)); assert.equal(output.records[4].data.date,"2026-02-03");
  assert.match(notices(output),/不推断/);
});

test("existing and pending points only link; new repeated points fill blanks and preserve conflicts",async()=>{
  const existing=row("point","P-OLD",{lat:27,lng:117,elevation:100});
  const pending=row("point","P-PENDING",{lat:28,lng:118});
  const original=JSON.stringify([existing,pending]);
  const output=await importExcel(file({样品:sheet([["样品编号","样点编号","纬度","经度","海拔","基质"],["S1","p-old",29,119,200,"泥土"],["S2","P-PENDING",28,118],["S3","P-NEW",27,117,"","树干"],["S4","P-NEW",28,117,800,"树干"],["S5","",27,117]])}),{existing:[existing],pending:[pending]});
  assert.equal(JSON.stringify([existing,pending]),original);
  const samples=ofKind(output,"sample"),points=ofKind(output,"point");
  assert.equal(points.length,1); assert.equal(points[0].data.lat,27); assert.equal(points[0].data.elevation,800);
  assert.equal(samples[0].data.pointId,existing.id); assert.equal(samples[1].data.pointId,pending.id);
  assert.equal(samples[2].data.pointId,points[0].id); assert.equal(samples[3].data.pointId,points[0].id);
  assert.ok(!samples[4].data.pointId); assert.match(samples[4].data.notes,/未推断样点编号或实验单位/);
  assert.match(points[0].data.notes,/第 4 行/); assert.match(points[0].data.notes,/第 5 行/);
  assert.match(notices(output),/冲突/); assert.equal(candidateErrors(output.records,[existing,pending]).size,0);
});

test("point sheet can supply environmental fields for a point also used by sample sheets",async()=>{
  const output=await importExcel(file({样品:sheet([["样品编号","样点编号"],["A","P"]]),样点:sheet([["样点编号","纬度","经度","土壤pH"],["P",27,117,6.2]])}));
  assert.equal(ofKind(output,"point").length,1); assert.equal(ofKind(output,"point")[0].data.ph,6.2);
  assert.equal(ofKind(output,"sample")[0].data.pointId,ofKind(output,"point")[0].id);
  assert.equal(candidateErrors(output.records).size,0);
});

test("cached formulas are not evaluated; missing cache, long numbers and error cells warn",async()=>{
  const data=sheet([["样品编号","物种名称","DNA提取编号","采样日期"],["A","existing",1234567890123456,"2026-11-27"],["B","placeholder"]]);
  data.B2={t:"str",f:'"cached species"',v:"cached species"};
  data.B3={t:"n",f:"1+1"};
  data.D3={t:"e",v:0x07};
  const output=await importExcel(file({公式:data}));
  assert.equal(output.records[0].data.species,"cached species");
  assert.ok(!output.records[1].data.species);
  assert.match(notices(output),/仅使用缓存值/); assert.match(notices(output),/无可用缓存/);
  assert.match(notices(output),/损失精度/); assert.match(notices(output),/Excel 错误值/);
});

test("real binary XLS preserves Chinese fields and sample codes",async()=>{
  const output=await importExcel(file({样品记录:sheet([["标本编号","物种名称","采样日期"],["0001","红菇","2026年11月27日"]])},{bookType:"biff8"}));
  assert.equal(output.records[0].data.code,"0001"); assert.equal(output.records[0].data.species,"红菇"); assert.equal(output.records[0].data.date,"2026-11-27");
});

test("missing sample codes remain editable; empty, totals and unreliable generic headers skip",async()=>{
  const output=await importExcel(file({样品:sheet([["编号","物种名称"],["","红菇"],[],["合计",1],["S2","青菇"]]),编号说明:sheet([["编号","备注"],[1,"这是清单"]])}));
  assert.equal(output.records.length,2); assert.equal(output.records[0].data.code,"");
  assert.match(notices(output),/编号缺失/); assert.match(notices(output),/空行/); assert.match(notices(output),/合计/);
  assert.match(output.sheets[1].skippedReason,/未识别/);
  assert.ok(candidateErrors(output.records).has(output.records[0].id));
});

test("unknown relations and attachments remain text, and note truncation is explicit",async()=>{
  const output=await importExcel(file({样品:sheet([["样品编号","对应样品编号","附件","备注"],["A","B","https://example.test/a.jpg","原文"],["B","unknown","/tmp/local.jpg","长".repeat(6000)]])}));
  assert.equal(output.records[0].data.relatedId,output.records[1].id);
  assert.ok(!output.records[1].data.relatedId); assert.deepEqual(output.records[0].data.files,[]);
  assert.ok(output.records[1].data.notes.length<=5000); assert.match(notices(output),/备注超过 5000/);
  assert.match(output.records[0].data.notes,/https:\/\/example\.test/); assert.match(notices(output),/未自动读取/);
});

test("bad format, wrong extension, file size and combined candidate limits reject",async()=>{
  await assert.rejects(importExcel(new File(["not an xlsx"],"bad.xlsx")),/损坏|真正/);
  await assert.rejects(importExcel(new File(["a,b"],"bad.csv")),/请选择/);
  await assert.rejects(importExcel({name:"large.xlsx",size:12*1024*1024+1}),/12 MB/);
  await assert.rejects(importExcel(file({超限:sheet([["样品编号","样点编号"],...Array.from({length:251},(_,i)=>["S"+i,"P"+i])])})),/500 条候选/);
  const output=await importExcel(file({没有表头:sheet([["说明"],["请查看附件"]])}));
  assert.equal(output.records.length,0); assert.ok(output.sheets[0].skippedReason);
});


test("sample names are preserved without inferring species or confirmed identification",async()=>{
  const output=await importExcel(file({名称:sheet([["样品编号","标本名称","样品名称"],["A","红菇","真菌标本"]])}));
  assert.ok(!output.records[0].data.species); assert.equal(output.records[0].data.idStatus,UNKNOWN);
  assert.match(output.records[0].data.notes,/红菇/); assert.match(notices(output),/未自动作为物种/);
});

test("numeric cell precision, thousands formats, percent precision and compact dates",async()=>{
  const data=sheet([["样品编号","样点编号","纬度","经度","海拔","相对湿度","采样日期"],["TOTAL-001","P",27.656789,117.123456,1200,0.654321,20261127],["B","",null,null,null,null,"20261128"]]);
  data.C2.z="0.00"; data.D2.z="0.00"; data.E2.z="#,##0"; data.F2.z="0%";
  const output=await importExcel(file({精度:data}));
  const point=ofKind(output,"point")[0],samples=ofKind(output,"sample");
  assert.equal(point.data.lat,27.656789); assert.equal(point.data.lng,117.123456);
  assert.equal(point.data.elevation,1200); assert.ok(Math.abs(point.data.humidity-65.4321)<1e-9);
  assert.equal(samples[0].data.code,"TOTAL-001"); assert.equal(samples[0].data.date,"2026-11-27"); assert.equal(samples[1].data.date,"2026-11-28");
});


test("total-like sample codes and labels outside the first column are not discarded",async()=>{
  const output=await importExcel(file({样品:sheet([["样品编号","物种名称"],["TOTAL001","红菇"],["MYTOTAL","红菇"],["","合计"],["总计",3]])}));
  assert.deepEqual(output.records.map(row=>row.data.code),["TOTAL001","MYTOTAL",""]);
  assert.equal(output.records[2].data.species,"合计");
});
