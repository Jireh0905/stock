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
 *     "내 기타 투자"(수량이 없는 펀드·CMA)는 종목으로 담지 않고 others로 따로 돌려줘요 → 주식 외 자산(평가금액·원금)으로 담기
 *   parseTradeHistory(text, lists, aliases) → { recs, note }
 *     거래 내역의 건마다 날짜·매수/매도·종목·수량·금액 (원·달러). 한 건씩 / 열 따로 모두 (농협 아이폰 글자는 열 따로)
 *   parseTrades(text) → { buys: [{ date, amt }], sells, note }
 *     위 거래 내역 읽기에서 달러 구매 건만 → 나눠 산 평균 환율 칸
 *   looksLikeTrades(text) — 날짜와 매수/매도 글자가 함께 있으면 거래 내역 화면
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
    let ln = 0;
    for (const raw of text.replace(/\r/g, '').split('\n')) {
        ln++;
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
        // 단위가 빠진 금액: 같은 줄에 %가 있으면 쉼표 숫자도 금액으로 ("11,888,900원 -1,547,600 (11.52%)" — 갤럭시 렌즈)
        // 통화는 같은 줄의 다른 금액을 따라요 (없으면 묶음의 첫 금액을 따라 parseHoldings에서 채워요)
        if (found.some(f => f.t === 'pct')) {
            const cur = found.find(f => f.t === 'money')?.cur ?? null;
            take(new RegExp(String.raw`(${SIGN})?\s*(\d{1,3}(?:,\d{3})+(?:\.\d+)?)`, 'g'), m => ({ t: 'money', v: num(m[2]), sign: signOf(m[1]), cur }));
        }
        // 남은 글자: 이름 또는 "1주"·"평균" 같은 꼬리표
        // 이름 끝의 증권사는 떼요 ("TIGER 미국S&P500 삼성증권" — 토스 "내 기타 투자", 갤럭시 렌즈는 한 줄로 읽어요)
        let rest = line.replace(/\s+/g, ' ').trim().replace(/^[^\p{L}\p{N}]+/u, '');
        const noBroker = rest.replace(/\s+\S*증권$/, '');
        if (noBroker.length >= 2) rest = noBroker;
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
        if (/(평균|평단|매입가|매수가|주당)/.test(raw) || (trade && /(체결가|체결단가|단가)/.test(raw))) found.filter(f => f.t === 'money').forEach(f => { f.per = true; });
        if (!trade && /(매입금액|매수금액|투자원금|원금)/.test(raw)) found.filter(f => f.t === 'money').forEach(f => { f.cost = true; });
        if (trade && /(수수료|제세금|세금|거래세|정산|예수금|잔고|잔액)/.test(raw)) found.filter(f => f.t === 'money').forEach(f => { f.skip = true; });
        found.forEach(f => { f.ln = ln; });
        out.push(...found);
    }
    return out;
}

/* ---------- 종목 이름 찾기 ---------- */

/** 토스가 미국 ETF에 쓰는 한글 이름 → 운용사·영어 단어 (목록에는 영어 이름만 있어서) */
const ISSUERS = { 뱅가드: 'vanguard', 슈왑: 'schwab', 인베스코: 'invesco', 아이셰어즈: 'ishares', 블랙록: 'ishares', 스테이트스트리트: 'spdr', 'spdr': 'spdr', 'jp모건': 'jpmorgan', 제이피모건: 'jpmorgan', 프로셰어즈: 'proshares', 디렉시온: 'direxion', 피델리티: 'fidelity', 글로벌x: 'global x', 반에크: 'vaneck', 아크: 'ark', 위즈덤트리: 'wisdomtree', 퍼스트트러스트: 'first trust', 야누스: 'janus' };
const WORDS = { 미국: 'us', 배당: 'dividend', 고배당: 'high dividend', 성장: 'growth', 가치: 'value', 기술: 'technology', 반도체: 'semiconductor', 국채: 'treasury', 채권: 'bond', 단기: 'short', 장기: 'long', 나스닥: 'nasdaq', 다우: 'dow', 소형: 'small', 중형: 'mid', 리츠: 'reit', 전체: 'total', 시장: 'market', 커버드콜: 'premium', 레버리지: 'ultra' };

