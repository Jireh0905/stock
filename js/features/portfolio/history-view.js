/**
 * portfolio/history-view.js — 자산 추이 카드 (선 차트 + 기간 변화 + "지금 구성 그대로였다면" 표)
 *
 * 차트의 가로는 날짜 간격대로 그려요 (앱을 안 연 날은 점 없이 앞뒤를 이어요).
 * 평가금액 차트에는 매입금액을 점선으로 같이 그려서, 추가 매수로 늘어난 돈을 수익으로 착각하지 않게 해요.
 * 세로 범위는 고른 기간의 평가금액만으로 정해요 (매입금액이 멀면 짧은 기간 선이 납작해져서, 12-16).
 * 범위를 벗어난 점선은 차트 안쪽만 그리고, 기간 내내 벗어나면 범례에 "차트 위/아래"로 알려요.
 * 거래 내역으로 채운 기록(est) 중 기준점을 이은 추정은 옅은 잔 점선, 실제 종가로 채운 날은 실선(점은 속이 빈 점)으로 그려요.
 */
import { won } from '../../core/format.js';
import { escapeHtml } from '../../core/stock-search.js';
import { MODES, RANGES, statsOf, pointsOf } from './history.js';
import { shortKrw, signedKrw } from './view.js';
import { foldTitle } from './fold.js';

const minus = '−';
const pct = (n) => `${n > 0.004 ? '+' : n < -0.004 ? minus : ''}${Math.abs(n).toFixed(2)}%`;
const pct1 = (n) => (n == null ? '—' : `${n > 0.04 ? '+' : n < -0.04 ? minus : ''}${Math.abs(n).toFixed(1)}%`);
const tone = (n) => (n > 0.004 ? 'up' : n < -0.004 ? 'down' : 'flat');
const md = (d) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
const shortSigned = (n) => `${Math.round(n) > 0 ? '+' : Math.round(n) < 0 ? minus : ''}${shortKrw(Math.abs(n))}`;

