const loginPopup = el('login-popover');
const loginDialog = el('login-dialog');
const loginForm = el('login-form');
const registerForm = el('register-form');
const registerResult = el('register-result');
const passwordToggles = loginDialog.querySelectorAll('.password-toggle');
const accountNav = document.getElementById('nav-account');
let popupTimer;
let loginTrigger;
let currentAccount = null;
let accountResolved = false;
let accountNoticeTimer;
let cardTimer;
let registrationSubmitted = false;

function openAccountCard() {
  clearTimeout(cardTimer);
  accountNav.classList.add('card-open');
}

function closeAccountCard() {
  clearTimeout(cardTimer);
  cardTimer = setTimeout(() => accountNav.classList.remove('card-open'), 200);
}

accountNav.addEventListener('mouseenter', openAccountCard);
accountNav.addEventListener('mouseleave', closeAccountCard);
accountNav.addEventListener('focusin', openAccountCard);
accountNav.addEventListener('focusout', event => {
  if (!accountNav.contains(event.relatedTarget)) closeAccountCard();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') accountNav.classList.remove('card-open');
});

function accountNotice(message, placement, anchor) {
  const notice = el('account-notice');
  clearTimeout(accountNoticeTimer);
  notice.classList.toggle('coin-success-notice', placement === 'coin-success');
  notice.classList.toggle('coin-limit-notice', placement === 'coin-limit');
  notice.classList.toggle('comment-block-notice', placement === 'comment-block');
  notice.classList.toggle('space-notice', placement === 'space');
  notice.style.removeProperty('--notice-left');
  notice.style.removeProperty('--notice-top');
  notice.textContent = message;
  notice.hidden = false;
  if (anchor) {
    const rect = anchor.getBoundingClientRect();
    const inset = notice.offsetWidth / 2 + 8;
    const center = Math.max(inset, Math.min(rect.left + rect.width / 2, document.documentElement.clientWidth - inset));
    notice.style.setProperty('--notice-left', `${center + window.scrollX}px`);
    const top = rect.top + window.scrollY - notice.offsetHeight - 12;
    notice.style.setProperty('--notice-top', `${Math.max(8, top)}px`);
  }
  accountNoticeTimer = setTimeout(() => notice.hidden = true, 3200);
}

const levelTips = [
  [['浏览视频', '推荐、热门、分区与视频详情'], ['搜索与标签', '搜索视频/UP主、搜索历史、标签相关'], ['个人中心', '个人资料、历史记录、我的关注、我的粉丝']],
  [['弹幕与互动', '发送弹幕、点赞、投币、举报、转发'], ['收藏与私信', '我的收藏、收藏视频/合集、私信、消息通知'], ['基础浏览权益', 'Lv0 的全部功能']],
  [['创作与投稿', '视频投稿、我的合集、草稿箱'], ['评论与充电', '发布评论、回复评论、为 UP 主充电'], ['互动与基础权益', 'Lv1 及以下的全部功能']],
];

function renderLevelTip(level) {
  const tip = el('card-level-tip');
  tip.textContent = '';
  const head = document.createElement('strong');
  head.textContent = '作为 Lv' + level + '，你可以：';
  tip.append(head);
  levelTips[level].forEach(([title, detail], index) => {
    const item = document.createElement('p');
    item.textContent = (index + 1) + '. ' + title;
    const note = document.createElement('small');
    note.textContent = detail;
    item.append(note);
    tip.append(item);
  });
  const more = document.createElement('a');
  more.href = '/level';
  more.target = '_self';
  more.textContent = '会员等级相关说明 >';
  tip.append(more);
}

function renderCardLevel(value) {
  const level = Math.max(0, Math.min(2, parseInt(String(value).replace(/\D/g, ''), 10) || 0));
  const badge = el('card-level');
  badge.src = '/assets/lv' + level + '.svg';
  badge.alt = 'LV' + level;
  const next = el('card-level-to');
  next.hidden = level === 2;
  if (level < 2) {
    next.src = '/assets/lv' + (level + 1) + '.svg';
    next.alt = 'LV' + (level + 1);
  }
  renderLevelTip(level);
  return level;
}

