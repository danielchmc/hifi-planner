/* HiFi Planner – generic devices (2026-11-28)
   ----------------------------------------------------------------------------------------------------------------------------
   Devices the customer already has, or that HiFi Klubben does not sell: any TV, a game console, the customer's old amplifier…
   They are drawn and wired like any product, but they are part of the app, not of the catalogue:
     · their names are in the app's languages (HP.t), their brand line says GENERISK, and they have no SKU;
     · they are never in the price list (C.priceRows skips them) and carry no price;
     · their pictures are line drawings (below), all in one style, so they read as "a TV" rather than as a product for sale;
     · search words (kw) find them by what customers call their gear ("playstation", "apple tv", "macbook", "sonos");
     · the sidebar's Generisk tab shows them all, grouped; a search finds them too (after the real products), and a search that
       finds nothing offers them.
   Ten of them used to be "Peripherals" products in the catalogue (data/own.js, category Pladsholdere). They keep those ids
   (peripherals-…) and port keys, so older drawings, links and Shortcuts get the generic device, wires and all; the catalogue's
   own copy gives way to it while the hourly build still has one (HP.GENERIC_IDS). cat.rebuild (js/core.js) adds them. */
(function () {
  const HP = (window.HP = window.HP || {});
  const P = (sig, side, detail, o) => HP.ports.makePort(sig, side, detail, o);
  // an old port kept by its key (wires in older drawings point at it), with a clearer label
  const K = (key, label, sig, conn) => ({ key, label, sig, conn, n: (/(\d+)/.exec(label) || [0, 0])[1] * 1, detail: '' });

  /* ---------- the pictures: one line-drawing style (dark lines, light grey bodies) on a 320 × 240 canvas ---------- */
  const INK = '#33332f', BODY = '#efefec', DARK = '#3d3d39';
  const svg = (inner) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240" fill="' + BODY + '" stroke="' + INK + '" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">' + inner + '</svg>');
  const R = (x, y, w, h, r, f) => '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="' + (r || 0) + '"' + (f ? ' fill="' + f + '"' : '') + '/>';
  const O = (x, y, r, f) => '<circle cx="' + x + '" cy="' + y + '" r="' + r + '"' + (f ? ' fill="' + f + '"' : '') + '/>';
  const L = (d, w, c) => '<path d="' + d + '" fill="none"' + (w ? ' stroke-width="' + w + '"' : '') + (c ? ' stroke="' + c + '"' : '') + '/>';
  const feet = (x1, x2, y) => R(x1, y, 22, 7, 2, INK) + R(x2 - 22, y, 22, 7, 2, INK);
  const IMG = {
    tv: svg(R(34, 34, 252, 148, 6, DARK) + L('M58 60 L98 60', 4, '#7a7a74') + L('M160 182 L160 204') + L('M112 206 L208 206')),
    projector: svg(R(56, 92, 208, 78, 14) + O(104, 131, 25, '#fff') + O(104, 131, 12, DARK) + L('M158 114 H238 M158 128 H238 M158 142 H238', 4) + feet(76, 244, 170)),
    bluray: svg(R(30, 104, 260, 48, 5) + R(52, 118, 116, 8, 2, DARK) + O(240, 128, 9) + L('M196 140 H220', 4) + feet(50, 270, 152)),
    console: svg('<path d="M96 88 H224 C254 88 274 112 268 140 L258 182 C254 200 232 206 220 192 L202 170 H118 L100 192 C88 206 66 200 62 182 L52 140 C46 112 66 88 96 88 Z"/>' + L('M106 118 V146 M92 132 H120', 6) + O(206, 120, 6, INK) + O(222, 134, 6, INK) + O(206, 148, 6, INK) + O(190, 134, 6, INK)),
    tvbox: svg(R(64, 128, 132, 46, 10) + O(130, 151, 5, INK) + R(220, 70, 40, 112, 14) + O(240, 96, 9) + L('M232 128 H248 M232 146 H248', 4)),
    computer: svg(R(82, 46, 156, 108, 7, DARK) + '<path d="M52 164 H268 L282 188 H38 Z"/>' + L('M140 176 H180', 4)),
    phone: svg(R(70, 44, 120, 156, 14) + R(82, 58, 96, 126, 4, DARK) + R(206, 84, 52, 108, 10) + R(214, 96, 36, 82, 3, DARK)),
    cd: svg(R(30, 94, 260, 64, 5) + R(50, 108, 120, 9, 2, DARK) + R(186, 106, 82, 22, 3, DARK) + O(70, 138, 5, INK) + O(90, 138, 5, INK) + O(110, 138, 5, INK) + feet(50, 270, 158)),
    streamer: svg(R(44, 98, 232, 54, 6) + R(64, 110, 108, 30, 3, DARK) + L('M86 125 q8 -12 16 0 t16 0 t16 0 t16 0', 3, '#e8e8e2') + O(234, 125, 13) + feet(62, 258, 152)),
    radio: svg(R(36, 80, 248, 96, 14) + R(58, 98, 120, 34, 4, '#fff') + L('M70 112 V122 M86 108 V122 M102 112 V122 M118 108 V122 M134 112 V122 M150 108 V122 M166 112 V122', 3) + L('M120 98 V132', 3, '#c8442f') + O(228, 128, 26) + O(228, 128, 8, INK) + L('M60 152 H178', 4)),
    turntable: svg(R(36, 44, 248, 160, 8) + O(140, 124, 64, DARK) + O(140, 124, 9, '#fff') + O(248, 72, 12) + L('M248 72 L240 150 L210 168', 6) + R(200, 160, 18, 14, 3, INK)),
    cassette: svg(R(30, 82, 260, 92, 6) + R(56, 96, 124, 62, 6, '#fff') + O(94, 127, 13) + O(142, 127, 13) + L('M107 127 H129', 3) + O(222, 112, 7, INK) + O(246, 112, 7, INK) + L('M206 146 H262', 4) + feet(50, 270, 174)),
    riaa: svg(R(96, 104, 128, 50, 8) + O(122, 129, 5, '#c8442f') + L('M146 129 H202', 4) + feet(108, 212, 154)),
    amp: svg(R(30, 88, 260, 76, 6) + O(230, 126, 24) + L('M230 126 L230 108', 4) + O(80, 126, 13) + R(118, 114, 72, 22, 3, DARK) + feet(50, 270, 164)),
    avr: svg(R(26, 70, 268, 108, 6) + R(92, 88, 136, 26, 3, DARK) + O(58, 102, 18) + O(262, 102, 18) + L('M92 136 H228', 4) + O(100, 156, 5, INK) + O(124, 156, 5, INK) + O(148, 156, 5, INK) + O(172, 156, 5, INK) + O(196, 156, 5, INK) + O(220, 156, 5, INK) + feet(48, 272, 178)),
    soundbar: svg(R(24, 112, 272, 38, 16) + '<path d="M44 131 H276" fill="none" stroke-width="10" stroke-dasharray="1 9" stroke="#8a8a84"/>' + L('M60 150 L56 160 M260 150 L264 160', 4)),
    passive: svg(R(124, 26, 72, 194, 6) + O(160, 56, 11) + O(160, 104, 22) + O(160, 104, 7, INK) + O(160, 160, 22) + O(160, 160, 7, INK) + L('M132 220 V228 M188 220 V228', 5)),
    active: svg(R(116, 50, 88, 136, 7) + O(160, 82, 11) + O(160, 136, 28) + O(160, 136, 9, INK) + O(192, 172, 4, '#3a9a4a') + '<path d="M218 86 q12 14 0 28 M230 76 q22 24 0 48" fill="none" stroke-width="4"/>'),
    sub: svg(R(82, 52, 156, 150, 8) + O(160, 127, 52) + O(160, 127, 20, INK) + L('M100 202 V210 M220 202 V210', 5)),
    headphones: svg('<path d="M88 160 V128 A72 72 0 0 1 232 128 V160" fill="none" stroke-width="9"/>' + R(70, 140, 38, 64, 14) + R(212, 140, 38, 64, 14)),
    spkswitch: svg(R(56, 92, 208, 70, 8) + O(112, 127, 20) + L('M112 127 L124 114', 4) + R(160, 112, 26, 30, 4, '#fff') + R(206, 112, 26, 30, 4, '#fff') + '<text x="173" y="134" font-family="monospace" font-size="16" fill="' + INK + '" stroke="none" text-anchor="middle">A</text><text x="219" y="134" font-family="monospace" font-size="16" fill="' + INK + '" stroke="none" text-anchor="middle">B</text>'),
    inswitch: svg(R(56, 92, 208, 70, 8) + R(84, 112, 34, 30, 4, '#fff') + R(143, 112, 34, 30, 4, DARK) + R(202, 112, 34, 30, 4, '#fff')),
    wallplate: svg(R(100, 60, 120, 120, 10) + O(136, 98, 11, '#c8442f') + O(184, 98, 11, INK) + O(136, 142, 11, '#c8442f') + O(184, 142, 11, INK) + O(160, 72, 3, INK) + O(160, 168, 3, INK)),
    router: svg(R(56, 128, 208, 50, 10) + L('M96 128 L82 64 M224 128 L238 64', 6) + O(98, 153, 4, '#3a9a4a') + O(118, 153, 4, '#3a9a4a') + O(138, 153, 4, INK) + L('M178 153 H238', 4)),
    other: svg(R(56, 82, 208, 92, 10) + '<text x="160" y="146" font-family="sans-serif" font-weight="700" font-size="56" fill="' + INK + '" stroke="none" text-anchor="middle">?</text>'),
  };

  /* ---------- the devices ----------
     g: the group in the Generisk tab; kw: extra search words (brands and everyday names, Danish and English). The ten that
     replace the old "Peripherals" products keep their port keys (old wires point at them) and come first in their lists. */
  const GROUPS = [
    ['screen', 'Screens & video', 'Skærme & billede'],
    ['source', 'Sources', 'Kilder'],
    ['amp', 'Amplifiers', 'Forstærkere'],
    ['spk', 'Speakers & headphones', 'Højttalere & hovedtelefoner'],
    ['link', 'Switches, wall & network', 'Omskiftere, væg & netværk'],
  ];
  const D = [
    // screens & video
    { id: 'peripherals-tv', g: 'screen', img: 'tv', en: 'TV', da: 'TV', kw: 'fjernsyn television skærm oled qled samsung lg sony philips panasonic tcl',
      in: [K('hdmi-earc', 'HDMI eARC', 'hdmi-earc', 'hdmi'), K('hdmi-arc', 'HDMI ARC', 'hdmi-arc', 'hdmi'), P('hdmi', 'in', '1'), P('hdmi', 'in', '2'), P('lan', 'in')],
      out: [K('hdmi-earc', 'HDMI eARC', 'hdmi-earc', 'hdmi'), K('optical-out', 'OPTICAL OUT', 'optical', 'optical'), K('coaxial-out', 'COAXIAL OUT', 'coax', 'rca'), K('line-out', 'LINE OUT', 'line', 'rca'), P('phones', 'out')] },
    { id: 'generic-projector', g: 'screen', img: 'projector', en: 'Projector', da: 'Projektor', kw: 'projektor projector lærred epson benq optoma',
      in: [P('hdmi', 'in', '1'), P('hdmi', 'in', '2')], out: [P('optical', 'out'), P('minijack', 'out')] },
    { id: 'generic-bluray', g: 'screen', img: 'bluray', en: 'Blu-ray player', da: 'Blu-ray-afspiller', kw: 'bluray blu-ray dvd uhd 4k afspiller player disc',
      in: [P('lan', 'in')], out: [P('hdmi', 'out'), P('optical', 'out'), P('coax', 'out'), P('line', 'out')] },
    { id: 'generic-console', g: 'screen', img: 'console', en: 'Game console', da: 'Spillekonsol', kw: 'playstation ps4 ps5 xbox nintendo switch konsol console gaming spil',
      in: [P('lan', 'in')], out: [P('hdmi', 'out'), P('optical', 'out')] },
    { id: 'generic-tvbox', g: 'screen', img: 'tvbox', en: 'TV box', da: 'TV-boks', kw: 'apple tv chromecast google fire roku shield tv-boks tvbox mediaafspiller set-top',
      in: [P('lan', 'in')], out: [P('hdmi', 'out'), P('optical', 'out')], wifi: true },
    // sources
    { id: 'peripherals-cd-player', g: 'source', img: 'cd', en: 'CD player', da: 'CD-afspiller', kw: 'cd cd-afspiller cd-spiller disc',
      in: [], out: [K('line-out', 'LINE OUT', 'line', 'rca'), K('optical-out', 'OPTICAL OUT', 'optical', 'optical'), P('coax', 'out')] },
    { id: 'peripherals-turntable', g: 'source', img: 'turntable', en: 'Turntable', da: 'Pladespiller', kw: 'pladespiller vinyl lp grammofon record player rega pro-ject',
      in: [], out: [K('phono-out', 'PHONO OUT', 'phono', 'rca'), K('line-out', 'LINE OUT', 'line', 'rca')] },
    { id: 'generic-streamer', g: 'source', img: 'streamer', en: 'Streamer', da: 'Streamer', kw: 'streamer netværksafspiller bluesound node wiim sonos port chromecast audio',
      in: [P('lan', 'in')], out: [P('line', 'out'), P('optical', 'out'), P('coax', 'out')], wifi: true },
    { id: 'generic-radio', g: 'source', img: 'radio', en: 'Radio / tuner', da: 'Radio / tuner', kw: 'radio tuner dab fm internetradio',
      in: [], out: [P('line', 'out'), P('optical', 'out')] },
    { id: 'generic-cassette', g: 'source', img: 'cassette', en: 'Cassette deck', da: 'Kassettebåndoptager', kw: 'kassette båndoptager tape deck cassette',
      in: [P('line', 'in')], out: [P('line', 'out')] },
    { id: 'generic-computer', g: 'source', img: 'computer', en: 'Computer', da: 'Computer', kw: 'pc mac macbook imac computer laptop bærbar windows',
      in: [], out: [P('usb', 'out'), P('hdmi', 'out'), P('minijack', 'out')], bt: true, wifi: true },
    { id: 'generic-phone', g: 'source', img: 'phone', en: 'Phone / tablet', da: 'Telefon / tablet', kw: 'iphone ipad android telefon mobil smartphone tablet samsung galaxy',
      in: [], out: [P('usbc', 'out')], bt: true, wifi: true },
    // amplifiers
    { id: 'peripherals-amplifier', g: 'amp', img: 'amp', en: 'Amplifier', da: 'Forstærker', kw: 'forstærker amplifier integreret integrated',
      in: [K('hdmi-earc', 'HDMI eARC', 'hdmi-earc', 'hdmi'), K('optical-in', 'OPTICAL IN', 'optical', 'optical'), K('coaxial-in', 'COAXIAL IN', 'coax', 'rca'), K('line-in', 'LINE IN', 'line', 'rca'), K('phono-in', 'PHONO IN', 'phono', 'rca')],
      out: [K('speaker-out', 'SPEAKER OUT', 'speaker', 'speaker'), K('sub-out', 'SUB OUT', 'sub', 'rca'), K('line-out', 'LINE OUT', 'line', 'rca'), K('hdmi-out', 'HDMI OUT', 'hdmi', 'hdmi')] },
    { id: 'generic-av-receiver', g: 'amp', img: 'avr', en: 'AV receiver', da: 'AV-receiver', kw: 'receiver surround hjemmebio home cinema denon marantz yamaha onkyo',
      in: [P('hdmi', 'in', '1'), P('hdmi', 'in', '2'), P('hdmi', 'in', '3'), P('optical', 'in'), P('line', 'in'), P('lan', 'in')],
      out: [P('hdmi-earc', 'out', '', { label: 'HDMI OUT (eARC)' }), P('speaker', 'out', 'FRONT'), P('speaker', 'out', 'CENTER'), P('speaker', 'out', 'SURROUND'), P('sub', 'out')] },
    { id: 'peripherals-riaa-amplifier', g: 'amp', img: 'riaa', en: 'Phono stage (RIAA)', da: 'RIAA-forforstærker', kw: 'riaa phono stage forforstærker pladespillerforstærker',
      in: [K('phono-in', 'PHONO IN', 'phono', 'rca')], out: [K('line-out', 'LINE OUT', 'line', 'rca')] },
    // speakers & headphones
    { id: 'peripherals-speaker-passive', g: 'spk', img: 'passive', en: 'Passive speakers', da: 'Passive højttalere', kw: 'højttaler højttalere passiv passive speaker gulvhøjttaler',
      in: [K('speaker-out', 'SPEAKER IN', 'speaker', 'speaker')], out: [] },
    { id: 'peripherals-speaker-active', g: 'spk', img: 'active', en: 'Active speakers', da: 'Aktive højttalere', kw: 'aktiv active speaker højttaler trådløs sonos',
      in: [K('hdmi-earc', 'HDMI eARC', 'hdmi-earc', 'hdmi'), K('optical-in', 'OPTICAL IN', 'optical', 'optical'), K('line-in', 'LINE IN', 'line', 'rca'), K('phono-in', 'PHONO IN', 'phono', 'rca')],
      out: [K('pre-out', 'PRE OUT', 'pre', 'rca'), K('sub-out', 'SUB OUT', 'sub', 'rca')], bt: true },
    { id: 'generic-soundbar', g: 'spk', img: 'soundbar', en: 'Soundbar', da: 'Soundbar', kw: 'soundbar lydbjælke sonos arc beam bose',
      in: [P('hdmi-earc', 'in'), P('optical', 'in')], out: [P('sub', 'out')], bt: true, wifi: true },
    { id: 'generic-subwoofer', g: 'spk', img: 'sub', en: 'Subwoofer', da: 'Subwoofer', kw: 'subwoofer sub bas',
      in: [P('sub', 'in', '', { label: 'SUB IN' }), P('speaker', 'in', 'HIGH LEVEL')], out: [] },
    { id: 'generic-headphones', g: 'spk', img: 'headphones', en: 'Headphones', da: 'Hovedtelefoner', kw: 'hovedtelefoner headphones høretelefoner headset',
      in: [P('phones', 'in', '', { label: 'PHONES IN' })], out: [], bt: true },
    // switches, wall & network
    { id: 'peripherals-speaker-switch-2-way', g: 'link', img: 'spkswitch', en: 'Speaker switch A/B', da: 'Højttaleromskifter A/B', kw: 'højttaleromskifter speaker switch a/b omskifter',
      in: [K('speaker-in', 'SPEAKER IN', 'speaker', 'speaker')], out: [K('speaker-out-a', 'SPEAKER OUT A', 'speaker', 'speaker'), K('speaker-out-b', 'SPEAKER OUT B', 'speaker', 'speaker')] },
    { id: 'peripherals-input-switch-not-a-sku', g: 'link', img: 'inswitch', en: 'Input switch', da: 'Kildeomskifter', kw: 'kildeomskifter input switch omskifter selector',
      in: [K('line-in', 'LINE IN', 'line', 'rca')], out: [K('line-out-1', 'LINE OUT 1', 'line', 'rca'), K('line-out-2', 'LINE OUT 2', 'line', 'rca'), K('line-out-3', 'LINE OUT 3', 'line', 'rca')] },
    { id: 'peripherals-speaker-terminals-advanced', g: 'link', img: 'wallplate', en: 'Speaker wall plate', da: 'Højttalerudtag i væg', kw: 'vægudtag vægdåse højttalerterminaler wall plate terminals indbygning',
      in: [K('speaker-in-plus', 'SPEAKER IN +', 'speaker', 'speaker'), K('speaker-in', 'SPEAKER IN −', 'speaker', 'speaker')], out: [K('speaker-out-plus', 'SPEAKER OUT +', 'speaker', 'speaker'), K('speaker-out', 'SPEAKER OUT −', 'speaker', 'speaker')] },
    { id: 'generic-router', g: 'link', img: 'router', en: 'Router / network switch', da: 'Router / netværksswitch', kw: 'router netværk network switch wifi mesh internet ethernet',
      in: [], out: [P('lan', 'out', '1'), P('lan', 'out', '2'), P('lan', 'out', '3'), P('lan', 'out', '4')], wifi: true },
    { id: 'generic-other', g: 'link', img: 'other', en: 'Other device', da: 'Andet udstyr', kw: 'andet udstyr other device ukendt generic',
      in: [P('line', 'in'), P('optical', 'in'), P('hdmi', 'in')], out: [P('line', 'out'), P('optical', 'out'), P('hdmi', 'out')] },
  ];
  HP.GENERIC_GROUPS = GROUPS;
  // the products, made when the catalogue is built (cat.rebuild), in the chosen language
  HP.genericProducts = (cats) => D.map((x) => ({
    id: x.id, generic: true, g: x.g, brand: HP.t('Generic', 'Generisk'), name: HP.t(x.en, x.da), sku: '', price: 0, cats: cats.slice(),
    img: [IMG[x.img]], in: x.in.map((p) => Object.assign({}, p)), out: x.out.map((p) => Object.assign({}, p)), bt: !!x.bt, wifi: !!x.wifi,
    kw: [x.kw, x.en, x.da, 'generisk generic pladsholder placeholder stand-in kundens eget'].join(' '),
  }));
  // the old "Peripherals" products that became generic devices with the same id: the catalogue's copy gives way (cat.rebuild)
  HP.GENERIC_IDS = new Set(D.map((x) => x.id));
})();
