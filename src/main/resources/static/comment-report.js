let interactionPanelSequence = 0;

function interactionPanel(title, build, fullscreenParent = document.body) {
  const dialog = node('dialog', 'interaction-dialog');
  const heading = node('h2', '', title);
  heading.id = 'interaction-dialog-title-' + ++interactionPanelSequence;
  dialog.setAttribute('aria-labelledby', heading.id);
  const close = node('button', 'interaction-close', '关闭');
  close.type = 'button';
  close.onclick = () => dialog.close();
  const body = node('div', 'interaction-body');
  const status = node('p', 'interaction-status');
  status.setAttribute('role', 'status');
  dialog.append(heading, close, body, status);
  fullscreenParent.append(dialog);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  dialog.showModal();
  Promise.resolve().then(() => build(body, status, () => dialog.close())).catch(error => {
    status.textContent = error.message;
  });
  return dialog;
}

function moderationDialog(body, className) {
  const dialog = body.closest('dialog');
  dialog.classList.add(className);
  const closeButton = dialog.querySelector('.interaction-close');
  closeButton.textContent = '×';
  closeButton.setAttribute('aria-label', '关闭');
  return { dialog, closeButton };
}

function moderationActions(close) {
  const actions = node('div', 'comment-moderation-actions');
  const cancel = node('button', 'comment-moderation-cancel', '取消');
  cancel.type = 'button';
  cancel.onclick = close;
  const confirm = node('button', 'comment-moderation-confirm', '确定');
  confirm.type = 'submit';
  actions.append(cancel, confirm);
  return { actions, cancel, confirm };
}

// Comment and reply reason IDs belong to separate target types, even when labels match.
function showCommentReport({ kinds, author, count = 1, skipped = 0, reasonsFor, submit }) {
  return interactionPanel(count > 1 ? '举报（' + count + ' 条）' : '举报', async (body, status, close) => {
    const { dialog, closeButton } = moderationDialog(body, 'comment-report-dialog');
    const groups = await Promise.all(kinds.map(reasonsFor));
    if (!dialog.open) return;
    if (groups.some(group => !group.length)) {
      status.textContent = '当前没有可选的举报原因';
      return;
    }
    const form = node('form', 'comment-report-form');
    const choices = node('fieldset', 'comment-report-choices');
    choices.setAttribute('aria-label', '举报原因');
    const footer = node('div', 'comment-report-footer');
    const block = node('input', 'report-check');
    block.type = 'checkbox';
    if (author) {
      const blockLabel = node('label', 'comment-report-block');
      block.checked = true;
      blockLabel.append(block, node('span', '', '拉黑 @' + author));
      footer.append(blockLabel);
    }
    const { actions, cancel, confirm } = moderationActions(close);
    footer.append(actions);
    confirm.disabled = true;
    const selected = new Map();
    let submitting = false;
    for (const [index, kind] of kinds.entries()) {
      if (kinds.length > 1) choices.append(node('strong', '', kind === 'reply' ? '回复举报原因' : '评论举报原因'));
      const details = node('label', 'comment-report-details');
      const description = node('textarea');
      description.maxLength = 200;
      description.placeholder = '请描述具体违规内容，帮助审核人员判断';
      details.append(node('span', '', '详细描述（选填）'), description);
      for (const reason of groups[index]) {
        const row = node('div', 'comment-report-row');
        const label = node('label', 'comment-report-reason');
        const radio = node('input', 'report-radio');
        radio.type = 'radio';
        radio.name = 'comment-report-reason-' + kind;
        radio.value = reason.id;
        radio.onchange = () => {
          if (!radio.checked) return;
          selected.set(kind, { reason: reason.id, description });
          confirm.disabled = selected.size !== kinds.length;
          status.textContent = '';
          row.append(details);
          details.scrollIntoView({ block: 'nearest' });
        };
        const name = reason.name === '引战不友善言论' ? '引战、不友善言论' : reason.name;
        label.append(node('span', '', name), radio);
        row.append(label);
        choices.append(row);
      }
    }
    dialog.addEventListener('cancel', event => { if (submitting) event.preventDefault(); });
    if (skipped) form.append(node('p', '', '已跳过 ' + skipped + ' 条本人发布或互动已关闭的内容。'));
    form.append(choices, status, footer);
    body.append(form);
    form.onsubmit = async event => {
      event.preventDefault();
      if (selected.size !== kinds.length || submitting) return;
      submitting = choices.disabled = block.disabled = cancel.disabled = confirm.disabled = closeButton.disabled = true;
      status.textContent = '';
      try {
        await submit(kind => {
          const { reason, description } = selected.get(kind);
          return { reason, description: description.value.trim(), blockAuthor: block.checked };
        }, close);
      } catch (error) {
        status.textContent = error.message;
      } finally {
        submitting = choices.disabled = block.disabled = cancel.disabled = confirm.disabled = closeButton.disabled = false;
      }
    };
  });
}
