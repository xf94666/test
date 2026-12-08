(function () {
  'use strict';

  const LS_BASE = 'qb.v1';
  const AUTH_KEY = 'qb.auth';
  const $ = (id) => document.getElementById(id);
  const view = $('view');
  const modal = $('modal');
  const modalBody = $('modalBody');
  const TYPE_LABEL = { single: '单选', multiple: '多选', judge: '判断', fill: '填空', essay: '大题' };
  const MODE_LABEL = { seq: '顺序练习', random: '随机练习', wrong: '错题重练', daily: '每日一练', exam: '模拟考' };

  let LS_KEY = 'qb.local.v1';
  let db = load(LS_KEY);
  let currentUser = null;
  let authToken = '';
  let authMode = 'login';   // login / register
  let authStatus = null;
  let tab = 'files';
  let timer = null;
  let pendingBank = null;   // 导入预览中、尚未入库的题库
  let busy = false;
  let browse = null;        // { bankId, onlyMarked }
  let updateInfo = null;
  let updateQuiet = true;
  let fileQuery = '';
  let fileCategory = '';
  let fileTrashMode = false;
  let libraryMode = 'banks';   // 旧版刷题页遗留，当前不再使用
  let recordsOpen = false;
  let activeWrongSet = '';
  let recordFilter = '';
  let recordQuery = '';
  let updateAutoStarted = false;
  let replaceFileId = null;
  let uploadModeResolve = null;  // 图片上传前“压缩 / 原图”选择
  let viewer = null;        // 内置查看器状态
  let pendingUpdateAfterPermission = false;
  let pendingSharedCheck = false;
  const THEME_KEY = 'qb.theme.v1';
  const AUTO_UPDATE_KEY = 'qb.autoUpdate.v1';

  // ── 主题：默认浅色，可切深色 ──────────────────────────────
  function currentTheme() {
    try { return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light'; } catch (e) { return 'light'; }
  }

  function applyTheme(theme, persist) {
    const dark = theme === 'dark';
    document.body.classList.toggle('theme-dark', dark);
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
    try {
      if (persist) localStorage.setItem(THEME_KEY, dark ? 'dark' : 'light');
    } catch (e) {}
    try {
      if (QB.hasNative() && window.Native.setTheme) Native.setTheme(dark ? 'dark' : 'light');
    } catch (e) {}
  }

  function autoUpdateEnabled() {
    try { return localStorage.getItem(AUTO_UPDATE_KEY) !== '0'; } catch (e) { return true; }
  }

  function setAutoUpdate(on) {
    try { localStorage.setItem(AUTO_UPDATE_KEY, on ? '1' : '0'); } catch (e) {}
  }

  applyTheme(currentTheme(), false);

  // ── 基础工具 ─────────────────────────────────────────────
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  const ICON_PATHS = {
    plus: '<path d="M12 5v14M5 12h14"/>',
    tag: '<path d="M20.5 12.5 12.5 20.5 3.5 11.5V3.5h8l9 9z"/><circle cx="7.5" cy="7.5" r="1.3"/>',
    pencil: '<path d="m4 20 4-1 10-10-3-3-10 10-1 4z"/><path d="m12 6 3 3"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    eye: '<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.6"/>',
    swap: '<path d="M4 8h13l-3-3M20 16H7l3 3"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    check: '<path d="M4 12l5 5 11-11"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
    download: '<path d="M12 4v11M8 11l4 4 4-4M5 20h14"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 8v.5M12 11v5"/>',
    folder: '<path d="M3 7h6l2 2h10v10H3z"/>',
    list: '<path d="M5 4h14v16H5z"/><path d="M8 8h8M8 12h8M8 16h5"/>',
    database: '<path d="M4 6c0-2 16-2 16 0v12c0 2-16 2-16 0z"/><path d="M4 6c0 2 16 2 16 0M4 12c0 2 16 2 16 0"/>',
    archive: '<path d="M4 4h16v5H4zM5 9v11h14V9M9 13h6"/>',
    palette: '<path d="M4 20c3 0 4-2 5-5l8-8-3-3-8 8c-3 1-5 2-5 5 0 2 0 3 3 3z"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4-4"/>',
    upload: '<path d="M12 20V9M8 13l4-4 4 4M5 4h14"/>',
    settings: '<path d="M4 7h16M4 12h16M4 17h16"/><circle cx="8" cy="7" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="17" r="1.6"/>',
    external: '<path d="M14 4h6v6M20 4l-9 9M10 6H5v13h13v-5"/>'
  };

  function icon(name, cls) {
    const path = ICON_PATHS[name] || '';
    return '<svg class="ico ' + (cls || '') + '" viewBox="0 0 24 24" aria-hidden="true">' + path + '</svg>';
  }
  function pad(n) { return String(n).padStart(2, '0'); }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function today() { return ymd(new Date()); }
  function dayOfAttempt(a) {
    if (!a) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(a.day || ''))) return String(a.day);
    const raw = String(a.at || '');
    const d = new Date(raw);
    if (!isNaN(d.getTime())) return ymd(d);
    return raw.slice(0, 10);
  }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function fmtDur(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    return pad(Math.floor(s / 60)) + ':' + pad(s % 60);
  }
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(t._h);
    t._h = setTimeout(() => t.classList.add('hidden'), 2200);
  }

  // ── 本地存储 ─────────────────────────────────────────────
  function load(key) {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(key || LS_KEY) || 'null'); } catch (e) {}
    if (!d || typeof d !== 'object') d = {};
    if (!d.banks || typeof d.banks !== 'object') d.banks = {};
    if (!Array.isArray(d.attempts)) d.attempts = [];
    if (!d.wrong || typeof d.wrong !== 'object') d.wrong = {};
    if (!d.notes || typeof d.notes !== 'object') d.notes = {};
    if (!d.fileEdits || typeof d.fileEdits !== 'object') d.fileEdits = {};
    if (!d.fileMarks || typeof d.fileMarks !== 'object') d.fileMarks = {};
    if (!Array.isArray(d.filesCache)) d.filesCache = [];
    if (!Array.isArray(d.trashCache)) d.trashCache = [];
    if (!Array.isArray(d.wrongSets)) d.wrongSets = [];
    if (!Array.isArray(d.records)) d.records = [];
    if (!Array.isArray(d.categories)) d.categories = [];
    if (!d.settings || typeof d.settings !== 'object') d.settings = {};
    if (typeof d.settings.goal !== 'number') d.settings.goal = 20;
    if (d.session && !Array.isArray(d.session.ids)) d.session = null;
    return d;
  }
  function save() {
    try {
      if (db.attempts.length > 3000) db.attempts = db.attempts.slice(-3000);
      localStorage.setItem(LS_KEY, JSON.stringify(db));
    } catch (e) { toast('本地存储不足，请清理数据'); }
  }

  // ── 本机文件库（IndexedDB，存原始 Blob）──────────────────
  const LOCAL_DB = 'quizbook-local';
  const LOCAL_STORE = 'files';
  let localDbPromise = null;

  function openLocalDb() {
    if (localDbPromise) return localDbPromise;
    localDbPromise = new Promise((resolve, reject) => {
      try {
        const req = indexedDB.open(LOCAL_DB, 1);
        req.onupgradeneeded = () => {
          const d = req.result;
          if (!d.objectStoreNames.contains(LOCAL_STORE)) d.createObjectStore(LOCAL_STORE, { keyPath: 'id' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('本机文件库打开失败'));
      } catch (e) { reject(e); }
    });
    return localDbPromise;
  }

  function localPut(rec) {
    return openLocalDb().then((d) => new Promise((resolve, reject) => {
      const tx = d.transaction(LOCAL_STORE, 'readwrite');
      tx.objectStore(LOCAL_STORE).put(rec);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error('写入本机文件失败'));
    }));
  }

  function localGet(id) {
    return openLocalDb().then((d) => new Promise((resolve, reject) => {
      const tx = d.transaction(LOCAL_STORE, 'readonly');
      const req = tx.objectStore(LOCAL_STORE).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error || new Error('读取本机文件失败'));
    }));
  }

  function localDelete(id) {
    return openLocalDb().then((d) => new Promise((resolve, reject) => {
      const tx = d.transaction(LOCAL_STORE, 'readwrite');
      tx.objectStore(LOCAL_STORE).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error('删除本机文件失败'));
    }));
  }

  async function hydrateLocalFiles() {
    try {
      await openLocalDb();
      const all = (db.filesCache || []).concat(db.trashCache || []);
      for (const f of all) {
        if (f._url) continue;
        const rec = await localGet(f.id);
        if (rec && rec.blob) f._url = URL.createObjectURL(rec.blob);
        else f._missing = true;
      }
    } catch (e) {
      toast('本机文件库打开失败：' + e.message);
    }
  }

  function saveAuth() {
    try { localStorage.setItem(AUTH_KEY, JSON.stringify({ token: authToken, user: currentUser })); } catch (e) {}
  }
  function clearAuth() {
    authToken = '';
    currentUser = null;
    QB.setToken('');
    try { localStorage.removeItem(AUTH_KEY); } catch (e) {}
  }
  function storageKeyFor(id) { return id === 'u1' ? LS_BASE : LS_BASE + ':' + id; }
  function initials(name) { return String(name || '?').trim().slice(0, 1).toUpperCase(); }

  function renderSideUser(user) {
    const wrap = $('sideUser');
    if (!wrap) return;
    if (!user) { wrap.classList.add('hidden'); return; }
    wrap.classList.remove('hidden');
    const av = $('sideUserAvatar');
    const nm = $('sideUserName');
    const role = $('sideUserRole');
    if (av) av.textContent = initials(user.name || '?');
    if (nm) nm.textContent = user.name || '';
    if (role) role.textContent = (user.groupName || '我的圈子') + (user.isOwner ? ' · 群主' : '');
  }

  function renderAuth(status) {
    authStatus = status || authStatus || { needsSetup: true, groupName: '我的圈子' };
    const setup = !!authStatus.needsSetup;
    authMode = setup ? 'register' : authMode;
    if (view) view.innerHTML =
      '<div class="auth-wrap">' +
      '<div class="auth-brand"><div class="auth-brand-top"><div class="auth-mark">Q</div>' +
      '<div class="auth-name">QuizBook</div></div>' +
      '<div class="auth-copy">资料，<br>放在自己的服务器上。</div>' +
      '<div class="auth-slogan">试卷文件按账号隔离；做题记录保存在本机。</div>' +
      '<div class="auth-serverline">' + esc(QB.serverBase()) + '</div></div>' +
      '<div class="auth-card">' +
      '<h1 class="auth-heading">' + (setup ? '创建第一个账号' : (authMode === 'login' ? '登录' : '加入圈子')) + '</h1>' +
      (setup ? '' :
        '<div class="auth-switch">' +
        '<button data-act="auth-mode" data-mode="login" class="' + (authMode === 'login' ? 'on' : '') + '">登录</button>' +
        '<button data-act="auth-mode" data-mode="register" class="' + (authMode === 'register' ? 'on' : '') + '">加入</button>' +
        '</div>') +
      (authStatus && authStatus.offline ? '<div class="auth-alert">连不上服务器，请检查服务是否启动或更换地址。</div>' : '') +
      (setup ? '<div class="auth-lead">这台服务器上的旧资料会归到这个账号。</div>' : '') +
      '<label class="auth-label">名字<input id="authName" class="text auth-input" autocomplete="username" placeholder="例如 小林"></label>' +
      '<label class="auth-label">6 位 PIN<input id="authPin" class="text auth-input" inputmode="numeric" maxlength="6" type="password" autocomplete="current-password" placeholder="••••••"></label>' +
      (authMode === 'register' && !setup ? '<label class="auth-label">邀请码<input id="authInvite" class="text auth-input" autocapitalize="characters" placeholder="向服务器主人索取"></label>' : '') +
      '<button class="btn primary auth-submit" data-act="auth-submit">' + (authMode === 'login' ? '进入资料库' : (setup ? '创建账号' : '加入群组')) + '</button>' +
      '<div class="auth-server"><span>' + esc(QB.serverBase()) + '</span><button data-act="edit-server">换服务器</button></div>' +
      '</div></div>';
    document.body.classList.add('auth-mode');
    renderSideUser(null);
    const tabs = $('tabs');
    if (tabs) tabs.classList.add('hidden');
    const viewerEl = $('viewer');
    if (viewerEl) viewerEl.classList.add('hidden');
  }

  async function submitAuth() {
    const name = ($('authName') && $('authName').value || '').trim();
    const pin = ($('authPin') && $('authPin').value || '').trim();
    const invite = ($('authInvite') && $('authInvite').value || '').trim();
    if (!name || !/^\d{6}$/.test(pin)) { toast('名字和 6 位 PIN 都要填'); return; }
    const btn = document.querySelector('[data-act="auth-submit"]');
    if (btn) { btn.disabled = true; btn.textContent = '请稍候…'; }
    try {
      const path = authMode === 'register' ? '/auth/register' : '/auth/login';
      const r = await QB.api(path, { method: 'POST', body: { name, pin, invite } });
      applyAuth(r.token, r.user);
      toast(authMode === 'register' ? '已加入「' + (r.user.groupName || '我的圈子') + '」' : '欢迎回来，' + r.user.name);
    } catch (e) {
      toast(e.message || '登录失败');
      if (btn) { btn.disabled = false; btn.textContent = authMode === 'login' ? '进入资料库' : (authStatus && authStatus.needsSetup ? '创建账号' : '加入群组'); }
    }
  }

  function applyAuth(token, user) {
    authToken = token;
    currentUser = user;
    QB.setToken(token);
    LS_KEY = storageKeyFor(user.id);
    db = load(LS_KEY);
    saveAuth();
    const tabs = $('tabs');
    if (tabs) tabs.classList.remove('hidden');
    document.body.classList.remove('auth-mode');
    renderSideUser(user);
    showTab('files');
    initSync();
  }

  function logout() {
    clearAuth();
    db = load(LS_BASE);
    authMode = 'login';
    QB.api('/auth/status').then((s) => renderAuth(s)).catch(() => renderAuth({ needsSetup: false, groupName: '我的圈子', offline: true }));
  }


  // ── 数据访问 ─────────────────────────────────────────────
  function banks() {
    return Object.keys(db.banks).map((k) => db.banks[k]).sort((a, b) =>
      String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  }
  function topicTitle(bank, id) {
    const t = (bank.topics || []).find((x) => x.id === id);
    return t ? t.title : '';
  }
  function wrongKeysOfBank(bankId) {
    return Object.keys(db.wrong).filter((k) => k.indexOf(bankId + ':') === 0);
  }
  function starredKeysOfBank(bankId) {
    return Object.keys(db.notes).filter((k) => {
      if (k.indexOf(bankId + ':') !== 0) return false;
      return !!(db.notes[k] && db.notes[k].star);
    });
  }
  function noteKey(bankId, qid) { return bankId + ':' + qid; }
  function getNote(bankId, qid) { return db.notes[noteKey(bankId, qid)] || {}; }
  function setNote(bankId, qid, patch) {
    const k = noteKey(bankId, qid);
    const cur = db.notes[k] || {};
    const next = Object.assign({}, cur, patch);
    if (!next.star && (!next.tags || !next.tags.length)) delete db.notes[k];
    else db.notes[k] = next;
    save();
  }
  function markedCount(bankId) {
    return Object.keys(db.notes).filter((k) => {
      if (k.indexOf(bankId + ':') !== 0) return false;
      const n = db.notes[k];
      return n && (n.star || (n.tags && n.tags.length));
    }).length;
  }
  function bankStats(bank) {
    const atts = db.attempts.filter((a) => a.bankId === bank.id);
    const doneSet = {};
    atts.forEach((a) => { doneSet[a.qid] = 1; });
    const correct = atts.filter((a) => a.correct).length;
    return {
      attempts: atts.length,
      done: Object.keys(doneSet).length,
      total: (bank.questions || []).length,
      correct,
      rate: atts.length ? Math.round((correct / atts.length) * 100) : 0,
      wrong: wrongKeysOfBank(bank.id).length,
    };
  }
  function todayAttempts() {
    const d = today();
    return db.attempts.filter((a) => dayOfAttempt(a) === d);
  }

  // ── 题库同步 / 上传记录 ──────────────────────────────────
  async function syncBanks(quiet) {
    try {
      const r = await QB.api('/banks');
      const list = (r && r.banks) || [];
      let changed = 0;
      for (const meta of list) {
        const local = db.banks[meta.id];
        if (!local || (local.version || 0) < (meta.version || 0)) {
          const one = await QB.api('/banks/' + meta.id);
          if (one && one.bank) { db.banks[meta.id] = one.bank; changed++; }
        }
      }
      save();
      if (!quiet) toast(changed ? '已同步 ' + changed + ' 个题库' : '题库已是最新');
      render();
      return true;
    } catch (e) {
      if (!quiet) toast('连不上服务器：' + e.message);
      return false;
    }
  }

  async function flushAttempts() {
    const pending = db.attempts.filter((a) => !a.synced);
    if (!pending.length) return;
    const batch = pending.slice(0, 200);
    try {
      await QB.api('/attempts', { method: 'POST', body: { attempts: batch } });
      const sent = new Set(batch.map((a) => a.id));
      db.attempts.forEach((a) => { if (sent.has(a.id)) a.synced = true; });
      save();
    } catch (e) { /* 离线，下次再传 */ }
  }

  // ── 路由 ─────────────────────────────────────────────────
  function markTab(name) {
    Array.prototype.forEach.call(document.querySelectorAll('#tabs button, .side-nav button'), (b) => {
      b.classList.toggle('on', b.getAttribute('data-tab') === name);
    });
  }

  function showTab(name) {
    tab = name;
    recordsOpen = false;
    markTab(name);
    render();
  }

  function render() {
    if (tab === 'records') renderRecords();
    else if (tab === 'me') renderMe();
    else renderFiles();
  }

  // ── 首页 ─────────────────────────────────────────────────
  function renderHome() {
    const bs = banks();
    const today = todayAttempts();
    const correctToday = today.filter((a) => a.correct).length;
    const goal = db.settings.goal || 20;

    let html = '<div class="top"><h1>刷题<span class="sub">今日 ' + today.length + ' / ' + goal + ' 题</span></h1>' +
      '<button class="icon-btn" data-act="sync" title="同步">↻</button></div>';

    if (!bs.length) {
      html += '<div class="empty"><h2>还没有题库</h2><p>去「我的」导入一份 Word 复习资料，<br>或者先同步服务器上已有的题库。</p>' +
        '<button class="btn primary" data-act="go-me">去导入</button></div>';
      view.innerHTML = html;
      return;
    }

    html += '<div class="stat-row" style="margin:0 2px 12px"><span><b>' + today.length + '</b>今日题数</span>' +
      '<span><b>' + (today.length ? Math.round((correctToday / today.length) * 100) : 0) + '%</b>今日正确率</span>' +
      '<span><b>' + bs.length + '</b>个题库</span></div>';

    for (const b of bs) {
      const st = bankStats(b);
      const resume = db.session && db.session.bankId === b.id;
      const rate = st.rate;
      html += '<div class="card">' +
        '<div class="bank-head"><div style="flex:1"><p class="bank-title">' + esc(b.title) + '</p>' +
        '<div class="bank-meta">共 ' + st.total + ' 题 · 已做 ' + st.done + ' 题 · ' + (st.wrong ? '错题 ' + st.wrong : '暂无错题') +
        (markedCount(b.id) ? ' · 标记 ' + markedCount(b.id) : '') + '</div></div>' +
        '<span class="pill">v' + (b.version || 1) + '</span></div>' +
        '<div class="bar"><i style="width:' + (st.total ? Math.round((st.done / st.total) * 100) : 0) + '%"></i></div>' +
        '<div class="stat-row"><span><b>' + rate + '%</b>正确率</span><span><b>' + st.attempts + '</b>答题记录</span></div>' +
        '<div class="actions">' +
        (resume
          ? '<button class="btn primary" data-act="resume">继续上次（' + (db.session.idx + 1) + '/' + db.session.ids.length + '）</button>'
          : '<button class="btn primary" data-act="start" data-bank="' + b.id + '" data-mode="seq">顺序练习</button>') +
        '<button class="btn" data-act="start" data-bank="' + b.id + '" data-mode="random">随机 20 题</button>' +
        '<button class="btn ghost" data-act="browse" data-bank="' + b.id + '">浏览整卷</button>' +
        (st.wrong ? '<button class="btn ghost" data-act="start" data-bank="' + b.id + '" data-mode="wrong">错题 ' + st.wrong + '</button>' : '') +
        '</div></div>';
    }
    view.innerHTML = html;
  }

  // ── 整卷浏览 ─────────────────────────────────────────────────
  function openBrowse(bankId) {
    const bank = db.banks[bankId];
    if (!bank || !bank.questions || !bank.questions.length) { toast('这个题库还没有题目'); return; }
    if (db.session) {
      if (!confirm('浏览整卷会退出当前练习（已答的记录会保存），继续？')) return;
      db.session = null;
      clearInterval(timer);
      save();
    }
    browse = { bankId, onlyMarked: false };
    renderBrowse();
  }

  function renderBrowse() {
    const b = browse;
    const bank = db.banks[b.bankId];
    if (!bank) { browse = null; render(); return; }
    const only = b.onlyMarked;
    const notes = {};
    (bank.questions || []).forEach((q) => { notes[q.id] = getNote(bank.id, q.id); });
    const visible = (bank.questions || []).filter((q) => {
      const n = notes[q.id] || {};
      return !only || n.star || (n.tags && n.tags.length);
    });
    const stars = Object.keys(notes).filter((k) => notes[k].star).length;

    let html = '<div class="browse-top"><button class="icon-btn" data-act="browse-exit">✕</button>' +
      '<div class="grow"><div class="browse-title">' + esc(bank.title) + '</div>' +
      '<div class="browse-sub">' + visible.length + ' / ' + (bank.questions || []).length + ' 题 · 标记 ' + stars + '</div></div>' +
      '<button class="btn ghost small' + (only ? ' on' : '') + '" data-act="browse-filter">' + (only ? '看全部' : '只看标记') + '</button></div>';

    if (!visible.length) {
      html += '<div class="empty"><h2>还没有标记</h2><p>点题目右上角的星标，或者加一个知识点标签。</p>' +
        '<button class="btn primary" data-act="browse-filter">看全部题目</button></div>';
      view.innerHTML = html;
      return;
    }

    let lastTopic = '__none';
    let lastPaper = null;
    (bank.questions || []).forEach((q, i) => {
      const n = notes[q.id] || {};
      if (only && !(n.star || (n.tags && n.tags.length))) return;
      const topic = q.topic || '';
      const topicName = topicTitle(bank, topic) || '未分类';
      const paper = (q.tags || [])[0] || '';
      if (topic !== lastTopic) {
        if (lastPaper && paper && paper !== lastPaper) {
          html += '<div class="paper-sep">' + esc(paper) + '</div>';
        }
        html += '<div class="section-head">' + esc(topicName) + '</div>';
        lastTopic = topic;
        lastPaper = paper || lastPaper;
      }
      const open = !!n.open;
      const isChoice = q.type === 'single' || q.type === 'multiple';
      const tags = (n.tags || []).slice();
      html += '<div class="browse-q' + (n.star ? ' starred' : '') + '">' +
        '<div class="browse-meta"><span class="num">' + (q.num || i + 1) + '</span>' +
        '<span class="type">' + (TYPE_LABEL[q.type] || q.type) + '</span>' +
        '<span class="grow"></span>' +
        '<button class="star' + (n.star ? ' on' : '') + '" data-act="star" data-bank="' + bank.id + '" data-qid="' + q.id + '" title="标记">' +
        (n.star ? '★' : '☆') + '</button></div>' +
        '<div class="stem">' + esc(q.stem) + '</div>';

      if (isChoice && q.options && q.options.length) {
        html += '<div class="browse-opts">' + q.options.map((o) => {
          const correct = open && (q.answer || []).indexOf(o.k) >= 0;
          return '<div class="browse-opt' + (correct ? ' ok' : '') + '"><span class="k">' + esc(o.k) + '</span><span>' + esc(o.t) + '</span></div>';
        }).join('') + '</div>';
      }

      if (open) {
        html += '<div class="browse-answer"><div class="label">参考答案</div>' +
          '<div class="body">' + esc((q.answer || []).join('\n') || '（题库未填参考答案）') +
          (q.explain ? '\n\n' + esc(q.explain) : '') + '</div></div>';
      } else {
        html += '<div class="browse-actions"><button class="btn ghost small" data-act="reveal-answer" data-bank="' + bank.id + '" data-qid="' + q.id + '">查看答案</button></div>';
      }

      html += '<div class="tag-row">';
      tags.forEach((t) => {
        html += '<span class="tag">' + esc(t) + '<button data-act="untag" data-bank="' + bank.id + '" data-qid="' + q.id + '" data-tag="' + esc(t) + '">×</button></span>';
      });
      html += '<button class="tag-add" data-act="add-tag" data-bank="' + bank.id + '" data-qid="' + q.id + '">+ 知识点</button></div>';

      html += '</div>';
    });

    view.innerHTML = html;
  }

  // ── 练习会话 ─────────────────────────────────────────────
  function shuffle(a) {
    const out = a.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = out[i]; out[i] = out[j]; out[j] = t;
    }
    return out;
  }

  function startSession(bankId, mode) {
    const bank = db.banks[bankId];
    if (!bank || !bank.questions || !bank.questions.length) { toast('这个题库还没有题目'); return; }
    let ids = [];
    if (mode === 'wrong') {
      ids = wrongKeysOfBank(bankId).map((k) => k.split(':')[1]);
      ids = ids.filter((id) => bank.questions.some((q) => q.id === id));
    } else {
      ids = bank.questions.map((q) => q.id);
    }
    if (!ids.length) { toast('没有可练的题'); return; }
    if (mode === 'random') ids = shuffle(ids).slice(0, 20);
    db.session = {
      bankId, mode, ids, idx: 0, startedAt: Date.now(), qStart: Date.now(),
      results: {}, draft: {}, draftEssay: {}, scoreDraft: {},
    };
    save();
    renderQuiz();
  }

  function resumeSession() {
    if (!db.session) return;
    if (!db.banks[db.session.bankId]) { db.session = null; save(); render(); return; }
    renderQuiz();
  }

  function endSession() {
    db.session = null;
    save();
    render();
  }

  // ── 做题页 ───────────────────────────────────────────────
  function renderQuiz() {
    const s = db.session;
    const bank = db.banks[s.bankId];
    if (!bank) { endSession(); return; }
    if (s.idx >= s.ids.length) { renderSummary(); return; }

    const q = bank.questions.find((x) => x.id === s.ids[s.idx]);
    if (!q) { s.idx++; save(); renderQuiz(); return; }
    const res = s.results[q.id];

    let html = '<div class="quiz-top">' +
      '<button class="icon-btn" data-act="exit">✕</button>' +
      '<div class="grow" style="text-align:center"><span class="pill">' + (s.idx + 1) + ' / ' + s.ids.length + '</span> ' +
      '<span class="pill" id="timer">00:00</span></div>' +
      '<button class="icon-btn" data-act="sheet">▦</button></div>';

    const topic = topicTitle(bank, q.topic);
    const tags = (q.tags || []).filter((t) => t !== topic && !(topic && topic.indexOf(t) === 0));
    html += '<div class="qmeta">' + (TYPE_LABEL[q.type] || q.type) + (topic ? ' · ' + esc(topic) : '') +
      (tags.length ? ' · ' + esc(tags.join(' ')) : '') + '</div>';
    html += '<div class="stem">' + esc(q.stem) + '</div>';

    html += renderAnswerArea(q, s, res);
    html += renderResult(res, q);
    html += renderNav(s, res);

    view.innerHTML = html;
    startTimer();
    if (!res && q.type === 'fill') {
      const input = view.querySelector('#fillInput');
      if (input) setTimeout(() => input.focus(), 60);
    }
  }

  function renderAnswerArea(q, s, res) {
    if (q.type === 'single' || q.type === 'multiple') {
      const draft = s.draft[q.id] || [];
      const chosen = res ? (res.choice || []) : draft;
      const judged = !!res;
      return '<div id="opts">' + (q.options || []).map((o) => {
        let c = 'opt';
        const isChosen = chosen.indexOf(o.k) >= 0;
        if (!judged && isChosen) c += ' sel';
        if (judged && q.answer && q.answer.indexOf(o.k) >= 0) c += ' ok';
        if (judged && isChosen && q.answer && q.answer.indexOf(o.k) < 0) c += ' bad';
        return '<button class="' + c + '" data-act="opt" data-k="' + o.k + '"' + (judged ? ' disabled' : '') + '>' +
          '<span class="k">' + esc(o.k) + '</span><span>' + esc(o.t) + '</span></button>';
      }).join('') + '</div>' +
        (q.type === 'multiple' && !judged
          ? '<div class="bottom-actions"><button class="btn primary" data-act="submit-multi">提交答案</button></div>'
          : '');
    }

    if (q.type === 'judge') {
      const chosen = res ? (res.choice || []) : [];
      const mk = (k, label) => {
        let c = 'opt';
        if (!res && chosen.indexOf(k) >= 0) c += ' sel';
        if (res && q.answer && q.answer[0] === k) c += ' ok';
        if (res && chosen.indexOf(k) >= 0 && q.answer && q.answer[0] !== k) c += ' bad';
        return '<button class="' + c + '" data-act="opt" data-k="' + k + '"' + (res ? ' disabled' : '') + '>' +
          '<span class="k">' + k + '</span><span>' + label + '</span></button>';
      };
      return '<div class="judge-row">' + mk('T', '正确') + mk('F', '错误') + '</div>';
    }

    if (q.type === 'fill') {
      const val = res ? (res.choice || [])[0] || '' : '';
      return '<input id="fillInput" class="fill-box" type="text" placeholder="填答案，多个同义答案用「|」分隔" ' +
        'value="' + esc(val) + '"' + (res ? ' disabled' : '') + '>' +
        (!res ? '<div class="bottom-actions"><button class="btn primary" data-act="submit-fill">提交</button></div>' : '');
    }

    if (q.type === 'essay') {
      const text = (s.draftEssay[q.id] || '');
      const revealed = !!s.revealed;
      const score = s.scoreDraft[q.id] != null ? s.scoreDraft[q.id] : (q.maxScore || 5);
      const max = q.maxScore || 5;
      let html = '<textarea class="essay-box" id="essayInput" placeholder="写要点就行，不用整段照抄"' + (res ? ' disabled' : '') + '>' + esc(text) + '</textarea>';
      if (!res && !revealed) {
        html += '<div class="bottom-actions"><button class="btn" data-act="reveal">查看参考答案</button></div>';
      }
      if (!res && revealed) {
        html += '<div class="reveal-card"><div class="label">参考答案</div>' + esc((q.answer || []).join('\n') || '（题库未填参考答案）') +
          ((q.explain) ? '\n\n<div class="label" style="margin-top:10px">评分要点 / 解析</div>' + esc(q.explain) : '') + '</div>';
        html += '<div class="score-row"><button class="icon-btn step" data-act="score-minus">−</button>' +
          '<div class="score-num" id="scoreNum">' + score + '<small> / ' + max + '</small></div>' +
          '<button class="icon-btn step" data-act="score-plus">＋</button></div>' +
          '<div class="bottom-actions"><button class="btn primary" data-act="submit-essay">记下这个分数</button></div>';
      }
      return html;
    }

    return '';
  }

  function renderNav(s, res) {
    let html = '<div class="bottom-actions">';
    html += '<button class="btn" data-act="prev"' + (s.idx === 0 ? ' disabled' : '') + '>上一题</button>';
    if (res) {
      html += '<button class="btn primary" data-act="next">' + (s.idx + 1 >= s.ids.length ? '交卷' : '下一题') + '</button>';
    } else {
      html += '<button class="btn" data-act="skip">跳过</button>';
    }
    html += '</div>';
    return html;
  }

  function renderResult(res, q) {
    if (!res) return '';
    if (q.type === 'essay') {
      return '<div class="result neutral"><b>自评 ' + res.score + ' / ' + (res.max || q.maxScore || 5) + '</b>' +
        '<br>' + esc((q.answer || []).join('\n')) +
        (q.explain ? '\n\n' + esc(q.explain) : '') + '</div>';
    }
    const ok = res.correct;
    const your = (res.choice || []).join('');
    const ans = (q.answer || []).join('');
    return '<div class="result ' + (ok ? 'ok' : 'bad') + '"><b>' + (ok ? '回答正确' : '回答错误') + '</b>' +
      '<br>我的答案：' + esc(your || '（未填）') + '　正确答案：' + esc(ans) +
      (q.explain ? '\n' + esc(q.explain) : '') + '</div>';
  }

  // ── 判分 ─────────────────────────────────────────────────
  function normFill(s) {
    return String(s || '')
      .replace(/[\uFF01-\uFF5E]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
      .replace(/\s+/g, '')
      .replace(/[，。；、,.;:：""''（）()]/g, '')
      .toLowerCase();
  }

  function grade(q, choice) {
    if (q.type === 'single') return choice.length === 1 && (q.answer || []).length === 1 && q.answer[0] === choice[0];
    if (q.type === 'multiple') {
      const a = (q.answer || []).slice().sort().join('');
      const c = choice.slice().sort().join('');
      return a.length > 0 && a === c;
    }
    if (q.type === 'judge') return (q.answer || [])[0] === choice[0];
    if (q.type === 'fill') {
      const vals = (q.answer || []).map(normFill);
      const v = normFill(choice[0]);
      return vals.length > 0 && v.length > 0 && vals.some((x) => x === v);
    }
    return false;
  }

  function submitAnswer(q, choice) {
    const s = db.session;
    const correct = grade(q, choice);
    s.results[q.id] = { choice, correct: correct, at: Date.now() };
    s.draft[q.id] = choice;
    recordAttempt(q, correct, null);
    save();
    renderQuiz();
  }

  function submitEssay(q, score) {
    const s = db.session;
    const max = q.maxScore || 5;
    const correct = score >= max * 0.6;
    s.results[q.id] = { choice: [], correct: correct, score: score, max: max, essay: true };
    recordAttempt(q, correct, { score, max });
    save();
    renderQuiz();
  }

  function recordAttempt(q, correct, extra) {
    const s = db.session;
    const a = {
      id: uid(),
      bankId: s.bankId,
      qid: q.id,
      at: new Date().toISOString(),
      day: today(),
      correct: !!correct,
      ms: s.qStart ? Date.now() - s.qStart : 0,
      mode: s.mode,
    };
    if (extra) { a.score = extra.score; a.max = extra.max; }
    db.attempts.push(a);

    const key = s.bankId + ':' + q.id;
    if (!correct) {
      const w = db.wrong[key] || { count: 0, streak: 0, at: '' };
      w.count++; w.streak = 0; w.at = a.at;
      db.wrong[key] = w;
    } else if (db.wrong[key]) {
      const w = db.wrong[key];
      w.streak = (w.streak || 0) + 1;
      if (w.streak >= 2) delete db.wrong[key];
      else db.wrong[key] = w;
    }
    flushAttempts();
  }

  function startTimer() {
    clearInterval(timer);
    const tick = () => {
      const el = $('timer');
      if (!el || !db.session) return;
      el.textContent = fmtDur(Date.now() - db.session.startedAt);
    };
    tick();
    timer = setInterval(tick, 1000);
  }

  // ── 交卷 ─────────────────────────────────────────────────
  function renderSummary() {
    clearInterval(timer);
    const s = db.session;
    const bank = db.banks[s.bankId];
    const results = Object.keys(s.results).map((k) => s.results[k]);
    const answered = results.length;
    const correct = results.filter((r) => r.correct).length;
    const wrong = results.filter((r) => !r.correct);
    const ms = Date.now() - s.startedAt;

    let html = '<div class="top"><h1>练习结果</h1></div>' +
      '<div class="card"><div class="stat-row" style="justify-content:space-around;text-align:center;font-size:13px">' +
      '<span><b style="display:block;font-size:26px">' + correct + '</b>答对</span>' +
      '<span><b style="display:block;font-size:26px">' + wrong.length + '</b>答错</span>' +
      '<span><b style="display:block;font-size:26px">' + (answered ? Math.round((correct / answered) * 100) : 0) + '%</b>正确率</span>' +
      '<span><b style="display:block;font-size:26px">' + fmtDur(ms) + '</b>用时</span></div></div>';

    if (wrong.length) {
      html += '<div class="card"><div class="group-title" style="margin-top:0">这些题需要回看</div>';
      for (const r of wrong) {
        const q = bank.questions.find((x) => x.id === r.qid);
        if (!q) continue;
        html += '<div class="q-item"><div class="t">' + esc(q.stem.slice(0, 120)) + '</div>' +
          '<div class="m"><span>' + esc(topicTitle(bank, q.topic)) + '</span>' +
          (q.type !== 'essay' ? '<span>正确答案 ' + esc((q.answer || []).join('')) + '</span>' : '') + '</div></div>';
      }
      html += '</div>';
    }

    html += '<div class="bottom-actions"><button class="btn" data-act="exit">返回题库</button>' +
      (wrong.length ? '<button class="btn primary" data-act="retry-wrong">重练错题</button>' : '') + '</div>';
    view.innerHTML = html;
  }

  // ── 错题本 ───────────────────────────────────────────────
  function wrongCountForBanks(ids) {
    const set = new Set(ids || []);
    return Object.keys(db.wrong).filter((k) => set.has(k.split(':')[0])).length;
  }

  function renderWrong() {
    const bs = banks();
    const wrongTotal = Object.keys(db.wrong).length;
    const starTotal = Object.keys(db.notes).filter((k) => db.notes[k] && db.notes[k].star).length;
    let activeSet = db.wrongSets.find((s) => s.id === activeWrongSet);
    if (activeWrongSet && !activeSet) activeWrongSet = '';
    const activeBankIds = activeSet ? (activeSet.bankIds || []) : null;
    const activeCount = activeSet ? wrongCountForBanks(activeBankIds) : wrongTotal;
    const visibleBanks = activeBankIds ? bs.filter((b) => activeBankIds.indexOf(b.id) >= 0) : bs;

    let html = '<div class="top"><h1>错题与收藏<span class="sub">' +
      (activeSet ? esc(activeSet.name) + ' · 错题 ' + activeCount : '错题 ' + wrongTotal + ' · 收藏 ' + starTotal) +
      '</span></h1><button class="icon-btn" data-act="sync">↻</button></div>';

    if (db.wrongSets.length || wrongTotal) {
      html += '<div class="wrong-set-bar">' +
        '<button class="chip ' + (!activeSet ? 'on' : '') + '" data-act="wrong-set" data-set="">全部 ' + wrongTotal + '</button>';
      for (const s of db.wrongSets) {
        const n = wrongCountForBanks(s.bankIds);
        html += '<button class="chip ' + (activeSet && activeSet.id === s.id ? 'on' : '') + '" data-act="wrong-set" data-set="' +
          esc(s.id) + '">' + esc(s.name) + ' ' + n + '</button>';
      }
      if (wrongTotal) html += '<button class="chip add" data-act="new-wrong-set">＋ 错题集</button>';
      if (activeSet) html += '<button class="chip danger" data-act="delete-wrong-set">删除当前</button>';
      html += '</div>';
    }

    if (!wrongTotal && !starTotal) {
      html += '<div class="empty"><h2>这里还是空的</h2><p>做错的题会自动进来；在「浏览整卷」里点星标，也会收藏到这里。</p></div>';
      if (bs.length) {
        html += '<div class="card"><p class="bank-title" style="margin-bottom:4px">去题库里挑</p>';
        bs.forEach((b) => {
          html += '<div class="row"><span class="k">' + esc(b.title) + '</span>' +
            '<button class="btn ghost" data-act="browse" data-bank="' + b.id + '">浏览</button></div>';
        });
        html += '</div>';
      }
      view.innerHTML = html;
      return;
    }

    if (activeSet && !activeCount) {
      html += '<div class="empty"><h2>这个错题集是空的</h2><p>重练后答对的题会移出错题集，你也可以删除它重新建。</p></div>';
    }

    for (const bank of visibleBanks) {
      const keys = wrongKeysOfBank(bank.id);
      const stars = activeSet ? [] : starredKeysOfBank(bank.id);
      if (!keys.length && !stars.length) continue;
      html += '<div class="card"><div class="bank-head"><div style="flex:1"><p class="bank-title">' + esc(bank.title) +
        '</p><div class="bank-meta">' +
        (keys.length ? '错题 ' + keys.length : '') +
        (keys.length && stars.length ? ' · ' : '') +
        (stars.length ? '收藏 ' + stars.length : '') +
        '</div></div>' +
        (keys.length ? '<button class="btn ghost" data-act="start" data-bank="' + bank.id + '" data-mode="wrong">重练</button>' : '') +
        (stars.length ? '<button class="btn ghost" data-act="browse-marked" data-bank="' + bank.id + '">看收藏</button>' : '') +
        (bank.questions && bank.questions.length ? '<button class="btn ghost" data-act="browse" data-bank="' + bank.id + '">浏览</button>' : '') +
        '</div>';

      if (keys.length) {
        html += '<div class="sec-label">做错的</div>';
        for (const k of keys.slice(0, 15)) {
          const qid = k.split(':')[1];
          const q = bank.questions.find((x) => x.id === qid);
          if (!q) continue;
          const w = db.wrong[k];
          html += '<div class="q-item"><div class="t">' + esc(q.stem.slice(0, 100)) + '</div>' +
            '<div class="m"><span>' + esc(topicTitle(bank, q.topic)) + '</span><span class="w">错 ' + (w.count || 1) + ' 次</span></div></div>';
        }
        if (keys.length > 15) html += '<div class="hint">只显示前 15 条，重练时会带上全部。</div>';
      }

      if (stars.length) {
        html += '<div class="sec-label">收藏的</div>';
        for (const k of stars.slice(0, 15)) {
          const qid = k.split(':')[1];
          const q = bank.questions.find((x) => x.id === qid);
          if (!q) continue;
          const n = db.notes[k] || {};
          html += '<div class="q-item"><div class="t">' + esc(q.stem.slice(0, 100)) + '</div>' +
            '<div class="m"><span>' + esc(topicTitle(bank, q.topic)) + '</span><span class="star">★ 收藏' +
            (n.tags && n.tags.length ? ' · ' + esc(n.tags.slice(0, 2).join(' / ')) : '') + '</span></div></div>';
        }
        if (stars.length > 15) html += '<div class="hint">只显示前 15 条，点「看收藏」可以看全部。</div>';
      }
      html += '</div>';
    }
    view.innerHTML = html;
  }

  function openWrongSetModal() {
    const bs = banks().filter((b) => wrongKeysOfBank(b.id).length);
    if (!bs.length) { toast('还没有错题，先做几题'); return; }
    let html = '<h3>新建错题集</h3>' +
      '<div class="field"><label>名字</label><input id="wsName" placeholder="例如：数据库高频错题" maxlength="20"></div>' +
      '<div class="sec-label">包含哪些卷子</div>';
    for (const b of bs) {
      html += '<label class="ws-bank"><input type="checkbox" name="wsBank" value="' + b.id + '" checked>' +
        '<span>' + esc(b.title) + '</span><em>' + wrongKeysOfBank(b.id).length + ' 题</em></label>';
    }
    html += '<div class="actions"><button class="btn" data-act="close-modal">取消</button>' +
      '<button class="btn primary" data-act="save-wrong-set">保存</button></div>';
    openModal(html);
    setTimeout(() => { const el = $('wsName'); if (el) el.focus(); }, 50);
  }

  // ── 我的 ─────────────────────────────────────────────────
  function serverLabel() {
    try {
      if (QB.hasNative() && window.Native.server) return window.Native.server();
      return location.origin + '（同源）';
    } catch (e) { return '未配置'; }
  }

  function appVersion() {
    try {
      if (QB.hasNative() && window.Native.version) return window.Native.version() || '0.2.6';
    } catch (e) {}
    return '0.2.6';
  }

  function renderMe() {
    const theme = currentTheme();
    const auto = autoUpdateEnabled();
    const version = appVersion();
    const showUpdate = !!(updateInfo && updateInfo.hasUpdate);
    const installOk = canInstallUpdates();
    const nativeApp = QB.hasNative();
    const catCount = categoryNames().length;
    let html = '<div class="top"><h1>我的</h1></div>' +
      '<div class="me-card"><span class="me-avatar">本</span>' +
      '<div class="me-id"><b>本机</b><span>资料与记录只保存在这台手机</span></div></div>' +
      '<div class="settings-group">' +
      '<div class="setting-row"><div class="setting-main"><div class="setting-title">' + icon('palette') + '外观</div>' +
      '<div class="setting-value">默认浅色，可切换深色</div></div>' +
      '<div class="seg theme-seg">' +
      '<button data-act="set-theme" data-theme="light" class="' + (theme === 'light' ? 'on' : '') + '">浅色</button>' +
      '<button data-act="set-theme" data-theme="dark" class="' + (theme === 'dark' ? 'on' : '') + '">深色</button>' +
      '</div></div></div>' +
      '<div class="settings-group">' +
      '<div class="setting-row"><div class="setting-main"><div class="setting-title">' + icon('info') + '版本</div>' +
      '<div class="setting-value">QuizBook v' + esc(version) + '</div></div>' +
      '<button class="btn primary small" data-act="check-update">' + icon('refresh') + '检查更新</button></div>' +
      '<div class="setting-row"><div class="setting-main"><div class="setting-title">' + icon('download') + '更新状态</div>' +
      '<div class="setting-value" id="updateStatus">' + esc(updateStatusText()) + '</div></div>' +
      '<button class="btn primary small' + (showUpdate ? '' : ' hidden') + '" id="updateNow" data-act="download-update">' + icon('download') + '立即更新</button></div>' +
      '<div class="setting-row"><div class="setting-main"><div class="setting-title">' + icon('refresh') + '自动检查更新</div>' +
      '<div class="setting-value">启动时检查 GitHub Releases</div></div>' +
      '<button class="btn small" data-act="toggle-auto-update">' + (auto ? '已开启' : '已关闭') + '</button></div>' +
      (nativeApp ? '<div class="setting-row"><div class="setting-main"><div class="setting-title">' + icon('settings') + '安装更新权限</div>' +
      '<div class="setting-value">' + (installOk ? '已允许，可直接下载安装' : '未允许，更新包无法安装') + '</div></div>' +
      '<button class="btn small" data-act="open-install-permission">' + (installOk ? '查看' : '去开启') + '</button></div>' : '') +
      '</div>' +
      '<div class="settings-group">' +
      '<div class="setting-row"><div class="setting-main"><div class="setting-title">' + icon('tag') + '分类管理</div>' +
      '<div class="setting-value">' + (catCount ? catCount + ' 个分类，可改名、合并或删除' : '还没有分类，可先创建') + '</div></div>' +
      '<button class="btn small" data-act="manage-categories">' + icon('tag') + '管理</button></div>' +
      '<div class="setting-row"><div class="setting-main"><div class="setting-title">' + icon('folder') + '资料</div>' +
      '<div class="setting-value">' + db.filesCache.length + ' 份试卷，全部在本机</div></div>' +
      '<button class="btn small" data-act="go-files">' + icon('eye') + '查看</button></div>' +
      '<div class="setting-row"><div class="setting-main"><div class="setting-title">' + icon('list') + '做题记录</div>' +
      '<div class="setting-value">' + (db.records || []).length + ' 条记录</div></div>' +
      '<button class="btn small" data-act="go-records">' + icon('eye') + '查看</button></div>' +
      '<div class="setting-row"><div class="setting-main"><div class="setting-title">' + icon('database') + '数据存储</div>' +
      '<div class="setting-value">手机本机存储，不上传服务器</div></div></div>' +
      '</div>' +
      '<div class="settings-group">' +
      '<div class="setting-row"><div class="setting-main"><div class="setting-title">' + icon('archive') + '备份与恢复</div>' +
      '<div class="setting-value">预留功能，后续版本加入</div></div>' +
      '<button class="btn small" disabled>预留</button></div>' +
      '<div class="setting-row"><div class="setting-main"><div class="setting-title">' + icon('info') + '关于</div>' +
      '<div class="setting-value">版本信息与 GitHub 下载</div></div>' +
      '<button class="btn small" data-act="open-about">' + icon('external') + '打开</button></div>' +
      '</div>';
    view.innerHTML = html;
  }

  function fmtRecordTime(s) {
    const d = new Date(s);
    if (isNaN(d.getTime())) return '';
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function recordCategories(includeEmpty) {
    const out = [];
    (db.records || []).forEach((r) => {
      const c = String(r.category || '').trim();
      if (c && out.indexOf(c) < 0) out.push(c);
    });
    if (includeEmpty && (db.records || []).some((r) => !String(r.category || '').trim()) && out.indexOf('未分类') < 0) out.push('未分类');
    return out;
  }

  function paperPickerItems(query) {
    const q = String(query || '').trim().toLowerCase();
    return db.filesCache.filter((f) => {
      if (!q) return true;
      return [f.name, f.category, f.code].join(' ').toLowerCase().includes(q);
    }).slice(0, 40);
  }

  function renderRecordPaperResults(query) {
    const box = $('recordPaperResults');
    if (!box) return;
    const list = paperPickerItems(query);
    box.innerHTML = list.length ? list.map((f) =>
      '<button type="button" class="combo-item" data-act="pick-record-paper" data-id="' + esc(f.id) +
      '" data-name="' + esc(f.name) + '" data-cat="' + esc(f.category || '') + '">' +
      '<b>' + esc(f.name) + '</b><span>' + esc(f.category || '待分类') + ' · ' + esc(extLabel(f)) + '</span></button>'
    ).join('') : '<div class="combo-empty">没有找到试卷，可以只写分类</div>';
    box.classList.remove('hidden');
  }

  function openRecordModal(id) {
    const rec = id ? (db.records || []).find((x) => x.id === id) : null;
    const selected = rec && rec.paperId ? db.filesCache.find((f) => f.id === rec.paperId) : null;
    const paperName = selected ? selected.name : (rec ? rec.paperName || '' : '');
    const catOptions = categoryNames();
    const catList = catOptions.map((c) => '<option value="' + esc(c) + '"></option>').join('');
    openModal('<h3>' + (rec ? '编辑记录' : '新建记录') + '</h3>' +
      '<div class="field"><label>关联试卷（可选）</label>' +
      '<div class="combo"><input id="recordPaperSearch" class="text" autocomplete="off" placeholder="输入试卷名称查找，不关联可以留空" value="' + esc(paperName) + '">' +
      '<button type="button" class="combo-clear" data-act="clear-record-paper" title="清空">' + icon('close') + '</button>' +
      '<div class="combo-list hidden" id="recordPaperResults"></div></div>' +
      '<input type="hidden" id="recordPaper" value="' + esc(rec && rec.paperId ? rec.paperId : '') + '" data-name="' + esc(paperName) + '">' +
      '<div class="hint">输入关键字可筛选试卷；也可以只填分类，不关联试卷。</div></div>' +
      '<div class="field"><label>分类（可选）</label>' +
      '<input id="recordCategory" class="text" list="recordCategoryList" autocomplete="off" placeholder="例如：错题复习、章节测试" value="' + esc(rec ? rec.category || '' : '') + '">' +
      '<datalist id="recordCategoryList">' + catList + '</datalist></div>' +
      '<div class="field"><label>记录内容</label><textarea id="recordText" class="text" rows="9" placeholder="写下这次做题的情况、错的地方、下次要注意什么…">' +
      esc(rec ? rec.content : '') + '</textarea></div>' +
      '<div class="actions"><button class="btn" data-act="close-modal">' + icon('close') + '取消</button>' +
      '<button class="btn primary" data-act="save-record" data-id="' + (rec ? esc(rec.id) : '') + '">' + icon('check') + '保存</button></div>');
    setTimeout(() => { const el = $('recordText'); if (el) el.focus(); }, 50);
  }

  function renderRecords() {
    const all = (db.records || []).slice().sort((a, b) =>
      String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
    const cats = recordCategories(true);
    if (recordFilter && cats.indexOf(recordFilter) < 0) recordFilter = '';
    const q = recordQuery.trim().toLowerCase();
    let list = all;
    if (recordFilter) list = list.filter((r) => (String(r.category || '').trim() || '未分类') === recordFilter);
    if (q) {
      list = list.filter((r) => [r.content, r.paperName, r.category].join(' ').toLowerCase().includes(q));
    }

    let html = '<div class="top"><h1>做题记录<span class="sub">' + all.length + ' 条</span></h1>' +
      '<button class="btn primary small" data-act="new-record">' + icon('plus') + '新建</button></div>' +
      '<div class="record-tools"><label class="explorer-search">' + icon('search') +
      '<input id="recordSearch" class="text" placeholder="搜索记录、试卷或分类" value="' + esc(recordQuery) + '"></label></div>';

    if (all.length) {
      html += '<div class="cat-bar"><button class="chip ' + (!recordFilter ? 'on' : '') +
        '" data-act="record-filter" data-cat="">全部</button>';
      cats.forEach((c) => {
        html += '<button class="chip ' + (recordFilter === c ? 'on' : '') + '" data-act="record-filter" data-cat="' +
          esc(c) + '">' + esc(c) + '</button>';
      });
      html += '</div>';
    }

    if (!list.length) {
      const empty = all.length ? (q || recordFilter ? '没有匹配的记录' : '这个分类下没有记录') : '还没有做题记录';
      html += '<div class="empty"><h2>' + empty + '</h2>' +
        '<p>' + (all.length ? '换个关键词或分类试试。' : '可以关联一份试卷，也可以只写分类和内容。') + '</p>' +
        '<button class="btn primary" data-act="new-record">写第一条记录</button></div>';
      view.innerHTML = html;
      return;
    }

    list.forEach((r) => {
      const cat = String(r.category || '').trim();
      const headLabel = r.paperName || (cat ? '仅分类' : '未关联试卷');
      html += '<div class="record-card">' +
        '<div class="record-card-head"><span class="record-paper">' + icon('folder') + esc(headLabel) + '</span>' +
        (cat ? '<span class="record-cat">' + icon('tag') + esc(cat) + '</span>' : '') +
        '<span class="record-date">' + esc(fmtRecordTime(r.updatedAt || r.createdAt)) + '</span></div>' +
        '<div class="record-body">' + esc(r.content || '').replace(/\n/g, '<br>') + '</div>' +
        '<div class="record-actions"><button class="btn ghost small" data-act="edit-record" data-id="' + esc(r.id) + '">' + icon('pencil') + '编辑</button>' +
        '<button class="btn danger small" data-act="delete-record" data-id="' + esc(r.id) + '">' + icon('trash') + '删除</button></div></div>';
    });
    view.innerHTML = html;
  }

  // ── 资料库 ───────────────────────────────────────────────
  function fmtSize(n) {
    n = Number(n) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' KB';
    return (n / 1024 / 1024).toFixed(1) + ' MB';
  }
  function fmtDate(s) {
    if (!s) return '';
    const d = String(s).slice(0, 10);
    return d.slice(5).replace('-', '/');
  }
  function extLabel(f) {
    const e = (f.ext || '').replace('.', '').toUpperCase();
    if (['PNG', 'JPG', 'JPEG', 'WEBP', 'GIF'].indexOf(e) >= 0) return '图片';
    return e || '文件';
  }
  function fileView(f) {
    const e = db.fileEdits[f.id] || {};
    return Object.assign({}, f, {
      name: e.name != null ? e.name : f.name,
      category: e.category != null ? e.category : f.category,
      note: e.note != null ? e.note : f.note,
      _pending: !!(e.name != null || e.category != null || e.note != null),
    });
  }
  function fileUrl(f) {
    if (f && f._url) return f._url;
    return '';
  }

  async function syncFiles(quiet) {
    await hydrateLocalFiles();
    if (tab === 'files') renderFiles();
    if (!quiet) toast('已刷新本机资料');
    return true;
  }

  function fileBadge(f) {
    const e = (f.ext || '').replace('.', '').toLowerCase();
    if (e === 'pdf') return { label: 'PDF', cls: 'pdf' };
    if (e === 'doc' || e === 'docx') return { label: 'DOC', cls: 'doc' };
    if (['png', 'jpg', 'jpeg', 'webp', 'gif'].indexOf(e) >= 0) return { label: 'IMG', cls: 'img' };
    return { label: (e || 'FILE').toUpperCase().slice(0, 4), cls: 'other' };
  }

  function normalizeCategory(v) {
    return String(v == null ? '' : v).trim().replace(/\s+/g, ' ').slice(0, 20);
  }

  function ensureCategory(name) {
    const c = normalizeCategory(name);
    if (!c || c === '待分类') return '';
    if (!Array.isArray(db.categories)) db.categories = [];
    if (!db.categories.some((x) => normalizeCategory(x) === c)) db.categories.push(c);
    return c;
  }

  function categoryNames() {
    const out = [];
    const add = (v) => {
      const c = normalizeCategory(v);
      if (c && c !== '待分类' && out.indexOf(c) < 0) out.push(c);
    };
    (db.categories || []).forEach(add);
    (db.filesCache || []).forEach((f) => add(f.category));
    (db.trashCache || []).forEach((f) => add(f.category));
    (db.records || []).forEach((r) => add(r.category));
    return out.sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }

  function categoryStats(name) {
    const c = normalizeCategory(name);
    let files = 0;
    let records = 0;
    (db.filesCache || []).forEach((f) => { if (normalizeCategory(f.category) === c) files++; });
    (db.trashCache || []).forEach((f) => { if (normalizeCategory(f.category) === c) files++; });
    (db.records || []).forEach((r) => { if (normalizeCategory(r.category) === c) records++; });
    return { files: files, records: records };
  }

  function retagCategory(oldName, newName) {
    const oldC = normalizeCategory(oldName);
    const newC = normalizeCategory(newName);
    if (!oldC || oldC === newC) return 0;
    let changed = 0;
    (db.filesCache || []).forEach((f) => {
      if (normalizeCategory(f.category) === oldC) { f.category = newC || '待分类'; changed++; }
    });
    (db.trashCache || []).forEach((f) => {
      if (normalizeCategory(f.category) === oldC) { f.category = newC || '待分类'; changed++; }
    });
    (db.records || []).forEach((r) => {
      if (normalizeCategory(r.category) === oldC) { r.category = newC; changed++; }
    });
    Object.keys(db.fileEdits || {}).forEach((id) => {
      const e = db.fileEdits[id];
      if (e && normalizeCategory(e.category) === oldC) { e.category = newC || '待分类'; changed++; }
    });
    return changed;
  }

  function renameCategoryGroup(oldNames, target) {
    const wanted = [];
    (oldNames || []).forEach((x) => {
      const c = normalizeCategory(x);
      if (c && c !== '待分类' && wanted.indexOf(c) < 0) wanted.push(c);
    });
    const next = normalizeCategory(target);
    if (!next || next === '待分类') return false;
    wanted.forEach((oldC) => { if (oldC !== next) retagCategory(oldC, next); });
    db.categories = (db.categories || []).map(normalizeCategory)
      .filter((c) => c && c !== '待分类' && (wanted.indexOf(c) < 0 || c === next));
    ensureCategory(next);
    if (fileCategory && wanted.indexOf(fileCategory) >= 0) fileCategory = next;
    if (recordFilter && wanted.indexOf(recordFilter) >= 0) recordFilter = next;
    save();
    return true;
  }

  function deleteCategoryGroup(names) {
    const set = [];
    (names || []).forEach((x) => {
      const c = normalizeCategory(x);
      if (c && c !== '待分类' && set.indexOf(c) < 0) set.push(c);
    });
    if (!set.length) return { files: 0, records: 0 };
    let files = 0;
    let records = 0;
    (db.filesCache || []).forEach((f) => {
      if (set.indexOf(normalizeCategory(f.category)) >= 0) { f.category = '待分类'; files++; }
    });
    (db.trashCache || []).forEach((f) => {
      if (set.indexOf(normalizeCategory(f.category)) >= 0) { f.category = '待分类'; files++; }
    });
    (db.records || []).forEach((r) => {
      if (set.indexOf(normalizeCategory(r.category)) >= 0) { r.category = ''; records++; }
    });
    Object.keys(db.fileEdits || {}).forEach((id) => {
      const e = db.fileEdits[id];
      if (e && set.indexOf(normalizeCategory(e.category)) >= 0) e.category = '待分类';
    });
    db.categories = (db.categories || []).map(normalizeCategory)
      .filter((c) => c && c !== '待分类' && set.indexOf(c) < 0);
    if (set.indexOf(normalizeCategory(fileCategory)) >= 0) fileCategory = '';
    if (set.indexOf(normalizeCategory(recordFilter)) >= 0) recordFilter = '';
    save();
    return { files: files, records: records };
  }

  function selectedCategoryNames() {
    return Array.prototype.map.call(document.querySelectorAll('.cat-check:checked'), (el) => el.value);
  }

  function updateCategorySelection() {
    const checks = Array.prototype.slice.call(document.querySelectorAll('.cat-check'));
    const selected = checks.filter((el) => el.checked);
    const all = $('catAll');
    if (all) {
      all.checked = checks.length > 0 && selected.length === checks.length;
      all.indeterminate = selected.length > 0 && selected.length < checks.length;
    }
    const count = $('catSelectedCount');
    if (count) count.textContent = '已选 ' + selected.length + ' 个';
    ['catBatchRename', 'catBatchDelete'].forEach((id) => {
      const btn = $(id);
      if (btn) btn.disabled = selected.length === 0;
    });
  }

  function categoryRowHtml(name) {
    const s = categoryStats(name);
    return '<div class="cat-manage-row">' +
      '<input type="checkbox" class="cat-check" value="' + esc(name) + '" aria-label="选择分类">' +
      '<div class="cat-manage-main"><b>' + esc(name) + '</b><span>' + s.files + ' 份资料 · ' + s.records + ' 条记录</span></div>' +
      '<button class="btn ghost small" data-act="rename-category" data-cat="' + esc(name) + '">' + icon('pencil') + '改名</button>' +
      '<button class="btn danger small" data-act="delete-category" data-cat="' + esc(name) + '">' + icon('trash') + '删除</button></div>';
  }

  function openCategoryManager(opts) {
    opts = opts || {};
    const names = categoryNames();
    const rows = names.map(categoryRowHtml).join('');
    const html = '<div class="cat-manager-head"><div class="cat-manager-title"><h3>分类管理</h3>' +
      '<div class="sub">' + (names.length ? names.length + ' 个分类' : '还没有分类') + ' · 可新建、改名、合并或删除</div></div>' +
      '<button class="btn ghost small" data-act="close-modal">' + icon('check') + '完成</button></div>' +
      '<div class="cat-create"><input id="newCatName" class="text" maxlength="20" autocomplete="off" placeholder="输入新分类名称">' +
      '<button class="btn primary small" data-act="create-category">' + icon('plus') + '新建</button></div>' +
      (names.length
        ? '<div class="cat-manage-tools"><label class="cat-check-all"><input type="checkbox" id="catAll"><span>全选</span></label>' +
          '<span id="catSelectedCount" class="cat-selected">已选 0 个</span><span class="grow"></span>' +
          '<button class="btn small" id="catBatchRename" data-act="batch-rename-categories" disabled>' + icon('pencil') + '批量改名</button>' +
          '<button class="btn danger small" id="catBatchDelete" data-act="batch-delete-categories" disabled>' + icon('trash') + '批量删除</button></div>' +
          '<div class="cat-manage-list">' + rows + '</div>'
        : '<div class="cat-manage-empty">还没有分类，先在上面新建一个。</div>') +
      '<div class="hint">删除分类不会删除资料或记录；资料会回到“待分类”，记录会回到“未分类”。批量改名会把选中的分类合并成一个名字。</div>';
    openModal(html);
    if (typeof opts.scrollTop === 'number') modalBody.scrollTop = opts.scrollTop;
    updateCategorySelection();
    if (opts.focusCreate) setTimeout(() => { const el = $('newCatName'); if (el) el.focus(); }, 50);
  }

  function refreshCategoryViews() {
    if (tab === 'files') renderFiles();
    else if (tab === 'records') renderRecords();
    else if (tab === 'me') renderMe();
  }

  function rerenderCategoryManager(opts) {
    const top = modalBody.scrollTop;
    refreshCategoryViews();
    openCategoryManager(Object.assign({ scrollTop: top }, opts || {}));
  }

  function createCategoryFromInput() {
    const input = $('newCatName');
    const name = normalizeCategory(input && input.value);
    if (!name) { toast('先输入分类名称'); if (input) input.focus(); return; }
    if (name === '待分类') { toast('“待分类”是默认分类，不能新建'); return; }
    if (categoryNames().indexOf(name) >= 0) { toast('这个分类已经存在'); if (input) input.focus(); return; }
    ensureCategory(name);
    save();
    rerenderCategoryManager({ focusCreate: true });
    toast('分类已创建');
  }

  function sharedPendingItems() {
    if (!QB.hasNative() || !window.Native.sharedInfo) return [];
    try {
      const arr = JSON.parse(Native.sharedInfo() || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }

  function sharedStamp() {
    const d = new Date();
    return pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function openSharedImport(items) {
    if (!items || !items.length) return;
    const hasImage = items.some((it) => !it.text && /^image\//.test(String(it.mime || '')));
    const rows = items.map((it) => {
      const isText = !!it.text;
      const badge = isText ? { label: 'TXT', cls: 'other' } : fileBadge({ ext: localExt(it.name) });
      const sub = isText
        ? '文本 · ' + String(it.text || '').length + ' 字'
        : (it.name.split('.').pop().toUpperCase() + ' · ' + fmtSize(it.size));
      return '<div class="share-item"><span class="ftype ' + badge.cls + '">' + badge.label + '</span>' +
        '<div class="share-main"><b>' + esc(isText ? '分享文本' : it.name) + '</b><span>' + esc(sub) + '</span></div></div>';
    }).join('');
    const options = categoryNames().map((c) => '<option value="' + esc(c) + '"></option>').join('');
    openModal('<h3>导入分享内容</h3>' +
      '<div class="sub">收到 ' + items.length + ' 个项目 · 会复制到本机资料库，原文件不受影响</div>' +
      '<div class="share-list">' + rows + '</div>' +
      '<div class="field"><label>分类</label><input id="shareCategory" class="text" list="shareCats" maxlength="20" placeholder="可选择已有分类"><datalist id="shareCats">' + options + '</datalist></div>' +
      (hasImage ? '<label class="upload-raw"><input type="checkbox" id="shareRaw"><span><b>图片保留原图</b></span></label>' +
        '<div class="hint">默认把超过 700KB 的图片压到最长边 2000px、约 1.2MB 以内。</div>' : '') +
      '<div class="actions"><button class="btn" data-act="cancel-shared">' + icon('close') + '忽略</button>' +
      '<button class="btn primary" data-act="import-shared">' + icon('download') + '导入</button></div>');
  }

  async function importSharedItems() {
    const items = sharedPendingItems();
    if (!items.length) { closeModal(); return; }
    const category = (($('shareCategory') || {}).value || '').trim();
    const raw = !!($('shareRaw') && $('shareRaw').checked);
    let done = 0;
    let skipped = 0;
    const failed = [];
    for (const it of items) {
      try {
        if (it.text) {
          let name = '分享文本 ' + sharedStamp();
          let n = 2;
          while (db.filesCache.some((f) => f.name === name)) { name = '分享文本 ' + sharedStamp() + ' (' + n + ')'; n++; }
          const file = new File([it.text], name + '.txt', { type: 'text/plain' });
          await saveLocalFile(file, { presetName: name, presetCategory: category });
          try { if (Native.clearShared) Native.clearShared(it.token); } catch (e) {}
          done++;
          continue;
        }
        const dup = db.filesCache.find((f) => f.name === it.name && Number(f.size) === Number(it.size));
        if (dup) {
          try { if (Native.clearShared) Native.clearShared(it.token); } catch (e) {}
          skipped++;
          continue;
        }
        const url = 'https://app.local/shared/' + encodeURIComponent(it.token);
        const res = await fetch(url);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const blob = await res.blob();
        let file = new File([blob], it.name, { type: it.mime || blob.type || 'application/octet-stream' });
        if (!raw && isImageUpload(file)) {
          const c = await compressImageForUpload(file);
          if (c.changed) file = c.file;
        }
        if (file.size > 25 * 1024 * 1024) throw new Error('超过 25MB');
        await saveLocalFile(file, { presetCategory: category });
        try { if (Native.clearShared) Native.clearShared(it.token); } catch (e) {}
        done++;
      } catch (e) {
        failed.push(it.name || '文本');
      }
    }
    if (failed.length) {
      toast('已导入 ' + done + ' 个，' + failed.length + ' 个失败：' + failed[0]);
      const rest = sharedPendingItems();
      if (rest.length) { closeModal(); setTimeout(() => openSharedImport(rest), 100); }
      else closeModal();
    } else {
      closeModal();
      toast(done ? '已导入 ' + done + ' 个' + (skipped ? '，跳过重复 ' + skipped + ' 个' : '') : '没有导入内容');
    }
    if (tab === 'files') renderFiles();
  }

  function ignoreShared() {
    const items = sharedPendingItems();
    items.forEach((it) => { try { if (Native.clearShared) Native.clearShared(it.token); } catch (e) {} });
    closeModal();
    toast('已忽略分享内容');
  }

  function maybeOpenSharedImport() {
    if (!QB.hasNative() || !window.Native.sharedInfo) return;
    const items = sharedPendingItems();
    if (!items.length) return;
    if (modal && !modal.classList.contains('hidden')) {
      pendingSharedCheck = true;
      toast('收到 ' + items.length + ' 个分享内容，关闭当前窗口后导入');
      return;
    }
    openSharedImport(items);
  }

  window.__qbSharedChanged = function () {
    setTimeout(maybeOpenSharedImport, 60);
  };

  function materialCategories() {
    const out = [];
    (db.categories || []).forEach((x) => {
      const c = normalizeCategory(x);
      if (c && c !== '待分类' && out.indexOf(c) < 0) out.push(c);
    });
    db.filesCache.forEach((f) => {
      const c = normalizeCategory(f.category);
      const label = c || '待分类';
      if (out.indexOf(label) < 0) out.push(label);
    });
    return out;
  }

  function isTextFile(f) {
    const ext = (f && f.ext || '').toLowerCase();
    return ext === '.txt' || ext === '.md';
  }

  function openNewPaper(prefill) {
    prefill = prefill || {};
    const cats = categoryNames();
    const options = cats.map((c) => '<option value="' + esc(c) + '"></option>').join('');
    const useText = !!prefill.text;
    openModal('<h3>' + (prefill.title || '新建试卷') + '</h3>' +
      '<div class="field"><label>试卷名称</label><input id="paperName" class="text" maxlength="80" placeholder="例如：数据库期末卷" value="' + esc(prefill.name || '') + '"></div>' +
      '<div class="field"><label>分类</label><input id="paperCategory" class="text" list="paperCats" maxlength="20" placeholder="例如：期末试卷" value="' + esc(prefill.category || '') + '"><datalist id="paperCats">' + options + '</datalist></div>' +
      (useText ? '<input type="hidden" id="paperPrefillText" value="' + esc(prefill.text) + '">' : '') +
      '<div class="field"><label>内容</label>' +
      '<div class="seg"><button class="' + (useText ? '' : 'on') + '" data-act="paper-kind" data-kind="file">上传文件</button>' +
      '<button class="' + (useText ? 'on' : '') + '" data-act="paper-kind" data-kind="text">粘贴文本</button></div>' +
      '<div id="paperFileBox" class="' + (useText ? 'hidden' : '') + '"><input type="file" id="paperFile" class="paper-file" accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.webp,.gif,.txt,.md">' +
      '<div class="hint">支持 PDF、Word、图片或文本文件，单文件不超过 25MB。</div></div>' +
      '<div id="paperTextBox" class="' + (useText ? '' : 'hidden') + '"><textarea id="paperText" class="text" rows="8" placeholder="把试卷内容粘贴到这里">' + esc(prefill.text || '') + '</textarea></div></div>' +
      '<div class="actions"><button class="btn" data-act="close-modal">' + icon('close') + '取消</button>' +
      '<button class="btn primary" data-act="save-paper">' + icon('check') + '保存</button></div>');
    setTimeout(() => {
      const el = $('paperName');
      if (el && !el.value) el.focus();
    }, 50);
  }

  function openEditPaper(id) {
    const f = db.filesCache.find((x) => x.id === id);
    if (!f) return;
    const textPaper = isTextFile(f);
    const options = categoryNames().map((c) => '<option value="' + esc(c) + '"></option>').join('');
    openModal('<h3>编辑试卷</h3>' +
      '<div class="field"><label>试卷名称</label><input id="editPaperName" class="text" maxlength="80" value="' + esc(f.name) + '"></div>' +
      '<div class="field"><label>分类</label><input id="editPaperCategory" class="text" list="editPaperCats" maxlength="20" value="' + esc(f.category === '待分类' ? '' : (f.category || '')) + '"><datalist id="editPaperCats">' + options + '</datalist></div>' +
      (textPaper ? '<div class="field"><label>正文</label><textarea id="editPaperText" class="text" rows="14" placeholder="试卷内容">正在读取…</textarea>' +
        '<div class="hint">保存后会覆盖这份文本试卷，版本号加 1。</div></div>' : '') +
      '<div class="field"><label>备注</label><textarea id="editPaperNote" class="text" rows="3" placeholder="可选">' + esc(f.note || '') + '</textarea></div>' +
      '<div class="actions"><button class="btn" data-act="close-modal">' + icon('close') + '取消</button>' +
      '<button class="btn primary" data-act="save-paper-edit" data-id="' + esc(id) + '">' + icon('check') + '保存</button></div>');
    if (textPaper) {
      (async () => {
        try {
          let body = '';
          const rec = await localGet(f.id);
          if (rec && rec.blob) {
            body = await rec.blob.text();
          } else {
            const url = fileUrl(f);
            if (!url) throw new Error('本机文件不存在');
            const res = await fetch(url);
            if (!res.ok) throw new Error('HTTP ' + res.status);
            body = await res.text();
          }
          const el = $('editPaperText');
          if (el) el.value = body;
        } catch (e) {
          const el = $('editPaperText');
          if (el) el.value = '';
          toast('读取正文失败：' + e.message);
        }
      })();
    }
  }

  function openTextPaper(f) {
    openModal('<h3>' + esc(f.name) + '</h3><div class="sub">' + esc(f.category || '待分类') + '</div>' +
      '<pre class="text-paper" id="textPaperBody">正在读取…</pre>' +
      '<div class="actions"><button class="btn" data-act="close-modal">' + icon('close') + '关闭</button>' +
      '<button class="btn primary" data-act="edit-paper" data-id="' + esc(f.id) + '">' + icon('pencil') + '编辑</button></div>');
    (async () => {
      try {
        let text = '';
        const rec = await localGet(f.id);
        if (rec && rec.blob) {
          text = await rec.blob.text();
        } else {
          const url = fileUrl(f);
          if (!url) throw new Error('本机文件不存在');
          const res = await fetch(url);
          if (!res.ok) throw new Error('HTTP ' + res.status);
          text = await res.text();
        }
        const el = $('textPaperBody');
        if (el) el.textContent = text || '（空文件）';
      } catch (e) {
        const el = $('textPaperBody');
        if (el) el.textContent = '读取失败：' + e.message;
      }
    })();
  }

  function renderFiles() {
    if (fileTrashMode) { renderTrash(); return; }
    const cats = materialCategories();
    if (fileCategory && cats.indexOf(fileCategory) < 0) fileCategory = '';
    const q = fileQuery.trim().toLowerCase();
    let list = db.filesCache.map(fileView);
    if (fileCategory) list = list.filter((f) => f.category === fileCategory);
    if (q) {
      list = list.filter((f) => [f.name, f.code, f.category, (f.tags || []).join(' '), f.note]
        .join(' ').toLowerCase().includes(q));
    }

    let html = '<div class="top"><h1>资料<span class="sub">' + db.filesCache.length + ' 份</span></h1>' +
      '<button class="btn ghost small" data-act="manage-categories">' + icon('tag') + '分类管理</button></div>' +
      '<div class="material-actions"><button class="btn primary" data-act="new-paper">' + icon('plus') + '新建试卷</button>' +
      '<button class="icon-btn" data-act="sync-files" title="刷新">' + icon('refresh') + '</button></div>';

    html += '<div class="cat-bar"><button class="chip ' + (!fileCategory ? 'on' : '') + '" data-act="paper-cat" data-cat="">全部</button>';
    cats.forEach((c) => {
      html += '<button class="chip ' + (fileCategory === c ? 'on' : '') + '" data-act="paper-cat" data-cat="' + esc(c) + '">' + esc(c) + '</button>';
    });
    html += '<button class="chip add" data-act="new-category">' + icon('plus') + '分类</button></div>';

    html += '<div class="explorer-toolbar"><label class="explorer-search">' + icon('search') +
      '<input id="fileSearch" class="text" placeholder="搜索试卷" value="' + esc(fileQuery) + '"></label>' +
      (db.trashCache.length ? '<button class="tool-btn" data-act="open-trash">' + icon('trash') + '垃圾站 <b>' + db.trashCache.length + '</b></button>' : '') +
      '</div>';

    if (!list.length) {
      const empty = db.filesCache.length ? '没有匹配的试卷' : '还没有资料';
      html += '<div class="empty"><h2>' + empty + '</h2><p>' +
        (db.filesCache.length ? '换个关键词或分类试试。' : '新建一份试卷，上传 PDF / Word / 图片，或者直接粘贴文本。') + '</p>' +
        (db.filesCache.length ? '' : '<button class="btn primary" data-act="new-paper">新建第一份试卷</button>') + '</div>';
      view.innerHTML = html;
      return;
    }

    html += '<div class="paper-list">';
    list.forEach((f) => {
      const badge = fileBadge(f);
      html += '<div class="paper-row" data-act="file-view" data-id="' + esc(f.id) + '">' +
        '<span class="ftype ' + badge.cls + '">' + badge.label + '</span>' +
        '<div class="paper-main"><div class="paper-name">' + esc(f.name) + '</div>' +
        '<div class="paper-sub">' + esc(f.category || '待分类') + ' · ' + esc(fmtDate(f.updatedAt)) + ' · ' + esc(fmtSize(f.size)) + '</div></div>' +
        '<button class="file-more" data-act="file-detail" data-id="' + esc(f.id) + '" title="更多">⋯</button></div>';
    });
    html += '</div><div class="explorer-status">共 ' + list.length + ' 份</div>';
    view.innerHTML = html;
  }

  function renderTrash() {
    const list = db.trashCache;
    let html = '<div class="top explorer-top"><h1>垃圾站<span class="sub">' + list.length + ' 个项目</span></h1>' +
      '<button class="btn ghost small" data-act="close-trash">返回资料库</button></div>';
    if (!list.length) {
      html += '<div class="explorer-empty"><div>垃圾站为空</div></div>';
      view.innerHTML = html;
      return;
    }
    html += '<div class="explorer-table">' +
      '<div class="explorer-head trash-head"><span>名称</span><span class="col-date">删除日期</span><span class="col-actions">操作</span></div>';
    list.forEach((f) => {
      const badge = fileBadge(f);
      html += '<div class="file-row trash-row">' +
        '<span class="ftype ' + badge.cls + '">' + badge.label + '</span>' +
        '<div class="file-primary"><div class="file-name">' + esc(f.name) + '</div>' +
        '<div class="file-sub">' + esc(f.code || '') + '</div></div>' +
        '<span class="file-date">' + esc(fmtDate(f.trashedAt)) + '</span>' +
        '<div class="trash-actions"><button class="btn small" data-act="restore-file" data-id="' + f.id + '">' + icon('swap') + '还原</button>' +
        '<button class="btn danger small" data-act="purge-file" data-id="' + f.id + '">' + icon('trash') + '彻底删除</button></div></div>';
    });
    html += '</div>';
    view.innerHTML = html;
  }

  function openFileDetail(id) {
    const raw = db.filesCache.find((f) => f.id === id);
    if (!raw) return;
    const f = fileView(raw);
    const mine = !f.ownerId || !currentUser || f.ownerId === currentUser.id;
    const peers = db.filesCache.filter((x) => x.id !== id && x.category === f.category).slice(0, 8);
    const related = peers.length
      ? '<div class="related-index"><div class="label">相关资料</div><div class="related-list">' +
        peers.map((x) => '<button class="related-row" data-act="file-view" data-id="' + x.id + '"><span>' + esc(x.code) + '</span>' + esc(x.name) + '</button>').join('') +
        '</div></div>'
      : '';
    let preview = '';
    const ext = (f.ext || '').toLowerCase();
    if (['.png', '.jpg', '.jpeg', '.webp', '.gif'].indexOf(ext) >= 0) {
      preview = '<img class="file-preview" src="' + esc(fileUrl(f)) + '" alt="' + esc(f.name) + '">';
    }
    openModal('<div class="detail-head"><h3>' + esc(f.code) + ' · ' + esc(f.name) + '</h3>' +
      '<button class="icon-btn" data-act="close-modal" title="关闭">' + icon('close') + '</button></div>' +
      '<div class="sub">' + extLabel(f) + ' · ' + fmtSize(f.size) + ' · v' + (f.version || 1) +
      ' · ' + fmtDate(f.updatedAt) + (!mine ? ' · 共享文件' : '') + (f._pending ? ' · 有本地未上传的修改' : '') + '</div>' +
      preview +
      (f.note ? '<div class="browse-answer" style="margin-top:10px"><div class="label">备注</div><div class="body">' + esc(f.note) + '</div></div>' : '') +
      related +
      '<div class="actions" style="margin-top:12px">' +
      '<button class="btn primary" data-act="view-file" data-id="' + f.id + '">' + icon('eye') + '打开</button>' +
      (f.marked ? '<button class="btn" data-act="open-marked" data-id="' + f.id + '">' + icon('eye') + '打开批注版</button>' : '') +
      (mine ? '<button class="btn" data-act="edit-paper" data-id="' + f.id + '">' + icon('pencil') + '编辑</button>' +
      '<button class="btn small" data-act="replace-file" data-id="' + f.id + '">' + icon('swap') + '替换</button>' +
      '<button class="btn danger small" data-act="delete-file" data-id="' + f.id + '">' + icon('trash') + '删除</button></div>' : '</div>') +
      (mine ? '<details class="edit-box"><summary>属性</summary>' +
      '<input class="text" id="feName" value="' + esc(f.name) + '" placeholder="文件名">' +
      '<input class="text" id="feCat" value="' + esc(f.category || '') + '" list="feCatList" placeholder="分类（可选）">' +
      '<datalist id="feCatList">' + categoryNames().map((c) => '<option value="' + esc(c) + '"></option>').join('') + '</datalist>' +
      '<textarea class="text" id="feNote" rows="3" placeholder="备注">' + esc(f.note || '') + '</textarea>' +
      '<div class="actions"><button class="btn primary" data-act="push-file-edit" data-id="' + f.id + '">保存修改</button></div></details>' : ''));
  }

  function readFileEditForm() {
    return {
      name: ($('feName') && $('feName').value || '').trim(),
      category: ($('feCat') && $('feCat').value || '').trim(),
      note: ($('feNote') && $('feNote').value || '').trim(),
    };
  }

  function isImageUpload(file) {
    return !!(file && file.type && /^image\//.test(file.type));
  }

  function askUploadMode(files) {
    const images = files.filter(isImageUpload);
    return new Promise((resolve) => {
      uploadModeResolve = resolve;
      openModal('<h3>上传图片</h3>' +
        '<div class="sub">' + images.length + ' 张图片</div>' +
        '<label class="upload-raw"><input type="checkbox" id="rawUpload">' +
        '<span><b>上传原图（不压缩）</b></span></label>' +
        '<div class="hint">默认会把超过 700KB 的图片压到最长边 2000px、约 1.2MB 以内；勾选则保留原图。</div>' +
        '<div class="actions"><button class="btn" data-act="upload-mode-cancel">' + icon('close') + '取消</button>' +
        '<button class="btn primary" data-act="upload-mode-ok">' + icon('upload') + '开始上传</button></div>');
    });
  }

  // 上传前压缩图片：只处理照片/截图，PDF 与 docx 本身已是压缩容器，不动
  async function compressImageForUpload(file) {
    const info = { file, before: file ? file.size : 0, after: file ? file.size : 0, changed: false };
    if (!file || !file.type || !/^image\//.test(file.type)) return info;
    if (/^image\/(gif|svg\+xml)$/.test(file.type)) return info;
    if (file.size <= 700 * 1024) return info;
    try {
      const bitmap = await new Promise((resolve, reject) => {
        const img = new Image();
        const url = URL.createObjectURL(file);
        img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('图片解码失败')); };
        img.src = url;
      });
      const maxSide = 2000;
      const scale = Math.min(1, maxSide / Math.max(bitmap.naturalWidth, bitmap.naturalHeight));
      const w = Math.max(1, Math.round(bitmap.naturalWidth * scale));
      const h = Math.max(1, Math.round(bitmap.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
      ctx.drawImage(bitmap, 0, 0, w, h);
      let quality = 0.85;
      let blob = null;
      for (let i = 0; i < 3; i++) {
        blob = await new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', quality));
        if (!blob) break;
        if (blob.size <= 1.2 * 1024 * 1024 || quality <= 0.62) break;
        quality -= 0.1;
      }
      if (!blob) return info;
      if (blob.size >= file.size * 0.92 && scale === 1 && file.type === 'image/jpeg') return info;
      const base = file.name.replace(/\.(png|jpg|jpeg|webp|bmp|heic|heif)$/i, '') || '图片';
      const out = new File([blob], base + '.jpg', { type: 'image/jpeg', lastModified: Date.now() });
      info.file = out;
      info.after = out.size;
      info.changed = out.size < file.size;
      return info.changed ? info : { file, before: file.size, after: file.size, changed: false };
    } catch (e) {
      return info;
    }
  }

  function nextLocalCode() {
    let max = 0;
    (db.filesCache || []).concat(db.trashCache || []).forEach((f) => {
      const n = Number(String(f.code || '').replace(/\D/g, '')) || 0;
      if (n > max) max = n;
    });
    return 'F' + String(max + 1).padStart(4, '0');
  }

  function nextLocalNo() {
    let max = 0;
    (db.filesCache || []).concat(db.trashCache || []).forEach((f) => {
      const n = Number(f.no) || 0;
      if (n > max) max = n;
    });
    return max + 1;
  }

  function localExt(name) {
    const m = /\.([a-z0-9]+)$/i.exec(String(name || ''));
    return m ? '.' + m[1].toLowerCase() : '';
  }

  async function saveLocalFile(file, opts) {
    opts = opts || {};
    const ext = localExt(file.name);
    if (!ext) throw new Error('文件没有扩展名');
    const allowed = ['.pdf', '.doc', '.docx', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.txt', '.md'];
    if (allowed.indexOf(ext) < 0) throw new Error('不支持 ' + ext);
    const old = opts.replaceId ? (db.filesCache || []).find((x) => x.id === opts.replaceId) : null;
    const id = old ? old.id : uid();
    const now = new Date().toISOString();
    await localPut({ id, blob: file });
    if (old?._url) { try { URL.revokeObjectURL(old._url); } catch (e) {} }
    const meta = old || {
      id: id,
      no: nextLocalNo(),
      code: nextLocalCode(),
      createdAt: now,
      ownerId: 'local',
      visibility: 'private',
    };
    meta.name = opts.presetName || (old ? old.name : file.name);
    meta.ext = ext;
    meta.mime = file.type || '';
    meta.size = file.size;
    meta.category = opts.presetCategory || (old ? old.category : '') || '待分类';
    ensureCategory(meta.category);
    meta.tags = old && Array.isArray(old.tags) ? old.tags : [];
    meta.note = old ? (old.note || '') : '';
    meta.version = old ? (Number(old.version) || 1) + 1 : 1;
    meta.updatedAt = now;
    meta.__local = true;
    meta._url = URL.createObjectURL(file);
    delete meta._missing;
    if (!old) db.filesCache.push(meta);
    delete db.fileEdits[id];
    save();
    return meta;
  }

  async function uploadFile(file, replaceId, presetCategory, deferSync, rawUpload, presetName) {
    if (!file) return false;
    let f = file;
    let savedMsg = rawUpload ? ' · 原图上传' : '';
    if (!rawUpload) {
      try {
        const c = await compressImageForUpload(file);
        if (c.changed) {
          f = c.file;
          savedMsg = ' · 已压缩 ' + fmtSize(c.before) + ' → ' + fmtSize(c.after);
        }
      } catch (e) {}
    }
    if (f.size > 25 * 1024 * 1024) { toast(f.name + ' 超过 25MB'); return false; }
    toast('正在保存到本机…');
    try {
      const old = replaceId ? db.filesCache.find((x) => x.id === replaceId) : null;
      await saveLocalFile(f, {
        replaceId: old ? old.id : null,
        presetCategory: presetCategory,
        presetName: presetName,
      });
      toast((replaceId ? '已替换，版本 +1' : '已保存到本机') + savedMsg);
      replaceFileId = null;
      closeModal();
      if (tab === 'files') renderFiles();
      return true;
    } catch (e) {
      toast('保存失败：' + e.message);
      return false;
    }
  }

  // ── 内置查看器：上下连续阅读 + 轻量侧栏批注 ───────────────
  function marksForPage(page) {
    if (!viewer) return [];
    const k = String(page || viewer.page || 1);
    if (!viewer.marks.pages[k]) viewer.marks.pages[k] = [];
    return viewer.marks.pages[k];
  }

  function viewerPageMarks() { return marksForPage(viewer ? viewer.page : 1); }

  function redrawPageMarks(page) {
    if (!viewer) return;
    const c = document.querySelector('#viewerPages .mark-canvas[data-page="' + page + '"]');
    if (!c) return;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, c.width, c.height);
    (viewer.marks.pages[String(page)] || []).forEach((o) => drawMarkObj(ctx, c.width, c.height, o));
  }

  function redrawMarks(page) {
    if (!viewer) return;
    if (page != null) { redrawPageMarks(page); return; }
    Array.prototype.forEach.call(document.querySelectorAll('#viewerPages .mark-canvas'), (c) => {
      redrawPageMarks(Number(c.getAttribute('data-page')));
    });
  }

  function openViewer(id, opts) {
    const f = db.filesCache.find((x) => x.id === id);
    if (!f) return;
    const marked = !!(opts && opts.marked && f.marked);
    const vf = marked ? Object.assign({}, f, {
      _marked: true,
      name: f.marked.name || f.name,
      ext: f.marked.ext || f.ext,
    }) : f;
    const ext = (vf.ext || '').toLowerCase();
    if (ext === '.txt' || ext === '.md') { openTextPaper(f); return; }
    let type = 'other';
    if (['.pdf'].includes(ext)) type = 'pdf';
    else if (['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext)) type = 'image';
    else if (['.docx'].includes(ext)) type = 'docx';
    if (!fileUrl(vf)) {
      toast('本机文件不存在，可能已被清理');
      return;
    }
    if (type === 'other') {
      toast('这种格式需要外部应用打开；PDF / 图片 / docx 可直接在资料库查看');
      openExternalFile(f);
      return;
    }
    const saved = marked ? {} : (db.fileMarks[id] || {});
    viewer = {
      fileId: id,
      file: vf,
      marked,
      type,
      page: 1,
      pageCount: 1,
      tool: '',
      annotating: false,
      penColor: '#c0483c',
      highColor: '#f0b429',
      showMarks: true,
      marks: { pages: JSON.parse(JSON.stringify(saved.pages || {})), note: saved.note || '' },
      drawing: null,
      pdf: null,
      observer: null,
      scrollHandler: null,
      selectionHandler: null,
      lastEditPage: 1,
      selectionText: '',
    };
    buildViewerShell();
    loadViewer();
  }

  function buildViewerShell() {
    const f = viewer.file;
    const readonly = viewer.marked;
    const canSave = !readonly && (!f.ownerId || !currentUser || f.ownerId === currentUser.id);
    const editable = !readonly;
    const drawable = editable && (viewer.type === 'pdf' || viewer.type === 'image');
    let side = '';
    if (editable) {
      side += '<button class="vside" id="annotBtn" data-act="viewer-panel" title="批注：点开画笔，再点收起，第三次退出"><span class="vside-ico">✎</span><span>批注</span></button>';
      if (drawable) {
        side += '<button class="vside" data-act="viewer-eye" id="eyeBtn"><span class="vside-ico">◉</span><span id="eyeLabel">标注</span></button>';
        side += '<button class="vside" data-act="viewer-undo"><span class="vside-ico">↶</span><span>撤销</span></button>';
      }
    }
    side = side ? '<div class="viewer-side">' + side + '</div>' : '';

    let panel = '';
    if (editable) {
      const tools = drawable
        ? '<div class="annot-tools">' +
          '<button class="vtool" data-act="vtool" data-tool="pen">画笔</button>' +
          '<button class="vtool" data-act="vtool" data-tool="high">高亮</button>' +
          '<button class="vtool" data-act="vtool" data-tool="text">文字</button>' +
          '<button class="vtool" data-act="vtool" data-tool="erase">橡皮</button></div>' +
          '<div class="annot-actions">' +
          '<button class="vtool" data-act="viewer-undo">撤销</button>' +
          '<button class="vtool" data-act="viewer-clear">清空本页</button>' +
          '<button class="vtool" data-act="viewer-clear-all">清空全部</button></div>' +
          '<div class="annot-list" id="annotList"></div>'
        : '<div class="annot-tip">长按正文选中文字</div>';
      panel = '<aside class="annot-panel hidden" id="annotPanel">' +
        '<div class="annot-head"><b>批注</b><button class="icon-btn" data-act="viewer-panel-close" title="收起面板，仍保持批注">✕</button></div>' +
        (drawable ? '<div class="annot-status"><span id="annotCount">0</span> 处笔迹</div>' : '<div class="annot-status">旁注</div>') +
        (drawable ? '<div class="annot-colors"><span>颜色</span>' +
          ['#c0483c', '#2f6fd0', '#2f7d4f', '#1d2a24', '#f0b429'].map((c) =>
            '<button class="vcolor" data-act="vcolor" data-color="' + c + '" style="--c:' + c + '" title="选择颜色 ' + c + '"></button>'
          ).join('') + '</div>' : '') +
        tools +
        '<div class="annot-note-label">' + (viewer.type === 'docx' ? '整份旁注' : '文字批注') + '</div>' +
        '<textarea id="vmNote" class="text" rows="3" placeholder="' + (viewer.type === 'docx' ? '写点说明或摘录…' : '写点文字批注…') + '">' + esc(viewer.marks.note || '') + '</textarea>' +
        '<button class="btn primary small" data-act="viewer-done" style="margin-top:8px">完成</button></aside>';
    }

    $('viewer').innerHTML =
      '<div class="viewer-bar"><button class="icon-btn" data-act="viewer-close">✕</button>' +
      '<div class="grow"><div class="viewer-title">' + esc(f.code || '') + ' · ' + esc(f.name) + '</div>' +
      '<div class="viewer-sub" id="viewerSub"></div></div>' +
      (canSave ? '<button class="btn primary small" data-act="viewer-upload">' + (viewer.type === 'docx' ? '保存旁注' : '保存副本') + '</button>' : '') +
      '<button class="icon-btn" data-act="viewer-more" title="更多">⋯</button></div>' +
      '<div class="viewer-main"><div class="viewer-stage" id="viewerStage"><div class="viewer-pages" id="viewerPages"></div></div>' +
      side + panel +
      '<div class="viewer-menu hidden" id="viewerMenu">' +
      '<button data-act="open-file" data-id="' + esc(f.id) + '">用其他应用打开</button>' +
      '<button data-act="viewer-detail" data-id="' + esc(f.id) + '">文件信息与替换</button>' +
      (viewer.marked ? '<button data-act="viewer-switch" data-id="' + esc(f.id) + '" data-to="original">查看原始文件</button>'
        : (f.marked ? '<button data-act="viewer-switch" data-id="' + esc(f.id) + '" data-to="marked">查看批注副本</button>' : '')) +
      '</div>' +
      (viewer.type === 'docx' && editable
        ? '<div class="docx-sel hidden" id="docxSel"><span id="docxSelText">已选中文字</span>' +
          '<button data-act="docx-copy">复制</button><button data-act="docx-note">加入旁注</button></div>'
        : '') +
      '</div>';
    $('viewer').classList.remove('hidden');
    refreshAnnotUI();
  }

  function updateViewerSub() {
    if (!viewer) return;
    const el = $('viewerSub');
    if (!el) return;
    if (viewer.marked) { el.textContent = '批注版 · 只读'; return; }
    if (viewer.type === 'pdf') el.textContent = '第 ' + viewer.page + ' / ' + viewer.pageCount + ' 页';
    else if (viewer.type === 'image') el.textContent = '图片';
    else el.textContent = '长按选中文字';
  }

  function refreshAnnotUI() {
    if (!viewer) return;
    const eye = $('eyeLabel');
    if (eye) eye.textContent = viewer.showMarks ? '标注' : '已隐藏';
    let total = 0;
    Object.keys(viewer.marks.pages).forEach((k) => { total += (viewer.marks.pages[k] || []).length; });
    const cnt = $('annotCount');
    if (cnt) cnt.textContent = String(total);
    $('viewer').classList.toggle('marks-hidden', !viewer.showMarks);
    $('viewer').classList.toggle('annotating', !!viewer.annotating && !viewer.marked);
    const side = $('annotBtn');
    if (side) {
      side.classList.toggle('on', !!viewer.annotating && !viewer.marked);
      const lbl = side.querySelector('span:last-child');
      if (lbl) lbl.textContent = viewer.annotating && !viewer.marked ? '批注中' : '批注';
    }
    const color = viewer.tool === 'high' ? viewer.highColor : viewer.penColor;
    Array.prototype.forEach.call(document.querySelectorAll('#viewer .vcolor'), (b) => {
      b.classList.toggle('on', b.getAttribute('data-color') === color);
    });
    Array.prototype.forEach.call(document.querySelectorAll('#viewer .vtool[data-tool]'), (b) => {
      b.classList.toggle('on', b.getAttribute('data-tool') === viewer.tool);
    });
    renderAnnotList();
    updateViewerSub();
  }

  function renderAnnotList() {
    const box = $('annotList');
    if (!box || !viewer) return;
    const rows = Object.keys(viewer.marks.pages)
      .map((k) => ({ page: Number(k), n: (viewer.marks.pages[k] || []).length }))
      .filter((x) => x.n > 0)
      .sort((a, b) => a.page - b.page);
    box.innerHTML = rows.length
      ? rows.map((x) => '<button class="annot-item" data-act="goto-page" data-page="' + x.page + '"><span>第 ' + x.page + ' 页</span><em>' + x.n + ' 处</em></button>').join('')
      : '<div class="annot-empty">还没有笔迹。选「画笔 / 高亮」后在页面里写。</div>';
  }

  function toggleViewerPanel(force) {
    if (!viewer) return;
    const panel = $('annotPanel');
    if (!panel) return;
    const open = !panel.classList.contains('hidden');
    if (typeof force === 'boolean') {
      panel.classList.toggle('hidden', !force);
      if (force && !viewer.marked) {
        viewer.annotating = true;
        viewer.tool = viewer.tool || 'pen';
        viewer.showMarks = true;
      }
    } else if (!open) {
      // 高亮但面板已收起：再点一次就是退出批注
      if (viewer.annotating && !viewer.marked) { exitAnnotation(); return; }
      // 当前没有展开：第一次打开并直接进入画笔
      if (viewer.marked) return;
      panel.classList.remove('hidden');
      viewer.annotating = true;
      viewer.tool = viewer.tool || 'pen';
      viewer.showMarks = true;
      toast(viewer.tool === 'pen' ? '批注已开启：画笔' : '继续批注：' + (viewer.tool === 'high' ? '高亮' : viewer.tool === 'text' ? '文字' : '橡皮'));
    } else if (viewer.annotating) {
      // 展开且正在批注：先收起面板，保持高亮和画笔，仍然可以继续写
      panel.classList.add('hidden');
      toast('批注面板已收起，仍可继续写；再点「批注中」退出');
    } else {
      panel.classList.add('hidden');
    }
    refreshAnnotUI();
  }

  function collapseViewerPanel() {
    if (!viewer) return;
    const panel = $('annotPanel');
    if (panel) panel.classList.add('hidden');
    // 关闭面板不等于退出批注：按钮继续高亮，当前笔迹继续生效
    refreshAnnotUI();
  }

  function exitAnnotation() {
    if (!viewer) return;
    viewer.drawing = null;
    viewer.annotating = false;
    viewer.tool = '';
    const panel = $('annotPanel');
    if (panel) panel.classList.add('hidden');
    refreshAnnotUI();
    toast('已退出批注');
  }

  function toggleViewerMarks() {
    if (!viewer) return;
    viewer.showMarks = !viewer.showMarks;
    if (!viewer.showMarks) { viewer.annotating = false; viewer.tool = ''; }
    refreshAnnotUI();
    toast(viewer.showMarks ? '已显示批注' : '已隐藏批注，原件内容不受影响');
  }

  function setViewerColor(color) {
    if (!viewer || viewer.marked || !color) return;
    if (viewer.tool === 'high') viewer.highColor = color;
    else viewer.penColor = color;
    if (viewer.tool === 'text') viewer.penColor = color;
    refreshAnnotUI();
  }

  function setViewerTool(tool) {
    if (!viewer || viewer.marked) return;
    viewer.tool = tool;
    viewer.annotating = !!tool;
    if (tool && !viewer.showMarks) viewer.showMarks = true;
    refreshAnnotUI();
    if (tool) toast(tool === 'pen' ? '画笔：直接在页面上写' : tool === 'high' ? '高亮：划重点' : tool === 'text' ? '文字：点页面输入' : '橡皮：点笔迹删除');
  }

  function onViewerScroll() {
    if (!viewer || viewer.type !== 'pdf') return;
    const stage = $('viewerStage');
    if (!stage) return;
    const at = stage.scrollTop + stage.clientHeight * 0.35;
    let cur = viewer.page;
    Array.prototype.forEach.call(stage.querySelectorAll('.pdf-page'), (s) => {
      if (s.offsetTop <= at) cur = Number(s.getAttribute('data-page'));
    });
    if (cur !== viewer.page) { viewer.page = cur; updateViewerSub(); }
  }

  function goToPage(n) {
    if (!viewer) return;
    const shell = document.querySelector('#viewerPages .pdf-page[data-page="' + n + '"]');
    const stage = $('viewerStage');
    if (!shell || !stage) return;
    stage.scrollTo({ top: Math.max(0, shell.offsetTop - 12), behavior: 'smooth' });
    viewer.page = Number(n);
    updateViewerSub();
  }

  async function loadViewer() {
    const f = viewer.file;
    const pages = $('viewerPages');
    try {
      if (viewer.type === 'image') {
        await loadImageViewer(f, pages);
      } else if (viewer.type === 'pdf') {
        await loadPdfViewer(f, pages);
      } else if (viewer.type === 'docx') {
        await loadDocxViewer(f, pages);
      }
    } catch (e) {
      if (pages) pages.innerHTML = '<div class="viewer-error">打不开这个文件：' + esc(e.message) + '</div>';
    }
    updateViewerSub();
  }

  async function loadPdfViewer(f, pages) {
    if (!window.pdfjsLib) throw new Error('PDF 组件没加载');
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'js/vendor/pdf.worker.min.js';
    pages.innerHTML = '<div class="viewer-loading">正在打开 PDF…</div>';
    const res = await fetch(fileUrl(f));
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const buf = await res.arrayBuffer();
    viewer.pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
    viewer.pageCount = viewer.pdf.numPages;
    const first = await viewer.pdf.getPage(1);
    const vp1 = first.getViewport({ scale: 1 });
    let html = '';
    for (let i = 1; i <= viewer.pageCount; i++) {
      html += '<div class="pdf-page page-wrap" data-page="' + i + '" style="aspect-ratio:' + vp1.width + ' / ' + vp1.height + '">' +
        '<canvas class="base-canvas"></canvas><canvas class="mark-canvas" data-page="' + i + '"></canvas>' +
        '<span class="page-no">' + i + '</span></div>';
    }
    pages.innerHTML = html;
    const stage = $('viewerStage');
    viewer.observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        const shell = entry.target;
        if (entry.isIntersecting) renderPdfPageAt(Number(shell.getAttribute('data-page')), shell);
        else unloadPdfPage(shell);
      });
    }, { root: stage, rootMargin: '1000px 0px' });
    Array.prototype.forEach.call(pages.querySelectorAll('.pdf-page'), (s) => viewer.observer.observe(s));
    viewer.scrollHandler = onViewerScroll;
    stage.addEventListener('scroll', viewer.scrollHandler, { passive: true });
    await renderPdfPageAt(1);
  }

  function unloadPdfPage(shell) {
    if (!viewer || viewer.drawing || !shell || shell.dataset.rendered !== '1') return;
    const base = shell.querySelector('.base-canvas');
    const mark = shell.querySelector('.mark-canvas');
    if (base) { base.width = 1; base.height = 1; }
    if (mark) { mark.width = 1; mark.height = 1; }
    shell.dataset.rendered = '';
    shell.classList.remove('rendered');
  }

  async function renderPdfPageAt(n, shell) {
    if (!viewer || !viewer.pdf) return;
    shell = shell || document.querySelector('#viewerPages .pdf-page[data-page="' + n + '"]');
    if (!shell || shell.dataset.rendered === '1' || shell.dataset.rendering === '1') return;
    shell.dataset.rendering = '1';
    try {
      const page = await viewer.pdf.getPage(n);
      if (!viewer) return;
      const base = shell.querySelector('.base-canvas');
      const mark = shell.querySelector('.mark-canvas');
      if (!base || !mark) return;
      const vp1 = page.getViewport({ scale: 1 });
      const avail = Math.max(240, Math.min(820, $('viewerPages').clientWidth || 820));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const scale = (avail / vp1.width) * dpr;
      const vp = page.getViewport({ scale });
      base.width = Math.floor(vp.width);
      base.height = Math.floor(vp.height);
      base.style.width = '100%';
      const ctx = base.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, base.width, base.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      if (!viewer) return;
      mark.width = base.width;
      mark.height = base.height;
      shell.dataset.rendered = '1';
      shell.classList.add('rendered');
      setupMarkCanvas(mark, n);
      redrawPageMarks(n);
    } finally {
      if (shell) shell.dataset.rendering = '';
    }
  }

  async function loadImageViewer(f, pages) {
    const res = await fetch(fileUrl(f));
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        try {
          const w = Math.min(img.naturalWidth, 2200);
          const h = Math.round(img.naturalHeight * w / img.naturalWidth);
          pages.innerHTML = '<div class="page-wrap image-page" data-page="1">' +
            '<canvas class="base-canvas"></canvas><canvas class="mark-canvas" data-page="1"></canvas></div>';
          const base = pages.querySelector('.base-canvas');
          const mark = pages.querySelector('.mark-canvas');
          base.width = w; base.height = h;
          base.style.width = '100%';
          const ctx = base.getContext('2d');
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          mark.width = w; mark.height = h;
          viewer.page = 1; viewer.pageCount = 1;
          setupMarkCanvas(mark, 1);
          redrawPageMarks(1);
          URL.revokeObjectURL(objUrl);
          resolve();
        } catch (e) { reject(e); }
      };
      img.onerror = () => { URL.revokeObjectURL(objUrl); reject(new Error('图片加载失败')); };
      img.src = objUrl;
    });
  }

  async function loadDocxViewer(f, pages) {
    if (!window.mammoth) throw new Error('Word 组件没加载');
    pages.innerHTML = '<div class="viewer-loading">正在打开 Word…</div>';
    const res = await fetch(fileUrl(f));
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const buf = await res.arrayBuffer();
    const out = await mammoth.convertToHtml({ arrayBuffer: buf });
    pages.innerHTML = '<div class="docx-body">' + out.value + '</div>';
    viewer.page = 1; viewer.pageCount = 1;
    viewer.selectionHandler = onDocxSelection;
    document.addEventListener('selectionchange', viewer.selectionHandler);
  }

  function setupMarkCanvas(mark, page) {
    if (!mark) return;
    if (viewer && viewer.marked) { mark.style.pointerEvents = 'none'; return; }
    mark.onpointerdown = function (e) {
      if (!viewer || !viewer.annotating) return;
      viewer.page = page;
      viewer.lastEditPage = page;
      const p = eventPoint(e, mark);
      const color = viewer.tool === 'high' ? viewer.highColor : viewer.penColor;
      if (viewer.tool === 'text') {
        const t = (prompt('写点什么？') || '').trim();
        if (!t) return;
        marksForPage(page).push({ type: 'text', x: p[0], y: p[1], text: t, size: 0.04, color });
        redrawPageMarks(page); saveViewerMarks();
        e.preventDefault();
        return;
      }
      if (viewer.tool === 'erase') {
        eraseAt(page, p[0], p[1], mark.width, mark.height);
        e.preventDefault();
        return;
      }
      const o = viewer.tool === 'high'
        ? { type: 'high', color, width: 0.022, points: [p] }
        : { type: 'pen', color, width: 0.0035, points: [p] };
      viewer.drawing = { obj: o, page, canvas: mark };
      marksForPage(page).push(o);
      try { mark.setPointerCapture(e.pointerId); } catch (err) {}
      redrawPageMarks(page);
      e.preventDefault();
    };
    mark.onpointermove = function (e) {
      if (!viewer || !viewer.drawing || !viewer.drawing.canvas) return;
      const p = eventPoint(e, viewer.drawing.canvas);
      const pts = viewer.drawing.obj.points;
      const last = pts[pts.length - 1];
      if (Math.abs(p[0] - last[0]) < 0.0005 && Math.abs(p[1] - last[1]) < 0.0005) return;
      pts.push(p);
      const cv = viewer.drawing.canvas;
      drawSegment(cv.getContext('2d'), cv.width, cv.height, viewer.drawing.obj, last, p);
      e.preventDefault();
    };
    mark.onpointerup = function (e) {
      if (!viewer) return;
      viewer.drawing = null;
      saveViewerMarks();
      refreshAnnotUI();
      e.preventDefault();
    };
    mark.onpointercancel = function () { if (viewer) { viewer.drawing = null; saveViewerMarks(); refreshAnnotUI(); } };
  }

  function eventPoint(e, canvas) {
    const r = canvas.getBoundingClientRect();
    return [
      Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
      Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)),
    ];
  }

  function drawSegment(ctx, w, h, o, a, b) {
    ctx.save();
    ctx.globalAlpha = o.type === 'high' ? 0.35 : 1;
    ctx.strokeStyle = o.color;
    ctx.lineWidth = Math.max(1, o.width * w);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(a[0] * w, a[1] * h);
    ctx.lineTo(b[0] * w, b[1] * h);
    ctx.stroke();
    ctx.restore();
  }

  function drawMarkObj(ctx, w, h, o) {
    if (o.type === 'text') {
      ctx.save();
      ctx.fillStyle = o.color || '#1d2a24';
      ctx.font = Math.max(11, o.size * h) + 'px -apple-system, "PingFang SC", sans-serif';
      ctx.textBaseline = 'top';
      ctx.fillText(o.text, o.x * w, o.y * h);
      ctx.restore();
      return;
    }
    const pts = o.points || [];
    for (let i = 1; i < pts.length; i++) drawSegment(ctx, w, h, o, pts[i - 1], pts[i]);
    if (pts.length === 1) drawSegment(ctx, w, h, o, pts[0], pts[0]);
  }

  function eraseAt(page, x, y, w, h) {
    const objs = marksForPage(page);
    for (let i = objs.length - 1; i >= 0; i--) {
      if (hitObject(objs[i], x, y, w, h)) {
        objs.splice(i, 1);
        redrawPageMarks(page); saveViewerMarks();
        return;
      }
    }
    toast('这里没有可擦的笔迹');
  }

  function hitObject(o, x, y, w, h) {
    if (o.type === 'text') {
      const tw = (o.text || '').length * o.size * 0.6;
      const th = o.size * 1.4;
      return x >= o.x && x <= o.x + tw && y >= o.y && y <= o.y + th;
    }
    const pts = o.points || [];
    const px = x * w, py = y * h;
    for (let i = 1; i < pts.length; i++) {
      const ax = pts[i - 1][0] * w, ay = pts[i - 1][1] * h;
      const bx = pts[i][0] * w, by = pts[i][1] * h;
      if (distToSeg(px, py, ax, ay, bx, by) < 14) return true;
    }
    return false;
  }

  function distToSeg(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    if (dx === 0 && dy === 0) return Math.hypot(px - ax, py - ay);
    let t = ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy);
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }

  function saveViewerMarks() {
    if (!viewer || viewer.marked) return;
    const noteEl = $('vmNote');
    const note = noteEl ? noteEl.value : (viewer.marks.note || '');
    viewer.marks.note = note;
    const copy = {};
    Object.keys(viewer.marks.pages).forEach((k) => {
      if ((viewer.marks.pages[k] || []).length) copy[k] = viewer.marks.pages[k];
    });
    if (note.trim() || Object.keys(copy).length) {
      db.fileMarks[viewer.fileId] = { pages: copy, note, updatedAt: new Date().toISOString() };
    } else {
      delete db.fileMarks[viewer.fileId];
    }
    save();
    refreshAnnotUI();
  }

  function undoViewerMarks() {
    if (!viewer || viewer.marked) return;
    const p = viewer.lastEditPage || viewer.page;
    const arr = viewer.marks.pages[String(p)] || [];
    if (!arr.length) { toast('第 ' + p + ' 页没有可撤销的批注'); return; }
    arr.pop();
    redrawPageMarks(p);
    saveViewerMarks();
    toast('已撤销第 ' + p + ' 页的最后一处批注');
  }

  function clearViewerPage() {
    if (!viewer || viewer.marked) return;
    const p = viewer.page;
    if (!confirm('清空第 ' + p + ' 页的批注？原件内容不会动。')) return;
    viewer.marks.pages[String(p)] = [];
    redrawPageMarks(p);
    saveViewerMarks();
    toast('已清空本页批注');
  }

  function clearViewerAll() {
    if (!viewer || viewer.marked) return;
    if (!confirm('清空整份文件的手写批注？文字批注和原件都会保留。')) return;
    viewer.marks.pages = {};
    redrawMarks();
    saveViewerMarks();
    toast('已清空全部手写批注');
  }

  function onDocxSelection() {
    if (!viewer || viewer.type !== 'docx') return;
    const bar = $('docxSel');
    if (!bar) return;
    const sel = window.getSelection();
    const text = sel ? String(sel.toString() || '').trim() : '';
    let inside = false;
    try {
      const node = sel && sel.anchorNode;
      const el = node ? (node.nodeType === 1 ? node : node.parentElement) : null;
      inside = !!(el && el.closest && el.closest('.docx-body'));
    } catch (e) {}
    if (text && inside) {
      viewer.selectionText = text;
      const label = $('docxSelText');
      if (label) label.textContent = text.length > 36 ? text.slice(0, 36) + '…' : text;
      bar.classList.remove('hidden');
    } else if (!text) {
      bar.classList.add('hidden');
    }
  }

  function copyDocxSelection() {
    const text = viewer && viewer.selectionText;
    if (!text) { toast('先长按正文选中文字'); return; }
    const done = () => toast('已复制选中文字');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopyText(text, done));
    } else fallbackCopyText(text, done);
  }

  function fallbackCopyText(text, done) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      done();
    } catch (e) { toast('复制失败，请长按系统菜单复制'); }
  }

  function addDocxSelectionToNote() {
    const text = viewer && viewer.selectionText;
    if (!text) { toast('先长按正文选中文字'); return; }
    const bar = $('docxSel');
    if (bar) bar.classList.add('hidden');
    toggleViewerPanel(true);
    const ta = $('vmNote');
    if (!ta) return;
    const quoted = '「' + text + '」';
    ta.value = (ta.value.trim() ? ta.value.trim() + '\n' : '') + quoted;
    saveViewerMarks();
    toast('已加入旁注，自动存在本机');
  }

  function vtool(tool) {
    setViewerTool(tool);
  }

  function closeViewer() {
    saveViewerMarks();
    const v = viewer;
    const stage = $('viewerStage');
    if (v && v.observer) { try { v.observer.disconnect(); } catch (e) {} }
    if (v && v.scrollHandler && stage) { try { stage.removeEventListener('scroll', v.scrollHandler); } catch (e) {} }
    if (v && v.selectionHandler) { try { document.removeEventListener('selectionchange', v.selectionHandler); } catch (e) {} }
    const el = $('viewer');
    if (el) { el.classList.add('hidden'); el.innerHTML = ''; }
    if (v && v.pdf) { try { v.pdf.destroy(); } catch (e) {} }
    viewer = null;
  }

  async function uploadViewerMarks() {
    if (!viewer || viewer.marked) return;
    const f = viewer.file;
    const note = ($('vmNote') && $('vmNote').value || '').trim();
    saveViewerMarks();
    if (viewer.type === 'docx') {
      f.note = note;
      save();
      toast('旁注已保存在本机');
      return;
    }
    toast('正在生成批注副本…');
    try {
      let blob, ext;
      if (viewer.type === 'pdf') { blob = await buildAnnotatedPdf(); ext = '.pdf'; }
      else { blob = await buildAnnotatedImage(); ext = '.jpg'; }
      const name = f.name.replace(/\.(pdf|png|jpg|jpeg|webp|gif)$/i, '') + '-批注' + ext;
      const copy = new File([blob], name, { type: ext === '.pdf' ? 'application/pdf' : 'image/jpeg', lastModified: Date.now() });
      await saveLocalFile(copy, { presetCategory: f.category || '待分类' });
      toast('批注副本已保存到本机，原件未动');
      renderFiles();
    } catch (e) {
      toast('保存副本失败：' + e.message);
    }
  }

  function replaceCacheFile(file) {
    const idx = db.filesCache.findIndex((x) => x.id === file.id);
    if (idx >= 0) db.filesCache[idx] = file; else db.filesCache.push(file);
    delete db.fileEdits[file.id];
    save();
  }

  function showUpdatedFileDetail(file) {
    if (modal && !modal.classList.contains('hidden') && file) openFileDetail(file.id);
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
  }

  async function buildAnnotatedImage() {
    const base = document.querySelector('#viewerPages .base-canvas');
    const c = document.createElement('canvas');
    c.width = base.width; c.height = base.height;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(base, 0, 0);
    (viewer.marks.pages['1'] || []).forEach((o) => drawMarkObj(ctx, c.width, c.height, o));
    return new Promise((resolve) => c.toBlob((b) => resolve(b), 'image/jpeg', 0.88));
  }

  async function buildAnnotatedPdf() {
    const pdf = viewer.pdf;
    const pages = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const vp1 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: 1.6 });
      const c = document.createElement('canvas');
      c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      const objs = (viewer.marks.pages[String(i)] || []);
      objs.forEach((o) => drawMarkObj(ctx, c.width, c.height, o));
      const url = c.toDataURL('image/jpeg', 0.85);
      pages.push({ jpeg: dataUrlBytes(url), pxW: c.width, pxH: c.height, w: vp1.width, h: vp1.height });
    }
    return imagesToPdf(pages);
  }

  function dataUrlBytes(url) {
    const b64 = url.split(',')[1];
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  /** 把每页 JPEG 拼成一份只有图片的 PDF，用于“批注版”导出 */
  function imagesToPdf(pages) {
    const enc = new TextEncoder();
    const parts = [];
    let len = 0;
    const offsets = [];
    const add = (x) => {
      const b = typeof x === 'string' ? enc.encode(x) : x;
      parts.push(b);
      len += b.length;
    };
    add('%PDF-1.4\n');
    const total = 2 + pages.length * 3;
    const kids = pages.map((p, i) => (3 + i * 3) + ' 0 R').join(' ');
    offsets[1] = len;
    add('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    offsets[2] = len;
    add('2 0 obj\n<< /Type /Pages /Kids [' + kids + '] /Count ' + pages.length + ' >>\nendobj\n');
    pages.forEach((p, i) => {
      const po = 3 + i * 3, co = po + 1, io = po + 2;
      offsets[po] = len;
      add(po + ' 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + Math.round(p.w) + ' ' + Math.round(p.h) +
        '] /Resources << /XObject << /Im0 ' + io + ' 0 R >> >> /Contents ' + co + ' 0 R >>\nendobj\n');
      const content = 'q ' + Math.round(p.w) + ' 0 0 ' + Math.round(p.h) + ' 0 0 cm /Im0 Do Q';
      offsets[co] = len;
      add(co + ' 0 obj\n<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream\nendobj\n');
      offsets[io] = len;
      add(io + ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + p.pxW + ' /Height ' + p.pxH +
        ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + p.jpeg.length + ' >>\nstream\n');
      add(p.jpeg);
      add('\nendstream\nendobj\n');
    });
    const xref = len;
    add('xref\n0 ' + (total + 1) + '\n0000000000 65535 f \n');
    for (let i = 1; i <= total; i++) add(String(offsets[i]).padStart(10, '0') + ' 00000 n \n');
    add('trailer\n<< /Size ' + (total + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    return new Blob(parts, { type: 'application/pdf' });
  }

  function openExternalFile(f) {
    toast('本机文件只在应用内打开；这种格式暂不支持预览');
  }

  // ── 弹层 ─────────────────────────────────────────────────
  function openModal(html) {
    modalBody.innerHTML = html;
    modal.classList.remove('hidden');
  }
  function closeModal() {
    if (uploadModeResolve) {
      const cb = uploadModeResolve;
      uploadModeResolve = null;
      cb({ ok: false, raw: false });
    }
    modal.classList.add('hidden');
    modalBody.innerHTML = '';
    if (pendingSharedCheck) {
      pendingSharedCheck = false;
      setTimeout(maybeOpenSharedImport, 80);
    }
  }

  function openSheet() {
    const s = db.session;
    const bank = db.banks[s.bankId];
    let html = '<h3>答题卡</h3><div class="sub">' + esc(bank.title) + ' · ' + s.ids.length + ' 题</div><div class="sheet">';
    s.ids.forEach((id, i) => {
      const r = s.results[id];
      let c = '';
      if (r) c = r.correct ? 'ok' : 'bad';
      if (i === s.idx) c += ' cur';
      html += '<button class="' + c + '" data-act="jump" data-i="' + i + '">' + (i + 1) + '</button>';
    });
    html += '</div><div class="actions"><button class="btn" data-act="close-modal">关闭</button></div>';
    openModal(html);
  }

  function openServerModal() {
    const cur = QB.hasNative() ? (window.Native.server ? window.Native.server() : '') : '';
    openModal('<h3>服务器地址</h3><div class="sub">例如 http://192.168.1.10:8730</div>' +
      '<input class="text" id="serverInput" value="' + esc(cur) + '" placeholder="http://192.168.1.10:8730">' +
      '<div class="actions"><button class="btn" data-act="close-modal">取消</button><button class="btn primary" data-act="save-server">保存</button></div>');
  }

  function openAbout() {
    openModal('<h3>关于</h3><div class="about-version">QuizBook ' + esc(appVersion()) + '</div>' +
      '<div class="about-row"><div><b>检查更新</b><span>从 GitHub Releases 拉取最新版本</span></div>' +
      '<button class="btn small" data-act="check-update">' + icon('refresh') + '检查</button></div>' +
      '<div class="about-row"><div><b>GitHub 下载</b><span>xf94666/test</span></div>' +
      '<button class="btn small" data-act="open-github">' + icon('external') + '打开</button></div>' +
      '<div class="actions"><button class="btn" data-act="close-modal">' + icon('close') + '关闭</button></div>');
  }

  // ── 更新（GitHub Releases）──────────────────────────────────
  function canInstallUpdates() {
    try {
      if (QB.hasNative() && window.Native.canInstall) return !!Native.canInstall();
    } catch (e) {}
    return true;
  }

  function openInstallPermissionModal() {
    openModal('<h3>先允许安装更新</h3>' +
      '<div class="confirm-text">Android 需要你允许「资料与记录」安装未知应用。打开后，在列表里找到「资料与记录」并开启开关；安装时如果出现“未查询到 ICP 备案”或“未经安全检测”，按提示继续即可。</div>' +
      '<div class="actions"><button class="btn" data-act="close-modal">以后再说</button>' +
      '<button class="btn primary" data-act="open-install-permission">去系统设置开启</button></div>');
  }

  function updateStatusText() {
    if (!updateInfo) return '启动时自动检查，也可以现在手动检查';
    if (updateInfo.downloading) return '正在下载 v' + String(updateInfo.tag || '').replace(/^v/i, '') + '…';
    if (updateInfo.error) {
      return (updateInfo.hasUpdate ? '下载失败，可重试：' : '检查失败：') + updateInfo.error;
    }
    if (updateInfo.hasUpdate) {
      return canInstallUpdates() ? '发现新版本 ' + updateInfo.tag + '，点击立即更新' : '发现新版本 ' + updateInfo.tag + '，请先允许安装更新';
    }
    return '已是最新版本 v' + (updateInfo.current || appVersion());
  }

  function refreshUpdateUI() {
    const el = $('updateStatus');
    if (el) el.textContent = updateStatusText();
    const btn = $('updateNow');
    if (btn) btn.classList.toggle('hidden', !(updateInfo && updateInfo.hasUpdate) || !!updateInfo.downloading);
  }

  function checkUpdate(quiet) {
    if (!QB.hasNative() || !window.Native.checkUpdate) {
      updateInfo = { ok: false, error: '网页预览不支持应用内安装，请用安卓包' };
      refreshUpdateUI();
      if (!quiet) toast('网页预览不支持应用内更新，请用安卓包');
      return;
    }
    updateQuiet = !!quiet;
    const el = $('updateStatus');
    if (el) el.textContent = '正在检查更新…';
    if (!quiet) toast('正在检查更新…');
    try { Native.checkUpdate(); } catch (e) {
      updateInfo = { ok: false, error: e.message || '无法检查' };
      refreshUpdateUI();
      if (!quiet) toast('检查失败：' + e.message);
    }
  }

  function openUpdateModal() {
    if (!updateInfo || !updateInfo.hasUpdate) return;
    const notes = updateInfo.notes ? esc(updateInfo.notes) : '（这个版本没有写更新说明）';
    openModal('<h3>发现新版本 ' + esc(updateInfo.tag) + '</h3>' +
      '<div class="sub">当前 ' + esc(updateInfo.current || appVersion()) + ' → ' + esc(updateInfo.tag) + '</div>' +
      '<div class="browse-answer" style="margin-top:12px"><div class="body">' + notes + '</div></div>' +
      '<div class="actions"><button class="btn" data-act="close-modal">以后再说</button>' +
      '<button class="btn primary" data-act="download-update">下载并安装</button></div>');
  }

  function startUpdateDownload() {
    if (!updateInfo || !updateInfo.hasUpdate || !updateInfo.url) { toast('没有可下载的更新'); return; }
    if (!canInstallUpdates()) {
      pendingUpdateAfterPermission = true;
      openInstallPermissionModal();
      return;
    }
    pendingUpdateAfterPermission = false;
    updateInfo.downloading = true;
    updateInfo.error = '';
    refreshUpdateUI();
    openModal('<h3>正在下载更新</h3><div class="sub">' + esc(updateInfo.tag) + '</div>' +
      '<div class="bar" style="margin:16px 0"><i id="upBar" style="width:0%"></i></div>' +
      '<div class="hint" id="upPct">0%</div>' +
      '<div class="hint">下载完会打开系统安装器；小米/红米可能提示“未查询到 ICP 备案”或“未经安全检测”，按提示点“继续安装/继续更新”，必要时勾选“已了解”。</div>');
    try { Native.downloadUpdate(updateInfo.url, updateInfo.tag); } catch (e) {
      updateInfo.downloading = false;
      updateInfo.error = e.message || '下载失败';
      refreshUpdateUI();
      toast('下载失败：' + e.message);
    }
  }

  window.__qbUpdate = function (res) {
    if (!res || !res.ok) {
      updateInfo = { ok: false, error: (res && res.error) || '网络错误' };
      refreshUpdateUI();
      if (!updateQuiet) toast('检查更新失败：' + ((res && res.error) || '网络错误'));
      return;
    }
    updateInfo = res;
    updateInfo.ok = true;
    refreshUpdateUI();
    if (res.hasUpdate) {
      toast('发现新版本 ' + res.tag + '，正在下载…');
      if (!updateAutoStarted) {
        updateAutoStarted = true;
        setTimeout(() => { if (updateInfo && updateInfo.hasUpdate && !updateInfo.downloading) startUpdateDownload(); }, 600);
      }
    } else if (!updateQuiet) {
      toast('已是最新版本 ' + (res.current || appVersion()));
    }
  };
  window.__qbUpdateProgress = function (pct) {
    const bar = $('upBar');
    const p = $('upPct');
    if (updateInfo) updateInfo.progress = pct;
    if (bar) bar.style.width = Math.max(0, Math.min(100, pct)) + '%';
    if (p) p.textContent = pct >= 100 ? '下载完成，正在打开安装器…' : '下载中 ' + pct + '%';
    const el = $('updateStatus');
    if (el) el.textContent = pct >= 100 ? '下载完成，正在打开安装器…' : '正在下载更新 ' + pct + '%';
  };
  window.__qbUpdateFailed = function () {
    updateAutoStarted = false;
    if (updateInfo) { updateInfo.downloading = false; updateInfo.error = '下载失败'; }
    refreshUpdateUI();
    toast('更新下载失败，可以到「我的」里重试');
  };

  window.__qbResume = function () {
    if (tab === 'me') renderMe();
    setTimeout(maybeOpenSharedImport, 250);
    if (pendingUpdateAfterPermission && canInstallUpdates() && updateInfo && updateInfo.hasUpdate) {
      pendingUpdateAfterPermission = false;
      setTimeout(() => { if (updateInfo && updateInfo.hasUpdate) startUpdateDownload(); }, 350);
    }
  };

  // ── 导入 ─────────────────────────────────────────────────
  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => {
        const s = String(r.result || '');
        resolve(s.slice(s.indexOf(',') + 1));
      };
      r.onerror = reject;
      r.readAsDataURL(file);
    });
  }

  async function importDocx(file) {
    if (!file) return;
    if (busy) return;
    busy = true;
    openModal('<h3>正在解析…</h3><div class="sub">' + esc(file.name) + ' · ' + Math.round(file.size / 1024) + ' KB</div><div class="hint">上传到服务器切题，请稍等。</div>');
    try {
      const data = await fileToBase64(file);
      const r = await QB.api('/import/docx', { method: 'POST', body: { name: file.name, data } });
      pendingBank = r.bank;
      showImportPreview(r.bank, r.lines);
    } catch (e) {
      closeModal();
      toast('导入失败：' + e.message);
    } finally {
      busy = false;
    }
  }

  function showImportPreview(bank, lines) {
    const rep = bank.report || {};
    const types = rep.byType || {};
    const warns = rep.warnings || [];
    let html = '<h3>解析完成</h3><div class="sub">' + esc(bank.title) + ' · 源文件 ' + lines + ' 行</div>' +
      '<div class="stat-row" style="gap:18px;margin-bottom:10px">' +
      '<span><b>' + (rep.total || 0) + '</b>题</span>' +
      Object.keys(types).map((k) => '<span><b>' + types[k] + '</b>' + (TYPE_LABEL[k] || k) + '</span>').join('') +
      '<span><b style="color:' + (warns.length ? 'var(--amber)' : 'var(--green)') + '">' + warns.length + '</b>警告</span></div>';

    if (warns.length) {
      html += '<div class="reveal-card" style="border-style:solid;border-color:#efe0c2;background:#fdf8ec">';
      for (const w of warns.slice(0, 8)) {
        html += '<div style="font-size:13px">' + warnText(w) + '</div>';
      }
      if (warns.length > 8) html += '<div class="hint">还有 ' + (warns.length - 8) + ' 条，入库后可以在题库里再改。</div>';
      html += '</div>';
    }

    html += '<div class="group-title">先看一眼题干</div>';
    for (const q of (bank.questions || []).slice(0, 4)) {
      html += '<div class="q-item"><div class="t">' + esc(q.stem.slice(0, 90)) + '</div>' +
        '<div class="m"><span>' + (TYPE_LABEL[q.type] || q.type) + '</span><span>' + esc((q.answer || []).join('') || '无答案') + '</span></div></div>';
    }
    html += '<div class="bottom-actions"><button class="btn" data-act="close-modal">取消</button>' +
      '<button class="btn primary" data-act="publish-import">确认入库</button></div>';
    openModal(html);
  }

  function warnText(w) {
    if (w.kind === 'missing_answer') return '第 ' + (w.paper || '') + ' 卷 第 ' + w.num + ' 题缺答案：' + esc(w.stem || '');
    if (w.kind === 'bad_options') return '第 ' + (w.paper || '') + ' 卷 第 ' + w.num + ' 题选项少于 2 个';
    if (w.kind === 'answer_not_in_options') return '第 ' + (w.paper || '') + ' 卷 第 ' + w.num + ' 题答案 ' + esc(w.answer) + ' 不在选项里';
    if (w.kind === 'duplicate') return '第 ' + (w.paper || '') + ' 卷 第 ' + w.num + ' 题与 ' + esc(w.dupOf || '') + ' 重复';
    return esc(JSON.stringify(w));
  }

  async function publishImport() {
    if (!pendingBank) return;
    try {
      const r = await QB.api('/banks', { method: 'POST', body: { bank: pendingBank } });
      const meta = r.meta || {};
      pendingBank.version = meta.version || 1;
      pendingBank.updatedAt = meta.updatedAt || new Date().toISOString();
      db.banks[pendingBank.id] = pendingBank;
      save();
      pendingBank = null;
      closeModal();
      toast('已入库，可以开始刷了');
      libraryMode = 'banks';
      showTab('files');
    } catch (e) {
      toast('入库失败：' + e.message);
    }
  }

  // ── 事件 ─────────────────────────────────────────────────
  document.addEventListener('click', function (e) {
    const vm = $('viewerMenu');
    if (vm && !vm.classList.contains('hidden') && !e.target.closest('#viewerMenu') && !e.target.closest('[data-act="viewer-more"]')) vm.classList.add('hidden');
    if (!e.target.closest('.combo')) {
      const comboBox = $('recordPaperResults');
      if (comboBox) comboBox.classList.add('hidden');
    }
    const tabBtn = e.target.closest('#tabs button[data-tab], .side-nav button[data-tab]');
    if (tabBtn) {
      if (db.session) { save(); db.session = null; }
      if (browse) browse = null;
      clearInterval(timer);
      showTab(tabBtn.getAttribute('data-tab'));
      return;
    }

    const b = e.target.closest('[data-act]');
    if (!b) {
      if (e.target === modal) closeModal();
      return;
    }
    const act = b.getAttribute('data-act');

    if (act === 'auth-mode') {
      authMode = b.getAttribute('data-mode') || 'login';
      renderAuth();
      return;
    }
    if (act === 'auth-submit') { submitAuth(); return; }
    if (act === 'logout') {
      logout();
      return;
    }
    if (act === 'sync') { syncBanks(false); return; }
    if (act === 'go-me') { showTab('me'); return; }
    if (act === 'go-files') { showTab('files'); return; }
    if (act === 'go-records') { showTab('records'); return; }
    if (act === 'set-theme') {
      applyTheme(b.getAttribute('data-theme') === 'dark' ? 'dark' : 'light', true);
      if (tab === 'me') renderMe();
      return;
    }
    if (act === 'toggle-auto-update') {
      setAutoUpdate(!autoUpdateEnabled());
      if (tab === 'me') renderMe();
      toast(autoUpdateEnabled() ? '已开启启动自动检查' : '已关闭启动自动检查');
      return;
    }
    if (act === 'lib-mode') {
      libraryMode = b.getAttribute('data-mode') === 'files' ? 'files' : 'banks';
      fileTrashMode = false;
      renderFiles();
      return;
    }
    if (act === 'open-records') { recordsOpen = true; tab = 'me'; markTab('me'); render(); return; }
    if (act === 'close-records') { recordsOpen = false; markTab('me'); renderMe(); return; }
    if (act === 'wrong-set') {
      activeWrongSet = b.getAttribute('data-set') || '';
      renderWrong();
      return;
    }
    if (act === 'new-wrong-set') { openWrongSetModal(); return; }
    if (act === 'save-wrong-set') {
      const name = (($('wsName') || {}).value || '').trim();
      const ids = Array.prototype.map.call(document.querySelectorAll('input[name="wsBank"]:checked'), (el) => el.value);
      if (!name) { toast('先给错题集起个名字'); return; }
      if (!ids.length) { toast('至少选一份卷子'); return; }
      const id = uid();
      db.wrongSets.push({ id: id, name: name, bankIds: ids, createdAt: new Date().toISOString() });
      activeWrongSet = id;
      save();
      closeModal();
      renderWrong();
      toast('错题集已创建');
      return;
    }
    if (act === 'delete-wrong-set') {
      const set = db.wrongSets.find((s) => s.id === activeWrongSet);
      if (!set) return;
      if (!confirm('删除错题集「' + set.name + '」？题目本身不会删除。')) return;
      db.wrongSets = db.wrongSets.filter((s) => s.id !== set.id);
      activeWrongSet = '';
      save();
      renderWrong();
      toast('已删除错题集');
      return;
    }
    if (act === 'browse') { openBrowse(b.getAttribute('data-bank')); return; }
    if (act === 'browse-exit') { browse = null; render(); return; }
    if (act === 'browse-filter') {
      if (browse) { browse.onlyMarked = !browse.onlyMarked; renderBrowse(); }
      return;
    }
    if (act === 'browse-marked') {
      browse = { bankId: b.getAttribute('data-bank'), onlyMarked: true };
      renderBrowse();
      return;
    }
    if (act === 'star') {
      const bk = b.getAttribute('data-bank');
      const qid = b.getAttribute('data-qid');
      const n = getNote(bk, qid);
      setNote(bk, qid, { star: !n.star });
      renderBrowse();
      return;
    }
    if (act === 'add-tag') {
      const bk = b.getAttribute('data-bank');
      const qid = b.getAttribute('data-qid');
      const t = (prompt('加一个知识点标签（例如：事务、索引、范式）') || '').trim();
      if (!t) return;
      const n = getNote(bk, qid);
      const tags = (n.tags || []).slice();
      if (tags.indexOf(t) < 0) tags.push(t);
      setNote(bk, qid, { tags });
      renderBrowse();
      return;
    }
    if (act === 'untag') {
      const bk = b.getAttribute('data-bank');
      const qid = b.getAttribute('data-qid');
      const t = b.getAttribute('data-tag');
      const n = getNote(bk, qid);
      setNote(bk, qid, { tags: (n.tags || []).filter((x) => x !== t) });
      renderBrowse();
      return;
    }
    if (act === 'reveal-answer') {
      const bk = b.getAttribute('data-bank');
      const qid = b.getAttribute('data-qid');
      const n = getNote(bk, qid);
      setNote(bk, qid, { open: !n.open });
      renderBrowse();
      return;
    }
    if (act === 'check-update') { checkUpdate(false); return; }
    if (act === 'open-install-permission') {
      pendingUpdateAfterPermission = true;
      try {
        closeModal();
        if (QB.hasNative() && window.Native.openInstallSettings) Native.openInstallSettings();
        else toast('请到系统设置里允许安装未知应用');
      } catch (e) { toast('打不开权限设置：' + e.message); }
      return;
    }
    if (act === 'download-update') { startUpdateDownload(); return; }
    if (act === 'open-about') { openAbout(); return; }
    if (act === 'open-github') {
      const url = 'https://github.com/xf94666/test/releases/latest';
      try {
        if (QB.hasNative() && window.Native.openUrl) Native.openUrl(url);
        else window.open(url, '_blank');
      } catch (e) { toast('打开失败：' + e.message); }
      return;
    }
    if (act === 'manage-categories') { openCategoryManager(); return; }
    if (act === 'import-shared') { (async () => { await importSharedItems(); })(); return; }
    if (act === 'cancel-shared') { ignoreShared(); return; }
    if (act === 'new-category') { openCategoryManager({ focusCreate: true }); return; }
    if (act === 'create-category') { createCategoryFromInput(); return; }
    if (act === 'rename-category') {
      const oldName = b.getAttribute('data-cat') || '';
      const target = normalizeCategory(prompt('把「' + oldName + '」改名为：', oldName));
      if (!target || target === oldName) return;
      if (target === '待分类') { toast('不能改成“待分类”'); return; }
      const merged = categoryNames().indexOf(target) >= 0;
      renameCategoryGroup([oldName], target);
      rerenderCategoryManager();
      toast(merged ? '已合并到「' + target + '」' : '分类已改名');
      return;
    }
    if (act === 'delete-category') {
      const name = b.getAttribute('data-cat') || '';
      const s = categoryStats(name);
      if (!confirm('删除分类「' + name + '」？\n' + s.files + ' 份资料会回到“待分类”，' + s.records + ' 条记录会回到“未分类”。\n资料和记录本身不会删除。')) return;
      deleteCategoryGroup([name]);
      rerenderCategoryManager();
      toast('分类已删除');
      return;
    }
    if (act === 'batch-rename-categories') {
      const selected = selectedCategoryNames();
      if (!selected.length) { toast('先勾选要改名的分类'); return; }
      const target = normalizeCategory(prompt('把选中的 ' + selected.length + ' 个分类合并为：', selected[0]));
      if (!target) return;
      if (target === '待分类') { toast('不能改成“待分类”'); return; }
      const merged = categoryNames().indexOf(target) >= 0 && selected.indexOf(target) < 0;
      renameCategoryGroup(selected, target);
      rerenderCategoryManager();
      toast(merged ? '已合并到「' + target + '」' : '已批量改名');
      return;
    }
    if (act === 'batch-delete-categories') {
      const selected = selectedCategoryNames();
      if (!selected.length) { toast('先勾选要删除的分类'); return; }
      let files = 0;
      let records = 0;
      selected.forEach((name) => { const s = categoryStats(name); files += s.files; records += s.records; });
      if (!confirm('删除选中的 ' + selected.length + ' 个分类？\n' + files + ' 份资料会回到“待分类”，' + records + ' 条记录会回到“未分类”。\n资料和记录本身不会删除。')) return;
      deleteCategoryGroup(selected);
      rerenderCategoryManager();
      toast('已删除 ' + selected.length + ' 个分类');
      return;
    }
    if (act === 'new-paper') { openNewPaper(); return; }
    if (act === 'edit-paper') { openEditPaper(b.getAttribute('data-id')); return; }
    if (act === 'save-paper-edit') {
      (async () => {
        const id = b.getAttribute('data-id');
        const f = db.filesCache.find((x) => x.id === id);
        if (!f) return;
        const name = (($('editPaperName') || {}).value || '').trim();
        if (!name) { toast('试卷名称不能为空'); return; }
        const category = (($('editPaperCategory') || {}).value || '').trim() || '待分类';
        const note = (($('editPaperNote') || {}).value || '').trim();
        const now = new Date().toISOString();
        if (isTextFile(f)) {
          const el = $('editPaperText');
          const body = el ? el.value : '';
          if (body === '正在读取…') { toast('正文还在读取，请稍等一下'); return; }
          if (!body.trim()) { toast('正文不能为空'); return; }
          const base = name.replace(/[\\/:*?"<>|]/g, '_').slice(0, 80) || '试卷';
          const ext = f.ext === '.md' ? '.md' : '.txt';
          const file = new File([body], base + ext, { type: ext === '.md' ? 'text/markdown' : 'text/plain' });
          try {
            await localPut({ id: f.id, blob: file });
          } catch (e) {
            toast('保存正文失败：' + e.message);
            return;
          }
          if (f._url) { try { URL.revokeObjectURL(f._url); } catch (e) {} }
          f._url = URL.createObjectURL(file);
          f.ext = ext;
          f.size = file.size;
          f.version = (Number(f.version) || 1) + 1;
        }
        f.name = name;
        f.category = category;
        ensureCategory(category);
        f.note = note;
        f.updatedAt = now;
        delete db.fileEdits[id];
        save();
        closeModal();
        if (tab === 'files') renderFiles();
        toast('已保存修改');
      })();
      return;
    }
    if (act === 'paper-kind') {
      const kind = b.getAttribute('data-kind') || 'file';
      Array.prototype.forEach.call(document.querySelectorAll('[data-act="paper-kind"]'), (x) => {
        x.classList.toggle('on', x === b);
      });
      const fileBox = $('paperFileBox');
      const textBox = $('paperTextBox');
      if (fileBox) fileBox.classList.toggle('hidden', kind !== 'file');
      if (textBox) textBox.classList.toggle('hidden', kind !== 'text');
      return;
    }
    if (act === 'paper-cat') {
      fileCategory = b.getAttribute('data-cat') || '';
      renderFiles();
      return;
    }
    if (act === 'save-paper') {
      (async () => {
        const name = (($('paperName') || {}).value || '').trim();
        const category = (($('paperCategory') || {}).value || '').trim() || '待分类';
        const kindBtn = document.querySelector('[data-act="paper-kind"].on');
        const kind = kindBtn ? kindBtn.getAttribute('data-kind') : 'file';
        if (!name) { toast('先写试卷名称'); return; }
        if (kind === 'text') {
          const text = (($('paperText') || {}).value || '').trim();
          if (!text) { toast('先粘贴试卷内容'); return; }
          const base = name.replace(/[\\/:*?"<>|]/g, '_').slice(0, 80) || '试卷';
          const file = new File([text], base + '.txt', { type: 'text/plain' });
          await uploadFile(file, null, category, false, false, name);
        } else {
          const input = $('paperFile');
          const file = input && input.files && input.files[0];
          if (!file) { toast('先选择要上传的文件'); return; }
          await uploadFile(file, null, category, false, false, name);
        }
      })();
      return;
    }
    if (act === 'new-record') { openRecordModal(''); return; }
    if (act === 'edit-record') { openRecordModal(b.getAttribute('data-id')); return; }
    if (act === 'record-filter') {
      recordFilter = b.getAttribute('data-cat') || '';
      renderRecords();
      return;
    }
    if (act === 'pick-record-paper') {
      const id = b.getAttribute('data-id') || '';
      const name = b.getAttribute('data-name') || '';
      const hidden = $('recordPaper');
      const input = $('recordPaperSearch');
      if (hidden) { hidden.value = id; hidden.setAttribute('data-name', name); }
      if (input) input.value = name;
      const cat = $('recordCategory');
      if (cat && !cat.value.trim()) cat.value = b.getAttribute('data-cat') || '';
      const box = $('recordPaperResults');
      if (box) box.classList.add('hidden');
      return;
    }
    if (act === 'clear-record-paper') {
      const hidden = $('recordPaper');
      const input = $('recordPaperSearch');
      if (hidden) { hidden.value = ''; hidden.setAttribute('data-name', ''); }
      if (input) input.value = '';
      const box = $('recordPaperResults');
      if (box) box.classList.add('hidden');
      return;
    }
    if (act === 'save-record') {
      const id = b.getAttribute('data-id') || '';
      const content = (($('recordText') || {}).value || '').trim();
      const typedName = (($('recordPaperSearch') || {}).value || '').trim();
      let paperId = ($('recordPaper') || {}).value || '';
      if (!paperId && typedName) {
        const hit = db.filesCache.find((f) => f.name.toLowerCase() === typedName.toLowerCase()) ||
          db.filesCache.find((f) => f.name.toLowerCase().includes(typedName.toLowerCase()));
        if (hit) paperId = hit.id;
      }
      const category = (($('recordCategory') || {}).value || '').trim();
      if (!content) { toast('先写点记录内容'); return; }
      ensureCategory(category);
      const paper = db.filesCache.find((f) => f.id === paperId);
      const paperName = paper ? paper.name : typedName;
      const now = new Date().toISOString();
      if (id) {
        const rec = (db.records || []).find((x) => x.id === id);
        if (rec) Object.assign(rec, { paperId: paperId, paperName: paperName, category: category, content: content, updatedAt: now });
      } else {
        db.records.push({
          id: uid(), paperId: paperId, paperName: paperName, category: category,
          content: content, createdAt: now, updatedAt: now,
        });
      }
      save();
      closeModal();
      renderRecords();
      toast(id ? '记录已更新' : '记录已保存');
      return;
    }
    if (act === 'delete-record') {
      const id = b.getAttribute('data-id');
      if (!confirm('删除这条记录？')) return;
      db.records = (db.records || []).filter((x) => x.id !== id);
      save();
      renderRecords();
      toast('已删除');
      return;
    }
    if (act === 'upload-file') {
      replaceFileId = null;
      const input = $('fileAny');
      if (input) input.click();
      return;
    }
    if (act === 'sync-files') {
      (async () => {
        await syncFiles(false);
      })();
      return;
    }
    if (act === 'file-view') {
      const id = b.getAttribute('data-id');
      if (modal && !modal.classList.contains('hidden')) closeModal();
      const f = db.filesCache.find((x) => x.id === id);
      if (f && isTextFile(f)) openTextPaper(f);
      else openViewer(id);
      return;
    }
    if (act === 'file-detail') { openFileDetail(b.getAttribute('data-id')); return; }
    if (act === 'save-local-edit') {
      const id = b.getAttribute('data-id');
      const e = readFileEditForm();
      const f = db.filesCache.find((x) => x.id === id);
      if (!f) return;
      f.name = e.name || f.name;
      f.category = e.category || '待分类';
      ensureCategory(f.category);
      f.note = e.note;
      f.updatedAt = new Date().toISOString();
      delete db.fileEdits[id];
      save();
      toast('已保存到本机');
      openFileDetail(id);
      renderFiles();
      return;
    }
    if (act === 'push-file-edit') {
      const id = b.getAttribute('data-id');
      const e = readFileEditForm();
      const f = db.filesCache.find((x) => x.id === id);
      if (!f) return;
      f.name = e.name || f.name;
      f.category = e.category || '待分类';
      ensureCategory(f.category);
      f.note = e.note;
      f.updatedAt = new Date().toISOString();
      delete db.fileEdits[id];
      save();
      toast('已保存到本机');
      closeModal();
      renderFiles();
      return;
    }
    if (act === 'replace-file') {
      replaceFileId = b.getAttribute('data-id');
      closeModal();
      const input = $('fileAny');
      if (input) input.click();
      return;
    }
    if (act === 'open-file') {
      const f = db.filesCache.find((x) => x.id === b.getAttribute('data-id'));
      if (f) { if (viewer) closeViewer(); openExternalFile(f); }
      return;
    }
    if (act === 'view-file') {
      const id = b.getAttribute('data-id');
      const f = db.filesCache.find((x) => x.id === id);
      if (f && isTextFile(f)) { openTextPaper(f); return; }
      openViewer(id);
      return;
    }
    if (act === 'open-marked') {
      const f = db.filesCache.find((x) => x.id === b.getAttribute('data-id'));
      if (!f || !f.marked) return;
      openViewer(f.id, { marked: true });
      return;
    }
    if (act === 'viewer-close') { closeViewer(); return; }
    if (act === 'viewer-panel') { toggleViewerPanel(); return; }
    if (act === 'viewer-panel-close') { collapseViewerPanel(); return; }
    if (act === 'vcolor') { setViewerColor(b.getAttribute('data-color')); return; }
    if (act === 'viewer-eye') { toggleViewerMarks(); return; }
    if (act === 'vtool') { vtool(b.getAttribute('data-tool')); return; }
    if (act === 'viewer-undo') { undoViewerMarks(); return; }
    if (act === 'viewer-clear') { clearViewerPage(); return; }
    if (act === 'viewer-clear-all') { clearViewerAll(); return; }
    if (act === 'viewer-done') {
      saveViewerMarks();
      exitAnnotation();
      return;
    }
    if (act === 'viewer-more') {
      const menu = $('viewerMenu');
      if (menu) menu.classList.toggle('hidden');
      return;
    }
    if (act === 'viewer-detail') {
      const id = b.getAttribute('data-id');
      closeViewer();
      openFileDetail(id);
      return;
    }
    if (act === 'viewer-switch') {
      const id = b.getAttribute('data-id');
      const toMarked = b.getAttribute('data-to') === 'marked';
      closeViewer();
      openViewer(id, { marked: toMarked });
      return;
    }
    if (act === 'goto-page') { goToPage(Number(b.getAttribute('data-page'))); return; }
    if (act === 'docx-copy') { copyDocxSelection(); return; }
    if (act === 'docx-note') { addDocxSelectionToNote(); return; }
    if (act === 'viewer-upload') { uploadViewerMarks(); return; }
    if (act === 'delete-file') {
      const id = b.getAttribute('data-id');
      if (!confirm('移入垃圾站？文件仍保留在本机，之后可以还原。')) return;
      const f = db.filesCache.find((x) => x.id === id);
      if (!f) return;
      db.filesCache = db.filesCache.filter((x) => x.id !== id);
      db.trashCache.unshift(Object.assign({}, f, { trashed: true, trashedAt: new Date().toISOString() }));
      delete db.fileEdits[id];
      save();
      toast('已移入垃圾站');
      closeModal();
      renderFiles();
      return;
    }
    if (act === 'open-trash') {
      fileTrashMode = true;
      renderFiles();
      return;
    }
    if (act === 'close-trash') {
      fileTrashMode = false;
      renderFiles();
      return;
    }
    if (act === 'restore-file') {
      const id = b.getAttribute('data-id');
      const f = db.trashCache.find((x) => x.id === id);
      if (!f) return;
      db.trashCache = db.trashCache.filter((x) => x.id !== id);
      const restored = Object.assign({}, f);
      delete restored.trashed;
      delete restored.trashedAt;
      db.filesCache.push(restored);
      db.filesCache.sort((a, b) => (a.no || 0) - (b.no || 0));
      save();
      toast('已还原到资料库');
      if (!db.trashCache.length) fileTrashMode = false;
      renderFiles();
      return;
    }
    if (act === 'purge-file') {
      const id = b.getAttribute('data-id');
      if (!confirm('彻底删除？这会删掉本机保存的原件，不能恢复。')) return;
      (async () => {
        try {
          await localDelete(id);
          db.trashCache = db.trashCache.filter((x) => x.id !== id);
          save();
          toast(db.trashCache.length ? '已彻底删除' : '垃圾站已空，已返回资料库');
          if (!db.trashCache.length) fileTrashMode = false;
          renderFiles();
        } catch (err) { toast('彻底删除失败：' + err.message); }
      })();
      return;
    }
    if (act === 'start') {
      const bankId = b.getAttribute('data-bank');
      const mode = b.getAttribute('data-mode');
      startSession(bankId, mode);
      return;
    }
    if (act === 'resume') { resumeSession(); return; }
    if (act === 'exit') {
      if (db.session && db.session.idx < db.session.ids.length) {
        if (!confirm('退出练习？进度会保留。')) return;
      }
      save();
      clearInterval(timer);
      db.session = null;
      save();
      render();
      return;
    }

    if (act === 'upload-mode-ok') {
      const cb = uploadModeResolve;
      uploadModeResolve = null;
      const raw = !!($('rawUpload') && $('rawUpload').checked);
      closeModal();
      if (cb) cb({ ok: true, raw });
      return;
    }
    if (act === 'upload-mode-cancel') {
      const cb = uploadModeResolve;
      uploadModeResolve = null;
      closeModal();
      if (cb) cb({ ok: false, raw: false });
      return;
    }

    if (act === 'close-modal') { closeModal(); return; }
    if (act === 'edit-server') { openServerModal(); return; }
    if (act === 'save-server') {
      const val = ($('serverInput') || {}).value || '';
      if (QB.hasNative() && window.Native.setServer) {
        let v = val.trim().replace(/\s+/g, '');
        if (!/^https?:\/\//i.test(v)) v = 'http://' + v;
        if (/^https?:\/\/[^/]+$/i.test(v) && !/:\d+$/i.test(v)) v += ':8730';
        Native.setServer(v);
        closeModal();
        toast('已保存，正在连接…');
        if (currentUser) initSync(); else refreshAuthStatus();
      } else {
        toast('当前是网页版，服务器地址由访问地址决定');
      }
      return;
    }
    if (act === 'pick-docx') {
      const input = $('fileDocx');
      if (input) input.click();
      return;
    }
    if (act === 'publish-import') { publishImport(); return; }
    if (act === 'clear') {
      openModal('<h3>清空本地数据</h3>' +
        '<div class="confirm-text">会删除本机的题库缓存、答题记录、错题、批注和设置。服务器上的文件不受影响，此操作不能撤销。</div>' +
        '<div class="actions"><button class="btn" data-act="close-modal">取消</button>' +
        '<button class="btn danger" data-act="clear-confirm">清空</button></div>');
      return;
    }
    if (act === 'clear-confirm') {
      closeModal();
      localStorage.removeItem(LS_KEY);
      db = load();
      pendingBank = null;
      toast('已清空本地数据');
      showTab('files');
      return;
    }

    const s = db.session;
    if (!s) return;
    const bank = db.banks[s.bankId];
    const q = bank && bank.questions.find((x) => x.id === s.ids[s.idx]);
    if (!q && ['opt', 'submit-multi', 'submit-fill', 'reveal', 'score-minus', 'score-plus', 'submit-essay', 'prev', 'next', 'skip'].indexOf(act) >= 0) return;

    if (act === 'opt') {
      const k = b.getAttribute('data-k');
      if (s.results[q.id]) return;
      if (q.type === 'single') submitAnswer(q, [k]);
      else if (q.type === 'judge') submitAnswer(q, [k]);
      else if (q.type === 'multiple') {
        const cur = (s.draft[q.id] || []).slice();
        const i = cur.indexOf(k);
        if (i >= 0) cur.splice(i, 1); else cur.push(k);
        s.draft[q.id] = cur;
        save();
        renderQuiz();
      }
      return;
    }
    if (act === 'submit-multi') {
      const cur = s.draft[q.id] || [];
      if (!cur.length) { toast('先选答案'); return; }
      submitAnswer(q, cur);
      return;
    }
    if (act === 'submit-fill') {
      const input = $('fillInput');
      const v = input ? input.value.trim() : '';
      if (!v) { toast('先填答案'); return; }
      submitAnswer(q, [v]);
      return;
    }
    if (act === 'reveal') {
      s.revealed = true;
      const ta = $('essayInput');
      if (ta) s.draftEssay[q.id] = ta.value;
      save();
      renderQuiz();
      return;
    }
    if (act === 'score-minus' || act === 'score-plus') {
      const max = q.maxScore || 5;
      let v = s.scoreDraft[q.id] != null ? s.scoreDraft[q.id] : max;
      v += (act === 'score-plus' ? 0.5 : -0.5);
      v = Math.max(0, Math.min(max, Math.round(v * 2) / 2));
      s.scoreDraft[q.id] = v;
      save();
      renderQuiz();
      return;
    }
    if (act === 'submit-essay') {
      const ta = $('essayInput');
      if (ta) s.draftEssay[q.id] = ta.value;
      submitEssay(q, s.scoreDraft[q.id] != null ? s.scoreDraft[q.id] : (q.maxScore || 5));
      return;
    }
    if (act === 'prev') {
      if (s.idx > 0) { s.idx--; s.qStart = Date.now(); s.revealed = false; save(); renderQuiz(); }
      return;
    }
    if (act === 'next' || act === 'skip') {
      if (act === 'skip' && !confirm('跳过这一题？')) return;
      s.idx++;
      s.qStart = Date.now();
      s.revealed = false;
      save();
      if (s.idx >= s.ids.length) renderSummary(); else renderQuiz();
      return;
    }
    if (act === 'sheet') { openSheet(); return; }
    if (act === 'jump') {
      s.idx = Number(b.getAttribute('data-i'));
      s.qStart = Date.now();
      s.revealed = false;
      closeModal();
      save();
      renderQuiz();
      return;
    }
    if (act === 'retry-wrong') {
      const bankId = s.bankId;
      db.session = null;
      startSession(bankId, 'wrong');
      return;
    }
  });

  // 大题输入实时保存，重渲染不丢
  document.addEventListener('focusin', function (e) {
    if (e.target && e.target.id === 'recordPaperSearch') renderRecordPaperResults(e.target.value);
  });

  document.addEventListener('input', function (e) {
    if (e.target && e.target.id === 'essayInput' && db.session) {
      const q = db.banks[db.session.bankId].questions.find((x) => x.id === db.session.ids[db.session.idx]);
      if (q) { db.session.draftEssay[q.id] = e.target.value; }
    }
    if (e.target && e.target.id === 'fileSearch') {
      fileQuery = e.target.value || '';
      renderFiles();
      const box = $('fileSearch');
      if (box) { box.focus(); try { box.setSelectionRange(box.value.length, box.value.length); } catch (err) {} }
    }
    if (e.target && e.target.id === 'recordSearch') {
      recordQuery = e.target.value || '';
      renderRecords();
      const box = $('recordSearch');
      if (box) { box.focus(); try { box.setSelectionRange(box.value.length, box.value.length); } catch (err) {} }
    }
    if (e.target && e.target.id === 'recordPaperSearch') {
      const hidden = $('recordPaper');
      if (hidden && e.target.value !== (hidden.getAttribute('data-name') || '')) hidden.value = '';
      renderRecordPaperResults(e.target.value);
    }
    if (e.target && e.target.id === 'vmNote') {
      saveViewerMarks();
    }
  });

  document.addEventListener('change', function (e) {
    const el = e.target;
    if (!el) return;
    if (el.id === 'catAll') {
      Array.prototype.forEach.call(document.querySelectorAll('.cat-check'), (x) => { x.checked = !!el.checked; });
      updateCategorySelection();
      return;
    }
    if (el.classList && el.classList.contains('cat-check')) updateCategorySelection();
  });

  // 文件选择
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target && e.target.id === 'newCatName') {
      e.preventDefault();
      createCategoryFromInput();
      return;
    }
    if (e.key === 'Enter' && e.target && ['authName', 'authPin', 'authInvite'].includes(e.target.id)) {
      e.preventDefault();
      submitAuth();
    }
  });
  const fileInput = $('fileDocx');
  if (fileInput) fileInput.addEventListener('change', function () {
    const f = this.files && this.files[0];
    this.value = '';
    if (f) importDocx(f);
  });

  const anyInput = $('fileAny');
  if (anyInput) anyInput.addEventListener('change', async function () {
    const files = Array.from(this.files || []);
    const target = replaceFileId;
    this.value = '';
    replaceFileId = null;
    if (!files.length) return;
    let raw = false;
    if (files.some(isImageUpload)) {
      const opt = await askUploadMode(files);
      if (!opt.ok) return;
      raw = !!opt.raw;
    }
    if (target) { uploadFile(files[0], target, undefined, false, raw && isImageUpload(files[0])); return; }
    let done = 0;
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (files.length > 1) toast('正在上传 ' + (i + 1) + ' / ' + files.length + '：' + f.name);
      const ok = await uploadFile(f, undefined, null, files.length > 1, raw && isImageUpload(f));
      if (ok) done++;
    }
    if (files.length > 1) {
      await syncFiles(true);
      if (tab === 'files') renderFiles();
      toast(done === files.length ? '已上传 ' + done + ' 个文件' : '上传完成 ' + done + ' / ' + files.length + '，失败的已提示');
    }
  });

  // 启动：完全本机，不需要服务器
  function initSync() {
    showTab('files');
    syncFiles(true);
    if (autoUpdateEnabled() && QB.hasNative() && window.Native.checkUpdate) setTimeout(() => checkUpdate(true), 2500);
  }

  async function boot() {
    try {
      if (QB.hasNative() && window.Native.ready) Native.ready();
    } catch (e) {}
    currentUser = { id: 'local', name: '本机', groupName: '本机资料' };
    authToken = '';
    QB.setToken('');
    LS_KEY = 'qb.local.v1';
    db = load(LS_KEY);
    document.body.classList.remove('auth-mode');
    const tabs = $('tabs');
    if (tabs) tabs.classList.remove('hidden');
    renderSideUser(currentUser);
    await hydrateLocalFiles();
    showTab('files');
    setTimeout(maybeOpenSharedImport, 500);
    if (autoUpdateEnabled() && QB.hasNative() && window.Native.checkUpdate) setTimeout(() => checkUpdate(true), 2500);
  }

  boot();
})();

