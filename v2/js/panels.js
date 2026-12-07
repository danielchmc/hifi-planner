/* HiFi Planner v2 — app shell: top bar, sidebar (products + generic devices), pickers, projects, help, settings, login. */
(function () {
  const HP = window.HP, { h, t, store, catalog: cat, ports: P, icon, LS } = HP;
  const Pn = (HP.panels = {});
  const C = () => HP.canvas;

  /* ---------- shared: product row + drag from a list onto the canvas ---------- */
  // v: a colour variant to show (picture, colour name and price of that colour)
  /* A product row in a list: the picture, then two lines.
       name ……………………  price          (the price gets its own column, so it is never cut off; red when on sale)
       brand · size +3 ⓑ ⓦ          −48%   (the discount; the old price on hover, or struck if under 10 %)
     v: a colour variant to show (picture, colour name and price of that colour). grp/opt: a cable's lengths (see cableGroup). */
  const pct = (was, now) => Math.round((1 - now / was) * 100);
  function rowInfo(name, sub, meta, price, o) {
    o = o || {};
    const sale = o.was > price;
    return h('.pinfo.pgrid', null,
      h('.pname', null, name),
      price ? h('.pprice' + (sale ? '.sale' : ''), null, o.from ? h('small', null, t('from ', 'fra ')) : null, HP.money(price), o.unit ? h('small', null, ' ' + o.unit) : null) : h('span'),
      h('.psub', null, h('span.pbrand', null, sub), meta && meta.length ? h('span.pm', null, meta) : null),
      // a real discount shows as −48% (the old price on hover, to leave the brand room); a small one as the old price, struck
      sale ? h('.pwas', { title: t('Before ', 'Før ') + HP.money(o.was) }, pct(o.was, price) >= 10 ? h('span.poff', null, '−' + pct(o.was, price) + '%') : h('s', null, HP.money(o.was))) : h('span'));
  }
  function productRow(p, extra, v, grp, opt) {
    const price = v ? v.price : p.price, was = v ? v.was || 0 : p.was || 0;
    const icons = [p.gone && h('span.gone-ic', { title: t('Discontinued: no longer on hifiklubben.dk', 'Udgået: ikke længere på hifiklubben.dk') }, icon('warn', 13)), p.bt && icon('bt', 13), p.wifi && icon('wifi', 13)].filter(Boolean);
    if (grp) { // a cable's lengths: the cable's name, its price "fra" the cheapest length (or per metre), the length added as a label
      const base = C().stripLen(p.name) || p.name;
      const lab = grp.metre ? h('span.nvar-txt', null, t('per metre', 'pr. meter'))
        : h('span.nvar-txt', { title: grp.opts.map((o) => o.label + ' · ' + HP.money(o.price)).join('\n') }, (opt ? opt.label : '') + ' +' + (grp.opts.length - 1));
      return h('.prow', { data: { id: p.id } },
        h('.thumb', null, HP.imgEl((p.img || [])[0] || '', 'thumb', { loading: 'lazy' })),
        rowInfo(base, p.brand, [lab, ...icons], grp.metre ? p.price : grp.min, { from: !grp.metre && grp.opts.length > 1, unit: grp.metre ? '/ m' : '' }),
        extra ? h('.pmeta', null, extra) : null);
    }
    const vars = p.vars || [];
    const varEl = vars.length > 1 && (HP.canvas.varStyle(p) === 'pill'
      // not colours (TV sizes, models, lengths): the range as text instead of dots that all look alike
      ? h('span.nvar-txt', { title: vars.map((x) => x.label).join(', ') }, (v ? v.label : vars[0].label) + ' +' + (vars.length - 1))
      : h('span.nvar', { title: vars.map((x) => x.label).join(', ') }, vars.slice(0, 4).map((x) => h('i' + (v && x.sku === v.sku ? '.on' : ''), { style: { background: HP.site.swatch(x) } }))));
    return h('.prow' + (v ? '.isvar' : ''), { data: { id: p.id } },
      h('.thumb', null, HP.imgEl((v && v.img) || (p.img || [])[0] || (vars[0] || {}).img || '', 'thumb', { loading: 'lazy' })),
      rowInfo([p.name, v && h('span.vlabel', null, ' · ' + v.label)], v ? v.sku : p.brand, [varEl, ...icons].filter(Boolean), price,
        { was, from: !v && vars.length > 1 && new Set(vars.map((x) => x.price)).size > 1 }),
      extra ? h('.pmeta', null, extra) : null);
  }
  // a system (website bundle): its picture, name, the parts, the bundle price and what it saves against the parts one by one
  const sysParts = (b) => b.parts.reduce((a, x) => a + (HP.priceOf(cat.get(x.id), x.v ? { v: x.v } : null).price || 0) * x.qty, 0);
  function systemRow(b) {
    const parts = sysParts(b), was = Math.max(parts, b.was || 0);
    return h('.prow.sysrow', { data: { sku: b.sku } },
      h('.thumb', null, HP.imgEl(b.img || '', 'thumb', { loading: 'lazy' })),
      h('.pcol', null, rowInfo(cat.systemName(b), b.type, null, b.price, { was }),
        h('.sysparts', null, cat.sysPartsText(b))));
  }
  /* Drag a product from the sidebar onto the canvas.
     Mouse: drag, or click to add. Touch: the list scrolls normally, a tap adds, a long-press picks it up for dragging.
     2026-12-01: pulling a card out of the list draws it out like a drop of water from a reservoir: a bubble with the product's
     picture follows the pointer on a stretching neck of liquid that thins and snaps after a short pull (or as soon as the pointer
     reaches the canvas); the list card wobbles back and the bubble is what is dragged, over the canvas too. Only over a port the
     product can be wired to does it open out into a see-through copy of the card where it will land, with a dashed wire (C.dragGhost);
     off the port it folds back into the bubble. Dropped anywhere else, the bubble bursts and the card appears centred where it was.
     Released before the neck snaps, the drop flows back into the list. On a touch screen the point that counts sits a little above
     the finger, so the finger does not hide where the card goes. */
  const narrow = () => matchMedia('(max-width: 1024px)').matches;
  /* Right-click a product in the list (2026-12-01): copy its SKU (top), copy its name, open it on hifiklubben.dk, add it to the
     drawing, and (admin) edit it. The SKU and link follow the colour shown in the row (vsku), else the product itself. */
  function rowMenu(e, p, add, v, vsku) {
    e.preventDefault();
    if (document.body.classList.contains('dragging')) return; // not in the middle of a long-press drag
    const variant = v || (vsku && (p.vars || []).find((x) => x.sku === vsku)) || null;
    const sku = (variant && variant.sku) || p.site || p.sku || '';
    const raw = (variant && variant.url) || p.url;
    const url = raw ? (/^https?:/.test(raw) ? raw : 'https://www.hifiklubben.dk' + raw)
      : (sku ? 'https://www.hifiklubben.dk/sog/?q=' + encodeURIComponent(sku) : '');
    const M = [
      { label: t('Copy SKU', 'Kopiér varenummer'), icon: 'copy', note: sku || undefined, disabled: !sku, fn: () => HP.copyText(sku, t('SKU copied', 'Varenummer kopieret')) },
      ((ean) => ean ? { label: t('Copy EAN', 'Kopiér EAN'), icon: 'copy', note: ean, fn: () => HP.copyText(ean, t('EAN copied', 'EAN kopieret')) } : null)(HP.eanOf(p, variant)),
      { label: t('Copy name', 'Kopiér navn'), icon: 'text', fn: () => HP.copyText((p.brand ? p.brand + ' ' : '') + p.name) },
      { label: t('Open on hifiklubben.dk', 'Åbn på hifiklubben.dk'), icon: 'globe', disabled: !url, fn: () => window.open(url, '_blank', 'noopener') },
      'sep',
      { label: t('Add to the drawing', 'Tilføj til tegningen'), icon: 'plus', fn: add },
    ];
    if (HP.isAdmin()) M.push('sep', { label: t('Edit in the Product Editor', 'Rediger i Produkt-editor'), icon: 'edit', fn: () => HP.editor.open(p.id) });
    HP.menu(e.clientX, e.clientY, M.filter(Boolean));
  }
  const PULL = 64; // px of pull out of the list card before the drop comes loose
  function listDrag(e, label, onDrop, onClick, hover, pv) {
    if (e.button !== 0) return;
    const touch = e.pointerType === 'touch' || e.pointerType === 'pen', src = e.currentTarget, lift = touch ? 56 : 0;
    const sx = e.clientX, sy = e.clientY; let bub = null, card = null, goo = null, phase = 0, armed = !touch, cancelled = false, timer = 0, shut = false, raf = 0, idle = 0;
    const pt = (ev) => ({ x: ev.clientX, y: ev.clientY - lift });
    /* 2026-12-01, smoother: the bubble moves on every pointer event, while the heavier work (finding a port under it, the card's
       copy) runs at most once a frame; the card's copy is built in a quiet moment after the drop comes loose (or at once, the
       first time it is needed over a port), not at the moment it comes loose. */
    const makeCard = () => { if (card === null && pv && phase === 2) card = C().dragGhost(pv.pid, pv.vsku) || false; return card; };
    let lastQ = null;
    const place = (ev) => {
      const q = (lastQ = pt(ev));
      bub.style.translate = q.x + 'px ' + q.y + 'px';
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; work(lastQ); });
    };
    let overBin = false;
    const work = (q) => {
      if (phase !== 2) return;
      if (hover) hover(q.x, q.y);
      if (pv && card === null && C().dragOverPort()) makeCard();
      const open = card ? C().dragGhostMove(q.x, q.y) : false;
      overBin = !open && overSidebar(q.x, q.y); // back over the list: show the bubble as a "drop to discard"
      if (bub) bub.classList.toggle('trash', overBin);
      if (open !== shut) { // over a port the bubble gives way to the card's copy; off it, it comes back
        shut = open; bub.getAnimations().forEach((a) => a.cancel());
        if (HP.motion()) bub.animate(open ? [{ scale: '1', opacity: 1 }, { scale: '.3', opacity: 0 }] : [{ scale: '.3', opacity: 0 }, { scale: '1', opacity: 1 }], { duration: open ? 140 : 220, easing: open ? 'ease-in' : 'cubic-bezier(.34, 1.56, .64, 1)', fill: 'forwards' });
        else bub.style.opacity = open ? '0' : '';
      }
    };
    // the drop comes loose: from here on the bubble is what is dragged
    const detach = (ev) => {
      phase = 2;
      if (goo) { bub = goo.release(); goo = null; } else { bub = dropBubble(src); bub.classList.add('free'); }
      const later = window.requestIdleCallback || ((f) => setTimeout(f, 60));
      idle = later(() => makeCard(), { timeout: 400 });
      if (narrow()) Pn.drawer(false); // the drawer covers the canvas: slide it away so there is somewhere to drop
      place(ev);
    };
    const block = (ev) => { if (armed) ev.preventDefault(); }; // once picked up, stop the list from scrolling
    const mv = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      if (!armed) { if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > 10) { clearTimeout(timer); cancelled = true; } return; } // a scroll
      const d = Math.hypot(ev.clientX - sx, ev.clientY - sy);
      if (phase === 0) {
        if (d < 6) return;
        document.body.classList.add('dragging');
        if (!HP.motion() || HP.prefs.get('dropEffect') === false) return detach(ev); // calm mode / water-drop off: plain bubble, no liquid pull
        phase = 1; goo = gooPull(src, e);
      }
      if (phase === 1) { const q = pt(ev), out = goo.out(q.x, q.y); if (out < PULL) return goo.move(q.x, q.y, out / PULL); return detach(ev); } // (goo.move draws once a frame)
      place(ev);
    };
    const end = (ev, cancel) => {
      if (ev.pointerId !== e.pointerId) return;
      clearTimeout(timer); src.classList.remove('lifted'); cancelAnimationFrame(raf); raf = 0; (window.cancelIdleCallback || clearTimeout)(idle);
      window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', can); src.removeEventListener('touchmove', block);
      if (phase === 1 && !cancel && inViewport(ev.clientX, ev.clientY)) detach(ev); // let go over the canvas before it came loose: it is dropped all the same
      if (phase === 1) { goo.retract(); goo = null; document.body.classList.remove('dragging'); return; } // not pulled loose: it flows back
      if (phase === 2) {
        document.body.classList.remove('dragging'); if (hover) hover(null);
        const q = pt(ev), binned = !shut && !cancel && overSidebar(q.x, q.y); // let go over the list: discard it
        if (!cancel && !binned) onDrop(q.x, q.y);
        if (card) C().dragGhostEnd();
        // the bubble bursts into the card; over the list it shrinks away to nothing; otherwise it is already gone
        if (shut) bub.remove();
        else if (binned) HP.leave(bub, 200, [{ opacity: 1, scale: '1' }, { opacity: 0, scale: '.2' }]);
        else HP.leave(bub, 180, [{ opacity: 1, scale: '1' }, { opacity: 0, scale: cancel ? '.4' : '2' }]);
      } else if (!cancel && !cancelled) { onClick(); if (touch && narrow()) Pn.drawer(false); }
    };
    const up = (ev) => end(ev, false), can = (ev) => end(ev, true);
    if (touch) {
      src.addEventListener('touchmove', block, { passive: false });
      timer = setTimeout(() => { if (cancelled) return; armed = true; src.classList.add('lifted'); if (navigator.vibrate) navigator.vibrate(12); }, 380);
    }
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', can);
  }
  /* The liquid pull (2026-12-01): an SVG "goo" layer (blurred shapes cut at a threshold, so overlapping blobs melt into one) over
     the list card: the card's outline is the reservoir, a drop sits under the pointer, and a row of circles between them is the
     neck; the further the pull, the thinner the neck. The bubble on top carries the product's picture. */
  const tween = (ms, fn, done) => { const t0 = performance.now(); const step = (now) => { const k = Math.min(1, (now - t0) / ms); fn(1 - Math.pow(1 - k, 3)); if (k < 1) requestAnimationFrame(step); else if (done) done(); }; requestAnimationFrame(step); };
  // the round bubble with the product's picture (the first picture in the list card)
  function dropBubble(src) {
    const img = src.querySelector('img');
    const bub = h('.drop-bubble', null, img ? h('img', { src: img.currentSrc || img.src, alt: '', draggable: false }) : null, h('span.db-bin', null, icon('trash', 18)));
    document.body.append(bub);
    return bub;
  }
  function gooPull(src, e) {
    const NS = 'http://www.w3.org/2000/svg', mk = (tag, a) => { const el = document.createElementNS(NS, tag); for (const k in a) el.setAttribute(k, a[k]); return el; };
    const r = src.getBoundingClientRect(), rad = 12;
    const layer = mk('svg', { class: 'goo-layer' }), defs = mk('defs'), f = mk('filter', { id: 'hp-goo', x: '-20%', y: '-20%', width: '140%', height: '140%' });
    f.append(mk('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: '5' }), mk('feColorMatrix', { mode: 'matrix', values: '1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9' }));
    defs.append(f);
    const g = mk('g', { filter: 'url(#hp-goo)' }), res = mk('rect', { x: r.left, y: r.top, width: r.width, height: r.height, rx: rad });
    const neck = [1, 2, 3, 4, 5, 6, 7, 8].map(() => mk('circle', { r: 0 })), drop = mk('circle', { r: 0 });
    g.append(res, ...neck, drop); layer.append(defs, g); document.body.append(layer);
    const bub = dropBubble(src);
    let cur = { x: e.clientX, y: e.clientY, k: 0 }, pend = 0, done = false;
    // the neck starts on the card's edge nearest the pointer; the pull is measured from that edge (inside the card it only bulges)
    const anchor = (x, y) => ({ x: HP.clamp(x, r.left + 6, r.right - 6), y: HP.clamp(y, r.top + 6, r.bottom - 6) });
    const draw = (x, y, k, fade) => {
      const a = anchor(x, y), R = 20 * (.75 + .35 * k) + 5, thin = Math.max(0, 1 - Math.pow(k, 3)); // the drop's halo shows just around the bubble
      drop.setAttribute('cx', x); drop.setAttribute('cy', y); drop.setAttribute('r', R * (fade == null ? 1 : fade));
      neck.forEach((c, i) => {
        const t = (i + 1) / (neck.length + 1), w = (21 - 10 * Math.sin(Math.PI * t) + 6 * t) * thin; // narrowest in the middle
        c.setAttribute('cx', a.x + (x - a.x) * t); c.setAttribute('cy', a.y + (y - a.y) * t); c.setAttribute('r', Math.max(0, w * (fade == null ? 1 : fade)));
      });
      if (!done) { bub.style.translate = x + 'px ' + y + 'px'; bub.style.scale = String(.75 + .35 * k); } // once loose, the bubble is moved by listDrag
      if (!done) src.style.translate = (x - e.clientX) * .05 * (1 - k) + 'px ' + (y - e.clientY) * .05 * (1 - k) + 'px';
    };
    const settle = () => { src.style.translate = ''; src.animate([{ scale: '1.025' }, { scale: '.99' }, { scale: '1' }], { duration: 320, easing: 'ease-out' }); };
    draw(cur.x, cur.y, 0);
    return {
      out: (x, y) => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom)),
      move(x, y, k) { cur = { x, y, k }; if (!pend) pend = requestAnimationFrame(() => { pend = 0; if (!done) draw(cur.x, cur.y, cur.k); }); },
      // the neck snaps: it falls back into the list, and the bubble goes on with the pointer (it is handed over)
      release() {
        cancelAnimationFrame(pend); done = true;
        const { x, y } = cur, k = cur.k;
        settle();
        // the neck falls back and the drop's halo fades from under the bubble while the bubble's own halo fades in (.free), and
        // the bubble eases from its stretched size to its own: nothing is swapped, so there is no jump
        tween(160, (t) => draw(x, y, k, 1 - t), () => layer.remove());
        const s0 = bub.style.scale || '1'; bub.style.scale = '1'; bub.classList.add('free');
        bub.animate([{ scale: s0 }, { scale: '1' }], { duration: 260, easing: 'cubic-bezier(.34, 1.56, .64, 1)' });
        return bub;
      },
      // let go before it came loose: the drop flows back into the list
      retract() {
        cancelAnimationFrame(pend); done = true;
        const from = cur, a = anchor(from.x, from.y);
        tween(220, (t) => draw(from.x + (a.x - from.x) * t, from.y + (a.y - from.y) * t, from.k * (1 - t), 1 - t * .6), () => { layer.remove(); settle(); });
        HP.leave(bub, 200, [{ opacity: 1 }, { opacity: 0, scale: '.4' }]);
      },
    };
  }
  const inViewport = (cx, cy) => { const r = document.getElementById('viewport').getBoundingClientRect(); return cx > r.left && cx < r.right && cy > r.top && cy < r.bottom; };
  // the product list as a cancel zone (2026-12-01): a bubble dragged out and let go back over the sidebar is discarded, not added
  const overSidebar = (cx, cy) => { if (narrow()) return false; const el = document.getElementById('sidebar'); if (!el || el.hidden) return false; const r = el.getBoundingClientRect(); return cx > r.left && cx < r.right && cy > r.top && cy < r.bottom; };

  /* ---------- sidebar ---------- */
  function buildSidebar() {
    let tab = ['products', 'generic'].includes(LS.get('tab')) ? LS.get('tab') : 'products', group = '', sub = '', shown = 0, rows = [], hits = [];
    const flags = { sale: false, bt: false, wifi: false };
    const PER = 30; // rows built per step: more are added as the list scrolls near its end, so only rows (and thumbnails) in reach load
    const search = h('input#sb-search', { type: 'search', placeholder: t('Search name, brand, SKU, colour, port…', 'Søg navn, brand, SKU, farve, port…'), oninput: () => { filter(); },
      onkeydown: (e) => searchKeys(e) });
    // While there is a search, the first result is highlighted, so a SKU + Enter adds that product at once; ↓/↑ move the highlight.
    // Enter adds the highlighted result to the canvas; the search stays as it is. Shift+Enter (or Enter with no
    // search or no results) opens the Katalog with the same search; Esc goes back to the canvas.
    let hl = -1;
    const rowEls = () => [...list.querySelectorAll('.prow')];
    const light = (i) => { const els = rowEls(); hl = Math.max(-1, Math.min(i, els.length - 1)); els.forEach((r, j) => r.classList.toggle('hl', j === hl)); if (hl >= 0) els[hl].scrollIntoView({ block: 'nearest' }); };
    function searchKeys(e) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (e.key === 'ArrowDown' && hl >= rowEls().length - 2 && shown < hits.length) addRows();
        light(e.key === 'ArrowDown' ? hl + 1 : hl - 1);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (e.shiftKey) return HP.katalog.open(search.value); // Shift+Enter: the same search in the Katalog
        const r = hl >= 0 && rowEls()[hl];
        if (r && r._add) { r._add(); search.focus(); } // the search and its results stay, so Enter again adds another one
        else HP.katalog.open(search.value);
      }
    }
    const katBtn = h('button.kat-open', { title: t('Open the Katalog (Alt+K, or Shift+Enter in the search)', 'Åbn Katalog (Alt+K, eller Shift+Enter i søgningen)'), onclick: () => HP.katalog.open(search.value) }, icon('grid', 14), h('span', null, t('Katalog', 'Katalog')));
    const brandSel = h('select', { onchange: () => { filter(); }, title: 'Brand' });
    const sortSel = h('select', { onchange: () => { filter(); }, title: t('Sort', 'Sortér') },
      [['rel', t('Best match', 'Bedste match')], ['pa', t('Price, low to high', 'Pris, lav til høj')], ['pd', t('Price, high to low', 'Pris, høj til lav')], ['name', t('Name A–Z', 'Navn A–Å')], ['brand', t('Brand A–Z', 'Brand A–Å')]].map(([v, l]) => h('option', { value: v }, l)));
    // one compact row: section, its types/categories, sort. The brand filter and the Sale/Bluetooth/WiFi toggles live in the Katalog,
    // which has room for them; the sidebar is for finding a product quickly and dragging it onto the canvas.
    const grpSel = h('select.grp', { title: t('Section', 'Sektion'), onchange: () => { group = grpSel.value; sub = ''; filter(); } });
    const subSel = h('select.sub', { title: t('Type', 'Type'), onchange: () => { sub = subSel.value; filter(); } });
    // × next to the section and category: back to all sections in one press, keeping the search (and the focus in it)
    const resetGroup = () => { group = ''; sub = ''; filter(); search.focus(); };
    const selX = h('button.sel-x', { type: 'button', title: t('Show all sections', 'Vis alle sektioner'), 'aria-label': t('Show all sections', 'Vis alle sektioner'), onclick: resetGroup }, icon('x', 14));
    const count = h('span.count');
    const list = h('.plist#sb-list');
    const more = h('.more'); // sentinel at the end of the list: when it scrolls into view the next rows are added
    const tabs = h('.tabs', null,
      h('button', { data: { tab: 'products' }, onclick: () => setTab('products') }, t('Products', 'Produkter')),
      h('button#tab-generic', { data: { tab: 'generic' }, title: t('Generic devices: the customer\'s own gear, or something we do not sell', 'Generiske enheder: kundens eget udstyr, eller noget vi ikke sælger'), onclick: () => setTab('generic') }, t('Generic', 'Generisk')));
    // (Genveje, the admins' saved systems, was a third tab until 2026-11-30: removed, as it was not needed)
    /* Generisk (2026-11-28): the generic devices (js/generic.js) as tiles by group, for the customer's own TV, a game console, an
       old amplifier… Click adds one (next to the selected card), drag places it, dropped on a port it is wired. Never priced. */
    const genList = h('.genlist');
    function buildGeneric() {
      const all = cat.list.filter((p) => p.generic);
      genList.replaceChildren(h('p.gen-intro', null, t('The customer\'s own gear, or something HiFi Klubben does not sell. Drawn and wired like any product, never in the price list.', 'Kundens eget udstyr, eller noget HiFi Klubben ikke sælger. Tegnes og forbindes som ethvert produkt, men kommer aldrig med i prislisten.')),
        ...(HP.GENERIC_GROUPS || []).map(([g, en, da]) => { const ps = all.filter((p) => p.g === g); return ps.length ? h('section.gen-grp', null, h('h4', null, t(en, da)), h('.gen-grid', null, ps.map((p) => {
          const tile = h('button.gen-tile', { type: 'button', title: p.name + ' · ' + t('click to add, drag onto the canvas or onto a port', 'klik for at tilføje, træk ind på lærredet eller hen på en port') }, h('span.gen-img', null, HP.imgEl(p.img[0], 'thumb')), h('span.gen-name', null, p.name));
          tile.addEventListener('pointerdown', (e) => listDrag(e, p.name, (x, y) => C().dropProduct(p.id, x, y), () => { C().addProductCenter(p.id); HP.toast(p.name + t(' added', ' tilføjet'), { kind: 'ok', ms: 1800 }); if (narrow()) Pn.drawer(false); }, (x, y) => C().dragHover(x, y, p.id), { pid: p.id }));
          return tile;
        }))) : null; }));
    }
    const genPane = h('.pane', null, genList);
    const prodPane = h('.pane', null, h('.filters', null, h('.searchbox', null, icon('search', 15), search, katBtn), h('.selrow.slim', null, grpSel, subSel, selX)),
      h('.listhead', null, count, sortSel), list);
    list.title = matchMedia('(pointer: coarse)').matches ? t('Tap to add · hold to drag', 'Tryk for at tilføje · hold for at trække') : t('Drag onto canvas, or click', 'Træk ind på lærredet, eller klik');
    const el = h('aside#sidebar', null, h('button.icon-btn.drawer-x', { title: t('Close', 'Luk'), onclick: () => Pn.drawer(false) }, icon('x')), tabs, prodPane, genPane);

    function setTab(x) { tab = x; LS.set('tab', x); tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.tab === x)); prodPane.hidden = x !== 'products'; genPane.hidden = x !== 'generic'; }
    function fillSelects() {
      const keepBrand = brandSel.value;
      brandSel.textContent = ''; brandSel.append(h('option', { value: '' }, t('All brands', 'Alle brands')));
      [...new Set(cat.list.map((p) => p.brand))].sort((a, b) => a.localeCompare(b)).forEach((b) => brandSel.append(h('option', { value: b }, b)));
      brandSel.value = keepBrand;
    }
    const groupOf = (g) => (HP.CAT_TREE.find((x) => x[0] === g) || [0, []])[1];
    const inGroup = (p, g) => !g || (p.cats || []).some((c) => groupOf(g).includes(c));
    const onSale = (p) => p.was > p.price || (p.vars || []).some((v) => v.was > v.price);
    // chips show how many products each choice would give with the other filters as they are
    function drawChips(base, sysBase) {
      const opt = (v, label, n, on) => h('option', { value: v, disabled: !on && !n }, label + (n != null ? '  (' + n + ')' : ''));
      grpSel.textContent = ''; subSel.textContent = '';
      grpSel.append(opt('', t('All sections', 'Alle sektioner'), base.length, !group));
      HP.CAT_TREE.forEach(([g]) => grpSel.append(opt(g, HP.catLabel(g), base.filter((p) => inGroup(p, g)).length, group === g)));
      // hifiklubben.dk's bundles: dropped as a whole system, wired
      if (sysBase) grpSel.append(opt(SYS, t('Systems', 'Systemer'), sysBase.length, group === SYS));
      grpSel.value = group;
      if (group === SYS) {
        subSel.append(opt('', t('All types', 'Alle typer'), sysBase.length, true));
        [...new Set(sysBase.map((b) => b.type))].sort((a, b) => sysBase.filter((x) => x.type === b).length - sysBase.filter((x) => x.type === a).length)
          .forEach((ty) => subSel.append(opt(ty, ty, sysBase.filter((b) => b.type === ty).length, sub === ty)));
      } else if (group) {
        const inG = base.filter((p) => inGroup(p, group));
        subSel.append(opt('', t('All categories', 'Alle kategorier'), inG.length, true));
        groupOf(group).forEach((c) => { const n = inG.filter((p) => (p.cats || []).includes(c)).length; if (n || sub === c) subSel.append(opt(c, HP.catLabel(c), n, sub === c)); });
      }
      subSel.value = sub;
      subSel.hidden = !group;
      selX.hidden = !group;
    }
    const flagFn = { sale: onSale, bt: (p) => p.bt, wifi: (p) => p.wifi };
    const arm = () => { const s = C().stamp && C().stamp(); rows.forEach(({ p, r }) => r.classList.toggle('armed', !!s && s.key === p.id)); };
    HP.on('stamp', arm);
    function buildList() { filter(); }
    // relevance: SKU or name starting with the search, then name/brand containing it, discontinued last
    const score = (p, words, v) => {
      if (!words.length) return p.gone ? 9 : 0;
      const w = words.join(' '), name = (p.brand + ' ' + p.name).toLowerCase(), skus = [p.sku, ...(p.vars || []).map((x) => x.sku), ...HP.eansOf(p)].map((x) => String(x || '').toLowerCase()); // an EAN counts as a SKU
      let s = skus.some((x) => x === w) ? 0 : skus.some((x) => x.startsWith(w)) ? 1 : p.name.toLowerCase().startsWith(w) || name.startsWith(w) ? 2 : name.includes(w) ? 3 : 4;
      if (v) s -= 0.5;
      return s + (p.gone ? 9 : 0) + (p.generic ? 5 : 0); // generic devices after the real products
    };
    const SYS = '@systems', sysHay = new WeakMap();
    let nSysHits = 0; // systems after the products in a search (filter)
    const hayOf = (b) => { if (!sysHay.has(b)) sysHay.set(b, cat.sysHay(b)); return sysHay.get(b); };
    function filter() {
      hl = -1;
      const words = search.value.toLowerCase().trim().split(/\s+/).filter(Boolean), bv = brandSel.value;
      // every product, cables included: a cable dropped on a wire (or added with a connection selected) goes on that connection
      const base = cat.list.filter((p) => cat.findable(p, words) && words.every((w) => cat.matchWord(p, w)) && (!bv || p.brand === bv));
      const sysAll = cat.systems();
      const sysBase = sysAll.length ? sysAll.filter((b) => words.every((w) => hayOf(b).includes(w)) && (!bv || b.brand === bv || b.parts.some((x) => cat.get(x.id).brand === bv))) : null;
      if (group === SYS && !sysBase) group = '';
      drawChips(base, sysBase);
      nSysHits = 0;
      if (group === SYS) {
        const so = sortSel.value, loc = (a, b) => a.localeCompare(b, 'da');
        hits = sysBase.filter((b) => (!sub || b.type === sub) && (!flags.sale || b.was > b.price)).map((b, i) => ({ sys: b, i, price: b.price,
          s: !words.length ? 0 : b.sku.toLowerCase() === words.join(' ') ? 0 : cat.systemName(b).toLowerCase().includes(words.join(' ')) ? 1 : 2 }));
        hits.sort(so === 'pa' ? (a, b) => a.price - b.price : so === 'pd' ? (a, b) => b.price - a.price : so === 'name' || so === 'brand' ? (a, b) => loc(cat.systemName(a.sys), cat.systemName(b.sys)) : (a, b) => a.s - b.s || a.i - b.i);
        shown = 0; rows = [];
        list.textContent = ''; list.scrollTop = 0;
        if (!hits.length) list.append(h('.empty', null, t('No systems match.', 'Ingen systemer passer.')));
        addRows();
        return;
      }
      hits = base.filter((p) => (!p.generic || words.length || sub) && inGroup(p, group) && (!sub || (p.cats || []).includes(sub)) && Object.keys(flags).every((f) => !flags[f] || flagFn[f](p)))
        .map((p, i) => { const v = HP.matchVariant(p, words); return { p, v, i, s: score(p, words, v), price: (v ? v.price : p.price) || 0 }; });
      // a cable's lengths are one row (like a product's variants), at the length searched for, else the length used last
      { const seen = new Set(), out = [];
        hits.forEach((x) => {
          const G = cat.hasLengths(x.p) && cat.cableGroup(x.p); if (!G) return x.p.lenGone && cat.cableGroup(x.p) && cat.cableGroup(x.p).rep !== x.p ? null : out.push(x);
          if (seen.has(G.key)) return; seen.add(G.key);
          if (G.metre) return out.push(Object.assign({}, x, { p: G.rep, grp: G, price: G.rep.price || 0 }));
          const o = cat.pickOpt(G, words), p = cat.get(o.id);
          out.push(Object.assign({}, x, { p, grp: G, opt: o, price: o.price || 0 }));
        });
        hits = out; }
      const so = sortSel.value, loc = (a, b) => a.localeCompare(b, 'da');
      hits.sort(so === 'pa' ? (a, b) => !!a.p.gone - !!b.p.gone || a.price - b.price : so === 'pd' ? (a, b) => !!a.p.gone - !!b.p.gone || b.price - a.price
        : so === 'name' ? (a, b) => loc(a.p.name, b.p.name) : so === 'brand' ? (a, b) => loc(a.p.brand, b.p.brand) || loc(a.p.name, b.p.name) : (a, b) => a.s - b.s || a.i - b.i);
      // 2026-12-06: a search in all sections finds systems too, after the products (under a Systemer heading)
      nSysHits = 0;
      if (words.length && !group && sysBase && !flags.bt && !flags.wifi) {
        const w = words.join(' '), sh = sysBase.filter((b) => !flags.sale || b.was > b.price)
          .map((b, i) => ({ sys: b, i, price: b.price, s: b.sku.toLowerCase() === w ? 0 : cat.systemName(b).toLowerCase().includes(w) ? 1 : 2 }))
          .sort(so === 'pa' ? (a, b) => a.price - b.price : so === 'pd' ? (a, b) => b.price - a.price : so === 'name' || so === 'brand' ? (a, b) => loc(cat.systemName(a.sys), cat.systemName(b.sys)) : (a, b) => a.s - b.s || a.i - b.i);
        nSysHits = sh.length; hits = hits.concat(sh);
      }
      shown = 0; rows = [];
      list.textContent = ''; list.scrollTop = 0;
      if (!hits.length) {
        const elsewhere = group && words.length && base.length; // the search finds something outside the chosen section
        list.append(h('.empty', null, t('No products match.', 'Ingen produkter passer.'),
          elsewhere ? h('button.btn.sm.empty-all', { type: 'button', onclick: resetGroup }, t('Search all sections', 'Søg i alle sektioner')) : null,
          // not something HiFi Klubben sells (the customer's own TV, a game console…): a generic device stands in for it
          h('p.empty-gen', null, t('The customer\'s own gear, or something we do not sell?', 'Kundens eget udstyr, eller noget vi ikke sælger?')),
          h('button.btn.sm', { type: 'button', onclick: () => setTab('generic') }, icon('package', 14), t('Generic devices', 'Generiske enheder'))));
      }
      addRows();
    }
    // append the next PER rows; the sentinel goes after them, and the observer adds more when it comes into view
    function addRows() {
      more.remove();
      const first = !shown;
      hits.slice(shown, shown + PER).forEach(({ p, v, sys, grp, opt }, i) => {
        const anim = (r) => { if (first && i < 12) { r.classList.add('in'); r.style.animationDelay = i * 12 + 'ms'; } };
        if (sys && nSysHits && shown + i === hits.length - nSysHits) list.append(h('.list-sep', null, t('Systems', 'Systemer'), h('span', null, nSysHits))); // the first system after the products
        if (sys) {
          const r = systemRow(sys);
          r._add = () => C().addSystem(sys.sku); anim(r);
          r.addEventListener('pointerdown', (e) => listDrag(e, cat.systemName(sys), (x, y) => C().addSystem(sys.sku, x, y), () => { C().addSystem(sys.sku); if (narrow()) Pn.drawer(false); }));
          list.append(r);
          return;
        }
        const r = productRow(p, null, v, grp, opt); anim(r);
        // a search that points at one colour (part of its SKU, or its colour name) shows and adds that colour
        const vsku = (v && v.sku) || (opt && opt.lv) || undefined; // a colour, or a cable length without a card of its own
        // a cable with a connection selected goes on that connection; anything else is added as a card
        const onConn = () => p.cable && store.selConn && store.doc.conns.some((c) => c.id === store.selConn);
        const nm = grp && opt ? (C().stripLen(p.name) || p.name) + ' ' + opt.label : grp ? C().stripLen(p.name) || p.name : p.name;
        r._add = () => { if (onConn()) return C().setConnCable(store.selConn, p.id, vsku); C().addProductCenter(p.id, vsku); HP.toast(p.brand + ' ' + nm + t(' added', ' tilføjet'), { kind: 'ok', ms: 1800 }); };
        r.addEventListener('contextmenu', (e) => rowMenu(e, p, r._add, v, vsku));
        r.addEventListener('pointerdown', (e) => listDrag(e, nm, (x, y) => C().dropProduct(p.id, x, y, vsku), () => { if (onConn()) return C().setConnCable(store.selConn, p.id, vsku); C().addProductCenter(p.id, vsku); if (narrow()) Pn.drawer(false); }, (x, y) => C().dragHover(x, y, p.id, vsku), { pid: p.id, vsku }));
        list.append(r);
        rows.push({ p, r });
      });
      shown = Math.min(hits.length, shown + PER);
      const unit = group === SYS ? t('systems', 'systemer') : t('products', 'produkter');
      count.textContent = !nSysHits ? (hits.length && shown < hits.length ? t('Showing ', 'Viser ') + shown + ' ' + t('of', 'af') + ' ' : '') + hits.length + ' ' + unit
        : (hits.length - nSysHits) + ' ' + unit + ' + ' + nSysHits + ' ' + t(nSysHits === 1 ? 'system' : 'systems', nSysHits === 1 ? 'system' : 'systemer'); // systems found by a search come after the products
      if (hl < 0 && search.value.trim() && hits.length) light(0);
      if (shown < hits.length) list.append(more);
      arm();
    }
    const io = 'IntersectionObserver' in window ? new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting) && shown < hits.length) addRows(); }, { root: list, rootMargin: '0px 0px 400px 0px' }) : null;
    if (io) io.observe(more);
    else list.addEventListener('scroll', () => { if (shown < hits.length && list.scrollTop + list.clientHeight > list.scrollHeight - 400) addRows(); });
    fillSelects(); buildList(); buildGeneric(); setTab(tab);
    HP.on('catalog', () => { fillSelects(); buildList(); buildGeneric(); });
    Pn.showTab = setTab;
    Pn.focusSearch = () => { setTab('products'); search.focus(); search.select(); };
    // a key typed on the canvas starts a new search with that character (on a narrow screen the product drawer opens)
    Pn.typeSearch = (ch) => { setTab('products'); Pn.sidebar(true); search.value = ch; search.focus(); search.setSelectionRange(1, 1); filter(); };
    return el;
  }

  /* ---------- top bar ---------- */
  /* on screens up to 1024 px the sidebar is a drawer over the canvas */
  Pn.drawer = (open) => {
    const on = open === undefined ? !document.body.classList.contains('drawer-open') : !!open;
    document.body.classList.toggle('drawer-open', on);
    if (on && !matchMedia('(pointer: coarse)').matches) setTimeout(() => { const s = document.getElementById('sb-search'); if (s) s.focus(); }, 200);
    HP.emit('sidebar');
  };
  /* 2026-12-01: the product sidebar folds away on desktop too (Produkter in the tool dock, or the top bar). Open/closed is remembered per
     seller (HP.prefs 'sidebar'). On narrow screens it stays the slide-over drawer. The sidebar slides out by easing its left margin, so
     the canvas widens along with it, the same way the right panel does. */
  let sbClosing = false; // true while the sidebar slides away, so the dock already shows it as closed
  Pn.sidebarOpen = () => (narrow() ? document.body.classList.contains('drawer-open') : !sbClosing && !document.body.classList.contains('sb-collapsed'));
  Pn.sidebar = (open) => {
    if (narrow()) return Pn.drawer(open);
    const el = document.getElementById('sidebar'); if (!el) return;
    const on = open === undefined ? !Pn.sidebarOpen() : !!open;
    if (on === Pn.sidebarOpen()) return;
    HP.prefs.set('sidebar', on);
    if (el._slide) { el._slide.cancel(); el._slide = null; }
    const w = el.offsetWidth || 308;
    sbClosing = false;
    if (HP.motion()) {
      if (on) document.body.classList.remove('sb-collapsed'); else sbClosing = true;
      const a = (el._slide = el.animate(on ? [{ marginLeft: -w + 'px' }, { marginLeft: '0px' }] : [{ marginLeft: '0px' }, { marginLeft: -w + 'px' }], { duration: on ? 210 : 180, easing: on ? HP.EASE : 'ease-in' }));
      a.onfinish = () => { el._slide = null; sbClosing = false; if (!on) document.body.classList.add('sb-collapsed'); };
      a.oncancel = () => { sbClosing = false; };
    } else document.body.classList.toggle('sb-collapsed', !on);
    if (on && !matchMedia('(pointer: coarse)').matches) setTimeout(() => { const s = document.getElementById('sb-search'); if (s) s.focus({ preventScroll: true }); }, 220);
    HP.emit('sidebar');
  };

  /* ---------- top bar ----------
     Fil ▾ (the proposal: new, rename, projects, share, page, print, price adjustments) · name · undo/redo · Tekst, Prisliste, Relaterede
     produkter, CI · card size · Lag · Print | Admin ▾ (admins) · the seller ▾ (help, language, theme, settings, switch seller).
     On phones everything is in ⋯ (moreMenu). */
  Pn.toggleTheme = () => {
    const d = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = d; LS.set('theme', d); HP.emit('theme');
  };
  // Omdøb: the name field in the top bar gets the cursor with its text selected (Enter keeps, Esc cancels), no browser dialog
  const rename = () => Pn.focusName && Pn.focusName();
  // every page the other way (each page also has its own turn button on the canvas)
  const flipPage = () => { C().rotateAll(C().pageOrient(0) === 'portrait' ? 'landscape' : 'portrait'); C().fit(); };
  const fileItems = () => {
    const d = store.doc;
    return [
      { label: t('New project', 'Nyt projekt'), icon: 'plus', key: 'Alt+N', fn: () => Pn.newTab() }, // a new tab (2026-11-30; it cleared the canvas before)
      { label: t('Open…', 'Åbn…'), icon: 'folder', key: 'Ctrl+O', fn: Pn.projects },
      ...(() => { const r = Pn.recent(4).filter((p) => p.id !== d.prj); return r.length ? [{ head: t('Recent', 'Seneste') }, ...r.map((p) => ({ label: p.name, icon: 'page', note: new Date(p.date).toLocaleDateString(HP.locale(), { day: 'numeric', month: 'short' }), fn: () => Pn.openProject(p) })), 'sep'] : []; })(),
      { label: t('Save', 'Gem'), icon: 'download', key: 'Ctrl+S', note: Pn.unsaved() ? t('changes', 'ændringer') : '', fn: Pn.save },
      { label: t('Save as…', 'Gem som…'), icon: 'copy', key: 'Ctrl+Shift+S', fn: Pn.saveAs },
      { label: t('Version history…', 'Versionshistorik…'), icon: 'history', note: d.prj && projOf(d.prj) ? String(((projOf(d.prj).versions) || []).length + 1) : '', disabled: !(d.prj && projOf(d.prj)), fn: () => Pn.versions() },
      { label: t('Rename…', 'Omdøb…'), icon: 'edit', fn: rename },
      { label: t('Export file…', 'Eksportér fil…'), icon: 'download', fn: Pn.exportFile },
      { label: t('Import file…', 'Importér fil…'), icon: 'upload', fn: Pn.importFile },
      'sep',
      // colleagues and customers in groups of their own (see Pn.shareColleague / Pn.shareCustomer)
      { head: t('Colleagues', 'Kolleger') },
      { label: t('Share with a colleague…', 'Del med kollega…'), icon: 'users', key: 'Ctrl+Shift+L', fn: Pn.shareColleague },
      // everything for the customer (print / PDF, the customer's link) is in one place only: the orange Send til kunden button
      'sep',
      { label: t('All pages ', 'Alle sider ') + (C().pageOrient(0) === 'portrait' ? t('landscape', 'liggende') : t('portrait', 'stående')), icon: 'rotate', note: d.po ? t('now mixed', 'nu blandet') : t('now ', 'nu ') + (C().pageOrient(0) === 'portrait' ? t('portrait', 'stående') : t('landscape', 'liggende')), fn: flipPage },
      'sep',
      { label: t('Price adjustments…', 'Prisjusteringer…'), icon: 'tag', note: Pn.priceSummary ? Pn.priceSummary() : '', fn: () => Pn.projectPrices() },
      { label: t('Side panel', 'Sidepanel'), icon: 'panel-right', on: Pn.layersOpen && Pn.layersOpen(), key: 'Alt+1', fn: () => Pn.layers() },
    ];
  };
  const adminItems = () => {
    const n = cat.dirtyCount();
    return [
      { label: t('Product Editor', 'Produkt-editor'), icon: 'edit', fn: () => HP.editor.open() },
      { label: t('Statistics', 'Statistik'), icon: 'chart', fn: () => Pn.stats() },
      { label: t('BC quote (test)', 'BC-tilbud (test)'), icon: 'send', note: 'Business Central', fn: () => HP.bc.open() }, // js/bc.js (2026-12-02)
      n ? 'sep' : null,
      n ? { label: t('Publish', 'Udgiv') + ' (' + n + ')', icon: 'cloud', accent: true, note: t('to all shops', 'til alle butikker'), fn: () => HP.editor.publish() } : null,
      'sep',
      { label: t('Reset HiFi Planner…', 'Nulstil HiFi Planner…'), icon: 'trash', danger: true, fn: () => Pn.resetApp() },
    ].filter(Boolean);
  };
  const userItems = () => {
    const s = HP.seller(), dark = document.documentElement.dataset.theme === 'dark';
    return [
      s ? { head: s.name } : null,
      { label: t('Help', 'Hjælp'), icon: 'help', fn: Pn.help },
      { label: t('Language', 'Sprog'), icon: 'globe', note: (HP.LANGS.find((x) => x[0] === HP.lang()) || [])[1], fn: () => Pn.langMenu() },
      { label: dark ? t('Light theme', 'Lyst tema') : t('Dark theme', 'Mørkt tema'), icon: dark ? 'sun' : 'moon', key: 'F1', fn: Pn.toggleTheme },
      { label: t('Settings', 'Indstillinger'), icon: 'gear', fn: Pn.settings },
      'sep',
      // back to the start of the login screen (the shop number): the same as Skift butik, after Gem / Gem ikke for unsaved work
      { label: t('Log out', 'Log ud'), icon: 'logout', fn: Pn.logout },
    ].filter(Boolean);
  };
  // the language list, opened from "Sprog" in the seller's menu (or ⋯ on tablets); each language in its own name. The page reloads
  // so the chosen language's dictionary (js/i18n/) is loaded before anything is drawn
  Pn.langMenu = () => {
    const b = [...document.querySelectorAll('#tb-seller, #tb-more')].find((e) => e.offsetParent), r = b ? b.getBoundingClientRect() : { right: innerWidth - 10, bottom: 48 };
    HP.menu(r.right - 250, r.bottom + 4, [{ head: t('Language', 'Sprog') }].concat(HP.LANGS.map(([code, name]) => ({ label: name, on: code === HP.lang(), fn: () => { if (code === HP.lang()) return; HP.prefs.set('language', code); HP.setLang(code); HP.leaving = true; location.reload(); } }))), b); // remembered for this seller
  };
  // the shop's sellers on this PC, for one-click switching from the avatar menu (and ⋯ on tablets)
  const initials = (nm) => (nm || '').split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '?';
  const sellerItems = () => {
    const cur = HP.seller(), sp = HP.shopProfile();
    return [
      { head: sp.name ? t('Sellers in ', 'Sælgere i ') + sp.name : t('Sellers', 'Sælgere') },
      ...HP.sellers(HP.shop()).map((x) => cur && x.no === cur.no
        ? { label: x.name, av: initials(x.name), on: true, fn: () => {} }
        : { label: x.name, av: initials(x.name), fn: () => Pn.useSeller(x) }),
      { label: t('Another seller…', 'Anden sælger…'), icon: 'user-plus', fn: () => Pn.switchSeller() },
      'sep',
    ];
  };
  // switch straight to a seller already on this PC. Their earlier consent to statistics stands; switching from the menu
  // never counts as having seen the notice (that is only shown on the login screen).
  Pn.useSeller = (x) => {
    const shown = HP.loginNoticeShown; HP.loginNoticeShown = false;
    LS.set('seller', x.no); HP.emit('seller'); HP.emit('doc');
    HP.loginNoticeShown = shown;
    HP.toast(t('Signed in as ', 'Logget ind som ') + x.name, { kind: 'ok' });
  };
  const dropAt = (btn, items, right) => { const r = btn.getBoundingClientRect(); return HP.menu(right ? r.right - 250 : r.left, r.bottom + 4, items, btn); };

  /* ---------- the seller switcher (2026-12-02) ----------
     Click the seller button (or Alt+S): the shop's sellers on this PC as big tiles in their own colours, each with a number key, so
     switching is one click or one key (1–9). Below them: Another seller…, then Help, Language, Theme and Settings. Opening it also
     answers the "Still you?" prompt. */
  const firstName = (nm) => ((nm || '').trim().split(/\s+/)[0] || '');
  Pn.sellerSwitcher = (anchor) => {
    anchor = anchor || document.getElementById('tb-seller') || document.getElementById('tb-more');
    if (!anchor) return;
    Pn.stillYou(false);
    const cur = HP.seller(), list = HP.sellers(HP.shop()), sp = HP.shopProfile();
    let close = () => {};
    const pick = (x) => { close(); if (!cur || x.no !== cur.no) Pn.useSeller(x); };
    const tiles = list.map((x, i) => h('button.sw-tile' + (cur && x.no === cur.no ? '.on' : ''), { type: 'button',
      title: x.name + ' · ' + x.no + (i < 9 ? ' (' + (i + 1) + ')' : ''), onclick: () => pick(x) },
      h('span.sw-av', null, h('b', null, initials(x.name))), h('span.sw-nm', null, firstName(x.name)), i < 9 ? h('kbd.sw-k', null, String(i + 1)) : null,
      cur && x.no === cur.no ? h('span.sw-ok', null, icon('check', 11)) : null));
    tiles.forEach((el, i) => el.style.setProperty('--sc', HP.sellerColor(list[i].no))); // each seller in their own colour
    tiles.push(h('button.sw-tile.sw-add', { type: 'button', title: t('Another seller: log in with a seller number', 'Anden sælger: log ind med et sælgernummer'), onclick: () => { close(); Pn.switchSeller(); } },
      h('span.sw-av', null, icon('user-plus', 16)), h('span.sw-nm', null, t('Another…', 'Anden…'))));
    const grid = h('.sw-grid', null, tiles);
    const r = anchor.getBoundingClientRect();
    close = HP.menu(Math.max(6, r.right - 312), r.bottom + 6, [
      { head: sp.name ? t('Who is selling? · ', 'Hvem sælger? · ') + sp.name : t('Who is selling?', 'Hvem sælger?') },
      { el: grid }, 'sep', ...userItems().filter((x) => !x.head)], anchor);
    const m = document.getElementById('ctxmenu'); if (m) m.classList.add('sw-menu');
    // 1–9 picks a seller while the switcher is open
    const keys = (e) => {
      if (!grid.isConnected || !m || m._shut) return window.removeEventListener('keydown', keys, true);
      const n = /^Digit([1-9])$/.exec(e.code); if (!n || e.ctrlKey || e.metaKey || e.altKey) return;
      const x = list[+n[1] - 1]; if (!x) return;
      e.preventDefault(); e.stopPropagation(); pick(x);
    };
    window.addEventListener('keydown', keys, true);
    setTimeout(() => { const on = grid.querySelector('.sw-tile.on') || grid.querySelector('.sw-tile'); if (on) on.focus({ preventScroll: true }); });
  };

  /* "Still you?": on a shared shop PC, after 20 minutes with no mouse or keyboard the seller button starts asking (a soft pulse and
     "Still Daniel?"), and the next person to touch the PC gets a message with Switch seller. It stays until the switcher is opened or
     another seller is picked. Per-seller setting stillYou (Settings › Behaviour). */
  const IDLE_MS = 20 * 60 * 1000;
  let lastAct = Date.now(), asking = false, toldAsk = false;
  Pn.stillYou = (on) => {
    asking = !!on; if (!on) toldAsk = false;
    const b = document.getElementById('tb-seller'); if (!b) return;
    b.classList.toggle('ask', asking); b.classList.toggle('pulse', asking && HP.motion());
    const s = HP.seller(), nm = b.querySelector('.tb-sname');
    if (nm) nm.textContent = asking && s ? t('Still ', 'Stadig ') + firstName(s.name) + '?' : s ? firstName(s.name) : t('Log in', 'Log ind');
  };
  const touched = () => {
    lastAct = Date.now();
    if (asking && !toldAsk) { toldAsk = true; const s = HP.seller();
      HP.toast(t('Is this still ', 'Er det stadig ') + (s ? s.name : '') + '?', { ms: 9000, action: { label: t('Switch seller', 'Skift sælger'), fn: () => Pn.sellerSwitcher() } }); }
  };
  window.addEventListener('pointerdown', touched, { capture: true, passive: true });
  window.addEventListener('keydown', touched, { capture: true, passive: true });
  setInterval(() => { if (!asking && HP.seller() && HP.prefs.get('stillYou') !== false && Date.now() - lastAct > IDLE_MS) Pn.stillYou(true); }, 30000);

  /* everything in the top bar, as one menu, for phones */
  function moreMenu(btn) {
    const d = store.doc, admin = HP.isAdmin();
    const r = btn.getBoundingClientRect();
    HP.menu(r.right - 260, r.bottom + 4, [
      { head: d.name || t('Untitled proposal', 'Unavngivet tilbud') },
      ...fileItems(),
      'sep',
      { label: t('Text', 'Tekst'), icon: 'text', fn: () => C().addText() },
      { label: t('Price list', 'Prisliste'), icon: 'tag', on: C().hasPrices(), fn: () => C().togglePrices() },
      { label: t('CI mode', 'CI-tilstand'), icon: 'plan', on: !!d.ci, fn: () => C().setCI(!d.ci) },
      { el: Pn.scaleStepper() },
      admin ? 'sep' : null, ...(admin ? adminItems() : []),
      'sep', ...sellerItems(), ...userItems().filter((x) => !x.head),
    ].filter(Boolean), btn);
  }

  /* The top bar, laid out like Figma's or Canva's: flat icon buttons, no boxes.
     left:   logo · Filer ▾ | undo redo | Tekst Prisliste CI-tilstand (tools, icons with tooltips)
     centre: the shop / the proposal's name (edit in place) · the Prisjusteringer chip
     right:  Oversigt · Kort 100% ▾ · Admin ⚙ (admins) · the seller's avatar ▾ | Relaterede produkter · Print / PDF
     Up to 1024 px (iPad portrait, phones) the rest is in ⋯ (moreMenu). */
  function buildTopbar() {
    const ib = (id, ic, tip, fn, opts) => h('button.tb-i' + ((opts && opts.cls) || ''), { id, title: tip + ((opts && opts.key) ? ' (' + opts.key + ')' : ''), 'aria-label': tip, onclick: fn }, icon(ic, 17), opts && opts.text ? h('span', null, opts.text) : null);
    const sep = () => h('i.tb-sep');
    const dropBtn = (id, label, items, opts) => h('button.tb-i.tb-menu', { id, title: (opts && opts.tip) || label, 'aria-haspopup': 'menu', onclick: (e) => dropAt(e.currentTarget, items(), opts && opts.right) },
      opts && opts.icon ? icon(opts.icon, 16) : null, label ? h('span.ml', null, label) : null, icon('down', 11));
    const name = h('input.docname', { placeholder: t('Untitled proposal', 'Unavngivet tilbud'), value: store.doc.name || '', title: t('Proposal name (shown on the printout). Click to rename.', 'Tilbuddets navn (vises på printet). Klik for at omdøbe.'),
      // only names the proposal: the first Gem opens the project window with this name
      onchange: () => { store.doc.name = name.value.trim(); store.commit(); }, onkeydown: (e) => { if (e.key === 'Enter' || e.key === 'Escape') { if (e.key === 'Escape') name.value = store.doc.name || ''; name.blur(); } } });
    // the proposal's name is always readable: the field is as wide as its text (60–340 px; ellipsis beyond that), so the saved status sits right after it
    const ruler = document.createElement('canvas').getContext('2d');
    const fitName = () => { const cs = getComputedStyle(name); ruler.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily; const w = ruler.measureText(name.value || name.placeholder).width + 22; name.style.width = Math.round(Math.max(60, Math.min(340, w))) + 'px'; };
    name.addEventListener('input', fitName);
    Pn.focusName = () => { setTimeout(() => { name.focus(); name.select(); }, 0); };
    // the shop's name: click for the shop's projects (and Skift butik)
    const shopCrumb = h('button.tb-crumb', { type: 'button', title: t('The shop\'s projects', 'Butikkens projekter'), onclick: () => Pn.projects() });
    // the undo history as a list (like Photoshop's History panel): click a step to go back (or forward) to it
    const histBtn = h('button.tb-i#tb-hist', { 'aria-haspopup': 'menu', title: t('History: go back several steps', 'Historik: gå flere trin tilbage'), onclick: (e) => Pn.history(e.currentTarget) }, icon('history', 16));
    /* 2026-12-02: Produkter, Undo/Redo, Text, Price list, CI, the side panel, card size, Related products and Send to the customer moved
       to the tool dock at the bottom (buildToolDock); the top bar keeps the proposal: File, History, the name and its status, Admin and
       the seller. On narrow screens ⋯ (moreMenu) still lists everything. */
    const adminN = h('i.tb-dot'), admin = h('button.tb-i.tb-menu#tb-admin', { 'aria-haspopup': 'menu', title: t('Admin: product editor, statistics, publish', 'Admin: produkt-editor, statistik, udgiv'), onclick: (e) => dropAt(e.currentTarget, adminItems(), true) }, icon('shield', 17), h('span.tl', null, 'Admin'), adminN, icon('down', 11));
    // the seller button: the seller's colour, initials and first name, so who is logged in can't be missed; click (or Alt+S) to switch
    const avIni = h('b'), avatar = h('span.tb-av', null, avIni), sname = h('span.tb-sname');
    const seller = h('button.tb-seller#tb-seller', { type: 'button', 'aria-haspopup': 'menu', onclick: (e) => Pn.sellerSwitcher(e.currentTarget) }, avatar, sname, icon('down', 11));
    const file = dropBtn('tb-file', t('File', 'Filer'), fileItems, { tip: t('The proposal: new, projects, share, print, price adjustments', 'Tilbuddet: nyt, projekter, del, print, prisjusteringer') });
    // the Prisjusteringer chip: shown while the proposal has price adjustments; click edits them, × clears them (Undo in the toast)
    const ppTxt = h('span.ppc-t'), ppChip = h('.tb-pp#tb-pp', { hidden: true },
      h('button.ppc', { onclick: () => Pn.projectPrices() }, icon('tag', 13), h('span.ppc-l', null, t('Price adjustments', 'Prisjusteringer')), ppTxt),
      h('button.ppc-x', { title: t('Remove all price adjustments (Undo in the message)', 'Fjern alle prisjusteringer (Fortryd i beskeden)'), onclick: () => Pn.clearProjectPrices() }, icon('x', 12)));
    // a dot after the name while the open project has changes not saved in it (Ctrl+S saves); click it to save
    const unsavedDot = h('button.tb-unsaved', { type: 'button', hidden: true, title: t('Changes not saved in the project (Ctrl+S)', 'Ændringer ikke gemt i projektet (Ctrl+S)'), onclick: () => Pn.save() });
    // "Gemt for 2 minutter siden" after the name of a saved project; click for its version history
    const savedLbl = h('button.tb-saved', { type: 'button', hidden: true, title: t('Version history', 'Versionshistorik'), onclick: () => Pn.versions() });
    const drawSaved = () => {
      const at = Pn.savedAt(), vd = Pn.versionDate(); savedLbl.hidden = !at;
      // an older version being looked at: say so, and that Gem makes it the current one
      if (vd) { savedLbl.textContent = t('Older version from {}', 'Ældre version fra {}').replace('{}', new Date(vd).toLocaleString(HP.locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })); unsavedDot.title = t('An older version: save (Ctrl+S) to make it the current one', 'En ældre version: gem (Ctrl+S) for at gøre den til den aktuelle'); }
      else { if (at) savedLbl.textContent = t('Saved', 'Gemt') + ' ' + Pn.ago(at); unsavedDot.title = Pn.neverSaved() ? t('Not saved as a project yet (Ctrl+S)', 'Ikke gemt som projekt endnu (Ctrl+S)') : t('Changes not saved in the project (Ctrl+S)', 'Ændringer ikke gemt i projektet (Ctrl+S)'); }
    };
    setInterval(drawSaved, 30000);
    // old prices (more than HP.STALE_HOURS): a warning chip; campaign prices are off until a newer catalogue is loaded
    const staleTxt = h('span'), staleChip = h('button.tb-stale', { type: 'button', hidden: true, onclick: () => Pn.priceAge() }, icon('warn', 13), staleTxt);
    const drawStale = () => { const on = HP.pricesGuarded(); staleChip.hidden = !on; if (on) { staleTxt.textContent = t('Prices {} old', 'Priser {} gamle').replace('{}', HP.pricesAgeText()); staleChip.title = t('Read from hifiklubben.dk {}. Campaign prices are not shown until newer prices are loaded. Click for more.', 'Hentet fra hifiklubben.dk {}. Kampagnepriser vises ikke, før nyere priser er hentet. Klik for mere.').replace('{}', HP.pricesStamp()); } };
    HP.on('prices', drawStale);
    const bar = h('header#topbar', null,
      h('.tb-left', null,
        h('.brandmark', { title: 'HiFi Planner' }, h('img', { src: 'assets/hifi-planner-logo.png', alt: 'HiFi Planner' })),
        h('.tb-grp#tb-filegrp', null, file), sep(),
        h('.tb-grp#tb-edit', null, histBtn)),
      h('.tb-mid', null, shopCrumb, name, unsavedDot, savedLbl, ppChip, staleChip),
      h('.tb-right', null,
        h('.tb-grp#tb-admingrp', null, admin),
        h('.tb-grp#tb-sellergrp', null, seller),
        h('button.tb-i#tb-more', { title: t('More', 'Mere'), onclick: (e) => moreMenu(e.currentTarget) }, icon('more', 17))));
    const drawSeller = () => {
      const s = HP.seller(), ini = initials(s && s.name);
      avIni.textContent = ini; seller.title = (s ? s.name + ' · ' + s.no + '. ' : '') + t('Switch seller (Alt+S), help, language, theme, settings', 'Skift sælger (Alt+S), hjælp, sprog, tema, indstillinger');
      seller.style.setProperty('--sc', s ? HP.sellerColor(s.no) : 'var(--muted)');
      sname.textContent = s ? firstName(s.name) : t('Log in', 'Log ind');
      Pn.stillYou(false); // a seller was just picked (or the page opened): nothing to ask
      if (seller.isConnected && HP.motion() && drawSeller.done) seller.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.08)' }, { transform: 'scale(1)' }], { duration: 360, easing: HP.EASE });
      drawSeller.done = true;
      const sp = HP.shopProfile(); shopCrumb.textContent = sp.name ? sp.name : HP.shop() ? t('Shop ', 'Butik ') + HP.shop() : ''; shopCrumb.hidden = !shopCrumb.textContent;
    };
    drawSeller(); HP.on('seller', drawSeller);
    const sync = () => {
      histBtn.disabled = !store.canUndo() && !store.canRedo();
      if (document.activeElement !== name) name.value = store.doc.name || '';
      fitName();
      unsavedDot.hidden = !Pn.unsaved(); drawSaved(); drawStale();
      bar.querySelector('#tb-admingrp').hidden = !HP.isAdmin();
      const n = cat.dirtyCount(); adminN.hidden = !n;
      admin.title = n ? t('Admin · ' + n + ' unpublished change(s)', 'Admin · ' + n + ' ikke-udgivne ændring(er)') : t('Admin: Product Editor, statistics, publish', 'Admin: produkt-editor, statistik, udgiv');
      { const ps = Pn.priceState(); ppChip.hidden = !ps; if (ps) { ppTxt.textContent = ps.text; ppChip.classList.toggle('away', !ps.active);
        ppChip.firstChild.title = ps.active ? t('This proposal has price adjustments: ', 'Tilbuddet har prisjusteringer: ') + ps.text + t(' against the website prices. Click to edit.', ' i forhold til hjemmesidens priser. Klik for at redigere.') + (ps.away ? ' ' + ps.away + t(' saved for products not in the price list.', ' gemt for varer, der ikke er i prislisten.') : '')
          : ps.away + t(' price adjustment(s) saved for products not in the price list now. Click to see them.', ' prisjustering(er) gemt for varer, der ikke er i prislisten nu. Klik for at se dem.'); } }
    };
    HP.on('doc', sync); HP.on('catalog', sync); HP.on('admin', sync); HP.on('layers', sync);
    setTimeout(sync);
    return bar;
  }

  /* ---------- card size relative to the A4 page ---------- */
  const STEPS = [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.4, 1.6];
  // one step smaller (-1) or larger (1) on the card-size steps (the dock's − and +, the stepper)
  Pn.scaleStep = (d) => { const cur = store.doc.cardScale || 1, i = STEPS.findIndex((s) => s >= cur - 0.001), j = HP.clamp((STEPS[i] > cur + 0.001 && d < 0 ? i : i + d), 0, STEPS.length - 1); HP.canvas.setCardScale(STEPS[j], true); };
  Pn.scaleBounds = () => { const cur = store.doc.cardScale || 1; return { min: cur <= STEPS[0] + 0.001, max: cur >= STEPS[STEPS.length - 1] - 0.001 }; };
  Pn.scaleStepper = () => {
    const cur = () => store.doc.cardScale || 1, step = Pn.scaleStep;
    const val = h('button.sval', { title: t('Card size relative to the A4 page. Click to reset to 100%.', 'Kortstørrelse i forhold til A4-siden. Klik for at nulstille til 100%.'), onclick: () => C().setCardScale(1, true) });
    const el = h('.stepper', { title: t('Card size', 'Kortstørrelse') }, icon('scale', 15), h('span.slab', null, t('Card size', 'Kortstørrelse')),
      h('button', { title: t('Smaller cards', 'Mindre kort'), onclick: () => step(-1) }, icon('minus', 14)), val, h('button', { title: t('Larger cards', 'Større kort'), onclick: () => step(1) }, icon('plus', 14)));
    const sync = () => { val.textContent = Math.round(cur() * 100) + '%'; };
    sync(); HP.on('doc', sync);
    return el;
  };

  /* ---------- CI bar (inside the viewport) ---------- */
  /* CI mode: a second row of the top menu, shown while CI mode is on. Same buttons and groups as the top bar. */
  /* ---------- floating tool dock (2026-12-01) ----------
     A Figma-style pill at the bottom of the canvas with the most-used tools from the top bar and the canvas right-click menu.
     Global tools only — the per-selection actions (replace, variant, duplicate, delete) keep their own bar next to the selected item.
     Data-driven: each entry is one mk({...}) line; add or remove one and the dock follows.
     Layout:  [Produkter] | [Select, Text, CI, Prices] | [Connect, Centre, Fit] | [Undo, Redo] | [Card size, Side panel] | [Related, Send]
     CI mode no longer has its own strip across the top of the canvas: switching it on folds a second row out of the dock (the dock
     grows downward from its own top edge, so the main tools lift up and the CI tools appear underneath them). A small hint pill above
     the dock says what a click will do whenever a tool is active (placing a mark, drawing a room/cable/scale, dragging out a text box).
     State refreshes on 'doc', 'sel', 'stamp', 'prices', 'layers' and 'sidebar'. */
  // the HiFi badge from the favicon (the first 52.2 × 32.6 units of assets/logo.svg; the rest of the wordmark falls outside the viewBox),
  // over a white plate so the letters stay white in dark mode too
  const HIFI_BADGE = '<svg viewBox="0 0 52.2 32.6" width="25" height="16" aria-hidden="true" style="overflow:hidden"><rect x="1" y="1" width="50.2" height="30.6" fill="#fff"/><path fill="#b84232" d="M0 0v32.6h52.2V0zm41.3 9.7c.8 0 1.5.7 1.5 1.5v.1c0 .8-.7 1.5-1.5 1.4-.8 0-1.5-.7-1.5-1.5.1-.8.7-1.5 1.5-1.5m-16 0c.8 0 1.5.7 1.5 1.5s-.7 1.5-1.5 1.5-1.5-.7-1.5-1.5.6-1.5 1.5-1.5m-4 2.1h-1.5v9h1.5v1.9H16v-1.9h1.5v-3.5h-5.4v3.5h1.5v1.9H8.3v-1.9h1.5v-9H8.3V9.9h5.3v1.9h-1.5v3.5h5.4v-3.5H16V9.9h5.3zm6.4 10.9h-4.9v-1.9h1.3V16h-1.3v-2h3.6v6.8h1.3zm10.6-9.3h-2.2v-1.6h-3.3v3.5h4v1.9h-4v3.5h1.7v1.9h-5.4v-1.9h1.3v-9H29V9.9h9.3zm5.5 9.3h-4.9v-1.9h1.3V16h-1.3v-2h3.6v6.8h1.3zm25.1-1.9h1.2v1.9H65v-1.9h1.2l-2.6-4-1.5 1.4v2.6h1.5v1.9h-5.3v-1.9h1.5v-9h-1.5V9.9h5.3v1.9h-1.5v4l4.1-4H65V9.9h5.1v1.9h-1.3l-3.6 3.4zm5.9 0H76v1.9h-4.6v-1.9h1.2v-9h-1.2V9.9h3.4zm10.6 0h1.3v1.9h-3.2v-.8c-.8.7-1.8 1-2.8 1-1.8 0-3.1-1-3.1-3.3v-3.7h-1.2V14h3.4v5.4c0 1.1.6 1.5 1.4 1.5.7 0 1.3-.3 1.8-.8V16h-1v-2h3.4zm4.9 1.1v.8h-2.2V11.8H87V9.9h3.4v4.9c.7-.6 1.6-.9 2.5-.9 2 0 3.6 1.7 3.6 4.3 0 2.9-1.6 4.6-3.8 4.6-.8.1-1.7-.3-2.4-.9m4-3.5c0-1.5-.7-2.6-2-2.6s-2 1.1-2 2.5.7 2.6 2.1 2.6 1.9-1 1.9-2.5m5.8 3.5v.8H98V11.8h-1.1V9.9h3.4v4.9c.7-.6 1.6-.9 2.5-.9 2 0 3.6 1.7 3.6 4.3 0 2.9-1.6 4.6-3.8 4.6-1 .1-1.9-.2-2.5-.9m3.9-3.5c0-1.5-.7-2.6-1.9-2.6s-2 1.1-2 2.5.8 2.6 2.1 2.6 1.8-1 1.8-2.5m11.5 0v.6h-5.8c-.1 1 .7 1.9 1.8 2h.2c.7.1 1.4-.3 1.7-.8h2c-.4 1.7-2 2.8-3.7 2.8-2.7 0-4.2-1.7-4.2-4.5s1.6-4.5 4.1-4.5 3.9 1.5 3.9 4.4m-2.3-1c0-.9-.7-1.7-1.6-1.7h-.2c-.9 0-1.7.8-1.8 1.7zm13.4 3.4v1.9h-3.4v-5.4c0-1.1-.6-1.5-1.4-1.5-.7 0-1.3.3-1.8.8v4.1h1.2v1.9h-4.6v-1.9h1.2v-4.8h-1.2V14h3v.8c.7-.7 1.7-1 2.7-1 1.7-.1 3.1 1.2 3.2 2.8v4.1z"/></svg>';
  function buildToolDock() {
    const C = () => HP.canvas;
    const selecting = () => !C().stamp() && !C().tool(); // not placing a mark or drawing: the plain Select mode
    const scaleTxt = h('span.td-pct');
    const mk = (o) => h('button.td-i' + (o.cls || ''), { id: o.id, type: 'button', title: o.tip + (o.key ? ' · ' + o.key : ''), 'aria-label': o.tip, onclick: (e) => o.fn(e), data: o.data },
      o.html ? h('span.td-sym', { html: o.html }) : o.ic ? icon(o.ic, o.sz || 18) : null, o.label ? h('span.td-lbl', null, o.label) : null, o.extra || null, o.caret ? icon('down', 10) : null, o.badge ? h('span.td-badge', { hidden: true }) : null);
    const sep = () => h('i.td-sep');
    // a menu that opens upward, its bottom edge just above the dock
    const menuUp = (btn, items) => { const r = btn.getBoundingClientRect(), dr = dock.getBoundingClientRect(); HP.menu(r.left, r.top, items, btn);
      const top = hint.hidden ? dr.top : hint.getBoundingClientRect().top; // above the hint line too, when it shows
      const m = document.getElementById('ctxmenu'); if (m) m.style.top = Math.max(6, top - m.offsetHeight - 8) + 'px'; };
    // the card size's presets and Fit to window (right-click on the dock's percentage)
    const scaleMenu = (btn) => { const S = [0.6, 0.8, 1, 1.25];
      menuUp(btn, [{ head: t('Card size', 'Kortstørrelse') },
        ...S.map((v) => ({ label: Math.round(v * 100) + '%', on: Math.abs((store.doc.cardScale || 1) - v) < 0.001, fn: () => C().setCardScale(v, true) })),
        'sep', { label: t('Fit to window', 'Tilpas til vindue'), icon: 'fit', key: 'Shift+1', fn: () => C().fit() }]); };

    /* --- the main row --- */
    const main = h('.td-row.td-main', null,
      mk({ id: 'td-products', cls: '.td-hifi', html: HIFI_BADGE, tip: t('Products: show or hide the product list', 'Produkter: vis eller skjul produktlisten'), fn: () => Pn.sidebar() }),
      sep(),
      mk({ id: 'td-select', ic: 'pointer', tip: t('Select', 'Markér'), key: 'Esc', fn: () => { C().stopTool(true); C().stopStamp(true); HP.emit('stamp'); } }),
      mk({ id: 'td-text', ic: 'text', tip: t('Text: drag out where the text box goes and how big', 'Tekst: træk ud, hvor tekstboksen skal være, og hvor stor'), key: 'Alt+T', fn: () => C().textTool() }),
      mk({ id: 'td-ci', ic: 'plan', tip: t('CI mode (marks on a floor plan)', 'CI-tilstand (mærker på en plantegning)'), fn: () => C().setCI(!store.doc.ci) }),
      mk({ id: 'td-prices', ic: 'tag', tip: t('Price list', 'Prisliste'), key: 'F3', fn: () => C().togglePrices() }),
      sep(),
      mk({ id: 'td-connect', ic: 'wand', tip: t('Connect products automatically', 'Forbind produkter automatisk'), key: 'Alt+W', fn: () => C().autoConnect() }),
      mk({ id: 'td-centre', ic: 'maximize', cls: '.td-centre', tip: t('Centre the system on the page', 'Centrér systemet på siden'), key: 'Shift+2', fn: () => C().centerAll() }),
      mk({ id: 'td-autocentre', ic: 'locate', tip: t('Auto-centre: keep the system centred on its page after every change', 'Auto-centrér: hold systemet centreret på siden efter hver ændring'), fn: () => C().setAutoCentre(HP.prefs.get('autoCenter') !== true) }),
      mk({ id: 'td-fit', ic: 'fit', tip: t('Fit to window', 'Tilpas til vindue'), key: 'Shift+1', fn: () => C().fit() }),
      sep(),
      mk({ id: 'td-undo', ic: 'undo', tip: t('Undo', 'Fortryd'), key: 'Ctrl+Z', fn: () => store.undo() }),
      mk({ id: 'td-redo', ic: 'redo', tip: t('Redo', 'Annuller fortryd'), key: 'Ctrl+Y', fn: () => store.redo() }),
      sep(),
      // card size (2026-12-06): − 100 % + right in the dock, one click a step; a click on the percentage goes back to 100 %, a
      // right-click (or a long press) on it shows the presets and Fit to window
      h('.td-scale', { id: 'td-scale', title: t('Card size', 'Kortstørrelse') },
        mk({ id: 'td-scale-dn', cls: '.td-step', ic: 'minus', sz: 14, tip: t('Smaller cards', 'Mindre kort'), fn: () => Pn.scaleStep(-1) }),
        mk({ id: 'td-scale-val', cls: '.td-val', extra: scaleTxt, tip: t('Card size: click for 100 %, right-click for more sizes', 'Kortstørrelse: klik for 100 %, højreklik for flere størrelser'), fn: () => C().setCardScale(1, true),
          data: null }),
        mk({ id: 'td-scale-up', cls: '.td-step', ic: 'plus', sz: 14, tip: t('Larger cards', 'Større kort'), fn: () => Pn.scaleStep(1) })),
      mk({ id: 'td-panel', ic: 'panel-right', tip: t('Side panel (overview, prices, send)', 'Sidepanel (oversigt, priser, send)'), key: 'Alt+1', fn: () => Pn.rpanel() }),
      sep(),
      mk({ id: 'td-related', ic: 'puzzle', cls: '.td-related', badge: true, tip: t('Related products: cables and accessories', 'Relaterede produkter: kabler og tilbehør'), fn: () => HP.complete.open() }),
      mk({ id: 'td-send', ic: 'send', cls: '.accent', tip: t('Send to the customer', 'Send til kunden'), key: 'Ctrl+P', fn: () => HP.cover.dialog() }));

    /* --- the CI row (folds out of the dock in CI mode) --- */
    const file = h('input', { type: 'file', accept: 'image/*,application/pdf,.pdf', hidden: true, onchange: () => { C().loadPlan(file.files[0]); file.value = ''; } });
    const size = h('input', { type: 'range', min: 18, max: 70, step: 2, oninput: () => C().setMarkSize(+size.value, false), onchange: () => C().setMarkSize(+size.value, true) });
    // the placeholder symbols (amplifier/rack, router/network …) sit behind one dropdown; the button shows the symbol in use, or the last one
    const GEN = Object.keys(C().GENERIC), symName = (g) => t(C().GENERIC[g][0], C().GENERIC[g][1]);
    let lastSym = GEN.includes(LS.get('ciSym', '')) ? LS.get('ciSym', '') : GEN[0];
    const symFace = h('span.td-sym');
    const symBtn = mk({ id: 'td-syms', cls: '.td-symbtn', caret: true, extra: symFace, ic: null, tip: t('Symbols: place a placeholder mark', 'Symboler: placér et pladsholder-mærke'),
      fn: (e) => { const st = C().stamp(); menuUp(e.currentTarget, [{ head: t('Symbols', 'Symboler') }, ...GEN.map((g) => ({ iconHtml: C().markHtml('@' + g), label: symName(g), on: !!st && st.key === '@' + g,
        fn: () => { lastSym = g; LS.set('ciSym', g); C().startStamp('@' + g); } }))]); } });
    const tools = [
      mk({ ic: 'page', label: t('Room', 'Rum'), data: { tool: 'zone' }, tip: t('Draw a room: marks inside are grouped in the legend', 'Tegn et rum: mærker indeni grupperes i signaturforklaringen'), fn: () => C().startTool('zone') }),
      mk({ ic: 'cable', label: t('Cable', 'Kabel'), data: { tool: 'run' }, tip: t('Draw a cable run and get its length', 'Tegn et kabeltræk og få længden'), fn: () => C().startTool('run') }),
      mk({ ic: 'ruler', label: t('Scale', 'Målestok'), data: { tool: 'scale' }, tip: t('Tell HiFi Planner the real size of the plan', 'Fortæl HiFi Planner planens rigtige størrelse'), fn: () => C().startTool('scale') })];
    const legend = mk({ ic: 'list', tip: t('Show or hide the legend', 'Vis eller skjul signaturforklaringen'), fn: () => C().toggleLegend() });
    const plan = mk({ ic: 'upload', tip: t('Floor plan', 'Plantegning'), fn: () => file.click() });
    const rm = mk({ ic: 'trash', cls: '.danger', tip: t('Remove floor plan', 'Fjern plantegning'), fn: () => C().removePlan() });
    const finish = h('button.td-finish', { type: 'button', hidden: true, onclick: () => C().finishRun() }, icon('check', 15), t('Finish run', 'Afslut træk'));
    const ciRow = h('.td-row.td-ci', { role: 'group', 'aria-label': t('CI tools', 'CI-værktøjer') },
      symBtn, sep(), ...tools, finish, sep(),
      h('label.td-size', { title: t('Mark size', 'Mærkestørrelse') }, h('span.td-size-ic', { html: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="7" cy="15" r="3"/><circle cx="16" cy="11" r="6"/></svg>' }), size),
      sep(), legend, plan, rm, h('i.td-grow'), sep(),
      mk({ ic: 'x', tip: t('Leave CI mode', 'Forlad CI-tilstand'), fn: () => C().setCI(false) }), file);
    const ciWrap = h('.td-ci-wrap', { hidden: true }, ciRow);

    const hint = h('.td-hint', { hidden: true, role: 'status' });
    const bg = h('.td-bg'); // the pill's background, its own layer so it can grow upward behind the lifting main row
    const dock = h('#tooldock', { role: 'toolbar', 'aria-label': t('Tools', 'Værktøjer') }, bg, hint, main, ciWrap);
    { const v = dock.querySelector('#td-scale-val'); v.addEventListener('contextmenu', (e) => { e.preventDefault(); scaleMenu(v); }); }

    /* CI row in/out. The CI row lives underneath the main row: switching CI on, the main row lifts up (and the dock's background grows
       up with it), uncovering the CI row where the main row was; switching off, the main row comes back down over it. Same width both
       ways (the CI row takes the main row's width), so only the height changes. */
    let ciShown = false;
    const setCI = (on) => {
      if (on === ciShown) return; ciShown = on;
      if (dock._fold) dock._fold.forEach((a) => a.cancel());
      const h0 = dock.offsetHeight;
      ciWrap.hidden = false;
      const lift = ciWrap.offsetHeight + parseFloat(getComputedStyle(ciWrap).marginTop || 0);
      if (!HP.motion() || !h0) { ciWrap.hidden = !on; return; }
      dock.classList.add('folding');
      const opt = { duration: on ? 260 : 220, easing: on ? HP.EASE : 'cubic-bezier(.4, 0, .2, 1)' };
      const from = on ? lift : 0, to = on ? 0 : lift;
      const anims = (dock._fold = [
        main.animate([{ transform: `translateY(${from}px)` }, { transform: `translateY(${to}px)` }], Object.assign({ fill: 'forwards' }, opt)),
        bg.animate([{ top: from + 'px' }, { top: to + 'px' }], Object.assign({ fill: 'forwards' }, opt))]);
      anims[0].onfinish = () => { dock._fold = null; dock.classList.remove('folding'); anims.forEach((a) => a.cancel()); ciWrap.hidden = !ciShown; };
    };

    const HINTS = {
      zone: ['Drag a rectangle around the room', 'Træk et rektangel rundt om rummet'],
      run: ['Click along the cable route · double-click or Enter to finish · Esc to stop', 'Klik langs kabelvejen · dobbeltklik eller Enter afslutter · Esc stopper'],
      scale: ['Click the two ends of a wall or door you know the length of', 'Klik på de to ender af en væg eller dør, du kender længden på'],
      text: ['Drag out the text box · a click gives a standard one · Esc to stop', 'Træk tekstboksen ud · et klik giver en standardboks · Esc stopper'] };
    const refresh = () => {
      const q = (id) => main.querySelector('#' + id), d = store.doc, st = C().stamp(), tl = C().tool();
      q('td-products').classList.toggle('on', Pn.sidebarOpen());
      q('td-select').classList.toggle('on', selecting());
      q('td-text').classList.toggle('on', !!tl && tl.type === 'text');
      q('td-ci').classList.toggle('on', !!d.ci);
      q('td-prices').classList.toggle('on', C().hasPrices());
      q('td-panel').classList.toggle('on', document.body.classList.contains('rp-on'));
      q('td-undo').disabled = !store.canUndo();
      q('td-redo').disabled = !store.canRedo();
      q('td-connect').disabled = d.items.filter((i) => i.kind === 'product' && !i.hid).length < 2;
      q('td-centre').disabled = !d.items.length;
      // off centre: a dot on Centre (2026-12-04); with Auto-centre on, the dock shows that instead
      const auto = HP.prefs.get('autoCenter') === true, off = !!d.items.length && !d.ci && !C().isCentred();
      q('td-autocentre').classList.toggle('on', auto); q('td-autocentre').setAttribute('aria-pressed', String(auto));
      q('td-centre').classList.toggle('off-centre', off && !auto);
      q('td-centre').title = (off && !auto ? t('Not centred: click to centre the system on the page', 'Ikke centreret: klik for at centrere systemet på siden') : t('Centre the system on the page', 'Centrér systemet på siden')) + ' · Shift+2';
      scaleTxt.textContent = Math.round((d.cardScale || 1) * 100) + '%';
      { const b = Pn.scaleBounds(), dn = dock.querySelector('#td-scale-dn'), up = dock.querySelector('#td-scale-up'); if (dn) dn.disabled = b.min; if (up) up.disabled = b.max; }
      const miss = (HP.complete && HP.complete.missing && HP.complete.missing()) || 0, bdg = q('td-related').querySelector('.td-badge');
      if (bdg) { bdg.textContent = miss || ''; bdg.hidden = !miss; }
      // CI row
      setCI(!!d.ci);
      tools.forEach((b) => b.classList.toggle('on', !!tl && tl.type === b.dataset.tool));
      const symOn = !!st && st.key[0] === '@' && GEN.includes(st.key.slice(1)); if (symOn) lastSym = st.key.slice(1);
      symBtn.classList.toggle('on', symOn); if (symFace.dataset.g !== lastSym) { symFace.dataset.g = lastSym; symFace.innerHTML = C().markHtml('@' + lastSym); }
      symBtn.title = t('Symbols: place a placeholder mark', 'Symboler: placér et pladsholder-mærke') + ' · ' + symName(lastSym);
      tools[2].querySelector('.td-lbl').textContent = t('Scale', 'Målestok') + (d.sc ? ' ✓' : '');
      tools[2].title = d.sc ? t('Scale is set. Click to set it again.', 'Målestokken er sat. Klik for at sætte den igen.') : t('Tell HiFi Planner the real size of the plan', 'Fortæl HiFi Planner planens rigtige størrelse');
      finish.hidden = !(tl && tl.type === 'run' && tl.pts.length > 1);
      size.value = d.ms || 34; rm.hidden = !C().hasPlan(); legend.classList.toggle('on', C().hasLegend());
      plan.title = C().hasPlan() ? t('Replace floor plan', 'Udskift plantegning') : t('Add a floor plan (image or PDF)', 'Tilføj en plantegning (billede eller PDF)');
      // the hint pill above the dock: what a click does right now
      const msg = tl && HINTS[tl.type] ? t(HINTS[tl.type][0], HINTS[tl.type][1])
        : st ? t('Placing ', 'Placerer ') + C().markTitle(st.key) + t(' · click on the plan · Esc to stop', ' · klik på planen · Esc stopper')
        : d.ci ? t('Click a product or a symbol, then click on the plan', 'Klik på et produkt eller et symbol, og klik så på planen') : '';
      hint.textContent = msg; hint.title = msg; hint.hidden = !msg; hint.classList.toggle('active', !!(tl || st));
    };
    ['doc', 'sel', 'stamp', 'prices', 'layers', 'sidebar', 'prefs'].forEach((ev) => HP.on(ev, refresh));
    setTimeout(refresh);
    return dock;
  }

  Pn.build = (root) => {
    const main = h('#main');
    // the project tabs sit under the drawing, like the sheet tabs in Excel (2026-11-30; first above it)
    root.append(buildTopbar(), h('#body', null, buildSidebar(), h('#workcol', null, main, buildTabs())));
    const sbState = () => document.body.classList.toggle('sb-collapsed', HP.prefs.get('sidebar') === false); // the seller's last open/closed
    sbState(); HP.on('seller', () => { sbState(); HP.emit('sidebar'); });
    HP.canvas.init(main);
    main.append(buildToolDock()); // the floating tool pill at the bottom of the canvas
    // the right panel: open unless closed last time (on small screens it floats over the canvas and starts closed)
    setTimeout(() => Pn.rpanel(LS.get('rpanel', LS.get('layersShown', true)) && !matchMedia('(max-width: 1100px)').matches));
  };

  /* ---------- the right panel (2026-11-28, an experiment) ----------
     A panel docked on the right of the canvas, always there, so everything that matters is in view without the price-list card:
       1. Oversigt: everything on the canvas (the list that used to float over it),
       2. Priser: the price list and the price editor in one (click a line for its unit price and discount, the extra discount
          under the lines; ↗ opens the full Prisjusteringer dialog),
       3. the total and Send til kunden, which lives here while the panel is open (the top bar's button is hidden then).
     Each section folds up from its header. Alt+1 and the top bar's panel button show or hide it; below 1100 px it floats over the
     canvas. The price-list card on the canvas still exists for the printout. */
  let rpEl = null, rpPrices = null, rpTotal = null, rpSum = null;
  const folds = () => LS.get('rpFold', {});
  Pn.rpFold = (k) => { const f = folds(); f[k] = !f[k]; LS.set('rpFold', f); foldAnim(applyFolds); if (k === 'ov') drawLayers(); };
  /* Folding a section slides it shut or open (2026-11-30): both sections are held at their old heights, then eased to the new ones;
     meanwhile the folded list stays drawn (clipped), so its content goes with the edge instead of vanishing first. */
  function foldAnim(change) {
    if (!rpEl || rpEl.hidden || !HP.motion()) return change();
    const secs = [...rpEl.querySelectorAll('.rp-sec')]; secs.forEach((s) => s.getAnimations().forEach((a) => a.cancel()));
    const from = secs.map((s) => s.offsetHeight); change(); const to = secs.map((s) => s.offsetHeight);
    rpEl.classList.add('rp-anim');
    let left = secs.length;
    secs.forEach((s, i) => {
      s.style.flex = '0 0 ' + to[i] + 'px';
      const a = s.animate([{ flexBasis: from[i] + 'px' }, { flexBasis: to[i] + 'px' }], { duration: 200, easing: HP.EASE });
      a.onfinish = a.oncancel = () => { s.style.flex = ''; if (!--left) rpEl.classList.remove('rp-anim'); };
    });
  }
  const applyFolds = () => { const f = folds(); rpEl.classList.toggle('fold-ov', !!f.ov); rpEl.classList.toggle('fold-pr', !!f.pr); };
  function buildRPanel() {
    if (!layersEl) buildLayers();
    layersEl.hidden = false; layersEl.classList.add('docked');
    const ppEl = h('.rp-pp');
    rpSum = h('span.rp-sum');
    const prHead = h('.rp-head.rp-tog', foldHead('pr'), icon('tag', 15), h('b', null, t('Prices', 'Priser')), rpSum, h('.spacer'),
      h('button.icon-btn.sm', { title: t('Open the full price adjustments', 'Åbn de fulde prisjusteringer'), onclick: () => Pn.projectPrices() }, icon('maximize', 13)),
      h('span.rp-chev.rp-fold', null, icon('down', 12)));
    rpTotal = h('b.rp-total');
    rpEl = h('aside#rpanel', { hidden: true },
      h('section.rp-sec.rp-ov', null, layersEl),
      h('section.rp-sec.rp-pr', null, prHead, ppEl),
      h('.rp-foot', null, h('.rp-totrow', null, h('span', null, t('Total', 'Total')), rpTotal),
        h('button.btn.primary.rp-send', { onclick: () => HP.cover.dialog(), title: t('Print / PDF or the customer\'s link (Ctrl+P)', 'Print / PDF eller kundens link (Ctrl+P)') }, icon('send', 15), t('Send to the customer', 'Send til kunden'))));
    document.getElementById('body').append(rpEl);
    rpPrices = Pn.projectPrices(null, { into: ppEl });
    applyFolds();
    const redraw = () => { if (!rpEl || rpEl.hidden) return; rpPrices.draw(); const R = C().priceRows(), st = Pn.priceState(); rpTotal.textContent = HP.money(R.total); rpSum.textContent = st && st.active ? st.text : ''; };
    HP.on('doc', redraw); HP.on('catalog', redraw); HP.on('prices', redraw); HP.on('loaded', redraw);
    Pn.rpRedraw = redraw;
  }
  Pn.rpanel = (on) => {
    if (!rpEl) buildRPanel();
    const show = on == null ? !!(rpEl.hidden || rpEl._closing) : !!on;
    /* 2026-11-30: it slides in from the right and out again: docked, the canvas narrows or widens along with it (its right margin
       is eased); floating on a narrow screen, it slides over the canvas */
    if (rpEl._slide) { rpEl._slide.cancel(); rpEl._slide = null; }
    rpEl._closing = false;
    if (!show && !rpEl.hidden && HP.motion()) {
      rpEl._closing = true; LS.set('rpanel', false); document.body.classList.remove('rp-on'); HP.emit('layers');
      const w = rpEl.offsetWidth, float = getComputedStyle(rpEl).position === 'absolute';
      const a = (rpEl._slide = rpEl.animate(float ? [{ transform: 'none' }, { transform: 'translateX(100%)' }] : [{ marginRight: '0px' }, { marginRight: -w + 'px' }], { duration: 170, easing: 'ease-in', fill: 'forwards' }));
      a.onfinish = () => { rpEl._slide = null; rpEl._closing = false; rpEl.hidden = true; a.cancel(); HP.emit('layers'); };
      return;
    }
    const was = rpEl.hidden;
    rpEl.hidden = !show;
    if (was && show && HP.motion() && rpEl._ready) {
      const w = rpEl.offsetWidth, float = getComputedStyle(rpEl).position === 'absolute';
      rpEl._slide = rpEl.animate(float ? [{ transform: 'translateX(100%)' }, { transform: 'none' }] : [{ marginRight: -w + 'px' }, { marginRight: '0px' }], { duration: 200, easing: HP.EASE });
      rpEl._slide.onfinish = () => { rpEl._slide = null; };
    }
    LS.set('rpanel', !rpEl.hidden);
    document.body.classList.toggle('rp-on', !rpEl.hidden);
    if (!rpEl.hidden) { drawLayers(); Pn.rpRedraw(); }
    rpEl._ready = true;
    HP.emit('layers');
  };
  // a price line: open it in the panel (unfolding the prices), or in the dialog when the panel is closed
  Pn.priceLine = (key) => {
    if (!rpEl || rpEl.hidden || rpEl._closing) return Pn.projectPrices(key);
    const f = folds(); if (f.pr) { f.pr = false; LS.set('rpFold', f); foldAnim(applyFolds); }
    rpPrices.focus(key);
  };

  /* ---------- cable picker ---------- */
  /* cable for a cable run on a floor plan: only cable sold by the metre */
  Pn.runCablePicker = (runId) => {
    const it = store.item(runId); if (!it) return;
    const q = h('input', { type: 'search', placeholder: t('Search cables…', 'Søg kabler…'), oninput: draw, autofocus: true });
    const list = h('.plist.tall');
    const perMetre = (p) => (p.cable || []).includes('speaker') && ((p.fx || {}).perMetre || /(^|[^0-9.,])1 ?m$|slip/i.test(p.name.trim())); // the website says so, or a speaker cable named "… - 1m" or SLiP installation cable
    function draw() {
      const words = q.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
      list.textContent = '';
      const rows = cat.cables().filter((p) => !p.gone && perMetre(p) && words.every((w) => p._hay.includes(w))).sort((a, b) => a.price - b.price);
      if (it.cable) { const none = h('button.link.pad', { onclick: () => { C().setRunCable(runId, null); close(); } }, t('No cable (length only)', 'Intet kabel (kun længde)')); list.append(none); }
      rows.forEach((p) => { const r = productRow(p, h('span.tagline', null, t('per metre', 'pr. meter'))); if (it.cable === p.id) r.classList.add('on'); r.onclick = () => { C().setRunCable(runId, p.id); close(); }; list.append(r); });
      if (!rows.length) list.append(h('.empty', null, t('No cable sold by the metre found.', 'Ingen kabler i metermål fundet.')));
    }
    const close = HP.modal({ title: t('Cable for this run', 'Kabel til dette træk'), size: 'md', flush: true,
      body: [h('.conn-head', null, h('span.muted', null, t('Speaker cable sold by the metre. The length is rounded up to whole metres per cable type; the next run you draw gets the same cable.', 'Højtalerkabel i metermål. Længden rundes op til hele meter pr. kabeltype; det næste træk, du tegner, får samme kabel.'))),
        h('.searchbox.pad', null, icon('search', 15), q), list] });
    draw();
  };

  /* a plug as a chip: [RCA ×2 | M] — M (a plug) solid, F (a socket) outlined; connectors without a gender just their name */
  Pn.plugChip = (x) => {
    if (!x) return null;
    if (!P.AUDIO.has(x.conn)) return h('span.pchip', null, h('span.pc-c', null, P.CONNECTORS[x.conn] || x.conn));
    return h('span.pchip', { title: P.plugText(x) + ' — ' + (x.g === 'm' ? t('male (plug)', 'han (stik)') : t('female (socket)', 'hun (bøsning)')) },
      h('span.pc-c', null, P.plugCore(x)), h('span.pc-g.' + x.g, null, x.g.toUpperCase()));
  };
  Pn.cablePicker = (connId) => {
    const c = store.doc.conns.find((x) => x.id === connId); if (!c) return;
    const info = C().connInfo(c), a = info.a || { label: '?', conn: 'other' }, b = info.b || { label: '?', conn: 'other' };
    const q = h('input', { type: 'search', placeholder: t('Search cables…', 'Søg kabler…'), oninput: draw, autofocus: true });
    const list = h('.plist.tall');
    let showAll = false;
    // the chosen cable, with its length: lv = the website length (a cable without its own card for that length), m = metres for
    // cable sold by the metre. The last length used is remembered and pre-selected next time.
    /* Several wires selected (2026-12-01): the chosen cable (and length) goes on every selected connection it fits (both plugs, and
       digital/analogue); the others keep what they had, and a toast says how many. No cable: taken off all of them. */
    const others = [...store.selConns].filter((id) => id !== c.id).map((id) => store.doc.conns.find((x) => x.id === id)).filter(Boolean);
    const put = (k, id, o) => { k.cable = id; delete k.lv; delete k.m; if (o && o.lv) k.lv = o.lv; if (o && o.m) k.m = o.m; };
    const pick = (id, o) => { put(c, id, o); if (o && o.len) LS.set('cableLen', o.len);
      if (id && ad) c.ad = ad.id; else delete c.ad;
      let done = 0;
      others.forEach((k) => {
        const ki = C().connInfo(k), cp = id && cat.get(id);
        if (!id) { put(k, null); delete k.ad; done++; return; }
        if (cp && ki.a && ki.b && P.cableFit(cp, ki.a, ki.b) === 2 && !P.plugIssues(cp, ki.a, ki.b).some((x) => x.code === 'dom')) { put(k, id, o); delete k.ad; done++; }
      });
      store.commit(); close();
      if (others.length) HP.toast((id ? t('Cable put on {n} of {m} connections', 'Kablet er sat på {n} af {m} forbindelser') : t('Cable taken off {n} connections', 'Kablet er fjernet fra {n} forbindelser')).replace('{n}', done + 1).replace('{m}', others.length + 1)
        + (id && done < others.length ? ' · ' + t('it does not fit the others', 'det passer ikke til resten') : ''), { kind: id && done < others.length ? 'warn' : 'ok' });
    };
    // an adapter in the chain (a Y-splitter, an extender): offered when one fits the in port; the cables are then matched to the
    // adapter's socket instead of the port. E.g. SUB OUT → sub cable → Y-Split 1F/2M → the subwoofer's LINE IN L and R.
    // only adapters that some cable can reach cleanly from the out port (a DIN socket is no use after an RCA output)
    const plainCables = cat.cables().filter((p) => !p.gone && !P.isAdapter(p));
    const reachable = (ad) => { const x = P.adapterTarget(ad, b); return plainCables.some((p) => P.cableFit(p, a, x) === 2 && !P.plugIssues(p, a, x).length); };
    const adapters = cat.cables().filter((p) => !p.gone && P.isAdapter(p) && P.adapterFit(p, a, b) && reachable(p)).sort((x, y) => (x.price || 0) - (y.price || 0));
    let ad = c.ad ? adapters.find((p) => p.id === c.ad) || null : null;
    const target = () => (ad ? P.adapterTarget(ad, b) : b);
    const adSel = adapters.length ? h('select.adsel', { onchange: (e) => { ad = adapters.find((p) => p.id === e.target.value) || null; sel = null; useBtn.disabled = true; summary.textContent = t('Choose a cable and a length', 'Vælg et kabel og en længde'); summary.classList.add('muted'); draw(); } },
      h('option', { value: '' }, t('No adapter', 'Intet adapter')), adapters.map((p) => h('option', { value: p.id, selected: ad && ad.id === p.id }, p.brand + ' ' + p.name + ' · ' + HP.money(HP.priceOf(p).price)))) : null;
    // a click only selects: sel = { key, id, o, name, price }. The summary in the footer shows it, and "Use cable" (or Enter,
    // or a double-click) commits it, so a length can be compared with the others before it goes on the connection.
    let sel = null;
    const summary = h('span.selsum.muted', null, t('Choose a cable and a length', 'Vælg et kabel og en længde'));
    const useBtn = h('button.btn.primary', { disabled: true, onclick: () => commit() }, t('Use cable', 'Brug kabel'));
    const commit = () => { if (sel) pick(sel.id, sel.o); };
    const select = (s) => {
      sel = s;
      list.querySelectorAll('.cablegroup').forEach((g) => { const on = g.dataset.key === s.group; g.classList.toggle('picked', on); g.querySelectorAll('button.len').forEach((b) => b.classList.toggle('on', on && b.dataset.k === s.key)); });
      summary.textContent = ''; summary.classList.remove('muted');
      summary.append(h('b', null, s.name), ad ? ' + ' + ad.name : '', ' · ' + HP.money(s.price + (ad ? HP.priceOf(ad).price : 0)));
      useBtn.disabled = false;
    };
    const isPerMetre = (p) => (p.cable || []).includes('speaker') && ((p.fx || {}).perMetre || /(^|[^0-9.,])1 ?m$|slip/i.test(p.name.trim()));
    const lenIn = (s) => { const m = /(\d+(?:[.,]\d+)?)\s?m$/i.exec(String(s || '').trim()); return m ? parseFloat(m[1].replace(',', '.')) : 0; };
    const fmtM = (m) => String(m).replace('.', ',') + ' m';
    // one row per cable: the cards of one website cable (one per length) and its website lengths together
    const groupsOf = (cables) => {
      const g = new Map();
      cables.forEach((p) => { const k = p.site ? 'S' + String(p.site).toUpperCase() : 'I' + p.id; (g.get(k) || g.set(k, []).get(k)).push(p); });
      return [...g.values()].map((members) => {
        const rep = members.find((p) => !p.web && p.id === c.cable) || members.find((p) => !p.web) || members[0];
        if (isPerMetre(rep)) return { rep, members, metre: true, min: rep.price || 0 };
        const lens = (members.find((p) => p.lens) || {}).lens || [];
        let opts = lens.map((l) => ({ m: l.m, label: l.label, price: l.price, id: l.id || rep.id, lv: l.id ? null : l.sku }));
        members.forEach((p) => { const m = lenIn(p.name); if ((m || !opts.length) && !opts.some((o) => o.id === p.id && !o.lv) && !(m && opts.some((o) => o.m === m))) opts.push({ m, label: m ? fmtM(m) : '', price: p.price || 0, id: p.id, lv: null }); });
        opts = opts.sort((x, y) => x.m - y.m || x.price - y.price);
        return { rep, members, opts, min: Math.min(...opts.map((o) => o.price || Infinity)) };
      });
    };
    function groupRow(G) {
      const rep = G.rep, e = P.cableEnds(rep) || [], mine = G.members.some((p) => p.id === c.cable), gk = String(rep.site || rep.id);
      const pl = P.cablePlugs(rep);
      const r = productRow(rep, h('span.tagline', null, pl ? [Pn.plugChip(pl[0]), h('span.pc-arrow', null, '↔'), Pn.plugChip(pl[1])] : e.length ? (P.CONNECTORS[e[0]] || e[0]) + ' ↔ ' + (P.CONNECTORS[e[1]] || e[1]) : ''));
      const base = C().stripLen(rep.name) || rep.name;
      const nm = r.querySelector('.pname'); if (nm) nm.textContent = base;
      const pr = r.querySelector('.pprice'); if (pr) pr.replaceChildren(...[!G.metre && G.opts.length > 1 ? h('small', null, t('from ', 'fra ')) : null, HP.money(G.metre ? rep.price : G.min), G.metre ? h('small', null, ' / m') : null].filter(Boolean));
      if (mine) r.classList.add('on');
      const box = h('.lens');
      let choose;
      if (G.metre) {
        const last = +LS.get('cableLen', 0);
        const mm = { m: Math.max(1, Math.round(mine && c.m ? c.m : last || 2)) }; // whole metres, as cable is cut in the shop
        choose = () => { const m = mm.m; select({ group: gk, key: 'm', id: rep.id, o: { m, len: m }, name: base + ' ' + fmtM(m), price: Math.ceil(m) * rep.price }); };
        const tot = h('span.muted', null, '= ' + HP.money(mm.m * rep.price));
        const stepper = C().metreStepper(mm, (m, enter) => { tot.textContent = '= ' + HP.money(m * rep.price); choose(); if (enter) commit(); });
        box.append(h('span.lab', null, t('Metres', 'Meter')), stepper, tot);
      } else {
        const last = +LS.get('cableLen', 0);
        const cur = mine ? G.opts.find((o) => o.id === c.cable && (o.lv || null) === (c.lv || null)) : null;
        const pre = cur || (last && G.opts.find((o) => o.m >= last)) || G.opts.find((o) => o.m >= 1) || G.opts[0];
        const pickOpt = (o, i) => select({ group: gk, key: String(i), id: o.id, o: { lv: o.lv, len: o.m }, name: base + (o.label ? ' ' + o.label : ''), price: o.price || 0 });
        if (G.opts.length > 1 || (G.opts[0] && G.opts[0].m)) G.opts.forEach((o, i) => box.append(h('button.len', { data: { k: String(i) }, title: HP.money(o.price),
          onclick: (ev) => { ev.stopPropagation(); pickOpt(o, i); }, ondblclick: (ev) => { ev.stopPropagation(); pickOpt(o, i); commit(); } },
          h('b', null, o.label || '—'), h('span', null, HP.money(o.price)))));
        // the row itself selects the length that is on the connection now, else the last length used, else the first of 1 m or more
        choose = () => { if (sel && sel.group === gk) return; const i = G.opts.indexOf(pre); pickOpt(pre, i); };
        if (mine) setTimeout(() => { if (!sel) choose(); });
      }
      r.onclick = () => choose();
      r.ondblclick = () => { choose(); commit(); };
      const warn = G.issues && G.issues.length ? h('.plugwarn', null, icon('warn', 12), G.issues.map((x) => t(x.en, x.da)).join(' · ')) : null;
      return h('.cablegroup' + (warn ? '.issues' : ''), { data: { key: gk } }, r, warn, box.childNodes.length ? box : null);
    }
    function draw() {
      const words = q.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
      const hits = cat.cables().filter((p) => (cat.findable(p, words) || p.id === c.cable) && words.every((w) => p._hay.includes(w) || (p.cable || []).some((x) => x.includes(w))));
      const tb = target(); // the in port, or the adapter's socket
      const all = groupsOf(hits.filter((p) => !P.isAdapter(p) || !ad)).map((G) => { const fit = P.cableFit(G.rep, a, tb); return Object.assign(G, { fit, issues: fit ? P.plugIssues(G.rep, a, tb) : [] }); }); // by the cable's two ends, then its plugs
      list.textContent = '';
      const sec = (title, items) => { if (!items.length) return; list.append(h('.sec', null, title + ' (' + items.length + ')'));
        items.sort((x, y) => (x.issues.length - y.issues.length) || x.min - y.min).forEach((G) => list.append(groupRow(G))); }; // plugs that fit first
      const good = all.filter((x) => x.fit === 2), maybe = all.filter((x) => x.fit === 1), other = all.filter((x) => x.fit === 0);
      sec(t('Matching cables', 'Passende kabler'), good); sec(t('May fit', 'Passer muligvis'), maybe);
      if (showAll || words.length || !(good.length + maybe.length)) sec(t('Other cables', 'Andre kabler'), other);
      else if (other.length) list.append(h('button.link.pad', { onclick: () => { showAll = true; draw(); } }, t('Show ' + other.length + ' other cables', 'Vis ' + other.length + ' andre kabler')));
      if (!all.length) list.append(h('.empty', null, t('No cables found.', 'Ingen kabler fundet.')));
      if (sel) select(sel);
    }
    const close = HP.modal({ title: t('Cable for this connection', 'Kabel til denne forbindelse'), size: 'md', flush: true,
      body: [h('.conn-head', null, h('span.pill.c-' + P.colorOf(a), null, a.label), h('span.arrow', null, '→'), h('span.pill.c-' + P.colorOf(b), null, b.label),
        h('span.muted', null, P.plug(a, 'out') || P.plug(b, 'in') ? [Pn.plugChip(P.plug(a, 'out') || { conn: P.conn(a.conn, a) }), h('span.pc-arrow', null, '→'), Pn.plugChip(P.plug(b, 'in') || { conn: P.conn(b.conn, b) })]
          : P.CONNECTORS[P.conn(a.conn, a)] + (P.conn(a.conn, a) !== P.conn(b.conn, b) ? ' → ' + P.CONNECTORS[P.conn(b.conn, b)] : '')),
        // digital or analogue (2026-12-01): which kind of cable the connection takes, or why it cannot work
        (() => { const cd = P.connDom(a, b); return !info.clash && cd ? h('span.dom-tag.d-' + cd, { title: cd === 'd' ? t('This connection takes a digital cable', 'Forbindelsen skal have et digitalt kabel') : t('This connection takes an analogue cable', 'Forbindelsen skal have et analogt kabel') }, t(P.DOM_LABEL[cd].en, P.DOM_LABEL[cd].da)) : null; })(),
        info.clash ? h('.warnline', null, icon('warn', 14), t(info.plugs[0].en, info.plugs[0].da) + '.')
          : info.warn && h('.warnline', null, icon('warn', 14), t('These connector types do not normally fit together.', 'Disse stiktyper passer normalt ikke sammen.')),
        others.length ? h('.multiline', null, icon('cable', 14), t('{n} connections are selected: the cable goes on all of them it fits.', '{n} forbindelser er markeret: kablet sættes på alle dem, det passer til.').replace('{n}', others.length + 1)) : null,
        adSel && h('label.adline', null, h('span.muted', null, t('With adapter', 'Med adapter')), adSel, h('small.muted', null, t('e.g. a Y-splitter to feed both inputs', 'fx et Y-stik til begge indgange')))),
        h('.searchbox.pad', null, icon('search', 15), q), list],
      foot: [h('button.btn.danger', { onclick: () => { store.selConn = c.id; C().deleteSelection(); close(); } }, icon('trash', 14), t('Delete connection', 'Slet forbindelse')), h('.spacer'),
        (c.cable || c.ad) && h('button.btn', { onclick: () => { ad = null; pick(null); } }, t('Remove cable', 'Fjern kabel')), h('button.btn', { onclick: () => close() }, t('Cancel', 'Annuller')), useBtn] });
    // the choice is shown in a bar above the buttons
    useBtn.closest('.modal-foot').before(h('.selbar', null, summary));
    q.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && sel) commit(); });
    draw();
  };

  /* ---------- replace picker ---------- */
  Pn.replacePicker = (itemId) => {
    const it = store.item(itemId), old = HP.ioOf(cat.get(it.pid || it.k), it) || { cats: [], in: [], out: [], name: '?' };
    const used = { in: [], out: [] };
    store.doc.conns.forEach((c) => { if (c.a.item === itemId) used.out.push(c.a.key); if (c.b.item === itemId) used.in.push(c.b.key); });
    const total = used.in.length + used.out.length;
    const q = h('input', { type: 'search', placeholder: t('Search products…', 'Søg produkter…'), oninput: draw, autofocus: true });
    // a cable is replaced by another cable (the same plugs at both ends when ticked), anything else by a product (the same category)
    const isCable = !!old.cable, plugs = (p) => (p.ends || []).map((e) => P.conn(e)).sort().join('|'), oldG = isCable ? cat.cableGroup(old) : null, oldFam = oldG ? oldG.members : [];
    const same = h('input', { type: 'checkbox', checked: isCable ? (old.ends || []).length > 0 : (old.cats || []).length > 0, onchange: draw });
    const list = h('.plist.tall');
    function draw() {
      const words = q.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
      list.textContent = '';
      const sameAs = (p) => isCable ? plugs(p) === plugs(old) : (p.cats || []).some((x) => (old.cats || []).includes(x));
      let rows = (isCable ? cat.list.filter((p) => p.cable && !p.gone && !oldFam.includes(p)) : cat.products().filter((p) => cat.findable(p, words))).filter((p) => p.id !== old.id && words.every((w) => cat.matchWord(p, w)) && (!same.checked || sameAs(p))).map((p) => {
        const pv = C().pvOf(p), kept = total ? used.out.filter((k) => P.mapPorts(old.out || [], pv.out || [], used.out)[k]).length + used.in.filter((k) => P.mapPorts(old.in || [], pv.in || [], used.in)[k]).length : 0;
        return { p, kept };
      }).sort((x, y) => y.kept - x.kept);
      if (isCable) { // one row per cable, at the card's length when that cable has it
        const seen = new Set(), cur = cat.cableOpt(cat.cableGroup(old), old.id, it.len), len = cur ? cur.m : cat.lenOf(old);
        rows = rows.filter(({ p }) => { const G = cat.cableGroup(p), k = G ? G.key : p.id; if (seen.has(k)) return false; seen.add(k); return true; })
          .map((x) => { const G = cat.hasLengths(x.p) && cat.cableGroup(x.p); if (!G) return x; if (G.metre) return Object.assign({}, x, { p: G.rep, grp: G });
            const o = G.opts.find((y) => y.m === len) || cat.pickOpt(G); return Object.assign({}, x, { p: cat.get(o.id), grp: G, opt: o }); });
      }
      rows.slice(0, 200).forEach(({ p, kept, grp, opt }) => { const r = productRow(p, total ? h('span.keep' + (kept === total ? '.all' : kept ? '' : '.none'), null, kept + '/' + total) : null, null, grp, opt);
        r.onclick = () => { close(); C().replaceItem(itemId, p.id); const n = store.item(itemId); if (n && grp) { if (opt && opt.lv) n.len = opt.lv; else delete n.len; if (grp.metre) n.m = n.m || it.m || 3; else delete n.m; store.commit(); } }; list.append(r); });
      if (!rows.length) list.append(h('.empty', null, t('No products match.', 'Ingen produkter matcher.')));
    }
    const close = HP.modal({ title: t('Replace ', 'Udskift ') + old.name, size: 'md', flush: true,
      body: [h('.conn-head', null, h('span.muted', null, total ? t('Connections are carried over by matching port names. The badge shows how many of the ' + total + ' survive.', 'Forbindelser føres med via matchende portnavne. Mærket viser, hvor mange af de ' + total + ' der bevares.') : t('This card has no connections yet.', 'Dette kort har ingen forbindelser endnu.'))),
        h('.searchbox.pad', null, icon('search', 15), q, h('label.check', null, same, isCable ? t('Same plugs', 'Samme stik') : t('Same category', 'Samme kategori'))), list] });
    draw();
  };

  /* ---------- projects ---------- */
  const download = (name, text, type) => { const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: type || 'application/json' })), download: name }); document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); };
  HP.download = download;
  /* ---------- projects: Gem (Ctrl+S), Gem som… (Ctrl+Shift+S), Åbn… (Ctrl+O), Seneste ----------
     Projects live in this browser (LS 'projects'). A proposal opened from or saved as a project remembers it (doc.prj), so Gem
     saves over it without asking; until then Gem asks for a name, like Gem som. The work is autosaved all the time anyway;
     a project is a named copy to come back to. The top bar shows a dot while the open project has changes not saved in it. */
  /* Projects belong to a shop (2026-11-26): each saved project has the shop it was saved in (shop) and the seller who saved it last
     (by, the name only). Åbn, Seneste and the shop name in the top bar list the signed-in shop's projects; projects from other
     shops on this PC are one click away. Projects from before have no shop: they are given the shop signed in when first listed. */
  const projAll = () => {
    const ps = LS.get('projects', []), shop = HP.shop();
    if (shop && ps.some((p) => !p.shop)) { ps.forEach((p) => { if (!p.shop) p.shop = shop; }); LS.set('projects', ps); }
    return ps;
  };
  const projShop = () => projAll().filter((p) => !HP.shop() || p.shop === HP.shop());
  /* Folders (2026-11-28): a shop's projects can be sorted into folders, and folders into folders (CI aktive, Tilbud …), as on a PC.
     LS folders: [{ id, name, shop, parent }] (parent: the folder it lies in; none: the shop's top level). A project's folder is
     p.folder; a folder that no longer exists counts as the top level. Names are unique within a folder, not within the shop. */
  const dirsAll = () => LS.get('folders', []);
  const dirParent = (d, D) => (d.parent && (D || dirsAll()).some((x) => x.id === d.parent) ? d.parent : null);
  const dirOf = (p, D) => (p && p.folder && (D || dirsAll()).some((x) => x.id === p.folder) ? p.folder : null);
  const projOf = (id) => id && projAll().find((x) => x.id === id);
  const hasPlanSrc = () => store.doc.items.some((i) => i.kind === 'plan') && store.planSrc;
  let savedJSON = null, savedFor, savedAt = 0; // the open project as last saved (and when), to tell whether there are changes
  const syncSaved = () => { const p = projOf(store.doc.prj); if (store.doc.prj && !p) delete store.doc.prj; savedFor = store.doc.prj; savedJSON = p ? JSON.stringify(Object.assign({}, p.doc, { prj: p.id })) : null; savedAt = p ? p.date : 0; };
  // worked out again whenever the drawing belongs to another project than last time (after Undo past opening one, or a reload)
  const fresh = () => { if (store.doc.prj !== savedFor) syncSaved(); };
  // work that is not saved: a project's changes since its last save, or a drawing that was never saved as a project (2026-11-30)
  const hasWork = (d) => !!(d && d.items && d.items.length);
  Pn.unsaved = () => { fresh(); return store.doc.prj ? !!(savedJSON && JSON.stringify(store.doc) !== savedJSON) : hasWork(store.doc); };
  Pn.neverSaved = () => { fresh(); return !store.doc.prj && hasWork(store.doc); };
  Pn.savedAt = () => { fresh(); return store.doc.prj ? savedAt : 0; };
  /* Before the shown drawing is closed or replaced (closing its tab, Åbn into this tab, a version, Ryd lærredet, Skift butik) while
     it holds work that is not saved: Gem / Gem ikke / Annuller, as in desktop programs. That is a project with changes since its
     last save, and also a drawing that was never saved as a project, named or not (2026-11-30: before, only the first was asked).
     Gem on a drawing without a project opens the Gem tilbud window; the drawing is closed only once it is saved there. */
  Pn.guard = (fn) => {
    if (!Pn.unsaved() || Pn.viewingVersion()) return fn(); // an older version only looked at (not changed) is nothing to save
    const fresh0 = Pn.neverSaved(), name = store.doc.name || (projOf(store.doc.prj) || {}).name || '';
    const body = versionView && versionView.prj === store.doc.prj
      ? t('You have changed an older version of "{}". Save it as the current version?', 'Du har ændret en ældre version af "{}". Gem den som den aktuelle version?') // saving makes it the current one
      : fresh0 ? (name ? t('"{}" has not been saved as a project. Save it before it is closed?', '"{}" er ikke gemt som et projekt. Vil du gemme det, før det lukkes?') : t('This proposal has not been saved. Save it before it is closed?', 'Dette tilbud er ikke gemt. Vil du gemme det, før det lukkes?'))
      : t('"{}" has changes that are not saved in the project.', '"{}" har ændringer, der ikke er gemt i projektet.');
    const close = HP.modal({ title: fresh0 ? t('Save proposal?', 'Gem tilbuddet?') : t('Save changes?', 'Gem ændringer?'), size: 'sm',
      body: h('div', null, h('p', null, body.replace('{}', name)), h('p.muted', null, t("If you don't save, the work is lost.", 'Gemmer du ikke, går arbejdet tabt.'))),
      foot: [h('button.btn', { onclick: () => close() }, t('Cancel', 'Annuller')),
        h('button.btn.danger', { onclick: () => { close(); fn(); } }, t("Don't save", 'Gem ikke')),
        h('button.btn.primary', { autofocus: true, onclick: () => { close(); if (fresh0) Pn.saveAs(fn); else if (Pn.save()) fn(); } }, fresh0 ? t('Save…', 'Gem…') : t('Save', 'Gem'))] });
  };
  // a time as "2 minutes ago" in the chosen language
  Pn.ago = (ms) => {
    const s = (Date.now() - ms) / 1000; if (s < 45) return t('just now', 'lige nu');
    let rtf; try { rtf = new Intl.RelativeTimeFormat(HP.locale(), { numeric: 'auto' }); } catch (e) { return new Date(ms).toLocaleString(HP.locale()); }
    return s < 3600 ? rtf.format(-Math.max(1, Math.round(s / 60)), 'minute') : s < 86400 ? rtf.format(-Math.round(s / 3600), 'hour') : rtf.format(-Math.round(s / 86400), 'day');
  };
  const when = (ms) => new Date(ms).toLocaleString(HP.locale(), { dateStyle: 'medium', timeStyle: 'short' });
  const nProducts = (doc) => doc.items.filter((i) => i.kind === 'product').length + doc.items.filter((i) => i.kind === 'mark').length;
  function writeProject(name, id, keepSameName, shop, folder) {
    id = id || HP.uid();
    savedFor = id; savedJSON = null; // so the commit below does not look the project up before it is stored
    store.doc.name = name; store.doc.prj = id; store.commit();
    const all = projAll(), old = all.find((x) => x.id === id), doc = JSON.parse(JSON.stringify(store.doc)), tgt = shop !== undefined ? shop || '' : (old && old.shop) || HP.shop() || '';
    const fld = folder !== undefined ? folder || null : old ? dirOf(old) : null;
    // a project of the same name in the same folder is replaced (one in another folder or shop is not)
    const ps = all.filter((x) => x.id !== id && (keepSameName || x.name !== name || (x.shop || '') !== tgt || dirOf(x) !== fld));
    // version history: the save before this one goes first in the list of the last 10 (drawings only; the floor plan image is the project's)
    const versions = old ? [{ date: old.date, doc: old.doc }, ...(old.versions || [])].filter((v) => JSON.stringify(Object.assign({}, v.doc, { prj: id })) !== JSON.stringify(doc)).slice(0, Pn.VERSIONS) : [];
    const entry = { id, name, date: Date.now(), doc, plan: hasPlanSrc() ? store.planSrc : null, versions, shop: tgt, folder: fld || undefined, by: (HP.seller() && HP.seller().name) || (old && old.by) || '' };
    ps.push(entry);
    let ok = LS.set('projects', ps);
    while (!ok && entry.versions.length) { entry.versions.pop(); ok = LS.set('projects', ps); } // storage full: the oldest versions go first
    if (!ok) {
      entry.plan = null;
      if (!LS.set('projects', ps)) { HP.toast(t('Browser storage is full. Export the project as a file instead.', 'Browserens lager er fuldt. Eksportér projektet som fil i stedet.'), { kind: 'error' }); return false; }
      HP.toast(t('Saved without the floor plan (too large). Export as a file to keep it.', 'Gemt uden plantegningen (for stor). Eksportér som fil for at beholde den.'), { kind: 'warn' });
    } else HP.toast(t('Saved: ', 'Gemt: ') + name, { kind: 'ok', ms: 2200 });
    versionView = null; savedJSON = JSON.stringify(store.doc); savedFor = id; savedAt = entry.date; HP.emit('doc');
    return true;
  }
  Pn.VERSIONS = 10;
  /* Looking through a project's versions: an older save that was opened and not changed since is a view, not a change. Moving on
     (another version, the latest save, another project, Nyt projekt) does not ask to save it: saving would only make that older
     version the current one, which is what Gem is for. The top bar says "Ældre version fra …" while one is shown. */
  let versionView = null;
  Pn.viewingVersion = () => !!(versionView && versionView.prj === store.doc.prj && versionView.json === JSON.stringify(store.doc));
  Pn.versionDate = () => (Pn.viewingVersion() ? versionView.date : 0);
  HP.on('loaded', () => { if (versionView && versionView.json !== JSON.stringify(store.doc)) versionView = null; });
  /* Åbn (2026-11-30, tabs): a project already open in another tab is switched to; else it opens in this tab when it is an empty,
     unnamed canvas, or in a new tab. Opening the project that is shown goes back to its last save (asking first about changes). */
  Pn.openProject = (p) => {
    const k = tabs.findIndex((tb, n) => tabDoc(n).prj === p.id);
    if (k >= 0 && k !== curTab) { Pn.tabTo(k); return HP.toast(t('"{}" is already open in a tab', '"{}" er allerede åben i en fane').replace('{}', p.name), { ms: 2500 }); }
    const doc = Object.assign({}, p.doc, { prj: p.id });
    if (k === curTab || blankTab()) return Pn.guard(() => {
      versionView = null; store.load(doc, p.plan); syncSaved(); HP.emit('doc');
      HP.toast(t('Opened "{}"', 'Åbnede "{}"').replace('{}', p.name), { action: { label: t('Undo', 'Fortryd'), fn: store.undo } });
    });
    versionView = null; Pn.newTab(doc, p.plan);
    HP.toast(t('Opened "{}" in a new tab', 'Åbnede "{}" i en ny fane').replace('{}', p.name), { ms: 3000 });
  };
  // an older save of a project opens as that project with changes, so Gem makes it the current one (and Gem som a copy)
  const openVersion = (p, v) => Pn.guard(() => {
    store.load(Object.assign({}, v.doc, { prj: p.id, name: p.name }), p.plan);
    versionView = { prj: p.id, json: JSON.stringify(store.doc), date: v.date }; syncSaved(); HP.emit('doc');
    HP.toast(t('Opened the version from {}. Save to make it the current one.', 'Åbnede versionen fra {}. Gem for at gøre den til den aktuelle.').replace('{}', when(v.date)), { ms: 8000, action: { label: t('Undo', 'Fortryd'), fn: store.undo } });
  });
  // naming a proposal that is not a project yet saves it as one straight away (a new project; one of the same name is kept, not replaced)
  Pn.saveNamed = (n) => writeProject(n, null, true);
  Pn.save = () => { const p = projOf(store.doc.prj); return p ? writeProject(store.doc.name || p.name, p.id) : Pn.saveAs(); };
  // a HiFi Planner project file: <name>.hifi (JSON inside, as before; .hifiplan.json files from before 2026-11-25 still open)
  const fileName = (n) => (String(n || 'HiFi Planner').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'HiFi Planner') + '.hifi';
  Pn.exportFile = () => download(fileName(store.doc.name), JSON.stringify({ app: 'hifi-planner', v: 2, doc: store.doc, plan: hasPlanSrc() ? store.planSrc : null }), 'application/octet-stream');
  const importIn = h('input', { type: 'file', accept: matchMedia('(pointer: coarse)').matches ? '' : '.hifi,.json,application/json', hidden: true, onchange: () => {
    const f = importIn.files[0]; if (!f) return; const fr = new FileReader();
    fr.onload = () => { try { const j = JSON.parse(fr.result); if (!j.doc || !Array.isArray(j.doc.items)) throw 0; const d = Object.assign({}, j.doc); delete d.prj; Pn.openDoc(d, j.plan || null); HP.toast(t('Opened "{}"', 'Åbnede "{}"').replace('{}', d.name || f.name), { action: { label: t('Undo', 'Fortryd'), fn: store.undo } }); } catch (e) { HP.toast(t('That file is not a HiFi Planner project.', 'Filen er ikke et HiFi Planner-projekt.'), { kind: 'error' }); } };
    fr.readAsText(f); importIn.value = '';
  } });
  Pn.importFile = () => { if (!importIn.isConnected) document.body.append(importIn); importIn.click(); }; // opens in a new tab (Pn.openDoc): nothing to save first
  // another shop: asks to save first when the open project has changes, then the sign-in starts again (the drawing stays)
  Pn.switchShop = () => Pn.guard(() => { LS.del('shop'); LS.del('seller'); HP.leaving = true; location.reload(); });
  /* Nulstil HiFi Planner (2026-12-06, the Admin menu): a fresh start in this browser, as if HiFi Planner had never been opened here.
     Everything HiFi Planner keeps in the browser goes: projects and their versions, open tabs, shops and sellers on this PC,
     settings, Editor drafts not published, the GitHub token. Only HiFi Planner's own keys (hp2.*): other pages on the same
     address keep theirs. The published catalogue and everything on GitHub is not touched. The window says what will go, with the
     numbers, and needs a tick before the button works; then the page starts again at the login screen. */
  Pn.resetApp = () => {
    const keys = () => { const k = []; try { for (let i = 0; i < localStorage.length; i++) { const x = localStorage.key(i); if (x && x.indexOf('hp2.') === 0) k.push(x); } } catch (e) { /* no storage */ } return k; };
    const nProj = projAll().length, nDraft = cat.dirtyCount(), nSell = Object.keys(LS.get('sellers', {})).length, nShop = Object.keys(LS.get('shops', {})).length;
    const li = (txt, n) => h('li', null, txt, n != null ? h('b', null, ' (' + n + ')') : null);
    const ok = h('input', { type: 'checkbox', onchange: () => { go.disabled = !ok.checked; } });
    const go = h('button.btn.danger', { disabled: true, onclick: () => {
      if (HP.stat) HP.stat('HiFi Planner nulstillet');
      keys().forEach((k) => { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } });
      try { Object.keys(sessionStorage).filter((k) => k.indexOf('hp2.') === 0).forEach((k) => sessionStorage.removeItem(k)); } catch (e) { /* ignore */ }
      HP.leaving = true; location.replace(location.pathname + location.search); // without the #: nothing is opened from a link
    } }, icon('trash', 14), t('Reset', 'Nulstil'));
    const close = HP.modal({ title: t('Reset HiFi Planner', 'Nulstil HiFi Planner'), size: 'sm',
      body: h('div', null,
        h('p', null, t('A fresh start in this browser, as if HiFi Planner had never been opened here. Deleted from this browser:', 'En frisk start i denne browser, som om HiFi Planner aldrig var åbnet her. Slettes fra denne browser:')),
        h('ul.reset-list', null,
          li(t('Projects and their versions, and the open tabs', 'Projekter og deres versioner, og de åbne faner'), nProj),
          li(t('Shops and sellers on this PC', 'Butikker og sælgere på denne PC'), nShop + ' / ' + nSell),
          li(t('Settings for every seller (language, theme, behaviour)', 'Indstillinger for alle sælgere (sprog, tema, adfærd)')),
          nDraft ? h('li.warn', null, t('Editor drafts that are not published', 'Kladder i Editoren, der ikke er udgivet'), h('b', null, ' (' + nDraft + ')')) : null,
          li(t('The GitHub token and admin mode', 'GitHub-token og admin-tilstand'))),
        h('p.muted', null, t('The published catalogue and everything on GitHub stay as they are. This cannot be undone: export a proposal first (Filer › Eksportér fil) if you need it.', 'Det udgivne katalog og alt på GitHub forbliver som det er. Det kan ikke fortrydes: eksportér et tilbud først (Filer › Eksportér fil), hvis du skal bruge det.')),
        h('label.check', null, ok, t('I understand that this cannot be undone', 'Jeg forstår, at det ikke kan fortrydes'))),
      foot: [h('button.btn', { onclick: () => close() }, t('Cancel', 'Annuller')), go] });
  };
  // Log ud (2026-12-06, the seller's menu): back to the start of the login screen, the shop number. The shop's details and its
  // sellers stay on this PC, so logging in again is the shop number and a click on your name.
  Pn.logout = () => { HP.stat && HP.stat('Log ud'); Pn.switchShop(); };
  /* Closing the browser tab or window, or reloading, while a tab holds work not saved as a project: the browser's own "Leave site?"
     question (browsers show their own text, not ours). The tabs would normally come back, but not in a private window, after the
     browser's data is cleared, or on another computer, so it is asked as everywhere else. */
  window.addEventListener('beforeunload', (e) => { if (HP.leaving || !Pn.anyUnsaved()) return; e.preventDefault(); e.returnValue = ''; });
  Pn.recent = (n) => projShop().sort((a, b) => b.date - a.date).slice(0, n || 5);
  HP.on('loaded', () => syncSaved());

  /* ---------- tabs (2026-11-30) ----------
     Several projects open at once, as tabs in a browser: a strip over the canvas with a tab per open drawing (its name, a dot when
     it has changes not saved in its project, × to close), and + for a new one. Each tab keeps its own drawing, floor plan, Undo /
     Redo and view (pan and zoom); only the shown one is "the drawing" (store.doc); the others are put away (store.snap) and brought
     back (store.swap).
       · Åbn a project opens it in a new tab (or in this one when it is an empty, unnamed canvas); one that is already open in a tab
         is switched to. A shared link and Importér fil do the same. Nyt projekt (Alt+N, or +) is a new, empty tab.
       · Closing a tab with unsaved changes asks Gem / Gem ikke / Annuller first; closing the last one leaves an empty tab.
       · Alt+PageDown / Alt+PageUp: the next / previous tab; a middle click on a tab closes it; double-clicking the empty strip
         makes a new tab.
       · Kept in this browser: the tabs and the other tabs' drawings (LS tabs; their floor plans as tabplan.<id> when they fit), so a
         reload brings them all back (without their Undo). */
  let tabs = [], curTab = 0, tabsEl = null;
  const tabDoc = (k) => (k === curTab ? store.doc : (tabs[k].snap || {}).doc || {});
  const untitled = () => t('Untitled proposal', 'Unavngivet tilbud');
  // changes not saved in the tab's project (the shown tab: as the top bar says)
  const tabDirty = (k) => {
    if (k === curTab) return Pn.unsaved() && !Pn.viewingVersion();
    const d = tabDoc(k), p = projOf(d.prj), vv = tabs[k].vv;
    if (!p) return hasWork(d); // never saved as a project
    if (vv && vv.prj === p.id && vv.json === JSON.stringify(d)) return false;
    return JSON.stringify(d) !== JSON.stringify(Object.assign({}, p.doc, { prj: p.id }));
  };
  Pn.anyUnsaved = () => tabs.some((tb, k) => tabDirty(k));
  const blankTab = () => !store.doc.items.length && !store.doc.prj && !store.doc.name;
  function persistTabs() {
    const list = tabs.map((tb, k) => {
      if (k === curTab) return { id: tb.id }; // the shown drawing is kept as doc (store)
      if (tb.snap.planSrc && !tb.planKept) tb.planKept = LS.set('tabplan.' + tb.id, tb.snap.planSrc);
      return { id: tb.id, doc: tb.snap.doc, plan: !!tb.snap.planSrc };
    });
    if (!LS.set('tabs', { cur: curTab, list }) && !persistTabs.warned) { persistTabs.warned = true; HP.toast(t('Browser storage is full: the other tabs will not come back after a reload. Save them as projects.', 'Browserens lager er fuldt: de andre faner kommer ikke igen efter en genindlæsning. Gem dem som projekter.'), { kind: 'warn', ms: 8000 }); }
  }
  // put the shown tab away (drawing, plan, Undo, view, and whether an older version is being looked at)
  const stashTab = () => { const tb = tabs[curTab]; C().stopTool(true); C().stopStamp(true); tb.snap = store.snap(); tb.view = C().getView(); tb.vv = versionView; tb.planKept = false; };
  const showTab = (k) => {
    const tb = tabs[k], s = tb.snap || { doc: {} }; curTab = k; tb.snap = null;
    versionView = tb.vv || null; store.swap(s); syncSaved(); LS.del('tabplan.' + tb.id);
    if (tb.view) C().setView(tb.view); else C().fit(true);
    persistTabs(); drawTabs(); HP.emit('doc');
    // the other drawing fades in (2026-11-30), so the switch reads as a change of page rather than a flicker
    const w = document.getElementById('world'); if (w && HP.motion()) w.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
  };
  Pn.tabTo = (k) => { if (k === curTab || !tabs[k]) return; stashTab(); showTab(k); };
  Pn.tabStep = (d) => { if (tabs.length > 1) Pn.tabTo((curTab + d + tabs.length) % tabs.length); };
  // move a tab to another place in the row (dragging it, or Alt+Shift+PageUp / PageDown for the shown one)
  Pn.tabMove = (from, to) => {
    if (from == null) from = curTab;
    to = Math.max(0, Math.min(tabs.length - 1, to)); if (to === from || !tabs[from]) return;
    const cur = tabs[curTab], [tb] = tabs.splice(from, 1); tabs.splice(to, 0, tb); curTab = tabs.indexOf(cur);
    persistTabs(); flipTabs(drawTabs);
  };
  Pn.tabShift = (d) => Pn.tabMove(curTab, curTab + d);
  // a new tab right after the shown one, with a drawing (or empty, with the same page settings), shown at once
  Pn.newTab = (doc, planSrc) => {
    const from = store.doc; stashTab();
    const tb = { id: HP.uid(), snap: { doc: doc || { orient: from.orient, cardScale: from.cardScale, pages: 1 }, planSrc: planSrc || null } };
    tabs.splice(curTab + 1, 0, tb); showTab(curTab + 1);
    return tb;
  };
  // a drawing from outside (a project file, a shared link): in this tab when it is an empty, unnamed canvas, else in a new tab
  Pn.openDoc = (doc, planSrc) => { if (blankTab()) { versionView = null; store.load(doc, planSrc); syncSaved(); persistTabs(); drawTabs(); } else Pn.newTab(doc, planSrc); };
  // a tab that closes folds away to nothing first (2026-11-30); the tabs to its right slide along
  const tabEl = (k) => tabsEl && tabs[k] && tabsEl.querySelector('.tab[data-id="' + tabs[k].id + '"]');
  const TAB_OUT = 150;
  const tabOut = (el, tb) => { el.classList.add('closing'); el.animate([{ width: el.offsetWidth + 'px', minWidth: '0px', opacity: 1 }, { width: '0px', minWidth: '0px', paddingLeft: '0px', paddingRight: '0px', borderRightWidth: '0px', opacity: 0 }], { duration: TAB_OUT, easing: 'ease-in', fill: 'forwards', delay: tb.outAt - performance.now() }); };
  const shrinkTab = (k, done) => {
    const el = tabEl(k), tb = tabs[k]; if (!el || !HP.motion() || tabs.length === 1) return done();
    tb.outAt = performance.now(); tabOut(el, tb);
    setTimeout(() => { tb.outAt = 0; done(); }, TAB_OUT);
  };
  Pn.closeTab = (k) => {
    if (!tabs[k] || tabs[k].closing) return;
    if (k !== curTab && tabDirty(k)) Pn.tabTo(k); // a tab with changes is shown first, so the question is about what is in view
    const go = () => {
      const tb = tabs[k]; LS.del('tabplan.' + tb.id);
      if (tabs.length === 1) { if (blankTab()) return; tabs = [{ id: HP.uid(), snap: { doc: { orient: store.doc.orient, cardScale: store.doc.cardScale } } }]; return showTab(0); }
      tabs.splice(k, 1);
      if (k === curTab) return showTab(Math.min(k, tabs.length - 1));
      if (k < curTab) curTab--;
      persistTabs(); drawTabs();
    };
    const out = () => { const tb = tabs[k]; tb.closing = true; shrinkTab(k, () => { tb.closing = false; k = tabs.indexOf(tb); if (k >= 0) go(); }); };
    if (k === curTab) Pn.guard(out); else out();
  };
  // the tabs kept in this browser (on start): the shown one is the drawing already loaded (doc), the others come from LS tabs
  function loadTabs() {
    const saved = LS.get('tabs', null);
    if (!saved || !Array.isArray(saved.list) || !saved.list.length) { tabs = [{ id: HP.uid() }]; curTab = 0; return; }
    curTab = Math.max(0, Math.min(saved.cur | 0, saved.list.length - 1));
    tabs = saved.list.map((x, k) => (k === curTab ? { id: x.id || HP.uid() } : { id: x.id || HP.uid(), snap: { doc: x.doc || {}, planSrc: x.plan ? LS.get('tabplan.' + x.id, null) : null }, planKept: !!x.plan }));
  }
  let seenTabs = null, tabDrag = null;
  const TAB_IN = 180;
  // keeps the tabs where they are on screen while the row is redrawn in a new order, then slides each to its new place
  function flipTabs(change) {
    if (!tabsEl || !HP.motion()) return change();
    const before = new Map([...tabsEl.querySelectorAll('.tab')].map((el) => [el.dataset.id, el.getBoundingClientRect().left]));
    change();
    tabsEl.querySelectorAll('.tab').forEach((el) => {
      const x = before.get(el.dataset.id); if (x == null) return;
      const dx = x - el.getBoundingClientRect().left;
      if (Math.abs(dx) > 0.5) el.animate([{ transform: 'translateX(' + dx + 'px)' }, { transform: 'none' }], { duration: 180, easing: HP.EASE });
    });
  }
  function drawTabs() {
    if (!tabsEl) return;
    if (tabDrag) { tabDrag.redraw = true; return; } // not while a tab is being dragged: after
    const strip = tabsEl.querySelector('.tabs-list'), fresh = [], gone = [];
    strip.replaceChildren(...tabs.map((tb, k) => {
      const d = tabDoc(k), name = d.name || untitled(), dirty = tabDirty(k), on = k === curTab;
      const el = h('div.tab' + (on ? '.on' : '') + (d.name ? '' : '.untitled'), { role: 'tab', 'aria-selected': String(on), tabIndex: 0, data: { id: tb.id }, title: name + (dirty ? t(' · not saved', ' · ikke gemt') : ''),
        onclick: () => { if (tabsEl._dragged) return; Pn.tabTo(tabs.indexOf(tb)); },
        onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); Pn.tabTo(tabs.indexOf(tb)); } },
        onauxclick: (e) => { if (e.button === 1) { e.preventDefault(); Pn.closeTab(tabs.indexOf(tb)); } }, onmousedown: (e) => { if (e.button === 1) e.preventDefault(); },
        onpointerdown: (e) => tabPress(e, tb) },
        icon('file', 13), h('span.tab-name', null, name), dirty ? h('span.tab-dot', { title: t('Not saved', 'Ikke gemt') }) : null,
        h('button.tab-x', { title: t('Close tab', 'Luk fanen'), onclick: (e) => { e.stopPropagation(); Pn.closeTab(tabs.indexOf(tb)); } }, icon('x', 12)));
      if (seenTabs && !seenTabs.has(tb.id)) tb.born = performance.now();
      if (tb.born && performance.now() - tb.born < TAB_IN) fresh.push([el, tb]);
      if (tb.outAt) gone.push([el, tb]);
      return el;
    }));
    seenTabs = new Set(tabs.map((tb) => tb.id));
    /* a new tab opens out from nothing (2026-11-30); the row is often drawn again while it does (each change draws it), so the
       animation is picked up where it had got to rather than started over */
    if (HP.motion()) fresh.forEach(([el, tb]) => { const w = el.offsetWidth; el.animate([{ width: '0px', minWidth: '0px', paddingLeft: '0px', paddingRight: '0px', opacity: 0 }, { width: w + 'px', minWidth: w + 'px', opacity: 1 }], { duration: TAB_IN, easing: HP.EASE, delay: tb.born - performance.now() }); });
    if (HP.motion()) gone.forEach(([el, tb]) => tabOut(el, tb));
    const on = strip.querySelector('.tab.on'); if (on) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  /* Dragging a tab to another place in the row (2026-11-30), as in a browser or Excel: press and move sideways (on a touch screen,
     hold it a moment first, so a swipe still scrolls the row); the tab follows the pointer and the others step aside. A tab dropped
     outside the row goes back. A drag is not a click: the tab shown stays shown. */
  function tabPress(e, tb) {
    if (e.button !== 0 || e.target.closest('.tab-x') || tabs.length < 2) return;
    const el = e.currentTarget, strip = el.parentNode, x0 = e.clientX, touch = e.pointerType === 'touch';
    let armed = !touch, timer = null, live = false, slots = null, from = 0, to = 0, w = 0;
    if (touch) timer = setTimeout(() => { armed = true; el.classList.add('armed'); }, 260);
    const noScroll = (ev) => { if (armed) ev.preventDefault(); };
    el.addEventListener('touchmove', noScroll, { passive: false });
    const start = () => {
      live = true; tabDrag = { redraw: false }; from = to = tabs.indexOf(tb);
      const els = [...strip.querySelectorAll('.tab')];
      slots = els.map((x) => { const r = x.getBoundingClientRect(); return { el: x, left: r.left, mid: r.left + r.width / 2 }; });
      w = el.getBoundingClientRect().width;
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* already released */ }
      el.classList.add('dragging'); strip.classList.add('sorting');
    };
    const move = (ev) => {
      const dx = ev.clientX - x0;
      if (!live) { if (!armed) { if (touch && Math.abs(dx) > 8) end(); return; } if (Math.abs(dx) < 5) return; start(); }
      const sr = strip.getBoundingClientRect(), me = slots[from];
      const d = Math.max(sr.left - me.left, Math.min(sr.right - me.left - w, dx));
      el.style.transform = 'translateX(' + d + 'px)';
      // a tab is passed once the dragged tab's leading edge is over its middle
      const lo = me.left + d, hi = lo + w;
      to = from; slots.forEach((s, i) => { if (i < from && lo < s.mid) to = Math.min(to, i); if (i > from && hi > s.mid) to = Math.max(to, i); });
      slots.forEach((s, i) => { if (i === from) return; s.el.style.transform = i > from && i <= to ? 'translateX(' + -w + 'px)' : i < from && i >= to ? 'translateX(' + w + 'px)' : ''; });
    };
    const end = (ev) => {
      clearTimeout(timer); el.classList.remove('armed');
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end);
      el.removeEventListener('touchmove', noScroll);
      if (!live) return;
      tabsEl._dragged = true; setTimeout(() => { tabsEl._dragged = false; });
      const sr = strip.getBoundingClientRect(), away = ev && Math.abs(ev.clientY - (sr.top + sr.bottom) / 2) > 80; // let go far above or below the row: back
      const cancel = !ev || ev.type === 'pointercancel' || away, dropX = el.getBoundingClientRect().left;
      const redraw = tabDrag.redraw; tabDrag = null;
      strip.classList.remove('sorting'); el.classList.remove('dragging');
      slots.forEach((s) => { s.el.style.transform = ''; });
      if (cancel || to === from) { if (redraw) drawTabs(); el.animate([{ transform: 'translateX(' + (dropX - slots[from].left) + 'px)' }, { transform: 'none' }], { duration: 160, easing: HP.EASE }); return; }
      const cur = tabs[curTab], [moved] = tabs.splice(from, 1); tabs.splice(to, 0, moved); curTab = tabs.indexOf(cur);
      persistTabs(); drawTabs();
      const nel = tabsEl.querySelector('.tab[data-id="' + moved.id + '"]');
      if (nel && HP.motion()) nel.animate([{ transform: 'translateX(' + (dropX - nel.getBoundingClientRect().left) + 'px)' }, { transform: 'none' }], { duration: 160, easing: HP.EASE });
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
  }
  function buildTabs() {
    loadTabs();
    tabsEl = h('#tabs', { role: 'tablist', ondblclick: (e) => { if (!e.target.closest('.tab, button')) Pn.newTab(); } },
      h('.tabs-list'), h('button.tab-new', { title: t('New project in a new tab (Alt+N)', 'Nyt projekt i en ny fane (Alt+N)'), onclick: () => Pn.newTab() }, icon('plus', 15)));
    HP.on('doc', drawTabs); HP.on('loaded', () => { persistTabs(); drawTabs(); });
    setTimeout(drawTabs);
    return tabsEl;
  }

  /* ---------- the project window (2026-11-26) ----------
     One folder window for all project files, as in Windows or macOS: Åbn (Ctrl+O), Gem som (Ctrl+Shift+S, and Ctrl+S on a proposal
     that is not saved yet), Versionshistorik and the shop name in the top bar all open it.
     · Folders: Seneste; Butikker › <shop> (one per shop with projects on this PC, the signed-in shop first) › the seller's own folders
       (Ny mappe, rename with F2, delete: what is in it moves up; drag projects and folders onto a folder, or Flyt til…) › <project>'s versions.
     · Address bar with back / forward / up and clickable folders; a search field that searches the open folder and those below it.
     · Projects in a list with sortable columns (Navn, Ændret, Sælger, Produkter); hover or select a row for its versions, rename and
       delete. Double-click or Enter opens (a folder: goes into it), arrows move, Backspace goes up, F2 renames, Delete deletes,
       Ctrl+F searches.
     · Saving (mode 'save'): a name field and Gem in the foot; the project is saved in the open folder; picking a project fills
       its name, so Gem replaces it (after asking). */
  function explorer(o) {
    o = o || {};
    let mode = o.mode || 'open';
    const shopName = (no) => HP.shopProfile(no).name || (no ? t('Shop ', 'Butik ') + no : t('No shop', 'Ingen butik'));
    const shopsOf = () => { const m = new Map(); if (HP.shop()) m.set(HP.shop(), 0); projAll().forEach((p) => m.set(p.shop || '', (m.get(p.shop || '') || 0) + 1)); return [...m].sort((a, b) => (a[0] === HP.shop() ? -1 : b[0] === HP.shop() ? 1 : shopName(a[0]).localeCompare(shopName(b[0])))); };
    // a folder: { k: 'root' } (Butikker), { k: 'shop', no }, { k: 'dir', no, id } (a folder of the seller's own), { k: 'recent' },
    // { k: 'versions', no, id } (a project's saves)
    let cur = o.at || (HP.shop() ? { k: 'shop', no: HP.shop() } : { k: 'root' }), back = [], fwd = [], q = '', sel = null, sort = { key: 'date', dir: -1 }, renaming = null, dragging = null;
    /* Selecting several (2026-11-28), as in a folder window: click selects one, Ctrl/⌘-click adds or removes one, Shift-click (and
       Shift+arrows) selects a range from the last plain click, Ctrl+A selects all. picked: the selected rows by key; sel: the row
       the range starts from; cursor: the row the arrow keys move from. */
    let picked = new Map(), cursor = null;
    const keyOf = (r) => (!r ? '' : r.p ? 'p:' + r.p.id : r.d ? 'd:' + r.d.id : r.folder ? 's:' + r.folder.no : r.v ? 'v:' + r.v.date : '');
    const clearSel = () => { sel = null; cursor = null; picked = new Map(); };
    const only = (r) => { sel = r; cursor = r; picked = new Map(r ? [[keyOf(r), r]] : []); };
    // the selected projects and folders, read again from storage ({ p } / { d }), for moving and deleting
    const pickedItems = () => { const D = dirsAll(), all = projAll(); return [...picked.values()].map((r) => (r.p ? { p: all.find((x) => x.id === r.p.id) } : r.d ? { d: D.find((x) => x.id === r.d.id) } : {})).filter((x) => x.p || x.d); };
    const same = (a, b) => !!a && !!b && a.k === b.k && a.no === b.no && a.id === b.id;
    const projOfF = (f) => projAll().find((p) => p.id === f.id);
    const dirById = (id, D) => (D || dirsAll()).find((d) => d.id === id);
    // the folders directly in a shop's top level (pid null) or in a folder, by name
    const kids = (no, pid, D) => { D = D || dirsAll(); return D.filter((d) => (d.shop || '') === (no || '') && dirParent(d, D) === (pid || null)).sort((a, b) => a.name.localeCompare(b.name, HP.locale())); };
    // a folder and every folder below it
    const below = (id, D) => { D = D || dirsAll(); const s = new Set([id]); let grew = true; while (grew) { grew = false; D.forEach((d) => { if (!s.has(d.id) && s.has(dirParent(d, D))) { s.add(d.id); grew = true; } }); } return s; };
    // a shop's folders in tree order, with their depth
    const flatDirs = (no, D) => { D = D || dirsAll(); const out = []; const walk = (pid, depth) => kids(no, pid, D).forEach((d) => { out.push({ d, depth }); walk(d.id, depth + 1); }); walk(null, 0); return out; };
    const dirF = (d) => ({ k: 'dir', no: d.shop || '', id: d.id });
    const at = (no, id) => (id ? { k: 'dir', no: no || '', id } : { k: 'shop', no: no || '' }); // a shop's top level or one of its folders
    const label = (f) => (f.k === 'root' ? t('Shops', 'Butikker') : f.k === 'recent' ? t('Recent', 'Seneste') : f.k === 'versions' ? ((projOfF(f) || {}).name || '?') + ' · ' + t('versions', 'versioner')
      : f.k === 'dir' ? (dirById(f.id) || {}).name || '?' : shopName(f.no));
    const parent = (f) => (f.k === 'versions' ? at(f.no, dirOf(projOfF(f))) : f.k === 'dir' ? at(f.no, (() => { const d = dirById(f.id); return d ? dirParent(d) : null; })()) : f.k === 'shop' ? { k: 'root' } : null);
    const go = (f, keep) => { if (same(f, cur)) return; if (!keep) { back.push(cur); fwd = []; } cur = f; q = ''; search.value = ''; clearSel(); renaming = null; draw(); if (document.activeElement !== nameIn) list.focus({ preventScroll: true }); }; // keys keep working
    const up = () => { const p = parent(cur); if (p) go(p); };
    const inShop = () => cur.k === 'shop' || cur.k === 'dir'; // a folder that can hold projects and folders
    const saveShop = () => (inShop() || cur.k === 'versions' ? cur.no : HP.shop()); // where Gem puts the project
    const saveDir = () => (cur.k === 'dir' && dirById(cur.id) ? cur.id : cur.k === 'versions' ? dirOf(projOfF(cur)) : null);
    const nIn = (no, id, D) => { const s = below(id, D); return projAll().filter((p) => (p.shop || '') === no && s.has(dirOf(p, D))).length; }; // projects in a folder and below
    // what the open folder holds; a search also looks in the folders below
    const rows = () => {
      const all = projAll(), needle = q.trim().toLowerCase(), D = dirsAll();
      if (cur.k === 'versions') {
        const p = projOfF(cur); if (!p) return { folders: [], projects: [], versions: [] };
        return { folders: [], projects: [], versions: [{ date: p.date, doc: p.doc, latest: true, by: p.by }, ...(p.versions || [])], p };
      }
      const match = (p) => !needle || [p.name, p.by, shopName(p.shop)].some((x) => String(x || '').toLowerCase().includes(needle));
      let projects, folders = [];
      if (inShop()) {
        const here = cur.k === 'dir' ? cur.id : null;
        if (here && !dirById(here, D)) return { folders: [], projects: [] };
        const scope = here ? below(here, D) : null, mine = all.filter((p) => (p.shop || '') === cur.no);
        projects = needle ? mine.filter((p) => !scope || scope.has(dirOf(p, D))) : mine.filter((p) => dirOf(p, D) === here);
        const ds = needle ? D.filter((d) => (d.shop || '') === cur.no && d.id !== here && (!scope || scope.has(d.id)) && d.name.toLowerCase().includes(needle)).sort((a, b) => a.name.localeCompare(b.name, HP.locale())) : kids(cur.no, here, D);
        folders = ds.map((d) => ({ folder: dirF(d), d, n: nIn(cur.no, d.id, D), away: dirParent(d, D) !== here }));
      } else {
        projects = cur.k === 'recent' ? all.filter((p) => !HP.shop() || p.shop === HP.shop()).sort((a, b) => b.date - a.date).slice(0, 12) : needle ? all : [];
        if (cur.k === 'root') folders = shopsOf().filter(([no]) => !needle || shopName(no).toLowerCase().includes(needle)).map(([no, n]) => ({ folder: { k: 'shop', no }, n }));
      }
      projects = projects.filter(match);
      const k = sort.key, val = (p) => (k === 'name' ? p.name.toLowerCase() : k === 'by' ? String(p.by || '').toLowerCase() : k === 'n' ? nProducts(p.doc) : p.date);
      if (cur.k !== 'recent') projects.sort((a, b) => (val(a) < val(b) ? -1 : val(a) > val(b) ? 1 : 0) * sort.dir);
      return { folders, projects, D };
    };
    /* moving: drag a project or a folder onto a folder (in the list, the tree or the address bar), or use Flyt til…; within the shop */
    const itemShop = (it) => ((it.p ? it.p.shop : it.d.shop) || '');
    const itemAt = (it, D) => (it.p ? dirOf(it.p, D) : dirParent(it.d, D));
    const canMoveAny = (its, f) => [].concat(its || []).some((it) => canMove(it, f));
    const canMove = (it, f) => {
      if (!it || !f || (f.k !== 'shop' && f.k !== 'dir') || (f.no || '') !== itemShop(it)) return false;
      const D = dirsAll(), to = f.k === 'dir' ? f.id : null;
      if (it.d && to && below(it.d.id, D).has(to)) return false; // not into itself or a folder below it
      return itemAt(it, D) !== to;
    };
    // move one or several projects and folders (its: { p } / { d } or a list of them) into folder f; what cannot go there is left
    function moveTo(its, f) {
      its = [].concat(its || []); let n = 0;
      its.forEach((it) => {
        if (!canMove(it, f)) return;
        const D = dirsAll(), to = f.k === 'dir' ? f.id : null;
        if (it.p) {
          const all = projAll();
          if (all.some((x) => x.id !== it.p.id && x.name === it.p.name && (x.shop || '') === itemShop(it) && dirOf(x, D) === to)) return HP.toast(t('A project called "{}" already exists in that folder.', 'Der findes allerede et projekt med navnet "{}" i den mappe.').replace('{}', it.p.name), { kind: 'warn' });
          LS.set('projects', all.map((x) => (x.id === it.p.id ? Object.assign(x, { folder: to || undefined }) : x)));
        } else {
          if (kids(it.d.shop, to, D).some((x) => x.id !== it.d.id && x.name === it.d.name)) return HP.toast(t('A folder called "{}" already exists there.', 'Der findes allerede en mappe med navnet "{}" der.').replace('{}', it.d.name), { kind: 'warn' });
          LS.set('folders', D.map((x) => (x.id === it.d.id ? Object.assign(x, { parent: to || undefined }) : x)));
        }
        n++;
      });
      if (!n) return;
      HP.toast((n > 1 ? n + ' ' + t('items moved to {}', 'elementer flyttet til {}') : t('Moved to {}', 'Flyttet til {}')).replace('{}', label(f)), { kind: 'ok', ms: 2000 });
      clearSel(); draw();
    }
    // Flyt til…: the shop's folders as a menu, under a button, or at a point (x, y)
    const moveMenu = (its, at0, y) => {
      its = [].concat(its || []); if (!its.length) return;
      const D = dirsAll(), no = itemShop(its[0]), skip = new Set(); its.forEach((it) => { if (it.d) below(it.d.id, D).forEach((id) => skip.add(id)); });
      const btn = at0 && at0.getBoundingClientRect ? at0 : null, r = btn ? btn.getBoundingClientRect() : { left: at0, bottom: y - 4 };
      HP.menu(r.left, r.bottom + 4, [{ head: its.length > 1 ? t('Move {} items to', 'Flyt {} elementer til').replace('{}', its.length) : t('Move to', 'Flyt til') },
        { label: shopName(no), icon: 'store', disabled: !canMoveAny(its, at(no, null)), fn: () => moveTo(its, at(no, null)) },
        ...flatDirs(no, D).filter(({ d }) => !skip.has(d.id)).map(({ d, depth }) => ({ label: '\u2003'.repeat(depth + 1) + d.name, icon: 'folder', disabled: !canMoveAny(its, dirF(d)), fn: () => moveTo(its, dirF(d)) }))], btn || undefined);
    };
    // dragging a selected row takes the whole selection along
    const dragOf = (it) => ({ draggable: true, ondragstart: (e) => {
      if (renaming) return e.preventDefault();
      const k = it.p ? 'p:' + it.p.id : 'd:' + it.d.id;
      dragging = picked.has(k) && picked.size > 1 ? pickedItems() : [it];
      e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', dragging.length > 1 ? dragging.length + ' ' + t('items', 'elementer') : it.p ? it.p.name : it.d.name); } catch (x) { /* ignore */ }
    }, ondragend: () => { dragging = null; } });
    const dropOn = (f) => ({ ondragover: (e) => { if (canMoveAny(dragging, f)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; e.currentTarget.classList.add('drop'); } },
      ondragleave: (e) => e.currentTarget.classList.remove('drop'),
      ondrop: (e) => { e.preventDefault(); e.currentTarget.classList.remove('drop'); const its = dragging; dragging = null; moveTo(its, f); } });
    // parts
    const tree = h('.fx-tree'), crumbs = h('.fx-crumbs'), foot = h('.fx-foot');
    let banded = false; // a selection rectangle just ended: its mouse-up is not a click
    const list = h('.fx-list', { tabIndex: 0, onclick: (e) => { if (banded) { banded = false; return; } if (!e.target.closest('.fx-row, .fx-head') && picked.size) { clearSel(); drawList(); } }, oncontextmenu: (e) => { if (!e.target.closest('.fx-row')) ctxMenu(e, null); }, onpointerdown: (e) => band(e) });
    /* Hold and drag to select (2026-11-28), as on a desktop: pressing on empty space or on a row outside its icon and name (those drag
       the row) and dragging draws a rectangle; the rows it touches are selected, added to the selection with Ctrl/⌘ or Shift held.
       Near the top or bottom edge the list scrolls along. */
    function band(e) {
      if (e.button !== 0 || renaming || e.target.closest('button, input, .fx-head, [draggable="true"]')) return;
      const lr = list.getBoundingClientRect(); if (e.clientX > lr.left + list.clientWidth) return; // the scrollbar
      const at = (ev) => ({ x: ev.clientX - lr.left + list.scrollLeft, y: ev.clientY - lr.top + list.scrollTop });
      const a = at(e), base = e.ctrlKey || e.metaKey || e.shiftKey ? new Map(picked) : new Map();
      let el = null, last = e, timer = null;
      const paint = () => {
        const b = at(last), x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y), x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y);
        if (!el) { if (Math.hypot(b.x - a.x, b.y - a.y) < 5) return; el = h('.fx-band'); list.append(el); list.classList.add('banding'); }
        Object.assign(el.style, { left: x0 + 'px', top: y0 + 'px', width: x1 - x0 + 'px', height: y1 - y0 + 'px' });
        const hit = new Map(base);
        list.querySelectorAll('.fx-row[data-i]').forEach((re) => {
          const r = flat[+re.dataset.i]; if (!r) return;
          const on = re.offsetTop < y1 && re.offsetTop + re.offsetHeight > y0 && re.offsetLeft < x1 && re.offsetLeft + re.offsetWidth > x0;
          if (on) hit.set(keyOf(r), r);
          re.classList.toggle('sel', hit.has(keyOf(r)));
        });
        picked = hit;
      };
      const edge = () => { const y = last.clientY, d = y < lr.top + 24 ? -14 : y > lr.bottom - 24 ? 14 : 0; if (d && el) { list.scrollTop += d; paint(); } };
      const move = (ev) => { last = ev; paint(); };
      const up = () => {
        removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); clearInterval(timer);
        if (!el) return; el.remove(); list.classList.remove('banding'); banded = true; setTimeout(() => { banded = false; }, 0);
        const vals = [...picked.values()]; sel = vals[0] || null; cursor = vals[vals.length - 1] || null;
        if (mode === 'save' && vals.length === 1 && vals[0].p) nameIn.value = vals[0].p.name;
        drawList(); keysHere();
      };
      addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up); timer = setInterval(edge, 40);
    }
    const bBack = h('button.icon-btn', { title: t('Back', 'Tilbage'), onclick: () => { if (back.length) { fwd.push(cur); go(back.pop(), true); } } }, icon('chevron-left', 16));
    const bFwd = h('button.icon-btn', { title: t('Forward', 'Frem'), onclick: () => { if (fwd.length) { back.push(cur); go(fwd.pop(), true); } } }, icon('chevron-right', 16));
    const bUp = h('button.icon-btn', { title: t('Up one folder (Backspace)', 'Op en mappe (Backspace)'), onclick: up }, icon('arrow-up', 16));
    const bNew = h('button.btn.fx-new', { title: t('New folder here (Ctrl+Alt+N)', 'Ny mappe her (Ctrl+Alt+N)'), onclick: () => newDir() }, icon('folder-plus', 15), t('New folder', 'Ny mappe'));
    const search = h('input.fx-search', { type: 'search', oninput: () => { q = search.value; clearSel(); drawList(); } });
    const nameIn = h('input.fx-name-in', { value: store.doc.name || '', placeholder: t('Project name', 'Projektnavn'), onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); doSave(); } } });
    const treeRow = (f, ic, txt, n, depth, on) => h('button.fx-node' + (on ? '.on' : ''), Object.assign({ style: { paddingLeft: 10 + depth * 16 + 'px' }, onclick: () => go(f) }, dropOn(f)),
      icon(ic, 15), h('span.fx-node-t', null, txt), n != null ? h('span.fx-n', null, String(n)) : null);
    function drawTree() {
      const D = dirsAll(), here = cur.k === 'versions' ? parent(cur) : cur, open = new Set(); // the folders on the way to the open one show open
      for (let f = here; f && f.k === 'dir'; f = parent(f)) open.add(f.id);
      tree.replaceChildren(treeRow({ k: 'recent' }, 'history', t('Recent', 'Seneste'), null, 0, same(here, { k: 'recent' })),
        treeRow({ k: 'root' }, cur.k === 'recent' ? 'folder' : 'folder-open', t('Shops', 'Butikker'), null, 0, same(here, { k: 'root' })),
        ...shopsOf().flatMap(([no, n]) => [treeRow({ k: 'shop', no }, 'store', shopName(no), n, 1, same(here, { k: 'shop', no })), // the signed-in shop first
          ...flatDirs(no, D).map(({ d, depth }) => treeRow(dirF(d), open.has(d.id) ? 'folder-open' : 'folder', d.name, null, depth + 2, same(here, dirF(d))))]));
    }
    function drawBar() {
      bBack.disabled = !back.length; bFwd.disabled = !fwd.length; bUp.disabled = !parent(cur); bNew.disabled = !inShop();
      const path = []; for (let f = cur; f; f = parent(f)) path.unshift(f);
      crumbs.replaceChildren(icon(cur.k === 'recent' ? 'history' : cur.k === 'versions' ? 'file' : 'folder', 15), ...path.flatMap((f, i) => [i ? h('span.fx-sep', null, icon('chevron-right', 13)) : null,
        h('button.fx-crumb' + (i === path.length - 1 ? '.on' : ''), Object.assign({ onclick: () => go(f) }, dropOn(f)), label(f))]).filter(Boolean));
      search.placeholder = t('Search in {}', 'Søg i {}').replace('{}', label(cur)); search.disabled = cur.k === 'versions';
    }
    const col = (key, txt) => h('button.fx-col' + (sort.key === key ? '.on' : ''), { onclick: () => { sort = { key, dir: sort.key === key ? -sort.dir : key === 'date' ? -1 : 1 }; drawList(); } },
      txt, sort.key === key ? icon(sort.dir > 0 ? 'chevron-up' : 'chevron-down', 12) : null);
    let flat = [];
    const isSel = (r) => picked.has(keyOf(r));
    const pick = (r, e) => {
      const k = keyOf(r);
      if (e && (e.ctrlKey || e.metaKey)) { if (picked.has(k) && picked.size > 1) picked.delete(k); else picked.set(k, r); cursor = r; sel = r; }
      else if (e && e.shiftKey && sel) {
        const a = flat.findIndex((x) => keyOf(x) === keyOf(sel)), b = flat.findIndex((x) => keyOf(x) === k);
        if (a < 0 || b < 0) only(r); else { picked = new Map(flat.slice(Math.min(a, b), Math.max(a, b) + 1).map((x) => [keyOf(x), x])); cursor = r; }
      } else only(r);
      if (mode === 'save' && r.p && picked.size === 1) nameIn.value = r.p.name;
      drawList(); keysHere();
    };
    const keysHere = () => { if (document.activeElement !== nameIn && document.activeElement !== search) list.focus({ preventScroll: true }); }; // so Delete, F2, Ctrl+A work
    const selectAll = () => { picked = new Map(flat.map((x) => [keyOf(x), x])); if (!sel) sel = flat[0] || null; cursor = flat[flat.length - 1] || null; drawList(); keysHere(); };
    const enter = (r) => { if (r.folder) return go(r.folder); if (r.v) return openV(r); if (mode === 'save') { nameIn.value = r.p.name; return doSave(); } openIt(r.p); };
    // a name being changed in place (F2): Enter or leaving the field keeps it, Esc goes back
    function renField(key, value, done) {
      const inp = h('input.fx-rename', { value, onclick: (e) => e.stopPropagation(), ondblclick: (e) => e.stopPropagation(),
        onkeydown: (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); done(inp.value); } else if (e.key === 'Escape') { e.preventDefault(); renaming = null; drawList(); list.focus(); } },
        onblur: () => { if (renaming === key) done(inp.value); } });
      setTimeout(() => { inp.focus(); inp.select(); }, 0); return inp;
    }
    const nameCell = (p) => (renaming === p.id ? renField(p.id, p.name, (v) => rename(p, v)) : h('span.fx-ellip', null, p.name));
    const dirCell = (d) => (renaming === 'd:' + d.id ? renField('d:' + d.id, d.name, (v) => renameDir(d, v)) : h('span.fx-ellip', null, d.name));
    function drawList() {
      const r = rows(), showShop = cur.k === 'root' || cur.k === 'recent', here = cur.k === 'dir' ? cur.id : null;
      const head = h('.fx-head', null, h('span'), col('name', t('Name', 'Navn')), col('date', t('Modified', 'Ændret')), col('by', t('Seller', 'Sælger')), col('n', t('Products', 'Produkter')), h('span'));
      if (cur.k === 'versions') {
        flat = r.versions.map((v) => ({ v, p: undefined, proj: r.p }));
        list.replaceChildren(h('.fx-head', null, h('span'), h('span.fx-col', null, t('Saved', 'Gemt')), h('span.fx-col', null, t('When', 'Hvornår')), h('span.fx-col', null, t('Seller', 'Sælger')), h('span.fx-col', null, t('Products', 'Produkter')), h('span')),
          ...flat.map((row, i) => h('.fx-row' + (isSel(row) ? '.sel' : ''), { data: { i }, ondblclick: () => enter(row), onclick: (e) => pick(row, e), oncontextmenu: (e) => ctxMenu(e, row) },
            h('span.fx-ic.file', null, icon(row.v.latest ? 'file' : 'history', 17)),
            h('span.fx-name', null, h('span.fx-ellip', null, when(row.v.date)), row.v.latest ? h('span.ptag.open', null, t('latest save', 'seneste gemning')) : null),
            h('span.fx-mut', null, Pn.ago(row.v.date)), h('span.fx-mut', null, row.v.by || '–'), h('span.fx-mut', null, String(nProducts(row.v.doc))),
            h('span.fx-acts', null, mode === 'open' ? h('button.btn.sm', { onclick: (e) => { e.stopPropagation(); openV(row); } }, t('Open', 'Åbn')) : null))),
          h('p.fx-note', null, t('The last {} saves are kept. Opening an older one does not change anything until you save.', 'De sidste {} gemninger gemmes. At åbne en ældre ændrer intet, før du gemmer.').replace('{}', Pn.VERSIONS + 1)));
        return drawFoot(r);
      }
      // where a search result lies, when it is not directly in the open folder
      const placeOf = (p) => { if (!q.trim() || !inShop()) return null; const d = dirOf(p, r.D); return d === here ? null : d ? dirById(d, r.D).name : shopName(p.shop); };
      flat = [...r.folders.map((f) => ({ folder: f.folder, d: f.d })), ...r.projects.map((p) => ({ p }))];
      list.replaceChildren(head,
        ...r.folders.map(({ folder, n, d, away }) => {
          const it = { folder, d };
          if (!d) return h('.fx-row.fx-dir' + (isSel(it) ? '.sel' : ''), Object.assign({ ondblclick: () => go(folder), onclick: (e) => pick(it, e), oncontextmenu: (e) => ctxMenu(e, it) }, dropOn(folder)), // a shop
            h('span.fx-ic', null, icon('folder', 17)), h('span.fx-name', null, label(folder), folder.no === HP.shop() ? h('span.ptag', null, t('your shop', 'din butik')) : null),
            h('span.fx-mut'), h('span.fx-mut'), h('span.fx-mut', null, n + ' ' + t('projects', 'projekter')), h('span'));
          return h('.fx-row.fx-dir' + (isSel(it) ? '.sel' : ''), Object.assign({ ondblclick: () => go(folder), onclick: (e) => pick(it, e), oncontextmenu: (e) => ctxMenu(e, it) }, dropOn(folder)),
            h('span.fx-ic', dragOf({ d }), icon('folder', 17)), h('span.fx-name', dragOf({ d }), dirCell(d), away ? h('span.ptag', null, (() => { const pa = dirParent(d, r.D); return pa ? dirById(pa, r.D).name : shopName(d.shop); })()) : null),
            h('span.fx-mut'), h('span.fx-mut'), h('span.fx-mut', null, n + ' ' + (n === 1 ? t('project', 'projekt') : t('projects', 'projekter'))),
            h('span.fx-acts', null,
              h('button.icon-btn', { title: t('Move to…', 'Flyt til…'), onclick: (e) => { e.stopPropagation(); moveMenu(picked.has('d:' + d.id) && picked.size > 1 ? pickedItems() : [{ d }], e.currentTarget); } }, icon('folder-input', 14)),
              h('button.icon-btn', { title: t('Rename (F2)', 'Omdøb (F2)'), onclick: (e) => { e.stopPropagation(); renaming = 'd:' + d.id; drawList(); } }, icon('edit', 14)),
              h('button.icon-btn', { title: t('Delete the folder', 'Slet mappen'), onclick: (e) => { e.stopPropagation(); if (picked.has('d:' + d.id) && picked.size > 1) delMany(pickedItems()); else delDir(d); } }, icon('trash', 14))));
        }),
        ...r.projects.map((p) => {
          const open = p.id === store.doc.prj, nv = (p.versions || []).length, place = placeOf(p);
          return h('.fx-row' + (isSel({ p }) ? '.sel' : '') + (open ? '.cur' : ''), { ondblclick: () => enter({ p }), onclick: (e) => pick({ p }, e), oncontextmenu: (e) => ctxMenu(e, { p }) },
            h('span.fx-ic.file', dragOf({ p }), icon('file', 17)),
            h('span.fx-name', dragOf({ p }), nameCell(p), showShop ? h('span.ptag', null, shopName(p.shop)) : null, place ? h('span.ptag', null, place) : null, open ? h('span.ptag.open', null, t('open now', 'åben nu')) : null),
            h('span.fx-mut', null, when(p.date)), h('span.fx-mut', null, p.by || '–'), h('span.fx-mut', null, String(nProducts(p.doc))),
            h('span.fx-acts', null,
              nv ? h('button.icon-btn', { title: t('Version history', 'Versionshistorik') + ' (' + (nv + 1) + ')', onclick: (e) => { e.stopPropagation(); go({ k: 'versions', no: p.shop || '', id: p.id }); } }, icon('history', 14)) : null,
              h('button.icon-btn', { title: t('Move to…', 'Flyt til…'), onclick: (e) => { e.stopPropagation(); moveMenu(picked.has('p:' + p.id) && picked.size > 1 ? pickedItems() : [{ p }], e.currentTarget); } }, icon('folder-input', 14)),
              h('button.icon-btn', { title: t('Rename (F2)', 'Omdøb (F2)'), onclick: (e) => { e.stopPropagation(); renaming = p.id; drawList(); } }, icon('edit', 14)),
              h('button.icon-btn', { title: t('Delete', 'Slet'), onclick: (e) => { e.stopPropagation(); if (picked.has('p:' + p.id) && picked.size > 1) delMany(pickedItems()); else del(p); } }, icon('trash', 14)),
              mode === 'open' && !open ? h('button.btn.sm', { onclick: (e) => { e.stopPropagation(); openIt(p); } }, t('Open', 'Åbn')) : null));
        }));
      if (!flat.length) list.append(h('.fx-empty', null, q ? t('Nothing matches "{}" here.', 'Intet matcher "{}" her.').replace('{}', q) : cur.k === 'root' ? t('No shops with projects yet.', 'Ingen butikker med projekter endnu.')
        : cur.k === 'dir' ? t('This folder is empty. Save a project here, or drag projects onto it.', 'Mappen er tom. Gem et projekt her, eller træk projekter hen på den.')
        : mode === 'save' ? t('No projects here yet. Give the project a name below.', 'Ingen projekter her endnu. Giv projektet et navn nedenfor.') : t('No projects in this folder yet. Save one with Filer → Save.', 'Ingen projekter i denne mappe endnu. Gem et med Filer → Gem.')));
      list.querySelectorAll('.fx-row').forEach((re, i) => { re.dataset.i = i; }); // row i is flat[i] (for the selection rectangle)
      const s = list.querySelector('.fx-row.sel'); if (s) s.scrollIntoView({ block: 'nearest' });
      drawFoot(r);
    }
    function drawFoot(r) {
      const n = (r.projects || []).length, nf = (r.folders || []).length, nv = (r.versions || []).length;
      const status = h('.fx-status', null, cur.k === 'versions' ? nv + ' ' + t('saves', 'gemninger')
        : (nf ? nf + ' ' + (nf === 1 ? t('folder', 'mappe') : t('folders', 'mapper')) + (n ? ' · ' : '') : '') + (n || !nf ? n + ' ' + (n === 1 ? t('project', 'projekt') : t('projects', 'projekter')) : '') + (q ? ' · ' + t('search', 'søgning') : '') + (picked.size > 1 ? ' · ' + picked.size + ' ' + t('selected', 'valgt') : ''));
      if (mode === 'save') {
        const sd = saveDir();
        foot.replaceChildren(h('label.fx-savename', null, h('span', null, t('Name', 'Navn')), nameIn),
          h('span.fx-where', null, icon(sd ? 'folder' : 'store', 13), t('in {}', 'i {}').replace('{}', sd ? label({ k: 'dir', id: sd }) : shopName(saveShop()))), h('.spacer'),
          h('button.btn', { onclick: () => (o.mode === 'save' ? close() : setMode('open')) }, t('Cancel', 'Annuller')),
          h('button.btn.primary', { onclick: doSave }, icon('download', 14), t('Save', 'Gem')));
      } else {
        foot.replaceChildren(status, h('.spacer'),
          h('button.btn', { title: t('Signed in as {}', 'Logget ind som {}').replace('{}', shopName(HP.shop())), onclick: () => { close(); Pn.switchShop(); } }, icon('store', 14), t('Change shop', 'Skift butik')),
          h('button.btn', { onclick: () => { close(); Pn.importFile(); } }, icon('upload', 14), t('Import file', 'Importér fil')),
          h('button.btn', { onclick: Pn.exportFile }, icon('download', 14), t('Export file', 'Eksportér fil')),
          h('button.btn', { onclick: () => setMode('save') }, icon('download', 14), store.doc.prj ? t('Save as…', 'Gem som…') : t('Save current…', 'Gem nuværende…')));
      }
    }
    function draw() { drawTree(); drawBar(); drawList(); }
    const setMode = (m) => { mode = m; titleEl.textContent = titleOf(); if (cur.k === 'versions' && m === 'save') go(parent(cur)); else drawList(); if (m === 'save') setTimeout(() => { nameIn.focus(); nameIn.select(); }, 20); };
    const titleOf = () => (mode === 'save' ? (store.doc.prj ? t('Save as', 'Gem som') : t('Save proposal', 'Gem tilbud')) : t('Open project', 'Åbn projekt'));
    const openIt = (p) => { close(); Pn.openProject(p); };
    const openV = (row) => { if (mode !== 'open') return; close(); if (row.v.latest) Pn.openProject(row.proj); else openVersion(row.proj, row.v); };
    // save: in the open folder; a project of that name there is replaced after asking (keeping its versions)
    function doSave() {
      const name = nameIn.value.trim(); if (!name) return nameIn.focus();
      const shop = saveShop(), dir = saveDir(), D = dirsAll(), twin = projAll().find((x) => x.name === name && (x.shop || '') === (shop || '') && dirOf(x, D) === dir);
      const done = () => { if (writeProject(name, twin ? twin.id : null, false, shop, dir)) { close(); if (o.after) o.after(); } };
      if (twin && twin.id !== store.doc.prj) HP.confirm(t('A project called "{}" already exists. Replace it?', 'Der findes allerede et projekt med navnet "{}". Erstat det?').replace('{}', name), t('Replace', 'Erstat'), done);
      else done();
    }
    // rename a project (F2): its file and, if it is open, the proposal's name; names are unique in a folder
    function rename(p, v) {
      const name = String(v || '').trim(); renaming = null;
      if (!name || name === p.name) return drawList();
      const D = dirsAll();
      if (projAll().some((x) => x.id !== p.id && x.name === name && (x.shop || '') === (p.shop || '') && dirOf(x, D) === dirOf(p, D))) { HP.toast(t('A project called "{}" already exists in that folder.', 'Der findes allerede et projekt med navnet "{}" i den mappe.').replace('{}', name), { kind: 'warn' }); return drawList(); }
      LS.set('projects', projAll().map((x) => (x.id === p.id ? Object.assign(x, { name, doc: Object.assign({}, x.doc, { name }) }) : x)));
      if (store.doc.prj === p.id) { store.doc.name = name; store.commit(); savedFor = undefined; HP.emit('doc'); }
      only({ p: projAll().find((x) => x.id === p.id) }); drawList(); list.focus();
    }
    const del = (p) => HP.confirm(t('Delete the project "{}"?', 'Slet projektet "{}"?').replace('{}', p.name), t('Delete', 'Slet'), () => {
      LS.set('projects', projAll().filter((x) => x.id !== p.id)); if (p.id === store.doc.prj) { delete store.doc.prj; syncSaved(); HP.emit('doc'); } clearSel(); draw();
    });
    // a new folder in the open one, named in place straight away
    function newDir() {
      if (!inShop()) return;
      const D = dirsAll(), here = cur.k === 'dir' ? cur.id : null, base = t('New folder', 'Ny mappe');
      let name = base, i = 2; while (kids(cur.no, here, D).some((d) => d.name === name)) name = base + ' ' + i++;
      const d = { id: HP.uid(), name, shop: cur.no, parent: here || undefined };
      D.push(d); LS.set('folders', D);
      q = ''; search.value = ''; only({ folder: dirF(d), d }); renaming = 'd:' + d.id; draw();
    }
    function renameDir(d, v) {
      const name = String(v || '').trim().replace(/[\\/]+/g, ' '); renaming = null;
      const D = dirsAll();
      if (name && name !== d.name) {
        if (kids(d.shop, dirParent(d, D), D).some((x) => x.id !== d.id && x.name === name)) HP.toast(t('A folder called "{}" already exists there.', 'Der findes allerede en mappe med navnet "{}" der.').replace('{}', name), { kind: 'warn' });
        else LS.set('folders', D.map((x) => (x.id === d.id ? Object.assign(x, { name }) : x)));
      }
      only({ folder: dirF(d), d: dirById(d.id) }); draw(); list.focus();
    }
    /* Deleting a folder that has something in it asks (2026-12-01): Slet alt deletes the folder, the folders in it and every project
       in them (it cannot be undone); Behold projekterne deletes only the folder, and what is in it moves up to the folder it lay in
       (as before); Annuller. Behold projekterne is the default button, so Enter never deletes projects. An empty folder goes at once. */
    const subtree = (ds) => { // the folders ds and every folder inside them, and the projects in all of those
      const D = dirsAll(), ids = new Set(ds.map((d) => d.id));
      for (let grew = true; grew;) { grew = false; D.forEach((x) => { if (!ids.has(x.id) && x.parent && ids.has(x.parent) && dirParent(x, D)) { ids.add(x.id); grew = true; } }); }
      return { dirs: ids, projects: projAll().filter((p) => { const f = dirOf(p, D); return f && ids.has(f); }) };
    };
    const count = (n, one, many) => n + ' ' + (n === 1 ? one : many);
    // delete folders together with everything in them
    const wipeDirs = (ds) => {
      const st = subtree(ds), gone = new Set(st.projects.map((p) => p.id));
      LS.set('projects', projAll().filter((x) => !gone.has(x.id)));
      LS.set('folders', dirsAll().filter((x) => !st.dirs.has(x.id)));
      if (gone.has(store.doc.prj)) { delete store.doc.prj; syncSaved(); HP.emit('doc'); } // the open drawing stays, as a proposal not saved
      return st;
    };
    // the question: Annuller / Behold projekterne / Slet alt
    const askDirs = (title, body, keep, wipe) => {
      const close = HP.modal({ title, size: 'sm',
        body: h('div', null, h('p', null, body), h('p.muted', null, t('Deleted projects cannot be restored.', 'Slettede projekter kan ikke gendannes.'))),
        foot: [h('button.btn', { onclick: () => close() }, t('Cancel', 'Annuller')),
          h('button.btn', { autofocus: true, onclick: () => { close(); keep(); } }, t('Keep the projects', 'Behold projekterne')),
          h('button.btn.danger', { onclick: () => { close(); wipe(); } }, t('Delete everything', 'Slet alt'))] });
    };
    const delDir = (d) => {
      const D = dirsAll(), pa = dirParent(d, D), st = subtree([d]), nf = st.dirs.size - 1, np = st.projects.length;
      const after = () => { clearSel(); if (cur.k === 'dir' && !dirById(cur.id)) { cur = at(d.shop, pa); back = back.filter((f) => f.k !== 'dir' || dirById(f.id)); fwd = []; } draw(); };
      if (!nf && !np) { dropDir(d); return after(); } // an empty folder goes without asking
      const inside = [np ? count(np, t('project', 'projekt'), t('projects', 'projekter')) : '', nf ? count(nf, t('folder', 'mappe'), t('folders', 'mapper')) : ''].filter(Boolean).join(t(' and ', ' og '));
      const where = pa ? dirById(pa, D).name : shopName(d.shop);
      askDirs(t('Delete the folder "{}"?', 'Slet mappen "{}"?').replace('{}', d.name),
        t('It holds {n}. Delete everything, or delete only the folder and move what is in it up to {w}?', 'Den indeholder {n}. Vil du slette det hele, eller kun slette mappen og flytte indholdet op i {w}?').replace('{n}', inside).replace('{w}', where),
        () => { dropDir(d); after(); },
        () => { wipeDirs([d]); HP.toast(t('Deleted: ', 'Slettet: ') + d.name + ' (' + inside + ')', { kind: 'ok' }); after(); });
    };
    // a folder out: what lay in it goes to the folder it lay in
    const dropDir = (d) => {
      const D2 = dirsAll(), pa = dirParent(d, D2);
      LS.set('folders', D2.filter((x) => x.id !== d.id).map((x) => (x.parent === d.id ? Object.assign(x, { parent: pa || undefined }) : x)));
      LS.set('projects', projAll().map((x) => (x.folder === d.id ? Object.assign(x, { folder: pa || undefined }) : x)));
    };
    // several at once: the projects are deleted; for folders with something in them, the same choice as for one folder
    const delMany = (its) => {
      if (its.length === 1) return its[0].p ? del(its[0].p) : delDir(its[0].d);
      const np = its.filter((x) => x.p).length, nd = its.length - np, dirs = its.filter((x) => x.d).map((x) => x.d);
      const what = (np ? count(np, t('project', 'projekt'), t('projects', 'projekter')) : '') + (np && nd ? t(' and ', ' og ') : '') + (nd ? count(nd, t('folder', 'mappe'), t('folders', 'mapper')) : '');
      const delProjects = () => {
        const ids = new Set(its.filter((x) => x.p).map((x) => x.p.id));
        LS.set('projects', projAll().filter((x) => !ids.has(x.id)));
        if (ids.has(store.doc.prj)) { delete store.doc.prj; syncSaved(); HP.emit('doc'); }
      };
      const after = () => { if (cur.k === 'dir' && !dirById(cur.id)) { cur = at(cur.no, null); back = back.filter((x) => x.k !== 'dir' || dirById(x.id)); fwd = []; } clearSel(); draw(); };
      const keep = () => { // the folders go (deepest first), what is in them moves up
        delProjects();
        const depth = (d) => { const D = dirsAll(); let n = 0; for (let x = d; x && dirParent(x, D); x = dirById(dirParent(x, D), D)) n++; return n; };
        dirs.sort((a, b) => depth(b) - depth(a)).forEach((d) => { const now = dirById(d.id); if (now) dropDir(now); });
        after();
      };
      const st = subtree(dirs), inner = st.projects.filter((p) => !its.some((x) => x.p && x.p.id === p.id)).length, innerDirs = st.dirs.size - dirs.length;
      if (!inner && !innerDirs) return HP.confirm(t('Delete {}?', 'Slet {}?').replace('{}', what), t('Delete', 'Slet'), keep); // the folders are empty
      const inside = [inner ? count(inner, t('project', 'projekt'), t('projects', 'projekter')) : '', innerDirs ? count(innerDirs, t('folder', 'mappe'), t('folders', 'mapper')) : ''].filter(Boolean).join(t(' and ', ' og '));
      askDirs(t('Delete {}?', 'Slet {}?').replace('{}', what),
        (dirs.length === 1 ? t('The folder holds {n} more. Delete everything, or keep what is in the folder (it moves up)?', 'Mappen indeholder {n} mere. Vil du slette det hele, eller beholde indholdet af mappen (det flyttes op)?')
          : t('The folders hold {n} more. Delete everything, or keep what is in the folders (it moves up)?', 'Mapperne indeholder {n} mere. Vil du slette det hele, eller beholde indholdet af mapperne (det flyttes op)?')).replace('{n}', inside),
        keep, () => { delProjects(); wipeDirs(dirs); after(); });
    };
    // a copy of a project in the same folder: "<name> (kopi)", without its older versions
    const dupProject = (p) => {
      const all = projAll(), D = dirsAll(), base = p.name + ' ' + t('(copy)', '(kopi)');
      let name = base, i = 2; while (all.some((x) => x.name === name && (x.shop || '') === (p.shop || '') && dirOf(x, D) === dirOf(p, D))) name = base + ' ' + i++;
      const id = HP.uid(), e = Object.assign(JSON.parse(JSON.stringify(p)), { id, name, date: Date.now(), versions: [], by: (HP.seller() && HP.seller().name) || p.by || '' });
      e.doc = Object.assign(e.doc, { name, prj: id });
      all.push(e); if (!LS.set('projects', all)) return HP.toast(t('Browser storage is full. Export the project as a file instead.', 'Browserens lager er fuldt. Eksportér projektet som fil i stedet.'), { kind: 'error' });
      only({ p: e }); draw();
    };
    const exportProject = (p) => download(fileName(p.name), JSON.stringify({ app: 'hifi-planner', v: 2, doc: Object.assign({}, p.doc, { prj: undefined }), plan: p.plan || null }), 'application/octet-stream');
    // right-click: a menu for the row (for all the selected rows when it is one of them), or for the open folder on empty space
    function ctxMenu(e, r) {
      e.preventDefault(); e.stopPropagation();
      if (r && !isSel(r)) { only(r); drawList(); }
      const x = e.clientX, y = e.clientY, n = picked.size, its = r ? pickedItems() : [];
      let E;
      if (!r) E = [inShop() && { label: t('New folder', 'Ny mappe'), icon: 'folder-plus', key: 'Ctrl+Alt+N', fn: newDir },
        flat.length && { label: t('Select all', 'Markér alle'), icon: 'check', key: 'Ctrl+A', fn: selectAll },
        mode === 'open' && cur.k !== 'versions' && { label: store.doc.prj ? t('Save as… here', 'Gem som… her') : t('Save current here…', 'Gem nuværende her…'), icon: 'download', fn: () => setMode('save') }];
      else if (n > 1) E = [{ head: n + ' ' + t('selected', 'valgt') },
        its.length && { label: t('Move to…', 'Flyt til…'), icon: 'folder-input', fn: () => moveMenu(its, x, y) },
        'sep', its.length && { label: t('Delete', 'Slet'), icon: 'trash', danger: true, key: 'Delete', fn: () => delMany(its) }];
      else if (r.v) E = [mode === 'open' && { label: t('Open', 'Åbn'), icon: 'folder-open', fn: () => openV(r) }];
      else if (r.d) E = [{ label: t('Open', 'Åbn'), icon: 'folder-open', key: 'Enter', fn: () => go(r.folder) },
        { label: t('Rename', 'Omdøb'), icon: 'edit', key: 'F2', fn: () => { renaming = 'd:' + r.d.id; drawList(); } },
        { label: t('Move to…', 'Flyt til…'), icon: 'folder-input', fn: () => moveMenu(its, x, y) },
        'sep', { label: t('Delete', 'Slet'), icon: 'trash', danger: true, key: 'Delete', fn: () => delDir(r.d) }];
      else if (r.folder) E = [{ label: t('Open', 'Åbn'), icon: 'folder-open', key: 'Enter', fn: () => go(r.folder) }];
      else if (r.p) E = [mode === 'open' ? { label: t('Open', 'Åbn'), icon: 'folder-open', key: 'Enter', fn: () => openIt(r.p) } : { label: t('Save over this project', 'Gem oven i dette projekt'), icon: 'download', fn: () => { nameIn.value = r.p.name; doSave(); } },
        (r.p.versions || []).length && { label: t('Version history', 'Versionshistorik'), icon: 'history', fn: () => go({ k: 'versions', no: r.p.shop || '', id: r.p.id }) },
        'sep', { label: t('Rename', 'Omdøb'), icon: 'edit', key: 'F2', fn: () => { renaming = r.p.id; drawList(); } },
        { label: t('Duplicate', 'Duplikér'), icon: 'copy', fn: () => dupProject(r.p) },
        { label: t('Move to…', 'Flyt til…'), icon: 'folder-input', fn: () => moveMenu(its, x, y) },
        { label: t('Export file', 'Eksportér fil'), icon: 'download', fn: () => exportProject(r.p) },
        'sep', { label: t('Delete', 'Slet'), icon: 'trash', danger: true, key: 'Delete', fn: () => del(r.p) }];
      E = (E || []).filter(Boolean); if (E.length) HP.menu(x, y, E);
    }
    // keyboard, as in a folder window
    const onKey = (e) => {
      if (e.target.classList.contains('fx-rename')) return;
      const inField = e.target === search || e.target === nameIn;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); return mode === 'save' ? doSave() : setMode('save'); } // Ctrl+S in the window: save here
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); if (!search.disabled) { search.focus(); search.select(); } return; }
      if ((e.ctrlKey || e.metaKey) && e.altKey && e.code === 'KeyN') { e.preventDefault(); return newDir(); } // (Ctrl+Shift+N is the browser's own)
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (e.target === nameIn) return; e.preventDefault(); if (!flat.length) return;
        const i = flat.findIndex((x) => keyOf(x) === keyOf(cursor)), nx = flat[Math.max(0, Math.min(flat.length - 1, i < 0 ? 0 : i + (e.key === 'ArrowDown' ? 1 : -1)))];
        pick(nx, e.shiftKey ? { shiftKey: true } : null); return; // Shift+arrows: a range
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && !inField) { e.preventDefault(); return selectAll(); }
      if (e.key === 'Enter' && e.target !== nameIn) { const s = (picked.size === 1 && [...picked.values()][0]) || (e.target === search && flat.length === 1 ? flat[0] : null); if (!s) return; e.preventDefault(); enter(s); return; }
      if (inField) return;
      const one = picked.size === 1 ? [...picked.values()][0] : null;
      if (e.key === 'Backspace') { e.preventDefault(); up(); }
      else if (e.key === 'F2' && one && one.p) { e.preventDefault(); renaming = one.p.id; drawList(); }
      else if (e.key === 'F2' && one && one.d) { e.preventDefault(); renaming = 'd:' + one.d.id; drawList(); }
      else if (e.key === 'Delete' && picked.size) { const its = pickedItems(); if (its.length) { e.preventDefault(); delMany(its); } }
    };
    const body = h('.fx', { onkeydown: onKey },
      h('.fx-bar', null, h('.fx-nav', null, bBack, bFwd, bUp), crumbs, bNew, h('label.fx-searchbox', null, icon('search', 14), search)),
      h('.fx-main', null, tree, list), foot);
    const close = HP.modal({ title: titleOf(), size: 'lg.fxw', flush: true, body });
    const titleEl = body.closest('.modal').querySelector('.modal-head h2');
    draw();
    setTimeout(() => (mode === 'save' ? (nameIn.focus(), nameIn.select()) : list.focus()), 40);
  }
  Pn.projects = () => explorer({ mode: 'open' });
  // the top bar's name field may still be being typed in: take its name first, so the window shows it
  // after: run once the drawing is saved in the window (the Gem tilbud? question before closing), not if it is cancelled
  Pn.saveAs = (after) => { if (document.activeElement && document.activeElement.classList.contains('docname')) document.activeElement.blur(); explorer({ mode: 'save', after: typeof after === 'function' ? after : null }); };
  // a project's versions: its folder in the project window
  Pn.versions = (p) => {
    p = p || projOf(store.doc.prj); if (!p) return HP.toast(t('Save the proposal as a project first.', 'Gem tilbuddet som projekt først.'), { kind: 'warn' });
    explorer({ mode: 'open', at: { k: 'versions', no: p.shop || '', id: p.id } });
  };

  /* ---------- how old the prices are (the warning chip in the top bar) ---------- */
  Pn.priceAge = () => {
    const status = h('p.muted');
    const close = HP.modal({ title: t('Prices are {} old', 'Priserne er {} gamle').replace('{}', HP.pricesAgeText()), size: 'sm',
      body: [h('p', null, t('HiFi Planner read the prices from hifiklubben.dk {}. They are normally read every hour.', 'HiFi Planner hentede priserne fra hifiklubben.dk {}. De hentes normalt hver time.').replace('{}', HP.pricesStamp())),
        h('p', null, t('Until newer prices are in, campaign prices are not shown: every product shows its normal price, so no ended campaign is promised to a customer. Always check the price in the till before you promise it.', 'Indtil nyere priser er hentet, vises kampagnepriser ikke: alle varer står til normalpris, så en udløbet kampagne aldrig bliver lovet til en kunde. Tjek altid prisen i kassen, før du lover den.')),
        status],
      foot: [HP.isAdmin() && HP.editor && HP.editor.runPriceSync ? h('button.btn', { onclick: async () => { status.textContent = '…'; status.textContent = await HP.editor.runPriceSync(); } }, icon('rotate', 14), t('Read the prices now', 'Hent priserne nu')) : null,
        h('button.btn', { onclick: async () => { status.textContent = '…'; const got = await HP.checkCatalogue(); status.textContent = got ? '' : t('No newer prices yet.', 'Ingen nyere priser endnu.'); if (got) close(); } }, t('Check again', 'Tjek igen')),
        h('button.btn.primary', { onclick: () => close() }, t('OK', 'OK'))] });
  };

  /* ---------- Historik: the undo steps as a list ----------
     Each step is named by comparing the drawing before and after it (added, deleted, moved, connected, cable, price…). */
  const KINDS = { text: ['text', 'tekst'], prices: ['price list', 'prisliste'], legend: ['legend', 'signaturforklaring'], plan: ['floor plan', 'plantegning'], zone: ['room', 'rum'], run: ['cable run', 'kabeltræk'], symbol: ['symbol', 'symbol'] };
  const itemName = (it) => {
    if (it.kind === 'product') { const p = cat.get(it.pid); return p ? C().cardName(p, it) : it.pid; }
    if (it.kind === 'mark') { try { return C().markTitle(it.k); } catch (e) { return t('mark', 'mærke'); } }
    const k = KINDS[it.kind]; return k ? t(k[0], k[1]) : t('item', 'element');
  };
  const namesOf = (xs) => xs.length === 1 ? itemName(xs[0]) : xs.length + ' ' + t('items', 'elementer');
  const strip = (o, keys) => { const c = Object.assign({}, o); keys.forEach((k) => delete c[k]); return JSON.stringify(c); };
  const POS = ['x', 'y'], SIZE = ['w', 'h'];
  Pn.stepLabel = (a, b) => {
    const A = new Map(a.items.map((i) => [i.id, i])), B = new Map(b.items.map((i) => [i.id, i]));
    const added = b.items.filter((i) => !A.has(i.id)), removed = a.items.filter((i) => !B.has(i.id));
    if (a.prj !== b.prj && b.prj) return [t('Opened "{}"', 'Åbnede "{}"').replace('{}', b.name || ''), 'folder'];
    if (removed.length && !b.items.length && a.items.length > 1) return [t('Cleared the canvas', 'Ryddede lærredet'), 'eraser'];
    if (added.length && removed.length && !b.items.some((i) => A.has(i.id))) return [t('Opened another proposal', 'Åbnede et andet tilbud'), 'folder'];
    if (added.length && !removed.length) return [t('Added', 'Tilføjede') + ' ' + namesOf(added), 'plus'];
    if (removed.length && !added.length) return [t('Deleted', 'Slettede') + ' ' + namesOf(removed), 'trash'];
    if (added.length) return [t('Changed', 'Ændrede') + ' ' + namesOf(added), 'edit'];
    const AC = new Map((a.conns || []).map((c) => [c.id, c])), BC = new Map((b.conns || []).map((c) => [c.id, c]));
    const cAdd = (b.conns || []).filter((c) => !AC.has(c.id)), cDel = (a.conns || []).filter((c) => !BC.has(c.id));
    const end = (doc, c) => { const i = doc.items.find((x) => x.id === c.a.item), j = doc.items.find((x) => x.id === c.b.item); return (i ? itemName(i) : '?') + ' → ' + (j ? itemName(j) : '?'); };
    if (cAdd.length === 1 && !cDel.length) return [t('Connected', 'Forbandt') + ' ' + end(b, cAdd[0]), 'cable'];
    if (cDel.length && !cAdd.length) return [cDel.length === 1 ? t('Removed the cable', 'Fjernede kablet') + ' ' + end(a, cDel[0]) : cDel.length + ' ' + t('connections removed', 'forbindelser fjernet'), 'cable'];
    if (cAdd.length || cDel.length) return [t('Changed connections', 'Ændrede forbindelser'), 'cable'];
    const changed = b.items.filter((i) => JSON.stringify(i) !== JSON.stringify(A.get(i.id)));
    if (changed.length) {
      const other = changed.filter((i) => strip(i, POS.concat(SIZE)) !== strip(A.get(i.id), POS.concat(SIZE)));
      if (!other.length) return changed.every((i) => strip(i, SIZE) !== strip(A.get(i.id), SIZE)) ? [t('Moved', 'Flyttede') + ' ' + namesOf(changed), 'move'] : [t('Resized', 'Ændrede størrelse på') + ' ' + namesOf(changed), 'fit'];
      if (other.length === 1 && other[0].kind === 'product' && other[0].pid !== A.get(other[0].id).pid) return [t('Replaced with', 'Udskiftede med') + ' ' + itemName(other[0]), 'swap'];
      if (other.length === 1 && other[0].kind === 'text') return [t('Edited the text', 'Redigerede teksten'), 'text'];
      return [t('Changed', 'Ændrede') + ' ' + namesOf(other), 'edit'];
    }
    const cc = (b.conns || []).filter((c) => JSON.stringify(c) !== JSON.stringify(AC.get(c.id)));
    if (cc.length === 1 && (cc[0].cable !== AC.get(cc[0].id).cable || cc[0].lv !== AC.get(cc[0].id).lv || cc[0].m !== AC.get(cc[0].id).m)) { const p = cc[0].cable && cat.get(cc[0].cable); return [t('Cable', 'Kabel') + ': ' + (p ? p.name : t('none', 'intet')), 'cable']; }
    if (cc.length) return [t('Moved a cable', 'Flyttede et kabel'), 'cable'];
    if (a.name !== b.name) return [t('Renamed to "{}"', 'Omdøbte til "{}"').replace('{}', b.name || ''), 'edit'];
    if (JSON.stringify(a.pr) !== JSON.stringify(b.pr)) return [t('Price adjustments', 'Prisjusteringer'), 'tag'];
    if (JSON.stringify(a.po || null) !== JSON.stringify(b.po || null)) return [t('Turned a page', 'Drejede en side'), 'rotate'];
    if (a.orient !== b.orient) return ['A4 ' + (b.orient === 'portrait' ? t('portrait', 'stående') : t('landscape', 'liggende')), 'rotate'];
    if (a.pages !== b.pages) return [t('Pages', 'Sider') + ': ' + b.pages, 'page'];
    if (a.ci !== b.ci) return [t('CI mode', 'CI-tilstand') + (b.ci ? t(' on', ' til') : t(' off', ' fra')), 'plan'];
    if (a.cardScale !== b.cardScale) return [t('Card size', 'Kortstørrelse') + ' ' + Math.round((b.cardScale || 1) * 100) + '%', 'scale'];
    if (a.prj !== b.prj) return [t('Saved as a project', 'Gemt som projekt'), 'download'];
    return [t('Change', 'Ændring'), 'edit'];
  };
  Pn.history = (anchor) => {
    const tl = store.timeline(), N = 30, lo = Math.max(0, tl.cur - N + 1), hi = Math.min(tl.states.length - 1, tl.cur + 8), docs = [];
    const doc = (j) => docs[j] || (docs[j] = JSON.parse(tl.states[j].s));
    const time = (ms) => new Date(ms).toLocaleTimeString(HP.locale(), { hour: '2-digit', minute: '2-digit' });
    const rows = [];
    for (let j = hi; j >= lo; j--) {
      const [label, ic] = j === 0 ? [t('Start', 'Start'), 'page'] : Pn.stepLabel(doc(j - 1), doc(j));
      rows.push({ label, icon: ic, on: j === tl.cur, note: j === tl.cur ? t('now', 'nu') : time(tl.states[j].t), dim: j > tl.cur, fn: () => store.goTo(j) });
    }
    const r = anchor.getBoundingClientRect();
    HP.menu(r.left, r.bottom + 6, [{ head: t('History', 'Historik') + (lo > 0 ? ' · ' + t('latest {}', 'seneste {}').replace('{}', N) : '') }, ...rows], anchor);
  };

  /* ---------- share link ---------- */
  /* ---------- sharing: colleagues and customers kept apart (2026-11-25) ----------
     Del med kollega (Ctrl+Shift+L): a link that opens an editable copy of the canvas in HiFi Planner, for a colleague.
     Send til kunden: the customer's link, read only on any phone without logging in (the same page as the QR code on the cover).
     Two menu groups, two dialogs, each with its own colour and words, so a colleague's link never goes to a customer by mistake. */
  const shareNotes = (forCustomer) => {
    const drafts = store.doc.items.some((i) => i.kind === 'product' && cat.draft.products[i.pid]);
    return [!forCustomer && store.doc.items.some((i) => i.kind === 'plan') && h('.note-box', null, icon('warn', 15), t('The floor plan image is not included in links. Use Filer → Export file to send it.', 'Plantegningen er ikke med i links. Brug Filer → Eksportér fil for at sende den.')),
      drafts && h('.note-box', null, icon('warn', 15), t('This canvas uses products you have not published yet. They will show as unknown for others until you publish.', 'Lærredet bruger produkter, du ikke har udgivet endnu. De vises som ukendte for andre, indtil du udgiver.')),
      !forCustomer && location.protocol === 'file:' && h('.note-box', null, icon('warn', 15), t('You are running the planner from a local file, so this link only works on this PC. Links from the online version work everywhere.', 'Du kører planneren fra en lokal fil, så linket virker kun på denne PC. Links fra onlineversionen virker overalt.'))];
  };
  const linkRow = (url, label, onCopy) => {
    const input = h('input', { value: url, readOnly: true, onfocus: () => input.select() });
    const copy = async () => { try { await navigator.clipboard.writeText(url); } catch (e) { input.select(); document.execCommand('copy'); } onCopy(); };
    setTimeout(() => input.select(), 60);
    return h('.row', null, input, h('button.btn.primary', { onclick: copy }, icon('copy', 14), label));
  };
  const emptyCanvas = () => { if (store.doc.items.length) return false; HP.toast(t('The canvas is empty. Add something first.', 'Lærredet er tomt. Tilføj noget først.'), { kind: 'warn' }); return true; };
  Pn.shareColleague = async () => {
    if (emptyCanvas()) return;
    const url = await HP.share.url();
    HP.modal({ title: t('Share with a colleague', 'Del med en kollega'), size: 'md',
      body: [h('.share-who.colleague', null, icon('users', 15), h('b', null, t('For colleagues only', 'Kun til kolleger')), h('span', null, t('opens an editable copy in HiFi Planner', 'åbner en kopi, der kan redigeres, i HiFi Planner'))),
        linkRow(url, t('Copy link', 'Kopiér link'), () => HP.toast(t('Colleague link copied', 'Kollegalink kopieret'), { kind: 'ok' })),
        h('p.muted', null, t('A colleague who opens the link in HiFi Planner gets a copy of this canvas: products, cables, notes and page setup, to carry on with. The whole proposal is inside the link itself, so nothing is uploaded, and later changes need a new link. Never send this link to a customer: use Send to the customer.', 'En kollega, der åbner linket i HiFi Planner, får en kopi af lærredet: produkter, kabler, noter og sideopsætning, til at arbejde videre med. Hele tilbuddet ligger i selve linket, så intet uploades, og senere ændringer kræver et nyt link. Send aldrig dette link til en kunde: brug Send til kunden.')),
        ...shareNotes(false)] });
  };
  Pn.share = Pn.shareColleague; // the old name (Ctrl+Shift+L, the canvas menu)
  Pn.shareCustomer = () => HP.cover.dialog(); // everything for the customer is in the Send til kunden dialog (js/cover.js)

  /* ---------- help ---------- */
  Pn.help = () => {
    const k = (x) => h('kbd', null, x);
    const li = (...x) => h('li', null, ...x);
    const close = HP.modal({ title: t('Help', 'Hjælp'), size: 'lg',
      body: h('.help', null,
        h('.help-top', null, h('button.btn.primary', { onclick: () => { close(); HP.tour.start(); } }, icon('play', 14), t('Start guided tour', 'Start guidet rundvisning')),
          HP.config.feedbackUrl && h('a.btn', { href: HP.config.feedbackUrl, target: '_blank', rel: 'noopener' }, t('Send feedback', 'Send feedback')),
          HP.config.supportPhone && h('span.muted', null, t('Urgent support: ', 'Akut support: ') + 'Tlf. ' + HP.config.supportPhone)),
        h('.note-box', null, icon('warn', 15), (HP.priceSyncText() ? HP.priceSyncText() + '. ' : '') + t('Prices are not updated in real time. Never rely on the price list alone; check the till system.', 'Priser opdateres ikke i realtid. Stol aldrig kun på prislisten; tjek kassesystemet.')),
        matchMedia('(pointer: coarse)').matches && h('div', null, h('h3', null, t('Touch screen (phone and iPad)', 'Touchskærm (telefon og iPad)')), h('ul', null,
          li(t('Products button (top left) opens the product list. Tap a product to add it; hold it, then drag, to place it exactly.', 'Knappen Produkter (øverst til venstre) åbner produktlisten. Tryk på et produkt for at tilføje det; hold på det og træk for at placere det præcist.')),
          li(t('One finger on empty canvas moves around. Two fingers pinch to zoom and move.', 'Én finger på tomt lærred flytter rundt. To fingre knibes for at zoome og flytte.')),
          li(t('Hold a product, cable or empty spot to open the menu (the right-click menu on a computer). Hold on empty canvas and drag to select several things.', 'Hold på et produkt, et kabel eller et tomt sted for at åbne menuen (højrekliksmenuen på en computer). Hold på tomt lærred og træk for at markere flere ting.')),
          li(t('Cables: tap an output dot, then an input dot. Zoom in first so the dots are easy to hit.', 'Kabler: tryk på en udgangsprik og derefter en indgangsprik. Zoom ind først, så prikkerne er nemme at ramme.')),
          li(t('On a phone, the ⋯ button holds everything that does not fit in the top bar.', 'På en telefon findes alt det, der ikke er plads til i topbjælken, under knappen ⋯.')))),
        h('.cols', null,
          h('div', null, h('h3', null, t('Build a system', 'Byg et system')), h('ul', null,
            li(t('Drag a product from the list onto the canvas, or click it to add it in the middle.', 'Træk et produkt fra listen ind på lærredet, eller klik for at tilføje det i midten.')),
            li(t('Drag from an output dot (right side) to an input dot (left side) to draw a cable. You can also click one dot, then the other.', 'Træk fra en udgangsprik (højre side) til en indgangsprik (venstre side) for at trække et kabel. Du kan også klikke på én prik og derefter den anden.')),
            li(t('Dot and wire colours show the connector type. A dashed wire with a warning means the two connectors do not match.', 'Farven på prikker og ledninger viser stiktypen. En stiplet ledning med advarsel betyder, at de to stik ikke passer sammen.')),
            li(t('Click a wire to select it; double-click it (or press Enter) to choose a cable. Matching cables are listed first. Drag a wire sideways to tidy its route.', 'Klik på en ledning for at markere den; dobbeltklik på den (eller tryk Enter) for at vælge et kabel. Passende kabler vises først. Træk en ledning sidelæns for at rydde op i føringen.')),
            li(t('Click a card image to flip between front and back. Double-click it (or press Alt+I) to inspect it full screen, e.g. to show a customer the rear panel. Zooming in on the canvas also loads sharper images.', 'Klik på et kortbillede for at skifte mellem for- og bagside. Dobbeltklik på det (eller tryk Alt+I) for at se det i fuld skærm, fx for at vise en kunde bagpanelet. Når du zoomer ind på lærredet, hentes også skarpere billeder.')),
            li(t('Select a card and press Replace (or drop another product on top of it) to swap the product and keep its cables.', 'Markér et kort og tryk Udskift (eller slip et andet produkt oven på det) for at skifte produktet og beholde kablerne.')),
            li(t('The round badges on a card show Bluetooth and WiFi. Variants: colours are dots on the image (one click to switch); sizes, models and lengths are a label on the image that lists them all (also Alt+C). The price list follows the chosen variant.', 'De runde mærker på et kort viser Bluetooth og WiFi. Varianter: farver er prikker på billedet (ét klik for at skifte); størrelser, modeller og længder er en etiket på billedet, der viser dem alle (også Alt+C). Prislisten følger den valgte variant.')))),
          h('div', null, h('h3', null, t('Proposal & print', 'Tilbud & print')), h('ul', null,
            li(t('The frame on the canvas is an A4 page. What is inside the frame is what gets printed. Add pages with the + on the right.', 'Rammen på lærredet er en A4-side. Det, der ligger inden for rammen, bliver printet. Tilføj sider med + til højre.')),
            li(t('Send to the customer (the orange button, Ctrl+P) has everything for the customer: print or save as PDF with the cover and QR code, and the customer\'s link. Choose "Save as PDF" in the print dialog to email the proposal.', 'Send til kunden (den orange knap, Ctrl+P) har alt til kunden: print eller gem som PDF med forside og QR-kode, og kundens link. Vælg "Gem som PDF" i printdialogen for at maile tilbuddet.')),
            li(t('Price list adds a movable list with all products, cables and the total.', 'Prisliste tilføjer en flytbar liste med alle produkter, kabler og total.')),
            li(t('Text adds a note. Drag the top edge to move it, the corner to resize.', 'Tekst tilføjer en note. Træk i den øverste kant for at flytte, hjørnet for at ændre størrelse.')),
            li(t('Cards − / + makes all product cards smaller or larger relative to the A4 page, so bigger systems fit on one page.', 'Kort − / + gør alle produktkort mindre eller større i forhold til A4-siden, så større systemer kan være på én side.')),
            li(t('The eraser in the top bar clears the canvas. You can undo it.', 'Viskelæderet i topbjælken rydder lærredet. Det kan fortrydes.')),
            li(t('Select a card or mark and switch off "In price list" to leave it out of the prices, for example the cards of a wiring diagram when the floor plan already counts the products.', 'Markér et kort eller mærke og slå "I prislisten" fra for at udelade det af priserne, f.eks. kortene i et tilslutningsdiagram, når plantegningen allerede tæller produkterne.')),
            li(t('CI mode is for floor plans. Upload a plan (JPG, PNG or PDF), then click a product and click on the plan once per speaker: each product gets a lettered mark (A, B, C…). Esc or right-click stops placing. The legend lists every mark with its quantity.', 'CI-tilstand er til plantegninger. Upload en plan (JPG, PNG eller PDF), klik på et produkt, og klik på planen én gang pr. højtaler: hvert produkt får et mærke med bogstav (A, B, C…). Esc eller højreklik stopper placeringen. Signaturforklaringen viser alle mærker med antal.')),
            li(t('The bar in CI mode also has symbols for rack, router, TV, listening position, volume control and cable outlet. Switch CI mode off to add normal product cards, for example a wiring diagram on page 2; cards show the same letter as their marks. Room gives a subtotal per room in the price list; Scale and Cable give cable lengths in metres and add the cable to the prices.', 'Bjælken i CI-tilstand har også symboler for rack, router, TV, lytteposition, volumenkontrol og kabeludtag. Slå CI-tilstand fra for at tilføje almindelige produktkort, f.eks. et tilslutningsdiagram på side 2; kortene viser samme bogstav som deres mærker. Rum giver en subtotal pr. rum i prislisten; Målestok og Kabel giver kabellængder i meter og lægger kablet til priserne.')),
            li(t('Projects saves proposals in this browser and exports them as files.', 'Projekter gemmer tilbud i denne browser og eksporterer dem som filer.')),
            li(t('Filer → Share with a colleague copies a link that opens an editable copy of this canvas on any PC. Never send a colleague link to a customer: anything for the customer goes through Send to the customer.', 'Filer → Del med kollega kopierer et link, der åbner en kopi af lærredet, som kan redigeres, på enhver PC. Send aldrig et kollegalink til en kunde: alt til kunden går gennem Send til kunden.'))))),
        h('h3', null, t('Search', 'Søgning')),
        h('p', null, t('Search by model, brand, SKU, category, port name (e.g. "HDMI eARC", "PHONO IN") or "bluetooth" / "wifi". Combine words with spaces. The customer\'s own gear or something we do not sell (a TV, a game console, "playstation", "apple tv"): the Generic tab, or just search for it.', 'Søg på model, brand, SKU, kategori, portnavn (fx "HDMI eARC", "PHONO IN") eller "bluetooth" / "wifi". Kombinér ord med mellemrum. Kundens eget udstyr eller noget vi ikke sælger (et TV, en spillekonsol, "playstation", "apple tv"): fanen Generisk, eller søg bare efter det.')),
        h('h3', null, t('Keyboard', 'Tastatur')),
        h('p.muted', null, t('Right-click anywhere on the canvas for a menu with all actions and their shortcuts.', 'Højreklik hvor som helst på lærredet for en menu med alle handlinger og deres genveje.')),
        h('.keys', null, [[['Del'], t('Delete selection', 'Slet markering')], [['Ctrl', 'Z'], t('Undo', 'Fortryd')], [['Ctrl', 'Y'], t('Redo', 'Annuller fortryd')], [['Ctrl', 'C'], t('Copy', 'Kopiér')], [['Ctrl', 'V'], t('Paste', 'Indsæt')], [['Ctrl', 'D'], t('Duplicate', 'Dublér')], [['Ctrl', 'S'], t('Save', 'Gem')], [['Ctrl', 'Shift', 'S'], t('Save as', 'Gem som')], [['Ctrl', 'O'], t('Open project', 'Åbn projekt')], [['Ctrl', 'Shift', 'L'], t('Share with a colleague', 'Del med en kollega')], [['Ctrl', 'P'], t('Print / PDF', 'Print / PDF')], [['Ctrl', 'A'], t('Select all', 'Markér alt')],
          [[t('Type', 'Skriv')], t('Search products (anywhere on the canvas)', 'Søg produkter (hvor som helst på lærredet)')], [['Enter'], t('In the search: add the highlighted result (the first one, or pick with ↓/↑)', 'I søgningen: tilføj det markerede resultat (det første, eller vælg med ↓/↑)')], [['Shift', 'Enter'], t('In the search: open the Katalog with it', 'I søgningen: åbn Katalog med den')], [['Alt', 'K'], t('Open the Katalog', 'Åbn Katalog')],
          [['Alt', 'T'], t('Add text', 'Tilføj tekst')], [['Alt', '1'], t('Overview: everything on the canvas', 'Oversigt: alt på lærredet')], [['Alt', 'R'], t('Replace selected card', 'Udskift markeret kort')], [['Alt', 'B'], t('Flip front/back', 'Vend for/bag')], [['Alt', 'C'], t('Variant', 'Variant')], [['Alt', 'I'], t('Inspect image', 'Se billedet nærmere')], [['Alt', 'L'], t('Lock floor plan', 'Lås plantegning')], [[']'], t('Bring to front', 'Placér forrest')], [['['], t('Send to back', 'Placér bagerst')],
          [['Shift', '1'], t('Fit to window', 'Tilpas til vindue')], [['F3'], t('Price list', 'Prisliste')], [['/'], t('Search products', 'Søg produkter')], [[t('Drag', 'Træk')], t('Box select (Shift adds)', 'Markér med boks (Shift tilføjer)')], [[t('Right-drag', 'Højretræk')], t('Pan', 'Panorér')],
          [['←↑↓→'], t('Nudge selection', 'Flyt markering')], [[t('Scroll', 'Scroll')], 'Zoom'], [[t('Middle button', 'Midterknap'), t('drag', 'træk')], t('Pan', 'Panorér')], [['Space', t('drag', 'træk')], t('Pan', 'Panorér')], [['Ctrl', 'S'], t('Projects', 'Projekter')], [['Ctrl', 'Shift', 'S'], t('Share link', 'Del link')], [['Ctrl', 'P'], 'Print / PDF'], [['Esc'], t('Cancel', 'Annullér')]]
          .map(([keys, label]) => h('.key', null, h('span', null, keys.map(k)), label))),
        h('h3', null, t('Categories', 'Kategorier')),
        h('.cattree', null, HP.CAT_TREE.map(([g, subs]) => h('details', null, h('summary', null, HP.catLabel(g)), h('ul', null, subs.map((s) => h('li', null, HP.catLabel(s)))))))) });
  };

  /* ---------- statistics (admin): Umami's read-only share page, embedded ----------
     Umami Cloud's free plan has no API, so the modal shows the website's share URL (Umami → the website → Edit → Share URL, with
     Realtime and Events ticked). The link is kept in this browser only (anyone with it can read the statistics). If Umami does
     not allow being shown inside another page, the frame stays empty: "Åbn i ny fane" opens the same page. */
  /* ---------- Oversigt: what is on the canvas, like layers in Photoshop ----------
     Topmost first. Click selects (Ctrl/⌘ adds, Shift selects a range), double-click zooms to it, hovering outlines it on the canvas,
     right-click opens its menu, dragging a row up or down changes what lies on top. A CI mark letter is one row (all its marks).
     Each row: its price (click: Prisjusteringer), hide (not drawn, printed or priced while hidden), "in the price list", delete.
     Right-click a row that is part of the selection: the menu for the whole selection, as on the canvas. Alt+1 or Oversigt in the
     top bar; open by default. */
  let layersEl = null;
  Pn.layersOpen = () => !!(rpEl && !rpEl.hidden && !rpEl._closing);
  // Oversigt now lives in the right panel (Pn.rpanel): Alt+1 and the top bar button show or hide the panel
  Pn.layers = (on) => Pn.rpanel(on);
  let drawLayers = () => {};
  // a side panel section's header folds it up or out when clicked anywhere (buttons in it keep their own job), or with Enter / Space
  const foldHead = (k) => ({ tabIndex: 0, role: 'button', title: t('Fold up / out', 'Fold sammen / ud'),
    onclick: (e) => { if (!e.target.closest('button, input, label')) Pn.rpFold(k); },
    onkeydown: (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); Pn.rpFold(k); } } });
  function buildLayers() {
    const list = h('.ly-list'), count = h('span.ly-n'), bulk = h('.ly-bulk', { hidden: true });
    layersEl = h('aside#layers', { hidden: true },
      h('.ly-head.rp-tog', foldHead('ov'), icon('layers', 15), h('b', null, t('Overview', 'Oversigt')), count, h('span.rp-chev.ly-fold', null, icon('down', 12))),
      bulk, list);
    /* several rows selected (Ctrl/⌘-click, Shift-click): a bar over the list hides / shows them all, takes them in or out of the
       price list, or deletes them; the eye and the tag on a selected row do the same for the whole selection (2026-11-28) */
    const HIDEABLE = (x) => x && !['plan', 'prices', 'legend'].includes(x.kind), PRICEABLE = (x) => x && (x.kind === 'product' || x.kind === 'mark');
    const selItems = () => [...store.sel].map((id) => store.item(id)).filter(Boolean);
    const setNp = (ids, on) => { ids.map((id) => store.item(id)).filter(PRICEABLE).forEach((x) => { if (on) x.np = 1; else delete x.np; }); store.commit(); };
    const drawBulk = () => {
      const its = selItems(), hs = its.filter(HIDEABLE), ps = its.filter(PRICEABLE);
      bulk.hidden = its.length < 2; if (bulk.hidden) return;
      const allHid = hs.length && hs.every((x) => x.hid), allNp = ps.length && ps.every((x) => x.np);
      bulk.replaceChildren(h('span.ly-bulk-n', null, its.length + ' ' + t('selected', 'valgt')), h('.spacer'),
        hs.length ? h('button.btn.sm', { title: allHid ? t('Show them all', 'Vis dem alle') : t('Hide them all: not drawn, printed or priced', 'Skjul dem alle: tegnes, printes og prissættes ikke'), onclick: () => C().setHidden(hs.map((x) => x.id), !allHid, true) }, icon(allHid ? 'eye' : 'eyeoff', 13), allHid ? t('Show', 'Vis') : t('Hide', 'Skjul')) : null,
        ps.length ? h('button.btn.sm', { title: allNp ? t('Count them all in the price list', 'Tæl dem alle med i prislisten') : t('Leave them all out of the price list', 'Udelad dem alle af prislisten'), onclick: () => setNp(ps.map((x) => x.id), !allNp) }, icon('tag', 13), allNp ? t('In price list', 'I prislisten') : t('Out of price list', 'Ud af prislisten')) : null,
        h('button.icon-btn.sm', { title: t('Delete them all', 'Slet dem alle'), onclick: () => C().deleteSelection() }, icon('trash', 13)));
    };
    // docked in the right panel's first section (buildRPanel)
    let anchorRow = null, hover = null;
    const KIND = { text: ['Text', 'Tekst', 'text'], prices: ['Price list', 'Prisliste', 'tag'], legend: ['Legend', 'Signaturforklaring', 'tag'], plan: ['Floor plan', 'Plantegning', 'plan'], zone: ['Room', 'Rum', 'page'], run: ['Cable run', 'Kabeltræk', 'cable'] };
    drawLayers = () => {
      if (!layersEl || !rpEl || rpEl.hidden || rpEl.classList.contains('fold-ov')) return;
      const d = store.doc, rows = [], seenMk = new Set(), prices = C().priceRows();
      const priceOfKey = new Map(prices.list.map((r) => [r.key, r]));
      d.items.slice().reverse().forEach((it) => {
        if (it.kind === 'mark') {
          if (seenMk.has(it.k)) return; seenMk.add(it.k);
          const all = d.items.filter((x) => x.kind === 'mark' && x.k === it.k), p = it.k[0] !== '@' && cat.get(it.k);
          return rows.push({ ids: all.map((x) => x.id), it, mark: true, p, label: C().markTitle(it.k), qty: all.length, html: C().markHtml(it.k) });
        }
        if (it.kind === 'product') { const p = cat.get(it.pid); return rows.push({ ids: [it.id], it, p, label: p ? p.brand + ' ' + C().cardName(p, it) : it.pid }); }
        const k = KIND[it.kind] || ['Item', 'Element', 'page'];
        const sub = it.kind === 'text' ? (it.title || it.body || '').split('\n')[0] : it.kind === 'zone' ? it.name || '' : '';
        rows.push({ ids: [it.id], it, other: true, label: t(k[0], k[1]) + (sub ? ': ' + sub : ''), ic: k[2] });
      });
      const nProd = rows.filter((r) => r.p).reduce((n, r) => n + (r.mark ? r.qty : 1), 0);
      count.textContent = nProd ? nProd + ' ' + t(nProd === 1 ? 'product' : 'products', nProd === 1 ? 'produkt' : 'produkter') : '';
      list.textContent = ''; drawBulk();
      if (!rows.length) list.append(h('.ly-empty.muted', null, t('Nothing on the canvas yet.', 'Intet på lærredet endnu.')));
      rows.forEach((r, i) => {
        const it = r.it, p = r.p, sel = r.ids.every((id) => store.sel.has(id));
        const v = p && !r.mark && HP.variantOf(p, it), key = p && !r.mark ? C().rowKeyOf(it) : p ? p.id + '|' : '', pr = key && priceOfKey.get(key);
        // no product photos here (2026-12-02): rows stay compact; marks and the other kinds keep their small icon
        const thumb = r.html ? h('span.ly-mk', { html: r.html }) : p ? null : icon(r.ic, 14);
        const row = h('.ly-row' + (sel ? '.sel' : '') + (r.other ? '.other' : '') + (p && p.gone ? '.gone' : '') + (it.np ? '.np' : '') + (r.ids.every((id) => store.item(id).hid) ? '.hid' : ''), { data: { i: String(i) }, draggable: false },
          h('span.ly-grip', { title: t('Drag to change what lies on top', 'Træk for at ændre, hvad der ligger øverst') }, '⋮⋮'),
          h('span.ly-th', null, thumb),
          h('span.ly-name', { title: r.label + (p && (p.sku || C().skuOf(it)) ? ' · ' + (C().skuOf(it) || p.sku) : '') },
            h('b', null, r.label), h('small', null, [r.mark ? r.qty + ' ' + t('marks', 'mærker') : null, v ? v.label : null, it.sy ? 'system' : null, p && p.gone ? t('discontinued', 'udgået') : null, p && p.generic ? t('generic · not priced', 'generisk · prissættes ikke') : null, it.hid ? t('hidden', 'skjult') : it.np && !(p && p.generic) ? t('not in the price list', 'ikke i prislisten') : null, !it.hid && !it.np && pr && pr.custom ? t('price changed', 'pris ændret') : null].filter(Boolean).join(' · '))),
          !['plan', 'prices', 'legend'].includes(it.kind) ? h('button.icon-btn.sm.ly-hide' + (r.ids.every((id) => store.item(id).hid) ? '.off' : ''), { title: r.ids.every((id) => store.item(id).hid) ? t('Hidden (not drawn, printed or priced): click to show', 'Skjult (tegnes, printes og prissættes ikke): klik for at vise') : t('Hide: not drawn, printed or priced while hidden', 'Skjul: tegnes, printes og prissættes ikke, mens den er skjult'),
            onclick: (e) => { e.stopPropagation(); const ids = sel && store.sel.size > r.ids.length ? selItems().filter(HIDEABLE).map((x) => x.id) : r.ids; C().setHidden(ids, !r.ids.every((id) => store.item(id).hid), ids.length > r.ids.length); } }, icon(r.ids.every((id) => store.item(id).hid) ? 'eyeoff' : 'eye', 13)) : h('span'),
          p && !p.generic ? h('button.icon-btn.sm.ly-np' + (it.np ? '' : '.on'), { title: it.np ? t('Not in the price list: click to count it', 'Ikke i prislisten: klik for at tælle den med') : t('In the price list: click to leave it out', 'I prislisten: klik for at udelade den'),
            onclick: (e) => { e.stopPropagation(); const ids = sel && store.sel.size > r.ids.length ? [...store.sel] : r.ids; setNp(ids, !r.ids.every((id) => store.item(id).np)); } }, icon('tag', 13)) : h('span'),
          it.kind !== 'plan' ? h('button.icon-btn.sm.ly-del', { title: t('Delete', 'Slet'), onclick: (e) => { e.stopPropagation(); C().select(r.ids); C().deleteSelection(); } }, icon('trash', 13)) : h('span'));
        row.addEventListener('click', (e) => {
          if (e.target.closest('button')) return;
          let ids = r.ids;
          if (e.shiftKey && anchorRow != null) { const [a, b] = [Math.min(anchorRow, i), Math.max(anchorRow, i)]; ids = rows.slice(a, b + 1).flatMap((x) => x.ids); }
          else if (e.ctrlKey || e.metaKey) { const cur = new Set(store.sel); const all = r.ids.every((id) => cur.has(id)); r.ids.forEach((id) => (all ? cur.delete(id) : cur.add(id))); ids = [...cur]; anchorRow = i; }
          else anchorRow = i;
          C().select(ids);
        });
        row.addEventListener('dblclick', (e) => { if (!e.target.closest('button')) C().zoomTo(r.ids); });
        // right-click: the canvas menu for the selection when this row is part of it (several products: what they share), else for this row
        row.addEventListener('contextmenu', (e) => { e.preventDefault(); const inSel = r.ids.every((id) => store.sel.has(id)); C().itemMenu(inSel ? [...store.sel] : r.ids, e.clientX, e.clientY); });
        row.addEventListener('pointerenter', () => { hover = r.ids; C().highlight(r.ids, true); });
        row.addEventListener('pointerleave', () => { C().highlight(r.ids, false); hover = null; });
        // drag a row up or down: what lies on top changes (the floor plan stays at the bottom)
        row.querySelector('.ly-grip').addEventListener('pointerdown', (e) => {
          if (it.kind === 'plan') return;
          e.preventDefault(); const sy = e.clientY, rowsEl = [...list.querySelectorAll('.ly-row')], line = h('.ly-drop'); let to = null;
          row.classList.add('dragging'); list.append(line);
          const mv = (ev) => {
            const y = ev.clientY; to = rowsEl.length; for (let k = 0; k < rowsEl.length; k++) { const b = rowsEl[k].getBoundingClientRect(); if (y < b.top + b.height / 2) { to = k; break; } }
            const ref = rowsEl[Math.min(to, rowsEl.length - 1)].getBoundingClientRect(), lb = list.getBoundingClientRect();
            line.style.top = (to < rowsEl.length ? ref.top : ref.bottom) - lb.top + list.scrollTop - 1 + 'px'; line.hidden = Math.abs(y - sy) < 4;
          };
          const up = () => {
            window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); row.classList.remove('dragging'); line.remove();
            if (to == null || to === i || to === i + 1) return;
            // the list is topmost first: moving row i to position "to" (before row "to") = above rows[to] in the stack
            const movers = r.ids.map((id) => store.item(id)), items = store.doc.items.filter((x) => !movers.includes(x));
            const above = rows[to] && rows[to].ids[0] && store.item(rows[to].ids[0]); // goes just above this one (later in d.items)
            let at = above ? items.indexOf(above) + 1 : 0;
            const plan = items.findIndex((x) => x.kind === 'plan'); if (plan >= 0 && at <= plan) at = plan + 1;
            if (!above) at = Math.max(at, plan + 1);
            items.splice(at, 0, ...movers); store.doc.items = items; store.commit();
          };
          window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
        });
        list.append(row);
      });
      if (hover) C().highlight(hover, true);
      const s = list.querySelector('.ly-row.sel'); if (s && !layersEl.contains(document.activeElement)) s.scrollIntoView({ block: 'nearest' });
    };
    HP.on('doc', drawLayers); HP.on('sel', drawLayers); HP.on('catalog', drawLayers);
  }

  /* ---------- price adjustments ----------
     Prices and discounts for this proposal only (d.pr; the catalogue is not touched), the way Business Central's POS works: the
     line discounts are the truth (d.pr.l[key].d, kr), everything else follows from them and responds at once:
       - a line: its unit price (Ændr pris; empty = the website's), its discount in kr or in %;
       - Ekstra rabat (kr or %) = the sum of the line discounts; typing a total spreads it over the lines in proportion to their
         amounts (whole kroner, the remainder on the largest line) and replaces their discounts;
       - the website's own discount (its FØR price) is a campaign discount: shown per line and in the totals, and the customer's
         saving is counted from the normal price. "Også på kampagnevarer" decides whether a total is spread over campaign lines too.
     Every change is one Undo step. The price list, the cover, the customer's page and the order lines follow (C.applyPr). */
  Pn.hasProjectPrices = () => HP.hasPr(store.doc.pr);
  // what the price adjustments come to: kroner off the website's prices (or "ændret" when prices were raised), else how many are only
  // saved for products not in the price list now
  Pn.priceState = () => {
    const d = store.doc; if (!HP.hasPr(d.pr)) return null;
    const R = C().priceRows(), keys = new Set(R.list.map((r) => r.key)), off = R.list.reduce((s, x) => s + x.list * x.qty, 0) - R.total;
    const away = Object.keys((d.pr && d.pr.l) || {}).filter((k) => !keys.has(k)).length, active = R.custom;
    return { active, off, away, text: active ? (off > 0 ? '−' + HP.money(off) : off < 0 ? '+' + HP.money(-off) : t('changed', 'ændret')) : away + ' ' + t('saved', 'gemt') };
  };
  Pn.priceSummary = () => { const s = Pn.priceState(); return s ? s.text : ''; };
  // clear every price adjustment at once, with Undo in the toast (no question first)
  Pn.clearProjectPrices = () => {
    if (!HP.hasPr(store.doc.pr)) return;
    delete store.doc.pr; store.commit();
    HP.toast(t('Price adjustments removed', 'Prisjusteringer fjernet'), { kind: 'ok', ms: 7000, action: { label: t('Undo', 'Fortryd'), fn: store.undo } });
  };
  // spread an amount over lines in proportion to their weight: whole kroner, the remainder on the largest, never more than a line's weight
  const spread = (total, weights) => {
    const W = weights.reduce((a, b) => a + b, 0); if (!W || total <= 0) return weights.map(() => 0);
    total = Math.min(Math.round(total), Math.floor(W));
    const out = weights.map((w) => Math.min(w, Math.floor(total * w / W)));
    let left = total - out.reduce((a, b) => a + b, 0);
    const order = weights.map((w, i) => i).sort((i, j) => weights[j] - weights[i]);
    for (let k = 0; left > 0 && k < order.length * 2; k++) { const i = order[k % order.length], room = Math.floor(weights[i] - out[i]); if (room > 0) { const add = Math.min(room, left); out[i] += add; left -= add; } }
    return out;
  };
  /* opts.into: draw the editor into that element (the right panel) instead of a dialog: compact lines (click one to edit its
     price and discount), the totals with the extra discount; returns { draw, focus(key) }. */
  Pn.projectPrices = (focusKey, opts) => {
    const compact = !!(opts && opts.into);
    let d = store.doc, body = null; // the dialog's body, or the panel's element
    const pr = () => (d.pr = d.pr || { l: {} }, d.pr.l = d.pr.l || {}, d.pr);
    const num = (v) => { const s = String(v).trim().replace(/\s|kr\.?|,-|%/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'); return s === '' ? null : +s; };
    const fmt = (n, dec) => (n == null ? '' : String(Math.round(n * (dec ? 10 : 100)) / (dec ? 10 : 100)).replace('.', ','));
    const tidy = () => { const p = d.pr; if (!p) return; Object.keys(p.l || {}).forEach((k) => { const o = p.l[k]; if (!o || (o.p == null && !o.d && !o.r)) delete p.l[k]; }); if (!p.ta) delete p.ta; if (!p.tp) delete p.tp; if (!HP.hasPr(p)) delete d.pr; };
    const commit = () => { tidy(); store.commit(); draw(); };
    const stackOn = () => LS.get('ppStack', true); // a total discount is spread over campaign lines too
    const gross = (r) => r.price * r.qty, isCamp = (r) => r.base > r.list;
    // a line's discount is stored as a percentage (r) of its amount before discount, so it follows quantity and price (as in BC)
    const setLine = (key, patch) => { const l = pr().l; l[key] = Object.assign({}, l[key], patch); ['p', 'r', 'd'].forEach((k) => { if (l[key][k] == null || (k !== 'p' && !l[key][k])) delete l[key][k]; }); };
    const discKr = (key, kr, g) => setLine(key, { d: undefined, r: kr && g ? Math.round(kr / g * 1e8) / 1e6 : undefined }); // 6 decimals: the same kroner back, short links
    // a total discount (kr) → line discounts; the rows are read without any old-style total (ta/tp) so their amounts are the lines' own
    const spreadTotal = (kr, pct) => {
      const p = pr(); delete p.ta; delete p.tp;
      const R = C().priceRows().list, w = R.map((r) => (stackOn() || !isCamp(r) ? gross(r) : 0));
      if (pct != null) { R.forEach((r, i) => setLine(r.key, { d: undefined, r: w[i] && pct ? Math.min(pct, 100) : undefined })); return w.some(Boolean) || !pct; } // a percentage: each line's own share, rounded per line
      if (kr > 0 && !w.some(Boolean)) { HP.toast(t('Every line is on campaign: tick "also campaign items" to spread it over them', 'Alle linjer har kampagnepris: sæt flueben i "også kampagnevarer" for at fordele rabatten på dem'), { kind: 'warn' }); return false; }
      const sum = w.reduce((a, b) => a + b, 0);
      if (kr > sum) HP.toast(t('The discount is limited to the amount of the lines', 'Rabatten er begrænset til linjernes beløb'), { kind: 'warn' });
      spread(kr, w).forEach((v, i) => discKr(R[i].key, v, w[i]));
      return true;
    };
    // an old-style total discount (set before 2026-11-24) is turned into line discounts once
    if (d.pr && (d.pr.ta || d.pr.tp)) { const R0 = C().priceRows(); const kr = R0.tdisc; delete d.pr.ta; delete d.pr.tp; const sum0 = R0.list.reduce((a, r) => a + r.amount, 0);
      spread(kr, R0.list.map((r) => r.amount)).forEach((v, i) => { const r = R0.list[i]; discKr(r.key, (r.ldisc || 0) + v, gross(r)); }); if (sum0) { tidy(); store.commit(); } }
    let selKey = focusKey || null, shownKey = selKey, refocus = null, lastTotal = null; // the total typed last ({ kr } or { pct }): kept when "også kampagnevarer" changes
    const table = h('.pp-lines'), sum = h('.pp-sum');
    const tile = (label, sub, fn, cls, ic) => h('button.pp-act' + (cls || ''), { onclick: fn }, icon(ic || 'tag', 15), h('b', null, label), h('span', null, sub));
    const focusIn = (sel) => { const el = body.querySelector(sel); if (el) { el.focus(); el.select && el.select(); } };
    const needLine = (what) => { if (!selKey) { HP.toast(t('Click a line first', 'Klik først på en linje'), { kind: 'warn' }); return false; } focusIn('.pp-row[data-key="' + CSS.escape(selKey) + '"] input.' + what); return true; };
    const acts = h('.pp-acts', null,
      tile(t('Line Discount Amount', 'Linjerabatbeløb'), t('kr or % off the selected line', 'kr. eller % af den valgte linje'), () => needLine('ld'), '', 'minus'),
      tile(t('Total Disc Amount', 'Total rabatbeløb'), t('kr, spread over the lines', 'kr., fordelt på linjerne'), () => focusIn('input.ta'), '', 'minus'),
      tile(t('Total Discount %', 'Total rabat %'), t('%, spread over the lines', '%, fordelt på linjerne'), () => focusIn('input.tp'), '', 'minus'),
      tile(t('Reset Discounts', 'Nulstil rabatter'), t('back to the website prices', 'tilbage til hjemmesidens priser'), () => {
        if (!Pn.hasProjectPrices()) return;
        if (!confirm(t('Remove all price adjustments and discounts from this proposal?', 'Fjern alle prisjusteringer og rabatter fra tilbuddet?'))) return;
        delete d.pr; commit(); HP.toast(t('Back to the website prices', 'Tilbage til hjemmesidens priser'), { kind: 'ok', action: { label: t('Undo', 'Fortryd'), fn: () => { store.undo(); draw(); } } });
      }, '.reset', 'undo'),
      tile(t('Change Price', 'Ændr pris'), t('unit price of the selected line', 'enhedspris på den valgte linje'), () => needLine('up'), '', 'edit'));
    const field = (cls, value, ph, onset, opts) => {
      const show = (v) => (v == null || v === 0 && opts && opts.blank0 ? '' : fmt(v, opts && opts.pct));
      const inp = h('input.' + cls, { type: 'text', inputMode: 'decimal', value: show(value), placeholder: ph, title: (opts && opts.title) || '',
        onfocus: (e) => { e.target.select(); if (opts && opts.key) selectRow(opts.key); },
        onkeydown: (e) => {
          if (e.key === 'Enter') { e.preventDefault(); refocus = opts && opts.next ? opts.next(e.shiftKey ? -1 : 1) : null; e.target.blur(); }
          else if (e.key === 'Escape') { e.stopPropagation(); e.target.value = show(value); e.target.blur(); }
        },
        onblur: (e) => {
          const v = num(e.target.value), same = (v == null ? (opts && opts.blank0 ? 0 : null) : v) === (value == null ? (opts && opts.blank0 ? 0 : null) : value) || (v != null && value != null && Math.abs(v - value) < (opts && opts.pct ? 0.05 : 0.005));
          if (same) { e.target.value = show(value); if (refocus) { const r = refocus; refocus = null; focusIn(r); } return; }
          if (v != null && (isNaN(v) || v < 0)) { e.target.value = show(value); return HP.toast(t('Not a valid number', 'Ikke et gyldigt tal'), { kind: 'err' }); }
          onset(v);
          if (refocus) { const r = refocus; refocus = null; setTimeout(() => focusIn(r)); }
        } });
      return inp;
    };
    const selectRow = (k) => { selKey = k; table.querySelectorAll('.pp-row').forEach((r) => r.classList.toggle('sel', r.dataset.key === k)); };
    const pctOff = (part, whole) => (whole > 0 ? Math.round(part / whole * 1000) / 10 : 0);
    // Kopiér varenummer on every line (2026-12-02): for typing the order into the till or BC
    const copySku = (sku) => h('button.icon-btn.sm.pp-sku', { type: 'button', title: t('Copy item number ', 'Kopiér varenummer ') + sku, 'aria-label': t('Copy item number ', 'Kopiér varenummer ') + sku,
      onclick: (e) => { e.stopPropagation(); HP.copyText(sku, t('Item number copied: ', 'Varenr. kopieret: ') + sku); } }, icon('copy', 13));
    function draw() {
      d = store.doc;
      const R = C().priceRows(), L = (d.pr && d.pr.l) || {}, keys = R.list.map((r) => r.key);
      if (selKey && !keys.includes(selKey)) selKey = null;
      const nextOf = (k, cls) => (dir) => { const i = keys.indexOf(k) + dir; return i >= 0 && i < keys.length ? '.pp-row[data-key="' + CSS.escape(keys[i]) + '"] input.' + cls : null; };
      const active = document.activeElement && body.contains(document.activeElement) ? document.activeElement : null;
      const keep = active && active.closest('.pp-row') ? '.pp-row[data-key="' + CSS.escape(active.closest('.pp-row').dataset.key) + '"] input.' + active.className : active && active.matches('input.ta, input.tp') ? 'input.' + active.className : null;
      table.textContent = '';
      if (compact) return drawCompact(R, L, keys, nextOf, keep);
      table.append(h('.pp-row.head', null, h('span'), h('span', null, t('Product', 'Produkt')), h('span.n', null, t('Qty', 'Antal')), h('span.n', null, t('Normal price', 'Normalpris')),
        h('span.n', null, t('Unit price', 'Enhedspris')), h('span.n', null, t('Discount kr', 'Rabat kr.')), h('span.n', null, t('Discount %', 'Rabat %')), h('span.n', null, t('Amount', 'Beløb')), h('span')));
      if (!R.list.length) table.append(h('.muted.pp-empty', null, t('No products in the price list yet.', 'Ingen produkter i prislisten endnu.')));
      R.list.forEach((r) => {
        const o = L[r.key] || {}, unit = r.cableM ? ' / m' : '', g = gross(r), camp = isCamp(r), off = pctOff(r.base * r.qty - r.amount, r.base * r.qty);
        const row = h('.pp-row' + (r.custom ? '.custom' : '') + (r.key === selKey ? '.sel' : ''), { data: { key: r.key }, onclick: (e) => { if (!e.target.closest('input, button')) selectRow(r.key); } },
          h('span.pp-img', null, r.img ? HP.imgEl(r.img, 'thumb') : null),
          h('span.pp-name', null, h('b', null, r.name), h('small', null, (r.sku || '') + (r.sys ? ' · system' : ''), r.sku ? copySku(r.sku) : null)),
          h('span.n', null, r.cableM ? r.qty + ' m' : r.qty),
          h('span.n.muted', null, HP.money(r.base) + unit, camp ? h('em.pp-camp', { title: t('The website\'s campaign price: ', 'Hjemmesidens kampagnepris: ') + HP.money(r.list) }, t('campaign ', 'kampagne ') + '−' + fmt(pctOff(r.base - r.list, r.base), 1) + ' %') : null),
          h('span.n', null, field('up', o.p != null ? o.p : null, fmt(r.list), (v) => { if (o.d && !o.r && g) setLine(r.key, { d: undefined, r: r.ldisc / g * 100 }); setLine(r.key, { p: v == null || v === r.list ? undefined : v }); commit(); },
            { key: r.key, next: nextOf(r.key, 'up'), title: t('Unit price for this proposal (empty: the website price, ', 'Enhedspris i dette tilbud (tom: hjemmesidens pris, ') + HP.money(r.list) + ')' })),
          h('span.n', null, field('ld', r.ldisc, '0', (v) => { if (v > g) { v = g; HP.toast(t('The discount is limited to the line amount', 'Rabatten er begrænset til linjens beløb'), { kind: 'warn' }); } discKr(r.key, v ? Math.round(v * 100) / 100 : 0, g); commit(); },
            { key: r.key, next: nextOf(r.key, 'ld'), blank0: true, title: t('Kroner off this line', 'Kroner af denne linje') })),
          h('span.n', null, field('lp', o.r != null ? o.r : g ? r.ldisc / g * 100 : 0, '0', (v) => { setLine(r.key, { d: undefined, r: v ? Math.min(v, 100) : undefined }); commit(); },
            { key: r.key, next: nextOf(r.key, 'lp'), blank0: true, pct: true, title: t('Percent off this line (of its unit price)', 'Procent af denne linje (af enhedsprisen)') })),
          h('span.n.amt', null, r.was ? h('s', null, HP.money(r.base * r.qty)) : null, HP.money(r.amount), off > 0 ? h('em.pp-off', { title: t('Off the normal price, all in', 'Af normalprisen i alt') }, '−' + fmt(off, 1) + ' %') : null),
          h('span', null, r.custom ? h('button.icon-btn.sm', { title: t('Back to the website price for this line', 'Tilbage til hjemmesidens pris for linjen'), onclick: () => { delete pr().l[r.key]; commit(); } }, icon('undo', 13)) : null));
        table.append(row);
      });
      // prices saved on the proposal for products that are not in the price list now (deleted, hidden, another variant): they come
      // back when the product does
      const away = Object.keys(L).filter((k) => !keys.includes(k));
      if (away.length) table.append(h('.pp-away', null, h('.pp-away-h', null, t('Saved for products not in the price list now (used again if they come back)', 'Gemt for varer, der ikke er i prislisten nu (bruges igen, hvis de kommer tilbage)')),
        away.map((k) => { const o = L[k], [id, lab] = k.split('|'), b = id === 'sys' && cat.system(lab), q = !b && cat.get(id);
          const nm = b ? cat.systemName(b) : q ? q.brand + ' ' + q.name + (lab ? ' (' + lab + ')' : '') : k;
          return h('.pp-away-r', null, h('span', null, nm), h('span.muted', null, [o.p != null ? t('price ', 'pris ') + HP.money(o.p) : null, o.r ? t('discount ', 'rabat ') + fmt(o.r, 1) + ' %' : o.d ? t('discount ', 'rabat ') + HP.money(o.d) : null].filter(Boolean).join(' · ')),
            h('button.icon-btn.sm', { title: t('Forget', 'Glem'), onclick: () => { delete pr().l[k]; commit(); } }, icon('x', 13))); })));
      // totals, all worked out from the lines
      const normal = R.list.reduce((a, r) => a + r.base * r.qty, 0), web = R.list.reduce((a, r) => a + r.list * r.qty, 0), grossAll = R.list.reduce((a, r) => a + gross(r), 0);
      const campKr = normal - web, changeKr = web - grossAll, extra = R.list.reduce((a, r) => a + r.ldisc, 0) + (R.tdisc || 0);
      const stack = h('input', { type: 'checkbox', checked: stackOn(), onchange: () => { LS.set('ppStack', stack.checked); if (extra > 0) { if (lastTotal && lastTotal.pct != null) spreadTotal(null, lastTotal.pct); else spreadTotal(extra); commit(); } } });
      sum.textContent = '';
      sum.append(...[
        h('.pp-srow', null, h('span', null, t('Normal price', 'Normalpris i alt')), h('b', null, HP.money(normal))),
        campKr > 0 ? h('.pp-srow.pp-campr', null, h('span', null, t('Campaign discount (hifiklubben.dk)', 'Kampagnerabat (hifiklubben.dk)')), h('span.muted', null, fmt(pctOff(campKr, normal), 1) + ' %'), h('b', null, '−' + HP.money(campKr))) : null,
        changeKr ? h('.pp-srow', null, h('span', null, changeKr > 0 ? t('Price changes', 'Prisændringer') : t('Price changes (added)', 'Prisændringer (tillæg)')), h('b', null, (changeKr > 0 ? '−' : '+') + HP.money(Math.abs(changeKr)))) : null,
        h('.pp-srow.pp-tot', null, h('span', null, t('Extra discount', 'Ekstra rabat')),
          h('label.check.pp-stack', { title: t('Spread a total discount over lines already on campaign too', 'Fordel også en total rabat på linjer, der allerede har kampagnepris') }, stack, h('span', null, t('also campaign items', 'også kampagnevarer'))),
          h('label', null, field('ta', extra, '0', (v) => { lastTotal = { kr: v || 0 }; if (spreadTotal(v || 0)) commit(); else draw(); }, { blank0: true, title: t('Kroner off, spread over the lines', 'Kroner, fordelt på linjerne') }), ' kr.'),
          h('label', null, field('tp', grossAll ? extra / grossAll * 100 : 0, '0', (v) => { lastTotal = { pct: v || 0 }; if (spreadTotal(null, v || 0)) commit(); else draw(); }, { blank0: true, pct: true, title: t('Percent off (of the unit prices), spread over the lines', 'Procent (af enhedspriserne), fordelt på linjerne') }), ' %'),
          h('b', null, extra ? '−' + HP.money(extra) : '')),
        h('.pp-srow.big', null, h('span', null, t('Total', 'Total')), h('b', null, HP.money(R.total))),
        R.saving > 0 ? h('.pp-srow.pp-save', null, h('span', null, t('The customer saves (of the normal price)', 'Kunden sparer (af normalprisen)')), h('span', null, fmt(pctOff(R.saving, normal), 1) + ' %'), h('b', null, HP.money(R.saving))) : null].filter(Boolean));
      if (keep) setTimeout(() => focusIn(keep));
    }
    // the right panel's version: one line per row (name, quantity × price, amount); the selected line opens its three fields
    function drawCompact(R, L, keys, nextOf, keep) {
      if (!R.list.length) table.append(h('.muted.pp-empty', null, t('No products in the price list yet.', 'Ingen produkter i prislisten endnu.')));
      R.list.forEach((r) => {
        const o = L[r.key] || {}, unit = r.cableM ? ' / m' : '', g = gross(r), camp = isCamp(r), off = pctOff(r.base * r.qty - r.amount, r.base * r.qty), open = r.key === selKey;
        const row = h('.ppc-row' + (r.custom ? '.custom' : '') + (open ? '.sel' : ''), { data: { key: r.key }, onclick: (e) => {
          if (e.target.closest('input, button')) return;
          if (open) return HP.collapse(row.querySelector('.ppc-edit'), () => { selKey = null; draw(); }, 130); // the fields fold shut (2026-11-30)
          selKey = r.key; draw(); setTimeout(() => focusIn('.ppc-row[data-key="' + CSS.escape(r.key) + '"] input.up')); } },
          h('.ppc-top', null, h('span.pp-img', null, r.img ? HP.imgEl(r.img, 'thumb') : null),
            h('span.ppc-name', null, h('b', null, r.name), h('small', null, (r.cableM ? r.qty + ' m' : r.qty + ' × ') + (r.cableM ? ' × ' : '') + HP.money(g / (r.qty || 1)) + unit + (camp ? ' · ' + t('campaign', 'kampagne') : '') + (r.sys ? ' · system' : ''))),
            r.sku ? copySku(r.sku) : null,
            h('span.ppc-amt', null, r.was || off > 0 ? h('s', null, HP.money(r.base * r.qty)) : null, h('b', null, HP.money(r.amount)), off > 0 ? h('em.pp-off', null, '−' + fmt(off, 1) + ' %') : null)),
          open ? h('.ppc-edit', null,
            h('label', null, h('span', null, t('Unit price', 'Enhedspris')), field('up', o.p != null ? o.p : null, fmt(r.list), (v) => { if (o.d && !o.r && g) setLine(r.key, { d: undefined, r: r.ldisc / g * 100 }); setLine(r.key, { p: v == null || v === r.list ? undefined : v }); commit(); },
              { key: r.key, next: nextOf(r.key, 'up'), title: t('Unit price for this proposal (empty: the website price, ', 'Enhedspris i dette tilbud (tom: hjemmesidens pris, ') + HP.money(r.list) + ')' })),
            h('label', null, h('span', null, t('Discount kr', 'Rabat kr.')), field('ld', r.ldisc, '0', (v) => { if (v > g) { v = g; HP.toast(t('The discount is limited to the line amount', 'Rabatten er begrænset til linjens beløb'), { kind: 'warn' }); } discKr(r.key, v ? Math.round(v) : 0, g); commit(); },
              { key: r.key, next: nextOf(r.key, 'ld'), blank0: true })),
            h('label', null, h('span', null, t('Discount %', 'Rabat %')), field('lp', o.r != null ? o.r : g ? r.ldisc / g * 100 : 0, '0', (v) => { setLine(r.key, { d: undefined, r: v ? Math.min(v, 100) : undefined }); commit(); },
              { key: r.key, next: nextOf(r.key, 'lp'), blank0: true, pct: true })),
            r.custom ? h('button.icon-btn.sm', { title: t('Back to the website price for this line', 'Tilbage til hjemmesidens pris for linjen'), onclick: () => { delete pr().l[r.key]; commit(); } }, icon('undo', 13)) : h('span')) : null);
        table.append(row);
        if (open && shownKey !== r.key) HP.expand(row.querySelector('.ppc-edit'), 170); // a line just opened: its fields fold out
      });
      shownKey = selKey;
      const normal = R.list.reduce((a, r) => a + r.base * r.qty, 0), web = R.list.reduce((a, r) => a + r.list * r.qty, 0), grossAll = R.list.reduce((a, r) => a + gross(r), 0);
      const campKr = normal - web, changeKr = web - grossAll, extra = R.list.reduce((a, r) => a + r.ldisc, 0) + (R.tdisc || 0);
      sum.textContent = '';
      sum.append(...[
        h('.pp-srow', null, h('span', null, t('Normal price', 'Normalpris i alt')), h('b', null, HP.money(normal))),
        campKr > 0 ? h('.pp-srow.pp-campr', null, h('span', null, t('Campaign discount', 'Kampagnerabat')), h('b', null, '−' + HP.money(campKr))) : null,
        changeKr ? h('.pp-srow', null, h('span', null, t('Price changes', 'Prisændringer')), h('b', null, (changeKr > 0 ? '−' : '+') + HP.money(Math.abs(changeKr)))) : null,
        h('.pp-srow.ppc-extra', null, h('span', null, t('Extra discount', 'Ekstra rabat')),
          h('label', null, field('ta', extra, '0', (v) => { lastTotal = { kr: v || 0 }; if (spreadTotal(v || 0)) commit(); else draw(); }, { blank0: true, title: t('Kroner off, spread over the lines', 'Kroner, fordelt på linjerne') }), h('i', null, 'kr.')),
          h('label', null, field('tp', grossAll ? extra / grossAll * 100 : 0, '0', (v) => { lastTotal = { pct: v || 0 }; if (spreadTotal(null, v || 0)) commit(); else draw(); }, { blank0: true, pct: true, title: t('Percent off, spread over the lines', 'Procent, fordelt på linjerne') }), h('i', null, '%'))),
        R.saving > 0 ? h('.pp-srow.pp-save', null, h('span', null, t('The customer saves', 'Kunden sparer')), h('b', null, HP.money(R.saving) + ' · ' + fmt(pctOff(R.saving, normal), 1) + ' %')) : null].filter(Boolean));
      if (keep) setTimeout(() => focusIn(keep));
    }
    if (compact) {
      body = opts.into; body.classList.add('pp', 'pp-compact'); body.append(table, sum);
      draw();
      return { draw: () => { if (!body.contains(document.activeElement) || document.activeElement.tagName !== 'INPUT') draw(); },
        focus: (key) => { selKey = key; draw(); setTimeout(() => focusIn('.ppc-row[data-key="' + CSS.escape(key) + '"] input.up')); } };
    }
    body = h('.pp', null, h('p.muted.pp-intro', null, t('For this proposal only: the catalogue prices are not changed. Change one field and the rest follows. The price list, the cover, the customer\'s page and the order lines follow too.', 'Kun for dette tilbud: katalogets priser ændres ikke. Ændr ét felt, så følger resten med. Prislisten, forsiden, kundens side og ordrelinjerne følger også med.')), acts, table, sum);
    draw();
    const close = HP.modal({ title: t('Price adjustments', 'Prisjusteringer'), size: 'lg.ppw', body, foot: [h('button.btn.primary', { onclick: () => close() }, t('Done', 'Færdig'))] });
    if (focusKey) setTimeout(() => focusIn('.pp-row[data-key="' + CSS.escape(focusKey) + '"] input.up'), 60);
  };

  Pn.stats = () => {
    const url = () => LS.get('umamiShare', '');
    const body = h('.stats-body'), input = h('input', { type: 'url', placeholder: 'https://cloud.umami.is/share/…', value: url() });
    const draw = () => {
      body.textContent = '';
      const u = url();
      if (!/^https:\/\/[^/]+\/share\//.test(u)) {
        body.append(h('p.muted', null, t('Paste the share link of the HiFi Planner website in Umami (Websites → Edit → Share URL; tick Realtime and Events). It is kept in this browser only.', 'Indsæt delingslinket til HiFi Planner-sitet i Umami (Websites → Edit → Share URL; sæt flueben ved Realtime og Events). Det gemmes kun i denne browser.')),
          h('.row', null, input, h('button.btn.primary', { onclick: () => { LS.set('umamiShare', input.value.trim()); draw(); } }, t('Save', 'Gem'))));
        return;
      }
      body.append(h('iframe.stats-frame', { src: u, title: 'Umami', referrerpolicy: 'no-referrer' }));
    };
    draw();
    HP.modal({ title: t('Statistics', 'Statistik'), size: 'xl', body,
      foot: [h('button.btn', { onclick: () => { LS.set('umamiShare', ''); input.value = ''; draw(); } }, t('Change link', 'Skift link')), h('.spacer'),
        h('button.btn', { onclick: () => { if (url()) window.open(url(), '_blank', 'noopener'); } }, icon('link', 14), t('Open in a new tab', 'Åbn i ny fane'))] });
  };

  /* ---------- settings (shop, admin, GitHub) ---------- */
  Pn.settings = () => {
    const gh = Object.assign({}, HP.config.github, LS.get('gh', {}));
    const f = (label, input, hint) => h('label.field', null, h('span', null, label), input, hint && h('small', null, hint));
    const shop = h('input', { value: HP.shop(), inputMode: 'numeric' });
    const code = h('input', { type: 'password', placeholder: t('Admin code', 'Admin-kode'), autocomplete: 'off' });
    const owner = h('input', { value: gh.owner || '' }), repo = h('input', { value: gh.repo || '' }), branch = h('input', { value: gh.branch || 'main' }), path = h('input', { value: gh.path || '' });
    const token = h('input', { type: 'password', value: LS.get('ghToken', ''), placeholder: 'github_pat_…', autocomplete: 'off' });
    const status = h('.muted');
    const saveGh = () => { LS.set('gh', { owner: owner.value.trim(), repo: repo.value.trim(), branch: branch.value.trim() || 'main', path: path.value.trim().replace(/^\/+|\/+$/g, '') }); LS.set('ghToken', token.value.trim()); };
    const adminPane = h('.admin-pane');
    function drawAdmin() {
      adminPane.textContent = '';
      if (!HP.isAdmin()) return adminPane.append(h('.row', null, code, h('button.btn', { onclick: () => { if (code.value === HP.config.adminCode) { LS.set('admin', true); HP.emit('admin'); HP.emit('catalog'); drawAdmin(); } else { code.value = ''; code.placeholder = t('Wrong code', 'Forkert kode'); } } }, t('Unlock admin', 'Lås admin op'))),
        h('small.muted', null, t('Admins can edit products and publish them to all shops.', 'Admins kan redigere produkter og udgive dem til alle butikker.')));
      adminPane.append(
        h('p.muted', null, t('Publishing commits the catalogue to the GitHub repository that hosts this site. Create a fine-grained personal access token with "Contents: Read and write" for that one repository. The token is stored only in this browser.', 'Udgivelse committer kataloget til det GitHub-repository, der hoster siden. Opret et fine-grained personal access token med "Contents: Read and write" til netop det repository. Tokenet gemmes kun i denne browser.')),
        h('.grid2', null, f('Owner', owner), f('Repository', repo), f('Branch', branch), f(t('Folder in repo', 'Mappe i repo'), path, t('Empty if the app is in the repo root', 'Tom, hvis appen ligger i roden'))),
        f('GitHub token', token),
        h('.row', null, h('button.btn', { onclick: async () => { saveGh(); status.textContent = t('Testing…', 'Tester…'); status.textContent = await HP.editor.testGitHub(); } }, t('Save & test connection', 'Gem & test forbindelse')), status),
        h('h3', null, t('Catalogue sync', 'Katalogsynkronisering')),
        h('p.muted', null, (HP.priceSyncText() || t('The catalogue sync has not run yet.', 'Katalogsynkroniseringen har ikke kørt endnu.')) + ' ' + t('A GitHub Action mirrors hifiklubben.dk every hour: prices, discounts, colours, new and discontinued products, Bluetooth/WiFi and images. To start a run from here, the token also needs "Actions: Read and write".', 'En GitHub Action spejler hifiklubben.dk hver time: priser, rabatter, farver, nye og udgåede produkter, Bluetooth/WiFi og billeder. For at starte en kørsel herfra skal tokenet også have "Actions: Read and write".')),
        h('.row', null, h('button.btn', { onclick: async () => { saveGh(); status.textContent = t('Starting…', 'Starter…'); status.textContent = await HP.editor.runPriceSync(); } }, icon('rotate', 14), t('Run catalogue sync now', 'Kør katalogsynkronisering nu'))),
        h('.row', null, h('button.btn', { onclick: () => HP.editor.exportData() }, icon('download', 14), t('Export data files', 'Eksportér datafiler')),
          h('button.btn', { onclick: () => { LS.set('admin', false); HP.emit('admin'); HP.emit('catalog'); drawAdmin(); } }, t('Leave admin mode', 'Forlad admin-tilstand'))));
    }
    drawAdmin();

    /* Behaviour: the seller's own on/off settings (per salesman, not per shop). Every toggle reads HP.prefs live at the moment its
       feature runs, so a change takes effect on the next drag/click with no redraw. The two motion sub-toggles dim when the master
       Animations switch is off, so this pane redraws itself on change. */
    const behPane = h('.beh-pane');
    const drawBeh = () => {
      behPane.textContent = '';
      const anim = HP.prefs.get('animations') !== false;
      const row = (key, label, hint, opt) => {
        const dim = opt && opt.needsAnim && !anim;
        const sw = Pn.switch(opt && opt.on ? opt.on() : HP.prefs.get(key) !== false, (v) => { if (opt && opt.set) opt.set(v); else HP.prefs.set(key, v); if (opt && opt.redraw) drawBeh(); }, dim);
        return h('.pref-row' + (dim ? '.dim' : ''), null, h('.pref-txt', null, h('span', null, label), hint ? h('small', null, hint) : null), sw);
      };
      behPane.append(
        h('h4', null, t('Canvas', 'Lærred')),
        row('alignGuides', t('Alignment guides', 'Justeringslinjer'), t('Snap cards into line and show guide lines as you drag.', 'Fastgør kort på linje og vis hjælpelinjer, mens du trækker.')),
        row('autoCenter', t('Auto-centre', 'Auto-centrér'), t('After every change the system slides back to the middle of its page. Also in the tool dock.', 'Efter hver ændring glider systemet tilbage til midten af siden. Findes også i værktøjslinjen.'), { on: () => HP.prefs.get('autoCenter') === true, set: (v) => C().setAutoCentre(v) }),
        row('snap', t('Snap to grid', 'Fastgør til gitter'), t('Keep cards on a tidy grid. Off lets you place them freely.', 'Hold kort på et pænt gitter. Fra lader dig placere dem frit.')),
        h('h4', null, t('Motion', 'Bevægelse')),
        row('animations', t('Animations', 'Animationer'), t('Opening, folding, lifting and wire motion. Off is calmer and a little faster.', 'Åbning, foldning, løft og kabelbevægelse. Fra er roligere og lidt hurtigere.'), { redraw: true }),
        row('cardLift', t('Lift cards while dragging', 'Løft kort under træk'), t('Cards rise off the canvas while you move them.', 'Kort hæver sig fra lærredet, mens du flytter dem.'), { needsAnim: true }),
        row('dropEffect', t('Water-drop drag from the list', 'Vanddråbe-træk fra listen'), t('Products pull out of the list like a drop of water.', 'Produkter trækkes ud af listen som en vanddråbe.'), { needsAnim: true }),
        h('h4', null, t('Seller', 'Sælger')),
        row('stillYou', t('Ask "Still you?" after 20 minutes away', 'Spørg "Stadig dig?" efter 20 minutter væk'), t('On a shared shop PC, the seller button asks whether you are still the one logged in.', 'På en delt butiks-PC spørger sælgerknappen, om det stadig er dig, der er logget ind.')),
        h('h4', null, t('Language', 'Sprog')),
        h('.pref-row', null, h('.pref-txt', null, h('span', null, t('Language', 'Sprog')), h('small', null, t('Remembered for you on every computer you sign in to.', 'Husket for dig på hver computer, du logger ind på.'))),
          (() => { const sel = h('select.pref-lang', null, ...HP.LANGS.map(([c, n]) => { const o = h('option', { value: c }, n); if (c === HP.lang()) o.selected = true; return o; }));
            sel.onchange = () => { const c = sel.value; if (c === HP.lang()) return; HP.prefs.set('language', c); HP.setLang(c); HP.leaving = true; location.reload(); }; return sel; })()),
        HP.seller() ? null : h('small.muted', null, t('You are not signed in as a seller, so these are kept for this computer until you do.', 'Du er ikke logget ind som sælger, så disse gemmes for denne computer, indtil du gør.')));
    };
    drawBeh();

    const closeSettings = HP.modal({ title: t('Settings', 'Indstillinger'), size: 'md', onClose: () => { if (HP.isAdmin()) saveGh(); },
      body: [h('h3', null, t('Shop account', 'Butikskonto')), Pn.shopForm(HP.shop(), () => HP.toast(t('Shop details saved', 'Butiksoplysninger gemt'), { kind: 'ok' })),
        h('.row', null, h('span.muted', null, t('Signed in as shop ', 'Logget ind som butik ') + HP.shop() + '.'), h('button.link', { onclick: () => { closeSettings(); Pn.switchShop(); } }, t('Switch shop', 'Skift butik'))),
        h('h3', null, t('Seller', 'Sælger')), HP.seller() ? Pn.sellerForm(HP.seller().no, () => HP.toast(t('Seller saved', 'Sælger gemt'), { kind: 'ok' })) : '',
        h('.row', null, h('button.link', { onclick: () => { closeSettings(); Pn.switchSeller(); } }, t('Switch seller', 'Skift sælger'))),
        HP.statsNotice && HP.config.analytics && HP.config.analytics.umami ? h('p.muted.stats-note', null, HP.statsNotice()) : null,
        h('h3', null, t('Behaviour', 'Opførsel')), behPane,
        h('h3', null, 'Admin'), adminPane] });
  };

  /* a small on/off switch bound to a callback (used by the Behaviour settings) */
  Pn.switch = (on, onchange, disabled) => {
    const inp = h('input', { type: 'checkbox', role: 'switch' }); inp.checked = !!on; if (disabled) inp.disabled = true;
    inp.onchange = () => onchange(inp.checked);
    return h('label.switch' + (disabled ? '.off' : ''), null, inp, h('span.sw-track', null, h('span.sw-thumb')));
  };

  /* ---------- shop account (stored in this browser; printed in the A4 footer) ---------- */
  Pn.shopForm = (no, onSave, submitLabel) => {
    const p = HP.shopProfile(no);
    const name = h('input', { value: p.name || 'HiFi Klubben ', placeholder: 'HiFi Klubben Amager', autocomplete: 'organization' });
    const email = h('input', { type: 'email', value: p.email, placeholder: 'amager@hifiklubben.dk', autocomplete: 'email' });
    const phone = h('input', { type: 'tel', value: p.phone, placeholder: '12 34 56 78', autocomplete: 'tel' });
    const err = h('.err');
    const f = (label, el) => h('label.field', null, h('span', null, label), el);
    const save = () => {
      const v = { no, name: name.value.trim(), email: email.value.trim(), phone: phone.value.trim() };
      if (v.name.length < 3 || /^hifi klubben$/i.test(v.name)) { err.textContent = t('Enter the shop name, e.g. "HiFi Klubben Amager".', 'Skriv butikkens navn, fx "HiFi Klubben Amager".'); return name.focus(); }
      if (v.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email)) { err.textContent = t('That email address does not look right.', 'E-mailadressen ser forkert ud.'); return email.focus(); }
      err.textContent = ''; HP.saveShop(v); onSave && onSave(v);
    };
    const form = h('.shopform', { onkeydown: (e) => e.key === 'Enter' && save() },
      h('.grid2', null, f(t('Shop number', 'Butiksnummer'), h('input', { value: no, readOnly: true, disabled: true })), f(t('Shop name', 'Butiksnavn'), name), f(t('Email', 'E-mail'), email), f(t('Phone', 'Telefon'), phone)),
      h('small.muted', null, t('Name, phone and email are printed at the bottom of every A4 page.', 'Navn, telefon og e-mail printes nederst på hver A4-side.')), err,
      h('.row', null, h('button.btn.primary', { onclick: save }, icon('check', 14), submitLabel || t('Save', 'Gem'))));
    setTimeout(() => { name.focus(); name.setSelectionRange(name.value.length, name.value.length); }, 60);
    return form;
  };

  /* ---------- seller (staff login, printed as "Your adviser" on proposals) ---------- */
  Pn.sellerForm = (no, onSave, submitLabel) => {
    const cur = LS.get('sellers', {})[no] || {};
    const name = h('input', { value: cur.name || '', placeholder: t('First and last name', 'For- og efternavn'), autocomplete: 'name' });
    const err = h('.err');
    const f = (label, el) => h('label.field', null, h('span', null, label), el);
    const save = () => {
      const v = { no, name: name.value.trim().replace(/\s+/g, ' '), shop: HP.shop() };
      if (v.name.length < 2) { err.textContent = t('Enter your name.', 'Skriv dit navn.'); return name.focus(); }
      err.textContent = ''; HP.saveSeller(v);
      if (!cur.name && HP.stat) HP.stat('Ny sælger oprettet', { navn: v.name }); // the login screen has told them their name is recorded
      onSave && onSave(v);
    };
    setTimeout(() => name.focus(), 60);
    return h('.shopform', { onkeydown: (e) => e.key === 'Enter' && save() },
      h('.grid2', null, f(t('Seller number', 'Sælgernummer'), h('input', { value: no, readOnly: true, disabled: true })), f(t('Name', 'Navn'), name)),
      h('small.muted', null, t('Your name is printed on proposals as the customer’s adviser.', 'Dit navn printes på tilbud som kundens rådgiver.')), err,
      h('.row', null, h('button.btn.primary', { onclick: save }, icon('check', 14), submitLabel || t('Save', 'Gem'))));
  };
  Pn.switchSeller = () => { LS.del('seller'); HP.emit('seller'); HP.emit('doc'); Pn.login(() => {}); };

  /* ---------- login: shop number -> (shop account) -> seller number -> (name) ---------- */
  Pn.login = (then) => {
    // a shop is known if it is on the list in data/config.js, or was created on this PC (it then has a profile)
    const hasAccount = (no) => !!(no && HP.shopProfile(no).name), known = (no) => HP.config.shops.includes(no) || hasAccount(no);
    if (known(HP.shop()) && hasAccount(HP.shop()) && HP.seller()) return then();
    const card = h('.login-card', null, h('img', { src: 'assets/hifi-planner-logo.png', alt: 'HiFi Planner' }));
    const ov = h('#login', null, card);
    const done = () => { ov.remove(); then(); };
    const step2 = (no, isNew) => {
      card.replaceChildren(card.firstChild, h('h2', null, isNew ? t('New shop', 'Ny butik') : t('Create shop account', 'Opret butikskonto')),
        h('p.muted', null, t('First time on this PC for shop ' + no + '. Add the shop details shown on proposals.', 'Første gang på denne PC for butik ' + no + '. Tilføj butikkens oplysninger, som vises på tilbud.')),
        Pn.shopForm(no, () => {
          LS.set('shop', no);
          // a shop not on the list: reported, so a real one can be added to data/config.js
          if (isNew && HP.stat) HP.stat('Ny butik oprettet', { nummer: no, navn: HP.shopProfile(no).name || '' });
          step3();
        }, t('Create account', 'Opret konto')),
        h('button.link', { onclick: step1 }, t('Back', 'Tilbage')));
    };
    const step3 = () => {
      const shop = HP.shopProfile(), err = h('.err');
      const input = h('input', { placeholder: t('Your seller number (5–7 digits)', 'Dit sælgernummer (5–7 cifre)'), inputMode: 'numeric', autocomplete: 'off', onkeydown: (e) => e.key === 'Enter' && go() });
      const pick = (s) => { LS.set('seller', s.no); HP.emit('seller'); HP.emit('doc'); done(); };
      const go = () => {
        const v = input.value.replace(/\s/g, '');
        if (!HP.sellerRe.test(v)) { err.textContent = t('A seller number has 5 to 7 digits.', 'Et sælgernummer har 5 til 7 cifre.'); return input.select(); }
        const s = LS.get('sellers', {})[v];
        if (s && s.name) { HP.saveSeller(Object.assign({}, s, { shop: shop.no })); return done(); }
        card.replaceChildren(card.firstChild, h('h2', null, t('New seller', 'Ny sælger')),
          h('p.muted', null, t('First time for ' + v + ' on this PC. Add your name.', 'Første gang for ' + v + ' på denne PC. Tilføj dit navn.')),
          Pn.sellerForm(v, done, t('Create seller', 'Opret sælger')), h('button.link', { onclick: step3 }, t('Back', 'Tilbage')));
      };
      const list = HP.sellers(shop.no).map((s) => h('.seller-row', null,
        h('button.seller-pick', { onclick: () => pick(s) }, icon('user', 14), h('b', null, s.name), h('span.muted', null, s.no)),
        h('button.icon-x', { title: t('Remove from this PC', 'Fjern fra denne PC'), onclick: () => HP.confirm(t('Remove ' + s.name + ' from this PC?', 'Fjern ' + s.name + ' fra denne PC?'), t('Remove', 'Fjern'), () => { HP.removeSeller(s.no); step3(); }) }, icon('x', 13))));
      card.replaceChildren(card.firstChild, h('h2', null, shop.name), h('p.muted', null, t('Shop ', 'Butik ') + shop.no + ' · ' + t('Who is using HiFi Planner?', 'Hvem bruger HiFi Planner?')),
        list.length ? h('.seller-list', null, list) : '',
        h('.row', null, input, h('button.btn.primary', { onclick: go }, t('Log in', 'Log ind'))), err,
        HP.statsNotice && HP.config.analytics && HP.config.analytics.umami ? h('p.stats-note', null, HP.statsNotice()) : null,
        h('button.link', { onclick: () => { LS.del('shop'); step1(); } }, t('Another shop', 'Anden butik')));
      HP.loginNoticeShown = !!(HP.config.analytics && HP.config.analytics.umami);
      setTimeout(() => input.focus(), 50);
    };
    function step1() {
      const err = h('.err');
      const input = h('input', { placeholder: t('Shop number', 'Butiksnummer'), inputMode: 'numeric', autofocus: true, onkeydown: (e) => e.key === 'Enter' && go() });
      // a number not on the list may be created, if it has the shape of a shop number; anything else gets the same plain
      // "unknown" as before, without saying what a shop number looks like
      const go = () => {
        const v = input.value.trim();
        if (known(v)) { if (hasAccount(v)) { LS.set('shop', v); step3(); } else step2(v); return; }
        if (!/^\d{3}$/.test(v)) { err.textContent = t('Unknown shop number.', 'Ukendt butiksnummer.'); return input.select(); }
        card.replaceChildren(card.firstChild, h('h2', null, t('Shop ', 'Butik ') + v),
          h('p.muted', null, t('This shop is not on the list yet. Check that ' + v + ' is your shop number, then create the shop.', 'Butikken er ikke på listen endnu. Tjek, at ' + v + ' er dit butiksnummer, og opret så butikken.')),
          h('.row', null, h('button.btn.primary', { onclick: () => step2(v, true) }, t('Create shop', 'Opret butik')), h('button.btn', { onclick: step1 }, t('Fix the number', 'Ret nummeret'))));
      };
      card.replaceChildren(card.firstChild, h('.row', null, input, h('button.btn.primary', { onclick: go }, t('Enter', 'Log ind'))), err);
      setTimeout(() => input.focus(), 50);
    }
    document.body.append(ov);
    if (known(HP.shop()) && hasAccount(HP.shop())) step3(); else if (known(HP.shop())) step2(HP.shop()); else step1();
  };

  /* ---------- full-screen image viewer (show a customer the rear panel) ---------- */
  Pn.viewer = (pid, face, onFace, item) => {
    const p = cat.get(pid), imgs = HP.imagesOf(p, item); if (!p || !imgs.length) return;
    let f = HP.clamp(face || 0, 0, imgs.length - 1), z = 1, x = 0, y = 0;
    const img = h('img', { draggable: false, alt: p.name, onerror: HP.site.onerr });
    const stage = h('.vstage', null, img), zl = h('span.mono');
    const apply = () => { img.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + z + ')'; zl.textContent = Math.round(z * 100) + '%'; };
    const reset = () => { z = 1; x = 0; y = 0; apply(); };
    const show = (i) => { f = i; img.dataset.fb = HP.site.fallback(imgs[f], 'hd'); img.classList.remove('broken'); img.src = HP.site.src(imgs[f], 'hd'); tabs.forEach((b, j) => b.classList.toggle('on', j === f)); reset(); onFace && onFace(f); };
    const zoomAt = (cx, cy, nz) => { nz = HP.clamp(nz, 1, 8); const r = stage.getBoundingClientRect(), px = cx - r.left - r.width / 2, py = cy - r.top - r.height / 2; x = px - ((px - x) * nz) / z; y = py - ((py - y) * nz) / z; z = nz; if (z === 1) { x = 0; y = 0; } apply(); };
    stage.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(e.clientX, e.clientY, z * Math.exp(-e.deltaY * 0.002)); }, { passive: false });
    stage.addEventListener('dblclick', (e) => zoomAt(e.clientX, e.clientY, z > 1.5 ? 1 : 3));
    // one pointer drags, two fingers pinch; double-tap toggles zoom
    const pts = new Map(); let pinch = null, lastTap = 0;
    const mid = () => { const [a, b] = [...pts.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 }; };
    stage.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return; e.preventDefault(); stage.setPointerCapture(e.pointerId); stage.classList.add('grab');
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX - x, sy: e.clientY - y });
      if (pts.size === 2) { const m = mid(); pinch = { x: m.x, y: m.y, d: m.d }; }
      if (e.pointerType === 'touch' && pts.size === 1) { const now = Date.now(); if (now - lastTap < 300) zoomAt(e.clientX, e.clientY, z > 1.5 ? 1 : 3); lastTap = now; }
    });
    stage.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId); if (!p) return;
      p.x = e.clientX; p.y = e.clientY;
      if (pinch && pts.size === 2) { const m = mid(); zoomAt(pinch.x, pinch.y, z * (m.d / pinch.d)); x += m.x - pinch.x; y += m.y - pinch.y; apply(); pinch = { x: m.x, y: m.y, d: m.d }; }
      else if (!pinch && pts.size === 1) { x = e.clientX - p.sx; y = e.clientY - p.sy; apply(); }
    });
    const lift = (e) => {
      if (!pts.delete(e.pointerId)) return;
      if (pts.size < 2) pinch = null;
      pts.forEach((p) => { p.sx = p.x - x; p.sy = p.y - y; }); // the finger left behind continues from here
      if (!pts.size) stage.classList.remove('grab');
    };
    stage.addEventListener('pointerup', lift); stage.addEventListener('pointercancel', lift);
    const tabs = imgs.map((u, i) => h('button', { onclick: () => show(i) }, i ? t('Back', 'Bagside') : t('Front', 'Forside')));
    const close = () => { ov.remove(); document.removeEventListener('keydown', key, true); };
    const key = (e) => {
      if (e.key === 'Escape') close(); else if (e.key === 'b' || e.key === 'B' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') { if (imgs.length > 1) show((f + 1) % imgs.length); }
      else if (e.key === '+' || e.key === '=') zoomAt(innerWidth / 2, innerHeight / 2, z * 1.4); else if (e.key === '-') zoomAt(innerWidth / 2, innerHeight / 2, z / 1.4); else if (e.key === '0') reset(); else return;
      e.preventDefault(); e.stopPropagation();
    };
    const ov = h('.viewer', null,
      h('.vbar', null, h('.vtitle', null, h('span.brand', null, p.brand + (HP.variantOf(p, item) ? ' · ' + HP.variantOf(p, item).label : '')), h('b', null, p.name)), imgs.length > 1 && h('.vtabs', null, tabs), h('.spacer'),
        h('button.icon-btn', { title: t('Zoom out (−)', 'Zoom ud (−)'), onclick: () => zoomAt(innerWidth / 2, innerHeight / 2, z / 1.4) }, icon('minus')), zl,
        h('button.icon-btn', { title: t('Zoom in (+)', 'Zoom ind (+)'), onclick: () => zoomAt(innerWidth / 2, innerHeight / 2, z * 1.4) }, icon('plus')),
        h('button.icon-btn', { title: t('Reset (0)', 'Nulstil (0)'), onclick: reset }, icon('fit')),
        h('button.icon-btn', { title: t('Close (Esc)', 'Luk (Esc)'), onclick: close }, icon('x'))),
      stage, h('.vhint', null, matchMedia('(pointer: coarse)').matches ? t('Pinch to zoom · double-tap · drag to move', 'Knib for at zoome · dobbelttryk · træk for at flytte') : t('Scroll or double-click to zoom · drag to move · B flips front/back · Esc closes', 'Scroll eller dobbeltklik for at zoome · træk for at flytte · B vender for/bag · Esc lukker')));
    document.body.append(ov); document.addEventListener('keydown', key, true);
    show(f);
  };
})();
