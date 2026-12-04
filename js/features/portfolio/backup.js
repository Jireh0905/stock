/**
 * portfolio/backup.js — 백업 파일 저장 · 불러오기
 *
 * 포트폴리오는 이 브라우저(localStorage)에만 있어서, 휴대폰 ↔ PC나 로컬 ↔ 배포 사이트로 옮기려면 파일이 필요해요.
 *   저장: 보유 종목·매매 기록·자산 추이 기록·설정을 JSON 글자 파일로 내려받아요 (메모장으로 열 수 있어요). 시세는 빼요.
 *   불러오기: 파일을 골라 검사한 뒤, 맞으면 지금 포트폴리오를 통째로 바꿔요 (합치지 않아요 — 수량이 두 번 들어가지 않게).
 *   복사 / 붙여넣기: 파일 대신 같은 내용을 글자로 복사해 다른 기기에 붙여 넣어요 (기기에 파일이 남지 않아요).
 * 웹페이지는 내려받은 파일을 지울 수 없어서, 만든 파일 이름을 적어 두고(portfolio-store recordBackup)
 * 기기 저장 데이터를 지울 때 저장 위치(downloadPlace)와 함께 "직접 지울 파일"로 보여줘요.
 * MFC로 치면 CArchive로 Serialize하는 대신, 사람이 읽을 수 있는 JSON 글자로 저장하는 것과 같아요.
 */
import { exportData, recordBackup } from '../../core/portfolio-store.js';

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
    const blob = new Blob([backupText(true)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    recordBackup(name, 'file');
    return name;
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

/** 보유 종목 한 개가 맞는 모양인지 */
function validHolding(h) {
    return h && (h.kind === 'kr' || h.kind === 'us') && typeof h.code === 'string' && typeof h.name === 'string'
        && typeof h.id === 'string' && isNum(h.qty) && h.qty > 0 && isNum(h.avg) && h.avg > 0
        && (h.buyFx == null || (isNum(h.buyFx) && h.buyFx > 0))
        && (h.kind === 'kr' || typeof h.exchange === 'string');
}

/** 주식 외 자산 한 개가 맞는 모양인지 (자세한 값은 화면에서 고칠 수 있어서 종류·이름만) */
function validAsset(a) {
    return a && typeof a.id === 'string' && typeof a.name === 'string' && ['value', 'deposit', 'saving', 'gold', 'coin'].includes(a.type);
}

/** 매매 기록 한 개가 맞는 모양인지 */
function validTrade(t) {
    return t && (t.side === 'buy' || t.side === 'sell' || t.side === 'edit') && (t.kind === 'kr' || t.kind === 'us')
        && typeof t.code === 'string' && typeof t.id === 'string' && isNum(t.price) && isNum(t.qty);
}

/**
 * 고른 파일을 읽고 검사해요.
 * @param {File} file
 * @returns {Promise<{ data: object, holdings: number, trades: number, savedAt: string | null }>}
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
    if (data?.app !== APP) throw new Error('이 앱의 백업 파일이 아니에요');
    if (data.version !== 1 || !Array.isArray(data.portfolios) || !data.portfolios.length) throw new Error('백업 파일 모양이 달라요');
    for (const p of data.portfolios) {
        if (typeof p.id !== 'string' || !Array.isArray(p.holdings)) throw new Error('백업 파일 모양이 달라요');
        p.trades ??= [];
        p.history ??= [];   // 자산 추이 기록이 생기기 전 백업도 그대로 받아요
        p.assets ??= [];    // 주식 외 자산이 생기기 전 백업도
        p.targets ??= {};   // 비중 맞추기 목표 %가 생기기 전 백업도
        p.rebal ??= {};
        if (typeof p.targets !== 'object' || Array.isArray(p.targets) || Object.values(p.targets).some(v => !isNum(v) || v < 0 || v > 100)) {
            throw new Error('비중 맞추기 목표 모양이 달라요');
        }
        if (typeof p.rebal !== 'object' || Array.isArray(p.rebal)) throw new Error('비중 맞추기 설정 모양이 달라요');
        if (!Array.isArray(p.assets) || p.assets.some(a => !validAsset(a))) throw new Error('주식 외 자산 모양이 달라요');
        if (!Array.isArray(p.trades)) throw new Error('매매 기록 모양이 달라요');
        if (!Array.isArray(p.history) || p.history.some(x => typeof x?.d !== 'string' || !isNum(x.v) || !isNum(x.c))) {
            throw new Error('자산 추이 기록 모양이 달라요');
        }
        const badH = p.holdings.find(h => !validHolding(h));
        if (badH) throw new Error(`종목 값이 이상해요: ${badH?.name ?? '?'}`);
        const badT = p.trades.find(t => !validTrade(t));
        if (badT) throw new Error(`매매 기록 값이 이상해요: ${badT?.name ?? '?'}`);
    }
    if (data.settings != null && typeof data.settings !== 'object') throw new Error('설정 모양이 달라요');
    return {
        data,
        holdings: data.portfolios.reduce((n, p) => n + p.holdings.length, 0),
        assets: data.portfolios.reduce((n, p) => n + p.assets.length, 0),
        trades: data.portfolios.reduce((n, p) => n + p.trades.length, 0),
        days: data.portfolios.reduce((n, p) => n + p.history.length, 0),
        savedAt: typeof data.savedAt === 'string' ? data.savedAt : null,
    };
}
