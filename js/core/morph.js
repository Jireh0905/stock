/**
 * morph.js — 바뀐 글자·속성만 고쳐 쓰는 다시 그리기
 *
 * 왜 필요한가요?
 *   시장 지표는 1분마다 값을 새로 받아 카드를 다시 그려요. innerHTML로 통째로 바꾸면
 *   카드 안에 펼쳐 둔 차트(트레이딩뷰 위젯 iframe)도 새로 만들어져서 매번 다시 로딩되고 깜빡여요.
 *   그래서 새 HTML과 지금 화면을 나란히 비교해서, 다른 글자·속성만 고치고 요소는 그대로 둬요.
 *   MFC로 치면 컨트롤을 지웠다 다시 만드는 대신 SetWindowText로 글자만 바꾸는 것과 같아요.
 *
 * data-keep="이름"이 붙은 요소는 안쪽을 비교하지 않고 그대로 둬요 (펼친 차트 자리처럼 따로 관리하는 곳).
 * 펼치기(<details>)의 open은 사용자가 정한 화면 상태라서 새 HTML에 없어도 지우지 않아요 (펼친 설정 칸을 치는 중에 접히지 않게).
 * 같은 이름의 요소가 이미 있으면 그 요소를 그대로 써요 (자리만 다르면 옮겨요).
 */

/**
 * @param {HTMLElement} el - 고칠 요소
 * @param {string} html - 새 안쪽 HTML
 */
export function morph(el, html) {
    if (el.__html === html) return;
    el.__html = html;
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    patchChildren(el, tpl.content);
}

/** 이 둘이 같은 자리로 볼 수 있는 요소인지 (같은 태그, keep이면 같은 이름) */
function same(a, b) {
    if (a.nodeType !== b.nodeType) return false;
    if (a.nodeType !== Node.ELEMENT_NODE) return true;
    return a.tagName === b.tagName && a.dataset.keep === b.dataset.keep;
}

function patchChildren(parent, next) {
    const want = [...next.childNodes];
    // keep 요소는 이름으로 찾아서 그대로 써요 (안쪽을 건드리지 않게)
    const kept = new Map([...parent.children].filter(c => c.dataset.keep).map(c => [c.dataset.keep, c]));
    want.forEach((node, i) => {
        let cur = parent.childNodes[i];
        if (node.nodeType === Node.ELEMENT_NODE && node.dataset.keep) {
            const old = kept.get(node.dataset.keep);
            if (old) {
                kept.delete(node.dataset.keep);
                if (cur !== old) parent.insertBefore(old, cur ?? null);
                return;
            }
        }
        if (!cur) {
            parent.appendChild(node.cloneNode(true));
            return;
        }
        if (!same(cur, node) || cur.dataset?.keep) {
            parent.insertBefore(node.cloneNode(true), cur);
            return;
        }
        if (cur.nodeType === Node.TEXT_NODE || cur.nodeType === Node.COMMENT_NODE) {
            if (cur.nodeValue !== node.nodeValue) cur.nodeValue = node.nodeValue;
            return;
        }
        patchAttributes(cur, node);
        patchChildren(cur, node);
    });
    // 남는 것 지우기
    while (parent.childNodes.length > want.length) parent.lastChild.remove();
}

function patchAttributes(cur, next) {
    for (const { name } of [...cur.attributes]) {
        // 펼친 <details>는 그대로 둬요: 새 HTML은 보통 open 없이 그려서, 지우면 다시 그릴 때마다 접혀요
        // (예: "지금 팔면?" 수수료·세율 설정을 펼친 채 칸을 치면 저장 → 다시 그리기 → 접히고 커서가 사라짐, 2026-12-04)
        if (name === 'open' && cur.tagName === 'DETAILS') continue;
        if (!next.hasAttribute(name)) cur.removeAttribute(name);
    }
    for (const { name, value } of [...next.attributes]) {
        if (cur.getAttribute(name) !== value) cur.setAttribute(name, value);
    }
    // 체크칸은 사용자가 한 번 누르면 checked "속성"을 바꿔도 화면의 체크가 안 따라가요 (지금 상태는 checked "값"이라).
    // 그래서 새 HTML의 checked 속성대로 값도 맞춰요 (예: [전체 선택], [자동으로 되돌리기]).
    // 글자 칸(value)은 일부러 맞추지 않아요 — 치는 중인 글자를 덮어쓰지 않게.
    if (cur.tagName === 'INPUT' && (cur.type === 'checkbox' || cur.type === 'radio')) {
        const want = next.hasAttribute('checked');
        if (cur.checked !== want) cur.checked = want;
    }
    // 고르기 칸(select)의 항목도 같은 이유로 selected "값"을 맞춰요 (예: 섹터 [자동으로 되돌리기])
    if (cur.tagName === 'OPTION') {
        const want = next.hasAttribute('selected');
        if (cur.selected !== want) cur.selected = want;
    }
}
