/* ============================================================
   SM64 Co-op DX Mods — 应用逻辑
   数据保存在 Supabase 数据库，所有人共享同一份
   ============================================================ */
(() => {
  'use strict';

  /* ---------- Supabase 配置 ---------- */
  const SB = {
    url: 'https://mkjhdpygjcfqoxufepdx.supabase.co',
    key: 'sb_publishable_MMxg6As9u3qr6lTpNP-snA_jjjMV6Ng',
  };
  function sbHeaders(extra = {}) {
    return {
      'apikey': SB.key,
      'Authorization': 'Bearer ' + SB.key,
      'Content-Type': 'application/json',
      ...extra,
    };
  }
  async function sbRequest(path, opts = {}) {
    const res = await fetch(SB.url + '/rest/v1/' + path, {
      method: opts.method || 'GET',
      headers: sbHeaders(opts.headers || {}),
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    if (!res.ok) {
      let msg = res.statusText;
      try { const j = await res.json(); msg = j.message || j.hint || j.details || msg; } catch (e) {}
      throw new Error('数据库请求失败(' + res.status + '): ' + msg);
    }
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }
  const REP = { 'Prefer': 'return=representation' };
  const dbFetchAll = table => sbRequest(table + '?select=*');
  const dbInsert = (table, row) => sbRequest(table, { method: 'POST', body: row, headers: REP });
  const dbUpdate = (table, id, patch) => sbRequest(table + '?id=eq.' + encodeURIComponent(id), { method: 'PATCH', body: patch, headers: REP });
  const dbDelete = (table, id) => sbRequest(table + '?id=eq.' + encodeURIComponent(id), { method: 'DELETE', headers: REP });
  const dbDeleteWhere = (table, col, val) => sbRequest(table + '?' + col + '=eq.' + encodeURIComponent(val), { method: 'DELETE', headers: REP });

  /* ---------- 行 <-> 对象 映射 ---------- */
  function rowToUser(r) {
    return {
      id: r.id, name: r.name, email: r.email || '', passwordHash: r.password_hash || '',
      avatar: r.avatar || defaultAvatar(r.name), region: r.region || '', status: r.status || '',
      following: r.following || [], isOfficial: !!r.is_official, createdAt: r.created_at || Date.now(),
    };
  }
  function userToRow(u) {
    return {
      id: u.id, name: u.name, email: u.email || '', password_hash: u.passwordHash || '',
      avatar: u.avatar || '', region: u.region || '', status: u.status || '',
      following: u.following || [], is_official: !!u.isOfficial, created_at: u.createdAt || Date.now(),
    };
  }
  function rowToMod(r) {
    return {
      id: r.id, category: r.category, title: r.title, version: r.version || '',
      download: r.download || '', cover: r.cover || '', tags: r.tags || [], desc: r.description || '',
      authorId: r.author_id, authorName: r.author_name, authorAvatar: r.author_avatar || '',
      downloads: r.downloads || 0, likes: r.likes || 0, likedBy: r.liked_by || [],
      createdAt: r.created_at || Date.now(), updatedAt: r.updated_at || 0,
    };
  }
  function modToRow(m) {
    return {
      id: m.id, category: m.category, title: m.title, version: m.version || '',
      download: m.download || '', cover: m.cover || '', tags: m.tags || [], description: m.desc || '',
      author_id: m.authorId, author_name: m.authorName, author_avatar: m.authorAvatar || '',
      downloads: m.downloads || 0, likes: m.likes || 0, liked_by: m.likedBy || [],
      created_at: m.createdAt || Date.now(), updated_at: m.updatedAt || 0,
    };
  }
  function rowToNotif(n) {
    return {
      id: n.id, toUserId: n.to_user_id, fromUserId: n.from_user_id,
      fromName: n.from_name, fromAvatar: n.from_avatar || '', modId: n.mod_id, modTitle: n.mod_title,
      read: !!n.is_read, createdAt: n.created_at || Date.now(),
    };
  }
  function notifToRow(n) {
    return {
      id: n.id, to_user_id: n.toUserId, from_user_id: n.fromUserId,
      from_name: n.fromName, from_avatar: n.fromAvatar || '', mod_id: n.modId, mod_title: n.modTitle,
      is_read: !!n.read, created_at: n.createdAt || Date.now(),
    };
  }

  /* ---------- 常量 ---------- */
  const CATEGORIES = [
    { id: 'mod',     name: 'Mod',       icon: '🎮', color: '#4d9dff', desc: '综合类模组，涵盖各种玩法与 tweak',      bg: 'linear-gradient(135deg,#1e5aa8,#0e2a52)' },
    { id: 'lua',     name: 'Lua 模组',  icon: '🌙', color: '#a77bff', desc: '基于 Lua 脚本与 API 的创意模组',        bg: 'linear-gradient(135deg,#5b3fa8,#2a1c52)' },
    { id: 'romhack', name: 'Romhack',   icon: '🗺️', color: '#3fd39b', desc: '关卡、流程与地图改版作品',            bg: 'linear-gradient(135deg,#1e8a63,#0e3a2a)' },
    { id: 'game',    name: 'Game 模组', icon: '🎲', color: '#ff9f45', desc: '改变游戏机制与规则的模组',            bg: 'linear-gradient(135deg,#a85c1e,#522e0e)' },
    { id: 'cs',      name: 'CS 模组',   icon: '⚔️', color: '#ff5b6e', desc: '角色、服装与外观自定义模组',          bg: 'linear-gradient(135deg,#a82533,#521218)' },
    { id: 'action',  name: '动作集模组', icon: '🤸', color: '#48d6e8', desc: '动作、动画与招式合集',              bg: 'linear-gradient(135deg,#1e8a9c,#0e3a52)' },
    { id: 'flood',   name: 'Flood',     icon: '🌊', color: '#63e6be', desc: 'Flood 类模组与地图',                bg: 'linear-gradient(135deg,#1e8a76,#0e3a35)' },
  ];

  const KEYS = { session: 'sm64mods_session' };

  const OFFICIAL_USER = {
    id: 'official-dedogbroxx', name: 'DEDogBroXX', email: '', passwordHash: '',
    region: '中国', status: 'Romhack 移植作者', following: [], isOfficial: true,
    createdAt: Date.now() - 1000*60*60*24*365,
  };
  const GH = 'https://github.com/DEDogBroXX/';
  const DAY = 86400000;
  const OFFICIAL_MODS = [
    { id: 'of-puzzlebox', category: 'romhack', title: 'Puzzlebox 64', version: 'v1.0', download: GH+'Puzzlebox-64', tags: ['解谜','关卡','移植'], desc: '中国改版作者 Bramblewood 利用物理与化学知识设计的关卡，需要深入思考才能通关。zmzmka 修复了 EEP 命名，并将暂停传送改为主地图。由 DogBro 移植到 sm64coopdx。', createdAt: Date.now()-DAY*2 },
    { id: 'of-normal', category: 'romhack', title: 'A Normal ROM Hack', version: 'v1.0', download: GH+'SM64CoopDX_Mod-A-NORMAL-ROM-HACK', tags: ['关卡','移植'], desc: 'Torbi 制作的常规 ROM Hack，包含森林地图模型（B3313）、SMW 城堡音乐重制、Do the Mario 重混、Koopa 主题金属混音等内容。由 DogBro 移植。', createdAt: Date.now()-DAY*3 },
    { id: 'of-cup', category: 'romhack', title: 'C-up Boost Challenge', version: 'Demo', download: GH+'SM64CoopDX_Mod-C-up-Boost-Challenge', tags: ['挑战','练习','Demo'], desc: '适合新手练习 C-up boost（仰视镜头加速）的改版，目前处于体验版状态。由 DogBro 移植到 sm64coopdx。', createdAt: Date.now()-DAY*4 },
    { id: 'of-china', category: 'romhack', title: "Mario's Trip in China（马里奥中国行）", version: 'v1.0', download: GH+'SM64CoopDX_Mod-Marios-Trip-in-China', tags: ['中国','关卡','移植'], desc: '第二部中国 SM64 改版，作者 LiuZijun 和 Mario104。你将游历中国各地，欣赏美景与灿烂文化，无需花费时间和金钱。由 DogBro 移植。', createdAt: Date.now()-DAY*5 },
    { id: 'of-mariosturn', category: 'romhack', title: "Now It's Mario's Turn", version: 'v1.0', download: GH+'SM64CoopDX_Mod-Now-Its-Marios-Turn', tags: ['Kaizo','关卡','135星'], desc: '马里奥被迫重玩路易吉和耀西早期关卡的 kaizo-lite 合集，共 135 星。这部被搁置的老改版在关卡编辑大师 LinCrash 的帮助下逐渐复苏。', createdAt: Date.now()-DAY*6 },
    { id: 'of-slask', category: 'romhack', title: "Slask's Adventure Demo 1.7.1", version: '1.7.1', download: GH+'SM64CoopDX_Mod-Slasks-Adventure-Demo-1.7.1', tags: ['中国','关卡','Demo'], desc: '史上第一部中国 Super Mario 64 改版！许多关卡以中国文化为主题。由 DogBro 移植到 sm64coopdx。', createdAt: Date.now()-DAY*7 },
    { id: 'of-memphis', category: 'romhack', title: 'SM74EE Memphis Remix', version: 'v1.0', download: GH+'SM64CoopDX_Mod-SM74EE-Memphis-Remix', tags: ['高难度','SM74EE','移植'], desc: '基于 Lugmillord 的 Super Mario 74: Extreme Edition 二次改版，后期难度极高，几乎不是人类能打——而且不只是后期不可行。由 DogBro 移植。', createdAt: Date.now()-DAY*8 },
    { id: 'of-starroad', category: 'romhack', title: 'Star Road Masters Challenge', version: 'Demo', download: GH+'SM64CoopDX_Mod-Star_Road_Masters_Challenge', tags: ['Star Road','挑战','Demo'], desc: '以《Super Mario Star Road》为基础创意改编的 ROM hack，风格类似《SM64 Masters Challenge》，加入更多创新平台跳跃设计和剧情元素。目前为 2020 年末旧 Demo 版本。', createdAt: Date.now()-DAY*9 },
    { id: 'of-releasio', category: 'romhack', title: 'Super Releasio 64', version: 'v1.0', download: GH+'SM64CoopDX_Mod-Super-Releasio-64', tags: ['Toad','硬核','移植'], desc: 'Kaze 打造的改版，玩家操控 Toad，在由 Toad 构成的关卡中聆听 Toad 之歌。Toad 的许多动作会瞬间获得极高速度。由 DogBro 移植。', createdAt: Date.now()-DAY*10 },
    { id: 'of-cs-toad', category: 'cs', title: 'CS Astronaut Toad（宇航员奇诺比奥）', version: 'v1.0', download: GH+'SM64CoopDX-Mod-CS_Astronaut_Toad', tags: ['CS','角色','Toad'], desc: '为 sm64coopdx 制作的 CS 模组，宇航员造型的 Toad 角色。', createdAt: Date.now()-DAY*1 },
  ];

  /* ---------- 状态 ---------- */
  let users = [];
  let mods = [];
  let notifications = [];
  let currentUser = null;
  let activeCategory = 'all';
  let searchQuery = '';
  let sortBy = 'newest';
  let pendingAvatar = null;
  let profileAvatar = null;
  let editingModId = null;
  let viewingUserId = null;
  let loading = true;
  let offline = false;

  /* ---------- DOM 工具 ---------- */
  const $  = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  function escapeHtml(str) {
    return String(str ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 9); }
  function getCat(id) { return CATEGORIES.find(c => c.id === id) || CATEGORIES[0]; }
  function getUser(id) { return users.find(u => u.id === id) || null; }
  function formatDate(ts) {
    const diff = Date.now() - ts;
    const min = 60000, hour = 3600000, day = 86400000;
    if (diff < min) return '刚刚';
    if (diff < hour) return Math.floor(diff / min) + ' 分钟前';
    if (diff < day) return Math.floor(diff / hour) + ' 小时前';
    if (diff < day * 30) return Math.floor(diff / day) + ' 天前';
    const d = new Date(ts);
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  }
  function formatNum(n) { return n >= 10000 ? (n/10000).toFixed(1) + 'w' : String(n); }
  function defaultAvatar(name) {
    const initial = escapeHtml((name || '?').trim().charAt(0).toUpperCase() || '?');
    const hue = [...(name||'?')].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},70%,55%)"/><stop offset="1" stop-color="hsl(${(hue+50)%360},70%,42%)"/></linearGradient></defs><rect width="100" height="100" fill="url(#g)"/><text x="50" y="50" dy=".35em" text-anchor="middle" font-family="Arial" font-size="46" font-weight="bold" fill="#fff">${initial}</text></svg>`;
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
  }

  /* ---------- 数据加载 ---------- */
  async function loadData() {
    try {
      const [uRows, mRows, nRows] = await Promise.all([
        dbFetchAll('users'), dbFetchAll('mods'), dbFetchAll('notifications'),
      ]);
      users = (uRows || []).map(rowToUser);
      mods = (mRows || []).map(rowToMod);
      notifications = (nRows || []).map(rowToNotif);
      offline = false;
    } catch (e) {
      console.error('加载数据失败', e);
      users = []; mods = []; notifications = [];
      offline = true;
    }
    const sid = localStorage.getItem(KEYS.session);
    currentUser = sid ? users.find(u => u.id === sid) || null : null;
    await ensureOfficial();
  }

  async function ensureOfficial() {
    if (offline) return;
    let inserted = false;
    try {
      if (!users.find(u => u.id === OFFICIAL_USER.id)) {
        const u = { ...OFFICIAL_USER, avatar: defaultAvatar('DEDogBroXX') };
        await dbInsert('users', userToRow(u));
        users.push(u);
        inserted = true;
      }
      for (const m of OFFICIAL_MODS) {
        if (!mods.find(x => x.id === m.id)) {
          const mod = { ...m, authorId: OFFICIAL_USER.id, authorName: OFFICIAL_USER.name, authorAvatar: defaultAvatar('DEDogBroXX'), downloads: 0, likes: 0, likedBy: [] };
          try { await dbInsert('mods', modToRow(mod)); mods.push(mod); inserted = true; } catch (e) { /* 并发重复，忽略 */ }
        }
      }
    } catch (e) { console.warn('官方数据初始化失败', e); }
    if (inserted) {
      try {
        mods = (await dbFetchAll('mods')).map(rowToMod);
        users = (await dbFetchAll('users')).map(rowToUser);
      } catch (e) {}
    }
  }

  function saveSession() {
    if (currentUser) localStorage.setItem(KEYS.session, currentUser.id);
    else localStorage.removeItem(KEYS.session);
  }

  /* ---------- 密码哈希 ---------- */
  function fallbackHash(str) {
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
  }
  async function hashPassword(pw) {
    const salted = 'sm64mods::' + pw;
    if (window.crypto && crypto.subtle) {
      try {
        const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salted));
        return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
      } catch (e) {}
    }
    return fallbackHash(salted);
  }

  function isQQEmail(email) { return /^[A-Za-z0-9._%+-]+@qq\.com$/i.test(email.trim()); }

  function resizeImage(file, size, cb) {
    if (!file) return cb(null);
    if (!file.type.startsWith('image/')) return cb(null);
    const reader = new FileReader();
    reader.onload = e => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        const s = Math.min(img.width, img.height);
        const sx = (img.width - s) / 2, sy = (img.height - s) / 2;
        canvas.width = canvas.height = size;
        ctx.drawImage(img, sx, sy, s, s, 0, 0, size, size);
        cb(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => cb(null);
      img.src = e.target.result;
    };
    reader.onerror = () => cb(null);
    reader.readAsDataURL(file);
  }

  /* ---------- 弹窗与提示 ---------- */
  function openModal(id) { $('#' + id).hidden = false; document.body.style.overflow = 'hidden'; }
  function closeModal(id) {
    $('#' + id).hidden = true;
    if ($$('.modal').every(m => m.hidden)) { document.body.style.overflow = ''; $('#notifPanel').hidden = true; }
  }
  function closeAllModals() {
    $$('.modal').forEach(m => m.hidden = true);
    $('#notifPanel').hidden = true;
    document.body.style.overflow = '';
  }
  let toastTimer;
  function toast(msg, isError = false) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.toggle('error', isError);
    el.hidden = false;
    requestAnimationFrame(() => el.classList.add('show'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.hidden = true, 250); }, 2600);
  }
  function requireLogin() {
    if (currentUser) return true;
    closeAllModals();
    openModal('authModal');
    switchAuthTab('login');
    toast('请先登录后再操作', true);
    return false;
  }

  /* ---------- 通知 ---------- */
  function unreadCount() {
    if (!currentUser) return 0;
    return notifications.filter(n => n.toUserId === currentUser.id && !n.read).length;
  }
  async function pushNotificationsForFollowers(mod) {
    // 实时读取最新关注关系：关注者和发布者可能在不同设备，内存数据可能过期
    let latestUsers = users;
    try { latestUsers = (await dbFetchAll('users')).map(rowToUser); users = latestUsers; } catch (e) {}
    const list = [];
    latestUsers.forEach(u => {
      if ((u.following || []).includes(currentUser.id) && u.id !== currentUser.id) {
        list.push({
          id: uid(), toUserId: u.id, fromUserId: currentUser.id,
          fromName: currentUser.name, fromAvatar: currentUser.avatar,
          modId: mod.id, modTitle: mod.title, read: false, createdAt: Date.now(),
        });
      }
    });
    if (!list.length) return;
    try {
      await sbRequest('notifications', { method: 'POST', body: list.map(notifToRow), headers: REP });
      list.forEach(n => notifications.unshift(n));
    } catch (e) { console.warn('通知推送失败', e); }
  }
  function renderBell() {
    const bell = $('#bellBtn');
    const badge = $('#bellBadge');
    if (!currentUser) { bell.hidden = true; return; }
    bell.hidden = false;
    const n = unreadCount();
    badge.hidden = n === 0;
    badge.textContent = n > 99 ? '99+' : String(n);
  }
  function renderNotifPanel() {
    const list = notifications.filter(n => n.toUserId === currentUser.id).sort((a,b) => b.createdAt - a.createdAt);
    $('#notifList').innerHTML = list.length ? list.map(n => `
      <div class="notif-item ${n.read ? '' : 'unread'}" data-notif="${n.id}" data-mod="${n.modId}">
        <img src="${escapeHtml(n.fromAvatar || defaultAvatar(n.fromName))}" alt="">
        <div class="notif-body">
          <p><strong>${escapeHtml(n.fromName)}</strong> 发布了新模组 <strong>${escapeHtml(n.modTitle)}</strong></p>
          <span>${formatDate(n.createdAt)}</span>
        </div>
        ${n.read ? '' : '<span class="notif-dot"></span>'}
      </div>`).join('') : `<div class="notif-empty">🔕<p>暂无通知，去关注一些玩家吧</p></div>`;
  }
  async function markNotifRead(id) {
    const n = notifications.find(x => x.id === id);
    if (!n) return;
    n.read = true;
    try { await dbUpdate('notifications', id, { is_read: true }); } catch (e) {}
    renderBell();
    if (!$('#notifPanel').hidden) renderNotifPanel();
  }
  async function markAllNotifsRead() {
    if (!currentUser) return;
    const mine = notifications.filter(n => n.toUserId === currentUser.id);
    mine.forEach(n => n.read = true);
    try { await Promise.all(mine.map(n => dbUpdate('notifications', n.id, { is_read: true }))); } catch (e) {}
    renderBell(); renderNotifPanel();
  }

  /* ---------- 认证 ---------- */
  function switchAuthTab(tab) {
    $$('.auth-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === tab));
    $('#loginForm').hidden = tab !== 'login';
    $('#registerForm').hidden = tab !== 'register';
    $('#loginError').hidden = true;
    $('#registerError').hidden = true;
  }
  function showError(id, msg) { const el = $(id); el.textContent = msg; el.hidden = false; }

  async function handleRegister(e) {
    e.preventDefault();
    const name = $('#regName').value.trim();
    const email = $('#regEmail').value.trim();
    const pw = $('#regPassword').value;
    const confirm = $('#regConfirm').value;
    $('#registerError').hidden = true;

    if (!name) return showError('#registerError', '请输入昵称');
    if (!isQQEmail(email)) return showError('#registerError', '请使用有效的 QQ 邮箱（如 123456@qq.com）');
    if (users.some(u => u.email.toLowerCase() === email.toLowerCase())) return showError('#registerError', '该邮箱已注册，请直接登录');
    if (pw.length < 6) return showError('#registerError', '密码至少需要 6 位');
    if (pw !== confirm) return showError('#registerError', '两次输入的密码不一致');

    const user = {
      id: uid(), name, email,
      passwordHash: await hashPassword(pw),
      avatar: pendingAvatar || defaultAvatar(name),
      region: '', status: '这位玩家很低调～', following: [],
      isOfficial: false, createdAt: Date.now(),
    };
    try {
      await dbInsert('users', userToRow(user));
    } catch (err) {
      return showError('#registerError', '注册失败：' + err.message);
    }
    users.push(user);
    currentUser = user;
    saveSession();
    pendingAvatar = null;
    $('#regAvatar').value = '';
    $('#regAvatarPreview').src = '';
    $('#regAvatarPreview').classList.remove('has-avatar');
    $('#registerForm').reset();
    closeAllModals();
    renderAll();
    toast('注册成功，欢迎 ' + name + '！');
  }

  async function handleLogin(e) {
    e.preventDefault();
    const email = $('#loginEmail').value.trim();
    const pw = $('#loginPassword').value;
    $('#loginError').hidden = true;
    const user = users.find(u => u.email.toLowerCase() === email.toLowerCase());
    if (!user) return showError('#loginError', '账号不存在，请先注册');
    if (user.passwordHash !== await hashPassword(pw)) return showError('#loginError', '密码错误，请重试');
    currentUser = user;
    saveSession();
    $('#loginForm').reset();
    closeAllModals();
    renderAll();
    toast('欢迎回来，' + user.name + '！');
  }

  function handleLogout() {
    currentUser = null;
    saveSession();
    renderAll();
    $('#userDropdown').hidden = true;
    $('#notifPanel').hidden = true;
    toast('已退出登录');
  }

  async function handleDeleteAccount() {
    if (!currentUser) return;
    if (!confirm(`确定注销账号「${currentUser.name}」吗？\n你的所有模组、关注和数据都会被删除，无法恢复。`)) return;
    const id = currentUser.id;
    try {
      await Promise.all([
        dbDelete('users', id),
        dbDeleteWhere('mods', 'author_id', id),
        dbDeleteWhere('notifications', 'to_user_id', id),
        dbDeleteWhere('notifications', 'from_user_id', id),
      ]);
      const affected = users.filter(u => (u.following || []).includes(id));
      for (const u of affected) {
        const nf = (u.following || []).filter(x => x !== id);
        try { await dbUpdate('users', u.id, { following: nf }); } catch (e) {}
        u.following = nf;
      }
    } catch (e) {
      toast('注销失败，请重试：' + e.message, true);
      return;
    }
    mods = mods.filter(m => m.authorId !== id);
    notifications = notifications.filter(n => n.toUserId !== id && n.fromUserId !== id);
    users = users.filter(u => u.id !== id);
    currentUser = null;
    saveSession();
    closeAllModals();
    renderAll();
    toast('账号已注销');
  }

  /* ---------- 关注 ---------- */
  function isFollowing(userId) { return !!(currentUser && (currentUser.following || []).includes(userId)); }
  async function toggleFollow(userId) {
    if (!requireLogin()) return;
    if (userId === currentUser.id) return;
    currentUser.following = currentUser.following || [];
    const i = currentUser.following.indexOf(userId);
    let msg;
    if (i > -1) { currentUser.following.splice(i, 1); msg = '已取消关注'; }
    else { currentUser.following.push(userId); msg = '关注成功，TA 发新模组时会通知你'; }
    try {
      await dbUpdate('users', currentUser.id, { following: currentUser.following });
    } catch (e) { toast('操作失败，请重试', true); return; }
    if (viewingUserId === userId) renderUserProfile();
    toast(msg);
  }

  /* ---------- 渲染 ---------- */
  function renderCategories() {
    const counts = {};
    mods.forEach(m => counts[m.category] = (counts[m.category] || 0) + 1);
    const allTab = `<button class="cat-tab ${activeCategory === 'all' ? 'active' : ''}" data-cat="all" style="--cat-color:var(--star)" role="tab">🌟 全部 <span class="cat-count">${mods.length}</span></button>`;
    const tabs = CATEGORIES.map(c =>
      `<button class="cat-tab ${activeCategory === c.id ? 'active' : ''}" data-cat="${c.id}" style="--cat-color:${c.color}" role="tab"><span class="cat-icon">${c.icon}</span>${c.name}<span class="cat-count">${counts[c.id] || 0}</span></button>`
    ).join('');
    $('#categoryTabs').innerHTML = allTab + tabs;
    $('#categoryCards').innerHTML = CATEGORIES.map(c =>
      `<div class="category-card" data-cat="${c.id}" style="--cat-color:${c.color}">
        <div class="cc-icon">${c.icon}</div>
        <h3>${c.name}</h3>
        <p>${c.desc}</p>
        <span class="cc-count">${counts[c.id] || 0} 个模组 →</span>
      </div>`
    ).join('');
  }

  function getFilteredMods() {
    let list = mods.filter(m => {
      const catOk = activeCategory === 'all' || m.category === activeCategory;
      const q = searchQuery.trim().toLowerCase();
      const searchOk = !q || `${m.title} ${m.desc} ${(m.tags||[]).join(' ')} ${m.authorName}`.toLowerCase().includes(q);
      return catOk && searchOk;
    });
    list.sort((a, b) => {
      if (sortBy === 'popular') return (b.downloads||0) - (a.downloads||0);
      if (sortBy === 'liked') return (b.likes||0) - (a.likes||0);
      if (sortBy === 'name') return a.title.localeCompare(b.title, 'zh');
      return b.createdAt - a.createdAt;
    });
    return list;
  }

  function coverHTML(m) {
    if (m.cover) return `<img src="${escapeHtml(m.cover)}" alt="" onerror="this.style.display='none'"><div class="mod-cover-emoji">${getCat(m.category).icon}</div>`;
    return `<div class="mod-cover-emoji">${getCat(m.category).icon}</div>`;
  }
  function modCardHTML(m) {
    const cat = getCat(m.category);
    const tags = (m.tags || []).slice(0, 3).map(t => `<span class="mod-tag">#${escapeHtml(t)}</span>`).join('');
    return `<article class="mod-card" data-id="${m.id}" style="--cat-color:${cat.color}" tabindex="0">
      <div class="mod-cover" style="--cover-bg:${cat.bg}">${coverHTML(m)}
        <span class="mod-badge">${cat.icon} ${cat.name}</span>
        ${m.version ? `<span class="mod-version">${escapeHtml(m.version)}</span>` : ''}
      </div>
      <div class="mod-body">
        <div class="mod-title">${escapeHtml(m.title)}</div>
        <div class="mod-desc">${escapeHtml(m.desc)}</div>
        <div class="mod-tags">${tags}</div>
        <div class="mod-meta">
          <span class="mod-author" data-user="${m.authorId}" title="查看资料" style="cursor:pointer"><img src="${escapeHtml(m.authorAvatar || defaultAvatar(m.authorName))}" alt=""><span>${escapeHtml(m.authorName)}</span></span>
          <div class="mod-stats"><span>⬇ ${formatNum(m.downloads||0)}</span><span>❤️ ${formatNum(m.likes||0)}</span></div>
        </div>
      </div>
    </article>`;
  }
  function renderMods() {
    const grid = $('#modGrid');
    if (loading) { grid.innerHTML = '<div class="loading-state">🔄 正在加载社区模组…</div>'; $('#emptyState').hidden = true; return; }
    const list = getFilteredMods();
    if (list.length === 0) {
      grid.innerHTML = '';
      $('#emptyState').hidden = false;
      $('#emptyText').textContent = offline
        ? '无法连接数据库，请检查网络后刷新:('
        : (mods.length === 0 ? '当前没人发mod在网站:(' : (searchQuery ? `没有找到与“${searchQuery}”相关的模组。` : '这个分类还没有模组，来发布第一个吧！'));
    } else {
      grid.innerHTML = list.map(modCardHTML).join('');
      $('#emptyState').hidden = true;
    }
    $('#statMods').textContent = mods.length;
    $('#statUsers').textContent = users.filter(u => !u.isOfficial).length;
  }
  function renderUserArea() {
    if (currentUser) {
      $('#authArea').hidden = true;
      $('#userArea').hidden = false;
      $('#userAvatarSmall').src = currentUser.avatar || defaultAvatar(currentUser.name);
      $('#userNameSmall').textContent = currentUser.name;
    } else {
      $('#authArea').hidden = false;
      $('#userArea').hidden = true;
    }
  }
  function renderAll() {
    renderCategories();
    renderMods();
    renderUserArea();
    renderBell();
    if (!$('#notifPanel').hidden) renderNotifPanel();
  }

  /* ---------- 发布 / 编辑模组 ---------- */
  function openPublish(mod = null) {
    if (!requireLogin()) return;
    closeAllModals();
    editingModId = mod ? mod.id : null;
    const form = $('#publishForm');
    form.reset();
    $('#publishError').hidden = true;
    $('#pubDescCount').textContent = '0';
    const select = $('#pubCategory');
    if (!select.options.length || select.options.length !== CATEGORIES.length + 1) {
      select.innerHTML = '<option value="">请选择分类</option>' + CATEGORIES.map(c => `<option value="${c.id}">${c.icon} ${c.name}</option>`).join('');
    }
    if (mod) {
      $('.modal-head h2').textContent = '编辑模组';
      $('.modal-head p').textContent = '修改你的模组信息';
      $('#pubCategory').value = mod.category;
      $('#pubVersion').value = mod.version || '';
      $('#pubTitle').value = mod.title;
      $('#pubDesc').value = mod.desc;
      $('#pubDescCount').textContent = mod.desc.length;
      $('#pubDownload').value = mod.download || '';
      $('#pubCover').value = mod.cover || '';
      $('#pubTags').value = (mod.tags || []).join(', ');
      form.querySelector('button[type=submit]').textContent = '保存修改';
    } else {
      $('.modal-head h2').textContent = '发布模组';
      $('.modal-head p').textContent = '分享你的作品给社区';
      form.querySelector('button[type=submit]').textContent = '发布模组';
    }
    openModal('publishModal');
  }

  async function handlePublish(e) {
    e.preventDefault();
    if (!currentUser) return;
    const category = $('#pubCategory').value;
    const title = $('#pubTitle').value.trim();
    const desc = $('#pubDesc').value.trim();
    const download = $('#pubDownload').value.trim();
    const cover = $('#pubCover').value.trim();
    const tags = $('#pubTags').value.split(/[,，]/).map(t => t.trim()).filter(Boolean).slice(0, 6);
    $('#publishError').hidden = true;

    if (!category) return showError('#publishError', '请选择模组分类');
    if (!title) return showError('#publishError', '请输入模组名称');
    if (!desc) return showError('#publishError', '请输入模组简介');
    if (download && !/^https?:\/\//i.test(download)) return showError('#publishError', '下载链接需以 http:// 或 https:// 开头');
    if (cover && !/^https?:\/\//i.test(cover)) return showError('#publishError', '封面链接需以 http:// 或 https:// 开头');

    const version = $('#pubVersion').value.trim();
    if (editingModId) {
      const mod = mods.find(m => m.id === editingModId);
      if (mod && mod.authorId === currentUser.id) {
        const patch = { category, title, description: desc, download, cover, tags, version, updated_at: Date.now() };
        try { await dbUpdate('mods', mod.id, patch); }
        catch (err) { return showError('#publishError', '保存失败：' + err.message); }
        Object.assign(mod, { category, title, desc, download, cover, tags, version, updatedAt: Date.now() });
        toast('模组已更新');
      }
    } else {
      const newMod = {
        id: uid(), category, title, desc, download, cover, tags, version,
        authorId: currentUser.id, authorName: currentUser.name, authorAvatar: currentUser.avatar,
        downloads: 0, likes: 0, likedBy: [], createdAt: Date.now(),
      };
      try { await dbInsert('mods', modToRow(newMod)); }
      catch (err) { return showError('#publishError', '发布失败：' + err.message); }
      mods.unshift(newMod);
      await pushNotificationsForFollowers(newMod);
      toast('模组发布成功！已关注你的玩家会收到通知');
    }
    closeModal('publishModal');
    renderAll();
  }

  async function deleteMod(id) {
    const mod = mods.find(m => m.id === id);
    if (!mod || !currentUser || mod.authorId !== currentUser.id) return;
    if (!confirm(`确定要删除「${mod.title}」吗？此操作无法撤销。`)) return;
    try {
      await dbDelete('mods', id);
      await dbDeleteWhere('notifications', 'mod_id', id);
    } catch (e) { toast('删除失败，请重试', true); return; }
    mods = mods.filter(m => m.id !== id);
    notifications = notifications.filter(n => n.modId !== id);
    closeAllModals();
    renderAll();
    toast('模组已删除');
  }

  /* ---------- 详情 ---------- */
  function isLiked(mod) { return !!(currentUser && (mod.likedBy || []).includes(currentUser.id)); }
  function openDetail(id) {
    const m = mods.find(x => x.id === id);
    if (!m) return;
    const cat = getCat(m.category);
    const tags = (m.tags || []).map(t => `<span class="mod-tag">#${escapeHtml(t)}</span>`).join('');
    const liked = isLiked(m);
    $('#detailContent').innerHTML = `
      <div class="detail-cover" style="--cover-bg:${cat.bg}">${coverHTML(m)}</div>
      <div class="detail-header">
        <div>
          <h2>${escapeHtml(m.title)}</h2>
          <div class="detail-meta-line">
            <span class="detail-badge" style="--cat-color:${cat.color}">${cat.icon} ${cat.name}</span>
            ${m.version ? `<span>🏷️ ${escapeHtml(m.version)}</span>` : ''}
            <span>📅 ${formatDate(m.createdAt)}</span>
            <span>⬇️ ${formatNum(m.downloads||0)} 次下载</span>
            <span>❤️ ${formatNum(m.likes||0)} 点赞</span>
          </div>
        </div>
      </div>
      <div class="detail-author-box" data-user="${m.authorId}" style="cursor:pointer" title="查看作者资料">
        <img src="${escapeHtml(m.authorAvatar || defaultAvatar(m.authorName))}" alt="">
        <div><strong>${escapeHtml(m.authorName)}</strong><span>点击查看作者资料</span></div>
      </div>
      <div class="detail-section"><h3>📝 模组简介</h3><p>${escapeHtml(m.desc)}</p></div>
      ${tags ? `<div class="detail-section"><h3>🏷️ 标签</h3><div class="mod-tags">${tags}</div></div>` : ''}
      <div class="detail-actions">
        ${m.download ? `<a class="btn btn-primary" href="${escapeHtml(m.download)}" target="_blank" rel="noopener noreferrer" data-download="${m.id}">⬇️ 下载模组</a>` : `<span class="btn btn-ghost" style="cursor:default">暂无下载链接</span>`}
        <button class="btn btn-outline ${liked ? 'liked' : ''}" data-like="${m.id}" style="${liked ? 'border-color:var(--red);color:var(--red)' : ''}">${liked ? '❤️ 已点赞' : '🤍 点赞'}</button>
        ${currentUser && m.authorId === currentUser.id ? `<button class="btn btn-ghost" data-edit="${m.id}">✏️ 编辑</button><button class="btn btn-ghost" data-delete="${m.id}" style="color:var(--red)">🗑️ 删除</button>` : ''}
      </div>`;
    openModal('detailModal');
  }
  async function toggleLike(id) {
    if (!requireLogin()) return;
    const m = mods.find(x => x.id === id);
    if (!m) return;
    m.likedBy = m.likedBy || [];
    const i = m.likedBy.indexOf(currentUser.id);
    let likedBy, likes;
    if (i > -1) { likedBy = m.likedBy.filter(x => x !== currentUser.id); likes = Math.max(0, (m.likes||1) - 1); }
    else { likedBy = [...m.likedBy, currentUser.id]; likes = (m.likes||0) + 1; }
    try { await dbUpdate('mods', id, { liked_by: likedBy, likes }); }
    catch (e) { toast('操作失败，请重试', true); return; }
    m.likedBy = likedBy; m.likes = likes;
    renderAll(); openDetail(id);
  }
  async function countDownload(id) {
    const m = mods.find(x => x.id === id);
    if (!m) return;
    const d = (m.downloads||0) + 1;
    try { await dbUpdate('mods', id, { downloads: d }); m.downloads = d; renderAll(); } catch (e) {}
  }

  /* ---------- 用户资料 ---------- */
  function openUserProfile(userId) {
    const u = getUser(userId);
    if (!u) return toast('用户不存在', true);
    viewingUserId = userId;
    renderUserProfile();
    openModal('userModal');
  }
  function renderUserProfile() {
    const u = getUser(viewingUserId);
    if (!u) return;
    const theirMods = mods.filter(m => m.authorId === u.id).sort((a,b) => b.createdAt - a.createdAt);
    const followers = users.filter(x => (x.following || []).includes(u.id)).length;
    const followingCount = (u.following || []).length;
    const self = currentUser && u.id === currentUser.id;
    const btn = self
      ? `<button class="btn btn-ghost" disabled>这是你自己</button>`
      : `<button class="btn ${isFollowing(u.id) ? 'btn-outline' : 'btn-primary'}" data-follow="${u.id}">${isFollowing(u.id) ? '✓ 已关注' : '＋ 关注'}</button>`;
    $('#userContent').innerHTML = `
      <div class="profile-header">
        <img class="profile-avatar" src="${escapeHtml(u.avatar || defaultAvatar(u.name))}" alt="头像">
        <div class="profile-info">
          <h2>${escapeHtml(u.name)}</h2>
          <p>📍 ${escapeHtml(u.region || '未填写地区')} · ${escapeHtml(u.status || '暂无状态')}</p>
        </div>
      </div>
      <div class="user-stats-line">
        <span><strong>${theirMods.length}</strong> 模组</span>
        <span><strong>${followers}</strong> 粉丝</span>
        <span><strong>${followingCount}</strong> 关注中</span>
      </div>
      <div style="text-align:center;margin:18px 0">${btn}</div>
      <h3 class="profile-subtitle">📦 TA 发布的模组（${theirMods.length}）</h3>
      <div class="profile-mod-list">
        ${theirMods.length ? theirMods.map(m => {
          const cat = getCat(m.category);
          return `<div class="profile-mod-item" data-user-mod="${m.id}" style="cursor:pointer">
            ${m.cover ? `<img src="${escapeHtml(m.cover)}" alt="">` : `<div class="pi-emoji">${cat.icon}</div>`}
            <div class="pi-main"><strong>${escapeHtml(m.title)}</strong><span>${cat.name} · ${formatDate(m.createdAt)}</span></div>
          </div>`;
        }).join('') : '<p style="color:var(--muted);text-align:center;padding:16px">TA 还没有发布模组</p>'}
      </div>`;
  }

  /* ---------- 个人中心 ---------- */
  function openProfile() {
    if (!requireLogin()) return;
    renderProfile();
    openModal('profileModal');
  }
  function renderProfile(editMode = false, focusField = null) {
    if (!currentUser) return;
    const myMods = mods.filter(m => m.authorId === currentUser.id).sort((a,b) => b.createdAt - a.createdAt);
    const joinDate = new Date(currentUser.createdAt).toLocaleDateString('zh-CN');
    const followers = users.filter(u => (u.following || []).includes(currentUser.id)).length;
    const listHTML = myMods.length ? myMods.map(m => {
      const cat = getCat(m.category);
      return `<div class="profile-mod-item">
        ${m.cover ? `<img src="${escapeHtml(m.cover)}" alt="">` : `<div class="pi-emoji">${cat.icon}</div>`}
        <div class="pi-main"><strong>${escapeHtml(m.title)}</strong><span>${cat.name} · ⬇ ${formatNum(m.downloads||0)} · ${formatDate(m.createdAt)}</span></div>
        <button class="icon-btn" data-profile-detail="${m.id}">查看</button>
        <button class="icon-btn" data-profile-edit="${m.id}">编辑</button>
        <button class="icon-btn" data-profile-delete="${m.id}">删除</button>
      </div>`;
    }).join('') : `<p style="color:var(--muted);text-align:center;padding:24px">还没有发布模组，<button data-open-publish style="color:var(--star);font-weight:800">立即发布</button>吧</p>`;

    let formHTML = '';
    if (editMode) {
      formHTML = `<div class="edit-profile-form">
        <div class="avatar-picker">
          <label class="avatar-preview" for="profileAvatarInput" title="点击更换头像">
            <img id="profileAvatarPreview" class="has-avatar" src="${escapeHtml(profileAvatar || currentUser.avatar)}" alt="">
            <span class="avatar-plus" style="display:none">＋</span>
          </label>
          <div class="avatar-hint"><strong>更换头像</strong><span>点击头像上传新图片</span></div>
          <input id="profileAvatarInput" type="file" accept="image/*" hidden>
        </div>
        <div class="form-group"><label for="profileNameInput">昵称</label><input id="profileNameInput" type="text" value="${escapeHtml(currentUser.name)}" maxlength="24"></div>
        <div class="form-group"><label for="profileRegionInput">📍 地区</label><input id="profileRegionInput" type="text" value="${escapeHtml(currentUser.region || '')}" placeholder="例如：广东" maxlength="30"></div>
        <div class="form-group"><label for="profileStatusInput">💬 状态</label><input id="profileStatusInput" type="text" value="${escapeHtml(currentUser.status || '')}" placeholder="想说点什么？" maxlength="60"></div>
        <div style="display:flex;gap:10px;justify-content:flex-end">
          <button class="btn btn-ghost" data-profile-cancel>取消</button>
          <button class="btn btn-primary" data-profile-save>保存</button>
        </div>
      </div>`;
    }

    $('#profileContent').innerHTML = `
      <div class="profile-header">
        <img class="profile-avatar" src="${escapeHtml(currentUser.avatar)}" alt="头像">
        <div class="profile-info"><h2>${escapeHtml(currentUser.name)}</h2><p>📧 ${escapeHtml(currentUser.email)} · 📍 ${escapeHtml(currentUser.region || '未填写地区')} · 加入于 ${joinDate}</p></div>
        <button class="btn btn-outline" data-profile-edit-mode style="margin-left:auto">✏️ 编辑资料</button>
      </div>
      <div class="user-stats-line">
        <span><strong>${myMods.length}</strong> 模组</span>
        <span><strong>${followers}</strong> 粉丝</span>
        <span><strong>${(currentUser.following||[]).length}</strong> 关注中</span>
        <span>💬 ${escapeHtml(currentUser.status || '暂无状态')}</span>
      </div>
      ${formHTML}
      <h3 class="profile-subtitle">📦 我的模组（${myMods.length}）</h3>
      <div class="profile-mod-list">${listHTML}</div>`;

    if (editMode && focusField) {
      const el = $(focusField);
      if (el) { el.focus(); el.scrollIntoView({ block: 'center' }); }
    }
  }
  async function saveProfile() {
    const name = $('#profileNameInput').value.trim();
    if (!name) return toast('昵称不能为空', true);
    const region = $('#profileRegionInput').value.trim();
    const status = $('#profileStatusInput').value.trim();
    const avatar = profileAvatar || currentUser.avatar;
    try {
      await dbUpdate('users', currentUser.id, { name, region, status, avatar });
      const jobs = [];
      mods.filter(m => m.authorId === currentUser.id).forEach(m => jobs.push(dbUpdate('mods', m.id, { author_name: name, author_avatar: avatar })));
      notifications.filter(n => n.fromUserId === currentUser.id).forEach(n => jobs.push(dbUpdate('notifications', n.id, { from_name: name, from_avatar: avatar })));
      await Promise.all(jobs);
    } catch (e) { toast('保存失败，请重试', true); return; }
    currentUser.name = name;
    currentUser.region = region;
    currentUser.status = status;
    currentUser.avatar = avatar;
    mods.forEach(m => { if (m.authorId === currentUser.id) { m.authorName = name; m.authorAvatar = avatar; } });
    notifications.forEach(n => { if (n.fromUserId === currentUser.id) { n.fromName = name; n.fromAvatar = avatar; } });
    profileAvatar = null;
    renderAll();
    renderProfile(false);
    toast('资料已更新');
  }

  /* ---------- 切换账号 ---------- */
  function openSwitchAccount() {
    const switchable = users.filter(u => !u.isOfficial);
    if (!switchable.length) return toast('还没有注册账号', true);
    $('#switchList').innerHTML = switchable.map(u => `
      <button class="switch-item ${currentUser && u.id === currentUser.id ? 'current' : ''}" data-switch-user="${u.id}">
        <img src="${escapeHtml(u.avatar || defaultAvatar(u.name))}" alt="">
        <span class="switch-info"><strong>${escapeHtml(u.name)}</strong><small>${escapeHtml(u.email)}</small></span>
        ${currentUser && u.id === currentUser.id ? '<span class="switch-tag">当前</span>' : ''}
      </button>`).join('');
    openModal('switchModal');
  }
  function switchToAccount(userId) {
    const u = getUser(userId);
    if (!u) return;
    currentUser = u;
    saveSession();
    closeAllModals();
    renderAll();
    toast('已切换到：' + u.name);
  }

  /* ---------- 事件绑定 ---------- */
  function bindEvents() {
    $('#loginBtn').onclick = () => { closeAllModals(); switchAuthTab('login'); openModal('authModal'); };
    $('#registerBtn').onclick = () => { closeAllModals(); switchAuthTab('register'); openModal('authModal'); };
    $('#publishBtn').onclick = () => openPublish();
    $('#heroPublishBtn').onclick = () => openPublish();
    $('#emptyPublishBtn').onclick = () => openPublish();

    $$('[data-close]').forEach(el => el.onclick = () => el.closest('.modal') && closeModal(el.closest('.modal').id));

    $$('.auth-tab, .form-switch button[data-tab]').forEach(el => el.onclick = () => switchAuthTab(el.dataset.tab));
    $('#loginForm').onsubmit = handleLogin;
    $('#registerForm').onsubmit = handleRegister;

    $('#regAvatar').onchange = e => {
      const file = e.target.files[0];
      resizeImage(file, 160, data => {
        pendingAvatar = data;
        if (data) {
          $('#regAvatarPreview').src = data;
          $('#regAvatarPreview').classList.add('has-avatar');
          $('.avatar-plus').style.display = 'none';
        }
      });
    };

    $('#userMenuBtn').onclick = e => { e.stopPropagation(); $('#userDropdown').hidden = !$('#userDropdown').hidden; };
    document.addEventListener('click', () => { $('#userDropdown').hidden = true; });
    $('#userDropdown').onclick = e => e.stopPropagation();
    $$('#userDropdown button').forEach(btn => btn.onclick = () => {
      const action = btn.dataset.action;
      $('#userDropdown').hidden = true;
      if (action === 'profile') { openProfile(); renderProfile(true); }
      if (action === 'region') { openProfile(); renderProfile(true, '#profileRegionInput'); }
      if (action === 'status') { openProfile(); renderProfile(true, '#profileStatusInput'); }
      if (action === 'mymods') openProfile();
      if (action === 'switch') openSwitchAccount();
      if (action === 'logout') handleLogout();
      if (action === 'delete') handleDeleteAccount();
    });

    $('#bellBtn').onclick = e => {
      e.stopPropagation();
      if (!requireLogin()) return;
      const p = $('#notifPanel');
      p.hidden = !p.hidden;
      if (!p.hidden) renderNotifPanel();
    };
    $('#notifPanel').onclick = e => e.stopPropagation();
    document.addEventListener('click', () => { $('#notifPanel').hidden = true; });
    $('#notifClear').onclick = () => { markAllNotifsRead(); toast('已全部标为已读'); };
    $('#notifList').onclick = e => {
      const item = e.target.closest('[data-notif]');
      if (!item) return;
      markNotifRead(item.dataset.notif);
      $('#notifPanel').hidden = true;
      openDetail(item.dataset.mod);
    };

    $('#searchInput').oninput = e => { searchQuery = e.target.value; renderMods(); };
    $('#sortSelect').onchange = e => { sortBy = e.target.value; renderMods(); };

    $('#categoryTabs').onclick = e => {
      const tab = e.target.closest('[data-cat]');
      if (!tab) return;
      activeCategory = tab.dataset.cat;
      renderCategories(); renderMods();
      $('#explore').scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    $('#categoryCards').onclick = e => {
      const card = e.target.closest('[data-cat]');
      if (!card) return;
      activeCategory = card.dataset.cat;
      renderCategories(); renderMods();
      $('#explore').scrollIntoView({ behavior: 'smooth', block: 'start' });
    };

    $('#modGrid').onclick = e => {
      const author = e.target.closest('[data-user]');
      if (author) { openUserProfile(author.dataset.user); return; }
      const card = e.target.closest('.mod-card');
      if (card) openDetail(card.dataset.id);
    };
    $('#modGrid').onkeydown = e => {
      if (e.key === 'Enter') { const card = e.target.closest('.mod-card'); if (card) openDetail(card.dataset.id); }
    };

    $('#pubDesc').oninput = e => $('#pubDescCount').textContent = e.target.value.length;
    $('#publishForm').onsubmit = handlePublish;

    $('#detailContent').onclick = e => {
      const authorBox = e.target.closest('[data-user]');
      if (authorBox) { openUserProfile(authorBox.dataset.user); return; }
      const like = e.target.closest('[data-like]');
      const edit = e.target.closest('[data-edit]');
      const del = e.target.closest('[data-delete]');
      const dl = e.target.closest('[data-download]');
      if (like) toggleLike(like.dataset.like);
      if (edit) { const m = mods.find(x => x.id === edit.dataset.edit); openPublish(m); }
      if (del) deleteMod(del.dataset.delete);
      if (dl) countDownload(dl.dataset.download);
    };

    $('#userContent').onclick = e => {
      const follow = e.target.closest('[data-follow]');
      if (follow) return toggleFollow(follow.dataset.follow);
      const mod = e.target.closest('[data-user-mod]');
      if (mod) openDetail(mod.dataset.userMod);
    };

    $('#switchList').onclick = e => {
      const item = e.target.closest('[data-switch-user]');
      if (item) switchToAccount(item.dataset.switchUser);
    };

    $('#profileContent').onclick = e => {
      const t = e.target;
      if (t.closest('[data-profile-edit-mode]')) { profileAvatar = null; renderProfile(true); }
      if (t.closest('[data-profile-cancel]')) { profileAvatar = null; renderProfile(false); }
      if (t.closest('[data-profile-save]')) saveProfile();
      const detail = t.closest('[data-profile-detail]');
      if (detail) openDetail(detail.dataset.profileDetail);
      const edit = t.closest('[data-profile-edit]');
      if (edit) { const m = mods.find(x => x.id === edit.dataset.profileEdit); openPublish(m); }
      const del = t.closest('[data-profile-delete]');
      if (del) deleteMod(del.dataset.profileDelete);
      if (t.closest('[data-open-publish]')) openPublish();
    };
    $('#profileContent').onchange = e => {
      if (e.target.id === 'profileAvatarInput') {
        resizeImage(e.target.files[0], 160, data => {
          if (data) { profileAvatar = data; $('#profileAvatarPreview').src = data; }
        });
      }
    };

    document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeAllModals(); $('#userDropdown').hidden = true; } });
  }

  /* ---------- 初始化 ---------- */
  async function init() {
    bindEvents();
    renderAll();
    await loadData();
    loading = false;
    renderAll();
    if (offline) toast('无法连接数据库，请检查网络后刷新', true);
  }
  init();
})();
