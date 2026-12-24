function savedUploadDraftKey(token) {
  return 'studio-upload-saved:' + account.uid + ':' + token;
}

function savedUploadDrafts() {
  const drafts = new Map();
  const prefixes = ['studio-upload-saved:' + account.uid + ':', 'studio-upload-draft:' + account.uid + ':'];
  try {
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (!prefixes.some(prefix => key?.startsWith(prefix))) continue;
      try {
        const draft = JSON.parse(localStorage.getItem(key));
        if (draft?.version !== 1 || draft.editId || !draft.saved || !/^[a-f0-9]{32}$/.test(draft.token)
            || !draft.fields || !Array.isArray(draft.tags)) continue;
        if (!drafts.has(draft.token) || key.startsWith(prefixes[0])) drafts.set(draft.token, draft);
      } catch { /* Ignore one damaged draft without hiding the others. */ }
    }
  } catch { /* Browsers may disable local storage. */ }
  return [...drafts.values()];
}

function savedUploadDraftUrl(draft) {
  const params = new URLSearchParams({ draft: draft.token });
  if (draft.editId) params.set('edit', draft.editId);
  return '/studio/upload?' + params;
}

function removeSavedUploadDraft(draft) {
  const keys = [savedUploadDraftKey(draft.token),
    'studio-upload-draft:' + account.uid + ':' + (draft.editId || 'new')];
  for (const key of keys) {
    const value = JSON.parse(localStorage.getItem(key) || 'null');
    if (value?.token === draft.token) localStorage.removeItem(key);
  }
}

function uploadCollectionPicker(collection, collections) {
  collection.hidden = true;
  const picker = group('studio-join-picker upload-collection-picker');
  const trigger = action('请选择合集', () => setOpen(menu.hidden));
  trigger.className = 'studio-join-select';
  trigger.id = 'upload-collection-trigger';
  trigger.setAttribute('aria-label', '加入合集');
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  const menu = group('studio-join-options');
  menu.id = 'upload-collection-options';
  menu.hidden = true;
  menu.setAttribute('role', 'listbox');
  menu.setAttribute('aria-label', '选择合集');
  trigger.setAttribute('aria-controls', menu.id);
  const clear = action('清除', () => choose(''));
  clear.classList.add('upload-collection-clear');
  clear.setAttribute('aria-label', '清除所选合集');
  clear.hidden = true;
  const element = group('upload-collection-control', picker, clear);
  picker.append(trigger, menu, collection);
  let disposed = false, creating = false, dialog, toast, toastTimer;

  function setOpen(open) {
    menu.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
    if (open) (menu.querySelector('[aria-selected="true"]') || menu.firstChild)?.focus();
  }
  function sync() {
    const selected = collections.find(item => String(item.id) === collection.value);
    if (!selected) collection.value = '';
    trigger.textContent = selected?.title || '请选择合集';
    trigger.classList.toggle('has-value', Boolean(selected));
    clear.hidden = !selected;
    for (const option of menu.querySelectorAll('[role="option"]'))
      option.setAttribute('aria-selected', String(Boolean(selected) && option.dataset.id === collection.value));
  }
  function choose(id) {
    collection.value = id;
    sync();
    setOpen(false);
    collection.dispatchEvent(new Event('change', { bubbles: true }));
    trigger.focus();
  }
  function addChoice(item) {
    const option = action(item.title, () => choose(String(item.id)));
    option.className = 'studio-join-option';
    option.dataset.id = String(item.id);
    option.setAttribute('role', 'option');
    option.setAttribute('aria-selected', 'false');
    menu.append(option);
  }
  const createOption = action('', openCreate);
  createOption.className = 'studio-join-option is-create';
  createOption.setAttribute('role', 'option');
  createOption.setAttribute('aria-selected', 'false');
  createOption.append(node('span', 'studio-join-plus', '＋'), node('span', '', '创建合集'));
  menu.append(createOption);
  collections.forEach(addChoice);
  const empty = node('p', 'upload-collection-empty', '暂无合集，可点击上方创建');
  empty.hidden = collections.length > 0;
  menu.append(empty);
  collection.addEventListener('change', sync);
  picker.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !menu.hidden) {
      event.preventDefault(); event.stopPropagation(); setOpen(false); trigger.focus();
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      if (menu.hidden) { setOpen(true); return; }
      const options = [...menu.querySelectorAll('[role="option"]')];
      const index = options.indexOf(document.activeElement);
      options[event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 :
        (index + (event.key === 'ArrowUp' ? -1 : 1) + options.length) % options.length]?.focus();
    }
  });
  const outside = event => { if (!picker.contains(event.target)) setOpen(false); };
  document.addEventListener('click', outside);
  picker.addEventListener('focusout', event => { if (!picker.contains(event.relatedTarget)) setOpen(false); });

  function openCreate() {
    if (disposed || creating || dialog?.open) return;
    setOpen(false);
    const modal = collectionDialog('创建合集');
    dialog = modal.dialog;
    dialog.classList.add('studio-join-collection', 'is-creating-collection');
    const form = node('form', 'studio-create-collection-form');
    const title = node('input', 'studio-input');
    title.required = true; title.maxLength = 20;
    title.placeholder = '请输入标题，创建合集';
    title.setAttribute('aria-label', '合集名称');
    const length = node('span', 'studio-create-length', '0/20');
    length.setAttribute('aria-hidden', 'true');
    const create = action('创建并加入', () => {}, true);
    create.type = 'submit'; create.disabled = true;
    title.oninput = () => {
      length.textContent = title.value.length + '/20';
      create.disabled = creating || !title.value.trim();
    };
    dialog.addEventListener('cancel', event => { if (creating) event.preventDefault(); });
    dialog.addEventListener('close', () => { if (!disposed) trigger.focus(); }, { once: true });
    form.append(group('studio-create-field', title, length), modal.error,
      group('studio-join-actions', create, modal.close));
    form.onsubmit = async event => {
      event.preventDefault();
      const name = title.value.trim();
      if (creating || !name) return;
      if (name.length > 20) { modal.error.textContent = '合集名称最多 20 字'; return; }
      creating = true;
      create.disabled = title.disabled = modal.close.disabled = true;
      modal.error.textContent = '';
      try {
        const created = await fanMutation('/api/interactions/me/collections?source=upload', 'POST', { title: name });
        if (disposed) return;
        const item = { id: String(created.id), title: created.title };
        collections.push(item);
        const option = node('option', '', item.title); option.value = item.id;
        collection.append(option);
        addChoice(item); empty.hidden = true;
        choose(item.id);
        dialog.close();
        clearTimeout(toastTimer); toast?.remove();
        toast = group('studio-collection-toast', node('span', '', '合集创建成功'));
        toast.setAttribute('role', 'status'); toast.setAttribute('popover', 'manual');
        document.body.append(toast);
        if (toast.showPopover) toast.showPopover();
        else toast.classList.add('upload-collection-toast-fallback');
        toastTimer = setTimeout(() => toast?.remove(), 2500);
      } catch (error) {
        if (!disposed) modal.error.textContent = error.message || '创建失败，请重试';
      } finally {
        creating = false; title.disabled = modal.close.disabled = false; title.oninput();
      }
    };
    dialog.append(form); dialog.showModal(); title.focus();
  }
  sync();
  return { element, sync, dispose() {
    disposed = true; document.removeEventListener('click', outside);
    collection.removeEventListener('change', sync);
    clearTimeout(toastTimer); toast?.remove();
    if (dialog?.open) dialog.close();
  } };
}

