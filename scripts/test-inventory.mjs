import test from "node:test";
import assert from "node:assert/strict";
import { validateInventoryData, validateInventoryCollection, canonicalWellCode, inventoryWells, inventoryLookup, inventorySummary, coldChainDurationHours, inventoryTemperatureNote } from "../public/field/inventory-schema.mjs";
import { renderInventoryPage, createInventoryController } from "../public/field/inventory.mjs";

const uuid=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const sample=(n=1)=>({kind:"sample",id:uuid(n),revision:1,data:{code:"WY-S"+n,serial:n,storage:"原冰箱第二层文字位置"}});
const box=(n=10,rows=9,columns=9)=>({kind:"storageBox",id:uuid(n),revision:1,data:validateInventoryData("storageBox",{code:"BOX-"+n,lab:"实际实验室",freezer:"冰箱A",rack:"第一层",layoutRows:rows,layoutColumns:columns,actualTemperature:null,notes:""})});
const placement=(n=20,sampleId=uuid(1),boxId=uuid(10),wellCode="A01")=>({kind:"inventoryPlacement",id:uuid(n),revision:1,data:validateInventoryData("inventoryPlacement",{sampleId,boxId,wellCode,placementStatus:"在库",quantity:null,unit:"",receivedAt:"2026-11-28T00:00:45.000Z",people:"实际接收人",releasedAt:"",releasedBy:"",releaseReason:"",notes:""})});
const cold=(extra={})=>({sampleId:uuid(1),transferId:"",actualTemperature:null,preservative:"",startedAt:"2026-11-28T01:00:00+08:00",endedAt:"2026-11-28T06:30:00+08:00",transportCondition:"实际运输箱记录",exceptionNotes:"",people:"实际记录人",notes:"",files:[],...extra});
const release=data=>({...data,placementStatus:"已出库",releasedAt:"2026-11-28T03:00:00Z",releasedBy:"实际出库人",releaseReason:"转移至另一实际库位"});

test("actual 81/96/custom layouts generate their true wells; new boxes have no invented layout",()=>{
  assert.equal(inventoryWells(box()).length,81);assert.equal(inventoryWells(box()).at(-1),"I09");
  assert.equal(inventoryWells(box(11,8,12)).length,96);assert.equal(inventoryWells(box(11,8,12)).at(-1),"H12");
  assert.equal(inventoryWells(box(11,27,1)).at(-1),"AA01");
  assert.equal(inventoryWells({layoutRows:null,layoutColumns:null}).length,0);
  assert.throws(()=>validateInventoryData("storageBox",{...box().data,layoutRows:null,layoutColumns:null}),/请选择81孔/);
  assert.throws(()=>validateInventoryData("storageBox",{...box().data,layoutRows:1.5}),/格式或范围/);
  assert.throws(()=>validateInventoryData("storageBox",{...box().data,layoutColumns:33}),/格式或范围/);
  const low=validateInventoryData("storageBox",{...box().data,actualTemperature:-196});assert.equal(low.actualTemperature,-196);
  assert.equal(validateInventoryData("storageBox",box().data).actualTemperature,null);
  assert.throws(()=>validateInventoryData("storageBox",{...box().data,actualTemperature:-301}),/实际温度/);
});

test("canonical well conflicts and active sample conflicts reject duplicate placements",()=>{
  assert.equal(canonicalWellCode(" ａ１ "),"A01");assert.equal(canonicalWellCode("A001"),"A01");assert.throws(()=>canonicalWellCode("A00"),/孔位/);
  const rows=[sample(),sample(2),box(),box(11),placement()];
  assert.throws(()=>validateInventoryCollection("inventoryPlacement",placement(21,uuid(2),uuid(10),"a1").data,rows,{id:uuid(21)}),/孔位已被占用/);
  assert.throws(()=>validateInventoryCollection("inventoryPlacement",placement(21,uuid(1),uuid(11),"A02").data,rows,{id:uuid(21)}),/样品已在其他孔位/);
  assert.throws(()=>validateInventoryCollection("inventoryPlacement",placement(21,uuid(2),uuid(10),"J01").data,rows,{id:uuid(21)}),/超出此冻存盒/);
  assert.throws(()=>validateInventoryCollection("inventoryPlacement",placement(21,uuid(99)).data,rows,{id:uuid(21)}),/不存在/);
  assert.equal(validateInventoryCollection("inventoryPlacement",placement(21,uuid(2),uuid(10),"A02").data,rows,{id:uuid(21)}).wellCode,"A02");
});