function setupAdminReturn(account) {
  const link = el('nav-admin-return');
  link.hidden = account?.adminSession !== true;
  link.href = '/admin/statistics';
  link.onclick = null;
  if (link.hidden) return;
  let source;
  try { source = JSON.parse(sessionStorage.getItem('admin-return')); } catch { return; }
  if (!source || source.uid !== String(account.uid) || !/^[a-z-]+$/.test(source.section)) return;
  link.href = '/admin/' + source.section;
  if (!source.channel || typeof BroadcastChannel !== 'function') return;
  link.onclick = event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const channel = new BroadcastChannel(source.channel);
    event.preventDefault();
    const request = crypto.getRandomValues(new Uint32Array(4)).join('-');
    // If the original tab was closed, open its section in this tab instead.
    const fallback = setTimeout(() => {
      channel.close();
      location.assign(link.href);
    }, 900);
    channel.onmessage = ({data}) => {
      if (data?.type !== 'ready' || data.request !== request) return;
      clearTimeout(fallback);
      channel.close();
      window.close();
      if (!window.closed) location.assign(link.href);
    };
    channel.postMessage({type:'return', section:source.section, uid:source.uid, request});
  };
}

function renderAccount(account) {
  currentAccount = account;
  accountResolved = true;
  el('nav-login').hidden = Boolean(account);
  el('nav-account').hidden = !account;
  setupAdminReturn(account);
  if (account) {
    el('card-name').textContent = account.name;
    renderCardLevel(account.level);
    el('nav-account-space').title = account.name + '的个人空间';
    const avatar = el('nav-account-image');
    avatar.onerror = () => { avatar.onerror = null; avatar.src = '/assets/guest-avatar.gif'; };
    avatar.src = '/api/authors/' + encodeURIComponent(account.uid) + '/avatar';
    loadAccountCard(account.uid);
  }
  window.dispatchEvent(new CustomEvent('accountchange', { detail: account }));
}

async function loadAccountCard(uid) {
  try {
    const summary = await authApi('me/summary');
    if (!summary || String(summary.uid) !== String(uid)) return;
    el('card-name').textContent = summary.name;
    const level = renderCardLevel(summary.level);
    el('card-quiz-entry').hidden = level !== 0;
    el('card-level-next').hidden = level === 0;
    el('card-coins').textContent = Math.round(Number(summary.coins) || 0);
    el('card-bcoins').textContent = Math.round(Number(summary.bcoins) || 0);
    el('card-following').textContent = summary.following;
    el('card-followers').textContent = summary.followers;
    el('card-videos').textContent = summary.videos;
    const avatar = el('card-avatar');
    avatar.onerror = () => { avatar.onerror = null; avatar.src = '/assets/guest-avatar.gif'; };
    avatar.src = '/api/authors/' + encodeURIComponent(uid) + '/avatar';
    const exp = Number(summary.experience) || 0;
    const next = summary.nextExp == null ? null : Number(summary.nextExp);
    const bar = el('card-level-bar');
    if (next == null) {
      bar.style.width = '100%';
      el('card-level-next').textContent = '已达最高等级';
    } else if (next <= 0) {
      bar.style.width = '100%';
      el('card-level-next').textContent = '完成转正答题即可升级';
    } else {
      bar.style.width = Math.min(100, Math.round(exp / next * 100)) + '%';
      el('card-level-next').textContent = `当前成长${exp}，距离升级Lv${level + 1}还需${Math.max(0, next - exp)}`;
    }
  } catch {
    if (String(currentAccount?.uid) !== String(uid)) return;
    for (const id of ['card-coins', 'card-bcoins', 'card-following', 'card-followers', 'card-videos']) {
      el(id).textContent = '—';
    }
    el('card-level-next').textContent = '数据加载失败';
  }
}

async function authApi(action, data) {
  const options = { cache: 'no-store' };
  if (data !== undefined) {
    const { token } = await authApi('csrf');
    Object.assign(options, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': token },
      body: JSON.stringify(data),
    });
  }
  const response = await fetch('/api/auth/' + action, options);
  if (response.status === 204) return;
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.message || '账号服务暂不可用，请稍后重试');
    error.status = response.status;
    throw error;
  }
  return result;
}

async function refreshAccount() {
  try { renderAccount(await authApi('me')); }
  catch (error) {
    if (error.status === 401) renderAccount(null);
    else if (personalSpace) window.dispatchEvent(new Event('accountloaderror'));
  }
}

function hideLoginPopup() {
  clearTimeout(popupTimer);
  loginPopup.hidden = true;
}

