/**
 * portfolio-store.js — 포트폴리오 저장 (이 기기의 브라우저에 계속 남아요)
 *
 * 다른 기능의 입력값·기록은 sessionStorage라 창을 닫으면 사라지지만(core/session.js),
 * 포트폴리오는 며칠·몇 달 두고 보는 거라 localStorage에 저장해요.
 *   - 이 기기(이 브라우저)에만 저장돼요. 서버로 보내지 않아요.
 *   - 지우려면 메뉴 → "기기 저장 데이터 삭제" (clearAll)
 *   - 브라우저가 저장을 막으면(사생활 보호 모드 등) 이 창에서만 기억하고, 화면에 그 사실을 알려요 (isPersistent).
 * MFC로 치면 레지스트리·ini 파일에 저장하는 것과 비슷해요. 다만 PC 전체가 아니라 이 브라우저·이 사이트 몫이에요.
 *
 * 저장된 데이터를 못 읽으면(깨짐·더 새 버전) 원본을 건드리지 않고 저장을 멈춰요 (getProblem).
 *   화면이 복구 카드를 보여주고, 사용자가 하나를 고르면(restoreGood · startNew · replaceAll) 다시 저장해요.
 *   되돌릴 수 있게 정상으로 열린 데이터를 하루 한 번 GOOD_KEY에 한 벌 더 둬요 (ini 파일의 .bak처럼).
 *
 * 저장 모양 (모양을 바꿔도 되도록 version은 올리지 말고 칸을 더해요: 올리면 열려 있던 옛 화면이 새 데이터를 못 읽어요)
 *   {
 *     version: 1,
 *     portfolios: [{ id, name, holdings: [보유 종목], assets: [주식 외 자산], trades: [매매 기록], history: [날마다 기록], targets: {목표 %}, rebal: {비중 맞추기 설정}, picks: [사려는 종목] }],   ← 지금은 하나만 써요 (여러 개는 나중에 화면만 추가)
 *     quotes: { 'kr:005930': { price, prev, open, session, tradedAt, delay, time, dps? (국내 주당 배당금) }, 'gold:XAU', 'coin:BTC' },   ← 마지막 시세 (오프라인일 때 지난 값)
 *     settings: { commKr, commUs, taxKr, usTax, usDeduction, etfTax, realizedUs, realizedYear, divTaxKr, divTaxUs },   ← 매도 시뮬레이션·예상 배당 설정 (바꾼 것만)
 *     backups: [{ name, at, kind: 'file' | 'copy' }],   ← 이 기기에서 만든 백업 (기기 데이터 삭제 때 지울 파일을 알려주려고. 백업 파일에는 넣지 않아요)
 *   }
 *   보유 종목 = { id, kind: 'kr' | 'us', code, name, market?(국내 K·Q·E), exchange?·type?·en?(미국),
 *               qty, avg (국내 원 / 미국 달러), buyFx (미국 매수 환율, null이면 기준 환율), addedAt,
 *               etfTax?(국내 ETF: 과세 ETF인지 사용자가 바꾼 값, 없으면 자동 — features/portfolio/etf-tax.js),
 *               sector?(비중 도넛 [섹터별]: 사용자가 직접 고른 섹터, 없으면 자동 — features/portfolio/sector.js) }
 *   매매 기록 = { id, date: '2026-12-01', side: 'buy' | 'sell' | 'edit'(고침) | 'split'(분할·병합), kind, code, name, price, qty, fx?(미국 환율),
 *               before?·after?(고침: { avg, qty, buyFx } 바꾸기 전·뒤),
 *               realized?(매도: 실현 손익 원 — 국내는 수수료·세금 뺀 뒤, 미국은 수수료만 뺀 세전), fee?, tax?, avg?(매도 때 평단), at,
 *               from?·to?(분할·병합: from주 → to주), fixed?(분할: 사용자가 수량·평단을 직접 맞춤), fxOk?(환율을 확인한 기록) }
 *   목표 % = { 'kr:005930': 30, 'us:SCHD': 45, 'asset:<자산 id>': 10 } (비중 맞추기, features/portfolio/rebalance.js) — 종목을 빼도 남겨 둬요 (다시 담거나 되돌리면 그대로)
 *   비중 맞추기 설정 = { scope: 'stock' | 'all', tolerance: 허용 %p, usFrac: 미국 소수점 } (바꾼 것만, 처음 값은 REBAL_DEFAULTS)
 *   사려는 종목(후보) = [{ kind, code, name, market?·exchange?·type?·en? }] — 아직 안 가진 종목을 비중 맞추기에 0주로 넣어 "몇 주 사기"를 계산해요
 *               (유명 포트폴리오 [상위 N종목 따라가기], features/famous/). 보유 종목·평가금액·자산 추이에는 들어가지 않아요. 담으면 보유 종목이 돼요.
 *   주식 외 자산 = 펀드·CMA·채권·금·코인·예금·적금 (모양은 features/portfolio/assets.js). 예전 저장에는 없어서 load에서 빈 목록을 붙여요.
 *   날마다 기록 = { d: '2026-12-01', v: 평가금액, c: 매입금액, kr: 국내 평가금액, us: 미국 평가금액(원), o?: 주식 외 자산(원), fx: 그날 기준 환율 }
 *               (자산 추이 그래프용, 하루 한 줄 — 그날 마지막으로 받은 시세로 덮어써요, features/portfolio/history.js)
 *               est?(거래 내역으로 채운 추정 기록), px?('c': 그날 실제 종가로 계산)
 */
