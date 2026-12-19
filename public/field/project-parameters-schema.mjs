export const PROJECT_PARAMETER_FIELDS = ["code","title","parameterStatus","approvedBy","publishedDate","reason","parameters","sourceVersionId","archivedBy","archivedDate","archiveReason"];
export const PROJECT_PARAMETER_OPTIONS = { parameterStatus:["draft","published","archived"] };
export const PROJECT_PARAMETER_FIELD_NAMES = { parameterStatus:"参数版本状态",approvedBy:"发布审核人",publishedDate:"发布日期",reason:"版本依据与变更原因",parameters:"项目参数",sourceVersionId:"复制来源版本",archivedBy:"归档人",archivedDate:"归档日期",archiveReason:"归档原因" };
export const PENDING_PARAMETER_LABELS = {
  preservative:"各类样品保存液",temperature:"各类样品保存温度",transport:"最长运输时间",samplingAmount:"各类样品采集量",samplingDepth:"采样深度",samplingDistance:"采样距离",samplingArea:"采样面积标准",mycosphereDefinition:"菌际土操作性定义",blankControls:"空白对照设置",pretreatment:"样品前处理",sop:"正式采样 SOP 及版本",dnaExtraction:"DNA 提取方案",sequencing:"16S、ITS 及宏基因组测序方案",acceptanceCriteria:"正式有效样品认定标准",acceptanceCounting:"正式验收计数口径",surveyArea:"同一调查区域的具体范围",reviewers:"专家及数据审核责任人",containers:"样品容器规格",printer:"标签打印机及标签规格"
};
const defaults = {
  standardLibrary:{speciesLimit:400,photosPerSpecies:4,photoLimit:1600,sameFruitingBody:true,dynamicSpeciesList:true,lichensIncluded:true},
  monitoring:{pointCount:52,visitsPerPoint:4,totalVisits:208,scope:"现场确定",schedule:"现场确定"},
  microbes:{minimumSamples:3600,allowBeyondMinimum:true,sampleTypes:["根际土","非根际土","腐木","植物叶片","岩石表面","大型真菌菌盖","大型真菌菌柄","大型真菌菌际土","水体"],quotas:null,biologicalReplicates:3,pairedTypes:["CAP","STI","MYC"],pairedSets:3,samplesPerPairedGroup:9},
  microclimate:{method:"现场测量",continuousSensorsRequired:false},
  pending:Object.fromEntries(Object.keys(PENDING_PARAMETER_LABELS).map(key=>[key,null]))
};
function freeze(value) { if (value && typeof value==="object") { Object.values(value).forEach(freeze); Object.freeze(value); } return value; }
export const DEFAULT_PROJECT_PARAMETERS = freeze(defaults);
export const freshProjectParameters = () => structuredClone(DEFAULT_PROJECT_PARAMETERS);
const plain = value => value && typeof value==="object" && !Array.isArray(value) && [Object.prototype,null].includes(Object.getPrototypeOf(value));
function canonical(value) { return JSON.stringify(Array.isArray(value)?value.map(item=>JSON.parse(canonical(item))):plain(value)?Object.fromEntries(Object.keys(value).sort().map(key=>[key,JSON.parse(canonical(value[key]))])):value); }
const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;
const present = value => !!value && !["待核实","待确定","待确认"].includes(value);

export function validateProjectParameterData(value, previous) {
  if (!plain(value)) throw new Error("项目参数记录格式无效。");
  const data={};
  for (const key of PROJECT_PARAMETER_FIELDS.filter(key=>key!=="parameters")) {
    const raw=value[key] ?? "";
    if (typeof raw!=="string" || raw.length>(["reason","archiveReason"].includes(key)?2000:300)) throw new Error("参数版本字段格式或长度无效。");
    data[key]=raw.trim();
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$/.test(data.code)) throw new Error("版本编号须为 1–60 位字母、数字、点、下划线或连接符。");
  data.title ||= "项目参数";
  if (!PROJECT_PARAMETER_OPTIONS.parameterStatus.includes(data.parameterStatus)) throw new Error("参数版本状态无效。");
  if (data.sourceVersionId && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(data.sourceVersionId)) throw new Error("来源版本编号无效。");
  const p=value.parameters;
  if (!plain(p) || !plain(p.pending)) throw new Error("项目参数须为结构化对象，待确认项留空。");
  let encoded;
  try { encoded=canonical({...p,pending:defaults.pending}); } catch { throw new Error("项目参数格式无效。"); }
  if (encoded!==canonical(defaults)) throw new Error("已确定项目规则须保持 400种、同一子实体4张、52位点4次、九类至少3600样品及3重复等正式口径。");
  data.parameters=freshProjectParameters();
  for (const [key,item] of Object.entries(p.pending)) {
    if (!Object.hasOwn(PENDING_PARAMETER_LABELS,key)) throw new Error("含未定义的待确认参数。");
    if (item!==null && (typeof item!=="string" || item.length>2000)) throw new Error("待确认参数应为文字或 null，每项最多 2000 字。");
    data.parameters.pending[key]=typeof item==="string" && present(item.trim())?item.trim():null;
  }
  if (JSON.stringify(data).length>30000) throw new Error("项目参数内容过长，请精简并引用正式 SOP。");
  if (["published","archived"].includes(data.parameterStatus) && (!present(data.approvedBy) || !validDate(data.publishedDate) || !present(data.reason))) throw new Error("发布须填写具名审核人、有效发布日期和版本依据。");
  const prior=previous?.data || previous;
  if (prior && ["published","archived"].includes(prior.parameterStatus)) {
    if (prior.parameterStatus==="archived") {
      if (canonical(data)!==canonical(prior)) throw new Error("已归档版本不可修改，请复制建立新版本。");
    } else {
      const protectedFields=PROJECT_PARAMETER_FIELDS.filter(key=>!["parameterStatus","archivedBy","archivedDate","archiveReason"].includes(key));
      if (protectedFields.some(key=>canonical(data[key])!==canonical(prior[key] ?? "")) || !["published","archived"].includes(data.parameterStatus)) throw new Error("已发布参数不可修改，请复制建立新版本。");
      if (data.parameterStatus==="published" && ["archivedBy","archivedDate","archiveReason"].some(key=>data[key])) throw new Error("发布版本不能提前填写归档信息。");
    }
  }
  if (data.parameterStatus==="archived" && ((!prior || !["published","archived"].includes(prior.parameterStatus)) || !present(data.archivedBy) || !validDate(data.archivedDate) || !present(data.archiveReason))) throw new Error("仅已发布版本可归档，须填写归档人、有效日期和原因。");
  if (data.parameterStatus!=="archived" && ["archivedBy","archivedDate","archiveReason"].some(key=>data[key])) throw new Error("非归档版本不能填写归档信息。");
  return data;
}

export function outstandingProjectParameters(parameters=DEFAULT_PROJECT_PARAMETERS) {
  return Object.entries(PENDING_PARAMETER_LABELS).filter(([key])=>!present(parameters.pending?.[key])).map(([key,label])=>({key,label}));
}

export function currentProjectParameter(rows=[]) {
  return rows.filter(row=>row.kind==="projectParameter" && row.data?.parameterStatus==="published").sort((a,b)=>(b.data.publishedDate||"").localeCompare(a.data.publishedDate||"") || (b.updatedAt||"").localeCompare(a.updatedAt||"") || b.data.code.localeCompare(a.data.code))[0] || null;
}
