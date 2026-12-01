/**
 * portfolio/view.js — 포트폴리오 화면 조각 (HTML 글자만 만들어요. 이벤트는 index.js)
 *
 *   noticeHtml ..... "이 기기에 저장돼요" 안내
 *   formHtml ....... 담기·고치기 입력칸 (국내: 평단 원·수량 / 미국: 평단 $·수량·매수 환율)
 *   summaryHtml .... 요약 카드 (총 평가·매입·손익·수익률·오늘 변동)
 *   chartHtml ...... 그래프 카드 [비중 | 손익]
 *   listHtml ....... 보유 종목 목록 (누르면 펼쳐서 고치기·빼기)
 */
import { won, wonPrecise, clockTime } from '../../core/format.js';
import { dollars } from '../../core/market.js';
import { escapeHtml, marketLabel } from '../../core/stock-search.js';
import { SORTS, slices } from './calc.js';   // SORTS: 정렬 버튼
import { donutHtml, barsHtml } from './charts.js';
import { SECTOR_CHOICES } from './sector.js';

/* ---------- 숫자 글자 ---------- */

const minus = '−';
const sgn = (n) => (Math.round(n) > 0 ? '+' : Math.round(n) < 0 ? minus : '');
export const krw = (n) => `${won(n)}원`;
export const signedKrw = (n) => `${sgn(n)}${won(Math.abs(n))}원`;
const pct = (n) => `${n > 0.004 ? '+' : n < -0.004 ? minus : ''}${Math.abs(n).toFixed(2)}%`;
const usdText = (n) => `$${dollars(n)}`;
const signedUsd = (n) => `${n > 0.004 ? '+' : n < -0.004 ? minus : ''}$${dollars(Math.abs(n))}`;
const tone = (n) => (Math.round(n) > 0 ? 'up' : Math.round(n) < 0 ? 'down' : 'flat');
/** 가격: 국내 "172,400원" / 미국 "$243.42" */
const priceText = (r, n) => (r.us ? usdText(n) : `${wonPrecise(n)}원`);
/** 수량: 정수는 쉼표, 소수(미국 소수점 매수)는 넷째 자리까지 */
const qtyText = (n) => n.toLocaleString('ko-KR', { maximumFractionDigits: 4 });
/** 큰 금액 줄임: 1.2억 원 / 3,450만 원 (도넛 범례처럼 좁은 곳) */
export function shortKrw(n) {
    const a = Math.abs(n);
    if (a >= 1e8) return `${(n / 1e8).toLocaleString('ko-KR', { maximumFractionDigits: 2 })}억 원`;
    if (a >= 1e4) return `${Math.round(n / 1e4).toLocaleString('ko-KR')}만 원`;
    return krw(n);
}

/**
 * 이름 뒤 '을/를': "삼성전자를", "애플을", "KODEX 200을"(이백). 영문으로 끝나면 읽는 법을 몰라서 "을(를)"
 */
export function withEulReul(name) {
    const last = name.trim().slice(-1);
    const code = last.charCodeAt(0) - 0xAC00;
    if (code >= 0 && code < 11172) return `${name}${code % 28 === 0 ? '를' : '을'}`;
    if (/\d/.test(last)) return `${name}${'2459'.includes(last) ? '를' : '을'}`;   // 이·사·오·구는 받침 없음
    return `${name}을(를)`;
}

/** 국내/미국 꼬리표 */
export const kindTag = (kind) => `<span class="ss-tag is-${kind}">${kind === 'us' ? '미국' : '국내'}</span>`;

/* ---------- 안내 ---------- */

/** @param {boolean} persistent - 기기에 저장되고 있는지 */
export function noticeHtml(persistent) {
    return persistent
        ? `<p class="pf-notice">🔒 포트폴리오 데이터는 <b>이 기기의 브라우저에만 저장</b>돼요 (서버로 보내지 않아요).
            지우려면 <b>메뉴 → 기기 저장 데이터 삭제</b>(또는 브라우저의 사이트 데이터 삭제). 내려받은 백업 파일은 직접 지워 주세요.</p>`
        : `<p class="pf-notice is-warn">⚠ 이 브라우저가 저장을 막고 있어서(사생활 보호 모드 등) <b>창을 닫으면 사라져요.</b></p>`;
}

