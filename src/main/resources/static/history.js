(() => {
  if (location.pathname !== '/history') return;
  const root = node('section', 'history-record');
  root.setAttribute('aria-label', '历史记录');
  document.querySelector('main').prepend(root);
  root.innerHTML = `<header class="hr-heading"><h1><svg><use href="#i-clock"/></svg>历史记录</h1><div class="hr-view"><button class="hr-switch" role="switch" aria-checked="true" aria-label="记录浏览历史"><i></i></button><span>记录浏览历史</span><b></b><button class="hr-layout" aria-label="切换列表视图"><svg><use href="#i-rows"/></svg></button></div></header>
  <div class="hr-toolbar"><button class="hr-filter" aria-expanded="false" aria-controls="hr-advanced">更多筛选 <svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg></button><div class="hr-tools"><label class="hr-search"><input placeholder="搜索标题/up主昵称" aria-label="搜索标题或UP主昵称"><svg><use href="#i-search"/></svg></label><button class="hr-clear">清空历史</button><button class="hr-manage">☷ 批量管理</button></div>
  <div id="hr-advanced" class="hr-advanced" hidden>
    <div class="hr-filter-row hr-duration-options" role="group" aria-label="视频时长"><button data-length="all" aria-pressed="true">全部时长</button><button data-length="short" aria-pressed="false">10分钟以下</button><button data-length="medium" aria-pressed="false">10-30分钟</button><button data-length="long" aria-pressed="false">30-60分钟</button><button data-length="extra" aria-pressed="false">60分钟以上</button></div>
    <div class="hr-filter-row hr-time-options" role="group" aria-label="观看日期"><button data-range="all" aria-pressed="true">全部时间</button><button data-range="today" aria-pressed="false">今天</button><button data-range="yesterday" aria-pressed="false">昨天</button><button data-range="week" aria-pressed="false">近一周</button><div class="hr-date-range"><button class="hr-date-trigger hr-start-trigger" aria-haspopup="dialog" aria-expanded="false">开始日期</button><input type="hidden" class="hr-start-date"><span>至</span><button class="hr-date-trigger hr-end-trigger" aria-haspopup="dialog" aria-expanded="false">结束日期</button><input type="hidden" class="hr-end-date"></div></div>
    <p class="hr-filter-error" role="status"></p>
  </div></div>
  <div class="hr-batch" hidden><label><input type="checkbox"> 全选</label><span class="hr-selection-count">已经选择 0 条历史记录</span><i class="hr-batch-divider"></i><button class="hr-remove" disabled>删除</button><button class="hr-exit">退出管理</button></div><div class="hr-action-status" role="status"></div><div class="hr-results" aria-live="polite"></div>`;
  const results = root.querySelector('.hr-results');
  let rows = [], term = '', range = 'all', length = 'all', startDate = '', endDate = '', managing = false, revision = 0;
  let selected = new Set(), deleting = false;
  const toolbar = root.querySelector('.hr-toolbar');
  toolbar.append(root.querySelector('.hr-batch'));
  const trashIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M9 3h6M5 6l1 15h12l1-15M10 10v7m4-7v7"/></svg>';
  root.querySelector('.hr-remove').innerHTML = trashIcon + '<span>删除</span>';
  root.querySelector('.hr-clear').innerHTML = trashIcon + '<span>清空历史</span>';
  let deletionDialog;
  function confirmDeletion(titleText) {
    return new Promise(resolve => {
      const dialog = node('dialog', 'hr-recording-dialog hr-deletion-dialog'); deletionDialog = dialog;
      dialog.setAttribute('aria-labelledby', 'hr-deletion-title');
      dialog.setAttribute('aria-describedby', 'hr-deletion-description');
      const title = node('h2', '', titleText); title.id = 'hr-deletion-title';
      const description = node('p', '', '记录删除后将不可恢复'); description.id = 'hr-deletion-description';
      const close = node('button', 'hr-recording-close', '×'); close.setAttribute('aria-label', '关闭');
      const actions = node('div', 'hr-recording-actions');
      const cancel = node('button', '', '取消'); cancel.autofocus = true;
      const confirmButton = node('button', 'hr-recording-confirm', '确认');
      let accepted = false;
      close.onclick = cancel.onclick = () => dialog.close();
      confirmButton.onclick = () => { accepted = true; dialog.close(); };
      actions.append(cancel, confirmButton); dialog.append(close, title, description, actions); root.append(dialog);
      dialog.addEventListener('close', () => {
        deletionDialog = null; dialog.remove(); resolve(accepted);
        (managing ? root.querySelector('.hr-remove') : root.querySelector('.hr-clear')).focus();
      }, { once: true });
      dialog.showModal();
    });
  }
  window.addEventListener('accountchange', () => deletionDialog?.close());
  let timelineFrame = 0;
  function updateTimeline() {
    timelineFrame = 0;
    const groups = [...root.querySelectorAll('.hr-group')];
    const narrow = window.innerWidth <= 760;
    const toolbarRect = toolbar.getBoundingClientRect();
    const top = Math.max(0, toolbarRect.bottom) + 24;
    const bottom = window.innerHeight - 54;
    const gap = Math.min(36, Math.max(24, (bottom - top) / Math.max(1, groups.length)));
    // Read every anchor before writing styles; labels themselves never affect layout.
    const anchors = groups.map(group => group.getBoundingClientRect());
    const positions = anchors.map(rect => rect.top);
    groups.forEach((group, index) => {
      const label = group.querySelector('.hr-date');
      const lower = top + index * gap;
      const upper = Math.max(lower, bottom - (groups.length - 1 - index) * gap);
      const y = Math.min(upper, Math.max(lower, positions[index]));
      label.style.top = narrow ? '' : `${Math.round(y)}px`;
      label.style.left = narrow ? '' : `${Math.round(anchors[index].left - 110)}px`;
      label.style.transform = '';
      const passed = index < groups.length - 1 && positions[index + 1] < top + (index + 1) * gap;
      label.classList.toggle('hr-date-small', !narrow && (passed || positions[index] > upper));
    });
    root.classList.toggle('hr-toolbar-pinned', toolbarRect.top <= document.querySelector('.masthead').getBoundingClientRect().bottom);
  }
  function scheduleTimeline() {
    if (!timelineFrame) timelineFrame = requestAnimationFrame(updateTimeline);
  }
  window.addEventListener('scroll', scheduleTimeline, { passive: true });
  window.addEventListener('resize', scheduleTimeline);
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(scheduleTimeline).observe(results);
  const day = value => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date(value));
  const age = value => { const date = new Date(value); return Number.isNaN(+date) ? Infinity : (Date.parse(day(Date.now())) - Date.parse(day(date))) / 86400000; };
  const filtered = () => rows.filter(v => {
    if (!(v.title + ' ' + v.author).toLowerCase().includes(term)) return false;
    const seconds = Number(v.duration) || 0;
    if (length === 'short' && seconds >= 600 || length === 'medium' && (seconds < 600 || seconds >= 1800)
        || length === 'long' && (seconds < 1800 || seconds >= 3600) || length === 'extra' && seconds < 3600) return false;
    const days = age(v.viewedAt);
    if (range === 'today' && days !== 0 || range === 'yesterday' && days !== 1 || range === 'week' && (days < 0 || days > 6)) return false;
    if (range === 'custom') {
      if (!v.viewedAt || Number.isNaN(+new Date(v.viewedAt))) return false;
      const date = day(v.viewedAt);
      if (startDate && date < startDate || endDate && date > endDate) return false;
    }
    return true;
  });
  function syncSelection() {
    const count = selected.size, total = filtered().length;
    const all = root.querySelector('.hr-batch input');
    all.checked = total > 0 && count === total;
    all.indeterminate = false;
    all.disabled = deleting || !total;
    root.querySelector('.hr-selection-count').textContent = total > 0 && count === total
      ? '已经选择所有历史记录' : `已经选择 ${count} 条历史记录`;
    root.querySelector('.hr-remove').disabled = deleting || !count;
    root.querySelector('.hr-exit').disabled = deleting;
  }
  function status(text, retry = false) {
    results.replaceChildren(node('div', 'hr-empty', text));
    if (retry) { const b = node('button', 'hr-retry', '重新加载'); b.onclick = load; results.append(b); }
    scheduleTimeline();
  }
  function render() {
    selected.clear(); syncSelection();
    if (!currentAccount) { status('登录后即可查看观看历史'); const b = node('button', 'hr-retry', '立即登录'); b.onclick = () => openLogin(b); results.append(b); return; }
    const list = filtered();
    if (!list.length) return status(term || range !== 'all' || length !== 'all' ? '没有找到符合条件的记录' : '暂无观看记录');
    results.replaceChildren();
    const groups = new Map();
    for (const v of list) { const a = age(v.viewedAt); const label = a === 0 ? '今天' : a === 1 ? '昨天' : a <= 6 ? '近一周' : a <= 29 ? '近一个月' : '更早'; if (!groups.has(label)) groups.set(label, []); groups.get(label).push(v); }
    for (const [label, videos] of groups) {
      const group = node('section', 'hr-group');
      const dateLabel = node('h2', 'hr-date');
      const jump = node('button', '', label);
      jump.type = 'button';
      jump.onclick = () => window.scrollBy({ top: group.getBoundingClientRect().top - toolbar.offsetHeight - 24, behavior: 'smooth' });
      dateLabel.append(jump); group.append(dateLabel);
      const grid = node('div', 'hr-grid');
      for (const v of videos) {
        const card = node('article', 'hr-card');
        const cover = node('a', 'hr-cover'); cover.href = '/video/' + encodeURIComponent(v.id) + '?t=' + Math.max(0,v.position || 0); cover.target = '_blank';
        const image = node('img'); image.alt = v.title; image.loading = 'lazy';
        const position = Math.max(0,v.position || 0), total = Math.max(0,v.duration || 0);
        cover.append(image, node('span', 'hr-duration', (position >= total && total ? '已看完' : duration(position)) + '/' + duration(total)));
        attachCover(image, '/api/videos/' + encodeURIComponent(v.id) + '/cover', '暂无封面');
        const progress = node('i', 'hr-progress'); progress.style.width = Math.min(100,total ? position / total * 100 : 0) + '%'; cover.append(progress);
        const info = node('div','hr-info'); const title = node('a', 'hr-title', v.title); title.href = cover.href; title.target = '_blank'; title.title = v.title;
        const remove = node('button','hr-delete',''); remove.setAttribute('aria-label','删除记录：' + v.title); remove.title = '永久删除历史记录'; remove.innerHTML = '<svg viewBox="0 0 24 24"><path d="M3 6h18M9 3h6M5 6l1 15h12l1-15M10 10v7m4-7v7"/></svg>'; remove.onclick = () => deleteRecords([String(v.id)]);
        const meta = node('div','hr-meta'); const author = node('a','','▣ ' + v.author); author.href = '/space/' + encodeURIComponent(v.authorId);
        const date = new Date(v.viewedAt); const time = Number.isNaN(+date) ? '' : new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hour12:false}).format(date);
        meta.append(author,node('span','', (age(v.viewedAt) === 0 ? '今天' : age(v.viewedAt) === 1 ? '昨天' : Number.isNaN(+date) ? '' : day(date).slice(5)) + ' ' + time));
        info.append(title,remove,meta); card.append(cover,info);
        if (managing) {
          const box = node('input','hr-check'); box.type = 'checkbox'; box.setAttribute('aria-label','选择：' + v.title);
          box.onchange = () => { box.checked ? selected.add(String(v.id)) : selected.delete(String(v.id)); syncSelection(); };
          const selectCover = event => { event.preventDefault(); if (deleting) return; box.checked = !box.checked; box.onchange(); };
          cover.onclick = selectCover; title.onclick = selectCover;
          card.append(box);
        }
        grid.append(card);
      }
      group.append(grid); results.append(group);
    }
    scheduleTimeline();
  }
  async function deleteRecords(ids, all = false) {
    if (deleting || deletionDialog || !currentAccount || (!all && !ids.length)) return;
    const uid = currentAccount.uid, request = revision;
    const title = all || ids.length === rows.length ? '确认要删除所有历史记录？'
      : ids.length === 1 ? '确认要删除这条历史记录？' : `确认要删除选中的 ${ids.length} 条历史记录？`;
    if (!await confirmDeletion(title) || currentAccount?.uid !== uid || revision !== request) return;
    deleting = true; syncSelection();
    const notice = root.querySelector('.hr-action-status'); notice.textContent = '';
    try {
      await interaction(all ? '/history/all' : '/history', 'DELETE', all ? undefined : { videoIds: ids });
      if (currentAccount?.uid !== uid || revision !== request) return;
      const deleted = new Set(ids);
      rows = all ? [] : rows.filter(v => !deleted.has(String(v.id)));
      if (managing) setManaging(false); else render();
      notice.textContent = '';
      window.dispatchEvent(new Event('historychange'));
    } catch (error) {
      if (currentAccount?.uid === uid && revision === request) notice.textContent = error.message || '删除失败，请重试';
    } finally { deleting = false; syncSelection(); }
  }
  async function load() {
    syncRecording();
    const request = ++revision; rows = []; selected.clear();
    root.querySelector('.hr-action-status').textContent = '';
    if (!currentAccount) return render(); status('正在加载历史记录…');
    try { const data = await interaction('/history'); if (request !== revision) return; rows = data; render(); } catch (error) {
      console.error('History loading or rendering failed:', error);
      if (request === revision) status('历史记录加载失败，请稍后重试',true);
    }
  }
  root.querySelector('.hr-search input').oninput = e => { term = e.target.value.trim().toLowerCase(); render(); };
  root.querySelector('.hr-filter').onclick = e => {
    const panel = root.querySelector('.hr-advanced'); panel.hidden = !panel.hidden;
    e.currentTarget.setAttribute('aria-expanded', String(!panel.hidden)); scheduleTimeline();
  };
  root.querySelector('.hr-duration-options').onclick = e => {
    const choice = e.target.closest('[data-length]'); if (!choice) return;
    length = choice.dataset.length;
    root.querySelectorAll('[data-length]').forEach(b => b.setAttribute('aria-pressed', String(b === choice)));
    render();
  };
  root.querySelector('.hr-time-options').onclick = e => {
    const choice = e.target.closest('[data-range]'); if (!choice) return;
    range = choice.dataset.range; startDate = ''; endDate = '';
    root.querySelector('.hr-start-date').value = ''; root.querySelector('.hr-end-date').value = '';
    root.querySelector('.hr-start-date').removeAttribute('data-filled'); root.querySelector('.hr-end-date').removeAttribute('data-filled');
    datePicker.reset();
    root.querySelector('.hr-filter-error').textContent = '';
    root.querySelectorAll('[data-range]').forEach(b => b.setAttribute('aria-pressed', String(b === choice)));
    render();
  };
  function applyDates() {
    const start = root.querySelector('.hr-start-date').value, end = root.querySelector('.hr-end-date').value;
    for (const [selector, value] of [['.hr-start-date', start], ['.hr-end-date', end]]) {
      const field = root.querySelector(selector);
      if (value) field.setAttribute('data-filled', 'true'); else field.removeAttribute('data-filled');
    }
    root.querySelector('.hr-filter-error').textContent = start && end && start > end ? '开始日期不能晚于结束日期' : '';
    if (start && end && start > end) return;
    startDate = start; endDate = end; range = start || end ? 'custom' : 'all';
    root.querySelectorAll('[data-range]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.range === range)));
    render();
  }
  root.querySelector('.hr-start-date').onchange = applyDates;
  root.querySelector('.hr-end-date').onchange = applyDates;
  const datePicker = setupHistoryDatePicker(root, applyDates);
  const recordingSwitch = root.querySelector('.hr-switch');
  let recordingDialog;
  function syncRecording() {
    recordingSwitch.setAttribute('aria-checked', String(historyRecordingEnabled(currentAccount?.uid)));
  }
  function setRecording(enabled, uid) {
    if (currentAccount?.uid !== uid) return false;
    try { localStorage.setItem('dd-history-recording-' + String(uid), String(enabled)); }
    catch { root.querySelector('.hr-action-status').textContent = '设置保存失败，请检查浏览器存储权限'; return false; }
    syncRecording(); window.dispatchEvent(new Event('historyrecordingchange')); return true;
  }
  recordingSwitch.onclick = () => {
    if (!currentAccount) return openLogin(recordingSwitch);
    const uid = currentAccount.uid;
    if (!historyRecordingEnabled(uid)) { setRecording(true, uid); return; }
    if (recordingDialog) return;
    const dialog = node('dialog', 'hr-recording-dialog'); recordingDialog = dialog;
    dialog.setAttribute('aria-labelledby', 'hr-recording-title');
    dialog.setAttribute('aria-describedby', 'hr-recording-description');
    const title = node('h2', '', '确认要停用历史记录？'); title.id = 'hr-recording-title';
    const description = node('p', '', '停用之后浏览记录将不再更新'); description.id = 'hr-recording-description';
    const close = node('button', 'hr-recording-close', '×'); close.setAttribute('aria-label', '关闭');
    const actions = node('div', 'hr-recording-actions');
    const cancel = node('button', '', '取消'); cancel.autofocus = true;
    const confirmButton = node('button', 'hr-recording-confirm', '确认');
    close.onclick = cancel.onclick = () => dialog.close();
    confirmButton.onclick = () => { if (setRecording(false, uid)) dialog.close(); };
    actions.append(cancel, confirmButton); dialog.append(close, title, description, actions); root.append(dialog);
    dialog.addEventListener('close', () => { recordingDialog = null; dialog.remove(); recordingSwitch.focus(); }, { once: true });
    dialog.showModal();
  };
  window.addEventListener('storage', syncRecording);
  window.addEventListener('accountchange', () => recordingDialog?.close());
  root.querySelector('.hr-layout').onclick = e => { const list = root.classList.toggle('hr-list'); e.currentTarget.setAttribute('aria-label',list ? '切换网格视图' : '切换列表视图'); e.currentTarget.setAttribute('aria-pressed',String(list)); };
  function setManaging(value) {
    datePicker.close();
    managing = value; root.classList.toggle('hr-managing', value);
    root.querySelector('.hr-batch').hidden = !value; render();
  }
  root.querySelector('.hr-manage').onclick = () => setManaging(true);
  root.querySelector('.hr-exit').onclick = () => setManaging(false);
  root.querySelector('.hr-batch input').onchange = e => { const checked = e.target.checked; selected = new Set(checked ? filtered().map(v => String(v.id)) : []); root.querySelectorAll('.hr-check').forEach(c => c.checked = checked); syncSelection(); };
  root.querySelector('.hr-remove').onclick = () => deleteRecords([...selected]);
  root.querySelector('.hr-clear').onclick = () => deleteRecords([], true);
  window.addEventListener('accountchange',load);
  load();
})();
