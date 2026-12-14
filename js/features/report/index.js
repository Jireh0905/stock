/**
 * report/index.js — 시황 분석: 거래일마다 올리는 시황 자료(HTML)와 근거(md)를 게시판처럼 보여줘요
 *
 * 자료는 저장소 reports/ 폴더의 파일이에요 ("20261210 시황 분석.html", "20261210 근거.md").
 * 목록 reports/index.json은 배포 때 GitHub Actions가 tools/build-reports.py로 만들어요 (로컬은 serve.py).
 *
 * 주소: #/report = 목록, #/report/2026-12-10 = 그 날 글 (app.js가 '/' 뒤를 ctx.route로 넘겨줘요)
 *
 * 안전: 자료 HTML은 앱이 글자로 받아 sandbox iframe의 srcdoc으로 띄워요 (allow-same-origin 없음).
 *   iframe src로 파일 주소를 주지 않는 까닭: 받지 못했을 때 안내를 정확히 하고, 격리 창이 주소로 파일을 받는 것을 막는 환경(Claude 앱의 브라우저 패널)에서도 보이게.
 *   자료 안의 스크립트(차트·테마 버튼)는 돌지만, 다른 주소로 취급돼서 이 앱의 저장소(포트폴리오 등)를 읽지 못해요.
 *   (MFC로 치면 다른 프로세스에서 돌리는 미리 보기 창이에요)
 */
import { netFetch, isOnline, onNetworkChange } from '../../core/network.js';
import { listShellHtml, listHtml, postHtml, notFoundHtml, fileUrl } from './view.js';
import { renderMarkdown } from './markdown.js';

const INDEX_URL = 'reports/index.json';
/** 목록을 받은 지 이만큼 안 됐으면 다시 받지 않아요 (글을 오가며 볼 때) */
const KEEP_MS = 60 * 1000;

/** 받은 목록 { at, items } — 모듈 변수라 화면을 떠났다 와도 남아요 */
let cache = null;
/** 목록 스크롤 위치 (글을 보고 돌아왔을 때 그 자리로) */
let listScroll = 0;
/** 받은 근거 글 (파일 이름 → md 글자) */
const mdCache = new Map();
/** 받은 자료 HTML (파일 이름 → 글자). 하나에 약 1MB라 최근 3개만 기억해요 */
const htmlCache = new Map();
const HTML_KEEP = 3;

async function loadIndex(force = false) {
    if (!force && cache && Date.now() - cache.at < KEEP_MS) return cache.items;
    const res = await netFetch(INDEX_URL, { cache: 'no-cache' });
    // 아직 자료를 하나도 안 올렸으면 목록 파일이 없어요 (배포 때 빈 목록을 만들지만, 혹시 몰라)
    if (res.status === 404) {
        cache = { at: Date.now(), items: [] };
        return cache.items;
    }
    if (!res.ok) throw new Error(`목록 응답 ${res.status}`);
    const data = await res.json();
    const items = Array.isArray(data?.items) ? data.items.filter(it => it && typeof it.id === 'string' && typeof it.date === 'string') : [];
    cache = { at: Date.now(), items };
    return items;
}

/**
 * 자료 HTML을 iframe에 넣기 전에 맨 앞에 두 가지를 덧붙여요 (파일은 그대로, 보여줄 때만).
 *   ① 자료 안 목차 링크(#verdict 등)는 자료 안에서 스크롤 — srcdoc 문서는 앱 주소를 기준으로 링크를 풀어서,
 *      그냥 두면 창이 앱 주소(…/#verdict)로 넘어가 버려요.
 *   ② 그 밖의 링크는 새 창으로 (<base target="_blank">, sandbox의 allow-popups)
 */
const FRAME_HEAD = '<base target="_blank"><script>document.addEventListener("click",function(e){'
    + 'var a=e.target.closest&&e.target.closest("a[href^=\\"#\\"]");if(!a)return;e.preventDefault();'
    + 'var id=decodeURIComponent(a.getAttribute("href").slice(1));'
    + 'var el=id?(document.getElementById(id)||document.getElementsByName(id)[0]):null;'
    + 'if(el)el.scrollIntoView({behavior:"smooth",block:"start"});else if(!id)window.scrollTo(0,0);},true);</script>';

