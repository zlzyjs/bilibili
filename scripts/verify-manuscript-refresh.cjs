// Offline checks; no browser, database, or upload requests.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const source = fs.readFileSync('src/main/resources/static/studio.js', 'utf8').replaceAll('\r\n', '\n');

async function main() {
  let fullRenders = 0;
  let leaves = 0;
  const anchor = active => ({
    className: active ? 'is-active' : '',
    classList: { contains: name => active && name === 'is-active' },
    setAttribute() {}, removeAttribute() {}
  });
  function page(collections = false) {
    const links = [anchor(!collections), anchor(collections)];
    const input = { value: 'retained search' };
    const form = collections ? null : { hidden: false, querySelector: () => input };
    const header = {
      form, querySelectorAll: () => links,
      querySelector() { return this.form; },
      append(form) { this.form = form; }
    };
    let dispose;
    const result = {
      className: 'studio-manuscripts manuscript-list-page' + (collections ? ' studio-collections' : ''),
      children: [header, { list: true }],
      classList: { contains: name => name === 'manuscript-list-page' },
      querySelector: () => header,
      dispatchEvent() { leaves++; const handler = dispose; dispose = null; handler?.(); },
      addEventListener(_name, handler) { dispose = handler; },
      replaceChildren(...children) { this.children = children; }
    };
    return result;
  }
  const current = page();
  const header = current.children[0];
  const search = header.form;
  const context = vm.createContext({
    request: 0,
    content: { querySelector: () => current, setAttribute() {}, removeAttribute() {} },
    videos: async () => [page()],
    studioCollections: async () => [page(true)],
    setContent: () => { fullRenders++; },
    Event: class {},
  });
  vm.runInContext(source.slice(source.indexOf('async function refresh(load)'), source.indexOf('function tile(')), context);
  await context.refresh(context.videos);
  assert.equal(current.children[0], header);
  assert.equal(fullRenders, 0);
  assert.equal(leaves, 1, 'Old polling must stop when the list is replaced');
  await context.refresh(context.studioCollections);
  assert.equal(current.children[0], header);
  assert.equal(header.form, search);
  assert.equal(search.hidden, true);
  assert.equal(header.querySelectorAll()[1].className, 'is-active');
  await context.refresh(context.videos);
  assert.equal(current.children[0], header);
  assert.equal(search.hidden, false);
  assert.equal(header.querySelectorAll()[0].className, 'is-active');

  // Responses arriving out of order must not restore an older list.
  const pending = [];
  context.videos = () => new Promise(resolve => pending.push(resolve));
  const first = context.refresh(context.videos);
  const second = context.refresh(context.videos);
  const latest = page();
  pending[1]([latest]);
  await second;
  pending[0]([page()]);
  await first;
  assert.equal(current.children[1], latest.children[1]);
  assert.equal(current.children[0], header);
  assert.equal(fullRenders, 0);

  // Other pages still use the standard rendering path.
  await context.refresh(async () => [page()]);
  assert.equal(fullRenders, 1);

  // Management tab navigation must retain the existing panel during loading.
  let scrolled = 0;
  Object.assign(context, {
    account: {}, routes: { '/studio/collections': ['稿件管理', context.studioCollections] },
    location: { pathname: '/studio/collections', search: '', href: 'http://localhost/studio/collections' },
    document: { querySelectorAll: () => [], querySelector: () => null },
    manuscriptCollectionSelection: new Set(), URLSearchParams, URL, states: {}, analytics() {},
    history: { pushState() {} }, window: { scrollTo() { scrolled++; } },
    leaveStudioView() { throw Error('Management navigation must not clear the view'); }
  });
  vm.runInContext(source.slice(source.indexOf('async function renderStudioRoute()'), source.indexOf("document.addEventListener('click', event => {\n  if (event.defaultPrevented")), context);
  await context.navigateStudio('/studio/collections');
  assert.equal(scrolled, 0);
  assert.equal(current.children[0], header);
  assert.equal(search.hidden, true);
  console.log('PASS: video/draft/collection panel and header retained, route loading kept in place, stale responses ignored.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
