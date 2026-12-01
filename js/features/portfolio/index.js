/**
 * portfolio/index.js — 포트폴리오 (국내·미국 종목을 한 바구니에 담고 평가)
 *
 * 파일 나눔
 *   core/portfolio-store.js ... 이 기기에 저장 (localStorage)
 *   calc.js ................... 원화로 합친 평가 계산 (화면과 떨어진 순수 계산)
 *   charts.js ................. 비중 도넛 · 손익 막대
 *   view.js ................... 카드 HTML
 *   sell.js / sell-view.js .... "지금 팔면?" 매도 시뮬레이션 (수수료·거래세·과세 ETF·해외 양도세 합산)
 *   etf-tax.js ................ 국내 ETF 과세 자동 분류 (네이버 ETF 분류 번호 + 이름)
 *   index.js .................. 화면 연결 · 시세 받기 · 자동 갱신 (이 파일)
 *
 * 시세: 국내는 네이버(core/naver.js, 모든 종목 한 번에), 미국은 트레이딩뷰(15분 지연, 한 번에).
 *   국내는 하나라도 거래 중이면(NXT 포함) 30초마다, 미국은 1분마다 새로 받아요.
 *   받은 시세는 포트폴리오와 함께 저장해서, 오프라인이면 지난 값으로 보여줘요.
 *
 * 다시 그리기는 morph(바뀐 글자·속성만 고치기)라서, 펼친 칸에서 평단을 고치는 동안 시세가 갱신돼도
 * 입력칸이 새로 만들어지지 않아요 (커서·키보드가 그대로).
 *
 * 화면 설정(정렬·그래프 탭)은 다른 기능의 입력값처럼 이 창에서만 기억해요 (ctx.saveInputs).
 * 매도 시뮬레이션의 설정(수수료율·세율·올해 실현 손익)은 포트폴리오와 함께 이 기기에 저장하고,
 * 어떤 종목을 체크했는지·수량은 화면 설정처럼 이 창에서만 기억해요.
 */
import * as store from '../../core/portfolio-store.js';
import { createStockSearch, loadStockList } from '../../core/stock-search.js';
import { loadItems } from '../../core/naver.js';
import { loadUsQuotes } from '../../core/tradingview.js';
import { isOnline, onNetworkChange } from '../../core/network.js';
import { getFx, getFxSource, setFx, hasFx, setMarket } from '../../core/session.js';
import { fetchTodayFx } from '../../core/market.js';
import { parseNumber } from '../../core/format.js';
import { formatInput } from '../../core/number-input.js';
import { morph } from '../../core/morph.js';
import { showToast } from '../../core/toast.js';
import { evaluate, sortRows, SORTS } from './calc.js';
import { noticeHtml, fxLineHtml, formHtml, summaryHtml, chartHtml, listHtml, emptyHtml, undoHtml, withEulReul } from './view.js';
import { simulateSell } from './sell.js';
import { sellHtml, settingText } from './sell-view.js';
import { etfTaxOf } from './etf-tax.js';
import { won, wonPrecise } from '../../core/format.js';

const AUTO_REFRESH_MS = 30 * 1000;
const UNDO_MS = 6000;

/** 시세 받기 상태 (모듈 변수라 다른 화면에 다녀와도 남아요) */
const live = { loading: false, error: '', time: 0 };
/** 이 창에서 오늘 환율을 자동으로 받아 봤는지 (한 번만) */
let fxTried = false;
/** 국내 ETF 분류 번호 (종목 목록에서, 코드 → 번호). 받기 전에는 null → 이름으로 짐작 */
let etfTabs = null;

/** 보유 종목 → 검색·종목 정보에서 쓰는 종목 모양 */
const stockOf = (h) => (h.kind === 'us'
    ? { kind: 'us', code: h.code, name: h.name, en: h.en, exchange: h.exchange, type: h.type }
    : { kind: 'kr', code: h.code, name: h.name, market: h.market });

/** 숫자 → 입력칸 글자 (쉼표, 소수 넷째 자리까지) */
const textOf = (n) => (n > 0 ? n.toLocaleString('ko-KR', { maximumFractionDigits: 4 }) : '');

/**
 * 입력칸 값 확인 → { avg, qty, buyFx } 또는 { error }
 * @param {object} v - { avg, qty, buyFx } 글자
 */
