/**
 * portfolio/trade-view.js — 추가 매수·매도 기록 입력칸, 매매 기록·실현 손익 카드, 백업 카드 (HTML만)
 */
import { won, wonPrecise, parseNumber } from '../../core/format.js';
import { dollars } from '../../core/market.js';
import { escapeHtml } from '../../core/stock-search.js';
import { krw, signedKrw, kindTag, usdFieldHtml } from './view.js';
import { foldTitle } from './fold.js';

const minus = '−';
const tone = (n) => (Math.round(n) > 0 ? 'up' : Math.round(n) < 0 ? 'down' : 'flat');
const qtyText = (n) => n.toLocaleString('ko-KR', { maximumFractionDigits: 4 });
const priceOf = (kind, n) => (kind === 'us' ? `$${dollars(n)}` : `${wonPrecise(n)}원`);
const neg = (n) => (Math.round(n) ? `${minus}${won(n)}원` : '0원');

/** 펼친 칸 위의 [추가 매수 | 매도 기록 | 분할·병합 | 고치기] */
export const DETAIL_MODES = [['buy', '추가 매수'], ['sell', '매도 기록'], ['split', '분할·병합'], ['edit', '고치기']];   // 고치기 = 평단·수량·환율 (기록 없이)
export function detailTabsHtml(mode) {
    return `
        <div class="segmented small pf-mode" role="tablist" aria-label="할 일">
            ${DETAIL_MODES.map(([k, label]) => `<button type="button" role="tab" data-mode="${k}" aria-selected="${k === mode}">${label}</button>`).join('')}
        </div>`;
}

/** 입력칸 하나 (data-trade="이름") */
function field(name, label, value, { unit = '', prefix = '', int = false, placeholder = '', type = 'text', hint = '' } = {}) {
    const mode = type === 'date' ? '' : `inputmode="${int ? 'numeric' : 'decimal'}"`;
    return `
        <label class="field">
            <span class="field-label">${label}</span>
            <span class="input-wrap${prefix ? ' prefix' : ''}">${prefix ? `<span class="prefix-unit">${prefix}</span>` : ''}<input
                data-trade="${name}" type="${type}" ${mode} ${int ? 'data-int' : ''} autocomplete="off"
                placeholder="${escapeHtml(placeholder)}" value="${escapeHtml(value ?? '')}">${unit ? `<span class="unit">${unit}</span>` : ''}</span>
            ${hint}
        </label>`;
}

/**
 * 가격 칸 (국내 원, 미국 $ ⇄ ₩)
 * 미국은 원화로 넣으면 이 기록의 환율 칸(비면 기준 환율)으로 달러로 바꿔요.
 * @param {object} v - 칸 글자 { price, priceKrw, fx, … }
 * @param {{ fx: number, cur: object, side: 'buy' | 'sell' }} o
 */
function priceField(h, label, v, { fx, cur = {}, side }) {
    if (h.kind !== 'us') return field('price', label, v.price, { unit: '원' });
    const own = parseNumber(v.fx);
    return usdFieldHtml({
        attr: 'data-trade="price"', label, usdText: v.price ?? '', krwText: v.priceKrw, krw: cur[side] === 'krw', curKey: side,
        rate: own > 0 ? own : fx, rateName: own > 0 ? (side === 'buy' ? '매수 환율' : '매도 환율') : '기준 환율',
    });
}

/**
 * 추가 매수 칸 + 미리 보기
 * @param {object} h - 보유 종목
 * @param {object} v - 칸 글자 { date, price, qty, fx, fxNote } (fxNote: 날짜로 찾아 넣은 환율 안내)
 * @param {{ qty, avg, buyFx } | null} after - trade.afterBuy 결과 (칸이 덜 찼으면 null)
 * @param {{ error: string, fx: number }} opt
 */
