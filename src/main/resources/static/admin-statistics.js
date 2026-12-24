(() => {
  'use strict';

  const format = new Intl.NumberFormat('zh-CN');
  const compact = new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 1 });
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' });
  const growth = {
    registrations: '新增注册用户', publications: '新公开视频', plays: '有效播放次数'
  };
  const processing = {
    video: ['视频审核', { videoApproved: '通过', videoReturned: '退回' }],
    profile: ['资料审核', { profileApproved: '通过', profileReturned: '退回' }],
    report: ['举报处理', { reportsNew: '新增举报', reportsHandled: '已处理' }]
  };
  const reportTypes = [
    [0, '视频', '#ff71a4', '#f74485'], [1, '弹幕', '#69d1f3', '#16a8dc'],
    [2, '评论', '#b39afa', '#9371eb'], [3, '回复', '#ffc674', '#efa746'],
    [5, '用户', '#76dac2', '#32b699']
  ];
  const colors = ['#ff5b96', '#35b9e7', '#9279df'];
  const highlights = ['#ef387a', '#08a7d9', '#7859cd'];
  const percent = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 1 });

  function element(tag, content, className) {
    const node = document.createElement(tag);
    if (content != null) node.textContent = content;
    if (className) node.className = className;
    return node;
  }

  function svgElement(tag, attributes, content) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, value));
    if (content != null) node.textContent = content;
    return node;
  }

  function select(options, label) {
    const control = element('select');
    control.setAttribute('aria-label', label);
    for (const [value, text] of Object.entries(options)) {
      const option = element('option', text);
      option.value = value;
      control.append(option);
    }
    return control;
  }

  function panel(title, note, control) {
    const heading = element('header', null, 'statistics-panel-heading');
    const titleBlock = element('div');
    titleBlock.append(element('h2', title), element('p', note));
    heading.append(titleBlock);
    if (control) heading.append(control);
    const body = element('div');
    const card = element('section', null, 'statistics-panel');
    card.append(heading, body);
    return { card, body };
  }

  function metric(label, count) {
    const control = element('div');
    const cell = element('div', null, 'statistics-metric-cell');
    const value = format.format(count);
    control.classList.add('statistics-metric');
    control.append(element('div', label, 'statistics-metric-label'), element('span', value, 'statistics-metric-value'));
    cell.append(control);
    return cell;
  }

  function queueMetric(title, entries, overdue = false, operator = '') {
    const total = entries.reduce((sum, entry) => sum + entry.count, 0);
    const cell = metric(title, total);
    if (overdue) {
      cell.title = '提交已超过 24 小时、仍待处理的视频审核、资料审核和举报。每条举报单独计数，不受日期筛选影响。';
      cell.classList.add(total ? 'stats-overdue' : 'stats-clear');
    }
    const menu = element('details', null, 'stats-report-menu');
    menu.name = 'statistics-queues';
    const trigger = element('summary', '分类处理', 'statistics-go');
    const list = element('div', null, 'stats-report-options');
    for (const { label, color, count, queue } of entries) {
      const enabled = queue && (overdue || count > 0);
      const row = element(enabled ? 'a' : 'span', label);
      row.style.setProperty('--report-color', color);
      row.append(element('strong', format.format(count)));
      if (enabled) {
        row.href = '/admin/' + queue + '?state=' + (overdue ? 'overdue' : '0');
        if (operator) row.href += '&operator=' + encodeURIComponent(operator);
      } else {
        row.setAttribute('aria-disabled', 'true');
        row.title = queue ? '暂无相关待办' : '无该分类处理权限';
      }
      list.append(row);
    }
    menu.append(trigger, list);
    menu.onkeydown = event => {
      if (event.key === 'Escape' && menu.open) {
        menu.open = false;
        trigger.focus();
      }
    };
    menu.onfocusout = event => {
      if (event.relatedTarget && !menu.contains(event.relatedTarget)) menu.open = false;
    };
    cell.querySelector('.statistics-metric-label').append(menu);
    return cell;
  }

  document.addEventListener('click', event => {
    document.querySelectorAll('#admin-statistics .stats-report-menu[open]').forEach(menu => {
      if (!menu.contains(event.target)) menu.open = false;
    });
  });

  function axisInterval(peak) {
    const scale = peak > 0 && peak < 1 ? peak / 4 : Math.max(1, peak / 4);
    const magnitude = 10 ** Math.floor(Math.log10(scale));
    return [1, 2, 5, 10].map(value => value * magnitude).find(value => value >= peak / 4);
  }

  function trend(root, periods, series, group, bars = false, ratio = false) {
    const legend = element('div', null, 'statistics-legend');
    const entries = Object.entries(series);
    const dual = entries.length>1 && Object.hasOwn(series, 'plays');
    const units = { plays: '次', publications: '个', registrations: '人' };
    const rightAxis = key => dual && (key === 'registrations' || key === 'publications');
    entries.forEach(([key, label], index) => {
      const item = element('span', label);
      if (dual) item.append(element('small', rightAxis(key) ? '右轴' : '左轴'));
      item.style.setProperty('--series', colors[index]);
      legend.append(item);
    });
    const peakFor = keys => Math.max(0, ...periods.flatMap(period => keys.map(key => period.metrics[key])));
    const peak = peakFor(dual ? ['plays'] : Object.keys(series));
    const width = Math.max(240, Math.round(root.clientWidth));
    const height = dual ? root.clientHeight : bars ? 180 : 250;
    const left = dual ? 56 : peak >= 1000 || ratio ? 50 : 32;
    const right = width - (dual ? 56 : 21), top = dual ? 32 : 14, bottom = height - 32;
    const step = (right - left) / periods.length;
    const interval = ratio ? 0.25 : axisInterval(peak);
    const rightInterval = dual ? axisInterval(peakFor(['publications', 'registrations'])) : interval;
    const ticks = ratio || dual ? 4 : Math.max(1, Math.ceil(peak / interval));
    const x = index => left + (index + 0.5) * step;
    const y = (value, key) => bottom - value / ((rightAxis(key) ? rightInterval : interval) * ticks) * (bottom - top);
    const dateLabel = period => period.label || (group === 'month' ? period.date.slice(0, 7) : period.date.slice(5));
    const viewport = element('div', null, 'statistics-plot');
    const plot = svgElement('svg', { viewBox: `0 0 ${width} ${height}`, width, height, tabindex: 0, role: 'group',
      'aria-label': `${entries.map(([, label]) => label).join('、')}趋势，使用左右方向键查看各时段` });
    const guide = svgElement('rect', { y: top, width: step, height: bottom - top, class: 'statistics-chart-shade', visibility: 'hidden' });
    plot.append(guide);

    if (dual) {
      plot.append(svgElement('text', { x: left - 10, y: 12, 'text-anchor': 'end' }, '次'),
        svgElement('text', { x: right + 10, y: 12 }, '个 / 人'));
      for (const x of [left, right]) {
        plot.append(svgElement('line', { x1: x, x2: x, y1: top, y2: bottom, class: 'statistics-axis' }));
      }
    }
    for (let i = 0; i <= ticks; i++) {
      const row = bottom - i / ticks * (bottom - top);
      if (dual) {
        const count = rightInterval * i;
        plot.append(svgElement('path', { d: `M${left},${row}h-5 M${right},${row}h5`, class: 'statistics-axis' }),
          svgElement('text', { x: right + 10, y: row + 4 },
          count >= 10000 ? compact.format(count) : format.format(count)));
      }
      const value = interval * i;
      plot.append(svgElement('line', { x1: left, x2: right, y1: row, y2: row, class: i ? 'statistics-grid-line' : 'statistics-grid-line statistics-baseline' }),
        svgElement('text', { x: left - 10, y: row + 4, 'text-anchor': 'end' },
          ratio ? percent.format(value) : value >= 10000 ? compact.format(value) : format.format(value)));
    }
    const labelCount = ratio ? periods.length : Math.min(periods.length, Math.max(2, Math.floor((right - left) / 75)));
    for (let i = 0; i < labelCount; i++) {
      const index = labelCount === 1 ? 0 : Math.round(i * (periods.length - 1) / (labelCount - 1));
      plot.append(svgElement('text', { x: x(index), y: bottom + 23, 'text-anchor': 'middle' }, dateLabel(periods[index])));
    }
    const barNodes = [];
    entries.forEach(([key], index) => {
      const points = periods.map((period, i) => [x(i), y(period.metrics[key], key)]);
      if (bars) {
        const barWidth = Math.min(ratio ? 32 : 20, step / 2.6);
        barNodes[index] = points.map(([cx, cy]) => {
          const bar = svgElement('rect', {
            x: cx + (index - entries.length / 2) * barWidth, y: cy, width: barWidth * 0.86, height: bottom - cy,
            rx: Math.min(3, barWidth / 3), fill: colors[index], class: 'statistics-bar'
          });
          plot.append(bar);
          return bar;
        });
      } else if (points.length === 1) {
        plot.append(svgElement('circle', { cx: points[0][0], cy: points[0][1], r: dual ? 7 - index * 2 : 4, fill: colors[index] }));
      } else {
        const coordinates = points.map(point => point.join(',')).join(' ');
        if (key === 'plays') {
          const gradient = svgElement('linearGradient', { id: 'statistics-play-fill', x1: 0, x2: 0, y1: 0, y2: 1 });
          gradient.append(svgElement('stop', { offset: 0, 'stop-color': colors[index], 'stop-opacity': .14 }),
            svgElement('stop', { offset: 1, 'stop-color': colors[index], 'stop-opacity': .01 }));
          plot.append(gradient, svgElement('polygon', {
            points: `${points[0][0]},${bottom} ${coordinates} ${points.at(-1)[0]},${bottom}`, fill: 'url(#statistics-play-fill)'
          }));
        }
        plot.append(svgElement('polyline', { points: coordinates, fill: 'none', stroke: colors[index],
          'stroke-width': index ? 2 : 2.4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
      }
    });

    const marker = svgElement('line', { y1: top, y2: bottom, class: 'statistics-chart-marker', visibility: 'hidden' });
    const dots = bars ? [] : entries.map(([, label], i) => svgElement('circle', {
      r: 4, fill: '#fff', stroke: highlights[i], 'stroke-width': 2.5, visibility: 'hidden'
    }));
    const overlay = svgElement('rect', { x: left, y: top, width: right - left, height: bottom - top, fill: 'transparent' });
    plot.append(marker, ...dots, overlay);
    const tip = element('div', null, 'statistics-tooltip statistics-chart-tip');
    tip.hidden = true;
    tip.setAttribute('role', 'tooltip');
    const readout = element('p', null, 'statistics-sr');
    readout.setAttribute('aria-live', 'polite');
    let active = -1;
    function clear() {
      if (active >= 0) barNodes.forEach((nodes, i) => nodes[active].setAttribute('fill', colors[i]));
      active = -1;
      [marker, guide, ...dots].forEach(node => node.setAttribute('visibility', 'hidden'));
      tip.hidden = true;
    }
    function highlight(index, keyboard = false) {
      const period = periods[index];
      const suffix = { day: '', week: ' 当周', month: ' 当月', hour: '' }[group];
      const label = period.label || (group === 'month' ? period.date.slice(0, 7) : period.date);
      if (active !== index) {
        clear();
        active = index;
        marker.setAttribute('x1', x(index));
        marker.setAttribute('x2', x(index));
        marker.setAttribute('visibility', bars ? 'hidden' : 'visible');
        guide.setAttribute('x', x(index) - step / 2);
        guide.setAttribute('visibility', bars ? 'visible' : 'hidden');
        dots.forEach((dot, i) => {
          dot.setAttribute('cx', x(index));
          dot.setAttribute('cy', y(period.metrics[entries[i][0]], entries[i][0]));
          dot.setAttribute('visibility', 'visible');
        });
        barNodes.forEach((nodes, i) => nodes[index].setAttribute('fill', highlights[i]));
        tip.replaceChildren(element('span', label + suffix, 'statistics-tip-title'));
        entries.forEach(([key, title], i) => {
          const value = ratio ? `${percent.format(period.metrics[key])} · ${format.format(period.count)} 人`
            : format.format(period.metrics[key]) + (dual ? ' ' + units[key] : '');
          const row = element('span', `${title}  ${value}`, 'statistics-tip-series');
          row.style.setProperty('--series', colors[i]);
          tip.append(row);
        });
        tip.hidden = false;
        const offset = x(index) * plot.clientWidth / width;
        const side = offset + tip.offsetWidth + 14 <= viewport.clientWidth ? offset + 12 : offset - tip.offsetWidth - 12;
        tip.style.left = `${Math.max(0, side)}px`;
      }
      if (keyboard) readout.textContent = tip.innerText;
    }
    function pointAt(event) {
      const rect = overlay.getBoundingClientRect();
      highlight(Math.max(0, Math.min(periods.length - 1, Math.floor((event.clientX - rect.left) / rect.width * periods.length))));
    }
    overlay.addEventListener('pointermove', pointAt);
    overlay.addEventListener('pointerdown', pointAt);
    overlay.addEventListener('pointerleave', event => { if (event.pointerType !== 'touch') clear(); });
    plot.addEventListener('blur', clear);
    plot.addEventListener('keydown', event => {
      if (event.key === 'Escape') clear();
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const next = active < 0 ? (event.key === 'ArrowLeft' ? periods.length - 1 : 0)
        : active + (event.key === 'ArrowLeft' ? -1 : 1);
      highlight(Math.max(0, Math.min(periods.length - 1, next)), true);
    });
    viewport.append(plot, tip);
    root.parentElement.querySelector('header .statistics-legend')?.remove();
    if (dual) {
      const heading = root.parentElement.querySelector('header');
      heading.append(legend);
      root.replaceChildren(viewport, readout);
    } else root.replaceChildren(legend, viewport, readout);
  }

  function distribution(root, caption, items) {
    const total = items.reduce((sum, item) => sum + item.count, 0);
    const layout = element('div', null, 'statistics-distribution');
    const ring = element('div', null, 'statistics-ring');
    const totalValue = element('span', format.format(total), 'statistics-ring-value');
    const totalLabel = element('span', caption);
    const center = element('div', null, 'statistics-ring-center');
    center.append(totalValue, totalLabel);
    const chart = svgElement('svg', { viewBox: '0 0 180 180', 'aria-hidden': 'true' });
    const track = { cx: 90, cy: 90, r: 74, fill: 'none', 'stroke-width': 18 };
    chart.append(svgElement('circle', { ...track, stroke: '#f0f2f5' }));
    const tip = element('div', null, 'statistics-tooltip statistics-ring-tip');
    tip.hidden = true;
    tip.setAttribute('role', 'tooltip');
    ring.append(chart, center, tip);
    let offset = 0;
    const legend = element('ul', null, 'statistics-report-list');
    for (const {label, color, activeColor, count, unit, suffix = ''} of items) {
      const fraction = total ? count / total : 0;
      const item = element('li');
      const entry = element('span', label);
      entry.tabIndex = 0;
      entry.style.setProperty('--series', color);
      entry.style.setProperty('--active-series', activeColor);
      entry.append(element('span', format.format(count), 'statistics-report-count'),
        element('span', percent.format(fraction), 'statistics-report-percent'));
      item.append(entry);
      legend.append(item);
      const share = fraction * 100;
      const gap = share === 100 ? 0 : Math.min(1.4, share / 4);
      const segment = svgElement('circle', { ...track, stroke: color, pathLength: 100,
        'stroke-dasharray': `${share - gap} ${100 - share + gap}`,
        'stroke-dashoffset': -offset, transform: 'rotate(-90 90 90)', class: 'statistics-ring-segment' });
      offset += share;
      function show() {
        entry.classList.add('is-highlighted');
        segment.setAttribute('stroke', activeColor);
        segment.setAttribute('stroke-width', 22);
        totalValue.textContent = format.format(count);
        totalLabel.textContent = label + suffix;
        tip.textContent = `${label}${suffix} ${format.format(count)} ${unit} · ${percent.format(fraction)}`;
        tip.hidden = false;
      }
      function hide() {
        entry.classList.remove('is-highlighted');
        segment.setAttribute('stroke', color);
        segment.setAttribute('stroke-width', 18);
        totalValue.textContent = format.format(total);
        totalLabel.textContent = caption;
        tip.hidden = true;
      }
      for (const [event, handler] of [['pointerenter', show], ['pointerleave', hide], ['focus', show], ['blur', hide]]) {
        entry.addEventListener(event, handler);
      }
      segment.addEventListener('pointerenter', show);
      segment.addEventListener('pointerleave', hide);
      if (count) chart.append(segment);
    }
    layout.append(ring, legend);
    root.replaceChildren(layout);
  }

  function pages(slides, label, ranges) {
    const carousel = element('div', null, 'statistics-carousel');
    const rail = element('div', null, 'statistics-carousel-rail');
    rail.setAttribute('role', 'group');
    rail.setAttribute('aria-label', label);
    const dots = element('div', null, 'statistics-pagination-dots');
    const controls = slides.map((slide, index) => {
      const page = element('div', null, 'statistics-carousel-page');
      page.append(slide);
      rail.append(page);
      const button = element('button');
      button.type = 'button';
      button.setAttribute('aria-label', ranges[index]);
      button.onclick = () => rail.scrollTo({ left: index * rail.clientWidth,
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      dots.append(button);
      return { page, button };
    });
    let index = 0;
    function selectPage() {
      index = Math.max(0, Math.min(controls.length - 1, Math.round(rail.scrollLeft / rail.clientWidth) || 0));
      controls.forEach(({ page, button }, position) => {
        page.setAttribute('aria-hidden', String(position !== index));
        button.setAttribute('aria-pressed', String(position === index));
      });
    }
    rail.addEventListener('scroll', selectPage, { passive: true });
    selectPage();
    const arrows = element('div', null, 'statistics-pagination-arrows');
    for (const [step, name] of [[-1, '上一页'], [1, '下一页']]) {
      const button = element('button');
      button.type = 'button';
      button.setAttribute('aria-label', label + name);
      const icon = svgElement('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
      icon.append(svgElement('path', {
        d: step < 0 ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7',
        fill: 'none', stroke: 'currentColor', 'stroke-width': 2,
        'stroke-linecap': 'round', 'stroke-linejoin': 'round'
      }));
      button.append(icon);
      button.onclick = () => controls[(index + step + controls.length) % controls.length].button.click();
      arrows.append(button);
    }
    carousel.append(rail, dots, arrows);
    return carousel;
  }

  function rankingTable(videos, offset, maximum) {
    const table = element('table', null, 'statistics-ranking');
    const header = table.createTHead().insertRow();
    for (const label of ['排名', '视频 / UP 主', '分区', '有效播放']) {
      const cell = element('th', label);
      cell.scope = 'col';
      header.append(cell);
    }
    const body = table.createTBody();
    videos.forEach((video, index) => {
      const row = body.insertRow();
      const rank = offset + index + 1;
      if (rank === 1) row.classList.add('statistics-rank-first');
      row.insertCell().textContent = rank;
      const videoLink = element('a', video.title);
      videoLink.href = '/video/'+encodeURIComponent(video.id);
      videoLink.target = '_blank';
      videoLink.rel = 'noopener';
      row.insertCell().append(videoLink, element('small', video.author || '—'));
      row.insertCell().textContent = video.category || '—';
      const plays = row.insertCell();
      const track = element('span', null, 'statistics-rank-track');
      track.setAttribute('aria-hidden', 'true');
      const fill = element('span');
      fill.style.width = `${video.plays / maximum * 100}%`;
      track.append(fill);
      plays.append(element('span', format.format(video.plays), 'statistics-rank-value'), track);
    });
    return table;
  }

  function ranking(root, videos) {
    if (!videos.length) {
      root.replaceChildren(element('p', '所选时段内暂无可上榜的公开视频。', 'statistics-empty'));
      return;
    }
    const maximum = videos[0].plays;
    const first = rankingTable(videos.slice(0, 5), 0, maximum);
    root.replaceChildren(videos.length <= 5 ? first : pages(
      [first, rankingTable(videos.slice(5), 5, maximum)], '热门视频排行', ['查看第 1 至 5 名', `查看第 6 至 ${videos.length} 名`]));
  }

  function demographic(root, total, buckets) {
    if (!total) {
      root.replaceChildren(element('p', '所选时段内暂无已识别观看用户。', 'statistics-empty'));
      return;
    }
    const list = element('ul', null, 'statistics-breakdown');
    for (const [label, count] of buckets) {
      const row = element('li');
      const header = element('div', null, 'statistics-breakdown-heading');
      const track = element('div', null, 'statistics-breakdown-track');
      const fill = element('span');
      fill.style.width = `${count / total * 100}%`;
      header.append(element('span', label), element('span', `${format.format(count)} 人 · ${percent.format(count / total)}`));
      track.append(fill);
      row.append(header, track);
      list.append(row);
    }
    root.replaceChildren(list);
  }

  function tagRanking(tags) {
    const table = element('table', null, 'statistics-tag-ranking');
    table.setAttribute('aria-label', '视频标签排行');
    const header = table.createTHead().insertRow();
    for (const label of ['排名', '标签名称', '公开视频数']) {
      const cell = element('th', label);
      cell.scope = 'col';
      header.append(cell);
    }
    const body = table.createTBody();
    tags.forEach((tag, index) => {
      const row = body.insertRow();
      row.insertCell().textContent = index + 1;
      const name = row.insertCell();
      name.textContent = name.title = tag.name;
      row.insertCell().textContent = format.format(tag.publications);
    });
    return table;
  }

  function videoTags(root, tags) {
    if (!tags.length) {
      root.replaceChildren(element('p', '所选时段内暂无公开视频标签。', 'statistics-empty'));
      return;
    }
    const profile = element('div', null, 'statistics-tag-profile');
    const cloud = element('div', null, 'statistics-tag-cloud');
    cloud.dataset.sparse = String(tags.length < 4);
    cloud.setAttribute('aria-hidden', 'true');
    tags.slice(0, 7).forEach(tag => {
      const word = element('span', tag.name);
      word.title = tag.name;
      cloud.append(word);
    });
    profile.append(cloud, tagRanking(tags));
    root.replaceChildren(profile);
  }

  window.AdminStatistics = function (root, api, pendingSection, updateReportAlert, personnel = {}) {
    root.querySelectorAll('.personnel-native').forEach(control=>control.personnelPicker?.dispose());
    const form = element('form', null, 'statistics-filters');
    const now = new Date();
    const today = date.format(now);
    function dateControl(label, value) {
      const wrapper = element('label', label);
      const input = element('input');
      input.type = 'date';
      input.value = value;
      input.min = '1000-01-01';
      input.max = today;
      input.required = true;
      wrapper.append(input);
      form.append(wrapper);
      return input;
    }
    const start = dateControl('开始日期', date.format(new Date(now.getTime() - 29 * 86400000)));
    const end = dateControl('结束日期', today);
    const group = select({ day: '按日', week: '按周', month: '按月' }, '统计粒度');
    group.value = 'day';
    const groupLabel = element('label', '统计粒度');
    groupLabel.append(group);
    const refresh = element('button', '查询', 'primary');
    refresh.type = 'submit';
    form.append(groupLabel);
    const operator = select({ '': '全部管理员' }, '按管理员筛选');
    operator.className = 'statistics-personnel';
    operator.title = '筛选实时待办、审核及举报处理数据';
    operator.value = '';
    operator.dataset.currentUid = String(personnel.currentUid || '');
    if (personnel.enabled) {
      const label = element('label', '人员');label.append(operator);form.append(label);
      window.AdminPersonnelPicker?.(operator);
      operator.onchange = () => { personnel.onchange?.(operator.value);loadLive();load(); };
    }
    form.append(refresh);

    const status = element('p', null, 'statistics-status');
    status.setAttribute('role', 'status');
    const results = element('div');
    results.hidden = true;
    const cards = element('div', null, 'statistics-metrics');
    const grid = element('div', null, 'statistics-panels');
    const processingTabs = element('div', null, 'statistics-processing-tabs');
    processingTabs.setAttribute('role', 'tablist');
    processingTabs.setAttribute('aria-label', '审核与举报处理趋势');
    const growthPanel = panel('平台增长趋势', '按所选日期范围汇总，首尾时段仅计算范围内的数据');
    growthPanel.card.classList.add('statistics-panel-wide', 'statistics-growth');
    const processingPanel = panel('审核与举报处理趋势', '按审核完成、举报提交或处理日期汇总', processingTabs);
    processingPanel.body.id = 'statistics-processing-chart';
    processingPanel.body.setAttribute('role', 'tabpanel');
    let processingKey = 'video';
    const tabs = Object.entries(processing).map(([key, [label]], index) => {
      const tab = element('button', label);
      tab.type = 'button';
      tab.id = 'statistics-tab-' + key;
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-controls', processingPanel.body.id);
      tab.onclick = () => {
        if (processingKey === key) return;
        processingKey = key;
        renderProcessing();
      };
      tab.onkeydown = event => {
        const target = { ArrowLeft: (index + tabs.length - 1) % tabs.length,
          ArrowRight: (index + 1) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key];
        if (!Number.isInteger(target)) return;
        event.preventDefault();
        tabs[target].focus();
        tabs[target].click();
      };
      processingTabs.append(tab);
      return tab;
    });
    const reportPanel = panel('待处理举报分布', '当前积压 · 按举报对象分类');
    const rankingPanel = panel('热门视频 Top 10', '按所选时段的有效播放排序，仅展示当前公开视频');
    rankingPanel.card.classList.add('statistics-panel-wide');
    const genderPanel = panel('观看用户性别分布', '来自用户自填资料');
    const agePanel = panel('观看用户年龄分布', '按统计结束日计算年龄');
    const hoursPanel = panel('每小时日均观看人数', '按北京时间逐日逐小时去重，再按所选日期取平均，无观看记录按 0 计');
    const activityPanel = panel('观看用户构成', '所选时段有有效播放的注册账号去重，占比以期末注册用户为基数');
    const tagsPanel = panel('视频标签分布', '按时段内上传且当前公开的视频数排行');
    tagsPanel.card.classList.add('statistics-panel-wide');
    const actions = element('nav', null, 'stats-actions');
    actions.setAttribute('aria-label', '统计区域');
    function button(label, action) {
      const node = element('button', label, 'stats-button');
      node.type = 'button';
      node.onclick = action;
      return node;
    }
    function heading(title) {
      const node = element('h2', title, 'stats-heading statistics-panel-wide');
      actions.append(button(title, () => {
        node.scrollIntoView({block:'start'});
        node.focus({preventScroll:true});
      }));
      node.tabIndex = -1;
      return node;
    }
    const live = element('section', null, 'statistics-overview');
    const liveHead = element('header', null, 'statistics-overview-heading');
    const liveStatus = element('span', null, 'statistics-status');
    liveStatus.setAttribute('role', 'status');
    const liveCards = element('div', null, 'statistics-metrics stats-live');
    const liveRefresh = button('刷新待办', loadLive);
    const auto = button('每分钟刷新待办', () => {
      auto.setAttribute('aria-pressed', String(auto.getAttribute('aria-pressed') !== 'true'));
    });
    auto.setAttribute('aria-pressed', 'false');
    liveHead.append(heading('实时待办'), liveStatus, auto, liveRefresh);
    live.append(liveHead, liveCards);
    const overview = element('section', null, 'statistics-overview');
    const overviewHead = element('header', null, 'statistics-overview-heading');
    const presets = element('div', null, 'stats-actions');
    const shift = (day,n) => new Date(Date.parse(day)+86400000*n).toISOString().slice(0,10);
    const quick = {
      '今日': day => [day,day], '昨日': day => [shift(day,-1),shift(day,-1)],
      '近7天': day => [shift(day,-6),day], '近30天': day => [shift(day,-29),day],
      '本周': day => [shift(day,-((new Date(day).getUTCDay()+6)%7)),day],
      '本月': day => [day.slice(0,8)+'01', day]
    };
    let preset = '近30天';
    function syncPresets() {
      for (const item of presets.children) item.setAttribute('aria-pressed', String(item.textContent === preset));
    }
    for (const [label,range] of Object.entries(quick)) {
      presets.append(button(label, () => {
        const day = date.format(new Date());
        start.max = end.max = day;
        [start.value,end.value] = range(day);
        preset = label;
        group.value = 'day';
        syncPresets();
        load();
      }));
    }
    syncPresets();
    for (const field of [start,end]) field.onchange = () => {
      preset = '';
      syncPresets();
      const span = (Date.parse(end.value)-Date.parse(start.value))/86400000;
      group.value = span >= 90 ? 'month' : span >= 30 ? 'week' : 'day';
    };
    const preferences = element('details',null,'stats-options');
    preferences.append(element('summary','自定义指标'));
    const enabled = new Set(['registrations','viewers','publications','plays','interactions']);
    for (const [key,label] of Object.entries({registrations:growth.registrations,viewers:'观看活跃用户',publications:growth.publications,plays:growth.plays,interactions:'互动总量'})) {
      const option=element('label',label);
      const check=element('input');
      check.type='checkbox';
      check.checked=true;
      check.onchange=()=>{
        if(!check.checked && enabled.size===1) {check.checked=true;return;}
        if(check.checked) enabled.add(key); else enabled.delete(key);
        const cell=cards.querySelector('[data-key="'+key+'"]');
        if (cell) cell.hidden=!check.checked;
      };
      option.prepend(check);
      preferences.append(option);
    }
    const download = button('导出 CSV', exportData);
    download.disabled = true;
    overviewHead.append(heading('经营概览'), presets, preferences, download);
    overview.append(overviewHead, form, status, cards);
    const audienceHeading = heading('用户分析');
    const contentHeading = heading('内容分析');
    const auditHeading = heading('审核治理');
    const fullscreen = button('全屏', async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await root.requestFullscreen();
      } catch { liveStatus.textContent = '当前浏览器无法开启全屏'; }
    });
    root.onfullscreenchange = () => fullscreen.textContent = document.fullscreenElement ? '退出全屏' : '全屏';
    if (document.fullscreenEnabled) actions.append(fullscreen);
    const scale = panel('平台规模','当前累计 · 不随日期变化');
    const breakdown = panel('互动构成','现存视频互动记录 · 投币按枚，其他按条');
    const active = panel('观看活跃趋势','每个时段内，同一注册用户多次有效观看只计 1 人。');
    const viewerCounts = element('div', null, 'stats-viewer-counts');
    const activeChart = element('div');
    active.body.append(viewerCounts, activeChart);
    const loyalty = panel('新用户留存情况','所选期间注册的用户中，在注册后指定那一天观看视频的比例。');
    loyalty.body.className = 'stats-retention';
    const heat = panel('观看热力图','北京时间 · 同一星期几、同一小时的日均去重观看人数，空白表示无样本');
    heat.card.classList.add('statistics-panel-wide');
    const categories = panel('分区播放排行','当前公开视频 · 有效播放次数');
    const authors = panel('UP 主播放排行','当前公开视频 · 有效播放次数');
    const auditEfficiency = panel('审核效率','包含视频与资料审核，耗时仅统计有提交时间的已完成记录。');
    const reportEfficiency = panel('举报处理效率','新增按举报时间统计，已处理按处理时间统计。');
    reportEfficiency.card.classList.add('stats-report-efficiency');
    const rankLabels = {plays:'有效播放',likes:'点赞',coins:'投币',favorites:'收藏',shares:'分享',comments:'评论',danmaku:'弹幕'};
    let rankKey = 'plays';
    const rankButtons = element('div', null, 'stats-actions');
    rankButtons.setAttribute('role', 'group');
    rankButtons.setAttribute('aria-label', '视频排行指标');
    for (const [key, label] of Object.entries(rankLabels)) {
      const option = button(label, () => {
        if (rankKey === key) return;
        rankKey = key;
        for (const item of rankButtons.children) {
          item.setAttribute('aria-pressed', String(item === option));
        }
        renderRank();
      });
      option.setAttribute('aria-pressed', String(key === rankKey));
      rankButtons.append(option);
    }
    rankingPanel.card.querySelector('header').append(rankButtons);
    rankingPanel.card.querySelector('p').textContent = '所选时段 · 仅统计当前公开视频的现存记录';
    grid.append(growthPanel.card, scale.card, breakdown.card,
      audienceHeading, active.card, loyalty.card, activityPanel.card, hoursPanel.card, heat.card, agePanel.card, genderPanel.card,
      contentHeading, rankingPanel.card, categories.card, authors.card, tagsPanel.card,
      auditHeading, auditEfficiency.card, reportEfficiency.card, processingPanel.card, reportPanel.card);
    results.append(grid);
    root.replaceChildren(actions, live, overview, results);
    const stamp = () => new Date().toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});
    const duration = minutes => minutes >= 1440 ? Math.floor(minutes/1440)+' 天 '+Math.floor(minutes%1440/60)+' 小时' : minutes >= 60 ? Math.floor(minutes/60)+' 小时 '+minutes%60+' 分' : minutes+' 分钟';
    let lastLive = '';
    async function loadLive() {
      if (liveRefresh.disabled) return;
      const selectedOperator = operator.value;
      liveRefresh.disabled = true;
      liveStatus.textContent = '更新中…';
      try {
        const current = await api('statistics/live'+(selectedOperator?'?operator='+encodeURIComponent(selectedOperator):''));
        if (!grid.isConnected || selectedOperator !== operator.value) return;
        const {pending,reports} = current;
        liveHead.querySelector('h2').textContent = current.personal ? '我的实时待办' : current.operator ? '所选管理员的实时待办' : '实时待办';
        reportPanel.card.querySelector('header p').textContent = current.personal
          ? '分配给我的当前积压 · 视频限授权分区 · 按举报对象分类' : current.operator ? '所选管理员的当前积压 · 按举报对象分类' : '当前积压 · 按举报对象分类';
        updateReportAlert?.(reports);
        function pendingMetric(key,label,count) {
          const cell = metric(label,count);
          const section = pendingSection(key);
          if (section) {
            const link = element('a','处理 →','statistics-go');
            link.href = '/admin/'+section+'?state=0';
            if(selectedOperator)link.href+='&operator='+encodeURIComponent(selectedOperator);
            link.setAttribute('aria-label','前往'+label);
            cell.querySelector('.statistics-metric-label').append(link);
          }
          return cell;
        }
        const counts = new Map(reports.map(report => [report.type, report.count]));
        const overdue = new Map(reports.map(report => [report.type, report.overdue]));
        liveCards.replaceChildren(pendingMetric('videos','待审视频',pending.videos),
          pendingMetric('profiles','待审资料',pending.profiles),
          queueMetric('待处理举报', reportTypes.map(([type, label, color]) => ({
            label: label + '举报', color, count: counts.get(type) || 0, queue: pendingSection('reportType', type)
          })), false, selectedOperator),
          queueMetric('超时待处理', [
            { label: '视频审核', color: '#389be2', count: pending.overdueVideos, queue: pendingSection('videos') },
            { label: '资料审核', color: '#29b697', count: pending.overdueProfiles, queue: pendingSection('profiles') },
            ...reportTypes.map(([type, label, color]) => ({
              label: label + '举报', color, count: overdue.get(type) || 0, queue: pendingSection('reportType', type)
            }))
          ], true, selectedOperator));
        distribution(reportPanel.body, '待处理总计', reportTypes.map(([type, label, color, activeColor]) => ({
          label, color, activeColor, count: counts.get(type) || 0, unit: '件', suffix: '举报'
        })));
        reportPanel.body.querySelectorAll('li > span').forEach((node,i) => {
          const queue = pendingSection('reportType',reportTypes[i][0]);
          if (!queue) return;
          const link = element('a');
          link.href = '/admin/'+queue+'?state=0';
          if(selectedOperator)link.href+='&operator='+encodeURIComponent(selectedOperator);
          link.className = 'stats-report-link';
          link.textContent = node.childNodes[0].textContent;
          node.childNodes[0].replaceWith(link);
        });
        lastLive = stamp();
        liveStatus.textContent = '不受日期筛选影响 · '+lastLive+' 更新';
      } catch (error) {
        if(selectedOperator !== operator.value)return;
        liveStatus.textContent = '待办更新失败，请重试'+(lastLive ? ' · 保留 '+lastLive+' 数据' : '');
        if (!lastLive) reportPanel.body.textContent = '待办暂不可用，请刷新待办';
      } finally {
        liveRefresh.disabled = false;
        if(grid.isConnected && selectedOperator !== operator.value)loadLive();
      }
    }
    const timer = setInterval(() => {
      if (!grid.isConnected) clearInterval(timer);
      else if (!document.hidden && auto.getAttribute('aria-pressed')==='true') loadLive();
    },60000);
    let applied, rankRequest=0;
    const rankCache = new Map();
    const rankBody = rankingPanel.body;
    const rankNote = rankingPanel.card.querySelector('header p');
    const rankDescription = rankNote.textContent;
    rankNote.setAttribute('role', 'status');
    let rankWidth = 0;
    async function renderRank() {
      const ticket=++rankRequest, key=rankKey;
      // Keep the space occupied by the previous page, even for a shorter result.
      if (rankBody.clientWidth !== rankWidth) {
        rankWidth = rankBody.clientWidth;
        rankBody.style.minHeight = '';
      }
      rankBody.style.minHeight = rankBody.offsetHeight + 'px';
      rankBody.setAttribute('aria-busy', 'true');
      rankNote.textContent = rankDescription;
      const loading = setTimeout(() => {
        if (ticket === rankRequest) rankNote.textContent = '正在更新' + rankLabels[key] + '排行…';
      }, 200);
      try {
        const videos = rankCache.get(key) ?? await api('statistics/ranking?'+new URLSearchParams({...applied,metric:key}));
        if (ticket!==rankRequest) return;
        rankCache.set(key, videos);
        ranking(rankBody,videos);
        rankBody.querySelectorAll('th:last-child').forEach(node=>node.textContent=rankLabels[key]);
      } catch {
        if (ticket===rankRequest) rankBody.replaceChildren(button('排行加载失败，重试',renderRank));
      } finally {
        clearTimeout(loading);
        if (ticket === rankRequest) {
          rankBody.setAttribute('aria-busy', 'false');
          rankNote.textContent = rankDescription;
        }
      }
    }
    function exportData() {
      const rows = [['时段起点','新增注册','新公开视频','有效播放','观看活跃','互动总量','视频通过','视频退回','资料通过','资料退回','新增举报','已处理举报']];
      for (const {date,metrics:m} of data.periods) rows.push([date,m.registrations,m.publications,m.plays,m.viewers,m.interactions,m.videoApproved,m.videoReturned,m.profileApproved,m.profileReturned,m.reportsNew,m.reportsHandled]);
      const link = element('a');
      link.download = '平台统计-'+applied.start+'-'+applied.end+'.csv';
      link.href = URL.createObjectURL(new Blob(['\uFEFF'+rows.map(row=>row.join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),1000);
    }

    let data, activeGroup;
    function renderGrowth() {
      const hourly = data.growthHours.length > 0;
      const periods = hourly ? data.growthHours.map(({hour, metrics}) => ({
        label: String(hour).padStart(2, '0') + ':00', metrics
      })) : data.periods;
      growthPanel.card.querySelector('h2').textContent = hourly ? '平台增长趋势（按小时）' : '平台增长趋势';
      trend(growthPanel.body, periods, {plays:growth.plays,publications:growth.publications,
        registrations:growth.registrations}, hourly ? 'hour' : activeGroup, periods.length===1);
    }
    function renderProcessing() {
      const activeId = 'statistics-tab-' + processingKey;
      for (const tab of tabs) {
        tab.setAttribute('aria-selected', String(tab.id === activeId));
        tab.tabIndex = tab.id === activeId ? 0 : -1;
      }
      processingPanel.body.setAttribute('aria-labelledby', activeId);
      trend(processingPanel.body, data.periods, processing[processingKey][1], activeGroup, true);
    }
    function renderHours() {
      const counts = new Map(data.audience.hours.map(({ hour, averageViewers }) => [hour, averageViewers]));
      if (!counts.size) {
        hoursPanel.body.replaceChildren(element('p', '所选时段内暂无有效播放记录。', 'statistics-empty'));
        return;
      }
      const periods = Array.from({ length: 24 }, (_, hour) => ({ label: `${String(hour).padStart(2, '0')}:00`,
        metrics: { viewers: counts.get(hour) || 0 } }));
      trend(hoursPanel.body, periods, { viewers: '日均观看人数' }, 'day');
    }
    function renderAudience() {
      const { viewers, gender } = data.audience;
      demographic(genderPanel.body, viewers, [['男', gender[0] || 0], ['女', gender[1] || 0], ['保密', gender[2] || 0]]);
      renderAge();
      renderHours();
      trend(activeChart,data.periods,{viewers:'观看人数'},activeGroup,data.periods.length===1);
    }
    function renderAge() {
      const { viewers, age } = data.audience;
      if (!viewers) {
        agePanel.body.replaceChildren(element('p', '所选时段内暂无已识别观看用户。', 'statistics-empty'));
        return;
      }
      const buckets = [['<16', age.under16], ['16–25', age['16to25']], ['26–40', age['26to40']],
        ['41+', age.over40], ['未知', age.unknown]];
      const periods = buckets.map(([label, count = 0]) => ({ label, count, metrics: { share: count / viewers } }));
      trend(agePanel.body, periods, { share: '年龄占比' }, 'day', true, true);
    }
    let lastWidth = 0;
    const resize = new ResizeObserver(entries => {
      if (!grid.isConnected) { resize.disconnect(); return; }
      const width = grid.clientWidth;
      if (!data || results.hidden || !width) return;
      if (width === lastWidth) {
        if (entries.some(entry => entry.target !== grid)) renderGrowth();
        return;
      }
      lastWidth = width;
      renderGrowth();
      renderProcessing();
      renderAudience();
    });
    resize.observe(grid);
    resize.observe(overview);
    resize.observe(growthPanel.body);

    function rows(panel, entries, bars=false) {
      const max = Math.max(1,...entries.map(([,v])=>Number(v)||0));
      panel.body.replaceChildren();
      if (!entries.length) panel.body.append(element('p','所选时段暂无数据','statistics-empty'));
      for (const [label,value] of entries) {
        const line = element('div',null,'stats-line');
        line.append(element('span',label),element('strong',typeof value==='number'?format.format(value):value));
        if (bars) line.style.setProperty('--amount',value/max*100+'%');
        panel.body.append(line);
      }
    }
    function heatmap(items) {
      const samples = Array(7).fill(0);
      for(let day=applied.start; day<=applied.end; day=shift(day,1)) samples[(new Date(day).getUTCDay()+6)%7]++;
      const cells = Array.from({length:7},()=>Array(24).fill(0));
      items.forEach(({weekdayIndex:i,h,viewers})=>cells[i][h]=viewers/samples[i]);
      const peak = Math.max(1,...cells.flat());
      const table = element('table',null,'stats-heat');
      table.setAttribute('aria-label','每小时日均观看人数');
      const head = table.createTHead().insertRow();
      head.append(element('th','星期'));
      for(let h=0;h<24;h++) head.append(element('th',h));
      const body = table.createTBody();
      cells.forEach((line,i)=>{
        const row=body.insertRow();
        row.append(element('th','一二三四五六日'[i]));
        line.forEach((v,h)=>{
          const cell=row.insertCell();
          if (!samples[i]) return;
          cell.style.backgroundColor='rgba(0,153,206,'+(.06+.94*v/peak)+')';
          cell.title='周'+'一二三四五六日'[i]+' '+h+' 时 · 日均 '+format.format(v)+' 人';
          cell.setAttribute('aria-label',cell.title);
        });
      });
      const hint=element('small','颜色越深，观看人数越多 · 峰值 '+format.format(Math.max(...cells.flat()))+' 人');
      table.onpointerover=e=>{if(e.target.title) hint.textContent=e.target.title;};
      heat.body.className='stats-heat-wrap';
      heat.body.replaceChildren(table,hint);
    }
    function renderViewing(summary, retention) {
      active.card.querySelector('p').textContent =
        '人数统计截至 ' + applied.end + '，每个时段内同一注册用户多次有效观看只计 1 人。';
      viewerCounts.replaceChildren();
      for (const [label, count] of [['当日观看', summary.dau], ['近 7 天观看', summary.wau], ['近 30 天观看', summary.mau]]) {
        const item = element('div');
        item.append(element('small', label), element('strong', format.format(count)));
        viewerCounts.append(item);
      }
      loyalty.body.replaceChildren();
      for (const day of [1, 7, 30]) {
        const item = retention.find(row => Number(row.n) === day);
        const row = element('div', null, 'stats-retention-row');
        const label = day === 1 ? '次日留存' : '第 ' + day + ' 天留存';
        row.append(element('span', label));
        if (item && item.eligible > 0) {
          const ratio = item.returnedUsers / item.eligible;
          const track = element('div', null, 'stats-retention-track');
          track.setAttribute('aria-hidden', 'true');
          const fill = element('div');
          fill.style.width = ratio * 100 + '%';
          track.append(fill);
          row.append(element('strong', percent.format(ratio)), track,
            element('small', format.format(item.eligible) + ' 人中有 ' + format.format(item.returnedUsers) + ' 人当天观看'));
        } else {
          row.append(element('small', '暂无符合统计条件的用户'));
        }
        loyalty.body.append(row);
      }
      loyalty.body.append(element('small', '仅统计指定日期已结束的用户。例如，12 月 1 日注册的用户，第 7 天留存看的是 12 月 8 日当天是否观看。'));
    }

    function renderEfficiency(target, incoming, completed, outcomes, seconds) {
      const report = target === reportEfficiency;
      const counts = element('div', null, 'stats-efficiency-counts');
      const net = incoming - completed;
      for (const [label, value, tone] of [
        [report ? '新增举报' : '新增审核', incoming, 'incoming'],
        [report ? '已处理' : '完成审核', completed, 'completed'],
        ['净增', net, net > 0 ? 'increase' : net < 0 ? 'decrease' : 'unchanged']
      ]) {
        const item = element('div');
        const sign = label === '净增' && value > 0 ? '+' : '';
        item.append(element('small', label), element('strong', sign + format.format(value), tone));
        counts.append(item);
      }
      const rate = element('div', null, 'stats-efficiency-line');
      rate.append(element('span', report ? '举报处置占比' : '审核通过率'));
      if (report) {
        const help = element('details', null, 'stats-efficiency-help');
        const toggle = element('summary', 'ⓘ');
        toggle.setAttribute('aria-label', '查看举报处置占比说明');
        help.append(toggle, element('span', '已处理的举报中，采取删除、下架或禁用措施的比例。'));
        rate.append(help);
      }
      const ratio = completed ? outcomes / completed : null;
      rate.append(element('strong', ratio === null ? '—' : percent.format(ratio)));
      const track = element('div', null, 'stats-efficiency-track');
      track.setAttribute('aria-hidden', 'true');
      const fill = element('div');
      fill.style.width = (ratio ?? 0) * 100 + '%';
      track.append(fill);
      const elapsed = element('div', null, 'stats-efficiency-line');
      elapsed.append(element('span', report ? '平均处理耗时' : '平均审核耗时'),
        element('strong', seconds == null ? '—' : duration(Math.round(seconds / 60))));
      target.body.replaceChildren(counts, rate, track, elapsed);
    }

    function renderSummary() {
      const {summary:s,interactions,retention,audit,handling}=data.insights;
      const total = {...data.totals, viewers:data.audience.viewers, interactions:0};
      const previous = {...s,interactions:0};
      const kinds = {};
      const buckets = new Map(data.insights.active.map(row=>[row.bucket,row.viewers]));
      for (const p of data.periods) {
        p.metrics.viewers=buckets.get(p.date)||0;
        p.metrics.interactions=0;
      }
      for (const {kind,eventDay,amount,prior} of interactions) {
        previous.interactions+=Number(prior);
        total.interactions+=Number(amount);
        kinds[kind]=(kinds[kind]||0)+Number(amount);
        if (amount) data.periods.findLast(p=>p.date<=eventDay).metrics.interactions+=Number(amount);
      }
      cards.replaceChildren();
      for(const [key,label] of Object.entries({registrations:growth.registrations,viewers:'观看活跃用户',publications:growth.publications,plays:growth.plays,interactions:'互动总量'})) {
        const cell=metric(label,total[key]), base=previous[key], delta=total[key]-base;
        const change=base ? (delta>0?'↑ ':delta<0?'↓ ':'')+percent.format(Math.abs(delta)/base) : delta?'上期为 0':'持平';
        const note=element('small','较上期 '+change,'stats-change');
        note.title='上期 '+format.format(base);
        cell.firstChild.append(note);
        const values = data.periods.map(p=>p.metrics[key]);
        if (values.length>1) {
          const peak=Math.max(1,...values);
          const spark=svgElement('svg',{viewBox:'0 0 100 22',preserveAspectRatio:'none','aria-hidden':true,class:'stats-spark'});
          const points=values.map((v,i)=>[100*i/(values.length-1),20-18*v/peak].join(',')).join(' ');
          spark.append(svgElement('polygon',{points:'0,22 '+points+' 100,22',fill:'#d9eff9'}),
            svgElement('polyline',{points,stroke:'#0088b8','stroke-width':1.5,'vector-effect':'non-scaling-stroke',fill:'none'}));
          cell.firstChild.append(spark);
        }
        cell.dataset.key=key;
        cell.hidden=!enabled.has(key);
        cards.append(cell);
      }
      rows(scale,[['累计注册用户',s.users],['当前公开视频',s.videos],['累计有效播放',s.allPlays],['有公开视频的创作者',s.creators]]);
      const interactionTypes = [
        ['likes', '#ff71a4', '#f74485'], ['coins', '#ffc674', '#efa746'],
        ['favorites', '#b39afa', '#9371eb'], ['shares', '#76dac2', '#32b699'],
        ['comments', '#69d1f3', '#16a8dc'], ['danmaku', '#829bfa', '#526fd9']
      ];
      distribution(breakdown.body, '互动总量', interactionTypes.map(([key, color, activeColor]) => ({
        label: rankLabels[key], color, activeColor, count: kinds[key] || 0, unit: key === 'coins' ? '枚' : '条'
      })));
      const share=(a,b)=>b?percent.format(a/b):'—';
      rows(activityPanel,[['截至期末注册用户',data.audience.platformUsers],['观看活跃用户',total.viewers],['观看活跃占比',share(total.viewers,data.audience.platformUsers)],['期间新注册观看用户',s.fresh],['此前注册观看用户',total.viewers-s.fresh]]);
      renderViewing(s, retention);
      for(const [key,p] of [['categories',categories],['authors',authors]]) rows(p,data.insights[key].map(r=>[r.label,r.amount]),true);
      const passed=total.videoApproved+total.profileApproved, completed=passed+total.videoReturned+total.profileReturned;
      renderEfficiency(auditEfficiency, audit.incoming, completed, passed, audit.secondsAvg);
      renderEfficiency(reportEfficiency, total.reportsNew, total.reportsHandled, handling.actionsTaken, handling.secondsAvg);
      heatmap(data.insights.heat);
    }
    let lastSuccess='';
    async function load() {
      if (refresh.disabled) return;
      const from=start.value,to=end.value,granularity=group.value;
      if (!form.reportValidity() || from>to || Date.parse(to)-Date.parse(from)>=366*86400000) {
        status.textContent='请选择不超过 366 天的有效日期范围。'+lastSuccess;
        status.dataset.error='true';
        return;
      }
      const fields=[...form.elements,...presets.children];
      fields.forEach(field=>field.disabled=true);
      overview.setAttribute('aria-busy','true');
      status.dataset.error='false';
      status.textContent='正在读取统计数据… '+lastSuccess;
      try {
        const query={start:from,end:to,group:granularity};
        if(personnel.enabled && operator.value)query.operator=operator.value;
        const next=await api('statistics/dashboard?'+new URLSearchParams(query));
        if (!grid.isConnected) return;
        data=next;
        const personal = data.insights.personal;
        const selected = Boolean(data.insights.operator);
        auditHeading.textContent = personal ? '我的审核治理' : selected ? '所选管理员的审核治理' : '审核治理';
        processingPanel.card.querySelector('header p').textContent = personal
          ? '仅本人负责的记录 · 视频限授权分区 · 按审核完成、举报提交或处理日期汇总'
          : selected ? '仅所选管理员负责的记录 · 按审核完成、举报提交或处理日期汇总' : '按审核完成、举报提交或处理日期汇总';
        auditEfficiency.card.querySelector('header p').textContent = personal
          ? '仅本人负责的资料审核及授权分区视频审核，耗时仅统计有提交时间的已完成记录。'
          : selected ? '仅所选管理员负责的视频与资料审核，耗时仅统计有提交时间的已完成记录。' : '包含视频与资料审核，耗时仅统计有提交时间的已完成记录。';
        reportEfficiency.card.querySelector('header p').textContent = personal
          ? '仅本人负责的举报 · 视频限授权分区 · 新增按举报时间，已处理按处理时间统计。'
          : selected ? '仅所选管理员负责的举报 · 新增按举报时间，已处理按处理时间统计。' : '新增按举报时间统计，已处理按处理时间统计。';
        applied=query;
        rankCache.clear();
        rankCache.set('plays', data.popular);
        activeGroup=granularity;
        results.hidden=false;
        renderSummary();
        lastWidth=grid.clientWidth;
        renderGrowth();
        renderProcessing();
        renderRank();
        renderAudience();
        videoTags(tagsPanel.body,data.tags);
        download.disabled=false;
        lastSuccess=from+' 至 '+to+' · 北京时间 · '+stamp()+' 更新 · 对比前一等长周期，含今日时截至同一时刻';
        status.textContent=lastSuccess;
      } catch(error) {
        status.dataset.error='true';
        status.textContent='统计更新失败，请重新查询。'+(lastSuccess?'保留上次结果 '+lastSuccess:error.message);
      } finally {
        fields.forEach(field=>field.disabled=false);
        overview.setAttribute('aria-busy','false');
      }
    }
    form.onsubmit = event => {event.preventDefault();load();};
    async function initialize() {
      refresh.disabled=liveRefresh.disabled=true;
      try {
        if(personnel.enabled) {
          const options=await personnel.load();
          if(!grid.isConnected)return;
          for(const item of options){
            const option=element('option',item.label+'（UID '+item.value+'）');option.value=item.value;operator.append(option);
          }
          const selected=personnel.operator||'';
          if(selected&&!options.some(item=>String(item.value)===selected)){
            const option=element('option','UID '+selected);option.value=selected;operator.append(option);
          }
          operator.value=selected;
          operator.personnelPicker?.sync();
        }
      }catch(error){status.dataset.error='true';status.textContent='人员列表读取失败，请重新进入统计大屏。';return;}
      finally{refresh.disabled=liveRefresh.disabled=false;}
      loadLive();load();
    }
    initialize();
  };
})();
