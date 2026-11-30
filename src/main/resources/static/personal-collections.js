function personalCollectionButton(label, action, className = 'secondary') {
  const button = node('button', className, label);
  button.type = 'button';
  button.onclick = action;
  return button;
}

function personalCollectionAddTile(add) {
  const tile = personalCollectionButton('', add, 'personal-collection-add');
  const plus = node('span', 'personal-collection-add-symbol', '+');
  plus.setAttribute('aria-hidden', 'true');
  tile.append(plus, node('span', '', '添加视频'));
  return tile;
}

function personalCollectionMenu(collection, { edit, remove }) {
  const menu = node('details', 'personal-collection-menu');
  const trigger = node('summary', '', '⋮');
  trigger.setAttribute('aria-label', '合集管理');
  const options = node('div', 'personal-collection-options');
  for (const [label, action] of [['编辑列表', edit], ['删除列表', remove]]) {
    options.append(personalCollectionButton(label, () => {
      menu.open = false;
      trigger.focus();
      action(collection);
    }, ''));
  }
  menu.append(trigger, options);
  menu.addEventListener('focusout', event => {
    if (!menu.contains(event.relatedTarget)) menu.open = false;
  });
  menu.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !menu.open) return;
    event.preventDefault();
    menu.open = false;
    trigger.focus();
  });
  return menu;
}

