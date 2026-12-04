/**
 * portfolio/calc.js — 포트폴리오 평가 계산 (화면과 떨어진 순수 계산)
 *
 * 국내(원)와 미국(달러)을 한 바구니에 담으려고 모든 합계는 원화로 바꿔서 해요.
 *   국내: 원화 그대로
 *   미국: 평가금액 = 현재가 × 수량 × 기준 환율(지금)
 *         매입금액 = 평단 × 수량 × 매수 환율 (입력 안 했으면 기준 환율 → 환차익 0)
 *   그래서 미국 종목의 원화 손익 = 주가 수익 + 환차익 으로 나눠 볼 수 있어요.
 *     주가 수익 = (현재가 − 평단) × 수량 × 매수 환율
 *     환차익   = 현재가 × 수량 × (기준 환율 − 매수 환율)
 *     둘을 더하면 평가금액 − 매입금액과 딱 같아요.
 * 시세를 아직 못 받은 종목은 현재가 = 평단으로 두고 noQuote로 표시해요 (합계가 0이 되지 않게).
 *   국내는 손익 0이지만, 미국은 평가에 기준 환율·매입에 매수 환율을 써서 환차익은 그대로 보여요 (주가 손익만 0).
 *
 * 수수료·세금은 2단계(매도 시뮬레이션)에서 더해요. 지금 숫자는 "세전·수수료 전" 평가예요.
 */

/**
 * @param {Array} holdings - 보유 종목 (core/portfolio-store.js)
 * @param {Record<string, object>} quotes - 'kr:005930' → { price, prev, ... }
 * @param {number} fx - 기준 환율 (원/달러)
 */
export function evaluate(holdings, quotes, fx) {
    const rows = holdings.map(h => {
        const us = h.kind === 'us';
        const q = quotes[`${h.kind}:${h.code}`] ?? null;
        const noQuote = !(q?.price > 0);
        const price = noQuote ? h.avg : q.price;
        const prev = noQuote ? price : (q.prev ?? price);
        const buyFx = us ? (h.buyFx > 0 ? h.buyFx : fx) : 1;
        const nowFx = us ? fx : 1;

        const costLocal = h.avg * h.qty;            // 국내 원 / 미국 달러
        const valueLocal = price * h.qty;
        const costKrw = costLocal * buyFx;
        const valueKrw = valueLocal * nowFx;
        const plKrw = valueKrw - costKrw;
        return {
            h, q, us, noQuote, price, prev, buyFx, ownFx: us && h.buyFx > 0,
            costLocal, valueLocal, plLocal: valueLocal - costLocal,
            rateLocal: costLocal ? (valueLocal / costLocal - 1) * 100 : 0,   // 미국: 달러 기준 수익률
            costKrw, valueKrw, plKrw,
            rate: costKrw ? (plKrw / costKrw) * 100 : 0,                    // 원화 기준 수익률
            stockPl: (price - h.avg) * h.qty * buyFx,                       // 주가 수익 (원)
            fxPl: us ? valueLocal * (nowFx - buyFx) : 0,                    // 환차익 (원)
            todayKrw: (price - prev) * h.qty * nowFx,
            todayRate: prev ? (price / prev - 1) * 100 : 0,
            weight: 0,
        };
    });

    const sum = (list, key) => list.reduce((n, r) => n + r[key], 0);
    const valueKrw = sum(rows, 'valueKrw');
    rows.forEach(r => { r.weight = valueKrw ? (r.valueKrw / valueKrw) * 100 : 0; });
    const costKrw = sum(rows, 'costKrw');
    const todayKrw = sum(rows, 'todayKrw');
    const kr = rows.filter(r => !r.us);
    const us = rows.filter(r => r.us);
    return {
        rows,
        total: {
            costKrw, valueKrw,
            plKrw: valueKrw - costKrw,
            rate: costKrw ? (valueKrw / costKrw - 1) * 100 : 0,
            todayKrw,
            todayRate: valueKrw - todayKrw ? (todayKrw / (valueKrw - todayKrw)) * 100 : 0,
            fxPl: sum(us, 'fxPl'),
            krValue: sum(kr, 'valueKrw'), usValue: sum(us, 'valueKrw'),
            krCount: kr.length, usCount: us.length,
            noQuote: rows.filter(r => r.noQuote).length,
        },
    };
}

/** 목록 정렬 방법: [키, 버튼 글자, 비교 함수] */
export const SORTS = [
    ['weight', '비중', (a, b) => b.valueKrw - a.valueKrw],
    ['rate', '수익률', (a, b) => b.rate - a.rate],
    ['pl', '손익', (a, b) => b.plKrw - a.plKrw],
    ['name', '이름', (a, b) => a.h.name.localeCompare(b.h.name, 'ko')],
];

/**
 * 목록 순서로 정렬 (fixed: 이 id 순서로 고정, 없는 id는 뒤에)
 * @returns {Array} 새 배열
 */
export function sortRows(rows, sort, fixed = null) {
    const cmp = SORTS.find(s => s[0] === sort)?.[2] ?? SORTS[0][2];
    const list = [...rows].sort(cmp);
    if (!fixed?.length) return list;
    const at = (r) => { const i = fixed.indexOf(r.h.id); return i < 0 ? Infinity : i; };
    return list.sort((a, b) => at(a) - at(b));
}

/**
 * 도넛 조각: 큰 순서로 max개, 나머지는 "기타" 하나로
 * @param {Array<{ label, value }>} items
 */
export function slices(items, max = 6) {
    const list = items.filter(x => x.value > 0).sort((a, b) => b.value - a.value);
    if (list.length <= max) return list;
    const rest = list.slice(max - 1);
    return [...list.slice(0, max - 1), { label: `기타 ${rest.length}종목`, value: rest.reduce((n, x) => n + x.value, 0), other: true }];
}
