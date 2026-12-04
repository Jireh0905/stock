/**
 * portfolio/assets.js — 주식 외 자산 (펀드·CMA·채권·금·코인·예금·적금) 계산 (화면과 떨어진 순수 계산)
 *
 * 보유 종목(holdings)은 국내·미국 주식 전제(매도 시뮬레이션·배당·섹터·세금)라 섞지 않고 따로 담아요.
 * 합계·비중·자산 추이에만 더해요. MFC로 치면 CArray<CStock> 옆에 CArray<CAsset>을 하나 더 둔 거예요.
 *
 * 계산 방식 3가지
 *   시세형    금(g)·코인 — 수량 × 지금 시세 (금: 국제 시세 $/온스 × 기준 환율 ÷ 31.1035 / 코인: 업비트 원화)
 *   계산형    예금·적금 — 넣은 돈 + 오늘까지 쌓인 이자(세후). 단리 또는 월복리, 이자 과세 15.4% / 9.5% / 0%
 *   평가금액형 펀드·CMA·채권·기타 — 원금과 지금 평가금액을 직접 넣어요 (원 또는 달러)
 *
 * 자산 = { id, type, name, addedAt, ... }
 *   gold:    qty(g), avg(원/g)
 *   coin:    code('BTC'), qty(개), avg(원)
 *   deposit: principal(원), rate(연 %), start, end('YYYY-MM-DD'), comp('simple'|'monthly'), tax('normal'|'pref'|'free')
 *   saving:  monthly(월 납입 원), start, months, rate, comp, tax
 *   value:   kind('fund'|'cma'|'bond'|'etc'), cur('krw'|'usd'), principal, value, valueAt('YYYY-MM-DD' 평가금액을 넣은 날),
 *            src?(캡처 글자로 담았을 때 캡처 이름 — 이름을 고쳐도 다음 붙여넣기에서 같은 자산으로 찾아요)
 */

/** 자산 종류: [type, 이름] (도넛 묶음 이름은 groupOf) */
export const ASSET_TYPES = [
    ['value', '펀드·CMA·채권·기타'],
    ['deposit', '예금'],
    ['saving', '적금'],
    ['gold', '금'],
    ['coin', '코인'],
];

/** 평가금액형 세부 종류 */
export const VALUE_KINDS = [['fund', '펀드'], ['cma', 'CMA'], ['bond', '채권'], ['etc', '기타']];

/** 이자 과세: [키, 글자, 세율 %] */
export const TAXES = [['normal', '일반 15.4%', 15.4], ['pref', '세금우대 9.5%', 9.5], ['free', '비과세', 0]];

/** 업비트 원화 마켓에서 자주 쓰는 코인 (목록에 없으면 코드를 직접 넣어요) */
export const COINS = [['BTC', '비트코인'], ['ETH', '이더리움'], ['XRP', '리플'], ['SOL', '솔라나'], ['DOGE', '도지코인'], ['ADA', '에이다'], ['USDT', '테더']];

/** 1 트로이온스 = 31.1035g (금 국제 시세는 온스당 달러) */
export const OZ = 31.1035;

/** 자산 종류 이름 (목록 꼬리표·도넛 묶음) */
export function groupOf(a) {
    if (a.type === 'value') return VALUE_KINDS.find(k => k[0] === a.kind)?.[1] ?? '기타';
    if (a.type === 'deposit' || a.type === 'saving') return '예금·적금';
    return a.type === 'gold' ? '금' : '코인';
}

/** 시세 저장 이름 (portfolio-store quotes) — 시세형만 */
export const assetQuoteKey = (a) => (a.type === 'gold' ? 'gold:XAU' : a.type === 'coin' ? `coin:${a.code}` : null);

/* ---------- 날짜 ---------- */

const DAY = 86400000;
const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const isoOf = (t) => new Date(t).toISOString().slice(0, 10);
const days = (a, b) => Math.round((parse(b) - parse(a)) / DAY);

/** 'YYYY-MM-DD'에 n달 더하기 (말일은 그 달 말일로: 1/31 + 1달 = 2/28) */
export function addMonths(s, n) {
    const [y, m, d] = s.split('-').map(Number);
    const first = new Date(Date.UTC(y, m - 1 + n, 1));
    const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    return isoOf(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(d, last)));
}

export const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(parse(s));

/* ---------- 예금·적금 이자 ---------- */

const taxRate = (tax) => (TAXES.find(t => t[0] === tax)?.[2] ?? 15.4) / 100;

/**
 * 원금 p를 y년(소수) 맡겼을 때 세전 이자
 * 단리: p × 이율 × 기간 / 월복리: p × ((1 + 이율/12)^(12 × 기간) − 1)
 */
function interestOf(p, rate, years, comp) {
    if (!(years > 0)) return 0;
    const r = rate / 100;
    return comp === 'monthly' ? p * ((1 + r / 12) ** (12 * years) - 1) : p * r * years;
}