/** 기준 환율 줄 (미국 종목이 있을 때) */
export function fxLineHtml(fx, src) {
    const from = src ? `${+src.date.slice(5, 7)}/${+src.date.slice(8, 10)} 유럽중앙은행 기준` : '직접 넣은 값';
    return `
        <p class="pf-fx">미국 종목 원화 환산: 기준 환율 <b>${wonPrecise(fx)}원</b> <small>(${from})</small>
            <button type="button" class="mini-btn" data-fx-today data-needs-net>오늘 환율</button></p>`;
}

/* ---------- 담기·고치기 입력칸 ---------- */

/**
 * @param {object} stock - { kind, code, name, ... }
 * @param {{ avg?: string, qty?: string, buyFx?: string }} values - 칸에 넣을 글자
 * @param {{ mode: 'add' | 'edit', fx: number, error?: string, fxPending?: boolean }} opt
 *   fxPending: 오늘 환율을 받는 중 (기준 환율이 아직 처음 값이라 숫자 대신 "받는 중")
 */
export function formHtml(stock, values, { mode, fx, error = '', fxPending = false }) {
    const us = stock.kind === 'us';
    // int: 정수 칸 (국내 수량). 미국 수량은 소수점 매수가 있어서 소수 허용
    const field = (name, label, unit, ph, int = false, hint = '') => `
        <label class="field">
            <span class="field-label">${label}</span>
            <span class="input-wrap${unit === '$' ? ' prefix' : ''}">${unit === '$' ? '<span class="prefix-unit">$</span>' : ''}<input name="${name}" inputmode="${int ? 'numeric' : 'decimal'}" ${int ? 'data-int' : ''} placeholder="${ph}" autocomplete="off" value="${escapeHtml(values[name] ?? '')}">${unit === '$' ? '' : `<span class="unit">${unit}</span>`}</span>
            ${hint}
        </label>`;
    return `
        <div class="pf-form" data-form="${mode}">
            ${mode === 'add' ? `
                <div class="pf-form-head">
                    ${kindTag(stock.kind)}<b>${escapeHtml(stock.name)}</b>
                    <span class="st-code">${escapeHtml(stock.code)} · ${escapeHtml(marketLabel(stock))}</span>
                </div>` : ''}
            <div class="grid-2">
                ${field('avg', '평단가', us ? '$' : '원', us ? '180.50' : '70,000')}
                ${field('qty', '수량', '주', '10', !us)}
            </div>
            ${us ? field('buyFx', '매수 환율 <span class="field-optional">선택</span>', '원', fxPending ? '' : wonPrecise(fx), false,
                `<span class="hint">비워 두면 기준 환율 ${fxPending ? '(오늘 환율 받는 중…)' : `${wonPrecise(fx)}원`}으로 계산해요 (환차익 0). 넣으면 주가 수익과 환차익을 나눠 보여줘요.</span>`) : ''}
            ${error ? `<p class="pf-error" role="alert">${error}</p>` : ''}
            <div class="pf-form-btns">
                ${mode === 'add'
                    ? '<button type="button" class="ghost-btn" data-cancel>취소</button><button type="button" class="save-btn" data-add>담기</button>'
                    : '<button type="button" class="ghost-btn pf-remove" data-remove>빼기</button><button type="button" class="save-btn" data-save>저장</button>'}
            </div>
        </div>`;
}

/* ---------- 요약 ---------- */

