// Run with node scripts/verify-studio-discussion.cjs [Chromium executable]. No application server or DB.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {spawnSync} = require('node:child_process');
const {pathToFileURL} = require('node:url');
const assert = require('node:assert/strict');
const read = file => fs.readFileSync(path.join(__dirname,'../src/main/resources/static',file),'utf8');
const studio = read('studio.js');
const helpers = ['node','link','select','svg'].map(name => {
  const start = studio.indexOf('function '+name+'(');
  assert(start >= 0);
  return studio.slice(start,studio.indexOf('\n}', start)+2);
}).join('\n');

async function verify() {
  const one = selector => document.querySelector(selector);
  const all = selector => Array.from(document.querySelectorAll(selector));
  const tick = () => new Promise(resolve => setTimeout(resolve,10));
  const check = (ok,label) => { if (!ok) throw Error(label); };
  const [view] = await studioDiscussion(false);
  const nav = one('.studio-nav');
  for (const section of ['fans','comments','danmaku']) {
    check(nav.querySelector(':scope > a[href="/studio/'+section+'"] svg'),'peer navigation '+section);
  }
  check(!nav.textContent.includes('粉丝互动'),'no extra group');
  const fans = document.createElement('section');
  fans.className = 'studio-panel studio-fans';
  one('main').append(fans);
  const frame = panel => [getComputedStyle(nav).backgroundColor,nav.offsetWidth,
    getComputedStyle(panel).padding,getComputedStyle(panel).border,getComputedStyle(one('main')).padding].join('|');
  const original = frame(fans);
  fans.remove();
  one('main').append(view);
  check(frame(view)===original,'same frame as fans');
  const rows = all('article');
  check(rows.length===4,view.textContent);
  const master = one('.dc-bar input'), firstBox = rows[0].querySelector('input');
  check(master.offsetWidth===14 && firstBox.offsetWidth===16,'checkbox sizes');
  check(master.getBoundingClientRect().left===firstBox.getBoundingClientRect().left,'checkbox alignment');
  firstBox.click();
  check(master.indeterminate && getComputedStyle(master).backgroundImage.includes('gradient'),'partial selection');
  check(getComputedStyle(firstBox).backgroundImage.includes('svg') && getComputedStyle(firstBox).backgroundColor==='rgb(45, 181, 229)','row checkmark');
  master.click();
  check(master.checked && getComputedStyle(master).backgroundColor==='rgb(0, 161, 214)','select all color');
  master.click();
  check(rows[0].querySelector('.dc-avatar').getAttribute('href')==='/space/1','avatar');
  check(rows[0].querySelectorAll('.dc-hover').length===1,'own comment');
  check(rows[1].querySelectorAll('.dc-hover').length===2,'other comment');
  check(rows[2].querySelectorAll('button').length===1 && rows[2].querySelector('button').textContent==='删除','closed');
  check(getComputedStyle(rows[1].querySelector('.dc-hover')).opacity==='0','hover');
  check(rows[0].querySelector('.dc-info').textContent.includes('测试作者 回复 @测试作者的评论'),'reply participants');
  check(!rows[1].querySelector('.dc-toggle') && !view.textContent.includes('查看回复'),'parent preview only');
  check(rows[0].querySelector('.dc-message a').getAttribute('href')==='/video/123?reply=1','reply link');
  check(rows[1].querySelector('.dc-message a').getAttribute('href')==='/video/123?comment=2','comment link');
  rows[0].querySelector('.dc-toggle').click();
  await tick();
  check(one('.dc-quote').textContent.includes('原文'),'parent');
  rows[0].querySelector('.dc-toggle').click();
  check(one('.dc-context').hidden,'collapse');
  check(one('.dc-quote .dc-message a').getAttribute('href')==='/video/123?comment=2','parent link');
  rows[1].querySelector('.dc-hover').click();
  await tick();
  check(one('.comment-report-dialog .report-check').checked,'shared report block option');
  one('.comment-moderation-cancel').click();
  await tick();
  rows[1].querySelector('.dc-like').click();
  await tick();
  check(calls[0][0].endsWith('/likes/comment/2') && calls[0][2].enabled,'like');
  rows[1].querySelector('.dc-actions button:nth-of-type(2)').click();
  one('.dc-reply textarea').value='回复内容';
  one('.dc-reply').requestSubmit();
  await tick();
  check(calls[1][0].endsWith('/replies/comment/2'),'reply');
  one('.dc-bar input').click();
  one('.dc-bar button').click();
  await tick();
  check(all('.comment-report-dialog .report-radio').length===2,'mixed reasons');
  check(!one('.comment-report-block'),'no implicit batch blocking');
  for(const radio of all('dialog .report-radio')) radio.click();
  one('dialog[open] form').requestSubmit();
  await tick();
  check(calls.length===4 && calls[2][0].endsWith('/reports/comment/2') && calls[3][0].endsWith('/reports/reply/4'),'eligible only');
  one('.dc-bar input').click();
  all('.dc-bar>.dc-btn')[1].click();
  one('dialog[open] form').requestSubmit();
  await tick();
  check(calls.length===8 && calls.slice(4).every(([url,method])=>url.startsWith('/discussion/') && method==='DELETE'),'delete');
  one('.dc-picker summary').click();
  await tick();
  const before = one('article');
  all('.dc-options button')[1].click();
  check(one('article')===before,'keep rows until fetch completes');
  await tick();
  check(one('article')!==before && one('.studio-nav')===nav,'replace results only');
  check(last.includes('video=123'),'video');
  all('.dc-sorts button')[2].click();
  await tick();
  check(last.includes('sort=replies'),'sort');
  const search=one('header input');
  search.value='abc';
  search.form.requestSubmit();
  await tick();
  check(last.includes('q=abc'),'search');
  const [bullets]=await studioDiscussion(true);
  one('main').replaceChildren(bullets);
  check(last.startsWith('/discussion/danmaku?') && one('header strong').textContent==='稿件弹幕','danmaku');
  check(!/举报|属性|高级筛选|全部视频|全部弹幕|查看评论/.test(bullets.textContent),'only manuscript controls');
  check(one('.dc-picker summary').textContent==='最近弹幕','recent');
  check(all('th').map(t=>t.textContent).join('|')==='|发送者|播放时间|弹幕内容|点赞|发送时间|操作','columns');
  check(all('tbody td')[2].textContent==='00:18' && one('.dm-content').getAttribute('href')==='/video/123?danmaku=1&at=18','danmaku id and playback time');
  const target = one('.dm-content'), tip = one('.dm-tip');
  target.dispatchEvent(new MouseEvent('mouseenter'));
  check(!tip.hidden && tip.textContent==='为深深打call样式：25底端','hover style');
  check(getComputedStyle(one('.dm-swatch')).backgroundColor==='rgb(0, 161, 214)','color');
  check(tip.getBoundingClientRect().top>=target.getBoundingClientRect().bottom,'tooltip below');
  target.dispatchEvent(new MouseEvent('mouseleave'));
  check(tip.hidden,'hide tooltip');
  one('.dm-sort').click();
  await tick();
  check(last.includes('sort=positionDesc'),'playback descending');
  one('.dm-sort').click();
  await tick();
  check(last.includes('sort=position&') || last.endsWith('sort=position'),'playback ascending');
  one('.dc-picker summary').click();
  await tick();
  all('.dc-options button')[1].click();
  await tick();
  check(last.includes('video=123') && one('.dc-picker summary').textContent==='测试视频','danmaku filter');
  one('.dm-delete').click();
  check(one('.dc-delete-preview').textContent.includes('为深深打call'),'single deletion preview');
  check(document.activeElement===one('.dc-delete-cancel'),'safe default focus');
  const beforeCancel = calls.length;
  one('.dc-delete-close').click();
  await tick();
  check(!one('dialog[open]') && calls.length===beforeCancel,'dismiss without mutation');
  one('.dm-delete').click();
  one('dialog[open] form').requestSubmit();
  await tick();
  check(calls.at(-1)[0]==='/discussion/danmaku/1','single deletion');
  one('thead input').click();
  one('.dc-filters>.dc-btn').click();
  const batch = one('.dc-dialog[open]');
  check(batch.querySelector('h2').textContent.includes('2 条弹幕') && !batch.querySelector('.dc-delete-preview'),'batch deletion count');
  batch.querySelector('form').requestSubmit();
  await tick();
  check(calls.slice(-2).every(([url,method])=>url.startsWith('/discussion/danmaku/') && method==='DELETE'),'batch deletion');
  check(document.documentElement.scrollWidth<=innerWidth,'horizontal overflow');
}

