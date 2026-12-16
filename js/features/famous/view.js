/**
 * famous/view.js — 유명 포트폴리오 화면 HTML (목록 · 상세). 계산은 하지 않고 글자만 만들어요.
 */
import { escapeHtml } from '../../core/stock-search.js';
import { donutHtml } from '../portfolio/charts.js';
import { SECTOR_KO } from '../portfolio/sector.js';

/** 종류: [키, 글자] (목록에서 이 순서로 묶어요) */
export const KINDS = [['pension', '연기금'], ['fund', '기관'], ['investor', '유명 투자자']];
/** 상세에서 처음 보여 줄 종목 수 (나머지는 [더 보기]) */
export const FIRST = 30;

const CHANGE = { new: ['신규', 'is-new'], add: ['늘림', 'is-add'], cut: ['줄임', 'is-cut'] };

/** '2026-09-30' → '2026년 3분기 말' (연말 기준 자료는 '2025년 말') */
export function asOfLabel(item) {
    const [y, m] = item.asOf.split('-').map(Number);
    if (item.market === 'kr') return `${y}년 말`;
    return `${y}년 ${Math.ceil(m / 3)}분기 말`;
}

/** '2026-11-16' → '11/16' (해가 다르면 '25.11/16') */
function shortDate(d) {
    if (!d) return '';
    const [y, m, day] = d.split('-').map(Number);
    return `${y === new Date().getFullYear() ? '' : `${String(y).slice(2)}.`}${m}/${day}`;
}

/** 큰 금액: 달러면 '$3,042억', 원이면 '261조 6,354억 원' 대신 짧게 '261.6조 원' */
export function totalText(item) {
    const v = item.total;
    if (item.cur === 'usd') {
        if (v >= 1e12) return `$${(v / 1e12).toFixed(2)}조`;
        if (v >= 1e8) return `$${Math.round(v / 1e8).toLocaleString('ko-KR')}억`;
        return `$${Math.round(v / 1e4).toLocaleString('ko-KR')}만`;
    }
    if (v >= 1e12) return `${(v / 1e12).toFixed(1)}조 원`;
    return `${Math.round(v / 1e8).toLocaleString('ko-KR')}억 원`;
}

const pctText = (p) => `${p >= 10 ? p.toFixed(1) : p.toFixed(2)}%`;

/** 화면 틀: 목록 */
export function listHtml(s) {
    const head = `
        <div class="rp-head">
            <h2 class="card-title">유명 포트폴리오</h2>
            <button type="button" class="mini-btn" data-fm-reload data-needs-net>새로고침</button>
        </div>
        <p class="rp-desc">국민연금과 유명 기관·투자자가 공시한 보유 종목과 비중이에요. 실시간이 아니라 공시 기준일(분기 말·연말)의 모습이에요.</p>`;
    let body;
    if (s.status === 'loading') body = '<p class="rp-msg">불러오는 중…</p>';
    else if (s.status === 'offline') body = '<p class="rp-msg">인터넷에 연결되면 목록을 불러올게요.</p>';
    else if (s.status === 'error') body = '<p class="rp-msg is-error">목록을 불러오지 못했어요. <button type="button" class="mini-btn" data-fm-reload data-needs-net>다시 시도</button></p>';
    else if (!s.items?.length) body = '<p class="rp-msg">아직 받은 자료가 없어요.</p>';
    else {
        body = KINDS.map(([k, label]) => {
            const items = s.items.filter(it => it.kind === k);
            if (!items.length) return '';
            return `
                <h3 class="rp-month">${label}</h3>
                <ul class="rp-list">
                    ${items.map(it => `
                        <li><a class="rp-item fm-item" href="#/famous/${encodeURIComponent(it.id)}" data-fm-open>
                            <span class="fm-item-head">
                                <span class="rp-item-title">${escapeHtml(it.name)}</span>
                                <span class="rp-badge">${it.market === 'kr' ? '국내' : '미국'}</span>
                                ${it.stale ? '<span class="rp-badge is-stale">최근 공시 없음</span>' : ''}
                            </span>
                            <span class="rp-item-date">${escapeHtml(it.who)} · ${asOfLabel(it)} 기준 · ${it.count.toLocaleString('ko-KR')}종목</span>
                            <span class="rp-item-sum">${it.top.map(escapeHtml).join(' · ')}</span>
                        </a></li>`).join('')}
                </ul>`;
        }).join('');
    }
    return `
        <div class="rp-page">
            <section class="card rp-card">${head}${body}</section>
            <p class="pf-foot-note fm-foot">출처: 미국 SEC 13F 공시(분기 말 기준, 45일 안에 공시, 미국 상장 주식만), 공공데이터포털 국민연금 국내주식 투자정보(연말 기준). 매주 한 번 새 공시를 확인해요.</p>
        </div>`;
}

