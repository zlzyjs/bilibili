function spaceFeaturedVideo(video, note = '') {
  const result = card(video);
  result.classList.add('space-featured-video');
  const playable = result.querySelector('.card-video');
  const coverStats = result.querySelector('.card-stats');
  const details = node('div', 'space-featured-details');
  const stats = node('div', 'space-featured-stats');
  stats.append(...coverStats.querySelectorAll('span'));
  if (video.publishedAt) {
    const [month, day] = video.publishedAt.slice(5, 10).split('-').map(Number);
    const date = node('time', '', month + '月' + day + '日');
    date.dateTime = video.publishedAt;
    stats.append(date);
  }
  details.append(result.querySelector('.card-title'), stats);
  if (note) details.append(node('p', 'personal-featured-note', note));
  playable.append(details);
  result.querySelector('.card-byline').remove();
  return result;
}

function spaceMoreLink(href) {
  const more = link(href, '查看更多', 'space-action-link space-more-link');
  more.append(icon('right'));
  return more;
}

function spacePlayAllLink(href) {
  const playAll = link(href, '播放全部', 'space-action-link');
  playAll.prepend(icon('space-play-all'));
  return playAll;
}

function isSpaceLinkClick(event) {
  return !event.defaultPrevented && event.button === 0
    && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
}

function spaceTabLinks(url, videoCount, collectionCount, showFavorites) {
  const definitions = [
    ['home', '主页', 'space-house'], ['uploads', '投稿 ' + videoCount, 'space-upload'],
    ['lists', '合集 ' + collectionCount, 'space-layers'],
  ];
  if (showFavorites) definitions.push(['favorites', '收藏', 'space-favorite']);
  return new Map(definitions.map(([key, label, symbol]) => {
    const entry = link(url(key === 'home' ? {} : { tab: key }), null);
    entry.append(icon(symbol), node('span', '', label));
    entry.dataset.tab = key;
    return [key, entry];
  }));
}

function spaceTabIndicator(tabs) {
  const indicator = node('span', 'search-tab-indicator');
  indicator.setAttribute('aria-hidden', 'true');
  indicator.hidden = true;
  function align() {
    const active = tabs.querySelector('a.active');
    indicator.hidden = !active || !tabs.offsetWidth;
    if (indicator.hidden) return;
    indicator.style.transform = 'translateX(' + active.offsetLeft + 'px)';
    indicator.style.width = active.offsetWidth + 'px';
  }
  window.addEventListener('resize', align);
  return { indicator, align };
}

function setSpaceTab(tabLinks, activeTab) {
  for (const [key, entry] of tabLinks) {
    entry.classList.toggle('active', key === activeTab);
    if (key === activeTab) entry.setAttribute('aria-current', 'page');
    else entry.removeAttribute('aria-current');
  }
}

function appendSpaceStats(counts, stats) {
  for (const [label, count] of [['获赞数', stats.likes], ['播放数', stats.plays]]) {
    const item = node('span', 'personal-stat', label);
    item.append(node('strong', '', shortCount(count)));
    counts.append(item);
  }
}

function spaceFavoriteCover(coverId) {
  const stack = node('div', 'personal-favorite-stack');
  const cover = node('div', 'personal-favorite-cover');
  cover.append(icon('tv'));
  if (coverId) {
    const image = node('img');
    image.alt = '';
    image.loading = 'lazy';
    image.addEventListener('error', () => image.remove(), { once: true });
    image.src = '/api/videos/' + encodeURIComponent(coverId) + '/cover';
    cover.append(image);
  }
  stack.append(cover);
  return stack;
}

function spaceFavoriteTile(folder, href) {
  const entry = link(href, null, 'personal-favorite-tile');
  const stack = spaceFavoriteCover(folder.coverVideoId);
  const overlay = node('span', 'personal-favorite-count', folder.count + '个视频');
  if (folder.privateFolder) overlay.prepend(icon('space-lock'));
  stack.firstElementChild.append(overlay);
  entry.append(stack, node('h3', '', folder.name), node('p', '', folder.privateFolder ? '私有' : '公开'));
  return entry;
}

