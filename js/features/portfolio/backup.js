/**
 * portfolio/backup.js — 백업 파일 저장 · 불러오기
 *
 * 포트폴리오는 이 브라우저(localStorage)에만 있어서, 휴대폰 ↔ PC나 로컬 ↔ 배포 사이트로 옮기려면 파일이 필요해요.
 *   저장: 보유 종목·매매 기록·자산 추이 기록·설정을 JSON 글자 파일로 내려받아요 (메모장으로 열 수 있어요). 시세는 빼요.
 *   불러오기: 파일을 골라 검사한 뒤, 맞으면 지금 포트폴리오를 통째로 바꿔요 (합치지 않아요 — 수량이 두 번 들어가지 않게).
 * MFC로 치면 CArchive로 Serialize하는 대신, 사람이 읽을 수 있는 JSON 글자로 저장하는 것과 같아요.
 */
import { exportData } from '../../core/portfolio-store.js';

/** 파일 맨 앞의 표시 (다른 JSON 파일을 잘못 고르면 알아보려고) */
const APP = 'jireh-portfolio';

/** 백업 파일 이름: jireh-portfolio-2026-12-01.json */
export function backupName(date = new Date()) {
    const p = (n) => String(n).padStart(2, '0');
    return `${APP}-${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}.json`;
}

/** 백업 파일을 내려받게 해요 (휴대폰은 "파일에 저장"·공유가 떠요) */
export function downloadBackup() {
    const data = { app: APP, savedAt: new Date().toISOString(), ...exportData() };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: backupName() });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
}

const isNum = (n) => typeof n === 'number' && Number.isFinite(n);

/** 보유 종목 한 개가 맞는 모양인지 */
function validHolding(h) {
    return h && (h.kind === 'kr' || h.kind === 'us') && typeof h.code === 'string' && typeof h.name === 'string'
        && typeof h.id === 'string' && isNum(h.qty) && h.qty > 0 && isNum(h.avg) && h.avg > 0
        && (h.buyFx == null || (isNum(h.buyFx) && h.buyFx > 0))
        && (h.kind === 'kr' || typeof h.exchange === 'string');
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
    let data;
    try {
        data = JSON.parse(await file.text());
    } catch {
        throw new Error('JSON 파일이 아니에요');
    }
    if (data?.app !== APP) throw new Error('이 앱의 백업 파일이 아니에요');
    if (data.version !== 1 || !Array.isArray(data.portfolios) || !data.portfolios.length) throw new Error('백업 파일 모양이 달라요');
    for (const p of data.portfolios) {
        if (typeof p.id !== 'string' || !Array.isArray(p.holdings)) throw new Error('백업 파일 모양이 달라요');
        p.trades ??= [];
        p.history ??= [];   // 자산 추이 기록이 생기기 전 백업도 그대로 받아요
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
        trades: data.portfolios.reduce((n, p) => n + p.trades.length, 0),
        days: data.portfolios.reduce((n, p) => n + p.history.length, 0),
        savedAt: typeof data.savedAt === 'string' ? data.savedAt : null,
    };
}
