/* HiFi Planner catalogue build (stage 2, first slice): a normalized catalogue generated from the website mirror.
   No dependencies, Node 18+. Reads mirror/ and data/products.js, writes build/ only. Nothing in the app uses build/ yet.

   node tools/catalog-build.js [app dir]        (app dir = the folder with mirror/, data/ and tools/; default: this tool's parent)

   In:   mirror/listing.jsonl, mirror/pages/*.json   the website, as mirrored (never changed)
         tools/taxonomy.js                          the rules: what each website type is for HiFi Planner, corrections
         data/products.js                           today's catalogue, only for the comparison report
         data/own.js                                HiFi Planner's own layer (tools/own-split.js), if it exists
   Out:  build/catalog.json   categories (the website's tree + ours), products, bundles as parts lists
         build/products.js    own layer + website, in the app's current format (stage 3; not used by the app yet)
         build/next.js        the same products with the new structure (website category, kind, scope, facts), the website
                              products HiFi Planner does not have yet, and the category tree; loaded by the test page next.html
         build/report.md      what the new structure would change compared with today's catalogue, and the round-trip check */
const fs = require('fs'), path = require('path');
global.window = global.window || {};
require('../js/ports.js'); require('../js/site.js');
const S = window.HP.site;
const { KIND_SCOPE, CATEGORIES, TYPES, SECTION_ORDER, EN } = require('./taxonomy.js');
const SM = require('./site-match.js');
const CE = require('./cable-ends.js');
const OVERRIDES = (() => { try { return require('./overrides.js'); } catch (e) { return {}; } })();

const APP = process.argv[2] || path.join(__dirname, '..');
const M = path.join(APP, 'mirror'), OUT = path.join(APP, 'build');
const TODAY = new Date().toISOString().slice(0, 10);
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const safe = (sku) => String(sku).toUpperCase().replace(/[^A-Z0-9._-]/g, '_');
const U = (s) => String(s || '').toUpperCase();
const uuid = (u) => { const m = /image\/([0-9a-f-]{36})/.exec(u || ''); return m ? 'hk:' + m[1] : ''; };
const AXIS = { colorOptions: 'colour', sizeSelector: 'size', meterQuantitySelector: 'metre', dropDown: 'option', none: null };
const isOutlet = (p) => !!(p.outletOnly || p.isOutletItem || (p.variants || []).length && p.variants.every((v) => (v.ribbons || []).some((r) => r.ribbonType === 'outlet')));

/* ---------- read ---------- */
const listing = fs.readFileSync(path.join(M, 'listing.jsonl'), 'utf8').split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l));
const index = readJson(path.join(M, 'index.json'), { products: {} }).products;
// has the app switched to the generated catalogue? (index.html loads build/app-products.js). Then data/own.js is the master and
// data/products.js is no longer used; before, data/products.js is the master and data/own.js follows it.
const SWITCHED = (() => { try { return fs.readFileSync(path.join(APP, 'index.html'), 'utf8').includes('build/app-products.js'); } catch (e) { return false; } })();
const prevBuild = (() => { try { global.window.HP_DATA = {}; new Function('window', fs.readFileSync(path.join(APP, 'build', 'app-products.js'), 'utf8'))(global.window); return global.window.HP_DATA.products || null; } catch (e) { return null; } })();
const catalogue = (() => { global.window.HP_DATA = {}; new Function('window', fs.readFileSync(path.join(APP, 'data', 'products.js'), 'utf8'))(global.window); return global.window.HP_DATA.products || []; })();

/* ---------- categories: the website's tree from the breadcrumbs, plus ours ---------- */
const cats = new Map(); // id (URL path) -> { id, title, parent, website: true|false }
const addCat = (c) => { if (!cats.has(c.id)) cats.set(c.id, Object.assign({ products: 0, bundles: 0 }, c)); return cats.get(c.id); };
const pages = new Map();
for (const p of listing) {
  const sku = U(p.skuCode), d = readJson(path.join(M, 'pages', safe(sku) + '.json'), null);
  if (!d || !d.product) continue;
  pages.set(sku, d);
  let parent = null;
  for (const b of d.breadcrumb || []) { addCat({ id: b.url, title: b.title, key: b.key || '', parent, website: true }); parent = b.url; }
}
for (const c of CATEGORIES) addCat(Object.assign({ website: false }, c));

/* ---------- products ---------- */
const R = { unknownTypes: {}, noPage: [], corrected: {}, products: 0, bundles: 0, outlet: 0, overrides: [], single: [] };
const products = [], bundles = [];
// a bundle part's name as a seller says it: brand and model ("Clic Vinylhole", not "Clic Clic Vinylhole Møbeltilbehør")
const partLabel = (x) => { const b = String(x.brand || '').trim(), m = String(x.modelName || '').trim(); return !m ? String(x.name || '').trim() : !b || m.toLowerCase().startsWith(b.toLowerCase()) ? m : b + ' ' + m; };
const flatSpecs = (groups) => { const o = {}; for (const g of groups || []) for (const c of g.content || []) { if (!c.term) continue; const v = String(c.value == null ? '' : c.value).trim(); if (v && !/^0([,.]0+)?$/.test(v) && !/^0 x 0 x 0/.test(v) && !(c.term in o)) o[c.term] = v; } return o; };
for (const p of listing) {
  if (isOutlet(p)) { R.outlet++; continue; }
  const sku = U(p.skuCode), d = pages.get(sku), pr = (d && d.product) || {};
  const key = pr.modelTypeKey || '', rule = TYPES[key];
  const ov = OVERRIDES[sku] || null; // tools/overrides.js: corrections of website facts
  if (ov) R.overrides.push(p.brandName + ' ' + p.modelName + ' [' + sku + ']: ' + (ov.note || JSON.stringify(ov)));
  if (!d) R.noPage.push(p.brandName + ' ' + p.modelName + ' [' + sku + ']');
  if (key && !rule) R.unknownTypes[key] = (R.unknownTypes[key] || 0) + 1;
  const webCat = d && d.breadcrumb.length ? d.breadcrumb[d.breadcrumb.length - 1].url : '';
  const cat = (ov && ov.cat) || (rule && rule.cat) || webCat;
  if (rule && rule.cat && rule.cat !== webCat) R.corrected[key] = { from: webCat, to: rule.cat, n: (R.corrected[key] || { n: 0 }).n + 1 };
  // the website's isBundle flag beats the type: a package type sold as one item is a product of the type's `single` kind (2026-12-04)
  let kind = ov && ov.kind ? ov.kind : p.isBundle ? 'bundle' : rule ? rule.kind : 'other';
  if (kind === 'bundle' && !p.isBundle && !(ov && ov.kind)) { kind = (rule && rule.single) || 'other'; R.single.push(p.brandName + ' ' + p.modelName + ' [' + sku + '] → ' + kind); }
  const base = { sku, brand: p.brandName, model: p.modelName, type: { key, da: p.modelType || '' }, cat, url: p.url };
  if (cats.has(cat)) cats.get(cat)[kind === 'bundle' ? 'bundles' : 'products']++;
  if (kind === 'bundle') {
    R.bundles++;
    const b = pr.bundle || {};
    bundles.push(Object.assign(base, { price: (b.priceDetails || {}).price || 0, was: (b.priceDetails || {}).priceBefore || 0, img: uuid(((b.images || [])[0] || {}).url),
      parts: (b.bundleProducts || []).map((x) => ({ sku: U(x.parentProductCode), name: x.name, label: partLabel(x), qty: Math.max(1, ...(x.bundleVariants || []).map((v) => +v.quantity || 1)), variants: (x.bundleVariants || []).map((v) => U(v.productCode)) })) }));
    continue;
  }
  R.products++;
  const specs = flatSpecs(pr.techSpecs), facets = Object.assign({}, rule ? rule.facets : {});
  const axis = AXIS[p.variantNavigationType] !== undefined ? AXIS[p.variantNavigationType] : null;
  if (axis) facets.axis = axis;
  if (axis === 'metre') facets.perMetre = true;
  const w = S.wireless(specs); if (w) { facets.bt = w.bt; facets.wifi = w.wifi; }
  const pageVars = new Map((pr.variants || []).map((v) => [U(v.productCode), v]));
  const variants = (p.variants || []).filter((v) => !(v.ribbons || []).some((r) => r.ribbonType === 'outlet')).map((v) => {
    const pv = pageVars.get(U(v.sku)) || {}, pd = v.priceDetails || {};
    const o = { sku: U(v.sku), label: v.label || v.color || '', price: pd.price || 0 };
    if (pd.priceBefore > pd.price) o.was = pd.priceBefore;
    if (v.colorKey) o.colorKey = v.colorKey; if (v.colorCode) o.hex = v.colorCode;
    const ean = pv.ean || pv.eanCode || pv.gtin || v.ean; if (ean) o.ean = String(ean); if (v.url) o.url = v.url; const im = uuid(v.image); if (im) o.img = im;
    if (pv.inventoryStatus && pv.inventoryStatus.inventoryStatusType) o.stock = pv.inventoryStatus.inventoryStatusType;
    const vs = flatSpecs(pv.techSpecs); delete vs.Farve; delete vs['Model / Variant']; if (Object.keys(vs).length) o.specs = vs;
    return o;
  });
  const rel = {}; for (const [k, f] of [['acc', 'recommendedAccessories'], ['alt', 'recommendedAlternatives'], ['rec', 'recommendedProducts']]) { const l = ((pr[f] || {}).productCodes || []).map(U); if (l.length) rel[k] = l; }
  if (ov && ov.facets) Object.assign(facets, ov.facets);
  products.push(Object.assign(base, { kind, scope: (ov && ov.scope) || (rule && rule.scope) || KIND_SCOPE[kind] || 'skip', facets, variants, specs, rel, read: (index[sku] || {}).page || '' }));
}

