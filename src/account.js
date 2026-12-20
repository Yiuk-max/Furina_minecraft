import { api } from './api.js';

const $ = (s) => document.querySelector(s);
const menu = $('#account-menu');
const toggle = $('#account-toggle');
const auth = $('#auth');
const form = $('#auth form');
const { email, code, password, confirmPassword } = form.elements;
const security = $('#password-form');
const { currentPassword, newPassword, repeatPassword } = security.elements;
const feedback = $('#password-form output');
const send = $('#send');
const output = $('#auth output');
const codeStatus = $('#code-status');
const modes = {
  login: ['登录', '登录后即可保存皮肤、分享工作室链接和导出工程图。', '登录'],
  register: ['邮箱注册', '验证邮箱并设置密码，注册成功后自动登录。', '注册并登录'],
  reset: ['找回密码', '请用注册邮箱接收验证码，重置后需重新登录。', '重置密码'],
};

function showMenu(open) {
  menu.hidden = !open;
  toggle.setAttribute('aria-expanded', String(open));
}

export function setUser(user) {
  showMenu(false);
  $('#account-loading').hidden = $('#account-retry').hidden = true;
  $('#guest').hidden = !!user;
  $('#member').hidden = !user;
  const address = user?.email || '';
  const at = address.lastIndexOf('@');
  const name = at > 0 ? address.slice(0, at) : '';
  const masked = name.length > 2 ? `${name[0]}****${name.at(-1)}` : name.slice(0, -1) + '****';
  $('#identity').textContent = user ? masked : '';
  toggle.title = user ? masked + address.slice(at) : '';
  $('#account-menu [data-email]').textContent = toggle.title;
  $('#settings-content').hidden = !user;
  $('#settings-guest').hidden = !!user;
  $('#profile-name').textContent = name;
  $('#profile-initial').textContent = name[0]?.toUpperCase() || '';
  $('#profile [data-email]').textContent = address;
  $('#profile-id').textContent = user ? '#' + user.id : '';
  security.elements.username.defaultValue = address;
  security.reset();
  if (user && location.hash === '#settings/password') currentPassword.focus();
  for (const el of document.querySelectorAll('[data-role]'))
    el.textContent = !user ? '' : user.role === 'admin' ? '管理员' : '普通用户';
}

let mode,
  busy = false,
  ticker;
const deliveries = new Map();
const deliveryKey = () => `${mode}:${email.value.trim().toLowerCase()}`;
function updateSend() {
  clearTimeout(ticker);
  if (!auth.open || code.disabled) return;
  const delivery = deliveries.get(deliveryKey());
  const seconds = Math.ceil(((delivery?.until || 0) - Date.now()) / 1000);
  send.disabled = busy || !email.validity.valid || !!delivery?.pending || seconds > 0;
  send.textContent = delivery?.pending
    ? '发送中…'
    : seconds > 0
      ? `${seconds} 秒`
      : delivery
        ? '重新发送'
        : '获取验证码';
  codeStatus.textContent = delivery?.message || '';
  if (seconds > 0) ticker = setTimeout(updateSend, 1000);
}

function passwordIssue(password, confirmPassword, partial = false) {
  const bytes = new TextEncoder().encode(password.value).length;
  if (bytes > 72) return { field: password, message: '密码超过 72 字节，请缩短密码。' };
  if (partial && !confirmPassword.value) return;
  if (bytes < 8) return { field: password, message: '密码太短，请至少输入 8 字节（例如 8 个英文字母）。' };
  if (password.value !== confirmPassword.value)
    return { field: confirmPassword, message: '两次输入的密码不一致，请重新确认。' };
}

function revealPasswords() {
  for (const field of [password, confirmPassword]) field.type = $('#reveal').checked ? 'text' : 'password';
}

export function openAuth(next = 'login', hint = '') {
  if (busy) return;
  showMenu(false);
  const address = auth.open ? email.value : '';
  form.reset();
  revealPasswords();
  mode = next;
  const [title, description, label] = modes[mode];
  $('#auth-title').textContent = title;
  $('#auth-hint').textContent = hint || description;
  $('#auth [type=submit]').textContent = label;
  output.textContent = '';
  email.value = address;
  $('#verify').hidden = code.disabled = !['register', 'reset'].includes(mode);
  confirmPassword.closest('label').hidden = confirmPassword.disabled = mode === 'login';
  $('#password-title').textContent = mode === 'login' ? '密码' : mode === 'register' ? '设置密码' : '新密码';
  password.autocomplete = mode === 'login' ? 'current-password' : 'new-password';
  $('#password-hint').hidden = mode === 'login';
  $('#forgot').hidden = mode !== 'login';
  $('#switch').textContent = mode === 'login' ? '还没有账号？邮箱注册' : '返回登录';
  if (!auth.open) auth.showModal();
  updateSend();
  email.focus();
}