/**
 * 예금·적금: 날짜 d에 넣은 돈과 세전 이자
 * 적금은 가입일부터 매달 같은 날 납입 (기간 개월 수만큼), 회차마다 그 돈이 맡겨진 기간만큼 이자.
 * @returns {{ paid, interest, end }} end: 만기일
 */
export function savingAt(a, d) {
    if (a.type === 'deposit') {
        const until = d < a.end ? d : a.end;
        const y = Math.max(0, days(a.start, until)) / 365;
        return { paid: d < a.start ? 0 : a.principal, interest: interestOf(a.principal, a.rate, y, a.comp), end: a.end };
    }
    const end = addMonths(a.start, a.months);
    const until = d < end ? d : end;
    let paid = 0;
    let interest = 0;
    for (let k = 0; k < a.months; k++) {
        const at = addMonths(a.start, k);
        if (at > until) break;
        paid += a.monthly;
        interest += interestOf(a.monthly, a.rate, days(at, until) / 365, a.comp);
    }
    return { paid, interest, end };
}

/** 만기에 받는 돈 (세후) */
export function maturityOf(a) {
    const end = a.type === 'deposit' ? a.end : addMonths(a.start, a.months);
    const m = savingAt(a, end);
    return { end, paid: m.paid, interest: m.interest, tax: m.interest * taxRate(a.tax), receive: m.paid + m.interest * (1 - taxRate(a.tax)) };
}

/* ---------- 평가 ---------- */

/**
 * 자산 한 개 평가 (모두 원화)
 * @param {object} a - 자산
 * @param {Record<string, object>} quotes - portfolio-store quotes ('gold:XAU' → { price($/oz) }, 'coin:BTC' → { price, prev })
 * @param {number} fx - 기준 환율
 * @param {string} today - 'YYYY-MM-DD'
 * @returns {{ a, group, valueKrw, costKrw, plKrw, rate, todayKrw, noQuote, price?, unit?, interest?, tax?, matured?, stale? }}
 */
export function evalAsset(a, quotes, fx, today) {
    const row = { a, group: groupOf(a), valueKrw: 0, costKrw: 0, plKrw: 0, rate: 0, todayKrw: 0, noQuote: false };
    if (a.type === 'gold' || a.type === 'coin') {
        const q = quotes[assetQuoteKey(a)];
        const per = a.type === 'gold' ? (q?.price > 0 ? (q.price * fx) / OZ : null) : (q?.price > 0 ? q.price : null);
        row.noQuote = !(per > 0);
        row.price = per ?? a.avg;
        row.costKrw = a.avg * a.qty;
        row.valueKrw = row.price * a.qty;
        if (a.type === 'coin' && q?.prev > 0 && !row.noQuote) row.todayKrw = (q.price - q.prev) * a.qty;
    } else if (a.type === 'deposit' || a.type === 'saving') {
        const s = savingAt(a, today);
        const tax = s.interest * taxRate(a.tax);
        Object.assign(row, { costKrw: s.paid, valueKrw: s.paid + s.interest - tax, interest: s.interest, tax, matured: today >= s.end, end: s.end });
    } else {
        const k = a.cur === 'usd' ? fx : 1;
        row.costKrw = a.principal * k;
        row.valueKrw = a.value * k;
        row.stale = a.valueAt ? days(a.valueAt, today) : null;   // 평가금액을 넣은 지 며칠
    }
    row.plKrw = row.valueKrw - row.costKrw;
    row.rate = row.costKrw ? (row.plKrw / row.costKrw) * 100 : 0;
    return row;
}

/**
 * 주식 외 자산 모두 평가 + 합계
 * @returns {{ rows, total: { valueKrw, costKrw, plKrw, todayKrw, count, noQuote } }}
 */
export function evaluateAssets(assets, quotes, fx, today) {
    const rows = assets.map(a => evalAsset(a, quotes, fx, today));
    const sum = (k) => rows.reduce((n, r) => n + r[k], 0);
    return {
        rows,
        total: {
            valueKrw: sum('valueKrw'), costKrw: sum('costKrw'), plKrw: sum('plKrw'), todayKrw: sum('todayKrw'),
            count: rows.length, noQuote: rows.filter(r => r.noQuote).length,
        },
    };
}

/**
 * 주식 평가(calc.evaluate) + 주식 외 자산 → 요약·도넛에 쓸 합계
 * 주식만 있으면 그대로예요. stockValue·assetValue로 나눠 보여줘요.
 */