/* ---------- category tree with counts (rolled up) ---------- */
const kids = (id) => [...cats.values()].filter((c) => c.parent === id);
const total = (c) => { const k = kids(c.id); c.all = c.products + k.reduce((a, x) => a + total(x), 0); return c.all; };
const roots = [...cats.values()].filter((c) => !c.parent || !cats.has(c.parent));
roots.forEach(total);

/* ---------- compare with today's catalogue ---------- */
const parentOf = new Map(); // any website SKU (product or variant) -> product SKU
products.forEach((p) => { parentOf.set(p.sku, p.sku); p.variants.forEach((v) => parentOf.set(v.sku, p.sku)); });
const bySku = new Map(products.map((p) => [p.sku, p]));
const ours = catalogue.map((c) => {
  const hit = [c.site, c.sku, ...(c.vars || []).map((v) => v.sku)].map(U).filter(Boolean).map((s) => parentOf.get(s)).find(Boolean);
  return { c, w: hit ? bySku.get(hit) : null };
});
const catTitle = (id) => { const c = cats.get(id); if (!c) return id || '(no category)'; const p = c.parent && cats.get(c.parent); return (p ? p.title + ' > ' : '') + c.title; };

/* ---------- write ---------- */
fs.mkdirSync(OUT, { recursive: true });
const catalog = {
  built: TODAY, source: 'mirror/ (hifiklubben.dk) + tools/taxonomy.js',
  categories: [...cats.values()].map((c) => ({ id: c.id, title: c.title, en: c.en, parent: c.parent || null, website: c.website, products: c.products, all: c.all, bundles: c.bundles })),
  products, bundles,
};
fs.writeFileSync(path.join(OUT, 'catalog.json'), JSON.stringify(catalog, null, 1) + '\n');

const L = [], P = (...x) => L.push(...x);
P('# Catalogue build report ' + TODAY, '',
  'Generated by `tools/catalog-build.js` from the website mirror and `tools/taxonomy.js`. Nothing in the app uses this yet; it shows what the new structure would do.', '',
  '## Summary', '',
  '- Website: **' + R.products + '** products, ' + R.bundles + ' bundles (now parts lists), ' + R.outlet + ' outlet units left out' + (R.noPage.length ? ', ' + R.noPage.length + ' products without a mirrored page yet' : ''),
  '- Scope: ' + ['diagram', 'pricelist', 'skip'].map((s) => s + ' **' + products.filter((p) => p.scope === s).length + '**').join(' · ') + ' (diagram = drawn and wired, pricelist = on proposals without ports)',
  '- Today\'s catalogue: ' + catalogue.length + ' products, of which **' + ours.filter((o) => o.w).length + '** match a website product and ' + ours.filter((o) => !o.w).length + ' do not (stand-ins, discontinued, own entries)',
  '- Website products HiFi Planner does not have: ' + ['diagram', 'pricelist'].map((s) => s + ' **' + products.filter((p) => p.scope === s && !ours.some((o) => o.w === p)).length + '**').join(' · '), '');
if (Object.keys(R.unknownTypes).length) P('**Type keys without a rule in tools/taxonomy.js:** ' + Object.entries(R.unknownTypes).map(([k, n]) => k + ' (' + n + ')').join(', '), '');

P('## Category tree', '', 'Website categories as they are, plus HiFi Planner\'s own (marked ★). Counts: products (bundles in brackets) · of these in today\'s catalogue.', '');
const inOurs = new Set(ours.filter((o) => o.w).map((o) => o.w.sku));
const countOurs = (id) => products.filter((p) => p.cat === id && inOurs.has(p.sku)).length + kids(id).reduce((a, k) => a + countOurs(k.id), 0);
const walk = (c, d) => { P('  '.repeat(d) + '- ' + (c.website ? '' : '★ ') + c.title + ' — ' + c.all + (c.bundles ? ' (' + c.bundles + ' bundles)' : '') + ' · ' + countOurs(c.id) + ' in catalogue'); kids(c.id).sort((a, b) => b.all - a.all).forEach((k) => walk(k, d + 1)); };
roots.sort((a, b) => b.all - a.all).forEach((c) => walk(c, 0));

if (R.overrides.length) P('## Corrections of website facts (tools/overrides.js)', '', ...R.overrides.map((x) => '- ' + x), '');
if (R.single.length) P('## Package types sold as one item', '', 'The website files these under a package type but sells each as one item (isBundle false), so they are products here, of the type\'s `single` kind (tools/taxonomy.js). `other` means the type has no `single` kind yet and the product is left out.', '', ...R.single.map((x) => '- ' + x), '');
P('', '## Corrections applied (tools/taxonomy.js)', '', '| Type key | Products | Website category | Moved to |', '|---|---:|---|---|',
  ...Object.entries(R.corrected).map(([k, v]) => '| ' + k + ' | ' + v.n + ' | ' + catTitle(v.from) + ' | ' + catTitle(v.to) + ' |'));

P('', '## Today\'s categories → new categories', '', 'Where the products of each of today\'s categories end up. More than one target means today\'s category is split.', '',
  '| Today | Products | New category (count) |', '|---|---:|---|');
