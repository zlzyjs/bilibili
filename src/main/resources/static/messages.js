(() => {
  const root = el('message-center');
  const tabs = { chat: '我的消息', replies: '回复我的', mentions: '@我的', likes: '收到的赞',
    system: '系统通知' };
  let tab, peer, forwardVideo;
  function syncRoute() {
    const route = new URLSearchParams(location.search);
    tab = Object.hasOwn(tabs, route.get('tab')) ? route.get('tab') : 'chat';
    peer = route.get('uid');
    const video = route.get('forward');
    forwardVideo = tab === 'chat' && !peer && /^\d{1,20}$/.test(video) ? video : null;
  }
  syncRoute();
  const url = (key, extra = {}) => '/messages?' + new URLSearchParams({ tab: key, ...extra });
  function navigate(href) {
    const target = new URL(href, location.href);
    if (target.origin !== location.origin || target.pathname !== '/messages') return;
    if (target.href === location.href) return;
    const previousTab = tab;
    window.history.pushState(null, '', target.href);
    document.querySelectorAll('.nav-item-wrap.open').forEach(item => item.classList.remove('open'));
    syncRoute();
    renderCenter(previousTab === 'chat' && tab === 'chat');
  }
  const unreadKeys = ['chat', 'replies', 'mentions', 'likes', 'system'];
  const unread = Object.fromEntries(unreadKeys.map(key => [key, 0]));
  const sidebarBadges = {};
  const unreadText = count => count > 99 ? '99+' : String(count);
  const navBadge = node('span', 'mc-badge');
  navBadge.hidden = true;
  document.querySelector('.nav-item[data-interaction="messages"]')?.append(navBadge);
  function paintUnread() {
    const total = unreadKeys.reduce((sum, key) => sum + unread[key], 0);
    navBadge.hidden = !total;
    navBadge.textContent = unreadText(total);
    for (const [key, badge] of Object.entries(sidebarBadges)) {
      badge.hidden = !unread[key];
      badge.textContent = unreadText(unread[key]);
    }
    document.querySelectorAll('.dd-message .dd-menu-item[data-unread]').forEach(item => {
      const badge = item.querySelector('.mc-badge');
      if (!badge) return;
      const count = unread[item.dataset.unread] || 0;
      badge.hidden = !count;
      badge.textContent = unreadText(count);
    });
  }
  async function refreshUnread() {
    if (!currentAccount) {
      for (const key of unreadKeys) unread[key] = 0;
      paintUnread();
      return;
    }
    try {
      const counts = await inbox('/unread');
      for (const key of unreadKeys) unread[key] = Number(counts?.[key]) || 0;
      paintUnread();
    } catch {}
  }
  const button = (label, action, css = 'mc-button') => {
    const element = node('button', css, label);
    element.type = 'button';
    element.onclick = action;
    return element;
  };
  let openMenu;
  function closeMessageMenu() {
    if (openMenu) openMenu.hidden = true;
    openMenu = undefined;
  }
  addEventListener('click', closeMessageMenu);

  function readChatPrefs(uid) {
    try { return JSON.parse(localStorage.getItem('mc:chat:' + uid)) || {}; } catch { return {}; }
  }
  function writeChatPrefs(uid, prefs) {
    localStorage.setItem('mc:chat:' + uid, JSON.stringify(prefs));
  }
  function failedStorageKey(uid) {
    return 'mc:failed:' + (currentAccount?.uid || '') + ':' + uid;
  }
  function readFailedMessages(uid) {
    try {
      const list = JSON.parse(localStorage.getItem(failedStorageKey(uid)) || '[]');
      return Array.isArray(list) ? list.filter(item => item && (typeof item.text === 'string' || item.videoId)) : [];
    } catch { return []; }
  }
  function writeFailedMessages(uid, list, key = failedStorageKey(uid)) {
    try {
      if (list.length) localStorage.setItem(key, JSON.stringify(list));
      else localStorage.removeItem(key);
    } catch {}
  }
  function rememberFailedMessage(uid, item) {
    const list = readFailedMessages(uid);
    list.push(item);
    writeFailedMessages(uid, list);
  }

  function mcDialog(title, build, variant = '') {
    const dialog = node('dialog', 'mc-dialog' + (variant ? ' ' + variant : ''));
    const heading = node('h2', '', title);
    const close = button('×', () => dialog.close(), 'mc-dialog-close');
    close.setAttribute('aria-label', '关闭');
    const head = node('div', 'mc-dialog-head');
    head.append(heading, close);
    const content = node('div', 'mc-dialog-content');
    const status = node('p', 'mc-dialog-status');
    status.setAttribute('role', 'status');
    const actions = node('div', 'mc-dialog-actions');
    dialog.append(head, content, status, actions);
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    document.body.append(dialog);
    dialog.showModal();
    Promise.resolve().then(() => build(content, actions, status, () => dialog.close()))
      .catch(error => { status.textContent = error.message; });
  }

  function mcConfirm(title, text, action, okText = '确定') {
    mcDialog(title, (content, actions, status, close) => {
      content.append(node('p', 'mc-dialog-text', text));
      const cancel = button('取消', close, 'mc-dialog-cancel');
      const ok = button(okText, async () => {
        ok.disabled = cancel.disabled = true;
        try { await action(); close(); }
        catch (error) { status.textContent = error.message; ok.disabled = cancel.disabled = false; }
      }, 'mc-dialog-ok');
      actions.append(cancel, ok);
    }, 'mc-dialog-confirm');
  }

  let centerToastTimer;
  function centerToast(message) {
    let toast = document.getElementById('mc-center-toast');
    if (!toast) {
      toast = node('p', 'mc-toast mc-center-toast');
      toast.id = 'mc-center-toast';
      toast.setAttribute('role', 'status');
      document.body.append(toast);
    }
    clearTimeout(centerToastTimer);
    toast.textContent = message;
    toast.hidden = false;
    centerToastTimer = setTimeout(() => { toast.hidden = true; }, 3000);
  }

  function zoomImage(src) {
    let mask = el('mc-lightbox');
    if (!mask) {
      mask = node('div', 'mc-lightbox');
      mask.id = 'mc-lightbox';
      mask.setAttribute('role', 'dialog');
      mask.setAttribute('aria-label', '查看图片');
      const image = node('img');
      image.alt = '私信图片';
      const close = button('×', () => hide(), 'mc-lightbox-close');
      close.setAttribute('aria-label', '关闭');
      mask.append(image, close);
      document.body.append(mask);
    }
    const hide = () => mask.classList.remove('is-open');
    if (!mask.dataset.ready) {
      mask.dataset.ready = '1';
      mask.onclick = event => { if (event.target !== mask.querySelector('img')) hide(); };
      document.addEventListener('keydown', event => { if (event.key === 'Escape') hide(); });
    }
    mask.querySelector('img').src = src;
    mask.classList.add('is-open');
  }

  function reportAccount(peer, name) {
    mcDialog('举报该用户', async (content, actions, status, close) => {
      const reasons = await interaction('/reports/account/reasons');
      const intro = node('p', 'mc-dialog-text');
      intro.append('请选择您举报 ', node('strong', '', name || '该用户'), ' 的理由，该对话近期内的消息将作为证据一并提交。');
      const list = node('div', 'mc-report-reasons');
      let chosen = '';
      for (const reason of reasons) {
        const input = node('input');
        input.type = 'radio';
        input.name = 'mc-report-reason';
        input.value = reason.id;
        input.onchange = () => { chosen = reason.id; };
        const label = node('label');
        label.append(input, node('span', '', reason.name));
        list.append(label);
      }
      const detail = node('div', 'mc-report-detail');
      const description = node('textarea');
      description.maxLength = 60;
      const counter = node('span', 'mc-report-count', '0/60');
      description.oninput = () => { counter.textContent = description.value.length + '/60'; };
      detail.append(description, counter);
      content.append(intro, list,
        node('p', 'mc-report-hint', '为帮助审核人员更快处理，请补充问题类型和出现位置等详细信息'), detail);
      const cancel = button('取消', close, 'mc-dialog-cancel');
      const ok = button('确认', async () => {
        if (!chosen) { status.textContent = '请选择举报理由'; return; }
        ok.disabled = cancel.disabled = true;
        try {
          await interaction('/reports/account/' + encodeURIComponent(peer), 'POST', { reason: chosen, description: description.value.trim() });
          close();
          accountNotice('举报已提交');
        } catch (error) { reportFailure(status, error, '用户'); ok.disabled = cancel.disabled = false; }
      }, 'mc-dialog-ok');
      actions.append(cancel, ok);
    });
  }

  async function inbox(resource, method = 'GET', data) {
    return apiRequest('/api/message-center', resource, { method, body: data, fallback: '消息操作失败，请重试' });
  }

  function avatar(uid) {
    const image = node('img', 'mc-avatar');
    image.alt = '';
    image.src = '/api/authors/' + encodeURIComponent(uid) + '/avatar';
    image.onerror = () => { image.onerror = null; image.src = '/assets/guest-avatar.gif'; };
    return image;
  }

  function avatarLink(uid) {
    const anchor = link('/space/' + encodeURIComponent(uid), null, 'mc-avatar-link');
    anchor.setAttribute('aria-label', '进入个人空间');
    anchor.append(avatar(uid));
    return anchor;
  }

  function communityAvatar() {
    const badge = node('span', 'mc-avatar mc-community-avatar');
    badge.append(icon('mail'));
    return badge;
  }

  function empty(text, picture) {
    const state = node('div', 'mc-empty');
    if (picture) {
      const art = node('img', picture === 'chat' ? 'mc-empty-art' : 'mc-notice-empty-art');
      art.alt = '';
      art.src = picture === 'chat' ? '/assets/mc-placeholder.png' : '/assets/mc-notice-empty.png';
      if (picture === 'chat') state.append(art);
      else {
        const illustration = node('div', 'mc-notice-empty-illustration');
        illustration.append(art);
        state.append(illustration);
      }
    } else state.append(icon('mail'));
    state.append(node('p', '', text));
    return state;
  }

  function chatTime(iso) {
    if (!iso) return '';
    const value = new Date(iso);
    if (Number.isNaN(value.getTime())) return String(iso);
    const pad = number => String(number).padStart(2, '0');
    const date = value.getFullYear() + '-' + pad(value.getMonth() + 1) + '-' + pad(value.getDate());
    const clock = pad(value.getHours()) + ':' + pad(value.getMinutes());
    const today = new Date();
    const days = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()) - new Date(value.getFullYear(), value.getMonth(), value.getDate())) / 86400000);
    if (days === 0) return '今天 ' + clock;
    if (days === 1) return '昨天 ' + clock;
    return date + ' ' + clock;
  }

  async function chat(section, status, stillCurrent) {
    const videoToForward = forwardVideo;
    const frame = node('div', 'mc-chat');
    const list = node('div', 'mc-threads');
    const entries = node('div', 'mc-thread-list');
    const main = videoToForward ? null : node('section', 'mc-conversation');
    if (videoToForward) frame.classList.add('mc-forward');
    if (peer) frame.classList.add('mc-thread-open');
    const bar = node('div', 'mc-threads-title');
    bar.append(node('span', '', '最近会话'));
    list.append(bar, entries);
    const threads = [];
    let moreThreads = true;
    let offset = 0;
    let currentName;
    let loadingThreads = false;
    frame.append(list);
    if (main) frame.append(main);
    section.append(frame);
    const threadPath = '/threads/' + encodeURIComponent(peer);
    const threadLink = (uid, name) => link(url('chat', { uid }), name);
    const selected = new Map(), sent = new Set(), failures = new Map();
    let updateForwardControls;
    if (videoToForward) {
      const searchBox = node('div', 'mc-forward-search');
      const searchInput = node('input', 'mc-forward-search-input');
      searchInput.type = 'search';
      searchInput.placeholder = '搜索用户昵称';
      searchInput.setAttribute('aria-label', '搜索用户昵称');
      searchInput.autocomplete = 'off';
      searchBox.append(searchInput);
      const searchResults = node('div', 'mc-forward-search-list');
      searchResults.hidden = true;
      searchResults.setAttribute('aria-live', 'polite');
      list.insertBefore(searchBox, entries);
      list.insertBefore(searchResults, entries);
      let searchTimer;
      let searchSeq = 0;
      let searchRows = [];
      const showSearchState = message => searchResults.replaceChildren(node('p', 'mc-forward-search-hint', message));
      async function runSearch(keyword) {
        const seq = ++searchSeq;
        showSearchState('搜索中…');
        try {
          const users = await interaction('/comment-mention-users?' + new URLSearchParams({ q: keyword, offset: '0' }));
          if (!stillCurrent() || seq !== searchSeq) return;
          searchRows = users;
          if (users.length) searchResults.replaceChildren(...searchRows.map(threadItem));
          else showSearchState('未找到相关用户');
        } catch (error) {
          if (!stillCurrent() || seq !== searchSeq) return;
          showSearchState(error.message || '搜索失败');
        }
      }
      searchInput.oninput = () => {
        clearTimeout(searchTimer);
        const keyword = searchInput.value.trim();
        if (!keyword) {
          searchSeq++;
          searchRows = [];
          searchResults.hidden = true;
          searchResults.replaceChildren();
          entries.hidden = false;
          return;
        }
        entries.hidden = true;
        searchResults.hidden = false;
        showSearchState('搜索中…');
        searchTimer = setTimeout(() => runSearch(keyword), 250);
      };
      const footer = node('div', 'mc-forward-footer');
      const count = node('span', 'mc-status');
      count.setAttribute('aria-live', 'polite');
      const review = button('转发', confirmForward, 'mc-primary');
      updateForwardControls = () => {
        count.textContent = '已选择 ' + selected.size + ' 人';
        review.disabled = selected.size === 0;
      };
      updateForwardControls();
      footer.append(count, review);
      list.append(footer);
    }

    function confirmForward() {
      if (!selected.size || !stillCurrent()) return;
      const recipients = [...selected];
      mcDialog('确认转发', (content, actions, dialogStatus, close) => {
        content.append(node('p', 'mc-dialog-text', '将视频转发给以下 ' + recipients.length + ' 位用户？'));
        const names = node('ul', 'mc-forward-recipients');
        names.append(...recipients.map(([, name]) => node('li', '', name)));
        content.append(names);
        const dialog = content.closest('dialog');
        const closeButton = dialog.querySelector('.mc-dialog-close');
        const cancel = button('取消', close, 'mc-dialog-cancel');
        const confirm = button('确认转发', async () => {
          if (confirm.disabled) return;
          if (!stillCurrent()) { close(); return; }
          confirm.disabled = cancel.disabled = closeButton.disabled = true;
          dialogStatus.textContent = '正在转发…';
          for (const [uid] of recipients) {
            try {
              await interaction('/videos/' + encodeURIComponent(videoToForward) + '/forward', 'POST', { value: uid });
              selected.delete(uid);
              failures.delete(uid);
              sent.add(uid);
            } catch (error) {
              failures.set(uid, error.message);
              rememberFailedMessage(uid, { kind: 'video', videoId: videoToForward, sentAt: new Date().toISOString() });
            }
          }
          close();
          if (!sent.size) {
            centerToast('转发失败');
            setTimeout(() => location.replace('/video/' + encodeURIComponent(videoToForward)), 1000);
            return;
          }
          if (selected.size) {
            centerToast('部分转发成功');
            setTimeout(() => { navigate(url('chat')); }, 1000);
            return;
          }
          navigate(url('chat'));
        }, 'mc-dialog-ok');
        dialog.addEventListener('cancel', event => { if (confirm.disabled) event.preventDefault(); });
        actions.append(cancel, confirm);
      });
    }

    function threadItem(row) {
      const prefs = readChatPrefs(row.uid);
      const item = videoToForward ? node('label') : threadLink(row.uid);
      item.className = 'mc-thread';
      if (prefs.pin) item.classList.add('is-pinned');
      if (row.uid === peer) item.setAttribute('aria-current', 'page');
      const words = node('div', 'mc-thread-copy');
      const name = row.name || '账号已注销';
      words.append(node('strong', '', name));
      const preview = row.type === 3 ? '撤回了一条消息' : ([row.preview || '', '[图片]', '[视频]'][row.type] || '');
      if (preview) words.append(node('small', '', preview));
      item.append(row.uid === 'community' ? communityAvatar() : avatar(row.uid), words);
      if (!videoToForward && Number(row.unread) > 0) item.append(node('span', 'mc-badge', unreadText(Number(row.unread))));
      if (videoToForward) {
        const checkbox = node('input', 'mc-forward-check');
        checkbox.type = 'checkbox';
        checkbox.setAttribute('aria-label', '转发给 ' + name);
        checkbox.checked = selected.has(row.uid);
        checkbox.disabled = sent.has(row.uid);
        checkbox.onchange = () => {
          if (checkbox.checked) selected.set(row.uid, name);
          else selected.delete(row.uid);
          updateForwardControls();
        };
        if (sent.has(row.uid)) words.append(node('small', '', '已转发'));
        if (failures.has(row.uid)) words.append(node('small', 'mc-forward-error', failures.get(row.uid)));
        if (typeof row.followed === 'boolean') words.append(node('small', 'mc-forward-follow' + (row.followed ? ' is-followed' : ''), row.followed ? '已关注' : '未关注'));
        item.prepend(checkbox);
        return item;
      }
      const wrapper = node('div', 'mc-thread-wrap');
      const remove = button('×', async event => {
        event.preventDefault();
        event.stopPropagation();
        remove.disabled = true;
        status.textContent = '';
        try {
          await inbox('/threads/' + encodeURIComponent(row.uid), 'DELETE');
          const index = threads.findIndex(existing => existing.uid === row.uid);
          if (index >= 0) threads.splice(index, 1);
          if (peer === row.uid) {
            window.history.pushState(null, '', url('chat'));
            syncRoute();
            renderCenter(true);
          } else {
            renderThreads();
            refreshUnread();
          }
        } catch (error) {
          status.textContent = error.message;
          remove.disabled = false;
        }
      }, 'mc-thread-delete');
      remove.setAttribute('aria-label', '删除聊天');
      remove.title = '删除聊天';
      wrapper.append(remove, item);
      return wrapper;
    }

    function renderThreads() {
      const scrollTop = entries.scrollTop;
      entries.replaceChildren();
      const displayed = [...threads];
      const pinnedRows = displayed.filter(row => readChatPrefs(row.uid).pin);
      const restRows = displayed.filter(row => !readChatPrefs(row.uid).pin);
      entries.append(...pinnedRows.map(threadItem));
      entries.append(...restRows.map(threadItem));
      if (!displayed.length) entries.append(empty(videoToForward ? '暂无可选择的会话' : '暂无最近会话'));
      if (moreThreads) entries.append(button('加载更多会话', async event => {
        event.currentTarget.disabled = true;
        try { await loadThreads(); }
        catch (error) { status.textContent = error.message; renderThreads(); }
      }, 'mc-load'));
      entries.scrollTop = scrollTop;
    }

    async function loadThreads(reset = false) {
      if (loadingThreads) return;
      loadingThreads = true;
      try {
        const nextOffset = reset ? 0 : offset;
        const result = await inbox('/threads?offset=' + nextOffset);
        if (!stillCurrent()) return;
        const systemRows = result.some(row => row.uid === 'community') ? 1 : 0;
        const rows = videoToForward ? result.filter(row => row.uid !== 'community') : result;
        if (reset) threads.length = 0;
        threads.push(...rows.filter(row => !threads.some(existing => existing.uid === row.uid)));
        offset = nextOffset + result.length - systemRows;
        moreThreads = result.length - systemRows === 50;
        renderThreads();
        refreshUnread();
      } finally {
        loadingThreads = false;
      }
    }

    if (videoToForward) {
      try { await loadThreads(); }
      catch (error) {
        if (stillCurrent()) {
          status.textContent = error.message;
          entries.append(button('重新加载会话', () => renderCenter(), 'mc-load'));
        }
      }
      return;
    }
    await loadThreads();
    if (!peer) {
      main.append(empty('快找小伙伴聊天吧 ( ゜- ゜)つロ', 'chat'));
      const timer = setInterval(() => {
        if (!stillCurrent()) return clearInterval(timer);
        if (!document.hidden && offset <= 50) loadThreads(true).catch(() => {});
      }, 8000);
      return;
    }

    if (peer === 'community') {
      const heading = node('div', 'mc-chat-title mc-community-head');
      heading.append(link(url('chat'), '会话列表', 'mc-chat-back'), node('span', 'mc-community-title', '权益中心'));
      const history = node('div', 'mc-history mc-community-history');
      const feed = node('div', 'mc-community-notices');
      history.append(feed);
      main.append(heading, history);
      let loaded = false;
      let signature = '';
      async function loadNotices() {
        const notices = await inbox('/community');
        if (!stillCurrent()) return;
        const next = notices.map(item => item.id + ':' + item.state).join(',');
        if (loaded && next === signature) return;
        loaded = true;
        signature = next;
        feed.replaceChildren(...notices.map(noticeCard));
        if (!notices.length) feed.append(empty('暂无权益通知', 'notice'));
        history.scrollTop = history.scrollHeight;
        refreshUnread();
      }
      function noticeCard(item) {
        const block = node('div', 'mc-community-item');
        block.append(node('time', 'mc-community-time', chatTime(item.sentAt)));
        if (item.type === 'audit' || item.type === 'moderation') {
          const card = node('article', 'mc-community-card mc-audit-card');
          card.append(node('h3', '', item.title), node('p', 'mc-audit-text', item.content));
          block.append(card);
          return block;
        }
        const card = node('article', 'mc-community-card');
        card.append(node('h3', '', '举报进展反馈'));
        const fields = node('dl', 'mc-community-fields');
        const entries = [['受理状态', item.state], ['举报对象', item.target], ['举报理由', item.reason]];
        if (item.result) entries.push(['受理结果', item.result]);
        for (const [label, value] of entries) {
          const row = node('div', 'mc-community-field');
          row.append(node('dt', '', label), node('dd', '', value));
          fields.append(row);
        }
        card.append(fields);
        const detail = link('/reports/' + encodeURIComponent(item.reportId), null, 'mc-community-detail');
        detail.append(node('span', '', '查看详情'), node('b', '', '›'));
        card.append(detail);
        block.append(card);
        return block;
      }
      try { await loadNotices(); } catch (error) { status.textContent = error.message; }
      requestAnimationFrame(() => { if (stillCurrent()) history.scrollTop = history.scrollHeight; });
      loadThreads(true).catch(() => {});
      const timer = setInterval(() => {
        if (!stillCurrent()) return clearInterval(timer);
        if (!document.hidden) loadNotices().catch(() => {});
      }, 8000);
      return;
    }

    const heading = node('div', 'mc-chat-title');
    const back = link(url('chat'), '会话列表', 'mc-chat-back');
    const nameLink = link('/space/' + encodeURIComponent(peer), '');
    heading.append(back, nameLink);

    const menuWrap = node('div', 'mc-chat-menu');
    const menuBtn = node('button', 'mc-menu-btn');
    menuBtn.type = 'button';
    menuBtn.setAttribute('aria-label', '更多设置');
    menuBtn.append(icon('dots'));
    const dropdown = node('div', 'mc-menu-dropdown');
    dropdown.hidden = true;
    let prefs = readChatPrefs(peer);
    let blocked = false;
    const pinItem = node('button', 'mc-menu-item');
    const blockItem = node('button', 'mc-menu-item');
    const reportItem = node('button', 'mc-menu-item', '举报该用户');
    const pushItem = node('button', 'mc-menu-item');
    function refreshMenuLabels() {
      pinItem.textContent = prefs.pin ? '取消置顶' : '置顶聊天';
      blockItem.textContent = blocked ? '移出黑名单' : '加入黑名单';
      pushItem.textContent = prefs.noPush ? '接收推送' : '不接收推送';
    }
    const toggle = (key, value) => {
      prefs = { ...prefs, [key]: value };
      writeChatPrefs(peer, prefs);
      refreshMenuLabels();
      renderThreads();
    };
    pinItem.onclick = () => toggle('pin', !prefs.pin);
    pushItem.onclick = () => {
      if (prefs.noPush) toggle('noPush', false);
      else mcConfirm('确认关闭内容推送吗？', '关闭后，你将不再收到该账号的内容推送，但通知类消息不受影响', () => toggle('noPush', true));
    };
    const setBlock = async enabled => {
      const result = await interaction('/authors/' + encodeURIComponent(peer) + '/relation/block', 'PUT', { enabled });
      blocked = result.blocked;
      refreshMenuLabels();
      if (blocked) {
        localStorage.removeItem('mc:chat:' + peer);
        navigate(url('chat'));
      }
    };
    blockItem.onclick = () => {
      if (blocked) setBlock(false).catch(error => { status.textContent = error.message; });
      else mcConfirm('加入黑名单', '加入黑名单后，将自动解除关注关系和对该用户的合集订阅关系，禁止该用户与我互动或查看我的空间', () => setBlock(true));
    };
    reportItem.onclick = () => reportAccount(peer, currentName);
    dropdown.append(pinItem, blockItem, reportItem, pushItem);
    dropdown.addEventListener('click', () => { dropdown.hidden = true; });
    menuBtn.onclick = event => { event.stopPropagation(); dropdown.hidden = !dropdown.hidden; };
    const closeMenu = event => {
      if (!menuWrap.isConnected) { document.removeEventListener('click', closeMenu); return; }
      if (!menuWrap.contains(event.target)) dropdown.hidden = true;
    };
    document.addEventListener('click', closeMenu);
    addEventListener('pagehide', () => document.removeEventListener('click', closeMenu), { once: true });
    menuWrap.append(menuBtn, dropdown);
    heading.append(menuWrap);
    refreshMenuLabels();
    interaction('/authors/' + encodeURIComponent(peer) + '/relation')
      .then(result => { blocked = result.blocked; refreshMenuLabels(); })
      .catch(() => {});
    const history = node('div', 'mc-history');
    history.addEventListener('scroll', closeMessageMenu, { passive: true });
    const older = button('加载更早消息', loadOlder, 'mc-load');
    const bubbles = node('div', 'mc-bubbles');
    const note = node('p', 'mc-chat-note');
    note.hidden = true;
    history.append(older, bubbles);
    const form = node('form', 'mc-composer');
    const toolbar = node('div', 'mc-compose-tools');
    const text = node('textarea');
    text.placeholder = '请输入消息内容';
    text.setAttribute('aria-label', '私信内容');
    const file = node('input');
    file.type = 'file';
    file.accept = 'image/png,image/jpeg,image/gif';
    file.hidden = true;
    const picture = button('', () => file.click(), 'mc-tool mc-icon-tool');
    picture.setAttribute('aria-label', '发送图片');
    picture.append(icon('image'));
    const faces = node('div', 'mc-emoji');
    faces.hidden = true;
    const emoji = button('', () => {
      faces.hidden = !faces.hidden;
      emoji.setAttribute('aria-expanded', String(!faces.hidden));
    }, 'mc-tool mc-icon-tool');
    emoji.setAttribute('aria-label', '表情');
    emoji.append(icon('emoji'));
    emoji.setAttribute('aria-expanded', 'false');
    for (const face of MESSAGE_EMOJI) {
      faces.append(button(face, () => {
        text.setRangeText(face, text.selectionStart, text.selectionEnd, 'end');
        faces.hidden = true;
        emoji.setAttribute('aria-expanded', 'false');
        updateComposer();
        text.focus();
      }, 'mc-tool'));
    }
    toolbar.append(picture, emoji, file, faces);
    const count = node('output', 'mc-count');
    const send = node('button', 'mc-primary', '发送');
    send.type = 'submit';
    const actions = node('div', 'mc-compose-actions');
    actions.append(count, send);
    form.append(toolbar, text, actions);
    main.append(heading, history, form);
    const toast = node('p', 'mc-toast');
    toast.hidden = true;
    main.append(toast);
    let toastTimer;
    function notice(message) {
      clearTimeout(toastTimer);
      toast.textContent = message;
      toast.hidden = false;
      toastTimer = setTimeout(() => { toast.hidden = true; }, 3000);
    }
    let issue = '';
    let canSend = true;
    let limited = false;
    const locked = () => !canSend && Boolean(issue);
    const failedMessages = readFailedMessages(peer);
    const failedPeer = peer;
    const failedKey = failedStorageKey(peer);
    const retryingMessages = new Set();
    let busy = false;
    let latestIds;
    let loadedPages = 1;
    let historyVersion = 0;
    let loadingOlder = false;
    let updatingMessage = false;
    let oldest;
    let hasMore;
    let polling = false;

    function recallRow(sentAt, mine = true) {
      const entry = node('div', 'mc-recall');
      entry.dataset.sentAt = sentAt;
      entry.append(node('time', '', chatTime(sentAt)), node('span', '', mine ? '你撤回了一条消息' : '对方撤回了一条消息'));
      return entry;
    }

    function dedupeTimes() {
      let last = '';
      for (const entry of bubbles.children) {
        if (!entry.matches('.mc-message,.mc-recall')) continue;
        const time = entry.querySelector(':scope > time');
        if (!time) continue;
        const key = time.textContent;
        time.hidden = key === last;
        if (!time.hidden) last = key;
      }
    }

    function updateNote() {
      note.textContent = issue || (limited ? '对方主动回复或关注你前，最多发送1条消息' : '');
      note.hidden = !note.textContent;
      if (!note.textContent) return;
      if (bubbles.firstElementChild !== note) bubbles.prepend(note);
    }

    function updateComposer() {
      const length = [...text.value].length;
      count.textContent = length + '/500';
      text.disabled = picture.disabled = emoji.disabled = Boolean(locked() || busy);
      send.disabled = Boolean(locked() || busy || length > 500 || !text.value.trim());
    }

    function videoCard(row) {
      const id = encodeURIComponent(row.videoId);
      const card = link('/video/' + id, '', 'mc-video');
      const cover = node('img', 'mc-video-cover');
      cover.alt = '';
      cover.loading = 'lazy';
      const play = node('span', 'mc-video-play');
      play.append(icon('video-play'));
      const author = node('div', 'mc-video-author');
      if (row.authorId) author.append(avatar(row.authorId));
      author.append(node('span', '', row.author || '未知UP主'));
      card.append(cover, play, author);
      attachCover(cover, '/api/videos/' + id + '/cover', '暂无封面');
      return card;
    }

    function bubble(row) {
      const mine = row.sender === currentAccount?.uid;
      if (row.type === 3) {
        const entry = recallRow(row.sentAt, mine);
        entry.dataset.messageId = row.id + 'r';
        entry.dataset.sentAt = row.sentAt;
        return entry;
      }
      const entry = node('div', mine ? 'mc-message mc-mine' : 'mc-message');
      const body = node('div', 'mc-message-body');
      if (row.type === 1) {
        const image = node('img', 'mc-image');
        image.src = '/api/message-center/images/' + row.id;
        image.alt = '私信图片';
        image.onerror = () => image.replaceWith(node('span', '', '图片无法加载'));
        image.onclick = () => zoomImage(image.src);
        body.append(image);
      } else if (row.type === 2) {
        if (row.videoId) body.append(videoCard(row));
        else body.textContent = '转发的视频已不可用';
      } else body.textContent = row.text;
      const menu = node('div', 'mc-msg-menu');
      menu.hidden = true;
      if (!mine) menu.append(button('举报', () => reportInteraction('message', row.id, () => loadLatest(true).catch(() => {})), 'mc-msg-action'));
      menu.append(button('转发', () => forwardMessage(row), 'mc-msg-action'));
      menu.append(button('删除', () => mcConfirm('提示', '消息删除后不再显示在聊天记录里，确认删除吗？', () => changeMessage(row.id, false), '确认'), 'mc-msg-action'));
      if (mine) menu.append(button('撤回', () => changeMessage(row.id, true), 'mc-msg-action'));
      body.append(menu);
      attachMessageMenu(body, menu, mine);
      const detail = node('div', 'mc-message-detail');
      entry.dataset.messageId = row.id;
      entry.dataset.sentAt = row.sentAt;
      detail.append(body);
      entry.append(node('time', '', chatTime(row.sentAt)), avatarLink(row.sender), detail);
      return entry;
    }

    function attachMessageMenu(body, menu, mine = true) {
      body.oncontextmenu = event => {
        event.preventDefault();
        closeMessageMenu();
        menu.hidden = false;
        openMenu = menu;
        const box = body.getBoundingClientRect();
        const below = box.bottom + menu.offsetHeight + 4 <= innerHeight;
        menu.style.top = Math.max(4, below ? box.bottom + 4 : box.top - menu.offsetHeight - 4) + 'px';
        menu.style.left = mine ? Math.min(box.left, innerWidth - menu.offsetWidth - 8) + 'px' : 'auto';
        menu.style.right = mine ? 'auto' : Math.min(innerWidth - box.right, innerWidth - menu.offsetWidth - 8) + 'px';
      };
    }

    function failedBubble(item) {
      const entry = node('div', 'mc-message mc-mine mc-message-failed');
      const detail = node('div', 'mc-message-detail mc-failed-detail');
      const mark = button('!', () => retryFailedMessage(item), 'mc-failed-mark');
      const retrying = retryingMessages.has(item);
      mark.disabled = retrying;
      mark.classList.toggle('is-retrying', retrying);
      mark.setAttribute('aria-label', retrying ? '正在重新发送' : '发送失败，点击重试');
      mark.title = retrying ? '正在重新发送' : '发送失败，点击重试';
      const body = node('div', 'mc-message-body');
      if (item.kind === 'video' && item.videoId) body.append(videoCard({ videoId: item.videoId }));
      else if (item.kind === 'image' && item.imageData) {
        const image = node('img', 'mc-image');
        image.src = item.imageData;
        image.alt = '未发送的图片';
        image.onclick = () => zoomImage(image.src);
        body.append(image);
      }
      else body.textContent = item.text || '[图片]';
      const menu = node('div', 'mc-msg-menu');
      menu.hidden = true;
      menu.append(button('删除', () => mcConfirm('提示', '消息删除后不再显示在聊天记录里，确认删除吗？', () => {
        if (retryingMessages.has(item)) return;
        removeFailedMessage(item);
        for (const row of [...bubbles.children]) {
          if (row.failedMessage === item) row.remove();
        }
        closeMessageMenu();
        dedupeTimes();
      }, '确认'), 'mc-msg-action'));
      body.append(menu);
      attachMessageMenu(body, menu);
      entry.failedMessage = item;
      detail.append(mark, body);
      entry.append(node('time', '', chatTime(item.sentAt)), avatarLink(currentAccount.uid), detail);
      return entry;
    }

    function removeFailedMessage(item) {
      const index = failedMessages.indexOf(item);
      if (index !== -1) failedMessages.splice(index, 1);
      writeFailedMessages(failedPeer, failedMessages, failedKey);
    }

    function refreshFailedMessage(item) {
      for (const entry of bubbles.children) {
        if (entry.failedMessage === item) entry.replaceWith(failedBubble(item));
      }
    }

    async function retryFailedMessage(item) {
      if (busy || retryingMessages.has(item) || !failedMessages.includes(item) || !stillCurrent()) return;
      busy = true;
      retryingMessages.add(item);
      closeMessageMenu();
      refreshFailedMessage(item);
      updateComposer();
      let sent = false;
      try {
        if (item.kind === 'video') {
          await interaction('/videos/' + encodeURIComponent(item.videoId) + '/forward', 'POST', { value: failedPeer });
        } else if (item.kind === 'image' || (item.text === '[图片]' && !item.literalText)) {
          if (!item.imageData) throw new Error('原图片未保留，请重新选择图片发送');
          const image = await (await fetch(item.imageData)).blob();
          await uploadImage(failedPeer, image, item.imageName || 'image.' + image.type.split('/')[1]);
        } else {
          await interaction('/authors/' + encodeURIComponent(failedPeer) + '/messages', 'POST', { value: item.text });
        }
        sent = true;
        removeFailedMessage(item);
        if (stillCurrent()) {
          for (const entry of [...bubbles.children]) {
            if (entry.failedMessage === item) entry.remove();
          }
          dedupeTimes();
        }
      } catch (error) {
        if (stillCurrent()) notice(error.message || '消息发送失败');
      } finally {
        retryingMessages.delete(item);
        busy = false;
        if (stillCurrent()) {
          refreshFailedMessage(item);
          updateComposer();
        }
      }
      if (sent && stillCurrent()) {
        await loadLatest(true).catch(() => notice('消息已发送，聊天记录刷新失败，请稍后重试'));
      }
    }

    async function loadOlder(event) {
      if (loadingOlder) return;
      loadingOlder = true;
      const version = ++historyVersion;
      event.currentTarget.disabled = true;
      try {
        const previousHeight = history.scrollHeight;
        const olderPage = await inbox(threadPath + '?before=' + oldest);
        if (!stillCurrent() || version !== historyVersion) return;
        const ordered = [...olderPage.messages].reverse();
        bubbles.prepend(...ordered.map(bubble));
        updateNote();
        dedupeTimes();
        loadedPages++;
        latestIds = Array.from(bubbles.children, entry => entry.dataset.messageId).filter(Boolean).reverse().join(',');
        oldest = ordered[0]?.id || oldest;
        hasMore = olderPage.hasMore;
        older.hidden = !hasMore;
        history.scrollTop += history.scrollHeight - previousHeight;
      } catch (error) { status.textContent = error.message; }
      finally { loadingOlder = false; older.disabled = false; }
    }

    async function loadLatest(force = false) {
      if (loadingOlder && !force) return;
      const version = ++historyVersion;
      const result = await inbox(threadPath);
      const messages = [...result.messages];
      let more = result.hasMore;
      for (let page = 1; page < loadedPages && more && messages.length; page++) {
        if (!stillCurrent() || version !== historyVersion) return;
        const olderPage = await inbox(threadPath + '?before=' + messages.at(-1).id);
        messages.push(...olderPage.messages);
        more = olderPage.hasMore;
      }
      if (!stillCurrent() || version !== historyVersion) return;
      currentName = result.name;
      nameLink.textContent = result.name;
      issue = result.issue;
      canSend = result.canSend;
      limited = Boolean(result.limited);
      updateComposer();
      const ids = messages.map(row => row.id + (row.type === 3 ? 'r' : '')).join(',');
      if (force || ids !== latestIds) {
        const currentTop = history.scrollTop;
        const showLatest = latestIds === undefined || ids.split(',')[0] !== latestIds.split(',')[0];
        const ordered = messages.reverse();
        const nodes = ordered.map(bubble);
        nodes.push(...failedMessages.map(item => failedBubble(item)));
        bubbles.replaceChildren(...nodes);
        dedupeTimes();
        oldest = ordered[0]?.id;
        hasMore = more;
        older.hidden = !hasMore;
        latestIds = ids;
        history.scrollTop = currentTop;
        if (showLatest) {
          history.scrollTop = history.scrollHeight;
          for (const image of bubbles.querySelectorAll('img')) {
            if (!image.complete) image.addEventListener('load', () => { history.scrollTop = history.scrollHeight; }, { once: true });
          }
        }
        await loadThreads(true);
      }
      updateNote();
    }

    async function changeMessage(id, recall) {
      if (updatingMessage || !stillCurrent()) return;
      updatingMessage = true;
      status.textContent = '';
      try {
        await inbox('/messages/' + encodeURIComponent(id) + (recall ? '/recall' : ''), 'DELETE');
        if (recall) notice('撤回成功');
        await loadLatest(true);
      } catch (error) {
        if (recall) notice(error.message);
        else status.textContent = error.message;
      } finally { updatingMessage = false; }
    }

    async function uploadImage(uid, image, name) {
      const data = new FormData();
      name ? data.append('image', image, name) : data.append('image', image);
      const token = (await authApi('csrf')).token;
      const response = await fetch('/api/interactions/authors/' + encodeURIComponent(uid) + '/messages/image', {
        method: 'POST', headers: { 'X-CSRF-Token': token }, body: data
      });
      if (!response.ok) throw Object.assign(new Error((await response.json().catch(() => ({}))).message || '发送图片失败'), { status: response.status });
    }

    async function forwardTo(uid, row) {
      if (row.type === 2) {
        if (!row.videoId) throw new Error('该视频已不可用，无法转发');
        await interaction('/videos/' + encodeURIComponent(row.videoId) + '/forward', 'POST', { value: uid });
      } else if (row.type === 1) {
        const source = await fetch('/api/message-center/images/' + encodeURIComponent(row.id));
        if (!source.ok) throw new Error('图片转发失败');
        const blob = await source.blob();
        await uploadImage(uid, blob, 'forward.' + (blob.type.split('/')[1] || 'png'));
      } else {
        await interaction('/authors/' + encodeURIComponent(uid) + '/messages', 'POST', { value: row.text });
      }
    }

    function forwardMessage(row) {
      mcDialog('转发给', async (content, actions, status, close) => {
        const friends = (await inbox('/threads?offset=0')).filter(friend => friend.uid !== 'community');
        const list = node('div', 'mc-forward-list');
        if (!friends.length) list.append(empty('暂无可转发的聊天'));
        for (const friend of friends) {
          const item = node('button', 'mc-forward-item');
          item.type = 'button';
          item.append(avatar(friend.uid), node('span', '', friend.name || '账号已注销'));
          item.onclick = async () => {
            item.disabled = true;
            try {
              await forwardTo(friend.uid, row);
              close();
              if (stillCurrent()) notice('转发成功');
            } catch (error) {
              status.textContent = error.message;
              item.disabled = false;
            }
          };
          list.append(item);
        }
        content.append(list);
        actions.append(button('取消', close, 'mc-dialog-cancel'));
      }, 'mc-dialog-forward');
    }

    async function sendMessage(action, sent, failedItem) {
      if (busy || locked() || !stillCurrent()) return;
      busy = true;
      status.textContent = '';
      updateComposer();
      try {
        try {
          await action();
        } catch (error) {
          const item = { ...failedItem, sentAt: new Date().toISOString() };
          failedMessages.push(item);
          writeFailedMessages(failedPeer, failedMessages, failedKey);
          if (!stillCurrent()) return;
          if (item.kind === 'text') { text.value = ''; updateComposer(); }
          bubbles.append(failedBubble(item));
          dedupeTimes();
          history.scrollTop = history.scrollHeight;
          if (error.status === 409 && error.message.includes('最多发送')) {
            notice('对方主动回复或关注你前，最多发送1条消息~');
            updateNote();
          } else {
            notice(error.message || '消息发送失败');
            await loadLatest().catch(() => {});
          }
          return;
        }
        if (!stillCurrent()) return;
        sent();
        await loadLatest(true).catch(() => notice('消息已发送，聊天记录刷新失败，请稍后重试'));
      } finally {
        busy = false;
        updateComposer();
      }
    }

    text.oninput = updateComposer;
    form.onsubmit = event => {
      event.preventDefault();
      if (send.disabled) return;
      const value = text.value;
      sendMessage(() => interaction('/authors/' + encodeURIComponent(peer) + '/messages', 'POST', { value }),
        () => { text.value = ''; }, { kind: 'text', text: value, literalText: true });
    };
    text.onkeydown = event => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        form.requestSubmit();
      }
    };
    file.onchange = async () => {
      const image = file.files[0];
      if (!image) return;
      file.value = '';
      if (image.size > 4 * 1024 * 1024) {
        status.textContent = '图片大小不能超过 4 MB';
        return;
      }
      try {
        const imageData = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error('图片读取失败，请重新选择'));
          reader.readAsDataURL(image);
        });
        await sendMessage(() => uploadImage(failedPeer, image), () => {},
          { kind: 'image', text: '[图片]', imageData, imageName: image.name });
      } catch (error) { if (stillCurrent()) notice(error.message); }
    };

    updateComposer();
    await loadLatest(true);
    requestAnimationFrame(() => { if (stillCurrent()) history.scrollTop = history.scrollHeight; });
    const timer = setInterval(async () => {
      if (!stillCurrent()) return clearInterval(timer);
      if (document.hidden || busy || polling) return;
      polling = true;
      try { await loadLatest(); } catch {} finally { polling = false; }
    }, 8000);
  }

  async function notifications(section, status, stillCurrent) {
    const category = tab;
    section.classList.add('mc-notification-content');
    const list = node('div', category === 'system' ? 'mc-system-list' : 'mc-event-list');
    const groups = category === 'likes' ? {
      latest: { header: node('div', 'mc-event-section', '最新'), box: node('div', 'mc-event-group') },
      older: { header: node('div', 'mc-event-section', '累计'), box: node('div', 'mc-event-group') }
    } : null;
    const pruneGroups = () => {
      if (!groups) return;
      for (const group of Object.values(groups)) {
        if (group.box.isConnected && !group.box.childElementCount) {
          group.header.remove();
          group.box.remove();
        }
      }
    };
    const loadingNote = node('p', 'mc-auto-load', '正在加载…');
    loadingNote.setAttribute('role', 'status');
    loadingNote.hidden = true;
    let offset = 0;
    let loading = false;
    let hasMore = true;
    section.append(list, loadingNote);
    const loadNearBottom = () => {
      if (section.isConnected && section.scrollHeight - section.scrollTop - section.clientHeight < 160) loadNext();
    };
    section.addEventListener('scroll', loadNearBottom, { passive: true });

    function eventRow(event) {
      const item = node('article', category === 'system' ? 'mc-system' : 'mc-event');
      const heading = node('div', 'mc-event-heading');
      if (category === 'system') {
        heading.append(node('strong', '', '系统通知'), node('time', '', chatTime(event.sentAt)));
        item.append(heading, node('p', 'mc-event-body', event.body));
        return item;
      }
      const profile = link('/space/' + event.actor,
        (event.name || '账号已注销') + (category === 'likes' && event.likers > 1 ? '等' + event.likers + '人' : ''));
      const actor = link('/space/' + event.actor);
      actor.setAttribute('aria-label', event.name || '账号已注销');
      actor.append(avatar(event.actor));
      const body = node('div', 'mc-event-main');
      const kind = { video: '视频', danmaku: '弹幕', comment: '评论', reply: '回复' };
      const desc = category === 'likes' ? '赞了我的' + kind[event.kind] :
        category === 'mentions' ? '在' + kind[event.kind] + '中提到了我' : '回复了我的评论';
      heading.append(profile, node('span', '', desc));
      body.append(heading);
      if (event.body) body.append(node('p', 'mc-event-body', event.body));
      const actions = node('div', 'mc-event-actions');
      actions.append(node('time', '', chatTime(event.sentAt)));
      body.append(actions);
      if (category !== 'likes') {
        const reply = button('回复', () => { form.hidden = !form.hidden; if (!form.hidden) input.focus(); }, 'mc-text-button');
        const form = node('form', 'mc-inline-reply');
        form.hidden = true;
        const input = node('textarea');
        input.required = true;
        input.maxLength = 1000;
        input.setAttribute('aria-label', '回复内容');
        const submit = node('button', 'mc-primary', '发送回复');
        form.append(input, submit);
        form.onsubmit = async action => {
          action.preventDefault();
          if (submit.disabled) return;
          submit.disabled = true;
          try {
            await interaction('/replies/' + event.kind + '/' + event.target, 'POST', { value: input.value });
            input.value = '';
            form.hidden = true;
            status.textContent = '回复已发送';
          } catch (error) { status.textContent = error.message; }
          finally { submit.disabled = false; }
        };
        const like = button(event.liked ? '已点赞' : '点赞', async () => {
          like.disabled = true;
          try {
            const result = await interaction('/likes/' + event.kind + '/' + event.target, 'PUT', { enabled: !event.liked });
            event.liked = result.enabled;
            like.textContent = event.liked ? '已点赞' : '点赞';
            pressInteraction(like, event.liked);
          } catch (error) { status.textContent = error.message; }
          finally { like.disabled = false; }
        }, 'mc-text-button');
        pressInteraction(like, event.liked);
        actions.append(reply, like);
        body.append(form);
      }
      if (category === 'likes' || category === 'replies') {
        const remove = button('删除该通知', async () => {
          remove.disabled = true;
          status.textContent = '';
          try {
            await inbox('/events/' + category + '/' + encodeURIComponent(event.id), 'DELETE');
            item.remove();
            pruneGroups();
            refreshUnread();
          } catch (error) {
            status.textContent = error.message;
            remove.disabled = false;
          }
        }, 'mc-text-button mc-event-delete');
        actions.append(remove);
      }
      if (category === 'likes') {
        const mute = button('不再通知', () => {
          mcConfirm('提示', '确定以后不再接收这条' + (kind[event.kind] || '内容') + '的点赞通知吗？', async () => {
            await inbox('/events/likes/' + encodeURIComponent(event.id) + '/mute', 'POST', {});
            item.remove();
            pruneGroups();
            if (!list.querySelector('.mc-event')) list.append(empty('暂无' + tabs[category], 'notice'));
            refreshUnread();
            centerToast('以后将不再接受该通知');
          }, '确认');
        }, 'mc-text-button mc-event-delete');
        actions.append(mute);
      }
      const destination = new URL('/video/' + event.video, location.origin);
      if (['comment', 'reply'].includes(event.contextKind) && event.contextTarget) {
        destination.searchParams.set(event.contextKind, event.contextTarget);
      }
      item.append(actor, body, link(destination.pathname + destination.search, event.context || '查看原内容', 'mc-context'));
      return item;
    }

    async function loadNext() {
      if (loading || !hasMore || !stillCurrent()) return;
      loading = true;
      loadingNote.hidden = false;
      try {
        const events = await inbox('/events/' + category + '?offset=' + offset);
        if (!stillCurrent()) return;
        offset += events.length;
        if (groups) {
          const cutoff = Date.now() - 30 * 86400000;
          for (const event of events) {
            const group = Date.parse(event.sentAt) >= cutoff ? groups.latest : groups.older;
            if (!group.box.isConnected) list.append(group.header, group.box);
            group.box.append(eventRow(event));
          }
        } else {
          list.append(...events.map(eventRow));
        }
        if (!offset) list.append(empty('暂无' + tabs[category], 'notice'));
        hasMore = events.length === 40;
        status.textContent = '';
        if (hasMore) requestAnimationFrame(loadNearBottom);
      } catch (error) { if (stillCurrent()) status.textContent = error.message; }
      finally { loading = false; loadingNote.hidden = true; }
    }
    await loadNext();
    if (stillCurrent() && !status.textContent) {
      inbox('/events/' + category + '/read', 'POST', {}).then(refreshUnread).catch(() => {});
    }
  }

  let loginVersion = 0;
  async function renderCenter(smooth = false) {
    if (path !== '/messages') return;
    const version = ++loginVersion;
    const stillCurrent = () => version === loginVersion;
    const currentFrame = root.querySelector('.mc-chat');
    const threadScroll = currentFrame?.querySelector('.mc-thread-list')?.scrollTop || 0;
    const replaceFrame = nextFrame => {
      const nextThreads = nextFrame.querySelector('.mc-thread-list');
      const nextHistory = nextFrame.querySelector('.mc-history');
      currentFrame.replaceWith(nextFrame);
      if (nextThreads) nextThreads.scrollTop = threadScroll;
      if (nextHistory) requestAnimationFrame(() => { nextHistory.scrollTop = nextHistory.scrollHeight; });
    };
    if (smooth && tab === 'chat' && !forwardVideo && currentAccount && currentFrame && !currentFrame.classList.contains('mc-forward')) {
      const status = root.querySelector('.mc-status');
      status.textContent = '';
      const section = node('div');
      currentFrame.setAttribute('aria-busy', 'true');
      try {
        await chat(section, status, stillCurrent);
        if (stillCurrent()) replaceFrame(section.querySelector('.mc-chat'));
      } catch (error) {
        if (stillCurrent()) {
          status.textContent = error.message;
          const nextFrame = section.querySelector('.mc-chat');
          if (nextFrame) {
            const conversation = nextFrame.querySelector('.mc-conversation');
            const failure = empty('消息加载失败，请重试');
            failure.append(button('重试', () => renderCenter(true), 'mc-primary mc-retry'));
            conversation.replaceChildren(failure);
            replaceFrame(nextFrame);
          }
        }
      } finally {
        if (stillCurrent()) root.querySelector('.mc-chat')?.removeAttribute('aria-busy');
      }
      return;
    }
    const aside = node('nav', 'mc-sidebar');
    aside.setAttribute('aria-label', '消息类型');
    const brand = node('div', 'mc-brand');
    brand.append(icon('plane'), node('span', '', '消息中心'));
    aside.append(brand);
    for (const key of unreadKeys) delete sidebarBadges[key];
    for (const [key, label] of Object.entries(tabs)) {
      const item = link(url(key), label);
      if (key === tab) item.setAttribute('aria-current', 'page');
      const badge = node('span', 'mc-badge');
      badge.hidden = true;
      item.append(badge);
      sidebarBadges[key] = badge;
      aside.append(item);
    }
    paintUnread();
    const panel = node('div', 'mc-panel');
    const header = node('div', 'mc-header');
    const status = node('p', 'mc-status');
    status.setAttribute('role', 'status');
    header.append(node('h1', '', forwardVideo ? '选择转发对象' : tabs[tab]), status);
    let forwardResult = '';
    try {
      forwardResult = sessionStorage.getItem('mc-forward-result') || '';
      sessionStorage.removeItem('mc-forward-result');
    } catch {}
    if (forwardResult) {
      status.textContent = forwardResult;
      setTimeout(() => { if (status.textContent === forwardResult) status.textContent = ''; }, 4000);
    }
    const section = node('div', 'mc-content');
    panel.append(header, section);
    root.replaceChildren(aside, panel);
    if (!currentAccount) {
      const signedOut = empty('登录后查看你的消息', 'notice');
      signedOut.append(button('登录', event => openLogin(event.currentTarget), 'mc-primary'));
      section.append(signedOut);
      return;
    }
    try {
      if (tab === 'chat') await chat(section, status, stillCurrent);
      else await notifications(section, status, stillCurrent);
    } catch (error) { status.textContent = error.message; }
  }

  document.addEventListener('click', event => {
    if (path !== '/messages') return;
    const anchor = event.target.closest?.('a[href]');
    if (!anchor || anchor.target === '_blank' || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const target = new URL(anchor.href, location.href);
    if (target.origin !== location.origin || target.pathname !== '/messages') return;
    event.preventDefault();
    navigate(target.href);
  });
  window.addEventListener('popstate', () => {
    syncRoute();
    renderCenter(true);
  });
  window.addEventListener('accountchange', () => { refreshUnread(); renderCenter(); });
  refreshUnread();
  setInterval(() => { if (!document.hidden) refreshUnread(); }, 15000);
  if (path === '/messages') renderCenter();
})();

