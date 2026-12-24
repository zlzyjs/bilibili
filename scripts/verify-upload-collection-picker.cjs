// Offline UI regression checks with mock DOM and APIs. No stored data is changed.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const uploadSource = fs.readFileSync('src/main/resources/static/studio-upload.js', 'utf8');
const studioSource = fs.readFileSync('src/main/resources/static/studio.js', 'utf8');

function setup(items = [{ id: '7', title: '已有合集' }]) {
  const listeners = new Map(), writes = [], timers = [];
  const document = { activeElement: null,
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); }
  };
  const flatten = root => [root, ...root.children.flatMap(flatten)];
  class Element {
    constructor(tag, className = '', text = '') {
      Object.assign(this, { tag, className, textContent: text, children: [], attributes: {}, dataset: {}, value: '', hidden: false, disabled: false, events: new Map() });
      this.classList = {
        add: (...names) => { this.className = [...new Set([...this.className.split(' '), ...names])].join(' '); },
        toggle: (name, force) => {
          const classes = new Set(this.className.split(' '));
          if (force) classes.add(name); else classes.delete(name);
          this.className = [...classes].join(' ');
        }
      };
    }
    append(...nodes) { for (const node of nodes) { node.parent = this; this.children.push(node); } }
    setAttribute(name, value) { this.attributes[name] = value; }
    querySelectorAll(selector) {
      return flatten(this).slice(1).filter(node => selector === '[role="option"]'
        ? node.attributes.role === 'option' : selector === '[aria-selected="true"]' && node.attributes['aria-selected'] === 'true');
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    addEventListener(type, fn, options) { if (!this.events.has(type)) this.events.set(type, []); this.events.get(type).push({ fn, once: options?.once }); }
    removeEventListener(type, fn) { this.events.set(type, (this.events.get(type) || []).filter(item => item.fn !== fn)); }
    dispatchEvent(event) {
      event.target ||= this;
      for (const { fn, once } of [...(this.events.get(event.type) || [])]) { fn(event); if (once) this.removeEventListener(event.type, fn); }
      if (event.bubbles) this.parent?.dispatchEvent(event);
      return !event.prevented;
    }
    contains(node) { return flatten(this).includes(node); }
    focus() { document.activeElement = this; }
    click() { if (!this.disabled) return this.onclick?.(); }
    showModal() { this.open = true; }
    close() { this.open = false; this.dispatchEvent({ type: 'close' }); }
    remove() { if (this.parent) this.parent.children = this.parent.children.filter(node => node !== this); this.parent = null; }
    get firstChild() { return this.children[0]; }
  }
  const node = (tag, cls, text) => new Element(tag, cls, text);
  const group = (cls, ...nodes) => { const result = node('div', cls); result.append(...nodes); return result; };
  document.body = node('body');
  const context = vm.createContext({
    document, node, group,
    action: (text, onclick, primary) => Object.assign(node('button', primary ? 'studio-btn studio-primary' : 'studio-btn', text), { onclick, type: 'button' }),
    Event: class { constructor(type, options) { this.type = type; this.bubbles = options?.bubbles; } },
    setTimeout: callback => { timers.push(callback); return timers.length; }, clearTimeout() {},
    fanMutation: async (path, method, body) => { writes.push({ path, method, body }); return { id: '9', title: body.title }; }
  });
  vm.runInContext(studioSource.slice(studioSource.indexOf('function collectionDialog('), studioSource.indexOf('function editStudioCollection(')), context);
  vm.runInContext(uploadSource.slice(uploadSource.indexOf('function uploadCollectionPicker('), uploadSource.indexOf('async function uploadVideo(')), context);
  const collection = node('select');
  const root = context.uploadCollectionPicker(collection, items);
  document.body.append(root.element);
  const trigger = flatten(root.element).find(node => node.id === 'upload-collection-trigger');
  const menu = flatten(root.element).find(node => node.id === 'upload-collection-options');
  const clear = flatten(root.element).find(node => node.attributes['aria-label'] === '清除所选合集');
  const findDialog = () => document.body.children.find(node => node.tag === 'dialog');
  const openCreate = () => {
    trigger.click(); menu.firstChild.click();
    const dialog = findDialog(), all = flatten(dialog);
    return { dialog, form: all.find(node => node.tag === 'form'), title: all.find(node => node.tag === 'input'),
      create: all.find(node => node.textContent === '创建并加入'), cancel: all.find(node => node.textContent === '取消'),
      error: all.find(node => node.className === 'studio-collection-error') };
  };
  const submit = modal => modal.form.onsubmit({ preventDefault() {} });
  return { root, collection, context, document, trigger, menu, clear, writes, timers, flatten, openCreate, submit, listeners, findDialog };
}