/** 선 차트 SVG → { svg, costOut: 'up' | 'down' | '' (매입금액 점선이 기간 내내 차트 위/아래) } */
function chartSvg(pts, mode) {
    const W = 320, H = 160, L = 6, R = 6, T = 18, B = 20;
    const t = (d) => Date.parse(`${d}T00:00:00`);
    const t0 = t(pts[0].d), t1 = t(pts.at(-1).d);
    const x = (d) => L + (W - L - R) * (t1 === t0 ? 0.5 : (t(d) - t0) / (t1 - t0));
    const ys = pts.map(p => p.y);
    let max = Math.max(...ys), min = Math.min(...ys);
    if (mode !== 'value') { max = Math.max(max, 0); min = Math.min(min, 0); }
    const pad = (max - min) * 0.06 || Math.abs(max) * 0.02 || 1;
    max += pad; min -= pad;
    const y = (v) => T + (max - v) / (max - min) * (H - T - B);
    const path = (key) => pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.d).toFixed(1)},${y(p[key]).toFixed(1)}`).join('');
    const line = path('y');
    // 선을 실제·추정 구간으로 나눠요 (추정 점이 한쪽이라도 끼면 추정 구간)
    const segs = [];
    for (let i = 1; i < pts.length; i++) {
        const est = pts[i].est || pts[i - 1].est;
        const xy = (p) => `${x(p.d).toFixed(1)},${y(p.y).toFixed(1)}`;
        if (segs.at(-1)?.est === est) segs.at(-1).d += `L${xy(pts[i])}`;
        else segs.push({ est, d: `M${xy(pts[i - 1])}L${xy(pts[i])}` });
    }
    const area = `${line}L${x(pts.at(-1).d).toFixed(1)},${H - B}L${x(pts[0].d).toFixed(1)},${H - B}Z`;
    const up = mode === 'value' ? pts.at(-1).y >= pts[0].y : pts.at(-1).y >= 0;
    const fmt = mode === 'rate' ? pct : shortSigned;
    const valueFmt = mode === 'value' ? shortKrw : fmt;
    const costs = mode === 'value' ? pts.map(p => p.y2).filter(v => v != null) : [];
    const costOut = !costs.length ? '' : Math.min(...costs) > max ? 'up' : Math.max(...costs) < min ? 'down' : '';
    const hi = ys.indexOf(Math.max(...ys)), lo = ys.indexOf(Math.min(...ys));
    const label = (i, above) => {
        const px = x(pts[i].d), py = y(pts[i].y);
        const tx = Math.min(Math.max(px, 44), W - 44);
        return `<circle class="mk-pt" cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="2.6"/>
            <text class="axis-label mk-pt-label" x="${tx.toFixed(1)}" y="${(py + (above ? -6 : 12)).toFixed(1)}" text-anchor="middle">${above ? '최고' : '최저'} ${valueFmt(pts[i].y)}</text>`;
    };
    const dots = pts.length <= 30 ? pts.map(p => `<circle class="pf-dot${p.est ? ' is-est' : ''}" cx="${x(p.d).toFixed(1)}" cy="${y(p.y).toFixed(1)}" r="1.8"/>`).join('') : '';
    const long = t1 - t0 > 183 * 864e5;
    const tick = (d) => (long ? `${d.slice(2, 4)}.${+d.slice(5, 7)}` : md(d));
    const mid = pts[Math.floor((pts.length - 1) / 2)];
    const ticks = pts.length === 1 ? [[pts[0], 'middle']] : [[pts[0], 'start'], ...(pts.length > 2 ? [[mid, 'middle']] : []), [pts.at(-1), 'end']];
    const zero = mode !== 'value' && min < 0 && max > 0
        ? `<line class="grid-line is-zero" x1="${L}" x2="${W - R}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}"/>` : '';
    const svg = `
        <svg class="chart mk-line pf-hist ${up ? 'is-up' : 'is-down'}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="aspect-ratio: ${W} / ${H}" role="img" aria-label="자산 추이 선 차트">
            <defs><clipPath id="pf-hist-clip"><rect x="0" y="${T}" width="${W}" height="${H - T - B}"/></clipPath></defs>
            ${zero}
            ${pts.length > 1 ? `<path class="mk-area" d="${area}"/>` : ''}
            ${costs.length && !costOut ? `<path class="pf-cost-line" clip-path="url(#pf-hist-clip)" d="${path('y2')}"/>` : ''}
            ${segs.map(sg => `<path class="mk-path${sg.est ? ' pf-est-path' : ''}" d="${sg.d}"/>`).join('')}
            ${dots}
            ${label(hi, true)}${hi !== lo ? label(lo, false) : ''}
            ${ticks.map(([p, anchor]) => `<text class="axis-label" x="${x(p.d).toFixed(1)}" y="${H - 5}" text-anchor="${anchor}">${tick(p.d)}</text>`).join('')}
        </svg>`;
    return { svg, costOut };
}

/**
 * @param {Array} rows - 고른 범위의 날마다 기록
 * @param {{ mode, range, total: number, whatIf: Array | null, bench: object | null, perfStatus: string, fxMissing: boolean, canFill: boolean, estCount: number, fill: object }} st
 *   total: 전체 기록 수, whatIf: history.whatIf 결과, bench: { '코스피': { w: %, ... }, 'S&P500': {...} }
 *   canFill: 매매 기록이 있어서 과거를 채울 수 있어요 · estCount: 전체 추정 기록 수 · fill: { status: 'loading'|'ok'|'error', note }
 */
export function historyHtml(rows, st) {
    const tabs = MODES.map(([k, label]) => `<button type="button" role="tab" data-hist-mode="${k}" aria-selected="${k === st.mode}">${label}</button>`).join('');
    const ranges = RANGES.map(([k, label]) => `<button type="button" data-hist-range="${k}" aria-pressed="${k === st.range}">${label}</button>`).join('');
    const s = statsOf(rows);
    let body;
    const costHint = (c, out) => `매입금액 (넣은 돈)${out ? ` ${shortKrw(c)} · 차트 ${out === 'up' ? '위' : '아래'}` : ''}`;
    if (!rows.length) {
        body = `<p class="mk-msg">${st.total ? '이 기간에는 기록이 없어요. [전체]를 눌러 보세요.' : '오늘부터 기록돼요. 앱을 열 때마다 그날 평가금액이 하루 한 줄씩 쌓여요.'}</p>`;
    } else {
        const { svg, costOut } = chartSvg(pointsOf(rows, st.mode), st.mode);
        body = `
            ${svg}
            ${st.mode === 'value' || s.guessEst ? `<p class="chart-legend pf-hist-legend">${st.mode === 'value' ? `<span><i class="lg-value"></i>평가금액</span><span><i class="lg-cost"></i>${costHint(s.last.c, costOut)}</span>` : ''}${s.guessEst ? '<span><i class="lg-est"></i>추정</span>' : ''}</p>` : ''}
            <ul class="rows rows-tight pf-hist-rows">
                <li><span>${s.days < 2 ? `${md(s.last.d)} · 기록 1일` : `${ymd(s.first.d, s.last.d)} · 기록 ${s.days}일${s.est ? ` (거래 내역으로 채운 ${s.est}일 포함)` : ''}`}</span><span>${won(s.last.v)}원</span></li>
                ${s.days < 2 ? '' : `<li><span>평가금액 변화</span><span class="tone-${tone(s.valueChange)}">${signedKrw(s.valueChange)}</span></li>
                <li class="sub"><span>그중 시세로 생긴 손익 변화</span><span class="tone-${tone(s.plChange)}">${signedKrw(s.plChange)}</span></li>
                <li class="sub"><span>그중 넣고 뺀 돈 (매입금액 변화)</span><span>${signedKrw(s.costChange)}</span></li>
                <li><span>최고 · 최저</span><span>${shortKrw(s.hi.v)} (${md(s.hi.d)}) · ${shortKrw(s.lo.v)} (${md(s.lo.d)})</span></li>`}
            </ul>
            ${s.est ? `<p class="pf-foot-note pf-est-note">거래 내역으로 채운 날이 ${s.est}일 들어 있어요 (최고·최저·기간 변화에도 들어가요). 매매 기록으로 그날 수량·매입금액을 되살렸어요.
                ${s.closeEst ? `<b>${s.closeEst}일은 그날 실제 종가</b>로 계산했어요 (1년보다 전은 일주일에 한 번).` : ''}
                ${s.guessEst ? `<b>잔 점선 ${s.guessEst}일은 추정값</b>이에요 — 날짜별 종가를 못 받은 종목은 1주·1달·3달·6달 전, 올해 초, 1년·5년 전 시세와 거래한 날 가격 사이를 이어서 그려서 그 사이 오르내림은 안 보여요.` : ''}
                배당은 빠졌고, 매매 기록이 없는 종목은 담은 날부터, 펀드·금·코인은 담은 날부터 지금 값으로 넣었어요. 5년보다 전은 못 채워요.</p>` : ''}
            ${s.days - s.est < 3 && !s.est ? `<p class="pf-foot-note">기록이 아직 적어요. 앱을 열 때마다 그날 평가금액이 쌓여서 선이 길어져요.${s.days < 2 ? ' 평가금액 변화와 최고·최저는 다른 날 기록이 생기면 보여요.' : ''}</p>` : ''}`;
    }
    return `
        <section class="card pf-history">
            <div class="pf-card-head">
                ${foldTitle('history', '자산 추이')}
                <div class="segmented small pf-hist-tabs" role="tablist" aria-label="차트 종류">${tabs}</div>
            </div>
            <div class="pf-sort pf-hist-range" role="group" aria-label="기간">${ranges}</div>
            ${body}
            ${fillHtml(st)}
            ${whatIfHtml(st)}
            <p class="pf-foot-note">자산 추이는 이 기기에 날마다 남긴 기록이에요 (그날 마지막으로 받은 시세, 시세를 못 받은 종목이 있는 날은 빼요). 백업 파일에 같이 들어가요.</p>
        </section>`;
}

/** 기간 글자: 해가 다르면 연도도 (추정 기록은 몇 년 전까지 가요) */
function ymd(a, b) {
    return a.slice(0, 4) === b.slice(0, 4) ? `${md(a)} → ${md(b)}` : `${a.slice(2, 4)}.${md(a)} → ${b.slice(2, 4)}.${md(b)}`;
}

/** [거래 내역으로 과거 채우기] · [채운 기록 지우기] */
function fillHtml(st) {
    if (!st.canFill && !st.estCount) return '';
    const f = st.fill ?? {};
    const loading = f.status === 'loading';
    return `
        <div class="pf-hist-fill">
            ${st.canFill ? `<button type="button" class="mini-btn" data-hist-fill data-needs-net ${loading ? 'disabled' : ''}>${loading ? '채우는 중…' : st.estCount ? '거래 내역으로 다시 채우기' : '거래 내역으로 과거 채우기'}</button>` : ''}
            ${st.estCount ? `<button type="button" class="mini-btn" data-hist-clear-est ${loading ? 'disabled' : ''}>채운 기록 지우기 (${st.estCount}일)</button>` : ''}
        </div>
        ${f.note ? `<p class="pf-foot-note${f.status === 'error' ? ' is-warn' : ''}">${escapeHtml(f.note)}</p>` : ''}
        ${!st.estCount && !f.note && st.canFill ? '<p class="pf-foot-note">매매 기록이 있으면, 앱을 쓰기 전 날도 그때 담았던 것처럼 추정해서 채워 볼 수 있어요.</p>' : ''}`;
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
