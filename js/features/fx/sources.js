/**
 * fx/sources.js — 시장 지표를 인터넷에서 받아오는 함수 모음 (화면과 무관)
 *
 * 출처마다 함수 하나씩. 받은 응답을 화면이 쓰기 좋은 숫자로 정리해서 돌려줘요.
 * MFC로 치면 Document 쪽이에요. 화면(index.js)은 이 파일이 어디서 받는지 몰라도 돼요.
 *
 * 모두 키 없이, 브라우저에서 바로 읽을 수 있는 곳만 골랐어요 (CORS 허용 확인, 네이버는 JSONP).
 *   kr        국내 지수·코스피200 선물 (네이버, core/naver.js)  실시간 (비공식)
 *   tv        해외 선물·달러 인덱스·한국 국채 (트레이딩뷰, core/tradingview.js)  선물 10분 지연, 나머지 실시간 (비공식)
 *   fx        유럽중앙은행 기준 환율 (Frankfurter)  하루 한 번
 *   fed       뉴욕 연은 기준 금리·실효 금리          하루 한 번
 *   treasury  미국 국채 금리 (트레이딩뷰)          실시간 (비공식) — 재무부 CSV는 2026-12 브라우저에서 막혀서 바꿨어요
 *   gold      금 현물 (gold-api.com)               실시간
 *   upbit     비트코인 원화 (업비트)                실시간
 *   binance   비트코인 달러 (바이낸스, USDT)        실시간
 *
 * 각 함수는 { ...값, date 또는 time } 을 돌려주고, 실패하면 오류를 던져요 (throw).
 */
import { netFetch } from '../../core/network.js';
import { loadIndices } from '../../core/naver.js';
import { scan, quoteOf } from '../../core/tradingview.js';

/** 오래 기다리지 않게: 10초 안에 답이 없으면 실패로 봐요 */
const TIMEOUT = 10000;

/**
 * 주소에서 글자를 받아와요. 실패(네트워크·시간 초과·200이 아닌 응답)면 오류를 던져요.
 * fetch는 응답이 올 때까지 기다리는 "약속(Promise)"을 돌려줘요. await는 그 약속이 끝날 때까지 기다려요.
 * (WinHttp로 동기 호출하는 것과 비슷하지만, 기다리는 동안 화면이 멈추지 않아요)
 */
export async function getText(url) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TIMEOUT);
    try {
        const res = await netFetch(url, { signal: ctl.signal }); // 네트워크 오류면 연결 확인 (core/network.js)
        if (!res.ok) throw new Error(`응답 ${res.status}`);
        return await res.text();
    } finally {
        clearTimeout(timer);
    }
}

export const getJson = async (url) => JSON.parse(await getText(url));

/** 숫자가 맞는지 확인 (응답 모양이 바뀌었을 때 엉뚱한 값을 보여주지 않게) */
export function num(v, what) {
    const n = typeof v === 'string' ? parseFloat(v) : v;
    if (!Number.isFinite(n)) throw new Error(`${what} 값이 없어요`);
    return n;
}

