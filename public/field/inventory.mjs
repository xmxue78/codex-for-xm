import { btn, badge, esc, options, table, valuesList, localDateTime, timeLabel } from "./ui.mjs";
import { fileDraft } from "./storage.mjs";
import { currentProjectParameter } from "./project-parameters-schema.mjs";
import { INVENTORY_FIELDS, INVENTORY_FIELD_NAMES, INVENTORY_NUMERIC, validateInventoryCollection, inventoryWells, inventoryRowLabel, inventoryLookup, inventorySummary, coldChainDurationHours, inventoryTemperatureNote } from "./inventory-schema.mjs";
export { inventoryLookup, inventorySummary, coldChainDurationHours } from "./inventory-schema.mjs";
const of=(rows,kind)=>rows.filter(row=>row.kind===kind&&row.data);
const act=(label,action,id,extra={},style="small")=>btn(label,"inventory-"+action,{style,attrs:{"data-id":id,...Object.fromEntries(Object.entries(extra).map(([key,value])=>["data-"+key,value]))}});
const sampleName=row=>row?((Number.isSafeInteger(row.data.serial)?"流水 "+String(row.data.serial).padStart(4,"0")+" · ":"")+(row.data.code||row.id)):"样品待核查";
const boxName=row=>row?[row.data.lab,row.data.freezer,row.data.rack,row.data.code].filter(Boolean).join(" / "):"冻存盒待核查";
const time=value=>value?timeLabel(value):"未填写";
const temperature=value=>Number.isFinite(value)?value+" ℃":"未填写";
function coldParent(row,rows) {
  const transfer=rows.find(item=>item.kind==="transfer"&&item.id===row.data.transferId),sample=rows.find(item=>item.kind==="sample"&&item.id===(row.data.sampleId||transfer?.data.sampleId));
  return sampleName(sample)+(transfer?" · 交接 "+(transfer.data.time?time(transfer.data.time):transfer.id.slice(0,8)):"");
}

