/**
 * paste-view.js — "캡처 글자로 담기" 칸 HTML (종목 담기 카드 안)
 *
 * 닫혀 있으면 버튼 한 줄, 열면: 기기별 글자 복사 방법 → 붙여넣기 칸 → [읽기] → 미리 보기 → [N종목 담기]
 *   보유 화면: 매수일 칸 + 종목마다 체크·수량·평단·상태 + "내 기타 투자"(수량 없음)는 주식 외 자산 줄(종류·이름·평가금액·원금)
 *   거래 내역: 종목마다 계산 결과(→ N주 · 평단) + 건별 목록(날짜·매수/매도·수량·금액, 건마다 체크)
 * 상태와 계산은 index.js가 들고, 여기는 그리기만 해요.
 */
import { escapeHtml } from '../../core/stock-search.js';
import { parseNumber, wonPrecise, won } from '../../core/format.js';
import { fxDateLabel } from '../../core/fx-history.js';
import { kindTag, usdFieldHtml } from './view.js';
import { VALUE_KINDS } from './assets.js';

const qtyText = (n) => n.toLocaleString('ko-KR', { maximumFractionDigits: 6 });
const priceOf = (kind, n) => (kind === 'us' ? `$${n.toLocaleString('ko-KR', { maximumFractionDigits: 2 })}` : `${wonPrecise(Math.round(n))}원`);

const GUIDE = `
    <ol class="pf-paste-guide">
        <li><b>휴대폰(안드로이드)</b> 캡처를 구글 포토에서 열기 → <b>렌즈</b> → <b>텍스트</b> → 모두 선택 → 복사</li>
        <li><b>아이폰</b> 캡처를 사진 앱에서 열기 → 오른쪽 아래 <b>글자 인식</b> 버튼 → 모두 선택 → 복사</li>
        <li><b>PC(윈도우 11)</b> <kbd>Win</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>로 캡처 → 알림을 눌러 캡처 도구 열기 → <b>텍스트 작업</b> → <b>모든 텍스트 복사</b></li>
    </ol>
    <p class="hint"><b>보유 화면</b>: 토스 "내 투자"처럼 이름 · 수량(N주) · 평가금액 · 손익(%)이 보이는 화면. 미국 종목은 <b>달러로 보기</b> 화면이 정확해요.<br>
        <b>거래 내역</b>: 날짜 · 매수/매도 · 수량 · 금액이 보이는 화면이면 건마다 읽어서 수량·평단을 계산하고 실제 날짜로 매매 기록에 남겨요.<br>
        <b>내 기타 투자</b>: 토스 "내 기타 투자"처럼 수량 없이 이름 · 평가금액 · 손익(%)인 펀드·CMA는 <b>주식 외 자산</b>으로 담겨요 (원금 = 평가금액 − 손익).<br>
        여러 장이면 이어서 붙여 넣어도 돼요 (겹친 종목은 하나만, 똑같은 거래는 하나만 체크해 둬요). 붙인 글자는 이 기기 밖으로 보내지 않아요.</p>`;

/**
 * @param {{ open, text, rows, note, target, mode, date }} paste - index.js의 상태 (mode: 'hold' 보유 화면 | 'trade' 거래 내역)
 *   보유 화면을 과거 매수일로 담을 때 paste.fx = { date, rate, fxDate, busy, error } (그날 환율, 새로 담는 미국 종목이 있을 때)
 * @param {{ checkedCount: number, today: string, fx: number, krw: boolean }} opt
 *   fx: 기준 환율 · krw: 미국 평단을 원화로 넣는 중 ([$ ⇄ ₩], 담기·고치기 칸처럼 이 창에서 기억)
 */
