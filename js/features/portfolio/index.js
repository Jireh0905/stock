/**
 * portfolio/index.js — 포트폴리오 (국내·미국 종목을 한 바구니에 담고 평가)
 *
 * 파일 나눔
 *   core/portfolio-store.js ... 이 기기에 저장 (localStorage)
 *   calc.js ................... 원화로 합친 평가 계산 (화면과 떨어진 순수 계산)
 *   charts.js ................. 비중 도넛 · 손익 막대
 *   view.js ................... 카드 HTML
 *   sell.js / sell-view.js .... "지금 팔면?" 매도 시뮬레이션 (수수료·거래세·과세 ETF·해외 양도세 합산)
 *   rebalance.js / rebalance-view.js .. 비중 맞추기 (목표 % → 무엇을 몇 주 팔고 살지, [사고팔기 | 추가 입금만])
 *   etf-tax.js ................ 국내 ETF 과세 자동 분류 (네이버 ETF 분류 번호 + 이름)
 *   trade.js / trade-view.js .. 추가 매수·매도 기록, 매매 기록·실현 손익 카드
 *   backup.js ................. 백업 파일 저장·불러오기
 *   history.js / history-view.js / perf-data.js .. 자산 추이 (날마다 기록) · 지금 구성 그대로였다면 (가정 성과, 코스피·S&P500 비교)
 *   dividend.js / dividend-view.js ................ 예상 연 배당금 (세전·세후·수익률·월별 추정)
 *   assets.js / assets-view.js / asset-quotes.js .. 주식 외 자산 (펀드·CMA·채권·금·코인·예금·적금) — 합계·비중·추이에만 더해요
 *   index.js .................. 화면 연결 · 시세 받기 · 자동 갱신 (이 파일)
 *
 * 시세: 국내는 네이버(core/naver.js, 모든 종목 한 번에), 미국은 트레이딩뷰(15분 지연, 한 번에).
 *   국내는 하나라도 거래 중이면(NXT 포함) 30초마다, 미국은 1분마다 새로 받아요. 금·코인(주식 외 자산)은 밤·주말에도 1분마다.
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
import { isOnline, onNetworkChange, netFetch } from '../../core/network.js';
import { targetsFrom } from '../famous/compare.js';
import { pickTools } from '../famous/picks.js';
import { getFx, getFxSource, setFx, hasFx, onReset } from '../../core/session.js';
import { fetchTodayFx, inputText } from '../../core/market.js';
import { fxOnDate, fxDateError, averageFx, fxDateLabel } from '../../core/fx-history.js';
import { parseNumber } from '../../core/format.js';
import { formatInput } from '../../core/number-input.js';
import { morph } from '../../core/morph.js';
import { showToast } from '../../core/toast.js';
import { evaluate, sortRows, SORTS } from './calc.js';
import { noticeHtml, recoverHtml, fxLineHtml, formHtml, summaryHtml, chartHtml, listHtml, emptyHtml, undoHtml, withEulReul, signedShortKrw, shortKrw } from './view.js';
import { SECTIONS, isFolded, foldedHtml, navHtml } from './fold.js';
import { simulateSell } from './sell.js';
import { sellHtml, settingText } from './sell-view.js';
import { itemsOf, rebalance, costsOf, worstOf, fillCurrent, fillEqual } from './rebalance.js';
import { rebalanceHtml, targetText, driftText } from './rebalance-view.js';
import { etfTaxOf } from './etf-tax.js';
import { won, wonPrecise } from '../../core/format.js';
import { askConfirm, askText, showText } from '../../core/confirm-dialog.js';
import { persistState, checkPersist, requestPersist } from '../../core/storage-guard.js';
import { splitResult, splitFactor, toNow, afterBuy, sellResult, today, realizedOf, replayTrades } from './trade.js';
import { detailTabsHtml, buyFormHtml, sellFormHtml, splitFormHtml, splitName, logHtml, backupHtml } from './trade-view.js';
import { downloadBackup, downloadRaw, readBackup, readBackupText, copyBackup } from './backup.js';
import { snapshotOf, inRange, whatIf, PERIODS, MODES, RANGES } from './history.js';
import { historyHtml } from './history-view.js';
import { loadPerf, perfFor, tickerOf, BENCH, loadBackfill } from './perf-data.js';
import { stockEvents, earliestOf, backfillHistory, anchorDates } from './backfill.js';
import { hasRelay } from '../../core/price-relay.js';
import { ensureMany, SYNC_KEY } from '../../core/price-history.js';
import { dividendsOf } from './dividend.js';
import { dividendHtml } from './dividend-view.js';
import { sectorOf } from './sector.js';
import { parseHoldings, parseTrades, parseTradeHistory, looksLikeTrades, normalize, guessValueKind } from './paste-import.js';
import { pasteHtml } from './paste-view.js';
import { evaluateAssets, mergeTotals, readAsset, textsOf, assetQuoteKey } from './assets.js';
import { assetsHtml, assetFormHtml } from './assets-view.js';
import { loadAssetQuotes } from './asset-quotes.js';

const AUTO_REFRESH_MS = 30 * 1000;
/** 매매 기록 종류 이름 */
const sideName = (t) => (t.side === 'split' ? splitName(t) : { buy: '매수', sell: '매도', edit: '고침' }[t.side]);
const UNDO_MS = 6000;

/**
 * 시세 받기 상태 (모듈 변수라 다른 화면에 다녀와도 남아요)
 * got: 이 창에서 실제로 받은 시세 { 'kr:005930' → 받은 날 } — 오늘 기록은 오늘 받은 시세로만 남겨요 (recordToday)
 */
const live = { loading: false, error: '', time: 0, got: new Map() };
/** 이 창에서 오늘 환율을 자동으로 받아 봤는지 (한 번만). "지금 모두 초기화"로 기준 환율이 처음 값이 되면 다시 받아요 */
let fxTried = false;
onReset(() => { fxTried = false; });
/** 오늘 환율을 받는 중 (처음 값 1,300원이 잠깐 보이지 않게, 담기 칸에 "받는 중"으로) */
let fxLoading = false;
/** 국내 ETF 분류 번호 (종목 목록에서, 코드 → 번호). 받기 전에는 null → 이름으로 짐작 */
let etfTabs = null;
/** 유명 포트폴리오 목록 [{ id, name }] (비중 맞추기 [유명 포트폴리오 비율로] 고르기). 받기 전·못 받으면 null */
let famousList = null;
let famousLoading = false;

/** 보유 종목 → 검색·종목 정보에서 쓰는 종목 모양 */
const stockOf = (h) => (h.kind === 'us'
    ? { kind: 'us', code: h.code, name: h.name, en: h.en, exchange: h.exchange, type: h.type }
    : { kind: 'kr', code: h.code, name: h.name, market: h.market });