/** 목록 하나에서 이름으로 찾기 (직접 고른 이름(별칭) → 같은 이름 → 코드 → 토스식 미국 ETF 이름 → 이름이 들어 있음) */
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

/** 이름 없이 증권사·은행 이름만 있는 줄 ("삼성증권", "미래에셋증권", "우리투자") — 기타 투자의 꼬리표 */
const BROKER_ONLY = /^\S{0,6}(증권|투자증권|투자|은행)$/;

/**
 * "내 기타 투자" 이름 → 주식 외 자산 세부 종류 (assets.js VALUE_KINDS) 짐작
 * @returns {'cma' | 'bond' | 'fund' | 'etc'}
 */
export function guessValueKind(name) {
    const s = name.replace(/\s+/g, '');
    if (/CMA|RP$|^RP|현금성|MMF|MMW|발행어음/i.test(s)) return 'cma';
    if (/채권|국채|국고|회사채|금융채|전단채|bond|treasury/i.test(s)) return 'bond';
    if (/펀드|투자신탁|자투자|TDF|인덱스|ETF|TIGER|KODEX|ACE|RISE|SOL|PLUS|KBSTAR|HANARO|ARIRANG|KOSEF|TIMEFOLIO/i.test(s)) return 'fund';
    return 'etc';
}

/** 손익 %로 검산: 화면 %는 반올림돼 있어서 0.06%p 또는 2% 안쪽이면 맞다고 봐요 */
const pctOk = (pnl, cost, pct) => cost > 0 && Math.abs(Math.abs(pnl) / cost * 100 - pct) <= Math.max(0.06, pct * 0.02);

/**
 * 금액 묶음 → 매입금액(cost) 풀이
 * @param {{ vals: object[], pct: object | null }} g - vals[0] 평가금액(또는 현재가), vals[1] 손익
 * @returns {{ cost, cur, ok: boolean, price: boolean }}
 */
function solveCost(g, qty) {
    const costTok = g.vals.find(v => v.cost);
    if (costTok) return { cost: costTok.v, cur: costTok.cur, ok: true, price: false, value: null };
    const [a, b] = g.vals.filter(v => !v.per);
    if (!a) return null;
    if (!b) return { cost: null, cur: a.cur, ok: false, price: false, value: null };   // 손익이 없으면 매입금액을 알 수 없어요
    const tries = [];
    for (const mul of qty > 1 ? [1, qty] : [1]) {
        const given = b.sign || g.pct?.sign || 0;
        for (const sign of given ? [given] : [1, -1]) {
            const value = a.v * mul;
            tries.push({ cost: value - sign * b.v, mul, sign, value });
        }
    }
    const pct = g.pct?.v;
    const good = pct != null ? tries.find(x => pctOk(b.v, x.cost, pct)) : null;
    const pick = good ?? tries[0];
    return { cost: pick.cost, cur: a.cur, ok: !!good, price: pick.mul > 1, value: pick.value };
}

/**
 * 보유 화면 글자 읽기
 * @returns {{ rows: Array<{ raw, stock, qty, avg, cur, ok, price, direct, value, cost }>, skipped: number, noQty?: boolean, note: string }}
 *   cur: 평단 통화 ('krw' | 'usd') · ok: 손익 %로 검산됨 · price: "현재가" 화면이라 평가금액 = 현재가 × 수량으로 풂
 *   direct: 화면에 평단이 그대로 있었음 · value·cost: 평가금액·매입금액 (평단 통화, 소수점 빠진 수량 고치기에 써요)
 *   noQty: 수량이 없는 화면("내 기타 투자")이라 담을 종목이 없음
 *   others: 수량 없이 평가금액·손익만 있는 것 ("내 기타 투자"의 펀드·CMA) [{ raw, value, cost, cur, ok }] → 주식 외 자산으로
 *     cost: 원금 = 평가금액 − 손익 (손익 %로 검산되면 ok). 손익이 없으면 cost null
 */