function showLoginPopup(button) {
  if (loginDialog.open || currentAccount) return;
  clearTimeout(popupTimer);
  loginTrigger = button;
  const full = button.dataset.login === '登录';
  el('login-popover-title').textContent = full ? '登录后你可以：' : {
    消息: '登录即可查看消息', 收藏: '登录即可查看我的收藏', 历史: '登录即可查看历史记录',
  }[button.dataset.login] || '';
  el('login-benefits').hidden = !full;
  el('popover-register').hidden = !full;
  loginPopup.classList.toggle('compact', !full);
  loginPopup.hidden = false;
  const rect = button.getBoundingClientRect();
  const left = Math.max(12, Math.min(rect.left + rect.width / 2 - loginPopup.offsetWidth / 2,
    document.documentElement.clientWidth - loginPopup.offsetWidth - 12));
  loginPopup.style.left = left + window.scrollX + 'px';
  loginPopup.style.top = rect.bottom + window.scrollY + 20 + 'px';
}

function openLogin(button = loginTrigger) {
  if (currentAccount) {
    accountNotice('你已登录，此功能暂未开放');
    return;
  }
  loginTrigger = button;
  hideLoginPopup();
  showAuthView('login');
}

function showAuthView(view) {
  setMascots(false);
  const adminPanel = document.getElementById('admin-login-form');
  if (adminPanel) adminPanel.hidden = true;
  const adminEntry = document.getElementById('admin-login-entry');
  if (adminEntry) adminEntry.textContent = '管理员';
  resetPasswordVisibility();
  resetRegistrationValidation();
  loginForm.hidden = view !== 'login';
  registerForm.hidden = view !== 'register';
  registerResult.hidden = view !== 'result';
  el('login-title').textContent = { login: '手机号登录', register: '注册账号', result: '注册成功' }[view];
  for (const id of ['login-message', 'copy-message']) el(id).textContent = '';
  if (!loginDialog.open) loginDialog.showModal();
  const first = view === 'login' ? loginForm.elements.phone
    : view === 'register' ? registerForm.elements.phone : el('registered-uid');
  loginFields.forEach(clearRegistrationError);
  if (view === 'register' || view === 'login') refreshCaptcha(view === 'login' ? loginForm : registerForm);
  first.focus();
}

function delayHidePopup() {
  clearTimeout(popupTimer);
  popupTimer = setTimeout(hideLoginPopup, 160);
}

document.querySelectorAll('[data-login]').forEach((button) => {
  if (!button.hasAttribute('data-interaction')) button.addEventListener('click', () => openLogin(button));
  if (button.dataset.login === '创作中心' || button.closest('.space-actions') || button.hasAttribute('data-login-only')) return;
  button.addEventListener('mouseenter', () => showLoginPopup(button));
  button.addEventListener('mouseleave', delayHidePopup);
  button.addEventListener('focus', () => showLoginPopup(button));
  button.addEventListener('blur', (event) => {
    if (!loginPopup.contains(event.relatedTarget)) delayHidePopup();
  });
});
loginPopup.addEventListener('mouseenter', () => clearTimeout(popupTimer));
loginPopup.addEventListener('mouseleave', delayHidePopup);
loginPopup.addEventListener('focusin', () => clearTimeout(popupTimer));
loginPopup.addEventListener('focusout', (event) => {
  if (!loginPopup.contains(event.relatedTarget)) delayHidePopup();
});
el('popover-login').onclick = () => openLogin();
el('close-login').onclick = () => loginDialog.close();
el('back-to-login').onclick = () => showAuthView('login');
document.querySelectorAll('[data-register]').forEach((entry) => entry.addEventListener('click', (event) => {
  event.preventDefault();
  loginTrigger = entry.closest('#login-popover') ? el('nav-login') : loginTrigger;
  hideLoginPopup();
  showAuthView('register');
}));
loginDialog.addEventListener('click', (event) => {
  if (event.target !== loginDialog) return;
  const rect = loginDialog.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) loginDialog.close();
});
loginDialog.addEventListener('close', () => {
  loginForm.reset();
  registerForm.reset();
  resetPasswordVisibility();
  resetRegistrationValidation();
  setMascots(false);
  (currentAccount ? el('nav-account-space') : loginTrigger)?.focus({ preventScroll: true });
  hideLoginPopup();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') hideLoginPopup();
});
window.addEventListener('resize', hideLoginPopup);

function setMascots(coverEyes) {
  const state = coverEyes ? 'close' : 'open';
  document.querySelector('.mascot-left').src = '/assets/login-22-' + state + '.png';
  document.querySelector('.mascot-right').src = '/assets/login-33-' + state + '.png';
}
function setPasswordVisibility(toggle, visible) {
  el(toggle.getAttribute('aria-controls')).type = visible ? 'text' : 'password';
  toggle.setAttribute('aria-pressed', String(visible));
}

