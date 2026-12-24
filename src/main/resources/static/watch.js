function parseUploadsPlaylist(playlist) {
  const match = /^uploads-(\d+)-(latest|popular|favorites)$/.exec(playlist || '');
  return match ? { authorId: match[1], sort: match[2] } : null;
}

async function loadUploadsPlaylist({ authorId, sort }) {
  const items = [];
  const query = new URLSearchParams({ authorId, sort, size: 40 });
  for (let page = 0; ; page++) {
    query.set('page', page);
    const result = await api('/videos?' + query);
    items.push(...result.items);
    if (!result.hasMore) return items;
  }
}

async function loadWatchPage() {
  const player = el('player'), shell = el('player-shell');
  let id = path.split('/')[2];
  let videoRevision = 0, switching = false, disposeInteractions, stopPresence;
  let linkedDanmaku = null;
  let playlist = new URLSearchParams(location.search).get('playlist');
  const legacyFolder = new URLSearchParams(location.search).get('fav');
  if (!playlist && /^\d+$/.test(legacyFolder || '')) playlist = 'folder-' + legacyFolder;
  const parseFolderPlaylist = value => {
    const own = /^folder-(\d+)$/.exec(value || '');
    if (own) return { folder: own[1], owner: null };
    const published = /^public-folder-(\d+)-(\d+)$/.exec(value || '');
    return published ? { owner: published[1], folder: published[2] } : null;
  };
  let folderPlaylist = parseFolderPlaylist(playlist);
  let uploadsPlaylist = parseUploadsPlaylist(playlist);
  let activePlaylist = '';
  const playbackUrl = video => '/video/' + encodeURIComponent(video.id)
    + (activePlaylist ? '?playlist=' + encodeURIComponent(activePlaylist) : '');
  const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
  const save = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };
  // Each visit gets its own trial budget; previous visits never lock this one.
  let watched = 0;
  let signedIn = typeof currentAccount !== 'undefined' && Boolean(currentAccount);
  // Account lookup may finish before the player subscribes to accountchange.
  el('trial-tip').hidden = signedIn || typeof accountResolved === 'undefined' || !accountResolved;
  let viewerId = signedIn ? currentAccount.uid : null;
  let viewerName = signedIn ? currentAccount.name : '';
  let videoAuthor, collectionOwner;
  let reportedDanmaku = new Set(), reportFeedbackTimer;
  let justBlockedRow;
  const ownsDanmaku = row => viewerId != null && String(row.userId) === String(viewerId);
  const fixedDanmakuSeconds = 5;
  const trialExpired = () => !signedIn && watched >= 30;
  let danmaku = [], enabled = true, lastTick = performance.now(), lastVideoTime = 0, nextVideo = null, noticeTimer;
  let historyDate = '', historicalRows = null;
  const shown = new Set(), withdrawn = new Set(), pendingWithdrawals = new Set();
  let danmakuCountLabel;
  const seek = el('seek'), seekBar = el('seek-bar');
  const seekPreview = el('seek-preview'), seekPreviewTime = el('seek-preview-time');
  const seekPreviewFrame = el('seek-preview-frame');
  const rates = [2, 1.5, 1.25, 1, 0.75, 0.5];
  function syncRate() {
    if (!signedIn && player.playbackRate !== 1) player.playbackRate = 1;
    const rate = player.playbackRate || 1;
    el('speed-options').hidden = !signedIn;
    el('speed-login').hidden = signedIn;
    const label = Number.isInteger(rate) ? rate.toFixed(1) : String(rate);
    el('playback-rate').textContent = rate === 1 ? '倍速' : label + 'x';
    for (const option of rates) el('rate-' + option).setAttribute('aria-pressed', String(option === rate));
  }
  syncRate();
  for (const rate of rates) el('rate-' + rate).onclick = () => {
    if (signedIn) player.playbackRate = rate;
  };
  player.addEventListener('ratechange', syncRate);
  const updateHeatmap = setupWatchHeatmap(player, { read, save, rows: () => danmaku });
  let seekValue = Number(seek.value);
  let previewTarget = null, seekHovered = false;
  const overlay = el('danmaku-overlay');
  const tracks = setupDanmakuTracks(overlay);
  const clock = (value) => duration(Math.floor(Number.isFinite(value) ? value : 0));
  const playTime = el('play-time'), timeInput = el('play-time-input');
  function editTime() {
    if (!Number.isFinite(player.duration) || player.duration <= 0) return;
    timeInput.value = clock(player.currentTime);
    timeInput.hidden = false;
    timeInput.focus();
    timeInput.setSelectionRange(timeInput.value.lastIndexOf(':') + 1, timeInput.value.length);
  }
  playTime.addEventListener('dblclick', editTime);
  playTime.addEventListener('keydown', event => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    event.stopPropagation();
    editTime();
  });
  timeInput.addEventListener('blur', () => { timeInput.hidden = true; });
  timeInput.addEventListener('keydown', event => {
    event.stopPropagation();
    if (event.isComposing || !['Enter', 'Escape'].includes(event.key)) return;
    event.preventDefault();
    if (event.key === 'Enter') {
      const value = timeInput.value.trim().replaceAll('：', ':');
      if (!/^\d+(?::\d{1,2}){0,2}$/.test(value)) {
        notice('请输入秒数或时间，例如 90 或 01:30');
        timeInput.select();
        return;
      }
      const seconds = value.split(':').reduce((total, part) => total * 60 + Number(part), 0);
      if (Number.isFinite(player.duration)) player.currentTime = Math.min(seconds, player.duration);
    }
    timeInput.hidden = true;
    playTime.focus();
  });
  function updateSeek(value, time, total = player.duration) {
    seekValue = value;
    seekBar.style.setProperty('--seek-progress', value + '%');
    seek.setAttribute('aria-valuetext', clock(time) + ' / ' + clock(total));
  }
  function resetTimeline() {
    seekHovered = false;
    finishSeek();
    if (seekPreviewFrame.src) {
      seekPreviewFrame.removeAttribute('src');
      seekPreviewFrame.load();
    }
    seekBar.style.setProperty('--seek-hover', '0%');
    seek.value = '0';
    updateSeek(0, 0, 0);
    timeInput.hidden = true;
    playTime.textContent = clock(0) + ' / ' + clock(0);
  }
  function finishSeek() {
    delete seekBar.dataset.scrubbing;
    delete seekBar.dataset.direction;
    previewTarget = null;
    seekPreviewFrame.hidden = true;
    seekPreview.hidden = !seekHovered;
  }
  seek.addEventListener('pointerdown', event => {
    if (event.button === 0) seekBar.dataset.scrubbing = 'true';
  });
  seek.addEventListener('pointermove', event => {
    if (event.pointerType === 'touch' || !Number.isFinite(player.duration) || player.duration <= 0) return;
    seekHovered = true;
    if (seekBar.dataset.scrubbing) return;
    const track = seek.getBoundingClientRect();
    if (!track.width) return;
    const ratio = Math.max(0, Math.min(1, (event.clientX - track.left) / track.width));
    seekBar.style.setProperty('--seek-hover', ratio * 100 + '%');
    seekPreviewTime.textContent = clock(ratio * player.duration);
    seekPreview.hidden = false;
  });
  seek.addEventListener('pointerleave', () => {
    seekHovered = false;
    if (!seekBar.dataset.scrubbing) seekPreview.hidden = true;
  });
  function updatePreviewFrame() {
    if (previewTarget === null || seekPreviewFrame.readyState < 1 || !Number.isFinite(seekPreviewFrame.duration)
        || seekPreviewFrame.seeking || seekPreviewFrame.error) return;
    const time = Math.min(previewTarget, Math.max(0, seekPreviewFrame.duration - 0.05));
    if (Math.abs(seekPreviewFrame.currentTime - time) > 0.04) {
      seekPreviewFrame.currentTime = time;
    } else if (seekPreviewFrame.readyState >= 2) {
      seekPreviewFrame.hidden = false;
    }
  }
  for (const event of ['loadedmetadata', 'loadeddata', 'seeked']) seekPreviewFrame.addEventListener(event, updatePreviewFrame);
  seekPreviewFrame.addEventListener('error', () => { seekPreviewFrame.hidden = true; });
  window.addEventListener('pointerup', finishSeek);
  window.addEventListener('pointercancel', finishSeek);
  seek.addEventListener('keyup', finishSeek);
  seek.addEventListener('blur', finishSeek);
  const notice = (message, compact = false) => {
    const status = el('control-notice');
    status.classList.toggle('control-notice-compact', compact);
    status.textContent = message;
    status.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { status.hidden = true; }, 2500);
  };
  let activeDanmaku = null, activeLine = null, actionTimer;
  const shieldMenu = el('danmaku-shield-menu');
  const shieldButton = el('danmaku-shield-single');
  shieldMenu.hidden = true;
  function hideDanmakuActions() {
    clearTimeout(actionTimer);
    el('danmaku-actions').hidden = true;
    shieldMenu.hidden = true;
    if (activeLine) activeLine.style.animationPlayState = '';
    shell.classList.remove('inspecting-danmaku');
    activeDanmaku = null; activeLine = null;
  }
  function showDanmakuActions(d, line) {
    if (!shieldMenu.hidden) return;
    clearTimeout(actionTimer);
    if (activeLine && activeLine !== line) activeLine.style.animationPlayState = '';
    activeDanmaku = d; activeLine = line; line.style.animationPlayState = 'paused';
    const own = ownsDanmaku(d);
    el('dm-action-report').hidden = own;
    el('dm-action-withdraw').hidden = !own;
    shell.classList.add('inspecting-danmaku');
    const rect = line.getBoundingClientRect(), frame = shell.getBoundingClientRect();
    const toolbar = el('danmaku-actions'); toolbar.hidden = false;
    const likeButton = el('dm-action-like'), likeCount = el('dm-like-count');
    const renderLikes = count => {
      likeCount.textContent = count > 0 ? String(count) : '';
      likeCount.hidden = !(count > 0);
    };
    likeButton.setAttribute('aria-pressed', 'false');
    renderLikes(d.likes);
    if (typeof bindLike === 'function') {
      bindLike(likeButton, 'danmaku', d.id, count => {
        d.likes = count;
        renderLikes(count);
      });
    }
    const width = toolbar.offsetWidth || 150, height = toolbar.offsetHeight || 44;
    const left = Math.max(8, Math.min(rect.left - frame.left + rect.width / 2 - width / 2, frame.width - width - 8));
    const top = Math.max(8, Math.min(rect.bottom - frame.top + 10, frame.height - height - 8));
    toolbar.setAttribute('style', 'left:' + left + 'px;top:' + top + 'px');
  }
  function delayHideActions() {
    if (!shieldMenu.hidden) return;
    clearTimeout(actionTimer);
    actionTimer = setTimeout(hideDanmakuActions, 220);
  }
  function openDanmakuShieldMenu(event, d, line) {
    event.preventDefault();
    hideDanmakuActions();
    activeDanmaku = d;
    activeLine = line;
    line.style.animationPlayState = 'paused';
    shell.classList.add('inspecting-danmaku');
    el('danmaku-shield-text').textContent = d.content;
    shieldMenu.hidden = false;
    const frame = shell.getBoundingClientRect(), rect = line.getBoundingClientRect();
    const keyboard = event.clientX === 0 && event.clientY === 0;
    const left = Math.max(6, Math.min((keyboard ? rect.left : event.clientX) - frame.left + 4,
      frame.width - shieldMenu.offsetWidth - 6));
    const top = Math.max(6, Math.min((keyboard ? rect.bottom : event.clientY) - frame.top + 4,
      frame.height - shieldMenu.offsetHeight - 6));
    shieldMenu.style.left = left + 'px';
    shieldMenu.style.top = top + 'px';
    if (keyboard) shieldButton.focus({ preventScroll: true });
  }
  shieldButton.onclick = () => {
    if (shieldMenu.hidden || !activeDanmaku) return;
    watchSidebar.blockSender(activeDanmaku.userId);
  };
  document.addEventListener('pointerdown', event => {
    if (!shieldMenu.hidden && !shieldMenu.contains(event.target)) hideDanmakuActions();
  });
  function clearOnscreenDanmaku() {
    hideDanmakuActions();
    tracks.clear();
  }
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => {
      hideDanmakuActions();
      tracks.resize();
    }).observe(overlay);
  }
  el('danmaku-actions').addEventListener('mouseenter', () => clearTimeout(actionTimer));
  el('danmaku-actions').addEventListener('mouseleave', delayHideActions);
  el('danmaku-actions').addEventListener('focusin', () => clearTimeout(actionTimer));
  el('danmaku-actions').addEventListener('focusout', delayHideActions);
  el('dm-action-like').onclick = () => { if (activeDanmaku) openLogin(el('dm-action-like')); };
  el('dm-action-report').onclick = () => {
    if (!activeDanmaku || ownsDanmaku(activeDanmaku)) return;
    if (!signedIn || typeof danmakuReportInteraction !== 'function') return openLogin(el('dm-action-report'));
    const target = activeDanmaku;
    hideDanmakuActions();
    reportDanmaku(shell, target);
  };
  const withdrawButton = el('dm-action-withdraw');
  withdrawButton.onclick = () => withdrawDanmaku(activeDanmaku, withdrawButton);
  function removeDanmakuFromPlayer(ids) {
    for (const target of ids) {
      withdrawn.add(target);
      shown.delete(target);
    }
    danmaku = danmaku.filter(row => !ids.has(row.id));
    if (activeDanmaku && ids.has(activeDanmaku.id)) hideDanmakuActions();
    for (const line of Array.from(overlay.children)) {
      if (ids.has(line.dataset.danmakuId)) tracks.remove(line);
    }
    if (danmakuCountLabel) danmakuCountLabel.textContent = shortCount(danmaku.length);
    updateHeatmap();
    renderDanmaku();
  }
  async function withdrawDanmaku(row, button) {
    if (!row || !ownsDanmaku(row) || pendingWithdrawals.has(row.id) || withdrawn.has(row.id)) return;
    const target = row.id, revision = videoRevision;
    pendingWithdrawals.add(target);
    button.disabled = true;
    try {
      await interaction('/danmaku/' + encodeURIComponent(target), 'DELETE');
      if (revision !== videoRevision) return;
      removeDanmakuFromPlayer(new Set([target]));
      notice('撤回成功', true);
    } catch (error) {
      notice(error.message);
    } finally {
      pendingWithdrawals.delete(target);
      button.disabled = false;
    }
  }
  el('dm-action-copy').onclick = () => activeDanmaku && copyDanmaku(activeDanmaku.content);
  async function copyDanmaku(content) {
    try { await navigator.clipboard.writeText(content); notice('弹幕已复制', true); }
    catch { notice('复制失败，请检查浏览器剪贴板权限'); }
  }
  function showDanmakuTip(tip, anchor, message) {
    const rect = anchor.getBoundingClientRect();
    tip.textContent = message;
    tip.hidden = false;
    const edge = tip.offsetWidth / 2 + 4;
    tip.setAttribute('style', 'left:' + Math.max(edge, Math.min(rect.left + rect.width / 2, document.documentElement.clientWidth - edge)) + 'px;top:' + (rect.top - 6) + 'px');
  }
  function bindDanmakuTip(button, label) {
    button.type = 'button';
    const tip = el('sender-tooltip');
    const show = () => {
      const message = label();
      button.setAttribute('aria-label', message);
      showDanmakuTip(tip, button, message);
    };
    const hide = () => { tip.hidden = true; };
    button.addEventListener('mouseenter', show);
    button.addEventListener('focus', show);
    button.addEventListener('mouseleave', hide);
    button.addEventListener('blur', hide);
  }
  function reportDanmaku(container, target, button) {
    const uid = viewerId, revision = videoRevision;
    const complete = (message, shield) => {
      if (viewerId !== uid || revision !== videoRevision) return;
      reportedDanmaku.add(String(target.id));
      if (button) {
        el('sender-tooltip').hidden = true;
        button.setAttribute('aria-label', '举报该弹幕的发送者');
      }
      const feedback = el('danmaku-report-feedback');
      feedback.textContent = message;
      feedback.hidden = false;
      clearTimeout(reportFeedbackTimer);
      reportFeedbackTimer = setTimeout(() => { feedback.hidden = true; }, 2000);
      if (shield) watchSidebar.shieldDanmaku(target);
    };
    if (reportedDanmaku.has(String(target.id))) complete('已举报', false);
    else danmakuReportInteraction(container, target, complete, Boolean(button));
  }
  function syncSubscriptionButton() {
    el('video-subscribe').hidden = ['folder', 'uploads'].includes(el('video-collection').dataset.queue) || (viewerId != null
      && [videoAuthor, collectionOwner].some(owner => owner != null && String(owner) === String(viewerId)));
  }
  async function loadReportedDanmaku() {
    if (!signedIn || typeof interaction !== 'function') return;
    const reports = reportedDanmaku;
    try {
      const ids = await interaction('/videos/' + encodeURIComponent(id) + '/danmaku/reports');
      for (const reported of ids) reports.add(String(reported));
    } catch { /* The submission endpoint still checks for duplicates. */ }
  }
  function gate(prompt = true) {
    hideDanmakuActions(); player.pause(); el('trial-ended').hidden = false; el('trial-tip').hidden = true;
    if (prompt && !el('login-dialog').open) openLogin(el('play-toggle'));
  }
  window.addEventListener('accountchange', (event) => {
    if (viewerId !== (event.detail?.uid ?? null)) {
      reportedDanmaku = new Set();
      el('danmaku-report-feedback').hidden = true;
      for (const dialog of document.querySelectorAll?.('.danmaku-report[open]') || []) dialog.close();
    }
    signedIn = Boolean(event.detail);
    viewerId = event.detail?.uid ?? null;
    bindCreator(id,videoAuthor,viewerId);
    if (videoAuthor && typeof setupCreatorTools === 'function') reloadDanmaku();
    watchSidebar.accountChanged();
    viewerName = event.detail?.name ?? '';
    if (!signedIn) {
      watchSidebar.leaveOwnView();
      resetDanmakuHistory();
    }
    loadReportedDanmaku();
    syncSubscriptionButton();
    hideDanmakuActions();
    for (const line of overlay.children) line.classList.toggle('own-danmaku', ownsDanmaku(line.dataset));
    renderDanmaku();
    syncRate();
    if (signedIn) {
      el('trial-tip').hidden = true;
      el('trial-ended').hidden = true;
    } else if (trialExpired()) {
      gate(false);
    } else {
      lastTick = performance.now();
      lastVideoTime = player.currentTime;
      el('trial-tip').hidden = false;
    }
  });
  async function play() {
    if (trialExpired()) return gate();
    if (!player.paused) return player.pause();
    try { await player.play(); } catch (error) { if (error.name !== 'AbortError') notice('请点击播放；若无法播放，请检查视频文件'); }
  }
  el('play-toggle').onclick = play; el('big-play').onclick = play; el('mini-play-toggle').onclick = play; player.onclick = play;
  const hideTrialTip = () => { el('trial-tip').hidden = true; };
  const resumeTip = el('resume-tip'), receipt = el('report-receipt');
  resumeTip.hidden = receipt.hidden = true;
  let resumeTimer, resumeAfterReport = false;
  function hideResume() {
    clearTimeout(resumeTimer);
    resumeTip.hidden = true;
  }
  function showResume(position) {
    hideResume();
    if (!receipt.hidden) return;
    el('resume-position').textContent = '已为您定位至' + clock(position);
    resumeTip.hidden = false;
    resumeTimer = setTimeout(hideResume, 6000);
  }
  el('resume-close').onclick = hideResume;
  el('resume-restart').onclick = () => {
    hideResume();
    player.currentTime = 0;
    player.play().catch(() => {});
  };
  function showReportReceipt() {
    if (!receipt.hidden) return;
    resumeAfterReport = !player.paused;
    player.pause();
    hideResume();
    hideDanmakuActions();
    receipt.hidden = false;
    el('report-show-video').focus({ preventScroll: true });
  }
  el('report-show-video').onclick = () => {
    receipt.hidden = true;
    if (resumeAfterReport) player.play().catch(() => {});
  };
  el('report-next-video').onclick = () => {
    const adjacent = adjacentVideo(1);
    const target = adjacent && String(adjacent.id) !== id ? adjacent : nextVideo;
    if (!target || String(target.id) === id) {
      el('report-next-video').textContent = '暂无下一条视频';
      return;
    }
    receipt.hidden = true;
    playQueueVideo(target);
  };
  window.addEventListener('accountchange', hideResume);
  player.addEventListener('ended', hideResume);
  el('close-trial').onclick = hideTrialTip;
  el('trial-start').onclick = () => {
    hideTrialTip();
    if (player.paused || trialExpired()) return play();
  };
  player.addEventListener('play', () => { if (!receipt.hidden) return player.pause(); if (trialExpired()) return gate(); lastTick = performance.now(); shell.dataset.playing = 'true'; el('play-toggle').dataset.playing = 'true'; el('big-play').hidden = true; shell.classList.remove('paused-danmaku'); });
  player.addEventListener('pause', () => { shell.dataset.playing = 'false'; el('play-toggle').dataset.playing = 'false'; el('big-play').hidden = false; shell.classList.add('paused-danmaku'); });
  // Count elapsed playing time, never the timeline position or the seek distance.
  const countTrial = () => {
    const now = performance.now(), elapsed = (now - lastTick) / 1000; lastTick = now;
    if (!signedIn && !player.paused && !player.ended && !player.seeking && player.readyState >= 3 && player.currentTime !== lastVideoTime) {
      watched = Math.min(30, watched + Math.min(elapsed, Math.max(0, player.currentTime - lastVideoTime) / (player.playbackRate || 1)));
      if (watched >= 30) gate();
    }
    lastVideoTime = player.currentTime;
  };
  let timer = setInterval(countTrial, 100);
  window.addEventListener('pagehide', () => clearInterval(timer));
  // Back/forward navigation can restore the same document from the browser cache.
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    clearInterval(timer);
    player.pause();
    watched = 0; lastTick = performance.now(); lastVideoTime = 0;
    player.currentTime = 0;
    el('trial-ended').hidden = true;
    el('trial-tip').hidden = true; // Wait for the pageshow account refresh.
    timer = setInterval(countTrial, 100);
  });
  player.addEventListener('timeupdate', () => {
    playTime.textContent = clock(player.currentTime) + ' / ' + clock(player.duration);
    if (!seekBar.dataset.scrubbing && Number.isFinite(player.duration) && player.duration > 0) {
      seek.value = player.currentTime / player.duration * 100;
      updateSeek(Number(seek.value), player.currentTime);
    }
    showTimedDanmaku();
  });
  // A timeupdate may arrive after seeking becomes false but before seeked.
  let awaitingSeek = false;
  function showTimedDanmaku(restore = false) {
    if (!enabled || player.seeking || awaitingSeek) return;
    const time = player.currentTime;
    if (shieldMenu.hidden && activeDanmaku && modeOf(activeDanmaku) !== 'scroll' && time >= activeDanmaku.timestamp + fixedDanmakuSeconds) hideDanmakuActions();
    tracks.expireFixed(time);
    if (activeLine) return;
    let rows = historicalRows ?? danmaku;
    const rate = player.playbackRate || 1;
    if (restore) {
      // Skip distant rows before measuring text. Allow two em per character at
      // the largest font setting (33px or 3.3cqw). Tracks check the exact width.
      const width = Math.max(1, overlay.clientWidth);
      const travel = watchPreferences.travelSeconds() * rate;
      const charWidth = 2 * Math.max(33, width * 0.033);
      rows = rows.filter(d => d.timestamp <= time && time - d.timestamp < (modeOf(d) === 'scroll'
        ? travel * (1 + d.content.length * charWidth / width) : fixedDanmakuSeconds))
        .sort((a, b) => a.timestamp - b.timestamp);
    }
    let placed = 0, previousTimestamp;
    for (const d of rows) {
      if (d.timestamp > time || shown.has(d.id)) continue;
      const mode = modeOf(d);
      const age = time - d.timestamp;
      if (mode === 'scroll' ? !restore && age >= 0.6 : age >= fixedDanmakuSeconds) continue;
      // Rebuild multiple seconds of traffic without imposing one tick's limit on all of them.
      if (restore && previousTimestamp !== d.timestamp) placed = 0;
      previousTimestamp = d.timestamp;
      if (placed >= watchPreferences.limit()) {
        if (!restore) break;
        continue;
      }
      if (!watchSidebar.allowed(d) || !watchPreferences.allows(mode, d.color)) continue;
      const elapsed = restore && mode === 'scroll' ? age / rate : 0;
      if (displayDanmaku(d, mode, elapsed)) { shown.add(d.id); placed++; }
    }
  }
  const modeOf = row => row.mode === 'top' || row.mode === 'bottom' ? row.mode : 'scroll';
  function displayDanmaku(d, mode, elapsed = 0) {
    const line = node('span', 'flying-danmaku' + (ownsDanmaku(d) ? ' own-danmaku' : ''), d.content);
    line.dataset.userId = d.userId;
    line.dataset.danmakuId = d.id;
    if (/^#[\da-f]{6}$/i.test(d.color)) line.style.color = d.color;
    watchPreferences.decorate(line, d.size);
    if (!tracks.add(line, mode, watchPreferences.travelSeconds(), mode === 'scroll' ? undefined : d.timestamp + fixedDanmakuSeconds, elapsed)) return false;
    line.tabIndex = 0; line.setAttribute('aria-label', d.content + '，查看弹幕操作');
    line.addEventListener('mouseenter', () => showDanmakuActions(d, line)); line.addEventListener('focus', () => showDanmakuActions(d, line));
    line.addEventListener('mouseleave', delayHideActions); line.addEventListener('blur', delayHideActions);
    line.addEventListener('contextmenu', event => openDanmakuShieldMenu(event, d, line));
    line.addEventListener('animationend', () => { if (activeLine === line) hideDanmakuActions(); });
    return true;
  }
  player.addEventListener('loadedmetadata', () => { timeInput.hidden = true; playTime.textContent = clock(player.currentTime) + ' / ' + clock(player.duration); });
  player.addEventListener('seeking', () => { awaitingSeek = true; clearOnscreenDanmaku(); shown.clear(); lastTick = performance.now(); });
  player.addEventListener('seeked', () => {
    awaitingSeek = false;
    lastVideoTime = player.currentTime;
    lastTick = performance.now();
    shell.classList.toggle('paused-danmaku', player.paused);
    showTimedDanmaku(true);
  });
  seek.oninput = () => {
    if (!Number.isFinite(player.duration) || player.duration <= 0) return;
    const value = Number(seek.value);
    if (value !== seekValue) seekBar.dataset.direction = value > seekValue ? 'right' : 'left';
    player.currentTime = player.duration * value / 100;
    if (seekBar.dataset.scrubbing) {
      seekBar.style.setProperty('--seek-hover', value + '%');
      seekPreview.hidden = false;
      previewTarget = player.currentTime;
      const source = player.currentSrc || player.src;
      if (source && !seekPreviewFrame.src) seekPreviewFrame.src = source;
      updatePreviewFrame();
    }
    if (!seekPreview.hidden) seekPreviewTime.textContent = clock(player.currentTime);
    updateSeek(value, player.currentTime);
  };
  const savedVolume = read('bili-player-volume', 1);
  player.volume = Number.isFinite(savedVolume) && savedVolume >= 0 && savedVolume <= 1 ? savedVolume : 1;
  player.muted = false;
  function updateVolumeControls() {
    const volume = player.muted ? 0 : player.volume;
    el('mute-toggle').dataset.muted = String(volume === 0);
    el('mute-toggle').setAttribute('aria-label', volume === 0 ? '取消静音' : '静音');
    el('volume-value').textContent = String(Math.round(volume * 100));
    el('volume').value = volume;
  }
  function setVolume(volume) {
    player.volume = volume;
    player.muted = false;
    save('bili-player-volume', volume);
    updateVolumeControls();
  }
  updateVolumeControls();
  player.addEventListener('volumechange', updateVolumeControls);
  el('volume').oninput = e => setVolume(Number(e.target.value));
  el('mute-toggle').onclick = () => {
    if (player.volume === 0) return setVolume(1);
    player.muted = !player.muted;
  };
  el('quality').onclick = () => notice('当前播放原始文件，暂无其他清晰度');
  el('more-settings-open').onclick = () => { el('playback-main').hidden = true; el('playback-more').hidden = false; };
  el('more-settings-back').onclick = () => { el('playback-main').hidden = false; el('playback-more').hidden = true; };
  const preferences = { autoStart:true, mirror:false, loop:false, fill:false, keyboard:true, ...read('bili-playback-settings', {}) };
  function updatePreferences() { save('bili-playback-settings', preferences); }
  for (const [key, id] of [['autoStart','auto-start'],['mirror','mirror-toggle'],['loop','loop-toggle']]) {
    el(id).checked = preferences[key];
    el(id).onchange = e => {
      preferences[key] = e.target.checked; updatePreferences();
      player.loop = preferences.loop;
      player.setAttribute('style', 'transform:' + (preferences.mirror ? 'scaleX(-1)' : 'none') + ';object-fit:' + (preferences.fill ? 'cover' : 'contain'));
    };
  }
  player.loop = preferences.loop;
  player.setAttribute('style', 'transform:' + (preferences.mirror ? 'scaleX(-1)' : 'none') + ';object-fit:' + (preferences.fill ? 'cover' : 'contain'));
  const pip = el('pip-toggle'), wide = el('wide-toggle'), web = el('web-fullscreen'), full = el('fullscreen-toggle');
  let floatingPlayer;
  const setControl = (button, active, enter, exit) => {
    button.setAttribute('aria-pressed', String(active));
    button.setAttribute('data-tooltip', active ? exit : enter);
  };
  const syncPip = () => setControl(pip, document.pictureInPictureElement === player || shell.classList.contains('mini-player'), '开启画中画', '退出画中画');
  for (const event of ['enterpictureinpicture','leavepictureinpicture']) player.addEventListener(event, syncPip);
  pip.onclick = async () => {
    try {
      if (document.pictureInPictureElement === player) await document.exitPictureInPicture();
      else if (shell.classList.contains('mini-player')) floatingPlayer.restore();
      else if (!watchPreferences.nativePip()) {
        if (document.fullscreenElement) await document.exitFullscreen();
        if (shell.classList.contains('web-full')) {
          shell.classList.remove('web-full');
          syncFullscreenLayout();
        }
        floatingPlayer.openPip();
      }
      else if (document.pictureInPictureEnabled) await player.requestPictureInPicture();
      else notice('当前浏览器不支持原生画中画，可在更多播放设置中切换');
    } catch { notice('视频准备好后可开启画中画'); }
    syncPip();
  };
  wide.onclick = () => {
    const active = el('video-page').classList.toggle('wide-mode');
    setControl(wide, active, '宽屏模式', '退出宽屏');
  };
  const wakePlayerControls = setupPlayerControlsIdle(shell);
  const syncFullscreenLayout = () => {
    const native = document.fullscreenElement === shell;
    const webFullscreen = shell.classList.contains('web-full');
    const fullscreen = native || webFullscreen;
    shell.classList.toggle('fullscreen-layout', fullscreen);
    wakePlayerControls();
    if (fullscreen) el('fullscreen-danmaku-slot').append(el('danmaku-compose'));
    else el('danmaku-compose-home').after(el('danmaku-compose'));
    document.body.classList.toggle('watch-web-fullscreen', webFullscreen);
    setControl(web, webFullscreen, '网页全屏', '退出网页全屏');
    setControl(full, native, '进入全屏 (f)', '退出全屏 (f)');
  };
  document.addEventListener('fullscreenchange', syncFullscreenLayout);
  web.onclick = () => {
    floatingPlayer?.restore();

    shell.classList.toggle('web-full');
    syncFullscreenLayout();
  };
  full.onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else {
        floatingPlayer?.restore();
        await shell.requestFullscreen();
        shell.classList.remove('web-full');
        syncPip();
        syncFullscreenLayout();
      }
    } catch { notice('当前浏览器无法开启全屏'); }
  };
  document.addEventListener('keydown', event => {
    if (el('video-page').hidden) return;
    if (!receipt.hidden) return;
    if (event.key === 'Escape' && !shieldMenu.hidden) {
      event.preventDefault();
      hideDanmakuActions();
      return;
    }
    if (event.key === 'Escape' && shell.classList.contains('mini-player')) {
      floatingPlayer.restore();
      return;
    }
    if (event.key === 'Escape' && shell.classList.contains('web-full')) {
      shell.classList.remove('web-full');
      syncFullscreenLayout();
    }
    if (!preferences.keyboard || el('login-dialog').open || el('dm-delete-dialog').open) return;
    const activeTag = document.activeElement.tagName;
    if (['INPUT','SELECT','TEXTAREA'].includes(activeTag)) return;
    if (event.key.toLowerCase() === 'f') {
      event.preventDefault();
      full.onclick();
    } else if (event.key.toLowerCase() === 'd' && !event.repeat && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      toggleDanmaku();
    } else if (event.code === 'Space' && activeTag !== 'BUTTON') {
      event.preventDefault();
      play();
    }
  });
  const danmakuToggle = el('danmaku-toggle');
  let creatorClosed = false, viewerEnabled = true, dmRequest = 0;
  function toggleDanmaku() {
    if (creatorClosed) return;
    viewerEnabled = !viewerEnabled;
    updateDanmakuControls();
  }
  function updateDanmakuControls() {
    enabled = viewerEnabled && !creatorClosed;
    danmakuToggle.disabled = creatorClosed;
    el('danmaku-control').inert = creatorClosed;
    el('danmaku-off-label').textContent = creatorClosed ? 'UP主已关闭弹幕' : '已关闭弹幕';
    danmakuToggle.setAttribute('aria-pressed', String(enabled));
    danmakuToggle.dataset.tooltip = enabled ? '关闭弹幕 (d)' : '开启弹幕 (d)';
    el('danmaku-settings').disabled = !enabled;
    el('danmaku-guest').disabled = !enabled;
    el('danmaku-entry').inert = !enabled;
    overlay.hidden = !enabled;
    if (!enabled) clearOnscreenDanmaku();
  }
  danmakuToggle.onclick = toggleDanmaku;
  function applyFlags(flags = {}) {
    creatorClosed = Boolean(flags.danmakuClosed);
    el('danmaku-panel').hidden = creatorClosed;
    el('video-comments').classList.toggle('creator-closed',Boolean(flags.commentsClosed));
    updateDanmakuControls();
  }
  const bindCreator = typeof setupCreatorTools === 'function' ? setupCreatorTools(flags => {
    const changed = creatorClosed !== flags.danmakuClosed;
    applyFlags(flags);
    if (changed) reloadDanmaku();
    else setupWatchComments(id, () => videoAuthor);
  }) : () => {};
  function reloadDanmaku() {
    clearOnscreenDanmaku();
    hideDanmakuActions();
    shown.clear();
    danmaku = [];
    renderDanmaku();
    updateHeatmap();
    fetchDanmaku();
  }
  const watchPreferences = setupWatchPreferences(player, { read, save, onDanmakuChange(key) {
    // Keep existing animations (including paused frames). New lines use the updated scale and lane limits.
    if (key === 'scale' || key === 'smart' || key === 'opacity') return;
    if (key === 'subtitleSafe') {
      tracks.resize();
      return;
    }
    clearOnscreenDanmaku();
    shown.clear();
    showTimedDanmaku(true);
  } });
  const watchSidebar = setupWatchSidebar({ read, save, notice, getViewer:()=>viewerId,
    onChange: () => { clearOnscreenDanmaku(); shown.clear(); renderDanmaku(); showTimedDanmaku(true); },
    isSignedIn: () => signedIn,
    onViewChange() {
      senderFilter = null;
      el('danmaku-list').scrollTop = 0;
      renderDanmaku();
    }
  });
  const resetDanmakuHistory = setupDanmakuHistory({
    isSignedIn: () => signedIn,
    rows: () => danmaku,
    onSelect(date) {
      senderFilter = null;
      historyDate = date;
      el('danmaku-list').scrollTop = 0;
      clearOnscreenDanmaku();
      shown.clear();
      renderDanmaku();
      showTimedDanmaku();
    }
  });
  const rowMenu = el('danmaku-row-menu');
  const list = el('danmaku-list');
  const deleteButton = el('dm-list-delete');
  const deleteDialog = el('dm-delete-dialog');
  const confirmDelete = el('dm-delete-confirm');
  const picked = new Map();
  const canDeleteDanmaku = () => viewerId != null && videoAuthor != null &&
    String(viewerId) === String(videoAuthor) && !creatorClosed;
  bindDanmakuTip(deleteButton, () => '删除选中弹幕(按住Ctrl可多选)');
  function clearPicked() {
    for (const row of picked.values()) row.classList.remove('dm-picked');
    picked.clear();
    deleteButton.setAttribute('aria-disabled','true');
  }
  function pickDanmaku(event, row, target) {
    if (!canDeleteDanmaku() || event.target?.closest?.('button') || event.detail > 1) return;
    const wasPicked = picked.has(target);
    const multiple = event.ctrlKey || event.metaKey;
    if (!multiple) clearPicked();
    if (multiple && wasPicked) {
      picked.delete(target);
      row.classList.remove('dm-picked');
    } else {
      picked.set(target,row);
      row.classList.add('dm-picked');
    }
    deleteButton.setAttribute('aria-disabled',String(!picked.size));
  }
  deleteButton.onclick = () => {
    el('sender-tooltip').hidden = true;
    if (!canDeleteDanmaku() || !picked.size || deleteDialog.open) return;
    const targets = [...picked.keys()];
    const revision = videoRevision, viewer = viewerId;
    const current = () => revision === videoRevision && viewer === viewerId && canDeleteDanmaku();
    const cancel = el('dm-delete-cancel'), close = el('dm-delete-close');
    el('dm-delete-message').textContent = '确认删除选中的 ' + targets.length + ' 条弹幕？删除后将不再显示在视频中。';
    confirmDelete.disabled = cancel.disabled = close.disabled = false;
    cancel.onclick = close.onclick = () => deleteDialog.close();
    deleteDialog.oncancel = event => { if (confirmDelete.disabled) event.preventDefault(); };
    confirmDelete.onclick = async () => {
      if (!current() || confirmDelete.disabled || !deleteDialog.open) return;
      confirmDelete.disabled = cancel.disabled = close.disabled = true;
      const removed = new Set();
      let errorMessage = '';
      for (const target of targets) {
        if (!current()) break;
        try {
          await apiRequest('/api/studio', '/discussion/danmaku/' + encodeURIComponent(target),
            { method:'DELETE', fallback:'弹幕不存在或无权删除' });
          removed.add(target);
        } catch (error) {
          errorMessage = error.message;
          if (error.status === 401 || error.status === 403) break;
        }
      }
      if (!current()) return;
      deleteDialog.close();
      el('sender-tooltip').hidden = true;
      if (removed.size) removeDanmakuFromPlayer(removed);
      notice(errorMessage ? '已删除 ' + removed.size + ' 条，' + errorMessage : '已删除 ' + removed.size + ' 条弹幕', true);
    };
    deleteDialog.showModal();
  };
  let selectedRow, selectedDanmaku, senderFilter = null, listPosition = 0;
  function closeRowMenu() {
    rowMenu.hidden = true;
    selectedRow?.classList.remove('selected');
    selectedRow = selectedDanmaku = null;
  }
  function openRowMenu(event, row, d) {
    event.preventDefault();
    closeRowMenu();
    el('sender-tooltip').hidden = true;
    selectedRow = row;
    selectedDanmaku = d;
    row.classList.add('selected');
    el('row-block').hidden = ownsDanmaku(d);
    el('row-block').textContent = watchSidebar.isBlocked(d.userId) ? '取消屏蔽发送者' : '屏蔽发送者';
    rowMenu.hidden = false;
    const viewport = document.documentElement;
    rowMenu.style.left = Math.max(0, Math.min(event.clientX, viewport.clientWidth - rowMenu.offsetWidth)) + 'px';
    rowMenu.style.top = Math.max(0, Math.min(event.clientY, viewport.clientHeight - rowMenu.offsetHeight)) + 'px';
  }
  document.addEventListener('pointerdown', event => {
    if (selectedRow && !rowMenu.contains(event.target)) closeRowMenu();
  }, true);
  document.addEventListener('keydown', event => { if (event.key === 'Escape') closeRowMenu(); });
  document.addEventListener('scroll', closeRowMenu, true);
  window.addEventListener('resize', closeRowMenu);
  el('row-copy').onclick = () => {
    const content = selectedDanmaku.content;
    closeRowMenu();
    return copyDanmaku(content);
  };
  el('row-block').onclick = () => {
    const d = selectedDanmaku;
    closeRowMenu();
    toggleSender(d);
  };
  function toggleSender(d) {
    el('sender-tooltip').hidden = true;
    const block = !watchSidebar.isBlocked(d.userId);
    justBlockedRow = block ? d.id : undefined;
    watchSidebar.setUserBlocked(d.userId, block);
  }
  el('row-sender').onclick = () => {
    if (senderFilter === null) listPosition = list.scrollTop;
    senderFilter = String(selectedDanmaku.userId);
    renderDanmaku();
    list.scrollTop = 0;
  };
  el('sender-clear').onclick = () => {
    senderFilter = null;
    renderDanmaku();
    list.scrollTop = listPosition;
  };
  function renderDanmaku() {
    closeRowMenu();
    clearPicked();
    deleteButton.hidden = !canDeleteDanmaku();
    if (deleteButton.hidden && deleteDialog.open) deleteDialog.close();
    historicalRows = historyDate ? danmaku
      .filter(row => row.sentAt && row.sentAt.slice(0, 10) <= historyDate)
      .sort((a, b) => b.sentAt.localeCompare(a.sentAt)) : null;
    const ownView = watchSidebar.isOwnView();
    const rows = senderFilter !== null ? (historicalRows ?? danmaku).filter(d => String(d.userId) === senderFilter)
      : ownView ? danmaku.filter(ownsDanmaku)
      : (historicalRows ?? danmaku).filter(row => !watchSidebar.matchesContentRule(row.content));
    el('sender-filter').hidden = senderFilter === null;
    el('sender-count').textContent = '找到' + rows.length + '条弹幕';
    el('danmaku-content-heading').textContent = historyDate && !ownView
      ? '弹幕内容（' + Number(historyDate.slice(5, 7)) + '月' + Number(historyDate.slice(8, 10)) + '日）'
      : '弹幕内容';
    let linkedRow;
    list.replaceChildren(...rows.map(d => {
      const isBlocked = !ownView && watchSidebar.isBlocked(d.userId);
      const row = node('div', 'danmaku-row' + (isBlocked ? ' blocked' : ''));
      if (linkedDanmaku && String(d.id) === linkedDanmaku.id) {
        row.classList.add('linked-danmaku');
        if (!linkedDanmaku.located) linkedRow = row;
      }
      if (canDeleteDanmaku()) row.addEventListener('click', event => pickDanmaku(event, row, d.id));
      row.addEventListener('dblclick', event => {
        if (event.target?.closest?.('button')) return;
        if (trialExpired()) return gate();
        hideResume();
        player.currentTime = Math.max(0, Math.min(d.timestamp, player.duration || Infinity));
        if (player.paused) play();
      });
      row.addEventListener('contextmenu', event => openRowMenu(event, row, d));
      if (isBlocked && d.id === justBlockedRow) {
        row.classList.add('just-blocked');
        row.addEventListener('mouseleave', () => {
          row.classList.remove('just-blocked');
          if (justBlockedRow === d.id) justBlockedRow = undefined;
        }, { once: true });
      }
      const date = node('span', 'danmaku-date', isBlocked ? '已屏蔽' : d.sentAt?.replace('T', ' ').slice(5, 16));
      const content = node('span', '', d.content);
      content.title = d.content;
      row.append(node('span', '', clock(d.timestamp)), content, date);
      if (ownView) {
        const button = node('button', '', '撤回');
        button.type = 'button';
        button.onclick = () => withdrawDanmaku(d, button);
        row.append(button);
      } else if (!ownsDanmaku(d)) {
        const button = node('button', 'danmaku-block-user', isBlocked ? '取消屏蔽' : '屏蔽用户');
        const blockLabel = isBlocked ? '取消屏蔽该弹幕的发送者' : '屏蔽该弹幕的发送者';
        button.setAttribute('aria-label', blockLabel);
        bindDanmakuTip(button, () => blockLabel);
        button.onclick = () => toggleSender(d);
        if (signedIn && typeof danmakuReportInteraction === 'function') {
          const report = node('button', 'danmaku-report-user', '举报');
          const reportLabel = () => reportedDanmaku.has(String(d.id)) ? '举报该弹幕的发送者' : '举报该弹幕';
          report.setAttribute('aria-label', reportLabel());
          bindDanmakuTip(report, reportLabel);
          report.onclick = () => {
            el('sender-tooltip').hidden = true;
            reportDanmaku(el('danmaku-panel'), d, report);
          };
          row.append(report);
        }
        row.append(button);
      }
      return row;
    }));
    if (linkedRow) {
      linkedDanmaku.located = true;
      el('danmaku-panel').open = true;
      const rect = linkedRow.getBoundingClientRect();
      list.scrollTop += rect.top - list.getBoundingClientRect().top - (list.clientHeight - rect.height) / 2;
    }
    if (!rows.length) list.append(node('p', 'status', ownView ? '你还没有在此视频发送弹幕' : '暂无弹幕'));
  }
  const descriptionText = el('video-description');
  const descriptionToggle = el('video-description-toggle');
  function setDescriptionExpanded(expanded) {
    descriptionText.classList.toggle('is-collapsed', !expanded);
    descriptionToggle.setAttribute('aria-expanded', String(expanded));
    descriptionToggle.textContent = expanded ? '收起' : '展开更多';
  }
  function updateDescriptionToggle() {
    if (!descriptionText.clientWidth) return;
    const style = getComputedStyle(descriptionText);
    const previewHeight = Math.round(parseFloat(style.lineHeight) * Number(style.getPropertyValue('--preview-lines')));
    descriptionToggle.hidden = descriptionText.scrollHeight <= previewHeight;
    if (descriptionToggle.hidden) setDescriptionExpanded(false);
  }
  descriptionToggle.onclick = () => setDescriptionExpanded(descriptionToggle.getAttribute('aria-expanded') !== 'true');
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(updateDescriptionToggle).observe(descriptionText);

  function fetchDanmaku() {
    const token = ++dmRequest, revision = videoRevision;
    const current = () => token === dmRequest && revision === videoRevision;
    if (creatorClosed) return;
    api('/videos/' + id + '/danmaku').then(rows => { if (!current()) return;
      danmaku = [...new Map([...rows, ...danmaku].filter(row => !withdrawn.has(row.id)).map(row => [row.id, row])).values()];
      updateHeatmap();
      renderDanmaku();
      showTimedDanmaku(true);
    }).catch(() => { if (current()) el('danmaku-list').append(node('p', 'status', '弹幕加载失败，请刷新重试')); });
  }
  async function loadVideo({ resumeHistory = true } = {}) {
    const revision = ++videoRevision, videoId = id;
    const current = () => revision === videoRevision;
    const params = new URLSearchParams(location.search);
    const target = params.get('danmaku'), at = params.get('at');
    linkedDanmaku = /^\d+$/.test(target) && /^\d+(?:\.\d+)?$/.test(at) && Number.isFinite(Number(at))
      ? { id: target, time: Number(at), located: false } : null;
    try {
    const { video, description, tags, mustWatch, bestSiteRank, statement, interactionFlags } = await api('/videos/' + encodeURIComponent(videoId));
    if (!current()) return false;
    el('watch-error').hidden = true;
    el('video-page').hidden = false;
    videoAuthor = video.authorId;
    bindCreator(id,videoAuthor,viewerId);
    applyFlags(interactionFlags);
    syncSubscriptionButton();
    loadReportedDanmaku();
    stopPresence = startViewerPresence(videoId);
    document.title = video.title + ' - dilidili'; el('video-title').textContent = video.title;
    const metaStat = (name, count) => {
      const stat = node('span', 'video-meta-stat');
      stat.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><use href="/assets/watch-icons.svg?v=2#meta-' + name + '"></use></svg>';
      const label = node('span', '', shortCount(count));
      if (name === 'danmaku') danmakuCountLabel = label;
      stat.append(label);
      return stat;
    };
    const accolades = [];
    const accolade = (href, label, symbol, variant) => {
      const badge = link(href, null, 'video-accolade video-accolade-' + variant);
      badge.target = '_self';
      badge.append(icon(symbol), label);
      return badge;
    };
    if (mustWatch) accolades.push(accolade('/popular/must-watch', '入站必刷', 'popular-medal', 'must-watch'));
    if (bestSiteRank) accolades.push(accolade('/popular/rank', '全站排行榜最高第' + bestSiteRank + '名', 'popular-podium', 'rank'));
    el('video-meta').replaceChildren(...accolades, metaStat('play', video.plays), metaStat('danmaku', video.danmaku), node('time', '', video.publishedAt?.replace('T', ' ') || ''));
    const declaration = [null, null, '含AI生成内容', '含虚构演绎内容', '内容含营销信息', '个人观点，仅供参考', '内容为转载'][statement];
    if (declaration) el('video-meta').append(node('span', 'video-statement', declaration));
    descriptionText.textContent = description || '-';
    setDescriptionExpanded(false);
    descriptionToggle.hidden = true;
    updateDescriptionToggle();
    el('video-tags').replaceChildren(link('/channel/' + video.categoryId, video.category), ...tags.map(t => link('/search?keyword=' + encodeURIComponent(t), t)));
    el('fullscreen-title').textContent = video.title; el('watch-author-name').textContent = video.author; el('watch-author-link').href = '/space/' + video.authorId;
    el('watch-author-avatar-link').href = el('watch-author-link').href;
    el('watch-avatar').alt = video.author + '的头像';
    el('watch-avatar').src = '/api/authors/' + video.authorId + '/avatar'; el('watch-avatar').onerror = e => { e.target.removeAttribute('src'); e.target.alt = 'UP'; };
    api('/authors/' + video.authorId).then(a => { if (!current()) return; el('watch-signature').textContent = a.signature || '这个人很神秘，什么都没有写'; }).catch(() => { if (current()) el('watch-signature').textContent = ''; });
    el('player-author-avatar').src = '/api/authors/' + video.authorId + '/avatar';
    el('player-author-avatar').onerror = e => { e.target.hidden = true; };
    player.poster = video.coverUrl;
    player.onerror = () => { el('player-status').hidden = false; el('player-status').textContent = '视频文件暂时不可用，请确认本地媒体文件与数据库路径一致'; };
    if (video.streamUrl) player.src = video.streamUrl;
    else { el('player-status').hidden = false; el('player-status').textContent = '暂无视频文件'; }
    if (linkedDanmaku && video.streamUrl) {
      resumeHistory = false;
      const { time } = linkedDanmaku;
      const locate = () => {
        if (!current() || trialExpired()) return;
        const end = Number.isFinite(player.duration) ? player.duration : video.duration;
        player.currentTime = Math.max(0, Math.min(time, end - 0.05));
      };
      if (player.readyState >= 1) locate();
      else player.addEventListener('loadedmetadata', locate, { once: true });
    }
    if (trialExpired()) gate(false);
    else if (video.streamUrl && (switching || preferences.autoStart || playlist === 'collection' || folderPlaylist
      || uploadsPlaylist?.authorId === String(videoAuthor))) {
      player.play().catch(error => {
        if (current() && error.name === 'NotAllowedError' && player.paused) el('big-play').hidden = false;
      });
    }
    api('/videos/' + id + '/engagement').then(stats => { if (!current()) return; for (const key of ['like','coin','favorite','share']) el(key + '-count').textContent = shortCount(stats[key]); }).catch(() => { if (!current()) return; document.querySelector('.video-actions').title = '互动数据暂时加载失败'; });
    fetchDanmaku();
    if (typeof setupVideoInteractions === 'function') {
      disposeInteractions = setupVideoInteractions(id, video.authorId, player, video.duration, row => {
        if (!current()) return;
        danmaku.push(row);
        updateHeatmap();
        renderDanmaku();
        const mode = modeOf(row);
        const time = player.currentTime;
        const end = row.timestamp + (mode === 'scroll' ? 1 : fixedDanmakuSeconds);
        if ((!historicalRows || historicalRows.includes(row)) && enabled && !player.seeking && time >= row.timestamp && time < end
            && watchSidebar.allowed(row) && watchPreferences.allows(mode, row.color)
            && displayDanmaku(row, mode)) shown.add(row.id);
      }, video.author, showReportReceipt, showResume, { resumeHistory });
    }
    return true;
  } catch (error) {
    if (!current()) return false;
    player.pause();
    stopPresence?.();
    stopPresence = null;
    floatingPlayer?.restore();
    if (document.fullscreenElement === shell) document.exitFullscreen().catch(() => {});
    if (shell.classList.contains('web-full')) {
      shell.classList.remove('web-full');
      syncFullscreenLayout();
    }
    const unavailable = error.message === '404' || error.message === '403';
    const title = unavailable ? '视频暂不可用' : '视频加载失败';
    document.title = title + ' - dilidili';
    el('watch-error-title').textContent = title;
    el('watch-error-message').textContent = unavailable
      ? '视频可能已下架、未公开或不存在。' : '请检查网络连接或稍后刷新页面。';
    el('video-page').hidden = true;
    el('watch-error').hidden = false;
    return false;
  }
  }
  if (!await loadVideo()) return;
  let collection = await api('/videos/' + id + '/collection').catch(() => null);
  let collectionVideoId = id;
  const queuePanel = el('video-collection'), queueList = el('collection-list');
  const queueMeta = el('collection-meta');
  const descriptionHint = node('span', 'collection-description-hint');
  const descriptionTrigger = node('button', 'collection-description-trigger');
  descriptionTrigger.type = 'button';
  descriptionTrigger.append(icon('eye'), '简介');
  const descriptionTooltip = node('span', 'collection-description-tooltip');
  descriptionTooltip.id = 'collection-description-tooltip';
  descriptionTooltip.setAttribute('role', 'tooltip');
  descriptionTrigger.setAttribute('aria-describedby', descriptionTooltip.id);
  descriptionTrigger.addEventListener('keydown', event => { if (event.key === 'Escape') descriptionTrigger.blur(); });
  descriptionHint.append(descriptionTrigger, descriptionTooltip);
  queueMeta.append(descriptionHint);
  const expand = el('collection-expand'), danmakuPanel = el('danmaku-panel');
  let queue = [], queueIndex = -1, queueRequest = 0;
  let reverseFolder = read('bili-folder-reverse', false) === true;
  let shuffleFolder = read('bili-folder-shuffle', false) === true;
  let reverseUploads = false, uploadsExpanded = true, uploadsCache;
  function renderPlaybackControls(isUploads = false) {
    const order = el('folder-playback-sequence');
    const cycle = el('folder-playback-loop');
    const reversed = isUploads ? reverseUploads : reverseFolder;
    order.dataset.tooltip = reversed ? '倒序播放' : '顺序播放';
    cycle.dataset.tooltip = shuffleFolder ? '随机播放' : '列表循环';
    order.setAttribute('aria-label', order.dataset.tooltip);
    cycle.setAttribute('aria-label', cycle.dataset.tooltip);
    order.setAttribute('aria-pressed', String(reversed));
    cycle.setAttribute('aria-pressed', String(shuffleFolder));
    el('folder-playback-order-icon').setAttribute('d', reversed
      ? 'M10 6h11M10 12h11M10 18h11M5 18V6m-3 3 3-3 3 3'
      : 'M10 6h11M10 12h11M10 18h11M5 6v12m-3-3 3 3 3-3');
    el('folder-playback-cycle-icon').setAttribute('d', shuffleFolder
      ? 'M3 6h3c6 0 6 12 12 12h3m-3-3 3 3-3 3M3 18h3c6 0 6-12 12-12h3m-3-3 3 3-3 3'
      : 'M3 11a5 5 0 0 1 5-5h12m-3-3 3 3-3 3m4 4a5 5 0 0 1-5 5H4m3-3-3 3 3 3');
  }
  el('folder-playback-sequence').onclick = () => {
    if (queuePanel.dataset.queue === 'uploads') {
      reverseUploads = !reverseUploads;
      renderQueue(queue.slice().reverse(), { uploads: true });
      queueList.scrollTop = 0;
      if (!trialExpired()) playQueueVideo(queue[0]);
      return;
    }
    reverseFolder = !reverseFolder;
    save('bili-folder-reverse', reverseFolder);
    renderPlaybackControls();
    if (!trialExpired() && queuePanel.dataset.queue === 'folder') {
      playQueueVideo(reverseFolder ? queue.at(-1) : queue[0]);
    }
  };
  el('folder-playback-loop').onclick = () => {
    shuffleFolder = !shuffleFolder;
    save('bili-folder-shuffle', shuffleFolder);
    renderPlaybackControls();
    if (shuffleFolder && !trialExpired() && queuePanel.dataset.queue === 'folder') playAdjacentVideo(1);
  };

  function setQueueExpanded(expanded, label) {
    expand.setAttribute('aria-expanded', String(expanded));
    expand.setAttribute('aria-label', (expanded ? '收起' : '展开') + label);
    queueMeta.hidden = !expanded;
    queueList.hidden = !expanded;
  }

  function showEpisodeButtons(visible) {
    el('fullscreen-prev').hidden = el('fullscreen-next').hidden = !visible;
  }

  function renderQueue(items, { folder, uploads = false } = {}) {
    queue = items;
    queueIndex = queue.findIndex(v => String(v.id) === id);
    const available = queueIndex >= 0;
    const isFolder = Boolean(folder);
    const usesCards = isFolder || uploads;
    showEpisodeButtons(available && !usesCards);
    activePlaylist = available && (usesCards || playlist === 'collection') ? playlist : '';
    queuePanel.dataset.queue = uploads ? 'uploads' : isFolder ? 'folder' : 'collection';
    queuePanel.hidden = !available;
    descriptionHint.hidden = !available || usesCards;
    descriptionTooltip.textContent = descriptionHint.hidden ? '' : collection.description?.trim() || '暂无简介';
    el('related-heading').hidden = available;
    collectionOwner = usesCards ? null : collection?.ownerId;
    syncSubscriptionButton();
    el('folder-playback-modes').hidden = !usesCards;
    el('folder-playback-modes').setAttribute('aria-label', uploads ? '投稿视频播放顺序' : '收藏夹播放方式');
    el('folder-playback-loop').hidden = uploads;
    el('folder-more').hidden = !isFolder;
    expand.setAttribute('aria-expanded', 'false');
    expand.setAttribute('aria-controls', usesCards ? 'collection-meta collection-list' : 'collection-list');
    queueMeta.hidden = false;
    queueList.hidden = false;
    queueList.dataset.expanded = String(uploads);
    danmakuPanel.inert = false;
    if (!available) {
      queueList.replaceChildren();
      el('fullscreen-collection-list').replaceChildren();
      return;
    }
    const label = uploads ? 'UP主的全部视频' : isFolder ? '收藏夹' : '合集列表';
    expand.setAttribute('aria-label', '展开' + label);
    el('collection-title').textContent = uploads ? el('watch-author-name').textContent : isFolder ? folder.name : collection.title;
    const position = (queueIndex + 1) + '/' + queue.length;
    el('collection-position').textContent = usesCards ? position : '(' + position + ')';
    const folderOwner = isFolder && (folder.ownerName || (!folderPlaylist.owner ? viewerName : ''));
    el('collection-plays').textContent = uploads ? label
      : isFolder ? (folderOwner ? '创建者：' + folderOwner : '') : shortCount(collection.plays) + '播放';
    if (isFolder) {
      const folderSpace = folderPlaylist.owner ? '/space/' + encodeURIComponent(folderPlaylist.owner) : '/me';
      el('folder-more').href = folderSpace + '?tab=favorites&folder=' + encodeURIComponent(folderPlaylist.folder);
    }
    queueList.replaceChildren(...queue.map(v => {
      const current = String(v.id) === id;
      const item = link(playbackUrl(v), null, 'collection-item' + (current ? ' current' : ''));
      if (current) item.setAttribute('aria-current', 'true');
      item.title = v.title;
      const cover = node('div', 'card-cover');
      const image = node('img');
      image.alt = '';
      image.loading = 'lazy';
      cover.append(image);
      attachCover(image, v.coverUrl || '/api/videos/' + encodeURIComponent(v.id) + '/cover', v.category);
      const details = node('div', 'collection-item-details');
      const stats = node('div', 'collection-item-stats');
      if (usesCards) {
        stats.append(node('span', '', shortCount(v.plays) + '播放'));
      } else {
        for (const [symbol, label, count] of [['play', '播放', v.plays], ['list', '弹幕', v.danmaku]]) {
          const stat = node('span');
          const total = shortCount(count);
          stat.append(icon(symbol), total);
          stat.setAttribute('aria-label', label + ' ' + total);
          stats.append(stat);
        }
      }
      details.append(node('span', 'collection-item-title', v.title), stats);
      item.append(cover, details, node('time', 'collection-item-duration', clock(v.duration)));
      return item;
    }));
    el('fullscreen-collection-list').replaceChildren(...queue.map(v =>
      link(playbackUrl(v), v.title, 'fullscreen-episode' + (String(v.id) === id ? ' current' : ''))
    ));
    const activeEpisode = queueList.children[queueIndex];
    queueList.scrollTop = 0;
    if (usesCards) {
      renderPlaybackControls(uploads);
      setQueueExpanded(!uploads || uploadsExpanded, label);
      queueList.scrollTop = activeEpisode?.offsetTop ?? 0;
      expand.onclick = () => {
        const expanded = expand.getAttribute('aria-expanded') !== 'true';
        if (uploads) uploadsExpanded = expanded;
        setQueueExpanded(expanded, label);
        if (expanded && uploads) queueList.scrollTop = activeEpisode?.offsetTop ?? 0;
      };
      return;
    }
    let compactScrollTop = 0;
    expand.onclick = () => {
      const expanded = expand.getAttribute('aria-expanded') !== 'true';
      if (expanded) compactScrollTop = queueList.scrollTop;
      expand.setAttribute('aria-expanded', String(expanded));
      expand.setAttribute('aria-label', (expanded ? '收起' : '展开') + label);
      danmakuPanel.inert = expanded;
      queueList.dataset.expanded = String(expanded);
      queueList.scrollTop = expanded ? activeEpisode?.offsetTop ?? 0 : compactScrollTop;
    };
  }

  function selectFolderVideo(index) {
    const fullscreenList = el('fullscreen-collection-list');
    for (const list of [queueList, fullscreenList]) {
      const previous = list.children[queueIndex];
      const current = list.children[index];
      previous?.classList.remove('current');
      previous?.removeAttribute('aria-current');
      current?.classList.add('current');
      current?.setAttribute('aria-current', 'true');
    }
    queueIndex = index;
    el('collection-position').textContent = (index + 1) + '/' + queue.length;
  }

  async function refreshQueue() {
    const request = ++queueRequest;
    const requestedId = id;
    if (uploadsPlaylist?.authorId === String(videoAuthor)) {
      if (uploadsCache?.playlist !== playlist) {
        const entry = { playlist, items: loadUploadsPlaylist(uploadsPlaylist) };
        uploadsCache = entry;
        entry.items.catch(() => { if (uploadsCache === entry) uploadsCache = null; });
      }
      const items = await uploadsCache.items.catch(() => []);
      if (request !== queueRequest || requestedId !== id) return;
      if (items.some(video => String(video.id) === id)) {
        renderQueue(reverseUploads ? items.slice().reverse() : items, { uploads: true });
        return;
      }
    }
    if (collectionVideoId !== requestedId) {
      const latest = await api('/videos/' + encodeURIComponent(requestedId) + '/collection').catch(() => null);
      if (request !== queueRequest || requestedId !== id) return;
      collection = latest;
      collectionVideoId = requestedId;
    }
    const episodes = collection?.title ? (collection.items ?? []) : [];
    if (!folderPlaylist || (!folderPlaylist.owner && !signedIn)) return renderQueue(episodes);
    const { owner, folder: folderId } = folderPlaylist;
    const source = owner ? '/authors/' + encodeURIComponent(owner) : '/me';
    try {
      const [space, videos, ownerProfile] = await Promise.all([
        interaction(source + '/space'), interaction(source + '/folders/' + encodeURIComponent(folderId) + '/videos'),
        owner ? api('/authors/' + encodeURIComponent(owner)).catch(() => null) : null,
      ]);
      if (request !== queueRequest || requestedId !== id) return;
      const folder = space.folders.find(item => String(item.id) === folderId);
      if (folder && videos.some(video => String(video.id) === id)) return renderQueue(videos, { folder: { ...folder, ownerName: ownerProfile?.name } });
    } catch { /* Keep the video's regular sidebar if the folder is unavailable. */ }
    if (request === queueRequest && requestedId === id) renderQueue(episodes);
  }
  window.addEventListener('accountchange', refreshQueue);
  await refreshQueue();
  setupWatchComments(id, () => videoAuthor);
  floatingPlayer = setupWatchScroll(player, shell, syncPip);
  let stopRelatedPreview, recommendations = [];
  async function loadRelated() {
    const revision = videoRevision;
    try {
    const result = await api('/videos?size=40');
    if (revision !== videoRevision) return;
    const related = result.items.filter(v => String(v.id) !== id);
    recommendations = related;
    nextVideo = related[0];
    stopRelatedPreview?.();
    stopRelatedPreview = setupRelatedExpansion(related);
  } catch { if (revision === videoRevision) el('related-videos').textContent = '暂无推荐视频'; }
  }
  function adjacentVideo(step) {
    if (queueIndex < 0) return step > 0 ? nextVideo : null;
    if (queuePanel.dataset.queue === 'uploads') return queue[(queueIndex + step + queue.length) % queue.length];
    if (queuePanel.dataset.queue !== 'folder') return queue[queueIndex + step];
    if (shuffleFolder && queue.length > 1) {
      const index = Math.floor(Math.random() * (queue.length - 1));
      return queue[index < queueIndex ? index : index + 1];
    }
    const offset = reverseFolder ? -step : step;
    return queue[(queueIndex + offset + queue.length) % queue.length];
  }
  function playAdjacentVideo(step) {
    return playQueueVideo(adjacentVideo(step));
  }
  function playQueueVideo(target, options) {
    if (!target) return false;
    if (String(target.id) === id) {
      player.currentTime = 0;
      player.play().catch(() => {});
    } else switchVideo(target.id, playbackUrl(target), options);
    return true;
  }
  async function switchVideo(nextId, href, { push = true, resumeHistory = true } = {}) {
    const query = new URL(href, location.href).searchParams;
    const nextPlaylist = query.get('playlist') || (query.get('fav') ? 'folder-' + query.get('fav') : null);
    if (String(nextId) === id && nextPlaylist === playlist) return;
    const folderIndex = folderPlaylist && nextPlaylist === activePlaylist && queuePanel.dataset.queue === 'folder'
      ? queue.findIndex(video => String(video.id) === String(nextId)) : -1;
    closeEndScreen();
    if (folderIndex < 0) recommendations = [];
    switching = true;
    hideResume();
    receipt.hidden = true;
    el('report-next-video').textContent = '播放下一个';
    player.pause();
    disposeInteractions?.(); disposeInteractions = null;
    stopPresence?.(); stopPresence = null;
    id = String(nextId);
    if (folderIndex >= 0) selectFolderVideo(folderIndex);
    stopRelatedPreview?.();
    if (push) history.pushState(null, '', href);
    if (nextPlaylist !== playlist) {
      reverseUploads = false;
      uploadsExpanded = true;
    }
    playlist = nextPlaylist;
    folderPlaylist = parseFolderPlaylist(playlist);
    uploadsPlaylist = parseUploadsPlaylist(playlist);
    activePlaylist = playlist === 'collection' || folderPlaylist || uploadsPlaylist ? playlist : '';
    videoAuthor = null;
    bindCreator(id,null,viewerId);
    applyFlags();
    const revision = videoRevision + 1;
    ++queueRequest;
    showEpisodeButtons(false);
    clearOnscreenDanmaku(); hideDanmakuActions();
    awaitingSeek = false;
    danmaku = []; withdrawn.clear(); shown.clear(); pendingWithdrawals.clear();
    senderFilter = null; justBlockedRow = undefined;
    reportedDanmaku = new Set(); historyDate = ''; historicalRows = null;
    resetDanmakuHistory();
    lastVideoTime = 0;
    if (folderIndex < 0) nextVideo = null;
    player.removeAttribute('src'); player.load();
    resetTimeline();
    el('player-status').hidden = true;
    el('player-author-avatar').hidden = false;
    el('danmaku-report-feedback').hidden = true;
    for (const dialog of document.querySelectorAll?.('.danmaku-report[open]') || []) dialog.close();
    renderDanmaku(); updateHeatmap();
    for (const key of ['like','coin','favorite','share']) el(key + '-count').textContent = '—';
    // Invalidate old comment requests immediately, before fetching the new video.
    setupWatchComments(id, () => videoAuthor);
    const loaded = await loadVideo({ resumeHistory });
    if (revision !== videoRevision) return;
    if (!loaded || folderIndex >= 0) {
      switching = false;
      return;
    }
    const nextCollection = await api('/videos/' + encodeURIComponent(id) + '/collection').catch(() => null);
    if (revision !== videoRevision) return;
    collection = nextCollection;
    collectionVideoId = id;
    await refreshQueue();
    await loadRelated();
    if (revision === videoRevision) switching = false;
  }
  function queueClick(event) {
    const anchor = event.target.closest?.('a');
    if (!anchor || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const url = new URL(anchor.href, location.href);
    const match = /^\/video\/([^/]+)$/.exec(url.pathname);
    if (!match || url.origin !== location.origin) return;
    event.preventDefault();
    playQueueVideo({id: decodeURIComponent(match[1])});
  }
  queueList.addEventListener('click', queueClick);
  el('fullscreen-collection-list').addEventListener('click', queueClick);
  window.addEventListener('popstate', () => {
    const match = /^\/video\/([^/]+)$/.exec(location.pathname);
    if (match) switchVideo(decodeURIComponent(match[1]), location.href, { push: false });
  });
  el('fullscreen-prev').onclick = () => { if (!playAdjacentVideo(-1)) notice('没有上一集'); };
  el('fullscreen-next').onclick = () => { if (!playAdjacentVideo(1)) notice('没有下一集'); };
  const endScreen = el('end-screen'), countdown = el('end-countdown');
  const countdownMs = 5000;
  countdown.style.setProperty('--end-delay', countdownMs + 'ms');
  let nextTimer;
  function cancelNext() {
    clearTimeout(nextTimer);
    countdown.hidden = true;
  }
  function closeEndScreen() {
    cancelNext();
    endScreen.hidden = true;
  }
  el('end-cancel').onclick = cancelNext;
  el('end-replay').onclick = () => {
    closeEndScreen();
    player.currentTime = 0;
    if (player.paused) play();
  };
  for (const action of ['like','coin','favorite','share','charge']) {
    el('end-' + action).onclick = () => {
      el(action === 'charge' ? 'watch-charge' : 'video-' + action).click();
    };
  }
  el('autoplay-next').addEventListener('change', cancelNext);
  el('mode-pause').addEventListener('click', cancelNext);
  player.addEventListener('play', closeEndScreen);
  player.addEventListener('seeking', closeEndScreen);
  window.addEventListener('pagehide', cancelNext);
  player.addEventListener('ended', () => {
    if (switching || trialExpired() || player.loop) return;
    cancelNext();
    clearOnscreenDanmaku();
    const author = el('watch-author-link');
    el('end-avatar-link').href = el('end-author').href = author.href;
    el('end-avatar').src = el('watch-avatar').src;
    el('end-author').textContent = el('watch-author-name').textContent;

    // Resolve shuffled playback once so the cover and the countdown always agree.
    const next = adjacentVideo(1);
    const cards = el('end-cards');
    cards.replaceChildren();
    const seen = new Set(next && String(next.id) === id ? [] : [id]);
    for (const video of [next, ...recommendations, ...queue]) {
      if (!video || seen.has(String(video.id))) continue;
      seen.add(String(video.id));
      const card = node('a','end-card');
      const queued = queue.some(item => String(item.id) === String(video.id));
      card.href = queued ? playbackUrl(video) : '/video/' + encodeURIComponent(video.id);
      card.title = video.title;
      const cover = node('img');
      cover.alt = '';
      card.append(cover, node('span','',video.title));
      attachCover(cover,video.coverUrl || '/api/videos/' + encodeURIComponent(video.id) + '/cover',video.category);
      card.onclick = event => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        if (String(video.id) === id) playQueueVideo(video);
        else switchVideo(video.id,card.href);
      };
      cards.append(card);
      if (cards.children.length === 6) break;
    }
    endScreen.hidden = false;
    if (next && (queueIndex >= 0 || el('autoplay-next').checked)) {
      countdown.hidden = false;
      nextTimer = setTimeout(() => {
        closeEndScreen();
        playQueueVideo(next, { resumeHistory: false });
      }, countdownMs);
    }
  });
  await loadRelated();
}