export function parseHoldings(text, lists, aliases = {}) {
    const toks = tokenize(text);
    const anyPct = toks.some(t => t.t === 'pct');
    /**
     * 줄 서기 짝짓기 — 글자 인식마다 순서가 달라도 한 규칙으로 읽어요
     *   한 종목씩(PC 캡처 도구·갤럭시 렌즈): 이름 → (N주) → 평가금액 → (아이콘 글자) → (N주) → 손익(%)
     *   열 따로(아이폰 글자 인식): 아이콘 글자들 → 이름·N주 쌍들 → 평가금액·손익 쌍들 (국내·해외 구역마다 반복)
     * · 이름: 목록에 있는 이름, 또는 목록에 없어도 바로 다음이 "N주"인 글자 (아이콘 글자 "SAMSUNG"·"나스닥"도 여기 걸려요)
     * · 이름 바로 다음 N주는 그 이름의 수량. 떨어진 N주는 수량이 아직 없는 가장 뒤 이름에.
     * · 금액 묶음(평가금액·손익·%)은 금액이 아직 없는 이름 중 수량이 있는 가장 앞 이름에 (열 따로),
     *   수량 있는 이름이 없으면 가장 뒤 이름에 (한 종목씩 — 수량이 금액보다 뒤에 오는 PC 모양)
     * · 그 뒤, 한 종목이 둘로 나뉜 것(금액만 / 수량만)을 합치고, 아무것도 못 받은 이름(아이콘 글자)은 버려요
     */
    /** 이름의 힘: 목록에 있는 이름 > 없는 이름, 같으면 긴 이름 (아이콘 글자는 짧아요) */
    const strength = (a) => (a.stock ? 100 : 0) + normalize(a.raw).length;
    let rows = [];
    // 수량(N주)이 하나도 없으면 처음부터 기타 투자로 읽어요 ("내 기타 투자" 제목이 잘린 캡처)
    let skip = !toks.some(t => t.t === 'qty');
    let skipped = 0;
    let g = null;   // 지금 채우는 금액 묶음
    const others = [];   // "내 기타 투자" 이름들 { raw, group }
    let og = null;       // 그 금액 묶음
    for (let i = 0; i < toks.length; i++) {
        const tk = toks[i];
        if (tk.t === 'other') {
            skip = true; g = null; og = null;
            // 제목 앞에서 모은 금액 없는 글자(상태 표시줄 "LTE" 등)는 버려요
            for (let k = others.length - 1; k >= 0; k--) if (!others[k].group) { others.splice(k, 1); skipped--; }
            continue;
        }
        if (tk.t === 'resume') { skip = false; g = null; continue; }
        if (skip) {
            // 기타 투자: 이름 → 금액 묶음(평가금액·손익·%) 짝짓기 (줄 서기 규칙은 아래 종목과 같아요, 수량만 없어요)
            if (tk.t === 'name') {
                if (BROKER_ONLY.test(normalize(tk.v))) continue;
                skipped++;
                others.push({ raw: tk.v, group: null });
            } else if (tk.t === 'money') {
                if (og && (og.closed || og.vals.length >= 2)) og = null;
                if (!og) {
                    og = { vals: [], pct: null, closed: false };
                    const target = others.find(x => !x.group) ?? null;
                    if (target) target.group = og;
                }
                og.vals.push(tk);
            } else if (tk.t === 'pct') {
                if (og && !og.pct) { og.pct = tk; og.closed = true; }
            }
            continue;
        }
        if (tk.t === 'name') {
            const stock = matchName(tk.v, lists, aliases);
            const next = toks[i + 1];
            if (!stock && next?.t !== 'qty') continue;
            const row = { raw: tk.v, stock, qty: null, group: null };
            // 바로 앞 종목의 금액 묶음이 아직 열려 있고(평가금액만 읽음) 수량이 없으면, 이 이름은 그 종목의 아이콘 글자예요
            // ("삼성전자 / 11,888,900원 / SAMSUNG / 61주 / -1,547,600원" — PC 캡처 도구). 수량만 앞 종목에 주고 버려요.
            const last = rows.at(-1);
            if (last?.group && !last.group.closed && last.qty == null && strength(last) >= strength(row)) {
                if (next?.t === 'qty') { last.qty = next.v; i++; }
                continue;
            }
            rows.push(row);
            if (next?.t === 'qty') { row.qty = next.v; i++; }
        } else if (tk.t === 'qty') {
            const r = [...rows].reverse().find(x => x.qty == null);
            if (r) r.qty = tk.v;
        } else if (tk.t === 'money') {
            // 묶음은 %에서 끝나요. %가 없는 글자면 두 금액에서, %가 빠진 줄이면 세 번째 금액이 오면 새 묶음
            if (g && (g.closed || g.vals.length >= 2)) g = null;
            if (!g) {
                g = { vals: [], pct: null, closed: false };
                const wait = rows.filter(x => !x.group);
                const target = wait.find(x => x.qty != null) ?? wait.at(-1);
                if (target) target.group = g;
            }
            g.vals.push(tk);
            if (!anyPct && g.vals.length >= 2) g.closed = true;
        } else if (tk.t === 'pct') {
            if (g && !g.pct) { g.pct = tk; g.closed = true; }
        }
    }
    // 한 종목이 둘로 나뉜 것 합치기: 이웃한 두 이름이 하나는 금액만, 하나는 수량만 → 강한 쪽(목록에 있음, 긴 이름)에 모아요
    const half = (x, y) => x.group && x.qty == null && y.qty != null && !y.group;
    for (let k = 0; k + 1 < rows.length; k++) {
        const a = rows[k];
        const b = rows[k + 1];
        if (!half(a, b) && !half(b, a)) continue;
        const [keep, drop] = strength(a) >= strength(b) ? [a, b] : [b, a];
        keep.qty ??= drop.qty;
        keep.group ??= drop.group;
        rows.splice(rows.indexOf(drop), 1);
        k--;
    }
    rows = rows.filter(r => r.qty != null || r.group);
    // 수량이 하나도 없는 글자 = 토스 "내 기타 투자"(펀드·CMA)처럼 수량이 없는 화면 → 금액이 있는 이름은 모두 기타 투자로
    if (!rows.length || !rows.some(r => r.qty != null)) {
        const all = othersOf([...others, ...rows.filter(r => r.group)]);
        const noQty = rows.length > 0 || skipped > 0;
        return {
            rows: [], skipped, noQty, others: all,
            note: all.length
                ? `수량(N주)이 없는 "내 기타 투자" 화면이에요. 펀드·CMA 등 ${all.length}개를 주식 외 자산으로 담을 수 있어요.`
                : noQty
                    ? '수량(N주)이 없는 화면이에요. 평가금액을 읽지 못했어요. "내 주식" 화면이나 금액이 보이는 화면을 캡처해 주세요.'
                    : '종목 이름을 찾지 못했어요. 보유 종목 화면의 글자를 붙여 넣었는지 확인해 주세요.',
        };
    }
    rows = rows.map((r) => {
        const { qty } = r;
        const grp = r.group;
        const row = { raw: r.raw, stock: r.stock, qty, avg: null, cur: null, ok: false, price: false, direct: false, value: null, cost: null };
        if (!grp) return row;
        // 단위가 빠진 금액은 묶음의 다른 금액 통화를 따라요
        const cur0 = grp.vals.find(v => v.cur)?.cur ?? 'krw';
        grp.vals.forEach(v => { v.cur ??= cur0; });
        const per = grp.vals.find(v => v.per);
        if (per) return { ...row, avg: per.v, cur: per.cur, ok: true, direct: true };
        if (!(qty > 0)) return { ...row, cur: cur0 };
        const c = solveCost(grp, qty);
        if (!c || !(c.cost > 0)) return { ...row, cur: c?.cur ?? cur0 };
        const avg = c.cost / qty;
        // 소수점이 빠진 수량 ("237.796392주" → "237796392주", 아이폰 글자 인식): 미국 종목 평단이 말이 안 되게 작음
        //   → index.js가 지금 시세로 자리를 맞춰 고쳐요 (못 받으면 경고만)
        const qtyOdd = r.stock?.kind === 'us' && Number.isInteger(qty) && qty >= 1000 && avg < (c.cur === 'usd' ? 0.05 : 50);
        return { ...row, avg, cur: c.cur, ok: c.ok, price: c.price, value: c.value, cost: c.cost, qtyOdd };
    });
    // 같은 종목이 두 번(캡처 두 장이 겹침) → 검산된 쪽 하나만
    const out = [];
    for (const r of rows) {
        const same = r.stock && out.find(o => o.stock && o.stock.kind === r.stock.kind && o.stock.code === r.stock.code);
        if (!same) { out.push(r); continue; }
        const better = (x) => (x.qty > 0 && x.avg > 0 ? 2 : 0) + (x.ok ? 1 : 0) + (x.stock.kind === 'us' && x.cur === 'usd' ? 1 : 0);
        if (better(r) > better(same)) out[out.indexOf(same)] = r;
    }
    return { rows: out, skipped, others: othersOf(others), note: '' };
}

