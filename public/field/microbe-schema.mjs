export const MICROBE_SAMPLE_TYPES=[
  {code:"RS",name:"根际土"},{code:"BS",name:"非根际土"},{code:"DW",name:"腐木"},{code:"LF",name:"植物"},{code:"RK",name:"岩石表面"},
  {code:"CAP",name:"大型真菌菌盖"},{code:"STI",name:"大型真菌菌柄"},{code:"MYC",name:"大型真菌菌际土",legacy:true},{code:"WT",name:"水体"},
  {code:"BK",name:"树皮"},{code:"RKS",name:"岩石周边土壤"},{code:"FSB",name:"真菌着生基质"},{code:"FSC",name:"着生基质对照"},{code:"SED",name:"底泥"},{code:"SHS",name:"岸边土壤"}
];
export const MICROBE_PAIRED_CODES=["CAP","STI","MYC"];
export function microbePairingSpec(value={}) {
  const data=value.data||value;
  if(data.pairingScheme==="fungal4")return {scheme:"fungal4",kind:"fungal",replicates:4,codes:["CAP","STI","FSB"],label:"真菌4套12份",unitLabel:"子实体"};
  if(data.pairingScheme==="water3")return {scheme:"water3",kind:"water",replicates:3,codes:["WT","SED","SHS"],label:"水域3套9份",unitLabel:"配套采样单元"};
  return {scheme:"legacy",kind:"fungal",replicates:3,codes:["CAP","STI","MYC"],label:"原真菌3套9份",unitLabel:"子实体"};
}
export function microbeGroupTarget(group,rows=[]) {
  const data=group.data||group,parent=rows.find(row=>row.kind==="pairingGroup"&&row.id===data.pairingGroupId);
  return parent?microbePairingSpec(parent).replicates:data.targetReplicates||3;
}
export function fieldPointSamplingProgress(rows,pointId) {
  const local=pointId?rows.filter(r=>r.data.pointId===pointId):[];
  const config=rows.find(r=>r.kind==="point"&&r.id===pointId)?.data;
  const pairs=new Map(local.filter(r=>r.kind==="pairingGroup").map(r=>[r.id,r]));
  const groups=new Map(local.filter(r=>r.kind==="samplingGroup").map(r=>[r.id,r]));
  const tasks=new Map(),occupied=new Set();
  const valid=new Map(MICROBE_SAMPLE_TYPES.map(t=>[t.code,t.name]));
  const actual=r=>!["作废","不适用"].includes(r.data.sampleLifeStatus)&&(r.data.sampleStatus==="已采集"||["已采集","已入库","审核合格"].includes(r.data.sampleLifeStatus));
  const seasonOf=d=>["干季","湿季"].includes(d?.season)?d.season:"待核实";
  function task(d,group,keySeason) {
    const code=d.sampleTypeCode||group?.data.sampleTypeCode;
    if(!valid.has(code))return;
    const gid=d.samplingGroupId||group?.id||"",visit=d.eventId||d.visitId||group?.data.eventId||group?.data.visitId||"";
    const season=keySeason||seasonOf(d);
    const key=JSON.stringify([pointId,visit,season,gid,code]);
    const pair=pairs.get(group?.data.pairingGroupId||d.pairingGroupId);
    const expected=pair?microbePairingSpec(pair).replicates:group?microbeGroupTarget(group,local):3;
    if(!tasks.has(key))tasks.set(key,{code,name:valid.get(code),eventId:visit,season,groupId:gid,expected,collected:0,confirmed:0,repeats:new Map()});
    occupied.add(gid);return tasks.get(key);
  }
  let collected=0,blanks=0,unassigned=0;
  for(const row of local){
    const d=row.data;
    if(row.kind!=="sample"||!actual(row))continue;
    if(d.role==="空白对照"||d.originalClass==="空白对照"){blanks++;continue}
    collected++;
    const g=groups.get(d.samplingGroupId);
    const t=task(d,g);
    if(!t||!Number.isInteger(d.replicate)||d.replicate<1||d.replicate>t.expected){unassigned++;continue}
    if(t.repeats.has(d.replicate))t.repeats.set(d.replicate,null);
    else t.repeats.set(d.replicate,row);
  }
  for(const g of groups.values())if(!occupied.has(g.id))task(g.data,g);
  for(const r of local)if(r.kind==="samplingSlot"&&r.data.slotStatus!=="作废"&&!groups.has(r.data.samplingGroupId))task(r.data);
  // Only explicit wet-season BS plans are actionable. Never infer a seasonal
  // visit from a date or pool replicates across visits or groups.
  const tasksForPoint=[...tasks.values()];
  const types=tasksForPoint.map(({repeats,...t})=>{
    const unique=[...repeats.values()].filter(Boolean);
    const confirmed=unique.filter(r=>r.data.originalClass==="独立原始样品").length;
    const eligible=t.season!=="湿季"||t.code==="BS"&&config?.seasonPlan==="干湿两季";
    return {...t,eligible,collected:unique.length,confirmed,duplicates:repeats.size-unique.length,missing:Math.max(0,t.expected-confirmed)};
  });
  const wet=config?.seasonPlan==="干湿两季";
  if(wet&&!types.some(t=>t.season==="湿季"&&t.code==="BS"))types.push({code:"BS",name:"非根际土",season:"湿季",groupId:"",eventId:"",confirmed:0,collected:0,missing:3,expected:3,eligible:true,duplicates:0});
  const listed=types.filter(t=>t.eligible);
  const dryCodes=new Set(listed.filter(t=>t.season!=="湿季").map(t=>t.code));
  const readyTypes=[...dryCodes].filter(code=>listed.filter(t=>t.code===code).every(t=>!t.missing)).length;
  const pending=listed.reduce((n,t)=>n+t.missing,0);
  return {types:listed,typeCount:dryCodes.size,minimumTypes:6,maximumTypes:10,collected,blanks,unassigned,unconfigured:types.length-listed.length,confirmed:listed.reduce((n,t)=>n+t.confirmed,0),readyTypes,missing:pending,complete:dryCodes.size>=6&&dryCodes.size<=10&&!pending&&!unassigned&&types.length===listed.length};
}
export const MICROBE_SAMPLE_FIELDS=["samplingGroupId","pairingGroupId","samplingBodyId","sampleTypeCode","originalClass","sampleLifeStatus","independenceBasis","notApplicableReason","parameterVersionId","sopVersion"];
export const MICROBE_FIELDS={
  samplingGroup:["code","targetReplicates","pointId","visitId","pairingGroupId","sampleType","sampleTypeCode","date","people","groupStatus","independenceBasis","missingReason","parameterVersionId","sopVersion","notes","files"],
  pairingGroup:["code","pairingScheme","pointId","visitId","observationId","species","latin","date","people","groupStatus","independenceBasis","missingReason","parameterVersionId","sopVersion","reviewStatus","reviewer","notes","files"],
  samplingBody:["code","pointId","pairingGroupId","observationId","bodyOrdinal","bodyStatus","bodyFieldCode","lat","lng","elevation","substrate","distanceFromFirst","independenceBasis","missingReason","date","people","notes","files"]
};
export const MICROBE_OPTIONS={originalClass:["独立原始样品","空白对照","技术重复","分装样品","重复DNA提取","重复测序","待核实"],sampleLifeStatus:["待采集","已采集","已入库","审核合格","作废","不适用"],groupStatus:["计划中","采集中","部分完成","已完成","客观条件限制","待补采"],bodyStatus:["待现场选择","已现场确认","无法取得"]};
export const MICROBE_NUMERIC={bodyOrdinal:[1,4,"1"],targetReplicates:[3,4,"1"],distanceFromFirst:[0,1000000,"0.01"]};
export const MICROBE_RELATIONS={samplingGroupId:"samplingGroup",pairingGroupId:"pairingGroup",samplingBodyId:"samplingBody",parameterVersionId:"projectParameter"};
export const MICROBE_FIELD_NAMES={samplingGroupId:"动态采样组",pairingGroupId:"成套配对组",pairingScheme:"配套采样方案",targetReplicates:"本组重复数",samplingBodyId:"实际子实体或待选择位置",sampleTypeCode:"采样类型代码",originalClass:"原始样品与衍生材料类别",sampleLifeStatus:"采集与入库状态",independenceBasis:"独立采样单元依据",notApplicableReason:"不适用原因",parameterVersionId:"采用的项目参数版本",sopVersion:"采用的正式SOP版本（未定请留空）",groupStatus:"采样组状态",missingReason:"缺样或客观限制原因",bodyOrdinal:"配对套次／生物学重复序号",bodyStatus:"子实体选择状态",bodyFieldCode:"现场真实子实体编号",distanceFromFirst:"距第一子实体的实际距离（m）"};
export const MICROBE_TEXT_AREAS=["independenceBasis","notApplicableReason","missingReason"];
const microbePresent=value=>value!==null && value!==undefined && value!=="" && value!=="待核实";
const microbeUUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const microbeTypeName=(code,name)=>code==="LF"&&name==="植物叶片"?"植物":name;

