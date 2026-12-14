/* ============================================================
   LibreTV 首页逻辑（多源聚合 / 分类海报墙 / 观看记录 / 自动选源）
   ============================================================ */

let currentApiSource = localStorage.getItem('currentApiSource') || 'zy360';
let customApiUrl = localStorage.getItem('customApiUrl') || '';
let currentUser = '访客';

let homeItems = [];
let heroItem = null;
let historyItems = [];
let latestPage = 1;
let allItems = [];          // 首页聚合结果（多页）
const ITEM_MAP = new Map(); // 复合 id -> item

let currentVideoId = null;
let currentVideoTitle = '';
let currentVideoPic = '';
let currentEpisodes = [];
let currentEpIndex = 0;
let episodesReversed = false;

let yaMatches = [];        // 网盘里匹配到的合集
let detailChips = [];       // [{sid,name,label,episodes,height,ttfb,speed,ok,score}]
let activeChip = 0;
let manualPick = false;

let catState = { key: null, page: 0, seen: new Set(), loading: false };
let catBuckets = {};   // 首页各分类的首屏数据

/* ---------- 小工具 ---------- */

function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function apiParams() {
    return currentApiSource === 'custom' && customApiUrl
        ? '&customApi=' + encodeURIComponent(customApiUrl)
        : '&source=' + encodeURIComponent(currentApiSource);
}

