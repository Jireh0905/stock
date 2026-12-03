/**
 * portfolio/backfill.js — 거래 내역으로 자산 추이 과거 채우기 (순수 계산)
 *
 * 앱을 쓰기 전 날의 평가금액은 이 기기에 기록이 없어요. 그래서 매매 기록으로 "그날 들고 있던 수량"을 되살리고,
 * 그날 가격은 아래처럼 어림해서 "그때 포트폴리오에 담았던 것처럼" 추정 기록(est: true)을 만들어요.
 *
 *   수량·매입금액: 매매 기록을 날짜순으로 이어서 계산 (이동평균법, trade.js afterBuy와 같은 식) → 정확
 *   가격 (기준점): 1주·1달·3달·6달 전, 올해 초(작년 마지막 날), 1년·5년 전
 *                  그때 가격 = 지금 가격 ÷ (1 + 그 기간 수익률)  — 트레이딩뷰 기간 수익률 (배당 빼고)
 *                  거래한 날은 그 종목의 실제 거래 가격
 *   기준점 사이: 비율로 이어요 (로그 보간) — 그 사이 오르내림은 안 보여요
 *   미국 종목: 그날 유럽중앙은행 기준환율
 *   예금·적금: 가입일부터 그날 이자까지 정확히 / 펀드·금·코인 등: 담은 날부터 지금 값으로
 *   매매 기록이 없는 보유 종목: 담은 날부터 지금 수량·평단으로
 *
 * 추정 기록은 실제 기록(앱을 연 날)보다 앞선 날만 만들어요. 같은 날 실제 기록이 있으면 실제가 이겨요.
 */
import { afterBuy } from './trade.js';
import { evalAsset } from './assets.js';
import { rateOn } from './history.js';

/** 트레이딩뷰에서 받을 칸 */
export const BACK_COLS = ['close', 'Perf.W', 'Perf.1M', 'Perf.3M', 'Perf.6M', 'Perf.YTD', 'Perf.Y', 'Perf.5Y'];

/* ---------- 날짜 (문자열 'YYYY-MM-DD', UTC로 계산해서 시간대와 상관없게) ---------- */

