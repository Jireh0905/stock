/**
 * paste-import.js — 캡처에서 복사한 글자 읽기 (화면과 무관한 계산만)
 *
 * 휴대폰·PC의 글자 인식(구글 렌즈, 아이폰 라이브 텍스트, 윈도우 캡처 도구 "텍스트 작업")으로
 * 증권사 화면 캡처의 글자를 복사해 붙여 넣으면, 그 글자에서 종목·수량·평단을 찾아요.
 * 글자 인식은 줄 순서가 기기마다 달라서(한 줄씩 / 왼쪽 열 다음 오른쪽 열) 둘 다 받아요.
 *
 *   parseHoldings(text, lists, aliases) → { rows, note }
 *     토스 "내 투자" 보유 화면처럼  이름 / N주 / 평가금액 / 손익 (%)  이 반복되는 글자.
 *     평단 = (평가금액 − 손익) ÷ 수량. 손익 %로 검산하고, 부호가 빠졌거나 "현재가"로 보는 화면이어도 %가 맞는 쪽을 골라요.
 *     "내 기타 투자"(수량이 없는 펀드·CMA)는 건너뛰어요.
 *   parseTrades(text) → { buys: [{ date, amt }], sells, note }
 *     거래 내역의 날짜·구매/판매·수량·1주 가격(또는 금액) → 나눠 산 평균 환율 칸에 넣을 구매 건 (달러만)
 *
 * lists: { kr, us } — stock-search.js loadStockList의 결과 (받지 못한 쪽은 null)
 * aliases: { 비교글자: { kind, code } } — 사용자가 직접 골라 준 이름 (다음부터 바로 찾게)
 */

/** 비교용 글자: 띄어쓰기 빼고 소문자 (stock-search.js와 같은 규칙) */
export const normalize = (s) => s.replace(/\s+/g, '').toLowerCase();

/* ---------- 글자 → 조각 ---------- */

