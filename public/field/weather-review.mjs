import {wxLinkFor,wxResolveContext} from "./weather-core.mjs";
import {wxCompareStation} from "./weather-data.mjs";
import {currentFieldRows} from "./plan.mjs";

export function weatherRequestState(request,ctx){
  const entry=ctx.weatherCache?.[request.data.cacheKey],dataset=entry?.dataset;
  const queued=ctx.queue?.some(q=>q.kind==="weatherRequest"&&q.id===request.id);
  const complete=dataset?.summary?.overall===1;
  const phase=queued?"待上传":entry?.job?.last_error?"失败待重试":complete&&dataset.status==="完整"?"已完成":dataset?.status==="临时数据"?"临时数据":dataset?"待补全":"待获取";
  return {request,entry,dataset,phase,fieldStatus:phase==="已完成"?"已完成":phase==="临时数据"?"已登记待核":phase==="待上传"?"草稿":"待补",complete,error:entry?.job?.last_error||"",available:!!dataset};
}
export function weatherTaskRows(ctx,{requestIds,pointIds}={}){
  const requests=currentFieldRows(ctx.rows).filter(r=>r.kind==="weatherRequest"),ids=requestIds?new Set(requestIds):null,points=pointIds?new Set(pointIds):null;
  const labels=new Map(ctx.rows.filter(r=>r.kind==="point").map(r=>[r.id,r.data.code]));
  return requests.filter(r=>(!ids||ids.has(r.id))&&(!points||points.has(r.data.pointId))).map(r=>weatherRequestState(r,ctx)).sort((a,b)=>String(labels.get(a.request.data.pointId)||"").localeCompare(String(labels.get(b.request.data.pointId)||""),"zh-CN",{numeric:true})||b.request.data.date.localeCompare(a.request.data.date));
}
export function weatherPointState(point,pointRows,cache={}){
  const rows=[point,...pointRows],samples=pointRows.filter(r=>r.kind==="sample"&&!['作废','不适用'].includes(r.data.sampleLifeStatus)&&(r.data.sampleStatus==="已采集"||['已采集','已入库','审核合格'].includes(r.data.sampleLifeStatus)));
  const contexts=samples.length?samples:pointRows.filter(r=>r.kind==="samplingEvent");
  const ids=new Set(),dates=new Set();let missing=0,overrides=0;
  for(const row of contexts){const context=wxResolveContext(rows,row.kind,row.id);if(context?.date)dates.add(context.date);const link=wxLinkFor(rows,row.kind,row.id);if(!link){missing++;continue;}ids.add(link.data.requestId);const request=pointRows.find(r=>r.kind==="weatherRequest"&&r.id===link.data.requestId);if(request&&context&&(request.data.date!==context.date||request.data.lat!==context.lat||request.data.lng!==context.lng||request.data.elevation!==context.elevation))overrides++;}
  const requests=pointRows.filter(r=>r.kind==="weatherRequest"&&ids.has(r.id)),tasks=requests.map(r=>weatherRequestState(r,{weatherCache:cache}));
  const complete=tasks.filter(r=>r.phase==="已完成").length,pending=missing+overrides+tasks.filter(r=>r.phase!=="已完成").length;
  return {requestIds:[...ids],dates:[...dates].sort(),actualDate:[...dates].sort().at(-1)||"",total:contexts.length,complete,pending,verified:contexts.length>0&&!pending&&tasks.length>0,error:tasks.some(r=>r.error),label:!contexts.length?"暂无实际记录":missing?"关联待补":overrides?"日期／坐标覆盖待核":tasks.some(r=>r.phase==="失败待重试")?"失败待重试":tasks.some(r=>r.phase==="临时数据")?"临时数据待核":pending?"待补全":"已完成"};
}
export function weatherComparisonRows(ctx,{pointIds,requestIds}={}){
  const tasks=weatherTaskRows(ctx,{pointIds,requestIds}),stations=ctx.rows.filter(r=>r.kind==="weatherStation"),rows=[];
  for(const task of tasks){if(!task.dataset)continue;const point=ctx.rows.find(r=>r.kind==="point"&&r.id===task.request.data.pointId);
    for(const station of stations.filter(s=>s.data.pointId===task.request.data.pointId))for(const comparison of wxCompareStation(task.dataset,station))rows.push({采样点编号:point?.data.code||"",采样点ID:task.request.data.pointId,采样日期_北京时间:task.request.data.date,经度_WGS84:task.request.data.lng,纬度_WGS84:task.request.data.lat,土层:task.request.data.soilLayer,网格数据状态:task.dataset.status,气象版本:task.dataset.version,气象站记录ID:station.id,...comparison});
  }
  return rows;
}