function readForm(v, us) {
    const avg = parseNumber(v.avg);
    const qty = parseNumber(v.qty);
    const fxText = (v.buyFx ?? '').trim();
    const buyFx = fxText ? parseNumber(fxText) : null;
    if (!(avg > 0)) return { error: '평단가를 넣어 주세요' };
    if (!(qty > 0)) return { error: '수량을 넣어 주세요' };
    if (!us && !Number.isInteger(qty)) return { error: '국내 주식 수량은 정수로 넣어 주세요' };
    if (us && fxText && !(buyFx > 0)) return { error: '매수 환율을 확인해 주세요 (비워 두면 기준 환율)' };
    return { avg, qty, buyFx: us ? buyFx : null };
}

export default {
    id: 'portfolio',
    name: '포트폴리오',
    shortName: '포트폴리오',
    desc: '국내·미국 보유 종목 · 평가손익·비중 그래프',
    group: '정보',
    icon: 'portfolio',
    color: 'c11',
    records: false,

    mount(view, ctx) {
        view.innerHTML = `
            <div class="pf-page">
                <section class="card st-search pf-add">
                    <h2 class="card-title">종목 담기</h2>
                    <div data-search></div>
                    <div data-slot="form"></div>
                </section>
                <div data-slot="notice"></div>
                <div class="pf-grid">
                    <div class="pf-col">
                        <div data-slot="summary"></div>
                        <div data-slot="chart"></div>
                    </div>
                    <div class="pf-col">
                        <div data-slot="fx"></div>
                        <div data-slot="list"></div>
                        <div data-slot="sell"></div>
                    </div>
                </div>
                <div data-slot="undo"></div>
            </div>`;
        const slot = (name) => view.querySelector(`[data-slot="${name}"]`);

        // 화면 설정 (이 창에서만 기억)
        const ui = {
            sort: SORTS.some(s => s[0] === ctx.inputs?.sort) ? ctx.inputs.sort : 'weight',
            chartTab: ctx.inputs?.chartTab === 'pl' ? 'pl' : 'weight',
            by: ctx.inputs?.by === 'market' ? 'market' : 'stock',
            sellOff: Array.isArray(ctx.inputs?.sellOff) ? ctx.inputs.sellOff : [],   // 체크를 끈 종목 id (새로 담은 종목은 체크된 채로)
            sellQty: ctx.inputs?.sellQty ?? {},                                     // 매도 수량 글자 (비우면 전량)
        };
        const remember = () => ctx.saveInputs({ ...ui });
        // 올해 실현한 해외 손익 칸 (부호는 [이익 | 손실] 버튼, 칸에는 크기만)
        const realized0 = store.getSettings().realizedUs;
        let realizedLoss = realized0 < 0;
        let realizedText = realized0 ? won(Math.abs(realized0)) : '';
        /** 국내 종목의 ETF·과세 여부 (목록의 분류 번호 + 사용자가 바꾼 값) */
        const etfOf = (h) => etfTaxOf(h, etfTabs?.get(h.code));

        let picked = null;            // 담으려고 고른 종목
        let addValues = {};           // 담기 칸 글자
        let addError = '';
        let openId = null;            // 펼친 보유 종목
        let editValues = {};          // 펼친 칸 글자
        let editError = '';
        let removed = null;           // 되돌리기용 { item, index }
        let undoTimer = 0;

        /* ---------- 그리기 ---------- */

        const drawForm = () => {
            morph(slot('form'), picked ? formHtml(picked, addValues, { mode: 'add', fx: getFx(), error: addError }) : '');
        };

        /** 지난번 목록 순서 (펼친 칸이 있는 동안은 순서를 고정해서, 시세가 바뀌어도 고치던 줄이 움직이지 않게) */
        let order = [];

        const draw = () => {
            if (!view.isConnected) return;
            const holdings = store.getHoldings();
            if (openId && !holdings.some(h => h.id === openId)) openId = null;
            morph(slot('notice'), noticeHtml(store.isPersistent()));
            drawForm();
            if (!holdings.length) {
                morph(slot('summary'), emptyHtml());
                ['chart', 'fx', 'list'].forEach(n => morph(slot(n), ''));
            } else {
                const fx = getFx();
                const ev = evaluate(holdings, store.getQuotes(), fx);
                morph(slot('summary'), summaryHtml(ev, live));
                morph(slot('chart'), chartHtml(ev, { tab: ui.chartTab, by: ui.by }));
                morph(slot('fx'), ev.total.usCount ? fxLineHtml(fx, getFxSource()) : '');
                const rows = sortRows(ev.rows, ui.sort, openId ? order : null);
                order = rows.map(r => r.h.id);
                const settings = store.getSettings();
                morph(slot('list'), listHtml(ev, { rows, sort: ui.sort, openId, formValues: editValues, formError: editError, fx, etfOf, etfRate: wonPrecise(settings.etfTax) }));
                // 지금 팔면? (체크를 끄지 않은 종목 → 수량)
                const pick = {};
                for (const h of holdings) {
                    if (ui.sellOff.includes(h.id)) continue;
                    const q = parseNumber(ui.sellQty[h.id]);
                    pick[h.id] = q > 0 ? q : null;
                }
                const res = simulateSell(ev.rows, pick, settings, etfOf, fx);
                morph(slot('sell'), sellHtml(ev, res, { pick, qtyText: ui.sellQty, settings, realizedText, realizedLoss, rows }));
            }
            if (!holdings.length) morph(slot('sell'), '');
            morph(slot('undo'), removed ? undoHtml(removed.item.name) : '');
        };

        /* ---------- 시세 받기 ---------- */

        /**
         * @param {{ kr?: boolean, us?: boolean }} which - 받을 쪽 (기본: 둘 다)
         */
        async function load({ kr = true, us = true } = {}) {
            const holdings = store.getHoldings();
            const krCodes = kr ? [...new Set(holdings.filter(h => h.kind === 'kr').map(h => h.code))] : [];
            const usStocks = us ? holdings.filter(h => h.kind === 'us') : [];
            if (!krCodes.length && !usStocks.length) return draw();
            if (!isOnline()) {
                live.error = '인터넷 연결이 없어서 지난 값이에요';
                return draw();
            }
            live.loading = true;
            draw();
            const [krRes, usRes] = await Promise.allSettled([
                krCodes.length ? loadItems(krCodes) : null,
                usStocks.length ? loadUsQuotes(usStocks) : null,
            ]);
            const fresh = {};
            const errors = [];
            if (krRes.status === 'fulfilled' && krRes.value) {
                for (const d of krRes.value.items) {
                    fresh[store.quoteKey('kr', d.code)] = {
                        price: d.price, prev: d.prev, open: d.open, session: d.session ?? null,
                        tradedAt: d.tradedAt ?? null, time: krRes.value.time,
                    };
                }
            } else if (krRes.status === 'rejected') {
                errors.push('국내 시세를 못 받았어요');
                console.warn('[포트폴리오] 국내 시세:', krRes.reason);
            }
            if (usRes.status === 'fulfilled' && usRes.value) {
                usRes.value.forEach((q, code) => { fresh[store.quoteKey('us', code)] = q; });
            } else if (usRes.status === 'rejected') {
                errors.push('미국 시세를 못 받았어요');
                console.warn('[포트폴리오] 미국 시세:', usRes.reason);
            }
            store.saveQuotes(fresh);
            live.loading = false;
            live.error = errors.join(' · ');
            if (Object.keys(fresh).length) live.time = Date.now();
            draw();
        }

        /** 오늘 환율 받아서 기준 환율로 (버튼, 또는 처음 열 때 한 번) */
        async function loadFx(quiet = false) {
            try {
                const { rate, date } = await fetchTodayFx();
                setFx(rate, date);
                if (!quiet) showToast(`${date.slice(5).replace('-', '/')} 환율 ${rate.toLocaleString('ko-KR')}원을 넣었어요`);
            } catch (err) {
                if (!quiet) showToast('오늘 환율을 받지 못했어요');
                console.warn('[포트폴리오] 환율:', err);
            }
            draw();
        }

        /* ---------- 담기·고치기·빼기 ---------- */

        const focusIn = (sel) => requestAnimationFrame(() => view.querySelector(sel)?.focus());

        function pick(stock) {
            const existing = store.findHolding(stock.kind, stock.code);
            if (existing) {
                picked = null;
                openEdit(existing);
                showToast('이미 담겨 있어요. 아래에서 고칠 수 있어요');
                requestAnimationFrame(() => view.querySelector(`.pf-item[data-id="${existing.id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
                return;
            }
            picked = stock;
            addValues = {};
            addError = '';
            // 다른 종목을 고르면 칸을 새로 만들어요 (morph는 이미 친 칸의 글자를 바꾸지 못해서)
            const f = slot('form');
            f.innerHTML = '';
            f.__html = '';
            draw();
            focusIn('[data-form="add"] input[name="avg"]');
            // 미국 종목을 처음 담을 때 기준 환율이 정해지지 않았으면 오늘 환율을 받아 와요
            if (stock.kind === 'us') autoFx();
        }

        function openEdit(h) {
            openId = h.id;
            editValues = { avg: textOf(h.avg), qty: textOf(h.qty), buyFx: h.buyFx ? textOf(h.buyFx) : '' };
            editError = '';
            draw();
        }

        function add() {
            const r = readForm(addValues, picked.kind === 'us');
            if (r.error) {
                addError = r.error;
                return drawForm();
            }
            const s = picked;
            store.addHolding({ ...stockOf(s), qty: r.qty, avg: r.avg, buyFx: r.buyFx });
            showToast(`${withEulReul(s.name)} 담았어요`);
            picked = null;
            addValues = {};
            addError = '';
            draw();
            load({ kr: s.kind === 'kr', us: s.kind === 'us' });
        }

        function save() {
            const h = store.getHoldings().find(x => x.id === openId);
            if (!h) return;
            const r = readForm(editValues, h.kind === 'us');
            if (r.error) {
                editError = r.error;
                return draw();
            }
            store.updateHolding(h.id, { avg: r.avg, qty: r.qty, buyFx: r.buyFx });
            showToast('저장했어요');
            openId = null;
            draw();
        }

        function remove() {
            removed = store.removeHolding(openId);
            openId = null;
            clearTimeout(undoTimer);
            undoTimer = setTimeout(() => { removed = null; draw(); }, UNDO_MS);
            draw();
        }

        function autoFx() {
            if (fxTried || hasFx() || !isOnline()) return;
            fxTried = true;
            loadFx(true);
        }

        /* ---------- 이벤트 ---------- */

        createStockSearch(view.querySelector('[data-search]'), { kind: 'all', onPick: pick });

        view.addEventListener('input', (e) => {
            const t = e.target;
            if (t.matches('[data-sell-qty]')) {
                formatInput(t);
                ui.sellQty = { ...ui.sellQty, [t.dataset.sellQty]: t.value };
                remember();
                return draw();
            }
            if (t.matches('[data-set]')) {
                formatInput(t);
                const v = parseNumber(t.value);
                if (v >= 0) store.setSettings({ [t.dataset.set]: v });   // 저장되면 store 알림으로 다시 그려요
                return;
            }
            if (t.matches('[data-realized]')) {
                formatInput(t);
                realizedText = t.value;
                const v = parseNumber(t.value) || 0;
                store.setSettings({ realizedUs: realizedLoss ? -v : v });
                return;
            }
            const input = t.closest('.pf-form input[name]');
            if (!input) return;
            formatInput(input);
            const values = input.closest('[data-form="add"]') ? addValues : editValues;
            values[input.name] = input.value;
        });

        view.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter' || !e.target.closest('.pf-form input')) return;
            e.preventDefault();
            if (e.target.closest('[data-form="add"]')) add();
            else save();
        });

        // 체크칸 (팔 종목 · 과세 ETF)
        view.addEventListener('change', (e) => {
            const t = e.target;
            if (t.matches('[data-sell-check]')) {
                const id = t.dataset.sellCheck;
                ui.sellOff = t.checked ? ui.sellOff.filter(x => x !== id) : [...ui.sellOff, id];
                remember();
                draw();
            } else if (t.matches('[data-etf-tax]')) {
                store.updateHolding(t.dataset.etfTax, { etfTax: t.checked });
            }
        });

        view.addEventListener('click', (e) => {
            const t = (sel) => e.target.closest(sel);
            const all = t('[data-sell-all]');
            if (all) {
                ui.sellOff = all.dataset.sellAll === '1' ? [] : store.getHoldings().map(h => h.id);
                remember();
                return draw();
            }
            const sign = t('[data-realized-sign]');
            if (sign) {
                realizedLoss = sign.dataset.realizedSign === '-';
                const v = parseNumber(realizedText) || 0;
                return store.setSettings({ realizedUs: realizedLoss ? -v : v });
            }
            if (t('[data-set-reset]')) {
                store.resetSettings();
                realizedText = '';
                realizedLoss = false;
                // 이미 친 칸은 다시 그려도 글자가 안 바뀌어서 직접 넣어요
                const d = store.getSettings();
                view.querySelectorAll('[data-set]').forEach(i => { i.value = settingText(i.dataset.set, d[i.dataset.set]); });
                const r = view.querySelector('[data-realized]');
                if (r) r.value = '';
                return showToast('수수료·세율을 처음 값으로 되돌렸어요');
            }
            const etfAuto = t('[data-etf-auto]');
            if (etfAuto) return store.updateHolding(etfAuto.dataset.etfAuto, { etfTax: undefined });
            if (t('[data-add]')) return add();
            if (t('[data-cancel]')) { picked = null; return draw(); }
            if (t('[data-save]')) return save();
            if (t('[data-remove]')) return remove();
            if (t('[data-undo]')) {
                if (removed) store.restoreHolding(removed);
                removed = null;
                clearTimeout(undoTimer);
                return draw();
            }
            if (t('[data-retry]')) return load();
            if (t('[data-fx-today]')) return loadFx();
            const toggle = t('[data-toggle]');
            if (toggle) {
                if (openId === toggle.dataset.toggle) { openId = null; return draw(); }
                const h = store.getHoldings().find(x => x.id === toggle.dataset.toggle);
                return h && openEdit(h);
            }
            const sort = t('[data-sort]');
            if (sort) { ui.sort = sort.dataset.sort; remember(); return draw(); }
            const tab = t('[data-chart-tab]');
            if (tab) { ui.chartTab = tab.dataset.chartTab; remember(); return draw(); }
            const by = t('[data-by]');
            if (by) { ui.by = by.dataset.by; remember(); return draw(); }
            const info = t('[data-open-stock]');
            if (info) {
                const h = store.getHoldings().find(x => x.id === info.dataset.openStock);
                if (!h) return;
                // 종목 정보는 [국내 | 해외] 선택을 따라가서, 그 종목의 시장으로 바꾼 뒤 넘겨요
                setMarket(h.kind === 'us' ? 'global' : 'domestic');
                ctx.sendTo('stock', { stock: stockOf(h) });
            }
        });

        // 다른 탭에서 바꾸거나(같은 사이트 두 탭) 기기 저장 데이터를 지우면 다시 그리기
        const stopStore = store.subscribe(() => {
            if (!view.isConnected) return stopStore();
            draw();
        });

        const stopNet = onNetworkChange((online) => {
            if (!view.isConnected) return stopNet();
            if (online) {
                load();
                autoFx();
            } else draw();
        });

        // 자동 갱신: 이 화면을 보고 있고, 탭이 보이고, 온라인이고, 받는 중이 아닐 때
        let ticks = 0;
        const timer = setInterval(() => {
            if (!view.isConnected) return clearInterval(timer);
            if (document.hidden || !isOnline() || live.loading) return;
            ticks += 1;
            const quotes = store.getQuotes();
            const holdings = store.getHoldings();
            const krOpen = holdings.some(h => h.kind === 'kr' && quotes[store.quoteKey('kr', h.code)]?.open);
            const usDue = ticks % 2 === 0 && holdings.some(h => h.kind === 'us');
            if (krOpen || usDue) load({ kr: krOpen, us: usDue });
        }, AUTO_REFRESH_MS);

        // 국내 ETF 분류 번호 (과세 ETF 자동 분류용). 목록은 검색과 함께 쓰는 거라 한 번만 받아요
        if (!etfTabs) {
            loadStockList('kr').then(list => {
                etfTabs = new Map(list.items.filter(x => x.market === 'E').map(x => [x.code, x.etfTab]));
                draw();
            }).catch(() => {});
        }

        // 처음: 30초 안에 받은 시세가 있으면 그대로, 아니면 새로 받기
        if (store.getHoldings().some(h => h.kind === 'us')) autoFx();
        if (Date.now() - live.time > AUTO_REFRESH_MS) load();
        else draw();
    },
};
