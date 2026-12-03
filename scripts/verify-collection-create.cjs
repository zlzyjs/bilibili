const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const source = fs.readFileSync('src/main/resources/static/studio.js','utf8');
class Element {
  constructor(tag,cls,text) { Object.assign(this,{tag,cls,text,children:[],value:''}); this.classList={add(){}}; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children=children; }
  querySelector(selector) { return flatten(this).find(n=>n.cls===selector.slice(1)); }
  setAttribute() {}
  addEventListener() {}
  focus() {}
  get elements() { return flatten(this).filter(n=>['input','textarea','button'].includes(n.tag)); }
}
const flatten = n => [n,...n.children.flatMap(flatten)];
const node=(tag,cls,text)=>new Element(tag,cls,text);
const group=(cls,...children)=>{const n=node('div',cls);n.append(...children);return n;};
let writes=[], uploads=0, destinations=[], revoked=[];
const c={node,group,panel:(...children)=>group('panel',...children),account:{level:'Lv2'},
  action:(text,onclick)=>Object.assign(node('button','',text),{onclick}),
  link:(href,text,cls)=>Object.assign(node('a',cls,text),{href}),collectionApi:'/api/interactions/me/collections',
  URL:{createObjectURL:()=> 'blob:preview',revokeObjectURL:url=>revoked.push(url)},
  Image:class {constructor(){this.naturalWidth=960;this.naturalHeight=540;}set src(v){this.onload();}},
  FormData:class {append(){}},encodeURIComponent,
  fanMutation:async(path,method,body)=>{writes.push({path,method,body});return method==='POST'?{id:'42'}:null;},
  api:async path=>{if(path==='/api/auth/csrf')return {token:'test'};if(path.startsWith('/collections/'))return {items:[],total:0};uploads++;if(uploads===1)throw Error('upload failed');},
  navigateStudio:async path=>destinations.push(path)
};
vm.createContext(c);
vm.runInContext(source.slice(source.indexOf('function createStudioCollectionPage('),source.indexOf('function deleteStudioCollection(')),c);
(async()=>{
  const [root]=c.createStudioCollectionPage(), all=flatten(root);
  const form=all.find(n=>n.tag==='form'), title=all.find(n=>n.id==='collection-create-title');
  const description=all.find(n=>n.tag==='textarea'), cover=all.find(n=>n.type==='file');
  assert.equal(title.maxLength,50);assert.equal(description.maxLength,200);
  title.value='sample';title.oninput();assert(all.some(n=>n.textContent==='6/50'));
  await form.onsubmit({preventDefault(){}});assert.equal(writes.length,0,'cover is required');
  cover.files=[{type:'image/png',size:100}];cover.onchange();
  assert.equal(all.find(n=>n.tag==='img').src,'blob:preview');
  await form.onsubmit({preventDefault(){}});
  assert.equal(writes[0].method,'POST');assert.equal(destinations.length,0,'failed cover upload stays on form');
  await form.onsubmit({preventDefault(){}});
  assert.equal(writes[1].method,'PUT');assert(writes[1].path.endsWith('/42'),'retry reuses the created collection');
  assert.equal(destinations[0],'/studio/collections');
  assert.equal(form.elements.some(n=>n.disabled),false);
  const [editor]=c.createStudioCollectionPage({id:'90',title:'existing',description:'saved description',coverUrl:'/api/collections/90/cover',videos:0});
  await new Promise(resolve=>setImmediate(resolve));
  const editNodes=flatten(editor),editForm=editNodes.find(n=>n.tag==='form');
  assert.equal(editNodes.find(n=>n.id==='collection-create-title').value,'existing');
  assert.equal(editNodes.find(n=>n.tag==='textarea').value,'saved description');
  assert.equal(editNodes.find(n=>n.tag==='img').src,'/api/collections/90/cover');
  const previousUploads=uploads;
  await editForm.onsubmit({preventDefault(){}});
  assert.equal(writes.at(-1).method,'PUT');assert(writes.at(-1).path.endsWith('/90'));
  assert.equal(uploads,previousUploads,'unchanged edit cover is not uploaded again');
  console.log('PASS: counters, required cover, preview, failed-upload retry without duplicate creation, and return navigation (mock APIs)');
})().catch(error=>{console.error(error);process.exitCode=1;});
