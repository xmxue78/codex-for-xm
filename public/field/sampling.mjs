import { UNKNOWN, UUID, known } from "./model.mjs";
import { btn, esc, options } from "./ui.mjs";

export const DEFAULT_SAMPLE_TYPES = [];
export const SAMPLE_TARGET = 3600;
export const POINT_TARGET = 163;
export const TYPES_PER_POINT = 7;
export const REPEATS_PER_TYPE = 3;
export const SAMPLES_PER_POINT = TYPES_PER_POINT * REPEATS_PER_TYPE;
const normalized = value => String(value ?? "").normalize("NFKC").trim().toLowerCase();

export const plannedSeasons = point => point?.data.seasonPlan==="干湿两季"?["干季","湿季"]:["干季"];

function checkedTypes(types) {
  if (!Array.isArray(types) || types.length !== TYPES_PER_POINT) throw new Error("请填写 7 种样品类型。");
  const names=types.map(value=>typeof value==="string"?value.trim():"");
  if (names.some(value=>!known(value) || value.length>60)) throw new Error("每种样品类型须填写名称，最多 60 字。");
  if (new Set(names.map(normalized)).size!==TYPES_PER_POINT) throw new Error("7 种样品类型不能重复。");
  return names;
}

function lockedTypes(point,rows) {
  let names;
  try {names=checkedTypes(point?.data.sampleTypes);} catch {return null;}
  return rows.some(row=>row.kind==="sample" && row.data.pointId===point.id && known(row.data.sampleType) && known(row.data.replicate))?names:null;
}

export function nextSampleNumber(rows) {
  let maximum=0n;
  for (const row of rows) {
    if (row.kind!=="sample") continue;
    const code=normalized(row.data?.code);
    if (/^\d+$/.test(code)) maximum=BigInt(code)>maximum?BigInt(code):maximum;
  }
  if (maximum>=BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("现有数字编号超过可安全自动递增的范围，请先核对编号。");
  return Number(maximum+1n);
}

export function pointSamplingProgress(point,rows) {
  let names=[];
  try { names=checkedTypes(point?.data.sampleTypes || DEFAULT_SAMPLE_TYPES); } catch {}
  const samples=rows.filter(row=>row.kind==="sample" && row.data?.pointId===point?.id);
  const assigned=new Set();
  const seasons=plannedSeasons(point).map(season=>{
    let registered=0,collected=0,missing=0,duplicates=0;
    const types=names.map(name=>({name,slots:Array.from({length:REPEATS_PER_TYPE},(_,index)=>{
      const replicate=index+1;
      const records=samples.filter(row=>row.data.season===season && normalized(row.data.sampleType)===normalized(name) && row.data.replicate===replicate);
      records.forEach(row=>assigned.add(row.id));
      if (records.length) registered++; else missing++;
      if (records.length>1) duplicates++;
      if (records.length===1 && records[0].data.sampleStatus==="已采集") collected++;
      const status=records.length>1?"重复":!records.length?"缺失":records[0].data.sampleStatus==="已采集"?"已采集":records[0].data.sampleStatus==="计划采样"?"计划采样":UNKNOWN;
      return {replicate,records,status};
    })}));
    return {season,types,registered,collected,missing,duplicates,total:SAMPLES_PER_POINT};
  });
  const sum=field=>seasons.reduce((total,item)=>total+item[field],0);
  return {types:seasons[0].types,seasons,registered:sum("registered"),collected:sum("collected"),missing:sum("missing"),duplicates:sum("duplicates"),total:seasons.length*SAMPLES_PER_POINT,hasPlan:names.length===TYPES_PER_POINT,
    unassigned:samples.filter(row=>!assigned.has(row.id)),totalSamples:samples.length};
}

export function makeSamplingSet({point,types,rows,season="干季",date="",people=""}) {
  if (point?.kind!=="point" || !UUID.test(point.id) || !rows.some(row=>row.kind==="point" && row.id===point.id)) throw new Error("请选择已登记的采样位点。");
  const names=checkedTypes(types),locked=lockedTypes(point,rows);
  if (locked && names.some((name,index)=>normalized(name)!==normalized(locked[index]))) throw new Error("该位点已有按类型和重复号登记的样品，干湿两季须沿用原有 7 种类型及顺序；请先核对现有样品后再更正类型。");
  if (!["干季","湿季"].includes(season)) throw new Error("请选择干季或湿季，旧记录的未知季节不会自动归类。");
  if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date)) throw new Error("计划采样日期无效。");
  if (typeof people!=="string" || people.length>300) throw new Error("调查人员最多 300 字。");
  const plan=pointSamplingProgress({...point,data:{...point.data,sampleTypes:names,...(season==="湿季"?{seasonPlan:"干湿两季"}:{})}},rows);
  const progress=plan.seasons.find(item=>item.season===season);
  if (progress.duplicates) throw new Error("该位点同一季节已有相同类型、相同重复号的多份记录，请先核对重复项。");
  let next=nextSampleNumber(rows);
  if (next+progress.missing-1>Number.MAX_SAFE_INTEGER) throw new Error("本批数字编号超过可安全自动递增的范围。");
  const records=[];
  for (const type of progress.types) for (const slot of type.slots) {
    if (slot.records.length) continue;
    records.push({id:crypto.randomUUID(),kind:"sample",selected:true,warnings:[],source:"位点 "+(point.data.code || point.id)+" · "+season+" · 7 类 × 3 重复",
      data:{code:String(next++),pointId:point.id,season,sampleType:type.name,replicate:slot.replicate,sampleStatus:"计划采样",date,people:people.trim(),files:[]}});
  }
  return records;
}

