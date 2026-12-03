const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('src/main/resources/static/space-favorites.js','utf8');
class Element {
  constructor(tag,cls,text){Object.assign(this,{tag,cls,text,children:[],listeners:{},value:''});this.classList={add(){}};}
  append(...items){this.children.push(...items);}
  addEventListener(event,fn){this.listeners[event]=fn;}
  setAttribute(){} focus(){} closest(){return dialog;} querySelector(){return closeButton;}
}
const node=(...args)=>new Element(...args),dialog=node('dialog'),closeButton=node('button');
const flatten=n=>[n,...n.children.flatMap(flatten)];
let body,calls=[],savedCalls=0,uploads=0,closed=false;
const c={node,currentAccount:{uid:'10001'},URL:{createObjectURL:()=> 'blob:test',revokeObjectURL(){}},
  FormData:class{append(key,value){this[key]=value;}},encodeURIComponent,
  interactionPanel:(title,build)=>{body=node('div');build(body,node('p'),()=>{closed=true;});},
  interaction:async(path,method,data)=>{calls.push({path,method,data});if(data instanceof c.FormData){if(++uploads===1)throw Error('upload failed');return;}return method==='POST'?{id:'77'}:{};}
};
vm.createContext(c);
vm.runInContext(source.slice(source.indexOf('function showSpaceFavoriteFolderEditor('),source.indexOf('function showSpaceFavoriteCopy(')),c);
(async()=>{
 c.showSpaceFavoriteFolderEditor(null,()=>{savedCalls++;});
 const all=flatten(body),form=all.find(n=>n.tag==='form'),name=all.find(n=>n.tag==='input'&&!n.type),file=all.find(n=>n.type==='file');
 name.value='folder';file.files=[{type:'image/png',size:1024}];file.onchange();
 assert.equal(all.find(n=>n.tag==='img').src,'blob:test');
 await form.listeners.submit({preventDefault(){}});assert.equal(closed,false);assert.equal(savedCalls,0);
 await form.listeners.submit({preventDefault(){}});assert.equal(closed,true);assert.equal(savedCalls,1);
 assert.equal(calls[0].method,'POST');assert.equal(calls[2].method,'PUT');
 assert.equal(calls[3].path,'/me/folders/77/cover');assert.equal(calls[3].data.image,file.files[0]);
 console.log('PASS: favourite cover preview, multipart upload and retry reuse the saved folder (mock APIs only)');
})().catch(e=>{console.error(e);process.exitCode=1;});