export function buyFormHtml(h, v, after, { error, fx, cur, note = '' }) {
    const us = h.kind === 'us';
    const oldFx = h.buyFx > 0 ? h.buyFx : fx;
    return `
        <div class="pf-trade" data-trade-form="buy">
            <div class="grid-2">
                ${priceField(h, '매수가', v, { fx, cur, side: 'buy' })}
                ${field('qty', '매수 수량', v.qty, { unit: '주', int: !us, placeholder: '10' })}
            </div>
            <div class="grid-2">
                ${field('date', '날짜', v.date, { type: 'date' })}
                ${us ? field('fx', '매수 환율', v.fx, { unit: '원', placeholder: wonPrecise(fx), hint: v.fxNote ? `<span class="hint">${escapeHtml(v.fxNote)}</span>` : '' }) : ''}
            </div>
            ${after ? `
                <ul class="rows rows-tight pf-preview">
                    <li><span>평단</span><span>${priceOf(h.kind, h.avg)} → <b>${priceOf(h.kind, after.avg)}</b></span></li>
                    <li><span>수량</span><span>${qtyText(h.qty)}주 → <b>${qtyText(after.qty)}주</b></span></li>
                    ${us ? `<li><span>매수 환율 (가중평균)</span><span>${wonPrecise(oldFx)}원 → <b>${wonPrecise(after.buyFx)}원</b></span></li>` : ''}
                </ul>` : ''}
            ${note ? `<p class="hint">${note}</p>` : ''}
            ${error ? `<p class="pf-error" role="alert">${error}</p>` : ''}
            <button type="button" class="save-btn" data-trade-save="buy">추가 매수 저장</button>
        </div>`;
}

/**
 * 매도 기록 칸 + 미리 보기
 * @param {object|null} res - trade.sellResult 결과 (칸이 덜 찼으면 null)
 */
export function sellFormHtml(h, v, res, { error, fx, cur, note = '' }) {
    const us = h.kind === 'us';
    return `
        <div class="pf-trade" data-trade-form="sell">
            <div class="grid-2">
                ${priceField(h, '매도가', v, { fx, cur, side: 'sell' })}
                ${field('qty', '매도 수량', v.qty, { unit: '주', int: !us, placeholder: `전량 ${qtyText(h.qty)}` })}
            </div>
            <div class="grid-2">
                ${field('date', '날짜', v.date, { type: 'date' })}
                ${us ? field('fx', '매도 환율', v.fx, { unit: '원', placeholder: wonPrecise(fx), hint: v.fxNote ? `<span class="hint">${escapeHtml(v.fxNote)}</span>` : '' }) : ''}
            </div>
            ${res ? `
                <ul class="rows rows-tight pf-preview">
                    <li><span>실현 손익 ${us ? '<small>(수수료 뺀 세전, 양도세는 1년 치 합산)</small>' : '<small>(수수료·세금 뺀 뒤)</small>'}</span>
                        <span class="tone-${tone(res.realized)}"><b>${signedKrw(res.realized)}</b></span></li>
                    <li class="sub"><span>수수료 (매수 + 매도)</span><span>${neg(res.fee)}</span></li>
                    ${res.tax ? `<li class="sub"><span>${res.line.etfTax ? '거래세·과세 ETF 세금' : '거래세'}</span><span>${neg(res.tax)}</span></li>` : ''}
                    <li><span>남는 수량</span><span>${res.rest > 0 ? `${qtyText(res.rest)}주 (평단 그대로)` : '<b>0주 → 보유 종목에서 빠져요</b>'}</span></li>
                </ul>` : ''}
            ${note ? `<p class="hint">${note}</p>` : ''}
            ${error ? `<p class="pf-error" role="alert">${error}</p>` : ''}
            <button type="button" class="save-btn" data-trade-save="sell">매도 기록 저장</button>
        </div>`;
}

/** 분할·병합 이름과 비율: '분할 1주 → 10주' */
export const splitName = (t) => (t.to >= t.from ? '분할' : '병합');
const ratioText = (t) => `${qtyText(t.from)}주 → ${qtyText(t.to)}주`;

/**
 * 액면분할·병합 칸 + 미리 보기
 * @param {object} h - 보유 종목
 * @param {object} v - 칸 글자 { date, splitFrom, splitTo, splitQty, splitAvg } (splitQty·splitAvg는 계산값과 다를 때만 넣어요)
 * @param {object|null} res - trade.splitResult 결과 (칸이 덜 찼으면 null)
 * @param {{ qty: number, avg: number } | null} after - 저장할 수량·평단 (직접 넣은 값이 있으면 그 값)
 */
