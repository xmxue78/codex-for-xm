import test from "node:test";
import assert from "node:assert/strict";
import { freshProjectParameters, DEFAULT_PROJECT_PARAMETERS, validateProjectParameterData, outstandingProjectParameters, currentProjectParameter } from "../public/field/project-parameters-schema.mjs";
import { renderParameterPage, createParameterController } from "../public/field/project-parameters.mjs";

const draft = () => validateProjectParameterData({code:"PARAM-001",parameterStatus:"draft",parameters:freshProjectParameters()});
const publish = () => validateProjectParameterData({...draft(),parameterStatus:"published",approvedBy:"项目审核人员",publishedDate:"2026-11-28",reason:"依据项目最新正式任务登记，未确定标准继续留空"});

test("formal rules and genuinely unknown parameters stay distinct",()=>{
  const data=draft(),p=data.parameters;
  assert.equal(p.standardLibrary.speciesLimit,400);assert.equal(p.standardLibrary.sameFruitingBody,true);assert.equal(p.standardLibrary.lichensIncluded,true);
  assert.equal(p.monitoring.totalVisits,208);assert.equal(p.microbes.sampleTypes.length,9);assert.equal(p.microbes.quotas,null);assert.equal(p.microbes.pairedSets,3);assert.equal(p.microbes.samplesPerPairedGroup,9);
  assert.equal(outstandingProjectParameters(p).length,Object.keys(p.pending).length);
  p.pending.temperature="土壤：经审核SOP规定的温度及单位";
  assert.equal(DEFAULT_PROJECT_PARAMETERS.pending.temperature,null);
  assert.equal(draft().parameters.pending.temperature,null);
});

test("publication needs named review, real date and evidence but keeps unknown standards null",()=>{
  assert.throws(()=>validateProjectParameterData({...draft(),parameterStatus:"published"}),/具名审核人/);
  assert.throws(()=>validateProjectParameterData({...publish(),publishedDate:"2026-02-30"}),/有效发布日期/);
  assert.throws(()=>validateProjectParameterData({...publish(),approvedBy:"待确认"}),/具名审核人/);
  assert.equal(publish().parameters.pending.sequencing,null);
});

test("published versions cannot be edited, reverted or silently receive new criteria",()=>{
  const prior=publish();
  assert.deepEqual(validateProjectParameterData(prior,prior),prior);
  assert.throws(()=>validateProjectParameterData({...prior,reason:"覆盖旧依据"},prior),/不可修改/);
  assert.throws(()=>validateProjectParameterData({...prior,parameterStatus:"draft"},prior),/不可修改/);
  const next=structuredClone(prior);next.parameters.pending.acceptanceCriteria="新标准";
  assert.throws(()=>validateProjectParameterData(next,prior),/不可修改/);
  const copy={...next,code:"PARAM-002",parameterStatus:"draft",approvedBy:"",publishedDate:"",reason:"新版本待审核",sourceVersionId:"b29ba1c3-9793-4034-99fd-cb2a933f7a7d"};
  assert.equal(validateProjectParameterData(copy).parameters.pending.acceptanceCriteria,"新标准");
  assert.equal(prior.parameters.pending.acceptanceCriteria,null);
});

test("archive retains original publication evidence and requires its own audit details",()=>{
  const prior=publish(),next={...prior,parameterStatus:"archived",archivedBy:"参数管理人员",archivedDate:"2026-11-28",archiveReason:"后续版本已发布"};
  assert.throws(()=>validateProjectParameterData({...prior,parameterStatus:"archived"},prior),/归档人/);
  assert.throws(()=>validateProjectParameterData(next),/仅已发布版本/);
  const archived=validateProjectParameterData(next,prior);
  assert.equal(archived.reason,prior.reason);assert.equal(archived.approvedBy,prior.approvedBy);
  assert.deepEqual(validateProjectParameterData(archived,archived),archived);
  assert.throws(()=>validateProjectParameterData({...archived,archiveReason:"更改历史"},archived),/已归档版本不可修改/);
});

