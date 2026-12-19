import {parseFieldNumber} from "./numbering.mjs";
import { PROJECT_PARAMETER_FIELDS, PROJECT_PARAMETER_OPTIONS, PROJECT_PARAMETER_FIELD_NAMES, validateProjectParameterData } from "./project-parameters-schema.mjs";
import { MONITORING_FIELDS, MONITORING_OPTIONS, MONITORING_FIELD_NAMES, MONITORING_NUMERIC, MONITORING_RELATIONS, MONITORING_TEXT_AREAS, MONITORING_DATES, MONITORING_DATETIMES, validateMonitoringRecord } from "./monitoring-schema.mjs";
import { STANDARD_KINDS, STANDARD_FIELDS, STANDARD_OPTIONS, STANDARD_FIELD_NAMES, validateStandardData } from "./standard-gallery-schema.mjs";
import { MICROBE_SAMPLE_FIELDS, MICROBE_FIELDS, MICROBE_OPTIONS, MICROBE_NUMERIC, MICROBE_RELATIONS, MICROBE_FIELD_NAMES, MICROBE_TEXT_AREAS, validateMicrobeRecord } from "./microbe-schema.mjs";
import { INVENTORY_FIELDS, INVENTORY_OPTIONS, INVENTORY_NUMERIC, INVENTORY_RELATIONS, INVENTORY_FIELD_NAMES, INVENTORY_DATES, INVENTORY_DATETIMES, INVENTORY_TEXT_AREAS, validateInventoryData } from "./inventory-schema.mjs";
import { TRAINING_FIELDS, TRAINING_OPTIONS, TRAINING_FIELD_NAMES, validateTrainingData } from "./training-schema.mjs";
import { ANALYSIS_FIELDS, ANALYSIS_FIELD_NAMES, validateAnalysisData } from "./ecology-analysis-schema.mjs";
import { QUICK_FIELDS, QUICK_SAMPLE_FIELDS, QUICK_OPTIONS, QUICK_RELATIONS, QUICK_NUMERIC, QUICK_FIELD_NAMES, validateQuickData, validateQuickLinks } from "./quick-sampling-schema.mjs";
import { INSTRUMENT_FIELDS, INSTRUMENT_RELATIONS, INSTRUMENT_FIELD_NAMES, validateInstrumentData, validateInstrumentCollection } from "./instrument-schema.mjs";
import { GPS_FIELDS, GPS_OPTIONS, GPS_NUMERIC, GPS_RELATIONS, GPS_FIELD_NAMES, GPS_TEXT_AREAS, validateGPSRecord } from "./gps-waypoints-schema.mjs";
import { SOIL_COLOR_FIELDS, SOIL_COLOR_OPTIONS, SOIL_COLOR_FIELD_NAMES, soilColorValues, validateSoilColor, validateSoilColorPhoto } from "./soil-color-schema.mjs";
import { WEATHER_FIELDS, WEATHER_LABELS, WEATHER_RELATIONS, validateWeatherRecord } from "./weather-schema.mjs";
export const UNKNOWN = "待核实";
export const FILE_LIMIT = 20 * 1024 * 1024;
export const TRACK_LIMIT = 8000;
export const CODE_LABELS = { task: "任务名称", point: "样点编号", sample: "样品编号", transfer: "交接记录", issue: "核查事项", track: "轨迹名称",strain:"菌株编号",measurement:"环境测量",deliverable:"成果编号",referenceReview:"参照复核" };
export const KIND_LABELS = { task: "野外任务", point: "样点", sample: "样品", transfer: "交接", issue: "核查事项", track: "轨迹",strain:"菌株",measurement:"环境测量",deliverable:"成果",referenceReview:"参照资料复核" };
export const OMICS_FIELDS=["amplicon","metagenome","metatranscriptome"].flatMap(prefix=>[prefix+"Status",prefix+"Id",prefix+"Link",prefix+"Date"]);
const sequencingStatus=[UNKNOWN,"未送测","已送测","已回传","质控通过","不合格"];
export const OPTIONS = {
  referenceStatus:[UNKNOWN,"待复核","可作形态参照","需更正","停用"],
  taskStatus: [UNKNOWN, "计划中", "调查中", "已完成", "已暂停"],
  surveyMethod: [UNKNOWN, "固定样线", "典型样地", "全域网格", "特殊生境补充"],
  coordSource: [UNKNOWN, "两步路", "设备定位", "手持 GPS", "轨迹航点", "手工录入", "采样方案导入"],
  material: [UNKNOWN, "根际土", "非根际土", "植物叶片", "树皮", "岩石周边土壤", "真菌着生基质", "着生基质对照", "底泥", "岸边土壤", "根际土壤", "非根际土壤", "水体", "植物", "岩石表面", "腐木", "菌盖", "菌柄", "菌际土", "完整子实体", "菌际", "土壤", "其他微生物样品", "其他"],
  sampleStatus: [UNKNOWN, "计划采样", "已采集"],
  organismGroup: [UNKNOWN, "大型真菌", "地衣", "其他"],
  season: [UNKNOWN, "干季", "湿季"],
  seasonPlan: [UNKNOWN, "仅干季", "干湿两季"],
  pointClass:[UNKNOWN,"核心区域监测样地","网格调查点","其他"],
  pesticideScope:[UNKNOWN,"茶园及周边","其他"],
  sourceRole:[UNKNOWN,"网格独立点","网格与真菌共用","真菌独立点"],
  boundaryStatus:[UNKNOWN,"近似园界内","近似园界外，待核定","现场已核对"],
  ampliconStatus:sequencingStatus,metagenomeStatus:sequencingStatus,metatranscriptomeStatus:sequencingStatus,genomeStatus:sequencingStatus,
  analyte:[UNKNOWN,"pH","土壤含水量","总有机碳","溶解性有机碳","碱解氮","有效磷","原位微气候温度","有效态Cd","有效态As","有机磷农药","有机氯农药"],
  unit:[UNKNOWN,"pH","%","g/kg","mg/kg","μg/kg","mg/L","℃"],
  qualifier:[UNKNOWN,"定量结果","未检出","低于定量限"],
  strainKingdom:[UNKNOWN,"细菌","古菌","真菌","其他"],
  functionClass:[UNKNOWN,"生态循环菌","茶树抗逆促生与防病菌","新物种及特殊代谢菌","其他"],
  functionStatus:[UNKNOWN,"待测定","实验证实","基因或文献推测"],
  coreStrain:[UNKNOWN,"是","否"],
  nationalDepositStatus:[UNKNOWN,"准备中","已提交","已保藏"],localDepositStatus:[UNKNOWN,"准备中","已入库"],
  backupReview:[UNKNOWN,"已核对异地双备份"],
  requirement:[UNKNOWN,"db_fungi","db_microbes","db_strains","report_2027","report_monitor","report_metabolic","report_health","report_final","atlas_fungi_distribution","atlas_indicators","atlas_diversity_health","atlas_photos","patents","papers","media"],
  outputStatus:[UNKNOWN,"计划中","编制中","已提交","已完成"],patentStatus:[UNKNOWN,"准备中","已申请","已授权"],
  patentType:[UNKNOWN,"国家发明专利","实用新型","外观设计"],
  paperStatus:[UNKNOWN,"投稿中","已录用","在线发表","正式发表"],journalTier:[UNKNOWN,"中文核心","SCI","其他"],
  fundingAcknowledged:[UNKNOWN,"已注明","未注明"],monitorRole:[UNKNOWN,"第一作者单位","通讯作者单位","第一及通讯作者单位","其他"],officialOutlet:[UNKNOWN,"已核验","未核验"],
  role: [UNKNOWN, "常规样", "重复样", "空白对照"],
  idStatus: [UNKNOWN, "待鉴定", "初步鉴定", "专家复核中", "已确认"],
  dnaStatus: [UNKNOWN, "待提取", "提取中", "已提取", "需复核", "不适用"],
  seqStatus: [UNKNOWN, "待送测", "已送测", "测序中", "已回传", "需复核", "不适用"],
  reviewStatus: [UNKNOWN, "待审核", "审核中", "待补正", "已通过"],
  issueStatus: [UNKNOWN, "核查中", "已核实"],
  transferType: [UNKNOWN, "野外入库", "转运", "实验室接收", "库位变更", "其他"],
  trackSource: [UNKNOWN, "现场记录", "GPX 导入"],
  trackPurpose: [UNKNOWN, "计划采样路线", "现场实测轨迹", "返航参考"],
};
export const CHECK_GROUPS = [
  ["人员与行政手续", ["人员分组及职责明确", "入山及采样审批完成", "当地向导及保护站联系确认", "人员保险购买完成", "安全培训完成"]],
  ["交通与生活保障", ["车辆及驾驶人员落实", "驻地食宿安排完成", "饮用水及应急食品准备", "个人防护装备齐全", "撤离路线及接应点确定"]],
  ["仪器与通信保障", ["监测仪器校准及功能检查", "GPS 坐标及离线地图导入", "卫星通信设备测试", "对讲机测试", "备用电源充电完成"]],
  ["采样与保存保障", ["采样工具清洁准备", "采样耗材清点", "样品编号及标签准备", "冷链设备预冷及测试", "标本干燥设备检查", "样品运输及实验室接收安排"]],
  ["安全与数据保障", ["天气及地质灾害风险评估", "急救药品及救援装备检查", "紧急联系人及医疗机构确认", "调查表及记录设备准备", "数据存储及备份设备检查", "失联处置方案确认"]],
];
export const CHECKS = CHECK_GROUPS.flatMap(([, items], group) => items.map((label, index) => ({ id: `c${group}_${index}`, label })));
export const CHECK_STATUS = [UNKNOWN, "已确认", "需处理", "不适用"];
export const ACTIONS = ["创建", "更新", "安全检查", "鉴定与测序", "审核", "补正", "核查", "同步补正"];
export const FIELD_NAMES = {
  labelId:"永久标签标识",serial:"全项目流水序号",
  referenceId:"参照资料编号",referenceVersion:"参照资料版本",referenceStatus:"参照资料复核状态",
  code: "编号", title: "名称", taskId: "关联任务", pointId: "关联样点", relatedId: "对应样品", groupCode: "同源组号", batch: "采样批次",
  sampleTypes: "位点的七类样品", sampleType: "采样类型", replicate: "重复序号", sampleStatus: "采集状态", organismGroup: "生物类别", taxonCode: "物种档案号",
  season: "采样季节", seasonPlan: "位点采样季节安排",
  pointClass:"监测点类别",pesticideScope:"茶园农药监测范围",
  plannedId:"方案位点标识",sourceRole:"方案原始位置类型",fungalCode:"真菌监测编号",boundaryStatus:"方案近似园界状态",
  ampliconStatus:"扩增子测序状态",ampliconId:"扩增子数据编号",ampliconLink:"扩增子数据链接",ampliconDate:"扩增子回传日期",ampliconTargets:"扩增子覆盖类群",
  metagenomeStatus:"宏基因组测序状态",metagenomeId:"宏基因组数据编号",metagenomeLink:"宏基因组数据链接",metagenomeDate:"宏基因组回传日期",metagenomeGb:"宏基因组数据量（Gb/样品）",
  metatranscriptomeStatus:"宏转录组测序状态",metatranscriptomeId:"宏转录组数据编号",metatranscriptomeLink:"宏转录组数据链接",metatranscriptomeDate:"宏转录组回传日期",metatranscriptomeGb:"宏转录组数据量（Gb/样品）",
  analyte:"测定指标",compound:"具体农药名称",value:"测定值",unit:"测定单位",qualifier:"结果类型",lod:"检出限（同测定单位）",loq:"定量限（同测定单位）",method:"测定方法",lab:"检测单位",
  evidenceLink:"测定来源证明链接",genomeProof:"全基因组序列附件文件名",patentType:"专利类型",
  sourceSampleId:"来源样品",strainKingdom:"菌株类群",sequenceId:"鉴定序列编号",sequenceLink:"鉴定序列链接",functionClass:"功能类别",functionStatus:"功能证据状态",functionEvidence:"功能特征与证据",
  coreStrain:"核心菌株候选",similarityMethod:"相似性比对方法",maxSimilarity:"组内最大相似性（%）",comparisonSet:"完整比对组编号",similarityProof:"相似性矩阵或报告附件名／链接",
  genomeStatus:"全基因组测序状态",genomeAccession:"全基因组登录号",genomeLink:"全基因组数据链接",
  nationalDepositStatus:"国家级保藏状态",nationalCenter:"国家级保藏中心",nationalAccession:"国家级保藏编号",nationalDepositor:"保藏名义单位",nationalProof:"官方保藏证明附件名／链接",nationalAddress:"国家级保藏地址",
  localDepositStatus:"实施单位备份状态",localInstitution:"实施单位名称",localStorage:"实施单位保藏库位",localProof:"实施单位备份证明附件名／链接",localAddress:"实施单位保藏地址",backupReview:"异地双备份核对",
  requirement:"对应验收任务",outputStatus:"成果状态",owner:"负责人",versionLabel:"成果版本",referenceNo:"申请号／证明编号",link:"成果或证明链接",patentStatus:"专利状态",paperStatus:"论文状态",journalTier:"期刊类别",fundingAcknowledged:"本项目资助标注",monitorRole:"监测中心署名角色",monitorInstitution:"监测中心署名单位",doi:"DOI",outlet:"媒体名称",officialOutlet:"官方媒体核验",
  region: "调查区域", elevationBand: "海拔梯度", vegetation: "植被类型", habitat: "典型生境", transect: "样线", plot: "样地", grid: "网格",
  date: "采样日期", until: "结束日期", people: "调查人员", surveyMethod: "调查方式", taskStatus: "任务状态",
  route: "计划采样路线", evacuation: "备用路线与撤离点", checkpoint: "报平安时间与联络方式", emergency: "应急联系人及接应安排",
  turnaround: "预计折返时间", objectives: "现场工作事项", checks: "进山安全检查",
  lat: "纬度（WGS84）", lng: "经度（WGS84）", accuracy: "定位精度（m）", coordSource: "坐标来源", fixTime: "定位时间", elevation: "海拔（m）",
  closure: "林分郁闭度（%）", coverage: "植被盖度（%）", airTemp: "气温（℃）", humidity: "相对湿度（%）", soilTemp: "土温（℃）",
  soilMoisture: "土壤含水量（%）", ph: "土壤 pH", substrate: "基质", measures: "测定方法与其他环境因子",
  material: "样品材料", role: "质控类型", species: "物种名称", latin: "学名", storage: "保存位置", preservation: "保存方式与条件",
  idStatus: "鉴定状态", identifier: "鉴定人", idDate: "鉴定日期", idBasis: "鉴定依据",
  dnaStatus: "DNA 提取进度", extractId: "DNA 提取编号", extractDate: "提取日期", seqStatus: "测序进度", seqId: "送测或结果编号",
  seqDate: "测序记录日期", reviewStatus: "数据审核状态", reviewer: "核查人", notes: "备注", files: "证据附件",
  sampleId: "样品", time: "记录时间", from: "交出人", to: "接收人", destination: "接收位置", condition: "样品状态", transferType: "交接类型",
  targetKind: "关联对象类型", targetId: "关联对象", description: "事项说明", resolution: "核查结论与依据", issueStatus: "核查状态",
  segments: "轨迹坐标", trackSource: "轨迹来源", trackPurpose: "路线用途", returnNotes: "返航备注",
};
export const FIELDS = {
  referenceReview:["title","referenceId","referenceVersion","referenceStatus","reviewer","date","notes"],
  task: ["title", "region", "date", "until", "people", "surveyMethod", "transect", "plot", "grid", "taskStatus", "route", "evacuation", "checkpoint", "emergency", "turnaround", "objectives", "checks", "notes", "files"],
  point: ["code", "taskId", "pointClass", "pesticideScope", "plannedId", "sourceRole", "fungalCode", "boundaryStatus", "sampleTypes", "seasonPlan", "date", "people", "region", "elevationBand", "vegetation", "habitat", "transect", "plot", "grid", "surveyMethod", "lat", "lng", "accuracy", "coordSource", "fixTime", "elevation", "closure", "coverage", "airTemp", "humidity", "soilTemp", "soilMoisture", "ph", "substrate", "measures", "reviewStatus", "reviewer", "notes", "files"],
  sample: ["code", "pointId", "season", "sampleType", "replicate", "sampleStatus", "organismGroup", "taxonCode", "date", "people", "batch", "groupCode", "relatedId", "material", "role", "species", "latin", "storage", "preservation", "idStatus", "identifier", "idDate", "idBasis", "dnaStatus", "extractId", "extractDate", "seqStatus", "seqId", "seqDate", "reviewStatus", "reviewer", "notes", "files"],
  transfer: ["sampleId", "transferType", "time", "from", "to", "destination", "condition", "notes", "files"],
  issue: ["title", "targetKind", "targetId", "description", "issueStatus", "reviewer", "date", "resolution", "files"],
  track: ["title", "taskId", "date", "people", "trackSource", "trackPurpose", "returnNotes", "segments"],
  measurement:["sampleId","analyte","compound","qualifier","value","unit","lod","loq","method","lab","date","evidenceLink","notes","files"],
  strain:["code","sourceSampleId","strainKingdom","species","latin","idStatus","sequenceId","sequenceLink","functionClass","functionStatus","functionEvidence","coreStrain","similarityMethod","maxSimilarity","comparisonSet","similarityProof","genomeStatus","genomeAccession","genomeLink","genomeProof","nationalDepositStatus","nationalCenter","nationalAccession","nationalDepositor","nationalAddress","nationalProof","localDepositStatus","localInstitution","localStorage","localAddress","localProof","backupReview","date","people","notes","files"],
  deliverable:["code","title","requirement","outputStatus","date","owner","versionLabel","referenceNo","link","patentType","patentStatus","paperStatus","journalTier","fundingAcknowledged","monitorRole","monitorInstitution","doi","outlet","officialOutlet","notes","files"],
};
FIELDS.sample.push(...OMICS_FIELDS,"ampliconTargets","metagenomeGb","metatranscriptomeGb");
FIELDS.sample.push("dualOmicsPlan","dualOmicsReason");
FIELDS.sample.push(...SOIL_COLOR_FIELDS);
Object.assign(OPTIONS,SOIL_COLOR_OPTIONS);
Object.assign(FIELD_NAMES,SOIL_COLOR_FIELD_NAMES);
Object.assign(OPTIONS,{dualOmicsPlan:[UNKNOWN,"双宏","不纳入"]});
Object.assign(FIELD_NAMES,{dualOmicsPlan:"双宏分析计划（宏基因组＋宏转录组）",dualOmicsReason:"双宏选样依据"});
FIELDS.sample.push("referenceId","referenceVersion");
FIELDS.sample.push("labelId","serial");
FIELDS.sample.push("samplingTeam","labelConfirmation");
OPTIONS.labelConfirmation=[UNKNOWN,"待核对","已核对实体标签"];
Object.assign(FIELD_NAMES,{samplingTeam:"实际采样队伍",labelConfirmation:"实体标签核对"});
export const NUMERIC = {
  soilColorDeltaE:[0,200,"any"],
  serial:[1,Number.MAX_SAFE_INTEGER,"1"],
  replicate: [1, 4, "1"],
  metagenomeGb:[0,100000000,"0.01"],metatranscriptomeGb:[0,100000000,"0.01"],maxSimilarity:[0,100,"0.01"],value:[-100,1000000000000,"any"],lod:[0,1000000000000,"any"],loq:[0,1000000000000,"any"],
  lat: [-90, 90, "0.000001"], lng: [-180, 180, "0.000001"], accuracy: [0, 100000, "0.1"], elevation: [-500, 9000, "0.1"],
  closure: [0, 100, "0.1"], coverage: [0, 100, "0.1"], humidity: [0, 100, "0.1"], soilMoisture: [0, 100, "0.1"],
  airTemp: [-100, 100, "0.1"], soilTemp: [-100, 100, "0.1"], ph: [0, 14, "0.01"],
};
export const TEXT_AREAS = new Set(["route","evacuation","checkpoint","emergency","objectives","measures","notes","idBasis","description","resolution","returnNotes","condition","preservation","functionEvidence"]);
export const DATES = new Set(["date","until","idDate","extractDate","seqDate","ampliconDate","metagenomeDate","metatranscriptomeDate"]);
export const DATETIMES = new Set(["time","turnaround","fixTime"]);
export const RELATIONS = { taskId: "task", pointId: "point", sampleId: "sample", relatedId: "sample",sourceSampleId:"sample" };
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const CONTENT_TYPES = {
  jpg:"image/jpeg", jpeg:"image/jpeg", png:"image/png", webp:"image/webp", gif:"image/gif", heic:"image/heic", heif:"image/heif", tif:"image/tiff", tiff:"image/tiff",
  pdf:"application/pdf", docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document", xlsx:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", xls:"application/vnd.ms-excel",
  csv:"text/csv", tsv:"text/tab-separated-values", txt:"text/plain", gpx:"application/gpx+xml", kml:"application/vnd.google-earth.kml+xml",fa:"text/plain",fna:"text/plain",fasta:"text/plain",ffn:"text/plain",gb:"text/plain",gbk:"text/plain",
  mp4:"video/mp4",webm:"video/webm",mov:"video/quicktime"
};

