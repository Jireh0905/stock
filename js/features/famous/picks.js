/**
 * famous/picks.js — 사려는 종목(후보) 모양 만들기
 *
 * [상위 N종목 따라가기]로 새로 살 종목은 종목 목록(data/stocks.json·us-stocks.json)에 있어야 해요.
 * 그래야 내 포트폴리오가 시세를 받을 수 있어요 (미국은 거래소가 있어야 트레이딩뷰에 물을 수 있어요).
 * 유명 포트폴리오 화면과 내 포트폴리오 비중 맞추기([유명 포트폴리오 비율로…])가 같이 써요.
 */
import { loadStockList } from '../../core/stock-search.js';

/**
 * @param {'kr' | 'us'} market
 * @returns {Promise<{ canPick: (key: string) => boolean, pickOf: (key: string) => object | null }>}
 *   pickOf: 'us:AAPL' → { kind, code, name, en, exchange, type } (국내는 { kind, code, name, market })
 */
export async function pickTools(market) {
    const list = await loadStockList(market);
    const byCode = new Map(list.items.map(s => [s.code, s]));
    const find = (key) => {
        const [kind, code] = String(key).split(':');
        return kind === market ? byCode.get(code) ?? null : null;
    };
    return {
        canPick: (key) => !!find(key),
        pickOf: (key) => {
            const s = find(key);
            if (!s) return null;
            return market === 'us'
                ? { kind: 'us', code: s.code, name: s.name, en: s.en, exchange: s.exchange, type: s.type }
                : { kind: 'kr', code: s.code, name: s.name, market: s.market };
        },
    };
}