export function renderInventoryPage(ctx) {
  const rows=ctx.rows||[],s=inventorySummary(rows),matches=inventoryLookup(rows,ctx.filters?.q),policy=currentProjectParameter(rows)?.data.parameters;
  return '<div class="page-head"><div><h1>样品库存与冷链</h1><p>实验室、保存设备、层架、冻存盒及孔位逐级关联真实样品。</p></div><div class="actions">'+act("登记冻存盒","new-box",undefined,{},"primary")+act("登记入库","new-placement")+act("登记冷链记录","new-cold")+'</div></div>'+
    '<div class="stat-grid">'+[["冻存盒",s.boxCount],["在库样品",s.registeredSamples],["已登记占用孔位",s.occupiedWells+" / "+s.totalWells],["冷链记录",s.coldChainCount]].map(([title,value])=>'<section class="card card-pad"><h3>'+title+'</h3><strong>'+value+'</strong></section>').join("")+'</div><p class="callout">'+esc(inventoryTemperatureNote(policy))+' 库位登记不新增采集样品，不改变采样或验收数量。</p>'+
    '<section class="card card-pad"><label class="field"><span>查找样品位置</span><input type="search" data-filter="q" value="'+esc(ctx.filters?.q||"")+'" placeholder="流水序号、业务编号或样品标识"></label>'+matches.map(({sample,placements,legacyStorage})=>{
      const active=placements.filter(row=>row.data.placementStatus==="在库");
      return '<div class="card-pad"><h3>'+esc(sampleName(sample))+'</h3><p>'+esc(active.length?active.map(row=>boxName(rows.find(box=>box.kind==="storageBox"&&box.id===row.data.boxId))+" / "+row.data.wellCode).join("；"):"尚无结构化在库记录")+'</p>'+(legacyStorage?'<p class="fine muted">原样品保存位置文字：'+esc(legacyStorage)+'。尚未登记入库时，不据此推断冻存盒或孔位。</p>':"")+'<div class="actions">'+act("登记此样品入库","place-sample",sample.id)+act("记录保存运输情况","cold-sample",sample.id)+'</div></div>';
    }).join("")+(ctx.filters?.q&&!matches.length?"<p>未找到匹配样品。</p>":"")+'</section>'+
    '<section class="card card-pad pad-top"><h2>冻存盒</h2>'+(s.boxes.length?table(["实验室／设备／层架","冻存盒／布局","实际温度","操作"],s.boxes.map(box=>[esc(boxName(box)),esc(box.data.code)+"<small>"+box.data.layoutRows+" × "+box.data.layoutColumns+" = "+inventoryWells(box).length+" 孔</small>",esc(temperature(box.data.actualTemperature)),act("查看实际孔位","box",box.id)+act("编辑盒信息","edit-box",box.id)]),"冻存盒库存"):"<p>先登记实际冻存盒和行列布局，再关联样品孔位。</p>")+'</section>'+
    '<section class="card card-pad pad-top"><h2>出入库记录</h2>'+(s.placements.length?table(["样品","冻存盒／孔位","状态／接收时间","剩余量","操作"],s.placements.map(row=>[esc(sampleName(rows.find(item=>item.kind==="sample"&&item.id===row.data.sampleId))),esc(boxName(rows.find(item=>item.kind==="storageBox"&&item.id===row.data.boxId)))+"<small>"+esc(row.data.wellCode)+"</small>",badge(row.data.placementStatus)+"<small>"+esc(time(row.data.receivedAt))+"</small>",esc(row.data.quantity==null?"未登记":row.data.quantity+" "+row.data.unit),act("查看记录","placement",row.id)+(row.data.placementStatus==="在库"?act("核对剩余量","edit-placement",row.id)+act("登记出库","release",row.id)+act("两步移库","move",row.id):act("重新入库","place-sample",row.data.sampleId))]),"样品出入库记录"):"<p>暂无结构化出入库记录。</p>")+'</section>'+
    '<section class="card card-pad pad-top"><h2>实际保存与冷链</h2>'+(s.coldChains.length?table(["样品／交接","温度／保存液","起止时刻／实际时长","条件／异常","操作"],s.coldChains.map(row=>{const duration=coldChainDurationHours(row);return [esc(coldParent(row,rows)),esc(temperature(row.data.actualTemperature))+"<small>"+esc(row.data.preservative||"保存液未填写")+"</small>",esc(time(row.data.startedAt))+"<small>至 "+esc(time(row.data.endedAt))+"</small><small>"+(duration===null?"起止时刻不完整，暂不计算":duration.toFixed(2)+" h")+"</small>",esc(row.data.transportCondition||"未填写")+"<small>"+esc(row.data.exceptionNotes||"未填写异常记录，不表示已确认无异常")+"</small>",act("核对／补充原始文件","edit-cold",row.id)];}),"实际冷链记录"):"<p>暂无实际保存或冷链记录。</p>")+'</section>';
}