export function summaryHtml(ev, { time, loading, error }) {
    const t = ev.total;
    const status = loading ? '시세 받는 중…'
        : time ? `${clockTime(new Date(time))} 기준` : '';
    const parts = [t.krCount && `국내 ${t.krCount}종목`, t.usCount && `미국 ${t.usCount}종목`].filter(Boolean).join(' · ');
    return `
        <section class="card result-card pf-summary is-${tone(t.plKrw)}">
            <p class="result-label">총 평가금액</p>
            <div class="result-amount">${won(t.valueKrw)}<small>원</small></div>
            <span class="rate-pill">${signedKrw(t.plKrw)} (${pct(t.rate)})</span>
            <ul class="rows rows-tight pf-sum-rows">
                <li><span>매입금액</span><span>${krw(t.costKrw)}</span></li>
                <li><span>평가손익</span><span class="tone-${tone(t.plKrw)}">${signedKrw(t.plKrw)}</span></li>
                ${t.usCount ? `<li class="sub"><span>그중 환차익 (미국)</span><span class="tone-${tone(t.fxPl)}">${signedKrw(t.fxPl)}</span></li>` : ''}
                <li><span>오늘 변동</span><span class="tone-${tone(t.todayKrw)}">${signedKrw(t.todayKrw)} (${pct(t.todayRate)})</span></li>
            </ul>
            <p class="st-time">${parts}${status ? ` · ${status}` : ''}${t.noQuote ? ` · 시세 없는 ${t.noQuote}종목은 평단으로 계산` : ''}${
                error ? ` · <button type="button" class="mk-stale" data-retry data-needs-net>${escapeHtml(error)} ↻</button>` : ''}</p>
            <p class="pf-foot-note">수수료·세금을 빼기 전 금액이에요. 미국 종목은 기준 환율로 원화로 바꿔 합쳤어요.</p>
        </section>`;
}

/* ---------- 그래프 ---------- */

const CHART_TABS = [['weight', '비중'], ['pl', '손익']];
const WEIGHT_BY = [['stock', '종목별'], ['market', '국내·미국'], ['sector', '섹터별']];

/**
 * @param {{ tab, by, sectorOf: (h) => { label: string | null }, sectorStatus: string }} opt
 *   sectorOf: sector.js (섹터를 아직 모르면 label null), sectorStatus: 트레이딩뷰 받기 상태 ('loading' | 'ok' | 'error')
 */
export function chartHtml(ev, { tab, by, sectorOf, sectorStatus }) {
    const tabs = (list, cur, attr) => list.map(([k, label]) =>
        `<button type="button" role="tab" aria-selected="${k === cur}" ${attr}="${k}">${label}</button>`).join('');
    let body;
    if (tab === 'pl') {
        const items = [...ev.rows].sort((a, b) => b.plKrw - a.plKrw).map(r => ({ label: r.h.name, value: r.plKrw, rate: r.rate }));
        body = barsHtml(items, signedKrw) + '<p class="mk-note">원화 기준 평가손익이에요 (미국 종목은 환차익 포함).</p>';
    } else {
        const t = ev.total;
        let parts;
        let note = '';
        if (by === 'sector') {
            // 섹터별: 같은 섹터 종목을 합치고, 범례 아래에 종목 이름
            const groups = new Map();
            let unknown = 0;
            for (const r of ev.rows) {
                const label = sectorOf(r.h).label;
                if (!label) { unknown += 1; continue; }
                const g = groups.get(label) ?? { label, value: 0, names: [] };
                g.value += r.valueKrw;
                g.names.push(r.h.name);
                groups.set(label, g);
            }
            parts = slices([...groups.values()]);
            note = unknown
                ? (sectorStatus === 'error'
                    ? `<p class="pf-whatif-msg">${unknown}종목의 섹터를 받지 못했어요 <button type="button" class="mini-btn" data-perf-retry data-needs-net>다시 시도</button></p>`
                    : `<p class="mk-note">${unknown}종목의 섹터를 받는 중…</p>`)
                : '';
            note += '<p class="mk-note">트레이딩뷰 섹터 분류예요 (증권사 앱의 분류와 조금 달라요). ETF는 안에 담긴 종목을 볼 수 없어서 ETF 종류별로 묶었어요. 종목을 펼쳐서 섹터를 직접 바꿀 수 있어요.</p>';
        } else {
            parts = by === 'market'
                ? slices([{ label: '국내', value: t.krValue }, { label: '미국', value: t.usValue }])
                : slices(ev.rows.map(r => ({ label: r.h.name, value: r.valueKrw })));
        }
        const top = parts[0];
        body = parts.length ? donutHtml(parts, {
            center: top ? `${((top.value / (t.valueKrw || 1)) * 100).toFixed(0)}%` : '—',
            sub: top ? escapeHtml(top.label) : '',
            fmt: shortKrw,
        }) : '';
        body = `<div class="segmented small pf-by" role="tablist" aria-label="비중 나누기">${tabs(WEIGHT_BY, by, 'data-by')}</div>${body}${note}`;
    }
    return `
        <section class="card pf-chart">
            <div class="pf-card-head">
                <h2 class="card-title">한눈에 보기</h2>
                <div class="segmented small pf-tabs" role="tablist" aria-label="그래프 종류">${tabs(CHART_TABS, tab, 'data-chart-tab')}</div>
            </div>
            ${body}
        </section>`;
}