/**
 * 기타 투자 이름·금액 묶음 → { raw, value, cost, cur, ok } (금액이 없는 이름은 버리고, 같은 이름·금액은 하나만)
 * 원금 = 평가금액 − 손익 (보유 종목과 같은 풀이, 수량 1)
 */
function othersOf(list) {
    const out = [];
    for (const o of list) {
        const grp = o.group;
        if (!grp?.vals.length) continue;
        const cur0 = grp.vals.find(v => v.cur)?.cur ?? 'krw';
        grp.vals.forEach(v => { v.cur ??= cur0; });
        const c = solveCost(grp, 1);
        if (!c) continue;
        const value = c.value ?? grp.vals.find(v => !v.per && !v.cost)?.v ?? null;
        if (value == null) continue;
        const row = { raw: o.raw, value, cost: c.cost > 0 ? c.cost : null, cur: c.cur, ok: c.ok };
        if (out.some(x => normalize(x.raw) === normalize(row.raw) && x.value === row.value)) continue;
        out.push(row);
    }
    return out;
}

/* ---------- 거래 내역 ---------- */

/** 날짜와 매수/매도 글자가 함께 있으면 거래 내역 화면 (보유 화면에는 날짜가 없어요) */
export function looksLikeTrades(text) {
    const toks = tokenize(text, true);
    return toks.some(t => t.t === 'date') && toks.some(t => t.t === 'side');
}

