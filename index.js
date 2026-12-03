(() => {
  'use strict';
  if (window.__stMultilineReplaceLoaded) return;
  window.__stMultilineReplaceLoaded = true;

  const ID = 'stfr';
  let lastFocused = null;
  let snapshot = null;
  const $ = (selector) => document.querySelector(selector);
  const ui = (part) => $(`#${ID}-${part}`);

  // ---- 설정 저장 (브라우저 localStorage, 실패해도 동작) ----
  const LS_KEY = 'stfr_settings';
  const defaultPrefs = () => ({ floating: true, pos: null });
  function loadPrefs() {
    try { return Object.assign(defaultPrefs(), JSON.parse(localStorage.getItem(LS_KEY) || '{}')); }
    catch { return defaultPrefs(); }
  }
  function savePrefs() { try { localStorage.setItem(LS_KEY, JSON.stringify(prefs)); } catch { /* ignore */ } }
  let prefs = loadPrefs();
  let suppressClick = false;

  // ---- 떠 있는 버튼: 화면 안으로 항상 보정 + 드래그 이동 ----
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

  // ---- 마법봉(확장) 메뉴 항목 ----
  function addWandMenu() {
    if ($('#stfr-wand')) return true;
    const menu = $('#extensionsMenu');
    if (!menu) return false;
    menu.insertAdjacentHTML('beforeend',
      `<div id="stfr-wand" class="list-group-item flex-container flexGap5" title="찾기 및 바꾸기">
         <div class="fa-solid fa-magnifying-glass extensionsMenuExtensionButton"></div><span>찾기/바꾸기</span>
       </div>`);
    $('#stfr-wand').addEventListener('click', () => toggle(true));
    return true;
  }

  // ---- 확장 설정 패널 ----
  function addSettings() {
    if ($('#stfr-settings')) return true;
    const host = $('#extensions_settings2') || $('#extensions_settings');
    if (!host) return false;
    host.insertAdjacentHTML('beforeend',
      `<div id="stfr-settings" class="extension_container">
         <div class="inline-drawer">
           <div class="inline-drawer-toggle inline-drawer-header">
             <b>찾기 / 바꾸기</b>
             <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
           </div>
           <div class="inline-drawer-content">
             <div class="flex-container">
               <div id="stfr-open" class="menu_button menu_button_icon"><i class="fa-solid fa-magnifying-glass"></i><span>열기</span></div>
               <div id="stfr-reset" class="menu_button menu_button_icon"><i class="fa-solid fa-arrows-rotate"></i><span>버튼 위치 초기화</span></div>
             </div>
             <label class="checkbox_label"><input id="stfr-floating" type="checkbox"><span>떠 있는 버튼 표시</span></label>
           </div>
         </div>
       </div>`);
    const cb = ui('floating');
    cb.checked = !!prefs.floating;
    cb.addEventListener('change', () => { prefs.floating = cb.checked; savePrefs(); applyFloating(); });
    ui('open').addEventListener('click', () => toggle(true));
    ui('reset').addEventListener('click', () => { prefs.pos = null; prefs.floating = true; cb.checked = true; savePrefs(); applyFloating(); notify('버튼 위치를 초기화했어요.', 'success'); });
    return true;
  }
  function mountMenus(tries = 0) {
    const a = addWandMenu(), b = addSettings();
    if ((!a || !b) && tries < 20) setTimeout(() => mountMenus(tries + 1), 500);
  }

  function notify(message, type = 'info') {
    if (window.toastr?.[type]) window.toastr[type](message, '찾기 / 바꾸기');
    else console.log(`[ST Find Replace] ${message}`);
  }

  function context() {
    return window.SillyTavern?.getContext?.();
  }

  function editable(el) {
    if (!el || el.closest?.(`#${ID}-panel`)) return false;
    return el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && /^(text|search|url)$/.test(el.type));
  }

  // Support true newlines typed with Enter and literal \\n sequences.
  function patternText(s) {
    return s.replace(/\r\n?/g, '\n').replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n');
  }

  function occurrences(text, needle, caseSensitive) {
    if (!needle) return 0;
    const source = caseSensitive ? text : text.toLocaleLowerCase();
    const target = caseSensitive ? needle : needle.toLocaleLowerCase();
    let count = 0, pos = 0;
    while ((pos = source.indexOf(target, pos)) !== -1) {
      count++;
      pos += Math.max(1, target.length);
    }
    return count;
  }

  function replaceLiteral(text, find, replacement, caseSensitive, single = false, from = 0) {
    if (!find) return { text, count: 0, index: -1 };
    const haystack = caseSensitive ? text : text.toLocaleLowerCase();
    const needle = caseSensitive ? find : find.toLocaleLowerCase();
    if (single) {
      let index = haystack.indexOf(needle, from);
      if (index < 0 && from > 0) index = haystack.indexOf(needle);
      return index < 0 ? { text, count: 0, index: -1 } : {
        text: text.slice(0, index) + replacement + text.slice(index + find.length), count: 1, index,
      };
    }
    let output = '', cursor = 0, count = 0, index;
    while ((index = haystack.indexOf(needle, cursor)) !== -1) {
      output += text.slice(cursor, index) + replacement;
      cursor = index + find.length;
      count++;
    }
    return { text: count ? output + text.slice(cursor) : text, count, index: -1 };
  }

  function selectedScope() { return ui('scope').value; }
  function targetInput() {
    if (editable(lastFocused) && lastFocused.isConnected) return lastFocused;
    const composer = $('#send_textarea');
    return editable(composer) ? composer : null;
  }
  function options() {
    return {
      find: patternText(ui('find').value),
      replacement: patternText(ui('replace').value),
      caseSensitive: ui('case').checked,
    };
  }
  function setStatus(s) { ui('status').textContent = s; }
  function entries() {
    const ctx = context();
    return Array.isArray(ctx?.chat) ? ctx.chat.map((message, index) => ({ message, index })).filter(({ message }) => typeof message?.mes === 'string') : [];
  }
  function updateCount() {
    const { find, caseSensitive } = options();
    if (!find) { setStatus('찾을 문자열을 입력하세요.'); return; }
    if (selectedScope() === 'input') {
      const input = targetInput();
      if (!input) { setStatus('편집할 텍스트 입력창이 없습니다.'); return; }
      setStatus(`입력창: ${occurrences(input.value.replace(/\r\n?/g, '\n'), find, caseSensitive)}개 발견`);
    } else {
      const list = entries();
      const total = list.reduce((sum, x) => sum + occurrences(x.message.mes.replace(/\r\n?/g, '\n'), find, caseSensitive), 0);
      setStatus(`현재 채팅 ${list.length}개 메시지에서 ${total}개 발견 (메시지 본문만 검색)`);
    }
  }
  function setInputValue(input, value, at) {
    const originalSetter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set;
    if (originalSetter) originalSetter.call(input, value);
    else input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
    if (typeof at === 'number') input.setSelectionRange(at, at);
  }
  async function refreshMessages(ctx, indices) {
    for (const i of indices) {
      try { ctx.updateMessageBlock?.(i, ctx.chat[i]); }
      catch (error) { console.warn('[ST Find Replace] re-render failed', i, error); }
    }
    if (typeof ctx.saveChat !== 'function') throw new Error('이 실리태번 버전에서 saveChat을 찾지 못했습니다.');
    await ctx.saveChat();
  }
  function verifyContext() {
    const ctx = context();
    if (!ctx || !Array.isArray(ctx.chat) || typeof ctx.saveChat !== 'function' || typeof ctx.updateMessageBlock !== 'function') {
      notify('채팅 수정 API에 접근할 수 없습니다.', 'error');
      return null;
    }
    return ctx;
  }
  async function apply(all) {
    const { find, replacement, caseSensitive } = options();
    if (!find) { notify('찾을 문자열을 입력하세요.', 'warning'); return; }
    const scope = selectedScope();
    if (scope === 'input') {
      const input = targetInput();
      if (!input) { notify('대상 입력창을 찾지 못했습니다.', 'warning'); return; }
      const before = input.value;
      const cursor = input.selectionStart ?? 0;
      const result = replaceLiteral(before, find, replacement, caseSensitive, !all, cursor);
      if (!result.count) { notify('일치하는 내용이 없습니다.', 'info'); return; }
      snapshot = { scope: 'input', input, before, after: result.text };
      setInputValue(input, result.text, all ? undefined : result.index + replacement.length);
      setStatus(`${result.count}개 변경 완료. 되돌리기 가능.`);
      return;
    }
    const ctx = verifyContext();
    if (!ctx) return;
    const list = entries();
    const changes = [];
    for (const { message, index } of list) {
      const result = replaceLiteral(message.mes, find, replacement, caseSensitive, !all);
      if (result.count) {
        changes.push({ index, before: message.mes, after: result.text, count: result.count });
        if (!all) break;
      }
    }
    if (!changes.length) { notify('일치하는 내용이 없습니다.', 'info'); return; }
    const total = changes.reduce((n, x) => n + x.count, 0);
    if (!window.confirm(`현재 채팅에서 ${changes.length}개 메시지, 총 ${total}곳을 변경할까요?\n변경 전 채팅 백업을 권장합니다.`)) return;
    const chatRef = ctx.chat;
    const chatId = `${ctx.characterId ?? ''}:${ctx.groupId ?? ''}:${ctx.chatId ?? ''}`;
    snapshot = { scope: 'chat', chatRef, chatId, changes };
    changes.forEach(({ index, after }) => { ctx.chat[index].mes = after; });
    try {
      await refreshMessages(ctx, changes.map(x => x.index));
      setStatus(`${changes.length}개 메시지에서 ${total}곳 변경 완료. 되돌리기 가능.`);
    } catch (error) {
      console.error(error);
      notify(`저장 중 오류: ${error.message}`, 'error');
    }
  }
  async function undo() {
    if (!snapshot) { notify('되돌릴 작업이 없습니다.', 'info'); return; }
    if (snapshot.scope === 'input') {
      if (!snapshot.input.isConnected || snapshot.input.value !== snapshot.after) {
        notify('입력창이 바뀌어 안전하게 되돌릴 수 없습니다.', 'warning'); return;
      }
      setInputValue(snapshot.input, snapshot.before);
    } else {
      const ctx = verifyContext();
      if (!ctx) return;
      if (ctx.chat !== snapshot.chatRef || snapshot.changes.some(x => ctx.chat[x.index]?.mes !== x.after)) {
        notify('채팅이 바뀌었거나 메시지가 수정되어 되돌릴 수 없습니다.', 'warning'); return;
      }
      snapshot.changes.forEach(x => { ctx.chat[x.index].mes = x.before; });
      try { await refreshMessages(ctx, snapshot.changes.map(x => x.index)); }
      catch (error) { notify(`되돌리기 저장 오류: ${error.message}`, 'error'); return; }
    }
    snapshot = null;
    setStatus('이전 변경을 되돌렸습니다.');
  }
  function findNext() {
    const { find, caseSensitive } = options();
    if (!find) { notify('찾을 문자열을 입력하세요.', 'warning'); return; }
    if (selectedScope() === 'input') {
      const input = targetInput();
      if (!input) return;
      const source = caseSensitive ? input.value : input.value.toLocaleLowerCase();
      const needle = caseSensitive ? find : find.toLocaleLowerCase();
      let index = source.indexOf(needle, input.selectionEnd ?? 0);
      if (index < 0) index = source.indexOf(needle);
      if (index < 0) { notify('검색 결과가 없습니다.'); return; }
      input.focus(); input.setSelectionRange(index, index + find.length);
      setStatus(`입력창의 ${index + 1}번째 문자 위치에서 발견`);
    } else {
      const list = entries();
      const item = list.find(({ message }) => occurrences(message.mes, find, caseSensitive) > 0);
      if (!item) { notify('검색 결과가 없습니다.'); return; }
      const block = document.querySelector(`#chat .mes[mesid="${item.index}"], #chat .mes[data-message-id="${item.index}"]`);
      if (block) { block.scrollIntoView({ behavior: 'smooth', block: 'center' }); block.classList.add('stfr-found'); setTimeout(() => block.classList.remove('stfr-found'), 1700); }
      setStatus(`첫 검색 결과: ${item.index + 1}번째 메시지${block ? '' : ' (화면에 로드되지 않은 메시지)'}`);
    }
  }
  function toggle(force) {
    const panel = ui('panel');
    const show = force ?? panel.hidden;
    panel.hidden = !show;
    if (show) { ui('find').focus(); updateCount(); }
  }
  function init() {
    if (ui('panel')) return;
    document.body.insertAdjacentHTML('beforeend', `
      <button id="stfr-launch" type="button" title="찾기 및 바꾸기 (Ctrl+H)" aria-label="찾기 및 바꾸기"><i class="fa-solid fa-magnifying-glass"></i></button>
      <section id="stfr-panel" role="dialog" aria-label="찾기 및 바꾸기" hidden>
        <div class="stfr-head"><strong>찾기 및 바꾸기</strong><button id="stfr-close" type="button" aria-label="닫기">×</button></div>
        <div class="stfr-body">
          <label for="stfr-scope">적용 범위</label>
          <select id="stfr-scope"><option value="chat">현재 채팅 전체 (메시지 본문)</option><option value="input">현재 텍스트 입력창</option></select>
          <label for="stfr-find">찾을 내용</label>
          <textarea id="stfr-find" rows="3" placeholder="찾을 텍스트 (Enter로 줄바꿈 가능)"></textarea>
          <label for="stfr-replace">바꿀 내용</label>
          <textarea id="stfr-replace" rows="3" placeholder="바꿀 텍스트 (Enter로 줄바꿈 가능)"></textarea>
          <label class="stfr-check"><input id="stfr-case" type="checkbox" /> 대/소문자 구분</label>
          <div class="stfr-note">Enter로 여러 줄 입력하거나 \\n을 줄바꿈으로 사용할 수 있어요. \\n 글자 자체를 찾는 기능은 지원하지 않습니다.</div>
          <div id="stfr-status" role="status"></div>
          <div class="stfr-actions"><button id="stfr-next" type="button">다음 찾기</button><button id="stfr-one" type="button">하나 바꾸기</button><button id="stfr-all" type="button" class="stfr-primary">모두 바꾸기</button><button id="stfr-undo" type="button">되돌리기</button></div>
        </div>
      </section>`);
    document.addEventListener('focusin', (event) => { if (editable(event.target)) lastFocused = event.target; });
    ui('launch').addEventListener('click', () => { if (!suppressClick) toggle(); });
    enableDrag(ui('launch'));
    applyFloating();
    window.addEventListener('resize', applyFloating);
    window.addEventListener('orientationchange', () => setTimeout(applyFloating, 300));
    mountMenus();
    ui('close').addEventListener('click', () => toggle(false));
    ui('next').addEventListener('click', findNext);
    ui('one').addEventListener('click', () => apply(false));
    ui('all').addEventListener('click', () => apply(true));
    ui('undo').addEventListener('click', undo);
    ['find', 'replace', 'scope', 'case'].forEach(id => ui(id).addEventListener('input', updateCount));
    ui('scope').addEventListener('change', updateCount);
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !ui('panel').hidden) { toggle(false); return; }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'h' && !event.altKey) {
        event.preventDefault(); event.stopPropagation(); toggle(true);
      }
    }, true);
    console.info('[ST Find Replace] Loaded');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
