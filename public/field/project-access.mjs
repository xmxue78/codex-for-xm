import { badge, btn, esc, options, table, valuesList } from "./ui.mjs";

export const ACCESS_ROLE_LABELS=["系统管理员","项目负责人","野外调查人员","调查小组负责人","大型真菌分类专家","微生物实验人员","数据审核人员","科研分析人员","只读访问人员"];
const accessYes=value=>value?"已允许":"未允许";

export function renderAccessPage(ctx) {
  const access=ctx.projectAccess||ctx.access,members=ctx.accessMembers;
  if(!access)return '<div class="page-head"><div><h1>项目成员与数据权限</h1><p>登录身份与授权信息待加载。</p></div></div>'+btn("读取当前权限","access-refresh");
  return '<div class="page-head"><div><h1>项目成员与数据权限</h1><p>角色权限与项目数据共享分别管理。新账号不会自动获得原项目台账或精确位置。</p></div><div class="actions">'+btn("刷新权限","access-refresh")+(access.canManage?btn("明确授权一位成员","access-add",{style:"primary"}):"")+'</div></div>'+
    '<section class="card card-pad"><h2>当前账号</h2>'+valuesList([["登录账号标识",esc(access.actor)],["角色",esc(access.role)],["可读取的台账",esc(access.shareProject?"经所有者明确授权的原项目共享台账":"本账号自己的台账")],["记录写入",accessYes(access.canWrite)],["数据复核",accessYes(access.canReview)],["成员授权管理",accessYes(access.canManage)],["精确坐标与原始附件",accessYes(access.preciseCoordinates)]])+'</section>'+
    (access.legacy?'<p class="callout">项目尚未启用服务端所有者配置，保留各账号原有的本人台账读写。此状态不提供成员授权、共享原项目数据或自动添加管理员。</p>':!access.preciseCoordinates?'<p class="callout">当前只提供结构化坐标的0.01度概览。原始附件可能含EXIF位置，未授权时不开放；精确数据仍保存在服务端。坐标概览不能覆盖原始采样定位。</p>':"")+
    (access.configurationError?'<p class="callout warn">'+esc(access.configurationError)+'</p>':"")+
    '<p class="fine muted">成员授权仅由已配置的项目所有者管理。分类专家、实验人员、数据审核和分析角色不自动扩大数据范围。授权撤销保留历史调查记录与权限变更日志；已下载到设备的资料不能远程收回。</p>'+
    (access.canManage?'<section class="card card-pad"><h2>所有者明确登记的授权</h2><p>“共享项目数据”和“精确坐标与原始附件”均默认不勾选。请按实际工作需要分别授权，账号标识须由成员提供；本页不发送邀请邮件。</p>'+(Array.isArray(members)?members.length?table(["账号标识","角色","共享原项目","精确位置 / 原附件","依据与指派人","操作"],members.map(member=>[esc(member.actor),esc(member.role),badge(member.shareProject?"是":"否",member.shareProject?"info":""),badge(member.preciseCoordinates?"是":"否",member.preciseCoordinates?"warn":""),esc(member.reason)+"<br>"+esc(member.assignedBy)+" · "+esc(member.assignedAt),btn("调整授权","access-edit",{attrs:{"data-actor":member.actor}})+btn("撤销授权","access-remove",{attrs:{"data-actor":member.actor}})]),"项目所有者明确授予的成员权限"):'<p class="mini-empty">尚未授予其他账号项目权限。</p>':'<p class="mini-empty">授权列表尚未读取，请点击刷新。</p>')+'</section>':"");
}

