const el = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const path = location.pathname;
let home = path === '/' || path === '/index.html';
const homeTitle = document.title;
document.querySelector('base').target = home ? '_blank' : '_self';
const search = path === '/search';
if (search && !params.get('keyword') && params.get('tag')) {
  params.set('keyword', params.get('tag'));
  params.delete('tag');
  history.replaceState(history.state, '', path + '?' + params + location.hash);
}
const popularPage = path === '/popular' || path === '/popular/must-watch' || path === '/popular/rank';
const collectionsPage = path === '/collections';
const creatorsPage = path === '/creators';
const discoveryPage = collectionsPage || creatorsPage;
const latestPage = path === '/latest';
const watching = path.startsWith('/video/');
const service = path.startsWith('/service/');
let category = path.startsWith('/channel/') ? path.split('/')[2] : null;
const authorId = path.startsWith('/space/') ? path.split('/')[2] : null;
const personalSpace = path === '/me';
function videoSort(filters) {
  const order = filters.get('sort');
  if (latestPage) return 'latest';
  if (['popular', 'latest', 'recommend', 'danmaku', 'favorites'].includes(order)) return order;
  return authorId ? 'latest' : 'recommend';
}
const sort = videoSort(params);
const page = Math.min(10000, Math.max(0, Number.parseInt(params.get('page'), 10) || 0));
const keyword = params.get('keyword') || '';
const tag = params.get('tag') || '';
const narrow = matchMedia('(max-width: 1399.9px)');
let items = [];
let slides = [];
let slideIndex = 0;
const feedPageSize = 20;
const categoryIcons = {
  '知识': 'knowledge', '科技': 'tech', '生活': 'life_joy', '美食': 'food', '游戏': 'game',
  '音乐': 'music', '运动': 'sports', '旅行': 'travel', '动画': 'douga', '影视': 'cinephile',
  '娱乐': 'entertainment', '人工智能': 'ai', '时尚美妆': 'fashion', 'Vlog': 'vlog', '动物': 'animal'
};
const feedVideoIds = new Set();
let feedNextPage = 0;
let feedHasMore = true;
let feedLoading = false;
let feedObserver;
let feedController = new AbortController();
let homeRefreshOffset = 0;
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', '#i-' + name);
  svg.setAttribute('aria-hidden', 'true');
  svg.append(use);
  return svg;
}

function categoryIcon(name) {
  const svg = icon('grid');
  if (Object.hasOwn(categoryIcons, name)) {
    svg.firstElementChild.setAttribute('href', '/assets/channel-icons.svg#' + categoryIcons[name]);
  }
  svg.classList.add('category-icon');
  return svg;
}

function node(tag, className, label) {
  const result = document.createElement(tag);
  if (className) result.className = className;
  if (label != null) result.textContent = label;
  return result;
}

async function api(path, options) {
  const response = await fetch('/api' + path, options);
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

function shortCount(count) {
  return count < 10000 ? String(count) : (count / 10000).toFixed(1).replace(/\.0$/, '') + '万';
}

function duration(seconds) {
  const mins = Math.floor(seconds / 60);
  const parts = mins >= 60 ? [Math.floor(mins / 60), mins % 60, seconds % 60] : [mins, seconds % 60];
  return parts.map((part) => String(part).padStart(2, '0')).join(':');
}

async function apiRequest(prefix, path, options = {}) {
  const { method = 'GET', body, keepalive = false, csrfToken, fallback } = options;
  const opt = { method, cache: 'no-store', keepalive };
  if (method === 'DELETE' || body !== undefined) {
    const token = csrfToken || (await authApi('csrf')).token;
    opt.headers = { 'X-CSRF-Token': token };
  }
  if (body !== undefined) {
    if (body instanceof FormData) {
      opt.body = body;
    } else {
      opt.headers['Content-Type'] = 'application/json';
      opt.body = JSON.stringify(body);
    }
  }
  const response = await fetch(prefix + path, opt);
  if (response.status === 204) return;
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(result.message || fallback), { status: response.status });
  return result;
}

function formatTime(iso) {
  if (!iso) return '';
  const [date, time = ''] = String(iso).split('T');
  return date + (time ? ' ' + time.slice(0, 5) : '');
}

function attachCover(img, url, category) {
  img.onerror = () => {
    img.removeAttribute('src');
    img.hidden = true;
    img.parentElement.dataset.fallback = category;
  };
  img.hidden = false;
  delete img.parentElement.dataset.fallback;
  img.src = url;
}

function card(video) {
  const result = node('article', 'card');
  const a = link('/video/' + encodeURIComponent(video.id), null, 'card-video');
  const cover = node('div', 'card-cover');
  const img = node('img');
  img.alt = '';
  img.loading = 'lazy';
  const stats = node('div', 'card-stats');
  const plays = node('span', '', shortCount(video.plays));
  const danmaku = node('span', '', shortCount(video.danmaku));
  plays.prepend(icon('play'));
  danmaku.prepend(icon('list'));
  const time = node('time', '', duration(video.duration));
  stats.append(plays, danmaku, time);
  if (video.streamUrl && (home || category || watching)) {
    bindCardPreview(a, cover, video.streamUrl, watching ? null : time);
  }
  cover.append(img, stats);
  attachCover(img, video.coverUrl, video.category);
  const title = node('h2', 'card-title', video.title);
  const date = video.publishedAt ? ' · ' + video.publishedAt.slice(5, 10) : '';
  const byline = node('p', 'card-byline');
  const author = link('/space/' + encodeURIComponent(video.authorId), null, 'card-author');
  author.append(node('span', 'up', 'UP'), video.author);
  byline.append(author, date);
  a.append(cover, title);
  result.append(a, byline);
  return result;
}

