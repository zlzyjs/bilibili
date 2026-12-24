const content = document.getElementById('studio-content');

function setupStudioInbox() {
  const wrap = document.querySelector('.studio-inbox-wrap');
  const trigger = wrap.querySelector('.studio-inbox');
  const menu = document.getElementById('studio-inbox-menu');
  let hideTimer;
  const show = () => {
    clearTimeout(hideTimer);
    menu.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
  };
  const hide = () => {
    clearTimeout(hideTimer);
    menu.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
  };
  wrap.addEventListener('mouseenter', show);
  wrap.addEventListener('mouseleave', () => { hideTimer = setTimeout(hide, 150); });
  const triggerBadge = node('span', 'studio-unread-badge');
  triggerBadge.hidden = true;
  trigger.append(triggerBadge);
  menu.querySelectorAll('a[href]').forEach(item => {
    const key = new URL(item.href).searchParams.get('tab');
    if (!key) return;
    item.dataset.unread = key;
    const badge = node('span', 'studio-unread-badge');
    badge.hidden = true;
    item.append(badge);
  });
  trigger.addEventListener('click', () => {
    location.href = '/messages';
  });
  trigger.addEventListener('keydown', event => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    show();
    const links = menu.querySelectorAll('a');
    links[event.key === 'ArrowUp' ? links.length - 1 : 0].focus();
  });
  wrap.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      hide();
      trigger.focus();
    }
  });
  wrap.addEventListener('focusout', event => {
    if (!wrap.contains(event.relatedTarget)) hide();
  });
  menu.addEventListener('click', event => { if (event.target.closest('a')) hide(); });
  document.addEventListener('click', event => { if (!wrap.contains(event.target)) hide(); });
  window.addEventListener('pagehide', hide);
}

setupStudioInbox();

const studioUnreadKeys = ['replies', 'mentions', 'likes', 'system', 'chat'];
async function refreshStudioInboxUnread() {
  try {
    const counts = await api('/api/message-center/unread');
    const text = count => count > 99 ? '99+' : String(count);
    let total = 0;
    for (const key of studioUnreadKeys) {
      const count = Number(counts?.[key]) || 0;
      total += count;
      const badge = document.querySelector('#studio-inbox-menu a[data-unread="' + key + '"] .studio-unread-badge');
      if (!badge) continue;
      badge.hidden = !count;
      badge.textContent = text(count);
    }
    const badge = document.querySelector('.studio-inbox > .studio-unread-badge');
    if (badge) {
      badge.hidden = !total;
      badge.textContent = text(total);
    }
  } catch {}
}

const routes = {
  '/studio/comments': ['评论管理', () => studioDiscussion(false)],
  '/studio/danmaku': ['弹幕管理', () => studioDiscussion(true)],
  '/studio/collections': ['稿件管理', studioCollections],
  '/studio/upload': ['视频投稿', uploadVideo],
  '/studio': ['首页', overview], '/studio/videos': ['稿件管理', videos],
  '/studio/analytics': ['数据概览', analytics], '/studio/fans': ['粉丝管理', fans],
  '/studio/income': ['收益中心', income], '/studio/charge': ['充电计划', charges],
};
const metrics = {
  plays: '播放量', comments: '评论', danmaku: '弹幕', likes: '点赞', shares: '分享',
  favorites: '收藏', coins: '投币', followers: '新增粉丝', visitors: '空间访客',
  total: '总收入', custom: '自定义充电', monthly: '包月充电',
};
const states = { all: '全部稿件', draft: '草稿', pending: '进行中', published: '已发布', rejected: '未通过', removed: '已下架' };

function manuscriptStateLabel(video) {
  if (video.submissionTask) return video.submissionTask.state === 'failed' ? '提交失败' : '正在提交审核';
  const published = video.publicationState === 'published';
  const original = video.visibility === 'private' ? '原版仅自己可见' : '原版仍已发布';
  if (video.state === 'rejected') return published ? '修改未通过，' + (video.visibility === 'private' ? original : '保留原版') : '投稿审核未通过';
  if (video.state === 'pending') return published ? '修改审核中，' + original : '投稿等待审核';
  if (video.state === 'published') return video.visibility === 'private' ? '仅自己可见' : '正常显示';
  return states[video.state] || video.state;
}
const overviewMetrics = {
  plays: 'play', comments: 'comment', danmaku: 'danmaku', likes: 'like',
  shares: 'share', favorites: 'favorite', coins: 'coin',
};
const number = new Intl.NumberFormat('zh-CN');
const money = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const iso = value => value ? value.replace('T', ' ').slice(0, 19) : '—';
let account;
let accountRequest;
let request = 0;

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text != null) element.textContent = text;
  return element;
}

function action(text, handler, primary = false) {
  const element = node('button', 'studio-btn' + (primary ? ' studio-primary' : ''), text);
  element.type = 'button';
  element.onclick = handler;
  return element;
}

function link(href, text, className) {
  const element = node('a', className, text);
  element.href = href;
  return element;
}

function select(label, pairs, value) {
  const element = node('select', 'studio-input');
  element.setAttribute('aria-label', label);
  for (const [key, text] of pairs) {
    const option = node('option', '', text);
    option.value = key;
    element.append(option);
  }
  element.value = value;
  return element;
}

function group(className, ...children) {
  const element = node('div', className);
  element.append(...children);
  return element;
}

function panel(...children) {
  const element = node('section', 'studio-panel');
  element.append(...children);
  return element;
}

function subheading(text, ...tools) {
  return group('studio-row', node('h2', '', text), ...tools);
}

function leaveStudioView() {
  for (const child of content.children) child.dispatchEvent(new Event('studio:leave'));
}

function setContent(...children) {
  leaveStudioView();
  if (children[0]?.classList.contains('studio-dashboard')) content.replaceChildren(...children);
  else content.replaceChildren(node('h1', '', routes[location.pathname]?.[0] || '创作中心'), ...children);
}

async function api(path, options) {
  const response = await fetch(path.startsWith('/api/') ? path : '/api/studio' + path, { cache: 'no-store', ...options });
  if (response.ok) return response.status === 204 ? null : response.json();
  const problem = await response.json().catch(() => ({}));
  const serverMessage = typeof problem.message === 'string' ? problem.message : typeof problem.detail === 'string' ? problem.detail : '';
  const fallback = response.status === 403 ? '当前账号没有操作权限' :
    response.status === 409 ? '稿件暂时无法提交，请检查是否已有审核申请或缺少视频资料' :
    response.status === 413 ? '上传文件超过服务器允许的大小' : '请求失败（HTTP ' + response.status + '），请重试';
  const error = new Error(serverMessage || fallback);
  error.status = response.status;
  throw error;
}

function guest() {
  setContent(panel(node('h2', '', '登录后进入创作中心'),
    node('p', 'studio-muted', '查看你的稿件、数据和粉丝。'),
    link('/?studio-login=' + (location.pathname === '/studio/upload' ? 'upload' : '1'), '登录', 'studio-btn studio-primary')));
}

async function refresh(load) {
  const token = ++request;
  content.setAttribute('aria-busy', 'true');
  try {
    const elements = await load();
    if (token === request) {
      const current = [videos, studioCollections].includes(load) ? content.querySelector('.manuscript-list-page') : null;
      const next = elements[0];
      if (current && next?.classList.contains('manuscript-list-page')) {
        const tabs = current.querySelector('.manuscript-tabs');
        const nextTabs = next.querySelector('.manuscript-tabs');
        const links = tabs.querySelectorAll(':scope > a');
        nextTabs.querySelectorAll(':scope > a').forEach((link, index) => {
          links[index].className = link.className;
          if (link.classList.contains('is-active')) links[index].setAttribute('aria-current', 'page');
          else links[index].removeAttribute('aria-current');
        });
        const search = tabs.querySelector('form');
        const nextSearch = nextTabs.querySelector('form');
        if (search) {
          search.hidden = !nextSearch;
          if (nextSearch) search.querySelector('input').value = nextSearch.querySelector('input').value;
        } else if (nextSearch) tabs.append(nextSearch);
        current.dispatchEvent(new Event('studio:leave'));
        current.className = next.className;
        current.replaceChildren(tabs, ...[...next.children].filter(child => child !== nextTabs));
        current.addEventListener('studio:leave', () => next.dispatchEvent(new Event('studio:leave')), { once: true });
      } else setContent(...elements);
    }
  } catch (error) {
    if (token !== request) return;
    if (error.status === 401) {
      account = undefined;
      document.getElementById('studio-account').hidden = true;
      guest();
    }
    else setContent(panel(node('p', '', error.message), action('重新加载', () => refresh(load))));
  } finally {
    if (token === request) content.removeAttribute('aria-busy');
  }
}

function tile(label, value, handler) {
  const element = handler ? node('button', 'studio-tile') : node('div', 'studio-tile');
  if (handler) {
    element.type = 'button';
    element.onclick = handler;
  }
  element.append(node('span', '', label), node('strong', '', value));
  return element;
}

function overviewIcon(symbol, className) {
  const icon = svg('svg', { viewBox: '0 0 24 24', class: className, 'aria-hidden': 'true' });
  icon.append(svg('use', { href: '/assets/studio-icons.svg#' + symbol }));
  return icon;
}

