function openPasswordChange(api, maskedPhone, onSuccess, recovery) {
  if (document.querySelector('.password-change')) return;
  const dialog = document.createElement(recovery ? 'section' : 'dialog');
  dialog.className = 'password-change';
  dialog.setAttribute('aria-labelledby', 'pc-title');
  dialog.innerHTML = `
    <form>
      <h2 id="pc-title"></h2>
      <fieldset>
        <p>请输入当前账号的完整手机号 <strong></strong></p>
        <label for="pc-phone">手机号</label>
        <input id="pc-phone" type="tel" autocomplete="off" required maxlength="11"
               pattern="1[3-9][0-9]{9}" placeholder="请输入 11 位手机号">
      </fieldset>
      <fieldset>
        <div class="pc-instructions">
          <label for="pc-slider">向右拖动滑块，完成拼图</label>
          <button type="button" class="pc-refresh">换一张</button>
        </div>
        <div class="pc-scene">
          <img class="pc-background" alt="拼图背景" draggable="false">
          <img class="pc-piece" alt="" draggable="false">
        </div>
        <input id="pc-slider" type="range" min="0" max="300" step="1" value="0" aria-describedby="pc-hint">
        <p id="pc-hint">松开滑块自动验证，也可用方向键调整后点击验证。</p>
      </fieldset>
      <fieldset>
        <p>新密码至少 8 位，须包含大小写字母和数字。前台和管理后台共用密码，修改后所有设备都需重新登录。</p>
        <label for="pc-password">新密码</label>
        <div class="pc-field"><input id="pc-password" type="password" required autocomplete="new-password"><button type="button" class="pc-eye" aria-label="显示新密码" aria-pressed="false"></button></div>
        <label for="pc-repeat">确认新密码</label>
        <div class="pc-field"><input id="pc-repeat" type="password" required autocomplete="new-password"><button type="button" class="pc-eye" aria-label="显示确认新密码" aria-pressed="false"></button></div>
      </fieldset>
      <p role="alert"></p>
      <footer><button type="button" class="pc-back">取消</button><button type="submit" class="pc-next"></button></footer>
    </form>`;
  (recovery?.host || document.body).append(dialog);
  const find = selector => dialog.querySelector(selector);
  const phone = find('#pc-phone'), slider = find('#pc-slider'), next = find('.pc-next');
  const back = find('.pc-back'), feedback = find('[role=alert]');
  const refresh = find('.pc-refresh');
  const scene = find('.pc-scene'), piece = find('.pc-piece'), background = find('.pc-background');
  let step, verification, puzzleId, revision = 0;
  find('strong').textContent = maskedPhone || '';
  if (recovery) {
    phone.value = recovery.phone;
    find('fieldset p').textContent = '请输入需要找回密码的账号手机号。';
    find('h2').hidden = true;
    dialog.setAttribute('aria-labelledby', 'login-title');
  }
  slider.oninput = () => {
    piece.style.left = (Number(slider.value) / 360 * 100) + '%';
    slider.style.setProperty('--progress', (Number(slider.value) / 3) + '%');
  };
  slider.onpointerup = () => {
    if (!slider.disabled && Number(slider.value) > 0) find('form').requestSubmit();
  };
  async function loadPuzzle(message = '') {
    const ticket = ++revision;
    puzzleId = null;
    slider.disabled = refresh.disabled = true;
    scene.style.visibility = 'hidden';
    feedback.textContent = message || '正在加载拼图…';
    slider.value = '0';
    slider.oninput();
    try {
      const puzzle = await api('password/puzzle');
      if (revision !== ticket) return;
      background.src = puzzle.background;
      piece.src = puzzle.piece;
      await Promise.all([background.decode(), piece.decode()]);
      if (revision !== ticket) return;
      puzzleId = puzzle.id;
      scene.style.visibility = 'visible';
      slider.disabled = false;
      feedback.textContent = message;
      slider.focus();
    } catch (error) {
      if (revision === ticket) feedback.textContent = error.message || '拼图加载失败，请换一张';
    } finally {
      if (revision === ticket) refresh.disabled = false;
    }
  }
  refresh.onclick = () => loadPuzzle();
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  for (const toggle of dialog.querySelectorAll('.pc-eye')) {
    const input = toggle.previousElementSibling;
    toggle.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/>
      <circle cx="12" cy="12" r="2.5"/>
      <path class="pc-slash" d="M3 3l18 18"/>
    </svg>`;
    toggle.setAttribute('aria-controls', input.id);
    toggle.onclick = () => {
      input.type = input.type === 'password' ? 'text' : 'password';
      toggle.setAttribute('aria-pressed', String(input.type === 'text'));
    };
  }
  function show(index, message = '') {
    revision++;
    step = index;
    const title = recovery ? recovery.host.querySelector('#login-title') : find('h2');
    title.textContent = [recovery ? '忘记密码' : '确认手机号', '人机认证', '设置新密码'][step];
    next.textContent = ['确认', '验证', recovery ? '重置密码' : '确认修改'][step];
    back.textContent = step === 1 ? '上一步' : recovery ? '返回登录' : '取消';
    feedback.textContent = message;
    dialog.querySelectorAll('fieldset').forEach((group, i) => {
      group.disabled = group.hidden = i !== step;
    });
    if (step === 1) loadPuzzle();
    if (step === 2) {
      if (recovery) recovery.phone = phone.value;
      phone.value = '';
    }
    if (dialog.open || recovery) find('fieldset:not([hidden]) input').focus();
  }
  function cleanup() {
    revision++;
    find('form').reset();
    dialog.remove();
    recovery?.host.removeEventListener('close', cleanup);
    recovery?.host.removeEventListener('cancel', preventBusyClose);
    if (recovery) recovery.restore(recovery.phone);
  }
  function preventBusyClose(event) { if (next.disabled) event.preventDefault(); }
  back.onclick = () => step === 1 ? show(0) : recovery ? cleanup() : dialog.close();
  if (recovery) {
    recovery.host.addEventListener('close', cleanup);
    recovery.host.addEventListener('cancel', preventBusyClose);
  } else {
    dialog.oncancel = preventBusyClose;
    dialog.onclose = cleanup;
  }
  find('form').onsubmit = async event => {
    event.preventDefault();
    if (next.disabled) return;
    if (step === 0) return show(1);
    if (step === 1 && !puzzleId) return;
    feedback.textContent = '';
    next.disabled = back.disabled = refresh.disabled = true;
    try {
      if (step === 1) {
        slider.disabled = true;
        const result = await api('password/verify', { phone: phone.value, puzzleId, position: Number(slider.value) });
        verification = result.verification;
        feedback.classList.add('pc-success');
        feedback.textContent = '验证成功';
        await pause(450);
        feedback.classList.remove('pc-success');
        show(2);
      } else {
        const newPassword = find('#pc-password').value, confirmation = find('#pc-repeat').value;
        if (newPassword !== confirmation) throw Error('两次输入的新密码不一致');
        await api('password', { newPassword, confirmation, verification });
        if (recovery && !recovery.host.open) return;
        if (recovery) cleanup();
        else dialog.close();
        onSuccess();
      }
    } catch (error) {
      if (error.status === 412) {
        find('form').reset();
        for (const toggle of dialog.querySelectorAll('.pc-eye')) {
          if (toggle.previousElementSibling.type === 'text') toggle.click();
        }
        show(0, error.message);
      } else if (step === 1 && error.message.includes('手机号')) {
        show(0, error.message);
      } else {
        feedback.textContent = error.message;
        if (step === 1) {
          await pause(700);
          await loadPuzzle(error.message);
        }
      }
    } finally {
      next.disabled = back.disabled = refresh.disabled = false;
    }
  };
  show(0);
  if (!recovery) dialog.showModal();
}
