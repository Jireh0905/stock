/**
 * portfolio/dividend-view.js — 예상 배당 카드 (요약 + [종목별 | 월별 (추정)])
 */
import { won, wonPrecise } from '../../core/format.js';
import { escapeHtml } from '../../core/stock-search.js';
import { krw, kindTag, shortKrw } from './view.js';
import { FREQ_NAMES } from './dividend.js';
import { foldTitle } from './fold.js';

const qtyText = (n) => n.toLocaleString('ko-KR', { maximumFractionDigits: 4 });
const md = (d) => `${d.getMonth() + 1}/${d.getDate()}`;
/** 금융소득종합과세 기준 (이자·배당 합계, 1년) */
const COMPREHENSIVE = 20000000;

/**
 * @param {object|null} res - dividend.dividendsOf 결과 (자료를 받는 중이면 null)
 * @param {{ tab: 'stock' | 'month', status: string, settings: object }} st
 */
export function dividendHtml(res, st) {
    const tabs = [['stock', '종목별'], ['month', '월별 (추정)']]
        .map(([k, label]) => `<button type="button" role="tab" data-div-tab="${k}" aria-selected="${k === st.tab}">${label}</button>`).join('');
    let body;
    if (!res) {
        body = st.status === 'error'
            ? '<p class="pf-whatif-msg">배당 자료를 받지 못했어요 <button type="button" class="mini-btn" data-perf-retry data-needs-net>다시 시도</button></p>'
            : '<p class="mk-msg">배당 자료를 받는 중…</p>';
    } else {
        body = `
            <div class="pf-div-sum">
                <p class="result-label">예상 연 배당금 <span class="result-label-sub">(세전)</span></p>
                <div class="result-amount">${won(res.gross)}<small>원</small></div>
                <ul class="rows rows-tight">
                    <li><span>세후 (국내 ${wonPrecise(st.settings.divTaxKr)}% · 미국 ${wonPrecise(st.settings.divTaxUs)}%)</span><span><b>${krw(res.net)}</b></span></li>
                    <li><span>한 달 평균 (세전)</span><span>${krw(res.perMonth)}</span></li>
                    <li><span>배당 수익률 · 지금 평가 기준</span><span>${res.yieldNow.toFixed(2)}%</span></li>
                    <li><span>배당 수익률 · 내가 산 가격 기준</span><span>${res.yieldCost.toFixed(2)}%</span></li>
                </ul>
                ${res.gross >= COMPREHENSIVE * 0.8 ? `<p class="pf-div-warn">⚠ 1년 이자·배당이 ${shortKrw(COMPREHENSIVE)}을 넘으면 금융소득종합과세 대상이 될 수 있어요 (이 계산에는 넣지 않았어요).</p>` : ''}
            </div>
            <div class="segmented small pf-div-tabs" role="tablist" aria-label="보기">${tabs}</div>
            ${st.tab === 'month' ? monthHtml(res) : linesHtml(res.lines)}`;
    }
    return `
        <section class="card pf-div">
            ${foldTitle('dividend', '예상 배당')}
            ${body}
            <p class="pf-foot-note">최근 12개월 배당 기준 어림값이에요 (앞으로도 같게 준다고 가정). 국내 주식은 네이버 최근 결산 주당 배당금,
                국내 ETF·미국은 현재가 × 최근 12개월 배당 수익률(트레이딩뷰)이에요. 미국은 기준 환율로 원화로 바꿨어요.
                배당을 받으려면 배당락일 전날까지 가지고 있어야 해요.</p>
        </section>`;
}

/** 종목별 표 (줄을 누르면 종목 정보로) */
function linesHtml(lines) {
    return `<ul class="pf-div-lines">${lines.map(l => {
        const h = l.h;
        // 주당 배당금은 센트까지 늘 보여줘요 ($1 → $1.00, 작은 금액이라 소수점이 빠지면 어림값처럼 보여요)
        const per = l.us ? `$${l.dps.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : `${won(l.dps)}원`;
        const meta = l.annual > 0
            ? [l.freq ? `${FREQ_NAMES[l.freq]}${l.freqGuessed ? '(짐작)' : ''}` : '지급 주기 모름', l.nextEx ? `다음 배당락 ${md(l.nextEx)}` : ''].filter(Boolean).join(' · ')
            : (l.noData ? '배당 자료를 받는 중' : '최근 1년 배당 없음');
        return `
            <li>
                <button type="button" class="pf-div-row" data-open-stock="${escapeHtml(h.id)}">
                    <span class="pf-div-l">
                        <span class="pf-name">${kindTag(h.kind)}${escapeHtml(h.name)}</span>
                        <span class="pf-meta">${l.annual > 0 ? `1년 ${per} × ${qtyText(h.qty)}주 · ` : ''}${meta}</span>
                    </span>
                    <span class="pf-div-r">
                        <span class="pf-value">${l.annual > 0 ? krw(l.annual) : '—'}</span>
                        ${l.annual > 0 ? `<span class="pf-meta">수익률 ${l.yieldNow.toFixed(2)}%</span>` : ''}
                    </span>
                </button>
            </li>`;
    }).join('')}</ul>`;
}

/** 월별 막대 (앞으로 12개월, 이번 달부터) */
function monthHtml(res) {
    const now = new Date().getMonth();
    const order = Array.from({ length: 12 }, (_, i) => (now + i) % 12);
    const max = Math.max(...res.monthly, 1);
    return `
        <ul class="pf-div-months">${order.map(m => {
            const v = res.monthly[m];
            return `
                <li>
                    <span class="pf-div-m">${m + 1}월</span>
                    <span class="pf-bar-track"><i style="width:${v ? Math.max((v / max) * 100, 2).toFixed(1) : 0}%"></i></span>
                    <span class="pf-div-v">${v ? `${won(v)}원` : '—'}</span>
                </li>`;
        }).join('')}</ul>
        ${res.unknown ? `<p class="pf-meta pf-div-unknown">지급 달을 모르는 배당: ${krw(res.unknown)} (위 막대에 없어요)</p>` : ''}
        <p class="pf-foot-note">최근 지급일과 지급 주기로 짐작한 달이에요. 실제 지급일은 회사·운용사 공시에 따라 달라질 수 있어요.</p>`;
}
