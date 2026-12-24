const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const source = fs.readFileSync('src/main/resources/static/studio-upload.js', 'utf8').replaceAll('\r\n', '\n');

class Element {
  constructor(tag, className = '', text = '') {
    Object.assign(this, { tag, className, textContent: text, children: [], value: '', hidden: false, disabled: false, dataset: {} });
    this.classList = { add() {}, remove() {}, toggle() {} };
  }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  setAttribute(key, value) { this[key] = value; }
  getAttribute(key) { return this[key] ?? null; }
  addEventListener() {}
  after() {}
  querySelector() { return null; }
  matches(selector) { return selector.split(',').includes(this.tag); }
  querySelectorAll() { return []; }
  get firstChild() { return this.children[0]; }
}

async function reload(complete, navigation = 'reload', saved = false, search = '', scenario = {}) {
  const elements = [];
  const original = scenario.original;
  const key = 'studio-upload-draft:12:' + (original?.id || 'new');
  const draft = {
    version: 1, token: 'a'.repeat(32), multipartReady: true, complete, saved,
    file: { name: 'original.mp4', size: 100, lastModified: 1 },
    fields: { title: 'Saved title', description: 'Saved description', category: '2', collection: scenario.draftCollection ?? '7', statement: '2', visibility: 'private' },
    tags: ['saved-tag'], partHashes: { 1: 'saved-hash' }
  };
  if (scenario.oldDraft) delete draft.fields.collection;
  const storage = new Map([[key, JSON.stringify(draft)]]);
  if (scenario.withoutDraft) storage.clear();
  const node = (tag, cls, text) => { const element = new Element(tag, cls, text); elements.push(element); return element; };
  const group = (cls, ...children) => { const element = node('div', cls); element.append(...children); return element; };
  const calls = [];
  const context = {
    account: { uid: '12', level: scenario.level || 'Lv2' }, location: { search }, URLSearchParams,
    node, group, panel: (...children) => group('panel', ...children),
    svg: tag => node(tag), link: () => node('a'),
    action: (label, handler) => Object.assign(node('button', 'studio-btn', label), { onclick: handler }),
    select: (label, options, value) => Object.assign(node('select'), { label, options, value }),
    document: { addEventListener() {} },
    window: { addEventListener() {}, removeEventListener() {} },
    MutationObserver: class { observe() {} },
    localStorage: { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key) },
    api: async path => {
      calls.push(path);
      if (path === '/api/categories') return [{ id: '2', name: 'test' }];
      if (path === '/collections') return scenario.collections || [{ id: '7', title: 'My series' }, { id: '9', title: 'Another series' }];
      if (path.endsWith('/edit')) return original;
      return { size: 100, partSize: 50, uploaded: complete ? 100 : 50, parts: complete ? [] : [1], complete };
    },
    crypto: webcrypto, performance: { now: () => 0, getEntriesByType: () => [{ type: navigation }] },
    Blob, URL, Math, JSON, Set, queueMicrotask,
  };
  vm.createContext(context);
  vm.runInContext(source, context);
  await context.uploadVideo();
  if (scenario.level && scenario.level !== 'Lv2') {
    assert.equal(calls.length, 0, 'Lower-level accounts must retain the upload restriction');
    return;
  }
  const submitActions = elements.find(element => element.className === 'studio-tools upload-submit-actions');
  assert.deepEqual(submitActions.children.map(element => element.textContent),
    original ? ['立即投稿'] : ['存草稿', '立即投稿'], 'Only new video editors may offer saving a draft');
  const collection = elements.find(element => element.label === '加入合集');
  assert(collection, 'Lv2 upload/edit page must show the collection selector');
  assert.equal(collection.options[0][0], '', 'Joining a collection must remain optional');
  if (scenario.expectedCollection !== undefined) assert.equal(collection.value, scenario.expectedCollection);
  if (scenario.collections) assert.equal(collection.options.length, scenario.collections.length + 1);
  if (scenario.withoutDraft) return;
  const find = cls => elements.find(element => element.className === cls);
  if (search === '?new=1') {
    assert(storage.has(key));
    assert.equal(find('upload-form').hidden, true);
    assert(!calls.some(path => path.endsWith('/progress')));
    return;
  }
  if (!complete) {
    assert.equal(storage.has(key), false, 'Reopening must delete incomplete uploads');
    assert.equal(find('upload-form').hidden, true);
    assert(!calls.some(path => path.endsWith('/progress')));
    return;
  }
  assert(storage.has(key), 'Completed uploads must be retained');
  assert.equal(find('upload-form').hidden, false);
  assert.equal(find('upload-recovery').hidden, true, 'Completed uploads must not show reselection controls');
  assert.equal(find('upload-recovery').children[0].textContent, '');
  assert.equal(find('upload-title-input').children[0].value, 'Saved title');
  assert.equal(collection.value, scenario.oldDraft ? original?.collection || '' : scenario.draftCollection ?? '7', 'Draft recovery must restore the selection');
  assert.equal(find('upload-progress').value, complete ? 1 : 0.5);
  assert.equal(elements.find(element => element.textContent === '立即投稿').disabled, !complete);
  assert(calls.includes('/upload/' + draft.token + '/progress'));
  assert(!calls.some(path => path.endsWith('/initialize')));
}