/** 섹터 글자: 트레이딩뷰 영문 섹터 → 한글 (내 포트폴리오 도넛 [섹터별]과 같은 이름) */
export const sectorName = (s) => (s === 'ETF' ? 'ETF' : s ? (SECTOR_KO[s] ?? s) : '모름');

/** 원형 그래프 조각 수 (색이 6개라 그 뒤는 "나머지" 한 조각으로) */
const PIE = 6;

/** 금액 짧게: 원형 그래프 범례 */
function moneyShort(cur, v) {
    if (cur === 'usd') {
        if (v >= 1e12) return `$${(v / 1e12).toFixed(2)}조`;
        if (v >= 1e8) return `$${Math.round(v / 1e8).toLocaleString('ko-KR')}억`;
        return `$${Math.round(v / 1e4).toLocaleString('ko-KR')}만`;
    }
    if (v >= 1e12) return `${(v / 1e12).toFixed(1)}조 원`;
    return `${Math.round(v / 1e8).toLocaleString('ko-KR')}억 원`;
}

/** 막대 한 줄 (이번 비중 막대 + 그 밑에 지난 비중 회색 막대) */
function barRow({ rank, name, sub, badge, p, pp, max, showPrev }) {
    const w = (v) => `${Math.max((v / max) * 100, v > 0 ? 1 : 0).toFixed(1)}%`;
    return `
        <li>
            <span class="fm-rank">${rank ?? ''}</span>
            <span class="fm-name">${name}${badge}${sub ? `<small class="fm-sector">${escapeHtml(sub)}</small>` : ''}</span>
            <span class="fm-val">${pctText(p)}${showPrev ? `<small>${pp == null ? '전 없음' : `전 ${pctText(pp)}`}</small>` : ''}</span>
            <span class="pf-bar-track fm-track"><i style="width:${w(p)}"></i></span>
            ${showPrev ? `<span class="pf-bar-track fm-track is-prev"><i style="width:${w(pp ?? 0)}"></i></span>` : ''}
        </li>`;
}

/**
 * 상세
 * @param {object} d - data/gurus/<id>.json
 * @param {{ all: boolean, chart: 'bar'|'pie', by: 'stock'|'sector' }} o - 종목을 모두 펼쳤는지, 그래프 모양, 묶는 방법
 */