async function overview() {
  const [data, recent] = await Promise.all([
    api('/overview'),
    api('/videos').catch(() => null),
  ]);
  const cards = group('studio-cards', ...Object.entries(overviewMetrics).map(([key, symbol]) => {
    const card = key === 'plays'
      ? link('/studio/analytics?' + new URLSearchParams({ metric: key }), null, 'studio-tile')
      : node('div', 'studio-tile');
    const icon = svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
    icon.append(svg('use', { href: '/assets/studio-icons.svg#' + symbol }));
    card.append(group('studio-metric-label', group('studio-metric-icon', icon), node('span', '', metrics[key])),
      node('strong', '', number.format(data.metrics[key])));
    if (key === 'plays') card.querySelector('.studio-metric-label').append(overviewIcon('chevron', 'studio-chevron'));
    return card;
  }));
  const heading = group('studio-overview-heading', node('h2', '', '视频数据'),
    node('p', 'studio-muted', '播放量统计截至：' + data.statisticsDate + '（每日12点更新）'));
  const video = panel(group('studio-row', heading), cards);
  video.classList.add('studio-metrics');
  const audience = panel();
  audience.classList.add('studio-fan-overview');
  const arrow = link('/studio/fans', null, 'studio-fan-arrow');
  arrow.setAttribute('aria-label', '查看粉丝管理');
  arrow.append(overviewIcon('chevron', 'studio-fan-arrow-icon'));
  audience.append(group('studio-row', node('h2', '', '粉丝概览'), arrow),
    tile('粉丝总数', number.format(data.followers)),
    tile('今日粉丝数变化', (data.newFans >= 0 ? '+' : '') + number.format(data.newFans)));
  const descriptions = ['当前账号的粉丝总数',
    '12:00之前：相比昨日00:00的新增粉丝数；12:00之后：相比今日00:00新增的粉丝数'];
  for (const [index, item] of [...audience.querySelectorAll('.studio-tile')].entries()) {
    const help = node('button', 'studio-help');
    help.type = 'button';
    help.setAttribute('aria-label', descriptions[index]);
    const tooltip = node('span', 'studio-tooltip', descriptions[index]);
    tooltip.id = 'studio-fans-help-' + index;
    tooltip.setAttribute('role', 'tooltip');
    help.setAttribute('aria-describedby', tooltip.id);
    help.append(overviewIcon('help', 'studio-help-icon'), tooltip);
    item.firstChild.append(help);
  }
  const revenue = panel();
  revenue.classList.add('studio-revenue-overview');
  const revenueLink = link('/studio/income', null, 'studio-revenue-label');
  revenueLink.append(node('span', '', '充电收入'), overviewIcon('chevron', 'studio-chevron'));
  revenue.append(node('h2', '', '收益概览'),
    revenueLink,
    node('strong', 'studio-number', money.format(data.received)));
  const side = group('studio-overview-side', audience, revenue);
  const recentPanel = panel(subheading('近期稿件', link('/studio/videos', '全部稿件 ›', 'studio-btn')));
  if (recent?.items.length) {
    const list = node('ul', 'studio-recent-list');
    for (const draft of recent.items.slice(0, 4)) {
      const item = node('li');
      const destination = draft.playable ? '/video/' + encodeURIComponent(draft.id) :
        '/studio/videos?' + new URLSearchParams({ state: draft.state, q: draft.title });
      const entry = link(destination);
      entry.append(studioCover(draft), node('strong', '', draft.title),
        node('span', 'studio-muted', states[draft.state] || draft.state));
      item.append(entry);
      list.append(item);
    }
    recentPanel.append(list);
  } else {
    recentPanel.append(node('p', 'studio-empty', recent ? '暂无稿件' : '暂时无法加载近期稿件'));
  }
  return [group('studio-dashboard', group('studio-overview', video, side), recentPanel)];
}

function studioCover(video, clickable = false) {
  const cover = clickable && video.localDraft ? link(savedUploadDraftUrl(video.localDraft), null, 'studio-video-image')
    : clickable && video.playable
    ? link('/video/' + encodeURIComponent(video.id), null, 'studio-video-image')
    : group('studio-video-image');
  if (clickable && video.playable) cover.setAttribute('aria-label', '查看视频：' + video.title);
  const image = node('img');
  image.alt = '';
  image.loading = 'lazy';
  image.onerror = () => image.hidden = true;
  if (video.localDraft) {
    if (/^data:image\/(jpeg|png);base64,/.test(video.localDraft.cover || '')) image.src = video.localDraft.cover;
    else if (video.localDraft.editId) image.src = '/api/studio/videos/' + encodeURIComponent(video.localDraft.editId) + '/cover';
    else image.hidden = true;
  } else if (video.submissionTask) {
    if (video.submissionTask.hasCover) image.src = '/api/studio/upload/' + encodeURIComponent(video.submissionTask.token) + '/submission/cover';
    else image.hidden = true;
  } else image.src = '/api/studio/videos/' + encodeURIComponent(video.id) + '/cover';
  const duration = [Math.floor(video.duration / 60), video.duration % 60].map(value => String(value).padStart(2, '0')).join(':');
  cover.append(image);
  if (!video.submissionTask && !video.localDraft) cover.append(node('span', '', duration));
  return cover;
}

function pager(total, page, change) {
  const pages = Math.max(1, Math.ceil(total / 12));
  if (pages === 1) return node('p', 'studio-muted', '共 ' + number.format(total) + ' 条');
  const prev = action('', () => change(page - 1));
  const next = action('', () => change(page + 1));
  prev.setAttribute('aria-label', '上一页');
  next.setAttribute('aria-label', '下一页');
  prev.append(overviewIcon('chevron', 'studio-page-arrow studio-page-arrow-prev'));
  next.append(overviewIcon('chevron', 'studio-page-arrow'));
  prev.disabled = !page;
  next.disabled = page + 1 >= pages;
  return group('studio-pager', prev, node('span', '', (page + 1) + ' / ' + pages), next);
}

