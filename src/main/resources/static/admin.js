(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const sections = [
    ['profile','个人资料','个人中心'],
    ['statistics','统计大屏','统计'],
    ['users','用户查询','用户管理','用户查询&资料审核'],['profiles','用户资料审核','用户管理','用户查询&资料审核'],['report-users','举报用户处理','用户管理','举报用户处理'],
    ['categories','视频分区','视频管理','视频分区'],['video-list','入站必刷管理','视频管理','入站必刷管理'],['videos','视频审核','视频管理','视频查询&审核'],['report-videos','举报视频处理','视频管理','举报视频处理'],
    ['report-danmaku','举报弹幕管理','互动管理','举报弹幕管理'],['report-comments','举报评论管理','互动管理','举报评论管理'],['report-replies','举报回复管理','互动管理','举报回复管理'],
    ['roles','\u89d2\u8272\u7ba1\u7406','\u7cfb\u7edf\u7ba1\u7406','roles'],['grants','\u7528\u6237\u6388\u6743','\u7cfb\u7edf\u7ba1\u7406','grants'],['report-types','\u4e3e\u62a5\u7c7b\u578b','\u7cfb\u7edf\u7ba1\u7406','report-types'],['logs','\u64cd\u4f5c\u65e5\u5fd7',null]
  ];
  const labels = {UID:'管理员编号',Name:'管理员名称',IsSuperAdmin:'身份',AccountStatus:'账号状态',RegistrationTime:'创建时间',LastLoginTime:'最后登录',Phone:'手机号',PermissionID:'权限编号',PermissionName:'权限名称',PermissionType:'所属模块',PermissionDescription:'权限说明',GrantUID:'授权人',GrantTime:'授权时间',UID:'用户编号',Name:'昵称',AccountStatus:'账号状态',LevelName:'等级',RegistrationTime:'注册时间',AuditID:'审核编号',AuditStatus:'审核状态',AuditReason:'审核意见',AuditTime:'审核时间',UserProfileAuditID:'申请编号',HeadUrl:'头像',Signature:'简介',SubmitTime:'提交时间',VideoTitle:'视频标题',VideoID:'视频编号',VideoDescription:'视频简介',CoverUrl:'封面',VideoContent:'视频内容',CategoryID:'分区编号',CategoryName:'分区名称',CategoryDescription:'分区描述',ReportID:'举报编号',ReportTypeID:'类型编号',TargetID:'目标编号',TargetType:'适用对象',TargetContent:'被举报内容',ReporterName:'举报人',ReportTypeName:'举报类型',ReportTypeDescription:'类型说明',ReportTypeStatus:'类型状态',DetailedDescription:'举报说明',Status:'处理状态',ReportTime:'举报时间',HandleResult:'处理结果',HandleReason:'处理意见',HandleTime:'处理时间',CreationTime:'创建时间',UsageCount:'使用次数',OperationLogID:'日志编号',OperationType:'原始操作类型',OperationResult:'操作结果',OperationDescription:'原始操作说明',OperationTime:'操作时间'};
  Object.assign(labels,{UrgencyLevel:'\u7d27\u6025\u7a0b\u5ea6',IsAdmin:'管理身份',OperationIntroduction:'操作描述',OperatorName:'\u64cd\u4f5c\u4eba',OperatorUID:'\u64cd\u4f5c\u4eba UID'});
  Object.assign(labels,{ReportCount:'举报次数',PendingCount:'待处理',TypeCounts:'举报类型统计'});
  const columns={logs:['OperationTime','OperatorName','OperationIntroduction','OperationResult'],users:['UID','Name','Phone','AccountStatus','LevelName'],profiles:['Name','Signature','AuditTime','SubmitTime','AuditStatus'],'video-list':['VideoTitle','UploaderName','CategoryTitle','UploadTime','VideoStatus','RemovalReason'],videos:['VideoTitle','UploaderName','AuditTime','SubmitTime','AuditStatus'],categories:['CategoryID','CategoryName','CategoryDescription','VideoCount'], 'report-types':['ReportTypeName','TargetType','ReportTypeStatus','UsageCount','CreationTime']};
  const editFields={profile:['Name'],categories:['CategoryName','CategoryDescription'],'report-types':['ReportTypeName','ReportTypeDescription','TargetType','ReportTypeStatus']};
  Object.assign(labels,{ReviewerName:'负责人',ReviewerUID:'负责人 UID',HandlerName:'负责人',HandlerUID:'负责人 UID'});
  for(const name of ['profiles','videos'])columns[name].splice(2,0,'ReviewerName');
  const responsibleToMe=row=>String(row.ReviewerUID||row.HandlerUID||'')===String(account.UID);
  Object.assign(labels,{PendingAuditID:'申请编号',VideoDuration:'视频时长（秒）',CompilationID:'所属合集',CategoryTitle:'所属分区',CompilationTitle:'所属合集',Statement:'创作声明',PendingTags:'申请标签',GrantedCount:'已授权管理员数',VideoStatus:'视频状态',VisibleStatus:'可见范围'});
  const listTitles = {roles:'\u89d2\u8272\u4e0e\u6743\u9650',profile:'账号信息',admins:'管理员列表',permissions:'权限类型',grants:'授权明细',users:'用户列表',profiles:'资料审核列表','video-list':'入站必刷管理',videos:'视频审核列表',categories:'分区列表','report-types':'举报类型列表',logs:'操作记录'};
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
  let mustWatchData;
  const canManageMustWatch=()=>section==='video-list'&&Number(account.IsSuperAdmin)===1&&(account.permissionIds||[]).map(Number).includes(241);
  Object.assign(labels,{MustWatch:'入站必刷',MustWatchReason:'推荐标签'});
  let personnelRequest;
  function personnelOptions(){
    return personnelRequest ||= api('personnel').then(options=>{
      const currentUid=String(account.UID);
      const collator=new Intl.Collator('zh-CN-u-co-pinyin',{numeric:true,sensitivity:'base'});
      return options.slice().sort((a,b)=>
        Number(String(b.value)===currentUid)-Number(String(a.value)===currentUid)
        ||collator.compare(a.label,b.label)||collator.compare(String(a.value),String(b.value)));
    }).catch(error=>{personnelRequest=null;throw error;});
  }
  function personnelEnabled(){
    return Number(account.IsSuperAdmin)===1 && (['profiles','videos','logs'].includes(section)||Boolean(reportSubjects[section]));
  }
  function selectedPersonnel(){
    if(Number(account.IsSuperAdmin)!==1)return '';
    return section==='statistics'?(workspace.get(section)?.personnel||''):($('admin-personnel')?.value||'');
  }
  function savePersonnel(operator){
    const view=workspace.get(section);if(view)view.personnel=operator;
    const url=new URL(location.href);
    if(operator)url.searchParams.set('operator',operator);else url.searchParams.delete('operator');
    history.replaceState(history.state,'',url.pathname+url.search);
  }
  async function setupPersonnelFilter(view,ticket){
    let control=$('admin-personnel');
    if(!control){
      control=node('select');control.id='admin-personnel';control.name='personnel';
      control.setAttribute('aria-label','按管理员筛选');
      control.append(new Option('全部管理员',''));
      control.onchange=()=>{page=1;savePersonnel(control.value);load();};
      $('admin-search').insertBefore(control,$('admin-state'));
    }
    control.hidden=control.disabled=!personnelEnabled();
    control.dataset.currentUid=String(account.UID);
    const picker=window.AdminPersonnelPicker?.(control);
    picker?.setVisible(!control.hidden);
    if(control.hidden){control.value='';return;}
    const selected=view.personnel??(control.dataset.section===section?control.value:'');
    const options=await personnelOptions();
    if(ticket!==sequence)return;
    control.replaceChildren(new Option('全部管理员',''),...options.map(item=>new Option(item.label+'（UID '+item.value+'）',item.value)));
    if(selected&&!options.some(item=>String(item.value)===selected))control.append(new Option('UID '+selected,selected));
    control.value=selected;control.dataset.section=section;
    picker?.sync();
  }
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
  const pageIds={users:110,profiles:120,'report-users':130,'video-list':240,videos:210,'report-videos':220,categories:230,'report-danmaku':310,'report-comments':320,'report-replies':330,roles:410,grants:420,'report-types':430};
  function can(action){if(section==='profile')return true;const offsets={create:1,edit:2,delete:3,approve:1,reject:2,keep:1,remove:2,enable:3,disable:4};return (account.permissionIds||[]).map(Number).includes(pageIds[section]+(offsets[action]||0));}
  function canEnableUser(){return section==='users'&&(account.permissionIds||[]).map(Number).includes(pageIds['report-users']+2);}
  const reportTargets=['视频','弹幕','评论','回复','私信','用户'];
  function format(k,v){
    if(k==='MustWatch')return v?'已入选':'未入选';
    if(k==='ReportCount')return v+' 次';
    if(k==='TypeCounts')return reportTypes(v).map(t=>t.name+' '+t.count+' 次').join('、');
    if(k==='IsAdmin')return Number(v)?'已分配管理角色':'普通用户';
    if(v==null||v==='')return '—';
    if(k==='DetailedDescription')return String(v).replace(/^演示样本[ \t]*(?:［[0-9]{8}-[0-9]{6}］|\[[0-9]{8}-[0-9]{6}\])[ \t]*/, '演示样本 ');
    if(k==='IsSuperAdmin')return Number(v)===1?'超级管理员':'普通管理员';
    if(['AccountStatus','AccountStatus'].includes(k))return v==='active'?'启用':'禁用';
    if(k==='VideoStatus')return ({draft:'草稿',published:'已发布',removed:'已下架'})[v]||v;
    if(k==='VisibleStatus')return v==='public'?'公开':'仅自己可见';
    if(k==='AuditStatus')return ['待审核','已通过','已退回'][v]??v;
    if(k==='Status')return Number(v)?'已处理':'待处理';
    if(k==='ReportTypeStatus')return Number(v)?'启用':'禁用';
    if(k==='HandleResult')return ['保留','删除','下架','禁用'][v]??v;
    if(k==='OperationTime'||k==='AuditTime')return String(v).replace('T',' ').slice(0,19);
    if(k==='OperationResult')return Number(v)?'成功':'失败';
    if(k==='TargetType'&&section!=='logs'){
      const ids=String(v).split(',');
      return ids.length===reportTargets.length?'全部':ids.map(id=>reportTargets[id]??id).join('、');
    }
    return String(v).replace(/T(?=\d\d:)/,' ');
  }
  function statusClass(k,v){
    if(v==null)return '';
    if(k==='VideoStatus')return ({draft:'is-pending',published:'is-positive',removed:'is-negative'})[v]||'';
    if(k==='AuditStatus')return ['is-pending','is-positive','is-negative'][Number(v)]||'';

    if(k==='Status')return Number(v)?'is-positive':'is-pending';
    if(['AccountStatus','AccountStatus'].includes(k))return v==='active'?'is-positive':'is-negative';
    if(k==='ReportTypeStatus'||k==='OperationResult')return Number(v)?'is-positive':'is-negative';
    if(k==='HandleResult')return Number(v)===0?'is-positive':'is-negative';
    if(k==='IsSuperAdmin')return 'is-info';return '';
  }
  function badge(k,v){return node('span',format(k,v),'admin-status '+statusClass(k,v));}
  function empty(title,detail,action){const box=node('div',null,'admin-empty');box.append(icon('empty'),node('strong',title),node('p',detail));if(action)box.append(button('重新加载',action));return box;}
  function variants(){
    if(section==='video-list')return [['','全部视频'],['published','已发布'],['removed','已下架']];
    if(['profiles','videos'].includes(section))return [['','全部申请'],['0','待审核'],['overdue','超时待处理'],['1','已通过'],['2','已退回']];
    if(section.startsWith('report-')&&section!=='report-types')return [['','全部举报'],['0','待处理'],['overdue','超时待处理'],['1','已处理']];
    if(['admins','users'].includes(section))return [['','全部账号'],['active','已启用'],['banned','已禁用']];
    if(section==='report-types')return [['','全部类型'],['1','已启用'],['0','已禁用']];return [];
  }
  const reportQueues = new Map([[0,'report-videos'],[1,'report-danmaku'],[2,'report-comments'],[3,'report-replies'],[5,'report-users']]);
  function pendingReportQueues(){
    return [...reportQueues.values()].filter(key=>account.permissions.includes(key));
  }
  let urgencyFilter='';
  function setupUrgency(){
    const group=$('report-urgency');
    for(const [key,label,hint] of [['','全部','全部紧急程度'],['normal','普通','1–50 次'],['medium','优先','51–100 次'],['high','紧急','超过 100 次']]){
      const choice=button(label,()=>{
        if(urgencyFilter===key)return;
        urgencyFilter=key;page=1;load();
      });
      choice.dataset.level=key;
      choice.title=hint;
      group.append(choice);
    }
    $('report-alert-action').onclick=()=>{
      $('admin-search').elements.q.value='';
      $('admin-state').value='0';
      urgencyFilter='high';page=1;load();
    };
  }
  function reportUnit(){
    if(!reportSubjects[section])return '';
    if(section==='report-users')return '个账号';
    return (section==='report-videos'?'个':'条')+reportSubjects[section];
  }
  function updateReportAlert(summary){
    const count=Number(summary?.pendingReports)||0;
    $('report-alert').hidden=!count;
    if(!count)return;
    $('report-alert-links').hidden=true;
    $('report-alert-count').textContent=count.toLocaleString('zh-CN');
    $('report-alert-scope').textContent='涉及 '+summary.objects+' '+reportUnit();
    $('report-alert-action').hidden=$('admin-state').value==='0'&&urgencyFilter==='high'&&!$('admin-search').elements.q.value.trim();
  }
  function updateDashboardAlert(reports){
    if(section!=='statistics')return;
    const links=$('report-alert-links');
    const allowed=pendingReportQueues();
    let pending=0,objects=0;
    const entries=[];
    for(const item of reports){
      const key=reportQueues.get(item.type);
      if(!allowed.includes(key)||!(item.urgentReports>0))continue;
      pending+=item.urgentReports;
      objects+=item.urgentObjects;
      const link=node('a',reportSubjects[key]+' '+item.urgentReports.toLocaleString('zh-CN')+' 条');
      link.href='/admin/'+key+'?state=0&urgency=high';
      if(selectedPersonnel())link.href+='&operator='+encodeURIComponent(selectedPersonnel());
      link.setAttribute('aria-label','查看'+item.urgentReports+'条紧急'+reportSubjects[key]+'举报');
      link.append(node('span','›'));
      entries.push(link);
    }
    $('report-alert').hidden=!pending;
    if(!pending)return;
    $('report-alert-count').textContent=pending.toLocaleString('zh-CN');
    $('report-alert-scope').textContent='涉及 '+objects.toLocaleString('zh-CN')+' 个对象';
    $('report-alert-action').hidden=true;
    links.replaceChildren(...entries);
    links.hidden=false;
  }
  function syncTabs(){
    for(const tab of $('admin-tabs').children)tab.setAttribute('aria-pressed',String(tab.dataset.value===$('admin-state').value));
  }
  function setupFilters(){
    const select=$('admin-state'),tabs=$('admin-tabs'),options=variants();select.hidden=true;tabs.hidden=!options.length;
    if(select.dataset.section!==section){select.dataset.section=section;select.replaceChildren();tabs.replaceChildren();
      for(const [v,t] of options.length?options:[['','全部']]){const o=node('option',t);o.value=v;select.append(o);if(options.length){const b=button(t,()=>{if(loading&&!reportSubjects[section])return;select.value=v;page=1;load();});b.dataset.value=v;tabs.append(b);}}
      const initial = new URLSearchParams(location.search).get('state');
      select.value = options.some(([value]) => value === initial) ? initial : '';
    }syncTabs();
    setupLogFilters();
  }
  let logOperators=[];
  Object.assign(labels,{VideoCount:'视频数量',UploaderName:'投稿人',UploadTime:'发布时间',RemovalReason:'下架原因'});
  function renderLogOperators(){
    const input=$('admin-log-operator'),list=$('admin-log-operators');
    const query=input.value.trim().toLowerCase();
    list.replaceChildren();
    const items=[{label:'全部操作人',value:''},...logOperators.filter(item=>
      (item.label+' (UID '+item.value+')').toLowerCase().includes(query))];
    for(const item of items){
      const self=item.value!==''&&String(item.value)===String(account?.UID);
      const label=(item.value?item.label+' (UID '+item.value+')':item.label)+(self?'（我）':'');
      const option=button(label,()=>{
        input.value=item.value?item.label+' (UID '+item.value+')':'';
        input.focus();
        list.hidden=true;
        input.setAttribute('aria-expanded','false');
        page=1;load();
      });
      option.setAttribute('role','option');
      option.setAttribute('aria-selected',String(input.value===(item.value?item.label+' (UID '+item.value+')':'')));
      option.tabIndex=-1;
      list.append(option);
    }
  }
  function setupLogFilters(){
    const form=$('admin-search');
    form.elements.q.parentElement.hidden=section==='logs';
    for(const [key,title] of [['operator','操作人'],['type','操作类型']]){
      let select=$('admin-log-'+key);
      if(!select){
        select=node(key==='operator'?'input':'select');
        select.id='admin-log-'+key;
        select.name=key;
        select.setAttribute('aria-label','筛选'+title);
        if(key==='operator'){
          select.type='search';
          select.placeholder='选择操作人或输入姓名';
          select.autocomplete='off';
          const wrapper=node('div',null,'log-operator');
          const options=node('div',null,'log-operator-options');
          options.id='admin-log-operators';
          options.hidden=true;
          options.setAttribute('role','listbox');
          options.setAttribute('aria-label','操作人');
          select.setAttribute('role','combobox');
          select.setAttribute('aria-autocomplete','list');
          select.setAttribute('aria-controls',options.id);
          select.setAttribute('aria-expanded','false');
          const show=()=>{renderLogOperators();options.hidden=false;select.setAttribute('aria-expanded','true');};
          const close=()=>{options.hidden=true;select.setAttribute('aria-expanded','false');};
          const toggle=button('▾',()=>{if(options.hidden){select.focus();show();}else close();},'log-operator-toggle');
          toggle.setAttribute('aria-label','展开操作人列表');
          select.onfocus=show;
          select.oninput=show;
          select.onsearch=()=>{if(!select.value){close();page=1;load();}};
          wrapper.onfocusout=event=>{if(!wrapper.contains(event.relatedTarget))close();};
          wrapper.onkeydown=event=>{
            if(event.key==='Escape'){close();select.focus();close();event.preventDefault();}
            if(event.key==='Enter'&&event.target===select)close();
            if(event.key==='ArrowDown'||event.key==='ArrowUp'){
              event.preventDefault();
              if(options.hidden)show();
              const buttons=Array.from(options.children);
              const index=buttons.indexOf(document.activeElement);
              const next=event.key==='ArrowDown'?index+1:index<0?buttons.length-1:index-1;
              buttons[(next+buttons.length)%buttons.length]?.focus();
            }
          };
          wrapper.append(select,toggle,options);
          form.insertBefore(wrapper,$('admin-state'));
        }else select.append(new Option('全部'+title,''));
        if(key!=='operator'){
          select.onchange=()=>{page=1;load();};
          form.insertBefore(select,$('admin-state'));
        }
      }
      select.hidden=section!=='logs';
      if(key==='operator')select.parentElement.hidden=section!=='logs'||Number(account.IsSuperAdmin)===1;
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
      if(key==='operator'){
        logOperators=filters.operator||[];
        renderLogOperators();
        continue;
      }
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
    videos:'审核视频','video-list':'管理入站必刷',categories:'管理视频分区','report-types':'管理举报类型',access:'管理角色与授权'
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
  function renderPagination(nav, current, total, size, go, unit) {
    nav.replaceChildren();
    nav.hidden = !total;
    if (!total) return;
    const pages = Math.ceil(total / size);
    if (unit && pages===1) {
      nav.append(node('span','共 '+total+' '+unit,'report-total'));
      return;
    }
    const numbers = node('div', null, 'admin-page-numbers');
    const step = (label, target) => button(label, () => go(target), 'admin-page-step');
    if (current > 1) numbers.append(step('上一页', current - 1));
    const first = Math.max(1, Math.min(current - 2, pages - 4));
    for (let i = first; i <= Math.min(first + 4, pages); i++) {
      const item = i === current ? node('span', i) : button(i, () => go(i));
      if (i === current) item.setAttribute('aria-current', 'page');
      else item.setAttribute('aria-label', '第 ' + i + ' 页');
      numbers.append(item);
    }
    if (current < pages) numbers.append(step('下一页', current + 1));

    const withinForm = Boolean(nav.closest('form'));
    const jump = node(withinForm?'div':'form', null, 'admin-page-jump');
    const field = node('input');
    Object.assign(field, { type: 'number', min: '1', max: String(pages), required: true });
    field.setAttribute('aria-label', '跳至页码');
    jump.append('共 ' + pages + ' 页 / ' + total + ' '+(unit||'个')+'，跳至', field, '页');
    jump.onsubmit = event => {
      event.preventDefault();
      if (field.checkValidity() && field.valueAsNumber !== current) go(field.valueAsNumber);
    };
    if(withinForm){
      field.onkeydown=event=>{
        if(event.key==='Enter'){event.stopPropagation();jump.onsubmit(event);}
      };
      jump.append(button('跳转',()=>jump.onsubmit({preventDefault(){}})));
    }
    nav.append(numbers, jump);
  }
  window.AdminPagination = renderPagination;

  function busy(value){
    loading=value;
    $('admin-content').setAttribute('aria-busy',String(value));
    $('admin-content').inert=value&&Boolean(reportSubjects[section]);
    $('admin-pagination').inert=value;
    for(const tab of $('admin-tabs').children)tab.disabled=value&&!reportSubjects[section];
  }
  async function load(view={}){
    $('admin-personnel')?.personnelPicker?.close();
    const ticket=++sequence;notice('');const config=sections.find(s=>s[0]===section);
    if(!config){$('admin-content').replaceChildren(empty('管理模块不存在','请从左侧菜单选择管理模块。'));return;}
    $('admin-title').textContent=config[1];
    $('admin-group').textContent=section==='logs'
      ? (Number(account.IsSuperAdmin)===1?'全部管理员':'仅本人')
      : config[2];
    document.querySelectorAll('#admin-nav a').forEach(a=>{if(a.dataset.section===section){a.setAttribute('aria-current','page');const group=a.closest('details');if(group)group.open=true;}else a.removeAttribute('aria-current');});
    document.title=config[1]+' · 管理中心';
    const content=$('admin-content');
    const refresh=reportSubjects[section] && content.dataset.reportSection===section;
    if(!refresh){
      delete content.dataset.reportSection;
      $('report-alert').hidden=true;
    }
    const statistics = section === 'statistics';
    const dashboard = $('admin-statistics');
    const reportAlert = $('report-alert');
    $('admin-records').hidden = statistics;
    dashboard.hidden = !statistics;
    if (statistics) {
      window.AdminStatistics(dashboard, api, (key, type) => {
        const section = key === 'reportType' ? reportQueues.get(type) : key;
        return account.permissions.includes(section) ? section : null;
      }, updateDashboardAlert, {
        enabled:Number(account.IsSuperAdmin)===1,load:personnelOptions,operator:view.personnel||'',currentUid:String(account.UID),
        onchange:savePersonnel
      });
      // Fullscreen only includes descendants of the dashboard.
      dashboard.prepend(reportAlert);
      return;
    }
    if(document.fullscreenElement===dashboard)document.exitFullscreen().catch(()=>{});
    if(dashboard.contains(reportAlert))dashboard.before(reportAlert);
    dashboard.replaceChildren();
    $('admin-create').hidden=!createNames[section]||!can('create');$('admin-create').textContent='+ '+(createNames[section]||'新增');$('admin-search').hidden=section==='profile';$('admin-pagination').hidden=section==='profile';
    $('admin-search').elements.q.placeholder=section==='video-list'?'搜索视频编号、标题、投稿人或分区':section==='videos'?'搜索审核编号、视频标题或投稿人编号':section==='profiles'?'搜索审核编号、用户编号或昵称':'搜索编号、名称或内容';
    const reports=Boolean(reportSubjects[section]);
    $('admin-records').classList.toggle('report-workspace',reports);
    $('report-urgency').hidden=!reports;
    for(const item of $('report-urgency').children)item.setAttribute('aria-pressed',String(item.dataset.level===urgencyFilter));
    if(reports)$('admin-search').elements.q.placeholder='搜索编号、内容或举报类型';
    setupFilters();
    const category=$('video-category');
    category.hidden=section!=='video-list';
    if(view.query!==undefined)$('admin-search').elements.q.value=view.query;
    if(view.state!==undefined){$('admin-state').value=view.state;syncTabs();}
    if(view.logs){
      for(const [key,value] of Object.entries(view.logs))$('admin-search').elements[key].value=value;
    }
    if(['roles','grants'].includes(section)){
      $('admin-create').hidden=true;$('admin-search').hidden=true;$('admin-pagination').hidden=true;
      busy(true);try{await window.AdminRoles($('admin-content'),section,api,notice,()=>ticket===sequence);}catch(e){notice(e.message);}finally{if(ticket===sequence)busy(false);}return;
    }
    busy(true);
    if(!refresh){
      if(reports)$('admin-pagination').hidden=true;
      content.replaceChildren(empty('正在加载','请稍候，正在读取管理记录…'));
    }
    try{
      await setupPersonnelFilter(view,ticket);
      if(ticket!==sequence)return;
      const fields=$('admin-search').elements;
      const params=new URLSearchParams({page,state:$('admin-state').value});
      if(section==='video-list'){
        const categoryId=view.categoryId??category.value;
        if(categoryId)params.set('categoryId',categoryId);
      }
      if(view.record)params.set('record',view.record);
      if(reports&&urgencyFilter)params.set('urgency',urgencyFilter);
      if(section==='logs'){
        for(const name of ['operator','type','startDate','endDate'])params.set(name,fields[name].value);
        const operator=fields.operator.value.trim();
        const selected=logOperators.find(item=>item.label+' (UID '+item.value+')'===operator);
        params.set('operator',selected?selected.value:'');
        if(!selected)params.set('operatorName',operator);
        if(fields.startDate.value && fields.endDate.value && fields.startDate.value>fields.endDate.value)
          throw new Error('开始日期不能晚于结束日期');
      }else params.set('q',fields.q.value);
      if(personnelEnabled()){
        params.set('operator',$('admin-personnel').value);
        params.delete('operatorName');
      }
      const result=await api(section+'?'+params);
      if(ticket!==sequence)return;
      if(canManageMustWatch()){
        const config=await api('video-list/must-watch');
        if(ticket!==sequence)return;
        mustWatchData=config;
        for(const row of result.rows){
          row.MustWatch=Object.hasOwn(config.entries,String(row.VideoID));
          row.MustWatchReason=config.entries[String(row.VideoID)]||'';
        }
      }
      if(section==='video-list'){
        const options=result.filters.categories.map(c=>new Option(c.CategoryName,c.CategoryID));
        category.replaceChildren(new Option('全部分区',''),...options);
        const selected=params.get('categoryId');
        if(selected&&!options.some(option=>option.value===selected)){
          page=1;
          return load();
        }
        category.value=selected||'';
      }
      if(reports)updateReportAlert(result.urgent);
      rows=result.rows;
      total=result.total;
      const lastPage = Math.max(1, Math.ceil(total / 20));
      if (page > lastPage) {
        page = lastPage;
        return load();
      }
      if(section==='logs'){
        updateLogFilters(result.filters||{});
        rows=rows.map(row=>({...row,OperationIntroduction:logIntroduction(row)}));
      }
      render();
      if(view.record){
        delete view.record;
        history.replaceState(history.state,'',location.pathname);
        if(rows.length===1)detail(rows[0]);
      }
      if(reports){
        content.dataset.reportSection=section;
        // Keep the current filter on reload without copying the search term to the URL.
        const reportView={section,adminId:account.UID,state:params.get('state'),urgency:urgencyFilter,page,query:params.get('q'),personnel:params.get('operator')||''};
        history.replaceState({...history.state,reportView},'');
      }
    }
    catch(e){if(ticket===sequence){$('report-alert').hidden=true;total=0;$('admin-pagination').hidden=true;$('admin-content').replaceChildren(empty('暂时无法加载',e.message,load));}}
    finally{if(ticket===sequence)busy(false);}
  }
  function render(){
    const root=$('admin-content');root.replaceChildren();
    if (section !== 'profile') {
      renderPagination($('admin-pagination'), page, total, 20, target => {
        if (loading) return;
        page = target;
        load();
      },reportUnit());
    }
    if(!rows.length){root.append(empty('暂无相关记录','可以调整搜索条件，或稍后再来查看。'));return;}
    if(section==='profile'){
      const row=rows[0],hero=node('div',null,'admin-profile-hero'),text=node('div'),meta=node('p');
      text.append(node('h3',row.Name));meta.append(badge('IsSuperAdmin',row.IsSuperAdmin),node('span','管理员编号 '+row.UID));text.append(meta);
      const actions=node('div',null,'admin-profile-actions');
      actions.append(button('修改手机号',changePhone),button('修改密码',changePassword),button('编辑个人资料',()=>edit(row),'primary'));
      hero.append(node('span',String(row.Name).slice(0,1),'admin-profile-avatar'),text,actions);
      const dl=node('dl',null,'admin-profile');for(const k of ['UID','Name','Phone','IsSuperAdmin','AccountStatus','RegistrationTime','LastLoginTime']){const item=node('div',null,'admin-profile-item'),dd=node('dd');dd.append(/Status|Type/.test(k)?badge(k,row[k]):node('span',format(k,row[k])));item.append(node('dt',labels[k]||k),dd);dl.append(item);}root.append(hero,dl);return;
    }
    if(reportSubjects[section])return renderReports(root);
    if(section==='users')return renderUsers(root);
    if(section==='categories')return renderCategories(root);
    const manageMustWatch=canManageMustWatch();
    const cols=manageMustWatch?columns[section].concat('MustWatch'):columns[section];
    const table=node('table'),head=node('tr'),thead=node('thead'),body=node('tbody');
    if(section==='report-types')table.className='admin-report-types';
    if(section==='logs')table.className='admin-logs-table';
    const auditSection=['profiles','videos'].includes(section);
    if(section==='video-list')table.className='admin-video-list'+(manageMustWatch?' has-must-watch-tools':'');
    const showActions=manageMustWatch||(section!=='video-list'&&(section!=='report-types'||['edit','enable','disable'].some(can)));
    const headers=showActions?cols.concat('操作'):cols;
    for(const key of headers){
      const returned=key==='AuditTime'&&auditSection&&$('admin-state').value==='2';
      const th=node('th',returned?'退回时间':key==='ReportTypeName'?'举报类型名称':labels[key]||key);
      th.scope='col';
      if(key==='ReportTypeName'||(section==='video-list'&&key==='VideoTitle')){
        th.setAttribute('aria-sort','ascending');
        th.title='按名称拼音首字母 A–Z 排序';
      }
      head.append(th);
    }
    thead.append(head);
    table.append(thead);
    rows.forEach(row=>{
      const tr=node('tr');
      for(const key of cols){
        const td=node('td'),value=format(key,row[key]);
        let text;
        if(key==='Name'||key==='VideoTitle'){
          text=recordName(row);
        }else if(key==='UploaderName'){
          text=identity(value,'UID '+row.UID,'/space/'+row.UID);
        }else if(key==='ReportTypeName'){
          text=node('a',value,'cell admin-content-link');
          text.href='#admin-dialog';
          text.setAttribute('aria-haspopup','dialog');
          text.onclick=event=>{
            event.preventDefault();
            detail(row);
          };
        }else if(key==='MustWatch'){
          text=node('span',row.MustWatch?row.MustWatchReason:'未入选',row.MustWatch?'admin-must-watch-tag':'cell');
        }else if(/Status|Result/.test(key)){
          text=badge(key,row[key]);
        }else{
          text=node('span',value,'cell'+(/ID$|Time$/.test(key)?' cell-number':''));
        }
        if(key==='VideoStatus'&&row.VideoStatus==='published'&&row.VisibleStatus==='private')text.textContent='仅自己可见';
        text.title=text.textContent||value;
        td.append(text);
        if(key==='ReportTypeName')td.append(node('small','编号 '+row.ReportTypeID,'cell-number'));
        tr.append(td);
      }
      body.append(tr);
      if(!showActions)return;
      const td=node('td'),actions=node('div',null,'row-actions');if(section!=='report-types'&&!auditSection&&!manageMustWatch)actions.append(button('查看详情',()=>detail(row)));
      if(manageMustWatch){
        const edit=button(row.MustWatch?'编辑推荐标签':'设为入站必刷',()=>editMustWatch(row));
        edit.disabled=row.VideoStatus!=='published'||row.VisibleStatus!=='public';
        if(edit.disabled)edit.title='仅支持已审核通过的公开视频';
        actions.append(edit);
        if(row.MustWatch)actions.append(button('移出必刷',()=>editMustWatch(row,true),'destructive'));
      }
      if(editFields[section]&&section!=='grants'&&can('edit'))actions.append(button('编辑',()=>edit(row)));
      if(section==='categories')actions.append(button('分区视频',()=>categoryVideos(row)));
      if(section==='categories'&&can('delete'))actions.append(button('删除',()=>confirmAction(row,'delete'),'destructive'));
      if(section==='report-types'){
        if(Number(row.ReportTypeStatus)===1&&can('disable'))actions.append(button('禁用',()=>confirmAction(row,'delete'),'destructive'));
        if(Number(row.ReportTypeStatus)===0&&can('enable'))actions.append(button('启用',()=>confirmAction(row,'enable')));
      }
      if(section==='admins'&&Number(row.IsSuperAdmin)===0)actions.append(button(row.AccountStatus==='active'?'禁用':'启用',()=>confirmAction(row,'status'),row.AccountStatus==='active'?'destructive':''));
      if(['profiles','videos'].includes(section)&&Number(row.AuditStatus)===0&&responsibleToMe(row)&&(can('approve')||can('reject')))actions.append(button('去审核',()=>review(row)));
      td.append(actions);tr.append(td);
    });table.append(body);root.append(table);
  }
  function id(row){return String(row[({profile:'UID',admins:'UID',permissions:'PermissionID',grants:'UID',categories:'CategoryID','report-types':'ReportTypeID',profiles:'AuditID',videos:'AuditID'}[section])||'ReportID']||'');}
  function editMustWatch(row,remove=false){
    if(!canManageMustWatch()||!mustWatchData)return;
    open(remove?'移出入站必刷':row.MustWatch?'编辑入站必刷推荐标签':'设为入站必刷',remove?'确认移出':row.MustWatch?'保存标签':'加入入站必刷',remove);
    pending={section:'must-watch',id:String(row.VideoID),selected:!remove,revision:mustWatchData.revision};
    context(row.VideoTitle,remove?'移出后，该视频将不再显示在入站必刷列表中。':'推荐标签会显示在入站必刷视频卡片下方，保存后立即更新。');
    if(!remove){
      const input=field('MustWatchReason',row.MustWatchReason||'');
      input.maxLength=50;input.placeholder='用一句话推荐这个视频（1–50 字）';
      const length=node('small','','admin-must-watch-length');
      input.oninput=()=>{length.textContent=[...input.value].length+' / 50';};input.oninput();input.after(length);input.focus();
    }
  }
  function renderCategories(root){
    const grid=node('div',null,'category-grid');
    for(const category of rows){
      const card=node('article',null,'category-card');
      const heading=node('div',null,'category-card-heading');
      const title=button(category.CategoryName,()=>categoryVideos(category),'category-card-title');
      heading.append(title,node('span','分区 #'+category.CategoryID,'category-card-id'));
      const count=node('div',null,'category-card-count');
      count.append(node('strong',Number(category.VideoCount||0).toLocaleString('zh-CN')),node('span','个公开视频'));
      const description=node('p',category.CategoryDescription||'暂无分区描述','category-card-description');
      const actions=node('div',null,'category-card-actions');
      actions.append(button('查看视频',()=>categoryVideos(category),'primary'));
      if(can('edit'))actions.append(button('编辑',()=>edit(category)));
      if(can('delete'))actions.append(button('删除',()=>confirmAction(category,'delete'),'destructive'));
      card.append(heading,description,count,actions);grid.append(card);
    }
    root.append(grid);
  }
  function confirmCategoryMove(count,target){
    return new Promise(resolve=>{
      const dialog=node('dialog',null,'category-move-confirm');
      dialog.setAttribute('aria-labelledby','category-move-confirm-title');
      dialog.setAttribute('aria-describedby','category-move-confirm-message');
      const heading=node('div',null,'admin-dialog-heading');
      const title=node('h2','确认移动视频');title.id='category-move-confirm-title';
      const close=button('×',()=>dialog.close());close.setAttribute('aria-label','关闭确认窗口');
      heading.append(title,close);
      const message=node('p','将选中的 '+count+' 个视频从当前分区移到「'+target+'」，确定继续吗？','category-move-confirm-message');
      message.id='category-move-confirm-message';
      const footer=node('div',null,'admin-dialog-footer'),actions=node('div');
      const cancel=button('取消',()=>dialog.close());cancel.autofocus=true;
      actions.append(cancel,button('确认移动',()=>dialog.close('confirmed'),'primary'));
      footer.append(actions);dialog.append(heading,message,footer);
      dialog.addEventListener('close',()=>{
        const confirmed=dialog.returnValue==='confirmed';
        dialog.remove();resolve(confirmed);
      },{once:true});
      document.body.append(dialog);dialog.showModal();
    });
  }
  async function categoryVideos(category){
    open(category.CategoryName+' · 分区视频','保存');
    pending=null;
    $('admin-save').hidden=true;
    $('admin-cancel').textContent='关闭';
    $('admin-dialog').classList.add('category-videos-dialog');
    const root=node('div',null,'category-videos-workspace');
    const toolbar=node('div',null,'category-video-toolbar');
    const query=node('input');
    query.type='search';query.placeholder='搜索视频编号、标题或投稿人编号';
    query.setAttribute('aria-label','搜索分区视频');
    const destination=node('select');
    destination.setAttribute('aria-label','目标分区');
    const status=node('p',null,'grant-hint');status.setAttribute('role','status');
    const content=node('div',null,'category-video-content'),pagination=node('nav',null,'admin-pagination category-video-pagination');
    pagination.setAttribute('aria-label','分区视频分页');
    let currentPage=1,totalRecords=0,request=0;
    const editable=can('edit');
    let selectionMode=false;
    const selectedIds=new Set(),pageChecks=new Map();
    const selectionBar=node('div',null,'category-video-selection');
    const selectAll=node('input');selectAll.type='checkbox';
    const selectAllLabel=node('label');selectAllLabel.append(selectAll,node('span','全选当前页'));
    const selectedCount=node('span',null,'category-video-selected-count');selectedCount.setAttribute('aria-live','polite');
    const syncSelection=()=>{
      selectionBar.hidden=destination.hidden=moveSelected.hidden=!selectionMode;
      modeButton.textContent=selectionMode?'取消移动':'移动视频';
      modeButton.setAttribute('aria-pressed',String(selectionMode));
      status.hidden=!selectionMode||!status.textContent;
      for(const [videoId,{checkbox,card,label,link,title}] of pageChecks){
        label.hidden=!selectionMode;
        checkbox.checked=selectedIds.has(videoId);
        card.classList.toggle('is-selected',checkbox.checked);
        if(selectionMode){
          link.removeAttribute('href');
          link.setAttribute('role','checkbox');
          link.setAttribute('aria-checked',String(checkbox.checked));
          link.setAttribute('tabindex','0');
          link.setAttribute('aria-label','选择视频：'+title);
        }else{
          link.href='/video/'+encodeURIComponent(videoId);
          link.removeAttribute('role');link.removeAttribute('aria-checked');link.removeAttribute('tabindex');
          link.setAttribute('aria-label','查看视频详情：'+title);
        }
      }
      const checked=Array.from(pageChecks.keys()).filter(videoId=>selectedIds.has(videoId)).length;
      selectAll.checked=pageChecks.size>0&&checked===pageChecks.size;
      selectAll.indeterminate=checked>0&&checked<pageChecks.size;
      selectAll.disabled=!pageChecks.size;
      selectedCount.textContent='已选 '+selectedIds.size+' 个视频';
      moveSelected.disabled=!selectedIds.size||destination.options.length<2;
      clearSelection.disabled=!selectedIds.size;
    };
    const setSelectionMode=value=>{
      pageChecks.clear();
      content.replaceChildren();
      pagination.replaceChildren();
      currentPage=1;
      selectionMode=value;
      selectedIds.clear();
      destination.value='';
      $('admin-editor-error').textContent='';
      syncSelection();
    };
    selectAll.onchange=()=>{
      for(const videoId of pageChecks.keys()){
        if(selectAll.checked)selectedIds.add(videoId);else selectedIds.delete(videoId);
      }
      syncSelection();
    };
    const clearSelection=button('清空选择',()=>{selectedIds.clear();syncSelection();});
    selectionBar.append(selectAllLabel,selectedCount,clearSelection);
    const refresh=async()=>{
      const ticket=++request;
      content.setAttribute('aria-busy','true');
      pagination.inert=true;
      selectionBar.inert=content.inert=true;
      try{
        const params=new URLSearchParams({page:currentPage,q:query.value.trim()});
        if(selectionMode)params.set('moving','true');
        const result=await api('categories/'+category.CategoryID+'/videos?'+params);
        if(ticket!==request||!root.isConnected)return;
        totalRecords=result.total;
        const pageSize=result.pageSize||15;
        const last=Math.max(1,Math.ceil(totalRecords/pageSize));
        if(currentPage>last){currentPage=last;return refresh();}
        const previous=destination.value;
        destination.replaceChildren(new Option('选择目标分区',''));
        for(const item of result.categories)destination.append(new Option(item.CategoryName,item.CategoryID));
        destination.value=previous;
        if(!destination.value)destination.value='';
        status.textContent=!result.categories.length?'请先新增其他分区，再移动此分区的视频。':'';
        status.hidden=!status.textContent;
        content.replaceChildren();
        pageChecks.clear();
        content.scrollTop=0;
        if(!result.rows.length)content.append(empty('暂无匹配的视频',query.value?'可以调整搜索条件。':selectionMode?'此分区当前没有视频。':'此分区暂无公开可播放的视频。'));
        else{
          const grid=node('div',null,'category-video-grid');
          const states={draft:'草稿',published:'已发布',removed:'已下架'};
          for(const item of result.rows){
            const card=node('article',null,'category-video-card');
            const link=node('a',null,'category-video-link');
            if(editable){
              const label=node('label',null,'category-video-check');
              const checkbox=node('input');checkbox.type='checkbox';
              checkbox.setAttribute('aria-label','选择视频：'+(item.VideoTitle||'未命名视频'));
              const videoId=String(item.VideoID);
              checkbox.onchange=()=>{
                if(checkbox.checked)selectedIds.add(videoId);else selectedIds.delete(videoId);
                syncSelection();
              };
              label.append(checkbox,node('span','选择'));card.append(label);
              label.hidden=!selectionMode;
              pageChecks.set(videoId,{checkbox,card,label,link,title:item.VideoTitle||'未命名视频'});
            }
            link.href='/video/'+encodeURIComponent(item.VideoID);
            link.setAttribute('aria-label','查看视频详情：'+(item.VideoTitle||'未命名视频'));
            link.onclick=event=>{
              if(!selectionMode)return;
              event.preventDefault();
              const {checkbox}=pageChecks.get(String(item.VideoID));
              checkbox.checked=!checkbox.checked;
              checkbox.onchange();
            };
            link.onkeydown=event=>{
              if(selectionMode&&(event.key===' '||event.key==='Enter'))link.onclick(event);
            };
            const cover=node('div',null,'category-video-cover');
            const image=node('img');image.alt=item.VideoTitle+'的封面';image.loading='lazy';
            image.src='/api/admin/categories/'+encodeURIComponent(category.CategoryID)+'/records/'+item.Source+'/'+encodeURIComponent(item.EntryID)+'/cover';
            const fallback=node('span','暂无封面','category-video-fallback');fallback.hidden=true;
            image.onerror=()=>{image.hidden=true;fallback.hidden=false;};
            const state=item.RecordStatus==='published'&&item.VisibleStatus==='private'?'仅自己可见':states[item.RecordStatus];
            cover.append(image,fallback,node('span',state||item.RecordStatus||'待提交','category-video-state'));
            const info=node('div',null,'category-video-info');
            const title=node('h3',item.VideoTitle||'未命名视频');title.title=item.VideoTitle||'';
            info.append(title,node('p',item.UploaderName||'用户 '+item.UID,'category-video-author'),node('p','视频 #'+item.VideoID,'category-video-id'));
            link.append(cover,info);card.append(link);
            grid.append(card);
          }
          content.append(grid);
        }
        syncSelection();
        renderPagination(pagination,currentPage,totalRecords,pageSize,next=>{currentPage=next;refresh();},'个视频');
      }catch(error){if(ticket===request&&root.isConnected)$('admin-editor-error').textContent=error.message;}
      finally{if(ticket===request){content.setAttribute('aria-busy','false');pagination.inert=false;selectionBar.inert=content.inert=false;}}
    };
    const move=async()=>{
      if(!selectionMode)return;
      if(!selectedIds.size){$('admin-editor-error').textContent='请先勾选需要移动的视频';return;}
      if(!destination.value){$('admin-editor-error').textContent='请先选择目标分区';destination.focus();return;}
      const target=destination.selectedOptions[0].textContent;
      const videoIds=Array.from(selectedIds),destinationId=destination.value;
      moveSelected.disabled=true;
      if(!await confirmCategoryMove(videoIds.length,target)){syncSelection();return;}
      root.inert=true;
      $('admin-save').disabled=true;
      $('admin-cancel').disabled=$('admin-close').disabled=true;
      $('admin-editor-error').textContent='';
      try{
        const result=await api('categories/'+category.CategoryID+'/move',{destination:destinationId,source:'selected',videoIds});
        setSelectionMode(false);
        await load();
        await refresh();
        notice(result.message,'success');
      }catch(error){$('admin-editor-error').textContent=error.message;await refresh();}
      finally{root.inert=false;$('admin-save').disabled=false;$('admin-cancel').disabled=$('admin-close').disabled=false;}
    };
    const search=()=>{selectedIds.clear();currentPage=1;refresh();};
    query.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();search();}};
    const moveSelected=button('移动所选视频',move,'primary');moveSelected.disabled=true;
    const modeButton=button('移动视频',()=>{setSelectionMode(!selectionMode);refresh();});
    toolbar.append(query,button('查询',search));
    if(editable)toolbar.append(modeButton,destination,moveSelected);
    root.append(toolbar);
    if(editable)root.append(selectionBar);
    root.append(status,content,pagination);$('admin-fields').append(root);
    setSelectionMode(false);
    await refresh();
  }
  function isReviewSection(){
    return ['profiles','videos'].includes(section)||(section.startsWith('report-')&&section!=='report-types');
  }
  function open(title,save='保存修改',danger=false,decision=false){
    const dialog=$('admin-dialog');
    dialog.classList.remove('report-drawer','category-videos-dialog');
    dialog.classList.toggle('review-drawer',isReviewSection()&&!decision);
    dialog.classList.toggle('decision-dialog',decision);
    $('admin-fields').replaceChildren();
    $('admin-fields').scrollTop=0;
    $('admin-editor-error').textContent='';
    $('admin-dialog-title').textContent=title;
    $('report-decide').hidden=true;
    $('report-decide').onclick=null;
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
  function urgency(total){
    return total>100 ? ['high','紧急'] : total>50 ? ['medium','优先'] : ['normal','普通'];
  }
  // Keep the working page (including open dialogs and unsaved form fields) alive.
  const returnChannel=typeof BroadcastChannel==='function'
    ?new BroadcastChannel('admin-return-'+crypto.getRandomValues(new Uint32Array(4)).join('-')):null;
  if(returnChannel){
    returnChannel.onmessage=({data})=>{
      if(data?.type!=='return'||data.section!==section||!account||data.uid!==String(account.UID))return;
      window.focus();
      returnChannel.postMessage({type:'ready',request:data.request});
    };
  }
  document.addEventListener('click',event=>{
    const link=event.target.closest('a[href]');
    if(!link||event.defaultPrevented||event.button!==0||event.altKey||event.shiftKey||!account)return;
    if(link.origin!==location.origin||!/^\/(?:$|video\/|space\/)/.test(link.pathname))return;
    const tab=window.open('about:blank','_blank');
    if(!tab)return;
    event.preventDefault();
    tab.opener=null;
    try{
      tab.sessionStorage.setItem('admin-return',JSON.stringify({
        channel:returnChannel?.name,section,uid:String(account.UID)
      }));
    }catch{/* Storage may be unavailable in private browsing. */}
    tab.location.replace(link.href);
  });

  function contentLink(title,url){
    const a=node('a',title,'admin-content-link');
    a.href=url;a.target='_blank';a.rel='noopener';a.title=title;
    return a;
  }
  function startTable(root,cls,headers){
    const table=node('table',null,cls),head=node('thead'),line=node('tr'),body=node('tbody');
    for(const title of headers){
      const th=node('th',title);th.scope='col';line.append(th);
    }
    head.append(line);table.append(head,body);root.append(table);
    return body;
  }
  function cells(body,...values){
    const tr=node('tr');
    for(const value of values){
      const td=node('td');td.append(value);tr.append(td);
    }
    body.append(tr);
  }
  function identity(title,subtitle,url='',state='',application=null){
    const box=node('div',null,'report-object');
    const name=url?contentLink(title,url):application?node('a',title,'admin-content-link'):node('span',title,'admin-record-name');
    if(application){
      name.href='#admin-dialog';
      name.setAttribute('aria-haspopup','dialog');
      name.onclick=event=>{
        event.preventDefault();
        detail(application);
      };
    }
    const meta=node('small',subtitle);
    if(state)meta.append(node('span',state,'target-state resolved'));
    box.append(name,meta);
    return box;
  }
  function recordName(row){
    const profile=section==='profiles'||section==='users';
    const audit=section==='profiles'||section==='videos';
    const approved=!audit||Number(row.AuditStatus)===1;
    const subtitle=(profile?'UID '+row.UID:'视频编号 '+row.VideoID)+(audit?' · 审核编号 '+row.AuditID:'');
    if(audit&&Number(row.AuditStatus)===2){
      return identity(profile?row.Name:row.VideoTitle,subtitle,'',profile&&row.AccountStatus==='banned'?'已禁用':'',row);
    }
    if(profile){
      const banned=row.AccountStatus==='banned';
      let url='';
      if(approved){
        if(!banned)url='/space/'+row.UID;
        else if(section==='users'||account.permissions.includes('users'))url='/admin/users?record='+row.UID;
        else url='/admin/profiles?record='+row.AuditID;
      }
      return identity(row.Name,subtitle,url,banned?'已禁用':'');
    }
    const published=row.VideoStatus==='published';
    let url='';
    if(approved&&(published||row.VideoStatus==='removed')){
      url=published&&row.VisibleStatus==='public'?'/video/'+row.VideoID:'/admin/video-list?record='+row.VideoID;
    }
    return identity(row.VideoTitle,subtitle,url,audit&&row.VideoStatus==='removed'?'已下架':'');
  }
  function renderUsers(root){
    const manage=Number(account.IsSuperAdmin)===1;
    const body=startTable(root,'admin-user-list',['用户名','手机号','等级','禁用原因',...(manage?['授权']:[])]);
    const heading=body.parentElement.tHead.rows[0].cells[0];
    heading.setAttribute('aria-sort','ascending');
    heading.title='按用户名拼音首字母 A–Z 排序';
    for(const row of rows){
      const name=recordName(row);
      const reason=node('div',null,'user-ban-reason');
      const banned=row.AccountStatus==='banned';
      if(banned)reason.append(node('span',row.BanReason||'未记录原因'));
      else reason.append('—');
      const actions=node('div',null,'row-actions');
      if(manage&&!banned)actions.append(button(Number(row.IsAdmin)?'配置授权':'设为管理员',()=>navigate('grants',{uid:row.UID})));
      if(banned&&canEnableUser())actions.append(button('启用',()=>confirmAction(row,'enable-user')));
      cells(body,name,row.Phone,row.LevelName || '—',reason,...(manage?[actions]:[]));
    }
  }
  function resolvedReport(row){
    return row.TargetState==='removed'||row.TargetState==='banned';
  }
  function deletedTarget(row){
    return row.TargetState===null || (row.TargetState==='removed'&&section!=='report-videos');
  }
  function targetLabel(row){
    if(deletedTarget(row))return '已删除';
    if(row.TargetState==='removed')return '已下架';
    if(row.TargetState==='active'&&!row.ContentUrl&&['report-comments','report-replies'].includes(section))return '前台暂不可见';
    return ({banned:'已禁用',private:'仅自己可见',draft:'草稿',public:'公开中',active:''})[row.TargetState]??'对象不可用';
  }
  function canDecide(row){
    return responsibleToMe(row) && row.TargetState && Number(row.PendingCount)>0 && (can('remove')||(!resolvedReport(row)&&can('keep')));
  }
  function reportTitle(row){
    const title=row.TargetContent||'原内容不可用';
    if(deletedTarget(row))return node('span',title,'admin-content-link deleted-content');
    // A removed video is not publicly playable. The protected media endpoint is for review only.
    if(section==='report-videos'&&row.TargetState&&row.TargetState!=='public'){
      const preview=contentLink(title,'/api/admin/report-videos/'+row.ReportID+'/media/stream');
      preview.title='管理员预览 · '+title;
      preview.prepend(node('span','管理预览','review-preview'));
      return preview;
    }
    return row.ContentUrl&&row.TargetContent&&!resolvedReport(row)
      ?contentLink(title,row.ContentUrl):node('span',title,'admin-content-link');
  }
  function openReports(row,type='',state=''){
    open(reportSubjects[section]+'举报');
    $('admin-dialog').classList.add('report-drawer');
    pending=null;
    $('admin-save').hidden=true;
    $('admin-cancel').textContent='关闭';
    const total=Number(row.TotalCount),waiting=Number(row.PendingCount);
    $('admin-dialog-title').append(node('small','共 '+total.toLocaleString('zh-CN')+' 条'));
    const fields=$('admin-fields'),title=node('div',null,'report-full-title');
    title.append(reportTitle(row),reportTargetMeta(row,'#'+row.TargetID));
    const tabs=node('div',null,'report-review-tabs');
    tabs.setAttribute('role','group');
    tabs.setAttribute('aria-label','举报记录范围');
    const filters=node('div',null,'report-review-types');
    const panel=node('section',null,'report-history-panel');
    const records=node('div');
    panel.append(filters,records);
    fields.append(title,tabs,panel);
    const action=$('report-decide');
    action.textContent=(resolvedReport(row)?'合并结案':'统一处理')+'（'+waiting+'）';
    action.onclick=()=>decideReport(row);
    function selectType(name){
      for(const chip of filters.children)chip.setAttribute('aria-pressed',String(chip.dataset.reason===name));
      panel.scrollTop=0;
      records.replaceChildren(reportHistory(row,name,state));
    }
    function selectTab(value,reason=''){
      state=value;
      for(const tab of tabs.children)tab.setAttribute('aria-pressed',String(tab.dataset.state===state));
      action.hidden=state!=='0'&&state!=='overdue'||!canDecide(row);
      filters.replaceChildren();
      if(state==='history'){
        filters.hidden=false;
        filters.append(node('span','同一天内，处理人、结果和意见相同的记录合并显示。'));
      }else{
        const types=scopedTypes(row,state);
        filters.hidden=types.length<2;
        for(const entry of [{name:''},...types]){
          const chip=button(entry.name||'全部类型',()=>selectType(entry.name));
          if(entry.name)chip.append(node('small',entry.count));
          chip.dataset.reason=entry.name;
          filters.append(chip);
        }
      }
      selectType(reason);
    }
    const ranges=[['0','待处理',waiting],['1','已处理',total-waiting],['history','处理记录']];
    if(state==='overdue')ranges.unshift(['overdue','超时待处理',Number(row.OverdueCount)]);
    for(const [value,label,count] of ranges){
      const tab=button(label,()=>selectTab(value));
      if(count!==undefined)tab.append(node('small',count.toLocaleString('zh-CN')));
      tab.dataset.state=value;
      tabs.append(tab);
    }
    const hasPending=type?scopedTypes(row,'0').some(t=>t.name===type):waiting>0;
    selectTab(state||(hasPending?'0':'1'),type);
  }
  function scopedTypes(row,state){
    const types=reportTypes(row.TypeCounts);
    if(!state)return types;
    return types.map(t=>({name:t.name,count:state==='overdue'?t.overdue:state==='0'?t.pending:t.count-t.pending}))
      .filter(t=>t.count>0).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,'zh'));
  }
  function typeList(row,filter){
    const box=node('div',null,'report-type-list'),types=scopedTypes(row,filter);
    for(const type of types){
      const entry=button('',()=>openReports(row,type.name,filter==='overdue'?'overdue':''),'report-type-count');
      entry.title=type.name+' · '+type.count+' 次，点击查看举报记录';
      entry.setAttribute('aria-label',entry.title);
      const short=type.name.replace(/（[^）]*）$/u,'').trim();
      const name=short&&!types.some(t=>t!==type&&t.name.startsWith(short))?short:type.name;
      entry.append(node('span',name,'report-category'),node('b',type.count+' 次'));
      box.append(entry);
    }
    if(types.length>2){
      const toggle=button('另有 '+(types.length-2)+' 类',()=>{
        const expanded=box.classList.toggle('expanded');
        toggle.textContent=expanded?'收起':'另有 '+(types.length-2)+' 类';
        toggle.setAttribute('aria-expanded',String(expanded));
      },'report-more');
      toggle.setAttribute('aria-expanded','false');
      box.append(toggle);
    }
    return box;
  }
  function reportTargetMeta(row,subject){
    const meta=node('small',subject);
    const state=targetLabel(row);
    if(state){
      const label=node('span',state,'target-state');
      if(deletedTarget(row))label.classList.add('deleted');
      else if(resolvedReport(row))label.classList.add('resolved');
      meta.append(label);
    }
    return meta;
  }
  function reportObject(row){
    const box=node('div',null,'report-object');
    const subject=section==='report-users'?'UID '+row.TargetID:reportSubjects[section]+' #'+row.TargetID;
    box.append(reportTitle(row),reportTargetMeta(row,subject));
    return box;
  }
  function renderReports(root){
    const filter=$('admin-state').value,all=filter==='',overdue=filter==='overdue',queue=filter==='0'||overdue;
    const columns=[['被举报'+reportSubjects[section],'subject'],[overdue?'超时举报':queue?'待处理举报':'累计举报 ↓','total'],
      [overdue?'超时类型及次数':queue?'待处理类型及次数':'举报类型及次数','types']];
    if(all)columns.push(['待处理数','pending']);
    columns.push(['负责人','assignee']);
    columns.push(['处理状态','status']);
    columns.push([queue?'提交时间':'处理时间','time']);
    columns.push(['操作','actions']);
    const body=startTable(root,'admin-report-groups',columns.map(([title])=>title));
    const headings=body.parentElement.tHead.rows[0].cells;
    columns.forEach(([,key],i)=>headings[i].className='report-col-'+key);
    for(const row of rows){
      const total=Number(row.TotalCount),waiting=Number(row.PendingCount);
      const [level,text]=urgency(total);
      const metric=node('div',null,'report-metric level-'+level);
      const amount=overdue?Number(row.OverdueCount):queue?waiting:total;
      const count=button(amount.toLocaleString('zh-CN'),()=>openReports(row,'',overdue?'overdue':''),'report-number');
      count.title=overdue?'查看超时举报':queue?'查看待处理举报':'查看举报记录';
      count.setAttribute('aria-label',count.title+'，共 '+amount+' 条');
      const badge=node('span',text);
      badge.title='按历史累计举报次数分级。1–50 次普通，51–100 次优先，超过 100 次紧急';
      metric.append(count);
      if(queue){
        metric.classList.add('filtered-count');
        const history=button('历史累计 '+total.toLocaleString('zh-CN'),()=>openReports(row),'report-historical');
        history.title='按历史累计次数降序排列，点击查看举报记录';
        metric.append(history);
      }
      metric.append(badge);
      const values=[reportObject(row),metric,typeList(row,filter)];
      if(all){
        const amount=waiting?button(waiting.toLocaleString('zh-CN'),()=>openReports(row,'','0'),'report-pending-count'):node('span','0','report-zero');
        if(waiting)amount.setAttribute('aria-label','查看 '+waiting+' 条待处理举报');
        values.push(amount);
      }
      values.push(node('span',row.HandlerName||'—','report-assignee'));
      values.push(node('span',waiting?'待处理':'已处理','report-state '+(waiting?'waiting':'done')));
      const time=node('time',null,'report-time');
      const timestamp=queue?row.PendingSubmitTime:row.HandleTime;
      if(timestamp){
        const stamp=String(timestamp).replace('T',' ');
        if(queue)time.title='当前待处理举报中最早的提交时间';
        time.append(stamp.slice(0,10),node('small',stamp.slice(11,19)));
      }else time.append('—');
      values.push(time);
      const actions=node('div',null,'row-actions report-actions');
      if(canDecide(row)){
        const action=button(resolvedReport(row)?'合并结案':'处理',()=>decideReport(row),'report-action');
        action.title='统一处理该对象的 '+waiting+' 条待处理举报';
        actions.append(action);
      }else{
        actions.append(button(waiting?'查看记录':'处理记录',()=>openReports(row,'',overdue?'overdue':waiting?'0':'history'),'report-action'));
      }
      cells(body,...values,actions);
    }
  }
  function reportTypes(value){
    const types=typeof value==='string'?JSON.parse(value):value;
    return types.map(t=>({name:t.name,count:Number(t.count),pending:Number(t.pending),overdue:Number(t.overdue||0)}))
      .filter(t=>t.count>0).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,'zh'));
  }
  function reportEvidence(item){
    const record=node('article');
    const heading=node('div',null,'report-record-heading');
    heading.append(node('strong',item.ReportTypeName),node('small','#'+item.ReportID));
    const reporter=item.ReporterName+'（UID '+item.ReporterUID+'）';
    record.append(heading,node('p',reporter+' · '+format('ReportTime',item.ReportTime),'report-record-meta'));
    if(item.DetailedDescription)record.append(node('p',format('DetailedDescription',item.DetailedDescription)));
    return record;
  }
  function reportDecision(item){
    const record=node('article');
    const heading=node('div',null,'report-record-heading');
    const result=format('HandleResult',item.HandleResult);
    heading.append(node('strong',result),node('small',item.ReportCount+' 条举报'));
    const handler=item.HandlerName||(item.HandlerUID?'UID '+item.HandlerUID:'未记录处理人');
    const first=format('HandleTime',item.FirstHandleTime),last=format('HandleTime',item.HandleTime);
    const time=item.FirstHandleTime&&first!==last?first+' – '+last.slice(11):last;
    record.append(heading,node('p',handler+' · '+time,'report-record-meta'));
    if(item.HandleReason)record.append(node('p',item.HandleReason));
    return record;
  }
  function reportHistory(row,type,state){
    const list=node('div',null,'admin-report-history');
    list.setAttribute('aria-live','polite');
    const history=state==='history';
    const path=history?section+'/decisions/'+row.TargetID+'?'
      :section+'/reports/'+row.TargetID+'?state='+state+'&reasonName='+encodeURIComponent(type)+'&';
    const operator=selectedPersonnel();
    async function showPage(index){
      list.textContent='正在加载…';
      const panel=list.closest('.report-history-panel');
      if(panel)panel.scrollTop=0;
      try{
        const data=await api(path+'page='+index+(operator?'&operator='+encodeURIComponent(operator):''));
        list.replaceChildren(...data.rows.map(history?reportDecision:reportEvidence));
        if(!data.rows.length)list.append(node('p',history?'暂无处理记录':state==='overdue'?'暂无超时举报':state==='0'?'暂无待处理举报':'暂无已处理举报','report-empty'));
        if(index>1||data.hasMore){
          const nav=node('nav',null,'report-history-pages');
          if(index>1)nav.append(button('上一页',()=>showPage(index-1)));
          nav.append(node('span','第 '+index+' 页'));
          if(data.hasMore)nav.append(button('下一页',()=>showPage(index+1)));
          list.append(nav);
        }
      }catch(error){
        list.replaceChildren(node('p',error.message),button('重试',()=>showPage(index)));
      }
    }
    showPage(1);
    return list;
  }

  function details(row,processing=false){
    const dl=node('dl',null,'admin-detail-grid');
    const fields = {...row};
    const extra=node('dl',null,'admin-detail-grid');
    const priority=['VideoTitle','Name','ReportTypeName','ReporterName','SubmitTime','ReportTime','TargetContent','DetailedDescription','Signature','HeadUrl','VideoContent','VideoDescription','CoverUrl'];
    const keys=processing?[...priority.filter(k=>k in fields),...Object.keys(fields).filter(k=>!priority.includes(k))]:Object.keys(fields);
    keys.forEach(k=>{
      const v=fields[k];
      if(k==='Password'||(section==='logs'&&k==='TargetType')||(section==='videos'&&(k==='CategoryID'||k==='CompilationID')))return;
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
  function detail(row){
    const title=section==='report-types'?'举报类型详情':section==='video-list'?'视频详情':section==='users'?'用户详情':'记录详情';
    const canEnable=section==='users'&&row.AccountStatus==='banned'&&canEnableUser();
    open(isReviewSection()?reviewTitle(row):title,canEnable?'启用账号':'保存修改');
    pending=canEnable?{id:id(row),action:'enable',section}:null;
    $('admin-save').hidden=!canEnable;
    $('admin-cancel').textContent='关闭';
    details(row);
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
    if(section==='users'&&action==='enable-user'){
      open('启用账号','确认启用');
      pending={id:id(row),action:'enable',section};
      context(row.Name,'启用后，该用户可以重新登录并使用账号。');
      return;
    }
    if(section==='categories'&&action==='delete'){
      open('删除分区','确认删除',true);
      pending={id:id(row),action,section};
      const count=Number(row.TotalVideoCount??row.VideoCount??0);
      const message=count>0
        ?'这个分区里还有 '+count+' 个视频。请先把它们移到其他分区，再删除这个分区。'
        :'删除后，这个分区将从分区列表中移除，且无法恢复。';
      context('确定删除「'+row.CategoryName+'」分区吗？',message,true);
      return;
    }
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
    return title+' #'+(reportSubjects[section]?row.TargetID:id(row));
  }
  function decideReport(row){
    if(!canDecide(row))return;
    const subject=reportSubjects[section];
    const resolved=resolvedReport(row);
    const remove=section==='report-users'?[3,'禁用账号']:section==='report-videos'?[2,'下架视频']:[1,'删除'+subject];
    open(resolved?'合并结案':'处理'+subject+'举报',resolved?'确认结案':'确认处理',false,true);
    pending={id:id(row),section,targetId:String(row.TargetID),targetState:row.TargetState,scope:'group',pendingCount:String(row.PendingCount)};
    const fields=$('admin-fields');
    const target=node('div',null,'decision-target');
    target.append(reportTitle(row),reportTargetMeta(row,subject+' #'+row.TargetID));
    const summary=node('section',null,'decision-summary');
    const types=reportTypes(row.TypeCounts).filter(t=>t.pending>0).sort((a,b)=>b.pending-a.pending);
    const onlyOne=Number(row.PendingCount)===1;
    summary.append(node('strong',onlyOne?'本次处理 1 条待处理举报':'本次合并处理全部 '+row.PendingCount+' 条待处理举报'));
    if($('admin-state').value==='overdue' && Number(row.OverdueCount)<Number(row.PendingCount)){
      summary.append(node('p','其中 '+row.OverdueCount+' 条已超时，其余未超时举报也会一并处理。'));
    }
    const list=node('div',null,'decision-types');
    for(const type of types){
      const entry=node('span',type.name);
      entry.append(node('b',type.pending+' 条'));
      list.append(entry);
    }
    summary.append(list);
    fields.append(target,summary);
    if(resolved){
      const reason=subject+targetLabel(row)+'，本次仅合并结案。';
      Object.assign(pending,{result:String(remove[0]),confirmed:'true',reason});
      fields.append(node('p',reason+'不会重复处罚或更改历史处理记录。','decision-info'));
      return;
    }
    const choices=node('fieldset',null,'decision-options');
    const warning=node('label',null,'decision-warning');
    const confirm=node('input');
    confirm.type='checkbox';confirm.name='confirmed';confirm.value='true';
    confirm.disabled=true;warning.hidden=true;
    warning.append(confirm,document.createTextNode('我已核实违规，确认'+remove[1]+(onlyOne?'并结案。':'并结案全部 '+row.PendingCount+' 条待处理举报。')));
    choices.append(node('legend','处理结果'));
    for(const [value,text] of [[0,'保留'+(section==='report-users'?'账号':subject)],remove]){
      if(!can(value?'remove':'keep'))continue;
      const option=node('label'),radio=node('input');
      radio.type='radio';radio.name='result';radio.value=String(value);radio.required=true;
      option.className=value?'remove':'keep';
      radio.onchange=()=>{
        warning.hidden=confirm.disabled=!value;
        confirm.required=!!value;confirm.checked=false;
        $('admin-save').classList.toggle('danger',!!value);
        $('admin-save').classList.toggle('primary',!value);
        $('admin-save').textContent='确认'+text;
      };
      option.append(radio,document.createTextNode(text));
      choices.append(option);
    }
    fields.append(choices);
    const reason=field('reason','');
    reason.placeholder='请填写核实结果和处理依据';
    const length=node('small','0 / 255','decision-length');
    reason.after(length);
    reason.oninput=()=>{length.textContent=reason.value.length+' / 255';};
    fields.append(warning);
  }
  function review(row){
    if(!responsibleToMe(row)){notice('该审核事项未分配给你');return;}
    open(reviewTitle(row),'提交审核结果');
    pending={id:id(row),section};
    $('admin-fields').append(node('h3','申请详情','review-heading'));
    details(row,true);
    $('admin-fields').append(node('h3','审核决定','review-heading'));
    const decisions=[['','请选择审核结果']];
    if(can('approve'))decisions.push([1,'通过申请']);
    if(can('reject'))decisions.push([2,'退回申请']);
    field('result','',decisions);
    field('reason','');
  }
  // Keep one workspace tab per module. Persist only module names, never search terms or results.
  const workspace=new Map();
  const tabKey=()=> 'admin.tabs.'+account.UID;
  function rememberView(){
    const view=workspace.get(section);
    if(!view||section==='statistics')return;
    const form=$('admin-search');
    view.page=page;
    view.query=form.elements.q.value;
    if(section==='video-list')view.categoryId=$('video-category').value;
    view.state=$('admin-state').value;
    view.urgency=urgencyFilter;
    if(personnelEnabled())view.personnel=$('admin-personnel')?.value||'';
    view.scroll=window.scrollY;
    if(section==='logs'){
      view.logs=Object.fromEntries(['operator','type','startDate','endDate'].map(key=>[key,form.elements[key].value]));
    }
  }
  function paintWorkspace(){
    const strip=$('workspace-tabs');
    const left=strip.scrollLeft;
    strip.replaceChildren();
    for(const key of workspace.keys()){
      const title=sections.find(item=>item[0]===key)?.[1];
      if(!title)continue;
      const tab=node('div',null,'workspace-tab');
      const link=node('a',title);
      link.href='/admin/'+key;
      if(key===section)link.setAttribute('aria-current','page');
      link.onclick=e=>{
        if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
        e.preventDefault();navigate(key);
      };
      const close=button('×',()=>closeTab(key),'tab-close');
      close.setAttribute('aria-label','关闭'+title);
      close.title='关闭'+title;
      tab.onauxclick=e=>{if(e.button===1){e.preventDefault();closeTab(key);}};
      tab.append(link,close);
      strip.append(tab);
    }
    strip.scrollLeft=left;
    strip.querySelector('[aria-current]')?.parentElement.scrollIntoView({block:'nearest',inline:'nearest'});
    try{sessionStorage.setItem(tabKey(),JSON.stringify([...workspace.keys()]));}catch{}
  }
  function closeTab(key){
    if($('admin-save').disabled)return;
    const keys=[...workspace.keys()],i=keys.indexOf(key);
    if(i<0)return;
    workspace.delete(key);
    if(key!==section){paintWorkspace();return;}
    const next=keys[i+1]||keys[i-1]||'statistics';
    navigate(next,{mode:'replace'});
  }
  function navigate(next,{state,urgency,uid='',operator,mode='push'}={}){
    const pendingOnly=state==='0';
    if($('admin-save').disabled)return;
    const explicit=pendingOnly||state==='overdue'||uid||operator!==undefined;
    if(next===section&&!explicit&&mode==='push')return;
    rememberView();
    $('admin-dialog').close();
    section=next;
    const view=(mode==='pop'&&savedReportView(next))||(!explicit&&workspace.get(next))||{};
    if(uid)view.uid=uid;
    if(operator!==undefined&&Number(account.IsSuperAdmin)===1)view.personnel=operator;
    if(pendingOnly&&urgency==='high'&&reportSubjects[next]&&mode!=='pop')view.urgency='high';
    workspace.set(next,view);
    if(mode!=='pop'){
      let query=view.uid?'?uid='+encodeURIComponent(view.uid):state==='overdue'?'?state=overdue':pendingOnly?'?state=0'+(view.urgency==='high'?'&urgency=high':''):'';
      if(view.personnel)query+=(query?'&':'?')+'operator='+encodeURIComponent(view.personnel);
      history[mode==='replace'?'replaceState':'pushState']({},'','/admin/'+next+query);
    }
    page=view.page||1;
    urgencyFilter=view.urgency??(urgency==='high'&&reportSubjects[next]?'high':'');
    $('admin-search').reset();
    $('admin-state').dataset.section='';
    paintWorkspace();
    const visit=section;
    load(view).then(()=>{if(visit===section)window.scrollTo(0,view.scroll||0);});
  }
  function savedReportView(key){
    const saved=history.state?.reportView;
    return reportSubjects[key]&&saved?.section===key&&saved.adminId===account.UID?saved:null;
  }
  function startWorkspace(){
    try{
      const keys=JSON.parse(sessionStorage.getItem(tabKey())||'[]');
      for(const key of keys){
        if([...$('admin-nav').querySelectorAll('a')].some(a=>a.dataset.section===key))workspace.set(key,{});
      }
    }catch{}
    const saved=savedReportView(section);
    const params=new URLSearchParams(location.search);
    workspace.set(section,saved||{uid:params.get('uid'),record:params.get('record'),personnel:Number(account.IsSuperAdmin)===1?params.get('operator')||'':''});
    if(saved){page=saved.page;urgencyFilter=saved.urgency;}
    else if(reportSubjects[section]&&new URLSearchParams(location.search).get('urgency')==='high')urgencyFilter='high';
    paintWorkspace();
    $('workspace-tabs').addEventListener('wheel',e=>{
      const strip=e.currentTarget;
      if(strip.scrollWidth<=strip.clientWidth||!e.deltaY||e.ctrlKey)return;
      strip.scrollLeft+=e.deltaY;e.preventDefault();
    },{passive:false});
    $('admin-statistics').addEventListener('click',e=>{
      const link=e.target.closest('a[href^="/admin/"]');
      if(!link||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
      e.preventDefault();
      const params=new URL(link.href).searchParams;
      navigate(link.pathname.split('/')[2],{state:params.get('state'),urgency:params.get('urgency'),operator:params.get('operator')||''});
    });
  }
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
      if(target==='must-watch'){
        await api('video-list/'+encodeURIComponent(data.id)+'/must-watch',{
          selected:data.selected,reason:data.MustWatchReason||'',revision:data.revision
        },'PUT');
        $('admin-dialog').close();await load();
        notice(data.selected?'入站必刷及推荐标签已更新':'已移出入站必刷','success');
        return;
      }
      if(target==='report-types'&&payload.action==='save'){
        const ids=form.getAll('TargetType');
        data.TargetType=(ids.includes('-1')?reportTargets.map((_,i)=>i):ids).join(',');
      }
      if(target==='phone'&&data.newPhone!==data.confirmation)throw Error('两次输入的手机号不一致');
      if(target==='grants'&&data.UID)data.id=data.UID;
      if(reportSubjects[target]&&!data.reason?.trim())throw Error('请填写处理依据');
      const result=await api(target,data);
      $('admin-dialog').close();
      if(target==='phone'){
        $('admin-fields').replaceChildren();
        try { sessionStorage.setItem('admin-phone-changed','1'); } catch {}
        location.replace('/?admin-login=1');
        return;
      }
      if(target==='profile'){account.Name=data.Name;$('admin-name').textContent=data.Name;$('admin-avatar').textContent=data.Name.slice(0,1);}
      await load();
      if(section===target)notice(reportSubjects[target]?result.message:'操作成功，记录已更新','success');
    }
    catch(e){
      if(e.status===409&&pending&&reportSubjects[pending.section]){
        $('admin-dialog').close();
        await load();
        notice(e.message);
      }else $('admin-editor-error').textContent=e.message;
    }finally{save.disabled=false;save.textContent=original;$('admin-cancel').disabled=$('admin-close').disabled=false;}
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
  setupUrgency();
  $('video-category').onchange=()=>{page=1;load();};
  $('admin-search').onsubmit=e=>{e.preventDefault();page=1;load();};$('admin-reset').onclick=()=>{const state=$('admin-state').value;$('admin-search').reset();if(personnelEnabled())savePersonnel('');if(reportSubjects[section]){$('admin-state').value=state;urgencyFilter='';}page=1;load();};
  $('admin-logout').onclick=async()=>{const b=$('admin-logout');b.disabled=true;try{await api('logout',{});location.replace('/');}catch(e){notice(e.message);b.disabled=false;}};
  window.onpopstate=()=>{
    const params=new URLSearchParams(location.search);
    navigate(location.pathname.split('/')[2]||'statistics',{
      state:params.get('state'),urgency:params.get('urgency'),uid:params.get('uid'),operator:params.get('operator')||'',mode:'pop'
    });
  };
  api('me').then(a=>{account=a;$('admin-name').textContent=a.Name;$('admin-avatar').textContent=a.Name.slice(0,1);$('admin-role').textContent=Number(a.IsSuperAdmin)===1?'超级管理员':'普通管理员';if(a.roles?.length)$('admin-role').textContent=a.roles.map(r=>r.RoleName).join(' / ');$('admin-role').title=$('admin-role').textContent;$('admin-logout').hidden=false;buildNav();startWorkspace();load(workspace.get(section));}).catch(e=>{notice(e.message);$('admin-content').replaceChildren(empty('暂时无法加载管理中心',e.message));});
})();
