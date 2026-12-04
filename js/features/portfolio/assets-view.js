/**
 * portfolio/assets-view.js — 주식 외 자산 카드 (HTML 글자만 만들어요. 이벤트는 index.js)
 *
 *   assetsHtml ...... 카드: 목록(누르면 펼쳐서 고치기·빼기) + [+ 자산 담기] 칸
 *   assetFormHtml ... 담기·고치기 입력칸 (종류마다 칸이 달라요)
 *
 * 계산은 assets.js (evalAsset·maturityOf·readAsset). 여기서는 그 결과를 글자로만 바꿔요.
 */
import { won, wonPrecise, parseNumber } from '../../core/format.js';
import { dollars } from '../../core/market.js';
import { escapeHtml } from '../../core/stock-search.js';
import { ASSET_TYPES, VALUE_KINDS, TAXES, COINS, readAsset, maturityOf, evalAsset } from './assets.js';
import { foldTitle } from './fold.js';

const minus = '−';
const sgn = (n) => (Math.round(n) > 0 ? '+' : Math.round(n) < 0 ? minus : '');
const krw = (n) => `${won(n)}원`;
const signedKrw = (n) => `${sgn(n)}${won(Math.abs(n))}원`;
const pct = (n) => `${n > 0.004 ? '+' : n < -0.004 ? minus : ''}${Math.abs(n).toFixed(2)}%`;
const tone = (n) => (Math.round(n) > 0 ? 'up' : Math.round(n) < 0 ? 'down' : 'flat');
// 백업에서 온 값도 그리니까 숫자는 Number로, 글자는 escapeHtml로 (백업 검사가 막지만 한 번 더)
const num = (n) => Number(n).toLocaleString('ko-KR', { maximumFractionDigits: 8 });
const dateText = (s) => escapeHtml(String(s ?? '').replace(/-/g, '.'));

/** 꼬리표 (펀드·CMA·채권·예금·적금·금·코인) */
const tagOf = (r) => `<span class="ss-tag is-asset">${escapeHtml(r.a.type === 'saving' ? '적금' : r.a.type === 'deposit' ? '예금' : r.group)}</span>`;

/** 목록 한 줄의 설명 두 줄 */
function metaOf(r) {
    const a = r.a;
    if (a.type === 'gold') {
        return [`${num(a.qty)}g · 평균 ${wonPrecise(a.avg)}원/g`,
            r.noQuote ? '현재 — <span class="pf-noquote">시세 없음</span>' : `현재 ${wonPrecise(Math.round(r.price))}원/g (국제 시세)`];
    }
    if (a.type === 'coin') {
        return [`${num(a.qty)} ${escapeHtml(a.code)} · 평균 ${wonPrecise(a.avg)}원`,
            r.noQuote ? '현재 — <span class="pf-noquote">시세 없음</span>' : `현재 ${wonPrecise(r.price)}원 (업비트)`];
    }
    if (a.type === 'deposit' || a.type === 'saving') {
        const head = a.type === 'deposit' ? `원금 ${krw(a.principal)}` : `월 ${krw(a.monthly)} × ${num(a.months)}개월`;
        const tail = r.matured ? `<b>만기 지남</b> (${dateText(r.end)})` : `만기 ${dateText(r.end)}`;
        return [`${head} · 연 ${num(a.rate)}%${a.comp === 'monthly' ? ' 월복리' : ''}`, `${tail} · 쌓인 이자 ${krw(Math.round(r.interest - r.tax))} (세후)`];
    }
    const usd = a.cur === 'usd';
    const money = (n) => (usd ? `$${dollars(n)}` : krw(n));
    const stale = r.stale == null ? '' : r.stale <= 0 ? '오늘 넣은 값' : `${r.stale}일 전 값`;
    return [`원금 ${money(a.principal)}`, `평가 ${money(a.value)}${stale ? ` · <span class="${r.stale > 30 ? 'pf-noquote' : ''}">${stale}</span>` : ''}`];
}

