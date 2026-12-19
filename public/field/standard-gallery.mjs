import { btn, badge, esc, options, table, valuesList, today } from "./ui.mjs";
import { STANDARD_OPTIONS, STANDARD_FIELD_NAMES, validateStandardCollection, standardEligibility, standardSummary } from "./standard-gallery-schema.mjs";
export { standardSummary, standardEligibility } from "./standard-gallery-schema.mjs";
const of=(rows,kind)=>rows.filter(row=>row.kind===kind && row.data);
const label=row=>row.data.species||row.data.acceptedName||row.data.latin||row.data.code;
const act=(title,mode,id,style="small")=>btn(title,"standard-"+mode,{style,attrs:{"data-id":id}});
const photoStatus=row=>row.data.photoStatus+" · "+row.data.photoQuality;
const showCode=code=>code?.startsWith("TEMP-")?"预编号 "+code:code;

export function renderStandardGallery(ctx) {
  const summary=standardSummary(ctx.rows||[],{queue:ctx.queue||[]}),needle=String(ctx.filters?.q||"").trim().toLowerCase(),records=summary.species.filter(row=>!needle || [row.data.species,row.data.acceptedName,row.data.latin,row.data.code,row.data.organismGroup,...(row.data.aliases||[])].join(" ").toLowerCase().includes(needle));
  return '<div class="page-head"><div><h1>400种标准照片采集</h1><p>大型真菌与地衣合计400种。每种同一代表子实体4张，正式图库共1600张；候选档案可继续增加。</p></div>'+act("登记候选物种","new-species",undefined,"primary")+'</div><div class="stat-grid">'+[["完成正式物种",summary.completedSpecies+" / 400"],["正式标准照片",summary.validPhotos+" / 1600"],["候选及待审核物种",summary.candidates],["照片待质量核对",summary.pendingPhotos]].map(([title,value])=>'<section class="card card-pad"><h3>'+title+'</h3><strong>'+value+'</strong></section>').join("")+'</div>'+
    '<div class="callout">本通道仅统计已审核的同一子实体完整四图组。固定监测照片、历史样品照片及文献参照图不自动计入。新照片先保存为待审核，质量由人员实际核对。</div>'+
    (summary.overLimit?'<div class="callout warn">正式记录超过项目上限，须核查后再作为验收统计。</div>':"")+'<section class="card card-pad pad-top"><label class="field"><span>检索物种或编号</span><input type="search" data-filter="q" value="'+esc(ctx.filters?.q||"")+'" placeholder="中文名、接受名、编号或地衣"></label>'+
    (records.length?table(["物种与永久编号","状态与审核","当前代表子实体","操作"],records.map(row=>{
      const d=row.data,check=standardEligibility(row,ctx.rows||[]);
      return [esc(label(row))+"<small>"+esc(showCode(d.code))+" · "+esc(d.acceptedName||"种级接受名待核实")+"</small>",badge(d.standardStatus)+"<small>"+esc(d.organismGroup)+" · "+esc(d.expert||"尚未专家审核")+"</small>",esc(check.body?showCode(check.body.data.code):"待登记")+"<small>"+check.photos.length+" / 4 张 · "+esc(check.eligible?"已满足正式四图条件":check.missing.join("；"))+"</small>",act("查看子实体及照片","view",row.id)];
    }),"标准图库物种档案"):"<p>尚无匹配的标准图库档案。可登记现场发现的候选物种，无需预定400种名单。</p>")+'</section>';
}

