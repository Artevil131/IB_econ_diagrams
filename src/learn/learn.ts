import './learn.css';
import type { AxesShape, Doc, Shape } from '../types';
import { S, blankDoc, emit, on, practice, setMode, setSel, setTool } from '../state';
import { TEMPLATES, UNITS, type Template } from '../templates';
import { el, fontFamily, renderShape } from '../render';
import { h, icons, unfold } from '../ui';
import { entry, matcher } from '../search';
import { grade, type Result } from './grade';
import { BANK, LOOKALIKES } from './bank';
import { CALCS, right, type Calc, type CalcItem } from './calc';
import { DEMOS, createPlayer, type Demo } from './demo';

/**
 * Learn mode: pick a unit or a topic, then answer questions on it.
 *   draw       the canvas gives bare axes; the learner draws the diagram and it is marked against the model
 *   recognise  choose the right diagram for a question, or say what a diagram shows
 *   calculate  numerical questions with fresh numbers each time and worked solutions
 */

type Kind = 'draw' | 'rec' | 'calc';
type Q =
  | { kind: 'draw'; t: Template; ask: string; marks: 2 | 4 }
  | { kind: 'rec'; t: Template; form: 'pick' | 'name'; ask: string; options: Template[] }
  | { kind: 'calc'; c: Calc; item: CalcItem };
interface Scope { title: string; unit?: number; topic?: string; names?: string[] }
interface Session { scope: Scope; qs: Q[]; i: number; scores: (number | null)[]; again: () => void }

// ---------------------------------------------------------------- what has been practised (kept on this device)

const KEY = 'econ-diagrams:learn:v1';
interface Store { level: 'SL' | 'HL'; kinds: Record<Kind, boolean>; draw: Record<string, number>; rec: Record<string, [number, number]>; calc: Record<string, [number, number]> }
const store: Store = { level: 'HL', kinds: { draw: true, rec: true, calc: true }, draw: {}, rec: {}, calc: {} };
try { Object.assign(store, JSON.parse(localStorage.getItem(KEY) ?? '{}')); } catch { /* start fresh */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* storage blocked */ } };
const tally = (rec: Record<string, [number, number]>, id: string, ok: boolean) => { const r = (rec[id] ??= [0, 0]); r[1]++; if (ok) r[0]++; save(); };
const MASTERED = 0.85;

// ---------------------------------------------------------------- the pool of questions

const byName = new Map(TEMPLATES.map(t => [t.name, t]));
const level = (hl: boolean) => store.level === 'HL' || !hl;
const drawable = (t: Template) => !!BANK[t.name] && level(t.hl);
const lookalikes = (t: Template) => (LOOKALIKES.find(g => g.includes(t.name)) ?? []).filter(n => n !== t.name).map(n => byName.get(n)!).filter(o => o && level(o.hl));
const inScope = (sc: Scope, unit: number, topic: string, name?: string) =>
  sc.names ? !!name && sc.names.includes(name) : sc.topic ? topic === sc.topic : unit === sc.unit;
const shuffle = <T>(a: T[]) => a.map(v => [Math.random(), v] as const).sort((x, y) => x[0] - y[0]).map(x => x[1]);
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const ratio = (r?: [number, number]) => (r && r[1] ? r[0] / r[1] : 0);

function candidates(sc: Scope) {
  const ts = TEMPLATES.filter(t => inScope(sc, t.unit, t.topic, t.name));
  // weakest first, with enough chance in it that two sessions are not the same
  const weak = <T>(list: T[], score: (v: T) => number) => list.map(v => [score(v) + Math.random() * 0.35, v] as const).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  return {
    draw: weak(ts.filter(drawable), t => store.draw[t.name] ?? 0),
    rec: weak(ts.filter(t => drawable(t) && lookalikes(t).length >= 2), t => ratio(store.rec[t.name])),
    calc: sc.names ? [] : weak(CALCS.filter(c => level(c.hl) && inScope(sc, c.unit, c.topic)), c => ratio(store.calc[c.id])),
  };
}
function build(sc: Scope, n = 8, only?: Kind[]): Q[] {
  const c = candidates(sc), qs: Q[] = [];
  const order = (['draw', 'rec', 'draw', 'calc', 'draw', 'rec'] as Kind[]).filter(k => (only ? only.includes(k) : store.kinds[k]));
  for (let i = 0, idle = 0; qs.length < n && idle < order.length; i++) {
    const k = order[i % order.length];
    if (k === 'draw' && c.draw.length) {
      const t = c.draw.shift()!, ask = pick(BANK[t.name].ask);
      qs.push({ kind: 'draw', t, ask, marks: ask.startsWith('Using') ? 4 : 2 });
    } else if (k === 'rec' && c.rec.length) {
      const t = c.rec.pop()!, form = Math.random() < 0.5 ? 'pick' : 'name';
      qs.push({ kind: 'rec', t, form, ask: pick(BANK[t.name].ask), options: shuffle([t, ...shuffle(lookalikes(t)).slice(0, 3)]) });
    } else if (k === 'calc' && c.calc.length) {
      const calc = c.calc.shift()!;
      qs.push({ kind: 'calc', c: calc, item: calc.make() });
    } else { idle++; continue; }
    idle = 0;
  }
  return qs;
}

