import assert from "node:assert/strict";
import test from "node:test";
import { DOMParser as XMLParser } from "@xmldom/xmldom";
globalThis.DOMParser??=XMLParser;
import { importGPS, parseCoordinate, parseDelimited } from "../public/field/import-data.mjs";

const file = (name, text) => new File([text],name,{type:"text/plain"});

test("十进制度、方位和度分秒统一为经纬度", () => {
  assert.equal(parseCoordinate("27.5","lat"),27.5);
  assert.equal(parseCoordinate("N 27°30′0″","lat"),27.5);
  assert.equal(parseCoordinate("117 45 E","lng"),117.75);
  assert.equal(parseCoordinate("南纬27°30′","lat"),-27.5);
  assert.equal(parseCoordinate("东经117°45′","lng"),117.75);
  assert.equal(parseCoordinate("-120 W","lng"),-120);
  assert.equal(parseCoordinate("−120","lng"),-120);
  assert.equal(parseCoordinate("０","lat"),0);
  assert.equal(parseCoordinate("90°0′0″N","lat"),90);
  assert.equal(parseCoordinate("180W","lng"),-180);
});

test("拒绝空坐标、投影、非法分秒和符号方位冲突", () => {
  for (const value of ["", " ", null, undefined, "NaN", "500000", "91", "27°60′", "27°30′60″", "90°0′1″", "27.5 30", "27 30.5 20", "-27N", "+27S", "27E", "27NS", "27 -30", "27°30abc"]) {
    assert.throws(() => parseCoordinate(value,"lat"),undefined,String(value));
  }
  assert.throws(() => parseCoordinate("-120E","lng"),/冲突/);
  assert.throws(() => parseCoordinate("27","x"),/坐标轴/);
});

test("CSV 支持 BOM、CRLF、引号逗号、转义引号和跨行字段", () => {
  const rows = parseDelimited('\uFEFF编号,纬度,经度,备注\r\n"A,1",27.5,117.5,"第一行\r\n第二行，含""引号"""\r\nB,28,118,尾行');
  assert.deepEqual(rows,[
    {line:1,cells:["编号","纬度","经度","备注"]},
    {line:2,cells:["A,1","27.5","117.5",'第一行\n第二行，含"引号"']},
    {line:4,cells:["B","28","118","尾行"]}
  ]);
});

test("TSV 与 CSV 空行保持源文件行号", () => {
  assert.deepEqual(parseDelimited("name\tlat\tlon\n\nA\t0\t0\n"),[
    {line:1,cells:["name","lat","lon"]},{line:3,cells:["A","0","0"]}
  ]);
  assert.throws(() => parseDelimited('name,lat,lon\n"A,27,117'),/第 2 行.*未闭合/);
  assert.throws(() => parseDelimited('name,lat,lon\n"A"junk,27,117'),/第 2 行.*多余/);
});

test("CSV 自动映射字段，保留来源和原文，不创建记录标识", async () => {
  const output = await importGPS(file("样点.csv","样点编号,名称,纬度（WGS84）,经度（度）,海拔(m),调查人员,采样日期\nP01,某航点,27°30′N,117°45′E,1250米,测试人员,2026/11/27\nP02,零坐标,0,0,,,") );
  assert.equal(output.records.length,2);
  const first = output.records[0];
  assert.equal(first.kind,"point");
  assert.equal(first.data.code,"P01");
  assert.equal(first.data.lat,27.5);
  assert.equal(first.data.lng,117.75);
  assert.equal(first.data.elevation,1250);
  assert.equal(first.data.date,"2026-11-27");
  assert.equal(first.data.people,"测试人员");
  assert.match(first.source,/样点\.csv.*第 2 行/);
  assert.match(first.data.notes,/名称=某航点/);
  assert.equal(first.id,undefined);
  assert.equal(first.data.taskId,"");
  assert.equal(output.records[1].data.lat,0);
  assert.equal(output.records[1].data.lng,0);
  assert.equal(output.records[1].data.elevation,undefined);
  assert.match(output.warnings[0],/WGS84/);
});

test("有效行仍保留，错误行给出真实行号，不交换经纬度", async () => {
  const output = await importGPS(file("rows.csv",'name,lat,longitude,notes\r\n"A\ncontinuation",27,117,ok\r\nB,,118,empty\r\nC,117,27,swapped\r\nD,28,118,ok\r\nE,28,118,extra,cell'));
  assert.equal(output.records.length,2);
  assert.equal(output.records[0].data.code,"A\ncontinuation");
  assert.equal(output.records[1].data.code,"D");
  assert.ok(output.warnings.some(item => /第 4 行.*坐标为空/.test(item)));
  assert.ok(output.warnings.some(item => /第 5 行.*超出/.test(item)));
  assert.ok(output.warnings.some(item => /第 7 行.*列数/.test(item)));
});

test("时间只接受明确时区，无效时间和海拔保留待核实提示", async () => {
  const output = await importGPS(file("times.tsv","name\tlat\tlon\ttime\tele\nA\t27\t117\t2026-11-27T23:30:00Z\t\nB\t27\t117\t2026-11-27T10:00:00\t99999\nC\t27\t117\t2026-02-30T12:00:00Z\tbad"));
  assert.equal(output.records[0].data.date,"2026-11-28");
  assert.equal(output.records[0].data.fixTime,"2026-11-27T23:30:00.000Z");
  for (const row of output.records.slice(1)) {
    assert.equal(row.data.fixTime,undefined);
    assert.equal(row.data.elevation,undefined);
    assert.equal(row.warnings.length,2);
    assert.match(row.data.notes,/待核实/);
  }
  assert.match(output.records[1].data.notes,/2026-11-27T10:00:00/);
  assert.match(output.records[1].data.notes,/99999/);
});

test("缺少或重复经纬度列、全坏行和过多行明确失败", async () => {
  await assert.rejects(importGPS(file("xy.csv","X,Y\n500000,3000000")),/未找到经纬度列/);
  await assert.rejects(importGPS(file("ambiguous.csv","lat,latitude,lon\n27,28,117")),/多个/);
  await assert.rejects(importGPS(file("bad.csv","lat,lon\n,117")),/没有可导入.*第 2 行/s);
  await assert.rejects(importGPS(file("many.csv","lat,lon\n" + "27,117\n".repeat(501))),/500 条/);
  await assert.rejects(importGPS({name:"large.gpx",size:12*1024*1024+1,text:async()=>""}),/12 MB/);
  await assert.rejects(importGPS(file("gps.exe","")),/请选择/);
});

test("XML 拒绝实体声明，不尝试解析潜在外部实体", async () => {
  await assert.rejects(importGPS(file("unsafe.gpx",'<!DOCTYPE gpx [<!ENTITY external SYSTEM "file:///private">]><gpx/>')),/实体声明/);
});

test("浏览器 XML 分支需以实际 GPX/KML 文件另做界面验证", {skip:typeof DOMParser === "undefined"}, async () => {
  const gpx = '<gpx><wpt lat="27" lon="117"><name>P01</name></wpt><trk><name>T01</name><trkseg><trkpt lat="27" lon="117"/><trkpt lat="28" lon="118"/></trkseg><trkseg><trkpt lat="29" lon="119"/></trkseg></trk><rte><name>计划</name><rtept lat="27" lon="117"/></rte></gpx>';
  const output = await importGPS(file("mixed.gpx",gpx));
  assert.equal(output.records.length,3);
  assert.equal(output.records[0].kind,"point");
  assert.equal(output.records[1].data.segments.length,2);
  assert.equal(output.records[2].data.trackPurpose,"计划采样路线");
});
