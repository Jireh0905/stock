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
        kr: sells.filter(t => t.kind === 'kr').reduce((n, t) => n + (t.realized ?? 0), 0),
        us: sells.filter(t => t.kind === 'us').reduce((n, t) => n + (t.realized ?? 0), 0),
        sells: sells.length,
    };
}
