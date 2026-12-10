window.AdminGrantList=async function({root,catalog,roles,api,notice,isCurrent,el,btn,field,tree}){
  root.replaceChildren();
  const toolbar=el('form',null,'grant-toolbar'),query=el('input'),search=btn('查询',()=>{},'primary');
  query.placeholder='搜索管理员，或输入昵称 / UID 查找用户';query.setAttribute('aria-label','搜索用户');search.type='submit';
  toolbar.append(query,search,btn('重置',()=>{query.value='';loadMembers();}));
  const hint=el('p','默认展示已分配角色的管理员；查找普通用户后可为其分配角色。','grant-hint'),results=el('div',null,'grant-results'),pagination=el('div',null,'grant-pagination');
  root.append(toolbar,hint,results,pagination);
  let rows=[],page=1,ticket=0,drawer=null;
  function message(text,tone){if(drawer?.open){const status=drawer.querySelector('[role="status"]');status.textContent=text;status.dataset.tone=tone||'warning';}else notice(text,tone);}
  async function loadMembers(){
    const current=++ticket;search.disabled=true;
    try{const q=query.value.trim(),data=await api(q?'access/users?q='+encodeURIComponent(q):'access/members');if(!isCurrent()||current!==ticket)return;rows=data;page=1;render();hint.textContent=q?'查询结果 · 可为用户分配或调整管理角色':'已分配角色的管理员 · 点击配置授权查看权限';}
    catch(e){if(current===ticket&&isCurrent())notice(e.message);}finally{if(current===ticket)search.disabled=false;}
  }
  toolbar.onsubmit=e=>{e.preventDefault();loadMembers();};
  function render(){
    results.replaceChildren();pagination.replaceChildren();
    const table=el('table',null,'grant-table'),thead=el('thead'),tr=el('tr'),body=el('tbody');
    for(const title of ['UID','用户昵称','已分配角色','账号状态','操作']){const th=el('th',title);th.scope='col';tr.append(th);}thead.append(tr);table.append(thead);
    for(const user of rows.slice((page-1)*8,page*8)){
      const tr=el('tr');tr.append(el('td',user.UID,'grant-uid'),el('td',user.Name));
      const role=el('td');role.append(el('span',user.RoleNames||'打开查看 / 分配角色',user.RoleNames?'grant-role':'rbac-muted'));tr.append(role);
      const state=el('td');state.append(el('span',user.AccountStatus==='active'?'正常':'已禁用','admin-status '+(user.AccountStatus==='active'?'is-positive':'is-negative')));tr.append(state);
      const action=el('td');action.append(btn('配置授权',()=>openUser(user),'grant-configure'));tr.append(action);body.append(tr);
    }table.append(body);results.append(table);if(!rows.length)results.append(el('p','没有找到匹配用户，请调整搜索条件。','grant-empty'));
    const count=el('span','共 '+rows.length+' 位 · 每页 8 位'),prev=btn('上一页',()=>{page--;render();}),next=btn('下一页',()=>{page++;render();});prev.disabled=page===1;next.disabled=page*8>=rows.length;
    pagination.append(count,prev,el('span',page+' / '+Math.max(1,Math.ceil(rows.length/8))),next);
  }
  async function openUser(user){
    try{
      const grants=await api('access/users/'+user.UID);if(!isCurrent())return;
      if(drawer){drawer.close();drawer.remove();}
      drawer=el('dialog',null,'grant-drawer');drawer.setAttribute('aria-label','用户授权：'+user.Name);
      const header=el('div',null,'grant-drawer-header'),heading=el('div'),title=el('h2','配置用户授权'),close=btn('×',()=>drawer.close());close.setAttribute('aria-label','关闭授权面板');
      heading.append(title,el('p',user.Name+' · UID '+user.UID));header.append(heading,close);drawer.append(header);
      const form=el('form',null,'grant-drawer-form'),status=el('p',null,'grant-feedback');status.setAttribute('role','status');
      const top=el('div',null,'grant-role-selector'),selector=field(top,'管理角色','','select');
      for(const role of roles){const option=el('option',role.RoleName+(role.RoleStatus==='active'?'':'（已停用）'));option.value=role.RoleID;selector.append(option);}
      selector.value=grants.roles[0]?.RoleID||roles.find(r=>r.RoleID!=='1'&&r.RoleStatus==='active')?.RoleID||roles[0]?.RoleID||'';
      const area=el('div',null,'grant-permission-area'),footer=el('div',null,'grant-drawer-footer');form.append(top,status,area,footer);drawer.append(form);root.append(drawer);drawer.showModal();
      const modal=drawer;let seq=0;
      modal.addEventListener('close',()=>{seq++;modal.remove();if(drawer===modal)drawer=null;});
      async function chooseRole(){
        const current=++seq;footer.replaceChildren();area.replaceChildren(el('p','正在读取权限…','grant-empty'));status.textContent='';
        try{
          const id=selector.value;if(!id){area.replaceChildren(el('p','请先创建角色'));return;}
          const allowed=await api('access/roles/'+id+'/permissions');if(current!==seq||!modal.open||!isCurrent())return;
          const role=roles.find(r=>r.RoleID===id),assigned=grants.roles.some(r=>r.RoleID===id),builtIn=id==='1',selected=grants.permissions.filter(r=>r.RoleID===id).map(r=>r.PermissionID);
          area.replaceChildren(el('p',builtIn?'超级管理员固定拥有全部权限。':assigned?'已分配此角色，可在角色范围内调整个人权限。':'尚未分配此角色，默认勾选角色全部权限。','grant-hint'));
          const scope=builtIn?catalog.filter(e=>e.type!=='module').map(e=>e.id):allowed;
          const collect=tree(area,builtIn?scope:assigned?selected:allowed,scope);
          if(builtIn)for(const input of area.querySelectorAll('input'))input.disabled=true;
          const cancel=btn('取消',()=>modal.close()),save=btn(assigned?'保存授权':'分配角色并保存',()=>{},'primary');save.type='submit';save.disabled=role?.RoleStatus!=='active'||user.AccountStatus!=='active';footer.append(cancel,save);
          async function commit(button,fn){button.disabled=true;selector.disabled=true;cancel.disabled=true;
            const prevent=e=>e.preventDefault();modal.addEventListener('cancel',prevent);
            try{await fn();modal.close();notice('授权已更新','success');await loadMembers();}catch(e){message(e.message);button.disabled=false;}finally{selector.disabled=false;cancel.disabled=false;modal.removeEventListener('cancel',prevent);}}
          form.onsubmit=e=>{e.preventDefault();commit(save,()=>api('access/grants',{uid:user.UID,roleId:Number(id),permissions:builtIn?[]:collect()}));};
          if(assigned){const revoke=btn('撤销此角色',()=>{if(confirm('确认撤销此角色及其个人权限？'))commit(revoke,()=>api('access/users/'+user.UID+'/roles/'+id,{},'DELETE'));},'danger');footer.prepend(revoke);}
        }catch(e){message(e.message);area.replaceChildren(el('p','权限加载失败，请切换角色重试。','grant-empty'));}
      }selector.onchange=chooseRole;await chooseRole();
    }catch(e){notice(e.message);}
  }
  await loadMembers();
};
