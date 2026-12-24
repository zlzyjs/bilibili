// Offline browser logic checks with mock DOM and APIs. No database changes.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const source = fs.readFileSync('src/main/resources/static/admin.js', 'utf8').replaceAll('\r\n', '\n');
const statistics = fs.readFileSync('src/main/resources/static/admin-statistics.js', 'utf8').replaceAll('\r\n', '\n');
class Element {
  constructor(tag, text = '') { Object.assign(this, { tag, textContent: text, children: [], dataset: {}, value: '', hidden: false, disabled: false }); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  insertBefore(child, before) { this.children.splice(Math.max(0, this.children.indexOf(before)), 0, child); }
  setAttribute() {}
  closest() { return null; }
}
const node = (tag, text) => new Element(tag, text);
const state = node('select'), form = node('form'); form.append(state);
const requests = [], people = [{ value: '303', label: '乙' }, { value: '101', label: '周' }, { value: '202', label: '乙' }, { value: '404', label: '安' }];
const workspace = new Map([['videos', {}], ['report-comments', {}], ['statistics', {}]]);
const location = { href: 'http://localhost/admin/videos?state=1' };
let loads = 0;
const c = vm.createContext({
  window: {},
  node, account: { UID: '101', IsSuperAdmin: 1 }, section: 'videos', sequence: 1, page: 4, workspace,
  reportSubjects: { 'report-comments': '评论', 'report-users': '用户' }, URL, URLSearchParams, location,
  Option: class { constructor(text, value) { this.text = text; this.value = value; } },
  $: id => id === 'admin-search' ? form : id === 'admin-state' ? state : form.children.find(child => child.id === id),
  api: async path => { requests.push(path); return people; }, load: () => { loads++; },
  history: { state: {}, replaceState(_state, _unused, path) { if (path) location.href = new URL(path, location.href).href; } },
  button: (text, onclick) => Object.assign(node('button', text), { onclick }),
  reportDecision: item => node('article', item.HandlerUID), reportEvidence: item => node('article', item.ReportID)
});
vm.runInContext(source.slice(source.indexOf('  let personnelRequest;'), source.indexOf('  function node(')), c);

(async () => {
  await c.setupPersonnelFilter({}, 1);
  const control = c.$('admin-personnel');
  assert.equal(control.hidden, false); assert.equal(control.children[0].text, '全部管理员');
  assert.equal(control.children.length, 5);
  assert.deepEqual(control.children.map(option=>option.value), ['', '101', '404', '202', '303'], 'Pin self first, then sort other names by pinyin with stable UID ordering');
  assert(control.children[3].text.includes('UID 202') && control.children[4].text.includes('UID 303'), 'Duplicate names must remain distinguishable');
  control.value = '202'; control.onchange();
  assert.equal(c.page, 1); assert.equal(loads, 1);
  assert.equal(workspace.get('videos').personnel, '202');
  assert.equal(new URL(location.href).searchParams.get('operator'), '202');
  await c.setupPersonnelFilter({}, 1); assert.equal(control.value, '202');
  assert.equal(requests.length, 1, 'Personnel options should be cached within the session');
  c.section = 'report-comments';
  await c.setupPersonnelFilter({ personnel: '303' }, 1); assert.equal(control.value, '303');
  await c.setupPersonnelFilter({ personnel: '999' }, 1); assert.equal(control.value, '999', 'A saved historical UID must remain selectable');
  c.savePersonnel(''); assert.equal(new URL(location.href).searchParams.has('operator'), false);

  control.value = '202';
  c.api = async path => { requests.push(path); return { rows: [], hasMore: !path.includes('page=2') }; };
  vm.runInContext(source.slice(source.indexOf('  function reportHistory('), source.indexOf('  function details(')), c);
  const list = c.reportHistory({ TargetID: '42' }, '', 'history');
  await new Promise(resolve => setImmediate(resolve));
  assert(requests.at(-1).includes('decisions/42?page=1&operator=202'));
  const nav = list.children.find(child => child.tag === 'nav');
  await nav.children.find(child => child.tag === 'button' && child.textContent === '下一页').onclick();
  assert(requests.at(-1).includes('page=2&operator=202'), 'Report history pagination must retain the selected person');

  c.account.IsSuperAdmin = 0;
  await c.setupPersonnelFilter({}, 1); assert.equal(control.hidden, true); assert.equal(control.disabled, true);
  assert.equal(c.selectedPersonnel(), '');
  c.account.IsSuperAdmin = 1; c.section = 'users';
  await c.setupPersonnelFilter({}, 1); assert.equal(control.hidden, true, 'Do not add administrator filters to ordinary user queries');

  const calls = [];
  const stats = vm.createContext({
    refresh: { disabled: false }, start: { value: '2026-12-01' }, end: { value: '2026-12-02' }, group: { value: 'day' },
    form: { reportValidity: () => true, elements: [] }, presets: { children: [] }, overview: { setAttribute() {} },
    status: { dataset: {} }, lastSuccess: '', personnel: { enabled: true }, operator: { value: '202' },
    api: async path => { calls.push(path); return {}; }, grid: { isConnected: false }, URLSearchParams,
    liveRefresh: { disabled: false }, liveStatus: {}, lastLive: '', reportPanel: { body: {} }
  });
  vm.runInContext(statistics.slice(statistics.indexOf('    async function load() {'), statistics.indexOf('    form.onsubmit = event')), stats);
  vm.runInContext(statistics.slice(statistics.indexOf('    async function loadLive() {'), statistics.indexOf('    const timer = setInterval(')), stats);
  await stats.load();
  assert.equal(new URL('http://localhost/' + calls.at(-1)).searchParams.get('operator'), '202');
  await stats.loadLive(); assert.equal(calls.at(-1), 'statistics/live?operator=202');
  stats.operator.value = ''; await stats.load(); await stats.loadLive();
  assert.equal(calls.at(-1), 'statistics/live', 'All administrators must remove the ownership filter');
  stats.personnel.enabled = false; stats.operator.value = '202'; await stats.load();
  assert.equal(new URL('http://localhost/' + calls.at(-1)).searchParams.has('operator'), false);
  console.log('PASS: super-only dropdown, all/specific/historical administrators, duplicate names, pagination, saved state, report history, and dashboard/live request scopes (mock APIs).');
})().catch(error => { console.error(error); process.exitCode = 1; });
