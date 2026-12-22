/**
 * price-history.js — 받은 날짜별 종가를 이 기기에 저장 (IndexedDB)
 *
 * 한 번 받은 기간은 다시 받지 않고, 모자란 앞쪽(더 오래된 날)·뒤쪽(새로 생긴 날)만 받아서 붙여요.
 * MFC로 치면 처음에 한 번 받아 로컬 캐시 파일로 두고, 다음부터는 마지막 날짜 이후만 덧붙이는 방식이에요.
 *
 * 포트폴리오(localStorage, 약 5MB)와 따로 IndexedDB에 둬요 → 시세가 늘어도 포트폴리오 저장이 실패하지 않아요.
 * 백업 파일에는 넣지 않아요 (다시 받을 수 있어서). 기기 저장 데이터 삭제 때 함께 지워요 (clearPrices).
 *
 * 저장 모양 (종목마다 한 줄): { key: 'kr:005930', rows: [['2021-01-04', 83000], ...], from, to, at, code, missing? }
 *   from·to: 받아 본 기간 (휴장일·상장 전이라 값이 없어도 받아 본 기간이에요) · at: 마지막으로 받은 시각
 *   split: 이 종목에 적힌 마지막 분할·병합 날 (달라지면 옛 기준 종가가 섞일 수 있어 처음부터 다시 받아요)
 *   missing: 중계가 종목을 못 찾았어요 → 7일 동안 다시 묻지 않아요
 * 오늘 값은 장중에 바뀌어서 저장하지 않아요 (국내는 어제까지).
 * 미국은 뉴욕 시각으로 장이 끝나 종가가 굳은 날까지만 저장해요 (usSettledDay). 한국 0~6시(서머타임 5시)에는
 * 미국 "어제" 장이 아직 진행 중이라, 한국 날짜로 어제까지 받으면 장중 값이 그날 종가로 굳어 버려요.
 */
import { fetchDaily } from './price-relay.js';

const DB_NAME = 'jireh-prices';
const STORE = 'series';
const RETRY_MISSING = 7 * 864e5;
const RECHECK = 6 * 3600e3;   // 뒤쪽(새 날)은 6시간에 한 번만 물어봐요

/** 날짜별 종가를 마지막으로 이어 받은 날 (하루 한 번만, localStorage — 포트폴리오 화면이 쓰고 기기 저장 데이터 삭제 때 지워요) */
export const SYNC_KEY = 'stockTools.priceSync';

let dbPromise = null;
/**
 * 지우기 세대: clearPrices(이 탭)·다른 탭의 삭제(versionchange) 때 1씩 올려요.
 * 받는 중이던 종목은 끝나도 저장하지 않아요 (지운 뒤에 시세 저장소가 다시 생기지 않게).
 */
let gen = 0;

/** DB 열기 (한 번만) */
function openDb() {
    if (!('indexedDB' in globalThis)) return Promise.reject(new Error('이 브라우저는 IndexedDB를 못 써요'));
    dbPromise ??= new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'key' });
        req.onsuccess = () => {
            const db = req.result;
            // 다른 탭이 지우려고 하면 이 탭의 연결을 닫아 비켜 줘요 (안 닫으면 그 탭의 삭제가 이 탭을 닫을 때까지 미뤄져요)
            db.onversionchange = () => { gen++; db.close(); dbPromise = null; };
            resolve(db);
        };
        req.onerror = () => { dbPromise = null; reject(req.error); };
    });
    return dbPromise;
}

/** 요청 하나를 약속(Promise)으로 */
async function run(mode, fn) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(req?.result);
        tx.onerror = () => reject(tx.error);
    });
}

/** 저장한 종목 시세 (없으면 undefined) */
export const getSeries = (key) => run('readonly', st => st.get(key));
const putSeries = (rec) => run('readwrite', st => st.put(rec));

/** 기기에 저장한 시세 모두 지우기 */
export async function clearPrices() {
    gen++;
    try {
        const db = await dbPromise?.catch(() => null);
        db?.close();
    } catch { /* 닫기 실패는 무시 */ }
    dbPromise = null;
    await new Promise((resolve) => {
        const req = indexedDB.deleteDatabase(DB_NAME);
        req.onsuccess = req.onerror = req.onblocked = () => resolve();
    });
}

