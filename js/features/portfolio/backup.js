/**
 * portfolio/backup.js — 백업 파일 저장 · 불러오기
 *
 * 포트폴리오는 이 브라우저(localStorage)에만 있어서, 휴대폰 ↔ PC나 로컬 ↔ 배포 사이트로 옮기려면 파일이 필요해요.
 *   저장: 보유 종목·주식 외 자산·매매 기록·자산 추이 기록·비중 맞추기 목표와 설정·매도 설정(수수료·세율)을
 *         JSON 글자 파일로 내려받아요 (메모장으로 열 수 있어요). 시세는 빼요.
 *   불러오기: 파일을 골라 검사한 뒤, 맞으면 지금 포트폴리오를 통째로 바꿔요 (합치지 않아요 — 수량이 두 번 들어가지 않게).
 *     검사는 모양과 타입을 꼼꼼히 봐요: 받은 글자(카톡 등)가 화면 HTML에 그대로 들어가거나, 칸이 빠져 계산이 멈추지 않게.
 *     보유 종목·자산·매매 기록·추이 기록은 하나라도 이상하면 통째로 거절하고, 설정·비중 맞추기 설정은 이상한 칸만 버려요(처음 값).
 *   복사 / 붙여넣기: 파일 대신 같은 내용을 글자로 복사해 다른 기기에 붙여 넣어요 (기기에 파일이 남지 않아요).
 * 웹페이지는 내려받은 파일을 지울 수 없어서, 만든 파일 이름을 적어 두고(portfolio-store recordBackup)
 * 기기 저장 데이터를 지울 때 저장 위치(downloadPlace)와 함께 "직접 지울 파일"로 보여줘요.
 * MFC로 치면 CArchive로 Serialize하는 대신, 사람이 읽을 수 있는 JSON 글자로 저장하는 것과 같아요.
 */
import { exportData, recordBackup, DEFAULT_SETTINGS } from '../../core/portfolio-store.js';

/** 파일 맨 앞의 표시 (다른 JSON 파일을 잘못 고르면 알아보려고) */
const APP = 'jireh-portfolio';

/** 백업 파일 이름: jireh-portfolio-2026-12-01.json */
export function backupName(date = new Date()) {
    const p = (n) => String(n).padStart(2, '0');
    return `${APP}-${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}.json`;
}

/** 백업 내용 (파일·복사 공용). pretty: 사람이 읽기 좋게 줄을 나눠요 (파일), 아니면 한 줄 (복사) */
export function backupText(pretty = true) {
    const data = { app: APP, savedAt: new Date().toISOString(), ...exportData() };
    return pretty ? JSON.stringify(data, null, 2) : JSON.stringify(data);
}

/** 백업 파일을 내려받게 해요 (휴대폰은 "파일에 저장"·공유가 떠요). 만든 파일 이름을 이 기기에 적어 둬요 */
export function downloadBackup() {
    const name = backupName();
    download(name, backupText(true), 'application/json');
    recordBackup(name, 'file');
    return name;
}

/** 글자를 파일로 내려받기 */
function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** 읽지 못한 원본을 글자 그대로 내려받아요 (불러오기용 백업이 아니라 직접 살펴보거나 맡기려고) */
export function downloadRaw(text) {
    download(`jireh-portfolio-원본-${backupName().slice(APP.length + 1, -5)}.txt`, text, 'text/plain');
}

/**
 * 백업을 글자로 복사해요. 클립보드에 못 넣으면(오래된 브라우저·권한) false → 화면에 글자를 보여줘 직접 복사하게 해요.
 * @returns {Promise<{ ok: boolean, text: string }>}
 */
export async function copyBackup() {
    const text = backupText(false);
    let ok = false;
    try {
        await navigator.clipboard.writeText(text);
        ok = true;
    } catch { /* 아래에서 직접 복사하게 해요 (그 창에서 실제로 복사하면 그때 적어요 — showText onCopy) */ }
    if (ok) recordBackup('', 'copy');   // 실제로 복사했을 때만 "복사 N번"으로 세요
    return { ok, text };
}

