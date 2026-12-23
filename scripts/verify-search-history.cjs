const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

// Offline DOM fixture: wrapping reacts to both available width and hidden items.
let width = 440;
class Element {
  constructor(tag, className = '', text = '') {
    this.tag = tag; this.className = className; this.textContent = text;
    this.children = []; this.attributes = {}; this.listeners = {}; this.hidden = false;
  }
  append(...children) { children.forEach(child => { child.parent = this; this.children.push(child); }); }
  replaceChildren(...children) { this.children = []; this.append(...children); }
  setAttribute(key, value) { this.attributes[key] = value; }
  addEventListener(key, value) { this.listeners[key] = value; }
  focus() {}
  closest() { return form; }
  contains(target) { return target === this || this.children.some(child => child.contains(target)); }
  get offsetTop() {
    let x = 0, y = 0;
    for (const item of this.parent.children) {
      if (item.hidden) continue;
      const size = Math.min(116, item.children[0].textContent.length * 12 + 20);
      if (x && x + size > width) { x = 0; y += 40; }
      if (item === this) return y;
      x += size + 10;
    }
    return 0;
  }
}
const form = new Element('form'), input = new Element('input');
form.append(input);
let rows = Array.from({ length: 50 }, (_, i) => '搜索记录' + i);
const calls = [], events = {};
let resized;
const context = {
  el: () => input,
  node: (...args) => new Element(...args),
  link: (href, text) => Object.assign(new Element('a', '', text), { href }),
  currentAccount: { uid: '1' }, URLSearchParams,
  ResizeObserver: class { constructor(callback) { resized = callback; } observe() {} },
  document: { addEventListener() {} },
  window: { addEventListener(name, callback) { events[name] = callback; } },
  interaction: async (path, method = 'GET', body) => {
    calls.push({ path, method, body });
    if (method === 'DELETE') rows = path.endsWith('/all') ? [] : rows.filter(value => value !== body.value);
    return rows;
  },
};
const source = fs.readFileSync('src/main/resources/static/interactions.js', 'utf8');
vm.runInNewContext(source.slice(source.indexOf('function setupNavSearchHistory()'), source.indexOf('\nfunction recordSearchHistory()')), context);
context.setupNavSearchHistory();
const panel = form.children[1], [header, status, list, more] = panel.children;
const flush = () => new Promise(resolve => setImmediate(resolve));
const visibleRows = () => new Set(list.children.filter(item => !item.hidden).map(item => item.offsetTop)).size;

(async () => {
  input.listeners.focus(); await flush();
  assert.equal(list.children.length, 50);
  assert.equal(visibleRows(), 2, 'Collapsed history uses exactly two rows');
  assert.ok(list.children.some(item => item.hidden));
  assert.equal(more.hidden, false);
  assert.equal(more.type, 'button', 'Expanding must not submit the search form');
  more.onclick();
  assert.equal(list.children.filter(item => !item.hidden).length, 50);
  assert.equal(more.attributes['aria-expanded'], 'true');
  more.onclick(); assert.equal(visibleRows(), 2);
  width = 220; resized();
  assert.equal(visibleRows(), 2, 'Resize must recalculate which records fit');
  more.onclick();
  const first = list.children[0].children[0].textContent;
  await list.children[0].children[1].onclick(); await flush();
  assert.equal(list.children.length, 49);
  assert.equal(list.children.some(item => item.children[0].textContent === first), false);
  assert.equal(list.children.filter(item => !item.hidden).length, 49, 'Deleting preserves expansion');
  input.listeners.click();
  form.listeners.keydown({ key: 'Escape', preventDefault() {} });
  assert.equal(panel.hidden, true);
  input.listeners.focus(); await flush();
  assert.equal(visibleRows(), 2, 'Reopening resets expansion');
  rows = ['一条', '两条']; events.accountchange(); await flush();
  assert.equal(more.hidden, true, 'Short lists do not show an expansion control');
  await header.children[1].onclick(); await flush();
  assert.equal(list.children.length, 0);
  assert.equal(header.children[1].hidden, true);
  assert.equal(status.textContent, '暂无搜索记录');
  assert.ok(calls.some(call => call.path === '/search-history/all' && call.method === 'DELETE'));
  console.log('PASS: two-row history, 50 records, expand/collapse, responsive wrapping, deletion, account change and empty state (offline).');
})().catch(error => { console.error(error); process.exitCode = 1; });
