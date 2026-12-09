// The storyboard. One scene per two bars of the soundtrack (125 BPM), so every cut lands on a downbeat.
// Inside a scene, `at(ms)` waits for a moment counted from the cut; B is one beat.
export const BAR = 1.92;           // seconds; must match music.py
const B = BAR * 1000 / 4;

const FLASHES = ['PPC — increasing opportunity cost', 'Market equilibrium', 'Price ceiling (maximum price)', 'Indirect tax (specific)',
  'Negative externality of production', 'Monopoly — abnormal profit', 'Perfect competition — abnormal profit (short run)', 'Business cycle',
  'Keynesian equilibrium — deflationary gap', 'Demand-pull inflation', 'Short-run and long-run Phillips curve', 'Lorenz curve',
  'Tariff', 'Fixed exchange rate — central bank intervention', 'Circular flow of income', 'Negative externality of consumption'];

/** what the Learn section remembers of earlier practice (so its lists show some progress) */
export const SEED = {
  level: 'HL', kinds: { draw: true, rec: true, calc: true },
  draw: { 'PPC — increasing opportunity cost': 1, 'Market equilibrium': 0.95, 'Increase in demand': 0.9, 'Decrease in supply': 0.7, 'Excess supply (surplus)': 1, 'Consumer and producer surplus': 0.88,
    'Price floor (minimum price)': 0.55, 'Indirect tax (specific)': 0.9, 'Subsidy': 0.72, 'Negative externality of production': 0.86, 'Demand-pull inflation': 0.92, 'Lorenz curve': 0.6, 'Tariff': 0.8 },
  rec: { 'Market equilibrium': [2, 2], 'Increase in supply': [1, 1], 'Subsidy': [1, 2], 'Monopoly — abnormal profit': [1, 1], 'Tariff': [2, 2] },
  calc: { ped: [2, 2], gdp: [1, 1], tax: [1, 2] },
};

/** start of every app scene: the cut lands with a punch and a new caption */
const cut = (D, caption, flash = true) => D((c, f) => { window.D.punch(f); window.D.caption(c); }, caption, flash);

export async function prepare({ D }) {
  await D(() => window.D.devices());
  await D(() => window.D.buildWall());
}

