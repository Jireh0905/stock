/**
 * famous/compare.js — 내 포트폴리오와 유명 포트폴리오 비교 (화면과 떨어진 순수 계산)
 *
 * 내 비중: 내 포트폴리오 보유 종목을 원화로 평가한 값 (portfolio/calc.js evaluate의 rows).
 *   주식 외 자산(펀드·예금·금 등)은 빼요 — 13F·국민연금 자료도 주식만 담아서 같은 바구니로 맞춰요.
 * 범위: 'same' = 그쪽과 같은 시장 종목만 (13F → 내 미국 주식, 국민연금 국내 → 내 국내 주식) / 'all' = 내 주식 전체
 * 겹침 % = 종목마다 (내 비중, 그쪽 비중) 중 작은 값을 더한 것. 100%면 똑같은 포트폴리오, 0%면 겹치는 종목이 없어요.
 * 종목 키는 'us:AAPL'·'kr:005930' (유명 포트폴리오 자료의 w·holdings의 k와 같아요).
 * 내 ETF는 안에 담긴 종목을 몰라서 ETF 한 종목으로 맞춰요 (그쪽도 같은 ETF를 가졌을 때만 겹쳐요).
 */

/** 같은 시장만 고를 때 쓰는 종목 종류 */
const KIND_OF = { us: 'us', kr: 'kr' };

/**
 * 내 비중
 * @param {Array} rows - evaluate().rows
 * @param {'same' | 'all'} scope
 * @param {'us' | 'kr'} market - 그쪽 시장
 * @returns {{ items: Array<{ key, name, value, pct, h }>, total: number }}
 */
export function myWeights(rows, scope, market) {
    const list = rows.filter(r => r.valueKrw > 0 && (scope === 'all' || r.h.kind === KIND_OF[market]));
    const total = list.reduce((n, r) => n + r.valueKrw, 0);
    const byKey = new Map();
    for (const r of list) {
        const key = `${r.h.kind}:${r.h.code}`;
        const x = byKey.get(key) ?? { key, name: r.h.name, value: 0, h: r.h };
        x.value += r.valueKrw;
        byKey.set(key, x);
    }
    const items = [...byKey.values()].map(x => ({ ...x, pct: total ? (x.value / total) * 100 : 0 }));
    items.sort((a, b) => b.pct - a.pct);
    return { items, total };
}

/** 그쪽 비중 표: 모든 종목 비중 w (없으면 상위 holdings로) */
function theirWeights(d) {
    if (d.w && typeof d.w === 'object') return d.w;
    const w = {};
    for (const h of d.holdings ?? []) if (h.k) w[h.k] = (w[h.k] ?? 0) + h.p;
    return w;
}

/**
 * 비교
 * @param {{ items: Array }} mine - myWeights 결과
 * @param {object} d - data/gurus/<id>.json
 * @param {(item) => string | null} [sectorOfMine] - 내 종목 → 섹터 이름(한글, 내 포트폴리오 [섹터별]과 같은 글자), 아직 모르면 null
 * @param {(s: string) => string} [labelOf] - 그쪽 섹터 키(트레이딩뷰 영문·'ETF'·'') → 같은 한글 이름
 * @returns {{ overlap, common, onlyMine, missing, sectors: Array | null }}
 *   common: [{ key, name, my, their }] (내 비중 큰 순서) · onlyMine: [{ key, name, my }]
 *   missing: 그쪽 상위 종목 중 나에게 없는 것 [{ key, name, their, s }] (최대 10개)
 *   sectors: [{ label, my, their }] (둘 중 큰 비중 순서) — 내 섹터를 하나라도 모르면 null (받는 중)
 */
export function compare(mine, d, sectorOfMine, labelOf = (s) => s) {
    const w = theirWeights(d);
    const myKeys = new Set(mine.items.map(x => x.key));
    const common = [], onlyMine = [];
    let overlap = 0;
    for (const x of mine.items) {
        const their = w[x.key];
        if (their > 0) {
            common.push({ key: x.key, name: x.name, my: x.pct, their });
            overlap += Math.min(x.pct, their);
        } else {
            onlyMine.push({ key: x.key, name: x.name, my: x.pct });
        }
    }
    const missing = (d.holdings ?? []).filter(h => !h.k || !myKeys.has(h.k)).slice(0, 10)
        .map(h => ({ key: h.k, name: h.n, their: h.p, s: h.s }));

    let sectors = null;
    if (sectorOfMine && d.sectors?.length) {
        const my = {};
        let known = true;
        for (const x of mine.items) {
            const s = sectorOfMine(x);
            if (s == null) { known = false; break; }
            my[s] = (my[s] ?? 0) + x.pct;
        }
        if (known) {
            const their = {};
            for (const s of d.sectors) their[labelOf(s.s)] = (their[labelOf(s.s)] ?? 0) + s.p;
            sectors = [...new Set([...Object.keys(my), ...Object.keys(their)])]
                .map(label => ({ label, my: my[label] ?? 0, their: their[label] ?? 0 }))
                .filter(x => x.my >= 0.05 || x.their >= 0.05)
                .sort((a, b) => Math.max(b.my, b.their) - Math.max(a.my, a.their));
        }
    }
    return { overlap: Math.min(overlap, 100), common, onlyMine, missing, sectors };
}
