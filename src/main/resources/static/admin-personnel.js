(() => {
  'use strict';
  let sequence = 0;
  window.AdminPersonnelPicker = function (control) {
    if (control.personnelPicker) return control.personnelPicker;
    const create = (tag, className, text) => {
      const element = document.createElement(tag);
      element.className = className;
      if (text != null) element.textContent = text;
      return element;
    };
    const wrapper = create('div', 'personnel-picker');
    control.before(wrapper); wrapper.append(control);
    control.classList.add('personnel-native'); control.tabIndex = -1;
    const trigger = create('button', 'personnel-trigger'); trigger.type = 'button';
    const name = create('span', 'personnel-name');
    const uid = create('span', 'personnel-uid');
    const arrow = create('span', 'personnel-arrow'); arrow.setAttribute('aria-hidden', 'true');
    trigger.append(name, uid, arrow); wrapper.append(trigger);
    const menu = create('div', 'personnel-menu');
    menu.id = 'personnel-options-' + ++sequence;
    menu.setAttribute('role', 'listbox'); menu.setAttribute('aria-label', '管理员');
    menu.setAttribute('popover', 'manual'); menu.hidden = true;
    trigger.setAttribute('aria-label', '按管理员筛选');
    trigger.setAttribute('aria-haspopup', 'listbox'); trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', menu.id);
    let open = false, disposed = false;
    const options = () => Array.from(control.options);
    function label(option) {
      if (!option) return '全部管理员';
      const suffix = '（UID ' + option.value + '）';
      return option.value && option.text.endsWith(suffix) ? option.text.slice(0, -suffix.length) : option.text;
    }
    function isMe(option) {
      return Boolean(option?.value) && option.value === control.dataset.currentUid;
    }
    function renderName(element, option) {
      element.replaceChildren(create('span', 'personnel-name-text', label(option)));
      if (isMe(option)) element.append(create('span', 'personnel-me', '（我）'));
    }
    function position() {
      const rect = trigger.getBoundingClientRect();
      const width = Math.min(Math.max(rect.width, 320), window.innerWidth - 24);
      const below = window.innerHeight - rect.bottom - 18;
      const above = rect.top - 18;
      const up = below < 180 && above > below;
      const height = Math.max(80, Math.min(320, up ? above : below));
      Object.assign(menu.style, { width: width + 'px', maxHeight: height + 'px',
        left: Math.max(12, Math.min(rect.left, window.innerWidth - width - 12)) + 'px',
        top: (up ? Math.max(12, rect.top - menu.scrollHeight - 6, rect.top - height - 6) : rect.bottom + 6) + 'px' });
    }
    function close(focus = false) {
      if (!open) return;
      open = false;
      if (menu.hidePopover) menu.hidePopover();
      menu.hidden = true; trigger.setAttribute('aria-expanded', 'false');
      if (focus && control.isConnected) trigger.focus();
    }
    function sync() {
      const selected = options().find(option => option.value === control.value) || options()[0];
      renderName(name, selected); uid.textContent = selected?.value ? 'UID ' + selected.value : '';
      trigger.title = label(selected) + (isMe(selected) ? '（我）' : '') + (selected?.value ? '（UID ' + selected.value + '）' : '');
      trigger.disabled = control.disabled;
      if (open) close();
    }
    function show() {
      if (disposed || control.disabled) return;
      menu.replaceChildren();
      const entries = options();
      const uidWidth = Math.max(9, ...entries.map(option => option.value ? option.value.length + 4 : 0));
      menu.style.setProperty('--personnel-uid-width', uidWidth + 'ch');
      for (const option of entries) {
        const row = create('button', 'personnel-option'); row.type = 'button'; row.tabIndex = -1;
        row.dataset.value = option.value; row.disabled = option.disabled;
        row.setAttribute('role', 'option'); row.setAttribute('aria-selected', String(option.value === control.value));
        const caption = create('span', 'personnel-name'); renderName(caption, option);
        caption.title = label(option) + (isMe(option) ? '（我）' : '');
        row.append(caption, create('span', 'personnel-uid', option.value ? 'UID ' + option.value : ''));
        row.onclick = () => {
          control.value = option.value; close(true); sync();
          control.dispatchEvent(new Event('change', { bubbles: true }));
        };
        menu.append(row);
      }
      (document.fullscreenElement || document.body).append(menu);
      menu.hidden = false; open = true;
      if (menu.showPopover) menu.showPopover(); else menu.removeAttribute('popover');
      position(); trigger.setAttribute('aria-expanded', 'true');
      const active = menu.querySelector('[aria-selected="true"]') || menu.firstElementChild;
      active?.focus(); active?.scrollIntoView({ block: 'nearest' });
    }
    trigger.onclick = () => open ? close() : show();
    function keyboard(event) {
      if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); close(true); }
      else if (event.key === 'Tab' && open) close(true);
      else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        event.preventDefault();
        if (!open) { show(); return; }
        const rows = Array.from(menu.children).filter(row => !row.disabled);
        const index = rows.indexOf(document.activeElement);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1
          : (index + (event.key === 'ArrowUp' ? -1 : 1) + rows.length) % rows.length;
        rows[next]?.focus(); rows[next]?.scrollIntoView({ block: 'nearest' });
      }
    }
    trigger.addEventListener('keydown', keyboard); menu.addEventListener('keydown', keyboard);
    const outside = event => { if (!wrapper.contains(event.target) && !menu.contains(event.target)) close(); };
    const reposition = () => { if (open) position(); };
    const reset = () => queueMicrotask(sync);
    const form = control.closest('form');
    document.addEventListener('pointerdown', outside);
    window.addEventListener('resize', reposition); window.addEventListener('scroll', reposition, true);
    control.addEventListener('change', sync); form?.addEventListener('reset', reset);
    sync();
    return control.personnelPicker = { sync, close, setVisible(visible) { wrapper.hidden = !visible; if (!visible) close(); },
      dispose() {
        disposed = true; close(); menu.remove();
        document.removeEventListener('pointerdown', outside);
        window.removeEventListener('resize', reposition); window.removeEventListener('scroll', reposition, true);
        control.removeEventListener('change', sync); form?.removeEventListener('reset', reset);
      }
    };
  };
})();
