const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

class Element {
  constructor(tag, className) {
    Object.assign(this, { tag, className, children: [], listeners: {}, value: '', open: true });
  }
  classList = { add() {} };
  append(...items) { this.children.push(...items); }
  prepend(item) { this.children.unshift(item); }
  replaceChildren(...items) { this.children = items; }
  addEventListener(name, listener) { this.listeners[name] = listener; }
  removeEventListener(name) { delete this.listeners[name]; }
  setAttribute() {}
  focus() {}
  closest() { return this.dialog; }
  querySelector() { return new Element('button'); }
  getContext() {
    return { fillRect() {}, setLineDash() {}, strokeRect() {}, drawImage: (...args) => { this.drawArgs = args; } };
  }
  toBlob(callback, type) { callback(new Blob(['cropped'], { type })); }
}

const node = (tag, className) => new Element(tag, className);
const find = (root, predicate) => predicate(root) ? root : root.children.map(child => find(child, predicate)).find(Boolean);
const dialogs = [], requests = [], saved = [];
const context = vm.createContext({
  node, FormData, Blob, URL, currentAccount: { uid: '10001' }, icon: () => node('svg'),
  Image: class { naturalWidth = 960; naturalHeight = 600; async decode() {} },
  interactionPanel(_title, build) {
    const dialog = node('dialog'), body = node('div'), feedback = node('p');
    body.dialog = dialog;
    dialogs.push({ dialog, body, feedback });
    build(body, feedback, () => { dialog.open = false; dialog.listeners.close?.(); });
  },
  async interaction(path, method, body) {
    requests.push({ path, method, body });
    if (requests.length === 1) throw new Error('upload failed');
    return { id: '77' };
  },
});
vm.runInContext(fs.readFileSync('src/main/resources/static/space-favorites.js', 'utf8'), context);

(async () => {
  context.showSpaceFavoriteFolderEditor(null, folder => saved.push(folder.id));
  const editor = dialogs[0];
  const form = find(editor.body, element => element.tag === 'form');
  find(form, element => element.required).value = 'folder';
  const file = find(form, element => element.type === 'file');
  file.files = [new Blob(['original'], { type: 'image/png' })];
  file.onchange();
  await new Promise(setImmediate);

  const crop = dialogs[1];
  const preview = find(crop.body, element => element.tag === 'canvas' && element.className === 'space-cover-surface');
  assert.deepEqual(preview.drawArgs.slice(-4), [0, 0, 960, 540]);
  find(crop.body, element => element.className === 'personal-primary').onclick();
  assert.equal(crop.dialog.open, false);
  assert.match(find(form, element => element.tag === 'img').src, /^blob:/);

  const event = { preventDefault() {} };
  await form.listeners.submit(event);
  assert.equal(editor.dialog.open, true);
  assert.equal(editor.feedback.textContent, 'upload failed');
  assert.deepEqual(saved, []);
  await form.listeners.submit(event);
  assert.equal(editor.dialog.open, false);
  assert.deepEqual(saved, ['77']);
  for (const request of requests) {
    assert.equal(request.path, '/me/folders');
    assert.equal(request.method, 'POST');
    assert.equal(request.body.get('image').type, 'image/jpeg');
    assert.deepEqual(JSON.parse(await request.body.get('draft').text()), {
      name: 'folder', publiclyVisible: true, description: null,
    });
  }

  context.showSpaceFavoriteFolderEditor({ id: '77', name: 'folder', description: '旧简介', coverUrl: '/api/folders/77/cover' }, () => {});
  const editForm = find(dialogs[2].body, element => element.tag === 'form');
  assert.equal(find(editForm, element => element.tag === 'img').src, '/api/folders/77/cover');
  const description = find(editForm, element => element.tag === 'textarea');
  assert.equal(description.value, '旧简介');
  assert.ok(!description.required);
  description.value = '   ';
  await editForm.listeners.submit(event);
  assert.equal(requests.at(-1).path, '/me/folders/77');
  assert.equal(requests.at(-1).method, 'PUT');
  assert.equal(requests.at(-1).body.name, 'folder');
  assert.equal(requests.at(-1).body.description, null);
  console.log('PASS: crop and preview, single-request creation and retry, existing cover on edit (mock APIs only)');
})().catch(error => { console.error(error); process.exitCode = 1; });