let cancelCardPreview;

function bindCardPreview(target, cover, streamUrl, time) {
  let cancel;
  target.addEventListener('pointerenter', event => {
    if (event.pointerType !== 'mouse') return;
    cancelCardPreview?.();
    const originalTime = time?.textContent;
    let player;
    const cleanup = () => {
      if (cancel !== cleanup) return;
      clearTimeout(timer);
      cancelCardPreview = cancel = null;
      if (!player) return;
      player.onplaying = player.onerror = player.ontimeupdate = null;
      player.pause();
      player.removeAttribute('src');
      player.load();
      player.remove();
      if (time) time.textContent = originalTime;
    };
    const timer = setTimeout(() => {
      if (!target.isConnected) return cleanup();
      player = node('video', 'card-hover-preview');
      player.muted = true;
      player.playsInline = true;
      player.loop = true;
      player.hidden = true;
      player.setAttribute('aria-hidden', 'true');
      const updateTime = () => {
        if (!time || player.hidden) return;
        const total = Number.isFinite(player.duration) ? duration(Math.floor(player.duration)) : originalTime;
        time.textContent = duration(Math.floor(player.currentTime)) + '/' + total;
      };
      player.onplaying = () => {
        player.hidden = false;
        updateTime();
      };
      player.ontimeupdate = updateTime;
      player.onerror = cleanup;
      player.src = streamUrl;
      cover.append(player);
      player.play().catch(cleanup);
    }, 220);
    cancelCardPreview = cancel = cleanup;
  });
  target.addEventListener('pointerleave', () => cancel?.());
}

window.addEventListener('pagehide', () => cancelCardPreview?.());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) cancelCardPreview?.();
});

function link(href, label, className) {
  const a = node('a', className, label);
  a.href = href;
  if (href === '/') a.target = '_self';
  return a;
}

function status(message) {
  el('status').textContent = message;
  el('status').hidden = !message;
}

function pageUrl(changes) {
  const next = new URLSearchParams(params);
  for (const [key, value] of Object.entries(changes)) next.set(key, value);
  return path + '?' + next;
}