const KEY = 'stockTools.portfolio';
/** 마지막으로 정상으로 열린 데이터 한 벌: 첫 줄은 날짜, 그다음은 KEY에 있던 글자 그대로 */
const GOOD_KEY = 'stockTools.portfolioGood';
/** 읽지 못해서 따로 옮겨 둔 원본 (복구를 고른 뒤, 가장 최근 것 하나) */
const BROKEN_KEY = 'stockTools.portfolioBroken';
const VERSION = 1;
const listeners = new Set();
/**
 * 데이터 세대: 기기 저장 데이터 삭제·백업으로 바꾸기·다른 탭에서 지우기 때 1씩 올려요.
 * 오래 걸리는 일(과거 채우기 등)이 시작할 때 값을 기억해 두고, 끝났을 때 바뀌었으면 저장하지 않아요
 * (지운 뒤에 옛 데이터로 계산한 기록이 다시 생기지 않게).
 */
let gen = 0;
export const dataGen = () => gen;

/** localStorage를 쓸 수 있는지 (사생활 보호 모드·저장 막힘이면 false → 이 창에서만 기억) */
let persistent = true;

const empty = () => ({ version: VERSION, portfolios: [{ id: 'main', name: '내 포트폴리오', holdings: [], assets: [], trades: [], history: [], targets: {}, rebal: {} }], quotes: {}, settings: {}, backups: [] });

/** 저장된 데이터를 못 읽은 상태 { kind: 'broken' | 'newer', raw } — null이 아니면 아무것도 저장하지 않아요 */
let problem = null;

const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
/** 목록 칸이 맞는지 (예전 저장에는 없는 칸도 있어서 비어 있는 건 괜찮아요) */
const listOk = (x) => x == null || (Array.isArray(x) && x.every(isObj));
const objOk = (x) => x == null || isObj(x);

/**
 * 저장된 글자 → 데이터
 * @returns {{ state: object } | { problem: 'broken' | 'newer' }}
 */
function readState(raw) {
    let saved;
    try { saved = JSON.parse(raw); } catch { return { problem: 'broken' }; }
    if (isObj(saved) && saved.version > VERSION) return { problem: 'newer' };
    if (!isObj(saved) || saved.version !== VERSION || !Array.isArray(saved.portfolios) || !saved.portfolios.length) return { problem: 'broken' };
    const ok = saved.portfolios.every(p => isObj(p) && Array.isArray(p.holdings) && [p.holdings, p.assets, p.trades, p.history, p.picks].every(listOk)
        && objOk(p.targets) && objOk(p.rebal));
    if (!ok || !objOk(saved.quotes) || !objOk(saved.settings) || !listOk(saved.backups)) return { problem: 'broken' };
    saved.quotes ??= {};
    saved.settings ??= {};
    saved.backups ??= [];
    saved.portfolios.forEach(p => { p.trades ??= []; p.history ??= []; p.assets ??= []; p.targets ??= {}; p.rebal ??= {}; });
    return { state: saved };
}