// api(path,{method,body}) accepts a plain JSON body. It may return a Response,
// a parsed payload, or the backend helper's {status,body} result.
export function createAccessController({modal,api,onSaved=()=>{},toast=()=>{}}) {
  let busy=false,editing=null;
  async function request(path,options={}) {
    const answer=await api(path,options);
    if(answer instanceof Response){const body=await answer.json();if(!answer.ok)throw new Error(body.error||"权限操作未完成。");return body;}
    if(answer && typeof answer.status==="number" && answer.body){if(answer.status>=400)throw new Error(answer.body.error||"权限操作未完成。");return answer.body;}
    if(answer?.error)throw new Error(answer.error);
    return answer;
  }
  async function refresh() {
    const response=await request("access"),access=response.access||response,members=access.canManage?(await request("access/members")).members:undefined;
    await onSaved({access,members});return {access,members};
  }
  function memberForm(member) {
    editing=member||null;
    modal(member?"调整成员明确授权":"明确授权成员",'<form id="access-member-form"><div class="modal-body"><p>仅对实际需要的账号授权。共享项目台账后，该成员可按角色访问原项目数据；精确坐标及可能包含EXIF的原始附件另行勾选。</p><div class="form-grid"><label class="field full"><span>成员登录账号ID（不是邮箱）</span><input name="actor" maxlength="200" required value="'+esc(member?.actor)+'"'+(member?' readonly':"")+'></label><label class="field full"><span>角色</span><select name="role">'+options(ACCESS_ROLE_LABELS,member?.role||"只读访问人员")+'</select></label><label class="inline full"><input name="shareProject" type="checkbox"'+(member?.shareProject?' checked':"")+'><span>明确共享原项目台账；未勾选时仅访问成员自己的台账</span></label><label class="inline full"><input name="preciseCoordinates" type="checkbox"'+(member?.preciseCoordinates?' checked':"")+'><span>明确允许当前台账的精确坐标及原始附件（可能含EXIF）</span></label><label class="field full"><span>授权或调整依据</span><textarea name="reason" maxlength="2000" required rows="4">'+esc(member?.reason)+'</textarea></label></div><p class="fine muted">成员角色不自动赋予授权管理能力；该操作仍由服务端配置的项目所有者执行。本页不会自动创建外部账号或发送邀请。</p><p id="access-error" class="form-error" role="alert" hidden></p></div><div class="modal-foot">'+btn("取消","close")+'<button class="button primary" type="submit">保存以上明确授权</button></div></form>',{type:"project-access"});
  }
  function revokeForm(member) {
    editing=member;
    modal("撤销成员授权",'<form id="access-remove-form"><div class="modal-body"><p>撤销 '+esc(member.actor)+' 的项目成员授权。该账号将恢复为本人台账只读，历史调查记录和权限变更日志保留。</p><p class="fine muted">已下载的离线资料不能远程收回。</p><label class="field"><span>撤销原因</span><textarea name="reason" rows="3" required maxlength="2000"></textarea></label><p id="access-error" class="form-error" role="alert" hidden></p></div><div class="modal-foot">'+btn("取消","close")+'<button class="button primary" type="submit">撤销以上授权</button></div></form>',{type:"project-access"});
  }
  document.addEventListener("click",async event=>{
    const button=event.target.closest('[data-action^="access-"]');if(!button||busy)return;busy=true;
    try {
      if(button.dataset.action==="access-refresh"){await refresh();toast("已读取当前服务端权限。");return;}
      const {access,members}=await refresh();if(!access.canManage)throw new Error("仅项目所有者可以管理成员授权。");
      if(button.dataset.action==="access-add"){memberForm(null);return;}
      const member=members?.find(member=>member.actor===button.dataset.actor);if(!member)throw new Error("该成员授权已变化，请刷新后核对。");
      if(button.dataset.action==="access-edit")memberForm(member);
      if(button.dataset.action==="access-remove")revokeForm(member);
    }catch(error){toast(error.message);}finally{busy=false;}
  });
  document.addEventListener("submit",async event=>{
    const form=event.target;if(!["access-member-form","access-remove-form"].includes(form.id))return;event.preventDefault();if(busy)return;busy=true;const submit=form.querySelector('button[type="submit"]');submit.disabled=true;
    try {
      const values=new FormData(form),body=form.id==="access-remove-form"?{actor:editing.actor,base:editing.revision,reason:String(values.get("reason")||"").trim()}:{actor:String(values.get("actor")||"").trim(),role:String(values.get("role")||""),shareProject:values.get("shareProject")==="on",preciseCoordinates:values.get("preciseCoordinates")==="on",reason:String(values.get("reason")||"").trim(),base:editing?.revision||0};
      await request("access/members",{method:form.id==="access-remove-form"?"DELETE":"POST",body});
      await refresh();form.closest("dialog")?.close();toast(form.id==="access-remove-form"?"已撤销授权并保留历史日志。":"已保存这次明确授权。");
    }catch(error){const node=form.querySelector("#access-error");node.hidden=false;node.textContent=error.message;}finally{busy=false;if(submit.isConnected)submit.disabled=false;}
  });
  return {refresh,openMember:memberForm};
}
