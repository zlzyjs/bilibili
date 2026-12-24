(() => {
  if (location.pathname !== '/wallet') return;
  const root = document.getElementById('wallet-page');
  if (!root) return;

  document.body.classList.add('inner-page', 'wallet-page');
  document.getElementById('wallet-hero')?.removeAttribute('hidden');
  root.hidden = false;
  document.title = 'B币钱包 - dilidili';

  let account = typeof currentAccount !== 'undefined' ? currentAccount : null;
  let summary = null;
  let recordTab = 'consumption';
  let recordLoaded = false;
  let chosen = 68;
  let customActive = false;

  const TIERS = [6, 18, 68, 233, 648, 998];

  root.innerHTML = `
  <div class="wallet-layout" id="wallet-app" hidden>
    <aside class="wallet-aside">
      <div class="wallet-user-card">
        <div class="wallet-user-top">
          <img class="wallet-user-avatar" id="wallet-avatar" alt="头像">
          <div class="wallet-user-name" id="wallet-name"></div>
        </div>
        <div class="wallet-user-bline">
          <span><label>B币</label><b id="wallet-user-bcoins">0</b></span>
        </div>
      </div>
      <nav class="wallet-menu-card" aria-label="B币菜单">
        <div class="wallet-menu-title"><img class="wallet-coin-img wallet-coin-img-lg" src="/assets/wallet-coin-lg.png?v=1" alt="">B币</div>
        <div class="wallet-menu-list">
          <button type="button" class="wallet-menu-item active" data-view="account">B币账户</button>
          <button type="button" class="wallet-menu-item" data-view="buy">购买B币</button>
          <button type="button" class="wallet-menu-item" data-view="records">交易记录</button>
        </div>
      </nav>
    </aside>
    <div class="wallet-main">
      <section class="wallet-panel" data-panel="account">
        <div class="wallet-account-card">
          <div class="wallet-account-head">
            <img class="wallet-b-badge" src="/assets/wallet-badge-gray.png?v=1" alt="">
            <h2>B币账户</h2>
          </div>
          <div class="wallet-account-body">
            <div class="wallet-balance-info">
              <div class="wallet-balance-label">账户余额</div>
              <div class="wallet-balance-row">
                <div class="wallet-balance-line"><strong id="wallet-balance-num" class="wallet-balance-num">0</strong><span class="wallet-balance-unit">B币</span></div>
                <div class="wallet-coupon-line"><img class="wallet-coin-img wallet-coin-img-sm" src="/assets/wallet-coin-sm.png?v=1" alt=""><span>含 <b>0</b> B币券</span><i class="wallet-info-i" aria-label="B币券使用说明">i<span class="wallet-info-tip" role="tooltip"><b>B币券使用说明</b><span>1.若商品允许使用B币券，则在消费时优先使用B币券金额，可使用多个B币券金额</span><span>2.B币券金额可分多次使用</span><span>3.如果有多个B币券，将优先使用将要过期的B币券金额</span></span></i></div>
              </div>
            </div>
            <button type="button" class="wallet-buy-cta" id="wallet-cta-buy">购买B币</button>
          </div>
        </div>
      </section>

      <section class="wallet-panel" data-panel="buy" hidden>
        <div class="wallet-buy-card">
          <div class="wallet-panel-head">
            <img class="wallet-b-badge" src="/assets/wallet-badge-gray.png?v=1" alt="">
            <h2>购买B币</h2>
          </div>
          <div class="wallet-level-tip" id="wallet-level-tip" hidden></div>
          <p class="wallet-buy-label">购买数量</p>
          <div class="wallet-tier-grid" id="wallet-tiers"></div>
          <div class="wallet-pay-row">
            <button type="button" class="wallet-pay-btn" id="wallet-pay">模拟支付</button>
            <span class="wallet-pay-msg" id="wallet-pay-msg" role="status"></span>
          </div>
          <p class="wallet-pay-tip">课程演示，不会产生真实扣款</p>
        </div>
      </section>

      <section class="wallet-panel" data-panel="records" hidden>
        <div class="wallet-records-card">
          <div class="wallet-panel-head">
            <img class="wallet-b-badge" src="/assets/wallet-badge-gray.png?v=1" alt="">
            <h2>交易记录</h2>
          </div>
          <div class="wallet-tabs" id="wallet-record-tabs">
            <button type="button" class="wallet-tab active" data-tab="consumption">消费明细</button>
            <button type="button" class="wallet-tab" data-tab="purchase">购买记录</button>
            <button type="button" class="wallet-tab" data-tab="coupon">B币券</button>
          </div>
          <div class="wallet-date-row">
            <label id="wallet-date-label">消费时间</label>
            <input type="date" id="wallet-from">
            <span class="wallet-date-dash">-</span>
            <input type="date" id="wallet-to">
          </div>
          <div class="wallet-table-wrap">
            <table class="wallet-table">
              <thead id="wallet-thead"></thead>
              <tbody id="wallet-records-body"></tbody>
            </table>
            <div class="wallet-state" id="wallet-records-empty" hidden>暂无数据</div>
          </div>
          <div class="wallet-pager" id="wallet-pager" hidden>共 <b id="wallet-pager-count">0</b> 条</div>
        </div>
      </section>
    </div>
  </div>

  <div class="wallet-guest" id="wallet-guest" hidden>
    <span class="wallet-guest-icon"><svg aria-hidden="true"><use href="#i-wallet"/></svg></span>
    <h2>登录后查看 B 币钱包</h2>
    <p>登录后可查看 B 币余额、充值与交易记录</p>
    <button type="button" class="wallet-guest-btn" id="wallet-guest-login">登录</button>
  </div>
  <div class="wallet-toast" id="wallet-toast" role="status" aria-live="polite"></div>`;

  const $ = (selector) => root.querySelector(selector);
  const app = $('#wallet-app');
  const guest = $('#wallet-guest');
  const toast = $('#wallet-toast');
  let toastTimer = null;
  function showToast(text, error = false, duration = 1800) {
    toast.textContent = text;
    toast.classList.toggle('err', error);
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), duration);
  }

  const HEADERS = {
    consumption: ['消费时间', '订单号', '商品名称', '支付金额', '消费B币', '消费渠道', '订单状态'],
    purchase: ['购买时间', '订单号', '支付金额', '到账B币', '支付渠道', '订单状态'],
    coupon: ['发放时间', 'B币券面额', 'B币券余额', '获取渠道', '过期时间', '当前状态']
  };
  const DATE_LABELS = { consumption: '消费时间', purchase: '购买时间', coupon: '交易时间' };

  function formatAmount(value) {
    return String(Math.round((Number(value) || 0) * 100) / 100);
  }

  function formatMoney(value) {
    return '¥' + formatAmount(value);
  }

  function formatDt(iso) {
    if (!iso) return '';
    const [date, time = ''] = String(iso).split('T');
    return date + (time ? ' ' + time.slice(0, 8) : '');
  }

  function showGuest() {
    app.hidden = true;
    guest.hidden = false;
  }

  function showApp() {
    guest.hidden = true;
    app.hidden = false;
  }

  async function loadSummary() {
    summary = await authApi('me/summary');
    if (!summary || !summary.uid) throw new Error('请先登录');
    $('#wallet-name').textContent = summary.name || 'B站用户';
    $('#wallet-balance-num').textContent = formatAmount(summary.bcoins);
    $('#wallet-user-bcoins').textContent = formatAmount(summary.bcoins);
    const avatar = $('#wallet-avatar');
    avatar.onerror = () => {
      avatar.onerror = null;
      avatar.src = '/assets/guest-avatar.gif';
    };
    avatar.src = '/api/authors/' + encodeURIComponent(summary.uid) + '/avatar';
    applyLevelGate();
  }

  function applyLevelGate() {
    const tip = $('#wallet-level-tip');
    const allowed = summary && summary.level === 'Lv2';
    tip.hidden = allowed;
    if (!allowed) tip.textContent = 'Lv2 及以上账号才可购买B币';
    $('#wallet-pay').disabled = !allowed;
    root.querySelectorAll('.wallet-tier').forEach((item) => { item.style.pointerEvents = allowed ? '' : 'none'; });
  }

  function switchView(name) {
    root.querySelectorAll('.wallet-menu-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === name);
    });
    root.querySelectorAll('.wallet-panel').forEach((panel) => {
      panel.hidden = panel.dataset.panel !== name;
    });
    if (name === 'records' && !recordLoaded) loadRecords();
  }

  root.querySelectorAll('.wallet-menu-item').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });
  $('#wallet-cta-buy').addEventListener('click', () => switchView('buy'));

  const tiersBox = $('#wallet-tiers');
  const customInput = document.createElement('input');
  customInput.type = 'number';
  customInput.min = '1';
  customInput.max = '5000';
  customInput.placeholder = '自定义B币数量（1-5000）';
  customInput.className = 'wallet-custom-input';

  TIERS.forEach((amount) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'wallet-tier' + (amount === chosen ? ' selected' : '');
    btn.dataset.amount = amount;
    btn.innerHTML = `<div class="wallet-tier-top"><strong>${amount}</strong><span>B币</span></div><em>¥${amount.toFixed(2)}</em>`;
    tiersBox.appendChild(btn);
  });

  const customCard = document.createElement('button');
  customCard.type = 'button';
  customCard.className = 'wallet-tier wallet-tier-custom';
  customCard.appendChild(customInput);
  tiersBox.appendChild(customCard);

  function selectTier(amount) {
    customActive = false;
    chosen = amount;
    customInput.value = '';
    tiersBox.querySelectorAll('.wallet-tier').forEach((item) => {
      item.classList.toggle('selected', !item.classList.contains('wallet-tier-custom') && Number(item.dataset.amount) === chosen);
    });
  }

  tiersBox.addEventListener('click', (event) => {
    const tier = event.target.closest('.wallet-tier');
    if (!tier || tier.classList.contains('wallet-tier-custom')) return;
    selectTier(Number(tier.dataset.amount));
  });

  customInput.addEventListener('focus', () => {
    customActive = true;
    tiersBox.querySelectorAll('.wallet-tier').forEach((item) => item.classList.remove('selected'));
    customCard.classList.add('selected');
  });

  customInput.addEventListener('input', () => {
    customActive = true;
  });

  $('#wallet-pay').addEventListener('click', async () => {
    const btn = $('#wallet-pay');
    const msg = $('#wallet-pay-msg');
    msg.className = 'wallet-pay-msg';
    let amount = chosen;
    if (customActive) {
      const raw = customInput.value.trim();
      if (!/^\d+$/.test(raw) || Number(raw) < 1 || Number(raw) > 5000) {
        showToast('只能输入1到5000的整数', true, 1500);
        return;
      }
      amount = Number(raw);
    } else if (!TIERS.includes(amount)) {
      msg.classList.add('err');
      msg.textContent = '请选择或输入 1–5000 B币';
      return;
    }
    btn.disabled = true;
    msg.textContent = '支付中…';
    try {
      const result = await apiRequest('/api/wallet', '/purchases', {
        method: 'POST',
        body: { amount, validated: true },
        fallback: '充值失败，请稍后重试'
      });
      msg.className = 'wallet-pay-msg';
      msg.textContent = '';
      showToast('充值成功');
      recordLoaded = false;
      await loadSummary();
      if (typeof loadAccountCard === 'function' && account && account.uid) loadAccountCard(account.uid);
    } catch (err) {
      msg.classList.add('err');
      msg.textContent = err.message || '充值失败，请稍后重试';
    } finally {
      btn.disabled = !(summary && summary.level === 'Lv2');
    }
  });

  function renderHead() {
    const thead = $('#wallet-thead');
    thead.replaceChildren();
    const tr = document.createElement('tr');
    HEADERS[recordTab].forEach((title) => tr.appendChild(node('th', '', title)));
    thead.appendChild(tr);
  }

  function statusTag(status, kind) {
    const ok = Number(status) === 0;
    const text = kind === 'purchase' ? (ok ? '已支付' : '待支付') : (ok ? '成功' : '失败');
    return ok ? 'wallet-tag-ok' : 'wallet-tag-fail';
  }

  function renderRow(row) {
    const tr = document.createElement('tr');
    if (recordTab === 'consumption') {
      tr.append(
        node('td', 'wallet-dt', formatDt(row.consumptionTime)),
        node('td', 'wallet-order-no', row.orderNo || ''),
        node('td', 'wallet-record-title', row.productName || '—'),
        node('td', '', formatMoney(row.paymentAmount)),
        node('td', 'wallet-amount-out', '-' + formatAmount(row.bcoinAmount)),
        node('td', '', 'B币支付'),
        (() => {
          const td = node('td');
          td.append(node('span', 'wallet-tag ' + statusTag(row.status, 'consumption'), Number(row.status) === 0 ? '成功' : '失败'));
          return td;
        })()
      );
    } else if (recordTab === 'purchase') {
      tr.append(
        node('td', 'wallet-dt', formatDt(row.purchaseTime)),
        node('td', 'wallet-order-no', row.orderNo || ''),
        node('td', '', formatMoney(row.paymentAmount)),
        node('td', '', formatAmount(row.bcoinAmount)),
        node('td', '', row.channel || ''),
        (() => {
          const td = node('td');
          td.append(node('span', 'wallet-tag ' + statusTag(row.status, 'purchase'), Number(row.status) === 0 ? '已支付' : '待支付'));
          return td;
        })()
      );
    } else {
      tr.append(
        node('td', '', '—'),
        node('td', '', '—'),
        node('td', '', '—'),
        node('td', '', '—'),
        node('td', '', '—'),
        node('td', '', '—')
      );
    }
    return tr;
  }

  async function loadRecords() {
    const body = $('#wallet-records-body');
    const empty = $('#wallet-records-empty');
    const pager = $('#wallet-pager');
    const from = $('#wallet-from').value;
    const to = $('#wallet-to').value;
    body.replaceChildren();
    empty.hidden = true;
    renderHead();
    if (recordTab === 'coupon') {
      empty.hidden = false;
      pager.hidden = true;
      recordLoaded = true;
      return;
    }
    const query = new URLSearchParams();
    if (from) query.set('from', from);
    if (to) query.set('to', to);
    const endpoint = recordTab === 'consumption' ? '/wallet/consumptions' : '/wallet/purchases';
    try {
      const list = await api(endpoint + (query.toString() ? '?' + query.toString() : ''));
      recordLoaded = true;
      if (!list.length) {
        empty.hidden = false;
        pager.hidden = true;
        return;
      }
      body.replaceChildren(...list.map(renderRow));
      $('#wallet-pager-count').textContent = list.length;
      pager.hidden = false;
    } catch (err) {
      empty.hidden = false;
      empty.textContent = String(err.message) === '401'
        ? '登录已过期，请重新登录后查看'
        : '记录加载失败：' + (err.message || '未知错误');
      pager.hidden = true;
    }
  }

  $('#wallet-record-tabs').addEventListener('click', (event) => {
    const tab = event.target.closest('.wallet-tab');
    if (!tab) return;
    recordTab = tab.dataset.tab;
    root.querySelectorAll('.wallet-tab').forEach((item) => item.classList.toggle('active', item === tab));
    $('#wallet-date-label').textContent = DATE_LABELS[recordTab];
    recordLoaded = false;
    loadRecords();
  });

  const pad2 = (n) => String(n).padStart(2, '0');
  const toDateValue = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const todayDate = new Date();
  const todayValue = toDateValue(todayDate);
  const weekAgoDate = new Date();
  weekAgoDate.setDate(todayDate.getDate() - 7);
  const fromInput = $('#wallet-from');
  const toInput = $('#wallet-to');
  fromInput.max = todayValue;
  toInput.max = todayValue;
  fromInput.value = toDateValue(weekAgoDate);
  toInput.value = todayValue;

  function syncDateRange() {
    toInput.min = fromInput.value;
    if (toInput.value && toInput.value < fromInput.value) toInput.value = fromInput.value;
  }
  fromInput.addEventListener('change', () => {
    if (fromInput.value > todayValue) fromInput.value = todayValue;
    syncDateRange();
    loadRecords();
  });
  toInput.addEventListener('change', () => {
    if (toInput.value > todayValue) toInput.value = todayValue;
    if (toInput.value && toInput.value < fromInput.value) toInput.value = fromInput.value;
    loadRecords();
  });
  syncDateRange();

  function render(user) {
    account = user || (typeof currentAccount !== 'undefined' ? currentAccount : null);
    if (!account) {
      showGuest();
      return;
    }
    showApp();
    loadSummary().catch((err) => {
      if (err && (err.status === 401 || /登录/.test(err.message || ''))) showGuest();
    });
  }

  $('#wallet-guest-login').addEventListener('click', (event) => {
    if (typeof openLogin === 'function') openLogin(event.currentTarget);
  });
  window.addEventListener('accountchange', (event) => render(event.detail));
  render(account);
})();
