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

/** 목표 만들기 방식: [키, 버튼 글자] */
export const TARGET_MODES = [['common', '같이 가진 종목만'], ['trim', '없는 종목 정리'], ['follow', '상위 종목 따라가기']];
/** [상위 N종목 따라가기]의 종목 수 · 따라가는 정도(%) 고르기 */
export const FOLLOW_N = [5, 10, 20];
export const FOLLOW_RATIO = [50, 100];

/**
 * 0.1% 단위로 맞추고 합계를 정확히 100.0으로 (차이는 가장 큰 칸에서).
 * 지금 비중이 아주 작아도 0이 되지 않게 0.1%는 남겨요 — 목표 0%는 비중 맞추기에서 "전량 매도"라서요.
 */
function tenths(weights, keepMin) {
    const t = weights.map((w, i) => Math.max(Math.round(w * 10), keepMin[i] && w > 0 ? 1 : 0));
    const diff = 1000 - t.reduce((n, x) => n + x, 0);
    if (t.length) t[t.indexOf(Math.max(...t))] += diff;
    return t.map(x => x / 10);
}

/**
 * 유명 포트폴리오 비율로 내 비중 맞추기 목표 만들기
 *   common: 같이 가진 종목들의 지금 비중 합은 그대로 두고, 그 안의 비율만 그쪽처럼 나눠요. 나머지는 지금 비중 그대로.
 *   trim  : 그쪽과 같은 시장의 내 종목 비중 합을 같이 가진 종목에만 그쪽 비율로 나누고, 그쪽에 없는 같은 시장 종목은 0% (전량 매도).
 *   follow: 그쪽 상위 N종목(같은 시장, 사려는 종목 = 후보 포함)으로 같은 시장 비중을 다시 나눠요 (3-B).
 *           목표 = (1 − α) × 지금 비중 + α × (같은 시장 비중 합 × 그쪽 상위 N 안 비율). α = 따라가는 정도 (0.5 / 1)
 *           α = 1이면 상위 N에 없는 내 같은 시장 종목은 0% (전량 매도). 내게 없는 상위 종목은 새로 살 후보(picks)가 돼요.
 *   다른 시장 종목과 주식 외 자산은 모두 지금 비중 그대로예요. 지금 있는 후보(it.pick)는 새로 만들면서 버려요 (follow는 다시 골라요).
 * @param {{ items: Array<{ key, name, kind, curPct, pick? }> }} base - portfolio/rebalance.js itemsOf 결과 (비중 맞추기 범위)
 * @param {object} d - data/gurus/<id>.json
 * @param {'common' | 'trim' | 'follow'} mode
 * @param {{ n?: number, ratio?: number, canPick?: (key: string) => boolean }} [opt] - follow: 종목 수, 따라가는 정도(%), 후보로 살 수 있는 종목인지 (종목 목록에 있어야 시세를 받아요)
 * @returns {{ targets, rows: Array<{ key, name, cur, target, touched, isNew }>, common: number, picks: string[], cover?: number } | null}
 *   picks: 새로 살 후보 종목 키 · cover: 고른 상위 N종목이 그쪽에서 차지하는 비중 % · 만들 수 없으면 null
 */
export function targetsFrom(base, d, mode, opt = {}) {
    const w = theirWeights(d);
    const items = base.items.filter(it => !it.pick);
    const inMarket = (it) => it.kind === d.market;
    if (mode === 'follow') return follow(items, d, inMarket, opt);
    const isCommon = (it) => inMarket(it) && w[it.key] > 0;
    const common = items.filter(isCommon);
    if (!common.length) return null;
    const pool = (mode === 'trim' ? items.filter(inMarket) : common).reduce((n, it) => n + it.curPct, 0);
    const wSum = common.reduce((n, it) => n + w[it.key], 0);
    const raw = items.map(it => {
        if (isCommon(it)) return (pool * w[it.key]) / wSum;
        if (mode === 'trim' && inMarket(it)) return 0;
        return it.curPct;
    });
    // 지금 비중 그대로 두는 칸은 0으로 내려가지 않게 (같이 가진 종목도 0이 되면 안 돼요)
    const keep = items.map(it => !(mode === 'trim' && inMarket(it) && !isCommon(it)));
    return finish(items, raw, keep, (it) => isCommon(it) || (mode === 'trim' && inMarket(it)), [], common.length);
}

/** [상위 N종목 따라가기] */
function follow(items, d, inMarket, { n = 10, ratio = 100, canPick = () => true } = {}) {
    const a = Math.min(Math.max(ratio, 0), 100) / 100;
    const pool = items.filter(inMarket).reduce((s, it) => s + it.curPct, 0);
    if (!(pool > 0)) return null;   // 같은 시장 종목이 하나도 없으면 나눌 비중이 없어요
    const held = new Map(items.map(it => [it.key, it]));
    const top = [];
    for (const h of d.holdings ?? []) {
        if (top.length >= n) break;
        if (!h.k || !h.k.startsWith(`${d.market}:`) || top.some(x => x.key === h.k)) continue;
        if (!held.has(h.k) && !canPick(h.k)) continue;   // 종목 목록에 없어 시세를 못 받는 종목은 건너뛰고 다음 종목
        top.push({ key: h.k, name: h.n, p: h.p });
    }
    if (!top.length) return null;
    const pSum = top.reduce((s, x) => s + x.p, 0);
    const newOnes = top.filter(x => !held.has(x.key));
    const all = [...items, ...newOnes.map(x => ({ key: x.key, name: x.name, kind: d.market, curPct: 0, isNew: true }))];
    const topW = new Map(top.map(x => [x.key, (pool * x.p) / pSum]));
    const raw = all.map(it => (inMarket(it) ? (1 - a) * it.curPct + a * (topW.get(it.key) ?? 0) : it.curPct));
    // 0이 되는 건 a = 1일 때 상위 N 밖 내 같은 시장 종목뿐 (의도한 전량 매도). 나머지는 0.1%를 남겨요
    const keep = all.map(it => !(a >= 1 && inMarket(it) && !topW.has(it.key)));
    const res = finish(all, raw, keep, inMarket, newOnes.map(x => x.key), top.filter(x => held.has(x.key)).length);
    res.cover = pSum;
    return res;
}

function finish(items, raw, keep, touched, picks, common) {
    const t = tenths(raw, keep);
    const targets = Object.fromEntries(items.map((it, i) => [it.key, t[i]]));
    const rows = items.map((it, i) => ({
        key: it.key, name: it.name, cur: it.curPct, target: t[i], touched: touched(it), isNew: !!it.isNew,
    })).sort((a, b) => (b.touched - a.touched) || (b.target - a.target) || (b.cur - a.cur));
    return { targets, rows, common, picks };
}
