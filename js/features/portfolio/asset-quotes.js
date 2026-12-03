/**
 * portfolio/asset-quotes.js — 주식 외 자산 시세 받기 (금·코인)
 *
 * 시장 지표 화면과 같은 곳에서 받아요 (features/fx/sources.js).
 *   금: gold-api.com 국제 현물 ($/트로이온스) → assets.js에서 기준 환율로 원/g
 *   코인: 업비트 원화 마켓 (여러 코인을 한 번에). 업비트는 10초에 한 번만 받아줘서 시장 지표와 같은 줄을 써요.
 */
import { loadGold, upbitJson } from '../fx/sources.js';
import { assetQuoteKey } from './assets.js';

/**
 * @param {Array} assets - 주식 외 자산
 * @returns {Promise<{ fresh: Record<string, object>, errors: string[] }>} fresh: 'gold:XAU' → { price, time } / 'coin:BTC' → { price, prev, time }
 */
export async function loadAssetQuotes(assets) {
    const gold = assets.some(a => a.type === 'gold');
    const coins = [...new Set(assets.filter(a => a.type === 'coin').map(a => a.code))];
    const fresh = {};
    const errors = [];
    const [g, c] = await Promise.allSettled([
        gold ? loadGold() : null,
        coins.length ? upbitJson(`https://api.upbit.com/v1/ticker?markets=${coins.map(x => `KRW-${x}`).join(',')}`) : null,
    ]);
    if (g.status === 'fulfilled' && g.value) fresh[assetQuoteKey({ type: 'gold' })] = { price: g.value.price, time: g.value.time };
    else if (g.status === 'rejected') { errors.push('금 시세를 못 받았어요'); console.warn('[포트폴리오] 금 시세:', g.reason); }
    if (c.status === 'fulfilled' && Array.isArray(c.value)) {
        for (const t of c.value) {
            const code = String(t.market ?? '').replace(/^KRW-/, '');
            if (t.trade_price > 0) fresh[`coin:${code}`] = { price: t.trade_price, prev: t.prev_closing_price ?? null, time: t.trade_timestamp ?? Date.now() };
        }
    } else if (c.status === 'rejected') {
        // 업비트에 없는 코드가 하나라도 있으면 통째로 404 → 하나씩 다시 (없는 코드만 시세 없음으로)
        if (/404/.test(c.reason?.message ?? '') && coins.length > 1) {
            for (const code of coins) {
                try {
                    const [t] = await upbitJson(`https://api.upbit.com/v1/ticker?markets=KRW-${code}`);
                    if (t?.trade_price > 0) fresh[`coin:${code}`] = { price: t.trade_price, prev: t.prev_closing_price ?? null, time: t.trade_timestamp ?? Date.now() };
                } catch { errors.push(`업비트에 ${code} 원화 마켓이 없어요`); }
            }
        } else {
            errors.push(/404/.test(c.reason?.message ?? '') ? `업비트에 ${coins[0]} 원화 마켓이 없어요` : '코인 시세를 못 받았어요');
            console.warn('[포트폴리오] 코인 시세:', c.reason);
        }
    }
    return { fresh, errors };
}
