
(() => {
  'use strict';

  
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
    const method = opts.method || 'GET';
    const once = async () => {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 10000) : null;
      try {
        return await fetch(SB.url + '/rest/v1/' + path, {
          method,
          headers: sbHeaders(opts.headers || {}),
          body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
          signal: ctrl ? ctrl.signal : undefined,
        });
      } finally { if (timer) clearTimeout(timer); }
    };
    // 仅 GET 做一次失败重试，避免冷启动/网络抖动/5xx 直接判离线；写操作不重试防止重复提交
    const tries = method === 'GET' ? 2 : 1;
    let res;
    for (let i = 0; i < tries; i++) {
      try {
        res = await once();
        if (!res.ok && res.status >= 500 && i < tries - 1) { await new Promise(r => setTimeout(r, 300)); continue; }
        break;
      } catch (e) {
        if (i === tries - 1) throw e;
        await new Promise(r => setTimeout(r, 300));
      }
    }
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
  const DB_PAGE = 1000;
  async function dbFetchAll(table) {
    const out = [];
    for (let from = 0; from < DB_PAGE * 500; from += DB_PAGE) {
      const chunk = await sbRequest(table + '?select=*&order=id.asc&limit=' + DB_PAGE + '&offset=' + from);
      if (!Array.isArray(chunk) || !chunk.length) break;
      for (let i = 0; i < chunk.length; i++) out.push(chunk[i]);
      if (chunk.length < DB_PAGE) break;
    }
    return out;
  }
  const missingTables = new Set();
  async function fetchOptional(table) {
    if (missingTables.has(table)) return null;
    try { return await dbFetchAll(table); }
    catch (e) {
      if (/\(404\)|does not exist|schema cache/i.test(e.message || '')) missingTables.add(table);
      return null;
    }
  }
  const NEW_COLS_BY_TABLE = {
    users: ['approved'],
    mods: ['status', 'reject_reason', 'reviewed_at', 'is_repost', 'repost_source'],
    notifications: ['type', 'reason'],
  };
  function isSchemaErr(err) {
    const m = String(err && err.message || '').toLowerCase();
    return /column|schema cache|42703|pgrst204|could not find/.test(m);
  }
  function nextStripped(table, obj) {
    const cols = NEW_COLS_BY_TABLE[table] || [];
    for (let i = cols.length - 1; i >= 0; i--) {
      if (Object.prototype.hasOwnProperty.call(obj, cols[i])) {
        const out = { ...obj };
        delete out[cols[i]];
        return out;
      }
    }
    return null;
  }
  async function dbInsert(table, row) {
    let cur = row;
    for (;;) {
      try { return await sbRequest(table, { method: 'POST', body: cur, headers: REP }); }
      catch (e) { if (!isSchemaErr(e)) throw e; const n = nextStripped(table, cur); if (!n) throw e; cur = n; }
    }
  }
  const dbUpsert = (table, row) => sbRequest(table, { method: 'POST', body: row, headers: UPSERT });
  async function dbUpdate(table, id, patch) {
    let cur = patch;
    for (;;) {
      try { return await sbRequest(table + '?id=eq.' + encodeURIComponent(id), { method: 'PATCH', body: cur, headers: REP }); }
      catch (e) { if (!isSchemaErr(e)) throw e; const n = nextStripped(table, cur); if (!n) throw e; cur = n; }
    }
  }
  const dbDelete = (table, id) => sbRequest(table + '?id=eq.' + encodeURIComponent(id), { method: 'DELETE', headers: REP });
  const dbDeleteWhere = (table, col, val) => sbRequest(table + '?' + col + '=eq.' + encodeURIComponent(val), { method: 'DELETE', headers: REP });

  
  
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

  
  function rowToUser(r) {
    return {
      id: r.id, name: r.name, email: r.email || '', passwordHash: r.password_hash || '',
      avatar: r.avatar || defaultAvatar(r.name), region: r.region || '', status: r.status || '',
      country: r.country || '', language: r.language || 'zh-CN', timezone: r.timezone || 'Asia/Shanghai',
      links: r.links || [],
      emailVerified: r.email_verified !== false,
      approved: r.approved !== false,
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
      approved: !!u.approved,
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
      status: r.status || 'approved', rejectReason: r.reject_reason || '', reviewedAt: r.reviewed_at || 0,
      isRepost: !!r.is_repost, repostSource: r.repost_source || '',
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
      status: m.status || 'approved', reject_reason: m.rejectReason || '', reviewed_at: m.reviewedAt || 0,
      is_repost: !!m.isRepost, repost_source: m.repostSource || '',
    };
  }
  function rowToNotif(n) {
    return {
      id: n.id, toUserId: n.to_user_id, fromUserId: n.from_user_id,
      fromName: n.from_name, fromAvatar: n.from_avatar || '', modId: n.mod_id, modTitle: n.mod_title,
      read: !!n.is_read, createdAt: n.created_at || Date.now(),
      type: n.type || 'publish', reason: n.reason || '',
    };
  }
  function notifToRow(n) {
    return {
      id: n.id, to_user_id: n.toUserId, from_user_id: n.fromUserId,
      from_name: n.fromName, from_avatar: n.fromAvatar || '', mod_id: n.modId, mod_title: n.modTitle,
      is_read: !!n.read, created_at: n.created_at || Date.now(),
      type: n.type || 'publish', reason: n.reason || '',
    };
  }
  function rowToTopic(r) {
    return {
      id: r.id, category: r.category || 'general', flair: r.flair || '', title: r.title || '',
      authorId: r.author_id, authorName: r.author_name || '', authorAvatar: r.author_avatar || '',
      pinned: !!r.pinned, locked: !!r.locked, views: r.views || 0, replyCount: r.reply_count || 0,
      lastReplyAt: r.last_reply_at || 0, createdAt: r.created_at || Date.now(),
    };
  }
  function topicToRow(x) {
    return {
      id: x.id, category: x.category || 'general', flair: x.flair || '', title: x.title || '',
      author_id: x.authorId, author_name: x.authorName || '', author_avatar: x.authorAvatar || '',
      pinned: !!x.pinned, locked: !!x.locked, views: x.views || 0, reply_count: x.replyCount || 0,
      last_reply_at: x.lastReplyAt || 0, created_at: x.createdAt || Date.now(),
    };
  }
  function rowToPost(r) {
    return {
      id: r.id, topicId: r.topic_id, authorId: r.author_id, authorName: r.author_name || '',
      authorAvatar: r.author_avatar || '', body: r.body || '', images: r.images || [],
      createdAt: r.created_at || Date.now(),
    };
  }
  function postToRow(x) {
    return {
      id: x.id, topic_id: x.topicId, author_id: x.authorId, author_name: x.authorName || '',
      author_avatar: x.authorAvatar || '', body: x.body || '', images: x.images || [],
      created_at: x.createdAt || Date.now(),
    };
  }
  function rowToMessage(r) {
    return {
      id: r.id, senderId: r.sender_id, senderName: r.sender_name || '', senderAvatar: r.sender_avatar || '',
      receiverId: r.receiver_id, receiverName: r.receiver_name || '', receiverAvatar: r.receiver_avatar || '',
      body: r.body || '', read: !!r.is_read, createdAt: r.created_at || Date.now(),
    };
  }
  function messageToRow(m) {
    return {
      id: m.id, sender_id: m.senderId, sender_name: m.senderName || '', sender_avatar: m.senderAvatar || '',
      receiver_id: m.receiverId, receiver_name: m.receiverName || '', receiver_avatar: m.receiverAvatar || '',
      body: m.body || '', is_read: !!m.read, created_at: m.createdAt || Date.now(),
    };
  }

  
  function rowToComment(r) {
    return {
      id: r.id, modId: r.mod_id, userId: r.user_id, userName: r.user_name || '',
      userAvatar: r.user_avatar || '', body: r.body || '', createdAt: r.created_at || 0,
    };
  }
  function commentToRow(c) {
    return {
      id: c.id, mod_id: c.modId, user_id: c.userId, user_name: c.userName || '',
      user_avatar: c.userAvatar || '', body: c.body || '', created_at: c.createdAt || 0,
    };
  }
  const CATEGORIES = [
    { id: 'mod',     name: 'Mod',       color: '#4d9dff', descKey: 'catdesc_mod',     bg: 'linear-gradient(135deg,#1e5aa8,#0e2a52)' },
    { id: 'lua',     name: 'Lua 模组',  color: '#a77bff', descKey: 'catdesc_lua',     bg: 'linear-gradient(135deg,#5b3fa8,#2a1c52)' },
    { id: 'romhack', name: 'Romhack',   color: '#3fd39b', descKey: 'catdesc_romhack', bg: 'linear-gradient(135deg,#1e8a63,#0e3a2a)' },
    { id: 'game',    name: 'Game 模组', color: '#ff9f45', descKey: 'catdesc_game',    bg: 'linear-gradient(135deg,#a85c1e,#522e0e)' },
    { id: 'cs',      name: 'CS 模组',   color: '#ff5b6e', descKey: 'catdesc_cs',      bg: 'linear-gradient(135deg,#a82533,#521218)' },
    { id: 'action',  name: '动作集模组', color: '#48d6e8', descKey: 'catdesc_action',  bg: 'linear-gradient(135deg,#1e8a9c,#0e3a52)' },
    { id: 'flood',   name: 'Flood',     color: '#63e6be', descKey: 'catdesc_flood',   bg: 'linear-gradient(135deg,#1e8a76,#0e3a53)' },
    { id: 'music',   name: '音乐模组',  color: '#ff6fb5', descKey: 'catdesc_music',   bg: 'linear-gradient(135deg,#a81e6b,#52102f)' },
    { id: 'gamemode', name: '游戏模式',   color: '#ffb454', descKey: 'catdesc_gamemode', bg: 'linear-gradient(135deg,#b86a1e,#5a320e)' },
    { id: 'gamelevel', name: '游戏模式关卡', color: '#7dd3fc', descKey: 'catdesc_gamelevel', bg: 'linear-gradient(135deg,#1e6a8a,#0e324a)' },
    { id: 'customchar', name: '自定义角色', color: '#f472b6', descKey: 'catdesc_customchar', bg: 'linear-gradient(135deg,#a8326e,#52102f)' },
    { id: 'withmoveset', name: '带招式',  color: '#fca5a5', descKey: 'catdesc_withmoveset', bg: 'linear-gradient(135deg,#a83a3a,#521414)' },
    { id: 'command', name: '指令（旧版）', color: '#cbd5e1', descKey: 'catdesc_command', bg: 'linear-gradient(135deg,#4a5568,#1e2630)' },
    { id: 'dynos',   name: 'DynOS',      color: '#a3e635', descKey: 'catdesc_dynos', bg: 'linear-gradient(135deg,#5a8a1e,#2a4a0e)' },
    { id: 'gamemodifier', name: '游戏修改器', color: '#fbbf24', descKey: 'catdesc_gamemodifier', bg: 'linear-gradient(135deg,#8a6a1e,#4a320e)' },
    { id: 'widdlepets', name: 'WiddlePets', color: '#f9a8d4', descKey: 'catdesc_widdlepets', bg: 'linear-gradient(135deg,#a83a6e,#52102f)' },
    { id: 'playermodifier', name: '玩家修改器', color: '#38bdf8', descKey: 'catdesc_playermodifier', bg: 'linear-gradient(135deg,#1e6a8a,#0e324a)' },
    { id: 'movesets', name: '招式',      color: '#fb7185', descKey: 'catdesc_movesets', bg: 'linear-gradient(135deg,#a83a4a,#52101e)' },
    { id: 'animations', name: '动画',     color: '#c084fc', descKey: 'catdesc_animations', bg: 'linear-gradient(135deg,#6a3aa8,#321a52)' },
    { id: 'graphicsui', name: '画面 / UI', color: '#2dd4bf', descKey: 'catdesc_graphicsui', bg: 'linear-gradient(135deg,#1e8a7a,#0e3a32)' },
    { id: 'joke',    name: '整活',       color: '#fde047', descKey: 'catdesc_joke', bg: 'linear-gradient(135deg,#8a7a1e,#4a3e0e)' },
    { id: 'resources', name: '资源',     color: '#93c5fd', descKey: 'catdesc_resources', bg: 'linear-gradient(135deg,#1e5aa8,#0e2a52)' },
    { id: 'hanhua',  name: '汉化',       color: '#4ade80', descKey: 'catdesc_hanhua', bg: 'linear-gradient(135deg,#1e8a4a,#0e3a20)' },
    { id: 'utility', name: '工具辅助',    color: '#94a3b8', descKey: 'catdesc_utility', bg: 'linear-gradient(135deg,#4a5568,#1e2630)' },
  ];
  const EN_CAT = {
    mod:'Mod', lua:'Lua', romhack:'Romhack', game:'Game', cs:'CS', action:'Action Sets', flood:'Flood', music:'Music',
    gamemode:'Game Modes', gamelevel:'Game Mode Levels', customchar:'Custom Characters', withmoveset:'with Moveset',
    command:'Command (Legacy)', dynos:'DynOS', gamemodifier:'Game Modifiers', widdlepets:'WiddlePets',
    playermodifier:'Player Modifiers', movesets:'Movesets', animations:'Animations', graphicsui:'Graphics / UI',
    joke:'Joke', resources:'Resources', hanhua:'Chinese Localization', utility:'Tools & Utility',
  };
  const KEYS = { session: 'sm64mods_session', lang: 'sm64mods_lang', known: 'sm64mods_known_accounts', cache: 'sm64mods_cache_v1' };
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
  const OFFICIAL_MOD_IDS = ['of-puzzlebox','of-normal','of-cup','of-china','of-mariosturn','of-slask','of-memphis','of-starroad','of-releasio','of-cs-toad'];
  const OFFICIAL_MODS = [];

  
  let users = [], mods = [], notifications = [], forumTopics = [], forumPosts = [], messages = [], comments = [];
  let currentUser = null;
  let activeCategory = 'all', searchQuery = '', sortBy = 'newest';
  let currentPage = 1;
  const PAGE_SIZE = 12;
  let commentDraft = '', commentModId = null;
  let lightboxImages = [], lightboxIndex = 0;
  let cropImg = null, cropView = { w: 0, h: 0 }, cropBox = { x: 0, y: 0, w: 0, h: 0 }, cropInit = false;
  let homeScrollY = 0;
  let pendingAvatar = null, profileAvatar = null, pendingCover = null;
  let editingModId = null, viewingUserId = null, currentDetailId = null;
  let draftFiles = [], draftImages = [], draftLinks = [], draftVideos = [];
  let loading = true, offline = false;
  let uiLang = 'zh-CN';
  const ADMIN_EMAIL = '1062620173@qq.com';
  let forumSearch = '', currentTopicId = null, forumAttach = [], adminTab = 'regusers';
  let dmPeerId = null, dmSearchQuery = '';
  let syncTimer = null, syncing = false, knownModIds = new Set(), knownNotifIds = new Set(), knownMsgIds = new Set();
  let searchTimer = null, searchComposing = false;
  let draftGen = 0, keepModalsOnRoute = false, dmSearchTimer = null, findPlayerTimer = null;
  let homeDirty = false, detailSig = '';
  let hubTab = 'mod', pendingHubScroll = false, adminSelected = new Set();

  
  const $  = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  function escapeHtml(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  const plainCache = new Map();
  function plainDesc(text) {
    const key = String(text || '');
    const hit = plainCache.get(key);
    if (hit !== undefined) return hit;
    const out = key
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/^\s{0,3}#{1,6}\s+/gm, '')
      .replace(/^\s{0,3}>\s?/gm, '')
      .replace(/^\s*[-*+]\s+/gm, '')
      .replace(/^\s*\d+[.)]\s+/gm, '')
      .replace(/[`*_~]+/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (plainCache.size > 600) plainCache.clear();
    plainCache.set(key, out);
    return out;
  }
  function modPlain(m) { return plainDesc(m.desc); }
  const mdCache = new Map();
  function renderMarkdown(src) {
    const key = String(src || '');
    const cached = mdCache.get(key);
    if (cached !== undefined) return cached;
    let text = key.replace(/\r\n?/g, '\n');
    const blocks = [];
    text = text.replace(/```([\w-]*)\n([\s\S]*?)```/g, (m, lang, code) => {
      blocks.push('<pre class="md-code"><code>' + escapeHtml(code.replace(/\n$/, '')) + '</code></pre>');
      return '\u0000' + (blocks.length - 1) + '\u0000';
    });
    const emph = s => s
      .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
      .replace(/__([^_\n]+)__/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
      .replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
    const inline = s2 => {
      const slots = [];
      const put = html => '\u0001' + (slots.push(html) - 1) + '\u0001';
      let h = escapeHtml(s2);
      h = h.replace(/`([^`\n]+)`/g, (m, code) => put('<code>' + code + '</code>'));
      h = h.replace(/!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g, (m, alt, url) => put('<img src="' + url + '" alt="' + alt + '" loading="lazy">'));
      h = h.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (m, label, url) => put('<a href="' + url + '" target="_blank" rel="noopener noreferrer">' + emph(label) + '</a>'));
      h = emph(h);
      h = h.replace(/\u0001(\d+)\u0001/g, (m, i) => slots[+i]);
      return h;
    };
    const isBlock = l => /^\u0000\d+\u0000$/.test(l) || /^#{1,6}\s+/.test(l) || /^\s*[-*+]\s+/.test(l) || /^\s*\d+[.)]\s+/.test(l) || /^\s*>\s?/.test(l);
    const lines = text.split('\n');
    const out = [];
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      const ph = line.match(/^\u0000(\d+)\u0000$/);
      if (ph) { out.push(blocks[+ph[1]]); i++; continue; }
      if (/^\s*$/.test(line)) { i++; continue; }
      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { out.push('<hr>'); i++; continue; }
      if (/^#{1,6}\s+/.test(line)) {
        const lv = Math.min(6, line.match(/^#+/)[0].length);
        out.push('<h' + lv + '>' + inline(line.replace(/^#{1,6}\s+/, '')) + '</h' + lv + '>');
        i++; continue;
      }
      if (/^\s*>\s?/.test(line)) {
        const arr = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) { arr.push(inline(lines[i].replace(/^\s*>\s?/, ''))); i++; }
        out.push('<blockquote>' + arr.join('<br>') + '</blockquote>');
        continue;
      }
      if (/^\s*[-*+]\s+/.test(line)) {
        const arr = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) { arr.push('<li>' + inline(lines[i].replace(/^\s*[-*+]\s+/, '')) + '</li>'); i++; }
        out.push('<ul>' + arr.join('') + '</ul>');
        continue;
      }
      if (/^\s*\d+[.)]\s+/.test(line)) {
        const arr = [];
        while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) { arr.push('<li>' + inline(lines[i].replace(/^\s*\d+[.)]\s+/, '')) + '</li>'); i++; }
        out.push('<ol>' + arr.join('') + '</ol>');
        continue;
      }
      const para = [];
      while (i < lines.length && !/^\s*$/.test(lines[i]) && !isBlock(lines[i])) { para.push(inline(lines[i])); i++; }
      out.push('<p>' + para.join('<br>') + '</p>');
    }
    const html = out.join('\n');
    if (mdCache.size > 160) mdCache.clear();
    mdCache.set(key, html);
    return html;
  }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 9); }
  function safeDecode(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }

  
  function dict(lang) { return (window.I18N && window.I18N[lang]) || window.I18N['zh-CN'] || {}; }
  function tHas(key) { return dict(uiLang)[key] || dict('zh-CN')[key] || ''; }
  function t(key, vars) {
    let str = dict(uiLang)[key] || dict('zh-CN')[key] || key;
    if (vars) for (const k in vars) str = str.replace(new RegExp('\\{' + k + '\\}', 'g'), vars[k]);
    return str;
  }
  function currentLang() {
    if (currentUser && currentUser.language) return currentUser.language;
    return uiLang;
  }
  function applyI18n() {
    uiLang = currentLang();
    document.documentElement.lang = uiLang;
    $$('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
    $$('[data-i18n-ph]').forEach(el => { el.placeholder = t(el.dataset.i18nPh); });
    $$('[data-i18n-aria]').forEach(el => { el.setAttribute('aria-label', t(el.dataset.i18nAria)); });
    const d = dict(uiLang);
    const langName = (d.langName || '语言').replace(/ \(.*\)/, '');
    const label = $('#langBtnLabel');
    label.textContent = langName;
    const langBtn = $('#langBtn');
    if (langBtn) { langBtn.title = langName; langBtn.setAttribute('aria-label', langName); }
    localStorage.setItem(KEYS.lang, uiLang);
  }
  function catName(c) {
    if (uiLang === 'zh-CN') return c.name;
    if (c.id === 'action') return t('cat_action');
    return EN_CAT[c.id] || c.name;
  }
  function getCat(id) { return CATEGORIES.find(c => c.id === id) || CATEGORIES[0]; }
  function getUser(id) { return users.find(u => u.id === id) || null; }
  function isAdmin() { return !!(currentUser && (currentUser.email || '').toLowerCase() === ADMIN_EMAIL.toLowerCase()); }
  function canSeeMod(m) {
    if (!m) return false;
    if (!m.status || m.status === 'approved') return true;
    return !!(currentUser && (isAdmin() || m.authorId === currentUser.id));
  }
  function canSeeUser(u) {
    if (!u) return false;
    if (u.approved !== false) return true;
    return !!(isAdmin() || (currentUser && currentUser.id === u.id));
  }
  function visibleMods() { return mods.filter(canSeeMod); }

  const dateFmtCache = new Map();
  function formatDate(ts) {
    const diff = Date.now() - ts;
    const min = 60000, hour = 3600000, day = 86400000;
    if (diff < min) return t('just_now');
    if (diff < hour) return Math.floor(diff / min) + ' ' + t('min_ago');
    if (diff < day) return Math.floor(diff / hour) + ' ' + t('hour_ago');
    if (diff < day * 30) return Math.floor(diff / day) + ' ' + t('day_ago');
    const tz = (currentUser && currentUser.timezone) || 'Asia/Shanghai';
    try {
      const ck = uiLang + '|' + tz;
      let fmt = dateFmtCache.get(ck);
      if (!fmt) {
        fmt = new Intl.DateTimeFormat(uiLang, { timeZone: tz, year:'numeric', month:'2-digit', day:'2-digit' });
        dateFmtCache.set(ck, fmt);
      }
      return fmt.format(new Date(ts));
    } catch (e) {
      const d = new Date(ts);
      return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    }
  }
  function formatNum(n) { return n >= 10000 ? (n/10000).toFixed(1) + 'w' : String(n); }
  const avatarCache = new Map();
  function defaultAvatar(name) {
    const raw = String(name || '?').trim() || '?';
    let cached = avatarCache.get(raw);
    if (cached) return cached;
    const initial = escapeHtml((Array.from(raw)[0] || '?').toUpperCase());
    const hue = [...raw].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},70%,55%)"/><stop offset="1" stop-color="hsl(${(hue+50)%360},70%,42%)"/></linearGradient></defs><rect width="100" height="100" fill="url(#g)"/><text x="50" y="50" dy=".35em" text-anchor="middle" font-family="Arial" font-size="46" font-weight="bold" fill="#fff">${initial}</text></svg>`;
    cached = 'data:image/svg+xml,' + encodeURIComponent(svg);
    if (avatarCache.size > 400) avatarCache.clear();
    avatarCache.set(raw, cached);
    return cached;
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

  
  // 本地快照缓存：秒开 + 断网兜底，后台再静默同步最新数据
  function readCache() {
    try { const c = JSON.parse(localStorage.getItem(KEYS.cache) || 'null'); return c && typeof c === 'object' ? c : null; }
    catch (e) { return null; }
  }
  function writeCache(core) {
    try { localStorage.setItem(KEYS.cache, JSON.stringify({ ts: Date.now(), ...core })); } catch (e) {}
  }
  function applyCache(c) {
    if (!c) return;
    if (Array.isArray(c.users)) users = c.users.map(rowToUser);
    if (Array.isArray(c.mods)) mods = c.mods.map(rowToMod);
    if (Array.isArray(c.notifications)) notifications = c.notifications.map(rowToNotif);
    if (Array.isArray(c.forum_topics)) forumTopics = c.forum_topics.map(rowToTopic);
    if (Array.isArray(c.forum_posts)) forumPosts = c.forum_posts.map(rowToPost);
    if (Array.isArray(c.direct_messages)) messages = c.direct_messages.map(rowToMessage);
    if (Array.isArray(c.mod_comments)) comments = c.mod_comments.map(rowToComment);
    offline = false;
  }
  function restoreSession() {
    const sid = localStorage.getItem(KEYS.session);
    currentUser = sid ? users.find(u => u.id === sid && u.approved !== false) || null : null;
    if (!currentUser && sid) localStorage.removeItem(KEYS.session);
  }
  async function loadData() {
    const savedLang = localStorage.getItem(KEYS.lang);
    if (savedLang) uiLang = savedLang;
    const core = p => p.then(v => ({ ok: true, v }), () => ({ ok: false }));
    // 1) 有缓存先秒开渲染，用户不用等数据库冷启动
    const cache = readCache();
    if (cache) { applyCache(cache); restoreSession(); loading = false; renderAll(); }
    // 2) 核心 3 表优先拉，先到先渲染
    const [uRes, mRes, nRes] = await Promise.all([
      core(dbFetchAll('users')), core(dbFetchAll('mods')), core(dbFetchAll('notifications')),
    ]);
    if (uRes.ok && mRes.ok && nRes.ok) {
      users = (uRes.v || []).map(rowToUser);
      mods = (mRes.v || []).map(rowToMod);
      notifications = (nRes.v || []).map(rowToNotif);
      offline = false;
      restoreSession();
      writeCache({ users: uRes.v || [], mods: mRes.v || [], notifications: nRes.v || [] });
      await ensureOfficial();
      loading = false;
      renderAll();
    } else if (!cache) {
      console.error('加载数据失败');
      users = []; mods = []; notifications = []; offline = true;
    }
    // 3) 次要 4 表后台加载，不阻塞首屏；加载完更新缓存并刷新对应区域
    Promise.all([
      core(fetchOptional('forum_topics')), core(fetchOptional('forum_posts')),
      core(fetchOptional('direct_messages')), core(fetchOptional('mod_comments')),
    ]).then(([tRes, pRes, msgRes, cRes]) => {
      if (tRes.ok && tRes.v) forumTopics = tRes.v.map(rowToTopic);
      if (pRes.ok && pRes.v) forumPosts = pRes.v.map(rowToPost);
      if (msgRes.ok && msgRes.v) messages = msgRes.v.map(rowToMessage);
      if (cRes.ok && cRes.v) comments = cRes.v.map(rowToComment);
      if (uRes.ok && mRes.ok && nRes.ok) {
        writeCache({
          users: uRes.v || [], mods: mRes.v || [], notifications: nRes.v || [],
          forum_topics: (tRes.ok && tRes.v) || [], forum_posts: (pRes.ok && pRes.v) || [],
          direct_messages: (msgRes.ok && msgRes.v) || [], mod_comments: (cRes.ok && cRes.v) || [],
        });
      }
      renderAll();
    });
  }
  async function ensureOfficial() {
    if (offline) return;
    let changed = false;
    const removedCats = ['github','gamebanana','coopdx','othersite'];
    try {
      const stale = mods.filter(m => OFFICIAL_MOD_IDS.includes(m.id) || removedCats.includes(m.category));
      for (const m of stale) {
        try { await dbDelete('mods', m.id); await dbDeleteWhere('notifications', 'mod_id', m.id); } catch (e) {}
      }
      if (stale.length) {
        mods = mods.filter(m => !stale.includes(m));
        notifications = notifications.filter(n => !stale.some(m => m.id === n.modId));
        changed = true;
      }
    } catch (e) { console.warn('清理旧数据失败', e); }
    if (changed) {
      try {
        mods = (await dbFetchAll('mods')).map(rowToMod);
      } catch (e) {}
    }
  }
  function saveSession() {
    if (currentUser) localStorage.setItem(KEYS.session, currentUser.id);
    else localStorage.removeItem(KEYS.session);
  }
  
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
  function forgetAccount(id) {
    try { localStorage.setItem(KEYS.known, JSON.stringify(readKnownAccounts().filter(x => x.id !== id))); } catch (e) {}
  }

  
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
  function isValidEmail(email) { return /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(email.trim()) && !/\.\./.test(email) && email.trim().length <= 254; }
  function isTempEmail(email) {
    const domain = email.trim().split('@')[1].toLowerCase();
    const blocked = ['mailinator.com','tempmail.com','guerrillamail.com','10minutemail.com','throwaway.email','yopmail.com','trashmail.com','fakeinbox.com','temp-mail.org','getnada.com','dispostable.com','maildrop.cc','sharklasers.com','spam4.me','mintemail.com','mytrashmail.com','noemail.net','nowmymail.com','emailondeck.com','mailexpire.com','tempr.email','discard.email','deadaddress.com','brefmail.com','nurhp.de','spambog.com','weg-werf-email.de','kaspop.com','incognitomail.com'];
    return blocked.includes(domain) || /^(tmp|temp|test|fake|trash|spam|throwaway|noreply|no-reply)$/i.test(domain.split('.')[0]);
  }

  function syncBodyOverflow() {
    const lb = $('#lightbox');
    const open = $$('.modal').some(m => !m.hidden) || !!(lb && !lb.hidden);
    document.body.style.overflow = open ? 'hidden' : '';
  }
  function openModal(id) { $('#' + id).hidden = false; syncBodyOverflow(); }
  function closeModal(id) {
    $('#' + id).hidden = true;
    if ($$('.modal').every(m => m.hidden)) { $('#notifPanel').hidden = true; $('#langPanel').hidden = true; }
    syncBodyOverflow();
  }
  function closeAllModals() {
    $$('.modal').forEach(m => m.hidden = true);
    $('#notifPanel').hidden = true; $('#langPanel').hidden = true;
    syncBodyOverflow();
  }
  let toastTimer, toastHideTimer;
  function toast(msg, isError = false, ms = 2600) {
    const el = $('#toast');
    clearTimeout(toastTimer);
    clearTimeout(toastHideTimer);
    el.textContent = msg;
    el.classList.toggle('error', isError);
    el.hidden = false;
    requestAnimationFrame(() => el.classList.add('show'));
    toastTimer = setTimeout(() => {
      el.classList.remove('show');
      toastHideTimer = setTimeout(() => { el.hidden = true; }, 250);
    }, ms);
  }
  function requireLogin() {
    if (currentUser) return true;
    closeAllModals(); openModal('authModal'); switchAuthTab('login');
    toast(t('toast_login'), true); return false;
  }
  function showError(id, msg) { const el = $(id); el.textContent = msg; el.hidden = false; }

  function unreadCount() {
    if (!currentUser) return 0;
    return notifications.filter(n => n.toUserId === currentUser.id && !n.read).length;
  }
  async function pushNotificationsForFollowers(mod) {
    let latestUsers = users;
    try { latestUsers = (await dbFetchAll('users')).map(rowToUser); users = latestUsers; } catch (e) {}
    if (currentUser) {
      const me = latestUsers.find(u => u.id === currentUser.id);
      if (me) currentUser = me;
    }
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
  function notifText(n) {
    if (n.type === 'mod_approved') return `<strong style="color:var(--green)">${escapeHtml(t('mod_approved_msg'))}</strong> · ${escapeHtml(n.modTitle)}`;
    if (n.type === 'mod_rejected') return `<strong style="color:var(--red)">${escapeHtml(t('mod_rejected_msg'))}</strong> · ${escapeHtml(n.modTitle)}<br><span style="color:var(--muted);font-size:12px">${escapeHtml(n.reason)}</span>`;
    if (n.type === 'reg_approved') return `<strong style="color:var(--green)">${escapeHtml(t('status_approved'))}</strong> · ${escapeHtml(n.modTitle)}`;
    if (n.type === 'reg_rejected') return `<strong style="color:var(--red)">${escapeHtml(t('status_rejected'))}</strong> · ${escapeHtml(n.reason)}`;
    if (n.type === 'comment') return `<strong>${escapeHtml(n.fromName)}</strong> ${escapeHtml(t('notif_comment'))} <strong>${escapeHtml(n.modTitle)}</strong>`;
    if (n.type === 'dm') return `<strong>${escapeHtml(n.fromName)}</strong> ${escapeHtml(t('notif_dm'))}`;
    return `<strong>${escapeHtml(n.fromName)}</strong> ${escapeHtml(t('notif_template'))} <strong>${escapeHtml(n.modTitle)}</strong>`;
  }
  function renderNotifPanel() {
    const list = notifications.filter(n => n.toUserId === currentUser.id).sort((a,b) => b.createdAt - a.createdAt);
    $('#notifList').innerHTML = list.length ? list.map(n => `
      <div class="notif-item ${n.read ? '' : 'unread'}" data-notif="${n.id}" data-mod="${n.modId}" data-type="${escapeHtml(n.type || 'publish')}" ${n.modId || n.type === 'dm' ? '' : 'style="cursor:default"'}>
        <img src="${escapeHtml(n.fromAvatar || defaultAvatar(n.fromName))}" alt="">
        <div class="notif-body">
          <p>${notifText(n)}</p>
          <span>${formatDate(n.createdAt)}</span>
        </div>
        ${n.read ? '' : '<span class="notif-dot"></span>'}
      </div>`).join('') : `<div class="notif-empty"><p>${escapeHtml(t('notif_empty'))}</p></div>`;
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

  function switchAuthTab(tab) {
    $$('.auth-tab').forEach(t2 => t2.classList.toggle('active', t2.dataset.tab === tab));
    $('#loginForm').hidden = tab !== 'login';
    $('#registerForm').hidden = tab !== 'register';
    $('#loginError').hidden = true;
    $('#registerError').hidden = true;
  }
  async function refreshUsersFromDB() {
    try {
      const rows = await dbFetchAll('users');
      if (Array.isArray(rows) && rows.length) {
        users = rows.map(rowToUser);
        if (currentUser) {
          const me = users.find(u => u.id === currentUser.id);
          if (me) currentUser = me;
        }
        return true;
      }
    } catch (e) {}
    return false;
  }
  function resetRegAvatar() {
    pendingAvatar = null;
    const input = $('#regAvatar'), img = $('#regAvatarPreview'), plus = $('.avatar-plus');
    if (input) input.value = '';
    if (img) { img.src = ''; img.classList.remove('has-avatar'); }
    if (plus) plus.style.display = '';
  }
  async function handleRegister(e) {
    e.preventDefault();
    const name = $('#regName').value.trim();
    const email = $('#regEmail').value.trim();
    const pw = $('#regPassword').value;
    const confirm = $('#regConfirm').value;
    $('#registerError').hidden = true;
    if (name.length < 2) return showError('#registerError', '昵称至少需要 2 个字符');
    if (!isValidEmail(email)) return showError('#registerError', '请输入有效的邮箱地址（如 name@example.com）');
    if (isTempEmail(email)) return showError('#registerError', '不支持使用临时邮箱注册，请使用常用邮箱');
    if (pw.length < 8) return showError('#registerError', '密码至少需要 8 位');
    if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return showError('#registerError', '密码需同时包含字母和数字');
    if (pw !== confirm) return showError('#registerError', '两次输入的密码不一致');
    
    await refreshUsersFromDB();
    if (users.some(u => (u.email || '').toLowerCase() === email.toLowerCase())) return showError('#registerError', '该邮箱已注册，请直接登录');

    const isAdmin = email.toLowerCase() === ADMIN_EMAIL.toLowerCase();
    const user = {
      id: uid(), name, email, passwordHash: await hashPassword(pw),
      avatar: pendingAvatar || defaultAvatar(name),
      region: '', status: '这位玩家很低调～', country: '', language: uiLang, timezone: 'Asia/Shanghai',
      links: [], emailVerified: true, approved: isAdmin, following: [], isOfficial: false, createdAt: Date.now(),
    };
    try { await dbInsert('users', userToRow(user)); }
    catch (err) { return showError('#registerError', '注册失败：' + err.message); }
    users.push(user);
    resetRegAvatar();
    $('#registerForm').reset();
    if (isAdmin) {
      currentUser = user; dmPeerId = null; saveSession(); rememberAccount(user);
      closeAllModals(); applyI18n(); renderAll();
      toast('管理员账号注册成功，欢迎 ' + name + '！');
    } else {
      closeAllModals(); switchAuthTab('login');
      toast(t('reg_review_notice'), false, 4200);
    }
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
    
    let ok = users.filter(sameEmail).find(u => u.passwordHash === hash);
    if (!ok && await refreshUsersFromDB()) {
      ok = users.filter(sameEmail).find(u => u.passwordHash === hash);
    }
    if (!ok) return showError('#loginError', '密码错误，请重试');
    if (ok.approved === false) return showError('#loginError', t('reg_review_notice'));
    currentUser = ok; dmPeerId = null; saveSession(); rememberAccount(ok);
    $('#loginForm').reset(); closeAllModals();
    applyI18n(); renderAll();
    toast('欢迎回来，' + ok.name + '！');
  }
  function handleLogout() {
    currentUser = null; dmPeerId = null; saveSession();
    uiLang = localStorage.getItem(KEYS.lang) || 'zh-CN';
    applyI18n(); renderAll();
    $('#userDropdown').hidden = true; $('#notifPanel').hidden = true;
    toast(t('toast_logout'));
  }
  async function purgeUser(id) {
    const myTopicIds = forumTopics.filter(x => x.authorId === id).map(x => x.id);
    const myModIds = mods.filter(m => m.authorId === id).map(m => m.id);
    await Promise.all([
      dbDelete('users', id),
      dbDeleteWhere('mods', 'author_id', id),
      dbDeleteWhere('notifications', 'to_user_id', id),
      dbDeleteWhere('notifications', 'from_user_id', id),
      dbDeleteWhere('mod_comments', 'user_id', id).catch(() => {}),
      dbDeleteWhere('forum_posts', 'author_id', id).catch(() => {}),
      dbDeleteWhere('direct_messages', 'sender_id', id).catch(() => {}),
      dbDeleteWhere('direct_messages', 'receiver_id', id).catch(() => {}),
      ...myModIds.map(mid => dbDeleteWhere('mod_comments', 'mod_id', mid).catch(() => {})),
    ]);
    for (const tid of myTopicIds) {
      await dbDeleteWhere('forum_posts', 'topic_id', tid).catch(() => {});
      await dbDelete('forum_topics', tid).catch(() => {});
    }
    const affected = users.filter(u => u.id !== id && (u.following || []).includes(id));
    for (const u of affected) {
      const nf = (u.following || []).filter(x => x !== id);
      try { await dbUpdate('users', u.id, { following: nf }); } catch (e) {}
      u.following = nf;
    }
    mods = mods.filter(m => m.authorId !== id);
    comments = comments.filter(c => c.userId !== id && !myModIds.includes(c.modId));
    notifications = notifications.filter(n => n.toUserId !== id && n.fromUserId !== id);
    messages = messages.filter(m => m.senderId !== id && m.receiverId !== id);
    forumTopics = forumTopics.filter(x => x.authorId !== id);
    forumPosts = forumPosts.filter(p => p.authorId !== id && !myTopicIds.includes(p.topicId));
    users = users.filter(u => u.id !== id);
    forgetAccount(id);
  }
  async function handleDeleteAccount() {
    if (!currentUser) return;
    if (!confirm(t('delete_account_confirm', { name: currentUser.name }))) return;
    try { await purgeUser(currentUser.id); }
    catch (e) { toast('注销失败，请重试：' + e.message, true); return; }
    currentUser = null; saveSession(); closeAllModals();
    if (currentView !== 'home') goHome();
    renderAll(); toast('账号已注销');
  }

  function isFollowing(userId) { return !!(currentUser && (currentUser.following || []).includes(userId)); }
  async function toggleFollow(userId) {
    if (!requireLogin()) return;
    if (userId === currentUser.id) return;
    const cur = currentUser.following || [];
    const wasFollowing = cur.includes(userId);
    const next = wasFollowing ? cur.filter(x => x !== userId) : [...cur, userId];
    try { await dbUpdate('users', currentUser.id, { following: next }); }
    catch (e) { toast(t('action_fail'), true); return; }
    currentUser.following = next;
    if (viewingUserId === userId) renderUserProfile();
    toast(wasFollowing ? t('user_unfollow_ok') : t('user_follow_ok'));
  }

  
  function renderCategories() {
    const counts = {};
    const vis = visibleMods();
    vis.forEach(m => counts[m.category] = (counts[m.category] || 0) + 1);
    const allTab = `<button class="cat-tab ${activeCategory === 'all' ? 'active' : ''}" data-cat="all" style="--cat-color:var(--star)" role="tab" aria-selected="${activeCategory === 'all'}">${escapeHtml(t('cat_all'))}<span class="cat-count">${vis.length}</span></button>`;
    const tabs = CATEGORIES.map(c =>
      `<button class="cat-tab ${activeCategory === c.id ? 'active' : ''}" data-cat="${c.id}" style="--cat-color:${c.color}" role="tab" aria-selected="${activeCategory === c.id}">${escapeHtml(catName(c))}<span class="cat-count">${counts[c.id] || 0}</span></button>`
    ).join('');
    $('#categoryTabs').innerHTML = allTab + tabs;
    $('#categoryCards').innerHTML = CATEGORIES.map(c =>
      `<div class="category-card" data-cat="${c.id}" style="--cat-color:${c.color}" role="button" tabindex="0">
        <h3>${escapeHtml(catName(c))}</h3>
        <p>${escapeHtml(t(c.descKey))}</p>
        <span class="cc-count">${counts[c.id] || 0} ${escapeHtml(t('stat_mods'))} →</span>
      </div>`
    ).join('');
  }
  function getFilteredMods() {
    const q = searchQuery.trim().toLowerCase();
    const list = mods.filter(m => {
      if (!canSeeMod(m)) return false;
      if (activeCategory !== 'all' && m.category !== activeCategory) return false;
      if (!q) return true;
      return `${m.title} ${modPlain(m)} ${(m.tags||[]).join(' ')} ${m.authorName}`.toLowerCase().includes(q);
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
    if (m.cover) return `<img src="${escapeHtml(m.cover)}" alt="" loading="lazy" decoding="async" onerror="this.style.display='none'">`;
    return '';
  }
  function modCardHTML(m) {
    const cat = getCat(m.category);
    const id = escapeHtml(m.id);
    const tags = (m.tags || []).slice(0, 3).map(t2 => `<span class="mod-tag">#${escapeHtml(t2)}</span>`).join('');
    return `<article class="mod-card" data-id="${id}" style="--cat-color:${cat.color}" tabindex="0">
      <div class="mod-cover" style="--cover-bg:${cat.bg}">${coverHTML(m)}
        <span class="mod-badge">${escapeHtml(catName(cat))}</span>
        ${m.status === 'pending' ? `<span class="mod-version mod-status-pending">${escapeHtml(t('status_pending'))}</span>` : ''}
        ${m.status === 'rejected' ? `<span class="mod-version mod-status-rejected">${escapeHtml(t('status_rejected'))}</span>` : ''}
        ${(!m.status || m.status === 'approved') && m.version ? `<span class="mod-version">${escapeHtml(m.version)}</span>` : ''}
      </div>
      <div class="mod-body">
        <div class="mod-title">${m.isRepost ? `<span class="repost-chip">${escapeHtml(t('repost_badge'))}</span>` : ''}${escapeHtml(m.title)}</div>
        <div class="mod-desc">${escapeHtml(modPlain(m).slice(0, 160))}</div>
        <div class="mod-tags">${tags}</div>
        <div class="mod-meta">
          <span class="mod-author" data-user="${escapeHtml(m.authorId)}" title="${escapeHtml(t('detail_author_tip'))}" style="cursor:pointer"><img src="${escapeHtml(m.authorAvatar || defaultAvatar(m.authorName))}" alt="" loading="lazy" decoding="async"><span>${escapeHtml(m.authorName)}</span></span>
          <div class="mod-stats"><span data-stat-dl="${id}">${escapeHtml(t('mod_stat_downloads'))} ${formatNum(m.downloads||0)}</span><span data-stat-lk="${id}">${escapeHtml(t('mod_stat_likes'))} ${formatNum(m.likes||0)}</span></div>
        </div>
      </div>
    </article>`;
  }
  function paginationHTML(total, pages) {
    const items = [];
    const start = Math.max(1, Math.min(currentPage - 2, pages - 4));
    const end = Math.min(pages, start + 4);
    if (start > 1) { items.push(1); if (start > 2) items.push('...'); }
    for (let i = start; i <= end; i++) items.push(i);
    if (end < pages) { if (end < pages - 1) items.push('...'); items.push(pages); }
    const nums = items.map(n => n === '...'
      ? '<span class="page-dots">...</span>'
      : `<button type="button" class="page-btn ${n === currentPage ? 'active' : ''}" data-page="${n}"${n === currentPage ? ' aria-current="page"' : ''}>${n}</button>`).join('');
    return `<button type="button" class="page-btn page-nav" data-page="${currentPage - 1}" ${currentPage <= 1 ? 'disabled' : ''}>${escapeHtml(t('page_prev'))}</button>${nums}<button type="button" class="page-btn page-nav" data-page="${currentPage + 1}" ${currentPage >= pages ? 'disabled' : ''}>${escapeHtml(t('page_next'))}</button><span class="page-info">${escapeHtml(t('page_info', { page: currentPage, pages, total }))}</span>`;
  }
  function updateHeroStats() {
    const statMods = $('#statMods'), statUsers = $('#statUsers'), statCats = $('#statCats');
    if (statMods) statMods.textContent = visibleMods().length;
    if (statUsers) statUsers.textContent = users.filter(u => !u.isOfficial && u.approved !== false).length;
    if (statCats) statCats.textContent = CATEGORIES.length;
  }
  function syncModStatsDOM() {
    const map = new Map(mods.map(m => [m.id, m]));
    $$('[data-stat-dl]').forEach(el => {
      const m = map.get(el.dataset.statDl);
      if (m) el.textContent = t('mod_stat_downloads') + ' ' + formatNum(m.downloads || 0);
    });
    $$('[data-stat-lk]').forEach(el => {
      const m = map.get(el.dataset.statLk);
      if (m) el.textContent = t('mod_stat_likes') + ' ' + formatNum(m.likes || 0);
    });
    $$('[data-like]').forEach(btn => {
      const m = map.get(btn.dataset.like);
      if (!m) return;
      const liked = isLiked(m);
      btn.classList.toggle('liked', liked);
      btn.textContent = liked ? t('detail_liked') : t('detail_like');
    });
  }
  function renderMods() {
    const grid = $('#modGrid');
    const pg = $('#pagination');
    const tabsBox = $('#categoryTabs');
    if (tabsBox) tabsBox.hidden = !!searchQuery.trim();
    if (loading) {
      grid.innerHTML = `<div class="loading-state">${escapeHtml(t('loading'))}</div>`;
      $('#emptyState').hidden = true;
      if (pg) { pg.hidden = true; pg.innerHTML = ''; }
      return;
    }
    const list = getFilteredMods();
    if (list.length === 0) {
      grid.innerHTML = '';
      $('#emptyState').hidden = false;
      if (pg) { pg.hidden = true; pg.innerHTML = ''; }
      $('#emptyText').textContent = offline
        ? t('load_offline')
        : (visibleMods().length === 0 ? t('empty_site') : (searchQuery ? t('search_no_result', { q: searchQuery }) : t('empty_text')));
      currentPage = 1;
    } else {
      const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
      if (currentPage < 1) currentPage = 1;
      if (currentPage > pages) currentPage = pages;
      const shown = list.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
      grid.innerHTML = shown.map(modCardHTML).join('');
      $('#emptyState').hidden = true;
      if (pg) {
        if (pages > 1) { pg.hidden = false; pg.innerHTML = paginationHTML(list.length, pages); }
        else { pg.hidden = true; pg.innerHTML = ''; }
      }
    }
    updateHeroStats();
  }
  function renderUserArea() {
    if (currentUser) {
      $('#authArea').hidden = true; $('#userArea').hidden = false;
      $('#userAvatarSmall').src = currentUser.avatar || defaultAvatar(currentUser.name);
      $('#userNameSmall').textContent = currentUser.name;
      const adminBtn = $('#adminMenuBtn');
      if (adminBtn) adminBtn.hidden = !isAdmin();
    } else {
      $('#authArea').hidden = false; $('#userArea').hidden = true;
    }
    renderDmBadge();
  }
  function renderAll() {
    renderCategories(); renderMods(); renderUserArea(); renderBell(); renderDmBadge(); renderForum();
    if (!$('#notifPanel').hidden) renderNotifPanel();
    if (!loading) {
      const r = parseRoute();
      if (r.view === 'mod' && currentView === 'mod') renderModPage(r.id, true);
      else if (r.view === 'user' && currentView === 'user') { viewingUserId = r.id; renderUserProfile(); }
    }
  }

  
  function resetDraft() { draftGen++; draftFiles = []; draftImages = []; draftVideos = []; pendingCover = null; cropImg = null; }
  function syncRepostUI() {
    const cb = $('#pubRepost');
    const input = $('#pubRepostSource');
    if (!cb || !input) return;
    input.hidden = !cb.checked;
    if (!cb.checked) input.value = '';
  }
  function renderDraftVideos() {
    $('#videoList').innerHTML = draftVideos.map((v, i) => `
      <div class="dynamic-item">
        <span class="di-name" title="${escapeHtml(v.name || v.url)}">${escapeHtml(v.name || v.url)}</span>
        ${v.uploading ? '<span class="di-up">上传中…</span>' : ''}
        <button type="button" class="di-del" data-del-video="${i}">×</button>
      </div>`).join('');
  }
  function addVideoLinkRow() {
    const url = prompt('请输入视频链接：', '');
    if (!url) return;
    const clean = url.trim();
    if (!/^https?:\/\//i.test(clean)) return toast(t('link_invalid'), true);
    draftVideos.push({ type: 'link', name: clean, url: clean });
    renderDraftVideos();
  }
  async function addVideos(files) {
    const MAX = 50 * 1024 * 1024;
    const gen = draftGen;
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('video/')) continue;
      if (file.size > MAX) {
        toast(t('file_too_large', { name: file.name }), true);
        continue;
      }
      const item = { type: 'file', name: file.name, url: '', uploading: true };
      draftVideos.push(item); renderDraftVideos();
      const path = 'mod-videos/' + uid() + '-' + file.name.replace(/[^\w.\-]/g, '_');
      const url = await uploadFile(path, file);
      if (gen !== draftGen) return;
      item.uploading = false;
      if (url) { item.url = url; }
      else {
        const link = prompt('视频「' + file.name + '」上传失败（可能未创建 mod-videos 存储桶或文件过大），请贴视频外链（留空则跳过）：', '');
        if (gen !== draftGen) return;
        if (link && /^https?:\/\//i.test(link.trim())) { item.type = 'link'; item.url = link.trim(); item.name = item.url; }
        else { draftVideos = draftVideos.filter(x => x !== item); }
      }
      renderDraftVideos();
    }
  }
  function renderDraftFiles() {
    $('#downloadList').innerHTML = draftFiles.map((f, i) => {
      const state = f.uploading ? `<span class="di-up">上传中…</span>` : '';
      return `<div class="dynamic-item">
        <span class="di-name" title="${escapeHtml(f.name || f.url)}">${escapeHtml(f.name || f.url)}</span>
        ${state}
        <button type="button" class="di-del" data-del-file="${i}">×</button>
      </div>`;
    }).join('');
  }
  function renderDraftImages() {
    $('#imageList').innerHTML = draftImages.map((src, i) => `
      <div class="image-thumb"><img src="${escapeHtml(src)}" alt="" onerror="this.style.opacity=.3"><button type="button" data-del-img="${i}">×</button></div>`).join('');
  }
  function addLinkRow() {
    const url = prompt('请输入 mod 链接：', '');
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) return toast(t('link_invalid'), true);
    draftFiles.push({ type: 'link', name: url, url });
    renderDraftFiles();
  }
  async function addFiles(files) {
    const MAX = 50 * 1024 * 1024;
    const gen = draftGen;
    for (const file of Array.from(files)) {
      if (file.size > MAX) { toast(t('file_too_large', { name: file.name }), true); continue; }
      const item = { type: 'file', name: file.name, url: '', uploading: true };
      draftFiles.push(item); renderDraftFiles();
      const path = 'mod-files/' + uid() + '-' + file.name.replace(/[^\w.\-]/g, '_');
      const url = await uploadFile(path, file);
      if (gen !== draftGen) return;
      item.uploading = false;
      if (url) { item.url = url; }
      else {
        const link = prompt('「' + file.name + '」上传失败（可能存储已满），请改用外链地址（留空则跳过）：', '');
        if (gen !== draftGen) return;
        if (link && /^https?:\/\//i.test(link.trim())) { item.type = 'link'; item.url = link.trim(); item.name = item.url; }
        else { draftFiles = draftFiles.filter(x => x !== item); }
      }
      renderDraftFiles();
    }
  }
  async function addImages(files) {
    const gen = draftGen;
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/')) continue;
      const path = 'mod-images/' + uid() + '-' + file.name.replace(/[^\w.\-]/g, '_');
      const url = await uploadFile(path, file);
      if (gen !== draftGen) return;
      if (url) { draftImages.push(url); }
      else {
        const link = prompt('图片「' + file.name + '」上传失败，请输入图片外链（留空则用本地预览）：', '');
        if (gen !== draftGen) return;
        if (link && /^https?:\/\//i.test(link)) draftImages.push(link);
        else {
          const reader = new FileReader();
          await new Promise(res => { reader.onload = ev => { draftImages.push(ev.target.result); res(); }; reader.readAsDataURL(file); });
          if (gen !== draftGen) return;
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
    $('#pubRepost').checked = !!(mod && mod.isRepost);
    $('#pubRepostSource').value = (mod && mod.repostSource) || '';
    syncRepostUI();
    const select = $('#pubCategory');
    if (!select.options.length || select.options.length !== CATEGORIES.length + 1) {
      select.innerHTML = `<option value="">${escapeHtml(t('pub_select_category'))}</option>` + CATEGORIES.map(c => `<option value="${c.id}">${escapeHtml(catName(c))}</option>`).join('');
    } else {
      const opts = $$('#pubCategory option');
      if (opts[0]) opts[0].textContent = t('pub_select_category');
      opts.forEach((o, i) => { if (i > 0 && CATEGORIES[i-1]) o.textContent = catName(CATEGORIES[i-1]); });
    }
    renderDraftFiles(); renderDraftImages(); renderDraftVideos();
    $('#pubCoverPreview').src = ''; $('#pubCoverPreview').classList.remove('has-cover');
    const headTitle = $('#publishModal .modal-head h2');
    const submitBtn = form.querySelector('button[type=submit]');
    if (mod) {
      headTitle.textContent = t('detail_edit');
      headTitle.dataset.i18n = 'detail_edit';
      submitBtn.textContent = t('pub_save');
      submitBtn.dataset.i18n = 'pub_save';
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
    } else {
      headTitle.textContent = t('pub_title');
      headTitle.dataset.i18n = 'pub_title';
      submitBtn.textContent = t('pub_submit');
      submitBtn.dataset.i18n = 'pub_submit';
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
    if (!category) return showError('#publishError', t('pub_err_category'));
    if (!title) return showError('#publishError', t('pub_err_title'));
    if (!desc) return showError('#publishError', t('pub_err_desc'));
    if (draftFiles.some(f => f.uploading) || draftVideos.some(v => v.uploading)) return showError('#publishError', t('pub_err_uploading'));
    const validFiles = draftFiles.filter(f => f.url);
    const validVideos = draftVideos.filter(v => v && v.url && /^https?:\/\//i.test(v.url))
      .map(v => ({ type: v.type === 'file' ? 'file' : 'link', name: v.name || '', url: v.url }));
    const primaryDownload = validFiles[0] ? validFiles[0].url : '';
    let cover = coverInput;
    if (pendingCover) {
      const url = await uploadFile('mod-images/' + uid() + '-cover.jpg', pendingCover);
      if (url) cover = url;
      else if (!cover) return showError('#publishError', t('pub_err_cover'));
    }
    const version = $('#pubVersion').value.trim();
    const isRepost = $('#pubRepost').checked;
    const repostSource = isRepost ? $('#pubRepostSource').value.trim() : '';
    const data = {
      category, title, desc, cover, tags, version, isRepost, repostSource,
      files: validFiles, images: draftImages.filter(Boolean), videos: validVideos, download: primaryDownload,
    };
    let videosDropped = false;
    const admin = isAdmin();
    if (editingModId) {
      const mod = mods.find(m => m.id === editingModId);
      if (!mod || !(mod.authorId === currentUser.id || admin)) return showError('#publishError', t('detail_not_found'));
      const resubmit = mod.status === 'rejected' && !admin;
      const patch = { category, title, description: desc, download: primaryDownload, cover, tags, version, files: validFiles, images: data.images, videos: validVideos, updated_at: Date.now(), is_repost: isRepost, repost_source: repostSource };
      if (resubmit) Object.assign(patch, { status: 'pending', reject_reason: '', reviewed_at: 0 });
      try { videosDropped = !(await dbSaveMod('update', mod.id, patch, validVideos.length)); }
      catch (err) { return showError('#publishError', '保存失败：' + err.message); }
      Object.assign(mod, data, { updatedAt: Date.now() });
      if (resubmit) { mod.status = 'pending'; mod.rejectReason = ''; mod.reviewedAt = 0; }
      if (videosDropped) mod.videos = [];
      if (resubmit) toast(t('mod_review_required'), false, 3600);
      else toast(t('pub_save') + (videosDropped ? t('video_not_saved') : ''), false);
    } else {
      const newMod = {
        id: uid(), ...data,
        authorId: currentUser.id, authorName: currentUser.name, authorAvatar: currentUser.avatar,
        downloads: 0, likes: 0, likedBy: [], createdAt: Date.now(),
        status: admin ? 'approved' : 'pending', rejectReason: '', reviewedAt: admin ? Date.now() : 0,
      };
      try { videosDropped = !(await dbSaveMod('insert', null, modToRow(newMod), validVideos.length)); }
      catch (err) { return showError('#publishError', '发布失败：' + err.message); }
      if (videosDropped) newMod.videos = [];
      mods.unshift(newMod);
      if (admin) { await pushNotificationsForFollowers(newMod); toast('模组发布成功！已关注你的玩家会收到通知'); }
      else toast(t('mod_review_required'), false, 4200);
    }
    closeModal('publishModal'); renderAll();
  }
  
  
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
        return videoCount === 0; 
      }
      throw err;
    }
  }
  async function deleteMod(id) {
    const mod = mods.find(m => m.id === id);
    if (!mod || !currentUser || !(mod.authorId === currentUser.id || isAdmin())) return;
    if (!confirm(t('delete_mod_confirm', { title: mod.title }))) return;
    try {
      await dbDelete('mods', id);
      await dbDeleteWhere('notifications', 'mod_id', id);
      await dbDeleteWhere('mod_comments', 'mod_id', id).catch(() => {});
    } catch (e) { toast(t('action_fail'), true); return; }
    const wasViewing = currentDetailId === id;
    mods = mods.filter(m => m.id !== id);
    notifications = notifications.filter(n => n.modId !== id);
    comments = comments.filter(c => c.modId !== id);
    closeAllModals();
    if (wasViewing) { currentDetailId = null; goHome(); }
    renderAll(); toast(t('detail_delete'));
  }

  
  function isLiked(mod) { return !!(currentUser && (mod.likedBy || []).includes(currentUser.id)); }
  function downloadButtonsHTML(m) {
    const list = (m.files && m.files.length) ? m.files : (m.download ? [{ type:'link', name:m.download, url:m.download }] : []);
    if (!list.length) return `<span class="btn btn-ghost" style="cursor:default">${escapeHtml(t('detail_no_download'))}</span>`;
    return list.map(f => {
      const isFile = f.type === 'file';
      const label = isFile ? escapeHtml(f.name || t('detail_download_file')) : escapeHtml(f.name || t('detail_open_link'));
      const attrs = isFile
        ? `data-direct="${escapeHtml(f.name || 'download')}"`
        : `target="_blank" rel="noopener noreferrer"`;
      return `<a class="btn btn-primary" href="${escapeHtml(f.url)}" ${attrs} data-download="${m.id}">${label}</a>`;
    }).join('');
  }
  async function directDownload(url, name) {
    if (!url) return;
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const blob = await res.blob();
      const obj = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = obj; a.download = name || 'download';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(obj), 5000);
    } catch (e) { window.open(url, '_blank', 'noopener'); }
  }
  function videoHTML(v) {
    const url = typeof v === 'string' ? v : (v && v.url) || '';
    const name = typeof v === 'string' ? '' : (v && v.name) || '';
    if (!/^https?:\/\//i.test(url)) return '';
    const bv = url.match(/bilibili\.com\/video\/(BV[0-9A-Za-z]+)/i);
    if (bv) {
      return videoFacadeHTML(`https://player.bilibili.com/player.html?bvid=${bv[1]}&autoplay=0`, 'Bilibili');
    }
    const yt = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/i);
    if (yt) {
      return videoFacadeHTML(`https://www.youtube.com/embed/${yt[1]}`, 'YouTube');
    }
    if (/\.(mp4|webm|mov|m4v|ogv)(\?|#|$)/i.test(url) || /\/storage\/v1\/object\/public\/mod-videos\//i.test(url)) {
      return `<div class="video-frame"><video src="${escapeHtml(url)}" controls preload="metadata" playsinline></video></div>`;
    }
    return `<a class="video-link-card" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer"><span class="vl-info"><strong>${escapeHtml(name || t('video_link'))}</strong><small>${escapeHtml(url)}</small></span><span class="vl-go">↗</span></a>`;
  }

  function videoFacadeHTML(src, title) {
    return `<div class="video-frame video-facade" data-video-src="${escapeHtml(src)}" data-video-title="${escapeHtml(title)}" role="button" tabindex="0">
      <div class="video-facade-inner">
        <span class="video-play"></span>
        <strong>${escapeHtml(t('video_load'))}</strong>
        <small>${escapeHtml(t('video_load_hint'))}</small>
      </div>
    </div>`;
  }
  function loadVideoFacade(el) {
    const src = el.getAttribute('data-video-src');
    if (!src) return;
    const frame = document.createElement('div');
    frame.className = 'video-frame';
    const iframe = document.createElement('iframe');
    iframe.src = src;
    iframe.title = el.getAttribute('data-video-title') || '';
    iframe.setAttribute('frameborder', '0');
    iframe.setAttribute('allow', 'fullscreen; encrypted-media; picture-in-picture');
    iframe.setAttribute('allowfullscreen', '');
    iframe.setAttribute('referrerpolicy', 'no-referrer');
    frame.appendChild(iframe);
    el.replaceWith(frame);
  }

  function parseRoute() {
    const h = location.hash || '';
    let m = h.match(/^#\/mod\/(.+)$/);
    if (m) return { view: 'mod', id: safeDecode(m[1]) };
    m = h.match(/^#\/user\/(.+)$/);
    if (m) return { view: 'user', id: safeDecode(m[1]) };
    return { view: 'home', anchor: h && h !== '#/' ? safeDecode(h.replace(/^#/, '')) : '' };
  }
  let currentView = 'home';
  let searchJump = false;
  function revealExplore() {
    if (currentView !== 'home') return;
    if (hubTab !== 'mod') switchHubTab('mod', false);
    const exp = $('#explore');
    if (!exp) return;
    const top = exp.getBoundingClientRect().top;
    if (top >= 0 && top <= 96) return;
    const root = document.documentElement;
    const prev = root.style.scrollBehavior;
    root.style.scrollBehavior = 'auto';
    exp.scrollIntoView({ block: 'start' });
    root.style.scrollBehavior = prev;
  }
  function showPageView(view) {
    const home = document.querySelector('.hero');
    const homeSections = $('#homeSections');
    if (home) home.hidden = view !== 'home';
    if (homeSections) homeSections.hidden = view !== 'home';
    $('#modPage').hidden = view !== 'mod';
    $('#userPage').hidden = view !== 'user';
  }
  function goHome() {
    const r = parseRoute();
    if (r.view === 'home') {
      currentView = 'home';
      showPageView('home');
      if (!r.anchor) window.scrollTo(0, homeScrollY || 0);
      return;
    }
    if (location.hash === '#/') applyRoute();
    else location.hash = '#/';
  }
  function openDetail(id) {
    if (!id) return;
    closeAllModals();
    const target = '#/mod/' + encodeURIComponent(id);
    if (location.hash === target) applyRoute();
    else location.hash = target;
  }
  function switchHubTab(tab, scroll) {
    if (!['game', 'mod', 'wiki', 'luaapi'].includes(tab)) tab = 'mod';
    hubTab = tab;
    $$('.hub-tab').forEach(b => {
      const on = b.dataset.hubTab === tab;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $$('.hub-panel').forEach(p => { p.hidden = p.dataset.hubPanel !== tab; });
    $$('.nav-links a[data-hub-nav]').forEach(a => a.classList.toggle('active', a.dataset.hubNav === tab));
    if (scroll) scrollToHub();
  }
  function scrollToHub() {
    const bar = $('#hubBar');
    if (!bar) return;
    const root = document.documentElement;
    const prev = root.style.scrollBehavior;
    root.style.scrollBehavior = 'auto';
    bar.scrollIntoView({ block: 'start' });
    root.style.scrollBehavior = prev;
  }
  function openHub(tab) {
    switchHubTab(tab, false);
    if (currentView !== 'home') {
      pendingHubScroll = true;
      if (!location.hash || location.hash === '#/') applyRoute();
      else location.hash = '#/';
    } else scrollToHub();
  }
  function applyRoute() {
    const keep = keepModalsOnRoute;
    keepModalsOnRoute = false;
    if (!keep) { closeLightbox(); closeAllModals(); }
    const r = parseRoute();
    if (r.view === 'mod') {
      if (currentView === 'home') homeScrollY = window.scrollY;
      currentView = 'mod';
      showPageView('mod');
      renderModPage(r.id, false);
      window.scrollTo(0, 0);
      return;
    }
    if (r.view === 'user') {
      if (currentView === 'home') homeScrollY = window.scrollY;
      currentView = 'user';
      viewingUserId = r.id;
      showPageView('user');
      renderUserProfile();
      window.scrollTo(0, 0);
      return;
    }
    const wasPage = currentView !== 'home';
    currentView = 'home';
    showPageView('home');
    if (homeDirty) { homeDirty = false; renderCategories(); renderMods(); }
    const jump = searchJump;
    searchJump = false;
    if (jump) {
      switchHubTab('mod', false);
      revealExplore();
    } else if (r.anchor) {
      const anchorTab = { install: 'game', explore: 'mod', categories: 'mod', wiki: 'wiki', luaapi: 'luaapi' }[r.anchor];
      if (anchorTab && hubTab !== anchorTab) switchHubTab(anchorTab, false);
      const el = document.getElementById(r.anchor);
      if (el) el.scrollIntoView({ behavior: wasPage ? 'auto' : 'smooth', block: 'start' });
    } else if (wasPage) {
      window.scrollTo(0, homeScrollY || 0);
    }
    if (pendingHubScroll) { pendingHubScroll = false; requestAnimationFrame(scrollToHub); }
  }

  function commentsFor(modId) {
    return comments.filter(c => c.modId === modId).sort((a, b) => a.createdAt - b.createdAt);
  }
  function commentHTML(c) {
    const canDel = currentUser && (c.userId === currentUser.id || isAdmin());
    return `<div class="comment-item" data-comment="${escapeHtml(c.id)}">
      <img class="comment-avatar" src="${escapeHtml(c.userAvatar || defaultAvatar(c.userName))}" alt="">
      <div class="comment-main">
        <div class="comment-head">
          <strong data-user="${escapeHtml(c.userId)}" role="button" tabindex="0">${escapeHtml(c.userName || t('anonymous'))}</strong>
          <span>${escapeHtml(formatDate(c.createdAt))}</span>
          ${canDel ? `<button type="button" class="comment-del" data-del-comment="${escapeHtml(c.id)}">${escapeHtml(t('comment_delete'))}</button>` : ''}
        </div>
        <div class="comment-body md-body">${renderMarkdown(c.body)}</div>
      </div>
    </div>`;
  }
  function commentsSectionHTML(m) {
    const list = commentsFor(m.id);
    const draft = commentModId === m.id ? commentDraft : '';
    return `<div class="detail-section comments-section" id="commentsSection">
      <h3>${escapeHtml(t('comments_title'))}（${list.length}）</h3>
      <div class="comment-list">
        ${list.length ? list.map(commentHTML).join('') : `<p class="comment-empty">${escapeHtml(t('comment_empty'))}</p>`}
      </div>
      <div class="comment-form">
        <textarea id="commentInput" rows="3" maxlength="2000" placeholder="${escapeHtml(t('comment_ph'))}">${escapeHtml(draft)}</textarea>
        <div class="comment-form-foot">
          <span class="comment-hint">${escapeHtml(t('comment_md_hint'))}</span>
          <button type="button" class="btn btn-primary btn-sm" data-comment-send="${escapeHtml(m.id)}">${escapeHtml(t('comment_send'))}</button>
        </div>
      </div>
    </div>`;
  }
  function captureEditableFocus(root) {
    const ae = document.activeElement;
    if (!ae || !root.contains(ae) || !ae.id) return null;
    if (ae.tagName !== 'TEXTAREA' && ae.tagName !== 'INPUT') return null;
    return { id: ae.id, start: ae.selectionStart, end: ae.selectionEnd, value: ae.value };
  }
  function restoreEditableFocus(s) {
    if (!s) return;
    const el = document.getElementById(s.id);
    if (!el) return;
    if ('value' in el) el.value = s.value;
    el.focus({ preventScroll: true });
    if (typeof s.start === 'number' && el.setSelectionRange) {
      try { el.setSelectionRange(s.start, s.end); } catch (e) {}
    }
  }
  function modDetailSig(m) {
    if (!m) return '';
    return [m.id, m.title, m.desc, m.cover, m.category, m.version, m.status, m.rejectReason || '',
      m.isRepost ? 1 : 0, m.repostSource || '', (m.tags || []).join(','),
      JSON.stringify(m.files || []), (m.images || []).join(','), JSON.stringify(m.videos || []),
      m.authorId, m.authorName, m.authorAvatar || '', m.createdAt].join('|');
  }
  function renderModPage(id, keepScroll = true) {
    const box = $('#detailContent');
    if (!box) return;
    const m0 = mods.find(x => x.id === id);
    const m = canSeeMod(m0) ? m0 : null;
    if (!m) {
      currentDetailId = null;
      detailSig = '';
      box.innerHTML = `<div class="page-missing"><h2>${escapeHtml(t('detail_not_found'))}</h2><p>${escapeHtml(t('detail_not_found_sub'))}</p><button type="button" class="btn btn-primary" data-back-home>${escapeHtml(t('page_back'))}</button></div>`;
      return;
    }
    if (currentDetailId !== id) { commentDraft = ''; commentModId = id; }
    currentDetailId = id;
    detailSig = modDetailSig(m);
    const cat = getCat(m.category);
    const mid = escapeHtml(m.id);
    const tags = (m.tags || []).map(t2 => `<span class="mod-tag">#${escapeHtml(t2)}</span>`).join('');
    const liked = isLiked(m);
    const images = (m.images || []).filter(Boolean);
    const videos = (m.videos || []).filter(Boolean).map(videoHTML).filter(Boolean);
    const canEdit = currentUser && (m.authorId === currentUser.id || isAdmin());
    const y = window.scrollY;
    const focusSnap = keepScroll ? captureEditableFocus(box) : null;
    box.innerHTML = `
      <div class="detail-cover" style="--cover-bg:${cat.bg}">${coverHTML(m)}</div>
      <div class="detail-header">
        <div>
          <h2>${escapeHtml(m.title)}${m.isRepost ? `<span class="repost-chip repost-chip-lg">${escapeHtml(t('repost_badge'))}</span>` : ''}</h2>
          <div class="detail-meta-line">
            <span class="detail-badge" style="--cat-color:${cat.color}">${escapeHtml(catName(cat))}</span>
            ${m.status === 'pending' ? `<span class="detail-status">${escapeHtml(t('status_pending'))}</span>` : ''}
            ${m.status === 'rejected' ? `<span class="detail-status rejected">${escapeHtml(t('status_rejected'))}</span>` : ''}
            ${m.version ? `<span>${escapeHtml(t('detail_version'))} ${escapeHtml(m.version)}</span>` : ''}
            <span>${escapeHtml(t('detail_published'))} ${escapeHtml(formatDate(m.createdAt))}</span>
            <span data-stat-dl="${mid}">${escapeHtml(t('mod_stat_downloads'))} ${formatNum(m.downloads||0)}</span>
            <span data-stat-lk="${mid}">${escapeHtml(t('mod_stat_likes'))} ${formatNum(m.likes||0)}</span>
          </div>
        </div>
      </div>
      ${m.isRepost ? `<div class="repost-note"><strong>${escapeHtml(t('repost_badge'))}</strong><span>${escapeHtml(t('repost_note'))}${m.repostSource ? ' · ' + escapeHtml(t('repost_source_label')) + escapeHtml(m.repostSource) : ''}</span></div>` : ''}
      ${m.status === 'rejected' && m.rejectReason ? `<div class="reject-note"><strong>${escapeHtml(t('mod_rejected_msg'))}</strong><span>${escapeHtml(m.rejectReason)}</span></div>` : ''}
      <div class="detail-author-box" data-user="${escapeHtml(m.authorId)}" role="button" tabindex="0" style="cursor:pointer" title="${escapeHtml(t('detail_author_tip'))}">
        <img src="${escapeHtml(m.authorAvatar || defaultAvatar(m.authorName))}" alt="" loading="lazy" decoding="async">
        <div><strong>${escapeHtml(m.authorName)}</strong><span>${escapeHtml(t('detail_author_tip'))}</span></div>
      </div>
      <div class="detail-section"><h3>${escapeHtml(t('detail_desc'))}</h3><div class="detail-desc-text md-body">${renderMarkdown(m.desc)}</div></div>
      ${tags ? `<div class="detail-section"><h3>${escapeHtml(t('detail_tags'))}</h3><div class="mod-tags">${tags}</div></div>` : ''}
      ${images.length ? `<div class="detail-section"><h3>${escapeHtml(t('detail_images'))}</h3><div class="detail-gallery">${images.map((src, i) => `<img src="${escapeHtml(src)}" alt="${escapeHtml(t('detail_images'))} ${i + 1}" loading="lazy" decoding="async" data-gallery="${i}" tabindex="0" role="button">`).join('')}</div></div>` : ''}
      ${videos.length ? `<div class="detail-section"><h3>${escapeHtml(t('detail_videos'))}（${videos.length}）</h3><div class="detail-video-grid">${videos.join('')}</div></div>` : ''}
      <div class="detail-section"><h3>${escapeHtml(t('detail_files'))}</h3><div class="detail-downloads">${downloadButtonsHTML(m)}</div></div>
      <div class="detail-actions">
        <button type="button" class="btn btn-outline ${liked ? 'liked' : ''}" data-like="${mid}">${liked ? escapeHtml(t('detail_liked')) : escapeHtml(t('detail_like'))}</button>
        ${canEdit ? `<button type="button" class="btn btn-ghost" data-edit="${mid}">${escapeHtml(t('detail_edit'))}</button><button type="button" class="btn btn-ghost" data-delete="${mid}" style="color:var(--red)">${escapeHtml(t('detail_delete'))}</button>` : ''}
      </div>
      ${commentsSectionHTML(m)}`;
    if (keepScroll) {
      window.scrollTo(0, y);
      restoreEditableFocus(focusSnap);
    }
  }
  function refreshCommentsSection() {
    const m = mods.find(x => x.id === currentDetailId);
    const sec = $('#commentsSection');
    if (!m || !sec) return;
    const y = window.scrollY;
    const taOld = $('#commentInput');
    const focused = !!(taOld && document.activeElement === taOld);
    const selStart = focused ? taOld.selectionStart : 0;
    const selEnd = focused ? taOld.selectionEnd : 0;
    sec.outerHTML = commentsSectionHTML(m);
    const ta = $('#commentInput');
    if (ta && commentModId === m.id) ta.value = commentDraft;
    if (focused && ta) {
      ta.focus();
      try { ta.setSelectionRange(selStart, selEnd); } catch (e) {}
    }
    window.scrollTo(0, y);
  }
  async function sendComment(modId) {
    if (!requireLogin()) return;
    const m = mods.find(x => x.id === modId);
    if (!m) return;
    const input = $('#commentInput');
    const body = input ? input.value.trim() : '';
    if (!body) return toast(t('comment_empty_tip'), true);
    const c = { id: uid(), modId, userId: currentUser.id, userName: currentUser.name, userAvatar: currentUser.avatar || '', body, createdAt: Date.now() };
    const btn = document.querySelector('[data-comment-send]');
    if (btn) btn.disabled = true;
    try { await dbInsert('mod_comments', commentToRow(c)); }
    catch (err) {
      if (btn) btn.disabled = false;
      return toast(t('comment_fail') + '：' + (err.message || ''), true);
    }
    comments.push(c);
    commentDraft = '';
    if (input) input.value = '';
    refreshCommentsSection();
    toast(t('comment_posted'));
    if (m.authorId !== currentUser.id) sendNotif(m.authorId, 'comment', m.title, '', currentUser.id, currentUser.name, currentUser.avatar, modId);
  }
  async function deleteComment(commentId) {
    const c = comments.find(x => x.id === commentId);
    if (!c || !currentUser) return;
    if (!(c.userId === currentUser.id || isAdmin())) return;
    if (!confirm(t('comment_confirm_del'))) return;
    try { await dbDelete('mod_comments', c.id); } catch (e) { return toast(t('comment_fail'), true); }
    comments = comments.filter(x => x.id !== commentId);
    refreshCommentsSection();
    toast(t('comment_deleted'));
  }

  function openLightbox(images, index) {
    lightboxImages = (images || []).slice();
    if (!lightboxImages.length) return;
    lightboxIndex = Math.max(0, Math.min(index || 0, lightboxImages.length - 1));
    renderLightbox();
    $('#lightbox').hidden = false;
    syncBodyOverflow();
  }
  function renderLightbox() {
    const src = lightboxImages[lightboxIndex];
    if (!src) { closeLightbox(); return; }
    $('#lightboxImg').src = src;
    $('#lightboxCounter').textContent = lightboxImages.length > 1 ? (lightboxIndex + 1) + ' / ' + lightboxImages.length : '';
    const single = lightboxImages.length <= 1;
    $('#lightbox').querySelector('[data-lightbox-prev]').hidden = single;
    $('#lightbox').querySelector('[data-lightbox-next]').hidden = single;
  }
  function stepLightbox(delta) {
    if (lightboxImages.length <= 1) return;
    lightboxIndex = (lightboxIndex + delta + lightboxImages.length) % lightboxImages.length;
    renderLightbox();
  }
  function closeLightbox() {
    const lb = $('#lightbox');
    if (!lb || lb.hidden) return;
    lb.hidden = true;
    $('#lightboxImg').src = '';
    lightboxImages = [];
    syncBodyOverflow();
  }

  function openCrop(file) {
    if (!file) return;
    if (!file.type.startsWith('image/')) return toast(t('crop_invalid'), true);
    const reader = new FileReader();
    reader.onload = ev => {
      const img = new Image();
      img.onload = () => {
        cropImg = img;
        cropInit = false;
        $('#cropImage').src = ev.target.result;
        openModal('cropModal');
        requestAnimationFrame(() => layoutCrop());
      };
      img.onerror = () => toast(t('crop_invalid'), true);
      img.src = ev.target.result;
    };
    reader.onerror = () => toast(t('crop_invalid'), true);
    reader.readAsDataURL(file);
  }
  function layoutCrop(reset = false) {
    if (!cropImg) return;
    const stage = $('#cropStage');
    const parentW = stage && stage.parentElement ? stage.parentElement.clientWidth : 560;
    const maxW = Math.min(620, Math.max(240, parentW - 72));
    const maxH = Math.min(420, Math.max(200, window.innerHeight * 0.5));
    const ratio = cropImg.naturalWidth / cropImg.naturalHeight;
    let w = maxW, h = w / ratio;
    if (h > maxH) { h = maxH; w = h * ratio; }
    w = Math.round(w); h = Math.round(h);
    const old = { w: cropView.w || w, h: cropView.h || h };
    cropView = { w, h };
    const imgEl = $('#cropImage');
    imgEl.style.width = w + 'px';
    imgEl.style.height = h + 'px';
    stage.style.width = w + 'px';
    stage.style.height = h + 'px';
    if (!cropInit || reset) {
      let bw = w * 0.86, bh = bw / 2;
      if (bh > h * 0.9) { bh = h * 0.9; bw = bh * 2; }
      cropBox = { x: (w - bw) / 2, y: (h - bh) / 2, w: bw, h: bh };
      cropInit = true;
    } else {
      const fx = w / old.w, fy = h / old.h;
      cropBox = { x: cropBox.x * fx, y: cropBox.y * fy, w: cropBox.w * fx, h: cropBox.h * fy };
    }
    updateCropBox();
  }
  function updateCropBox() {
    const box = $('#cropBox');
    if (!box) return;
    box.style.left = cropBox.x + 'px';
    box.style.top = cropBox.y + 'px';
    box.style.width = cropBox.w + 'px';
    box.style.height = cropBox.h + 'px';
    const el = $('#cropSize');
    if (el) el.textContent = t('crop_ratio');
  }
  function applyCrop() {
    if (!cropImg || !cropView.w) return;
    const sx = cropBox.x * (cropImg.naturalWidth / cropView.w);
    const sy = cropBox.y * (cropImg.naturalHeight / cropView.h);
    const sw = cropBox.w * (cropImg.naturalWidth / cropView.w);
    const sh = cropBox.h * (cropImg.naturalHeight / cropView.h);
    const outW = Math.max(160, Math.min(1280, Math.round(sw)));
    const outH = Math.max(80, Math.round(outW * (sh / sw)));
    const canvas = document.createElement('canvas');
    canvas.width = outW; canvas.height = outH;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#15182e';
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(cropImg, sx, sy, sw, sh, 0, 0, outW, outH);
    const data = canvas.toDataURL('image/jpeg', 0.88);
    pendingCover = data;
    $('#pubCoverPreview').src = data;
    $('#pubCoverPreview').classList.add('has-cover');
    $('#pubCover').value = '';
    cropImg = null;
    closeModal('cropModal');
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
    catch (e) { toast(t('action_fail'), true); return; }
    m.likedBy = likedBy; m.likes = likes;
    syncModStatsDOM();
  }
  async function countDownload(id) {
    const m = mods.find(x => x.id === id);
    if (!m) return;
    const d = (m.downloads||0) + 1;
    try { await dbUpdate('mods', id, { downloads: d }); m.downloads = d; syncModStatsDOM(); } catch (e) {}
  }

  function openUserProfile(userId) {
    const u = getUser(userId);
    if (!u) return toast(t('user_not_found'), true);
    closeAllModals();
    const target = '#/user/' + encodeURIComponent(userId);
    if (location.hash === target) applyRoute();
    else location.hash = target;
  }

  
  function openFindPlayer() {
    openModal('findPlayerModal');
    $('#findPlayerInput').value = '';
    renderFindPlayer('');
    setTimeout(() => $('#findPlayerInput').focus(), 50);
  }
  function renderFindPlayer(query) {
    const box = $('#findPlayerResults');
    const q = (query || '').trim().toLowerCase();
    let list = users.filter(u => !u.isOfficial && canSeeUser(u));
    if (q) list = list.filter(u => `${u.name} ${u.region || ''} ${u.status || ''}`.toLowerCase().includes(q));
    const modCount = new Map();
    visibleMods().forEach(m => modCount.set(m.authorId, (modCount.get(m.authorId) || 0) + 1));
    const followerCount = new Map();
    users.forEach(x => {
      if (x.approved === false) return;
      (x.following || []).forEach(id => followerCount.set(id, (followerCount.get(id) || 0) + 1));
    });
    list.sort((a, b) => {
      const ma = modCount.get(a.id) || 0, mb = modCount.get(b.id) || 0;
      if (ma !== mb) return mb - ma;
      return a.name.localeCompare(b.name, uiLang);
    });
    if (!list.length) {
      box.innerHTML = `<div class="find-player-empty">${escapeHtml(t('find_player_empty'))}</div>`;
      return;
    }
    box.innerHTML = list.map(u => {
      const cnt = modCount.get(u.id) || 0;
      const followers = followerCount.get(u.id) || 0;
      return `<div class="find-player-item" data-find-user="${escapeHtml(u.id)}" tabindex="0" role="button">
        <img src="${escapeHtml(u.avatar || defaultAvatar(u.name))}" alt="" loading="lazy" decoding="async">
        <div class="fp-main"><strong>${escapeHtml(u.name)}</strong><span>${cnt} ${escapeHtml(t('find_player_count'))} · ${followers} ${escapeHtml(t('find_player_followers'))}</span></div>
        <span class="fp-arrow">›</span>
      </div>`;
    }).join('');
  }
  function renderUserProfile() {
    const box = $('#userContent');
    if (!box) return;
    const adminView = isAdmin();
    const u = getUser(viewingUserId);
    if (!u || !canSeeUser(u)) {
      box.innerHTML = `<div class="page-missing"><h2>${escapeHtml(t('user_not_found'))}</h2><p>${escapeHtml(t('detail_not_found_sub'))}</p></div>`;
      return;
    }
    const selfView = !!(currentUser && currentUser.id === u.id);
    const theirMods = mods.filter(m => m.authorId === u.id && canSeeMod(m)).sort((a,b) => b.createdAt - a.createdAt);
    const followers = users.filter(x => x.approved !== false && (x.following || []).includes(u.id)).length;
    const followingCount = (u.following || []).length;
    const self = currentUser && u.id === currentUser.id;
    const statusTag = m => m.status === 'pending' ? ` · ${t('status_pending')}` : (m.status === 'rejected' ? ` · ${t('status_rejected')}` : '');
    const btn = self
      ? `<button class="btn btn-ghost" disabled>${escapeHtml(t('user_self'))}</button>`
      : `<div class="user-actions"><button class="btn ${isFollowing(u.id) ? 'btn-outline' : 'btn-primary'}" data-follow="${u.id}">${isFollowing(u.id) ? escapeHtml(t('user_following')) : escapeHtml(t('user_follow'))}</button><button class="btn btn-outline" data-dm="${u.id}">${escapeHtml(t('dm_start'))}</button></div>`;
    const country = u.country ? (tHas('country_' + String(u.country).toUpperCase()) || u.country) : '';
    box.innerHTML = `
      <div class="profile-header">
        <img class="profile-avatar" src="${escapeHtml(u.avatar || defaultAvatar(u.name))}" alt="头像">
        <div class="profile-info">
          <h2>${escapeHtml(u.name)}</h2>
          <p>${escapeHtml(u.region || t('profile_region'))}${country ? ' · ' + escapeHtml(country) : ''} · ${escapeHtml(u.status || t('profile_status'))}</p>
        </div>
      </div>
      <div class="user-stats-line">
        <span><strong>${theirMods.length}</strong> ${escapeHtml(t('stat_mods'))}</span>
        <span><strong>${followers}</strong> ${escapeHtml(t('find_player_followers'))}</span>
        <span><strong>${followingCount}</strong> ${escapeHtml(t('user_following_count'))}</span>
      </div>
      <div class="user-action-row">${btn}</div>
      ${linksHTML(u)}
      <h3 class="profile-subtitle">${escapeHtml(t('profile_user_mods'))}（${theirMods.length}）</h3>
      <div class="profile-mod-list">
        ${theirMods.length ? theirMods.map(m => {
          const cat = getCat(m.category);
          return `<div class="profile-mod-item" data-user-mod="${escapeHtml(m.id)}" role="button" tabindex="0" style="cursor:pointer">
            ${m.cover ? `<img src="${escapeHtml(m.cover)}" alt="" loading="lazy" decoding="async">` : `<div class="pi-cover" style="background:${cat.bg}"><span>${escapeHtml(catName(cat))}</span></div>`}
            <div class="pi-main"><strong>${escapeHtml(m.title)}</strong><span>${escapeHtml(catName(cat))}${statusTag(m)} · ${escapeHtml(formatDate(m.createdAt))}</span></div>
          </div>`;
        }).join('') : `<p class="user-empty-mods">${escapeHtml(t('user_no_mods'))}</p>`}
      </div>`;
  }

  function renderDraftLinks() {
    const box = $('#profileLinksList');
    if (!box) return;
    box.innerHTML = draftLinks.map((lk, i) => `
      <div class="plink-row" data-link-row="${i}">
        <input class="plink-label" type="text" value="${escapeHtml(lk.label || '')}" placeholder="${escapeHtml(t('profile_link_label'))}" data-link-label="${i}">
        <input class="plink-url" type="url" value="${escapeHtml(lk.url || '')}" placeholder="${escapeHtml(t('profile_link_url'))}" data-link-url="${i}">
        <button type="button" class="icon-btn plink-del" data-link-del="${i}" title="删除">×</button>
      </div>`).join('');
  }
  function linksHTML(user) {
    const links = (user.links || []).filter(l => l && l.url);
    if (!links.length) return '';
    return `<div class="profile-links">
      <h3 class="profile-subtitle">${escapeHtml(t('profile_links'))}</h3>
      <div class="profile-links-list">
        ${links.map(l => {
          let url = String(l.url).trim();
          if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
          return `<a class="profile-link-chip" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(l.label || url)}</a>`;
        }).join('')}
      </div>
    </div>`;
  }

  
  function openProfile() { if (!requireLogin()) return; renderProfile(); openModal('profileModal'); }
  function renderProfile(editMode = false, focusField = null) {
    if (!currentUser) return;
    const myMods = mods.filter(m => m.authorId === currentUser.id).sort((a,b) => b.createdAt - a.createdAt);
    const joinDate = formatDate(currentUser.createdAt);
    const followers = users.filter(u => (u.following || []).includes(currentUser.id)).length;
    const listHTML = myMods.length ? myMods.map(m => {
      const cat = getCat(m.category);
      return `<div class="profile-mod-item">
        ${m.cover ? `<img src="${escapeHtml(m.cover)}" alt="">` : `<div class="pi-cover" style="background:${cat.bg}"><span>${escapeHtml(catName(cat))}</span></div>`}
        <div class="pi-main"><strong>${escapeHtml(m.title)}</strong><span>${escapeHtml(catName(cat))} · ${escapeHtml(t('mod_stat_downloads'))} ${formatNum(m.downloads||0)} · ${escapeHtml(formatDate(m.createdAt))}</span></div>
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
        <div class="form-group"><label for="profileRegionInput">${escapeHtml(t('profile_region'))}</label><input id="profileRegionInput" type="text" value="${escapeHtml(currentUser.region || '')}" placeholder="例如：广东" maxlength="30"></div>
        <div class="form-group"><label for="profileStatusInput">${escapeHtml(t('profile_status'))}</label><input id="profileStatusInput" type="text" value="${escapeHtml(currentUser.status || '')}" placeholder="想说点什么？" maxlength="60"></div>
        <div class="form-group">
          <label>${escapeHtml(t('profile_links'))}</label>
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
        <div class="profile-info"><h2>${escapeHtml(currentUser.name)}</h2><p>${escapeHtml(currentUser.email)} · ${joinDate}</p></div>
        <button class="btn btn-outline" data-profile-edit-mode style="margin-left:auto">${escapeHtml(t('profile_edit'))}</button>
      </div>
      <div class="user-stats-line">
        <span><strong>${myMods.length}</strong> ${escapeHtml(t('stat_mods'))}</span>
        <span><strong>${followers}</strong> ${escapeHtml(t('find_player_followers'))}</span>
        <span><strong>${(currentUser.following||[]).length}</strong> ${escapeHtml(t('user_following_count'))}</span>
        <span>${escapeHtml(currentUser.status || t('profile_status'))}</span>
      </div>
      ${formHTML}
      ${linksHTML(currentUser)}
      <h3 class="profile-subtitle">${escapeHtml(t('profile_my_mods'))}（${myMods.length}）</h3>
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
    rememberAccount(currentUser); profileAvatar = null; renderAll(); renderProfile(false); toast(t('profile_save'));
  }

  
  function openSettings() {
    if (!requireLogin()) return;
    const langSel = $('#setLanguage');
    langSel.innerHTML = Object.keys(window.I18N).map(k => `<option value="${k}">${window.I18N[k].flag} ${window.I18N[k].langName}</option>`).join('');
    const countrySel = $('#setCountry');
    countrySel.innerHTML = '<option value="">—</option>' + COUNTRIES.map(c => `<option value="${c}">${escapeHtml(tHas('country_' + String(c).toUpperCase()) || c)}</option>`).join('');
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
    closeModal('settingsModal');
    toast(t('settings_save'));
  }

  
  function toggleLangPanel() {
    const p = $('#langPanel');
    if (!p.hidden) { p.hidden = true; return; }
    $('#notifPanel').hidden = true;
    $('#langList').innerHTML = Object.keys(window.I18N).map(k => {
      const d = window.I18N[k];
      return `<button class="lang-item ${k === currentLang() ? 'active' : ''}" data-lang="${k}"><span class="li-name">${escapeHtml(d.langName)}</span></button>`;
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
    $('#langPanel').hidden = true;
    toast(window.I18N[code].langName);
  }

  
  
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
    rememberAccount(currentUser); 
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
  
  async function switchToAccount() {
    const u = pendingSwitchUserId ? getUser(pendingSwitchUserId) : null;
    if (!u) return;
    const pw = $('#switchVerifyPw').value;
    $('#switchVerifyError').hidden = true;
    if (!pw) return showError('#switchVerifyError', '请输入密码');
    
    await refreshUsersFromDB();
    const fresh = getUser(u.id) || u;
    const hash = await hashPassword(pw);
    if (!fresh.passwordHash || fresh.passwordHash !== hash) {
      return showError('#switchVerifyError', '密码错误，无法切换账号');
    }
    currentUser = fresh; dmPeerId = null; saveSession(); rememberAccount(fresh);
    uiLang = fresh.language || 'zh-CN'; applyI18n();
    pendingSwitchUserId = null;
    closeAllModals(); renderAll();
    toast('已切换到：' + fresh.name);
  }

  async function sendNotif(toUserId, type, title, reason, fromUserId, fromName, fromAvatar, modId) {
    const row = notifToRow({
      id: uid(), toUserId, fromUserId: fromUserId || '', fromName: fromName || '系统',
      fromAvatar: fromAvatar || '', modId: modId || '', modTitle: title || '',
      read: false, createdAt: Date.now(), type, reason: reason || '',
    });
    try { await dbInsert('notifications', row); notifications.unshift(rowToNotif(row)); } catch (e) {}
  }

  function openAdmin() {
    if (!isAdmin()) return toast('无权限访问', true);
    adminSelected.clear();
    adminTab = 'regusers';
    renderAdmin();
    openModal('adminModal');
  }
  function renderAdmin() {
    $$('.admin-tab').forEach(b => b.classList.toggle('active', b.dataset.admintab === adminTab));
    const box = $('#adminPanel');
    if (adminTab === 'regusers') renderAdminUsers(box);
    else if (adminTab === 'mods') renderAdminMods(box);
    else renderAdminSwitch(box);
  }
  function renderAdminUsers(box) {
    const pending = users.filter(u => u.approved === false && !u.isOfficial);
    if (!pending.length) { box.innerHTML = `<div class="admin-empty">${escapeHtml(t('admin_no_pending_users'))}</div>`; return; }
    box.innerHTML = pending.map(u => `
      <div class="admin-row">
        <img src="${escapeHtml(u.avatar || defaultAvatar(u.name))}" alt="">
        <div class="ar-main"><strong>${escapeHtml(u.name)}</strong><span>${escapeHtml(u.email)} · ${formatDate(u.createdAt)}</span></div>
        <div class="ar-actions">
          <button class="btn btn-primary btn-sm" data-approve-user="${escapeHtml(u.id)}">${escapeHtml(t('audit_approve'))}</button>
          <button class="btn btn-ghost btn-sm" data-reject-user="${escapeHtml(u.id)}" style="color:var(--red)">${escapeHtml(t('audit_reject'))}</button>
        </div>
      </div>`).join('');
  }
  function renderAdminMods(box) {
    const pending = mods.filter(m => m.status === 'pending');
    if (!pending.length) { box.innerHTML = `<div class="admin-empty">${escapeHtml(t('admin_no_pending_mods'))}</div>`; return; }
    box.innerHTML = pending.map(m => `
      <div class="admin-row" style="align-items:flex-start">
        <div class="ar-main">
          <strong>${escapeHtml(m.title)}</strong>
          <span>${escapeHtml(m.authorName)} · ${escapeHtml(catName(getCat(m.category)))} · ${formatDate(m.createdAt)}</span>
          <span style="display:block;margin-top:4px;color:var(--muted)">${escapeHtml(plainDesc(m.desc).slice(0,120))}</span>
        </div>
        <div class="ar-actions">
          <button class="btn btn-outline btn-sm" data-review-mod="${escapeHtml(m.id)}">${escapeHtml(t('audit_edit'))}</button>
          <button class="btn btn-primary btn-sm" data-approve-mod="${escapeHtml(m.id)}">${escapeHtml(t('audit_approve'))}</button>
          <button class="btn btn-ghost btn-sm" data-reject-mod="${escapeHtml(m.id)}" style="color:var(--red)">${escapeHtml(t('audit_reject'))}</button>
        </div>
      </div>`).join('');
  }
  function syncAdminBulkBar() {
    const btn = $('#adminDeleteSelected');
    if (!btn) return;
    const boxes = $$('#adminPanel [data-admin-check]').filter(b => !b.disabled);
    const n = boxes.filter(b => b.checked).length;
    const all = $('#adminSelectAll');
    btn.disabled = n === 0;
    btn.textContent = t('admin_delete_selected') + (n ? '（' + n + '）' : '');
    if (all) {
      all.checked = boxes.length > 0 && n === boxes.length;
      all.indeterminate = n > 0 && n < boxes.length;
    }
  }
  function renderAdminSwitch(box) {
    const list = users.filter(u => !u.isOfficial).sort((a, b) => a.name.localeCompare(b.name, uiLang));
    const ids = new Set(list.map(u => u.id));
    const selfId = currentUser ? currentUser.id : '';
    [...adminSelected].forEach(id => { if (!ids.has(id) || id === selfId) adminSelected.delete(id); });
    box.innerHTML = `<div class="switch-security-note" style="margin-bottom:12px">管理员可直接切换到任意玩家账号（无需密码），请勿滥用。</div>
      <div class="admin-bulk-bar">
        <label class="admin-check-all"><input type="checkbox" id="adminSelectAll"> <span>${escapeHtml(t('admin_select_all'))}</span></label>
        <button type="button" class="btn btn-ghost btn-sm" id="adminDeleteSelected" disabled style="color:var(--red)">${escapeHtml(t('admin_delete_selected'))}</button>
      </div>
      <div class="switch-list">` + list.map(u => {
      const self = selfId && u.id === selfId;
      return `<div class="switch-item admin-account-item ${self ? 'current' : ''}">
        <input type="checkbox" class="admin-user-check" data-admin-check="${escapeHtml(u.id)}" ${self ? 'disabled' : ''} ${adminSelected.has(u.id) ? 'checked' : ''} aria-label="${escapeHtml(u.name)}">
        <button type="button" class="admin-account-main" data-admin-switch="${escapeHtml(u.id)}">
          <img src="${escapeHtml(u.avatar || defaultAvatar(u.name))}" alt="" loading="lazy" decoding="async">
          <span class="switch-info"><strong>${escapeHtml(u.name)}</strong><small>${escapeHtml(maskEmail(u.email))}</small></span>
          ${self ? '<span class="switch-tag">当前</span>' : ''}
        </button>
        <button type="button" class="btn btn-ghost btn-sm admin-account-del" data-admin-delete="${escapeHtml(u.id)}" ${self ? 'disabled' : ''} style="color:var(--red)">${escapeHtml(t('admin_delete_account'))}</button>
      </div>`;
    }).join('') + `</div>`;
    syncAdminBulkBar();
  }
  async function adminDeleteUsers(ids) {
    if (!isAdmin()) return;
    const selfId = currentUser ? currentUser.id : '';
    const targets = [...new Set(ids)].filter(id => id !== selfId && users.some(u => u.id === id && !u.isOfficial));
    if (!targets.length) { toast(t('admin_delete_self_tip'), true); return; }
    if (!confirm(t('admin_delete_confirm', { count: targets.length }))) return;
    let failed = 0;
    for (const id of targets) {
      try { await purgeUser(id); adminSelected.delete(id); }
      catch (e) { failed++; }
    }
    renderAdmin(); renderAll();
    if (failed) toast(t('admin_delete_fail', { failed }), true, 4200);
    else toast(t('admin_deleted', { count: targets.length }));
  }
  async function approveUser(userId) {
    if (!isAdmin()) return;
    const u = getUser(userId);
    if (!u) return;
    try { await dbUpdate('users', userId, { approved: true }); }
    catch (e) { return toast('操作失败：' + e.message, true); }
    u.approved = true;
    await sendNotif(userId, 'reg_approved', t('reg_approved_msg'), '', currentUser.id, currentUser.name, currentUser.avatar, '');
    renderAdmin(); toast('已通过 ' + u.name + ' 的注册申请');
  }
  async function rejectUser(userId) {
    if (!isAdmin()) return;
    const u = getUser(userId);
    if (!u) return;
    const reason = prompt('请输入拒绝理由（可留空）：', '') || '';
    try {
      await Promise.all([
        dbDeleteWhere('mods', 'author_id', userId),
        dbDeleteWhere('notifications', 'to_user_id', userId),
        dbDelete('users', userId),
      ]);
    } catch (e) { return toast('操作失败：' + e.message, true); }
    mods = mods.filter(m => m.authorId !== userId);
    users = users.filter(x => x.id !== userId);
    forgetAccount(userId);
    renderAdmin(); renderAll(); toast('已拒绝并删除 ' + u.name + ' 的账号');
  }
  async function approveMod(modId) {
    if (!isAdmin()) return;
    const m = mods.find(x => x.id === modId);
    if (!m) return;
    const reviewedAt = Date.now();
    try { await dbUpdate('mods', modId, { status: 'approved', reject_reason: '', reviewed_at: reviewedAt }); }
    catch (e) { return toast('操作失败：' + e.message, true); }
    m.status = 'approved'; m.rejectReason = ''; m.reviewedAt = reviewedAt;
    await sendNotif(m.authorId, 'mod_approved', t('mod_approved_msg'), '', currentUser.id, currentUser.name, currentUser.avatar, m.id);
    await pushNotificationsForFollowers(m);
    renderAdmin(); renderAll(); toast('模组已通过审核：' + m.title);
  }
  async function rejectMod(modId) {
    if (!isAdmin()) return;
    const m = mods.find(x => x.id === modId);
    if (!m) return;
    const reason = prompt('请输入审核失败理由（会通知作者）：', '');
    if (reason === null) return;
    const reviewedAt = Date.now();
    try { await dbUpdate('mods', modId, { status: 'rejected', reject_reason: reason.trim(), reviewed_at: reviewedAt }); }
    catch (e) { return toast('操作失败：' + e.message, true); }
    m.status = 'rejected'; m.rejectReason = reason.trim(); m.reviewedAt = reviewedAt;
    await sendNotif(m.authorId, 'mod_rejected', t('mod_rejected_msg'), reason.trim(), currentUser.id, currentUser.name, currentUser.avatar, m.id);
    renderAdmin(); renderAll(); toast('模组已拒绝：' + m.title);
  }
  function reviewModEdit(modId) {
    const m = mods.find(x => x.id === modId);
    if (!m) return;
    closeModal('adminModal');
    setTimeout(() => openPublish(m), 60);
  }
  function adminSwitchTo(userId) {
    if (!isAdmin()) return;
    const u = getUser(userId);
    if (!u) return;
    currentUser = u; dmPeerId = null; saveSession(); rememberAccount(u);
    uiLang = u.language || 'zh-CN'; applyI18n();
    closeAllModals(); renderAll();
    toast('管理员已切换到：' + u.name);
  }

  function unreadDmCount() {
    if (!currentUser) return 0;
    return messages.filter(m => m.receiverId === currentUser.id && !m.read).length;
  }
  function renderDmBadge() {
    const b = $('#dmUnreadBadge');
    if (!b) return;
    const n = unreadDmCount();
    b.hidden = n === 0;
    b.textContent = n > 99 ? '99+' : String(n);
  }
  function dmThread(aId, bId) {
    return messages.filter(m => (m.senderId === aId && m.receiverId === bId) || (m.senderId === bId && m.receiverId === aId))
      .sort((a, b) => a.createdAt - b.createdAt);
  }
  function isMutualFollow(aId, bId) {
    const a = getUser(aId), b = getUser(bId);
    return !!(a && b && (a.following || []).includes(bId) && (b.following || []).includes(aId));
  }
  function dmCanSend(fromId, toId) {
    if (isMutualFollow(fromId, toId)) return true;
    const th = dmThread(fromId, toId);
    if (!th.length) return true;
    return th[th.length - 1].senderId !== fromId;
  }
  function dmPeerInfo(peerId) {
    const u = getUser(peerId);
    if (u) return u;
    const last = messages.filter(m => m.senderId === peerId || m.receiverId === peerId).sort((a, b) => b.createdAt - a.createdAt)[0];
    if (last) {
      return last.senderId === peerId
        ? { id: peerId, name: last.senderName, avatar: last.senderAvatar }
        : { id: peerId, name: last.receiverName, avatar: last.receiverAvatar };
    }
    return { id: peerId, name: peerId, avatar: '' };
  }
  function dmConversations() {
    if (!currentUser) return [];
    const map = new Map();
    messages.forEach(m => {
      if (m.senderId !== currentUser.id && m.receiverId !== currentUser.id) return;
      const peer = m.senderId === currentUser.id ? m.receiverId : m.senderId;
      const cur = map.get(peer);
      if (!cur || m.createdAt > cur.lastAt) map.set(peer, { peerId: peer, lastAt: m.createdAt, lastBody: m.body, lastSender: m.senderId });
    });
    return Array.from(map.values()).map(x => {
      const p = dmPeerInfo(x.peerId);
      const unread = messages.filter(m => m.senderId === x.peerId && m.receiverId === currentUser.id && !m.read).length;
      return { ...x, name: p.name || '', avatar: p.avatar || '', unread };
    }).sort((a, b) => b.lastAt - a.lastAt);
  }
  async function markDmRead(peerId) {
    if (!currentUser || !peerId) return;
    const unread = messages.filter(m => m.senderId === peerId && m.receiverId === currentUser.id && !m.read);
    if (!unread.length) return;
    unread.forEach(m => m.read = true);
    renderDmBadge();
    try { await Promise.all(unread.map(m => dbUpdate('direct_messages', m.id, { is_read: true }))); } catch (e) {}
  }
  function renderDmSide() {
    const box = $('#dmConvs');
    if (!box || !currentUser) return;
    const q = dmSearchQuery.trim().toLowerCase();
    if (q) {
      const list = users.filter(u => !u.isOfficial && u.id !== currentUser.id && canSeeUser(u) && `${u.name} ${u.region || ''}`.toLowerCase().includes(q)).slice(0, 30);
      if (!list.length) { box.innerHTML = `<div class="dm-empty" style="min-height:120px"><p>${escapeHtml(t('dm_no_results'))}</p></div>`; return; }
      box.innerHTML = list.map(u => `<button class="dm-conv ${u.id === dmPeerId ? 'active' : ''}" data-dm-peer="${escapeHtml(u.id)}" type="button">
        <img src="${escapeHtml(u.avatar || defaultAvatar(u.name))}" alt="">
        <span class="dm-conv-info"><strong>${escapeHtml(u.name)}</strong><small>${escapeHtml(t('dm_start'))}</small></span>
      </button>`).join('');
      return;
    }
    const convs = dmConversations();
    if (!convs.length) {
      box.innerHTML = `<div class="dm-empty" style="min-height:140px"><p>${escapeHtml(t('dm_empty'))}</p><small>${escapeHtml(t('dm_empty_sub'))}</small></div>`;
      return;
    }
    box.innerHTML = convs.map(c => `<button class="dm-conv ${c.peerId === dmPeerId ? 'active' : ''}" data-dm-peer="${escapeHtml(c.peerId)}" type="button">
      <img src="${escapeHtml(c.avatar || defaultAvatar(c.name))}" alt="">
      <span class="dm-conv-info"><strong>${escapeHtml(c.name)}</strong><small>${escapeHtml((c.lastSender === currentUser.id ? currentUser.name + ': ' : '') + c.lastBody)}</small></span>
      <span class="dm-conv-time">${formatDate(c.lastAt)}</span>
      ${c.unread ? `<span class="dm-unread">${c.unread > 99 ? '99+' : c.unread}</span>` : ''}
    </button>`).join('');
  }
  function renderDmChat() {
    const head = $('#dmChatHead'), box = $('#dmMessages'), note = $('#dmLimitNote'), form = $('#dmForm'), input = $('#dmInput');
    if (!head || !box || !note || !form || !input) return;
    if (!currentUser || !dmPeerId) {
      head.innerHTML = '';
      box.innerHTML = `<div class="dm-empty"><p>${escapeHtml(t('dm_select'))}</p></div>`;
      note.hidden = true; form.hidden = true; return;
    }
    const p = dmPeerInfo(dmPeerId);
    const mutual = isMutualFollow(currentUser.id, dmPeerId);
    head.innerHTML = `<img src="${escapeHtml(p.avatar || defaultAvatar(p.name))}" alt="">
      <div class="dm-chat-head-info"><strong>${escapeHtml(p.name || '')}</strong>
        <span class="dm-follow-tag ${mutual ? 'mutual' : ''}">${escapeHtml(mutual ? t('dm_mutual') : t('dm_not_mutual'))}</span>
      </div>`;
    const th = dmThread(currentUser.id, dmPeerId);
    const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    box.innerHTML = th.length ? th.map(m => {
      const mine = m.senderId === currentUser.id;
      return `<div class="dm-msg ${mine ? 'mine' : ''}"><div class="dm-bubble">${escapeHtml(m.body)}</div><span class="dm-msg-time">${formatDate(m.createdAt)}</span></div>`;
    }).join('') : `<div class="dm-empty"><p>${escapeHtml(t('dm_empty_sub'))}</p></div>`;
    form.hidden = false;
    const can = dmCanSend(currentUser.id, dmPeerId);
    const last = th[th.length - 1];
    if (mutual) note.hidden = true;
    else if (!th.length) { note.hidden = false; note.textContent = t('dm_first_limit'); }
    else if (last && last.senderId === currentUser.id) { note.hidden = false; note.textContent = t('dm_limit'); }
    else { note.hidden = false; note.textContent = t('dm_not_mutual'); }
    input.disabled = !can;
    const btn = form.querySelector('button[type=submit]');
    if (btn) btn.disabled = !can;
    if (nearBottom || th.length <= 1) requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; });
  }
  function openMessages(peerId = null) {
    if (!requireLogin()) return;
    closeAllModals();
    if (peerId) dmPeerId = peerId;
    if (dmPeerId === currentUser.id) dmPeerId = null;
    if (!dmPeerId) { const c = dmConversations()[0]; if (c) dmPeerId = c.peerId; }
    dmSearchQuery = '';
    const si = $('#dmSearch'); if (si) si.value = '';
    openModal('dmModal');
    if (dmPeerId) markDmRead(dmPeerId);
    renderDmSide();
    renderDmChat();
  }
  async function sendDirectMessage(e) {
    if (e) e.preventDefault();
    if (!currentUser || !dmPeerId) return;
    const input = $('#dmInput');
    const body = input.value.trim();
    if (!body) return;
    if (!dmCanSend(currentUser.id, dmPeerId)) { toast(t('dm_limit'), true); return; }
    const peer = getUser(dmPeerId) || dmPeerInfo(dmPeerId);
    const msg = {
      id: uid(), senderId: currentUser.id, senderName: currentUser.name, senderAvatar: currentUser.avatar || '',
      receiverId: dmPeerId, receiverName: peer.name || '', receiverAvatar: peer.avatar || '',
      body, read: false, createdAt: Date.now(),
    };
    input.disabled = true;
    try { await dbInsert('direct_messages', messageToRow(msg)); }
    catch (err) { input.disabled = false; return toast(t('action_fail') + '：' + (err.message || ''), true, 4600); }
    messages.push(msg);
    input.value = '';
    input.disabled = false;
    await sendNotif(dmPeerId, 'dm', t('notif_dm'), '', currentUser.id, currentUser.name, currentUser.avatar, '');
    renderDmSide();
    renderDmChat();
    const box = $('#dmMessages');
    requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; });
  }

  function markLiveSnapshot() {
    knownModIds = new Set(mods.map(m => m.id));
    knownNotifIds = new Set(notifications.map(n => n.id));
    knownMsgIds = new Set(messages.map(m => m.id));
  }
  function startLiveSync() {
    if (syncTimer) return;
    markLiveSnapshot();
    syncTimer = setInterval(() => {
      if (document.visibilityState === 'visible' && !offline) liveSync();
    }, 20000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && !offline) liveSync();
    });
  }
  async function liveSync() {
    if (syncing || offline) return;
    syncing = true;
    try {
      const sigMods = () => mods.map(m => [m.id, m.likes || 0, m.downloads || 0, m.status || '', m.updatedAt || 0, m.title, m.cover || '', m.isRepost ? 1 : 0, m.repostSource || ''].join(':')).join('|');
      const sigUsers = () => users.map(u => [u.id, u.name, u.avatar || '', (u.following || []).length, u.approved ? 1 : 0].join(':')).join('|');
      const sigNotifs = () => notifications.map(n => n.id + (n.read ? '1' : '0')).join('|');
      const sigForum = () => forumTopics.map(x => [x.id, x.views, x.replyCount, x.pinned ? 1 : 0, x.locked ? 1 : 0].join(':')).join('|') + '|' + forumPosts.map(p => p.id).join(',');
      const sigMsgs = () => messages.map(m => m.id + (m.read ? '1' : '0')).join('|');
      const sigComments = () => comments.map(c => [c.id, c.modId, c.body, c.userId].join(':')).join('|');
      const prevMods = sigMods(), prevUsers = sigUsers(), prevNotifs = sigNotifs(), prevForum = sigForum(), prevMsgSig = sigMsgs(), prevCommentSig = sigComments();
      const needSocial = !!currentUser;
      const routeNow = parseRoute();
      const onDetail = routeNow.view === 'mod';
      const [uRows, mRows, nRows, tRows, pRows, msgRows, cRows] = await Promise.all([
        dbFetchAll('users').catch(() => null),
        dbFetchAll('mods').catch(() => null),
        needSocial ? dbFetchAll('notifications').catch(() => null) : Promise.resolve(notifications),
        fetchOptional('forum_topics'),
        fetchOptional('forum_posts'),
        needSocial ? fetchOptional('direct_messages') : Promise.resolve(messages),
        onDetail ? fetchOptional('mod_comments') : Promise.resolve(null),
      ]);
      if (!uRows || !mRows || !nRows) return;
      users = uRows.map(rowToUser);
      mods = mRows.map(rowToMod);
      notifications = nRows.map(rowToNotif);
      writeCache({
        users: uRows, mods: mRows, notifications: nRows,
        forum_topics: tRows || [], forum_posts: pRows || [],
        direct_messages: msgRows || [], mod_comments: cRows || [],
      });
      if (tRows) forumTopics = tRows.map(rowToTopic);
      if (pRows) forumPosts = pRows.map(rowToPost);
      if (msgRows) messages = msgRows.map(rowToMessage);
      if (cRows) comments = cRows.map(rowToComment);
      const freshMods = mods.filter(m => !knownModIds.has(m.id) && m.status === 'approved' && (!currentUser || m.authorId !== currentUser.id));
      const freshNotifs = notifications.filter(n => !knownNotifIds.has(n.id) && currentUser && n.toUserId === currentUser.id);
      const freshMsgs = messages.filter(m => !knownMsgIds.has(m.id) && currentUser && m.receiverId === currentUser.id);
      markLiveSnapshot();
      let userUiDirty = false;
      if (currentUser) {
        const fresh = users.find(u => u.id === currentUser.id);
        if (!fresh || fresh.approved === false) { currentUser = null; saveSession(); closeAllModals(); userUiDirty = true; if (currentView !== 'home') goHome(); }
        else currentUser = fresh;
      }
      const nextMods = sigMods(), nextUsers = sigUsers(), nextNotifs = sigNotifs(), nextForum = sigForum(), nextMsgSig = sigMsgs(), nextCommentSig = sigComments();
      const modsChanged = prevMods !== nextMods, usersChanged = prevUsers !== nextUsers;
      if (modsChanged || usersChanged) {
        if (currentView === 'home') { if (!loading) { renderCategories(); renderMods(); } }
        else homeDirty = true;
      }
      if (usersChanged || userUiDirty) renderUserArea();
      if (prevNotifs !== nextNotifs || usersChanged || userUiDirty) renderBell();
      if (prevMsgSig !== nextMsgSig || usersChanged) renderDmBadge();
      if (prevNotifs !== nextNotifs) { if (!$('#notifPanel').hidden) renderNotifPanel(); }
      if (prevForum !== nextForum) {
        renderForum();
        if (!$('#forumTopicModal').hidden) {
          const bodyEl = $('#forumReplyBody');
          const draft = bodyEl ? bodyEl.value : '';
          const focusId = document.activeElement && document.activeElement.id;
          renderForumTopic();
          const bodyEl2 = $('#forumReplyBody');
          if (bodyEl2 && draft) bodyEl2.value = draft;
          if (focusId && $('#' + focusId)) $('#' + focusId).focus();
        }
      }
      const r = routeNow;
      if (r.view === 'mod' && currentView === 'mod') {
        const exists = mods.find(m => m.id === r.id);
        if (!exists && currentDetailId === r.id) {
          currentDetailId = null;
          detailSig = '';
          goHome();
        } else if (exists && currentDetailId === r.id) {
          if (modDetailSig(exists) !== detailSig) renderModPage(r.id, true);
          else {
            if (modsChanged) syncModStatsDOM();
            if (prevCommentSig !== nextCommentSig) refreshCommentsSection();
          }
        }
      }
      if (r.view === 'user' && currentView === 'user' && (usersChanged || modsChanged)) {
        viewingUserId = r.id;
        renderUserProfile();
      }
      if (!$('#adminModal').hidden && !$('#adminPanel').contains(document.activeElement)) renderAdmin();
      if ((prevMsgSig !== nextMsgSig || usersChanged) && !$('#dmModal').hidden) {
        const inp = $('#dmInput');
        const draft = inp && !inp.disabled ? inp.value : '';
        const selS = inp ? inp.selectionStart : 0, selE = inp ? inp.selectionEnd : 0;
        const focused = inp && document.activeElement === inp;
        if (dmPeerId) markDmRead(dmPeerId);
        renderDmSide();
        renderDmChat();
        const inp2 = $('#dmInput');
        if (inp2) {
          if (draft && !inp2.disabled) inp2.value = draft;
          if (focused && !inp2.disabled) {
            inp2.focus({ preventScroll: true });
            try { inp2.setSelectionRange(selS, selE); } catch (e) {}
          }
        }
      }
      if (freshMods.length) toast(t('live_new_mod') + freshMods[0].title, false, 3400);
      if (freshMsgs.length) toast(t('live_new_msg') + freshMsgs[0].senderName, false, 3400);
      else if (freshNotifs.length) {
        if (freshNotifs[0].type === 'mod_approved' || freshNotifs[0].type === 'mod_rejected' || freshNotifs[0].type === 'comment') {
          if (freshNotifs[0].type === 'comment') toast(t('notif_comment'), false, 3400);
          else toast(t(freshNotifs[0].type === 'mod_approved' ? 'mod_approved_msg' : 'mod_rejected_msg'), false, 3400);
        }
      }
    } catch (e) {
    } finally { syncing = false; }
  }

  const FORUM_CATS = { general:'forum_cat_general', help:'forum_cat_help', share:'forum_cat_share', showcase:'forum_cat_showcase' };
  function forumCatName(c) { return t(FORUM_CATS[c] || 'forum_cat_general'); }
  function getFilteredTopics() {
    const q = forumSearch.trim().toLowerCase();
    let list = forumTopics.slice();
    if (q) list = list.filter(x => `${x.title} ${x.authorName}`.toLowerCase().includes(q));
    list.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return (b.lastReplyAt || b.createdAt) - (a.lastReplyAt || a.createdAt);
    });
    return list;
  }
  function renderForum() {
    const box = $('#forumList');
    if (!box) return;
    const list = getFilteredTopics();
    if (!list.length) {
      box.innerHTML = '';
      $('#forumEmpty').hidden = false;
      return;
    }
    $('#forumEmpty').hidden = true;
    box.innerHTML = list.map(x => `
      <div class="forum-item" data-topic="${escapeHtml(x.id)}">
        <span class="fi-cat" data-c="${escapeHtml(x.category)}">${escapeHtml(forumCatName(x.category))}</span>
        <div class="fi-main">
          <h3>${x.pinned ? `<span class="forum-flag">${escapeHtml(t('forum_pinned'))}</span>` : ''}${x.locked ? `<span class="forum-flag locked">${escapeHtml(t('forum_locked'))}</span>` : ''}${escapeHtml(x.title)}${x.flair ? `<span class="flair" data-f="${escapeHtml(x.flair)}">${escapeHtml(tHas('forum_flair_' + x.flair) || x.flair)}</span>` : ''}</h3>
          <p>${escapeHtml(t('forum_by'))} ${escapeHtml(x.authorName)} · ${escapeHtml(formatDate(x.createdAt))}</p>
        </div>
        <div class="fi-meta">
          <span>${escapeHtml(t('forum_replies'))} <strong>${x.replyCount}</strong></span>
          <span>${escapeHtml(t('forum_views'))} ${x.views}</span>
        </div>
      </div>`).join('');
  }
  function openForumTopic(id) {
    if (!requireLogin()) return;
    const topic = forumTopics.find(x => x.id === id);
    if (!topic) return;
    currentTopicId = id;
    topic.views = (topic.views || 0) + 1;
    dbUpdate('forum_topics', id, { views: topic.views }).catch(() => {});
    renderForumTopic();
    openModal('forumTopicModal');
  }
  function renderForumTopic() {
    const topic = forumTopics.find(x => x.id === currentTopicId);
    if (!topic) return;
    const posts = forumPosts.filter(p => p.topicId === topic.id).sort((a,b) => a.createdAt - b.createdAt);
    const admin = isAdmin();
    const modTools = admin ? `
      <button class="btn btn-ghost btn-sm" data-admin-topic="pin">${escapeHtml(topic.pinned ? t('forum_mod_unpin') : t('forum_mod_pin'))}</button>
      <button class="btn btn-ghost btn-sm" data-admin-topic="lock">${escapeHtml(topic.locked ? t('forum_mod_unlock') : t('forum_mod_lock'))}</button>
      <button class="btn btn-ghost btn-sm" data-admin-topic="delete" style="color:var(--red)">${escapeHtml(t('forum_mod_delete'))}</button>` : '';
    const imgsHTML = (arr) => (arr || []).map(src => `<img src="${escapeHtml(src)}" alt="" loading="lazy">`).join('');
    $('#forumTopicContent').innerHTML = `
      <div class="forum-topic-head">
        <h2>${topic.pinned ? `<span class="forum-flag">${escapeHtml(t('forum_pinned'))}</span>` : ''}${escapeHtml(topic.title)}</h2>
        <div class="fth-meta">
          <span>${escapeHtml(forumCatName(topic.category))}</span>
          <span>${escapeHtml(t('forum_by'))} ${escapeHtml(topic.authorName)}</span>
          <span>${escapeHtml(formatDate(topic.createdAt))}</span>
          <span>${escapeHtml(t('forum_views'))} ${topic.views}</span>
          <span>${escapeHtml(t('forum_replies'))} ${topic.replyCount}</span>
          ${topic.flair ? `<span class="flair" data-f="${escapeHtml(topic.flair)}">${escapeHtml(tHas('forum_flair_' + topic.flair) || topic.flair)}</span>` : ''}
        </div>
        <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">${modTools}</div>
      </div>
      <div class="forum-post-list">
        ${posts.map(p => `
          <div class="forum-post">
            <img class="fp-avatar" src="${escapeHtml(p.authorAvatar || defaultAvatar(p.authorName))}" alt="">
            <div class="fp-body">
              <div class="fp-head"><strong>${escapeHtml(p.authorName)}</strong><span>${escapeHtml(formatDate(p.createdAt))}</span></div>
              <div class="fp-text">${escapeHtml(p.body)}${imgsHTML(p.images)}</div>
              <div class="fp-actions">
                ${!topic.locked ? `<button data-quote-post="${escapeHtml(p.id)}">引用回复</button>` : ''}
                ${(currentUser && (p.authorId === currentUser.id || admin)) ? `<button data-del-post="${escapeHtml(p.id)}" style="color:var(--red)">删除</button>` : ''}
              </div>
            </div>
          </div>`).join('')}
      </div>
      ${topic.locked ? `<div class="admin-empty">${escapeHtml(t('forum_locked_tip'))}</div>` : `
      <div class="forum-reply-form">
        <textarea id="forumReplyBody" rows="5" placeholder="${escapeHtml(t('forum_reply_ph'))}"></textarea>
        <div class="add-row" style="margin-bottom:10px">
          <button type="button" id="forumReplyAttachBtn" class="btn btn-ghost btn-sm">＋ ${escapeHtml(t('forum_add_attach'))}</button>
          <input id="forumReplyAttachInput" type="file" accept="image/*" multiple hidden>
        </div>
        <div id="forumReplyAttachList" class="image-list"></div>
        <button class="btn btn-primary" data-send-reply>${escapeHtml(t('forum_reply'))}</button>
      </div>`}`;
  }
  function openForumNew() {
    if (!requireLogin()) return;
    forumAttach = [];
    $('#forumNewForm').reset();
    $('#forumNewError').hidden = true;
    $('#forumAttachList').innerHTML = '';
    openModal('forumNewModal');
  }
  async function handleForumNew(e) {
    e.preventDefault();
    if (!currentUser) return;
    const category = $('#forumCategory').value;
    const flair = $('#forumFlair').value;
    const title = $('#forumTitle').value.trim();
    const body = $('#forumBody').value.trim();
    $('#forumNewError').hidden = true;
    if (!title) return showError('#forumNewError', t('forum_title_label'));
    if (!body) return showError('#forumNewError', t('forum_body'));
    const now = Date.now();
    const topic = {
      id: uid(), category, flair, title, authorId: currentUser.id, authorName: currentUser.name,
      authorAvatar: currentUser.avatar, pinned: false, locked: false, views: 0, replyCount: 0,
      lastReplyAt: now, createdAt: now,
    };
    const post = {
      id: uid(), topicId: topic.id, authorId: currentUser.id, authorName: currentUser.name,
      authorAvatar: currentUser.avatar, body, images: forumAttach.slice(), createdAt: now,
    };
    try {
      await dbInsert('forum_topics', topicToRow(topic));
      await dbInsert('forum_posts', postToRow(post));
    } catch (err) { return showError('#forumNewError', err.message + ' · ' + t('forum_new_fail_hint')); }
    forumTopics.unshift(topic); forumPosts.push(post);
    forumAttach = [];
    $('#forumNewForm').reset(); $('#forumAttachList').innerHTML = '';
    closeModal('forumNewModal'); renderForum();
    toast(t('forum_publish'));
  }
  async function handleForumReply() {
    if (!currentUser) return;
    const topic = forumTopics.find(x => x.id === currentTopicId);
    if (!topic || topic.locked) return;
    const bodyEl = $('#forumReplyBody');
    const body = bodyEl ? bodyEl.value.trim() : '';
    if (!body) return toast(t('forum_reply_empty'), true);
    const now = Date.now();
    const post = {
      id: uid(), topicId: topic.id, authorId: currentUser.id, authorName: currentUser.name,
      authorAvatar: currentUser.avatar, body, images: (window._replyAttach || []).slice(), createdAt: now,
    };
    try {
      await dbInsert('forum_posts', postToRow(post));
      await dbUpdate('forum_topics', topic.id, { reply_count: topic.replyCount + 1, last_reply_at: now });
    } catch (err) { return toast(t('forum_reply_fail') + '：' + err.message, true); }
    forumPosts.push(post);
    topic.replyCount += 1; topic.lastReplyAt = now;
    window._replyAttach = [];
    renderForumTopic(); renderForum(); toast(t('forum_reply'));
  }
  async function handleForumAttach(files, targetList) {
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/')) continue;
      const url = await uploadFile('forum-images/' + uid() + '-' + file.name.replace(/[^\w.\-]/g, '_'), file);
      if (url) { forumAttach.push(url); }
      else {
        const reader = new FileReader();
        await new Promise(res => { reader.onload = ev => { forumAttach.push(ev.target.result); res(); }; reader.readAsDataURL(file); });
      }
      if (targetList) targetList.innerHTML = forumAttach.map(s => `<div class="image-thumb"><img src="${escapeHtml(s)}" alt=""></div>`).join('');
    }
  }
  async function handleReplyAttach(files) {
    window._replyAttach = [];
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/')) continue;
      const url = await uploadFile('forum-images/' + uid() + '-' + file.name.replace(/[^\w.\-]/g, '_'), file);
      if (url) window._replyAttach.push(url);
      else {
        const reader = new FileReader();
        await new Promise(res => { reader.onload = ev => { window._replyAttach.push(ev.target.result); res(); }; reader.readAsDataURL(file); });
      }
    }
    const box = $('#forumReplyAttachList');
    if (box) box.innerHTML = (window._replyAttach || []).map(s => `<div class="image-thumb"><img src="${escapeHtml(s)}" alt=""></div>`).join('');
  }
  async function adminTopicAction(action) {
    const topic = forumTopics.find(x => x.id === currentTopicId);
    if (!topic || !isAdmin()) return;
    if (action === 'delete') {
      if (!confirm('确定删除帖子「' + topic.title + '」及其所有回复吗？')) return;
      try {
        await dbDeleteWhere('forum_posts', 'topic_id', topic.id);
        await dbDelete('forum_topics', topic.id);
      } catch (e) { return toast('删除失败：' + e.message, true); }
      forumPosts = forumPosts.filter(p => p.topicId !== topic.id);
      forumTopics = forumTopics.filter(x => x.id !== topic.id);
      closeModal('forumTopicModal'); renderForum(); toast('已删除帖子');
      return;
    }
    const patch = action === 'pin' ? { pinned: !topic.pinned } : { locked: !topic.locked };
    try { await dbUpdate('forum_topics', topic.id, patch); }
    catch (e) { return toast('操作失败：' + e.message, true); }
    if (action === 'pin') topic.pinned = !topic.pinned;
    else topic.locked = !topic.locked;
    renderForumTopic(); renderForum();
  }
  async function deleteForumPost(postId) {
    const post = forumPosts.find(p => p.id === postId);
    if (!post) return;
    if (!(currentUser && (post.authorId === currentUser.id || isAdmin()))) return;
    if (!confirm('确定删除这条回复吗？')) return;
    try { await dbDelete('forum_posts', postId); }
    catch (e) { return toast('删除失败：' + e.message, true); }
    forumPosts = forumPosts.filter(p => p.id !== postId);
    const topic = forumTopics.find(x => x.id === post.topicId);
    if (topic) { topic.replyCount = Math.max(0, topic.replyCount - 1); }
    renderForumTopic(); renderForum();
  }

  
  function bindEvents() {
    $('#loginBtn').onclick = () => { closeAllModals(); switchAuthTab('login'); openModal('authModal'); };
    $('#registerBtn').onclick = () => { closeAllModals(); switchAuthTab('register'); openModal('authModal'); };
    $('#publishBtn').onclick = () => openPublish();
    $('#heroPublishBtn').onclick = () => openPublish();
    $('#emptyPublishBtn').onclick = () => openPublish();

    $$('[data-close]').forEach(el => el.onclick = () => {
      const m = el.closest('.modal');
      if (!m) return;
      if (m.id === 'cropModal') cropImg = null;
      closeModal(m.id);
    });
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
      if (action === 'messages') { $('#langPanel').hidden = true; const p = $('#notifPanel'); p.hidden = false; renderNotifPanel(); }
      if (action === 'dm') openMessages();
      if (action === 'switch') openSwitchAccount();
      if (action === 'admin') openAdmin();
      if (action === 'logout') handleLogout();
      if (action === 'delete') handleDeleteAccount();
    });

    $$('.nav-links a[data-hub-nav]').forEach(a => {
      a.onclick = e => { e.preventDefault(); openHub(a.dataset.hubNav); };
    });
    if ($('#hubBar')) $('#hubBar').onclick = e => {
      const tab = e.target.closest('[data-hub-tab]');
      if (tab) openHub(tab.dataset.hubTab);
    };
    $$('.nav-links a[data-action="forum"]').forEach(a => a.onclick = () => {
      forumSearch = ''; $('#forumSearch').value = ''; renderForum();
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
      const n = notifications.find(x => x.id === item.dataset.notif);
      markNotifRead(item.dataset.notif);
      $('#notifPanel').hidden = true;
      if (n && n.type === 'dm') { openMessages(n.fromUserId); return; }
      if (item.dataset.mod) openDetail(item.dataset.mod);
    };

    const searchInput = $('#searchInput');
    const flushSearch = () => {
      clearTimeout(searchTimer);
      searchTimer = null;
      const val = searchInput.value;
      const changed = val !== searchQuery;
      const needHome = currentView !== 'home';
      searchQuery = val;
      if (changed) {
        currentPage = 1;
        if (val.trim() && activeCategory !== 'all') { activeCategory = 'all'; renderCategories(); }
      }
      if (needHome) { searchJump = true; goHome(); }
      if (changed || needHome) renderMods();
      if (!searchQuery.trim()) { searchJump = false; return; }
      if (!needHome) { revealExplore(); return; }
      if (currentView === 'home') { searchJump = false; revealExplore(); }
    };
    const queueSearch = () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        searchTimer = null;
        if (searchComposing) return;
        flushSearch();
      }, 120);
    };
    searchInput.oninput = () => { if (!searchComposing) queueSearch(); };
    searchInput.addEventListener('compositionstart', () => { searchComposing = true; clearTimeout(searchTimer); searchTimer = null; });
    searchInput.addEventListener('compositionend', () => { searchComposing = false; queueSearch(); });
    searchInput.onkeydown = e => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      searchComposing = false;
      flushSearch();
    };
    $('#sortSelect').onchange = e => { sortBy = e.target.value; currentPage = 1; renderMods(); };
    if ($('#pagination')) $('#pagination').onclick = e => {
      const btn = e.target.closest('[data-page]');
      if (!btn || btn.disabled) return;
      const page = parseInt(btn.dataset.page, 10);
      if (!page || page === currentPage) return;
      currentPage = page;
      renderMods();
      $('#explore').scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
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
      activeCategory = tab.dataset.cat; currentPage = 1; renderCategories(); renderMods();
      $('#explore').scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    $('#categoryCards').onclick = e => {
      const card = e.target.closest('[data-cat]'); if (!card) return;
      activeCategory = card.dataset.cat; currentPage = 1; renderCategories(); renderMods();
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
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (f) openCrop(f);
    };
    $('#pubCover').oninput = e => { if (e.target.value.trim()) { pendingCover = null; $('#pubCoverPreview').src = e.target.value; $('#pubCoverPreview').classList.add('has-cover'); } };
    $('#pubRepost').onchange = syncRepostUI;
    $('#cropApply').onclick = applyCrop;
    $('#cropCancel').onclick = () => { cropImg = null; closeModal('cropModal'); };
    const cropBoxEl = $('#cropBox');
    if (cropBoxEl) {
      let cropDrag = null;
      cropBoxEl.addEventListener('pointerdown', e => {
        if (!cropImg) return;
        e.preventDefault();
        const isHandle = !!e.target.closest('[data-crop-handle]');
        cropDrag = { mode: isHandle ? 'resize' : 'move', sx: e.clientX, sy: e.clientY, orig: { x: cropBox.x, y: cropBox.y, w: cropBox.w, h: cropBox.h } };
        try { cropBoxEl.setPointerCapture(e.pointerId); } catch (err) {}
      });
      cropBoxEl.addEventListener('pointermove', e => {
        if (!cropDrag || !cropView.w) return;
        const dx = e.clientX - cropDrag.sx, dy = e.clientY - cropDrag.sy;
        const vw = cropView.w, vh = cropView.h;
        if (cropDrag.mode === 'move') {
          cropBox.x = Math.min(Math.max(0, cropDrag.orig.x + dx), vw - cropBox.w);
          cropBox.y = Math.min(Math.max(0, cropDrag.orig.y + dy), vh - cropBox.h);
        } else {
          let nw = Math.max(60, Math.max(cropDrag.orig.w + dx, (cropDrag.orig.h + dy) * 2));
          nw = Math.min(nw, vw - cropDrag.orig.x);
          let nh = nw / 2;
          if (cropDrag.orig.y + nh > vh) { nh = vh - cropDrag.orig.y; nw = nh * 2; }
          cropBox.x = cropDrag.orig.x;
          cropBox.y = cropDrag.orig.y;
          cropBox.w = nw;
          cropBox.h = nh;
        }
        updateCropBox();
      });
      const endDrag = e => { cropDrag = null; try { cropBoxEl.releasePointerCapture(e.pointerId); } catch (err) {} };
      cropBoxEl.addEventListener('pointerup', endDrag);
      cropBoxEl.addEventListener('pointercancel', () => { cropDrag = null; });
    }

    const detailBox = $('#detailContent');
    detailBox.onclick = e => {
      const vfac = e.target.closest('[data-video-src]');
      if (vfac) { loadVideoFacade(vfac); return; }
      const authorBox = e.target.closest('[data-user]');
      if (authorBox) { openUserProfile(authorBox.dataset.user); return; }
      const gimg = e.target.closest('[data-gallery]');
      if (gimg) {
        const m = mods.find(x => x.id === currentDetailId);
        if (m) openLightbox((m.images || []).filter(Boolean), +gimg.dataset.gallery || 0);
        return;
      }
      const like = e.target.closest('[data-like]');
      const edit = e.target.closest('[data-edit]');
      const del = e.target.closest('[data-delete]');
      const dl = e.target.closest('[data-download]');
      const send = e.target.closest('[data-comment-send]');
      const cdel = e.target.closest('[data-del-comment]');
      if (like) toggleLike(like.dataset.like);
      if (edit) { const m = mods.find(x => x.id === edit.dataset.edit); if (m) openPublish(m); }
      if (del) deleteMod(del.dataset.delete);
      if (send) sendComment(send.dataset.commentSend);
      if (cdel) deleteComment(cdel.dataset.delComment);
      if (dl) {
        countDownload(dl.dataset.download);
        if (dl.dataset.direct) { e.preventDefault(); directDownload(dl.getAttribute('href'), dl.dataset.direct); }
      }
    };
    detailBox.oninput = e => {
      if (e.target && e.target.id === 'commentInput') { commentDraft = e.target.value; commentModId = currentDetailId; }
    };
    detailBox.onkeydown = e => {
      if (e.key === 'Enter') {
        const vfac = e.target.closest('[data-video-src]');
        if (vfac) { e.preventDefault(); loadVideoFacade(vfac); return; }
        const gimg = e.target.closest('[data-gallery]');
        if (gimg) {
          const m = mods.find(x => x.id === currentDetailId);
          if (m) openLightbox((m.images || []).filter(Boolean), +gimg.dataset.gallery || 0);
          return;
        }
        const usr = e.target.closest('strong[data-user]');
        if (usr) { openUserProfile(usr.dataset.user); return; }
      }
      if (e.target && e.target.id === 'commentInput' && (e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        if (currentDetailId) sendComment(currentDetailId);
      }
    };
    $('#userContent').onclick = e => {
      const follow = e.target.closest('[data-follow]');
      if (follow) return toggleFollow(follow.dataset.follow);
      const dm = e.target.closest('[data-dm]');
      if (dm) { goHome(); openMessages(dm.dataset.dm); return; }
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

    $$('.admin-tab').forEach(b => b.onclick = () => { adminTab = b.dataset.admintab; if (adminTab !== 'switch') adminSelected.clear(); renderAdmin(); });
    $('#adminPanel').onclick = e => {
      const au = e.target.closest('[data-approve-user]'); if (au) return approveUser(au.dataset.approveUser);
      const ru = e.target.closest('[data-reject-user]'); if (ru) return rejectUser(ru.dataset.rejectUser);
      const am = e.target.closest('[data-approve-mod]'); if (am) return approveMod(am.dataset.approveMod);
      const rm = e.target.closest('[data-reject-mod]'); if (rm) return rejectMod(rm.dataset.rejectMod);
      const em = e.target.closest('[data-review-mod]'); if (em) return reviewModEdit(em.dataset.reviewMod);
      const del = e.target.closest('[data-admin-delete]'); if (del) return adminDeleteUsers([del.dataset.adminDelete]);
      if (e.target.closest('#adminDeleteSelected')) return adminDeleteUsers([...adminSelected]);
      const sw = e.target.closest('[data-admin-switch]'); if (sw) return adminSwitchTo(sw.dataset.adminSwitch);
    };
    $('#adminPanel').onchange = e => {
      if (e.target.id === 'adminSelectAll') {
        $$('#adminPanel [data-admin-check]').forEach(b => {
          if (b.disabled) return;
          b.checked = e.target.checked;
          if (b.checked) adminSelected.add(b.dataset.adminCheck); else adminSelected.delete(b.dataset.adminCheck);
        });
        syncAdminBulkBar();
        return;
      }
      const cb = e.target.closest('[data-admin-check]');
      if (cb) {
        if (cb.checked) adminSelected.add(cb.dataset.adminCheck); else adminSelected.delete(cb.dataset.adminCheck);
        syncAdminBulkBar();
      }
    };

    $('#dmSearch').oninput = e => { dmSearchQuery = e.target.value; renderDmSide(); };
    $('#dmConvs').onclick = e => {
      const item = e.target.closest('[data-dm-peer]');
      if (!item) return;
      dmPeerId = item.dataset.dmPeer;
      dmSearchQuery = '';
      const si = $('#dmSearch'); if (si) si.value = '';
      markDmRead(dmPeerId);
      renderDmSide();
      renderDmChat();
    };
    $('#dmForm').onsubmit = sendDirectMessage;
    $('#dmInput').addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendDirectMessage(); }
    });

    $('#forumSearch').oninput = e => { forumSearch = e.target.value; renderForum(); };
    $('#forumNewBtn').onclick = openForumNew;
    $('#forumNewForm').onsubmit = handleForumNew;
    $('#forumAddAttachBtn').onclick = () => $('#forumAttachInput').click();
    $('#forumAttachInput').onchange = e => { handleForumAttach(e.target.files, $('#forumAttachList')); e.target.value = ''; };
    $('#forumList').onclick = e => { const item = e.target.closest('[data-topic]'); if (item) openForumTopic(item.dataset.topic); };
    $('#forumTopicContent').onclick = e => {
      const pub = e.target.closest('[data-admin-topic]'); if (pub) return adminTopicAction(pub.dataset.adminTopic);
      const qp = e.target.closest('[data-quote-post]');
      if (qp) { const p = forumPosts.find(x => x.id === qp.dataset.quotePost); const el = $('#forumReplyBody'); if (el && p) { el.value = '@' + p.authorName + '：' + el.value; el.focus(); } return; }
      const dp = e.target.closest('[data-del-post]'); if (dp) return deleteForumPost(dp.dataset.delPost);
      if (e.target.closest('[data-send-reply]')) return handleForumReply();
    };
    $('#forumTopicContent').onchange = e => {
      if (e.target.id === 'forumReplyAttachInput') { handleReplyAttach(e.target.files); e.target.value = ''; }
    };
    document.addEventListener('click', e => {
      if (e.target.id === 'forumReplyAttachBtn') $('#forumReplyAttachInput').click();
    });
    document.addEventListener('click', e => {
      if (e.target.closest('[data-back-home]')) { e.preventDefault(); goHome(); return; }
      if (e.target.closest('[data-lightbox-close]')) { closeLightbox(); return; }
      if (e.target.closest('[data-lightbox-prev]')) { stepLightbox(-1); return; }
      if (e.target.closest('[data-lightbox-next]')) { stepLightbox(1); return; }
      if (e.target.id === 'lightbox') { closeLightbox(); }
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        if (!$('#lightbox').hidden) { closeLightbox(); return; }
        if (!$('#cropModal').hidden) { cropImg = null; closeModal('cropModal'); return; }
        closeAllModals(); $('#userDropdown').hidden = true;
        return;
      }
      if (!$('#lightbox').hidden) {
        if (e.key === 'ArrowLeft') stepLightbox(-1);
        if (e.key === 'ArrowRight') stepLightbox(1);
      }
    });
    window.addEventListener('hashchange', applyRoute);
    let vpRaf = 0;
    const syncVisualViewport = () => {
      cancelAnimationFrame(vpRaf);
      vpRaf = requestAnimationFrame(() => {
        const vv = window.visualViewport;
        const h = Math.round((vv && vv.height) || window.innerHeight || 0);
        if (h <= 0) return;
        const root = document.documentElement;
        const val = h + 'px';
        if (root.style.getPropertyValue('--visual-h') !== val) root.style.setProperty('--visual-h', val);
      });
    };
    window.addEventListener('resize', () => {
      if (!$('#cropModal').hidden) layoutCrop();
      syncVisualViewport();
    });
    if (window.visualViewport) window.visualViewport.addEventListener('resize', syncVisualViewport);
    syncVisualViewport();
  }

  
  async function init() {
    applyI18n();
    switchHubTab(hubTab, false);
    try { bindEvents(); }
    catch (e) { console.error('事件绑定异常（请确认 index.html 与 app.js 版本一致）', e); }
    renderAll();
    try { await loadData(); }
    catch (e) { console.error('数据加载异常', e); offline = true; }
    applyI18n();
    loading = false;
    applyRoute();
    renderAll();
    if (offline) toast('无法连接数据库，请检查网络后刷新', true);
    else startLiveSync();
  }
  init();
})();
