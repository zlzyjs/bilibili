function createSpaceFavorites(content, { folders, subscriptions = [], url, navigate, folderEditor, deleteFolder, syncOwnFolders, authorId }) {
  const layout = node('div', 'personal-favorite-layout');
  const navigation = node('nav', 'personal-favorite-nav');
  navigation.setAttribute('aria-label', '收藏列表');
  const detail = node('section', 'personal-favorite-detail');
  layout.append(navigation, detail);
  content.replaceChildren(layout);

  const folderEntries = new Map();
  const subscriptionEntries = new Map();
  const pendingUnsubscribes = new Set();
  const subscriptionList = authorId ? null : node('div', 'personal-favorite-subscriptions');
  let closeSubscriptionMenu;
  const folderGroup = addGroup(authorId ? 'TA创建的收藏夹' : '我创建的收藏夹');
  if (folderEditor) {
    const add = button('', () => folderEditor(), 'personal-favorite-entry personal-favorite-add');
    add.append(icon('space-folder-add'), node('span', '', '新建收藏夹'));
    folderGroup.append(add);
  }
  for (const folder of folders) {
    addEntry(folderGroup, folderEntries, folder, 'folder', folder.privateFolder ? 'space-folder-lock' : 'space-folder');
  }
  if (subscriptionList) {
    const group = addGroup('我订阅的合集');
    subscriptionList.setAttribute('role', 'region');
    subscriptionList.setAttribute('aria-label', '我订阅的合集');
    if (subscriptions.length) subscriptionList.tabIndex = 0;
    for (const subscription of subscriptions) addEntry(subscriptionList, subscriptionEntries, subscription, 'subscription', 'space-layers');
    if (!subscriptions.length) showNoSubscriptions();
    subscriptionList.addEventListener('scroll', () => closeSubscriptionMenu?.());
    group.append(subscriptionList);
  }

  let revision = 0;
  let panel;
  let lastParams;
  const remote = authorId ? '/authors/' + encodeURIComponent(authorId) : '/me';
  const pageSize = 30;

  return render;

  async function render(params) {
    lastParams = params;
    const version = ++revision;
    const subscription = subscriptions.find(item => item.id === params.get('subscription'));
    const requestedFolder = params.get('folder');
    const folder = !subscription && (folders.find(item => item.id === requestedFolder) || (!requestedFolder && folders[0]));
    const selected = subscription || folder || (!requestedFolder && subscriptions[0]);
    const isSubscription = selected && selected !== folder;
    for (const [entries, active] of [[folderEntries, folder], [subscriptionEntries, isSubscription && selected]]) {
      for (const [id, entry] of entries) {
        if (id === active?.id) {
          entry.setAttribute('aria-current', 'page');
          if (panel?.selected !== selected) entry.closest('details').open = true;
        } else entry.removeAttribute('aria-current');
      }
    }
    if (!selected) {
      panel = null;
      detail.inert = false;
      detail.removeAttribute('aria-busy');
      detail.replaceChildren(node('p', 'space-empty', requestedFolder ? '收藏夹不存在或不可见' : '暂无收藏夹'));
      return;
    }
    if (panel?.selected !== selected) {
      panel = makePanel(selected, isSubscription);
    }
    const active = panel;
    const switchingFolder = active.elements[0].parentElement !== detail;
    detail.inert = switchingFolder;
    detail.setAttribute('aria-busy', 'true');
    if (!detail.hasChildNodes()) detail.append(node('p', 'space-empty', '正在加载视频…'));
    const sort = ['popular', 'latest'].includes(params.get('sort')) ? params.get('sort') : 'recent';
    const keyword = isSubscription ? '' : (params.get('keyword') || '').trim().slice(0, 80);
    const scope = !isSubscription && params.get('scope') === 'all' ? 'all' : 'current';
    const allFolders = Boolean(keyword && scope === 'all');
    const page = Math.min(10000, Math.max(0, Number.parseInt(params.get('page'), 10) || 0));
    const pageUrl = (changes = {}) => url({
      [isSubscription ? 'subscription' : 'folder']: selected.id,
      ...(sort !== 'recent' ? { sort } : {}), ...(keyword ? { keyword } : {}),
      ...(scope === 'all' ? { scope } : {}), ...changes,
    });
    active.pageUrl = pageUrl;
    active.allFolders = allFolders;
    if (!isSubscription) {
      active.appliedKeyword = keyword;
      active.searchInput.value = keyword;
      if (active.appliedSearchScope !== scope) {
        active.appliedSearchScope = scope;
        active.setSearchScope(scope);
      }
      for (const [key, filter] of active.filters) {
        filter.href = pageUrl({ sort: key });
        if (key === sort) filter.setAttribute('aria-current', 'true');
        else filter.removeAttribute('aria-current');
      }
    }
    active.selection.clear();
    active.items = [];
    active.updateSelection();
    active.results.setAttribute('aria-busy', 'true');
    active.results.inert = active.pager.inert = true;
    if (!active.results.hasChildNodes()) active.results.append(node('p', 'space-empty', '正在加载视频…'));
    try {
      let videos;
      if (isSubscription) {
        videos = selected.coverVideoId ? (await api('/videos/' + encodeURIComponent(selected.coverVideoId) + '/collection')).items : [];
      } else {
        const path = remote + '/folders' + (allFolders ? '' : '/' + encodeURIComponent(selected.id)) + '/videos';
        videos = await interaction(path);
        const needle = keyword.toLowerCase();
        videos = videos.filter(video => video.title.toLowerCase().includes(needle));
        if (sort === 'popular') videos.sort((a, b) => b.plays - a.plays);
        if (sort === 'latest') videos.sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
      }
      if (version !== revision || !layout.isConnected) return;
      const lastPage = Math.max(0, Math.ceil(videos.length / pageSize) - 1);
      const displayed = Math.min(page, lastPage);
      active.items = videos.slice(displayed * pageSize, (displayed + 1) * pageSize);
      active.draw();
      renderSpaceVideoPagination(active.pager, {
        total: videos.length, pageSize, currentPage: displayed,
        pageUrl: index => pageUrl({ page: index }), navigate, hideSinglePage: true,
      });
    } catch {
      if (version !== revision || !layout.isConnected) return;
      active.pager.hidden = true;
      active.results.replaceChildren(node('p', 'space-empty', '视频加载失败'),
        button('重新加载', () => render(params), 'secondary'));
    } finally {
      if (version === revision) {
        active.results.inert = active.pager.inert = false;
        active.results.removeAttribute('aria-busy');
        if (switchingFolder && layout.isConnected) detail.replaceChildren(...active.elements);
        detail.inert = false;
        detail.removeAttribute('aria-busy');
      }
    }
  }

  function button(label, action, className = '') {
    const element = node('button', className, label);
    element.type = 'button';
    element.onclick = action;
    return element;
  }

  async function refreshOwnFolders() {
    if (!syncOwnFolders) return null;
    const fresh = await interaction('/me/space').catch(() => null);
    if (!fresh || !layout.isConnected) return null;
    for (const updated of fresh.folders) {
      const existing = folders.find(folder => folder.id === updated.id);
      if (existing) {
        Object.assign(existing, updated);
        folderEntries.get(existing.id).lastElementChild.textContent = String(existing.count);
      } else {
        folders.push(updated);
        addEntry(folderGroup, folderEntries, updated, 'folder', updated.privateFolder ? 'space-folder-lock' : 'space-folder');
      }
    }
    syncOwnFolders(fresh);
    return fresh;
  }

  function addGroup(title) {
    const group = node('details', 'personal-favorite-group');
    group.open = true;
    group.append(node('summary', '', title));
    navigation.append(group);
    return group;
  }

  function addEntry(group, entries, item, key, symbol) {
    const entry = link(url({ [key]: item.id }), null, 'personal-favorite-entry');
    entry.addEventListener('click', event => {
      if (!isSpaceLinkClick(event)) return;
      event.preventDefault();
      navigate(entry.href);
    });
    const label = node('span', '', item.name);
    label.title = item.name;
    entry.append(icon(symbol), label, node('small', '', String(item.count)));
    entries.set(item.id, entry);
    if (key === 'subscription') {
      group.append(managedEntry(entry, item, [['取消订阅', () => unsubscribe(item)]], true));
    } else if (!authorId && folderEditor) {
      const options = [['编辑信息', () => folderEditor(item)]];
      if (item.name !== '默认收藏夹' && deleteFolder) options.push(['删除', () => deleteFolder(item)]);
      group.append(managedEntry(entry, item, options));
    } else group.append(entry);
  }

  function showNoSubscriptions() {
    subscriptionList.removeAttribute('tabindex');
    subscriptionList.append(node('p', 'space-empty', '暂无订阅的合集'));
  }

  async function unsubscribe(item) {
    const uid = currentAccount?.uid;
    if (!uid || pendingUnsubscribes.has(item.id)) return;
    pendingUnsubscribes.add(item.id);
    try {
      await interaction('/me/subscriptions/' + encodeURIComponent(item.id), 'DELETE');
      if (!layout.isConnected || currentAccount?.uid !== uid) return;
      const index = subscriptions.indexOf(item);
      if (index === -1) return;
      subscriptions.splice(index, 1);
      subscriptionEntries.get(item.id).parentElement.remove();
      subscriptionEntries.delete(item.id);
      if (!subscriptions.length) showNoSubscriptions();
      accountNotice('已取消订阅');
      if (lastParams?.get('subscription') === item.id) await navigate(url());
      else if (panel?.selected === item) await render(lastParams);
    } catch (error) {
      if (layout.isConnected && currentAccount?.uid === uid) accountNotice(error.message);
    } finally {
      pendingUnsubscribes.delete(item.id);
    }
  }

  function managedEntry(entry, item, options, inSubscriptionList = false) {
    const row = node('div', 'personal-favorite-managed');
    const actions = node('div', 'personal-favorite-menu-anchor');
    const trigger = button('', () => setOpen(true), 'personal-favorite-menu-trigger');
    trigger.setAttribute('aria-label', item.name + '的操作');
    const glyph = node('span');
    glyph.setAttribute('aria-hidden', 'true');
    trigger.append(glyph);
    const menu = node('div', inSubscriptionList ? 'personal-favorite-menu personal-favorite-subscription-menu' : 'personal-favorite-menu');
    menu.append(...options.map(([label, run]) => menuAction(label, run)));
    actions.append(trigger, menu);
    row.append(entry, actions);
    setOpen(false);
    trigger.addEventListener('pointerenter', event => { if (event.pointerType !== 'touch') setOpen(true); });
    actions.addEventListener('pointerleave', event => { if (event.pointerType !== 'touch') setOpen(false); });
    actions.addEventListener('focusout', event => {
      if (!actions.contains(event.relatedTarget)) setOpen(false);
    });
    actions.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || menu.hidden) return;
      event.preventDefault();
      setOpen(false);
      trigger.focus();
    });
    return row;

    function setOpen(open) {
      if (open && inSubscriptionList) {
        if (closeSubscriptionMenu !== closeMenu) closeSubscriptionMenu?.();
        closeSubscriptionMenu = closeMenu;
        const rect = trigger.getBoundingClientRect();
        menu.style.top = Math.min(rect.bottom + 3, window.innerHeight - 68) + 'px';
        menu.style.left = Math.max(70, Math.min(rect.left + rect.width / 2, window.innerWidth - 70)) + 'px';
        window.addEventListener('scroll', closeMenu, { once: true });
        window.addEventListener('resize', closeMenu, { once: true });
      } else if (inSubscriptionList && closeSubscriptionMenu === closeMenu) {
        closeSubscriptionMenu = undefined;
        window.removeEventListener('scroll', closeMenu);
        window.removeEventListener('resize', closeMenu);
      }
      menu.hidden = !open;
      trigger.setAttribute('aria-expanded', String(open));
    }

    function closeMenu() {
      setOpen(false);
    }

    function menuAction(label, run) {
      return button(label, () => {
        setOpen(false);
        trigger.focus();
        return run();
      });
    }
  }

  function makePanel(selected, isSubscription) {
    const state = { selected, items: [], selection: new Set(), filters: new Map(), batch: false };
    const header = node('div', 'personal-favorite-header');
    const info = node('div', 'personal-favorite-info');
    const meta = node('div', 'personal-favorite-meta');
    if (isSubscription) {
      meta.append(link('/space/' + encodeURIComponent(selected.authorId), '合集 · UP主 ' + selected.author, 'personal-favorite-owner'));
    }
    meta.append(node('p', '', (selected.privateFolder ? '私密' : '公开') + '　视频数 ' + selected.count
      + (selected.plays == null ? '' : '　播放量 ' + shortCount(selected.plays))));
    if (selected.description) meta.append(node('p', 'personal-favorite-description', selected.description));
    const actions = node('div', 'personal-favorite-actions');
    if (selected.coverVideoId) {
      const playlist = isSubscription ? 'collection' : authorId ? 'public-folder-' + authorId + '-' + selected.id : 'folder-' + selected.id;
      const play = spacePlayAllLink('/video/' + encodeURIComponent(selected.coverVideoId) + '?playlist=' + encodeURIComponent(playlist));
      play.classList.add('space-favorite-play');
      actions.append(play);
    }
    const batchButton = button('批量操作', () => {
      state.batch = !state.batch;
      state.selection.clear();
      batchButton.textContent = state.batch ? '返回' : '批量操作';
      toolbar.hidden = state.batch;
      batchBar.hidden = !state.batch;
      if (state.results.getAttribute('aria-busy') !== 'true') state.draw();
    }, 'space-favorite-action space-favorite-batch');
    if (!isSubscription) actions.append(batchButton);
    info.append(node('h2', '', selected.name), meta, actions);
    header.append(spaceFavoriteCover(selected.coverVideoId, selected.coverUrl), info);

    const toolbar = node('div', 'personal-favorite-toolbar');
    const filters = node('div', 'personal-favorite-filters');
    for (const [key, label] of [['recent', '最近收藏'], ['popular', '最多播放'], ['latest', '最近投稿']]) {
      const filter = link(url({ folder: selected.id, sort: key }), label);
      filters.append(filter);
      state.filters.set(key, filter);
    }
    const search = node('form', 'personal-favorite-search');
    search.setAttribute('role', 'search');
    const scopeMenu = node('details', 'space-favorite-scope');
    const scopeTrigger = node('summary');
    const scopeText = node('span');
    scopeTrigger.append(scopeText, icon('right'));
    const scopeOptions = node('div', 'space-favorite-scope-options');
    const options = new Map();
    let searchScope = 'current';
    for (const [value, label] of [['current', '当前'], ['all', '全部']]) {
      const option = button(label + '收藏夹', () => {
        setSearchScope(value);
        scopeTrigger.focus();
      });
      options.set(value, { option, label });
      scopeOptions.append(option);
    }
    scopeMenu.append(scopeTrigger, scopeOptions);
    scopeMenu.addEventListener('focusout', event => {
      if (!scopeMenu.contains(event.relatedTarget)) scopeMenu.open = false;
    });
    scopeMenu.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !scopeMenu.open) return;
      event.preventDefault();
      scopeMenu.open = false;
      scopeTrigger.focus();
    });
    setSearchScope(searchScope);

    function setSearchScope(value) {
      searchScope = value;
      const { label } = options.get(value);
      scopeText.textContent = label;
      scopeTrigger.setAttribute('aria-label', '检索范围：' + label + '收藏夹');
      for (const [key, { option }] of options) {
        if (key === value) option.setAttribute('aria-current', 'true');
        else option.removeAttribute('aria-current');
      }
      scopeMenu.open = false;
    }
    const input = node('input');
    input.type = 'search';
    input.placeholder = '请输入关键词';
    input.setAttribute('aria-label', '搜索收藏视频');
    input.maxLength = 80;
    const submit = node('button');
    submit.type = 'submit';
    submit.setAttribute('aria-label', '搜索');
    submit.append(icon('search'));
    const searchField = node('div', 'space-favorite-search-field');
    searchField.append(input, submit);
    search.append(scopeMenu, searchField);
    search.onsubmit = event => {
      event.preventDefault();
      const keyword = input.value.trim();
      if (!keyword && !state.appliedKeyword) return;
      navigate(state.pageUrl({ keyword, scope: searchScope }));
    };
    toolbar.append(filters, search);

    const batchBar = node('div', 'personal-favorite-toolbar space-favorite-batch-bar');
    batchBar.hidden = true;
    const all = node('input', 'space-favorite-check');
    all.type = 'checkbox';
    const allLabel = node('label', 'space-favorite-select-all');
    allLabel.append(all, '全选');
    const count = node('span', 'space-favorite-selection');
    count.setAttribute('role', 'status');
    const ownFolder = !authorId && Boolean(folderEditor) && !isSubscription;
    const batchPath = '/me/folders/' + encodeURIComponent(selected.id) + '/batch';
    const copy = button('', () => openCopy(), 'space-favorite-action');
    copy.append(icon('copy'), '复制至');
    const batchActions = node('div', 'space-favorite-batch-actions');
    const clear = button('清除失效内容', () => runBatch('clear-invalid', '已清除失效内容'), 'space-favorite-action');
    const remove = button('取消收藏', () => runBatch('remove', '已取消收藏'), 'space-favorite-action');
    const move = button('', () => openMove(), 'space-favorite-action');
    move.append(icon('space-folder'), '移动至');
    if (ownFolder) batchActions.append(clear, remove);
    batchActions.append(copy);
    if (ownFolder) batchActions.append(move);
    batchBar.append(allLabel, count, batchActions);
    all.onchange = () => {
      state.selection = new Set(all.checked ? state.items.map(video => video.id) : []);
      state.draw();
    };

    const results = node('div', 'personal-favorite-results');
    results.setAttribute('aria-live', 'polite');
    const pager = node('nav', 'pagination space-video-pagination');
    pager.hidden = true;
    pager.setAttribute('aria-label', '收藏视频分页');
    state.elements = isSubscription ? [header, results, pager] : [header, toolbar, batchBar, results, pager];
    Object.assign(state, { setSearchScope, searchInput: input, results, pager, updateSelection, draw });
    return state;

    function openCopy() {
      if (!currentAccount) return openLogin(copy);
      showSpaceFavoriteCopy(copy, [...state.selection], finishBatch, refreshOwnFolders);
    }

    function openMove() {
      if (!currentAccount) return openLogin(move);
      showSpaceFavoriteMove(move, [...state.selection], selected, finishBatch, refreshOwnFolders);
    }

    async function runBatch(action, message, videoIds = [...state.selection]) {
      batchBar.inert = true;
      try {
        await interaction(batchPath, 'POST', { action, videoIds });
        accountNotice(message);
        await finishBatch();
      } catch (error) {
        accountNotice(error.message);
      } finally {
        batchBar.inert = false;
      }
    }

    async function finishBatch() {
      if (panel !== state || !layout.isConnected) return;
      state.batch = false;
      batchButton.textContent = '批量操作';
      toolbar.hidden = false;
      batchBar.hidden = true;
      const fresh = await refreshOwnFolders();
      if (panel !== state || !layout.isConnected) return;
      if (fresh) panel = null;
      await render(lastParams);
    }

    function updateSelection() {
      const size = state.selection.size;
      all.disabled = state.items.length === 0;
      all.checked = size > 0 && size === state.items.length;
      all.indeterminate = size > 0 && size < state.items.length;
      copy.disabled = size === 0;
      remove.disabled = move.disabled = size === 0 || state.allFolders;
      count.textContent = '已选择' + size + '个视频';
    }

    function addVideoActions(entry, video) {
      const wrapper = node('div', 'favorite-video-body');
      const more = node('div', 'favorite-video-more');
      const menu = node('div', 'favorite-video-menu');
      const trigger = button('', () => {
        setOpen(true);
        menu.firstElementChild.focus({ preventScroll: true });
      }, 'favorite-video-trigger');
      trigger.setAttribute('aria-label', video.title + '的更多操作');
      function setOpen(open) {
        menu.hidden = !open;
        trigger.setAttribute('aria-expanded', String(open));
        if (open) {
          const rect = trigger.getBoundingClientRect();
          menu.classList.toggle('above', innerHeight - rect.bottom < menu.offsetHeight && rect.top >= menu.offsetHeight);
        }
      }
      function action(label, run) {
        menu.append(button(label, () => {
          setOpen(false);
          trigger.focus({ preventScroll: true });
          if (!currentAccount) return openLogin(trigger);
          run();
        }));
      }
      if (!state.allFolders) action('取消收藏', () => runBatch('remove', '已取消收藏', [video.id]));
      action('复制至', () => showSpaceFavoriteCopy(trigger, [video.id], finishBatch, refreshOwnFolders));
      if (!state.allFolders) action('移动至', () => showSpaceFavoriteMove(trigger, [video.id], selected, finishBatch, refreshOwnFolders));
      setOpen(false);
      more.onmouseenter = () => setOpen(true);
      more.onmouseleave = () => setOpen(false);
      more.onfocusout = event => {
        if (!more.contains(event.relatedTarget)) setOpen(false);
      };
      more.onkeydown = event => {
        if (event.key === 'Escape') {
          setOpen(false);
          trigger.focus();
        }
      };
      more.append(trigger, menu);
      const link = entry.querySelector('.card-video');
      link.replaceWith(wrapper);
      wrapper.append(link, more);
    }

    function draw() {
      const grid = node('div', 'space-grid');
      for (const video of state.items) {
        const entry = card(isSubscription ? video : {
          ...video, publishedAt: null, coverUrl: '/api/videos/' + encodeURIComponent(video.id) + '/cover',
        });
        const byline = entry.querySelector('.card-byline');
        if (isSubscription) byline.textContent = spaceFavoriteDate(video.publishedAt);
        else if (video.collectedAt) byline.append(' · 收藏于' + spaceFavoriteDate(video.collectedAt));
        if (state.batch) {
          const checkbox = node('input', 'space-favorite-check');
          checkbox.type = 'checkbox';
          checkbox.checked = state.selection.has(video.id);
          checkbox.setAttribute('aria-label', '选择' + video.title);
          checkbox.onchange = () => {
            if (checkbox.checked) state.selection.add(video.id);
            else state.selection.delete(video.id);
            updateSelection();
          };
          const coverControl = node('label', 'space-favorite-card-select');
          coverControl.append(checkbox);
          entry.classList.add('space-favorite-selectable');
          entry.querySelector('.card-video').inert = true;
          byline.inert = true;
          entry.append(coverControl);
        } else if (ownFolder) {
          addVideoActions(entry, video);
        }
        grid.append(entry);
      }
      results.replaceChildren(state.items.length ? grid : node('p', 'space-empty',
        state.searchInput.value ? '没有找到相关视频' : '暂无视频'));
      updateSelection();
    }
  }
}