let videoQuery;
let manuscriptCollectionMode = false;
let manuscriptCollectionPage = 0;
const manuscriptCollectionSelection = new Set();
async function videos() {
  if (manuscriptCollectionMode) return manuscriptCollectionVideos();
  const { state, q, sort, page } = videoQuery;
  const submissions = account.level === 'Lv2' ? await api('/upload/submissions') : [];
  const data = await api('/videos?' + new URLSearchParams({ state, q, sort, page }));
  const localDrafts = savedUploadDrafts().filter(draft => !q ||
    (draft.fields.title || draft.file?.name || '').toLocaleLowerCase().includes(q.toLocaleLowerCase()));
  const draftItems = localDrafts.map(draft => ({
    id: 'local-draft-' + draft.token, title: draft.fields.title || draft.file?.name || '未命名草稿',
    state: 'draft', visibility: draft.fields.visibility, uploadTime: draft.savedAt || null,
    playable: false, duration: 0, metrics: {}, localDraft: draft,
  }));
  data.counts.draft = (data.counts.draft || 0) + draftItems.length;
  if (state === 'draft' && draftItems.length) {
    const otherPages = await Promise.all(Array.from({ length: Math.ceil(data.total / 12) }, (_, index) => index)
      .filter(index => index !== page)
      .map(index => api('/videos?' + new URLSearchParams({ state, q, sort, page: index }))));
    const merged = [...draftItems, ...data.items, ...otherPages.flatMap(result => result.items)]
      .sort((a, b) => String(b.uploadTime || '').localeCompare(String(a.uploadTime || '')));
    data.total = merged.length;
    data.items = merged.slice(page * 12, (page + 1) * 12);
  }
  const tasks = submissions.filter(task => (!q || task.title.toLocaleLowerCase().includes(q.toLocaleLowerCase()))
    && !data.items.some(video => video.id === task.editId && video.state === 'pending'));
  const total = ['pending', 'published', 'rejected', 'removed'].reduce((sum, key) => sum + (data.counts[key] || 0), 0)
    + tasks.filter(task => !task.editId).length;
  data.counts.pending = (data.counts.pending || 0) + tasks.length;
  const taskItems = tasks.map(task => ({ id: 'submission-' + task.token, title: task.title,
    state: 'pending', visibility: task.visibility, uploadTime: task.uploadTime,
    playable: false, duration: 0, metrics: {}, submissionTask: task }));
  const visibleTasks = page === 0 && ['all', 'pending'].includes(state) ? taskItems : [];
  const replaced = new Set(visibleTasks.map(video => video.submissionTask.editId).filter(Boolean));
  const items = [...visibleTasks, ...data.items.filter(video => !replaced.has(video.id))];
  function change(values) {
    Object.assign(videoQuery, { page: 0 }, values);
    refresh(videos);
  }
  const input = node('input', 'studio-input');
  input.type = 'search';
  input.placeholder = '搜索稿件';
  input.setAttribute('aria-label', '搜索稿件标题');
  input.maxLength = 80;
  input.value = q;
  const search = node('form', 'studio-tools');
  const submit = node('button', 'studio-btn', '搜索');
  search.append(input, submit);
  search.onsubmit = (event) => { event.preventDefault(); change({ q: input.value.trim() }); };
  const filters = group('manuscript-filters');
  const primaryFilters = group('manuscript-primary-filters');
  const secondaryFilters = group('manuscript-secondary-filters');
  for (const [key, label] of Object.entries(states)) {
    const button = action(label + ' ' + (key === 'all' ? total : data.counts[key] || 0), () => change({ state: key }));
    button.setAttribute('aria-pressed', String(state === key));
    (['all', 'draft'].includes(key) ? primaryFilters : secondaryFilters).append(button);
  }
  filters.append(primaryFilters, secondaryFilters);
  if (account.level === 'Lv2' && state !== 'draft') {
    const addCollection = action('＋ 添加合集', () => {
      manuscriptCollectionMode = true;
      manuscriptCollectionPage = 0;
      manuscriptCollectionSelection.clear();
      refresh(videos);
    }, true);
    const filterRows = group('manuscript-filter-rows', primaryFilters, secondaryFilters);
    filters.replaceChildren(filterRows, addCollection);
    filters.classList.add('manuscript-filters-with-actions');
  }
  const list = node('ul', 'studio-list');
  for (const video of items) {
    const row = node('li', 'studio-video');
    const heading = node('h3');
    heading.append(video.localDraft ? link(savedUploadDraftUrl(video.localDraft), video.title)
      : video.playable ? link('/video/' + encodeURIComponent(video.id), video.title) : video.title);
    const date = video.uploadTime ? iso(video.uploadTime).replace(/^(\d{4})-(\d{2})-(\d{2}) /, '$1年$2月$3日 ') : '—';
    const metadata = group('manuscript-metadata', node('time', '', date));
    if (['pending', 'rejected', 'removed'].includes(video.state)) metadata.append(node('span', 'manuscript-state',
      manuscriptStateLabel(video)));
    const counters = group('manuscript-counters', ...Object.entries(overviewMetrics).map(([key, symbol]) => {
      const counter = group('manuscript-counter', overviewIcon(symbol, 'manuscript-icon'), node('span', '', number.format(video.metrics[key] || 0)));
      counter.title = metrics[key];
      counter.setAttribute('aria-label', metrics[key] + ' ' + (video.metrics[key] || 0));
      return counter;
    }));
    const details = group('studio-video-info', heading, metadata);
    if (video.state !== 'draft') details.append(counters);
    if (video.submissionTask?.message) {
      metadata.title = video.submissionTask.message;
      details.append(node('p', 'studio-error', video.submissionTask.message));
    }
    const tools = group('studio-tools');
    const edit = action('编辑', () => editVideo(video));
    const processing = video.submissionTask && video.submissionTask.state !== 'failed';
    edit.disabled = account.level !== 'Lv2' || Boolean(processing);
    if (processing) edit.title = '视频正在处理，完成后可编辑';
    const remove = action('', () => confirmDeleteVideo(video, async () => {
      if (location.pathname !== '/studio/videos') return;
      if (items.length === 1 && videoQuery.page > 0) videoQuery.page--;
      await refresh(videos);
    }));
    remove.classList.add('manuscript-delete');
    remove.title = '删除视频';
    remove.setAttribute('aria-label', '删除视频：' + video.title);
    const trash = svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
    trash.append(svg('path', { d: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7' }));
    remove.append(trash);
    remove.disabled = Boolean(processing);
    if (processing) remove.title = '视频正在处理，完成后可删除';
    if (video.state !== 'removed' && (video.state !== 'pending' || video.submissionTask?.state === 'failed')) tools.append(edit);
    tools.append(remove);
    const cover = studioCover(video, true);
    if (video.visibility === 'private' && !['removed', 'draft'].includes(video.state)) cover.append(node('small', 'manuscript-private', '仅自己可见'));
    row.append(cover, details, tools);
    list.append(row);
  }
  const pages = Math.max(1, Math.ceil(data.total / 12));
  const pagination = group('manuscript-pagination');
  for (let index = 0; index < pages; index++) {
    const button = action(String(index + 1), () => change({ page: index }));
    if (index === page) button.setAttribute('aria-current', 'page');
    pagination.append(button);
  }
  const jump = node('input', 'studio-input');
  jump.type = 'number'; jump.min = 1; jump.max = pages;
  jump.setAttribute('aria-label', '跳转页码');
  jump.onkeydown = event => {
    if (event.key === 'Enter' && jump.value && jump.checkValidity()) change({ page: Number(jump.value) - 1 });
  };
  const displayedTotal = state === 'all' ? total : data.counts[state] || 0;
  pagination.append(node('span', '', '共' + pages + '页 / ' + displayedTotal + '个，跳转至'), jump, node('span', '', '页'));
  const tabs = group('manuscript-tabs', link('/studio/videos', '视频管理', 'is-active'), link('/studio/collections', '合集管理'), search);
  tabs.firstChild.setAttribute('aria-current', 'page');
  const result = panel(tabs, filters, list.childElementCount ? list : node('p', 'studio-empty', '没有符合条件的稿件'), pagination);
  if (state === 'draft') {
    result.classList.add('is-draft');
    const help = node('span', 'manuscript-draft-help', '?');
    help.setAttribute('aria-label', '草稿保存说明');
    help.title = '部分草稿可能会过期，仅保存部分字段';
    const notice = group('manuscript-draft-notice',
      group('manuscript-draft-expiry', node('span', '', '部分草稿可能会过期，仅保存部分字段'), help),
      node('span', '', '草稿箱最多保存30个稿件'));
    pagination.before(notice);
  }
  result.classList.add('studio-manuscripts', 'manuscript-list-page');
  if (tasks.some(task => task.state !== 'failed')) {
    let disposed = false;
    let timer;
    const schedule = () => {
      timer = setTimeout(() => {
        if (disposed || state !== videoQuery.state || q !== videoQuery.q || sort !== videoQuery.sort || page !== videoQuery.page) return;
        if (document.querySelector('dialog[open]') || (content.contains(document.activeElement) && document.activeElement.matches('input,textarea,select'))) schedule();
        else refresh(videos);
      }, 3000);
    };
    schedule();
    result.addEventListener('studio:leave', () => { disposed = true; clearTimeout(timer); }, { once: true });
  }
  return [result];
}

let studioCollectionSort = 'modified';
const collectionApi = '/api/interactions/me/collections';

async function manuscriptCollectionVideos() {
  const data = await api('/videos?state=all&page=' + manuscriptCollectionPage);
  const selectable = data.items.filter(video => !video.compilationId && video.state === 'published' && video.visibility === 'public');
  const chosen = manuscriptCollectionSelection;
  const count = node('strong');
  const join = action('加入合集', () => joinManuscriptCollection());
  const exit = action('×', () => {
    manuscriptCollectionMode = false; chosen.clear(); refresh(videos);
  });
  exit.classList.add('manuscript-collection-exit');
  exit.setAttribute('aria-label', '退出添加合集');
  const bar = group('manuscript-collection-bar', count, join,
    node('span', '', '选择想要聚合归类的视频加入合集'), exit);
  const all = node('input'); all.type = 'checkbox';
  const allLabel = node('label', 'manuscript-collection-all');
  allLabel.append(all, node('span', '', '全选本页'));
  const boxes = [];
  function update() {
    count.textContent = '已选' + chosen.size + '个';
    join.disabled = !chosen.size;
    all.disabled = !selectable.length;
    all.checked = !!selectable.length && selectable.every(video => chosen.has(video.id));
    all.indeterminate = false;
    for (const [box, id] of boxes) box.checked = chosen.has(id);
  }
  const status = node('p', 'studio-collection-error'); status.setAttribute('role', 'status');
  const list = node('ul', 'studio-list manuscript-collection-videos');
  for (const video of data.items) {
    const box = node('input'); box.type = 'checkbox';
    box.disabled = !selectable.includes(video);
    box.setAttribute('aria-label', '选择视频：' + video.title);
    boxes.push([box, video.id]);
    box.onchange = () => {
      if (box.disabled) return;
      status.textContent = '';
      if (box.checked && chosen.size >= 999) status.textContent = '一次最多选择 999 个视频';
      else if (box.checked) chosen.add(video.id);
      else chosen.delete(video.id);
      update();
    };
    const title = node('h3', '', video.title);
    const details = group('studio-video-info', title, node('time', 'studio-muted', iso(video.uploadTime)));
    if (video.compilationId) details.append(node('p', 'manuscript-collection-reason', '该稿件已在合集中，暂不支持加入其他合集'));
    else if (box.disabled) details.append(node('p', 'manuscript-collection-reason', '仅已发布的公开视频支持加入合集'));
    list.append(group('studio-video', box, studioCover(video), details));
  }
  all.onchange = () => {
    const checked = all.checked;
    status.textContent = '';
    for (const video of selectable) {
      if (!checked) chosen.delete(video.id);
      else if (chosen.size < 999) chosen.add(video.id);
    }
    if (checked && selectable.some(video => !chosen.has(video.id))) status.textContent = '一次最多选择 999 个视频';
    update();
  };
  update();
  const prev = action('上一页', () => { manuscriptCollectionPage--; refresh(videos); });
  const next = action('下一页', () => { manuscriptCollectionPage++; refresh(videos); });
  prev.disabled = manuscriptCollectionPage === 0; next.disabled = (manuscriptCollectionPage + 1) * 12 >= data.total;
  const tabs = group('manuscript-tabs', node('span', 'is-active', '视频管理'), link('/studio/collections', '合集管理'));
  const result = panel(tabs, bar, allLabel,
    status,
    data.items.length ? list : node('p', 'studio-empty', '暂无视频稿件'),
    group('manuscript-pagination', prev, node('span', '', '第 ' + (manuscriptCollectionPage + 1) + ' 页'), next));
  result.classList.add('studio-manuscripts', 'manuscript-collection-mode');
  return [result];
}

async function joinManuscriptCollection() {
  const { dialog, error, close } = collectionDialog('加入合集');
  dialog.classList.add('studio-join-collection');
  const form = node('form');
  const choices = select('选择合集', [['', '正在加载…']], '');
  choices.disabled = true;
  choices.hidden = true;
  const picker = group('studio-join-picker');
  const trigger = action('请选择合集', () => setOpen(menu.hidden));
  trigger.className = 'studio-join-select'; trigger.disabled = true;
  trigger.setAttribute('aria-haspopup', 'listbox'); trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-label', '选择合集');
  const menu = group('studio-join-options'); menu.hidden = true;
  menu.id = 'studio-join-options'; menu.setAttribute('role', 'listbox');
  menu.setAttribute('aria-label', '选择合集'); trigger.setAttribute('aria-controls', menu.id);
  picker.append(trigger, menu, choices);
  function setOpen(open) {
    menu.hidden = !open; trigger.setAttribute('aria-expanded', String(open));
    if (open) (menu.querySelector('[aria-selected="true"]') || menu.firstChild)?.focus();
  }
  picker.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !menu.hidden) {
      event.preventDefault(); event.stopPropagation(); setOpen(false); trigger.focus();
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      if (menu.hidden) { setOpen(true); return; }
      const options = [...menu.children]; const index = options.indexOf(document.activeElement);
      options[event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 :
        (index + (event.key === 'ArrowUp' ? -1 : 1) + options.length) % options.length]?.focus();
    }
  });
  const outside = event => { if (!picker.contains(event.target)) setOpen(false); };
  document.addEventListener('click', outside);
  dialog.addEventListener('close', () => document.removeEventListener('click', outside), { once: true });
  const label = group('studio-join-field', node('span', '', '选择合集'), picker);
  const confirm = action('确定', () => {}, true); confirm.type = 'submit'; confirm.disabled = true;
  form.append(label, error, group('studio-join-actions', confirm, close));
  const heading = dialog.querySelector('h2');
  const createForm = node('form', 'studio-create-collection-form'); createForm.hidden = true;
  const title = node('input', 'studio-input'); title.maxLength = 20; title.required = true;
  title.placeholder = '请输入标题，创建合集'; title.setAttribute('aria-label', '合集标题');
  const length = node('span', 'studio-create-length', '0/20'); length.setAttribute('aria-hidden', 'true');
  const createField = group('studio-create-field', title, length);
  const createError = node('p', 'studio-collection-error'); createError.setAttribute('role', 'status');
  let creating = false;
  function backToJoin() {
    if (creating) return;
    createForm.hidden = true; form.hidden = false;
    heading.textContent = '加入合集'; dialog.classList.remove('is-creating-collection'); trigger.focus();
  }
  const create = action('创建并加入', () => {}, true); create.type = 'submit'; create.disabled = true;
  const cancelCreate = action('取消', backToJoin);
  title.oninput = () => { length.textContent = title.value.length + '/20'; create.disabled = !title.value.trim() || creating; };
  createForm.append(createField, createError, group('studio-join-actions', create, cancelCreate));
  function openCreate() {
    setOpen(false); form.hidden = true; createForm.hidden = false;
    heading.textContent = '创建合集'; dialog.classList.add('is-creating-collection');
    title.value = ''; title.oninput(); createError.textContent = ''; title.focus();
  }
  dialog.addEventListener('cancel', event => {
    if (creating || !createForm.hidden) { event.preventDefault(); backToJoin(); }
  });
  function addChoice(value, text) {
    const option = node('option', '', text); option.value = value; choices.append(option);
    if (!value) return;
    const button = action(text, () => {
      if (value === 'create') { openCreate(); return; }
      choose(value, text, button);
    });
    button.className = 'studio-join-option' + (value === 'create' ? ' is-create' : '');
    button.setAttribute('role', 'option'); button.setAttribute('aria-selected', 'false');
    if (value === 'create') button.replaceChildren(node('span', 'studio-join-plus', '＋'), node('span', '', '创建合集'));
    menu.append(button);
    return button;
  }
  function choose(value, text, button) {
    choices.value = value; trigger.textContent = text; trigger.classList.add('has-value');
    for (const entry of menu.children) entry.setAttribute('aria-selected', String(entry === button));
    setOpen(false); confirm.disabled = false; trigger.focus();
  }
  createForm.onsubmit = async event => {
    event.preventDefault();
    if (creating || !title.value.trim()) return;
    creating = true; create.disabled = cancelCreate.disabled = title.disabled = true; createError.textContent = '';
    try {
      const created = await fanMutation(collectionApi, 'POST', { title: title.value.trim() });
      if (!dialog.isConnected) return;
      const button = addChoice(created.id, created.title);
      creating = false; backToJoin(); choose(created.id, created.title, button);
      const toast = group('studio-collection-toast', node('span', '', '合集创建成功'));
      toast.setAttribute('role', 'status'); toast.setAttribute('popover', 'manual');
      document.body.append(toast);
      if (toast.showPopover) toast.showPopover();
      else { dialog.append(toast); toast.classList.add('is-fallback'); }
      setTimeout(() => toast.remove(), 2500);
    } catch (failure) { createError.textContent = failure.message; }
    finally { creating = false; cancelCreate.disabled = title.disabled = false; title.oninput(); }
  };
  dialog.append(form, createForm); dialog.showModal();
  try {
    const items = await api(collectionApi);
    if (!dialog.isConnected) return;
    choices.replaceChildren();
    for (const [value, text] of [['', '请选择合集'], ['create', '＋ 创建合集'], ...items.map(item => [item.id, item.title])]) {
      addChoice(value, text);
    }
    choices.disabled = false;
    trigger.disabled = false;
  } catch (failure) { error.textContent = failure.message; }
  form.onsubmit = async event => {
    event.preventDefault();
    if (!choices.value || choices.value === 'create') return;
    confirm.disabled = choices.disabled = true;
    trigger.disabled = true; setOpen(false);
    const videoIds = [...manuscriptCollectionSelection];
    try {
      await fanMutation(collectionApi + '/' + encodeURIComponent(choices.value) + '/videos', 'POST', { videoIds });
      dialog.close(); manuscriptCollectionSelection.clear(); manuscriptCollectionMode = false;
      await refresh(videos);
    } catch (failure) { error.textContent = failure.message; confirm.disabled = choices.disabled = trigger.disabled = false; }
  };
}