(async () => {
  let test = setup();
  let changes = 0;
  test.root.element.addEventListener('change', () => changes++);
  assert.equal(test.trigger.textContent, '请选择合集'); assert.equal(test.clear.hidden, true);
  test.trigger.click(); assert.equal(test.menu.hidden, false);
  test.menu.children[1].click();
  assert.equal(test.collection.value, '7'); assert.equal(test.trigger.textContent, '已有合集'); assert.equal(test.clear.hidden, false);
  test.clear.click();
  assert.equal(test.collection.value, ''); assert.equal(test.trigger.textContent, '请选择合集'); assert.equal(test.clear.hidden, true);
  assert.equal(changes, 2, 'Select and clear must emit bubbling changes for draft persistence');
  test.trigger.click();
  for (const callback of test.listeners.get('click')) callback({ target: test.document.body });
  assert.equal(test.menu.hidden, true, 'Outside clicks must close the menu');
  const picker = test.root.element.firstChild;
  const key = value => picker.dispatchEvent({ type: 'keydown', key: value, preventDefault() {}, stopPropagation() {} });
  key('ArrowDown'); assert.equal(test.menu.hidden, false);
  assert.equal(test.document.activeElement, test.menu.firstChild);
  key('End'); assert.equal(test.document.activeElement, test.menu.children[1]);
  key('Home'); assert.equal(test.document.activeElement, test.menu.firstChild);
  key('Escape'); assert.equal(test.menu.hidden, true);
  assert.equal(test.document.activeElement, test.trigger);

  let modal = test.openCreate();
  assert.equal(modal.create.disabled, true);
  modal.title.value = '   '; modal.title.oninput(); await test.submit(modal);
  assert.equal(test.writes.length, 0, 'Blank titles must not create a collection');
  modal.title.value = 'a'.repeat(21); modal.title.oninput(); await test.submit(modal);
  assert.equal(test.writes.length, 0, 'Overlong titles must not reach the API');
  modal.title.value = ' 新合集 '; modal.title.oninput();
  await test.submit(modal);
  assert.equal(test.writes[0].path, '/api/interactions/me/collections?source=upload');
  assert.equal(test.writes[0].method, 'POST');
  assert.deepEqual(JSON.parse(JSON.stringify(test.writes[0].body)), { title: '新合集' }, 'All other fields must use API defaults');
  assert.equal(test.collection.value, '9'); assert.equal(test.trigger.textContent, '新合集');
  assert.equal(test.findDialog(), undefined);
  assert(test.flatten(test.document.body).some(node => node.textContent === '合集创建成功'));
  assert.equal(changes, 3, 'Created collection must be selected and saved as a draft change');
  test.timers.at(-1)();
  assert(!test.flatten(test.document.body).some(node => node.textContent === '合集创建成功'));
  modal = test.openCreate(); modal.cancel.click();
  assert.equal(test.collection.value, '9', 'Cancel must retain the prior collection');
  test.root.dispose(); assert.equal(test.listeners.get('click').size, 0);

  test = setup([]); modal = test.openCreate();
  let resolveCreate;
  test.context.fanMutation = () => new Promise(resolve => { resolveCreate = resolve; });
  modal.title.value = '首个合集'; modal.title.oninput();
  const pending = test.submit(modal);
  assert.equal(modal.create.disabled, true); assert.equal(modal.cancel.disabled, true);
  const escape = { type: 'cancel', preventDefault() { this.prevented = true; } };
  modal.dialog.dispatchEvent(escape); assert.equal(escape.prevented, true);
  await test.submit(modal); // Duplicate submissions are ignored while creating.
  resolveCreate({ id: '11', title: '首个合集' }); await pending;
  assert.equal(test.collection.value, '11', 'Empty accounts must be able to create their first collection');

  test = setup(); modal = test.openCreate();
  test.context.fanMutation = async () => { throw new Error('模拟创建失败'); };
  modal.title.value = '重试合集'; modal.title.oninput(); await test.submit(modal);
  assert.equal(modal.error.textContent, '模拟创建失败'); assert.equal(modal.title.disabled, false);
  assert.equal(modal.cancel.disabled, false); assert.equal(test.collection.value, '');
  test.context.fanMutation = async () => ({ id: '15', title: '重试合集' });
  await test.submit(modal); assert.equal(test.collection.value, '15');

  test = setup(); modal = test.openCreate();
  test.context.fanMutation = () => new Promise(resolve => { resolveCreate = resolve; });
  modal.title.value = '离开页面'; modal.title.oninput();
  const leaving = test.submit(modal); test.root.dispose();
  resolveCreate({ id: '99', title: '离开页面' }); await leaving;
  assert.equal(test.collection.value, '', 'A disposed editor must not receive late updates');
  assert.equal(test.document.body.children.some(node => node.className.includes('studio-collection-toast')), false);
  console.log('PASS: select/clear, draft change events, title-only creation/defaults, auto-selection, success popup, cancel, first collection, duplicate guard, error/retry and cleanup (mock APIs).');
})().catch(error => { console.error(error); process.exitCode = 1; });