export function pasteHtml(paste, { checkedCount, today, fx = 0, krw = false }) {
    if (!paste.open) {
        return `<button type="button" class="text-btn pf-paste-open" data-paste-open>캡처 글자로 여러 종목 한 번에 담기 ▾</button>`;
    }
    const trade = paste.mode === 'trade';
    const rows = paste.rows.map(r => (r.kind === 'trade' ? tradeRowHtml(r) : r.kind === 'other' ? otherRowHtml(r) : rowHtml(r, fx, krw))).join('');
    const hasOther = paste.rows.some(r => r.kind === 'other');
    // 매수일: 보유 화면(종목이 있을 때)은 늘, 거래 내역은 날짜를 못 읽은 건이 있을 때만
    const needDate = paste.rows.length && (trade ? paste.rows.some(r => r.recs?.some(x => !x.date)) : paste.rows.some(r => r.kind !== 'other'));
    const dateBox = needDate ? `
        <label class="field pf-paste-date">
            <span class="field-label">${trade ? '날짜를 못 읽은 건의 날짜' : '매수일'}</span>
            <input type="date" data-paste-date value="${escapeHtml(paste.date)}" max="${today}" aria-label="${trade ? '날짜를 못 읽은 건의 날짜' : '매수일'}">
            <span class="hint">${trade ? '그 건들은 이 날짜로 기록해요.' : '매매 기록에 이 날짜로 매수가 남아요 (기본 오늘).'}${trade ? '' : pasteFxText(paste.fx)}</span>
        </label>` : '';
    const applyText = checkedCount ? (trade ? `고른 ${checkedCount}종목 기록 담기` : `고른 ${checkedCount}${hasOther ? '개' : '종목'} 담기`) : '담을 종목을 골라 주세요';
    const foot = trade
        ? '건마다 실제 날짜로 매매 기록에 남고, 매도는 실현 손익도 계산해요. 이미 담긴 종목은 [기록 더하기](매매 기록에 없는 건만 지금 보유에 이어서) · [바꾸기](이 내역만으로 다시 계산) · [건너뛰기]. 미국 종목은 건마다 그날 유럽중앙은행 기준 환율을 매수 환율로 넣어요.'
        : '새 종목은 담고, 이미 담긴 종목은 [바꾸기]를 고른 것만 수량·평단을 바꿔요 (매매 기록에 남아요). 미국 종목은 매수일을 과거로 고르면 그날 유럽중앙은행 기준 환율을 매수 환율로 넣고, 오늘이면 비워 둬요 (나중에 고치기에서 넣을 수 있어요).'
            + (hasOther ? ' "내 기타 투자"는 주식 외 자산(평가금액·원금)으로 담고, 같은 이름이 있으면 평가금액만 오늘 값으로 바꿔요.' : '');
    const note = paste.note ? `<p class="hint pf-paste-note${paste.warn ? ' is-warn' : ''}" role="status">${escapeHtml(paste.note)}</p>` : '';
    return `
        <div class="pf-paste">
            <div class="pf-fxhelp-head">
                <b>캡처 글자로 담기</b>
                <button type="button" class="text-btn" data-paste-close>닫기 ▴</button>
            </div>
            ${paste.rows.length ? '' : GUIDE}
            <textarea class="pf-paste-text" data-paste-text rows="${paste.rows.length ? 3 : 6}" spellcheck="false" autocomplete="off"
                placeholder="여기에 캡처에서 복사한 글자를 붙여 넣으세요" aria-label="캡처에서 복사한 글자">${escapeHtml(paste.text)}</textarea>
            <div class="pf-paste-btns">
                <button type="button" class="ghost-btn" data-paste-clear>지우기</button>
                <button type="button" class="ghost-btn pf-paste-read" data-paste-read>읽기</button>
            </div>
            ${note}
            ${dateBox}
            ${rows ? `<div class="pf-paste-rows">${rows}</div>
                <button type="button" class="save-btn pf-paste-apply" data-paste-apply ${checkedCount ? '' : 'disabled'}>${applyText}</button>
                <p class="hint">${foot}</p>` : ''}
        </div>`;
}

/** 매수일 칸 아래: 그날 환율 안내 */
function pasteFxText(p) {
    if (!p) return '';
    if (p.busy) return ' 미국 종목: 그날 환율을 받는 중…';
    if (p.error) return ' <b class="is-warn">그날 환율을 받지 못했어요. 지금 담으면 매수 환율은 비워 둬요.</b>';
    return ` 미국 종목 매수 환율: ${escapeHtml(fxDateLabel(p.fxDate))} ${wonPrecise(p.rate)}원 (유럽중앙은행 기준).`;
}

