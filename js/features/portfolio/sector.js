/**
 * portfolio/sector.js — 종목 → 섹터 (비중 도넛의 [섹터별])
 *
 * 주식: 트레이딩뷰 섹터 (영문 20개 → 한글). 증권사 앱에서 흔히 쓰는 GICS(IT·커뮤니케이션…)와 조금 달라요.
 *   예: 삼성전자·애플 = 전자기술, 카카오 = 기술 서비스, 리츠 = 금융
 * ETF: 트레이딩뷰에는 "기타 · 펀드"로만 오고 안에 담긴 종목은 받을 수 없어서, ETF 종류별 칸으로 묶어요.
 *   국내 ETF: 네이버 ETF 분류 번호 (과세 ETF 분류와 같은 번호, data/stocks.json) / 미국 ETF: "ETF · 미국"
 * 직접 지정: 보유 종목의 sector(키)가 있으면 그것 (예: 반도체 ETF → 전자기술, 리츠 → 부동산·리츠)
 */

/** 트레이딩뷰 섹터 → 한글 */
export const SECTOR_KO = {
    'Electronic Technology': '전자기술',
    'Technology Services': '기술 서비스',
    'Finance': '금융',
    'Health Technology': '헬스케어 기술',
    'Health Services': '헬스케어 서비스',
    'Consumer Durables': '내구소비재',
    'Consumer Non-Durables': '비내구소비재',
    'Consumer Services': '소비자 서비스',
    'Retail Trade': '소매 유통',
    'Distribution Services': '도매 유통',
    'Producer Manufacturing': '산업재 제조',
    'Process Industries': '소재·화학',
    'Non-Energy Minerals': '철강·비철금속',
    'Energy Minerals': '에너지',
    'Utilities': '유틸리티',
    'Transportation': '운송',
    'Communications': '통신',
    'Commercial Services': '상업 서비스',
    'Industrial Services': '산업 서비스',
    'Government': '정부',
    'Miscellaneous': '기타',
};

/** 국내 ETF 분류 번호 → 칸 이름 */
const ETF_KR = {
    1: 'ETF · 국내 지수', 2: 'ETF · 국내 업종/테마', 3: 'ETF · 레버리지/인버스',
    4: 'ETF · 해외 주식', 5: 'ETF · 원자재', 6: 'ETF · 채권', 7: 'ETF · 혼합/기타',
};

/** 직접 고를 수 있는 칸 (트레이딩뷰 섹터 + 자주 쓰는 몇 개) */
export const SECTOR_CHOICES = [
    ...Object.values(SECTOR_KO).filter(x => x !== '기타' && x !== '정부'),
    '부동산·리츠', '채권', '원자재', '현금성', '기타',
];

/**
 * @param {object} h - 보유 종목
 * @param {object | null} tv - 트레이딩뷰 칸 (sector, type) — 아직 못 받았으면 null
 * @param {number} [etfTab] - 국내 ETF 분류 번호
 * @returns {{ label: string | null, auto: string | null, manual: boolean, etf: boolean }}
 *   label이 null이면 아직 모름 (트레이딩뷰를 받는 중)
 */
export function sectorOf(h, tv, etfTab) {
    const etf = h.kind === 'kr' ? h.market === 'E' : (h.type === 'E' || tv?.type === 'fund');
    let auto = null;
    if (etf) auto = h.kind === 'kr' ? (ETF_KR[etfTab] ?? 'ETF · 국내') : 'ETF · 미국';
    else if (tv) auto = SECTOR_KO[tv.sector] ?? (tv.sector ? tv.sector : '기타');
    const manual = typeof h.sector === 'string' && h.sector !== '';
    return { label: manual ? h.sector : auto, auto, manual, etf };
}