function spaceFavoriteDate(value) {
  if (!value) return '';
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  return (year === new Date().getFullYear() ? '' : year + '年') + month + '月' + day + '日';
}

function spaceDetailsTextField(title, field, max, onInput = () => {}) {
  const label = node('label', 'personal-folder-field');
  const heading = node('span', '', title);
  if (field.required) {
    const required = node('span', 'personal-folder-required', ' *');
    required.setAttribute('aria-hidden', 'true');
    heading.append(required);
  }
  const control = node('span', 'personal-folder-control');
  const count = node('span', 'personal-folder-count', Array.from(field.value).length + ' / ' + max);
  count.setAttribute('aria-hidden', 'true');
  control.append(field, count);
  label.append(heading, control);
  function measure() {
    const characters = Array.from(field.value);
    if (characters.length > max) field.value = characters.slice(0, max).join('');
    count.textContent = Math.min(characters.length, max) + ' / ' + max;
    onInput();
  }
  field.addEventListener('input', event => { if (!event.isComposing) measure(); });
  field.addEventListener('compositionend', measure);
  return label;
}

function spaceDetailsPayload(draft, cover) {
  if (!cover) return draft;
  const body = new FormData();
  body.append('draft', new Blob([JSON.stringify(draft)], { type: 'application/json' }));
  body.append('image', cover, 'cover.jpg');
  return body;
}

