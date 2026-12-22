function setupWatchSidebar({read, save, notice, getViewer, onChange, isSignedIn, onViewChange}) {
  const views = { list:'弹幕列表', block:'屏蔽设定', mine:'我的弹幕' };
  let tab = 'text', view = 'list', owner, storageKey, settings, rules, pending, busy, timer;
  const keyOf = r => r.kind + ':' + r.text;
  const index = rows => new Map(rows.map(r => [keyOf(r), r]));
  function loadAccount() {
    owner = getViewer() == null ? '' : String(getViewer());
    storageKey = 'bili-shield:' + (owner || 'guest');
    let saved = read(storageKey, null);
    if (!saved && (owner || typeof accountResolved === 'undefined' || accountResolved) && !read('bili-shield-legacy-owner', null)) {
      const old = read('bili-shield-settings', {});
      const entries = read('bili-shield-rules', null) || (read('bili-danmaku-settings', {}).keywords || []).map(text => ({kind:'text',text,enabled:true}));
      for (const id of read('bili-blocked-users', [])) entries.push({kind:'user',text:String(id),enabled:!old.disabledUsers?.includes(id)});
      saved = {enabled:old.enabled ?? true, rules:entries, pending:entries};
      if (entries.length) save('bili-shield-legacy-owner', storageKey);
    }
    settings = {enabled:saved?.enabled ?? true};
    rules = saved?.rules || [];
    pending = index(saved?.pending || []);
    busy = false;
    patterns.clear();
    for (const id of ['dm-sync','shield-sync']) el(id+'-tip').hidden = true;
    render();
  }
  function persist(change) {
    if (change) pending.set(keyOf(change), {...change});
    save(storageKey, {...settings, rules, pending:[...pending.values()]});
    onChange();
    render();
  }
  function feedback(id, message) {
    clearTimeout(timer);
    for (const name of ['dm-sync','shield-sync']) el(name+'-tip').hidden = true;
    const tip = el(id+'-tip');
    tip.textContent = message;
    tip.hidden = false;
    timer = setTimeout(() => { tip.hidden = true; }, 2000);
  }
  async function sync(id) {
    if (!owner) return openLogin(el(id));
    if (busy) return;
    const batch = pending;
    const sent = new Map(batch);
    busy = true;
    render();
    try {
      const data = await interaction('/me/danmaku-shield','POST',{uid:owner,rules:[...sent.values()]});
      if (batch !== pending) return;
      if (data.uid !== owner || !Array.isArray(data.rules)) throw new Error();
      for (const [key, rule] of sent) if (pending.get(key) === rule) pending.delete(key);
      const merged = index(data.rules);
      for (const [key,rule] of pending) {
        if (rule.deleted) merged.delete(key);
        else merged.set(key, {...rule});
      }
      rules = [...merged.values()];
      persist();
      feedback(id,'屏蔽列表已下载');
    } catch {
      if (batch === pending) feedback(id,'同步失败，请重试');
    } finally {
      if (batch === pending) { busy = false; render(); }
    }
  }
  for (const id of ['dm-sync','shield-sync']) el(id).onclick = () => sync(id);
  function isBlocked(userId) {
    return settings.enabled && rules.some(r => r.enabled && r.kind === 'user' && r.text === String(userId));
  }
  const patterns = new Map();
  function matchesContentRule(content) {
    return settings.enabled && rules.some(rule => {
      if (!rule.enabled || rule.kind === 'user') return false;
      if (rule.kind === 'text') return content.includes(rule.text);
      if (!patterns.has(rule.text)) {
        try { patterns.set(rule.text,new RegExp(rule.text.slice(1,-1),'u')); }
        catch { patterns.set(rule.text,null); }
      }
      return patterns.get(rule.text)?.test(content);
    });
  }
  function allowed(d) { return !isBlocked(d.userId) && !matchesContentRule(d.content); }
  function render() {
    for (const id of ['dm-sync','shield-sync']) el(id).disabled = busy;
    el('shield-sync').dataset.pending = String(pending.size > 0);
    el('shield-enabled').checked = settings.enabled; el('shield-body').hidden = !settings.enabled;
    for (const value of ['text','regex','user']) el('shield-tab-' + value).setAttribute('aria-selected',String(tab===value));
    const entries = rules.filter(r => r.kind === tab);
    el('shield-count').textContent = '内容（' + (entries.length || '-') + '）';
    el('shield-rows').replaceChildren(...entries.map(entry => {
      const row = node('div','shield-row');
      const action = entry.enabled ? '停用' : '启用';
      const state = node('button','shield-state',action);
      state.setAttribute('aria-label',action+'屏蔽规则 '+entry.text);
      state.onclick = () => { entry.enabled = !entry.enabled; persist(entry); };
      const remove = node('button','shield-delete');
      remove.setAttribute('aria-label','删除屏蔽规则 '+entry.text);
      remove.onclick = () => { rules = rules.filter(r=>r!==entry); persist({...entry,deleted:true}); };
      const dirty = pending.has(keyOf(entry));
      const status = node('button','shield-status',dirty ? '↻' : '✓');
      status.disabled = !dirty;
      status.setAttribute('aria-label', dirty ? '同步屏蔽列表' : '已同步');
      status.onclick = () => sync('shield-sync');
      row.append(node('span','',entry.text),state,remove,status);
      return row;
    }));
  }
  function closeMenu() {
    el('danmaku-sidebar-menu-items').hidden = true;
    el('danmaku-sidebar-menu').setAttribute('aria-expanded', 'false');
  }
  function show(nextView, expand = true) {
    closeMenu();
    if (nextView === 'mine' && !isSignedIn()) return openLogin(el('danmaku-sidebar-menu'));
    const ownViewChanged = (view === 'mine') !== (nextView === 'mine');
    view = nextView;
    el('danmaku-sidebar-title').textContent = views[view];
    el('sidebar-list-view').hidden = view === 'block';
    el('sidebar-block-view').hidden = view !== 'block';
    el('danmaku-history').hidden = view === 'mine';
    if (expand) el('danmaku-panel').open = true;
    if (view === 'block') render();
    if (ownViewChanged) onViewChange();
  }
  el('danmaku-sidebar-menu').onclick = e => { e.preventDefault(); e.stopPropagation(); el('danmaku-sidebar-menu-items').hidden = !el('danmaku-sidebar-menu-items').hidden; el('danmaku-sidebar-menu').setAttribute('aria-expanded',String(!el('danmaku-sidebar-menu-items').hidden)); };
  for (const value of Object.keys(views)) el('sidebar-view-' + value).onclick = e => { e.preventDefault(); e.stopPropagation(); show(value); };
  for (const value of ['text','regex','user']) el('shield-tab-' + value).onclick = () => { tab = value; render(); };
  el('shield-enabled').onchange = e => { settings.enabled = e.target.checked; persist(); render(); };
  el('shield-add').onclick = () => {
    const text = el('shield-input').value.trim(); if (!text) return;
    const kind = text.startsWith('/') && text.endsWith('/') ? 'regex' : 'text';
    if (kind === 'regex') {
      try { if (text.length < 3) throw new Error(); new RegExp(text.slice(1,-1),'u'); }
      catch { return notice('请输入有效正则，例如 /关键词/'); }
    }
    tab = kind;
    el('shield-input').value = '';
    upsert(kind,text);
  };
  el('shield-input').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); el('shield-add').onclick(); } });
  el('dm-keywords-open').onclick = () => { show('block'); el('danmaku-control').dataset.open = 'false'; };
  document.addEventListener('click', e => { if (!el('danmaku-sidebar-menu-items').contains(e.target) && e.target !== el('danmaku-sidebar-menu')) closeMenu(); });
  loadAccount();
  window.addEventListener('storage', event => {
    if (event.key !== storageKey) return;
    loadAccount();
    onChange();
  });
  function upsert(kind,text) {
    let entry = rules.find(r => r.kind === kind && r.text === text);
    if (!entry) { entry = {kind,text,enabled:true}; rules.push(entry); }
    else entry.enabled = true;
    persist(entry);
  }
  function setUserBlocked(id, block) {
    const text = String(id);
    if (block) { settings.enabled = true; upsert('user',text); }
    else {
      rules = rules.filter(r => r.kind !== 'user' || r.text !== text);
      persist({kind:'user',text,deleted:true});
    }
  }
  function shieldDanmaku(danmaku) {
    const escaped = danmaku.content.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
    const text = '/^' + escaped + '$/';
    upsert('regex',text);
    setUserBlocked(danmaku.userId, true);
  }
  return {
    accountChanged() {
      if (owner && owner === String(getViewer() ?? '')) return;
      loadAccount();
      onChange();
    },
    blockSender(id) {
      tab = 'user';
      setUserBlocked(id, true);
    },
    allowed, isBlocked, matchesContentRule, setUserBlocked, shieldDanmaku,
    isOwnView: () => view === 'mine',
    leaveOwnView() { if (view === 'mine') show('list', false); }
  };
}