export function samplingSummary(rows) {
  const samples=rows.filter(row=>row.kind==="sample"),points=rows.filter(row=>row.kind==="point");
  const progress=points.map(point=>pointSamplingProgress(point,rows));
  const collected=samples.filter(row=>row.data.sampleStatus==="已采集");
  const wetPointsCount=points.filter(point=>point.data.seasonPlan==="干湿两季").length;
  const dryTarget=POINT_TARGET*SAMPLES_PER_POINT,plannedTotal=dryTarget+wetPointsCount*SAMPLES_PER_POINT;
  return {target:SAMPLE_TARGET,total:samples.length,collected:samples.filter(row=>row.data.sampleStatus==="已采集").length,
    planned:samples.filter(row=>row.data.sampleStatus==="计划采样").length,remaining:Math.max(0,SAMPLE_TARGET-collected.length),
    dryCollected:collected.filter(row=>row.data.season==="干季").length,wetCollected:collected.filter(row=>row.data.season==="湿季").length,
    unknownSeasonCollected:collected.filter(row=>!["干季","湿季"].includes(row.data.season)).length,
    configuredPoints:progress.filter(item=>item.hasPlan).length,completePoints:progress.filter(item=>item.hasPlan && item.collected===item.total && !item.duplicates).length,
    targetPoints:POINT_TARGET,dryTarget,wetPointsCount,plannedTotal,minimumWetPoints:Math.max(0,Math.ceil((SAMPLE_TARGET-dryTarget)/SAMPLES_PER_POINT)),fullSetTarget:plannedTotal};
}

