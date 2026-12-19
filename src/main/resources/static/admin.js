(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const sections = [
    ['profile','个人资料','个人中心'],
    ['statistics','统计大屏','统计'],
    ['users','用户查询','用户管理','用户查询&资料审核'],['profiles','用户资料审核','用户管理','用户查询&资料审核'],['report-users','举报用户处理','用户管理','举报用户处理'],
    ['categories','视频分区','视频管理','视频分区'],['videos','视频审核','视频管理','视频查询&审核'],['report-videos','举报视频处理','视频管理','举报视频处理'],
    ['report-danmaku','举报弹幕管理','互动管理','举报弹幕管理'],['report-comments','举报评论管理','互动管理','举报评论管理'],['report-replies','举报回复管理','互动管理','举报回复管理'],
    ['roles','\u89d2\u8272\u7ba1\u7406','\u7cfb\u7edf\u7ba1\u7406','roles'],['grants','\u7528\u6237\u6388\u6743','\u7cfb\u7edf\u7ba1\u7406','grants'],['report-types','\u4e3e\u62a5\u7c7b\u578b','\u7cfb\u7edf\u7ba1\u7406','report-types'],['logs','\u64cd\u4f5c\u65e5\u5fd7',null]
  ];
  const labels = {UID:'管理员编号',Name:'管理员名称',IsSuperAdmin:'身份',AccountStatus:'账号状态',RegistrationTime:'创建时间',LastLoginTime:'最后登录',Phone:'手机号',PermissionID:'权限编号',PermissionName:'权限名称',PermissionType:'所属模块',PermissionDescription:'权限说明',GrantUID:'授权人',GrantTime:'授权时间',UID:'用户编号',Name:'昵称',AccountStatus:'账号状态',LevelID:'等级编号',RegistrationTime:'注册时间',AuditID:'审核编号',AuditStatus:'审核状态',AuditReason:'审核意见',AuditTime:'审核时间',UserProfileAuditID:'申请编号',HeadUrl:'头像',Signature:'简介',SubmitTime:'提交时间',VideoTitle:'视频标题',VideoID:'视频编号',VideoDescription:'视频简介',CoverUrl:'封面',VideoContent:'视频内容',CategoryID:'分区编号',CategoryName:'分区名称',CategoryDescription:'分区描述',ReportID:'举报编号',ReportTypeID:'类型编号',TargetID:'目标编号',TargetType:'适用对象',TargetContent:'被举报内容',ReporterName:'举报人',ReportTypeName:'举报类型',ReportTypeDescription:'类型说明',ReportTypeStatus:'类型状态',DetailedDescription:'举报说明',Status:'处理状态',ReportTime:'举报时间',HandleResult:'处理结果',HandleReason:'处理意见',HandleTime:'处理时间',CreationTime:'创建时间',UsageCount:'使用次数',OperationLogID:'日志编号',OperationType:'原始操作类型',OperationResult:'操作结果',OperationDescription:'原始操作说明',OperationTime:'操作时间'};
  Object.assign(labels,{UrgencyLevel:'\u7d27\u6025\u7a0b\u5ea6',IsAdmin:'管理身份',OperationIntroduction:'操作描述',OperatorName:'\u64cd\u4f5c\u4eba',OperatorUID:'\u64cd\u4f5c\u4eba UID'});
  const columns={logs:['OperationTime','OperatorName','OperationIntroduction','OperationResult'],users:['UID','Name','Phone','AccountStatus','LevelID'],profiles:['AuditID','UID','Name','Signature','SubmitTime','AuditStatus'],videos:['AuditID','VideoID','VideoTitle','UID','SubmitTime','AuditStatus'],categories:['CategoryID','CategoryName','CategoryDescription'], 'report-types':['ReportTypeID','ReportTypeName','TargetType','ReportTypeStatus','UsageCount','CreationTime']};
  const editFields={profile:['Name'],categories:['CategoryName','CategoryDescription'],'report-types':['ReportTypeName','ReportTypeDescription','TargetType','ReportTypeStatus']};
  Object.assign(labels,{PendingAuditID:'申请编号',VideoDuration:'视频时长（秒）',CompilationID:'所属合集编号',Statement:'创作声明',PendingTags:'申请标签',GrantedCount:'已授权管理员数',VideoStatus:'视频状态',VisibleStatus:'可见范围'});
  const listTitles = {roles:'\u89d2\u8272\u4e0e\u6743\u9650',profile:'账号信息',admins:'管理员列表',permissions:'权限类型',grants:'授权明细',users:'用户列表',profiles:'资料审核列表',videos:'视频审核列表',categories:'分区列表','report-types':'举报类型列表',logs:'操作记录'};
  const createNames = {permissions:'新增权限',grants:'授予权限',categories:'新增分区','report-types':'新增举报类型'};
  const icons = {
    '个人中心':'M20 21v-2a6 6 0 0 0-12 0v2M14 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8',
    '系统管理':'M12 3 3 7v5c0 5 9 9 9 9s9-4 9-9V7l-9-4Zm-4 9 3 3 5-6',
    '用户管理':'M16 21v-2a5 5 0 0 0-10 0v2M11 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M18 4a4 4 0 0 1 0 7m1 4a5 5 0 0 1 3 4v2',
    '视频管理':'M4 4h16v16H4zM10 8l6 4-6 4V8Z',
    '互动管理':'M21 4H3v13h5l4 4v-4h9V4ZM7 9h10M7 13h6',
    '举报管理':'M5 21V3m0 1h14l-3 5 3 5H5',
    '统计':'M4 4v16h16M8 16v-4m5 4V8m5 8V5',
    logs:'M7 3h10l3 3v15H4V3h3Zm1 5h8M8 12h8M8 16h5',
    empty:'M4 5h16v15H4zM8 9h8M8 13h5'
  };
  let account, section=location.pathname.split('/')[2]||'statistics', page=1,total=0,rows=[],pending=null,sequence=0,loading=false;
  function node(tag,text,cls){const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;}
  function icon(name){const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.classList.add('admin-nav-icon');const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',icons[name]||icons.empty);svg.append(path);return svg;}
  function button(text,fn,cls){const b=node('button',text,cls);b.type='button';b.onclick=fn;return b;}
  function notice(message,tone='warning'){$('admin-message').textContent=message;$('admin-message').dataset.tone=tone;$('admin-message').hidden=!message;}
  async function api(endpoint,data,method){
    const options={cache:'no-store',headers:{}};
    if(data){const response=await fetch('/api/auth/csrf',{cache:'no-store'}).catch(()=>{throw Error('网络连接失败，请稍后重试');});if(!response.ok)throw Error('获取会话失败，请刷新重试');const {token}=await response.json();options.method=method||'POST';options.headers={'Content-Type':'application/json','X-CSRF-Token':token};options.body=JSON.stringify(data);}
    const response=await fetch('/api/admin/'+endpoint,options).catch(()=>{throw Error('网络连接失败，请检查服务后重试');});
    if(response.status===401){location.replace('/?admin-login=1');throw Error('请先登录');}
    if(!response.ok){const error=await response.json().catch(()=>({}));throw Object.assign(Error(error.message||error.detail||({403:'没有此模块的管理权限',409:'记录已变更或存在关联记录，请刷新检查',503:'管理员手机号配置尚未完成'}[response.status])||'请求失败，请稍后重试'),{status:response.status});}
    const text=await response.text();return text?JSON.parse(text):null;
  }
  const pageIds={users:110,profiles:120,'report-users':130,videos:210,'report-videos':220,categories:230,'report-danmaku':310,'report-comments':320,'report-replies':330,roles:410,grants:420,'report-types':430};
  function can(action){if(section==='profile')return true;const offsets={create:1,edit:2,delete:3,approve:1,reject:2,keep:1,remove:2,enable:3,disable:4};return (account.permissionIds||[]).map(Number).includes(pageIds[section]+(offsets[action]||0));}
  const reportTargets=['视频','弹幕','评论','回复','私信','用户'];
  function format(k,v){
    if(k==='UrgencyLevel')return ['','普通','优先','紧急'][Number(v)]||'—';
    if(k==='IsAdmin')return Number(v)?'已分配管理角色':'普通用户';
    if(v==null||v==='')return '—';
    if(k==='IsSuperAdmin')return Number(v)===1?'超级管理员':'普通管理员';
    if(['AccountStatus','AccountStatus'].includes(k))return v==='active'?'启用':'禁用';
    if(k==='AuditStatus')return ['待审核','已通过','已退回'][v]??v;
    if(k==='Status')return Number(v)?'已处理':'待处理';
    if(k==='ReportTypeStatus')return Number(v)?'启用':'禁用';
    if(k==='HandleResult')return ['保留','删除','下架','禁用'][v]??v;
    if(k==='OperationTime')return String(v).replace('T',' ').slice(0,19);
    if(k==='OperationResult')return Number(v)?'成功':'失败';
    if(k==='TargetType'&&section!=='logs'){
      const ids=String(v).split(',');
      return ids.length===reportTargets.length?'全部':ids.map(id=>reportTargets[id]??id).join('、');
    }
    return String(v).replace(/T(?=\d\d:)/,' ');
  }
  function statusClass(k,v){
    if(v==null)return '';
    if(k==='AuditStatus')return ['is-pending','is-positive','is-negative'][Number(v)]||'';
    if(k==='UrgencyLevel')return ['','is-info','is-pending','is-negative'][Number(v)]||'';
    if(k==='Status')return Number(v)?'is-positive':'is-pending';
    if(['AccountStatus','AccountStatus'].includes(k))return v==='active'?'is-positive':'is-negative';
    if(k==='ReportTypeStatus'||k==='OperationResult')return Number(v)?'is-positive':'is-negative';
    if(k==='HandleResult')return Number(v)===0?'is-positive':'is-negative';
    if(k==='IsSuperAdmin')return 'is-info';return '';
  }
  function badge(k,v){return node('span',format(k,v),'admin-status '+statusClass(k,v));}
  function empty(title,detail,action){const box=node('div',null,'admin-empty');box.append(icon('empty'),node('strong',title),node('p',detail));if(action)box.append(button('重新加载',action));return box;}
  function variants(){
    if(['profiles','videos'].includes(section))return [['','全部申请'],['0','待审核'],['1','已通过'],['2','已退回']];
    if(section.startsWith('report-')&&section!=='report-types')return [['','全部举报'],['0','待处理'],['1','已处理']];
    if(['admins','users'].includes(section))return [['','全部账号'],['active','已启用'],['banned','已禁用']];
    if(section==='report-types')return [['','全部类型'],['1','已启用'],['0','已禁用']];return [];
  }
  const reportQueues = new Map([[0,'report-videos'],[1,'report-danmaku'],[2,'report-comments'],[3,'report-replies'],[5,'report-users']]);
  function pendingReportQueues(){
    return [...reportQueues.values()].filter(key=>account.permissions.includes(key));
  }
  function syncTabs(){
    document.querySelector('.admin-report-queues')?.remove();
    for(const tab of $('admin-tabs').children)tab.setAttribute('aria-pressed',String(tab.dataset.value===$('admin-state').value));
    const queues=pendingReportQueues();
    if($('admin-state').value==='0' && queues.includes(section) && queues.length>1){
      const links=node('nav',null,'admin-report-queues');
      links.setAttribute('aria-label','切换待处理举报分类');
      for(const key of queues){
        const link=node('a',sections.find(item=>item[0]===key)[1]);
        link.href='/admin/'+key+'?state=0';
        if(key===section)link.setAttribute('aria-current','page');
        links.append(link);
      }
      $('admin-tabs').after(links);
    }
  }
  function setupFilters(){
    const select=$('admin-state'),tabs=$('admin-tabs'),options=variants();select.hidden=true;tabs.hidden=!options.length;
    if(select.dataset.section!==section){select.dataset.section=section;select.replaceChildren();tabs.replaceChildren();
      for(const [v,t] of options.length?options:[['','全部']]){const o=node('option',t);o.value=v;select.append(o);if(options.length){const b=button(t,()=>{if(loading)return;select.value=v;page=1;load();});b.dataset.value=v;tabs.append(b);}}
      const initial = new URLSearchParams(location.search).get('state');
      select.value = options.some(([value]) => value === initial) ? initial : '';
    }syncTabs();
    setupLogFilters();
  }
  function setupLogFilters(){
    const form=$('admin-search');
    form.elements.q.parentElement.hidden=section==='logs';
    for(const [key,title] of [['operator','操作人'],['type','操作类型']]){
      let select=$('admin-log-'+key);
      if(!select){select=node('select');select.id='admin-log-'+key;select.name=key;select.setAttribute('aria-label','筛选'+title);select.append(new Option('全部'+title,''));select.onchange=()=>{page=1;load();};$('admin-search').insertBefore(select,$('admin-state'));}
      select.hidden=section!=='logs';
    }
    for(const [name,title] of [['startDate','开始日期'],['endDate','结束日期']]){
      let input=form.elements[name];
      if(!input){
        const label=node('label',title,'log-date');
        input=node('input');
        input.name=name;
        input.type='date';
        label.append(input);
        form.insertBefore(label,$('admin-state'));
      }
      input.disabled=section!=='logs';
      input.parentElement.hidden=input.disabled;
    }
  }
  function updateLogFilters(filters){
    for(const [key,title] of [['operator','操作人'],['type','操作类型']]){
      const select=$('admin-log-'+key),value=select.value;
      select.replaceChildren(new Option('全部'+title,''));
      for(const item of filters[key]||[]){
        const label=key==='type'?logTypeLabel(item.label):item.label;
        select.append(new Option(label,item.value));
      }
      select.value=value;
    }
  }
  const logModules={
    login:'登录后台',logout:'退出登录',password:'修改登录密码',phone:'修改手机号',profile:'修改个人资料',profiles:'审核用户资料',
    videos:'审核视频',categories:'管理视频分区','report-types':'管理举报类型',access:'管理角色与授权'
  };
  const reportSubjects={'report-users':'用户','report-videos':'视频','report-danmaku':'弹幕','report-comments':'评论','report-replies':'回复'};
  function logTypeLabel(type){
    if(Object.hasOwn(logModules,type))return logModules[type];
    if(Object.hasOwn(reportSubjects,type))return '处理'+reportSubjects[type]+'举报';
    return [...Object.values(logModules),'处理举报','改密身份核验'].includes(type)?type:'其他后台操作';
  }
  function logIntroduction(row){
    const raw=row.OperationDescription||'';
    if(raw&&!/^(POST|DELETE|PATCH|PUT) \/api\/admin\//.test(raw))return raw;
    const [,method,path='',detail='']=raw.match(/^(POST|DELETE|PATCH|PUT) \/api\/admin\/([^ ]+)(?: · (.*))?$/)||[];
    const [module,resource,id,sub,role]=path.split('/');
    const [,action,target]=detail.match(/^([a-z]+) id=(\d*) /)||[];
    const number=target?' #'+target:'';
    if(path==='password/verify')return '改密身份核验';
    if(module==='profiles'||module==='videos'){
      const verb=action==='approve'?'通过':action==='reject'?'退回':'审核';
      return verb+(module==='profiles'?'用户资料修改申请':'视频投稿')+number;
    }
    if(Object.hasOwn(reportSubjects,module)){
      const subject=reportSubjects[module];
      const decision=action==='keep'?'保留'+subject:action==='remove'?
        (module==='report-users'?'禁用用户':module==='report-videos'?'下架视频':'删除'+subject):'';
      return '处理'+subject+'举报'+number+(decision?'，'+decision:'');
    }
    if(module==='categories'||module==='report-types'){
      const verb={create:'新增',edit:'编辑',delete:'删除',enable:'启用',disable:'停用'}[action]||'管理';
      return verb+(module==='categories'?'视频分区':'举报类型')+number;
    }
    if(module==='access'){
      if(resource==='grants')return '更新用户授权';
      if(resource==='users'&&sub==='roles'&&method==='DELETE')return '撤销用户 '+id+' 的角色 #'+role;
      if(resource==='roles'){
        if(method==='DELETE')return '删除角色 #'+id;
        if(sub==='status')return detail==='status=active'?'启用角色 #'+id:detail==='status=disabled'?'停用角色 #'+id:'调整角色 #'+id+' 的状态';
        return '保存角色与权限';
      }
    }
    if(Object.hasOwn(logModules,module))return logModules[module];
    return logTypeLabel(row.OperationType);
  }
  function busy(value){loading=value;$('admin-content').setAttribute('aria-busy',String(value));$('admin-prev').disabled=value||page<=1;$('admin-next').disabled=value||page*20>=total;for(const b of $('admin-tabs').children)b.disabled=value;}
  async function load(){
    const ticket=++sequence;notice('');const config=sections.find(s=>s[0]===section);
    if(!config){$('admin-content').replaceChildren(empty('管理模块不存在','请从左侧菜单选择管理模块。'));return;}
    $('admin-title').textContent=config[1];
    $('admin-group').textContent=section==='logs'
      ? (Number(account.IsSuperAdmin)===1?'全部管理员':'仅本人')
      : config[2];
    document.querySelectorAll('#admin-nav a').forEach(a=>{if(a.dataset.section===section){a.setAttribute('aria-current','page');const group=a.closest('details');if(group)group.open=true;}else a.removeAttribute('aria-current');});
    const statistics = section === 'statistics';
    const dashboard = $('admin-statistics');
    $('admin-records').hidden = statistics;
    dashboard.hidden = !statistics;
    if (statistics) {
      window.AdminStatistics(dashboard, api, (key, reports) => {
        if(key==='reportType')return pendingReportQueues().includes(reportQueues.get(reports)) ? reportQueues.get(reports) : null;
        if(key!=='reports')return account.permissions.includes(key) ? key : null;
        const queues=pendingReportQueues();
        return reports.filter(item=>item.count>0).map(item=>reportQueues.get(item.type))
          .find(queue=>queues.includes(queue)) || queues[0];
      });
      return;
    }
    dashboard.replaceChildren();
    $('admin-create').hidden=!createNames[section]||!can('create');$('admin-create').textContent='+ '+(createNames[section]||'新增');$('admin-search').hidden=section==='profile';document.querySelector('.admin-pagination').hidden=section==='profile';
    $('admin-search').elements.q.placeholder=section==='videos'?'搜索审核编号、视频标题或投稿人编号':section==='profiles'?'搜索审核编号、用户编号或昵称':'搜索编号、名称或内容';
    setupFilters();
    if(['roles','grants'].includes(section)){
      $('admin-create').hidden=true;$('admin-search').hidden=true;document.querySelector('.admin-pagination').hidden=true;
      busy(true);try{await window.AdminRoles($('admin-content'),section,api,notice,()=>ticket===sequence);}catch(e){notice(e.message);}finally{if(ticket===sequence)busy(false);}return;
    }
    busy(true);$('admin-content').replaceChildren(empty('正在加载','请稍候，正在读取管理记录…'));
    try{
      const fields=$('admin-search').elements;
      const params=new URLSearchParams({page,state:$('admin-state').value});
      if(section==='logs'){
        for(const name of ['operator','type','startDate','endDate'])params.set(name,fields[name].value);
        if(fields.startDate.value && fields.endDate.value && fields.startDate.value>fields.endDate.value)
          throw new Error('开始日期不能晚于结束日期');
      }else params.set('q',fields.q.value);
      const result=await api(section+'?'+params);
      if(ticket!==sequence)return;
      rows=result.rows;
      total=result.total;
      if(section==='logs'){
        updateLogFilters(result.filters||{});
        rows=rows.map(row=>({...row,OperationIntroduction:logIntroduction(row)}));
      }
      render();
    }
    catch(e){if(ticket===sequence){total=0;$('admin-count').textContent='加载失败';$('admin-content').replaceChildren(empty('暂时无法加载',e.message,load));}}
    finally{if(ticket===sequence)busy(false);}
  }
  function render(){
    const root=$('admin-content');root.replaceChildren();$('admin-page').textContent=page;$('admin-count').textContent='共 '+total+' 条记录 · 第 '+page+' / '+Math.max(1,Math.ceil(total/20))+' 页';
    if(!rows.length){root.append(empty('暂无相关记录','可以调整搜索条件，或稍后再来查看。'));return;}
    if(section==='profile'){
      const row=rows[0],hero=node('div',null,'admin-profile-hero'),text=node('div'),meta=node('p');
      text.append(node('h3',row.Name));meta.append(badge('IsSuperAdmin',row.IsSuperAdmin),node('span','管理员编号 '+row.UID));text.append(meta);
      const actions=node('div',null,'admin-profile-actions');
      actions.append(button('修改手机号',changePhone),button('修改密码',changePassword),button('编辑个人资料',()=>edit(row),'primary'));
      hero.append(node('span',String(row.Name).slice(0,1),'admin-profile-avatar'),text,actions);
      const dl=node('dl',null,'admin-profile');for(const k of ['UID','Name','Phone','IsSuperAdmin','AccountStatus','RegistrationTime','LastLoginTime']){const item=node('div',null,'admin-profile-item'),dd=node('dd');dd.append(/Status|Type/.test(k)?badge(k,row[k]):node('span',format(k,row[k])));item.append(node('dt',labels[k]||k),dd);dl.append(item);}root.append(hero,dl);return;
    }
    const cols=section==='report-types' && $('admin-state').value!==''
      ? columns[section].filter(key=>key!=='ReportTypeStatus')
      : columns[section]||['ReportID','TargetContent','ReporterName','ReportTypeName','UrgencyLevel','ReportTime','Status'];
    const table=node('table'),head=node('tr'),thead=node('thead'),body=node('tbody');
    if(section==='report-types')table.className='admin-report-types';
    if(section==='logs')table.className='admin-logs-table';
    cols.concat('操作').forEach(k=>{const th=node('th',labels[k]||k);th.scope='col';head.append(th);});thead.append(head);table.append(thead);
    rows.forEach(row=>{const tr=node('tr');cols.forEach(k=>{const td=node('td');const text=/Status|Result/.test(k)?badge(k,row[k]):node('span',format(k,row[k]),'cell'+(/ID$|Time$/.test(k)?' cell-number':''));text.title=format(k,row[k]);td.append(text);tr.append(td);});
      const td=node('td'),actions=node('div',null,'row-actions');if(section!=='report-types')actions.append(button('查看详情',()=>detail(row)));
      if(editFields[section]&&section!=='grants'&&can('edit'))actions.append(button('编辑',()=>edit(row)));
      if(section==='categories'&&can('delete'))actions.append(button('删除',()=>confirmAction(row,'delete'),'destructive'));
      if(section==='report-types'){
        if(Number(row.ReportTypeStatus)===1&&can('disable'))actions.append(button('禁用',()=>confirmAction(row,'delete'),'destructive'));
        if(Number(row.ReportTypeStatus)===0&&can('enable'))actions.append(button('启用',()=>confirmAction(row,'enable')));
      }
      if(section==='admins'&&Number(row.IsSuperAdmin)===0)actions.append(button(row.AccountStatus==='active'?'禁用':'启用',()=>confirmAction(row,'status'),row.AccountStatus==='active'?'destructive':''));
      if(['profiles','videos'].includes(section)&&Number(row.AuditStatus)===0&&(can('approve')||can('reject')))actions.append(button('去审核',()=>review(row)));
      if(section.startsWith('report-')&&section!=='report-types'&&Number(row.Status)===0&&(can('keep')||can('remove')))actions.append(button('去处理',()=>review(row)));
      td.append(actions);tr.append(td);body.append(tr);
    });table.append(body);root.append(table);
  }
  function id(row){return String(row[({profile:'UID',admins:'UID',permissions:'PermissionID',grants:'UID',categories:'CategoryID','report-types':'ReportTypeID',profiles:'AuditID',videos:'AuditID'}[section])||'ReportID']||'');}
  function isReviewSection(){
    return ['profiles','videos'].includes(section)||(section.startsWith('report-')&&section!=='report-types');
  }
  function open(title,save='保存修改',danger=false){
    const dialog=$('admin-dialog');
    dialog.classList.toggle('review-drawer',isReviewSection());
    $('admin-fields').replaceChildren();
    $('admin-fields').scrollTop=0;
    $('admin-editor-error').textContent='';
    $('admin-dialog-title').textContent=title;
    $('admin-save').hidden=false;
    $('admin-save').textContent=save;
    $('admin-save').classList.toggle('danger',danger);
    $('admin-save').classList.toggle('primary',!danger);
    $('admin-cancel').textContent='取消';
    if(!dialog.open)dialog.showModal();
  }
  function context(title,description,warning=false){const box=node('div',null,'admin-context'+(warning?' is-warning':''));box.append(node('strong',title),node('span',description));$('admin-fields').append(box);}
  function field(key,value,options){
    const label=node('label');label.append(node('span',labels[key]||({reason:'处理意见',result:'处理结果'}[key])||key));let input;
    if(options){input=node('select');for(const [v,t] of options){if(key==='result'&&v!==''&&!can(['profiles','videos'].includes(section)?(Number(v)===1?'approve':'reject'):(Number(v)===0?'keep':'remove')))continue;const o=node('option',t);o.value=v;input.append(o);}}
    else input=node(/Description|reason|Signature/.test(key)?'textarea':'input');
    input.name=key;input.value=value??(options?String(options[0][0]):'');input.required=!['PermissionDescription','CategoryDescription'].includes(key);
    const lengths={Name:16,PermissionName:30,PermissionType:30,CategoryName:80,ReportTypeName:30,reason:255};if(lengths[key])input.maxLength=lengths[key];
    if(!options)input.placeholder='请输入'+(labels[key]||'处理意见');if(/ID$/.test(key)){input.inputMode='numeric';input.pattern='[1-9][0-9]*';}
    label.append(input);$('admin-fields').append(label);return input;
  }
  function mediaPreview(row, key) {
    const kind = {HeadUrl:'avatar',CoverUrl:'cover',VideoContent:'stream'}[key];
    if (!kind) return null;
    const recordId = row.AuditID || (section === 'users' ? row.UID : row.ReportID);
    if (!recordId || !['videos','profiles','users','report-videos','report-users'].includes(section)) return null;
    const base = '/api/admin/' + encodeURIComponent(section) + '/' + encodeURIComponent(recordId) + '/media/';
    const box = node('div',null,'admin-media-preview');
    const media = node(kind === 'stream' ? 'video' : 'img');
    const error = node('p',null,'admin-media-error');
    error.hidden = true;
    error.setAttribute('role','status');
    media.src = base + kind;
    if (kind === 'stream') {
      media.controls = true;
      media.preload = 'metadata';
      media.playsInline = true;
      media.poster = base + 'cover';
    } else media.alt = labels[key];
    media.onerror = () => {
      error.replaceChildren(document.createTextNode(labels[key] + '\u52a0\u8f7d\u5931\u8d25\uff0c\u8bf7\u91cd\u8bd5\u3002'), retry);
      error.hidden = false;
    };
    const retry = button('\u91cd\u65b0\u52a0\u8f7d', () => {
      error.hidden = true;
      if (kind === 'stream') media.load();
      else media.src = base + kind + '?reload=' + Date.now();
    });
    error.append(retry);
    box.append(media,error);
    return box;
  }
  function details(row,processing=false){
    const dl=node('dl',null,'admin-detail-grid');
    const fields = {...row};
    if (['users','report-users'].includes(section)) fields.HeadUrl ??= '';
    if (section === 'report-videos') { fields.CoverUrl ??= ''; fields.VideoContent ??= ''; }
    const extra=node('dl',null,'admin-detail-grid');
    const priority=['VideoTitle','Name','ReportTypeName','ReporterName','SubmitTime','ReportTime','TargetContent','DetailedDescription','Signature','HeadUrl','VideoContent','VideoDescription','CoverUrl'];
    const keys=processing?[...priority.filter(k=>k in fields),...Object.keys(fields).filter(k=>!priority.includes(k))]:Object.keys(fields);
    keys.forEach(k=>{
      const v=fields[k];
      if(k==='Password'||(section==='logs'&&k==='TargetType'))return;
      const item=node('div',null,'admin-detail-item'+(/Content|Description|Reason|Signature|Url|Tags/.test(k)?' is-wide':'')),dd=node('dd');
      const preview = mediaPreview(row,k);
      dd.append(preview || (/Status|Result/.test(k)?badge(k,v):node('span',format(k,v))));
      item.append(node('dt',labels[k]||k),dd);
      (processing&&!priority.includes(k)?extra:dl).append(item);
    });
    $('admin-fields').append(dl);
    if(extra.childElementCount){
      const more=node('details',null,'review-more');
      more.append(node('summary','更多记录信息'),extra);
      $('admin-fields').append(more);
    }
  }
  function detail(row){open(isReviewSection()?reviewTitle(row):'记录详情');pending=null;$('admin-save').hidden=true;$('admin-cancel').textContent='关闭';details(row);
    if(section==='users'&&Number(account.IsSuperAdmin)===1){
      const grant=button(Number(row.IsAdmin)?'配置管理员授权':'设为管理员',()=>navigate('grants',false,row.UID),'primary');
      grant.disabled=row.AccountStatus!=='active';
      if(grant.disabled)grant.title='已禁用的用户不能添加为管理员';
      $('admin-fields').append(grant);
    }
  }
  function changePhone(){
    open('修改手机号','确认修改');
    pending={section:'phone'};
    context('当前手机号 '+account.Phone,'新手机号将用于前台和管理后台登录。暂不发送短信，请确认号码属于本人。修改后所有设备需重新登录。');
    for(const [name,title] of [['newPhone','新手机号'],['confirmation','确认新手机号'],['currentPassword','当前登录密码']]){
      const label=node('label'),input=node('input');
      input.name=name;
      input.required=true;
      input.placeholder='请输入'+title;
      if(name==='currentPassword'){
        input.type='password';
        input.autocomplete='current-password';
      }else{
        input.type='tel';
        input.autocomplete='off';
        input.pattern='1[3-9][0-9]{9}';
        input.maxLength=11;
      }
      label.append(node('span',title),input);
      $('admin-fields').append(label);
    }
    $('admin-editor').elements.newPhone.focus();
  }
  function changePassword(){
    openPasswordChange(api, account.Phone, () => {
      try { sessionStorage.setItem('admin-password-changed','1'); } catch {}
      location.replace('/?admin-login=1');
    });
  }
  function reportChoices(key,row){
    const multiple=key==='TargetType';
    const group=node('fieldset',null,'report-choices');
    group.append(node('legend',labels[key]));
    const options=multiple?['全部',...reportTargets].map((label,i)=>[i-1,label]):[[1,'启用'],[0,'禁用']];
    const selected=String(row[key]??(multiple?'-1':'1')).split(',');
    const inputs=options.map(([value,title])=>{
      const label=node('label'), input=node('input');
      input.type=multiple?'checkbox':'radio';
      input.name=key;
      input.value=String(value);
      input.checked=selected.includes(input.value);
      if(!multiple&&row.ReportTypeID&&!input.checked)input.disabled=!can(value?'enable':'disable');
      label.append(input,node('span',title));
      group.append(label);
      return input;
    });
    if(multiple){
      const [all,...items]=inputs;
      function sync(clicked){
        if(clicked===all||items.every(item=>item.checked))items.forEach(item=>item.checked=false);
        all.checked=!items.some(item=>item.checked);
      }
      inputs.forEach(input=>input.onchange=()=>sync(input));
      sync();
    }
    $('admin-fields').append(group);
  }
  function edit(row={}){open(Object.keys(row).length?'编辑'+(section==='profile'?'个人资料':section==='report-types'?'举报类型':listTitles[section]||'记录'):createNames[section]||'新增记录',section==='grants'?'确认授权':'保存修改');pending={id:id(row),action:'save',section};
    if(section==='grants')context('按编号授予权限','填写普通管理员编号与权限编号。可以在管理员列表和权限类型中查看对应编号。');
    editFields[section].forEach(k=>{
      if(k==='ReportTypeStatus'||k==='TargetType')reportChoices(k,row);
      else field(k,row[k]);
    });
  }
  function confirmAction(row,action){
    if(section==='report-types'&&action==='enable'){
      open('启用举报类型','确认启用');
      pending={id:id(row),action,section};
      context(row.ReportTypeName,'启用后可接收此类型的新举报。');
      return;
    }
    const disabling=action==='status'&&row.AccountStatus==='active';const title=action==='status'?(disabling?'禁用管理员':'启用管理员'):section==='report-types'?'禁用举报类型':section==='grants'?'撤销管理员权限':'删除记录';
    open(title,'确认'+title,action==='delete'||disabling);pending={id:id(row),action,section,PermissionID:String(row.PermissionID||''),status:disabling?'banned':'active'};
    context(row.Name||row.CategoryName||row.ReportTypeName||row.PermissionName||'编号 '+id(row),action==='status'?(disabling?'禁用后，该普通管理员将无法继续使用管理中心。':'启用后，该普通管理员可以使用已分配的权限登录管理中心。'):section==='report-types'?'禁用后不再接受此类型的新举报，已有举报记录会保留。':section==='grants'?'撤销后，该管理员将失去此项管理权限。':'删除后无法在本页面恢复。请确认所选记录，存在关联记录时可能无法删除。',action==='delete'||disabling);
  }
  function reviewTitle(row){
    const title=section==='profiles'?'用户资料审核':section==='videos'?'视频审核':reportSubjects[section]+'举报';
    return title+' #'+id(row);
  }
  function review(row){
    const audit=['profiles','videos'].includes(section);
    open(reviewTitle(row),'提交'+(audit?'审核':'处理')+'结果');
    pending={id:id(row),section};
    $('admin-fields').append(node('h3',audit?'申请详情':'举报详情','review-heading'));
    details(row,true);
    $('admin-fields').append(node('h3',audit?'审核决定':'处理决定','review-heading'));
    const remove=section==='report-users'?[3,'禁用用户']:section==='report-videos'?[2,'下架视频']:[1,'删除内容'];
    field('result','',audit?[['','请选择审核结果'],[1,'通过申请'],[2,'退回申请']]:[['','请选择处理结果'],[0,'保留内容或账号'],remove]);field('reason','');
  }
  function navigate(next, pendingOnly=false,uid=''){if($('admin-save').disabled)return;$('admin-dialog').close();section=next;page=1;$('admin-search').reset();if(pendingOnly)$('admin-state').dataset.section='';history.pushState({},'','/admin/'+next+(uid?'?uid='+encodeURIComponent(uid):pendingOnly?'?state=0':''));load();}
  function buildNav(){
    const nav=$('admin-nav');nav.replaceChildren();const caption=node('div','管理工作台','admin-nav-caption');caption.prepend(icon('系统管理'));nav.append(caption);const menus=node('div',null,'admin-nav-scroll');nav.append(menus);let groupName='',container=menus;
    for(const s of sections){if(s[3]&&!account.permissions.includes(s[0]))continue;
      if(s[2]&&s[2]!==groupName){groupName=s[2];const group=node('details',null,'studio-nav-group'),summary=node('summary',s[2]);summary.prepend(icon(s[2]));group.append(summary);group.open=s[2]===(sections.find(item=>item[0]===section)||[])[2];menus.append(group);container=group;}
      const link=node('a',s[1]);link.href='/admin/'+s[0];link.dataset.section=s[0];link.onclick=e=>{if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;e.preventDefault();navigate(s[0]);};
      if(s[0]==='logs'){link.classList.add('admin-logs-link');link.prepend(icon('logs'));nav.append(link);}else container.append(link);
    }
  }
  $('admin-editor').onsubmit=async event=>{
    event.preventDefault();if(!pending)return;const save=$('admin-save');if(save.disabled)return;save.disabled=true;const original=save.textContent;save.textContent='正在提交…';$('admin-cancel').disabled=$('admin-close').disabled=true;
    try{
      const {section:target,...payload}=pending;
      const form=new FormData(event.currentTarget);
      const data={...payload,...Object.fromEntries(form)};
      if(target==='report-types'&&payload.action==='save'){
        const ids=form.getAll('TargetType');
        data.TargetType=(ids.includes('-1')?reportTargets.map((_,i)=>i):ids).join(',');
      }
      if(target==='phone'&&data.newPhone!==data.confirmation)throw Error('两次输入的手机号不一致');
      if(target==='grants'&&data.UID)data.id=data.UID;
      await api(target,data);
      $('admin-dialog').close();
      if(target==='phone'){
        $('admin-fields').replaceChildren();
        try { sessionStorage.setItem('admin-phone-changed','1'); } catch {}
        location.replace('/?admin-login=1');
        return;
      }
      if(target==='profile'){account.Name=data.Name;$('admin-name').textContent=data.Name;$('admin-avatar').textContent=data.Name.slice(0,1);}
      await load();notice('操作成功，记录已更新','success');
    }
    catch(e){$('admin-editor-error').textContent=e.message;}finally{save.disabled=false;save.textContent=original;$('admin-cancel').disabled=$('admin-close').disabled=false;}
  };
  $('admin-dialog').addEventListener('cancel',event=>{if($('admin-save').disabled)event.preventDefault();});
  $('admin-dialog').addEventListener('close',()=>{
    if(pending?.section==='phone'&&!$('admin-dialog').open){
      $('admin-fields').replaceChildren();
      pending=null;
    }
    $('admin-fields').querySelectorAll('video').forEach(video=>{video.pause();video.removeAttribute('src');video.load();});
  });
  $('admin-close').onclick=$('admin-cancel').onclick=()=>$('admin-dialog').close();$('admin-create').onclick=()=>edit();
  $('admin-search').onsubmit=e=>{e.preventDefault();page=1;load();};$('admin-reset').onclick=()=>{$('admin-search').reset();page=1;load();};
  $('admin-prev').onclick=()=>{if(!loading&&page>1){page--;load();}};$('admin-next').onclick=()=>{if(!loading&&page*20<total){page++;load();}};
  $('admin-logout').onclick=async()=>{const b=$('admin-logout');b.disabled=true;try{await api('logout',{});location.replace('/');}catch(e){notice(e.message);b.disabled=false;}};
  window.onpopstate=()=>{$('admin-dialog').close();section=location.pathname.split('/')[2]||'statistics';page=1;$('admin-search').reset();$('admin-state').dataset.section='';load();};
  api('me').then(a=>{account=a;$('admin-name').textContent=a.Name;$('admin-avatar').textContent=a.Name.slice(0,1);$('admin-role').textContent=Number(a.IsSuperAdmin)===1?'超级管理员':'普通管理员';if(a.roles?.length)$('admin-role').textContent=a.roles.map(r=>r.RoleName).join(' / ');$('admin-role').title=$('admin-role').textContent;$('admin-logout').hidden=false;buildNav();load();}).catch(e=>{notice(e.message);$('admin-content').replaceChildren(empty('暂时无法加载管理中心',e.message));});
})();