function resetPasswordVisibility() {
  loginDialog.querySelectorAll('.password-toggle').forEach((toggle) => setPasswordVisibility(toggle, false));
}

function bindPasswordToggle(toggle) {
  toggle.addEventListener('click', () => {
    setPasswordVisibility(toggle, toggle.getAttribute('aria-pressed') === 'false');
  });
  const field = toggle.closest('.password-field');
  field.addEventListener('focusin', () => setMascots(true));
  field.addEventListener('focusout', (event) => {
    if (!field.contains(event.relatedTarget)) setMascots(false);
  });
}
passwordToggles.forEach(bindPasswordToggle);

const registrationFields = [...registerForm.querySelectorAll('input')];
const loginFields = [...loginForm.querySelectorAll('input')];
for (const input of [...registrationFields, ...loginFields]) {
  const wrapper = document.createElement('div');
  wrapper.className = 'registration-input';
  input.before(wrapper);
  wrapper.append(input);
  const error = document.createElement('span');
  error.className = 'registration-input-error';
  error.id = input.form.id + '-error-' + input.name;
  error.hidden = true;
  error.setAttribute('aria-live', 'polite');
  wrapper.append(error);
  input.removeAttribute('aria-describedby');
  input.setAttribute('aria-errormessage', error.id);
}

function clearRegistrationError(input) {
  input.removeAttribute('aria-invalid');
  el(input.getAttribute('aria-errormessage')).hidden = true;
  el(input.getAttribute('aria-errormessage')).textContent = '';
}

function showRegistrationError(input, message) {
  input.setAttribute('aria-invalid', 'true');
  const error = el(input.getAttribute('aria-errormessage'));
  error.textContent = message;
  error.hidden = false;
}

function resetRegistrationValidation() {
  registrationSubmitted = false;
  registrationFields.forEach(clearRegistrationError);
  el('register-message').textContent = '';
}

function refreshCaptcha(form = registerForm) {
  el(form === loginForm ? 'login-captcha' : 'register-captcha').src = '/api/auth/captcha?t=' + Date.now();
  form.elements.captcha.value = '';
}
el('refresh-captcha').onclick = () => refreshCaptcha(registerForm);
el('refresh-login-captcha').onclick = () => refreshCaptcha(loginForm);
loginForm.addEventListener('input', event => {
  if (loginFields.includes(event.target)) clearRegistrationError(event.target);
});

function validateLogin() {
  loginFields.forEach(clearRegistrationError);
  let valid = true;
  const check = (field, condition, message) => {
    if (!condition) { showRegistrationError(loginForm.elements.namedItem(field), message); valid = false; }
  };
  check('phone', /^1[3-9][0-9]{9}$/.test(loginForm.elements.phone.value), '请输入有效的11位手机号');
  check('password', Boolean(loginForm.elements.password.value), '请输入密码');
  check('captcha', /^[0-9]{6}$/.test(loginForm.elements.captcha.value), '请输入6位动态验证码');
  return valid;
}

function validateRegistration() {
  const name = registerForm.elements.namedItem('name');
  const phone = registerForm.elements.phone;
  const captcha = registerForm.elements.captcha;
  const password = el('register-password');
  const confirmation = el('register-confirmation');
  const messages = [];
  registrationFields.forEach(clearRegistrationError);

  function addError(input, message) {
    showRegistrationError(input, message);
    messages.push(message);
  }

  if ((registrationSubmitted || phone.value) && !/^1[3-9][0-9]{9}$/.test(phone.value)) addError(phone, '请输入有效的 11 位手机号');
  if (registrationSubmitted && !/^[0-9]{6}$/.test(captcha.value)) addError(captcha, '请输入 6 位动态验证码');
  if (registrationSubmitted && name.validity.valueMissing) addError(name, '请输入昵称');
  if (registrationSubmitted || password.value) {
    if (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])[\s\S]{8,}$/.test(password.value)) addError(password, '密码至少8位，须包含大小写字母和数字');
    else if (new TextEncoder().encode(password.value).length > 72) {
      addError(password, '密码不能超过 72 个 UTF-8 字节');
    }
  }
  if (registrationSubmitted && !confirmation.value) addError(confirmation, '请再次输入密码');
  else if (confirmation.value && password.value !== confirmation.value) {
    addError(confirmation, '两次输入的密码不一致');
  }

  const message = el('register-message');
  message.textContent = '';
  return messages.length === 0;
}