test("unknown configuration keys and changed official targets fail validation",()=>{
  for (const change of [p=>p.standardLibrary.photosPerSpecies=5,p=>p.microbes.quotas={},p=>p.monitoring.pointCount=163,p=>p.pending.unknown="x",p=>p.pending.temperature=4]) {
    const data=draft();change(data.parameters);assert.throws(()=>validateProjectParameterData(data));
  }
  assert.throws(()=>validateProjectParameterData({...draft(),parameters:"{}"}),/结构化对象/);
});

test("current version ignores drafts and archived versions; page escapes review text",()=>{
  const rows=[{kind:"projectParameter",id:"a",updatedAt:"2026-11-27",data:publish()},{kind:"projectParameter",id:"b",updatedAt:"2026-11-28",data:{...publish(),code:"PARAM-002",parameterStatus:"draft"}},{kind:"projectParameter",id:"c",data:{...publish(),code:"PARAM-003",parameterStatus:"archived"}}];
  assert.equal(currentProjectParameter(rows).id,"a");
  const page=renderParameterPage({rows:[{...rows[0],data:{...rows[0].data,approvedBy:'<img src=x onerror="bad">'}}]});
  assert.ok(page.includes("&lt;img"));assert.ok(!page.includes('<img src=x'));
  assert.ok(page.includes("CAP／STI／MYC"));assert.ok(renderParameterPage({rows:[]}).includes("尚未登记发布版本"));
});

test("controller persists draft, reviewed publication, copy and archive through the record callback",async t=>{
  const oldDocument=globalThis.document,oldFormData=globalThis.FormData,listeners=new Map(),rows=[];
  globalThis.document={addEventListener:(name,handler)=>listeners.set(name,handler),removeEventListener:name=>listeners.delete(name)};
  globalThis.FormData=class extends Map { constructor(form) {super(Object.entries(form.values));} };
  t.after(()=>{globalThis.document=oldDocument;globalThis.FormData=oldFormData;});
  let savedCount=0;
  const controller=createParameterController({modal:()=>{},getRows:()=>rows,saveRecord:async operation=>{
    const prior=rows.find(row=>row.id===operation.id);
    assert.equal(operation.base,prior?.revision||0);
    const row={kind:operation.kind,id:operation.id,revision:operation.base+1,data:validateProjectParameterData(operation.data,prior?.data)};
    if (prior) rows.splice(rows.indexOf(prior),1,row);else rows.push(row);
    return row;
  },onSaved:()=>savedCount++});
  async function submit(values) {
    const error={hidden:true},button={disabled:false},dialog={open:true,close(){this.open=false;}};
    await listeners.get("submit")({preventDefault(){},target:{id:"parameter-form",values,querySelector:selector=>selector==="#parameter-error"?error:button,closest:()=>dialog}});
    assert.equal(error.hidden,true,error.textContent);assert.equal(button.disabled,false);assert.equal(dialog.open,false);
  }
  assert.equal(controller.handle("other-action"),false);
  controller.handle("parameter-new");
  await submit({code:"PARAM-001",reason:"建立草稿","pending-temperature":"按类型引用正式SOP，待进一步核查"});
  const originalId=rows[0].id;
  controller.handle("parameter-publish",originalId);
  await submit({code:"PARAM-001",reason:"具名审核发布",approvedBy:"项目参数审核员",publishedDate:"2026-11-28"});
  assert.equal(rows[0].data.parameterStatus,"published");
  assert.throws(()=>controller.handle("parameter-edit",originalId),/请复制已发布版本/);
  controller.handle("parameter-copy",originalId);
  await submit({code:"PARAM-002",reason:"补充新版本","pending-temperature":"新SOP所列温度"});
  assert.equal(rows[1].data.sourceVersionId,originalId);assert.equal(rows[1].data.approvedBy,"");
  assert.equal(rows[0].data.parameters.pending.temperature,null);
  controller.handle("parameter-archive",originalId);
  await submit({archivedBy:"项目参数管理员",archivedDate:"2026-11-28",archiveReason:"原版保留历史关联"});
  assert.equal(rows[0].data.parameterStatus,"archived");assert.equal(rows[0].data.reason,"具名审核发布");
  assert.equal(savedCount,4);controller.dispose();assert.equal(listeners.has("submit"),false);
});
