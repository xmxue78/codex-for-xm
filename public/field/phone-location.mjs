import {btn,esc,timeLabel} from "./ui.mjs";
import {validateGPSRecord} from "./gps-waypoints-schema.mjs";
import {locationError} from "./map.mjs";

export const PHONE_FIX_MAX_AGE=30000;
export function checkedPhoneFix(position,now=Date.now()){
  const c=position?.coords,t=position?.timestamp;
  if(!c||!Number.isFinite(c.latitude)||Math.abs(c.latitude)>90||!Number.isFinite(c.longitude)||Math.abs(c.longitude)>180||!Number.isFinite(c.accuracy)||c.accuracy<0||c.accuracy>1e7)throw new Error("手机没有返回有效坐标和米级精度，请重试或手工补录。");
  if(!Number.isFinite(t)||t>now+5000||now-t>PHONE_FIX_MAX_AGE)throw new Error("此定位时间已过期，请重新获取当前位点的手机定位。");
  return {lat:c.latitude,lng:c.longitude,elevation:Number.isFinite(c.altitude)&&c.altitude>=-15000&&c.altitude<=20000?c.altitude:null,accuracy:c.accuracy,fixTime:new Date(t).toISOString(),timestamp:t};
}
export function makePhoneWaypoint({fix,scope,person,confirmed,acceptLowAccuracy,rows,now=Date.now(),id=crypto.randomUUID()}){
  const personName=String(person||"").trim();
  if(!personName||!confirmed)throw new Error("请填写核对人员，并确认现场位置、时间及定位精度。");
  const checked=checkedPhoneFix({coords:{latitude:fix?.lat,longitude:fix?.lng,altitude:fix?.elevation,accuracy:fix?.accuracy},timestamp:fix?.timestamp},now);
  if(checked.accuracy>30&&!acceptLowAccuracy)throw new Error("定位误差大于30米，请继续等待，或明确勾选接受当前精度并说明现场情况。");
  const stamp=new Date(now).toISOString(),data={code:"PHONEGPS-"+id,pointId:scope.pointId,waypointName:(scope.pointCode||"现场")+" · 手机定位 · "+stamp,coordinateSystem:"WGS84",...checked,accuracyUnit:"m",date:checked.fixTime.slice(0,10),timePrecision:"明确时区时刻",deviceName:"浏览器当前设备定位",positionSource:"手机GPS备用",matchStatus:"已人工确认",matchedBy:personName,matchedAt:stamp,rawLat:String(checked.lat),rawLng:String(checked.lng),rawTime:checked.fixTime,rawFields:{latitude:checked.lat,longitude:checked.lng,altitude:checked.elevation,accuracyMetres:checked.accuracy,timestampMs:checked.timestamp,requestedHighAccuracy:true,maximumAgeMs:0},notes:"浏览器Geolocation实测，不能区分GNSS与系统融合来源；"+(checked.accuracy>30?"调查人员已明确接受大于30米的定位误差。":"保留设备报告的精度，不作测量级精度保证。"),files:[]};
  return {kind:"gpsWaypoint",id,base:0,action:"创建",data:validateGPSRecord("gpsWaypoint",data,rows,{id})};
}
export function createPhoneLocationSession({navigator:nav=globalThis.navigator,onChange,now=Date.now,timers=globalThis}){
  let watch=null,timer=null,started=0,epoch=0,fix=null,message="点击开始后才申请定位权限。",active=false;
  const emit=()=>onChange({fix,active,message});
  function stop(note){epoch++;active=false;if(watch!==null)nav?.geolocation?.clearWatch(watch);watch=null;if(timer!==null)timers.clearInterval(timer);timer=null;if(note)message=note;emit();}
  function start(){stop();fix=null;message="正在获取实时位置，请保持页面前台，在开阔处等候。";if(!nav?.geolocation){message="此浏览器没有定位接口，可手工补录或使用带定位的照片。";emit();return;}active=true;started=now();const current=++epoch;emit();
    try{const id=nav.geolocation.watchPosition(position=>{if(!active||current!==epoch)return;try{const next=checkedPhoneFix(position,now());if(!fix||now()-fix.timestamp>10000||next.accuracy<=fix.accuracy)fix=next;message=fix.accuracy>30?"已取得定位，误差较大；可继续等待更稳定的读数。":"已取得定位，请核对坐标、时间和精度。";}catch(error){message=error.message;}emit();},error=>{if(!active||current!==epoch)return;message=locationError(error)+" 无网络也可尝试卫星定位；请到开阔处等待，不使用方案坐标代替。";if(error.code===1)stop(message);else emit();},{enableHighAccuracy:true,maximumAge:0,timeout:60000});if(active&&current===epoch)watch=id;else nav.geolocation.clearWatch(id);
      if(active)timer=timers.setInterval(()=>{if(now()-started>=90000){stop("本轮定位已停止，可重新开始；保存前请核对读数是否仍在30秒有效期内。");return;}emit();},1000);
    }catch(error){stop("定位接口未能启动："+error.message);}
  }
  return {start,stop,reset(){stop();fix=null;message="点击开始后才申请定位权限。";emit();},getFix(){if(!fix)throw new Error("尚未取得现场有效定位。");return checkedPhoneFix({coords:{latitude:fix.lat,longitude:fix.lng,altitude:fix.elevation,accuracy:fix.accuracy},timestamp:fix.timestamp},now());},state:()=>({fix,active,message}),dispose:()=>stop()};
}
export function createPhoneLocationController({modal,getScope,getRows,getPerson=()=>"",saveRecord,onAssociate,onSaved,doc=globalThis.document,window:win=globalThis,navigator:nav=globalThis.navigator,now=Date.now}){
  let scope,saved,busy=false,open=false;
  const dialog=doc?.querySelector?.("#dialog");
  function update(view){if(!open)return;const live=doc?.querySelector?.("#phone-gps-live"),save=doc?.querySelector?.("[data-phone-gps-save]");if(live){const f=view.fix;live.innerHTML='<p role="status">'+esc(view.message)+'</p>'+(f?'<dl class="detail-values"><div><dt>WGS84纬度／经度</dt><dd>'+f.lat.toFixed(7)+' / '+f.lng.toFixed(7)+'</dd></div><div><dt>定位时间</dt><dd>'+esc(timeLabel(f.fixTime))+' · '+Math.max(0,Math.floor((now()-f.timestamp)/1000))+'秒前</dd></div><div><dt>设备报告的水平精度</dt><dd>±'+f.accuracy.toFixed(1)+' m'+(f.accuracy>30?'（误差较大）':'')+'</dd></div><div><dt>海拔</dt><dd>'+(f.elevation===null?'未返回':f.elevation.toFixed(1)+' m')+'</dd></div></dl>':"");}if(save)save.disabled=busy||(!saved&&(!view.fix||now()-view.fix.timestamp>PHONE_FIX_MAX_AGE));}
  const session=createPhoneLocationSession({navigator:nav,now,onChange:update});
  const stop=()=>{open=false;session.stop();};
  const background=()=>{if(doc.hidden)session.stop("页面已切到后台，定位已停止；返回后请重新开始。");};
  const pagehide=()=>session.stop("页面已暂停，返回后请重新开始定位。");
  dialog?.addEventListener?.("close",stop);doc?.addEventListener?.("visibilitychange",background);win?.addEventListener?.("pagehide",pagehide);
  function show(){stop();session.reset();scope={...getScope()};if(!getRows().some(row=>row.kind==="point"&&row.id===scope.pointId))throw new Error("请先选择当前采样点并完成本机位点准备。");saved=null;open=true;
    modal("手机定位当前采样点",'<form id="phone-gps-form"><div class="modal-body"><p>关联采样点 <b>'+esc(scope.pointCode)+'</b>。手机定位可在无网时运行；能否取得位置和精度由iPhone系统、权限及现场卫星条件决定。</p><div class="actions">'+btn("开始手机定位","phone-gps-start",{style:"primary"})+btn("停止定位","phone-gps-stop")+'</div><div id="phone-gps-live" class="callout"></div><label class="field"><span>具名核对人员</span><input name="matchedBy" maxlength="300" value="'+esc(getPerson())+'" required></label><label class="inline"><input name="confirmed" type="checkbox" required>我在当前采样位点，已核对坐标、时间及精度</label><label class="inline"><input name="acceptLowAccuracy" type="checkbox">精度大于30米时，我已核对并接受当前误差，保留现场位置待后续复核</label><p id="phone-gps-error" class="form-error" role="alert" hidden></p><details open><summary>iPhone 16 定位步骤与离线说明</summary><p>进山前允许Safari定位和精确位置，在本窗口实际测试一次。现场点击“开始手机定位”后允许权限，屏幕保持前台，在开阔处等待。GNSS本身不要求移动网络；无辅助网络时冷启动可能更慢，林冠、峡谷可能无读数。飞行模式关闭Wi-Fi后也应提前实测本机定位。</p><p>只保存设备返回的实际WGS84坐标、时间和精度。读数超过30秒须重取；不能定位时请保留待补位置，或通过照片定位窗口补录。手机位置不会冒充照片原始EXIF，也不会覆盖方案坐标。</p></details></div><div class="modal-foot">'+btn("取消","close")+'<button class="button primary" type="submit" data-phone-gps-save disabled>核对并保存关联当前位点</button></div></form>',{type:"phone-gps"});update(session.state());
  }
  async function submit(event){if(event.target.id!=="phone-gps-form")return;event.preventDefault();if(busy)return;busy=true;update(session.state());const form=event.target,error=form.querySelector("#phone-gps-error");
    try{const current=getScope();if(scope.pointId!==current.pointId||scope.eventId!==current.eventId)throw new Error("当前采样点已改变，请重新定位后关联。");if(!saved){const values=new FormData(form),fix=session.getFix(),request=makePhoneWaypoint({fix,scope,person:values.get("matchedBy"),confirmed:values.get("confirmed")==="on",acceptLowAccuracy:values.get("acceptLowAccuracy")==="on",rows:getRows(),now:now()});session.stop("定位已停止，正在保存本机记录。");await saveRecord(request);saved=request.id;}await onAssociate({...scope,waypointId:saved});if(dialog?.open)dialog.close();await onSaved?.();}
    catch(problem){if(error){error.textContent=(saved?"定位已保存在本机；再次提交仅重试关联，不会重复创建。":"")+problem.message;error.hidden=false;}if(saved){for(const input of form.querySelectorAll("input"))input.disabled=true;const button=form.querySelector("[data-phone-gps-save]");if(button)button.textContent="重试关联已保存的定位";}}
    finally{busy=false;update(session.state());}
  }
  doc?.addEventListener?.("submit",submit);
  return {open:show,stop,async handle(action){if(!action.startsWith("phone-gps-"))return false;if(action==="phone-gps-open")show();else if(action==="phone-gps-start"){if(saved)throw new Error("定位已保存，请重试关联或关闭后重新测量。");session.start();}else if(action==="phone-gps-stop")session.stop("已停止定位，未自动保存。请在读数有效期内核对后保存。");return true;},dispose(){stop();dialog?.removeEventListener?.("close",stop);doc?.removeEventListener?.("submit",submit);doc?.removeEventListener?.("visibilitychange",background);win?.removeEventListener?.("pagehide",pagehide);}};
}
