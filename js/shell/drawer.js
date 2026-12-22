/**
 * drawer.js — 왼쪽 기능 메뉴
 *
 * 좁은 화면(휴대폰)에서는 ☰ 버튼으로 열고 닫는 "서랍"이고,
 * 넓은 화면(960px 이상)에서는 항상 펼쳐진 사이드바예요.
 * 이 차이는 CSS(@media)가 처리하고, 이 파일은 열기/닫기와 목록 그리기만 해요.
 */
import { icon } from '../core/icons.js';
import * as portfolio from '../core/portfolio-store.js';
import { askConfirm } from '../core/confirm-dialog.js';
import { eulReul } from '../core/format.js';
import { downloadPlace } from '../features/portfolio/backup.js';
import { clearPrices, SYNC_KEY } from '../core/price-history.js';

const $ = (id) => document.getElementById(id);

export function openDrawer() {
    document.body.classList.add('drawer-open');
}

export function closeDrawer() {
    document.body.classList.remove('drawer-open');
}

/**
 * 이 기기에 지울 게 있는지: 포트폴리오 + 캡처 글자로 고른 종목 이름(pasteAlias) + 카드 접기 상태(portfolioFold)
 * + 날짜별 종가를 이어 받은 날(priceSync). 버튼이 지우는 것과 같은 범위예요.
 */
function hasAnything() {
    if (portfolio.hasDeviceData()) return true;
    try { return localStorage.getItem(SYNC_KEY) != null; } catch { return false; }
}

/** "기기 저장 데이터 삭제" 버튼: 지울 게 없으면 흐리게 */
function refreshDeviceBtn() {
    const btn = $('deviceClearBtn');
    btn.disabled = !hasAnything();
    btn.title = btn.disabled ? '이 기기에 저장된 데이터가 없어요' : '';
}

/**
 * 메뉴 버튼·배경·Esc 키·초기화 버튼을 연결해요. 처음에 한 번만 호출.
 * @param {{ onReset: () => void, onDeviceClear: () => void }} handlers
 *   onReset: "지금 모두 초기화"를 확인했을 때 (이 기기에 저장된 것 빼고 이 탭의 모든 것: sessionStorage + 메모리 속 화면 상태)
 *   onDeviceClear: "기기 저장 데이터 삭제"를 확인했을 때 (포트폴리오 localStorage는 이미 지운 뒤에 불러요 →
 *                  app.js가 이 탭의 최근 검색 종목·포트폴리오 화면 설정도 지워요)
 */
export function setupDrawer({ onReset, onDeviceClear }) {
    $('menuBtn').addEventListener('click', () => { refreshDeviceBtn(); openDrawer(); });
    $('scrim').addEventListener('click', closeDrawer);
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeDrawer();
    });
    // 확인창은 앱 안에 직접 그려요 (브라우저 confirm()은 일부 환경에서 뜨지 않고 바로 "취소"가 돼요)
    $('resetBtn').addEventListener('click', async () => {
        const yes = await askConfirm({
            title: '모두 초기화할까요?',
            message: '모든 기능의 입력값과 계산 기록, 기준 환율, 국내/해외 선택, 고른 종목, 펼친 차트 같은 화면 설정까지 모두 지워요.\n이 기기에 저장한 포트폴리오는 그대로 남아요.',
            ok: '초기화',
        });
        if (yes) onReset();
    });
    $('deviceClearBtn').addEventListener('click', async () => {
        if (!hasAnything()) return;
        const n = portfolio.holdingCount();
        const a = portfolio.assetCount();
        const t = portfolio.tradeCount();
        const d = portfolio.getHistory().length;
        // "7종목, 매매 기록 9개, 자산 추이 기록 94일" (있는 것만). 다 없으면 백업 목록·설정만 남은 경우
        const what = [n && `${n}종목`, a && `주식 외 자산 ${a}개`, t && `매매 기록 ${t}개`, d && `자산 추이 기록 ${d}일`].filter(Boolean).join(', ')
            || (portfolio.getProblem() || portfolio.getBroken() ? '읽지 못한 포트폴리오 원본' : portfolio.getBackups().length ? '백업 기록' : '설정');
        const yes = await askConfirm({
            files: backupFilesBox(),
            title: '기기 저장 데이터를 지울까요?',
            message: `이 기기에 저장한 포트폴리오 ${eulReul(what)} 지워요.\n이 탭의 최근 검색 종목, 포트폴리오 화면 설정, 받아 둔 날짜별 시세도 함께 지워요.
지우면 되돌릴 수 없어요. (필요하면 먼저 내 포트폴리오 → 백업 파일 저장)`,
            ok: '지우기',
            danger: true,
        });
        if (!yes) return;
        portfolio.clearAll();
        // 날짜별 종가 저장(IndexedDB)과 이어 받은 날도 같이
        clearPrices().catch(() => {});
        try { localStorage.removeItem(SYNC_KEY); } catch { /* 막혀 있으면 그대로 */ }
        onDeviceClear();
        refreshDeviceBtn();
    });
    refreshDeviceBtn();
    portfolio.subscribe(refreshDeviceBtn);
    portfolio.subscribeDevice(refreshDeviceBtn);   // 캡처 이름·카드 접기만 바뀌어도
}

