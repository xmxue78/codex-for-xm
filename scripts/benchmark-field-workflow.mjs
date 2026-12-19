// Synthetic in-memory records only. Never initializes storage or calls the API.
import {writeFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";
import {resolve} from "node:path";
import {PLANNED_POINTS} from "../public/field/planned-points.mjs";

const baseline=process.argv[2],output=process.argv[3];
if(!baseline)throw Error("Pass the extracted v34 checkout root.");
const roots={v34:resolve(baseline,"public/field"),v35:resolve("public/field")};
const row=(kind,data)=>({kind,id:crypto.randomUUID(),revision:1,data});
const rows=structuredClone(PLANNED_POINTS),events=[];let serial=1;
for(const point of rows.slice()){
  const event=row("samplingEvent",{code:"EVENT-SYNTHETIC-"+point.data.code,pointId:point.id,startedAt:"2026-08-20T08:00:00Z",eventStatus:"进行中",habitat:"常绿阔叶林",files:[]});
  rows.push(event);events.push(event);
}
for(let n=0;n<1200;n++){
  const event=events[n%events.length],type=["RS","BS","LF","BK","RK","RKS","DW","FSC"][Math.floor(n/events.length)],name={RS:"根际土",BS:"非根际土",LF:"植物叶片",BK:"树皮",RK:"岩石表面",RKS:"岩石周边土壤",DW:"腐木",FSC:"着生基质对照"}[type];
  const group=row("samplingGroup",{code:"SG-SYNTHETIC-"+n,pointId:event.data.pointId,eventId:event.id,sampleTypeCode:type,sampleType:name,targetReplicates:3,date:"2026-08-20",depthCm:10,substrate:"合成测试基质",groupStatus:"进行中",files:[]});rows.push(group);
  for(let replicate=1;replicate<=3;replicate++){
    const slot=row("samplingSlot",{...group.data,code:"SLOT-SYNTHETIC-"+serial,samplingGroupId:group.id,replicate,slotStatus:"待采样"});
    const sample=row("sample",{...slot.data,code:String(serial).padStart(4,"0"),serial,numberingMode:"manual-3600",samplingSlotId:slot.id,sampleStatus:"已采集",sampleLifeStatus:"已采集",originalClass:"独立原始样品",independenceBasis:"合成测试独立来源",season:"干季",role:"常规样"});rows.push(slot,sample);serial++;
  }
}
const draft={pointChoice:events[0].data.pointId,eventId:events[0].id,groupId:rows.find(r=>r.kind==="samplingGroup").id,entries:{}};
const ctx={rows,quick:draft,weatherCache:{},weatherCacheRevision:0,progressUI:{pageSize:50,selected:[]},filters:{},queue:[],page:0,find:(kind,id)=>rows.find(r=>r.kind===kind&&r.id===id)};
const round=n=>Math.round(n*1000)/1000;
function measure(fn){const times=[];for(let n=0;n<25;n++){const start=performance.now();fn();times.push(performance.now()-start);}times.sort((a,b)=>a-b);return {medianMs:round(times[12]),p95Ms:round(times[23])};}
const results={fixture:{points:163,samples:3600,groups:1200,records:rows.length,usesFormalDatabase:false},method:"Node performance.now; same synthetic immutable snapshot, 25 runs; median and p95 are computation only, not iPhone/Safari latency.",versions:{}};
for(const [version,root]of Object.entries(roots)){
  const progress=await import(pathToFileURL(root+"/core-progress.mjs")),quick=await import(pathToFileURL(root+"/quick-sampling.mjs")),index=await import(pathToFileURL(root+"/quick-index.mjs"));
  const coldStart=performance.now();const summary=progress.samplingReminderSummary(rows,ctx.weatherCache,0);const coldSummaryMs=round(performance.now()-coldStart);
  const quickHtml=quick.renderQuickSamplingPage(ctx),progressHtml=progress.renderSamplingProgress(ctx);
  results.versions[version]={coldSummaryMs,warmSummary:measure(()=>progress.samplingReminderSummary(rows,ctx.weatherCache,0)),quickRender:measure(()=>quick.renderQuickSamplingPage(ctx)),progressRender:measure(()=>progress.renderSamplingProgress(ctx)),slotValidation:measure(()=>index.slotReport(rows,draft)),actual:index.quickTotals(rows).actual,points:summary.total,quickHtmlBytes:Buffer.byteLength(quickHtml),progressHtmlBytes:Buffer.byteLength(progressHtml)};
}
const text=JSON.stringify(results,null,2);if(output)await writeFile(output,text+"\n");console.log(text);