async function studioCollections() {
  if (new URLSearchParams(location.search).get('action') === 'create') return createStudioCollectionPage();
  const editId=new URLSearchParams(location.search).get('edit');
  if(editId){
    const items=await api(collectionApi);
    const item=items.find(entry=>entry.id===editId);
    if(!item)return [panel(node('p','','合集不存在或无权编辑'),link('/studio/collections','返回合集管理','studio-btn'))];
    return createStudioCollectionPage(item);
  }
  const [items, originals] = await Promise.all([api('/collections'), api(collectionApi)]);
  const originalById = new Map(originals.map(item => [item.id, item]));
  items.sort((a,b) => studioCollectionSort === 'title' ? a.title.localeCompare(b.title,'zh-CN')
    : studioCollectionSort === 'videos' ? b.videos-a.videos
    : studioCollectionSort === 'newest' ? Number(b.id)-Number(a.id)
    : String(b.updatedTime || '').localeCompare(String(a.updatedTime || '')) || Number(b.id)-Number(a.id));
  const tabs = group('manuscript-tabs',link('/studio/videos','视频管理'),link('/studio/collections','合集管理','is-active'));
  tabs.lastChild.setAttribute('aria-current', 'page');
  const sort = select('合集排序',[['modified','修改时间'],['newest','创建时间'],['title','合集名称'],['videos','视频数量']],studioCollectionSort);
  sort.onchange = () => { studioCollectionSort=sort.value; refresh(studioCollections); };
  const add = action('＋ 添加合集',()=>navigateStudio('/studio/collections?action=create'),true);
  add.disabled = account.level !== 'Lv2';
  const list = group('studio-collection-list');
  const previewSlots = [];
  for (const item of items) {
    const collection = {...originalById.get(item.id),...item};
    const destination = '/space/'+encodeURIComponent(account.uid)+'?tab=collection&collection='+encodeURIComponent(item.id);
    const heading = node('h3'); heading.append(link(destination,item.title));
    const tools = group('studio-tools');
    if (account.level === 'Lv2') tools.append(action('编辑',()=>editStudioCollection(collection)),action('删除',()=>deleteStudioCollection(collection)));
    const metadata = group('studio-collection-metadata',node('time','',iso(item.updatedTime)),node('span','studio-collection-badge','正常显示'));
    const counters = group('manuscript-counters',...Object.entries(overviewMetrics).map(([key,symbol])=>{
      const counter = group('manuscript-counter',overviewIcon(symbol,'manuscript-icon'),node('span','',number.format(item[key] || 0)));
      counter.setAttribute('aria-label',metrics[key]+' '+(item[key] || 0)); counter.title=metrics[key]; return counter;
    }));
    const episodes = group('studio-collection-episodes');
    if (account.level === 'Lv2') episodes.append(action('添加单集',()=>pickStudioCollectionVideos(collection)));
    const previews = group('studio-collection-previews'); episodes.append(previews);
    if (item.videos) previewSlots.push({item,previews,destination});
    list.append(group('studio-collection-card',group('studio-collection-card-heading',heading,tools),metadata,counters,episodes));
  }
  if (!items.length) list.append(group('studio-collection-empty',node('span','studio-collection-empty-icon','▤'),node('p','','当前没有合集记录')));
  const result = panel(tabs,group('studio-collection-toolbar',sort,add),list);
  result.classList.add('studio-manuscripts','studio-collections','manuscript-list-page');
  await Promise.all(previewSlots.map(async ({item,previews,destination})=>{
    try {
      const data = await api('/api/videos?'+new URLSearchParams({compilationId:item.id,authorId:account.uid,sort:'sequence',size:3}));
      for (const video of data.items) {
        const tile = link('/video/'+encodeURIComponent(video.id),null,'studio-collection-episode');
        const image = node('img'); image.src=video.coverUrl; image.alt=''; image.loading='lazy';
        tile.append(image,node('span','',video.title)); previews.append(tile);
      }
      previews.append(link(destination,'查看全部 · 共'+item.videos+'集','studio-collection-view-all'));
    } catch { previews.append(node('p','studio-muted','单集预览加载失败'),action('重新加载',()=>refresh(studioCollections))); }
  }));
  return [result];
}

