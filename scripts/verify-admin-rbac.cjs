const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
class Element {
 constructor(tag){this.tag=tag;this.children=[];this.value='';this.checked=false;this.disabled=false;}
 append(...items){this.children.push(...items);}
 replaceChildren(...items){this.children=[...items];}
 contains(target){return this===target||this.children.some(c=>c.contains?.(target));}
 setAttribute(key,value){this[key]=value;}
 addEventListener(){} removeEventListener(){}
 showModal(){this.open=true;} close(){this.open=false;} remove(){}
 prepend(...items){this.children.unshift(...items);}
 querySelectorAll(selector){return descendants(this).filter(e=>selector==='input'?e.tag==='input':selector==='button'?e.tag==='button':false);}
 querySelector(){return descendants(this).find(e=>e.className==='grant-feedback');}
}
const root=new Element('root'),window={},saved=[];
const catalog=[{id:200,type:'module',name:'Video'},{id:210,parent:200,type:'page',name:'Review'},{id:211,parent:210,type:'action',name:'Approve'},{id:212,parent:210,type:'action',name:'Reject'},{id:240,parent:200,type:'page',name:'入站必刷管理',superOnly:true},{id:241,parent:240,type:'action',name:'加入入站必刷',superOnly:true},{id:242,parent:240,type:'action',name:'编辑推荐标签',superOnly:true},{id:243,parent:240,type:'action',name:'移出入站必刷',superOnly:true}];
async function api(path,data){if(data){saved.push(data);return {};}if(path==='access/catalog')return catalog;if(path==='access/roles')return [{RoleID:'3',RoleName:'Video reviewer',RoleStatus:'active'}];if(path==='access/roles/3/permissions')return [210,240,241,242,243];throw Error(path);}
vm.runInNewContext(fs.readFileSync('src/main/resources/static/admin-rbac.js','utf8'),{window,URLSearchParams,location:{search:''},document:{createElement:tag=>new Element(tag)},confirm:()=>true,console});
function descendants(node){return [node,...node.children.flatMap(descendants)];}
(async()=>{
 await window.AdminRoles(root,'roles',api,()=>{});
 let checkboxes=descendants(root).filter(e=>e.type==='checkbox');
 const [module,page,approve,reject]=checkboxes;
 const mustWatch=checkboxes.find(input=>input.value===241);
 for(const id of [240,241,242,243]){
   const input=checkboxes.find(input=>input.value===id);
   assert.equal(input.disabled,true,'The must-watch page and actions cannot be granted to ordinary roles');
   assert.equal(input.checked,false,'Legacy grants must not select super-only permissions');
 }
 const mustWatchRow=descendants(root).find(e=>e.tag==='tr'&&descendants(e).some(n=>n.tag==='input'&&n.value===240));
 assert(descendants(mustWatchRow.children[0]).some(e=>e.textContent==='仅超级管理员'),'The second-level page must explain the restriction');
 assert.equal(page.checked,true);assert.equal(approve.checked,false);assert.equal(reject.checked,false);
 page.checked=false;page.onchange();approve.checked=true;approve.onchange();assert.equal(page.checked,true,'action must select its page');assert.equal(module.indeterminate,true);
 page.checked=false;page.onchange();assert.equal(approve.checked,false,'removing page must clear its actions');
 approve.checked=true;approve.onchange();
 const form=descendants(root).find(e=>e.tag==='form');form.onsubmit({preventDefault(){}});await new Promise(resolve=>setTimeout(resolve,0));
 assert.deepEqual(Array.from(saved[0].permissions),[210,211]);assert.equal(saved[0].id,3);assert.ok(!('status' in saved[0]));
 const toggle=descendants(root).find(e=>e.role==='switch');
 module.checked=true;module.onchange();
 assert.equal(mustWatch.checked,false,'Module selection must not grant super-only actions');
 assert.ok(approve.checked&&reject.checked&&page.checked);
 module.checked=false;module.onchange();
 assert.ok(!approve.checked&&!reject.checked&&!page.checked);
 await toggle.onclick();
 assert.equal(toggle['aria-checked'],'false');
 assert.equal(JSON.stringify(saved[1]),'{"status":"disabled"}');
 assert.equal(page.checked,false);
 await toggle.onclick();
 assert.equal(toggle['aria-checked'],'true');
 assert.equal(saved[2].status,'active');
 const faults=[];
 await window.AdminRoles(root,'roles',async(path,data)=>{
   if(data){
     assert.equal(path,'access/roles/3/status');
     throw Error('status rejected');
   }
   return api(path);
 },message=>faults.push(message));
 const failingSwitch=descendants(root).find(e=>e.role==='switch');
 await failingSwitch.onclick();
 assert.deepEqual(faults,['status rejected']);
 assert.equal(failingSwitch['aria-checked'],'true');
 assert.equal(failingSwitch.disabled,false);
 console.log('PASS: module selection, immediate status switch, failed update keeps original state');
 console.log('PASS: role editor loads server state, action selects page, page removal clears actions, save sends exact selected permissions');
 vm.runInNewContext(fs.readFileSync('src/main/resources/static/admin-grants.js','utf8'),{window,URLSearchParams,location:{search:''},document:{createElement:tag=>new Element(tag)},confirm:()=>true,console});
 const calls=[];
 async function grantApi(path,data){calls.push(path);if(data){saved.push(data);return {};}if(path==='access/categories')return [{CategoryID:'10001',CategoryName:'Knowledge'},{CategoryID:'10002',CategoryName:'Tech'}];if(path==='access/roles')return [{RoleID:'3',RoleName:'Video reviewer',RoleStatus:'active'},{RoleID:'4',RoleName:'Interaction reviewer',RoleStatus:'active'}];if(path==='access/roles/3/categories')return ['10001','10002'];if(path==='access/roles/4/categories')return ['10001'];if(path==='access/roles/4/permissions')return [210,211];if(path==='access/members?roleId=3')return [{UID:'1',Name:'Admin 1',AccountStatus:'active',RoleNames:'Other / Video reviewer'}];if(path==='access/members')return Array.from({length:18},(_,i)=>({UID:String(i+1),Name:'Admin '+i,AccountStatus:'active',RoleNames:'Video reviewer'}));if(path==='access/users/1')return {roles:[{RoleID:'2'},{RoleID:'3'}],permissions:[{RoleID:'3',PermissionID:210}],categories:[{RoleID:'3',CategoryID:10001}]};return api(path);}
 await window.AdminRoles(root,'grants',async(path,data)=>{
   if(path==='access/users?q=Admin')return [
     {UID:'1',Name:'Admin 1',AccountStatus:'active',RoleNames:'Other / Video reviewer'},
     {UID:'2',Name:'Admin 2',AccountStatus:'active',RoleNames:null}
   ];
   return grantApi(path,data);
 },()=>{});
 assert.equal(descendants(root).filter(e=>e.className==='grant-configure').length,8,'roster must be paged');
 assert.equal(calls.some(p=>p.startsWith('access/users?q=')),false,'must not load all ordinary users by default');
 const filter=descendants(root).find(e=>e.className==='grant-role-filter');
 const toolbar=descendants(root).find(e=>e.className==='grant-toolbar');
 const query=toolbar.children.find(e=>e.tag==='input');
 query.value='Admin';
 await toolbar.onsubmit({preventDefault(){}});
 const results=descendants(root).find(e=>e.tag==='tbody');
 assert.deepEqual(results.children.map(row=>row.children[2].children[0].textContent),['Other / Video reviewer','未分配角色']);
 query.value='';
 filter.value='3';
 await filter.onchange();
 assert.equal(calls.at(-1),'access/members?roleId=3');
 assert.equal(descendants(root).filter(e=>e.className==='grant-configure').length,1);
 const configure=descendants(root).find(e=>e.className==='grant-configure');await configure.onclick();
 const drawer=descendants(root).find(e=>e.className==='grant-drawer');assert.equal(drawer.open,true);
 const matrix=descendants(drawer).find(e=>String(e.className).split(' ').includes('rbac-permission-table'));assert.ok(matrix);
 assert.equal(descendants(matrix).filter(e=>e.tag==='th').length,3,'module/page/action must be horizontal columns');
 const options=descendants(drawer).filter(e=>e.className==='grant-role-option').map(e=>e.children[0]);
 assert.equal(options.length,2);assert.equal(options[0].checked,true);assert.equal(options[1].checked,false);
 options[1].checked=true;await options[1].onchange();
 const grantSections=descendants(drawer).filter(e=>e.className==='grant-role-permissions');
 const role3Section=grantSections.find(sec=>descendants(sec).some(h=>h.tag==='h3'&&h.textContent==='Video reviewer'));
 const role4Section=grantSections.find(sec=>descendants(sec).some(h=>h.tag==='h3'&&h.textContent==='Interaction reviewer'));
 const role3FirstCat=descendants(role3Section).find(e=>e.tag==='input'&&e.value==='10001');
 const role3SecondCat=descendants(role3Section).find(e=>e.tag==='input'&&e.value==='10002');
 const role4FirstCat=descendants(role4Section).find(e=>e.tag==='input'&&e.value==='10001');
 assert.ok(role3FirstCat.checked&&!role3FirstCat.disabled&&!role3SecondCat.checked&&!role3SecondCat.disabled,'assigned role loads saved personal categories and stays editable');
 assert.ok(!role4FirstCat.checked&&!role4FirstCat.disabled,'newly selected role does not default to all categories');
 role3SecondCat.checked=true;
 const grantForm=descendants(drawer).find(e=>e.tag==='form');await grantForm.onsubmit({preventDefault(){}});
 assert.equal(JSON.stringify(saved.at(-1)),JSON.stringify({uid:'1',roles:[{roleId:3,permissions:[210],categories:[10001,10002]},{roleId:4,permissions:[210,211],categories:[]}]}));
 assert.equal(calls.includes('access/grants/batch'),true);
 console.log('PASS: 8-row administrator roster, no ordinary-user preload, authorization drawer, horizontal hierarchy, existing-role selection');
})().catch(e=>{console.error(e);process.exitCode=1;});