function spaceViewTools(view, params, page, url) {
  const layoutToggle = (compact) => {
    const enabled = params.get('layout') === compact;
    const a = link(url({ ...Object.fromEntries(params), layout: enabled ? '' : compact }), null, 'space-layout-toggle');
    a.setAttribute('aria-label', compact === 'cards' ? enabled ? '按合集分组展开' : '显示合集封面卡片' : enabled ? '切换网格显示' : '切换列表显示');
    a.title = a.getAttribute('aria-label');
    a.append(icon(compact === 'cards' ? enabled ? 'rows' : 'grid' : enabled ? 'grid' : 'rows'));
    return a;
  };
  const playAll = (entry) => {
    if (!entry) return null;
    return spacePlayAllLink('/video/' + encodeURIComponent(entry.id));
  };
  const pagination = (result) => {
    const nav = node('nav', 'pagination');
    nav.setAttribute('aria-label', '视频分页');
    if (page) nav.append(link(url({ ...Object.fromEntries(params), page: page - 1 }), '上一页', 'secondary'));
    if (page || result.hasMore) nav.append(node('span', '', '第 ' + (page + 1) + ' 页'));
    if (result.hasMore) nav.append(link(url({ ...Object.fromEntries(params), page: page + 1 }), '下一页', 'secondary'));
    return nav;
  };
  const grid = (entries) => {
    const list = view === 'uploads' && params.get('layout') === 'list';
    const result = node('div', 'space-grid' + (list ? ' space-video-list' : ''));
    result.append(...entries.map((video) => {
      const result = card(video);
      const date = node('span', '', video.publishedAt?.slice(0, 10) || '');
      const byline = result.querySelector('.card-byline');
      byline.replaceChildren(date);
      if (list) {
        result.querySelector('.card-video').append(node('p', 'space-video-description', video.description || '-'));
        byline.prepend(...result.querySelectorAll('.card-stats > span'));
      }
      return result;
    }));
    return result;
  };
  const section = (title, entries) => {
    const result = node('section', 'space-section');
    const heading = node('div', 'space-heading');
    heading.append(node('h2', '', title));
    result.append(heading, entries.length ? grid(entries) : node('p', 'space-empty', '暂无公开视频'));
    return result;
  };
  const empty = (message) => {
    const result = node('div', 'space-empty-state');
    const picture = node('img');
    picture.src = '/assets/space-empty.svg';
    picture.alt = '';
    result.append(picture, node('p', '', message));
    return result;
  };
  return { layoutToggle, playAll, pagination, grid, section, empty };
}

