import type { AreaShape, AxesShape, CurveShape, LineShape, PointShape, Pt, Shape } from '../types';
import { INK, S, base, commit, emit, nextFill, setSel, setTool, type Tool } from '../state';
import { labelPos } from '../render';
import { clamp, dist, polyInts, sampleSpline } from '../geometry';
import { bucket } from '../fill';
import { h } from '../ui';

/**
 * Worked examples: the app's own cursor picks the tools and draws a diagram step by step, on the real canvas,
 * producing exactly what the same clicks and drags would. Positions are in the axes' own coordinates (x right, y up, 360 × 300).
 */
type XY = [number, number];
export interface Driver {
  tool(t: Tool): Promise<void>;
  /** double-click an axis title and type it */
  title(key: 'xLabel' | 'yLabel', text: string): Promise<void>;
  /** drag with the Line, Arrow or Curve tool, then (optionally) press Enter and type the label */
  drag(a: XY, b: XY, label?: string): Promise<void>;
  /** click with the Point tool: on the crossing of two labelled curves, or at a position */
  point(at: XY | [string, string]): Promise<void>;
  /** double-click a point's axis label and retype it */
  rename(n: number, key: 'xLabel' | 'yLabel', text: string): Promise<void>;
  /** click inside a closed region with the Fill tool and name the area */
  fill(p: XY, label: string): Promise<void>;
  pause(ms: number): Promise<void>;
}
export interface Demo { name: string; title: string; blurb: string; steps: { say: string; run: (d: Driver) => Promise<void> }[] }

export const DEMOS: Demo[] = [
  {
    name: 'Market equilibrium', title: 'Market equilibrium', blurb: 'The basics: axis titles, straight lines, labels and a marked point.',
    steps: [
      { say: 'Double-click a “?” to name each axis', run: async d => { await d.title('yLabel', 'Price (P)'); await d.title('xLabel', 'Quantity (Q)'); } },
      { say: 'Line tool (L): drag to draw the demand curve', run: async d => { await d.tool('line'); await d.drag([50, 260], [290, 50]); } },
      { say: 'Press Enter and type its label', run: async d => { await d.drag([50, 260], [290, 50], 'D'); } },
      { say: 'Same again for supply', run: async d => { await d.drag([50, 50], [290, 260], 'S'); } },
      { say: 'Point tool (P): click the crossing — dashed lines and labels come with it', run: async d => { await d.tool('point'); await d.point(['D', 'S']); } },
      { say: 'Double-click any label to rename it: Q_e gives Qₑ', run: async d => { await d.tool('select'); await d.rename(0, 'xLabel', 'Q_e'); await d.rename(0, 'yLabel', 'P_e'); } },
    ],
  },
  {
    name: 'Consumer and producer surplus', title: 'Consumer and producer surplus', blurb: 'Shading: the Fill tool colours a closed region in one click.',
    steps: [
      { say: 'Name the axes', run: async d => { await d.title('yLabel', 'Price (P)'); await d.title('xLabel', 'Quantity (Q)'); } },
      { say: 'Draw demand and supply from the price axis', run: async d => { await d.tool('line'); await d.drag([0, 280], [300, 30], 'D'); await d.drag([0, 30], [300, 280], 'S'); } },
      { say: 'Mark the equilibrium with the Point tool', run: async d => { await d.tool('point'); await d.point(['D', 'S']); } },
      { say: 'Fill tool (F): click inside a closed region to shade it', run: async d => { await d.tool('fill'); await d.fill([38, 205], 'Consumer surplus'); } },
      { say: 'Each new area gets its own colour — name it straight away', run: async d => { await d.fill([38, 105], 'Producer surplus'); await d.tool('select'); } },
    ],
  },
  {
    name: 'Demand-pull inflation', title: 'Demand-pull inflation (AD/AS)', blurb: 'Curves, a shift and an arrow — with macro axis titles.',
    steps: [
      { say: 'Macro axes: price level and real GDP, never P and Q', run: async d => { await d.title('yLabel', 'Price level (PL)'); await d.title('xLabel', 'Real GDP (Y)'); } },
      { say: 'Curve tool (C): drag for a smooth curve', run: async d => { await d.tool('curve'); await d.drag([40, 250], [250, 50], 'AD_1'); } },
      { say: 'Short-run aggregate supply slopes upward', run: async d => { await d.drag([40, 60], [310, 240], 'SRAS'); } },
      { say: 'A shift is a second curve: AD₂ to the right of AD₁', run: async d => { await d.drag([110, 270], [320, 70], 'AD_2'); } },
      { say: 'Arrow tool (W): show the direction of the shift', run: async d => { await d.tool('arrow'); await d.drag([84, 190], [126, 190]); } },
      { say: 'Mark both equilibria: the price level and real GDP rise', run: async d => { await d.tool('point'); await d.point(['AD_1', 'SRAS']); await d.point(['AD_2', 'SRAS']); await d.tool('select'); } },
    ],
  },
];

