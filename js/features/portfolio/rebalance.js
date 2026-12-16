/**
 * portfolio/rebalance.js — 비중 맞추기 (리밸런싱) 계산 (화면과 떨어진 순수 계산)
 *
 * 종목마다 목표 %를 정해 두면, 그 비율로 맞추려면 무엇을 몇 주(얼마) 팔고 사야 하는지 계산해요.
 * 금액은 모두 원화예요 (미국 종목은 현재가 × 기준 환율).
 *
 * 범위: 주식만(처음 값) / 주식 + 주식 외 자산. 예금·적금은 만기 전에 뺄 수 없어서 늘 범위 밖이에요.
 * 사려는 종목(후보, store.getPicks): 아직 안 가진 종목을 0주·지금 0%로 넣어요 → 목표 %만큼 "몇 주 사기" (유명 포트폴리오 [상위 N종목 따라가기]).
 *   시세를 못 받은 후보는 다른 종목처럼 "그대로"(noquote). 후보는 팔 게 없어서 매도 계산(costsOf)에는 안 들어가요.
 *       주식 외 자산은 몇 주가 아니라 "얼마 더 넣기·빼기"(금액 줄)로 보여줘요.
 * 목표: 범위 안 모든 항목에 목표를 넣고 합계가 100%여야 계산해요. 빈 칸을 0%로 보지 않아요 (0%는 "전량 매도"라서 직접 넣어야 해요).
 *
 * [사고팔기]
 *   총액 T = 지금 평가금액 합 + 추가 입금
 *   목표금액 = T × 목표 %,  차이 = 목표금액 − 지금 금액,  수량 = 차이 ÷ (현재가 × 환율)
 *   국내는 정수로 반올림, 미국은 정수(처음 값) 또는 소수 넷째 자리. 목표 0%는 허용 범위와 상관없이 전량 매도.
 *   허용 범위: |지금 금액 ÷ T − 목표 %|가 허용 범위(%p) 안이면 "그대로" (자잘한 매매를 막아요)
 *   시세를 못 받은 항목은 "그대로" (평단으로 평가된 값이라 사고팔 수량을 믿을 수 없어요)
 *   그대로 둔 항목과 반올림 때문에 생기는 차액은 "남는 돈 / 모자란 돈"으로 보여줘요.
 * [추가 입금만] (팔지 않아요 → 세금이 생기지 않아요)
 *   목표보다 넘치는 항목은 그대로 두고, 모자란 항목끼리 목표 비율대로 입금액을 나눠요.
 *   나눈 뒤에도 넘치는 항목이 생기면 빼고 다시 나눠요 (물 채우기). 허용 범위는 쓰지 않아요 (입금은 모두 쓰려고).
 *   국내·미국 정수 주는 내림으로 사고, 남은 돈으로 목표에서 가장 먼 종목을 한 주씩 더 사요.
 *   팔지 않고 모두 목표에 닿으려면 얼마를 넣어야 하는지(need)도 계산해요.
 * 수수료·세금: 팔 종목은 "지금 팔면?"과 같은 sell.js simulateSell(수수료·거래세·과세 ETF·해외 양도세 증가분),
 *   살 종목은 매수금액 × 수수료율 (costsOf).
 */
import { simulateSell } from './sell.js';

/** 목표 합계를 100%로 볼 오차 (%p) */
export const SUM_EPS = 0.05;
/** 늘 범위 밖인 주식 외 자산 (만기 전에 뺄 수 없어요) */
export const FIXED_TYPES = ['deposit', 'saving'];

/** 소수 계산 오차 정리 */
const tidy = (n, d = 8) => Math.round(n * 10 ** d) / 10 ** d;
const sum = (list, f) => list.reduce((n, x) => n + f(x), 0);
const has = (targets, key) => Number.isFinite(targets?.[key]);

/** 목표 저장 이름: 종목은 'kr:005930'·'us:SCHD' (빼고 다시 담아도 같아요), 주식 외 자산은 'asset:<id>' */
export const stockKey = (h) => `${h.kind}:${h.code}`;
export const assetKey = (a) => `asset:${a.id}`;

