/**
 * storage-guard.js — 이 사이트 저장소를 "오래 보관"으로 해 달라고 브라우저에 요청해요 (navigator.storage.persist)
 *
 * 왜 필요한가요?
 *   브라우저는 기기 저장 공간이 모자라면 오래 안 쓴 사이트의 데이터(localStorage 포함)를 스스로 지울 수 있어요.
 *   "오래 보관"이 허용되면 그렇게 자동으로 지우는 대상에서 빠져요.
 *   사용자가 직접 지우는 것(메뉴의 기기 저장 데이터 삭제, 브라우저의 사이트 데이터 삭제)은 막지 않아요.
 *
 * 브라우저마다 허용 방법이 달라요
 *   크롬·엣지·삼성 인터넷: 묻지 않고 브라우저가 판단 (자주 방문·북마크·설치 등)
 *   파이어폭스: 허용할지 묻는 창이 떠요 → 그래서 [담기]처럼 사용자가 누른 순간에만 요청해요
 *   사파리(17 이상): 브라우저가 판단 (홈 화면에 추가한 웹앱인지 등)
 * MFC로 치면 레지스트리에 "이 설정은 정리 도구가 지우지 마세요" 표시를 해 달라고 OS에 부탁하는 것과 비슷해요.
 */

/** @type {'unknown' | 'yes' | 'no' | 'unsupported'} */
let state = 'unknown';

/** 지금 보호 상태 (checkPersist·requestPersist 뒤에 바뀌어요) */
export const persistState = () => state;

/** 이미 보호됐는지 확인만 해요 (묻는 창 없음, 화면을 열 때) */
export async function checkPersist() {
    if (!navigator.storage?.persisted) return (state = 'unsupported');
    try {
        state = (await navigator.storage.persisted()) ? 'yes' : 'no';
    } catch {
        state = 'unsupported';
    }
    return state;
}

/**
 * 보호를 요청해요. 사용자가 무언가 누른 순간에만 불러요 (파이어폭스는 묻는 창이 떠요).
 * 이미 보호됐으면 다시 묻지 않아요.
 */
export async function requestPersist() {
    if (!navigator.storage?.persist) return (state = 'unsupported');
    if (state === 'yes') return state;
    try {
        state = (await navigator.storage.persist()) ? 'yes' : 'no';
    } catch {
        state = 'no';
    }
    return state;
}
