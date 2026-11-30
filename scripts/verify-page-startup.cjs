const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('src/main/resources/static/home.js','utf8');
const boot=source.slice(source.indexOf('function startPage()'));
for(const readyState of ['loading','interactive','complete']){
 let calls=0,ready;const context={document:{readyState,addEventListener(name,fn){assert.equal(name,'DOMContentLoaded');ready=fn}},console,init:async()=>{assert.equal(typeof context.interaction,'function');calls++}};
 if(readyState==='complete')context.interaction=()=>{};
 vm.runInNewContext(boot,context);
 if(readyState!=='complete'){assert.equal(calls,0);context.interaction=()=>{};ready();}
 assert.equal(calls,1);
}
console.log('PASS: page startup waits for deferred interaction helpers, including interactive readyState');