function setupWatchHeatmap(player, { read, save, rows }) {
  const toggle = el('heatmap-toggle'), pin = el('heatmap-pin'), display = el('heatmap-display');
  let pinned = read('bili-heatmap-pinned', false) === true;
  toggle.checked = pinned;
  function render() {
    display.hidden = !toggle.checked;
    el('player-shell').classList.toggle('heatmap-pinned', pinned);
    pin.setAttribute('aria-pressed', String(pinned));
    pin.setAttribute('data-tooltip', pinned ? '关闭高能进度条常驻' : '打开高能进度条常驻');
    if (!toggle.checked) return;
    const duration = player.duration;
    const bins = Array.from({ length:50 }, () => 0);
    if (Number.isFinite(duration) && duration > 0) {
      for (const { timestamp } of rows()) {
        if (Number.isFinite(timestamp) && timestamp >= 0 && timestamp <= duration) {
          bins[Math.min(bins.length - 1, Math.floor(timestamp / duration * bins.length))]++;
        }
      }
    }
    const peak = Math.max(1, ...bins);
    const points = bins.map((count, index) => [index * 100 / (bins.length - 1), 32 - Math.sqrt(count / peak) * 30]);
    const curve = points.slice(1).map(([x, y], index) => {
      const [previousX, previousY] = points[index];
      const middle = (previousX + x) / 2;
      return ' C' + middle + ',' + previousY + ' ' + middle + ',' + y + ' ' + x + ',' + y;
    }).join('');
    el('heatmap-path').setAttribute('d', 'M0,32 L' + points[0].join(',') + curve + ' L100,32 Z');
  }
  pin.onclick = () => { pinned = !pinned; save('bili-heatmap-pinned', pinned); render(); };
  toggle.onchange = () => {
    if (!toggle.checked && pinned) { pinned = false; save('bili-heatmap-pinned', false); }
    render();
  };
  player.addEventListener('durationchange', render);
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    const saved = read('bili-heatmap-pinned', false) === true;
    if (saved === pinned) return;
    pinned = saved;
    toggle.checked = saved;
    render();
  });
  render();
  return render;
}