class Stopped extends Error {}
/** How fast an example plays: 1 is the teaching pace (the feature video runs them faster). */
export const pace = { k: 1 };
const ARROW = '<svg viewBox="0 0 24 24"><path d="M4.5 2.5l15 8-6.6 2-2.4 6.6z"/></svg>';

export function createPlayer() {
  const app = document.getElementById('app')!, stage = document.getElementById('stage')!;
  const shield = app.appendChild(h('div', { id: 'demo-shield' }));
  const cap = app.appendChild(h('div', { id: 'demo-cap' }));
  const cur = app.appendChild(h('div', { id: 'demo-cursor', html: ARROW }));
  let run = 0, pos: Pt = { x: 0, y: 0 };

  const show = (on: boolean) => { document.body.classList.toggle('demo', on); for (const e of [shield, cap, cur]) e.classList.toggle('show', on); };
  const put = (p: Pt) => { pos = p; cur.style.transform = `translate(${p.x}px, ${p.y}px)`; };
  const page = (p: Pt): Pt => { const r = stage.getBoundingClientRect(); return { x: r.left + (p.x - S.view.x) * S.view.k, y: r.top + (p.y - S.view.y) * S.view.k }; };
  const world = ([x, y]: XY): Pt => ({ x, y: 300 - y });
  const axes = () => S.doc.shapes.find(s => s.type === 'axes') as AxesShape;

  function driver(id: number): Driver {
    const alive = () => { if (id !== run) throw new Stopped(); };
    const pause = (ms: number) => new Promise<void>(r => setTimeout(r, ms / pace.k)).then(alive);
    /** moves the cursor; `each` is called with the eased progress so a shape can grow with it */
    const glide = (to: Pt, each?: (t: number) => void, ms?: number) => new Promise<void>((res, rej) => {
      const from = pos, dur = (ms ?? clamp(dist(from, to) * 1.7, 280, 950)) / pace.k, t0 = performance.now();
      const step = (now: number) => {
        if (id !== run) return rej(new Stopped());
        const t = Math.min(1, (now - t0) / dur), e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
        put({ x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e });
        each?.(e);
        if (t < 1) requestAnimationFrame(step); else res();
      };
      requestAnimationFrame(step);
    });
    const tap = async (twice = false) => {
      for (let i = 0; i < (twice ? 2 : 1); i++) {
        cur.classList.remove('tap'); void cur.offsetWidth; cur.classList.add('tap');
        await pause(twice ? 190 : 280);
      }
    };
    const type = async (s: Record<string, unknown>, key: string, text: string) => {
      s[key] = '';
      for (const ch of text) { s[key] = (s[key] as string) + ch; emit('draw'); emit('panel'); await pause(ch === ' ' ? 40 : 75); }
      commit();
      await pause(260);
    };
    const edit = async (s: Shape, key: string, text: string, dx = 0) => {
      const lp = labelPos(s, key, S.doc);
      if (lp) { await glide(page({ x: lp.x + dx, y: lp.y - s.fontSize * 0.3 })); await tap(true); }
      await type(s as unknown as Record<string, unknown>, key, text);
    };
    const polyOf = (label: string): Pt[] => {
      const s = S.doc.shapes.find(s => (s.type === 'line' || s.type === 'curve') && s.label === label) as LineShape | CurveShape | undefined;
      return !s ? [] : s.type === 'line' ? [{ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }] : sampleSpline(s.pts, 18);
    };
    let last: { a: XY; b: XY; s: LineShape | CurveShape } | null = null;

    return {
      pause,
      async tool(t) {
        if (S.tool === t) return;
        const b = document.querySelector(`#tools [data-tool="${t}"]`)?.getBoundingClientRect();
        if (b) { await glide({ x: b.left + b.width / 2, y: b.top + b.height / 2 }); await tap(); }
        setTool(t);
        await pause(220);
      },
      async title(key, text) {
        await edit(axes(), key, text, key === 'xLabel' ? -8 : 0);
      },
      async drag(a, b, label) {
        // a second call with the same ends labels the shape that was just drawn (the two halves of one step)
        if (!(last && last.a[0] === a[0] && last.a[1] === a[1] && last.b[0] === b[0] && last.b[1] === b[1])) {
          const A = world(a), B = world(b), curve = S.tool === 'curve';
          await glide(page(A));
          cur.classList.add('down');
          await pause(160);
          const s: LineShape | CurveShape = curve
            ? { ...base(), type: 'curve', pts: [A, A, A], label: '', labelAt: 'end', arrowStart: false, arrowEnd: false }
            : { ...base(), type: 'line', x1: A.x, y1: A.y, x2: A.x, y2: A.y, label: '', labelAt: 'end', arrowStart: false, arrowEnd: S.tool === 'arrow' };
          S.doc.shapes.push(s);
          await glide(page(B), e => {
            const p = { x: A.x + (B.x - A.x) * e, y: A.y + (B.y - A.y) * e };
            if (s.type === 'line') { s.x2 = p.x; s.y2 = p.y; }
            else {
              // the same gentle bow the Curve tool gives a drag
              const l = dist(A, p) || 1;
              let nx = -(p.y - A.y) / l, ny = (p.x - A.x) / l;
              if (-nx + ny < 0) { nx = -nx; ny = -ny; }
              s.pts = [A, { x: (A.x + p.x) / 2 + nx * l * 0.16, y: (A.y + p.y) / 2 + ny * l * 0.16 }, p];
            }
            emit('draw');
          }, clamp(dist(A, B) * 3.2, 500, 1300));
          cur.classList.remove('down');
          commit();
          setSel([s.id]);
          last = { a, b, s };
          await pause(350);
        }
        if (label && last) {
          await type(last.s as unknown as Record<string, unknown>, 'label', label);
          setSel([]);
          last = null;
        } else if (S.tool === 'arrow') { setSel([]); last = null; }
      },
      async point(at) {
        let p: Pt;
        if (typeof at[0] === 'string') {
          const hit = polyInts(polyOf(at[0]), polyOf(at[1] as string))[0];
          if (!hit) return;
          p = hit;
        } else p = world(at as XY);
        await glide(page(p));
        await tap();
        const ax = axes(), n = S.doc.shapes.filter(s => s.type === 'point').length + 1;
        const s: PointShape = { ...base(), width: 1.25, dash: 'dashed', type: 'point', x: p.x, y: p.y, r: 3.5, label: '', dropX: true, dropY: true, xLabel: `${ax.xTick}_${n}`, yLabel: `${ax.yTick}_${n}` };
        S.doc.shapes.push(s);
        commit();
        emit('draw');
        await pause(520);
      },
      async rename(n, key, text) {
        const s = S.doc.shapes.filter(s => s.type === 'point')[n];
        if (s) await edit(s, key, text);
      },
      async fill(p, label) {
        const w = world(p);
        await glide(page(w));
        await tap();
        const res = bucket(S.doc, w, { x: -90, y: -50, w: 540, h: 440 });
        if (!Array.isArray(res)) return;
        const s: AreaShape = { ...base(), stroke: INK, width: 0, dash: 'solid', type: 'area', pts: res, fill: nextFill(), fillOpacity: S.defaults.fillOpacity, label: '', pattern: 'solid', auto: true };
        S.doc.shapes.unshift(s);
        commit();
        setSel([s.id]);
        await pause(380);
        await type(s as unknown as Record<string, unknown>, 'label', label);
        setSel([]);
      },
    };
  }

  return {
    /** Plays an example on the current canvas; resolves true when it ran to the end, false when it was stopped. */
    async play(demo: Demo, onStep: (i: number) => void): Promise<boolean> {
      const id = ++run, d = driver(id);
      show(true);
      const r = stage.getBoundingClientRect();
      put({ x: r.left + r.width * 0.5, y: r.top + r.height * 0.82 });
      try {
        await d.pause(500);
        for (let i = 0; i < demo.steps.length; i++) {
          onStep(i);
          cap.textContent = demo.steps[i].say;
          cap.classList.remove('pop'); void cap.offsetWidth; cap.classList.add('pop');
          await d.pause(650);
          await demo.steps[i].run(d);
          await d.pause(500);
        }
        onStep(demo.steps.length);
        cap.textContent = 'That is the whole diagram — now try it yourself';
        cur.classList.remove('show');
        shield.classList.remove('show');
        return true;
      } catch (e) {
        if (!(e instanceof Stopped)) throw e;
        return false;
      }
    },
    stop() { run++; show(false); cur.classList.remove('down', 'tap'); },
    get playing() { return document.body.classList.contains('demo'); },
  };
}
