import { api } from './api.js';
import { setupAccount, setUser, openAuth } from './account.js';
import { presets } from './presets.js';
const $ = (s) => document.querySelector(s);
const auth = $('#auth'),
  manage = $('#manage');
const form = $('#manage form');
let user, timer, pendingUpload;
function toast(message) {
  $('#toast').textContent = message;
  $('#toast').hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => ($('#toast').hidden = true), 3000);
}
for (const close of document.querySelectorAll('.close'))
  close.onclick = () => close.closest('dialog').close();

function finishLogin() {
  if (location.hash !== '#login') return false;
  const studio = new URLSearchParams(location.search).get('studio');
  history.replaceState(null, '', '/');
  if (studio === null) return false;
  location.replace('/studio.html' + (studio.startsWith('?') ? studio : ''));
  return true;
}
function applyUser(account) {
  if (user && !account) $('#cards').replaceChildren();
  user = account;
  setUser(user);
}
setupAccount({
  toast,
  retry: loadAccount,
  signedIn(account) {
    applyUser(account);
    if (finishLogin()) return;
    if (!$('#library').hidden) list();
    if (pendingUpload) {
      const { file } = pendingUpload;
      pendingUpload = null;
      beginUpload(file);
    }
  },
  signedOut() {
    applyUser(null);
    if ($('#shared').hidden) {
      history.replaceState(null, '', '/');
      route();
    }
  },
  cancelled() {
    pendingUpload = null;
    if (location.hash === '#login') history.replaceState(null, '', '/');
  },
});
async function loadAccount() {
  $('#account-loading').hidden = false;
  $('#account-retry').hidden = true;
  try {
    const { user: account } = await api('/me');
    applyUser(account);
    if (location.hash === '#login') {
      if (!user && !pendingUpload) openAuth();
      else if (user && finishLogin()) return;
    }
    if (!$('#library').hidden && (user || section === 'mine' || section === 'shared')) list();
    if (pendingUpload) beginUpload(pendingUpload.file);
  } catch {
    $('#account-loading').hidden = true;
    $('#account-retry').hidden = false;
    toast('无法加载账号，请重试');
  }
}

const themeKey = 'kt_studio_theme';
function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  for (const button of document.querySelectorAll('[data-palette]'))
    button.setAttribute('aria-pressed', String(button.dataset.palette === theme));
}
setTheme(localStorage.getItem(themeKey) || 'blue');
for (const button of document.querySelectorAll('#theme, [data-palette]')) {
  button.onclick = () => {
    const theme =
      button.dataset.palette || (document.documentElement.dataset.theme === 'blue' ? 'amber' : 'blue');
    localStorage.setItem(themeKey, theme);
    setTheme(theme);
  };
}
function sidebar(open) {
  $('.sidebar').classList.toggle('open', open);
  $('#nav-toggle').setAttribute('aria-expanded', String(open));
  $('#scrim').hidden = !open;
}
$('#nav-toggle').onclick = () => sidebar($('#scrim').hidden);
$('#scrim').onclick = () => sidebar(false);
$('.sidebar').onclick = (e) => {
  if (e.target.closest('a, button')) sidebar(false);
};
window.matchMedia('(max-width: 920px)').addEventListener('change', () => sidebar(false));
const titles = { all: '全部皮肤', mine: '我的上传', default: '默认皮肤', shared: '已分享' };
let section = 'all',
  page = 1,
  request = 0,
  searchTimer;