/* ---------- 보유 종목 목록 ---------- */

/**
 * @param {object} ev - calc.evaluate 결과
 * @param {{ rows: Array, sort: string, openId: string | null, fx: number, etfOf: Function, etfRate: number, detailBody: Function }} opt
 *   rows: 보여줄 순서로 정렬한 줄 (calc.sortRows)
 *   etfOf(h): 국내 종목의 ETF·과세 여부 (etf-tax.js etfTaxOf), etfRate: 과세 ETF 세율(%)
 */
export function listHtml(ev, { rows, sort, openId, fx, etfOf, etfRate, detailBody, sectorOf }) {
    return `
        <section class="card pf-list">
            <div class="pf-card-head">
                <h2 class="card-title">보유 종목 <span class="card-title-note">${rows.length}개</span></h2>
                <div class="pf-sort" role="group" aria-label="정렬">
                    ${SORTS.map(([k, label]) => `<button type="button" data-sort="${k}" aria-pressed="${k === sort}">${label}</button>`).join('')}
                </div>
            </div>
            <ul class="pf-items">${rows.map(r => itemHtml(r, r.h.id === openId, fx, etfOf, etfRate, detailBody, sectorOf)).join('')}</ul>
        </section>`;
}

function itemHtml(r, open, fx, etfOf, etfRate, detailBody, sectorOf) {
    const h = r.h;
    const today = r.noQuote ? '<span class="pf-noquote">시세 없음</span>'
        : `<span class="tone-${tone(r.price - r.prev)}">${pct(r.todayRate)}</span>`;
    const value = r.us
        ? `${usdText(r.valueLocal)}<small>${krw(r.valueKrw)}</small>`
        : krw(r.valueKrw);
    return `
        <li class="pf-item${open ? ' is-open' : ''}" data-id="${h.id}">
            <button type="button" class="pf-row" data-toggle="${h.id}" aria-expanded="${open}">
                <span class="pf-row-l">
                    <span class="pf-name">${kindTag(h.kind)}${escapeHtml(h.name)}</span>
                    <span class="pf-meta">${qtyText(h.qty)}주 · 평단 ${priceText(r, h.avg)}</span>
                    <span class="pf-meta">현재 ${r.noQuote ? `— ${today}` : `${priceText(r, r.price)} · 오늘 ${today}`}</span>
                </span>
                <span class="pf-row-r">
                    <span class="pf-value">${value}</span>
                    <span class="pf-pl tone-${tone(r.plKrw)}">${signedKrw(r.plKrw)} (${pct(r.rate)})</span>
                    <span class="pf-weight">비중 ${r.weight.toFixed(1)}%</span>
                </span>
            </button>
            ${open ? detailHtml(r, r.us ? null : etfOf(h), etfRate, detailBody, sectorOf?.(h)) : ''}
        </li>`;
}

/**
 * 섹터 고르기 (비중 도넛 [섹터별]에 쓰여요): 자동 섹터를 보여주고, 고르면 "직접 바꿈 · 자동으로 되돌리기"
 * @param {{ label, auto, manual }} info - sector.js sectorOf
 */
function sectorPickHtml(h, info) {
    if (!info) return '';
    const options = [...new Set([...(info.auto ? [info.auto] : []), ...SECTOR_CHOICES, ...(info.manual ? [info.label] : [])])];
    return `
        <div class="pf-etf pf-sector">
            <label class="pf-sector-pick">
                <span>섹터</span>
                <select data-sector="${h.id}">
                    ${info.auto ? '' : '<option value="" selected>받는 중…</option>'}
                    ${options.map(o => `<option value="${escapeHtml(o)}" ${o === info.label ? 'selected' : ''}>${escapeHtml(o)}${o === info.auto ? ' (자동)' : ''}</option>`).join('')}
                </select>
            </label>
            <p class="pf-etf-why">${info.manual
                ? `직접 바꿈 (자동: ${escapeHtml(info.auto ?? '받는 중')}) <button type="button" class="mini-btn" data-sector-auto="${h.id}">자동으로 되돌리기</button>`
                : '비중 도넛 [섹터별]에 쓰여요. 맞지 않으면 바꿔 주세요.'}</p>
        </div>`;
}