test("two-step relocation retains exited history and forbids overwriting original position or receipt",()=>{
  const old=placement(),rows=[sample(),box(),box(11),old];
  for(const change of [{wellCode:"A02"},{boxId:uuid(11)},{sampleId:uuid(2)},{receivedAt:"2026-11-28T01:00:00Z"}])assert.throws(()=>validateInventoryData("inventoryPlacement",{...old.data,...change},old.data),/移库须先出库/);
  const exited=validateInventoryCollection("inventoryPlacement",release(old.data),rows,{id:old.id,previous:old.data});
  rows[3]={...old,revision:2,data:exited};
  const incoming=validateInventoryCollection("inventoryPlacement",placement(21,uuid(1),uuid(11),"A02").data,rows,{id:uuid(21)});rows.push({kind:"inventoryPlacement",id:uuid(21),data:incoming});
  assert.equal(rows.filter(row=>row.kind==="inventoryPlacement").length,2);assert.equal(inventorySummary(rows).registeredSamples,1);assert.equal(rows[3].data.releasedBy,"实际出库人");
  assert.throws(()=>validateInventoryData("inventoryPlacement",{...exited,notes:"覆盖历史"},exited),/历史记录不可覆盖/);
  assert.throws(()=>validateInventoryData("inventoryPlacement",release(old.data)),/先登记实际入库/);
  assert.throws(()=>validateInventoryData("inventoryPlacement",{...release(old.data),releasedAt:"2026-11-27T23:00:00Z"},old.data),/不能早于/);
  assert.throws(()=>validateInventoryData("inventoryPlacement",{...old.data,quantity:0,unit:""}),/须填写单位/);
  assert.equal(validateInventoryData("inventoryPlacement",{...old.data,quantity:0,unit:"g"}).quantity,0);
});

test("box codes remain permanent and occupied wells prevent destructive layout shrink",()=>{
  const original=box(),rows=[sample(),original,placement(20,uuid(1),uuid(10),"I09")];
  assert.throws(()=>validateInventoryData("storageBox",{...original.data,code:"NEW"},original.data),/编号不可覆盖/);
  assert.throws(()=>validateInventoryCollection("storageBox",{...original.data,code:"box-10"},rows,{id:uuid(11)}),/编号已存在/);
  assert.throws(()=>validateInventoryCollection("storageBox",{...original.data,layoutRows:8,layoutColumns:12},rows,{id:original.id,previous:original.data}),/无法容纳已占用孔位/);
});

test("legacy text lookup is visible without inventing a box; inventory never increments physical sample counts",()=>{
  const rows=[sample()];const result=inventoryLookup(rows,"0001");assert.equal(result.length,1);assert.equal(result[0].legacyStorage,"原冰箱第二层文字位置");assert.equal(result[0].placements.length,0);assert.equal(inventoryLookup(rows,"").length,0);
  const before=inventorySummary(rows);rows.push(box(),placement(),{kind:"coldChain",id:uuid(30),data:validateInventoryData("coldChain",cold())});const after=inventorySummary(rows);
  assert.equal(before.sampleRecords,1);assert.equal(before.boxCount,0);assert.equal(after.sampleRecords,1);assert.equal(after.registeredSamples,1);assert.equal(after.occupiedWells,1);
  assert.equal(inventoryLookup(rows,"WY-S1")[0].placements.length,1);
});

test("cold-chain duration uses actual endpoints, supports cryogenic measurements and keeps standards pending",()=>{
  assert.equal(coldChainDurationHours(cold()),5.5);assert.equal(coldChainDurationHours(cold({endedAt:""})),null);assert.equal(coldChainDurationHours(cold({startedAt:""})),null);
  assert.equal(validateInventoryData("coldChain",cold({actualTemperature:-196})).actualTemperature,-196);assert.equal(validateInventoryData("coldChain",cold()).actualTemperature,null);
  assert.throws(()=>validateInventoryData("coldChain",cold({endedAt:"2026-11-28T00:30:00+08:00"})),/不能早于/);
  for(const startedAt of ["2026-02-30T01:00:00Z","2026-11-28T24:00:00Z","2026-11-28T01:00:00","not a date"])assert.throws(()=>validateInventoryData("coldChain",cold({startedAt})),/有效日期时刻/);
  assert.equal(coldChainDurationHours(cold({startedAt:"2026-02-30T01:00:00Z"})),null);
  assert.match(inventoryTemperatureNote({pending:{temperature:null}}),/标准待确认/);assert.match(inventoryTemperatureNote({pending:{temperature:"经批准 SOP 温度要求"}}),/不自动判定合格/);
  assert.throws(()=>validateInventoryData("coldChain",cold({startedAt:"",endedAt:"",transportCondition:""})),/至少登记一项实际/);
});

test("cold-chain relations use real samples/transfers and reject mismatched parents or falsified attachments",()=>{
  const transfer={kind:"transfer",id:uuid(40),data:{sampleId:uuid(1),time:"2026-11-28T00:00:00Z"}},rows=[sample(),sample(2),transfer];
  assert.equal(validateInventoryCollection("coldChain",cold({sampleId:"",transferId:transfer.id}),rows).transferId,transfer.id);
  assert.throws(()=>validateInventoryCollection("coldChain",cold({sampleId:uuid(2),transferId:transfer.id}),rows),/不一致/);
  assert.throws(()=>validateInventoryCollection("coldChain",cold({transferId:uuid(99)}),rows),/不存在/);
  assert.throws(()=>validateInventoryData("coldChain",cold({files:[{id:uuid(60),name:"logger.csv",type:"image/jpeg",size:5}]})),/附件格式/);
});