export function splitFormHtml(h, v, res, after, { error }) {
    const us = h.kind === 'us';
    const notes = {
        done: '분할 뒤에 [고치기]로 이미 바꾼 것 같아요. 수량·평단은 그대로 두고, 과거 자산 추이만 바로잡아요.',
        unsure: '이 날짜 뒤의 매매 기록으로는 분할 전 수량을 확실히 알 수 없어요. 증권사 화면의 수량·평단과 다르면 아래 칸에 넣어 주세요.',
        rest: '1주가 안 되는 수량은 뺐어요. 증권사 화면의 수량과 다르면 아래 칸에 넣어 주세요.',
    };
    return `
        <div class="pf-trade" data-trade-form="split">
            ${field('date', '분할·병합된 날 (바뀐 가격으로 거래를 시작한 날)', v.date, { type: 'date' })}
            <div class="grid-2">
                ${field('splitFrom', '전', v.splitFrom, { unit: '주', placeholder: '1' })}
                ${field('splitTo', '후', v.splitTo, { unit: '주', placeholder: '10' })}
            </div>
            ${res ? `
                <ul class="rows rows-tight pf-preview">
                    <li><span>수량</span><span>${qtyText(h.qty)}주 → <b>${qtyText(after.qty)}주</b></span></li>
                    <li><span>평단</span><span>${priceOf(h.kind, h.avg)} → <b>${priceOf(h.kind, after.avg)}</b></span></li>
                    <li class="sub"><span>매입금액</span><span>${priceOf(h.kind, h.avg * h.qty)} → ${priceOf(h.kind, after.avg * after.qty)}</span></li>
                </ul>
                ${res.note ? `<p class="hint">${notes[res.note]}</p>` : ''}
                <div class="grid-2">
                    ${field('splitQty', '수량 (다를 때만)', v.splitQty, { unit: '주', int: !us, placeholder: qtyText(res.qty) })}
                    ${field('splitAvg', '평단 (다를 때만)', v.splitAvg, { unit: us ? '' : '원', prefix: us ? '$' : '', placeholder: us ? dollars(res.avg) : wonPrecise(res.avg) })}
                </div>` : '<p class="hint">예: 10대 1 분할은 전 1주 · 후 10주, 5주를 1주로 합치면 전 5주 · 후 1주예요.</p>'}
            ${error ? `<p class="pf-error" role="alert">${error}</p>` : ''}
            <button type="button" class="save-btn" data-trade-save="split">분할·병합 저장</button>
        </div>`;
}

/* ---------- 매매 기록 · 실현 손익 카드 ---------- */

/**
 * 과거 매수일로 담았는데 환율이 담은 날 값으로 적힌 것 같은 기록 (예전 버전의 캡처 글자로 담기)
 * @param {{ list: Array, rates: Map<string, number> | null, busy: boolean, error: string }} fix
 */
function fxFixHtml(fix) {
    if (!fix?.list.length) return '';
    const head = `과거 매수일로 담은 미국 종목 ${fix.list.length}개의 매수 환율이 산 날이 아니라 담은 날 값일 수 있어요.`;
    if (!fix.rates) {
        return `<div class="pf-fxfix"><p>${head}</p>${fix.error ? `<p class="pf-error">${escapeHtml(fix.error)}</p>` : ''}
            <button type="button" class="mini-btn" data-fxfix-load data-needs-net ${fix.busy ? 'disabled' : ''}>${fix.busy ? '환율 받는 중…' : '산 날 환율과 비교'}</button></div>`;
    }
    return `
        <div class="pf-fxfix">
            <p>${head} 원화 평단 화면으로 담은 종목은 달러 평단도 달라질 수 있으니 그대로 두고 [고치기]로 맞춰 주세요.</p>
            <ul>${fix.list.map(t => `
                <li>${escapeHtml(t.date.slice(2).replace(/-/g, '.'))} ${escapeHtml(t.name)}: ${wonPrecise(t.fx)}원 → <b>${fix.rates.has(t.date) ? `${wonPrecise(fix.rates.get(t.date))}원` : '못 받음'}</b>
                    <div>${fix.rates.has(t.date) ? `<button type="button" class="mini-btn" data-fxfix-ok="${escapeHtml(t.id)}">산 날 환율로 고치기</button>` : ''}
                    <button type="button" class="mini-btn" data-fxfix-keep="${escapeHtml(t.id)}">그대로 두기</button></div></li>`).join('')}</ul>
        </div>`;
}

/**
 * @param {Array} trades - 보여줄 기록 (이미 걸러서 최근 것부터)
 * @param {{ year: string, code: string, years: string[], codes: Array<[string, string]>, sum: object, usTax: number, manual: number, total: number }} st
 *   sum: trade.realizedOf (고른 해), usTax: 고른 해 미국 예상 양도세 (직접 입력 포함, 올해만), manual: 직접 넣은 올해 해외 실현 손익
 */