function slidePopularTab(active, previous) {
  const line = node('span', 'popular-tab-line');
  previous?.querySelector('.popular-tab-line')?.remove();
  active.append(line);
  if (!previous || !line.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const start = previous.getBoundingClientRect();
  const end = active.getBoundingClientRect();
  if (!end.width) return;
  line.animate([
    { transform: `translate(${start.left - end.left}px, ${start.bottom - end.bottom}px) scaleX(${start.width / end.width})` },
    { transform: 'none' }
  ], { duration: 280, easing: 'cubic-bezier(.22,.8,.3,1)' });
}

function popularInfo(rank, mustWatch, cutoff) {
  const info = node('div', 'popular-info');
  const description = node('p', 'popular-description', rank ? '按上一完整周期的有效播放排名，每周五 18:00 更新'
    : mustWatch ? '这里是值得一看的站内精选视频' : '各个领域中新奇好玩的优质内容都在这里~');
  info.append(description);
  if (rank) info.append(cutoff);
  if (!rank && !mustWatch) {
    const trigger = node('button', 'popular-rules-trigger');
    trigger.type = 'button';
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.append(icon('popular-info'), '热门规则');
    const dialog = node('dialog', 'popular-rules-dialog');
    dialog.setAttribute('aria-labelledby', 'popular-rules-title');
    const panel = node('div', 'popular-rules-panel');
    const heading = node('h2', '', '热门规则');
    heading.id = 'popular-rules-title';
    const close = node('button', 'popular-rules-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', '关闭热门规则');
    close.autofocus = true;
    panel.append(heading, close,
      node('p', '', '北京时间每天 12:00 更新，统计近 7 天。有效播放 1 分、点赞 2 分、收藏和投币各 3 分、有效评论 1 分。同一用户对同一视频的同类互动只计一次，每过 3 天贡献减半。'),
      cutoff);
    dialog.append(panel);
    trigger.onclick = () => dialog.showModal();
    close.onclick = () => dialog.close();
    dialog.onclick = (event) => { if (event.target === dialog) dialog.close(); };
    info.append(trigger, dialog);
  }
  return info;
}

function loadPopular(categoriesRequest) {
  const tabs = node('nav', 'popular-tabs');
  tabs.setAttribute('aria-label', '热门栏目');
  const pages = [['/popular', '综合热门', 'popular-flame'], ['/popular/must-watch', '入站必刷', 'popular-medal'], ['/popular/rank', '排行榜', 'popular-podium']];
  for (const [url, label, symbol] of pages) {
    const tab = link(url);
    const badge = node('span', 'popular-tab-icon ' + symbol);
    badge.append(icon(symbol));
    tab.append(badge, node('span', '', label));
    tabs.append(tab);
  }
  const grid = el('video-grid');
  grid.classList.add('popular-grid');
  grid.hidden = false;
  grid.before(tabs);
  const filters = node('nav', 'popular-filters');
  filters.setAttribute('aria-label', '排行榜分区');
  let controller, active, info, cutoff, categoryId;

  function highlightCategory() {
    for (const item of filters.children) {
      if (item.dataset.categoryId === categoryId) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    }
  }
  categoriesRequest.then(categories => {
    for (const { id, name } of [{ id: '', name: '全部' }, ...categories]) {
      const item = link('/popular/rank' + (id ? '?categoryId=' + encodeURIComponent(id) : ''), name);
      item.dataset.categoryId = String(id);
      filters.append(item);
    }
    highlightCategory();
  }).catch(() => { filters.textContent = '分区暂时无法加载'; });

  function navigate(event) {
    const target = event.target.closest('a');
    if (!target || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (target.href !== location.href) history.pushState(null, '', target.href);
    loadVideos();
  }
  tabs.addEventListener('click', navigate);
  filters.addEventListener('click', navigate);
  window.addEventListener('popstate', loadVideos);

  async function loadVideos() {
    const tab = Array.from(tabs.children).find(item => item.pathname === location.pathname);
    if (!tab) return;
    const rank = tab.pathname === '/popular/rank';
    const mustWatch = tab.pathname === '/popular/must-watch';
    categoryId = rank ? new URLSearchParams(location.search).get('categoryId') || '' : '';
    if (active !== tab) {
      active?.removeAttribute('aria-current');
      tab.setAttribute('aria-current', 'page');
      slidePopularTab(tab, active);
      active = tab;
      document.title = tab.textContent + ' - dilidili';
      info?.remove();
      if (rank) grid.before(filters);
      else filters.remove();
      cutoff = node('span', 'popular-cutoff');
      info = popularInfo(rank, mustWatch, cutoff);
      grid.before(info);
    }
    if (rank) highlightCategory();
    cancelCardPreview?.();
    controller?.abort();
    controller = new AbortController();
    const { signal } = controller;
    grid.replaceChildren();
    status('正在加载…');
    try {
      const endpoint = rank ? '/popular/week' + (categoryId ? '?categoryId=' + encodeURIComponent(categoryId) : '')
        : mustWatch ? '/popular/must-watch' : '/popular/heat';
      const result = await api(endpoint, { signal });
      if (signal.aborted) return;
      cutoff.textContent = result.cutoff ? '本期结算：' + result.cutoff.slice(0, 16).replace('T', ' ') : '';
      const emptyMessage = rank
        ? (result.cutoff ? '此分区本期暂无上榜视频' : '排行榜尚未发布')
        : (mustWatch ? '暂无入选视频' : '暂无上榜视频');
      startListScroll(grid, result.items, entry => popularCard(entry, rank), emptyMessage, signal);
    } catch {
      if (!signal.aborted) status(rank ? '排行榜加载失败，请重新选择分区' : '热门加载失败，请刷新重试');
    }
  }
  return loadVideos();
}

function popularCard({ video, score, position, reason }, rank) {
  const item = node('article', 'popular-card');
  const url = '/video/' + encodeURIComponent(video.id);
  const cover = link(url, null, 'card-cover popular-cover');
  cover.setAttribute('aria-label', video.title);
  const img = node('img');
  img.alt = '';
  img.loading = 'lazy';
  cover.append(img);
  attachCover(img, video.coverUrl, video.category);
  if (rank) {
    const place = node('span', 'popular-rank popular-rank-' + position, position);
    place.title = '第 ' + position + ' 名';
    cover.append(place);
  }
  const content = node('div', 'popular-card-content');
  const title = node('h2', 'popular-card-title');
  title.append(link(url, video.title));
  const meta = node('div', 'popular-card-meta');
  if (!rank && !reason && score != null) meta.append(node('span', 'popular-label popular-heat', '热度 ' + Number(score).toFixed(1)));
  const author = link('/space/' + encodeURIComponent(video.authorId), null, 'popular-card-author');
  author.append(node('span', 'up', 'UP'), node('span', '', video.author));
  const stats = node('div', 'popular-card-stats');
  const plays = node('span', '', shortCount(rank ? score : video.plays));
  const danmaku = node('span', '', shortCount(video.danmaku));
  plays.title = rank ? '本期有效播放' : '播放量';
  danmaku.title = '弹幕数';
  plays.prepend(icon('play'));
  danmaku.prepend(icon('list'));
  stats.append(plays, danmaku);
  meta.append(author, stats);
  if (reason) {
    const label = node('span', 'popular-label popular-reason');
    label.title = reason;
    label.append(icon('popular-medal'), node('span', '', reason));
    meta.append(label);
  }
  content.append(title, meta);
  item.append(cover, content);
  return item;
}

function loadDiscovery() {
  const title = collectionsPage ? '视频合集' : '推荐UP主';
  el('feed-title').textContent = title;
  const form = el('discovery-search');
  const searchLabel = collectionsPage ? '搜索视频合集' : '搜索UP主';
  form.elements.type.value = collectionsPage ? 'collection' : 'user';
  form.elements.keyword.placeholder = searchLabel;
  form.elements.keyword.setAttribute('aria-label', searchLabel);
  form.hidden = false;
  document.title = title + ' - dilidili';
  el('video-grid').hidden = true;
  const grid = el('discovery-grid');
  grid.hidden = false;
  const more = el('feed-more');
  const endpoint = collectionsPage ? '/collections/search' : '/creators/recommended';
  const render = collectionsPage ? collectionCard : creatorCard;
  const empty = collectionsPage ? '暂无公开视频合集' : '暂无推荐 UP 主';
  let page = 0;
  let loading = false;
  let hasMore = true;
  const observer = observeMore(loadNextPage);

  async function loadNextPage() {
    if (loading || !hasMore) return;
    loading = true;
    observer?.unobserve(more);
    more.disabled = true;
    status(page ? '正在加载更多…' : '正在加载…');
    try {
      const result = await api(endpoint + '?' + new URLSearchParams({ page, size: feedPageSize }));
      grid.append(...result.items.map(render));
      page++;
      hasMore = result.hasMore;
      more.hidden = !hasMore;
      more.textContent = '加载更多';
      status(hasMore ? '' : grid.childElementCount ? '已展示全部内容' : empty);
      if (hasMore) observer?.observe(more);
      else observer?.disconnect();
    } catch {
      more.hidden = false;
      more.textContent = '重试';
      status('加载失败，请重试');
    } finally {
      loading = false;
      more.disabled = false;
    }
  }
  return loadNextPage();
}

function collectionCard(entry) {
  const id = encodeURIComponent(entry.authorId);
  const authorUrl = '/space/' + id;
  const href = authorUrl + '?tab=collection&collection=' + encodeURIComponent(entry.id);
  const row = node('article', 'discovery-row');
  const text = node('div', 'discovery-copy');
  const heading = node('h2', 'discovery-title');
  heading.append(link(href, entry.title));
  text.append(heading);
  if (entry.firstTitle) text.append(node('p', 'discovery-summary', '首集 · ' + entry.firstTitle));

  const profile = link(authorUrl, null, 'discovery-profile');
  profile.setAttribute('aria-label', entry.author + ' 的个人主页');
  const avatar = node('img', 'discovery-avatar');
  avatar.alt = '';
  avatar.loading = 'lazy';
  avatar.onerror = () => { avatar.hidden = true; };
  avatar.src = '/api/authors/' + id + '/avatar';
  profile.append(avatar, node('span', '', entry.author));
  const byline = node('div', 'discovery-meta');
  byline.append(profile, node('span', '', shortCount(entry.videos) + ' 个视频'),
    node('span', '', shortCount(entry.subscribers) + ' 人订阅'));
  text.append(byline);

  const cover = link(href, null, 'card-cover discovery-cover');
  cover.setAttribute('aria-label', entry.title);
  const image = node('img');
  image.alt = '';
  image.loading = 'lazy';
  cover.append(image);
  attachCover(image, '/api/collections/' + encodeURIComponent(entry.id) + '/cover', entry.title);
  row.append(text, cover);
  return row;
}

function creatorCard(entry) {
  const id = encodeURIComponent(entry.id);
  const profile = '/space/' + id;
  const row = node('article', 'creator-row');
  const avatar = link(profile, null, 'creator-avatar');
  avatar.setAttribute('aria-label', entry.name + ' 的个人主页');
  const image = node('img');
  image.alt = '';
  image.loading = 'lazy';
  image.onerror = () => avatar.replaceChildren(Array.from(entry.name || 'UP')[0]);
  image.src = '/api/authors/' + id + '/avatar';
  avatar.append(image);

  const info = node('div', 'creator-info');
  const heading = node('h2', 'creator-name');
  heading.append(link(profile, entry.name));
  info.append(heading);
  const signature = entry.signature?.trim();
  if (signature) info.append(node('p', 'creator-signature', signature));
  const stats = node('p', 'creator-stats');
  stats.append(node('span', '', shortCount(entry.videos) + ' 个视频'),
    node('span', '', shortCount(entry.followers) + ' 位粉丝'));
  const sample = node('p', 'creator-sample');
  sample.append('代表作 · ', link('/video/' + encodeURIComponent(entry.sampleVideoId), entry.sampleVideoTitle));
  info.append(stats, sample);
  row.append(avatar, info);
  return row;
}

function featuredCardCount() {
  return home ? (narrow.matches ? 4 : 6) : category ? (narrow.matches ? 2 : 3) : 0;
}

function renderCards() {
  cancelCardPreview?.();
  const count = featuredCardCount();
  el('top-cards').replaceChildren(...items.slice(0, count).map(card));
  el('video-grid').replaceChildren(...items.slice(count).map(card));
}

let slideTimer;
function scheduleHomeSlide() {
  clearTimeout(slideTimer);
  if (!home || slides.length < 2 || document.hidden) return;
  const carousel = document.querySelector('.carousel');
  if (carousel.matches(':hover') || carousel.querySelector(':focus-visible')) return;
  slideTimer = setTimeout(() => {
    slideIndex = (slideIndex + 1) % slides.length;
    renderSlide();
  }, 4000);
}

function renderSlide() {
  const slide = slides[slideIndex];
  attachCover(el('slide-image'), slide.coverUrl, slide.category);
  el('slide-title').textContent = slide.title;
  el('slide-action').href = slide.id ? '/video/' + slide.id : '/popular';
  el('slide-action').setAttribute('aria-label', slide.title);
  el('dots').replaceChildren(...slides.map((_, index) => {
    const button = node('button', index === slideIndex ? 'active' : '');
    button.setAttribute('aria-label', '第 ' + (index + 1) + ' 张');
    button.setAttribute('aria-current', String(index === slideIndex));
    button.onclick = () => { slideIndex = index; renderSlide(); el('dots').children[index].focus(); };
    return button;
  }));
  scheduleHomeSlide();
}

function rotateHomeCards() {
  const count = featuredCardCount();
  if (items.length < 2 * count) return;
  const lastGroup = Math.floor(items.length / count) - 1;
  const start = (homeRefreshOffset++ % lastGroup + 1) * count;
  for (let i = 0; i < count; i++) {
    [items[i], items[start + i]] = [items[start + i], items[i]];
  }
  renderCards();
}

async function loadScrollingFeed() {
  if (feedLoading || !feedHasMore) return;
  const { signal } = feedController;
  feedLoading = true;
  const more = el('feed-more');
  feedObserver?.unobserve(more);
  more.disabled = true;
  status(items.length ? '正在加载更多视频…' : '正在加载视频…');
  try {
    const filters = new URLSearchParams(location.search);
    const query = new URLSearchParams({ page: feedNextPage, size: feedPageSize, sort: videoSort(filters) });
    if (category) query.set('categoryId', category);
    if (!home) {
      if (filters.get('keyword')) query.set('q', filters.get('keyword'));
      if (filters.get('tag')) query.set('tag', filters.get('tag'));
    }
    const result = await api('/videos?' + query, { signal });
    if (signal.aborted) return;
    const start = items.length;
    for (const video of result.items) {
      if (feedVideoIds.has(video.id)) continue;
      feedVideoIds.add(video.id);
      items.push(video);
    }
    const count = featuredCardCount();
    el('top-cards').append(...items.slice(start, count).map(card));
    el('video-grid').append(...items.slice(Math.max(start, count)).map(card));
    if (!feedNextPage && (home || category)) {
      slides = items.slice(0, 4);
      el('featured').hidden = !slides.length;
      document.querySelector('.carousel').hidden = !slides.length;
      if (slides.length) renderSlide();
    }
    if (home) el('refresh').hidden = items.length < 2 * count;
    feedNextPage++;
    feedHasMore = result.hasMore;
    more.hidden = !feedHasMore;
    more.textContent = '加载更多';
    status(feedHasMore ? '' : items.length ? '已展示全部视频' : category ? '本分区暂无视频' : '暂无视频');
    if (feedHasMore) feedObserver?.observe(more);
  } catch {
    if (signal.aborted) return;
    more.hidden = false;
    more.textContent = '重试';
    status('视频加载失败，请重试');
  } finally {
    if (!signal.aborted) {
      feedLoading = false;
      more.disabled = false;
    }
  }
}

function observeMore(load) {
  const more = el('feed-more');
  more.onclick = load;
  if ('IntersectionObserver' in window) {
    return new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) load();
    }, { rootMargin: '0px 0px 600px 0px' });
  }
}

