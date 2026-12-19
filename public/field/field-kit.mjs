import {btn,esc,timeLabel} from "./ui.mjs";

const bytes=n=>n>=1024*1024?(n/1024/1024).toFixed(1)+" MiB":Math.ceil((n||0)/1024)+" KiB";
export async function inspectDeviceStorage(nav=globalThis.navigator,{requestPersistence=false}={}){
  const storage=nav?.storage;let estimate={},persistent=null;
  try{estimate=await storage?.estimate?.()||{};}catch{}
  try{persistent=await storage?.persisted?.()??null;if(!persistent&&requestPersistence&&storage?.persist)persistent=await storage.persist();}catch{}
  return {usage:Number.isFinite(estimate.usage)?estimate.usage:null,quota:Number.isFinite(estimate.quota)?estimate.quota:null,persistent};
}
export function fieldKitChecklist(offline,photoProbe){
  return [
    ["调查页面与功能",offline.cacheReady&&offline.controlled&&!offline.outdated,offline.completed+" / "+offline.total+" 项缓存"],
    ["计划位点",offline.dataReady,(offline.points||0)+" / "+(offline.totalPoints||163)+" 个计划位点"],
    ["本机采样台账",offline.storageReady,"断网保存、关闭后重开"],
    ["原图本机保存",!!photoProbe,photoProbe?"已写入并读回核验":"点击下载按钮，核验照片存储"],
    ["离线参照资料",offline.cacheReady,"孟塞尔土壤色卡PDF、WGS 84 位点图、手机操作说明"]
  ];
}
export function createFieldKitController({modal,getOffline,getState,prepare,probePhotos,attachmentStatus,readAttachment,readMeta,writeMeta,build,navigator:nav=globalThis.navigator,doc=globalThis.document}){
  let opened=false,busy=false,stopped=false,files,storage={},probe,message="",progress="";
  const dialog=doc?.querySelector?.("#dialog");
  const close=()=>{opened=false;stopped=true;};dialog?.addEventListener?.("close",close);
  function render(){if(!opened)return;const scrollTop=dialog?.scrollTop||0;const offline=getOffline(),checks=fieldKitChecklist(offline,probe?.build===build),ready=checks.every(([,ok])=>ok),state=getState(),pending=state.queue.length,issues=state.queue.filter(op=>op.problem).length;
    const space=storage.quota===null||storage.quota===undefined?"Safari未报告可用额度，请预留足够设备空间。":"本站已用 "+bytes(storage.usage||0)+" / 浏览器额度 "+bytes(storage.quota)+"；额度不等于设备真实剩余容量。";
    modal("iPhone 16 离线调查准备",'<div class="modal-body"><p class="callout '+(ready?'':'warn')+'" role="status">'+(ready?"离线调查资料已核验。仍须在本机完成下方飞行模式演练。":esc(offline.title)+"；请下载并核验本机原图保存。")+'</p><ul class="field-kit-checks">'+checks.map(([label,ok,detail])=>'<li><b>'+esc(label)+' · '+(ok?"已准备":"待准备")+'</b><span>'+esc(detail)+'</span></li>').join("")+'</ul>'+(probe?'<p class="fine muted">本机原图存储核验：'+esc(timeLabel(probe.at))+'。'+(probe.build!==build?'页面已升级，请重新核验。':'')+'</p>':"")+'<div class="actions">'+btn(busy?"正在处理，请保持页面前台":"下载并核验离线资料","field-kit-download",{style:"primary",attrs:{disabled:busy}})+(offline.outdated||!offline.controlled?btn("刷新启用离线","offline-reload",{attrs:{disabled:busy}}):"")+btn("核验本机与同步状态","field-kit-refresh",{attrs:{disabled:busy}})+'</div><p role="status" class="field-kit-progress">'+esc(progress||message)+'</p><section class="summary-block"><h3>记录、照片与同步</h3><p>本机记录 '+state.rows.length+' 条；待同步 '+pending+' 次变更；待核对 '+issues+' 次。'+(nav.onLine?"设备报告已联网。":"设备报告无网络。")+'</p><p>'+(files?'已有附件 '+files.total+' 份，完整保存在本机 '+files.local+' 份（'+bytes(files.localBytes)+'）；仅云端／本机缺少 '+files.missing.length+' 份。待同步变更涉及 '+files.pending+' 份原件。'+(files.pendingMissing?'其中 '+files.pendingMissing+' 份本机缺失，回网下载或核对后再确认同步。':''):'正在核验原始附件。')+'</p><p>'+esc(space)+'</p><p class="fine muted">'+(storage.persistent===true?'浏览器已授予持久存储。':storage.persistent===false?'当前为浏览器尽力保存；建议添加至主屏幕并定期导出原件备份。':'此Safari未提供持久存储状态。')+'勿清除本站数据或用无痕窗口采样。</p><div class="actions">'+btn("下载已有记录的原始附件","field-kit-files",{attrs:{disabled:busy}})+btn("立即同步","sync-now",{attrs:{disabled:busy}})+btn("查看同步与冲突","sync-panel")+btn("所有数据导出","all-data-export")+'</div><p class="fine muted">下载附件会保存当前台账引用的照片与仪器原件，可能占用较多空间。失败会保留已下载文件，可继续下载；不会删除或覆盖调查记录。</p></section><details open class="field-kit-guide"><summary>iPhone 16：进山前、山区操作、回网同步</summary><ol><li><b>进山前联网：</b>在Safari普通窗口直接打开本站，登录项目账号并同步；点击“下载并核验离线资料”，等待“离线工作已就绪”。需查看以前的照片时，再下载已有记录的原始附件。</li><li><b>添加至主屏幕：</b>Safari分享菜单中选择“添加到主屏幕”。随后从新图标联网打开，再在这个窗口下载核验一次；以后一直使用同一个入口。Safari与主屏幕窗口的数据不能假定相互共享。</li><li><b>两步路离线地图</b> 在本站“武夷山国家公园地图”下载 KML 或 GPX 计划点，在两步路中导入并下载调查区离线底图。定位权限只需授予两步路。本站测坡度和坡向另需授权运动与方向。</li><li><b>离线演练</b> 开启飞行模式，关闭 Wi-Fi，分别重开本站和两步路。核对 163 个位点、色卡、实采标注与离线地图。现场轨迹和返航在两步路操作。</li><li><b>无网山区</b> 在两步路新建实际标注，回本站选同一编号，点“录入两步路位置”，粘贴 WGS 84 实采坐标或读取标注文件。坐标系不清楚时先记标注名称。登记全部样品后点“保存并选择下一位点”。</li><li><b>照片与土壤：</b>网页拍照不保证写入EXIF定位。原图按事件／样品归档；照片定位窗口只读取原图实际包含的位置与时间。可用两步路实采标注补充现场位置，缺失值不推测。土壤色度照片估测须核对；没有仪器文件时可用土壤窗口“导入选项／手工补录”登记实测值。</li><li><b>回网后：</b>回到同一入口，保持页面在前台，登录同一项目账号并点击“立即同步”。服务器逐份确认原件校验码和记录版本后才移除待同步项；断线可重试。打开“同步与离线”，确认待同步为0、无待核对事项和最近同步时间更新，再导出备份。Safari后台或锁屏期间不会保证自动上传。</li><li><b>多人协作：</b>每台设备分别下载核验，事先分配不重叠的1–3600样品编号。重号或同时修改会保留为待核对，人工处理后继续同步。</li></ol></details><p class="fine muted">离线资料包含本站调查功能、计划位点、WGS 84 位点图、孟塞尔色卡及操作说明。在线道路底图和外链官方规划PDF仍需网络；离线地图提供经纬网与本机点位。</p></div><div class="modal-foot">'+btn("完成，返回采样页","close")+'</div>',{type:"field-kit"});
    if(dialog)dialog.scrollTop=scrollTop;
  }
  async function inspect(){files=await attachmentStatus();storage=await inspectDeviceStorage(nav);probe=await readMeta("fieldKitPhotoProbe");}
  async function run(action){if(busy)return;busy=true;stopped=false;message="";progress="正在核验，请保持页面前台。";render();
    try{
      if(action==="download"){
        await prepare();await probePhotos();probe={build,at:new Date().toISOString()};await writeMeta("fieldKitPhotoProbe",probe);storage=await inspectDeviceStorage(nav,{requestPersistence:true});
        message=getOffline().ready?"离线页面、位点和原图保存已核验，请完成飞行模式重开演练。":"资料正在下载或等待刷新，请按离线状态提示完成后再次检查。";
      }else if(action==="files"){
        files=await attachmentStatus();if(files.missing.length&&!nav.onLine)throw new Error("已有原件尚未全部保存在本机，请联网登录后下载；新采集的原图仍可离线保存。");
        const list=files.missing;let completed=0;for(const file of list){if(stopped)break;progress="下载原始附件 "+(++completed)+" / "+list.length+" · "+file.name;render();await readAttachment(file);}
        message=stopped?"已停止后续下载，已下载原件保留在本机。":"原始附件下载已结束，请核对本机完整数量。";
      }
      await inspect();if(action==="files"&&files.missing.length)message+=" 仍有 "+files.missing.length+" 份未保存到本机，请检查空间及登录状态后重试。";
    }catch(error){message=(error.name==="QuotaExceededError"?"本机空间不足，尚未完成下载或核验，请导出备份后释放设备空间。":error.message);}
    finally{busy=false;progress="";render();}
  }
  return {async open(){opened=true;message="";files=undefined;render();try{await inspect();}catch(error){message=error.message;}render();},suspend:close,notify(){render();},async refresh(){if(opened&&!busy)await run("refresh");},async handle(action){if(!action.startsWith("field-kit-"))return false;if(action==="field-kit-open")await this.open();else if(["field-kit-download","field-kit-files","field-kit-refresh"].includes(action))await run(action.slice(10));return true;},dispose(){close();dialog?.removeEventListener?.("close",close);}};
}
