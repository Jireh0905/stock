/**
 * portfolio/sell.js — "지금 팔면?" 매도 시뮬레이션 계산 (화면과 떨어진 순수 계산)
 *
 * 고른 종목을 지금 현재가로 팔았을 때 수수료·세금을 빼고 손에 쥐는 돈을 계산해요.
 * 금액은 모두 원화예요 (미국 종목은 매수 = 매수 환율, 매도 = 기준 환율로 바꿔요).
 *
 * 종목마다 (손익 계산기 profit/calculator.js와 같은 식)
 *   매도금액 = 현재가 × 수량,  매수원가 = 평단 × 수량
 *   수수료   = 매수원가 × 수수료율 + 매도금액 × 수수료율   (미국은 달러로 계산해서 각 환율로)
 *   세전 손익 = 매도금액 − 매수원가 − 수수료
 *   국내 주식: 증권거래세 = 매도금액 × 거래세율
 *   국내 ETF: 거래세 없음. 과세 ETF면 매매차익(현재가 − 평단) × 수량 × 15.4% (이익일 때만, 근사값 — 실제는 과표기준가)
 * 미국 양도소득세 (종목마다가 아니라 1년 치 해외 손익을 합쳐서)
 *   올해 합계 = 이번에 파는 해외 세전 손익 합 + 올해 이미 실현한 해외 손익
 *   세금      = max(0, 올해 합계 − 기본 공제 250만 원) × 22%
 *   이번 매도로 늘어나는 세금 = 위 세금 − (이미 실현한 손익만 있을 때의 세금)   ← 실수령액에서는 이것만 빼요
 */

/** 해외 양도세: 1년 합계 손익 → 세금 */
const usTaxOf = (total, s) => Math.max(0, total - s.usDeduction) * (s.usTax / 100);

/**
 * @param {Array} rows - calc.evaluate().rows
 * @param {Record<string, number | null>} pick - 보유 종목 id → 팔 수량 (null이면 전량). 없는 id는 안 팔아요
 * @param {object} s - 설정 (core/portfolio-store.js getSettings)
 * @param {(h: object) => { etf: boolean, taxable: boolean }} etfOf - 국내 종목의 ETF·과세 여부
 * @param {number} fx - 기준 환율 (매도 환율로 써요)
 */
export function simulateSell(rows, pick, s, etfOf, fx) {
    const lines = [];
    for (const r of rows) {
        if (!(r.h.id in pick)) continue;
        const want = pick[r.h.id];
        const qty = want > 0 ? Math.min(want, r.h.qty) : r.h.qty;
        lines.push(lineOf(r, qty, s, etfOf, fx));
    }

    const sum = (key, list = lines) => list.reduce((n, l) => n + l[key], 0);
    const us = lines.filter(l => l.us);
    const usNet = sum('beforeTax', us);
    const usYear = usNet + s.realizedUs;                     // 올해 해외 손익 합계 (이번 매도 포함)
    const usTaxYear = us.length ? usTaxOf(usYear, s) : 0;    // 올해 전체 예상 양도세
    const usTaxBefore = usTaxOf(s.realizedUs, s);            // 이미 실현한 것만 있을 때
    const usTax = us.length ? Math.max(0, usTaxYear - usTaxBefore) : 0;   // 이번 매도로 늘어나는 세금

    const sellAmt = sum('sellAmt');
    const cost = sum('cost');
    const buyComm = sum('buyComm');
    const sellComm = sum('sellComm');
    const tradeTax = sum('tradeTax');
    const etfTax = sum('etfTax');
    const payIn = cost + buyComm;                            // 살 때 쓴 돈 (수수료 포함)
    const receive = sellAmt - sellComm - tradeTax - etfTax - usTax;   // 팔아서 받는 돈
    const profit = receive - payIn;
    return {
        lines,
        sellAmt, cost, buyComm, sellComm, tradeTax, etfTax, usTax,
        fees: buyComm + sellComm,
        taxes: tradeTax + etfTax + usTax,
        grossPl: sellAmt - cost,                             // 수수료·세금 빼기 전 손익
        payIn, receive, profit,
        rate: payIn ? (profit / payIn) * 100 : 0,
        us: us.length ? {
            net: usNet, realized: s.realizedUs, year: usYear,
            deduction: s.usDeduction, base: Math.max(0, usYear - s.usDeduction),
            rate: s.usTax, taxYear: usTaxYear, taxBefore: usTaxBefore, tax: usTax,
        } : null,
        hints: us.length && usTax > 0 ? lossHints(rows, pick, s, etfOf, fx, usNet, usTax) : [],
    };
}

/** 한 종목을 qty만큼 팔 때 (매도 기록 trade.js도 같은 식을 써요) */
export function lineOf(r, qty, s, etfOf, fx) {
    const h = r.h;
    if (r.us) {
        // 수수료는 달러로 계산해서 각 환율로 (매수 수수료 = 매수 환율, 매도 = 기준 환율)
        const costLocal = h.avg * qty;
        const sellLocal = r.price * qty;
        const rate = s.commUs / 100;
        const cost = costLocal * r.buyFx;
        const sellAmt = sellLocal * fx;
        const buyComm = costLocal * rate * r.buyFx;
        const sellComm = sellLocal * rate * fx;
        return {
            r, h, us: true, qty, all: qty >= h.qty, sellAmt, cost, buyComm, sellComm,
            tradeTax: 0, etfTax: 0, etf: false, taxableEtf: false,
            beforeTax: sellAmt - cost - buyComm - sellComm,
        };
    }
    const info = etfOf(h);
    const rate = s.commKr / 100;
    const sellAmt = r.price * qty;
    const cost = h.avg * qty;
    const buyComm = cost * rate;
    const sellComm = sellAmt * rate;
    const gain = (r.price - h.avg) * qty;
    return {
        r, h, us: false, qty, all: qty >= h.qty, sellAmt, cost, buyComm, sellComm,
        tradeTax: info.etf ? 0 : sellAmt * (s.taxKr / 100),
        etfTax: info.etf && info.taxable && gain > 0 ? gain * (s.etfTax / 100) : 0,
        etf: info.etf, taxableEtf: info.etf && info.taxable,
        beforeTax: sellAmt - cost - buyComm - sellComm,
    };
}

/**
 * 절세 힌트: 아직 다 팔지 않은 손실 미국 종목을 (남은 수량 모두) 같이 팔면 양도세가 얼마나 줄어드는지.
 * 줄어드는 금액이 큰 순서로 3개까지.
 */
function lossHints(rows, pick, s, etfOf, fx, usNet, usTax) {
    const hints = [];
    for (const r of rows) {
        if (!r.us) continue;
        const sold = r.h.id in pick ? (pick[r.h.id] > 0 ? Math.min(pick[r.h.id], r.h.qty) : r.h.qty) : 0;
        const rest = r.h.qty - sold;
        if (rest <= 1e-9) continue;
        const line = lineOf(r, rest, s, etfOf, fx);
        if (line.beforeTax >= 0) continue;
        const after = Math.max(0, usTaxOf(usNet + line.beforeTax + s.realizedUs, s) - usTaxOf(s.realizedUs, s));
        const save = usTax - after;
        if (save > 0.5) hints.push({ h: r.h, qty: rest, loss: line.beforeTax, save, partial: sold > 0 });
    }
    return hints.sort((a, b) => b.save - a.save).slice(0, 3);
}