function startListScroll(grid, entries, render, emptyMessage, signal) {
  const more = el('feed-more');
  let offset = 0;
  const observer = observeMore(appendBatch);
  signal?.addEventListener('abort', () => {
    observer?.disconnect();
    more.onclick = null;
    more.hidden = true;
  }, { once: true });
  function appendBatch() {
    if (signal?.aborted) return;
    observer?.unobserve(more);
    const batch = entries.slice(offset, offset + feedPageSize);
    grid.append(...batch.map(render));
    offset += batch.length;
    more.hidden = offset >= entries.length;
    status(!entries.length ? emptyMessage : more.hidden ? '已展示全部内容' : '');
    if (!more.hidden) observer?.observe(more);
  }
  grid.replaceChildren();
  appendBatch();
}

async function init() {
  document.body.classList.toggle('popular-page', popularPage);
  if (path === '/account' || path.startsWith('/account/')) {
    document.body.classList.add('account-center-page');
    document.querySelector('.channels').hidden = true;
    document.querySelector('.feed').hidden = true;
    setupChannelNavigation();
    loadCategories();
    return;
  }
  if (path === '/history') {
    document.body.classList.add('history-page');
    document.querySelector('.channels').hidden = true;
    document.querySelector('.feed').hidden = true;
    document.title = '历史记录 - dilidili';
    setupChannelNavigation();
    loadCategories();
    return;
  }
  if (path === '/messages') {
    document.body.classList.add('message-center-page');
    document.querySelector('.channels').hidden = true;
    document.querySelector('.feed').hidden = true;
    el('message-center').hidden = false;
    document.title = '消息中心 - dilidili';
    setupChannelNavigation();
    loadCategories();
    return;
  }
  if (path === '/reports' || path.startsWith('/reports/')) {
    document.body.classList.add('report-center-page');
    document.querySelector('.channels').hidden = true;
    document.querySelector('.feed').hidden = true;
    el('report-page').hidden = false;
    document.title = (path === '/reports' ? '我的举报' : '举报详情') + ' - dilidili';
    setupChannelNavigation();
    loadCategories();
    if (typeof initReportCenter === 'function') initReportCenter();
    return;
  }
  if (path === '/level') {
    document.querySelector('.channels').hidden = true;
    document.querySelector('.feed').hidden = true;
    el('level-page').hidden = false;
    document.title = '正式会员等级相关 - dilidili';
    setupChannelNavigation();
    loadCategories();
    return;
  }
  if (path === '/quiz') {
    document.body.classList.add('quiz-page');
    document.querySelector('.channels').hidden = true;
    document.querySelector('.feed').hidden = true;
    el('quiz-page').hidden = false;
    document.title = '转正答题 - dilidili';
    setupChannelNavigation();
    loadCategories();
    if (typeof initQuiz === 'function') initQuiz();
    return;
  }
  document.body.classList.toggle('discovery-page', discoveryPage);
  document.body.classList.toggle('watch-page', watching);
  document.body.classList.toggle('channel-page', Boolean(category));
  document.body.classList.toggle('search-page', search);
  document.body.classList.toggle('author-page', Boolean(authorId));
  document.body.classList.toggle('personal-space-page', personalSpace);
  document.querySelector('.channels').hidden = watching || service || discoveryPage || Boolean(authorId) || personalSpace;
  document.querySelector('.channel-links a[href="' + path + '"]')?.setAttribute('aria-current', 'page');
  el('author-profile').hidden = !authorId;
  document.querySelector('.feed').hidden = watching || service || Boolean(authorId) || personalSpace;
  el('video-page').hidden = !watching;
  el('service-page').hidden = !service;
  el('featured').hidden = !home;
  el('refresh').hidden = true;
  el('feed-toolbar').hidden = home;
  el('keyword').value = keyword;
  if (service) {
    const name = decodeURIComponent(path.split('/')[2]);
    el('service-title').textContent = name;
    el('service-message').textContent = name + '功能尚未接入';
    document.title = name + ' - dilidili';
    return;
  }
  if (watching) {
    setupChannelNavigation({ alwaysPinned: true });
    return Promise.all([loadWatchPage(), loadCategories()]);
  }
  if (personalSpace) {
    setupChannelNavigation();
    setupPersonalSpace();
    return loadCategories();
  }
  if (authorId) return loadSpace();
  if (search) {
    setupChannelNavigation();
    return Promise.all([loadSearch(), loadCategories()]);
  }
  if (popularPage) {
    document.querySelector('.channels').hidden = true;
    el('feed-toolbar').hidden = true;
    setupChannelNavigation();
    const categoriesRequest = api('/categories');
    return Promise.all([loadPopular(categoriesRequest), loadCategories(categoriesRequest)]);
  }
  if (discoveryPage) {
    setupChannelNavigation({ alwaysPinned: true });
    return Promise.all([loadDiscovery(), loadCategories()]);
  }
  const title = category ? '分区视频' : latestPage ? '最新发布' : '推荐视频';
  el('feed-title').textContent = title;
  if (!home) document.title = title + ' - dilidili';
  el('feed-note').textContent = '';
  if (category) {
    document.querySelector('.carousel').setAttribute('aria-label', '分区精选视频');
  }
  if (home || category) {
    setupChannelNavigation();
    setupChannelSwitching();
  }
  if (!home && !category && !latestPage) {
    const tabs = node('nav', 'sort-tabs');
    tabs.setAttribute('aria-label', '视频排序');
    for (const [key, label] of [['recommend', '综合排序'], ['popular', '最多播放'], ['latest', '最新发布']]) {
      const a = link(pageUrl({ sort: key, page: 0 }), label, key === sort ? 'active' : '');
      if (key === sort) a.setAttribute('aria-current', 'page');
      tabs.append(a);
    }
    el('feed-toolbar').after(tabs);
  }
  if (home || category) el('refresh').onclick = rotateHomeCards;
  feedObserver = observeMore(loadScrollingFeed);
  loadScrollingFeed();
  return loadCategories();
}

