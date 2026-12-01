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

const $ = (id) => document.getElementById(id);

export function openDrawer() {
    document.body.classList.add('drawer-open');
}

export function closeDrawer() {
    document.body.classList.remove('drawer-open');
}

/** "기기 저장 데이터 삭제" 버튼: 지울 게 없으면 흐리게 */
function refreshDeviceBtn() {
    const btn = $('deviceClearBtn');
    btn.disabled = !portfolio.hasData();
    btn.title = btn.disabled ? '이 기기에 저장된 데이터가 없어요' : '';
}

/**
 * 메뉴 버튼·배경·Esc 키·초기화 버튼을 연결해요. 처음에 한 번만 호출.
 * @param {{ onReset: () => void, onDeviceClear: () => void }} handlers
 *   onReset: "지금 모두 초기화"를 확인했을 때 (입력값·기록, sessionStorage)
 *   onDeviceClear: "기기 저장 데이터 삭제"를 확인했을 때 (포트폴리오, localStorage — 이미 지운 뒤에 불러요)
 */
export function setupDrawer({ onReset, onDeviceClear }) {
    $('menuBtn').addEventListener('click', openDrawer);
    $('scrim').addEventListener('click', closeDrawer);
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeDrawer();
    });
    // 확인창은 앱 안에 직접 그려요 (브라우저 confirm()은 일부 환경에서 뜨지 않고 바로 "취소"가 돼요)
    $('resetBtn').addEventListener('click', async () => {
        const yes = await askConfirm({
            title: '모두 초기화할까요?',
            message: '모든 기능의 입력값과 계산 기록을 지워요.\n포트폴리오는 그대로 남아요.',
            ok: '초기화',
        });
        if (yes) onReset();
    });
    $('deviceClearBtn').addEventListener('click', async () => {
        if (!portfolio.hasData()) return;
        const n = portfolio.holdingCount();
        const t = portfolio.tradeCount();
        const what = [n && `${n}종목`, t && `매매 기록 ${t}개`].filter(Boolean).join('과 ') || '자산 추이 기록';
        const yes = await askConfirm({
            title: '기기 저장 데이터를 지울까요?',
            message: `이 기기에 저장한 포트폴리오 ${what}을 지워요.\n지우면 되돌릴 수 없어요. (필요하면 먼저 포트폴리오 → 백업 파일 저장)`,
            ok: '지우기',
            danger: true,
        });
        if (!yes) return;
        portfolio.clearAll();
        onDeviceClear();
    });
    refreshDeviceBtn();
    portfolio.subscribe(refreshDeviceBtn);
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