const byOld = {};
ours.filter((o) => o.w).forEach(({ c, w }) => { const k = (c.cats || []).join(' + ') || '(none)'; const o = byOld[k] || (byOld[k] = { n: 0, to: {} }); o.n++; const t = catTitle(w.cat); o.to[t] = (o.to[t] || 0) + 1; });
Object.entries(byOld).sort((a, b) => b[1].n - a[1].n).forEach(([k, o]) => P('| ' + k + ' | ' + o.n + ' | ' + Object.entries(o.to).sort((a, b) => b[1] - a[1]).map(([t, n]) => t + ' (' + n + ')').join(', ') + ' |'));

// facts the website states that today's catalogue has differently
const diff = { bt: [], wifi: [], perMetre: [], scope: [] };
const perMetreToday = (c) => (c.cable || []).includes('speaker') && /(^|[^0-9.,])1 ?m$|slip/i.test(c.name.trim());
ours.filter((o) => o.w).forEach(({ c, w }) => {
  const n = c.brand + ' ' + c.name;
  if (w.facets.bt !== undefined && !!c.bt !== w.facets.bt) diff.bt.push(n + ': today ' + (c.bt ? 'yes' : 'no') + ', website ' + (w.facets.bt ? 'yes' : 'no'));
  if (w.facets.wifi !== undefined && !!c.wifi !== w.facets.wifi) diff.wifi.push(n + ': today ' + (c.wifi ? 'yes' : 'no') + ', website ' + (w.facets.wifi ? 'yes' : 'no'));
  if (w.kind === 'cable' && perMetreToday(c) !== !!w.facets.perMetre) diff.perMetre.push(n + ': today ' + (perMetreToday(c) ? 'per metre' : 'fixed length') + ', website ' + (w.facets.perMetre ? 'per metre' : 'fixed length'));
  if (w.scope === 'skip') diff.scope.push(n + ' (' + w.type.da + ')');
});
const list = (title, note, l) => { P('', '### ' + title + ' (' + l.length + ')', '', note, ''); l.slice(0, 60).forEach((x) => P('- ' + x)); if (l.length > 60) P('- … ' + (l.length - 60) + ' more'); };
P('', '## Differences in facts');
list('Bluetooth', 'Today\'s catalogue vs the website\'s specs. The sync never switches Bluetooth off, so "today yes, website no" is expected for some.', diff.bt);
list('WiFi', 'As above.', diff.wifi);
list('Sold per metre', 'Today this is guessed from the cable name; the website says it with its variant kind.', diff.perMetre);
list('In the catalogue but "skip" in the new scope', 'Check whether these should be kept.', diff.scope);

P('', '## Not on the website (' + ours.filter((o) => !o.w).length + ')', '', 'Today\'s products with no website match: kept as HiFi Planner\'s own products in the new structure.', '');
const nm = {}; ours.filter((o) => !o.w).forEach(({ c }) => { const k = c.gone ? 'discontinued (gone)' : (c.cats || []).includes('Stand-in Products') ? 'stand-in products' : c.sku ? 'has a SKU the website does not list' : 'no SKU'; (nm[k] = nm[k] || []).push(c.brand + ' ' + c.name); });
Object.entries(nm).forEach(([k, l]) => P('- **' + k + '** (' + l.length + '): ' + l.slice(0, 25).join(', ') + (l.length > 25 ? ', …' : '')));