const modelName = (model) => (model === 'alex' ? 'Alex · 3px' : 'Steve · 4px');
function closeCardMenu(restoreFocus = false) {
  const more = $('.more[aria-expanded="true"]');
  if (!more) return;
  more.setAttribute('aria-expanded', 'false');
  if (restoreFocus) more.focus();
}
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  closeCardMenu(true);
  sidebar(false);
});
for (const event of ['click', 'focusin']) {
  document.addEventListener(event, (e) => {
    if (!e.target.closest('.card-actions')) closeCardMenu();
  });
}
function coverURL(item) {
  return item.cover || '/api/' + (item.isDefault ? 'defaults' : 'skins') + '/' + item.id + '/cover';
}
function showCard(item) {
  const card = $('#card').content.firstElementChild.cloneNode(true);
  const find = (selector) => card.querySelector(selector);
  const href = item.source ? 'preset=' + item.key : (item.isDefault ? 'default=' : 'id=') + item.id;
  const link = find('.skin-link');
  link.href = '/studio.html?' + href;
  link.title = '在工作室打开 ' + item.name;
  link.setAttribute('aria-label', link.title);
  find('img').src = coverURL(item);
  find('h3').title = find('h3').textContent = item.name;
  find('.kind').textContent = item.isDefault ? '默认' : item.shareToken ? '已分享' : '已上传';
  if (item.tone) card.style.setProperty('--tone', item.tone);
  find('p').textContent = modelName(item.model);
  if (!item.isDefault) {
    const owner =
      user.role === 'admin' && user.id !== item.ownerId
        ? '用户 #' + item.ownerId
        : new Date(item.createdAt).toLocaleDateString();
    find('p').textContent += ' · ' + owner;
  }
  if (!item.id || !user || (user.role !== 'admin' && (item.isDefault || item.ownerId !== user.id))) {
    find('.card-actions').remove();
  } else {
    const share = find('[data-do=share]');
    share.title = item.shareToken ? '复制分享链接' : '创建并复制分享链接（仅分享成品截图）';
    if (item.shareToken) {
      find('[data-do=revoke]').hidden = find('[data-preview]').hidden = false;
      find('[data-preview]').href = shareURL(item.shareToken);
    }
    share.setAttribute('aria-label', `${share.title}：${item.name}`);
    const more = find('.more');
    more.setAttribute('aria-label', `更多操作：${item.name}`);
    more.onclick = () => {
      const open = more.getAttribute('aria-expanded') === 'false';
      closeCardMenu();
      more.setAttribute('aria-expanded', String(open));
    };
    for (const button of card.querySelectorAll('[data-do]')) {
      button.onclick = () => {
        closeCardMenu(button !== share);
        if (button === share) copyShare(item, share);
        else editor(button.dataset.do, item);
      };
    }
  }
  return card;
}
function empty(message, login = false) {
  $('#empty p').textContent = message;
  $('#empty button').hidden = !login;
  $('#empty').hidden = false;
}
function draw(items, total, pages) {
  $('#cards').replaceChildren(...items.map(showCard));
  $('#count').textContent = total;
  $('#empty').hidden = true;
  $('#pager').hidden = pages < 2;
  $('#pager span').textContent = `${page} / ${pages}`;
  $('#prev-page').disabled = page <= 1;
  $('#next-page').disabled = page >= pages;
  if (!items.length)
    empty(
      $('#query').value || $('#model').value
        ? '没有匹配的皮肤，试试其他名称或骨架。'
        : section === 'shared'
          ? '还没有分享过皮肤。'
          : '还没有上传皮肤，拖放文件到页面即可开始。',
    );
}
async function list() {
  const seq = ++request;
  const q = $('#query').value.trim(),
    model = $('#model').value;
  const showDefaults = section === 'all' || section === 'default';
  $('#library-title').textContent = titles[section];
  if (!user && !showDefaults) {
    draw([], 0, 1);
    if (user === undefined) return empty('请先加载账号信息。');
    empty('登录后可查看' + (section === 'mine' ? '自己上传' : '已分享') + '的皮肤。', true);
    return;
  }
  try {
    const params = new URLSearchParams({ page, q, model });
    if (section === 'mine') params.set('mine', '1');
    if (section === 'shared') params.set('shared', '1');
    if (section === 'default') params.set('defaults', '1');
    if (showDefaults) params.set('catalog', '1');
    const { items, total, pageSize } = await api((user ? '/skins?' : '/defaults?') + params);
    if (seq !== request) return;
    const pages = Math.max(1, Math.ceil(total / pageSize));
    if (page > pages) {
      page = pages;
      return list();
    }
    draw(items, total, pages);
  } catch (e) {
    if (seq !== request) return;
    if (e.status === 401) {
      applyUser(null);
      return list();
    }
    const defaults = showDefaults
      ? presets.filter((s) => (!model || model === s.model) && s.name.toLowerCase().includes(q.toLowerCase()))
      : [];
    draw(defaults, defaults.length, 1);
    toast(e.message);
  }
}
function search() {
  page = 1;
  $('main').scrollTop = 0;
  list();
}
$('#query').oninput = () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(search, 180);
};
$('#model').onchange = search;
$('#prev-page').onclick = () => {
  page--;
  $('main').scrollTop = 0;
  list();
};
$('#next-page').onclick = () => {
  page++;
  $('main').scrollTop = 0;
  list();
};