/** 시각(ms) → 내 기기 날짜 'YYYY-MM-DD' */
const dayOf = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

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
    name: '내 포트폴리오',
    shortName: '내 포트폴리오',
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
        // 순서: 휴대폰은 한 줄로 요약 → 종목 담기(열었을 때) → 보유 종목 → 주식 외 자산 → 한눈에 보기 → 비중 맞추기 → 자산 추이 → 배당 → 기록 → 지금 팔면? → 백업
        //       (pf-col을 display: contents로 풀고 CSS order로 섞어요)
        //       넓은 화면은 왼쪽(요약·한눈에·비중 맞추기·추이·배당) / 오른쪽(담기·보유·주식 외·기록·매도·백업) 두 칸
        // 종목 담기 칸(검색)은 보유 종목 카드의 [+ 담기]로 열어요. 검색 칸은 한 번 만들어 계속 쓰려고
        // 다시 그리는 카드(보유 종목) 밖에 따로 둬요 (다시 그리면 검색 칸이 지워져서).
        view.innerHTML = `
            <div class="pf-page">
                <div data-slot="nav"></div>
                <div data-slot="warn"></div>
                <div class="pf-grid">
                    <div class="pf-col">
                        <div data-slot="summary" data-sec="summary"></div>
                        <div data-slot="fx"></div>
                        <div data-slot="chart" data-sec="chart"></div>
                        <div data-slot="rebal" data-sec="rebal"></div>
                        <div data-slot="history" data-sec="history"></div>
                        <div data-slot="dividend" data-sec="dividend"></div>
                    </div>
                    <div class="pf-col">
                        <section class="card st-search pf-add" hidden>
                            <div class="pf-card-head">
                                <h2 class="card-title">종목 담기</h2>
                                <button type="button" class="text-btn" data-add-close>닫기</button>
                            </div>
                            <div data-slot="paste"></div>
                            <div data-search></div>
                            <div data-slot="form"></div>
                            <button type="button" class="pf-link pf-asset-link" data-asset-jump>펀드·CMA·채권·금·코인·예금·적금은 [주식 외 자산]에 담아요 →</button>
                        </section>
                        <div data-slot="list" data-sec="list"></div>
                        <div data-slot="assets" data-sec="assets"></div>
                        <div data-slot="log" data-sec="log"></div>
                        <div data-slot="sell" data-sec="sell"></div>
                        <div data-slot="backup" data-sec="backup"></div>
                    </div>
                </div>
                <div data-slot="notice"></div>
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
            cur: ctx.inputs?.cur && typeof ctx.inputs.cur === 'object' ? ctx.inputs.cur : {},             // 미국 가격 칸 [$ | ₩]: { avg, buy, sell }
            rebalMode: ctx.inputs?.rebalMode === 'cash' ? 'cash' : 'trade',                               // 비중 맞추기: 사고팔기·추가 입금만
            rebalCash: typeof ctx.inputs?.rebalCash === 'string' ? ctx.inputs.rebalCash : '',              // 비중 맞추기: 추가 입금 글자
        };
        const remember = () => ctx.saveInputs({ ...ui });
        /**
         * 비중 맞추기 설정(<details>)을 펼쳤는지. 다시 그리기(morph)는 펼친 상태를 그대로 두지만(ee7b096),
         * 카드를 접었다 펴거나 종목이 생겨 카드가 새로 만들어질 때도 펼친 채로 보이게 기억해 HTML에 같이 그려요.
         */
        let rebalSetOpen = false;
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
        /**
         * 비중 맞추기 목표 % 칸·허용 범위 칸도 수수료·세율 칸과 같은 방식: 저장된 값과 다르면(커서가 없는 칸만) 저장된 값으로
         * (다른 탭에서 바꾸거나 백업을 불러오거나 [지금 비중으로 채우기]를 눌렀을 때. 치는 중인 칸은 그대로)
         */
        const syncRebalInputs = (targets, rebal) => {
            view.querySelectorAll('[data-target]').forEach(input => {
                if (input === document.activeElement) return;
                const want = targets[input.dataset.target];
                const now = parseNumber(input.value);
                if (Number.isFinite(want) ? now !== want : input.value !== '') input.value = targetText(want);
            });
            const tol = view.querySelector('[data-rebal-tol]');
            if (tol && tol !== document.activeElement && parseNumber(tol.value) !== rebal.tolerance) tol.value = targetText(rebal.tolerance);
        };
        /** 사려는 종목(후보)과 그 시세 (비중 맞추기에 0주로 들어가요) */
        const pickRows = () => {
            const quotes = store.getQuotes();
            return store.getPicks().map(p => ({ p, q: quotes[store.quoteKey(p.kind, p.code)] ?? null }));
        };
        /** 비중 맞추기 범위 안 항목 (draw와 [채우기] 버튼이 같이 써요) */
        const rebalBase = () => {
            const fx = getFx();
            return itemsOf(evaluate(store.getHoldings(), store.getQuotes(), fx).rows,
                evaluateAssets(store.getAssets(), store.getQuotes(), fx, today()).rows, store.getRebal().scope, fx, pickRows());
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
        let rebalApplied = null;      // 유명 포트폴리오 비율로 목표를 바꿨을 때 { name, before, beforePicks } (비중 맞추기 카드의 되돌리기 줄)
        let undoTimer = 0;
        let detailMode = 'buy';       // 펼친 칸의 탭: 'buy' 추가 매수 · 'sell' 매도 기록 · 'split' 분할·병합 · 'edit' 고치기
        let tradeValues = {};         // 추가 매수·매도 칸 글자 { date, price, qty, fx, fxAuto, fxNote }
        let tradeError = '';
        // 주식 외 자산 칸: assetOpen = 'new'(새로 담기) | 자산 id(펼쳐서 고치기) | null
        let assetOpen = null;
        // 자산 고치기 칸을 연 동안 지킬 자산 순서 (id 목록). 칸을 닫으면 null → 다시 금액순
        let assetOrder = null;
        let assetType = 'value';
        let assetValues = {};
        let assetError = '';

        /**
         * 매수일 환율 찾기 상태 (담기·고치기 칸마다 따로, 미국 종목)
         *   date: 한 번에 산 날 · split: 나눠 산 칸을 펼쳤는지 · rows: 나눠 산 줄 { date, amt, rate?, fxDate? }
         *   note·warn: 칸 아래 안내 글자 · busy: 받는 중
         */
        const freshHelp = () => ({ date: '', split: false, rows: [{ date: '', amt: '' }, { date: '', amt: '' }], note: '', warn: false, busy: false });
        const fxHelp = { add: freshHelp(), edit: freshHelp() };
        const FX_CAVEAT = '유럽중앙은행 기준이라 국내 은행 고시 환율과 몇 원 다를 수 있고, 환전 수수료는 빠져 있어요.';

        /** 지금 시세 (없으면 평단) */
        const priceNow = (h) => store.getQuotes()[store.quoteKey(h.kind, h.code)]?.price ?? h.avg;
        /**
         * 추가 매수·매도 칸 처음 값: 가격 = 현재가, 날짜 = 오늘, 미국 환율 = 기준 환율 (수량은 비워요)
         * fxAuto: 환율 칸을 직접 고치지 않았으면 날짜를 바꿀 때 그날 환율로 채워요 · fxNote: 환율 칸 아래 안내
         */
        const freshTrade = (h) => ({ date: today(), price: textOf(priceNow(h)), qty: '', fx: h.kind === 'us' ? textOf(getFx()) : '', fxAuto: true, fxNote: '', splitFrom: '1', splitTo: '', splitQty: '', splitAvg: '' });

        /**
         * 추가 매수·매도 칸 값 확인 → { price, qty, fx, date, factor, now } 또는 { error }
         * now: 지금 주식 수 기준 { price, qty, fx } — 분할·병합 전 날짜면 그때 가격·수량에 비율(factor)을 곱해 보유에 이어요
         */
        function readTrade(h, mode) {
            const price = parseNumber(tradeValues.price);
            let qty = parseNumber(tradeValues.qty);
            const fxText = (tradeValues.fx ?? '').trim();
            const fx = fxText ? parseNumber(fxText) : getFx();
            if (!(price > 0)) return { error: `${mode === 'buy' ? '매수가' : '매도가'}를 넣어 주세요` };
            const factor = splitFactor(store.getTrades(), h.kind, h.code, tradeValues.date || today());
            const all = mode === 'sell' && !(qty > 0);   // 비우면 전량
            if (all) qty = h.qty / factor;
            if (!(qty > 0)) return { error: '수량을 넣어 주세요' };
            if (h.kind === 'kr' && !all && !Number.isInteger(qty)) return { error: '국내 주식 수량은 정수로 넣어 주세요' };
            if (mode === 'sell' && qty * factor > h.qty + 1e-6) return { error: `보유 수량(${textOf(h.qty / factor)}주)보다 많이 팔 수 없어요` };
            if (h.kind === 'us' && !(fx > 0)) return { error: '환율을 확인해 주세요' };
            if (!/^\d{4}-\d{2}-\d{2}$/.test(tradeValues.date ?? '')) return { error: '날짜를 넣어 주세요' };
            if (tradeValues.date > today()) return { error: '날짜는 오늘이나 그 전으로 골라 주세요' };
            const rec = { price, qty, fx: h.kind === 'us' ? fx : null };
            return { ...rec, date: tradeValues.date, factor, now: toNow(rec, factor) };
        }

        /**
         * 분할·병합 칸 값 확인 → { split, res, after, fixed } 또는 { error }
         * res: 계산한 값 · after: 저장할 값 (직접 넣은 수량·평단이 있으면 그 값) · fixed: 직접 넣었거나 기록만으로 확실하지 않음
         */
        function readSplit(h) {
            const from = parseNumber(tradeValues.splitFrom);
            const to = parseNumber(tradeValues.splitTo);
            if (!(from > 0) || !(to > 0)) return { error: '분할·병합 전과 후의 주식 수를 넣어 주세요' };
            if (from === to) return { error: '전과 후의 주식 수가 같아요' };
            const date = tradeValues.date ?? '';
            if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: '날짜를 넣어 주세요' };
            if (date > today()) return { error: '날짜는 오늘이나 그 전으로 골라 주세요' };
            if (store.getTrades().some(t => t.side === 'split' && t.kind === h.kind && t.code === h.code && t.date >= date)) {
                return { error: '이 날짜나 그 뒤의 분할·병합 기록이 이미 있어요. 오래된 것부터 적어 주세요' };
            }
            const split = { date, from, to };
            const res = splitResult(h, split, store.getTrades(), getFx());
            const qty = parseNumber(tradeValues.splitQty);
            const avg = parseNumber(tradeValues.splitAvg);
            const after = { qty: qty > 0 ? qty : res.qty, avg: avg > 0 ? avg : res.avg, buyFx: res.buyFx };
            if (h.kind === 'kr' && !Number.isInteger(after.qty)) return { error: '국내 주식 수량은 정수로 넣어 주세요', split, res, after };
            if (!(after.qty > 0)) return { error: '남는 수량이 1주가 안 돼요. 증권사 화면의 수량을 넣어 주세요', split, res, after };
            return { split, res, after, fixed: qty > 0 || avg > 0 || res.note === 'unsure' };
        }

        /** 펼친 칸의 탭과 입력칸 (view.js listHtml이 펼친 종목에 대해 불러요) */
        const detailBody = (r) => {
            const h = r.h;
            const fx = getFx();
            let body;
            if (detailMode === 'edit') {
                body = formHtml(h, editValues, { mode: 'edit', fx, error: editError, fxPending: fxLoading && !hasFx(), help: fxHelp.edit, cur: ui.cur })
                    + '<p class="pf-foot-note pf-edit-note">잘못 넣은 값을 바로잡을 때 써요. 실제로 사고판 건 [추가 매수]·[매도 기록]으로 남기세요. 고친 내용은 매매 기록에 "고침"으로 남아요.</p>';
            } else if (detailMode === 'split') {
                const v = readSplit(h);
                // [저장]을 누르기 전에는 계산한 값이 있을 때만 (칸을 다 안 채웠다는 말은 저장할 때)
                body = splitFormHtml(h, tradeValues, v.res ?? null, v.after ?? null, { error: tradeError || (v.error && tradeValues.splitTo && !v.error.endsWith('넣어 주세요') ? v.error : '') });
            } else {
                const v = readTrade(h, detailMode);
                const note = !v.error && v.factor !== 1 ? `그 뒤에 분할·병합이 있었어요. 그날 가격·수량을 넣으면 지금 기준(${textOf(v.now.qty)}주)으로 바꿔서 이어요.` : '';
                const filled = !v.error && (detailMode === 'sell' || parseNumber(tradeValues.qty) > 0);
                // 수량을 넣었는데 맞지 않으면(보유보다 많이 팖, 국내 소수 수량) [저장]을 누르기 전에 바로 알려줘요
                const liveError = v.error && String(tradeValues.qty ?? '').trim() && !v.error.endsWith('넣어 주세요') ? v.error : '';
                const error = tradeError || liveError;
                if (detailMode === 'buy') {
                    body = buyFormHtml(h, tradeValues, filled ? afterBuy(h, v.now, fx) : null, { error, fx, cur: ui.cur, note });
                } else {
                    body = sellFormHtml(h, tradeValues, filled ? sellResult(h, v.now, store.getSettings(), etfOf, fx) : null, { error, fx, cur: ui.cur, note });
                }
            }
            return detailTabsHtml(detailMode) + body;
        };

        /* ---------- 그리기 ---------- */

        const drawForm = () => {
            morph(slot('form'), picked ? formHtml(picked, addValues, { mode: 'add', fx: getFx(), error: addError, fxPending: fxLoading && !hasFx(), help: fxHelp.add, cur: ui.cur }) : '');
        };

        /* ---------- 미국 가격 칸 원화로 넣기 [$ ⇄ ₩] ---------- */

        /**
         * 칸 묶음별 정보: 어느 값(add/edit/trade)에, 어떤 이름으로, 어느 환율 칸을 쓰는지
         * 원화 글자는 값에 '이름Krw'로 같이 기억해요 (다시 그려도 친 글자가 그대로 보이게).
         * @param {'add' | 'edit' | 'buy' | 'sell'} kind
         */
        function curOf(kind) {
            // 캡처 글자로 담기 미리 보기 줄의 미국 평단 (과거 매수일이면 그날 환율 r.buyFx, 아니면 기준 환율로 바꿔요)
            if (kind?.startsWith('paste:')) {
                const id = kind.slice(6);
                return {
                    get: () => pasteRow(id) ?? {},
                    set: (k, v) => { const r = pasteRow(id); if (r) r[k] = v; },
                    name: 'avgText', fx: 'buyFx', key: 'paste',
                    sel: `[data-paste-row="${id}"]`,
                };
            }
            if (kind === 'add' || kind === 'edit') {
                return {
                    get: () => (kind === 'add' ? addValues : editValues),
                    set: (k, v) => { (kind === 'add' ? addValues : editValues)[k] = v; },
                    name: 'avg', fx: 'buyFx', key: 'avg',
                    sel: kind === 'add' ? '[data-form="add"]' : '.pf-item.is-open [data-form="edit"]',
                };
            }
            return {
                get: () => tradeValues,
                set: (k, v) => { tradeValues = { ...tradeValues, [k]: v }; },
                name: 'price', fx: 'fx', key: kind,
                sel: `.pf-item.is-open [data-trade-form="${kind}"]`,
            };
        }
        /** 칸이 속한 묶음 (담기·고치기 칸 = add/edit, 펼친 칸의 기록 = buy/sell) */
        const kindOf = (el) => el.closest('[data-form]')?.dataset.form ?? el.closest('[data-trade-form]')?.dataset.tradeForm
            ?? (el.closest('[data-paste-row]') ? `paste:${el.closest('[data-paste-row]').dataset.pasteRow}` : undefined);
        /** 바꿀 환율: 그 줄의 매수·매도 환율, 비어 있으면 기준 환율 */
        const rateOf = (c) => parseNumber(c.get()[c.fx]) || getFx();

        /** 원화로 넣는 중에 환율이 바뀌면(직접 고침·그날 환율·평균 환율) 원화 글자는 두고 달러를 다시 계산해요 */
        function syncKrw(kind) {
            const c = curOf(kind);
            if (ui.cur[c.key] !== 'krw') return;
            const krwAmt = parseNumber(c.get()[`${c.name}Krw`]);
            if (!(krwAmt > 0)) return;
            const text = inputText(krwAmt / rateOf(c));
            c.set(c.name, text);
            const real = view.querySelector(`${c.sel} .pf-usd`);
            if (real) real.value = text;   // 이미 친 칸은 다시 그려도 글자가 안 바뀌어서 직접 넣어요
        }

        /* ---------- 캡처 글자로 담기 (paste-import.js · paste-view.js) ---------- */

        /**
         * open: 칸을 열었는지 · text: 붙인 글자 · rows: 미리 보기 줄 · note·warn: 안내 글자
         * target: [종목 고르기]를 누른 줄 id (위 검색 칸에서 고르면 그 줄의 종목으로)
         * mode: 'hold' 보유 화면 | 'trade' 거래 내역 · date: 보유 화면 매수일 (거래 내역은 날짜를 못 읽은 건의 날짜)
         * 보유 줄: { id, raw, parsed, stock, qtyText, avgText, krwAvg, warns, tips, existing, act: 'add'|'skip'|'replace'|'same', checked }
         * 거래 내역 줄(종목마다): { id, kind: 'trade', raw, stock, recs: [건], existing, act: 'add'|'skip'|'merge'|'replace', checked, result, warns, tips }
         *   건: { id, date, side, qty, amt, cur, price, unit(종목 통화 1주 가격), on(체크), dup(매매 기록에 이미 있음), order }
         */
        const paste = { open: false, text: '', rows: [], note: '', warn: false, target: null, mode: 'hold', date: today(), fx: null, busy: false };
        let pasteSeq = 0;
        const pasteRow = (id) => paste.rows.find(r => r.id === id);
        const sameStock = (a, b) => a && b && a.kind === b.kind && a.code === b.code;

        /** 줄의 종목을 정하고 평단 통화·안내·상태를 다시 계산해요 (읽을 때, [종목 고르기]로 고를 때) */
        function setPasteStock(r, stock) {
            const p = r.parsed;
            const fx = getFx();
            r.stock = stock;
            r.warns = [];
            r.tips = [];
            r.krwAvg = null;
            let avg = p.avg;
            if (stock && avg > 0) {
                if (stock.kind === 'us' && p.cur === 'krw') {
                    r.krwAvg = avg;
                    avg /= fx;
                    r.warns.push(`원화 화면이라 기준 환율 ${wonPrecise(fx)}원으로 달러 평단을 계산했어요 (토스 원화 평단은 그날 환율로 바꾼 값). "달러로 보기" 화면 글자가 정확해요.`);
                } else if (stock.kind === 'kr' && p.cur === 'usd') {
                    avg *= fx;
                    r.warns.push('달러 금액을 기준 환율로 원화로 바꿨어요. 평단을 확인해 주세요.');
                }
            }
            const digits = stock?.kind === 'kr' ? 100 : 10000;
            r.avgText = avg > 0 ? textOf(Math.round(avg * digits) / digits) : '';
            r.avgAuto = r.avgText;      // 원화 평단에서 계산한 글자 (고치지 않았으면 매수일 환율로 다시 계산해요)
            r.buyFx = '';               // 과거 매수일의 환율 (usePasteFx)
            r.avgTextKrw = undefined;   // [$ ⇄ ₩] 원화 칸은 달러에서 다시
            r.qtyText = p.qty > 0 ? p.qty.toLocaleString('ko-KR', { maximumFractionDigits: 8 }) : '';   // 토스 소수 수량은 소수 여섯째 자리까지
            if (!(p.qty > 0) || !(avg > 0)) r.warns.push('수량·평단을 다 읽지 못했어요. 직접 넣어 주세요.');
            else if (!p.ok && !p.direct) r.warns.push('손익 %로 맞춰 보지 못했어요. 평단을 확인해 주세요.');
            if (p.price) r.tips.push('"현재가" 화면으로 읽었어요 (평가금액 = 현재가 × 수량).');
            if (p.qtyFixed) r.tips.push(`수량에 소수점이 빠져 있어서 지금 시세로 맞췄어요 (${p.qtyFixed.toLocaleString('ko-KR')} → ${textOf(p.qty)}주). 증권사 화면과 같은지 확인해 주세요.`);
            else if (p.qtyOdd) r.warns.push('수량에 소수점이 빠진 것 같아요 (평단이 너무 작아요). 증권사 화면의 수량을 보고 직접 고쳐 주세요.');
            if (stock?.kind === 'kr' && p.qty > 0 && !Number.isInteger(p.qty)) r.warns.push('국내 주식 수량은 정수예요. 수량을 확인해 주세요.');
            const dup = stock && paste.rows.some(o => o !== r && o.stock && sameStock(o.stock, stock) && paste.rows.indexOf(o) < paste.rows.indexOf(r));
            if (dup) r.warns.push('위에 같은 종목이 있어요. 하나만 담아요.');
            r.existing = stock ? store.findHolding(stock.kind, stock.code) : null;
            if (r.existing) {
                const same = Math.abs(r.existing.qty - p.qty) < 1e-6 && Math.abs(r.existing.avg - avg) <= r.existing.avg * 0.0005;
                r.act = same ? 'same' : 'skip';
            } else r.act = 'add';
            // 새 종목은 체크된 채로, 이미 담긴 종목은 [바꾸기]를 골라야 체크돼요
            r.checked = !!stock && !dup && r.act === 'add' && p.qty > 0 && avg > 0;
        }

        /** 매수일 환율이 필요한 줄: 새로 담는 미국 종목 (바꾸기는 보유 종목의 매수 환율을 그대로 둬요) */
        const pasteFxRows = () => paste.rows.filter(r => !r.kind && r.stock?.kind === 'us' && !r.existing);

        /** 매수일 환율을 줄에 적용: 원화에서 계산한 달러 평단은 그 환율로 다시 나눠요 (rate가 없으면 기준 환율) */
        function usePasteFx(rate) {
            for (const r of pasteFxRows()) {
                r.buyFx = rate > 0 ? String(rate) : '';
                if (r.krwAvg > 0 && r.avgText === r.avgAuto) {
                    r.avgText = textOf(Math.round((r.krwAvg / (rate > 0 ? rate : getFx())) * 10000) / 10000);
                    r.avgAuto = r.avgText;
                    const real = view.querySelector(`[data-paste-row="${r.id}"] .pf-usd`);
                    if (real) real.value = r.avgText;
                }
                syncKrw(`paste:${r.id}`);
            }
        }

        /** 과거 매수일이면 그날 환율을 받아 둬요 (매수일을 바꿀 때 · 읽은 뒤 · 종목을 고른 뒤 · 담기 직전) */
        async function loadPasteFx() {
            const date = paste.date;
            if (paste.mode !== 'hold' || date >= today() || fxDateError(date) || !pasteFxRows().length) {
                if (paste.fx) { paste.fx = null; usePasteFx(null); draw(); }
                return;
            }
            if (paste.fx?.date === date && paste.fx.rate) return usePasteFx(paste.fx.rate);
            const job = paste.fx = { date, busy: true };
            draw();
            try {
                const { rate, date: fxDate } = await fxOnDate(date);
                Object.assign(job, { rate, fxDate, busy: false });
            } catch (err) {
                console.warn('[포트폴리오] 매수일 환율:', date, err);
                Object.assign(job, { error: true, busy: false });
            }
            if (paste.fx !== job) return;   // 그동안 날짜를 또 바꿨어요
            usePasteFx(job.rate);
            draw();
        }
        let pasteFxTimer = 0;

        /** [읽기]: 붙인 글자 → 미리 보기 줄 */
        async function readPaste() {
            paste.text = view.querySelector('[data-paste-text]')?.value ?? paste.text;
            if (!paste.text.trim()) {
                Object.assign(paste, { note: '붙여 넣은 글자가 없어요. 캡처에서 복사한 글자를 위 칸에 붙여 넣어 주세요.', warn: true });
                return draw();
            }
            Object.assign(paste, { note: '읽는 중…', warn: false });
            draw();
            // 원화 화면이면 기준 환율로 나누니까, 아직 처음 값(1,300원)이면 오늘 환율부터 받아요
            const [kr, us] = await Promise.allSettled([loadStockList('kr'), loadStockList('us'), !hasFx() && isOnline() ? loadFx(true) : null]);
            const lists = { kr: kr.status === 'fulfilled' ? kr.value : null, us: us.status === 'fulfilled' ? us.value : null };
            // 줄을 새로 만들어요 (morph는 이미 친 칸의 글자를 바꾸지 못해서, 지난번 줄의 칸을 지워요)
            view.querySelector('.pf-paste-rows')?.remove();
            slot('paste').__html = '';
            paste.rows = [];
            paste.target = null;
            if (looksLikeTrades(paste.text)) return readTrades(lists);
            paste.mode = 'hold';
            const res = parseHoldings(paste.text, lists, store.getAliases());
            for (const p of res.rows) {
                const r = { id: `p${++pasteSeq}`, raw: p.raw, parsed: p };
                paste.rows.push(r);
                setPasteStock(r, p.stock);
            }
            // "내 기타 투자"(수량 없음) → 주식 외 자산 줄
            // 같은 이름이 둘(다른 증권사의 같은 ETF)이면 평가금액이 가까운 것끼리 짝지어요
            const usedAssets = new Set();
            for (const o of res.others ?? []) {
                const ex = store.getAssets()
                    .filter(a => a.type === 'value' && !usedAssets.has(a.id) && normalize(a.src ?? a.name) === normalize(o.raw))
                    .sort((a, b) => Math.abs(a.value - o.value) - Math.abs(b.value - o.value))[0];
                if (ex) usedAssets.add(ex.id);
                const same = ex && Math.abs(ex.value - o.value) < 0.005 && (o.cost == null || Math.abs(ex.principal - o.cost) < 0.005) && ex.cur === o.cur;
                paste.rows.push({
                    id: `p${++pasteSeq}`, kind: 'other', raw: o.raw, name: o.raw, akind: ex?.kind ?? guessValueKind(o.raw), cur: o.cur,
                    valueText: textOf(o.value) || '0', costText: textOf(o.cost ?? (ex?.principal ?? o.value)), ok: o.ok,
                    existing: ex ?? null, act: same ? 'same' : ex ? 'replace' : 'add', checked: !same,
                });
            }
            const nOther = res.others?.length ?? 0;
            const notes = [];
            if (res.rows.length) notes.push(`${res.rows.length}종목을 찾았어요. 수량·평단을 확인하고 담으세요.`);
            if (res.note) notes.push(res.note);
            else if (nOther) notes.push(`"내 기타 투자" ${nOther}개(펀드·CMA 등)는 수량이 없어서 아래에서 주식 외 자산으로 담아요.`);
            if (!lists.kr || !lists.us) notes.push('종목 목록을 다 받지 못해서 이름을 못 맞춘 종목이 있을 수 있어요.');
            Object.assign(paste, { note: notes.join(' '), warn: !res.rows.length && !nOther });
            draw();
            loadPasteFx();
            fixOddQty();
        }

        /**
         * 소수점이 빠진 수량 고치기 ("237.796392주" → "237796392주", 아이폰 글자 인식)
         * 평가금액 ÷ 지금 시세 = 대략 수량 → 10의 몇 제곱만큼 큰지 보고 나눠요 (5% 안쪽으로 맞을 때만).
         * 시세를 못 받으면 줄에 경고만 남아요 (paste-import.js의 qtyOdd).
         */
        async function fixOddQty() {
            const odd = paste.rows.filter(r => r.parsed?.qtyOdd && r.stock?.kind === 'us' && r.parsed.value > 0);
            if (!odd.length || !isOnline()) return;
            let quotes;
            try {
                quotes = await loadUsQuotes(odd.map(r => r.stock));
            } catch (err) {
                return console.warn('[포트폴리오] 수량 확인용 시세:', err);
            }
            let fixed = 0;
            for (const r of odd) {
                const price = quotes.get(r.stock.code)?.price;
                if (!(price > 0) || !paste.rows.includes(r)) continue;
                const p = r.parsed;
                const unit = p.cur === 'krw' ? price * getFx() : price;   // 원화 화면이면 시세도 원화로
                const guess = p.value / unit;
                const k = Math.round(Math.log10(p.qty / guess));
                const qty = p.qty / 10 ** k;
                if (k < 1 || Math.abs(qty - guess) > guess * 0.05) continue;
                r.parsed = { ...p, qty, avg: p.cost / qty, qtyOdd: false, qtyFixed: p.qty };
                setPasteStock(r, r.stock);
                fixed++;
            }
            if (!fixed) return;
            // 줄 칸을 새로 만들어요 (이미 그린 칸은 morph가 글자를 못 바꿔서)
            view.querySelector('.pf-paste-rows')?.remove();
            slot('paste').__html = '';
            draw();
        }

        /* ---------- 거래 내역 (건마다 날짜·매수/매도·수량·금액) ---------- */

        /** 거래 내역 글자 → 종목마다 한 줄 (건별 목록) */
        function readTrades(lists) {
            const res = parseTradeHistory(paste.text, lists, store.getAliases());
            paste.mode = 'trade';
            const groups = new Map();
            // 겹친 것 같은 똑같은 건(overlaps)도 같은 줄에 넣되 체크를 끈 채로 (진짜 두 번 거래했으면 사용자가 켜요)
            for (const x of [...res.recs, ...res.overlaps.map(o => ({ ...o, overlap: true }))]) {
                const key = x.stock ? `${x.stock.kind}:${x.stock.code}` : `?${normalize(x.raw)}`;
                if (!groups.has(key)) groups.set(key, []);
                groups.get(key).push(x);
            }
            for (const list of groups.values()) {
                list.sort((a, b) => a.seq - b.seq);   // 겹친 건도 글자 순서 자리에
                const r = {
                    id: `p${++pasteSeq}`, kind: 'trade', raw: list[0].raw,
                    recs: list.map(x => ({ ...x, id: `t${++pasteSeq}`, on: !x.overlap, order: res.desc ? -x.seq : x.seq })),
                };
                paste.rows.push(r);
                setTradeStock(r, list[0].stock);
            }
            const notes = [];
            if (res.recs.length) notes.push(`거래 내역으로 읽었어요 · ${groups.size}종목 ${res.recs.length}건. 건마다 확인하고 담으세요.`);
            if (res.note) notes.push(res.note);
            if (!lists.kr || !lists.us) notes.push('종목 목록을 다 받지 못해서 이름을 못 맞춘 종목이 있을 수 있어요.');
            Object.assign(paste, { note: notes.join(' '), warn: !res.recs.length });
            draw();
        }

        /** 건의 1주 가격을 종목 통화로 (미국 종목인데 원화 금액이면 기준 환율로 나눠요) */
        const unitOf = (x, stock) => {
            if (stock?.kind === 'us' && x.cur === 'krw') return x.price / getFx();
            if (stock?.kind === 'kr' && x.cur === 'usd') return x.price * getFx();
            return x.price;
        };

        /** 거래 내역 줄의 종목을 정해요 (읽을 때, [종목 고르기]) — 매매 기록에 이미 있는 건 표시, 기본 선택, 계산 */
        function setTradeStock(r, stock) {
            r.stock = stock;
            r.existing = stock ? store.findHolding(stock.kind, stock.code) : null;
            // 기록과 짝지은 건은 빼 가요: 같은 거래가 기록에 1건이면 붙여 넣은 같은 거래 중 1건만 "이미 있어요".
            // (같은 날 같은 가격·수량으로 진짜 두 번 산 것이 모두 빠지지 않게, 12-04 사용자 결정)
            const pool = stock ? store.getTrades().filter(t => t.kind === stock.kind && t.code === stock.code) : [];
            for (const x of r.recs) {
                x.unit = unitOf(x, stock);
                const i = pool.findIndex(t => t.side === x.side && t.date === x.date && Math.abs(t.qty - x.qty) < 1e-6
                    && Math.abs(t.price - x.unit) <= x.unit * 0.005);
                x.dup = i >= 0;
                if (i >= 0) pool.splice(i, 1);
            }
            r.act = r.existing ? 'merge' : 'add';
            calcTrade(r);
            r.checked = !!stock && activeRecs(r).length > 0;
        }

        /** 담을 건: 체크한 건 (기록 더하기면 매매 기록에 이미 있는 건 빼고), 날짜순 */
        function activeRecs(r) {
            return r.recs.filter(x => x.on && !(r.act === 'merge' && x.dup))
                .sort((a, b) => (a.date || paste.date).localeCompare(b.date || paste.date) || a.order - b.order);
        }

        /** 그 날짜 거래를 지금 주식 수로 바꾸는 배수 (분할·병합 기록이 없으면 1) */
        const factorOf = (s, date) => (s ? splitFactor(store.getTrades(), s.kind, s.code, date) : 1);
        /** 국내는 1주 미만을 빼요 (병합하면 돈으로 받아요) */
        const wholeOf = (s, qty) => (s?.kind === 'kr' ? Math.floor(qty + 1e-6) : qty);

        /** 거래 내역 줄 계산: 기록 더하기는 지금 보유에 이어서, 새로 담기·바꾸기는 0주에서 날짜순으로 */
        function calcTrade(r) {
            const s = r.stock;
            r.warns = [];
            r.tips = [];
            const base = r.act === 'merge' && r.existing ? r.existing : { kind: s?.kind ?? 'kr', qty: 0, avg: 0, buyFx: null };
            const recs = activeRecs(r).map(x => ({ x, f: factorOf(s, x.date || paste.date) }));
            r.result = replayTrades(base, recs.map(({ x, f }) => ({ side: x.side, ...toNow({ qty: x.qty, price: x.unit }, f) })), getFx());
            if (recs.some(({ f }) => f !== 1)) {
                r.result.qty = wholeOf(s, r.result.qty);
                r.tips.push('분할·병합 전 거래는 적어 둔 비율로 지금 주식 수에 맞춰 계산해요.');
            }
            if (r.result.short > 0) r.warns.push(`가진 수량보다 ${textOf(r.result.short)}주 더 판 기록이 있어요. 앞선 매수 기록이 빠진 것 같아요 (그 매도는 가진 만큼만 계산해요).`);
            if (s?.kind === 'us' && r.recs.some(x => x.cur === 'krw')) r.warns.push(`원화 금액이라 기준 환율 ${wonPrecise(getFx())}원으로 달러 가격을 계산했어요. 달러 금액이 보이는 화면이 정확해요.`);
            if (s?.kind === 'kr' && r.recs.some(x => x.cur === 'usd')) r.warns.push('달러 금액을 기준 환율로 원화로 바꿨어요. 가격을 확인해 주세요.');
            if (s?.kind === 'kr' && r.recs.some(x => !Number.isInteger(x.qty))) r.warns.push('국내 주식 수량은 정수예요. 수량을 확인해 주세요.');
            if (r.recs.some(x => !x.date)) r.warns.push('날짜를 못 읽은 건이 있어요. 위 날짜 칸의 날짜로 기록해요.');
            if (r.recs.some(x => !x.sideKnown)) r.warns.push('매수/매도를 못 읽은 건(?)은 매수로 봤어요. 확인해 주세요.');
            if (r.act === 'merge' && r.recs.some(x => x.dup)) r.tips.push('매매 기록에 이미 있는 건은 빼고 지금 보유에 이어서 계산해요.');
            if (r.act === 'replace') r.tips.push('지금 보유를 이 거래 내역만으로 다시 계산한 값으로 바꿔요 (매매 기록에 "고침"으로 남아요).');
        }

        /** 거래 내역 담기: 건마다 실제 날짜로 매수·매도 기록, 보유 종목은 날짜순으로 계산한 값 */
        async function applyTrades() {
            const todo = paste.rows.filter(r => r.kind === 'trade' && r.checked && r.stock && r.act !== 'skip' && activeRecs(r).length);
            if (!todo.length) return;
            const bad = todo.find(r => r.stock.kind === 'kr' && activeRecs(r).some(x => !Number.isInteger(x.qty)));
            if (bad) {
                Object.assign(paste, { note: `${bad.stock.name}: 국내 주식 수량은 정수예요. 수량이 이상한 건의 체크를 빼 주세요.`, warn: true });
                return draw();
            }
            if (!/^\d{4}-\d{2}-\d{2}$/.test(paste.date) || paste.date > today()) {
                Object.assign(paste, { note: '날짜 칸을 오늘이나 그 전 날짜로 넣어 주세요.', warn: true });
                return draw();
            }
            Object.assign(paste, { note: '담는 중… (미국 종목은 건마다 그날 환율을 받아요)', warn: false });
            draw();
            const g = store.dataGen();
            // 미국 종목: 건마다 그날 기준 환율 (못 받으면 지금 기준 환율)
            const fxOf = new Map();
            const usDates = [...new Set(todo.filter(r => r.stock.kind === 'us').flatMap(r => activeRecs(r).map(x => x.date || paste.date)))];
            if (isOnline()) {
                await Promise.all(usDates.map(async (dt) => {
                    try { fxOf.set(dt, (await fxOnDate(dt)).rate); } catch (err) { console.warn('[포트폴리오] 거래 내역 환율:', dt, err); }
                }));
            }
            // 환율을 받는 동안 기기 저장 데이터를 지웠거나 백업으로 바꿨으면 담지 않아요 (지운 데이터가 되살아나지 않게)
            if (g !== store.dataGen()) {
                Object.assign(paste, { note: '담는 동안 포트폴리오가 바뀌어서(기기 저장 데이터 삭제·백업 불러오기) 담지 않았어요. 다시 눌러 주세요.', warn: true });
                return draw();
            }
            const settings = store.getSettings();
            let stocks = 0;
            let count = 0;
            for (const r of todo) {
                const s = r.stock;
                const us = s.kind === 'us';
                const ex = store.findHolding(s.kind, s.code);
                let h = r.act === 'merge' && ex ? { ...ex } : { ...stockOf(s), qty: 0, avg: 0, buyFx: null };
                let converted = false;
                for (const x of activeRecs(r)) {
                    const date = x.date || paste.date;
                    const fx = us ? (fxOf.get(date) ?? getFx()) : undefined;
                    const base = { date, kind: s.kind, code: s.code, name: s.name, price: x.unit, qty: x.qty, ...(us ? { fx } : {}) };
                    // 기록은 그날 가격·수량 그대로, 보유 계산은 지금 주식 수로
                    const f = factorOf(s, date);
                    const now = { ...toNow({ price: x.unit, qty: x.qty }, f), fx };
                    if (f !== 1) converted = true;
                    // 바꾸기·새로 담기에서도 매매 기록에 이미 있는 건은 기록을 또 남기지 않아요 (계산에는 넣어요)
                    if (x.side === 'buy') {
                        h = { ...h, ...afterBuy(h, now, getFx()) };
                        if (!x.dup) { store.addTrade({ ...base, side: 'buy' }); count++; }
                    } else {
                        if (!(h.qty > 0)) continue;
                        const res = sellResult(h, now, settings, etfOf, getFx());
                        if (!x.dup) { store.addTrade({ ...base, side: 'sell', qty: res.qty / f, realized: res.realized, fee: res.fee, tax: res.tax, avg: h.avg * f }); count++; }
                        h = res.rest > 0 ? { ...h, qty: res.rest } : { ...h, qty: 0, avg: 0, buyFx: null };
                    }
                }
                const after = { qty: converted ? wholeOf(s, h.qty) : h.qty, avg: h.avg, buyFx: us ? h.buyFx ?? null : null };
                if (ex) {
                    if (r.act === 'replace') {
                        store.addTrade({ date: today(), side: 'edit', kind: ex.kind, code: ex.code, name: ex.name, price: after.avg, qty: after.qty,
                            before: { avg: ex.avg, qty: ex.qty, buyFx: ex.buyFx ?? null }, after });
                    }
                    if (after.qty > 0) store.updateHolding(ex.id, after);
                    else store.removeHolding(ex.id);
                } else if (after.qty > 0) store.addHolding({ ...stockOf(s), ...after });
                stocks++;
            }
            showToast(`${stocks}종목 · 매매 기록 ${count}건을 담았어요`);
            closePaste();
            if (isOnline()) fillHistory(true);   // 자산 추이도 그 거래 내역으로 과거를 채워요
        }

        /** 자산 추이 과거 채우기 상태 { status: 'loading' | 'ok' | 'error', note } */
        let fill = {};
        /** 채우는 중에 매매 기록이 바뀌었으면(분할 저장·되돌리기) 끝난 뒤 한 번 더 */
        let refill = false;

        /**
         * 거래 내역으로 자산 추이 채우기 (추정 기록)
         *   날짜별 종가를 받을 수 있으면(중계 서버): 종목마다 첫 거래일부터 받아 기기에 저장(이미 받은 기간은 건너뛰어요)하고,
         *     그날 실제 종가로 앱을 쓰기 전 날 + 앱을 안 연 빈 날까지 채워요.
         *   못 받으면: 첫 실제 기록보다 앞선 날만 기준점 추정으로 채워요.
         * @param {boolean} auto - 저절로 (채울 날이 없으면 조용히)
         * @param {boolean} quiet - 하루 한 번 이어 받기 (알림·기간 바꾸기 없이)
         */
        async function fillHistory(auto = false, quiet = false) {
            if (fill.status === 'loading') { refill = true; return; }
            refill = false;
            const g = store.dataGen();
            /** 기다리는 동안 화면을 떠났거나 데이터가 바뀌었으면(기기 저장 데이터 삭제·백업 불러오기) 저장하지 않고 그만둬요 */
            const gone = () => !view.isConnected || g !== store.dataGen();
            const stop = () => {
                fill = {};
                // 하루 한 번 이어 받기였으면 다음에 화면을 열 때 다시 해요
                if (quiet) { try { localStorage.removeItem(SYNC_KEY); } catch { /* 막혀 있으면 그대로 */ } }
            };
            const stocks = stockEvents(store.getTrades(), store.getHoldings());
            const assets = store.getAssets();
            const from = earliestOf(stocks, assets);
            const firstReal = store.getHistory().find(x => !x.est)?.d ?? today();
            const relay = hasRelay() && isOnline() && stocks.size > 0;
            if (!from || (!relay && from >= firstReal)) {
                if (!auto) { fill = { status: 'ok', note: `실제 기록(${firstReal})보다 앞선 매매 기록이 없어서 채울 날이 없어요.` }; draw(); }
                return;
            }
            fill = { status: 'loading', note: '' };
            draw();
            try {
                // ① 날짜별 종가 (기기에 저장, 모자란 기간만 받아요) — 5년 전보다 앞은 안 받아요
                let daily = new Map(), failed = [];
                if (relay) {
                    const far = anchorDates(today()).at(-1)[1];
                    const list = [...stocks.values()].map(s => ({ s: { kind: s.kind, code: s.code, exchange: s.exchange, name: s.name, split: s.splits.at(-1)?.date }, from: s.recs[0].date < far ? far : s.recs[0].date }));
                    ({ series: daily, failed } = await ensureMany(list, today(), (n, total) => {
                        fill = { status: 'loading', note: `날짜별 시세 받는 중 (${n}/${total}종목)` };
                        draw();
                    }));
                    if (gone()) return stop();
                }
                // ② 날짜별 종가가 있으면 어제까지 빈 날도, 없으면 첫 실제 기록 전까지만
                const before = daily.size ? today() : firstReal;
                const { perf, fxRows } = await loadBackfill([...stocks.values()], from);
                if (gone()) return stop();
                const res = backfillHistory({ stocks, assets, perf, fxRows, quotes: store.getQuotes(), fxNow: getFx(), today: today(), before, daily });
                const before0 = store.getHistory().filter(x => x.est).length;
                const n = store.setEstHistory(res.entries);
                const closeDays = store.getHistory().filter(x => x.est && x.px === 'c').length;
                const notes = [n ? `${res.entries[0]?.d ?? from}부터 ${n}일을 채웠어요${closeDays ? ` (그중 실제 종가 ${closeDays}일)` : ''}.` : '채울 날이 없었어요.'];
                if (res.cut) notes.push('5년보다 앞선 매매 기록은 5년 전 날부터 채웠어요.');
                if (failed.length) notes.push(`날짜별 시세를 못 받은 종목(기준점 추정): ${failed.join(', ')}.`);
                if (res.noPrice.length) notes.push(`시세를 못 찾아서 뺀 종목: ${res.noPrice.join(', ')}.`);
                fill = { status: 'ok', note: notes.join(' ') };
                if (n && !quiet) {
                    showToast(`자산 추이에 ${n}일을 채웠어요`);
                    if (ui.histRange !== 'all') { ui.histRange = 'all'; remember(); }
                } else if (quiet && n === before0) fill = {};   // 하루 한 번 이어 받기: 바뀐 게 없으면 글자도 안 남겨요
            } catch (err) {
                if (gone()) return stop();
                console.warn('[포트폴리오] 과거 채우기:', err);
                fill = { status: 'error', note: `과거 시세를 받지 못했어요 (${err?.message ?? err}). 잠시 뒤 다시 눌러 주세요.` };
            }
            draw();
            if (refill) fillHistory(true, true);
        }

        /** 담은 뒤: 붙인 글자는 지워요 (계좌 내용이 이 화면에 남지 않게) */
        function closePaste() {
            Object.assign(paste, { open: false, text: '', rows: [], note: '', warn: false, target: null, mode: 'hold', date: today(), fx: null });
            clearTimeout(pasteFxTimer);
            slot('paste').__html = '';
            addOpen = false;
            if (folded('list')) store.setFold('list', false);
            requestPersist().then(draw);
            draw();
            load();
        }

        /** [N종목 담기]: 새 종목은 담고, [바꾸기]를 고른 종목은 수량·평단을 바꿔요 (거래 내역이면 applyTrades) */
        async function applyPaste() {
            if (paste.busy) return;
            if (paste.mode === 'trade') return applyTrades();
            // 주식 외 자산 줄 ("내 기타 투자") 값 확인
            const otherVals = [];
            for (const r of paste.rows.filter(x => x.kind === 'other' && x.checked)) {
                const value = parseNumber(r.valueText);
                const cost = parseNumber(r.costText);
                const name = r.name.trim();
                const error = !name ? '이름을 넣어 주세요' : !(value >= 0) || !r.valueText.trim() ? '평가금액을 넣어 주세요' : !(cost > 0) ? '원금을 넣어 주세요' : '';
                if (error) {
                    Object.assign(paste, { note: `${r.raw}: ${error}`, warn: true });
                    draw();
                    return view.querySelector(`[data-paste-row="${r.id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
                }
                otherVals.push([r, { name, kind: r.akind, cur: r.cur, principal: cost, value, valueAt: today() }]);
            }
            const hasStock = paste.rows.some(r => r.kind !== 'other' && r.checked && r.stock);
            if (hasStock && (!/^\d{4}-\d{2}-\d{2}$/.test(paste.date) || paste.date > today())) {
                Object.assign(paste, { note: '매수일을 오늘이나 그 전 날짜로 넣어 주세요.', warn: true });
                return draw();
            }
            // 과거 매수일로 담는 미국 종목: 그날 환율을 받은 뒤에 담아요
            const past = paste.date < today();
            if (past && pasteFxRows().some(r => r.checked)) {
                clearTimeout(pasteFxTimer);
                const g = store.dataGen();
                paste.busy = true;
                try { await loadPasteFx(); } finally { paste.busy = false; }
                if (!view.isConnected) return;
                if (g !== store.dataGen()) {
                    Object.assign(paste, { note: '담는 동안 포트폴리오가 바뀌어서(기기 저장 데이터 삭제·백업 불러오기) 담지 않았어요. 다시 눌러 주세요.', warn: true });
                    return draw();
                }
            }
            const todo = paste.rows.filter(r => r.checked && r.stock);
            const vals = [];
            for (const r of todo) {
                const name = r.stock.name;
                const qty = parseNumber(r.qtyText);
                const avg = parseNumber(r.avgText);
                let error = '';
                if (!(qty > 0)) error = '수량을 넣어 주세요';
                else if (!(avg > 0)) error = '평단가를 넣어 주세요';
                else if (r.stock.kind === 'kr' && !Number.isInteger(qty)) error = '국내 주식 수량은 정수로 넣어 주세요';
                if (error) {
                    Object.assign(paste, { note: `${name}: ${error}`, warn: true });
                    draw();
                    return view.querySelector(`[data-paste-row="${r.id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
                }
                vals.push([r, qty, avg]);
            }
            let added = 0;
            let replaced = 0;
            let noFx = 0;
            for (const [r, qty, avg] of vals) {
                const s = r.stock;
                const h = store.findHolding(s.kind, s.code);
                if (h) {
                    if (r.act !== 'replace') continue;
                    store.addTrade({
                        date: today(), side: 'edit', kind: h.kind, code: h.code, name: h.name, price: avg, qty,
                        before: { avg: h.avg, qty: h.qty, buyFx: h.buyFx ?? null },
                        after: { avg, qty, buyFx: h.buyFx ?? null },
                    });
                    store.updateHolding(h.id, { avg, qty });
                    replaced++;
                } else {
                    // 과거 매수일이면 보유 종목과 기록 모두 그날 환율. 못 받았으면 비워 둬요 (자산 추이는 그날 환율을 다시 찾아 계산해요)
                    const us = s.kind === 'us';
                    const fx = us && past ? parseNumber(r.buyFx) || null : null;
                    if (us && past && !fx) noFx++;
                    store.addHolding({ ...stockOf(s), qty, avg, buyFx: fx });
                    store.addTrade({ date: paste.date, side: 'buy', kind: s.kind, code: s.code, name: s.name, price: avg, qty,
                        ...(!us ? {} : past ? (fx ? { fx } : {}) : hasFx() ? { fx: getFx() } : {}) });
                    added++;
                }
            }
            let assetAdded = 0;
            let assetReplaced = 0;
            for (const [r, v] of otherVals) {
                if (r.existing && store.getAssets().some(a => a.id === r.existing.id)) {
                    store.updateAsset(r.existing.id, v);
                    assetReplaced++;
                } else {
                    store.addAsset({ type: 'value', ...v, src: r.raw });   // src: 캡처 이름 (이름을 고쳐도 다음 붙여넣기에서 같은 자산으로 찾게)
                    assetAdded++;
                }
            }
            if (assetAdded) requestPersist();
            const done = [added ? `${added}종목을 담았어요` : '', replaced ? `${replaced}종목을 바꿨어요` : '',
                assetAdded ? `주식 외 ${assetAdded}개를 담았어요` : '', assetReplaced ? `주식 외 ${assetReplaced}개를 바꿨어요` : ''].filter(Boolean).join(' · ');
            const pastBuy = added && paste.date < today();   // closePaste가 날짜 칸을 오늘로 되돌리기 전에
            closePaste();
            showToast(noFx ? `${done} · 매수 환율은 못 받아서 비워 뒀어요` : done || '바뀐 종목이 없어요');
            if (otherVals.length) recordToday();
            if (pastBuy && isOnline()) fillHistory(true);   // 과거 매수일로 담았으면 그날부터 자산 추이도
        }

        /** 나눠 산 평균 환율 칸 [글자 붙여넣기]: 거래 내역 글자 → 구매 건 줄 */
        async function pasteSplit(mode) {
            const help = fxHelp[mode];
            const text = await askText({
                title: '거래 내역 글자 붙여넣기',
                message: '증권사 거래 내역 캡처에서 복사한 글자를 붙여 넣으면, 구매 건마다 날짜와 달러 금액(1주 가격 × 수량)을 줄에 채워요. 판매 건은 빼요.\n글자 복사는 렌즈(안드로이드)·글자 인식(아이폰)·캡처 도구 텍스트 작업(PC)으로 해요.',
                ok: '채우기',
                placeholder: '2026.02.03\n구매 4.525주\n1주 $185.50\n…',
            });
            if (text == null || fxHelp[mode] !== help) return;
            const res = parseTrades(text);
            if (!res.buys.length) {
                Object.assign(help, { note: res.note || '구매 건을 찾지 못했어요. 날짜·구매·수량·달러 금액이 보이는 화면인지 확인해 주세요.', warn: true });
                return draw();
            }
            const kept = help.rows.filter(r => r.date || parseNumber(r.amt) > 0);
            help.rows = [...kept, ...res.buys.map(b => ({ date: b.date, amt: textOf(b.amt) }))];
            const sold = res.sells ? ` (판매 ${res.sells}건은 뺐어요)` : '';
            Object.assign(help, { note: `구매 ${res.buys.length}건을 채웠어요${sold}. 날짜·금액을 확인하고 [평균 환율 넣기]를 누르세요.${res.note ? ` ${res.note}` : ''}`, warn: false });
            refreshForm(mode);
        }

        /** 지난번 목록 순서 (펼친 칸이 있는 동안은 순서를 고정해서, 시세가 바뀌어도 고치던 줄이 움직이지 않게) */
        let order = [];

        /* ---------- 카드 접기 (fold.js) ---------- */

        /** 종목 담기 칸을 열었는지 ([+ 담기]) */
        let addOpen = false;
        /** 바로가기 줄에서 강조할 카드 (지금 보고 있는 카드) */
        let activeSec = 'summary';

        /** 지금 접혀 있는지. 아무것도 없으면 백업은 늘 펼쳐요 (새 기기에서 [파일 불러오기]를 바로 찾게) */
        const folded = (id) => (id === 'backup' && !store.hasData() ? false : isFolded(store.getFold(), id));

        /**
         * 카드 하나 그리기: 접혀 있으면 제목 + 한 줄 요약, 아니면 카드 전체
         * @param {() => string} full - 펼친 카드 HTML (접혀 있으면 부르지 않아서 무거운 그래프를 안 그려요)
         * @param {() => string} summary - 접힌 카드의 한 줄 요약
         */
        const put = (id, full, summary) => morph(slot(id), folded(id) ? foldedHtml(id, summary()) : full());

        const draw = () => {
            if (!view.isConnected) return;
            // 저장된 데이터를 못 읽었으면 복구 카드만 보여줘요 (고를 때까지 저장하지 않아요)
            const problem = store.getProblem();
            view.querySelector('.pf-grid').hidden = !!problem;
            if (problem) {
                ['nav', 'notice', 'undo'].forEach(n => morph(slot(n), ''));
                return morph(slot('warn'), recoverHtml(problem));
            }
            const holdings = store.getHoldings();
            const assets = store.getAssets();
            if (openId && !holdings.some(h => h.id === openId)) openId = null;
            if (assetOpen && assetOpen !== 'new' && !assets.some(a => a.id === assetOpen)) assetOpen = null;
            const any = holdings.length > 0 || assets.length > 0;
            // 저장 안내는 맨 아래, "창을 닫으면 사라져요" 경고는 맨 위
            const persistent = store.isPersistent();
            morph(slot('notice'), persistent ? noticeHtml(true) : '');
            morph(slot('warn'), persistent ? '' : noticeHtml(false));
            // 종목 담기 칸: [+ 담기]로 열었거나, 고른 종목이 있거나, 담은 종목이 없을 때
            const addCard = view.querySelector('.pf-add');
            addCard.hidden = !(addOpen || picked || paste.open || !any);
            addCard.querySelector('[data-add-close]').hidden = !any;
            morph(slot('paste'), pasteHtml(paste, { checkedCount: paste.rows.filter(r => r.checked && (r.stock || r.kind === 'other')).length, today: today(), fx: getFx(), krw: ui.cur.paste === 'krw' }));
            drawForm();
            const fx = getFx();
            const av = evaluateAssets(assets, store.getQuotes(), fx, today());
            const ev = evaluate(holdings, store.getQuotes(), fx);
            const all = { ...ev, total: mergeTotals(ev, av) };   // 요약·도넛: 주식 + 주식 외 자산
            if (!any) {
                morph(slot('summary'), emptyHtml());
                ['chart', 'fx', 'list'].forEach(n => morph(slot(n), ''));
            } else {
                morph(slot('summary'), summaryHtml(all, live));
                put('chart', () => chartHtml(all, { tab: ui.chartTab, by: ui.by, sectorOf: sectorOfH, sectorStatus: perfNow()?.status ?? 'loading', assets: av.rows }), () => {
                    const top = [...ev.rows.map(r => [r.h.name, r.valueKrw]), ...av.rows.map(r => [r.a.name, r.valueKrw])].sort((a, b) => b[1] - a[1])[0];
                    return top ? `1위 ${top[0]} ${((top[1] / (all.total.valueKrw || 1)) * 100).toFixed(1)}%` : '';
                });
                // 기준 환율 줄: 미국 종목이나 달러·금(국제 시세) 자산이 있을 때
                const fxUsed = ev.total.usCount || assets.some(a => a.type === 'gold' || (a.type === 'value' && a.cur === 'usd'));
                morph(slot('fx'), fxUsed ? fxLineHtml(fx, getFxSource()) : '');
            }
            // 주식 외 자산 카드는 늘 보여요 (비어 있으면 담기 안내)
            const assetForm = assetOpen
                ? assetFormHtml(assetOpen === 'new' ? assetType : assets.find(a => a.id === assetOpen).type, assetValues, { mode: assetOpen === 'new' ? 'add' : 'edit', error: assetError, today: today() })
                : '';
            if (!assetOpen || assetOpen === 'new') assetOrder = null;
            else assetOrder ??= [...av.rows].sort((a, b) => b.valueKrw - a.valueKrw).map(r => r.a.id);
            put('assets', () => assetsHtml(av, { openId: assetOpen === 'new' ? null : assetOpen, form: assetForm, total: all.total.valueKrw, newOpen: assetOpen === 'new', order: assetOrder }),
                () => (assets.length ? `${assets.length}개 · ${shortKrw(av.total.valueKrw)} · ${signedShortKrw(av.total.plKrw)}` : '아직 담은 자산이 없어요'));
            if (!holdings.length && any) {
                put('list', () => listHtml(ev, { rows: [], sort: ui.sort, openId: null, fx, etfOf, etfRate: 0, detailBody, sectorOf: sectorOfH, addOpen: !addCard.hidden }),
                    () => '아직 담은 주식이 없어요');
            }
            if (holdings.length) {
                const rows = sortRows(ev.rows, ui.sort, openId ? order : null);
                order = rows.map(r => r.h.id);
                const settings = store.getSettings();
                put('list', () => listHtml(ev, { rows, sort: ui.sort, openId, fx, etfOf, etfRate: wonPrecise(settings.etfTax), detailBody, sectorOf: sectorOfH, addOpen: !addCard.hidden }),
                    () => `${rows.length}종목 · 평가손익 ${signedShortKrw(ev.total.plKrw)}`);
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
                put('sell', () => sellHtml(ev, res, { pick, qtyText: ui.sellQty, settings, realizedText, realizedLoss, rows, recordedUs }),
                    () => (res?.lines.length
                        ? `${res.lines.length}종목 팔면 ${shortKrw(res.receive)} 받아요`
                        : '팔 종목을 고르지 않았어요'));
                syncSettingInputs(settings);
                // 팔 수량 칸: 비중순 목록이 바뀌면 morph가 칸을 자리대로 다시 써서 친 글자가 다른 종목 옆에 남아요 → 종목 id로 맞춰요
                view.querySelectorAll('[data-sell-qty]').forEach(input => {
                    const want = ui.sellQty[input.dataset.sellQty] ?? '';
                    if (input.value !== want) input.value = want;
                });
                // 비중 맞추기 (목표 % → 팔고 살 것). 수수료·세금은 지금 팔면?과 같은 설정·올해 실현 손익
                const rebal = store.getRebal();
                const targets = store.getTargets();
                const base = itemsOf(ev.rows, av.rows, rebal.scope, fx, pickRows());
                const rb = rebalance(base, targets, { mode: ui.rebalMode, cash: parseNumber(ui.rebalCash) || 0, tolerance: rebal.tolerance, usFrac: rebal.usFrac });
                put('rebal', () => {
                    const cost = rb.ok ? costsOf(rb, { ...settings, realizedUs: settings.realizedUs + recordedUs }, etfOf, fx) : null;
                    return rebalanceHtml(base, rb, cost, {
                        targets, mode: ui.rebalMode, cashText: ui.rebalCash, rebal, setOpen: rebalSetOpen, famous: famousList, applied: rebalApplied,
                        hasAssets: assets.some(a => a.type !== 'deposit' && a.type !== 'saving'), hasUs: ev.total.usCount > 0,
                    });
                }, () => {
                    if (!rb.check.ok) {
                        // 목표를 일부만 넣었으면 "안 정함"이 아니라 무엇이 남았는지 (빈 칸·합계)
                        const { missing = [], sum = 0 } = rb.check;
                        if (!Object.keys(targets).length) return '아직 목표를 정하지 않았어요';
                        return missing.length ? `목표 빈 칸 ${missing.length}개` : `목표 합계 ${Math.round(sum * 10) / 10}% (100%가 돼야 해요)`;
                    }
                    const w = worstOf(base.items, targets);
                    return w ? `목표에서 가장 먼 종목: ${w.name} ${driftText(w.drift)}` : '';
                });
                syncRebalInputs(targets, rebal);
            }
            if (!holdings.length) morph(slot('sell'), '');
            if (!holdings.length) morph(slot('rebal'), '');
            drawHistory();
            drawDividend();
            drawLog();
            put('backup', () => backupHtml({ holdings: holdings.length, assets: assets.length, trades: store.getTrades().length, keep: persistState(), broken: store.getBroken() != null }), () => {
                const last = store.getBackups().at(-1);
                if (!last) return '아직 백업하지 않았어요';
                const d = new Date(last.at);
                return `마지막 백업 ${d.getMonth() + 1}/${d.getDate()} (${last.kind === 'copy' ? '복사' : '파일'})`;
            });
            morph(slot('undo'), removed ? undoHtml(removed.text) : '');
            drawNav();
        };

        /* ---------- 바로가기 줄 ---------- */

        /** 내용이 있는 카드 id (빈 카드는 칩도 빼요) */
        const shownSections = () => SECTIONS.map(s => s[0]).filter(id => slot(id)?.firstElementChild);

        const drawNav = () => {
            morph(slot('nav'), store.getHoldings().length || store.getAssets().length ? navHtml(shownSections(), activeSec) : '');
        };

        /** 칩 강조만 바꿔요 (스크롤할 때마다 다시 그리지 않게) */
        function markActive(id) {
            if (id === activeSec) return;
            activeSec = id;
            const chips = view.querySelectorAll('.pf-nav-chip');
            chips.forEach(c => c.setAttribute('aria-current', c.dataset.jump === id ? 'true' : 'false'));
            // 휴대폰에서 칩 줄이 가로로 넘치면 강조된 칩이 보이게 (페이지는 움직이지 않게 칩 줄만 밀어요)
            const chip = view.querySelector(`.pf-nav-chip[data-jump="${id}"]`);
            const bar = chip?.parentElement;
            if (bar && bar.scrollWidth > bar.clientWidth) {
                const left = chip.offsetLeft - bar.offsetLeft;
                if (left < bar.scrollLeft || left + chip.offsetWidth > bar.scrollLeft + bar.clientWidth) {
                    bar.scrollTo({ left: Math.max(0, left - 16), behavior: 'smooth' });
                }
            }
        }

        /** 스크롤 위치로 지금 보는 카드 찾기: 바로가기 줄 바로 아래를 지난 카드 중 마지막 */
        let scrollTick = 0;
        let jumping = 0;   // 칩을 눌러 이동하는 동안은 강조를 그대로 (지나가는 카드로 바뀌지 않게)
        function onScroll() {
            if (!view.isConnected) return window.removeEventListener('scroll', onScroll);
            if (scrollTick || Date.now() < jumping) return;
            scrollTick = requestAnimationFrame(() => {
                scrollTick = 0;
                const nav = slot('nav').getBoundingClientRect();
                const line = nav.bottom + 24;
                let best = null;
                let bestTop = -Infinity;
                for (const id of shownSections()) {
                    const top = slot(id).getBoundingClientRect().top;
                    if (top <= line && top > bestTop) { best = id; bestTop = top; }
                }
                // 맨 아래까지 내렸으면 마지막 카드
                if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) {
                    best = shownSections().at(-1) ?? best;
                }
                markActive(best ?? 'summary');
            });
        }
        window.addEventListener('scroll', onScroll, { passive: true });

        /** 칩을 눌렀을 때: 접혀 있으면 펼치고 그 카드로 이동 */
        function jump(id) {
            if (folded(id)) {
                store.setFold(id, false);
                draw();
            }
            markActive(id);
            jumping = Date.now() + 900;
            requestAnimationFrame(() => slot(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
        }

        /** 보유 종목의 트레이딩뷰 이름들 (가정 성과용) */
        const perfTickers = () => store.getHoldings().map(tickerOf);

        /** 자산 추이 카드: 날마다 기록 차트 + 지금 구성 그대로였다면 (코스피·S&P500 비교) */
        const drawHistory = () => {
            const holdings = store.getHoldings();
            const history = store.getHistory();
            if (!holdings.length && !store.getAssets().length && !history.length) return morph(slot('history'), '');
            let wi = null, bench = null, fxMissing = false;
            const tickers = perfTickers();
            const key = [...new Set(tickers)].sort().join(',');
            const c = perfFor(key);
            // 처음 한 번 + 받은 지 10분이 지나면 새로 (loadPerf가 10분 안이면 그냥 돌아가요. 실패하면 [다시 시도]로만) — 접혀 있어도 미리 받아요
            if (holdings.length && isOnline() && (!c || c.status === 'ok')) loadPerf(tickers, draw);
            if (folded('history')) {
                const last = history.at(-1);
                return morph(slot('history'), foldedHtml('history', last ? `기록 ${history.length}일 · 최근 ${shortKrw(last.v)}` : '아직 기록이 없어요'));
            }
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
                mode: ui.histMode, range: ui.histRange, total: history.length, fill,
                canFill: store.getTrades().some(x => x.side === 'buy' || x.side === 'sell'), estCount: history.filter(x => x.est).length,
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
            put('dividend', () => dividendHtml(res, { tab: ui.divTab, status: c?.status ?? 'loading', settings }), () => {
                if (res) return res.gross > 0 ? `1년 ${shortKrw(res.gross)} (세전)` : '배당을 주는 종목이 없어요';
                return (c?.status ?? 'loading') === 'loading' ? '배당 자료 받는 중…' : '배당 자료를 받지 못했어요';
            });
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
            put('log', () => logHtml(list, {
                year: ui.logYear, code: ui.logCode, years, codes, sum, total: all.length, fxFix: { ...fxFix, list: fxSuspects() },
                manual: s.realizedUs,
                usTax: Math.max(0, usYear - s.usDeduction) * (s.usTax / 100),
            }), () => {
                const y = realizedOf(all, thisYear);
                return all.length ? `기록 ${all.length}개 · 올해 실현 ${signedShortKrw(y.kr + y.us)}` : '아직 기록이 없어요';
            });
        };

        /* ---------- 시세 받기 ---------- */

        /**
         * @param {{ kr?: boolean, us?: boolean }} which - 받을 쪽 (기본: 둘 다)
         */
        async function load({ kr = true, us = true, other = kr } = {}) {
            // 사려는 종목(후보)도 같이 받아요 (비중 맞추기의 "몇 주 사기")
            const holdings = [...store.getHoldings(), ...store.getPicks()];
            const krCodes = kr ? [...new Set(holdings.filter(h => h.kind === 'kr').map(h => h.code))] : [];
            const usStocks = us ? holdings.filter(h => h.kind === 'us') : [];
            // 금·코인 (국내 시세를 받을 때 같이. 밤·주말에도 움직여서 자동 갱신 때는 1분마다 따로도 — 아래 타이머)
            const quoted = other ? store.getAssets().filter(a => a.type === 'gold' || a.type === 'coin') : [];
            if (!krCodes.length && !usStocks.length && !quoted.length) {
                recordToday();   // 예금·적금·펀드만 있어도 오늘 기록은 남겨요
                return draw();
            }
            if (!isOnline()) {
                live.error = '인터넷 연결이 없어서 지난 값이에요';
                return draw();
            }
            live.loading = true;
            draw();
            const [krRes, usRes, assetRes] = await Promise.allSettled([
                krCodes.length ? loadItems(krCodes) : null,
                usStocks.length ? loadUsQuotes(usStocks) : null,
                quoted.length ? loadAssetQuotes(quoted) : null,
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
            if (assetRes.status === 'fulfilled' && assetRes.value) {
                Object.assign(fresh, assetRes.value.fresh);
                errors.push(...assetRes.value.errors);
            }
            const day = today();
            Object.keys(fresh).forEach(k => live.got.set(k, day));
            store.saveQuotes(fresh);
            recordToday();
            live.loading = false;
            live.error = errors.join(' · ');
            if (Object.keys(fresh).length) live.time = Date.now();
            draw();
        }

        /**
         * 자산 추이: 모든 종목·자산 시세를 오늘 받았으면 오늘 평가금액을 남겨요 (같은 날은 덮어써서 마지막 값)
         * 못 받으면 안 남겨요: 저장해 둔 지난 시세(어제 값)나 처음 값 환율(1,300원)로 오늘 기록이 생기지 않게.
         */
        function recordToday() {
            const fx = getFx();
            const holdings = store.getHoldings();
            const assets = store.getAssets();
            const day = today();
            const keys = [...holdings.map(h => store.quoteKey(h.kind, h.code)), ...assets.map(assetQuoteKey).filter(Boolean)];
            if (keys.some(k => live.got.get(k) !== day)) return;
            // 환율을 쓰는데(미국 종목·금·달러 자산) 아직 처음 값이면 기다려요 (오늘 환율을 받으면 loadFx가 다시 불러요)
            const fxUsed = holdings.some(h => h.kind === 'us') || assets.some(a => a.type === 'gold' || (a.type === 'value' && a.cur === 'usd'));
            if (fxUsed && !hasFx()) return;
            const quotes = store.getQuotes();
            const snap = snapshotOf(evaluate(holdings, quotes, fx), fx, undefined, evaluateAssets(assets, quotes, fx, day));
            if (snap) store.recordHistory(snap);
        }

        /* ---------- 주식 외 자산 담기·고치기·빼기 ---------- */

        /** 자산 칸을 새로 만들게 (morph는 이미 친 칸의 글자를 바꾸지 못해서) */
        function freshAssetForm() {
            view.querySelectorAll('.pf-asset-form').forEach(el => el.remove());
            slot('assets').__html = '';
        }

        /** 새로 담기 칸의 처음 값 (종류마다) */
        function assetDefaults(type) {
            if (type === 'deposit') return { start: today(), comp: 'simple', tax: 'normal' };
            if (type === 'saving') return { start: today(), months: '12', comp: 'simple', tax: 'normal' };
            if (type === 'value') return { kind: 'fund', cur: 'krw', valueAt: today() };
            return {};
        }

        function openAsset(id) {
            freshAssetForm();
            assetError = '';
            if (id === 'new') {
                assetValues = assetDefaults(assetType);
            } else {
                const a = store.getAssets().find(x => x.id === id);
                if (!a) return;
                assetValues = textsOf(a, textOf);
            }
            assetOpen = id;
            if (folded('assets')) store.setFold('assets', false);
            draw();
            requestAnimationFrame(() => view.querySelector('.pf-asset-form')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
        }

        function saveAsset() {
            const editing = assetOpen !== 'new' ? store.getAssets().find(a => a.id === assetOpen) : null;
            const type = editing ? editing.type : assetType;
            const res = readAsset(type, assetValues, parseNumber, today());
            if (res.error) { assetError = res.error; return draw(); }
            if (editing) {
                store.updateAsset(editing.id, res);
                showToast(`${res.name}을(를) 고쳤어요`);
            } else {
                store.addAsset(res);
                requestPersist();
                showToast(`${res.name}을(를) 담았어요`);
            }
            freshAssetForm();
            assetOpen = null;
            assetError = '';
            draw();
            if (res.type === 'gold' || (res.type === 'value' && res.cur === 'usd')) autoFx();
            if (res.type === 'gold' || res.type === 'coin') load({ kr: false, us: false, other: true });
            else recordToday();
        }

        function removeAssetNow() {
            const a = store.getAssets().find(x => x.id === assetOpen);
            if (!a) return;
            const r = store.removeAsset(a.id);
            freshAssetForm();
            assetOpen = null;
            if (r) setUndo({ type: 'asset', ...r, text: `${withEulReul(a.name)} 뺐어요` });
        }

        /** 오늘 환율 받아서 기준 환율로 (버튼, 또는 처음 열 때 한 번) */
        async function loadFx(quiet = false) {
            fxLoading = true;
            try {
                const { rate, date } = await fetchTodayFx();
                setFx(rate, date);
                recordToday();   // 환율을 기다리던 오늘 기록 (시세를 다 받았을 때만 남아요)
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
            // [종목 고르기]를 누른 줄이 있으면 그 줄의 종목으로 (다음부터 같은 이름은 바로 찾게 기억해요)
            const target = !fromStockPage && paste.target ? pasteRow(paste.target) : null;
            if (target?.kind === 'trade') {
                paste.target = null;
                if (target.raw) store.setAlias(normalize(target.raw), stock);
                setTradeStock(target, stock);
                searchBox.clear();
                slot('paste').__html = '';
                draw();
                requestAnimationFrame(() => view.querySelector(`[data-paste-row="${target.id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
                return;
            }
            if (target) {
                paste.target = null;
                store.setAlias(normalize(target.raw), stock);
                setPasteStock(target, stock);
                loadPasteFx();
                searchBox.clear();
                // 이미 친 칸은 다시 그려도 글자가 안 바뀌어서 직접 넣어요
                const row = view.querySelector(`[data-paste-row="${target.id}"]`);
                const q = row?.querySelector('[data-paste-qty]');
                const a = row?.querySelector('[data-paste-avg]');
                if (q) q.value = target.qtyText;
                if (a) a.value = target.avgText;
                slot('paste').__html = '';
                draw();
                requestAnimationFrame(() => view.querySelector(`[data-paste-row="${target.id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
                return;
            }
            const existing = store.findHolding(stock.kind, stock.code);
            if (existing) {
                picked = null;
                addOpen = false;
                openEdit(existing);
                if (!fromStockPage) showToast('이미 담겨 있어요. 아래에서 추가 매수·매도 기록·고치기를 할 수 있어요');
                requestAnimationFrame(() => view.querySelector(`.pf-item[data-id="${existing.id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
                return;
            }
            picked = stock;
            addValues = {};
            addError = '';
            fxHelp.add = freshHelp();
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
            if (folded('list')) store.setFold('list', false);   // 보유 종목이 접혀 있으면 펼쳐야 칸이 보여요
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
            fxHelp.edit = freshHelp();
            freshDetail();
            draw();
        }

        /* ---------- 매수일 환율 찾기 ---------- */

        /** 담기·고치기 칸을 새로 만들어요 (나눠 산 줄을 지우거나 펼칠 때, 이미 친 칸 글자가 엉뚱한 줄에 남지 않게) */
        function refreshForm(mode) {
            if (mode === 'add') {
                const f = slot('form');
                f.innerHTML = '';
                f.__html = '';
            } else freshDetail();
            draw();
        }

        /** 찾은 환율을 매수 환율 칸에 넣어요 (이미 친 칸은 다시 그려도 글자가 안 바뀌어서 직접 넣어요) */
        function setBuyFx(mode, rate) {
            const text = textOf(Math.round(rate * 100) / 100);
            if (mode === 'add') { addValues.buyFx = text; addError = ''; } else { editValues.buyFx = text; editError = ''; }
            const input = view.querySelector(`[data-form="${mode}"] input[name="buyFx"]`);
            if (input) input.value = text;
            syncKrw(mode);   // 평단을 원화로 넣었으면 새 매수 환율로 달러 평단을 다시
        }

        /** [그날 환율]: 매수일 하루의 환율 */
        async function findFx(mode) {
            const help = fxHelp[mode];
            if (help.busy) return;
            const bad = fxDateError(help.date);
            if (bad) {
                Object.assign(help, { note: bad, warn: true });
                return draw();
            }
            Object.assign(help, { busy: true, note: '', warn: false });
            draw();
            try {
                const { rate, date } = await fxOnDate(help.date);
                if (fxHelp[mode] !== help) return;   // 그사이 칸을 닫았거나 다른 종목으로 바꿈
                setBuyFx(mode, rate);
                const shifted = date !== help.date ? ' (고른 날이 주말·휴일이라 그 전 영업일 값)' : '';
                help.note = `${fxDateLabel(date)} 환율 ${wonPrecise(rate)}원을 넣었어요${shifted}. ${FX_CAVEAT}`;
            } catch (err) {
                console.warn('[포트폴리오] 매수일 환율:', err);
                Object.assign(help, { note: '환율을 받지 못했어요. 인터넷 연결을 확인하거나 직접 넣어 주세요.', warn: true });
            }
            help.busy = false;
            draw();
        }

        /** [평균 환율 넣기]: 나눠 산 줄마다 그날 환율 → 달러 금액 가중 평균 */
        async function calcSplit(mode) {
            const help = fxHelp[mode];
            if (help.busy) return;
            const fail = (note) => { Object.assign(help, { note, warn: true }); draw(); };
            const used = [];   // [줄 번호, { date, amount }]
            for (const [i, r] of help.rows.entries()) {
                const amount = parseNumber(r.amt);
                if (!r.date && !(amount > 0)) continue;   // 빈 줄은 건너뛰어요
                const bad = fxDateError(r.date);
                if (bad) return fail(`${i + 1}번째 줄: ${bad}`);
                if (!(amount > 0)) return fail(`${i + 1}번째 줄: 산 달러 금액을 넣어 주세요`);
                used.push([i, { date: r.date, amount }]);
            }
            if (!used.length) return fail('산 날짜와 달러 금액을 넣어 주세요');
            Object.assign(help, { busy: true, note: '', warn: false });
            draw();
            try {
                const res = await averageFx(used.map(([, b]) => b));
                if (fxHelp[mode] !== help) return;
                used.forEach(([i], k) => Object.assign(help.rows[i], { rate: res.used[k].rate, fxDate: res.used[k].fxDate }));
                setBuyFx(mode, res.rate);
                help.note = `${used.length}번 산 금액 가중 평균 ${wonPrecise(Math.round(res.rate * 100) / 100)}원을 넣었어요. ${FX_CAVEAT}`;
            } catch (err) {
                console.warn('[포트폴리오] 나눠 산 평균 환율:', err);
                Object.assign(help, { note: '환율을 받지 못했어요. 인터넷 연결을 확인하거나 직접 넣어 주세요.', warn: true });
            }
            help.busy = false;
            draw();
        }

        /** 추가 매수·매도 칸: 날짜를 바꾸면 (환율 칸을 직접 고치지 않았을 때) 그날 환율로 채워요 */
        let tradeFxTimer = 0;
        function tradeDateChanged() {
            clearTimeout(tradeFxTimer);
            const h = store.getHoldings().find(x => x.id === openId);
            if (!h || h.kind !== 'us' || detailMode === 'split' || !tradeValues.fxAuto) return;
            const date = tradeValues.date;
            if (fxDateError(date)) return;
            // 날짜 칸은 연도를 칠 때마다 바뀌어서 잠깐 기다렸다 받아요
            tradeFxTimer = setTimeout(async () => {
                let note;
                let text = null;
                try {
                    const { rate, date: fxDate } = await fxOnDate(date);
                    text = textOf(rate);
                    note = `${fxDateLabel(fxDate)} 유럽중앙은행 기준 환율을 넣었어요 (대략값, 환전 수수료 빠짐)`;
                } catch (err) {
                    console.warn('[포트폴리오] 기록 날짜 환율:', err);
                    note = '그날 환율을 받지 못했어요. 직접 넣어 주세요';
                }
                if (openId !== h.id || tradeValues.date !== date || !tradeValues.fxAuto) return;
                tradeValues = { ...tradeValues, ...(text ? { fx: text } : {}), fxNote: note };
                const input = view.querySelector('.pf-item.is-open [data-trade="fx"]');
                if (input && text) input.value = text;
                if (text) syncKrw(detailMode);   // 가격을 원화로 넣었으면 그날 환율로 달러를 다시
                draw();
            }, 400);
        }

        /** 펼친 칸의 입력칸을 지워서 다음 그리기 때 새로 만들게 해요 */
        function freshDetail() {
            // 보유 종목 카드 안에서만 (주식 외 자산 카드의 펼친 고치기 칸도 .pf-item.is-open .pf-form이라 같이 지워지면 안 돼요)
            slot('list').querySelectorAll('.pf-item.is-open .pf-trade, .pf-item.is-open .pf-form').forEach(el => el.remove());
            slot('list').__html = '';   // 같은 HTML이어도 morph가 건너뛰지 않고 다시 맞추게
        }

        /** 분할·병합 저장: 기록 + 보유 수량·평단 + 그사이 잘못 남은 자산 추이 표시 → 과거 다시 채우기 */
        function saveSplit(h) {
            const v = readSplit(h);
            if (v.error) {
                tradeError = v.error;
                return draw();
            }
            const before = { avg: h.avg, qty: h.qty, buyFx: h.buyFx ?? null };
            const t = store.addTrade({ ...v.split, side: 'split', kind: h.kind, code: h.code, name: h.name, price: v.after.avg, qty: v.after.qty,
                before, after: v.after, ...(v.fixed ? { fixed: true } : {}) });
            store.updateHolding(h.id, v.after);
            // 분할한 날부터 오늘(이미 [고치기]로 바꿨으면 고친 날) 전까지는 옛 수량 × 바뀐 가격으로 남았어요
            const days = store.markEstimated(v.split.date, v.res.doneOn ?? today());
            openId = null;
            setUndo({ type: 'split', id: t.id, holdingId: h.id, before, days, text: `${h.name} ${splitName(t)}을 저장했어요 · ${textOf(v.after.qty)}주` });
            recordToday();
            if (isOnline()) fillHistory(true, true);
        }

        /** 추가 매수·매도 기록 저장 */
        function saveTrade(mode) {
            const h = store.getHoldings().find(x => x.id === openId);
            if (!h) return;
            if (mode === 'split') return saveSplit(h);
            const v = readTrade(h, mode);
            if (v.error) {
                tradeError = v.error;
                return draw();
            }
            const base = { date: v.date, kind: h.kind, code: h.code, name: h.name, price: v.price, qty: v.qty, ...(v.fx ? { fx: v.fx } : {}) };   // 기록은 그날 가격·수량 그대로
            if (mode === 'buy') {
                const next = afterBuy(h, v.now, getFx());
                store.addTrade({ ...base, side: 'buy' });
                store.updateHolding(h.id, next);
                showToast(`추가 매수를 저장했어요 · 평단 ${h.kind === 'us' ? `$${textOf(Math.round(next.avg * 100) / 100)}` : `${textOf(Math.round(next.avg * 100) / 100)}원`}`);
            } else {
                const res = sellResult(h, v.now, store.getSettings(), etfOf, getFx());
                store.addTrade({ ...base, side: 'sell', qty: res.qty / v.factor, realized: res.realized, fee: res.fee, tax: res.tax, avg: h.avg * v.factor });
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

        /** 복구 카드 [새로 시작] */
        async function startNew() {
            const yes = await askConfirm({
                title: '빈 포트폴리오로 시작할까요?',
                message: '읽지 못한 원본은 이 기기에 따로 보관해요. [백업 · 옮기기]에서 내려받거나 지울 수 있어요.',
                ok: '새로 시작',
                danger: true,
            });
            if (yes && !store.startNew()) showToast('원본을 보관할 자리가 없어요. 원본을 먼저 내려받아 주세요');
        }

        /** 보관한 못 읽은 원본 지우기 */
        async function clearBroken() {
            const yes = await askConfirm({ title: '보관한 원본을 지울까요?', message: '읽지 못한 원본이에요. 지우면 되돌릴 수 없어요.', ok: '지우기', danger: true });
            if (yes) store.clearBroken();
        }

        /* ---------- 과거 매수일로 담은 미국 종목의 환율 바로잡기 ---------- */

        /** 산 날 환율 { rates: 날짜 → 환율, busy, error } */
        let fxFix = { rates: null, busy: false, error: '' };

        /**
         * 예전에 캡처 글자를 과거 매수일로 담은 기록: 환율이 산 날이 아니라 담은 날 기준 환율이에요.
         * 담은 순간 함께 생긴 보유 종목이고, 매수 환율이 비어 있고, 매수 기록이 그것 하나뿐일 때만 (직접 넣은 환율은 건드리지 않게).
         */
        const fxSuspects = () => {
            const trades = store.getTrades();
            return trades.filter(t => {
                if (t.kind !== 'us' || t.side !== 'buy' || !(t.fx > 0) || t.fxOk || !t.at || !(t.date < dayOf(t.at))) return false;
                const h = store.findHolding('us', t.code);
                return h && !(h.buyFx > 0) && Math.abs((h.addedAt ?? 0) - t.at) < 5000
                    && trades.filter(x => x.kind === 'us' && x.code === t.code && x.side === 'buy').length === 1;
            });
        };

        async function loadFxFix() {
            if (fxFix.busy) return;
            fxFix = { rates: null, busy: true, error: '' };
            draw();
            const rates = new Map();
            await Promise.all([...new Set(fxSuspects().map(t => t.date))].map(async (d) => {
                try { rates.set(d, (await fxOnDate(d)).rate); } catch (err) { console.warn('[포트폴리오] 산 날 환율:', d, err); }
            }));
            fxFix = rates.size ? { rates, busy: false, error: '' } : { rates: null, busy: false, error: '환율을 받지 못했어요. 잠시 뒤 다시 눌러 주세요.' };
            draw();
        }

        function applyFxFix(id) {
            const t = fxSuspects().find(x => x.id === id);
            const rate = t && fxFix.rates?.get(t.date);
            if (!rate) return;
            store.updateTrade(id, { fx: rate, fxOk: true });
            store.updateHolding(store.findHolding('us', t.code).id, { buyFx: rate });
            showToast(`${t.name} 매수 환율을 ${wonPrecise(rate)}원으로 고쳤어요`);
            recordToday();
            if (isOnline()) fillHistory(true, true);
        }

        /** 기록 지우기 (보유 종목은 그대로) */
        async function deleteTrade(id) {
            const t = store.getTrades().find(x => x.id === id);
            if (!t) return;
            const yes = await askConfirm({
                title: '이 기록을 지울까요?',
                message: `${t.date} ${t.name} ${sideName(t)} 기록이에요.\n기록만 지워요. 보유 수량·평단은 그대로예요.${t.side === 'split' ? '\n과거 자산 추이는 다음에 채울 때 분할 없이 계산해요.' : ''}`,
                ok: '지우기',
                danger: true,
            });
            if (!yes) return;
            const r = store.removeTrade(id);
            if (r) setUndo({ type: 'trade', ...r, text: `${t.name} ${sideName(t)} 기록을 지웠어요` });
        }

        /** 유명 포트폴리오 목록 받기 (비중 맞추기 카드의 [유명 포트폴리오 비율로]용, 한 번만) */
        function loadFamous() {
            if (famousList || famousLoading || !isOnline()) return;
            famousLoading = true;
            netFetch('data/gurus/index.json', { cache: 'no-cache' })
                .then(res => (res.ok ? res.json() : null))
                .then(data => {
                    const items = Array.isArray(data?.items) ? data.items : [];
                    famousList = items.filter(x => typeof x?.id === 'string').map(x => ({ id: x.id, name: String(x.name ?? x.id) }));
                    if (view.isConnected) draw();
                })
                .catch(err => console.warn('[포트폴리오] 유명 포트폴리오 목록:', err))
                .finally(() => { famousLoading = false; });
        }

        /**
         * [유명 포트폴리오 비율로] 고름 (famous/compare.js targetsFrom) → 확인 → 목표·후보 저장 + 되돌리기 줄
         *   common: 같이 가진 종목끼리만 · follow: 상위 10종목 100% 따라가기 (새 종목은 후보로). 다른 방식은 유명 포트폴리오 화면에서.
         */
        async function fillFromFamous(id, mode) {
            let d;
            try {
                const res = await netFetch(`data/gurus/${encodeURIComponent(id)}.json`, { cache: 'no-cache' });
                if (!res.ok) throw new Error(`응답 ${res.status}`);
                d = await res.json();
            } catch (err) {
                console.warn('[포트폴리오] 유명 포트폴리오:', err);
                return showToast('유명 포트폴리오 자료를 받지 못했어요');
            }
            const base = rebalBase();
            let tools = null;
            if (mode === 'follow') {
                try { tools = await pickTools(d.market); } catch (err) { console.warn('[포트폴리오] 종목 목록:', err); return showToast('종목 목록을 받지 못했어요'); }
            }
            const plan = targetsFrom(base, d, mode, { n: 10, ratio: 100, canPick: tools?.canPick });
            if (!plan) return showToast(mode === 'follow' ? `${d.market === 'us' ? '미국' : '국내'} 주식이 없어서 나눌 비중이 없어요` : `${d.name}와 같이 가진 종목이 없어요`);
            const yes = await askConfirm({
                title: '비중 맞추기 목표 바꾸기',
                message: (mode === 'follow'
                    ? `${d.name} 상위 10종목 비율로 ${d.market === 'us' ? '미국' : '국내'} 주식 비중을 다시 나눠요. 새 종목은 후보로 넣어 "몇 주 사기"를 계산해요.\n`
                    : `같이 가진 종목끼리만 ${d.name} 비율로 나눠요. 나머지 종목은 지금 비중 그대로예요.\n`)
                    + plan.rows.filter(r => r.touched).map(r => `· ${r.name}${r.isNew ? ' (새로)' : ''} ${r.target === 0 ? '0% (전량 매도)' : `${r.target.toFixed(1)}%`}`).join('\n')
                    + '\n(다른 방식·종목 수·따라가는 정도는 유명 포트폴리오 화면에서 고를 수 있어요)',
                ok: '적용',
            });
            if (!yes || !view.isConnected) return;
            const before = { ...store.getTargets() };
            const keys = new Set(base.items.map(it => it.key));
            const rest = Object.fromEntries(Object.entries(before).filter(([k]) => !keys.has(k)));
            rebalApplied = { name: d.name, before, beforePicks: store.getPicks() };
            store.setPicks(plan.picks.map(k => tools?.pickOf(k)).filter(Boolean));
            store.setTargets({ ...rest, ...plan.targets });
            if (plan.picks.length) load();   // 후보 시세 받기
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
                message: `지금: ${store.getProblem() ? '읽지 못한 데이터 (따로 보관해요)' : `${store.getHoldings().length}종목${store.getAssets().length ? ` · 주식 외 ${store.getAssets().length}개` : ''} · 기록 ${store.getTrades().length}개`}\n백업: ${b.holdings}종목${b.assets ? ` · 주식 외 ${b.assets}개` : ''} · 기록 ${b.trades}개 (${when} 저장)\n지금 포트폴리오는 백업 내용으로 통째로 바뀌어요.`,
                ok: '바꾸기',
                danger: true,
            });
            if (!yes) return;
            if (!store.replaceAll(b.data)) return showToast('읽지 못한 원본을 보관할 자리가 없어요. 원본을 먼저 내려받아 주세요');
            requestPersist().then(draw);   // 불러온 데이터도 오래 보관 요청 (불러오기도 사용자가 누른 동작)
            openId = null;
            picked = null;
            removed = null;
            live.time = 0;
            showToast(`백업을 불러왔어요 · ${b.holdings}종목`);
            load();
            if (isOnline()) fillHistory(true, true);   // 다른 기기 백업이면 이 기기에는 날짜별 시세가 없어서 빈 날을 채워요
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
            addOpen = false;
            if (folded('list')) store.setFold('list', false);   // 담은 종목이 보이게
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

        const searchBox = createStockSearch(view.querySelector('[data-search]'), { kind: 'all', onPick: pick });

        view.addEventListener('input', (e) => {
            const t = e.target;
            // 미국 가격 칸을 원화로 넣는 중: 그 줄의 환율로 나눠 달러 칸에 넣어요
            if (t.matches('[data-pf-krw]')) {
                formatInput(t);
                const kind = kindOf(t);
                const c = curOf(kind);
                c.set(`${c.name}Krw`, t.value);
                const krwAmt = parseNumber(t.value);
                const text = krwAmt > 0 ? inputText(krwAmt / rateOf(c)) : '';
                c.set(c.name, text);
                const real = t.parentElement.querySelector('.pf-usd');
                if (real) real.value = text;
                if (kind === 'add') addError = '';
                else if (kind === 'edit') editError = '';
                else if (!kind?.startsWith('paste:')) tradeError = '';
                return draw();   // 아래 "= $…" 글자와 미리 보기
            }
            // 주식 외 자산 칸 (숫자는 쉼표, 이름·코드·날짜·고르기는 그대로)
            if (t.matches('[data-af]')) {
                const k = t.dataset.af;
                if (t.tagName === 'INPUT' && t.type !== 'date' && !t.hasAttribute('data-af-text')) formatInput(t);
                assetValues = { ...assetValues, [k]: t.value };
                // 평가금액을 고치면 기준일은 오늘로 (기준일 칸에도 보이게)
                if (k === 'value' && assetValues.valueAt !== today()) {
                    assetValues.valueAt = today();
                    const d = view.querySelector('.pf-asset-form [data-af="valueAt"]');
                    if (d) d.value = today();
                }
                assetError = '';
                // 예금·적금 미리 보기와 오류 글자만 바뀌어요 (입력칸은 그대로)
                return draw();
            }
            // 캡처 글자로 담기: 붙인 글자 · 미리 보기 줄의 수량·평단
            if (t.matches('[data-paste-text]')) { paste.text = t.value; return; }
            if (t.matches('[data-paste-date]')) {
                paste.date = t.value;
                paste.rows.filter(r => r.kind === 'trade').forEach(calcTrade);   // 날짜 없는 건의 순서가 바뀔 수 있어요
                clearTimeout(pasteFxTimer);
                pasteFxTimer = setTimeout(loadPasteFx, 400);   // 날짜 칸은 연도를 칠 때마다 바뀌어요
                return;
            }
            // "내 기타 투자" 줄: 종류·이름·평가금액·원금
            if (t.matches('[data-paste-okind], [data-paste-oname], [data-paste-oval], [data-paste-ocost]')) {
                const r = pasteRow(t.dataset.pasteOkind ?? t.dataset.pasteOname ?? t.dataset.pasteOval ?? t.dataset.pasteOcost);
                if (!r) return;
                if (t.dataset.pasteOkind) r.akind = t.value;
                else if (t.dataset.pasteOname) r.name = t.value;
                else { formatInput(t); if (t.dataset.pasteOval) r.valueText = t.value; else r.costText = t.value; }
                return;
            }
            if (t.matches('[data-paste-qty], [data-paste-avg]')) {
                formatInput(t);
                const r = pasteRow(t.dataset.pasteQty ?? t.dataset.pasteAvg);
                if (!r) return;
                if (t.dataset.pasteQty) return void (r.qtyText = t.value);
                r.avgText = t.value;
                if (t.classList.contains('pf-usd')) { r.avgTextKrw = undefined; draw(); }   // 미국: 칸 아래 "≈ 원" 글자
                return;
            }
            if (t.matches('[data-trade]')) {
                if (t.type !== 'date') formatInput(t);
                const key = t.dataset.trade;
                tradeValues = { ...tradeValues, [key]: t.value };
                if (key === 'price') tradeValues = { ...tradeValues, priceKrw: undefined };   // 달러로 고치면 원화 글자는 달러에서 다시
                if (key === 'fx') {
                    tradeValues = { ...tradeValues, fxAuto: false, fxNote: '' };   // 직접 고친 환율은 날짜를 바꿔도 그대로
                    syncKrw(detailMode);
                }
                tradeError = '';
                if (key === 'date') tradeDateChanged();
                return draw();   // 미리 보기 (평단·실현 손익)
            }
            // 매수일 환율 찾기 칸 (담기·고치기)
            const helpOf = (el) => fxHelp[el.closest('[data-form]')?.dataset.form] ?? null;
            if (t.matches('[data-fxh="date"]')) {
                const help = helpOf(t);
                if (help) Object.assign(help, { date: t.value, note: '', warn: false });
                return draw();
            }
            if (t.matches('[data-fxs-date], [data-fxs-amt]')) {
                const help = helpOf(t);
                const row = help?.rows[t.dataset.fxsDate ?? t.dataset.fxsAmt];
                if (!row) return;
                if (t.matches('[data-fxs-amt]')) { formatInput(t); row.amt = t.value; } else row.date = t.value;
                delete row.rate;   // 바꾼 줄의 환율은 다시 받아야 해요
                delete row.fxDate;
                return draw();     // 합계
            }
            if (t.matches('[data-sell-qty]')) {
                formatInput(t);
                ui.sellQty = { ...ui.sellQty, [t.dataset.sellQty]: t.value };
                remember();
                return draw();
            }
            if (t.matches('[data-target]')) {
                // 목표 %: 빈 칸이면 목표를 지워요 (0%와 달라요). 100이 넘으면 100으로 저장 (백업 검사가 0~100만 받아요)
                formatInput(t);
                const v = parseNumber(t.value);
                store.setTarget(t.dataset.target, v >= 0 ? Math.min(v, 100) : null);   // 저장되면 store 알림으로 다시 그려요
                return;
            }
            if (t.matches('[data-rebal-cash]')) {
                formatInput(t);
                ui.rebalCash = t.value;
                remember();
                return draw();
            }
            if (t.matches('[data-rebal-tol]')) {
                formatInput(t);
                const v = parseNumber(t.value);
                if (v >= 0) store.setRebal({ tolerance: Math.min(v, 100) });
                return;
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
            // 미국 평단: 달러로 고치면 원화 글자는 달러에서 다시, 매수 환율을 고치면 원화로 넣은 평단의 달러를 다시
            if (input.name === 'avg' && input.classList.contains('pf-usd')) {
                delete values.avgKrw;
                return draw();   // 아래 "≈ …원" 글자
            }
            if (input.name === 'buyFx') {
                syncKrw(kindOf(input));
                draw();
            }
            // 나눠 산 칸을 펼쳐 뒀으면 "평단×수량"과 합계 비교를 새로 그려요
            if (input.name !== 'buyFx' && helpOf(input)?.split) draw();
        });

        view.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && e.target.matches('[data-trade], [data-trade-form] [data-pf-krw]')) {
                e.preventDefault();
                return saveTrade(detailMode);
            }
            // 주식 외 자산 칸에서 Enter = 그 자산 [담기]·[저장] (자산 칸도 .pf-form이라 아래로 가면 보유 종목 고치기가 저장돼요)
            if (e.key === 'Enter' && e.target.matches('input[data-af]')) {
                e.preventDefault();
                if (assetOpen) saveAsset();
                return;
            }
            if (e.key !== 'Enter' || !e.target.closest('.pf-form input')) return;
            e.preventDefault();
            // 매수일 칸에서 Enter = [그날 환율], 나눠 산 줄에서는 아무것도 안 해요 (담기·저장이 눌리지 않게)
            if (e.target.matches('[data-fxh="date"]')) return findFx(e.target.closest('[data-form]').dataset.form);
            if (e.target.matches('[data-fxs-date], [data-fxs-amt]')) return;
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
            } else if (t.matches('[data-rebal-frac]')) {
                store.setRebal({ usFrac: t.checked });
            } else if (t.matches('[data-etf-tax]')) {
                store.updateHolding(t.dataset.etfTax, { etfTax: t.checked });
            } else if (t.matches('[data-rebal-famous]')) {
                const [id, mode] = t.value.split('|');
                t.value = '';
                if (id) fillFromFamous(id, mode === 'follow' ? 'follow' : 'common');
            } else if (t.matches('[data-sector]')) {
                // 섹터 직접 지정 (자동과 같은 걸 고르면 직접 지정을 지워요)
                const h = store.getHoldings().find(x => x.id === t.dataset.sector);
                if (h) store.updateHolding(h.id, { sector: t.value && t.value !== sectorOf({ ...h, sector: undefined }, perfNow()?.perf?.get(tickerOf(h)) ?? null, etfTabs?.get(h.code)).auto ? t.value : undefined });
            } else if (t.matches('[data-log-code]')) {
                ui.logCode = t.value;
                remember();
                draw();
            } else if (t.matches('[data-paste-rec]')) {
                const [rid, xid] = t.dataset.pasteRec.split(':');
                const r = pasteRow(rid);
                const x = r?.recs.find(y => y.id === xid);
                if (!x) return;
                x.on = t.checked;
                calcTrade(r);
                r.checked = !!r.stock && r.act !== 'skip' && activeRecs(r).length > 0;
                draw();
            } else if (t.matches('[data-paste-check]')) {
                const r = pasteRow(t.dataset.pasteCheck);
                if (!r) return;
                if (r.kind === 'trade') {
                    r.checked = t.checked;
                    if (r.existing) r.act = t.checked ? (r.act === 'skip' ? 'merge' : r.act) : 'skip';
                    calcTrade(r);
                    return draw();
                }
                r.checked = t.checked;
                if (r.existing) r.act = t.checked ? 'replace' : 'skip';   // 이미 담긴 종목: 체크 = 바꾸기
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
            const rm = t('[data-rebal-mode]');
            if (rm) { ui.rebalMode = rm.dataset.rebalMode; remember(); return draw(); }
            const rs = t('[data-rebal-scope]');
            if (rs) return store.setRebal({ scope: rs.dataset.rebalScope });
            const unpick = t('[data-rebal-unpick]');
            if (unpick) {
                // 후보 빼기: 그 목표도 지워요 (합계가 100%가 아니게 되면 카드가 알려줘요)
                const key = unpick.dataset.rebalUnpick;
                store.setPicks(store.getPicks().filter(p => store.quoteKey(p.kind, p.code) !== key));
                return store.setTarget(key, NaN);
            }
            if (t('[data-rebal-undo]') && rebalApplied) {
                store.setPicks(rebalApplied.beforePicks ?? []);
                store.setTargets(rebalApplied.before);
                rebalApplied = null;
                showToast('이전 목표로 되돌렸어요');
                return draw();
            }
            if (t('[data-rebal-applied-close]')) { rebalApplied = null; return draw(); }
            const rf = t('[data-rebal-fill]');
            if (rf) {
                rebalApplied = null;
                const { items } = rebalBase();
                const keys = items.map(it => it.key);
                // 지금 범위 밖 목표(다른 범위·뺀 종목)는 그대로 남겨요
                const rest = Object.fromEntries(Object.entries(store.getTargets()).filter(([k]) => !keys.includes(k)));
                if (rf.dataset.rebalFill === 'clear') {
                    if (!keys.some(k => Number.isFinite(store.getTargets()[k]))) return;
                    return askConfirm({ title: '목표 지우기', message: '지금 보이는 종목의 목표 %를 모두 지울까요?', ok: '지우기' })
                        .then(yes => { if (yes) store.setTargets(rest); });
                }
                return store.setTargets({ ...rest, ...(rf.dataset.rebalFill === 'now' ? fillCurrent(items) : fillEqual(items)) });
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
            // 매수일 환율 찾기 (담기·고치기 칸)
            const fxForm = t('[data-form]')?.dataset.form;
            if (fxForm && fxHelp[fxForm]) {
                const help = fxHelp[fxForm];
                if (t('[data-fxh-find]')) return findFx(fxForm);
                if (t('[data-fxs-calc]')) return calcSplit(fxForm);
                if (t('[data-fxh-split]')) {
                    Object.assign(help, { split: !help.split, note: '', warn: false });
                    return refreshForm(fxForm);
                }
                if (t('[data-fxs-paste]')) return pasteSplit(fxForm);
                if (t('[data-fxs-add]')) {
                    help.rows.push({ date: '', amt: '' });
                    draw();
                    return requestAnimationFrame(() => view.querySelectorAll(`[data-form="${fxForm}"] [data-fxs-date]`)[help.rows.length - 1]?.focus());
                }
                const del = t('[data-fxs-del]');
                if (del && help.rows.length > 1) {
                    help.rows.splice(+del.dataset.fxsDel, 1);
                    return refreshForm(fxForm);
                }
            }
            // 미국 가격 칸 [$ ⇄ ₩]
            const curBtn = t('[data-pf-cur]');
            if (curBtn) {
                const kind = kindOf(curBtn);
                const c = curOf(kind);
                const next = ui.cur[c.key] === 'krw' ? 'usd' : 'krw';
                ui.cur = { ...ui.cur, [c.key]: next };
                remember();
                // 원화 칸은 지금 달러 × 환율로 새로 채워요
                const usdAmt = parseNumber(c.get()[c.name]);
                const krwText = usdAmt > 0 ? won(usdAmt * rateOf(c)) : '';
                c.set(`${c.name}Krw`, krwText);
                const wrap = curBtn.closest('.input-wrap');
                const proxy = wrap.querySelector('.krw-proxy');
                if (proxy) proxy.value = krwText;
                draw();
                requestAnimationFrame(() => wrap.querySelector(next === 'krw' ? '.krw-proxy' : '.pf-usd')?.focus());
                return;
            }
            // 카드 접기·펼치기, 바로가기 칩
            const fold = t('[data-fold]');
            if (fold) {
                const id = fold.dataset.fold;
                store.setFold(id, !folded(id));
                draw();
                // 접으면 카드가 짧아져서 화면 위로 밀려날 수 있어요 → 접은 카드가 보이게
                if (folded(id)) requestAnimationFrame(() => {
                    const el = slot(id);
                    if (el && el.getBoundingClientRect().top < slot('nav').getBoundingClientRect().bottom) el.scrollIntoView({ block: 'start' });
                });
                return;
            }
            const chip = t('[data-jump]');
            if (chip) return jump(chip.dataset.jump);
            // 캡처 글자로 담기
            if (t('[data-paste-open]')) {
                paste.open = true;
                picked = null;
                draw();
                return requestAnimationFrame(() => view.querySelector('[data-paste-text]')?.focus());
            }
            if (t('[data-paste-close]')) { paste.open = false; paste.target = null; return draw(); }
            // 주식 외 자산 카드의 [캡처 글자로 담기]: 같은 붙여넣기 칸(종목 담기 카드)을 열고 그 자리로
            if (t('[data-asset-paste]')) {
                if (assetOpen) { freshAssetForm(); assetOpen = null; }
                addOpen = true;
                paste.open = true;
                picked = null;
                draw();
                return requestAnimationFrame(() => {
                    view.querySelector('.pf-add')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
                    view.querySelector('[data-paste-text]')?.focus({ preventScroll: true });
                });
            }
            if (t('[data-paste-clear]')) {
                Object.assign(paste, { text: '', rows: [], note: '', warn: false, target: null, mode: 'hold' });
                const box = view.querySelector('[data-paste-text]');
                if (box) box.value = '';
                slot('paste').__html = '';
                return draw();
            }
            if (t('[data-paste-read]')) return readPaste();
            if (t('[data-paste-apply]')) return applyPaste();
            const pAct = t('[data-paste-act]');
            if (pAct) {
                const [id, act] = pAct.dataset.pasteAct.split(':');
                const r = pasteRow(id);
                if (r?.kind === 'trade') {
                    r.act = act;
                    calcTrade(r);
                    r.checked = act !== 'skip' && activeRecs(r).length > 0;
                } else if (r) Object.assign(r, { act, checked: act === 'replace' });
                return draw();
            }
            const pFind = t('[data-paste-find]');
            if (pFind) {
                const r = pasteRow(pFind.dataset.pasteFind);
                if (!r) return;
                paste.target = r.id;
                picked = null;
                draw();
                // 위 검색 칸에 캡처 이름을 넣어 바로 찾아 보게 (못 찾으면 코드나 다른 이름으로 다시)
                const input = searchBox.input;
                input.value = (r.raw ?? '').replace(/\bETF\b/gi, '').trim();
                input.scrollIntoView({ block: 'center', behavior: 'smooth' });
                input.focus({ preventScroll: true });
                input.dispatchEvent(new Event('input', { bubbles: true }));
                return;
            }
            // [+ 담기] / [닫기]: 종목 담기 칸 열고 닫기
            if (t('[data-add-open]')) {
                addOpen = !(addOpen || picked);
                if (!addOpen) picked = null;
                draw();
                if (addOpen) requestAnimationFrame(() => {
                    view.querySelector('.pf-add')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
                    view.querySelector('[data-search] input')?.focus({ preventScroll: true });
                });
                return;
            }
            if (t('[data-add-close]')) { addOpen = false; picked = null; paste.open = false; paste.target = null; return draw(); }
            // 주식 외 자산
            if (t('[data-asset-new]')) {
                if (assetOpen === 'new') { freshAssetForm(); assetOpen = null; return draw(); }
                return openAsset('new');
            }
            if (t('[data-asset-jump]')) {
                addOpen = false; picked = null; paste.open = false;
                return openAsset('new');
            }
            const at = t('[data-asset-toggle]');
            if (at) {
                if (assetOpen === at.dataset.assetToggle) { freshAssetForm(); assetOpen = null; return draw(); }
                return openAsset(at.dataset.assetToggle);
            }
            const aType = t('[data-af-type]');
            if (aType) {
                if (aType.dataset.afType === assetType) return;
                assetType = aType.dataset.afType;
                const keep = assetValues.name;
                freshAssetForm();
                assetValues = { ...assetDefaults(assetType), ...(keep && assetType === 'value' ? { name: keep } : {}) };
                assetError = '';
                return draw();
            }
            const aPick = t('[data-af-pick]');
            if (aPick) {
                const k = aPick.dataset.afPick;
                if (assetValues[k] === aPick.dataset.val) return;
                assetValues = { ...assetValues, [k]: aPick.dataset.val };
                if (k === 'cur') freshAssetForm();   // $ ⇄ 원 칸 모양이 바뀌어요
                return draw();
            }
            if (t('[data-af-save]')) return saveAsset();
            if (t('[data-af-cancel]')) { freshAssetForm(); assetOpen = null; return draw(); }
            if (t('[data-af-remove]')) return removeAssetNow();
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
            if (t('[data-hist-fill]')) return fillHistory();
            if (t('[data-hist-clear-est]')) {
                const n = store.clearEstHistory();
                fill = {};
                showToast(`거래 내역으로 채운 기록 ${n}일을 지웠어요`);
                return draw();
            }
            const ly = t('[data-log-year]');
            if (ly) { ui.logYear = ly.dataset.logYear; remember(); return draw(); }
            if (t('[data-backup-save]')) {
                downloadBackup();
                return showToast('백업 파일을 저장했어요');
            }
            // 저장된 데이터를 못 읽었을 때 (복구 카드) · 보관한 원본 (백업 카드)
            if (t('[data-recover-reload]')) return location.reload();
            if (t('[data-recover-download]')) {
                downloadRaw(store.getProblem()?.raw ?? store.getBroken() ?? '');
                return showToast('원본을 내려받았어요. 필요 없으면 직접 지워 주세요');
            }
            if (t('[data-recover-good]')) {
                if (!store.restoreGood()) return showToast('되돌리지 못했어요. 원본을 먼저 내려받아 주세요');
                showToast('정상본으로 되돌렸어요');
                autoFx();
                return load();
            }
            if (t('[data-recover-new]')) return startNew();
            if (t('[data-broken-clear]')) return clearBroken();
            // 과거 매수일로 담은 미국 종목의 환율 바로잡기
            if (t('[data-fxfix-load]')) return loadFxFix();
            const fxOk = t('[data-fxfix-ok]');
            if (fxOk) return applyFxFix(fxOk.dataset.fxfixOk);
            const fxKeep = t('[data-fxfix-keep]');
            if (fxKeep) return store.updateTrade(fxKeep.dataset.fxfixKeep, { fxOk: true });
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
                if (removed?.type === 'split') {
                    store.removeTrade(removed.id);
                    store.updateHolding(removed.holdingId, removed.before);
                    store.restoreHistory(removed.days);
                    recordToday();
                    if (isOnline()) fillHistory(true, true);
                } else if (removed?.type === 'trade') store.restoreTrade(removed);
                else if (removed?.type === 'asset') store.restoreAsset(removed);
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
                // 종목 정보는 넘겨받은 종목으로 국내/해외를 정해요 (계산기의 [국내 | 해외] 선택은 그대로)
                ctx.sendTo('stock', { stock: stockOf(h) });
            }
        });

        // 펼치기(<details>)의 toggle은 위로 전달되지 않아서 capture로 받아요
        view.addEventListener('toggle', (e) => {
            if (e.target.matches?.('.pf-rebal-settings')) rebalSetOpen = e.target.open;
        }, true);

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
            // 금·코인은 밤·주말에도 움직여서 1분마다 (주식 없이 자산만 있어도). 국내가 거래 중이면 국내와 같이 30초마다
            const otherDue = ticks % 2 === 0 && store.getAssets().some(a => a.type === 'gold' || a.type === 'coin');
            if (krOpen || usDue || otherDue) load({ kr: krOpen, us: usDue, other: krOpen || otherDue });
        }, AUTO_REFRESH_MS);

        /**
         * 담은 게 없을 때(처음·기기 데이터 삭제 뒤)는 맨 위(안내·종목 담기)를 보여줘요.
         * 아이폰 사파리에서 들어오자마자 맨 아래 백업 카드로 내려가 있다는 말이 있어서, 늦게 오는 자료로 다시 그린 뒤에도 한 번 더 올려요.
         * 사용자가 화면을 만지거나 스크롤한 뒤에는 건드리지 않아요.
         */
        let touched = false;
        const markTouched = () => { touched = true; };
        ['touchstart', 'wheel', 'keydown', 'mousedown'].forEach(n => window.addEventListener(n, markTouched, { once: true, passive: true }));
        const topIfEmpty = () => {
            if (touched || !view.isConnected || ctx.received?.payload?.stock) return;
            if (store.getHoldings().length || store.getAssets().length) return;
            if (window.scrollY > 0) window.scrollTo(0, 0);
        };
        requestAnimationFrame(topIfEmpty);
        setTimeout(topIfEmpty, 600);
        setTimeout(() => { topIfEmpty(); ['touchstart', 'wheel', 'keydown', 'mousedown'].forEach(n => window.removeEventListener(n, markTouched)); }, 2000);

        // 국내 ETF 분류 번호 (과세 ETF 자동 분류용). 목록은 검색과 함께 쓰는 거라 한 번만 받아요
        if (!etfTabs) {
            loadStockList('kr').then(list => {
                etfTabs = new Map(list.items.filter(x => x.market === 'E').map(x => [x.code, x.etfTab]));
                draw();
                topIfEmpty();
            }).catch(() => {});
        }

        // 오래 보관(persist) 상태는 확인만 해요 (요청은 [담기]·불러오기처럼 사용자가 누를 때)
        checkPersist().then(() => { draw(); topIfEmpty(); });

        // 처음: 30초 안에 받은 시세가 있으면 그대로, 아니면 새로 받기
        if (store.getHoldings().some(h => h.kind === 'us') || store.getAssets().some(a => a.type === 'gold' || (a.type === 'value' && a.cur === 'usd'))) autoFx();
        if (Date.now() - live.time > AUTO_REFRESH_MS) load();
        else draw();

        // 하루 한 번: 날짜별 종가 이어 받기 → 앱을 안 연 날 채우기 (중계 서버가 있을 때, 시세 받기가 먼저 끝나게 조금 뒤에)
        if (hasRelay() && store.getTrades().some(x => x.side === 'buy' || x.side === 'sell')) {
            let last = null;
            try { last = localStorage.getItem(SYNC_KEY); } catch { /* 막혀 있으면 매번 */ }
            if (last !== today()) {
                setTimeout(() => {
                    if (!view.isConnected || !isOnline()) return;
                    try { localStorage.setItem(SYNC_KEY, today()); } catch { /* 막혀 있으면 매번 */ }
                    fillHistory(true, true);
                }, 3000);
            }
        }

        // 유명 포트폴리오 목록 ([유명 포트폴리오 비율로] 고르기)
        if (store.getHoldings().length) loadFamous();

        // 유명 포트폴리오에서 "비중 맞추기에 적용"으로 왔으면: 목표는 이미 바뀌었어요 → 비중 맞추기 카드를 펼치고 되돌리기 줄
        const fromFamous = ctx.received?.payload?.rebalFrom;
        if (fromFamous) {
            rebalApplied = { name: String(fromFamous.name ?? ''), before: fromFamous.before ?? {}, beforePicks: fromFamous.beforePicks ?? [] };
            requestAnimationFrame(() => jump('rebal'));
            // 새 후보가 있으면 그 시세를 받아요 (방금 받은 시세가 있어도 후보 몫은 없어서)
            if (store.getPicks().some(p => !store.getQuotes()[store.quoteKey(p.kind, p.code)])) setTimeout(() => { if (view.isConnected) load(); }, 300);
        }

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
