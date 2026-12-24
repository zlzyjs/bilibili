const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const source = fs.readFileSync('src/main/resources/static/studio.js', 'utf8');
const listSource = source.slice(source.indexOf('async function videos()'), source.indexOf('let studioCollectionSort'));
const labelSource = source.slice(source.indexOf('function manuscriptStateLabel('), source.indexOf('const overviewMetrics'));

async function check(state, expectedLabel) {
  const elements = [], timers = [];
  const node = (tag, cls, text) => {
    const element = { tag, cls, text, children: [], classList: { add() {} },
      append(...children) { this.children.push(...children); }, replaceChildren(...children) { this.children = children; },
      setAttribute() {}, addEventListener() {}, get childElementCount() { return this.children.length; },
      get firstChild() { return this.children[0]; }
    };
    elements.push(element);
    return element;
  };
  const group = (cls, ...children) => { const element = node('div', cls); element.append(...children); return element; };
  const existing = { id: '42', title: 'video', state: state === 'removed' ? 'removed' : 'pending', publicationState: state === 'removed' ? 'removed' : 'draft', visibility: 'public', metrics: {} };
  const persisted = ['submitted', 'removed'].includes(state);
  const tasks = persisted ? [] : [{ token: 'task', title: 'video', state, editId: '', visibility: 'public', hasCover: false }];
  const context = {
    node, group, panel: (...children) => group('panel', ...children),
    svg: tag => node(tag),
    action: (text, handler) => Object.assign(node('button', '', text), { onclick: handler }),
    link: (href, text) => Object.assign(node('a', '', text), { href }), studioCover: () => group('cover'),
    manuscriptCollectionMode: false, videoQuery: { state: 'pending', q: '', sort: 'latest', page: 0 },
    savedUploadDrafts: () => [],
    account: { level: 'Lv2' }, URLSearchParams, Set, Math, Object, overviewMetrics: {},
    states: { all: '全部稿件', pending: '进行中', removed: '已下架' }, iso: value => value,
    setTimeout: callback => { timers.push(callback); return 1; }, clearTimeout() {},
    api: async path => path === '/upload/submissions' ? tasks : {
      items: persisted ? [existing] : [], counts: { pending: persisted ? 1 : 0 }, total: persisted ? 1 : 0
    }
  };
  vm.createContext(context);
  vm.runInContext(labelSource + '\n' + listSource, context);
  const rendered = await context.videos();
  assert(elements.some(element => element.cls === 'manuscript-state' && element.text === expectedLabel));
  assert(elements.some(element => element.tag === 'button' && element.text === '进行中 1'));
  assert.equal(timers.length, state === 'processing' ? 1 : 0);
  assert(!elements.some(element => element.tag === 'button' && element.text === '查询进度'));
  const flatten = element => [element, ...(element.children || []).flatMap(flatten)];
  const visible = rendered.flatMap(flatten);
  const edit = visible.find(element => element.tag === 'button' && element.text === '编辑');
  if (state !== 'failed') assert.equal(edit, undefined, 'Removed, processing and pending videos must not expose editing');
  if (state === 'removed' || state === 'submitted') {
    assert.equal(edit, undefined, 'Removed and pending videos must not expose editing');
    const tools = visible.find(element => element.cls === 'studio-tools' && element.children.some(child => child.title === '删除视频'));
    assert(tools);
    assert.equal(tools.children.length, 1, 'Removed and pending videos must only expose deletion');
    assert.equal(tools.children[0].title, '删除视频');
    assert.equal(tools.children[0].disabled, false);
  } else if (state === 'failed') {
    assert(edit);
    assert.equal(edit.disabled, state === 'processing');
  }
}
(async () => {
  await check('processing', '正在提交审核');
  await check('submitted', '投稿等待审核');
  await check('failed', '提交失败');
  await check('removed', '已下架');
  console.log('Submission list checks passed: processing badge, audit handoff, failure retry and counts.');
})().catch(error => { console.error(error); process.exitCode = 1; });