function createStudioCollectionPage(item) {
  if (account.level !== 'Lv2') return [panel(node('p', '', 'Lv2 账号可创建合集'),link('/studio/collections','返回合集管理','studio-btn'))];
  const tabs=group('manuscript-tabs',link('/studio/videos','视频管理'),link('/studio/collections','合集管理','is-active'));
  const breadcrumb=group('studio-collection-breadcrumb',link('/studio/collections','合集管理'),node('span','','›'),node('span','',item?'编辑合集':'添加合集'));
  const title=node('input','studio-input');title.required=true;title.maxLength=50;title.placeholder='请输入合集标题';title.id='collection-create-title';
  const titleCount=node('span','collection-editor-count','0/50');
  title.oninput=()=>{titleCount.textContent=title.value.length+'/50';};
  title.value=item?.title || '';title.oninput();
  const titleLabel=node('label','collection-editor-label is-required','合集标题');titleLabel.htmlFor=title.id;
  const description=node('textarea','studio-input');description.maxLength=200;description.id='collection-create-description';
  const descriptionCount=node('span','collection-editor-count','0/200');
  description.oninput=()=>{descriptionCount.textContent=description.value.length+'/200';};
  description.value=item?.description || '';description.oninput();
  const descriptionLabel=node('label','collection-editor-label','合集简介');descriptionLabel.htmlFor=description.id;
  const coverInput=node('input');coverInput.type='file';coverInput.accept='image/jpeg,image/png,image/gif';coverInput.hidden=true;
  const image=node('img');image.alt='合集封面预览';image.hidden=!item?.coverUrl;if(item?.coverUrl)image.src=item.coverUrl;
  const coverHint=group('collection-editor-cover-hint',node('span','','点击上传封面'),node('span','','≥ 960 × 540'));
  coverHint.hidden=!!item?.coverUrl;
  const pickCover=action('',()=>coverInput.click());pickCover.className='collection-editor-cover';
  pickCover.setAttribute('aria-label','上传合集封面，尺寸至少 960 × 540');pickCover.append(image,coverHint);
  const error=node('p','studio-collection-error');error.setAttribute('role','status');
  let coverFile,previewUrl,savedId=item?.id,busy=false,coverVersion=0,disposed=false;
  let episodeDraft=[],episodesLoading=false;
  coverInput.onchange=()=>{
    const file=coverInput.files[0];if(!file)return;
    const version=++coverVersion;
    if(!['image/jpeg','image/png','image/gif'].includes(file.type)||!file.size||file.size>4*1024*1024){error.textContent='请选择不超过 4 MB 的 JPG、PNG 或 GIF 图片';coverInput.value='';return;}
    const candidate=URL.createObjectURL(file),probe=new Image();
    probe.onload=()=>{
      if(version!==coverVersion||disposed){URL.revokeObjectURL(candidate);return;}
      if(probe.naturalWidth<960||probe.naturalHeight<540||probe.naturalWidth*probe.naturalHeight>12000000){
        URL.revokeObjectURL(candidate);error.textContent='封面尺寸至少为 960 × 540，且不超过 1200 万像素';coverInput.value='';return;
      }
      if(previewUrl)URL.revokeObjectURL(previewUrl);
      previewUrl=candidate;coverFile=file;image.src=candidate;image.hidden=false;coverHint.hidden=true;error.textContent='';
      pickCover.setAttribute('aria-label','更换合集封面');
    };
    probe.onerror=()=>{URL.revokeObjectURL(candidate);if(version===coverVersion&&!disposed)error.textContent='封面图片无法读取，请重新选择';};
    probe.src=candidate;
  };
  const save=action('立即提交',()=>{},true);save.type='submit';
  const cancel=action('取消',()=>navigateStudio('/studio/collections'));
  const fields=group('collection-editor-fields',
    group('collection-editor-field',titleLabel,group('collection-editor-control',group('collection-editor-title',title,titleCount),
      node('p','collection-editor-hint','标题影响观众对合集的第一印象，特点鲜明的名字更能打动人哦！'))),
    group('collection-editor-field',descriptionLabel,group('collection-editor-description',description,descriptionCount)),
    error,group('collection-editor-actions',save,cancel));
  const cover=group('collection-editor-cover-field',node('span','collection-editor-label is-required','合集封面'),group('collection-editor-cover-control',pickCover,coverInput,
    group('collection-editor-hint collection-editor-cover-spec',node('span','','JPG、PNG、GIF'),node('span','','大小不超过 4 MB'))));
  const form=node('form','collection-editor-form');form.append(fields,cover);
  const heading=node('h2','collection-editor-heading','合集基本信息');
  const headingRow=group('collection-editor-heading-row',heading);
  if(item)headingRow.append(node('span','studio-collection-badge','正常显示'),node('span','collection-editor-id','合集ID：'+item.id));
  const result=panel(tabs,breadcrumb,headingRow,form);
  result.classList.add('studio-manuscripts','studio-collections','studio-collection-editor');
  if(item){
    result.classList.add('is-editing-collection');
    const episodes=group('collection-editor-episodes');
    const count=node('span','','视频（'+item.videos+'）');
    const tableSlot=group('collection-editor-table-slot');
    const tableError=node('p','studio-collection-error');tableError.setAttribute('role','status');
    const add=action('＋添加视频',()=>pickStudioCollectionVideos(item,loadEpisodes),true);
    episodes.append(group('collection-editor-episode-toolbar',count,add),tableSlot,tableError);
    const actions=fields.querySelector('.collection-editor-actions');
    form.append(episodes,actions);
    let loadVersion=0;
    async function loadEpisodes(){
      const version=++loadVersion;episodesLoading=true;
      tableSlot.replaceChildren(node('p','studio-muted','正在加载…'));tableError.textContent='';
      try{
        const base='/collections/'+encodeURIComponent(item.id)+'/videos?page=';
        const data=await api(base+0);
        const rest=await Promise.all(Array.from({length:Math.max(0,Math.ceil(data.total/12)-1)},(_,index)=>api(base+(index+1))));
        if(disposed||version!==loadVersion)return;
        const current=[...data.items,...rest.flatMap(page=>page.items)];
        const merged=current;
        episodeDraft=merged;item.videos=current.length;count.textContent='视频（'+current.length+'）';
        renderEpisodes();
      }catch(failure){if(!disposed&&version===loadVersion){tableSlot.replaceChildren(action('重新加载',loadEpisodes));tableError.textContent=failure.message;}}
      finally{if(version===loadVersion)episodesLoading=false;}
    }
    function renderEpisodes(){
        const table=node('table','collection-editor-episode-table'),thead=node('thead'),header=node('tr'),body=node('tbody');
        for(const caption of ['序号','稿件标题','状态','操作'])header.append(node('th','',caption));
        thead.append(header);table.append(thead,body);
        for(const [index,video] of episodeDraft.entries()){
          const row=node('tr'),titleCell=node('td'),tools=node('td');
          titleCell.append(video.playable?link('/video/'+encodeURIComponent(video.id),video.title):node('span','',video.title));
          const edit=action('编辑稿件',()=>editVideo(video));edit.disabled=video.state==='pending';
          const remove=action('移出合集',()=>{
            const {dialog,error,close}=collectionDialog('移出合集');
            const confirm=action('确定',async()=>{
              confirm.disabled=close.disabled=true;
              try{await fanMutation(collectionApi+'/'+encodeURIComponent(item.id)+'/videos/'+encodeURIComponent(video.id),'DELETE');dialog.close();await loadEpisodes();}
              catch(failure){error.textContent=failure.message;}
              finally{confirm.disabled=close.disabled=false;}
            },true);
            dialog.addEventListener('cancel',event=>{if(confirm.disabled)event.preventDefault();});
            dialog.append(node('p','','确定将“'+video.title+'”移出合集？视频稿件会保留。'),error,group('studio-tools',close,confirm));dialog.showModal();
          });
          tools.append(group('studio-tools',...(['removed','pending'].includes(video.state) ? [] : [edit]),remove));
          row.append(node('td','',index+1),titleCell,
            node('td','',manuscriptStateLabel(video)),tools);body.append(row);
        }
        if(!episodeDraft.length)tableSlot.replaceChildren(node('p','studio-empty','暂无单集，点击“添加视频”选择稿件'));
        else tableSlot.replaceChildren(table);
    }
    loadEpisodes();
  }
  result.addEventListener('studio:leave',()=>{disposed=true;coverVersion++;if(previewUrl)URL.revokeObjectURL(previewUrl);},{once:true});
  form.onsubmit=async event=>{
    event.preventDefault();if(busy)return;
    if(episodesLoading){error.textContent='单集列表正在加载，请稍后提交';return;}
    if(!title.value.trim()){error.textContent='请输入合集标题';title.focus();return;}
    if(!coverFile&&!item){error.textContent='请上传合集封面';pickCover.focus();return;}
    busy=true;error.textContent='';save.textContent='正在提交…';
    for(const control of form.elements)control.disabled=true;
    let metadataSaved=false;
    try {
      const saved=await fanMutation(collectionApi+(savedId?'/'+encodeURIComponent(savedId):''),savedId?'PUT':'POST',
        {title:title.value.trim(),description:description.value.trim()});
      savedId ??= saved.id;
      metadataSaved=true;
      if(coverFile){
        const body=new FormData();body.append('image',coverFile);
        const {token}=await api('/api/auth/csrf');
        await api(collectionApi+'/'+encodeURIComponent(savedId)+'/cover',{method:'POST',headers:{'X-CSRF-Token':token},body});
      }
      if(!disposed)await navigateStudio('/studio/collections');
    }catch(failure){if(!disposed)error.textContent=(metadataSaved?'合集信息已保存，封面尚未保存，再次提交可继续完成：':'')+failure.message;}
    finally{busy=false;save.textContent='立即提交';for(const control of form.elements)control.disabled=false;}
  };
  return [result];
}