/** 'YYYY-MM-DD' (n일 전) */
export function daysAgo(n) {
    const d = new Date(Date.now() - n * 864e5);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/* ---------- 환율 (유럽중앙은행) ---------- */

/** 달러 인덱스 공식에 들어가는 통화 6개 (ICE 공식 가중치) */
export const DXY_CODES = ['EUR', 'JPY', 'GBP', 'CAD', 'SEK', 'CHF'];

/**
 * 달러 인덱스(DXY) 근사값. 6개 통화에 대한 달러 값을 가중 기하평균으로 계산해요.
 *   DXY = 50.14348112 × EURUSD^−0.576 × USDJPY^0.136 × GBPUSD^−0.119 × USDCAD^0.091 × USDSEK^0.042 × USDCHF^0.036
 * r는 "1달러 = r[통화]" 모양이라 EUR·GBP는 뒤집어서 (1/r) 넣어요.
 * 실제 지수는 장중 시세로 계산하지만, 여기는 하루 한 번 기준가라 "근사값"이에요.
 * @param {Record<string, number>} r - 달러 기준 환율 { EUR: 0.90245, JPY: 159.7, ... }
 */
export function dollarIndex(r) {
    return 50.14348112
        * Math.pow(1 / r.EUR, -0.576)
        * Math.pow(r.JPY, 0.136)
        * Math.pow(1 / r.GBP, -0.119)
        * Math.pow(r.CAD, 0.091)
        * Math.pow(r.SEK, 0.042)
        * Math.pow(r.CHF, 0.036);
}

/**
 * 최근 기준 환율과 그 전 영업일 환율.
 * 열흘 치를 받아서 마지막 두 날짜를 써요 (주말·휴일에는 날짜가 비어 있어서).
 * @returns {Promise<{ date, prevDate, now: Record<string, number>, prev: Record<string, number> }>}
 *          now/prev는 "1달러 = 몇 [통화]" (KRW, JPY, CNY, EUR + 달러 인덱스용 통화)
 */
export async function loadFx() {
    const codes = ['KRW', 'JPY', 'CNY', ...DXY_CODES.filter(c => c !== 'JPY')];
    const json = await getJson(`https://api.frankfurter.dev/v1/${daysAgo(10)}..?base=USD&symbols=${codes.join(',')}`);
    const dates = Object.keys(json?.rates ?? {}).sort();
    if (dates.length < 2) throw new Error('환율 날짜가 모자라요');
    const pick = (date) => Object.fromEntries(codes.map(c => [c, num(json.rates[date][c], c)]));
    const [prevDate, date] = dates.slice(-2);
    return { date, prevDate, now: pick(date), prev: pick(prevDate) };
}

/* ---------- 미국 금리 ---------- */

/**
 * 미국 기준 금리(목표 범위)와 실효 금리(EFFR, 은행끼리 실제로 하루 빌려준 평균 금리).
 * 뉴욕 연은이 매 영업일 아침 전날 값을 발표해요.
 */
export async function loadFed() {
    const json = await getJson('https://markets.newyorkfed.org/api/rates/unsecured/effr/last/2.json');
    const [now, prev] = json?.refRates ?? [];
    if (!now) throw new Error('기준 금리 값이 없어요');
    return {
        date: now.effectiveDate,
        from: num(now.targetRateFrom, '목표 하단'),
        to: num(now.targetRateTo, '목표 상단'),
        effr: num(now.percentRate, '실효 금리'),
        prevEffr: prev ? num(prev.percentRate, '실효 금리') : null,
    };
}

/**
 * 보여줄 미국 국채 만기: [키, 화면 이름, 트레이딩뷰 티커]
 * 키는 예전 재무부 CSV 머리글 이름 그대로예요 (펼치기 키 'ust:10 Yr' 등이 바뀌지 않게).
 */
export const TENORS = [
    ['1 Mo', '1개월', 'TVC:US01MY'], ['3 Mo', '3개월', 'TVC:US03MY'], ['6 Mo', '6개월', 'TVC:US06MY'], ['1 Yr', '1년', 'TVC:US01Y'],
    ['2 Yr', '2년', 'TVC:US02Y'], ['5 Yr', '5년', 'TVC:US05Y'], ['10 Yr', '10년', 'TVC:US10Y'], ['30 Yr', '30년', 'TVC:US30Y'],
];

/**
 * 미국 국채 금리 (만기별 수익률, %): 트레이딩뷰 실시간 값과 전일 종가.
 * 예전에는 미국 재무부 CSV를 받았는데, 2026년 12월에 재무부가 다른 사이트(브라우저)에서 읽는 것을 막아서(CORS 헤더 없음) 바꿨어요.
 * 못 받은 만기는 null (화면에 —). 2년·10년이 없으면 실패로 봐요.
 */
export async function loadTreasury() {
    const rows = await scan(TENORS.map(t => t[2]), ['close', 'change', 'change_abs', 'update_mode']);
    const now = {}, prev = {};
    let delay = '';
    for (const [key, , t] of TENORS) {
        const q = quoteOf(rows.get(t));
        now[key] = q?.value ?? null;
        prev[key] = q?.prev ?? null;
        if (q?.delay) delay = q.delay;
    }
    if (now['10 Yr'] == null || now['2 Yr'] == null) throw new Error('국채 금리 값이 없어요');
    return { time: Date.now(), now, prev, delay };
}

/* ---------- 금·비트코인 ---------- */

/** 금 현물 가격 ($/트로이온스). 전날 값은 주지 않아서 변화는 없어요 */
export async function loadGold() {
    const json = await getJson('https://api.gold-api.com/price/XAU');
    return { price: num(json?.price, '금'), time: Date.parse(json.updatedAt) || Date.now() };
}

/**
 * 업비트 요청은 줄을 세워 보내요.
 * 업비트는 브라우저(다른 사이트)에서 오는 요청을 약 10초에 한 번만 받아줘요. 더 자주 보내면 "429 too_many_requests"로 거절해요.
 * 그래서 이전 요청과 10.5초 이상 띄우고, 거절당하면 10.5초 뒤 한 번 더 해 봐요 (모두 3번까지).
 * MFC로 치면 공용 자원을 쓰는 작업을 큐에 넣고 하나씩 꺼내 처리하는 것과 같아요.
 */
const UPBIT_GAP = 10500;
let upbitNext = 0;                    // 다음 요청을 보내도 되는 시각
let upbitChain = Promise.resolve();   // 앞 요청이 끝나야 다음 요청이 시작돼요
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

export function upbitJson(url) {
    const run = async () => {
        let lastErr;
        for (let attempt = 0; attempt < 3; attempt++) {
            const wait = upbitNext - Date.now();
            if (wait > 0) await sleep(wait);
            upbitNext = Date.now() + UPBIT_GAP;
            try {
                return await getJson(url);
            } catch (err) {
                lastErr = err;
                if (!/429/.test(err.message)) throw err;   // 막힌 게 아니면 바로 실패
            }
        }
        throw new Error(`업비트가 요청을 잠시 막았어요 (10초에 한 번) · ${lastErr?.message ?? ''}`);
    };
    const p = upbitChain.then(run, run);
    upbitChain = p.catch(() => {});
    return p;
}

/**
 * 비트코인 원화 (업비트). 변화는 업비트 전일 종가(UTC 0시 = 한국 시간 오전 9시) 대비예요.
 * 그래서 한국 시간 0~9시에는 '어제 오전 9시' 가격과 비교해요.
 */
export async function loadUpbit() {
    const [t] = await upbitJson('https://api.upbit.com/v1/ticker?markets=KRW-BTC');
    return {
        price: num(t?.trade_price, '비트코인'),
        prev: num(t.prev_closing_price, '전일 종가'),
        time: t.trade_timestamp ?? Date.now(),
    };
}

/**
 * 비트코인 달러 (바이낸스 BTC/USDT). USDT는 1달러에 맞춰 움직이는 코인이라 달러로 봐요.
 * 변화는 24시간 전 대비예요.
 */
export async function loadBinance() {
    const t = await getJson('https://api.binance.com/api/v3/ticker/24hr?symbol=BTCUSDT');
    const price = num(t?.lastPrice, '비트코인');
    return { price, prev: price - num(t.priceChange, '24시간 변화'), time: t.closeTime ?? Date.now() };
}

/* ---------- 트레이딩뷰: 해외 선물·달러 인덱스·한국 국채 ---------- */

/** 해외 선물 (근월물 연결): [티커, 이름, 단위, 펼치기 키(detail.js)] */
export const TV_FUTURES = [
    ['CME_MINI:NQ1!', '나스닥100 선물', '포인트', 'fut:NQ'],
    ['CME_MINI:ES1!', 'S&P500 선물', '포인트', 'fut:ES'],
    ['NYMEX:CL1!', 'WTI 원유 선물', '$/배럴', 'fut:CL'],
    ['COMEX:GC1!', '금 선물', '$/온스', 'fut:GC'],
];
const TV_DXY = 'TVC:DXY';
/** 미국 10년 국채 금리 (휴대폰 요약 칸용 실시간 값. 금리 카드는 loadTreasury로 따로 받아요) */
const TV_US10Y = 'TVC:US10Y';
/** 한국 국채 금리: [티커, 만기] */
export const TV_KR_BONDS = [['TVC:KR03Y', '3년', 'krb:3'], ['TVC:KR10Y', '10년', null]];   // 10년은 차트 그림이 없어요

/**
 * 트레이딩뷰에서 한 번의 요청으로 선물 4개 + 달러 인덱스 + 한국 국채 2개 + 미국 10년 국채를 받아요.
 * 각 값은 { value, prev, change, rate, delay } (core/tradingview.js의 quoteOf). 못 받은 값은 null.
 */
export async function loadTv() {
    const tickers = [...TV_FUTURES.map(f => f[0]), TV_DXY, ...TV_KR_BONDS.map(b => b[0]), TV_US10Y];
    const rows = await scan(tickers, ['close', 'change', 'change_abs', 'update_mode']);
    const q = (t) => quoteOf(rows.get(t));
    const data = {
        time: Date.now(),
        futures: TV_FUTURES.map(([t, name, unit, key]) => ({ name, unit, key, quote: q(t) })),
        dxy: q(TV_DXY),
        krBonds: TV_KR_BONDS.map(([t, label, key]) => ({ label, key, quote: q(t) })),
        us10y: q(TV_US10Y),
    };
    if (!data.dxy && data.futures.every(f => !f.quote)) throw new Error('트레이딩뷰 값이 없어요');
    return data;
}

/* ---------- 한국 기준 금리 (직접 갱신) ---------- */

/**
 * 한국은행 기준 금리. 받아올 곳이 없어서(한국은행 API는 브라우저에서 막혀요) 코드에 적어둬요.
 * 1년에 8번 금융통화위원회가 정하니까, 결정이 있으면 여기를 고쳐요. (출처: 한국은행 ECOS 722Y001)
 *   바뀌었으면 rate·since·prev와 checked를, 그대로면 checked만 고쳐요.
 */
export const KR_BASE_RATE = {
    rate: 3.25,            // 지금 기준 금리 (%)
    since: '2026-11-26',   // 이 값이 적용된 날
    prev: 3.0,             // 바로 전 기준 금리 (%)
    checked: '2026-12-22', // 이 값이 맞는지 마지막으로 확인한 날
};

/** 금융통화위원회가 기준 금리를 정하는 날 (해마다 연말에 다음 해 일정이 나와요 → 끝에 덧붙여요) */
export const KR_RATE_MEETINGS = [
    '2027-01-14', '2027-02-25', '2027-04-09', '2027-05-27', '2027-07-15', '2027-08-26', '2027-10-15', '2027-11-25',
];

/**
 * 적어 둔 한국 기준 금리를 아직 믿어도 되는지
 *   마지막으로 확인한 뒤에 결정일이 왔으면 due(그 결정일), 아니면 next(다음 결정일).
 *   결정일을 다 지나 일정이 없으면 둘 다 null이에요.
 * @param {string} today - 'YYYY-MM-DD'
 * @returns {{ due: string | null, next: string | null }}
 */
export function krRateStatus(today, checked = KR_BASE_RATE.checked, meetings = KR_RATE_MEETINGS) {
    const due = meetings.filter(d => d > checked && d <= today).at(-1) ?? null;
    return { due, next: due ? null : meetings.find(d => d > today) ?? null };
}

/** 트로이온스 → 그램 (금 무게 단위) */
export const GRAMS_PER_OZ = 31.1034768;

/**
 * 출처 목록: 화면이 이 순서대로 불러오고, 실패하면 이름으로 알려줘요.
 * 금 원/g처럼 두 출처를 섞는 값은 화면이 둘 다 받은 뒤에 계산해요.
 */
export const SOURCES = {
    kr: { name: '국내 증시', load: () => loadIndices() },
    tv: { name: '트레이딩뷰 시세', load: loadTv },
    fx: { name: '환율', load: loadFx },
    fed: { name: '기준 금리', load: loadFed },
    treasury: { name: '국채 금리', load: loadTreasury },
    gold: { name: '금 시세', load: loadGold },
    upbit: { name: '업비트 시세', load: loadUpbit },
    binance: { name: '바이낸스 시세', load: loadBinance },
};
