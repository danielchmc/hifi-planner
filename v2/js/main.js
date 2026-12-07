/* HiFi Planner v2 — boot + keyboard. */
(function () {
  const HP = window.HP, { t, store, LS } = HP;
  document.documentElement.dataset.theme = LS.get('theme', 'light');
  document.documentElement.lang = HP.lang();

  // what each text field held when it was clicked into (Ctrl+Z, below)
  const focusVal = new WeakMap(), valOf = (el) => (el.isContentEditable ? el.innerText : el.value);
  document.addEventListener('focusin', (e) => { const el = e.target; if (/INPUT|TEXTAREA/.test(el.tagName) || el.isContentEditable) focusVal.set(el, valOf(el)); }, true);
  function keys(e) {
    const tag = e.target.tagName, typing = /INPUT|TEXTAREA|SELECT/.test(tag) || e.target.isContentEditable;
    const C = HP.canvas, mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (mod && k === 's') e.preventDefault(); // never the browser's own "Save page as", also with a window open (the project window handles Ctrl+S itself)
    if (document.querySelector('.modal-back:not(.closing), .tour, #login, .viewer, #ctxmenu') || (HP.katalog && HP.katalog.isOpen())) return;
    if (mod && k === 'z' && !typing) { e.preventDefault(); return e.shiftKey ? store.redo() : store.undo(); }
    /* Ctrl+Z in a text field (2026-12-07): it undoes the typing in that field, as text fields do, but only as long as there is
       typing to undo. A field that holds what it held when it was clicked into (nothing typed, or all of it undone) passes
       Ctrl+Z (Ctrl+Shift+Z) on to the drawing's own Undo (Redo). A text box on the canvas is left first, as the drawing is
       drawn again. A dropdown (SELECT) has no typing, so it always passes it on. */
    if (mod && k === 'z' && typing) {
      const el = e.target, same = tag === 'SELECT' || (focusVal.has(el) && valOf(el) === focusVal.get(el));
      if (!same) return; // the field's own undo
      e.preventDefault();
      if (el.closest && el.closest('#viewport')) el.blur();
      return e.shiftKey ? store.redo() : store.undo();
    }
    if (mod && k === 'y' && !typing) { e.preventDefault(); return store.redo(); }
    if (e.key === 'F1') { e.preventDefault(); return HP.panels.toggleTheme(); } // same hotkeys as the old planner
    if (e.key === 'F3') { e.preventDefault(); return C.togglePrices(); }
    if (e.key === 'F4') { e.preventDefault(); return HP.cover.dialog(); }
    // file shortcuts as in any program: Ctrl+S save, Ctrl+Shift+S save as, Ctrl+O open (Ctrl+N is the browser's, so New is in Filer only)
    if (mod && e.shiftKey && k === 's') { e.preventDefault(); return HP.panels.saveAs(); }
    if (mod && k === 's') { e.preventDefault(); return HP.panels.save(); }
    if (mod && k === 'o') { e.preventDefault(); return HP.panels.projects(); }
    if (mod && e.shiftKey && k === 'l') { e.preventDefault(); return HP.panels.share(); }
    if (mod && k === 'p') { e.preventDefault(); return HP.cover.dialog(); }
    if (typing) { if (e.key === 'Escape') e.target.blur(); return; }
    if (mod && k === 'd') { e.preventDefault(); return C.duplicateSelection(); }
    if (mod && k === 'a') { e.preventDefault(); return C.selectAll(); }
    if (mod && k === 'c' && !window.getSelection().toString() && store.selConn && !store.sel.size) { e.preventDefault(); C.copyConnSku(); return; } // a wire: copy its cable's item number (2026-12-02)
    if (mod && k === 'c' && !window.getSelection().toString()) { if (C.copy()) e.preventDefault(); return; }
    if (mod && k === 'v') { e.preventDefault(); return C.paste(); }
    if (e.key === ']' || e.key === '[') { e.preventDefault(); return C.order(e.key === ']'); } // AltGr+8/9 on Danish keyboards arrives with Ctrl+Alt
    const one = store.sel.size === 1 && store.item([...store.sel][0]);
    // item shortcuts are Alt + a letter (by key position, so they also work on Mac, where Option+letter types a symbol);
    // plain letters and numbers are for searching
    if (e.altKey && !mod) {
      const c = e.code, act = {
        KeyK: () => HP.katalog.open(), // the Katalog (K in both languages)
        KeyS: () => HP.panels.sellerSwitcher(), // Skift sælger (S for seller / sælger) (2026-12-02)
        KeyW: () => C.autoConnect(), // Forbind automatisk: the selected products, or all (W for wire)
        KeyT: () => C.textTool(), // Alt+T: the Text tool (drag out the box)
        KeyN: () => HP.panels.newTab(), // Nyt projekt: a new tab (2026-11-30)
        // the next / previous tab; with Shift: move the shown tab right / left (2026-11-30)
        PageDown: () => (e.shiftKey ? HP.panels.tabShift(1) : HP.panels.tabStep(1)), PageUp: () => (e.shiftKey ? HP.panels.tabShift(-1) : HP.panels.tabStep(-1)),
        Digit1: () => HP.panels.layers(), // Oversigt: everything on the canvas
        KeyB: () => one && C.flip(one.id),
        KeyC: () => { if (one && one.kind === 'product') { const el = document.querySelector('.item[data-id="' + one.id + '"]'), r = el && el.getBoundingClientRect(); const p = HP.catalog.get(store.item(one.id).pid), fn = p && !(p.vars || []).length && HP.catalog.hasLengths(p) ? C.lengthMenu : C.colourMenu; fn(one.id, null, r ? r.left : 200, r ? r.top + 40 : 200); } },
        KeyI: () => one && C.inspect(one.id),
        KeyL: () => { if (one && one.kind === 'plan') { one.lock = !one.lock; store.commit(); } },
        KeyR: () => { const it = store.sel.size === 1 && store.item([...store.sel][0]); if (it && (it.kind === 'product' || (it.kind === 'mark' && it.k[0] !== '@'))) HP.panels.replacePicker(it.id); } }[c];
      if (act) { e.preventDefault(); act(); }
      return;
    }
    if (mod) return;
    if (e.code === 'Digit1' && e.shiftKey) { e.preventDefault(); return C.fit(); } // Shift+1: fit to window, as in Figma and Miro
    if (e.code === 'Digit2' && e.shiftKey) { e.preventDefault(); return C.centerAll(); } // Shift+2: centre the diagram on the page
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); return C.deleteSelection(); }
    if (e.key === 'Escape') return C.select([]);
    if (k === '/') { e.preventDefault(); return HP.panels.focusSearch(); }
    // typing on the canvas types into the product search: a fresh search, without reaching for the mouse
    if (e.key.length === 1 && e.key !== ' ' && /[\p{L}\p{N}]/u.test(e.key)) { e.preventDefault(); return HP.panels.typeSearch(e.key); }
    if (e.key === 'Enter' && store.selConn) return HP.panels.cablePicker(store.selConn);
    // (Enter used to open the Katalog; that is Alt+K since 2026-11-23. A cable run being drawn is finished by Enter in canvas.js.)
    const step = e.shiftKey ? 50 : 10, mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (mv && store.sel.size) { e.preventDefault(); C.nudge(mv[0], mv[1]); }
  }

  window.addEventListener('DOMContentLoaded', () => {
    // a customer's link (#t=…, from the QR code on a printed proposal): the proposal read only, without logging in
    const tv = /^#[tq]=(.+)$/.exec(location.hash); if (tv) return HP.cover.viewer(tv[1]); // #q= is the same link from the QR code
    HP.panels.login(() => {
      if (HP.startLangPref()) return; // the signed-in seller prefers another language: reload into it before building
      HP.panels.build(document.getElementById('app'));
      HP.share.openFromHash();
      window.addEventListener('hashchange', () => HP.share.openFromHash());
      document.addEventListener('keydown', keys);
      if (HP.statsNoticeOnce) HP.statsNoticeOnce(); // tells a seller once that their activity is recorded with their name
      if (!LS.get('toured', false)) {
        LS.set('toured', true);
        HP.toast(t('New here? Take the one-minute guided tour.', 'Ny her? Tag den guidede rundvisning på et minut.'), { ms: 12000, action: { label: t('Start tour', 'Start rundvisning'), fn: HP.tour.start } });
      }
    });
  });
})();
