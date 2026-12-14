// 改进的API请求处理函数
async function handleApiRequest(url) {
    const customApi = url.searchParams.get('customApi') || '';
    const source = url.searchParams.get('source') || 'zy360';
    
    try {
        if (url.pathname === '/api/search') {
            const searchQuery = url.searchParams.get('wd');
            if (!searchQuery) {
                throw new Error('缺少搜索参数');
            }
            
            // 验证API和source的有效性
            if (source === 'custom' && !customApi) {
                throw new Error('使用自定义API时必须提供API地址');
            }
            
            if (!API_SITES[source] && source !== 'custom') {
                throw new Error('无效的API来源');
            }
            
            const apiUrl = customApi
                ? `${customApi}${API_CONFIG.search.path}${encodeURIComponent(searchQuery)}`
                : `${API_SITES[source].api}${API_CONFIG.search.path}${encodeURIComponent(searchQuery)}`;
            
            // 添加超时处理
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 10000);
            
            try {
                const response = await fetch(PROXY_URL + encodeURIComponent(apiUrl), {
                    headers: API_CONFIG.search.headers,
                    signal: controller.signal
                });
                
                clearTimeout(timeoutId);
                
                if (!response.ok) {
                    throw new Error(`API请求失败: ${response.status}`);
                }
                
                const data = await response.json();
                
                // 检查JSON格式的有效性
                if (!data || !Array.isArray(data.list)) {
                    throw new Error('API返回的数据格式无效');
                }
                
                return JSON.stringify({
                    code: 200,
                    list: data.list || [],
                });
            } catch (fetchError) {
                clearTimeout(timeoutId);
                throw fetchError;
            }
        }

        if (url.pathname === '/api/latest') {
            const page = parseInt(url.searchParams.get('page') || '1', 10) || 1;

            if (source === 'custom' && !customApi) {
                throw new Error('使用自定义API时必须提供API地址');
            }

            if (!API_SITES[source] && source !== 'custom') {
                throw new Error('无效的API来源');
            }

            const latestBase = customApi || API_SITES[source].api;
            const latestUrl = `${latestBase}/api.php/provide/vod/?ac=videolist&pg=${page}`;

            const lc = new AbortController();
            const lt = setTimeout(() => lc.abort(), 15000);

            try {
                const response = await fetch(PROXY_URL + encodeURIComponent(latestUrl), {
                    headers: API_CONFIG.search.headers,
                    signal: lc.signal
                });

                clearTimeout(lt);

                if (!response.ok) {
                    throw new Error(`API请求失败: ${response.status}`);
                }

                const data = await response.json();

                if (!data || !Array.isArray(data.list)) {
                    throw new Error('API返回的数据格式无效');
                }

                return JSON.stringify({
                    code: 200,
                    page: page,
                    pagecount: parseInt(data.pagecount, 10) || 9999,
                    list: data.list.slice(0, 30)
                });
            } catch (latestError) {
                clearTimeout(lt);
                throw latestError;
            }
        }

        if (url.pathname === '/api/cat') {
            const key = url.searchParams.get('key') || 'movie';
            const page = parseInt(url.searchParams.get('page') || '1', 10) || 1;
            const base = customApi || (API_SITES[source] ? API_SITES[source].api : '');
            if (!base) throw new Error('无效的API来源');

            if (!window.__classCache) window.__classCache = {};
            const cacheKey = source + '|' + base;

            let classes = [];
            const cached = window.__classCache[cacheKey];
            if (cached && Date.now() - cached.ts < 600000) {
                classes = cached.classes;
            } else {
                // 分类树缓存在 localStorage，跨刷新复用，避免每次开页都重新拉一遍
                const lsKey = 'libtv_cls_' + cacheKey;
                try {
                    const saved = JSON.parse(localStorage.getItem(lsKey) || 'null');
                    if (saved && Array.isArray(saved.classes) && saved.classes.length && Date.now() - saved.ts < 1800000) {
                        classes = saved.classes;
                    }
                } catch (e) { classes = []; }

                if (!classes.length) {
                    try {
                        const cr = await fetch(PROXY_URL + encodeURIComponent(base + '/api.php/provide/vod/?ac=list'), {
                            headers: API_CONFIG.search.headers
                        });
                        const cd = await cr.json();
                        classes = cd.class || cd.classes || (cd.data && cd.data.class) || [];
                    } catch (e) {
                        classes = [];
                    }
                }
                window.__classCache[cacheKey] = { ts: Date.now(), classes };
                if (classes.length) {
                    try { localStorage.setItem(lsKey, JSON.stringify({ ts: Date.now(), classes })); } catch (e) { }
                }
            }

            const named = (classes || []).map(c => ({
                id: String(c.type_id != null ? c.type_id : c.id),
                name: String(c.type_name || c.name || ''),
                pid: String(c.type_pid != null ? c.type_pid : (c.pid != null ? c.pid : '0'))
            }));

            const pick = (re) => named.filter(n => re.test(n.name));
            let hits = [];
            if (key === 'movie') hits = pick(/^电影$/);
            else if (key === 'tv') hits = pick(/^(连续剧|电视剧)$/);
            else if (key === 'anime') hits = pick(/^(动漫|动画)$/);
            else if (key === 'variety') hits = pick(/^综艺$/);
            else if (key === 'west') hits = pick(/欧美|美国|英国|美剧|英剧/);
            if (!hits.length) {
                const fallbackRe = {
                    movie: /电影|片$/, tv: /剧/, anime: /动漫|动画/, variety: /综艺/, west: /欧美/
                }[key] || /电影/;
                hits = pick(fallbackRe);
            }
            hits = hits.slice(0, 3);
            if (!hits.length) {
                return JSON.stringify({ code: 200, page, fallback: true, list: [] });
            }

            // 父分类直接查询往往返回空（采集站只认叶子分类），因此展开成子分类再查
            const kidsOf = (h) => named.filter(c => c.pid === h.id);
            let targets = [];
            hits.forEach(h => {
                let ks = kidsOf(h);
                if (key === 'tv') ks = ks.filter(k => !/欧美|美国|英国|美剧|英剧/.test(k.name));
                const use = ks.length ? ks : [h];
                targets = targets.concat(use);
            });
            const leafN = Math.min(3, Math.max(1, parseInt(url.searchParams.get('n') || '3', 10) || 3));
            const seenT = new Set();
            targets = targets.filter(t => (seenT.has(t.id) ? false : (seenT.add(t.id), true))).slice(0, leafN);

            const lists = await Promise.all(targets.map(async h => {
                try {
                    const u = `${base}/api.php/provide/vod/?ac=videolist&t=${h.id}&pg=${page}`;
                    const r = await fetch(PROXY_URL + encodeURIComponent(u), { headers: API_CONFIG.search.headers });
                    const d = await r.json();
                    return Array.isArray(d.list) ? d.list : [];
                } catch (e) {
                    return [];
                }
            }));

            const seen = new Set();
            const merged = [];
            lists.forEach(l => l.forEach(x => {
                const k = String(x.vod_id);
                if (seen.has(k)) return;
                seen.add(k);
                merged.push(x);
            }));
            merged.sort((a, b) => String(b.vod_time || '').localeCompare(String(a.vod_time || '')));

            return JSON.stringify({
                code: 200,
                page: page,
                key: key,
                types: hits.map(h => h.name),
                list: merged.slice(0, 40)
            });
        }

        if (url.pathname === '/api/detail') {
            const id = url.searchParams.get('id');
            if (!id) {
                throw new Error('缺少视频ID参数');
            }
            
            // 验证ID格式 - 只允许数字和有限的特殊字符
            if (!/^[\w-]+$/.test(id)) {
                throw new Error('无效的视频ID格式');
            }

            // 验证API和source的有效性
            if (source === 'custom' && !customApi) {
                throw new Error('使用自定义API时必须提供API地址');
            }
            
            if (!API_SITES[source] && source !== 'custom') {
                throw new Error('无效的API来源');
            }

            const detailUrl = customApi
                ? `${customApi}${API_CONFIG.detail.path}${id}`
                : `${API_SITES[source].api}${API_CONFIG.detail.path}${id}`;
            
            // 添加超时处理
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 10000);
            
            try {
                const response = await fetch(PROXY_URL + encodeURIComponent(detailUrl), {
                    headers: API_CONFIG.detail.headers,
                    signal: controller.signal
                });
                
                clearTimeout(timeoutId);
                
                if (!response.ok) {
                    throw new Error(`详情请求失败: ${response.status}`);
                }
                
                // 由于现在返回的是JSON而不是HTML，我们需要解析JSON
                const data = await response.json();
                
                // 检查返回的数据是否有效
                if (!data || !data.list || !Array.isArray(data.list) || data.list.length === 0) {
                    throw new Error('获取到的详情内容无效');
                }
                
                // 获取第一个匹配的视频详情
                const videoDetail = data.list[0];
                
                // 提取播放地址（保留每条线路，便于前端多线路切换）
                let episodes = [];
                let playSources = [];

                const parseGroup = (group) => group.split('#').map(ep => {
                    const parts = ep.split('$');
                    return parts.length > 1 ? parts[1] : '';
                }).filter(url => url && (url.startsWith('http://') || url.startsWith('https://')));

                if (videoDetail.vod_play_url) {
                    const groups = videoDetail.vod_play_url.split('$$$');
                    groups.forEach((group, index) => {
                        const eps = parseGroup(group);
                        if (eps.length) playSources.push({ index: index, episodes: eps });
                    });
                    if (playSources.length) episodes = playSources[0].episodes;
                }

                // 如果没有找到播放地址，尝试使用正则表达式查找m3u8链接
                if (episodes.length === 0 && videoDetail.vod_content) {
                    const matches = videoDetail.vod_content.match(M3U8_PATTERN) || [];
                    episodes = matches.map(link => link.replace(/^\$/, ''));
                    if (episodes.length) playSources = [{ index: 0, episodes: episodes }];
                }

                return JSON.stringify({
                    code: 200,
                    episodes: episodes,
                    playSources: playSources,
                    detailUrl: detailUrl,
                    // 添加更多视频详情，以便前端展示
                    videoInfo: {
                        title: videoDetail.vod_name,
                        cover: videoDetail.vod_pic,
                        desc: videoDetail.vod_content,
                        type: videoDetail.type_name,
                        year: videoDetail.vod_year,
                        area: videoDetail.vod_area,
                        director: videoDetail.vod_director,
                        actor: videoDetail.vod_actor,
                        remarks: videoDetail.vod_remarks
                    }
                });
            } catch (fetchError) {
                clearTimeout(timeoutId);
                throw fetchError;
            }
        }

        throw new Error('未知的API路径');
    } catch (error) {
        console.error('API处理错误:', error);
        return JSON.stringify({
            code: 400,
            msg: error.message || '请求处理失败',
            list: [],
            episodes: [],
        });
    }
}

