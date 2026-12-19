import { PLANNED_POINTS } from "./planned-points.mjs";
import { displayPlanRecord } from "./plan.mjs";
import { esc } from "./ui.mjs";
export const pointKey = value => String(value??"").normalize("NFKC").trim().toUpperCase().replace(/[‐‑‒–—―−﹘﹣－]/g,"-");
const byId=new Map(PLANNED_POINTS.map(p=>[p.id,p]));
const codes=new Map();
for(const row of PLANNED_POINTS) {
  for (const key of new Set([row.data.code,row.data.fungalCode].map(pointKey).filter(Boolean))) {
    if(!codes.has(key))codes.set(key,[]);
    codes.get(key).push(row);
  }
}
export function matchesPlan(local,seed=byId.get(local?.id)) {
  if(!seed||!local||local.id!==seed.id||local.kind!=="point")return false;
  const a=displayPlanRecord(local).data,b=seed.data;
  return ["plannedId","code","lng","lat"].every(k=>a[k]===b[k]) && (a.fungalCode||"")===(b.fungalCode||"");
}
export function quickPointChoices(rows=[]){
 const found=new Map(rows.filter(r=>r.kind==="point").map(r=>[r.id,r]));
 return PLANNED_POINTS.map(p=>found.has(p.id)?displayPlanRecord(found.get(p.id)):p);
}
export function resolveQuickPoint(rows,query) {
 const key=pointKey(query),matches=codes.get(key)||[];
 if(!key)throw Error("请输入采样点编号。");
 if(!matches.length)throw Error("当前方案没有此编号，请核对物理点号或真菌样线号。");
 if(matches.length!==1)throw Error("编号对应多个位点，请核对后重试。");
 const seed=matches[0],local=rows.filter(p=>p.kind==="point"&&p.id===seed.id);
 if(local.length!==1||!matchesPlan(local[0],seed))throw Error("位点版本或坐标未核对，请先检查离线方案。");
 const other=rows.some(p=>p.kind==="point"&&p.id!==seed.id&&byId.has(p.id)&&[displayPlanRecord(p).data.code,p.data.fungalCode].some(v=>pointKey(v)===key));
 if(other)throw Error("本机编号存在歧义，请核对方案。");
 return displayPlanRecord(local[0]);
}
export const activeCode=p=>p?p.data.code+(p.data.fungalCode&&p.data.fungalCode!==p.data.code?"（"+p.data.fungalCode+"）":""):"";
export function renderQuickPointPicker(ctx) {
 const d=ctx.quick||{};
 return '<form id="quick-point-search-form" class="q-search" autocomplete="off"><label for="q-number">采样点编号</label><div><input id="q-number" type="text" data-quick-point-search autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" inputmode="text" enterkeyhint="go" maxlength="32" value="'+esc(d.pointQuery||"")+'" placeholder="输入点号或样线号" aria-describedby="q-point-error"><button type="submit" class="q-primary">确认位点</button></div><p role="alert" id="q-point-error"></p></form>';
}