function setupPlayerControlsIdle(shell) {
  let timer;
  const interacting = () => shell.querySelectorAll('.danmaku-report[open]').length > 0 || Array.from(shell.querySelectorAll('.hover-panel')).some(panel => {
    const style = getComputedStyle(panel);
    return style.display !== 'none' && style.visibility === 'visible' && Number(style.opacity) > 0;
  });
  function wake() {
    clearTimeout(timer);
    shell.classList.remove('fullscreen-idle', 'controls-idle');
    if (shell.classList.contains('scroll-mini')) return;
    const fullscreen = shell.classList.contains('fullscreen-layout');
    timer = setTimeout(() => {
      if (interacting() || shell.querySelectorAll('.seek:active, #play-time-input:focus, .player-controls :focus-visible, .trial-tip :focus-visible').length) { wake(); return; }
      shell.classList.add(fullscreen ? 'fullscreen-idle' : 'controls-idle');
    }, 2000);
  }
  for (const event of ['pointerenter', 'pointermove', 'pointerdown', 'keydown', 'focusin', 'focusout']) shell.addEventListener(event, wake);
  window.addEventListener('pagehide', () => clearTimeout(timer), { once:true });
  return wake;
}

function setupDanmakuTracks(overlay) {
  const active = new Map();
  const gap = 6;

  function clear() {
    active.clear();
    overlay.replaceChildren();
  }

  function remove(line) {
    active.delete(line);
    line.remove();
  }

  function add(line, mode, travelSeconds, end, elapsed = 0) {
    const width = overlay.clientWidth, height = overlay.clientHeight;
    if (!width || !height) return false;
    const entrance = overlay.getBoundingClientRect().left + width;
    line.dataset.mode = mode;
    overlay.append(line);
    const lineWidth = line.offsetWidth, lineHeight = line.offsetHeight;
    const step = lineHeight + gap;
    const scrolling = mode === 'scroll';
    const duration = travelSeconds * (1 + lineWidth / width);
    if (scrolling && elapsed >= duration) {
      line.remove();
      return false;
    }
    const left = entrance - width * elapsed / travelSeconds;
    const occupied = [...active];
    const laneDepth = Math.min(height, Math.max(lineHeight, height * Number(overlay.dataset.trackRatio || 1)));
    for (let offset = 0; offset + lineHeight <= laneDepth; offset += step) {
      const top = mode === 'bottom' ? height - lineHeight - offset : offset;
      const overlaps = occupied.some(([other, track]) => {
        if (top >= track.bottom + gap || top + lineHeight + gap <= track.top) return false;
        // Compare with the restored left edge, not just the entrance to the lane.
        return !scrolling || !track.scrolling || other.getBoundingClientRect().right + gap > left;
      });
      if (overlaps) continue;
      line.style.top = top + 'px';
      line.style.setProperty('--danmaku-travel', width + 'px');
      if (scrolling) {
        line.style.animationDuration = duration + 's';
        if (elapsed) line.style.animationDelay = -elapsed + 's';
      }
      const availableHeight = height - lineHeight;
      const position = availableHeight > 0 ? top / availableHeight : Number(mode === 'bottom');
      active.set(line, { scrolling, top, bottom: top + lineHeight, position, end });
      line.addEventListener('animationend', () => remove(line));
      return true;
    }
    line.remove();
    return false;
  }

  function expireFixed(time) {
    for (const [line, track] of active) if (track.end !== undefined && time >= track.end) remove(line);
  }

  function resize() {
    const width = overlay.clientWidth, height = overlay.clientHeight;
    if (!width || !height) return;
    for (const [line, track] of active) {
      const lineHeight = line.offsetHeight;
      track.top = track.position * Math.max(0, height - lineHeight);
      track.bottom = track.top + lineHeight;
      line.style.top = track.top + 'px';
      if (track.scrolling) line.style.setProperty('--danmaku-travel', width + 'px');
    }
  }

  return { add, clear, expireFixed, remove, resize };
}
