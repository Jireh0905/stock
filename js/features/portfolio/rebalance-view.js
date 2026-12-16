/**
 * portfolio/rebalance-view.js — "비중 맞추기" 카드 HTML (계산은 rebalance.js, 이벤트는 index.js)
 *
 *   [사고팔기 | 추가 입금만] → 범위 · 추가 입금 → 종목별 지금 % · 목표 % 칸 · 차이 → 목표 합계 · 채우기 버튼
 *   → 결과 (팔기 · 사기 · 그대로, 받는 돈 · 드는 돈 · 남는 돈) → 설정 (허용 범위 · 미국 소수점)
 */
import { wonPrecise } from '../../core/format.js';
import { escapeHtml } from '../../core/stock-search.js';
import { krw, kindTag, shortKrw } from './view.js';
import { foldTitle } from './fold.js';

const minus = '−';
const qtyText = (n) => n.toLocaleString('ko-KR', { maximumFractionDigits: 4 });
const pct1 = (n) => `${(Math.round(n * 10) / 10).toLocaleString('ko-KR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
/** 차이 %p: +6.2%p / −4.0%p / 0.0%p */
export const driftText = (n) => {
    const r = Math.round(n * 10) / 10;
    return `${r > 0 ? '+' : r < 0 ? minus : ''}${Math.abs(r).toFixed(1)}%p`;
};
const tone = (n) => (Math.round(n * 10) > 0 ? 'up' : Math.round(n * 10) < 0 ? 'down' : 'flat');
const row = (label, value, cls = '') => `<li class="${cls}"><span>${label}</span><span>${value}</span></li>`;
/** 목표 칸 글자: 30 → "30", 33.3 → "33.3" */
export const targetText = (n) => (Number.isFinite(n) ? n.toLocaleString('ko-KR', { maximumFractionDigits: 2, useGrouping: false }) : '');
const tagOf = (it) => (it.kind === 'asset'
    ? `<span class="ss-tag is-asset">${escapeHtml(it.ar.group)}</span>`
    : kindTag(it.kind));

/** 그대로 둔 까닭 */
const HOLD_TEXT = {
    tol: '허용 범위 안',
    noquote: '시세를 못 받음',
    over: '목표보다 많음',
    small: '1주가 안 되는 차이',
    same: '이미 목표대로',
};

/**
 * @param {object} base - rebalance.itemsOf 결과
 * @param {object} res - rebalance.rebalance 결과 (ok가 false면 reason)
 * @param {object | null} cost - rebalance.costsOf 결과 (res.ok일 때)
 * @param {{ targets: object, mode: 'trade' | 'cash', cashText: string, rebal: { scope, tolerance, usFrac }, hasAssets: boolean, hasUs: boolean, setOpen: boolean,
 *           famous: Array<{ id, name }> | null, applied: { name } | null }} st
 *   famous: 유명 포트폴리오 목록 ([유명 포트폴리오 비율로] 고르기, 받기 전에는 null) · applied: 방금 유명 포트폴리오 비율로 목표를 바꿨으면 그 이름 (되돌리기 줄)
 *   setOpen: 설정을 펼쳐 두었는지 (index.js가 기억해요). 다시 그리기(morph)는 펼친 <details>를 그대로 두지만,
 *            카드를 접었다 펴거나 종목이 0개 → 1개가 되어 카드가 새로 만들어질 때도 펼친 채로 보이게 HTML에 같이 그려요.
 */
export function rebalanceHtml(base, res, cost, st) {
    const modes = [['trade', '사고팔기'], ['cash', '추가 입금만']]
        .map(([k, label]) => `<button type="button" role="tab" data-rebal-mode="${k}" aria-selected="${k === st.mode}">${label}</button>`).join('');
    const scopes = [['stock', '주식만'], ['all', '주식 + 주식 외 자산']]
        .map(([k, label]) => `<button type="button" role="tab" data-rebal-scope="${k}" aria-selected="${k === st.rebal.scope}">${label}</button>`).join('');
    return `
        <section class="card pf-rebal">
            <div class="pf-card-head">
                ${foldTitle('rebal', '비중 맞추기')}
            </div>
            <p class="pf-sell-lead">종목마다 <b>목표 비율</b>을 정해 두면, 그 비율로 맞추려면 무엇을 얼마나 팔고 사야 하는지 보여줘요.</p>
            <div class="segmented small pf-rebal-tabs" role="tablist" aria-label="맞추는 방식">${modes}</div>
            <p class="pf-rebal-mode-note">${st.mode === 'cash'
        ? '팔지 않고, 새로 넣을 돈만 목표보다 모자란 종목에 나눠요. 팔지 않아서 세금이 생기지 않아요.'
        : '목표보다 많은 종목은 팔고 모자란 종목은 사요. 추가 입금이 있으면 같이 나눠요.'}</p>
            ${st.hasAssets ? `<div class="segmented small pf-rebal-scope" role="tablist" aria-label="범위">${scopes}</div>` : ''}
            <label class="field pf-rebal-cash">
                <span class="field-label">추가 입금 ${st.mode === 'cash' ? '' : '<span class="field-optional">선택</span>'}</span>
                <span class="input-wrap"><input data-rebal-cash inputmode="numeric" data-int autocomplete="off" placeholder="0"
                    value="${escapeHtml(st.cashText)}"><span class="unit">원</span></span>
            </label>
            ${st.applied ? `<div class="pf-rebal-applied" role="status"><span><b>${escapeHtml(st.applied.name)}</b> 비율로 목표를 바꿨어요</span>
                <button type="button" class="mini-btn" data-rebal-undo>이전 목표로 되돌리기</button>
                <button type="button" class="text-btn" data-rebal-applied-close aria-label="안내 닫기">닫기</button></div>` : ''}
            ${listHtml(base, st)}
            ${sumHtml(res.check, st)}
            ${resultHtml(base, res, cost, st)}
            ${settingsHtml(st)}
            <p class="pf-foot-note">어림 계산이에요. 지금 시세(미국은 기준 환율)로 계산해서, 실제로 사고팔 때 가격이 움직이면 조금 달라져요.
                ${st.rebal.scope === 'all' && base.fixed.length ? '예금·적금은 만기 전에 뺄 수 없어서 넣지 않았어요. ' : ''}${!st.hasAssets || st.rebal.scope === 'stock' ? '' : '주식 외 자산은 몇 주가 아니라 금액으로 보여줘요. '}
                팔 때 수수료·세금은 [지금 팔면?]의 수수료·세율 설정을 써요.</p>
        </section>`;
}

/** 종목별: 이름 · 지금 % · 목표 % 칸 · 차이 */
function listHtml(base, st) {
    if (!base.items.length) return '<p class="mk-msg">맞출 종목이 없어요</p>';
    return `
        <ul class="pf-rebal-list">
            <li class="pf-rebal-head" aria-hidden="true"><span>종목</span><span>지금</span><span>목표</span><span>차이</span></li>
            ${base.items.map(it => {
        const t = st.targets[it.key];
        const has = Number.isFinite(t);
        const d = has ? it.curPct - t : 0;
        return `
            <li>
                <span class="pf-rebal-name">${tagOf(it)}<span>${escapeHtml(it.name)}</span></span>
                ${it.pick
            ? `<span class="pf-rebal-now pf-rebal-picked"><span class="pf-rebal-pick">후보</span><button type="button" class="text-btn pf-rebal-unpick" data-rebal-unpick="${escapeHtml(it.key)}" aria-label="${escapeHtml(it.name)} 후보 빼기">빼기</button></span>`
            : `<span class="pf-rebal-now">${pct1(it.curPct)}</span>`}
                <span class="input-wrap pf-rebal-target"><input data-target="${escapeHtml(it.key)}" inputmode="decimal" autocomplete="off"
                    placeholder="−" value="${targetText(t)}" aria-label="${escapeHtml(it.name)} 목표 비율"><span class="unit">%</span></span>
                <span class="pf-rebal-drift tone-${has ? tone(d) : 'flat'}">${has ? driftText(d) : ''}</span>
            </li>`;
    }).join('')}
        </ul>`;
}

/** 목표 합계 줄 + 채우기 버튼 (+ 유명 포트폴리오 비율로 채우기: famous/compare.js targetsFrom — 같이 가진 종목끼리만 / 상위 10종목 따라가기) */
function sumHtml(check, st) {
    const left = Math.round((100 - check.sum) * 100) / 100;
    const msg = check.ok
        ? `<b class="pf-rebal-ok">목표 합계 100% ✓</b>`
        : check.missing.length
            ? `목표를 넣지 않은 종목이 ${check.missing.length}개 있어요 (지금 합계 ${wonPrecise(check.sum)}%)`
            : `목표 합계 ${wonPrecise(check.sum)}% — ${left > 0 ? `${wonPrecise(left)}%p 더 정해 주세요` : `${wonPrecise(-left)}%p 줄여 주세요`}`;
    return `
        <div class="pf-rebal-sum">
            <p class="${check.ok ? '' : 'pf-rebal-warn'}">${msg}</p>
            <div class="pf-rebal-btns">
                <button type="button" class="mini-btn" data-rebal-fill="now">지금 비중으로 채우기</button>
                <button type="button" class="mini-btn" data-rebal-fill="equal">똑같이 나누기</button>
                <button type="button" class="mini-btn" data-rebal-fill="clear">목표 지우기</button>
                ${st.famous?.length ? `<select class="mini-btn pf-rebal-famous" data-rebal-famous aria-label="유명 포트폴리오 비율로 채우기">
                    <option value="">유명 포트폴리오 비율로…</option>
                    <optgroup label="같이 가진 종목끼리만">${st.famous.map(f => `<option value="${escapeHtml(f.id)}|common">${escapeHtml(f.name)}</option>`).join('')}</optgroup>
                    <optgroup label="상위 10종목 따라가기 (새 종목 사기)">${st.famous.map(f => `<option value="${escapeHtml(f.id)}|follow">${escapeHtml(f.name)}</option>`).join('')}</optgroup>
                </select>` : ''}
            </div>
        </div>`;
}

function resultHtml(base, res, cost, st) {
    const noQuote = base.items.filter(it => it.noQuote).length;
    const warn = noQuote ? `<p class="pf-rebal-warn">시세를 못 받은 종목이 ${noQuote}개 있어요. 그 종목은 평단으로 계산하고 사고팔지 않아요 (어림).</p>` : '';
    if (!res.ok) {
        const msg = res.reason === 'cash' ? '추가 입금액을 넣어 주세요'
            : res.reason === 'empty' ? '' : '목표 합계가 100%가 되면 계산해요';
        return msg ? `${warn}<p class="mk-msg">${msg}</p>` : warn;
    }
    const sells = res.lines.filter(l => l.amount < 0);
    const buys = res.lines.filter(l => l.amount > 0);
    const holds = res.lines.filter(l => l.amount === 0);
    const net = cost.net;
    return `
        <div class="pf-rebal-result">
            ${warn}
            ${!sells.length && !buys.length ? `<p class="mk-msg">${noTradeText(res)}</p>` : ''}
            ${sells.length ? `<h3 class="pf-rebal-h">팔기 <small>${sells.length}개</small></h3><ul class="pf-rebal-trades">${sells.map(lineHtml).join('')}</ul>` : ''}
            ${buys.length ? `<h3 class="pf-rebal-h">사기 <small>${buys.length}개</small></h3><ul class="pf-rebal-trades">${buys.map(lineHtml).join('')}</ul>` : ''}
            ${holds.length ? `<p class="pf-rebal-holds">그대로: ${holds.map(l => `${escapeHtml(l.name)} <small>(${HOLD_TEXT[l.hold] ?? '그대로'})</small>`).join(', ')}</p>` : ''}
            ${sells.length || buys.length ? `
            <ul class="rows rows-tight pf-sell-rows">
                ${res.cash ? row('추가 입금', krw(res.cash)) : ''}
                ${sells.length ? row('팔아서 받는 돈 <small>(수수료·세금 뺀 뒤)</small>', krw(cost.receive)) : ''}
                ${cost.sellCost ? row('그중 팔 때 수수료·세금', `${minus}${krw(cost.sellCost)}`, 'sub') : ''}
                ${cost.sell?.us ? row('그중 해외 양도세 <small>(이번 매도로 늘어나는 몫)</small>', `${minus}${krw(cost.sell.usTax)}`, 'sub') : ''}
                ${buys.length ? row('사는 데 드는 돈 <small>(수수료 포함)</small>', krw(cost.pay)) : ''}
                ${row(net >= 0 ? '남는 돈' : '모자란 돈', krw(Math.abs(net)), `divider pf-strong ${net < 0 ? 'tone-row-down' : ''}`)}
            </ul>` : ''}
            ${res.mode === 'cash' && res.need > 0 ? `<p class="pf-sell-lost">팔지 않고 모든 종목을 목표에 맞추려면 <b>${shortKrw(res.need)}</b>을 더 넣어야 해요.</p>` : ''}
            ${res.mode === 'cash' && res.zeroStuck ? `<p class="pf-sell-lost">목표가 0%인 종목 ${res.zeroStuck}개는 팔아야만 맞출 수 있어요 ([사고팔기]에서 봐요).</p>` : ''}
            ${net < 0 && res.mode === 'trade' ? '<p class="pf-sell-lost">모자란 돈은 수수료·세금이나 반올림 때문이에요. 추가 입금을 넣거나 사는 수량을 조금 줄여요.</p>' : ''}
        </div>`;
}

/**
 * 사고팔 것이 없을 때 까닭 (모두 허용 범위 안 / 차이가 1주가 안 됨 / 추가 입금이 1주 값보다 작음)
 * [추가 입금만]은 허용 범위를 쓰지 않아서 "허용 범위 안"이라고 하면 틀려요.
 */
function noTradeText(res) {
    if (res.mode === 'cash') {
        const short = res.lines.filter(l => l.hold === 'small' && l.kind !== 'asset' && l.unit > 0);
        if (!short.length) return '추가 입금으로 살 종목이 없어요 (시세를 못 받았거나 모두 목표보다 많아요)';
        const cheap = Math.min(...short.map(l => l.unit));
        return `추가 입금 ${krw(res.cash)}으로는 목표보다 모자란 종목을 1주도 살 수 없어요 (가장 싼 1주 약 ${krw(Math.round(cheap))}). 입금액을 늘려 보세요.`;
    }
    if (res.lines.every(l => l.hold === 'tol' || l.hold === 'same')) return '지금 그대로 두면 돼요 (모두 허용 범위 안이에요)';
    return '지금 그대로 두면 돼요 (목표와 차이가 1주가 안 되거나 허용 범위 안이에요)';
}

/** 팔기·사기 한 줄: 이름 · 몇 주 · 금액 · 지금 % → 맞춘 뒤 % */
function lineHtml(l) {
    const sell = l.amount < 0;
    const what = l.kind === 'asset'
        ? `${krw(Math.abs(l.amount))} ${sell ? '빼기' : '더 넣기'}`
        : `${qtyText(Math.abs(l.qty))}주 ${sell ? '팔기' : '사기'}${sell && Math.abs(l.qty) >= l.own - 1e-9 ? ' (전량)' : ''}`;
    return `
        <li>
            <div class="pf-rebal-line">
                <span class="pf-rebal-name">${tagOf(l)}<b>${escapeHtml(l.name)}</b>${l.pick ? '<span class="pf-rebal-pick">새로</span>' : ''}</span>
                <span class="pf-rebal-what tone-${sell ? 'down' : 'up'}">${what}</span>
            </div>
            <div class="pf-rebal-sub">
                <span>${l.kind === 'asset' ? '' : `약 ${krw(Math.abs(l.amount))}`}</span>
                <span>${pct1(l.curPct)} → ${pct1(l.afterPct)} <small>(목표 ${targetText(l.target)}%)</small></span>
            </div>
        </li>`;
}

function settingsHtml(st) {
    return `
        <details class="settings pf-sell-settings pf-rebal-settings" ${st.setOpen ? 'open' : ''}>
            <summary>비중 맞추기 설정</summary>
            <div class="settings-body grid-2">
                <label class="field">
                    <span class="field-label">허용 범위</span>
                    <span class="input-wrap"><input data-rebal-tol inputmode="decimal" autocomplete="off"
                        value="${targetText(st.rebal.tolerance)}"><span class="unit">%p</span></span>
                    <span class="hint">목표와 차이가 이 안이면 사고팔지 않아요 ([사고팔기]만)</span>
                </label>
                ${st.hasUs ? `
                <label class="pf-etf-check pf-rebal-frac">
                    <input type="checkbox" data-rebal-frac ${st.rebal.usFrac ? 'checked' : ''}>
                    <span>미국 종목 소수점으로 사기·팔기</span>
                </label>` : ''}
            </div>
        </details>`;
}
