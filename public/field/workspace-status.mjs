import {btn,esc} from "./ui.mjs";
import {renderOfflineNotice} from "./offline.mjs";
import {renderSiteUpdate} from "./site-updates.mjs";

export function renderWorkspaceStatus({offline,update,pending=0,conflicts=0,syncLabel="",localLabel="",opened=false}){
  const pack=offline.ready?"离线包就绪":offline.total&&!offline.cacheReady?'离线包 '+offline.completed+'/'+offline.total:offline.phase==="reload"?"页面待更新":offline.phase==="error"?"离线准备异常":"离线准备中";
  const urgent=update.available||offline.outdated;
  return '<details class="workspace-status"'+(opened||offline.phase==="error"?' open':'')+'><summary><span>'+(localLabel||'本机台账')+'</span><span>待上传 <b>'+pending+'</b> 条'+(conflicts?' · 冲突 <b>'+conflicts+'</b> 项':'')+'</span><span>'+esc(syncLabel||'同步待核对')+'</span><span>'+esc(pack)+'</span></summary><div class="workspace-status-menu"><div class="actions">'+btn('同步／冲突核查','sync-panel',{style:'small'})+btn('本机应急导出','all-data-export',{style:'small'})+btn('操作快捷键','workspace-shortcuts',{style:'small'})+'</div>'+renderSiteUpdate(update)+renderOfflineNotice(offline)+'</div></details>'+
    (urgent?'<div class="workspace-update-alert" role="status"><span>网站有新版，当前草稿和未同步资料继续保留。</span>'+btn('保存草稿并更新','site-apply-update',{style:'primary small'})+'</div>':'');
}