function spaceCoverField(dialog, draft, currentUrl, feedback) {
  const field = node('div', 'space-cover-field');
  const button = node('button', 'space-cover-stack space-cover-button');
  button.type = 'button';
  const surface = node('span', 'space-cover-surface');
  button.append(surface);
  const input = node('input');
  input.type = 'file';
  input.accept = 'image/jpeg,image/png';
  input.hidden = true;
  const filePicker = () => { input.click(); };
  let previewUrl;

  function dispose() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
    dialog.removeEventListener('close', dispose);
  }
  function draw() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = draft.cover ? URL.createObjectURL(draft.cover) : null;
    const src = previewUrl || currentUrl;
    button.setAttribute('aria-label', src ? '更换封面' : '上传封面');
    surface.replaceChildren(node('span', 'space-cover-plus', '+'));
    if (src) {
      const image = node('img');
      image.alt = '';
      image.onerror = () => image.remove();
      image.src = src;
      surface.append(image);
    }
  }
  input.onchange = () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    feedback.textContent = '';
    editSpaceCover(file, image => {
      draft.cover = image;
      draw();
    });
  };
  button.onclick = filePicker;
  dialog.addEventListener('close', dispose, { once: true });
  field.append(button, input);
  draw();
  return { field, dispose };
}

function editSpaceCover(file, onConfirm) {
  interactionPanel('编辑封面', (body, feedback, close) => {
    const dialog = body.closest('dialog');
    dialog.classList.add('space-cover-editor');
    const closeButton = dialog.querySelector('.interaction-close');
    closeButton.textContent = '×';
    closeButton.setAttribute('aria-label', '关闭');
    const layout = node('div', 'space-cover-editor-layout');
    const source = node('canvas', 'space-cover-source');
    source.width = 640;
    source.height = 400;
    source.tabIndex = 0;
    source.setAttribute('aria-label', '裁剪区域，可拖动图片或使用方向键调整位置，滚轮或加减键缩放');
    const preview = node('canvas', 'space-cover-surface');
    preview.width = 960;
    preview.height = 540;
    preview.setAttribute('aria-label', '封面预览');
    const stack = node('div', 'space-cover-stack');
    stack.append(preview);
    const side = node('div', 'space-cover-editor-side');
    const replace = node('button', 'space-cover-replace', '重新上传');
    replace.type = 'button';
    replace.prepend(icon('upload'));
    const input = node('input');
    input.type = 'file';
    input.accept = 'image/jpeg,image/png';
    input.hidden = true;
    replace.onclick = () => input.click();
    side.append(stack, node('span', 'space-cover-caption', '封面预览'), replace, input);
    layout.append(source, side);
    const actions = node('div', 'personal-folder-actions space-cover-editor-actions');
    const back = node('button', 'secondary', '返回上级');
    const confirm = node('button', 'personal-primary', '确定');
    back.type = confirm.type = 'button';
    back.onclick = close;
    actions.append(back, confirm);
    body.append(layout, node('p', 'space-cover-hint', '建议上传 960 × 600 或更大的 JPEG 或 PNG 图片，大小不超过 5 MB。拖动调整位置，滚轮缩放。'), feedback, actions);

    const cropHeight = source.width * 9 / 16;
    const cropTop = (source.height - cropHeight) / 2;
    const context = source.getContext('2d');
    const output = preview.getContext('2d');
    let image, x, y, scale, minScale, drag, generation = 0;

    function draw() {
      const width = image.naturalWidth * scale, height = image.naturalHeight * scale;
      x = Math.min(0, Math.max(source.width - width, x));
      y = Math.min(cropTop, Math.max(cropTop + cropHeight - height, y));
      context.fillStyle = '#222';
      context.fillRect(0, 0, source.width, source.height);
      context.drawImage(image, x, y, width, height);
      context.fillStyle = '#0008';
      context.fillRect(0, 0, source.width, cropTop);
      context.fillRect(0, cropTop + cropHeight, source.width, cropTop);
      context.strokeStyle = '#ffd548';
      context.lineWidth = 2;
      context.setLineDash([6, 4]);
      context.strokeRect(1, cropTop + 1, source.width - 2, cropHeight - 2);
      output.fillStyle = '#fff';
      output.fillRect(0, 0, preview.width, preview.height);
      output.drawImage(image, -x / scale, (cropTop - y) / scale,
        source.width / scale, cropHeight / scale, 0, 0, preview.width, preview.height);
    }

    async function load(selected) {
      const request = ++generation;
      feedback.textContent = '';
      if (!['image/jpeg', 'image/png'].includes(selected.type) || !selected.size || selected.size > 5 * 1024 * 1024) {
        feedback.textContent = '请选择不超过 5 MB 的 JPEG 或 PNG 图片';
        confirm.disabled = !image;
        return;
      }
      confirm.disabled = true;
      const src = URL.createObjectURL(selected);
      try {
        const decoded = new Image();
        decoded.src = src;
        await decoded.decode();
        if (!dialog.open || request !== generation) return;
        image = decoded;
        scale = minScale = Math.max(source.width / image.naturalWidth, cropHeight / image.naturalHeight);
        x = (source.width - image.naturalWidth * scale) / 2;
        y = (source.height - image.naturalHeight * scale) / 2;
        draw();
        source.focus();
      } catch {
        if (dialog.open && request === generation) feedback.textContent = '无法读取图片，请重新上传';
      } finally {
        URL.revokeObjectURL(src);
        if (dialog.open && request === generation) confirm.disabled = !image;
      }
    }

    function zoom(factor) {
      const next = Math.min(minScale * 4, Math.max(minScale, scale * factor));
      x = source.width / 2 - (source.width / 2 - x) * next / scale;
      y = source.height / 2 - (source.height / 2 - y) * next / scale;
      scale = next;
      draw();
    }
    source.onpointerdown = event => {
      if (!image || event.button !== 0 || drag) return;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
      source.setPointerCapture(event.pointerId);
    };
    source.onpointermove = event => {
      if (drag?.id !== event.pointerId) return;
      const bounds = source.getBoundingClientRect();
      x += (event.clientX - drag.x) * source.width / bounds.width;
      y += (event.clientY - drag.y) * source.height / bounds.height;
      drag.x = event.clientX;
      drag.y = event.clientY;
      draw();
    };
    source.onlostpointercapture = () => { drag = null; };
    source.addEventListener('wheel', event => {
      if (!image) return;
      event.preventDefault();
      zoom(event.deltaY < 0 ? 1.1 : 1 / 1.1);
    }, { passive: false });
    source.onkeydown = event => {
      if (!image) return;
      const directions = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] };
      if (Object.hasOwn(directions, event.key)) {
        event.preventDefault();
        const [dx, dy] = directions[event.key];
        x += dx;
        y += dy;
        draw();
      } else if (event.key === '+' || event.key === '=' || event.key === '-') {
        event.preventDefault();
        zoom(event.key === '-' ? 1 / 1.1 : 1.1);
      }
    };
    input.onchange = () => {
      const selected = input.files[0];
      input.value = '';
      if (selected) load(selected);
    };
    confirm.onclick = () => {
      confirm.disabled = replace.disabled = true;
      preview.toBlob(blob => {
        if (!dialog.open) return;
        if (blob) {
          onConfirm(blob);
          close();
        } else {
          feedback.textContent = '无法生成封面，请重试';
          confirm.disabled = replace.disabled = false;
        }
      }, 'image/jpeg', 0.9);
    };
    load(file);
  });
}