function rowHtml(r, baseFx, krw) {
    const own = parseNumber(r.buyFx);   // 과거 매수일의 환율 (index.js usePasteFx)
    const fx = own > 0 ? own : baseFx;
    const rateName = own > 0 ? '산 날 환율' : '기준 환율';
    const s = r.stock;
    const us = s ? s.kind === 'us' : r.parsed?.cur === 'usd';   // 못 찾은 종목은 캡처 금액의 통화로
    const off = !s || r.act === 'same';
    const name = s
        ? `${kindTag(s.kind)}<b>${escapeHtml(s.name)}</b><span class="st-code">${escapeHtml(s.code)}</span>`
        : `<b>${escapeHtml(r.raw)}</b>`;
    const raw = s && normalizeSoft(s.name) !== normalizeSoft(r.raw) ? `<span class="pf-paste-raw">캡처: ${escapeHtml(r.raw)}</span>` : '';
    const ex = r.existing;
    let status = '';
    if (!s) {
        status = `<div class="pf-paste-act"><span class="is-warn">종목 목록에서 못 찾았어요</span>
            <button type="button" class="mini-btn" data-paste-find="${r.id}">${r.id === r.target ? '위 검색 칸에서 고르세요' : '종목 고르기'}</button></div>`;
    } else if (r.act === 'same') {
        status = `<div class="pf-paste-act"><span>이미 같은 값으로 담겨 있어요</span></div>`;
    } else if (ex) {
        status = `
            <div class="pf-paste-act">
                <span>이미 담겨 있어요 · 지금 ${qtyText(ex.qty)}주 · 평단 ${priceOf(s.kind, ex.avg)}</span>
                <span class="segmented small" role="group" aria-label="이미 담긴 종목">
                    <button type="button" data-paste-act="${r.id}:skip" aria-selected="${r.act === 'skip'}">건너뛰기</button>
                    <button type="button" data-paste-act="${r.id}:replace" aria-selected="${r.act === 'replace'}">바꾸기</button>
                </span>
            </div>`;
    } else {
        status = `<div class="pf-paste-act"><span class="pf-paste-new">새로 담기</span></div>`;
    }
    const warns = r.warns.map(w => `<p class="hint is-warn">${escapeHtml(w)}</p>`).join('');
    const tip = r.tips.map(w => `<p class="hint">${escapeHtml(w)}</p>`).join('');
    const avgVal = parseNumber(r.avgText);
    return `
        <div class="pf-paste-row${r.checked ? '' : ' is-off'}" data-paste-row="${r.id}">
            <label class="pf-paste-head">
                <input type="checkbox" data-paste-check="${r.id}" ${r.checked ? 'checked' : ''} ${off ? 'disabled' : ''} aria-label="${escapeHtml(s?.name ?? r.raw)} 담기">
                <span class="pf-paste-name">${name}</span>
            </label>
            ${raw}
            <div class="grid-2 pf-paste-fields">
                <label class="field">
                    <span class="field-label">수량</span>
                    <span class="input-wrap"><input data-paste-qty="${r.id}" inputmode="decimal" autocomplete="off" placeholder="0" value="${escapeHtml(r.qtyText)}"><span class="unit">주</span></span>
                </label>
                ${us ? usdFieldHtml({
                    attr: `data-paste-avg="${r.id}"`, label: '평단가', usdText: r.avgText, krwText: r.avgTextKrw, krw, curKey: 'paste',
                    rate: fx, rateName, placeholder: '0',
                }) : `
                <label class="field">
                    <span class="field-label">평단가</span>
                    <span class="input-wrap"><input data-paste-avg="${r.id}" inputmode="decimal" autocomplete="off" placeholder="0" value="${escapeHtml(r.avgText)}"><span class="unit">원</span></span>
                </label>`}
            </div>
            ${us && avgVal > 0 && r.krwAvg ? `<p class="hint">원화 평단 ${wonPrecise(Math.round(r.krwAvg))}원 ÷ ${rateName}</p>` : ''}
            ${status}
            ${warns}${tip}
        </div>`;
}

const normalizeSoft = (s) => s.replace(/\s+/g, '').toLowerCase();