function deleteStudioCollection(item) {
  const {dialog,error,close} = collectionDialog('你确定要删除这个合集吗？');
  dialog.classList.add('studio-delete-collection');
  const description=node('p','studio-delete-collection-description','删除合集不影响其中包含的视频稿件。');
  description.id='studio-delete-collection-description';
  dialog.setAttribute('aria-describedby',description.id);
  let busy=false;
  const remove = action('确定',async()=>{
    if(busy)return;
    busy=true;error.textContent='';
    remove.disabled=close.disabled=true;
    try { await fanMutation(collectionApi+'/'+encodeURIComponent(item.id),'DELETE'); dialog.close(); await refresh(studioCollections); }
    catch(failure) { error.textContent=failure.message; }
    finally { busy=false;remove.disabled=close.disabled=false; }
  },true);
  dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
  dialog.append(description,error,group('studio-delete-collection-actions',remove,close));
  dialog.showModal();
}

function collectionDialog(title) {
  const dialog = node('dialog', 'studio-modal studio-collection-dialog');
  const heading = node('h2', '', title);
  heading.id = 'studio-collection-dialog-title';
  dialog.setAttribute('aria-labelledby', heading.id);
  const error = node('p', 'studio-collection-error');
  error.setAttribute('role', 'status');
  const close = action('取消', () => dialog.close());
  dialog.append(heading);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  return { dialog, error, close };
}

function editStudioCollection(item) {
  return navigateStudio('/studio/collections?' + (item ? 'edit=' + encodeURIComponent(item.id) : 'action=create'));
}

function pickStudioCollectionVideos(item, onAdded = () => refresh(studioCollections)) {
  const {dialog,error,close} = collectionDialog('添加单集');
  dialog.classList.add('studio-episode-dialog');
  const chosen = new Map();
  let page=0,query='',version=0,busy=false,timer;
  const search = node('form','studio-episode-search');
  const input = node('input','studio-input'); input.type='search'; input.maxLength=80;
  input.placeholder='请输入标题稿件或稿件id，进行搜索'; input.setAttribute('aria-label','搜索稿件标题或编号');
  const searchButton=action('搜索',()=>{}); searchButton.type='submit';
  search.append(node('span','','选择要添加的稿件'),input,searchButton,link('/studio/upload?new=1','去投稿','studio-btn studio-primary'));
  const caption=node('p','studio-episode-caption');
  const list=group('studio-episode-candidates'),selected=group('studio-episode-selected');
  selected.setAttribute('aria-label','已选择的稿件');
  const count=node('span','studio-muted'); count.setAttribute('role','status');
  const prev=action('上一页',()=>{page--;load();}),next=action('下一页',()=>{page++;load();});
  const pageLabel=node('span','studio-muted');
  const save=action('下一步',()=>{
    if (!chosen.size || busy) return;
    const summary=group('studio-episode-confirm',node('p','','将以下 '+chosen.size+' 个稿件加入“'+item.title+'”：'));
    for (const video of chosen.values()) summary.append(node('p','',video.title));
    const back=action('上一步',()=>{summary.remove();search.hidden=caption.hidden=columns.hidden=pagination.hidden=footer.hidden=false;});
    const confirm=action('确认添加',async()=>{
      if (busy) return;
      busy=true;confirm.disabled=back.disabled=cancel.disabled=true; error.textContent='';
      try {
        await fanMutation(collectionApi+'/'+encodeURIComponent(item.id)+'/videos','POST',{videoIds:[...chosen.keys()]});
        dialog.close(); await onAdded();
      } catch(failure) { error.textContent=failure.message; }
      finally {busy=false;confirm.disabled=back.disabled=cancel.disabled=false;}
    },true);
    const cancel=action('取消',()=>dialog.close());
    summary.append(group('studio-episode-footer',back,cancel,confirm));
    search.hidden=caption.hidden=columns.hidden=pagination.hidden=footer.hidden=true;
    dialog.append(summary);
  },true);
  function renderSelection() {
    selected.replaceChildren();
    for (const video of chosen.values()) {
      const remove=action('×',()=>{chosen.delete(video.id);renderSelection();});
      remove.setAttribute('aria-label','移除 '+video.title);
      selected.append(group('studio-episode-selected-row',node('span','',video.title),remove));
    }
    if (!chosen.size) selected.append(node('p','studio-empty','请从左侧选择稿件'));
    list.querySelectorAll('input[type="checkbox"]').forEach(check=>{check.checked=chosen.has(check.value);});
    count.textContent='已选 '+chosen.size+' 个';save.disabled=!chosen.size;
  }
  async function load() {
    const token=++version;
    prev.disabled=next.disabled=true; list.replaceChildren(node('p','studio-muted','正在加载…'));error.textContent='';
    caption.textContent=query?'标题或编号包含“'+query+'”的稿件：':'可添加的稿件：';
    try {
      const data=await api(collectionApi+'/available-videos?'+new URLSearchParams({page,q:query}));
      if(token!==version || !dialog.isConnected)return;
      list.replaceChildren();
      for(const video of data.items) {
        const label=node('label','studio-episode-choice');
        const check=node('input');check.type='checkbox';check.value=video.id;check.checked=chosen.has(video.id);
        check.onchange=()=>{
          if(check.checked && chosen.size>=999-item.videos){check.checked=false;error.textContent='合集最多可包含 999 个视频';return;}
          if(check.checked)chosen.set(video.id,video);else chosen.delete(video.id);
          error.textContent='';renderSelection();
        };
        const stats=group('studio-episode-video-stats',node('span','','播放 '+number.format(video.plays)),node('span','','弹幕 '+number.format(video.danmaku)));
        const title=node('span','studio-episode-video-title',video.title);title.title=video.title;
        label.append(check,group('studio-episode-video-copy',title,stats)); list.append(label);
      }
      if(!data.items.length)list.append(node('p','studio-empty','暂无可添加的稿件，仅显示尚未加入合集的已发布公开视频'));
      prev.disabled=page===0;next.disabled=!data.hasMore;pageLabel.textContent='第 '+(page+1)+' 页';renderSelection();
    }catch(failure){if(token===version){list.replaceChildren(action('重新加载',load));error.textContent=failure.message;}}
  }
  function searchNow(){clearTimeout(timer);query=input.value.trim();page=0;load();}
  search.onsubmit=event=>{event.preventDefault();searchNow();};
  input.oninput=()=>{clearTimeout(timer);timer=setTimeout(searchNow,300);};
  const columns=group('studio-episode-columns',list,node('span','studio-episode-direction','›'),selected);
  const pagination=group('studio-episode-pagination',prev,pageLabel,next,count);
  const footer=group('studio-episode-footer',close,save);
  dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
  dialog.addEventListener('close',()=>{clearTimeout(timer);version++;},{once:true});
  dialog.append(search,caption,columns,pagination,error,footer);dialog.showModal();renderSelection();load();
}

function editVideo(video) {
  if (video.state === 'removed' || (video.state === 'pending' && video.submissionTask?.state !== 'failed')) return;
  if (video.localDraft) {
    navigateStudio(savedUploadDraftUrl(video.localDraft));
    return;
  }
  if (video.submissionTask) {
    navigateStudio('/studio/upload' + (video.submissionTask.editId ? '?edit=' + encodeURIComponent(video.submissionTask.editId) : ''));
    return;
  }
  navigateStudio('/studio/upload?edit=' + encodeURIComponent(video.id));
}

function confirmDeleteVideo(video, onDeleted) {
  const { dialog, error, close } = collectionDialog('确定要删除视频吗？');
  dialog.classList.add('studio-delete-video');
  const heading = dialog.querySelector('h2');
  const description = node('p', 'studio-delete-video-description', '“' + video.title + '”删除后无法恢复。');
  description.id = 'studio-delete-video-description';
  dialog.setAttribute('aria-describedby', description.id);
  let confirmed = false;
  let confirmReady = false;
  let busy = false;
  const remove = action('确定', async () => {
    if (busy) return;
    if (!confirmed) {
      confirmed = true;
      heading.textContent = '确定要永久删除吗？';
      description.textContent = '即将永久删除“' + video.title + '”。此操作不可撤销，请确认删除。';
      remove.textContent = '确认删除';
      remove.disabled = true;
      setTimeout(() => { confirmReady = true; remove.disabled = false; }, 350);
      close.focus();
      return;
    }
    if (!confirmReady) return;
    busy = true;
    remove.disabled = close.disabled = true;
    error.textContent = '';
    try {
      if (video.localDraft) removeSavedUploadDraft(video.localDraft);
      else {
        const path = video.submissionTask ? '/upload/' + encodeURIComponent(video.submissionTask.token) + '/submission'
          : '/videos/' + encodeURIComponent(video.id);
        await fanMutation(path, 'DELETE');
      }
      if (video.submissionTask) {
        const draftKey = 'studio-upload-draft:' + account.uid + ':' + (video.submissionTask.editId || 'new');
        try {
          if (JSON.parse(localStorage.getItem(draftKey) || 'null')?.token === video.submissionTask.token) localStorage.removeItem(draftKey);
        } catch { /* Deletion remains successful when local storage is unavailable. */ }
      }
      dialog.close();
      const notice = node('div', 'studio-video-toast', '删除成功');
      notice.setAttribute('role', 'status');
      document.body.append(notice);
      setTimeout(() => notice.remove(), 2500);
      await onDeleted();
    } catch (failure) { error.textContent = failure.message; }
    finally { busy = false; remove.disabled = close.disabled = false; }
  });
  remove.classList.add('studio-primary');
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  dialog.append(description, error, group('studio-tools studio-delete-video-actions', remove, close));
  dialog.showModal();
  close.focus();
}

let fanPage = 0;
let fanFilter = 'all';

