export const TRAINING_SAMPLE_TYPES = { RS:"根际土", BS:"非根际土", DW:"腐木", LF:"叶片", RK:"岩石表面", CAP:"大型真菌菌盖", STI:"菌柄", MYC:"菌际土", WT:"水体" };
export const TRAINING_FIELDS = ["code","title","sampleType","sopVersion","date","people","trainingType","assessmentStatus","assessor","materialId","selfAcknowledged","favorite","evidenceLink","notes","files"];
export const TRAINING_OPTIONS = {
  trainingType:["SOP阅读","视频观看","知识练习","现场操作考核","项目资料","收藏"],
  assessmentStatus:["待学习","已自报阅读","已自报观看","练习答对","练习待复习","待考核","现场考核通过","需补训","资料已登记","已收藏","已取消收藏"]
};
export const TRAINING_FIELD_NAMES = { sopVersion:"采用的SOP版本",trainingType:"培训类型",assessmentStatus:"培训记录状态",assessor:"现场考核人",materialId:"培训资源编号",selfAcknowledged:"本人自报完成",favorite:"项目共享收藏" };
const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;
const externalLink = value => { try { const url=new URL(value); return url.protocol==="https:" && !url.username && !url.password; } catch { return false; } };
const trainingFileTypes={jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",webp:"image/webp",gif:"image/gif",heic:"image/heic",heif:"image/heif",tif:"image/tiff",tiff:"image/tiff",pdf:"application/pdf",docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",xlsx:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",xls:"application/vnd.ms-excel",csv:"text/csv",tsv:"text/tab-separated-values",txt:"text/plain",gpx:"application/gpx+xml",kml:"application/vnd.google-earth.kml+xml",fa:"text/plain",fna:"text/plain",fasta:"text/plain",ffn:"text/plain",gb:"text/plain",gbk:"text/plain",mp4:"video/mp4",webm:"video/webm",mov:"video/quicktime"};
export function validateTrainingData(value) {
  if (!value || typeof value!=="object" || Array.isArray(value)) throw new Error("培训记录格式无效。");
  const data={};
  for (const key of TRAINING_FIELDS.filter(key=>!["files","favorite","selfAcknowledged"].includes(key))) {
    const raw=value[key]??"";
    if (typeof raw!=="string" || raw.length>(key==="notes"?6000:key==="evidenceLink"?2000:300)) throw new Error("培训字段格式或长度无效。");
    data[key]=raw.trim();
  }
  for (const key of ["selfAcknowledged","favorite"]) {
    if (value[key]!==undefined && typeof value[key]!=="boolean") throw new Error("培训确认字段须为布尔值。");
    data[key]=value[key]===true;
  }
  const files=value.files??[];
  if (!Array.isArray(files) || files.length>16) throw new Error("每条培训记录最多16个附件。");
  data.files=files.map(file=>{
    const extension=String(file?.name||"").split(".").at(-1).toLowerCase();
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(file?.id||"") || typeof file.name!=="string" || file.name.length>230 || !Object.hasOwn(trainingFileTypes,extension) || trainingFileTypes[extension]!==file.type || !Number.isInteger(file.size) || file.size<1 || file.size>20*1024*1024) throw new Error("培训附件格式或大小无效，单文件最多20MB。");
    return {id:file.id,name:file.name,type:file.type,size:file.size};
  });
  if (!data.code || !data.title || !data.sopVersion || !Object.hasOwn(TRAINING_SAMPLE_TYPES,data.sampleType)) throw new Error("请填写培训编号、名称、九类样品类型及SOP版本。");
  if (!validDate(data.date)) throw new Error("请填写实际培训日期。");
  if (!TRAINING_OPTIONS.trainingType.includes(data.trainingType) || !TRAINING_OPTIONS.assessmentStatus.includes(data.assessmentStatus)) throw new Error("培训类型或状态无效。");
  if (data.evidenceLink && !externalLink(data.evidenceLink)) throw new Error("证明链接须为不含账户凭据的HTTPS地址。");
  const allowed={
    SOP阅读:["待学习","已自报阅读"],视频观看:["待学习","已自报观看"],知识练习:["练习答对","练习待复习"],
    现场操作考核:["待考核","现场考核通过","需补训"],项目资料:["资料已登记"],收藏:["已收藏","已取消收藏"]
  };
  if (!allowed[data.trainingType].includes(data.assessmentStatus)) throw new Error("培训类型与状态不对应。");
  if (["已自报阅读","已自报观看"].includes(data.assessmentStatus) && (!data.people || !data.selfAcknowledged)) throw new Error("自报完成须填写实际人员并主动勾选本人确认。");
  if (["知识练习","现场操作考核"].includes(data.trainingType) && !data.people) throw new Error("请填写参训人员。");
  if (data.assessmentStatus==="现场考核通过" && (!data.assessor || (!data.evidenceLink && !data.files.length) || !data.notes)) throw new Error("现场考核通过须有具名考核人、考核依据和说明；自报观看不能代替考核。");
  if (data.trainingType!=="收藏" && data.favorite) throw new Error("收藏标记仅用于共享收藏记录。");
  if (data.trainingType==="收藏" && data.favorite!==(data.assessmentStatus==="已收藏")) throw new Error("收藏状态与标记不一致。");
  return data;
}
export function trainingProgress(rows=[]) {
  const records=rows.filter(row=>row.kind==="trainingRecord" && row.data);
  const count=status=>records.filter(row=>row.data.assessmentStatus===status).length;
  return {records:records.length,selfReportedRead:count("已自报阅读"),selfReportedWatched:count("已自报观看"),practiceCorrect:count("练习答对"),practicalPassed:count("现场考核通过"),needsReview:count("练习待复习")+count("需补训"),formalSopApprovals:0};
}