function proxied(u) {
    if (!/^https?:\/\//i.test(u || '')) return '';
    // 豆瓣图床允许任意来源直连（带 Referer 即 200），浏览器直连 CDN 比过网关快很多
    if (/^https:\/\/(img\d+)\.doubanio\.com\//i.test(u)) return u;
    return 'img?u=' + encodeURIComponent(u);
}

function posterFallback(img) {
    // 首次失败先重试（网关并发拉图偶尔失败），重试两次仍失败才显示占位图
    const tries = Number(img.dataset.retry || 0);
    const raw = img.dataset.raw || img.getAttribute('src') || '';
    if (tries < 2 && raw) {
        img.dataset.retry = String(tries + 1);
        setTimeout(() => {
            if (tries === 0 && /^https?:\/\//i.test(raw)) {
                // 直连失败 → 改走网关图片代理
                img.src = 'img?u=' + encodeURIComponent(raw);
            } else {
                img.src = ('img?u=' + encodeURIComponent(raw)) + '&r=' + Date.now();
            }
        }, 500 + tries * 800);
        return;
    }
    const box = img.parentNode;
    img.remove();
    if (box && !box.querySelector('.ph')) {
        const ph = document.createElement('div');
        ph.className = 'ph';
        ph.textContent = '🎬';
        box.appendChild(ph);
    }
}

function skeletonRow(el, n) {
    if (!el) return;
    el.innerHTML = Array.from({ length: n }).map(() => '<div class="wcard"><div class="thumb skeleton"></div></div>').join('');
}

function normItem(raw, sid) {
    const vid = String(raw.vod_id || raw.id || '');
    const id = sid + '|' + vid;
    const it = {
        id,
        vid,
        sid,
        title: raw.vod_name || '',
        pic: raw.vod_pic || '',
        type: raw.type_name || '',
        area: raw.vod_area || '',
        year: raw.vod_year || '',
        remarks: raw.vod_remarks || '',
        time: raw.vod_time || '',
        content: (raw.vod_content || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
        meta: [raw.type_name, raw.vod_remarks].filter(Boolean).join(' · ')
    };
    ITEM_MAP.set(id, it);
    return it;
}

function classify(it) {
    const t = (it.type || '') + ' ' + (it.remarks || '');
    if (/动漫|动画/.test(t) && !/动画电影/.test(t)) return 'anime';
    if (/综艺|真人秀|脱口秀|访谈|晚会|娱乐/.test(t)) return 'variety';
    if (/纪录/.test(t)) return 'movie';
    // 注意：「剧情片」「动作片」是电影，不能因为含「剧」就判成电视剧
    if (/剧集|电视剧|连续剧|国产剧|美剧|英剧|日剧|韩剧|港剧|台剧|短剧|网剧/.test(t)) return 'tv';
    if (/电影|片/.test(t)) return 'movie';
    return 'tv';
}

function isWest(it) {
    const s = (it.area || '') + ' ' + (it.type || '');
    return /欧美|美国|美剧|英国|英剧|法国|德国|意大利|西班牙|加拿大|澳大利亚|新西兰|爱尔兰|俄罗斯|瑞典|挪威|丹麦|芬兰|荷兰|波兰|巴西|墨西哥|土耳其|印度|west/i.test(s);
}

function catMatch(it, key) {
    if (key === 'west') return isWest(it);
    if (isWest(it)) return false;
    return classify(it) === key;
}

/* ---------- 卡片 ---------- */

function wcardHTML(it, opt) {
    opt = opt || {};
    const pic = proxied(it.pic);
    const tag = opt.tag || (it.remarks ? String(it.remarks).slice(0, 8) : '');
    const prog = opt.progress ? `<div class="prog"><i style="width:${Math.max(2, Math.min(100, opt.progress))}%"></i></div>` : '';
    const img = pic
        ? `<img src="${esc(pic)}" loading="lazy" alt="" onerror="posterFallback(this)">`
        : `<div class="ph">🎬</div>`;
    return `<div class="wcard" onclick="openDetail('${esc(it.id)}')">
        <div class="thumb ${pic ? '' : 'nopic'}">
            ${img}
            ${tag ? `<span class="tag">${esc(tag)}</span>` : ''}
            ${prog}
        </div>
        <div class="cap">${esc(it.title)}</div>
        ${opt.meta ? `<div class="cap2">${esc(opt.meta)}</div>` : ''}
    </div>`;
}

/* ---------- 用户 ---------- */

async function initUser() {
    try {
        const r = await fetch('api/whoami');
        const d = await r.json();
        currentUser = d.user || '访客';
    } catch (e) {
        currentUser = '访客';
    }
    const nameEl = document.getElementById('navUser');
    const avEl = document.getElementById('userAvatar');
    if (nameEl) nameEl.textContent = currentUser;
    if (avEl) avEl.textContent = (currentUser || '访客').slice(0, 1).toUpperCase();
    const hu = document.getElementById('histUser');
    if (hu) hu.textContent = currentUser;
}

/* ---------- 首页数据 ---------- */

async function fetchLatest(page) {
    const r = await fetch('/api/latest?page=' + page + apiParams());
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json();
    return (d.list || []).map(x => normItem(x, currentApiSource));
}

// 按分类向采集站取片（走 /api/cat，内部用 ac=list 拿到分类树后按 type_id 精确取）
async function fetchCat(key, page, n) {
    try {
        const r = await fetch('/api/cat?key=' + encodeURIComponent(key) + '&page=' + (page || 1) + '&n=' + (n || 3) + apiParams());
        if (!r.ok) return [];
        const d = await r.json();
        if (d.fallback) return [];
        return (d.list || []).map(x => normItem(x, currentApiSource));
    } catch (e) {
        return [];
    }
}

async function loadHome() {
    ['gridLatest', 'gridMovie', 'gridTv', 'gridAnime', 'gridVariety', 'gridWest'].forEach(id => {
        const el = document.getElementById(id);
        skeletonRow(el, id === 'gridLatest' ? 8 : 6);
    });

    const catKeys = ['movie', 'tv', 'anime', 'variety', 'west'];

    // 第一屏：最近更新（3 页）+ 继续观看，先渲染出来，别让用户等分类
    const latestLists = await Promise.all([1, 2, 3].map(p => fetchLatest(p).catch(() => [])));

    allItems = [];
    const seen = new Set();
    latestLists.forEach(list => list.forEach(it => {
        if (!seen.has(it.id)) { seen.add(it.id); allItems.push(it); }
    }));
    latestPage = 3;
    catBuckets = {};

    renderHero();
    renderRows();

    // 第二屏：分类行逐个补充（每行只取 1 个叶子分类，够铺满首屏即可）
    for (const k of catKeys) {
        const list = (await fetchCat(k, 1, 1).catch(() => [])).filter(it => catMatch(it, k));
        if (!list.length) continue;
        catBuckets[k] = list;
        list.forEach(it => { if (!ITEM_MAP.has(it.id)) ITEM_MAP.set(it.id, it); });
        renderRows();
    }
}

function renderHero() {
    const cand = allItems.find(x => x.pic && x.title) || allItems[0];
    if (!cand) return;
    heroItem = cand;
    const bg = proxied(cand.pic);
    const heroBg = document.getElementById('heroBg');
    if (bg) heroBg.style.backgroundImage = `url("${bg}")`;
    document.getElementById('heroTitle').textContent = cand.title;
    const desc = cand.content ? cand.content.slice(0, 140) : [cand.type, cand.area, cand.year].filter(Boolean).join(' · ');
    document.getElementById('heroDesc').textContent = desc;
    document.getElementById('heroBadge').textContent = cand.type || '今日推荐';
}

function renderRows() {
    const take = (key, n) => {
        const fromCat = (catBuckets[key] || []);
        const merged = fromCat.length >= 6 ? fromCat : fromCat.concat(allItems.filter(it => catMatch(it, key)));
        const seen = new Set();
        return merged.filter(it => (seen.has(it.id) ? false : (seen.add(it.id), true))).slice(0, n || 14);
    };

    const latest = allItems.slice(0, 20);
    const movie = take('movie');
    const tv = take('tv');
    const anime = take('anime');
    const variety = take('variety');
    const west = take('west');

    const put = (gridId, secId, list) => {
        const g = document.getElementById(gridId);
        const s = document.getElementById(secId);
        if (!g || !s) return;
        if (!list.length) { s.style.display = 'none'; return; }
        s.style.display = '';
        g.innerHTML = list.map(it => wcardHTML(it, { meta: [it.type, it.remarks].filter(Boolean).slice(0, 2).join(' · ') })).join('');
    };

    put('gridLatest', 'secLatest', latest);
    put('gridMovie', 'secMovie', movie);
    put('gridTv', 'secTv', tv);
    put('gridAnime', 'secAnime', anime);
    put('gridVariety', 'secVariety', variety);
    put('gridWest', 'secWest', west);
    try { initRowScrollers(); } catch (e) {}
}


async function moreLatest() {
    showLoading('换一批…');
    try {
        const list = await fetchLatest(latestPage + 1);
        if (!list.length) { showToast('没有更多了', 'info'); return; }
        latestPage += 1;
        const g = document.getElementById('gridLatest');
        g.innerHTML = list.slice(0, 20).map(it => wcardHTML(it, { meta: it.type })).join('');
        list.forEach(it => { if (!ITEM_MAP.has(it.id)) ITEM_MAP.set(it.id, it); });
        g.parentNode.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) {
        showToast('加载失败，请稍后再试', 'error');
    } finally {
        hideLoading();
    }
}

/* ---------- 豆瓣热门 ---------- */

async function loadDouban() {
    try {
        const r = await fetch('api/douban?type=movie&tag=' + encodeURIComponent('热门') + '&page=1');
        const d = await r.json();
        const list = d.subjects || d.items || [];
        if (!list.length) return;
        const sec = document.getElementById('secDouban');
        const grid = document.getElementById('gridDouban');
        sec.style.display = '';
        grid.innerHTML = list.slice(0, 20).map(x => {
            const cover = proxied(x.cover);
            const name = esc(x.title);
            return `<div class="wcard" onclick="searchByTitle('${esc(x.title).replace(/'/g, '')}')">
                <div class="thumb ${cover ? '' : 'nopic'}">
                    ${cover ? `<img src="${esc(cover)}" loading="lazy" alt="" onerror="posterFallback(this)">` : '<div class="ph">🎬</div>'}
                    <span class="tag">豆瓣 ${esc(x.rate || '-')}</span>
                </div>
                <div class="cap">${name}</div>
            </div>`;
        }).join('');
    } catch (e) { /* 豆瓣不可达时静默跳过 */ }
    try { initRowScrollers(); } catch (e) {}
}


function searchByTitle(title) {
    const input = document.getElementById('searchInput');
    input.value = title;
    search(title);
}

/* ---------- 观看记录 ---------- */

async function loadHistory() {
    try {
        const r = await fetch('api/history');
        const d = await r.json();
        historyItems = d.items || [];
    } catch (e) {
        historyItems = [];
    }
    renderContinue();
    renderHistoryList();
}

function fmtTime(s) {
    s = Math.max(0, Math.floor(Number(s) || 0));
    const m = Math.floor(s / 60), sec = s % 60;
    const h = Math.floor(m / 60);
    return h ? `${h}:${String(m % 60).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}

function histProgress(h) {
    const dur = Number(h.dur) || 0, pos = Number(h.pos) || 0;
    return dur > 0 ? Math.min(100, Math.max(2, (pos / dur) * 100)) : 0;
}

function renderContinue() {
    const sec = document.getElementById('secContinue');
    const grid = document.getElementById('gridContinue');
    const list = historyItems.slice(0, 12);
    if (!list.length) { sec.style.display = 'none'; return; }
    sec.style.display = '';
    grid.innerHTML = list.map(h => {
        const pic = proxied(h.pic);
        return `<div class="wcard" onclick="resumePlay('${esc(h.id)}',${Number(h.ep) || 0})">
            <div class="thumb ${pic ? '' : 'nopic'}">
                ${pic ? `<img src="${esc(pic)}" loading="lazy" alt="" onerror="posterFallback(this)">` : '<div class="ph">🎬</div>'}
                <span class="tag">第${Number(h.ep) + 1}集 · ${esc(fmtTime(h.pos))}</span>
                <div class="prog"><i style="width:${histProgress(h)}%"></i></div>
            </div>
            <div class="cap">${esc(h.title || '未知影片')}</div>
        </div>`;
    }).join('');
    try { initRowScrollers(); } catch (e) {}
}


function renderHistoryList() {
    const list = document.getElementById('historyList');
    const empty = document.getElementById('historyEmpty');
    if (!historyItems.length) {
        list.innerHTML = '';
        empty.style.display = '';
        return;
    }
    empty.style.display = 'none';
    list.innerHTML = historyItems.map(h => {
        const pic = proxied(h.pic);
        return `<div class="hitem" onclick="resumePlay('${esc(h.id)}',${Number(h.ep) || 0})">
            <div class="thumb">
                ${pic ? `<img src="${esc(pic)}" loading="lazy" alt="" onerror="posterFallback(this)">` : '<div class="ph">🎬</div>'}
                <div class="prog"><i style="width:${histProgress(h)}%"></i></div>
            </div>
            <div style="flex:1;min-width:0">
                <div class="htitle" style="font-size:15px;font-weight:650">${esc(h.title || '未知影片')}</div>
                <div class="hmeta" style="font-size:12.5px;color:#8b8b96;margin-top:5px">第${Number(h.ep) + 1}集 · 看到 ${esc(fmtTime(h.pos))} / ${esc(fmtTime(h.dur))}</div>
                <div class="hdesc" style="font-size:11.5px;color:#5f5f6b;margin-top:4px">${esc(h.epname || '')} · ${esc(new Date((Number(h.ts) || 0) * 1000).toLocaleString())}</div>
            </div>
            <div class="hact">
                <span class="hgo" style="font-size:12.5px;color:#8b8b96">继续观看 ›</span>
                <button class="hdel" title="删除这条记录"
                    onclick="event.stopPropagation();delHistory('${esc(h.id)}',${Number(h.ep) || 0})">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>
                </button>
            </div>
        </div>`;
    }).join('');
}

async function delHistory(id, ep) {
    try {
        await fetch('api/history', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: `act=del&id=${encodeURIComponent(id)}&ep=${encodeURIComponent(ep)}`
        });
        historyItems = historyItems.filter(x => !(String(x.id) === String(id) && Number(x.ep) === Number(ep)));
        renderHistoryList();
        renderContinue();
        showToast('已删除这条观看记录', 'success');
    } catch (e) {
        showToast('删除失败，请重试', 'error');
    }
}

async function resumePlay(vid, ep) {
    const h = historyItems.find(x => String(x.id) === String(vid) && Number(x.ep) === Number(ep))
        || historyItems.find(x => String(x.id) === String(vid));
    if (!h || !h.url) { showToast('记录已失效', 'error'); return; }
    const pos = Number(h.pos) || 0;

    // 从历史回放时，尽量恢复「完整剧集列表 + 多片源」，否则播放页只剩一集、也没有换源/清晰度入口
    let eps = [h.url];
    let cands = [];
    let idx = Number(ep) || 0;
    const idStr = String(h.id || '');
    if (!idStr.startsWith('ya:')) {
        const parts = idStr.split('|');
        const src = parts.length > 1 ? parts[0] : currentApiSource;
        const rawId = parts.length > 1 ? parts[1] : idStr;
        try {
            const d = await getDetail(rawId, src);
            const lanes = lanesOf(d);
            if (lanes.length && lanes[0].length) {
                eps = lanes[0];
                cands = (d.playSources || []).filter(x => x.episodes && x.episodes.length);
                if (d.videoInfo && d.videoInfo.title) h.title = d.videoInfo.title;
            }
        } catch (e) { /* 网络不通就退回单集 */ }
    }
    if (idx < 0 || idx >= eps.length) idx = 0;

    localStorage.setItem('currentVideoTitle', h.title);
    localStorage.setItem('currentEpisodeIndex', String(idx));
    localStorage.setItem('currentEpisodes', JSON.stringify(eps));
    if (cands.length >= 1) localStorage.setItem('play_candidates', JSON.stringify(cands));
    else localStorage.removeItem('play_candidates');
    const playUrlRaw = eps[idx] || h.url;
    ensurePlayableUrl(playUrlRaw).then(playUrl => {
        const url = `${CUSTOM_PLAYER_URL}?url=${encodeURIComponent(playUrl)}&title=${encodeURIComponent(h.title)}&index=${idx}` +
            `&id=${encodeURIComponent(h.id)}&pic=${encodeURIComponent(h.pic || '')}&t=${Math.floor(pos)}`;
        window.open(url, '_blank');
    });
}

async function clearHistory() {
    if (!confirm('确定清空全部观看记录？此操作不可恢复。')) return;
    try {
        const body = new URLSearchParams({ act: 'clear' });
        await fetch('api/history', { method: 'POST', body });
        historyItems = [];
        renderContinue();
        renderHistoryList();
        showToast('已清空观看记录', 'success');
    } catch (e) {
        showToast('清空失败', 'error');
    }
}

/* ---------- 标签页 ---------- */


// ---------------- 网盘（小雅 / Alist） ----------------
let yaPath = '/';
let yaList = [];

function yaJoin(base, name) {
    if (!base || base === '/') return '/' + name;
    return base.replace(/\/+$/, '') + '/' + name;
}

function yaParent(p) {
    if (!p || p === '/') return '/';
    const t = p.replace(/\/+$/, '');
    const i = t.lastIndexOf('/');
    return i <= 0 ? '/' : t.slice(0, i);
}

function yaIsVideo(name) {
    return /\.(mkv|mp4|m3u8|ts|avi|mov|flv|wmv|webm|rmvb|mpg|mpeg)$/i.test(name || '');
}

function yaSize(n) {
    if (!n) return '';
    const u = ['B', 'K', 'M', 'G', 'T'];
    let i = 0, v = Number(n);
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return (i === 0 ? v : v.toFixed(1)) + u[i];
}

async function loadYa(path) {
    yaPath = path || '/';
    const box = document.getElementById('yaGrid');
    const empty = document.getElementById('yaEmpty');
    document.getElementById('yaPath').textContent = '📁 ' + yaPath;
    box.innerHTML = '';
    empty.style.display = 'none';
    empty.textContent = '加载中…';
    box.style.display = '';
    try {
        const r = await fetch('api/ya/list?path=' + encodeURIComponent(yaPath));
        const j = await r.json();
        if (!j || j.code !== 200 || !j.data) {
            empty.style.display = '';
            empty.textContent = (j && j.message) ? ('网盘未就绪：' + j.message) : '网盘未就绪（可在路由器后台配置）';
            return;
        }
        let items = j.data.content || [];
        items = items.filter(x => x && !String(x.name || '').startsWith('.'));
        items.sort((a, b) => (b.is_dir ? 1 : 0) - (a.is_dir ? 1 : 0) || String(a.name).localeCompare(String(b.name), 'zh'));
        yaList = items;
        if (!items.length) { empty.style.display = ''; empty.textContent = '这个目录是空的'; return; }
        renderYa(items);
    } catch (e) {
        empty.style.display = '';
        empty.textContent = '读取失败：' + (e.message || e);
    }
}

function renderYa(items) {
    const box = document.getElementById('yaGrid');
    box.innerHTML = '';
    items.forEach(it => {
        const name = String(it.name || '');
        const full = yaJoin(yaPath, name);
        const card = document.createElement('div');
        card.className = 'yacard';
        if (it.is_dir) {
            card.innerHTML = '<div class="ico">📁</div><div class="cap" title="' + esc(name) + '">' + esc(name) + '</div>';
            card.onclick = () => loadYa(full);
        } else {
            const isV = yaIsVideo(name);
            const thumb = it.thumb ? proxied(it.thumb) : '';
            const ico = isV ? '🎬' : '📄';
            card.innerHTML = (thumb
                ? '<div class="thumb"><img src="' + esc(thumb) + '" loading="lazy" onerror="posterFallback(this)"></div>'
                : '<div class="ico">' + ico + '</div>')
                + '<div class="cap" title="' + esc(name) + '">' + esc(name) + '</div>'
                + '<div class="badge">' + (isV ? yaSize(it.size) : yaSize(it.size)) + '</div>';
            if (isV) card.onclick = () => playYa(full, name);
        }
        box.appendChild(card);
    });
}

async function playYa(full, name) {
    if (typeof showToast === 'function') showToast('正在解析播放地址…');
    try {
        const r = await fetch('api/ya/link?path=' + encodeURIComponent(full));
        const j = await r.json();
        if (!j || !j.ok) { alert('无法播放：' + ((j && j.msg) || '解析失败')); return; }
        const u = 'player.html?url=' + encodeURIComponent(j.url)
            + '&title=' + encodeURIComponent(name.replace(/\.[^.]+$/, ''))
            + '&id=' + encodeURIComponent('ya:' + full)
            + '&t=0';
        window.open(u, '_blank');
    } catch (e) {
        alert('无法播放：' + (e.message || e));
    }
}

async function addYaShare() {
    const url = (prompt('粘贴网盘分享链接（阿里云盘 www.alipan.com/s/… 或 夸克 pan.quark.cn/s/…）') || '').trim();
    if (!url) return;
    let pwd = '';
    if (/alipan|quark|baidu/.test(url)) pwd = (prompt('提取码（没有就留空，直接确定）') || '').trim();
    showToast('添加中…（首次浏览可能要 10 秒）', 'info');
    try {
        const body = new URLSearchParams({ u: url, pwd });
        const res = await fetch('api/ya/share', { method: 'POST', body });
        const j = await res.json();
        if (j.ok) { showToast('已添加：' + j.mount, 'success'); await loadYa('/'); }
        else showToast(j.msg || '添加失败', 'error');
    } catch (e) { showToast('添加失败：' + e.message, 'error'); }
}

/* ---------- 全网网盘搜索（pansou 聚合） ---------- */
const PAN_LABEL = { aliyun: '阿里云盘', aliyundrive: '阿里云盘', quark: '夸克', baidu: '百度', '123': '123盘', '115': '115', uc: 'UC', tianyi: '天翼', mobile: '移动云盘', xunlei: '迅雷', pikpak: 'PikPak', '139': '移动', '189': '天翼', other: '其它' };

function panTime(t) {
    if (!t) return '';
    const d = new Date(t);
    if (isNaN(d)) return '';
    const n = Date.now();
    const diff = (n - d.getTime()) / 86400000;
    if (diff < 1) return '今天';
    if (diff < 30) return Math.floor(diff) + ' 天前';
    if (diff < 365) return Math.floor(diff / 30) + ' 个月前';
    return (d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'));
}

async function panSearch() {
    const inp = document.getElementById('panKw');
    const box = document.getElementById('panResults');
    const msg = document.getElementById('panMsg');
    const wd = (inp.value || '').trim();
    if (!wd) { inp.focus(); return; }
    msg.style.color = '#8b8b98';
    msg.textContent = '搜索中…';
    box.style.display = 'none';
    box.innerHTML = '';
    let data;
    try {
        const r = await fetch('api/pan/search?wd=' + encodeURIComponent(wd));
        data = await r.json();
    } catch (e) {
        msg.style.color = '#f87171';
        msg.textContent = '搜索失败，网络或上游异常';
        return;
    }
    if (!data || data.ok === false) {
        msg.style.color = '#f87171';
        msg.textContent = data && data.msg === 'empty' ? '请输入关键词' : '上游暂时不可用，稍后再试';
        return;
    }
    const mt = (data.data && data.data.merged_by_type) || {};
    const items = [];
    Object.keys(mt).forEach(pan => {
        (mt[pan] || []).forEach(it => {
            if (!it || !it.url) return;
            items.push({ pan, url: it.url, pwd: it.password || '', note: (it.note || '').replace(/\s+/g, ' ').trim(), time: it.datetime || '', src: it.source || '' });
        });
    });
    // 相关性：标题命中关键词优先，短标题（更像正片名）优先，其次按时间
    const core = wd.replace(/[\s·・\-—_]/g, '').toLowerCase();
    const score = (it) => {
        const raw = String(it.note || '');
        const t = raw.toLowerCase();
        const tn = t.replace(/[\s·・\-—_【】\[\]()（）《》|:：,，.。]/g, '');
        let sc = 0;
        const pos = tn.indexOf(core);
        if (pos === 0) sc += 80;                       // 关键词打头
        else if (pos > 0) sc += 45 - Math.min(35, pos * 6); // 越靠后越像衍生片
        else {
            const chars = core.split('').filter(ch => tn.includes(ch)).length;
            sc += Math.round((chars / Math.max(1, core.length)) * 20);
            if (sc >= 16) sc -= 15;                    // 只沾了字，重罚
        }
        if (/(短剧|竖屏|爽文|逆袭|复仇|战神|赘婿|闪婚|离婚|总裁|娇妻|婆媳|豪门)/.test(t)) sc -= 40;
        if (/(19|20)[0-9][0-9]|豆瓣|4K|2160P|1080P|蓝光|原盘/.test(t)) sc += 14;
        if (tn.length > core.length + 22) sc -= 12;
        const age = (Date.now() - Date.parse(it.time || 0)) / 86400000;
        sc += Math.max(-8, Math.round(10 - age / 3));
        return sc;
    };
    items.forEach(it => { it._sc = score(it); });
    items.sort((a, b) => (b._sc - a._sc) || String(b.time).localeCompare(String(a.time)));
    const total = items.length;
    const top = items.slice(0, 80);
    msg.style.color = '#2e7d32';
    msg.textContent = '共 ' + total + ' 条（按相关度排序，显示前 ' + top.length + ' 条）';
    if (!top.length) { return; }
    box.innerHTML = top.map((it, i) => {
        const lab = PAN_LABEL[it.pan] || it.pan;
        const cls = ['quark', 'aliyun', 'baidu'].includes(it.pan) ? it.pan : 'other';
        let act;
        if (it.pan === 'quark') act = `<button class="btn btn-primary" onclick="panAct(${i},'quark',this)">转存</button>`;
        else if (it.pan === 'aliyun') act = `<button class="btn btn-primary" onclick="panAct(${i},'aliyun',this)">挂载</button>`;
        else act = `<button class="btn btn-ghost" onclick="panAct(${i},'copy',this)">复制</button>`;
        return `<div class="pan-item" data-idx="${i}">
            <span class="pan-badge ${cls}">${esc(lab)}</span>
            <div class="pan-note">${panHL(it.note || '（无标题）')}
                <div class="pan-meta">${esc(panTime(it.time))}${it.src ? ' · ' + esc(it.src) : ''}${it.pwd ? ' · 提取码 ' + esc(it.pwd) : ''}</div>
            </div>
            <div class="pan-act">${act}</div>
        </div>`;
    }).join('');
    box._items = top;
    box.style.display = '';
}

const PAN_TAGS = [
    [/(4K|2160P)/gi, 'res4k'],
    [/(1080P|全高清)/gi, 'res1080'],
    [/(720P|高清)/gi, 'res720'],
    [/(全集|全\d+集|全\s*\d+\s*季|完结|合集)/g, 'full'],
    [/(国语|粤语|双语|中字|中文字幕|内封|内嵌|外挂)/g, 'lang'],
    [/(HDR|杜比视界|60帧|60fps|高码率|原盘|蓝光|REMUX)/gi, 'hq']
];

function panHL(txt) {
    let h = esc(txt);
    PAN_TAGS.forEach(function (p) {
        h = h.replace(p[0], function (m) { return '<i class="pt ' + p[1] + '">' + m + '</i>'; });
    });
    return h;
}

async function panAct(idx, kind, btn) {
    const box = document.getElementById('panResults');
    const it = (box._items || [])[idx];
    if (!it) return;
    if (kind === 'copy') {
        const txt = it.url + (it.pwd ? '  提取码: ' + it.pwd : '');
        try { await navigator.clipboard.writeText(txt); showToast('已复制链接'); } catch (e) { showToast(txt); }
        return;
    }
    const old = btn.textContent;
    btn.disabled = true;
    btn.textContent = kind === 'quark' ? '转存中…' : '挂载中…';
    try {
        const body = new URLSearchParams({ u: it.url, pwd: it.pwd || '' });
        const r = await fetch(kind === 'quark' ? 'api/ya/quark-save' : 'api/ya/share', { method: 'POST', body });
        const d = await r.json();
        if (d && d.ok) {
            btn.textContent = '成功';
            if (kind === 'quark') {
                showToast('已转存：' + (d.name || '') + '，可在「/夸克网盘」播放');
                loadYa('/夸克网盘');
            } else {
                showToast('已挂载：' + (d.mount || ''));
                loadYa(d.mount || '/');
            }
        } else {
            btn.textContent = '失败';
            btn.title = (d && d.msg) || '未知错误';
            btn.disabled = true;
            const msg = (d && d.msg) || '未知错误';
            const n = Number(btn.dataset.depth || 0);
            const nextIdx = kind === 'quark' ? panNextQuark(idx) : -1;
            if (nextIdx >= 0 && n < 2) {
                showToast('第' + (n + 1) + '条失效（' + msg + '），自动换下一条…');
                const nb = box.querySelector('.pan-item[data-idx="' + nextIdx + '"] .pan-act button');
                if (nb) { nb.dataset.depth = String(n + 1); setTimeout(function () { nb.click(); }, 700); return; }
            }
            showToast('这条分享用不了：' + msg + (nextIdx < 0 ? '　可换关键词再搜' : '　已试过 3 条'), 'error');
        }
    } catch (e) {
        btn.textContent = old;
        btn.disabled = false;
        showToast('请求失败', 'error');
    }
}

function panNextQuark(from) {
    const box = document.getElementById('panResults');
    const items = (box && box._items) || [];
    for (let i = from + 1; i < items.length; i++) {
        if (items[i].pan === 'quark') {
            const el = box.querySelector('.pan-item[data-idx="' + i + '"] .pan-act button');
            if (el && !el.disabled) return i;
        }
    }
    return -1;
}

async function yaDoSearch() {
    const wd = (document.getElementById('yaSearchInput').value || '').trim();
    if (!wd) { loadYa(yaPath); return; }
    const box = document.getElementById('yaGrid');
    const empty = document.getElementById('yaEmpty');
    box.innerHTML = '';
    empty.style.display = '';
    empty.textContent = '搜索中…';
    try {
        const r = await fetch('api/ya/search?wd=' + encodeURIComponent(wd) + '&path=' + encodeURIComponent(yaPath));
        const j = await r.json();
        let items = (j && j.data && j.data.content) || [];
        if (!j || j.code !== 200) {
            // 服务端未建索引时退化为当前目录名过滤
            const local = (yaList || []).filter(x => String(x.name || '').toLowerCase().indexOf(wd.toLowerCase()) >= 0);
            if (!local.length) { empty.textContent = '没搜到「' + wd + '」（也可进入具体目录后搜索）'; return; }
            empty.style.display = 'none';
            box.style.display = '';
            renderYa(local);
            return;
        }
        if (!items.length) { empty.textContent = '没搜到「' + wd + '」'; return; }
        empty.style.display = 'none';
        box.style.display = '';
        // 搜索结果带完整路径，直接播放/跳转
        box.innerHTML = '';
        items.forEach(it => {
            const full = '/' + String(it.parent || '').replace(/^\/+/, '') + '/' + String(it.name || '');
            const clean = full.replace(/\/{2,}/g, '/');
            const card = document.createElement('div');
            card.className = 'yacard';
            if (it.is_dir) {
                card.innerHTML = '<div class="ico">📁</div><div class="cap" title="' + esc(clean) + '">' + esc(it.name) + '</div>';
                card.onclick = () => loadYa(clean);
            } else {
                card.innerHTML = '<div class="ico">🎬</div><div class="cap" title="' + esc(clean) + '">' + esc(it.name) + '</div><div class="badge">' + yaSize(it.size) + '</div>';
                if (yaIsVideo(it.name)) card.onclick = () => playYa(clean, it.name);
            }
            box.appendChild(card);
        });
    } catch (e) {
        empty.textContent = '搜索失败：' + (e.message || e);
    }
}

function yaUp() { loadYa(yaParent(yaPath)); }


/* ---------- 横向行：左右箭头 + 拖拽 + 滚轮 ---------- */
function initRowScrollers() {
    document.querySelectorAll('.scroller').forEach(sc => {
        if (sc.dataset.rowInit === '1') return;
        sc.dataset.rowInit = '1';
        const wrap = document.createElement('div');
        wrap.className = 'row-wrap';
        sc.parentNode.insertBefore(wrap, sc);
        wrap.appendChild(sc);

        const mk = (dir, txt) => {
            const b = document.createElement('button');
            b.className = 'rowbtn ' + dir;
            b.innerHTML = txt;
            b.title = dir === 'l' ? '向左' : '向右';
            b.onclick = (e) => { e.stopPropagation(); sc.scrollBy({ left: (dir === 'l' ? -1 : 1) * Math.max(300, sc.clientWidth * 0.8), behavior: 'smooth' }); };
            wrap.appendChild(b);
            return b;
        };
        const bl = mk('l', '‹'), br = mk('r', '›');
        const syncBtn = () => {
            const canL = sc.scrollLeft > 4;
            const canR = sc.scrollLeft + sc.clientWidth < sc.scrollWidth - 4;
            bl.style.display = canL ? '' : 'none';
            br.style.display = canR ? '' : 'none';
        };
        sc.addEventListener('scroll', syncBtn, { passive: true });
        sc.addEventListener('mouseenter', syncBtn);
        wrap.addEventListener('mouseenter', syncBtn);
        try { new ResizeObserver(syncBtn).observe(sc); } catch (e) {}
        setTimeout(syncBtn, 60);
        setTimeout(syncBtn, 800);

        // 拖拽
        let down = false, sx = 0, sl = 0;
        sc.addEventListener('mousedown', e => { down = true; sx = e.pageX; sl = sc.scrollLeft; sc.classList.add('dragging'); });
        window.addEventListener('mouseup', () => { down = false; sc.classList.remove('dragging'); });
        sc.addEventListener('mouseleave', () => { down = false; sc.classList.remove('dragging'); });
        sc.addEventListener('mousemove', e => {
            if (!down) return;
            const dx = e.pageX - sx;
            if (Math.abs(dx) > 3) { e.preventDefault(); sc.scrollLeft = sl - dx * 1.2; }
        });
        // 点击抑制（拖拽后不触发卡片点击）
        sc.addEventListener('click', e => {
            if (sc.dataset.dragged === '1') { e.stopPropagation(); e.preventDefault(); sc.dataset.dragged = ''; }
        }, true);
        // 滚轮横向
        sc.addEventListener('wheel', e => {
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { sc.scrollLeft += e.deltaY; e.preventDefault(); }
        }, { passive: false });
    });
}


/* ---------- 浏览器前进/后退（hash 路由） ---------- */
let hashDriven = false;
function navHash(h) {
    if (hashDriven) return;
    if (location.hash === h) return;
    try { location.hash = h; } catch (e) {}
}
window.addEventListener('hashchange', function () {
    const h = location.hash.replace(/^#/, '');
    hashDriven = true;
    try {
        if (!h || h === 'home') switchTab('home');
        else if (h === 'search') switchTab('search');
        else if (h === 'history') switchTab('history');
        else if (h === 'pan') switchTab('pan');
        else if (h.indexOf('cat/') === 0) openCat(h.slice(4));
        else if (h.indexOf('detail/') === 0) openDetail(decodeURIComponent(h.slice(7)));
    } catch (e) {}
    setTimeout(function () { hashDriven = false; }, 0);
});

function switchTab(tab) {
    const home = document.getElementById('homePage');
    const cat = document.getElementById('catArea');
    const hist = document.getElementById('historyArea');
    const res = document.getElementById('resultsArea');
    const ya = document.getElementById('yaArea');
    const pan = document.getElementById('panArea');
    const dp = document.getElementById('detailPage');

    home.style.display = tab === 'home' ? '' : 'none';
    cat.style.display = tab === 'cat' ? '' : 'none';
    hist.style.display = tab === 'history' ? '' : 'none';
    res.style.display = tab === 'search' ? '' : 'none';
    if (ya) ya.style.display = tab === 'ya' ? '' : 'none';
    if (pan) pan.style.display = tab === 'pan' ? '' : 'none';
    if (tab === 'pan') {
        const kw = document.getElementById('panKw');
        if (kw && !kw.value && currentVideoTitle) kw.value = currentVideoTitle;
        setTimeout(() => { const k = document.getElementById('panKw'); if (k) k.focus(); }, 120);
    }
    if (dp) dp.classList.toggle('hidden', tab !== 'detail');
    const foot = document.getElementById('siteFoot');
    if (foot) foot.style.display = tab === 'detail' ? 'none' : '';
    if (tab !== 'detail') { __prevTab = tab; }

    const yaShareBtn = document.getElementById('yaShareBtn');
    if (yaShareBtn) yaShareBtn.addEventListener('click', addYaShare);

    document.querySelectorAll('#navTabs .nav-link').forEach(el => {
        el.classList.toggle('on', el.dataset.tab === tab || (tab === 'cat' && el.dataset.tab === catState.key));
    });
    if (tab === 'history') { renderHistoryList(); loadHistory(); }
    if (tab === 'ya') { loadYa(yaPath || '/'); }
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (!hashDriven && tab !== 'detail') navHash('#' + tab);
}

/* ---------- 分类海报墙 ---------- */

async function openCat(key) {
    if (!hashDriven) navHash('#cat/' + key);
    const meta = (typeof CATEGORIES !== 'undefined' && CATEGORIES.find(c => c.key === key)) || { key, title: key, sub: '' };
    document.getElementById('catTitle').textContent = meta.title;
    document.getElementById('catSub').textContent = meta.sub || '';
    document.getElementById('catGrid').innerHTML = '';
    catState = { key, page: 0, seen: new Set(), loading: false };
    switchTab('cat');
    await loadMoreCat(true);
}

async function loadMoreCat(first) {
    if (catState.loading) return;
    catState.loading = true;
    const btn = document.getElementById('catMoreBtn');
    btn.textContent = '加载中…';
    const grid = document.getElementById('catGrid');
    if (first) grid.innerHTML = Array.from({ length: 12 }).map(() => '<div class="wcard"><div class="thumb skeleton"></div></div>').join('');

    const picked = [];
    try {
        catState.page++;
        let list = await fetchCat(catState.key, catState.page);
        if (!list.length && catState.page <= 2) {
            // 该源没有分类树时回落到「最新多页过滤」
            for (let i = 0; i < 6 && !list.length; i++) {
                const raw = await fetchLatest(catState.page).catch(() => []);
                if (!raw.length) break;
                list = raw.filter(it => catMatch(it, catState.key));
                catState.page++;
            }
        }
        list.forEach(it => {
            if (catState.seen.has(it.id)) return;
            if (!catMatch(it, catState.key)) return;
            catState.seen.add(it.id);
            picked.push(it);
        });
    } catch (e) { /* ignore */ }

    if (first) grid.innerHTML = '';
    const html = picked.map(it => wcardHTML(it, { meta: [it.type, it.remarks].filter(Boolean).slice(0, 2).join(' · ') })).join('');
    grid.insertAdjacentHTML('beforeend', html);
    btn.textContent = picked.length ? '加载更多' : '没有更多了';
    catState.loading = false;
}

/* ---------- 搜索 ---------- */

async function search(q) {
    const input = document.getElementById('searchInput');
    const query = (q == null ? input.value : q).trim();
    if (!query) return;
    input.value = query;
    saveSearchHistory(query);
    switchTab('search');
    document.getElementById('resultSummary').textContent = `正在「${API_SITES[currentApiSource] ? API_SITES[currentApiSource].name : currentApiSource}」中搜索…`;
    const box = document.getElementById('results');
    box.innerHTML = Array.from({ length: 10 }).map(() => '<div class="wcard"><div class="thumb skeleton"></div></div>').join('');

    try {
        const r = await fetch('/api/search?wd=' + encodeURIComponent(query) + apiParams());
        const d = await r.json();
        const list = (d.list || []).map(x => normItem(x, currentApiSource));
        document.getElementById('resultSummary').textContent = list.length
            ? `共 ${list.length} 个结果 · 点击查看剧集与可用播放源`
            : '没有找到相关影片，换个关键词或数据源试试';
        box.innerHTML = list.map(it => wcardHTML(it, { meta: [it.type, it.remarks].filter(Boolean).slice(0, 2).join(' · ') })).join('');
        renderSearchHistory();
    } catch (e) {
        document.getElementById('resultSummary').textContent = '搜索失败';
        box.innerHTML = '';
        showToast('搜索失败，请稍后再试', 'error');
    }
}

/* ---------- 详情 / 多源聚合 ---------- */

async function getDetail(vid, sid) {
    const params = sid === currentApiSource ? apiParams() : '&source=' + encodeURIComponent(sid);
    const r = await fetch('/api/detail?id=' + encodeURIComponent(vid) + params);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
}

function lanesOf(d) {
    if (d.playSources && d.playSources.length) return d.playSources.map(x => x.episodes);
    return d.episodes && d.episodes.length ? [d.episodes] : [];
}

function cleanText(t) {
    return String(t || '')
        .replace(/<[^>]*>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/^\s*简介[:：]?\s*/, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function cleanCast(t) {
    return String(t || '')
        .replace(/<[^>]*>/g, '')
        .split(/[\/,、|;；]+/)
        .map(x => x.trim())
        .filter(Boolean)
        .slice(0, 10)
        .join(' / ');
}

var __prevTab = 'home';

function backFromDetail() {
    switchTab(__prevTab && __prevTab !== 'detail' ? __prevTab : 'home');
}

function namesOf(t) {
    return String(t || '')
        .replace(/<[^>]*>/g, '')
        .split(/[\/,、|;；]+/)
        .map(x => x.trim())
        .filter(Boolean);
}

function fillDetailPage(vi, item, d, src) {
    const pic = proxied(currentVideoPic);
    const elP = document.getElementById('modalPoster');
    if (pic) { elP.style.visibility = 'visible'; elP.src = pic; } else { elP.style.visibility = 'hidden'; elP.removeAttribute('src'); }
    document.getElementById('dpBg').style.backgroundImage = pic ? `url("${pic}")` : '';

    // 评分/年份/类型/地区/集数
    const facts = [];
    if (vi.remarks) facts.push(`<span class="m-tag">${esc(vi.remarks)}</span>`);
    if (vi.year) facts.push(`<span>${esc(vi.year)}</span>`);
    if (vi.type) facts.push(`<span>${esc(vi.type)}</span>`);
    if (vi.area) facts.push(`<span>${esc(vi.area)}</span>`);
    const epsN = (lanesOf(d)[0] || []).length;
    if (epsN > 1) facts.push(`<span>共 ${epsN} 集</span>`);
    document.getElementById('dpFacts').innerHTML = facts.join('<span style="color:#3a3a46">·</span>');

    const tags = [];
    if (vi.remarks) tags.push(vi.remarks);
    if (vi.year && /^\d{4}$/.test(String(vi.year))) tags.push(vi.year + '年');
    if (vi.type) tags.push(vi.type);
    document.getElementById('modalTags').innerHTML = tags.map(t => `<span class="m-tag">${esc(t)}</span>`).join('');

    const desc = cleanText(vi.desc);
    const elD = document.getElementById('modalDesc');
    elD.textContent = desc || '暂无简介';
    elD.classList.remove('open');
    const moreEl = document.getElementById('descMore');
    moreEl.textContent = '展开简介 ▾';
    moreEl.style.display = desc.length > 90 ? '' : 'none';

    // 演职人员：导演 + 主演（圆形首字头像）
    const cast = [];
    namesOf(vi.director).slice(0, 4).forEach(n => cast.push({ n, role: '导演' }));
    namesOf(vi.actor).slice(0, 14).forEach(n => cast.push({ n, role: '主演' }));
    document.getElementById('modalCast').innerHTML = cast.length
        ? cast.map(c => `<div class="dp-cast-item" title="${esc(c.n)}（点击去豆瓣搜索）"
               onclick="window.open('https://www.douban.com/search?cat=1002&q='+encodeURIComponent('${esc(c.n)}'),'_blank')">
             <div class="dp-ava"><span>${esc(c.n.slice(0, 1))}</span>
               <img src="api/cast/img?name=${encodeURIComponent(c.n)}" loading="lazy" alt=""
                    onerror="this.remove()" onload="this.parentNode.classList.add('has')"></div>
             <div class="dp-cast-name">${esc(c.n)}</div><div class="dp-cast-role">${c.role}</div></div>`).join('')
        : '<p style="color:#7d7d8e;font-size:12.5px">源未提供演职人员信息</p>';

    // 文件信息
    const lanes = lanesOf(d);
    const firstUrl = (lanes[0] || [])[0] || '';
    let host = '';
    try { host = firstUrl ? new URL(firstUrl).host : ''; } catch (e) { host = ''; }
    const srcName = (API_SITES[src] && API_SITES[src].name) || src;
    const rows = [
        ['数据源', esc(srcName)],
        ['剧集数量', lanes.length > 1 ? `${lanes.length} 条线路 · ${(lanes[0] || []).length} 集` : `${(lanes[0] || []).length} 集`],
        ['播放地址', host ? esc(host) : '—'],
    ];
    if (vi.year) rows.push(['年份', esc(String(vi.year))]);
    document.getElementById('dpFile').innerHTML = rows.map(([k, v]) => `<div class="dp-row"><b>${k}</b><span>${v}</span></div>`).join('');

    // 视频信息
    document.getElementById('dpVidVideo').textContent = 'HLS 流（清晰度检测中）';
    document.getElementById('dpVidAudio').textContent = '源未提供';
    document.getElementById('dpVidSub').textContent = '源未提供';

    // 外链
    const q = encodeURIComponent(currentVideoTitle || '');
    document.getElementById('dpLinks').innerHTML =
        `<a href="https://search.douban.com/movie/subject_search?search_text=${q}" target="_blank" rel="noopener">豆瓣搜索</a>` +
        (host ? `<a href="https://${host}" target="_blank" rel="noopener">源站</a>` : '');

    updateFavBtn();
}

function updateFavBtn() {
    const b = document.getElementById('dpFavBtn');
    if (!b) return;
    const fav = getFavs().some(x => String(x.id) === String(currentVideoId));
    b.textContent = fav ? '♥ 已收藏' : '♡ 收藏';
    b.classList.toggle('on', fav);
}

function getFavs() {
    try { return JSON.parse(localStorage.getItem('libtv_favs') || '[]'); } catch (e) { return []; }
}

function toggleFav() {
    const favs = getFavs();
    const i = favs.findIndex(x => String(x.id) === String(currentVideoId));
    if (i >= 0) { favs.splice(i, 1); }
    else { favs.unshift({ id: currentVideoId, title: currentVideoTitle, pic: currentVideoPic, ts: Date.now() }); }
    localStorage.setItem('libtv_favs', JSON.stringify(favs.slice(0, 200)));
    updateFavBtn();
    showToast(i >= 0 ? '已取消收藏' : '已加入收藏', 'success');
}

function toggleDesc() {
    const d = document.getElementById('modalDesc');
    const m = document.getElementById('descMore');
    const open = d.classList.toggle('open');
    m.textContent = open ? '收起简介 ▴' : '展开简介 ▾';
}

function playCurrent() {
    if (!currentEpisodes || !currentEpisodes.length) { showToast('这个源暂时没有可播放的剧集', 'error'); return; }
    playVideo(Math.min(currentEpIndex, currentEpisodes.length - 1));
}

async function openDetail(id) {
    window.__panAutoChosen = 0;   // 每部片子重新做一次网盘优先
    if (!hashDriven && id && String(id) !== 'x') navHash('#detail/' + encodeURIComponent(id));
    const item = ITEM_MAP.get(id);
    const [sid, vid] = String(id).split('|');
    const src = sid || currentApiSource;
    const known = item ? item.title : '';

    manualPick = false;
    switchTab('detail');
    document.getElementById('modalTitle').textContent = known || '加载中…';
    document.getElementById('episodesGrid').innerHTML = '<p style="color:#6f6f7c;font-size:13px">正在获取剧集…</p>';
    document.getElementById('srcChips').innerHTML = '';
    document.getElementById('yaChips').innerHTML = '';
    document.getElementById('yaChips').style.display = 'none';
    document.getElementById('lastWatched').style.display = 'none';
    document.getElementById('dpFacts').innerHTML = '';
    document.getElementById('modalTags').innerHTML = '';
    document.getElementById('modalCast').innerHTML = '';
    document.getElementById('dpFile').innerHTML = '';
    document.getElementById('dpLinks').innerHTML = '';
    document.getElementById('dpBg').style.backgroundImage = '';
    document.getElementById('modalDesc').textContent = '';

    let d;
    try {
        d = await getDetail(vid, src);
    } catch (e) {
        document.getElementById('episodesGrid').innerHTML = '<p style="color:#f87171;font-size:13px">获取失败，请稍后重试</p>';
        return;
    }

    const vi = d.videoInfo || {};
    currentVideoId = vid;
    currentVideoTitle = vi.title || known;
    currentVideoPic = vi.cover || (item ? item.pic : '');
    document.getElementById('modalTitle').textContent = currentVideoTitle;
    fillDetailPage(vi, item, d, src);

    const lanes = lanesOf(d);
    if (!lanes.length) {
        document.getElementById('episodesGrid').innerHTML = '<p style="color:#f87171;font-size:13px">该源暂无可用播放地址，正在尝试其它源…</p>';
    }

    detailChips = lanes.map((eps, i) => ({
        sid: src, name: (API_SITES[src] ? API_SITES[src].name : '当前源'), label: lanes.length > 1 ? `线路${i + 1}` : '默认线路',
        episodes: eps, ok: true, height: 0, ttfb: 0, score: 0, probed: false
    }));
    activeChip = 0;
    renderChips();
    selectChip(0, true);

    // 后台聚合其它源
    if (currentVideoTitle) aggregate(currentVideoTitle, src, currentEpIndex);
    // 网盘（小雅）里找同名合集
    loadYaMatch(currentVideoTitle);
}

function updateVideoInfo() {
    const el = document.getElementById('dpVidVideo');
    if (!el) return;
    const c = (detailChips || [])[activeChip] || {};
    if (!c.probed) { el.textContent = 'HLS 流（检测中…）'; return; }
    if (c.ok === false) { el.textContent = '该源不可用'; return; }
    const parts = [c.height ? c.height + 'P' : '标清', 'HLS'];
    if (c.ttfb) parts.push(Math.round(c.ttfb) + 'ms 首字节');
    if (c.speed) parts.push(Math.round(c.speed) + 'kbps');
    el.textContent = parts.join(' · ');
}

function renderChips() {
    updateVideoInfo();
    const box = document.getElementById('srcChips');
    box.innerHTML = detailChips.map((c, i) => {
        const b = c.ok === false ? '<small>不可用</small>'
            : c.probed ? `<small>${c.height ? c.height + 'P' : '标清'} · ${Math.round(c.ttfb)}ms</small>`
                : '<small>检测中…</small>';
        return `<span class="chip ${i === activeChip ? 'on' : ''}" onclick="pickChip(${i})">${esc(c.name)}${c.label && c.label !== '默认线路' ? ' ' + esc(c.label) : ''}${b}</span>`;
    }).join('') + (currentVideoTitle
        ? `<span class="chip chip-pan" id="panChip" onclick="panSourceForTitle()" title="在网盘里搜索这部剧，可直接转存播放">📁 网盘 · 全网</span>`
        : '');
}

/* 在播放源里生成「网盘线路」：搜全网 → 夸克转存 / 阿里挂载 → 取其文件作为剧集 */
async function panSourceForTitle() {
    const chip = () => document.getElementById('panChip');
    const title = (currentVideoTitle || '').trim();
    if (!title) { showToast('先选一部片子', 'error'); return; }
    if (chip() && chip().dataset.busy === '1') return;
    const setTxt = (t) => { const c = chip(); if (c) c.innerHTML = t; };
    const busy = () => { const c = chip(); return !!(c && c.dataset.busy === '1'); };
    const begin = () => { const c = chip(); if (c) c.dataset.busy = '1'; };
    const end = () => { const c = chip(); if (c) { c.dataset.busy = ''; c.innerHTML = '📁 网盘 · 全网'; } };
    begin();
    try {
        const kw = title.replace(/[（(].*?[)）]/g, '').replace(/第[一二三四五六七八九十0-9]+季/g, '').trim() || title;
        const listDir = async (p2) => {
            const rr = await fetch('api/ya/list?path=' + encodeURIComponent(p2));
            const jj = await rr.json();
            return ((jj && jj.data && jj.data.content) || []);
        };

        const VID = /\.(mp4|mkv|avi|mov|m4v|ts|webm|flv)$/i;
        const collectVideos = async (base) => {
            const e1 = await listDir(base);
            if (!e1.length) return [];
            if (e1[0].is_dir) {
                const out = [];
                for (let k = 0; k < Math.min(3, e1.length); k++) {
                    const sub = base + '/' + e1[k].name;
                    const e2 = await listDir(sub);
                    e2.filter(f => !f.is_dir && VID.test(f.name)).forEach(f => out.push(sub + '/' + f.name));
                    if (out.length) break;
                }
                if (out.length) return out;
                const deeper = await listDir(base + '/' + e1[0].name);
                const subs = deeper.filter(f => f.is_dir).slice(0, 3);
                for (const s of subs) {
                    const p3 = base + '/' + e1[0].name + '/' + s.name;
                    const e3 = await listDir(p3);
                    e3.filter(f => !f.is_dir && VID.test(f.name)).forEach(f => out.push(p3 + '/' + f.name));
                    if (out.length) break;
                }
                return out;
            }
            return e1.filter(f => !f.is_dir && VID.test(f.name)).map(f => base + '/' + f.name);
        };
        const applyLine = async (name, base) => {
            setTxt('📁 读取文件…');
            const vids = await collectVideos(base);
            if (!vids.length) return false;
            vids.sort();
            const eps = vids.map(q => 'ya:' + q);
            detailChips = detailChips.filter(c => c.sid !== 'ya');
            detailChips.push({ sid: 'ya', name: '网盘', label: name.slice(0, 18), episodes: eps, ok: true, height: 0, ttfb: 0, probed: true, ya: true });
            activeChip = detailChips.length - 1;
            selectChip(activeChip, false);
            renderChips();
            showToast('已加入网盘线路：' + name + '（' + vids.length + ' 个文件）', 'success');
            return true;
        };
        try {
            setTxt('📁 查找已有…');
            const folders = (await listDir('/夸克网盘')).filter(f => f.is_dir);
            const core = kw.replace(/[^一-龥A-Za-z0-9]/g, '');
            const toks = (core.match(/[一-龥A-Za-z0-9]/g) || []);
            const norm = (x) => (x || '').replace(/[^一-龥A-Za-z0-9]/g, '');
            let best = null, bestScore = 0;
            for (const f of folders) {
                const nm = norm(f.name);
                if (!nm) continue;
                let sc = toks.filter(t => nm.indexOf(t) >= 0).length;
                if (nm.indexOf(core) >= 0 || core.indexOf(nm) >= 0) sc += 100;  // 完整包含，强命中
                if (sc > bestScore) { bestScore = sc; best = f.name; }
            }
            const strongHit = bestScore >= 100;
            const fuzzyHit = !strongHit && bestScore >= 3 && bestScore >= Math.ceil(toks.length * 0.6);
            if (best && (strongHit || fuzzyHit)) {
                if (await applyLine(best, '/夸克网盘/' + best)) return;
            }
        } catch (e) { /* 忽略，继续联网搜索 */ }

        setTxt('📁 搜索中…');
        const searchOnce = async (q) => {
            try {
                const rr = await fetch('api/pan/search?wd=' + encodeURIComponent(q));
                const jj = await rr.json();
                return (jj && jj.ok !== false && jj.data && jj.data.merged_by_type) || null;
            } catch (e) { return null; }
        };
        let mt = await searchOnce(kw);
        if (!mt) { end(); showToast('网盘搜索暂时不可用，稍后再试', 'error'); return; }
        // 结果太少时换关键词再捞一轮（同名剧经常被“全集”“S01”分散）
        if (((mt.quark || []).length + (mt.aliyun || []).length) < 6) {
            for (const extra of [kw + ' 全集', kw + ' 电视剧', kw + ' S01']) {
                const m2 = await searchOnce(extra);
                if (!m2) continue;
                ['quark', 'aliyun', 'baidu'].forEach(k => {
                    const seen = new Set((mt[k] || []).map(x => x.url));
                    (m2[k] || []).forEach(x => { if (!seen.has(x.url)) { mt[k] = mt[k] || []; mt[k].push(x); } });
                });
                if (((mt.quark || []).length + (mt.aliyun || []).length) >= 15) break;
            }
        }
        const quarks = (mt.quark || []).slice(0, 24);
        const alis = (mt.aliyun || []).slice(0, 12);


        const NQ = Math.min(18, quarks.length);
        for (let i = 0; i < NQ; i++) {
            if (!busy()) return;
            setTxt('📁 夸克转存 ' + (i + 1) + '/' + NQ + '…');
            let d = null;
            try {
                const body = new URLSearchParams({ u: quarks[i].url, pwd: quarks[i].password || '' });
                d = await (await fetch('api/ya/quark-save', { method: 'POST', body })).json();
            } catch (e) { d = null; }
            if (d && d.ok && d.name) {
                if (await applyLine(d.name, '/夸克网盘/' + d.name)) return;
            }
        }

        const NA = Math.min(4, alis.length);
        for (let i = 0; i < NA; i++) {
            if (!busy()) return;
            setTxt('📁 阿里云盘挂载 ' + (i + 1) + '/' + NA + '…');
            let d = null;
            try {
                const body = new URLSearchParams({ u: alis[i].url, pwd: alis[i].password || '' });
                d = await (await fetch('api/ya/share', { method: 'POST', body })).json();
            } catch (e) { d = null; }
            if (d && d.ok && d.mount) {
                if (await applyLine((alis[i].note || '阿里云盘').slice(0, 18), d.mount)) return;
            }
        }
        end();
        showToast('夸克试了 ' + NQ + ' 条、阿里试了 ' + NA + ' 条都不行，换个关键词或稍后再试', 'error');
    } catch (e) {
        end();
        showToast('网盘线路失败：' + (e && e.message ? e.message : e), 'error');
    }
}

function selectChip(i, silent) {
    const c = detailChips[i];
    if (!c || !c.episodes || !c.episodes.length) return;
    activeChip = i;
    updateVideoInfo();
    currentEpisodes = c.episodes;
    currentEpIndex = Math.min(currentEpIndex, c.episodes.length - 1);
    renderEpisodes();
    renderChips();
    const h = historyItems.find(x => String(x.id) === String(currentVideoId));
    const lw = document.getElementById('lastWatched');
    if (h) {
        lw.style.display = '';
        lw.textContent = `上次看到 第${Number(h.ep) + 1}集 ${fmtTime(h.pos)}${h.epname ? ' · ' + h.epname : ''}`;
    }
    if (!silent) {
        // 用户手动换源：记住选择，并同步更新播放地址
        showToast('已切换到 ' + c.name, 'success');
    }
}

function pickChip(i) {
    manualPick = true;
    selectChip(i, false);
}

function renderEpisodes() {
    const grid = document.getElementById('episodesGrid');
    const total = currentEpisodes.length;
    document.getElementById('epCount').textContent = total ? `共 ${total} 集` : '暂无剧集';
    if (!total) { grid.innerHTML = ''; return; }
    const idx = [...Array(total).keys()];
    const order = episodesReversed ? idx.reverse() : idx;
    grid.innerHTML = order.map(i => {
        const name = `第${i + 1}集`;
        return `<span class="epbtn ${i === currentEpIndex ? 'on' : ''}" onclick="playVideo(${i})">${name}</span>`;
    }).join('');
}

function toggleEpisodeOrder() {
    episodesReversed = !episodesReversed;
    document.getElementById('orderBtn').textContent = episodesReversed ? '正序排列' : '倒序排列';
    renderEpisodes();
}

async function probeChip(c, idx) {
    const url = c.episodes[Math.min(idx, c.episodes.length - 1)];
    if (!url) { c.probed = true; return c; }

    const apply = (d) => {
        c.probed = true;
        c.ok = !!d.ok;
        c.height = Number(d.height) || 0;
        c.ttfb = Number(d.ttfb) || 0;
        c.speed = Number(d.speed) || 0;
        c.score = c.ok ? (c.height * 1000) + Math.min(900, c.speed / 12) - Math.min(600, c.ttfb) : -1;
    };

    // 探测结果本地缓存 15 分钟，同一个片子再点开就不用重新测
    const pk = 'libtv_probe_' + url;
    try {
        const saved = JSON.parse(localStorage.getItem(pk) || 'null');
        if (saved && Date.now() - saved.ts < 900000 && saved.d) { apply(saved.d); return c; }
    } catch (e) { }

    // 探测单个源最多等 12 秒，超时就当不可用，避免一直停在「检测中…」
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    try {
        const r = await fetch('api/probe?u=' + encodeURIComponent(url), { signal: ctrl.signal });
        const txt = await r.text();
        let d = {};
        try { d = txt ? JSON.parse(txt) : {}; } catch (e) { d = {}; }
        apply(d);
        if (d && d.ok) { try { localStorage.setItem(pk, JSON.stringify({ ts: Date.now(), d })); } catch (e) { } }
    } catch (e) {
        c.probed = true; c.ok = false; c.score = -1; c.ttfb = 0;
    } finally {
        clearTimeout(timer);
    }
    return c;
}

async function aggregate(title, curSid, preferIdx) {
    const norm = s => String(s || '').replace(/[\s\p{P}]/gu, '').replace(/第.{1,3}季/g, '');
    const target = norm(title);
    const jobs = AGG_SOURCES.filter(sid => sid !== curSid).map(async sid => {
        try {
            const r = await fetch('/api/search?wd=' + encodeURIComponent(title) + '&source=' + encodeURIComponent(sid));
            const d = await r.json();
            const list = d.list || [];
            if (!list.length) return null;
            const hit = list.find(x => norm(x.vod_name) === target)
                || list.find(x => norm(x.vod_name).startsWith(target) || target.startsWith(norm(x.vod_name)))
                || null;
            if (!hit) return null;
            const dd = await getDetail(String(hit.vod_id), sid);
            const lanes = lanesOf(dd);
            if (!lanes.length) return null;
            return {
                sid, name: (API_SITES[sid] ? API_SITES[sid].name : sid), label: lanes.length > 1 ? '线路1' : '',
                episodes: lanes[0], ok: true, height: 0, ttfb: 0, score: 0, probed: false
            };
        } catch (e) { return null; }
    });

    const found = (await Promise.all(jobs)).filter(Boolean);
    if (!found.length) { renderChips(); saveCandidates(); return; }

    detailChips = detailChips.concat(found);
    renderChips();

    // 逐个探测清晰度与响应速度
    await Promise.all(found.map(c => probeChip(c, preferIdx).then(() => renderChips())));
    await Promise.all(detailChips.filter(c => !c.probed).map(c => probeChip(c, preferIdx)));
    renderChips();

    if (manualPick) return;
    const best = detailChips
        .map((c, i) => ({ c, i }))
        .filter(x => x.c.ok && x.c.episodes && x.c.episodes.length)
        .sort((a, b) => b.c.score - a.c.score)[0];
    if (best && best.i !== activeChip) {
        selectChip(best.i, true);
        const q = best.c.height ? best.c.height + 'P' : '可用';
        showToast(`已自动选择最优线路：${best.c.name}（${q}）`, 'info');
    }
    saveCandidates();
}

// 把当前所有可用线路写入 localStorage，播放页据此提供手动换源
async function loadYaMatch(title) {
    const box = document.getElementById('yaChips');
    if (box) { box.innerHTML = ''; box.style.display = 'none'; }
    yaMatches = [];
    if (!title) return;
    try {
        const r = await fetch('api/ya/match?title=' + encodeURIComponent(title), { credentials: 'same-origin' });
        const j = await r.json();
        const items = (j && j.items) || [];
        if (!items.length || !box) return;
        yaMatches = items;
        box.innerHTML = '<span style="color:#8b8b98;font-size:12px;margin-right:8px">网盘</span>' +
            items.map((it, i) => `<span class="chip" onclick="pickYa(${i})">📁 ${esc(it.name)}<small>${it.count || (it.videos || []).length} 个视频</small></span>`).join('');
        box.style.display = '';
        // 网盘优先：首次匹配到就直接切到网盘线路
        try { if (!window.__panAutoChosen) { window.__panAutoChosen = 1; pickYa(0); } } catch (e) {}
    } catch (e) { /* 网盘不可用就静默忽略 */ }
}

function pickYa(i) {
    const it = yaMatches[i];
    if (!it) return;
    const vids = it.videos || [];
    if (!vids.length) { showToast('这个网盘目录里没有可播放的视频', 'error'); return; }
    const eps = vids.map(v => 'ya:' + v.path);
    detailChips = detailChips.filter(c => c.sid !== 'ya');
    detailChips.push({ sid: 'ya', name: '网盘', label: it.name, episodes: eps, ok: true, height: 0, ttfb: 0, score: 999, probed: true, ya: true });
    activeChip = detailChips.length - 1;
    selectChip(activeChip, false);
    showToast('已切换为网盘线路：' + it.name, 'success');
}

function saveCandidates() {
    const candidates = detailChips
        .map(c => ({ sid: c.sid, name: c.name, label: c.label || '', episodes: c.episodes, height: c.height || 0 }))
        .filter(c => c.episodes && c.episodes.length);
    if (candidates.length >= 1) {
        localStorage.setItem('play_candidates', JSON.stringify(candidates));
    } else {
        localStorage.removeItem('play_candidates');
    }
}

/* ---------- 播放 ---------- */

async function ensurePlayableUrl(u) {
    if (!u) return u;
    if (/^ya:/.test(u)) {
        try {
            const r = await fetch('api/ya/link?path=' + encodeURIComponent(u.slice(3)), { credentials: 'same-origin' });
            const j = await r.json();
            if (j && j.ok && j.url) return j.url;
        } catch (e) {}
        return u;
    }
    if (/\.m3u8(\?|$)/i.test(u)) return u;
    if (!/\/share\/|ffzy-play|dytt-see/i.test(u)) return u;
    try {
        const r = await fetch('api/resolve?u=' + encodeURIComponent(u), { cache: 'force-cache' });
        const j = await r.json();
        if (j && j.ok && j.url) return j.url;
    } catch (e) {}
    return u;
}

function playVideo(index) {
    if (index == null || !currentEpisodes.length) {
        showToast('暂无可用剧集', 'error');
        return;
    }
    currentEpIndex = index;
    const url = currentEpisodes[index];
    renderEpisodes();

    localStorage.setItem('currentVideoTitle', currentVideoTitle);
    localStorage.setItem('currentEpisodeIndex', String(index));
    localStorage.setItem('currentEpisodes', JSON.stringify(currentEpisodes));

    saveCandidates();

    const h = historyItems.find(x => String(x.id) === String(currentVideoId));
    const resumeAt = (h && Number(h.ep) === Number(index)) ? Number(h.pos) || 0 : 0;

    const srcSid = detailChips[activeChip] ? detailChips[activeChip].sid : '';
    ensurePlayableUrl(url).then(playUrl => {
        const purl = `${CUSTOM_PLAYER_URL}?url=${encodeURIComponent(playUrl)}&title=${encodeURIComponent(currentVideoTitle)}` +
            `&index=${index}&id=${encodeURIComponent(currentVideoId)}&pic=${encodeURIComponent(currentVideoPic)}` +
            `&src=${encodeURIComponent(srcSid)}&t=${resumeAt}`;
        window.open(purl, '_blank');
    });
}

function heroPlay() {
    if (!heroItem) return;
    openDetail(heroItem.id);
}

function heroDetail() {
    if (!heroItem) return;
    openDetail(heroItem.id);
}

/* ---------- 设置面板 ---------- */

function syncSettingsSelect() {
    const sel = document.getElementById('apiSource');
    if (!sel) return;
    sel.innerHTML = Object.keys(API_SITES).map(k => `<option value="${k}">${API_SITES[k].name}</option>`).join('')
        + '<option value="custom">自定义接口</option>';
    sel.value = currentApiSource;
    document.getElementById('currentCode').textContent = currentApiSource;
    const wrap = document.getElementById('customApiInput');
    if (currentApiSource === 'custom') {
        wrap.classList.remove('hidden');
        document.getElementById('customApiUrl').value = customApiUrl;
    } else {
        wrap.classList.add('hidden');
    }
    testSite();
}

async function testSite() {
    const el = document.getElementById('siteStatus');
    el.innerHTML = '<span style="color:#6f6f7c">●</span> 测试中…';
    try {
        const r = await fetch('/api/latest?page=1' + apiParams());
        const d = await r.json();
        const n = (d.list || []).length;
        el.innerHTML = n ? '<span style="color:#22c55e">●</span> 可用' : '<span style="color:#ef4444">●</span> 无数据';
    } catch (e) {
        el.innerHTML = '<span style="color:#ef4444">●</span> 不可用';
    }
}

function bindSettings() {
    const sel = document.getElementById('apiSource');
    sel.addEventListener('change', () => {
        currentApiSource = sel.value;
        localStorage.setItem('currentApiSource', currentApiSource);
        document.getElementById('currentCode').textContent = currentApiSource;
        const wrap = document.getElementById('customApiInput');
        if (currentApiSource === 'custom') wrap.classList.remove('hidden'); else wrap.classList.add('hidden');
        testSite();
        loadHome();
        loadHistory();
    });
    document.getElementById('customApiUrl').addEventListener('change', e => {
        customApiUrl = e.target.value.trim();
        localStorage.setItem('customApiUrl', customApiUrl);
        testSite();
    });
}

function bindSearch() {
    const input = document.getElementById('searchInput');
    input.addEventListener('keydown', e => { if (e.key === 'Enter') search(); });
    document.getElementById('navTabs').addEventListener('click', e => {
        const el = e.target.closest('.nav-link');
        if (!el) return;
        if (el.tagName === 'A') return;
        const tab = el.dataset.tab;
        if (tab === 'home') switchTab('home');
        else if (tab === 'history') switchTab('history');
        else if (tab === 'ya') switchTab('ya');
        else if (tab === 'pan') switchTab('pan');
        else openCat(tab);
    });
}

/* ---------- 自定义源（管理页订阅导入） ---------- */

async function loadCustomSources() {
    try {
        const res = await fetch('api/sources', { cache: 'no-store' });
        if (!res.ok) return [];
        const j = await res.json();
        const items = (j && j.items) || [];
        items.forEach(s => {
            if (!s || !s.id || !s.api) return;
            if (API_SITES[s.id]) return;
            API_SITES[s.id] = { api: String(s.api), name: String(s.name || s.id), share: false, custom: true };
        });
        return items;
    } catch (e) { return []; }
}

/* ---------- 启动 ---------- */

document.addEventListener('DOMContentLoaded', async () => {
    await loadCustomSources();
    syncSettingsSelect();
    bindSettings();
    bindSearch();
    renderSearchHistory();
    initUser();
    initRowScrollers();
    await loadHome();
    loadHistory();
    loadDouban();
});

document.addEventListener('click', e => {
    const panel = document.getElementById('settingsPanel');
    if (!panel || !panel.classList.contains('show')) return;
    if (panel.contains(e.target)) return;
    if (e.target.closest('[onclick*="toggleSettings"]')) return;
    panel.classList.remove('show');
});