export function detailHtml(d, o) {
    const us = d.market === 'us';
    const changed = !!(us && d.prevAsOf);
    const sectors = d.sectors?.length ? d.sectors : null;
    const by = o.by === 'sector' && sectors ? 'sector' : 'stock';
    const nowLabel = asOfLabel(d), prevLabel = changed ? asOfLabel({ ...d, asOf: d.prevAsOf }) : '';
    const seg = (key, cur, items, label) => `
        <div class="segmented small fm-seg" role="tablist" aria-label="${label}">
            ${items.map(([k, t, off]) => `<button type="button" role="tab" data-fm-${key}="${k}" aria-selected="${k === cur}"${off ? ' disabled' : ''}>${t}</button>`).join('')}
        </div>`;
    const controls = `
        <div class="fm-ctrl">
            ${seg('chart', o.chart, [['bar', '막대'], ['pie', '원형']], '그래프 모양')}
            ${seg('by', by, [['stock', '종목별'], ['sector', '섹터별', !sectors]], '묶는 방법')}
        </div>`;

    let body;
    if (o.chart === 'pie') {
        const parts = by === 'sector'
            ? sectors.map(s => ({ label: sectorName(s.s), value: (s.p / 100) * d.total }))
            : d.holdings.map(h => ({ label: h.n, value: h.v }));
        const head = parts.slice(0, PIE);
        const restV = d.total - head.reduce((n, p) => n + p.value, 0);
        if (restV > d.total * 0.0005) {
            head.push({ label: by === 'sector' ? `나머지 ${sectors.length - PIE}개 섹터` : `나머지 ${(d.count - PIE).toLocaleString('ko-KR')}종목`, value: restV, other: true });
        }
        body = donutHtml(head, {
            center: by === 'sector' ? `${sectors.length}개` : `${d.count.toLocaleString('ko-KR')}개`,
            sub: by === 'sector' ? '섹터' : '종목',
            fmt: (v) => moneyShort(d.cur, v),
        });
    } else if (by === 'sector') {
        const max = Math.max(...sectors.map(s => Math.max(s.p, s.pp ?? 0)), 1);
        body = `<ol class="fm-bars is-sector">${sectors.map(s => barRow({
            name: escapeHtml(sectorName(s.s)), badge: '', p: s.p, pp: s.pp, max, showPrev: changed,
        })).join('')}</ol>`;
    } else {
        const list = o.all ? d.holdings : d.holdings.slice(0, FIRST);
        const max = Math.max(...d.holdings.map(h => Math.max(h.p, h.pp ?? 0)), 1);
        const rest = d.holdings.length - list.length;
        body = `
            <ol class="fm-bars">
                ${list.map((h, i) => barRow({
                    rank: i + 1,
                    name: h.k ? `<a href="#/stock" data-fm-stock="${escapeHtml(h.k)}">${escapeHtml(h.n)}</a>` : escapeHtml(h.n),
                    sub: h.s != null ? sectorName(h.s) : '',
                    badge: CHANGE[h.c] ? `<span class="fm-ch ${CHANGE[h.c][1]}">${CHANGE[h.c][0]}</span>` : '',
                    p: h.p, pp: h.pp, max, showPrev: changed,
                })).join('')}
            </ol>
            ${rest > 0 ? `<button type="button" class="mini-btn fm-more" data-fm-more>${rest}개 더 보기</button>` : ''}
            ${d.etc > 0 ? `<p class="pf-foot-note">상위 ${d.holdings.length}개 밖 ${(d.count - d.holdings.length).toLocaleString('ko-KR')}종목: 모두 합해 ${pctText(d.etc)}</p>` : ''}
            ${d.sold?.length ? `
                <details class="fm-sold">
                    <summary>지난 분기에 있다가 다 판 종목 ${d.sold.length}개</summary>
                    <ul class="rows rows-tight">${d.sold.map(s => `<li><span>${escapeHtml(s.n)}${s.s != null ? ` <small class="fm-sector">${escapeHtml(sectorName(s.s))}</small>` : ''}</span><span>전 ${pctText(s.pp)}</span></li>`).join('')}</ul>
                </details>` : ''}`;
    }
    const legend = o.chart === 'bar' && changed
        ? `<p class="chart-legend fm-legend"><span><i class="fm-lg-now"></i>${nowLabel}</span><span><i class="fm-lg-prev"></i>${prevLabel}</span></p>`
        : '';
    const changeNote = o.chart === 'bar' && by === 'stock' && changed
        ? '<p class="rp-desc fm-change-note">주식 수 변화: <span class="fm-ch is-new">신규</span> <span class="fm-ch is-add">늘림</span> <span class="fm-ch is-cut">줄임</span></p>' : '';
    const sectorNote = by === 'sector'
        ? `<p class="pf-foot-note">섹터는 트레이딩뷰 분류예요 (내 포트폴리오 [섹터별]과 같아요). 전체 ${d.count.toLocaleString('ko-KR')}종목의 평가액으로 나눴어요. "모름"은 섹터를 찾지 못한 종목이에요.</p>` : '';
    return `
        <div class="rp-page fm-detail">
            <div class="rp-bar"><a class="rp-back" href="#/famous">← 목록</a></div>
            <section class="card">
                <h2 class="card-title fm-title">${escapeHtml(d.name)}</h2>
                <p class="rp-desc fm-who">${escapeHtml(d.who)}</p>
                <ul class="rows rows-tight fm-sum">
                    <li><span>기준일</span><span>${nowLabel} (${d.asOf})${d.filed ? ` · ${shortDate(d.filed)} 공시` : ''}</span></li>
                    <li><span>${us ? '미국 상장 주식 평가액' : '국내 주식 평가액'}</span><span>${totalText(d)}</span></li>
                    <li><span>종목 수</span><span>${d.count.toLocaleString('ko-KR')}개${d.count > d.holdings.length ? ` (상위 ${d.holdings.length}개만 보여요)` : ''}</span></li>
                </ul>
                ${d.stale ? '<p class="pf-foot-note is-warn">기준일이 오래됐어요. 그 뒤로 새 공시를 내지 않았어요 (운용을 바꾸거나 공시 대상에서 빠졌을 수 있어요).</p>' : ''}
            </section>
            <section class="card">
                <h3 class="card-title">${by === 'sector' ? '섹터 비중' : '보유 종목 비중'}</h3>
                ${controls}
                ${legend}
                ${changeNote}
                ${body}
                ${sectorNote}
            </section>
            <p class="pf-foot-note fm-foot">
                ${us
        ? '미국 SEC 13F 공시예요. 미국에 상장된 주식(롱)만 담겨 있고 현금·채권·공매도·미국 밖 주식은 빠져요. 비중은 그 13F 안에서의 비중이에요. 옵션은 뺐어요.'
        : '공공데이터포털 국민연금공단 국내주식 투자정보예요. 1년에 한 번, 전년 말 기준으로 나와요. 비중은 국내 주식 안에서의 비중이에요.'}
                <a href="${escapeHtml(d.source.url)}" target="_blank" rel="noopener">출처: ${escapeHtml(d.source.label)} ↗</a>
            </p>
        </div>`;
}

export function notFoundHtml() {
    return `<div class="rp-page"><section class="card"><p class="rp-msg">찾는 포트폴리오가 없어요.</p><p><a class="rp-back" href="#/famous">← 목록으로</a></p></section></div>`;
}
