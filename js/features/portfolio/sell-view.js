/**
 * portfolio/sell-view.js — "지금 팔면?" 카드 HTML (계산은 sell.js, 이벤트는 index.js)
 *
 *   팔 종목 고르기 (체크칸 + 매도 수량) → 세후 결과 → 해외 양도세 계산 과정 → 절세 힌트 → 종목별 내역 → 설정
 */
import { won, wonPrecise } from '../../core/format.js';
import { escapeHtml } from '../../core/stock-search.js';
import { krw, signedKrw, kindTag, withEulReul } from './view.js';
import { foldTitle } from './fold.js';

const minus = '−';
const pct = (n) => `${n > 0.004 ? '+' : n < -0.004 ? minus : ''}${Math.abs(n).toFixed(2)}%`;
const tone = (n) => (Math.round(n) > 0 ? 'up' : Math.round(n) < 0 ? 'down' : 'flat');
const neg = (n) => (Math.round(n) ? `${minus}${won(n)}원` : '0원');
const qtyText = (n) => n.toLocaleString('ko-KR', { maximumFractionDigits: 4 });
/** 설정 칸 글자: 0.015 → "0.015" (wonPrecise는 소수 둘째 자리라 "0.02"가 돼요), 2500000 → "2,500,000" */
export const settingText = (key, n) => (Number.isFinite(+n) ? (+n).toLocaleString('ko-KR', { maximumFractionDigits: key === 'usDeduction' ? 0 : 4 }) : '');
const row = (label, value, cls = '') => `<li class="${cls}"><span>${label}</span><span>${value}</span></li>`;

/** 설정 칸: [키, 이름, 단위, 안내] */
const SETTINGS = [
    ['commKr', '국내 수수료', '%', '매수·매도 각각'],
    ['commUs', '미국 수수료', '%', '매수·매도 각각'],
    ['taxKr', '국내 거래세', '%', '매도금액에 (ETF는 없음)'],
    ['etfTax', '과세 ETF 세율', '%', '국내 과세 ETF 매매차익'],
    ['usTax', '해외 양도세율', '%', '지방소득세 포함'],
    ['usDeduction', '해외 기본 공제', '원', '1년에 한 번'],
    ['divTaxKr', '국내 배당세', '%', '예상 배당 세후 계산'],
    ['divTaxUs', '미국 배당세', '%', '미국 원천징수 (예상 배당)'],
];

/**
 * @param {object} ev - calc.evaluate 결과
 * @param {object|null} res - sell.simulateSell 결과 (고른 게 없으면 lines가 빈 배열)
 * @param {{ pick: object, qtyText: object, settings: object, realizedText: string, realizedLoss: boolean, rows: Array }} st
 */
export function sellHtml(ev, res, st) {
    return `
        <section class="card pf-sell">
            <div class="pf-card-head">
                ${foldTitle('sell', '지금 팔면?')}
                <div class="pf-sort" role="group" aria-label="팔 종목 고르기">
                    <button type="button" data-sell-all="1">전체 선택</button>
                    <button type="button" data-sell-all="0">전체 해제</button>
                </div>
            </div>
            <p class="pf-sell-lead">체크한 종목을 <b>지금 현재가</b>로 팔 때 수수료·세금을 빼고 받는 돈이에요. 수량을 비우면 전량이에요.</p>
            <ul class="pf-pick">${st.rows.map(r => pickHtml(r, st)).join('')}</ul>
            ${res?.lines.length ? resultHtml(res, st) : '<p class="mk-msg">팔 종목을 체크해 주세요</p>'}
            ${settingsHtml(st.settings)}
            <p class="pf-foot-note">어림 계산이에요. 국내 대주주 양도세, 미국 거래소 수수료(SEC Fee 등), 환전 수수료(환율 우대에 따라 달라요)는 넣지 않았어요.
                실제 해외 양도세는 매수·매도 결제일의 기준환율로 계산해서 조금 다를 수 있어요.</p>
        </section>`;
}

function pickHtml(r, st) {
    const h = r.h;
    const on = h.id in st.pick;
    return `
        <li class="${on ? 'is-on' : ''}">
            <label class="pf-pick-name">
                <input type="checkbox" data-sell-check="${escapeHtml(h.id)}" ${on ? 'checked' : ''}>
                <span>${kindTag(h.kind)}${escapeHtml(h.name)}</span>
            </label>
            <span class="input-wrap pf-pick-qty">
                <input data-sell-qty="${escapeHtml(h.id)}" inputmode="decimal" ${h.kind === 'kr' ? 'data-int' : ''} autocomplete="off"
                    placeholder="전량 ${qtyText(h.qty)}" value="${escapeHtml(st.qtyText[h.id] ?? '')}" ${on ? '' : 'disabled'}
                    aria-label="${escapeHtml(h.name)} 매도 수량"><span class="unit">주</span>
            </span>
        </li>`;
}

