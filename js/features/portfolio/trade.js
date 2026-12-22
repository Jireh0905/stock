/**
 * portfolio/trade.js — 추가 매수 · 매도 기록 계산 (화면과 떨어진 순수 계산)
 *
 * 추가 매수 (물타기·불타기): 평단 = (지금 평단 × 지금 수량 + 매수가 × 매수 수량) ÷ 새 수량
 *   미국 종목은 매수 환율도 "원화 매입금액이 그대로 맞게" 가중평균해요.
 *     새 매수 환율 = (지금 달러 매입금액 × 지금 매수 환율 + 추가 달러 매입금액 × 이번 환율) ÷ 새 달러 매입금액
 *   지금 매수 환율이 비어 있으면(기준 환율로 계산 중) 지금 기준 환율을 그때 환율로 보고 합쳐요.
 *
 * 매도 기록: 수량만 줄고 평단은 그대로. 실현 손익은 "지금 팔면?"과 같은 식(sell.js lineOf)이에요.
 *   국내: 수수료·거래세·과세 ETF 세금까지 뺀 세후 / 미국: 수수료만 뺀 세전 (양도세는 1년 치를 합쳐서 계산하니까)
 */
import { lineOf } from './sell.js';

/** 소수 계산 오차 정리 (0.1 + 0.2 같은 꼬리를 없애요) */
const tidy = (n, d = 8) => Math.round(n * 10 ** d) / 10 ** d;

/**
 * 추가 매수 뒤 보유 종목 값
 * @param {object} h - 보유 종목
 * @param {{ price: number, qty: number, fx?: number }} buy - 이번 매수 (미국은 fx = 이번 매수 환율)
 * @param {number} baseFx - 기준 환율 (지금 매수 환율이 비어 있을 때)
 * @returns {{ qty: number, avg: number, buyFx: number | null }}
 */
export function afterBuy(h, buy, baseFx) {
    const qty = tidy(h.qty + buy.qty);
    const costLocal = h.avg * h.qty + buy.price * buy.qty;
    const avg = costLocal / qty;
    if (h.kind !== 'us') return { qty, avg, buyFx: null };
    const oldFx = h.buyFx > 0 ? h.buyFx : baseFx;
    const addFx = buy.fx > 0 ? buy.fx : baseFx;
    const buyFx = (h.avg * h.qty * oldFx + buy.price * buy.qty * addFx) / costLocal;
    return { qty, avg, buyFx };
}

/**
 * 매도 기록의 실현 손익
 * @param {object} h - 보유 종목
 * @param {{ price: number, qty: number, fx?: number }} sell - 이번 매도 (미국은 fx = 매도 환율)
 * @param {object} settings - 수수료·세율 (portfolio-store getSettings)
 * @param {(h) => object} etfOf - 국내 ETF·과세 여부
 * @param {number} baseFx - 기준 환율 (매수 환율이 비어 있을 때 · 매도 환율을 안 넣었을 때)
 * @returns {{ qty, rest, realized, fee, tax, beforeTax, line }}
 */
export function sellResult(h, sell, settings, etfOf, baseFx) {
    const us = h.kind === 'us';
    const qty = Math.min(sell.qty, h.qty);
    const row = { h, us, price: sell.price, buyFx: us ? (h.buyFx > 0 ? h.buyFx : baseFx) : 1 };
    const line = lineOf(row, qty, settings, etfOf, us ? (sell.fx > 0 ? sell.fx : baseFx) : 1);
    const tax = line.tradeTax + line.etfTax;
    return {
        qty,
        rest: tidy(h.qty - qty),
        fee: line.buyComm + line.sellComm,
        tax,
        beforeTax: line.beforeTax,
        realized: us ? line.beforeTax : line.beforeTax - tax,
        line,
    };
}

/**
 * 거래 내역 여러 건을 날짜순으로 이어서 적용 (이동평균법 — 국내 증권사와 같은 방식)
 *   매수: 평단 섞기 (afterBuy) · 매도: 평단 그대로 수량만 줄여요
 * @param {{ kind, qty, avg, buyFx }} start - 시작 보유 (새 종목은 0주)
 * @param {Array<{ side: 'buy'|'sell', qty, price, fx? }>} recs - 날짜순, price는 종목 통화
 * @param {number} baseFx - 기준 환율 (미국 종목 매수 환율이 없을 때)
 * @returns {{ qty, avg, buyFx, short: number }} short: 가진 수량보다 더 판 수량 (앞선 매수 기록이 빠진 경우)
 */
export function replayTrades(start, recs, baseFx) {
    let h = { ...start };
    let short = 0;
    for (const r of recs) {
        if (r.side === 'buy') {
            h = { ...h, ...afterBuy(h, r, baseFx) };
            continue;
        }
        const q = Math.min(r.qty, h.qty);
        short += r.qty - q;
        h = { ...h, qty: tidy(h.qty - q) };
        if (!(h.qty > 0)) h = { ...h, qty: 0, avg: 0, buyFx: null };
    }
    return { qty: h.qty, avg: h.avg, buyFx: h.buyFx ?? null, short: tidy(short) };
}

