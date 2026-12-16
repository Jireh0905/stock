/**
 * famous/index.js — 유명 포트폴리오: 국민연금·유명 기관·투자자가 공시한 보유 종목과 비중
 *
 * 자료는 data/gurus/*.json이에요. 브라우저는 SEC를 직접 못 받아서(CORS), GitHub Actions가 매주
 * tools/update-gurus.py로 만들어 커밋해 둬요 (.github/workflows/update-gurus.yml).
 *   index.json = 목록, <id>.json = 한 곳의 상세 (종목 키는 'us:AAPL'·'kr:005930' — 내 포트폴리오 비중 맞추기와 같아요)
 *
 * 주소: #/famous = 목록, #/famous/berkshire = 상세 (app.js가 '/' 뒤를 ctx.route로 넘겨줘요)
 * 종목 이름을 누르면 종목 정보로 넘겨요 (ctx.sendTo('stock')).
 * 상세의 [막대 | 원형] · [종목별 | 섹터별] · 비교 범위는 입력값으로 기억해요 (ctx.saveInputs, 다른 곳을 열어도 같은 보기).
 *
 * 내 포트폴리오와 비교 (compare.js): 이 기기에 저장한 내 포트폴리오(core/portfolio-store.js)를 읽기만 해요.
 *   평가는 portfolio/calc.js evaluate(마지막으로 받은 시세 + 기준 환율), 섹터는 portfolio/sector.js sectorOf
 *   (직접 고른 섹터 우선, 나머지는 트레이딩뷰에서 받아요). 내 데이터는 밖으로 보내지 않아요 (트레이딩뷰에는 종목 이름만).
 * 이 비율로 목표 만들기 (3단계): 내 포트폴리오 비중 맞추기 범위(portfolio/rebalance.js itemsOf)로 목표 %를 만들어 미리 보여 주고,
 *   [비중 맞추기에 적용] → 확인 → 목표 저장(store.setTargets) → 내 포트폴리오로 넘기기 { rebalFrom: { name, before } }
 *   (내 포트폴리오가 비중 맞추기 카드를 펼치고 [되돌리기]를 보여줘요).
 */
import { netFetch, isOnline, onNetworkChange } from '../../core/network.js';
import { loadStockList } from '../../core/stock-search.js';
import { getHoldings, getQuotes, getAssets, getRebal, getTargets, setTargets, getPicks, setPicks, quoteKey } from '../../core/portfolio-store.js';
import { askConfirm } from '../../core/confirm-dialog.js';
import { getFx } from '../../core/session.js';
import { scan } from '../../core/tradingview.js';
import { evaluate } from '../portfolio/calc.js';
import { evaluateAssets } from '../portfolio/assets.js';
import { itemsOf } from '../portfolio/rebalance.js';
import { today } from '../portfolio/trade.js';
import { sectorOf } from '../portfolio/sector.js';
import { tickerOf } from '../portfolio/perf-data.js';
import { listHtml, detailHtml, notFoundHtml, compareHtml, targetPlanHtml, sectorName } from './view.js';
import { myWeights, compare, targetsFrom, FOLLOW_N, FOLLOW_RATIO } from './compare.js';
import { pickTools } from './picks.js';

const BASE = 'data/gurus/';
/** 받은 지 이만큼 안 됐으면 다시 받지 않아요 (자료는 일주일에 한 번 바뀌어요) */
const KEEP_MS = 10 * 60 * 1000;

/** 받은 목록 { at, items } · 상세 (id → { at, data }) — 모듈 변수라 화면을 떠났다 와도 남아요 */
let index = null;
const details = new Map();
let listScroll = 0;
/** 내 종목 트레이딩뷰 섹터 (트레이딩뷰 이름 → { sector, type }) · 받는 상태 */
const mySectors = new Map();
let mySectorState = 'ok';
/** [상위 N종목 따라가기]용 종목 목록 도구 (시장 → pickTools 결과, 받는 중이면 Promise) */
const tools = new Map();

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

/* ---------- 내 포트폴리오 ---------- */

/** 내 보유 종목 원화 평가 (시세는 마지막으로 받은 값) → { rows, quoteTime } */
function myPortfolio() {
    const holdings = getHoldings();
    if (!holdings.length) return { rows: [], quoteTime: 0 };
    const quotes = getQuotes();
    const { rows } = evaluate(holdings, quotes, getFx());
    const quoteTime = Math.max(0, ...rows.map(r => r.q?.time ?? 0));
    return { rows, quoteTime };
}

