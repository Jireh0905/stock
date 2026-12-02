/**
 * portfolio/history-view.js — 자산 추이 카드 (선 차트 + 기간 변화 + "지금 구성 그대로였다면" 표)
 *
 * 차트의 가로는 날짜 간격대로 그려요 (앱을 안 연 날은 점 없이 앞뒤를 이어요).
 * 평가금액 차트에는 매입금액을 점선으로 같이 그려서, 추가 매수로 늘어난 돈을 수익으로 착각하지 않게 해요.
 */
import { won } from '../../core/format.js';
import { MODES, RANGES, statsOf, pointsOf } from './history.js';
import { shortKrw, signedKrw } from './view.js';
import { foldTitle } from './fold.js';

const minus = '−';
const pct = (n) => `${n > 0.004 ? '+' : n < -0.004 ? minus : ''}${Math.abs(n).toFixed(2)}%`;
const pct1 = (n) => (n == null ? '—' : `${n > 0.04 ? '+' : n < -0.04 ? minus : ''}${Math.abs(n).toFixed(1)}%`);
const tone = (n) => (n > 0.004 ? 'up' : n < -0.004 ? 'down' : 'flat');
const md = (d) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
const shortSigned = (n) => `${Math.round(n) > 0 ? '+' : Math.round(n) < 0 ? minus : ''}${shortKrw(Math.abs(n))}`;

