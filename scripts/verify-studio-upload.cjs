// Offline checks: no browser, database, or OSS requests.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const source = fs.readFileSync('src/main/resources/static/studio-upload.js', 'utf8').replace(/\r\n/g, '\n');
function functionSource(name) {
  const start = source.search(new RegExp('  (async )?function ' + name + '\\('));
  assert(start >= 0, name);
  return source.slice(start, source.indexOf('\n  }', start) + 4);
}
function assignment(startText, ending) {
  const start = source.indexOf(startText, source.indexOf('async function uploadVideo()'));
  assert(start >= 0, startText);
  return source.slice(start, source.indexOf(ending, start) + ending.length);
}
const tick = () => new Promise(resolve => setImmediate(resolve));
function setup() {
  const requests = [], submissions = [];
  const input = () => ({ value: 'value', disabled: false, focus() {} });
  const context = vm.createContext({
    selected: { size: 10, slice: (start, end) => ({ size: end - start }) },
    recoveredTask: null, original: null, token: 'test', busy: false, paused: false,
    uploadRunning: false, finalizing: false, leaving: false, submitted: false,
    confirmedBytes: 0, multipartReady: false, partHashes: {}, activeRequest: null,
    uploadPayload: undefined, latestTransfer: {}, autoCover: {}, suppliedCover: null,
    fileState: {}, status: {}, progress: {}, submit: input(), title: input(), description: input(),
    category: input(), collection: { ...input(), value: '7' }, statement: input(), statementButton: input(), visibility: input(),
    fields: { hidden: false }, waiting: { hidden: true }, footer: { hidden: false },
    videoDetails: { hidden: false }, preview: { pause() {} }, refreshUpload: {},
    tagError: {}, tagInput: input(), tags: ['tag'], form: { elements: [] },
    addTag: () => true, persistDraft: async () => {}, renderTransfer() {},
    setTransferProgress(loaded) { context.progress.value = loaded / 10; },
    verifyUploadParts: async () => {}, refreshTransfer: async () => {},
    uploadPartHash: async () => 'test-part',
    performance: { now: () => 1 }, URL, URLSearchParams, location: { href: 'http://localhost/studio/upload' },
    history: { replaceState() {} },
    FormData: class extends Map {},
    action: (_text, onclick) => ({ onclick, click: onclick }),
    uploadSubmissionComplete: (...args) => args,
    setContent: result => submissions.push(result),
    api: async path => path === '/api/auth/csrf' ? { token: 'csrf' }
      : { uploaded: 0, size: 10, parts: [], partSize: 5, complete: false },
    sendVideoPart: (chunk, csrf, callbacks) => new Promise((resolve, reject) => {
      callbacks.request({ abort() { reject(Object.assign(Error('aborted'), { name: 'AbortError' })); } });
      requests.push({ resolve, chunk });
    }),
  });
  vm.runInContext(['hasIncompleteVideo', 'finishSubmission', 'runUpload'].map(functionSource).join('\n')
    + '\n' + assignment("const cancelAutoSubmit = action(", '\n  });')
    + '\n' + assignment("const pauseUpload = action(", '\n  });')
    + '\n' + assignment('form.onsubmit = async event => {', '\n  };'), context);
  return { context, requests, submissions, cancel: () => vm.runInContext('cancelAutoSubmit.click()', context),
    pause: () => vm.runInContext('pauseUpload.click()', context),
    submit: () => context.form.onsubmit({ preventDefault() {} }) };
}
async function main() {
  // Upload starts independently of submission and leaves fields editable.
  let test = setup();
  let job = test.context.runUpload();
  await tick();
  assert.equal(test.requests.length, 1);
  assert.equal(test.context.fields.hidden, false);
  assert.equal(test.context.title.disabled, false);
  await test.submit();
  assert.equal(test.context.uploadPayload.get('collection'), '7', 'Selected collection must be submitted');
  assert.equal(test.context.fields.hidden, true);
  assert.equal(test.context.waiting.hidden, false);
  assert.equal(test.submissions.length, 0);
  test.cancel();
  assert.equal(test.context.fields.hidden, false);
  assert.equal(test.context.uploadRunning, true);
  test.requests[0].resolve(); await tick();
  test.requests[1].resolve(); await job;
  assert.equal(test.context.confirmedBytes, 10);
  assert.equal(test.submissions.length, 0);
  test.context.collection.value = '';
  await test.submit();
  assert.equal(test.context.uploadPayload.get('collection'), '', 'Clearing the selection must be submitted explicitly');
  assert.equal(test.submissions.length, 1);

  // Editing metadata must submit the newly selected collection without replacing the video.
  test = setup();
  test.context.original = { id: '42' };
  test.context.selected = undefined;
  test.context.collection.value = '9';
  await test.submit();
  assert.equal(test.context.uploadPayload.get('editId'), '42');
  assert.equal(test.context.uploadPayload.get('collection'), '9');
  assert.equal(test.submissions.length, 1);

  // Queued submission commits exactly once when the final part arrives.
  test = setup(); job = test.context.runUpload(); await tick();
  await test.submit(); test.requests[0].resolve(); await tick();
  test.requests[1].resolve(); await job;
  await test.context.finishSubmission();
  assert.equal(test.submissions.length, 1);

  // Pause, queue, cancel, and resume do not submit automatically.
  test = setup(); job = test.context.runUpload(); await tick();
  test.pause(); await job;
  assert.equal(test.context.paused, true);
  await test.submit();
  assert.equal(test.context.waiting.hidden, false);
  test.cancel(); test.pause(); await tick();
  test.requests[1].resolve(); await tick();
  test.requests[2].resolve(); await tick(); await tick();
  assert.equal(test.submissions.length, 0);
  assert.equal(test.context.confirmedBytes, 10);

  // If the last part arrived before pause/abort, completion still submits.
  test = setup(); job = test.context.runUpload(); await tick();
  await test.submit();
  test.context.refreshTransfer = async () => { test.context.confirmedBytes = 10; };
  test.pause(); await job;
  assert.equal(test.submissions.length, 1);

  // Cancel remains effective while the final CSRF request is pending.
  test = setup(); test.context.confirmedBytes = 10;
  let resolveCsrf;
  test.context.api = () => new Promise(resolve => { resolveCsrf = resolve; });
  job = test.submit(); await tick();
  test.cancel(); resolveCsrf({ token: 'csrf' }); await job;
  assert.equal(test.submissions.length, 0);

  // Explicitly saving a draft persists incomplete fields without submitting.
  test = setup();
  const storage = new Map();
  const destinations = [];
  Object.assign(test.context, {
    draftKey: 'studio-upload-draft:7:new', draftSaved: false, draftSavedAt: undefined,
    draftSaveVersion: 0, savedCover: undefined,
    savedCoverBlob: undefined, autoCover: null, editId: null, draftNotice: {},
    account: { uid: '7' }, navigateStudio: async url => destinations.push(url),
    localStorage: { setItem: (key, value) => storage.set(key, value), getItem: key => storage.get(key),
      removeItem: key => storage.delete(key), key: index => [...storage.keys()][index],
      get length() { return storage.size; } },
  });
  test.context.token = 'a'.repeat(32);
  test.context.visibility.value = 'private';
  test.context.title.value = '';
  vm.runInContext(source.slice(0, source.indexOf('async function uploadVideo')) + '\n'
    + functionSource('persistDraft') + '\n'
    + assignment("const saveDraft = action(", '\n  });'), test.context);
  await vm.runInContext('saveDraft.click()', test.context);
  const saved = JSON.parse(storage.get(test.context.draftKey));
  assert.equal(saved.saved, true);
  assert.equal(saved.fields.visibility, 'private');
  assert.equal(saved.fields.collection, '7', 'Draft must preserve the selected collection');
  assert.equal(saved.fields.title, '');
  assert.equal(saved.complete, false);
  assert.equal(test.submissions.length, 0);
  assert.equal(test.context.busy, false);
  assert.equal(destinations[0], '/studio/videos?state=draft');
  assert.equal(test.context.savedUploadDrafts().length, 1);
  assert(test.context.savedUploadDraftUrl(saved).includes('draft=' + saved.token));

  // Existing videos cannot become saved drafts, even if the handler is called directly.
  test.context.selected = undefined;
  test.context.original = { id: 'existing' };
  test.context.editId = 'existing';
  test.context.draftKey = 'studio-upload-draft:7:existing';
  test.context.token = 'c'.repeat(32);
  const previousDestinations = destinations.length;
  await vm.runInContext('saveDraft.click()', test.context);
  assert.equal(storage.has(test.context.draftKey), false);
  assert.equal(destinations.length, previousDestinations);
  // Refresh recovery still works, but must never mark edits as saved drafts.
  await test.context.persistDraft();
  const edit = JSON.parse(storage.get(test.context.draftKey));
  assert.equal(edit.file, null);
  assert.equal(edit.editId, 'existing');
  assert.equal(edit.complete, true);
  assert.equal(edit.saved, false);
  storage.set('studio-upload-saved:7:' + edit.token, JSON.stringify({ ...edit, saved: true }));
  assert.equal(test.context.savedUploadDrafts().length, 1, 'Legacy saved edits must not appear in drafts');
  // New drafts remain separate, and deleting one preserves the other.
  test.context.original = null;
  test.context.editId = null;
  test.context.selected = { name: 'new.mp4', size: 10, lastModified: 1 };
  test.context.draftKey = 'studio-upload-draft:7:new';
  test.context.token = 'b'.repeat(32);
  await vm.runInContext('saveDraft.click()', test.context);
  assert.equal(test.context.savedUploadDrafts().length, 2);
  test.context.removeSavedUploadDraft(saved);
  assert.equal(test.context.savedUploadDrafts().length, 1);
  assert.equal(JSON.parse(storage.get(test.context.draftKey)).token, 'b'.repeat(32));
  test.context.account.uid = '8';
  assert.equal(test.context.savedUploadDrafts().length, 0);
  test.context.account.uid = '7';
  test.context.account.level = 'Lv2';
  const studioSource = fs.readFileSync('src/main/resources/static/studio.js', 'utf8').replace(/\r\n/g, '\n');
  const listStart = studioSource.indexOf('async function videos() {');
  const listEnd = studioSource.indexOf('  function change(values)', listStart);
  Object.assign(test.context, {
    manuscriptCollectionMode: false,
    videoQuery: { state: 'draft', q: '', sort: 'newest', page: 0 },
    api: async path => path === '/upload/submissions' ? [] : { items: [], total: 0, counts: {} },
  });
  vm.runInContext(studioSource.slice(listStart, listEnd)
    + '\nreturn { items, count: data.counts.draft, total: data.total };\n}', test.context);
  const listing = await test.context.videos();
  assert.equal(listing.items.length, 1);
  assert.equal(listing.items[0].localDraft.token, 'b'.repeat(32));
  assert.equal(listing.count, 1);
  assert.equal(listing.total, 1);
  console.log('PASS: upload, automatic submission, cancellation, draft redirect/listing, multiple drafts, deletion, and account isolation');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
