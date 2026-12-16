/**
 * famous/index.js — 유명 포트폴리오: 국민연금·유명 기관·투자자가 공시한 보유 종목과 비중
 *
 * 자료는 data/gurus/*.json이에요. 브라우저는 SEC를 직접 못 받아서(CORS), GitHub Actions가 매주
 * tools/update-gurus.py로 만들어 커밋해 둬요 (.github/workflows/update-gurus.yml).
 *   index.json = 목록, <id>.json = 한 곳의 상세 (종목 키는 'us:AAPL'·'kr:005930' — 내 포트폴리오 비중 맞추기와 같아요)
 *
 * 주소: #/famous = 목록, #/famous/berkshire = 상세 (app.js가 '/' 뒤를 ctx.route로 넘겨줘요)
 * 종목 이름을 누르면 종목 정보로 넘겨요 (ctx.sendTo('stock')).
 * 상세의 [막대 | 원형] · [종목별 | 섹터별]은 입력값으로 기억해요 (ctx.saveInputs, 다른 곳을 열어도 같은 보기).
 */
import { netFetch, isOnline, onNetworkChange } from '../../core/network.js';
import { loadStockList } from '../../core/stock-search.js';
import { listHtml, detailHtml, notFoundHtml } from './view.js';

const BASE = 'data/gurus/';
/** 받은 지 이만큼 안 됐으면 다시 받지 않아요 (자료는 일주일에 한 번 바뀌어요) */
const KEEP_MS = 10 * 60 * 1000;

/** 받은 목록 { at, items } · 상세 (id → { at, data }) — 모듈 변수라 화면을 떠났다 와도 남아요 */
let index = null;
const details = new Map();
let listScroll = 0;

async function getJson(name) {
    const res = await netFetch(BASE + name, { cache: 'no-cache' });
    if (!res.ok) throw Object.assign(new Error(`${name} 응답 ${res.status}`), { status: res.status });
    return res.json();
}

async function loadIndex(force = false) {
    if (!force && index && Date.now() - index.at < KEEP_MS) return index.items;
    const data = await getJson('index.json');
    const items = Array.isArray(data?.items) ? data.items.filter(it => it && typeof it.id === 'string') : [];
    index = { at: Date.now(), items };
    return items;
}

async function loadDetail(id) {
    const c = details.get(id);
    if (c && Date.now() - c.at < KEEP_MS) return c.data;
    const data = await getJson(`${encodeURIComponent(id)}.json`);
    details.set(id, { at: Date.now(), data });
    return data;
}

/** 'us:AAPL' → 종목 정보가 쓰는 종목 모양 (종목 목록에서 찾아요. 없으면 null) */
async function stockOfKey(key) {
    const [kind, code] = key.split(':');
    if (kind !== 'us' && kind !== 'kr') return null;
    const s = (await loadStockList(kind)).items.find(x => x.code === code);
    if (!s) return null;
    return kind === 'us'
        ? { kind, code, name: s.name, en: s.en, exchange: s.exchange, type: s.type }
        : { kind, code, name: s.name, market: s.market };
}

export default {
    id: 'famous',
    name: '유명 포트폴리오',
    shortName: '유명 포트폴리오',
    desc: '국민연금·버핏 등이 공시한 보유 종목과 비중',
    group: '정보',
    icon: 'famous',
    color: 'c13',
    records: false,

    mount(view, ctx) {
        const id = decodeURIComponent((ctx.route ?? '').split('/')[0] ?? '');
        if (id) mountDetail(view, ctx, id);
        else mountList(view);
    },
};

/* ---------- 목록 ---------- */

function mountList(view) {
    let state = { status: index ? 'ok' : 'loading', items: index?.items };
    const draw = () => { view.innerHTML = listHtml(state); };
    draw();
    const restore = listScroll;
    listScroll = 0;

    const load = async (force = false) => {
        if (!isOnline() && !index) {
            state = { status: 'offline' };
            return draw();
        }
        try {
            state = { status: 'ok', items: await loadIndex(force) };
        } catch (err) {
            console.warn('[유명 포트폴리오] 목록:', err);
            state = index ? { status: 'ok', items: index.items } : { status: 'error' };
        }
        if (!view.isConnected) return;
        draw();
        if (restore) requestAnimationFrame(() => window.scrollTo(0, restore));
    };
    load();

    view.addEventListener('click', (e) => {
        if (e.target.closest('[data-fm-reload]')) {
            state = { status: 'loading' };
            draw();
            load(true);
        } else if (e.target.closest('[data-fm-open]')) listScroll = window.scrollY;
    });
    const stopNet = onNetworkChange((online) => {
        if (!view.isConnected) return stopNet();
        if (online && state.status !== 'ok') load();
    });
}

/* ---------- 상세 ---------- */

function mountDetail(view, ctx, id) {
    let all = false;
    let chart = ctx.inputs?.chart === 'pie' ? 'pie' : 'bar';
    let by = ctx.inputs?.by === 'sector' ? 'sector' : 'stock';
    let data = null;
    view.innerHTML = '<div class="rp-page"><section class="card"><p class="rp-msg">불러오는 중…</p></section></div>';

    const draw = () => {
        view.innerHTML = detailHtml(data, { all, chart, by });
        document.title = `${data.name} · 유명 포트폴리오 · Jireh`;
    };
    const show = async () => {
        try {
            data = await loadDetail(id);
        } catch (err) {
            if (!view.isConnected) return;
            if (err.status === 404) {
                view.innerHTML = notFoundHtml();
                return;
            }
            console.warn('[유명 포트폴리오] 상세:', err);
            view.innerHTML = `<div class="rp-page"><section class="card"><p class="rp-msg is-error">${isOnline() ? '자료를 불러오지 못했어요.' : '인터넷에 연결되면 보여줄게요.'}
                <button type="button" class="mini-btn" data-fm-retry data-needs-net>다시 시도</button></p>
                <p><a class="rp-back" href="#/famous">← 목록으로</a></p></section></div>`;
            return;
        }
        if (view.isConnected) draw();
    };
    show();

    view.addEventListener('click', async (e) => {
        if (e.target.closest('[data-fm-retry]')) return show();
        const pick = e.target.closest('[data-fm-chart], [data-fm-by]');
        if (pick && !pick.disabled) {
            if (pick.dataset.fmChart) chart = pick.dataset.fmChart;
            if (pick.dataset.fmBy) by = pick.dataset.fmBy;
            ctx.saveInputs({ ...(ctx.inputs ?? {}), chart, by });
            return draw();
        }
        if (e.target.closest('[data-fm-more]')) {
            all = true;
            return draw();
        }
        const link = e.target.closest('[data-fm-stock]');
        if (link) {
            e.preventDefault();
            try {
                const stock = await stockOfKey(link.dataset.fmStock);
                if (stock) return ctx.sendTo('stock', { stock });
            } catch (err) {
                console.warn('[유명 포트폴리오] 종목 목록:', err);
            }
            location.hash = '#/stock';
        }
    });
}
