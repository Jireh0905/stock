/**
 * portfolio/view.js — 포트폴리오 화면 조각 (HTML 글자만 만들어요. 이벤트는 index.js)
 *
 *   recoverHtml .... 저장된 포트폴리오를 못 읽었을 때 복구 카드
 *   noticeHtml ..... "이 기기에 저장돼요" 안내
 *   formHtml ....... 담기·고치기 입력칸 (국내: 평단 원·수량 / 미국: 평단 $·수량·매수 환율)
 *   summaryHtml .... 요약 카드 (총 평가·매입·손익·수익률·오늘 변동, 주식 외 자산이 있으면 주식 / 주식 외로 나눠서)
 *   chartHtml ...... 그래프 카드 [비중 | 손익]
 *   listHtml ....... 보유 종목 목록 (누르면 펼쳐서 고치기·빼기)
 */
import { won, wonPrecise, clockTime, parseNumber } from '../../core/format.js';
import { FX_FIRST_DATE, todayText } from '../../core/fx-history.js';
import { dollars } from '../../core/market.js';
import { escapeHtml, marketLabel } from '../../core/stock-search.js';
import { SORTS, slices } from './calc.js';   // SORTS: 정렬 버튼
import { donutHtml, barsHtml } from './charts.js';
import { SECTOR_CHOICES } from './sector.js';
import { foldTitle } from './fold.js';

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

/** 부호 붙은 줄임 금액: +1.2억 원 / −3,450만 원 (접힌 카드 한 줄 요약) */
export const signedShortKrw = (n) => `${sgn(n)}${shortKrw(Math.abs(n))}`;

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

/**
 * 저장된 포트폴리오를 못 읽었을 때의 복구 카드 (고를 때까지 다른 카드는 숨기고 저장도 멈춰요)
 * @param {{ kind: 'broken' | 'newer', goodDay: string | null }} p - portfolio-store getProblem 결과
 */