const shareURL = (token) => location.origin + '/#share/' + token;
async function copyShare(item, button) {
  const owner = user;
  button.disabled = true;
  try {
    const link = item.shareToken
      ? Promise.resolve(shareURL(item.shareToken))
      : api('/skins/' + item.id + '/share', 'POST').then(({ shareToken }) => {
          item.shareToken = shareToken;
          if (user === owner && !$('#library').hidden) list();
          return shareURL(shareToken);
        });
    // Safari requires clipboard.write to start during the original click, before the API resolves.
    let copied = false;
    try {
      if (!item.shareToken && navigator.clipboard?.write && window.ClipboardItem) {
        const blob = link.then((url) => new Blob([url], { type: 'text/plain' }));
        blob.catch(() => {}); // The browser may reject the clipboard operation before reading the blob.
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
      } else await navigator.clipboard.writeText(await link);
      copied = true;
    } catch {
      // Offer manual selection if clipboard permissions or browser support prevent copying.
    }
    const url = await link;
    if (owner !== user) return;
    if (copied) toast('已复制分享链接');
    else if (!manage.open && !auth.open) {
      editor('manual', item);
      form.elements.link.value = url;
      form.elements.link.select();
    }
  } catch (e) {
    if (owner !== user) return;
    if (e.status === 401) {
      applyUser(null);
      list();
      openAuth('login', '登录已失效，请重新登录后分享。');
    } else toast(e.message);
  } finally {
    button.disabled = false;
  }
}

const dialogs = {
  upload: ['上传皮肤', '支持 PNG、JPG、WebP 或 .ktpack.json，最大 5 MB。', '保存到皮肤库'],
  edit: ['编辑皮肤', '可修改名称或替换皮肤文件。原有分享链接会展示更新后的预览。', '保存修改'],
  manual: ['分享链接', '浏览器未允许自动复制，请手动复制下方链接。', '完成'],
  revoke: ['停止分享', '', '确认停止分享'],
  delete: ['删除皮肤', '', '确认删除'],
};
const submit = $('#manage [type=submit]'),
  output = $('#manage output');
let action,
  selected,
  prepared,
  previewRequest = 0,
  saving = false;
