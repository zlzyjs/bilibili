function setupCreatorTools(onFlags) {
  const tools = el('creator-tools'), panel = el('creator-panel'), toast = el('creator-toast');
  let session, flags, timer, request = 0;
  function feedback(text, error = false) {
    clearTimeout(timer);
    toast.textContent = text;
    toast.classList.toggle('failed', error);
    toast.hidden = false;
    timer = setTimeout(() => { toast.hidden = true; }, 1600);
  }
  function dismiss() {
    request++;
    panel.inert = false;
    toast.hidden = true;
    if (panel.open) panel.close();
  }
  function bind(id, author, viewer) {
    dismiss();
    session = null;
    tools.hidden = !author || String(author) !== String(viewer);
    if (!tools.hidden) {
      session = '/videos/' + encodeURIComponent(id) + '/creator';
      el('creator-edit').href = '/studio/upload?edit=' + encodeURIComponent(id);
    }
  }
  panel.querySelector('.creator-close').onclick = () => panel.close();
  panel.addEventListener('click', event => {
    if (event.target !== panel) return;
    const r = panel.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) panel.close();
  });
  panel.addEventListener('keydown', event => event.stopPropagation());

  function render() {
    el('close-danmaku').checked = flags.danmakuClosed;
    el('close-comment').checked = flags.commentsClosed;
  }
  el('creator-settings').onclick = async () => {
    if (!session) return;
    const token = ++request;
    try {
      const data = await interaction(session);
      if (token !== request) return;
      flags = data;
      render();
      toast.hidden = true;
      panel.showModal();
    } catch (error) { if (token === request) accountNotice(error.message); }
  };
  async function save(kind, closed) {
    const token = ++request;
    panel.inert = true;
    try {
      const data = await interaction(session, 'POST', {action:'toggle', kind, closed});
      if (token !== request) return;
      flags = data;
      onFlags(flags);
      feedback(kind === 'comment' ? (closed ? '你已关闭评论区' : '你已开放评论区') : '操作成功');
    } catch (error) {
      if (token === request) feedback(error.message, true);
    } finally {
      if (token === request) {
        render();
        panel.inert = false;
      }
    }
  }
  for (const kind of ['danmaku', 'comment']) {
    el('close-' + kind).onchange = event => save(kind, event.target.checked);
  }
  return bind;
}
