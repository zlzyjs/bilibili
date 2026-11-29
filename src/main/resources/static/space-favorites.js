function createSpaceFavorites(content, { folders, subscriptions = [], url, navigate, folderEditor, deleteFolder, syncOwnFolders, authorId }) {
  const layout = node('div', 'personal-favorite-layout');
  const navigation = node('nav', 'personal-favorite-nav');
  navigation.setAttribute('aria-label', '收藏列表');
  const detail = node('section', 'personal-favorite-detail');
  layout.append(navigation, detail);
  content.replaceChildren(layout);

  const folderEntries = new Map();
  const subscriptionEntries = new Map();
  const folderGroup = addGroup(authorId ? 'TA创建的收藏夹' : '我创建的收藏夹');
  if (folderEditor) {
    const add = button('', () => folderEditor(), 'personal-favorite-entry personal-favorite-add');
    add.append(icon('space-folder-add'), node('span', '', '新建收藏夹'));
    folderGroup.append(add);
  }
  for (const folder of folders) {
    addEntry(folderGroup, folderEntries, folder, 'folder', folder.privateFolder ? 'space-folder-lock' : 'space-folder');
  }
  if (!authorId) {
    const group = addGroup('我订阅的合集');
    const list = node('div', 'personal-favorite-subscriptions');
    list.setAttribute('role', 'region');
    list.setAttribute('aria-label', '我订阅的合集');
    if (subscriptions.length) list.tabIndex = 0;
    for (const subscription of subscriptions) addEntry(list, subscriptionEntries, subscription, 'subscription', 'space-layers');
    if (!subscriptions.length) list.append(node('p', 'space-empty', '暂无订阅的合集'));
    group.append(list);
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
    const page = Math.min(10000, Math.max(0, Number.parseInt(params.get('page'), 10) || 0));
    const pageUrl = (changes = {}) => url({
      [isSubscription ? 'subscription' : 'folder']: selected.id,
      ...(sort !== 'recent' ? { sort } : {}), ...(keyword ? { keyword } : {}),
      ...(scope === 'all' ? { scope } : {}), ...changes,
    });
    active.pageUrl = pageUrl;
    if (!isSubscription) {
      active.searchInput.value = keyword;
      active.setSearchScope(scope);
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
        const path = remote + '/folders' + (scope === 'all' ? '' : '/' + encodeURIComponent(selected.id)) + '/videos';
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
      active.pager.replaceChildren();
      if (displayed) active.pager.append(link(pageUrl({ page: displayed - 1 }), '上一页', 'secondary'));
      if (lastPage) active.pager.append(node('span', '', '第 ' + (displayed + 1) + ' 页'));
      if (displayed < lastPage) active.pager.append(link(pageUrl({ page: displayed + 1 }), '下一页', 'secondary'));
    } catch {
      if (version !== revision || !layout.isConnected) return;
      active.pager.replaceChildren();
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
    group.append(key === 'folder' && !authorId && folderEditor ? managedFolder(entry, item) : entry);
  }

  function managedFolder(entry, folder) {
    const row = node('div', 'personal-favorite-managed');
    const actions = node('div', 'personal-favorite-menu-anchor');
    const trigger = button('', () => setOpen(true), 'personal-favorite-menu-trigger');
    trigger.setAttribute('aria-label', folder.name + '的操作');
    const glyph = node('span');
    glyph.setAttribute('aria-hidden', 'true');
    trigger.append(glyph);
    const menu = node('div', 'personal-favorite-menu');
    menu.append(menuAction('编辑信息', () => folderEditor(folder)));
    if (folder.name !== '默认收藏夹' && deleteFolder) {
      menu.append(menuAction('删除', () => deleteFolder(folder)));
    }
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
      menu.hidden = !open;
      trigger.setAttribute('aria-expanded', String(open));
    }

    function menuAction(label, run) {
      return button(label, () => {
        setOpen(false);
        trigger.focus();
        run();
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
    header.append(spaceFavoriteCover(selected.coverVideoId), info);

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
        search.requestSubmit();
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
      navigate(state.pageUrl({ keyword: input.value.trim(), scope: searchScope }));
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
    const copy = button('', () => {
      if (!currentAccount) return openLogin(copy);
      showSpaceFavoriteCopy(copy, [...state.selection], async () => {
        if (panel !== state || !layout.isConnected) return;
        state.batch = false;
        state.selection.clear();
        batchButton.textContent = '批量操作';
        toolbar.hidden = false;
        batchBar.hidden = true;
        if (syncOwnFolders) {
          const fresh = await interaction('/me/space').catch(() => null);
          if (!layout.isConnected) return;
          if (fresh) {
            for (const folder of folders) {
              const updated = fresh.folders.find(item => item.id === folder.id);
              if (!updated) continue;
              Object.assign(folder, updated);
              folderEntries.get(folder.id).lastElementChild.textContent = String(folder.count);
            }
            syncOwnFolders(fresh);
            if (panel === state) panel = null;
          }
        }
        if (panel === state || !panel) await render(lastParams);
      });
    }, 'space-favorite-action');
    copy.append(icon('copy'), '复制至');
    batchBar.append(allLabel, count, copy);
    all.onchange = () => {
      state.selection = new Set(all.checked ? state.items.map(video => video.id) : []);
      state.draw();
    };

    const results = node('div', 'personal-favorite-results');
    results.setAttribute('aria-live', 'polite');
    const pager = node('nav', 'pagination');
    pager.setAttribute('aria-label', '收藏视频分页');
    state.elements = isSubscription ? [header, results, pager] : [header, toolbar, batchBar, results, pager];
    Object.assign(state, { setSearchScope, searchInput: input, results, pager, updateSelection, draw });
    return state;

    function updateSelection() {
      const size = state.selection.size;
      all.disabled = state.items.length === 0;
      all.checked = size > 0 && size === state.items.length;
      all.indeterminate = size > 0 && size < state.items.length;
      copy.disabled = size === 0;
      count.textContent = '已选择' + size + '个视频';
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

function showSpaceFavoriteCopy(trigger, videoIds, complete) {
  const uid = currentAccount.uid;
  interactionPanel('复制至', async (body, feedback, close) => {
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
    feedback.textContent = folders.length ? '' : '暂无可选收藏夹';
    const form = node('form');
    const choices = node('fieldset', 'space-favorite-copy-choices');
    choices.setAttribute('aria-label', '选择收藏夹');
    const actions = node('div', 'space-favorite-copy-actions');
    const cancel = node('button', 'space-favorite-action', '取消');
    cancel.type = 'button';
    cancel.onclick = close;
    const apply = node('button', 'space-favorite-action', '确定');
    apply.type = 'submit';
    apply.disabled = true;
    for (const folder of folders) {
      const label = node('label', 'space-favorite-copy-option');
      const radio = node('input');
      radio.type = 'radio';
      radio.name = 'folder';
      radio.value = folder.id;
      radio.required = true;
      radio.onchange = () => { apply.disabled = false; };
      label.append(radio, node('span', '', folder.name));
      choices.append(label);
    }
    let saving = false;
    dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
    form.onsubmit = async event => {
      event.preventDefault();
      if (saving || currentAccount?.uid !== uid) return;
      const id = new FormData(form).get('folder');
      if (!id) return;
      saving = apply.disabled = x.disabled = cancel.disabled = choices.disabled = true;
      feedback.textContent = '';
      try {
        await interaction('/me/folders/' + encodeURIComponent(id) + '/copy', 'POST', { videoIds });
      } catch (error) {
        feedback.textContent = error.message;
        return;
      } finally {
        saving = apply.disabled = x.disabled = cancel.disabled = choices.disabled = false;
      }
      close();
      if (currentAccount?.uid === uid) {
        accountNotice('已复制到收藏夹');
        await complete();
      }
    };
    actions.append(cancel, apply);
    form.append(choices, feedback, actions);
    body.replaceChildren(form);
  });
}