export function fileType(name) {
  const extension=String(name).split(".").at(-1).toLowerCase();
  return Object.hasOwn(CONTENT_TYPES,extension)?CONTENT_TYPES[extension]:"";
}

FIELDS.projectParameter=PROJECT_PARAMETER_FIELDS;
Object.assign(FIELDS,MONITORING_FIELDS);
Object.assign(FIELDS,STANDARD_FIELDS,MICROBE_FIELDS);
Object.assign(FIELDS,INVENTORY_FIELDS,{trainingRecord:TRAINING_FIELDS,analysisRun:ANALYSIS_FIELDS});
Object.assign(FIELDS,QUICK_FIELDS,INSTRUMENT_FIELDS,GPS_FIELDS,WEATHER_FIELDS);
Object.assign(KIND_LABELS,WEATHER_LABELS);
FIELDS.sample.push(...MICROBE_SAMPLE_FIELDS);
FIELDS.sample=[...new Set([...FIELDS.sample,...QUICK_SAMPLE_FIELDS])];
for(const kind of ["samplingGroup","pairingGroup","samplingBody"])FIELDS[kind]=[...new Set([...FIELDS[kind],"eventId","samplingTeam","substrate","microhabitat","depthCm"])];
Object.assign(OPTIONS,PROJECT_PARAMETER_OPTIONS,MONITORING_OPTIONS);
Object.assign(OPTIONS,STANDARD_OPTIONS,MICROBE_OPTIONS);
Object.assign(OPTIONS,INVENTORY_OPTIONS,TRAINING_OPTIONS);
for(const [field,choices] of Object.entries(QUICK_OPTIONS))OPTIONS[field]=[...new Set([...(OPTIONS[field]||[]),...choices])];
for(const [field,choices] of Object.entries(GPS_OPTIONS))if(!OPTIONS[field])OPTIONS[field]=choices;
Object.assign(FIELD_NAMES,PROJECT_PARAMETER_FIELD_NAMES,MONITORING_FIELD_NAMES);
Object.assign(FIELD_NAMES,STANDARD_FIELD_NAMES,MICROBE_FIELD_NAMES);
for (const [field,label] of Object.entries({...INVENTORY_FIELD_NAMES,...TRAINING_FIELD_NAMES,...ANALYSIS_FIELD_NAMES})) if (!Object.hasOwn(FIELD_NAMES,field)) FIELD_NAMES[field]=label;
for(const [field,label] of Object.entries({...QUICK_FIELD_NAMES,...INSTRUMENT_FIELD_NAMES}))if(!Object.hasOwn(FIELD_NAMES,field))FIELD_NAMES[field]=label;
for(const [field,label] of Object.entries(GPS_FIELD_NAMES))if(!Object.hasOwn(FIELD_NAMES,field))FIELD_NAMES[field]=label;
Object.assign(KIND_LABELS,{projectParameter:"项目参数版本",monitoringVisit:"固定监测任务",monitorObservation:"真菌观察记录",monitorPhoto:"监测原始照片"});
Object.assign(CODE_LABELS,{projectParameter:"参数版本编号",monitoringVisit:"监测任务编号",monitorObservation:"观察记录编号",monitorPhoto:"监测照片编号"});
Object.assign(KIND_LABELS,{standardSpecies:"标准图库物种",standardBody:"代表子实体",standardPhoto:"标准原图",samplingGroup:"动态采样组",pairingGroup:"成套配对组",samplingBody:"配套采样单元"});
Object.assign(CODE_LABELS,{standardSpecies:"标准物种编号",standardBody:"子实体编号",standardPhoto:"标准照片编号",samplingGroup:"采样组编号",pairingGroup:"配对组编号",samplingBody:"采样子实体编号"});
Object.assign(KIND_LABELS,{storageBox:"冻存盒",inventoryPlacement:"样品库位",coldChain:"实际冷链记录",trainingRecord:"培训与SOP记录",analysisRun:"生态分析快照"});
Object.assign(CODE_LABELS,{storageBox:"冻存盒编号",trainingRecord:"培训记录编号",analysisRun:"分析编号"});
Object.assign(KIND_LABELS,{samplingEvent:"采样事件",samplingSlot:"待采样位置",fieldPhoto:"野外原始照片",measurementBatch:"仪器批次",instrumentReading:"仪器原始读数"});
Object.assign(CODE_LABELS,{samplingEvent:"采样事件编号",samplingSlot:"待采位置编号",fieldPhoto:"原始照片编号",measurementBatch:"仪器批次编号",instrumentReading:"仪器读数编号"});
Object.assign(KIND_LABELS,{gpsImportBatch:"GPS原文件批次",gpsWaypoint:"实际GPS航点"});
Object.assign(CODE_LABELS,{gpsImportBatch:"GPS批次编号",gpsWaypoint:"GPS航点编号"});
Object.assign(NUMERIC,MONITORING_NUMERIC);
Object.assign(NUMERIC,MICROBE_NUMERIC);
Object.assign(NUMERIC,INVENTORY_NUMERIC);
Object.assign(NUMERIC,QUICK_NUMERIC);
for(const [field,limits] of Object.entries(GPS_NUMERIC))if(!NUMERIC[field])NUMERIC[field]=limits;
Object.assign(RELATIONS,MONITORING_RELATIONS,{sourceVersionId:"projectParameter"});
Object.assign(RELATIONS,MICROBE_RELATIONS,{speciesId:"standardSpecies",representativeBodyId:"standardBody"});
Object.assign(RELATIONS,INVENTORY_RELATIONS);
Object.assign(RELATIONS,QUICK_RELATIONS,{batchId:"measurementBatch"});
Object.assign(RELATIONS,GPS_RELATIONS);
TEXT_AREAS.add("dualOmicsReason");
MONITORING_TEXT_AREAS.forEach(key=>TEXT_AREAS.add(key));
MICROBE_TEXT_AREAS.forEach(key=>TEXT_AREAS.add(key));
INVENTORY_TEXT_AREAS.forEach(key=>TEXT_AREAS.add(key));
GPS_TEXT_AREAS.forEach(key=>TEXT_AREAS.add(key));
MONITORING_DATES.forEach(key=>DATES.add(key));
INVENTORY_DATES.forEach(key=>DATES.add(key));
for (const key of ["reviewDate","qualityDate"]) DATES.add(key);
MONITORING_DATETIMES.forEach(key=>DATETIMES.add(key));
INVENTORY_DATETIMES.forEach(key=>DATETIMES.add(key));
["startedAt","endedAt","importedAt","measuredAt","confirmedAt","matchedAt"].forEach(key=>DATETIMES.add(key));
export const UNIQUE_CODE_KINDS=["point","sample","strain","deliverable","projectParameter",...Object.keys(MONITORING_FIELDS),...STANDARD_KINDS,...Object.keys(MICROBE_FIELDS),...Object.keys(QUICK_FIELDS),...Object.keys(INSTRUMENT_FIELDS),...Object.keys(GPS_FIELDS),...Object.keys(WEATHER_FIELDS),"storageBox","trainingRecord","analysisRun"];
export function relationsFor(kind){return Object.hasOwn(WEATHER_FIELDS,kind)?{pointId:"point",...WEATHER_RELATIONS}:kind==="standardPhoto"?{...RELATIONS,bodyId:"standardBody"}:Object.hasOwn(INSTRUMENT_FIELDS,kind)?{...RELATIONS,...INSTRUMENT_RELATIONS}:RELATIONS;}
export function validateFieldCollection(kind,data,rows,{id,previous}={}) {
  if(Object.hasOwn(WEATHER_FIELDS,kind))return validateWeatherRecord(kind,data,rows,{id,previous});
  if(kind==="sample")validateSoilColorPhoto(data,rows,{id});
  const quick=Object.hasOwn(QUICK_FIELDS,kind)||!!data.eventId||!!data.samplingSlotId||!!data.gpsWaypointId;
  if(quick)validateQuickLinks(kind,data,rows);
  if(Object.hasOwn(INSTRUMENT_FIELDS,kind))validateInstrumentCollection(kind,data,rows,{id,previous});
  if(Object.hasOwn(GPS_FIELDS,kind))validateGPSRecord(kind,data,rows,{id,previous});
  if(previous&&kind==="measurementBatch"&&["code","instrumentKind","sourceMode","sourceFileName","sourceFileHash","importedAt","encoding","delimiter","decimalSeparator","metadata","files"].some(key=>JSON.stringify(previous[key])!==JSON.stringify(data[key])))throw new Error("仪器批次原始文件及来源不可覆盖，请另存新批次并保留原件。");
  if(previous&&kind==="instrumentReading"&&["code","batchId","instrumentKind","sourceSheet","sourceRow","sourceColumn","encoding","rawRow"].some(key=>JSON.stringify(previous[key])!==JSON.stringify(data[key])))throw new Error("仪器读数原始批次及源单元格不可覆盖，补正仅修改解释与核对信息。");
  if(Object.hasOwn(MICROBE_FIELDS,kind)||kind==="sample")validateMicrobeRecord(kind,data,rows);
  if(kind==="sample"&&data.samplingSlotId&&!["作废","不适用"].includes(data.sampleLifeStatus)&&rows.some(row=>row.kind==="sample"&&row.id!==id&&row.data.samplingSlotId===data.samplingSlotId&&!["作废","不适用"].includes(row.data.sampleLifeStatus)))throw new Error("该待采样位置已有活动实体样品，不能重复登记。");
  return data;
}