function browserMock(t) {
  const oldDocument=globalThis.document,oldFormData=globalThis.FormData,listeners=new Map();
  globalThis.document={addEventListener:(name,handler)=>listeners.set(name,handler),removeEventListener:name=>listeners.delete(name)};
  globalThis.FormData=class extends Map {constructor(form){super(Object.entries(form.values));}getAll(key){const value=this.get(key);return value==null?[]:Array.isArray(value)?value:[value];}};
  t.after(()=>{globalThis.document=oldDocument;globalThis.FormData=oldFormData;});return listeners;
}
function form(values) {const error={hidden:true},button={disabled:false},dialog={open:true,close(){this.open=false;}};return {error,dialog,node:{id:"inventory-form",values,querySelector:selector=>selector==="#inventory-error"?error:button,closest:()=>dialog}};}

test("real logger upload persists the original blob and actual timestamps, preserving missing numeric measurements",async t=>{
  const listeners=browserMock(t),rows=[sample()];let saved;
  const controller=createInventoryController({modal:()=>{},getRows:()=>rows,saveRecord:async operation=>{saved=operation;return {kind:operation.kind,id:operation.id,revision:1,data:operation.data};}});
  controller.handle("inventory-cold-sample",uuid(1));
  const file=new File(["time,temperature\n08:00,-82\n"],"actual-logger.csv",{type:"text/csv"}),f=form({sampleId:uuid(1),transferId:"",actualTemperature:"",preservative:"",startedAt:"2026-11-28T08:00",endedAt:"2026-11-28T10:30",people:"实际温度记录人",transportCondition:"实际运输记录",exceptionNotes:"",notes:"",evidence:[file]});
  await listeners.get("submit")({preventDefault(){},target:f.node});assert.equal(f.error.hidden,true,f.error.textContent);assert.equal(f.dialog.open,false);
  assert.equal(saved.files[0].blob,file);assert.equal(saved.data.files[0].type,"text/csv");assert.equal(saved.data.startedAt,"2026-11-28T00:00:00.000Z");assert.equal(coldChainDurationHours(saved.data),2.5);assert.equal(saved.data.actualTemperature,null);assert.equal(saved.data.files.length,1);controller.dispose();assert.equal(listeners.size,0);
});

test("move controller saves actual exit before opening an uncommitted new placement",async t=>{
  const listeners=browserMock(t),rows=[sample(),box(),box(11),placement()],modals=[],saved=[];
  const controller=createInventoryController({modal:(title,html)=>modals.push({title,html}),getRows:()=>rows,saveRecord:async operation=>{saved.push(operation);const index=rows.findIndex(row=>row.kind===operation.kind&&row.id===operation.id),row={kind:operation.kind,id:operation.id,revision:(rows[index]?.revision||0)+1,data:operation.data};if(index>=0)rows[index]=row;else rows.push(row);return row;}});
  controller.handle("inventory-move",uuid(20));
  const f=form({releasedAt:"2026-11-28T12:00",releasedBy:"实际移库人",releaseReason:"实际转移"});await listeners.get("submit")({preventDefault(){},target:f.node});
  assert.equal(f.error.hidden,true,f.error.textContent);assert.equal(saved.length,1);assert.equal(saved[0].data.placementStatus,"已出库");assert.equal(saved[0].data.receivedAt,"2026-11-28T00:00:45.000Z");assert.equal(modals.length,2);assert.match(modals[1].html,/选择实际冻存盒/);assert.match(modals[1].html,/name="receivedAt"[^>]*value=""/);assert.equal(inventorySummary(rows).registeredSamples,0);assert.equal(inventorySummary(rows).placements.length,1);controller.dispose();
});

test("actual box grid exposes exact occupied and ledger-empty wells and escapes user-entered names",t=>{
  const listeners=browserMock(t),b=box(),s=sample();b.data.code='<img src=x onerror="bad">';const rows=[s,b,placement()];let html="";
  const controller=createInventoryController({modal:(title,body)=>{html=body;},getRows:()=>rows,saveRecord:()=>{}});controller.handle("inventory-box",b.id);
  assert.match(html,/I09 台账空位/);assert.match(html,/流水 0001/);assert.ok(html.includes("&lt;img"));assert.ok(!html.includes('<img src=x'));
  const page=renderInventoryPage({rows,filters:{q:"0001"}});assert.match(page,/原样品保存位置文字/);assert.match(page,/保存温度标准待确认/);assert.match(page,/不改变采样或验收数量/);controller.dispose();assert.equal(listeners.size,0);
});
