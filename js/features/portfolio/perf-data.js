/**
 * portfolio/perf-data.js — 가정 성과에 쓰는 자료 받기
 *
 *   기간 수익률: 트레이딩뷰 scanner 'global' 한 번에 (국내 'KRX:005930', 미국 'NASDAQ:AAPL', 코스피 'KRX:KOSPI', S&P500 'SP:SPX')
 *                %라서 통화와 상관없어요. 종목 정보의 "기간별 수익률"과 같은 칸이에요.
 *   환율: 유럽중앙은행(Frankfurter) 달러-원 1년 치 (미국 종목의 그때 환율)
 *   배당: 같은 요청에 배당 칸(최근 12개월 배당 수익률·지급 주기·지급일)도 같이 받아요 → 예상 배당 (dividend.js)
 * 둘 다 키 없이 브라우저에서 받을 수 있어요 (CORS 허용). 10분 동안 기억해요.
 */
import { scan } from '../../core/tradingview.js';
import { netFetch } from '../../core/network.js';
import { PERIODS } from './history.js';
import { DIV_COLS } from './dividend.js';
import { BACK_COLS } from './backfill.js';

const MAX_AGE = 10 * 60 * 1000;
export const BENCH = [['KRX:KOSPI', '코스피'], ['SP:SPX', 'S&P500']];

/** 보유 종목 → 트레이딩뷰 이름 */
export const tickerOf = (h) => (h.kind === 'us' ? `${h.exchange}:${h.code}` : `KRX:${h.code}`);

/**
 * 받은 것 { key, time, status: 'loading' | 'ok' | 'error', perf: Map, fxRows, error, refreshing? } (모듈 변수라 화면을 떠났다 와도 남아요)
 * refreshing: 10분이 지나 새로 받는 중 (그동안은 옛 값을 그대로 보여줘요)
 */
let cache = null;

/** 지금 기억한 것 (이 종목 묶음 것만) */
export const perfFor = (key) => (cache?.key === key ? cache : null);

/** 1년 + 여유 일주일 치 달러-원 환율 [['2025-11-24', 1460.1], ...] (from을 주면 그날부터) */
async function loadFxRows(from = new Date(Date.now() - 380 * 86400000).toISOString().slice(0, 10)) {
    const res = await netFetch(`https://api.frankfurter.dev/v1/${from}..?base=USD&symbols=KRW`);
    if (!res.ok) throw new Error(`환율 응답 ${res.status}`);
    const json = await res.json();
    const rows = Object.entries(json?.rates ?? {}).map(([d, r]) => [d, r?.KRW]).filter(([, r]) => r > 0).sort((a, b) => a[0].localeCompare(b[0]));
    if (rows.length < 2) throw new Error('환율 값이 모자라요');
    return rows;
}

/**
 * 기간 수익률과 환율 받기 (같은 묶음은 10분 동안 다시 받지 않아요)
 * @param {string[]} tickers - 보유 종목 트레이딩뷰 이름
 * @param {() => void} onDone - 받았거나 실패했을 때 (다시 그리기)
 */
export async function loadPerf(tickers, onDone, force = false) {
    const key = [...new Set(tickers)].sort().join(',');
    if (!key) return;
    if (!force && cache?.key === key && (cache.status === 'loading' || cache.refreshing || (cache.status === 'ok' && Date.now() - cache.time < MAX_AGE))) return;
    // 같은 묶음의 10분 지난 자료: 받는 동안 옛 값을 그대로 두고(status 'ok'), 실패해도 옛 값을 써요
    const refresh = !force && cache?.key === key && cache.status === 'ok';
    cache = refresh ? { ...cache, refreshing: true } : { ...(cache?.key === key ? cache : {}), key, status: 'loading' };
    // 기간 수익률 + 배당 + 섹터(비중 도넛 [섹터별])를 한 번에 (요청 수는 그대로)
    const cols = [...new Set([...PERIODS.map(p => p[2]), ...DIV_COLS, 'sector', 'type'])];
    const [perfRes, fxRes] = await Promise.allSettled([
        scan([...key.split(','), ...BENCH.map(b => b[0])], cols, 'global'),
        loadFxRows(),
    ]);
    if (cache.key !== key) return;   // 기다리는 동안 종목이 바뀌었으면 버려요
    if (perfRes.status === 'fulfilled') {
        cache = { key, status: 'ok', time: Date.now(), perf: perfRes.value, fxRows: fxRes.status === 'fulfilled' ? fxRes.value : null };
        if (fxRes.status === 'rejected') console.warn('[포트폴리오] 가정 성과 환율:', fxRes.reason);
    } else if (refresh) {
        cache = { ...cache, refreshing: false, time: Date.now() };   // 옛 값 그대로, 10분 뒤에 다시
        console.warn('[포트폴리오] 가정 성과 (새로 받기):', perfRes.reason);
    } else {
        cache = { ...cache, status: 'error', error: perfRes.reason?.message ?? '받지 못했어요' };
        console.warn('[포트폴리오] 가정 성과:', perfRes.reason);
    }
    onDone();
}

/**
 * 과거 채우기 자료: 매매 기록에 나온 모든 종목(다 판 종목 포함)의 기간 수익률 + 그날부터 환율
 *   미국 종목은 매매 기록에 거래소가 없어서, 보유 중이 아니면 NASDAQ·NYSE·AMEX를 다 물어보고 값이 온 쪽을 써요.
 * @param {Array<{ key, kind, code, exchange? }>} stocks - backfill.stockEvents 값
 * @param {string} from - 가장 앞선 날 (미국 종목이 있으면 그날부터 환율을 받아요)
 * @returns {Promise<{ perf: Map<string, object>, fxRows: Array | null }>} perf: 종목 키 → 칸 값
 */
export async function loadBackfill(stocks, from) {
    const ask = stocks.map(s => [s, s.kind === 'kr' ? [`KRX:${s.code}`] : s.exchange ? [`${s.exchange}:${s.code}`] : ['NASDAQ', 'NYSE', 'AMEX'].map(x => `${x}:${s.code}`)]);
    const tickers = [...new Set(ask.flatMap(a => a[1]))];
    const hasUs = stocks.some(s => s.kind === 'us');
    const fxFrom = new Date(Date.parse(`${from}T00:00:00Z`) - 10 * 86400000).toISOString().slice(0, 10);
    const [scanRes, fxRes] = await Promise.allSettled([
        tickers.length ? scan(tickers, BACK_COLS, 'global') : Promise.resolve(new Map()),
        hasUs ? loadFxRows(fxFrom) : Promise.resolve(null),
    ]);
    if (scanRes.status === 'rejected') throw scanRes.reason;
    if (fxRes.status === 'rejected') throw new Error(`환율을 받지 못했어요 (${fxRes.reason?.message ?? ''})`);
    const perf = new Map();
    for (const [s, ts] of ask) {
        const row = ts.map(t => scanRes.value.get(t)).find(r => r?.close > 0);
        if (row) perf.set(s.key, row);
    }
    return { perf, fxRows: fxRes.value };
}