function observeHeaderPin(target, update) {
  let frame = null;
  const schedule = () => {
    if (frame !== null) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      update(target.getBoundingClientRect().bottom);
    });
  };
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  window.addEventListener('pageshow', schedule);
  window.addEventListener('popstate', schedule);
  document.addEventListener('channelchange', schedule);
  new ResizeObserver(schedule).observe(target);
  update(target.getBoundingClientRect().bottom);
}

function setupChannelNavigation({ alwaysPinned = false } = {}) {
  const bar = document.querySelector('.navbar');
  const banner = document.querySelector('.banner');
  const homeLink = bar.querySelector('.home-link');
  const start = node('div', 'channel-nav-start');
  const logo = link('/', null, 'channel-nav-logo');
  logo.setAttribute('aria-label', '返回首页');
  logo.append(node('span', 'nav-brand-mark'));

  const trigger = node('div', 'channel-nav-trigger');
  const toggle = node('button', 'channel-nav-toggle');
  toggle.type = 'button';
  toggle.setAttribute('aria-label', '选择分区');
  toggle.setAttribute('aria-controls', 'channel-nav-list');
  toggle.setAttribute('aria-expanded', 'false');
  toggle.append(icon('right'));
  const panel = node('div', 'channel-nav-panel');
  panel.inert = true;
  const list = node('ul', 'channel-nav-list');
  list.id = 'channel-nav-list';
  list.append(node('li', 'channel-nav-message', '正在加载分区…'));
  panel.append(list);

  homeLink.before(start);
  trigger.append(homeLink, toggle);
  start.append(logo, trigger, panel);
  const setOpen = (open) => {
    if (open && !bar.classList.contains('channel-nav-stuck')) return;
    panel.inert = !open;
    toggle.setAttribute('aria-expanded', String(open));
    start.classList.toggle('channel-nav-open', open);
  };
  trigger.addEventListener('pointerenter', (event) => {
    if (event.pointerType === 'mouse') setOpen(true);
  });
  start.addEventListener('pointerleave', () => {
    if (!panel.contains(document.activeElement)) setOpen(false);
  });
  start.addEventListener('focusout', (event) => {
    if (!start.contains(event.relatedTarget)) setOpen(false);
  });
  toggle.onclick = () => setOpen(panel.inert);
  start.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || panel.inert) return;
    toggle.focus();
    setOpen(false);
  });
  document.addEventListener('pointerdown', (event) => {
    if (!start.contains(event.target)) setOpen(false);
  });

  const pin = (stuck) => {
    if (!stuck) setOpen(false);
    bar.classList.toggle('channel-nav-stuck', stuck);
  };
  if (alwaysPinned || document.body.classList.contains('inner-page')) {
    pin(true);
    return;
  }
  observeHeaderPin(banner, bottom => pin(bottom <= 0));
}

