/* Role and personal permission editors. All authorization is enforced again by the API. */
window.AdminRoles = async function(root, section, api, notice, isCurrent=()=>true,selectedId) {
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
  const btn=(text,fn,cls)=>{const b=el('button',text,cls);b.type='button';b.onclick=fn;return b;};
  const [catalog,roles,categories]=await Promise.all([api('access/catalog'),api('access/roles'),api('access/categories').catch(()=>[])]);
  if(!isCurrent())return;
  root.replaceChildren();
  const layout=el('div',null,'rbac-layout'),sidebar=el('aside',null,'rbac-sidebar'),panel=el('div',null,'rbac-panel');layout.append(sidebar,panel);root.append(layout);
  function field(form,title,value,kind='input'){const label=el('label',null,'rbac-field'),input=el(kind);label.append(el('span',title),input);input.value=value||'';form.append(label);return input;}
  function tree(host,selected,allowed,builtIn=false,readOnly=false,categoryConfig=null){
    const scope=allowed&&new Set(allowed.map(Number));
    const available=new Set(catalog.filter(entry=>
      builtIn||(!entry.superOnly&&(!scope||scope.has(entry.id)))
    ).map(entry=>entry.id));
    const box=el('div',null,'rbac-tree'),inputs=new Map(),picked=new Set(selected.map(Number));
    const table=el('table',null,'rbac-permission-table'),head=el('thead'),headrow=el('tr');
    for(const title of ['\u4e00\u7ea7\u6a21\u5757','\u4e8c\u7ea7\u9875\u9762','\u4e09\u7ea7\u64cd\u4f5c']){const th=el('th',title);th.scope='col';headrow.append(th);}head.append(headrow);table.append(head);
    for(const module of catalog.filter(e=>e.type==='module')){
      const video=module.id===200;
      const group=el('tbody',null,'rbac-module'),pages=catalog.filter(e=>e.parent===module.id),all=el('input');all.type='checkbox';
      const count=el('small',null,'rbac-count'),members=[];
      let toggleCategories=null;
      function option(host,entry,enabled){
        const label=el('label'),input=el('input');
        input.type='checkbox';
        input.value=entry.id;
        input.checked=enabled&&picked.has(entry.id);
        input.disabled=!enabled||builtIn||readOnly;
        if(enabled)members.push(input);
        inputs.set(entry.id,input);
        label.append(input,el('span',entry.name));
        if(entry.type==='action'&&entry.superOnly)label.append(el('small','仅超级管理员','rbac-muted'));
        host.append(label);
        return input;
      }
      function sync(){
        const n=members.filter(input=>input.checked).length;
        all.checked=n>0&&n===members.length;
        all.indeterminate=n>0&&n<members.length;
        all.disabled=builtIn||readOnly||!members.length;
        count.textContent=members.length?'已选 '+n+' / '+members.length:'无可选权限';
      }
      for(const [index,page] of pages.entries()){
        const row=el('tr',null,'rbac-page');
        if(index===0){
          const cell=el('td',null,'rbac-module-cell'),title=el('label');
          cell.rowSpan=pages.length;
          const name=el('strong',module.name);
          if(video){name.className='rbac-video-title';name.title='点击选择视频分区';name.onclick=event=>{event.preventDefault();event.stopPropagation();toggleCategories?.();};}
          title.append(all,name);
          cell.append(title,count);
          if(video){
            const picker=el('div',null,'rbac-category-picker'),trigger=el('button',null,'rbac-category-trigger'),menu=el('div',null,'rbac-category-menu');
            trigger.type='button';trigger.setAttribute('aria-expanded','false');menu.hidden=true;
            let allCategories=null;
            function updateSummary(checked,total){
              if(!categoryConfig){trigger.textContent='分区：由角色统一配置 ▾';return;}
              const list=[...categoryConfig.inputs.values()];
              const n=checked??list.filter(input=>input.checked).length,totalCount=total??list.length;
              trigger.textContent='分区：'+(categoryConfig.builtIn?'全部分区':!totalCount?'暂无可选':!n?'未选择':n===totalCount?'全部分区':'已选 '+n+' 个')+' ▾';
            }
            function syncCategories(){
              if(!categoryConfig)return;
              const list=[...categoryConfig.inputs.values()],n=list.filter(input=>input.checked).length;
              if(allCategories){allCategories.checked=n>0&&n===list.length;allCategories.indeterminate=n>0&&n<list.length;}
              updateSummary(n,list.length);
            }
            if(categoryConfig){
              if((categoryConfig.categories||[]).length){
                const allLabel=el('label',null,'rbac-category-all');allCategories=el('input');allCategories.type='checkbox';
                allCategories.disabled=categoryConfig.builtIn||categoryConfig.readOnly;
                allLabel.append(allCategories,el('span','全选'));menu.append(allLabel);
                for(const category of categoryConfig.categories){
                  const label=el('label'),input=el('input');
                  input.type='checkbox';input.value=category.CategoryID;
                  input.checked=categoryConfig.selected.map(Number).includes(Number(category.CategoryID));
                  input.disabled=categoryConfig.builtIn||categoryConfig.readOnly;
                  input.onchange=syncCategories;
                  categoryConfig.inputs.set(String(category.CategoryID),input);
                  label.append(input,el('span',category.CategoryName));menu.append(label);
                }
                allCategories.onchange=()=>{for(const input of categoryConfig.inputs.values())if(!input.disabled)input.checked=allCategories.checked;syncCategories();};
              }else menu.append(el('span','暂无可选分区','rbac-muted'));
            }else menu.append(el('span','由角色统一配置','rbac-muted'));
            updateSummary();syncCategories();
            const toggle=()=>{menu.hidden=!menu.hidden;trigger.setAttribute('aria-expanded',String(!menu.hidden));};
            toggleCategories=toggle;
            trigger.onclick=toggle;
            picker.append(trigger,menu);cell.append(picker);
          }
          row.append(cell);
        }
        const pageCell=el('td'),enabled=available.has(page.id);
        const check=option(pageCell,page,enabled);
        if(page.superOnly&&!builtIn)pageCell.append(el('small','仅超级管理员','rbac-muted'));
        const actionCell=el('td'),actions=el('div',null,'rbac-actions'),children=[];
        for(const action of catalog.filter(e=>e.parent===page.id)){
          const input=option(actions,action,enabled&&available.has(action.id));
          children.push(input);
          input.onchange=()=>{
            if(input.checked)check.checked=true;
            sync();
          };
        }
        check.onchange=()=>{
          for(const child of children)if(!child.disabled)child.checked=check.checked;
          sync();
        };
        if(!children.length)actions.append(el('span','仅查看','rbac-muted'));
        actionCell.append(actions);
        row.append(pageCell,actionCell);
        group.append(row);
      }
      all.onchange=()=>{
        for(const input of members)input.checked=all.checked;
        sync();
        if(video&&all.checked)toggleCategories?.();
      };
      table.append(group);
      sync();
    }
    box.append(table);host.append(box);return ()=>[...inputs].filter(([,c])=>c.checked&&!c.disabled).map(([id])=>id);
  }
  if(section==='grants'){
    return window.AdminGrantList({root,catalog,roles,categories,api,notice,isCurrent,el,btn,field,tree});
  }
  let ticket=0,busy=false;
  const buttons=new Map();
  sidebar.append(el('h3','管理角色'),btn('+ 新增角色',()=>editRole(),'primary'));
  function labelRole(role){
    const active=role.RoleStatus==='active';
    buttons.get(role).replaceChildren(el('span',role.RoleName),el('small',active?'启用':'禁用',active?'is-active':''));
  }
  for(const role of roles){
    const item=btn(null,()=>editRole(role),'rbac-role');
    buttons.set(role,item);
    labelRole(role);
    sidebar.append(item);
  }
  async function editRole(role={}){
    if(busy)return;
    const current=++ticket,id=role.RoleID,builtIn=String(id)==='1';
    let selected,selectedCategories=[];
    try{
      selected=builtIn?catalog.map(e=>e.id):id?await api('access/roles/'+id+'/permissions'):[];
      selectedCategories=builtIn?categories.map(c=>Number(c.CategoryID)):id?await api('access/roles/'+id+'/categories').catch(()=>[]):[];
    }catch(e){
      if(isCurrent()&&current===ticket)notice(e.message);
      return;
    }
    if(!isCurrent()||ticket!==current||!root.contains(panel))return;
    for(const [item,button] of buttons)button.setAttribute('aria-pressed',String(item===role));
    const header=el('div',null,'rbac-editor-heading'),statusBox=el('div',null,'rbac-status');
    const toggle=btn(null,toggleStatus,'rbac-switch'),caption=el('span');
    toggle.setAttribute('role','switch');
    toggle.setAttribute('aria-label','角色状态');
    toggle.disabled=builtIn;
    function showStatus(){
      const active=role.RoleStatus!=='disabled';
      toggle.setAttribute('aria-checked',String(active));
      toggle.title=builtIn?'超级管理员始终启用':active?'禁用角色':'启用角色';
      caption.textContent=active?'已启用':'已禁用';
    }
    showStatus();
    statusBox.append(el('span','角色状态'),toggle,caption);
    header.append(el('h2',id?'编辑角色':'新增角色'),statusBox);
    const form=el('form',null,'rbac-form');
    const name=field(form,'角色名称',role.RoleName),desc=field(form,'职责说明',role.RoleDescription,'textarea');
    name.required=true;name.maxLength=50;desc.maxLength=255;
    if(builtIn)form.append(el('div','超级管理员固定拥有全部权限，不能禁用或删除。','admin-context'));
    const categoryInputs=new Map();
    const collect=tree(form,selected,null,builtIn,false,{categories,selected:selectedCategories,builtIn,readOnly:false,inputs:categoryInputs});
    const footer=el('div',null,'rbac-form-footer'),save=el('button','保存角色','primary');
    save.type='submit';
    footer.append(save);
    if(id&&!builtIn)footer.append(btn('删除角色',deleteRole,'danger'));
    form.append(footer);
    panel.replaceChildren(header,form);

    async function perform(fn){
      if(busy||!isCurrent())return;
      busy=true;ticket++;
      sidebar.inert=form.inert=toggle.disabled=save.disabled=true;
      try{await fn();}
      catch(e){if(isCurrent())notice(e.message);}
      finally{
        busy=sidebar.inert=form.inert=save.disabled=false;
        toggle.disabled=builtIn;
      }
    }
    function toggleStatus(){
      if(builtIn||busy)return;
      const status=role.RoleStatus==='disabled'?'active':'disabled';
      if(!id){role.RoleStatus=status;showStatus();return;}
      return perform(async()=>{
        await api('access/roles/'+id+'/status',{status});
        if(!isCurrent())return;
        role.RoleStatus=status;
        showStatus();
        labelRole(role);
        notice(role.RoleName+(status==='active'?' 已启用':' 已禁用'),'success');
      });
    }
    form.onsubmit=e=>{
      e.preventDefault();
      const data={id:id?Number(id):null,name:name.value.trim(),description:desc.value,permissions:builtIn?null:collect(),categories:builtIn?null:[...categoryInputs].filter(([,input])=>input.checked).map(([id])=>Number(id))};
      if(!id)data.status=role.RoleStatus||'active';
      return perform(async()=>{
        const result=await api('access/roles',data);
        if(!isCurrent())return;
        if(id){
          role.RoleName=name.value=data.name;
          role.RoleDescription=data.description;
          labelRole(role);
        }else await window.AdminRoles(root,section,api,notice,isCurrent,result.id);
        if(isCurrent())notice('角色已保存，权限将在后续请求中生效。','success');
      });
    };
    function deleteRole(){
      if(!confirm('确认删除该角色？已分配给用户的角色需先撤销分配。'))return;
      return perform(async()=>{
        await api('access/roles/'+id,{},'DELETE');
        if(!isCurrent())return;
        await window.AdminRoles(root,section,api,notice,isCurrent);
        if(isCurrent())notice('角色已删除','success');
      });
    }
  }
  await editRole(roles.find(role=>String(role.RoleID)===String(selectedId))||roles[0]);
};
