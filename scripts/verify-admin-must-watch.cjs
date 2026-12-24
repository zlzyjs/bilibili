// Offline video-query/editor checks. All API calls are mocks.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const source = fs.readFileSync('src/main/resources/static/admin.js', 'utf8').replaceAll('\r\n', '\n');
class Element {
  constructor(tag, text, cls) { Object.assign(this, { tag, textContent: text || '', className: cls || '', children: [], value: '', disabled: false }); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  setAttribute() {}
  after() {}
  focus() {}
  close() { this.closed = true; }
}
const node = (tag, text, cls) => new Element(tag, text, cls);
const flatten = root => [root, ...root.children.flatMap(flatten)];
const elements = new Map(['admin-content', 'admin-pagination', 'admin-editor', 'admin-save', 'admin-cancel', 'admin-close', 'admin-editor-error', 'admin-dialog'].map(id => [id, node('div')]));
elements.get('admin-save').textContent = '保存';
const rows = [
  { VideoID: '90001', VideoTitle: '可入选视频', VideoStatus: 'published', VisibleStatus: 'public', MustWatch: false },
  { VideoID: '10003', VideoTitle: '已入选视频', VideoStatus: 'published', VisibleStatus: 'public', MustWatch: true, MustWatchReason: '原推荐标签' },
  { VideoID: '10004', VideoTitle: '已下架视频', VideoStatus: 'removed', VisibleStatus: 'private', MustWatch: true, MustWatchReason: '可移出' }
];
const calls = [], notices = [], opened = [], inputs = [];
let loads = 0;
const c = vm.createContext({
  section: 'video-list', account: { IsSuperAdmin: 1, permissionIds: [240, 241] }, rows, page: 1, total: 3, loading: false,
  columns: { 'video-list': ['VideoTitle', 'UploaderName', 'CategoryTitle', 'UploadTime', 'VideoStatus', 'RemovalReason'] },
  labels: { MustWatch: '入站必刷' }, reportSubjects: {}, editFields: {},
  mustWatchData: { revision: 'v1' }, pending: null, node,
  $: id => elements.get(id),
  renderPagination() {}, reportUnit: () => '', can: () => false,
  format: (_key, value) => value == null ? '—' : String(value),
  recordName: row => node('span', row.VideoTitle), identity: text => node('span', text), badge: (_key, value) => node('span', value),
  button: (text, onclick, cls) => Object.assign(node('button', text, cls), { onclick }),
  open: (...args) => { opened.push(args); inputs.length = 0; elements.get('admin-dialog').closed = false; },
  context() {}, field: (name, value) => { const input = Object.assign(node('input'), { name, value }); inputs.push(input); return input; },
  FormData: class extends Map { constructor() { super(inputs.map(input => [input.name, input.value])); } },
  api: async (path, data, method) => { calls.push({ path, data, method }); return {}; },
  load: async () => { loads++; }, notice: (text, tone) => notices.push({ text, tone })
});
const guard = source.indexOf('  const canManageMustWatch=');
vm.runInContext(source.slice(guard, source.indexOf(';', guard) + 1), c);
vm.runInContext(source.slice(source.indexOf('  function render(){'), source.indexOf('  function id(')), c);
vm.runInContext(source.slice(source.indexOf('  function editMustWatch('), source.indexOf('  function renderCategories(')), c);
vm.runInContext(source.slice(source.indexOf("  $('admin-editor').onsubmit=async"), source.indexOf("  $('admin-dialog').addEventListener('cancel'")), c);

(async () => {
  c.render();
  let all = flatten(elements.get('admin-content'));
  assert(all.some(node => node.tag === 'th' && node.textContent === '入站必刷'));
  assert.equal(all.filter(node => node.className === 'admin-must-watch-tag').length, 2);
  const actions = all.filter(node => node.className === 'row-actions');
  assert.equal(actions[0].children[0].textContent, '设为入站必刷');
  assert.equal(actions[1].children[0].textContent, '编辑推荐标签');
  assert.equal(actions[2].children[0].disabled, true, 'Private/removed videos cannot be selected');
  assert.equal(actions[2].children[1].textContent, '移出必刷');
  assert.equal(actions[2].children[1].disabled, false, 'Ineligible videos must still be removable');
  c.account.IsSuperAdmin = 0; c.render();
  all = flatten(elements.get('admin-content'));
  assert(!all.some(node => node.tag === 'button' || node.className === 'admin-must-watch-tag'), 'Ordinary users must not see controls even with a forged action ID');
  c.editMustWatch(rows[0]); assert.equal(opened.length, 0);
  c.account.IsSuperAdmin = 1;
  c.editMustWatch(rows[0]);
  assert.equal(c.pending.id, '90001'); assert.equal(c.pending.revision, 'v1');
  assert.equal(inputs[0].maxLength, 50); assert.equal(opened.at(-1)[1], '加入入站必刷');
  inputs[0].value = '新的推荐标签';
  await elements.get('admin-editor').onsubmit({ preventDefault() {}, currentTarget: {} });
  assert.equal(calls[0].path, 'video-list/90001/must-watch'); assert.equal(calls[0].method, 'PUT');
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0].data)), { selected: true, reason: '新的推荐标签', revision: 'v1' });
  assert.equal(loads, 1); assert.equal(elements.get('admin-dialog').closed, true); assert.equal(notices.at(-1).tone, 'success');
  c.editMustWatch(rows[1]); assert.equal(inputs[0].value, '原推荐标签');
  c.api = async () => { throw Object.assign(Error('配置已更新，请刷新后重试'), { status: 409 }); };
  await elements.get('admin-editor').onsubmit({ preventDefault() {}, currentTarget: {} });
  assert.equal(elements.get('admin-dialog').closed, false, 'Failed saves must retain the editable form');
  assert.equal(inputs[0].value, '原推荐标签'); assert(elements.get('admin-editor-error').textContent.includes('配置已更新'));
  assert.equal(elements.get('admin-save').disabled, false); assert.equal(elements.get('admin-close').disabled, false);
  c.api = async (path, data, method) => { calls.push({ path, data, method }); return {}; };
  c.editMustWatch(rows[2], true); assert.equal(inputs.length, 0);
  await elements.get('admin-editor').onsubmit({ preventDefault() {}, currentTarget: {} });
  assert.equal(calls.at(-1).data.selected, false); assert.equal(calls.at(-1).data.reason, '');
  console.log('PASS: super-only video-query controls, label preview, eligible-video selection, editing, removal, request versions, errors and retained form state (mock APIs).');
})().catch(error => { console.error(error); process.exitCode = 1; });
