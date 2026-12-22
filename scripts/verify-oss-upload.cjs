const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const source = fs.readFileSync('src/main/resources/static/studio-upload.js', 'utf8').replaceAll('\r\n', '\n');
const flow = source.slice(source.indexOf('  function setTransferProgress('), source.indexOf('  if (original) {\n    title.value'));
const partSize = 8 * 1024 * 1024;

async function scenario({ complete = false, interrupt = false } = {}) {
  const sent = [];
  const requests = [];
  let saved = false;
  let failNextPart = interrupt;
  const state = {
    console, Set, Math, JSON, performance, Blob,
    recoveredTask: null, partHashes: {}, persistDraft: async () => {},
    uploadPartHash: async () => 'test-hash',
    selected: new Blob([new Uint8Array(partSize * 2 + 100)]),
    token: 'test', confirmedBytes: 0, uploadRunning: false, leaving: false,
    paused: false, busy: true, original: null, activeRequest: null,
    multipartReady: false, latestTransfer: {}, progress: {}, uploadPayload: { set() {} }, submitted: false,
    URL, location: { href: 'http://localhost/studio/upload' }, history: { replaceState() {} },
    uploadSubmissionComplete: () => ({}), setContent() { saved = true; },
    refreshUpload: {}, pauseUpload: {}, submit: {}, fileState: {}, status: {},
    form: { elements: [] }, renderTransfer() {},
    showSubmissionSuccess() { saved = true; },
    api: async (path, options) => {
      requests.push(path);
      if (path.includes('csrf')) return { token: 'csrf' };
      if (path.endsWith('initialize') || path.endsWith('progress')) {
        return { uploaded: complete ? state.selected.size : partSize, size: state.selected.size,
          partSize, parts: [1], complete };
      }
      assert.equal(options.method, 'POST');
      return { ok: true };
    },
    sendVideoPart: async (payload, csrf, callbacks) => {
      sent.push(callbacks?.url || 'submit');
      if (!callbacks) return;
      if (failNextPart) {
        failNextPart = false;
        state.paused = true;
        const error = new Error('paused'); error.name = 'AbortError'; throw error;
      }
      callbacks.progress({ loaded: payload.size });
    },
  };
  vm.createContext(state);
  vm.runInContext(flow, state);
  await state.runUpload();
  assert.equal(state.uploadRunning, false);
  if (interrupt) {
    assert.equal(saved, false);
    assert.equal(state.busy, true);
    assert(requests.some(path => path.endsWith('progress')));
    assert(!requests.some(path => path.endsWith('complete')));
    state.paused = false;
    await state.runUpload();
    assert.equal(saved, true);
    assert.equal(state.confirmedBytes, state.selected.size);
  } else {
    assert.equal(saved, true);
    assert.deepEqual(sent, complete ? [] : [
      '/api/studio/upload/test/parts/2', '/api/studio/upload/test/parts/3'
    ]);
    assert.equal(state.confirmedBytes, state.selected.size);
  }
}

(async () => {
  await scenario();
  await scenario({ complete: true });
  await scenario({ interrupt: true });
  let progressCalls = 0;
  class FakeXHR {
    constructor() { this.upload = {}; }
    open(method, url) { this.method = method; this.url = url; }
    setRequestHeader() {}
    send(payload) {
      this.upload.onprogress({ lengthComputable: true, loaded: payload.size, total: payload.size });
      this.status = 200;
      this.response = { ok: true };
      this.onload();
    }
  }
  const xhrContext = { XMLHttpRequest: FakeXHR, Promise, Error };
  vm.createContext(xhrContext);
  vm.runInContext(source.slice(source.indexOf('function sendVideoPart(')), xhrContext);
  await xhrContext.sendVideoPart({ size: 100 }, 'csrf', {
    url: '/parts/1', progress() { progressCalls++; }
  });
  assert.equal(progressCalls, 1);
  console.log('OSS frontend checks passed: missing parts, completed retry, pause reconciliation.');
})().catch(error => { console.error(error); process.exitCode = 1; });
