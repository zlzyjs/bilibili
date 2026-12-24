const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const source = fs.readFileSync('src/main/resources/static/messages.js', 'utf8');
const functions = source.slice(source.indexOf('    function failedBubble(item)'), source.indexOf('    async function loadOlder(event)'));

class Element {
  constructor(tag, css, text) {
    Object.assign(this, { tag, css, text, children: [], attributes: {}, classList: { toggle() {} } });
  }
  append(...children) { for (const child of children) { child.parent = this; this.children.push(child); } }
  setAttribute(key, value) { this.attributes[key] = value; }
  remove() { if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1); }
  replaceWith(next) { next.parent = this.parent; this.parent.children.splice(this.parent.children.indexOf(this), 1, next); }
}
function fixture(items) {
  const requests = [], notices = [], saved = [], bubbles = new Element('div');
  const state = { fail: true, current: true, refreshFail: false, refreshes: 0 };
  const request = async (...args) => { requests.push(args); if (state.wait) await state.wait; if (state.fail) throw new Error('当前不能发送'); };
  const context = {
    failedMessages: items, failedPeer: '200', failedKey: 'mc:failed:100:200', retryingMessages: new Set(), busy: false,
    bubbles, currentAccount: { uid: '100' }, stillCurrent: () => state.current,
    node: (...args) => new Element(...args),
    button: (label, action, css) => Object.assign(new Element('button', css, label), { onclick: action }),
    chatTime: x => x, avatarLink: () => new Element('a'), videoCard: () => new Element('a'), zoomImage() {},
    attachMessageMenu: (body, menu) => { body.menu = menu; }, closeMessageMenu() {}, dedupeTimes() {}, updateComposer() {},
    mcConfirm: (title, text, action) => action(),
    writeFailedMessages: (uid, list, key) => saved.push({ uid, list: [...list], key }),
    interaction: request, uploadImage: request,
    fetch: async () => ({ blob: async () => ({ type: 'image/png' }) }),
    notice: message => notices.push(message),
    locked: () => false, status: {}, text: { value: 'draft' }, history: {}, updateNote() {},
    loadLatest: async () => { state.refreshes++; if (state.refreshFail) throw new Error('刷新失败'); }
  };
  vm.createContext(context);
  vm.runInContext(functions, context);
  vm.runInContext(source.slice(source.indexOf('    async function sendMessage('), source.indexOf('    text.oninput = updateComposer;')), context);
  items.forEach(item => bubbles.append(context.failedBubble(item)));
  return { context, state, requests, notices, saved, bubbles };
}
const mark = f => f.bubbles.children[0].children[2].children[0];
const body = f => f.bubbles.children[0].children[2].children[1];

(async () => {
  const item = { kind: 'text', text: 'hello', sentAt: '2026-12-25' };
  const f = fixture([item]);
  let release;
  f.state.wait = new Promise(resolve => { release = resolve; });
  const pending = mark(f).onclick();
  assert.equal(mark(f).disabled, true);
  await f.context.retryFailedMessage(item);
  assert.equal(f.requests.length, 1, 'repeated clicks must not send twice');
  release();
  await pending;
  assert.equal(f.bubbles.children.length, 1);
  assert.equal(f.context.failedMessages.length, 1);
  assert.equal(mark(f).disabled, false);
  assert.equal(f.state.refreshes, 0, 'failed retry only updates its own bubble');
  assert.deepEqual(f.notices, ['当前不能发送']);
  f.state.fail = false;
  f.state.refreshFail = true;
  await mark(f).onclick();
  assert.equal(f.context.failedMessages.length, 0);
  assert.equal(f.bubbles.children.length, 0);
  assert.equal(f.saved.at(-1).key, 'mc:failed:100:200');
  assert.match(f.notices.at(-1), /消息已发送/);
  assert.equal(f.requests[0][0], '/authors/200/messages');

  const deletion = fixture([{ ...item }]);
  assert.deepEqual(body(deletion).menu.children.map(x => x.text), ['删除'], 'failed messages offer no recall');
  body(deletion).menu.children[0].onclick();
  assert.equal(deletion.context.failedMessages.length, 0);
  assert.equal(deletion.bubbles.children.length, 0);
  assert.equal(deletion.requests.length, 0, 'deletion is local');

  const video = fixture([{ kind: 'video', videoId: '300' }]);
  video.state.fail = false;
  await mark(video).onclick();
  assert.equal(video.requests[0][0], '/videos/300/forward');
  assert.equal(video.requests[0][2].value, '200');
  const image = fixture([{ kind: 'image', imageData: 'data:image/png;base64,AA==', imageName: 'test.png' }]);
  image.state.fail = false;
  await mark(image).onclick();
  assert.equal(image.requests[0][0], '200');
  assert.equal(image.requests[0][2], 'test.png');
  const legacy = fixture([{ kind: 'text', text: '[图片]' }]);
  await mark(legacy).onclick();
  assert.equal(legacy.requests.length, 0, 'missing legacy image must not become a text message');
  assert.match(legacy.notices[0], /重新选择图片/);
  const literal = fixture([{ kind: 'text', text: '[图片]', literalText: true }]);
  literal.state.fail = false;
  await mark(literal).onclick();
  assert.equal(literal.requests[0][2].value, '[图片]');
  const send = fixture([]);
  send.state.refreshFail = true;
  let cleared = false;
  await send.context.sendMessage(async () => {}, () => { cleared = true; }, { kind: 'text', text: 'sent' });
  assert.equal(cleared, true);
  assert.equal(send.context.failedMessages.length, 0, 'history refresh failure must not create a failed message');
  send.state.refreshFail = false;
  await send.context.sendMessage(async () => { throw new Error('发送失败'); }, () => {}, { kind: 'text', text: 'unsent' });
  assert.equal(send.context.failedMessages.length, 1);
  assert.equal(send.context.failedMessages[0].text, 'unsent');
  assert.equal(send.context.text.value, '');
  console.log('PASS: failed-message retry, duplicate-click guard, local deletion, no recall, video/image retry, legacy images and refresh failure');
})().catch(error => { console.error(error); process.exitCode = 1; });