function resultHtml(res, st) {
    const lost = res.grossPl - res.profit;   // 수수료·세금으로 빠지는 돈
    return `
        <div class="pf-sell-result is-${tone(res.profit)}">
            <p class="result-label">팔아서 받는 돈 <span class="result-label-sub">(수수료·세금 뺀 뒤)</span></p>
            <div class="result-amount">${won(res.receive)}<small>원</small></div>
            <span class="rate-pill">세후 ${signedKrw(res.profit)} (${pct(res.rate)})</span>
            <ul class="rows rows-tight pf-sell-rows">
                ${row('매도금액', krw(res.sellAmt))}
                ${row('살 때 쓴 돈 (매수 수수료 포함)', krw(res.payIn))}
                ${row('수수료 (매수 + 매도)', neg(res.fees))}
                ${res.tradeTax ? row('국내 증권거래세', neg(res.tradeTax)) : ''}
                ${res.etfTax ? row('과세 ETF 배당소득세 <small>(근사)</small>', neg(res.etfTax)) : ''}
                ${res.us ? row('해외 양도소득세 <small>(이번 매도분)</small>', neg(res.usTax)) : ''}
                ${row('세후 손익', `${signedKrw(res.profit)} (${pct(res.rate)})`, `divider tone-row-${tone(res.profit)}`)}
            </ul>
            <p class="pf-sell-lost">세전 손익 ${signedKrw(res.grossPl)}에서 수수료·세금으로 <b>${won(lost)}원</b>이 빠져요.</p>
            ${res.us ? usTaxHtml(res.us, st) : ''}
            ${res.hints.length ? hintsHtml(res.hints) : ''}
            ${linesHtml(res.lines)}
        </div>`;
}

/** 해외 양도세 계산 과정 + 올해 이미 실현한 손익 칸 */
function usTaxHtml(u, st) {
    return `
        <div class="pf-ustax">
            <h3>해외 양도소득세 계산 <small>1년 치 해외 손익을 합쳐서</small></h3>
            <ul class="rows rows-tight">
                ${row('이번에 파는 해외 손익 (수수료 뺀 뒤)', signedKrw(u.net))}
                ${row('+ 올해 이미 실현한 해외 손익', signedKrw(u.realized))}
                ${st.recordedUs ? row('그중 매매 기록의 미국 매도', signedKrw(st.recordedUs), 'sub') : ''}
                ${row('− 기본 공제', neg(u.deduction))}
                ${row('= 과세표준', krw(u.base), 'divider')}
                ${row(`× 세율 ${wonPrecise(u.rate)}%`, `올해 세금 ${krw(u.taxYear)}`)}
                ${u.taxBefore ? row('그중 이미 실현한 몫의 세금', neg(u.taxBefore), 'sub') : ''}
                ${row('이번 매도로 늘어나는 세금', krw(u.tax), 'pf-strong')}
            </ul>
            <label class="field pf-realized">
                <span class="field-label">올해 이 앱 밖에서 실현한 해외 손익 <span class="field-optional">선택</span></span>
                <span class="pf-realized-row">
                    <span class="segmented small" role="group" aria-label="이익 또는 손실">
                        <button type="button" data-realized-sign="+" aria-selected="${!st.realizedLoss}">이익</button>
                        <button type="button" data-realized-sign="-" aria-selected="${st.realizedLoss}">손실</button>
                    </span>
                    <span class="input-wrap"><input data-realized inputmode="numeric" data-int autocomplete="off" placeholder="0"
                        value="${escapeHtml(st.realizedText)}"><span class="unit">원</span></span>
                </span>
                <span class="hint">매매 기록에 남긴 미국 매도는 자동으로 더해져요. 여기에는 기록하지 않고 판 몫(수수료 뺀 손익 합계)만 넣어요. 해가 바뀌면 0으로 돌아가요.</span>
            </label>
        </div>`;
}

function hintsHtml(hints) {
    return `
        <ul class="pf-hints">${hints.map(x => `
            <li>💡 ${escapeHtml(withEulReul(x.h.name))} ${x.partial ? `남은 ${qtyText(x.qty)}주도` : '같이'} 팔면
                (손실 ${won(-x.loss)}원) 양도세가 <b>${won(x.save)}원</b> 줄어요.</li>`).join('')}
        </ul>`;
}

/** 종목별 내역 (펼치기) */
function linesHtml(lines) {
    return `
        <details class="pf-lines">
            <summary>종목별 내역 ${lines.length}개</summary>
            <ul>${lines.map(l => `
                <li>
                    <div class="pf-line-head">${kindTag(l.h.kind)}<b>${escapeHtml(l.h.name)}</b>
                        <span>${qtyText(l.qty)}주${l.all ? ' (전량)' : ''}${l.etf ? (l.taxableEtf ? ' · 과세 ETF' : ' · ETF') : ''}</span></div>
                    <ul class="rows rows-tight">
                        ${row('매도금액', krw(l.sellAmt))}
                        ${row('매수원가', krw(l.cost))}
                        ${row('수수료', neg(l.buyComm + l.sellComm))}
                        ${l.tradeTax ? row('거래세', neg(l.tradeTax)) : ''}
                        ${l.etfTax ? row('배당소득세 (근사)', neg(l.etfTax)) : ''}
                        ${row(l.us ? '세전 손익 (양도세는 합쳐서 위에)' : '세전 손익', signedKrw(l.beforeTax), `tone-row-${tone(l.beforeTax)}`)}
                    </ul>
                </li>`).join('')}
            </ul>
        </details>`;
}

function settingsHtml(s) {
    return `
        <details class="settings pf-sell-settings">
            <summary>수수료·세율 설정</summary>
            <div class="settings-body grid-2">
                ${SETTINGS.map(([key, label, unit, hint]) => `
                    <label class="field">
                        <span class="field-label">${label}</span>
                        <span class="input-wrap"><input data-set="${key}" inputmode="decimal" ${unit === '원' ? 'data-int' : ''} autocomplete="off"
                            value="${escapeHtml(settingText(key, s[key]))}"><span class="unit">${unit}</span></span>
                        <span class="hint">${hint}</span>
                    </label>`).join('')}
            </div>
            <button type="button" class="mini-btn" data-set-reset>처음 값으로</button>
        </details>`;
}