export function createSamplingPlanner({modal,getRows,onSaved,saveSet}) {
  let pointId="",types=[],season="干季",date="",people="",preview=null,message="",busy=false;
  const point=()=>getRows().find(row=>row.kind==="point" && row.id===pointId);
  function choose(id) {
    pointId=id;
    const row=point();
    const template=getRows().find(item=>item.kind==="point" && item.data.sampleTypes?.length===TYPES_PER_POINT);
    const preset=row?.data.sampleTypes || (types.some(Boolean)?types:template?.data.sampleTypes || DEFAULT_SAMPLE_TYPES);
    types=Array.from({length:TYPES_PER_POINT},(_,i)=>preset[i] || "");
    date=known(row?.data.date)?row.data.date:"";
    people=known(row?.data.people)?row.data.people:"";
    preview=null;message="";
  }
  function render() {
    const points=getRows().filter(row=>row.kind==="point");
    const locked=lockedTypes(point(),getRows());
    const input='<label class="field"><span>采样位点</span><select name="pointId" id="sampling-point" required>'+options([["","请选择已登记的位点"],...points.map(row=>[row.id,row.data.code || row.id])],pointId)+'</select></label>'+
      '<label class="field"><span>本次采样季节</span><select name="season">'+options(["干季","湿季"],season)+'</select><small>每次生成所选季节的 21 份；湿季将把该位点纳入干湿两季计划。</small></label>'+
      '<label class="field"><span>计划采样日期（可选）</span><input name="date" type="date" value="'+esc(date)+'"></label>'+
      '<label class="field"><span>调查人员（可选）</span><input name="people" maxlength="300" value="'+esc(people)+'"></label>'+
      types.map((name,index)=>'<label class="field"><span>样品类型 '+(index+1)+'</span><input name="type'+index+'" maxlength="60" required'+(locked?' readonly':'')+' value="'+esc(name)+'" placeholder="填写实际样品类型"></label>').join("")+
      (locked?'<p class="callout full">该位点已有按类型和重复号登记的样品，干湿两季沿用同一套 7 种类型及顺序。如需更正，请先核查现有样品的类型关联。</p>':"");
    const review=preview?'<div class="callout">'+esc(point()?.data.code || "")+' · '+season+' · 7 类 × 3 重复。此次新增 '+preview.length+' 份计划样品'+(preview.length?'，编号 '+preview[0].data.code+'—'+preview.at(-1).data.code:'，本季 21 个位置均已有记录')+'。</div>'+
      '<div class="table-scroll"><table><thead><tr><th>样品类型</th><th>重复 1</th><th>重复 2</th><th>重复 3</th></tr></thead><tbody>'+types.map(name=>'<tr><th>'+esc(name)+'</th>'+Array.from({length:3},(_,i)=>{
        const row=preview.find(row=>row.data.sampleType===name && row.data.replicate===i+1);
        const previous=getRows().find(row=>row.kind==="sample" && row.data.pointId===pointId && row.data.season===season && normalized(row.data.sampleType)===normalized(name) && row.data.replicate===i+1);
        return '<td>'+esc(row?'新编号 '+row.data.code:previous?'保留 '+previous.data.code:'待核实')+'</td>';
      }).join("")+'</tr>').join("")+'</tbody></table></div><p>新建记录状态为“计划采样”，实际采集后再更新为“已采集”。</p>':"";
    modal("位点采样计划 · 7 类 × 3 重复",'<form id="sampling-form"><div class="modal-body"><p>每个编号对应一份样品，编号从 1 开始，沿用当前最大数字编号继续递增。仅补齐所选季节空缺，不覆盖已有记录。</p><p class="fine muted">163 个位点全部采干季，共 3423 份；再选至少 9 个位点采湿季，合计 3612 份，可达至少 3600 份。请填写实际类型名称，未知季节的旧记录须人工核实。</p>'+
      (message?'<p class="form-error" role="alert">'+esc(message)+'</p>':"")+
      (preview?review:'<div class="form-grid">'+input+'</div>')+'</div><div class="modal-foot">'+
      (preview?btn("返回修改","sampling-back",{attrs:{disabled:busy}})+btn("生成 "+preview.length+" 份计划样品","sampling-save",{style:"primary",attrs:{disabled:busy || !preview.length}}):'<button type="submit" class="button primary"'+(!points.length?' disabled':'')+'>核对编号与重复</button>')+'</div></form>',{type:"sampling"});
  }
  document.addEventListener("change",event=>{
    if (event.target.id!=="sampling-point" || busy) return;
    const values=new FormData(event.target.form);
    types=Array.from({length:TYPES_PER_POINT},(_,i)=>String(values.get("type"+i) || ""));
    season=String(values.get("season") || "干季");
    choose(event.target.value);render();
  });
  document.addEventListener("submit",event=>{
    if (event.target.id!=="sampling-form") return;
    event.preventDefault();
    if (busy || preview) return;
    const values=new FormData(event.target);
    pointId=String(values.get("pointId") || "");types=Array.from({length:TYPES_PER_POINT},(_,i)=>String(values.get("type"+i) || ""));
    season=String(values.get("season") || "干季");date=String(values.get("date") || "");people=String(values.get("people") || "");
    try {preview=makeSamplingSet({point:point(),types,rows:getRows(),season,date,people});message="";} catch(error) {message=error.message;}
    render();
  });
  document.addEventListener("click",async event=>{
    const action=event.target.closest('[data-action^="sampling-"]')?.dataset.action;
    if (!action || busy) return;
    if (action==="sampling-back") {preview=null;message="";render();return;}
    if (action!=="sampling-save" || !preview?.length) return;
    busy=true;
    try {
      const current=makeSamplingSet({point:point(),types,rows:getRows(),season,date,people});
      if (JSON.stringify(current.map(row=>row.data))!==JSON.stringify(preview.map(row=>row.data))) {
        preview=current;message="台账已更新，编号或空缺已重新计算，请再次核对后生成。";render();return;
      }
      render();
      const saved=await saveSet({point:point(),types:checkedTypes(types),season,records:preview});
      document.querySelector("#dialog").close();preview=null;onSaved(saved);
    } catch(error) {message=error.name==="QuotaExceededError"?"本机存储空间不足，本批尚未保存。":error.message;render();}
    finally {busy=false;if (preview && document.querySelector("#sampling-form")) render();}
  });
  return {open(id) {types=[];season="干季";choose(id || "");render();}};
}