function personalCollectionActions(refresh) {
  const endpoint = '/me/collections';
  const path = collection => endpoint + '/' + encodeURIComponent(collection.id);
  const capacity = 999;
  const titleLimit = 100;

  function open(title, build) {
    interactionPanel(title, (body, status, close) => {
      const dialog = body.closest('dialog');
      dialog.classList.add('personal-collection-dialog');
      const heading = dialog.querySelector('h2');
      const closeButton = dialog.querySelector('.interaction-close');
      closeButton.textContent = '×';
      closeButton.setAttribute('aria-label', '关闭');
      let saving = false;
      dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
      const show = (label, elements, wide = false) => {
        heading.textContent = label;
        dialog.classList.toggle('personal-collection-picker', wide);
        status.textContent = '';
        body.replaceChildren(...elements);
      };
      const save = async (controls, request, message, deletedId) => {
        if (saving) return;
        saving = closeButton.disabled = controls.inert = true;
        status.textContent = '';
        try {
          await request();
        } catch (error) {
          status.textContent = error.message || '操作失败，请重试';
          return;
        } finally {
          saving = closeButton.disabled = controls.inert = false;
        }
        close();
        await refresh(message, deletedId);
      };
      build({ show, save, close, status });
    });
  }

  function footer(cancelLabel, cancel) {
    const actions = node('div', 'personal-collection-footer');
    const confirm = personalCollectionButton('确定', null, 'login-primary');
    actions.append(personalCollectionButton(cancelLabel, cancel), confirm);
    return { actions, confirm };
  }

  function nameStep(panel, draft, collection, next) {
    const form = node('form', 'personal-collection-name');
    const label = node('label', '', '名称');
    const field = node('span', 'personal-collection-name-field');
    const input = node('input');
    input.type = 'text';
    input.required = true;
    input.maxLength = titleLimit;
    input.value = draft.title;
    input.placeholder = '请输入合集名称';
    const length = node('span', 'personal-collection-text');
    length.setAttribute('aria-hidden', 'true');
    const { actions, confirm } = footer('取消', panel.close);
    confirm.type = 'submit';
    function update() {
      length.textContent = `${input.value.length} / ${titleLimit}`;
      confirm.disabled = !input.value.trim();
    }
    input.oninput = update;
    field.append(input, length);
    label.append(field);
    form.append(label, actions);
    form.onsubmit = event => {
      event.preventDefault();
      draft.title = input.value.trim();
      if (!draft.title) return;
      if (collection) {
        panel.save(form, () => interaction(path(collection), 'PUT', { title: draft.title }), '合集名称已更新');
      } else next();
    };
    update();
    panel.show(collection ? '编辑合集' : '新建合集', [form]);
    input.focus();
  }

  function videoStep(panel, selected, collection, confirmVideos, previous) {
    const picker = node('div', 'personal-collection-video-panel');
    const search = node('form', 'personal-collection-search');
    const input = node('input');
    input.type = 'search';
    input.maxLength = 80;
    input.placeholder = '搜索我投稿的视频';
    input.setAttribute('aria-label', input.placeholder);
    const submit = node('button', 'personal-featured-search');
    submit.type = 'submit';
    submit.setAttribute('aria-label', '搜索');
    submit.append(icon('search'));
    search.append(input, submit);
    const toolbar = node('div', 'personal-collection-toolbar');
    const count = node('span', 'personal-collection-text');
    count.setAttribute('aria-live', 'polite');
    const clear = personalCollectionButton('清空', () => {
      selected.clear();
      for (const checkbox of results.querySelectorAll('input')) checkbox.checked = false;
      syncSelection();
    }, 'personal-collection-clear');
    let sort = 'latest';
    const sorting = node('details', 'personal-featured-sort personal-collection-sort');
    const sortToggle = node('summary');
    const sortLabel = node('span', '', '最新发布');
    sortToggle.setAttribute('aria-label', '视频排序，当前为最新发布');
    sortToggle.append(sortLabel, icon('right'));
    const sortOptions = node('div', 'personal-featured-sort-options');
    for (const [value, label] of [['latest', '最新发布'], ['popular', '最多播放']]) {
      sortOptions.append(personalCollectionButton(label, () => {
        closeSort();
        if (value === sort) return;
        sort = value;
        sortLabel.textContent = label;
        sortToggle.setAttribute('aria-label', '视频排序，当前为' + label);
        load();
      }, 'personal-featured-sort-option'));
    }
    sorting.append(sortToggle, sortOptions);
    sorting.addEventListener('focusout', event => {
      if (!sorting.contains(event.relatedTarget)) sorting.open = false;
    });
    sorting.addEventListener('keydown', event => {
      if (!sorting.open || event.key !== 'Escape') return;
      event.preventDefault();
      closeSort();
    });
    toolbar.append(count, clear, sorting);
    const results = node('div', 'personal-collection-video-results');
    const paging = node('div', 'personal-collection-paging');
    const { actions, confirm } = footer(previous ? '上一步' : '取消', previous || panel.close);
    const available = Math.max(0, capacity - (collection?.videos || 0));
    let query = '';
    let revision = 0;
    let loading = true;

    function closeSort() {
      sorting.open = false;
      sortToggle.focus();
    }

    function syncSelection() {
      count.textContent = `已选 ${selected.size} 个 · 最多可选 ${available} 个`;
      clear.disabled = !selected.size;
      confirm.disabled = loading || Boolean(collection && !selected.size);
    }

    function row(video) {
      const label = node('label', 'personal-collection-video-row');
      const checkbox = node('input');
      checkbox.type = 'checkbox';
      checkbox.setAttribute('aria-label', video.title);
      checkbox.checked = selected.has(video.id);
      checkbox.onchange = () => {
        const limitReached = checkbox.checked && selected.size >= available;
        if (limitReached) checkbox.checked = false;
        else if (checkbox.checked) selected.add(video.id);
        else selected.delete(video.id);
        panel.status.textContent = limitReached ? `最多可选 ${available} 个视频` : '';
        syncSelection();
      };
      const cover = node('span', 'card-cover');
      const image = node('img');
      image.alt = '';
      cover.append(image);
      attachCover(image, video.coverUrl, video.category);
      const description = node('span', 'personal-collection-video-info');
      description.append(node('span', '', video.title), node('span', 'personal-collection-text',
        [`${shortCount(video.plays)} 次播放`, video.publishedAt?.slice(0, 10)].filter(Boolean).join(' · ')));
      label.append(checkbox, cover, description);
      return label;
    }

    async function load(page = 0) {
      const request = ++revision;
      loading = true;
      panel.status.textContent = '';
      results.setAttribute('aria-busy', 'true');
      results.replaceChildren(node('p', 'personal-collection-text', '正在加载视频…'));
      paging.replaceChildren();
      syncSelection();
      try {
        const data = await interaction(endpoint + '/available-videos?' + new URLSearchParams({ q: query, sort, page }));
        if (request !== revision || !picker.isConnected) return;
        results.replaceChildren(...(data.items.length ? data.items.map(row) : [node('p', 'personal-collection-text',
          query ? '没有找到可添加的视频' : '暂无可添加的公开视频')]));
        results.scrollTop = 0;
        if (page || data.hasMore) {
          const prior = personalCollectionButton('上一页', () => load(page - 1));
          const next = personalCollectionButton('下一页', () => load(page + 1));
          prior.disabled = !page;
          next.disabled = !data.hasMore;
          paging.append(prior, node('span', 'personal-collection-text', `第 ${page + 1} 页`), next);
        }
      } catch {
        if (request !== revision || !picker.isConnected) return;
        results.replaceChildren(node('p', 'personal-collection-text', '视频加载失败'),
          personalCollectionButton('重试', () => load(page)));
      } finally {
        if (request === revision && picker.isConnected) {
          results.removeAttribute('aria-busy');
          loading = false;
          syncSelection();
        }
      }
    }

    search.onsubmit = event => {
      event.preventDefault();
      query = input.value.trim();
      load();
    };
    confirm.onclick = () => confirmVideos(picker, [...selected]);
    picker.append(search, toolbar, results, paging, actions);
    panel.show(collection ? '添加视频' : '选择视频', [picker], true);
    load();
    input.focus();
  }

  return {
    create() {
      open('新建合集', panel => {
        const draft = { title: '' };
        const selected = new Set();
        const name = () => nameStep(panel, draft, null, videos);
        const videos = () => videoStep(panel, selected, null, (controls, videoIds) => panel.save(controls,
          () => interaction(endpoint, 'POST', { title: draft.title, videoIds }), '合集已创建'), name);
        name();
      });
    },
    add(collection) {
      open('添加视频', panel => videoStep(panel, new Set(), collection, (controls, videoIds) => panel.save(controls,
        () => interaction(path(collection) + '/videos', 'POST', { videoIds }), '视频已添加')));
    },
    edit(collection) {
      open('编辑合集', panel => nameStep(panel, { title: collection.title }, collection));
    },
    remove(collection) {
      open('提示', panel => {
        const message = node('p', 'personal-collection-delete-copy', `确定删除合集「${collection.title}」？投稿视频会保留。`);
        const { actions, confirm } = footer('取消', panel.close);
        confirm.onclick = () => panel.save(actions, () => interaction(path(collection), 'DELETE'), '合集已删除', collection.id);
        panel.show('提示', [message, actions]);
        actions.firstElementChild.focus();
      });
    },
  };
}