function detail(species,rows) {
  const d=species.data,bodies=of(rows,"standardBody").filter(row=>row.data.speciesId===species.id);
  return '<div class="modal-body">'+valuesList([["编号",esc(showCode(d.code))],["中文或临时名称",esc(d.species||"待确定")],["标准接受名",esc(d.acceptedName||"待鉴定")],["分类学标识符",esc(d.taxonomyKey||"待核实")],["已登记异名",esc((d.aliases||[]).join("；")||"待补充")],["图库状态",badge(d.standardStatus)],["专家审核依据",esc(d.basis||"待审核")]])+'<div class="actions">'+act("编辑物种资料","edit-species",species.id)+act("专家审核／选择代表子实体","review-species",species.id)+act("登记子实体／新整套候选","new-body",species.id)+'</div><h3>独立子实体照片组</h3><p class="fine muted">替换代表子实体时另建完整四图组，保留旧组和原图。不能混合两个子实体凑四张。</p>'+
    bodies.map(body=>{const photos=of(rows,"standardPhoto").filter(row=>row.data.bodyId===body.id);return '<section class="card card-pad pad-top"><h3>'+esc(showCode(body.data.code))+(d.representativeBodyId===body.id?" · 当前代表":" · 独立候选组")+'</h3><p>同一子实体现场确认：'+esc(body.data.sameBodyConfirmed)+' · 日期：'+esc(body.data.date||"待填写")+' · 调查人员：'+esc(body.data.people||"待填写")+'</p><p>WGS84：'+esc(body.data.lat??"待填写")+', '+esc(body.data.lng??"待填写")+' · 海拔：'+esc(body.data.elevation??"待填写")+' m</p><div class="actions">'+act("编辑子实体","edit-body",body.id)+act("上传一张标准照片","new-photo",body.id)+(Number.isFinite(body.data.lat)&&Number.isFinite(body.data.lng)?btn("查看实际拍摄位置","map-body",{style:"small",attrs:{"data-id":body.id}}):"")+'</div>'+
      (photos.length?table(["照片编号／部位","质量与审核","原图","操作"],photos.map(photo=>[esc(showCode(photo.data.code))+"<small>"+esc(photo.data.photoRole)+" · "+esc(photo.data.roleAdjustment||"")+"</small>",esc(photoStatus(photo)),(photo.data.files||[]).map(file=>btn("打开 "+file.name,"open-file",{style:"small",attrs:{"data-file":file.id}})).join(""),act("人工核对／停用","edit-photo",photo.id)]),"子实体标准照片"):"<p>尚未上传本子实体照片。</p>")+'</section>';}).join("")+'</div><div class="modal-foot">'+btn("关闭","close")+'</div>';
}
function text(name,value,type="text") {return '<label class="field"><span>'+esc(STANDARD_FIELD_NAMES[name]||({species:"中文或临时名称",latin:"原鉴定学名",organismGroup:"生物类别",pointId:"关联位点",date:"采集日期",people:"调查人员",lat:"实际观察纬度（WGS84）",lng:"实际观察经度（WGS84）",elevation:"海拔（m）",notes:"备注"})[name]||name)+'</span><input name="'+esc(name)+'" type="'+type+'" '+(type==="number"?'step="any"':"maxlength=\"300\"")+' value="'+esc(value??"")+'"></label>';}
function area(name,value) {return '<label class="field full"><span>'+esc(STANDARD_FIELD_NAMES[name]||"备注")+'</span><textarea name="'+esc(name)+'" rows="2" maxlength="2000">'+esc(value||"")+'</textarea></label>';}
function select(name,values,value) {return '<label class="field"><span>'+esc(STANDARD_FIELD_NAMES[name]||({organismGroup:"生物类别",pointId:"关联位点"})[name]||name)+'</span><select name="'+esc(name)+'">'+options(values,value)+'</select></label>';}
function form(editing,rows) {
  const {kind,data:d,mode,id}=editing;let body="";
  if (kind==="standardSpecies") {
    body=text("species",d.species)+text("acceptedName",d.acceptedName)+text("latin",d.latin)+text("taxonomyKey",d.taxonomyKey)+select("organismGroup",["大型真菌","地衣"],d.organismGroup)+area("aliases",(d.aliases||[]).join("\n"))+select("representativeBodyId",[["","待选择"],...of(rows,"standardBody").filter(row=>row.data.speciesId===id).map(row=>[row.id,showCode(row.data.code)])],d.representativeBodyId);
    if (mode==="review-species") body+=select("standardStatus",STANDARD_OPTIONS.standardStatus,d.standardStatus)+text("expert",d.expert)+text("reviewDate",d.reviewDate||today(),"date")+area("basis",d.basis);
    else body+='<p class="fine muted">资料先保存为候选或保留原审核状态。正式收录请使用专家审核入口。</p>';
    body+=area("notes",d.notes);
  } else if (kind==="standardBody") {
    body=select("pointId",[["","待关联"],...of(rows,"point").map(row=>[row.id,row.data.code||row.id])],d.pointId)+text("date",d.date,"date")+text("people",d.people)+text("lat",d.lat,"number")+text("lng",d.lng,"number")+text("elevation",d.elevation,"number")+select("sameBodyConfirmed",STANDARD_OPTIONS.sameBodyConfirmed,d.sameBodyConfirmed)+area("notes",d.notes);
  } else {
    body=select("photoRole",STANDARD_OPTIONS.photoRole,d.photoRole)+area("roleAdjustment",d.roleAdjustment);
    if (mode==="new-photo") body+='<label class="field full"><span>一张原始图片（最大20 MB）</span><input type="file" name="photo" accept="image/*" required><small>实际计算文件 SHA-256；未启用自动物种识别或自动质量判断。</small></label>';
    else body+='<p class="fine muted">原图及子实体关联保持原始证据；更换子实体请另建完整候选组。</p>'+select("photoQuality",STANDARD_OPTIONS.photoQuality,d.photoQuality)+select("photoStatus",STANDARD_OPTIONS.photoStatus,d.photoStatus)+text("qualityReviewer",d.qualityReviewer)+text("qualityDate",d.qualityDate||today(),"date")+area("qualityNotes",d.qualityNotes);
    body+=area("notes",d.notes);
  }
  return '<form id="standard-form"><div class="modal-body"><p class="fine muted">'+esc(showCode(d.code))+'。本机预编号在服务器确认后取得永久编号；请在永久编号确认后打印正式标签。</p><div id="standard-error" class="form-error" role="alert" hidden></div><div class="form-grid">'+body+'</div></div><div class="modal-foot">'+btn("取消","close")+'<button class="button primary" type="submit">'+(mode==="review-species"?"保存审核意见":mode==="new-photo"?"保存原图并提交核对":"保存记录")+'</button></div></form>';
}

