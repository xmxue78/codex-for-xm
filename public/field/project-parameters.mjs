import { btn, badge, esc, table, valuesList, today, download } from "./ui.mjs";
import { DEFAULT_PROJECT_PARAMETERS, PENDING_PARAMETER_LABELS, freshProjectParameters, validateProjectParameterData, outstandingProjectParameters, currentProjectParameter } from "./project-parameters-schema.mjs";
export { DEFAULT_PROJECT_PARAMETERS, freshProjectParameters, validateProjectParameterData, outstandingProjectParameters, currentProjectParameter } from "./project-parameters-schema.mjs";

const states={draft:"草稿",published:"已发布",archived:"已归档"};
const list = rows => rows.filter(row=>row.kind==="projectParameter" && row.data).sort((a,b)=>(b.updatedAt||"").localeCompare(a.updatedAt||""));
const action = (label,type,id,style="small") => btn(label,"parameter-"+type,{style,attrs:{"data-id":id}});
function knownRules() {
  return valuesList([["标准图库","大型真菌与地衣共 400 种 × 同一子实体 4 张 = 1600 张；物种现场动态发现"],["固定监测","52 个原位点 × 4 次 = 208 次；范围与日期现场确定"],["微生物样品","至少 3600 个；九类按实采统计，无固定配额，达标后可继续采集"],["独立重复与成套采集","每组 3 个独立生物学重复；CAP／STI／MYC 成套，3 套共 9 个样品"],["微气候","现场测量；不要求预设连续自动传感器"]]);
}
function pendingView(parameters) {
  return valuesList(Object.entries(PENDING_PARAMETER_LABELS).map(([key,label])=>[label,esc(parameters.pending?.[key] || "待确定")]));
}
function detail(row) {
  const d=row.data;
  return '<div class="modal-body">'+badge(states[d.parameterStatus])+'<h3>'+esc(d.code)+'</h3>'+valuesList([["发布审核人",esc(d.approvedBy||"尚未发布")],["发布日期",esc(d.publishedDate||"尚未发布")],["版本依据",esc(d.reason||"待填写")],["复制来源版本",esc(d.sourceVersionId||"首次登记")]])+knownRules()+'<h3>待确认事项及已登记标准</h3>'+pendingView(d.parameters)+(d.parameterStatus==="archived"?valuesList([["归档人",esc(d.archivedBy)],["归档日期",esc(d.archivedDate)],["归档原因",esc(d.archiveReason)]]):"")+'</div><div class="modal-foot">'+btn("关闭","close")+action("复制为新版本","copy",row.id)+'</div>';
}

export function renderParameterPage(ctx) {
  const rows=list(ctx.rows||[]),current=currentProjectParameter(rows),p=current?.data.parameters||DEFAULT_PROJECT_PARAMETERS,missing=outstandingProjectParameters(p);
  return '<div class="page-head"><div><h1>项目参数与版本</h1><p>已发布规则保留原版本；新标准经审核后另建版本，历史采样须关联当时适用版本。</p></div><div class="actions">'+action("新建参数草稿","new",undefined,"primary")+action("导出版本记录","export")+'</div></div>'+
    '<section class="card card-pad"><div class="card-head"><h2>项目已确定要求</h2>'+badge(current?"当前发布版本 "+current.data.code:"尚未登记发布版本",current?"info":"warn")+'</div>'+knownRules()+'<p class="fine muted">九类：'+esc(p.microbes.sampleTypes.join("、"))+'。参照库条目不计入现场实采成果。</p></section>'+
    '<section class="card card-pad pad-top"><h2>科研标准待确认：'+missing.length+' 项</h2><p class="callout warn">未确定项目保持“待确定”，不据此判定样品合格。发布版本可以保留待定项，发布不表示这些标准已获确认。</p>'+pendingView(p)+'</section>'+
    '<section class="card card-pad pad-top"><h2>参数版本记录</h2>'+(rows.length?table(["版本／状态","发布审核","版本依据／待定项","操作"],rows.map(row=>{
      const d=row.data;
      return [esc(d.code)+"<small>"+badge(states[d.parameterStatus]||"状态待核实")+"</small>",esc(d.approvedBy||"未发布")+"<small>"+esc(d.publishedDate||"")+"</small>",esc(d.reason||"未填写")+"<small>"+outstandingProjectParameters(d.parameters).length+" 项待确定</small>",action("查看","view",row.id)+(d.parameterStatus==="draft"?action("编辑草稿","edit",row.id)+action("审核发布","publish",row.id):action("复制新版本","copy",row.id)+(d.parameterStatus==="published"?action("归档","archive",row.id):""))];
    }),"项目参数版本"):"<p>尚未保存参数版本。可先建立草稿，已确定要求已列于上方。</p>")+'</section>';
}