function grid(box,rows) {
  const active=of(rows,"inventoryPlacement").filter(row=>row.data.boxId===box.id&&row.data.placementStatus==="在库");
  return '<div class="modal-body"><p>'+esc(boxName(box))+'</p><p>实际登记温度：'+esc(temperature(box.data.actualTemperature))+'。台账空位表示尚无在库登记，须现场核实后入库；未建立虚构预留。</p><div class="table-scroll"><table><caption>'+esc(box.data.code)+' 实际行列布局</caption><thead><tr><th>行／列</th>'+Array.from({length:box.data.layoutColumns},(_,index)=>'<th>'+String(index+1).padStart(2,"0")+'</th>').join("")+'</tr></thead><tbody>'+
    Array.from({length:box.data.layoutRows},(_,r)=>'<tr><th>'+inventoryRowLabel(r)+'</th>'+Array.from({length:box.data.layoutColumns},(_,c)=>{const well=inventoryRowLabel(r)+String(c+1).padStart(2,"0"),placed=active.filter(row=>row.data.wellCode===well);return '<td>'+(placed.length?placed.map(row=>act(sampleName(rows.find(sample=>sample.kind==="sample"&&sample.id===row.data.sampleId)),"placement",row.id)).join(""):act(well+" 台账空位","new-placement",undefined,{box:box.id,well}))+"</td>";}).join("")+'</tr>').join("")+'</tbody></table></div></div><div class="modal-foot">'+btn("关闭","close")+'</div>';
}
function placementDetail(row,rows) {
  const d=row.data;
  return '<div class="modal-body">'+valuesList([["样品",esc(sampleName(rows.find(sample=>sample.kind==="sample"&&sample.id===d.sampleId)))],["冻存盒",esc(boxName(rows.find(box=>box.kind==="storageBox"&&box.id===d.boxId)))],["孔位",esc(d.wellCode)],["状态",badge(d.placementStatus)],["接收入库",esc(time(d.receivedAt))+" · "+esc(d.people)],["剩余量",esc(d.quantity==null?"未登记":d.quantity+" "+d.unit)],["出库",esc(time(d.releasedAt))+" · "+esc(d.releasedBy||"未出库")],["出库原因",esc(d.releaseReason||"未出库")],["备注",esc(d.notes||"")]])+'</div><div class="modal-foot">'+btn("关闭","close")+(d.placementStatus==="在库"?act("登记出库","release",row.id)+act("两步移库","move",row.id):act("重新入库","place-sample",d.sampleId))+'</div>';
}
function input(name,value,type="text") {const range=INVENTORY_NUMERIC[name];return '<label class="field"><span>'+esc(INVENTORY_FIELD_NAMES[name]||({code:"实际冻存盒编号",people:"操作人员",unit:"数量单位"})[name]||name)+'</span><input name="'+name+'" type="'+type+'" value="'+esc(value??"")+'" '+(range?'min="'+range[0]+'" max="'+range[1]+'" step="'+range[2]+'"':"maxlength=\"300\"")+'></label>';}
function area(name,value) {return '<label class="field full"><span>'+esc(INVENTORY_FIELD_NAMES[name]||"备注")+'</span><textarea name="'+name+'" rows="2" maxlength="2000">'+esc(value||"")+'</textarea></label>';}
function choice(name,choices,value,label) {return '<label class="field"><span>'+esc(label||INVENTORY_FIELD_NAMES[name]||name)+'</span><select name="'+name+'">'+options(choices,value)+'</select></label>';}
function editForm(editing,rows) {
  const {kind,data:d,mode}=editing;let body="";
  if(kind==="storageBox") {
    const preset=d.layoutRows===9&&d.layoutColumns===9?"81":d.layoutRows===8&&d.layoutColumns===12?"96":d.layoutRows?"custom":"";
    body=input("code",d.code)+input("lab",d.lab)+input("freezer",d.freezer)+input("rack",d.rack)+choice("_layout",[["","请选择实际盒规格"],["81","81孔（9×9）"],["96","96孔（8×12）"],["custom","自定义实际布局"]],preset,"实际冻存盒规格")+input("layoutRows",d.layoutRows,"number")+input("layoutColumns",d.layoutColumns,"number")+input("actualTemperature",d.actualTemperature,"number")+area("notes",d.notes);
  } else if(mode==="release"||mode==="move") {
    body='<p>'+esc(sampleName(rows.find(row=>row.kind==="sample"&&row.id===d.sampleId)))+' · '+esc(d.wellCode)+'</p><p class="callout">确认真实出库后保留原入库记录。'+(mode==="move"?"保存出库后另选新库位登记；未完成第二步时不会显示已入新库。":"")+'</p>'+input("releasedAt",localDateTime(d.releasedAt),"datetime-local")+input("releasedBy",d.releasedBy)+area("releaseReason",d.releaseReason);
  } else if(kind==="inventoryPlacement") {
    body=(editing.row?'<p>样品及原库位：'+esc(sampleName(rows.find(row=>row.kind==="sample"&&row.id===d.sampleId)))+' · '+esc(d.wellCode)+'。移库请使用出库流程。</p>':choice("sampleId",[["","选择真实样品"],...of(rows,"sample").map(row=>[row.id,sampleName(row)])],d.sampleId,"样品")+choice("boxId",[["","选择实际冻存盒"],...of(rows,"storageBox").map(row=>[row.id,boxName(row)])],d.boxId)+input("wellCode",d.wellCode)+input("receivedAt",localDateTime(d.receivedAt),"datetime-local")+input("people",d.people))+input("quantity",d.quantity,"number")+input("unit",d.unit)+area("notes",d.notes);
  } else {
    body=choice("sampleId",[["","可选：直接关联样品"],...of(rows,"sample").map(row=>[row.id,sampleName(row)])],d.sampleId,"样品")+choice("transferId",[["","可选：关联交接记录"],...of(rows,"transfer").map(row=>[row.id,sampleName(rows.find(sample=>sample.kind==="sample"&&sample.id===row.data.sampleId))+" · "+time(row.data.time)])],d.transferId)+input("actualTemperature",d.actualTemperature,"number")+input("preservative",d.preservative)+input("startedAt",localDateTime(d.startedAt),"datetime-local")+input("endedAt",localDateTime(d.endedAt),"datetime-local")+input("people",d.people)+area("transportCondition",d.transportCondition)+area("exceptionNotes",d.exceptionNotes)+area("notes",d.notes)+
      '<label class="field full"><span>温度记录仪原始文件或其他证据（可多选，每个最大20 MB）</span><input type="file" name="evidence" multiple accept=".csv,.tsv,.txt,.xlsx,.xls,.pdf,.docx,.jpg,.jpeg,.png,.webp"></label><div>'+ (d.files||[]).map(file=>btn("打开 "+file.name,"open-file",{style:"small",attrs:{"data-file":file.id}})).join("")+'</div>';
  }
  return '<form id="inventory-form"><div class="modal-body"><div id="inventory-error" class="form-error" role="alert" hidden></div><div class="form-grid">'+body+'</div></div><div class="modal-foot">'+btn("取消","close")+'<button class="button primary" type="submit">'+(["release","move"].includes(mode)?"确认实际出库":"保存实际记录")+'</button></div></form>';
}

