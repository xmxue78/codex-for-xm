import { parseDelimited } from "./import-data.mjs";
import { monitoringMatrix, monitoringComparison } from "./monitoring.mjs";
import { btn, badge, esc, options, table, valuesList, csv, download, today } from "./ui.mjs";
import { ANALYSIS_VERSION, ANALYSIS_LIMITS, validateAnalysisData } from "./ecology-analysis-schema.mjs";
export { ANALYSIS_VERSION, validateAnalysisData } from "./ecology-analysis-schema.mjs";

const ecologyNormalize=value=>String(value??"").normalize("NFKC").trim().toLowerCase();
const ecologyValidDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(value) && !isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;
function ecologyVector(values) {
  if(!Array.isArray(values) || values.some(v=>v!==null && (typeof v!=="number" || !Number.isFinite(v) || v<0 || v>1e12)))throw new Error("丰度须为非负有限数值或null，不能把缺失当0。");
  return values;
}
export function ecologyAlpha(values,{presence=values.map(v=>v===null?null:v>0?1:0),available=true,taxonomyComplete=true}={}) {
  ecologyVector(values);
  if(!Array.isArray(presence) || presence.length!==values.length || presence.some(v=>![null,0,1].includes(v)))throw new Error("出现向量格式无效。");
  const missing=values.filter(v=>v===null).length,presenceMissing=presence.filter(v=>v===null).length,observedRichness=presence.filter(v=>v===1).length;
  const complete=available && taxonomyComplete && !missing,richness=available && taxonomyComplete && !presenceMissing?observedRichness:null;
  const total=complete?values.reduce((sum,v)=>sum+v,0):null;
  let shannon=null,simpson=null,pielou=null;
  if(total>0){const proportions=values.filter(v=>v>0).map(v=>v/total);shannon=-proportions.reduce((sum,p)=>sum+p*Math.log(p),0);simpson=1-proportions.reduce((sum,p)=>sum+p*p,0);if(richness>1)pielou=shannon/Math.log(richness);}
  return {available,richness,observedRichness:available?observedRichness:null,total,shannon,simpson,pielou,missingAbundance:missing,missingPresence:presenceMissing,completeAbundance:complete,empty:complete && total===0};
}
export function jaccardSimilarity(left,right) {
  if(!Array.isArray(left) || !Array.isArray(right) || left.length!==right.length || [...left,...right].some(v=>![null,0,1].includes(v)))throw new Error("Jaccard要求同维度出现/缺失向量。");
  if([...left,...right].includes(null))return null;
  let shared=0,union=0;
  for(let i=0;i<left.length;i++){if(left[i] || right[i])union++;if(left[i] && right[i])shared++;}
  return union?shared/union:null;
}
export function brayCurtisDissimilarity(left,right) {
  ecologyVector(left);ecologyVector(right);if(left.length!==right.length)throw new Error("Bray-Curtis矩阵维度不一致。");
  if([...left,...right].includes(null))return null;
  let difference=0,total=0;
  for(let i=0;i<left.length;i++){difference+=Math.abs(left[i]-right[i]);total+=left[i]+right[i];}
  return total?difference/total:null;
}
function ecologyCheckMatrix(matrix) {
  if(!matrix || !Array.isArray(matrix.taxa) || !Array.isArray(matrix.units) || matrix.units.length>ANALYSIS_LIMITS.rows || matrix.taxa.length>ANALYSIS_LIMITS.taxa || matrix.units.length*matrix.taxa.length>ANALYSIS_LIMITS.cells)throw new Error("矩阵格式或容量无效，请分范围分析。");
  if(new Set(matrix.units.map(u=>u.id)).size!==matrix.units.length || new Set(matrix.taxa.map(t=>t.id)).size!==matrix.taxa.length)throw new Error("矩阵样品或分类单元标识重复。");
  for(const unit of matrix.units){ecologyVector(unit.counts);if(unit.counts.length!==matrix.taxa.length || unit.presence?.length!==matrix.taxa.length || unit.presence.some(v=>![null,0,1].includes(v)))throw new Error("实际矩阵维度或出现值无效。");}
  return matrix;
}
function ecologyFilters(raw={}) {
  const filters={pointId:String(raw.pointId||""),visitNumber:String(raw.visitNumber||""),from:String(raw.from||""),to:String(raw.to||""),reviewedOnly:raw.reviewedOnly===true};
  if(filters.visitNumber && !["1","2","3","4"].includes(filters.visitNumber))throw new Error("监测次序只支持1至4。");
  if(filters.from && !ecologyValidDate(filters.from) || filters.to && !ecologyValidDate(filters.to) || filters.from && filters.to && filters.from>filters.to)throw new Error("实际日期筛选无效。");
  return filters;
}
export function ecologyMonitoringMatrix(rows,rawFilters={}) {
  const filters=ecologyFilters(rawFilters),base=monitoringMatrix(rows),selected=[],taxa=new Map(),sourceIds=new Set(),sourceRevision=row=>row.kind+":"+row.id+"@"+(row.revision||0);
  for(const entry of base.matrix){
    if(filters.pointId && entry.point.id!==filters.pointId)continue;
    const comparison=monitoringComparison(entry.point.id,rows);
    for(const slot of entry.slots){
      if(filters.visitNumber && slot.visitNumber!==Number(filters.visitNumber))continue;
      const visit=slot.visit,d=visit?.data||{};
      if(filters.from && (!ecologyValidDate(d.date)||d.date<filters.from) || filters.to && (!ecologyValidDate(d.date)||d.date>filters.to))continue;
      if(filters.reviewedOnly && d.monitoringStatus!=="已审核")continue;
      const available=slot.surveyed && !slot.inconsistent && !slot.duplicate;
      const complete=available && !slot.unidentified && (slot.observationCount>0 || d.monitoringStatus==="已监测未检出");
      const cells=new Map(comparison.items.map(t=>[t.key,t.cells[slot.visitNumber-1]]));
      if(available)for(const taxon of comparison.items){const cell=cells.get(taxon.key);if(cell.count>0 || /^已记录/.test(cell.state))taxa.set(taxon.key,{id:taxon.key,label:taxon.label,latin:taxon.latin});}
      selected.push({entry,slot,visit,d,available,complete,cells});
      sourceIds.add(sourceRevision(entry.point));if(visit)sourceIds.add(sourceRevision(visit));for(const observation of slot.observations||[])sourceIds.add(sourceRevision(observation));
    }
  }
  const features=[...taxa.values()].sort((a,b)=>a.id.localeCompare(b.id)),units=selected.map(({entry,slot,visit,d,available,complete,cells})=>{
    const counts=[],presence=[];
    for(const taxon of features){
      const cell=cells.get(taxon.id);
      if(!available){counts.push(null);presence.push(null);}
      else if(cell){counts.push(cell.count);presence.push(cell.count===null?/^已记录/.test(cell.state)?1:null:cell.count>0?1:0);}
      else{counts.push(complete?0:null);presence.push(complete?0:null);}
    }
    return {id:visit?.id||entry.point.id+":M"+slot.visitNumber,label:d.code||entry.point.data.fungalCode+"-M0"+slot.visitNumber,pointId:entry.point.id,pointLabel:entry.point.data.fungalCode,visitNumber:slot.visitNumber,date:d.date||null,status:slot.duplicate?"重复任务待核对":slot.status,available,taxonomyComplete:complete,estimated:slot.estimated,unidentified:slot.unidentified||0,surveyArea:d.surveyArea??null,startedAt:d.startedAt||null,endedAt:d.endedAt||null,boundaryStatus:d.monitoringBoundaryStatus||null,counts,presence};
  });
  return ecologyCheckMatrix({source:"monitoring",label:"固定真菌监测记录",taxa:features,units,filters,sourceIds:[...sourceIds],warnings:base.warnings,notes:["仅纳入人工状态为已确认的物种标签；未定记录不被强行并种。","0仅用于已开展、信息充分的本次未检出；未监测/记录不全/未定种可能影响的缺失保留null。","保留52位点×4次结构及估算标记，不做调查强度或检出概率校正。"]});
}
export function parseEcologyCountMatrix(text,{knownSamples=[]}={}) {
  if(typeof text!=="string" || text.length>4*1024*1024)throw new Error("CSV/TSV输入过大或无效。");
  const parsed=parseDelimited(text);if(parsed.length<2)throw new Error("矩阵至少需要表头和一行实际数据；空模板不产生结果。");
  const headers=parsed[0].cells.map(c=>c.normalize("NFKC").trim()),normalized=headers.map(ecologyNormalize);
  if(!["sample_id","样品编号"].includes(normalized[0]))throw new Error("首列须为sample_id或样品编号；其余为point_id、visit、date（可选）及分类单元丰度列。");
  if(headers.some(h=>!h) || new Set(normalized).size!==headers.length)throw new Error("表头有空白或重复列，不能自动合并。");
  const metadata=new Set(["point_id","visit","date"]),featureColumns=headers.map((label,index)=>({label,index})).filter(v=>v.index>0 && !metadata.has(normalized[v.index]));
  if(!featureColumns.length)throw new Error("没有分类单元丰度列。");
  const known=new Map();for(const row of knownSamples){for(const key of new Set([row.id,row.data?.code].filter(Boolean).map(ecologyNormalize))){if(!known.has(key))known.set(key,[]);known.get(key).push(row);}}
  const ids=new Set(),warnings=[],unknownIds=[],sourceIds=new Set(),units=[];
  for(const row of parsed.slice(1)){
    if(row.cells.length!==headers.length)throw new Error("第"+row.line+"行列数与表头不一致。");
    const label=row.cells[0].normalize("NFKC").trim(),key=ecologyNormalize(label);if(!key || ["na","n/a","unknown","待核实","未命名"].includes(key))throw new Error("样品标识为空或未确定，不能自动命名。");
    if(ids.has(key))throw new Error("样品标识重复："+label+"；不自动覆盖或合并。");ids.add(key);
    const candidates=known.get(key)||[],matched=candidates.length===1?candidates[0]:null;
    if(!matched){unknownIds.push(label);warnings.push("样品"+label+(candidates.length>1?"存在多条同名记录":"未关联项目样品")+"，保留为外部输入，不创建或覆盖样品。");}
    else sourceIds.add(matched.kind+":"+matched.id+"@"+(matched.revision||0));
    const meta=name=>{const index=normalized.indexOf(name);return index<0?"":row.cells[index].trim();};
    const declaredPoint=meta("point_id"),date=meta("date");
    if(date && !ecologyValidDate(date))throw new Error("第"+row.line+"行日期无效。");
    if(declaredPoint && matched?.data.pointId && ![matched.data.pointId,matched.data.pointCode].includes(declaredPoint))throw new Error("样品"+label+"的CSV位点与现有样品关联不一致，未改写。");
    const counts=featureColumns.map(({index})=>{const cell=row.cells[index].trim();if(!cell || /^(NA|N\/A|null)$/i.test(cell))return null;if(!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(cell) || !Number.isFinite(Number(cell)) || Number(cell)>1e12)throw new Error("第"+row.line+"行的"+headers[index]+"不是有效非负丰度。");return Number(cell);});
    units.push({id:"csv:"+label,label,pointId:matched?.data.pointId||(declaredPoint?"external:"+declaredPoint:null),pointLabel:declaredPoint||null,visitNumber:meta("visit")||null,date:date||null,status:matched?"已关联项目样品的用户矩阵":"未关联项目样品的外部矩阵",available:true,taxonomyComplete:true,estimated:null,counts,presence:counts.map(v=>v===null?null:v>0?1:0)});
  }
  return ecologyCheckMatrix({source:"csv",label:"用户上传丰度矩阵",taxa:featureColumns.map(v=>({id:"input:"+v.label,label:v.label,latin:null})),units,sourceIds:[...sourceIds],unknownIds,warnings,notes:["分类列按输入标签分析，未进行物种或ASV分类学真实性校核。","空白/NA/null保留缺失，显式0保留为未检出；不做稀释、标准化或缺失补零。","point_id与visit保留重复结构；没有分组资料不能声称各行独立。"]});
}
export function analyzeEcologyMatrix(matrix,{pairIds=[]}={}) {
  ecologyCheckMatrix(matrix);
  const alpha=matrix.units.map(unit=>({unitId:unit.id,label:unit.label,pointId:unit.pointId,visitNumber:unit.visitNumber,date:unit.date,estimated:unit.estimated,...ecologyAlpha(unit.counts,unit)}));
  const occurrence=matrix.taxa.map((taxon,index)=>{const known=matrix.units.filter(u=>u.available && u.presence[index]!==null),detected=known.filter(u=>u.presence[index]===1).length;return {taxonId:taxon.id,label:taxon.label,detected,assessed:known.length,unassessed:matrix.units.length-known.length,frequency:known.length?detected/known.length:null};});
  const eligible=matrix.units.filter(u=>u.available),selected=pairIds.length===2?pairIds.map(id=>matrix.units.find(u=>u.id===id)):eligible.slice(0,2);
  let pair=null;
  if(selected.length===2 && selected.every(Boolean) && selected[0].id!==selected[1].id){
    const [a,b]=selected,valid=a.available && b.available && a.taxonomyComplete && b.taxonomyComplete;
    const jaccard=valid?jaccardSimilarity(a.presence,b.presence):null,brayCurtis=valid?brayCurtisDissimilarity(a.counts,b.counts):null;
    pair={leftId:a.id,rightId:b.id,leftLabel:a.label,rightLabel:b.label,samePoint:!!a.pointId && a.pointId===b.pointId,jaccardSimilarity:jaccard,jaccardDissimilarity:jaccard===null?null:1-jaccard,brayCurtisDissimilarity:brayCurtis,estimated:a.estimated===true || b.estimated===true,note:"任一所需值缺失则不计算；两行全零时分母为0，保持null。没有删去缺失分类列。"};
  }
  const seen=new Set(),accumulation=eligible.filter(u=>ecologyValidDate(u.date)).sort((a,b)=>a.date.localeCompare(b.date)||a.label.localeCompare(b.label)).map(unit=>{unit.presence.forEach((v,index)=>{if(v===1)seen.add(matrix.taxa[index].id);});return {unitId:unit.id,label:unit.label,date:unit.date,observedCumulative:seen.size,incomplete:!unit.taxonomyComplete || unit.presence.includes(null)};});
  const groups=new Set(eligible.map(u=>u.pointId).filter(Boolean)),grouped=eligible.filter(u=>u.pointId).length;
  return {matrix,alpha,occurrence,pair,accumulation,summary:{unitCount:matrix.units.length,taxaCount:matrix.taxa.length,observedUnits:eligible.length,unavailableUnits:matrix.units.length-eligible.length,completeAbundanceUnits:alpha.filter(a=>a.completeAbundance).length,pointGroups:groups.size,groupedUnits:grouped,ungroupedUnits:eligible.length-grouped,repeatedGroupUnits:grouped-groups.size,estimatedUnits:eligible.filter(u=>u.estimated===true).length,missingCells:matrix.units.reduce((n,u)=>n+u.counts.filter(v=>v===null).length,0),missingDates:eligible.filter(u=>!ecologyValidDate(u.date)).length},generatedAt:new Date().toISOString(),libraryVersion:ANALYSIS_VERSION};
}
export function ecologyMatrixTable(matrix) {
  return [["sample_id","point_id","visit","date","status","estimated",...matrix.taxa.map(t=>t.label)],...matrix.units.map(u=>[u.label,u.pointLabel||u.pointId||"",u.visitNumber??"",u.date||"",u.status,u.estimated===null?"待确认":u.estimated,...u.counts.map(v=>v===null?"":v)])];
}
export function ecologyAnalysisRecord(result,{code,title,date=today(),parameters={}}={}) {
  return validateAnalysisData({code,title,method:"descriptive-v1",date,libraryVersion:ANALYSIS_VERSION,parameters:{...parameters,method:"descriptive-v1",missingPolicy:"保留缺失，不补零",inference:"描述性分析；不进行独立样本检验",filters:result.matrix.filters||{},definitions:{shannon:"-sum(p*ln(p))",simpson:"1-sum(p^2)",pielou:"H/ln(S)，S<=1时null",jaccard:"二元出现交集/并集，显示相似性",brayCurtis:"sum(abs(x-y))/sum(x+y)，显示差异度",empty:"零总丰度时H、Simpson、Pielou为null；丰富度为0"},references:["https://vegandevs.github.io/vegan/reference/diversity.html","https://vegandevs.github.io/vegan/reference/vegdist.html"],repeatedStructure:"保留pointId和visitNumber，208次不是208个独立位点"},results:result,sourceIds:result.matrix.sourceIds||[]});
}