async function fingerprints() {
  const context = { crypto: webcrypto, Uint8Array, Array, Math, Error };
  vm.createContext(context);
  vm.runInContext(source.slice(source.indexOf('async function uploadPartHash('), source.indexOf('function uploadField(')), context);
  const file = new Blob(['original content']);
  const snapshot = { size: file.size, partSize: 8, parts: [1], complete: false };
  const hashes = { 1: await context.uploadPartHash(file.slice(0, 8)) };
  await context.verifyUploadParts(file, snapshot, hashes);
  await assert.rejects(context.verifyUploadParts(new Blob(['modified content']), snapshot, hashes));
  await assert.rejects(context.verifyUploadParts(file, snapshot, {}));
  const allHashes = { ...hashes, 2: await context.uploadPartHash(file.slice(8)) };
  await context.verifyUploadParts(file, { ...snapshot, complete: true }, allHashes);
}

async function persistence() {
  const stored = new Map();
  const context = {
    leaving: false, submitted: false, token: 'b'.repeat(32), draftSaveVersion: 0,
    draftSaved: false, draftSavedAt: undefined, editId: null,
    hasIncompleteVideo: () => true,
    selected: { name: 'saved.mp4', size: 123, lastModified: 1 }, recoveredTask: null,
    suppliedCover: null, autoCover: null, savedCoverBlob: null, savedCover: undefined,
    multipartReady: true, partHashes: { 1: 'part-digest' }, draftKey: 'user:12:new',
    title: { value: 'My title' }, description: { value: 'My description' },
    category: { value: '2' }, collection: { value: '7' }, statement: { value: '1' }, visibility: { value: 'private' },
    tags: ['tag'], status: {}, JSON, Error,
    localStorage: { setItem: (key, value) => stored.set(key, value) }
  };
  vm.createContext(context);
  vm.runInContext(source.slice(source.indexOf('  async function persistDraft()'), source.indexOf('  const saveFormDraft')), context);
  await context.persistDraft();
  const saved = JSON.parse(stored.get(context.draftKey));
  assert.equal(saved.token, context.token);
  assert.equal(saved.fields.title, 'My title');
  assert.equal(saved.fields.collection, '7');
  assert.equal(saved.partHashes[1], 'part-digest');
  context.savedCover = 'large-cover';
  context.localStorage.setItem = (key, value) => {
    if (JSON.parse(value).cover) throw new Error('quota');
    stored.set(key, value);
  };
  await context.persistDraft();
  assert.equal(JSON.parse(stored.get(context.draftKey)).cover, undefined);
  context.localStorage.setItem = () => { throw new Error('blocked'); };
  await assert.rejects(context.persistDraft());
}

function closing() {
  for (const complete of [false, true]) {
    const token = 'c'.repeat(32);
    const key = 'studio-upload-draft:12:new';
    const savedKey = 'studio-upload-saved:12:' + token;
    const unrelatedKey = 'studio-upload-saved:12:' + 'd'.repeat(32);
    const value = JSON.stringify({ token });
    const stored = new Map([[key, value], [savedKey, value], [unrelatedKey, 'unrelated']]);
    let aborted = false;
    const context = vm.createContext({
      account: { uid: '12' }, token, editId: null, leaving: false, draftSaveVersion: 0,
      hasIncompleteVideo: () => !complete,
      activeRequest: { abort() { aborted = true; } },
      localStorage: { getItem: key => stored.get(key) || null, removeItem: key => stored.delete(key) }
    });
    vm.runInContext(source.slice(0, source.indexOf('async function uploadVideo()')), context);
    const start = source.indexOf('  function discardIncompleteUpload()');
    vm.runInContext(source.slice(start, source.indexOf("  window.addEventListener('beforeunload'", start)), context);
    context.discardIncompleteUpload();
    assert.equal(stored.has(key), complete);
    assert.equal(stored.has(savedKey), complete);
    assert(stored.has(unrelatedKey));
    assert.equal(aborted, !complete);
    assert.equal(context.leaving, !complete);
  }
}

(async () => {
  await reload(false);
  await reload(true);
  await reload(false, 'navigate');
  await reload(true, 'navigate');
  await reload(false, 'reload', true);
  await reload(false, 'navigate', false, '?new=1');
  await reload(true, 'navigate', false, '?new=1');
  await reload(true, 'navigate', true, '?new=1');
  const original = { id: '42', title: 'Existing video', category: '2', collection: '9', statement: 1, visibility: 'public', tags: ['tag'], duration: 60 };
  await reload(true, 'reload', false, '?edit=42', { original, withoutDraft: true, expectedCollection: '9' });
  await reload(true, 'reload', false, '?edit=42', { original, expectedCollection: '7' });
  await reload(true, 'reload', false, '?edit=42', { original, draftCollection: '', expectedCollection: '' });
  await reload(true, 'reload', false, '?edit=42', { original, oldDraft: true, expectedCollection: '9' });
  await reload(true, 'reload', false, '?new=1', { withoutDraft: true, collections: [], expectedCollection: '' });
  await reload(true, 'reload', false, '', { level: 'Lv1' });
  await reload(true, 'reload', false, '', { level: 'Lv0' });
  await fingerprints();
  await persistence();
  closing();
  console.log('PASS: upload recovery and collection selector, existing selection, drafts, legacy drafts, empty collections and level restrictions.');
})().catch(error => { console.error(error); process.exitCode = 1; });