const ms = (s) => Date.parse(`${s}T00:00:00Z`);
const isoOf = (t) => new Date(t).toISOString().slice(0, 10);
export const addDays = (s, n) => isoOf(ms(s) + n * 864e5);
function addMonths(s, n) {
    const [y, m, d] = s.split('-').map(Number);
    const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
    return isoOf(Date.UTC(y, m - 1 + n, Math.min(d, last)));
}
/** 내 기기 시간으로 그날 날짜 */
const localIso = (t) => {
    const d = new Date(t);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** 가격 기준점: [트레이딩뷰 칸, 그 날짜] */
export function anchorDates(today) {
    return [
        ['Perf.W', addDays(today, -7)],
        ['Perf.1M', addMonths(today, -1)],
        ['Perf.3M', addMonths(today, -3)],
        ['Perf.6M', addMonths(today, -6)],
        ['Perf.YTD', `${+today.slice(0, 4) - 1}-12-31`],
        ['Perf.Y', addMonths(today, -12)],
        ['Perf.5Y', addMonths(today, -60)],
    ];
}

/**
 * 종목마다 매매 기록 묶기 (매도까지 다 한 종목도 넣어요)
 * @returns {Map<string, { key, kind, code, name, exchange?, recs: Array }>} recs: 날짜순 { date, side, price, qty, fx?, after? }
 */
export function stockEvents(trades, holdings) {
    const map = new Map();
    const get = (kind, code, name) => {
        const key = `${kind}:${code}`;
        if (!map.has(key)) map.set(key, { key, kind, code, name, recs: [] });
        return map.get(key);
    };
    trades
        .filter(t => (t.side === 'buy' || t.side === 'sell' || (t.side === 'edit' && t.after)) && /^\d{4}-\d{2}-\d{2}$/.test(t.date ?? '') && t.kind && t.code)
        .map((t, i) => ({ t, i }))
        .sort((a, b) => a.t.date.localeCompare(b.t.date) || (a.t.at ?? 0) - (b.t.at ?? 0) || a.i - b.i)
        .forEach(({ t }) => get(t.kind, t.code, t.name).recs.push({ date: t.date, side: t.side, price: t.price, qty: t.qty, fx: t.fx, after: t.after }));
    for (const h of holdings) {
        const s = get(h.kind, h.code, h.name);
        if (h.exchange) s.exchange = h.exchange;
        // 매매 기록이 하나도 없으면: 담은 날부터 지금 수량·평단으로 들고 있었다고 봐요
        if (!s.recs.length && h.addedAt) s.recs.push({ date: localIso(h.addedAt), side: 'edit', after: { qty: h.qty, avg: h.avg, buyFx: h.buyFx ?? null } });
    }
    for (const [k, s] of map) if (!s.recs.length) map.delete(k);
    return map;
}

/** 자산이 들어오기 시작한 날 (예금·적금은 가입일, 나머지는 담은 날) */
const assetStart = (a) => (a.type === 'deposit' || a.type === 'saving' ? a.start : a.addedAt ? localIso(a.addedAt) : null);

/** 가장 앞선 날 (매매 기록·자산) */
export function earliestOf(stocks, assets) {
    const ds = [...[...stocks.values()].map(s => s.recs[0].date), ...assets.map(assetStart)].filter(Boolean);
    return ds.length ? ds.reduce((a, b) => (a < b ? a : b)) : null;
}

/** 종목 가격 기준점 [{ d, p, trade }] (날짜순) */
function knotsOf(s, row, today) {
    const m = new Map();
    if (row?.close > 0) {
        m.set(today, { d: today, p: row.close });
        for (const [col, d] of anchorDates(today)) {
            const pf = row[col];
            if (typeof pf === 'number' && pf > -100) m.set(d, { d, p: row.close / (1 + pf / 100) });
        }
    }
    for (const r of s.recs) if ((r.side === 'buy' || r.side === 'sell') && r.price > 0) m.set(r.date, { d: r.date, p: r.price, trade: true });
    return [...m.values()].sort((a, b) => a.d.localeCompare(b.d));
}

/** 날짜 d의 가격: 기준점 사이는 비율로 이어요 (앞뒤 밖은 가장 가까운 기준점) */
export function priceAt(knots, d) {
    if (!knots.length) return null;
    if (d <= knots[0].d) return knots[0].p;
    for (let i = 1; i < knots.length; i++) {
        const b = knots[i];
        if (d > b.d) continue;
        const a = knots[i - 1];
        const f = (ms(d) - ms(a.d)) / (ms(b.d) - ms(a.d));
        return Math.exp(Math.log(a.p) + (Math.log(b.p) - Math.log(a.p)) * f);
    }
    return knots.at(-1).p;
}

/**
 * 추정 기록 만들기
 * @param {{ stocks: Map, assets: Array, perf: Map<string, object>, fxRows: Array|null, quotes: object, fxNow: number, today: string, before: string }} o
 *   perf: 종목 키('kr:005930') → { close, 'Perf.W', ... } · before: 이 날 전까지만 (첫 실제 기록 날 또는 오늘)
 * @returns {{ entries: Array, from: string|null, cut: boolean, noPrice: string[] }}
 *   cut: 5년보다 앞선 기록이 있어서 5년 전부터 채웠어요 · noPrice: 가격을 못 구한 종목 이름 (빼고 계산)
 */
export function backfillHistory({ stocks, assets, perf, fxRows, quotes, fxNow, today, before }) {
    const res = { entries: [], from: null, cut: false, noPrice: [] };
    let from = earliestOf(stocks, assets);
    if (!from) return res;
    const anchors = anchorDates(today);
    const far = anchors.at(-1)[1];
    if (stocks.size && from < far) { from = far; res.cut = true; }
    res.from = from;
    if (from >= before) return res;

    const items = [];
    for (const s of stocks.values()) {
        const knots = knotsOf(s, perf.get(s.key), today);
        if (!knots.length) { res.noPrice.push(s.name); continue; }
        items.push({ s, knots, us: s.kind === 'us', h: { kind: s.kind, qty: 0, avg: 0, buyFx: null }, next: 0 });
    }

    // 점을 찍을 날: 기준점, 거래한 날과 그 전날 (매입금액이 계단처럼 바뀌게), 자산이 들어온 날과 그 전날
    const days = new Set(anchors.map(a => a[1]));
    for (const it of items) for (const r of it.s.recs) { days.add(r.date); days.add(addDays(r.date, -1)); }
    for (const a of assets) { const d = assetStart(a); if (d) { days.add(d); days.add(addDays(d, -1)); } }
    days.add(from);
    const dates = [...days].filter(d => d >= from && d < before).sort();
    const fxAt = (d) => (fxRows?.length ? rateOn(fxRows, d) : fxNow) || fxNow;

    for (const d of dates) {
        const fx = fxAt(d);
        let kr = 0, us = 0, cost = 0;
        for (const it of items) {
            // 그날까지의 매매 기록을 이어서 적용
            while (it.next < it.s.recs.length && it.s.recs[it.next].date <= d) {
                const r = it.s.recs[it.next++];
                const h = it.h;
                if (r.side === 'buy') Object.assign(h, afterBuy(h, { price: r.price, qty: r.qty, fx: r.fx }, fxAt(r.date)));
                else if (r.side === 'sell') {
                    h.qty = Math.round((h.qty - Math.min(r.qty, h.qty)) * 1e8) / 1e8;
                    if (!(h.qty > 0)) Object.assign(h, { qty: 0, avg: 0, buyFx: null });
                } else Object.assign(h, { qty: r.after.qty, avg: r.after.avg, buyFx: r.after.buyFx ?? null });
            }
            const h = it.h;
            if (!(h.qty > 0)) continue;
            const p = priceAt(it.knots, d);
            if (it.us) {
                us += p * h.qty * fx;
                cost += h.avg * h.qty * (h.buyFx > 0 ? h.buyFx : fx);
            } else {
                kr += p * h.qty;
                cost += h.avg * h.qty;
            }
        }
        let ov = 0, oc = 0, hasO = false;
        for (const a of assets) {
            const st = assetStart(a);
            if (!st || d < st) continue;
            const r = evalAsset(a, quotes, fx, d);
            ov += r.valueKrw; oc += r.costKrw; hasO = true;
        }
        const e = { d, v: Math.round(kr + us + ov), c: Math.round(cost + oc), kr: Math.round(kr), us: Math.round(us), fx, est: true };
        if (hasO) e.o = Math.round(ov);
        res.entries.push(e);
    }
    // 아무것도 없던 앞쪽 날은 빼요
    while (res.entries.length && !res.entries[0].v && !res.entries[0].c) res.entries.shift();
    return res;
}