async function spaceCollectionContent({ view, params, page, url, videos, collections, navigate }) {
  const { layoutToggle, playAll, pagination, section, empty } = spaceViewTools(view, params, page, url);
  const collectionUrl = (id) => url({ tab: 'collection', collection: id });
  if (view === 'collection') {
    const collection = collections.find((entry) => entry.id === params.get('collection'));
    if (!collection) return [empty('合集不存在或不属于这位作者')];
    const collectionSort = params.get('sort') === 'reverse' ? 'reverse' : 'sequence';
    const result = await videos({ compilationId: collection.id, sort: collectionSort, page });
    const block = section('合集·' + collection.title, result.items);
    block.classList.add('space-collection-detail');
    const back = link(url({ tab: 'lists' }), null, 'collection-back');
    back.setAttribute('aria-label', '返回合集列表');
    back.append(icon('left'));
    block.firstChild.prepend(back);
    const tools = node('div', 'collection-tools');
    const first = page ? (await videos({ compilationId: collection.id, sort: collectionSort, page: 0, size: 1 })).items[0] : result.items[0];
    if (first) tools.append(playAll(first));
    const order = node('details', 'collection-sort');
    const trigger = node('summary', '', collectionSort === 'reverse' ? '倒序排序' : '默认排序');
    trigger.append(icon('right'));
    const choices = node('div', 'collection-sort-options');
    for (const [value, label] of [['sequence', '默认排序'], ['reverse', '倒序排序']]) {
      const option = link(url({ tab: 'collection', collection: collection.id, sort: value }), label);
      if (value === collectionSort) option.setAttribute('aria-current', 'true');
      option.addEventListener('click', event => {
        if (!isSpaceLinkClick(event)) return;
        event.preventDefault();
        order.open = false;
        trigger.focus();
        if (value !== collectionSort) navigate(option.href);
      });
      choices.append(option);
    }
    order.append(trigger, choices);
    order.addEventListener('focusout', event => {
      if (!order.contains(event.relatedTarget)) order.open = false;
    });
    order.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !order.open) return;
      event.preventDefault();
      order.open = false;
      trigger.focus();
    });
    tools.append(order);
    block.firstChild.after(node('p', 'collection-summary', '合集 · ' + collection.videos + ' 个视频'), tools);
    return [block, pagination(result)];
  }
  const blocks = await Promise.all(collections.map(async (collection) => {
    const result = await videos({ compilationId: collection.id, size: view === 'home' ? 5 : 6, sort: 'sequence' });
    if (view === 'lists' && params.get('layout') === 'cards') {
      const a = link(collectionUrl(collection.id), null, 'collection-tile');
      const cover = node('div', 'card-cover'); const img = node('img'); img.alt = ''; img.loading = 'lazy';
      cover.append(img, node('span', 'collection-count', '合集 ' + collection.videos + ' 个视频'));
      if (result.items.length) attachCover(img, result.items[0].coverUrl, '合集');
      else { img.hidden = true; cover.dataset.fallback = '合集'; }
      a.append(cover, node('h3', '', collection.title)); return a;
    }
    const block = section('合集·' + collection.title + ' · ' + collection.videos, result.items);
    block.classList.add('space-collection');
    const actions = node('div', 'space-video-actions');
    if (result.items.length) actions.append(playAll(result.items[0]));
    actions.append(spaceMoreLink(collectionUrl(collection.id)));
    block.firstChild.append(actions);
    return block;
  }));
  if (view === 'home') return blocks;
  const heading = node('div', 'space-heading');
  heading.append(node('h2', '', '合集'), layoutToggle('cards'));
  if (!blocks.length) return [heading, empty('空间主人还没创建合集')];
  if (params.get('layout') !== 'cards') return [heading, ...blocks];
  const tiles = node('div', 'collection-tiles');
  tiles.append(...blocks);
  return [heading, tiles];
}

