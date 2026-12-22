// 充电面板：空间页 / 视频页「充电」入口 -> 自定义金额 -> 站内 B 币模拟支付
(() => {
  const dialog = document.getElementById('charge-dialog');
  if (!dialog) return;
  const triggers = ['.charge-card', '.charge-button']
    .map(selector => document.querySelector(selector)).filter(Boolean);
  if (!triggers.length) return;

  const tiers = [...dialog.querySelectorAll('[data-amount]')];
  const custom = document.getElementById('charge-custom');
  const submit = document.getElementById('charge-submit');
  const tip = document.getElementById('charge-tip');
  const amountText = document.getElementById('charge-amount');
  const payText = document.getElementById('charge-pay-amount');
  const balanceText = document.getElementById('charge-balance');
  let selected = 6;
  let busy = false;

  const money = (value) => '¥' + Number(value).toFixed(2).replace(/\.00$/, '');
  const current = () => (custom.value === '' ? selected : Number(custom.value));
  let targetUid = '';

  function resolveUid() {
    const source = location.pathname.startsWith('/space/')
      ? location.pathname
      : document.getElementById('watch-author-link')?.getAttribute('href') || '';
    return decodeURIComponent(source.split('/').pop() || '');
  }

  function render() {
    const amount = current();
    for (const button of tiers) {
      button.setAttribute('aria-pressed',
        String(custom.value === '' && Number(button.dataset.amount) === amount));
    }
    amountText.textContent = money(amount);
    document.getElementById('charge-exp').textContent = Math.round(amount);
    payText.textContent = Number(amount).toFixed(2).replace(/\.00$/, '');
  }

  function message(text, kind) {
    tip.textContent = text;
    tip.className = 'charge-tip' + (kind ? ' ' + kind : '');
  }

  let toastTimer;
  function toast() {
    let box = dialog.querySelector('.charge-toast');
    if (!box) {
      box = document.createElement('div');
      box.className = 'charge-toast';
      box.textContent = '充电成功';
      dialog.append(box);
    }
    box.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => box.classList.remove('show'), 1500);
  }

  async function open() {
    if (!currentAccount) return openLogin(triggers[0]);
    const uid = resolveUid();
    if (!uid) return;
    const data = await api('/interactions/charges/' + uid).catch(() => null);
    if (!data) return;
    targetUid = uid;
    const self = String(uid) === String(currentAccount.uid);
    document.getElementById('charge-up').textContent = data.name;
    document.getElementById('charge-count').textContent = data.supporters;
    document.getElementById('charge-up-avatar').src = '/api/authors/' + uid + '/avatar';
    document.getElementById('charge-faces').replaceChildren(...(data.faces || []).map((faceUid) => {
      const img = new Image();
      img.src = '/api/authors/' + faceUid + '/avatar';
      img.alt = '';
      return img;
    }));
    balanceText.textContent = Number(data.balance).toFixed(2);
    custom.value = '';
    selected = 6;
    render();
    submit.disabled = self;
    message(self ? '不能给自己充电' : '课程演示环境，不会产生真实扣款', self ? 'error' : '');
    dialog.showModal();
  }

  for (const trigger of triggers) trigger.addEventListener('click', open);
  dialog.querySelector('.charge-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });

  for (const button of tiers) {
    button.addEventListener('click', () => {
      custom.value = '';
      selected = Number(button.dataset.amount);
      render();
    });
  }
  custom.addEventListener('input', render);

  submit.addEventListener('click', async () => {
    if (busy) return;
    const amount = current();
    if (!(amount >= 2 && amount <= 999.99)) {
      return message('请选择 2 元及以上、999.99 元以内的金额', 'error');
    }
    busy = true;
    submit.disabled = true;
    submit.textContent = '支付中…';
    try {
      const result = await interaction('/charges/' + targetUid, 'POST', { amount, simulate: true });
      document.getElementById('charge-count').textContent = result.supporters;
      balanceText.textContent = Number(result.balance).toFixed(2);
      toast();
      if (typeof loadAccountCard === 'function' && currentAccount) loadAccountCard(currentAccount.uid);
    } catch (error) {
      message(error.message || '充电失败，请稍后重试', 'error');
    } finally {
      busy = false;
      submit.disabled = false;
      submit.textContent = '模拟支付并充电';
    }
  });
})();
