/**
 * portfolio/fold.js — 포트폴리오 카드 접기·펼치기 + 위에 붙는 바로가기 줄 (HTML만)
 *
 * 화면이 길어서, 자주 안 보는 카드(비중 맞추기·예상 배당·매매 기록·지금 팔면?·백업)는 처음에 접어 두고
 * 제목 옆에 한 줄 요약만 보여줘요. 바로가기 줄의 칩을 누르면 그 카드를 펼치고 그 자리로 이동해요.
 * MFC로 치면 모든 카드가 같이 쓰는 "접히는 그룹박스"예요.
 *
 * 접고 펼친 상태는 portfolio-store의 getFold/setFold(이 기기에 기억)가 맡아요.
 */
import { escapeHtml } from '../../core/stock-search.js';

/**
 * 카드 목록 — 휴대폰 화면 순서 = 바로가기 줄 순서
 * [id(= data-slot 이름), 칩 글자, 카드 제목, 처음에 접힘?, 접을 수 있음?]
 */
export const SECTIONS = [
    ['summary', '요약', '총 평가금액', false, false],
    ['list', '보유', '보유 종목', false, true],
    ['assets', '주식 외', '주식 외 자산', false, true],
    ['chart', '비중', '한눈에 보기', false, true],
    ['rebal', '조절', '비중 맞추기', true, true],
    ['history', '추이', '자산 추이', false, true],
    ['dividend', '배당', '예상 배당', true, true],
    ['log', '기록', '매매 기록 · 실현 손익', true, true],
    ['sell', '매도', '지금 팔면?', true, true],
    ['backup', '백업', '백업 · 옮기기', true, true],
];

/** 카드 제목 */
export const titleOf = (id) => SECTIONS.find(s => s[0] === id)?.[2] ?? '';

/**
 * 지금 접혀 있는지 (저장된 값이 없으면 처음 값)
 * @param {object} saved - getFold() 결과 { dividend: true, list: false, ... }
 */
export function isFolded(saved, id) {
    const sec = SECTIONS.find(s => s[0] === id);
    if (!sec || !sec[4]) return false;
    return typeof saved[id] === 'boolean' ? saved[id] : sec[3];
}

/**
 * 펼친 카드의 제목: 제목을 누르면 접혀요
 * @param {string} id - 카드 id
 * @param {string} inner - 제목 안 HTML (제목 글자 + 개수 등 작은 글자)
 */
export function foldTitle(id, inner) {
    return `<h2 class="card-title pf-fold-title"><button type="button" class="pf-fold-btn" data-fold="${id}" aria-expanded="true">${inner}<span class="pf-fold-icon" aria-hidden="true"></span></button></h2>`;
}

/**
 * 접힌 카드: 제목 + 한 줄 요약 (누르면 펼쳐져요)
 * @param {string} summary - 한 줄 요약 (글자, 비우면 안 보여요)
 */
export function foldedHtml(id, summary = '') {
    return `
        <section class="card pf-folded">
            <button type="button" class="pf-fold-row" data-fold="${id}" aria-expanded="false">
                <span class="pf-fold-name">${escapeHtml(titleOf(id))}</span>
                <span class="pf-fold-sum">${escapeHtml(summary)}</span>
                <span class="pf-fold-icon" aria-hidden="true"></span>
            </button>
        </section>`;
}

/**
 * 위에 붙는 바로가기 줄
 * @param {string[]} ids - 지금 화면에 있는 카드 id (없는 카드는 칩도 빼요)
 * @param {string} active - 지금 보고 있는 카드 id
 */
export function navHtml(ids, active) {
    const chips = SECTIONS.filter(s => ids.includes(s[0]))
        .map(([id, chip]) => `<button type="button" class="pf-nav-chip" data-jump="${id}" aria-current="${id === active ? 'true' : 'false'}">${chip}</button>`)
        .join('');
    return `<nav class="pf-nav" aria-label="포트폴리오 바로가기"><div class="pf-nav-inner">${chips}</div></nav>`;
}