async function uploadVideo() {
  if (account.level !== 'Lv2') {
    return [panel(node('h2', '', '视频投稿需要 Lv2'),
      node('p', 'studio-muted', '当前账号等级为 ' + account.level + '。'),
      link('/studio/videos', '查看稿件管理', 'studio-btn'))];
  }
  const submissionToken = new URLSearchParams(location.search).get('submission');
  if (submissionToken && /^[a-f0-9]{32}$/.test(submissionToken)) {
    if (new URLSearchParams(location.search).get('view') === 'progress') {
      location.replace('/studio/videos?state=pending');
      return [];
    }
    return [uploadSubmissionComplete(submissionToken)];
  }
  const editId = new URLSearchParams(location.search).get('edit');
  const original = editId ? await api('/videos/' + encodeURIComponent(editId) + '/edit') : null;
  const [categories, collections] = await Promise.all([api('/api/categories'), api('/collections')]);
  const draftKey = 'studio-upload-draft:' + account.uid + ':' + (editId || 'new');
  let recoveredTask;
  let recoveringFile = false;
  let partHashes = {};
  let savedCover;
  let savedCoverBlob;
  let submitted = false;
  let draftSaveVersion = 0;
  let draftSaved = false;
  let draftSavedAt;
  let selectionVersion = 0;
  const status = node('p', 'upload-status');
  status.setAttribute('role', 'status');
  const fileInput = node('input');
  fileInput.type = 'file';
  fileInput.accept = '.mp4,video/mp4';
  fileInput.hidden = true;
  const coverInput = node('input', 'studio-input');
  coverInput.type = 'file';
  coverInput.accept = '.jpg,.jpeg,.png,image/jpeg,image/png';
  function chooseNewVideo() { recoveringFile = false; fileInput.click(); }
  const choose = action('上传视频', chooseNewVideo, true);
  const title = node('input', 'studio-input');
  title.required = true;
  title.maxLength = 80;
  title.placeholder = '请输入视频标题';
  const description = node('textarea', 'studio-input');
  description.maxLength = 5000;
  description.placeholder = '填写更全面的相关信息，让更多的人找到你的视频吧';
  const category = select('投稿分区', [['', '请选择分区'], ...categories.map(item => [item.id, item.name])], '');
  category.required = true;
  const collection = select('加入合集', [['', '请选择合集'], ...collections.map(item => [item.id, item.title])], '');
  const collectionPicker = uploadCollectionPicker(collection, collections);
  const collectionField = uploadField('加入合集', collectionPicker.element);
  const statements = [['1', '内容无需标注'], ['2', '含AI生成内容'], ['3', '含虚构演绎内容'],
    ['4', '内容含营销信息'], ['5', '个人观点，仅供参考'], ['6', '内容为转载']];
  const statement = select('创作声明', statements, '1');
  statement.hidden = true;
  const statementMenu = group('upload-statement-menu');
  statementMenu.hidden = true;
  statementMenu.id = 'upload-statement-menu';
  statementMenu.setAttribute('role', 'listbox');
  const statementButton = action(statements[0][1], () => {
    statementMenu.hidden = !statementMenu.hidden;
    statementButton.setAttribute('aria-expanded', String(!statementMenu.hidden));
  });
  statementButton.setAttribute('aria-haspopup', 'listbox');
  statementButton.setAttribute('aria-expanded', 'false');
  statementButton.setAttribute('aria-controls', statementMenu.id);
  const statementPicker = group('upload-statement-picker', statement, statementButton, statementMenu);
  function closeStatementMenu() {
    statementMenu.hidden = true;
    statementButton.setAttribute('aria-expanded', 'false');
  }
  for (const [value, text] of statements) {
    const option = action(text, () => {
      statement.value = value;
      statementButton.textContent = text;
      statementMenu.querySelectorAll('button').forEach(item => item.setAttribute('aria-selected', String(item === option)));
      closeStatementMenu();
      statementButton.focus();
    });
    option.setAttribute('role', 'option');
    option.setAttribute('aria-selected', String(value === '1'));
    statementMenu.append(option);
  }
  statementPicker.addEventListener('keydown', event => {
    const options = [...statementMenu.querySelectorAll('button')];
    if (event.key === 'Escape') { closeStatementMenu(); statementButton.focus(); }
    if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      statementMenu.hidden = false;
      statementButton.setAttribute('aria-expanded', 'true');
      const index = options.indexOf(document.activeElement);
      options[(index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length].focus();
    }
  });
  const outsideStatement = event => { if (!statementPicker.contains(event.target)) closeStatementMenu(); };
  document.addEventListener('click', outsideStatement);
  statementPicker.addEventListener('focusout', event => { if (!statementPicker.contains(event.relatedTarget)) closeStatementMenu(); });
  const tags = [...(original?.tags || [])];
  const tagInput = node('input', 'upload-tag-input');
  tagInput.placeholder = '按回车键Enter创建标签';
  tagInput.setAttribute('aria-label', '视频标签');
  const tagChips = group('upload-tag-chips');
  const tagCount = node('span', 'upload-tag-count');
  const tagError = node('p', 'upload-tag-error');
  tagError.id = 'upload-tag-error';
  tagError.setAttribute('role', 'status');
  tagInput.setAttribute('aria-describedby', tagError.id);
  const tagBox = group('upload-tags-box', tagChips, tagInput, tagCount);
  function renderTags() {
    tagChips.replaceChildren(...tags.map((tag, index) => {
      const remove = action('×', () => { tags.splice(index, 1); tagError.textContent = ''; renderTags(); tagInput.focus(); });
      remove.setAttribute('aria-label', '删除标签 ' + tag);
      return group('upload-tag-chip', node('span', '', tag), remove);
    }));
    tagCount.textContent = '还可以添加' + (10 - tags.length) + '个标签';
  }
  function addTag() {
    const value = tagInput.value.trim().normalize('NFC');
    if (!value) return true;
    if ([...value].length > 50) { tagError.textContent = '每个标签最多 50 字'; return false; }
    if (tags.some(tag => tag.toLocaleLowerCase() === value.toLocaleLowerCase())) { tagInput.value = ''; return true; }
    if (tags.length >= 10) { tagError.textContent = '最多添加 10 个标签'; return false; }
    tags.push(value);
    tagInput.value = '';
    tagError.textContent = '';
    renderTags();
    return true;
  }
  tagInput.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Enter') { event.preventDefault(); addTag(); }
    if (event.key === 'Backspace' && !tagInput.value && tags.length) { tags.pop(); renderTags(); }
  });
  tagInput.addEventListener('blur', addTag);
  renderTags();
  const visibility = node('input');
  visibility.type = 'hidden';
  visibility.value = 'public';
  const visibilityOptions = group('upload-visibility', visibility);
  visibilityOptions.setAttribute('role', 'radiogroup');
  const visibilityRadios = [];
  for (const [value, text] of [['public', '公开可见'], ['private', '仅自己可见']]) {
    const radio = node('input');
    radio.type = 'radio';
    radio.name = 'upload-visibility';
    radio.value = value;
    radio.checked = value === visibility.value;
    radio.addEventListener('change', () => { if (radio.checked) visibility.value = value; });
    visibilityRadios.push(radio);
    const label = node('label');
    label.append(radio, node('span', '', text));
    const option = group('upload-visibility-option', label);
    visibilityOptions.append(option);
    if (value === 'private') {
      const note = node('span', 'upload-visibility-note', '将不支持分享、商业推广和充电设置');
      note.id = 'upload-private-note';
      radio.setAttribute('aria-describedby', note.id);
      option.append(note);
    }
  }
  function syncVisibility() {
    visibilityRadios.forEach(radio => { radio.checked = radio.value === visibility.value; });
  }
  const submit = node('button', 'studio-btn studio-primary', '立即投稿');
  const draftNotice = node('p', 'upload-draft-notice');
  draftNotice.setAttribute('role', 'status');
  const saveDraft = action('存草稿', async () => {
    if (editId || busy || submitted || leaving) return;
    saveDraft.disabled = true;
    draftNotice.textContent = '';
    try {
      draftSaved = true;
      draftSavedAt = new Date().toISOString();
      await persistDraft();
      const saved = JSON.parse(localStorage.getItem(draftKey) || 'null');
      if (!saved?.saved || saved.token !== token) throw new Error('草稿保存失败，请重试。');
      await navigateStudio('/studio/videos?state=draft');
    } catch (error) { draftNotice.textContent = error.message; }
    finally { saveDraft.disabled = false; }
  });
  const progress = node('progress', 'upload-progress');
  progress.max = 1;
  progress.value = 0;
  progress.setAttribute('aria-label', '视频上传进度');
  progress.hidden = true;
  const percentage = node('span', 'upload-percentage', '0%');
  const transferMetrics = node('p', 'upload-transfer-metrics');
  let activeRequest;
  let paused = false;
  let uploadPayload;
  let uploadRunning = false;
  let finalizing = false;
  let leaving = false;
  let multipartReady = false;
  let confirmedBytes = 0;
  let latestTransfer = { loaded: 0, total: 0, started: 0 };
  const pauseUpload = action('', () => {
    if (paused) { if (!uploadRunning) { paused = false; runUpload(); } return; }
    if (!uploadRunning || !hasIncompleteVideo()) return;
    paused = true;
    activeRequest?.abort();
    status.textContent = '已暂停，已完成的分片保留在 OSS，点击继续上传。';
    fileState.textContent = '已暂停';
    renderTransfer();
  });
  const refreshUpload = action('', async () => {
    refreshUpload.disabled = true;
    try { await refreshTransfer(); }
    catch (error) { status.textContent = error.message; }
    finally { refreshUpload.disabled = !multipartReady; }
  });
  const replaceVideo = action('', chooseNewVideo);
  replaceVideo.classList.add('upload-replace-video');
  replaceVideo.append(uploadControlIcon('refresh'), node('span', '', '更换视频'));
  pauseUpload.append(uploadControlIcon('pause'));
  pauseUpload.title = '暂停上传';
  pauseUpload.setAttribute('aria-label', pauseUpload.title);
  refreshUpload.append(uploadControlIcon('refresh'));
  pauseUpload.disabled = true;
  refreshUpload.disabled = true;
  refreshUpload.title = '刷新当前上传进度';
  refreshUpload.setAttribute('aria-label', '刷新当前上传进度');
  function renderTransfer() {
    const { loaded, total, started } = latestTransfer;
    const speed = started ? Math.max(0, loaded - (latestTransfer.baseline || 0)) / Math.max((performance.now() - started) / 1000, 0.1) : 0;
    const mb = bytes => (bytes / 1024 / 1024).toFixed(1) + ' MB';
    percentage.textContent = Math.floor(progress.value * 100) + '%';
    transferMetrics.textContent = '已经上传：' + mb(loaded) + ' / ' + mb(total)
      + (paused ? ' · 已暂停' : speed > 0 && progress.value < 1
        ? ' · 当前速度：' + mb(speed) + '/s · 预计剩余：' + Math.ceil((total - loaded) / speed) + ' 秒' : '');
    pauseUpload.replaceChildren(uploadControlIcon(paused ? 'resume' : 'pause'));
    pauseUpload.title = paused ? '继续上传' : '暂停上传';
    pauseUpload.setAttribute('aria-label', pauseUpload.title);
    pauseUpload.disabled = !selected || !hasIncompleteVideo() || (paused ? uploadRunning : !uploadRunning);
    replaceVideo.disabled = busy || uploadRunning;
  }

  const preview = node('video');
  preview.controls = true;
  preview.muted = true;
  preview.preload = 'auto';
  preview.playsInline = true;
  const fileName = node('strong');
  const fileMeta = node('p', 'studio-muted');
  const coverPreview = node('img', 'upload-cover-image');
  coverPreview.alt = '视频封面预览';
  coverPreview.hidden = true;
  const titleCount = node('span', 'upload-count', '0 / 80');
  title.addEventListener('input', () => { titleCount.textContent = title.value.length + ' / 80'; });
  coverInput.hidden = true;
  const frameList = group('upload-frame-list');
  const frameStatus = node('p', 'studio-muted', '正在读取视频帧…');
  const frameSlider = node('input');
  frameSlider.type = 'range';
  frameSlider.min = 0;
  frameSlider.max = 0;
  frameSlider.step = 0.1;
  frameSlider.value = 0;
  frameSlider.setAttribute('aria-label', '选择视频帧时间');
  const frameTime = node('span', 'studio-muted', '00:00');
  const capture = action('使用当前画面', () => captureCurrentFrame());
  capture.disabled = true;
  const coverDialog = node('dialog', 'upload-cover-dialog');
  coverDialog.setAttribute('aria-label', '封面制作');
  const dialogImage = node('img', 'upload-dialog-image');
  dialogImage.alt = '所选封面预览';
  dialogImage.hidden = true;
  const dialogFrames = group('upload-dialog-frames');
  const dialogVideoSlot = group('upload-dialog-video');
  const dialogHeader = group('upload-dialog-header', node('h2', '', '封面制作'), action('关闭', () => closeCoverDialog(false)));
  const dialogBody = group('upload-dialog-body',
    group('upload-dialog-sidebar', node('h3', '', '视频帧'), dialogFrames, action('上传封面', () => coverInput.click()), node('p', 'studio-muted', '支持 JPG、PNG，大小不超过 5 MB')),
    group('upload-dialog-workspace', node('h3', '', '封面预览'), dialogImage, dialogVideoSlot,
      group('upload-frame-controls', frameSlider, frameTime, capture)));
  coverDialog.append(dialogHeader, dialogBody, group('upload-dialog-footer', action('取消', () => closeCoverDialog(false)), action('完成', () => closeCoverDialog(true), true)));
  const coverBox = group('upload-cover-picker',
    group('upload-cover-top', coverPreview, action('添加封面', () => openCoverDialog()), coverInput),
    group('upload-frame-recommendations', node('p', '', '以下为视频推荐封面，点击画面选择'), frameList, frameStatus));
  const fields = group('upload-fields', node('h2', '', '基本设置'),
    uploadField('封面', coverBox),
    uploadField('标题', group('upload-title-input', title, titleCount)),
    uploadField('创作声明', statementPicker), uploadField('分区', category),
    uploadField('标签', group('upload-tags-control', tagBox, tagError)),
    uploadField('简介', description), collectionField, uploadField('可见范围', visibilityOptions),
    group('studio-tools upload-submit-actions', ...(!editId ? [saveDraft] : []), submit), draftNotice);
  const fileState = node('small', '', '正在读取视频…');
  const fileCardTitle = node('span');
  const fileCard = group('upload-file-card', fileCardTitle, fileState);
  const videoDetails = node('details', 'upload-video-details');
  videoDetails.append(node('summary', '', '预览视频 / 选择画面'), preview);
  const fileIcon = svg('svg', { viewBox: '0 0 28 38', 'aria-hidden': 'true', class: 'upload-file-icon' });
  fileIcon.append(svg('path', { d: 'M3 0H19L28 9V35Q28 38 25 38H3Q0 38 0 35V3Q0 0 3 0Z', fill: 'currentColor' }),
    svg('path', { d: 'M19 1V9H27M10 15L19 21L10 27Z', fill: '#fff' }));
  const transfer = group('upload-transfer', group('upload-file-cards', fileCard),
    group('upload-file-summary', fileIcon, group('upload-file-copy', fileName, fileMeta, transferMetrics),
      group('upload-transfer-actions', percentage, pauseUpload, refreshUpload, replaceVideo)),
    group('upload-progress-track', progress), status, videoDetails);
  const recoveryMessage = node('p', 'studio-muted');
  const recovery = group('upload-recovery', recoveryMessage, action('重新选择原视频', () => {
    recoveringFile = true;
    fileInput.click();
  }));
  recovery.hidden = true;
  transfer.append(recovery);
  const form = node('form', 'upload-form');
  const waitingImage = node('img', 'upload-wait-image');
  waitingImage.src = '/assets/upload-success-hd.png';
  waitingImage.alt = '';
  const cancelAutoSubmit = action('取消自动提交', () => {
    busy = false;
    uploadPayload = undefined;
    fields.hidden = false;
    waiting.hidden = true;
    videoDetails.hidden = false;
    footer.hidden = false;
    submit.disabled = false;
    renderTransfer();
    title.focus({ preventScroll: true });
  });
  const waiting = group('upload-wait', waitingImage,
    group('upload-wait-message', node('span', '', '等待视频上传完后会自动提交，请勿关闭当前页面'), cancelAutoSubmit));
  waiting.setAttribute('aria-live', 'polite');
  waiting.hidden = true;
  form.append(transfer, fields, waiting);
  form.hidden = true;

  const mark = svg('svg', { viewBox: '0 0 180 140', 'aria-hidden': 'true' });
  mark.append(svg('path', { d: 'M42 125C-3 125-8 76 25 63C24 37 42 20 66 20C94-17 153 0 153 51C192 62 190 125 147 125H105V96H115Q122 96 117 89L96 64Q90 57 84 64L63 89Q58 96 65 96H75V125Z' }));
  const drop = group('upload-drop', mark, node('p', '', '点击上传或将视频拖拽到此区域'), choose);
  drop.tabIndex = 0;
  drop.setAttribute('role', 'button');
  drop.setAttribute('aria-label', '选择或拖拽上传视频');
  drop.onclick = event => { if (!event.target.closest('button')) chooseNewVideo(); };
  drop.onkeydown = event => { if (event.target === drop && ['Enter', ' '].includes(event.key)) { event.preventDefault(); chooseNewVideo(); } };
  const guidance = group('upload-guidance',
    group('upload-spec upload-spec-size', node('strong', '', '视频大小'), node('p', '', '视频大小5 GB以内，时长10小时以内')),
    group('upload-spec upload-spec-format', node('strong', '', '视频格式'), node('p', '', '推荐上传 MP4 格式，使用 H.264 编码')),
    group('upload-spec upload-spec-resolution', node('strong', '', '视频分辨率'), node('p', '', '推荐分辨率：1080P、4K，高分辨率更清晰流畅～')));
  const tab = group('upload-tabs', node('span', 'upload-active-tab', '视频投稿'));
  const footer = node('p', 'upload-agreement', '上传视频，即表示您已同意使用协议与社区公约，请勿上传色情、反动等违规视频。');
  const result = panel(tab, guidance, drop, fileInput, form, footer, coverDialog);
  // Keep validation visible before a file has been selected as well.
  const initialStatus = node('p', 'upload-status');
  drop.after(initialStatus);
  const statusObserver = new MutationObserver(() => { initialStatus.textContent = form.hidden ? status.textContent : ''; });
  statusObserver.observe(status, { childList: true, characterData: true, subtree: true });
  result.classList.add('studio-upload-page');

  let selected;
  let source;
  let token;
  let busy = false;
  let suppliedCover;
  let autoCover;
  let frameGeneration = 0;
  const frameUrls = [];
  let coverBeforeDialog;
  function openCoverDialog() {
    if (busy || (!selected && !original && !recoveredTask)) return;
    coverBeforeDialog = { suppliedCover, autoCover, selectedFrame: frameList.querySelector('[aria-pressed="true"]') };
    dialogVideoSlot.append(preview);
    coverDialog.showModal();
  }
  function closeCoverDialog(save) {
    preview.pause();
    videoDetails.append(preview);
    videoDetails.open = false;
    if (!save && coverBeforeDialog) {
      suppliedCover = coverBeforeDialog.suppliedCover;
      autoCover = coverBeforeDialog.autoCover;
      if (suppliedCover || autoCover) showCover(suppliedCover || autoCover);
      else if (original && !selected) {
        coverPreview.src = '/api/studio/videos/' + encodeURIComponent(original.id) + '/cover';
        dialogImage.src = coverPreview.src;
        coverPreview.hidden = false; dialogImage.hidden = false;
      } else { coverPreview.hidden = true; dialogImage.hidden = true; }
      frameList.querySelectorAll('button').forEach(item => item.setAttribute('aria-pressed', String(item === coverBeforeDialog.selectedFrame)));
    }
    coverDialog.close();
  }
  coverDialog.addEventListener('cancel', event => { event.preventDefault(); closeCoverDialog(false); });

  function selectVideo(file, restoring = false) {
    if (!file || busy || uploadRunning) return;
    if (!/\.mp4$/i.test(file.name) || file.size === 0 || file.size > 5 * 1024 * 1024 * 1024) {
      status.textContent = '请选择不超过 5 GB 的 MP4 视频。';
      return;
    }
    const uploadLocation = new URL(location.href);
    if (uploadLocation.searchParams.has('new')) {
      uploadLocation.searchParams.delete('new');
      history.replaceState(null, '', uploadLocation.pathname + uploadLocation.search);
    }
    selectionVersion++;
    if (source) URL.revokeObjectURL(source);
    if (!title.value || title.value === selected?.name.replace(/\.mp4$/i, '').slice(0, 80)) {
      title.value = file.name.replace(/\.mp4$/i, '').slice(0, 80);
    }
    selected = file;
    if (!restoring) {
      draftSaved = false;
      paused = false;
      recoveredTask = null;
      partHashes = {};
      savedCover = undefined;
      savedCoverBlob = undefined;
      multipartReady = false;
      confirmedBytes = 0;
      progress.hidden = true;
      progress.value = 0;
      transferMetrics.textContent = '';
      percentage.textContent = '0%';
      refreshUpload.disabled = true;
      token = Array.from(crypto.getRandomValues(new Uint8Array(16)),
        byte => byte.toString(16).padStart(2, '0')).join('');
      autoCover = null;
      suppliedCover = null;
    }
    recovery.hidden = true;
    coverInput.value = '';
    coverPreview.hidden = !(suppliedCover || autoCover);
    capture.disabled = true;
    frameSlider.max = 0;
    frameSlider.value = 0;
    frameList.replaceChildren();
    dialogFrames.replaceChildren();
    frameUrls.splice(0).forEach(url => URL.revokeObjectURL(url));
    frameGeneration++;
    frameStatus.textContent = '正在读取视频帧…';
    source = URL.createObjectURL(file);
    fileName.textContent = file.name;
    fileCardTitle.textContent = file.name.replace(/\.mp4$/i, '');
    fileState.textContent = '正在读取视频…';
    fileMeta.textContent = (file.size / 1024 / 1024).toFixed(1) + ' MB';
    status.textContent = '正在读取视频…';
    submit.disabled = true;
    form.hidden = false;
    guidance.hidden = true;
    result.classList.add('is-editing');
    tab.firstChild.textContent = '发布视频';
    titleCount.textContent = title.value.length + ' / 80';
    drop.hidden = true;
    const currentSource = source;
    preview.onloadeddata = () => {
      if (source !== currentSource || !preview.videoWidth || !Number.isFinite(preview.duration)) return;
      if (preview.duration <= 0 || preview.duration > 36000) {
        status.textContent = '视频时长应大于 0 秒且不超过 10 小时。';
        return;
      }
      preview.onloadeddata = null;
      frameSlider.max = Math.max(0, preview.duration - 0.1);
      capture.disabled = false;
      fileMeta.textContent = (file.size / 1024 / 1024).toFixed(1) + ' MB · ' + preview.videoWidth + ' × ' + preview.videoHeight + ' · ' + Math.ceil(preview.duration) + ' 秒';
      generateFrames(currentSource, frameGeneration);
      const canvas = node('canvas');
      const scale = Math.min(1, 1200 / Math.max(preview.videoWidth, preview.videoHeight));
      canvas.width = Math.max(1, Math.round(preview.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(preview.videoHeight * scale));
      const finishCover = blob => {
        if (source !== currentSource) return;
        autoCover ||= blob;
        if (autoCover && !suppliedCover) showCover(autoCover);
        if (!blob && !autoCover) status.textContent = '自动封面生成失败，可手动选择 JPG 或 PNG。';
        submit.disabled = false;
        persistDraft().catch(error => { status.textContent = error.message; });
      };
      try {
        canvas.getContext('2d').drawImage(preview, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(finishCover, 'image/jpeg', 0.85);
      } catch {
        finishCover(null);
      }
    };
    preview.onerror = () => {
      status.textContent = '浏览器无法预览这个文件，请尝试 H.264 编码的 MP4。';
      fileState.textContent = '视频读取失败，请更换视频';
    };
    preview.src = currentSource;
    persistDraft().catch(error => { status.textContent = error.message; });
    progress.hidden = false;
    runUpload();
  }

  fileInput.onchange = async () => {
    const file = fileInput.files[0];
    fileInput.value = '';
    const restore = recoveringFile;
    recoveringFile = false;
    if (!file) return;
    if (!restore) { selectVideo(file); return; }
    const restoreVersion = ++selectionVersion;
    const restoreToken = token;
    submit.disabled = true;
    try {
      status.textContent = '正在核对原视频和已上传分片…';
      await verifyRestoredVideo(file);
      if (restoreVersion !== selectionVersion || restoreToken !== token || leaving) return;
      selectVideo(file, true);
    } catch (error) {
      if (restoreVersion !== selectionVersion || restoreToken !== token || leaving) return;
      status.textContent = error.message;
      submit.disabled = true;
    }
  };
  let coverUrl;
  function showCover(blob) {
    if (coverUrl) URL.revokeObjectURL(coverUrl);
    coverUrl = URL.createObjectURL(blob);
    coverPreview.src = coverUrl;
    coverPreview.hidden = false;
    dialogImage.src = coverUrl;
    dialogImage.hidden = false;
  }
  function useFrame(blob, button) {
    if (busy) return;
    suppliedCover = null;
    coverInput.value = '';
    autoCover = blob;
    showCover(blob);
    frameList.querySelectorAll('button').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
    status.textContent = '已选择视频帧作为封面';
  }
  function frameBlob(video) {
    return new Promise(resolve => {
      const canvas = node('canvas');
      const scale = Math.min(1, 1200 / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      try {
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(resolve, 'image/jpeg', 0.85);
      } catch { resolve(null); }
    });
  }
  async function captureCurrentFrame() {
    if (busy || preview.seeking || preview.readyState < 2) return;
    const currentSource = source;
    const blob = await frameBlob(preview);
    if (currentSource !== source) return;
    if (blob) useFrame(blob);
    else status.textContent = '无法截取此画面，请选择其他时间或上传封面';
  }
  frameSlider.oninput = () => {
    if (busy) return;
    const time = Number(frameSlider.value);
    preview.pause();
    videoDetails.open = true;
    preview.currentTime = time;
    frameTime.textContent = Math.floor(time / 60).toString().padStart(2, '0') + ':' + Math.floor(time % 60).toString().padStart(2, '0');
  };
  preview.addEventListener('timeupdate', () => {
    frameSlider.value = preview.currentTime;
    const time = preview.currentTime;
    frameTime.textContent = Math.floor(time / 60).toString().padStart(2, '0') + ':' + Math.floor(time % 60).toString().padStart(2, '0');
  });
  preview.addEventListener('seeking', () => { capture.disabled = true; });
  preview.addEventListener('seeked', () => { capture.disabled = busy; });
  async function generateFrames(url, generation) {
    const reader = node('video');
    reader.muted = true;
    reader.preload = 'auto';
    const waitFor = event => new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(false), 12000);
      const finish = ok => {
        clearTimeout(timer);
        reader.removeEventListener(event, success);
        reader.removeEventListener('error', failure);
        ok ? resolve() : reject(new Error('frame'));
      };
      const success = () => finish(true);
      const failure = () => finish(false);
      reader.addEventListener(event, success, { once: true });
      reader.addEventListener('error', failure, { once: true });
    });
    try {
      const loaded = waitFor('loadeddata');
      reader.src = url;
      await loaded;
      for (let i = 0; i < 5; i++) {
        if (generation !== frameGeneration) return;
        const time = Math.min(reader.duration - 0.01, reader.duration * (i + 0.5) / 5);
        if (Math.abs(reader.currentTime - time) > 0.001) {
          const seeked = waitFor('seeked');
          reader.currentTime = time;
          await seeked;
        }
        const blob = await frameBlob(reader);
        if (generation !== frameGeneration) return;
        if (!blob) continue;
        const image = node('img');
        const frameUrl = URL.createObjectURL(blob);
        frameUrls.push(frameUrl);
        image.src = frameUrl;
        image.alt = '第 ' + time.toFixed(1) + ' 秒画面';
        const button = action('', () => useFrame(blob, button));
        button.setAttribute('aria-label', '使用第 ' + time.toFixed(1) + ' 秒画面作为封面');
        button.setAttribute('aria-pressed', 'false');
        button.append(image, node('span', '', time.toFixed(1) + ' 秒'));
        frameList.append(button);
        const dialogButton = action('', () => useFrame(blob, button));
        dialogButton.append(image.cloneNode(), node('span', '', time.toFixed(1) + ' 秒'));
        dialogButton.setAttribute('aria-label', button.getAttribute('aria-label'));
        dialogFrames.append(dialogButton);
      }
      if (generation === frameGeneration) frameStatus.textContent = frameList.childElementCount ? '' : '可在封面制作中截取画面';
    } catch {
      if (generation === frameGeneration) frameStatus.textContent = '推荐帧读取失败，可在视频预览中截取或上传封面';
    } finally { reader.removeAttribute('src'); reader.load(); }
  }
  coverInput.onchange = () => {
    suppliedCover = coverInput.files[0] || null;
    if (suppliedCover && (!/\.(jpe?g|png)$/i.test(suppliedCover.name) || suppliedCover.size > 5 * 1024 * 1024)) {
      suppliedCover = null;
      coverInput.value = '';
      status.textContent = '请选择不超过 5 MB 的 JPG 或 PNG 封面。';
    } else {
      if (suppliedCover || autoCover) showCover(suppliedCover || autoCover);
      frameList.querySelectorAll('button').forEach(item => item.setAttribute('aria-pressed', 'false'));
      if (!submit.disabled) status.textContent = '';
    }
  };
  drop.ondragover = event => { event.preventDefault(); drop.classList.add('dragging'); };
  drop.ondragleave = () => drop.classList.remove('dragging');
  drop.ondrop = event => {
    event.preventDefault();
    drop.classList.remove('dragging');
    selectVideo(event.dataTransfer.files[0]);
  };
  function hasIncompleteVideo() {
    const size = selected?.size || recoveredTask?.file.size || 0;
    return !submitted && size > 0 && confirmedBytes < size;
  }
  function confirmUploadLeave(event) {
    if (!hasIncompleteVideo()) return;
    event.preventDefault();
    event.returnValue = '';
  }
  function discardIncompleteUpload() {
    if (!hasIncompleteVideo()) return;
    leaving = true;
    draftSaveVersion++;
    activeRequest?.abort();
    try { removeSavedUploadDraft({ token, editId }); }
    catch { /* Local storage may be unavailable while the page is closing. */ }
  }
  window.addEventListener('beforeunload', confirmUploadLeave);
  window.addEventListener('pagehide', discardIncompleteUpload);
  result.addEventListener('studio:leave', () => {
    window.removeEventListener('beforeunload', confirmUploadLeave);
    window.removeEventListener('pagehide', discardIncompleteUpload);
    persistDraft().catch(() => {});
    statusObserver.disconnect();
    leaving = true;
    paused = false;
    activeRequest?.abort();
    document.removeEventListener('click', outsideStatement);
    collectionPicker.dispose();
    if (coverDialog.open) closeCoverDialog(true);
    frameGeneration++;
    frameUrls.splice(0).forEach(url => URL.revokeObjectURL(url));
    if (coverUrl) URL.revokeObjectURL(coverUrl);
    if (!source) return;
    URL.revokeObjectURL(source);
    source = undefined;
    preview.removeAttribute('src');
  });

  form.onsubmit = async event => {
    event.preventDefault();
    if (recoveredTask && !selected && !recoveredTask.complete) {
      status.textContent = '请先重新选择原视频，再继续上传。';
      return;
    }
    if ((!selected && !original && !recoveredTask?.complete) || busy) return;
    if (!addTag() || !tags.length) {
      tagError.textContent ||= '请至少添加一个标签';
      tagInput.focus({ preventScroll: true });
      return;
    }
    const cover = suppliedCover || autoCover;
    if (!cover && !original) {
      status.textContent = '请先选择封面图片。';
      return;
    }
    busy = true;
    const payload = new FormData();
    for (const [key, input] of Object.entries({ title, description, category, collection, statement, visibility })) {
      payload.set(key, input.value);
    }
    if (selected || recoveredTask?.complete) payload.set('ossVideo', 'true');
    if (original) payload.set('editId', original.id);
    if (cover) payload.set('cover', cover, suppliedCover?.name || 'cover.jpg');
    payload.set('submission', token);
    payload.set('tags', JSON.stringify(tags));
    uploadPayload = payload;
    try { await persistDraft(); }
    catch (error) {
      busy = false;
      for (const control of form.elements) control.disabled = false;
      if (original) { statement.disabled = true; statementButton.disabled = true; }
      status.textContent = error.message;
      renderTransfer();
      return;
    }
    if (hasIncompleteVideo()) {
      fields.hidden = true;
      waiting.hidden = false;
      videoDetails.hidden = true;
      videoDetails.open = false;
      footer.hidden = true;
      preview.pause();
      renderTransfer();
      if (!paused) runUpload();
    } else await finishSubmission();
  };
  async function finishSubmission() {
    if (!busy || !uploadPayload || finalizing || submitted || leaving || hasIncompleteVideo()) return;
    finalizing = true;
    const payload = uploadPayload;
    try {
      const { token: csrf } = await api('/api/auth/csrf');
      if (!busy || uploadPayload !== payload || leaving) return;
      payload.set('background', 'true');
      const destination = new URL(location.href);
      destination.searchParams.set('submission', token);
      history.replaceState(null, '', destination.pathname + destination.search);
      submitted = true;
      setContent(uploadSubmissionComplete(token, payload, csrf));
    } catch (error) {
      if (leaving) return;
      cancelAutoSubmit.click();
      status.textContent = error.message;
    } finally {
      finalizing = false;
      if (busy && uploadPayload !== payload && !leaving) finishSubmission();
    }
  }
  async function persistDraft() {
    if (leaving || submitted || !token || (!selected && !recoveredTask && !original)) return;
    const saveVersion = ++draftSaveVersion;
    const saveToken = token;
    const cover = suppliedCover || autoCover;
    if (cover && cover !== savedCoverBlob) {
      const coverData = await new Promise(resolve => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => resolve(undefined);
        reader.readAsDataURL(cover);
      });
      if (leaving || saveVersion !== draftSaveVersion || saveToken !== token || submitted) return;
      savedCover = coverData;
      savedCoverBlob = cover;
    }
    const draft = {
      version: 1, token, multipartReady, partHashes, complete: !hasIncompleteVideo(), saved: !editId && draftSaved, editId,
      savedAt: draftSavedAt,
      file: selected ? { name: selected.name, size: selected.size, lastModified: selected.lastModified } : recoveredTask?.file || null,
      fields: { title: title.value, description: description.value, category: category.value, collection: collection.value,
        statement: statement.value, visibility: visibility.value }, tags: [...tags], cover: savedCover
    };
    function writeDraft() {
      const value = JSON.stringify(draft);
      localStorage.setItem(draftKey, value);
      if (draft.saved) localStorage.setItem(savedUploadDraftKey(draft.token), value);
    }
    try { writeDraft(); }
    catch {
      delete draft.cover;
      try {
        writeDraft();
        status.textContent = '任务已保存，浏览器空间不足，刷新后需要重新选择封面。';
      } catch {
        throw new Error('浏览器无法保存上传任务，请允许本站使用本地存储后重试。');
      }
    }
  }
  const saveFormDraft = () => {
    if (!busy) persistDraft().catch(error => { status.textContent = error.message; });
  };
  form.addEventListener('input', saveFormDraft);
  form.addEventListener('change', saveFormDraft);
  form.addEventListener('click', () => { queueMicrotask(saveFormDraft); });
  async function verifyRestoredVideo(file) {
    if (!recoveredTask || file.name !== recoveredTask.file.name || file.size !== recoveredTask.file.size) {
      throw new Error('请选择恢复任务对应的原视频。');
    }
    if (!multipartReady) return;
    const snapshot = await api('/upload/' + token + '/progress');
    await verifyUploadParts(file, snapshot, partHashes);
    confirmedBytes = snapshot.uploaded;
  }
  function setTransferProgress(loaded) {
    latestTransfer.loaded = loaded;
    const size = selected?.size || recoveredTask?.file.size;
    progress.value = size ? loaded / size : 0;
    renderTransfer();
  }
  async function refreshTransfer() {
    if (!multipartReady) return;
    const snapshot = await api('/upload/' + token + '/progress');
    confirmedBytes = snapshot.uploaded;
    if (recoveredTask && !selected) {
      recoveredTask.complete = snapshot.complete || snapshot.uploaded >= snapshot.size;
      submit.disabled = !recoveredTask.complete;
      recovery.hidden = recoveredTask.complete;
      recoveryMessage.textContent = recoveredTask.complete ? ''
        : '上传任务已恢复，重新选择原视频后可继续上传。';
      if (recoveredTask.complete) fileState.textContent = '上传完成';
    }
    if (!activeRequest || paused) setTransferProgress(snapshot.uploaded);
    if (paused) status.textContent = snapshot.complete ? '视频已全部上传，点击继续完成投稿。'
      : '已暂停，OSS 已保存 ' + snapshot.parts.length + ' 个分片。';
    return snapshot;
  }
  async function runUpload() {
    if (uploadRunning || leaving || !selected || !hasIncompleteVideo()) return;
    uploadRunning = true;
    latestTransfer = { loaded: confirmedBytes, total: selected?.size || recoveredTask?.file.size || 0, started: performance.now() };
    fileState.textContent = '上传中…';
    status.textContent = '正在上传视频分片…';
    renderTransfer();
    try {
      const { token: csrf } = await api('/api/auth/csrf');
      const headers = { 'X-CSRF-Token': csrf, 'Content-Type': 'application/json' };
      if (paused || leaving) return;
      if (selected) {
        const base = '/upload/' + token;
        const snapshot = await api(base + '/initialize', {
          method: 'POST', headers, body: JSON.stringify({ size: selected.size })
        });
        if (leaving || paused) return;
        if (recoveredTask) await verifyUploadParts(selected, snapshot, partHashes);
        if (paused || leaving) return;
        multipartReady = true;
        await persistDraft();
        refreshUpload.disabled = false;
        confirmedBytes = snapshot.uploaded;
        latestTransfer.baseline = confirmedBytes;
        latestTransfer.started = performance.now();
        setTransferProgress(confirmedBytes);
        const uploaded = new Set(snapshot.parts);
        const count = Math.ceil(selected.size / snapshot.partSize);
        for (let index = 0; !snapshot.complete && index < count; index++) {
          if (paused || leaving) return;
          if (uploaded.has(index + 1)) continue;
          const chunk = selected.slice(index * snapshot.partSize, Math.min(selected.size, (index + 1) * snapshot.partSize));
          const baseline = confirmedBytes;
          partHashes[index + 1] = await uploadPartHash(chunk);
          await persistDraft();
          if (paused || leaving) return;
          await sendVideoPart(chunk, csrf, {
            url: '/api/studio' + base + '/parts/' + (index + 1),
            request: request => { activeRequest = request; renderTransfer(); },
            progress: event => setTransferProgress(baseline + event.loaded)
          });
          activeRequest = null;
          confirmedBytes = baseline + chunk.size;
          setTransferProgress(confirmedBytes);
        }
        if (paused || leaving) return;
        activeRequest = null;
        renderTransfer();
      }
      if (leaving) return;
    } catch (error) {
      activeRequest = null;
      if (leaving) return;
      if (paused && error.name === 'AbortError') {
        await refreshTransfer().catch(() => {});
        return;
      }
      status.textContent = error.message;
      fileState.textContent = '上传中断，点击继续上传重试';
      paused = true;
      submit.disabled = false;
      if (original) { statement.disabled = true; statementButton.disabled = true; }
    } finally {
      uploadRunning = false;
      activeRequest = null;
      refreshUpload.disabled = !multipartReady;
      if (!leaving) {
        if (!hasIncompleteVideo() && !submitted) {
          paused = false;
          fileState.textContent = '上传完成';
          status.textContent = '视频上传完成，填写信息后即可投稿。';
          try {
            await persistDraft();
            await finishSubmission();
          } catch (error) { status.textContent = error.message; }
        }
        renderTransfer();
      }
    }
  }
  if (original) {
    title.value = original.title;
    description.value = original.description || '';
    category.value = original.category;
    collection.value = original.collection || '';
    visibility.value = original.visibility;
    syncVisibility();
    statement.value = String(original.statement);
    statementButton.textContent = statements.find(item => item[0] === statement.value)?.[1] || '内容无需标注';
    statement.disabled = true;
    statementButton.disabled = true;
    statementPicker.addEventListener('keydown', event => event.stopImmediatePropagation(), true);
    titleCount.textContent = title.value.length + ' / 80';
    form.hidden = false; guidance.hidden = true; drop.hidden = true;
    result.classList.add('is-editing');
    tab.firstChild.textContent = '编辑视频';
    fileName.textContent = original.title;
    fileCardTitle.textContent = original.title;
    fileState.textContent = '已上传';
    fileMeta.textContent = original.duration + ' 秒';
    coverPreview.src = '/api/studio/videos/' + encodeURIComponent(original.id) + '/cover';
    coverPreview.hidden = false;
    dialogImage.src = coverPreview.src; dialogImage.hidden = false;
    frameStatus.textContent = '正在读取已上传视频…';
    source = '/api/studio/videos/' + encodeURIComponent(original.id) + '/stream';
    const currentSource = source;
    preview.onloadeddata = () => {
      if (source !== currentSource || !preview.videoWidth || !Number.isFinite(preview.duration)) return;
      preview.onloadeddata = null;
      frameSlider.max = Math.max(0, preview.duration - 0.1);
      capture.disabled = busy;
      generateFrames(currentSource, frameGeneration);
    };
    preview.onerror = () => {
      capture.disabled = true;
      frameStatus.textContent = '已上传视频读取失败，请重试或上传封面';
    };
    preview.src = currentSource;
    token = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
  }
  try {
    const draftToken = new URLSearchParams(location.search).get('draft');
    let draft = new URLSearchParams(location.search).get('new') === '1'
      ? null : JSON.parse(localStorage.getItem(draftToken && /^[a-f0-9]{32}$/.test(draftToken)
        ? savedUploadDraftKey(draftToken) : draftKey) || 'null');
    // Also clear stale tasks if the browser closed without dispatching pagehide.
    if (!draftToken && draft?.file && !draft.complete) {
      removeSavedUploadDraft(draft);
      draft = null;
    }
    if (draft?.version === 1 && /^[a-f0-9]{32}$/.test(draft.token)
        && ((draft.file?.size > 0 && draft.file.size <= 5 * 1024 * 1024 * 1024)
          || (original && draft.editId === editId && !draft.file))
        && draft.fields && Array.isArray(draft.tags)) {
      recoveredTask = draft.file ? draft : null;
      draftSaved = !editId && draft.saved === true;
      draftSavedAt = draft.savedAt;
      token = draft.token;
      multipartReady = draft.multipartReady;
      partHashes = draft.partHashes || {};
      for (const [key, input] of Object.entries({ title, description, category, collection, statement, visibility })) {
        if (key === 'collection' && !Object.hasOwn(draft.fields, key)) continue;
        if (key !== 'statement' || !original) input.value = draft.fields[key] || '';
      }
      syncVisibility();
      statementButton.textContent = statements.find(item => item[0] === statement.value)?.[1] || statements[0][1];
      statementMenu.querySelectorAll('button').forEach((button, index) => button.setAttribute('aria-selected', String(statements[index][0] === statement.value)));
      tags.splice(0, tags.length, ...draft.tags);
      renderTags();
      titleCount.textContent = title.value.length + ' / 80';
      if (typeof draft.cover === 'string' && /^data:image\/(jpeg|png);base64,/.test(draft.cover)) {
        autoCover = await (await fetch(draft.cover)).blob();
        savedCover = draft.cover;
        savedCoverBlob = autoCover;
        showCover(autoCover);
      }
      form.hidden = false;
      guidance.hidden = true;
      drop.hidden = true;
      result.classList.add('is-editing');
      if (draft.file) {
        fileName.textContent = draft.file.name;
        fileCardTitle.textContent = draft.file.name.replace(/\.mp4$/i, '');
        fileState.textContent = draft.complete ? '上传完成' : '任务已恢复';
        latestTransfer = { loaded: 0, total: draft.file.size, started: 0 };
        progress.hidden = false;
        recovery.hidden = Boolean(draft.complete);
        recoveryMessage.textContent = draft.complete ? '' : '上传任务已恢复，重新选择原视频后可继续上传。';
        submit.disabled = true;
        if (multipartReady) {
          try {
            const snapshot = await refreshTransfer();
            refreshUpload.disabled = false;
            if (recoveredTask.complete) {
              submit.disabled = false;
            }
          } catch (error) { status.textContent = error.message; }
        } else renderTransfer();
      }
    }
  } catch {
    status.textContent = '本地上传任务读取失败，请重新选择视频。';
  }
  collectionPicker.sync();
  return [result];
}

