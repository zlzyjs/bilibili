// Loaded before studio.js. The studio router owns the lifetime of this view.
async function studioDiscussion(bullet) {
  const noun = bullet ? '弹幕' : '评论';
  const endpoint = '/discussion/' + (bullet ? 'danmaku' : 'comments');
  const videos = await api('/discussion/videos');
  const view = node('section', 'studio-panel discussion');
  const list = node('div', 'dc-list');
  const foot = node('footer', 'dc-footer');
  const status = node('div', 'dc-status');
  status.setAttribute('role', 'status');
  const filters = { video: '', q: '', page: 0, sort: 'latest' };
  const selected = new Set();
  const controls = new Map();
  const eligible = item => !item.closed && String(item.uid) !== String(account.uid);
  const interaction = '/api/interactions/';
  let revision = 0;
  let busy = false;
  let disposed = false;
  view.addEventListener('studio:leave', () => { disposed = true; revision++; });

  function button(label, click, cls = '') {
    const b = node('button', cls, label);
    b.type = 'button';
    b.onclick = click;
    return b;
  }

  function searchBox(placeholder, onSearch) {
    const form = node('form','dc-search');
    const input = node('input');
    input.type = 'search';
    input.placeholder = placeholder;
    input.maxLength = 100;
    input.setAttribute('aria-label', placeholder);
    const submit = node('button');
    submit.setAttribute('aria-label','搜索');
    form.append(input, submit);
    form.onsubmit = event => { event.preventDefault(); onSearch(input.value.trim()); };
    input.oninput = () => { if (!input.value) onSearch(''); };
    return form;
  }

  const header = node('header');
  const defaultVideo = bullet ? '最近弹幕' : '全部视频';
  header.append(node('strong','',bullet ? '稿件弹幕' : '用户可见评论'),
    searchBox(bullet ? '搜索弹幕关键字' : '搜索视频评论', q => reload({ q })));
  const filtersBar = node('div','dc-filters');
  const picker = node('details','dc-picker');
  const summary = node('summary','',defaultVideo);
  const dropdown = node('div');
  const choices = node('div','dc-options');
  function filterVideos(q) {
    choices.replaceChildren();
    for (const v of [{id:'', title:defaultVideo}, ...videos]) {
      if (v.id && !v.title.toLowerCase().includes(q.toLowerCase())) continue;
      const option = button(v.title, () => {
        summary.textContent = v.title;
        picker.open = false;
        reload({video:v.id});
      });
      option.title = v.title;
      option.setAttribute('aria-pressed', String(filters.video === v.id));
      choices.append(option);
    }
  }
  const findVideo = searchBox('输入视频搜索关键字', filterVideos);
  const videoInput = findVideo.querySelector('input');
  videoInput.oninput = () => filterVideos(videoInput.value.trim());
  picker.ontoggle = () => {
    if (picker.open) {
      videoInput.value = '';
      filterVideos('');
      videoInput.focus();
    }
  };
  picker.onkeydown = event => { if (event.key === 'Escape') { picker.open = false; summary.focus(); } };
  picker.onfocusout = event => {
    if (event.relatedTarget && !picker.contains(event.relatedTarget)) picker.open = false;
  };
  view.addEventListener('click', event => { if (!picker.contains(event.target)) picker.open = false; });
  dropdown.append(findVideo, choices);
  picker.append(summary, dropdown);

  function checkbox(label) {
    const input = node('input');
    input.type = 'checkbox';
    input.setAttribute('aria-label',label);
    return input;
  }
  const all = checkbox('全选');
  const remove = button(bullet ? '删除弹幕' : '删除', () => moderate([...selected],false),'dc-btn');
  const sorts = node('div','dc-sorts');
  let report;
  if (bullet) {
    view.classList.add('dc-danmaku');
    filtersBar.append(remove,picker);
    view.append(header,filtersBar,status,list,foot);
  } else {
    const bar = node('div','dc-bar');
    const label = node('label');
    label.append(all,'全选');
    report = button('举报', () => moderate([...selected],true),'dc-btn');
    for (const [sort,text] of Object.entries({latest:'最近发布',likes:'点赞最多',replies:'回复最多'})) {
      const choice = button(text, () => reload({sort}));
      choice.value = sort;
      sorts.append(choice);
    }
    filtersBar.append(node('span','','视频评论'),picker);
    bar.append(label,report,remove,sorts);
    view.append(header,filtersBar,bar,status,list,foot);
  }
  all.onchange = () => {
    selected.clear();
    if (all.checked) for (const item of controls.keys()) selected.add(item);
    sync();
  };
  function sync() {
    all.disabled = !controls.size || busy;
    all.checked = !!selected.size && selected.size === controls.size;
    all.indeterminate = !!selected.size && !all.checked;
    for (const [item, box] of controls) box.checked = selected.has(item);
    remove.disabled = busy || !selected.size;
    if (report) report.disabled = busy || ![...selected].some(eligible);
  }

  function profile(item, avatar) {
    const a = link('/space/' + item.uid, avatar ? null : item.name, avatar ? 'dc-avatar' : '');
    a.target = '_blank';
    if (avatar) {
      const img = node('img');
      img.alt = item.name;
      img.onerror = () => { img.onerror = null; img.src = '/assets/guest-avatar.gif'; };
      img.src = '/api/authors/' + item.uid + '/avatar';
      a.append(img);
    }
    return a;
  }

  function message(item) {
    const body = node('div','dc-message');
    const content = link('/video/' + item.video + '?' + new URLSearchParams({[item.kind]:item.id}),item.text);
    if (item.image) {
      const img = node('img');
      img.src = interaction + 'comments/' + item.id + '/image';
      img.alt = '评论图片';
      content.append(img);
    }
    body.append(content);
    return body;
  }

  function byline(item) {
    const info = node('div','dc-info');
    if (item.charged || item.fan) info.append(node('span','dc-badge',item.charged ? '已充电' : '粉丝'));
    info.append(profile(item,false));
    if (item.parentId) {
      const name = '@' + (item.parentName || '账号已注销');
      const target = item.parentUid ? profile({uid: item.parentUid, name}, false) : node('span', '', name);
      info.append(' 回复 ', target, '的评论');
    }
    return info;
  }

  function contextToggle(item, box) {
    const toggle = button('查看评论', async () => {
      box.hidden = !box.hidden;
      toggle.setAttribute('aria-expanded',String(!box.hidden));
      toggle.textContent = box.hidden ? '查看评论' : '收起评论';
      if (box.hidden || box.childElementCount) return;
      toggle.disabled = true;
      const params = new URLSearchParams({video:item.video,kind:item.parentKind,focus:item.parentId});
      try {
        const {items:[parent]} = await api(endpoint + '?' + params);
        if (!parent) {
          box.append(node('span','','评论已不可见'));
          return;
        }
        const line = node('div','dc-quote');
        const detail = node('div');
        detail.append(byline(parent), message(parent), node('time','',iso(parent.time)));
        line.append(profile(parent,true),detail);
        box.append(line);
      } catch (error) {
        status.textContent = error.message;
        box.hidden = true;
        toggle.textContent = '查看评论';
        toggle.setAttribute('aria-expanded','false');
      } finally { toggle.disabled = false; }
    },'dc-toggle');
    toggle.setAttribute('aria-expanded','false');
    return toggle;
  }

  function selection(item) {
    const box = checkbox('选择' + item.name + '的' + noun);
    controls.set(item,box);
    box.onchange = () => { if (box.checked) selected.add(item); else selected.delete(item); sync(); };
    return box;
  }

  function likeButton(item) {
    const like = button('', async () => {
      like.disabled = true;
      try {
        const state = await fanMutation(interaction+'likes/'+item.kind+'/'+item.id,'PUT',{enabled:!item.liked});
        item.liked = state.enabled;
        item.likes = state.count;
        showLikes();
      } catch (error) { status.textContent = error.message; }
      finally { like.disabled = item.closed; }
    },'dc-like');
    const icon = svg('svg',{viewBox:'0 0 24 24','aria-hidden':'true'});
    icon.append(svg('path',{d:'M7 21H3V9h4m0 12V9l5-7c3 0 3 3 2 7h5q3 0 2 4l-2 6q-.5 2-3 2Z'}));
    function showLikes() {
      like.setAttribute('aria-pressed',String(item.liked));
      like.setAttribute('aria-label',item.liked ? '取消点赞' : '点赞');
      like.replaceChildren(icon,bullet || item.likes ? String(item.likes) : '');
    }
    showLikes();
    like.disabled = item.closed;
    return like;
  }

  function danmakuLink(item) {
    const style = item.danmaku;
    const query = new URLSearchParams({ danmaku: item.id, at: style.timestamp });
    const linkText = link('/video/' + item.video + '?' + query,item.text,'dm-content');
    const tip = node('div','dm-tip');
    tip.hidden = true;
    tip.id = 'dm-tip-' + item.id;
    tip.setAttribute('role','tooltip');
    linkText.setAttribute('aria-describedby',tip.id);
    const swatch = node('span','dm-swatch');
    swatch.style.backgroundColor = /^#[0-9a-f]{6}$/i.test(style.color) ? style.color : '#fff';
    const meta = node('div','dm-meta');
    const modes = {scroll:'滚动',top:'顶端',bottom:'底端'};
    meta.append('样式：',swatch,node('span','',style.size === 'small' ? '20' : '25'),
      node('span','',modes[style.mode] || '滚动'));
    tip.append(node('div','',item.text),meta);
    function positionTip() {
      tip.hidden = false;
      const rect = linkText.getBoundingClientRect();
      const x = rect.left + (rect.width - tip.offsetWidth)/2;
      tip.style.left = Math.max(8,Math.min(x,innerWidth-tip.offsetWidth-8)) + 'px';
      tip.style.top = (rect.bottom+tip.offsetHeight+12 < innerHeight
        ? rect.bottom+5 : Math.max(8,rect.top-tip.offsetHeight-5)) + 'px';
    }
    function hide() {
      tip.hidden = true;
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
    }
    function show() {
      positionTip();
      window.addEventListener('scroll', hide, true);
      window.addEventListener('resize', hide);
    }
    linkText.onmouseenter = linkText.onfocus = show;
    linkText.onmouseleave = linkText.onblur = hide;
    linkText.onkeydown = event => { if (event.key === 'Escape') hide(); };
    const body = node('div','dm-body');
    body.append(linkText,tip,node('small','','视频：' + item.title));
    return body;
  }

  function danmakuTable(items) {
    const table = node('table','dm-table');
    table.setAttribute('aria-label','稿件弹幕');
    const head = table.createTHead().insertRow();
    function heading(label,asc,desc) {
      const th = node('th');
      th.scope = 'col';
      if (asc) {
        const order = filters.sort===asc ? 'ascending' : filters.sort===desc ? 'descending' : 'none';
        th.setAttribute('aria-sort',order);
        th.append(button(label, () => reload({sort:filters.sort===desc ? asc : desc}),'dm-sort'));
      } else th.append(label);
      head.append(th);
    }
    heading(all);
    heading('发送者');
    heading('播放时间','position','positionDesc');
    heading('弹幕内容');
    heading('点赞','fewest','likes');
    heading('发送时间','oldest','latest');
    heading('操作');
    const body = table.createTBody();
    for (const item of items) {
      const tr = body.insertRow();
      const seconds = item.danmaku.timestamp;
      const playback = [Math.floor(seconds/60),seconds%60].map(n=>String(n).padStart(2,'0')).join(':');
      const [date,time] = iso(item.time).split(' ');
      tr.insertCell().append(selection(item));
      tr.insertCell().append(profile(item,false));
      tr.insertCell().textContent = playback;
      tr.insertCell().append(danmakuLink(item));
      tr.insertCell().append(likeButton(item));
      tr.insertCell().append(date,node('br'),time || '');
      tr.insertCell().append(button('删除', () => moderate([item],false),'dm-delete'));
    }
    return table;
  }

  function row(item) {
    const article = node('article');
    const box = selection(item);
    const main = node('div','dc-main');
    const info = byline(item);
    main.append(info);
    if (item.parentId) {
      const context = node('div','dc-context');
      context.hidden = true;
      info.append(contextToggle(item,context));
      main.append(context);
    }
    const actions = node('div','dc-actions');
    actions.append(node('time','',iso(item.time)));
    main.append(message(item),actions);
    if (item.closed) actions.append(node('span','','评论区已关闭'));
    else {
      actions.append(likeButton(item),button('回复', () => reply(main,item)));
      if (eligible(item)) actions.append(button('举报', () => moderate([item],true),'dc-hover'));
    }
    actions.append(button('删除', () => moderate([item],false),'dc-hover'));
    const video = link('/video/'+item.video,null,'dc-video');
    video.target = '_blank';
    video.title = item.title;
    const cover = node('img');
    cover.alt = '';
    cover.src = '/api/studio/videos/'+item.video+'/cover';
    video.append(cover,node('span','',item.title));
    article.append(box,profile(item,true),main,video);
    return article;
  }

  function reply(main,item) {
    const existing = main.querySelector('form');
    if (existing) return existing.remove();
    const form = node('form','dc-reply');
    const input = node('textarea');
    input.placeholder = '回复 @' + item.name;
    input.maxLength = 1000;
    input.required = true;
    const send = node('button','dc-btn','发送');
    const error = node('span');
    form.append(input,button('取消', () => form.remove()),send,error);
    form.onsubmit = async event => {
      event.preventDefault();
      if (!input.value.trim() || send.disabled) return;
      send.disabled = true;
      try {
        await fanMutation(interaction+'replies/'+item.kind+'/'+item.id,'POST',{value:input.value.trim(),tags:[]});
        if (form.isConnected) await reload({},'回复成功');
      } catch (failure) { error.textContent = failure.message; }
      finally { send.disabled = false; }
    };
    main.append(form);
    input.focus();
  }

  async function moderate(items, reporting) {
    if (busy) return;
    const targets = reporting ? items.filter(eligible) : items;
    if (!targets.length) return;
    if (reporting) {
      const single = targets.length === 1 && items.length === 1 ? targets[0] : null;
      const dialog = showCommentReport({
        kinds: [...new Set(targets.map(item => item.kind))],
        author: single && single.name !== '账号已注销' ? single.name : null,
        count: targets.length,
        skipped: items.length - targets.length,
        reasonsFor: kind => api(interaction + 'reports/' + kind + '/reasons'),
        submit: (payload, close) => applyModeration(targets, payload, close)
      });
      const close = () => dialog.close();
      view.addEventListener('studio:leave', close, {once:true});
      dialog.addEventListener('close', () => view.removeEventListener('studio:leave', close), {once:true});
      return;
    }
    const modal = node('dialog','studio-modal dc-dialog');
    const form = node('form');
    const submit = node('button','dc-delete-confirm','确认删除');
    const cancel = button('取消', () => modal.close(),'dc-delete-cancel');
    cancel.autofocus = true;
    const close = button('', () => modal.close(),'dc-delete-close');
    close.setAttribute('aria-label','关闭');
    const single = targets.length === 1;
    const heading = node('h2','','确认删除' + (single ? '这条' : '选中的 ' + targets.length + ' 条') + noun + '？');
    heading.id = 'dc-delete-heading';
    const icon = svg('svg',{viewBox:'0 0 24 24','aria-hidden':'true'});
    icon.append(svg('path',{d:'M3.5 6h17M9 6V3h6v3M6 6l1 13a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-13M10 10v7m4-7v7'}));
    const mark = node('span','dc-delete-mark');
    mark.append(icon);
    heading.prepend(mark);
    const note = node('p','',bullet ? '删除后，弹幕将不再显示在视频中。' : '删除后，评论及其下的回复将不再显示。');
    note.id = 'dc-delete-note';
    modal.setAttribute('aria-labelledby',heading.id);
    modal.setAttribute('aria-describedby',note.id);
    form.append(heading,close,note);
    if (single) {
      const item = targets[0];
      const preview = node('div','dc-delete-preview');
      preview.append(node('span','',item.name + '：'),item.text || '［图片］');
      form.append(preview);
    }
    const actions = node('div','dc-delete-actions');
    actions.append(cancel,submit);
    form.append(actions);
    modal.append(form);
    view.append(modal);
    modal.onclose = () => modal.remove();
    modal.showModal();
    form.onsubmit = async event => {
      event.preventDefault();
      if (submit.disabled) return;
      submit.disabled = cancel.disabled = close.disabled = true;
      submit.textContent = '删除中…';
      modal.oncancel = e => e.preventDefault();
      await applyModeration(targets, null, () => modal.close());
    };
  }

  async function applyModeration(targets, payload, close) {
    if (busy || disposed) return;
    busy = true;
    sync();
    const errors = [];
    // Remove descendants first so removing a parent cannot invalidate a selected reply.
    if (!payload) targets.sort((a,b) => Number(b.kind==='reply')-Number(a.kind==='reply') ||
      b.id.length-a.id.length || b.id.localeCompare(a.id));
    for (const entry of targets) {
      if (disposed) break;
      const key = entry.kind+'/'+entry.id;
      try {
        if (payload) await fanMutation(interaction+'reports/'+key,'POST',payload(entry.kind));
        else await fanMutation('/discussion/'+key,'DELETE');
      } catch (error) { errors.push(error.message); }
    }
    busy = false;
    sync();
    if (disposed) return;
    if (payload && targets.length === 1 && errors.length) throw new Error(errors[0]);
    close();
    const result = (payload ? '举报' : '删除')+'成功 '+(targets.length-errors.length)+' 条';
    await reload({page:filters.page},result+(errors.length ? '，失败 '+errors.length+' 条。'+[...new Set(errors)].join('。') : ''));
  }

  function pagination(total) {
    const pages = Math.ceil(total/20);
    const current = filters.page;
    const nav = node('nav');
    if (current) nav.append(button('上一页', () => reload({page:current-1})));
    const start = Math.max(0, Math.min(current-2,pages-5));
    for (let p=start;p<Math.min(pages,start+5);p++) {
      const b = button(String(p+1), () => reload({page:p}));
      if (p===current) b.setAttribute('aria-current','page');
      nav.append(b);
    }
    if (current+1<pages) nav.append(button('下一页', () => reload({page:current+1})));
    nav.append(node('span','','共'+pages+'页 / '+total+'个'));
    foot.replaceChildren(node('div','','仅展示最近的50000条'+noun),nav);
  }

  async function reload(changes,notice='') {
    const token = ++revision;
    Object.assign(filters,{page:0},changes);
    selected.clear();
    controls.clear();
    sync();
    for (const b of sorts.children) b.setAttribute('aria-pressed',String(b.value===filters.sort));
    list.inert = foot.inert = true;
    list.setAttribute('aria-busy','true');
    status.textContent = list.childElementCount ? '' : '加载中…';
    try {
      const data = await api(endpoint+'?'+new URLSearchParams(filters));
      if (token !== revision) return;
      if (!data.items.length && filters.page) return reload({},notice);
      status.textContent = notice;
      if (bullet) list.replaceChildren(danmakuTable(data.items));
      else list.replaceChildren(...data.items.map(row));
      if (!data.items.length) list.append(node('p','dc-empty','暂无相关'+noun));
      pagination(data.total);
      sync();
      if ('page' in changes && !notice) window.scrollTo(0,0);
    } catch (error) {
      if (token === revision) {
        list.replaceChildren();
        foot.replaceChildren();
        status.replaceChildren(error.message,button('重试',()=>reload({...filters}),'dc-toggle'));
      }
    } finally {
      if (token === revision) {
        list.inert = foot.inert = false;
        list.removeAttribute('aria-busy');
      }
    }
  }

  await reload({});
  return [view];
}