function frameDoc(text) {
    const head = text.match(/<head\b[^>]*>/i);
    if (head) return text.slice(0, head.index + head[0].length) + FRAME_HEAD + text.slice(head.index + head[0].length);
    return FRAME_HEAD + text;
}

async function loadHtml(name) {
    if (htmlCache.has(name)) return htmlCache.get(name);
    const res = await netFetch(fileUrl(name), { cache: 'no-cache' });
    if (!res.ok) throw new Error(`자료 응답 ${res.status}`);
    const text = await res.text();
    htmlCache.set(name, text);
    while (htmlCache.size > HTML_KEEP) htmlCache.delete(htmlCache.keys().next().value);
    return text;
}

async function loadMd(name) {
    if (mdCache.has(name)) return mdCache.get(name);
    const res = await netFetch(fileUrl(name), { cache: 'no-cache' });
    if (!res.ok) throw new Error(`근거 응답 ${res.status}`);
    const text = await res.text();
    mdCache.set(name, text);
    return text;
}

export default {
    id: 'report',
    name: '시황 분석',
    shortName: '시황',
    desc: '거래일마다 올리는 국내 증시 시황 자료',
    group: '정보',
    icon: 'report',
    color: 'c12',
    records: false,   // 계산 기록이 없는 정보 화면

    mount(view, ctx) {
        const id = decodeURIComponent((ctx.route ?? '').split('/')[0] ?? '');
        if (id) mountPost(view, ctx, id);
        else mountList(view, ctx);
    },
};

/* ---------- 목록 ---------- */

function mountList(view, ctx) {
    let query = ctx.inputs?.query ?? '';
    let state = { status: cache ? 'ok' : 'loading', items: cache?.items };
    view.innerHTML = listShellHtml(query);
    const listEl = view.querySelector('[data-rp-list]');
    const draw = () => { listEl.innerHTML = listHtml({ ...state, query }); };
    draw();

    const restore = listScroll;
    listScroll = 0;
    const load = async (force = false) => {
        if (!isOnline() && !cache) {
            state = { status: 'offline' };
            draw();
            return;
        }
        if (!cache || force) {
            state = { ...state, status: cache ? state.status : 'loading' };
            draw();
        }
        try {
            state = { status: 'ok', items: await loadIndex(force) };
        } catch (err) {
            console.warn('[시황 분석] 목록:', err);
            state = cache ? { status: 'ok', items: cache.items } : { status: 'error' };
        }
        if (!view.isConnected) return;
        draw();
        if (restore) requestAnimationFrame(() => window.scrollTo(0, restore));
    };
    load();

    view.addEventListener('input', (e) => {
        if (!e.target.matches('[data-rp-q]')) return;
        query = e.target.value;
        ctx.saveInputs({ query });
        draw();
    });
    view.addEventListener('click', (e) => {
        if (e.target.closest('[data-rp-reload]')) load(true);
        else if (e.target.closest('[data-rp-open]')) listScroll = window.scrollY;
    });
    const stopNet = onNetworkChange((online) => {
        if (!view.isConnected) return stopNet();
        if (online && state.status !== 'ok') load();
    });
}

/* ---------- 글 보기 ---------- */