export function setupAccount({ signedIn, signedOut, cancelled, retry, toast }) {
  toggle.onclick = () => showMenu(menu.hidden);
  for (const event of ['click', 'focusin'])
    document.addEventListener(event, (e) => {
      if (!$('#member').contains(e.target)) showMenu(false);
    });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !menu.hidden) {
      showMenu(false);
      toggle.focus();
    }
  });
  menu.onclick = () => showMenu(false);
  $('#account-retry').onclick = retry;
  const exits = [$('#logout'), $('#profile-logout')];
  for (const exit of exits)
    exit.onclick = async () => {
      exits.forEach((button) => (button.disabled = true));
      try {
        await api('/auth/logout', 'POST', {});
        signedOut();
        toast('已退出登录');
      } catch (e) {
        toast(e.message);
      } finally {
        exits.forEach((button) => (button.disabled = false));
      }
    };
  $('#profile-reveal').onchange = (event) => {
    for (const field of [currentPassword, newPassword, repeatPassword])
      field.type = event.target.checked ? 'text' : 'password';
  };
  security.onreset = () => {
    for (const field of [currentPassword, newPassword, repeatPassword]) field.type = 'password';
    feedback.textContent = '';
  };
  security.oninput = () => {
    feedback.textContent = passwordIssue(newPassword, repeatPassword, true)?.message || '';
  };
  security.onsubmit = async (event) => {
    event.preventDefault();
    if (security.inert) return;
    const issue = passwordIssue(newPassword, repeatPassword);
    if (issue) {
      feedback.textContent = issue.message;
      issue.field.focus();
      return;
    }
    security.inert = true;
    feedback.textContent = '正在保存…';
    try {
      await api('/auth/password', 'POST', {
        currentPassword: currentPassword.value,
        password: newPassword.value,
      });
      security.reset();
      toast('密码已修改');
    } catch (e) {
      if (e.status === 401) {
        signedOut();
        openAuth('login', '登录已失效，请重新登录后修改密码。');
      } else feedback.textContent = e.message;
    } finally {
      security.inert = false;
    }
  };
  for (const button of document.querySelectorAll('[data-auth]'))
    button.onclick = () => openAuth(button.dataset.auth);
  $('#switch').onclick = () => openAuth(mode === 'login' ? 'register' : 'login');
  $('#forgot').onclick = () => openAuth('reset');
  $('#reveal').onchange = revealPasswords;
  auth.oncancel = (e) => {
    if (busy) e.preventDefault();
  };
  auth.onclose = () => {
    if (auth.open) return;
    clearTimeout(ticker);
    form.reset();
    cancelled();
  };
  form.oninput = (e) => {
    if (e.target === email) {
      code.value = '';
      updateSend();
    }
    if (e.target !== $('#reveal')) output.textContent = '';
    if (mode !== 'login' && (e.target === password || e.target === confirmPassword))
      output.textContent = passwordIssue(password, confirmPassword, true)?.message || '';
  };
  password.onblur = () => {
    if (mode === 'login') return;
    const issue = passwordIssue(password, confirmPassword);
    if (password.value && issue?.field === password) output.textContent = issue.message;
  };
  send.onclick = async () => {
    if (!email.reportValidity()) return;
    const key = deliveryKey();
    const reset = mode === 'reset';
    const delivery = { pending: true };
    deliveries.set(key, delivery);
    code.value = '';
    output.textContent = '';
    updateSend();
    try {
      await api(reset ? '/auth/reset-code' : '/auth/code', 'POST', { email: email.value.trim() });
      delivery.until = Date.now() + 60000;
      delivery.message = reset
        ? '若该邮箱已注册，请在 10 分钟内查收并输入验证码。'
        : '若该邮箱尚未注册，请在 10 分钟内查收并输入验证码。已有账号请返回登录或找回密码。';
    } catch (e) {
      delivery.message = e.message;
    } finally {
      delivery.pending = false;
      updateSend();
    }
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    const issue = mode !== 'login' && passwordIssue(password, confirmPassword);
    if (issue) {
      output.textContent = issue.message;
      issue.field.focus();
      return;
    }
    const data = { email: email.value.trim(), password: password.value };
    if (!code.disabled) data.code = code.value;
    busy = true;
    output.textContent = '正在提交…';
    form.inert = true;
    try {
      const result = await api('/auth/' + mode, 'POST', data);
      if (!code.disabled) deliveries.delete(deliveryKey());
      if (mode === 'reset') {
        busy = false;
        form.inert = false;
        openAuth('login', '密码已重置，请使用新密码登录。');
        password.focus();
        return;
      }
      auth.close();
      signedIn(result.user);
      toast(mode === 'register' ? '注册成功，已自动登录' : '登录成功');
    } catch (e) {
      output.textContent = e.message;
    } finally {
      form.inert = false;
      busy = false;
      updateSend();
    }
  };
}