/**
 * 이 기기에서 내려받은 파일이 보통 저장되는 곳 (브라우저는 실제 경로를 알려주지 않아서, 기기 종류로 짐작해요)
 * @returns {string[]} 안내 줄
 */
export function downloadPlace(ua = navigator.userAgent) {
    if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) {
        return ['아이폰·아이패드: 파일 앱 → 나의 iPhone(iPad) → 다운로드', '(저장할 때 "파일에 저장"으로 다른 곳을 골랐다면 그 위치)'];
    }
    if (/Android/.test(ua)) {
        return ['안드로이드: 내 파일(파일) 앱 → 다운로드(Download) 폴더', '(삼성 인터넷·크롬 모두 보통 같은 폴더)'];
    }
    if (/Macintosh|Mac OS X/.test(ua)) {
        return ['Mac: Finder → 다운로드 폴더'];
    }
    return ['PC: 파일 탐색기 → 다운로드 폴더 (보통 C:\\Users\\사용자 이름\\Downloads)', '(브라우저 설정에서 저장 위치를 바꿨다면 그 폴더)'];
}

const isNum = (n) => typeof n === 'number' && Number.isFinite(n);
/** 없거나(null·undefined) 숫자 */
const optNum = (n) => n == null || isNum(n);
const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const isStr = (s, max = 200) => typeof s === 'string' && s.length <= max;
/** 'YYYY-MM-DD' (진짜 있는 날) */
const isDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
/** id: 이 앱이 만드는 모양(영문·숫자·_-)만 — 화면 HTML 속성·선택자에 들어가도 안전하게 */
const isId = (s) => typeof s === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(s);
/** 종목 코드·거래소 (005930, BRK.B, NASDAQ) */
const isCode = (s) => typeof s === 'string' && /^[A-Za-z0-9.-]{1,20}$/.test(s);
const oneOf = (v, list) => list.includes(v);

/** 보유 종목 한 개가 맞는 모양인지 */
function validHolding(h) {
    return isObj(h) && isId(h.id) && (h.kind === 'kr' || h.kind === 'us') && isCode(h.code) && isStr(h.name)
        && isNum(h.qty) && h.qty > 0 && isNum(h.avg) && h.avg > 0
        && (h.buyFx == null || (isNum(h.buyFx) && h.buyFx > 0))
        && (h.kind === 'kr' || isCode(h.exchange))
        && (h.market == null || isStr(h.market, 4)) && (h.type == null || isStr(h.type, 20)) && (h.en == null || isStr(h.en))
        && (h.etfTax == null || typeof h.etfTax === 'boolean') && (h.sector == null || isStr(h.sector, 60)) && optNum(h.addedAt);
}

/** 예금·적금 공통 칸 (이율·가입일·이자 방식·세금) */
const validSavingCommon = (a) => isNum(a.rate) && a.rate >= 0 && a.rate <= 100 && isDay(a.start)
    && oneOf(a.comp, ['simple', 'monthly']) && oneOf(a.tax, ['normal', 'pref', 'free']);

/**
 * 주식 외 자산 한 개가 맞는 모양인지 (종류마다 계산에 꼭 필요한 칸까지 — assets.js 모양)
 * 예: 예금에 가입일·만기일이 없으면 이자 계산(savingAt)이 멈춰서 포트폴리오 화면 전체가 안 그려져요.
 */
function validAsset(a) {
    if (!isObj(a) || !isId(a.id) || !isStr(a.name) || !optNum(a.addedAt)) return false;
    switch (a.type) {
        case 'gold':
            return isNum(a.qty) && a.qty > 0 && isNum(a.avg) && a.avg >= 0;
        case 'coin':
            return typeof a.code === 'string' && /^[A-Z0-9]{2,10}$/.test(a.code) && isNum(a.qty) && a.qty > 0 && isNum(a.avg) && a.avg >= 0;
        case 'deposit':
            return isNum(a.principal) && a.principal > 0 && validSavingCommon(a) && isDay(a.end) && a.end > a.start;
        case 'saving':
            return isNum(a.monthly) && a.monthly > 0 && Number.isInteger(a.months) && a.months >= 1 && a.months <= 600 && validSavingCommon(a);
        case 'value':
            return oneOf(a.kind, ['fund', 'cma', 'bond', 'etc']) && oneOf(a.cur, ['krw', 'usd'])
                && isNum(a.principal) && a.principal >= 0 && isNum(a.value) && a.value >= 0
                && (a.valueAt == null || isDay(a.valueAt)) && (a.src == null || isStr(a.src, 500));
        default:
            return false;
    }
}

