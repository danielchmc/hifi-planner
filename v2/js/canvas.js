/* HiFi Planner v2 — canvas: pan/zoom world, A4 pages, cards, wires, selection, print. */
(function () {
  const HP = window.HP, { h, t, store, catalog: cat, ports: P, snap, clamp, icon } = HP;
  const C = (HP.canvas = {});
  // A4 in world units. 1400 × 1000 (A4 is 1 : 1.414) so every page edge falls on the 20-unit grid and on the 100-unit grid
  // shown when zoomed out; pages are 100 apart for the same reason. Printing scales the page to fit A4 (1.5 mm side margins).
  const LONG = 1400, SHORT = 1000, GAP = 100, GRID = 20;
  const snapGrid = (v) => Math.round(v / GRID) * GRID;
  const SVGNS = 'http://www.w3.org/2000/svg';
  const svg = (tag, attrs) => { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };

  let vp, world, pagesEl, planEl, wiresSvg, itemsEl, chipsEl, guidesSvg, tempSvg, overlay, selbar, marqueeEl, zoomLbl;
  const view = { x: 40, y: 40, z: 0.6 };
  const els = new Map(), geom = new Map(), routes = new Map();
  let stamp = null, ghost = null, tool = null, toolSvg, lastCable = null;
  const snap5 = (v) => Math.round(v / 5) * 5;
  let wiring = null, spaceDown = false, order = '', lastPtr = null, lastImgClick = { id: null, t: 0 };
  C.hd = false;

  /* Pages side by side, each landscape or portrait on its own (2026-11-25): doc.po holds one orientation per page when they differ,
     else doc.orient is every page's. pageSize(i) / pageRect(i) are page i's; without i, page 1's. */
  const ori = (i) => { const d = store.doc; return (d.po && d.po[i || 0]) || d.orient || 'landscape'; };
  const pageSize = (i) => (ori(i) === 'portrait' ? { w: SHORT, h: LONG } : { w: LONG, h: SHORT });
  const pageRect = (i) => { let x = 0; for (let j = 0; j < (i || 0); j++) x += pageSize(j).w + GAP; const s = pageSize(i); return { x, y: 0, w: s.w, h: s.h }; };
  const pagesW = () => pageRect(store.doc.pages).x - GAP, pagesH = () => Math.max(...Array.from({ length: store.doc.pages }, (_, i) => pageSize(i).h));
  C.pageSize = pageSize; C.pageRect = pageRect; C.pageOrient = ori;
  // one orientation for all pages again → doc.orient, no doc.po
  const tidyPo = (d) => { if (!d.po) return; d.po.length = d.pages; for (let i = 0; i < d.pages; i++) if (!d.po[i]) d.po[i] = d.orient || 'landscape'; if (d.po.every((o) => o === d.po[0])) { d.orient = d.po[0]; delete d.po; } };
  const setOri = (d, i, o) => { d.po = Array.from({ length: d.pages }, (_, j) => ori(j)); d.po[i] = o; };
  // turn page i (landscape ↔ portrait): what is on it stays where it is on the page, moved in where it would stick out; the pages
  // after it, and what is on them, move along by the change in width
  const rotate = (i, to) => {
    const d = store.doc, old = pageRect(i), o = to || (ori(i) === 'portrait' ? 'landscape' : 'portrait'); if (o === ori(i)) return false;
    const pageOf = (cx) => { for (let j = 0; j < d.pages; j++) { const r = pageRect(j); if (cx < r.x + r.w + GAP / 2) return j; } return d.pages; };
    const where = d.items.map((it) => { const g = measure(it); return [it, g, pageOf(it.x + g.w / 2)]; });
    setOri(d, i, o);
    const nw = pageRect(i), dx = nw.w - old.w;
    where.forEach(([it, g, p]) => {
      if (p > i) it.x += dx;
      else if (p === i) { it.x = nw.x + clamp(it.x - old.x, 0, Math.max(0, nw.w - g.w)); it.y = clamp(it.y, 0, Math.max(0, nw.h - g.h)); }
    });
    tidyPo(d); return true;
  };
  C.rotatePage = (i) => { if (rotate(i)) { store.commit(); HP.toast(t('Page {} is now ', 'Side {} er nu ').replace('{}', i + 1) + (ori(i) === 'portrait' ? t('portrait', 'stående') : t('landscape', 'liggende')) + '.', { ms: 5000, action: { label: t('Undo', 'Fortryd'), fn: store.undo } }); } };
  // every page landscape or portrait (Filer → A4 …)
  C.rotateAll = (o) => { const d = store.doc; let any = false; for (let i = 0; i < d.pages; i++) any = rotate(i, o) || any; d.orient = o; delete d.po; store.commit(); return any; };

  /* ================= CI marks =================
     A mark is a small lettered symbol on the floor plan. One letter per product (doc.mk keeps the order), the shape shows the
     kind of product, the colour the product. Keys starting with "@" are generic symbols (rack, router, TV…), not products. */
  const MARK_COLORS = ['#1f6feb', '#d1242f', '#1a7f37', '#bc4c00', '#8250df', '#0a7ea4', '#bf3989', '#57606a', '#9a6700', '#0f5132'];
  const SHAPES = { circle: '<circle cx="20" cy="20" r="18.5"/>', square: '<rect x="2.5" y="2.5" width="35" height="35"/>', triangle: '<path d="M20 1.5 39.5 37.5H.5z"/>', diamond: '<path d="M20 .5 39.5 20 20 39.5 .5 20z"/>', hex: '<path d="M10.5 3h19L39.5 20l-10 17h-19L.5 20z"/>' };
  const INK = '#141518';
  const GENERIC = {
    rack: ['Amplifier / rack', 'Forstærker / rack', '<rect x="10" y="10" width="20" height="20"/><path d="M10 16.7h20M10 23.3h20"/>'],
    router: ['Router / network', 'Router / netværk', '<path d="M10.5 17.5a13.5 13.5 0 0 1 19 0M15 22.5a7 7 0 0 1 10 0"/><circle cx="20" cy="28" r="1.6" fill="' + INK + '"/>'],
    tv: ['TV', 'TV', '<rect x="8.5" y="11" width="23" height="14.5"/><path d="M15 30.5h10"/>'],
    listen: ['Listening position', 'Lytteposition', '<circle cx="20" cy="14.5" r="4.5"/><path d="M11 31c0-5 4-8 9-8s9 3 9 8"/>'],
    vol: ['Volume control / keypad', 'Volumenkontrol / betjening', '<circle cx="20" cy="20" r="9.5"/><path d="M20 20l5.5-6.5"/>'],
    outlet: ['Cable outlet', 'Kabeludtag', '<circle cx="20" cy="20" r="10.5"/><circle cx="16" cy="20" r="1.4" fill="' + INK + '"/><circle cx="24" cy="20" r="1.4" fill="' + INK + '"/>'],
  };
  C.GENERIC = GENERIC;
  const SPEAKER_CATS = (HP.CAT_TREE.find((g) => g[0] === 'Speakers') || [0, []])[1];
  function shapeOf(p) {
    const cats = p.cats || [], name = p.name.toLowerCase(), hay = (p.url || '').toLowerCase() + ' ' + name;
    if (p.kind) { // generated catalogue: the website's own type says what it is
      const fx = p.fx || {};
      if (p.kind === 'subwoofer') return 'triangle';
      if (p.kind !== 'speaker') return 'diamond';
      if (fx.mount === 'ceiling' || fx.mount === 'inwall') return /^ccm/.test(name) ? 'circle' : /^cwm/.test(name) ? 'square' : fx.mount === 'ceiling' ? 'circle' : 'square';
      return fx.mount === 'wall' ? 'square' : 'hex';
    }
    if (cats.includes('Subwoofers')) return 'triangle';
    if (cats.includes('CI & Outdoor Speakers')) return /^ccm|ceiling/.test(name) ? 'circle' : /^cwm|in-?wall/.test(name) ? 'square' // the model name beats the website's category
      : /vaeg|væg|\bwall/.test(hay) ? 'square' : /udendoer|udendørs|outdoor/.test(hay) ? 'hex' : 'circle';
    if (cats.includes('On-Wall Speakers')) return 'square';
    if (cats.some((c) => SPEAKER_CATS.includes(c))) return 'hex';
    return 'diamond';
  }
  const SHAPE_NAMES = { circle: ['ceiling speaker', 'loftshøjtaler'], square: ['wall speaker', 'væghøjtaler'], triangle: ['subwoofer', 'subwoofer'], hex: ['speaker', 'højtaler'], diamond: ['electronics', 'elektronik'] };
  const letter = (i) => (i < 26 ? '' : String.fromCharCode(64 + Math.floor(i / 26))) + String.fromCharCode(65 + (i % 26));
  let MK = []; // product keys that have marks, in letter order (recomputed on every render)
  function markKeys() {
    const d = store.doc, present = [];
    d.items.forEach((i) => { if (i.kind === 'mark' && i.k[0] !== '@' && !present.includes(i.k)) present.push(i.k); });
    const keep = (d.mk || []).filter((k) => present.includes(k));
    return keep.concat(present.filter((k) => !keep.includes(k)));
  }
  const normMarks = () => { store.doc.mk = MK = markKeys(); };
  const markIndex = (key) => { const i = MK.indexOf(key); return i < 0 ? MK.length : i; };
  function markHtml(key) {
    const open = '<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">';
    if (key[0] === '@') {
      const g = GENERIC[key.slice(1)] || GENERIC.outlet;
      return open + '<rect x="1.5" y="1.5" width="37" height="37" rx="8" fill="#fff" stroke="' + INK + '" stroke-width="2.4"/><g fill="none" stroke="' + INK + '" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">' + g[2] + '</g></svg>';
    }
    const p = cat.get(key), i = markIndex(key), L = p ? letter(i) : '?', shape = p ? shapeOf(p) : 'circle';
    return open + '<g fill="' + (p ? MARK_COLORS[i % MARK_COLORS.length] : '#8b949e') + '">' + SHAPES[shape] + '</g><text x="20" y="' + (shape === 'triangle' ? 32 : 26.6) + '" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="' +
      (shape === 'triangle' ? (L.length > 1 ? 11 : 15) : L.length > 1 ? 14 : 19) + '" fill="#fff">' + L + '</text></svg>';
  }
  const markTitle = (key) => { if (key[0] === '@') { const g = GENERIC[key.slice(1)]; return g ? t(g[0], g[1]) : ''; } const p = cat.get(key); return p ? letter(markIndex(key)) + ' · ' + p.brand + ' ' + p.name : t('Unknown product', 'Ukendt produkt'); };
  C.markHtml = markHtml; C.markTitle = markTitle;
  /* zones (rooms), scale and cable runs */
  const ZONE_COLORS = ['#0a7ea4', '#8250df', '#1a7f37', '#bc4c00', '#bf3989', '#57606a'];
  const fmtM = (m) => (Math.round(m * 10) / 10).toLocaleString('da-DK', { minimumFractionDigits: 1 }) + ' m';
  const runPx = (it) => it.pts.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - it.pts[i - 1][0], p[1] - it.pts[i - 1][1]) : 0), 0);
  // cable per product: metres over all runs, sold in whole metres
  function cableRows() {
    const d = store.doc, m = new Map();
    d.items.forEach((i) => { if (i.kind !== 'run') return; const k = i.cable || '', r = m.get(k) || { k, runs: 0, px: 0 }; r.runs++; r.px += runPx(i); m.set(k, r); });
    return [...m.values()].map((r) => { const p = r.k && cat.get(r.k), len = d.sc ? r.px / d.sc : 0, qty = Math.ceil(len - 1e-6);
      return { k: r.k, name: p ? p.brand + ' ' + p.name : '', runs: r.runs, m: Math.round(len * 10) / 10, qty, price: p && d.sc ? qty * (p.price || 0) : 0 }; });
  }
  function legendRows() {
    const d = store.doc, n = {}, S = (d.ms || 34) / 2;
    d.items.forEach((i) => { if (i.kind === 'mark' && !i.hid) n[i.k] = (n[i.k] || 0) + 1; });
    const products = MK.map((k) => { const p = cat.get(k); return { k, p, qty: n[k] || 0, price: p ? p.price || 0 : 0, was: p && p.was > p.price ? p.was : 0 }; });
    // a mark, or a product card, belongs to the first room (zone) that contains its centre. Marks outside every room are listed as
    // "Outside the rooms"; cards outside are not (they are usually a wiring diagram on another page). Within a room a product that is
    // both marked and drawn as cards counts once (the larger number), as in the price list.
    const zs = d.items.filter((i) => i.kind === 'zone'), zr = zs.map((z) => ({ name: z.name || '', m: {}, c: {} })), other = { name: null, m: {}, c: {} };
    const zoneAt = (cx, cy) => zs.findIndex((z) => cx >= z.x && cx <= z.x + z.w && cy >= z.y && cy <= z.y + z.h);
    if (zs.length) d.items.forEach((i) => {
      if (i.np || i.hid) return;
      if (i.kind === 'mark' && i.k[0] !== '@') { const zi = zoneAt(i.x + S, i.y + S), r = zi < 0 ? other : zr[zi]; (r.m[i.k] = r.m[i.k] || []).push(null); }
      else if (i.kind === 'product' && cat.get(i.pid)) { const g = measure(i) || { w: 0, h: 0 }, zi = zoneAt(i.x + g.w / 2, i.y + g.h / 2); if (zi >= 0) (zr[zi].c[i.pid] = zr[zi].c[i.pid] || []).push(i); }
    });
    const zones = zr.concat(Object.keys(other.m).length ? [other] : []).map((r) => {
      const ids = [...new Set(MK.filter((k) => r.m[k] || r.c[k]).concat(Object.keys(r.c).filter((k) => !MK.includes(k))))];
      let total = 0;
      const parts = ids.map((k) => {
        const p = cat.get(k), cards = r.c[k] || [], qty = Math.max((r.m[k] || []).length, cards.length);
        // cards carry their colour's price; extra marks beyond the cards are priced as the product
        for (let j = 0; j < qty; j++) total += cards[j] ? HP.priceOf(p, cards[j]).price : p ? p.price || 0 : 0;
        return qty + '× ' + (MK.includes(k) ? letter(MK.indexOf(k)) : p ? p.name : k);
      });
      return { name: r.name, parts: parts.join('   '), total };
    });
    const cables = cableRows();
    return { products, generic: Object.keys(GENERIC).map((g) => '@' + g).filter((k) => n[k]).map((k) => ({ k, qty: n[k] })), zones, cables, sc: d.sc || 0,
      total: products.reduce((s, r) => s + r.price * r.qty, 0) + cables.reduce((s, r) => s + r.price, 0) };
  }

  /* ================= cards ================= */
  // product names are links to hifiklubben.dk. On screen they do nothing (cards are dragged and clicked); the printed PDF keeps them clickable.
  const plink = (url, cls, kids) => (url ? h('a.plink' + (cls ? '.' + cls : ''), { href: url, target: '_blank', rel: 'noopener', tabIndex: -1, draggable: false }, kids) : h('span' + (cls ? '.' + cls : ''), null, kids));
  function cardW(p) {
    const len = (a) => Math.max(0, ...(a || []).map((x) => x.label.length));
    return Math.ceil(Math.max(210, (len(p.in) + len(p.out)) * 6.4 + 54) / 10) * 10;
  }
  function buildCard(p, item) {
    const imgs = HP.imagesOf(p, item), face = clamp(item.face || 0, 0, Math.max(0, imgs.length - 1)), v = HP.variantOf(p, item);
    const img = HP.imgEl(imgs[face] || '', C.hd ? 'hd' : 'card', { alt: p.name });
    const port = (x, side) => { const dm = P.dom(x, side); // digital or analogue: on the port for wiring, and in its tooltip
      return h('.port.' + side, { data: { key: x.key, side, conn: P.conn(x.conn, x, side), color: P.colorOf(x), dom: dm }, title: (P.CONNECTORS[P.conn(x.conn, x, side)] || '') + (dm ? ' · ' + t(P.DOM_LABEL[dm].en, P.DOM_LABEL[dm].da) : '') }, h('i.dot.c-' + P.colorOf(x)), h('span.lbl', null, x.label)); };
    const hasIO = (p.in || []).length || (p.out || []).length;
    return h('.card', { style: { width: cardW(p) + 'px' } },
      MK.includes(p.id) && h('span.card-mark', { title: t('Marked on the floor plan as ', 'Markeret på plantegningen som ') + letter(MK.indexOf(p.id)), html: markHtml(p.id) }),
      (p.bt || p.wifi) && h('.fabs', null, p.bt && h('span.fab', { title: 'Bluetooth' }, icon('bt')), p.wifi && h('span.fab', { title: 'WiFi' }, icon('wifi'))),
      h('.card-head', null, h('span.brand', null, p.brand, v && !item.len && h('span.vlabel', null, ' · ' + v.label),
          p.gone && h('span.gone-tag.no-print', { title: p.goneWhy === 'outlet' ? t('No longer sold new: hifiklubben.dk only has outlet units', 'Sælges ikke længere som ny: hifiklubben.dk har kun outlet-eksemplarer') : p.goneWhy === 'nosku' ? t('No SKU: not a product HiFi Klubben sells', 'Intet varenummer (SKU): ikke et produkt HiFi Klubben sælger') : t('No longer on hifiklubben.dk', 'Ikke længere på hifiklubben.dk') }, t('DISCONTINUED', 'UDGÅET')),
          p.review && h('span.gone-tag.auto.no-print', { title: t('Added automatically from hifiklubben.dk. Inputs/outputs are suggested from the website and not checked yet.', 'Tilføjet automatisk fra hifiklubben.dk. Ind-/udgange er foreslået ud fra hjemmesiden og ikke kontrolleret endnu.') }, 'AUTO')),
        (() => { const u = HP.productUrl(p, item); return plink(u, 'name', [C.cardName(p, item), u ? h('span.plink-ic.print-only', null, ' ↗') : null]); })()), // no ↗ without a page (generic devices)
      h('.card-img', { title: imgs.length > 1 ? t('Click to flip front/back. Double-click to inspect.', 'Klik for at vende for/bag. Dobbeltklik for at se nærmere.') : t('Double-click to inspect', 'Dobbeltklik for at se nærmere') }, img,
        imgs.length > 1 && h('span.face', null, face ? t('BACK', 'BAG') : t('FRONT', 'FRONT')),
        imgs.length > 0 && h('button.inspect.no-print', { title: t('Inspect image (Alt+I)', 'Se billedet nærmere (Alt+I)'), data: { inspect: '1' } }, icon('search', 13)),
        cat.hasLengths(p) && (() => { // a cable's length, like a variant: a click lists the lengths. By the metre: − 3 m +
          const G = cat.cableGroup(p), o = cat.cableOpt(G, p.id, item.len);
          if (G.metre) return C.metreStepper(item);
          return h('button.vpill.no-print', { data: { lmenu: '1' }, title: G.metre ? t('Sold by the metre', 'Sælges i metermål') : t('Length: ', 'Længde: ') + G.opts.map((x) => x.label).join(', ') },
            h('span.vl', null, G.metre ? lenM(item.m || 1) : o ? o.label : t('Length', 'Længde')), G.metre ? null : h('span.vn', null, G.opts.length), icon('chevron-down', 10));
        })(),
        (p.vars || []).length > 1 && (C.varStyle(p) === 'dots'
          // variants that are distinct colours: a dot each, one click to switch
          ? h('.swatches.no-print', null, p.vars.slice(0, 8).map((x) => h('button.sw' + ((v ? v.sku : '') === x.sku ? '.on' : ''), { title: x.label + ' · ' + HP.money(x.price), data: { var: x.sku }, style: { background: HP.site.swatch(x) } })),
            p.vars.length > 8 && h('span.more', null, '+' + (p.vars.length - 8)))
          // anything else (TV sizes, models, lengths, colours that look alike): the chosen one by name; a click lists them all
          : h('button.vpill.no-print', { data: { vmenu: '1' }, title: t('Variant: ', 'Variant: ') + p.vars.map((x) => x.label).join(', ') },
            C.varStyle(p) === 'pill-colour' && v ? h('i.vsw', { style: { background: HP.site.swatch(v) } }) : null,
            h('span.vl', null, v ? v.label : t('Choose', 'Vælg')), h('span.vn', null, p.vars.length), icon('chevron-down', 10)))),
      hasIO ? h('.card-io', null, h('.col.in', null, (p.in || []).map((x) => port(x, 'in'))), h('.col.out', null, (p.out || []).map((x) => port(x, 'out')))) : null,
      // a system's parts that are not sold on their own: listed in place of inputs and outputs (the whole system, if it has no other parts)
      (p.rest || []).length ? h('.card-incl', { title: p.whole ? t('A system sold as one item. Its parts are not sold on their own, so it has no inputs or outputs here.', 'Et system, der sælges som én vare. Delene sælges ikke enkeltvis, så det har ingen ind- og udgange her.')
          : t('Parts of this system that are not sold on their own. Priced with the system.', 'Dele af systemet, der ikke sælges enkeltvis. Prissat med systemet.') },
        h('span.ci-h', null, p.whole ? t('System · includes', 'System · indeholder') : t('Only sold in this system', 'Sælges kun i systemet')),
        p.rest.map((x) => h('span.ci-p', null, cat.restName(x, p.brand)))) : null);
  }
  C.buildCard = buildCard; C.cardW = cardW;
  const cardScale = () => store.doc.cardScale || 1;
  const portStep = (s) => 10 * Math.max(1, Math.ceil(1.4 * s - 1e-9)); // world units between two ports (see gridH)
  C.cardScale = cardScale;

  // a wire's cable as shown on the wire and in its tooltip: the name with the chosen length or metres
  const stripLen = (s) => String(s || '').replace(/[\s,-]*\d+(?:[.,]\d+)?\s?m$/i, '').trim();
  const lenM = (m) => String(m).replace('.', ',') + ' m';
  const nMissing = () => (HP.complete ? HP.complete.missing() : 0);
  C.cableName = (c, p) => {
    if (!p) return '';
    const l = c && c.lv && (p.lens || []).find((x) => x.sku === c.lv);
    if (l) return stripLen(p.name) + ' ' + l.label;
    if (c && c.m) return stripLen(p.name) + ' ' + String(c.m).replace('.', ',') + ' m';
    // a card whose own length the website stopped selling (lenGone) is priced at the cable's cheapest length: name that length
    const d = !(c && (c.lv || c.m)) && p.lenGone && (p.lens || []).find((x) => x.price === p.price);
    if (d) return stripLen(p.name) + ' ' + d.label;
    return p.name;
  };
  C.cablePrice = (c, p) => (c && c.m ? Math.ceil(c.m) * (p.price || 0) : HP.priceOf(p, c && c.lv ? { len: c.lv } : null).price);
  C.stripLen = stripLen;
  C.lenLabel = (p) => { const m = cat.lenOf(p); return m ? lenM(m) : ''; };
  // a card's name: a cable that comes in several lengths is named with the card's length (Black Lab - Sub 3 m, Rocket 33 4 m)
  C.cardName = (p, it) => {
    if (!cat.hasLengths(p)) return p.name;
    const G = cat.cableGroup(p), o = cat.cableOpt(G, p.id, it && it.len), base = stripLen(p.name) || p.name;
    return G.metre ? base + ' ' + lenM((it && it.m) || 1) : o ? base + ' ' + o.label : p.name;
  };
  /* Metres for cable sold by the metre: − N m + (like the Kort − % + stepper). The number can be typed (digits only; Enter or
     leaving the field saves, Esc cancels, ↑/↓ step by 1). Whole metres 1–99, as cable is cut in the shop. One step for Undo each. */
  const M_MIN = 1, M_MAX = 99;
  C.setMetres = (id, m) => {
    const it = store.item(id); if (!it) return;
    m = Math.max(M_MIN, Math.min(M_MAX, Math.round(+m || 0))); if (!m || m === (it.m || 1)) return render();
    it.m = m; HP.LS.set('cableLen', m); store.commit();
  };
  // item: a card ({ id, m }) or, with onSet, any { m } (the cable picker: onSet(m) on every change, nothing is saved here)
  C.metreStepper = (item, onSet) => {
    const clampM = (m) => Math.max(M_MIN, Math.min(M_MAX, Math.round(+m || 0) || M_MIN)), cur = () => item.m || 1;
    const set = onSet ? (m) => { item.m = clampM(m); inp.value = String(item.m); sync(); onSet(item.m); } : (m) => C.setMetres(item.id, m);
    const inp = h('input.mval', { type: 'text', inputMode: 'numeric', pattern: '[0-9]*', maxLength: 2, value: String(cur()), title: t('Metres: type a number, or use − / +', 'Meter: skriv et tal, eller brug − / +'),
      oninput: (e) => { const v = e.target.value.replace(/\D/g, '').slice(0, 2); if (v !== e.target.value) e.target.value = v; if (onSet && +v >= M_MIN) { item.m = clampM(v); sync(); onSet(item.m); } },
      onkeydown: (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); if (onSet) { set(e.target.value || cur()); onSet(item.m, true); } else e.target.blur(); }
        else if (e.key === 'Escape') { if (!onSet) { e.preventDefault(); e.target.value = String(cur()); e.target.blur(); } }
        else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const m = clampM((+e.target.value || cur()) + (e.key === 'ArrowUp' ? 1 : -1)); e.target.value = String(m); if (onSet) set(m); }
      },
      onfocus: (e) => e.target.select(),
      onblur: (e) => { if (e.target.value !== String(cur()) || !e.target.value) set(e.target.value || cur()); } });
    const step = (d) => h('button.mbtn', { type: 'button', data: onSet ? {} : { mstep: String(d) }, title: d < 0 ? t('1 m less', '1 m mindre') : t('1 m more', '1 m mere'),
      onclick: onSet ? (e) => { e.stopPropagation(); set(cur() + d); } : null }, d < 0 ? '−' : '+');
    const minus = step(-1), plus = step(1);
    const sync = () => { minus.disabled = cur() <= M_MIN; plus.disabled = cur() >= M_MAX; };
    sync();
    return h('.mstep' + (onSet ? '' : '.no-print'), { title: t('Sold by the metre', 'Sælges i metermål'), onclick: onSet ? (e) => e.stopPropagation() : null }, minus, inp, h('span.munit', null, 'm'), plus);
  };
  // a cable card's lengths (or metres): picking one changes the card's product and/or its website length
  const METRES = [1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 15, 20, 25, 30];
  C.lengthMenu = (id, anchor, x, y) => {
    const it = store.item(id), p = it && cat.get(it.pid), G = cat.cableGroup(p); if (!G || !cat.hasLengths(p)) return;
    const r = anchor ? anchor.getBoundingClientRect() : null, at = [r ? r.left : x, r ? r.bottom + 4 : y];
    if (G.metre) { // the card's own − N m + field
      const f = document.querySelector('.item[data-id="' + id + '"] .mval'); if (f) return f.focus();
      const ms = [...new Set(METRES.concat(it.m ? [it.m] : []))].sort((a, b) => a - b);
      return HP.menu(at[0], at[1], [{ head: t('Metres', 'Meter') + ' · ' + HP.money(p.price) + ' / m' }].concat(ms.map((m) => ({ label: lenM(m) + '  ·  ' + HP.money(m * (p.price || 0)), on: (it.m || 1) === m,
        fn: () => { it.m = m; HP.LS.set('cableLen', m); store.commit(); } }))), anchor);
    }
    const cur = cat.cableOpt(G, it.pid, it.len);
    HP.menu(at[0], at[1], [{ head: t('Length', 'Længde') }].concat(G.opts.map((o) => ({ label: o.label + '  ·  ' + HP.money(o.price) + (o.was > o.price ? '  (' + t('was ', 'før ') + HP.money(o.was) + ')' : ''), on: o === cur,
      fn: () => {
        if (o === cur) return;
        HP.LS.set('cableLen', o.m);
        if (o.id !== it.pid && store.doc.conns.some((c) => c.a.item === id || c.b.item === id)) { C.replaceItem(id, o.id); } // ports to carry over
        else if (o.id !== it.pid) { it.pid = o.id; it.face = 0; delete it.v; }
        const now = store.item(id); if (!now) return;
        if (o.lv) now.len = o.lv; else delete now.len;
        store.commit();
      } }))), anchor);
  };

  function priceRows() {
    const d = store.doc, rows = new Map();
    const add = (p, cable, it, perM) => {
      if (!p) return;
      const pr = HP.priceOf(p, it), key = p.id + '|' + (pr.label || ''), vv = HP.variantOf(p, it);
      const r = rows.get(key) || { key, name: p.brand + ' ' + (it && it.len && pr.label ? stripLen(p.name) + ' ' + pr.label : p.name + (pr.label ? ' (' + pr.label + ')' : '')), url: HP.productUrl(p, it), img: (HP.imagesOf(p, it) || [])[0] || (p.img || [])[0] || '', sku: (vv && vv.sku) || p.sku || '', price: pr.price, was: pr.was, qty: 0, cable };
      if (perM) { r.cableM = true; r.name = p.brand + ' ' + (stripLen(p.name) || p.name); } // sold by the metre: qty is metres
      if (!(pr.price > 0)) r.noPrice = true; // no price from the website (gone, or not linked): shown as "Ingen pris", never as 0,-
      r.qty++; rows.set(key, r);
    };
    // systems: every complete set of cards placed from one bundle (sy) is one line at the bundle price, its parts listed under it;
    // "was" is what the parts cost one by one (or the website's own before-price, if higher). Cards left over (a part deleted, an
    // extra card) are priced on their own below.
    const used = new Set(), sysHave = {};
    const bySy = {}; d.items.forEach((it) => { if (it.kind === 'product' && !it.np && !it.hid && it.sy && cat.get(it.pid)) (bySy[it.sy] = bySy[it.sy] || []).push(it); });
    Object.keys(bySy).forEach((sku) => {
      const b = cat.system(sku); if (!b) return;
      const pool = bySy[sku];
      const n = Math.min(...b.parts.map((x) => Math.floor(pool.filter((it) => it.pid === x.id).length / x.qty)));
      if (!(n >= 1)) return;
      // each of the n systems priced as its cards are (cat.sysPrice: only the website's default combination has a price for now);
      // systems in the same variants share a line, others get one each, named with their variants ("… · 65\"")
      const take = {};
      b.parts.forEach((x) => { take[x.id] = pool.filter((it) => it.pid === x.id && !used.has(it.id)).slice(0, x.qty * n); take[x.id].forEach((it) => used.add(it.id)); sysHave[x.id] = (sysHave[x.id] || 0) + take[x.id].length; });
      for (let k = 0; k < n; k++) {
        const its = []; b.parts.forEach((x) => its.push(...take[x.id].slice(k * x.qty, (k + 1) * x.qty)));
        // the bundle's own combination keeps the line key 'sys|<SKU>' (price adjustments made before stay on it); another gets its variants
        const sp = cat.sysPrice(b, its), key = 'sys|' + sku + (sp.other ? '|' + sp.picks.join('|') : ''), row = rows.get(key);
        if (row) { row.qty++; row.ids.push(...its.map((it) => it.id)); continue; }
        const r = { key, name: cat.systemName(b) + (sp.picks.length ? ' · ' + sp.picks.join(', ') : ''), url: b.url ? 'https://www.hifiklubben.dk' + b.url : '', sku, price: sp.price, was: sp.was, qty: 1, cable: false, sys: true,
          parts: cat.sysPartsText(b) };
        // another variant than the website's default combination: no price on purpose (cat.sysPrice), never calculated
        if (sp.other) { r.noPrice = true; r.varNoPrice = true; }
        Object.defineProperty(r, 'ids', { value: its.map((it) => it.id) }); // the line's cards (C.rowKeyOf), not part of the line's data
        rows.set(key, r);
      }
    });
    // items with np ("not priced") are left out, e.g. a diagram card that only explains the wiring
    d.items.forEach((it) => {
      if (it.kind !== 'product' || it.np || it.hid || used.has(it.id)) return; // hidden (Oversigt) or "not priced": not counted
      if ((cat.get(it.pid) || {}).generic) return; // a generic device (js/generic.js): the customer's own or not for sale, never priced
      const p = cat.get(it.pid);
      if (it.m && cat.isPerMetre(p)) { for (let i = 0; i < Math.ceil(it.m); i++) add(p, true, null, true); return; } // a cable card by the metre: per started metre
      add(p, false, it);
    });
    const mc = {};
    d.items.forEach((it) => { if (it.kind === 'mark' && !it.np && !it.hid && it.k[0] !== '@') mc[it.k] = (mc[it.k] || 0) + 1; });
    for (const pid in mc) { // a product placed as marks and also drawn as cards is the same hardware: count the larger number once
      const p = cat.get(pid); let have = 0;
      rows.forEach((r, key) => { if (key.startsWith(pid + '|')) have += r.qty; });
      have += sysHave[pid] || 0; // cards inside a system count too
      for (let i = have; i < mc[pid]; i++) add(p, false, null);
    }
    // a wire's cable: in the chosen length (lv), or by the metre (m metres, counted per started metre like cable runs)
    d.conns.forEach((c) => {
      if (C.isHidden(c.a.item) || C.isHidden(c.b.item)) return;
      const ad = c.ad && cat.get(c.ad); if (ad) add(ad, true); // the adapter in the chain (a Y-splitter…)
      const p = c.cable && cat.get(c.cable); if (!p) return; if (c.m) { for (let i = 0; i < Math.ceil(c.m); i++) add(p, true, null, true); } else add(p, true, c.lv ? { len: c.lv } : null);
    });
    cableRows().forEach((r) => { if (r.k && d.sc) for (let i = 0; i < r.qty; i++) add(cat.get(r.k), true); });
    const list = [...rows.values()].sort((a, b) => a.cable - b.cable);
    return applyPr(list, d.pr);
  }
  /* Price adjustments (d.pr, set in Prisjusteringer; for this proposal only, the catalogue is not touched), as in Business Central:
       l[key].p  Change Price: the line's unit price          l[key].d  Line Discount Amount: kr off the line
       ta        Total Disc Amount: kr off the whole proposal tp        Total Discount %: % off the whole proposal (one or the other)
     Every line gets: list (the website's unit price), base (its before-price: the website's FØR price, else the list price),
     amount (the line's amount after its own price and discount), and tshare (its share of a total discount, spread over the lines
     by amount, rounded to whole kroner, the remainder on the largest line: what an order line in Business Central gets).
     price stays the unit price shown; was is set when the customer pays less than the before-price (so "Spar x %" shows). */
  function applyPr(list, pr) {
    const L = (pr && pr.l) || {};
    list.forEach((r) => {
      const o = L[r.key] || {};
      r.list = r.price; r.base = Math.max(r.was || 0, r.price);
      if (o.p != null && o.p >= 0) { r.price = o.p; r.custom = true; r.noPrice = false; } // a price set by hand counts
      // the line discount is kept as a percentage (r), as Business Central keeps Line Discount %: the amount follows the quantity and
      // the unit price, so a discount survives a card being added, removed or deleted and added back (d: kroner, before 2026-11-24)
      const g = r.price * r.qty, dk = o.r != null ? Math.round(g * o.r) / 100 : o.d || 0;
      r.ldisc = Math.max(0, Math.min(dk, g)); if (r.ldisc) r.custom = true;
      r.amount = r.price * r.qty - r.ldisc;
      r.was = r.amount < r.base * r.qty ? r.base : 0;
    });
    const sub = list.reduce((s, r) => s + r.amount, 0);
    let tdisc = pr ? (pr.ta ? pr.ta : pr.tp ? Math.round(sub * pr.tp / 100) : 0) : 0;
    tdisc = Math.max(0, Math.min(tdisc, sub));
    list.forEach((r) => { r.tshare = 0; });
    if (tdisc && sub) {
      let left = tdisc;
      list.forEach((r) => { r.tshare = Math.floor(tdisc * r.amount / sub); left -= r.tshare; });
      const big = list.reduce((a, b) => (b.amount > a.amount ? b : a), list[0]); big.tshare += left;
    }
    const total = sub - tdisc, before = list.reduce((s, r) => s + r.base * r.qty, 0);
    return { list, sub, tdisc, tpct: pr && pr.tp && !pr.ta ? pr.tp : 0, total, saving: Math.max(0, before - total), custom: !!tdisc || list.some((r) => r.custom) };
  }
  C.applyPr = applyPr;
  // the price-list line a card is counted on (its key in d.pr.l)
  C.rowKeyOf = (it) => {
    const p = it && cat.get(it.pid); if (!p) return '';
    if (it.sy) { const r = C.priceRows().list.find((x) => x.sys && x.ids && x.ids.includes(it.id)); if (r) return r.key; }
    if (it.m && cat.isPerMetre(p)) return p.id + '|';
    return p.id + '|' + (HP.priceOf(p, it).label || '');
  };
  C.priceRows = priceRows;

  function buildItem(it) {
    const d = store.doc;
    if (it.kind === 'product') {
      const p = cat.get(it.pid);
      if (!p) return h('.card.missing', { style: { width: '210px' } }, h('.card-head', null, h('span.brand', null, t('Unknown product', 'Ukendt produkt')), h('span.name', null, it.pid)));
      const pv = HP.ioOf(p, it), card = buildCard(pv, it); // the inputs and outputs of the card's variant, if it has its own
      // the card's frame on the 20-unit grid at every card size (60–125 %), so cards line up with each other and the grid
      { const s = cardScale(); card.style.width = Math.ceil(cardW(pv) * s / GRID - 1e-6) * GRID / s + 'px'; card.style.setProperty('--pp', portStep(s) / s + 'px'); }
      /* Screen-only marks (2026-11-28) never change the card's size: System and Pris ændret are small flags on the top edge (not
         in the layout), and a card left out of the price list has a grey, dashed frame instead of a tag (Oversigt says why).
         None of it is printed or shown to the customer (C.sheets takes them off). */
      const flags = h('.card-flags.no-print');
      const sb = it.sy && cat.system(it.sy);
      if (sb) flags.append(h('span.sys-tag', { title: t('Part of the system ', 'Del af systemet ') + cat.systemName(sb) + t(' (priced as the system while all its parts are on the canvas)', ' (prissat som systemet, så længe alle dele er på lærredet)') }, 'System'));
      { const c = cardPr(it); if (c) flags.append(h('span.pp-ctag', { title: t('Price adjustment for this proposal: ', 'Prisjustering i dette tilbud: ') + HP.money(c.price) + (c.ldisc ? t(' less ', ' minus ') + HP.money(c.ldisc) + t(' discount', ' i rabat') : '') + (c.qty > 1 ? t(' (the line, ', ' (linjen, ') + c.qty + t(' pcs)', ' stk.)') : '') }, t('Price changed', 'Pris ændret'))); }
      if (flags.childNodes.length) card.append(flags);
      if (it.np) card.classList.add('np');
      return card;
    }
    if (it.kind === 'text') {
      // Tab / Enter in the title jumps to the paragraph, Shift+Tab jumps back
      const jump = (from, e) => {
        e.preventDefault();
        const sel = from.classList.contains('note-title') ? '.note-body' : '.note-title';
        from.blur(); // saves the field; the text box is redrawn, so find the other field again afterwards
        const box = els.get(it.id), to = box && box.querySelector(sel); if (!to) return;
        to.focus(); const r = document.createRange(); r.selectNodeContents(to); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
      };
      const edit = (cls, key, ph) => {
        const el = h(cls, { contentEditable: 'true', data: { ph }, textContent: it[key] || '',
          onkeydown(e) {
            if (e.key === 'Tab') jump(el, e);
            else if (e.key === 'Enter' && key === 'title' && !e.shiftKey) jump(el, e);
          },
          onblur(e) { const v = e.target.innerText.replace(/\n+$/, ''); if (v !== (it[key] || '')) { it[key] = v; store.commit(); } } });
        el.setAttribute('spellcheck', 'false'); el.setAttribute('autocorrect', 'off'); el.setAttribute('autocapitalize', 'off'); // no red underlines
        return el;
      };
      return h('.note', { style: { width: it.w + 'px', minHeight: it.h + 'px' } }, h('.note-grip', { title: t('Drag to move', 'Træk for at flytte') }),
        !it.noTitle && edit('.note-title' + (it.noBody ? '.solo' : ''), 'title', t('Title', 'Titel')),
        !it.noBody && edit('.note-body', 'body', t('Write something…', 'Skriv noget…')), h('i.resize.no-print'));
    }
    if (it.kind === 'prices') {
      const { list, total, saving, sub, tdisc, tpct } = priceRows();
      const pct = (r) => Math.round((1 - r.amount / (r.was * r.qty)) * 100), noPrice = list.filter((r) => r.noPrice).length;
      // rooms drawn in CI mode: what each room gets (marks and product cards inside it), with a subtotal (cables are not tied to a room)
      const roomRows = () => { const z = legendRows().zones; return z.length ? [h('.lsec', null, t('Per room (floor plan)', 'Pr. rum (plantegning)')), h('table.rooms', null, z.map((r) => h('tr', null,
        h('td.zn', null, r.name === null ? t('Outside the rooms', 'Uden for rum') : r.name || t('Room', 'Rum')), h('td.zp', null, r.parts || '–'), h('td.p', null, r.total ? HP.money(r.total) : ''))))] : null; };
      const ps = HP.panels.priceState && HP.panels.priceState();
      const band = ps ? h('.pp-band.no-print', { onpointerdown: (e) => e.stopPropagation() }, icon('tag', 12),
        h('span', null, ps.active ? t('Price adjustments · ', 'Prisjusteringer · ') + ps.text : t('Price adjustments saved · ', 'Prisjusteringer gemt · ') + ps.text),
        h('button', { onclick: () => HP.panels.projectPrices() }, t('Edit', 'Rediger')), h('button', { onclick: () => HP.panels.clearProjectPrices() }, t('Clear', 'Ryd'))) : null;
      return h('.prices', null, h('.prices-head', null, t('Items & prices', 'Varer & priser'),
          h('button.pl-pp.no-print', { title: t('Price adjustments: change prices and give discounts for this proposal', 'Prisjusteringer: ændr priser og giv rabat i dette tilbud'), onpointerdown: (e) => e.stopPropagation(), onclick: () => HP.panels.projectPrices() }, icon('tag', 12), t('Prices', 'Priser'))),
        band,
        list.length ? h('table', null, list.map((r) => h('tr', null, h('td.q', null, r.cableM ? r.qty + ' m' : r.qty > 1 ? r.qty + '×' : ''),
          h('td', null, r.sys ? h('span.systag', null, 'System') : null, plink(r.url, '', r.name), r.was ? h('span.save', null, t('Save ', 'Spar ') + pct(r) + '%') : null,
            r.custom ? h('span.pp-tag.no-print', { title: t('Price adjustment: ', 'Prisjustering: ') + HP.money(r.price) + (r.ldisc ? t(', discount ', ', rabat ') + HP.money(r.ldisc) : '') }, t('custom', 'tilpasset')) : null, r.sys ? h('.sysparts', null, r.parts) : null),
          h('td.p', null, r.noPrice ? h('span.noprice', null, t('No price', 'Ingen pris')) : [r.was ? h('s', null, HP.money(r.was * r.qty)) : null, HP.money(r.amount)])))) : h('.muted', null, t('No products yet', 'Ingen produkter endnu')),
        roomRows(),
        tdisc ? h('.prices-sub', null, h('span', null, t('Subtotal', 'Subtotal')), h('span', null, HP.money(sub))) : null,
        tdisc ? h('.prices-disc', null, h('span', null, t('Discount', 'Rabat') + (tpct ? ' ' + String(tpct).replace('.', ',') + ' %' : '')), h('span', null, '−' + HP.money(tdisc))) : null,
        h('.prices-total', null, h('span', null, t('Total', 'Total')), h('span', null, HP.money(total))),
        saving > 0 && h('.prices-saving', null, h('span', null, t('You save', 'Du sparer')), h('span', null, HP.money(saving))),
        h('.prices-note', null, t('Prices from hifiklubben.dk on ', 'Priser fra hifiklubben.dk pr. ') + HP.pricesStamp() + (HP.pricesGuarded() ? t('. Campaign prices are not shown.', '. Kampagnepriser er ikke vist.') : '')),
        // on screen only: the prices are too old to trust a campaign price (HP.STALE_HOURS)
        HP.pricesGuarded() ? h('.pl-stale.no-print', null, icon('warn', 13), h('span', null, t('Prices are {} old: campaign prices are not shown. Check the till.', 'Priserne er {} gamle: kampagnepriser vises ikke. Tjek kassen.').replace('{}', HP.pricesAgeText()))) : null,
        noPrice ? h('.pl-stale.no-print', null, icon('warn', 13), h('span', null, noPrice + t(' item(s) without a price are not in the total. Check the till.', ' vare(r) uden pris er ikke med i totalen. Tjek kassen.'))) : null,
        // a system in another variant than its default combination (cat.sysPrice): no price on purpose, for now
        list.some((r) => r.varNoPrice) ? h('.pl-stale.no-print', null, icon('warn', 13), h('span', null, t('HiFi Planner cannot price a system in other variants than its default yet: each combination has its own price on hifiklubben.dk. Look it up there and set it in Price adjustments.', 'HiFi Planner kan endnu ikke prissætte et system i andre varianter end standard: hver kombination har sin egen pris på hifiklubben.dk. Slå den op der, og sæt den i Prisjusteringer.'))) : null,
        // on screen only: connections still without a cable, and the way to complete the proposal
        nMissing() ? h('button.pl-nudge.no-print', { onpointerdown: (e) => e.stopPropagation(), onclick: () => HP.complete.open() }, icon('cable', 13),
          nMissing() + ' ' + t(nMissing() === 1 ? 'connection without a cable' : 'connections without a cable', nMissing() === 1 ? 'forbindelse uden kabel' : 'forbindelser uden kabel'), h('b', null, t('Related products →', 'Relaterede produkter →'))) : null);
    }
    if (it.kind === 'zone') {
      const col = ZONE_COLORS[d.items.filter((i) => i.kind === 'zone').indexOf(it) % ZONE_COLORS.length];
      const nm = h('.zone-name', { contentEditable: 'true', data: { ph: t('Room name', 'Rumnavn') }, textContent: it.name || '', style: { background: col },
        onkeydown(e) { if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); nm.blur(); } },
        onblur() { const v = nm.innerText.trim(); if (v !== (it.name || '')) { it.name = v; store.commit(); } } });
      nm.setAttribute('spellcheck', 'false');
      return h('.zone', { style: { width: it.w + 'px', height: it.h + 'px', borderColor: col } },
        h('.zone-tab', null, h('i.zgrip.no-print', { style: { background: col }, title: t('Drag to move the room', 'Træk for at flytte rummet') }), nm), h('i.resize.no-print', { style: { background: col } }));
    }
    if (it.kind === 'run') {
      const w = Math.max(1, ...it.pts.map((p) => p[0])), hh = Math.max(1, ...it.pts.map((p) => p[1])), dd = 'M' + it.pts.map((p) => p.join(',')).join(' L');
      let half = runPx(it) / 2, mid = it.pts[0];
      for (let i = 1; i < it.pts.length; i++) { const a = it.pts[i - 1], b = it.pts[i], seg = Math.hypot(b[0] - a[0], b[1] - a[1]); if (half <= seg) { const f = seg ? half / seg : 0; mid = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; break; } half -= seg; }
      const a = it.pts[0], b = it.pts[it.pts.length - 1], cp = it.cable && cat.get(it.cable);
      return h('.run' + (cp ? '.has' : ''), { style: { width: w + 'px', height: hh + 'px' }, title: cp ? cp.brand + ' ' + cp.name : t('Cable run: no cable chosen', 'Kabeltræk: intet kabel valgt'),
        html: '<svg width="' + w + '" height="' + hh + '"><path class="hit" d="' + dd + '"/><path class="line" d="' + dd + '"/><circle cx="' + a[0] + '" cy="' + a[1] + '" r="3.5"/><circle cx="' + b[0] + '" cy="' + b[1] + '" r="3.5"/></svg>' },
        h('span.rl', { style: { left: mid[0] + 'px', top: mid[1] + 'px' } }, d.sc ? fmtM(runPx(it) / d.sc) : '? m'));
    }
    if (it.kind === 'mark') { const S = d.ms || 34; return h('.mark' + (it.np ? '.np' : ''), { style: { width: S + 'px', height: S + 'px' }, title: markTitle(it.k), html: markHtml(it.k) }); }
    if (it.kind === 'legend') {
      const { products, generic, cables, sc } = legendRows();
      const bar = sc ? [5, 2, 1, 0.5].find((m) => m * sc <= 150) || 0.25 : 0;
      return h('.prices.legend', null, h('.prices-head', null, t('On the floor plan', 'På plantegningen')),
        products.length || generic.length ? h('table', null,
          products.map((r) => h('tr', null, h('td.lm', null, h('span', { html: markHtml(r.k) })),
            h('td.li', null, r.p && (r.p.img || [])[0] ? HP.imgEl(r.p.img[0], 'thumb') : null),
            h('td', null, r.p ? [h('span.lb', null, r.p.brand), plink(HP.productUrl(r.p), '', r.p.name), h('span.ls', null, shapeOf(r.p) === 'hex' && ((r.p.cats || []).includes('CI & Outdoor Speakers') || (r.p.fx || {}).mount === 'outdoor') ? t('outdoor speaker', 'udendørshøjtaler') : t(SHAPE_NAMES[shapeOf(r.p)][0], SHAPE_NAMES[shapeOf(r.p)][1]))] : t('Unknown product', 'Ukendt produkt')),
            h('td.q', null, r.qty + ' ' + t(r.qty === 1 ? 'pc' : 'pcs', 'stk')))),
          generic.map((r) => h('tr.lg', null, h('td.lm', null, h('span', { html: markHtml(r.k) })), h('td', { colSpan: 2 }, markTitle(r.k)), h('td.q', null, r.qty > 1 ? r.qty + ' ' + t('pcs', 'stk') : ''))))
          : h('.muted', null, t('No marks yet. Switch on CI mode and click a product to place marks.', 'Ingen mærker endnu. Slå CI-tilstand til, og klik på et produkt for at placere mærker.')),
        cables.length ? [h('.lsec', null, t('Installation cable', 'Installationskabel')), h('table', null, cables.map((c) => h('tr', null,
          h('td.zn', null, c.name || h('span.muted2', null, t('Cable not chosen', 'Kabel ikke valgt'))),
          h('td.zp', null, c.runs + ' ' + t(c.runs === 1 ? 'run' : 'runs', 'træk') + (sc ? ' · ' + fmtM(c.m) : '')))))] : null,
        cables.length && !sc ? h('.lnote', null, t('Set the scale to get cable lengths.', 'Sæt målestokken for at få kabellængder.')) : null,
        bar ? h('.lscale', null, h('i', { style: { width: bar * sc + 'px' } }), (bar + ' m').replace('.', ',')) : null);
    }
    if (it.kind === 'plan') return h('.plan' + (it.lock ? '.locked' : ''), { style: { width: it.w + 'px', height: it.h + 'px' } }, h('img', { src: store.planSrc || '', draggable: false }), h('i.resize.no-print'));
    return h('div');
  }
  function itemSig(it) {
    const d = store.doc, L = HP.lang();
    if (it.kind === 'product') { const c = cardPr(it); return ['p', it.pid, it.face, it.v, it.len, it.m, it.np, MK.indexOf(it.pid), cardScale(), C.hd, cat.version, L, c ? c.price + '/' + c.ldisc : ''].join('|'); }
    if (it.kind === 'mark') return ['m', it.k, it.np, MK.indexOf(it.k), d.ms, cat.version, L].join('|');
    if (it.kind === 'zone') return ['z', it.w, it.h, it.name, d.items.filter((i) => i.kind === 'zone').indexOf(it), L].join('|');
    if (it.kind === 'run') return ['c', JSON.stringify(it.pts), it.cable, d.sc, cat.version, L].join('|');
    if (it.kind === 'legend') { const r = legendRows(); return 'l' + JSON.stringify([r.products.map((x) => [x.k, x.qty]), r.generic, r.cables.map((c) => [c.k, c.runs, c.m]), r.sc]) + cat.version + L; }
    if (it.kind === 'text') return ['t', it.w, it.h, it.title, it.body, it.noTitle ? 1 : 0, it.noBody ? 1 : 0, L].join('|');
    if (it.kind === 'prices') return 'r' + JSON.stringify(priceRows()) + JSON.stringify(legendRows().zones) + L + HP.today() + '|' + nMissing();
    if (it.kind === 'plan') return ['f', it.w, it.h, it.lock, (store.planSrc || '').length].join('|');
    return '';
  }

  let rendered = false; // after the first drawing is on screen, new cards animate in
  // the price-list lines with a price adjustment, worked out once per render: a card on one gets a "Pris ændret" tag (screen only)
  let prCustom = new Map();
  const cardPr = (it) => {
    if (it.kind !== 'product' || it.np || it.hid || !prCustom.size) return null;
    const p = cat.get(it.pid); if (!p) return null;
    if (it.sy) { const k = [...prCustom.keys()].find((x) => x === 'sys|' + it.sy || x.startsWith('sys|' + it.sy + '|')); if (k && C.rowKeyOf(it) === k) return prCustom.get(k); }
    return prCustom.get(it.m && cat.isPerMetre(p) ? p.id + '|' : p.id + '|' + (HP.priceOf(p, it).label || '')) || null;
  };
  // a card's height on the 20-unit grid (at its card size): the frame grows a little at the bottom, so no mark, name on two lines or
  // number of ports leaves a card a few units off the grid. Worked out again when the fonts have loaded (C.init).
  /* Ports on the grid too (2026-11-28): cards snap to 10 units, so a port lines up with a port on another card only when both sit on
     a 10-unit line. The ports are a whole number of 10 units apart (portStep: 10, 20 or 30 at the card size, so a row is 14–25 px
     on the card), and the first one is moved down onto the next 10-unit line from the card's top edge (padding over the ports).
     Two cards whose ports should meet can then always be placed so the wire runs dead straight. */
  function gridH(el) {
    el.style.minHeight = ''; const io = el.querySelector('.card-io'); if (io) io.style.paddingTop = '';
    const h0 = el.offsetHeight; if (!h0) return;
    const s = cardScale(), d = io && io.querySelector('.port .dot');
    if (d) {
      const er = el.getBoundingClientRect(), k = er.height / h0, r = d.getBoundingClientRect();
      if (k > 0) {
        const c = (r.top + r.height / 2 - er.top) / k, want = Math.ceil(c * s / 10 - 1e-6) * 10 / s; // the first port's centre, in card px
        if (want - c > 0.01) io.style.paddingTop = parseFloat(getComputedStyle(io).paddingTop) + (want - c) + 'px';
      }
    }
    el.style.minHeight = Math.ceil(el.offsetHeight * s / GRID - 1e-6) * GRID / s + 'px';
  }
  const refitCards = () => { els.forEach((el, id) => { const it = store.item(id); if (it && it.kind === 'product') gridH(el); }); geom.clear(); renderWires(); };
  function renderItems() {
    const seen = new Set(), fresh = [];
    prCustom = new Map(store.doc.pr ? priceRows().list.filter((r) => r.custom).map((r) => [r.key, r]) : []);
    MK = markKeys();
    store.doc.items.forEach((it) => {
      seen.add(it.id);
      const sig = itemSig(it);
      let el = els.get(it.id);
      if (!el || el._sig !== sig) {
        const ne = buildItem(it); ne._sig = sig; ne.dataset.id = it.id; ne.classList.add('item', 'k-' + it.kind);
        if (el) el.replaceWith(ne); else if (it.kind === 'plan') planEl.prepend(ne); else (it.kind === 'zone' ? planEl : itemsEl).append(ne); // plan and rooms sit under everything else
        if (!el && rendered) fresh.push(ne);
        els.set(it.id, ne); el = ne; geom.delete(it.id);
        if (it.kind === 'product') gridH(ne);
      }
      el.style.left = it.x + 'px'; el.style.top = it.y + 'px';
      if (it.kind === 'product') { const s = cardScale(); el.style.transform = s !== 1 ? 'scale(' + s + ')' : ''; }
      el.classList.toggle('sel', store.sel.has(it.id));
      if (el.classList.contains('hid') !== !!it.hid) { el.classList.toggle('hid', !!it.hid); geom.delete(it.id); } // hidden in Oversigt: not drawn, not printed, not priced (measured again when shown)
    });
    for (const [id, el] of els) if (!seen.has(id)) { el.remove(); els.delete(id); geom.delete(id); }
    // cards that are new on the canvas fade in: a few at a time (added, pasted, a system), not a whole drawing being opened
    if (fresh.length && fresh.length <= 12 && !HP.reducedMotion()) fresh.forEach((ne) => { ne.classList.add('enter'); setTimeout(() => ne.classList.remove('enter'), 260); });
    rendered = true;
    const ord = store.doc.items.map((i) => i.id).join(',');
    if (ord !== order) { order = ord; store.doc.items.forEach((it) => { const el = els.get(it.id); if (el && it.kind !== 'plan' && it.kind !== 'zone') itemsEl.append(el); }); }
  }
  function measure(it) {
    let g = geom.get(it.id);
    const el = els.get(it.id);
    // 2026-12-06: a card that is not laid out (hidden in Oversigt: display none) has no size or port places to measure. Nothing
    // is kept for it, so it is measured properly once it is shown again (its wires used to hang from the card's corner).
    if (!g && el && !el.offsetWidth && !el.offsetHeight) return { w: 0, h: 0, p: {}, x: {} };
    if (!g && el) {
      const lifted = el.style.scale || el.style.rotate || el.style.translate, keep = lifted && [el.style.translate, el.style.rotate, el.style.scale];
      if (lifted) { el.style.translate = el.style.rotate = el.style.scale = ''; } // measured flat, not while lifted
      const s = it.kind === 'product' ? cardScale() : 1;
      g = { w: el.offsetWidth * s, h: el.offsetHeight * s, p: {}, x: {} };
      // each port: the centre of its dot, measured on screen relative to the card and divided by the zoom, so borders, fractions of a
      // pixel and the card scale are all included (offsetTop counted from inside the card's border and rounded: wires sat about 1 unit
      // too high). Relative to the card, so an animation moving the whole card does not matter.
      const er = el.getBoundingClientRect(), onScreen = er.width > 0 && el.offsetWidth > 0;
      // the zoom actually on screen, read off the card itself (its laid-out width against its width on screen) rather than taken
      // from view.z: the two can differ on a phone (the customer view's wires were drawn several times too long)
      const z = onScreen ? er.width / (el.offsetWidth * s) : 1;
      el.querySelectorAll('.port').forEach((pe) => {
        const k = pe.dataset.side + ':' + pe.dataset.key, d = pe.querySelector('.dot');
        if (onScreen && d) { const r = d.getBoundingClientRect(); g.p[k] = Math.round((r.top + r.height / 2 - er.top) / z); g.x[k] = Math.round((r.left + r.width / 2 - er.left) / z); } // whole units: the ports sit on 10-unit lines (gridH), and fractions of a pixel no longer give a 1 px jog
        else g.p[k] = (pe.offsetTop + pe.offsetHeight / 2) * s;
      });
      geom.set(it.id, g);
      if (lifted) [el.style.translate, el.style.rotate, el.style.scale] = keep;
    }
    return g || { w: 0, h: 0, p: {} };
  }
  /* ---------- lifting a card off the canvas (2026-12-01) ----------
     A product card picked up grows a little (4 %), rises a few units and casts a deeper, softer shadow; while it moves it leans a
     little in the direction it is going (up to 3°, from the pointer's speed), and when it stops it straightens. Let go, it settles
     back onto the canvas with a slight give. Everything turns about the card's middle, and the wires stay on the ports: a port's
     place is worked out the same way (liftPt), so they lean and rise with it. Springs, per card; off with "reduce motion". */
  const lifts = new Map(); let liftRaf = 0;
  function liftPt(it, qx, qy) { // where a point of a card (units from its corner) is on the canvas while the card is lifted
    const L = lifts.get(it.id); if (!L) return [qx, qy];
    const g = measure(it), cx = g.w / 2, cy = g.h / 2, a = (L.r * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    const dx = (qx - cx) * L.s, dy = (qy - cy) * L.s;
    return [cx + dx * c - dy * s, cy + dx * s + dy * c + L.ty];
  }
  function liftApply(it) {
    const el = els.get(it.id), L = lifts.get(it.id); if (!el) return;
    if (!L) { el.style.translate = el.style.rotate = el.style.scale = ''; return; }
    const [x0, y0] = liftPt(it, 0, 0); // the card's corner: translate, then turn and scale about the corner (the transform origin)
    el.style.translate = x0 + 'px ' + y0 + 'px'; el.style.rotate = L.r.toFixed(2) + 'deg'; el.style.scale = L.s.toFixed(4);
  }
  function liftTick() {
    liftRaf = 0; let busy = false;
    lifts.forEach((L, id) => {
      const it = store.item(id); if (!it) return lifts.delete(id);
      const T = L.tgt; let err = 0;
      [['s', 'vs', 0.22, 0.62], ['ty', 'vty', 0.22, 0.62], ['r', 'vr', 0.16, 0.7]].forEach(([k, v, kk, damp]) => {
        L[v] = L[v] * damp + (T[k] - L[k]) * kk; L[k] += L[v]; err = Math.max(err, Math.abs(T[k] - L[k]) * (k === 's' ? 100 : 1), Math.abs(L[v]) * (k === 's' ? 100 : 1));
      });
      if (T.done && err < 0.02) { lifts.delete(id); liftApply(it); return; }
      if (!T.done || err >= 0.02) busy = true;
      liftApply(it);
    });
    renderWires(); placeBar();
    if (busy) liftRaf = requestAnimationFrame(liftTick);
  }
  function liftTo(it, tgt) {
    if (it.kind !== 'product' || !HP.motion() || HP.prefs.get('cardLift') === false) return; // seller can turn the lift-off effect off
    if (!lifts.has(it.id)) lifts.set(it.id, { s: 1, ty: 0, r: 0, vs: 0, vty: 0, vr: 0 });
    lifts.get(it.id).tgt = tgt;
    if (!liftRaf) liftRaf = requestAnimationFrame(liftTick);
  }
  function portPos(itemId, side, key) {
    const it = store.item(itemId); if (!it) return null;
    const g = measure(it), k = side + ':' + key, y = g.p[k];
    if (y == null) return null;
    const [qx, qy] = liftPt(it, g.x && g.x[k] != null ? g.x[k] : side === 'in' ? 0 : g.w, y); // lifted: where the port has gone with the card
    return { x: it.x + qx, y: it.y + qy };
  }
  const portDef = (itemId, side, key) => { const it = store.item(itemId), p = it && HP.ioOf(cat.get(it.pid), it); return p && (p[side] || []).find((x) => x.key === key); };
  function connInfo(c) {
    const a = portDef(c.a.item, 'out', c.a.key), b = portDef(c.b.item, 'in', c.b.key);
    const cable = c.cable ? cat.get(c.cable) : null, ad = c.ad ? cat.get(c.ad) : null;
    const clash = !!(a && b && P.domClash(a, b)); // digital into analogue (or the other way): never works, whatever the plugs
    return { a, b, conn: a ? P.conn(a.conn, a) : 'other', color: a ? P.colorOf(a) : 'other', warn: !!(a && b && ((!P.compatible(a.conn, b.conn) && !ad) || clash)), cable, ad, clash,
      plugs: (clash ? [domClashMsg(a, b)] : []).concat((cable || ad) && a && b ? P.chainIssues(cable, ad, a, b) : []) }; // male/female or mono/stereo that does not fit (through the adapter, if any)
  }
  function domClashMsg(a, b) {
    return P.dom(a, 'out') === 'd' ? { code: 'clash', en: 'A digital output into an analogue input: it needs a DAC in between', da: 'En digital udgang i en analog indgang: der skal en DAC imellem' }
      : { code: 'clash', en: 'An analogue output into a digital input: it does not work (use an analogue input)', da: 'En analog udgang i en digital indgang: det virker ikke (brug en analog indgang)' };
  }
  C.connInfo = connInfo;

  /* ================= wires ================= */
  function route(c, lane) {
    const a = portPos(c.a.item, 'out', c.a.key), b = portPos(c.b.item, 'in', c.b.key);
    if (!a || !b) return null;
    const S = 20, sh = c.shift || 0;
    if (b.x - a.x >= 2 * S) {
      const mx = clamp((a.x + b.x) / 2 + sh + lane, a.x + S, b.x - S);
      return { pts: [[a.x, a.y], [mx, a.y], [mx, b.y], [b.x, b.y]], axis: 'x', mid: [mx, (a.y + b.y) / 2] };
    }
    const ia = store.item(c.a.item), ib = store.item(c.b.item), ga = measure(ia), gb = measure(ib);
    const botA = ia.y + ga.h, botB = ib.y + gb.h;
    let my = botA + 20 <= ib.y ? (botA + ib.y) / 2 : botB + 20 <= ia.y ? (botB + ia.y) / 2 : Math.max(botA, botB) + 24;
    my += sh + lane;
    const x1 = a.x + S + Math.abs(lane), x2 = b.x - S - Math.abs(lane);
    return { pts: [[a.x, a.y], [x1, a.y], [x1, my], [x2, my], [x2, b.y], [b.x, b.y]], axis: 'y', mid: [(x1 + x2) / 2, my] };
  }
  /* Crossings (2026-12-02): where a horizontal run of one wire crosses a vertical run of another, the horizontal one dips under it in
     a small half circle (a U), so crossing wires never look connected. `hops` = [{ x, y }] on this wire's horizontal runs. */
  const HOP = 7, HOP_DOWN = true; // radius; true = a U under the crossing wire, false = a bridge over it
  function pathD(pts, r, hops) {
    let px = pts[0][0], py = pts[0][1], d = 'M' + px + ',' + py;
    const line = (x, y) => {
      if (hops && hops.length && Math.abs(y - py) < 0.5 && Math.abs(x - px) > 2 * HOP) {
        const dir = x > px ? 1 : -1, sweep = (dir > 0) === HOP_DOWN ? 0 : 1;
        const xs = hops.filter((q) => Math.abs(q.y - y) < 0.5 && (q.x - px) * dir > HOP && (x - q.x) * dir > HOP).map((q) => q.x).sort((a, b) => (a - b) * dir);
        // crossings closer than one dip apart (wires side by side in their lanes) share one wider dip; the same crossing twice, once
        const groups = []; xs.forEach((q) => { const g = groups[groups.length - 1]; if (g && (q - g[1]) * dir < 2 * HOP + 2) g[1] = q; else groups.push([q, q]); });
        groups.forEach(([a, b]) => { const rx = Math.abs(b - a) / 2 + HOP;
          d += ' L' + (a - HOP * dir) + ',' + y + ' A' + rx + ',' + HOP + ' 0 0 ' + sweep + ' ' + (b + HOP * dir) + ',' + y; });
      }
      d += ' L' + x + ',' + y; px = x; py = y;
    };
    for (let i = 1; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
      const d1 = Math.hypot(x1 - x0, y1 - y0), d2 = Math.hypot(x2 - x1, y2 - y1), rr = Math.min(r, d1 / 2, d2 / 2);
      if (rr < 0.5) { line(x1, y1); continue; }
      line(x1 - ((x1 - x0) / d1) * rr, y1 - ((y1 - y0) / d1) * rr);
      px = x1 + ((x2 - x1) / d2) * rr; py = y1 + ((y2 - y1) / d2) * rr;
      d += ' Q' + x1 + ',' + y1 + ' ' + px + ',' + py;
    }
    const l = pts[pts.length - 1];
    line(l[0], l[1]);
    return d;
  }
  // every crossing between wires: a horizontal run of one wire through a vertical run of another, clear of both runs' ends (so a
  // wire's own bend, a T-junction or a corner never counts). Wires from the same output are a split, not a crossing: skipped.
  function wireHops(list) {
    const M = 7 + HOP + 2, out = new Map();
    const runs = list.map(({ c, r }) => { const P = simplify(r.pts), H = [], V = [];
      for (let i = 0; i < P.length - 1; i++) { const [x0, y0] = P[i], [x1, y1] = P[i + 1];
        if (Math.abs(y1 - y0) < 0.5 && Math.abs(x1 - x0) > 0.5) H.push({ y: y0, lo: Math.min(x0, x1), hi: Math.max(x0, x1) });
        else if (Math.abs(x1 - x0) < 0.5 && Math.abs(y1 - y0) > 0.5) V.push({ x: x0, lo: Math.min(y0, y1), hi: Math.max(y0, y1) }); }
      return { c, H, V, src: c.a.item + '|' + c.a.key }; });
    runs.forEach((A) => runs.forEach((B) => {
      if (A === B || A.src === B.src) return;
      A.H.forEach((hh) => B.V.forEach((vv) => {
        if (vv.x > hh.lo + M && vv.x < hh.hi - M && hh.y > vv.lo + M && hh.y < vv.hi - M) { const l = out.get(A.c.id) || []; l.push({ x: vv.x, y: hh.y }); out.set(A.c.id, l); }
      }));
    }));
    return out;
  }
  /* A wire's cable label sits on the wire where it takes the least room: on the longest horizontal stretch it fits on, else turned
     90° on a vertical stretch (reading upwards), else (no stretch long enough) across the middle as before. A label slides along its
     stretch to stay clear of labels already placed. Sizes are measured once per text (world units, so the zoom does not matter). */
  const chipSize = new Map();
  // a wire's bends without the points that lie on a straight line (the router can give a zero-length or a straight-through bend)
  const simplify = (pts) => pts.filter((q, i) => i === 0 || i === pts.length - 1 || !((Math.abs(pts[i - 1][0] - q[0]) < 0.5 && Math.abs(pts[i + 1][0] - q[0]) < 0.5) || (Math.abs(pts[i - 1][1] - q[1]) < 0.5 && Math.abs(pts[i + 1][1] - q[1]) < 0.5)));
  // the point at fraction f (0–1) of a wire's length, and whether it is on a horizontal stretch
  function pathAt(pts, f) {
    const P = simplify(pts), L = P.slice(1).map((q, i) => Math.hypot(q[0] - P[i][0], q[1] - P[i][1])), tot = L.reduce((a, b) => a + b, 0) || 1;
    let d = Math.max(0, Math.min(1, f)) * tot;
    for (let i = 0; i < L.length; i++) {
      if (d <= L[i] || i === L.length - 1) { const u = L[i] ? Math.min(1, d / L[i]) : 0, a = P[i], b = P[i + 1]; return { x: a[0] + (b[0] - a[0]) * u, y: a[1] + (b[1] - a[1]) * u, horiz: Math.abs(b[1] - a[1]) < 0.5 }; }
      d -= L[i];
    }
    return { x: P[0][0], y: P[0][1], horiz: true };
  }
  // the fraction of a wire's length nearest to a point
  function pathFrac(pts, x, y) {
    const P = simplify(pts); let best = Infinity, at = 0, run = 0, tot = 0;
    for (let i = 0; i < P.length - 1; i++) {
      const [ax, ay] = P[i], [bx, by] = P[i + 1], l = Math.hypot(bx - ax, by - ay), u = l ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / (l * l))) : 0;
      const dd = Math.hypot(ax + (bx - ax) * u - x, ay + (by - ay) * u - y); if (dd < best) { best = dd; at = run + u * l; }
      run += l;
    }
    tot = run || 1; return at / tot;
  }
  const pathLen = (pts) => { const P = simplify(pts); let t = 0; for (let i = 1; i < P.length; i++) t += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); return t || 1; };
  // a hand-placed label stops with its edge 4 units from the port at either end, so it never covers the cards' port names
  const clampLp = (pts, lp, w) => { const m = Math.min(0.5, (w / 2 + 4) / pathLen(pts)); return Math.max(m, Math.min(1 - m, lp)); };
  function placeChip(el, pts, taken, lp) {
    const k = el.className.replace(/\s*\bvert\b/, '') + '|' + el.textContent;
    let wh = chipSize.get(k);
    if (!wh) { wh = [el.offsetWidth, el.offsetHeight]; if (wh[0]) chipSize.set(k, wh); }
    const [w, hh] = wh, PAD = 8;
    if (lp != null) { // placed by hand (dragged along the wire): there, along the stretch it is on
      const q = pathAt(pts, clampLp(pts, lp, w)); el.style.left = q.x + 'px'; el.style.top = q.y + 'px'; el.classList.toggle('vert', !q.horiz); el.classList.add('moved');
      taken.push(q.horiz ? { x: q.x - w / 2, y: q.y - hh / 2, w, h: hh } : { x: q.x - hh / 2, y: q.y - w / 2, w: hh, h: w }); return;
    }
    const hit = (r) => taken.some((q) => r.x < q.x + q.w + 2 && q.x < r.x + r.w + 2 && r.y < q.y + q.h + 2 && q.y < r.y + r.h + 2);
    if (w) {
      const P = simplify(pts);
      const segs = [];
      for (let i = 0; i < P.length - 1; i++) {
        const [x0, y0] = P[i], [x1, y1] = P[i + 1], horiz = Math.abs(y1 - y0) < 0.5, len = horiz ? Math.abs(x1 - x0) : Math.abs(y1 - y0);
        if (len >= w + 2 * PAD) segs.push({ x0, y0, x1, y1, horiz, len });
      }
      segs.sort((a, b) => (b.horiz - a.horiz) || b.len - a.len);
      for (const sg of segs) {
        const free = (sg.len - w - 2 * PAD) / 2, cx0 = (sg.x0 + sg.x1) / 2, cy0 = (sg.y0 + sg.y1) / 2;
        for (let n = 0; n < 21; n++) {
          const off = (n % 2 ? 1 : -1) * Math.ceil(n / 2) * 12; if (Math.abs(off) > free) continue;
          const cx = sg.horiz ? cx0 + off : cx0, cy = sg.horiz ? cy0 : cy0 + off;
          const r = sg.horiz ? { x: cx - w / 2, y: cy - hh / 2, w, h: hh } : { x: cx - hh / 2, y: cy - w / 2, w: hh, h: w };
          if (hit(r)) continue;
          taken.push(r); el.style.left = cx + 'px'; el.style.top = cy + 'px'; el.classList.toggle('vert', !sg.horiz); return;
        }
      }
    }
    const l = parseFloat(el.style.left), tp = parseFloat(el.style.top); // as before: across the middle of the wire
    taken.push({ x: l - w / 2, y: tp - hh / 2, w, h: hh });
  }
  /* ---------- wires that do not jump (2026-12-01; made subtler the same day) ----------
     While a card is dragged, its wires follow it exactly, as before. Only when a wire's route changes shape all at once (the cards
     change sides and the wire has to go round a card, a lane shifts, a card is undone back into place) does the wire glide from its
     old shape to the new one, in about a fifth of a second, easing out with no overshoot; its ends stay on the ports throughout.
     For that each wire is held as 64 points spread evenly along it; a jump is a change in the directions of its runs (right, down,
     left…), or its points moving more than 40 units differently from its two ends. While gliding a wire is drawn as a smooth curve through its points; settled, as
     before (straight runs and rounded bends). Off with "reduce motion", in print and when the tab changes (another drawing). */
  const NW = 64, wireState = new Map();
  let wireGen = 0, wireRaf = 0, wireT = 0;
  function resample(pts, n) {
    const L = [0]; for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const tot = L[L.length - 1] || 1, out = []; let j = 1;
    for (let k = 0; k < n; k++) {
      const s = (tot * k) / (n - 1); while (j < pts.length - 1 && L[j] < s) j++;
      const seg = L[j] - L[j - 1] || 1, f = Math.max(0, Math.min(1, (s - L[j - 1]) / seg));
      out.push([pts[j - 1][0] + (pts[j][0] - pts[j - 1][0]) * f, pts[j - 1][1] + (pts[j][1] - pts[j - 1][1]) * f]);
    }
    return out;
  }
  const smoothD = (P) => { let d = 'M' + P[0][0].toFixed(1) + ',' + P[0][1].toFixed(1); for (let i = 1; i < P.length - 1; i++) d += ' Q' + P[i][0].toFixed(1) + ',' + P[i][1].toFixed(1) + ' ' + ((P[i][0] + P[i + 1][0]) / 2).toFixed(1) + ',' + ((P[i][1] + P[i + 1][1]) / 2).toFixed(1); const l = P[P.length - 1]; return d + ' L' + l[0].toFixed(1) + ',' + l[1].toFixed(1); };
  // a route's shape: the directions of its runs (right, down, left…); a wire changes shape when the cards change sides
  const routeSig = (pts) => { let o = ''; for (let i = 1; i < pts.length; i++) { const dx = pts[i][0] - pts[i - 1][0], dy = pts[i][1] - pts[i - 1][1]; if (Math.abs(dx) + Math.abs(dy) < 0.5) continue; const c = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'r' : 'l') : dy > 0 ? 'd' : 'u'; if (o[o.length - 1] !== c) o += c; } return o; };
  // how far the wire's shape changed: each point's move, less the move the two ends would give it
  function shapeJump(X, T) {
    const a0 = [T[0][0] - X[0][0], T[0][1] - X[0][1]], a1 = [T[NW - 1][0] - X[NW - 1][0], T[NW - 1][1] - X[NW - 1][1]];
    let m = 0;
    for (let i = 1; i < NW - 1; i++) { const f = i / (NW - 1), ex = a0[0] + (a1[0] - a0[0]) * f, ey = a0[1] + (a1[1] - a0[1]) * f; m = Math.max(m, Math.abs(T[i][0] - X[i][0] - ex) + Math.abs(T[i][1] - X[i][1] - ey)); }
    return m;
  }
  function wireTick(now) {
    wireRaf = 0; const dt = Math.min(50, now - (wireT || now - 16)); wireT = now;
    const k = 1 - Math.exp(-dt / 55); // eases out: about 95 % of the way in 165 ms
    let busy = false;
    wireState.forEach((s) => {
      if (!s.moving) return;
      let err = 0;
      for (let i = 0; i < NW; i++) {
        const x = s.x[i], T = s.T[i];
        if (i === 0 || i === NW - 1) { x[0] = T[0]; x[1] = T[1]; continue; } // the ends stay on the ports
        x[0] += (T[0] - x[0]) * k; x[1] += (T[1] - x[1]) * k;
        err = Math.max(err, Math.abs(T[0] - x[0]) + Math.abs(T[1] - x[1]));
      }
      if (err < 0.4) { s.moving = false; s.x = s.T.map((p) => p.slice()); s.els.forEach((el) => el.isConnected && el.setAttribute('d', s.final)); return; }
      busy = true; const dd = smoothD(s.x); s.els.forEach((el) => el.isConnected && el.setAttribute('d', dd));
    });
    if (busy) wireRaf = requestAnimationFrame(wireTick); else wireT = 0;
  }
  // the route a wire should take now; returns the path to draw this frame (the route itself, or where the wire has got to)
  function wireTo(id, pts, final) {
    const T = resample(pts, NW), sig = routeSig(pts); let s = wireState.get(id);
    if (!s || !HP.motion() || document.body.classList.contains('printing')) { s = { x: T.map((p) => p.slice()), moving: false }; wireState.set(id, s); }
    s.final = final; s.gen = wireGen; s.els = [];
    if (s.moving && sig === s.sig) { // gliding, and the card goes on moving: the glide moves along with it, so it still ends on time
      for (let i = 0; i < NW; i++) { s.x[i][0] += T[i][0] - s.T[i][0]; s.x[i][1] += T[i][1] - s.T[i][1]; }
      s.T = T;
    } else if (s.moving) { // gliding, and the shape changes again: it heads for the new shape; the ends go with the card at once
      s.T = T; s.x[0] = T[0].slice(); s.x[NW - 1] = T[NW - 1].slice();
    } else if (s.sig !== undefined && (sig !== s.sig || shapeJump(s.x, T) > 40)) { s.T = T; s.moving = true; s.x[0] = T[0].slice(); s.x[NW - 1] = T[NW - 1].slice(); }
    else { s.T = T; s.x = T.map((p) => p.slice()); } // the same shape (a card being dragged): follow exactly
    s.sig = sig;
    if (s.moving && !wireRaf) wireRaf = requestAnimationFrame(wireTick);
    return s.moving ? smoothD(s.x) : final;
  }
  HP.on('swapped', () => wireState.clear()); // another tab's drawing: its wires are drawn where they are
  function settleWires() { wireState.forEach((s) => { if (!s.moving) return; s.moving = false; s.x = s.T.map((p) => p.slice()); s.els.forEach((el) => el.setAttribute('d', s.final)); }); }
  function renderWires() {
    const d = store.doc, taken = [], later = []; // labels placed by hand first, the automatic ones then keep clear of them
    wireGen++;
    wiresSvg.textContent = ''; chipsEl.textContent = ''; routes.clear();
    world.querySelectorAll('.port.on').forEach((e) => e.classList.remove('on'));
    const bySrc = {};
    d.conns.forEach((c) => (bySrc[c.a.item] = bySrc[c.a.item] || []).push(c));
    // lanes: wires from different outputs of one card are spread 8 apart so their bends don't run on top of each other; wires from
    // the SAME output share one lane (2026-12-02), so they leave the port as one line and only part where their routes do
    const lanes = new Map();
    Object.values(bySrc).forEach((list) => {
      const ports = [...new Set(list.map((c) => c.a.key))].map((k) => [k, (portPos(list[0].a.item, 'out', k) || { y: 0 }).y]).sort((p, q) => p[1] - q[1]);
      const laneOf = new Map(ports.map(([k], i) => [k, (i - (ports.length - 1) / 2) * 8]));
      list.forEach((c) => lanes.set(c.id, laneOf.get(c.a.key)));
    });
    const drawn = []; // every visible wire's route first, so the crossings between them are known before any is drawn
    d.conns.forEach((c) => {
      if (C.isHidden(c.a.item) || C.isHidden(c.b.item)) return; // a wire to a hidden card is hidden with it (and its cable is not priced)
      const r = route(c, lanes.get(c.id) || 0); if (r) drawn.push({ c, r });
    });
    const hops = wireHops(drawn);
    drawn.forEach(({ c, r }) => {
      routes.set(c.id, r);
      const info = connInfo(c), fin = pathD(r.pts, 7, hops.get(c.id)), dd = wireTo(c.id, r.pts, fin), sel = store.selConns.has(c.id);
      const g = svg('g', { class: 'wire c-' + info.color + (sel ? ' sel' : '') + (info.warn ? ' warn' : ''), 'data-id': c.id });
      const line = svg('path', { class: 'line', d: dd });
      { const t0 = freshW.get(c.id), age = t0 ? performance.now() - t0 : 1e9; // a wire just drawn by Forbind automatisk draws itself in
        if (age < 700) { g.classList.add('fresh'); line.setAttribute('pathLength', 1); line.style.animationDelay = -age + 'ms'; } else if (t0) freshW.delete(c.id); }
      const hit = svg('path', { class: 'hit', d: dd });
      g.append(hit, line); wireState.get(c.id).els = [hit, line]; // the spring moves these until the wire has settled
      wiresSvg.append(g);
      [[c.a, 'out'], [c.b, 'in']].forEach(([e, side]) => { const el = els.get(e.item), pe = el && el.querySelector('.port.' + side + '[data-key="' + e.key + '"]'); if (pe) pe.classList.add('on'); });
      if (info.cable || info.ad || info.warn) {
        const pw = info.plugs.length, bad = info.warn || pw;
        const adTxt = info.ad ? ' + ' + C.stripLen(info.ad.name).replace(/\s+-\s+/g, ' ') : '';
        chipsEl.append(h('.chip.c-' + info.color + (bad ? '.warn' : '') + (sel ? '.sel' : ''), { data: { id: c.id }, style: { left: r.mid[0] + 'px', top: r.mid[1] + 'px' },
          title: (info.cable ? info.cable.brand + ' ' + C.cableName(c, info.cable) + ' · ' + HP.money(C.cablePrice(c, info.cable)) : info.ad ? '' : info.clash ? t('Digital and analogue do not mix', 'Digitalt og analogt passer ikke sammen') : t('Connector types do not match', 'Stiktyperne passer ikke sammen'))
            + (info.ad ? (info.cable ? '\n+ ' : '') + info.ad.brand + ' ' + info.ad.name + ' · ' + HP.money(HP.priceOf(info.ad).price) : '')
            + (pw ? '\n⚠ ' + info.plugs.map((x) => t(x.en, x.da)).join('\n⚠ ') : '') },
          bad ? h('span.no-print', null, icon('warn', 11)) : null, (info.cable ? C.cableName(c, info.cable).replace(/\s+-\s+/g, ' ') : info.ad ? '' : t('Mismatch', 'Passer ikke')) + (info.cable ? adTxt : adTxt.slice(3))));
        (c.lp != null ? placeChip(chipsEl.lastChild, r.pts, taken, c.lp) : later.push([chipsEl.lastChild, r.pts]));
      }
    });
    later.forEach(([el, pts]) => placeChip(el, pts, taken));
    wireState.forEach((s, id) => { if (s.gen !== wireGen) wireState.delete(id); }); // wires that are gone
  }

  /* ================= pages ================= */
  function renderPages() {
    const d = store.doc;
    pagesEl.textContent = '';
    for (let i = 0; i < d.pages; i++) {
      const r = pageRect(i);
      pagesEl.append(h('.page', { style: { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' } },
        h('.page-label.no-print', null, h('span', null, 'A4 · ' + (ori(i) === 'portrait' ? t('portrait', 'stående') : t('landscape', 'liggende')) + ' · ' + (i + 1) + '/' + d.pages),
          // turn this page: landscape ↔ portrait
          h('button.page-rot', { title: t('Turn this page (portrait / landscape)', 'Drej siden (stående / liggende)'), onpointerdown: (e) => e.stopPropagation(), onclick: () => C.rotatePage(i) }, icon('rotate', 12), h('span', null, ori(i) === 'portrait' ? t('Landscape', 'Liggende') : t('Portrait', 'Stående')))),
        i === d.pages - 1 && d.pages > 1 && h('button.page-x.no-print', { title: t('Remove page', 'Fjern side'), onclick: () => { d.pages--; tidyPo(d); store.commit(); } }, icon('x', 14)),
        h('.page-foot', null, h('span', { html: HP.klubbenSvg() }),
          h('.page-meta', null, h('div.shopline', null, [HP.shopProfile().name, HP.shopProfile().phone && t('Tel. ', 'Tlf. ') + HP.shopProfile().phone, HP.shopProfile().email].filter(Boolean).join('  ·  ')),
            h('div', null, [HP.seller() && t('Your adviser: ', 'Din rådgiver: ') + HP.seller().name, d.name, HP.today(), d.pages > 1 && (i + 1) + '/' + d.pages].filter(Boolean).join('  ·  '))))));
    }
    const r = pageRect(d.pages), last = pageSize(d.pages - 1);
    // a new page turns the way the last one does
    pagesEl.append(h('button.page-add.no-print', { style: { left: r.x + 'px', top: '0px', height: last.h + 'px' }, title: t('Add an A4 page', 'Tilføj en A4-side'), onclick: () => { const o = ori(d.pages - 1); if (d.po || o !== (d.orient || 'landscape')) { d.po = Array.from({ length: d.pages }, (_, j) => ori(j)).concat([o]); } d.pages++; tidyPo(d); store.commit(); } }, icon('plus'), h('span', null, t('Add page', 'Tilføj side'))));
  }

  /* ================= view ================= */
  function applyView() {
    world.style.transform = 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.z + ')';
    /* The dots: one every 15 units (2026-11-29: denser than the 20-unit grid, not as dense as 10; they are a texture, not the
       grid, so they need not sit on grid points); when zoomed out so far that they would be closer than 7 px on screen, every 2nd,
       4th… instead. The darker copy under the pointer (glowEl) has the same pattern. */
    let g = 15 * view.z; while (g < 7) g *= 2;
    const bs = g + 'px ' + g + 'px', bp = view.x - g / 2 + 'px ' + (view.y - g / 2) + 'px';
    vp.style.backgroundSize = bs; vp.style.backgroundPosition = bp;
    if (glowEl) { glowEl.style.backgroundSize = bs; glowEl.style.backgroundPosition = bp; }
    moveGhost();
    if (zoomLbl) zoomLbl.textContent = Math.round(view.z * 100) + '%';
    const hd = view.z * cardScale() >= 1.3;
    if (hd !== C.hd) { C.hd = hd; renderItems(); }
    placeBar();
    if (!store.view) { clearTimeout(saveViewT); saveViewT = setTimeout(() => HP.LS.set('view', view), 250); } // a customer link never touches the planner's own view
  }
  let saveViewT = 0;
  /* Soft zoom (2026-11-25): the wheel, pinch on a trackpad and the zoom buttons ease to the new zoom in about a tenth of a second
     (each frame covers 35 % of what is left, so it never lags behind the wheel), with the point under the pointer kept still;
     Fit to window and zooming to an item glide there in 200 ms. Panning stays immediate; reduced motion turns it off. */
  const soft = () => !HP.reducedMotion();
  let zt = null, zraf = 0, vt = null;
  function zoomStep() {
    zraf = 0; if (!zt) return;
    const done = Math.abs(zt.z / view.z - 1) < 0.002;
    zoomAt(zt.cx, zt.cy, done ? zt.z : view.z + (zt.z - view.z) * 0.35);
    if (done) zt = null; else zraf = requestAnimationFrame(zoomStep);
  }
  function zoomSoft(cx, cy, z) {
    if (!soft()) return zoomAt(cx, cy, z);
    vt = null; zt = { cx, cy, z: clamp(z, 0.15, 8) };
    if (!zraf) zraf = requestAnimationFrame(zoomStep);
  }
  const zoomGoal = () => (zt ? zt.z : view.z); // where the zoom is heading (the next wheel step adds to that, not to the frame on screen)
  // glide to a view; x and y move in step with the zoom, so a point that stays put on screen really stays put
  function viewTo(x, y, z, instant) {
    zt = null;
    if (instant || !soft()) { vt = null; view.x = x; view.y = y; view.z = z; return applyView(); }
    const from = { x: view.x, y: view.y, z: view.z }, t0 = performance.now(), me = (vt = { x, y, z });
    const step = (now) => {
      if (vt !== me) return;
      const p = Math.min(1, (now - t0) / 200), e = 1 - Math.pow(1 - p, 3), zz = from.z * Math.pow(z / from.z, e);
      const w = Math.abs(z - from.z) > 1e-6 ? (zz - from.z) / (z - from.z) : e;
      view.z = zz; view.x = from.x + (x - from.x) * w; view.y = from.y + (y - from.y) * w;
      applyView(); if (p < 1) requestAnimationFrame(step); else vt = null;
    };
    requestAnimationFrame(step);
  }
  C.stopGlide = () => { zt = null; vt = null; };
  // the customer view: the canvas unzoomed, every card rebuilt and measured afresh
  C.resetView = () => { view.x = 0; view.y = 0; view.z = 1; applyView(); };
  function zoomAt(cx, cy, z) {
    z = clamp(z, 0.15, 8);
    const r = vp.getBoundingClientRect(), px = cx - r.left, py = cy - r.top;
    view.x = px - ((px - view.x) * z) / view.z; view.y = py - ((py - view.y) * z) / view.z; view.z = z;
    applyView();
  }
  const toWorld = (cx, cy) => { const r = vp.getBoundingClientRect(); return { x: (cx - r.left - view.x) / view.z, y: (cy - r.top - view.y) / view.z }; };
  C.toWorld = toWorld;
  C.zoomBy = (f) => { const r = vp.getBoundingClientRect(); zoomSoft(r.left + r.width / 2, r.top + r.height / 2, zoomGoal() * f); };
  C.zoom100 = () => { const r = vp.getBoundingClientRect(); zoomSoft(r.left + r.width / 2, r.top + r.height / 2, 1); };
  // the part of the canvas not covered by the Oversigt panel (docked on the right)
  // the side panel floats over the canvas only below 1100 px (docked beside it otherwise)
  const openArea = () => { const r = vp.getBoundingClientRect(), rp = document.getElementById('rpanel'); const cut = rp && !rp.hidden && innerWidth <= 1100 ? rp.offsetWidth + 20 : 0; return { left: r.left, top: r.top, width: Math.max(200, r.width - cut), height: r.height }; };
  C.fit = (instant) => {
    const d = store.doc, r = openArea();
    let x0 = 0, y0 = 0, x1 = pagesW(), y1 = pagesH();
    d.items.forEach((it) => { if (it.hid) return; const g = measure(it); x0 = Math.min(x0, it.x); y0 = Math.min(y0, it.y); x1 = Math.max(x1, it.x + g.w); y1 = Math.max(y1, it.y + g.h); });
    const pad = 48, z = clamp(Math.min((r.width - pad * 2) / (x1 - x0), (r.height - pad * 2) / (y1 - y0)), 0.15, 1.5);
    viewTo((r.width - (x1 - x0) * z) / 2 - x0 * z, (r.height - (y1 - y0) * z) / 2 - y0 * z, z, instant === true);
  };
  const centerWorld = () => { const r = vp.getBoundingClientRect(); return toWorld(r.left + r.width / 2, r.top + r.height / 2); };
  /* Center all cards (2026-12-01): move the whole diagram (product cards, text, prices, legend — not the floor plan or its marks) so
     its bounding box sits in the middle of the page it is mostly on, clamped inside that page, snapped to the grid, one Undo step.
     Wires follow because they hang on the ports. Nothing to do if it is already centred. */
  /* Centre the system on its page (Shift+2, the dock). centerOffset() says how far it is off: { dx, dy, movable } in grid steps, or
     null when there is nothing to centre or the system is bigger than a page (then centring means nothing). 2026-12-04: the dock's
     Centre button shows a dot when the system is off centre, and Auto-centre (HP.prefs autoCenter) centres it after every change. */
  C.centerOffset = () => {
    // 2026-12-06: cards hidden in Oversigt do not count towards the system's size and place, but move along with it, so one shown
    // again is where it was beside the others
    const d = store.doc, movable = d.items.filter((i) => GUIDE_KIND[i.kind] && !(i.kind === 'plan' && i.lock)), shown = movable.filter((i) => !i.hid);
    if (!shown.length) return null;
    let L = Infinity, R = -Infinity, T = Infinity, B = -Infinity;
    shown.forEach((i) => { const g = measure(i); L = Math.min(L, i.x); R = Math.max(R, i.x + g.w); T = Math.min(T, i.y); B = Math.max(B, i.y + g.h); });
    const pg = Math.max(0, Math.min(d.pages - 1, pageAt((L + R) / 2))), pr = pageRect(pg);
    const w = R - L, hgt = B - T, fits = w <= pr.w && hgt <= pr.h;
    let dx = snapGrid(pr.x + (pr.w - w) / 2 - L), dy = snapGrid(pr.y + (pr.h - hgt) / 2 - T);
    if (w <= pr.w) dx = clamp(L + dx, pr.x, pr.x + pr.w - w) - L; else dx = pr.x - L; // keep it on the page if it fits
    if (hgt <= pr.h) dy = clamp(T + dy, pr.y, pr.y + pr.h - hgt) - T; else dy = pr.y - T;
    return { dx, dy, movable, fits };
  };
  C.isCentred = () => { const o = C.centerOffset(); return !o || !o.fits || (Math.abs(o.dx) < 0.5 && Math.abs(o.dy) < 0.5); };
  let centring = false;
  C.centerAll = (auto) => {
    const o = C.centerOffset(); if (!o) return;
    const { dx, dy, movable } = o;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return auto ? null : HP.toast(t('Already centred', 'Allerede centreret'));
    const from = movable.map((i) => [i.x, i.y]), T0 = HP.motion() ? 220 : 0, t0 = performance.now();
    centring = true;
    const step = (now) => {
      const k = T0 ? Math.min(1, (now - t0) / T0) : 1, e2 = 1 - Math.pow(1 - k, 3);
      movable.forEach((i, j) => { i.x = from[j][0] + dx * e2; i.y = from[j][1] + dy * e2; const el = els.get(i.id); if (el) { el.style.left = i.x + 'px'; el.style.top = i.y + 'px'; } });
      renderWires();
      if (k < 1) return requestAnimationFrame(step);
      movable.forEach((i, j) => { i.x = from[j][0] + dx; i.y = from[j][1] + dy; });
      centring = false; auto ? store.amend() : store.commit(); // auto: part of the change that caused it, so one Undo takes both back
    };
    T0 ? requestAnimationFrame(step) : step(t0);
  };
  // Auto-centre: a moment after a change the seller made (not undo/redo, not while dragging, not in CI mode where the floor plan
  // decides where things are, not for a system bigger than a page), the system slides back to the middle of its page
  let autoT = 0;
  const autoCentre = () => {
    clearTimeout(autoT);
    if (HP.prefs.get('autoCenter') !== true || store.view) return;
    autoT = setTimeout(() => {
      if (store.doc.ci) return;
      if (centring || curDrag || document.body.classList.contains('dragging')) return autoCentre(); // still moving: try again shortly
      const o = C.centerOffset(); if (o && o.fits) C.centerAll(true);
    }, 260);
  };
  HP.on('changed', autoCentre);
  // switching it on centres straight away (its own undo step: the seller asked for it)
  C.setAutoCentre = (on) => { HP.prefs.set('autoCenter', !!on); if (on && !store.doc.ci) { const o = C.centerOffset(); if (o && o.fits && !C.isCentred()) C.centerAll(); } };

  /* ================= selection bar ================= */
  // the item number of a card: the chosen colour's own SKU, else the product's
  C.skuOf = (it) => { const p = it && it.kind === 'product' && cat.get(it.pid); return p ? ((HP.variantOf(p, it) || {}).sku || p.sku || '') : ''; };
  // the item numbers on a wire (2026-12-02): its cable in the chosen length (the length's own SKU), or by the metre (the cable's
  // SKU), then its adapter; a CI cable run counts by the metre. [{ sku, name, part: 'cable' | 'adapter' }], empty when nothing is set
  C.connSkus = (c) => {
    if (!c) return [];
    const out = [], cp = c.cable && cat.get(c.cable), ap = c.ad && cat.get(c.ad);
    if (cp) { const sku = (!c.m && c.lv && (HP.variantOf(cp, { len: c.lv }) || {}).sku) || cp.sku || ''; if (sku) out.push({ sku, name: cp.brand + ' ' + cp.name, part: 'cable' }); }
    if (ap && ap.sku) out.push({ sku: ap.sku, name: ap.brand + ' ' + ap.name, part: 'adapter' });
    return out;
  };
  const runSku = (it) => { const cp = it && it.kind === 'run' && it.cable && cat.get(it.cable); return cp && cp.sku ? cp.sku : ''; };
  const skuChip = (sku, title) => h('button.sku', { title: title || t('Copy item number', 'Kopiér varenummer'), onclick: () => HP.copyText(sku, t('Item number copied: ', 'Varenr. kopieret: ') + sku) }, h('span', null, sku), icon('copy'));
  C.copyConnSku = () => { // Ctrl+C on a selected wire
    const c = store.selConn && store.doc.conns.find((q) => q.id === store.selConn), s0 = C.connSkus(c)[0];
    if (!s0) return HP.toast(t('No cable chosen on this connection yet', 'Der er ikke valgt et kabel på forbindelsen endnu'), { kind: 'warn' });
    HP.copyText(s0.sku, t('Item number copied: ', 'Varenr. kopieret: ') + s0.sku);
  };
  function placeBar() {
    if (!selbar) return;
    const d = store.doc, ids = [...store.sel].filter((id) => store.item(id));
    selbar.textContent = '';
    let anchor = null;
    // icons only (the name is the tooltip); the SKU is the one button with text
    const btn = (ic, label, fn, cls) => h('button' + (cls || ''), { title: label, 'aria-label': label, onclick: fn }, icon(ic));
    if (store.selConn && routes.get(store.selConn) && !ids.length) {
      const r = routes.get(store.selConn), n = [...store.selConns].filter((id) => routes.get(id)).length;
      anchor = { x: r.mid[0], y: Math.min(...r.pts.map((p) => p[1])) };
      if (n > 1) selbar.append(h('span.sb-count', null, n + ' ' + t('connections', 'forbindelser'))); // several: the cable goes on all of them where it fits
      else { const k = C.connSkus(d.conns.find((q) => q.id === store.selConn))[0]; if (k) selbar.append(skuChip(k.sku, t('Copy the cable\'s item number', 'Kopiér kablets varenummer'))); } // one wire: its cable's SKU, like a card's
      selbar.append(btn('cable', n > 1 ? t('Cable for the selected connections', 'Kabel til de markerede forbindelser') : t('Cable', 'Kabel'), () => HP.panels.cablePicker(store.selConn)), btn('trash', t('Delete', 'Slet'), C.deleteSelection, '.danger'));
    } else if (ids.length) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity;
      ids.forEach((id) => { const it = store.item(id), g = measure(it); x0 = Math.min(x0, it.x); x1 = Math.max(x1, it.x + g.w); y0 = Math.min(y0, it.y); });
      anchor = { x: (x0 + x1) / 2, y: y0 };
      const one = ids.length === 1 && store.item(ids[0]);
      if (one && one.kind === 'product') {
        const p = cat.get(one.pid), sku = C.skuOf(one);
        if (sku) selbar.append(skuChip(sku));
        selbar.append(btn('swap', t('Replace', 'Udskift'), () => HP.panels.replacePicker(one.id)));
        if (p && HP.imagesOf(p, one).length > 1) selbar.append(btn('flip', t('Flip', 'Vend'), () => C.flip(one.id)));
        if (p && (p.vars || []).length > 1) selbar.append(btn('layers', t('Variant', 'Variant'), (e) => C.colourMenu(one.id, e.currentTarget)));
        else if (p && cat.hasLengths(p)) selbar.append(btn('layers', t('Length', 'Længde'), (e) => C.lengthMenu(one.id, e.currentTarget)));
      }
      if (one && one.kind === 'text') selbar.append(
        btn('text-lg', t('Title', 'Titel'), () => C.toggleNotePart(one.id, 'title'), (one.noTitle ? '' : '.on') + (one.noBody ? '.locked' : '')),
        btn('text-sm', t('Paragraph', 'Afsnit'), () => C.toggleNotePart(one.id, 'body'), (one.noBody ? '' : '.on') + (one.noTitle ? '.locked' : '')));
      if (one && one.kind === 'mark' && one.k[0] !== '@') selbar.append(btn('swap', t('Replace all ', 'Udskift alle ') + letter(markIndex(one.k)), () => HP.panels.replacePicker(one.id)),
        btn('layers', t('Select all ', 'Markér alle ') + letter(markIndex(one.k)), () => C.selectMarks(one.k)));
      if (one && one.kind === 'run') { if (runSku(one)) selbar.append(skuChip(runSku(one), t('Copy the cable\'s item number', 'Kopiér kablets varenummer'))); selbar.append(btn('cable', t('Cable', 'Kabel'), () => HP.panels.runCablePicker(one.id))); }
      if (one && one.kind === 'plan') selbar.append(btn(one.lock ? 'move' : 'lock', one.lock ? t('Unlock to move', 'Lås op for at flytte') : t('Lock', 'Lås'), () => { one.lock = !one.lock; store.commit(); }), btn('trash', t('Remove floor plan', 'Fjern plantegning'), C.removePlan, '.danger'));
      const pr = ids.map((id) => store.item(id)).filter(priceable);
      if (pr.length) selbar.append(btn('tag', pr[0].np ? t('Not priced', 'Ikke i pris') : t('In price list', 'I prislisten'), C.togglePriced, pr[0].np ? '.off' : '.on'));
      if (!(one && (one.kind === 'prices' || one.kind === 'plan' || one.kind === 'legend'))) selbar.append(btn('copy', t('Duplicate', 'Dublér'), C.duplicateSelection));
      if (ids.filter((id) => store.item(id).kind === 'product').length >= 2) selbar.append(btn('wand', t('Connect automatically (Alt+W)', 'Forbind automatisk (Alt+W)'), C.autoConnect));
      if (!(one && one.kind === 'plan')) selbar.append(btn('trash', t('Delete', 'Slet'), C.deleteSelection, '.danger'));
    }
    selbar.hidden = !anchor;
    if (anchor) { // keep the bar inside the visible canvas (matters on phones)
      const W = vp.clientWidth, sw = selbar.offsetWidth, sh = selbar.offsetHeight;
      selbar.style.left = clamp(anchor.x * view.z + view.x, Math.min(W / 2, sw / 2 + 6), Math.max(W / 2, W - sw / 2 - 6)) + 'px';
      selbar.style.top = Math.max(sh + 6, anchor.y * view.z + view.y - 12) + 'px';
    }
  }
  function refreshSel() {
    els.forEach((el, id) => el.classList.toggle('sel', store.sel.has(id)));
    renderWires(); placeBar(); HP.emit('sel');
  }
  C.select = (ids) => { store.sel = new Set(ids); store.selConn = null; refreshSel(); };
  // for the Lag panel: bring items into view (zoomed in to at least 60 %, or out so they fit), outline one, open an item's menu
  C.zoomTo = (ids) => {
    const its = [].concat(ids).map((id) => store.item(id)).filter(Boolean); if (!its.length) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    its.forEach((it) => { const g = measure(it); x0 = Math.min(x0, it.x); y0 = Math.min(y0, it.y); x1 = Math.max(x1, it.x + (g.w || 40)); y1 = Math.max(y1, it.y + (g.h || 40)); });
    const r = openArea(), pad = 80, z = clamp(Math.min((r.width - pad * 2) / (x1 - x0), (r.height - pad * 2) / (y1 - y0), Math.max(view.z, 0.6)), 0.15, 1.5);
    viewTo(r.width / 2 - ((x0 + x1) / 2) * z, r.height / 2 - ((y0 + y1) / 2) * z, z);
  };
  C.highlight = (ids, on) => { [].concat(ids || []).forEach((id) => { const el = els.get(id); if (el) el.classList.toggle('hl', !!on); }); };
  C.itemMenu = (ids, x, y) => { store.sel = new Set([].concat(ids)); store.selConn = null; refreshSel(); menuAt(x, y, false); };

  /* ================= pointer interactions ================= */
  /* One pointer drag. Touch: a larger dead zone, an optional long-press (onLong, fired after ~0.5 s without moving),
     and a second finger aborts it (pinch-zoom takes over; onEnd gets aborted = true). */
  let curDrag = null, lastTouch = 0, lastRight = 0;
  function drag(e, onMove, onEnd, onLong) {
    const sx = e.clientX, sy = e.clientY, touch = e.pointerType === 'touch' || e.pointerType === 'pen', thr = touch ? 9 : 4;
    let moved = false, last = e, timer = 0;
    try { vp.setPointerCapture(e.pointerId); } catch (err) { /* synthetic */ }
    /* one move per frame (2026-11-29): a finger or pen sends far more pointer events than the screen shows frames, and each move
       redraws the wires; only the newest position of a frame is drawn, so dragging on a tablet keeps up with the finger */
    let pend = null, raf = 0;
    const flush = () => { raf = 0; if (pend) { const ev = pend; pend = null; onMove(ev, ev.clientX - sx, ev.clientY - sy); } };
    const stop = () => { clearTimeout(timer); if (raf) { cancelAnimationFrame(raf); raf = 0; } vp.removeEventListener('pointermove', mv); vp.removeEventListener('pointerup', up); vp.removeEventListener('pointercancel', up); if (curDrag === ctl) curDrag = null; };
    const mv = (ev) => { if (ev.pointerId !== e.pointerId) return; last = ev; if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < thr) return; moved = true; clearTimeout(timer); pend = ev; if (!raf) raf = requestAnimationFrame(flush); };
    const up = (ev) => { if (ev.pointerId !== e.pointerId) return; if (raf) { cancelAnimationFrame(raf); flush(); } stop(); onEnd(ev, moved, false); };
    const ctl = { abort: () => { pend = null; stop(); onEnd(last, true, true); } };
    curDrag = ctl;
    vp.addEventListener('pointermove', mv); vp.addEventListener('pointerup', up); vp.addEventListener('pointercancel', up);
    if (touch && onLong) timer = setTimeout(() => { if (!moved && curDrag === ctl) { stop(); if (navigator.vibrate) navigator.vibrate(12); onLong(last); } }, 480);
  }
  // long-press on touch = right-click
  // the finger lifting after a long-press sends a click to whatever is under it (the menu that just opened): swallow that one click
  const eatClick = (liftEv) => {
    let lift = liftEv ? { x: liftEv.clientX, y: liftEv.clientY, t: Date.now() } : null;
    const eat = (ev) => { if (lift && (Date.now() - lift.t > 350 || Math.hypot(ev.clientX - lift.x, ev.clientY - lift.y) > 24)) return done(); ev.preventDefault(); ev.stopPropagation(); done(); };
    const up = (ev) => { if (!lift) lift = { x: ev.clientX, y: ev.clientY, t: Date.now() }; }; // only the lift that ends the long-press
    const done = () => { window.removeEventListener('click', eat, true); window.removeEventListener('pointerup', up, true); clearTimeout(tm); };
    window.addEventListener('click', eat, true); window.addEventListener('pointerup', up, true);
    const tm = setTimeout(done, 3000);
  };
  const longMenu = (ev, lifted) => eatClick(lifted) || onContext({ clientX: ev.clientX, clientY: ev.clientY, target: document.elementFromPoint(ev.clientX, ev.clientY) || vp, preventDefault() {}, fromTouch: true });
  const blurActive = () => { const a = document.activeElement; if (a && a !== document.body && a.blur) a.blur(); };

  function startPan(e, clickClears) {
    const x0 = view.x, y0 = view.y; vp.classList.add('panning');
    drag(e, (ev, dx, dy) => { view.x = x0 + dx; view.y = y0 + dy; applyView(); },
      (ev, moved) => { vp.classList.remove('panning'); if (!moved && clickClears && (store.sel.size || store.selConn)) { store.sel.clear(); store.selConn = null; refreshSel(); } },
      clickClears ? (ev) => { vp.classList.remove('panning'); store.sel.clear(); store.selConn = null; refreshSel(); startMarquee(ev, (up) => longMenu(ev, up)); } : null);
  }
  // does a wire's route (a polyline in world units) touch the rectangle x0,y0–x1,y1?
  function polyInRect(pts, x0, y0, x1, y1) {
    const inside = (p) => p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1;
    const cross = (a, b, c, d) => { const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])); return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b); };
    const E = [[[x0, y0], [x1, y0]], [[x1, y0], [x1, y1]], [[x1, y1], [x0, y1]], [[x0, y1], [x0, y0]]];
    for (let i = 0; i < pts.length; i++) { if (inside(pts[i])) return true; if (i && E.some(([c, d]) => cross(pts[i - 1], pts[i], c, d))) return true; }
    return false;
  }
  function startMarquee(e, onTap, fresh) { // fresh: replace the selection (plain drag); otherwise add to it (Shift/Ctrl)
    const r = vp.getBoundingClientRect(), a = toWorld(e.clientX, e.clientY), base = fresh ? new Set() : new Set(store.sel), baseC = fresh ? new Set() : new Set(store.selConns);
    if (onTap) vp.classList.add('selecting');
    drag(e, (ev) => {
      const b = toWorld(ev.clientX, ev.clientY), x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y), x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y);
      Object.assign(marqueeEl.style, { display: 'block', left: Math.min(e.clientX, ev.clientX) - r.left + 'px', top: Math.min(e.clientY, ev.clientY) - r.top + 'px', width: Math.abs(ev.clientX - e.clientX) + 'px', height: Math.abs(ev.clientY - e.clientY) + 'px' });
      store.sel = new Set(base);
      store.doc.items.forEach((it) => { if (it.kind === 'plan' || it.kind === 'zone') return; const g = measure(it); if (it.x < x1 && it.x + g.w > x0 && it.y < y1 && it.y + g.h > y0) store.sel.add(it.id); });
      // wires the rectangle touches are selected too (2026-12-01)
      const hits = new Set(baseC); routes.forEach((rt, id) => { if (rt && rt.pts && polyInRect(rt.pts, x0, y0, x1, y1)) hits.add(id); });
      store.setConns(hits); refreshSel();
    }, (ev, moved, aborted) => {
      marqueeEl.style.display = 'none'; vp.classList.remove('selecting');
      if (!moved && !aborted && onTap) onTap(ev);
      else if (!moved && !aborted && fresh && (store.sel.size || store.selConn)) { store.sel.clear(); store.selConn = null; refreshSel(); } // a click on empty canvas deselects
    });
  }
  /* ---------- smart alignment guides (2026-12-01) ----------
     While cards are dragged, the moving box's edges and centre snap to other cards' edges and centres and to the page centre when
     they come within a few screen pixels, and an orange guide line is drawn where they line up. The snap is small (it only nudges
     within the threshold), so free placement is unaffected; the guide is a world-layer line with a non-scaling stroke, so it stays
     1 px at any zoom. Not for floor-plan items (marks, runs, rooms), which belong to the plan. clearGuides() wipes the lines. */
  const GUIDE_KIND = { product: 1, text: 1, prices: 1, legend: 1 };
  const clearGuides = () => { if (guidesSvg) guidesSvg.textContent = ''; };
  const groupBox = (group) => { let L = Infinity, R = -Infinity, T = Infinity, B = -Infinity; group.forEach((i) => { const g = measure(i); L = Math.min(L, i.x); R = Math.max(R, i.x + g.w); T = Math.min(T, i.y); B = Math.max(B, i.y + g.h); }); return { L, R, T, B, CX: (L + R) / 2, CY: (T + B) / 2 }; };
  // the candidate lines to snap to: every other card's left/centre/right and top/middle/bottom, and the nearest page's centre lines
  function alignCands(group) {
    const gids = new Set(group.map((i) => i.id)), vx = [], hy = [];
    store.doc.items.forEach((it) => {
      if (gids.has(it.id) || !GUIDE_KIND[it.kind]) return; const g = measure(it);
      vx.push({ v: it.x, a: it.y, b: it.y + g.h }, { v: it.x + g.w / 2, a: it.y, b: it.y + g.h }, { v: it.x + g.w, a: it.y, b: it.y + g.h });
      hy.push({ v: it.y, a: it.x, b: it.x + g.w }, { v: it.y + g.h / 2, a: it.x, b: it.x + g.w }, { v: it.y + g.h, a: it.x, b: it.x + g.w });
    });
    const box = groupBox(group), pr = pageRect(Math.max(0, Math.min(store.doc.pages - 1, pageAt(box.CX))));
    vx.push({ v: pr.x + pr.w / 2, a: pr.y, b: pr.y + pr.h, page: 1 });
    hy.push({ v: pr.y + pr.h / 2, a: pr.x, b: pr.x + pr.w, page: 1 });
    return { vx, hy };
  }
  const pageAt = (cx) => { const d = store.doc; for (let j = 0; j < d.pages; j++) { const r = pageRect(j); if (cx < r.x + r.w + GAP / 2) return j; } return d.pages - 1; };
  // nudge the group so an edge/centre lands on a candidate line within the threshold; returns the shift and what to draw
  function alignSnap(group, draw) {
    if (HP.prefs.get('alignGuides') === false) { if (draw) clearGuides(); return { dx: 0, dy: 0 }; } // seller turned guides off
    if (!group.length || group.some((i) => !GUIDE_KIND[i.kind])) { if (draw) clearGuides(); return { dx: 0, dy: 0 }; }
    const SNAP = Math.min(16, Math.max(3, 6 / view.z)), { vx, hy } = alignCands(group), box = groupBox(group);
    const pick = (anchors, cands) => { let best = null; anchors.forEach((a) => cands.forEach((c) => { const d = c.v - a; if (Math.abs(d) <= SNAP && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, c }; })); return best; };
    const bx = pick([box.L, box.CX, box.R], vx), by = pick([box.T, box.CY, box.B], hy);
    const dx = bx ? bx.d : 0, dy = by ? by.d : 0;
    if (draw) {
      clearGuides();
      const nb = { L: box.L + dx, R: box.R + dx, T: box.T + dy, B: box.B + dy };
      if (bx) guidesSvg.append(svg('line', { class: 'gl' + (bx.c.page ? ' page' : ''), x1: bx.c.v, x2: bx.c.v, y1: Math.min(nb.T, bx.c.a), y2: Math.max(nb.B, bx.c.b), 'vector-effect': 'non-scaling-stroke' }));
      if (by) guidesSvg.append(svg('line', { class: 'gl' + (by.c.page ? ' page' : ''), y1: by.c.v, y2: by.c.v, x1: Math.min(nb.L, by.c.a), x2: Math.max(nb.R, by.c.b), 'vector-effect': 'non-scaling-stroke' }));
    }
    return { dx, dy };
  }
  function startItemDrag(e, it) {
    const add = e.shiftKey || e.ctrlKey || e.metaKey, was = store.sel.has(it.id), onImg = !!e.target.closest('.card-img');
    if (!was) { if (!add) { store.sel.clear(); store.selConn = null; } store.sel.add(it.id); refreshSel(); } // Shift/Ctrl keeps the selected wires too
    let group = [...store.sel].map(store.item).filter((i) => i && !(i.kind === 'plan' && i.lock)), start = group.map((i) => [i.x, i.y]);
    // Alt-drag duplicates: on the first move the cards are copied in place and the copies are dragged, leaving the originals (2026-12-01)
    const DUP_KIND = { product: 1, text: 1, mark: 1, run: 1, zone: 1 }, altDup = e.altKey && group.some((i) => DUP_KIND[i.kind]);
    // while dragging, the cards follow the pointer exactly (no jumping from grid point to grid point); on release they settle
    // onto the grid with a short ease, the wires following frame by frame
    // CI markup (mark/run) and the floor plan keep their fine grid for accuracy; product cards follow the seller's snap pref
    const gridOff = HP.prefs.get('snap') === false, free = (v) => Math.round(v);
    const snapOf = (i) => (i.kind === 'mark' || i.kind === 'run' ? snap5 : i.kind === 'plan' ? snapGrid : gridOff ? free : snap);
    const place = (i) => { const el = els.get(i.id); if (el) { el.style.left = i.x + 'px'; el.style.top = i.y + 'px'; } };
    // the cards being moved go on top of all others (the last moved is the topmost); the floor plan and rooms stay underneath
    let raised = false, before = null;
    const raise = () => {
      raised = true; before = store.doc.items.slice();
      const up = group.filter((i) => i.kind !== 'plan' && i.kind !== 'zone'), d = store.doc;
      if (!up.length || d.items.slice(-up.length).every((i, k) => i === up[k])) return;
      d.items = d.items.filter((i) => !up.includes(i)).concat(d.items.filter((i) => up.includes(i)));
      up.forEach((i) => { const el = els.get(i.id); if (el) itemsEl.append(el); });
    };
    // one cable card dragged onto a wire goes on that connection (and the card goes away), as from the product list
    const cablePid = group.length === 1 && it.kind === 'product' && (cat.get(it.pid) || {}).cable ? it.pid : null;
    const lit = () => wiresSvg && wiresSvg.querySelectorAll('.wire.drop-cable').forEach((x) => x.classList.remove('drop-cable'));
    let lastX = e.clientX, lastT = performance.now(), vx = 0;
    drag(e, (ev, dx, dy) => {
      if (!raised) { if (altDup) { group = duplicateInPlace(group); start = group.map((i) => [i.x, i.y]); } raise(); }
      const now = performance.now(), dt = Math.max(8, now - lastT); vx = vx * 0.6 + ((ev.clientX - lastX) / dt) * 0.4; lastX = ev.clientX; lastT = now; // px per ms
      const lean = Math.max(-3, Math.min(3, vx * 2.2));
      group.forEach((i, k) => { i.x = start[k][0] + dx / view.z; i.y = start[k][1] + dy / view.z; });
      if (!cablePid) { const a = alignSnap(group, true); if (a.dx || a.dy) group.forEach((i) => { i.x += a.dx; i.y += a.dy; }); } // smart guides nudge the whole group into line
      group.forEach((i) => { place(i); const el = els.get(i.id); if (el) el.classList.add('lifting'); liftTo(i, { s: 1.04, ty: -5, r: group.length === 1 ? lean : 0 }); });
      clearTimeout(group._still); group._still = setTimeout(() => group.forEach((i) => lifts.has(i.id) && liftTo(i, { s: 1.04, ty: -5, r: 0 })), 90); // stopped: it straightens
      renderWires(); placeBar();
      if (cablePid) { lit(); const c = wireAt(ev.clientX, ev.clientY), g = c && wiresSvg.querySelector('.wire[data-id="' + c.id + '"]'); if (g) g.classList.add('drop-cable'); }
    }, (ev, moved, aborted) => {
      const onWire = cablePid && moved && !aborted ? wireAt(ev.clientX, ev.clientY) : null;
      if (cablePid) lit();
      clearGuides();
      clearTimeout(group._still);
      group.forEach((i) => { const el = els.get(i.id); if (el) el.classList.remove('lifting'); if (lifts.has(i.id)) liftTo(i, { s: 1, ty: 0, r: 0, done: true }); }); // set down
      if (onWire) {
        if (before) store.doc.items = before; // the order before raising, so Undo gives the card back where it was
        store.doc.items = store.doc.items.filter((i) => i.id !== it.id); store.sel = new Set();
        return C.setConnCable(onWire.id, cablePid, it.len, it.m);
      }
      if (aborted) { group.forEach((i, k) => { i.x = start[k][0]; i.y = start[k][1]; }); if (before) store.doc.items = before; return render(); } // second finger: put things back, pinch instead
      if (moved) {
        const from = group.map((i) => [i.x, i.y]), to = group.map((i) => [snapOf(i)(i.x), snapOf(i)(i.y)]);
        // keep an active alignment through the grid rounding, so a lined-up card stays lined up after it settles
        if (!cablePid && !group.some((i) => !GUIDE_KIND[i.kind])) {
          const saved = group.map((i) => [i.x, i.y]);
          group.forEach((i, j) => { i.x = to[j][0]; i.y = to[j][1]; });
          const a = alignSnap(group, false);
          group.forEach((i, j) => { i.x = saved[j][0]; i.y = saved[j][1]; });
          if (a.dx || a.dy) to.forEach((p) => { p[0] += a.dx; p[1] += a.dy; });
        }
        const T = HP.reducedMotion() ? 0 : 110, t0 = performance.now();
        const step = (now) => {
          const k = T ? Math.min(1, (now - t0) / T) : 1, e2 = 1 - Math.pow(1 - k, 3);
          group.forEach((i, j) => { i.x = from[j][0] + (to[j][0] - from[j][0]) * e2; i.y = from[j][1] + (to[j][1] - from[j][1]) * e2; place(i); });
          renderWires(); placeBar();
          if (k < 1) requestAnimationFrame(step); else { group.forEach((i, j) => { i.x = to[j][0]; i.y = to[j][1]; }); store.commit(); }
        };
        return requestAnimationFrame(step);
      }
      if (add && was) store.sel.delete(it.id); else if (!add) { store.sel.clear(); store.sel.add(it.id); }
      const p = it.kind === 'product' && cat.get(it.pid);
      if (p && onImg && !add) {
        const now = Date.now(), dbl = lastImgClick.id === it.id && now - lastImgClick.t < 350, flipped = lastImgClick.flipped;
        lastImgClick = { id: it.id, t: dbl ? 0 : now };
        if (dbl) { if (flipped) store.undo(); return C.inspect(it.id); }
        const n = HP.imagesOf(p, it).length;
        if (n > 1) { it.face = ((it.face || 0) + 1) % n; lastImgClick.flipped = true; return store.commit(); }
      }
      refreshSel();
    }, longMenu);
  }
  function startResize(e, it) {
    const w0 = it.w, h0 = it.h, el = els.get(it.id);
    drag(e, (ev, dx, dy) => {
      if (it.kind === 'plan') { it.w = Math.max(100, snapGrid(w0 + dx / view.z)); it.h = Math.max(100, snapGrid((it.w * h0) / w0)); } // frame on the grid, image keeps its proportions
      else { it.w = Math.max(140, snap(w0 + dx / view.z)); it.h = Math.max(60, snap(h0 + dy / view.z)); }
      el.style.width = it.w + 'px'; el.style[it.kind === 'plan' || it.kind === 'zone' ? 'height' : 'minHeight'] = it.h + 'px';
    }, (ev, moved, aborted) => { if (aborted) { it.w = w0; it.h = h0; return render(); } if (moved) { geom.delete(it.id); store.commit(); } });
  }
  /* A click on a wire or its label selects the connection (2026-12-01; before, a click opened the cable picker at once). A double
     click, Enter or Kabel on the selection bar opens the cable picker. Two clicks on the same wire within 400 ms count as a double
     click, also with a finger, and also when the first one was on the wire and the second on its label. */
  let lastWireClick = { id: null, t: 0 };
  const wireClick = (id, e) => {
    if (e && (e.shiftKey || e.ctrlKey || e.metaKey)) { // Shift/Ctrl-click: add the wire to the selection, or take it out, as with cards
      const s = new Set(store.selConns), on = !s.has(id); if (on) s.add(id); else s.delete(id);
      store.setConns(s, on ? id : null); lastWireClick = { id: null, t: 0 }; return refreshSel();
    }
    const now = performance.now(), dbl = lastWireClick.id === id && now - lastWireClick.t < 400;
    lastWireClick = dbl ? { id: null, t: 0 } : { id, t: now };
    store.sel.clear(); store.selConn = id; refreshSel();
    if (dbl) HP.panels.cablePicker(id);
  };
  // dragging a wire's cable label moves it along the wire (stored as c.lp, 0–1 of the wire's length, so it follows the wire when
  // cards move); a click without moving selects the connection, as a click on the wire does
  function startChipDrag(e, id) {
    const c = store.doc.conns.find((x) => x.id === id); if (!c) return;
    const lp0 = c.lp;
    drag(e, (ev) => { const r = routes.get(id); if (!r) return; const p = toWorld(ev.clientX, ev.clientY); const ch = chipsEl.querySelector('.chip[data-id="' + id + '"]');
      c.lp = Math.round(clampLp(r.pts, pathFrac(r.pts, p.x, p.y), ch ? ch.offsetWidth : 0) * 1000) / 1000; renderWires(); },
      (ev, moved, aborted) => {
        if (aborted) { if (lp0 == null) delete c.lp; else c.lp = lp0; return renderWires(); }
        if (moved) { store.sel.clear(); store.selConn = id; store.commit(); } else wireClick(id, e);
      }, longMenu);
  }
  function startWireDrag(e, id) {
    const c = store.doc.conns.find((x) => x.id === id); if (!c) return;
    const r = routes.get(id), s0 = c.shift || 0;
    drag(e, (ev, dx, dy) => { c.shift = Math.round((s0 + (r.axis === 'x' ? dx : dy) / view.z) / 5) * 5; renderWires(); },
      (ev, moved, aborted) => { if (aborted) { c.shift = s0; return renderWires(); } if (moved) { store.sel.clear(); store.selConn = id; store.commit(); } else wireClick(id, e); }, longMenu);
  }

  /* ---- wiring ---- */
  function tempPath(ev) {
    const f = wiring.from, a = portPos(f.item, f.side, f.key), b = toWorld(ev.clientX, ev.clientY);
    if (!a) return;
    const out = f.side === 'out', mx = out ? Math.max(a.x + 20, (a.x + b.x) / 2) : Math.min(a.x - 20, (a.x + b.x) / 2);
    tempSvg.firstChild.setAttribute('d', pathD([[a.x, a.y], [mx, a.y], [mx, b.y], [b.x, b.y]], 7));
  }
  function startWire(e, portEl) {
    const itemEl = portEl.closest('.item'), from = { item: itemEl.dataset.id, key: portEl.dataset.key, side: portEl.dataset.side, conn: portEl.dataset.conn, color: portEl.dataset.color, dom: portEl.dataset.dom };
    if (store.sel.size || store.selConn) { store.sel.clear(); store.selConn = null; refreshSel(); }
    wiring = { from, sticky: false };
    world.classList.add('wiring');
    world.querySelectorAll('.port').forEach((pe) => {
      const other = pe.closest('.item').dataset.id !== from.item && pe.dataset.side !== from.side;
      const ok = P.compatible(from.conn, pe.dataset.conn) && !(from.dom && pe.dataset.dom && from.dom !== pe.dataset.dom); // and digital to digital, analogue to analogue
      pe.classList.toggle('cand', other && ok);
      pe.classList.toggle('cand-warn', other && !ok);
    });
    portEl.classList.add('from');
    tempSvg.textContent = ''; tempSvg.append(svg('path', { class: 'line c-' + (from.color || from.conn) }));
    tempPath(e);
    drag(e, tempPath, (ev, moved, aborted) => {
      if (aborted) return cancelWire();
      const hit = document.elementFromPoint(ev.clientX, ev.clientY), target = hit && hit.closest('.port');
      if (target && target !== portEl) finishWire(target);
      else if (!moved) { wiring.sticky = true; vp.addEventListener('pointermove', tempPath); }
      else cancelWire();
    });
  }
  function cancelWire() {
    if (!wiring) return;
    wiring = null; vp.removeEventListener('pointermove', tempPath);
    world.classList.remove('wiring'); tempSvg.textContent = '';
    world.querySelectorAll('.port.cand,.port.cand-warn,.port.from').forEach((pe) => pe.classList.remove('cand', 'cand-warn', 'from'));
  }
  function finishWire(target) {
    const f = wiring.from, to = { item: target.closest('.item').dataset.id, key: target.dataset.key, side: target.dataset.side, conn: target.dataset.conn };
    cancelWire();
    if (to.item === f.item) return HP.toast(t('Connect to a port on another product.', 'Forbind til en port på et andet produkt.'), { kind: 'warn' });
    if (to.side === f.side) return HP.toast(t('Connect an output (right side) to an input (left side).', 'Forbind en udgang (højre side) til en indgang (venstre side).'), { kind: 'warn' });
    const a = f.side === 'out' ? f : to, b = f.side === 'out' ? to : f, d = store.doc;
    if (d.conns.some((c) => c.a.item === a.item && c.a.key === a.key && c.b.item === b.item && c.b.key === b.key)) return;
    const c = { id: HP.uid(), a: { item: a.item, key: a.key }, b: { item: b.item, key: b.key }, cable: null, shift: 0 };
    d.conns.push(c);
    const pa = portDef(a.item, 'out', a.key), pb = portDef(b.item, 'in', b.key);
    if (pa && pb && P.domClash(pa, pb)) HP.toast(pa.label + ' → ' + pb.label + ': ' + t(domClashMsg(pa, pb).en, domClashMsg(pa, pb).da) + '.', { kind: 'warn', ms: 7000 });
    else if (!P.compatible(a.conn, b.conn)) HP.toast(P.CONNECTORS[P.conn(a.conn, a)] + ' → ' + P.CONNECTORS[P.conn(b.conn, b)] + ': ' + t('these connectors do not match. Check the connection.', 'disse stik passer ikke sammen. Tjek forbindelsen.'), { kind: 'warn', ms: 6000 });
    store.sel.clear(); store.selConn = null; store.commit();
  }
  /* Forbind automatisk (2026-11-29): wires the selected products (two or more), else every product on the canvas, as a system is
     wired (P.autoWire: the same signal first, then the same group, a sub output to the subwoofer, FRONT/CENTER/SURROUND by the
     speakers' role, L and R pairs, one source to one device, no loops). Only free ports: wires already drawn stay and count. Hidden
     cards and cables are left out. No cables are chosen (the seller picks them, as for a system). The new wires draw themselves in;
     one step for Undo. */
  const freshW = new Map();
  C.autoConnect = () => {
    const d = store.doc, isP = (i) => i && i.kind === 'product' && !i.hid;
    const sel = [...store.sel].map(store.item).filter(isP), pool = sel.length >= 2 ? sel : d.items.filter(isP);
    const devs = pool.map((i) => ({ uid: i.id, p: HP.ioOf(cat.get(i.pid), i) })).filter((x) => x.p && !x.p.cable && x.p.scope !== 'pricelist');
    if (devs.length < 2) return HP.toast(t('Put two or more products on the canvas, then they can be connected.', 'Sæt to eller flere produkter på lærredet, så kan de forbindes.'), { kind: 'warn' });
    const wires = P.autoWire(devs, d.conns.map((c) => ({ a: { uid: c.a.item, key: c.a.key }, b: { uid: c.b.item, key: c.b.key } })));
    if (!wires.length) return HP.toast(t('Nothing more to connect: no free ports fit together.', 'Intet mere at forbinde: ingen ledige porte passer sammen.'), { kind: 'warn' });
    const now = performance.now();
    wires.forEach((w) => { const id = HP.uid(); freshW.set(id, now); d.conns.push({ id, a: { item: w.a.uid, key: w.a.key }, b: { item: w.b.uid, key: w.b.key }, cable: null, shift: 0 }); });
    store.selConn = null; store.commit(); HP.stat('Forbind automatisk');
    HP.toast((wires.length === 1 ? t('1 connection made', '1 forbindelse lavet') : wires.length + ' ' + t('connections made', 'forbindelser lavet')) + (sel.length >= 2 ? '' : t(' (all products)', ' (alle produkter)')),
      { kind: 'ok', action: { label: t('Undo', 'Fortryd'), fn: store.undo } });
  };
  C.connect = (aItem, aKey, bItem, bKey) => { store.doc.conns.push({ id: HP.uid(), a: { item: aItem, key: aKey }, b: { item: bItem, key: bKey }, cable: null, shift: 0 }); };

  /* Mouse: left-drag on empty canvas = selection box (Shift/Ctrl adds), middle- or right-drag = pan,
     right-click without moving = menu, Space + left-drag = pan. Touch: one finger pans, long-press selects (see drag()). */
  function onDown(e) {
    const mouse = e.pointerType === 'mouse';
    if (e.button === 2 && mouse) {
      if (e.target.closest('input, textarea, [contenteditable="true"]:focus')) return; // the browser's own menu (spelling, paste)
      e.preventDefault(); lastRight = Date.now(); return startRightPan(e);
    }
    if (e.button === 1 || (e.button === 0 && spaceDown)) { e.preventDefault(); return startPan(e, false); }
    if (e.button !== 0) return;
    if (mouse && e.ctrlKey && /Mac/.test(navigator.platform)) return; // Ctrl-click on a Mac is a right-click: the contextmenu event opens the menu
    let portEl = e.target.closest('.port');
    if (wiring && wiring.sticky) { e.preventDefault(); return portEl ? finishWire(portEl) : cancelWire(); }
    // a finger starts a wire only at a port's dot (within 22 px of it); the rest of the port row moves the card, so cards with many
    // ports can be dragged by a finger anywhere (2026-11-29). With a mouse or pen the whole row starts a wire, as before.
    if (portEl && e.pointerType === 'touch') { const d = portEl.querySelector('.dot'), r = d && d.getBoundingClientRect(); if (!r || Math.abs(e.clientX - (r.left + r.width / 2)) > 22) portEl = null; }
    const ms = e.target.closest('[data-mstep]');
    if (ms) { e.preventDefault(); e.stopPropagation(); if (ms.disabled) return; const id = ms.closest('.item').dataset.id, it = store.item(id); return C.setMetres(id, ((it && it.m) || 1) + +ms.dataset.mstep); }
    const lm = e.target.closest('[data-lmenu]');
    if (lm) { e.preventDefault(); e.stopPropagation(); return C.lengthMenu(lm.closest('.item').dataset.id, lm); }
    const vm = e.target.closest('[data-vmenu]');
    if (vm) { e.preventDefault(); e.stopPropagation(); return C.colourMenu(vm.closest('.item').dataset.id, vm); }
    const sw = e.target.closest('[data-var]');
    if (sw) { e.preventDefault(); e.stopPropagation(); return C.setVariant(sw.closest('.item').dataset.id, sw.dataset.var); }
    const insp = e.target.closest('[data-inspect]');
    if (insp) { e.preventDefault(); e.stopPropagation(); return C.inspect(insp.closest('.item').dataset.id); }
    if (e.target.closest('[contenteditable="true"], button, input, #selbar, .zoomer, .cibar')) return;
    e.preventDefault(); blurActive();
    if (tool && (tool.type === 'zone' || tool.type === 'text')) { // drag a rectangle: around a room, or where (and how big) the text box goes
      const a = toWorld(e.clientX, e.clientY), r = vp.getBoundingClientRect(), isText = tool.type === 'text';
      marqueeEl.classList.toggle('text-draw', isText);
      return drag(e, (ev) => Object.assign(marqueeEl.style, { display: 'block', left: Math.min(e.clientX, ev.clientX) - r.left + 'px', top: Math.min(e.clientY, ev.clientY) - r.top + 'px', width: Math.abs(ev.clientX - e.clientX) + 'px', height: Math.abs(ev.clientY - e.clientY) + 'px' }),
        (ev, moved, aborted) => {
          marqueeEl.style.display = 'none'; marqueeEl.classList.remove('text-draw'); if (!tool || aborted) return;
          const b = toWorld(ev.clientX, ev.clientY); let x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), hh = Math.abs(b.y - a.y);
          if (isText) { // a click (or a tiny drag) drops a standard box centred on the spot; a drag sets its size, never smaller than fits
            if (!moved || (w < 40 && hh < 24)) { w = 240; hh = 90; x = a.x - 120; y = a.y - 45; }
            return C.addTextBox(snap(x), snap(y), Math.max(120, snap(w)), Math.max(40, snap(hh)));
          }
          if (!moved || w < 60 || hh < 40) { w = 280; hh = 180; x = a.x - 140; y = a.y - 90; }
          C.addZone(snap(x), snap(y), snap(w), snap(hh));
        });
    }
    if (tool) { // cable run / scale: click = next point, drag = pan
      const x0 = view.x, y0 = view.y;
      return drag(e, (ev, dx, dy) => { view.x = x0 + dx; view.y = y0 + dy; applyView(); }, (ev, moved) => {
        if (moved || !tool) return;
        const p = toolPoint(ev), last = tool.pts[tool.pts.length - 1];
        if (tool.type === 'run' && last && Math.hypot(p[0] - last[0], p[1] - last[1]) < 8 / view.z) return finishRun(); // second click on the same spot = done
        tool.pts.push(p);
        if (tool.type === 'scale' && tool.pts.length === 2) return askScale();
        toolPreview(); HP.emit('stamp');
      });
    }
    if (stamp) { // click = place a mark, drag = pan
      const x0 = view.x, y0 = view.y;
      return drag(e, (ev, dx, dy) => { view.x = x0 + dx; view.y = y0 + dy; applyView(); moveGhost(); }, (ev, moved) => { if (!moved && stamp) { const w = toWorld(ev.clientX, ev.clientY); C.placeMark(stamp.key, w.x, w.y); } });
    }
    if (portEl && portEl.closest('.item')) return startWire(e, portEl);
    const ch = e.target.closest('.chip[data-id]'); if (ch) return startChipDrag(e, ch.dataset.id);
    const w = e.target.closest('.wire'); if (w) return startWireDrag(e, w.dataset.id);
    const itemEl = e.target.closest('.item');
    if (itemEl) {
      const it = store.item(itemEl.dataset.id);
      if (it && e.target.closest('.resize') && !(it.kind === 'plan' && it.lock)) return startResize(e, it);
      if (it && !(it.kind === 'plan' && it.lock)) return startItemDrag(e, it);
      if (it && it.kind === 'plan' && e.altKey) return C.select([it.id]);
    }
    if (mouse || e.pointerType === 'pen') return startMarquee(e, null, !(e.shiftKey || e.ctrlKey || e.metaKey));
    startPan(e, true);
  }
  // right button: drag = pan, release without moving = the menu
  function startRightPan(e) {
    const x0 = view.x, y0 = view.y;
    drag(e, (ev, dx, dy) => { vp.classList.add('panning'); view.x = x0 + dx; view.y = y0 + dy; applyView(); },
      (ev, moved) => { vp.classList.remove('panning'); lastRight = Date.now(); if (!moved) onContext({ clientX: ev.clientX, clientY: ev.clientY, target: e.target, preventDefault() {}, fromPointer: true }); });
  }

  /* ================= operations ================= */
  // a product sold in several variants (colours, finishes) never goes on the canvas as the bare product: it gets the variant
  // asked for (a colour's SKU searched for, the colour picked in the Katalog, a bundle's colour), else the one whose SKU is the
  // product's own (the website's default), else the first
  const variantFor = (p, want) => {
    const vs = (p && p.vars) || [];
    if (!vs.length) return null;
    return (want && vs.find((x) => x.sku === want)) || vs.find((x) => x.sku === p.sku) || vs[0];
  };
  C.variantFor = variantFor;
  // a product as a new card of it would have it: the variant asked for (else the default one), with that variant's own ports if any
  const pvOf = (p, vsku) => { const v = variantFor(p, vsku); return v ? HP.ioOf(p, { v: v.sku }) : p; };
  C.pvOf = pvOf;
  // a new card's variant: a cable length without a card of its own (item.len), else the colour searched for or picked, else the
  // default variant; cable sold by the metre gets the metres last used, else 3
  function choose(it, p, vsku) {
    if (vsku && (p.lens || []).some((l) => l.sku === vsku)) it.len = vsku;
    else { const v = variantFor(p, vsku); if (v) it.v = v.sku; }
    if (cat.isPerMetre(p)) it.m = Math.max(1, Math.round(+HP.LS.get('cableLen', 0) || 3));
  }
  /* ---------- where a new card goes (2026-11-28) ----------
     New cards land beside what is already there, never on top of it. freeSpot finds the nearest place (top-left x, y) for a
     w × h box that keeps GAP_FREE clear of every card, text, price list and legend (the floor plan, rooms, marks and cable runs do
     not count), searched outwards from where it would like to go:
       · Tilføj (click, Enter, the Katalog's +): to the right of the selected card, else in the middle of the view; a card that would
         stick out of its A4 page goes to the next free place on the page instead (a row further down);
       · a drop (dragged by hand): exactly where it was dropped, even on top of something (2026-11-28);
       · a drop on a port: beside that card (see C.addConnected). */
  const GAP_FREE = 40;
  const blocks = (skip) => store.doc.items.filter((i) => !i.hid && i.id !== skip && (i.kind === 'product' || i.kind === 'text' || i.kind === 'prices' || i.kind === 'legend'))
    .map((i) => { const g = measure(i); return { x: i.x, y: i.y, w: g.w || 200, h: g.h || 120 }; });
  const pageIdx = (x, y, w, h) => { for (let i = 0; i < store.doc.pages; i++) { const r = pageRect(i); if (x >= r.x && y >= r.y && x + w <= r.x + r.w && y + h <= r.y + r.h) return i; } return -1; };
  function freeSpot(w, h, px, py, o) {
    o = o || {};
    const B = o.blocks || blocks(o.skip), G = GAP_FREE * (o.scale || 1);
    const free = (x, y) => !B.some((b) => x < b.x + b.w + G && x + w + G > b.x && y < b.y + b.h + G && y + h + G > b.y);
    if (free(px, py) && (o.page == null || pageIdx(px, py, w, h) === o.page)) return { x: px, y: py };
    const st = GRID * 2, R = 75, cand = [];
    // reading order (Tilføj): on along this row to the right, else row by row further down, each from the left edge o.read; on the
    // page (o.page) first, anywhere when the page is full
    // (a new row goes under everything in the row above it, so rows stay level whatever the cards' heights)
    if (o.read != null) {
      for (const strict of o.page != null ? [true, false] : [false]) {
        let y = py, x0 = px;
        for (let n = 0; n < 60; n++) {
          for (let x = x0; x <= x0 + 2 * R * st; x += st) {
            if (strict && pageIdx(x, y, w, h) !== o.page) { if (x > x0) break; continue; }
            if (free(x, y)) return { x, y };
          }
          const band = B.filter((b) => b.y < y + h && b.y + b.h > y);
          y = Math.ceil(((band.length ? Math.max(...band.map((b) => b.y + b.h)) + G : y + st)) / 10) * 10; x0 = o.read;
          if (strict && y + h > pageRect(o.page).y + pageRect(o.page).h) break; // the page is full
        }
      }
      return { x: px, y: py };
    }
    for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) {
      const dx = i * st, dy = j * st;
      if (o.dirX && Math.sign(dx) === -o.dirX) continue;          // beside a card: only on its own side
      let c = o.dirX ? Math.abs(dy) + Math.abs(dx) * 3 : Math.abs(dx) * (dx < 0 && o.right ? 1.6 : 1) + Math.abs(dy) * 1.4;
      if (o.page != null && pageIdx(px + dx, py + dy, w, h) !== o.page) c += 1e7; // off the anchor's page only when the page is full
      cand.push([c, px + dx, py + dy]);
    }
    cand.sort((a, b) => a[0] - b[0]);
    for (const [, x, y] of cand) if (free(x, y)) return { x, y };
    return { x: px, y: py };
  }
  // the new card in view: the view moves (softly) only when the card is outside it
  function reveal(it) {
    const g = measure(it), r = openArea(), z = view.z, m = 30;
    const sx = it.x * z + view.x, sy = it.y * z + view.y, sw = (g.w || 200) * z, sh = (g.h || 150) * z;
    if (sx >= m && sy >= m && sx + sw <= r.width - m && sy + sh <= r.height - m) return;
    // only as far as needed (2026-11-29), so the cards placed before it stay in view
    const dx = sw > r.width - 2 * m || sx < m ? m - sx : sx + sw > r.width - m ? r.width - m - (sx + sw) : 0;
    const dy = sh > r.height - 2 * m || sy < m ? m - sy : sy + sh > r.height - m ? r.height - m - (sy + sh) : 0;
    viewTo(view.x + dx, view.y + dy, z);
  }
  const cardSize = (p) => { const s = cardScale(); return { w: cardW(p) * s, h: (170 + Math.max((p.in || []).length, (p.out || []).length) * 17) * s }; };
  // place: exactly where asked (a drop: the seller put it there, even on top of something), or 'free': moved off anything it would cover
  C.addProduct = (pid, wx, wy, vsku, place) => {
    const p = pvOf(cat.get(pid), vsku), d = store.doc; if (!p) return null;
    const { w, h: hh } = cardSize(p);
    let x = wx - w / 2, y = wy - hh / 2;
    if (place === 'free') { const f = freeSpot(w, hh, x, y, { scale: cardScale() }); x = f.x; y = f.y; }
    const it = { id: HP.uid(), kind: 'product', pid, x: snap(x), y: snap(y), face: 0 };
    choose(it, p, vsku);
    d.items.push(it); store.sel = new Set([it.id]); store.selConn = null; store.commit();
    return it;
  };
  // several products at once (from the Katalog): side by side, five to a row, one step for Undo; the block goes in the middle of
  // the view, or the nearest free place
  C.addProducts = (list) => {
    const d = store.doc, s = cardScale(), ps = list.map((x) => ({ p: pvOf(cat.get(x.id), x.v), v: x.v })).filter((x) => x.p);
    if (!ps.length) return [];
    const W = (x) => cardW(x.p) * s, H = (x) => (170 + Math.max((x.p.in || []).length, (x.p.out || []).length) * 17) * s, G = 60 * s, rows = [];
    for (let i = 0; i < ps.length; i += 5) rows.push(ps.slice(i, i + 5));
    const rw = rows.map((r) => r.reduce((a, x) => a + W(x), 0) + G * (r.length - 1)), rh = rows.map((r) => Math.max(...r.map(H)));
    const c = centerWorld(), totH = rh.reduce((a, b) => a + b, 0) + G * (rows.length - 1), totW = Math.max(...rw);
    const f = freeSpot(totW, totH, c.x - totW / 2, c.y - totH / 2, { scale: s });
    let y = f.y; const ids = [];
    rows.forEach((r, ri) => { let x = f.x + (totW - rw[ri]) / 2; r.forEach((e) => { const it = { id: HP.uid(), kind: 'product', pid: e.p.id, x: snap(x), y: snap(y), face: 0 }; choose(it, e.p, e.v); d.items.push(it); ids.push(it.id); x += W(e) + G; }); y += rh[ri] + G; });
    store.sel = new Set(ids); store.selConn = null; store.commit();
    const first = store.item(ids[0]); if (first) reveal(first);
    return ids;
  };
  /* Tilføj (click or Enter in the product list, the Katalog's +), in reading order (2026-11-29): to the right of the selected card,
     top edges level; with nothing selected, from the top-left corner of the page that is most in view (40 units in), or of the view
     when no page is. When the row is full (the card would stick out of the page), the next free row, from the page's left edge.
     Never on top of anything. */
  const PAD = 40;
  const startCorner = () => {
    const r = openArea(), z = view.z, vx0 = -view.x / z, vy0 = -view.y / z, vx1 = vx0 + r.width / z, vy1 = vy0 + r.height / z;
    let best = -1, area = 0;
    if (!store.doc.ci) for (let i = 0; i < store.doc.pages; i++) {
      const q = pageRect(i), a = Math.max(0, Math.min(q.x + q.w, vx1) - Math.max(q.x, vx0)) * Math.max(0, Math.min(q.y + q.h, vy1) - Math.max(q.y, vy0));
      if (a > area) { area = a; best = i; }
    }
    if (best >= 0) { const q = pageRect(best); return { x: q.x + PAD, y: q.y + PAD, page: best }; }
    return { x: snap(vx0 + PAD), y: snap(vy0 + PAD), page: null };
  };
  C.addProductCenter = (pid, vsku) => {
    if (store.doc.ci) return C.startStamp(pid);
    const p = pvOf(cat.get(pid), vsku); if (!p) return null;
    const { w, h: hh } = cardSize(p), s = cardScale(), sel = [...store.sel].map((id) => store.item(id)).filter((i) => i && i.kind === 'product' && !i.hid);
    let px, py, page = null, row;
    if (sel.length) {
      const a = sel.reduce((m, i) => (i.x + measure(i).w > m.x + measure(m).w ? i : m)), g = measure(a); // the rightmost selected card
      px = a.x + g.w + GAP_FREE * 1.5 * s; py = a.y;
      const pi = pageIdx(a.x, a.y, g.w, g.h); if (pi >= 0) page = pi;
      row = pi >= 0 ? pageRect(pi).x + PAD : Math.min(...sel.map((i) => i.x)); // a new row starts at the page's left edge
    } else { const c = startCorner(); px = c.x; py = c.y; page = c.page; row = c.x; }
    const f = freeSpot(w, hh, px, py, { scale: s, page, read: row });
    const it = C.addProduct(pid, f.x + w / 2, f.y + hh / 2, vsku, false);
    if (it) requestAnimationFrame(() => reveal(it));
    return it;
  };

  /* ---------- a product dropped on a port of a card (2026-11-28) ----------
     Dragging a product from the list over a card's port shows which ports it can be wired to (the others fade, as when drawing a
     wire), and the port under the pointer grows, with a label: "HDMI ARC → HDMI IN". Dropping there places the new card beside
     that card (to the right of an output, to the left of an input), with the two ports level, on the first free place, and draws
     the wire. One step for Undo. When nothing on the new product fits that port, the label says so and the card is only placed
     beside it. Cables are not dropped on ports: they go on a wire. */
  const portItem = (pe) => { const el = pe && pe.closest('.item.k-product'); return el && !el.classList.contains('hid') ? store.item(el.dataset.id) : null; };
  const portAt = (cx, cy) => {
    if (cx == null) return null;
    for (const [dx, dy] of [[0, 0], [8, 0], [-8, 0], [0, 5], [0, -5], [14, 0], [-14, 0]]) {
      for (const el of document.elementsFromPoint(cx + dx, cy + dy)) {
        if (el.closest('.drag-ghost, .port-tip')) continue;
        const pe = el.closest('.port');
        if (pe && portItem(pe)) return pe;
        if (el.closest('.item') || el === vp) break;
      }
    }
    return null;
  };
  const portOf = (pe) => { const it = portItem(pe), p = it && HP.ioOf(cat.get(it.pid), it); return p && ((pe.dataset.side === 'out' ? p.out : p.in) || []).find((x) => x.key === pe.dataset.key); };
  let dropCtx = null, tipEl = null;
  function dropTip(pe, np, q) {
    if (!pe) { if (tipEl) tipEl.remove(); tipEl = null; return; }
    if (!tipEl) { tipEl = h('.port-tip'); document.body.append(tipEl); }
    const tp = portOf(pe) || {}, out = pe.dataset.side === 'out';
    tipEl.classList.toggle('warn', !q);
    tipEl.replaceChildren(q ? h('b', null, out ? tp.label + ' → ' + q.label : q.label + ' → ' + tp.label) : h('b', null, out ? t('No matching input', 'Ingen passende indgang') : t('No matching output', 'Ingen passende udgang')),
      h('span', null, q ? t('Release to place and connect ', 'Slip for at placere og forbinde ') + np.name : t('Release to place it beside the card', 'Slip for at placere den ved siden af kortet')));
    const r = pe.querySelector('.dot').getBoundingClientRect(), tr = tipEl.getBoundingClientRect();
    tipEl.style.left = Math.round(out ? r.right + 12 : r.left - 12 - tr.width) + 'px';
    tipEl.style.top = Math.round(r.top + r.height / 2 - tr.height / 2) + 'px';
  }
  function clearPortDrop() {
    if (!dropCtx) return;
    world.classList.remove('port-dropping');
    world.querySelectorAll('.port.drop-cand, .port.drop-port').forEach((x) => x.classList.remove('drop-cand', 'drop-port'));
    dropTip(null); dropCtx = null;
  }
  // while a product is dragged over the canvas: the ports it can be wired to, and the one under the pointer
  function portDrop(cx, cy, p) {
    const r = vp.getBoundingClientRect(), inside = cx != null && cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom;
    if (!p || p.cable || store.doc.ci || !inside || !((p.in || []).length || (p.out || []).length)) { clearPortDrop(); return null; }
    if (!dropCtx || dropCtx.pid !== p.id) {
      clearPortDrop(); dropCtx = { pid: p.id, m: new Map() };
      world.querySelectorAll('.item.k-product:not(.hid) .port').forEach((pe) => { const tp = portOf(pe), q = tp && P.matchPort(tp, pe.dataset.side, p); dropCtx.m.set(pe, q); if (q) pe.classList.add('drop-cand'); });
      world.classList.add('port-dropping');
    }
    const pe = portAt(cx, cy);
    world.querySelectorAll('.port.drop-port').forEach((x) => x !== pe && x.classList.remove('drop-port'));
    if (pe) pe.classList.add('drop-port');
    dropTip(pe, p, pe ? dropCtx.m.get(pe) || (portOf(pe) && P.matchPort(portOf(pe), pe.dataset.side, p)) : null);
    return pe;
  }
  // place product pid beside the card of port element pe and wire it to that port (when a port of it fits)
  C.addConnected = (pid, pe, vsku) => {
    const p = pvOf(cat.get(pid), vsku), T = portItem(pe), tp = portOf(pe); if (!p || !T || !tp) return null;
    const side = pe.dataset.side, q = P.matchPort(tp, side, p), d = store.doc, s = cardScale(), gT = measure(T);
    const it = { id: HP.uid(), kind: 'product', pid, x: T.x, y: T.y, face: 0 };
    choose(it, p, vsku);
    d.items.push(it); renderItems(); // drawn once to measure where its port sits; then moved and stored as one step
    const gN = measure(it), dir = side === 'out' ? 1 : -1, gap = 120 * s;
    const ty = T.y + (gT.p[side + ':' + tp.key] != null ? gT.p[side + ':' + tp.key] : gT.h / 2);
    const ny = q && gN.p[(side === 'out' ? 'in' : 'out') + ':' + q.key] != null ? gN.p[(side === 'out' ? 'in' : 'out') + ':' + q.key] : gN.h / 2;
    const px = dir > 0 ? T.x + gT.w + gap : T.x - gap - gN.w, py = ty - ny;
    const f = freeSpot(gN.w, gN.h, px, py, { skip: it.id, scale: s, dirX: dir });
    it.x = snap(f.x); it.y = snap(f.y); // ports on 10-unit lines: snapped, the two ports stay level
    if (q) d.conns.push({ id: HP.uid(), a: side === 'out' ? { item: T.id, key: tp.key } : { item: it.id, key: q.key }, b: side === 'out' ? { item: it.id, key: q.key } : { item: T.id, key: tp.key }, cable: null, shift: 0 });
    store.sel = new Set([it.id]); store.selConn = null; store.commit();
    HP.toast(q ? t('Connected: ', 'Forbundet: ') + (side === 'out' ? tp.label + ' → ' + q.label : q.label + ' → ' + tp.label) : (side === 'out' ? t('Placed beside it: no input on it fits ', 'Placeret ved siden af: ingen indgang passer til ') : t('Placed beside it: no output on it fits ', 'Placeret ved siden af: ingen udgang passer til ')) + tp.label,
      { kind: q ? 'ok' : 'warn', action: { label: t('Undo', 'Fortryd'), fn: store.undo } });
    requestAnimationFrame(() => reveal(it));
    return it;
  };
  const cardAt = (cx, cy) => {
    const hit = document.elementFromPoint(cx, cy), el = hit && hit.closest('.item.k-product');
    if (!el) return null;
    const r = el.getBoundingClientRect(), ix = r.width * 0.2, iy = r.height * 0.2;
    return cx > r.left + ix && cx < r.right - ix && cy > r.top + iy && cy < r.bottom - iy ? el : null;
  };
  // a cable dragged from the product list onto a wire goes on that connection (an adapter such as a Y-splitter goes in its chain)
  // the wire under the pointer, or within about 10 px of it (a wire is thin when zoomed out); a card on top of the wire hides it,
  // except the card being dragged
  const wireAt = (cx, cy) => {
    if (cx == null) return null;
    const look = (x, y) => {
      for (const el of document.elementsFromPoint(x, y)) {
        if (el.closest('.lifting, .drag-ghost')) continue;
        const w = el.closest('.wire') || el.closest('.chip[data-id]');
        if (w) return store.doc.conns.find((c) => c.id === (w.dataset.id || w.getAttribute('data-id'))) || null;
        if (el.closest('.item')) return null;
        if (el === vp || el.closest('#viewport') !== vp) return null;
      }
      return null;
    };
    const R = [[0, 0]]; [5, 10].forEach((d) => [[d, 0], [-d, 0], [0, d], [0, -d], [d, d], [-d, -d], [d, -d], [-d, d]].forEach((o) => R.push(o)));
    for (const [dx, dy] of R) { const c = look(cx + dx, cy + dy); if (c) return c; }
    return null;
  };
  C.dragHover = (cx, cy, pid, vsku) => {
    const p = pid && pvOf(cat.get(pid), vsku), conn = p && p.cable ? wireAt(cx, cy) : null;
    const port = cx == null ? (clearPortDrop(), null) : portDrop(cx, cy, p); // over a port: place beside and wire, not replace
    hoverPort = port;
    const el = cx == null || store.doc.ci || conn || port ? null : cardAt(cx, cy);
    world.querySelectorAll('.drop-replace').forEach((x) => x !== el && x.classList.remove('drop-replace')); if (el) el.classList.add('drop-replace');
    wiresSvg && wiresSvg.querySelectorAll('.wire.drop-cable').forEach((x) => x.classList.remove('drop-cable'));
    if (conn) { const g = wiresSvg.querySelector('.wire[data-id="' + conn.id + '"]'); if (g) g.classList.add('drop-cable'); }
  };
  /* ---------- the card preview while a product is dragged in from the sidebar (2026-12-01) ----------
     What is dragged is the round bubble with the product's picture (js/panels.js). Only over a port it can be wired to does the
     bubble turn into a see-through copy of the card, at the canvas's zoom and card size, standing in the very place the card will
     land beside that card, with a dashed wire to the port (as C.addConnected places it); off the port it shrinks back into the
     bubble. Not for cables (they go on a wire) or in CI mode (a mark is placed). C.dragGhostMove says whether the copy is shown. */
  let dragG = null, hoverPort = null;
  C.dragGhost = (pid, vsku) => {
    const p = pvOf(cat.get(pid), vsku);
    C.dragGhostEnd(true);
    if (!p || p.cable || store.doc.ci) return null;
    const s = cardScale(), it = { id: '_ghost', kind: 'product', pid, x: 0, y: 0, face: 0 }; choose(it, p, vsku);
    const card = buildItem(it); card.classList.add('item', 'k-product');
    if (s !== 1) card.style.transform = 'scale(' + s + ')';
    const inner = h('.world.ghost-world', null, card), box = h('.drag-card', null, inner);
    const wire = svg('svg', { class: 'drag-wire' }), path = svg('path', {}); wire.append(path);
    document.body.append(wire, box);
    gridH(card);
    inner.style.transform = 'scale(' + view.z + ')';
    const cr = card.getBoundingClientRect();
    const dots = [...card.querySelectorAll('.port')].map((pe) => { const d = pe.querySelector('.dot').getBoundingClientRect(); return { side: pe.dataset.side, key: pe.dataset.key, x: d.left + d.width / 2 - cr.left, y: d.top + d.height / 2 - cr.top }; });
    const hot = dots.find((d) => d.side === 'in') || dots.find((d) => d.side === 'out') || { x: cr.width / 2, y: cr.height / 2 };
    box.classList.add('off'); // shown only over a port
    dragG = { pid, p, box, wire, path, dots, hot, w: cr.width, h: cr.height, free: null, snapped: false };
    return dragG;
  };
  C.dragOverPort = () => !!hoverPort;
  C.dragGhostMove = (cx, cy) => {
    const g = dragG; if (!g) return false;
    const z = view.z, r = vp.getBoundingClientRect(), pe = hoverPort, T = portItem(pe), tp = pe && portOf(pe);
    let x, y, snapped = false;
    g.path.removeAttribute('d');
    if (T && tp) {
      const side = pe.dataset.side, q = P.matchPort(tp, side, g.p), s = cardScale(), gT = measure(T), dir = side === 'out' ? 1 : -1;
      const W = g.w / z, H = g.h / z, qd = q && g.dots.find((d) => d.side === (side === 'out' ? 'in' : 'out') && d.key === q.key);
      const ty = T.y + (gT.p[side + ':' + tp.key] != null ? gT.p[side + ':' + tp.key] : gT.h / 2), ny = qd ? qd.y / z : H / 2;
      const f = freeSpot(W, H, dir > 0 ? T.x + gT.w + 120 * s : T.x - 120 * s - W, ty - ny, { scale: s, dirX: dir });
      x = r.left + view.x + snap(f.x) * z; y = r.top + view.y + snap(f.y) * z; snapped = true; g.free = null;
      if (qd) {
        const td = pe.querySelector('.dot').getBoundingClientRect(), ax = td.left + td.width / 2, ay = td.top + td.height / 2, bx = x + qd.x, by = y + qd.y;
        const k = Math.max(24, Math.abs(bx - ax) / 2) * dir;
        g.path.setAttribute('d', 'M' + ax + ' ' + ay + ' C' + (ax + k) + ' ' + ay + ' ' + (bx - k) + ' ' + by + ' ' + bx + ' ' + by);
      }
    }
    const B = g.box, small = (px, py) => (px - g.w * .1) + 'px ' + (py - g.h * .1) + 'px'; // the copy at a fifth of its size, centred on the pointer
    if (snapped && !g.snapped) { // the bubble opens out into the card, from the pointer to its place
      B.getAnimations().forEach((a) => a.cancel()); B.classList.remove('off', 'glide');
      if (HP.motion()) B.animate([{ translate: small(cx, cy), scale: '.2', opacity: 0 }, { translate: x + 'px ' + y + 'px', scale: '1', opacity: 1 }], { duration: 240, easing: 'cubic-bezier(.34, 1.4, .64, 1)' });
    } else if (!snapped && g.snapped) { // off the port: the card folds back into the bubble at the pointer
      const from = B.style.translate;
      if (HP.motion()) { const a = B.animate([{ translate: from, scale: '1', opacity: 1 }, { translate: small(cx, cy), scale: '.2', opacity: 0 }], { duration: 150, easing: 'ease-in' }); a.onfinish = () => { if (!dragG || !dragG.snapped) B.classList.add('off'); }; }
      else B.classList.add('off');
    } else if (snapped) B.classList.add('glide'); // from one port to another: it glides to the new place
    g.snapped = snapped; B.classList.toggle('snapped', snapped);
    if (snapped) B.style.translate = x + 'px ' + y + 'px';
    if (!snapped) return false;
    // the label ("LINE OUT → AUX IN") goes under the copy, so it does not cover the copy or the dashed wire
    if (snapped && tipEl) { const tr = tipEl.getBoundingClientRect(); tipEl.style.left = Math.round(Math.min(innerWidth - tr.width - 8, x)) + 'px'; tipEl.style.top = Math.round(Math.min(innerHeight - tr.height - 8, y + g.h + 10)) + 'px'; }
    return true;
  };
  C.dragGhostEnd = (now) => {
    const g = dragG; if (!g) return; dragG = null; clearTimeout(g.gt);
    g.wire.remove();
    if (now || !g.snapped) g.box.remove(); else HP.leave(g.box, 90, [{ opacity: 1 }, { opacity: 0 }]);
  };
  // lv: a website length without a card of its own; m: metres (cable sold by the metre; else the metres last used, else 3)
  C.setConnCable = (connId, pid, lv, m) => {
    const c = store.doc.conns.find((x) => x.id === connId), p = cat.get(pid); if (!c || !p) return;
    if (P.isAdapter(p)) c.ad = pid;
    else {
      c.cable = pid; delete c.lv; delete c.m;
      if (lv && (p.lens || []).some((l) => l.sku === lv)) c.lv = lv;
      if (cat.isPerMetre(p)) c.m = m || Math.max(1, Math.round(+HP.LS.get('cableLen', 0) || 3));
    }
    store.selConn = c.id; store.sel = new Set(); store.commit();
    const is = P.chainIssues(c.cable ? cat.get(c.cable) : null, c.ad ? cat.get(c.ad) : null, connInfo(c).a, connInfo(c).b);
    HP.toast((P.isAdapter(p) ? t('Adapter added to the connection', 'Adapter sat på forbindelsen') : t('Cable put on the connection', 'Kablet er sat på forbindelsen')) + (is.length ? ' · ⚠ ' + t(is[0].en, is[0].da) : ''),
      { action: { label: t('Undo', 'Fortryd'), fn: store.undo } });
  };
  C.dropProduct = (pid, cx, cy, vsku) => {
    const p = pvOf(cat.get(pid), vsku) || {}, r = vp.getBoundingClientRect(), conn = p.cable ? wireAt(cx, cy) : null;
    const pe = conn || p.cable || store.doc.ci || !((p.in || []).length || (p.out || []).length) ? null : portAt(cx, cy), el = conn || pe ? null : cardAt(cx, cy);
    C.dragHover(null);
    if (conn) return C.setConnCable(conn.id, pid, vsku);
    if (pe) return C.addConnected(pid, pe, vsku);
    if (cx < r.left || cx > r.right || cy < r.top || cy > r.bottom) return;
    if (store.doc.ci) { const w = toWorld(cx, cy); return C.placeMark(pid, w.x, w.y); }
    if (el) return C.replaceItem(el.dataset.id, pid);
    // where the see-through copy was (it is centred on that place's middle, so it lands on the copy exactly)
    if (dragG && dragG.pid === pid && dragG.free) { const cs = cardSize(p); return C.addProduct(pid, dragG.free.x + cs.w / 2, dragG.free.y + cs.h / 2, vsku); }
    const w = toWorld(cx, cy); C.addProduct(pid, w.x, w.y, vsku);
  };
  /* a system (website bundle) from the sidebar: one card per part, in columns from the sources to the speakers, wired by
     P.autoWire (no cables: the seller picks them). Every card carries sy = the bundle's SKU, so the price list can price it as
     the bundle. Parts that are not drawn and wired (stands, a backbox) go in a row underneath. */
  C.addSystem = (sku, cx, cy) => {
    HP.stat('System tilføjet');
    const b = cat.system(sku), d = store.doc; if (!b) return null;
    const r = vp.getBoundingClientRect();
    if (cx != null && (cx < r.left || cx > r.right || cy < r.top || cy > r.bottom)) return null;
    const devs = [];
    b.parts.forEach((x) => { const p = pvOf(cat.get(x.id), x.v); if (p) for (let i = 0; i < x.qty; i++) devs.push({ uid: HP.uid(), p, v: x.v }); });
    if (!devs.length) return null;
    const wires = HP.ports.autoWire(devs.filter((x) => x.p.scope !== 'pricelist'));
    // column = longest chain of wires leading into the card (sources 0, amplifier 1, speakers 2…)
    const lvl = new Map(devs.map((x) => [x.uid, 0])), wired = new Set();
    wires.forEach((w) => { wired.add(w.a.uid); wired.add(w.b.uid); });
    for (let k = 0; k < devs.length; k++) wires.forEach((w) => lvl.set(w.b.uid, Math.max(lvl.get(w.b.uid), lvl.get(w.a.uid) + 1)));
    const sc = cardScale(), W = (x) => cardW(x.p) * sc, H = (x) => (170 + Math.max((x.p.in || []).length, (x.p.out || []).length) * 17) * sc, GX = 130 * sc, GY = 50 * sc;
    const cols = [];
    devs.filter((x) => wired.has(x.uid)).forEach((x) => (cols[lvl.get(x.uid)] = cols[lvl.get(x.uid)] || []).push(x));
    // within a column, the order of the ports they are wired to (SUB, FRONT, CENTER, SURROUND as on the receiver), so wires do not cross
    const byUid = new Map(devs.map((x) => [x.uid, x]));
    const portIdx = (uid, key, side) => { const l = (byUid.get(uid).p[side] || []); const i = l.findIndex((pt) => pt.key === key); return i < 0 ? 99 : i; };
    const rank = (x) => { const inc = wires.filter((w) => w.b.uid === x.uid), outg = wires.filter((w) => w.a.uid === x.uid);
      return inc.length ? Math.min(...inc.map((w) => portIdx(w.a.uid, w.a.key, 'out'))) : outg.length ? Math.min(...outg.map((w) => portIdx(w.b.uid, w.b.key, 'in'))) : 99; };
    cols.forEach((col) => col.sort((a, b) => rank(a) - rank(b)));
    const rest = devs.filter((x) => !wired.has(x.uid));
    const place = new Map();
    let x0 = 0, maxH = 0;
    cols.forEach((col) => { const cw = Math.max(...col.map(W)), ch = col.reduce((a, x) => a + H(x), 0) + GY * (col.length - 1); maxH = Math.max(maxH, ch); col.forEach((x) => place.set(x.uid, { x: x0 + (cw - W(x)) / 2 })); x0 += cw + GX; });
    cols.forEach((col) => { const ch = col.reduce((a, x) => a + H(x), 0) + GY * (col.length - 1); let y = (maxH - ch) / 2; col.forEach((x) => { place.get(x.uid).y = y; y += H(x) + GY; }); });
    const totW = Math.max(x0 - GX, 0);
    let rx = 0; const ry = cols.length ? maxH + GY * 2 : 0, rowH = Math.max(0, ...rest.map(H));
    rest.forEach((x) => { place.set(x.uid, { x: rx, y: ry }); rx += W(x) + GY; });
    const fullW = Math.max(totW, rx - GY), fullH = (cols.length ? maxH : 0) + (rest.length ? (cols.length ? GY * 2 : 0) + rowH : 0);
    const at = cx == null ? centerWorld() : toWorld(cx, cy), ox = at.x - fullW / 2, oy = at.y - fullH / 2;
    const ids = new Map();
    devs.forEach((x) => {
      const pl = place.get(x.uid), it = { id: HP.uid(), kind: 'product', pid: x.p.id, x: snap(ox + pl.x), y: snap(oy + pl.y), face: 0, sy: b.sku };
      { const v = variantFor(x.p, x.v); if (v) it.v = v.sku; }
      ids.set(x.uid, it.id); d.items.push(it);
    });
    wires.forEach((w) => d.conns.push({ id: HP.uid(), a: { item: ids.get(w.a.uid), key: w.a.key }, b: { item: ids.get(w.b.uid), key: w.b.key }, cable: null, shift: 0 }));
    store.sel = new Set(ids.values()); store.selConn = null; store.commit();
    const dia = devs.filter((x) => x.p.scope !== 'pricelist'), lone = dia.filter((x) => !wired.has(x.uid)).length;
    const restCard = (b.rest || []).length; // parts only sold in the system: one card without ports (js/core.js)
    if (restCard && devs.length === 1) { HP.toast(cat.systemName(b) + ': ' + t('one card for the whole system (its parts are not sold on their own, so no wiring).', 'ét kort for hele systemet (delene sælges ikke enkeltvis, så ingen ledninger).'), { kind: 'ok', ms: 6000 }); return ids; }
    HP.toast(cat.systemName(b) + ': ' + devs.length + ' ' + t('products', 'produkter') + ', ' + wires.length + ' ' + t(wires.length === 1 ? 'connection' : 'connections', wires.length === 1 ? 'forbindelse' : 'forbindelser')
      + (dia.length > 1 && lone ? ' · ' + (wires.length ? t(lone + ' not wired (wireless, or no matching port)', lone + ' uden ledning (trådløs eller ingen passende port)') : t('wireless or not wired', 'trådløst eller uden ledninger')) : '')
      + (restCard ? ' · ' + t('parts only sold in the system on one card', 'dele, der kun sælges i systemet, på ét kort') : '')
      + '. ' + t('Pick cables on the wires.', 'Vælg kabler på forbindelserne.'), { kind: 'ok', ms: 6000 });
    return ids;
  };
  C.addText = (cx, cy) => {
    const c = cx != null ? toWorld(cx, cy) : C.pointerWorld() || centerWorld(), it = { id: HP.uid(), kind: 'text', x: snap(c.x - 120), y: snap(c.y - 50), w: 240, h: 90, title: '', body: '' };
    store.doc.items.push(it); store.sel = new Set([it.id]); store.commit();
    const el = els.get(it.id); if (el) el.querySelector('.note-title').focus();
  };
  // the Text tool (T in the dock, Alt+T): drag out where and how big the box goes; afterwards it's back to Select, ready to type
  C.addTextBox = (x, y, w, hh) => {
    const it = { id: HP.uid(), kind: 'text', x, y, w, h: hh, title: '', body: '' };
    store.doc.items.push(it); C.stopTool(); store.sel = new Set([it.id]); store.selConn = null; store.commit();
    const el = els.get(it.id), f = el && el.querySelector('.note-title'); if (f) f.focus();
    return it;
  };
  C.textTool = () => C.startTool('text'); // toggles: a second press puts the tool down again
  // show/hide the title or the paragraph of a text box (never both); hidden text is kept and comes back when switched on
  C.toggleNotePart = (id, part) => {
    const it = store.item(id); if (!it || it.kind !== 'text') return;
    const key = part === 'title' ? 'noTitle' : 'noBody', other = part === 'title' ? 'noBody' : 'noTitle';
    if (!it[key] && it[other]) return;
    if (it[key]) delete it[key]; else it[key] = true;
    store.commit();
    const el = els.get(id), f = el && el.querySelector(part === 'title' ? '.note-title' : '.note-body'); if (f) f.focus();
  };
  C.hasPrices = () => store.doc.items.some((i) => i.kind === 'prices');
  C.togglePrices = () => {
    const d = store.doc;
    if (C.hasPrices()) d.items = d.items.filter((i) => i.kind !== 'prices');
    else d.items.push({ id: HP.uid(), kind: 'prices', x: snap(pageSize().w - 330), y: snap(below('legend', pageSize().w - 330, 300)) });
    store.commit();
  };
  C.deleteSelection = () => {
    const d = store.doc;
    const gone = new Set(store.selConns); // every selected wire, and the selected cards (with their wires)
    if (gone.size) { d.conns = d.conns.filter((c) => !gone.has(c.id)); store.selConn = null; if (!store.sel.size) return store.commit(); }
    if (!store.sel.size) return;
    d.items = d.items.filter((i) => !store.sel.has(i.id));
    d.conns = d.conns.filter((c) => !store.sel.has(c.a.item) && !store.sel.has(c.b.item));
    normMarks(); store.sel.clear(); store.commit();
  };
  // clone items at the same spot (for Alt-drag): new ids, internal wires carried over, the clones selected. Renders, does not commit
  // (the drag that follows commits once, so duplicate + move is a single Undo). Returns the clone items.
  function duplicateInPlace(src0) {
    const d = store.doc, map = {}, src = src0.filter((i) => i.kind !== 'prices' && i.kind !== 'plan' && i.kind !== 'legend');
    if (!src.length) return src0;
    const clones = [];
    src.forEach((i) => { const n = JSON.parse(JSON.stringify(i)); n.id = map[i.id] = HP.uid(); d.items.push(n); clones.push(n); });
    d.conns.slice().forEach((c) => { if (map[c.a.item] && map[c.b.item]) d.conns.push(Object.assign({}, c, { id: HP.uid(), a: { item: map[c.a.item], key: c.a.key }, b: { item: map[c.b.item], key: c.b.key } })); });
    store.sel = new Set(clones.map((n) => n.id)); render();
    return clones;
  }
  C.duplicateSelection = () => {
    const d = store.doc, map = {}, src = d.items.filter((i) => store.sel.has(i.id) && i.kind !== 'prices' && i.kind !== 'plan' && i.kind !== 'legend');
    if (!src.length) return;
    src.forEach((i) => { const n = JSON.parse(JSON.stringify(i)); n.id = map[i.id] = HP.uid(); n.x += 30; n.y += 30; d.items.push(n); });
    d.conns.slice().forEach((c) => { if (map[c.a.item] && map[c.b.item]) d.conns.push(Object.assign({}, c, { id: HP.uid(), a: { item: map[c.a.item], key: c.a.key }, b: { item: map[c.b.item], key: c.b.key } })); });
    store.sel = new Set(Object.values(map)); store.commit();
  };
  C.replaceItem = (id, pid) => {
    const d = store.doc, it = store.item(id);
    if (it.kind === 'mark') return C.replaceMarks(it.k, pid);
    const oldP = HP.ioOf(cat.get(it.pid), it) || {}, newP = pvOf(cat.get(pid));
    if (!newP || it.pid === pid) return;
    const used = { in: [], out: [] };
    d.conns.forEach((c) => { if (c.a.item === id) used.out.push(c.a.key); if (c.b.item === id) used.in.push(c.b.key); });
    const mo = P.mapPorts(oldP.out || [], newP.out || [], used.out), mi = P.mapPorts(oldP.in || [], newP.in || [], used.in);
    let kept = 0, lost = 0;
    d.conns = d.conns.filter((c) => {
      if (c.a.item === id) { if (!mo[c.a.key]) { lost++; return false; } c.a.key = mo[c.a.key]; kept++; }
      if (c.b.item === id) { if (!mi[c.b.key]) { lost++; return false; } c.b.key = mi[c.b.key]; kept++; }
      return true;
    });
    it.x = snap(it.x + (measure(it).w - cardW(newP) * cardScale()) / 2);
    it.pid = pid; it.face = 0; delete it.v; delete it.len; { const v = variantFor(cat.get(pid)); if (v) it.v = v.sku; }
    if (cat.isPerMetre(newP)) it.m = it.m || Math.max(1, Math.round(+HP.LS.get('cableLen', 0) || 3)); else delete it.m; store.sel = new Set([id]); store.selConn = null; store.commit();
    const msg = (oldP.name || '?') + ' → ' + newP.name + '. ' + (kept + lost === 0 ? '' : lost
      ? t(kept + ' connection(s) kept, ' + lost + ' removed (no matching port).', kept + ' forbindelse(r) bevaret, ' + lost + ' fjernet (ingen matchende port).')
      : t('All ' + kept + ' connection(s) kept.', 'Alle ' + kept + ' forbindelse(r) bevaret.'));
    HP.toast(msg, { kind: lost ? 'warn' : 'ok', ms: 7000, action: { label: t('Undo', 'Fortryd'), fn: store.undo } });
  };
  /* ---- marks ---- */
  const LEGEND_W = 340;
  // beside the floor plan when there is room (new plans leave a column free on landscape pages), otherwise top-left
  const below = (kind, x, w) => { const o = store.doc.items.find((i) => i.kind === kind); return o && o.x < x + w && o.x + measure(o).w > x && o.y < 400 ? o.y + measure(o).h + 20 : 30; }; // do not land on the other list
  const legendSpot = () => { const s = pageSize(), plan = store.doc.items.find((i) => i.kind === 'plan'), x = !plan || plan.x + plan.w <= s.w - LEGEND_W - 40 ? s.w - LEGEND_W - 30 : 30; return { x, y: snap(below('prices', x, LEGEND_W)) }; };
  C.placeMark = (key, wx, wy) => {
    const d = store.doc, S = d.ms || 34, first = !d.items.some((i) => i.kind === 'mark');
    if (key[0] !== '@' && !cat.get(key)) return null;
    const it = { id: HP.uid(), kind: 'mark', k: key, x: snap5(wx - S / 2), y: snap5(wy - S / 2) };
    d.items.push(it);
    if (first && !C.hasLegend()) d.items.push(Object.assign({ id: HP.uid(), kind: 'legend' }, legendSpot())); // the first mark brings the legend along
    normMarks(); store.sel.clear(); store.selConn = null; store.commit();
    return it;
  };
  // every mark of one product changes to another product and keeps its letter
  C.replaceMarks = (key, pid) => {
    const d = store.doc, newP = cat.get(pid), oldP = cat.get(key);
    if (!newP || key === pid) return;
    d.mk = markKeys().map((k) => (k === key ? pid : k)).filter((k, i, a) => a.indexOf(k) === i);
    let n = 0; d.items.forEach((i) => { if (i.kind === 'mark' && i.k === key) { i.k = pid; n++; } });
    normMarks(); store.commit();
    HP.toast((oldP ? oldP.name : '?') + ' → ' + newP.name + ' (' + n + ' ' + t('marks', 'mærker') + ')', { kind: 'ok', ms: 7000, action: { label: t('Undo', 'Fortryd'), fn: store.undo } });
  };
  C.selectMarks = (key) => C.select(store.doc.items.filter((i) => i.kind === 'mark' && i.k === key).map((i) => i.id));
  C.hasLegend = () => store.doc.items.some((i) => i.kind === 'legend');
  C.toggleLegend = () => {
    const d = store.doc;
    if (C.hasLegend()) d.items = d.items.filter((i) => i.kind !== 'legend'); else d.items.push(Object.assign({ id: HP.uid(), kind: 'legend' }, legendSpot()));
    store.commit();
  };
  C.setMarkSize = (px, commit) => { store.doc.ms = clamp(px, 18, 70); geom.clear(); commit ? store.commit() : render(); moveGhost(); };
  // stamp mode: the chosen product or symbol follows the pointer; every click on the canvas places one
  function moveGhost() {
    if (!ghost) return;
    const r = vp.getBoundingClientRect(), inside = lastPtr && lastPtr.x > r.left && lastPtr.x < r.right && lastPtr.y > r.top && lastPtr.y < r.bottom;
    ghost.hidden = !inside || lastPtr.touch; if (ghost.hidden) return;
    const S = (store.doc.ms || 34) * view.z;
    Object.assign(ghost.style, { width: S + 'px', height: S + 'px', left: lastPtr.x - r.left + 'px', top: lastPtr.y - r.top + 'px' });
  }
  /* ---- tools: room, cable run, scale ---- */
  C.tool = () => tool;
  C.startTool = (type) => {
    const same = tool && tool.type === type;
    C.stopTool(true); C.stopStamp(true);
    if (same) return HP.emit('stamp');
    if (wiring) cancelWire();
    tool = { type, pts: [] }; vp.classList.add('stamping');
    if (store.sel.size || store.selConn) { store.sel.clear(); store.selConn = null; refreshSel(); }
    HP.emit('stamp');
  };
  C.stopTool = (quiet) => { if (!tool) return; tool = null; toolSvg.textContent = ''; marqueeEl.style.display = 'none'; vp.classList.remove('stamping'); if (!quiet) HP.emit('stamp'); };
  // points snap to the centre of a mark, so a run starts and ends exactly on a speaker or the rack
  function toolPoint(ev) {
    const w = toWorld(ev.clientX, ev.clientY), S = (store.doc.ms || 34) / 2;
    const m = store.doc.items.find((i) => i.kind === 'mark' && Math.hypot(i.x + S - w.x, i.y + S - w.y) <= S);
    return m ? [m.x + S, m.y + S] : [Math.round(w.x), Math.round(w.y)];
  }
  function toolPreview() {
    if (!toolSvg) return;
    toolSvg.textContent = '';
    if (!tool || !tool.pts.length) return;
    const pts = tool.pts.slice(), r = vp.getBoundingClientRect();
    if (!tool.done && lastPtr && lastPtr.x > r.left && lastPtr.x < r.right && lastPtr.y > r.top && lastPtr.y < r.bottom) { const w = toWorld(lastPtr.x, lastPtr.y); pts.push([w.x, w.y]); }
    toolSvg.append(svg('path', { class: 'tline', d: 'M' + pts.map((p) => p.join(',')).join(' L') }));
    tool.pts.forEach((p) => toolSvg.append(svg('circle', { class: 'tdot', cx: p[0], cy: p[1], r: 4 })));
    if (tool.type === 'run' && store.doc.sc && pts.length > 1) {
      const len = runPx({ pts }) / store.doc.sc, l = pts[pts.length - 1], tx = svg('text', { class: 'ttext', x: l[0] + 12, y: l[1] - 10 }); tx.textContent = fmtM(len); toolSvg.append(tx);
    }
  }
  function finishRun() {
    if (!tool || tool.type !== 'run') return;
    const pts = tool.pts; tool.pts = []; toolPreview(); HP.emit('stamp');
    if (pts.length < 2) return;
    const x = Math.min(...pts.map((p) => p[0])), y = Math.min(...pts.map((p) => p[1]));
    const it = { id: HP.uid(), kind: 'run', x, y, cable: lastCable && cat.get(lastCable) ? lastCable : null, pts: pts.map((p) => [p[0] - x, p[1] - y]) };
    store.doc.items.push(it);
    if (!C.hasLegend() && store.doc.items.some((i) => i.kind === 'mark')) store.doc.items.push(Object.assign({ id: HP.uid(), kind: 'legend' }, legendSpot()));
    store.commit(); // the tool stays on for the next run
  }
  function askScale() {
    const px = Math.hypot(tool.pts[1][0] - tool.pts[0][0], tool.pts[1][1] - tool.pts[0][1]);
    tool.done = true; toolPreview();   // the line stays where it was marked while the length is typed
    const inp = h('input', { type: 'text', inputMode: 'decimal', placeholder: t('e.g. 4,2', 'f.eks. 4,2'), autofocus: true, onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); ok(); } } });
    const ok = () => {
      const m = parseFloat(inp.value.replace(',', '.'));
      if (!(m > 0) || px < 5) return inp.select();
      store.doc.sc = Math.round((px / m) * 1000) / 1000; close(); store.commit();
      HP.toast(t('Scale set. Cable runs now show their length.', 'Målestokken er sat. Kabeltræk viser nu deres længde.'), { kind: 'ok' });
    };
    const close = HP.modal({ title: t('How long is that line?', 'Hvor lang er den linje?'), onClose: () => C.stopTool(),
      body: [h('p.muted', null, t('Type the real length of the line you just marked, in metres.', 'Skriv den rigtige længde af den linje, du lige har markeret, i meter.')), h('label.field', null, h('span', null, t('Length in metres', 'Længde i meter')), inp)],
      foot: [h('button.btn.primary', { onclick: ok }, t('Set scale', 'Sæt målestok'))] });
  }
  C.finishRun = () => finishRun();
  C.addZone = (x, y, w, hh) => {
    const it = { id: HP.uid(), kind: 'zone', x, y, w, h: hh, name: '' };
    store.doc.items.push(it); C.stopTool(); store.sel = new Set([it.id]); store.selConn = null; store.commit();
    const el = els.get(it.id), nm = el && el.querySelector('.zone-name'); if (nm) nm.focus();
    return it;
  };
  C.setRunCable = (id, pid) => { const it = store.item(id); if (!it) return; it.cable = pid || null; lastCable = pid || null; store.commit(); };
  C.stamp = () => stamp;
  C.startStamp = (key) => {
    const same = stamp && stamp.key === key;
    C.stopStamp(true); C.stopTool(true);
    if (same || (key[0] !== '@' && !cat.get(key))) return HP.emit('stamp');
    if (wiring) cancelWire();
    stamp = { key }; ghost = h('.mark.ghost', { html: markHtml(key) }); overlay.append(ghost); vp.classList.add('stamping');
    if (store.sel.size || store.selConn) { store.sel.clear(); store.selConn = null; refreshSel(); }
    moveGhost(); HP.emit('stamp');
  };
  C.stopStamp = (quiet) => { if (!stamp) return; stamp = null; ghost.remove(); ghost = null; vp.classList.remove('stamping'); if (!quiet) HP.emit('stamp'); };

  // leave products or marks out of the price list (they stay on the drawing); acts on the whole selection
  // hidden in Oversigt (it.hid): kept in the drawing but not drawn, printed or priced, nor its wires; shown again from Oversigt
  C.isHidden = (id) => { const it = store.item(id); return !!(it && it.hid); };
  // keep: hidden items stay selected (Oversigt's bulk bar, so they can be shown again with one click)
  C.setHidden = (ids, on, keep) => {
    ids.forEach((id) => { const it = store.item(id); if (!it || it.kind === 'plan') return; if (on) { it.hid = 1; if (!keep) store.sel.delete(id); } else delete it.hid; });
    if (on && store.selConn && store.doc.conns.some((c) => c.id === store.selConn && (C.isHidden(c.a.item) || C.isHidden(c.b.item)))) store.selConn = null;
    store.commit();
  };
  const priceable = (i) => i.kind === 'product' || (i.kind === 'mark' && i.k[0] !== '@');
  C.togglePriced = () => {
    const its = [...store.sel].map((id) => store.item(id)).filter((i) => i && priceable(i));
    if (!its.length) return;
    const leaveOut = !its[0].np;
    its.forEach((i) => { if (leaveOut) i.np = 1; else delete i.np; });
    store.commit();
    HP.toast(leaveOut ? t('Left out of the price list', 'Udeladt af prislisten') + (its.length > 1 ? ' (' + its.length + ')' : '') : t('Counted in the price list again', 'Tælles med i prislisten igen'), { kind: 'ok', action: { label: t('Undo', 'Fortryd'), fn: store.undo } });
  };
  C.selectAll = () => C.select(store.doc.items.filter((i) => i.kind !== 'plan' && !i.hid).map((i) => i.id));
  /* Arrow keys (2026-11-28): the selection glides the step (10, or 50 with Shift) in 120 ms, its wires along, instead of jumping.
     A key pressed (or held) while it glides adds to where it is going, from where it is now, and the glide ends with one step for
     Undo. Reduced motion: it moves at once, as before. */
  let glide = null;
  const easeOut = (k) => 1 - Math.pow(1 - k, 3);
  C.nudge = (dx, dy) => {
    const g = [...store.sel].map(store.item).filter(Boolean); if (!g.length) return;
    if (HP.reducedMotion()) { if (glide) endGlide(); g.forEach((i) => { i.x += dx; i.y += dy; }); store.commit(); return; }
    if (glide && glide.items.length === g.length && g.every((i, k) => i === glide.items[k])) {
      glide.from = g.map((i) => [i.x, i.y]); glide.to = glide.to.map(([x, y]) => [x + dx, y + dy]); glide.t0 = performance.now(); return;
    }
    if (glide) endGlide();
    glide = { items: g, from: g.map((i) => [i.x, i.y]), to: g.map((i) => [i.x + dx, i.y + dy]), t0: performance.now(), raf: 0 };
    const step = (now) => {
      if (!glide) return;
      const k = Math.min(1, (now - glide.t0) / 120), e = easeOut(k);
      glide.items.forEach((i, n) => { i.x = glide.from[n][0] + (glide.to[n][0] - glide.from[n][0]) * e; i.y = glide.from[n][1] + (glide.to[n][1] - glide.from[n][1]) * e; const el = els.get(i.id); if (el) { el.style.left = i.x + 'px'; el.style.top = i.y + 'px'; } });
      renderWires(); placeBar();
      if (k < 1) glide.raf = requestAnimationFrame(step); else endGlide();
    };
    glide.raf = requestAnimationFrame(step);
  };
  function endGlide() {
    const g = glide; if (!g) return; glide = null; cancelAnimationFrame(g.raf);
    g.items.forEach((i, n) => { i.x = g.to[n][0]; i.y = g.to[n][1]; });
    store.commit();
  }

  /* ---- clipboard, layers, reset, floor plan ---- */
  C.pointerWorld = () => { if (!lastPtr) return null; const r = vp.getBoundingClientRect(); return lastPtr.x > r.left && lastPtr.x < r.right && lastPtr.y > r.top && lastPtr.y < r.bottom ? toWorld(lastPtr.x, lastPtr.y) : null; };
  C.copy = () => {
    if (!store.sel.size) return false;
    const snapC = C.capture(); if (!snapC) return false;
    HP.LS.set('clip', snapC); HP.toast(t('Copied. Paste with Ctrl+V, also in another proposal.', 'Kopieret. Indsæt med Ctrl+V, også i et andet tilbud.'), { ms: 2500 }); HP.emit('clip');
    return true;
  };
  C.canPaste = () => !!HP.LS.get('clip', null);
  C.paste = (cx, cy) => {
    const clip = HP.LS.get('clip', null); if (!clip) return;
    if (cx == null && lastPtr) { cx = lastPtr.x; cy = lastPtr.y; }
    const r = vp.getBoundingClientRect();
    if (cx == null || cx < r.left || cx > r.right || cy < r.top || cy > r.bottom) { cx = r.left + r.width / 2 + 30; cy = r.top + r.height / 2 + 30; }
    C.insertTemplate(Object.assign(clip, { paste: true }), cx, cy); // paste: under the pointer, no settings
  };
  C.order = (front) => {
    const d = store.doc, sel = d.items.filter((i) => store.sel.has(i.id) && i.kind !== 'plan'); if (!sel.length) return;
    const rest = d.items.filter((i) => !sel.includes(i));
    d.items = front ? rest.concat(sel) : rest.filter((i) => i.kind === 'plan').concat(sel, rest.filter((i) => i.kind !== 'plan'));
    store.commit();
  };
  C.clearCanvas = () => HP.panels.guard(() => { // asks Gem / Gem ikke first when the open project has unsaved changes
    const d = store.doc;
    if (!d.items.length && !d.name) return;
    store.load(Object.assign(store.blank(), { orient: d.orient, cardScale: d.cardScale }));
    HP.toast(t('Canvas cleared.', 'Lærredet er ryddet.'), { ms: 8000, action: { label: t('Undo', 'Fortryd'), fn: store.undo } });
  });
  // a tab's view (pan and zoom), kept while another tab is shown (js/panels.js)
  C.getView = () => ({ x: view.x, y: view.y, z: view.z });
  C.setView = (v) => viewTo(v.x, v.y, v.z, true);
  C.hasPlan = () => store.doc.items.some((i) => i.kind === 'plan');
  C.removePlan = () => {
    if (!C.hasPlan()) return;
    store.doc.items = store.doc.items.filter((i) => i.kind !== 'plan'); store.sel.clear(); store.commit();
    HP.toast(t('Floor plan removed.', 'Plantegningen er fjernet.'), { action: { label: t('Undo', 'Fortryd'), fn: store.undo } });
  };
  /* card size (2026-12-06): the drawing grows and shrinks with the cards. Product cards and text boxes keep their places relative to
     each other: their positions are scaled about the middle of what is shown by the same factor as the cards, so the gaps between
     them grow and shrink with the cards (no overlaps when they grow, no spreading out when they shrink). Hidden cards move along.
     The floor plan, its marks, the price list and the legend stay where they are. One Undo step; Auto-centre centres it after. */
  C.setCardScale = (s, commit) => {
    const d = store.doc, s0 = d.cardScale || 1, s1 = Math.round(clamp(s, 0.4, 1.6) * 100) / 100, k = s1 / s0;
    const its = d.items.filter((i) => i.kind === 'product' || i.kind === 'text'), shown = its.filter((i) => !i.hid);
    if (k !== 1 && shown.length) {
      let L = Infinity, R = -Infinity, T = Infinity, B = -Infinity;
      shown.forEach((i) => { const g = measure(i); L = Math.min(L, i.x); R = Math.max(R, i.x + g.w); T = Math.min(T, i.y); B = Math.max(B, i.y + g.h); });
      const ax = (L + R) / 2, ay = (T + B) / 2;
      its.forEach((i) => { i.x = snap(ax + (i.x - ax) * k); i.y = snap(ay + (i.y - ay) * k); });
    }
    d.cardScale = s1; geom.clear(); if (commit) store.commit(); else render();
  };
  C.flip = (id) => { const it = store.item(id), p = it && cat.get(it.pid), n = HP.imagesOf(p, it).length; if (p && n > 1) { it.face = ((it.face || 0) + 1) % n; store.commit(); } };
  /* a card's variant: when the new variant has other inputs/outputs (2026-12-06), its wires move to the matching ports, as when a
     product is replaced (P.mapPorts); a wire with no matching port is removed, and the message says so (Undo brings it back) */
  C.setVariant = (id, sku) => {
    const it = store.item(id), p = it && cat.get(it.pid); if (!it) return;
    const before = HP.ioOf(p, it);
    if (sku) it.v = sku; else delete it.v; it.face = 0;
    const after = HP.ioOf(p, it);
    let kept = 0, lost = 0;
    if (p && before !== after) {
      const d = store.doc, used = { in: [], out: [] };
      d.conns.forEach((c) => { if (c.a.item === id) used.out.push(c.a.key); if (c.b.item === id) used.in.push(c.b.key); });
      const mo = P.mapPorts(before.out || [], after.out || [], used.out), mi = P.mapPorts(before.in || [], after.in || [], used.in);
      d.conns = d.conns.filter((c) => {
        if (c.a.item === id) { if (!mo[c.a.key]) { lost++; return false; } c.a.key = mo[c.a.key]; kept++; }
        if (c.b.item === id) { if (!mi[c.b.key]) { lost++; return false; } c.b.key = mi[c.b.key]; kept++; }
        return true;
      });
    }
    store.commit();
    if (lost) HP.toast(t('This variant has other inputs/outputs: ', 'Denne variant har andre ind- og udgange: ') + t(kept + ' connection(s) kept, ' + lost + ' removed (no matching port).', kept + ' forbindelse(r) bevaret, ' + lost + ' fjernet (ingen matchende port).'),
      { kind: 'warn', ms: 7000, action: { label: t('Undo', 'Fortryd'), fn: store.undo } });
  };
  // how a card shows its variants: 'dots' when every variant is its own colour; 'pill-colour' when they are colours but some look
  // alike (Ask and Valnød are both wood); 'pill' when they are not colours at all (TV sizes, amplifier models, cable lengths)
  C.varStyle = (p) => {
    const vs = (p && p.vars) || [], cols = new Set(vs.map((x) => HP.site.swatch(x)));
    if (cols.size <= 1 || vs.some((x) => /\d/.test(x.label))) return 'pill';
    return cols.size === vs.length ? 'dots' : 'pill-colour';
  };
  C.colourMenu = (id, anchor, x, y) => {
    const it = store.item(id), p = it && cat.get(it.pid); if (!p || !(p.vars || []).length) return;
    const r = anchor ? anchor.getBoundingClientRect() : null;
    HP.menu(r ? r.left : x, r ? r.bottom + 4 : y, [{ head: t('Variant', 'Variant') }].concat(p.vars.map((v) => ({ label: v.label + '  ·  ' + HP.money(v.price) + (v.was ? '  (' + t('was ', 'før ') + HP.money(v.was) + ')' : ''), swatch: C.varStyle(p) === 'pill' ? null : HP.site.swatch(v), on: it.v === v.sku, fn: () => C.setVariant(id, v.sku) }))), anchor);
  };
  C.inspect = (id) => { const it = store.item(id); if (it && it.kind === 'product') HP.panels.viewer(it.pid, it.face || 0, (face) => { if ((it.face || 0) !== face) { it.face = face; store.commit(); } }, it); };

  /* ---- right-click menu ---- */
  function onContext(e) {
    e.preventDefault();
    if (!e.fromPointer && !e.fromTouch && Date.now() - lastRight < 1500) return; // the browser's contextmenu after a right press: already handled on release
    if (!e.fromTouch && Date.now() - lastTouch < 1200) return; // Android fires its own contextmenu on long-press: the touch handler already opened ours
    if (tool) { if (tool.type === 'run' && tool.pts.length > 1) finishRun(); return C.stopTool(); } // right-click ends the tool (and finishes the run being drawn)
    if (stamp) return C.stopStamp(); // right-click ends placing
    if (wiring) cancelWire();
    const itemEl = e.target.closest('.item'), wireEl = e.target.closest('.wire, .chip'), d = store.doc, admin = HP.isAdmin();
    if (wireEl) { if (!store.selConns.has(wireEl.dataset.id)) { store.sel.clear(); store.selConn = wireEl.dataset.id; } else store.setConns(store.selConns, wireEl.dataset.id); refreshSel(); }
    else if (itemEl && !store.sel.has(itemEl.dataset.id)) { store.sel = new Set([itemEl.dataset.id]); store.selConn = null; refreshSel(); }
    else if (!itemEl && !e.target.closest('.overlay')) { if (store.sel.size || store.selConn) { store.sel.clear(); store.selConn = null; refreshSel(); } }
    menuAt(e.clientX, e.clientY, false);
  }
  // compact = what the selection needs; "Flere…" (or right-clicking empty canvas) shows everything
  function menuAt(x, y, full) {
    const d = store.doc, admin = HP.isAdmin();
    const ids = [...store.sel], one = ids.length === 1 && store.item(ids[0]), p = one && one.kind === 'product' && cat.get(one.pid);
    const M = [], sku = p ? C.skuOf(one) : '';
    full = full || !(ids.length || store.selConn);
    const add = (label, key, ic, fn, opts) => M.push(Object.assign({ label, key, icon: ic, fn }, opts));
    if (store.selConn) {
      const c = d.conns.find((q) => q.id === store.selConn);
      M.push({ head: t('Connection', 'Forbindelse') });
      C.connSkus(c).forEach((k, i) => add(k.part === 'adapter' ? t('Copy adapter item no.', 'Kopiér adapterens varenr.') : t('Copy item no.', 'Kopiér varenr.'), i ? '' : 'Ctrl+C', 'copy', () => HP.copyText(k.sku, t('Item number copied: ', 'Varenr. kopieret: ') + k.sku), { note: k.sku }));
      add(t('Choose cable…', 'Vælg kabel…'), 'Enter', 'cable', () => HP.panels.cablePicker(store.selConn));
      if (c && c.lp != null) add(t('Place cable label automatically', 'Placér kabelnavn automatisk'), '', 'fit', () => { delete c.lp; store.commit(); });
      if (c && (c.cable || c.ad)) add(t('Remove cable', 'Fjern kabel'), '', 'x', () => { c.cable = null; delete c.lv; delete c.m; delete c.ad; store.commit(); });
      add(t('Straighten wire', 'Ret ledningen ud'), '', 'fit', () => { c.shift = 0; store.commit(); }, { disabled: !c || !c.shift });
      add(t('Delete connection', 'Slet forbindelse'), 'Del', 'trash', C.deleteSelection, { danger: true });
      M.push('sep');
    } else if (ids.length) {
      M.push({ head: one ? (p ? p.brand + ' ' + p.name : one.kind === 'plan' ? t('Floor plan', 'Plantegning') : one.kind === 'prices' ? t('Price list', 'Prisliste') : one.kind === 'mark' ? markTitle(one.k) : one.kind === 'legend' ? t('Legend', 'Signaturforklaring') : one.kind === 'zone' ? t('Room', 'Rum') + (one.name ? ': ' + one.name : '') : one.kind === 'run' ? t('Cable run', 'Kabeltræk') + (d.sc ? ' · ' + fmtM(runPx(one) / d.sc) : '') : t('Text', 'Tekst')) : ids.length + ' ' + t('items selected', 'elementer markeret') });
      if (p) {
        add(t('Replace…', 'Udskift…'), 'Alt+R', 'swap', () => HP.panels.replacePicker(one.id));
        if ((p.vars || []).length > 1) add(t('Variant…', 'Variant…') + (HP.variantOf(p, one) ? ' (' + HP.variantOf(p, one).label + ')' : ''), 'Alt+C', 'layers', () => C.colourMenu(one.id, null, x, y));
        if (full && HP.imagesOf(p, one).length > 1) add(t('Flip front/back', 'Vend for/bag'), 'Alt+B', 'flip', () => C.flip(one.id));
        if (full && HP.imagesOf(p, one).length) add(t('Inspect image', 'Se billedet nærmere'), 'Alt+I', 'search', () => C.inspect(one.id));
        add(t('Related products…', 'Relaterede produkter…'), '', 'plus', () => HP.complete.open({ pid: p.id }), { accent: true });
        if (sku) add(t('Copy item no.', 'Kopiér varenr.'), '', 'copy', () => HP.copyText(sku, t('Item number copied: ', 'Varenr. kopieret: ') + sku), { note: sku });
        { const ean = HP.eanOf(p, one); if (ean) add(t('Copy EAN', 'Kopiér EAN'), '', 'copy', () => HP.copyText(ean, t('EAN copied: ', 'EAN kopieret: ') + ean), { note: ean }); }
        add(t('Copy name', 'Kopiér navn'), '', 'text', () => HP.copyText((p.brand ? p.brand + ' ' : '') + p.name));
        { const url = HP.productUrl(p, one); if (url && !p.generic) add(t('Open on hifiklubben.dk', 'Åbn på hifiklubben.dk'), '', 'globe', () => window.open(url, '_blank', 'noopener')); }
        if (!one.np) { const k = C.rowKeyOf(one), r = C.priceRows().list.find((q) => q.key === k); add(t('Change price…', 'Ændr pris…'), '', 'tag', () => HP.panels.projectPrices(k), { note: r ? HP.money(r.price) + (r.custom ? ' •' : '') : '' });
          if (r && r.custom) add(t('Remove price adjustment', 'Fjern prisjustering'), '', 'undo', () => { const d = store.doc; delete d.pr.l[k]; if (!HP.hasPr(d.pr)) delete d.pr; store.commit(); HP.toast(t('Back to the website price', 'Tilbage til hjemmesidens pris'), { kind: 'ok', action: { label: t('Undo', 'Fortryd'), fn: store.undo } }); }); }
        if (full && admin && !p.generic) add(t('Edit product…', 'Redigér produkt…'), '', 'edit', () => HP.editor.open(p.id)); // generic devices are the app's (js/generic.js)
      }
      if (one && one.kind === 'mark' && one.k[0] !== '@') {
        add(t('Replace all ', 'Udskift alle ') + letter(markIndex(one.k)) + '…', 'R', 'swap', () => HP.panels.replacePicker(one.id));
        add(t('Select all ', 'Markér alle ') + letter(markIndex(one.k)), '', 'layers', () => C.selectMarks(one.k));
        add(t('Place more of these', 'Placér flere af disse'), '', 'plus', () => C.startStamp(one.k));
      }
      if (one && one.kind === 'run' && runSku(one)) add(t('Copy item no.', 'Kopiér varenr.'), '', 'copy', () => HP.copyText(runSku(one), t('Item number copied: ', 'Varenr. kopieret: ') + runSku(one)), { note: runSku(one) });
      if (one && one.kind === 'run') add(t('Choose cable…', 'Vælg kabel…'), '', 'cable', () => HP.panels.runCablePicker(one.id));
      if (one && one.kind === 'prices') add(t('Edit prices…', 'Rediger priser…'), '', 'tag', () => HP.panels.projectPrices(), { note: HP.panels.priceSummary() });
      if (one && one.kind === 'text') {
        add(t('Show title', 'Vis titel'), '', 'text-lg', () => C.toggleNotePart(one.id, 'title'), { on: !one.noTitle, disabled: !!one.noBody });
        add(t('Show paragraph', 'Vis afsnit'), '', 'text-sm', () => C.toggleNotePart(one.id, 'body'), { on: !one.noBody, disabled: !!one.noTitle });
      }
      if (one && one.kind === 'plan') {
        add(one.lock ? t('Unlock to move/resize', 'Lås op for at flytte/skalere') : t('Lock', 'Lås'), 'L', one.lock ? 'move' : 'lock', () => { one.lock = !one.lock; store.commit(); });
        add(t('Remove floor plan', 'Fjern plantegning'), '', 'trash', C.removePlan, { danger: true });
      } else {
        M.push('sep');
        if (full) add(t('Copy', 'Kopiér'), 'Ctrl+C', 'copy', C.copy);
        { const pr = [...store.sel].map((id) => store.item(id)).filter((x) => x && priceable(x));
          if (full && pr.length) add(t('Count in price list', 'Tæl med i prislisten'), '', 'tag', C.togglePriced, { on: !pr[0].np }); }
        if (ids.filter((id) => store.item(id).kind === 'product').length >= 2) add(t('Connect automatically', 'Forbind automatisk'), 'Alt+W', 'wand', C.autoConnect);
        add(t('Duplicate', 'Dublér'), 'Ctrl+D', 'copy', C.duplicateSelection, { disabled: one && (one.kind === 'prices' || one.kind === 'legend') });
        if (!(one && (one.kind === 'prices' || one.kind === 'legend'))) { const allHid = ids.every((id) => store.item(id).hid);
          add(allHid ? t('Show', 'Vis') : t('Hide', 'Skjul'), '', allHid ? 'eye' : 'eyeoff', () => C.setHidden(ids, !allHid), { note: allHid ? '' : t('show again in Overview', 'vis igen i Oversigt') }); }
        if (full) add(t('Bring to front', 'Placér forrest'), ']', 'up', () => C.order(true));
        if (full) add(t('Send to back', 'Placér bagerst'), '[', 'down', () => C.order(false));
        add(t('Delete', 'Slet'), 'Del', 'trash', C.deleteSelection, { danger: true });
      }
      M.push('sep');
    }
    if (!full) { add(t('More…', 'Flere…'), '', 'more', () => menuAt(x, y, true)); return HP.menu(x, y, M); }
    add(t('Undo', 'Fortryd'), 'Ctrl+Z', 'undo', store.undo, { disabled: !store.canUndo() });
    add(t('Redo', 'Annuller fortryd'), 'Ctrl+Y', 'redo', store.redo, { disabled: !store.canRedo() });
    add(t('Paste', 'Indsæt'), 'Ctrl+V', 'page', () => C.paste(x, y), { disabled: !C.canPaste() });
    M.push('sep');
    add(t('Add text here', 'Tilføj tekst her'), '', 'text', () => C.addText(x, y));
    add(C.hasPrices() ? t('Hide price list', 'Skjul prisliste') : t('Show price list', 'Vis prisliste'), 'F3', 'tag', C.togglePrices);
    if (C.hasPlan()) add(t('Remove floor plan', 'Fjern plantegning'), '', 'plan', C.removePlan);
    if (!p && store.doc.items.some((x) => x.kind === 'product')) add(t('Related products…', 'Relaterede produkter…'), '', 'plus', () => HP.complete.open(), { accent: true });
    if (!ids.length && store.doc.items.filter((x) => x.kind === 'product' && !x.hid).length >= 2) add(t('Connect all products automatically', 'Forbind alle produkter automatisk'), 'Alt+W', 'wand', C.autoConnect);
    add(t('Select all', 'Markér alt'), 'Ctrl+A', 'layers', C.selectAll);
    add(t('Fit to window', 'Tilpas til vindue'), 'Shift+1', 'fit', C.fit);
    if (d.items.some((i) => GUIDE_KIND[i.kind])) add(t('Centre on the page', 'Centrér på siden'), 'Shift+2', 'maximize', C.centerAll);
    M.push({ el: HP.panels.scaleStepper() });
    M.push('sep');
    add(t('Save', 'Gem'), 'Ctrl+S', 'download', HP.panels.save);
    add(t('Share with a colleague…', 'Del med kollega…'), 'Ctrl+Shift+L', 'users', HP.panels.shareColleague);
    add(t('Clear canvas', 'Ryd lærredet'), '', 'trash', C.clearCanvas, { danger: true, disabled: !d.items.length });
    HP.menu(x, y, M);
  }

  /* ---- templates (Shortcuts) ---- */
  // everything on the canvas except the floor plan image (customer-specific and large), plus the drawing's settings
  const SHORTCUT_KINDS = ['product', 'text', 'mark', 'zone', 'run', 'legend', 'prices'];
  const extent = (i) => [i.x + (i.w || (i.kind === 'run' ? Math.max(0, ...i.pts.map((p) => p[0])) : i.kind === 'mark' ? store.doc.ms || 34 : 220)),
    i.y + (i.h || (i.kind === 'run' ? Math.max(0, ...i.pts.map((p) => p[1])) : i.kind === 'mark' ? store.doc.ms || 34 : 200))];
  C.capture = () => {
    const d = store.doc, pick = store.sel.size ? d.items.filter((i) => store.sel.has(i.id)) : d.items;
    const items = pick.filter((i) => SHORTCUT_KINDS.includes(i.kind)).map((i) => JSON.parse(JSON.stringify(i)));
    if (!items.length) return null;
    const x0 = Math.min(...items.map((i) => i.x)), y0 = Math.min(...items.map((i) => i.y)), ids = new Set(items.map((i) => i.id));
    items.forEach((i) => { i.x -= x0; i.y -= y0; });
    const keys = new Set(items.filter((i) => i.kind === 'mark').map((i) => i.k));
    const s = { x0, y0, cardScale: d.cardScale || 1, ci: !!d.ci, ms: d.ms || 34, sc: d.sc || 0, orient: d.orient || 'landscape', pages: d.pages || 1, mk: (d.mk || []).filter((k) => keys.has(k)) };
    return { items, conns: d.conns.filter((c) => ids.has(c.a.item) && ids.has(c.b.item)).map((c) => JSON.parse(JSON.stringify(c))), s };
  };
  C.insertTemplate = (tpl, cx, cy) => {
    const d = store.doc, map = {}, S = tpl.s || {};
    // "empty" = nothing drawn yet; a floor plan, legend or price list on its own does not count
    const hasPlan = d.items.some((i) => i.kind === 'plan'), empty = !d.items.some((i) => !['plan', 'legend', 'prices'].includes(i.kind));
    // an empty canvas takes the Shortcut's settings; a drawing in progress keeps its own
    if (empty && tpl.s && !tpl.paste) {
      d.cardScale = S.cardScale || 1; d.ms = S.ms || 34; d.ci = !!S.ci || hasPlan;
      if (!d.sc && S.sc) d.sc = S.sc;                                   // the scale belongs to the floor plan: never overwrite one already set
      if (!hasPlan) { d.orient = S.orient || d.orient; d.pages = Math.max(d.pages || 1, S.pages || 1); }
      geom.clear();
    }
    const gone = (i) => (i.kind === 'product' && !cat.get(i.pid)) || (i.kind === 'mark' && i.k[0] !== '@' && !cat.get(i.k))
      || ((i.kind === 'legend' || i.kind === 'prices') && d.items.some((x) => x.kind === i.kind)); // only one legend and one price list
    const missing = tpl.items.filter((i) => (i.kind === 'product' && !cat.get(i.pid)) || (i.kind === 'mark' && i.k[0] !== '@' && !cat.get(i.k))).length;
    const ext = tpl.items.map(extent), w = Math.max(...ext.map((e) => e[0])), hh = Math.max(...ext.map((e) => e[1]));
    // on an empty canvas a Shortcut goes back exactly where it was on the page (click or drop); otherwise under the pointer / in the middle
    const exact = empty && S.x0 != null && !tpl.paste, at = cx == null ? centerWorld() : toWorld(cx, cy);
    const ox = exact ? S.x0 : at.x - w / 2, oy = exact ? S.y0 : at.y - hh / 2;
    tpl.items.forEach((i) => {
      if (gone(i)) return;
      const n = JSON.parse(JSON.stringify(i)); n.id = map[i.id] = HP.uid();
      const sn = exact ? (v) => Math.round(v * 10) / 10 : n.kind === 'mark' || n.kind === 'run' ? snap5 : snap; n.x = sn(ox + i.x); n.y = sn(oy + i.y); // exact: back where it was
      if (n.kind === 'run' && n.cable && !cat.get(n.cable)) n.cable = null;
      d.items.push(n);
    });
    (tpl.conns || []).forEach((c) => { if (map[c.a.item] && map[c.b.item]) d.conns.push({ id: HP.uid(), a: { item: map[c.a.item], key: c.a.key }, b: { item: map[c.b.item], key: c.b.key }, cable: c.cable && cat.get(c.cable) ? c.cable : null, shift: c.shift || 0, ...(c.cable && c.lv ? { lv: c.lv } : {}), ...(c.cable && c.m ? { m: c.m } : {}), ...(c.ad && cat.get(c.ad) ? { ad: c.ad } : {}), ...(c.lp != null ? { lp: c.lp } : {}) }); });
    d.mk = (d.mk || []).concat((S.mk || []).filter((k) => !(d.mk || []).includes(k))); // keep the Shortcut's letters (A, B, C…) where possible
    normMarks(); store.sel = new Set(Object.values(map).filter((id) => store.item(id))); store.selConn = null; store.commit();
    if (exact) C.fit();
    if (missing) HP.toast(t(missing + ' product(s) in this Shortcut no longer exist and were skipped.', missing + ' produkt(er) i genvejen findes ikke længere og blev sprunget over.'), { kind: 'warn' });
  };

  /* ---- CI mode + floor plan ---- */
  C.setCI = (on) => { store.doc.ci = on; if (!on) { C.stopStamp(); C.stopTool(); } store.commit(); };
  /* floor plan from an image (JPG/PNG) or a PDF (one page, rendered to an image with the bundled pdf.js) */
  const isPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '');
  C.loadPlan = (file) => {
    if (!file) return;
    if (isPdf(file)) return loadPdfPlan(file);
    if (!/^image\//.test(file.type)) return HP.toast(t('Pick a JPG, PNG or PDF file.', 'Vælg en JPG-, PNG- eller PDF-fil.'), { kind: 'warn' });
    const fr = new FileReader();
    fr.onload = () => { const im = new Image(); im.onload = () => {
      const k = Math.min(1, 2200 / Math.max(im.width, im.height)), cv = document.createElement('canvas');
      cv.width = Math.round(im.width * k); cv.height = Math.round(im.height * k);
      const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(im, 0, 0, cv.width, cv.height);
      usePlan(cv);
    }; im.src = fr.result; };
    fr.readAsDataURL(file);
  };
  function usePlan(cv) {
    store.planSrc = cv.toDataURL('image/jpeg', 0.85); store.savePlan();
    const d = store.doc, s = pageSize(), m = 40, col = s.w > s.h ? 370 : 0; // landscape: keep a column free on the right for the legend
    const f = Math.min((s.w - m * 2 - col) / cv.width, (s.h - m * 2 - 40) / cv.height);
    // the plan's frame is placed on the grid and sized in whole grid steps (rounded down, so it never grows past the margins);
    // the image keeps its proportions inside the frame (object-fit: contain), so a measured scale stays true
    const w = Math.max(GRID * 5, Math.floor((cv.width * f) / GRID) * GRID), hh = Math.max(GRID * 5, Math.floor((cv.height * f) / GRID) * GRID);
    d.items = d.items.filter((i) => i.kind !== 'plan');
    d.items.unshift({ id: HP.uid(), kind: 'plan', x: snapGrid((s.w - col - w) / 2), y: snapGrid((s.h - 40 - hh) / 2), w, h: hh, lock: true });
    if (!d.ci) d.ci = true;
    geom.clear(); store.commit(); C.fit();
    HP.toast(t('Floor plan added and CI mode switched on. Click a product to place marks. Alt-click the plan to move or resize it.', 'Plantegning tilføjet, og CI-tilstand er slået til. Klik på et produkt for at placere mærker. Alt-klik på planen for at flytte eller skalere den.'), { ms: 8000 });
  }
  let pdfLib = null;
  async function pdfjs() { // loaded the first time a PDF is opened (about 1.8 MB), never on normal page loads
    if (!pdfLib) {
      const base = new URL('vendor/pdfjs/', location.href).href;
      pdfLib = await import(base + 'pdf.min.mjs');
      pdfLib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
    }
    return pdfLib;
  }
  const renderPage = async (page, longest) => {
    const v1 = page.getViewport({ scale: 1 }), vp1 = page.getViewport({ scale: Math.min(6, longest / Math.max(v1.width, v1.height)) });
    const cv = document.createElement('canvas'); cv.width = Math.round(vp1.width); cv.height = Math.round(vp1.height);
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
    await page.render({ canvasContext: g, viewport: vp1 }).promise;
    return cv;
  };
  // a PDF with several pages: show the pages and let the seller pick the floor plan
  const pickPage = (pdf) => new Promise((resolve) => {
    const n = Math.min(pdf.numPages, 24), grid = h('.pdf-pages');
    const close = HP.modal({ title: t('Which page is the floor plan?', 'Hvilken side er plantegningen?'), size: 'lg', onClose: () => resolve(0),
      body: [h('p.muted', null, t('The PDF has ' + pdf.numPages + ' pages. Click the floor plan.', 'PDF-filen har ' + pdf.numPages + ' sider. Klik på plantegningen.') + (pdf.numPages > n ? t(' The first ' + n + ' are shown.', ' De første ' + n + ' vises.') : '')), grid] });
    for (let i = 1; i <= n; i++) {
      const cell = h('button.pdf-page', { onclick: () => { resolve(i); close(); } }, h('span.muted', null, t('Page ', 'Side ') + i));
      grid.append(cell);
      pdf.getPage(i).then((pg) => renderPage(pg, 220)).then((cv) => cell.prepend(cv)).catch(() => {});
    }
  });
  async function loadPdfPlan(file) {
    if (location.protocol === 'file:') return HP.toast(t('PDF floor plans work in the online version (hifiplanner.dk), not when the planner is opened as a local file. Use a JPG or PNG here.', 'PDF-plantegninger virker i onlineversionen (hifiplanner.dk), ikke når planneren åbnes som en lokal fil. Brug JPG eller PNG her.'), { kind: 'warn', ms: 9000 });
    const busy = HP.toast(t('Reading the PDF…', 'Læser PDF-filen…'), { ms: 60000 });
    const done = () => { if (typeof busy === 'function') busy(); };
    let pdf;
    try { const lib = await pdfjs(); pdf = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise; }
    catch (err) { done(); console.error(err); return HP.toast(err && err.name === 'PasswordException' ? t('This PDF is password protected.', 'Denne PDF er beskyttet med adgangskode.') : t('Could not read this PDF.', 'Kunne ikke læse denne PDF.'), { kind: 'warn' }); }
    try {
      let no = 1;
      if (pdf.numPages > 1) { done(); no = await pickPage(pdf); if (!no) return; }
      const cv = await renderPage(await pdf.getPage(no), 2600); // sharp enough for thin plan lines when zoomed in
      done(); usePlan(cv);
    } catch (err) { done(); console.error(err); HP.toast(t('Could not draw this PDF page.', 'Kunne ikke tegne denne PDF-side.'), { kind: 'warn' }); }
    finally { try { (pdf.loadingTask || pdf).destroy(); } catch (e) { /* already closed */ } }
  }


  /* ================= print ================= */
  // the A4 pages as sheets (clones of the canvas, fitted to A4), for printing and for the customer view (js/cover.js)
  C.sheets = () => {
    const d = store.doc, px = (m) => (m * 96) / 25.4;
    store.sel.clear(); store.selConn = null; refreshSel();
    settleWires(); // a wire still swaying is printed where it belongs
    const out = [];
    for (let i = 0; i < d.pages; i++) {
      const s = pageSize(i), port = ori(i) === 'portrait', mm = port ? [210, 297] : [297, 210];
      const k = Math.min(px(mm[0]) / s.w, px(mm[1]) / s.h), ox = (px(mm[0]) - s.w * k) / 2, oy = (px(mm[1]) - s.h * k) / 2; // fit A4, centred
      const r = pageRect(i), clone = world.cloneNode(true);
      clone.removeAttribute('id'); clone.classList.remove('wiring');
      clone.style.transform = 'translate(' + ox + 'px,' + oy + 'px) scale(' + k + ') translate(' + -r.x + 'px,' + -r.y + 'px)';
      // screen-only marks inside a card (SYSTEM, UDGÅET, AUTO, not priced) are hidden, not removed: the card keeps its exact size,
      // so its ports stay where the wires (drawn on screen) end. Everything else that is screen-only is removed.
      clone.querySelectorAll('.no-print').forEach((e) => { if (e.closest('.item.k-product, .item.k-mark')) e.style.visibility = 'hidden'; else e.remove(); });
      // a card left out of the price list (2026-12-06): the seller's grey frame goes, and the customer's page and the print say it
      // in words instead, so nobody takes every product in the drawing for part of the proposal (a dashed frame and a tag on the bottom
      // edge, outside the card's layout, so the ports and wires stay where they are)
      clone.querySelectorAll('.card.np').forEach((e) => { e.classList.remove('np'); e.classList.add('np-out'); e.append(h('span.np-note', null, t('Not part of this proposal', 'Ikke med i tilbuddet'))); });
      out.push(h('.sheet.' + (port ? 'port' : 'land'), { style: { width: mm[0] + 'mm', height: mm[1] + 'mm' } }, clone));
    }
    return { sheets: out, mm: [210, 297] }; // mm: the cover's size (always portrait)
  };
  C.print = (opts) => {
    const d = store.doc, total = pagesW();
    const outside = d.items.filter((it) => { const g = measure(it), cx = it.x + g.w / 2, cy = it.y + g.h / 2; if (cx < 0 || cx > total || cy < 0) return true; for (let i = 0; i < d.pages; i++) { const r = pageRect(i); if (cx <= r.x + r.w + GAP / 2) return cy > r.h; } return false; }).length;
    if (outside) HP.toast(t(outside + ' item(s) are outside the A4 pages and will not be printed.', outside + ' element(er) ligger uden for A4-siderne og bliver ikke printet.'), { kind: 'warn', ms: 7000 });
    // printed and saved as PDF always in the light theme, also when the planner is in dark mode (back afterwards)
    const theme = document.documentElement.dataset.theme; document.documentElement.dataset.theme = 'light';
    const { sheets, mm } = C.sheets();
    const root = h('#print-root');
    if (opts && opts.cover) root.append(h('.sheet.cover-sheet.port', { style: { width: mm[0] + 'mm', height: mm[1] + 'mm' } }, opts.cover)); // the cover: always portrait
    sheets.forEach((sh) => root.append(sh));
    // each sheet prints on its own page size: named pages (CSS page), so a document can mix portrait and landscape
    const st = h('style', { textContent: '@page{size:A4 ' + (ori(0) === 'portrait' ? 'portrait' : 'landscape') + ';margin:0}@page port{size:A4 portrait;margin:0}@page land{size:A4 landscape;margin:0}#print-root .sheet.port{page:port}#print-root .sheet.land{page:land}' });
    document.head.append(st); document.body.append(root); document.body.classList.add('printing');
    if (opts && opts.cover && HP.cover) HP.cover.paginate(root); // a long price list continues on more cover sheets
    const done = () => { root.remove(); st.remove(); document.body.classList.remove('printing'); document.documentElement.dataset.theme = theme; window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    if (C.printHook) return C.printHook(done);
    setTimeout(() => window.print(), 150);
  };

  /* ================= render + init ================= */
  function render() { renderPages(); renderItems(); world.classList.toggle('ci', !!store.doc.ci); renderWires(); placeBar(); }
  C.render = render;
  C.invalidate = () => { els.forEach((el) => (el._sig = null)); geom.clear(); render(); };

  let glowEl = null;
  C.init = (mount) => {
    vp = h('#viewport', null, (glowEl = h('.vp-glow')), // the dots darken in a circle around the pointer (as in Google Stitch)
      (world = h('#world.world', null, (pagesEl = h('.layer.pages')), (planEl = h('.layer.plans')), (wiresSvg = svg('svg', { class: 'layer wires' })), (itemsEl = h('.layer.items')), (chipsEl = h('.layer.chips')), (guidesSvg = svg('svg', { class: 'layer guides' })), (tempSvg = svg('svg', { class: 'layer wires temp' })), (toolSvg = svg('svg', { class: 'layer wires temp tool' })))),
      (overlay = h('.overlay', null, (selbar = h('#selbar', { hidden: true })), (marqueeEl = h('.marquee')))),
      h('.zoomer', null,
        h('button', { title: t('Zoom out', 'Zoom ud'), onclick: () => C.zoomBy(1 / 1.25) }, icon('minus')),
        (zoomLbl = h('button.zl', { title: t('Reset to 100%', 'Nulstil til 100%'), onclick: () => C.zoom100() }, '100%')),
        h('button', { title: t('Zoom in', 'Zoom ind'), onclick: () => C.zoomBy(1.25) }, icon('plus')),
        h('button', { title: t('Fit to window (Shift+1)', 'Tilpas til vindue (Shift+1)'), onclick: () => C.fit() }, icon('fit'))));
    mount.append(vp);
    if (document.fonts) { document.fonts.ready.then(refitCards); if (document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', refitCards); } // card heights on the grid with the real fonts
    // two fingers: pinch to zoom and pan together. Runs in the capture phase so a second finger never reaches onDown.
    const fingers = new Map(); let pinch = null;
    const mid = () => { const [a, b] = [...fingers.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 }; };
    vp.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch') return;
      lastTouch = Date.now(); fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size === 2) {
        if (curDrag) curDrag.abort();
        const m = mid(); pinch = { x: m.x, y: m.y, d: m.d, z: view.z };
        try { vp.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      }
      if (fingers.size >= 2) { e.preventDefault(); e.stopImmediatePropagation(); }
    }, true);
    vp.addEventListener('pointermove', (e) => {
      if (!fingers.has(e.pointerId)) return;
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!pinch || fingers.size !== 2) return;
      const m = mid();
      zoomAt(pinch.x, pinch.y, pinch.z * (m.d / pinch.d));
      view.x += m.x - pinch.x; view.y += m.y - pinch.y; applyView();
      pinch.x = m.x; pinch.y = m.y; pinch.z = view.z; pinch.d = m.d;
    }, true);
    const lift = (e) => { if (!fingers.delete(e.pointerId)) return; lastTouch = Date.now(); if (fingers.size < 2) pinch = null; };
    window.addEventListener('pointerup', lift, true); window.addEventListener('pointercancel', lift, true);
    vp.addEventListener('pointerdown', onDown);
    vp.addEventListener('contextmenu', onContext);
    window.addEventListener('pointermove', (e) => { lastPtr = { x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch' }; moveGhost(); if (tool && tool.pts.length) toolPreview(); }, { passive: true });
    // the pointer's circle of darker dots: follows a mouse or pen over the canvas (not a finger), fades out when it leaves
    { let raf = 0, px = 0, py = 0;
      const put = () => { raf = 0; const r = vp.getBoundingClientRect(); glowEl.style.setProperty('--mx', px - r.left + 'px'); glowEl.style.setProperty('--my', py - r.top + 'px'); };
      vp.addEventListener('pointermove', (e) => { if (e.pointerType === 'touch') return; px = e.clientX; py = e.clientY; vp.classList.add('glow'); if (!raf) raf = requestAnimationFrame(put); }, { passive: true });
      vp.addEventListener('pointerleave', () => vp.classList.remove('glow')); }
    vp.addEventListener('wheel', (e) => { e.preventDefault(); zoomSoft(e.clientX, e.clientY, zoomGoal() * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))); }, { passive: false });
    vp.addEventListener('pointerdown', () => C.stopGlide(), true); // grabbing the canvas stops a glide: panning is always direct
    // a floor plan is a file dropped from the computer; anything dragged inside the page (a picture, a link, a row) is not one
    let inPage = false;
    document.addEventListener('dragstart', () => { inPage = true; }, true);
    document.addEventListener('dragend', () => { inPage = false; }, true);
    vp.addEventListener('dragover', (e) => e.preventDefault());
    vp.addEventListener('drop', (e) => { e.preventDefault(); if (inPage) { inPage = false; return; } const f = e.dataTransfer.files[0]; if (f) C.loadPlan(f); });
    window.addEventListener('keydown', (e) => { if (e.code === 'Space' && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && !e.target.isContentEditable) { spaceDown = true; vp.classList.add('space'); e.preventDefault(); } if (e.key === 'Escape') { cancelWire(); C.stopStamp(); C.stopTool(); } if (e.key === 'Enter' && tool && tool.type === 'run' && tool.pts.length > 1) { e.preventDefault(); finishRun(); } });
    window.addEventListener('keyup', (e) => { if (e.code === 'Space') { spaceDown = false; vp.classList.remove('space'); } });
    HP.on('doc', render); HP.on('catalog', render);
    // card headings change height when a web font arrives: measure the ports again and redraw the wires (the cards themselves are not
    // rebuilt, so a text being typed keeps its focus)
    const remeasure = () => { geom.clear(); renderWires(); placeBar(); };
    if (document.fonts) { document.fonts.ready.then(remeasure); if (document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', remeasure); }
    const saved = HP.LS.get('view', null);
    render();
    if (saved && isFinite(saved.z)) { Object.assign(view, saved); applyView(); } else C.fit(true);
    HP.on('loaded', () => C.fit(true));
  };
})();