registerForm.addEventListener('focusout', (event) => {
  if (!registrationSubmitted && event.target.matches('.password-field input')
      && !event.target.closest('.password-field').contains(event.relatedTarget)) {
    validateRegistration();
  }
});
registerForm.addEventListener('input', event => {
  if (registrationFields.includes(event.target)) clearRegistrationError(event.target);
  if (registrationSubmitted) validateRegistration();
});

async function submitAuth(event, action, messageId) {
  event.preventDefault();
  const form = event.currentTarget;
  const submit = form.querySelector('button[type="submit"]');
  if (submit.disabled) return;
  if (action === 'login' && !validateLogin()) return;
  if (action === 'register') {
    registrationSubmitted = true;
    if (!validateRegistration()) return;
  }
  const data = Object.fromEntries(new FormData(form));

  submit.disabled = true;
  el(messageId).textContent = '';
  try {
    const account = await authApi(action, data);
    renderAccount(account);
    form.reset();
    if (action === 'register') {
      el('registered-uid').value = data.phone;
      el('registered-space').href = el('nav-account-space').href;
      showAuthView('result');
    } else {
      loginDialog.close();
      if (studioLogin) location.replace(studioLogin);
    }
  } catch (error) {
    refreshCaptcha(form);
    const message = error.status ? error.message : '连接失败，请稍后重试';
    if (action === 'register') {
      const field = /验证码/.test(message) ? 'captcha' : /手机号/.test(message) ? 'phone'
        : /昵称/.test(message) ? 'name' : /两次|再次/.test(message) ? 'confirmation'
        : /密码/.test(message) ? 'password' : null;
      if (field) showRegistrationError(registerForm.elements.namedItem(field), message);
      else accountNotice(message);
    } else {
      const field = /验证码/.test(message) ? 'captcha' : /手机号/.test(message) && !/或密码/.test(message) ? 'phone'
        : /密码/.test(message) ? 'password' : null;
      if (field) showRegistrationError(loginForm.elements.namedItem(field), message);
      else accountNotice(message);
    }
  } finally {
    submit.disabled = false;
  }
}

loginForm.addEventListener('submit', (event) => submitAuth(event, 'login', 'login-message'));
registerForm.addEventListener('submit', (event) => submitAuth(event, 'register', 'register-message'));
el('copy-uid').onclick = async () => {
  const uid = el('registered-uid');
  try {
    await navigator.clipboard.writeText(uid.value);
    el('copy-message').textContent = '手机号已复制';
  } catch {
    uid.select();
    el('copy-message').textContent = '已选中手机号，请手动复制';
  }
};
async function doLogout(button) {
  button.disabled = true;
  try {
    await authApi('logout', {});
    renderAccount(null);
    el('nav-login').focus();
    accountNotice('已退出登录');
  } catch {
    accountNotice('退出失败，请重试');
  } finally {
    button.disabled = false;
  }
}
el('card-logout').onclick = (event) => doLogout(event.currentTarget);

window.addEventListener('pageshow', (event) => { if (event.persisted) refreshAccount(); });
const registrationPage = ['/service/注册', '/service/' + encodeURIComponent('注册')].includes(path);
const studioLogin = path === '/' && new Map([['1', '/studio'], ['upload', '/studio/upload']])
  .get(new URLSearchParams(location.search).get('studio-login'));
refreshAccount().then(() => {
  if (new URLSearchParams(location.search).get('admin-login') === '1') {
    document.getElementById('admin-login-entry').click();
    try {
      if (sessionStorage.getItem('admin-phone-changed')) {
        sessionStorage.removeItem('admin-phone-changed');
        adminLoginForm.querySelector('[role="status"]').textContent = '手机号已修改，请使用新手机号和原密码重新登录';
      } else if (sessionStorage.getItem('admin-password-changed')) {
        sessionStorage.removeItem('admin-password-changed');
        adminLoginForm.querySelector('[role="status"]').textContent = '密码已修改，请使用新密码重新登录';
      }
    } catch {}
    return;
  }
  if (studioLogin) {
    if (currentAccount) location.replace(studioLogin);
    else openLogin(el('nav-login'));
  } else if (registrationPage && !currentAccount) {
    showAuthView('register');
  }
});

