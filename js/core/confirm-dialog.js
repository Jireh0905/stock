/**
 * confirm-dialog.js — 앱 안에 그리는 확인창 (브라우저 confirm() 대신)
 *
 * 왜 직접 그리나요?
 *   브라우저의 confirm()은 일부 환경(앱 안 브라우저, 미리보기 창 등)에서 창을 띄우지 않고 바로 "취소"를 돌려줘요.
 *   그러면 버튼을 눌러도 아무 반응이 없는 것처럼 보여요. 그래서 <dialog>로 직접 띄워요.
 *   MFC로 치면 AfxMessageBox 대신 우리 모양의 CDialog를 DoModal로 띄우는 것과 같아요.
 *   다른 점은 DoModal처럼 멈춰 기다리지 않고, 고르면 Promise가 true/false로 끝나요 (await로 기다려요).
 *
 * 사용법
 *   if (await askConfirm({ title: '지울까요?', message: '되돌릴 수 없어요', ok: '지우기', danger: true })) { ... }
 */

/**
 * @param {{ title: string, message?: string, ok?: string, cancel?: string | null, danger?: boolean }} opt
 *   cancel: null이면 취소 버튼 없이 알림창으로 (확인 하나)
 * @returns {Promise<boolean>} 확인을 누르면 true, 취소·Esc·바깥 누르기는 false
 */
export function askConfirm({ title, message = '', ok = '확인', cancel = '취소', danger = false }) {
    return new Promise((resolve) => {
        const dlg = document.createElement('dialog');
        dlg.className = 'confirm-dlg';
        dlg.innerHTML = `
            <form method="dialog">
                <h2></h2>
                <p></p>
                <div class="confirm-btns">
                    <button type="submit" value="no" class="ghost-btn"></button>
                    <button type="submit" value="yes" class="confirm-ok${danger ? ' is-danger' : ''}"></button>
                </div>
            </form>`;
        // 글자는 textContent로 (종목 이름 같은 글자가 태그로 읽히지 않게), 줄바꿈은 CSS가 살려요
        dlg.querySelector('h2').textContent = title;
        dlg.querySelector('p').textContent = message;
        dlg.querySelector('[value="no"]').textContent = cancel ?? '';
        dlg.querySelector('[value="yes"]').textContent = ok;
        // cancel: null이면 알림창 (확인 버튼 하나)
        if (cancel === null) {
            dlg.querySelector('[value="no"]').remove();
            dlg.querySelector('.confirm-btns').classList.add('is-single');
        }
        // 바깥(어두운 배경)을 누르면 취소
        dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close('no'); });
        dlg.addEventListener('close', () => {
            resolve(dlg.returnValue === 'yes');
            dlg.remove();
        });
        document.body.append(dlg);
        dlg.showModal();
        (dlg.querySelector('[value="no"]') ?? dlg.querySelector('[value="yes"]')).focus();   // 실수로 Enter를 눌러도 지워지지 않게 취소에 먼저
    });
}