export function mergeTotals(ev, av) {
    const t = ev.total;
    const o = av.total;
    const valueKrw = t.valueKrw + o.valueKrw;
    const costKrw = t.costKrw + o.costKrw;
    const todayKrw = t.todayKrw + o.todayKrw;
    return {
        ...t,
        valueKrw, costKrw,
        plKrw: valueKrw - costKrw,
        rate: costKrw ? (valueKrw / costKrw - 1) * 100 : 0,
        todayKrw,
        todayRate: valueKrw - todayKrw ? (todayKrw / (valueKrw - todayKrw)) * 100 : 0,
        stockValue: t.valueKrw, stockPl: t.plKrw,
        assetValue: o.valueKrw, assetPl: o.plKrw, assetCount: o.count,
        noQuote: t.noQuote + o.noQuote,
    };
}

/* ---------- 입력칸 → 자산 ---------- */

/**
 * 담기·고치기 칸 글자 → 자산 값 또는 { error }
 * @param {string} type
 * @param {object} v - 칸 글자 { name, qty, avg, code, principal, rate, start, end, months, monthly, comp, tax, kind, cur, value }
 * @param {(s: string) => number} parseNumber
 * @param {string} today
 */
export function readAsset(type, v, parseNumber, today) {
    const n = (k) => parseNumber(v[k] ?? '');
    const name = String(v.name ?? '').trim();
    if (type === 'gold') {
        if (!(n('qty') > 0)) return { error: '보유량(g)을 넣어 주세요' };
        if (!(n('avg') > 0)) return { error: '1g 평균 매입가를 넣어 주세요' };
        return { type, name: name || '금', qty: n('qty'), avg: n('avg') };
    }
    if (type === 'coin') {
        const code = String(v.code ?? '').trim().toUpperCase();
        if (!/^[A-Z0-9]{2,10}$/.test(code)) return { error: '코인 코드를 넣어 주세요 (업비트 원화 마켓, 예: BTC)' };
        if (!(n('qty') > 0)) return { error: '보유 수량을 넣어 주세요' };
        if (!(n('avg') > 0)) return { error: '평균 매수가(원)를 넣어 주세요' };
        return { type, name: name || COINS.find(c => c[0] === code)?.[1] || code, code, qty: n('qty'), avg: n('avg') };
    }
    if (type === 'deposit' || type === 'saving') {
        const rate = n('rate');
        const comp = v.comp === 'monthly' ? 'monthly' : 'simple';
        const tax = TAXES.some(t => t[0] === v.tax) ? v.tax : 'normal';
        if (!isDate(v.start)) return { error: '가입일을 넣어 주세요' };
        if (!(rate >= 0) || rate > 100 || String(v.rate ?? '').trim() === '') return { error: '연 이율(%)을 넣어 주세요' };
        if (type === 'deposit') {
            if (!(n('principal') > 0)) return { error: '맡긴 돈(원금)을 넣어 주세요' };
            if (!isDate(v.end) || v.end <= v.start) return { error: '만기일을 가입일 뒤로 넣어 주세요' };
            return { type, name: name || '예금', principal: n('principal'), rate, start: v.start, end: v.end, comp, tax };
        }
        const months = n('months');
        if (!(n('monthly') > 0)) return { error: '월 납입액을 넣어 주세요' };
        if (!Number.isInteger(months) || months < 1 || months > 600) return { error: '기간(개월)을 넣어 주세요' };
        return { type, name: name || '적금', monthly: n('monthly'), months, rate, start: v.start, comp, tax };
    }
    // 평가금액형
    const kind = VALUE_KINDS.some(k => k[0] === v.kind) ? v.kind : 'fund';
    if (!name) return { error: '이름을 넣어 주세요 (예: OO 펀드, CMA)' };
    if (!(n('principal') > 0)) return { error: '원금(넣은 돈)을 넣어 주세요' };
    if (!(n('value') >= 0) || String(v.value ?? '').trim() === '') return { error: '지금 평가금액을 넣어 주세요' };
    return { type: 'value', name, kind, cur: v.cur === 'usd' ? 'usd' : 'krw', principal: n('principal'), value: n('value'), valueAt: isDate(v.valueAt) ? v.valueAt : today };
}

/** 자산 → 칸 글자 (고치기 칸 처음 값) */
export function textsOf(a, textOf) {
    const t = (x) => (x > 0 ? textOf(x) : x === 0 ? '0' : '');
    switch (a.type) {
        case 'gold': return { name: a.name, qty: t(a.qty), avg: t(a.avg) };
        case 'coin': return { name: a.name, code: a.code, qty: t(a.qty), avg: t(a.avg) };
        case 'deposit': return { name: a.name, principal: t(a.principal), rate: String(a.rate), start: a.start, end: a.end, comp: a.comp, tax: a.tax };
        case 'saving': return { name: a.name, monthly: t(a.monthly), months: String(a.months), rate: String(a.rate), start: a.start, comp: a.comp, tax: a.tax };
        default: return { name: a.name, kind: a.kind, cur: a.cur, principal: t(a.principal), value: t(a.value), valueAt: a.valueAt };
    }
}