// Administrators use the shared dialog, with no registration or user-session side effects.
const adminLoginEntry = document.createElement('button');
adminLoginEntry.id = 'admin-login-entry';
adminLoginEntry.type = 'button';
adminLoginEntry.textContent = '管理员';
adminLoginEntry.style.cssText = 'position:absolute;right:62px;top:20px;border:0;background:transparent;color:#00aeec;cursor:pointer;font:inherit;font-size:14px';
loginDialog.append(adminLoginEntry);
const adminLoginForm = document.createElement('form');
adminLoginForm.id = 'admin-login-form';
adminLoginForm.className = 'login-form';
adminLoginForm.hidden = true;
adminLoginForm.innerHTML = '<div class="login-fields"><label><span>手机号</span><input name="phone" type="tel" autocomplete="username" placeholder="请输入管理员手机号" maxlength="11" pattern="1[3-9][0-9]{9}" required></label><div class="password-field"><label for="admin-login-password">密码</label><input id="admin-login-password" name="password" type="password" autocomplete="current-password" placeholder="请输入管理员密码" maxlength="72" required><button type="button" class="password-toggle" aria-controls="admin-login-password" aria-label="显示密码" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-password-eye"/><path class="password-toggle-slash" d="M3 3l18 18"/></svg></button></div></div><p class="login-message" role="status"></p><p style="font-size:12px;color:#9499a0">管理员账号由系统分配</p><div class="login-actions"><button type="button" class="secondary">返回用户登录</button><button type="submit" class="login-primary">登录</button></div>';
loginDialog.append(adminLoginForm);
bindPasswordToggle(adminLoginForm.querySelector('.password-toggle'));
adminLoginForm.querySelector('.secondary').onclick = () => showAuthView('login');
adminLoginEntry.onclick = () => {
  if (!adminLoginForm.hidden) { showAuthView('login'); return; }
  resetPasswordVisibility();
  setMascots(false);
  loginForm.hidden = registerForm.hidden = registerResult.hidden = true;
  adminLoginForm.hidden = false;
  adminLoginEntry.textContent = '用户登录';
  el('login-title').textContent = '管理员登录';
  hideLoginPopup();
  if (!loginDialog.open) loginDialog.showModal();
  adminLoginForm.elements.phone.focus();
};
loginDialog.addEventListener('close', () => adminLoginForm.reset());

function recoveryApi(action, data) {
  return authApi(action.replace(/^password/, 'recovery'), data || {});
}

for (const form of [loginForm, adminLoginForm]) {
  const forgot = document.createElement('button');
  forgot.type = 'button';
  forgot.className = 'forgot-password';
  forgot.textContent = '忘记密码？';
  const status = form.querySelector('[role="status"]');
  const line = document.createElement('div');
  line.className = 'login-feedback';
  status.before(line);
  line.append(status, forgot);
  forgot.onclick = () => {
    const admin = form === adminLoginForm;
    form.hidden = adminLoginEntry.hidden = true;
    form.elements.password.value = '';
    resetPasswordVisibility();
    setMascots(false);
    openPasswordChange(recoveryApi, '', () => {
      status.textContent = '密码已重置，请使用新密码登录';
    }, {
      host: loginDialog,
      phone: form.elements.phone.value,
      restore(phone) {
        adminLoginEntry.hidden = false;
        if (!loginDialog.open) return;
        form.elements.phone.value = phone;
        status.textContent = '';
        if (admin) adminLoginEntry.click();
        else showAuthView('login');
      }
    });
  };
}
adminLoginForm.onsubmit = async event => {
  event.preventDefault();
  const button = adminLoginForm.querySelector('[type="submit"]');
  const message = adminLoginForm.querySelector('[role="status"]');
  button.disabled = true; message.textContent = '';
  try {
    const { token } = await authApi('csrf');
    const response = await fetch('/api/admin/login', {method:'POST', headers:{'Content-Type':'application/json','X-CSRF-Token':token}, body:JSON.stringify(Object.fromEntries(new FormData(adminLoginForm)))});
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.message || data.detail || ({401:'手机号或密码错误',403:'管理员账号已停用或会话失效',503:'管理员手机号配置尚未完成'}[response.status]) || '登录失败，请稍后重试');
    }
    const { UID } = await response.json();
    try {
      sessionStorage.removeItem('admin.tabs.' + UID);
      sessionStorage.removeItem('admin-return');
    } catch { /* Storage may be disabled. */ }
    location.assign('/admin/statistics');
  } catch(error) { message.textContent = error.message; }
  finally { button.disabled = false; }
};
