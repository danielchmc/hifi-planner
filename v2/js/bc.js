/* HiFi Planner v2 — the Business Central side (2026-12-02).
   A proposal → exactly what Business Central would receive as a sales quote, checked before anything is sent, and sent through an
   adapter. Today the adapter is a mock (nothing leaves the browser); when IT grants access, a backend adapter replaces it and nothing
   else changes. See README › "Business Central: tilbud direkte i BC".

   - HP.bc.payload(opts)  the sales quote as BC's API v2.0 takes it: a salesQuote header + salesQuoteLines (lineType Item,
                          lineObjectNumber = the SKU), built from the same price lines as the price list (C.priceRows), so the
                          numbers can't disagree with what the customer sees.
   - HP.bc.check(opts)    what would fail or needs a look: errors block sending, warnings and notes don't.
   - HP.bc.adapter        { name, send(payload, prevNo) → { no, updated } }. mock = a pretend BC kept in this browser
                          (LS 'bcMock'), numbered TEST-00001…; re-sending a proposal updates its quote instead of making a second.
   - HP.bc.open()         the window (Admin › BC-tilbud (test)): the checks, the lines, the JSON, and Send til BC (test).

   Price modes (the open question in the BC doc): 'bc' (default) = BC prices every line from its own price lists; we send a unit
   price only where the seller changed it by hand, and line discounts as Line Discount %. 'hifi' = every line carries HiFi Planner's
   unit price. A total discount goes on the header (discountAmount) either way.
   Field names follow the BC API v2.0 salesQuote / salesQuoteLine resources; check them against HiFi Klubben's BC before going live
   (a custom extension or LS Central Customer Orders would mean a different endpoint and shape). */