const read = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const drop = (key) => { try { localStorage.removeItem(key); } catch { /* 막혀 있으면 지울 것도 없어요 */ } };

/** 내 기기 날짜 'YYYY-MM-DD' */
const dayText = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** 보관한 정상본 → { day, raw } (없거나 그것도 못 읽으면 null) */
function readGood() {
    const text = read(GOOD_KEY);
    const cut = text?.indexOf('\n') ?? -1;
    if (cut < 0) return null;
    const raw = text.slice(cut + 1);
    return readState(raw).state ? { day: text.slice(0, cut), raw } : null;
}

/** 정상으로 열린 데이터를 하루 한 번 한 벌 더 (자리가 없으면 건너뛰어요) */
function keepGood(raw) {
    const day = dayText();
    if (read(GOOD_KEY)?.startsWith(`${day}\n`)) return;
    try { localStorage.setItem(GOOD_KEY, `${day}\n${raw}`); } catch { /* 자리가 없으면 지난번 정상본을 그대로 둬요 */ }
}

function load() {
    problem = null;
    let raw;
    try {
        raw = localStorage.getItem(KEY);
    } catch {
        persistent = false;   // 브라우저가 저장소를 막았어요
        return empty();
    }
    if (!raw) return empty();
    const res = readState(raw);
    if (res.problem) {
        console.warn('[포트폴리오] 저장된 데이터를 읽지 못했어요:', res.problem);
        problem = { kind: res.problem, raw };
        return empty();
    }
    keepGood(raw);
    return res.state;
}

let state = load();

function persist() {
    if (!problem) {
        try {
            // 아무것도 안 담았으면 기기에 남기지 않아요 (빈 칸을 만들어 두지 않게)
            if (!hasData()) { localStorage.removeItem(KEY); localStorage.removeItem(GOOD_KEY); }
            else save(JSON.stringify(state));
            persistent = true;
        } catch {
            persistent = false;   // 저장 공간이 꽉 찼거나 막혀 있어요 → 이 창에서만 기억
        }
    }
    listeners.forEach(fn => fn());
}

/** 저장 (자리가 없으면 정상본 한 벌을 비우고 한 번 더: 지금 데이터가 먼저예요) */
function save(raw) {
    try {
        localStorage.setItem(KEY, raw);
    } catch (err) {
        if (read(GOOD_KEY) == null) throw err;
        drop(GOOD_KEY);
        localStorage.setItem(KEY, raw);
    }
}

/* ---------- 저장된 데이터를 못 읽었을 때 ---------- */

/**
 * 못 읽은 상태 (정상이면 null)
 * @returns {{ kind: 'broken' | 'newer', raw: string, goodDay: string | null } | null}
 */
export const getProblem = () => (problem ? { ...problem, goodDay: readGood()?.day ?? null } : null);

/** 못 읽은 원본을 BROKEN_KEY로 옮겨 적어요 @returns {boolean} 적었는지 (자리가 없으면 false → 원본을 그대로 둬요) */
function keepBroken() {
    if (!problem) return true;
    try {
        localStorage.setItem(BROKEN_KEY, problem.raw);
        return true;
    } catch {
        return false;
    }
}

/** 마지막 정상본으로 되돌리기 (못 읽은 원본은 따로 보관) @returns {boolean} 되돌렸는지 */
export function restoreGood() {
    const good = readGood();
    if (!problem || !good || !keepBroken()) return false;
    try { localStorage.setItem(KEY, good.raw); } catch { return false; }
    gen++;
    state = load();
    listeners.forEach(fn => fn());
    deviceListeners.forEach(fn => fn());
    return true;
}

/** 빈 포트폴리오로 새로 시작 (못 읽은 원본은 따로 보관) @returns {boolean} */
export function startNew() {
    if (!problem || !keepBroken()) return false;
    gen++;
    problem = null;
    state = empty();
    persist();
    deviceListeners.forEach(fn => fn());
    return true;
}

