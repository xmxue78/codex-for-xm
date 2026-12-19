export const MONITORING_STATUSES=["未监测","监测中","已提交","待审核","已审核","已监测未检出"];
export const MONITORING_FIELDS={
  monitoringVisit:["code","pointId","fungalCode","visitNumber","monitoringStatus","date","people","startedAt","endedAt","weather","vegetation","habitat","surveyArea","monitoringRange","monitoringBoundaryStatus","referenceVisitId","rangeAdjustmentReason","monitoringMethod","reviewer","reviewNote","notes","files"],
  monitorObservation:["code","visitId","species","latin","morphotype","bodyCount","countMethod","substrate","growthStage","lat","lng","elevation","date","people","idStatus","idBasis","bodyId","notes","files"],
  monitorPhoto:["code","title","visitId","observationId","bodyId","date","people","photoLat","photoLng","photoElevation","photoTime","sha256","notes","files"]
};
export const MONITORING_OPTIONS={monitoringStatus:MONITORING_STATUSES,countMethod:["准确计数","估算计数","无法计数"],growthStage:["幼嫩期","发育期","成熟期","衰老期","腐败期","干枯状态","受损状态","无法确定"],monitoringBoundaryStatus:["现场待确定","现场已确认","参考首次范围","本次调整范围"]};
export const MONITORING_RELATIONS={visitId:"monitoringVisit",observationId:"monitorObservation",referenceVisitId:"monitoringVisit"};
export const MONITORING_NUMERIC={visitNumber:[1,4,"1"],bodyCount:[0,1000000000,"1"],surveyArea:[0,1000000000000,"any"],photoLat:[-90,90,"0.000001"],photoLng:[-180,180,"0.000001"],photoElevation:[-500,9000,"0.1"]};
export const MONITORING_FIELD_NAMES={fungalCode:"原真菌监测位点编号",visitNumber:"第几次监测",monitoringStatus:"监测任务状态",startedAt:"开始时间",endedAt:"结束时间",weather:"天气",surveyArea:"实际调查面积（m²）",monitoringRange:"实际调查范围与边界说明",monitoringBoundaryStatus:"调查范围状态",referenceVisitId:"参考监测范围",rangeAdjustmentReason:"范围调整原因",monitoringMethod:"实际调查方法",reviewNote:"审核意见与依据",visitId:"监测任务",morphotype:"临时形态种编号",bodyCount:"观察子实体数量",countMethod:"计数方式",growthStage:"生长状态",bodyId:"子实体编号或关联说明",observationId:"观察记录",photoLat:"照片拍摄纬度（WGS84）",photoLng:"照片拍摄经度（WGS84）",photoElevation:"照片拍摄海拔（m）",photoTime:"实际拍摄时间",sha256:"原文件SHA-256"};
export const MONITORING_DATES=["date"];
export const MONITORING_DATETIMES=["startedAt","endedAt","photoTime"];
export const MONITORING_TEXT_AREAS=["monitoringRange","rangeAdjustmentReason","reviewNote"];
const monitoringKnown=value=>value!==null && value!==undefined && value!=="" && value!=="待核实";
const monitoringUUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validateMonitoringRecord(kind,data,rows) {
  if (!Object.hasOwn(MONITORING_FIELDS,kind)) return data;
  if (!monitoringKnown(data.code)) throw new Error("监测业务编号待填写。");
  if (kind==="monitoringVisit") {
    if (!monitoringUUID.test(data.pointId||"") || !monitoringKnown(data.fungalCode) || !Number.isInteger(data.visitNumber) || data.visitNumber<1 || data.visitNumber>4) throw new Error("请选择原真菌监测位点及第1至4次监测。");
    if (data.code!==data.fungalCode+"-M"+String(data.visitNumber).padStart(2,"0")) throw new Error("监测编号必须沿用原真菌位点编号。");
    if (!MONITORING_STATUSES.includes(data.monitoringStatus)) throw new Error("请选择有效监测状态。");
    if (["已提交","待审核","已审核","已监测未检出"].includes(data.monitoringStatus) && (!monitoringKnown(data.date) || !monitoringKnown(data.people))) throw new Error("提交或确认监测结果前，请填写实际调查日期和人员。");
    if (data.monitoringStatus==="已监测未检出" && !monitoringKnown(data.notes)) throw new Error("已监测未检出需记录实际调查情况与未检出说明，不能代替尚未开展监测。");
    if (data.monitoringStatus==="已审核" && (!monitoringKnown(data.reviewer) || !monitoringKnown(data.reviewNote))) throw new Error("已审核需填写审核人员与依据；审核责任人待项目正式指定。");
    if (monitoringKnown(data.startedAt) && monitoringKnown(data.endedAt) && Date.parse(data.endedAt)<Date.parse(data.startedAt)) throw new Error("结束时间不得早于开始时间。");
    if (data.monitoringBoundaryStatus==="本次调整范围" && !monitoringKnown(data.rangeAdjustmentReason)) throw new Error("调整范围时请保留原范围并填写调整原因。");
    if (data.monitoringBoundaryStatus==="参考首次范围" && !data.referenceVisitId) throw new Error("请选择已确认的首次监测范围作为参考。");
    if (Number.isFinite(data.surveyArea) && data.surveyArea<=0) throw new Error("实际调查面积应大于零，未确定时请留空。");
    if (rows) {
      const point=rows.find(row=>row.kind==="point" && row.id===data.pointId);
      if (!point || point.data.fungalCode!==data.fungalCode) throw new Error("监测位点必须关联对应原真菌监测编号。");
      const visits=rows.filter(row=>row.kind==="monitoringVisit" && row.data.pointId===data.pointId && row.data.visitNumber===data.visitNumber);
      if (data.monitoringStatus==="已监测未检出" && visits.some(visit=>rows.some(row=>row.kind==="monitorObservation" && row.data.visitId===visit.id))) throw new Error("本次已有观察记录，不能标记为已监测未检出。");
      if (data.referenceVisitId) {
        const reference=rows.find(row=>row.kind==="monitoringVisit" && row.id===data.referenceVisitId);
        if (!reference || reference.data.pointId!==data.pointId || reference.data.visitNumber!==1 || reference.data.monitoringBoundaryStatus!=="现场已确认") throw new Error("仅可参考同一位点现场已确认的首次调查范围。");
      }
    }
  } else {
    if (!monitoringUUID.test(data.visitId||"")) throw new Error("请关联有效监测任务。");
    const visit=rows?.find(row=>row.kind==="monitoringVisit" && row.id===data.visitId);
    if (rows && !visit) throw new Error("关联的监测任务未找到。");
    if (visit && ["未监测","已监测未检出"].includes(visit.data.monitoringStatus)) throw new Error("请先将任务设为监测中；未监测或未检出任务不能登记观察及照片。");
    if (kind==="monitorObservation") {
      if (![data.species,data.latin,data.morphotype].some(monitoringKnown)) throw new Error("请填写物种名称、学名或临时形态种编号；无法定种时不要猜测。");
      if (data.idStatus==="已确认" && !monitoringKnown(data.idBasis)) throw new Error("确认鉴定时请记录真实鉴定依据，未核实的结果保留待鉴定。");
      if (!MONITORING_OPTIONS.countMethod.includes(data.countMethod)) throw new Error("请选择准确计数、估算计数或无法计数。");
      if (data.countMethod==="无法计数") { if (Number.isFinite(data.bodyCount)) throw new Error("无法计数时数量应留空，不记为零。"); }
      else if (!Number.isInteger(data.bodyCount) || data.bodyCount<1) throw new Error("准确或估算的子实体数量应填写正整数。");
      if (Number.isFinite(data.lat)!==Number.isFinite(data.lng)) throw new Error("观察坐标的经纬度请同时填写或同时留空。");
    } else {
      if (!Array.isArray(data.files) || data.files.length!==1 || !data.files[0].type?.startsWith("image/")) throw new Error("每条监测照片记录对应一张原图，可增加任意多条照片记录。");
      if (!/^[a-f0-9]{64}$/i.test(data.sha256||"")) throw new Error("照片原文件校验码无效，请重新选择文件。");
      if (!monitoringUUID.test(data.observationId||"")) throw new Error("照片需关联一条观察记录。");
      if (Number.isFinite(data.photoLat)!==Number.isFinite(data.photoLng)) throw new Error("照片拍摄经纬度请同时填写或同时留空。");
      if (rows) {
        const observation=rows.find(row=>row.kind==="monitorObservation" && row.id===data.observationId);
        if (!observation || observation.data.visitId!==data.visitId) throw new Error("照片与观察记录必须属于同一次监测。");
        if (rows.some(row=>row.kind==="monitorPhoto" && row.data.sha256===data.sha256 && row.data.visitId!==data.visitId)) throw new Error("该照片已用于其他监测批次，不能冒充本次现场照片。");
      }
    }
  }
  return data;
}
