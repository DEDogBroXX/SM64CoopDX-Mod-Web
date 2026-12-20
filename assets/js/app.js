/* ============================================================
   SM64 Co-op DX Mods — 应用逻辑
   数据全部保存在浏览器 localStorage（演示用途）
   ============================================================ */
(() => {
  'use strict';

  /* ---------- 常量 ---------- */
  const CATEGORIES = [
    { id: 'mod',     name: 'Mod',       icon: '🎮', color: '#4d9dff', desc: '综合类模组，涵盖各种玩法与 tweak',      bg: 'linear-gradient(135deg,#1e5aa8,#0e2a52)' },
    { id: 'lua',     name: 'Lua 模组',  icon: '🌙', color: '#a77bff', desc: '基于 Lua 脚本与 API 的创意模组',        bg: 'linear-gradient(135deg,#5b3fa8,#2a1c52)' },
    { id: 'romhack', name: 'Romhack',   icon: '🗺️', color: '#3fd39b', desc: '关卡、流程与地图改版作品',            bg: 'linear-gradient(135deg,#1e8a63,#0e3a2a)' },
    { id: 'game',    name: 'Game 模组', icon: '🎲', color: '#ff9f45', desc: '改变游戏机制与规则的模组',            bg: 'linear-gradient(135deg,#a85c1e,#522e0e)' },
    { id: 'cs',      name: 'CS 模组',   icon: '⚔️', color: '#ff5b6e', desc: '角色、服装与外观自定义模组',          bg: 'linear-gradient(135deg,#a82533,#521218)' },
    { id: 'action',  name: '动作集模组', icon: '🤸', color: '#48d6e8', desc: '动作、动画与招式合集',              bg: 'linear-gradient(135deg,#1e8a9c,#0e3a52)' },
  ];

  const KEYS = {
    users: 'sm64mods_users',
    mods: 'sm64mods_mods',
    session: 'sm64mods_session',
    seeded: 'sm64mods_seeded',
  };

  const SEED_MODS = [
    { id: 'seed-1', title: '昼夜循环 DX', category: 'mod', authorId: 'seed-1', authorName: 'Agent X', version: 'v2.4', desc: '为游戏加入完整的时间系统，包含日出、白昼、黄昏与夜晚，配有精美天空盒与平滑过渡效果。', download: 'https://github.com/coop-deluxe/sm64coopdx/releases', cover: '', tags: ['画质', '时间系统', '推荐'], downloads: 12840, likes: 892, likedBy: [], createdAt: Date.now() - 1000*60*60*24*3 },
    { id: 'seed-2', title: '马里奥赛车竞速', category: 'lua', authorId: 'seed-2', authorName: 'LuaMaster', version: 'v1.2.0', desc: '使用 Lua API 实现的多人竞速模式，支持道具、圈速计时和排行榜，最多 16 人同场竞技。', download: 'https://github.com/coop-deluxe/sm64coopdx/releases', cover: '', tags: ['多人', '竞速', 'Lua'], downloads: 9210, likes: 654, likedBy: [], createdAt: Date.now() - 1000*60*60*24*7 },
    { id: 'seed-3', title: '星之轨迹 · 重制版', category: 'romhack', authorId: 'seed-3', authorName: 'StarHacker', version: 'v3.1', desc: '经典 Romhack 重制，重新设计全部 15 个关卡的路线与机关，带来全新挑战与收集要素。', download: 'https://github.com/coop-deluxe/sm64coopdx/releases', cover: '', tags: ['关卡', '挑战', '重制'], downloads: 6780, likes: 521, likedBy: [], createdAt: Date.now() - 1000*60*60*24*12 },
    { id: 'seed-4', title: '超级英雄动作包', category: 'action', authorId: 'seed-4', authorName: 'ActionGuy', version: 'v1.0', desc: '收录 30+ 组全新动作与招式，包含二段跳、空中冲刺、滑铲等，可自由组合搭配。', download: 'https://github.com/coop-deluxe/sm64coopdx/releases', cover: '', tags: ['动作', '战斗'], downloads: 5430, likes: 410, likedBy: [], createdAt: Date.now() - 1000*60*60*24*18 },
    { id: 'seed-5', title: '角色换装大厅', category: 'cs', authorId: 'seed-5', authorName: 'CosplayDX', version: 'v2.0.1', desc: '超过 50 套角色服装与配色，支持实时切换，多人联机时每个人都能展现独特造型。', download: 'https://github.com/coop-deluxe/sm64coopdx/releases', cover: '', tags: ['角色', '外观', '多人'], downloads: 4890, likes: 388, likedBy: [], createdAt: Date.now() - 1000*60*60*24*25 },
    { id: 'seed-6', title: '无限生命模式', category: 'game', authorId: 'seed-6', authorName: 'GameChanger', version: 'v1.5', desc: '轻松休闲模式：无限生命、无限星星、快速通关，适合想放松游玩的玩家。', download: 'https://github.com/coop-deluxe/sm64coopdx/releases', cover: '', tags: ['休闲', '作弊'], downloads: 3210, likes: 245, likedBy: [], createdAt: Date.now() - 1000*60*60*24*31 },
  ];

  /* ---------- 状态 ---------- */
  let users = [];
  let mods = [];
  let currentUser = null;
  let activeCategory = 'all';
  let searchQuery = '';
  let sortBy = 'newest';
  let pendingAvatar = null;      // 注册时选的头像
  let profileAvatar = null;      // 个人中心编辑时的头像
  let editingModId = null;       // 正在编辑的模组 id

  /* ---------- DOM 工具 ---------- */
  const $  = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function escapeHtml(str) {
    return String(str ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
  }
  function getCat(id) {
    return CATEGORIES.find(c => c.id === id) || CATEGORIES[0];
  }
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
  function formatNum(n) {
    return n >= 10000 ? (n/10000).toFixed(1) + 'w' : String(n);
  }
  function defaultAvatar(name) {
    const initial = escapeHtml((name || '?').trim().charAt(0).toUpperCase() || '?');
    const hue = [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},70%,55%)"/><stop offset="1" stop-color="hsl(${(hue+50)%360},70%,42%)"/></linearGradient></defs><rect width="100" height="100" fill="url(#g)"/><text x="50" y="50" dy=".35em" text-anchor="middle" font-family="Arial" font-size="46" font-weight="bold" fill="#fff">${initial}</text></svg>`;
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
  }

  /* ---------- 存储 ---------- */
  function loadData() {
    try { users = JSON.parse(localStorage.getItem(KEYS.users)) || []; } catch { users = []; }
    try { mods  = JSON.parse(localStorage.getItem(KEYS.mods))  || []; } catch { mods = []; }
    try {
      const sid = localStorage.getItem(KEYS.session);
      currentUser = sid ? users.find(u => u.id === sid) || null : null;
    } catch { currentUser = null; }

    if (!localStorage.getItem(KEYS.seeded) && mods.length === 0) {
      mods = SEED_MODS.map(m => ({ ...m }));
      saveMods();
      localStorage.setItem(KEYS.seeded, '1');
    }
  }
  function saveUsers() { localStorage.setItem(KEYS.users, JSON.stringify(users)); }
  function saveMods()  { localStorage.setItem(KEYS.mods,  JSON.stringify(mods)); }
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
      } catch { /* 回退 */ }
    }
    return fallbackHash(salted);
  }

  /* ---------- 校验 ---------- */
  function isQQEmail(email) { return /^[A-Za-z0-9._%+-]+@qq\.com$/i.test(email.trim()); }

  /* ---------- 图片处理 ---------- */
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
  function closeModal(id) { $('#' + id).hidden = true; if ($$('.modal').every(m => m.hidden)) document.body.style.overflow = ''; }
  function closeAllModals() { $$('.modal').forEach(m => m.hidden = true); document.body.style.overflow = ''; }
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
      createdAt: Date.now(),
    };
    users.push(user);
    saveUsers();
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
    toast('已退出登录');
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
          <div class="mod-author"><img src="${escapeHtml(m.authorAvatar || defaultAvatar(m.authorName))}" alt=""><span>${escapeHtml(m.authorName)}</span></div>
          <div class="mod-stats"><span>⬇ ${formatNum(m.downloads||0)}</span><span>❤️ ${formatNum(m.likes||0)}</span></div>
        </div>
      </div>
    </article>`;
  }

  function renderMods() {
    const list = getFilteredMods();
    const grid = $('#modGrid');
    if (list.length === 0) {
      grid.innerHTML = '';
      $('#emptyState').hidden = false;
      $('#emptyText').textContent = searchQuery ? `没有找到与“${searchQuery}”相关的模组。` : '这个分类还没有模组，来发布第一个吧！';
    } else {
      grid.innerHTML = list.map(modCardHTML).join('');
      $('#emptyState').hidden = true;
    }
    $('#statMods').textContent = mods.length;
    $('#statUsers').textContent = users.length + 6; // 加上示例作者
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
    if (!select.options.length) {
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

  function handlePublish(e) {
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

    if (editingModId) {
      const mod = mods.find(m => m.id === editingModId);
      if (mod && mod.authorId === currentUser.id) {
        Object.assign(mod, { category, title, desc, download, cover, tags, version: $('#pubVersion').value.trim(), updatedAt: Date.now() });
        toast('模组已更新');
      }
    } else {
      mods.unshift({
        id: uid(), category, title, desc, download, cover, tags,
        version: $('#pubVersion').value.trim(),
        authorId: currentUser.id, authorName: currentUser.name, authorAvatar: currentUser.avatar,
        downloads: 0, likes: 0, likedBy: [], createdAt: Date.now(),
      });
      toast('模组发布成功！');
    }
    saveMods();
    closeModal('publishModal');
    renderAll();
  }

  function deleteMod(id) {
    const mod = mods.find(m => m.id === id);
    if (!mod || !currentUser || mod.authorId !== currentUser.id) return;
    if (!confirm(`确定要删除「${mod.title}」吗？此操作无法撤销。`)) return;
    mods = mods.filter(m => m.id !== id);
    saveMods();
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
      <div class="detail-author-box">
        <img src="${escapeHtml(m.authorAvatar || defaultAvatar(m.authorName))}" alt="">
        <div><strong>${escapeHtml(m.authorName)}</strong><span>模组作者</span></div>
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

  /* ---------- 个人中心 ---------- */
  function openProfile() {
    if (!requireLogin()) return;
    renderProfile();
    openModal('profileModal');
  }
  function renderProfile(editMode = false) {
    if (!currentUser) return;
    const myMods = mods.filter(m => m.authorId === currentUser.id).sort((a,b) => b.createdAt - a.createdAt);
    const joinDate = new Date(currentUser.createdAt).toLocaleDateString('zh-CN');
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
        <div style="display:flex;gap:10px;justify-content:flex-end">
          <button class="btn btn-ghost" data-profile-cancel>取消</button>
          <button class="btn btn-primary" data-profile-save>保存</button>
        </div>
      </div>`;
    }

    $('#profileContent').innerHTML = `
      <div class="profile-header">
        <img class="profile-avatar" src="${escapeHtml(currentUser.avatar)}" alt="头像">
        <div class="profile-info"><h2>${escapeHtml(currentUser.name)}</h2><p>📧 ${escapeHtml(currentUser.email)} · 加入于 ${joinDate}</p></div>
        <button class="btn btn-outline" data-profile-edit-mode style="margin-left:auto">✏️ 编辑资料</button>
      </div>
      ${formHTML}
      <h3 class="profile-subtitle">📦 我的模组（${myMods.length}）</h3>
      <div class="profile-mod-list">${listHTML}</div>`;
  }
  function saveProfile() {
    const name = $('#profileNameInput').value.trim();
    if (!name) return toast('昵称不能为空', true);
    currentUser.name = name;
    if (profileAvatar) currentUser.avatar = profileAvatar;
    const idx = users.findIndex(u => u.id === currentUser.id);
    if (idx > -1) users[idx] = currentUser;
    mods.forEach(m => { if (m.authorId === currentUser.id) { m.authorName = name; m.authorAvatar = currentUser.avatar; } });
    saveUsers(); saveMods();
    profileAvatar = null;
    renderAll();
    renderProfile(false);
    toast('资料已更新');
  }

  /* ---------- 事件绑定 ---------- */
  function bindEvents() {
    // 打开弹窗
    $('#loginBtn').onclick = () => { closeAllModals(); switchAuthTab('login'); openModal('authModal'); };
    $('#registerBtn').onclick = () => { closeAllModals(); switchAuthTab('register'); openModal('authModal'); };
    $('#publishBtn').onclick = () => openPublish();
    $('#heroPublishBtn').onclick = () => openPublish();
    $('#emptyPublishBtn').onclick = () => openPublish();

    // 关闭弹窗
    $$('[data-close]').forEach(el => el.onclick = () => el.closest('.modal') && closeModal(el.closest('.modal').id));

    // 认证 tabs
    $$('.auth-tab, .form-switch button[data-tab]').forEach(el => el.onclick = () => switchAuthTab(el.dataset.tab));
    $('#loginForm').onsubmit = handleLogin;
    $('#registerForm').onsubmit = handleRegister;

    // 注册头像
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

    // 用户下拉菜单
    $('#userMenuBtn').onclick = e => { e.stopPropagation(); $('#userDropdown').hidden = !$('#userDropdown').hidden; };
    document.addEventListener('click', () => { $('#userDropdown').hidden = true; });
    $('#userDropdown').onclick = e => e.stopPropagation();
    $$('#userDropdown button').forEach(btn => btn.onclick = () => {
      const action = btn.dataset.action;
      $('#userDropdown').hidden = true;
      if (action === 'profile') openProfile();
      if (action === 'mymods') { openProfile(); }
      if (action === 'logout') handleLogout();
    });

    // 搜索 / 排序
    $('#searchInput').oninput = e => { searchQuery = e.target.value; renderMods(); };
    $('#sortSelect').onchange = e => { sortBy = e.target.value; renderMods(); };

    // 分类标签（事件委托）
    $('#categoryTabs').onclick = e => {
      const tab = e.target.closest('[data-cat]');
      if (!tab) return;
      activeCategory = tab.dataset.cat;
      renderCategories();
      renderMods();
      $('#explore').scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    $('#categoryCards').onclick = e => {
      const card = e.target.closest('[data-cat]');
      if (!card) return;
      activeCategory = card.dataset.cat;
      renderCategories();
      renderMods();
      $('#explore').scrollIntoView({ behavior: 'smooth', block: 'start' });
    };

    // 模组卡片（事件委托）
    $('#modGrid').onclick = e => {
      const card = e.target.closest('.mod-card');
      if (card) openDetail(card.dataset.id);
    };
    $('#modGrid').onkeydown = e => {
      if (e.key === 'Enter') { const card = e.target.closest('.mod-card'); if (card) openDetail(card.dataset.id); }
    };

    // 发布表单
    $('#pubDesc').oninput = e => $('#pubDescCount').textContent = e.target.value.length;
    $('#publishForm').onsubmit = handlePublish;

    // 详情弹窗（事件委托）
    $('#detailContent').onclick = e => {
      const like = e.target.closest('[data-like]');
      const edit = e.target.closest('[data-edit]');
      const del = e.target.closest('[data-delete]');
      const dl = e.target.closest('[data-download]');
      if (like) {
        if (!requireLogin()) return;
        const m = mods.find(x => x.id === like.dataset.like);
        if (!m) return;
        m.likedBy = m.likedBy || [];
        const i = m.likedBy.indexOf(currentUser.id);
        if (i > -1) { m.likedBy.splice(i, 1); m.likes = Math.max(0, (m.likes||1) - 1); }
        else { m.likedBy.push(currentUser.id); m.likes = (m.likes||0) + 1; }
        saveMods(); renderAll(); openDetail(m.id);
      }
      if (edit) { const m = mods.find(x => x.id === edit.dataset.edit); openPublish(m); }
      if (del) deleteMod(del.dataset.delete);
      if (dl) {
        const m = mods.find(x => x.id === dl.dataset.download);
        if (m) { m.downloads = (m.downloads||0) + 1; saveMods(); renderAll(); }
      }
    };

    // 个人中心（事件委托）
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
          if (data) {
            profileAvatar = data;
            $('#profileAvatarPreview').src = data;
          }
        });
      }
    };

    // ESC 关闭弹窗
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeAllModals(); });
  }

  /* ---------- 初始化 ---------- */
  function init() {
    loadData();
    bindEvents();
    renderAll();
  }
  init();
})();
