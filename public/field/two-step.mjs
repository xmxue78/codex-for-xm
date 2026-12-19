import { btn, download, esc, options, timeLabel } from "./ui.mjs";
import { planPointName } from "./plan.mjs";
import { buildStepPosition, planById, planFile, planGroup, positionCheck, readStepFile, splitPosition } from "./two-step-data.mjs";

const pointPair=p=>p.data.lng+", "+p.data.lat;
const fileButton=(format,layer)=>btn(format.toUpperCase(),"bulu-export",{style:format==="kml"?"primary":"",icon:"down",attrs:{"data-format":format,"data-layer":layer}});
const copyButton=p=>btn("复制计划坐标","bulu-copy",{style:"small",attrs:{"data-id":p.id}});
export function renderStepMap(layer=""){
  const current=layer&&layer!=="added"?layer:"",count=planGroup(current).length;
  const label=current==="grid"?"网格":current||"全部";
  return '<section class="card card-pad bulu-card"><h2>两步路离线地图</h2>'+
    '<p>在两步路 App 定位、记轨迹和返航。本站只记录你核对过的实采位置。</p>'+
    '<div class="bulu-files"><strong>'+esc(label)+' · '+count+' 个计划点</strong>'+
    '<div class="actions">'+fileButton("kml",current)+fileButton("gpx",current)+'</div>'+
    '<p>文件只含 WGS 84 计划点。请在两步路另行下载离线底图。</p></div>'+
    (typeof globalThis.navigator?.share==="function"&&typeof globalThis.navigator?.canShare==="function"?'<div class="actions">'+btn("分享计划点 KML","bulu-share",{attrs:{"data-layer":current}})+'</div>':"")+
    '<details><summary>如何在 iPhone 上使用</summary><ol>'+
    '<li>出发前在两步路下载覆盖调查区的离线地图。</li>'+
    '<li>下载上方任一文件。在“文件”中分享给两步路，或在 App 中导入。检查点号和位置。</li>'+
    '<li>现场在两步路新建实采标注。回到“快速采样”，选择同一编号，点“录入两步路位置”。</li>'+
    '</ol><p>每次仅导出选定的计划图层。搜索不改变范围。出发前请开启飞行模式核验两个应用。</p></details>'+
    '<div class="actions">'+btn("导入两步路轨迹","track-import",{style:"small",icon:"upload"})+'</div></section>';
}
export function renderStepLocation(point,current,blocked=false){
  const plan=planById(point?.id);
  return '<section class="bulu-location" aria-label="两步路位置"><div class="bulu-line"><div><strong>两步路位置</strong>'+
    (plan?'<p>计划点 '+esc(planPointName(plan))+' · WGS 84</p><p>经度 '+plan.data.lng+'　纬度 '+plan.data.lat+'</p>':'<p>先在两步路 App 离线地图中记录实采标注。</p>')+
    '</div>'+(plan?copyButton(plan):"")+'</div>'+
    (current?'<p class="bulu-linked">已选实采位置 · '+esc(current.data.waypointName)+' · '+esc(current.data.positionSource)+'<br>经度 '+esc(current.data.lng)+'　纬度 '+esc(current.data.lat)+'</p>':"")+
    '<div class="actions">'+btn("录入两步路位置","bulu-open",{style:"primary",icon:"target",attrs:{disabled:blocked}})+
    '<span class="fine muted">'+(blocked?'请先切换采样点。':'可粘贴经纬度或读取标注文件，无坐标也可先采样。')+'</span></div></section>';
}

