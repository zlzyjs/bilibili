const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const source = fs.readFileSync('src/main/resources/static/studio.js', 'utf8');
const dialogSource = source.slice(source.indexOf('function confirmDeleteVideo('), source.indexOf('let fanPage'));

async function scenario(fail = false) {
  const elements = [], requests = [], timers = [];
  let closed = false, refreshed = false;
  const node = (tag, cls, text) => {
    const element = { tag, cls, textContent: text, children: [], classList: { add() {} },
      setAttribute() {}, addEventListener() {}, append(...children) { this.children.push(...children); }, focus() {}, remove() {} };
    elements.push(element);
    return element;
  };
  const heading = node('h2');
  const error = node('p');
  const close = node('button');
  const dialog = Object.assign(node('dialog'), { querySelector: () => heading, close() { closed = true; }, showModal() {} });
  const group = (cls, ...children) => { const element = node('div', cls); element.append(...children); return element; };
  const context = { node, group, collectionDialog: () => ({ dialog, error, close }),
    action: (text, handler) => Object.assign(node('button', '', text), { onclick: handler }),
    document: { body: { append() {} } }, setTimeout(callback) { timers.push(callback); },
    fanMutation: async (path, method) => { requests.push({ path, method }); if (fail) throw new Error('delete failed'); } };
  vm.createContext(context);
  vm.runInContext(dialogSource, context);
  context.confirmDeleteVideo({ id: '42', title: 'my-video' }, async () => { refreshed = true; });
  const confirm = elements.find(element => element.textContent === '确定');
  assert(elements.some(element => element.textContent?.includes('无法恢复')));
  await confirm.onclick();
  assert.equal(requests.length, 0);
  assert.equal(confirm.textContent, '确认删除');
  await confirm.onclick();
  assert.equal(requests.length, 0);
  timers.shift()();
  await confirm.onclick();
  assert.deepEqual(requests, [{ path: '/videos/42', method: 'DELETE' }]);
  assert.equal(closed, !fail);
  assert.equal(refreshed, !fail);
  assert.equal(elements.some(element => element.textContent === '删除成功'), !fail);
  if (fail) assert.equal(error.textContent, 'delete failed');
}
(async () => {
  await scenario();
  await scenario(true);
  console.log('Video delete UI checks passed: two confirmations, irreversible warning, success, refresh and failure handling.');
})().catch(error => { console.error(error); process.exitCode = 1; });