function nextCode(rows) { let n=1; const codes=new Set(list(rows).map(row=>row.data.code)); while(codes.has("PARAM-"+String(n).padStart(3,"0"))) n++; return "PARAM-"+String(n).padStart(3,"0"); }
function field(label,name,value,type="text") { return '<label class="field"><span>'+esc(label)+'</span><input name="'+esc(name)+'" type="'+type+'" maxlength="300" value="'+esc(value||"")+'"></label>'; }
function note(label,name,value) { return '<label class="field full"><span>'+esc(label)+'</span><textarea name="'+esc(name)+'" rows="2" maxlength="2000">'+esc(value||"")+'</textarea></label>'; }
function form(data,mode) {
  const archive=mode==="archive";
  return '<form id="parameter-form"><div class="modal-body"><div id="parameter-error" class="form-error" role="alert" hidden></div>'+(archive?
    '<p>归档 '+esc(data.code)+' 后保留全部发布参数和审核信息。</p>'+field("归档人","archivedBy","")+field("归档日期","archivedDate",today(),"date")+note("归档原因","archiveReason",""):
    field("版本编号","code",data.code)+note("版本依据与变更原因","reason",data.reason)+'<details><summary>已确定规则（保留项目正式口径）</summary>'+knownRules()+'</details><h3>待确认标准</h3><p class="fine muted">仅填写已获得依据的标准；留空保存为待确定。不同样品类型请写清适用范围、单位及 SOP 版本。</p>'+Object.entries(PENDING_PARAMETER_LABELS).map(([key,label])=>note(label,"pending-"+key,data.parameters.pending[key])).join("")+
    (mode==="publish"?'<h3>审核发布</h3><p class="callout warn">请核对每个标准的依据。未填项继续标为待确定。</p>'+field("发布审核人","approvedBy",data.approvedBy)+field("发布日期","publishedDate",data.publishedDate||today(),"date"):""))+
    '</div><div class="modal-foot">'+btn("取消","close")+'<button class="button primary" type="submit">'+(archive?"确认归档":mode==="publish"?"保存并发布":"保存草稿")+'</button></div></form>';
}

export function createParameterController({modal,getRows,saveRecord,onSaved}) {
  let editing=null,busy=false;
  function open(mode,row) {
    if (["edit","publish"].includes(mode) && row?.data.parameterStatus!=="draft") throw new Error("请复制已发布版本后建立新草稿。");
    if (mode==="archive" && row?.data.parameterStatus!=="published") throw new Error("只有已发布版本可归档。");
    const clone=mode==="copy",data=row?structuredClone(row.data):{code:nextCode(getRows()),title:"项目参数",parameterStatus:"draft",approvedBy:"",publishedDate:"",reason:"",parameters:freshProjectParameters(),sourceVersionId:"",archivedBy:"",archivedDate:"",archiveReason:""};
    if (clone) Object.assign(data,{code:nextCode(getRows()),parameterStatus:"draft",approvedBy:"",publishedDate:"",reason:"",sourceVersionId:row.id,archivedBy:"",archivedDate:"",archiveReason:""});
    editing={row:clone?null:row,id:clone||!row?crypto.randomUUID():row.id,data,mode:clone?"new":mode};
    modal(mode==="archive"?"归档参数版本":mode==="publish"?"审核发布参数":"编辑参数草稿",form(data,editing.mode),{type:"parameter"});
  }
  async function submit(event) {
    if (event.target.id!=="parameter-form") return;
    event.preventDefault(); if (!editing || busy) return;
    const current=editing,formNode=event.target,values=new FormData(formNode),errorNode=formNode.querySelector("#parameter-error"),button=formNode.querySelector('[type="submit"]');
    busy=true;button.disabled=true;
    try {
      const data=structuredClone(current.data),previous=current.row?getRows().find(row=>row.kind==="projectParameter" && row.id===current.row.id):null;
      if (current.row && (!previous || previous.revision!==current.row.revision)) throw new Error("此版本已更新，请重新打开核对。");
      if (current.mode==="archive") {
        data.parameterStatus="archived";
        for (const key of ["archivedBy","archivedDate","archiveReason"]) data[key]=String(values.get(key)||"").trim();
      } else {
        data.code=String(values.get("code")||"").trim();data.reason=String(values.get("reason")||"").trim();
        for (const key of Object.keys(PENDING_PARAMETER_LABELS)) data.parameters.pending[key]=String(values.get("pending-"+key)||"").trim()||null;
        data.parameterStatus=current.mode==="publish"?"published":"draft";
        if (current.mode==="publish") for (const key of ["approvedBy","publishedDate"]) data[key]=String(values.get(key)||"").trim();
      }
      const clean=validateProjectParameterData(data,previous?.data);
      if (list(getRows()).some(row=>row.id!==current.id && row.data.code.normalize("NFKC").toLowerCase()===clean.code.normalize("NFKC").toLowerCase())) throw new Error("版本编号已存在，请使用新编号。");
      const saved=await saveRecord({kind:"projectParameter",id:current.id,base:previous?.revision||0,data:clean,action:previous?"更新":"创建",note:clean.parameterStatus==="archived"?clean.archiveReason:clean.reason});
      editing=null;
      const dialog=formNode.closest("dialog"); if (dialog?.open) dialog.close();
      await onSaved?.(saved);
    } catch(error) { errorNode.textContent=error.message;errorNode.hidden=false; }
    finally {busy=false;button.disabled=false;}
  }
  document.addEventListener("submit",submit);
  return { handle(actionName,button={}) {
    if (!actionName.startsWith("parameter-")) return false;
    const mode=actionName.slice(10),id=typeof button==="string"?button:button.dataset?.id,row=list(getRows()).find(item=>item.id===id);
    if (mode==="export") { download("项目参数版本.json",JSON.stringify({exportedAt:new Date().toISOString(),records:list(getRows())},null,2),"application/json;charset=utf-8"); return true; }
    if (mode==="new") open("new",null);
    else if (!row) throw new Error("参数版本不存在，请刷新后重试。");
    else if (mode==="view") modal("参数版本 · "+row.data.code,detail(row),{type:"parameter"});
    else if (["edit","copy","publish","archive"].includes(mode)) open(mode,row);
    else return false;
    return true;
  }, dispose() { document.removeEventListener("submit",submit); } };
}
