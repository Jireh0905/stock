/**
 * fx-history.js — 지난 날짜의 달러-원 환율 (매수일 환율 찾기)
 *
 * 공개 환율 API(Frankfurter, 유럽중앙은행 기준)에서 고른 날짜의 환율을 받아요.
 *   - 주말·휴일이면 그 전 영업일 값을 주고, 실제 날짜(date)를 함께 알려줘요.
 *   - 1999-01-04부터 있어요. 미래 날짜는 없어요.
 *   - 국내 은행 고시 환율(매매기준율)과 몇 원 다를 수 있고, 증권사 환전 수수료는 들어 있지 않아요 → 대략값.
 * 한 번 받은 날짜는 기억해 둬서(이 탭이 열려 있는 동안) 다시 받지 않아요.
 */
import { netFetch } from './network.js';

/** 받을 수 있는 가장 이른 날짜 */
export const FX_FIRST_DATE = '1999-01-04';

/** 기억해 둔 값: 'YYYY-MM-DD' → Promise<{ rate, date }> (같은 날짜를 동시에 두 번 받지 않게 Promise로) */
const cache = new Map();

/** 오늘 'YYYY-MM-DD' (내 기기 시간) */
export function todayText() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * 날짜 확인 → 문제가 있으면 안내 글자, 괜찮으면 ''
 * @param {string} date - 'YYYY-MM-DD'
 */
export function fxDateError(date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) return '날짜를 골라 주세요';
    if (date < FX_FIRST_DATE) return '1999년 1월 4일부터 찾을 수 있어요';
    if (date > todayText()) return '미래 날짜는 환율이 없어요';
    return '';
}

/**
 * 고른 날짜의 달러-원 환율
 * @param {string} date - 'YYYY-MM-DD'
 * @returns {Promise<{ rate: number, date: string }>} date = 실제 환율 날짜 (주말·휴일이면 그 전 영업일)
 */
export function fxOnDate(date) {
    const bad = fxDateError(date);
    if (bad) return Promise.reject(new Error(bad));
    if (!cache.has(date)) {
        const job = (async () => {
            const res = await netFetch(`https://api.frankfurter.dev/v1/${date}?base=USD&symbols=KRW`); // 실패하면 연결 확인
            if (!res.ok) throw new Error(`환율 응답 ${res.status}`);
            const json = await res.json();
            const rate = json?.rates?.KRW;
            if (!(rate > 0) || !json.date) throw new Error('환율 값이 없어요');
            return { rate, date: json.date };
        })();
        cache.set(date, job);
        job.catch(() => cache.delete(date));   // 실패한 건 다음에 다시 받게
    }
    return cache.get(date);
}

/**
 * 여러 번 나눠 산 경우: 날짜별 달러 금액으로 가중 평균 환율
 * @param {Array<{ date: string, amount: number }>} buys - amount = 그날 산 달러 금액
 * @returns {Promise<{ rate: number, total: number, used: Array<{ date, amount, rate, fxDate }> }>}
 */
export async function averageFx(buys) {
    const rows = await Promise.all(buys.map(async (b) => {
        const { rate, date } = await fxOnDate(b.date);
        return { date: b.date, amount: b.amount, rate, fxDate: date };
    }));
    const total = rows.reduce((s, r) => s + r.amount, 0);
    const krw = rows.reduce((s, r) => s + r.amount * r.rate, 0);
    return { rate: krw / total, total, used: rows };
}

/** '2025-03-14' → '2025.3.14(금)' */
export function fxDateLabel(date) {
    const [y, m, d] = date.split('-').map(Number);
    const day = '일월화수목금토'[new Date(y, m - 1, d).getDay()];
    return `${y}.${m}.${d}(${day})`;
}
