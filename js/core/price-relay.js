/**
 * price-relay.js — 날짜별 종가 받기 (우리 중계 서버를 거쳐 네이버에서)
 *
 * 네이버는 날짜별 시세를 브라우저에서 읽지 못하게 막아서(CORS), 작은 중계 서버가 대신 받아줘요.
 *   사이트(github.io): Cloudflare Workers (tools/price-relay/worker.js를 배포한 주소)
 *   localhost: serve.py가 같은 일을 해요 (/relay/…)
 * 중계 주소가 비어 있으면(아직 배포 전) 날짜별 시세 없이 기준점 추정으로만 동작해요.
 *
 * 응답: { code, rows: [['2021-01-04', 83000], ...] } (오래된 날부터, 종가만, 그 종목 통화)
 */
import { netFetch } from './network.js';

/** Cloudflare Workers 주소 (tools/price-relay/worker.js를 배포한 곳, 끝에 / 없이) */
const WORKER_URL = 'https://jireh-price.wolfcouple.workers.dev';

const local = ['localhost', '127.0.0.1'].includes(location.hostname);
const BASE = local ? '/relay' : WORKER_URL;

/** 중계를 쓸 수 있나요 */
export const hasRelay = () => !!BASE;

const TIMEOUT = 20000;
const compact = (iso) => iso.replace(/-/g, '');

/**
 * 종목 하나의 날짜별 종가
 * @param {{ kind: 'kr'|'us', code: string, exchange?: string }} s
 * @param {string} from - 'YYYY-MM-DD' (이날 포함)
 * @param {string} to - 'YYYY-MM-DD' (이날 포함)
 * @returns {Promise<{ code: string|null, rows: Array<[string, number]> }>}
 */
export async function fetchDaily(s, from, to) {
    if (!BASE) throw new Error('중계 주소가 없어요');
    const q = `from=${compact(from)}&to=${compact(to)}${s.kind === 'us' && s.exchange ? `&exchange=${encodeURIComponent(s.exchange)}` : ''}`;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TIMEOUT);
    try {
        const res = await netFetch(`${BASE}/${s.kind}/${encodeURIComponent(s.code)}?${q}`, { signal: ctl.signal });
        const body = await res.json().catch(() => null);
        if (!res.ok) throw new Error(body?.error ?? `중계 응답 ${res.status}`);
        if (!Array.isArray(body?.rows)) throw new Error('중계 응답 모양이 달라요');
        return { code: body.code ?? null, rows: body.rows.filter(r => typeof r?.[0] === 'string' && r[1] > 0) };
    } finally {
        clearTimeout(timer);
    }
}