export function logHtml(trades, st) {
    const thisYear = String(new Date().getFullYear());
    const yearBtn = (y, label) => `<button type="button" data-log-year="${y}" aria-pressed="${st.year === y}">${label}</button>`;
    return `
        <section class="card pf-log">
            <div class="pf-card-head">
                ${foldTitle('log', `매매 기록 · 실현 손익 <span class="card-title-note">${trades.length === st.total ? `${st.total}개` : `${trades.length}개 / 전체 ${st.total}개`}</span>`)}
                <div class="pf-sort" role="group" aria-label="연도">
                    ${st.years.map(y => yearBtn(y, y === thisYear ? '올해' : `${y}년`)).join('')}${yearBtn('all', '전체')}
                </div>
            </div>
            ${fxFixHtml(st.fxFix)}
            <ul class="rows rows-tight pf-realized-sum">
                <li><span>${st.year === 'all' ? '전체' : st.year === thisYear ? '올해' : `${st.year}년`} 실현 손익 · 국내 <small>(세후)</small></span>
                    <span class="tone-${tone(st.sum.kr)}">${signedKrw(st.sum.kr)}</span></li>
                <li><span>미국 <small>(세전)</small></span><span class="tone-${tone(st.sum.us)}">${signedKrw(st.sum.us)}</span></li>
                ${st.year === thisYear ? `
                    ${st.manual ? `<li class="sub"><span>+ 직접 넣은 올해 해외 손익 (지금 팔면?)</span><span>${signedKrw(st.manual)}</span></li>` : ''}
                    <li class="sub"><span>올해 미국 예상 양도세 (공제 뒤 22%)</span><span>${krw(st.usTax)}</span></li>` : ''}
            </ul>
            ${st.codes.length > 1 ? `
                <label class="pf-log-filter">
                    <span>종목</span>
                    <select data-log-code>
                        <option value="">전체 종목</option>
                        ${st.codes.map(([key, name]) => `<option value="${escapeHtml(key)}" ${st.code === key ? 'selected' : ''}>${escapeHtml(name)}</option>`).join('')}
                    </select>
                </label>` : ''}
            ${trades.length ? `<ul class="pf-log-list">${trades.map(tradeHtml).join('')}</ul>`
                : '<p class="mk-msg">기록이 없어요. 담기·추가 매수·매도 기록을 하면 여기에 쌓여요.</p>'}
            <p class="pf-foot-note">기록을 지워도 보유 수량·평단은 그대로예요 (기록만 지워요). [고치기]로 바꾼 평단·수량은 "고침"으로 남아요 (실현 손익에는 안 들어가요). 분할·병합 기록은 과거 자산 추이 계산에 써요.</p>
        </section>`;
}

const SIDE = { buy: '매수', sell: '매도', edit: '고침' };

/** 고침 기록 한 줄: "평단 150,000원 → 140,000원 · 20주 → 25주 · 환율 1,300 → 1,350원" (바뀐 것만) */
function editText(t) {
    const b = t.before ?? {};
    const a = t.after ?? {};
    const parts = [];
    if (b.avg !== a.avg) parts.push(`평단 ${priceOf(t.kind, b.avg)} → ${priceOf(t.kind, a.avg)}`);
    if (b.qty !== a.qty) parts.push(`${qtyText(b.qty)}주 → ${qtyText(a.qty)}주`);
    if (t.kind === 'us' && (b.buyFx ?? null) !== (a.buyFx ?? null)) {
        const fx = (n) => (n ? `${wonPrecise(n)}원` : '기준 환율');
        parts.push(`매수 환율 ${fx(b.buyFx)} → ${fx(a.buyFx)}`);
    }
    return parts.join(' · ') || '바뀐 값 없음';
}

function tradeHtml(t) {
    const buy = t.side === 'buy';
    if (t.side === 'edit' || t.side === 'split') {
        const split = t.side === 'split';
        const name = split ? splitName(t) : '고침';
        return `
        <li>
            <div class="pf-log-main">
                <span class="pf-log-date">${escapeHtml(t.date?.slice(2).replace(/-/g, '.') ?? '')}</span>
                <span class="pf-log-side is-${t.side}">${name}</span>
                <span class="pf-log-name">${kindTag(t.kind)}${escapeHtml(t.name)}</span>
                <button type="button" class="pf-log-del" data-trade-del="${escapeHtml(t.id)}" aria-label="${escapeHtml(t.name)} ${name} 기록 지우기">✕</button>
            </div>
            <div class="pf-log-sub"><span>${split ? `${ratioText(t)} · ` : ''}${editText(t)}</span></div>
        </li>`;
    }
    return `
        <li>
            <div class="pf-log-main">
                <span class="pf-log-date">${escapeHtml(t.date?.slice(2).replace(/-/g, '.') ?? '')}</span>
                <span class="pf-log-side is-${t.side}">${SIDE[t.side]}</span>
                <span class="pf-log-name">${kindTag(t.kind)}${escapeHtml(t.name)}</span>
                <button type="button" class="pf-log-del" data-trade-del="${escapeHtml(t.id)}" aria-label="${escapeHtml(t.name)} 기록 지우기">✕</button>
            </div>
            <div class="pf-log-sub">
                <span>${priceOf(t.kind, t.price)} × ${qtyText(t.qty)}주${t.fx ? ` · 환율 ${wonPrecise(t.fx)}원` : ''}</span>
                ${buy ? '' : `<span class="tone-${tone(t.realized ?? 0)}">${signedKrw(t.realized ?? 0)}</span>`}
            </div>
        </li>`;
}