function editor(mode, item = {}) {
  action = mode;
  selected = item;
  form.reset();
  prepared = null;
  ++previewRequest;
  const [title, hint, label] = dialogs[mode];
  $('#manage h2').textContent = title;
  $('#manage p').textContent =
    hint ||
    (mode === 'revoke'
      ? '确定停止分享「' + item.name + '」？原链接将失效，皮肤仍会保留。'
      : '确定永久删除「' + item.name + '」？分享链接也将失效。');
  output.textContent = '';
  submit.textContent = label;
  submit.disabled = mode === 'upload';
  submit.classList.toggle('confirm-delete', mode === 'delete' || mode === 'revoke');
  $('#default-label').hidden = !['upload', 'edit'].includes(mode) || user?.role !== 'admin';
  form.elements.isDefault.checked = mode === 'edit' ? !!item.isDefault : !$('#default-label').hidden && section === 'default';
  $('#picker').hidden = !['upload', 'edit'].includes(mode);
  $('#file-preview').hidden = true;
  $('#drop-hint').hidden = false;
  $('#filename').textContent = '';
  $('#browse span').textContent = '选择本地文件';
  $('#name-label').hidden = form.elements.title.disabled = !['edit', 'upload'].includes(mode);
  form.elements.title.value = item.name || '';
  if (mode === 'edit') {
    $('#file-preview').src = coverURL(item);
    $('#file-preview').hidden = false;
    $('#drop-hint').hidden = true;
    $('#browse span').textContent = '替换皮肤文件';
    $('#filename').textContent = '也可以拖放新图片到这里';
  }
  if (item.isDefault && ['edit', 'delete'].includes(mode))
    $('#manage p').textContent += ' 这是默认皮肤，操作会影响所有访客。';
  $('#link-label').hidden = mode !== 'manual';
  if (!manage.open) manage.showModal();
  if (mode === 'edit') form.elements.title.select();
}
async function selectFile(file) {
  if (!file || saving) return;
  const seq = ++previewRequest;
  prepared = null;
  submit.disabled = true;
  $('#filename').textContent = file.name;
  $('#file-preview').hidden = true;
  $('#drop-hint').hidden = false;
  $('#browse span').textContent = '重新选择文件';
  output.textContent = '正在生成 3D 封面…';
  try {
    const { prepareSkin } = await import('./projects.js');
    const data = await prepareSkin(file);
    if (seq !== previewRequest || !manage.open) return;
    prepared = data;
    $('#file-preview').src = data.views[0];
    $('#file-preview').hidden = false;
    $('#drop-hint').hidden = true;
    if (action === 'upload') form.elements.title.value = data.pack.projectName.slice(0, 100);
    output.textContent = '';
    submit.disabled = false;
    form.elements.title.select();
  } catch (e) {
    if (seq === previewRequest)
      output.textContent = e.message || '无法生成预览，请检查文件和浏览器 WebGL 支持。';
  }
}
function beginUpload(file) {
  if (!user) {
    pendingUpload = { file };
    if (user === undefined) {
      if (!$('#account-retry').hidden) loadAccount();
      else toast('正在加载账号…');
    } else openAuth('login', '登录后可上传并保存皮肤。');
    return;
  }
  pendingUpload = null;
  if (!manage.open) editor('upload');
  if (file) selectFile(file);
}
$('[data-upload]').onclick = () => beginUpload();
$('#picker').onclick = () => $('#file-input').click();
$('#file-input').onchange = (e) => {
  selectFile(e.target.files[0]);
  e.target.value = '';
};
function clearDrop() {
  $('#drop-overlay').hidden = true;
  $('#picker').classList.remove('dragging');
}
window.addEventListener('dragover', (e) => {
  if (!e.dataTransfer.types.includes('Files')) return;
  e.preventDefault();
  if (auth.open || !$('#profile').hidden || saving || (manage.open && !['upload', 'edit'].includes(action)))
    return;
  e.dataTransfer.dropEffect = 'copy';
  if (manage.open) $('#picker').classList.add('dragging');
  else $('#drop-overlay').hidden = false;
});
window.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) clearDrop();
});
window.addEventListener('dragend', clearDrop);
window.addEventListener('drop', (e) => {
  e.preventDefault();
  clearDrop();
  if (auth.open || !$('#profile').hidden || saving || (manage.open && !['upload', 'edit'].includes(action)))
    return;
  const files = e.dataTransfer.files;
  if (files.length > 1) {
    (manage.open ? (msg) => (output.textContent = msg) : toast)('请一次选择一个皮肤文件。');
    return;
  }
  if (files.length) beginUpload(files[0]);
});
manage.oncancel = (e) => {
  if (saving) e.preventDefault();
};
manage.onclose = () => {
  ++previewRequest;
  prepared = null;
  $('#file-preview').removeAttribute('src');
  clearDrop();
};
form.onsubmit = async (e) => {
  e.preventDefault();
  if (saving || submit.disabled || (action === 'upload' && !prepared)) return;
  if (action === 'manual') return manage.close();
  const path = `/skins/${selected.id}`;
  const name = form.elements.title.value.trim();
  if (['upload', 'edit'].includes(action) && !name) {
    output.textContent = '请输入皮肤名称';
    return;
  }
  saving = true;
  const buttons = form.querySelectorAll('button');
  buttons.forEach((b) => (b.disabled = true));
  try {
    if (action === 'upload') {
      output.textContent = '正在保存…';
      const { saveSkin } = await import('./projects.js');
      const isDefault = form.elements.isDefault.checked;
      await saveSkin(prepared, name, { isDefault });
      toast('已保存到皮肤库');
      manage.close();
      const target = isDefault ? 'default' : 'mine';
      if (section === target || (section === 'all' && !$('#library').hidden)) route();
      else location.hash = target;
      return;
    }
    if (action === 'revoke') {
      await api(path + '/share', 'DELETE');
      toast('分享已取消');
    } else if (action === 'edit') {
      const isDefault = user?.role === 'admin' ? form.elements.isDefault.checked : undefined;
      if (prepared) {
        const { saveSkin } = await import('./projects.js');
        await saveSkin(prepared, name, { id: selected.id, isDefault });
      } else await api(path, 'PATCH', { name, ...(isDefault !== undefined ? { isDefault } : {}) });
      toast('皮肤已更新');
    } else if (action === 'delete') {
      await api(path, 'DELETE');
      toast('皮肤已删除');
    }
    manage.close();
    list();
  } catch (e) {
    if (e.status === 401) {
      manage.close();
      applyUser(null);
      list();
      openAuth('login', '登录已失效，请重新登录。');
    } else output.textContent = e.message;
  } finally {
    saving = false;
    buttons.forEach((b) => (b.disabled = false));
  }
};
async function route() {
  clearTimeout(searchTimer);
  const seq = ++request;
  const hash = location.hash.slice(1),
    share = hash.startsWith('share/'),
    settings = hash === 'settings' || hash === 'settings/password';
  sidebar(false);
  document.body.classList.toggle('settings-page', settings);
  document.title = (settings ? '账号设置' : share ? '分享预览' : '皮肤库') + ' · KT板 3D 复刻工作室';
  if (!settings) $('#password-form').reset();
  $('#profile').hidden = !settings;
  section = Object.hasOwn(titles, hash) ? hash : 'all';
  for (const link of document.querySelectorAll('[data-section]'))
    link.classList.toggle('active', !share && !settings && link.dataset.section === section);
  $('#query').value = '';
  $('#model').value = '';
  page = 1;
  $('main').scrollTop = 0;
  $('#library').hidden = share || settings;
  $('#shared').hidden = !share;
  if (settings) {
    if (hash === 'settings/password' && user) $('#password-form [name=currentPassword]').focus();
    return;
  }
  if (!share) return list();
  $('.showcase').hidden = true;
  $('#shared-name').textContent = '正在加载…';
  $('#shared-details').textContent = '';
  try {
    const data = await api('/shared/' + encodeURIComponent(hash.slice(6)));
    if (seq !== request) return;
    $('#shared-name').textContent = data.name;
    $('#shared-details').textContent = modelName(data.model) + ' · 只读预览';
    let angle = 0;
    function show(offset) {
      angle = (angle + offset + data.views.length) % data.views.length;
      $('.avatar').src = data.views[angle];
      $('.caption').textContent = ['正面', '右侧', '背面', '左侧'][angle];
    }
    $('.prev').onclick = () => show(-1);
    $('.next').onclick = () => show(1);
    show(0);
    $('.showcase').hidden = false;
  } catch (e) {
    if (seq === request) $('#shared-name').textContent = e.message;
  }
}
window.addEventListener('hashchange', route);
window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload();
});
route();
loadAccount();