// ---------------------------------------------------------------- small pieces

const TICK = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>', PART = '<svg viewBox="0 0 24 24"><path d="M6 12h12"/></svg>';
const mark = (ok: number) => h('i', { class: 'l-mark ' + (ok >= 1 ? 'yes' : ok > 0 ? 'half' : 'no'), html: ok >= 1 ? TICK : ok > 0 ? PART : icons.close });
const info = (html: string) => h('span', { class: 'info', tabIndex: 0, role: 'note', 'aria-label': 'More information' }, 'i', h('span', { class: 'note', html }));
const esc = (t: string) => t.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
/** What to write, and where marks are usually lost: kept in one note so the feedback itself stays short. */
const explain = (why: string, trap?: string) => info(esc(why) + (trap ? `<br><br><b>Where marks are lost</b> — ${esc(trap)}` : ''));
const pctOf = (x: number) => `${Math.round(x * 100)}%`;

/** A diagram as a picture, framed on everything in it (labels included) once it is on the page. */
function picture(shapes: Shape[], cls = 'l-pic'): SVGSVGElement {
  const doc: Doc = { ...blankDoc(), shapes }, g = el('g');
  for (const s of shapes) g.append(renderShape(s, doc, false));
  const svg = el('svg', { class: cls, 'font-family': fontFamily(doc), viewBox: '-70 -40 500 420', 'aria-hidden': 'true' }, g);
  const frame = (tries = 0) => {
    if (!svg.isConnected) { if (tries < 20) requestAnimationFrame(() => frame(tries + 1)); return; }
    const b = g.getBBox();
    if (b.width) svg.setAttribute('viewBox', `${b.x - 12} ${b.y - 12} ${b.width + 24} ${b.height + 24}`);
  };
  requestAnimationFrame(() => frame());
  return svg;
}
/** For "which diagram is this?" questions: captions that name the answer are taken off, the curves keep their labels. */
const GIVEAWAY = /shortage|surplus|gap|unemploy|imports|exports|welfare|loss|gain|revenue|subsid|tax|tariff|quota|profit|depreciation|appreciation|elastic|ped|pes/i;
const scrub = (shapes: Shape[]): Shape[] => shapes
  .filter(s => !(s.type === 'text' && GIVEAWAY.test(s.text)))
  .map(s => (s.type === 'area' ? { ...s, label: '' } : (s.type === 'line' || s.type === 'curve') && /\+/.test(s.label) ? { ...s, label: s.label.replace(/\s*\+.*$/, '′') } : s));