(function () {
  const HP = window.HP, { h, t, store, LS } = HP;
  const C = () => HP.canvas, cat = () => HP.catalog, icon = (n, s) => HP.icon(n, s);
  const isoDate = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const r2 = (n) => Math.round(n * 100) / 100;

  /* ---------- the payload ---------- */
  function payload(opts) {
    opts = opts || {};
    const mode = opts.prices || 'bc', d = store.doc, pr = C().priceRows(), s = HP.seller();
    const ext = ((d.prj ? 'HP-' + d.prj.slice(0, 8) : 'HP') + (d.name ? ' ' + d.name : '')).slice(0, 35); // BC: External Document No., 35 chars
    const quote = { documentDate: isoDate(), salesperson: s ? s.no : '', externalDocumentNumber: ext };
    if (opts.customer) quote.customerNumber = opts.customer;
    if (pr.tdisc) quote.discountAmount = r2(pr.tdisc); // Total Disc Amount (or Total Discount % turned into kroner, as the price list does)
    const lines = pr.list.map((r) => {
      const ln = { lineType: 'Item', lineObjectNumber: r.sku, description: r.name.slice(0, 100), quantity: r.qty };
      const handPrice = r.price !== r.list; // Change Price in Prisjusteringer
      if (mode === 'hifi' || handPrice) ln.unitPrice = r.price;
      if (r.ldisc) ln.discountPercent = r2(r.ldisc / (r.price * r.qty) * 100);
      return ln;
    });
    return {
      quote, lines,
      attachment: { fileName: ((d.name || 'Tilbud') + ' – tegning.pdf'), note: 'HiFi Planner drawing, attached to the quote (documentAttachments)' },
      hifi: { project: d.prj || null, name: d.name || '', seller: s ? s.name : '', shop: HP.shop(), prices: mode, total: pr.total },
    };
  }

  /* ---------- the checks ---------- */
  function check(opts) {
    opts = opts || {};
    const mode = opts.prices || 'bc', d = store.doc, pr = C().priceRows(), out = [];
    const add = (level, msg) => out.push({ level, msg });
    if (!HP.seller()) add('error', t('No seller is logged in: the quote needs a salesperson code.', 'Ingen sælger er logget ind: tilbuddet skal have en sælgerkode.'));
    // a quote is tied to its saved project; an unsaved one would get a second quote once it is saved and sent again
    if (!d.prj) add('warn', t('The proposal is not saved as a project. Save it first, so the BC quote belongs to it (and Send updates it later).', 'Tilbuddet er ikke gemt som projekt. Gem det først, så BC-tilbuddet hører til projektet (og Send opdaterer det senere).'));
    if (!pr.list.length) add('error', t('There are no priced products on the canvas.', 'Der er ingen prissatte produkter på lærredet.'));
    pr.list.filter((r) => !r.sku).forEach((r) => add('error', r.name + t(': no item number (SKU), BC can\'t find it.', ': intet varenummer (SKU), BC kan ikke finde den.')));
    pr.list.filter((r) => r.noPrice).forEach((r) => add(mode === 'hifi' ? 'error' : 'warn', r.name + (mode === 'hifi'
      ? t(': no price on the website, so HiFi Planner has no price to send.', ': ingen pris på hjemmesiden, så HiFi Planner har ingen pris at sende.')
      : t(': no price on the website. BC will price it; check the line in BC.', ': ingen pris på hjemmesiden. BC prissætter den; tjek linjen i BC.'))));
    const seen = {}; pr.list.forEach((r) => { if (r.sku) (seen[r.sku] = seen[r.sku] || []).push(r); });
    Object.keys(seen).filter((k) => seen[k].length > 1).forEach((k) => add('warn', t('Item number ', 'Varenummer ') + k + t(' is on ', ' står på ') + seen[k].length + t(' lines (different lengths or variants?). BC will show them as separate lines.', ' linjer (forskellige længder eller varianter?). BC viser dem som separate linjer.')));
    pr.list.filter((r) => r.sys).forEach((r) => add('info', r.name + t(': a system (bundle). BC must know item ', ': et system (pakke). BC skal kende vare ') + r.sku + t(' as one item.', ' som én vare.')));
    pr.list.filter((r) => r.cableM).forEach((r) => add('info', r.name + t(': sold by the metre; the quantity is metres.', ': sælges i meter; antallet er meter.')));
    // what is on the canvas but never becomes a BC line
    const its = d.items;
    const gen = its.filter((i) => i.kind === 'product' && (cat().get(i.pid) || {}).generic).length;
    const hid = its.filter((i) => i.kind === 'product' && i.hid).length, np = its.filter((i) => i.kind === 'product' && i.np && !i.hid).length;
    const sym = its.filter((i) => i.kind === 'mark' && i.k && i.k[0] === '@').length;
    if (gen) add('info', gen + t(' generic device(s) (the customer\'s own, or not for sale) are not sent.', ' generisk(e) enhed(er) (kundens egne, eller ikke til salg) sendes ikke.'));
    if (sym) add('info', sym + t(' placeholder symbol(s) from CI mode are not sent.', ' pladsholder-symbol(er) fra CI-tilstand sendes ikke.'));
    if (hid) add('info', hid + t(' hidden product(s) are not sent.', ' skjult(e) produkt(er) sendes ikke.'));
    if (np) add('info', np + t(' product(s) left out of the price list are not sent.', ' produkt(er), der er udeladt af prislisten, sendes ikke.'));
    if (!opts.customer) add('info', t('No customer number: in the pilot the customer is found or created in BC.', 'Intet kundenummer: i piloten findes eller oprettes kunden i BC.'));
    return out;
  }

  /* ---------- adapters ---------- */
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const mock = {
    name: 'mock',
    async send(p, prevNo) {
      await sleep(500); // feels like a round trip
      const db = LS.get('bcMock', { next: 1, quotes: {} });
      const no = prevNo && db.quotes[prevNo] ? prevNo : 'TEST-' + String(db.next++).padStart(5, '0');
      db.quotes[no] = { at: Date.now(), payload: p };
      LS.set('bcMock', db);
      return { no, updated: no === prevNo };
    },
  };
  /* The live one, for when IT grants access: a small backend (EU) holds the BC key, calls BC's API with its app registration and
     returns the quote number. The browser never sees a BC credential. Not in use until HP.config.bc.backend is set.
       POST  <backend>/quotes        → create   { no }
       PUT   <backend>/quotes/<no>   → update   { no } */
  const backend = (base) => ({
    name: 'backend',
    async send(p, prevNo) {
      const res = await fetch(base.replace(/\/$/, '') + '/quotes' + (prevNo ? '/' + encodeURIComponent(prevNo) : ''), {
        method: prevNo ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify(p) });
      if (!res.ok) throw new Error('BC ' + res.status);
      const j = await res.json(); return { no: j.no, updated: !!prevNo };
    },
  });
  const cfg = (HP.config && HP.config.bc) || {};
  const adapter = cfg.backend ? backend(cfg.backend) : mock;

  // a fingerprint of the lines, so the window can say "changed since it was sent"
  const sig = (p) => JSON.stringify([p.quote.discountAmount || 0, p.lines.map((l) => [l.lineObjectNumber, l.quantity, l.unitPrice || 0, l.discountPercent || 0])]);

  // the quote this proposal was sent as — only if it is this very project (a copy saved under a new name starts afresh, so it never
  // overwrites the original's quote), and only from the same adapter (a test number is not a BC number)
  const sentOf = (d) => (d.bc && (d.bc.prj || null) === (d.prj || null) && d.bc.adapter === adapter.name ? d.bc : null);

  /* ---------- the window ---------- */
  function open() {
    const pane = h('.bc-pane'), state = { prices: LS.get('bcPrices', 'bc'), customer: '' };
    let close = () => {};
    const sendBtn = h('button.btn.primary', { onclick: () => send() }, icon('send', 14), h('span'));
    const copyBtn = h('button.btn', { onclick: () => HP.copyText(JSON.stringify(payload(state), null, 2), t('JSON copied', 'JSON kopieret')) }, icon('copy', 14), t('Copy JSON', 'Kopiér JSON'));
    const seg = (key, opts) => h('.langseg.bc-seg', { role: 'radiogroup' }, opts.map(([v, label, tip]) => h('button' + (state[key] === v ? '.on' : ''), { type: 'button', role: 'radio', title: tip, 'aria-checked': String(state[key] === v),
      onclick: () => { state[key] = v; if (key === 'prices') LS.set('bcPrices', v); draw(); } }, label)));
    const custIn = h('input.bc-cust', { placeholder: t('e.g. 10000 (optional)', 'fx 10000 (valgfrit)'), inputMode: 'numeric', oninput: () => { state.customer = custIn.value.trim(); draw(true); } });
    const draw = (keepFocus) => {
      const p = payload(state), checks = check(state), errs = checks.filter((c) => c.level === 'error').length, d = store.doc, sent = sentOf(d);
      const changed = sent && sent.sig !== sig(p);
      const chk = h('ul.bc-checks', null, checks.length ? checks.map((c) => h('li.' + c.level, null, icon(c.level === 'error' ? 'x' : c.level === 'warn' ? 'warn' : 'help', 13), h('span', null, c.msg)))
        : h('li.ok', null, icon('check', 13), h('span', null, t('Nothing to fix: BC can take this as it is.', 'Intet at rette: BC kan tage det, som det er.'))));
      const pr = C().priceRows();
      const tbl = h('table.bc-lines', null,
        h('thead', null, h('tr', null, h('th', null, t('Item no.', 'Varenr.')), h('th', null, t('Description', 'Beskrivelse')), h('th.n', null, t('Qty', 'Antal')), h('th.n', null, t('Unit price', 'Enhedspris')), h('th.n', null, t('Disc. %', 'Rabat %')))),
        h('tbody', null, p.lines.map((l, i) => h('tr' + (l.lineObjectNumber ? '' : '.bad'), null,
          h('td.mono', null, l.lineObjectNumber || '—'), h('td', null, l.description), h('td.n', null, String(l.quantity)),
          h('td.n', null, l.unitPrice != null ? HP.money(l.unitPrice) : h('span.muted', { title: t('BC prices this line', 'BC prissætter linjen') }, 'BC')),
          h('td.n', null, l.discountPercent ? String(l.discountPercent).replace('.', ',') : ''))),
          p.quote.discountAmount ? h('tr.bc-total', null, h('td'), h('td', null, t('Total discount (header)', 'Totalrabat (hoved)')), h('td'), h('td.n', null, '−' + HP.money(p.quote.discountAmount)), h('td')) : null));
      const head = h('.bc-head', null,
        h('label', null, h('span', null, t('Salesperson', 'Sælgerkode')), h('b.mono', null, p.quote.salesperson || '—')),
        h('label', null, h('span', null, t('External doc. no.', 'Eksternt bilagsnr.')), h('b.mono', { title: p.quote.externalDocumentNumber }, p.quote.externalDocumentNumber)),
        h('label', null, h('span', null, t('Customer no.', 'Kundenr.')), custIn),
        h('label', null, h('span', null, t('Prices', 'Priser')), seg('prices', [['bc', t('BC decides', 'BC bestemmer'), t('BC prices every line from its own price lists; only hand-set prices are sent', 'BC prissætter hver linje fra sine egne prislister; kun håndsatte priser sendes med')], ['hifi', t('HiFi prices', 'HiFi-priser'), t('Every line carries HiFi Planner\'s price', 'Hver linje får HiFi Planners pris')]])));
      const status = sent ? h('p.bc-status' + (changed ? '.changed' : ''), null, icon(changed ? 'warn' : 'check', 13),
        t('Sent as ', 'Sendt som ') + sent.no + ' · ' + new Date(sent.at).toLocaleString(HP.locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) +
        (changed ? t(' · changed since: Send updates the same quote.', ' · ændret siden: Send opdaterer samme tilbud.') : '')) : null;
      const json = h('details.bc-json', null, h('summary', null, t('Show what BC receives (JSON)', 'Vis hvad BC modtager (JSON)')), h('pre', null, JSON.stringify(p, null, 2)));
      const total = h('p.bc-sum', null, p.lines.length + t(' lines · total ', ' linjer · total ') + HP.money(pr.total) + (state.prices === 'bc' ? t(' in HiFi Planner (BC may differ)', ' i HiFi Planner (BC kan afvige)') : ''));
      pane.replaceChildren(
        h('p.bc-mode', null, icon('help', 14), h('span', null, adapter.name === 'mock'
          ? t('Test mode: nothing is sent to Business Central yet. This is exactly what BC would receive.', 'Testtilstand: intet sendes til Business Central endnu. Sådan ser tilbuddet ud for BC.')
          : t('Connected to Business Central.', 'Forbundet til Business Central.'))),
        head, chk, tbl, total, status, json);
      sendBtn.disabled = !!errs;
      sendBtn.lastChild.textContent = (sent ? t('Update in BC', 'Opdatér i BC') : t('Send to BC', 'Send til BC')) + (adapter.name === 'mock' ? t(' (test)', ' (test)') : '');
      sendBtn.title = errs ? t('Fix the errors first', 'Ret fejlene først') : '';
      if (keepFocus) custIn.focus();
    };
    const send = async () => {
      const p = payload(state); if (check(state).some((c) => c.level === 'error')) return;
      sendBtn.disabled = true; sendBtn.lastChild.textContent = t('Sending…', 'Sender…');
      try {
        const prev = (sentOf(store.doc) || {}).no;
        const r = await adapter.send(p, prev);
        store.doc.bc = { no: r.no, at: Date.now(), adapter: adapter.name, sig: sig(p), prj: store.doc.prj || null }; store.commit();
        HP.toast((r.updated ? t('Updated ', 'Opdateret ') : t('Created ', 'Oprettet ')) + r.no + (adapter.name === 'mock' ? t(' (test, not in BC)', ' (test, ikke i BC)') : t(' in BC', ' i BC')), { kind: 'ok' });
        if (HP.stat) HP.stat('BC-tilbud sendt', { adapter: adapter.name, linjer: p.lines.length });
      } catch (e) { HP.toast(t('BC did not answer: ', 'BC svarede ikke: ') + e.message, { kind: 'err' }); }
      draw();
    };
    draw();
    close = HP.modal({ title: t('BC quote', 'BC-tilbud') + (adapter.name === 'mock' ? ' (test)' : ''), size: 'lg', body: pane,
      foot: [copyBtn, h('.spacer'), h('button.btn', { onclick: () => close() }, t('Close', 'Luk')), sendBtn] });
  }

  HP.bc = { payload, check, open, sig, sentOf, adapters: { mock, backend }, adapter };
})();
