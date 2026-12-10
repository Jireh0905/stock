/**
 * tools/price-relay/worker.js — 날짜별 종가 중계 서버 (Cloudflare Workers)
 *
 * 왜 필요한가요?
 *   네이버는 날짜별 시세를 브라우저(다른 사이트)에서 읽지 못하게 막아요 (CORS).
 *   서버에서는 막지 않아서, 이 작은 서버가 대신 받아 우리 사이트에 넘겨줘요.
 *   MFC로 치면 클라이언트(앱)와 네이버 사이에 두는 중간 서버예요.
 *
 * 주소 (모두 GET, 날짜는 YYYYMMDD)
 *   /kr/005930?from=20210101&to=20261204              국내 주식·ETF
 *   /us/AAPL?exchange=NASDAQ&from=20210101&to=...     미국 (네이버 코드는 이 서버가 찾아요)
 * 응답
 *   { code: '005930' | 'AAPL.O', rows: [['2021-01-04', 83000], ...] }   ← 오래된 날부터, 종가만
 *   없는 종목은 rows: [] / 잘못된 요청은 { error } (400 주소 모양, 405 GET 아님, 502 네이버 실패) / 허용 안 된 출처는 글자 'forbidden' (403)
 *
 * 안전장치
 *   - 우리 사이트와 로컬 개발 주소에서 온 요청만 받아요 (ALLOW).
 *   - 네이버 차트·검색 주소만 불러요. 아무 주소나 대신 받아주는 데 쓸 수 없어요.
 *   - 같은 요청은 6시간 동안 Cloudflare가 기억해서 네이버에 덜 물어봐요.
 * 비밀값이 없어서 공개 저장소에 둬도 괜찮아요.
 *
 * 배포: Cloudflare 대시보드 → Workers → 만들기 → 코드 편집에 이 파일 내용을 붙여 넣고 [배포].
 * 로컬 시험은 serve.py가 같은 주소를 흉내 내요 (/relay/kr/…, /relay/us/…).
 */

const ALLOW = ['https://jireh0905.github.io', 'http://localhost:8000', 'http://127.0.0.1:8000'];
const CACHE_SEC = 6 * 3600;
const UA = { 'User-Agent': 'Mozilla/5.0 (price-relay)' };

const json = (body, status, origin) => new Response(JSON.stringify(body), {
    status,
    headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': origin,
        'Cache-Control': `public, max-age=${status === 200 ? CACHE_SEC : 60}`,
        Vary: 'Origin',
    },
});

const ymd = (s) => /^\d{8}$/.test(s ?? '');
const iso = (d) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;

/** 네이버 차트 → [[날짜, 종가]] (없으면 []) */
async function chart(kind, code, from, to) {
    const url = `https://api.stock.naver.com/chart/${kind}/item/${encodeURIComponent(code)}/day?startDateTime=${from}0000&endDateTime=${to}0000`;
    const res = await fetch(url, { headers: UA });
    if (!res.ok) throw new Error(`naver ${res.status}`);
    const list = await res.json();
    if (!Array.isArray(list)) return [];
    return list
        .filter(x => ymd(x?.localDate) && x.closePrice > 0)
        .map(x => [iso(x.localDate), x.closePrice])
        .sort((a, b) => a[0].localeCompare(b[0]));
}

/** 미국 종목 → 네이버 코드 후보 (검색 먼저, 그다음 거래소 규칙) */
async function usCodes(code, exchange) {
    const flat = code.replace(/[.\- ]/g, '');
    const out = [];
    try {
        const res = await fetch(`https://ac.stock.naver.com/ac?q=${encodeURIComponent(flat)}&target=stock`, { headers: UA });
        const items = (await res.json())?.items ?? [];
        for (const it of items) {
            if (it?.nationCode === 'USA' && String(it.code).replace(/[.\- ]/g, '').toUpperCase() === flat.toUpperCase() && it.reutersCode) out.push(it.reutersCode);
        }
    } catch { /* 검색이 안 되면 규칙으로 */ }
    // 클래스 주식 'BRK.B' → 네이버 'BRKb'
    const base = code.includes('.') ? code.replace(/\.([A-Z])$/, (_, c) => c.toLowerCase()) : code;
    const rule = { NASDAQ: ['.O', ''], NYSE: ['', '.N'], AMEX: ['.K', '', '.A'], CBOE: ['', '.K', '.Z'] }[exchange] ?? ['', '.O', '.K', '.N'];
    for (const s of rule) out.push(base + s);
    return [...new Set(out)];
}

export default {
    async fetch(req, env, ctx) {
        const origin = req.headers.get('Origin') ?? '';
        if (!ALLOW.includes(origin)) return new Response('forbidden', { status: 403 });
        if (req.method === 'OPTIONS') {
            return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Max-Age': '86400' } });
        }
        if (req.method !== 'GET') return json({ error: 'GET만 받아요' }, 405, origin);

        const url = new URL(req.url);
        const m = /^\/(kr|us)\/([A-Za-z0-9.\-]{1,12})$/.exec(url.pathname);
        const from = url.searchParams.get('from'), to = url.searchParams.get('to');
        if (!m || !ymd(from) || !ymd(to) || from > to) return json({ error: '주소 모양이 달라요' }, 400, origin);

        // 같은 요청은 Cloudflare 캐시에서 (Origin마다 따로)
        const cache = caches.default;
        const key = new Request(`${url.origin}${url.pathname}${url.search}&o=${encodeURIComponent(origin)}`);
        const hit = await cache.match(key);
        if (hit) return hit;

        const [, kind, raw] = m;
        let res;
        try {
            if (kind === 'kr') {
                const code = raw.toUpperCase();
                res = json({ code, rows: await chart('domestic', code, from, to) }, 200, origin);
            } else {
                const code = raw.toUpperCase();
                let found = { code: null, rows: [] };
                for (const c of await usCodes(code, url.searchParams.get('exchange') ?? '')) {
                    const rows = await chart('foreign', c, from, to);
                    if (rows.length) { found = { code: c, rows }; break; }
                }
                res = json(found, 200, origin);
            }
        } catch (err) {
            return json({ error: `네이버에서 받지 못했어요 (${err.message})` }, 502, origin);
        }
        ctx.waitUntil(cache.put(key, res.clone()));
        return res;
    },
};