async function loadSpace() {
  const base = '/space/' + encodeURIComponent(authorId);
  const profile = el('author-profile');
  const tabs = el('space-tabs');
  const form = el('space-search');
  const content = el('space-content');
  const url = (changes = {}) => {
    const query = new URLSearchParams(changes).toString();
    return base + (query ? '?' + query : '');
  };
  const videos = async (options = {}) => api('/videos?' + new URLSearchParams({ authorId, size: 20, sort: 'latest', ...options }));
  let revision = 0;
  let favoriteView;

  try {
    const [author, collections, summary] = await Promise.all([
      api('/authors/' + authorId), api('/authors/' + authorId + '/collections'), api('/interactions/authors/' + authorId + '/space'),
    ]);
    el('author-name').textContent = author.name;
    el('author-level').textContent = author.level;
    el('author-signature').textContent = author.signature || '这个人很神秘，什么都没有写';
    el('author-uid').replaceChildren(icon('uid'), author.id);
    const edit = el('author-profile-edit');
    const syncEdit = () => { edit.hidden = currentAccount?.uid !== author.id; };
    window.addEventListener('accountchange', syncEdit);
    syncEdit();
    el('author-following').textContent = shortCount(author.following);
    el('author-followers').textContent = shortCount(author.followers);
    appendSpaceStats(profile.querySelector('.space-counts'), summary.stats);
    setupAuthorInteractions(author.id, profile.querySelector('.space-actions'), followers => {
      el('author-followers').textContent = shortCount(followers);
    });
    el('author-birthday').hidden = !author.birthday;
    el('author-birthday').replaceChildren(icon('cake'), author.birthday || '');
    const avatar = node('img');
    avatar.alt = author.name + '的头像';
    avatar.onerror = () => { avatar.onerror = null; avatar.src = '/assets/guest-avatar.gif'; };
    el('author-avatar').replaceChildren(avatar);
    avatar.src = '/api/authors/' + author.id + '/avatar';
    document.title = author.name + '的个人空间 - dilidili';
    profile.querySelector('.charge-card').hidden = !author.videos;
    const tabLinks = spaceTabLinks(url, author.videos, collections.length, summary.folders.length > 0);
    if (tabLinks.has('favorites')) tabLinks.get('favorites').lastElementChild.textContent = '收藏 ' + summary.folders.length;
    const { indicator, align } = spaceTabIndicator(tabs);
    tabs.replaceChildren(...tabLinks.values(), indicator);

    function navigate(href) {
      const target = new URL(href, location.href);
      if (target.href === location.href) return;
      history.pushState(null, '', target.href);
      const coverBottom = profile.querySelector('.space-cover').getBoundingClientRect().bottom;
      if (coverBottom < 0 && !(favoriteView && target.searchParams.get('tab') === 'favorites')) window.scrollBy(0, coverBottom);
      return render();
    }

    profile.addEventListener('click', event => {
      const entry = event.target.closest('a[href]');
      if (!entry || !isSpaceLinkClick(event) || entry.hasAttribute('download') || entry.target && entry.target !== '_self') return;
      const target = new URL(entry.href);
      if (target.origin !== location.origin || target.pathname !== base) return;
      event.preventDefault();
      navigate(target.href);
    });
    form.action = base;
    form.addEventListener('submit', event => {
      event.preventDefault();
      navigate(url({ tab: 'uploads', keyword: form.elements.keyword.value.trim() }));
    });
    window.addEventListener('popstate', render);
    await render();

    async function render() {
      const request = ++revision;
      const params = new URLSearchParams(location.search);
      const keyword = (params.get('keyword') || '').trim();
      const page = Math.min(10000, Math.max(0, Number.parseInt(params.get('page'), 10) || 0));
      const tab = params.get('tab');
      const view = ['uploads', 'lists', 'collection', 'favorites'].includes(tab) ? tab : keyword ? 'uploads' : 'home';
      const currentSort = ['popular', 'favorites'].includes(params.get('sort')) ? params.get('sort') : 'latest';
      profile.classList.toggle('space-lists', view === 'lists' || view === 'collection');
      profile.classList.toggle('space-favorites', view === 'favorites');
      setSpaceTab(tabLinks, view === 'collection' ? 'lists' : view);
      align();
      form.elements.keyword.value = view === 'favorites' ? '' : keyword;
      if (view === 'favorites') {
        favoriteView ??= createSpaceFavorites(content, {
          folders: summary.folders, url: (changes = {}) => url({ tab: 'favorites', ...changes }),
          navigate, authorId,
        });
        content.removeAttribute('aria-busy');
        await favoriteView(params);
        return;
      }
      favoriteView = null;
      content.setAttribute('aria-busy', 'true');
      content.replaceChildren(node('p', 'space-empty', '正在加载…'));

      const { layoutToggle, playAll, pagination, grid, section, empty } = spaceViewTools(view, params, page, url);

      try {
        const blocks = await renderContent();
        if (request === revision) content.replaceChildren(...blocks);
      } catch {
        if (request === revision) content.replaceChildren(node('p', 'space-empty', '内容加载失败，请重试'));
      } finally {
        if (request === revision) content.removeAttribute('aria-busy');
      }

      async function renderContent() {
        const folders = summary.folders;
        const favoritesUrl = (folder) => url(folder ? { tab: 'favorites', folder } : { tab: 'favorites' });
        const folderGrid = (entries) => {
          const tiles = node('div', 'space-grid');
          tiles.append(...entries.map(folder => spaceFavoriteTile(folder, favoritesUrl(folder.id))));
          return tiles;
        };
        if (view === 'uploads') {
          const query = { page, sort: currentSort, q: keyword };
          if (params.get('collection')) query.compilationId = params.get('collection');
          const result = await videos(query);
          const collection = collections.find(entry => entry.id === params.get('collection'));
          const first = page ? (await videos({ ...query, page: 0, size: 1 })).items[0] : result.items[0];
          const title = keyword ? '搜索：' + keyword : collection ? collection.title + ' · ' + collection.videos : '全部视频 · ' + author.videos;
          return [videoSection(title, result, first), pagination(result)];
        }
        const collectionContent = spaceCollectionContent({ view, params, page, url, videos, collections, navigate });
        if (view !== 'home') return collectionContent;

        const [featured, result, collectionBlocks] = await Promise.all([
          author.videos ? videos({ sort: 'popular', size: 1 }) : null,
          author.videos ? videos({ sort: currentSort, size: 10 }) : null,
          collectionContent,
        ]);
        const blocks = [];
        if (featured?.items.length) {
          const block = node('section', 'space-section');
          block.setAttribute('aria-label', '代表作');
          block.append(spaceFeaturedVideo(featured.items[0]));
          blocks.push(block);
        }
        if (result?.items.length) blocks.push(videoSection('视频 · ' + author.videos, result, result.items[0]));
        blocks.push(...collectionBlocks);
        if (folders.length) {
          const block = section('收藏夹 · ' + folders.length, []);
          block.classList.add('personal-favorite-preview');
          block.firstChild.append(spaceMoreLink(favoritesUrl()));
          block.lastChild.replaceWith(folderGrid(folders.slice(0, 5)));
          blocks.push(block);
        }
        return blocks.length ? blocks : [empty('空间主人还没投过稿，这里什么也没有...')];
      }

      function videoSection(title, result, firstVideo) {
        const block = section(title, result.items);
        const heading = block.firstChild;
        let cards = block.lastChild;
        const filters = node('nav', 'space-sort');
        filters.setAttribute('aria-label', '作者视频排序');
        let activeSort = currentSort, sortRevision = 0;
        const options = new Map();
        for (const [key, label] of [['latest', '最新发布'], ['popular', '最多播放'], ['favorites', '最多收藏']]) {
          const a = link(url({ ...Object.fromEntries(params), sort: key, page: 0 }), label, key === currentSort ? 'active' : '');
          if (key === currentSort) a.setAttribute('aria-current', 'true');
          options.set(key, a);
          if (view === 'home') a.addEventListener('click', event => {
            if (!isSpaceLinkClick(event)) return;
            event.preventDefault();
            updateSort(key, a.href);
          });
          filters.append(a);
        }
        heading.append(filters);
        const actions = node('div', 'space-video-actions');
        const play = playAll(firstVideo);
        if (play) actions.append(play);
        const more = view === 'home' ? spaceMoreLink(url({ tab: 'uploads', sort: currentSort })) : null;
        if (more) actions.append(more);
        if (view === 'uploads') actions.append(layoutToggle('list'));
        heading.append(actions);
        const feedback = node('p', 'space-empty');
        feedback.setAttribute('role', 'status');
        feedback.hidden = true;
        if (view === 'home') block.append(feedback);

        async function updateSort(sort, href) {
          const version = ++sortRevision;
          feedback.hidden = true;
          if (sort === activeSort) {
            block.removeAttribute('aria-busy');
            return;
          }
          block.setAttribute('aria-busy', 'true');
          try {
            const updated = await videos({ sort, size: 10 });
            if (version !== sortRevision || !block.isConnected) return;
            const first = updated.items[0];
            const nextCards = first ? grid(updated.items) : node('p', 'space-empty', '暂无公开视频');
            history.replaceState(history.state, '', href);
            cards.replaceWith(nextCards);
            cards = nextCards;
            activeSort = sort;
            for (const [key, option] of options) {
              option.classList.toggle('active', key === sort);
              if (key === sort) option.setAttribute('aria-current', 'true');
              else option.removeAttribute('aria-current');
            }
            if (play) {
              play.hidden = !first;
              if (first) play.href = '/video/' + encodeURIComponent(first.id);
            }
            more.href = url({ tab: 'uploads', sort });
          } catch {
            if (version !== sortRevision || !block.isConnected) return;
            feedback.textContent = '排序更新失败，请重试';
            feedback.hidden = false;
          } finally {
            if (version === sortRevision) block.removeAttribute('aria-busy');
          }
        }
        return block;
      }
    }
  } catch (error) {
    content.replaceChildren(node('p', 'space-empty', error.message === '404' ? '作者不存在，请返回首页选择其他作者' : '空间加载失败，请稍后重试'));
  }
}