export const SCENES = [
  { // 0 ------------------------------------------------------------ intro (bars 0-1)
    name: 'intro', bars: 2, stills: [0.3, 0.95],
    async setup({ D }) { await D(() => { window.D.show('app'); window.D.tidy(); window.D.set('Market equilibrium'); window.D.caption(''); window.D.show('intro'); window.D.intro(); }); },
    async run({ D, at }) {
      const say = (n, w) => D((n, w) => window.D.introLine(n, w), n, w);
      await say(1, 'Every');
      await at(1 * B); await say(1, 'IB Economics');
      await at(2 * B); await say(1, 'diagram.');
      await at(4 * B); await say(2, 'Drawn');
      await at(5 * B); await say(2, 'in');
      await at(6 * B); await say(2, 'seconds.');
    },
  },
  { // 1 ------------------------------------------------------------ draw from scratch (bars 2-3)
    name: 'draw', bars: 2, stills: [0.45, 0.99],
    async setup({ D }) { await D(() => { window.D.show('app'); window.D.tidy(); window.D.A.state.closeDoc(0); window.D.A.state.replaceDoc({ ...window.D.A.state.S.doc, name: 'Market for coffee', shapes: window.D.A.templates.emptyAxes(0, 300) }); window.D.caption(''); }); },
    async run({ D, at, el, doc, click, drag, move }) {
      await cut(D, 'Draw it yourself');
      await click(await el('.tool[data-tool=line]'), 300);
      await drag(await doc(50, 40), await doc(290, 250), 380, 200);
      await click(await el('#panel .sw', { n: 7 }), 220);                 // blue
      await click(await el('.tool[data-tool=line]'), 240);
      await drag(await doc(50, 250), await doc(290, 40), 380, 200);
      await click(await el('#panel .sw', { n: 2 }), 220);                 // red
      await click(await el('.tool[data-tool=point]'), 240);
      await click(await doc(170, 145), 300);
      await move(await doc(330, 120), 300);
    },
  },
  { // 2 ------------------------------------------------------------ presets, rapid fire (bars 4-5)
    name: 'presets', bars: 2, stills: [0.2, 0.7],
    async setup({ D }) { await D(n => { window.D.show('app'); window.D.only(n); window.D.caption(''); }, FLASHES[0]); },
    async run({ D, at }) {
      await cut(D, '120 syllabus diagrams');
      for (let i = 1; i < 16; i++) {
        await at(i * B / 2);
        await D((n, hit) => { window.D.set(n); if (hit) window.D.punch(false); }, FLASHES[i], i % 2 === 0);
      }
    },
  },
  { // 3 ------------------------------------------------------------ search with typos (bars 6-7)
    name: 'search', bars: 2, stills: [0.36, 0.7, 0.99],
    async setup({ D }) { await D(() => { window.D.show('app'); window.D.only('Market equilibrium'); window.D.caption(''); }); },
    async run({ D, at, el, click, type, move }) {
      await cut(D, 'Search forgives typos');
      await click(await el('.tool.presets'), 240);
      await click(await el('.presets-search'), 200);
      await at(1.3 * B); await type('monoply', 60);
      await at(3.6 * B); await click(await el('.presets-clear'), 220);
      await type('tarrif', 60);
      await at(6 * B); await click(await el('.preset'), 260);
      await move(await el('#hud .docs .pct'), 420);
    },
  },
  { // 4 ------------------------------------------------------------ shade and label (bars 8-9)
    name: 'shade', bars: 2, stills: [0.3, 0.72, 0.99],
    async setup({ D }) { await D(() => { window.D.show('app'); window.D.only('Consumer and producer surplus', s => s.type !== 'area'); window.D.caption(''); }); },
    async run({ D, at, el, doc, click, type }) {
      await cut(D, 'Shade it. Label it.');
      await click(await el('.tool[data-tool=fill]'), 200);
      await click(await doc(42, 115), 260);
      await at(1.75 * B); await click(await doc(42, 188), 220);
      await at(2.6 * B); await click(await el('.tool[data-tool=select]'), 220);
      await click(await doc(42, 115), 240);
      await click(await D(() => window.D.row('Label', 0, 'input')), 260);
      await type('Consumer surplus', 34);
      await at(6.2 * B); await click(await el('.choice button', { n: 1 }), 260);     // as a colour key instead
    },
  },
  { // 5 ------------------------------------------------------------ numbers and colours (bars 10-11, the build-up)
    name: 'numbers', bars: 2, stills: [0.35, 0.8, 0.99],
    async setup({ D }) { await D(() => { window.D.show('app'); window.D.only('Market equilibrium with numbers'); window.D.caption(''); }); },
    async run({ D, at, el, doc, click, drag, key, type, page }) {
      await cut(D, 'Real numbers. Any colour.', false);
      await click(await doc(215, 300), 260);                              // the axes
      const step = await D(() => window.D.row('Numbers on X', 1, 'input'));
      await page.mouse.click(step[0], step[1], { clickCount: 3 }); await click(step, 240);
      await page.mouse.click(step[0], step[1], { clickCount: 3 });
      await type('1', 40); await key('Enter');
      await at(3.3 * B); await click(await doc(262, 94.5), 280);          // the supply line
      await at(4.3 * B); await click(await el('#panel .sw.custom'), 260);
      const hue = await el('.picker .pk-hue', { ax: 0.62 }), to = await el('.picker .pk-hue', { ax: 0.93 });
      await at(5.2 * B); await drag(hue, to, 620, 200);
      await at(7 * B); await D(() => window.D.camera(1.16, 0.4, 0.5, 700, 'cubic-bezier(0.5, 0, 0.9, 0.6)'));
    },
  },
  { // 6 ------------------------------------------------------------ edit everything (bars 12-13, the second drop)
    name: 'edit', bars: 2, stills: [0.3, 0.65, 0.99],
    async setup({ D }) { await D(() => { window.D.show('app'); window.D.only('Indirect tax (specific)'); window.D.caption(''); }); },
    async run({ D, at, el, doc, click, drag }) {
      await cut(D, 'Everything stays editable');
      const on = t => D(t => window.D.on('S_1 + tax', t), t);
      await click(await on(0.55), 300);
      await click(await D(() => window.D.row('Line style', 1)), 240);     // dashed
      await at(2 * B); await click(await D(() => window.D.row('Thickness', 4)), 200);
      await at(3 * B); await click(await el('#panel .sw', { n: 8 }), 200);   // purple
      const a = await on(0.55);
      await at(4 * B); await drag(a, [a[0], a[1] - 70], 520, 240);
      await at(6.2 * B); await drag([a[0], a[1] - 70], [a[0], a[1] + 20], 520, 100);
    },
  },
  { // 7 ------------------------------------------------------------ several diagrams (bars 14-15)
    name: 'switch', bars: 2, stills: [0.3, 0.8, 0.99],
    async setup({ D }) {
      await D(() => { window.D.show('app'); window.D.only('Price floor (minimum price)'); for (const n of ['Monopoly — abnormal profit', 'Keynesian equilibrium — inflationary gap', 'Lorenz curve']) window.D.open(n);
        window.D.A.state.switchDoc(0); window.D.A.w.document.querySelector('.toast')?.classList.remove('show'); window.D.caption(''); });
    },
    async run({ D, at, el, click }) {
      await cut(D, 'Flip between diagrams');
      const next = await el('[aria-label="Next diagram"]');
      await at(0.6 * B); await click(next, 300);
      await at(2 * B); await click(next, 60);
      await at(3 * B); await click(next, 60);
      await at(4.2 * B); await click(await el('#hud .docs .pct'), 220);
      await at(6 * B); await click(await el('.doclist .doc-name', { n: 0 }), 300);
    },
  },
  { // 8 ------------------------------------------------------------ phone and tablet (bars 16-17)
    name: 'devices', bars: 2, stills: [0.4, 0.99],
    async setup({ D }) {
      await D(() => { window.D.caption(''); window.D.show('devices'); window.D.only('Monopoly — abnormal profit', undefined, window.D.dev[0]); window.D.only('Tariff', undefined, window.D.dev[1]);
        for (const d of window.D.dev) d.w.document.querySelector('[data-tip="Fit diagram"]')?.click(); });
    },
    async run({ D, at }) {
      await cut(D, 'Phone. Tablet. Laptop.');
      await D(() => window.D.deviceIn('tablet'));
      await at(1 * B); await D(() => window.D.deviceIn('phone'));
      await at(3 * B); await D(() => window.D.dev[1].w.document.querySelector('.tool.presets').click());
      await at(4 * B); await D(() => window.D.dev[1].w.document.querySelectorAll('.unit-head')[1].click());
      await at(5 * B); await D(() => window.D.dev[0].w.document.querySelector('.tool.presets').click());
      await at(6 * B); await D(() => window.D.dev[0].w.document.querySelectorAll('.unit-head')[2].click());
    },
  },
  { // 9 ------------------------------------------------------------ export (bars 18-19)
    name: 'export', bars: 2, stills: [0.3, 0.8, 0.99],
    async setup({ D }) { await D(() => { window.D.show('app'); window.D.only('Negative externality of production'); window.D.caption(''); }); },
    async run({ D, at, el, click, move }) {
      await cut(D, 'Export PNG · SVG · PDF');
      await click(await el('#panel button', { text: 'Export' }), 240);
      await at(2 * B); await click(await el('.modal .seg button', { text: 'SVG' }), 240);
      await at(3 * B); await click(await el('.modal .seg button', { text: 'PDF' }), 180);
      await at(4 * B); await click(await el('.modal .seg button', { text: 'PNG' }), 200);
      await at(5 * B); await click(await el('.modal .seg button', { text: '4×' }), 200);
      await at(6 * B); await click(await el('.modal .switch', { n: 0 }), 200);
      await at(7 * B); await move(await el('.modal .primary.big'), 300);
    },
  },
  { // 10 ----------------------------------------------------------- Learn: choose what to practise (bars 20-21, the second break)
    name: 'learn', bars: 2, stills: [0.3, 0.62, 0.99],
    async setup({ D }) { await D(() => { window.D.show('app'); window.D.only('Negative externality of production'); window.D.caption(''); }); },
    async run({ D, at, el, click, move, wheelTo }) {
      await D(c => { window.D.capX(960, true); window.D.punch(false); window.D.caption(c); }, 'Then learn to draw them');
      await at(0.5 * B); await click(await el('.p-head .mode button', { text: 'Learn' }), 320);
      await at(2 * B); await click(await el('.l-home .unit-head', { n: 1, ax: 0.6 }), 340);
      await at(3 * B); await wheelTo('.l-topic > .l-row', { text: '2.7' }, 330);
      await at(4.1 * B); await click(await el('.l-topic > .l-row', { text: '2.7', ax: 0.6 }), 240);
      await at(5 * B); await wheelTo('.l-topic.open .l-row.item', { text: 'Price ceiling' }, 560);
      await at(6 * B); await click(await el('.l-topic.open .l-row.item', { text: 'Price ceiling', ax: 0.5 }), 260);
      await D(() => window.D.capX(1062));
    },
  },
  { // 11 ----------------------------------------------------------- Learn: draw it and have it marked (bars 22-23, the third drop)
    name: 'marked', bars: 2, stills: [0.3, 0.6, 0.8, 0.99],
    async setup({ D }) {
      await D(() => { window.D.show('app'); window.D.tidy(); window.D.caption(''); window.D.capX(1062);
        window.D.learnDraw('Price ceiling (maximum price)', s => s.type === 'axes' || (s.type === 'line' && (s.label === 'D' || s.label === 'S')) || (s.type === 'point' && s.xLabel === 'Q_e'), { xLabel: 'Quantity', yLabel: 'Price' }); });
    },
    async run({ D, at, el, doc, click, drag, key, type, wheelTo }) {
      await cut(D, 'Marked like the exam');
      await click(await el('.tool[data-tool=line]'), 260);
      await drag(await doc(0, 190), await doc(330, 190), 360, 200);
      await at(2.2 * B); await key('Enter'); await type('P_max', 40); await key('Enter');
      await at(3.2 * B); await click(await el('.tool[data-tool=point]'), 200);
      await click(await doc(118.6, 190), 200);
      await click(await doc(221.4, 190), 200);
      await at(4.8 * B); await click(await el('#learn-card button', { text: 'Check my diagram' }), 260);
      await at(6.1 * B); await D(() => window.D.reveal('.l-over', 'end'));
      await at(7 * B); await click(await el('.l-over .switch'), 220);
    },
  },
  { // 12 ----------------------------------------------------------- Learn: the app draws an example itself (bars 24-27)
    name: 'watch', bars: 4, stills: [0.12, 0.4, 0.7, 0.99],
    async setup({ D }) { await D(() => { window.D.show('app'); window.D.tidy(); window.D.caption(''); window.D.capX(960, true); window.D.learn(); window.D.A.demo.pace.k = 5; }); },
    async run({ D, at, el, click, move }) {
      await cut(D, 'Or watch it drawn for you');
      await click(await el('.l-demo', { n: 2, ay: 0.35 }), 300);
      await D(() => window.D.capX(1062));
      await move([1700, 1010], 500);
      await at(8 * B); await D(() => window.D.punch(false));
    },
  },
  { // 13 ----------------------------------------------------------- Learn: recognise and calculate (bars 28-29)
    name: 'quiz', bars: 2, stills: [0.3, 0.45, 0.7, 0.99],
    async setup({ D, api }) {
      await D(() => { window.D.show('app'); window.D.tidy(); window.D.caption(''); window.D.capX(960, true); });
      api.right = await D(() => window.D.recognise('2.7'));
    },
    async run({ D, at, el, click, type, api }) {
      await cut(D, 'Recognise. Calculate.');
      await at(0.9 * B); await click(await el('.l-opt', { n: api.right, ay: 0.3 }), 340);
      await at(1.9 * B); await D(() => window.D.reveal('.l-after', 'end'));
      await at(3.75 * B);
      const answers = await D(() => { window.D.punch(false); return window.D.calculate('tax', 'indirect tax', 7); });
      await at(4.1 * B);
      for (const [i, a] of answers.entries()) { await click(await el('.l-answer input', { n: i }), 120, 20); await type(a, 28); }
      await at(6.6 * B); await click(await el('.l-parts button', { text: 'Check answers' }), 200);
    },
  },
  { // 14 ----------------------------------------------------------- the wall of presets (bars 30-31)
    name: 'wall', bars: 2, stills: [0.25, 0.99],
    async setup({ D }) { await D(() => { window.D.tidy(); window.D.caption(''); window.D.show('wall'); window.D.wall(2.2, 2.2, 0); document.querySelector('#count b').textContent = '0'; }); },
    async run({ D }) {
      await D(ms => { window.D.punch(); window.D.wall(2.2, 0.52, ms); window.D.count(120, ms * 0.8); }, 2 * BAR * 1000);
    },
  },
  { // 15 ----------------------------------------------------------- end card (bars 32-33, last hit on bar 34, tail)
    name: 'end', bars: 2 + 3.0 / BAR, stills: [0.2, 0.45, 0.8],
    async setup({ D }) { await D(() => { window.D.show('app'); window.D.only('Negative externality of production'); window.D.caption(''); window.D.show('end'); document.querySelector('#end').innerHTML = ''; }); },
    async run({ D, at }) {
      await D(() => { window.D.punch(); window.D.end(0); });
      const S = B / 4;
      await at(4 * B); await D(() => window.D.end(1, 'Draw.'));
      await at(4 * B + 3 * S); await D(() => window.D.end(1, 'Learn.'));
      await at(4 * B + 6 * S); await D(() => window.D.end(1, 'Export.'));
      await at(8 * B); await D(() => { window.D.punch(); window.D.end(2, 'Every IB Economics diagram, in your browser.'); });
    },
  },
];