function itemHtml(r, open, body, total) {
    const [m1, m2] = metaOf(r);
    const w = total > 0 ? (r.valueKrw / total) * 100 : 0;
    return `
        <li class="pf-item${open ? ' is-open' : ''}" data-asset="${escapeHtml(r.a.id)}">
            <button type="button" class="pf-row" data-asset-toggle="${escapeHtml(r.a.id)}" aria-expanded="${open}">
                <span class="pf-row-l">
                    <span class="pf-name">${tagOf(r)}${escapeHtml(r.a.name)}</span>
                    <span class="pf-meta">${m1}</span>
                    <span class="pf-meta">${m2}</span>
                </span>
                <span class="pf-row-r">
                    <span class="pf-value">${krw(Math.round(r.valueKrw))}${r.a.type === 'value' && r.a.cur === 'usd' ? `<small>$${dollars(r.a.value)}</small>` : ''}</span>
                    <span class="pf-pl tone-${tone(r.plKrw)}">${signedKrw(r.plKrw)} (${pct(r.rate)})</span>
                    <span class="pf-weight">비중 ${w.toFixed(1)}%</span>
                </span>
            </button>
            ${open ? `<div class="pf-detail">${body}</div>` : ''}
        </li>`;
}

/**
 * @param {{ rows, total }} av - assets.js evaluateAssets 결과
 * @param {{ openId, form: string, total: number, newOpen: boolean, order?: string[] }} opt
 *   form: 펼친 칸(또는 새로 담기 칸) HTML · total: 전체(주식 + 주식 외) 평가금액 (비중)
 *   order: 고치기 칸을 연 동안 지킬 순서(자산 id). 없으면 금액순이에요.
 *   (고치는 중에 시세가 와서 금액순이 바뀌면 열린 칸이 다른 자리로 다시 만들어져 커서를 잃어서, 연 순간의 순서를 지켜요)
 */
export function assetsHtml(av, { openId, form, total, newOpen, order }) {
    const rows = [...av.rows].sort((a, b) => b.valueKrw - a.valueKrw);
    if (order) {
        const at = (r) => { const i = order.indexOf(r.a.id); return i < 0 ? order.length : i; };
        rows.sort((a, b) => at(a) - at(b));   // 정렬은 안정적이라 order에 없는 것(새로 생긴 것)은 금액순으로 뒤에
    }
    const t = av.total;
    return `
        <section class="card pf-list pf-assets">
            <div class="pf-card-head">
                ${foldTitle('assets', `주식 외 자산 <span class="card-title-note">${rows.length}개</span>`)}
                <button type="button" class="mini-btn pf-add-open" data-asset-new aria-expanded="${newOpen}">${newOpen ? '담기 닫기' : '+ 담기'}</button>
            </div>
            <button type="button" class="text-btn pf-paste-open pf-asset-paste" data-asset-paste>캡처 글자로 여러 개 한 번에 담기 (토스 "내 기타 투자") ▸</button>
            ${newOpen ? form : ''}
            ${rows.length ? `
                <ul class="pf-items">${rows.map(r => itemHtml(r, r.a.id === openId, r.a.id === openId ? form : '', total)).join('')}</ul>
                <ul class="rows rows-tight pf-asset-sum">
                    <li><span>합계 (매입 ${krw(Math.round(t.costKrw))})</span><span>${krw(Math.round(t.valueKrw))} <small class="tone-${tone(t.plKrw)}">${signedKrw(t.plKrw)}</small></span></li>
                </ul>` : (newOpen ? '' : `
                <p class="pf-asset-empty">펀드·CMA·채권·금·코인·예금·적금을 담으면 총 평가금액과 비중에 함께 더해요.</p>`)}
            <p class="pf-foot-note">금은 국제 시세 × 기준 환율(1g = 1/31.1035온스), 코인은 업비트 원화 시세예요. 예금·적금은 오늘까지 쌓인 세후 이자를 더해요. 펀드·CMA·채권은 평가금액을 직접 고쳐 넣어요.</p>
        </section>`;
}

/* ---------- 입력칸 ---------- */

