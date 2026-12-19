import test from "node:test";
import assert from "node:assert/strict";
import { LABEL_EXPORT_FIELDS, labelExportRows } from "../public/field/labels-export.mjs";
import * as XLSX from "../public/field/vendor/xlsx.mjs";
const origin="https://field.example";
const id=n=>"00000000-0000-4000-8000-"+n.toString(16).padStart(12,"0");
const label=(serial,extra={})=>({id:id(serial),serial,status:"未绑定",team:"调查一组",created_at:"2026-11-28T00:00:00Z",sample_id:null,...extra});
const column=key=>LABEL_EXPORT_FIELDS.findIndex(([,name])=>name===key);
const cell=(table,key,row=1)=>table[row][column(key)];

test("all 4000 real labels have one stable row and string identifiers 0001–4000 without mutation",()=>{
  const labels=Array.from({length:4000},(_,i)=>label(4000-i)),before=structuredClone(labels),table=labelExportRows(labels,[],origin);
  assert.equal(table.length,4001);assert.equal(table[0].length,LABEL_EXPORT_FIELDS.length);
  for(let index=1;index<=4000;index++){assert.equal(cell(table,"serial",index),String(index).padStart(4,"0"));assert.equal(typeof cell(table,"serial",index),"string");assert.equal(cell(table,"labelId",index),id(index));assert.equal(cell(table,"qrURL",index),origin+"/#labels/"+id(index));}
  assert.deepEqual(labels,before);
});
test("unbound labels do not borrow samples by matching serial numbers or invent any field data",()=>{
  const samples=[{id:id(10001),kind:"sample",data:{serial:1,code:"legacy",pointId:id(20001),sampleType:"根际土",sampleStatus:"已采集"}}],table=labelExportRows([label(1)],samples,origin);
  for(const key of ["sampleId","sampleCode","sampleType","sampleStatus","pointId","pointLat","bodyLat","date"])assert.equal(cell(table,key),"");
  assert.equal(cell(table,"bindingCheck"),"未绑定样品");
});
test("local pending label links are disclosed without treating them as server-bound sample data",()=>{
  const samples=[{id:id(10001),kind:"sample",data:{labelId:id(1),serial:1,code:"本机待同步",pointId:id(20001)}}],table=labelExportRows([label(1)],samples,origin);
  assert.match(cell(table,"bindingCheck"),/尚未获服务器绑定/);
  assert.equal(cell(table,"sampleId"),"");assert.equal(cell(table,"sampleCode"),"");assert.equal(cell(table,"pointId"),"");
});
test("actual sample/point/microbe associations export their recorded values and distinct coordinate provenance",()=>{
  const sampleId=id(10001),pointId=id(20001),groupId=id(30001),pairId=id(30002),bodyId=id(30003);
  const rows=[
    {id:sampleId,kind:"sample",data:{labelId:id(1),serial:1,code:"0000123",sampleTypeCode:"CAP",sampleType:"大型真菌菌盖",sampleStatus:"已采集",sampleLifeStatus:"已入库",originalClass:"独立原始样品",role:"常规样",date:"2027-07-01",people:"甲",season:"湿季",batch:"M02",samplingGroupId:groupId,replicate:2,pairingGroupId:pairId,samplingBodyId:bodyId,pointId,species:"现场记录名称",latin:"Russula cf. testensis",preservation:"现场已登记条件",storage:"冰箱A",reviewStatus:"待审核",notes:"真实备注"}},
    {id:pointId,kind:"point",data:{code:"001",fungalCode:"L1-01",grid:"01",region:"原位记录区域",lat:27.5,lng:117.5,elevation:700,coordSource:"采样方案导入"}},
    {id:groupId,kind:"samplingGroup",data:{code:"GROUP-01"}},
    {id:pairId,kind:"pairingGroup",data:{code:"PAIR-01"}},
    {id:bodyId,kind:"samplingBody",data:{code:"BODY-02",bodyStatus:"已现场确认",lat:27.512345,lng:117.512345,elevation:710}}
  ];
  const before=structuredClone(rows),table=labelExportRows([label(1,{status:"已绑定",sample_id:sampleId})],rows,origin);
  assert.equal(cell(table,"bindingCheck"),"已绑定且样品记录可见");
  assert.equal(cell(table,"sampleCode"),"0000123");assert.equal(cell(table,"replicate"),2);
  assert.equal(cell(table,"samplingGroup"),"GROUP-01");assert.equal(cell(table,"pairingGroup"),"PAIR-01");assert.equal(cell(table,"samplingBody"),"BODY-02");
  assert.equal(cell(table,"pointCode"),"001");assert.equal(cell(table,"pointLat"),27.5);assert.equal(cell(table,"bodyLat"),27.512345);
  assert.equal(typeof cell(table,"pointLat"),"number");assert.equal(typeof cell(table,"bodyLat"),"number");
  assert.equal(cell(table,"pointCoordSource"),"采样方案导入");
  assert.equal(cell(table,"latin"),"Russula cf. testensis");
  assert.ok(table[0][column("pointLat")].includes("非逐样实测"));assert.deepEqual(rows,before);
});
test("unknown coordinates stay blank while explicit valid numeric zero is retained",()=>{
  const sampleId=id(10001),pointId=id(20001),bodyId=id(30001),rows=[
    {id:sampleId,kind:"sample",data:{labelId:id(1),serial:1,pointId,samplingBodyId:bodyId,species:"待核实",date:"待确认"}},
    {id:pointId,kind:"point",data:{lat:0,lng:"117.5",elevation:0}},
    {id:bodyId,kind:"samplingBody",data:{lat:"待核实",lng:NaN,elevation:null}}
  ],table=labelExportRows([label(1,{sample_id:sampleId,status:"已绑定"})],rows,origin);
  assert.equal(cell(table,"pointLat"),0);assert.equal(cell(table,"pointElevation"),0);assert.equal(cell(table,"pointLng"),"");
  assert.equal(cell(table,"bodyLat"),"");assert.equal(cell(table,"bodyLng"),"");assert.equal(cell(table,"bodyElevation"),"");
  assert.equal(cell(table,"species"),"");assert.equal(cell(table,"date"),"");
});
test("missing cached samples and conflicting label associations cannot silently choose another sample",()=>{
  const sampleId=id(10001),bound=label(1,{sample_id:sampleId,status:"已绑定"}),missing=labelExportRows([bound],[],origin);
  assert.equal(cell(missing,"sampleId"),sampleId);assert.equal(cell(missing,"sampleCode"),"");assert.match(cell(missing,"bindingCheck"),/未载入/);
  const rows=[{id:sampleId,kind:"sample",data:{labelId:id(1),serial:1,code:"first"}},{id:id(10002),kind:"sample",data:{labelId:id(1),serial:1,code:"second"}}],conflict=labelExportRows([bound],rows,origin);
  assert.match(cell(conflict,"bindingCheck"),/冲突/);assert.equal(cell(conflict,"sampleCode"),"");assert.equal(cell(conflict,"pointLat"),"");
});
test("duplicate or invalid label identities fail rather than manufacture replacement serials or UUIDs",()=>{
  assert.throws(()=>labelExportRows([label(1),label(1)],[],origin),/重复/);
  assert.throws(()=>labelExportRows([label(1),label(1,{id:id(2)})],[],origin),/重复/);
  assert.throws(()=>labelExportRows([label(1,{id:"bad"})],[],origin),/真实UUID/);
  assert.throws(()=>labelExportRows([label(0)],[],origin),/正整数/);
  assert.throws(()=>labelExportRows([label(1)],[],"javascript:alert(1)"),/HTTP/);
  const table=labelExportRows([label(4001)],[],origin);assert.equal(cell(table,"serial"),"4001");
  assert.equal(labelExportRows([],[],origin).length,1);
});
test("vendored SheetJS exposes real XLSX writers and 4000-row ZIP round-trip preserves string zeros and literal text",()=>{
  assert.equal(typeof XLSX.writeXLSX,"function");assert.equal(typeof XLSX.writeFileXLSX,"function");
  const labels=Array.from({length:4000},(_,i)=>label(i+1)),sampleId=id(10001);
  labels[0]={...labels[0],status:"已绑定",sample_id:sampleId};
  const table=labelExportRows(labels,[{id:sampleId,kind:"sample",data:{labelId:id(1),serial:1,code:"0000123",notes:"=1+1"}}],origin);
  const workbook=XLSX.utils.book_new(),sheet=XLSX.utils.aoa_to_sheet(table);
  for(let row=1;row<table.length;row++){const address=XLSX.utils.encode_cell({r:row,c:0});assert.equal(sheet[address].t,"s");sheet[address].z="@";}
  XLSX.utils.book_append_sheet(workbook,sheet,"标签样品表");
  const bytes=XLSX.writeXLSX(workbook,{bookType:"xlsx",type:"array",compression:true}),signature=new Uint8Array(bytes);
  assert.equal(signature[0],0x50);assert.equal(signature[1],0x4b);
  const recovered=XLSX.read(bytes,{type:"array",cellNF:true}).Sheets["标签样品表"];
  assert.equal(recovered.A2.v,"0001");assert.equal(recovered.A4001.v,"4000");assert.equal(recovered.A2.t,"s");
  assert.equal(recovered[XLSX.utils.encode_cell({r:1,c:column("sampleCode")})].v,"0000123");
  const note=recovered[XLSX.utils.encode_cell({r:1,c:column("notes")})];assert.equal(note.t,"s");assert.equal(note.v,"=1+1");assert.equal(note.f,undefined);
  assert.equal(XLSX.utils.decode_range(recovered["!ref"]).e.r,4000);
});