/** 고침 기록의 바꾸기 전·뒤 { avg, qty, buyFx } */
const validFix = (x) => x == null || (isObj(x) && isNum(x.avg) && isNum(x.qty) && (x.buyFx == null || isNum(x.buyFx)));

/** 매매 기록 한 개가 맞는 모양인지 (실현 손익 같은 숫자 칸이 글자면 합계가 이어 붙여져서 거절해요) */
function validTrade(t) {
    return isObj(t) && isId(t.id) && oneOf(t.side, ['buy', 'sell', 'edit', 'split']) && (t.kind === 'kr' || t.kind === 'us')
        && isCode(t.code) && isStr(t.name) && isDay(t.date)
        && isNum(t.price) && t.price >= 0 && isNum(t.qty) && t.qty >= 0
        && (t.fx == null || (isNum(t.fx) && t.fx > 0))
        && ['realized', 'fee', 'tax', 'avg', 'at'].every(k => optNum(t[k]))
        && validFix(t.before) && validFix(t.after)
        && (t.side !== 'split' || (isNum(t.from) && t.from > 0 && isNum(t.to) && t.to > 0));
}

/** 자산 추이 기록 한 줄 { d, v, c, kr?, us?, o?, fx?, est?, px? } */
const validDay = (x) => isObj(x) && isDay(x.d) && isNum(x.v) && isNum(x.c) && ['kr', 'us', 'o', 'fx'].every(k => optNum(x[k]))
    && (x.est == null || typeof x.est === 'boolean') && (x.px == null || isStr(x.px, 4));

/** 비중 맞추기 목표 이름: 'kr:005930' · 'us:BRK.B' · 'asset:<자산 id>' */
/** 사려는 종목(후보): 종목 모양만 (수량·평단 없음) */
function validPick(x) {
    return isObj(x) && (x.kind === 'kr' || x.kind === 'us') && isCode(x.code) && isStr(x.name)
        && (x.market == null || isStr(x.market, 4)) && (x.exchange == null || isCode(x.exchange))
        && (x.type == null || isStr(x.type, 4)) && (x.en == null || isStr(x.en));
}
/** 후보에서 아는 칸만 남겨요 */
const cleanPick = (x) => Object.fromEntries(['kind', 'code', 'name', 'market', 'exchange', 'type', 'en'].filter(k => x[k] != null).map(k => [k, x[k]]));
const isTargetKey = (k) => /^(kr|us):[A-Za-z0-9.-]{1,20}$/.test(k) || /^asset:[A-Za-z0-9_-]{1,64}$/.test(k);

/** 매도 설정: 아는 칸 중 맞는 숫자만 남겨요 (이상한 칸은 처음 값) */
function cleanSettings(s) {
    const out = {};
    for (const k of Object.keys(DEFAULT_SETTINGS)) {
        if (isNum(s[k]) && (k === 'realizedUs' || s[k] >= 0)) out[k] = s[k];
    }
    if (Number.isInteger(s.realizedYear)) out.realizedYear = s.realizedYear;
    return out;
}

/** 비중 맞추기 설정: 아는 칸 중 맞는 값만 (이상한 칸은 처음 값) */
function cleanRebal(r) {
    const out = {};
    if (oneOf(r.scope, ['stock', 'all'])) out.scope = r.scope;
    if (isNum(r.tolerance) && r.tolerance >= 0 && r.tolerance <= 100) out.tolerance = r.tolerance;
    if (typeof r.usFrac === 'boolean') out.usFrac = r.usFrac;
    return out;
}

/**
 * 고른 파일을 읽고 검사해요.
 * @param {File} file
 * @returns {Promise<{ data: object, holdings: number, assets: number, trades: number, days: number, savedAt: string | null }>}
 * @throws 백업 파일이 아니거나 모양이 다르면 (무엇이 이상한지 글자로)
 */