/**
 * 거래 내역 글자 읽기 — 건마다 { date, side, raw, stock, qty, amt, price, cur }
 *   한 건씩(토스): 날짜 → 구매 N주 → 1주 $가격 → (금액) → 다음 날짜 …
 *   열 따로(농협 아이폰): "날짜 코스피매수 / 종목" 묶음들 → "N주 / 매수 금액원" 쌍들 (같은 순서)
 * 줄 서기: 머리 글자(날짜·매수/매도·종목)와 값(수량·금액)이 각자 앞에서부터 차례로 건을 채워요.
 *   지금 건의 칸이 차 있으면 다음 건으로, 다음 건이 없으면 새 건.
 *   · 값이 있는 줄의 "매수/매도"("매수 1,036,000원")는 새 건이 아니라 그 값의 건에 붙어요.
 *   · 목록에 없는 이름(아이콘 글자 "SAMSUNG")은 목록에 있는 이름이 오면 바뀌고, 목록에 있는 이름 뒤에 오면 버려요.
 *   · 날짜·종목이 빠진 건은 앞 건을 따라요 (한 날짜에 여러 건, 종목 하나의 거래 내역 화면).
 * @param {string} text
 * @param {{ kr, us } | null} lists - 종목 목록 (없으면 이름만)
 * @returns {{ recs: Array<{ seq, date, side, raw, stock, qty, amt, price, cur }>, overlaps: Array, bad: number, desc: boolean, note: string }}
 *   seq: 글자 순서 · desc: 최신 건이 위 (농협·토스) · bad: 수량·금액을 다 못 읽은 건
 *   overlaps: 앞 건과 날짜·매수매도·종목·수량·금액이 모두 같아 recs에서 뺀 건 (캡처가 겹친 것일 수도, 진짜 두 번 거래한 것일 수도 있어서
 *             버리지 않고 돌려줘요. 화면은 체크를 끈 채로 보여주고, 사용자가 켜면 담아요 — 12-04 사용자 결정)
 */
