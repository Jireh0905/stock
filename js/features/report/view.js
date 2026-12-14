/**
 * report/view.js — 시황 분석 화면 HTML (목록 · 글 보기). 화면과 무관한 계산은 하지 않고 글자만 만들어요.
 */
import { escapeHtml } from '../../core/stock-search.js';

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];

/** 한국 시간 오늘 'YYYY-MM-DD' */
export const todayKst = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);

/** '2026-12-10' → '12/10 (목)' */
export function dayLabel(date) {
    const d = new Date(`${date}T00:00:00Z`);
    return `${d.getUTCMonth() + 1}/${d.getUTCDate()} (${WEEK[d.getUTCDay()]})`;
}

/** 자료 파일 주소 (이름에 빈칸·한글이 있어서 바꿔 적어요) */
export const fileUrl = (name) => `reports/${encodeURIComponent(name)}`;

/** 글 주소 */
export const postHref = (item) => `#/report/${encodeURIComponent(item.id)}`;

/** 목록에서 찾기: 제목·요약·날짜에 검색어가 모두 들어 있는 글 */
export function filterItems(items, query) {
    const words = String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return items;
    return items.filter(it => {
        const hay = `${it.title} ${it.summary} ${it.date} ${dayLabel(it.date)}`.toLowerCase();
        return words.every(w => hay.includes(w));
    });
}

/**
 * 목록 화면 틀 (검색 칸은 한 번만 그려서 치는 동안 커서가 그대로예요)
 */
export function listShellHtml(query) {
    return `
        <div class="rp-page">
            <section class="card rp-card">
                <div class="rp-head">
                    <h2 class="card-title">시황 분석</h2>
                    <button type="button" class="mini-btn" data-rp-reload data-needs-net>새로고침</button>
                </div>
                <p class="rp-desc">거래일마다 올리는 국내 증시 시황 분석 자료예요. 글을 누르면 자료와 근거를 볼 수 있어요.</p>
                <span class="input-wrap rp-search">
                    <input type="search" enterkeyhint="search" autocomplete="off" spellcheck="false"
                           placeholder="제목·요약·날짜로 찾기" aria-label="시황 분석 찾기" value="${escapeHtml(query ?? '')}" data-rp-q>
                </span>
                <div data-rp-list aria-live="polite"></div>
            </section>
        </div>`;
}

/**
 * 목록 (월마다 묶어서, 최신부터)
 * @param {{ status: 'loading'|'ok'|'error'|'offline', items?: Array, query?: string }} s
 */
export function listHtml(s) {
    if (s.status === 'loading') return '<p class="rp-msg">불러오는 중…</p>';
    if (s.status === 'offline') return '<p class="rp-msg">인터넷에 연결되면 목록을 불러올게요.</p>';
    if (s.status === 'error') {
        return `<p class="rp-msg is-error">목록을 불러오지 못했어요.
            <button type="button" class="mini-btn" data-rp-reload data-needs-net>다시 시도</button></p>`;
    }
    const all = s.items ?? [];
    if (!all.length) return '<p class="rp-msg">아직 올린 시황 분석 자료가 없어요.</p>';
    const items = filterItems(all, s.query);
    if (!items.length) return `<p class="rp-msg">"${escapeHtml(s.query)}"에 맞는 글이 없어요.</p>`;
    const today = todayKst();
    const months = [];
    for (const it of items) {
        const key = it.date.slice(0, 7);
        if (months.at(-1)?.key !== key) months.push({ key, items: [] });
        months.at(-1).items.push(it);
    }
    return `
        <p class="rp-count">${s.query ? `찾은 글 ${items.length}개 · ` : ''}모두 ${all.length}개</p>
        ${months.map(m => `
            <h3 class="rp-month">${Number(m.key.slice(0, 4))}년 ${Number(m.key.slice(5, 7))}월</h3>
            <ul class="rp-list">
                ${m.items.map(it => `
                    <li><a class="rp-item" href="${postHref(it)}" data-rp-open>
                        <span class="rp-item-date">${dayLabel(it.date)}${it.date === today ? '<span class="rp-badge is-today">오늘</span>' : ''}</span>
                        <span class="rp-item-title">${escapeHtml(it.title)}</span>
                        ${it.summary ? `<span class="rp-item-sum">${escapeHtml(it.summary)}</span>` : ''}
                        ${it.md ? '<span class="rp-badge">근거</span>' : ''}
                    </a></li>`).join('')}
            </ul>`).join('')}`;
}

/**
 * 글 보기 화면
 * @param {object} item - 목록의 글
 * @param {{ older?: object, newer?: object, tab: 'html'|'md', online: boolean }} o
 */
export function postHtml(item, { older, newer, tab, online }) {
    const navLink = (it, label, cls) => (it
        ? `<a class="rp-nav-btn ${cls}" href="${postHref(it)}">${label} <small>${dayLabel(it.date)}</small></a>`
        : `<span class="rp-nav-btn ${cls} is-empty">${label}</span>`);
    const tabs = item.html && item.md;
    return `
        <div class="rp-post" data-tab="${tab}">
            <div class="rp-bar">
                <a class="rp-back" href="#/report">← 목록</a>
                <span class="rp-nav">${navLink(older, '이전 글', 'is-older')}${navLink(newer, '다음 글', 'is-newer')}</span>
            </div>
            <header class="rp-post-head">
                <p class="rp-post-date">${dayLabel(item.date)} · ${item.date}</p>
                <h2 class="rp-post-title">${escapeHtml(item.title)}</h2>
            </header>
            ${tabs ? `
                <div class="rp-tabs" role="tablist" aria-label="자료 종류">
                    <button type="button" class="pf-nav-chip" role="tab" aria-selected="${tab === 'html'}" data-rp-tab="html">시황 분석</button>
                    <button type="button" class="pf-nav-chip" role="tab" aria-selected="${tab === 'md'}" data-rp-tab="md">근거</button>
                </div>` : ''}
            ${item.html ? `
                <div class="rp-frame-box" data-of="html">
                    ${online ? `
                        <div class="rp-frame-tools">
                            <span class="rp-frame-note">자료 안에서 위아래로 넘겨 봐요</span>
                            <button type="button" class="mini-btn" data-rp-full>크게 보기</button>
                        </div>
                        <div class="rp-frame-wrap" data-rp-frame-wrap>
                            <button type="button" class="rp-full-close" data-rp-full-close aria-label="크게 보기 닫기">✕ 닫기</button>
                            <p class="rp-msg rp-frame-msg" data-rp-frame-msg>자료를 불러오는 중…</p>
                            <iframe class="rp-frame" title="${escapeHtml(item.title)}" data-rp-frame
                                    sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer"></iframe>
                        </div>`
                        : '<p class="rp-msg">인터넷에 연결되면 자료를 보여줄게요.</p>'}
                </div>` : ''}
            ${item.md ? `<section class="card rp-md" data-of="md" data-rp-md><p class="rp-msg">불러오는 중…</p></section>` : ''}
        </div>`;
}

/** 글을 찾지 못했을 때 */
export function notFoundHtml(id) {
    return `
        <div class="rp-page">
            <section class="card">
                <p class="rp-msg">${escapeHtml(id)} 글을 찾지 못했어요.</p>
                <p><a class="rp-back" href="#/report">← 목록으로</a></p>
            </section>
        </div>`;
}