/**
 * 기기 저장 데이터 삭제 확인창의 "직접 지울 백업 파일" 칸 (이 기기에서 만든 백업이 있을 때만)
 * 웹페이지는 내려받은 파일을 지울 수 없어서, 저장 위치와 파일 이름을 보여줘 직접 지우게 해요.
 * 같은 날 여러 번 저장했으면 한 줄로 묶어요 (브라우저가 두 번째부터 " (1)", " (2)"를 붙여 저장해요).
 */
function backupFilesBox() {
    const list = portfolio.getBackups();
    const files = list.filter(b => b.kind === 'file');
    const copies = list.filter(b => b.kind === 'copy').length;
    if (!files.length && !copies) return null;
    const counts = new Map();
    files.forEach(b => counts.set(b.name, (counts.get(b.name) ?? 0) + 1));
    // 최근 파일이 위로 (이름에 날짜가 들어 있어서 이름 역순 = 최근 순)
    const items = [...counts].sort((a, b) => b[0].localeCompare(a[0])).map(([name, k]) => (k > 1 ? `${name}  (${k}번 저장 — "${name.replace('.json', '')} (1).json"처럼 번호가 붙은 파일도)` : name));
    return {
        title: files.length
            ? `내려받은 백업 파일 ${files.length}개는 이 버튼으로 지워지지 않아요. 아래 위치에서 직접 지워 주세요.`
            : '복사한 백업은 이 버튼으로 지워지지 않아요.',
        place: files.length ? downloadPlace() : [],
        items,
        note: copies ? `[백업 복사]로 ${copies}번 복사했어요. 붙여 넣은 곳(카톡·메모 등)에 남은 내용도 직접 지워 주세요.` : '',
    };
}

/**
 * 메뉴 목록을 그려요. 기능 목록(features.js)이 바뀌면 메뉴도 저절로 바뀌어요.
 * @param {Array} features - 기능 목록
 * @param {string} activeId - 지금 화면 ('home' 또는 기능 id)
 */
export function renderNav(features, activeId) {
    const groups = [...new Set(features.map(f => f.group))];
    const link = (href, id, iconName, name, soon) => `
        <a href="${href}" class="${soon ? 'disabled' : ''}" ${id === activeId ? 'aria-current="page"' : ''}
           ${soon ? 'aria-disabled="true" tabindex="-1"' : ''}>
            ${icon(iconName)}<span>${name}</span>${soon ? '<span class="soon">준비 중</span>' : ''}
        </a>`;

    $('nav').innerHTML = link('#/', 'home', 'home', '홈')
        + groups.map(group => `<div class="nav-group">${group}</div>`
            + features.filter(f => f.group === group)
                .map(f => link(`#/${f.id}`, f.id, f.icon, f.name, f.soon)).join('')
        ).join('');
}