export function known(value) {
  return value !== undefined && value !== null && value !== "" && value !== UNKNOWN;
}

export function shown(value) {
  return known(value) ? String(value) : UNKNOWN;
}

export function coordinate(data) {
  return Number.isFinite(data?.lat) && Number.isFinite(data?.lng) && Math.abs(data.lat) <= 90 && Math.abs(data.lng) <= 180;
}

export function diffRecord(before, after, includeCorrection = false) {
  const fields = [...new Set([...Object.keys(before || {}), ...Object.keys(after)])];
  const changes = fields.filter(key => JSON.stringify(before?.[key]) !== JSON.stringify(after[key]));
  const summarize = (field,value) => {
    if (field==="segments" && Array.isArray(value)) return value.flat().length + " 个坐标点";
    if (field==="files" && Array.isArray(value)) return value.map(file=>file.name).join("、") || UNKNOWN;
    if (field==="checks") return Object.entries(value || {}).map(([id,item])=>
      (CHECKS.find(check=>check.id===id)?.label || id)+" "+shown(item.status)+(known(item.note)?"（"+item.note+"）":"")).join("、") || UNKNOWN;
    return shown(value);
  };
  const correction = includeCorrection ? changes.map(key=>[key,summarize(key,before?.[key]),summarize(key,after[key])]) : [];
  return { changes, correction };
}