function syncChannelHeader() {
  const current = category ? '/channel/' + category : '/';
  const heading = el('feed-title');
  heading.textContent = home ? '推荐视频' : '分区视频';
  document.title = home ? homeTitle : '分区视频 - dilidili';
  for (const a of document.querySelectorAll('#categories a, #channel-nav-list a, .home-channel-options a')) {
    const selected = a.pathname === current;
    a.classList.toggle('active', selected);
    if (selected) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
    if (selected && category && a.closest('#categories')) {
      heading.replaceChildren(categoryIcon(a.textContent), a.textContent);
      document.title = a.textContent + ' - dilidili';
    }
  }
}

function setupChannelSwitching() {
  function switchFeed() {
    const match = location.pathname.match(/^\/channel\/(\d+)$/);
    if (!match && !['/', '/index.html'].includes(location.pathname)) return;
    category = match ? match[1] : null;
    home = !category;
    document.dispatchEvent(new Event('channelchange'));
    document.querySelector('base').target = home ? '_blank' : '_self';
    document.body.classList.toggle('channel-page', !home);
    el('feed-toolbar').hidden = home;
    document.querySelector('.carousel').setAttribute('aria-label', home ? '首页轮播' : '分区精选视频');
    syncChannelHeader();

    feedController.abort();
    feedController = new AbortController();
    feedObserver?.disconnect();
    cancelCardPreview?.();
    clearTimeout(slideTimer);
    items = [];
    slides = [];
    slideIndex = homeRefreshOffset = feedNextPage = 0;
    feedVideoIds.clear();
    feedHasMore = true;
    feedLoading = false;
    el('top-cards').replaceChildren();
    el('video-grid').replaceChildren();
    el('featured').hidden = el('refresh').hidden = el('feed-more').hidden = true;
    loadScrollingFeed();
  }
  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const a = event.target.closest('#categories a, #channel-nav-list a, .home-channel-options a, .home-link, .channel-nav-logo, .banner-logo');
    if (!a || a.origin !== location.origin || !/^\/(?:channel\/\d+)?$/.test(a.pathname)) return;
    event.preventDefault();
    if (a.href !== location.href) {
      history.pushState(null, '', a.href);
      switchFeed();
    }
    if (!a.closest('#categories')) window.scrollTo({ top: 0, behavior: 'instant' });
  });
  window.addEventListener('popstate', switchFeed);
}