export async function readBackup(file) {
    if (file.size > 5 * 1024 * 1024) throw new Error('파일이 너무 커요 (백업 파일은 보통 몇 KB예요)');
    return parseBackup(await file.text(), 'JSON 파일이 아니에요');
}

/**
 * 붙여 넣은 백업 글자를 검사해요 (파일과 같은 검사)
 * @param {string} text
 */
export function readBackupText(text) {
    const t = String(text ?? '').trim();
    if (!t) throw new Error('붙여 넣은 내용이 없어요');
    if (t.length > 5 * 1024 * 1024) throw new Error('내용이 너무 길어요');
    return parseBackup(t, '백업 내용이 아니에요 (다른 기기에서 [백업 복사]한 글자를 그대로 붙여 넣어 주세요)');
}

/** 글자 → 검사한 백업 (파일·붙여넣기 공용) */
function parseBackup(text, notJson) {
    let data;
    try {
        data = JSON.parse(text);
    } catch {
        throw new Error(notJson);
    }
    if (!isObj(data) || data.app !== APP) throw new Error('이 앱의 백업 파일이 아니에요');
    if (data.version !== 1 || !Array.isArray(data.portfolios) || !data.portfolios.length) throw new Error('백업 파일 모양이 달라요');
    /** 오류 글자에 넣을 이름 (이상한 값이 와도 짧은 글자로만) */
    const nameOf = (x) => (typeof x?.name === 'string' ? x.name.slice(0, 40) : '?');
    for (const p of data.portfolios) {
        if (!isObj(p) || !isId(p.id) || !Array.isArray(p.holdings) || (p.name != null && !isStr(p.name))) throw new Error('백업 파일 모양이 달라요');
        p.trades ??= [];
        p.history ??= [];   // 자산 추이 기록이 생기기 전 백업도 그대로 받아요
        p.assets ??= [];    // 주식 외 자산이 생기기 전 백업도
        p.targets ??= {};   // 비중 맞추기 목표 %가 생기기 전 백업도
        p.rebal ??= {};
        p.picks ??= [];     // 사려는 종목(후보)이 생기기 전 백업도
        if (!isObj(p.targets) || Object.entries(p.targets).some(([k, v]) => !isTargetKey(k) || !isNum(v) || v < 0 || v > 100)) {
            throw new Error('비중 맞추기 목표 모양이 달라요');
        }
        if (!isObj(p.rebal)) throw new Error('비중 맞추기 설정 모양이 달라요');
        p.rebal = cleanRebal(p.rebal);
        if (!Array.isArray(p.picks) || p.picks.some(x => !validPick(x))) throw new Error('사려는 종목 모양이 달라요');
        p.picks = p.picks.map(cleanPick);
        if (!Array.isArray(p.assets)) throw new Error('주식 외 자산 모양이 달라요');
        const badA = p.assets.find(a => !validAsset(a));
        if (badA) throw new Error(`주식 외 자산 값이 이상해요: ${nameOf(badA)}`);
        if (!Array.isArray(p.trades)) throw new Error('매매 기록 모양이 달라요');
        if (!Array.isArray(p.history) || p.history.some(x => !validDay(x))) throw new Error('자산 추이 기록 모양이 달라요');
        const badH = p.holdings.find(h => !validHolding(h));
        if (badH) throw new Error(`종목 값이 이상해요: ${nameOf(badH)}`);
        const badT = p.trades.find(t => !validTrade(t));
        if (badT) throw new Error(`매매 기록 값이 이상해요: ${nameOf(badT)}`);
    }
    if (data.settings != null && !isObj(data.settings)) throw new Error('설정 모양이 달라요');
    data.settings = cleanSettings(data.settings ?? {});
    return {
        data,
        holdings: data.portfolios.reduce((n, p) => n + p.holdings.length, 0),
        assets: data.portfolios.reduce((n, p) => n + p.assets.length, 0),
        trades: data.portfolios.reduce((n, p) => n + p.trades.length, 0),
        days: data.portfolios.reduce((n, p) => n + p.history.length, 0),
        savedAt: typeof data.savedAt === 'string' ? data.savedAt : null,
    };
}
