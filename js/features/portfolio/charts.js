/**
 * portfolio/charts.js — 비중 도넛과 손익 막대 (그림 파일 없이 SVG·HTML로 직접 그려요)
 *
 * 색은 CSS 변수(--pf-0 ~ --pf-5, 기타 --pf-other)라서 다크 모드에서 저절로 바뀌어요.
 * 도넛: 원 하나에 stroke-dasharray로 "선의 일부만 칠하기"를 조각마다 겹쳐 그려요.
 *   (GDI로 치면 Pie를 여러 번 그리는 것 대신, 굵은 원 테두리를 구간별로 칠하는 방식)
 */
import { escapeHtml } from '../../core/stock-search.js';

const R = 40;                      // 반지름 (viewBox 100 기준)
const C = 2 * Math.PI * R;         // 둘레
const colorOf = (s, i) => (s.other ? 'var(--pf-other)' : `var(--pf-${i % 6})`);

/**
 * 비중 도넛 + 범례
 * @param {Array<{ label, value, other? }>} parts - calc.slices 결과 (큰 순서)
 * @param {{ center: string, sub: string, fmt: (n) => string }} opt - 가운데 글자, 금액 글자
 */
export function donutHtml(parts, { center, sub, fmt }) {
    const total = parts.reduce((n, p) => n + p.value, 0);
    if (!total) return '<p class="mk-msg">평가금액이 있는 종목이 없어요</p>';
    const gap = parts.length > 1 ? 0.8 : 0;   // 조각 사이 틈 (둘레 길이 단위)
    let at = 0;
    const arcs = parts.map((p, i) => {
        const len = (p.value / total) * C;
        const arc = `<circle cx="50" cy="50" r="${R}" style="stroke:${colorOf(p, i)}"
            stroke-dasharray="${Math.max(len - gap, 0.01).toFixed(2)} ${(C - Math.max(len - gap, 0.01)).toFixed(2)}"
            stroke-dashoffset="${(-at).toFixed(2)}"/>`;
        at += len;
        return arc;
    }).join('');
    const legend = parts.map((p, i) => `
        <li>
            <i style="background:${colorOf(p, i)}"></i>
            <span class="pf-lg-name">${escapeHtml(p.label)}</span>
            <span class="pf-lg-pct">${((p.value / total) * 100).toFixed(1)}%</span>
            <span class="pf-lg-amt">${fmt(p.value)}</span>
            ${p.names ? `<span class="pf-lg-names">${p.names.map(escapeHtml).join(' · ')}</span>` : ''}
        </li>`).join('');
    return `
        <div class="pf-donut">
            <div class="pf-donut-fig">
                <svg viewBox="0 0 100 100" width="160" height="160" role="img" aria-label="비중 도넛 차트">
                    <circle cx="50" cy="50" r="${R}" class="pf-donut-track"/>
                    <g transform="rotate(-90 50 50)">${arcs}</g>
                </svg>
                <div class="pf-donut-center"><b>${center}</b><small>${sub}</small></div>
            </div>
            <ul class="pf-legend">${legend}</ul>
        </div>`;
}

/**
 * 종목별 손익 막대 (가장 큰 손익 길이를 100%로, 수익 빨강 · 손실 파랑)
 * @param {Array<{ label, value, rate }>} items - 손익(원) 큰 순서
 * @param {(n) => string} fmt - 부호 붙인 금액 글자
 */
export function barsHtml(items, fmt) {
    if (!items.length) return '<p class="mk-msg">종목이 없어요</p>';
    const max = Math.max(...items.map(x => Math.abs(x.value))) || 1;
    return `<ul class="pf-bars">${items.map(x => {
        const tone = x.value > 0 ? 'up' : x.value < 0 ? 'down' : 'flat';
        const w = Math.max((Math.abs(x.value) / max) * 100, x.value ? 1.5 : 0);
        return `
            <li>
                <span class="pf-bar-name">${escapeHtml(x.label)}</span>
                <span class="pf-bar-track"><i class="tone-${tone}" style="width:${w.toFixed(1)}%"></i></span>
                <span class="pf-bar-val tone-${tone}">${fmt(x.value)}<small>${x.rate > 0 ? '+' : x.rate < 0 ? '−' : ''}${Math.abs(x.rate).toFixed(2)}%</small></span>
            </li>`;
    }).join('')}</ul>`;
}