/**
 * 범위 안 항목 목록
 * @param {Array} rows - calc.evaluate().rows
 * @param {Array} assetRows - assets.evaluateAssets().rows
 * @param {'stock' | 'all'} scope
 * @param {number} fx - 기준 환율
 * @param {Array<{ p: object, q: object | null }>} [picks] - 사려는 종목(후보)과 그 시세 (store.getPicks, store.getQuotes)
 * @returns {{ items: Array, fixed: Array, total: number }} fixed = 범위 밖으로 뺀 예금·적금 (scope 'all'일 때)
 */
export function itemsOf(rows, assetRows, scope, fx, picks = []) {
    const items = rows.map(r => ({
        key: stockKey(r.h), name: r.h.name, kind: r.h.kind, value: r.valueKrw,
        unit: r.price * (r.us ? fx : 1), qty: r.h.qty, noQuote: r.noQuote, r,
    }));
    const held = new Set(items.map(it => it.key));
    for (const { p, q } of picks) {
        const key = stockKey(p);
        if (held.has(key)) continue;
        const price = q?.price > 0 ? q.price : 0;
        items.push({ key, name: p.name, kind: p.kind, value: 0, unit: price * (p.kind === 'us' ? fx : 1), qty: 0, noQuote: !price, r: null, pick: p });
    }
    const fixed = [];
    if (scope === 'all') {
        for (const ar of assetRows) {
            if (FIXED_TYPES.includes(ar.a.type)) { fixed.push(ar); continue; }
            items.push({ key: assetKey(ar.a), name: ar.a.name, kind: 'asset', value: ar.valueKrw, unit: null, qty: null, noQuote: ar.noQuote, ar });
        }
    }
    const total = sum(items, it => it.value);
    items.forEach(it => { it.curPct = total ? (it.value / total) * 100 : 0; });
    return { items, fixed, total };
}

/**
 * 목표 검사: 범위 안 모든 항목에 목표가 있고 합계가 100%인지
 * @returns {{ ok: boolean, missing: Array, sum: number }}
 */
export function checkTargets(items, targets) {
    const missing = items.filter(it => !has(targets, it.key));
    const total = tidy(sum(items, it => (has(targets, it.key) ? targets[it.key] : 0)), 6);
    return { ok: items.length > 0 && !missing.length && Math.abs(total - 100) <= SUM_EPS, missing, sum: total };
}

/** 정수 주로 사는지 (국내는 늘, 미국은 [소수점]을 켜지 않았으면) */
const intOf = (it, usFrac) => it.kind === 'kr' || (it.kind === 'us' && !usFrac);
/** 소수 넷째 자리 (미국 소수점) */
const q4 = (n) => Math.round(n * 1e4) / 1e4;
const floor4 = (n) => Math.floor(n * 1e4 + 1e-6) / 1e4;

/**
 * 비중 맞추기 계산
 * @param {{ items: Array, total: number }} base - itemsOf 결과
 * @param {Record<string, number>} targets - 목표 %
 * @param {{ mode: 'trade' | 'cash', cash?: number, tolerance?: number, usFrac?: boolean }} opt
 * @returns {object} ok가 false면 reason: 'empty' | 'targets' | 'cash' (check에 검사 결과)
 */
export function rebalance(base, targets, opt) {
    const { items, total: V } = base;
    const check = checkTargets(items, targets);
    if (!items.length) return { ok: false, reason: 'empty', check };
    if (!check.ok) return { ok: false, reason: 'targets', check };
    const C = opt.cash > 0 ? opt.cash : 0;
    if (opt.mode === 'cash' && !(C > 0)) return { ok: false, reason: 'cash', check };
    const T = V + C;
    const lines = items.map(it => ({
        ...it, target: targets[it.key], drift: it.curPct - targets[it.key],
        own: it.qty, hold: null, qty: 0, amount: 0, after: it.value,
    }));

    if (opt.mode === 'cash') cashFill(lines, T, C, !!opt.usFrac);
    else tradeTo(lines, T, opt.tolerance > 0 ? opt.tolerance : 0, !!opt.usFrac);

    lines.forEach(l => {
        l.amount = Math.round(l.amount);
        l.after = l.value + l.amount;
        if (!l.hold && l.amount === 0) l.hold = Math.abs((l.target / 100) * T - l.value) < 0.5 ? 'same' : 'small';   // 이미 목표대로 / 1주가 안 되는 차이
    });
    const sellAmt = -sum(lines.filter(l => l.amount < 0), l => l.amount);
    const buyAmt = sum(lines.filter(l => l.amount > 0), l => l.amount);
    const afterTotal = sum(lines, l => l.after);
    lines.forEach(l => {
        l.afterPct = afterTotal ? (l.after / afterTotal) * 100 : 0;
        l.afterDrift = l.afterPct - l.target;
    });
    return {
        ok: true, mode: opt.mode, check, lines,
        total: V, cash: C, grand: T, sellAmt, buyAmt,
        left: C + sellAmt - buyAmt,          // 남는 돈 (+) / 모자란 돈 (−), 수수료·세금 전
        afterTotal,
        need: opt.mode === 'cash' ? needToTarget(lines, V, C) : 0,
        zeroStuck: opt.mode === 'cash' ? lines.filter(l => l.target === 0 && l.value > 0).length : 0,
    };
}

