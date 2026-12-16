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
    control.append(element('span', label, 'statistics-metric-label'), element('span', value, 'statistics-metric-value'));
    cell.append(control);
    return cell;
  }

  function axisInterval(peak) {
    const scale = peak > 0 && peak < 1 ? peak / 4 : Math.max(1, peak / 4);
    const magnitude = 10 ** Math.floor(Math.log10(scale));
    return [1, 2, 5, 10].map(value => value * magnitude).find(value => value >= peak / 4);
  }

  function trend(root, periods, series, group, bars = false, ratio = false) {
    const legend = element('div', null, 'statistics-legend');
    const entries = Object.entries(series);
    const dual = Object.hasOwn(series, 'plays');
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
    if (dual) {
      const heading = root.parentElement.querySelector('header');
      heading.querySelector('.statistics-legend')?.remove();
      heading.append(legend);
      root.replaceChildren(viewport, readout);
    } else root.replaceChildren(legend, viewport, readout);
  }

  function reportDistribution(root, reports) {
    const counts = new Map(reports.map(report => [report.type, report.count]));
    const total = reports.reduce((sum, report) => sum + report.count, 0);
    const layout = element('div', null, 'statistics-distribution');
    const ring = element('div', null, 'statistics-ring');
    const totalValue = element('span', format.format(total), 'statistics-ring-value');
    const totalLabel = element('span', '待处理总计');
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
    for (const [type, label, color, activeColor] of reportTypes) {
      const count = counts.get(type) || 0;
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
        totalLabel.textContent = label + '举报';
        tip.textContent = `${label}举报 ${format.format(count)} 件 · ${percent.format(fraction)}`;
        tip.hidden = false;
      }
      function hide() {
        entry.classList.remove('is-highlighted');
        segment.setAttribute('stroke', color);
        segment.setAttribute('stroke-width', 18);
        totalValue.textContent = format.format(total);
        totalLabel.textContent = '待处理总计';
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
    function selectPage() {
      const index = Math.max(0, Math.min(controls.length - 1, Math.round(rail.scrollLeft / rail.clientWidth) || 0));
      controls.forEach(({ page, button }, position) => {
        page.setAttribute('aria-hidden', String(position !== index));
        button.setAttribute('aria-pressed', String(position === index));
      });
    }
    rail.addEventListener('scroll', selectPage, { passive: true });
    selectPage();
    carousel.append(rail, dots);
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
      row.insertCell().append(element('span', video.title), element('small', video.author || '—'));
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

  function platformFunnel(root, { platformUsers, viewers }) {
    const funnel = element('div', null, 'statistics-funnel');
    const stages = element('div', null, 'statistics-funnel-stages');
    for (const [label, count] of [['平台注册用户', platformUsers], ['所选时段活跃用户', viewers]]) {
      const stage = element('div', null, 'statistics-funnel-stage');
      stage.append(element('span', label), element('span', format.format(count), 'statistics-funnel-value'));
      stages.append(stage);
    }
    const share = element('div', null, 'statistics-funnel-share');
    share.append(element('span', '活跃用户占比'), element('span', platformUsers ? percent.format(viewers / platformUsers) : '—'));
    funnel.append(stages, share);
    root.replaceChildren(funnel);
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

  window.AdminStatistics = function (root, api, pendingSection) {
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
    form.append(groupLabel, refresh);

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
    const activityPanel = panel('平台用户活跃情况', '活跃用户按所选时段内有有效播放的注册账号去重');
    const tagsPanel = panel('视频标签分布', '按时段内上传且当前公开的视频数排行');
    tagsPanel.card.classList.add('statistics-panel-wide');
    const audienceHeading = element('header', null, 'statistics-section-heading statistics-panel-wide');
    audienceHeading.append(element('h2', '平台用户画像'));
    grid.append(growthPanel.card, processingPanel.card, reportPanel.card, rankingPanel.card,
      audienceHeading, genderPanel.card, agePanel.card, activityPanel.card, hoursPanel.card, tagsPanel.card);
    const overview = element('section', null, 'statistics-overview');
    const overviewHead = element('header', null, 'statistics-overview-heading');
    const overviewTitle = element('div');
    overviewTitle.append(element('h2', '数据概览'), status);
    overviewHead.append(overviewTitle, form);
    overview.append(overviewHead, cards);
    results.append(grid);
    root.replaceChildren(overview, results);

    let data, activeGroup;
    function renderGrowth() {
      const top = growthPanel.card.getBoundingClientRect().top + window.scrollY;
      growthPanel.card.style.setProperty('--growth-top', Math.round(top) + 'px');
      const hourly = data.growthHours?.length > 0;
      const periods = hourly ? data.growthHours.map(({hour, metrics}) => ({
        label: String(hour).padStart(2, '0') + ':00', metrics
      })) : data.periods;
      growthPanel.card.querySelector('h2').textContent = hourly ? '平台增长趋势（按小时）' : '平台增长趋势';
      trend(growthPanel.body, periods, { plays: growth.plays, publications: growth.publications,
        registrations: growth.registrations }, hourly ? 'hour' : activeGroup);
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
      platformFunnel(activityPanel.body, data.audience);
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
      renderAge();
      renderHours();
    });
    resize.observe(grid);
    resize.observe(overview);
    resize.observe(growthPanel.body);

    async function load() {
      const from = start.value, to = end.value, granularity = group.value;
      if (from > to || Date.parse(to) - Date.parse(from) >= 366 * 86400000) {
        status.textContent = '请选择不超过 366 天的日期范围，结束日期不能早于开始日期。';
        status.dataset.error = 'true';
        return;
      }
      refresh.disabled = true;
      results.setAttribute('aria-busy', 'true');
      overview.setAttribute('aria-busy', 'true');
      status.dataset.error = 'false';
      status.textContent = '正在读取统计数据…';
      try {
        data = await api('statistics/dashboard?' + new URLSearchParams({ start: from, end: to, group: granularity }));
        if (!grid.isConnected) return;
        activeGroup = granularity;
        const pendingReports = data.reports.reduce((sum, report) => sum + report.count, 0);
        function pendingMetric(key, label, count) {
          const cell = metric(label, count);
          const section = pendingSection(key, data.reports);
          if (section) {
            const link = element('a', '前往', 'statistics-go');
            link.href = '/admin/' + section + '?state=0';
            link.setAttribute('aria-label', '前往' + label);
            cell.querySelector('.statistics-metric-label').append(link);
          }
          return cell;
        }
        cards.replaceChildren(
          pendingMetric('videos', '待审视频', data.pending.videos),
          pendingMetric('profiles', '待审资料', data.pending.profiles),
          pendingMetric('reports', '待处理举报', pendingReports),
          metric(growth.registrations, data.totals.registrations),
          metric(growth.publications, data.totals.publications),
          metric(growth.plays, data.totals.plays));
        results.hidden = false;
        lastWidth = grid.clientWidth;
        renderGrowth();
        renderProcessing();
        reportDistribution(reportPanel.body, data.reports);
        ranking(rankingPanel.body, data.popular);
        renderAudience();
        videoTags(tagsPanel.body, data.tags);
        status.textContent = (from === to ? (from === today ? '今日 · ' : '') + from : from + ' 至 ' + to) + '（北京时间）';
      } catch (error) {
        results.hidden = true;
        cards.replaceChildren();
        status.dataset.error = 'true';
        status.textContent = `暂时无法加载统计数据。${error.message}`;
      } finally {
        refresh.disabled = false;
        results.setAttribute('aria-busy', 'false');
        overview.setAttribute('aria-busy', 'false');
      }
    }
    form.onsubmit = event => {
      event.preventDefault();
      if (!refresh.disabled) load();
    };
    load();
  };
})();
