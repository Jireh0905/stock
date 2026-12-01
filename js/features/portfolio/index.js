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
 *   trade.js / trade-view.js .. 추가 매수·매도 기록, 매매 기록·실현 손익 카드
 *   backup.js ................. 백업 파일 저장·불러오기
 *   history.js / history-view.js / perf-data.js .. 자산 추이 (날마다 기록) · 지금 구성 그대로였다면 (가정 성과, 코스피·S&P500 비교)
 *   dividend.js / dividend-view.js ................ 예상 연 배당금 (세전·세후·수익률·월별 추정)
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
import { askConfirm, askText, showText } from '../../core/confirm-dialog.js';
import { persistState, checkPersist, requestPersist } from '../../core/storage-guard.js';
import { afterBuy, sellResult, today, realizedOf } from './trade.js';
import { detailTabsHtml, buyFormHtml, sellFormHtml, logHtml, backupHtml } from './trade-view.js';
import { downloadBackup, readBackup, readBackupText, copyBackup } from './backup.js';
import { snapshotOf, inRange, whatIf, PERIODS, MODES, RANGES } from './history.js';
import { historyHtml } from './history-view.js';
import { loadPerf, perfFor, tickerOf, BENCH } from './perf-data.js';
import { dividendsOf } from './dividend.js';
import { dividendHtml } from './dividend-view.js';
import { sectorOf } from './sector.js';

const AUTO_REFRESH_MS = 30 * 1000;
/** 매매 기록 종류 이름 */
const SIDE_NAMES = { buy: '매수', sell: '매도', edit: '고침' };
const UNDO_MS = 6000;

