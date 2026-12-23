const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

class Element extends EventTarget {
  constructor() { super(); this.value = ''; this.attributes = {}; this.elements = {namedItem: () => ({value:'1'})}; }
  children = [];
  classList = {add(){}};
  append(...items) { this.children.push(...items); }
  prepend(...items) { this.children.unshift(...items); }
  focus() {}
  removeAttribute(key) { delete this.attributes[key]; }
  replaceChildren(...items) { this.children = items; }
  closest() { return this; }
  querySelector() { return new Element(); }
  setAttribute(key, value) { this.attributes[key] = value; }
  getAttribute(key) { return this.attributes[key]; }
}

(async () => {
  const elements = new Map(), calls = [], timers = new Set(), authorCards = [], authorStates = [];
  const el = id => {
    if (!elements.has(id)) elements.set(id, new Element());
    return elements.get(id);
  };
  const player = new Element();
  Object.assign(player, {currentTime:0, paused:true, readyState:4});
  let deferState, resolveState;
  let coinForm;
  const context = {
    URLSearchParams, location:{search:''},
    node:() => new Element(),
    interactionPanel(title,build) {
      const body = new Element();
      build(body,new Element(),()=>{});
      coinForm = body.children[0];
    },
    AbortController, el, window:new EventTarget(), currentAccount:{uid:'9',level:'Lv2'}, shortCount:String,
    interaction:async (url, method, body) => {
      calls.push({url, method, body});
      if (url.endsWith('/coins')) return {coinsGiven:1,count:88};
      if (url.startsWith('/likes/')) return {enabled:true,count:99};
      if (url.endsWith('/state')) {
        if (deferState) return new Promise(resolve => { resolveState = resolve; });
        return {coinsGiven:0, position:0};
      }
    },
    authApi:async () => ({token:'csrf'}),
    memberAction:(button, callback) => { button.onclick = callback; },
    pressInteraction:(button, enabled) => button.setAttribute('aria-pressed', String(enabled)),
    bindLike(){}, likeBindings:new WeakMap(), setupDanmakuStyle:() => ({value:'#ffffff'}),
    setupAuthorInteractions:(author) => result => authorStates.push({author,result}),
    setupCommentMentionCards:options => ({ bind(anchor, author) { authorCards.push({anchor,author,...options}); } }),
    accountNotice(){}, performance:{now:() => 0},
    setInterval(fn){timers.add(fn);return fn;}, clearInterval(fn){timers.delete(fn);}
  };
  const source = fs.readFileSync('src/main/resources/static/interactions.js', 'utf8');
  vm.createContext(context);
  const storage = new Map();
  context.localStorage = { getItem:key=>storage.get(key) ?? null };
  vm.runInContext(source.slice(source.indexOf('function historyRecordingEnabled('), source.indexOf('\nfunction memberAction(')), context);
  vm.runInContext(source.slice(source.indexOf('function setupVideoInteractions('), source.indexOf('\nfunction videoRow(')), context);
  vm.runInContext(source.slice(source.indexOf('function videoCoinInteraction('), source.indexOf('function videoFavoriteInteraction(')), context);
  const settle = () => new Promise(setImmediate);
  const disposeA = context.setupVideoInteractions('A', '1', player, 100, () => {});
  assert.equal(authorCards[0].anchor, el('watch-author-avatar-link'));
  assert.equal(authorCards[0].author, '1');
  const followResult = { following:true, followers:12 };
  authorCards[0].onFollowChange('1', followResult);
  assert.deepEqual(authorStates, [{author:'1',result:followResult}]);
  await settle();
  player.paused = false;
  player.dispatchEvent(new Event('play'));
  await settle();
  el('danmaku-text').value = 'queued for A';
  el('danmaku-entry').onsubmit({preventDefault(){}});
  assert.equal(timers.size, 1);
  player.currentTime = 20;
  await el('video-coin').onclick();
  assert.ok(coinForm);
  disposeA();
  assert.equal(authorCards[0].signal.aborted, true, 'switching videos disposes the previous profile card');
  assert.equal(timers.size, 0, 'leaving cancels the old video send countdown');
  await settle();
  assert.ok(calls.some(call => call.url === '/videos/A/progress' && call.body.value === 20));
  const oldProgressCount = calls.filter(call => call.url === '/videos/A/progress').length;
  player.currentTime = 0;
  const disposeB = context.setupVideoInteractions('B', '2', player, 100, () => {});
  assert.equal(authorCards[1].author, '2');
  assert.equal(authorCards[1].signal.aborted, false);
  await settle();
  el('coin-count').textContent = '6';
  el('like-count').textContent = '10';
  await coinForm.onsubmit({preventDefault(){}});
  assert.ok(calls.some(c => c.url === '/videos/A/coins' && c.method === 'POST' && c.body.value === 1));
  assert.ok(calls.some(c => c.url === '/likes/video/A' && c.method === 'PUT'));
  assert.equal(el('coin-count').textContent,'6');
  assert.equal(el('like-count').textContent,'10');
  assert.equal(el('video-coin').getAttribute('aria-pressed'),'false');
  console.log('PASS: confirming after autoplay credits A without changing B');
  player.currentTime = 35;
  player.dispatchEvent(new Event('play'));
  player.dispatchEvent(new Event('timeupdate'));
  await settle();
  assert.equal(calls.filter(call => call.url === '/videos/A/progress').length, oldProgressCount, 'B playback cannot save A progress');
  assert.ok(calls.some(call => call.url === '/videos/B/progress' && call.body.value === 35));
  storage.set('dd-history-recording-9','false');
  const beforePausedHistory = calls.filter(call=>call.url.endsWith('/progress')).length;
  player.currentTime = 50;
  player.dispatchEvent(new Event('timeupdate'));
  player.dispatchEvent(new Event('pause'));
  context.window.dispatchEvent(new Event('pagehide'));
  await settle();
  assert.equal(calls.filter(call=>call.url.endsWith('/progress')).length,beforePausedHistory,'Disabled history must block periodic, pause, and pagehide saves');
  storage.set('dd-history-recording-9','true');
  player.dispatchEvent(new Event('timeupdate'));
  await settle();
  assert.ok(calls.some(call=>call.url==='/videos/B/progress' && call.body.value===50),'Re-enabling history resumes saves');
  player.currentTime = 35;
  disposeB();
  context.currentAccount = {uid:'10', level:'Lv0'};
  const disposeQuiz = context.setupVideoInteractions('quiz', '10', player, 100, () => {});
  assert.equal(el('video-report').hidden, true, 'Hide reporting on own video');
  assert.equal(el('danmaku-quiz').hidden, false);
  assert.equal(el('danmaku-guest').hidden, true);
  assert.equal(el('danmaku-guest-send').hidden, false);
  assert.equal(el('danmaku-entry').hidden, true);
  el('danmaku-text').value = 'blocked';
  el('danmaku-entry').onsubmit({preventDefault(){}});
  assert.equal(timers.size, 0);
  context.currentAccount = {uid:'10', level:'Lv1'};
  context.window.dispatchEvent(new Event('accountchange'));
  assert.equal(el('danmaku-quiz').hidden, true);
  assert.equal(el('danmaku-level-lock').hidden, false);
  assert.equal(el('danmaku-entry').hidden, true);
  assert.equal(el('danmaku-text').disabled, true);
  assert.equal(el('danmaku-send').disabled, true);
  el('danmaku-text').value = 'blocked';
  el('danmaku-entry').onsubmit({preventDefault(){}});
  assert.equal(timers.size, 0);
  context.currentAccount = {uid:'9', level:'Lv2'};
  context.window.dispatchEvent(new Event('accountchange'));
  assert.equal(el('video-report').hidden, false, 'Restore reporting after switching accounts');
  assert.equal(el('danmaku-quiz').hidden, true);
  assert.equal(el('danmaku-level-lock').hidden, true);
  assert.equal(el('danmaku-text').disabled, false);
  assert.equal(el('danmaku-send').disabled, false);
  assert.equal(el('danmaku-entry').hidden, false);
  await settle();
  disposeQuiz();
  deferState = true;
  const disposeC = context.setupVideoInteractions('C', '1', player, 100, () => {});
  await settle();
  disposeC();
  const favorite = el('video-favorite');
  favorite.setAttribute('aria-pressed', 'new-video-state');
  resolveState({favorited:true, coinsGiven:2, position:90});
  await settle();
  assert.equal(favorite.getAttribute('aria-pressed'), 'new-video-state', 'late state cannot overwrite a new session');
  assert.equal(player.currentTime, 35, 'late resume cannot seek the new video');
  for (const [id, resumeHistory, position, expected] of [
    ['auto', false, 99, 0], ['auto-middle', false, 42, 0],
    ['manual', true, 42, 42], ['complete', true, 99, 0]
  ]) {
    Object.assign(player, {currentTime:0, duration:99.8, paused:false});
    const resumed = [];
    const dispose = context.setupVideoInteractions(id, '1', player, 100, () => {}, '', null,
      value => resumed.push(value), {resumeHistory});
    await settle();
    resolveState({coinsGiven:0, position});
    await settle();
    assert.equal(player.currentTime, expected, id);
    assert.deepEqual(resumed, expected ? [expected] : []);
    player.currentTime = 15;
    player.dispatchEvent(new Event('pause'));
    await settle();
    assert.ok(calls.some(c => c.url === '/videos/' + id + '/progress' && c.body.value === 15));
    dispose();
  }
  console.log('PASS: autoplay ignores history, manual resume skips completed videos, new progress is saved');
  console.log('PASS: video session progress isolation, final progress save, countdown cleanup and stale state protection');

  vm.runInContext(source.slice(source.indexOf('function videoFavoriteInteraction('), source.indexOf('function setupVideoInteractions(')), context);
  for (const change of ['none', 'existing', 'created']) {
    const panel = new Element(), writes = [];
    panel.open = true;
    let ready;
    context.interactionPanel = (_, build) => {
      ready = build(panel, new Element(), () => { panel.open = false; });
    };
    context.interaction = async (_, method, data) => {
      if (!method) return [{id:'existing', selected:true, count:3}];
      writes.push({method, data});
      if (method === 'POST') return {folder:{id:'created', selected:true, count:1}, state:{enabled:true}};
      return {enabled:true};
    };
    context.videoFavoriteInteraction('/videos/A/folders', context.currentAccount.uid, () => {});
    await ready;
    const [list, add, editor, footer] = panel.children;
    const [confirm] = footer.children;
    assert.equal(confirm.disabled, true);
    add.onclick();
    editor.children[2].children[0].value = 'new folder';
    await editor.onsubmit({preventDefault(){}});
    assert.equal(list.children[0].children[0].checked, true);
    assert.equal(confirm.disabled, false);
    if (change !== 'none') {
      const box = list.children[change === 'created' ? 0 : 1].children[0];
      box.checked = false;
      box.onchange();
    }
    await confirm.onclick();
    assert.equal(panel.open, false);
    assert.equal(writes[0].method, 'POST');
    assert.equal(writes.length, change === 'none' ? 1 : 2);
    if (change !== 'none') {
      assert.equal(writes[1].method, 'PUT');
      assert.deepEqual(Array.from(writes[1].data.changes, item => ({...item})), [{id:change, enabled:false}]);
    }
  }
  console.log('PASS: confirm after folder creation closes or saves only subsequent changes');
})().catch(error => { console.error(error); process.exitCode = 1; });