/** 따로 보관한 못 읽은 원본 글자 (없으면 null) */
export const getBroken = () => read(BROKEN_KEY);

/** 보관한 못 읽은 원본 지우기 */
export function clearBroken() {
    drop(BROKEN_KEY);
    listeners.forEach(fn => fn());
    deviceListeners.forEach(fn => fn());
}

/** 바뀔 때마다 알려줘요. @returns 그만 듣기 함수 */
export function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
}

/** 기기에 저장되고 있는지 (false면 창을 닫으면 사라져요) */
export const isPersistent = () => persistent;

const main = () => state.portfolios[0];

/** 지금 포트폴리오의 보유 종목 (복사본이 아니라서 바꾸지 말고 아래 함수를 쓰세요) */
export const getHoldings = () => main().holdings;

/** 같은 종목 찾기 (국내·미국 + 코드) */
export const findHolding = (kind, code) => main().holdings.find(h => h.kind === kind && h.code === code) ?? null;

const newId = () => `h${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** 담기 @returns 담은 종목 */
export function addHolding(h) {
    const item = { ...h, id: newId(), addedAt: Date.now() };
    main().holdings.push(item);
    persist();
    return item;
}

/** 고치기 (평단·수량·매수 환율) */
export function updateHolding(id, patch) {
    const h = main().holdings.find(x => x.id === id);
    if (!h) return;
    Object.assign(h, patch);
    persist();
}

/** 빼기 @returns { item, index } (되돌리기용) 또는 null */
export function removeHolding(id) {
    const list = main().holdings;
    const index = list.findIndex(x => x.id === id);
    if (index < 0) return null;
    const [item] = list.splice(index, 1);
    persist();
    return { item, index };
}

/** 뺀 종목 되돌리기 (원래 자리로) */
export function restoreHolding({ item, index }) {
    const list = main().holdings;
    if (list.some(x => x.id === item.id)) return;
    list.splice(Math.min(index, list.length), 0, item);
    persist();
}

/* ---------- 주식 외 자산 (펀드·CMA·채권·금·코인·예금·적금) ---------- */

/** 지금 포트폴리오의 주식 외 자산 (바꾸지 말고 아래 함수를 쓰세요) */
export const getAssets = () => main().assets;

/** 담기 @returns 담은 자산 */
export function addAsset(a) {
    const item = { ...a, id: `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, addedAt: Date.now() };
    main().assets.push(item);
    persist();
    return item;
}

/** 고치기 (종류는 그대로, 값만 통째로) */
export function updateAsset(id, patch) {
    const a = main().assets.find(x => x.id === id);
    if (!a) return;
    Object.assign(a, patch);
    persist();
}

/** 빼기 @returns { item, index } (되돌리기용) 또는 null */
export function removeAsset(id) {
    const list = main().assets;
    const index = list.findIndex(x => x.id === id);
    if (index < 0) return null;
    const [item] = list.splice(index, 1);
    persist();
    return { item, index };
}

/** 뺀 자산 되돌리기 */
export function restoreAsset({ item, index }) {
    const list = main().assets;
    if (list.some(x => x.id === item.id)) return;
    list.splice(Math.min(index, list.length), 0, item);
    persist();
}

/* ---------- 매매 기록 ---------- */

/** 매매 기록 (오래된 것부터 저장, 화면에서 최근 것부터 보여줘요) */
export const getTrades = () => main().trades;