// 拦截API请求
(function() {
    const originalFetch = window.fetch;
    
    window.fetch = async function(input, init) {
        const requestUrl = typeof input === 'string' ? new URL(input, window.location.href) : input.url;
        
        // 这些是由网关（服务端）提供的接口，不能被前端拦截器吃掉
        // 站点被反代到根路径时 /api/whoami 等会和前端 /api/* 路由同名
        if (/^\/api\/(whoami|history|sources|alert|cast|ya\/|pan\/)/.test(requestUrl.pathname)) {
            return originalFetch.call(window, input, init);
        }

        if (requestUrl.pathname.startsWith('/api/')) {
            try {
                const data = await handleApiRequest(requestUrl);
                return new Response(data, {
                    headers: {
                        'Content-Type': 'application/json',
                        'Access-Control-Allow-Origin': '*',
                    },
                });
            } catch (error) {
                return new Response(JSON.stringify({
                    code: 500,
                    msg: '服务器内部错误',
                }), {
                    status: 500,
                    headers: {
                        'Content-Type': 'application/json',
                    },
                });
            }
        }
        
        // 非API请求使用原始fetch
        return originalFetch.apply(this, arguments);
    };
})();

async function testSiteAvailability(source) {
    try {
        // 避免传递空的自定义URL
        const apiParams = source === 'custom' && customApiUrl
            ? '&customApi=' + encodeURIComponent(customApiUrl)
            : source === 'custom'
                ? '' // 如果是custom但没有URL，返回空字符串
                : '&source=' + source;
        
        // 如果是custom但没有URL，直接返回false
        if (source === 'custom' && !customApiUrl) {
            return false;
        }
        
        // 使用更简单的测试查询
        const response = await fetch('/api/search?wd=test' + apiParams, {
            // 添加超时
            signal: AbortSignal.timeout(5000)
        });
        
        // 检查响应状态
        if (!response.ok) {
            return false;
        }
        
        const data = await response.json();
        
        // 检查API响应的有效性
        return data && data.code !== 400 && Array.isArray(data.list);
    } catch (error) {
        console.error('站点可用性测试失败:', error);
        return false;
    }
}
