window.AdminGrantList=async function({root,catalog,roles,categories=[],api,notice,isCurrent,el,btn,field,tree}){
  root.replaceChildren();
  const toolbar=el('form',null,'grant-toolbar'),query=el('input'),search=btn('查询',()=>{},'primary');
  const roleFilter=el('select',null,'grant-role-filter');
  roleFilter.setAttribute('aria-label','按角色筛选管理员');
  function addRoleOptions(select,placeholder,assignedIds){
    const first=el('option',placeholder);first.value='';select.append(first);
    for(const role of roles){
      const disabled=role.RoleStatus!=='active',option=el('option',role.RoleName+(disabled?'（已禁用）':''));
      option.value=role.RoleID;
      if(assignedIds)option.disabled=disabled&&!assignedIds.has(role.RoleID);
      select.append(option);
    }
  }
  addRoleOptions(roleFilter,'全部角色');
  query.placeholder='输入手机号 / UID / 昵称查找用户';query.setAttribute('aria-label','搜索用户');search.type='submit';
  toolbar.append(roleFilter,query,search,btn('重置',()=>{roleFilter.value='';query.value='';return loadMembers();}),btn('+ 添加管理员',()=>addAdmin(),'primary'));
  const hint=el('p',null,'grant-hint'),results=el('div',null,'grant-results'),pagination=el('nav',null,'admin-pagination');
  pagination.setAttribute('aria-label','用户授权分页');
  hint.setAttribute('role','status');
  root.append(toolbar,hint,results,pagination);
  let rows=[],page=1,ticket=0,drawer=null;
  function message(text,tone){if(drawer?.open){const status=drawer.querySelector('[role="status"]');status.textContent=text;status.dataset.tone=tone||'warning';}else notice(text,tone);}
  async function loadMembers(keepPage=false){
    const current=++ticket,q=query.value.trim(),role=roles.find(r=>r.RoleID===roleFilter.value);
    let path='access/members';
    if(role)path+='?roleId='+encodeURIComponent(role.RoleID)+(q?'&q='+encodeURIComponent(q):'');
    else if(q)path='access/users?q='+encodeURIComponent(q);
    search.disabled=true;results.replaceChildren();pagination.replaceChildren();hint.textContent='正在查询…';
    try{
      const data=await api(path);if(!isCurrent()||current!==ticket)return;
      rows=data;page=keepPage?Math.min(page,Math.max(1,Math.ceil(rows.length/8))):1;
      render(role&&!q?'该角色尚未分配给任何管理员。':'没有找到匹配用户，请调整搜索条件。');
      hint.textContent=role?'已分配「'+role.RoleName+'」的管理员'+(role.RoleStatus==='active'?'':' · 角色已禁用，仍可查看或撤销分配')
        :q?'查询结果 · 可为用户分配或调整管理角色':'已分配角色的管理员 · 选择角色可按组查看，输入关键词可查找普通用户';
    }catch(e){
      if(current===ticket&&isCurrent()){hint.textContent='查询失败，请重新查询。';notice(e.message);}
    }finally{if(current===ticket)search.disabled=false;}
  }
  roleFilter.onchange=()=>loadMembers();
  toolbar.onsubmit=e=>{e.preventDefault();return loadMembers();};
  function addAdmin(){
    const modal=el('dialog',null,'grant-drawer');modal.setAttribute('aria-label','添加管理员');
    const header=el('div',null,'grant-drawer-header'),heading=el('div'),close=btn('×',()=>modal.close());close.setAttribute('aria-label','关闭添加管理员');
    heading.append(el('h2','添加管理员'),el('p','查找并确认已有用户，再选择管理角色和权限。用户继续使用原手机号与密码。'));header.append(heading,close);
    const form=el('form',null,'grant-drawer-form grant-add-form'),input=field(form,'手机号、UID 或昵称',''),submit=btn('查找用户',()=>{},'primary');
    input.required=true;input.placeholder='输入完整手机号、UID 或用户昵称';submit.type='submit';
    const feedback=el('p','请先查找要添加的用户。','grant-hint'),list=el('div',null,'grant-results');feedback.setAttribute('role','status');
    form.append(submit,feedback,list);modal.append(header,form);root.append(modal);modal.showModal();input.focus();
    let request=0;modal.addEventListener('close',()=>{request++;modal.remove();});
    form.onsubmit=async e=>{
      e.preventDefault();const q=input.value.trim();if(!q){input.focus();return;}
      const current=++request;submit.disabled=true;list.replaceChildren();feedback.textContent='正在查找用户…';
      try{
        const users=await api('access/users?q='+encodeURIComponent(q));if(current!==request||!modal.open||!isCurrent())return;
        feedback.textContent=users.length?'请确认用户身份后配置角色。最多显示 50 位，可用完整手机号或 UID 精确查找。':'没有找到用户，请检查手机号、昵称或 UID；新用户需先注册账号。';
        const table=el('table',null,'grant-table'),head=el('thead'),tr=el('tr'),body=el('tbody');
        for(const title of ['UID','用户昵称','手机号','账号状态','操作']){const th=el('th',title);th.scope='col';tr.append(th);}head.append(tr);table.append(head);
        for(const user of users){
          const row=el('tr'),action=el('td'),choose=btn('选择并配置角色',()=>{modal.close();openUser(user);});choose.disabled=user.AccountStatus!=='active';
          row.append(el('td',user.UID,'grant-uid'),el('td',user.Name),el('td',user.Phone),el('td',user.AccountStatus==='active'?'正常':'已禁用'));action.append(choose);row.append(action);body.append(row);
        }
        if(users.length){table.append(body);list.append(table);}
      }catch(error){if(current===request&&modal.open)feedback.textContent=error.message;}
      finally{if(current===request)submit.disabled=false;}
    };
  }
  function render(emptyText){
    results.replaceChildren();pagination.replaceChildren();
    const table=el('table',null,'grant-table'),thead=el('thead'),tr=el('tr'),body=el('tbody');
    for(const title of ['UID','用户昵称','已分配角色','账号状态','操作']){const th=el('th',title);th.scope='col';tr.append(th);}thead.append(tr);table.append(thead);
    for(const user of rows.slice((page-1)*8,page*8)){
      const tr=el('tr');tr.append(el('td',user.UID,'grant-uid'),el('td',user.Name));
      const role=el('td');role.append(el('span',user.RoleNames||'打开查看 / 分配角色',user.RoleNames?'grant-role':'rbac-muted'));tr.append(role);
      const state=el('td');state.append(el('span',user.AccountStatus==='active'?'正常':'已禁用','admin-status '+(user.AccountStatus==='active'?'is-positive':'is-negative')));tr.append(state);
      const action=el('td');action.append(btn('配置授权',()=>openUser(user),'grant-configure'));tr.append(action);body.append(tr);
    }table.append(body);results.append(table);if(!rows.length)results.append(el('p',emptyText,'grant-empty'));
    window.AdminPagination(pagination, page, rows.length, 8, target => { page=target; render(); });
  }
  async function openUser(user){
    try{
      const current=ticket,grants=await api('access/users/'+user.UID);if(!isCurrent()||current!==ticket)return;
      if(drawer){drawer.close();drawer.remove();}
      drawer=el('dialog',null,'grant-drawer');drawer.setAttribute('aria-label','用户授权：'+user.Name);
      const adding=!grants.roles.length;
      const header=el('div',null,'grant-drawer-header'),heading=el('div'),title=el('h2',adding?'添加管理员 · 配置角色与权限':'配置管理员授权'),close=btn('×',()=>drawer.close());close.setAttribute('aria-label','关闭授权面板');
      heading.append(title,el('p',user.Name+' · UID '+user.UID+(user.Phone?' · '+user.Phone:'')));header.append(heading,close);drawer.append(header);
      const form=el('form',null,'grant-drawer-form'),status=el('p',null,'grant-feedback');status.setAttribute('role','status');
      const top=el('fieldset',null,'grant-role-selector');top.append(el('legend','选择管理员角色'));
      const assignedIds=new Set(grants.roles.map(r=>String(r.RoleID))),checks=new Map(),editors=new Map();
      const area=el('div',null,'grant-permission-area'),footer=el('div',null,'grant-drawer-footer');
      form.append(top,status,area,footer);drawer.append(form);root.append(drawer);drawer.showModal();
      const modal=drawer;let pending=0,saving=false;
      modal.addEventListener('close',()=>{modal.remove();if(drawer===modal)drawer=null;});
      const cancel=btn('取消',()=>modal.close()),save=btn(adding?'添加并保存授权':'保存授权',()=>{},'primary');save.type='submit';footer.append(cancel,save);
      function refresh(){save.disabled=saving||pending>0||user.AccountStatus!=='active'||[...checks].some(([id,check])=>check.checked&&!editors.has(id));}
      function syncRoleSelection(){
        const superSelected=checks.get('1')?.checked;
        for(const role of roles){
          const id=String(role.RoleID),check=checks.get(id);
          if(superSelected&&id!=='1'){
            check.checked=false;
            const editor=editors.get(id);if(editor)editor.section.hidden=true;
          }
          check.disabled=user.AccountStatus!=='active'||role.RoleStatus!=='active'&&!check.checked||superSelected&&id!=='1';
        }
        refresh();
      }
      async function toggle(role,check){
        const id=String(role.RoleID);
        if(!check.checked){const editor=editors.get(id);if(editor)editor.section.hidden=true;refresh();return;}
        if(editors.has(id)){editors.get(id).section.hidden=false;return;}
        pending++;refresh();
        const section=el('section',null,'grant-role-permissions');area.append(section);
        section.append(el('h3',role.RoleName),el('p','正在加载权限…','grant-hint'));
        try{
          const [allowed,roleCategories]=await Promise.all([api('access/roles/'+id+'/permissions'),api('access/roles/'+id+'/categories').catch(()=>[])]);
          if(!modal.open||!isCurrent())return;
          const builtIn=id==='1',assigned=assignedIds.has(id),readOnly=role.RoleStatus!=='active'||user.AccountStatus!=='active';
          section.replaceChildren(el('h3',role.RoleName),el('p',readOnly?'用户或角色已禁用，当前权限仅供查看。':builtIn?'超级管理员固定拥有全部权限。':assigned?'可在角色权限范围内调整该用户的授权。':'默认选中角色全部权限，可按需调整。','grant-hint'));
          const scope=builtIn?catalog.filter(e=>e.type!=='module').map(e=>e.id):allowed;
          const selected=grants.permissions.filter(r=>String(r.RoleID)===id).map(r=>r.PermissionID);
          const allowedCategoryIds=new Set(roleCategories.map(Number));
          const categoryOptions=builtIn?categories:categories.filter(category=>allowedCategoryIds.has(Number(category.CategoryID)));
          const selectedCategories=builtIn?categoryOptions:(grants.categories||[]).filter(r=>String(r.RoleID)===id).map(r=>r.CategoryID);
          const categoryInputs=new Map();
          const collect=tree(section,builtIn?scope:assigned?selected:allowed,scope,builtIn,readOnly,{categories:categoryOptions,selected:selectedCategories,builtIn,readOnly,inputs:categoryInputs});
          editors.set(id,{section,collect,readOnly,categoryInputs});section.hidden=!check.checked;
        }catch(e){section.remove();message(e.message+'，请取消勾选该角色后重新勾选以重试。');}
        finally{pending--;refresh();}
      }
      const loads=[];
      for(const role of roles){
        const id=String(role.RoleID),label=el('label',null,'grant-role-option'),check=el('input');check.type='checkbox';check.value=id;
        check.checked=assignedIds.has(id);check.disabled=user.AccountStatus!=='active'||role.RoleStatus!=='active'&&!check.checked;
        checks.set(id,check);label.append(check,el('span',role.RoleName+(role.RoleStatus==='active'?'':'（已禁用）')));top.append(label);
        check.onchange=()=>{syncRoleSelection();return toggle(role,check);};
      }
      syncRoleSelection();
      for(const role of roles){const check=checks.get(String(role.RoleID));if(check.checked)loads.push(toggle(role,check));}
      area.prepend(el('p','勾选角色后可配置对应权限，保存后生效。取消勾选已分配的角色将撤销该角色授权。','grant-hint'));
      form.onsubmit=async e=>{
        e.preventDefault();if(saving||save.disabled)return;
        const selected=[...checks].filter(([,check])=>check.checked);
        if(adding&&!selected.length){message('请至少选择一个管理角色。');return;}
        const removed=[...assignedIds].filter(id=>!checks.get(id)?.checked);
        if(removed.length&&!confirm('确定撤销该用户的 '+removed.length+' 个角色及对应授权吗？'))return;
        saving=true;refresh();cancel.disabled=true;close.disabled=true;
        const disabled=new Map([...checks].map(([id,check])=>[id,check.disabled]));checks.forEach(check=>check.disabled=true);
        const prevent=e=>e.preventDefault();modal.addEventListener('cancel',prevent);
        try{
          await api('access/grants/batch',{uid:user.UID,roles:selected.map(([id])=>{
            const editor=editors.get(id);
            return {roleId:Number(id),permissions:editor.collect(),categories:[...editor.categoryInputs].filter(([,input])=>input.checked).map(([categoryId])=>Number(categoryId))};
          })});
          modal.close();if(!roleFilter.value)query.value='';await loadMembers(!!roleFilter.value);
          notice(adding?'管理员添加成功，用户可使用原账号登录管理中心。':'授权已保存','success');
        }catch(error){message(error.message);}
        finally{saving=false;refresh();checks.forEach((check,id)=>check.disabled=disabled.get(id));cancel.disabled=false;close.disabled=false;modal.removeEventListener('cancel',prevent);}
      };
      await Promise.all(loads);

    }catch(e){notice(e.message);}
  }
  await loadMembers();
  const targetUid=new URLSearchParams(location.search).get('uid');
  if(targetUid&&isCurrent()){
    try{
      const matches=await api('access/users?q='+encodeURIComponent(targetUid));
      if(!isCurrent())return;
      const user=matches.find(item=>String(item.UID)===targetUid);
      if(user)await openUser(user);else notice('目标用户不存在，请通过添加管理员重新查找。');
    }catch(error){if(isCurrent())notice(error.message);}
  }
};