export function createStandardGalleryController({modal,getRows,saveRecord,onSaved}) {
  let editing=null,busy=false;
  function open(mode,row) {
    const id=["new-species","new-body","new-photo"].includes(mode)?crypto.randomUUID():row.id,code="TEMP-"+id;
    let kind,data;
    if (mode==="new-species") {kind="standardSpecies";data={code,acceptedName:"",latin:"",species:"",taxonomyKey:"",aliases:[],organismGroup:"大型真菌",standardStatus:"候选",representativeBodyId:"",expert:"",reviewDate:"",basis:"",notes:""};}
    else if (mode==="new-body") {kind="standardBody";data={code,speciesId:row.id,pointId:"",date:today(),people:"",lat:null,lng:null,elevation:null,sameBodyConfirmed:"待确认",notes:""};}
    else if (mode==="new-photo") {kind="standardPhoto";data={code,speciesId:row.data.speciesId,bodyId:row.id,photoRole:STANDARD_OPTIONS.photoRole[0],roleAdjustment:"",sha256:"",pHash:"",photoStatus:"待审核",photoQuality:"待人工核对",qualityReviewer:"",qualityDate:"",qualityNotes:"",notes:"",files:[]};}
    else {kind=row.kind;data=structuredClone(row.data);}
    editing={id,kind,data,mode,row:["new-species","new-body","new-photo"].includes(mode)?null:row};
    modal(({standardSpecies:"标准物种档案",standardBody:"子实体登记",standardPhoto:"标准照片"})[kind],form(editing,getRows()),{type:"standard-gallery"});
  }
  async function submit(event) {
    if (event.target.id!=="standard-form") return;event.preventDefault();if (!editing||busy)return;
    busy=true;const current=editing,node=event.target,values=new FormData(node),button=node.querySelector('[type="submit"]'),errorNode=node.querySelector("#standard-error");button.disabled=true;
    try {
      const data=structuredClone(current.data),previous=current.row?getRows().find(row=>row.kind===current.kind&&row.id===current.id):null;
      if (current.row && (!previous || previous.revision!==current.row.revision)) throw new Error("此档案已更新，请重新打开核对。");
      for (const [field,raw] of values) if (field!=="photo") {
        const value=String(raw).trim();
        data[field]=["lat","lng","elevation"].includes(field)?(value?Number(value):null):field==="aliases"?value.split(/\n|；|;/).map(name=>name.trim()).filter(Boolean):value;
      }
      const files=[];
      if (current.mode==="new-photo") {
        const file=values.get("photo");
        if (!file || typeof file.arrayBuffer!=="function" || !file.size || file.size>20*1024*1024) throw new Error("请选择一张有效原图，最大20 MB。");
        const type=file.type||({jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",webp:"image/webp",gif:"image/gif",heic:"image/heic",heif:"image/heif",tif:"image/tiff",tiff:"image/tiff"})[file.name.split(".").at(-1).toLowerCase()];
        const fileId=crypto.randomUUID();data.files=[{id:fileId,name:file.name,type,size:file.size}];
        data.sha256=[...new Uint8Array(await crypto.subtle.digest("SHA-256",await file.arrayBuffer()))].map(byte=>byte.toString(16).padStart(2,"0")).join("");files.push({id:fileId,blob:file});
      }
      const clean=validateStandardCollection(current.kind,data,getRows(),{id:current.id,previous:previous?.data});
      const saved=await saveRecord({kind:current.kind,id:current.id,base:previous?.revision||0,data:clean,action:current.mode==="review-species"?"审核":previous?"更新":"创建",note:current.mode==="review-species"?clean.basis:clean.notes||"",files});
      editing=null;const dialog=node.closest("dialog");if(dialog?.open)dialog.close();await onSaved?.(saved);
    } catch(error) {errorNode.textContent=error.message;errorNode.hidden=false;}
    finally {busy=false;button.disabled=false;}
  }
  document.addEventListener("submit",submit);
  return { handle(actionName,button={}) {
    if(!actionName.startsWith("standard-"))return false;
    const mode=actionName.slice(9),id=typeof button==="string"?button:button.dataset?.id,rows=getRows(),row=rows.find(item=>item.id===id);
    if(mode==="new-species")open(mode,null);
    else if(!row)throw new Error("档案不存在，请刷新后重试。");
    else if(mode==="view" && row.kind==="standardSpecies")modal(label(row),detail(row,rows),{type:"standard-gallery"});
    else if(["edit-species","review-species","new-body"].includes(mode)&&row.kind==="standardSpecies" || ["edit-body","new-photo"].includes(mode)&&row.kind==="standardBody" || mode==="edit-photo"&&row.kind==="standardPhoto")open(mode,row);
    else return false;
    return true;
  },dispose(){document.removeEventListener("submit",submit);} };
}