export function validateData(kind, value, previous) {
  if (!FIELDS[kind] || Object.hasOwn(Object.prototype, kind) || !value || typeof value !== "object" || Array.isArray(value)) throw new Error("记录格式无效。");
  // An older offline page does not know these fields. Preserve the saved soil
  // observation when its mutation omits the entire new field set.
  if(kind==="sample"&&previous&&!SOIL_COLOR_FIELDS.some(key=>Object.hasOwn(value,key)))value={...soilColorValues(previous.data||previous),...value};
  if(kind==="sample"&&previous&&!Object.hasOwn(value,"fieldLabel")){const prior=previous.data||previous;if(prior.fieldLabel)value={...value,fieldLabel:prior.fieldLabel};}
  const suppliedFiles=value.files===undefined?[]:value.files;
  if (!Array.isArray(suppliedFiles) || suppliedFiles.length>16) throw new Error("每条记录最多可关联16个附件，附件须为数组。");
  const cleanFiles=suppliedFiles.map(file=>{
    if (!file || typeof file!=="object" || Array.isArray(file) || !UUID.test(file.id||"") || typeof file.name!=="string" || !file.name.trim() || file.name.length>230 || /[\\/\u0000-\u001f\u007f]/.test(file.name) || typeof file.type!=="string" || !fileType(file.name) || fileType(file.name)!==file.type || !Number.isInteger(file.size) || file.size<1 || file.size>FILE_LIMIT) throw new Error("附件格式或大小无效。");
    return {id:file.id,name:file.name,type:file.type,size:file.size};
  });
  if (FIELDS[kind].includes("files")) value={...value,files:cleanFiles};
  if(Object.hasOwn(WEATHER_FIELDS,kind))return validateWeatherRecord(kind,value,undefined,{previous});
  if (kind==="projectParameter") return validateProjectParameterData(value);
  if (STANDARD_KINDS.includes(kind)) return validateStandardData(kind,value);
  if (Object.hasOwn(INVENTORY_FIELDS,kind)) return validateInventoryData(kind,value,previous);
  if (kind==="trainingRecord") return validateTrainingData(value);
  if (kind==="analysisRun") return validateAnalysisData(value);
  if(Object.hasOwn(QUICK_FIELDS,kind))return validateQuickData(kind,value,previous);
  if(Object.hasOwn(INSTRUMENT_FIELDS,kind))return validateInstrumentData(kind,value);
  if(Object.hasOwn(GPS_FIELDS,kind))return validateGPSRecord(kind,value,undefined,{previous});
  const data = {};
  for (const field of FIELDS[kind]) {
    const item = value[field];
    if (field === "files") {
      data.files=cleanFiles;
    } else if (field === "sampleTypes") {
      if (item == null || (Array.isArray(item) && !item.length)) continue;
      if (!Array.isArray(item) || item.length !== 7 || item.some(name=>typeof name!=="string" || !name.trim() || name===UNKNOWN || name.length>60)) throw new Error("请填写七个不同的采样类型，每类最多 60 字。");
      const types=item.map(name=>name.trim());
      if (new Set(types.map(name=>name.normalize("NFKC").toLowerCase())).size!==7) throw new Error("七类样品名称不能重复。");
      data.sampleTypes=types;
    } else if (field === "segments") {
      if (!Array.isArray(item) || !item.length || item.length > TRACK_LIMIT) throw new Error("至少需要一个有效轨迹点。");
      let total = 0;
      data.segments = item.map(segment => {
        if (!Array.isArray(segment) || !segment.length || (total += segment.length) > TRACK_LIMIT) throw new Error("轨迹超过每条 8000 点的限制，请拆分记录。");
        return segment.map(p => {
          if (!Array.isArray(p) || !coordinate({lat:p[0], lng:p[1]})) throw new Error("轨迹含无效的经纬度。");
          return [p[0], p[1], Number.isFinite(p[2]) ? p[2] : null, typeof p[3] === "string" && p[3].length < 40 && !isNaN(Date.parse(p[3])) ? p[3] : "", Number.isFinite(p[4]) && p[4] >= 0 ? p[4] : null];
        });
      });
    } else if (field === "checks") {
      data.checks = {};
      for (const check of CHECKS) {
        const entry = item?.[check.id];
        if (!entry) continue;
        if (!CHECK_STATUS.includes(entry.status) || typeof entry.note !== "string" || entry.note.length > 2000) throw new Error("安全检查记录无效。");
        data.checks[check.id] = { status: entry.status, note: entry.note.trim() };
      }
    } else if (NUMERIC[field]) {
      if (!known(item)) continue;
      const [min, max] = NUMERIC[field];
      if (!Number.isFinite(item) || item < min || item > max) throw new Error(FIELD_NAMES[field] + "超出可录入范围。");
      if (field==="replicate" && !Number.isInteger(item)) throw new Error("重复序号须为整数，且符合该采样组的重复数。");
      data[field] = item;
    } else if (field==="fieldLabel") {
      if(item==null)continue;if(item===""||item===UNKNOWN){data[field]="";continue;}
      const number=parseFieldNumber(item);if(!number||number.code!==data.code||number.serial!==data.serial)throw new Error("现场编号的数字尾号须与全项目流水号一致。");data[field]=number.label;
    } else if (OPTIONS[field]) {
      if (known(item) && !OPTIONS[field].includes(item)) throw new Error(FIELD_NAMES[field] + "无效。");
      data[field] = item || UNKNOWN;
    } else if (RELATIONS[field] || field === "targetId") {
      if (known(item) && !UUID.test(item)) throw new Error(FIELD_NAMES[field] + "关联无效。");
      data[field] = known(item) ? item : "";
    } else {
      if (item == null) continue;
      if (typeof item !== "string" || item.length > (TEXT_AREAS.has(field) ? 5000 : 300)) throw new Error(FIELD_NAMES[field] + "超过可录入长度。");
      if (known(item) && DATES.has(field) && (!/^\d{4}-\d{2}-\d{2}$/.test(item) || isNaN(Date.parse(item)) || new Date(item).toISOString().slice(0,10) !== item)) throw new Error(FIELD_NAMES[field] + "不是有效日期。");
      if (known(item) && DATETIMES.has(field) && (isNaN(Date.parse(item)) || item.length > 35)) throw new Error(FIELD_NAMES[field] + "不是有效时间。");
      data[field] = item.trim();
    }
  }
  if(kind==="sample")validateSoilColor(data);
  if(kind==="sample"&&data.replicate===4&&!data.pairingGroupId)throw new Error("第4个重复仅适用于真菌配套组。");
  if (kind === "point" && (Number.isFinite(data.lat) !== Number.isFinite(data.lng))) throw new Error("请同时填写经度和纬度，或同时留空。");
  if (kind === "task" && known(data.until) && known(data.date) && data.until < data.date) throw new Error("结束日期应等于或晚于开始日期。");
  if (kind === "transfer" && !data.sampleId) throw new Error("请选择交接样品。");
  if (kind === "measurement" && !data.sampleId) throw new Error("请选择环境测量对应的样品。");
  if (kind === "measurement" && Number.isFinite(data.value)) {
    if (data.analyte==="pH" && (data.value<0 || data.value>14)) throw new Error("pH 应在 0—14 范围内。");
    if (data.analyte!=="原位微气候温度" && data.value<0) throw new Error("此指标不能填写负的测定值。");
  }
  if (["strain","deliverable"].includes(kind) && !known(data.code)) throw new Error(CODE_LABELS[kind]+"待填写。");
  if (kind === "referenceReview") {
    if (!/^ref-[a-f0-9]{16}$/.test(data.referenceId||"") || !/^[a-f0-9]{16}$/.test(data.referenceVersion||"")) throw new Error("请从参照库的物种详情登记复核。");
    if (!known(data.referenceStatus) || !known(data.reviewer) || !known(data.date) || !known(data.notes)) throw new Error("请填写复核状态、复核人、日期和依据。");
  }
  if (kind === "sample" && (known(data.referenceId) || known(data.referenceVersion)) && (!/^ref-[a-f0-9]{16}$/.test(data.referenceId||"") || !/^[a-f0-9]{16}$/.test(data.referenceVersion||""))) throw new Error("样品关联的参照资料编号或版本无效。");
  if (kind === "sample" && known(data.labelId) && !UUID.test(data.labelId)) throw new Error("永久标签标识无效。");
  if (Object.hasOwn(MONITORING_FIELDS,kind)) validateMonitoringRecord(kind,data);
  validateMicrobeRecord(kind,data);
  if (kind === "issue" && data.targetId && !Object.keys(FIELDS).filter(key=>key!=="issue").includes(data.targetKind)) throw new Error("请选择有效的核查对象。");
  return data;
}