P('', '## New to HiFi Planner, by category', '', 'Website products in scope that today\'s catalogue does not have.', '', '| Category | Diagram | Price list | Examples |', '|---|---:|---:|---|');
const nw = {}; products.filter((p) => p.scope !== 'skip' && !inOurs.has(p.sku)).forEach((p) => { const k = catTitle(p.cat); const o = nw[k] || (nw[k] = { d: 0, p: 0, ex: [] }); o[p.scope === 'diagram' ? 'd' : 'p']++; if (o.ex.length < 3) o.ex.push(p.brand + ' ' + p.model); });
Object.entries(nw).sort((a, b) => b[1].d + b[1].p - a[1].d - a[1].p).forEach(([k, o]) => P('| ' + k + ' | ' + o.d + ' | ' + o.p + ' | ' + o.ex.join(', ') + ' |'));
if (R.noPage.length) list('Products without a mirrored page yet', 'Read by the next mirror runs.', R.noPage);
/* ---------- stage 3: own layer + website = the app's catalogue ---------- */
const ownFile = path.join(APP, 'data', 'own.js');
if (fs.existsSync(ownFile)) {
  global.window.HP_DATA = {}; new Function('window', fs.readFileSync(ownFile, 'utf8'))(global.window);
  const own = global.window.HP_DATA.own || [];
  const match = SM.matcher(SM.sellable(listing));
  const facetsBySku = new Map(products.map((p) => [p.sku, p.facets]));
  const hk = (u) => S.hk(u);
  const RT = { lost: [], frozen: 0, held: [], ends: {}, endsGuess: [], plugs: {}, plugsGuess: [] };
  const wBySku = new Map(products.map((w) => [w.sku, w]));
  // a cable's two ends: chosen by hand (data/own.js) or worked out (tools/cable-ends.js), marked endsAuto
  const setEnds = (p, handEnds, name, w, set, o) => {
    if (handEnds && handEnds.length === 2) { p.ends = handEnds; RT.ends.hand = (RT.ends.hand || 0) + 1; }
    else {
      const r = CE.deriveEnds({ name, model: w && w.model, typeKey: w && w.type.key, stik: w && w.specs && w.specs.Stik, set });
      p.ends = r.ends; p.endsAuto = 1; RT.ends[r.how] = (RT.ends[r.how] || 0) + 1;
      if (r.how === 'guess') RT.endsGuess.push((p.brand || '') + ' ' + p.name + ': ' + r.ends.join(' ↔ '));
    }
    // male/female and mono/stereo at each end: set by hand in the Editor (eg/ech in data/own.js) or worked out (plugsAuto)
    if (o && Array.isArray(o.eg) && Array.isArray(o.ech)) { p.eg = o.eg; p.ech = o.ech; RT.plugs.hand = (RT.plugs.hand || 0) + 1; return; }
    const r = CE.derivePlugs({ name, model: w && w.model, typeKey: w && w.type.key, ends: p.ends });
    if (!r) return;
    p.eg = r.eg; p.ech = r.ech; p.plugsAuto = 1; RT.plugs[r.how] = (RT.plugs[r.how] || 0) + 1;
    if (r.how === 'guess') RT.plugsGuess.push('- ' + (p.brand || '') + ' ' + p.name + ' (' + (p.sku || p.id) + '): ' + p.ends.map((c, i) => window.HP.ports.plugText({ conn: c, g: r.eg[i], ch: r.ech[i] })).join(' ↔ ') + ' — website type: ' + ((w && w.type && w.type.da) || 'none'));
  };
  // the previous catalogue, for the sync's plausibility check (today's data/products.js until the switch, then the previous build)
  const prevById = new Map((SWITCHED && prevBuild ? prevBuild : catalogue).map((c) => [c.id, c]));
  const skuCount = {}; own.forEach((o) => { if (o.sku) skuCount[U(o.sku)] = (skuCount[U(o.sku)] || 0) + 1; });
  // a cable card for one length the website no longer sells (e.g. Rocket 44 Single-Wire 1.5 m, AQROCKET44SC1,5AA) while the cable is
  // still sold in other lengths (AQROCKET44SC2,0AA …): it follows the cable instead of being discontinued. Found by the variant SKU
  // with its length taken out (AQROCKET44SC#AA), which must point at exactly one website product.
  const fam = (sku) => U(sku).replace(/\d+,\d+/, '#');
  const famSite = new Map();
  products.forEach((w) => (w.variants || []).forEach((v) => { if (!/\d+,\d+/.test(v.sku || '')) return; const k = fam(v.sku); famSite.set(k, famSite.has(k) && famSite.get(k) !== w.sku ? null : w.sku); }));
  const stripLen = (s) => String(s || '').replace(/[\s,-]*\d+(?:[.,]\d+)?\s?m$/i, '').trim();
  RT.lenGone = [];
  // Discontinued: a product is gone when the website no longer sells it new. An outlet unit (a demo/exhibition piece at a reduced
  // price, "Kun Outlet") does not count as selling it: outlet units are never matched (SM.sellable), so a product whose website
  // product is only an outlet unit is gone too (goneWhy 'outlet'). It clears itself when the website sells it new again.
  const outletSku = new Set();
  listing.forEach((r) => { const s = r.brandName ? SM.fromApi(r) : r; if (s.outlet) { if (s.sku) outletSku.add(U(s.sku)); (s.variants || []).forEach((v) => v.sku && outletSku.add(U(v.sku))); } else (s.variants || []).forEach((v) => v.outlet && v.sku && outletSku.add(U(v.sku))); });
  const sellsNew = (sku) => !!(sku && match.byLink({ site: sku }));
  RT.outletGone = []; RT.siteGone = []; RT.frozenBack = []; RT.skuFilled = []; RT.noSku = [];
  const markGone = (p, o, key) => {
    const prev = prevById.get(o.id) || {};
    p.gone = prev.gone || p.gone || TODAY; // the date it was first seen gone, kept from build to build
    if (key && outletSku.has(U(key))) { p.goneWhy = 'outlet'; RT.outletGone.push(o.brand + ' ' + o.name + ' [' + key + ']'); }
    else RT.siteGone.push(o.brand + ' ' + o.name + ' [' + (key || '-') + ']');
  };
  const generated = own.map((o) => {
    const p = {};
    for (const k of ['id', 'brand', 'name', 'sku']) if (o[k] !== undefined) p[k] = o[k];
    let m = o.link ? match.byLink(o.link) : null;
    if (!m && o.cable && o.sku && /\d+,\d+/.test(o.sku)) {
      const site = famSite.get(fam(o.sku)), m2 = site && match.byLink({ site });
      if (m2) { m = m2; p.name = stripLen(o.name) || o.name; p.lenGone = (/(\d+,\d+)/.exec(o.sku)[1].replace(/,0$/, '')) + ' m'; RT.lenGone.push(o.brand + ' ' + o.name + ' [' + o.sku + '] → ' + site); }
    }
    if (o.link && !m) RT.lost.push(o.brand + ' ' + o.name + ' [' + o.link.site + ']');
    if (m) {
      const w = SM.webFacts(m, { single: !!(o.link && o.link.single), cable: !!o.cable, hk });
      if (w.vars) p.vars = w.vars; if (w.url) p.url = w.url; p.site = w.site;
      if (w.sku) p.sku = w.sku; // one sellable item: the till's SKU (the variant's), the website product number stays in site
      p.live = 1; // price, discount and variants come from the website every build (the Editor and Publish never set them)
      // An implausible price is held for a human to check, but only ever upwards: HiFi Planner never shows a price below the
      // website's. A price that rose (a campaign ended) is always taken at once; a price that fell a lot (often a wrong match)
      // keeps the old, higher price without any discount until it is checked. A too-high price costs nothing at the till; a
      // too-low one is a promise to the customer.
      const prev = prevById.get(o.id) || {};
      const why = o.sku && skuCount[U(o.sku)] > 1 && SM.norm(m.s.brand + m.s.model) !== SM.norm(o.brand + o.name) ? 'SKU is used by several catalogue products'
        : prev.price > 0 && w.price < prev.price * 0.65 ? 'large drop (over -35%)' : '';
      const hold = why && prev.price > w.price;
      if (hold) { p.price = prev.price; RT.held.push(o.brand + ' ' + o.name + ': ' + prev.price + ' kept (no discount shown), website ' + w.price + ' (' + why + ')'); }
      else { p.price = w.price; if (w.was) p.was = w.was; }
    } else if (o.frozen) {
      Object.assign(p, o.frozen); RT.frozen++;
      // a frozen product (not linked to the website) with a SKU the website does not sell new is gone; our stand-ins and products
      // without a SKU are HiFi Planner's own and never gone. A gone one the website sells again needs linking in the Editor.
      const key = o.sku || o.frozen.site, standIn = (o.cats || []).includes('Stand-in Products');
      if (key && !standIn) {
        if (sellsNew(o.sku) || sellsNew(o.frozen.site)) RT.frozenBack.push(o.brand + ' ' + o.name + ' [' + key + ']' + (p.gone ? ' (marked gone)' : '')); // left as it is
        else markGone(p, o, outletSku.has(U(o.sku || '')) ? o.sku : key);
      }
    } else if (o.link) markGone(p, o, o.link.site); // the website product left (or only an outlet unit is left)
    for (const k of ['cats', 'img', 'in', 'out', 'vio', 'cable', 'dom', 'auto', 'review', 'manualWireless']) if (o[k] !== undefined) p[k] = o[k]; // dom: digital/analogue set by hand (a cable)
    // Bluetooth/WiFi: the website can add them, never remove them, unless set by hand (as the sync does)
    const f = m ? facetsBySku.get(U(m.s.sku)) : null;
    const bt = o.bt || (!o.manualWireless && !o.cable && f && f.bt), wifi = o.wifi || (!o.manualWireless && !o.cable && f && f.wifi);
    if (bt) p.bt = true; if (wifi) p.wifi = true;
    if (m) Object.defineProperty(p, '_web', { value: m.v.image || '', enumerable: false });
    if (o.cable) setEnds(p, o.ends, o.name, m ? wBySku.get(U(m.s.sku)) : null, o.cable, o);
    // Every product has a SKU: it is what ties HiFi Planner to HiFi Klubben's other systems (order lines, stock, Business Central).
    // A product linked to the website without one (it came from the old planner without a SKU, and was matched by name) gets the
    // website's: the variant SKU when the card is one variant (a cable length), else the product SKU. A product that still has no
    // SKU is discontinued (goneWhy 'nosku'); only our stand-ins (generic TV, amplifier…, not products for sale) have none.
    if (!p.sku && m) { p.sku = (o.link && o.link.v) || m.s.sku; RT.skuFilled.push(o.brand + ' ' + o.name + ' → ' + p.sku); }
    const standIn = (o.cats || []).some((c) => /stand-in/i.test(c) || c === '/tilbehor/pladsholdere/');
    if (!p.sku && !standIn) {
      const prev = prevById.get(o.id) || {};
      p.gone = prev.gone || p.gone || TODAY; if (!p.goneWhy) p.goneWhy = 'nosku';
      RT.noSku.push(o.brand + ' ' + o.name + ' (' + o.id + ')');
    }
    return p;
  });
  // stock pictures: one local image file used by cards of 3 or more different website products (e.g. a generic RCA plug photo on
  // speaker cables) is replaced by the website's own photo of each product. The own layer keeps its value; only the build swaps it.
  const crypto = require('crypto'), hashOf = new Map(), sitesOf = {};
  const fileHash = (rel) => { if (!/^img\//.test(rel || '')) return ''; if (!hashOf.has(rel)) { let h = ''; try { h = crypto.createHash('md5').update(fs.readFileSync(path.join(APP, rel))).digest('hex'); } catch (e) { /* missing */ } hashOf.set(rel, h); } return hashOf.get(rel); };
  generated.forEach((g) => { const h = fileHash((g.img || [])[0]); if (h && g.site) (sitesOf[h] = sitesOf[h] || new Set()).add(g.site); });
  RT.stock = [];
  generated.forEach((g) => { const h = fileHash((g.img || [])[0]), u = SM.uuidOf(g._web); if (h && sitesOf[h] && sitesOf[h].size >= 3 && u) { g.img = [S.hk(u)].concat((g.img || []).slice(1)); RT.stock.push(g.brand + ' ' + g.name); } });
  if (!SWITCHED) fs.writeFileSync(path.join(OUT, 'products.js'), '/* Written by tools/catalog-build.js from data/own.js and mirror/. Not used by the app yet. */\nwindow.HP_DATA = window.HP_DATA || {};\nwindow.HP_DATA.products = [\n' + generated.map((p) => JSON.stringify(p)).join(',\n') + '\n];\n');

  /* ---------- stage 4 test page: the new structure on top of the generated catalogue ---------- */
  const webBySku = new Map(products.map((w) => [w.sku, w]));
  const chain = (id) => { const out = []; let c = cats.get(id), guard = 0; while (c && guard++ < 6) { out.unshift(c.id); c = cats.get(c.parent); } return out; };
  const label = (id) => { const c = cats.get(id); return c ? c.title + ' ' + (EN[id] || c.en || '') : ''; };
  // today's categories → new category, learnt from the products that have both (for products the website does not list)
  const learn = {};
  own.forEach((o, i) => { const g = generated[i], w = g.site && webBySku.get(U(g.site)); if (!w || !w.cat) return; const k = (o.cats || []).join('+'); (learn[k] = learn[k] || {})[w.cat] = (learn[k][w.cat] || 0) + 1; });
  const FALLBACK = { 'A/D Converters': '/stereo/da-konverter/' }; // old categories no linked product has
  const learnt = (o) => {
    const oc = o.cats || [];
    if (oc.includes('Stand-in Products')) return '/tilbehor/pladsholdere/';
    let m = learn[oc.join('+')];
    if (!m) { m = {}; for (const [k, t] of Object.entries(learn)) if (k.split('+').some((x) => oc.includes(x))) for (const [c, n] of Object.entries(t)) m[c] = (m[c] || 0) + n; } // any of its old categories
    const best = Object.entries(m).sort((a, b) => b[1] - a[1])[0];
    return best ? best[0] : oc.map((c) => FALLBACK[c]).find(Boolean) || '';
  };
  const enrich = (p, w, catId, o) => {
    const id = (o && o.cat && cats.has(o.cat) ? o.cat : '') || (w && w.cat) || catId;
    p.lcats = p.cats; p.cats = id ? chain(id) : []; p.ct = p.cats.map(label).join(' ');
    if (w && w.cat) p.wc = w.cat; // the website's category (the Editor shows it when another is chosen)
    if (w) { p.kind = w.kind; p.scope = w.scope; p.fx = w.facets; p.ty = w.type.da; } // ty: the website's product type (Gulvhøjtaler – Aktive), the Katalog's TYPE filter else if (id === '/tilbehor/pladsholdere/') p.kind = 'standin';
    return p;
  };
  const next = generated.map((g, i) => enrich(Object.assign({}, g), g.site ? webBySku.get(U(g.site)) : null, learnt(own[i]), own[i]));
  const ignored = new Set((() => { try { global.window.HP_DATA = {}; new Function('window', fs.readFileSync(path.join(APP, 'data', 'site-ignore.js'), 'utf8'))(global.window); return global.window.HP_DATA.siteIgnore || []; } catch (e) { return []; } })().map(U));
  const linked = new Set(next.map((p) => p.site && U(p.site)).filter(Boolean));
  let added = 0;
  for (const w of products) {
    if (w.scope === 'skip' || linked.has(w.sku) || ignored.has(w.sku)) continue; // deleted in the Editor = on the ignore list
    const m = match.byLink({ site: w.sku }); if (!m) continue;
    const isCable = w.kind === 'cable' && w.facets.conn;
    const f = SM.webFacts(m, { single: false, cable: !!isCable, hk });
    const p = { id: 'w-' + w.sku.toLowerCase(), brand: w.brand, name: w.model, sku: f.sku || w.sku, price: f.price, site: w.sku, web: 1, live: 1 };
    p.cats = (S.TYPE_CABLE[w.type.da] ? ['Cable'] : S.TYPE_CATS[w.type.da]) || []; // the old categories (kept in lcats): the Editor's port suggestions use them
    if (f.was) p.was = f.was; if (f.vars) p.vars = f.vars; if (f.url) p.url = f.url;
    const im = (w.variants.find((v) => v.img) || {}).img; p.img = im ? [im] : [];
    if (isCable) { p.cable = [w.facets.conn]; setEnds(p, null, w.model, w, p.cable); } else if (w.scope === 'diagram') { p.in = []; p.out = []; p.review = true; } // diagram gear needs its ports checked: listed under Review
    if (w.facets.bt) p.bt = true; if (w.facets.wifi) p.wifi = true;
    next.push(enrich(p, w)); added++;
  }
  /* EAN alongside the SKU (2026-12-01): the website carries EAN per variant (parsed above into products[].variants[].ean). Attach it
     to each app product and each of its colour variants, keyed by SKU, so it is ready for POS / Business Central and the official
     API without another scrape. The till SKU (p.sku) is a variant SKU for a single-item product, so its EAN lands on p.ean. */
  // (after the website products added just above, so they get their EANs too)
  const eanBySku = new Map();
  products.forEach((w) => (w.variants || []).forEach((v) => { if (v.ean && v.sku) eanBySku.set(U(v.sku), v.ean); }));
  const eanOf = (sku) => sku && eanBySku.get(U(sku));
  RT.ean = 0;
  // 2026-12-07: also the lengths of a cable (lens) and, for a product without colour variants here whose website product has
  // several (DALI Menuet SE in two finishes), every EAN of those in eans, so a scanned or typed EAN finds the product
  const eansOfSite = new Map();
  products.forEach((w) => { const es = (w.variants || []).map((v) => v.ean).filter(Boolean); if (es.length) eansOfSite.set(U(w.sku), es); });
  RT.eanNone = [];
  next.forEach((p) => {
    let any = false;
    if (p.vars) p.vars.forEach((v) => { const e = eanOf(v.sku); if (e) { v.ean = e; any = true; } });
    if (p.lens) p.lens.forEach((l) => { const e = eanOf(l.sku); if (e) { l.ean = e; any = true; } });
    const site = p.site ? eansOfSite.get(U(p.site)) || [] : [];
    const e = eanOf(p.sku) || (p.vars && p.vars.length === 1 && eanOf(p.vars[0].sku)) || (!p.vars && site.length === 1 && site[0]) || (!p.vars && eanOf(p.site));
    if (e) p.ean = e;
    const have = new Set([p.ean, ...(p.vars || []).map((v) => v.ean), ...(p.lens || []).map((l) => l.ean)].filter(Boolean)), more = site.filter((x) => !have.has(x));
    if (more.length) p.eans = more; else delete p.eans;
    if (e || any || more.length) RT.ean++; else if (p.site && !p.gone) RT.eanNone.push(p.brand + ' ' + p.name + ' [' + p.sku + ']');
  });
  // cable lengths: a cable the website sells in fixed lengths gets them all (lens), so the cable picker can offer one row with a
  // length button per length. A length that has its own card in HiFi Planner (a per-length card, link.v) points at that card (id).
  const lenOf = (v) => { const t = (v.specs || {})['Kabellængde (m)'] || ((/([\d.,]+)\s*(m\b|meter)/i.exec(v.label || '') || [])[1]); const n = parseFloat(String(t || '').replace(',', '.')); return n > 0 ? n : 0; };
  const cardOfVariant = new Map(); own.forEach((o) => { if (o.link && o.link.v) cardOfVariant.set(U(o.link.site) + '|' + U(o.link.v), o.id); });
  RT.lens = 0;
  next.forEach((p) => {
    if (!p.cable || !p.site) return;
    const w = webBySku.get(U(p.site));
    if (!w || w.facets.perMetre) return;
    const lens = w.variants.map((v) => { const l = { sku: v.sku, m: lenOf(v), label: '', price: v.price }; l.label = String(l.m).replace('.', ',') + ' m'; if (v.was) l.was = v.was; if (v.url) l.url = v.url; const id = cardOfVariant.get(U(p.site) + '|' + v.sku); if (id) l.id = id; return l; })
      .filter((l) => l.m > 0 && l.price > 0).sort((a, b) => a.m - b.m);
    if (new Set(lens.map((l) => l.m)).size >= 2) { p.lens = lens; RT.lens++; }
  });
  // accessories ("Tilbehør"), from the website's own links: a product page's recommended accessories, and, where the accessory
  // belongs to that kind of product (see fits), an accessory's recommended products (the page of a product in Tilbehør, Kabler or
  // Pladespiller tilbehør).
  // Stored as acc: [app product ids], the product's own first, at most 20; the app's "Complete the proposal" offers them.
  {
    const appBy = new Map();
    next.forEach((p) => [p.site, p.sku, ...(p.vars || []).map((v) => v.sku)].filter(Boolean).forEach((k) => { const K = U(k), cur = appBy.get(K); if (!cur || (cur.web && !p.web)) appBy.set(K, p); }));
    const accSec = (w) => /^\/(tilbehor|kabler)\//.test(w.cat || '') || /^\/pladespiller\/(pickupper|pladespiller-tilbehor)/.test(w.cat || '');
    // The reverse direction only where the accessory physically belongs to the product: an accessory page's recommended products
    // also include system suggestions (the Ghostbox backbox recommends Powernode and Sonos Amp, "you will need an amplifier"),
    // which must not make a backbox an accessory of an amplifier. So: speaker accessories only onto speakers, TV accessories only
    // onto TVs, turntable accessories and styli only onto turntables, everything else (cables, remotes, mounts…) onto any device,
    // and never onto another accessory. The product page's own accessory list (forward) is taken as it is.
    const appCats = (p) => (p.cats || []).join(' ');
    const fits = (w, tg) => {
      const tc = appCats(tg);
      if (/\/(tilbehor|kabler)\/|\/pladespiller\/(pickupper|pladespiller-tilbehor)/.test(tc)) return false; // accessory → accessory
      if (/^\/tilbehor\/hojtaler-tilbehor\//.test(w.cat || '')) return /\/hojtalere\//.test(tc);
      if (/^\/tilbehor\/tv-tilbehor\//.test(w.cat || '')) return /\/tv\//.test(tc);
      if (/^\/pladespiller\//.test(w.cat || '')) return /\/pladespiller\/pladespillere\//.test(tc);
      return true;
    };
    const rev = new Map();
    let revKept = 0, revDropped = 0;
    products.forEach((w) => { if (!accSec(w)) return; const a = appBy.get(U(w.sku)); if (!a) return; ((w.rel || {}).rec || []).forEach((c) => { const tg = appBy.get(c); if (!tg || tg === a) return; if (!fits(w, tg)) { revDropped++; return; } revKept++; (rev.get(tg.id) || rev.set(tg.id, []).get(tg.id)).push(a.id); }); });
    RT.accRev = [revKept, revDropped];
    let nAcc = 0;
    next.forEach((p) => {
      const w = p.site && webBySku.get(U(p.site));
      const ids = [...((w && w.rel && w.rel.acc) || []).map((c) => appBy.get(c)).filter(Boolean).map((a) => a.id), ...(rev.get(p.id) || [])];
      const acc = [...new Set(ids)].filter((id) => { const a = next.find((x) => x.id === id); return id !== p.id && a && !a.gone; }).slice(0, 20);
      if (acc.length) { p.acc = acc; nAcc++; }
    });
    RT.acc = nAcc;
  }
  const used = {}; next.forEach((p) => p.cats.forEach((c) => (used[c] = (used[c] || 0) + 1)));
  // Generiske enheder: the app's own devices (js/generic.js) live in this category, but are not in this catalogue: always in the tree
  ['/tilbehor/', '/tilbehor/pladsholdere/'].forEach((c) => { if (cats.has(c)) used[c] = used[c] || 1; });
  const secRank = (id) => { const i = SECTION_ORDER.indexOf(chain(id)[0]); return i < 0 ? 99 : i; };
  const tree = [...cats.values()].filter((c) => used[c.id]).map((c) => ({ id: c.id, title: c.title, en: EN[c.id] || c.en || c.title, parent: c.parent && cats.has(c.parent) ? c.parent : null, n: used[c.id] }))
    .sort((a, b) => secRank(a.id) - secRank(b.id) || b.n - a.n || a.title.localeCompare(b.title, 'da'));
  // the app's catalogue: products (one per line; the Editor's Publish rewrites this file too) and the category tree
  // pricesAt: when the website's prices were read (the mirror's listing). The app hides campaign prices when it is too old, and
  // open tabs check build/stamp.json every few minutes and load a newer catalogue. It sits before the products in the file, so
  // Publish in the Editor (which rewrites only the products) keeps it.
  const pricesAt = (readJson(path.join(M, 'index.json'), {}) || {}).listingAt || '';
  fs.writeFileSync(path.join(OUT, 'app-products.js'), '/* Written by tools/catalog-build.js from data/own.js and mirror/ (and by Publish in the Editor until the next build). The app\'s catalogue. */\nwindow.HP_DATA = window.HP_DATA || {};\nwindow.HP_DATA.pricesAt = ' + JSON.stringify(pricesAt) + ';\nwindow.HP_DATA.products = [\n' + next.map((p) => JSON.stringify(p)).join(',\n') + '\n];\n');
  fs.writeFileSync(path.join(OUT, 'stamp.json'), JSON.stringify({ pricesAt, built: new Date().toISOString() }) + '\n');
  fs.writeFileSync(path.join(OUT, 'categories.js'), '/* Written by tools/catalog-build.js: the category tree (the website\'s, plus HiFi Planner\'s own from tools/taxonomy.js). */\nwindow.HP_DATA = window.HP_DATA || {};\nwindow.HP_DATA.categories = ' + JSON.stringify(tree) + ';\n');
  try { fs.unlinkSync(path.join(OUT, 'next.js')); } catch (e) { /* gone already */ }
  // systems: the website's bundles whose parts are all in the app catalogue, as parts lists of app product ids. The sidebar's
  // Systems section drops them onto the canvas, wired by P.autoWire (js/ports.js); the price list shows the bundle price.
  // 2026-12-06: a bundle with parts that are not in the app catalogue (sold only in the bundle: a TV bracket, a back box, the
  // furniture's own modules) is not left out any more. The parts we have are its parts as usual (drawn and wired); the ones we
  // do not have are listed by name in rest, and share one extra card, 'sys:<bundle SKU>', with no inputs or outputs (made by
  // js/core.js). With none of its parts in the catalogue, that card is the whole system. A part that gets a product card later
  // (listed on the website, or added by us) is drawn and wired by the next build, and leaves rest.
  {
    const appBy = new Map();
    next.forEach((p) => [p.site, p.sku, ...(p.vars || []).map((v) => v.sku), ...(p.lens || []).map((l) => l.sku)].filter(Boolean).forEach((k) => { const K = U(k), cur = appBy.get(K); if (!cur || (cur.web && !p.web)) appBy.set(K, p); }));
    const sys = [], partial = [];
    for (const b of bundles) {
      if (!(b.price > 0) || !b.parts.length) continue;
      const parts = [], rest = new Map(); // rest: name → quantity (a part the website lists twice, in two colours say, counted once)
      for (const x of b.parts) {
        const p = appBy.get(x.sku) || x.variants.map((v) => appBy.get(v)).find(Boolean);
        if (!p) { const k = x.label || x.name; rest.set(k, (rest.get(k) || 0) + x.qty); continue; }
        // one listed variant of a product sold in colours: the system comes in that colour
        // 2026-12-07: the website has its own price for every combination of a bundle's variants, and only the default
        // combination's price (each part in its first listed variant) is in the catalogue. So a part with a choice of variants
        // starts in its first listed one (v, the website's default) and is marked vs (it has a choice): the app prices the system
        // only in that combination, and gives it no price in any other (known limitation until HQ's price source; README).
        const mine = x.variants.filter((s) => (p.vars || []).some((y) => U(y.sku) === s));
        const vs = mine.length > 1;
        const v = vs ? mine[0] : x.variants.length === 1 && (p.vars || []).some((y) => U(y.sku) === x.variants[0]) ? x.variants[0] : undefined;
        const same = parts.find((q) => q.id === p.id && q.v === v);
        if (same) same.qty += x.qty; else parts.push(Object.assign({ id: p.id, qty: x.qty }, v ? { v } : {}, vs ? { vs: 1 } : {}));
      }
      const e = { sku: b.sku, brand: b.brand, model: b.model, type: b.type.da, cat: b.cat, url: b.url, price: Math.round(b.price), was: b.was > b.price ? Math.round(b.was) : 0, img: b.img, parts };
      if (rest.size) {
        e.rest = [...rest].map(([k, q]) => (q > 1 ? q + '× ' : '') + k);
        parts.push({ id: 'sys:' + b.sku, qty: 1 });
        partial.push(b.brand + ' ' + b.model + ' (' + (parts.length > 2 ? (parts.length - 1) + ' parts as cards, ' : parts.length > 1 ? '1 part as a card, ' : 'one card, ') + 'only in the system: ' + e.rest.join(', ') + ')');
      }
      sys.push(e);
    }
    sys.sort((a, b) => a.brand.localeCompare(b.brand, 'da') || a.model.localeCompare(b.model, 'da'));
    fs.writeFileSync(path.join(OUT, 'bundles.js'), '/* Written by tools/catalog-build.js: hifiklubben.dk\'s bundles (systems): parts lists of app product ids; parts sold only in the system share one card (rest). */\nwindow.HP_DATA = window.HP_DATA || {};\nwindow.HP_DATA.bundles = '
      + JSON.stringify(sys).split('},{"sku"').join('},\n{"sku"') + ';\n');
    RT.systems = { n: sys.length, partial };
  }
  // what changed since the previous build (prices and products), for the report
  if (prevBuild) {
    const before = new Map(prevBuild.map((p) => [p.id, p]));
    RT.changes = { prices: next.filter((p) => before.has(p.id) && before.get(p.id).price !== p.price).map((p) => p.brand + ' ' + p.name + ': ' + before.get(p.id).price + ' → ' + p.price),
      added: next.filter((p) => !before.has(p.id)).map((p) => p.brand + ' ' + p.name), removed: prevBuild.filter((p) => !next.some((x) => x.id === p.id)).map((p) => p.brand + ' ' + p.name) };
  }
  RT.next = { products: next.length, added, uncategorised: next.filter((p) => !p.cats.length).map((p) => p.brand + ' ' + p.name) };

  // round trip: the generated catalogue against today's data/products.js, field by field
  const today = new Map((SWITCHED ? [] : catalogue).map((c) => [c.id, c])); // after the switch data/products.js is no longer used: no round trip
  const fields = {}, ex = {}, keys = new Set();
  catalogue.forEach((c) => Object.keys(c).forEach((k) => keys.add(k))); generated.forEach((g) => Object.keys(g).forEach((k) => keys.add(k)));
  let same = 0;
  for (const g of generated) {
    const c = today.get(g.id); if (!c) continue;
    let ok = true;
    for (const k of keys) {
      const a = JSON.stringify(c[k] === undefined ? null : c[k]), b = JSON.stringify(g[k] === undefined ? null : g[k]);
      if (a === b) continue;
      ok = false; fields[k] = (fields[k] || 0) + 1;
      (ex[k] = ex[k] || []).push(c.brand + ' ' + c.name + ': today ' + a.slice(0, 90) + ' → built ' + b.slice(0, 90));
    }
    if (ok) same++;
  }
  P('', SWITCHED ? '## Own layer + website → app catalogue' : '## Round trip (stage 3): own layer + website → catalogue', '',
    ...(SWITCHED ? ['`data/own.js` is the master for what HiFi Planner adds; `build/app-products.js` is rebuilt from it and the mirror every hour.', '']
      : ['`build/products.js` is generated from `data/own.js` and the mirror, in the app\'s current format. Compared with today\'s `data/products.js`:', '',
        '- **' + same + '** of ' + catalogue.length + ' products identical in every field' + (generated.length !== catalogue.length ? ' (own layer has ' + generated.length + ')' : '')]),
    '- ' + (own.length - RT.frozen) + ' follow the website through their link, ' + RT.frozen + ' are frozen (not on the website)',
    '- Prices held by the plausibility check (as the sync does): ' + RT.held.length,
    RT.lost.length ? '- Link no longer on the website: ' + RT.lost.join(', ') : '- Every link points at a product the website lists', '');
  P('', '**App catalogue** (`build/app-products.js`' + (SWITCHED ? ', used by the app' : ', not used by the app yet') + '): ' + RT.next.products + ' products (' + RT.next.added + ' from the website that HiFi Planner does not have yet, without ports), ' + (RT.next.uncategorised.length ? RT.next.uncategorised.length + ' without a category: ' + RT.next.uncategorised.slice(0, 20).join(', ') : 'every product has a category') + '.', '');
  P('**EAN**: ' + RT.ean + ' products carry an EAN from the website (on the product, its colour variants and cable lengths, and in eans for the website\'s other variants; searchable in the app, ready for POS / the official API).' + (RT.eanNone.length ? ' ' + RT.eanNone.length + ' products sold on the website have none there: ' + RT.eanNone.slice(0, 60).join(', ') + (RT.eanNone.length > 60 ? ', …' : '') + '.' : ''));
  P('**Cable ends**: ' + Object.entries(RT.ends).map(([k, n]) => n + ' ' + ({ hand: 'set by hand', name: 'from the name', 'name+spec': 'from the name and the website\'s connector list', spec: 'from the website\'s connector list', type: 'from the cable type', set: 'from the old connector list', guess: 'guessed' }[k] || k)).join(', ') + '.', '');
  if (RT.endsGuess.length) { P('Guessed cable ends (check in the Editor: open the cable and set End A / End B):', ''); RT.endsGuess.slice(0, 60).forEach((x) => P('- ' + x)); if (RT.endsGuess.length > 60) P('- … ' + (RT.endsGuess.length - 60) + ' more'); P(''); }
  // male/female and mono/stereo: cables decided by name or type, guesses listed; device ports by rules (js/ports.js), the
  // ports the rules decide on weak grounds listed for checking. The full list goes in build/plugs.md.
  {
    const PL = window.HP.ports, weak = [], adapters = [];
    next.forEach((p) => {
      if (p.gone || p.cable) return;
      const isAd = /adapter|wireless connect|bluetooth (sender|modtager|receiver|transmitter)/i.test((p.ty || '') + ' ' + p.name);
      ['in', 'out'].forEach((side) => (p[side] || []).forEach((q) => {
        const x = PL.plug(q, side); if (!x || !x.auto) return;
        if (['other', 'control', 'minijack', 'jack'].includes(q.sig)) weak.push('- ' + p.brand + ' ' + p.name + ' (' + p.id + '): ' + side.toUpperCase() + ' ' + q.label + ' → ' + PL.plugText(x) + ' (signal "' + q.sig + '")');
        if (isAd) adapters.push('- ' + p.brand + ' ' + p.name + ' (' + p.id + '): ' + side.toUpperCase() + ' ' + q.label + ' → ' + PL.plugText(x));
      }));
    });
    const how = { hand: 'set by hand', name: 'from the name', type: 'from the website\'s cable type', guess: 'guessed (stereo, male–male)' };
    const md = ['# Plugs: male/female and mono/stereo', '', 'Written by `tools/catalog-build.js`. Rules in `js/ports.js` (`plug`, `cablePlugs`, `plugIssues`) and `tools/cable-ends.js` (`derivePlugs`). Set anything wrong by hand in the Editor: a cable\'s ends (M/F, mono/stereo) or a port\'s plug.', '',
      '## Cables', '', Object.entries(RT.plugs).map(([k, n]) => n + ' ' + (how[k] || k)).join(', ') || 'none', '',
      '### Cables that could not be decided (' + RT.plugsGuess.length + ')', '', ...(RT.plugsGuess.length ? RT.plugsGuess : ['None.']), '',
      '## Device ports', '', 'Sockets on devices are female (XLR outputs male); a port is stereo unless it carries a mono signal (sub, coaxial, digital, video, trigger, AES, mic) or its label names one channel (L, R, LFE, MONO).', '',
      '### Ports decided on weak grounds (' + weak.length + ')', '', 'Their signal does not say whether they are mono or stereo (a minijack that could be a headphone output or a trigger, a port marked "other").', '', ...(weak.length ? weak : ['None.']), '',
      '### Adapters and wireless boxes (' + adapters.length + ' ports)', '', 'These often have a fixed cable ending in plugs (male) rather than sockets. The rules cannot see that: check them.', '', ...(adapters.length ? adapters : ['None.']), ''];
    fs.writeFileSync(path.join(OUT, 'plugs.md'), md.join('\n'));
    P('**Plugs (male/female, mono/stereo)**: cables ' + (Object.entries(RT.plugs).map(([k, n]) => n + ' ' + (how[k] || k)).join(', ') || 'none') + '; ' + RT.plugsGuess.length + ' cables, ' + weak.length + ' device ports and ' + adapters.length + ' adapter ports to check, listed in `build/plugs.md`.', '');
  }
  if (RT.acc) P('**Accessories**: ' + RT.acc + ' products list accessories from the website (`acc`), offered by "Relaterede produkter".' + (RT.accRev ? ' From accessory pages\' recommended products: ' + RT.accRev[0] + ' links kept, ' + RT.accRev[1] + ' left out (the accessory does not belong to that kind of product, or both are accessories).' : ''), '');
  if (RT.systems) P('**Systems**: ' + RT.systems.n + ' of the website\'s bundles are in the sidebar\'s Systems section (`build/bundles.js`)' + (RT.systems.partial.length ? '; ' + RT.systems.partial.length + ' of them have parts that are not in the catalogue (sold only in the system), which share one card with no inputs or outputs: ' + RT.systems.partial.join('; ') : '') + '.', '');
  P('**Cable lengths**: ' + RT.lens + ' cables offer their website lengths in the cable picker.', '');
  if (RT.skuFilled.length) P('**SKU taken from the website** (' + RT.skuFilled.length + '): linked products without a SKU of their own get the website\'s. Save them in the Editor to keep it in data/own.js.', '', ...RT.skuFilled.map((x) => '- ' + x), '');
  if (RT.noSku.length) P('**No SKU: discontinued** (' + RT.noSku.length + '): every product needs a SKU (our stand-ins excepted). Give it one in the Editor, or leave it discontinued.', '', ...RT.noSku.map((x) => '- ' + x), '');
  if (RT.outletGone.length) P('**Only outlet units on the website** (' + RT.outletGone.length + '): marked discontinued (`gone`, `goneWhy: outlet`) until the website sells them new again.', '', ...RT.outletGone.map((x) => '- ' + x), '');
  if (RT.frozenBack.length) P('**Not linked, but the website sells them** (' + RT.frozenBack.length + '): left as they are (no price updates); link them to the website product in the Editor.', '', ...RT.frozenBack.map((x) => '- ' + x), '');
  if (RT.lenGone.length) P('**Length no longer sold, cable still sold** (' + RT.lenGone.length + '): the card follows the cable and offers its current lengths instead of being discontinued.', '', ...RT.lenGone.map((x) => '- ' + x), '');
  if (RT.stock && RT.stock.length) P('Stock pictures replaced by the website\'s photo (' + RT.stock.length + '): ' + RT.stock.join(', ') + '.', '');
  if (RT.changes) {
    P('Since the previous build: ' + RT.changes.prices.length + ' price changes, ' + RT.changes.added.length + ' products added, ' + RT.changes.removed.length + ' removed.', '');
    [['Price changes', RT.changes.prices], ['Added', RT.changes.added], ['Removed', RT.changes.removed]].forEach(([k, l]) => { if (l.length) { P('**' + k + '**', ''); l.slice(0, 30).forEach((x) => P('- ' + x)); if (l.length > 30) P('- … ' + (l.length - 30) + ' more'); P(''); } });
  }
  if (RT.held.length) { P('**Held prices** (a big price drop is not taken until checked: the old, higher price is shown without a discount; a price rise is always taken at once)', ''); RT.held.forEach((x) => P('- ' + x)); P(''); }
  if (Object.keys(fields).length) {
    P('| Field | Products that differ |', '|---|---:|', ...Object.entries(fields).sort((a, b) => b[1] - a[1]).map(([k, n]) => '| ' + k + ' | ' + n + ' |'), '');
    Object.entries(ex).forEach(([k, l]) => { P('**' + k + '**', ''); l.slice(0, 12).forEach((x) => P('- ' + x)); if (l.length > 12) P('- … ' + (l.length - 12) + ' more'); P(''); });
  }
}
fs.writeFileSync(path.join(OUT, 'report.md'), L.join('\n') + '\n');
console.log('build/catalog.json: ' + products.length + ' products, ' + bundles.length + ' bundles, ' + cats.size + ' categories · build/report.md written' + (Object.keys(R.unknownTypes).length ? ' · unknown types: ' + Object.keys(R.unknownTypes).join(', ') : ''));