function showSpaceFavoriteFolderEditor(folder, onSaved) {
  const uid = currentAccount.uid;
  interactionPanel(folder ? '收藏夹信息' : '新建收藏夹', (body, feedback, close) => {
    const dialog = body.closest('dialog');
    dialog.classList.add('personal-folder-dialog');
    const closeButton = dialog.querySelector('.interaction-close');
    closeButton.textContent = '×';
    closeButton.setAttribute('aria-label', '关闭');
    const form = node('form', 'personal-folder-form');
    const name = node('input');
    name.required = true;
    name.placeholder = '快来给你的收藏夹命名吧';
    name.value = folder?.name || '';
    name.readOnly = folder?.name === '默认收藏夹';
    const description = node('textarea');
    description.placeholder = '可以简单描述下你的收藏夹';
    description.rows = 4;
    description.value = folder?.description || '';
    const visibility = node('label', 'personal-folder-visibility');
    const publiclyVisible = node('input', 'personal-folder-switch');
    publiclyVisible.type = 'checkbox';
    publiclyVisible.checked = !folder?.privateFolder;
    publiclyVisible.setAttribute('role', 'switch');
    visibility.append(node('span', '', '公开'), publiclyVisible);
    const cancel = node('button', 'secondary', '取消');
    cancel.type = 'button';
    cancel.onclick = close;
    const save = node('button', 'personal-primary', folder ? '保存' : '创建');
    save.type = 'submit';
    save.disabled = !name.value.trim();
    let saving = false;
    const coverDraft = {};
    const cover = spaceCoverField(dialog, coverDraft, folder?.coverUrl, feedback);

    const actions = node('div', 'personal-folder-actions');
    actions.append(cancel, save);
    const nameField = spaceDetailsTextField('名称', name, 20, () => { save.disabled = saving || !name.value.trim(); });
    form.append(cover.field, nameField, visibility, spaceDetailsTextField('简介（选填）', description, 200), feedback, actions);
    body.append(form);
    dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (saving || !name.value.trim() || currentAccount?.uid !== uid) return;
      saving = closeButton.disabled = cancel.disabled = save.disabled = true;
      form.inert = true;
      feedback.textContent = '';
      try {
        const draft = { name: name.value.trim(), publiclyVisible: publiclyVisible.checked, description: description.value.trim() || null };
        const saved = await interaction(folder ? '/me/folders/' + encodeURIComponent(folder.id) : '/me/folders',
          folder ? 'PUT' : 'POST', spaceDetailsPayload(draft, coverDraft.cover));
        close();
        if (currentAccount?.uid === uid) await onSaved(saved, draft);
      } catch (error) {
        feedback.textContent = error.message;
      } finally {
        saving = closeButton.disabled = cancel.disabled = false;
        form.inert = false;
        save.disabled = !name.value.trim();
      }
    });
    (name.readOnly ? publiclyVisible : name).focus();
  });
}

