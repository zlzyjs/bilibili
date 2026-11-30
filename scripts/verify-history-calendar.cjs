const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
class E {
 constructor(tag,cls,text){this.tag=tag;this.className=cls||'';this.textContent=text;this.children=[];this.dataset={};this.value='';this.attrs={};this.classes=new Set();this.classList={toggle:(name,value)=>{value?this.classes.add(name):this.classes.delete(name)}};}
 append(...children){for(const child of children){child.parent=this;this.children.push(child)}}
 replaceChildren(...children){this.children=[];this.append(...children)}
 setAttribute(k,v){this.attrs[k]=v} addEventListener(k,fn){(this.listeners??={})[k]=fn} focus(){}
 contains(target){return this===target||this.children.some(child=>child.contains(target))}
 querySelectorAll(){return this.children.flatMap(child=>[...(child.dataset.date?[child]:[]),...child.querySelectorAll()])}
}
const fields=new Map();for(const s of ['.hr-date-range','.hr-start-date','.hr-end-date','.hr-start-trigger','.hr-end-trigger'])fields.set(s,new E());
const root={querySelector:s=>fields.get(s)},events={};let commits=0;
const RealDate=Date;class FixedDate extends RealDate{constructor(...args){super(...(args.length?args:['2026-11-30T09:00:00Z']))}}
const context={node:(...args)=>new E(...args),Date:FixedDate,Intl,document:{addEventListener:(name,fn)=>events[name]=fn}};
vm.runInNewContext(fs.readFileSync('src/main/resources/static/history-calendar.js','utf8'),context);
const picker=context.setupHistoryDatePicker(root,()=>commits++),wrap=fields.get('.hr-date-range'),start=fields.get('.hr-start-date'),end=fields.get('.hr-end-date');
const menu=wrap.children[0],header=menu.children[0],body=menu.children[1];
const open=index=>fields.get(index?'.hr-end-trigger':'.hr-start-trigger').onclick();
const date=key=>body.querySelectorAll().find(b=>b.dataset.date===key);
open(0);assert.equal(menu.hidden,false);assert.equal(body.children[0].children.length,7);
date('2026-11-10').onclick();assert.equal(commits,0);assert.equal(menu.hidden,false);
date('2026-11-20').onmouseenter();assert.ok(date('2026-11-15').classes.has('in-range'));
date('2026-11-20').onclick();assert.equal(start.value,'2026-11-10');assert.equal(end.value,'2026-11-20');assert.equal(commits,1);assert.equal(menu.hidden,true);
open(0);assert.equal(date('2026-11-21').disabled,true);date('2026-11-05').onclick();assert.equal(start.value,'2026-11-05');
open(1);assert.equal(date('2026-11-04').disabled,true);assert.equal(date('2026-12-01').disabled,true);
header.children[0].onclick();assert.ok(body.className.includes('hr-calendar-options'));assert.equal(body.children.length,18);
header.children[1].onclick();assert.equal(body.children.length,12);assert.equal(body.children[11].disabled,true);
body.children[9].onclick();assert.equal(header.children[1].textContent,'10月');
header.children[3].onclick();assert.equal(header.children[1].textContent,'11月');
wrap.listeners.keydown({key:'Escape',stopPropagation(){}});assert.equal(menu.hidden,true);
start.value='';end.value='';picker.reset();open(0);date('2026-11-10').onclick();events.pointerdown({target:new E()});assert.equal(start.value,'');assert.equal(end.value,'');assert.equal(menu.hidden,true);
console.log('PASS: two-click date range, hover preview, endpoint constraints, future dates, year/month panels, today navigation, Escape, and outside cancellation');
