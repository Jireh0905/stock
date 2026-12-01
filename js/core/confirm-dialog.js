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
 *   const text = await askText({ title: '붙여넣기', placeholder: '여기에 붙여 넣으세요' });   // 취소면 null
 *   await showText({ title: '직접 복사하세요', text });                                       // 읽기 전용 글자 + [복사]
 */

/**
 * @param {{ title: string, message?: string, ok?: string, cancel?: string | null, danger?: boolean,
 *           files?: { title: string, place: string[], items: string[], note?: string } }} opt
 *   cancel: null이면 취소 버튼 없이 알림창으로 (확인 하나)
 *   files: 메시지 아래에 덧붙이는 "직접 지울 파일" 칸 — 저장 위치(place) 줄과 파일 이름 목록(items, 길면 안에서 스크롤)
 * @returns {Promise<boolean>} 확인을 누르면 true, 취소·Esc·바깥 누르기는 false
 */
export function askConfirm({ title, message = '', ok = '확인', cancel = '취소', danger = false, files = null }) {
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
        if (files) dlg.querySelector('p').after(filesBox(files));
        // cancel: null이면 알림창 (확인 버튼 하나)
        if (cancel === null) {
            dlg.querySelector('[value="no"]').remove();
            dlg.querySelector('.confirm-btns').classList.add('is-single');
        }
        const finish = whenDone(dlg, (v) => resolve(v === 'yes'));
        // 버튼을 누르면 바로 끝내요 (창 닫힘 알림(close)만 기다리면 환경에 따라 늦거나 안 와서 버튼이 반응 없어 보였어요)
        dlg.querySelectorAll('.confirm-btns button').forEach(b => b.addEventListener('click', (e) => { e.preventDefault(); finish(b.value); }));
        document.body.append(dlg);
        dlg.showModal();
        (dlg.querySelector('[value="no"]') ?? dlg.querySelector('[value="yes"]')).focus();   // 실수로 Enter를 눌러도 지워지지 않게 취소에 먼저
    });
}

/**
 * 창을 끝내는 길을 하나로 모아요: 버튼 · Esc · 바깥 누르기 · 창 닫힘(close). 어느 길로 와도 한 번만 끝나요.
 * @param {HTMLDialogElement} dlg
 * @param {(value: 'yes' | 'no') => void} done
 * @returns {(value: string) => void} 버튼에서 부를 끝내기 함수
 */
function whenDone(dlg, done) {
    let ended = false;
    const finish = (value) => {
        if (ended) return;
        ended = true;
        done(value === 'yes' ? 'yes' : 'no');
        if (dlg.open) dlg.close();
        dlg.remove();
    };
    dlg.addEventListener('click', (e) => { if (e.target === dlg) finish('no'); });       // 바깥(어두운 배경)
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); finish('no'); });        // Esc
    dlg.addEventListener('close', () => finish(dlg.returnValue));                      // 그 밖에 닫힌 경우
    return finish;
}

/** "직접 지울 파일" 칸: 제목 → 저장 위치 → 파일 목록(스크롤) → 덧붙임 (모두 textContent라 이름이 태그로 읽히지 않아요) */
function filesBox({ title, place = [], items = [], note = '' }) {
    const box = document.createElement('div');
    box.className = 'confirm-files';
    const h = document.createElement('p');
    h.className = 'confirm-files-title';
    h.textContent = title;
    const where = document.createElement('div');
    where.className = 'confirm-files-place';
    place.forEach(line => { const d = document.createElement('div'); d.textContent = line; where.append(d); });
    box.append(h);
    if (place.length) box.append(where);
    // 파일이 없으면(복사만 했을 때) 빈 목록 칸을 그리지 않아요
    if (items.length) {
        const list = document.createElement('ul');
        list.className = 'confirm-files-list';
        list.tabIndex = 0;   // 키보드로도 목록을 스크롤할 수 있게
        items.forEach(name => { const li = document.createElement('li'); li.textContent = name; list.append(li); });
        box.append(list);
    }
    if (note) {
        const n = document.createElement('p');
        n.className = 'confirm-files-note';
        n.textContent = note;
        box.append(n);
    }
    return box;
}

/** 글자 칸이 있는 창 (공용 틀). readOnly면 보여주기만 하고 [복사] 버튼을 줘요 */
function textDialog({ title, message = '', ok, cancel, placeholder = '', text = '', readOnly = false, onCopy = null }) {
    return new Promise((resolve) => {
        const dlg = document.createElement('dialog');
        dlg.className = 'confirm-dlg confirm-text-dlg';
        dlg.innerHTML = `
            <form method="dialog">
                <h2></h2>
                <p></p>
                <textarea class="confirm-textarea" rows="6" spellcheck="false" autocomplete="off"></textarea>
                <div class="confirm-btns">
                    <button type="submit" value="no" class="ghost-btn"></button>
                    <button type="submit" value="yes" class="confirm-ok"></button>
                </div>
            </form>`;
        dlg.querySelector('h2').textContent = title;
        dlg.querySelector('p').textContent = message;
        const area = dlg.querySelector('textarea');
        area.placeholder = placeholder;
        area.value = text;
        area.readOnly = readOnly;
        dlg.querySelector('[value="no"]').textContent = cancel;
        const yes = dlg.querySelector('[value="yes"]');
        yes.textContent = ok;
        if (readOnly) {
            // [복사]: 글자를 골라 복사해요 (클립보드가 막힌 환경이면 골라진 채로 두어 직접 복사하게)
            yes.type = 'button';
            // 실제로 복사했을 때 한 번만 알려요 ([복사] 버튼이든, 직접 골라 Ctrl+C·길게 눌러 복사든)
            let copied = false;
            const markCopied = () => { if (!copied) { copied = true; onCopy?.(); } };
            area.addEventListener('copy', markCopied);
            yes.addEventListener('click', async () => {
                area.select();
                try { await navigator.clipboard.writeText(area.value); yes.textContent = '복사했어요'; markCopied(); }
                catch {
                    // execCommand는 복사하면 true (copy 이벤트도 와요), 막혔으면 false
                    let done = false;
                    try { done = document.execCommand('copy'); } catch { /* 아래 안내 */ }
                    yes.textContent = done ? '복사했어요' : '글자를 길게 눌러 복사하세요';
                }
            });
        }
        // 확인이면 넣은 글자, 아니면 null (읽기 전용 창은 [닫기]로만 끝나요)
        const finish = whenDone(dlg, (v) => resolve(v === 'yes' && !readOnly ? area.value : null));
        dlg.querySelector('[value="no"]').addEventListener('click', (e) => { e.preventDefault(); finish('no'); });
        if (!readOnly) yes.addEventListener('click', (e) => { e.preventDefault(); finish('yes'); });
        document.body.append(dlg);
        dlg.showModal();
        if (readOnly) area.select(); else area.focus();
    });
}

/**
 * 글자를 붙여 넣는 창
 * @returns {Promise<string | null>} 확인이면 넣은 글자, 취소면 null
 */
export const askText = ({ title, message = '', ok = '확인', cancel = '취소', placeholder = '' }) =>
    textDialog({ title, message, ok, cancel, placeholder });

/** 글자를 보여주고 직접 복사하게 하는 창 (클립보드에 못 넣었을 때) */
export const showText = ({ title, message = '', text, onCopy = null }) =>
    textDialog({ title, message, ok: '복사', cancel: '닫기', text, readOnly: true, onCopy });
