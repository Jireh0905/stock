/**
 * paste-view.js — "캡처 글자로 담기" 칸 HTML (종목 담기 카드 안)
 *
 * 닫혀 있으면 버튼 한 줄, 열면: 기기별 글자 복사 방법 → 붙여넣기 칸 → [읽기] → 미리 보기(종목마다 체크·수량·평단·상태) → [N종목 담기]
 * 상태와 계산은 index.js가 들고, 여기는 그리기만 해요.
 */
import { escapeHtml } from '../../core/stock-search.js';
import { parseNumber, wonPrecise } from '../../core/format.js';
import { kindTag } from './view.js';

const qtyText = (n) => n.toLocaleString('ko-KR', { maximumFractionDigits: 6 });
const priceOf = (kind, n) => (kind === 'us' ? `$${n.toLocaleString('ko-KR', { maximumFractionDigits: 2 })}` : `${wonPrecise(Math.round(n))}원`);

const GUIDE = `
    <ol class="pf-paste-guide">
        <li><b>휴대폰(안드로이드)</b> 캡처를 구글 포토에서 열기 → <b>렌즈</b> → <b>텍스트</b> → 모두 선택 → 복사</li>
        <li><b>아이폰</b> 캡처를 사진 앱에서 열기 → 오른쪽 아래 <b>글자 인식</b> 버튼 → 모두 선택 → 복사</li>
        <li><b>PC(윈도우 11)</b> <kbd>Win</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>로 캡처 → 알림을 눌러 캡처 도구 열기 → <b>텍스트 작업</b> → <b>모든 텍스트 복사</b></li>
    </ol>
    <p class="hint">토스 "내 투자" 화면처럼 이름 · 수량(N주) · 평가금액 · 손익(%)이 보이는 화면이면 돼요. 미국 종목은 <b>달러로 보기</b> 화면이 정확해요.
        여러 장이면 이어서 붙여 넣어도 돼요 (겹친 종목은 하나만). 붙인 글자는 이 기기 밖으로 보내지 않아요.</p>`;

/**
 * @param {{ open, text, rows, note, target }} paste - index.js의 상태
 * @param {{ checkedCount: number }} opt
 */
export function pasteHtml(paste, { checkedCount }) {
    if (!paste.open) {
        return `<button type="button" class="text-btn pf-paste-open" data-paste-open>캡처 글자로 여러 종목 한 번에 담기 ▾</button>`;
    }
    const rows = paste.rows.map(rowHtml).join('');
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
            ${rows ? `<div class="pf-paste-rows">${rows}</div>
                <button type="button" class="save-btn pf-paste-apply" data-paste-apply ${checkedCount ? '' : 'disabled'}>${checkedCount ? `고른 ${checkedCount}종목 담기` : '담을 종목을 골라 주세요'}</button>
                <p class="hint">새 종목은 담고, 이미 담긴 종목은 [바꾸기]를 고른 것만 수량·평단을 바꿔요 (매매 기록에 남아요). 미국 종목 매수 환율은 비워 두니 나중에 고치기에서 [그날 환율]로 넣으세요.</p>` : ''}
        </div>`;
}

function rowHtml(r) {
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
                <label class="field">
                    <span class="field-label">평단가</span>
                    <span class="input-wrap${us ? ' prefix' : ''}">${us ? '<span class="prefix-unit">$</span>' : ''}<input data-paste-avg="${r.id}" inputmode="decimal" autocomplete="off" placeholder="0" value="${escapeHtml(r.avgText)}">${us ? '' : '<span class="unit">원</span>'}</span>
                </label>
            </div>
            ${us && avgVal > 0 && r.krwAvg ? `<p class="hint">원화 평단 ${wonPrecise(Math.round(r.krwAvg))}원 ÷ 기준 환율</p>` : ''}
            ${status}
            ${warns}${tip}
        </div>`;
}

const normalizeSoft = (s) => s.replace(/\s+/g, '').toLowerCase();
