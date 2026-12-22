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
 *   ★ 날짜별 종가(중계 서버 → 네이버, core/price-history.js에 저장)가 있는 종목은 기준점 대신 그날 실제 종가를 써요.
 *     휴장일은 그 전 거래일 종가. 이때는 앱을 안 연 날(실제 기록 사이 빈 날)도 채워요.
 *     점: 최근 1년은 거래일마다, 그보다 전은 주마다 마지막 거래일 (자산 추이 크기를 줄이려고)
 *   액면분할·병합: 분할 전 거래를 지금 주식 수로 바꿔서 계산해요 (수량 × 비율, 가격 ÷ 비율).
 *     날짜별 종가가 분할을 반영하지 않은 값이면 종가도 같은 비율로 바꿔요 (adjustSplits).
 *   미국 종목: 그날 유럽중앙은행 기준환율
 *   예금·적금: 가입일부터 그날 이자까지 정확히 / 펀드·금·코인 등: 담은 날부터 지금 값으로
 *   매매 기록이 없는 보유 종목: 담은 날부터 지금 수량·평단으로
 *
 * 같은 날 실제 기록(앱을 연 날)이 있으면 실제가 이겨요 (portfolio-store setEstHistory).
 * 기록 한 줄의 px: 'c' = 그날 들고 있던 종목을 모두 실제 종가로 계산 / 없으면 기준점 추정이 섞였어요.
 */
import { afterBuy, splitFactor, toNow } from './trade.js';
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
 * 분할·병합 전 기록은 지금 주식 수 기준으로 바꿔서 넣어요.
 * @returns {Map<string, { key, kind, code, name, exchange?, splits: Array, recs: Array }>}
 *   recs: 날짜순 { date, side, price, qty, fx?, after? } · splits: 날짜순 { date, ratio }
 */
export function stockEvents(trades, holdings) {
    const map = new Map();
    const get = (kind, code, name) => {
        const key = `${kind}:${code}`;
        if (!map.has(key)) map.set(key, { key, kind, code, name, splits: [], recs: [] });
        return map.get(key);
    };
    trades
        .filter(t => (t.side === 'buy' || t.side === 'sell' || t.side === 'split' || (t.side === 'edit' && t.after)) && /^\d{4}-\d{2}-\d{2}$/.test(t.date ?? '') && t.kind && t.code)
        .map((t, i) => ({ t, i }))
        .sort((a, b) => a.t.date.localeCompare(b.t.date) || (a.t.at ?? 0) - (b.t.at ?? 0) || a.i - b.i)
        .forEach(({ t }) => {
            const s = get(t.kind, t.code, t.name);
            if (t.side === 'split') {
                s.splits.push({ date: t.date, ratio: t.to / t.from });
                // 수량·평단을 직접 맞췄으면 적은 날부터 그 값으로 (분할 뒤 다른 분할이 또 있으면 그만큼 바꿔서)
                const day = t.at ? localIso(t.at) : t.date;
                if (t.fixed && t.after) s.recs.push({ date: day, side: 'edit', after: afterNow(t.after, splitFactor(trades, t.kind, t.code, day)) });
                else s.recs.push({ date: t.date, side: 'split' });
                return;
            }
            const f = splitFactor(trades, t.kind, t.code, t.date);
            s.recs.push({ ...toNow({ price: t.price, qty: t.qty }, f), date: t.date, side: t.side, fx: t.fx, after: t.after && afterNow(t.after, f) });
        });
    for (const s of map.values()) {
        s.splits.sort((a, b) => a.date.localeCompare(b.date));
        // 분할은 그날 첫 거래보다 먼저예요 (직접 맞춘 값은 적은 날로 옮겨서 다시 날짜순)
        s.recs = s.recs.map((r, i) => ({ r, i })).sort((a, b) => a.r.date.localeCompare(b.r.date) || (b.r.side === 'split') - (a.r.side === 'split') || a.i - b.i).map(x => x.r);
    }
    for (const h of holdings) {
        const s = get(h.kind, h.code, h.name);
        if (h.exchange) s.exchange = h.exchange;
        // 매매 기록이 하나도 없으면: 담은 날부터 지금 수량·평단으로 들고 있었다고 봐요
        if (!s.recs.some(r => r.side !== 'split') && h.addedAt) s.recs = [{ date: localIso(h.addedAt), side: 'edit', after: { qty: h.qty, avg: h.avg, buyFx: h.buyFx ?? null } }];
    }
    for (const [k, s] of map) if (!s.recs.some(r => r.side !== 'split')) map.delete(k);
    return map;
}

/** 고침·분할 기록의 바꾼 뒤 값을 지금 주식 수로 */
const afterNow = (a, f) => (f === 1 ? a : { ...a, qty: a.qty * f, avg: a.avg / f });

/**
 * 날짜별 종가를 지금 주식 수 기준으로 맞추기
 *   받은 종가가 분할을 이미 반영했으면(수정주가) 분할 앞뒤 가격이 이어지고, 아니면 비율만큼 뚝 끊겨요.
 *   앞뒤 가격 비가 1보다 분할 비율에 가까우면 분할 전 종가를 비율로 나눠요.
 * @param {Array<[string, number]>} rows - 날짜순
 * @param {Array<{ date, ratio }>} splits - 날짜순
 * @param {number} [priceNow] - 지금 가격 (분할한 날 뒤의 종가가 아직 없을 때)
 */