/** 숫자 칸 */
const field = (v, name, label, unit, ph, opt = '') => `
    <label class="field">
        <span class="field-label">${label}</span>
        <span class="input-wrap${unit === '$' ? ' prefix' : ''}">${unit === '$' ? '<span class="prefix-unit">$</span>' : ''}<input data-af="${name}" inputmode="decimal" placeholder="${ph}" autocomplete="off" value="${escapeHtml(v[name] ?? '')}" ${opt}>${unit && unit !== '$' ? `<span class="unit">${unit}</span>` : ''}</span>
    </label>`;
/** 글자 칸 (이름·코인 코드) */
const textField = (v, name, label, ph, opt = '') => `
    <label class="field">
        <span class="field-label">${label}</span>
        <span class="input-wrap"><input data-af="${name}" data-af-text placeholder="${ph}" autocomplete="off" value="${escapeHtml(v[name] ?? '')}" ${opt}></span>
    </label>`;
const dateField = (v, name, label) => `
    <label class="field">
        <span class="field-label">${label}</span>
        <span class="input-wrap"><input type="date" data-af="${name}" value="${escapeHtml(v[name] ?? '')}"></span>
    </label>`;
/** 둘 중 하나 고르기 [단리 | 월복리] */
const pickRow = (v, name, label, list, def) => `
    <div class="field">
        <span class="field-label">${label}</span>
        <div class="segmented small pf-af-pick" role="group" aria-label="${label}">
            ${list.map(([k, text]) => `<button type="button" data-af-pick="${name}" data-val="${k}" aria-pressed="${(v[name] ?? def) === k}">${text}</button>`).join('')}
        </div>
    </div>`;
const selectField = (v, name, label, list, def) => `
    <label class="field">
        <span class="field-label">${label}</span>
        <span class="input-wrap pf-af-select"><select data-af="${name}">${list.map(([k, text]) => `<option value="${k}"${(v[name] ?? def) === k ? ' selected' : ''}>${text}</option>`).join('')}</select></span>
    </label>`;

/** 예금·적금: 지금까지 · 만기에 받을 돈 미리 보기 */
function savingPreview(type, v, today) {
    const a = readAsset(type, v, parseNumber, today);
    if (a.error) return '';
    const m = maturityOf(a);
    const now = evalAsset(a, {}, 1, today);
    const tax = TAXES.find(x => x[0] === a.tax);
    return `
        <ul class="rows rows-tight pf-af-preview">
            ${today < a.start ? '' : `<li><span>오늘까지 (세후)</span><span>${krw(Math.round(now.valueKrw))} <small>이자 ${krw(Math.round(now.interest - now.tax))}</small></span></li>`}
            <li><span>만기 ${dateText(m.end)} 넣은 돈</span><span>${krw(Math.round(m.paid))}</span></li>
            <li><span>세전 이자</span><span>${krw(Math.round(m.interest))}</span></li>
            <li><span>이자 세금 (${escapeHtml(tax[1])})</span><span>${m.tax ? `${minus}${krw(Math.round(m.tax))}` : '0원'}</span></li>
            <li class="pf-af-total"><span>만기에 받을 돈</span><span>${krw(Math.round(m.receive))}</span></li>
        </ul>
        <p class="pf-foot-note">${a.comp === 'monthly' ? '월복리: 매달 이자가 원금에 붙어요.' : '단리: 원금에만 이자가 붙어요.'} ${type === 'saving' ? '매달 가입일과 같은 날 넣는다고 보고, 회차마다 맡긴 기간만큼 이자를 계산해요.' : '맡긴 날수 ÷ 365로 계산해요.'} 은행 계산과 몇 원 다를 수 있어요.</p>`;
}

/**
 * 담기·고치기 칸
 * @param {string} type - ASSET_TYPES 키
 * @param {object} v - 칸 글자
 * @param {{ mode: 'add' | 'edit', error: string, today: string }} opt
 */
