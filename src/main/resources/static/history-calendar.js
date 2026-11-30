function setupHistoryDatePicker(root, onChange) {
  const wrap = root.querySelector('.hr-date-range');
  const start = root.querySelector('.hr-start-date'), end = root.querySelector('.hr-end-date');
  const triggers = [root.querySelector('.hr-start-trigger'), root.querySelector('.hr-end-trigger')];
  const menu = node('div', 'hr-calendar'); menu.hidden = true;
  menu.setAttribute('role', 'dialog'); menu.setAttribute('aria-label', '选择观看日期范围');
  const heading = node('div', 'hr-calendar-head'), year = node('button'), month = node('button');
  const previous = node('button', 'hr-calendar-nav', '‹'), today = node('button', 'hr-calendar-current', '今日'), next = node('button', 'hr-calendar-nav', '›');
  previous.setAttribute('aria-label', '上一页'); next.setAttribute('aria-label', '下一页');
  heading.append(year, month, previous, today, next);
  const body = node('div', 'hr-calendar-body');
  menu.append(heading, body); wrap.append(menu);
  let mode = 'days', field = 0, viewYear, viewMonth, draft = '', hover = '', opener;
  const todayKey = () => new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Shanghai'}).format(new Date());
  const dateKey = date => date.toISOString().slice(0,10);
  const parse = key => new Date(key + 'T00:00:00Z');
  const pretty = key => key ? key.replace(/^(\d+)-(\d+)-(\d+)$/, (_,y,m,d)=>`${y}年${Number(m)}月${Number(d)}日`) : '';
  function sync() {
    triggers.forEach((trigger,i) => {
      const value = i ? end.value : start.value;
      trigger.textContent = pretty(value) || (i ? '结束日期' : '开始日期');
      trigger.classList.toggle('selected', Boolean(value));
      trigger.classList.toggle('active', !menu.hidden && field === i);
      trigger.setAttribute('aria-expanded', String(!menu.hidden && field === i));
    });
  }
  function close(focus = false) { menu.hidden = true; draft = ''; hover = ''; sync(); if (focus) opener?.focus(); }
  function open(index) {
    if (!menu.hidden && field === index) return close();
    field = index; opener = triggers[index]; mode = 'days'; draft = ''; hover = '';
    const base = (index ? end.value : start.value) || start.value || end.value || todayKey();
    const date = parse(base); viewYear = date.getUTCFullYear(); viewMonth = date.getUTCMonth();
    menu.hidden = false; sync(); draw();
  }
  function disabled(key) {
    if (key > todayKey() || key < '2009-01-01') return true;
    if (draft || !start.value || !end.value) return false;
    return field === 0 ? key > end.value : key < start.value;
  }
  function paintRange() {
    const a = draft || start.value, b = draft ? hover || draft : end.value;
    const low = a && b ? (a < b ? a : b) : '', high = a && b ? (a > b ? a : b) : '';
    body.querySelectorAll('[data-date]').forEach(button => {
      const key = button.dataset.date;
      button.classList.toggle('in-range', Boolean(low && key > low && key < high));
      button.classList.toggle('endpoint', key === a || key === b);
    });
  }
  function choose(key) {
    if (disabled(key)) return;
    if (!start.value || !end.value) {
      if (!draft) { draft = key; hover = key; paintRange(); return; }
      start.value = draft < key ? draft : key; end.value = draft > key ? draft : key;
    } else if (field === 0) start.value = key;
    else end.value = key;
    close(); onChange(); opener?.focus();
  }
  function draw() {
    year.textContent = viewYear + '年'; month.textContent = (viewMonth + 1) + '月';
    today.textContent = mode === 'years' ? '今年' : mode === 'months' ? '当月' : '今日';
    body.replaceChildren();
    const current = todayKey(), currentYear = Number(current.slice(0,4)), currentMonth = Number(current.slice(5,7))-1;
    if (mode !== 'days') {
      body.className = 'hr-calendar-body hr-calendar-options';
      const first = mode === 'years' ? Math.max(2009,viewYear-17) : 0;
      const last = mode === 'years' ? Math.min(currentYear,first+17) : 11;
      for (let value=first; value<=last; value++) {
        const button = node('button', '', mode === 'years' ? String(value) : (value+1)+'月');
        button.disabled = mode === 'months' && viewYear === currentYear && value > currentMonth;
        button.classList.toggle('endpoint', value === (mode === 'years' ? viewYear : viewMonth));
        button.onclick = () => { if (mode === 'years') {viewYear=value;viewMonth=Math.min(viewMonth,viewYear===currentYear?currentMonth:11);} else viewMonth=value; mode='days';draw(); };
        body.append(button);
      }
    } else {
      body.className = 'hr-calendar-body';
      const weekdays = node('div', 'hr-calendar-weekdays');
      for (const label of ['一','二','三','四','五','六','日']) weekdays.append(node('span','',label));
      const grid = node('div', 'hr-calendar-days');
      const first = new Date(Date.UTC(viewYear,viewMonth,1));
      const offset = (first.getUTCDay()+6)%7;
      // The original includes the preceding week when the month starts on Monday.
      const count = Math.ceil(((offset||7)+new Date(Date.UTC(viewYear,viewMonth+1,0)).getUTCDate())/7)*7;
      for (let i=0; i<count; i++) {
        const date=new Date(Date.UTC(viewYear,viewMonth,1-(offset||7)+i)), key=dateKey(date);
        const button=node('button','',String(date.getUTCDate())); button.dataset.date=key;
        button.setAttribute('aria-label', pretty(key)); button.disabled=disabled(key);
        button.classList.toggle('outside',date.getUTCMonth()!==viewMonth);
        button.classList.toggle('today',key===current);
        button.onclick=()=>choose(key);
        button.onmouseenter=()=>{if(draft&&!button.disabled){hover=key;paintRange();}};
        grid.append(button);
      }
      body.append(weekdays,grid); paintRange();
    }
    previous.disabled = mode === 'years' ? viewYear-17<=2009 : viewYear===2009 && (mode==='months'||viewMonth===0);
    next.disabled = viewYear>=currentYear && (mode!=='days'||viewMonth>=currentMonth);
  }
  function move(direction) {
    if (mode==='years') viewYear=Math.max(2009,Math.min(Number(todayKey().slice(0,4)),viewYear+direction*18));
    else if (mode==='months') viewYear+=direction;
    else {const date=new Date(Date.UTC(viewYear,viewMonth+direction,1));viewYear=date.getUTCFullYear();viewMonth=date.getUTCMonth();}
    draw();
  }
  previous.onclick=()=>move(-1);next.onclick=()=>move(1);
  year.onclick=()=>{mode=mode==='years'?'days':'years';draw();};month.onclick=()=>{mode=mode==='months'?'days':'months';draw();};
  today.onclick=()=>{const date=parse(todayKey());viewYear=date.getUTCFullYear();viewMonth=date.getUTCMonth();draw();};
  triggers.forEach((trigger,i)=>trigger.onclick=()=>open(i));
  document.addEventListener('pointerdown',event=>{if(!wrap.contains(event.target))close();});
  wrap.addEventListener('keydown',event=>{if(event.key==='Escape'){event.stopPropagation();close(true);}});
  sync();
  return {close, reset:()=>{close();sync();}};
}