const ecologyNumber=value=>value===null || value===undefined?"待定":Number.isInteger(value)?String(value):value.toFixed(4);
const ecologyAction=(label,action,id,style="small")=>btn(label,"analysis-"+action,{style,attrs:{"data-id":id}});
const ecologyNotice="当前仅作描述统计：保留同位点重复监测、估算、缺失和未定种；子实体计数不等于遗传个体、菌丝生物量或真实占域概率。未按面积、时长、观察者或检出概率校正，不能直接作因果或显著性结论。";
function ecologyHeatmap(matrix) {
  if(!matrix.taxa.length)return "<p>当前没有可纳入的已确认分类单元；已监测未检出与未监测仍在上表分别保留。</p>";
  const units=matrix.units.slice(0,40),taxa=matrix.taxa.slice(0,20),max=Math.max(1,...units.flatMap(u=>u.counts.slice(0,20).filter(v=>v!==null)));
  const cells=(unit,index)=>{const value=unit.counts[index],present=unit.presence[index];if(value===null)return '<span title="'+esc(present===1?"已检出但数量未知":"未监测、未定或资料缺失")+'">'+(present===1?"见/量?":"·")+"</span>";const strength=value?0.15+0.65*Math.log1p(value)/Math.log1p(max):0;return '<span style="display:block;padding:4px;background:rgba(29,101,69,'+strength+')" title="'+esc(unit.estimated?"包含估算计数":"记录丰度")+'">'+value+(unit.estimated&&value?"≈":"")+"</span>";};
  return table(["监测/样品单元",...taxa.map(t=>t.label)],units.map(unit=>[esc(unit.label),...taxa.map((_,i)=>cells(unit,i))]),"实际群落矩阵")+
    '<p class="fine muted">热图显示前40个单元、前20个分类列；全量结果可导出。0为明确未检出，·为缺失，“见/量?”为已检出但无法计数，≈表示该单元含估算。色深仅表达当前视图计数，不作跨调查强度校正。</p>';
}
function ecologyResultHtml(result,liveFilters=null) {
  const {summary:s,matrix}=result,pair=result.pair;
  return '<p class="callout warn">'+esc(ecologyNotice)+'</p><section class="card card-pad"><h2>'+esc(matrix.label)+'</h2>'+valuesList([
    ["矩阵单元 / 分类列",s.unitCount+" / "+s.taxaCount],["已开展且资料可用 / 未可用",s.observedUnits+" / "+s.unavailableUnits],["丰度完整单元",s.completeAbundanceUnits],
    ["已知位点分组数",s.pointGroups],["同组额外监测行 / 未分组行",s.repeatedGroupUnits+" / "+s.ungroupedUnits],["含估算单元 / 缺失格",s.estimatedUnits+" / "+s.missingCells],["缺实际日期单元",s.missingDates]
  ])+'<p class="fine muted">'+esc(matrix.notes.join(" "))+'</p>'+
    (matrix.warnings?.length?'<details><summary>来源提示（'+matrix.warnings.length+'）</summary><ul>'+matrix.warnings.map(message=>"<li>"+esc(message)+"</li>").join("")+"</ul></details>":"")+
    '<p class="fine muted">版本 '+esc(result.libraryVersion)+' · 生成时间 '+esc(result.generatedAt)+'</p></section>'+
    '<section class="card card-pad pad-top"><h2>实际丰富度与Alpha多样性</h2>'+table(["单元/实际日期","位点/次序","丰富度S","总记录丰度","Shannon H","Simpson 1−D","Pielou J","状态"],result.alpha.map(row=>{
      const unit=matrix.units.find(u=>u.id===row.unitId);return [esc(row.label)+"<small>"+esc(row.date||"日期缺失")+"</small>",esc(unit.pointLabel||row.pointId||"未分组")+"<small>"+esc(row.visitNumber||"")+"</small>",row.richness===null?row.observedRichness===null?"待定":"已见≥"+row.observedRichness:row.richness,ecologyNumber(row.total),ecologyNumber(row.shannon),ecologyNumber(row.simpson),ecologyNumber(row.pielou),esc(!row.available?"未可用":row.empty?"已调查零检出":row.completeAbundance?"计数完整":"缺失/未定，部分指标不算")+(row.estimated?badge("含估算"):"")];
    }),"实际多样性指标")+'<p class="fine muted">总丰度为输入计数之和；CSV可以是读数或其他非负丰度，不自动解释为生物个体数。S为确认/输入分类单元数。零总量的H、Simpson及Pielou留空；S≤1时Pielou留空。</p></section>'+
    '<section class="card card-pad pad-top"><h2>出现频次（非占域概率）</h2>'+table(["分类单元","检出单元","可判定分母","不可判定","出现比例"],result.occurrence.map(item=>[esc(item.label),item.detected,item.assessed,item.unassessed,item.frequency===null?"待定":(item.frequency*100).toFixed(1)+"%"]),"出现频次")+
    '<p class="fine muted">分母逐分类列计算，只含已开展且该分类出现状态可判定的单元。含同位点重复调查，不是独立位点频率或检出校正的占域率。</p></section>'+
    '<section class="card card-pad pad-top"><h2>群落组成热图</h2>'+ecologyHeatmap(matrix)+'</section>'+
    '<section class="card card-pad pad-top"><h2>两单元群落比较</h2><form id="analysis-pair"><input type="hidden" name="matrixContext" value="'+esc(liveFilters===null?"current":"live:"+JSON.stringify(liveFilters))+'"><div class="form-grid">'+
    '<label class="field"><span>第一个实际单元</span><select name="left">'+options(matrix.units.map(u=>[u.id,u.label]),pair?.leftId)+'</select></label>'+
    '<label class="field"><span>第二个实际单元</span><select name="right">'+options(matrix.units.map(u=>[u.id,u.label]),pair?.rightId)+'</select></label></div><button class="button" type="submit">计算所选两单元</button></form>'+
    (pair?valuesList([["当前比较",esc(pair.leftLabel+" / "+pair.rightLabel)],["Jaccard相似性",ecologyNumber(pair.jaccardSimilarity)],["Jaccard差异度",ecologyNumber(pair.jaccardDissimilarity)],["Bray-Curtis差异度",ecologyNumber(pair.brayCurtisDissimilarity)],["重复结构",pair.samePoint?"同一位点不同记录，保留重复结构":"不同/未标定位点，未断言独立"]])+"<p class=\"fine muted\">"+esc(pair.note)+(pair.estimated?" 包含估算。":"")+"</p>":"<p>至少需要两个实际单元；空矩阵不会生成示例比较。</p>")+'</section>'+
    '<section class="card card-pad pad-top"><h2>实际日期顺序的已观察分类累积</h2>'+
    (result.accumulation.length?table(["日期","实际单元","已观察累计分类数","资料状态"],result.accumulation.map(item=>[esc(item.date),esc(item.label),item.observedCumulative,item.incomplete?"本行有缺失/未定":"本行出现状态完整"]),"观察累积"):"<p>没有具有效日期的可用调查，不生成时间轨迹。</p>")+
    '<p class="fine muted">这是按实际日期与标签排序的观测累积，保留重复监测；不是随机稀释曲线或物种总数估计。缺失日期的单元未进入时间顺序。</p></section>'+
    '<section class="card card-pad pad-top"><h2>方法与待接入分析</h2><p>Shannon：−Σp ln p；Simpson：1−Σp²；Pielou：H/ln S。Jaccard在二元出现矩阵计算，Bray-Curtis按原始非负丰度计算。</p><p><a target="_blank" rel="noopener noreferrer" href="https://vegandevs.github.io/vegan/reference/diversity.html">vegan原始方法文档：多样性</a> · <a target="_blank" rel="noopener noreferrer" href="https://vegandevs.github.io/vegan/reference/vegdist.html">群落距离</a></p><p>尚未接入PCA、PCoA、NMDS、RDA、CCA、混合模型、占域模型、空间相关及检出概率分析；没有生成这些方法的模拟结果。</p></section>';
}
function ecologyToolbar(liveFilters=null){const id=liveFilters===null?undefined:"live:"+JSON.stringify(liveFilters);return '<div class="actions">'+ecologyAction("导出计数CSV","export-matrix",id)+ecologyAction("导出指标CSV","export-alpha",id)+ecologyAction("导出出现频次CSV","export-occurrence",id)+ecologyAction("导出完整JSON","export-json",id)+ecologyAction("保存可复核分析记录","save",id,"primary")+"</div>";}
export function renderEcologyAnalysisPage(ctx) {
  const result=analyzeEcologyMatrix(ecologyMonitoringMatrix(ctx.rows||[],ctx.analysisFilters||{})),points=monitoringMatrix(ctx.rows||[]).matrix.map(e=>e.point),runs=(ctx.rows||[]).filter(r=>r.kind==="analysisRun");
  return '<div class="page-head"><div><h1>科研统计与生态分析</h1><p>读取实际固定监测或上传的丰度矩阵，缺失不补零；所有计算可导出实际输入与版本。</p></div>'+ecologyAction("上传实际CSV/TSV矩阵","upload",undefined,"primary")+'</div>'+
    '<section class="card card-pad"><h2>固定监测筛选</h2><form id="analysis-scope"><div class="form-grid"><label class="field"><span>实际位点</span><select name="pointId">'+options([["","全部原真菌位点"],...points.map(p=>[p.id,p.data.fungalCode])],"")+'</select></label><label class="field"><span>监测次序</span><select name="visitNumber">'+options([["","四次均保留"],["1","第1次"],["2","第2次"],["3","第3次"],["4","第4次"]],"")+'</select></label><label class="field"><span>起始实际日期</span><input name="from" type="date"></label><label class="field"><span>截止实际日期</span><input name="to" type="date"></label><label class="field full"><span><input name="reviewedOnly" type="checkbox"> 仅已审核状态（会排除其他提交/未检出状态）</span></label></div><button type="submit" class="button primary">按范围计算并查看</button></form></section>'+
    ecologyToolbar(ctx.analysisFilters||{})+ecologyResultHtml(result,ctx.analysisFilters||{})+'<section class="card card-pad pad-top"><h2>已保存分析快照</h2>'+
    (runs.length?table(["编号/名称","日期/方法","计算版本","操作"],runs.map(row=>[esc(row.data.code)+"<small>"+esc(row.data.title)+"</small>",esc(row.data.date)+"<small>"+esc(row.data.method)+"</small>",esc(row.data.libraryVersion),ecologyAction("查看实际输入与结果","view",row.id)]),"分析记录"):"<p>尚未保存分析快照。页面计算不会自动写入结论。</p>")+"</section>";
}
export function createEcologyAnalysisController({modal,getRows,saveRecord,onSaved}) {
  let activeResult=null,activeParameters={},busy=false,saveId=null;
  const current=()=>activeResult||(activeResult=analyzeEcologyMatrix(ecologyMonitoringMatrix(getRows())));
  const show=result=>{activeResult=result;modal("实际数据描述分析",'<div class="modal-body">'+ecologyToolbar()+ecologyResultHtml(result)+'</div><div class="modal-foot">'+btn("关闭","close")+"</div>",{type:"analysis"});};
  function upload(){modal("上传实际计数/丰度矩阵",'<form id="analysis-import"><div class="modal-body"><div id="analysis-error" class="form-error" role="alert" hidden></div><p>CSV/TSV首列为sample_id；point_id、visit、date可选，其余列为物种/ASV等分类单元的非负丰度。空白、NA、null保留缺失，0必须显式填写。重复表头、重复样品、负值或无效数字会拒绝，不自动合并。</p><p>列标签按原样分析，不进行分类鉴定；上传不会覆盖样品数据库。point_id用于保留重复结构，未分组行不能默认独立。</p><label class="field"><span>实际矩阵文件（≤4MB）</span><input name="matrix" type="file" accept=".csv,.tsv,.txt" required></label><label class="field full"><span><input name="externalAck" type="checkbox"> 如有未关联项目的样品ID，允许仅作为外部输入独立分析，不建立或覆盖关联</span></label><p>精确复核输入状态请使用完整JSON导出；计数CSV仅提供矩阵值。</p>'+ecologyAction("下载只有表头的空模板","template")+'</div><div class="modal-foot">'+btn("取消","close")+'<button type="submit" class="button primary">核对并计算实际数据</button></div></form>',{type:"analysis"});}
  function openSave(){
    const result=current();if(!result.matrix.units.length)throw new Error("没有实际单元，不能保存空演示记录。");
    let number=1;const codes=new Set(getRows().filter(r=>r.kind==="analysisRun").map(r=>r.data.code));while(codes.has("ANL-"+String(number).padStart(4,"0")))number++;
    saveId=crypto.randomUUID();
    modal("保存可复核分析快照",'<form id="analysis-save"><div class="modal-body"><div id="analysis-error" class="form-error" role="alert" hidden></div><p>保留当前实际计数/出现矩阵、缺失、位点重复、筛选、计算版本及结果。不会改写原始调查或自动形成科研结论。</p><label class="field"><span>编号</span><input name="code" value="ANL-'+String(number).padStart(4,"0")+'" maxlength="300" required></label><label class="field"><span>分析名称</span><input name="title" value="'+esc(result.matrix.label+" · 描述统计")+'" maxlength="300" required></label><label class="field"><span>分析日期</span><input type="date" name="date" value="'+today()+'" required></label><p class="fine muted">矩阵过大时请按范围拆分保存；完整结果仍可导出JSON。</p></div><div class="modal-foot">'+btn("取消","close")+'<button type="submit" class="button primary">保存实际快照</button></div></form>',{type:"analysis"});
  }
  async function submit(event) {
    if(!["analysis-scope","analysis-import","analysis-pair","analysis-save"].includes(event.target.id))return;
    event.preventDefault();if(busy)return;const form=event.target,values=new FormData(form),errorNode=form.querySelector("#analysis-error"),button=form.querySelector('[type="submit"]');busy=true;if(button)button.disabled=true;
    try{
      if(form.id==="analysis-scope"){const filters={pointId:values.get("pointId"),visitNumber:values.get("visitNumber"),from:values.get("from"),to:values.get("to"),reviewedOnly:values.get("reviewedOnly")==="on"};activeParameters={};show(analyzeEcologyMatrix(ecologyMonitoringMatrix(getRows(),filters)));}
      else if(form.id==="analysis-pair"){const left=String(values.get("left")||""),right=String(values.get("right")||""),context=String(values.get("matrixContext")||"");if(!left || !right || left===right)throw new Error("请选择两个不同的实际单元。");if(context.startsWith("live:")){activeParameters={};activeResult=analyzeEcologyMatrix(ecologyMonitoringMatrix(getRows(),JSON.parse(context.slice(5))));}if(!current().matrix.units.some(u=>u.id===left) || !current().matrix.units.some(u=>u.id===right))throw new Error("所选单元不在当前实际矩阵中，请重新打开。");activeParameters={...activeParameters,pairIds:[left,right]};show(analyzeEcologyMatrix(current().matrix,{pairIds:[left,right]}));}
      else if(form.id==="analysis-import"){
        const file=form.elements.matrix.files[0];if(!file || !file.size || file.size>4*1024*1024)throw new Error("请选择不超过4MB的实际CSV/TSV。");
        const matrix=parseEcologyCountMatrix(await file.text(),{knownSamples:getRows().filter(r=>r.kind==="sample")});
        if(matrix.unknownIds.length && values.get("externalAck")!=="on")throw new Error("未关联或不明确的样品ID："+matrix.unknownIds.slice(0,12).join("、")+"。如仅分析这些外部数据，请主动勾选允许外部输入；未创建关联。");
        const bytes=await crypto.subtle.digest("SHA-256",await file.arrayBuffer()),sha256=[...new Uint8Array(bytes)].map(v=>v.toString(16).padStart(2,"0")).join("");
        activeParameters={inputFile:{name:file.name,size:file.size,sha256},externalIdsAcknowledged:matrix.unknownIds.length?true:false};show(analyzeEcologyMatrix(matrix));
      }else{
        const data=ecologyAnalysisRecord(current(),{code:String(values.get("code")||"").trim(),title:String(values.get("title")||"").trim(),date:String(values.get("date")||""),parameters:activeParameters});
        if(getRows().some(r=>r.kind==="analysisRun" && ecologyNormalize(r.data.code)===ecologyNormalize(data.code)))throw new Error("分析编号已存在，请使用新编号。");
        const saved=await saveRecord({kind:"analysisRun",id:saveId,base:0,data,action:"创建",note:"保存实际输入、版本与描述计算，不作显著性推断"});
        const dialog=form.closest("dialog");if(dialog?.open)dialog.close();await onSaved?.(saved);
      }
    }catch(error){if(errorNode){errorNode.textContent=error.message;errorNode.hidden=false;}else modal("分析输入需核对",'<div class="modal-body"><p>'+esc(error.message)+'</p></div><div class="modal-foot">'+btn("关闭","close")+"</div>",{type:"analysis"});}
    finally{busy=false;if(button)button.disabled=false;}
  }
  document.addEventListener("submit",submit);
  return {async handle(action,button={}){
    if(!action.startsWith("analysis-"))return false;const mode=action.slice(9),id=typeof button==="string"?button:button.dataset?.id;
    if(String(id||"").startsWith("live:") && ["save","export-json","export-matrix","export-alpha","export-occurrence"].includes(mode)){activeParameters={};activeResult=analyzeEcologyMatrix(ecologyMonitoringMatrix(getRows(),JSON.parse(id.slice(5))));}
    if(mode==="upload")upload();
    else if(mode==="template")download("实际丰度矩阵_空表头.csv",csv([["sample_id","point_id","visit","date","taxon_1","taxon_2"]]),"text/csv;charset=utf-8");
    else if(mode==="save")openSave();
    else if(mode==="view"){const row=getRows().find(r=>r.kind==="analysisRun" && r.id===id);if(!row)throw new Error("分析记录不存在。");const data=validateAnalysisData(row.data);activeParameters=data.parameters;show(data.results);}
    else if(mode==="export-json")download("实际生态分析.json",JSON.stringify({parameters:activeParameters,...current()},null,2),"application/json;charset=utf-8");
    else if(mode==="export-matrix"){const m=current().matrix;download("实际计数矩阵.csv",csv([["sample_id","point_id","visit","date",...m.taxa.map(t=>t.label)],...m.units.map(u=>[u.label,u.pointLabel||u.pointId||"",u.visitNumber??"",u.date||"",...u.counts.map(v=>v===null?"":v)])]),"text/csv;charset=utf-8");}
    else if(mode==="export-alpha")download("实际多样性指标.csv",csv([["sample_id","point_id","visit","date","S","observed_S","total","Shannon_ln","Simpson_1-D","Pielou","available","estimated"],...current().alpha.map(a=>[a.label,a.pointId,a.visitNumber,a.date,a.richness,a.observedRichness,a.total,a.shannon,a.simpson,a.pielou,a.available,a.estimated])]),"text/csv;charset=utf-8");
    else if(mode==="export-occurrence")download("实际出现频次.csv",csv([["taxon","detected_units","assessed_units","unassessed_units","frequency"],...current().occurrence.map(o=>[o.label,o.detected,o.assessed,o.unassessed,o.frequency])]),"text/csv;charset=utf-8");
    else return false;return true;
  },dispose(){document.removeEventListener("submit",submit);}};
}

