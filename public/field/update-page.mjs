import {runSiteRecovery} from "./site-updates.mjs";
const message=document.getElementById("update-message"),progress=document.getElementById("update-progress"),version=document.getElementById("update-version"),retry=document.getElementById("update-retry");
const requested=new URLSearchParams(location.search).get("view"),view=["#quick","#weather","#progress","#map"].includes(requested)?requested:"#quick";
document.getElementById("update-back").href="/"+view;
let working=false;
async function start(){
  if(working)return;working=true;retry.disabled=true;message.removeAttribute("role");
  try {await runSiteRecovery({view,onProgress:info=>{message.textContent=info.message;if(info.build)version.textContent="最新页面版本 "+info.build.slice(0,8);progress.hidden=!info.total;if(info.total){progress.max=info.total;progress.value=info.completed||0;}}});}
  catch(error){message.textContent=error.message||"更新暂未完成，请稍后重试。";message.setAttribute("role","alert");}
  finally {working=false;retry.disabled=false;}
}
retry.addEventListener("click",start);
void start();
