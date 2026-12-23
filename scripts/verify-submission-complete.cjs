const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const source = fs.readFileSync('src/main/resources/static/studio-upload.js', 'utf8');
const completeSource = source.slice(source.indexOf('function uploadSubmissionComplete('), source.indexOf('function uploadControlIcon('));

async function completion({ failure = false, reload = false } = {}) {
  const elements = [], requests = [], timers = [];
  let resolveRequest, rejectRequest;
  const request = new Promise((resolve, reject) => { resolveRequest = resolve; rejectRequest = reject; });
  function node(tag, cls, text) {
    const element = { tag, cls, textContent: text, children: [], hidden: false,
      classList: { add() {} }, setAttribute() {}, addEventListener() {},
      append(...children) { this.children.push(...children); },
      replaceChildren(...children) { this.children = children; }
    };
    elements.push(element);
    return element;
  }
  const group = (cls, ...children) => { const element = node('div', cls); element.append(...children); return element; };
  const context = { node, group, panel: (...children) => group('panel', ...children),
    link: (href, text) => Object.assign(node('a', '', text), { href }),
    URL, URLSearchParams, location: { href: 'http://localhost/studio/upload?submission=task', search: '?submission=task' },
    setTimeout: callback => { timers.push(callback); return timers.length; }, clearTimeout() {},
    api: (path, options) => { requests.push({ path, options }); return request; }
  };
  vm.createContext(context);
  vm.runInContext(completeSource, context);
  context.uploadSubmissionComplete('task', reload ? undefined : { get: () => 'my-video' }, 'csrf');
  const tabs = elements.find(element => element.cls === 'upload-tabs');
  assert.equal(tabs.children.length, 1);
  assert.equal(tabs.children[0].textContent, '视频投稿');
  const heading = elements.find(element => element.tag === 'h2');
  assert.equal(heading.textContent, '正在接收投稿…');
  if (failure) rejectRequest(new Error('rejected')); else resolveRequest({ state: 'processing', task: 'task' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(heading.textContent, failure ? '稿件接收失败' : '稿件投递成功');
  assert.equal(elements.find(element => element.cls === 'upload-success-toast').hidden, failure || reload);
  assert.equal(elements.find(element => element.cls === 'upload-success-image').src, '/assets/upload-success-hd.png');
  assert.equal(requests.length, 1);
  if (!failure) assert(elements.some(element => element.textContent === '查看进度' && element.href === '/studio/videos?state=pending'));
}

(async () => {
  await completion();
  await completion({ reload: true });
  await completion({ failure: true });
  console.log('Submission UI checks passed: completion page, direct pending-list link, reload and failed receipt.');
})().catch(error => { console.error(error); process.exitCode = 1; });