export function recoverHtml(p) {
    if (p.kind === 'newer') {
        return `
        <section class="card pf-recover" role="alert">
            <h2 class="card-title">앱을 새로고침해 주세요</h2>
            <p>더 새로운 버전의 앱에서 저장한 포트폴리오예요. 원본은 그대로 있고, 이 화면에서는 저장하지 않아요.</p>
            <button type="button" class="save-btn" data-recover-reload>새로고침</button>
            <button type="button" class="text-btn" data-recover-download>원본 내려받기</button>
        </section>`;
    }
    const day = p.goodDay ? `${+p.goodDay.slice(5, 7)}월 ${+p.goodDay.slice(8, 10)}일` : '';
    return `
        <section class="card pf-recover" role="alert">
            <h2 class="card-title">저장된 포트폴리오를 읽지 못했어요</h2>
            <p>원본은 그대로 있어요. 아래에서 고를 때까지 아무것도 저장하지 않아요.${day ? '' : ' 이 기기에 보관한 정상본이 없어서, 백업 파일이 있으면 불러와 주세요.'}</p>
            ${day ? `<button type="button" class="save-btn" data-recover-good>${day} 정상본으로 되돌리기</button>` : ''}
            <div class="pf-form-btns">
                <button type="button" class="ghost-btn" data-backup-load>백업 파일 불러오기</button>
                <button type="button" class="ghost-btn" data-backup-paste>백업 붙여넣기</button>
            </div>
            <div class="pf-form-btns">
                <button type="button" class="ghost-btn" data-recover-download>원본 내려받기</button>
                <button type="button" class="ghost-btn" data-recover-new>새로 시작</button>
            </div>
            <input type="file" accept=".json,application/json" data-backup-file hidden>
            <p class="pf-foot-note">어느 쪽을 골라도 읽지 못한 원본은 이 기기에 따로 보관해요 ([백업 · 옮기기]에서 내려받거나 지울 수 있어요).</p>
        </section>`;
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
 * 매수 환율 칸 아래 "매수일로 환율 찾기" (미국 종목)
 *   한 번에 산 종목: [매수일] + [그날 환율] → 그날 유럽중앙은행 기준 환율을 매수 환율 칸에 넣어요.
 *   여러 번 나눠 산 종목: 줄마다 날짜·달러 금액 → 금액만큼 비중을 둔 평균 환율을 넣어요.
 * 입력칸에 name을 붙이지 않아요 (name이 있으면 index.js가 평단·수량 칸으로 읽어요).
 * @param {{ date, split, rows: Array<{ date, amt, rate?, fxDate? }>, note, warn, busy }} help
 * @param {object} values - 담기·고치기 칸 글자 (평단 × 수량을 합계 옆에 보여주려고)
 */
/**
 * 나눠 산 합계와 평단×수량이 다를 때 한 줄 안내
 *   합계가 더 크면: 중간에 판 적이 있으면 정상 (판 수량만큼 평단×수량이 작아요)
 *   합계가 더 작으면: 빠진 매수 건이 있을 수 있어요
 * 1%(최소 1센트) 넘게 차이 날 때만 보여요 (금액을 반올림해서 넣으면 조금 어긋날 수 있어서 그 안쪽은 "같음"으로 봐요)
 */
function sumHint(total, target) {
    if (!(total > 0) || !(target > 0)) return '';
    const gap = total - target;
    if (Math.abs(gap) <= Math.max(0.01, target * 0.01)) return '';
    return gap > 0
        ? `<p class="hint pf-fxsplit-sum">합계가 평단×수량보다 $${dollars(gap)} 많아요. 중간에 판 적이 있으면 정상이에요 (판 만큼 지금 수량이 줄어서). 아니면 금액을 다시 확인해 주세요.</p>`
        : `<p class="hint pf-fxsplit-sum is-warn">합계가 평단×수량보다 $${dollars(-gap)} 적어요. 빠진 매수 건이 있는지 확인해 주세요 (빠지면 그 날짜 환율이 평균에 안 들어가요).</p>`;
}

function fxHelpHtml(help, values) {
    const range = `min="${FX_FIRST_DATE}" max="${todayText()}"`;
    const busy = help.busy ? 'disabled' : '';
    const note = help.note ? `<p class="hint pf-fxhelp-note${help.warn ? ' is-warn' : ''}" role="status">${escapeHtml(help.note)}</p>` : '';
    if (!help.split) {
        return `
            <div class="pf-fxhelp">
                <div class="pf-fxhelp-row">
                    <label class="field">
                        <span class="field-label">매수일 <span class="field-optional">그날 환율 찾기</span></span>
                        <span class="input-wrap"><input type="date" data-fxh="date" ${range} value="${escapeHtml(help.date)}"></span>
                    </label>
                    <button type="button" class="ghost-btn pf-fxhelp-btn" data-fxh-find data-needs-net ${busy}>${help.busy ? '찾는 중…' : '그날 환율'}</button>
                </div>
                ${note}
                <button type="button" class="text-btn pf-fxhelp-toggle" data-fxh-split>여러 번 나눠 샀어요 ▾</button>
            </div>`;
    }
    const total = help.rows.reduce((s, r) => s + (parseNumber(r.amt) || 0), 0);
    const target = (parseNumber(values.avg) || 0) * (parseNumber(values.qty) || 0);
    const md = (d) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
    const rows = help.rows.map((r, i) => `
        <div class="pf-fxsplit-row">
            <span class="input-wrap"><input type="date" data-fxs-date="${i}" ${range} value="${escapeHtml(r.date)}" aria-label="${i + 1}번째 산 날짜"></span>
            <span class="input-wrap prefix"><span class="prefix-unit">$</span><input data-fxs-amt="${i}" inputmode="decimal" placeholder="산 금액" autocomplete="off" value="${escapeHtml(r.amt)}" aria-label="${i + 1}번째 산 달러 금액"></span>
            <button type="button" class="pf-fxsplit-del" data-fxs-del="${i}" aria-label="${i + 1}번째 줄 지우기" ${help.rows.length > 1 ? '' : 'disabled'}>×</button>
            ${r.rate ? `<span class="pf-fxsplit-rate">${wonPrecise(r.rate)}원${r.fxDate !== r.date ? ` (${md(r.fxDate)} 값)` : ''}</span>` : ''}
        </div>`).join('');
    return `
        <div class="pf-fxhelp is-split">
            <div class="pf-fxhelp-head">
                <b>나눠 산 평균 환율</b>
                <button type="button" class="text-btn" data-fxh-split>닫기 ▴</button>
            </div>
            <p class="hint">산 날짜와 그날 산 달러 금액(매수가 × 수량)을 넣으면, 금액만큼 비중을 둔 평균 환율을 매수 환율 칸에 넣어요.
                <b>산 건만</b> 넣어요 (판 건은 빼요 — 팔아도 남은 주식의 평균 환율은 그대로예요).</p>
            ${rows}
            <div class="pf-fxsplit-foot">
                <span class="pf-fxsplit-tools">
                    <button type="button" class="text-btn" data-fxs-add>+ 줄 추가</button>
                    <button type="button" class="text-btn" data-fxs-paste>글자 붙여넣기</button>
                </span>
                <span>합계 $${dollars(total)}${target > 0 ? ` · 평단×수량 $${dollars(target)}` : ''}</span>
            </div>
            ${sumHint(total, target)}
            <button type="button" class="ghost-btn pf-fxhelp-btn" data-fxs-calc data-needs-net ${busy}>${help.busy ? '찾는 중…' : '평균 환율 넣기'}</button>
            ${note}
        </div>`;
}

/**
 * @param {object} stock - { kind, code, name, ... }
 * @param {{ avg?: string, qty?: string, buyFx?: string }} values - 칸에 넣을 글자
 * @param {{ mode: 'add' | 'edit', fx: number, error?: string, fxPending?: boolean, help?: object }} opt
 *   fxPending: 오늘 환율을 받는 중 (기준 환율이 아직 처음 값이라 숫자 대신 "받는 중")
 *   help: 매수일 환율 찾기 상태 (미국 종목만, index.js의 freshHelp 모양)
 */
/**
 * 미국 종목 가격 칸 + [$ ⇄ ₩] (계산기의 원화로 넣기와 같은 모양)
 * 원화로 넣으면 그 줄의 환율(매수·매도 환율, 비면 기준 환율)로 나눠 진짜 칸(달러)에 넣어요 — index.js.
 * 계산기용 core/money-input.js는 화면을 다시 그리면(morph) 덧붙인 칸이 지워져서, 여기서는 HTML에 직접 그려요.
 * <label>로 감싸면 제목 글자를 눌러도 버튼이 눌려서 <div>로 둬요.
 * @param {object} o
 * @param {string} o.attr - 진짜 칸 속성 ('name="avg"' / 'data-trade="price"')
 * @param {string} o.label - 칸 제목
 * @param {string} o.usdText - 달러 칸 글자
 * @param {string} [o.krwText] - 원화 칸 글자 (없으면 달러 × 환율)
 * @param {boolean} o.krw - 원화로 넣는 중인지
 * @param {string} o.curKey - 통화 기억 키 (avg / buy / sell)
 * @param {number} o.rate - 바꿀 환율
 * @param {string} o.rateName - 환율 이름 ('매수 환율' / '기준 환율' …)
 */
export function usdFieldHtml({ attr, label, usdText = '', krwText, krw, curKey, rate, rateName, placeholder = '' }) {
    const usd = parseNumber(usdText);
    const krwVal = krwText ?? (usd > 0 ? won(usd * rate) : '');
    const rateText = `${rateName} ${wonPrecise(rate)}원`;
    const hint = !(usd > 0) ? '' : krw ? `= $${dollars(usd)} · ${rateText}` : `≈ ${won(usd * rate)}원 · ${rateText}`;
    const plain = label.replace(/<[^>]+>/g, '');
    return `
        <div class="field">
            <span class="field-label">${label}</span>
            <span class="input-wrap prefix pf-cur${krw ? ' is-krw' : ''}"><button type="button" class="cur-toggle" data-pf-cur="${curKey}"
                aria-label="${krw ? '원화로 넣는 중 (누르면 달러로)' : '달러로 넣는 중 (누르면 원화로)'}">${krw ? '₩' : '$'}</button><input
                ${attr} class="pf-usd" inputmode="decimal" placeholder="${placeholder}" autocomplete="off" aria-label="${plain} (달러)" value="${escapeHtml(usdText)}"><input
                class="krw-proxy" data-pf-krw="${curKey}" inputmode="numeric" data-int autocomplete="off" aria-label="${plain} (원화)"
                placeholder="${placeholder ? won(parseNumber(placeholder) * rate) : ''}" value="${escapeHtml(krwVal)}"><span class="unit krw-unit">원</span></span>
            <span class="cur-hint">${hint}</span>
        </div>`;
}

export function formHtml(stock, values, { mode, fx, error = '', fxPending = false, help = null, cur = {} }) {
    const us = stock.kind === 'us';
    // 원화로 넣은 평단은 매수 환율(비면 기준 환율)로 달러로 바꿔요
    const buyFx = parseNumber(values.buyFx);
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
                ${us ? usdFieldHtml({
                    attr: 'name="avg"', label: '평단가', usdText: values.avg ?? '', krwText: values.avgKrw, krw: cur.avg === 'krw', curKey: 'avg',
                    rate: buyFx > 0 ? buyFx : fx, rateName: buyFx > 0 ? '매수 환율' : '기준 환율', placeholder: '180.50',
                }) : field('avg', '평단가', '원', '70,000')}
                ${field('qty', '수량', '주', '10', !us)}
            </div>
            ${us ? field('buyFx', '매수 환율 <span class="field-optional">선택</span>', '원', fxPending ? '' : wonPrecise(fx), false,
                `<span class="hint">비워 두면 기준 환율 ${fxPending ? '(오늘 환율 받는 중…)' : `${wonPrecise(fx)}원`}으로 계산해요 (환차익 0). 넣으면 주가 수익과 환차익을 나눠 보여줘요.</span>`) : ''}
            ${us && help ? fxHelpHtml(help, values) : ''}
            ${error ? `<p class="pf-error" role="alert">${error}</p>` : ''}
            <div class="pf-form-btns">
                ${mode === 'add'
                    ? '<button type="button" class="ghost-btn" data-cancel>취소</button><button type="button" class="save-btn" data-add>담기</button>'
                    : '<button type="button" class="ghost-btn pf-remove" data-remove>빼기</button><button type="button" class="save-btn" data-save>저장</button>'}
            </div>
        </div>`;
}

/* ---------- 요약 ---------- */

/**
 * @param {object} ev - calc.evaluate 결과. total은 assets.js mergeTotals로 주식 외 자산까지 더한 합계일 수 있어요
 *   (stockValue·stockPl·assetValue·assetPl·assetCount가 있으면 주식 / 주식 외로 나눠 보여줘요)
 */
export function summaryHtml(ev, { time, loading, error }) {
    const t = ev.total;
    const status = loading ? '시세 받는 중…'
        : time ? `${clockTime(new Date(time))} 기준` : '';
    const parts = [t.krCount && `국내 ${t.krCount}종목`, t.usCount && `미국 ${t.usCount}종목`, t.assetCount && `주식 외 ${t.assetCount}개`].filter(Boolean).join(' · ');
    const split = t.assetCount && (t.krCount || t.usCount) ? `
                <li class="sub"><span>주식</span><span>${krw(Math.round(t.stockValue))} <small class="tone-${tone(t.stockPl)}">${signedKrw(t.stockPl)}</small></span></li>
                <li class="sub"><span>주식 외 자산</span><span>${krw(Math.round(t.assetValue))} <small class="tone-${tone(t.assetPl)}">${signedKrw(t.assetPl)}</small></span></li>` : '';
    return `
        <section class="card result-card pf-summary is-${tone(t.plKrw)}">
            <p class="result-label">총 평가금액</p>
            <div class="result-amount">${won(t.valueKrw)}<small>원</small></div>
            <span class="rate-pill">${signedKrw(t.plKrw)} (${pct(t.rate)})</span>
            <ul class="rows rows-tight pf-sum-rows">
                <li><span>매입금액</span><span>${krw(t.costKrw)}</span></li>
                <li><span>평가손익</span><span class="tone-${tone(t.plKrw)}">${signedKrw(t.plKrw)}</span></li>${split}
                ${t.usCount ? `<li class="sub"><span>그중 환차익 (미국)</span><span class="tone-${tone(t.fxPl)}">${signedKrw(t.fxPl)}</span></li>` : ''}
                <li><span>오늘 변동</span><span class="tone-${tone(t.todayKrw)}">${signedKrw(t.todayKrw)} (${pct(t.todayRate)})</span></li>
            </ul>
            <p class="st-time">${parts}${status ? ` · ${status}` : ''}${t.noQuote ? ` · 시세 없는 ${t.noQuote}개는 ${t.assetCount ? '매입가로' : '평단으로'} 계산` : ''}${
                error ? ` · <button type="button" class="mk-stale" data-retry data-needs-net>${escapeHtml(error)} ↻</button>` : ''}</p>
            <p class="pf-foot-note">수수료·세금을 빼기 전 금액이에요${t.assetCount ? ' (예금·적금은 이자 세금을 뺀 금액)' : ''}. 미국 종목은 기준 환율로 원화로 바꿔 합쳤어요.</p>
        </section>`;
}

/* ---------- 그래프 ---------- */

const CHART_TABS = [['weight', '비중'], ['pl', '손익']];
const WEIGHT_BY = [['stock', '종목별'], ['market', '국내·미국'], ['sector', '섹터별']];

/** 주식 외 자산을 종류별로 묶기 (예금·적금, 금, 코인, 펀드…) */
function assetGroups(assets) {
    const m = new Map();
    for (const r of assets) m.set(r.group, (m.get(r.group) ?? 0) + r.valueKrw);
    return [...m].map(([label, value]) => ({ label, value }));
}

/**
 * @param {{ tab, by, sectorOf: (h) => { label: string | null }, sectorStatus: string, assets?: Array }} opt
 *   sectorOf: sector.js (섹터를 아직 모르면 label null), sectorStatus: 트레이딩뷰 받기 상태 ('loading' | 'ok' | 'error')
 *   assets: 주식 외 자산 평가 줄 (assets.js evalAsset) — 비중·손익에 함께 넣어요. ev.total은 그걸 더한 합계예요.
 */
export function chartHtml(ev, { tab, by, sectorOf, sectorStatus, assets = [] }) {
    const tabs = (list, cur, attr) => list.map(([k, label]) =>
        `<button type="button" role="tab" aria-selected="${k === cur}" ${attr}="${k}">${label}</button>`).join('');
    let body;
    if (tab === 'pl') {
        const items = [...ev.rows.map(r => ({ label: r.h.name, value: r.plKrw, rate: r.rate })),
            ...assets.map(r => ({ label: r.a.name, value: r.plKrw, rate: r.rate }))].sort((a, b) => b.value - a.value);
        body = barsHtml(items, signedKrw) + `<p class="mk-note">원화 기준 평가손익이에요 (미국 종목은 환차익 포함${assets.length ? ', 예금·적금은 세후 이자' : ''}).</p>`;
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
            parts = slices([...groups.values(), ...assetGroups(assets)]);
            note = unknown
                ? (sectorStatus === 'error'
                    ? `<p class="pf-whatif-msg">${unknown}종목의 섹터를 받지 못했어요 <button type="button" class="mini-btn" data-perf-retry data-needs-net>다시 시도</button></p>`
                    : `<p class="mk-note">${unknown}종목의 섹터를 받는 중…</p>`)
                : '';
            note += '<p class="mk-note">트레이딩뷰 섹터 분류예요 (증권사 앱의 분류와 조금 달라요). ETF는 안에 담긴 종목을 볼 수 없어서 ETF 종류별로 묶었어요. 종목을 펼쳐서 섹터를 직접 바꿀 수 있어요.</p>';
        } else {
            parts = by === 'market'
                ? slices([{ label: '국내 주식', value: t.krValue }, { label: '미국 주식', value: t.usValue }, ...assetGroups(assets)], 8)
                : slices([...ev.rows.map(r => ({ label: r.h.name, value: r.valueKrw })), ...assets.map(r => ({ label: r.a.name, value: r.valueKrw }))]);
        }
        const top = parts[0];
        body = parts.length ? donutHtml(parts, {
            center: top ? `${((top.value / (t.valueKrw || 1)) * 100).toFixed(0)}%` : '—',
            sub: top ? escapeHtml(top.label) : '',
            fmt: shortKrw,
        }) : '';
        const byTabs = assets.length ? WEIGHT_BY.map(([k, label]) => [k, k === 'market' ? '자산 종류' : k === 'stock' ? '하나씩' : label]) : WEIGHT_BY;
        body = `<div class="segmented small pf-by" role="tablist" aria-label="비중 나누기">${tabs(byTabs, by, 'data-by')}</div>${body}${note}`;
    }
    return `
        <section class="card pf-chart">
            <div class="pf-card-head">
                ${foldTitle('chart', '한눈에 보기')}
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
export function listHtml(ev, { rows, sort, openId, fx, etfOf, etfRate, detailBody, sectorOf, addOpen = false }) {
    return `
        <section class="card pf-list">
            <div class="pf-card-head">
                ${foldTitle('list', `보유 종목 <span class="card-title-note">${rows.length}개</span>`)}
                <button type="button" class="mini-btn pf-add-open" data-add-open aria-expanded="${addOpen}">${addOpen ? '담기 닫기' : '+ 담기'}</button>
            </div>
            ${rows.length ? `
            <div class="pf-sort pf-list-sort" role="group" aria-label="정렬">
                ${SORTS.map(([k, label]) => `<button type="button" data-sort="${k}" aria-pressed="${k === sort}">${label}</button>`).join('')}
            </div>
            <ul class="pf-items">${rows.map(r => itemHtml(r, r.h.id === openId, fx, etfOf, etfRate, detailBody, sectorOf)).join('')}</ul>`
            : '<p class="pf-asset-empty">아직 담은 주식이 없어요. [+ 담기]로 국내·미국 종목을 담아요.</p>'}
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
        <li class="pf-item${open ? ' is-open' : ''}" data-id="${escapeHtml(h.id)}">
            <button type="button" class="pf-row" data-toggle="${escapeHtml(h.id)}" aria-expanded="${open}">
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
                <select data-sector="${escapeHtml(h.id)}">
                    ${info.auto ? '' : '<option value="" selected>받는 중…</option>'}
                    ${options.map(o => `<option value="${escapeHtml(o)}" ${o === info.label ? 'selected' : ''}>${escapeHtml(o)}${o === info.auto ? ' (자동)' : ''}</option>`).join('')}
                </select>
            </label>
            <p class="pf-etf-why">${info.manual
                ? `직접 바꿈 (자동: ${escapeHtml(info.auto ?? '받는 중')}) <button type="button" class="mini-btn" data-sector-auto="${escapeHtml(h.id)}">자동으로 되돌리기</button>`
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
                <input type="checkbox" data-etf-tax="${escapeHtml(h.id)}" ${info.taxable ? 'checked' : ''}>
                <span>매매차익 ${etfRate}% 과세 ETF <small>(지금 팔면?에 반영)</small></span>
            </label>
            <p class="pf-etf-why">${info.manual
                ? `직접 바꿈 (${auto}) <button type="button" class="mini-btn" data-etf-auto="${escapeHtml(h.id)}">자동으로 되돌리기</button>`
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
        <p>아래 [종목 담기]에서 국내·미국 종목을 검색해서 평단가와 수량을 넣으면 담겨요.<br>국내와 미국 종목을 한 포트폴리오에 함께 담을 수 있어요.</p>
        <p>펀드·CMA·채권·금·코인·예금·적금은 [주식 외 자산]에 담아요.</p>
        <p class="pf-empty-sub">다른 기기에서 쓰던 포트폴리오는 맨 아래 [백업 · 옮기기]에서 불러와요.</p>
    </section>`;

/** @param {string} text - "삼성전자를 뺐어요" / "애플 매도 기록을 지웠어요" */
export const undoHtml = (text) => `
    <div class="pf-undo" role="status">
        <span>${escapeHtml(text)}</span>
        <button type="button" class="mini-btn" data-undo>되돌리기</button>
    </div>`;
