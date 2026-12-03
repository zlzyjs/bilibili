const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const source = fs.readFileSync('src/main/resources/static/studio.js', 'utf8');
class Element {
  constructor(tag, cls, text) { Object.assign(this, {tag, cls, text, children: [], isConnected: true}); this.classList = {add() {}}; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  setAttribute(key, value) { this[key] = value; }
  addEventListener() {}
  querySelectorAll() { return flatten(this).filter(n => n.tag === 'input' && n.type === 'checkbox'); }
  showModal() {}
  close() { this.closed = true; }
  remove() {}
}
const node = (tag, cls, text) => new Element(tag, cls, text);
const group = (cls, ...children) => { const result = node('div', cls); result.append(...children); return result; };
function flatten(root) { return [root, ...root.children.flatMap(n => n instanceof Element ? flatten(n) : [])]; }
let dialog, mutations = [], requests = [];
const c = {
  node, group, Map, URLSearchParams, setTimeout, clearTimeout, encodeURIComponent,
  number: new Intl.NumberFormat('en'), collectionApi: '/api/interactions/me/collections',
  action: (text, onclick) => Object.assign(node('button', '', text), {onclick}),
  link: (href, text, cls) => Object.assign(node('a', cls, text), {href}),
  collectionDialog() { dialog = node('dialog'); return {dialog, error: node('p'), close: node('button')}; },
  api: async path => {
    requests.push(path);
    const page = new URL(path, 'http://local').searchParams.get('page');
    return {items: [{id: page === '1' ? '22' : '11', title: page === '1' ? 'second' : 'first', plays: 12, danmaku: 3}], hasMore: page !== '1'};
  },
  fanMutation: async (...args) => { mutations.push(args); },
  refresh: async () => {}, studioCollections() {}
};
vm.createContext(c);
vm.runInContext(source.slice(source.indexOf('function pickStudioCollectionVideos('), source.indexOf('function editVideo(')), c);
const settle = () => new Promise(resolve => setImmediate(resolve));
const byClass = cls => flatten(dialog).find(n => n.cls === cls);
(async () => {
  c.pickStudioCollectionVideos({id: '7', title: 'collection', videos: 1});
  await settle();
  assert.equal(mutations.length, 0);
  const choose = () => { const box = byClass('studio-episode-candidates').querySelectorAll()[0]; box.checked = true; box.onchange(); };
  choose();
  const pagination = byClass('studio-episode-pagination');
  pagination.children[2].onclick(); await settle(); choose();
  assert.equal(byClass('studio-episode-selected').children.length, 2, 'selection persists across pages');
  const footer = byClass('studio-episode-footer');
  footer.children[1].onclick();
  const summary = byClass('studio-episode-confirm');
  assert.equal(mutations.length, 0, 'next step does not save');
  await summary.children.at(-1).children.at(-1).onclick();
  assert.equal(mutations.length, 1);
  assert.equal(mutations[0][0], '/api/interactions/me/collections/7/videos');
  assert.deepEqual(Array.from(mutations[0][2].videoIds), ['11','22']);
  assert.equal(dialog.closed, true);
  c.pickStudioCollectionVideos({id: '8', title: 'other', videos: 0}); await settle(); choose();
  byClass('studio-episode-selected').children[0].children[1].onclick();
  assert.equal(byClass('studio-episode-footer').children[1].disabled, true, 'removing selection disables next step');
  const search = byClass('studio-episode-search'); search.children[1].value = '22';
  search.onsubmit({preventDefault() {}}); await settle();
  assert(requests.at(-1).includes('q=22'));
  console.log('PASS: pagination, persistent selection, removal, ID search, and explicit confirmation (mock APIs only)');
})().catch(error => { console.error(error); process.exitCode = 1; });