function uploadSubmissionComplete(token, payload, csrf) {
  const editing = payload ? Boolean(payload.get('editId')) : Boolean(new URLSearchParams(location.search).get('edit'));
  const heading = node('h2', '', '正在接收投稿…');
  const description = node('p', 'upload-success-description');
  description.setAttribute('role', 'status');
  const illustration = node('img', 'upload-success-image');
  illustration.src = '/assets/upload-success-hd.png';
  illustration.alt = '';
  illustration.width = 180;
  illustration.height = 190;
  const tab = group('upload-tabs', node('span', 'upload-active-tab', '视频投稿'));
  const actions = group('upload-success-actions',
    link(editing ? '/studio/videos' : '/studio/videos?state=pending', editing ? '查看稿件' : '查看进度', 'studio-btn'),
    link('/studio/upload?new=1', '再投一个', 'studio-btn studio-primary'));
  actions.hidden = true;
  const toast = node('div', 'upload-success-toast');
  toast.setAttribute('role', 'status');
  toast.hidden = true;
  const result = panel(tab, group('upload-success', illustration, heading, description, actions), toast);
  result.classList.add('studio-upload-page', 'is-submitted');
  let disposed = false;
  let toastTimer;
  result.addEventListener('studio:leave', () => { disposed = true; clearTimeout(toastTimer); }, { once: true });
  async function accept() {
    try {
      if (payload) await api('/upload', { method: 'POST', headers: { 'X-CSRF-Token': csrf }, body: payload });
      else await api('/upload/' + token + '/submission');
      try {
        const draft = savedUploadDrafts().find(item => item.token === token);
        if (draft) removeSavedUploadDraft(draft);
      } catch { /* A received submission must not fail because local storage is unavailable. */ }
      if (disposed) return;
      heading.textContent = editing ? '修改已提交' : '稿件投递成功';
      description.textContent = editing
        ? '仅修改已发布视频的可见范围会直接生效，无需审核；内容修改仍需审核。'
        : '稿件已接收，点击查看进度了解审核状态。';
      actions.hidden = false;
      if (payload) {
        toast.textContent = '视频' + (payload.get('title') || '') + '上传成功';
        toast.hidden = false;
        toastTimer = setTimeout(() => { toast.hidden = true; }, 3500);
      }
    } catch (error) {
      if (disposed) return;
      heading.textContent = '稿件接收失败';
      description.textContent = error.message;
      const editId = new URLSearchParams(location.search).get('edit');
      actions.replaceChildren(link('/studio/upload' + (editId ? '?edit=' + encodeURIComponent(editId) : ''), '返回投稿页', 'studio-btn'));
      actions.hidden = false;
    }
  }
  accept();
  return result;
}