async function fanMutation(path, method, body) {
  const { token } = await api('/api/auth/csrf');
  return api(path, { method, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': token },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}

function confirmRemoveFan(fan) {
  const dialog = node('dialog', 'studio-modal studio-remove-fan');
  dialog.setAttribute('aria-labelledby', 'studio-remove-fan-title');
  dialog.setAttribute('aria-describedby', 'studio-remove-fan-description');
  const title = node('h2', '', '确认移除粉丝');
  title.id = 'studio-remove-fan-title';
  const close = action('', () => dialog.close());
  close.className = 'studio-remove-fan-close';
  close.setAttribute('aria-label', '关闭');
  const message = node('p', 'studio-remove-fan-message', '确认移除粉丝 ');
  message.id = 'studio-remove-fan-description';
  message.append(node('strong', '', fan.name));
  const block = node('input');
  block.type = 'checkbox';
  const blockLabel = node('label', 'studio-remove-fan-block');
  blockLabel.append(block, node('span', '', '同时将此用户加入到黑名单'));
  const error = node('p', 'studio-remove-fan-error');
  error.setAttribute('role', 'status');
  const remove = action('确定', async () => {
    remove.disabled = true;
    block.disabled = true;
    error.textContent = '';
    try {
      await fanMutation('/fans/' + encodeURIComponent(fan.id) + '?block=' + block.checked, 'DELETE');
      dialog.close();
      await refresh(fans);
    } catch (failure) {
      error.textContent = failure.message;
      remove.disabled = false;
      block.disabled = false;
    }
  }, true);
  dialog.append(group('studio-remove-fan-header', title, close),
    group('studio-remove-fan-body', message, blockLabel, error,
      group('studio-remove-fan-actions', remove, action('取消', () => dialog.close()))));
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
}

async function fans() {
  const data = await api('/fans?' + new URLSearchParams({ page: fanPage, filter: fanFilter }));
  if (!data.items.length && fanPage > 0) {
    fanPage = Math.max(0, Math.ceil(data.total / 12) - 1);
    return fans();
  }
  const section = panel();
  section.classList.add('studio-fans');
  const heading = node('div', 'studio-fans-tab', '粉丝列表');
  const status = node('p', 'studio-fans-status');
  status.setAttribute('role', 'status');
  const filter = node('details', 'studio-fans-filter');
  const filterTitle = node('summary', '', fanFilter === 'all' ? '全部粉丝' : '互相关注');
  const options = group('studio-fans-popup');
  for (const [key, label] of [['all', '全部粉丝'], ['mutual', '互相关注']]) {
    const option = action(label, () => {
      filter.open = false;
      fanFilter = key;
      fanPage = 0;
      refresh(fans);
    });
    option.setAttribute('aria-pressed', String(fanFilter === key));
    options.append(option);
  }
  filter.append(filterTitle, options);
  const list = node('ul', 'studio-list');
  for (const fan of data.items) {
    const avatar = node('img');
    avatar.alt = '';
    avatar.loading = 'lazy';
    avatar.onerror = () => { avatar.onerror = null; avatar.src = '/assets/guest-avatar.gif'; };
    avatar.src = '/api/authors/' + encodeURIComponent(fan.id) + '/avatar';
    const row = node('li', 'fan');
    const profile = link('/space/' + encodeURIComponent(fan.id), null, 'studio-fan-profile');
    profile.append(avatar, node('span', '', fan.name));
    const follow = action(fan.following ? '已关注' : '关注', async () => {
      follow.disabled = true;
      status.textContent = '';
      try {
        const relation = await fanMutation('/api/interactions/authors/' + encodeURIComponent(fan.id) + '/relation/follow',
          'PUT', { enabled: !fan.following });
        fan.following = relation.following;
        follow.textContent = fan.following ? '已关注' : '关注';
        follow.setAttribute('aria-pressed', String(fan.following));
        if (fanFilter === 'mutual' && !fan.following) await refresh(fans);
      } catch (error) { status.textContent = error.message; }
      finally { follow.disabled = false; }
    });
    follow.classList.add('studio-fan-follow');
    follow.setAttribute('aria-pressed', String(fan.following));
    const menu = node('details', 'studio-fan-menu');
    const trigger = node('summary', '', '•••');
    trigger.setAttribute('aria-label', fan.name + '的更多操作');
    const remove = action('移除粉丝', () => {
      menu.open = false;
      confirmRemoveFan(fan);
    });
    menu.append(trigger, group('studio-fans-popup',
      link('/messages?' + new URLSearchParams({ tab: 'chat', uid: fan.id }), '私信'), remove));
    row.append(profile, group('studio-fan-actions', follow, menu));
    list.append(row);
  }
  section.append(heading, subheading('我的粉丝数 ' + number.format(data.followers), filter), status,
    data.items.length ? list : node('p', 'studio-empty', fanFilter === 'mutual' ? '暂无互相关注的粉丝' : '暂无粉丝'),
    pager(data.total, fanPage, page => {
      fanPage = page;
      refresh(fans);
    }));
  return [section];
}

document.addEventListener('click', event => {
  for (const menu of document.querySelectorAll('.studio-fans details[open]')) {
    if (!menu.contains(event.target)) menu.open = false;
  }
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') for (const menu of document.querySelectorAll('.studio-fans details[open]')) menu.open = false;
});

function day(value, offset) {
  const date = new Date(value + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function trendValues(data, days, metric) {
  const current = new Map();
  let previous = 0;
  for (const point of data.points) {
    if (metric !== 'total' && point.metric !== metric) continue;
    if (point.date < data.start) previous += point.value;
    else current.set(point.date, (current.get(point.date) || 0) + point.value);
  }
  const series = Array.from({ length: days }, (_, index) => {
    const date = day(data.start, index);
    return { date, value: current.get(date) || 0 };
  });
  return { series, sum: series.reduce((total, point) => total + point.value, 0), previous };
}

function svg(tag, attrs, text) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
  if (text != null) element.textContent = text;
  return element;
}

function drawChart(host, heading, data, format, fanData) {
  host.replaceChildren(node('h3', '', heading));
  if (!data) {
    host.append(node('p', 'studio-empty', '项目尚未记录空间访客，暂无趋势数据。'));
    return;
  }
  if (fanData) host.append(node('p', 'studio-chart-legend', '总播放量 · 当前粉丝播放量'));
  const chart = svg('svg', { viewBox: '0 0 840 270', role: 'img', 'aria-label': heading });
  const left = 70, right = 800, top = 16, bottom = 230;
  const max = Math.max(4, Math.ceil(Math.max(...data.map(point => point.value)) / 4) * 4);
  const x = index => left + (right - left) * index / (data.length - 1);
  const y = value => bottom - (bottom - top) * value / max;
  for (let step = 0; step <= 4; step++) {
    const value = max * step / 4;
    chart.append(svg('line', { x1: left, x2: right, y1: y(value), y2: y(value) }),
      svg('text', { x: left - 7, y: y(value) + 4, 'text-anchor': 'end' }, number.format(value)));
  }
  for (let step = 0; step < 4; step++) {
    const index = Math.round((data.length - 1) * step / 3);
    chart.append(svg('text', { x: x(index), y: bottom + 25, 'text-anchor': 'middle' }, data[index].date.slice(5)));
  }
  const series = (points, className) => svg('path', { class: className,
    d: points.map((point, index) => (index ? 'L' : 'M') + x(index) + ' ' + y(point.value)).join(' ') });
  if (fanData) chart.append(series(fanData, 'series fan-series animate'));
  chart.append(series(data, 'series animate'));
  const guide = svg('line', { y1: top, y2: bottom });
  const pointer = svg('circle', { r: 5, fill: '#fff', stroke: 'var(--accent-bright)', 'stroke-width': 2.5 });
  chart.append(guide, pointer);
  const plot = group('studio-chart-plot', chart);
  const tooltip = node('div', 'studio-chart-tooltip');
  tooltip.setAttribute('role', 'tooltip');
  const date = node('strong');
  const values = node('div', 'studio-chart-tooltip-values');
  tooltip.append(date, values);
  plot.append(tooltip);
  const hide = () => {
    tooltip.hidden = true;
    guide.style.display = 'none';
    pointer.style.display = 'none';
  };
  let activeIndex = data.length - 1;
  function inspect(index) {
    activeIndex = index;
    const point = data[index];
    tooltip.hidden = false;
    guide.style.display = '';
    pointer.style.display = '';
    guide.setAttribute('x1', x(index));
    guide.setAttribute('x2', x(index));
    pointer.setAttribute('cx', x(index));
    pointer.setAttribute('cy', y(point.value));
    date.textContent = point.date.replaceAll('-', '/');
    const row = (label, value, fan = false) => {
      const item = node('div', 'studio-chart-tooltip-row' + (fan ? ' is-fan' : ''));
      item.append(node('span', 'studio-chart-tooltip-dot'), node('span', '', label + '：'), node('b', '', format(value)));
      return item;
    };
    values.replaceChildren(row(fanData ? '总播放量' : heading.replace(/^近\d+(天|年)/, ''), point.value));
    if (fanData) values.append(row('当前粉丝播放量', fanData[index].value, true));
    const matrix = chart.getScreenCTM();
    if (!matrix) return;
    const anchor = new DOMPoint(x(index), y(point.value)).matrixTransform(matrix);
    const bounds = plot.getBoundingClientRect();
    let tooltipX = anchor.x - bounds.left + 16;
    if (tooltipX + tooltip.offsetWidth > bounds.width - 8) tooltipX = anchor.x - bounds.left - tooltip.offsetWidth - 16;
    tooltip.style.left = Math.max(8, tooltipX) + 'px';
    tooltip.style.top = Math.max(8, Math.min(anchor.y - bounds.top + 12, bounds.height - tooltip.offsetHeight - 8)) + 'px';
  }
  chart.onpointermove = event => {
    const matrix = chart.getScreenCTM();
    if (!matrix) return;
    const position = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    const relativeX = position.x;
    if (relativeX < left || relativeX > right || position.y < top || position.y > bottom + 8) { hide(); return; }
    inspect(Math.max(0, Math.min(data.length - 1, Math.round((relativeX - left) / (right - left) * (data.length - 1)))));
  };
  chart.onpointerleave = hide;
  chart.setAttribute('tabindex', '0');
  chart.onfocus = () => inspect(activeIndex);
  chart.onblur = hide;
  chart.onkeydown = event => {
    if (event.key === 'Escape') { hide(); return; }
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    inspect(Math.max(0, Math.min(data.length - 1, activeIndex + (event.key === 'ArrowRight' ? 1 : -1))));
  };
  host.append(plot);
  hide();
}

function exportTrend(label, data) {
  const blob = new Blob(['\ufeff日期,' + label + '\n' + data.map(point => point.date + ',' + point.value).join('\n')],
    { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = link(url, '');
  anchor.download = label + '.csv';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const analyticsChoice = { days: 7, metric: 'plays' };
const incomeChoice = { days: 30, metric: 'total' };

async function trendPanel(settings, { endpoint, title, keys, ranges, variant, video = '' }) {
  const days = settings.days;
  const query = new URLSearchParams({ days, ...(video ? { video } : {}) });
  const data = await api(endpoint + '?' + query);
  const format = variant === 'income' ? money.format : number.format;
  const filter = select('时间范围', ranges, days);
  filter.onchange = () => {
    settings.days = Number(filter.value);
    refresh(variant === 'income' && location.pathname === '/studio/income' ? income : analytics);
  };
  const rangeLabel = ranges.find(([length]) => length === days)[1];
  const graph = group('studio-chart');
  const map = new Map(keys.map(key => [key, key === 'visitors' ? null : trendValues(data, days, key)]));
  const cards = new Map();
  const download = action('导出当前指标', () => exportTrend(metrics[settings.metric], map.get(settings.metric).series));
  function update(metric) {
    settings.metric = metric;
    for (const [key, element] of cards) element.setAttribute('aria-pressed', String(metric === key));
    const selected = map.get(metric);
    download.disabled = !selected;
    const fanData = metric === 'plays' ? trendValues(data, days, 'fanPlays').series : null;
    drawChart(graph, rangeLabel + metrics[metric], selected?.series, format, fanData);
  }
  for (const [key, values] of map) {
    const card = tile(metrics[key], values ? format(values.sum) : '—', () => update(key));
    if (values) {
      const delta = values.sum - values.previous;
      card.append(node('small', '', '较上期 ' + (delta >= 0 ? '+' : '') + format(delta)));
    } else card.append(node('small', '', '暂无采集'));
    cards.set(key, card);
  }
  update(settings.metric);
  return panel(subheading(title, node('span', 'studio-muted', '截至 ' + data.end),
    group('studio-tools', filter, download)), group(variant === 'analytics' ? 'studio-cards studio-analytics-cards' : 'studio-cards', ...cards.values()), graph);
}

const incomeOptions = {
  endpoint: '/income', title: '收益数据', keys: ['total', 'custom', 'monthly'],
  ranges: [[30, '近30天'], [365, '近1年']], variant: 'income',
};

async function analytics() {
  const analyticsVideo = new URLSearchParams(location.search).get('video') || '';
  const keys = analyticsVideo
    ? ['plays', 'likes', 'favorites', 'coins', 'comments', 'danmaku', 'shares']
    : ['plays', 'followers', 'likes', 'favorites', 'coins', 'comments', 'danmaku', 'shares'];
  const options = {
    endpoint: '/analytics', title: analyticsVideo ? '单稿件数据' : '核心数据概览', keys,
    ranges: [[7, '近7天'], [30, '近30天'], [90, '近90天']], variant: 'analytics', video: analyticsVideo,
  };
  const primary = await trendPanel(analyticsChoice, options);
  primary.append(node('p', 'studio-muted', '播放趋势按有计数时间的会话统计，新增粉丝按当前关注记录统计。'));
  if (analyticsVideo) return [primary, link('/studio/videos', '返回稿件管理', 'studio-btn')];
  return [primary];
}

async function income() {
  const [summary, graph] = await Promise.all([api('/overview'), trendPanel(incomeChoice, incomeOptions)]);
  return [panel(subheading('收益概况', link('/studio/charge', '查看充电计划 ›', 'studio-btn')),
    tile('累计收到充电', money.format(summary.received)),
    node('p', 'studio-muted', '统计来自站内充电记录。结算余额和提现状态暂无数据。')), graph];
}

let chargePage = 0;
async function charges() {
  const [summary, data] = await Promise.all([api('/overview'), api('/charges?page=' + chargePage)]);
  const table = node('table', 'studio-table');
  const head = node('thead');
  const headings = node('tr');
  for (const label of ['充电时间', '用户名', '充电金额', '充电类型', '留言']) {
    const cell = node('th', '', label);
    cell.scope = 'col';
    headings.append(cell);
  }
  head.append(headings);
  const body = node('tbody');
  for (const charge of data.items) {
    const row = node('tr');
    for (const value of [iso(charge.date), charge.name, money.format(charge.amount),
      charge.type === 1 ? '自定义充电' : '包月充电', charge.message || '—']) row.append(node('td', '', value));
    body.append(row);
  }
  table.append(head, body);
  return [panel(subheading('充电概况', link('/studio/income', '查看收益中心 ›', 'studio-btn')),
    tile('累计收到充电', money.format(summary.received))),
  panel(subheading('充电记录'), data.items.length ? group('studio-table-wrap', table) : node('p', 'studio-empty', '暂无充电记录'),
    pager(data.total, chargePage, page => { chargePage = page; refresh(charges); }))];
}

async function renderStudioRoute() {
  const token = ++request;
  const route = routes[location.pathname];
  manuscriptCollectionMode = false;
  manuscriptCollectionSelection.clear();
  for (const link of document.querySelectorAll('.studio-nav a')) {
    if (link.pathname === location.pathname || link.pathname === '/studio/videos' && location.pathname === '/studio/collections') {
      link.setAttribute('aria-current', 'page');
      const group = link.closest('details');
      if (group) group.open = true;
    }
    else link.removeAttribute('aria-current');
  }
  document.querySelector('dialog.studio-modal')?.close();
  if (!route) {
    setContent(panel(node('p', '', '页面不存在'), link('/studio', '返回创作首页', 'studio-btn')));
    content.removeAttribute('aria-busy');
    return;
  }
  const params = new URLSearchParams(location.search);
  if (route[1] === videos) {
    const state = params.get('state');
    videoQuery = { state: Object.hasOwn(states, state) ? state : 'all',
      q: (params.get('q') || '').slice(0, 80), sort: 'latest', page: 0 };
  }
  if (route[1] === analytics) {
    const metric = params.get('metric');
    analyticsChoice.metric = Object.hasOwn(overviewMetrics, metric) ? metric : 'plays';
  }
  document.title = route[0] + ' · dilidili 创作中心';
  content.setAttribute('aria-busy', 'true');
  const preserveManagement = account && content.querySelector('.manuscript-list-page')
    && [videos, studioCollections].includes(route[1]) && !params.has('action') && !params.has('edit');
  const previous = content.querySelector(':scope > :is(.studio-fans,.discussion)');
  if (previous && ['/studio/fans','/studio/comments','/studio/danmaku'].includes(location.pathname)) {
    // Keep the shell and current panel in place until setContent swaps in the next result.
    previous.inert = true;
  } else if (!preserveManagement) {
    leaveStudioView();
    content.replaceChildren();
  }
  if (!account) {
    try {
      accountRequest ??= api('/api/auth/me').finally(() => { accountRequest = undefined; });
      const member = await accountRequest;
      if (token !== request) return;
      account = member;
    } catch (error) {
      if (token !== request) return;
      if (error.status === 401) guest();
      else setContent(panel(node('p', '', '账号加载失败'), action('重新加载', renderStudioRoute)));
      content.removeAttribute('aria-busy');
      return;
    }
  }
  if (!preserveManagement) {
    const profile = document.getElementById('studio-account');
    const avatar = profile.querySelector('img');
    avatar.onerror = () => { avatar.onerror = null; avatar.src = '/assets/guest-avatar.gif'; };
    avatar.src = '/api/authors/' + encodeURIComponent(account.uid) + '/avatar';
    profile.querySelector('span').textContent = account.name;
    profile.hidden = false;
  }
  refreshStudioInboxUnread();
  return refresh(route[1]);
}

function navigateStudio(href) {
  const destination = new URL(href, location.href);
  const preserveManagement = content.querySelector('.manuscript-list-page')
    && ['/studio/videos', '/studio/collections'].includes(destination.pathname)
    && !destination.searchParams.has('action') && !destination.searchParams.has('edit');
  if (destination.href !== location.href) history.pushState(null, '', destination);
  if (!preserveManagement) window.scrollTo(0, 0);
  return renderStudioRoute();
}

document.addEventListener('click', event => {
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const anchor = event.target.closest('a[href]');
  if (!anchor || anchor.target || anchor.hasAttribute('download')) return;
  const destination = new URL(anchor.href, location.href);
  if (destination.origin !== location.origin || !Object.hasOwn(routes, destination.pathname)) return;
  event.preventDefault();
  navigateStudio(destination);
});
window.addEventListener('popstate', renderStudioRoute);
window.addEventListener('pagehide', leaveStudioView);
window.addEventListener('pageshow', event => { if (event.persisted) renderStudioRoute(); });
renderStudioRoute();

