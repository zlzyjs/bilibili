const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('src/main/resources/static/home.js', 'utf8');
const code = source.slice(source.indexOf('function observeHeaderPin('), source.indexOf('function setupChannelNavigation('));
const window = new EventTarget();
const document = new EventTarget();
const frames = [];
let onResize;
const context = {
  window, document,
  requestAnimationFrame(callback) { frames.push(callback); return frames.length; },
  ResizeObserver: class {
    constructor(callback) { onResize = callback; }
    observe(element) { assert.equal(element, target); }
  },
};
let bottom = 180;
const target = { getBoundingClientRect: () => ({ bottom }) };
vm.runInNewContext(code, context);
let home = true;
let headerHeight = 64;
let pinned;
context.observeHeaderPin(target, value => { pinned = home && value <= headerHeight; });
assert.equal(pinned, false, 'Header starts unpinned at the top');

const flush = () => { while (frames.length) frames.shift()(); };
bottom = -200;
window.dispatchEvent(new Event('scroll'));
window.dispatchEvent(new Event('scroll'));
assert.equal(frames.length, 1, 'Scroll events share one animation frame');
flush();
assert.equal(pinned, true, 'Scrolling past the header pins it');

bottom = 180;
window.dispatchEvent(new Event('scroll'));
flush();
assert.equal(pinned, false, 'Jumping back to the top clears the pinned state');

bottom = 64;
window.dispatchEvent(new Event('scroll'));
flush();
assert.equal(pinned, true, 'The threshold itself pins the header');
bottom = 64.5;
window.dispatchEvent(new Event('scroll'));
flush();
assert.equal(pinned, false, 'Returning across the threshold clears the state');

bottom = -200;
window.dispatchEvent(new Event('pageshow'));
flush();
assert.equal(pinned, true, 'Restored scroll positions update the header');
home = false;
document.dispatchEvent(new Event('channelchange'));
flush();
assert.equal(pinned, false, 'Switching to a category hides the home channel bar');
home = true;
window.dispatchEvent(new Event('popstate'));
flush();
assert.equal(pinned, true, 'Browser back updates the home channel bar');

bottom = 70;
window.dispatchEvent(new Event('scroll'));
flush();
assert.equal(pinned, false);
headerHeight = 80;
window.dispatchEvent(new Event('resize'));
flush();
assert.equal(pinned, true, 'Resizing uses the current navigation height');
bottom = 200;
onResize();
flush();
assert.equal(pinned, false, 'Layout changes also refresh the pinned state');
console.log('PASS: header pinning handles scrolling, boundaries, navigation, restoration, and resizing');

// Exercise the real home channel bar so it cannot appear over the banner
// or duplicate the original categories while they remain below the header.
{
  class Element extends EventTarget {
    children = [];
    hidden = false;
    offsetTop = 0;
    offsetHeight = 28;
    style = { setProperty() {} };
    classList = { toggle() {} };
    append(...children) { this.children.push(...children); }
    setAttribute() {}
    contains() { return false; }
    cloneNode() { return new Element(); }
  }
  let headerPinned = false;
  let channelBottom = 400;
  let channelNav;
  let update;
  const header = {
    offsetHeight: 64,
    classList: { contains: () => headerPinned },
    after(nav) { channelNav = nav; },
  };
  const channels = { querySelector: () => new Element() };
  const page = {
    home: true,
    document: Object.assign(new EventTarget(), {
      querySelector: selector => selector === '.navbar' ? header : channels,
    }),
    node: () => new Element(),
    link: () => new Element(),
    icon: () => new Element(),
    ResizeObserver: class { observe() {} },
    observeHeaderPin(target, callback) {
      assert.equal(target, channels);
      update = () => callback(channelBottom);
      update();
    },
  };
  const setup = source.slice(source.indexOf('function setupHomeChannelBar('), source.indexOf('async function loadCategories('));
  vm.runInNewContext(setup, page);
  page.setupHomeChannelBar([{ id: 1, name: '知识' }]);
  assert.equal(channelNav.hidden, true, 'No floating categories over the banner');
  channelBottom = 64;
  update();
  assert.equal(channelNav.hidden, true, 'The category bar requires a pinned main header');
  headerPinned = true;
  update();
  assert.equal(channelNav.hidden, false, 'Categories appear once both pinning conditions hold');
  assert.equal(channelNav.style.top, '64px', 'The category bar touches the main header');
  channelBottom = 200;
  update();
  assert.equal(channelNav.hidden, true, 'Visible original categories hide the floating copy');
  channelBottom = -100;
  update();
  assert.equal(channelNav.hidden, false);
  page.home = false;
  update();
  assert.equal(channelNav.hidden, true, 'Category pages hide the home floating copy');
  page.home = true;
  headerPinned = false;
  update();
  assert.equal(channelNav.hidden, true, 'A stale threshold cannot show categories over the banner');
  console.log('PASS: floating categories require the pinned header and hidden original categories');
}
