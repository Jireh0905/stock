/**
 * portfolio/dividend.js — 예상 연 배당금 (화면과 떨어진 순수 계산)
 *
 * 1년 주당 배당금
 *   국내 주식: 네이버 최근 결산 주당 배당금 (원)  ← 종목 정보·배당금 계산기와 같아요
 *   국내 ETF·미국: 현재가 × 최근 12개월 배당 수익률 (트레이딩뷰) = 지난 1년 동안 실제로 준 배당 합계
 *   (트레이딩뷰의 국내 배당 "금액"은 단위가 이상하게 와서 쓰지 않고 수익률(%)만 써요)
 * 연 배당금 = 1년 주당 배당금 × 수량 (미국은 기준 환율로 원화)
 * 세후 = 국내 × (1 − 15.4%) + 미국 × (1 − 15%)   (설정에서 바꿀 수 있어요)
 *
 * 월별 지급 (추정): 최근 지급일 + 1년에 몇 번 → 앞으로 12개월의 지급 달
 *   지급 주기가 비어 있으면 (주식은 자주 비어 있어요) 최근 지급일과 다음 지급일(또는 배당락일) 간격으로 짐작해요.
 *   그래도 모르면 "지급 달 모름"으로 따로 모아요.
 */

/** 트레이딩뷰에서 함께 받는 배당 칸 (perf-data.js가 기간 수익률과 한 번에 받아요) */
export const DIV_COLS = [
    'close', 'dividends_yield', 'dividends_frequency',
    'dividend_payment_date_recent', 'dividend_ex_date_recent',
    'dividend_payment_date_upcoming', 'dividend_ex_date_upcoming',
];

const FREQ = { Monthly: 12, Quarterly: 4, 'Semi-Annual': 2, 'Semi-annual': 2, Annual: 1, Annually: 1 };
export const FREQ_NAMES = { 12: '매월', 4: '분기', 2: '반기', 1: '연 1회' };

/** 초 단위 시각(트레이딩뷰) → Date (없으면 null) */
const dateOf = (sec) => (typeof sec === 'number' && sec > 0 ? new Date(sec * 1000) : null);

/** 두 날짜 사이 달 수 (반올림) */
const monthsBetween = (a, b) => Math.round((b - a) / (30.44 * 86400000));

/**
 * 1년에 몇 번: 트레이딩뷰 지급 주기, 없으면 최근 ↔ 다음 날짜 간격으로 짐작
 * @returns {{ n: number | null, guessed: boolean }}
 */
export function freqOf(t) {
    const known = FREQ[t?.dividends_frequency];
    if (known) return { n: known, guessed: false };
    // 배당락일 간격을 먼저 봐요. 트레이딩뷰의 "다음 지급일"이 배당락일과 같게 오는 경우가 있어서
    // (삼성전자: 최근 지급 11/27 → 다음 "지급" 12/29 = 실제로는 배당락일) 지급일 간격은 1달로 잘못 나와요.
    const pairs = [
        [dateOf(t?.dividend_ex_date_recent), dateOf(t?.dividend_ex_date_upcoming)],
        [dateOf(t?.dividend_payment_date_recent), dateOf(t?.dividend_payment_date_upcoming)],
    ];
    for (const [a, b] of pairs) {
        if (!a || !b || b <= a) continue;
        const gap = monthsBetween(a, b);
        const n = { 1: 12, 3: 4, 6: 2, 12: 1 }[gap];
        if (n) return { n, guessed: true };
    }
    return { n: null, guessed: false };
}

/**
 * 종목별 예상 배당
 * @param {Array} rows - calc.evaluate().rows
 * @param {Record<string, object>} quotes - 저장한 시세 (국내 dps 포함)
 * @param {Map<string, object> | null} tv - 트레이딩뷰 이름 → 칸 (perf-data)
 * @param {(h) => string} tickerOf
 * @param {number} fx - 기준 환율
 * @param {object} s - 설정 (divTaxKr, divTaxUs)
 */
export function dividendsOf(rows, quotes, tv, tickerOf, fx, s, now = new Date()) {
    const lines = rows.map(r => {
        const h = r.h;
        const t = tv?.get(tickerOf(h)) ?? null;
        const q = quotes[`${h.kind}:${h.code}`];
        const yld = typeof t?.dividends_yield === 'number' ? t.dividends_yield : null;
        let dps = 0, source = '';
        if (h.kind === 'kr' && h.market !== 'E' && q?.dps > 0) {
            dps = q.dps;
            source = 'naver';
        } else if (yld > 0) {
            dps = r.price * yld / 100;
            source = 'yield';
        }
        const annualLocal = dps * h.qty;
        const annual = r.us ? annualLocal * fx : annualLocal;
        const rate = r.us ? s.divTaxUs : s.divTaxKr;
        const freq = dps > 0 ? freqOf(t) : { n: null, guessed: false };
        const last = dateOf(t?.dividend_payment_date_recent) ?? dateOf(t?.dividend_ex_date_recent);
        const months = freq.n && last ? monthsOf(last, freq.n, now) : null;
        const nextEx = dateOf(t?.dividend_ex_date_upcoming);
        return {
            r, h, us: r.us, dps, source, annualLocal, annual,
            net: annual * (1 - rate / 100),
            yieldNow: r.valueKrw ? (annual / r.valueKrw) * 100 : 0,
            yieldCost: r.costKrw ? (annual / r.costKrw) * 100 : 0,
            freq: freq.n, freqGuessed: freq.guessed, months,
            nextEx: nextEx && nextEx >= now ? nextEx : null,
            noData: !t && source !== 'naver',          // 자료를 아직 못 받음
        };
    });
    const paying = lines.filter(l => l.annual > 0);
    const sum = (key, list = lines) => list.reduce((n, l) => n + l[key], 0);
    const gross = sum('annual');
    const value = rows.reduce((n, r) => n + r.valueKrw, 0);
    const cost = rows.reduce((n, r) => n + r.costKrw, 0);

    // 월별: 지급 달을 아는 종목은 연 배당 ÷ 횟수를 그 달에, 모르면 따로
    const monthly = Array(12).fill(0);
    let unknown = 0;
    for (const l of paying) {
        if (!l.months) { unknown += l.annual; continue; }
        for (const m of l.months) monthly[m] += l.annual / l.freq;
    }
    return {
        lines: [...paying.sort((a, b) => b.annual - a.annual), ...lines.filter(l => !(l.annual > 0))],
        gross, net: sum('net'), perMonth: gross / 12,
        yieldNow: value ? (gross / value) * 100 : 0,
        yieldCost: cost ? (gross / cost) * 100 : 0,
        monthly, unknown,
        kr: sum('annual', lines.filter(l => !l.us)), usd: sum('annual', lines.filter(l => l.us)),
        waiting: lines.some(l => l.noData),
    };
}

/**
 * 앞으로 12개월 중 지급 달 (0 = 1월). 최근 지급 달에서 12 ÷ 횟수 간격으로
 * @param {Date} last - 최근 지급일 (없으면 최근 배당락일)
 */
export function monthsOf(last, n, now = new Date()) {
    const step = 12 / n;
    const first = last.getMonth();
    return [...new Set(Array.from({ length: n }, (_, k) => (first + Math.round(k * step)) % 12))].sort((a, b) => a - b);
}