/**
 * "내 기타 투자" 줄 → 주식 외 자산 (평가금액형)
 * r: { id, kind: 'other', raw, name, akind, cur, valueText, costText, ok, existing, act: 'add'|'replace'|'skip'|'same', checked }
 */
function otherRowHtml(r) {
    const usd = r.cur === 'usd';
    const money = (attr, label, text) => `
        <label class="field">
            <span class="field-label">${label}</span>
            <span class="input-wrap${usd ? ' prefix' : ''}">${usd ? '<span class="prefix-unit">$</span>' : ''}<input ${attr}="${r.id}" inputmode="decimal" autocomplete="off" placeholder="0" value="${escapeHtml(text)}">${usd ? '' : '<span class="unit">원</span>'}</span>
        </label>`;
    const ex = r.existing;
    const exMoney = (n) => (ex?.cur === 'usd' ? `$${n.toLocaleString('ko-KR', { maximumFractionDigits: 2 })}` : `${won(n)}원`);
    const status = r.act === 'same'
        ? '<div class="pf-paste-act"><span>이미 같은 값으로 담겨 있어요</span></div>'
        : ex
            ? `<div class="pf-paste-act"><span>이미 담겨 있어요 · 지금 평가 ${exMoney(ex.value)} · 체크하면 오늘 값으로 바꿔요</span></div>`
            : '<div class="pf-paste-act"><span class="pf-paste-new">주식 외 자산으로 새로 담기</span></div>';
    return `
        <div class="pf-paste-row pf-paste-other${r.checked ? '' : ' is-off'}" data-paste-row="${r.id}">
            <label class="pf-paste-head">
                <input type="checkbox" data-paste-check="${r.id}" ${r.checked ? 'checked' : ''} ${r.act === 'same' ? 'disabled' : ''} aria-label="${escapeHtml(r.raw)} 주식 외 자산으로 담기">
                <span class="pf-paste-name"><span class="ss-tag is-asset">주식 외</span><b>${escapeHtml(r.raw)}</b></span>
            </label>
            <div class="grid-2 pf-paste-fields">
                <label class="field">
                    <span class="field-label">종류</span>
                    <span class="input-wrap pf-af-select"><select data-paste-okind="${r.id}">${VALUE_KINDS.map(([k, t]) => `<option value="${k}"${k === r.akind ? ' selected' : ''}>${t}</option>`).join('')}</select></span>
                </label>
                <label class="field">
                    <span class="field-label">이름</span>
                    <span class="input-wrap"><input data-paste-oname="${r.id}" autocomplete="off" value="${escapeHtml(r.name)}"></span>
                </label>
            </div>
            <div class="grid-2 pf-paste-fields">
                ${money('data-paste-oval', '평가금액', r.valueText)}
                ${money('data-paste-ocost', '원금', r.costText)}
            </div>
            ${r.ok ? '' : '<p class="hint is-warn">손익을 읽지 못했거나 %와 맞지 않아요. 원금을 확인해 주세요.</p>'}
            ${status}
        </div>`;
}

/** 금액: 캡처 통화 그대로 */
const amtOf = (cur, n) => (cur === 'usd' ? `$${n.toLocaleString('ko-KR', { maximumFractionDigits: 2 })}` : `${won(n)}원`);