/* ---------- 백업 카드 ---------- */

/**
 * 이 기기에 오래 보관(navigator.storage.persist) 상태 한 줄
 * @param {'unknown' | 'yes' | 'no' | 'unsupported'} keep
 */
function keepHtml(keep, hasData) {
    if (keep === 'yes') {
        return '<p class="pf-keep is-on"><b>이 기기에 오래 보관: 보호됨</b><span>저장 공간이 모자라도 브라우저가 자동으로 지우지 않아요. 직접 지우는 것(기기 저장 데이터 삭제·사이트 데이터 삭제)은 그대로 지워져요.</span></p>';
    }
    if (keep === 'no') {
        return `<p class="pf-keep"><b>이 기기에 오래 보관: 브라우저 판단</b><span>저장 공간이 모자라면 브라우저가 지울 수 있어요. 자주 열거나 북마크하면 허용될 수 있어요.</span>${hasData ? '<button type="button" class="mini-btn" data-keep-request>보관 요청</button>' : ''}</p>`;
    }
    if (keep === 'unsupported') {
        return '<p class="pf-keep"><b>이 기기에 오래 보관: 지원 안 함</b><span>이 브라우저는 보관 요청을 지원하지 않아요. 백업을 가끔 남겨 두세요.</span></p>';
    }
    return '';
}

export function backupHtml({ holdings, assets = 0, trades, keep = 'unknown', broken = false }) {
    const has = holdings || assets || trades;
    return `
        <section class="card pf-backup">
            ${foldTitle('backup', '백업 · 옮기기')}
            <p class="pf-sell-lead">보유 종목 ${holdings}개·${assets ? `주식 외 자산 ${assets}개·` : ''}매매 기록 ${trades}개·자산 추이·비중 맞추기 목표·설정(수수료·세율)을 옮길 수 있어요. 휴대폰 ↔ PC처럼 다른 기기·브라우저로 옮길 때 써요.</p>
            ${keepHtml(keep, has)}
            ${broken ? `<p class="pf-keep"><b>읽지 못한 원본을 따로 보관하고 있어요</b><span>필요 없으면 지워 주세요.</span>
                <button type="button" class="mini-btn" data-recover-download>내려받기</button>
                <button type="button" class="mini-btn" data-broken-clear>지우기</button></p>` : ''}
            <h3 class="pf-backup-sub">파일로</h3>
            <div class="pf-form-btns pf-backup-btns">
                <button type="button" class="ghost-btn" data-backup-load>파일 불러오기</button>
                <button type="button" class="save-btn" data-backup-save ${has ? '' : 'disabled'}>백업 파일 저장</button>
            </div>
            <p class="pf-foot-note">JSON 파일 하나로 내려받아요 (메모장으로 열 수 있어요). 내려받은 파일은 앱이 지울 수 없어서 필요 없으면 직접 지워 주세요.</p>
            <h3 class="pf-backup-sub">복사로 <small>기기에 파일이 남지 않아요</small></h3>
            <div class="pf-form-btns pf-backup-btns">
                <button type="button" class="ghost-btn" data-backup-paste>백업 붙여넣기</button>
                <button type="button" class="save-btn" data-backup-copy ${has ? '' : 'disabled'}>백업 복사</button>
            </div>
            <p class="pf-foot-note">같은 내용을 글자로 복사해요. 카톡 "나와의 채팅"·메모에 붙여 넣어 옮긴 뒤, 다른 기기에서 [백업 붙여넣기]에 붙여 넣으세요.</p>
            <input type="file" accept=".json,application/json" data-backup-file hidden>
            <p class="pf-foot-note">불러오면 지금 포트폴리오를 백업 내용으로 <b>통째로 바꿔요</b> (합치지 않아요). 바꾸기 전에 확인창이 떠요.</p>
        </section>`;
}
