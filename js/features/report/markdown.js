/**
 * report/markdown.js — 근거(md) 글을 화면 HTML로 바꿔요 (작고 안전한 마크다운 변환기)
 *
 * 글자는 먼저 모두 escape(&lt; 등)한 뒤 마크다운 모양만 태그로 바꿔요.
 * 그래서 md 안에 <script> 같은 HTML이 있어도 글자로만 보이고 실행되지 않아요.
 * (MFC로 치면 사용자가 준 문자열을 서식 문자열로 쓰지 않고 %s 자리에만 넣는 것과 같아요)
 *
 * 다루는 것: # 제목, 문단, - · 1. 목록(한 단계 들여쓰기까지), | 표 |, > 인용, ``` 코드 ```, ---,
 *           `코드`, **굵게**, *기울임*, [글자](주소), 맨 주소(https://…) → 새 창 링크
 */
import { escapeHtml } from '../../core/stock-search.js';

const SAFE_URL = /^(https?:|mailto:)/i;
const LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const FENCE = /^\s*```/;
const HR = /^\s*([-*_])(\s*\1){2,}\s*$/;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

/** 맨 주소 끝에 붙은 문장 부호는 주소에서 빼요: "…/a.htm)," → 링크 "…/a.htm" + "),"" */
function splitUrlTail(url) {
    const m = url.match(/[).,;:!?'"’”\]]+$/);
    if (!m) return [url, ''];
    // 주소 안에 짝이 안 맞는 여는 괄호가 있으면 닫는 괄호 하나는 주소 몫이에요 (위키 주소 등)
    let tail = m[0];
    const body = url.slice(0, -tail.length);
    const open = (body.match(/\(/g) ?? []).length - (body.match(/\)/g) ?? []).length;
    if (tail.startsWith(')') && open > 0) tail = tail.slice(1);
    return [url.slice(0, url.length - tail.length), tail];
}

const link = (href, label) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`;

/** 한 줄 안의 꾸밈 (글자는 이미 escape된 상태로 받아요) */
function inline(escaped) {
    const keep = [];
    const put = (html) => `\u0000${keep.push(html) - 1}\u0000`;
    let s = escaped
        // `코드`
        .replace(/`([^`]+)`/g, (_, c) => put(`<code>${c}</code>`))
        // [글자](주소) — http·https·mailto만 링크, 나머지는 글자 그대로
        .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (all, label, href) => (SAFE_URL.test(href) ? put(link(href, label)) : all))
        // 맨 주소
        .replace(/https?:\/\/[^\s<\u0000]+/g, (url) => {
            const [u, tail] = splitUrlTail(url);
            return put(link(u, u)) + tail;
        });
    s = s
        // 굵게·기울임 (옛 아이폰 사파리가 모르는 정규식 뒤보기 (?<=…)는 쓰지 않아요)
        .replace(/\*\*(\S(?:.*?\S)?)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|[^*\w])\*(\S(?:[^*]*?\S)?)\*(?![*\w])/g, '$1<em>$2</em>');
    return s.replace(/\u0000(\d+)\u0000/g, (_, i) => keep[Number(i)]);
}

const cells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());

/**
 * @param {string} src - md 글자
 * @returns {string} 화면에 넣을 HTML
 */
export function renderMarkdown(src) {
    const lines = String(src).replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let i = 0;
    const isBlockStart = (l, next) => FENCE.test(l) || HEADING.test(l) || HR.test(l) || LIST.test(l) || /^\s*>/.test(l)
        || (l.trim().startsWith('|') && TABLE_SEP.test(next ?? ''));

    while (i < lines.length) {
        const line = lines[i];
        if (!line.trim()) { i += 1; continue; }

        if (FENCE.test(line)) {
            const body = [];
            i += 1;
            while (i < lines.length && !FENCE.test(lines[i])) body.push(lines[i++]);
            i += 1;   // 닫는 ```
            out.push(`<pre><code>${escapeHtml(body.join('\n'))}</code></pre>`);
            continue;
        }
        const h = line.match(HEADING);
        if (h) {
            const level = Math.min(h[1].length + 2, 6);   // # → h3 (화면의 카드 제목 h2보다 아래)
            out.push(`<h${level} class="md-h${h[1].length}">${inline(escapeHtml(h[2]))}</h${level}>`);
            i += 1;
            continue;
        }
        if (HR.test(line)) { out.push('<hr>'); i += 1; continue; }

        if (line.trim().startsWith('|') && TABLE_SEP.test(lines[i + 1] ?? '')) {
            const head = cells(line);
            i += 2;
            const rows = [];
            while (i < lines.length && lines[i].trim().startsWith('|')) rows.push(cells(lines[i++]));
            out.push(`<div class="md-table"><table><thead><tr>${head.map(c => `<th>${inline(escapeHtml(c))}</th>`).join('')}</tr></thead>`
                + `<tbody>${rows.map(r => `<tr>${head.map((_, k) => `<td>${inline(escapeHtml(r[k] ?? ''))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
            continue;
        }
        if (/^\s*>/.test(line)) {
            const body = [];
            while (i < lines.length && /^\s*>/.test(lines[i])) body.push(lines[i++].replace(/^\s*>\s?/, ''));
            out.push(`<blockquote>${renderMarkdown(body.join('\n'))}</blockquote>`);
            continue;
        }
        if (LIST.test(line)) {
            // 목록: 첫 줄 들여쓰기보다 깊은 줄은 안쪽 목록(한 단계)으로
            const baseIndent = line.match(LIST)[1].length;
            const ordered = /\d/.test(line.match(LIST)[2]);
            const items = [];
            while (i < lines.length && LIST.test(lines[i])) {
                const [, ind, mark, text] = lines[i].match(LIST);
                if (ind.length > baseIndent && items.length) {
                    const last = items[items.length - 1];
                    (last.sub ??= { ordered: /\d/.test(mark), items: [] }).items.push(text);
                } else items.push({ text });
                i += 1;
                // 목록 줄 바로 아래 들여쓴 이어지는 글은 같은 항목으로
                while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !LIST.test(lines[i])) items[items.length - 1].text += ' ' + lines[i++].trim();
            }
            const tag = ordered ? 'ol' : 'ul';
            out.push(`<${tag}>${items.map(it => `<li>${inline(escapeHtml(it.text))}${it.sub
                ? `<${it.sub.ordered ? 'ol' : 'ul'}>${it.sub.items.map(t => `<li>${inline(escapeHtml(t))}</li>`).join('')}</${it.sub.ordered ? 'ol' : 'ul'}>`
                : ''}</li>`).join('')}</${tag}>`);
            continue;
        }
        // 문단: 빈 줄이나 다른 덩어리가 나올 때까지
        const para = [];
        while (i < lines.length && lines[i].trim() && (para.length === 0 || !isBlockStart(lines[i], lines[i + 1]))) para.push(lines[i++].trim());
        out.push(`<p>${para.map(l => inline(escapeHtml(l))).join('<br>')}</p>`);
    }
    return out.join('\n');
}