const NUM = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?`;
const SIGN = String.raw`[+\-−–]`;
const RE = {
    pct: new RegExp(String.raw`\(?\s*(${SIGN})?\s*(\d+(?:\.\d+)?)\s*%\s*\)?`, 'g'),
    // $1,234.5 / -$73.31 / ₩5,030 / 5,030원 / +648원
    money: new RegExp(String.raw`(${SIGN})?\s*(?:(\$|US\$|₩)\s*(${NUM})|(${NUM})\s*(원|달러|USD))`, 'g'),
    qty: new RegExp(String.raw`(${NUM})\s*주(?![가-힣])`, 'g'),
    date: /(20\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})\s*일?/g,
};

/** 이름이 아닌 화면 글자 (토스 등) — 이 글자만 있는 줄은 버려요 */
const NOISE = /^(내투자|신규투자|총평가액|내주식|현재가|국내|해외|원화로보기|달러로보기|평가금액|평가손익|수익률|보유수량|전체|주문내역|거래내역|체결|구매|판매|매수|매도)$/i;
/** 이 제목 다음부터는 수량이 없는 다른 투자 (다시 "국내/해외/내 주식"이 나오면 읽기 시작) */
const OTHER = /^내기타투자$/;
const RESUME = /^(내주식|국내|해외)$/;

const signOf = (s) => (!s ? 0 : s === '+' ? 1 : -1);
const num = (s) => parseFloat(s.replace(/,/g, ''));

/**
 * 한 줄을 조각으로: { t: 'qty'|'money'|'pct'|'date'|'name'|'label', ... }
 * 같은 줄에 이름과 숫자가 함께 있어도(윈도우 캡처 도구) 나눠요.
 */
function tokenize(text, trade = false) {
    const out = [];
    for (const raw of text.replace(/\r/g, '').split('\n')) {
        let line = raw.replace(/[|•·]/g, ' ').trim();
        if (!line) continue;
        const found = [];
        const take = (re, make) => {
            line = line.replace(re, (...m) => {
                const at = m[m.length - 2];
                const tok = make(m);
                if (tok) { found.push({ at, ...tok }); return ' '.repeat(m[0].length); }
                return m[0];
            });
        };
        take(RE.date, m => ({ t: 'date', v: `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` }));
        take(RE.pct, m => ({ t: 'pct', v: num(m[2]), sign: signOf(m[1]) }));
        take(RE.money, m => {
            const usd = m[2] ? m[2] !== '₩' : /달러|USD/.test(m[5]);
            return { t: 'money', v: num(m[3] ?? m[4]), sign: signOf(m[1]), cur: usd ? 'usd' : 'krw' };
        });
        take(RE.qty, m => ({ t: 'qty', v: num(m[1]) }));
        // 남은 글자: 이름 또는 "1주"·"평균" 같은 꼬리표
        const rest = line.replace(/\s+/g, ' ').trim().replace(/^[^\p{L}\p{N}]+/u, '');
        if (rest) {
            const key = normalize(rest);
            if (OTHER.test(key)) found.push({ at: 0, t: 'other' });
            else if (RESUME.test(key)) found.push({ at: 0, t: 'resume' });
            else if (/^(구매|매수)/.test(key) || /(구매|매수)(완료|체결)?$/.test(key)) found.push({ at: 0, t: 'side', v: 'buy' });
            else if (/^(판매|매도)/.test(key) || /(판매|매도)(완료|체결)?$/.test(key)) found.push({ at: 0, t: 'side', v: 'sell' });
            else if (/[가-힣a-z]/i.test(rest) && rest.length >= 2 && !NOISE.test(key) && !/^\d/.test(key) && !/\d{1,2}:\d{2}/.test(rest)) {
                found.push({ at: line.search(/\S/), t: 'name', v: rest });
            }
        }
        found.sort((a, b) => a.at - b.at);
        // "1주 $185.50" — 1주 다음 금액은 1주 가격 (수량 아님)
        for (let i = 0; i < found.length; i++) {
            const f = found[i];
            if (trade && f.t === 'qty' && f.v === 1 && found[i + 1]?.t === 'money' && !found[i + 1].sign && /(^|\s)1\s*주\s*(당|가격)?\s*(\$|₩|\d)/.test(raw)) {
                found[i + 1].per = true;
                found.splice(i, 1);
                i--;
            }
        }
        if (/(평균|평단|매입가|매수가|주당)/.test(raw)) found.filter(f => f.t === 'money').forEach(f => { f.per = true; });
        if (/(매입금액|매수금액|투자원금|원금)/.test(raw)) found.filter(f => f.t === 'money').forEach(f => { f.cost = true; });
        out.push(...found);
    }
    return out;
}

/* ---------- 종목 이름 찾기 ---------- */

/** 토스가 미국 ETF에 쓰는 한글 이름 → 운용사·영어 단어 (목록에는 영어 이름만 있어서) */
const ISSUERS = { 뱅가드: 'vanguard', 슈왑: 'schwab', 인베스코: 'invesco', 아이셰어즈: 'ishares', 블랙록: 'ishares', 스테이트스트리트: 'spdr', 'spdr': 'spdr', 'jp모건': 'jpmorgan', 제이피모건: 'jpmorgan', 프로셰어즈: 'proshares', 디렉시온: 'direxion', 피델리티: 'fidelity', 글로벌x: 'global x', 반에크: 'vaneck', 아크: 'ark', 위즈덤트리: 'wisdomtree', 퍼스트트러스트: 'first trust', 야누스: 'janus' };
const WORDS = { 미국: 'us', 배당: 'dividend', 고배당: 'high dividend', 성장: 'growth', 가치: 'value', 기술: 'technology', 반도체: 'semiconductor', 국채: 'treasury', 채권: 'bond', 단기: 'short', 장기: 'long', 나스닥: 'nasdaq', 다우: 'dow', 소형: 'small', 중형: 'mid', 리츠: 'reit', 전체: 'total', 시장: 'market', 커버드콜: 'premium', 레버리지: 'ultra' };

/** 목록 하나에서 이름으로 찾기 (같음 → 별칭 → 코드 → 이름이 들어 있음) */
function matchName(raw, lists, aliases) {
    const key = normalize(raw);
    const all = [...(lists.kr?.items ?? []), ...(lists.us?.items ?? [])];
    const byCode = (kind, code) => all.find(s => s.kind === kind && s.code === code) ?? null;
    if (aliases[key]) {
        const s = byCode(aliases[key].kind, aliases[key].code);
        if (s) return s;
    }
    // 1) 이름이 같음 (한글 이름, 미국은 영어 이름도)
    const same = all.filter(s => s.key === key || (s.keyEn && s.keyEn === key));
    if (same.length) return same[0];
    // 2) 글자 안의 코드 (005930, (QQQ) — 미국 코드는 대문자 2자 이상만)
    // 코드는 따로 떨어져 있을 때만 ("없는종목XYZ"처럼 이름에 붙은 영문은 코드로 보지 않아요)
    const kr = raw.match(/(?:^|[\s(\[])(\d{6}|\d{5}[A-Z])(?=$|[\s)\]])/);
    if (kr) { const s = byCode('kr', kr[1]); if (s) return s; }
    for (const [, w] of raw.matchAll(/(?:^|[\s(\[])([A-Z]{2,5})(?=$|[\s)\]])/g)) {
        if (['ETF', 'ETN', 'REIT', 'ADR', 'TDF', 'CMA', 'RP', 'KODEX', 'TIGER', 'ACE', 'SOL', 'RISE', 'PLUS', 'HANARO', 'KOSEF', 'KBSTAR', 'ARIRANG', 'TIMEFOLIO'].includes(w)) continue;
        const s = byCode('us', w);
        if (s) return s;
    }
    // 3) 토스식 미국 ETF 이름: "S&P 500 뱅가드 ETF", "미국 배당주 슈왑 ETF"
    if (/etf/i.test(raw) && lists.us) {
        const issuer = Object.entries(ISSUERS).find(([k]) => key.includes(normalize(k)))?.[1];
        if (issuer) {
            const latin = (raw.replace(/etf/ig, '').match(/[A-Za-z0-9&]+/g) ?? []).map(w => w.toLowerCase());
            const words = Object.entries(WORDS).filter(([k]) => key.includes(k)).map(([, v]) => v);
            const has = (en, w) => (w === 'us' ? /\bu\.?s\.?\b/i.test(en) : normalize(en).includes(normalize(w)));
            const hits = lists.us.items.filter(s => s.type === 'E' && s.en.toLowerCase().includes(issuer)
                && latin.every(w => normalize(s.en).includes(w)) && words.every(w => has(s.en, w)));
            if (hits.length) return hits.sort((a, b) => a.en.length - b.en.length || a.order - b.order)[0];
        }
    }
    // 4) 목록의 이름이 글자 안에 들어 있음 (글자 인식이 "›" 같은 걸 덧붙인 경우). 길게 맞는 것, 3글자 이상, 글자의 70% 이상
    let best = null;
    for (const s of all) {
        for (const k of [s.key, s.keyEn]) {
            if (!k || k.length < 3 || k.length < key.length * 0.7 || !key.includes(k)) continue;
            if (!best || k.length > best[0]) best = [k.length, s];
        }
    }
    return best?.[1] ?? null;
}

/* ---------- 보유 화면 ---------- */

/** 손익 %로 검산: 화면 %는 반올림돼 있어서 0.06%p 또는 2% 안쪽이면 맞다고 봐요 */
const pctOk = (pnl, cost, pct) => cost > 0 && Math.abs(Math.abs(pnl) / cost * 100 - pct) <= Math.max(0.06, pct * 0.02);

/**
 * 금액 묶음 → 매입금액(cost) 풀이
 * @param {{ vals: object[], pct: object | null }} g - vals[0] 평가금액(또는 현재가), vals[1] 손익
 * @returns {{ cost, cur, ok: boolean, price: boolean }}
 */
function solveCost(g, qty) {
    const costTok = g.vals.find(v => v.cost);
    if (costTok) return { cost: costTok.v, cur: costTok.cur, ok: true, price: false };
    const [a, b] = g.vals.filter(v => !v.per);
    if (!a) return null;
    if (!b) return { cost: null, cur: a.cur, ok: false, price: false };   // 손익이 없으면 매입금액을 알 수 없어요
    const tries = [];
    for (const mul of qty > 1 ? [1, qty] : [1]) {
        const given = b.sign || g.pct?.sign || 0;
        for (const sign of given ? [given] : [1, -1]) {
            const value = a.v * mul;
            tries.push({ cost: value - sign * b.v, mul, sign });
        }
    }
    const pct = g.pct?.v;
    const good = pct != null ? tries.find(x => pctOk(b.v, x.cost, pct)) : null;
    const pick = good ?? tries[0];
    return { cost: pick.cost, cur: a.cur, ok: !!good, price: pick.mul > 1 };
}

/**
 * 보유 화면 글자 읽기
 * @returns {{ rows: Array<{ raw, stock, qty, avg, cur, ok, price, direct }>, skipped: number, note: string }}
 *   cur: 평단 통화 ('krw' | 'usd') · ok: 손익 %로 검산됨 · price: "현재가" 화면이라 평가금액 = 현재가 × 수량으로 풂
 *   direct: 화면에 평단이 그대로 있었음
 */
export function parseHoldings(text, lists, aliases = {}) {
    const toks = tokenize(text);
    // 1) 기준점(종목 이름) 찾기: 목록에 있는 이름, 또는 목록에 없어도 바로 다음이 "N주"인 글자
    //    (종목 아이콘 글자 "SAMSUNG"·"나스닥"·"러셀"도 여기 걸려요 → 3)에서 걸러요)
    let anchors = [];
    let skip = false;
    let skipped = 0;
    toks.forEach((tk, i) => {
        if (tk.t === 'other') { skip = true; return; }
        if (tk.t === 'resume') { skip = false; return; }
        tk.skip = skip;
        if (tk.t !== 'name' || skip) return;
        const stock = matchName(tk.v, lists, aliases);
        if (stock || toks[i + 1]?.t === 'qty') anchors.push({ i, raw: tk.v, stock });
    });
    toks.forEach(tk => { if (tk.skip && tk.t === 'name') skipped++; });
    if (!anchors.length) return { rows: [], skipped, note: '종목 이름을 찾지 못했어요. 보유 종목 화면의 글자를 붙여 넣었는지 확인해 주세요.' };

    // 2) 기준점마다 다음 기준점 전까지의 수량·금액 묶음
    const groupsOf = (list) => {
        const groups = [];
        let cur = null;
        for (const tk of list) {
            if (tk.t === 'money') {
                if (!cur || cur.done) { cur = { vals: [], pct: null }; groups.push(cur); }
                cur.vals.push(tk);
                if (cur.vals.filter(v => !v.per && !v.cost).length >= 2 && !list.some(x => x.t === 'pct')) cur.done = true;
            } else if (tk.t === 'pct' && cur && !cur.pct) { cur.pct = tk; cur.done = true; }
        }
        return groups;
    };
    const segOf = (from, to) => {
        const part = toks.slice(from + 1, to).filter(x => !x.skip);
        const groups = groupsOf(part);
        const qtys = part.filter(x => x.t === 'qty');
        // 다 갖춤 = 수량 + (평가금액·손익 두 금액, 또는 평단·매입금액)
        const full = qtys.length >= 1 && groups.some(g => g.vals.some(v => v.per || v.cost) || g.vals.length >= 2);
        return { qtys, groups, full, empty: !qtys.length && !groups.length };
    };
    const segsOf = (list) => list.map((a, k) => segOf(a.i, list[k + 1]?.i ?? toks.length));

    // 3) 아이콘 글자 거르기. 캡처 도구는 아이콘 속 글자를 따로 읽어서 한 종목이 둘로 나뉘어요.
    //    예: "삼성전자 / 11,888,900원 / SAMSUNG / 61주 / -1,547,600원" → 삼성전자(금액만) + SAMSUNG(수량·손익)
    //    · 이웃한 두 기준점이 둘 다 덜 갖췄는데 합치면 다 갖추면 → 약한 쪽(목록에 없음, 이름이 짧음)을 빼요
    //    · 뒤에 아무것도 없는 기준점("나스닥" 다음 바로 "KODEX 미국나스닥100")은, 빼도 나머지가 다 갖추면 빼요
    //      (열이 나뉜 글자는 이름 다음에 숫자가 없는 게 정상이라, 그때는 그대로 둬요)
    const strength = (a) => (a.stock ? 100 : 0) + normalize(a.raw).length;
    for (let again = true; again;) {
        again = false;
        const segs = segsOf(anchors);
        for (let k = 0; k + 1 < anchors.length; k++) {
            if (segs[k].full || segs[k + 1].full) continue;
            if (!segOf(anchors[k].i, anchors[k + 2]?.i ?? toks.length).full) continue;
            const drop = strength(anchors[k]) >= strength(anchors[k + 1]) ? k + 1 : k;
            anchors = anchors.filter((_, j) => j !== drop);
            again = true;
            break;
        }
    }
    {
        const segs = segsOf(anchors);
        const kept = anchors.filter((_, k) => !segs[k].empty);
        if (kept.length && kept.length < anchors.length && segsOf(kept).every(x => x.full)) anchors = kept;
    }
    const segs = segsOf(anchors);
    // 4) 열이 나뉜 글자(이름들 다음에 숫자들): 개수가 맞으면 순서대로 짝지어요
    const after = toks.slice(anchors[0].i + 1).filter(x => !x.skip);
    const allQty = after.filter(x => x.t === 'qty');
    const allGroups = groupsOf(after);
    const n = anchors.length;
    const rowMode = segs.every(s => s.qtys.length >= 1 && s.groups.length >= 1);
    const rows = anchors.map((a, k) => {
        let qty = segs[k].qtys[0]?.v ?? null;
        let g = segs[k].groups[0] ?? null;
        if (!rowMode) {
            if (allQty.length === n) qty = allQty[k].v;
            if (allGroups.length === n) g = allGroups[k];
        }
        const row = { raw: a.raw, stock: a.stock, qty, avg: null, cur: null, ok: false, price: false, direct: false };
        if (!g) return row;
        const per = g.vals.find(v => v.per);
        if (per) return { ...row, avg: per.v, cur: per.cur, ok: true, direct: true };
        if (!(qty > 0)) return { ...row, cur: g.vals[0]?.cur ?? null };
        const c = solveCost(g, qty);
        if (!c || !(c.cost > 0)) return { ...row, cur: c?.cur ?? null };
        return { ...row, avg: c.cost / qty, cur: c.cur, ok: c.ok, price: c.price };
    });
    // 5) 같은 종목이 두 번(캡처 두 장이 겹침) → 검산된 쪽 하나만
    const out = [];
    for (const r of rows) {
        const same = r.stock && out.find(o => o.stock && o.stock.kind === r.stock.kind && o.stock.code === r.stock.code);
        if (!same) { out.push(r); continue; }
        const better = (x) => (x.qty > 0 && x.avg > 0 ? 2 : 0) + (x.ok ? 1 : 0) + (x.stock.kind === 'us' && x.cur === 'usd' ? 1 : 0);
        if (better(r) > better(same)) out[out.indexOf(same)] = r;
    }
    return { rows: out, skipped, note: '' };
}

/* ---------- 거래 내역 ---------- */

/**
 * 거래 내역 글자 읽기 → 구매 건 { date, amt } (달러)
 * 건마다: 구매/판매 글자, 수량(N주), 1주 가격 또는 금액, 날짜(그 건 앞에 나온 마지막 날짜)
 * @returns {{ buys: Array<{ date, amt, qty, price }>, sells: number, nodate: number, note: string }}
 */
export function parseTrades(text) {
    const toks = tokenize(text, true);
    const trades = [];
    let date = '';
    let cur = null;
    for (const tk of toks) {
        if (tk.t === 'date') {
            date = tk.v;
            if (cur && !cur.date) cur.date = tk.v;
            if (cur && cur.qty && cur.money.length) cur = null;   // 다음 건의 날짜
            continue;
        }
        if (tk.t === 'side') {
            cur = { side: tk.v, date, qty: null, money: [] };
            trades.push(cur);
            continue;
        }
        if (!cur) continue;
        if (tk.t === 'qty' && cur.qty == null) cur.qty = tk.v;
        else if (tk.t === 'money') cur.money.push(tk);
    }
    const buys = [];
    let sells = 0;
    let nodate = 0;
    let krwOnly = 0;
    for (const t of trades) {
        if (t.side === 'sell') { sells++; continue; }
        const usd = t.money.filter(m => m.cur === 'usd');
        if (!usd.length) { if (t.money.length) krwOnly++; continue; }
        const per = usd.find(m => m.per);
        const totals = usd.filter(m => !m.per);
        let amt = null;
        if (per && t.qty) {
            amt = per.v * t.qty;
            // 화면의 합계 금액이 가격 × 수량과 거의 같으면 그 금액 그대로 (수수료·반올림 차이)
            const near = totals.find(m => Math.abs(m.v - amt) <= Math.max(0.05, amt * 0.01));
            if (near) amt = near.v;
        } else if (totals.length) {
            amt = Math.max(...totals.map(m => m.v));
        } else if (per) amt = per.v;
        if (!(amt > 0)) continue;
        if (!t.date) nodate++;
        buys.push({ date: t.date, amt: Math.round(amt * 100) / 100, qty: t.qty, price: per?.v ?? null });
    }
    const notes = [];
    if (!trades.length) notes.push('구매·판매 글자를 찾지 못했어요. 거래 내역 화면의 글자를 붙여 넣었는지 확인해 주세요.');
    if (krwOnly) notes.push(`원화 금액만 있는 ${krwOnly}건은 뺐어요 (달러 금액이 필요해요).`);
    if (nodate) notes.push(`날짜를 못 찾은 ${nodate}건은 날짜를 직접 넣어 주세요.`);
    return { buys, sells, nodate, note: notes.join(' ') };
}