/** 거래 내역 줄: 종목 · 계산 결과 · 건별 목록 · 상태 */
function tradeRowHtml(r) {
    const s = r.stock;
    const name = s
        ? `${kindTag(s.kind)}<b>${escapeHtml(s.name)}</b><span class="st-code">${escapeHtml(s.code)}</span>`
        : `<b>${escapeHtml(r.raw || '종목 이름 없음')}</b>`;
    const raw = s && r.raw && normalizeSoft(s.name) !== normalizeSoft(r.raw) ? `<span class="pf-paste-raw">캡처: ${escapeHtml(r.raw)}</span>` : '';
    const ex = r.existing;
    const merge = r.act === 'merge';
    const used = r.recs.filter(x => x.on && !(merge && x.dup));
    const buys = used.filter(x => x.side === 'buy').length;
    const sells = used.length - buys;
    const kind = s?.kind ?? 'kr';
    const res = r.result;
    let sum = '';
    if (r.act === 'skip') sum = '건너뛰어요';
    else if (!used.length) sum = '담을 건이 없어요';
    else {
        const count = [buys ? `매수 ${buys}건` : '', sells ? `매도 ${sells}건` : ''].filter(Boolean).join(' · ');
        const to = res.qty > 0 ? `${qtyText(res.qty)}주 · 평단 ${priceOf(kind, res.avg)}` : '모두 팔아서 0주 (매매 기록만 남아요)';
        sum = `${count} → ${merge && ex ? `지금 ${qtyText(ex.qty)}주에서 ` : ''}${to}`;
    }
    const list = r.recs.map(x => {
        const off = !x.on || (merge && x.dup);
        return `
            <li class="${off ? 'is-off' : ''}">
                <label>
                    <input type="checkbox" data-paste-rec="${r.id}:${x.id}" ${x.on ? 'checked' : ''} ${merge && x.dup ? 'disabled' : ''} aria-label="${escapeHtml(x.date || '날짜 없음')} ${x.side === 'sell' ? '매도' : '매수'} ${qtyText(x.qty)}주">
                    <span class="pf-rec-date">${escapeHtml(x.date || '날짜 없음')}</span>
                    <span class="pf-rec-side ${x.side}">${x.side === 'sell' ? '매도' : '매수'}${x.sideKnown ? '' : '?'}</span>
                    <span class="pf-rec-qty">${qtyText(x.qty)}주</span>
                    <span class="pf-rec-amt">${amtOf(x.cur, x.amt)}</span>
                </label>
                <small>1주 ${priceOf(kind, x.unit)}${x.dup ? ' · 매매 기록에 이미 있어요' : ''}${x.overlap && !x.dup ? ' · 위와 똑같은 건 (캡처가 겹쳤으면 그대로, 진짜 두 번 거래했으면 체크)' : ''}</small>
            </li>`;
    }).join('');
    let status = '';
    if (!s) {
        status = `<div class="pf-paste-act"><span class="is-warn">${r.raw ? '종목 목록에서 못 찾았어요' : '캡처에 종목 이름이 없어요'}</span>
            <button type="button" class="mini-btn" data-paste-find="${r.id}">${r.id === r.target ? '위 검색 칸에서 고르세요' : '종목 고르기'}</button></div>`;
    } else if (ex) {
        status = `
            <div class="pf-paste-act">
                <span>이미 담겨 있어요 · 지금 ${qtyText(ex.qty)}주 · 평단 ${priceOf(s.kind, ex.avg)}</span>
                <span class="segmented small pf-paste-act3" role="group" aria-label="이미 담긴 종목">
                    <button type="button" data-paste-act="${r.id}:skip" aria-selected="${r.act === 'skip'}">건너뛰기</button>
                    <button type="button" data-paste-act="${r.id}:merge" aria-selected="${r.act === 'merge'}">기록 더하기</button>
                    <button type="button" data-paste-act="${r.id}:replace" aria-selected="${r.act === 'replace'}">바꾸기</button>
                </span>
            </div>`;
    } else {
        status = `<div class="pf-paste-act"><span class="pf-paste-new">새로 담기</span></div>`;
    }
    const warns = r.warns.map(w => `<p class="hint is-warn">${escapeHtml(w)}</p>`).join('');
    const tip = r.tips.map(w => `<p class="hint">${escapeHtml(w)}</p>`).join('');
    return `
        <div class="pf-paste-row${r.checked ? '' : ' is-off'}" data-paste-row="${r.id}">
            <label class="pf-paste-head">
                <input type="checkbox" data-paste-check="${r.id}" ${r.checked ? 'checked' : ''} ${!s ? 'disabled' : ''} aria-label="${escapeHtml(s?.name ?? r.raw)} 기록 담기">
                <span class="pf-paste-name">${name}</span>
            </label>
            ${raw}
            <p class="pf-paste-sum">${escapeHtml(sum)}</p>
            <ul class="pf-paste-recs">${list}</ul>
            ${status}
            ${warns}${tip}
        </div>`;
}