const addDays = (s, n) => new Date(Date.parse(`${s}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/**
 * 미국 장이 끝나 종가가 굳은 마지막 날 (뉴욕 날짜)
 * 정규장은 뉴욕 16시에 끝나요. 여유를 두고 뉴욕 18시가 지났으면 뉴욕 오늘, 아니면 뉴욕 어제예요.
 * (휴장일이면 그날 값이 없을 뿐이라 괜찮아요.) 시간대를 못 쓰는 브라우저는 UTC−5(겨울 기준, 여름에는 한 시간 더 기다려요)로 어림해요.
 */
function usSettledDay(now = new Date()) {
    let day, hour;
    try {
        const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
        }).formatToParts(now).map(x => [x.type, x.value]));
        day = `${p.year}-${p.month}-${p.day}`;
        hour = Number(p.hour);
    } catch {
        const ny = new Date(now.getTime() - 5 * 3600e3);
        day = ny.toISOString().slice(0, 10);
        hour = ny.getUTCHours();
    }
    return hour >= 18 ? day : addDays(day, -1);
}

/** 저장한 종가가 지금 적힌 분할·병합까지 반영한 것인지 */
const sameSplit = (rec, s) => (rec.split ?? null) === (s.split ?? null);

/** 날짜 순서로 합치기 (같은 날은 새 값) */
function merge(a, b) {
    const m = new Map(a);
    for (const [d, v] of b) m.set(d, v);
    return [...m].sort((x, y) => x[0].localeCompare(y[0]));
}

/**
 * 종목 시세를 from부터 어제까지 갖춰 두기 (모자란 기간만 받아요)
 * @param {{ kind, code, exchange?, split? }} s - split: 마지막 분할·병합 날 (없으면 비워요)
 * @param {string} from - 'YYYY-MM-DD'
 * @param {string} today - 'YYYY-MM-DD' (내 기기 날짜)
 * @returns {Promise<{ rows: Array<[string, number]>, fetched: boolean } | null>} 못 받았으면 null (저장한 것도 없을 때)
 */
export async function ensureSeries(s, from, today) {
    const key = `${s.kind}:${s.code}`;
    const g = gen;
    const yesterday = addDays(today, -1);
    // 미국: 종가가 굳은 날까지만 (한국 이른 아침에는 미국 "어제" 장이 아직 진행 중)
    const usEnd = s.kind === 'us' ? usSettledDay() : yesterday;
    const end = usEnd < yesterday ? usEnd : yesterday;
    let rec = await getSeries(key).catch(() => undefined);
    if (rec?.missing && Date.now() - rec.at < RETRY_MISSING) return null;
    if (rec?.missing) rec = undefined;
    if (rec && !sameSplit(rec, s)) rec = undefined;
    // 예전에 장중 값까지 받아 둔 기록: 굳지 않은 날은 버리고, 그 날부터 다시 받게 해요
    if (rec && rec.to > end) rec = { ...rec, to: end, rows: rec.rows.filter(r => r[0] <= end), at: 0 };
    const asks = [];
    if (!rec) asks.push([from, end]);
    else {
        if (from < rec.from) asks.push([from, addDays(rec.from, -1)]);
        if (rec.to < end && Date.now() - rec.at > RECHECK) asks.push([addDays(rec.to, 1), end]);
    }
    if (!asks.length) return { rows: rec.rows, fetched: false };
    let rows = rec?.rows ?? [];
    let code = rec?.code ?? null;
    let range = rec ? [rec.from, rec.to] : [from, end];
    for (const [a, b] of asks) {
        if (a > b) continue;
        const res = await fetchDaily(s, a, b);
        if (res.code) code = res.code;
        rows = merge(rows, res.rows.filter(r => r[0] <= end));
        range = [a < range[0] ? a : range[0], b > range[1] ? b : range[1]];
    }
    // 받는 동안 기기 저장 데이터를 지웠으면 저장하지 않아요
    if (g !== gen) return null;
    if (!rows.length && !code) {
        await putSeries({ key, rows: [], from, to: end, at: Date.now(), code: null, missing: true });
        return null;
    }
    await putSeries({ key, rows, from: range[0], to: range[1], at: Date.now(), code, ...(s.split ? { split: s.split } : {}) });
    return { rows, fetched: true };
}

/**
 * 여러 종목 갖춰 두기 (2개씩 동시에, 하나가 실패해도 나머지는 계속)
 * @param {Array<{ s, from }>} list
 * @param {(done: number, total: number) => void} onProgress
 * @returns {Promise<{ series: Map<string, Array>, failed: string[] }>} series: 'kr:005930' → rows
 */
export async function ensureMany(list, today, onProgress = () => {}) {
    const series = new Map();
    const failed = [];
    let done = 0;
    const queue = [...list];
    const g = gen;
    const worker = async () => {
        while (queue.length && g === gen) {   // 지웠으면 남은 종목은 받지 않아요
            const { s, from } = queue.shift();
            try {
                const r = await ensureSeries(s, from, today);
                if (r?.rows.length) series.set(`${s.kind}:${s.code}`, r.rows);
                else if (!r) failed.push(s.name ?? s.code);
            } catch (err) {
                console.warn('[날짜별 시세]', s.code, err);
                // 받기는 실패해도 저장해 둔 것이 있으면 써요 (지운 뒤에는 열지 않아요 — 빈 저장소가 다시 생기지 않게)
                const rec = g === gen ? await getSeries(`${s.kind}:${s.code}`).catch(() => undefined) : undefined;
                if (rec?.rows?.length && sameSplit(rec, s)) series.set(`${s.kind}:${s.code}`, rec.rows);
                else failed.push(s.name ?? s.code);
            }
            onProgress(++done, list.length);
        }
    };
    await Promise.all([worker(), worker()]);
    return { series, failed };
}