function positionForm(scope,person){
  return '<form id="bulu-form"><div class="modal-body bulu-form">'+
    '<p>当前采样点 <strong>'+esc(scope.pointCode)+'</strong>。请切换到两步路，读取现场新建标注的 WGS 84 坐标。本站不会请求设备定位权限。</p>'+
    '<div class="bulu-tabs"><button type="button" data-action="bulu-manual" aria-pressed="true">填写坐标</button><button type="button" data-action="bulu-file" aria-pressed="false">读取标注文件</button></div>'+
    '<fieldset data-bulu-manual><div class="form-grid"><label class="field"><span>经度 °E</span><input name="lng" required inputmode="decimal" maxlength="150" placeholder="也可粘贴经度, 纬度"></label>'+
    '<label class="field"><span>纬度 °N</span><input name="lat" required inputmode="decimal" maxlength="150" placeholder="填写实采纬度"></label>'+
    '<label class="field"><span>海拔（米，可选）</span><input name="elevation" type="number" min="-500" max="9000" step="any" inputmode="decimal"></label>'+
    '<label class="field"><span>标注名称（可选）</span><input name="name" maxlength="200"></label>'+
    '<label class="field full"><span>标注时间（北京时间，可选）</span><input name="time" type="datetime-local"></label></div></fieldset>'+
    '<fieldset data-bulu-file hidden disabled><label class="field"><span>选择两步路导出的实采标注（GPX / KML）</span>'+
    '<input name="file" class="file-input" type="file" required></label>'+
    '<p class="fine muted">请选择只含必要数据的文件。核对保存后，原文件会随记录同步。导出的计划点和轨迹线不作为实采标注。</p>'+
    '<label class="field"><span>文件内的实采标注</span><select name="mark" required><option value="">请先读取文件</option></select></label>'+
    '<p data-bulu-info class="fine muted" role="status"></p></fieldset>'+
    '<p class="bulu-preview" data-bulu-preview aria-live="polite">请核实坐标系，GCJ-02、BD-09 或来源不明的坐标请留待核查。</p>'+
    '<div data-bulu-warning hidden><label class="inline"><input type="checkbox" name="rechecked">我已再次核对点号和现场实测位置</label></div>'+
    '<label class="field"><span>核对人员</span><input name="person" value="'+esc(person)+'" required maxlength="250"></label>'+
    '<label class="inline"><input name="confirmed" type="checkbox" required>我已核对实采标注、位点编号和 WGS 84 坐标</label>'+
    '<p data-bulu-error class="form-error" role="alert" hidden></p></div>'+
    '<div class="modal-foot">'+btn("取消","close")+'<button type="submit" class="button primary">保存并关联当前位点</button></div></form>';
}
export function createStepController({modal,getRows,getScope,getPerson,saveBatch,onAssociate,onSaved,toast,doc=globalThis.document,nav=globalThis.navigator}){
  let active;
  const assertSame=state=>{
    const current=getScope();
    if(state!==active||!state.form.isConnected||state.scope.pointId!==current.pointId||state.scope.eventId!==current.eventId||current.switching)
      throw new Error("位点或采样事件已改变，请回到当前位点核对位置。");
  };
  function open(){
    if(active?.busy)throw new Error("正在保存标注，请稍候。");
    const scope={...getScope()},point=getRows().find(r=>r.kind==="point"&&r.id===scope.pointId);
    if(!point)throw new Error("请先选择当前采样点。");
    if(scope.switching)throw new Error("请先完成采样点切换。");
    modal("录入两步路位置",positionForm(scope,getPerson()),{type:"bulu"});
    const form=doc.querySelector("#bulu-form"),box=selector=>form.querySelector(selector);
    const controls=form.elements,submit=box('[type="submit"]');
    const state=active={form,scope,mode:"manual",parsed:null,readId:0,saved:"",busy:false};
    const error=msg=>{box("[data-bulu-error]").textContent=msg;box("[data-bulu-error]").hidden=!msg;};
    const render=()=>{
      if(state.busy||state.saved)return;
      error("");controls.confirmed.checked=false;controls.rechecked.checked=false;
      const output=box("[data-bulu-preview]"),warning=box("[data-bulu-warning]");
      warning.hidden=true;controls.rechecked.required=false;
      const imported=state.mode==="file",entry=imported?state.parsed?.candidates.find(c=>c.id===controls.mark.value)?.data:null;
      const values=imported?entry:{lng:controls.lng.value,lat:controls.lat.value};
      output.textContent="请核实坐标系，GCJ-02、BD-09 或来源不明的坐标请留待核查。";
      if(!values||values.lng===""||values.lat==="")return;
      try{
        const {lat,lng,metres,warning:notice}=positionCheck(point,values);
        output.textContent="WGS 84 · 经度 "+lng+"　纬度 "+lat+(metres===null?"":" · 距计划点约 "+metres+" 米")+
          (entry?" · 海拔 "+(entry.elevation===null?"未记录":entry.elevation+" 米")+" · 北京时间 "+(entry.fixTime?timeLabel(entry.fixTime):"未记录"):"")+
          (notice?" "+notice:"");
        warning.hidden=!notice;controls.rechecked.required=!!notice;
      }catch(e){output.textContent=e.message;}
    };
    form.addEventListener("input",e=>{
      if(state.busy||state.saved||!["lng","lat","elevation","time","name"].includes(e.target.name))return;
      if(["lng","lat"].includes(e.target.name)){
        const pair=splitPosition(e.target.value);
        if(pair){controls.lng.value=pair.lng;controls.lat.value=pair.lat;}
      }
      render();
    });
    form.addEventListener("change",async e=>{
      if(state.busy||state.saved)return;
      if(e.target.name==="mark"){render();return;}
      if(e.target.name!=="file")return;
      const id=++state.readId,file=e.target.files?.[0],info=box("[data-bulu-info]");
      state.parsed=null;controls.mark.innerHTML=options([["","请选择实采标注"]],"");render();
      if(!file){info.textContent="";return;}
      info.textContent="正在本机读取文件…";
      try{
        const parsed=await readStepFile(file);
        if(id!==state.readId||state!==active||!form.isConnected)return;
        state.parsed=parsed;controls.mark.innerHTML=options([["","请选择实采标注"],...parsed.candidates.map(c=>[c.id,c.data.waypointName+" · "+c.data.lng+", "+c.data.lat])],"");
        info.textContent="可选 "+parsed.candidates.length+" 个标注。"+(parsed.skipped?"已排除 "+parsed.skipped+" 个计划点或无效点。":"");
      }catch(e){if(id===state.readId)info.textContent=e.message;}
    });
    state.modeChange=mode=>{
      if(state.busy||state.saved)return;
      state.mode=mode;
      for(const kind of ["manual","file"]){
        const fieldset=box("[data-bulu-"+kind+"]");
        fieldset.disabled=fieldset.hidden=mode!==kind;
        box('[data-action="bulu-'+kind+'"]').setAttribute("aria-pressed",String(mode===kind));
      }
      render();
    };
    form.addEventListener("submit",async e=>{
      e.preventDefault();if(state.busy)return;
      state.busy=true;submit.disabled=true;error("");
      try{
        assertSame(state);
        if(!state.saved){
          const values=Object.fromEntries(new FormData(form));
          if(state.mode==="file"&&!state.parsed)throw new Error("请先读取实采标注文件。");
          const data=buildStepPosition({rows:getRows(),scope,values,parsed:state.mode==="file"?state.parsed:null});
          if(data.records.length)await saveBatch(data.records,data.files);
          state.saved=data.waypointId;
        }
        assertSame(state);
        await onAssociate({...scope,waypointId:state.saved});
        if(state===active&&form.isConnected)form.closest("dialog")?.close();
        await onSaved?.();
      }catch(e){
        if(!form.isConnected){toast(e.message);return;}
        error((state.saved?"位置已保存在本机。重试只会重新关联。":"")+e.message);
        if(state.saved){for(const item of form.querySelectorAll("input,select"))item.disabled=true;submit.textContent="重试关联";}
      }finally{state.busy=false;submit.disabled=false;}
    });
  }
  return {async handle(action,button){
    const data=button.dataset;
    if(action==="bulu-open")open();
    if(action==="bulu-manual"||action==="bulu-file")active?.modeChange(action.slice(5));
    if(action==="bulu-share"){
      const file=planFile("kml",data.layer),files=[new File([file.text],file.name,{type:file.type})];
      try{
        if(nav.canShare({files})){await nav.share({files});return;}
      }catch(e){if(e.name==="AbortError")return;}
      toast("当前设备无法直接分享 KML。请点 KML 下载后在两步路中导入。");
    }
    if(action==="bulu-export"){
      const file=planFile(data.format,data.layer);
      download(file.name,file.text,file.type);
      toast("已生成 "+file.count+" 个计划点，请在两步路中导入文件。");
    }
    if(action==="bulu-copy"){
      const p=planById(data.id);if(!p)throw new Error("计划坐标不可用。");
      try{await nav.clipboard.writeText(pointPair(p));toast("已复制计划经度、纬度，仅供查找位点。");}
      catch{modal("复制计划坐标",'<div class="modal-body"><p>请长按选择并复制，顺序为经度、纬度。</p><input readonly value="'+esc(pointPair(p))+'"></div>');}
    }
  }};
}