/** 기록 남기기 @returns 남긴 기록 */
export function addTrade(t) {
    const item = { ...t, id: `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, at: Date.now() };
    main().trades.push(item);
    persist();
    return item;
}

/** 기록 고치기 (환율 바로잡기) */
export function updateTrade(id, patch) {
    const t = main().trades.find(x => x.id === id);
    if (!t) return;
    Object.assign(t, patch);
    persist();
}

/** 기록 지우기 (보유 종목은 그대로) @returns { item, index } (되돌리기용) 또는 null */
export function removeTrade(id) {
    const list = main().trades;
    const index = list.findIndex(x => x.id === id);
    if (index < 0) return null;
    const [item] = list.splice(index, 1);
    persist();
    return { item, index };
}

/** 지운 기록 되돌리기 */
export function restoreTrade({ item, index }) {
    const list = main().trades;
    if (list.some(x => x.id === item.id)) return;
    list.splice(Math.min(index, list.length), 0, item);
    persist();
}

/* ---------- 날마다 기록 (자산 추이) ---------- */

/** 이만큼 지난 기록은 지워요 (하루 한 줄이라 3년이면 약 1,100줄, 80KB 정도) */
const HISTORY_DAYS = 3 * 366;

/** 날마다 기록 (오래된 날부터) */
export const getHistory = () => main().history;

/**
 * 그날 기록 남기기: 같은 날이 있으면 덮어써요 (그날 마지막으로 받은 시세가 남아요)
 * 저장 횟수를 줄이려고 값이 같으면 저장하지 않아요.
 * @param {{ d: string, v: number, c: number, kr: number, us: number, fx: number }} entry
 */
export function recordHistory(entry) {
    const list = main().history;
    const last = list.at(-1);
    if (last?.d === entry.d) {
        if (last.v === entry.v && last.c === entry.c && last.fx === entry.fx) return;
        list[list.length - 1] = entry;
    } else if (!last || last.d < entry.d) {
        list.push(entry);
    } else {
        // 기기 시계가 거꾸로 간 경우 등: 날짜 자리를 찾아 넣거나 바꿔요
        const i = list.findIndex(x => x.d >= entry.d);
        if (list[i].d === entry.d) list[i] = entry;
        else list.splice(i, 0, entry);
    }
    cutOld(list);
    persist();
}

/** 오래된 실제 기록 지우기 (추정 기록은 5년 치라도 수가 적어서 남겨요) */
function cutOld(list) {
    const cut = new Date(Date.now() - HISTORY_DAYS * 86400000).toISOString().slice(0, 10);
    for (let i = list.length - 1; i >= 0; i--) if (list[i].d < cut && !list[i].est) list.splice(i, 1);
}

/**
 * 거래 내역으로 채운 추정 기록 넣기: 전에 채운 추정 기록은 지우고, 실제 기록이 없는 날만 넣어요 (같은 날은 실제 기록이 이겨요)
 * @returns {number} 넣은 날 수
 */
export function setEstHistory(entries) {
    const list = main().history;
    const real = list.filter(x => !x.est);
    const realDays = new Set(real.map(x => x.d));
    const add = entries.filter(x => !realDays.has(x.d)).map(x => ({ ...x, est: true }));
    list.splice(0, list.length, ...[...add, ...real].sort((a, b) => a.d.localeCompare(b.d)));
    persist();
    return add.length;
}

/**
 * 그 기간의 실제 기록을 추정으로 표시 (분할한 날 ~ 앱에 적기 전날: 옛 수량 × 바뀐 가격으로 남은 기록).
 * 다음에 과거를 채울 때 새로 계산한 값으로 바뀌고, 못 채우는 동안은 그대로 보여요.
 * @returns {Array} 표시하기 전 기록 (되돌리기용)
 */
export function markEstimated(from, before) {
    const rows = main().history.filter(x => !x.est && x.d >= from && x.d < before);
    const old = rows.map(x => ({ ...x }));
    rows.forEach(x => { x.est = true; });
    if (rows.length) persist();
    return old;
}

/** markEstimated 되돌리기: 그날 기록을 원래 값으로 */
export function restoreHistory(rows) {
    if (!rows.length) return;
    const days = new Set(rows.map(x => x.d));
    const list = main().history;
    list.splice(0, list.length, ...[...list.filter(x => !days.has(x.d)), ...rows].sort((a, b) => a.d.localeCompare(b.d)));
    persist();
}

/** 추정 기록만 지우기 @returns {number} 지운 날 수 */
export function clearEstHistory() {
    const list = main().history;
    const real = list.filter(x => !x.est);
    const n = list.length - real.length;
    if (n) { list.splice(0, list.length, ...real); persist(); }
    return n;
}

/* ---------- 마지막 시세 ---------- */

export const quoteKey = (kind, code) => `${kind}:${code}`;
export const getQuotes = () => state.quotes;

/** 받은 시세를 합쳐 저장 (담겨 있지 않은 종목의 시세는 지워요) */
export function saveQuotes(fresh) {
    const keep = new Set([...main().holdings, ...(main().picks ?? [])].map(h => quoteKey(h.kind, h.code)));   // 후보 시세도 남겨요
    for (const a of main().assets) {
        if (a.type === 'gold') keep.add('gold:XAU');
        if (a.type === 'coin') keep.add(`coin:${a.code}`);
    }
    const next = {};
    for (const [k, v] of Object.entries({ ...state.quotes, ...fresh })) if (keep.has(k)) next[k] = v;
    state.quotes = next;
    persist();
}

/* ---------- 매도 시뮬레이션 설정 ---------- */

/** 처음 값 (%, 원). 손익 계산기와 같은 기본값이에요 (core/market.js MARKETS) */
export const DEFAULT_SETTINGS = {
    commKr: 0.015,        // 국내 수수료 (매수·매도 각각)
    commUs: 0.10,         // 미국 수수료 (매수·매도 각각)
    taxKr: 0.20,          // 국내 증권거래세 (매도금액, ETF는 0)
    etfTax: 15.4,         // 국내 과세 ETF 매매차익 배당소득세
    usTax: 22,            // 해외 양도소득세 (지방소득세 포함)
    usDeduction: 2500000, // 해외 양도소득 기본 공제 (1년)
    realizedUs: 0,        // 올해 이미 실현한 해외 손익 (원)
    divTaxKr: 15.4,       // 국내 배당소득세 (예상 배당)
    divTaxUs: 15,         // 미국 배당 원천징수 (한미 조세조약, 국내 추가 없음)
};

const thisYear = () => new Date().getFullYear();

/** 설정 (바꾸지 않은 칸은 처음 값). 올해 실현 손익은 해가 바뀌면 0으로 */
export function getSettings() {
    const s = { ...DEFAULT_SETTINGS, ...state.settings };
    if (state.settings?.realizedYear !== thisYear()) s.realizedUs = 0;
    return s;
}

/** 설정 바꾸기 (예: { commKr: 0.01 }) */
export function setSettings(patch) {
    state.settings = { ...state.settings, ...patch };
    if ('realizedUs' in patch) state.settings.realizedYear = thisYear();
    persist();
}

/** 설정을 처음 값으로 */
export function resetSettings() {
    state.settings = {};
    persist();
}

/* ---------- 비중 맞추기 (목표 %, features/portfolio/rebalance.js) ---------- */

/** 비중 맞추기 처음 값: 범위 주식만, 허용 범위 1%p, 미국 정수 주 */
export const REBAL_DEFAULTS = { scope: 'stock', tolerance: 1, usFrac: false };

/** 목표 % { 'kr:005930': 30, 'asset:<id>': 10 } (바꾸지 말고 아래 함수를 쓰세요) */
export const getTargets = () => main().targets ?? {};

/** 목표 하나 바꾸기 (pct가 0 이상 숫자가 아니면 그 목표를 지워요 = 빈 칸) */
export function setTarget(key, pct) {
    const next = { ...getTargets() };
    if (Number.isFinite(pct) && pct >= 0) next[key] = pct;
    else delete next[key];
    main().targets = next;
    persist();
}

/** 목표 통째로 바꾸기 ([지금 비중으로 채우기]·[똑같이 나누기]·[목표 지우기]) */
export function setTargets(obj) {
    main().targets = { ...obj };
    persist();
}

/** 사려는 종목(후보) 목록 — 이미 담은 종목은 빼고 돌려줘요 (담으면 저절로 보유 종목이 돼요) */
export function getPicks() {
    const held = new Set(main().holdings.map(h => quoteKey(h.kind, h.code)));
    return (main().picks ?? []).filter(p => !held.has(quoteKey(p.kind, p.code)));
}

/** 후보 통째로 바꾸기 (유명 포트폴리오 적용·되돌리기·[빼기]) */
export function setPicks(list) {
    main().picks = list.map(p => ({ ...p }));
    persist();
}

/** 비중 맞추기 설정 (바꾸지 않은 칸은 처음 값) */
export const getRebal = () => ({ ...REBAL_DEFAULTS, ...(main().rebal ?? {}) });

/** 비중 맞추기 설정 바꾸기 (예: { scope: 'all' }) */
export function setRebal(patch) {
    main().rebal = { ...(main().rebal ?? {}), ...patch };
    persist();
}

/* ---------- 기기 저장 데이터 ---------- */

const filled = (o) => !!o && Object.keys(o).length > 0;

/**
 * 기기에 남길 게 있는지: 보유 종목·주식 외 자산·매매 기록·자산 추이 기록·비중 맞추기 목표와 설정·매도 설정·이 기기에서 만든 백업 목록 중 하나라도
 * (없으면 persist가 저장을 지워요 — 그래서 바꾼 수수료·목표만 있어도 남겨야 해요)
 */
export const hasData = () => state.portfolios.some(p => p.holdings.length > 0 || p.assets?.length > 0 || p.trades?.length > 0 || p.history?.length > 0
    || filled(p.targets) || filled(p.rebal) || p.picks?.length > 0)
    || filled(state.settings) || state.backups?.length > 0;

/** 매매 기록 수 (삭제 확인창 문구용) */
export const tradeCount = () => state.portfolios.reduce((n, p) => n + (p.trades?.length ?? 0), 0);

/** 보유 종목 수 (삭제 확인창 문구용) */
export const holdingCount = () => state.portfolios.reduce((n, p) => n + p.holdings.length, 0);

/** 주식 외 자산 수 (삭제 확인창 문구용) */
export const assetCount = () => state.portfolios.reduce((n, p) => n + (p.assets?.length ?? 0), 0);

/* ---------- 백업 파일 (features/portfolio/backup.js가 파일로 만들고 읽어요) ---------- */

/** 백업에 넣을 것: 보유 종목·주식 외 자산·매매 기록·자산 추이·비중 맞추기 목표 %와 설정·수수료/세율 설정 (시세는 다시 받으면 돼서 빼요) */
export function exportData() {
    return {
        version: VERSION,
        portfolios: state.portfolios.map(p => ({ id: p.id, name: p.name, holdings: p.holdings, assets: p.assets ?? [], trades: p.trades ?? [], history: p.history ?? [], targets: p.targets ?? {}, rebal: p.rebal ?? {}, picks: p.picks ?? [] })),
        settings: state.settings ?? {},
    };
}

/**
 * 백업으로 통째로 바꾸기 (검사는 backup.js가 먼저 해요). 이 기기에서 만든 백업 목록은 이 기기 것이라 그대로 둬요
 * @returns {boolean} 바꿨는지 (못 읽은 원본을 따로 보관할 자리가 없으면 false)
 */
export function replaceAll(data) {
    if (!keepBroken()) return false;
    problem = null;
    gen++;   // 옛 데이터로 하던 계산은 저장하지 않게
    state = {
        version: VERSION,
        portfolios: data.portfolios.map(p => ({ id: p.id, name: p.name, holdings: p.holdings, assets: p.assets ?? [], trades: p.trades ?? [], history: p.history ?? [], targets: p.targets ?? {}, rebal: p.rebal ?? {}, picks: p.picks ?? [] })),
        quotes: {},
        settings: data.settings ?? {},
        backups: state.backups ?? [],
    };
    persist();
    return true;
}

/* ---------- 이 기기에서 만든 백업 ---------- */

/**
 * 백업을 만들었다고 적어 둬요 (파일 이름·시각). 기기 저장 데이터를 지울 때 "직접 지울 파일" 목록으로 보여줘요.
 * 웹페이지는 내려받은 파일을 지울 수 없어서, 어떤 파일이 생겼는지라도 알려주려는 거예요.
 * @param {string} name - 파일 이름 (복사는 '')
 * @param {'file' | 'copy'} kind
 */
export function recordBackup(name, kind = 'file') {
    state.backups = [...(state.backups ?? []), { name, at: Date.now(), kind }];
    persist();
}

/* ---------- 화면: 카드 접기 상태 (portfolio/fold.js) ---------- */

/**
 * 포트폴리오 화면의 카드를 접고 펼친 상태 { dividend: true, list: false, ... } — 이 기기에 기억해요.
 * 포트폴리오 데이터와 따로 저장해서 백업 파일에는 들어가지 않아요. 기기 저장 데이터 삭제(clearAll) 때 함께 지워요.
 */
const FOLD_KEY = 'stockTools.portfolioFold';
/** localStorage의 작은 객체 읽기 (없거나 깨졌으면 빈 객체) */
const readObj = (key) => {
    try { const o = JSON.parse(localStorage.getItem(key) ?? '{}'); return o && typeof o === 'object' ? o : {}; } catch { return {}; }
};
let fold = readObj(FOLD_KEY);

/** 포트폴리오 말고 이 기기에 남는 것(카드 접기·캡처 이름)이 바뀌면 알려줘요 (메뉴의 기기 삭제 버튼) */
const deviceListeners = new Set();
export function subscribeDevice(fn) {
    deviceListeners.add(fn);
    return () => deviceListeners.delete(fn);
}

export const getFold = () => fold;

/** @param {string} id - 카드 id, @param {boolean} folded */
export function setFold(id, folded) {
    fold = { ...fold, [id]: folded };
    try { localStorage.setItem(FOLD_KEY, JSON.stringify(fold)); } catch { /* 막혀 있으면 이 창에서만 기억 */ }
    deviceListeners.forEach(fn => fn());
}

/**
 * 캡처 글자로 담기: 목록에서 못 찾은 이름에 사용자가 골라 준 종목 (다음부터 바로 찾게)
 * { 비교글자: { kind, code } } — 예: "미국배당주슈왑etf" → { kind: 'us', code: 'SCHD' }
 */
const ALIAS_KEY = 'stockTools.pasteAlias';
let aliases = readObj(ALIAS_KEY);

export const getAliases = () => aliases;

export function setAlias(key, stock) {
    aliases = { ...aliases, [key]: { kind: stock.kind, code: stock.code } };
    try { localStorage.setItem(ALIAS_KEY, JSON.stringify(aliases)); } catch { /* 막혀 있으면 이 창에서만 기억 */ }
    deviceListeners.forEach(fn => fn());
}

/** 기기 저장 데이터 삭제로 지울 게 있는지: 포트폴리오(hasData) + 못 읽은 원본·정상본 + 캡처 글자로 고른 종목 이름 + 카드 접기 상태 */
export const hasDeviceData = () => hasData() || !!problem || read(BROKEN_KEY) != null || read(GOOD_KEY) != null || filled(aliases) || filled(fold);

/** 이 기기에서 만든 백업 (오래된 것부터) */
export const getBackups = () => state.backups ?? [];

/** 이 기기에 저장한 포트폴리오를 모두 지워요 (메뉴 → 기기 저장 데이터 삭제) */
export function clearAll() {
    gen++;   // 하던 과거 채우기·거래 내역 담기가 끝나도 저장하지 않게
    problem = null;
    state = empty();
    try {
        localStorage.removeItem(KEY);
        localStorage.removeItem(GOOD_KEY);
        localStorage.removeItem(BROKEN_KEY);
        localStorage.removeItem(FOLD_KEY);
        localStorage.removeItem(ALIAS_KEY);
    } catch { /* 막혀 있으면 지울 것도 없어요 */ }
    fold = {};
    aliases = {};
    listeners.forEach(fn => fn());
    deviceListeners.forEach(fn => fn());
}

// 다른 탭에서 바꾸면 이 탭도 따라가요 (같은 사이트를 두 탭에 열어 둔 경우)
// 카드 접기·캡처 이름도 다시 읽어요: 다른 탭에서 기기 저장 데이터를 지웠는데 이 탭 메모리의 옛 값을 다음 저장 때 다시 쓰지 않게
window.addEventListener('storage', (e) => {
    if (e.key === FOLD_KEY || e.key === null) fold = readObj(FOLD_KEY);
    if (e.key === ALIAS_KEY || e.key === null) aliases = readObj(ALIAS_KEY);
    if (e.key !== KEY && e.key !== null) return deviceListeners.forEach(fn => fn());
    if (e.newValue == null) gen++;   // 다른 탭에서 지웠어요 → 이 탭에서 하던 계산은 저장하지 않게
    state = load();
    listeners.forEach(fn => fn());
    deviceListeners.forEach(fn => fn());
});