function setupDanmakuHistory({isSignedIn, rows, onSelect}) {
  const trigger = el('danmaku-history-toggle');
  const calendar = el('danmaku-history-calendar');
  const grid = el('danmaku-history-days');
  const previous = el('danmaku-history-previous');
  const next = el('danmaku-history-next');
  const reset = el('danmaku-history-reset');
  let month, selected = '', days = new Set();

  function monthKey(date) { return date.toISOString().slice(0, 7); }
  function today() {
    return new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Shanghai', year:'numeric', month:'2-digit', day:'2-digit'}).format(new Date());
  }
  function close() {
    calendar.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
  }
  function select(date) {
    selected = date;
    close();
    onSelect(date);
    trigger.focus?.();
  }
  function render() {
    const key = monthKey(month);
    const available = [...days].sort();
    previous.disabled = !available.length || key <= available[0].slice(0, 7);
    next.disabled = key >= today().slice(0, 7);
    reset.hidden = !selected;
    el('danmaku-history-month').textContent = month.getUTCFullYear() + '年 ' + (month.getUTCMonth() + 1) + '月';
    const cells = [];
    for (let i = 0; i < month.getUTCDay(); i++) cells.push(node('span', '', ''));
    const last = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).getUTCDate();
    for (let day = 1; day <= last; day++) {
      const date = key + '-' + String(day).padStart(2, '0');
      const button = node('button', '', String(day));
      button.type = 'button';
      button.disabled = !days.has(date);
      button.setAttribute('aria-label', date);
      button.setAttribute('aria-pressed', String(date === selected));
      button.onclick = () => select(date);
      cells.push(button);
    }
    grid.replaceChildren(...cells);
  }
  function moveMonth(delta) {
    month.setUTCMonth(month.getUTCMonth() + delta);
    render();
  }
  previous.onclick = () => moveMonth(-1);
  next.onclick = () => moveMonth(1);
  reset.onclick = () => select('');
  trigger.onclick = () => {
    if (!isSignedIn()) return openLogin(trigger);
    if (!calendar.hidden) return close();
    const limit = today();
    days = new Set(rows().map(row => row.sentAt?.slice(0, 10)).filter(date => date && date <= limit));
    const initial = selected || [...days].sort().at(-1) || limit;
    month = new Date(initial.slice(0, 7) + '-01T00:00:00Z');
    render();
    calendar.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
  };
  document.addEventListener('click', e => {
    if (e.target !== trigger && !calendar.contains(e.target)) close();
  });
  el('sidebar-view-block').addEventListener('click', close);
  el('sidebar-view-mine').addEventListener('click', close);
  el('dm-keywords-open').addEventListener('click', close);
  el('danmaku-panel').addEventListener('toggle', () => {
    if (!el('danmaku-panel').open) close();
  });
  calendar.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    close();
    trigger.focus?.();
  });
  close();
  return () => {
    close();
    if (selected) {
      selected = '';
      onSelect('');
    }
  };
}