/* ---------- 액면분할·병합 ---------- */

/**
 * 그 날짜의 거래를 지금 주식 수로 바꾸는 배수: 그 뒤에 있은 분할·병합 비율의 곱 (없으면 1)
 *   수량 × 배수, 가격 ÷ 배수 → 지금 기준. 분할 당일 거래는 이미 바뀐 가격이라 그대로예요.
 */
export const splitFactor = (trades, kind, code, date) => trades
    .filter(t => t.side === 'split' && t.kind === kind && t.code === code && t.date > date)
    .reduce((n, t) => n * (t.to / t.from), 1);

/** 거래 한 건을 지금 주식 수 기준으로 */
export const toNow = (rec, factor) => (factor === 1 ? rec : { ...rec, qty: tidy(rec.qty * factor), price: rec.price / factor });

/**
 * 분할·병합 뒤 보유 값. 분할한 날 뒤에 이미 적은 매수·매도는 바뀐 주식 수라서, 그걸 되돌린 수량만 바꾼 다음 다시 이어요.
 * @param {object} h - 보유 종목
 * @param {{ date: string, from: number, to: number }} split - from주 → to주
 * @param {Array} trades - 이 종목의 매매 기록 (전체를 줘도 돼요)
 * @param {number} baseFx - 기준 환율
 * @returns {{ qty: number, avg: number, buyFx: number | null, note: '' | 'done' | 'unsure' | 'rest', doneOn?: string }}
 *   done: 이미 [고치기]로 반영됨 (doneOn = 고친 날) · unsure: 기록만으로는 확실하지 않음 · rest: 국내 1주 미만을 뺌
 */
export function splitResult(h, split, trades, baseFx) {
    const f = split.to / split.from;
    const near = (a, b) => Math.abs(a - b) <= Math.abs(b) * 0.005;
    const later = trades
        .filter(t => t.kind === h.kind && t.code === h.code && t.date >= split.date && t.side !== 'split')
        .sort((a, b) => a.date.localeCompare(b.date) || (a.at ?? 0) - (b.at ?? 0));
    const done = later.find(t => t.side === 'edit' && t.before && t.after && near(t.after.qty / t.before.qty, f) && near(t.before.avg / t.after.avg, f));
    const now = { qty: h.qty, avg: h.avg, buyFx: h.buyFx ?? null };
    if (done) return { ...now, note: 'done', doneOn: done.date };

    /** 통째로 바꾸기 (국내는 1주 미만을 빼요) */
    const convert = (x) => {
        const raw = tidy(x.qty * f);
        const qty = h.kind === 'kr' ? Math.floor(raw + 1e-6) : raw;
        return { ...x, qty, avg: x.avg / f, rest: raw - qty > 1e-6 };
    };
    // 뒤에 적은 거래를 최근 것부터 되돌려요 (매수: 원가에서 빼기, 매도: 수량 더하기)
    let x = { kind: h.kind, ...now };
    let sure = !later.some(t => t.side === 'edit');
    for (const t of sure ? [...later].reverse() : []) {
        if (t.side === 'sell') { x = { ...x, qty: tidy(x.qty + t.qty), avg: x.avg }; continue; }
        const qty = tidy(x.qty - t.qty);
        const cost = x.avg * x.qty - t.price * t.qty;
        if (!(qty > 0) || !(cost > 0)) { sure = false; break; }
        const won = x.avg * x.qty * (x.buyFx > 0 ? x.buyFx : baseFx) - t.price * t.qty * (t.fx > 0 ? t.fx : baseFx);
        x = { ...x, qty, avg: cost / qty, buyFx: x.buyFx > 0 && won > 0 ? won / cost : x.buyFx };
    }
    if (!sure) {
        const c = convert(now);
        return { qty: c.qty, avg: c.avg, buyFx: now.buyFx, note: 'unsure' };
    }
    const c = convert(x);
    const r = replayTrades({ kind: h.kind, qty: c.qty, avg: c.avg, buyFx: c.buyFx }, later, baseFx);
    if (!(r.qty > 0)) return { ...convert(now), buyFx: now.buyFx, note: 'unsure' };
    return { qty: r.qty, avg: r.avg, buyFx: later.length ? r.buyFx : now.buyFx, note: c.rest ? 'rest' : '' };
}

/** 오늘 날짜 'YYYY-MM-DD' (내 기기 시간) */
export function today() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * 올해(또는 고른 해) 실현 손익 합계
 * @param {Array} trades
 * @param {string} year - '2026' / 'all'
 * @returns {{ kr: number, us: number, sells: number }}
 */
export function realizedOf(trades, year) {
    const sells = trades.filter(t => t.side === 'sell' && (year === 'all' || t.date?.startsWith(year)));
    return {
        // 숫자로 바꿔 더해요 (글자가 섞이면 이어 붙여져서 합계가 "0123…"이 돼요)
        kr: sells.filter(t => t.kind === 'kr').reduce((n, t) => n + (Number(t.realized) || 0), 0),
        us: sells.filter(t => t.kind === 'us').reduce((n, t) => n + (Number(t.realized) || 0), 0),
        sells: sells.length,
    };
}