/** [사고팔기]: 모든 항목을 목표금액 쪽으로 */
function tradeTo(lines, T, tol, usFrac) {
    for (const l of lines) {
        if (l.noQuote) { l.hold = 'noquote'; continue; }
        // 목표 0% = 전량 매도: 허용 범위보다 먼저 봐요 (비중 0.8%에 허용 1%p여도 "그대로"가 아니라 다 팔아요)
        if (l.target === 0) {
            if (l.kind === 'asset') l.amount = -l.value;
            else { l.qty = -l.own; l.amount = l.qty * l.unit; }
            continue;
        }
        if (tol > 0 && Math.abs((l.value / T) * 100 - l.target) <= tol + 1e-9) { l.hold = 'tol'; continue; }
        const diff = (l.target / 100) * T - l.value;
        if (l.kind === 'asset') { l.amount = diff; continue; }
        const raw = diff / l.unit;
        let q = intOf(l, usFrac) ? Math.round(raw) : q4(raw);
        if (q < 0) q = Math.max(q, -l.own);
        l.qty = tidy(q);
        l.amount = l.qty * l.unit;
    }
    lines.forEach(l => { if (l.kind === 'asset') l.qty = null; });
}

/** [추가 입금만]: 넘치는 항목은 두고 모자란 항목끼리 목표 비율로 (물 채우기) */
function cashFill(lines, T, C, usFrac) {
    lines.forEach(l => { if (l.noQuote) l.hold = 'noquote'; });
    let S = lines.filter(l => !l.hold);
    let k = 0;
    for (let guard = 0; guard < lines.length + 1; guard++) {
        const sumT = sum(S, l => l.target);
        if (sumT <= 0) { k = 0; break; }
        k = Math.min((sum(S, l => l.value) + C) / sumT, T / 100);   // 목표금액 = 목표 % × k (목표보다 더 넣지는 않아요)
        const over = S.filter(l => l.target * k < l.value - 1e-6);
        if (!over.length) break;
        over.forEach(l => { l.hold = 'over'; });
        S = S.filter(l => !l.hold);
    }
    let left = C;
    for (const l of S) {
        const diff = Math.max(0, l.target * k - l.value);
        if (l.kind === 'asset') { l.amount = Math.floor(diff); l.qty = null; left -= l.amount; continue; }
        const raw = diff / l.unit;
        l.qty = tidy(intOf(l, usFrac) ? Math.floor(raw + 1e-9) : floor4(raw));
        l.amount = l.qty * l.unit;
        left -= l.amount;
    }
    // 정수 주 내림으로 남은 돈: 목표에서 가장 먼(모자란 금액이 큰) 종목을 한 주씩 더 사요 (반 주 이상 모자랄 때만)
    for (let guard = 0; guard < 10000; guard++) {
        const pick = S.filter(l => l.kind !== 'asset' && intOf(l, usFrac) && l.unit <= left + 1e-6)
            .map(l => ({ l, gap: (l.target / 100) * T - (l.value + l.amount) }))
            .filter(x => x.gap >= x.l.unit / 2)
            .sort((a, b) => b.gap - a.gap)[0];
        if (!pick) break;
        pick.l.qty = tidy(pick.l.qty + 1);
        pick.l.amount = pick.l.qty * pick.l.unit;
        left -= pick.l.unit;
    }
    lines.forEach(l => { if (l.kind === 'asset') l.qty = null; });
}