export function validateMicrobeRecord(kind,data,rows) {
  const structuredSample=kind==="sample" && [data.samplingGroupId,data.pairingGroupId,data.samplingBodyId,data.sampleTypeCode,data.originalClass,data.sampleLifeStatus].some(microbePresent);
  if (!Object.hasOwn(MICROBE_FIELDS,kind) && !structuredSample) return data;
  if (!microbePresent(data.code)) throw new Error("请保留本条业务记录的唯一编号。");
  if (["samplingGroup","pairingGroup","samplingBody"].includes(kind) && !microbeUUID.test(data.pointId||"")) throw new Error("请选择现有采样位点；采样可使用全部163个位点。");
  if (kind==="samplingGroup" || kind==="sample" && data.sampleTypeCode) {
    const type=MICROBE_SAMPLE_TYPES.find(type=>type.code===data.sampleTypeCode);
    if (!type || type.name!==microbeTypeName(data.sampleTypeCode,data.sampleType)) throw new Error("新采样组需选择真实类型及对应业务代码。");
  }
  if (kind==="samplingBody") {
    if (!microbeUUID.test(data.pairingGroupId||"") || !Number.isInteger(data.bodyOrdinal) || data.bodyOrdinal<1 || data.bodyOrdinal>4) throw new Error("请选择配对组及其实际采样单元序号。");
    if (Number.isFinite(data.lat)!==Number.isFinite(data.lng)) throw new Error("子实体位置经纬度请同时填写或同时留空。");
    if (data.bodyStatus==="无法取得" && !microbePresent(data.missingReason)) throw new Error("无法取得子实体时请填写客观原因，不能用其他对象补凑。");
  }
  if (["samplingGroup","pairingGroup"].includes(kind) && ["客观条件限制","待补采"].includes(data.groupStatus) && !microbePresent(data.missingReason)) throw new Error("请说明缺样或客观限制原因；实际已采样品仍可保存。");
  if(kind==="pairingGroup"&&data.pairingScheme&&!["fungal4","water3"].includes(data.pairingScheme))throw new Error("配套采样方案无效。");
  if(kind==="samplingGroup"&&data.targetReplicates!=null&&![3,4].includes(data.targetReplicates))throw new Error("采样组重复数无效。");
  if (kind==="sample") {
    if (data.originalClass && !MICROBE_OPTIONS.originalClass.includes(data.originalClass)) throw new Error("原始或衍生材料分类无效。");
    if (data.sampleLifeStatus && !MICROBE_OPTIONS.sampleLifeStatus.includes(data.sampleLifeStatus)) throw new Error("采集与入库状态无效。");
    if (data.sampleLifeStatus==="不适用" && !microbePresent(data.notApplicableReason)) throw new Error("不适用需记录真实原因并提交技术人员审核，不能用无关材料补凑。");
    if (data.sampleLifeStatus==="作废" && !microbePresent(data.notes)) throw new Error("作废需保留原编号并填写原因。");
    if (data.samplingGroupId && (!Number.isInteger(data.replicate) || data.replicate<1 || data.replicate>4)) throw new Error("生物学重复序号无效；普通组3个重复，真菌配套组4个重复。");
    if (data.pairingGroupId && (!data.samplingBodyId || !["CAP","STI","MYC","FSB","WT","SED","SHS"].includes(data.sampleTypeCode))) throw new Error("成套样品需关联同一套次的实际采样单元及对应材料。");
    if (rows && data.samplingGroupId) {
      const group=rows.find(row=>row.kind==="samplingGroup" && row.id===data.samplingGroupId);
      if (!group || data.replicate>microbeGroupTarget(group,rows) || group.data.pointId!==data.pointId || microbeTypeName(group.data.sampleTypeCode,group.data.sampleType)!==microbeTypeName(data.sampleTypeCode,data.sampleType) || group.data.sampleTypeCode!==data.sampleTypeCode) throw new Error("采样组、实际位点及样品类型的对应关系需核对。");
    }
    if (rows && data.pairingGroupId) {
      const pairing=rows.find(row=>row.kind==="pairingGroup" && row.id===data.pairingGroupId),body=rows.find(row=>row.kind==="samplingBody" && row.id===data.samplingBodyId);
      if (!pairing || !microbePairingSpec(pairing).codes.includes(data.sampleTypeCode) || data.replicate>microbePairingSpec(pairing).replicates || pairing.data.pointId!==data.pointId || !body || body.data.pairingGroupId!==pairing.id || body.data.bodyOrdinal!==data.replicate) throw new Error("配套材料须沿用同一套次实际采样单元及原配对组，不能混配。");
    }
  }
  if (rows && ["samplingGroup","pairingGroup","samplingBody"].includes(kind)) {
    if (!rows.some(row=>row.kind==="point" && row.id===data.pointId)) throw new Error("所选位点尚未同步。");
    if (data.visitId) {
      const visit=rows.find(row=>row.kind==="monitoringVisit" && row.id===data.visitId);
      if (!visit || visit.data.pointId!==data.pointId) throw new Error("所选监测批次与实际位点不对应。");
    }
    if (data.observationId) {
      const observation=rows.find(row=>row.kind==="monitorObservation" && row.id===data.observationId),visit=rows.find(row=>row.kind==="monitoringVisit" && row.id===observation?.data.visitId);
      if (!observation || !visit || visit.data.pointId!==data.pointId || data.visitId && data.visitId!==visit.id) throw new Error("关联真菌观察记录与实际采样位点、批次不对应。");
    }
    if (data.pairingGroupId) {
      const parent=rows.find(row=>row.kind==="pairingGroup" && row.id===data.pairingGroupId);
      if (!parent || parent.data.pointId!==data.pointId) throw new Error("配对组与实际采样位点不对应。");
      const spec=microbePairingSpec(parent);
      if(kind==="samplingBody"&&data.bodyOrdinal>spec.replicates)throw new Error("采样单元序号超出原配套方案。");
      if(kind==="samplingGroup"&&(!spec.codes.includes(data.sampleTypeCode)||(data.targetReplicates||3)!==spec.replicates))throw new Error("配套组的材料类型或重复数与方案不一致。");
    }
  }
  if(kind==="samplingGroup"&&!data.pairingGroupId&&data.targetReplicates===4)throw new Error("普通采样组为3个重复；4个重复须使用真菌配套组。");
  if(kind==="sample"&&data.replicate===4&&!data.pairingGroupId)throw new Error("第4个重复仅适用于真菌配套组。");
  return data;
}
