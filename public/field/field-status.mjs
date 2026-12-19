import {esc} from "./ui.mjs";
export const FIELD_STATUSES=["草稿","待补","已登记待核","边界待核","已完成"];
export const FIELD_STATUS_HELP="草稿：仅暂存，尚未进入对应处理流程；待补：所需资料缺失或处理失败；已登记待核：已录入资料，仍需审核或正式数据发布；边界待核：位点园界关系未确认；已完成：本栏目要求齐全。位点完成需类型与重复达标、园界现场核对且全部实采样品审核合格；气象完成需固定正式模型的日值完整，临时数据不计完成。";
export function fieldStatus({boundaryReview=false,actualSamples=0,registered=false,reviewReasons=[],hasDraft=false,approved=false}={}){
  if(boundaryReview)return "边界待核";
  if(!actualSamples)return hasDraft?"草稿":"待补";
  if(reviewReasons.length||!registered)return "待补";
  return approved?"已完成":"已登记待核";
}
export function fieldStatusBadge(status,title=""){
  const label=FIELD_STATUSES.includes(status)?status:"待补";
  return '<span class="field-state" data-field-state="'+label+'"'+(title?' title="'+esc(title)+'"':'')+'>'+label+'</span>';
}
