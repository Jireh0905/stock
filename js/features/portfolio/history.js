/**
 * portfolio/history.js — 자산 추이 (날마다 기록)와 "지금 구성 그대로였다면" 가정 성과 계산 (순수 계산)
 *
 * ① 날마다 기록
 *   서버가 없어서 과거 잔고를 받아올 곳이 없어요 (앱 쓰기 전 날은 backfill.js가 거래 내역과 중계로 받은 날짜별 종가로 채워요).
 *   그래서 시세를 받을 때마다 그날 평가금액을 이 기기에 한 줄씩 남겨요 (같은 날은 덮어써서 마지막 값).
 *   시세를 못 받은 종목이 있으면 그날은 남기지 않아요 (평단으로 계산한 값이 섞이지 않게).
 *
 * ② 가정 성과: 지금 종목·수량을 그 기간 동안 그대로 들고 있었다면
 *   그때 평가금액(종목) = 지금 평가금액 ÷ (1 + 그 기간 수익률)
 *   미국 종목은 환율 변화도 되돌려요: × (그때 환율 ÷ 지금 환율)  — 둘 다 유럽중앙은행 기준환율
 *   가정 성과 = 지금 합계 ÷ 그때 합계 − 1   (수량이 고정이라 어림이 아니라 정확한 값, 배당은 빠져요)
 *   기간 자료가 없는 종목(최근 상장)은 그 기간 계산에서 빼고 몇 종목 뺐는지 알려줘요.
 */

/** 기간: [키, 글자, 트레이딩뷰 칸, 그때 날짜 구하기] */
export const PERIODS = [
    ['w', '1주', 'Perf.W', (d) => addDays(d, -7)],
    ['m', '1달', 'Perf.1M', (d) => addMonths(d, -1)],
    ['q', '3달', 'Perf.3M', (d) => addMonths(d, -3)],
    ['ytd', '올해', 'Perf.YTD', (d) => `${d.getFullYear() - 1}-12-31`],
    ['y', '1년', 'Perf.Y', (d) => addMonths(d, -12)],
];

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return iso(x); }
function addMonths(d, n) { const x = new Date(d); x.setMonth(x.getMonth() + n); return iso(x); }

/** 오늘 'YYYY-MM-DD' (내 기기 날짜) */
export const todayIso = () => iso(new Date());

/**
 * 그날 기록 한 줄 (시세가 없는 종목·자산이 있으면 null → 남기지 않아요)
 * @param {object} ev - calc.evaluate 결과
 * @param {number} fx - 기준 환율
 * @param {object} [av] - 주식 외 자산 (assets.js evaluateAssets 결과). 있으면 v·c에 더하고 o(주식 외 평가금액)로도 남겨요
 */
export function snapshotOf(ev, fx, d = todayIso(), av = null) {
    const n = ev.rows.length + (av?.rows.length ?? 0);
    if (!n || ev.total.noQuote > 0 || av?.total.noQuote > 0) return null;
    const t = ev.total;
    const o = av?.rows.length ? av.total : null;
    const snap = { d, v: Math.round(t.valueKrw + (o?.valueKrw ?? 0)), c: Math.round(t.costKrw + (o?.costKrw ?? 0)), kr: Math.round(t.krValue), us: Math.round(t.usValue), fx };
    if (o) snap.o = Math.round(o.valueKrw);
    return snap;
}

/** 범위: [키, 글자, 며칠] */
export const RANGES = [['1m', '1달', 31], ['3m', '3달', 92], ['1y', '1년', 366], ['all', '전체', Infinity]];

/** 범위로 자르기 */
export function inRange(history, range) {
    const days = RANGES.find(r => r[0] === range)?.[2] ?? Infinity;
    if (!Number.isFinite(days)) return history;
    const from = addDays(new Date(), -days);
    return history.filter(x => x.d >= from);
}

/** 차트 종류: [키, 글자] */
export const MODES = [['value', '평가금액'], ['pl', '손익'], ['rate', '수익률']];

/**
 * 차트 점: 평가금액이면 { d, y: 평가금액, y2: 매입금액 }, 손익이면 y = 평가 − 매입, 수익률이면 y = %
 * est: 기준점을 이은 추정 (잔 점선). 실제 종가로 채운 날(px: 'c')은 실선으로 그려요.
 */
export function pointsOf(rows, mode) {
    return rows.map(x => {
        const est = !!x.est && x.px !== 'c';
        if (mode === 'pl') return { d: x.d, y: x.v - x.c, est };
        if (mode === 'rate') return { d: x.d, y: x.c ? (x.v / x.c - 1) * 100 : 0, est };
        return { d: x.d, y: x.v, y2: x.c, est };
    });
}

/** 최고·최저·기간 변화 */
export function statsOf(rows) {
    if (!rows.length) return null;
    let hi = rows[0], lo = rows[0];
    for (const x of rows) {
        if (x.v > hi.v) hi = x;
        if (x.v < lo.v) lo = x;
    }
    const a = rows[0], b = rows.at(-1);
    return {
        first: a, last: b, hi, lo, days: rows.length, est: rows.filter(x => x.est).length,
        closeEst: rows.filter(x => x.est && x.px === 'c').length,   // 실제 종가로 채운 날
        guessEst: rows.filter(x => x.est && x.px !== 'c').length,   // 기준점 추정이 섞인 날
        valueChange: b.v - a.v,                       // 평가금액 변화 (추가 매수·매도 포함)
        plChange: (b.v - b.c) - (a.v - a.c),          // 그중 손익 변화 (시세로 생긴 변화)
        costChange: b.c - a.c,                        // 넣고 뺀 돈 (매입금액 변화)
    };
}

/**
 * 유럽중앙은행 환율 목록에서 그 날짜(또는 그 전 가장 가까운 날)의 환율
 * @param {Array<[string, number]>} fxRows - [['2025-11-28', 1458.2], ...] 날짜 순
 */
export function rateOn(fxRows, date) {
    let found = null;
    for (const [d, r] of fxRows) {
        if (d > date) break;
        found = r;
    }
    return found ?? fxRows[0]?.[1] ?? null;
}

/**
 * 가정 성과
 * @param {Array} rows - calc.evaluate().rows (지금 원화 평가금액)
 * @param {Map<string, object>} perf - 트레이딩뷰 이름 → { 'Perf.W': %, ... }
 * @param {(h) => string} tickerOf - 보유 종목 → 트레이딩뷰 이름
 * @param {Array<[string, number]> | null} fxRows - 환율 목록 (못 받았으면 null → 환율 변화 빼고)
 * @returns {Array<{ key, label, rate: number | null, excluded: number }>}
 */
export function whatIf(rows, perf, tickerOf, fxRows, now = new Date()) {
    const fxNow = fxRows?.length ? fxRows.at(-1)[1] : null;
    return PERIODS.map(([key, label, col, thenOf]) => {
        const fxThen = fxNow ? rateOn(fxRows, thenOf(now)) : null;
        let nowSum = 0, thenSum = 0, excluded = 0;
        for (const r of rows) {
            const p = perf.get(tickerOf(r.h))?.[col];
            if (typeof p !== 'number' || !Number.isFinite(p) || p <= -100 || !(r.valueKrw > 0)) {
                excluded += 1;
                continue;
            }
            let then = r.valueKrw / (1 + p / 100);
            if (r.us && fxNow && fxThen) then *= fxThen / fxNow;
            nowSum += r.valueKrw;
            thenSum += then;
        }
        return { key, label, rate: thenSum ? (nowSum / thenSum - 1) * 100 : null, excluded };
    });
}
