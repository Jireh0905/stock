/**
 * portfolio/etf-tax.js — 국내 ETF가 "매매차익 과세 ETF"인지 자동으로 나누기
 *
 * 국내 상장 ETF의 매매차익 세금
 *   - 국내 주식형 ETF (KODEX 200 등): 매매차익 비과세 (주식처럼)
 *   - 그 밖의 ETF (해외 주식·원자재·채권·혼합 등): 매매차익에 배당소득세 15.4%
 *   - 어느 쪽이든 ETF는 증권거래세가 없어요.
 *
 * 나누는 근거: 네이버 ETF 분류 번호 (tools/update-stocks.py가 data/stocks.json 네번째 칸에 적어 둬요)
 *   1 국내 시장지수 · 2 국내 업종/테마 · 3 국내 파생(레버리지·인버스)  → 비과세
 *   4 해외 주식 · 5 원자재 · 6 채권 · 7 기타(혼합·TDF·머니마켓)        → 과세
 * 예외: 1~3번이어도 이름에 채권·혼합·TDF가 있으면 과세 (예: "KODEX 삼성전자채권혼합"이 1번에 있어요)
 * 목록에 없는 새 ETF(번호 0)는 이름으로 짐작해요.
 *
 * ⚠ 일반적인 기준이에요. 레버리지·인버스·커버드콜처럼 파생·옵션을 쓰는 상품은 상품마다 다를 수 있어서,
 *   화면에 체크칸을 두고 사용자가 바꿀 수 있게 했어요 (보유 종목의 etfTax: true/false, 없으면 자동).
 */

const TABS = {
    1: [false, '국내 시장지수 ETF'],
    2: [false, '국내 업종·테마 ETF'],
    3: [false, '국내 레버리지·인버스 ETF'],
    4: [true, '해외 주식 ETF'],
    5: [true, '원자재 ETF'],
    6: [true, '채권·금리 ETF'],
    7: [true, '혼합·기타 ETF'],
};

/** 국내 주식형 분류여도 과세로 보는 이름 (채권이 섞인 상품) */
const MIXED = /채권|혼합|TDF|머니마켓|금리/i;
/** 목록에 없는 새 ETF: 이 말이 들어 있으면 과세로 짐작 */
const TAXABLE_WORDS = /미국|S&P|나스닥|NASDAQ|다우|차이나|중국|항셍|일본|니케이|인도|베트남|유로|글로벌|선진국|신흥국|채권|국채|회사채|금리|KOFR|CD|머니마켓|TDF|혼합|금현물|골드|은선물|원유|WTI|구리|달러|엔선물|리츠/i;

/**
 * @param {{ market?: string, name: string, etfTab?: number }} stock - 국내 종목 (market 'E'가 ETF)
 * @returns {{ etf: boolean, taxable: boolean, reason: string }}
 *   etf가 false면 ETF가 아니라서(주식) 매매차익 세금이 없고 거래세가 붙어요.
 */
export function autoEtfTax(stock) {
    if (stock.market !== 'E') return { etf: false, taxable: false, reason: '' };
    const tab = TABS[stock.etfTab];
    if (tab) {
        if (!tab[0] && MIXED.test(stock.name)) return { etf: true, taxable: true, reason: '채권 혼합 ETF' };
        return { etf: true, taxable: tab[0], reason: tab[1] };
    }
    // 분류 번호가 없으면 (목록을 만든 뒤 새로 상장한 ETF) 이름으로 짐작
    return TAXABLE_WORDS.test(stock.name)
        ? { etf: true, taxable: true, reason: '이름으로 짐작: 해외·채권 등' }
        : { etf: true, taxable: false, reason: '이름으로 짐작: 국내 주식형' };
}

/**
 * 보유 종목의 최종 판단: 사용자가 바꿨으면(etfTax) 그 값, 아니면 자동
 * @param {object} h - 보유 종목 (국내)
 * @param {number} [etfTab] - 목록에서 찾은 분류 번호 (보유 종목에는 저장하지 않고 목록에서 찾아요)
 * @returns {{ etf: boolean, taxable: boolean, reason: string, manual: boolean, autoTaxable: boolean }}
 */
export function etfTaxOf(h, etfTab) {
    const auto = autoEtfTax({ market: h.market, name: h.name, etfTab });
    const manual = auto.etf && typeof h.etfTax === 'boolean';
    return { ...auto, taxable: manual ? h.etfTax : auto.taxable, manual, autoTaxable: auto.taxable };
}
