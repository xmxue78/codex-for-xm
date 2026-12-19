export const LABEL_EXPORT_FIELDS=[
  ["标签编号","serial"],["标签UUID","labelId"],["二维码链接","qrURL"],["服务器标签状态","labelStatus"],["绑定核对","bindingCheck"],["调查小组","team"],["标签预分配时间","labelCreatedAt"],
  ["样品UUID","sampleId"],["样品业务编号","sampleCode"],["九类样品代码","sampleTypeCode"],["样品类型","sampleType"],["原采集状态","sampleStatus"],["样品流转状态","sampleLifeStatus"],["原始或衍生材料类别","originalClass"],["质控类型","role"],
  ["采样季节","season"],["采样日期","date"],["采样人员","people"],["采样批次","batch"],["采样组编号或UUID","samplingGroup"],["生物学重复序号","replicate"],["配对组编号或UUID","pairingGroup"],["采样子实体编号或UUID","samplingBody"],["子实体现场确认","bodyStatus"],["物种名称","species"],["拉丁学名","latin"],
  ["位点UUID","pointId"],["位点原编号","pointCode"],["真菌监测位点编号","fungalCode"],["网格号","grid"],["调查区域","region"],["位点纬度WGS84（非逐样实测）","pointLat"],["位点经度WGS84（非逐样实测）","pointLng"],["位点海拔m","pointElevation"],["位点坐标来源","pointCoordSource"],
  ["配对子实体实际纬度WGS84","bodyLat"],["配对子实体实际经度WGS84","bodyLng"],["配对子实体海拔m","bodyElevation"],["样品保存方式","preservation"],["样品保存位置","storage"],["样品审核状态","reviewStatus"],["样品备注","notes"]
];
const labelExportUUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const labelExportKey=value=>typeof value==="string"?value.toLowerCase():"";
const labelExportValue=(row,key)=>{const value=row?.data?.[key];return value==null || ["待核实","待确认","待确定","待补充"].includes(value)?"":value;};
const labelExportNumber=(row,key,min,max)=>{const value=row?.data?.[key];return typeof value==="number" && Number.isFinite(value) && value>=min && value<=max?value:"";};
function labelExportIndex(rows) {
  const records=new Map(),samples=new Map();
  for(const row of rows) {
    if(!row || typeof row.id!=="string" || !row.data)continue;
    const key=row.kind+":"+labelExportKey(row.id);records.set(key,[...(records.get(key)||[]),row]);
    if(row.kind==="sample" && typeof row.data.labelId==="string") {
      const id=labelExportKey(row.data.labelId);samples.set(id,[...(samples.get(id)||[]),row]);
    }
  }
  return {records,samples};
}
export function labelExportRows(labels,rows,origin) {
  if(!Array.isArray(labels) || !Array.isArray(rows))throw new Error("标签和样品记录须为数组。");
  let base;try{base=new URL(origin);}catch{throw new Error("请提供实际网站origin以生成本站二维码链接。");}
  if(!["https:","http:"].includes(base.protocol) || base.username || base.password)throw new Error("二维码链接须使用实际HTTP/HTTPS网站origin。");
  const {records,samples}=labelExportIndex(rows),ids=new Set(),serials=new Set();
  const unique=(kind,id)=>{const matches=records.get(kind+":"+labelExportKey(id))||[];return matches.length===1?matches[0]:null;};
  const identity=(kind,id)=>id?labelExportValue(unique(kind,id),"code")||id:"";
  for(const label of labels){
    if(!label || !labelExportUUID.test(label.id||"") || !Number.isSafeInteger(label.serial) || label.serial<1)throw new Error("标签须有真实UUID和正整数流水号，不能按导出行号补造。");
    if(ids.has(labelExportKey(label.id)) || serials.has(label.serial))throw new Error("标签UUID或流水号重复，请刷新核对后导出。");
    ids.add(labelExportKey(label.id));serials.add(label.serial);
  }
  return [LABEL_EXPORT_FIELDS.map(([title])=>title),...[...labels].sort((a,b)=>a.serial-b.serial).map(label=>{
    const registryId=typeof label.sample_id==="string"?label.sample_id:"";
    const matching=[...new Set([...(samples.get(labelExportKey(label.id))||[]),...(records.get("sample:"+labelExportKey(registryId))||[])])];
    const candidate=matching.length===1?matching[0]:null;
    const conflict=matching.length>1 || !!candidate && (registryId && labelExportKey(candidate.id)!==labelExportKey(registryId) || candidate.data.labelId && labelExportKey(candidate.data.labelId)!==labelExportKey(label.id) || candidate.data.serial!=null && candidate.data.serial!==label.serial);
    const registryValid=labelExportUUID.test(registryId),sample=registryValid && !conflict?candidate:null;
    let bindingCheck=conflict?"关联冲突，待核查":sample?label.status==="已绑定"?"已绑定且样品记录可见":"样品关系已登记，标签状态待核对":registryId?registryValid?"服务器已绑定，样品记录未载入":"绑定标识无效，待核查":matching.length?"本机关联尚未获服务器绑定，待同步核对":label.status==="已绑定"?"标记已绑定，样品关系待核查":"未绑定样品";
    if(label.status==="作废")bindingCheck="作废标签"+(matching.length||registryId?"仍有关联，待核查":"，不用于新样品");
    const pointId=labelExportValue(sample,"pointId"),point=unique("point",pointId),bodyId=labelExportValue(sample,"samplingBodyId"),body=unique("samplingBody",bodyId);
    const actual={serial:String(label.serial).padStart(4,"0"),labelId:label.id,qrURL:new URL("/#labels/"+label.id,base.origin).href,labelStatus:label.status??"",bindingCheck,team:label.team??"",labelCreatedAt:label.created_at??"",sampleId:registryValid?registryId:""};
    if(sample)Object.assign(actual,{
      sampleCode:labelExportValue(sample,"code"),sampleTypeCode:labelExportValue(sample,"sampleTypeCode"),sampleType:labelExportValue(sample,"sampleType"),sampleStatus:labelExportValue(sample,"sampleStatus"),sampleLifeStatus:labelExportValue(sample,"sampleLifeStatus"),originalClass:labelExportValue(sample,"originalClass"),role:labelExportValue(sample,"role"),
      season:labelExportValue(sample,"season"),date:labelExportValue(sample,"date"),people:labelExportValue(sample,"people"),batch:labelExportValue(sample,"batch"),samplingGroup:identity("samplingGroup",sample.data.samplingGroupId)||labelExportValue(sample,"groupCode"),replicate:labelExportValue(sample,"replicate"),pairingGroup:identity("pairingGroup",sample.data.pairingGroupId),samplingBody:identity("samplingBody",bodyId),bodyStatus:labelExportValue(body,"bodyStatus"),species:labelExportValue(sample,"species"),latin:labelExportValue(sample,"latin"),
      pointId,pointCode:labelExportValue(point,"code"),fungalCode:labelExportValue(point,"fungalCode"),grid:labelExportValue(point,"grid"),region:labelExportValue(point,"region"),pointLat:labelExportNumber(point,"lat",-90,90),pointLng:labelExportNumber(point,"lng",-180,180),pointElevation:labelExportNumber(point,"elevation",-500,9000),pointCoordSource:labelExportValue(point,"coordSource"),
      bodyLat:labelExportNumber(body,"lat",-90,90),bodyLng:labelExportNumber(body,"lng",-180,180),bodyElevation:labelExportNumber(body,"elevation",-500,9000),preservation:labelExportValue(sample,"preservation"),storage:labelExportValue(sample,"storage"),reviewStatus:labelExportValue(sample,"reviewStatus"),notes:labelExportValue(sample,"notes")
    });
    return LABEL_EXPORT_FIELDS.map(([,key])=>actual[key]??"");
  })];
}

