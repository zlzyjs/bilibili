const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('src/main/resources/static/home.js', 'utf8');
const section = (start, end) => source.slice(source.indexOf(start), source.indexOf(end));
const code = section('function node(', 'async function api(')
  + section('function shortCount(', 'async function apiRequest(')
  + section('function attachCover(', 'function status(');

class Element extends EventTarget {
  children = [];
  dataset = {};
  isConnected = true;
  append(...nodes) {
    for (const node of nodes) {
      if (typeof node === 'object') node.parentElement = this;
      this.children.push(node);
    }
  }
  prepend(node) { this.children.unshift(node); }
  remove() { this.parentElement.children = this.parentElement.children.filter(n => n !== this); }
  setAttribute(key, value) { this[key] = value; }
  removeAttribute(key) { delete this[key]; }
  play() { this.started = true; return Promise.resolve(); }
  pause() { this.paused = true; }
  load() { this.released = !this.src; }
}

for (const page of ['home', 'category', 'watching']) {
  const timers = new Set();
  const document = Object.assign(new EventTarget(), { createElement: () => new Element() });
  const ctx = {
    home: page === 'home', category: page === 'category', watching: page === 'watching',
    document, window: new EventTarget(), icon: () => new Element(),
    setTimeout(fn, ms) { assert.equal(ms, 220); timers.add(fn); return fn; },
    clearTimeout(fn) { timers.delete(fn); },
  };
  vm.runInNewContext(code, ctx);
  const make = streamUrl => ctx.card({ id: 12, duration: 125, streamUrl }).children[0];
  const enter = (target, pointerType = 'mouse') =>
    target.dispatchEvent(Object.assign(new Event('pointerenter'), { pointerType }));
  const leave = target => target.dispatchEvent(new Event('pointerleave'));
  const tick = () => {
    assert.equal(timers.size, 1);
    for (const fn of timers) { timers.delete(fn); fn(); }
  };
  const a = make('/first'), b = make('/second');
  const cover = a.children[0], time = cover.children[1].children[2];
  enter(make(null));
  enter(a, 'touch');
  assert.equal(timers.size, 0);
  enter(a);
  leave(a);
  assert.equal(timers.size, 0);
  enter(a);
  tick();
  const video = cover.children[2];
  assert.ok(video.started && video.muted && video.loop && video.playsInline && video.hidden);
  assert.equal(video.src, '/first');
  video.duration = 125;
  video.currentTime = 11.5;
  video.onplaying();
  assert.equal(video.hidden, false);
  assert.equal(time.textContent, ctx.watching ? '02:05' : '00:11/02:05');
  assert.equal(a.href, '/video/12');
  enter(b);
  assert.ok(video.paused && video.released);
  assert.equal(cover.children.length, 2);
  assert.equal(time.textContent, '02:05');
  tick();
  b.children[0].children[2].onerror();
  assert.equal(b.children[0].children.length, 2);
  enter(a);
  tick();
  leave(a);
  assert.equal(cover.children.length, 2);
  enter(b);
  document.hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(timers.size, 0);
  console.log('PASS:', page, 'card preview');
}
