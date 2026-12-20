/* ============================================================
   SM64 Co-op DX Mods — 应用逻辑 v7
   数据：Supabase 共享数据库 + Storage（文件/图片）
   功能：13 语言 / 多文件 / 多图 / 国家语言时区设置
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
  const UPSERT = { 'Prefer': 'resolution=merge-duplicates,return=representation' };
  const dbFetchAll = table => sbRequest(table + '?select=*');
  const dbFetch = (table, query) => sbRequest(table + '?' + query);
  const dbInsert = (table, row) => sbRequest(table, { method: 'POST', body: row, headers: REP });
  const dbUpsert = (table, row) => sbRequest(table, { method: 'POST', body: row, headers: UPSERT });
  const dbUpdate = (table, id, patch) => sbRequest(table + '?id=eq.' + encodeURIComponent(id), { method: 'PATCH', body: patch, headers: REP });
  const dbDelete = (table, id) => sbRequest(table + '?id=eq.' + encodeURIComponent(id), { method: 'DELETE', headers: REP });
  const dbDeleteWhere = (table, col, val) => sbRequest(table + '?' + col + '=eq.' + encodeURIComponent(val), { method: 'DELETE', headers: REP });

  /* ---------- Storage 上传 ---------- */
  // 把 base64 data URL 转成 Blob；File 对象原样返回
  function toUploadBlob(input, fallbackMime) {
    if (input instanceof Blob) return input;
    if (typeof input === 'string' && input.startsWith('data:')) {
      try {
        const [head, b64] = input.split(',');
        const mime = (head.match(/data:([^;]+)/) || [])[1] || fallbackMime || 'image/jpeg';
        const bin = atob(b64);
        const arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        return new Blob([arr], { type: mime });
      } catch (e) { return null; }
    }
    return input;
  }
  async function uploadFile(path, input) {
    try {
      const file = toUploadBlob(input, path.endsWith('.jpg') || path.endsWith('.png') ? 'image/jpeg' : 'application/octet-stream');
      if (!file) return null;
      const res = await fetch(SB.url + '/storage/v1/object/' + path, {
        method: 'POST',
        headers: {
          'apikey': SB.key,
          'Authorization': 'Bearer ' + SB.key,
          'Content-Type': file.type || 'application/octet-stream',
          'x-upsert': 'true',
        },
        body: file,
      });
      if (!res.ok) return null;
      return SB.url + '/storage/v1/object/public/' + path;
    } catch (e) { return null; }
  }

  /* ---------- 行 <-> 对象 映射 ---------- */
  function rowToUser(r) {
    return {
      id: r.id, name: r.name, email: r.email || '', passwordHash: r.password_hash || '',
      avatar: r.avatar || defaultAvatar(r.name), region: r.region || '', status: r.status || '',
      country: r.country || '', language: r.language || 'zh-CN', timezone: r.timezone || 'Asia/Shanghai',
      links: r.links || [],
      emailVerified: r.email_verified !== false,
      following: r.following || [], isOfficial: !!r.is_official, createdAt: r.created_at || Date.now(),
    };
  }
  function userToRow(u) {
    return {
      id: u.id, name: u.name, email: u.email || '', password_hash: u.passwordHash || '',
      avatar: u.avatar || '', region: u.region || '', status: u.status || '',
      country: u.country || '', language: u.language || 'zh-CN', timezone: u.timezone || 'Asia/Shanghai',
      links: u.links || [],
      email_verified: !!u.emailVerified,
      following: u.following || [], is_official: !!u.isOfficial, created_at: u.createdAt || Date.now(),
    };
  }
  function rowToMod(r) {
    return {
      id: r.id, category: r.category, title: r.title, version: r.version || '',
      download: r.download || '', cover: r.cover || '', tags: r.tags || [], desc: r.description || '',
      files: r.files || [], images: r.images || [], videos: r.videos || [],
      authorId: r.author_id, authorName: r.author_name, authorAvatar: r.author_avatar || '',
      downloads: r.downloads || 0, likes: r.likes || 0, likedBy: r.liked_by || [],
      createdAt: r.created_at || Date.now(), updatedAt: r.updated_at || 0,
    };
  }
  function modToRow(m) {
    return {
      id: m.id, category: m.category, title: m.title, version: m.version || '',
      download: m.download || '', cover: m.cover || '', tags: m.tags || [], description: m.desc || '',
      files: m.files || [], images: m.images || [], videos: m.videos || [],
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
      is_read: !!n.read, created_at: n.created_at || Date.now(),
    };
  }

  /* ---------- 常量 ---------- */
  const CATEGORIES = [
    { id: 'mod',     name: 'Mod',       icon: '🎮', color: '#4d9dff', descKey: 'catdesc_mod',     bg: 'linear-gradient(135deg,#1e5aa8,#0e2a52)' },
    { id: 'lua',     name: 'Lua 模组',  icon: '🌙', color: '#a77bff', descKey: 'catdesc_lua',     bg: 'linear-gradient(135deg,#5b3fa8,#2a1c52)' },
    { id: 'romhack', name: 'Romhack',   icon: '🗺️', color: '#3fd39b', descKey: 'catdesc_romhack', bg: 'linear-gradient(135deg,#1e8a63,#0e3a2a)' },
    { id: 'game',    name: 'Game 模组', icon: '🎲', color: '#ff9f45', descKey: 'catdesc_game',    bg: 'linear-gradient(135deg,#a85c1e,#522e0e)' },
    { id: 'cs',      name: 'CS 模组',   icon: '⚔️', color: '#ff5b6e', descKey: 'catdesc_cs',      bg: 'linear-gradient(135deg,#a82533,#521218)' },
    { id: 'action',  name: '动作集模组', icon: '🤸', color: '#48d6e8', descKey: 'catdesc_action',  bg: 'linear-gradient(135deg,#1e8a9c,#0e3a52)' },
    { id: 'flood',   name: 'Flood',     icon: '🌊', color: '#63e6be', descKey: 'catdesc_flood',   bg: 'linear-gradient(135deg,#1e8a76,#0e3a35)' },
    { id: 'music',   name: '音乐模组',  icon: '🎵', color: '#ff6fb5', descKey: 'catdesc_music',   bg: 'linear-gradient(135deg,#a81e6b,#52102f)' },
    /* —— sm64coopdx 官方 mod 分类（补全） —— */
    { id: 'gamemode', name: '游戏模式',   icon: '🕹️', color: '#ffb454', descKey: 'catdesc_gamemode', bg: 'linear-gradient(135deg,#b86a1e,#5a320e)' },
    { id: 'gamelevel', name: '游戏模式关卡', icon: '🧩', color: '#7dd3fc', descKey: 'catdesc_gamelevel', bg: 'linear-gradient(135deg,#1e6a8a,#0e324a)' },
    { id: 'customchar', name: '自定义角色', icon: '🧑', color: '#f472b6', descKey: 'catdesc_customchar', bg: 'linear-gradient(135deg,#a8326e,#52102f)' },
    { id: 'withmoveset', name: '带招式',  icon: '🥋', color: '#fca5a5', descKey: 'catdesc_withmoveset', bg: 'linear-gradient(135deg,#a83a3a,#521414)' },
    { id: 'command', name: '指令（旧版）', icon: '⌨️', color: '#cbd5e1', descKey: 'catdesc_command', bg: 'linear-gradient(135deg,#4a5568,#1e2630)' },
    { id: 'dynos',   name: 'DynOS',      icon: '⚙️', color: '#a3e635', descKey: 'catdesc_dynos', bg: 'linear-gradient(135deg,#5a8a1e,#2a4a0e)' },
    { id: 'gamemodifier', name: '游戏修改器', icon: '🎛️', color: '#fbbf24', descKey: 'catdesc_gamemodifier', bg: 'linear-gradient(135deg,#8a6a1e,#4a320e)' },
    { id: 'widdlepets', name: 'WiddlePets', icon: '🐾', color: '#f9a8d4', descKey: 'catdesc_widdlepets', bg: 'linear-gradient(135deg,#a83a6e,#52102f)' },
    { id: 'playermodifier', name: '玩家修改器', icon: '🏃', color: '#38bdf8', descKey: 'catdesc_playermodifier', bg: 'linear-gradient(135deg,#1e6a8a,#0e324a)' },
    { id: 'movesets', name: '招式',      icon: '👊', color: '#fb7185', descKey: 'catdesc_movesets', bg: 'linear-gradient(135deg,#a83a4a,#52101e)' },
    { id: 'animations', name: '动画',     icon: '🎬', color: '#c084fc', descKey: 'catdesc_animations', bg: 'linear-gradient(135deg,#6a3aa8,#321a52)' },
    { id: 'graphicsui', name: '画面 / UI', icon: '🖼️', color: '#2dd4bf', descKey: 'catdesc_graphicsui', bg: 'linear-gradient(135deg,#1e8a7a,#0e3a32)' },
    { id: 'joke',    name: '整活',       icon: '😂', color: '#fde047', descKey: 'catdesc_joke', bg: 'linear-gradient(135deg,#8a7a1e,#4a3e0e)' },
    { id: 'resources', name: '资源',     icon: '📦', color: '#93c5fd', descKey: 'catdesc_resources', bg: 'linear-gradient(135deg,#1e5aa8,#0e2a52)' },
    /* —— 独立分类（与 GitHub 等来源类并列） —— */
    { id: 'hanhua',  name: '汉化',       icon: '🌏', color: '#4ade80', descKey: 'catdesc_hanhua', bg: 'linear-gradient(135deg,#1e8a4a,#0e3a20)' },
    { id: 'utility', name: '工具辅助',    icon: '🛠️', color: '#94a3b8', descKey: 'catdesc_utility', bg: 'linear-gradient(135deg,#4a5568,#1e2630)' },
    { id: 'github',   name: 'GitHub',   icon: '🐙', color: '#b7c0cd', descKey: 'catdesc_github',  bg: 'linear-gradient(135deg,#3a414c,#161a20)' },
    { id: 'gamebanana', name: 'GameBanana', icon: '🍌', color: '#ffd23f', descKey: 'catdesc_gamebanana', bg: 'linear-gradient(135deg,#a8861e,#4a3a0e)' },
    { id: 'coopdx',  name: 'sm64coopdx.com', icon: '🍊', color: '#ff9f45', descKey: 'catdesc_coopdx', bg: 'linear-gradient(135deg,#b8561e,#5a2a0e)' },
    { id: 'othersite', name: '其他网站',  icon: '🌐', color: '#7aa2f7', descKey: 'catdesc_othersite', bg: 'linear-gradient(135deg,#2a5aa8,#122a52)' },
  ];
  const EN_CAT = {
    mod:'Mod', lua:'Lua', romhack:'Romhack', game:'Game', cs:'CS', action:'Action Sets', flood:'Flood', music:'Music',
    gamemode:'Game Modes', gamelevel:'Game Mode Levels', customchar:'Custom Characters', withmoveset:'with Moveset',
    command:'Command (Legacy)', dynos:'DynOS', gamemodifier:'Game Modifiers', widdlepets:'WiddlePets',
    playermodifier:'Player Modifiers', movesets:'Movesets', animations:'Animations', graphicsui:'Graphics / UI',
    joke:'Joke', resources:'Resources', hanhua:'Chinese Localization', utility:'Tools & Utility',
    github:'GitHub', gamebanana:'GameBanana', coopdx:'sm64coopdx.com', othersite:'Other Sites',
  };
  const KEYS = { session: 'sm64mods_session', lang: 'sm64mods_lang', known: 'sm64mods_known_accounts' };
  const COUNTRIES = ['CN','US','JP','KR','GB','DE','FR','ES','IT','BR','RU','NL','CZ','PL','OTHER'];
  const TIMEZONES = [
    ['Asia/Shanghai','tz_Beijing'], ['Asia/Tokyo','tz_Tokyo'], ['Asia/Seoul','tz_Seoul'],
    ['Europe/London','tz_London'], ['Europe/Berlin','tz_Berlin'], ['Europe/Paris','tz_Paris'],
    ['Europe/Madrid','tz_Madrid'], ['Europe/Rome','tz_Rome'], ['Europe/Moscow','tz_Moscow'],
    ['America/New_York','tz_NewYork'], ['America/Los_Angeles','tz_LA'], ['America/Sao_Paulo','tz_SaoPaulo'],
    ['UTC','tz_UTC'],
  ];

  const OFFICIAL_USER = {
    id: 'official-dedogbroxx', name: 'DEDogBroXX', email: '', passwordHash: '',
    region: '中国', status: 'Romhack 移植作者', country: 'CN', language: 'zh-CN', timezone: 'Asia/Shanghai',
    links: [{ label: 'GitHub', url: 'https://github.com/DEDogBroXX' }],
    emailVerified: true, following: [], isOfficial: true,
    createdAt: Date.now() - 1000*60*60*24*365,
  };
  const GH = 'https://github.com/DEDogBroXX/';
  const DAY = 86400000;
  const OFFICIAL_MODS = [
    { id: 'of-puzzlebox', category: 'github', title: 'Puzzlebox 64', version: 'v1.0', download: GH+'Puzzlebox-64', tags: ['解谜','关卡','移植'], desc: '中国改版作者 Bramblewood 利用物理与化学知识设计的关卡，需要深入思考才能通关。zmzmka 修复了 EEP 命名，并将暂停传送改为主地图。由 DogBro 移植到 sm64coopdx。', createdAt: Date.now()-DAY*2 },
    { id: 'of-normal', category: 'github', title: 'A Normal ROM Hack', version: 'v1.0', download: GH+'SM64CoopDX_Mod-A-NORMAL-ROM-HACK', tags: ['关卡','移植'], desc: 'Torbi 制作的常规 ROM Hack，包含森林地图模型（B3313）、SMW 城堡音乐重制、Do the Mario 重混、Koopa 主题金属混音等内容。由 DogBro 移植。', createdAt: Date.now()-DAY*3 },
    { id: 'of-cup', category: 'github', title: 'C-up Boost Challenge', version: 'Demo', download: GH+'SM64CoopDX_Mod-C-up-Boost-Challenge', tags: ['挑战','练习','Demo'], desc: '适合新手练习 C-up boost（仰视镜头加速）的改版，目前处于体验版状态。由 DogBro 移植到 sm64coopdx。', createdAt: Date.now()-DAY*4 },
    { id: 'of-china', category: 'github', title: "Mario's Trip in China（马里奥中国行）", version: 'v1.0', download: GH+'SM64CoopDX_Mod-Marios-Trip-in-China', tags: ['中国','关卡','移植'], desc: '第二部中国 SM64 改版，作者 LiuZijun 和 Mario104。你将游历中国各地，欣赏美景与灿烂文化，无需花费时间和金钱。由 DogBro 移植。', createdAt: Date.now()-DAY*5 },
    { id: 'of-mariosturn', category: 'github', title: "Now It's Mario's Turn", version: 'v1.0', download: GH+'SM64CoopDX_Mod-Now-Its-Marios-Turn', tags: ['Kaizo','关卡','135星'], desc: '马里奥被迫重玩路易吉和耀西早期关卡的 kaizo-lite 合集，共 135 星。这部被搁置的老改版在关卡编辑大师 LinCrash 的帮助下逐渐复苏。', createdAt: Date.now()-DAY*6 },
    { id: 'of-slask', category: 'github', title: "Slask's Adventure Demo 1.7.1", version: '1.7.1', download: GH+'SM64CoopDX_Mod-Slasks-Adventure-Demo-1.7.1', tags: ['中国','关卡','Demo'], desc: '史上第一部中国 Super Mario 64 改版！许多关卡以中国文化为主题。由 DogBro 移植到 sm64coopdx。', createdAt: Date.now()-DAY*7 },
    { id: 'of-memphis', category: 'github', title: 'SM74EE Memphis Remix', version: 'v1.0', download: GH+'SM64CoopDX_Mod-SM74EE-Memphis-Remix', tags: ['高难度','SM74EE','移植'], desc: '基于 Lugmillord 的 Super Mario 74: Extreme Edition 二次改版，后期难度极高，几乎不是人类能打——而且不只是后期不可行。由 DogBro 移植。', createdAt: Date.now()-DAY*8 },
    { id: 'of-starroad', category: 'github', title: 'Star Road Masters Challenge', version: 'Demo', download: GH+'SM64CoopDX_Mod-Star_Road_Masters_Challenge', tags: ['Star Road','挑战','Demo'], desc: '以《Super Mario Star Road》为基础创意改编的 ROM hack，风格类似《SM64 Masters Challenge》，加入更多创新平台跳跃设计和剧情元素。目前为 2020 年末旧 Demo 版本。', createdAt: Date.now()-DAY*9 },
    { id: 'of-releasio', category: 'github', title: 'Super Releasio 64', version: 'v1.0', download: GH+'SM64CoopDX_Mod-Super-Releasio-64', tags: ['Toad','硬核','移植'], desc: 'Kaze 打造的改版，玩家操控 Toad，在由 Toad 构成的关卡中聆听 Toad 之歌。Toad 的许多动作会瞬间获得极高速度。由 DogBro 移植。', createdAt: Date.now()-DAY*10 },
    { id: 'of-cs-toad', category: 'github', title: 'CS Astronaut Toad（宇航员奇诺比奥）', version: 'v1.0', download: GH+'SM64CoopDX-Mod-CS_Astronaut_Toad', tags: ['CS','角色','Toad'], desc: '为 sm64coopdx 制作的 CS 模组，宇航员造型的 Toad 角色。', createdAt: Date.now()-DAY*1 },
  ];

  /* ---------- 状态 ---------- */
  let users = [], mods = [], notifications = [];
  let currentUser = null;
  let activeCategory = 'all', searchQuery = '', sortBy = 'newest';
  let pendingAvatar = null, profileAvatar = null, pendingCover = null;
  let editingModId = null, viewingUserId = null, currentDetailId = null;
  let draftFiles = [], draftImages = [], draftLinks = [], draftVideos = [];
  let loading = true, offline = false;
  let uiLang = 'zh-CN';

  /* ---------- DOM 工具 ---------- */
  const $  = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  function escapeHtml(str) {
    return String(str ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 9); }

  /* ---------- i18n ---------- */
  function dict(lang) { return (window.I18N && window.I18N[lang]) || window.I18N['zh-CN'] || {}; }
  function t(key) { return dict(uiLang)[key] || dict('zh-CN')[key] || key; }
  function currentLang() {
    if (currentUser && currentUser.language) return currentUser.language;
    return uiLang;
  }
  function applyI18n() {
    uiLang = currentLang();
    document.documentElement.lang = uiLang;
    $$('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
    $$('[data-i18n-ph]').forEach(el => { el.placeholder = t(el.dataset.i18nPh); });
    const d = dict(uiLang);
    $('#langBtnLabel').textContent = (d.langName || '语言').replace(/ \(.*\)/, '').slice(0, 6);
    localStorage.setItem(KEYS.lang, uiLang);
  }
  function catName(c) {
    if (uiLang === 'zh-CN') return c.name;
    if (c.id === 'action') return t('cat_action');
    return EN_CAT[c.id] || c.name;
  }
  function getCat(id) { return CATEGORIES.find(c => c.id === id) || CATEGORIES[0]; }
  function getUser(id) { return users.find(u => u.id === id) || null; }

  function formatDate(ts) {
    const diff = Date.now() - ts;
    const min = 60000, hour = 3600000, day = 86400000;
    if (diff < min) return t('just_now');
    if (diff < hour) return Math.floor(diff / min) + ' ' + t('min_ago');
    if (diff < day) return Math.floor(diff / hour) + ' ' + t('hour_ago');
    if (diff < day * 30) return Math.floor(diff / day) + ' ' + t('day_ago');
    const tz = (currentUser && currentUser.timezone) || 'Asia/Shanghai';
    try {
      return new Intl.DateTimeFormat(uiLang, { timeZone: tz, year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date(ts));
    } catch (e) {
      const d = new Date(ts);
      return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    }
  }
  function formatNum(n) { return n >= 10000 ? (n/10000).toFixed(1) + 'w' : String(n); }
  function defaultAvatar(name) {
    const initial = escapeHtml((name || '?').trim().charAt(0).toUpperCase() || '?');
    const hue = [...(name||'?')].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},70%,55%)"/><stop offset="1" stop-color="hsl(${(hue+50)%360},70%,42%)"/></linearGradient></defs><rect width="100" height="100" fill="url(#g)"/><text x="50" y="50" dy=".35em" text-anchor="middle" font-family="Arial" font-size="46" font-weight="bold" fill="#fff">${initial}</text></svg>`;
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
  }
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

  /* ---------- 数据加载 ---------- */
  async function loadData() {
    const savedLang = localStorage.getItem(KEYS.lang);
    if (savedLang) uiLang = savedLang;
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
      users = []; mods = []; notifications = []; offline = true;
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
        users.push(u); inserted = true;
      }
      for (const m of OFFICIAL_MODS) {
        const existing = mods.find(x => x.id === m.id);
        if (!existing) {
          const mod = { ...m, files: [], images: [], authorId: OFFICIAL_USER.id, authorName: OFFICIAL_USER.name, authorAvatar: defaultAvatar('DEDogBroXX'), downloads: 0, likes: 0, likedBy: [] };
          try { await dbInsert('mods', modToRow(mod)); mods.push(mod); inserted = true; } catch (e) {}
        } else if (existing.category !== m.category) {
          // 迁移：把数据库里旧的官方 mod 分类更新到新分类（如 romhack/cs → github）
          existing.category = m.category;
          try { await dbUpdate('mods', m.id, { category: m.category }); inserted = true; } catch (e) {}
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
  // 只记住「本机登录过」的账号，切换账号时不暴露全站用户
  function readKnownAccounts() {
    try {
      const arr = JSON.parse(localStorage.getItem(KEYS.known) || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }
  function rememberAccount(user) {
    if (!user || user.isOfficial || !user.id) return;
    const list = readKnownAccounts().filter(x => x.id !== user.id);
    list.unshift({ id: user.id, name: user.name, avatar: user.avatar || '', email: user.email || '', lastUsed: Date.now() });
    try { localStorage.setItem(KEYS.known, JSON.stringify(list.slice(0, 20))); } catch (e) {}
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
  function isValidEmail(email) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim()); }

  /* ---------- 弹窗与提示 ---------- */
  function openModal(id) { $('#' + id).hidden = false; document.body.style.overflow = 'hidden'; }
  function closeModal(id) {
    $('#' + id).hidden = true;
    if ($$('.modal').every(m => m.hidden)) { document.body.style.overflow = ''; $('#notifPanel').hidden = true; $('#langPanel').hidden = true; }
  }
  function closeAllModals() {
    $$('.modal').forEach(m => m.hidden = true);
    $('#notifPanel').hidden = true; $('#langPanel').hidden = true;
    document.body.style.overflow = '';
  }
  let toastTimer;
  function toast(msg, isError = false, ms = 2600) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.toggle('error', isError);
    el.hidden = false;
    requestAnimationFrame(() => el.classList.add('show'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.hidden = true, 250); }, ms);
  }
  function requireLogin() {
    if (currentUser) return true;
    closeAllModals(); openModal('authModal'); switchAuthTab('login');
    toast(t('toast_login'), true); return false;
  }
  function showError(id, msg) { const el = $(id); el.textContent = msg; el.hidden = false; }

  /* ---------- 通知 ---------- */
  function unreadCount() {
    if (!currentUser) return 0;
    return notifications.filter(n => n.toUserId === currentUser.id && !n.read).length;
  }
  async function pushNotificationsForFollowers(mod) {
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
    const bell = $('#bellBtn'), badge = $('#bellBadge');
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
          <p><strong>${escapeHtml(n.fromName)}</strong> ${escapeHtml(t('notif_template'))} <strong>${escapeHtml(n.modTitle)}</strong></p>
          <span>${formatDate(n.createdAt)}</span>
        </div>
        ${n.read ? '' : '<span class="notif-dot"></span>'}
      </div>`).join('') : `<div class="notif-empty">🔕<p>${escapeHtml(t('notif_empty'))}</p></div>`;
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
    $$('.auth-tab').forEach(t2 => t2.classList.toggle('active', t2.dataset.tab === tab));
    $('#loginForm').hidden = tab !== 'login';
    $('#registerForm').hidden = tab !== 'register';
    $('#loginError').hidden = true;
    $('#registerError').hidden = true;
  }
  // 从数据库重新拉取用户列表（避免本地列表为空/过期时误判"账号不存在"或重复注册）
  async function refreshUsersFromDB() {
    try {
      const rows = await dbFetchAll('users');
      if (Array.isArray(rows) && rows.length) { users = rows.map(rowToUser); return true; }
    } catch (e) {}
    return false;
  }
  async function handleRegister(e) {
    e.preventDefault();
    const name = $('#regName').value.trim();
    const email = $('#regEmail').value.trim();
    const pw = $('#regPassword').value;
    const confirm = $('#regConfirm').value;
    $('#registerError').hidden = true;
    if (!name) return showError('#registerError', '请输入昵称');
    if (!isValidEmail(email)) return showError('#registerError', '请输入有效的邮箱地址（如 name@example.com）');
    if (pw.length < 6) return showError('#registerError', '密码至少需要 6 位');
    if (pw !== confirm) return showError('#registerError', '两次输入的密码不一致');
    // 注册前先同步最新用户，防止本地列表为空/过期造成重复注册
    await refreshUsersFromDB();
    if (users.some(u => (u.email || '').toLowerCase() === email.toLowerCase())) return showError('#registerError', '该邮箱已注册，请直接登录');

    const user = {
      id: uid(), name, email, passwordHash: await hashPassword(pw),
      avatar: pendingAvatar || defaultAvatar(name),
      region: '', status: '这位玩家很低调～', country: '', language: uiLang, timezone: 'Asia/Shanghai',
      links: [], emailVerified: true, following: [], isOfficial: false, createdAt: Date.now(),
    };
    try { await dbInsert('users', userToRow(user)); }
    catch (err) { return showError('#registerError', '注册失败：' + err.message); }
    users.push(user); currentUser = user; saveSession(); rememberAccount(user);
    pendingAvatar = null;
    $('#regAvatar').value = ''; $('#regAvatarPreview').src = '';
    $('#regAvatarPreview').classList.remove('has-avatar');
    $('#registerForm').reset(); closeAllModals();
    applyI18n(); renderAll();
    toast('注册成功，欢迎 ' + name + '！');
  }
  async function handleLogin(e) {
    e.preventDefault();
    const email = $('#loginEmail').value.trim();
    const pw = $('#loginPassword').value;
    $('#loginError').hidden = true;
    const sameEmail = u => (u.email || '').toLowerCase() === email.toLowerCase();
    let user = users.find(sameEmail);
    if (!user) { await refreshUsersFromDB(); user = users.find(sameEmail); }
    if (!user) return showError('#loginError', '账号不存在，请检查邮箱是否填对，或先注册');
    const hash = await hashPassword(pw);
    // 同邮箱可能存在多个账号（历史重复注册），按密码哈希匹配能登录的那一个
    let ok = users.filter(sameEmail).find(u => u.passwordHash === hash);
    if (!ok && await refreshUsersFromDB()) {
      ok = users.filter(sameEmail).find(u => u.passwordHash === hash);
    }
    if (!ok) return showError('#loginError', '密码错误，请重试');
    currentUser = ok; saveSession(); rememberAccount(ok);
    $('#loginForm').reset(); closeAllModals();
    applyI18n(); renderAll();
    toast('欢迎回来，' + ok.name + '！');
  }
  function handleLogout() {
    currentUser = null; saveSession();
    uiLang = localStorage.getItem(KEYS.lang) || 'zh-CN';
    applyI18n(); renderAll();
    $('#userDropdown').hidden = true; $('#notifPanel').hidden = true;
    toast(t('toast_logout'));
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
    } catch (e) { toast('注销失败，请重试：' + e.message, true); return; }
    mods = mods.filter(m => m.authorId !== id);
    notifications = notifications.filter(n => n.toUserId !== id && n.fromUserId !== id);
    users = users.filter(u => u.id !== id);
    currentUser = null; saveSession(); closeAllModals(); renderAll();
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
    try { await dbUpdate('users', currentUser.id, { following: currentUser.following }); }
    catch (e) { toast('操作失败，请重试', true); return; }
    if (viewingUserId === userId) renderUserProfile();
    toast(msg);
  }

  /* ---------- 渲染 ---------- */
  function renderCategories() {
    const counts = {};
    mods.forEach(m => counts[m.category] = (counts[m.category] || 0) + 1);
    const allTab = `<button class="cat-tab ${activeCategory === 'all' ? 'active' : ''}" data-cat="all" style="--cat-color:var(--star)" role="tab">🌟 ${escapeHtml(t('cat_all'))} <span class="cat-count">${mods.length}</span></button>`;
    const tabs = CATEGORIES.map(c =>
      `<button class="cat-tab ${activeCategory === c.id ? 'active' : ''}" data-cat="${c.id}" style="--cat-color:${c.color}" role="tab"><span class="cat-icon">${c.icon}</span>${escapeHtml(catName(c))}<span class="cat-count">${counts[c.id] || 0}</span></button>`
    ).join('');
    $('#categoryTabs').innerHTML = allTab + tabs;
    $('#categoryCards').innerHTML = CATEGORIES.map(c =>
      `<div class="category-card" data-cat="${c.id}" style="--cat-color:${c.color}">
        <div class="cc-icon">${c.icon}</div>
        <h3>${escapeHtml(catName(c))}</h3>
        <p>${escapeHtml(t(c.descKey))}</p>
        <span class="cc-count">${counts[c.id] || 0} ${escapeHtml(t('stat_mods'))} →</span>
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
      if (sortBy === 'name') return a.title.localeCompare(b.title, uiLang);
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
    const tags = (m.tags || []).slice(0, 3).map(t2 => `<span class="mod-tag">#${escapeHtml(t2)}</span>`).join('');
    return `<article class="mod-card" data-id="${m.id}" style="--cat-color:${cat.color}" tabindex="0">
      <div class="mod-cover" style="--cover-bg:${cat.bg}">${coverHTML(m)}
        <span class="mod-badge">${cat.icon} ${escapeHtml(catName(cat))}</span>
        ${m.version ? `<span class="mod-version">${escapeHtml(m.version)}</span>` : ''}
      </div>
      <div class="mod-body">
        <div class="mod-title">${escapeHtml(m.title)}</div>
        <div class="mod-desc">${escapeHtml(m.desc).replace(/\n/g,' ')}</div>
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
    if (loading) { grid.innerHTML = `<div class="loading-state">🔄 ${escapeHtml(t('loading'))}</div>`; $('#emptyState').hidden = true; return; }
    const list = getFilteredMods();
    if (list.length === 0) {
      grid.innerHTML = '';
      $('#emptyState').hidden = false;
      $('#emptyText').textContent = offline
        ? '无法连接数据库，请检查网络后刷新:('
        : (mods.length === 0 ? t('empty_site') : (searchQuery ? `没有找到与“${searchQuery}”相关的模组。` : t('empty_text')));
    } else {
      grid.innerHTML = list.map(modCardHTML).join('');
      $('#emptyState').hidden = true;
    }
    $('#statMods').textContent = mods.length;
    $('#statUsers').textContent = users.filter(u => !u.isOfficial).length;
    const statCats = $('#statCats'); if (statCats) statCats.textContent = CATEGORIES.length;
  }
  function renderUserArea() {
    if (currentUser) {
      $('#authArea').hidden = true; $('#userArea').hidden = false;
      $('#userAvatarSmall').src = currentUser.avatar || defaultAvatar(currentUser.name);
      $('#userNameSmall').textContent = currentUser.name;
    } else {
      $('#authArea').hidden = false; $('#userArea').hidden = true;
    }
  }
  function renderAll() {
    renderCategories(); renderMods(); renderUserArea(); renderBell();
    if (!$('#notifPanel').hidden) renderNotifPanel();
  }

  /* ---------- 发布 / 编辑模组 ---------- */
  function resetDraft() { draftFiles = []; draftImages = []; draftVideos = []; pendingCover = null; }
  function renderDraftVideos() {
    $('#videoList').innerHTML = draftVideos.map((v, i) => `
      <div class="dynamic-item">
        <span class="di-icon">${v.type === 'file' ? '🎞️' : '🎬'}</span>
        <span class="di-name" title="${escapeHtml(v.name || v.url)}">${escapeHtml(v.name || v.url)}</span>
        ${v.uploading ? '<span class="di-up">上传中…</span>' : ''}
        <button type="button" class="di-del" data-del-video="${i}">×</button>
      </div>`).join('');
  }
  function addVideoLinkRow() {
    const url = prompt('请输入视频链接（B站 / YouTube / mp4 直链等，https:// 开头）：');
    if (!url) return;
    const clean = url.trim();
    if (!/^https?:\/\//i.test(clean)) return toast('链接需以 http:// 或 https:// 开头', true);
    draftVideos.push({ type: 'link', name: clean, url: clean });
    renderDraftVideos();
  }
  async function addVideos(files) {
    const MAX = 50 * 1024 * 1024; // Supabase 免费版单文件约 50MB 上限
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('video/')) continue;
      if (file.size > MAX) {
        toast('「' + file.name + '」超过 50MB，请改用视频链接（如 B 站 / 直链）', true);
        continue;
      }
      const item = { type: 'file', name: file.name, url: '', uploading: true };
      draftVideos.push(item); renderDraftVideos();
      const path = 'mod-videos/' + uid() + '-' + file.name.replace(/[^\w.\-]/g, '_');
      const url = await uploadFile(path, file);
      item.uploading = false;
      if (url) { item.url = url; }
      else {
        // 上传失败 → 回退为外链，让用户输入
        const link = prompt('视频「' + file.name + '」上传失败（可能未创建 mod-videos 存储桶或文件过大），请贴视频外链（留空则跳过）：');
        if (link && /^https?:\/\//i.test(link.trim())) { item.type = 'link'; item.url = link.trim(); item.name = item.url; }
        else { draftVideos = draftVideos.filter(x => x !== item); }
      }
      renderDraftVideos();
    }
  }
  function renderDraftFiles() {
    $('#downloadList').innerHTML = draftFiles.map((f, i) => `
      <div class="dynamic-item">
        <span class="di-icon">${f.type === 'file' ? '📦' : '🔗'}</span>
        <span class="di-name" title="${escapeHtml(f.name || f.url)}">${escapeHtml(f.name || f.url)}</span>
        ${f.uploading ? '<span class="di-up">上传中…</span>' : ''}
        <button type="button" class="di-del" data-del-file="${i}">×</button>
      </div>`).join('');
  }
  function renderDraftImages() {
    $('#imageList').innerHTML = draftImages.map((src, i) => `
      <div class="image-thumb"><img src="${escapeHtml(src)}" alt="" onerror="this.style.opacity=.3"><button type="button" data-del-img="${i}">×</button></div>`).join('');
  }
  function addLinkRow() {
    const url = prompt('请输入下载链接（https://...）：');
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) return toast('链接需以 http:// 或 https:// 开头', true);
    draftFiles.push({ type: 'link', name: url, url });
    renderDraftFiles();
  }
  async function addFiles(files) {
    for (const file of Array.from(files)) {
      const item = { type: 'file', name: file.name, url: '', uploading: true };
      draftFiles.push(item); renderDraftFiles();
      const path = 'mod-files/' + uid() + '-' + file.name.replace(/[^\w.\-]/g, '_');
      const url = await uploadFile(path, file);
      item.uploading = false;
      if (url) { item.url = url; }
      else {
        // 上传失败 → 回退为外链，让用户输入
        const link = prompt('「' + file.name + '」上传失败（可能存储已满），请改用外链地址（留空则跳过）：');
        if (link && /^https?:\/\//i.test(link)) { item.type = 'link'; item.url = link; item.name = link; }
        else { draftFiles = draftFiles.filter(x => x !== item); }
      }
      renderDraftFiles();
    }
  }
  async function addImages(files) {
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/')) continue;
      const path = 'mod-images/' + uid() + '-' + file.name.replace(/[^\w.\-]/g, '_');
      const url = await uploadFile(path, file);
      if (url) { draftImages.push(url); }
      else {
        // 回退：读取为 dataURL（小图）或提示外链
        const link = prompt('图片「' + file.name + '」上传失败，请输入图片外链（留空则用本地预览）：');
        if (link && /^https?:\/\//i.test(link)) draftImages.push(link);
        else {
          const reader = new FileReader();
          await new Promise(res => { reader.onload = ev => { draftImages.push(ev.target.result); res(); }; reader.readAsDataURL(file); });
        }
      }
      renderDraftImages();
    }
  }
  function openPublish(mod = null) {
    if (!requireLogin()) return;
    closeAllModals();
    editingModId = mod ? mod.id : null;
    const form = $('#publishForm');
    form.reset();
    $('#publishError').hidden = true;
    $('#pubDescCount').textContent = '0';
    resetDraft();
    const select = $('#pubCategory');
    if (!select.options.length || select.options.length !== CATEGORIES.length + 1) {
      select.innerHTML = '<option value="">请选择分类</option>' + CATEGORIES.map(c => `<option value="${c.id}">${c.icon} ${escapeHtml(catName(c))}</option>`).join('');
    } else {
      $$('#pubCategory option').forEach((o, i) => { if (i > 0) o.textContent = CATEGORIES[i-1].icon + ' ' + catName(CATEGORIES[i-1]); });
    }
    renderDraftFiles(); renderDraftImages(); renderDraftVideos();
    $('#pubCoverPreview').src = ''; $('#pubCoverPreview').classList.remove('has-cover');
    if (mod) {
      $('.modal-head h2').textContent = t('detail_edit');
      $('#pubCategory').value = mod.category;
      $('#pubVersion').value = mod.version || '';
      $('#pubTitle').value = mod.title;
      $('#pubDesc').value = mod.desc;
      $('#pubDescCount').textContent = mod.desc.length;
      $('#pubCover').value = mod.cover || '';
      if (mod.cover) { $('#pubCoverPreview').src = mod.cover; $('#pubCoverPreview').classList.add('has-cover'); }
      $('#pubTags').value = (mod.tags || []).join(', ');
      draftFiles = (mod.files || []).slice();
      if (mod.download && !draftFiles.find(f => f.url === mod.download)) draftFiles.unshift({ type:'link', name: mod.download, url: mod.download });
      draftImages = (mod.images || []).slice();
      draftVideos = (mod.videos || []).filter(Boolean).map(v => typeof v === 'string' ? { type: 'link', name: v, url: v } : { ...v });
      renderDraftFiles(); renderDraftImages(); renderDraftVideos();
      form.querySelector('button[type=submit]').textContent = t('pub_save');
    } else {
      $('.modal-head h2').textContent = t('pub_title');
      form.querySelector('button[type=submit]').textContent = t('pub_submit');
    }
    openModal('publishModal');
  }
  async function handlePublish(e) {
    e.preventDefault();
    if (!currentUser) return;
    const category = $('#pubCategory').value;
    const title = $('#pubTitle').value.trim();
    const desc = $('#pubDesc').value.trim();
    const coverInput = $('#pubCover').value.trim();
    const tags = $('#pubTags').value.split(/[,，]/).map(x => x.trim()).filter(Boolean).slice(0, 6);
    $('#publishError').hidden = true;
    if (!category) return showError('#publishError', '请选择模组分类');
    if (!title) return showError('#publishError', '请输入模组名称');
    if (!desc) return showError('#publishError', '请输入模组简介');
    if (draftFiles.some(f => f.uploading)) return showError('#publishError', '文件还在上传中，请稍候');
    if (draftVideos.some(v => v.uploading)) return showError('#publishError', '视频还在上传中，请稍候');
    const validFiles = draftFiles.filter(f => f.url);
    const validVideos = draftVideos.filter(v => v && v.url && /^https?:\/\//i.test(v.url))
      .map(v => ({ type: v.type === 'file' ? 'file' : 'link', name: v.name || '', url: v.url }));
    const primaryDownload = validFiles[0] ? validFiles[0].url : '';
    let cover = coverInput;
    if (pendingCover) {
      const url = await uploadFile('mod-images/' + uid() + '-cover.jpg', pendingCover);
      if (url) cover = url;
      else if (!cover) return showError('#publishError', '封面上传失败，请填写封面图片链接');
    }
    const version = $('#pubVersion').value.trim();
    const data = {
      category, title, desc, cover, tags, version,
      files: validFiles, images: draftImages.filter(Boolean), videos: validVideos, download: primaryDownload,
    };
    let videosDropped = false;
    if (editingModId) {
      const mod = mods.find(m => m.id === editingModId);
      if (mod && mod.authorId === currentUser.id) {
        const patch = { category, title, description: desc, download: primaryDownload, cover, tags, version, files: validFiles, images: data.images, videos: validVideos, updated_at: Date.now() };
        try { videosDropped = !(await dbSaveMod('update', mod.id, patch, validVideos.length)); }
        catch (err) { return showError('#publishError', '保存失败：' + err.message); }
        Object.assign(mod, data, { updatedAt: Date.now() });
        if (videosDropped) mod.videos = [];
        toast(t('pub_save') + (videosDropped ? '（视频未保存：请先执行 supabase-upgrade-v4.sql）' : ' ✓'), videosDropped);
      }
    } else {
      const newMod = {
        id: uid(), ...data,
        authorId: currentUser.id, authorName: currentUser.name, authorAvatar: currentUser.avatar,
        downloads: 0, likes: 0, likedBy: [], createdAt: Date.now(),
      };
      try { videosDropped = !(await dbSaveMod('insert', null, modToRow(newMod), validVideos.length)); }
      catch (err) { return showError('#publishError', '发布失败：' + err.message); }
      if (videosDropped) newMod.videos = [];
      mods.unshift(newMod);
      await pushNotificationsForFollowers(newMod);
      toast(videosDropped ? '模组已发布，但视频未保存：请先在 Supabase 执行 supabase-upgrade-v4.sql' : '模组发布成功！已关注你的玩家会收到通知', videosDropped);
    }
    closeModal('publishModal'); renderAll();
  }
  // 保存 mod 行；若数据库还没有 videos 字段（未执行 v4 SQL），自动去掉 videos 重试，避免整条发布失败
  // 返回 true 表示视频字段已保存到数据库
  async function dbSaveMod(action, id, row, videoCount) {
    try {
      if (action === 'insert') await dbInsert('mods', row);
      else await dbUpdate('mods', id, row);
      return true;
    } catch (err) {
      const msg = String(err && err.message || '');
      const hasVideosCol = Object.prototype.hasOwnProperty.call(row, 'videos');
      if (hasVideosCol && /videos/i.test(msg)) {
        const { videos, ...rest } = row;
        if (action === 'insert') await dbInsert('mods', rest);
        else await dbUpdate('mods', id, rest);
        return videoCount === 0; // 无视频时不算丢数据
      }
      throw err;
    }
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
    closeAllModals(); renderAll(); toast(t('detail_delete') + ' ✓');
  }

  /* ---------- 详情 ---------- */
  function isLiked(mod) { return !!(currentUser && (mod.likedBy || []).includes(currentUser.id)); }
  function downloadButtonsHTML(m) {
    const list = (m.files && m.files.length) ? m.files : (m.download ? [{ type:'link', name:m.download, url:m.download }] : []);
    if (!list.length) return `<span class="btn btn-ghost" style="cursor:default">${escapeHtml(t('detail_no_download'))}</span>`;
    return list.map(f => {
      const label = f.type === 'file' ? '📦 ' + escapeHtml(f.name || '下载文件') : '🔗 ' + escapeHtml(f.name || '打开链接');
      return `<a class="btn btn-primary" href="${escapeHtml(f.url)}" target="_blank" rel="noopener noreferrer" data-download="${m.id}">${label}</a>`;
    }).join('');
  }
  // 视频渲染：B站 / YouTube 用内嵌播放器，直链/上传文件用 <video>，其余显示为跳转卡片
  function videoHTML(v) {
    const url = typeof v === 'string' ? v : (v && v.url) || '';
    const name = typeof v === 'string' ? '' : (v && v.name) || '';
    if (!/^https?:\/\//i.test(url)) return '';
    const bv = url.match(/bilibili\.com\/video\/(BV[0-9A-Za-z]+)/i);
    if (bv) {
      return `<div class="video-frame"><iframe src="https://player.bilibili.com/player.html?bvid=${bv[1]}&autoplay=0" title="Bilibili 视频" scrolling="no" frameborder="0" allowfullscreen loading="lazy" referrerpolicy="no-referrer"></iframe></div>`;
    }
    const yt = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/i);
    if (yt) {
      return `<div class="video-frame"><iframe src="https://www.youtube.com/embed/${yt[1]}" title="YouTube 视频" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen loading="lazy" referrerpolicy="no-referrer"></iframe></div>`;
    }
    if (/\.(mp4|webm|mov|m4v|ogv)(\?|#|$)/i.test(url) || /\/storage\/v1\/object\/public\/mod-videos\//i.test(url)) {
      return `<div class="video-frame"><video src="${escapeHtml(url)}" controls preload="metadata" playsinline></video></div>`;
    }
    return `<a class="video-link-card" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer"><span class="vl-icon">🎬</span><span class="vl-info"><strong>${escapeHtml(name || '视频链接')}</strong><small>${escapeHtml(url)}</small></span><span class="vl-go">↗</span></a>`;
  }
  function openDetail(id) {
    const m = mods.find(x => x.id === id);
    if (!m) return;
    currentDetailId = id;
    const cat = getCat(m.category);
    const tags = (m.tags || []).map(t2 => `<span class="mod-tag">#${escapeHtml(t2)}</span>`).join('');
    const liked = isLiked(m);
    const images = (m.images || []).filter(Boolean);
    const videos = (m.videos || []).filter(Boolean).map(videoHTML).filter(Boolean);
    $('#detailContent').innerHTML = `
      <div class="detail-cover" style="--cover-bg:${cat.bg}">${coverHTML(m)}</div>
      <div class="detail-header">
        <div>
          <h2>${escapeHtml(m.title)}</h2>
          <div class="detail-meta-line">
            <span class="detail-badge" style="--cat-color:${cat.color}">${cat.icon} ${escapeHtml(catName(cat))}</span>
            ${m.version ? `<span>🏷️ ${escapeHtml(m.version)}</span>` : ''}
            <span>📅 ${formatDate(m.createdAt)}</span>
            <span>⬇️ ${formatNum(m.downloads||0)}</span>
            <span>❤️ ${formatNum(m.likes||0)}</span>
          </div>
        </div>
      </div>
      <div class="detail-author-box" data-user="${m.authorId}" style="cursor:pointer" title="${escapeHtml(t('detail_author_tip'))}">
        <img src="${escapeHtml(m.authorAvatar || defaultAvatar(m.authorName))}" alt="">
        <div><strong>${escapeHtml(m.authorName)}</strong><span>${escapeHtml(t('detail_author_tip'))}</span></div>
      </div>
      <div class="detail-section"><h3>📝 ${escapeHtml(t('detail_desc'))}</h3><div class="detail-desc-text">${escapeHtml(m.desc).replace(/\n/g,'<br>')}</div></div>
      ${tags ? `<div class="detail-section"><h3>🏷️ ${escapeHtml(t('detail_tags'))}</h3><div class="mod-tags">${tags}</div></div>` : ''}
      ${images.length ? `<div class="detail-section"><h3>🖼️ ${escapeHtml(t('detail_images'))}</h3><div class="detail-gallery">${images.map(src => `<img src="${escapeHtml(src)}" alt="展示图" loading="lazy">`).join('')}</div></div>` : ''}
      ${videos.length ? `<div class="detail-section"><h3>🎬 ${escapeHtml(t('detail_videos'))}（${videos.length}）</h3><div class="detail-video-grid">${videos.join('')}</div></div>` : ''}
      <div class="detail-section"><h3>⬇️ ${escapeHtml(t('detail_files'))}</h3><div class="detail-downloads">${downloadButtonsHTML(m)}</div></div>
      <div class="detail-actions">
        <button class="btn btn-outline ${liked ? 'liked' : ''}" data-like="${m.id}" style="${liked ? 'border-color:var(--red);color:var(--red)' : ''}">${liked ? '❤️ ' + escapeHtml(t('detail_liked')) : '🤍 ' + escapeHtml(t('detail_like'))}</button>
        ${currentUser && m.authorId === currentUser.id ? `<button class="btn btn-ghost" data-edit="${m.id}">✏️ ${escapeHtml(t('detail_edit'))}</button><button class="btn btn-ghost" data-delete="${m.id}" style="color:var(--red)">🗑️ ${escapeHtml(t('detail_delete'))}</button>` : ''}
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
    viewingUserId = userId; renderUserProfile(); openModal('userModal');
  }

  /* ---------- 搜索玩家 ---------- */
  function openFindPlayer() {
    openModal('findPlayerModal');
    $('#findPlayerInput').value = '';
    renderFindPlayer('');
    setTimeout(() => $('#findPlayerInput').focus(), 50);
  }
  function renderFindPlayer(query) {
    const box = $('#findPlayerResults');
    const q = (query || '').trim().toLowerCase();
    // 搜玩家本人：昵称/地区/状态匹配；排除官方系统账号
    let list = users.filter(u => !u.isOfficial);
    if (q) list = list.filter(u => `${u.name} ${u.region || ''} ${u.status || ''}`.toLowerCase().includes(q));
    // 有 mod 的排前面，其次粉丝多、名字接近的
    list.sort((a, b) => {
      const ma = mods.filter(m => m.authorId === a.id).length;
      const mb = mods.filter(m => m.authorId === b.id).length;
      if (ma !== mb) return mb - ma;
      return a.name.localeCompare(b.name, uiLang);
    });
    if (!list.length) {
      box.innerHTML = `<div class="find-player-empty">🔍 ${escapeHtml(t('find_player_empty'))}</div>`;
      return;
    }
    box.innerHTML = list.map(u => {
      const cnt = mods.filter(m => m.authorId === u.id).length;
      const followers = users.filter(x => (x.following || []).includes(u.id)).length;
      return `<div class="find-player-item" data-find-user="${u.id}" tabindex="0">
        <img src="${escapeHtml(u.avatar || defaultAvatar(u.name))}" alt="">
        <div class="fp-main"><strong>${escapeHtml(u.name)}</strong><span>${cnt} ${escapeHtml(t('find_player_count'))} · ${followers} ${escapeHtml(t('find_player_followers'))}</span></div>
        <span class="fp-arrow">›</span>
      </div>`;
    }).join('');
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
    const country = u.country ? t('country_' + u.country.toLowerCase()) || u.country : '';
    $('#userContent').innerHTML = `
      <div class="profile-header">
        <img class="profile-avatar" src="${escapeHtml(u.avatar || defaultAvatar(u.name))}" alt="头像">
        <div class="profile-info">
          <h2>${escapeHtml(u.name)}</h2>
          <p>📍 ${escapeHtml(u.region || t('profile_region'))} ${country ? '· ' + escapeHtml(country) : ''} · ${escapeHtml(u.status || t('profile_status'))}</p>
        </div>
      </div>
      <div class="user-stats-line">
        <span><strong>${theirMods.length}</strong> ${escapeHtml(t('stat_mods'))}</span>
        <span><strong>${followers}</strong> 粉丝</span>
        <span><strong>${followingCount}</strong> 关注中</span>
      </div>
      <div style="text-align:center;margin:18px 0">${btn}</div>
      ${linksHTML(u)}
      <h3 class="profile-subtitle">📦 TA ${escapeHtml(t('profile_my_mods'))}（${theirMods.length}）</h3>
      <div class="profile-mod-list">
        ${theirMods.length ? theirMods.map(m => {
          const cat = getCat(m.category);
          return `<div class="profile-mod-item" data-user-mod="${m.id}" style="cursor:pointer">
            ${m.cover ? `<img src="${escapeHtml(m.cover)}" alt="">` : `<div class="pi-emoji">${cat.icon}</div>`}
            <div class="pi-main"><strong>${escapeHtml(m.title)}</strong><span>${escapeHtml(catName(cat))} · ${formatDate(m.createdAt)}</span></div>
          </div>`;
        }).join('') : '<p style="color:var(--muted);text-align:center;padding:16px">TA 还没有发布模组</p>'}
      </div>`;
  }

  /* ---------- 玩家链接 ---------- */
  function renderDraftLinks() {
    const box = $('#profileLinksList');
    if (!box) return;
    box.innerHTML = draftLinks.map((lk, i) => `
      <div class="plink-row" data-link-row="${i}">
        <input class="plink-label" type="text" value="${escapeHtml(lk.label || '')}" placeholder="${escapeHtml(t('profile_link_label'))}" data-link-label="${i}">
        <input class="plink-url" type="url" value="${escapeHtml(lk.url || '')}" placeholder="${escapeHtml(t('profile_link_url'))}" data-link-url="${i}">
        <button type="button" class="icon-btn plink-del" data-link-del="${i}" title="删除">✕</button>
      </div>`).join('');
  }
  function linksHTML(user) {
    const links = (user.links || []).filter(l => l && l.url);
    if (!links.length) return '';
    return `<div class="profile-links">
      <h3 class="profile-subtitle">🔗 ${escapeHtml(t('profile_links'))}</h3>
      <div class="profile-links-list">
        ${links.map(l => {
          let url = String(l.url).trim();
          if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
          return `<a class="profile-link-chip" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">🔗 ${escapeHtml(l.label || url)}</a>`;
        }).join('')}
      </div>
    </div>`;
  }

  /* ---------- 个人中心 ---------- */
  function openProfile() { if (!requireLogin()) return; renderProfile(); openModal('profileModal'); }
  function renderProfile(editMode = false, focusField = null) {
    if (!currentUser) return;
    const myMods = mods.filter(m => m.authorId === currentUser.id).sort((a,b) => b.createdAt - a.createdAt);
    const joinDate = formatDate(currentUser.createdAt);
    const followers = users.filter(u => (u.following || []).includes(currentUser.id)).length;
    const listHTML = myMods.length ? myMods.map(m => {
      const cat = getCat(m.category);
      return `<div class="profile-mod-item">
        ${m.cover ? `<img src="${escapeHtml(m.cover)}" alt="">` : `<div class="pi-emoji">${cat.icon}</div>`}
        <div class="pi-main"><strong>${escapeHtml(m.title)}</strong><span>${escapeHtml(catName(cat))} · ⬇ ${formatNum(m.downloads||0)} · ${formatDate(m.createdAt)}</span></div>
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
          </label>
          <div class="avatar-hint"><strong>${escapeHtml(t('avatar_title'))}</strong><span>${escapeHtml(t('avatar_hint'))}</span></div>
          <input id="profileAvatarInput" type="file" accept="image/*" hidden>
        </div>
        <div class="form-group"><label for="profileNameInput">${escapeHtml(t('label_name'))}</label><input id="profileNameInput" type="text" value="${escapeHtml(currentUser.name)}" maxlength="24"></div>
        <div class="form-group"><label for="profileRegionInput">📍 ${escapeHtml(t('profile_region'))}</label><input id="profileRegionInput" type="text" value="${escapeHtml(currentUser.region || '')}" placeholder="例如：广东" maxlength="30"></div>
        <div class="form-group"><label for="profileStatusInput">💬 ${escapeHtml(t('profile_status'))}</label><input id="profileStatusInput" type="text" value="${escapeHtml(currentUser.status || '')}" placeholder="想说点什么？" maxlength="60"></div>
        <div class="form-group">
          <label>🔗 ${escapeHtml(t('profile_links'))}</label>
          <small class="field-hint">${escapeHtml(t('profile_links_hint'))}</small>
          <div id="profileLinksList" class="plink-list"></div>
          <button type="button" class="btn btn-outline btn-sm" id="profileLinkAdd">${escapeHtml(t('profile_link_add'))}</button>
        </div>
        <div style="display:flex;gap:10px;justify-content:flex-end">
          <button class="btn btn-ghost" data-profile-cancel>${escapeHtml(t('profile_cancel'))}</button>
          <button class="btn btn-primary" data-profile-save>${escapeHtml(t('profile_save'))}</button>
        </div>
      </div>`;
    }
    $('#profileContent').innerHTML = `
      <div class="profile-header">
        <img class="profile-avatar" src="${escapeHtml(currentUser.avatar)}" alt="头像">
        <div class="profile-info"><h2>${escapeHtml(currentUser.name)}</h2><p>📧 ${escapeHtml(currentUser.email)} · 加入于 ${joinDate}</p></div>
        <button class="btn btn-outline" data-profile-edit-mode style="margin-left:auto">✏️ ${escapeHtml(t('profile_edit'))}</button>
      </div>
      <div class="user-stats-line">
        <span><strong>${myMods.length}</strong> ${escapeHtml(t('stat_mods'))}</span>
        <span><strong>${followers}</strong> 粉丝</span>
        <span><strong>${(currentUser.following||[]).length}</strong> 关注中</span>
        <span>💬 ${escapeHtml(currentUser.status || t('profile_status'))}</span>
      </div>
      ${formHTML}
      ${linksHTML(currentUser)}
      <h3 class="profile-subtitle">📦 ${escapeHtml(t('profile_my_mods'))}（${myMods.length}）</h3>
      <div class="profile-mod-list">${listHTML}</div>`;
    if (editMode) {
      draftLinks = (currentUser.links || []).map(l => ({ label: l.label || '', url: l.url || '' }));
      renderDraftLinks();
    }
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
    const links = draftLinks
      .map(l => ({ label: (l.label || '').trim(), url: (l.url || '').trim() }))
      .filter(l => l.url);
    try {
      await dbUpdate('users', currentUser.id, { name, region, status, avatar, links });
      const jobs = [];
      mods.filter(m => m.authorId === currentUser.id).forEach(m => jobs.push(dbUpdate('mods', m.id, { author_name: name, author_avatar: avatar })));
      notifications.filter(n => n.fromUserId === currentUser.id).forEach(n => jobs.push(dbUpdate('notifications', n.id, { from_name: name, from_avatar: avatar })));
      await Promise.all(jobs);
    } catch (e) { toast('保存失败，请重试', true); return; }
    currentUser.name = name; currentUser.region = region; currentUser.status = status; currentUser.avatar = avatar; currentUser.links = links;
    mods.forEach(m => { if (m.authorId === currentUser.id) { m.authorName = name; m.authorAvatar = avatar; } });
    notifications.forEach(n => { if (n.fromUserId === currentUser.id) { n.fromName = name; n.fromAvatar = avatar; } });
    profileAvatar = null; renderAll(); renderProfile(false); toast(t('profile_save') + ' ✓');
  }

  /* ---------- 设置 ---------- */
  function openSettings() {
    if (!requireLogin()) return;
    const langSel = $('#setLanguage');
    langSel.innerHTML = Object.keys(window.I18N).map(k => `<option value="${k}">${window.I18N[k].flag} ${window.I18N[k].langName}</option>`).join('');
    const countrySel = $('#setCountry');
    countrySel.innerHTML = '<option value="">—</option>' + COUNTRIES.map(c => `<option value="${c}">${escapeHtml(t('country_' + c.toLowerCase()))}</option>`).join('');
    const tzSel = $('#setTimezone');
    tzSel.innerHTML = TIMEZONES.map(([v, k]) => `<option value="${v}">${escapeHtml(t(k))}</option>`).join('');
    langSel.value = currentUser.language || 'zh-CN';
    countrySel.value = currentUser.country || '';
    tzSel.value = currentUser.timezone || 'Asia/Shanghai';
    $('#settingsEmail').textContent = currentUser.email || '—';
    $('#settingsError').hidden = true;
    openModal('settingsModal');
  }
  async function saveSettings() {
    const language = $('#setLanguage').value;
    const country = $('#setCountry').value;
    const timezone = $('#setTimezone').value;
    $('#settingsError').hidden = true;
    try {
      await dbUpdate('users', currentUser.id, { language, country, timezone });
    } catch (e) { return showError('#settingsError', '保存失败：' + e.message); }
    currentUser.language = language; currentUser.country = country; currentUser.timezone = timezone;
    uiLang = language; applyI18n(); renderAll();
    if (currentDetailId) openDetail(currentDetailId);
    closeModal('settingsModal');
    toast(t('settings_save') + ' ✓');
  }

  /* ---------- 语言面板 ---------- */
  function toggleLangPanel() {
    const p = $('#langPanel');
    if (!p.hidden) { p.hidden = true; return; }
    $('#notifPanel').hidden = true;
    $('#langList').innerHTML = Object.keys(window.I18N).map(k => {
      const d = window.I18N[k];
      return `<button class="lang-item ${k === currentLang() ? 'active' : ''}" data-lang="${k}"><span class="li-flag">${d.flag}</span><span class="li-name">${escapeHtml(d.langName)}</span>${k === currentLang() ? '<span class="li-check">✓</span>' : ''}</button>`;
    }).join('');
    p.hidden = false;
  }
  async function switchLang(code) {
    if (!window.I18N[code]) return;
    uiLang = code;
    if (currentUser) {
      try { await dbUpdate('users', currentUser.id, { language: code }); currentUser.language = code; } catch (e) {}
    }
    applyI18n(); renderAll();
    if (currentDetailId && !$('#detailModal').hidden) openDetail(currentDetailId);
    $('#langPanel').hidden = true;
    toast('🌐 ' + window.I18N[code].langName);
  }

  /* ---------- 切换账号 ---------- */
  // 邮箱脱敏：避免把全站用户的完整邮箱暴露给任何打开页面的人
  function maskEmail(email) {
    const e = String(email || '');
    const at = e.indexOf('@');
    if (at <= 1) return e ? '***' : '';
    const name = e.slice(0, at), domain = e.slice(at);
    return name.charAt(0) + '***' + name.charAt(name.length - 1) + domain;
  }
  let pendingSwitchUserId = null;
  function renderSwitchList(query = '') {
    const known = readKnownAccounts();
    const q = query.trim().toLowerCase();
    const list = known.filter(k => !q || (k.name || '').toLowerCase().includes(q) || (k.email || '').toLowerCase().includes(q));
    if (!list.length) {
      $('#switchList').innerHTML = `<div class="switch-empty">${q ? '没有匹配的账号' : '还没有在本机登录过的账号，请先登录一次'}</div>`;
      return;
    }
    $('#switchList').innerHTML = list.map(k => `
      <button class="switch-item ${currentUser && k.id === currentUser.id ? 'current' : ''}" data-switch-user="${escapeHtml(k.id)}">
        <img src="${escapeHtml(k.avatar || defaultAvatar(k.name))}" alt="">
        <span class="switch-info"><strong>${escapeHtml(k.name)}</strong><small>${escapeHtml(maskEmail(k.email))}</small></span>
        ${currentUser && k.id === currentUser.id ? '<span class="switch-tag">当前</span>' : ''}
      </button>`).join('');
  }
  function openSwitchAccount() {
    rememberAccount(currentUser); // 确保当前账号在列表中
    pendingSwitchUserId = null;
    $('#switchList').hidden = false;
    $('#switchVerify').hidden = true;
    $('#switchVerifyError').hidden = true;
    $('#switchVerifyPw').value = '';
    $('#switchSearch').value = '';
    renderSwitchList();
    openModal('switchModal');
    setTimeout(() => { const el = $('#switchSearch'); if (el) el.focus(); }, 50);
  }
  // 点击账号：进入密码验证步骤，绝不直接切换（防止任意人一键冒充他人账号）
  function beginSwitch(userId) {
    const known = readKnownAccounts().find(k => k.id === userId);
    const u = getUser(userId);
    if (!known && !u) return;
    if (currentUser && userId === currentUser.id) return toast('当前已是该账号');
    if (!u) return toast('该账号数据暂不可用，请稍后重试', true);
    pendingSwitchUserId = userId;
    $('#switchList').hidden = true;
    $('#switchVerify').hidden = false;
    $('#switchVerifyError').hidden = true;
    $('#switchVerifyPw').value = '';
    $('#switchVerifyHint').textContent = '请输入「' + (known?.name || u.name) + '」的密码以确认身份';
    setTimeout(() => { const el = $('#switchVerifyPw'); if (el) el.focus(); }, 50);
  }
  function cancelSwitch() {
    pendingSwitchUserId = null;
    $('#switchVerify').hidden = true;
    $('#switchList').hidden = false;
    $('#switchVerifyPw').value = '';
    $('#switchVerifyError').hidden = true;
  }
  // 确认切换：必须校验目标账号密码哈希，验证通过才写入 session
  async function switchToAccount() {
    const u = pendingSwitchUserId ? getUser(pendingSwitchUserId) : null;
    if (!u) return;
    const pw = $('#switchVerifyPw').value;
    $('#switchVerifyError').hidden = true;
    if (!pw) return showError('#switchVerifyError', '请输入密码');
    // 拉取最新用户，避免使用过期的哈希校验
    await refreshUsersFromDB();
    const fresh = getUser(u.id) || u;
    const hash = await hashPassword(pw);
    if (!fresh.passwordHash || fresh.passwordHash !== hash) {
      return showError('#switchVerifyError', '密码错误，无法切换账号');
    }
    currentUser = fresh; saveSession(); rememberAccount(fresh);
    uiLang = fresh.language || 'zh-CN'; applyI18n();
    pendingSwitchUserId = null;
    closeAllModals(); renderAll();
    toast('已切换到：' + fresh.name);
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
      resizeImage(e.target.files[0], 160, data => {
        pendingAvatar = data;
        if (data) { $('#regAvatarPreview').src = data; $('#regAvatarPreview').classList.add('has-avatar'); $('.avatar-plus').style.display = 'none'; }
      });
    };

    $('#userMenuBtn').onclick = e => { e.stopPropagation(); $('#langPanel').hidden = true; $('#userDropdown').hidden = !$('#userDropdown').hidden; };
    document.addEventListener('click', () => { $('#userDropdown').hidden = true; });
    $('#userDropdown').onclick = e => e.stopPropagation();
    $$('#userDropdown button').forEach(btn => btn.onclick = () => {
      const action = btn.dataset.action;
      $('#userDropdown').hidden = true;
      if (action === 'profile') { openProfile(); renderProfile(true); }
      if (action === 'settings') openSettings();
      if (action === 'mymods') openProfile();
      if (action === 'switch') openSwitchAccount();
      if (action === 'logout') handleLogout();
      if (action === 'delete') handleDeleteAccount();
    });

    $('#langBtn').onclick = e => { e.stopPropagation(); $('#notifPanel').hidden = true; toggleLangPanel(); };
    $('#langPanel').onclick = e => e.stopPropagation();
    document.addEventListener('click', () => { $('#langPanel').hidden = true; });
    $('#langList').onclick = e => { const item = e.target.closest('[data-lang]'); if (item) switchLang(item.dataset.lang); };

    $('#bellBtn').onclick = e => {
      e.stopPropagation();
      if (!requireLogin()) return;
      $('#langPanel').hidden = true;
      const p = $('#notifPanel'); p.hidden = !p.hidden;
      if (!p.hidden) renderNotifPanel();
    };
    $('#notifPanel').onclick = e => e.stopPropagation();
    document.addEventListener('click', () => { $('#notifPanel').hidden = true; });
    $('#notifClear').onclick = () => { markAllNotifsRead(); toast(t('notif_clear')); };
    $('#notifList').onclick = e => {
      const item = e.target.closest('[data-notif]');
      if (!item) return;
      markNotifRead(item.dataset.notif);
      $('#notifPanel').hidden = true;
      openDetail(item.dataset.mod);
    };

    $('#searchInput').oninput = e => { searchQuery = e.target.value; renderMods(); };
    $('#sortSelect').onchange = e => { sortBy = e.target.value; renderMods(); };
    if ($('#findPlayerBtn')) {
      $('#findPlayerBtn').onclick = openFindPlayer;
      $('#findPlayerInput').oninput = e => renderFindPlayer(e.target.value);
      $('#findPlayerResults').onclick = e => {
        const item = e.target.closest('[data-find-user]');
        if (!item) return;
        closeModal('findPlayerModal');
        openUserProfile(item.dataset.findUser);
      };
      $('#findPlayerResults').onkeydown = e => {
        if (e.key !== 'Enter') return;
        const item = e.target.closest('[data-find-user]');
        if (item) { closeModal('findPlayerModal'); openUserProfile(item.dataset.findUser); }
      };
    }
    $('#categoryTabs').onclick = e => {
      const tab = e.target.closest('[data-cat]'); if (!tab) return;
      activeCategory = tab.dataset.cat; renderCategories(); renderMods();
      $('#explore').scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    $('#categoryCards').onclick = e => {
      const card = e.target.closest('[data-cat]'); if (!card) return;
      activeCategory = card.dataset.cat; renderCategories(); renderMods();
      $('#explore').scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    $('#modGrid').onclick = e => {
      const author = e.target.closest('[data-user]');
      if (author) { openUserProfile(author.dataset.user); return; }
      const card = e.target.closest('.mod-card');
      if (card) openDetail(card.dataset.id);
    };
    $('#modGrid').onkeydown = e => { if (e.key === 'Enter') { const card = e.target.closest('.mod-card'); if (card) openDetail(card.dataset.id); } };

    $('#pubDesc').oninput = e => $('#pubDescCount').textContent = e.target.value.length;
    $('#publishForm').onsubmit = handlePublish;
    $('#addLinkBtn').onclick = addLinkRow;
    $('#addFileBtn').onclick = () => $('#pubFileInput').click();
    $('#pubFileInput').onchange = e => { addFiles(e.target.files); e.target.value = ''; };
    $('#addImageBtn').onclick = () => $('#pubImageInput').click();
    $('#pubImageInput').onchange = e => { addImages(e.target.files); e.target.value = ''; };
    $('#downloadList').onclick = e => {
      const del = e.target.closest('[data-del-file]');
      if (del) { draftFiles.splice(+del.dataset.delFile, 1); renderDraftFiles(); }
    };
    $('#imageList').onclick = e => {
      const del = e.target.closest('[data-del-img]');
      if (del) { draftImages.splice(+del.dataset.delImg, 1); renderDraftImages(); }
    };
    if ($('#addVideoBtn')) {
      $('#addVideoBtn').onclick = () => $('#pubVideoInput').click();
      $('#pubVideoInput').onchange = e => { addVideos(e.target.files); e.target.value = ''; };
      $('#addVideoLinkBtn').onclick = addVideoLinkRow;
      $('#videoList').onclick = e => {
        const del = e.target.closest('[data-del-video]');
        if (del) { draftVideos.splice(+del.dataset.delVideo, 1); renderDraftVideos(); }
      };
    }
    $('#pubCoverFile').onchange = e => {
      resizeImage(e.target.files[0], 480, data => {
        pendingCover = data;
        if (data) { $('#pubCoverPreview').src = data; $('#pubCoverPreview').classList.add('has-cover'); }
      });
    };
    $('#pubCover').oninput = e => { if (e.target.value.trim()) { pendingCover = null; $('#pubCoverPreview').src = e.target.value; $('#pubCoverPreview').classList.add('has-cover'); } };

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
      if (item) beginSwitch(item.dataset.switchUser);
    };
    $('#switchSearch').addEventListener('input', e => renderSwitchList(e.target.value));
    $('#switchVerifyBtn').onclick = switchToAccount;
    $('#switchVerifyCancel').onclick = cancelSwitch;
    $('#switchVerifyPw').addEventListener('keydown', e => { if (e.key === 'Enter') switchToAccount(); });
    $('#settingsSaveBtn').onclick = saveSettings;
    $('#profileContent').onclick = e => {
      const t2 = e.target;
      if (t2.closest('[data-profile-edit-mode]')) { profileAvatar = null; renderProfile(true); }
      if (t2.closest('[data-profile-cancel]')) { profileAvatar = null; renderProfile(false); }
      if (t2.closest('[data-profile-save]')) saveProfile();
      if (t2.closest('#profileLinkAdd')) { draftLinks.push({ label: '', url: '' }); renderDraftLinks(); }
      const linkDel = t2.closest('[data-link-del]');
      if (linkDel) { draftLinks.splice(+linkDel.dataset.linkDel, 1); renderDraftLinks(); }
      const detail = t2.closest('[data-profile-detail]');
      if (detail) openDetail(detail.dataset.profileDetail);
      const edit = t2.closest('[data-profile-edit]');
      if (edit) { const m = mods.find(x => x.id === edit.dataset.profileEdit); openPublish(m); }
      const del = t2.closest('[data-profile-delete]');
      if (del) deleteMod(del.dataset.profileDelete);
      if (t2.closest('[data-open-publish]')) openPublish();
    };
    $('#profileContent').onchange = e => {
      if (e.target.id === 'profileAvatarInput') {
        resizeImage(e.target.files[0], 160, data => {
          if (data) { profileAvatar = data; $('#profileAvatarPreview').src = data; }
        });
      }
    };
    $('#profileContent').oninput = e => {
      const labelEl = e.target.closest('[data-link-label]');
      if (labelEl) { draftLinks[+labelEl.dataset.linkLabel].label = labelEl.value; return; }
      const urlEl = e.target.closest('[data-link-url]');
      if (urlEl) { draftLinks[+urlEl.dataset.linkUrl].url = urlEl.value; return; }
    };
    document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeAllModals(); $('#userDropdown').hidden = true; } });
  }

  /* ---------- 初始化 ---------- */
  async function init() {
    applyI18n();
    try { bindEvents(); }
    catch (e) { console.error('事件绑定异常（请确认 index.html 与 app.js 版本一致）', e); }
    renderAll();
    try { await loadData(); }
    catch (e) { console.error('数据加载异常', e); offline = true; }
    applyI18n();
    loading = false;
    renderAll();
    if (offline) toast('无法连接数据库，请检查网络后刷新', true);
  }
  init();
})();
