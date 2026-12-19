import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { TRAINING_LIBRARY, trainingSopForSample, trainingSopMarkdown, renderTrainingPage, createTrainingController } from "../public/field/training.mjs";
import { TRAINING_SAMPLE_TYPES, validateTrainingData, trainingProgress } from "../public/field/training-schema.mjs";

const record=changes=>({code:"TRN-0001",title:"实际培训记录",sampleType:"RS",sopVersion:"DRAFT-2026-11-28",date:"2026-11-28",people:"调查人员甲",trainingType:"SOP阅读",assessmentStatus:"已自报阅读",selfAcknowledged:true,favorite:false,notes:"",files:[],...changes});
const attachment={id:"00000000-0000-4000-8000-000000000001",name:"考核.pdf",type:"application/pdf",size:20};
test("nine sourced draft SOPs are identical to audited offline seed",async()=>{
  const seed=JSON.parse(await readFile(new URL("../data/training-sources.json",import.meta.url),"utf8"));
  assert.deepEqual(TRAINING_LIBRARY,seed);
  assert.equal(seed.sops.length,9);
  assert.deepEqual(new Set(seed.sops.map(s=>s.sampleType)),new Set(Object.keys(TRAINING_SAMPLE_TYPES)));
  for(const sop of seed.sops){
    assert.equal(sop.status,"draft");
    assert.equal(sop.review.reviewedBy,null);
    assert.equal(sop.review.reviewDate,null);
    assert.equal(sop.review.approvalEvidence,null);
    assert.equal(sop.replicates.count,3);
    assert.ok(sop.steps.length>=3 && sop.referenceIds.length);
    for(const id of sop.referenceIds)assert.ok(seed.sources.some(s=>s.id===id));
    for(const id of sop.videoIds)assert.ok(seed.videos.some(v=>v.id===id));
  }
});
test("unconfirmed project parameters remain null for every type",()=>{
  for(const sop of TRAINING_LIBRARY.sops){
    assert.ok(Object.keys(sop.projectParameters).length>=10);
    assert.ok(Object.values(sop.projectParameters).every(v=>v===null));
    assert.equal(sop.preservation.preservative,null);
    assert.equal(sop.preservation.temperature,null);
    assert.equal(sop.preservation.transport,null);
    assert.equal(sop.quickVideo.url,null);
  }
});
test("external resources have real cited HTTPS origins without invented playback or cache claims",()=>{
  const entries=[...TRAINING_LIBRARY.sources,...TRAINING_LIBRARY.videos];
  for(const entry of entries){const url=new URL(entry.url);assert.equal(url.protocol,"https:");assert.ok(!url.username && !url.password);}
  assert.equal(TRAINING_LIBRARY.videos.length,6);
  assert.equal(TRAINING_LIBRARY.audit.playbackVerified,0);
  for(const video of TRAINING_LIBRARY.videos){
    assert.equal(video.verification,"页面元数据已核对，播放待实测");
    assert.equal(video.offlineCacheAllowed,false);
    assert.ok(TRAINING_LIBRARY.sources.some(s=>s.id===video.sourceId));
    if(video.timestamps)for(const marker of video.timestamps)assert.ok(marker.seconds<video.durationSeconds);
  }
  assert.equal(TRAINING_LIBRARY.videos.find(v=>v.id==="jove-57932").durationSeconds,631);
  assert.ok(TRAINING_LIBRARY.sops.filter(s=>!s.videoIds.length).length>=5);
});
test("draft download preserves evidence and pending status; lookup supports codes and names",()=>{
  for(const sop of TRAINING_LIBRARY.sops){
    assert.equal(trainingSopForSample(sop.sampleType),sop);
    assert.equal(trainingSopForSample(sop.name.replace(/采集$/,"")),sop);
    const text=trainingSopMarkdown(sop);
    assert.match(text,/草案/);assert.match(text,/待确认/);assert.match(text,/参考来源/);assert.ok(text.includes(sop.version));
  }
  assert.equal(trainingSopForSample("不存在的样品类型"),null);
});
test("self reports require an actual explicit acknowledgement and remain nonformal",()=>{
  assert.equal(validateTrainingData(record()).assessmentStatus,"已自报阅读");
  assert.throws(()=>validateTrainingData(record({selfAcknowledged:false})),/主动勾选/);
  assert.throws(()=>validateTrainingData(record({people:""})),/实际人员/);
  assert.throws(()=>validateTrainingData(record({assessmentStatus:"现场考核通过"})),/不对应/);
  assert.throws(()=>validateTrainingData(record({date:"2026-02-30"})),/实际培训日期/);
  assert.throws(()=>validateTrainingData(record({evidenceLink:"javascript:alert(1)"})),/HTTPS/);
  assert.throws(()=>validateTrainingData(record({evidenceLink:"https://user:secret@example.org/proof"})),/凭据/);
});
test("practical assessment requires a named assessor and evidence; files are bounded and stripped of blobs",()=>{
  const practical=record({trainingType:"现场操作考核",assessmentStatus:"现场考核通过",notes:"操作清单与考核结论"});
  assert.throws(()=>validateTrainingData(practical),/具名考核人/);
  assert.throws(()=>validateTrainingData({...practical,assessor:"技术人员甲"}),/考核依据/);
  const clean=validateTrainingData({...practical,assessor:"技术人员甲",files:[{...attachment,blob:"must not enter record"}]});
  assert.deepEqual(clean.files,[attachment]);
  assert.throws(()=>validateTrainingData({...practical,assessor:"甲",files:[{...attachment,size:21*1024*1024}]}),/20MB/);
  assert.throws(()=>validateTrainingData({...practical,assessor:"甲",files:[{...attachment,name:"proof.html",type:"text/html"}]}),/格式/);
});
test("record counters do not turn reading, watching or practice into formal approval",()=>{
  const rows=[
    {kind:"trainingRecord",data:validateTrainingData(record())},
    {kind:"trainingRecord",data:validateTrainingData(record({trainingType:"视频观看",assessmentStatus:"已自报观看"}))},
    {kind:"trainingRecord",data:validateTrainingData(record({trainingType:"知识练习",assessmentStatus:"练习答对",selfAcknowledged:false}))},
    {kind:"sample",data:{}}
  ];
  assert.deepEqual(trainingProgress(rows),{records:3,selfReportedRead:1,selfReportedWatched:1,practiceCorrect:1,practicalPassed:0,needsReview:0,formalSopApprovals:0});
});
test("page escapes stored content and never embeds unverified external playback",()=>{
  const html=renderTrainingPage({rows:[{id:"a",kind:"trainingRecord",data:record({code:"<img src=x onerror=alert(1)>",evidenceLink:"javascript:alert(1)"})}]});
  assert.ok(html.includes("&lt;img"));
  assert.ok(!html.includes('href="javascript:'));
  assert.ok(!html.includes("<iframe"));
  assert.match(html,/元数据|实际播放/);
});
test("opening a SOP performs no save; explicit shared bookmark persists through saveRecord",async()=>{
  const listeners=new Map(),oldDocument=globalThis.document;
  globalThis.document={addEventListener:(name,handler)=>listeners.set(name,handler),removeEventListener:(name)=>listeners.delete(name)};
  const rows=[],saved=[],modals=[];
  try{
    const controller=createTrainingController({modal:(...args)=>modals.push(args),getRows:()=>rows,saveRecord:async row=>{
      const clean=validateTrainingData(row.data);saved.push(row);
      const index=rows.findIndex(r=>r.id===row.id),next={...row,data:clean,revision:row.base+1};
      if(index<0)rows.push(next);else rows[index]=next;
      return next;
    }});
    await controller.handle("training-open","RS");
    assert.equal(modals.length,1);assert.equal(saved.length,0);
    assert.equal(await controller.handle("unrelated-action"),false);
    await controller.handle("training-favorite","RS");
    assert.equal(rows[0].data.favorite,true);
    assert.equal(trainingProgress(rows).selfReportedRead,0);
    await controller.handle("training-favorite","RS");
    assert.equal(rows.length,1);assert.equal(rows[0].data.favorite,false);
    controller.dispose();assert.equal(listeners.size,0);
  }finally{globalThis.document=oldDocument;}
});