export function parseTradeHistory(text, lists = null, aliases = {}) {
    const toks = tokenize(text, true);
    const recs = [];
    const lineSide = new Map();   // 값이 있는 줄의 매수/매도
    const dataLine = new Set(toks.filter(t => t.t === 'qty' || (t.t === 'money' && !t.skip)).map(t => t.ln));
    for (const t of toks) if (t.t === 'side' && dataLine.has(t.ln)) lineSide.set(t.ln, t.v);
    const make = () => { const r = { date: null, side: null, raw: null, stock: null, qty: null, per: null, totals: [], cur: null }; recs.push(r); return r; };
    let h = -1;   // 머리 글자가 마지막으로 채운 건
    let d = -1;   // 값이 마지막으로 채운 건
    const hasData = (r) => r.qty != null || r.per != null || r.totals.length > 0;
    // 머리 글자는 아직 값을 받지 않은 건에만 (값을 받은 건 뒤의 날짜·이름은 다음 건의 것 — 한 건씩 모양)
    const headTo = (key) => {
        if (h >= 0 && recs[h][key] == null && !hasData(recs[h])) return recs[h];
        h++;
        while (recs[h] && hasData(recs[h])) h++;
        return recs[h] ?? make();
    };
    const dataTo = (empty) => {
        if (d >= 0 && empty(recs[d])) return recs[d];
        if (recs[d + 1] && empty(recs[d + 1])) { d++; return recs[d]; }
        return null;
    };
    const putData = (r, tk) => {
        r.cur ??= tk.cur ?? null;
        const side = lineSide.get(tk.ln);
        if (side && !r.side) r.side = side;
    };
    for (const tk of toks) {
        if (tk.t === 'date') headTo('date').date = tk.v;
        else if (tk.t === 'side') {
            if (!dataLine.has(tk.ln)) headTo('side').side = tk.v;
        } else if (tk.t === 'name') {
            const stock = lists ? matchName(tk.v, lists, aliases) : null;
            const cur = h >= 0 ? recs[h] : null;
            if (cur && cur.raw != null) {
                if (!cur.stock && stock) Object.assign(cur, { raw: tk.v, stock });   // 아이콘 글자 → 진짜 이름
                else if (!stock) { /* 아이콘 글자·안내 글자는 버려요 */ }
                else { const r = headTo('raw'); Object.assign(r, { raw: tk.v, stock }); }
                continue;
            }
            if (!stock && !lists) continue;
            if (!stock && !recs.length) { const r = make(); h = 0; Object.assign(r, { raw: tk.v }); continue; }   // 맨 앞 아이콘 글자 (뒤에 진짜 이름이 오면 바뀌어요)
            if (!stock) continue;
            Object.assign(headTo('raw'), { raw: tk.v, stock });
        } else if (tk.t === 'qty') {
            let r = dataTo(x => x.qty == null);
            if (!r) { d = recs.length; r = make(); }
            r.qty = tk.v;
            putData(r, tk);
        } else if (tk.t === 'money' && !tk.skip) {
            if (tk.per) {
                let r = dataTo(x => x.per == null);
                if (!r) { d = recs.length; r = make(); }
                r.per = tk.v;
                putData(r, tk);
            } else {
                let r = dataTo(x => !x.totals.length);
                if (!r) {
                    // 금액이 둘인 건(체결금액·정산금액)은 지금 건에, 아니면 새 건
                    if (d >= 0 && recs[d].qty != null && !recs[d + 1]) r = recs[d];
                    else { d = recs.length; r = make(); }
                }
                r.totals.push(tk.v);
                putData(r, tk);
            }
        }
    }
    // 아이콘 글자만 있고 아무것도 못 받은 건은 버려요
    const kept = recs.filter(r => r.qty != null || r.per != null || r.totals.length || r.date || r.side);
    // 날짜·종목이 빠진 건은 앞 건을 (맨 앞이면 뒤 건을) 따라요
    for (const key of ['date', 'raw']) {
        kept.forEach((r, i) => {
            if (r[key] != null) return;
            const from = kept.slice(0, i).reverse().find(x => x[key] != null) ?? kept.slice(i + 1).find(x => x[key] != null);
            if (from) { r[key] = from[key]; if (key === 'raw') r.stock = from.stock; }
        });
    }
    const out = [];
    let bad = 0;
    kept.forEach((r, seq) => {
        let amt = null;
        if (r.per != null && r.qty) {
            amt = r.per * r.qty;
            const near = r.totals.find(v => Math.abs(v - amt) <= Math.max(0.05, amt * 0.01));
            if (near) amt = near;   // 화면의 합계가 가격 × 수량과 거의 같으면 그 금액 (반올림 차이)
        } else if (r.totals.length) amt = Math.max(...r.totals);
        if (!(r.qty > 0) || !(amt > 0)) { bad++; return; }
        out.push({ seq, date: r.date ?? '', side: r.side ?? 'buy', sideKnown: !!r.side, raw: r.raw ?? '', stock: r.stock,
            qty: r.qty, amt: r.cur === 'usd' ? Math.round(amt * 100) / 100 : amt, price: amt / r.qty, cur: r.cur ?? 'krw' });
    });
    // 겹친 건(캡처 여러 장): 날짜·매수매도·종목·수량·금액이 같으면 하나만 recs에, 나머지는 overlaps에 (버리지 않아요)
    const seen = new Set();
    const overlaps = [];
    const recsOut = out.filter(r => {
        const key = [r.date, r.side, r.stock ? `${r.stock.kind}:${r.stock.code}` : normalize(r.raw), r.qty, r.amt].join('|');
        if (seen.has(key)) { overlaps.push(r); return false; }
        seen.add(key);
        return true;
    });
    const dated = recsOut.filter(r => r.date);
    const desc = dated.length > 1 && dated[0].date > dated.at(-1).date;
    const notes = [];
    if (!recsOut.length) notes.push('매수·매도 건을 찾지 못했어요. 날짜·매수/매도·수량·금액이 보이는 거래 내역 화면인지 확인해 주세요.');
    if (bad) notes.push(`수량·금액을 다 읽지 못한 ${bad}건은 뺐어요 (잘린 줄일 수 있어요).`);
    if (overlaps.length) notes.push(`똑같은 건 ${overlaps.length}개는 캡처가 겹친 것 같아 체크를 꺼 뒀어요 (진짜 두 번 거래했으면 그 건을 체크하세요).`);
    return { recs: recsOut, overlaps, bad, desc, note: notes.join(' ') };
}

/**
 * 나눠 산 평균 환율 칸용: 거래 내역 → 달러 구매 건 { date, amt }
 * @returns {{ buys: Array<{ date, amt, qty, price }>, sells: number, nodate: number, note: string }}
 */
export function parseTrades(text) {
    const { recs } = parseTradeHistory(text);
    const buys = [];
    let sells = 0;
    let nodate = 0;
    let krwOnly = 0;
    for (const t of recs) {
        if (t.side === 'sell') { sells++; continue; }
        if (t.cur !== 'usd') { krwOnly++; continue; }
        if (!t.date) nodate++;
        buys.push({ date: t.date, amt: t.amt, qty: t.qty, price: Math.round(t.price * 10000) / 10000 });
    }
    const notes = [];
    if (!recs.length) notes.push('구매·판매 글자를 찾지 못했어요. 거래 내역 화면의 글자를 붙여 넣었는지 확인해 주세요.');
    if (krwOnly) notes.push(`원화 금액만 있는 ${krwOnly}건은 뺐어요 (달러 금액이 필요해요).`);
    if (nodate) notes.push(`날짜를 못 찾은 ${nodate}건은 날짜를 직접 넣어 주세요.`);
    return { buys, sells, nodate, note: notes.join(' ') };
}