/** 선 차트 SVG */
function chartSvg(pts, mode) {
    const W = 320, H = 160, L = 6, R = 6, T = 18, B = 20;
    const t = (d) => Date.parse(`${d}T00:00:00`);
    const t0 = t(pts[0].d), t1 = t(pts.at(-1).d);
    const x = (d) => L + (W - L - R) * (t1 === t0 ? 0.5 : (t(d) - t0) / (t1 - t0));
    const all = pts.flatMap(p => (p.y2 != null ? [p.y, p.y2] : [p.y]));
    let max = Math.max(...all), min = Math.min(...all);
    if (mode !== 'value') { max = Math.max(max, 0); min = Math.min(min, 0); }
    const pad = (max - min) * 0.06 || Math.abs(max) * 0.02 || 1;
    max += pad; min -= pad;
    const y = (v) => T + (max - v) / (max - min) * (H - T - B);
    const path = (key) => pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.d).toFixed(1)},${y(p[key]).toFixed(1)}`).join('');
    const line = path('y');
    const area = `${line}L${x(pts.at(-1).d).toFixed(1)},${H - B}L${x(pts[0].d).toFixed(1)},${H - B}Z`;
    const up = mode === 'value' ? pts.at(-1).y >= pts[0].y : pts.at(-1).y >= 0;
    const fmt = mode === 'rate' ? pct : shortSigned;
    const valueFmt = mode === 'value' ? shortKrw : fmt;
    const ys = pts.map(p => p.y);
    const hi = ys.indexOf(Math.max(...ys)), lo = ys.indexOf(Math.min(...ys));
    const label = (i, above) => {
        const px = x(pts[i].d), py = y(pts[i].y);
        const tx = Math.min(Math.max(px, 44), W - 44);
        return `<circle class="mk-pt" cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="2.6"/>
            <text class="axis-label mk-pt-label" x="${tx.toFixed(1)}" y="${(py + (above ? -6 : 12)).toFixed(1)}" text-anchor="middle">${above ? '최고' : '최저'} ${valueFmt(pts[i].y)}</text>`;
    };
    const dots = pts.length <= 30 ? pts.map(p => `<circle class="pf-dot" cx="${x(p.d).toFixed(1)}" cy="${y(p.y).toFixed(1)}" r="1.8"/>`).join('') : '';
    const long = t1 - t0 > 183 * 864e5;
    const tick = (d) => (long ? `${d.slice(2, 4)}.${+d.slice(5, 7)}` : md(d));
    const mid = pts[Math.floor((pts.length - 1) / 2)];
    const ticks = pts.length === 1 ? [[pts[0], 'middle']] : [[pts[0], 'start'], ...(pts.length > 2 ? [[mid, 'middle']] : []), [pts.at(-1), 'end']];
    const zero = mode !== 'value' && min < 0 && max > 0
        ? `<line class="grid-line is-zero" x1="${L}" x2="${W - R}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}"/>` : '';
    return `
        <svg class="chart mk-line pf-hist ${up ? 'is-up' : 'is-down'}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="aspect-ratio: ${W} / ${H}" role="img" aria-label="자산 추이 선 차트">
            ${zero}
            ${pts.length > 1 ? `<path class="mk-area" d="${area}"/>` : ''}
            ${mode === 'value' ? `<path class="pf-cost-line" d="${path('y2')}"/>` : ''}
            ${pts.length > 1 ? `<path class="mk-path" d="${line}"/>` : ''}
            ${dots}
            ${label(hi, true)}${hi !== lo ? label(lo, false) : ''}
            ${ticks.map(([p, anchor]) => `<text class="axis-label" x="${x(p.d).toFixed(1)}" y="${H - 5}" text-anchor="${anchor}">${tick(p.d)}</text>`).join('')}
        </svg>`;
}

/**
 * @param {Array} rows - 고른 범위의 날마다 기록
 * @param {{ mode, range, total: number, whatIf: Array | null, bench: object | null, perfStatus: string, fxMissing: boolean }} st
 *   total: 전체 기록 수, whatIf: history.whatIf 결과, bench: { '코스피': { w: %, ... }, 'S&P500': {...} }
 */
export function historyHtml(rows, st) {
    const tabs = MODES.map(([k, label]) => `<button type="button" role="tab" data-hist-mode="${k}" aria-selected="${k === st.mode}">${label}</button>`).join('');
    const ranges = RANGES.map(([k, label]) => `<button type="button" data-hist-range="${k}" aria-pressed="${k === st.range}">${label}</button>`).join('');
    const s = statsOf(rows);
    let body;
    if (!rows.length) {
        body = `<p class="mk-msg">${st.total ? '이 기간에는 기록이 없어요. [전체]를 눌러 보세요.' : '오늘부터 기록돼요. 앱을 열 때마다 그날 평가금액이 하루 한 줄씩 쌓여요.'}</p>`;
    } else {
        body = `
            ${chartSvg(pointsOf(rows, st.mode), st.mode)}
            ${st.mode === 'value' ? '<p class="chart-legend pf-hist-legend"><span><i class="lg-value"></i>평가금액</span><span><i class="lg-cost"></i>매입금액 (넣은 돈)</span></p>' : ''}
            <ul class="rows rows-tight pf-hist-rows">
                <li><span>${s.days < 2 ? `${md(s.last.d)} · 기록 1일` : `${md(s.first.d)} → ${md(s.last.d)} · 기록 ${s.days}일`}</span><span>${won(s.last.v)}원</span></li>
                ${s.days < 2 ? '' : `<li><span>평가금액 변화</span><span class="tone-${tone(s.valueChange)}">${signedKrw(s.valueChange)}</span></li>
                <li class="sub"><span>그중 시세로 생긴 손익 변화</span><span class="tone-${tone(s.plChange)}">${signedKrw(s.plChange)}</span></li>
                <li class="sub"><span>그중 넣고 뺀 돈 (매입금액 변화)</span><span>${signedKrw(s.costChange)}</span></li>
                <li><span>최고 · 최저</span><span>${shortKrw(s.hi.v)} (${md(s.hi.d)}) · ${shortKrw(s.lo.v)} (${md(s.lo.d)})</span></li>`}
            </ul>
            ${s.days < 3 ? `<p class="pf-foot-note">기록이 아직 적어요. 앱을 열 때마다 그날 평가금액이 쌓여서 선이 길어져요.${s.days < 2 ? ' 평가금액 변화와 최고·최저는 다른 날 기록이 생기면 보여요.' : ''}</p>` : ''}`;
    }
    return `
        <section class="card pf-history">
            <div class="pf-card-head">
                ${foldTitle('history', '자산 추이')}
                <div class="segmented small pf-hist-tabs" role="tablist" aria-label="차트 종류">${tabs}</div>
            </div>
            <div class="pf-sort pf-hist-range" role="group" aria-label="기간">${ranges}</div>
            ${body}
            ${whatIfHtml(st)}
            <p class="pf-foot-note">자산 추이는 이 기기에 날마다 남긴 기록이에요 (그날 마지막으로 받은 시세, 시세를 못 받은 종목이 있는 날은 빼요). 백업 파일에 같이 들어가요.</p>
        </section>`;
}

/** "지금 구성 그대로였다면" + 코스피·S&P500 같은 기간 */
function whatIfHtml(st) {
    if (st.perfStatus === 'error') {
        return '<p class="pf-whatif-msg">지금 구성으로 본 기간 수익률을 받지 못했어요 <button type="button" class="mini-btn" data-perf-retry data-needs-net>다시 시도</button></p>';
    }
    if (st.perfStatus === 'none') return '';
    if (!st.whatIf) return '<p class="pf-whatif-msg">지금 구성으로 본 기간 수익률을 받는 중…</p>';
    const cols = st.whatIf;
    const cell = (v) => `<td class="tone-${v == null ? 'flat' : tone(v)}">${pct1(v)}</td>`;
    const benchRow = (name) => (st.bench?.[name] ? `<tr><th>${name}</th>${cols.map(c => cell(st.bench[name][c.key])).join('')}</tr>` : '');
    const excluded = cols.filter(c => c.excluded).map(c => `${c.label} ${c.excluded}종목`).join(', ');
    return `
        <div class="pf-whatif">
            <h3>지금 구성 그대로였다면 <small>가정</small></h3>
            <table class="pf-whatif-table">
                <thead><tr><th></th>${cols.map(c => `<th>${c.label}</th>`).join('')}</tr></thead>
                <tbody>
                    <tr class="is-mine"><th>내 구성</th>${cols.map(c => cell(c.rate)).join('')}</tr>
                    ${benchRow('코스피')}${benchRow('S&P500')}
                </tbody>
            </table>
            <p class="pf-foot-note">실제 내 수익률이 아니라, <b>지금 종목·수량을 그 기간 동안 들고 있었다고 가정한 값</b>이에요 (원화 기준, 배당 빼고).
                미국 종목은 그 기간 환율 변화도 넣었어요${st.fxMissing ? ' — 지금은 환율을 못 받아서 환율 변화를 빼고 계산했어요' : ' (유럽중앙은행 기준환율)'}.
                코스피는 원화, S&P500은 달러 기준 지수 수익률이에요.${excluded ? ` 기간 자료가 없어서 뺀 종목: ${excluded}.` : ''} 트레이딩뷰 기준.</p>
        </div>`;
}