/** 내 포트폴리오 비중 맞추기 범위 안 항목 (내 포트폴리오 화면의 rebalBase와 같은 계산) */
function rebalBase() {
    const fx = getFx();
    const quotes = getQuotes();
    const picks = getPicks().map(p => ({ p, q: quotes[quoteKey(p.kind, p.code)] ?? null }));
    return itemsOf(evaluate(getHoldings(), quotes, fx).rows, evaluateAssets(getAssets(), quotes, fx, today()).rows, getRebal().scope, fx, picks);
}

/** 내 종목 섹터 이름 (한글, 내 포트폴리오 [섹터별]과 같은 글자). 아직 모르면 null */
function mySectorLabel(item) {
    const h = item.h;
    const manual = typeof h.sector === 'string' && h.sector !== '';
    if (manual) return h.sector.startsWith('ETF') ? 'ETF' : h.sector;
    const tv = mySectors.get(tickerOf(h));
    if (tv === undefined) return mySectorState === 'error' ? '모름' : null;
    const r = sectorOf(h, tv);
    if (r.etf) return 'ETF';
    return tv?.sector ? r.label : '모름';
}

/** 내 종목 중 섹터를 아직 안 받은 것을 받아요 (받은 것은 기억, 화면을 다시 그리게 onDone) */
async function loadMySectors(rows, onDone) {
    const need = [...new Set(rows.filter(r => !(typeof r.h.sector === 'string' && r.h.sector)).map(r => tickerOf(r.h)))]
        .filter(t => !mySectors.has(t));
    if (!need.length || mySectorState === 'loading') return;   // 받는 중이면 끝난 뒤 다시 그릴 때 이어서
    mySectorState = 'loading';
    try {
        const got = await scan(need, ['sector', 'type'], 'global');
        for (const t of need) mySectors.set(t, got.get(t) ?? { sector: null, type: null });
        mySectorState = 'ok';
    } catch (err) {
        console.warn('[유명 포트폴리오] 내 종목 섹터:', err);
        mySectorState = 'error';
    }
    onDone();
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
    let state = { status: index ? 'ok' : 'loading', items: index?.items, overlap: null };
    const draw = () => { view.innerHTML = listHtml(state); };
    draw();
    const restore = listScroll;
    listScroll = 0;

    /** 곳마다 "나와 겹침" (같은 시장 기준). 내 종목이 없으면 안 해요 */
    const loadOverlap = async (items) => {
        const { rows } = myPortfolio();
        if (!rows.length) return;
        const overlap = {};
        await Promise.all(items.map(async (it) => {
            try {
                const d = await loadDetail(it.id);
                const mine = myWeights(rows, 'same', d.market);
                if (mine.items.length) overlap[it.id] = compare(mine, d).overlap;
            } catch (err) {
                console.warn('[유명 포트폴리오] 겹침:', it.id, err);
            }
        }));
        if (!view.isConnected || state.status !== 'ok') return;
        state = { ...state, overlap };
        draw();
    };

    const load = async (force = false) => {
        if (!isOnline() && !index) {
            state = { status: 'offline' };
            return draw();
        }
        try {
            state = { status: 'ok', items: await loadIndex(force), overlap: state.overlap };
        } catch (err) {
            console.warn('[유명 포트폴리오] 목록:', err);
            state = index ? { status: 'ok', items: index.items } : { status: 'error' };
        }
        if (!view.isConnected) return;
        draw();
        if (restore) requestAnimationFrame(() => window.scrollTo(0, restore));
        if (state.status === 'ok') loadOverlap(state.items);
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
    const saved = { ...(ctx.inputs ?? {}) };
    let all = false;
    let chart = saved.chart === 'pie' ? 'pie' : 'bar';
    let by = saved.by === 'sector' ? 'sector' : 'stock';
    let scope = saved.scope === 'all' ? 'all' : 'same';
    let tmode = ['trim', 'follow'].includes(saved.tmode) ? saved.tmode : 'common';
    let fn = FOLLOW_N.includes(saved.fn) ? saved.fn : 10;
    let fr = FOLLOW_RATIO.includes(saved.fr) ? saved.fr : 100;
    let data = null;
    view.innerHTML = '<div class="rp-page"><section class="card"><p class="rp-msg">불러오는 중…</p></section></div>';

    const compareCard = () => {
        const { rows, quoteTime } = myPortfolio();
        const mine = myWeights(rows, scope, data.market);
        const res = mine.items.length ? compare(mine, data, mySectorLabel, sectorName) : null;
        if (rows.length) loadMySectors(rows, () => { if (view.isConnected && data) draw(); });
        let planHtml = '';
        if (rows.length) {
            const t = tmode === 'follow' ? tools.get(data.market) : null;
            const loading = tmode === 'follow' && !(t && !(t instanceof Promise));
            if (loading && !t) {
                tools.set(data.market, pickTools(data.market)
                    .then(x => { tools.set(data.market, x); })
                    .catch(err => { console.warn('[유명 포트폴리오] 종목 목록:', err); tools.set(data.market, { canPick: () => false, pickOf: () => null }); })   // 못 받으면 가진 종목만으로
                    .finally(() => { if (view.isConnected && data) draw(); }));
            }
            const plan = loading ? null : targetsFrom(rebalBase(), data, tmode, { n: fn, ratio: fr, canPick: t?.canPick });
            planHtml = targetPlanHtml(plan, { name: data.name, mode: tmode, scopeAll: getRebal().scope === 'all', market: data.market, n: fn, ratio: fr, loading });
        }
        return compareHtml(res, { d: data, scope, hasHoldings: rows.length > 0, myCount: mine.items.length, quoteTime, sectorState: mySectorState, planHtml });
    };
    const draw = () => {
        view.innerHTML = detailHtml(data, { all, chart, by, compare: compareCard() });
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

    /** [비중 맞추기에 적용]: 확인 → 목표 저장 → 내 포트폴리오 비중 맞추기로 (이전 목표는 넘겨서 [되돌리기]) */
    const applyTargets = async () => {
        const base = rebalBase();
        const t = tmode === 'follow' ? tools.get(data?.market) : null;
        if (tmode === 'follow' && (!t || t instanceof Promise)) return;   // 종목 목록을 받는 중
        const plan = data && targetsFrom(base, data, tmode, { n: fn, ratio: fr, canPick: t?.canPick });
        if (!plan) return;
        const zero = plan.rows.filter(r => r.touched && r.target === 0).length;
        const yes = await askConfirm({
            title: '비중 맞추기 목표 바꾸기',
            message: `내 포트폴리오 비중 맞추기의 목표 %를 ${data.name} 비율로 바꿀까요?\n`
                + plan.rows.filter(r => r.touched).map(r => `· ${r.name}${r.isNew ? ' (새로)' : ''} ${r.target.toFixed(1)}%`).join('\n')
                + (plan.picks.length ? `\n새 종목 ${plan.picks.length}개는 0주 후보로 넣어 몇 주 살지 계산해요.` : '')
                + (zero ? `\n목표 0%인 ${zero}종목은 비중 맞추기에서 전량 매도로 계산돼요.` : '')
                + '\n지금 목표는 내 포트폴리오에서 [되돌리기]로 돌아갈 수 있어요.',
            ok: '적용',
        });
        if (!yes || !view.isConnected) return;
        const before = { ...getTargets() };
        const beforePicks = getPicks();
        const keys = new Set(base.items.map(it => it.key));
        // 지금 범위 밖 목표(다른 범위·뺀 종목)는 그대로 남겨요 (내 포트폴리오 [채우기] 버튼과 같아요)
        const rest = Object.fromEntries(Object.entries(before).filter(([k]) => !keys.has(k)));
        setPicks(plan.picks.map(k => t?.pickOf(k)).filter(Boolean));   // follow가 아니면 후보를 비워요
        setTargets({ ...rest, ...plan.targets });
        ctx.sendTo('portfolio', { rebalFrom: { name: data.name, before, beforePicks } });
    };

    view.addEventListener('click', async (e) => {
        if (e.target.closest('[data-fm-retry]')) return show();
        if (e.target.closest('[data-fm-apply]')) return applyTargets();
        const pick = e.target.closest('[data-fm-chart], [data-fm-by], [data-fm-scope], [data-fm-tmode], [data-fm-fn], [data-fm-fr]');
        if (pick && !pick.disabled) {
            if (pick.dataset.fmChart) chart = pick.dataset.fmChart;
            if (pick.dataset.fmBy) by = pick.dataset.fmBy;
            if (pick.dataset.fmScope) scope = pick.dataset.fmScope;
            if (pick.dataset.fmTmode) tmode = pick.dataset.fmTmode;
            if (pick.dataset.fmFn) fn = Number(pick.dataset.fmFn);
            if (pick.dataset.fmFr) fr = Number(pick.dataset.fmFr);
            Object.assign(saved, { chart, by, scope, tmode, fn, fr });
            ctx.saveInputs({ ...saved });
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