function setupHomeChannelBar(categories) {
  const channels = document.querySelector('.channels');
  const header = document.querySelector('.navbar');
  const nav = node('nav', 'home-channel-bar');
  nav.setAttribute('aria-label', '首页分区导航');
  nav.hidden = true;

  const row = node('div', 'layout home-channel-row');
  const shortcuts = node('div', 'home-channel-shortcuts');
  const popular = channels.querySelector('.channel-icons a').cloneNode(true);
  shortcuts.append(popular);

  const viewport = node('div', 'home-channel-viewport');
  viewport.id = 'home-channel-options';
  const options = node('div', 'home-channel-options');
  const links = categories.map(({ id, name }) => link('/channel/' + encodeURIComponent(id), name));
  options.append(...links);
  viewport.append(options);

  const toggle = node('button', 'home-channel-toggle');
  toggle.type = 'button';
  toggle.setAttribute('aria-label', '展开全部分区');
  toggle.setAttribute('aria-controls', viewport.id);
  toggle.setAttribute('aria-expanded', 'false');
  toggle.append(icon('right'));
  row.append(shortcuts, toggle, viewport);
  nav.append(row);
  header.after(nav);

  let expanded = false;
  const measure = () => {
    if (nav.hidden) return;
    const firstRow = links[0].offsetTop;
    viewport.style.setProperty('--home-channel-full-height', options.offsetHeight + 'px');
    for (const a of links) a.inert = !expanded && a.offsetTop !== firstRow;
    toggle.style.visibility = links.every((a) => a.offsetTop === firstRow) ? 'hidden' : '';
  };
  const setExpanded = (open) => {
    if (!open && expanded) options.scrollTop = 0;
    expanded = open;
    nav.classList.toggle('home-channel-expanded', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? '收起全部分区' : '展开全部分区');
    measure();
  };
  toggle.addEventListener('pointerenter', (event) => {
    if (event.pointerType === 'mouse') setExpanded(true);
  });
  toggle.onclick = () => setExpanded(!expanded);
  nav.addEventListener('pointerleave', () => {
    if (!viewport.contains(document.activeElement)) setExpanded(false);
  });
  nav.addEventListener('focusout', (event) => {
    if (!nav.contains(event.relatedTarget)) setExpanded(false);
  });
  nav.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !expanded) return;
    toggle.focus();
    setExpanded(false);
  });
  document.addEventListener('pointerdown', (event) => {
    if (expanded && !nav.contains(event.target)) setExpanded(false);
  });

  const pin = (stuck) => {
    if (nav.hidden === !stuck) return;
    if (!stuck) setExpanded(false);
    nav.hidden = !stuck;
    measure();
  };
  observeHeaderPin(channels, bottom => {
    const headerHeight = header.offsetHeight;
    nav.style.top = headerHeight + 'px';
    pin(home && header.classList.contains('channel-nav-stuck') && bottom <= headerHeight);
  });
  new ResizeObserver(measure).observe(options);
}

