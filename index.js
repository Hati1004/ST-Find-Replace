(() => {
  'use strict';
  if (window.__stTextEditorFRLoaded) return;
  window.__stTextEditorFRLoaded = true;

  const ID = 'stfr';
  const $ = (selector) => document.querySelector(selector);
  const ui = (part) => $(`#${ID}-${part}`);

  // ---- 저장 (브라우저 localStorage, 실패해도 동작) ----
  const LS_KEY = 'stfr_settings';
  const LS_TEXT = 'stfr_text';
  const defaultPrefs = () => ({ floating: true, pos: null });
  function loadPrefs() {
    try { return Object.assign(defaultPrefs(), JSON.parse(localStorage.getItem(LS_KEY) || '{}')); }
    catch { return defaultPrefs(); }
  }
  function savePrefs() { try { localStorage.setItem(LS_KEY, JSON.stringify(prefs)); } catch { /* ignore */ } }
  let prefs = loadPrefs();
  let suppressClick = false;
  let saveTimer = null;
  const undoStack = [];

  function notify(message, type = 'info') {
    if (window.toastr?.[type]) window.toastr[type](message, '텍스트 편집기');
    else console.log(`[ST Text Editor] ${message}`);
  }

  // ---- 떠 있는 버튼 ----
  function applyFloating() {
    const btn = ui('launch');
    if (!btn) return;
    btn.hidden = !prefs.floating;
    const w = btn.offsetWidth || 44, h = btn.offsetHeight || 44;
    const vw = window.innerWidth, vh = window.innerHeight;
    const p = prefs.pos || { fx: 1, fy: 0.55 };
    const left = Math.min(Math.max(4, p.fx * (vw - w)), Math.max(4, vw - w - 4));
    const top = Math.min(Math.max(48, p.fy * (vh - h)), Math.max(48, vh - h - 4));
    Object.assign(btn.style, { left: `${left}px`, top: `${top}px`, right: 'auto', bottom: 'auto' });
  }
  function enableDrag(btn) {
    let start = null, moved = false;
    btn.addEventListener('pointerdown', (e) => {
      start = { x: e.clientX, y: e.clientY, l: btn.offsetLeft, t: btn.offsetTop };
      moved = false;
      try { btn.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    });
    btn.addEventListener('pointermove', (e) => {
      if (!start) return;
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (!moved && Math.hypot(dx, dy) < 6) return;
      moved = true;
      const w = btn.offsetWidth, h = btn.offsetHeight;
      const left = Math.min(Math.max(4, start.l + dx), window.innerWidth - w - 4);
      const top = Math.min(Math.max(4, start.t + dy), window.innerHeight - h - 4);
      btn.style.left = `${left}px`; btn.style.top = `${top}px`;
      btn.style.right = 'auto'; btn.style.bottom = 'auto';
    });
    const end = () => {
      if (!start) return;
      const wasMoved = moved;
      start = null;
      if (!wasMoved) return;
      const w = btn.offsetWidth, h = btn.offsetHeight;
      prefs.pos = {
        fx: btn.offsetLeft / Math.max(1, window.innerWidth - w),
        fy: btn.offsetTop / Math.max(1, window.innerHeight - h),
      };
      savePrefs();
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 80);
    };
    btn.addEventListener('pointerup', end);
    btn.addEventListener('pointercancel', end);
  }

  // ---- 마법봉(확장) 메뉴 / 확장 설정 ----
  function addWandMenu() {
    if ($('#stfr-wand')) return true;
    const menu = $('#extensionsMenu');
    if (!menu) return false;
    menu.insertAdjacentHTML('beforeend',
      `<div id="stfr-wand" class="list-group-item flex-container flexGap5" title="텍스트 편집기">
         <div class="fa-solid fa-pen-to-square extensionsMenuExtensionButton"></div><span>텍스트 편집기</span>
       </div>`);
    $('#stfr-wand').addEventListener('click', () => toggle(true));
    return true;
  }
  function addSettings() {
    if ($('#stfr-settings')) return true;
    const host = $('#extensions_settings2') || $('#extensions_settings');
    if (!host) return false;
    host.insertAdjacentHTML('beforeend',
      `<div id="stfr-settings" class="extension_container">
         <div class="inline-drawer">
           <div class="inline-drawer-toggle inline-drawer-header">
             <b>텍스트 편집기 (찾기/바꾸기)</b>
             <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
           </div>
           <div class="inline-drawer-content">
             <div class="flex-container">
               <div id="stfr-open" class="menu_button menu_button_icon"><i class="fa-solid fa-pen-to-square"></i><span>열기</span></div>
               <div id="stfr-reset" class="menu_button menu_button_icon"><i class="fa-solid fa-arrows-rotate"></i><span>버튼 위치 초기화</span></div>
             </div>
             <label class="checkbox_label"><input id="stfr-floating" type="checkbox"><span>떠 있는 버튼 표시</span></label>
           </div>
         </div>
       </div>`);
    const cb = ui('floating');
    cb.checked = !!prefs.floating;
    cb.addEventListener('change', () => { prefs.floating = cb.checked; savePrefs(); applyFloating(); syncIconBtn(); });
    ui('open').addEventListener('click', () => toggle(true));
    ui('reset').addEventListener('click', () => { prefs.pos = null; prefs.floating = true; cb.checked = true; savePrefs(); applyFloating(); syncIconBtn(); notify('버튼 위치를 초기화했어요.', 'success'); });
    return true;
  }
  function mountMenus(tries = 0) {
    const a = addWandMenu(), b = addSettings();
    if ((!a || !b) && tries < 20) setTimeout(() => mountMenus(tries + 1), 500);
  }

  // ---- 편집기 로직 ----
  const editor = () => ui('editor');
  const norm = (s) => s.replace(/\r\n?/g, '\n');
  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function opts() {
    return { find: norm(ui('find').value), replacement: norm(ui('replace').value), cs: ui('case').checked };
  }
  function makeRe(find, cs) { return new RegExp(escapeRe(find), cs ? 'g' : 'gi'); }

  function updateInfo() {
    const text = editor().value;
    const lines = text.length ? text.split('\n').length : 0;
    ui('info').textContent = `${text.length.toLocaleString()}자 · ${lines.toLocaleString()}줄`;
  }
  function updateCount() {
    const { find, cs } = opts();
    const el = ui('count');
    if (!find) { el.textContent = ''; return 0; }
    const n = (editor().value.match(makeRe(find, cs)) || []).length;
    el.textContent = `${n}개 발견`;
    return n;
  }
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { try { localStorage.setItem(LS_TEXT, editor().value); } catch { /* ignore */ } }, 300);
  }
  function onEditorChange() { updateInfo(); updateCount(); scheduleSave(); }

  function setEditorValue(value, selStart, selEnd) {
    const ta = editor();
    ta.value = value;
    if (typeof selStart === 'number') ta.setSelectionRange(selStart, selEnd ?? selStart);
    onEditorChange();
  }
  function pushUndo() {
    const ta = editor();
    undoStack.push({ text: ta.value, s: ta.selectionStart, e: ta.selectionEnd });
    if (undoStack.length > 30) undoStack.shift();
  }

  // 선택 위치로 스크롤 (줄바꿈 포함 정확 계산)
  function scrollToIndex(ta, idx) {
    const cs = getComputedStyle(ta);
    const mirror = document.createElement('div');
    ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'tabSize',
      'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'].forEach(k => { mirror.style[k] = cs[k]; });
    Object.assign(mirror.style, {
      position: 'absolute', visibility: 'hidden', top: '0', left: '-9999px',
      boxSizing: 'border-box', width: `${ta.clientWidth}px`, whiteSpace: 'pre-wrap', wordWrap: 'break-word', overflowWrap: 'break-word',
    });
    mirror.textContent = ta.value.slice(0, idx);
    const marker = document.createElement('span');
    marker.textContent = '\u200b';
    mirror.appendChild(marker);
    document.body.appendChild(mirror);
    const y = marker.offsetTop;
    document.body.removeChild(mirror);
    ta.scrollTop = Math.max(0, y - ta.clientHeight / 3);
  }

  function selectMatch(index, length) {
    const ta = editor();
    ta.focus();
    ta.setSelectionRange(index, index + length);
    scrollToIndex(ta, index);
  }

  function findNext(silent = false) {
    const { find, cs } = opts();
    if (!find) { if (!silent) notify('찾을 내용을 입력하세요.', 'warning'); return false; }
    const ta = editor();
    const re = makeRe(find, cs);
    re.lastIndex = ta.selectionEnd ?? 0;
    let m = re.exec(ta.value);
    let wrapped = false;
    if (!m) { re.lastIndex = 0; m = re.exec(ta.value); wrapped = true; }
    if (!m) { ui('count').textContent = '0개 발견'; if (!silent) notify('검색 결과가 없습니다.'); return false; }
    selectMatch(m.index, m[0].length);
    if (wrapped && !silent) notify('처음부터 다시 찾았어요.');
    return true;
  }

  function replaceOne() {
    const { find, replacement, cs } = opts();
    if (!find) { notify('찾을 내용을 입력하세요.', 'warning'); return; }
    const ta = editor();
    const s = ta.selectionStart, e = ta.selectionEnd;
    const sel = ta.value.slice(s, e);
    const isMatch = e - s === find.length && (cs ? sel === find : sel.toLowerCase() === find.toLowerCase());
    if (!isMatch) { findNext(); return; } // 먼저 선택부터
    pushUndo();
    const next = ta.value.slice(0, s) + replacement + ta.value.slice(e);
    setEditorValue(next, s + replacement.length);
    const before = updateCount();
    if (!findNext(true)) ui('count').textContent = `1개 바꿈 · ${before}개 남음`;
  }

  function replaceAll() {
    const { find, replacement, cs } = opts();
    if (!find) { notify('찾을 내용을 입력하세요.', 'warning'); return; }
    const ta = editor();
    const re = makeRe(find, cs);
    let count = 0;
    const next = ta.value.replace(re, () => { count++; return replacement; });
    if (!count) { notify('일치하는 내용이 없습니다.'); return; }
    pushUndo();
    setEditorValue(next);
    ui('count').textContent = `${count}개 바꿈`;
  }

  function undo() {
    const last = undoStack.pop();
    if (!last) { notify('취소할 작업이 없습니다.'); return; }
    setEditorValue(last.text, last.s, last.e);
    ui('count').textContent = '교체를 취소했어요.';
  }

  async function copyAll() {
    const text = editor().value;
    try { await navigator.clipboard.writeText(text); notify('전체 복사했어요.', 'success'); return; }
    catch { /* fallback */ }
    const ta = editor();
    ta.focus(); ta.select();
    try { document.execCommand('copy'); notify('전체 복사했어요.', 'success'); }
    catch { notify('복사에 실패했어요. 전체 선택 후 직접 복사하세요.', 'error'); }
  }
  function selectAll() { const ta = editor(); ta.focus(); ta.select(); }
  function saveTxt() {
    const blob = new Blob([editor().value], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    const d = new Date(), p = (n) => String(n).padStart(2, '0');
    a.href = URL.createObjectURL(blob);
    a.download = `text_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}.txt`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  function clearAll() {
    if (!editor().value) return;
    if (!window.confirm('편집기 내용을 모두 지울까요?\n(교체 취소로 되돌릴 수 있어요)')) return;
    pushUndo();
    setEditorValue('');
  }

  function syncIconBtn() {
    const b = ui('icon');
    if (b) b.textContent = prefs.floating ? '아이콘 끄기' : '아이콘 켜기';
    const cb = ui('floating');
    if (cb) cb.checked = !!prefs.floating;
  }
  function toggleIcon() {
    prefs.floating = !prefs.floating;
    savePrefs(); applyFloating(); syncIconBtn();
    notify(prefs.floating ? '오른쪽 아이콘을 켰어요.' : '오른쪽 아이콘을 껐어요. 마법봉 메뉴나 확장 설정에서 열 수 있어요.', 'info');
  }
  // 모바일 주소창/키보드로 화면이 가려지는 문제 보정
  function fitViewport() {
    const panel = ui('panel');
    if (!panel) return;
    const vv = window.visualViewport;
    if (vv) {
      panel.style.setProperty('--stfr-vh', `${vv.height}px`);
      panel.style.top = `${vv.offsetTop}px`;
    }
  }

  function toggleFind(force) {
    const box = ui('findbox');
    box.hidden = force === undefined ? !box.hidden : !force;
    if (!box.hidden) { ui('find').focus(); updateCount(); }
  }
  function toggle(force) {
    const panel = ui('panel');
    const show = force ?? panel.hidden;
    panel.hidden = !show;
    if (show) { fitViewport(); updateInfo(); updateCount(); }
  }

  function init() {
    if (ui('panel')) return;
    let saved = '';
    try { saved = localStorage.getItem(LS_TEXT) || ''; } catch { /* ignore */ }

    document.body.insertAdjacentHTML('beforeend', `
      <button id="stfr-launch" type="button" title="텍스트 편집기 (Ctrl+H)" aria-label="텍스트 편집기"><i class="fa-solid fa-pen-to-square"></i></button>
      <section id="stfr-panel" role="dialog" aria-label="텍스트 편집기" hidden>
        <div class="stfr-head"><strong>텍스트 편집기</strong><button id="stfr-close" type="button" aria-label="닫기">✕</button></div>
        <div class="stfr-toolbar">
          <button id="stfr-toggle-find" type="button">찾기 / 바꾸기 (Ctrl+H)</button>
          <button id="stfr-selall" type="button">전체 선택</button>
          <button id="stfr-copy" type="button">전체 복사</button>
          <button id="stfr-save" type="button">TXT 저장</button>
          <button id="stfr-clear" type="button">내용 지우기</button>
          <button id="stfr-icon" type="button"></button>
        </div>
        <div id="stfr-findbox" class="stfr-find">
          <div class="stfr-cols">
            <div class="stfr-col"><label for="stfr-find">찾을 내용</label><textarea id="stfr-find" rows="2" placeholder="찾을 문장을 입력" spellcheck="false"></textarea></div>
            <div class="stfr-col"><label for="stfr-replace">바꿀 내용</label><textarea id="stfr-replace" rows="2" placeholder="교체할 문장을 입력" spellcheck="false"></textarea></div>
          </div>
          <div class="stfr-row">
            <label class="stfr-check"><input id="stfr-case" type="checkbox"> 대소문자 구분</label>
            <button id="stfr-next" type="button">다음 찾기</button>
            <button id="stfr-one" type="button">하나 바꾸기</button>
            <button id="stfr-all" type="button">모두 바꾸기</button>
            <button id="stfr-undo" type="button">교체 취소</button>
            <span id="stfr-count" role="status"></span>
          </div>
        </div>
        <div class="stfr-editorwrap"><textarea id="stfr-editor" spellcheck="false" placeholder="여기에 텍스트를 붙여넣거나 입력하세요."></textarea></div>
        <div class="stfr-foot"><span id="stfr-info"></span><span>내용은 현재 브라우저에만 임시 보관됩니다. 복사하거나 TXT로 저장하세요.</span></div>
      </section>`);

    editor().value = saved;
    updateInfo();

    ui('launch').addEventListener('click', () => { if (!suppressClick) toggle(); });
    enableDrag(ui('launch'));
    applyFloating();
    window.addEventListener('resize', applyFloating);
    window.addEventListener('orientationchange', () => setTimeout(applyFloating, 300));
    mountMenus();

    ui('close').addEventListener('click', () => toggle(false));
    ui('toggle-find').addEventListener('click', () => toggleFind());
    ui('selall').addEventListener('click', selectAll);
    ui('copy').addEventListener('click', copyAll);
    ui('save').addEventListener('click', saveTxt);
    ui('clear').addEventListener('click', clearAll);
    ui('icon').addEventListener('click', toggleIcon);
    syncIconBtn();
    window.visualViewport?.addEventListener('resize', fitViewport);
    window.visualViewport?.addEventListener('scroll', fitViewport);
    ui('next').addEventListener('click', () => findNext());
    ui('one').addEventListener('click', replaceOne);
    ui('all').addEventListener('click', replaceAll);
    ui('undo').addEventListener('click', undo);
    ui('editor').addEventListener('input', onEditorChange);
    ['find', 'case'].forEach(id => ui(id).addEventListener('input', updateCount));
    ui('case').addEventListener('change', updateCount);

    document.addEventListener('keydown', (event) => {
      const panel = ui('panel');
      if (!panel.hidden && event.key === 'Escape') { toggle(false); return; }
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'h') {
        event.preventDefault(); event.stopPropagation();
        if (panel.hidden) toggle(true);
        toggleFind(true);
        ui('find').focus(); ui('find').select();
      }
    }, true);
    console.info('[ST Text Editor] Loaded');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