export function adjustSplits(rows, splits, priceNow = 0) {
    let out = rows;
    for (const { date, ratio } of [...splits].reverse()) {
        const i = out.findIndex(r => r[0] >= date);
        const cut = i < 0 ? out.length : i;
        const after = i < 0 ? priceNow : out[i][1];
        if (!cut || !(after > 0) || ratio === 1) continue;
        const gap = Math.log(out[cut - 1][1] / after);
        if (Math.abs(gap - Math.log(ratio)) < Math.abs(gap)) out = out.map((r, k) => (k < cut ? [r[0], r[1] / ratio] : r));
    }
    return out;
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

/** 날짜별 종가에서 그날(휴장일이면 그 전 거래일) 종가 */
export function closeOn(rows, d) {
    let lo = 0, hi = rows.length - 1, found = -1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (rows[mid][0] <= d) { found = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return found >= 0 ? rows[found][1] : rows[0]?.[1] ?? null;
}

/** 주 번호 (월요일 시작): 같은 주끼리 묶으려고 */
const weekOf = (d) => Math.floor((ms(d) / 864e5 + 3) / 7);

/**
 * 추정 기록 만들기
 * @param {{ stocks: Map, assets: Array, perf: Map<string, object>, fxRows: Array|null, quotes: object, fxNow: number, today: string, before: string, daily?: Map<string, Array> }} o
 *   perf: 종목 키('kr:005930') → { close, 'Perf.W', ... } · before: 이 날 전까지만 (날짜별 종가가 있으면 오늘, 없으면 첫 실제 기록 날)
 *   daily: 종목 키 → 날짜별 종가 [['2021-01-04', 83000], ...]
 * @returns {{ entries: Array, from: string|null, cut: boolean, noPrice: string[] }} (실제 종가로 채운 날 수는 부르는 쪽이 px: 'c'로 세요)
 *   cut: 5년보다 앞선 기록이 있어서 5년 전부터 채웠어요 · noPrice: 가격을 못 구한 종목 이름 (빼고 계산)
 */
export function backfillHistory({ stocks, assets, perf, fxRows, quotes, fxNow, today, before, daily = new Map() }) {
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
        const raw = daily.get(s.key);
        const rows = raw && s.splits.length ? adjustSplits(raw, s.splits, quotes[s.key]?.price ?? perf.get(s.key)?.close) : raw;
        const knots = rows?.length ? null : knotsOf(s, perf.get(s.key), today);
        if (!rows?.length && !knots.length) { res.noPrice.push(s.name); continue; }
        items.push({ s, rows, knots, us: s.kind === 'us', h: { kind: s.kind, qty: 0, avg: 0, buyFx: null }, next: 0 });
    }
    const anyEst = items.some(it => !it.rows);

    // 점을 찍을 날: 기준점(추정 종목이 있을 때), 거래한 날과 그 전날 (매입금액이 계단처럼 바뀌게), 자산이 들어온 날과 그 전날
    const days = new Set(anyEst ? anchors.map(a => a[1]) : []);
    for (const it of items) for (const r of it.s.recs) { days.add(r.date); days.add(addDays(r.date, -1)); }
    for (const a of assets) { const d = assetStart(a); if (d) { days.add(d); days.add(addDays(d, -1)); } }
    days.add(from);
    // 날짜별 종가가 있으면 거래일마다 (1년보다 전은 주마다 마지막 거래일)
    const yearAgo = addDays(today, -366);
    const trading = [...new Set(items.filter(it => it.rows).flatMap(it => it.rows.map(r => r[0])))].filter(d => d >= from && d < before).sort();
    trading.forEach((d, i) => {
        if (d >= yearAgo || i === trading.length - 1 || weekOf(trading[i + 1]) !== weekOf(d)) days.add(d);
    });
    const dates = [...days].filter(d => d >= from && d < before).sort();
    const fxAt = (d) => (fxRows?.length ? rateOn(fxRows, d) : fxNow) || fxNow;

    for (const d of dates) {
        const fx = fxAt(d);
        let kr = 0, us = 0, cost = 0, mixed = false;
        for (const it of items) {
            // 그날까지의 매매 기록을 이어서 적용
            while (it.next < it.s.recs.length && it.s.recs[it.next].date <= d) {
                const r = it.s.recs[it.next++];
                const h = it.h;
                if (r.side === 'buy') Object.assign(h, afterBuy(h, { price: r.price, qty: r.qty, fx: r.fx }, fxAt(r.date)));
                else if (r.side === 'sell') {
                    h.qty = Math.round((h.qty - Math.min(r.qty, h.qty)) * 1e8) / 1e8;
                    if (!(h.qty > 0)) Object.assign(h, { qty: 0, avg: 0, buyFx: null });
                } else if (r.side === 'split') {
                    if (h.kind === 'kr') h.qty = Math.floor(h.qty + 1e-6);   // 국내는 1주 미만을 돈으로 받아요
                } else Object.assign(h, { qty: r.after.qty, avg: r.after.avg, buyFx: r.after.buyFx ?? null });
            }
            const h = it.h;
            if (!(h.qty > 0)) continue;
            if (!it.rows) mixed = true;
            const p = it.rows ? closeOn(it.rows, d) : priceAt(it.knots, d);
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
        if (!mixed) e.px = 'c';
        res.entries.push(e);
    }
    // 아무것도 없던 앞쪽 날은 빼요
    while (res.entries.length && !res.entries[0].v && !res.entries[0].c) res.entries.shift();
    return res;
}