async function loadCategories(categoriesRequest = api('/categories')) {
  const menu = el('channel-nav-list');
  try {
    const categories = await categoriesRequest;
    el('categories').replaceChildren(link('/', '首页'), ...categories.map(item => link('/channel/' + item.id, item.name)));
    if ((home || category) && categories.length) setupHomeChannelBar(categories);
    if (menu && categories.length) {
      menu.replaceChildren(...categories.map(({ id, name }) => {
        const row = node('li');
        const item = link('/channel/' + encodeURIComponent(id));
        item.append(categoryIcon(name), name);
        row.append(item);
        return row;
      }));
    } else if (menu) {
      menu.replaceChildren(node('li', 'channel-nav-message', '暂无可选分区'));
    }
    if (home || category) syncChannelHeader();
  } catch {
    el('categories').textContent = '分区暂时不可用';
    if (menu) menu.replaceChildren(node('li', 'channel-nav-message', '分区暂时不可用'));
  }
}

if (home || category) {
  const carousel = document.querySelector('.carousel');
  carousel.addEventListener('mouseenter', () => clearTimeout(slideTimer));
  carousel.addEventListener('mouseleave', scheduleHomeSlide);
  carousel.addEventListener('focusin', scheduleHomeSlide);
  carousel.addEventListener('focusout', () => queueMicrotask(scheduleHomeSlide));
  document.addEventListener('visibilitychange', scheduleHomeSlide);
  window.addEventListener('pagehide', () => clearTimeout(slideTimer));
  window.addEventListener('pageshow', scheduleHomeSlide);
}

el('prev-slide').onclick = () => { if (slides.length) { slideIndex = (slideIndex + slides.length - 1) % slides.length; renderSlide(); } };
el('next-slide').onclick = () => { if (slides.length) { slideIndex = (slideIndex + 1) % slides.length; renderSlide(); } };
document.querySelector('.back-top').onclick = () => window.scrollTo({ top: 0, behavior: 'smooth' });
if (home || category) {
  narrow.addEventListener('change', () => {
    renderCards();
    if (home) el('refresh').hidden = items.length < 2 * featuredCardCount();
  });
}
// Page initialization uses helpers from the deferred login and interaction scripts.
// DOMContentLoaded fires only after all deferred scripts have finished evaluating.
function startPage() {
  init().catch(error => {
    console.error('Page initialization failed:', error);
    const target = authorId ? el('space-content') : document.querySelector('.feed');
    if (target) target.replaceChildren(node('p', 'space-empty', '页面加载失败，请刷新重试'));
  });
}
if (document.readyState !== 'complete') document.addEventListener('DOMContentLoaded', startPage, { once: true });
else startPage();