/**
 * 팔지 않고 모든 항목이 목표에 닿으려면 더 넣어야 하는 돈 (지금 입금 뺀 나머지, 0이면 충분)
 * 목표 0%인데 가진 항목은 입금으로는 맞출 수 없어서 빼고 계산해요 (zeroStuck).
 */
function needToTarget(lines, V, C) {
    const live = lines.filter(l => !l.noQuote && l.target > 0);
    if (!live.length) return 0;
    const Tstar = Math.max(...live.map(l => (l.value * 100) / l.target));
    return Math.max(0, Math.round(Tstar - V - C));
}

/**
 * 수수료·세금 어림
 * @param {object} res - rebalance 결과 (ok)
 * @param {object} s - 설정 (getSettings, realizedUs는 매매 기록 몫까지 더한 값)
 * @param {(h: object) => { etf: boolean, taxable: boolean }} etfOf
 * @param {number} fx - 기준 환율
 * @returns {{ sell: object | null, buyComm: number, sellCost: number, receive: number, pay: number, net: number }}
 *   receive = 팔아서 받는 돈 (수수료·세금 뺀 뒤, 주식 외 자산 빼는 돈 포함), pay = 사는 데 드는 돈 (수수료 포함),
 *   net = 추가 입금 + receive − pay (남는 돈 + / 모자란 돈 −)
 */
export function costsOf(res, s, etfOf, fx) {
    const stockSells = res.lines.filter(l => l.amount < 0 && l.kind !== 'asset');
    const pick = Object.fromEntries(stockSells.map(l => [l.r.h.id, -l.qty]));
    const sell = stockSells.length ? simulateSell(stockSells.map(l => l.r), pick, s, etfOf, fx) : null;
    const assetSell = -sum(res.lines.filter(l => l.amount < 0 && l.kind === 'asset'), l => l.amount);
    const buyComm = sum(res.lines.filter(l => l.amount > 0 && l.kind !== 'asset'),
        l => l.amount * ((l.kind === 'us' ? s.commUs : s.commKr) / 100));
    const receive = (sell?.receive ?? 0) + assetSell;
    const pay = res.buyAmt + buyComm;
    return {
        sell, buyComm,
        sellCost: sell ? sell.sellComm + sell.taxes : 0,   // 팔 때 빠지는 돈 (매도 수수료 + 세금)
        receive, pay,
        net: res.cash + receive - pay,
    };
}

/**
 * 가장 목표에서 먼 항목 (접힌 카드 한 줄 요약). 목표가 있는 항목만
 * @returns {{ name: string, drift: number } | null}
 */
export function worstOf(items, targets) {
    const list = items.filter(it => has(targets, it.key)).map(it => ({ name: it.name, drift: it.curPct - targets[it.key] }));
    return list.sort((a, b) => Math.abs(b.drift) - Math.abs(a.drift))[0] ?? null;
}

/** 0.1% 단위로 나눠 합계를 정확히 100.0으로 (마지막 차이는 가장 큰 칸에서 맞춰요) */
function toTenths(items, weights) {
    const tenths = weights.map(w => Math.round(w * 10));
    const diff = 1000 - tenths.reduce((n, x) => n + x, 0);
    if (tenths.length) {
        const big = tenths.indexOf(Math.max(...tenths));
        tenths[big] += diff;
    }
    return Object.fromEntries(items.map((it, i) => [it.key, tenths[i] / 10]));
}

/** [지금 비중으로 채우기]: 범위 안 항목의 목표 = 지금 비중 (소수 첫째 자리, 합계 100) */
export const fillCurrent = (items) => toTenths(items, items.map(it => it.curPct));

/** [똑같이 나누기]: 100 ÷ 항목 수 (남는 0.1%는 앞 항목부터) */
export function fillEqual(items) {
    const n = items.length;
    if (!n) return {};
    const base = Math.floor(1000 / n);
    let rest = 1000 - base * n;
    return Object.fromEntries(items.map(it => [it.key, (base + (rest-- > 0 ? 1 : 0)) / 10]));
}
