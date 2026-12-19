import { microbeGroupTarget, microbePairingSpec } from "./microbe-schema.mjs";
import {parseFieldNumber} from "./numbering.mjs";
import { TERRAIN_FIELDS,TERRAIN_NUMERIC,TERRAIN_OPTIONS,TERRAIN_FIELD_NAMES,preserveTerrainFields,validateTerrainData } from "./terrain-schema.mjs";

export const QUICK_FIELDS={
  samplingEvent:["environmentPhotoId","code","pointId","gpsWaypointId","pendingWaypointName","startedAt","endedAt","eventStatus","people","samplingTeam","reviewerName","reviewerNotes","reviewedAt","weather","habitat","vegetation","dominantTrees","canopyPercent","vegetationCoverPercent","slopeDegrees","slopeAspect","disturbance","notes","files"],
  samplingSlot:["code","pointId","eventId","samplingGroupId","pairingGroupId","samplingBodyId","sampleType","sampleTypeCode","replicate","slotStatus","missingReason","substrate","microhabitat","depthCm","notes","files"],
  fieldPhoto:["photoEnvironment","code","pointId","eventId","samplingGroupId","pairingGroupId","samplingBodyId","samplingSlotId","sampleId","photoCategory","date","people","sha256","notes","files"]
};
export const QUICK_SAMPLE_FIELDS=["numberingMode","fieldLabel","eventId","samplingSlotId","gpsWaypointId","pendingWaypointName","samplingTeam","labelConfirmation","substrate","microhabitat","depthCm"];
export const QUICK_OPTIONS={
  eventStatus:["进行中","已结束"],slotStatus:["待采样","缺失","待补采","作废"],
  photoCategory:["采样点环境","植被及生境","样品基质","样品","土壤样品","大型真菌特征","样品编号","土壤仪器读数","水质仪器读数"],
  weather:["晴","多云","阴","小雨","中雨","大雨","雾","其他"],
  slopeAspect:["平地","北","东北","东","东南","南","西南","西","西北"],disturbance:["未见明显干扰","轻度","中度","重度","待核实"],
  labelConfirmation:["待核对","已核对实体标签","已核对手填编号"]
};
export const QUICK_RELATIONS={eventId:"samplingEvent",samplingSlotId:"samplingSlot",gpsWaypointId:"gpsWaypoint"};
export const QUICK_NUMERIC={canopyPercent:[0,100,"any"],vegetationCoverPercent:[0,100,"any"],slopeDegrees:[0,90,"any"],depthCm:[0,10000,"any"]};
export const QUICK_FIELD_NAMES={fieldLabel:"现场样品编号（可含前缀）",reviewerName:"审核人姓名",reviewerNotes:"审核修改说明",reviewedAt:"最近审核保存时间",eventId:"本次采样事件",samplingSlotId:"待采样位置",gpsWaypointId:"实际GPS航点",pendingWaypointName:"待回传的GPS航点名称",samplingTeam:"采样队伍",labelConfirmation:"实体标签核对",eventStatus:"本次采样状态",slotStatus:"待采样位置状态",photoCategory:"照片类别",dominantTrees:"优势树种",canopyPercent:"林分郁闭度（%）",vegetationCoverPercent:"植被盖度（%）",slopeDegrees:"坡度（°）",slopeAspect:"坡向",disturbance:"人为干扰",microhabitat:"独立样品微生境",depthCm:"实际采样深度（cm）"};
QUICK_FIELDS.samplingEvent.push(...TERRAIN_FIELDS);
Object.assign(QUICK_NUMERIC,TERRAIN_NUMERIC);Object.assign(QUICK_OPTIONS,TERRAIN_OPTIONS);Object.assign(QUICK_FIELD_NAMES,TERRAIN_FIELD_NAMES);
const quickUUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const quickHas=value=>value!==null&&value!==undefined&&value!==""&&value!=="待核实";
const quickTime=value=>typeof value==="string"&&/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value.slice(0,10)+"T00:00:00Z").toISOString().slice(0,10)===value.slice(0,10);
export function validateQuickData(kind,value,previous) {
  if(!Object.hasOwn(QUICK_FIELDS,kind)||!value||typeof value!=="object"||Array.isArray(value))throw new Error("快速采样记录格式无效。");
  if(kind==="samplingEvent")value=preserveTerrainFields(value,previous);
  const data={};
  for(const key of QUICK_FIELDS[kind]) {
    const raw=value[key];
    if(key==="environmentPhotoId"){
      const ref=raw??previous?.data?.[key]??previous?.[key];
      if(ref){if(!quickUUID.test(ref))throw Error("照片引用无效");data[key]=ref}continue;
    }
    if(key==="photoEnvironment"){const env=raw??previous?.data?.[key]??previous?.[key];if(env!=null){if(typeof env!=="string"||env.length>60000||JSON.parse(env)?.version!==1)throw Error("照片环境记录格式无效");data[key]=env;}continue;}
    if(key==="files"){
      if(raw!=null&&(!Array.isArray(raw)||raw.length>16))throw new Error("每条快速采样记录最多16个原始附件。");
      data.files=(raw||[]).map(file=>{if(!quickUUID.test(file?.id||"")||typeof file.name!=="string"||!file.name.trim()||file.name.length>230||typeof file.type!=="string"||!Number.isInteger(file.size)||file.size<1||file.size>20*1024*1024)throw new Error("原始附件信息无效或超过20 MB。");return {id:file.id,name:file.name,type:file.type,size:file.size};});continue;
    }
    if(Object.hasOwn(QUICK_NUMERIC,key)||key==="replicate"){
      const range=key==="replicate"?[1,4]:QUICK_NUMERIC[key];
      if(raw==null||raw===""){data[key]=null;continue;}
      if(typeof raw!=="number"||!Number.isFinite(raw)||raw<range[0]||raw>range[1]||key==="replicate"&&!Number.isInteger(raw))throw new Error((QUICK_FIELD_NAMES[key]||key)+"数值无效。");
      data[key]=raw;continue;
    }
    if(raw!=null&&(typeof raw!=="string"||raw.length>(["notes","missingReason","reviewerNotes"].includes(key)?2000:300)))throw new Error("采样字段格式或长度无效。");
    data[key]=String(raw||"").trim();
    if(Object.hasOwn(QUICK_OPTIONS,key)&&data[key]&&!QUICK_OPTIONS[key].includes(data[key]))throw new Error("请选择有效的采样状态或照片类别。");
  }
  if(!data.code||!quickUUID.test(data.pointId||""))throw new Error("请保留业务编号并关联采样点。");
  for(const key of ["eventId","samplingGroupId","pairingGroupId","samplingBodyId","samplingSlotId","sampleId","gpsWaypointId"])if(data[key]&&!quickUUID.test(data[key]))throw new Error("采样关联标识无效。");
  if(kind==="samplingEvent"){
    validateTerrainData(data);
    if(data.reviewedAt&&!quickTime(data.reviewedAt))throw new Error("审核保存时间格式无效。");
    if(!quickTime(data.startedAt))throw new Error("采样事件须记录实际开始时间。");
    if(data.endedAt&&(!quickTime(data.endedAt)||Date.parse(data.endedAt)<Date.parse(data.startedAt)))throw new Error("采样结束时间应晚于开始时间。");
    if(data.eventStatus==="已结束"&&!data.endedAt)throw new Error("结束当前采样点前请记录结束时间。");
  } else if(!data.eventId)throw new Error("请关联实际采样事件。");
  if(kind==="samplingSlot"){
    if(!data.samplingGroupId||!Number.isInteger(data.replicate)||!data.sampleTypeCode||!data.sampleType)throw new Error("待采样位置须关联采样组、真实类型及对应重复序号。");
    if(["缺失","待补采","作废"].includes(data.slotStatus)&&!data.missingReason)throw new Error("缺样、作废或待补采须保留实际原因。");
  }
  if(kind==="fieldPhoto"&&(!data.photoCategory||!/^[a-f0-9]{64}$/i.test(data.sha256)||data.files.length!==1||!data.files[0].type?.startsWith("image/")))throw new Error("每条照片须有类别、一张原图及真实原图校验码。");
  const prior=previous?.data||previous;
  if(prior&&["code","pointId",...(kind==="samplingEvent"?["startedAt"]:["eventId","samplingGroupId","pairingGroupId","samplingBodyId","samplingSlotId","sampleId",...(kind==="samplingSlot"?["sampleTypeCode","sampleType","replicate"]:[])])].some(key=>String(prior[key]??"")!==String(data[key]??"")))throw new Error("已登记采样事件、照片或重复关系不能改挂其他位点或采样组。");
  if(prior&&kind==="fieldPhoto"&&(prior.sha256!==data.sha256||JSON.stringify(prior.files)!==JSON.stringify(data.files)))throw new Error("照片原件不可覆盖替换，请另存一条新照片记录。");
  return data;
}
export function validateQuickLinks(kind,data,rows) {
  const find=(type,id)=>rows.find(row=>row.kind===type&&row.id===id);
  if(kind==="sample"&&data.numberingMode==="manual-3600"&&(!quickManualCode(data.code)||data.code!==quickManualCode(data.code)||data.serial!==Number(data.code)||data.labelConfirmation!=="已核对手填编号"))throw new Error("请手动填写1–3600的样品编号并核对；编号与流水序号须一致。");
  if(kind==="sample"&&data.fieldLabel){const parsed=parseFieldNumber(data.fieldLabel);if(!parsed||parsed.code!==data.code||parsed.serial!==data.serial)throw Error("现场编号的数字尾号须与1–3600全项目流水号一致。");}
  if(data.eventId){const event=find("samplingEvent",data.eventId);if(!event||event.data.pointId!==data.pointId)throw new Error("采样事件与实际位点不一致。");}
  if(data.gpsWaypointId){const gps=find("gpsWaypoint",data.gpsWaypointId);if(!gps||gps.data.pointId!==data.pointId||gps.data.matchStatus!=="已人工确认"||gps.data.coordinateSystem!=="WGS84"||!Number.isFinite(gps.data.lat)||!Number.isFinite(gps.data.lng))throw new Error("GPS航点须人工确认真实WGS84坐标并关联当前位点；未回传可先填写航点名称。");}
  if(data.samplingGroupId){
    const group=find("samplingGroup",data.samplingGroupId);
    if(!group||data.replicate&&data.replicate>microbeGroupTarget(group,rows)||group.data.pointId!==data.pointId||group.data.eventId!==data.eventId||data.sampleTypeCode&&group.data.sampleTypeCode!==data.sampleTypeCode||data.pairingGroupId&&group.data.pairingGroupId!==data.pairingGroupId)throw new Error("采样记录或照片与采样组不一致。");
  }
  if(data.pairingGroupId){const pair=find("pairingGroup",data.pairingGroupId);if(!pair||pair.data.pointId!==data.pointId||pair.data.eventId!==data.eventId)throw new Error("配对组与实际采样事件不一致。");const spec=microbePairingSpec(pair);if(data.sampleTypeCode&&!spec.codes.includes(data.sampleTypeCode)||data.replicate&&data.replicate>spec.replicates)throw new Error("配套材料或套次超出配套组范围。");}
  if(data.samplingBodyId){const body=find("samplingBody",data.samplingBodyId);if(!body||body.data.pointId!==data.pointId||data.pairingGroupId&&body.data.pairingGroupId!==data.pairingGroupId||data.replicate&&body.data.bodyOrdinal!==data.replicate)throw new Error("实际子实体与配对套次不一致。");}
  if(kind==="fieldPhoto"){
    for(const [field,type] of [["samplingSlotId","samplingSlot"],["sampleId","sample"]])if(data[field]){const target=find(type,data[field]);if(!target||target.data.eventId!==data.eventId||target.data.pointId!==data.pointId||data.samplingGroupId&&target.data.samplingGroupId!==data.samplingGroupId||data.samplingSlotId&&field==="sampleId"&&target.data.samplingSlotId!==data.samplingSlotId)throw new Error("照片与实际样品或待采样位置不一致。");}
  }
  if(kind==="sample"&&data.samplingSlotId){
    const slot=find("samplingSlot",data.samplingSlotId);
    if(!slot||["eventId","pointId","samplingGroupId","pairingGroupId","sampleTypeCode","sampleType","replicate","samplingBodyId"].some(key=>String(slot.data[key]??"")!==String(data[key]??"")))throw new Error("实体样品与原待采样位置或生物学重复不一致。");
    if(slot.data.slotStatus==="作废")throw new Error("该待采样位置已作废，请建立补采记录。");
  }
  return data;
}

export function quickManualCode(value) {
  const text=String(value??"").trim();
  return /^\d{1,4}$/.test(text)&&Number(text)>=1&&Number(text)<=3600?String(Number(text)).padStart(4,"0"):null;
}
