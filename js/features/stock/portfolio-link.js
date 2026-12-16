/**
 * stock/portfolio-link.js — 종목 정보 화면의 "포트폴리오에 담기 / 보기" 카드
 *
 * 포트폴리오(이 기기에 저장, core/portfolio-store.js)에 이 종목이 있으면 수량·평단·손익을 보여주고 [포트폴리오에서 보기],
 * 없으면 [포트폴리오에 담기]. 누르면 index.js가 ctx.sendTo('portfolio', { stock })로 넘겨요.
 */
import { findHolding } from '../../core/portfolio-store.js';
import { won, wonPrecise } from '../../core/format.js';
import { dollars } from '../../core/market.js';

const qtyText = (n) => n.toLocaleString('ko-KR', { maximumFractionDigits: 4 });

/**
 * @param {{ kind: 'kr' | 'us', code: string }} stock
 * @param {number} price - 지금 가격 (국내 원, 미국 달러)
 */
export function portfolioLinkHtml(stock, price) {
    const h = findHolding(stock.kind, stock.code);
    const us = stock.kind === 'us';
    const fmt = (n) => (us ? `$${dollars(n)}` : `${wonPrecise(n)}원`);
    if (!h) {
        return `
            <section class="card st-pf">
                <button type="button" class="link-btn st-pf-btn" data-portfolio>
                    <span>내 포트폴리오에 담기 <span aria-hidden="true">→</span></span>
                    <small>평단가·수량을 넣으면 국내·미국 종목과 함께 평가해요 (지금 ${fmt(price)})</small>
                </button>
            </section>`;
    }
    const rate = (price / h.avg - 1) * 100;
    const pl = (price - h.avg) * h.qty;
    const tone = pl > 0 ? 'up' : pl < 0 ? 'down' : 'flat';
    const sign = pl > 0 ? '+' : pl < 0 ? '−' : '';
    return `
        <section class="card st-pf">
            <p class="st-pf-held">내 포트폴리오에 <b>${qtyText(h.qty)}주</b> · 평단 ${fmt(h.avg)}
                <span class="tone-${tone}">${sign}${us ? `$${dollars(Math.abs(pl))}` : `${won(Math.abs(pl))}원`} (${sign}${Math.abs(rate).toFixed(2)}%)</span></p>
            <button type="button" class="link-btn st-pf-btn" data-portfolio>
                <span>내 포트폴리오에서 보기 <span aria-hidden="true">→</span></span>
                <small>추가 매수·매도 기록·평단 고치기</small>
            </button>
        </section>`;
}