const html = `<!doctype html><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<style>${read('studio.css')}\n${read('watch-comments.css')}\n${read('interactions.css')}\n${read('studio-discussion.css')}</style>
<div class="studio-shell">${read('studio.html').match(/<nav class="studio-nav"[^]*?<\/nav>/)[0]}
<main class="studio-content"></main></div><script>
${helpers}
${read('comment-report.js')}
${read('studio-discussion.js')}
const calls=[], account={uid:'1'}, iso=x=>x;
let last;
const fanMutation=async (...args)=>{ calls.push(args);return {enabled:true,count:1}; };
async function api(url){
 last=url;
 if(url.endsWith('/videos'))return [{id:'123',title:'测试视频'}];
 if(url.endsWith('/reasons'))return [{id:'7',name:'原因'}];
 const base={name:'测试作者',uid:'2',video:'123',title:'测试视频',time:'2026-12-23 18:46:31',text:'原文',kind:'comment'};
 if(url.includes('focus='))return {items:[{...base,id:'2'}],total:1};
 if(url.startsWith('/discussion/danmaku'))return {items:['1','2'].map(id=>({...base,id,kind:'danmaku',text:'为深深打call',
   likes:1,danmaku:{timestamp:18,mode:'bottom',size:'standard',color:'#00A1D6'}})),total:2};
 return {total:4,items:[{...base,id:'1',uid:'1',kind:'reply',parentId:'2',parentKind:'comment',parentName:'测试作者'},
 {...base,id:'2',replies:1},{...base,id:'3',closed:true},{...base,id:'4',kind:'reply',parentId:'2',parentKind:'comment'}]};
}
(${verify.toString()})().then(()=>document.body.textContent='PASS discussion').catch(e=>document.body.textContent='FAIL '+e.stack);
</script>`;
const browser = process.argv[2] || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const folder = fs.mkdtempSync(path.join(os.tmpdir(),'studio-view-'));
const file = path.join(folder,'test.html');
fs.writeFileSync(file,html);
try {
  const result = spawnSync(browser,['--headless','--window-size=1440,960','--disable-gpu','--disable-background-networking','--no-first-run',
    '--user-data-dir='+path.join(folder,'profile'),'--virtual-time-budget=3000','--dump-dom',pathToFileURL(file).href],
    {encoding:'utf8',windowsHide:true,timeout:45000});
  if(result.error) throw result.error;
  const output = result.stdout.split('<body>').pop();
  assert(output.startsWith('PASS discussion'),output.slice(0,450)+result.stderr.slice(-300));
  console.log('PASS discussion: owner, visitor, closed, context, like, reply, batch report/delete, filters and danmaku');
} finally {
  assert(path.dirname(path.resolve(folder)) === path.resolve(os.tmpdir()) && path.basename(folder).startsWith('studio-view-'));
  fs.rmSync(folder,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}
