(() => {
  const path = location.pathname;
  const detailId = path.startsWith('/reports/') ? path.split('/')[2] : null;
  const listPage = path === '/reports';
  if (!listPage && !detailId) return;

  const api = (resource, options = {}) =>
    apiRequest('/api/reports', resource, { ...options, fallback: '举报记录加载失败，请重试' });
  const signedIn = () => typeof currentAccount !== 'undefined' && Boolean(currentAccount);
  const dateTime = iso => {
    if (!iso) return '';
    const [date, time = ''] = String(iso).split('T');
    const [year, month, day] = date.split('-').map(Number);
    return year + '年' + month + '月' + day + '日 ' + time.slice(0, 8);
  };

  function topbar(title, detail) {
    const bar = node('header', 'rc-topbar');
    const back = node('button', 'rc-back');
    back.type = 'button';
    back.setAttribute('aria-label', '返回');
    back.append(icon('left'));
    back.onclick = () => {
      if (history.length > 1) history.back();
      else location.assign(detail ? '/reports' : '/messages?tab=chat');
    };
    const heading = node('h1', '', title);
    const right = detail ? link('/reports', '举报记录', 'rc-history-link') : node('span', 'rc-topbar-spacer');
    bar.append(back, heading, right);
    return bar;
  }

  function loginState(container, text) {
    const empty = node('div', 'rc-empty');
    empty.append(node('p', '', text));
    const login = node('button', 'rc-login', '登录');
    login.type = 'button';
    login.onclick = () => openLogin(login);
    empty.append(login);
    container.append(empty);
  }

  function field(label, value) {
    const row = node('div', 'rc-field');
    row.append(node('span', 'rc-field-label', label), node('p', 'rc-field-value', value));
    return row;
  }

  function renderDetail(container, item) {
    container.replaceChildren();
    container.append(node('div', 'rc-status-title rc-status-' + (item.status === 1 ? 'done' : 'pending'), item.statusText));
    const progress = node('section', 'rc-card rc-progress');
    progress.append(node('h2', '', '举报进度'));
    const timeline = node('ol', 'rc-timeline');
    const current = node('li', 'rc-step rc-step-current');
    current.append(node('span', 'rc-dot'), node('strong', '', item.statusText));
    const submitted = node('li', 'rc-step');
    const body = node('div', 'rc-step-body');
    body.append(node('strong', '', '举报提交'), node('time', '', dateTime(item.reportTime)),
      node('p', '', '举报理由：' + item.reason));
    submitted.append(node('span', 'rc-dot'), body);
    timeline.append(current, submitted);
    progress.append(timeline);
    if (item.result) {
      const result = node('div', 'rc-result');
      result.append(node('span', 'rc-field-label', '受理结果'), node('p', '', item.result));
      progress.append(result);
    }
    const detail = node('section', 'rc-card rc-detail');
    detail.append(node('h2', '', '举报详情'),
      field(item.titleLabel, item.targetTitle), field(item.idLabel, item.targetId));
    container.append(progress, detail);
  }

  function initDetail(root) {
    root.replaceChildren(topbar('举报详情', true));
    const body = node('div', 'rc-body');
    const content = node('div', 'rc-content');
    content.append(node('p', 'rc-loading', '正在加载…'));
    body.append(content);
    root.append(body);
    if (!signedIn()) {
      content.replaceChildren();
      loginState(content, '登录后查看举报详情');
      return;
    }
    api('/mine/' + encodeURIComponent(detailId))
      .then(item => renderDetail(content, item))
      .catch(error => {
        content.replaceChildren();
        const empty = node('div', 'rc-empty');
        empty.append(node('p', '', error.status === 401 ? '登录后查看举报详情' : error.message));
        if (error.status === 401) {
          const login = node('button', 'rc-login', '登录');
          login.type = 'button';
          login.onclick = () => openLogin(login);
          empty.append(login);
        }
        content.append(empty);
      });
  }

  function dropdown(options, onChange) {
    const wrap = node('div', 'rc-dropdown');
    const toggle = node('button', 'rc-dropdown-toggle');
    toggle.type = 'button';
    toggle.setAttribute('aria-haspopup', 'listbox');
    toggle.setAttribute('aria-expanded', 'false');
    const label = node('span', '', options[0][1]);
    const caret = node('span', 'rc-caret', '▾');
    toggle.append(label, caret);
    const menu = node('div', 'rc-dropdown-menu');
    menu.hidden = true;
    menu.setAttribute('role', 'listbox');
    let value = '';
    const close = () => {
      menu.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
    };
    for (const [optionValue, text] of options) {
      const option = node('button', 'rc-dropdown-option' + (optionValue === '' ? ' is-active' : ''), text);
      option.type = 'button';
      option.setAttribute('role', 'option');
      option.onclick = () => {
        value = optionValue;
        label.textContent = text;
        menu.querySelectorAll('.rc-dropdown-option').forEach(item => item.classList.toggle('is-active', item === option));
        close();
        onChange(value);
      };
      menu.append(option);
    }
    toggle.onclick = event => {
      event.stopPropagation();
      const open = menu.hidden;
      document.querySelectorAll('.rc-dropdown-menu').forEach(other => { other.hidden = true; });
      document.querySelectorAll('.rc-dropdown-toggle').forEach(other => other.setAttribute('aria-expanded', 'false'));
      menu.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
    };
    wrap.append(toggle, menu);
    return wrap;
  }

  function renderCard(item) {
    const card = node('article', 'rc-card rc-item');
    const head = node('div', 'rc-item-head');
    head.append(node('strong', 'rc-item-kind', item.targetKind),
      node('span', 'rc-state ' + (item.status === 1 ? 'rc-state-done' : 'rc-state-pending'), item.statusText));
    card.append(head, node('p', 'rc-item-title', item.targetTitle));
    const time = node('p', 'rc-item-time');
    time.append('举报时间 ', node('time', '', dateTime(item.reportTime)));
    card.append(time);
    const foot = node('div', 'rc-item-foot');
    const detail = link('/reports/' + encodeURIComponent(item.id), null, 'rc-item-detail');
    detail.append(node('span', '', '查看详情'), node('b', '', '›'));
    foot.append(detail);
    card.append(foot);
    return card;
  }

  function initList(root) {
    root.replaceChildren(topbar('我的举报', false));
    const filters = node('div', 'rc-filters');
    const body = node('div', 'rc-body');
    const list = node('div', 'rc-list');
    body.append(list);
    const query = { type: '', status: '' };
    const load = async () => {
      if (!signedIn()) {
        list.replaceChildren();
        loginState(list, '登录后查看我的举报');
        return;
      }
      list.replaceChildren(node('p', 'rc-loading', '正在加载…'));
      try {
        const params = new URLSearchParams();
        if (query.type) params.set('type', query.type);
        if (query.status) params.set('status', query.status);
        const suffix = params.toString() ? '?' + params : '';
        const items = await api('/mine' + suffix);
        list.replaceChildren(...items.map(renderCard));
        if (!items.length) list.append(node('p', 'rc-empty-text', query.type || query.status ? '暂无符合条件的举报记录' : '暂无举报记录'));
      } catch (error) {
        list.replaceChildren();
        const empty = node('div', 'rc-empty');
        empty.append(node('p', '', error.message));
        if (error.status === 401) {
          const login = node('button', 'rc-login', '登录');
          login.type = 'button';
          login.onclick = () => openLogin(login);
          empty.append(login);
        }
        list.append(empty);
      }
    };
    filters.append(
      dropdown([['', '全部内容'], ['2', '评论'], ['1', '弹幕'], ['0', '稿件'], ['3', '回复'], ['5', '账号'],
        ['ip', '盗搬抄袭投诉'], ['rights', '侵权投诉'], ['enterprise', '侵犯企业权益']],
        value => { query.type = value; load(); }),
      dropdown([['', '全部状态'], ['0', '受理中'], ['1', '已受理']],
        value => { query.status = value; load(); })
    );
    root.append(filters, body);
    load();
  }

  function initReportCenter() {
    if (!listPage && !detailId) return;
    const root = el('report-page');
    if (!root) return;
    root.hidden = false;
    if (listPage) initList(root);
    else initDetail(root);
  }

  document.addEventListener('click', event => {
    if (event.target.closest?.('.rc-dropdown')) return;
    document.querySelectorAll('.rc-dropdown-menu').forEach(menu => { menu.hidden = true; });
    document.querySelectorAll('.rc-dropdown-toggle').forEach(toggle => toggle.setAttribute('aria-expanded', 'false'));
  });
  if (!window.__reportCenterBound) {
    window.__reportCenterBound = true;
    addEventListener('accountchange', () => initReportCenter());
  }
  window.initReportCenter = initReportCenter;
})();