/**
 * 국내 ETF 과세 체크칸: 자동 분류 이유를 보여주고, 바꾸면 "직접 바꿈 · 자동으로 되돌리기"
 * @param {{ etf, taxable, reason, manual, autoTaxable }} info - etf-tax.js etfTaxOf
 */
function etfTaxHtml(h, info, etfRate) {
    if (!info?.etf) return '';
    const auto = `자동: ${info.reason} → ${info.autoTaxable ? '과세' : '비과세'}`;
    return `
        <div class="pf-etf">
            <label class="pf-etf-check">
                <input type="checkbox" data-etf-tax="${h.id}" ${info.taxable ? 'checked' : ''}>
                <span>매매차익 ${etfRate}% 과세 ETF <small>(지금 팔면?에 반영)</small></span>
            </label>
            <p class="pf-etf-why">${info.manual
                ? `직접 바꿈 (${auto}) <button type="button" class="mini-btn" data-etf-auto="${h.id}">자동으로 되돌리기</button>`
                : `${auto}. 맞지 않으면 체크를 바꿔 주세요.`}</p>
        </div>`;
}

/**
 * 펼친 칸: (미국) 달러 기준·환차익 나누기 / (국내 ETF) 과세 체크칸 + [추가 매수 | 매도 기록 | 고치기] + 종목 정보
 * @param {(r) => string} detailBody - 탭과 입력칸 (index.js가 지금 고른 탭으로 만들어요)
 */
function detailHtml(r, etfInfo, etfRate, detailBody, sectorInfo) {
    const h = r.h;
    const usRows = r.us ? `
        <ul class="rows rows-tight pf-detail-rows">
            <li><span>달러 기준 손익</span><span class="tone-${tone(r.plLocal * 100)}">${signedUsd(r.plLocal)} (${pct(r.rateLocal)})</span></li>
            <li><span>매입 (매수 환율 ${wonPrecise(r.buyFx)}원${r.ownFx ? '' : ' = 기준 환율'})</span><span>${usdText(r.costLocal)} · ${krw(r.costKrw)}</span></li>
            <li><span>원화 손익</span><span class="tone-${tone(r.plKrw)}">${signedKrw(r.plKrw)}</span></li>
            <li class="sub"><span>주가 수익</span><span>${signedKrw(r.stockPl)}</span></li>
            <li class="sub"><span>환차익</span><span>${signedKrw(r.fxPl)}</span></li>
        </ul>` : '';
    return `
        <div class="pf-detail">
            ${usRows}
            ${etfTaxHtml(h, etfInfo, etfRate)}
            ${sectorPickHtml(h, sectorInfo)}
            ${detailBody(r)}
            <button type="button" class="pf-link" data-open-stock="${h.id}">${escapeHtml(h.name)} 종목 정보 보기 →</button>
        </div>`;
}

/* ---------- 빈 화면·되돌리기 ---------- */

export const emptyHtml = () => `
    <section class="card pf-empty">
        <p class="pf-empty-icon" aria-hidden="true">📊</p>
        <p><b>아직 담은 종목이 없어요.</b></p>
        <p>위에서 국내·미국 종목을 검색해서 평단가와 수량을 넣으면 담겨요.<br>국내와 미국 종목을 한 포트폴리오에 함께 담을 수 있어요.</p>
    </section>`;

/** @param {string} text - "삼성전자를 뺐어요" / "애플 매도 기록을 지웠어요" */
export const undoHtml = (text) => `
    <div class="pf-undo" role="status">
        <span>${escapeHtml(text)}</span>
        <button type="button" class="mini-btn" data-undo>되돌리기</button>
    </div>`;