function uploadControlIcon(kind) {
  const icon = svg('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true', focusable: 'false' });
  if (kind === 'pause') {
    icon.append(svg('rect', { x: '4.5', y: '3', width: '2.2', height: '10', rx: '0.7', fill: 'currentColor' }),
      svg('rect', { x: '9.3', y: '3', width: '2.2', height: '10', rx: '0.7', fill: 'currentColor' }));
  } else if (kind === 'resume') {
    icon.append(svg('path', { d: 'M5.5 3.3 12 7.4Q12.8 8 12 8.6L5.5 12.7Q4.5 13.3 4.5 12.1V3.9Q4.5 2.7 5.5 3.3Z', fill: 'currentColor' }));
  } else {
    icon.append(svg('path', { d: 'M5 2 2.5 4.5 5 7M2.5 4.5H8a4.5 4.5 0 1 1-4.1 6.3', fill: 'none', stroke: 'currentColor',
      'stroke-width': '1.25', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  }
  return icon;
}

async function uploadPartHash(blob) {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function verifyUploadParts(file, snapshot, hashes) {
  const parts = snapshot.complete
    ? Array.from({ length: Math.ceil(snapshot.size / snapshot.partSize) }, (_, index) => index + 1)
    : snapshot.parts;
  for (const number of parts) {
    const chunk = file.slice((number - 1) * snapshot.partSize, Math.min(file.size, number * snapshot.partSize));
    if (!hashes[number] || await uploadPartHash(chunk) !== hashes[number]) {
      throw new Error('所选视频与已上传分片不一致，请选择原视频，或更换视频开始新任务。');
    }
  }
}

function uploadField(label, input) {
  const field = node('div', 'upload-field');
  const caption = node('label', 'upload-field-label', label);
  const radioGroup = input.getAttribute('role') === 'radiogroup';
  if (radioGroup) {
    caption.id = 'upload-field-caption-' + label;
    input.setAttribute('aria-labelledby', caption.id);
  }
  const control = radioGroup ? null : label === '创作声明' ? input.querySelector('button')
    : input.matches('input,textarea,select') ? input : input.querySelector('input:not([type="file"]),textarea,select');
  if (control) {
    control.id = 'upload-field-' + label;
    caption.htmlFor = control.id;
  }
  if (control?.required || ['封面', '创作声明', '标签'].includes(label)) caption.classList.add('is-required');
  field.append(caption, input);
  return field;
}

function sendVideoPart(payload, csrf, callbacks) {
  return new Promise((resolve, reject) => {
    const upload = new XMLHttpRequest();
    upload.open('PUT', callbacks.url);
    upload.setRequestHeader('Content-Type', 'application/octet-stream');
    upload.setRequestHeader('X-CSRF-Token', csrf);
    upload.upload.onprogress = event => {
      if (!event.lengthComputable) return;
      callbacks.progress?.(event);
    };
    upload.responseType = 'json';
    upload.onload = () => {
      if (upload.status >= 200 && upload.status < 300 && upload.response?.ok) {
        resolve();
        return;
      }
      const messages = {
        400: '文件或稿件信息有误，请检查视频、封面和分区。',
        401: '登录已过期，请重新登录后再提交。',
        403: '投稿需要 Lv2 账号和有效登录会话。',
        409: '投稿正在处理或未通过校验。请先查看稿件管理，再决定是否重试。',
        413: '文件过大。视频最多 5 GB，封面最多 5 MB。',
      };
      reject(new Error(upload.response?.message || messages[upload.status] || '提交失败，请稍后重试。'));
    };
    upload.onerror = () => reject(new Error('连接中断。请先在稿件管理确认结果，再重试。'));
    upload.onabort = () => reject(new DOMException('上传已停止', 'AbortError'));
    callbacks.request?.(upload);
    upload.send(payload);
  });
}