export function assetFormHtml(type, v, { mode, error, today }) {
    let body;
    if (type === 'gold') {
        body = `
            ${textField(v, 'name', '이름 <span class="field-optional">선택</span>', '금 (KRX 금현물, 골드바 등)')}
            <div class="grid-2">${field(v, 'qty', '보유량', 'g', '10')}${field(v, 'avg', '1g 평균 매입가', '원', '130,000')}</div>
            <p class="pf-foot-note">금 통장(신한·KB 등)은 g 단위 잔고를 넣으세요. 국제 시세라서 국내 KRX 금 시세와 1~2% 다를 수 있어요.</p>`;
    } else if (type === 'coin') {
        body = `
            <div class="grid-2">
                ${textField(v, 'code', '코인 코드', 'BTC', 'list="pf-coin-list" autocapitalize="characters"')}
                ${textField(v, 'name', '이름 <span class="field-optional">선택</span>', COINS.find(c => c[0] === String(v.code ?? '').toUpperCase())?.[1] ?? '비트코인')}
            </div>
            <datalist id="pf-coin-list">${COINS.map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</datalist>
            <div class="grid-2">${field(v, 'qty', '보유 수량', '개', '0.05')}${field(v, 'avg', '평균 매수가', '원', '90,000,000')}</div>
            <p class="pf-foot-note">업비트 원화 마켓 코드예요 (BTC, ETH, XRP, SOL…). 시세는 업비트에서 받아요.</p>`;
    } else if (type === 'deposit' || type === 'saving') {
        body = `
            ${textField(v, 'name', '이름 <span class="field-optional">선택</span>', type === 'deposit' ? 'OO은행 정기예금' : 'OO은행 적금')}
            <div class="grid-2">
                ${type === 'deposit' ? field(v, 'principal', '맡긴 돈', '원', '10,000,000') : field(v, 'monthly', '월 납입액', '원', '500,000')}
                ${field(v, 'rate', '연 이율', '%', '3.5')}
            </div>
            <div class="grid-2">
                ${dateField(v, 'start', '가입일')}
                ${type === 'deposit' ? dateField(v, 'end', '만기일') : field(v, 'months', '기간', '개월', '12', 'data-int inputmode="numeric"')}
            </div>
            <div class="grid-2">
                ${pickRow(v, 'comp', '이자 방식', [['simple', '단리'], ['monthly', '월복리']], 'simple')}
                ${selectField(v, 'tax', '이자 세금', TAXES.map(t => [t[0], t[1]]), 'normal')}
            </div>
            ${savingPreview(type, v, today)}`;
    } else {
        const usd = v.cur === 'usd';
        body = `
            <div class="grid-2">
                ${selectField(v, 'kind', '종류', VALUE_KINDS, 'fund')}
                ${pickRow(v, 'cur', '통화', [['krw', '원'], ['usd', '달러']], 'krw')}
            </div>
            ${textField(v, 'name', '이름', '예: OO 글로벌 펀드, CMA, 미국 국채')}
            <div class="grid-2">
                ${field(v, 'principal', '원금 (넣은 돈)', usd ? '$' : '원', usd ? '10,000' : '5,000,000')}
                ${field(v, 'value', '지금 평가금액', usd ? '$' : '원', usd ? '10,250' : '5,120,000')}
            </div>
            ${dateField(v, 'valueAt', '평가금액 기준일')}
            <p class="pf-foot-note">증권사·은행 앱에 보이는 평가금액을 넣으세요. 값을 고치면 기준일이 오늘로 바뀌어요.${usd ? ' 달러는 기준 환율로 원화로 바꿔 더해요.' : ''}</p>`;
    }
    return `
        <div class="pf-form pf-asset-form" data-asset-form="${mode}">
            ${mode === 'add' ? `
                <div class="segmented small pf-af-types" role="group" aria-label="자산 종류">
                    ${ASSET_TYPES.map(([k, label]) => `<button type="button" data-af-type="${k}" aria-pressed="${k === type}">${label}</button>`).join('')}
                </div>` : ''}
            ${body}
            ${error ? `<p class="pf-error" role="alert">${escapeHtml(error)}</p>` : ''}
            <div class="pf-form-btns">
                ${mode === 'add'
                    ? '<button type="button" class="ghost-btn" data-af-cancel>취소</button><button type="button" class="save-btn" data-af-save>담기</button>'
                    : '<button type="button" class="ghost-btn pf-remove" data-af-remove>빼기</button><button type="button" class="save-btn" data-af-save>저장</button>'}
            </div>
        </div>`;
}