export function createInventoryController({modal,getRows,saveRecord,onSaved}) {
  let editing=null,busy=false;
  function open(mode,row,prefill={}) {
    const existing=!!row,id=row?.id||crypto.randomUUID(),kind=row?.kind||(mode==="new-box"?"storageBox":mode==="new-cold"?"coldChain":"inventoryPlacement");
    const data=row?structuredClone(row.data):kind==="storageBox"?{code:"",lab:"",freezer:"",rack:"",layoutRows:null,layoutColumns:null,actualTemperature:null,notes:""}:kind==="coldChain"?{sampleId:"",transferId:"",actualTemperature:null,preservative:"",startedAt:"",endedAt:"",transportCondition:"",exceptionNotes:"",people:"",notes:"",files:[]}:{sampleId:"",boxId:"",wellCode:"",placementStatus:"在库",quantity:null,unit:"",receivedAt:"",people:"",releasedAt:"",releasedBy:"",releaseReason:"",notes:""};
    if(["release","move"].includes(mode)){if(data.placementStatus!=="在库")throw new Error("该记录已出库，请重新登记入库。");data.releasedAt=new Date().toISOString();}
    if(mode==="edit-placement"&&data.placementStatus!=="在库")throw new Error("已出库记录保留历史，不能覆盖编辑。");
    Object.assign(data,prefill);editing={id,kind,data,mode,row:existing?row:null};
    modal(kind==="storageBox"?"实际冻存盒信息":kind==="coldChain"?"实际保存与冷链记录":["release","move"].includes(mode)?"确认样品出库":"样品入库与剩余量",editForm(editing,getRows()),{type:"inventory"});
  }
  function layout(event) {
    if(event.target.name!=="_layout"||!event.target.closest("#inventory-form"))return;
    const form=event.target.form,preset=event.target.value;
    if(preset==="81"||preset==="96"){form.elements.layoutRows.value=preset==="81"?9:8;form.elements.layoutColumns.value=preset==="81"?9:12;}
    else {form.elements.layoutRows.value="";form.elements.layoutColumns.value="";}
  }
  async function submit(event) {
    if(event.target.id!=="inventory-form")return;event.preventDefault();if(!editing||busy)return;
    busy=true;const current=editing,node=event.target,values=new FormData(node),errorNode=node.querySelector("#inventory-error"),button=node.querySelector('[type="submit"]');button.disabled=true;
    try {
      const data=structuredClone(current.data),previous=current.row?getRows().find(row=>row.id===current.id&&row.kind===current.kind):null,files=[];
      if(current.row&&(!previous||previous.revision!==current.row.revision))throw new Error("此记录已更新，请重新打开核对。");
      for(const [field,raw] of values) {
        if(!INVENTORY_FIELDS[current.kind].includes(field)||field==="files")continue;
        const value=String(raw).trim();
        if(INVENTORY_NUMERIC[field])data[field]=value?Number(value):null;
        else if(["receivedAt","releasedAt","startedAt","endedAt"].includes(field))data[field]=value?(value===localDateTime(data[field])?data[field]:new Date(value+"+08:00").toISOString()):"";
        else data[field]=value;
      }
      if(["release","move"].includes(current.mode))data.placementStatus="已出库";
      if(current.kind==="coldChain")for(const file of values.getAll("evidence").filter(file=>file?.size)) {const draft=fileDraft(file),{blob,...metadata}=draft;data.files.push(metadata);files.push({id:draft.id,blob});}
      const clean=validateInventoryCollection(current.kind,data,getRows(),{id:current.id,previous:previous?.data});
      const saved=await saveRecord({kind:current.kind,id:current.id,base:previous?.revision||0,data:clean,action:previous?"更新":"创建",note:["release","move"].includes(current.mode)?clean.releaseReason:clean.notes||"",files});
      editing=null;const dialog=node.closest("dialog");if(dialog?.open)dialog.close();await onSaved?.(saved);
      if(current.mode==="move")open("new-placement",null,{sampleId:clean.sampleId});
    }catch(error){errorNode.textContent=error.message;errorNode.hidden=false;}
    finally{busy=false;button.disabled=false;}
  }
  document.addEventListener("submit",submit);document.addEventListener("change",layout);
  return {handle(actionName,button={}) {
    if(!actionName.startsWith("inventory-"))return false;
    const mode=actionName.slice(10),data=typeof button==="string"?{id:button}:button.dataset||{},rows=getRows(),row=rows.find(item=>item.id===data.id);
    if(["new-box","new-placement","new-cold"].includes(mode))open(mode,null,{...(data.box?{boxId:data.box}:{}),...(data.well?{wellCode:data.well}:{})});
    else if(["place-sample","cold-sample"].includes(mode)){if(row?.kind!=="sample")throw new Error("样品记录不存在。");open(mode==="place-sample"?"new-placement":"new-cold",null,{sampleId:row.id});}
    else if(!row)throw new Error("记录不存在，请刷新后重试。");
    else if(mode==="box"&&row.kind==="storageBox")modal("冻存盒孔位 · "+row.data.code,grid(row,rows),{type:"inventory"});
    else if(mode==="placement"&&row.kind==="inventoryPlacement")modal("样品出入库记录",placementDetail(row,rows),{type:"inventory"});
    else if(mode==="edit-box"&&row.kind==="storageBox"||["edit-placement","release","move"].includes(mode)&&row.kind==="inventoryPlacement"||mode==="edit-cold"&&row.kind==="coldChain")open(mode,row);
    else return false;
    return true;
  },openForSample(sampleId){open("new-placement",null,{sampleId});},dispose(){document.removeEventListener("submit",submit);document.removeEventListener("change",layout);}};
}
