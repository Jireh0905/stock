/**
 * received.js — 다른 기능에서 값을 넘겨받았을 때의 공통 표시
 *
 * 값이 들어간 칸을 잠깐 강조하고, 어디서 무엇이 왔는지 알림을 띄워요.
 * 값을 받는 모든 계산기(손익·분할 매매·하락 대응·목표가·배당·적립식·손실 회복)가 함께 써요. (받는 기능마다 같은 코드를 반복하지 않도록)
 */
import { showToast } from './toast.js';

/**
 * @param {HTMLElement} view - 기능 화면
 * @param {string[]} names - 강조할 입력칸 name 목록 (예: ['buyPriceD', 'quantityD'])
 *                          같은 name이 여러 줄에 있으면 (물타기 추가 매수 줄처럼) 모두 강조해요
 * @param {string} message - 알림 문구
 */
export function showReceived(view, names, message) {
    names.forEach(name => {
        view.querySelectorAll(`input[name="${name}"]`).forEach(input => {
            input.classList.add('flash');
            input.addEventListener('animationend', () => input.classList.remove('flash'), { once: true });
        });
    });
    // 달러 금액 뒤 조사: "$97.44을" → "$97.44를" ("97.44달러를"로 읽혀서)
    showToast(message.replace(/(\$[\d,.]+)을/g, '$1를'));
}
