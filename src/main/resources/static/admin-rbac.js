/* Role and personal permission editors. All authorization is enforced again by the API. */
window.AdminRoles = async function(root, section, api, notice, isCurrent=()=>true) {
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
  const btn=(text,fn,cls)=>{const b=el('button',text,cls);b.type='button';b.onclick=fn;return b;};
  const catalog=await api('access/catalog'),roles=await api('access/roles');
  if(!isCurrent())return;
  root.replaceChildren();
  const layout=el('div',null,'rbac-layout'),sidebar=el('aside',null,'rbac-sidebar'),panel=el('div',null,'rbac-panel');layout.append(sidebar,panel);root.append(layout);
  const info=el('p','页面权限包含查询、详情与预览；操作权限独立勾选。个人授权不能超出角色范围。','admin-context');panel.append(info);
  function field(form,title,value,kind='input'){const label=el('label',null,'rbac-field'),input=el(kind);label.append(el('span',title),input);input.value=value||'';form.append(label);return input;}
  function tree(host,selected,allowed){
    const box=el('div',null,'rbac-tree'),inputs=new Map(),picked=new Set(selected.map(Number)),available=allowed&&new Set(allowed.map(Number));
    const table=el('table',null,'rbac-permission-table'),head=el('thead'),headrow=el('tr');
    for(const title of ['\u4e00\u7ea7\u6a21\u5757','\u4e8c\u7ea7\u9875\u9762','\u4e09\u7ea7\u64cd\u4f5c']){const th=el('th',title);th.scope='col';headrow.append(th);}head.append(headrow);table.append(head);
    for(const module of catalog.filter(e=>e.type==='module')){
      const group=el('tbody',null,'rbac-module'),pages=catalog.filter(e=>e.parent===module.id),all=el('input');all.type='checkbox';
      for(const [index,page] of pages.entries()){
        const row=el('tr',null,'rbac-page');
        if(index===0){const cell=el('td',null,'rbac-module-cell'),title=el('label');cell.rowSpan=pages.length;title.append(all,el('strong',module.name));cell.append(title);row.append(cell);}
        const pageCell=el('td'),label=el('label'),check=el('input');check.type='checkbox';check.value=page.id;check.checked=picked.has(page.id);check.disabled=!!available&&!available.has(page.id);inputs.set(page.id,check);label.append(check,el('span',page.name));pageCell.append(label);row.append(pageCell);
        const actionCell=el('td'),actions=el('div',null,'rbac-actions');for(const action of catalog.filter(e=>e.parent===page.id)){
          const l=el('label'),c=el('input');c.type='checkbox';c.checked=picked.has(action.id);c.disabled=!!available&&(!available.has(page.id)||!available.has(action.id));inputs.set(action.id,c);l.append(c,el('span',action.name));actions.append(l);c.onchange=()=>{if(c.checked)check.checked=true;sync();};
        }if(!actions.children.length)actions.append(el('span','\u4ec5\u67e5\u770b','rbac-muted'));actionCell.append(actions);row.append(actionCell);check.onchange=()=>{if(!check.checked)for(const a of catalog.filter(e=>e.parent===page.id))inputs.get(a.id).checked=false;sync();};group.append(row);
      }
      const members=()=>catalog.filter(e=>e.parent===module.id||catalog.some(p=>p.parent===module.id&&p.id===e.parent)).map(e=>inputs.get(e.id)).filter(c=>!c.disabled);
      const sync=()=>{const items=members(),n=items.filter(c=>c.checked).length;all.checked=!!items.length&&n===items.length;all.indeterminate=n>0&&n<items.length;all.disabled=!items.length;};all.onchange=()=>{members().forEach(c=>c.checked=all.checked);sync();};table.append(group);sync();
    }box.append(table);host.append(box);return ()=>[...inputs].filter(([,c])=>c.checked&&!c.disabled).map(([id])=>id);
  }
  async function perform(button,fn){button.disabled=true;try{await fn();notice('配置已保存，权限将在后续请求中生效。','success');}catch(e){notice(e.message);}finally{button.disabled=false;}}
  if(section==='roles'){
    sidebar.append(el('h3','管理角色'),btn('+ 新增角色',()=>editRole(),'primary'));
    for(const role of roles)sidebar.append(btn(role.RoleName+' · '+(role.RoleStatus==='active'?'启用':'停用'),()=>editRole(role)));
    let ticket=0;
    async function editRole(role={}){
      const current=++ticket;try{
        const selected=role.RoleID?await api('access/roles/'+role.RoleID+'/permissions'):[];if(ticket!==current||!root.contains(panel))return;
        panel.replaceChildren(info);panel.append(el('h2',role.RoleID?'编辑角色':'新增角色'));
        const form=el('form',null,'rbac-form'),name=field(form,'角色名称',role.RoleName),desc=field(form,'职责说明',role.RoleDescription,'textarea');name.required=true;name.maxLength=50;desc.maxLength=255;
        const status=field(form,'状态','','select');for(const [v,t] of [['active','启用'],['disabled','停用']]){const o=el('option',t);o.value=v;status.append(o);}status.value=role.RoleStatus||'active';
        const builtIn=String(role.RoleID)==='1';status.disabled=builtIn;let collect=()=>[];
        if(builtIn)form.append(el('p','超级管理员固定拥有全部权限，不能停用或删除。','admin-context'));else collect=tree(form,selected);
        const save=btn('保存角色',()=>{} ,'primary');save.type='submit';form.append(save);form.onsubmit=e=>{e.preventDefault();perform(save,async()=>{await api('access/roles',{id:role.RoleID?Number(role.RoleID):null,name:name.value,description:desc.value,status:status.value,permissions:builtIn?null:collect()});await window.AdminRoles(root,section,api,notice,isCurrent);});};
        if(role.RoleID&&!builtIn)form.append(btn('删除角色',e=>{if(confirm('确认删除该角色？已分配给用户的角色需先撤销分配。'))perform(e.currentTarget,async()=>{await api('access/roles/'+role.RoleID,{},'DELETE');await window.AdminRoles(root,section,api,notice,isCurrent);});},'danger'));if(builtIn){tree(form,catalog.filter(e=>e.type!=='module').map(e=>e.id));for(const input of form.querySelectorAll('input[type=checkbox]'))input.disabled=true;}panel.append(form);
      }catch(e){notice(e.message);}
    }await editRole(roles[0]||{});
  }else{
    await window.AdminGrantList({root,catalog,roles,api,notice,isCurrent,el,btn,field,tree});
  }
};
