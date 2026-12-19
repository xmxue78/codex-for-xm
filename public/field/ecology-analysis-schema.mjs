export const ANALYSIS_VERSION="wuyi-ecology-1.0.0";
export const ANALYSIS_FIELDS=["code","title","method","date","libraryVersion","parameters","results","sourceIds"];
export const ANALYSIS_FIELD_NAMES={method:"分析方法",libraryVersion:"计算模块版本",parameters:"分析参数与筛选",results:"结果与实际输入快照",sourceIds:"来源记录及版本"};
export const ANALYSIS_OPTIONS={method:["descriptive-v1"]};
export const ANALYSIS_LIMITS={rows:500,taxa:1000,cells:100000,snapshotCharacters:700000};
const analysisPlain=value=>value && typeof value==="object" && !Array.isArray(value) && [Object.prototype,null].includes(Object.getPrototypeOf(value));
function analysisJson(value,depth=0) {
  if(depth>16)throw new Error("分析JSON层级过深。");
  if(value===null || typeof value==="boolean")return value;
  if(typeof value==="number"){if(!Number.isFinite(value))throw new Error("分析JSON不能包含非有限数值。");return value;}
  if(typeof value==="string"){if(value.length>12000)throw new Error("分析JSON文字过长。");return value;}
  if(Array.isArray(value)){if(value.length>ANALYSIS_LIMITS.cells)throw new Error("分析JSON数组过长。");return value.map(item=>analysisJson(item,depth+1));}
  if(!analysisPlain(value))throw new Error("分析参数与结果须为可复核的JSON，不能含函数、日期对象或文件。");
  const out={};
  for(const [key,item] of Object.entries(value)){
    if(["__proto__","constructor","prototype"].includes(key) || key.length>150)throw new Error("分析JSON含无效字段。");
    out[key]=analysisJson(item,depth+1);
  }
  return out;
}
export function validateAnalysisData(value) {
  if(!analysisPlain(value))throw new Error("分析记录格式无效。");
  if(Object.keys(value).some(key=>!ANALYSIS_FIELDS.includes(key)))throw new Error("分析记录含未定义字段。");
  const data={};
  for(const key of ["code","title","method","date","libraryVersion"]){
    if(typeof value[key]!=="string" || !value[key].trim() || value[key].length>300)throw new Error("请填写分析编号、名称、方法、日期和版本。");
    data[key]=value[key].trim();
  }
  if(!ANALYSIS_OPTIONS.method.includes(data.method))throw new Error("未接入的分析方法不能保存为已完成结果。");
  if(!/^\d{4}-\d{2}-\d{2}$/.test(data.date) || isNaN(Date.parse(data.date)) || new Date(data.date).toISOString().slice(0,10)!==data.date)throw new Error("分析日期无效。");
  if(!analysisPlain(value.parameters) || !analysisPlain(value.results))throw new Error("分析参数与结果须保存为结构化JSON。");
  data.parameters=analysisJson(value.parameters);data.results=analysisJson(value.results);
  if(!Array.isArray(value.sourceIds) || value.sourceIds.length>8000 || value.sourceIds.some(id=>typeof id!=="string" || !id.trim() || id.length>200) || new Set(value.sourceIds).size!==value.sourceIds.length)throw new Error("分析来源标识列表无效或重复。");
  data.sourceIds=[...value.sourceIds];
  if(data.parameters.method!=="descriptive-v1" || data.parameters.missingPolicy!=="保留缺失，不补零" || data.parameters.inference!=="描述性分析；不进行独立样本检验")throw new Error("请保留描述分析方法、缺失处理及重复结构说明。");
  const input=data.results.matrix;
  if(!analysisPlain(input) || !Array.isArray(input.taxa) || !Array.isArray(input.units) || !["monitoring","csv"].includes(input.source))throw new Error("分析记录缺少实际输入矩阵快照。");
  if(input.units.length>ANALYSIS_LIMITS.rows || input.taxa.length>ANALYSIS_LIMITS.taxa || input.units.length*input.taxa.length>ANALYSIS_LIMITS.cells)throw new Error("矩阵超出本地分析容量，请按范围拆分。");
  if(input.taxa.some(t=>!analysisPlain(t) || typeof t.id!=="string" || !t.id || typeof t.label!=="string" || !t.label) || new Set(input.taxa.map(t=>t.id)).size!==input.taxa.length)throw new Error("分析分类单元标签缺失或重复。");
  const ids=new Set();
  for(const unit of input.units){
    if(typeof unit.id!=="string" || !unit.id || ids.has(unit.id))throw new Error("分析单元标识缺失或重复。");
    ids.add(unit.id);
    if(!Array.isArray(unit.counts) || !Array.isArray(unit.presence) || unit.counts.length!==input.taxa.length || unit.presence.length!==input.taxa.length)throw new Error("计数和出现矩阵维度不一致。");
    if(unit.counts.some(v=>v!==null && (typeof v!=="number" || !Number.isFinite(v) || v<0 || v>1e12)) || unit.presence.some(v=>![null,0,1].includes(v)))throw new Error("分析矩阵含无效丰度或出现值。");
    if(typeof unit.available!=="boolean" || typeof unit.taxonomyComplete!=="boolean" || ![true,false,null].includes(unit.estimated))throw new Error("实际调查可用性、分类完整性及估算标记须保留。");
    if(!unit.available && unit.counts.some(v=>v!==null) || unit.counts.some((v,index)=>v!==null && unit.presence[index] !== (v>0?1:0)))throw new Error("丰度、出现与未监测状态相互冲突，不能将缺失记为0。");
  }
  if(JSON.stringify(data).length>ANALYSIS_LIMITS.snapshotCharacters)throw new Error("分析快照超过当前保存容量；请缩小筛选范围再保存。CSV和JSON仍可导出。");
  return data;
}

