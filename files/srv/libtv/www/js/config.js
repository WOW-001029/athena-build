// 全局常量配置
const PROXY_URL = '/cgi-bin/tvproxy?u=';
const HOPLAYER_URL = 'https://hoplayer.com/index.html';
const SEARCH_HISTORY_KEY = 'videoSearchHistory';
const MAX_HISTORY_ITEMS = 5;

// 网站信息配置
const SITE_CONFIG = {
    name: 'LibreTV',
    url: '/cgi-bin/tv/',
    description: '免费在线视频搜索与观看平台',
    logo: 'assets/logo.png',
    version: '1.1.0'
};

// 采集源配置（顺序即界面上片源的顺序，第一个为首页默认源）
// share: true 表示该源给出的播放地址是分享页，需要先在网关里解析出 m3u8
const API_SITES = {
    zy360: { api: 'https://360zy.com', name: '360资源', share: false },
    bdzy: { api: 'https://api.apibdzy.com', name: '豆瓣资源', share: false },
    zui: { api: 'http://api.zuidapi.com', name: '最大资源', share: false },
    lzi: { api: 'https://cj.lziapi.com', name: '量子资源', share: true },
    ffzy: { api: 'https://api.ffzyapi.com', name: '非凡影视', share: true },
    dytt: { api: 'https://caiji.dyttzyapi.com', name: '电影天堂', share: true }
};

// 参与「多源聚合 / 自动选源」的源顺序（默认全部，网关不可用时前端会自动跳过）
const AGG_SOURCES = ['zy360', 'bdzy', 'zui', 'lzi', 'ffzy', 'dytt'];

// 顶栏分类（region: cn 表示只收国内/日韩港澳台，west 表示欧美）
const CATEGORIES = [
    { key: 'movie', title: '电影', sub: '院线 · 网络电影' },
    { key: 'tv', title: '电视剧', sub: '国产剧 · 港台 · 日韩' },
    { key: 'anime', title: '动漫', sub: '国漫 · 日漫' },
    { key: 'variety', title: '综艺', sub: '综艺 · 真人秀' },
    { key: 'west', title: '欧美', sub: '美剧 · 英剧 · 欧美电影' }
];

// 抽象API请求配置
const API_CONFIG = {
    search: {
        path: '/api.php/provide/vod/?ac=videolist&wd=',
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
            'Accept': 'application/json'
        }
    },
    detail: {
        path: '/api.php/provide/vod/?ac=videolist&ids=',
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
            'Accept': 'application/json'
        }
    }
};

const M3U8_PATTERN = /\$https?:\/\/[^"'\s]+?\.m3u8/g;

const CUSTOM_PLAYER_URL = 'player.html';

const PLAYER_CONFIG = {
    autoplay: true,
    allowFullscreen: true,
    width: '100%',
    height: '600',
    timeout: 15000,
    filterAds: true
};

const ERROR_MESSAGES = {
    NETWORK_ERROR: '网络连接错误，请检查网络设置',
    TIMEOUT_ERROR: '请求超时，服务器响应时间过长',
    API_ERROR: 'API接口返回错误，请尝试更换数据源',
    PLAYER_ERROR: '播放器加载失败，请尝试其他视频源',
    UNKNOWN_ERROR: '发生未知错误，请刷新页面重试'
};

const SECURITY_CONFIG = {
    enableXSSProtection: true,
    sanitizeUrls: true,
    maxQueryLength: 100,
    allowedApiDomains: [
        '360zy.com',
        'apibdzy.com',
        'zuidapi.com',
        'lziapi.com',
        'ffzyapi.com',
        'dyttzyapi.com'
    ]
};
