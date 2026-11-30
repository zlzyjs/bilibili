const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const elements=[], frames=[];
class E{
 constructor(tag,cls,text){this.tag=tag;this.cls=cls;this.textContent=text;this.children=[];this.style={};this.dataset={};this.map=new Map();this.classList={toggle(){}};elements.push(this)}
 append(...children){for(const child of children){child.parentElement=this;this.children.push(child)}}
 prepend(child){this.append(child)}
 replaceChildren(...children){this.children=[];this.append(...children)}
 setAttribute(k,v){(this.attributes??={})[k]=v} removeAttribute(k){if(this.attributes)delete this.attributes[k]}
 addEventListener(name,fn){(this.listeners??={})[name]=fn}
 showModal(){this.open=true} close(){this.open=false;this.listeners?.close?.()}
 remove(){} focus(){}
 querySelector(s){if(s==='.hr-restore')return null;if(!this.map.has(s))this.map.set(s,new E());return this.map.get(s)}
 querySelectorAll(){return []}
 getBoundingClientRect(){return {top:0,bottom:64}}
}
const home=fs.readFileSync('src/main/resources/static/home.js','utf8');
const attach=home.slice(home.indexOf('function attachCover('),home.indexOf('\nfunction card('));
const rows=[{id:'1',title:'History test',author:'Author',authorId:'2',position:24,duration:120,viewedAt:'2026-11-30T15:00:00'}];
const context={location:{pathname:'/history'},node:(...args)=>new E(...args),document:{querySelector:()=>new E()},currentAccount:{uid:'1'},localStorage:{getItem:()=>null},Intl,Date,Set,Map,window:{addEventListener(){}},interaction:async()=>rows,duration:n=>String(n)};
const interactionSource=fs.readFileSync('src/main/resources/static/interactions.js','utf8');
vm.runInNewContext(interactionSource.slice(interactionSource.indexOf('function historyRecordingEnabled('),interactionSource.indexOf('\nfunction memberAction(')),context);
context.requestAnimationFrame = fn => { frames.push(fn); return frames.length; };
context.setupHistoryDatePicker = () => ({close(){},reset(){}});
vm.runInNewContext(attach+'\n'+fs.readFileSync('src/main/resources/static/history.js','utf8'),context);
setImmediate(()=>{const results=elements.find(e=>e.map.has('.hr-results')).map.get('.hr-results');assert.equal(results.children[0].cls,'hr-group','A populated API response must render cards, not a load error');assert.ok(elements.some(e=>e.cls==='hr-title'&&e.textContent==='History test'));assert.ok(elements.some(e=>e.tag==='img'&&e.src==='/api/videos/1/cover'));console.log('PASS: populated history renders with the real attachCover helper');});
setImmediate(() => {
 const root=elements.find(e=>e.cls==='history-record');
 const positions=[-1000,-300,600,3000];
 const groups=positions.map(top=>{const g=new E(),label=new E();g.getBoundingClientRect=()=>({top,left:300});g.querySelector=()=>label;label.classList.toggle=(name,value)=>label.small=value;return g});
 root.querySelectorAll=()=>groups;
 context.window.innerWidth=1440;context.window.innerHeight=1000;
 frames.at(-1)();
 assert.equal(groups[0].querySelector().style.top,'88px');
 assert.equal(groups[0].querySelector().style.left,'190px');
 assert.equal(groups[0].querySelector().style.transform,'');
 assert.equal(groups[0].querySelector().small,true,'Passed group becomes a small dot');
 assert.equal(groups[1].querySelector().small,false,'Current pinned group retains its ring');
 assert.equal(groups[3].querySelector().small,true,'Offscreen future group becomes a small dot');
 positions[0]=200;positions[1]=500;positions[2]=700;positions[3]=900;
 groups.forEach((g,i)=>g.getBoundingClientRect=()=>({top:positions[i],left:300}));
 frames.at(-1)();
 assert.equal(groups[0].querySelector().style.top,'200px');
 assert.equal(groups[0].querySelector().small,false,'Scrolling back restores the ring');
 console.log('PASS: timeline clamps labels, shrinks passed/future dots, and restores rings on reverse scroll');
});
setImmediate(async () => {
 const root=elements.find(e=>e.cls==='history-record');
 root.querySelectorAll=()=>[];
 const q=s=>root.querySelector(s), calls=[];
 context.confirm=()=>true;context.Event=class{constructor(type){this.type=type}};
 context.window.dispatchEvent=()=>{};
 context.interaction=async(path,method,body)=>{calls.push({path,method,body});throw new Error('mock deletion failed')};
 q('.hr-manage').onclick();
 assert.equal(q('.hr-batch').hidden,false);
 assert.equal(q('.hr-remove').disabled,true);
 q('.hr-batch input').onchange({target:{checked:true}});
 assert.equal(q('.hr-batch input').checked,true);
 assert.equal(q('.hr-remove').disabled,false);
 const requestDialog = action => {
   const pending=action();
   const dialog=root.children.filter(e=>e.cls?.includes('hr-deletion-dialog')).at(-1);
   assert.ok(dialog.open,'Deletion uses the styled modal');
   return {pending,dialog};
 };
 let confirmation=requestDialog(()=>q('.hr-remove').onclick());
 assert.equal(calls.length,0,'Opening the modal must not delete anything');
 confirmation.dialog.children[3].children[0].onclick();await confirmation.pending;
 assert.equal(calls.length,0,'Cancel must not send a delete request');
 assert.equal(q('.hr-batch input').checked,true,'Cancel preserves selection');
 const acceptDelete = async action => {
   const {pending,dialog}=requestDialog(action);
   dialog.children[3].children[1].onclick();await pending;
 };
 await acceptDelete(()=>q('.hr-remove').onclick());
 assert.equal(calls[0].path,'/history');assert.equal(calls[0].method,'DELETE');
 assert.deepEqual(Array.from(calls[0].body.videoIds),['1']);
 assert.equal(q('.hr-results').children[0].cls,'hr-group','Failed deletion must retain cards');
 assert.equal(q('.hr-remove').disabled,false,'Failed deletion must retain selection');
 context.interaction=async(path,method,body)=>{calls.push({path,method,body})};
 await acceptDelete(()=>q('.hr-remove').onclick());
 assert.equal(q('.hr-results').children[0].cls,'hr-empty','Successful deletion removes the card');
 assert.equal(q('.hr-batch').hidden,true,'Successful deletion exits batch management');
 q('.hr-exit').onclick();assert.equal(q('.hr-batch').hidden,true);
 await acceptDelete(()=>q('.hr-clear').onclick());assert.equal(calls.at(-1).path,'/history/all');
 assert.equal(calls.at(-1).method,'DELETE');
 assert.ok(!fs.readFileSync('src/main/resources/static/history.js','utf8').includes('hr-restore'));
 console.log('PASS: batch selection, permanent-delete requests, failed-delete retention, clear-all, and no restore entry (mock APIs only)');
});
setImmediate(async () => {
 const offset=elements.length;
 const fixtures=[599,600,1799,1800,3599,3600].map((duration,i)=>({id:String(i+1),title:'Filter '+i,author:'UP',authorId:'2',duration,position:0,viewedAt:'2026-11-30T15:00:00'}));
 const sandbox={...context,interaction:async()=>fixtures,requestAnimationFrame:()=>1};
 vm.runInNewContext(attach+'\n'+fs.readFileSync('src/main/resources/static/history.js','utf8'),sandbox);
 await new Promise(setImmediate);
 const root=elements.slice(offset).find(e=>e.cls==='history-record'),q=s=>root.querySelector(s);
 const count=()=>q('.hr-results').children.filter(g=>g.cls==='hr-group').reduce((sum,g)=>sum+g.children[1].children.length,0);
 const pickLength=value=>q('.hr-duration-options').onclick({target:{closest:()=>({dataset:{length:value}})}});
 assert.equal(count(),6);
 pickLength('short');assert.equal(count(),1);
 pickLength('medium');assert.equal(count(),2);
 pickLength('long');assert.equal(count(),2);
 pickLength('extra');assert.equal(count(),1);
 pickLength('all');assert.equal(count(),6);
 q('.hr-start-date').value='2026-11-30';q('.hr-end-date').value='2026-11-30';q('.hr-start-date').onchange();assert.equal(count(),6,'Custom range includes both endpoints');
 q('.hr-start-date').value='2026-12-01';q('.hr-start-date').onchange();assert.equal(count(),6,'Invalid range must retain previous valid results');
 q('.hr-start-date').value='2026-11-01';q('.hr-end-date').value='2026-11-29';q('.hr-end-date').onchange();assert.equal(count(),0);
 q('.hr-time-options').onclick({target:{closest:()=>({dataset:{range:'all'}})}});assert.equal(count(),6);
 assert.equal(q('.hr-start-date').value,'');
 const markup=fs.readFileSync('src/main/resources/static/history.js','utf8');
 assert.ok(!markup.includes('data-kind='));assert.ok(!markup.includes('<select'));
 console.log('PASS: duration boundaries, inclusive custom dates, invalid-range handling, reset, and video-only filter controls');
});
setImmediate(() => {
 const root=elements.find(e=>e.cls==='history-record'),toggle=root.querySelector('.hr-switch');
 const storage=new Map();context.localStorage.getItem=key=>storage.get(key)??null;context.localStorage.setItem=(key,value)=>storage.set(key,value);
 toggle.onclick();
 let dialog=elements.filter(e=>e.cls==='hr-recording-dialog').at(-1);
 assert.ok(dialog.open);assert.equal(storage.size,0,'Opening confirmation must not disable recording');
 dialog.children[3].children[0].onclick();assert.equal(storage.size,0,'Cancel keeps recording enabled');
 toggle.onclick();dialog=elements.filter(e=>e.cls==='hr-recording-dialog').at(-1);
 dialog.children[3].children[1].onclick();
 assert.equal(storage.get('dd-history-recording-1'),'false');assert.equal(toggle.attributes['aria-checked'],'false');
 assert.equal(context.historyRecordingEnabled('2'),true,'Recording preference is account scoped');
 toggle.onclick();assert.equal(storage.get('dd-history-recording-1'),'true');assert.equal(toggle.attributes['aria-checked'],'true');
 console.log('PASS: recording confirmation, cancellation, account isolation, and re-enable');
});