function showSpaceFavoriteCopy(trigger, videoIds, complete, onCreate) {
  return showSpaceFavoriteDestination(trigger, {
    title: '将' + videoIds.length + '个视频复制至',
    confirm: '确认复制',
    success: '已复制到收藏夹',
    complete, onCreate,
    submit: destination => interaction('/me/folders/' + encodeURIComponent(destination) + '/copy', 'POST', { videoIds }),
  });
}

function showSpaceFavoriteMove(trigger, videoIds, source, complete, onCreate) {
  return showSpaceFavoriteDestination(trigger, {
    title: '将' + videoIds.length + '个视频移动至',
    confirm: '确认移动',
    description: '移动后，所选视频将从「' + source.name + '」移除。',
    exclude: source.id,
    success: '已移动到收藏夹',
    complete, onCreate,
    submit: destination => interaction('/me/folders/' + encodeURIComponent(source.id) + '/batch', 'POST', {
      action: 'move', destination, videoIds,
    }),
  });
}

function showSpaceFavoriteDestination(trigger, { title, confirm, description, exclude, success, complete, onCreate, submit }) {
  const uid = currentAccount.uid;
  interactionPanel(title, async (body, feedback, close) => {
    const dialog = body.closest('dialog');
    dialog.classList.add('space-favorite-copy-dialog');
    const x = dialog.querySelector('.interaction-close');
    x.textContent = '×';
    x.setAttribute('aria-label', '关闭');
    dialog.addEventListener('close', () => trigger.focus(), { once: true });
    feedback.textContent = '正在加载收藏夹…';
    const { folders } = await interaction('/me/space');
    if (!dialog.open) return;
    if (currentAccount?.uid !== uid) return close();
    feedback.textContent = '';
    const form = node('form', 'space-favorite-copy-form');
    const choices = node('fieldset', 'space-favorite-copy-choices');
    choices.setAttribute('aria-label', '选择收藏夹');
    const actions = node('div', 'space-favorite-copy-actions');
    const apply = node('button', 'space-favorite-action', confirm);
    apply.type = 'submit';
    apply.disabled = true;
    let destination, saving = false;
    const add = node('button', 'space-favorite-copy-new');
    add.type = 'button';
    add.setAttribute('aria-haspopup', 'dialog');
    add.append(node('span', '', '＋'), '新建收藏夹');
    choices.append(add);
    for (const folder of folders) {
      if (folder.id !== exclude) addFolder(folder);
    }

    function addFolder(folder, selected = false) {
      const label = node('label', 'space-favorite-copy-option');
      const radio = node('input');
      radio.type = 'radio';
      radio.name = 'folder';
      radio.value = folder.id;
      radio.required = true;
      radio.onchange = () => {
        destination = folder.id;
        apply.disabled = saving;
      };
      label.append(radio, node('span', '', folder.name), node('small', '', String(folder.count)));
      choices.append(label);
      if (selected) {
        radio.checked = true;
        destination = folder.id;
        radio.focus();
      }
    }

    add.onclick = () => {
      if (currentAccount?.uid !== uid) return close();
      feedback.textContent = '';
      showSpaceFavoriteFolderEditor(null, async ({ id }, draft) => {
        if (!dialog.open || currentAccount?.uid !== uid) return;
        addFolder({ id, name: draft.name, count: 0 }, true);
        apply.disabled = false;
        await onCreate?.();
      });
    };
    dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
    form.onsubmit = async event => {
      event.preventDefault();
      if (saving || !destination || currentAccount?.uid !== uid) return;
      saving = apply.disabled = x.disabled = choices.disabled = true;
      feedback.textContent = '';
      try {
        await submit(destination);
      } catch (error) {
        feedback.textContent = error.message;
        return;
      } finally {
        saving = apply.disabled = x.disabled = choices.disabled = false;
      }
      close();
      if (currentAccount?.uid === uid) {
        accountNotice(success);
        await complete();
      }
    };
    actions.append(apply);
    if (description) form.append(node('p', 'space-favorite-move-description', description));
    form.append(choices, feedback, actions);
    body.replaceChildren(form);
  });
}
