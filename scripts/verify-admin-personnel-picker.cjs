// Offline DOM checks; no browser session or database is used.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const source = fs.readFileSync('src/main/resources/static/admin-personnel.js', 'utf8');
const listeners = () => ({
  events: new Map(),
  addEventListener(type, handler) { if (!this.events.has(type)) this.events.set(type, new Set()); this.events.get(type).add(handler); },
  removeEventListener(type, handler) { this.events.get(type)?.delete(handler); }
});
const document = Object.assign(listeners(), { activeElement: null, fullscreenElement: null });
class Element {
  constructor(tag) {
    Object.assign(this, listeners(), { tag, children: [], attributes: {}, dataset: {}, value: '', disabled: false, hidden: false, className: '', scrollHeight: 170 });
    this.style = { setProperty(key, value) { this[key] = value; } };
    this.classList = { add: name => { this.className += ' ' + name; } };
  }
  append(...children) { for (const child of children) { child.remove(); child.parentElement = this; this.children.push(child); } }
  before(child) { child.parentElement = this.parentElement; this.parentElement.children.splice(this.parentElement.children.indexOf(this), 0, child); }
  remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(child => child !== this); this.parentElement = null; }
  replaceChildren(...children) { this._text = undefined; for (const child of [...this.children]) child.remove(); this.append(...children); }
  get textContent() { return this._text ?? this.children.map(child => child.textContent || '').join(''); }
  set textContent(text) { this._text = String(text); this.children = []; }
  setAttribute(key, value) { this.attributes[key] = value; }
  removeAttribute(key) { delete this.attributes[key]; }
  contains(node) { return this === node || this.children.some(child => child.contains(node)); }
  closest(tag) { return this.tag === tag ? this : this.parentElement?.closest(tag); }
  querySelector(selector) {
    for (const child of this.children) {
      if (selector === '[aria-selected="true"]' && child.attributes['aria-selected'] === 'true') return child;
      const found = child.querySelector(selector); if (found) return found;
    }
    return null;
  }
  dispatchEvent(event) {
    this['on' + event.type]?.(event);
    for (const handler of [...(this.events.get(event.type) || [])]) handler(event);
    if (event.bubbles) this.parentElement?.dispatchEvent(event);
  }
  click() { if (!this.disabled) this.onclick?.(); }
  focus() { document.activeElement = this; }
  scrollIntoView() {}
  showPopover() { this.popoverOpen = true; }
  hidePopover() { this.popoverOpen = false; }
  getBoundingClientRect() { return { left: 100, top: 50, bottom: 86, width: 220 }; }
  get firstElementChild() { return this.children[0]; }
  get options() { return this.children.filter(child => child.tag === 'option'); }
  get isConnected() { return document.body.contains(this); }
}
document.createElement = tag => new Element(tag);
document.body = new Element('body');
const window = Object.assign(listeners(), { innerWidth: 900, innerHeight: 600 });
const context = vm.createContext({ document, window, queueMicrotask,
  Event: class { constructor(type, properties) { this.type = type; Object.assign(this, properties); } } });
vm.runInContext(source, context);
const form = new Element('form'), control = new Element('select');
document.body.append(form); form.append(control);
for (const [value, text] of [['', '全部管理员'], ['101', '稿件审核知行（UID 101）'], ['202', '小满的数码实验室（UID 202）'], ['303', '社区治理清禾（UID 303）']]) {
  const option = new Element('option'); option.value = value; option.text = text; control.append(option);
}
let changes = 0; control.onchange = () => changes++;
control.dataset.currentUid = '202';
const picker = window.AdminPersonnelPicker(control);
const wrapper = control.parentElement, trigger = wrapper.children.find(child => child.tag === 'button');
const key = (target, name) => target.dispatchEvent({ type: 'keydown', key: name, preventDefault() {}, stopPropagation() {} });

(async () => {
  assert.equal(window.AdminPersonnelPicker(control), picker, 'Reuse the existing picker');
  assert.equal(trigger.children[0].textContent, '全部管理员');
  trigger.click();
  const menu = document.body.children.find(child => child.className === 'personnel-menu');
  assert.equal(menu.children.length, 4);
  for (const row of menu.children) {
    assert.equal(row.children.length, 2, 'Each row must separate the administrator name and UID');
    assert.equal(row.children[0].className, 'personnel-name');
    assert.equal(row.children[1].className, 'personnel-uid');
  }
  assert.equal(menu.children[1].children[0].textContent, '稿件审核知行', 'Other administrators must not receive the self marker');
  assert.equal(menu.children[2].children[0].textContent, '小满的数码实验室（我）');
  assert.equal(menu.children[2].children[1].textContent, 'UID 202');
  menu.children[2].click();
  assert.equal(control.value, '202'); assert.equal(changes, 1);
  assert.equal(trigger.children[0].textContent, '小满的数码实验室（我）');
  assert.equal(trigger.children[1].textContent, 'UID 202'); assert.equal(menu.hidden, true);
  key(trigger, 'ArrowDown'); assert.equal(document.activeElement.dataset.value, '202');
  key(menu, 'Home'); assert.equal(document.activeElement.dataset.value, '');
  key(menu, 'End'); assert.equal(document.activeElement.dataset.value, '303');
  key(menu, 'Escape'); assert.equal(menu.hidden, true); assert.equal(document.activeElement, trigger);
  trigger.click();
  for (const handler of document.events.get('pointerdown')) handler({ target: document.body });
  assert.equal(menu.hidden, true, 'Outside click must dismiss the menu');
  control.value = ''; form.dispatchEvent({ type: 'reset' }); await Promise.resolve();
  assert.equal(trigger.children[0].textContent, '全部管理员', 'Form reset must update the visible selection');
  control.disabled = true; picker.sync(); trigger.click(); assert.equal(menu.hidden, true);
  control.disabled = false; picker.sync();
  window.innerWidth = 280; document.fullscreenElement = form; trigger.click();
  assert.equal(menu.parentElement, form, 'The menu must remain visible inside fullscreen dashboards');
  assert.equal(menu.style.width, '256px'); assert.equal(menu.style.left, '12px', 'Keep the menu within narrow viewports');
  picker.setVisible(false); assert.equal(wrapper.hidden, true); assert.equal(menu.hidden, true);
  picker.dispose(); assert.equal(document.events.get('pointerdown').size, 0);
  assert.equal(window.events.get('resize').size, 0); assert.equal(window.events.get('scroll').size, 0);
  console.log('PASS: two-column names/UIDs, long names, selection/change events, keyboard, reset, disabled state, outside dismissal, narrow/fullscreen placement and cleanup (mock DOM).');
})().catch(error => { console.error(error); process.exitCode = 1; });