function mountPost(view, ctx, id) {
    let tab = 'html';
    view.innerHTML = '<div class="rp-page"><section class="card"><p class="rp-msg">불러오는 중…</p></section></div>';

    const show = async () => {
        let items;
        try {
            items = await loadIndex();
        } catch (err) {
            console.warn('[시황 분석] 목록:', err);
            if (!view.isConnected) return;
            view.innerHTML = `<div class="rp-page"><section class="card"><p class="rp-msg is-error">${isOnline() ? '목록을 불러오지 못했어요.' : '인터넷에 연결되면 보여줄게요.'}
                <button type="button" class="mini-btn" data-rp-retry data-needs-net>다시 시도</button></p>
                <p><a class="rp-back" href="#/report">← 목록으로</a></p></section></div>`;
            return;
        }
        if (!view.isConnected) return;
        const at = items.findIndex(it => it.id === id);
        if (at < 0) {
            view.innerHTML = notFoundHtml(id);
            return;
        }
        const item = items[at];
        if (!item.html) tab = 'md';
        document.title = `${item.title} · Jireh`;
        view.innerHTML = postHtml(item, { newer: items[at - 1], older: items[at + 1], tab, online: isOnline() });
        if (item.html) drawHtml(item);
        if (item.md) drawMd(item);
    };

    const drawHtml = async (item) => {
        const frame = view.querySelector('[data-rp-frame]');
        const msg = view.querySelector('[data-rp-frame-msg]');
        if (!frame) return;
        try {
            const text = await loadHtml(item.html);
            if (!frame.isConnected) return;
            frame.srcdoc = frameDoc(text);
            msg?.remove();
        } catch (err) {
            console.warn('[시황 분석] 자료:', err);
            if (msg?.isConnected) {
                msg.classList.add('is-error');
                msg.innerHTML = '자료를 불러오지 못했어요. <button type="button" class="mini-btn" data-rp-retry data-needs-net>다시 시도</button>';
            }
        }
    };

    const drawMd = async (item) => {
        const box = view.querySelector('[data-rp-md]');
        if (!box || box.dataset.done) return;
        try {
            const text = await loadMd(item.md);
            if (!box.isConnected) return;
            box.innerHTML = `<div class="md">${renderMarkdown(text)}</div>`;
            box.dataset.done = '1';
        } catch (err) {
            console.warn('[시황 분석] 근거:', err);
            if (box.isConnected) box.innerHTML = '<p class="rp-msg is-error">근거를 불러오지 못했어요. <button type="button" class="mini-btn" data-rp-md-retry data-needs-net>다시 시도</button></p>';
        }
    };

    const setFull = (on) => {
        view.querySelector('[data-rp-frame-wrap]')?.classList.toggle('is-full', on);
        document.body.classList.toggle('rp-noscroll', on);
    };

    show();

    view.addEventListener('click', (e) => {
        const t = e.target;
        const tabBtn = t.closest('[data-rp-tab]');
        if (tabBtn) {
            tab = tabBtn.dataset.rpTab;
            const post = view.querySelector('.rp-post');
            post.dataset.tab = tab;
            post.querySelectorAll('[data-rp-tab]').forEach(b => b.setAttribute('aria-selected', String(b === tabBtn)));
            return;
        }
        if (t.closest('[data-rp-full]')) return setFull(true);
        if (t.closest('[data-rp-full-close]')) return setFull(false);
        if (t.closest('[data-rp-retry]')) return show();
        if (t.closest('[data-rp-md-retry]')) {
            const item = cache?.items.find(it => it.id === id);
            if (item) {
                view.querySelector('[data-rp-md]').innerHTML = '<p class="rp-msg">불러오는 중…</p>';
                drawMd(item);
            }
        }
    });
    // 크게 보기는 Esc로도 닫아요. 화면을 떠나면(다른 글·목록) 스크롤 잠금을 풀어요
    const onKey = (e) => {
        if (!view.isConnected) return document.removeEventListener('keydown', onKey);
        if (e.key === 'Escape') setFull(false);
    };
    document.addEventListener('keydown', onKey);
    const onHash = () => {
        document.body.classList.remove('rp-noscroll');
        window.removeEventListener('hashchange', onHash);
    };
    window.addEventListener('hashchange', onHash);
    // 오프라인으로 열었다가 연결되면 다시 그려요
    const stopNet = onNetworkChange((online) => {
        if (!view.isConnected) return stopNet();
        if (online && !view.querySelector('iframe') && view.querySelector('[data-of="html"]')) show();
    });
}
