import {quickManualCode} from "./quick-sampling-schema.mjs";
import {fieldNumberCode} from "./numbering.mjs";
// A snapshot is immutable until storage emits an update. Never keep mutable
// draft values or a second copy of the ledger in this index.
const cache=new WeakMap();
function append(map,k,v){if(k){if(!map.has(k))map.set(k,[]);map.get(k).push(v)}}
export const activeSample=r=>r.kind==="sample"&&!["作废","不适用"].includes(r.data.sampleLifeStatus);
export const collected=r=>activeSample(r)&&(r.data.sampleStatus==="已采集"||["已采集","已入库","审核合格"].includes(r.data.sampleLifeStatus));
export const blank=r=>r.data.role==="空白对照"||r.data.originalClass==="空白对照";
export function quickIndex(rows) {
 const prior=cache.get(rows); if(prior&&prior.n===rows.length)return prior;
 const i={n:rows.length,point:new Map(),event:new Map(),kind:new Map(),group:new Map(),byKey:new Map(),slots:new Map(),sample:new Map(),code:new Map(),plans:new Map()};
 for(const r of rows) {
   const d=r.data;
   append(i.kind,r.kind,r);append(i.point,d.pointId,r);append(i.event,d.eventId,r);
   i.byKey.set(r.kind+":"+r.id,r);
   if(r.kind==="point")append(i.plans,String(d.plannedId||"").trim().toLowerCase(),r);
   if(d.samplingGroupId)append(i.group,d.samplingGroupId,r);
   if(d.pairingGroupId)append(i.group,d.pairingGroupId,r);
   if(r.kind==="samplingSlot"){
     append(i.slots,d.samplingGroupId,r);
     if(d.pairingGroupId)append(i.slots,d.pairingGroupId,r);
   }
   if(r.kind==="sample"){
     append(i.code,quickManualCode(d.code),r);
     if(activeSample(r)&&d.samplingSlotId)i.sample.set(d.samplingSlotId,r);
   }
 }
 cache.set(rows,i);return i;
}
export function slotReport(rows,draft) {
 const ix=quickIndex(rows),event=ix.byKey.get("samplingEvent:"+draft.eventId),errors=new Map(),groups=new Map(),seen=new Map(),slots=[];
 const reserved=new Set(Object.values(draft.visits||{}).flatMap(v=>Object.values(v.entries||{})).map(fieldNumberCode).filter(Boolean));
 let filled=0,missing=0,saved=0;
 for(const s of ix.event.get(event?.id)||[]){
   const d=s.data;
   if(s.kind!=="samplingSlot"||d.slotStatus==="作废"||d.pointId!==event.data.pointId)continue;
   const gid=d.pairingGroupId||d.samplingGroupId;
   if(!groups.has(gid))groups.set(gid,{total:0,done:0,bad:0});
   const g=groups.get(gid);g.total++;
   const raw=String(draft.entries?.[s.id]??"").trim(),prior=ix.sample.get(s.id);
   if(prior){
     if(collected(prior)){
       saved++;if(blank(prior)){missing++;g.blanks=(g.blanks||0)+1}else g.done++;
       const a=prior.data,season=a.season||"待核实";
       if((a.eventId&&a.eventId!==d.eventId)||a.pointId!==d.pointId||
         (a.samplingGroupId&&a.samplingGroupId!==d.samplingGroupId)||
         (a.replicate&&a.replicate!==d.replicate)||(g.season&&g.season!==season))g.mixed=true;
       g.season=season;
     } else missing++;
     if(raw&&fieldNumberCode(raw)!==quickManualCode(prior.data.code))errors.set(s.id,"该位置已有记录，请核对原编号。");
     continue;
   }
   slots.push(s);
   if(!raw){missing++;continue}
   const code=fieldNumberCode(raw);
   if(!code)errors.set(s.id,"请输入数字尾号为1–3600的编号，可保留字母前缀。");
   else if(ix.code.has(code))errors.set(s.id,"编号已存在："+code+" 已在台账中使用。");
   else if(reserved.has(code))errors.set(s.id,"编号 "+code+" 已在另一访问的本机草稿中使用。");
   else if(seen.has(code)){errors.set(s.id,"本页重号 "+code+"，请核对。");errors.set(seen.get(code),"本页重号 "+code+"，请核对。")}
   else seen.set(code,s.id);
   filled++;g.done++;
 }
 for(const id of errors.keys()){
  const d=ix.byKey.get("samplingSlot:"+id)?.data;
  const g=groups.get(d?.pairingGroupId||d?.samplingGroupId);if(g){g.bad++;g.done=Math.max(0,g.done-1)}
 }
 for(const g of groups.values())if(g.mixed)g.done=0;
 return {groups,slots,filled,missing,saved,errors};
}
export function quickTotals(rows){
 const ix=quickIndex(rows);if(ix.totals)return ix.totals;
 const samples=(ix.kind.get("sample")||[]).filter(collected);
 const active=samples.filter(s=>!blank(s)&&s.data.originalClass==="独立原始样品");
 const events=ix.kind.get("samplingEvent")||[];
 return ix.totals={independent:active.length,target:3600,blanks:samples.filter(blank).length,dualOmics:samples.filter(r=>r.data.dualOmicsPlan==="双宏").length,dualOmicsTarget:360,events:events.length,openEvents:events.filter(r=>r.data.eventStatus==="进行中").length,actual:samples.length,pendingSlots:(ix.kind.get("samplingSlot")||[]).filter(s=>s.data.slotStatus!=="作废"&&!collectedSafe(ix.sample.get(s.id))).length,photos:(ix.kind.get("fieldPhoto")||[]).length,gpsMissing:samples.filter(s=>!s.data.gpsWaypointId&&!ix.byKey.get("samplingEvent:"+s.data.eventId)?.data.gpsWaypointId).length};
}
const collectedSafe=s=>!!s&&collected(s);