/** The letter used under a dashed line, taken from what the learner called the axis. */
function tickOf(title: string, fallback: string): string {
  const t = title.trim();
  if (!t || t === '?') return fallback;
  const m = /\(([^)]{1,4})\)\s*$/.exec(t);
  if (m) return m[1];
  if (t.length <= 3) return t;
  const c = t.toLowerCase();
  for (const [re, v] of [[/price level/, 'PL'], [/real (gdp|output|national|income)|national (income|output)/, 'Y'], [/wage/, 'W'], [/interest/, 'i'], [/exchange|price of| per |\//, 'e'], [/inflation/, 'π'], [/unemployment/, 'U'], [/quantity|labou?r|output/, 'Q'], [/price|cost|revenue|benefit/, 'P']] as [RegExp, string][])
    if (re.test(c)) return v;
  return fallback;
}

// ---------------------------------------------------------------- screens

export function initLearn(api: { fit: () => void }) {
  const app = document.getElementById('app')!;
  const board = app.appendChild(h('div', { id: 'learn-board' }));
  const card = app.appendChild(h('div', { id: 'learn-card' }));
  const player = createPlayer();
  let ses: Session | null = null;
  const open: Record<string, boolean> = {};
  const entries = new Map(TEMPLATES.map(t => [t, entry(t, UNITS.find(u => u.n === t.unit)!.title)]));
  const calcEntries = new Map(CALCS.map(c => [c, entry({ name: `${c.title} calculation calculate`, topic: c.topic, unit: c.unit, hl: c.hl, build: () => [] }, '')]));
  let query = '';
  const bareAxes = (w = 360, hh = 300): AxesShape => ({ id: 'axes', stroke: '#0f172a', width: 2, dash: 'solid', fontSize: 16, type: 'axes', x: 0, y: 300, w, h: hh, xLabel: '?', yLabel: '?', origin: '0', xTick: 'Q', yTick: 'P' });

  const canvas = (shapes: Shape[]) => practice({ ...blankDoc(), name: 'Practice', grid: false, snapGrid: false, shapes });
  /** which of the two surfaces is up: the board (chooser, recognise, calculate, summary) or the card beside the canvas (draw) */
  function surface(which: 'board' | 'card') {
    player.stop();
    document.body.classList.toggle('learn-board', which === 'board');
    board.classList.toggle('show', which === 'board');
    card.classList.toggle('show', which === 'card');
    card.classList.remove('min');
  }
  const head = (onBack: () => void, ...extra: Node[]) => {
    const s = ses!;
    return h('div', { class: 'l-head' },
      h('button', { type: 'button', class: 'icon', html: icons.left, 'aria-label': 'Back to topics', 'data-tip': 'Topics', onclick: onBack }),
      h('div', { class: 'l-step' }, h('b', {}, `Question ${s.i + 1}`), ` of ${s.qs.length}`),
      h('div', { class: 'l-dots' }, ...s.qs.map((_, i) => h('i', { class: i < s.i ? (s.scores[i] === null ? 'skip' : s.scores[i]! >= MASTERED ? 'yes' : s.scores[i]! >= 0.5 ? 'half' : 'no') : i === s.i ? 'now' : '' }))),
      ...extra);
  };
  const nextLabel = () => (ses!.i === ses!.qs.length - 1 ? 'Finish' : 'Next question');
  function next() {
    const s = ses!;
    S.ghost = null;
    if (++s.i >= s.qs.length) return summary();
    showQ();
  }
  function start(scope: Scope, only?: Kind[]) {
    run(scope, build(scope, 8, only), () => start(scope, only));
  }
  function run(scope: Scope, qs: Q[], again: () => void) {
    if (!qs.length) return;
    ses = { scope, qs, i: 0, scores: qs.map(() => null), again };
    showQ();
  }
  const one = (t: Template) => start({ title: t.name, names: [t.name] }, ['draw']);
  const oneCalc = (c: Calc) => run({ title: c.title }, [{ kind: 'calc', c, item: c.make() }], () => oneCalc(c));
  function showQ() {
    const q = ses!.qs[ses!.i];
    if (q.kind === 'draw') drawQ(q); else { canvas([]); surface('board'); board.scrollTop = 0; (q.kind === 'rec' ? recQ : calcQ)(q as never); }
  }

  // ---- chooser
  function home() {
    ses = null;
    canvas([]);
    surface('board');
    const chip = (k: Kind, label: string, note: string) => h('button', {
      type: 'button', class: 'l-chip' + (store.kinds[k] ? ' on' : ''), 'data-tip': note,
      onclick: () => { store.kinds[k] = !store.kinds[k]; if (!Object.values(store.kinds).some(Boolean)) store.kinds[k] = true; save(); home(); },
    }, h('i', { html: TICK }), label);
    const lvl = h('div', { class: 'seg' }, ...(['SL', 'HL'] as const).map(l => h('button', { type: 'button', class: store.level === l ? 'on' : '', textContent: l, onclick: () => { store.level = l; save(); home(); } })));
    const count = (sc: Scope) => { const c = candidates(sc); return (store.kinds.draw ? c.draw.length : 0) + (store.kinds.rec && !store.kinds.draw ? c.rec.length : 0) + (store.kinds.calc ? c.calc.length : 0); };
    const done = (sc: Scope) => {
      const c = candidates(sc);
      const all = [...(store.kinds.draw || store.kinds.rec ? c.draw.map(t => (store.draw[t.name] ?? 0) >= MASTERED || ratio(store.rec[t.name]) >= 0.99) : []), ...(store.kinds.calc ? c.calc.map(k => (store.calc[k.id]?.[0] ?? 0) > 0) : [])];
      return { n: all.filter(Boolean).length, of: all.length };
    };
    const meter = (sc: Scope) => { const d = done(sc); return h('span', { class: 'l-meter', 'aria-label': `${d.n} of ${d.of} mastered` }, h('i', {}, h('b', { style: `width:${d.of ? (d.n / d.of) * 100 : 0}%` })), h('span', {}, `${d.n}/${d.of}`)); };
    const row = (sc: Scope, label: string, strong = false) => {
      const n = count(sc);
      return n ? h('button', { type: 'button', class: 'l-row' + (strong ? ' strong' : ''), onclick: () => start(sc) }, h('span', { class: 'l-row-t' }, label), meter(sc), h('span', { class: 'chev', html: icons.right })) : null;
    };
    // a single diagram or calculation, with the best result so far
    const badge = (hl: boolean) => (hl ? h('b', { class: 'l-hl' }, 'HL') : null);
    const best = (v: number | undefined) => h('span', { class: 'l-best' + (v === undefined ? '' : v >= MASTERED ? ' yes' : v >= 0.5 ? ' half' : ' no') }, v === undefined ? '' : pctOf(v));
    const item = (t: Template) => h('button', { type: 'button', class: 'l-row item', onclick: () => one(t) }, h('span', { class: 'l-row-t' }, t.name, badge(t.hl)), best(store.draw[t.name]), h('span', { class: 'chev', html: icons.right }));
    const calcItem = (c: Calc) => h('button', { type: 'button', class: 'l-row item', onclick: () => oneCalc(c) }, h('span', { class: 'l-row-t' }, h('span', { class: 'l-calc' }, '∑'), c.title, badge(c.hl)), best(store.calc[c.id] ? ratio(store.calc[c.id]) : undefined), h('span', { class: 'chev', html: icons.right }));
    const topicBlock = (t: string) => {
      const ds = TEMPLATES.filter(x => x.topic === t && drawable(x)), cs = CALCS.filter(c => c.topic === t && level(c.hl));
      if (!ds.length && !cs.length) return null;
      const sc: Scope = { title: t, topic: t }, key = 't' + t;
      const block = h('div', { class: 'l-topic' + (open[key] ? ' open' : '') },
        h('button', { type: 'button', class: 'l-row', 'aria-expanded': String(!!open[key]), onclick: () => { open[key] = !open[key]; block.classList.toggle('open', open[key]); if (open[key]) unfold(block.lastElementChild as HTMLElement); } }, h('span', { class: 'l-row-t' }, t), meter(sc), h('span', { class: 'chev', html: icons.right })),
        h('div', { class: 'l-sub' }, row(sc, 'Mixed questions on this topic', true), ...ds.map(item), ...cs.map(calcItem)));
      return block;
    };
    const units = h('div', { class: 'l-units' });
    const list = () => {
      const hit = matcher(query);
      if (hit) {
        const ds = TEMPLATES.filter(t => drawable(t) && hit(entries.get(t)!));
        const cs = CALCS.filter(c => level(c.hl) && hit(calcEntries.get(c)!));
        units.replaceChildren(...(ds.length || cs.length ? [...ds.map(item), ...cs.map(calcItem)] : [h('p', { class: 'presets-none' }, 'Nothing matches — try “tax”, “AD” or “monopoly”')]));
        return;
      }
      units.replaceChildren(...UNITS.map(u => {
        const topics = [...new Set([...TEMPLATES.filter(t => t.unit === u.n).map(t => t.topic), ...CALCS.filter(c => c.unit === u.n).map(c => c.topic)])].sort((a, b) => parseFloat(a.slice(2)) - parseFloat(b.slice(2)));
        const rows = topics.map(topicBlock).filter(Boolean);
        if (!rows.length) return '';
        const d = done({ title: '', unit: u.n });
        const unit = h('div', { class: 'unit' + (open[u.n] ? ' open' : '') },
          h('button', { type: 'button', class: 'unit-head', onclick: () => { open[u.n] = !open[u.n]; unit.classList.toggle('open', open[u.n]); if (open[u.n]) { const b = unit.lastElementChild as HTMLElement; unfold(b, b.firstElementChild as HTMLElement); } } },
            h('span', { class: 'unit-n' }, String(u.n)), h('span', { class: 'unit-title' }, u.title), h('span', { class: 'unit-count' }, `${d.n} / ${d.of}`), h('span', { class: 'chev', html: icons.right })),
          h('div', { class: 'unit-body' }, h('div', { class: 'unit-in' }, row({ title: `Unit ${u.n} · ${u.title}`, unit: u.n }, 'Mixed questions from the whole unit', true), ...rows)));
        return unit;
      }));
    };
    const find = h('input', { type: 'search', class: 'presets-search', placeholder: 'Find a diagram — demand, tariff, AD/AS…', value: query, spellcheck: false, 'aria-label': 'Find a diagram', oninput: () => { query = find.value; list(); } });
    board.replaceChildren(h('div', { class: 'l-home' },
      h('div', { class: 'l-top' },
        h('h1', {}, 'Learn the diagrams', info('Choose a unit, a topic or a single diagram and you get questions on it.<br><br><b>Draw</b> — you get bare axes and draw the diagram yourself: titles, curves, points, shading. It is marked the way an examiner marks it, and you see what was missing and why.<br><b>Recognise</b> — pick the right diagram for a question.<br><b>Calculate</b> — exam-style calculations with new numbers every time.<br><br>The questions follow the wording of IB papers; your progress is kept on this device.')),
        lvl),
      h('div', { class: 'l-chips' }, chip('draw', 'Draw', 'Draw the diagram from bare axes'), chip('rec', 'Recognise', 'Choose the right diagram'), chip('calc', 'Calculate', store.level === 'HL' ? 'Paper 3 style calculations' : 'Calculations')),
      h('h3', { class: 'l-sec' }, 'Examples', info('Watch a diagram being drawn: the pointer picks each tool and shows the clicks and drags, on the real canvas. Then draw it yourself.')),
      h('div', { class: 'l-demos' }, ...DEMOS.map((d, i) => h('button', { type: 'button', class: 'l-demo', onclick: () => demoQ(d) },
        picture(byName.get(d.name)!.build(0, 300)), h('span', { class: 'l-play', html: '<svg viewBox="0 0 24 24"><path d="M8.5 6.5v11l9-5.500z"/></svg>' }), h('b', {}, d.title)))),
      h('h3', { class: 'l-sec' }, 'Practise', info('Open a unit, then a topic. Start a mixed set, or pick one diagram or calculation to practise by itself.')),
      h('label', { class: 'presets-find l-find' }, h('span', { html: icons.search }), find),
      units));
    list();
  }

  // ---- worked example: the pointer draws the diagram
  function demoQ(d: Demo) {
    ses = null;
    surface('card');
    setTool('select');
    const steps = h('ol', { class: 'l-steps' }, ...d.steps.map(s => h('li', {}, h('i', { html: TICK }), h('span', {}, s.say))));
    const again = h('button', { type: 'button', class: 'l-ghost', textContent: 'Watch again', onclick: () => play() });
    const fold = h('button', { type: 'button', class: 'icon l-fold', html: icons.right, 'aria-label': 'Fold the steps away', onclick: () => { card.classList.toggle('min'); if (innerWidth <= 600) api.fit(); } });
    card.replaceChildren(
      h('div', { class: 'l-head' },
        h('button', { type: 'button', class: 'icon', html: icons.left, 'aria-label': 'Back to topics', 'data-tip': 'Topics', onclick: home }),
        h('div', { class: 'l-step' }, h('b', {}, 'Example'), ` · ${d.title}`), h('div', { class: 'l-dots' }), fold),
      h('div', { class: 'l-body' }, steps,
        h('div', { class: 'l-actions' },
          h('button', { type: 'button', class: 'primary big', textContent: 'Try it yourself', onclick: () => one(byName.get(d.name)!) }),
          again)));
    const play = () => {
      player.stop();
      canvas([bareAxes()]);
      api.fit();
      void player.play(d, i => {
        if (i === 1) api.fit();   // the axis titles are in: make room for them
        [...steps.children].forEach((li, k) => { li.classList.toggle('done', k < i); li.classList.toggle('now', k === i); });
      });
    };
    play();
  }

  // ---- draw
  function drawQ(q: Q & { kind: 'draw' }) {
    const model = q.t.build(0, 300), entry = BANK[q.t.name], ref = model.find(s => s.type === 'axes') as AxesShape;
    surface('card');
    canvas([bareAxes(ref?.w, ref?.h)]);
    setTool('select');
    const body = h('div', { class: 'l-body' });
    const fold = h('button', { type: 'button', class: 'icon l-fold', html: icons.right, 'aria-label': 'Fold the question away', onclick: () => { card.classList.toggle('min'); if (innerWidth <= 600) api.fit(); } });
    card.replaceChildren(head(home, fold), body);

    const ask = () => [
      h('div', { class: 'l-tags' }, h('span', {}, q.t.topic), h('span', { class: 'l-marks' }, `${q.marks} marks`)),
      h('p', { class: 'l-ask' }, q.ask),
    ];
    const question = () => {
      S.ghost = null; emit('draw');
      body.replaceChildren(...ask(),
        h('div', { class: 'l-how' }, 'How to draw it', info('The axes are given; everything else is yours.<br><br><b>Axis titles</b> — double-click a <code>?</code> and type.<br><b>Curves</b> — Line <code>L</code> or Curve <code>C</code>, then press <code>Enter</code> and type the label (<code>S_1</code> gives S<sub>1</sub>).<br><b>Points</b> — Point <code>P</code> on a crossing adds the dashed lines and their labels.<br><b>Shading</b> — Fill <code>F</code> inside a closed region, then name it.<br><b>Captions</b> — Text <code>T</code>, for example “shortage”.<br><br>Size and exact position do not matter: the marking looks at what is labelled, how the curves lie and where points and areas sit.')),
        h('div', { class: 'l-actions' },
          h('button', { type: 'button', class: 'primary big', textContent: 'Check my diagram', onclick: check }),
          h('button', { type: 'button', class: 'l-ghost', textContent: 'Skip', onclick: next })));
    };
    function check() {
      setSel([]);
      const res = grade(model, S.doc.shapes), s = ses!;
      s.scores[s.i] = Math.max(s.scores[s.i] ?? 0, res.score);
      store.draw[q.t.name] = Math.max(store.draw[q.t.name] ?? 0, res.score);
      save();
      card.classList.remove('min');
      card.replaceChildren(head(home, fold), body);
      const over = h('input', { type: 'checkbox', onchange: () => { S.ghost = over.checked ? model : null; emit('draw'); } });
      body.replaceChildren(...ask(), ...verdict(res, q.marks),
        h('h3', {}, 'Model answer', explain(entry.why, entry.trap)),
        h('div', { class: 'l-model' }, picture(model)),
        h('label', { class: 'l-over' }, h('span', {}, 'Over my diagram'), h('span', { class: 'switch' }, over, h('i', {}))),
        h('div', { class: 'l-actions' },
          h('button', { type: 'button', class: 'primary big', textContent: nextLabel(), onclick: next }),
          h('button', { type: 'button', class: 'l-ghost', textContent: 'Try again', onclick: question })));
      body.scrollTop = 0;
    }
    question();
    api.fit();
  }
  function verdict(res: Result, marks: number): Node[] {
    const tone = res.score >= MASTERED ? 'yes' : res.score >= 0.5 ? 'half' : 'no';
    // one line per check; how to fix a miss waits in its note
    return [
      h('div', { class: 'l-score ' + tone },
        h('div', { class: 'l-pct' }, pctOf(res.score)),
        h('b', {}, `${res.marks} of 2 marks`),
        info(res.verdict + (marks === 4 ? '<br><br>These 2 marks are for the diagram; the other 2 are for the explanation.' : ''))),
      h('ul', { class: 'l-checks' }, ...res.checks.map(c => h('li', { class: c.ok === 1 ? 'ok' : '' }, mark(c.ok), h('span', { html: c.title }), c.why ? info(c.why) : null))),
    ];
  }

  // ---- recognise
  function recQ(q: Q & { kind: 'rec' }) {
    const entry = BANK[q.t.name];
    let chosen: Template | null = null;
    const render = () => {
      const state = (o: Template) => (chosen ? (o === q.t ? ' right' : o === chosen ? ' wrong' : ' dim') : '');
      const choose = (o: Template) => () => {
        if (chosen) return;
        chosen = o;
        ses!.scores[ses!.i] = o === q.t ? 1 : 0;
        tally(store.rec, q.t.name, o === q.t);
        render();
      };
      const options = q.form === 'pick'
        ? h('div', { class: 'l-opts pics' }, ...q.options.map((o, i) => h('button', { type: 'button', class: 'l-opt' + state(o), disabled: !!chosen, onclick: choose(o) },
          h('span', { class: 'l-letter' }, 'ABCD'[i]), picture(scrub(o.build(0, 300))), chosen ? h('span', { class: 'l-name' }, o.name) : null)))
        : h('div', { class: 'l-opts' }, ...q.options.map((o, i) => h('button', { type: 'button', class: 'l-opt text' + state(o), disabled: !!chosen, onclick: choose(o) }, h('span', { class: 'l-letter' }, 'ABCD'[i]), h('span', {}, o.name))));
      board.replaceChildren(h('div', { class: 'l-sheet' + (q.form === 'pick' ? ' wide' : '') },
        head(home),
        h('div', { class: 'l-tags' }, h('span', {}, q.t.topic), h('span', { class: 'l-marks' }, 'Recognise')),
        ...(q.form === 'pick'
          ? [h('p', { class: 'l-lead' }, 'Which diagram would you draw to answer this question?'), h('p', { class: 'l-ask quote' }, q.ask)]
          : [h('p', { class: 'l-lead' }, 'What does this diagram show?'), h('div', { class: 'l-model big' }, picture(chosen ? q.t.build(0, 300) : scrub(q.t.build(0, 300))))]),
        options,
        chosen ? h('div', { class: 'l-after' },
          h('div', { class: 'l-score ' + (chosen === q.t ? 'yes' : 'no') }, mark(chosen === q.t ? 1 : 0), h('b', {}, chosen === q.t ? 'Correct' : q.t.name), explain(entry.why, entry.trap)),
          h('div', { class: 'l-actions' }, h('button', { type: 'button', class: 'primary big', textContent: nextLabel(), onclick: next }))) : h('div', { class: 'l-actions' }, h('button', { type: 'button', class: 'l-ghost', textContent: 'Skip', onclick: next }))));
    };
    render();
  }

  // ---- calculate
  function calcQ(q: Q & { kind: 'calc' }) {
    const it = q.item, inputs: HTMLInputElement[] = [];
    let checked = false;
    const total = it.parts.reduce((s, p) => s + p.marks, 0);
    const check = () => {
      if (checked) return;
      if (inputs.every(i => !i.value.trim())) return inputs[0].focus();
      checked = true;
      const got = it.parts.reduce((s, p, i) => s + (right(p, inputs[i].value) ? p.marks : 0), 0);
      ses!.scores[ses!.i] = got / total;
      tally(store.calc, q.c.id, got === total);
      render(got);
    };
    const render = (got = 0) => {
      const vals = inputs.map(i => i.value);
      inputs.length = 0;
      board.replaceChildren(h('div', { class: 'l-sheet' + (it.figure ? ' wide' : '') },
        head(home),
        h('div', { class: 'l-tags' }, h('span', {}, q.c.topic), q.c.hl ? h('span', { class: 'l-marks' }, 'HL') : null, h('span', { class: 'l-marks' }, `${total} marks`)),
        h('div', { class: it.figure ? 'l-split' : '' },
          h('div', {},
            h('p', { class: 'l-ask' }, it.intro),
            it.table ? h('div', { class: 'l-table' }, h('table', {}, h('thead', {}, h('tr', {}, ...it.table.head.map(c => h('th', {}, c)))), h('tbody', {}, ...it.table.rows.map(r => h('tr', {}, ...r.map((c, i) => h(i ? 'td' : 'th', {}, String(c)))))))) : null,
            it.figure ? h('div', { class: 'l-model fig' }, picture(it.figure)) : null),
          h('div', { class: 'l-parts' },
            ...it.parts.map((p, i) => {
              const ok = checked ? right(p, vals[i] ?? '') : null;
              const input = h('input', { type: 'text', inputMode: 'decimal', autocomplete: 'off', spellcheck: false, value: vals[i] ?? '', disabled: checked, 'aria-label': `Answer to part ${'abcdef'[i]}`, onkeydown: (e: Event) => { if ((e as KeyboardEvent).key === 'Enter') { e.stopPropagation(); if (i < it.parts.length - 1) inputs[i + 1].focus(); else check(); } } });
              inputs.push(input);
              return h('div', { class: 'l-part' + (checked ? (ok ? ' right' : ' wrong') : '') },
                h('p', {}, h('b', {}, `(${'abcdef'[i]}) `), p.ask, h('span', { class: 'l-m' }, ` [${p.marks}]`)),
                h('div', { class: 'l-answer' }, p.pre ? h('span', {}, p.pre.trim()) : null, input, p.post ? h('span', {}, p.post) : null, checked ? mark(ok ? 1 : 0) : null, checked && ok ? info(p.work.join('<br>')) : null),
                checked && !ok ? h('div', { class: 'l-work' }, ...p.work.map(w => h('div', { html: w }))) : null);
            }),
            checked ? h('div', { class: 'l-score ' + (got === total ? 'yes' : got ? 'half' : 'no') }, h('div', { class: 'l-pct' }, `${got}/${total}`), h('b', {}, got === total ? 'All correct' : 'Compare the working'), info('In the exam a correct answer with no working earns only 1 of 2 marks, and a “change” needs its direction.' + (it.tip ? `<br><br><b>Where marks are lost</b> — ${esc(it.tip)}` : ''))) : null,
            h('div', { class: 'l-actions' },
              checked ? h('button', { type: 'button', class: 'primary big', textContent: nextLabel(), onclick: next }) : h('button', { type: 'button', class: 'primary big', textContent: 'Check answers', onclick: check }),
              checked ? h('button', { type: 'button', class: 'l-ghost', textContent: 'Same question, new numbers', onclick: () => { q.item = q.c.make(); calcQ(q); } }) : h('button', { type: 'button', class: 'l-ghost', textContent: 'Skip', onclick: next }))))));
      if (!checked && matchMedia('(pointer: fine)').matches) inputs[0]?.focus({ preventScroll: true });
    };
    render();
  }

  // ---- end of a set
  function summary() {
    const s = ses!, seen = s.scores.filter(x => x !== null) as number[], avg = seen.length ? seen.reduce((a, b) => a + b, 0) / seen.length : 0;
    canvas([]);
    surface('board');
    const label = (q: Q) => (q.kind === 'calc' ? q.c.title : q.t.name), kind = { draw: 'Draw', rec: 'Recognise', calc: 'Calculate' };
    board.replaceChildren(h('div', { class: 'l-sheet' },
      h('div', { class: 'l-tags' }, h('span', {}, s.scope.title)),
      h('div', { class: 'l-score ' + (avg >= MASTERED ? 'yes' : avg >= 0.5 ? 'half' : 'no') }, h('div', { class: 'l-pct' }, seen.length ? pctOf(avg) : '–'),
        h('div', {}, h('b', {}, !seen.length ? 'Nothing answered this time' : avg >= MASTERED ? 'Strong set' : avg >= 0.5 ? 'Getting there' : 'Worth another round'), seen.length < s.qs.length ? h('small', {}, `${seen.length} of ${s.qs.length} answered`) : null)),
      h('ul', { class: 'l-checks sum' }, ...s.qs.map((q, i) => h('li', {}, s.scores[i] === null ? h('i', { class: 'l-mark skip', html: PART }) : mark(s.scores[i]! >= MASTERED ? 1 : s.scores[i]! >= 0.5 ? 0.5 : 0),
        h('div', {}, h('span', {}, label(q)), h('small', {}, kind[q.kind] + (s.scores[i] === null ? ' · skipped' : ` · ${pctOf(s.scores[i]!)}`))))),
      ),
      h('div', { class: 'l-actions' },
        h('button', { type: 'button', class: 'primary big', textContent: s.qs.length > 1 ? 'Another set on this' : 'Once more', onclick: s.again }),
        h('button', { type: 'button', class: 'l-ghost', textContent: 'Back to topics', onclick: home }))));
  }

  // ---- entering and leaving
  on('mode', () => {
    if (S.mode === 'learn') home();
    else {
      ses = null;
      player.stop();
      board.classList.remove('show'); card.classList.remove('show');
      document.body.classList.remove('learn-board');
      practice(null);
    }
  });
  // dashed lines take their letters from the axis titles the learner typed
  on('history', () => {
    if (S.mode !== 'learn') return;
    const ax = S.doc.shapes.find(s => s.type === 'axes') as AxesShape | undefined;
    if (ax) { ax.xTick = tickOf(ax.xLabel, 'Q'); ax.yTick = tickOf(ax.yLabel, 'P'); }
  });
  window.addEventListener('keydown', e => { if (e.key === 'Escape' && S.mode === 'learn' && board.classList.contains('show') && !ses) setMode('draw'); });
}