/** 시세 받기 상태 (모듈 변수라 다른 화면에 다녀와도 남아요) */
const live = { loading: false, error: '', time: 0 };
/** 이 창에서 오늘 환율을 자동으로 받아 봤는지 (한 번만) */
let fxTried = false;
/** 오늘 환율을 받는 중 (처음 값 1,300원이 잠깐 보이지 않게, 담기 칸에 "받는 중"으로) */
let fxLoading = false;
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

    /** 종목 정보가 종목을 넘겨줄 때 (값은 mount의 ctx.received로 받아요. 저장할 입력값은 그대로) */
    receive(inputs) {
        return inputs;
    },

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
                        <div data-slot="history"></div>
                        <div data-slot="dividend"></div>
                        <div data-slot="log"></div>
                    </div>
                    <div class="pf-col">
                        <div data-slot="fx"></div>
                        <div data-slot="list"></div>
                        <div data-slot="sell"></div>
                        <div data-slot="backup"></div>
                    </div>
                </div>
                <div data-slot="undo"></div>
            </div>`;
        const slot = (name) => view.querySelector(`[data-slot="${name}"]`);

        // 화면 설정 (이 창에서만 기억)
        const ui = {
            sort: SORTS.some(s => s[0] === ctx.inputs?.sort) ? ctx.inputs.sort : 'weight',
            chartTab: ctx.inputs?.chartTab === 'pl' ? 'pl' : 'weight',
            by: ['market', 'sector'].includes(ctx.inputs?.by) ? ctx.inputs.by : 'stock',
            sellOff: Array.isArray(ctx.inputs?.sellOff) ? ctx.inputs.sellOff : [],   // 체크를 끈 종목 id (새로 담은 종목은 체크된 채로)
            sellQty: ctx.inputs?.sellQty ?? {},                                     // 매도 수량 글자 (비우면 전량)
            logYear: ctx.inputs?.logYear ?? String(new Date().getFullYear()),        // 매매 기록: 고른 해 ('all' = 전체)
            logCode: ctx.inputs?.logCode ?? '',                                     // 매매 기록: 고른 종목 ('kr:005930', '' = 전체)
            histMode: MODES.some(m => m[0] === ctx.inputs?.histMode) ? ctx.inputs.histMode : 'value',   // 자산 추이: 평가금액·손익·수익률
            histRange: RANGES.some(r => r[0] === ctx.inputs?.histRange) ? ctx.inputs.histRange : '3m',  // 자산 추이: 기간
            divTab: ctx.inputs?.divTab === 'month' ? 'month' : 'stock',                                   // 예상 배당: 종목별·월별
        };
        const remember = () => ctx.saveInputs({ ...ui });
        // 올해 실현한 해외 손익 칸 (부호는 [이익 | 손실] 버튼, 칸에는 크기만)
        const realized0 = store.getSettings().realizedUs;
        let realizedLoss = realized0 < 0;
        let realizedText = realized0 ? won(Math.abs(realized0)) : '';

        /**
         * 저장된 설정이 바뀌었으면(백업 불러오기·기기 데이터 삭제·다른 탭) 실현 손익 칸 글자도 따라가게 해요.
         * 예전에는 화면을 열 때 한 번만 읽어서, 불러온 뒤에도 칸이 빈칸·옛 값으로 보였어요 (계산에는 새 값).
         * 지금 그 칸에 커서가 있으면(치는 중) 건드리지 않아요.
         */
        const syncRealized = (settings) => {
            if (document.activeElement?.matches?.('[data-realized]')) return;
            const typed = (realizedLoss ? -1 : 1) * (parseNumber(realizedText) || 0);
            if (typed === settings.realizedUs) return;
            realizedLoss = settings.realizedUs < 0;
            realizedText = settings.realizedUs ? won(Math.abs(settings.realizedUs)) : '';
            const box = view.querySelector('[data-realized]');
            if (box) box.value = realizedText;   // 한 번 친 칸은 다시 그려도 글자가 안 바뀌어서 직접 넣어요
        };

        /** 수수료·세율 칸도 같은 이유로: 저장된 값과 다르면(커서가 없는 칸만) 저장된 값으로 */
        const syncSettingInputs = (settings) => {
            view.querySelectorAll('[data-set]').forEach(input => {
                if (input === document.activeElement) return;
                const key = input.dataset.set;
                if (parseNumber(input.value) !== settings[key]) input.value = settingText(key, settings[key]);
            });
        };
        /** 국내 종목의 ETF·과세 여부 (목록의 분류 번호 + 사용자가 바꾼 값) */
        const etfOf = (h) => etfTaxOf(h, etfTabs?.get(h.code));
        /** 가정 성과·배당·섹터를 함께 받은 트레이딩뷰 자료 (지금 종목 묶음 것) */
        const perfNow = () => perfFor([...new Set(store.getHoldings().map(tickerOf))].sort().join(','));
        /** 종목의 섹터 (트레이딩뷰 섹터 · ETF 종류 · 직접 지정) */
        const sectorOfH = (h) => {
            const c = perfNow();
            return sectorOf(h, c?.status === 'ok' ? c.perf.get(tickerOf(h)) ?? null : null, etfTabs?.get(h.code));
        };

        let picked = null;            // 담으려고 고른 종목
        let addValues = {};           // 담기 칸 글자
        let addError = '';
        let openId = null;            // 펼친 보유 종목
        let editValues = {};          // 펼친 칸 글자
        let editError = '';
        let removed = null;           // 되돌리기용 { type: 'holding' | 'trade', item, index, text }
        let undoTimer = 0;
        let detailMode = 'buy';       // 펼친 칸의 탭: 'buy' 추가 매수 · 'sell' 매도 기록 · 'edit' 고치기
        let tradeValues = {};         // 추가 매수·매도 칸 글자 { date, price, qty, fx }
        let tradeError = '';

        /** 지금 시세 (없으면 평단) */
        const priceNow = (h) => store.getQuotes()[store.quoteKey(h.kind, h.code)]?.price ?? h.avg;
        /** 추가 매수·매도 칸 처음 값: 가격 = 현재가, 날짜 = 오늘, 미국 환율 = 기준 환율 (수량은 비워요) */
        const freshTrade = (h) => ({ date: today(), price: textOf(priceNow(h)), qty: '', fx: h.kind === 'us' ? textOf(getFx()) : '' });

        /** 추가 매수·매도 칸 값 확인 → { price, qty, fx, date } 또는 { error } */
        function readTrade(h, mode) {
            const price = parseNumber(tradeValues.price);
            let qty = parseNumber(tradeValues.qty);
            const fxText = (tradeValues.fx ?? '').trim();
            const fx = fxText ? parseNumber(fxText) : getFx();
            if (!(price > 0)) return { error: `${mode === 'buy' ? '매수가' : '매도가'}를 넣어 주세요` };
            if (mode === 'sell' && !(qty > 0)) qty = h.qty;   // 비우면 전량
            if (!(qty > 0)) return { error: '수량을 넣어 주세요' };
            if (h.kind === 'kr' && !Number.isInteger(qty)) return { error: '국내 주식 수량은 정수로 넣어 주세요' };
            if (mode === 'sell' && qty > h.qty + 1e-9) return { error: `보유 수량(${textOf(h.qty)}주)보다 많이 팔 수 없어요` };
            if (h.kind === 'us' && !(fx > 0)) return { error: '환율을 확인해 주세요' };
            if (!/^\d{4}-\d{2}-\d{2}$/.test(tradeValues.date ?? '')) return { error: '날짜를 넣어 주세요' };
            return { price, qty, fx: h.kind === 'us' ? fx : null, date: tradeValues.date };
        }

        /** 펼친 칸의 탭과 입력칸 (view.js listHtml이 펼친 종목에 대해 불러요) */
        const detailBody = (r) => {
            const h = r.h;
            const fx = getFx();
            let body;
            if (detailMode === 'edit') {
                body = formHtml(h, editValues, { mode: 'edit', fx, error: editError, fxPending: fxLoading && !hasFx() })
                    + '<p class="pf-foot-note pf-edit-note">잘못 넣은 값을 바로잡을 때 써요. 실제로 사고판 건 [추가 매수]·[매도 기록]으로 남기세요. 고친 내용은 매매 기록에 "고침"으로 남아요.</p>';
            } else {
                const v = readTrade(h, detailMode);
                const filled = !v.error && (detailMode === 'sell' || parseNumber(tradeValues.qty) > 0);
                // 수량을 넣었는데 맞지 않으면(보유보다 많이 팖, 국내 소수 수량) [저장]을 누르기 전에 바로 알려줘요
                const liveError = v.error && String(tradeValues.qty ?? '').trim() && !v.error.endsWith('넣어 주세요') ? v.error : '';
                const error = tradeError || liveError;
                if (detailMode === 'buy') {
                    body = buyFormHtml(h, tradeValues, filled ? afterBuy(h, v, fx) : null, { error, fx });
                } else {
                    body = sellFormHtml(h, tradeValues, filled ? sellResult(h, v, store.getSettings(), etfOf, fx) : null, { error, fx });
                }
            }
            return detailTabsHtml(detailMode) + body;
        };

        /* ---------- 그리기 ---------- */

        const drawForm = () => {
            morph(slot('form'), picked ? formHtml(picked, addValues, { mode: 'add', fx: getFx(), error: addError, fxPending: fxLoading && !hasFx() }) : '');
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
                morph(slot('chart'), chartHtml(ev, { tab: ui.chartTab, by: ui.by, sectorOf: sectorOfH, sectorStatus: perfNow()?.status ?? 'loading' }));
                morph(slot('fx'), ev.total.usCount ? fxLineHtml(fx, getFxSource()) : '');
                const rows = sortRows(ev.rows, ui.sort, openId ? order : null);
                order = rows.map(r => r.h.id);
                const settings = store.getSettings();
                morph(slot('list'), listHtml(ev, { rows, sort: ui.sort, openId, fx, etfOf, etfRate: wonPrecise(settings.etfTax), detailBody, sectorOf: sectorOfH }));
                // 지금 팔면? (체크를 끄지 않은 종목 → 수량)
                const pick = {};
                for (const h of holdings) {
                    if (ui.sellOff.includes(h.id)) continue;
                    const q = parseNumber(ui.sellQty[h.id]);
                    pick[h.id] = q > 0 ? q : null;
                }
                // 올해 이미 실현한 해외 손익 = 매매 기록의 미국 매도 + 직접 넣은 몫 (이 앱 밖에서 판 것)
                const recordedUs = realizedOf(store.getTrades(), String(new Date().getFullYear())).us;
                const res = simulateSell(ev.rows, pick, { ...settings, realizedUs: settings.realizedUs + recordedUs }, etfOf, fx);
                syncRealized(settings);
                morph(slot('sell'), sellHtml(ev, res, { pick, qtyText: ui.sellQty, settings, realizedText, realizedLoss, rows, recordedUs }));
                syncSettingInputs(settings);
            }
            if (!holdings.length) morph(slot('sell'), '');
            drawHistory();
            drawDividend();
            drawLog();
            morph(slot('backup'), backupHtml({ holdings: holdings.length, trades: store.getTrades().length, keep: persistState() }));
            morph(slot('undo'), removed ? undoHtml(removed.text) : '');
        };

        /** 보유 종목의 트레이딩뷰 이름들 (가정 성과용) */
        const perfTickers = () => store.getHoldings().map(tickerOf);

        /** 자산 추이 카드: 날마다 기록 차트 + 지금 구성 그대로였다면 (코스피·S&P500 비교) */
        const drawHistory = () => {
            const holdings = store.getHoldings();
            const history = store.getHistory();
            if (!holdings.length && !history.length) return morph(slot('history'), '');
            let wi = null, bench = null, fxMissing = false;
            const tickers = perfTickers();
            const key = [...new Set(tickers)].sort().join(',');
            const c = perfFor(key);
            if (holdings.length && !c && isOnline()) loadPerf(tickers, draw);   // 처음 한 번 (실패하면 [다시 시도]로만)
            if (c?.status === 'ok' && holdings.length) {
                const ev = evaluate(holdings, store.getQuotes(), getFx());
                wi = whatIf(ev.rows, c.perf, tickerOf, c.fxRows);
                fxMissing = !c.fxRows && holdings.some(h => h.kind === 'us');
                bench = Object.fromEntries(BENCH.map(([t, name]) => {
                    const p = c.perf.get(t);
                    return [name, p ? Object.fromEntries(PERIODS.map(([k, , col]) => [k, typeof p[col] === 'number' ? p[col] : null])) : null];
                }));
            }
            morph(slot('history'), historyHtml(inRange(history, ui.histRange), {
                mode: ui.histMode, range: ui.histRange, total: history.length,
                whatIf: holdings.length ? wi : [], bench, fxMissing,
                perfStatus: holdings.length ? (c?.status ?? 'loading') : 'none',
            }));
        };

        /** 예상 배당 카드 (배당 자료는 가정 성과와 같은 트레이딩뷰 요청으로 받아요) */
        const drawDividend = () => {
            const holdings = store.getHoldings();
            if (!holdings.length) return morph(slot('dividend'), '');
            const c = perfFor([...new Set(perfTickers())].sort().join(','));
            const settings = store.getSettings();
            const fx = getFx();
            // 국내 주식은 네이버 주당 배당금으로도 계산할 수 있어서, 트레이딩뷰를 못 받아도(받는 중이어도) 보여줘요
            const tv = c?.status === 'ok' ? c.perf : null;
            const res = tv || holdings.every(h => h.kind === 'kr' && h.market !== 'E')
                ? dividendsOf(evaluate(holdings, store.getQuotes(), fx).rows, store.getQuotes(), tv, tickerOf, fx, settings)
                : null;
            morph(slot('dividend'), dividendHtml(res, { tab: ui.divTab, status: c?.status ?? 'loading', settings }));
        };

        /** 매매 기록 · 실현 손익 카드 */
        const drawLog = () => {
            const all = store.getTrades();
            if (!all.length && !store.getHoldings().length) return morph(slot('log'), '');
            const thisYear = String(new Date().getFullYear());
            const years = [...new Set([thisYear, ...all.map(t => t.date?.slice(0, 4)).filter(Boolean)])].sort().reverse();
            const codes = [...new Map(all.map(t => [`${t.kind}:${t.code}`, t.name])).entries()];
            if (ui.logCode && !codes.some(([k]) => k === ui.logCode)) ui.logCode = '';
            const list = all
                .filter(t => (ui.logYear === 'all' || t.date?.startsWith(ui.logYear)) && (!ui.logCode || `${t.kind}:${t.code}` === ui.logCode))
                .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || b.at - a.at);
            const s = store.getSettings();
            const sum = realizedOf(all, ui.logYear);
            const usYear = realizedOf(all, thisYear).us + s.realizedUs;
            morph(slot('log'), logHtml(list, {
                year: ui.logYear, code: ui.logCode, years, codes, sum, total: all.length,
                manual: s.realizedUs,
                usTax: Math.max(0, usYear - s.usDeduction) * (s.usTax / 100),
            }));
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
                        dps: d.dps ?? null,   // 주당 배당금 (최근 결산, 원) — 예상 배당에 써요 (ETF는 비어 있어요)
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
            // 자산 추이: 모든 종목 시세가 있으면 오늘 평가금액을 남겨요 (같은 날은 덮어써서 마지막 값)
            const snap = snapshotOf(evaluate(store.getHoldings(), store.getQuotes(), getFx()), getFx());
            if (snap) store.recordHistory(snap);
            live.loading = false;
            live.error = errors.join(' · ');
            if (Object.keys(fresh).length) live.time = Date.now();
            draw();
        }

        /** 오늘 환율 받아서 기준 환율로 (버튼, 또는 처음 열 때 한 번) */
        async function loadFx(quiet = false) {
            fxLoading = true;
            try {
                const { rate, date } = await fetchTodayFx();
                setFx(rate, date);
                if (!quiet) showToast(`${date.slice(5).replace('-', '/')} 환율 ${rate.toLocaleString('ko-KR')}원을 넣었어요`);
            } catch (err) {
                if (!quiet) showToast('오늘 환율을 받지 못했어요');
                console.warn('[포트폴리오] 환율:', err);
            }
            fxLoading = false;
            draw();
        }

        /* ---------- 담기·고치기·빼기 ---------- */

        const focusIn = (sel) => requestAnimationFrame(() => view.querySelector(sel)?.focus());

        function pick(stock, fromStockPage = false) {
            const existing = store.findHolding(stock.kind, stock.code);
            if (existing) {
                picked = null;
                openEdit(existing);
                if (!fromStockPage) showToast('이미 담겨 있어요. 아래에서 추가 매수·매도 기록·고치기를 할 수 있어요');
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
            // 미국 종목을 처음 담을 때 기준 환율이 정해지지 않았으면 오늘 환율을 받아 와요
            // (그리기 전에 시작해야 칸에 처음 값 1,300원 대신 "받는 중"이 보여요)
            if (stock.kind === 'us') autoFx();
            draw();
            focusIn('[data-form="add"] input[name="avg"]');
        }

        function openEdit(h, mode = 'buy') {
            openId = h.id;
            switchMode(mode);
        }

        /** 고치기 칸 처음 값 = 지금 보유 값 */
        const freshEdit = (h) => ({ avg: textOf(h.avg), qty: textOf(h.qty), buyFx: h.buyFx ? textOf(h.buyFx) : '' });

        /**
         * 펼친 칸의 탭 바꾸기: 칸 값을 지금 보유 값으로 다시 채우고, 입력칸을 새로 만들어요.
         * (morph는 같은 자리의 입력칸을 다시 쓰는데, 이미 친 칸은 글자가 안 바뀌어서
         *  추가 매수 칸의 "매수가"가 고치기 칸의 "평단"에 남아 보이는 문제가 있었어요)
         */
        function switchMode(mode) {
            const h = store.getHoldings().find(x => x.id === openId);
            if (!h) return draw();
            detailMode = mode;
            editValues = freshEdit(h);
            tradeValues = freshTrade(h);
            editError = '';
            tradeError = '';
            freshDetail();
            draw();
        }

        /** 펼친 칸의 입력칸을 지워서 다음 그리기 때 새로 만들게 해요 */
        function freshDetail() {
            view.querySelectorAll('.pf-item.is-open .pf-trade, .pf-item.is-open .pf-form').forEach(el => el.remove());
            slot('list').__html = '';   // 같은 HTML이어도 morph가 건너뛰지 않고 다시 맞추게
        }

        /** 추가 매수·매도 기록 저장 */
        function saveTrade(mode) {
            const h = store.getHoldings().find(x => x.id === openId);
            if (!h) return;
            const v = readTrade(h, mode);
            if (v.error) {
                tradeError = v.error;
                return draw();
            }
            const base = { date: v.date, kind: h.kind, code: h.code, name: h.name, price: v.price, qty: v.qty, ...(v.fx ? { fx: v.fx } : {}) };
            if (mode === 'buy') {
                const next = afterBuy(h, v, getFx());
                store.addTrade({ ...base, side: 'buy' });
                store.updateHolding(h.id, next);
                showToast(`추가 매수를 저장했어요 · 평단 ${h.kind === 'us' ? `$${textOf(Math.round(next.avg * 100) / 100)}` : `${textOf(Math.round(next.avg * 100) / 100)}원`}`);
            } else {
                const res = sellResult(h, v, store.getSettings(), etfOf, getFx());
                store.addTrade({ ...base, side: 'sell', qty: res.qty, realized: res.realized, fee: res.fee, tax: res.tax, avg: h.avg });
                if (res.rest > 0) {
                    store.updateHolding(h.id, { qty: res.rest });
                    showToast(`매도를 기록했어요 · 남은 ${textOf(res.rest)}주`);
                } else {
                    store.removeHolding(h.id);
                    openId = null;
                    showToast(`전량 매도를 기록했어요 · ${withEulReul(h.name)} 보유 종목에서 뺐어요`);
                }
            }
            // 보유 값이 바뀌었으니 모든 탭의 칸을 새 값으로 (고치기 칸에 옛 평단이 남아 있으면 저장할 때 되돌아가요)
            const now = store.getHoldings().find(x => x.id === h.id);
            if (now) {
                tradeValues = freshTrade(now);
                editValues = freshEdit(now);
            }
            tradeError = '';
            freshDetail();
            draw();
        }

        /** 기록 지우기 (보유 종목은 그대로) */
        async function deleteTrade(id) {
            const t = store.getTrades().find(x => x.id === id);
            if (!t) return;
            const yes = await askConfirm({
                title: '이 기록을 지울까요?',
                message: `${t.date} ${t.name} ${SIDE_NAMES[t.side]} 기록이에요.\n기록만 지워요. 보유 수량·평단은 그대로예요.`,
                ok: '지우기',
                danger: true,
            });
            if (!yes) return;
            const r = store.removeTrade(id);
            if (r) setUndo({ type: 'trade', ...r, text: `${t.name} ${SIDE_NAMES[t.side]} 기록을 지웠어요` });
        }

        function setUndo(u) {
            removed = u;
            clearTimeout(undoTimer);
            undoTimer = setTimeout(() => { removed = null; draw(); }, UNDO_MS);
            draw();
        }

        /** 백업 파일을 골랐을 때: 검사 → 확인 → 통째로 바꾸기 */
        async function loadBackupFile(file) {
            return applyBackup(() => readBackup(file));
        }

        /** 백업 붙여넣기: 글자 칸 → 같은 검사·확인 */
        async function pasteBackup() {
            const text = await askText({
                title: '백업 붙여넣기',
                message: '다른 기기에서 [백업 복사]한 글자를 그대로 붙여 넣으세요.',
                ok: '불러오기',
                placeholder: '{"app":"jireh-portfolio", …',
            });
            if (text == null) return;
            return applyBackup(() => readBackupText(text));
        }

        /** 백업(파일·글자 공용)을 검사하고, 확인을 받아 통째로 바꿔요 */
        async function applyBackup(read) {
            let b;
            try {
                b = await read();
            } catch (err) {
                return askConfirm({ title: '불러오지 못했어요', message: `${err.message}\n지금 포트폴리오는 그대로예요.`, ok: '확인', cancel: null });
            }
            const when = b.savedAt ? new Date(b.savedAt).toLocaleString('ko-KR') : '알 수 없음';
            const yes = await askConfirm({
                title: '백업으로 바꿀까요?',
                message: `지금: ${store.getHoldings().length}종목 · 기록 ${store.getTrades().length}개\n백업: ${b.holdings}종목 · 기록 ${b.trades}개 (${when} 저장)\n지금 포트폴리오는 백업 내용으로 통째로 바뀌어요.`,
                ok: '바꾸기',
                danger: true,
            });
            if (!yes) return;
            store.replaceAll(b.data);
            requestPersist().then(draw);   // 불러온 데이터도 오래 보관 요청 (불러오기도 사용자가 누른 동작)
            openId = null;
            picked = null;
            removed = null;
            live.time = 0;
            showToast(`백업을 불러왔어요 · ${b.holdings}종목`);
            load();
        }

        function add() {
            const r = readForm(addValues, picked.kind === 'us');
            if (r.error) {
                addError = r.error;
                return drawForm();
            }
            const s = picked;
            store.addHolding({ ...stockOf(s), qty: r.qty, avg: r.avg, buyFx: r.buyFx });
            // 담기도 매수 기록으로 남겨요 (평단을 매수가로, 날짜는 오늘 — 기록 카드에서 지울 수 있어요)
            store.addTrade({ date: today(), side: 'buy', kind: s.kind, code: s.code, name: s.name, price: r.avg, qty: r.qty,
                ...(s.kind === 'us' ? { fx: r.buyFx ?? getFx() } : {}) });
            showToast(`${withEulReul(s.name)} 담았어요`);
            // 사용자가 [담기]를 누른 순간 "오래 보관"을 요청해요 (이미 보호됐으면 묻지 않아요)
            requestPersist().then(draw);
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
            // 칸 글자가 처음 채운 글자 그대로면 보유 값을 그대로 써요.
            // (평단 143,333.333…은 칸에 143,333.3333으로 보여서, 숫자로 비교하면 안 바꿨는데도 달라 보이고 값이 깎여요)
            const orig = freshEdit(h);
            if (editValues.avg === orig.avg) r.avg = h.avg;
            if (editValues.qty === orig.qty) r.qty = h.qty;
            if (h.kind === 'us' && (editValues.buyFx ?? '') === orig.buyFx) r.buyFx = h.buyFx ?? null;
            const same = (a, b) => Math.abs((a ?? 0) - (b ?? 0)) < 1e-9;
            if (same(r.avg, h.avg) && same(r.qty, h.qty) && same(r.buyFx, h.buyFx)) {
                return showToast('바뀐 값이 없어요');
            }
            // 고친 것도 "고침" 기록으로 남겨요 (기록과 보유 수량·평단이 어긋나 보이지 않게, 실현 손익에는 안 들어가요)
            store.addTrade({
                date: today(), side: 'edit', kind: h.kind, code: h.code, name: h.name,
                price: r.avg, qty: r.qty,
                before: { avg: h.avg, qty: h.qty, buyFx: h.buyFx ?? null },
                after: { avg: r.avg, qty: r.qty, buyFx: r.buyFx ?? null },
            });
            store.updateHolding(h.id, { avg: r.avg, qty: r.qty, buyFx: r.buyFx });
            showToast('고쳤어요 · 매매 기록에 "고침"으로 남겼어요');
            openId = null;
            draw();
        }

        function remove() {
            const r = store.removeHolding(openId);
            openId = null;
            if (r) setUndo({ type: 'holding', ...r, text: `${withEulReul(r.item.name)} 뺐어요` });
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
            if (t.matches('[data-trade]')) {
                if (t.type !== 'date') formatInput(t);
                tradeValues = { ...tradeValues, [t.dataset.trade]: t.value };
                tradeError = '';
                return draw();   // 미리 보기 (평단·실현 손익)
            }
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
            if (e.key === 'Enter' && e.target.matches('[data-trade]')) {
                e.preventDefault();
                return saveTrade(detailMode);
            }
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
            } else if (t.matches('[data-sector]')) {
                // 섹터 직접 지정 (자동과 같은 걸 고르면 직접 지정을 지워요)
                const h = store.getHoldings().find(x => x.id === t.dataset.sector);
                if (h) store.updateHolding(h.id, { sector: t.value && t.value !== sectorOf({ ...h, sector: undefined }, perfNow()?.perf?.get(tickerOf(h)) ?? null, etfTabs?.get(h.code)).auto ? t.value : undefined });
            } else if (t.matches('[data-log-code]')) {
                ui.logCode = t.value;
                remember();
                draw();
            } else if (t.matches('[data-backup-file]')) {
                const file = t.files?.[0];
                t.value = '';   // 같은 파일을 다시 골라도 change가 오게
                if (file) loadBackupFile(file);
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
            const secAuto = t('[data-sector-auto]');
            if (secAuto) return store.updateHolding(secAuto.dataset.sectorAuto, { sector: undefined });
            const etfAuto = t('[data-etf-auto]');
            if (etfAuto) return store.updateHolding(etfAuto.dataset.etfAuto, { etfTax: undefined });
            if (t('[data-add]')) return add();
            if (t('[data-cancel]')) { picked = null; return draw(); }
            if (t('[data-save]')) return save();
            if (t('[data-remove]')) return remove();
            const mode = t('[data-mode]');
            if (mode) return switchMode(mode.dataset.mode);
            const tsave = t('[data-trade-save]');
            if (tsave) return saveTrade(tsave.dataset.tradeSave);
            const tdel = t('[data-trade-del]');
            if (tdel) return deleteTrade(tdel.dataset.tradeDel);
            const dt = t('[data-div-tab]');
            if (dt) { ui.divTab = dt.dataset.divTab; remember(); return draw(); }
            const hm = t('[data-hist-mode]');
            if (hm) { ui.histMode = hm.dataset.histMode; remember(); return draw(); }
            const hr = t('[data-hist-range]');
            if (hr) { ui.histRange = hr.dataset.histRange; remember(); return draw(); }
            if (t('[data-perf-retry]')) return loadPerf(perfTickers(), draw, true);
            const ly = t('[data-log-year]');
            if (ly) { ui.logYear = ly.dataset.logYear; remember(); return draw(); }
            if (t('[data-backup-save]')) {
                downloadBackup();
                return showToast('백업 파일을 저장했어요');
            }
            if (t('[data-backup-load]')) return view.querySelector('[data-backup-file]').click();
            if (t('[data-backup-paste]')) return pasteBackup();
            if (t('[data-keep-request]')) {
                return requestPersist().then((st) => {
                    draw();
                    showToast(st === 'yes' ? '이 기기에 오래 보관하도록 허용됐어요' : '브라우저가 아직 허용하지 않았어요. 자주 열거나 북마크하면 허용될 수 있어요');
                });
            }
            if (t('[data-backup-copy]')) {
                return copyBackup().then(({ ok, text }) => (ok
                    ? showToast('백업을 복사했어요. 다른 기기에서 [백업 붙여넣기]에 붙여 넣으세요')
                    : showText({ title: '백업 복사', message: '자동으로 복사하지 못했어요. 아래 글자를 모두 골라 직접 복사해 주세요.', text, onCopy: () => store.recordBackup('', 'copy') })));
            }
            if (t('[data-undo]')) {
                if (removed?.type === 'trade') store.restoreTrade(removed);
                else if (removed) store.restoreHolding(removed);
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

        // 오래 보관(persist) 상태는 확인만 해요 (요청은 [담기]·불러오기처럼 사용자가 누를 때)
        checkPersist().then(draw);

        // 처음: 30초 안에 받은 시세가 있으면 그대로, 아니면 새로 받기
        if (store.getHoldings().some(h => h.kind === 'us')) autoFx();
        if (Date.now() - live.time > AUTO_REFRESH_MS) load();
        else draw();

        // 종목 정보에서 "포트폴리오에 담기 / 보기"로 왔으면: 담기 칸을 열거나, 담긴 종목을 펼쳐요
        const incoming = ctx.received?.payload?.stock;
        if (incoming) {
            pick(incoming, true);
            requestAnimationFrame(() => {
                const el = view.querySelector('[data-form="add"]') ?? view.querySelector('.pf-item.is-open');
                el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
            });
        }
    },
};
