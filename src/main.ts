import '@fontsource-variable/inter';
import './style.css';
import type { AxesShape, Pt, Shape } from './types';
import {
  S, addShapes, base, canRedo, canUndo, closeDoc, commit, copySel, docIndex, docNames, duplicateSel, emit, find, group, loadSaved, mates, nudge, on, openDoc, paste, ungroup, withRiders,
  nextFill, pristine, redo, removeSel, revert, selected, setSel, setTool, switchDoc, undo, INK, type Tool,
} from './state';
import { el, fontFamily, labelPos, renderShape } from './render';
import {
  buildSnap, clamp, dist, findAxes, follow, handles, keyPoints, riders, nearestOnPolys, outline, polyInts, refPt, setHandle, simplify, translate, type SnapData,
} from './geometry';
import { bucket } from './fill';
import { initPanel, openExport } from './panel';
import { TEMPLATES, UNITS, emptyAxes, type Template } from './templates';
import { entry, matcher } from './search';
import { h, icons, toast, unfold } from './ui';
import { initLearn } from './learn/learn';

const svg = document.getElementById('canvas') as unknown as SVGSVGElement;
const stage = document.getElementById('stage')!;
const panelEl = document.getElementById('panel')!;
const defs = el('defs');
const gridRect = el('rect', { class: 'grid' });
const shapesG = el('g', { id: 'shapes' });
const modelG = el('g', { id: 'model' });
const overlayG = el('g', { id: 'overlay' });
svg.append(defs, gridRect, shapesG, modelG, overlayG);
/** fingers need bigger targets and a wider magnet than a mouse */
const coarse = matchMedia('(pointer: coarse)').matches;

// ---------------------------------------------------------------- tools

const TOOLS: ([Tool, string, string, string] | null)[] = [
  ['select', 'Select', 'V', ''],
  ['pan', 'Pan', 'H', 'Drag to move the canvas'],
  null,
  ['axes', 'Axes', 'A', 'Drag to draw axes, or click for a standard size'],
  ['line', 'Line', 'L', 'Drag to draw · hold Shift for straight angles'],
  ['curve', 'Curve', 'C', 'Drag for a quick curve — or click points and double-click to finish'],
  ['arrow', 'Arrow', 'W', 'Drag to draw an arrow'],
  ['point', 'Point + axis markers', 'P', 'Click a spot — it snaps to intersections and labels both axes'],
  ['text', 'Text', 'T', 'Click anywhere to type · P_1 makes a subscript'],
  null,
  ['rect', 'Rectangle', 'R', 'Drag to draw · hold Shift for a square'],
  ['ellipse', 'Ellipse', 'O', 'Drag to draw · hold Shift for a circle'],
  ['area', 'Shaded area', 'G', 'Click each corner · double-click (or click the first corner) to finish'],
  ['fill', 'Fill a region', 'F', 'Click inside a closed region to shade it — each area gets its own colour'],
  ['pen', 'Freehand', 'D', 'Draw freely'],
  ['eraser', 'Eraser', 'E', 'Click or drag over shapes to erase them'],
];
const toolBar = document.getElementById('tools')!;
const hintEl = document.getElementById('hint')!;
const presetsBtn = h('button', { type: 'button', class: 'tool presets', 'data-tip': 'Diagram presets', 'aria-label': 'Diagram presets', html: icons.presets, onclick: (e: Event) => { e.stopPropagation(); togglePresets(); } });
toolBar.append(presetsBtn, h('hr', {}));
for (const t of TOOLS) {
  if (!t) { toolBar.append(h('hr', {})); continue; }
  toolBar.append(h('button', { type: 'button', class: 'tool', 'data-tool': t[0], 'data-tip': `${t[1]}  ${t[2]}`, 'aria-label': t[1], html: icons[t[0]], onclick: () => setTool(t[0]) }));
}
on('tool', () => {
  multi = null;
  snapMark = null;
  guides = [];
  toolBar.querySelectorAll<HTMLElement>('.tool[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === S.tool));
  svg.dataset.tool = S.tool;
  const hint = TOOLS.find(t => t?.[0] === S.tool)?.[3] ?? '';
  hintEl.textContent = hint;
  hintEl.classList.toggle('show', !!hint);
});

// ---------------------------------------------------------------- drawing

type Drag =
  | { kind: 'pan'; cx: number; cy: number; vx: number; vy: number }
  | { kind: 'move'; start: Pt; ref: Pt; orig: Shape[]; moved: boolean }
  | { kind: 'handle'; id: string; i: number; anchor: Pt; moved: boolean; was?: { axes: AxesShape; riders: Shape[] } }
  | { kind: 'label'; id: string; key: string; start: Pt; orig: Pt; moved: boolean }
  | { kind: 'marquee'; start: Pt; cur: Pt; add: boolean }
  | { kind: 'create'; tool: Tool; start: Pt; cur: Pt; moved: boolean; shift: boolean }
  | { kind: 'pen'; pts: Pt[] }
  | { kind: 'erase'; any: boolean };
let drag: Drag | null = null;
let multi: { tool: 'curve' | 'area'; pts: Pt[]; cur: Pt } | null = null;
let snapMark: Pt | null = null;
/** alignment guides shown while the cursor lines up with a key point */
let guides: { a: Pt; b: Pt }[] = [];
let space = false;
let gridKey = '';

function draw() {
  const { x, y, k } = S.view;
  const W = stage.clientWidth, H = stage.clientHeight;
  svg.setAttribute('viewBox', `${x} ${y} ${W / k} ${H / k}`);
  svg.setAttribute('font-family', fontFamily(S.doc));

  const G = S.doc.gridSize, key = `${G}|${k}`;
  if (key !== gridKey) {
    gridKey = key;
    defs.replaceChildren(
      // dots sit on the grid nodes: each tile is shifted by half a cell so its dot lands on a node
      el('pattern', { id: 'g1', x: -G / 2, y: -G / 2, width: G, height: G, patternUnits: 'userSpaceOnUse' },
        el('circle', { cx: G / 2, cy: G / 2, r: 0.9 / k, fill: '#cbd7e8' })),
      el('pattern', { id: 'g5', x: -G / 2, y: -G / 2, width: G * 5, height: G * 5, patternUnits: 'userSpaceOnUse' },
        k * G >= 9 ? el('rect', { width: G * 5, height: G * 5, fill: 'url(#g1)' }) : null,
        el('circle', { cx: G / 2, cy: G / 2, r: 1.5 / k, fill: '#a9bbd6' })));
  }
  for (const [a, v] of [['x', x], ['y', y], ['width', W / k], ['height', H / k]] as const) gridRect.setAttribute(a, String(v));
  gridRect.setAttribute('fill', S.doc.grid ? 'url(#g5)' : 'none');

  shapesG.replaceChildren(...S.doc.shapes.map(s => renderShape(s, S.doc, true)));
  // a model answer, laid over whatever axes the drawing uses
  const ax = S.ghost && (S.doc.shapes.find(s => s.type === 'axes') as AxesShape | undefined);
  if (S.ghost && ax) {
    const gd = { ...S.doc, shapes: S.ghost };
    modelG.setAttribute('transform', `translate(${ax.x} ${ax.y}) scale(${ax.w / 360} ${ax.h / 300}) translate(0 -300)`);
    modelG.replaceChildren(...S.ghost.filter(s => s.type !== 'axes').map(s => renderShape(s, gd, false)));
  } else modelG.replaceChildren();
  drawOverlay();
}

function drawOverlay() {
  const k = S.view.k, kids: Node[] = [];
  // a group gets one box around all of it
  const boxes = new Map<string, { x1: number; y1: number; x2: number; y2: number }>();
  for (const s of selected()) {
    const el0 = s.group && shapesG.querySelector<SVGGElement>(`[data-id="${s.id}"]`);
    if (el0) {
      const b = el0.getBBox(), u = boxes.get(s.group!) ?? { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity };
      boxes.set(s.group!, { x1: Math.min(u.x1, b.x), y1: Math.min(u.y1, b.y), x2: Math.max(u.x2, b.x + b.width), y2: Math.max(u.y2, b.y + b.height) });
      continue;
    }
    if (s.type === 'point') {
      kids.push(el('circle', { cx: s.x, cy: s.y, r: Math.max(s.r, 3) + 5 / k, class: 'selbox', 'stroke-width': 1.25 / k }));
      continue;
    }
    const g = shapesG.querySelector<SVGGElement>(`[data-id="${s.id}"]`);
    if (!g) continue;
    const b = g.getBBox(), m = 5 / k;
    kids.push(el('rect', { x: b.x - m, y: b.y - m, width: b.width + m * 2, height: b.height + m * 2, rx: 3 / k, class: 'selbox', 'stroke-width': 1.25 / k, 'stroke-dasharray': `${4 / k} ${3 / k}` }));
  }
  for (const u of boxes.values()) {
    const m = 7 / k;
    kids.push(el('rect', { x: u.x1 - m, y: u.y1 - m, width: u.x2 - u.x1 + m * 2, height: u.y2 - u.y1 + m * 2, rx: 4 / k, class: 'selbox', 'stroke-width': 1.25 / k, 'stroke-dasharray': `${4 / k} ${3 / k}` }));
  }
  if (S.sel.size === 1) {
    const s = selected()[0];
    if (s) handles(s).forEach((p, i) => kids.push(el('circle', { cx: p.x, cy: p.y, r: (coarse ? 9 : 5) / k, class: 'handle', 'stroke-width': 1.5 / k, 'data-h': i })));
  }
  // previews of whatever is being drawn
  const ghost = (s: Shape | null) => { if (s) { const g = renderShape(s, S.doc, false); g.setAttribute('class', 'ghost'); kids.push(g); } };
  if (drag?.kind === 'create' && drag.moved) ghost(make(drag.tool, drag.start, drag.cur, drag.shift));
  if (drag?.kind === 'pen') ghost({ ...base(), type: 'pen', pts: drag.pts });
  if (multi) {
    const pts = [...multi.pts, multi.cur];
    ghost(multi.tool === 'curve'
      ? { ...base(), type: 'curve', pts, label: '', labelAt: 'end', arrowStart: false, arrowEnd: false }
      : { ...base(), width: 1, type: 'area', pts, fill: nextFill(), fillOpacity: S.defaults.fillOpacity, label: '', pattern: 'solid' });
    for (const p of multi.pts) kids.push(el('circle', { cx: p.x, cy: p.y, r: 3.5 / k, class: 'handle', 'stroke-width': 1.5 / k, 'pointer-events': 'none' }));
  }
  if (drag?.kind === 'marquee') {
    const r = rectOf(drag.start, drag.cur);
    kids.push(el('rect', { x: r.x, y: r.y, width: r.w, height: r.h, class: 'marquee', 'stroke-width': 1 / k }));
  }
  for (const g of guides) kids.push(el('line', { x1: g.a.x, y1: g.a.y, x2: g.b.x, y2: g.b.y, class: 'guide', 'stroke-width': 1 / k, 'stroke-dasharray': `${4 / k} ${3 / k}` }), el('circle', { cx: g.a.x, cy: g.a.y, r: 2.5 / k, class: 'guide-dot' }));
  if (snapMark) kids.push(el('circle', { cx: snapMark.x, cy: snapMark.y, r: 6 / k, class: 'snap', 'stroke-width': 1.5 / k }));
  overlayG.replaceChildren(...kids);
}

let raf = 0;
on('draw', () => { raf ||= requestAnimationFrame(() => { raf = 0; draw(); }); });
new ResizeObserver(() => emit('draw')).observe(stage);

// ---------------------------------------------------------------- coordinates + snapping

const rectOf = (a: Pt, b: Pt) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });
function world(e: { clientX: number; clientY: number }): Pt {
  const r = svg.getBoundingClientRect();
  return { x: S.view.x + (e.clientX - r.left) / S.view.k, y: S.view.y + (e.clientY - r.top) / S.view.k };
}
const gridRound = (v: number) => Math.round(v / S.doc.gridSize) * S.doc.gridSize;
const magnetOn = (alt: boolean) => S.doc.magnet && !alt;
const gridSnap = (p: Pt, alt: boolean): Pt => (S.doc.snapGrid && magnetOn(alt) ? { x: gridRound(p.x), y: gridRound(p.y) } : p);

const NONE = new Set<string>();
let snapMemo: { key: string; data: SnapData } | null = null;
function snapData(exclude: Set<string>): SnapData {
  const key = `${S.version}|${[...exclude].join()}`;
  if (snapMemo?.key !== key) snapMemo = { key, data: buildSnap(S.doc, exclude) };
  return snapMemo.data;
}

/** The key point whose x (axis 'x') or y lines up best with p, if any is within tolerance. */
function aligned(p: Pt, pts: Pt[], axis: 'x' | 'y', tol: number): Pt | null {
  const other = axis === 'x' ? 'y' : 'x';
  let best: Pt | null = null, bd = tol, far = Infinity;
  for (const q of pts) {
    const d = Math.abs(p[axis] - q[axis]), f = Math.abs(p[other] - q[other]);
    // prefer the closest line-up; between equal ones, the nearest point
    if (d < bd - 1e-6 || (d < bd + 1e-6 && d < tol && f < far)) { bd = d; far = f; best = q; }
  }
  return best;
}

/**
 * The magnet. In order: end points, intersections and midpoints → a nearby grid node → onto a stroke
 * (preferring the spot on it that lines up with another key point) → lined up with key points → grid.
 * Alt, or switching the magnet off, disables all of it.
 */
function snap(p: Pt, alt: boolean, exclude: Set<string> = NONE): Pt {
  snapMark = null;
  guides = [];
  if (!magnetOn(alt)) return p;
  const tol = (coarse ? 16 : 9) / S.view.k, g = S.doc.snapGrid;
  const gp = { x: gridRound(p.x), y: gridRound(p.y) };
  if (!S.doc.snapObjects) return g ? gp : p;

  const d = snapData(exclude);
  let best: Pt | null = null, bd = tol;
  for (const q of d.pts) { const dd = dist(p, q); if (dd < bd) { bd = dd; best = q; } }
  if (best) return (snapMark = { x: best.x, y: best.y });

  // plotted points and intersections are the first choice to line up with, any other end point the second
  const sx = aligned(p, d.strong, 'x', tol * 0.7), sy = aligned(p, d.strong, 'y', tol * 0.7);
  const ax = sx ?? aligned(p, d.pts, 'x', tol * 0.7), ay = sy ?? aligned(p, d.pts, 'y', tol * 0.7);
  const n = nearestOnPolys(p, d.polys);
  const onStroke = !!n && n.d < tol * 0.8;
  if (onStroke) {
    // on a stroke: the spot directly above/below or level with another key point wins (same Q, same P)
    const R = tol * 1.6;
    let hit: { c: Pt; from: Pt } | null = null, hd = tol * 1.3;
    const probe = (from: Pt | null, a: Pt, b: Pt) => {
      if (!from) return;
      for (const poly of d.polys) for (const c of polyInts(poly, [a, b])) {
        const dd = dist(p, c);
        if (dd < hd && dist(c, from) > 1) { hd = dd; hit = { c, from }; }
      }
    };
    const vert = (q: Pt | null) => probe(q, { x: q?.x ?? 0, y: p.y - R }, { x: q?.x ?? 0, y: p.y + R });
    const level = (q: Pt | null) => probe(q, { x: p.x - R, y: q?.y ?? 0 }, { x: p.x + R, y: q?.y ?? 0 });
    vert(sx); level(sy);
    if (!hit) { vert(ax); level(ay); }
    if (hit) {
      const { c, from } = hit as { c: Pt; from: Pt };
      guides = [{ a: from, b: c }];
      return (snapMark = c);
    }
  }
  // a grid node right under the cursor beats sliding along a stroke, unless a line-up is in reach
  if (g && !ax && !ay && dist(p, gp) < tol * 0.5 && !(n && n.d < 1)) return gp;
  if (n && onStroke) {
    const q = { ...n.pt };
    if (g) {
      // keep the free coordinate on the grid when sliding along a horizontal/vertical stroke
      if (Math.abs(n.a.x - n.b.x) < 1e-6) q.y = clamp(gridRound(p.y), Math.min(n.a.y, n.b.y), Math.max(n.a.y, n.b.y));
      else if (Math.abs(n.a.y - n.b.y) < 1e-6) q.x = clamp(gridRound(p.x), Math.min(n.a.x, n.b.x), Math.max(n.a.x, n.b.x));
    }
    return (snapMark = q);
  }
  // open space: line up with key points, the grid takes whatever is left
  const q = g ? gp : { ...p };
  if (ax) q.x = ax.x;
  if (ay) q.y = ay.y;
  if (ax && Math.abs(ax.y - q.y) > 1) guides.push({ a: ax, b: q });
  if (ay && Math.abs(ay.x - q.x) > 1) guides.push({ a: ay, b: q });
  if (ax && ay) snapMark = q;
  return q;
}

/** Magnet for a group being dragged: its own key points catch on the other shapes' points and line up with them. */
function snapMove(orig: Shape[], ref: Pt, dx: number, dy: number, alt: boolean): Pt {
  snapMark = null;
  guides = [];
  const free = { x: ref.x + dx, y: ref.y + dy };
  if (!magnetOn(alt)) return free;
  const out = gridSnap(free, alt);
  if (!S.doc.snapObjects || orig.length > 12) return out;
  const tol = (coarse ? 14 : 8) / S.view.k, d = snapData(new Set(orig.map(o => o.id)));
  const mine = orig.flatMap(keyPoints).slice(0, 60).map(m => ({ x: m.x + dx, y: m.y + dy }));
  let best: { m: Pt; q: Pt } | null = null, bd = tol;
  for (const m of mine) for (const q of d.pts) { const dd = dist(m, q); if (dd < bd) { bd = dd; best = { m, q }; } }
  if (best) {
    const { m, q } = best as { m: Pt; q: Pt };
    snapMark = q;
    return { x: free.x + q.x - m.x, y: free.y + q.y - m.y };
  }
  for (const axis of ['x', 'y'] as const) {
    let hit: { m: Pt; q: Pt } | null = null, hd = tol * 0.6;
    for (const m of mine) { const q = aligned(m, d.pts, axis, hd); if (q) { hd = Math.abs(m[axis] - q[axis]); hit = { m, q }; } }
    if (!hit) continue;
    const { m, q } = hit as { m: Pt; q: Pt };
    out[axis] = free[axis] + q[axis] - m[axis];
    guides.push({ a: q, b: m });
  }
  // the guides end at the moved points' final positions
  guides = guides.map(gd => ({ a: gd.a, b: { x: gd.b.x + out.x - free.x, y: gd.b.y + out.y - free.y } }));
  return out;
}

/** Shift: lock a segment to multiples of 45° from its other end. */
function constrain(a: Pt, p: Pt, alt: boolean): Pt {
  const step = Math.PI / 4, ang = Math.round(Math.atan2(p.y - a.y, p.x - a.x) / step) * step, l = dist(a, p);
  const q = { x: a.x + Math.cos(ang) * l, y: a.y + Math.sin(ang) * l };
  if (S.doc.snapGrid && magnetOn(alt)) {
    if (Math.abs(q.y - a.y) < 1e-6) q.x = gridRound(q.x);
    else if (Math.abs(q.x - a.x) < 1e-6) q.y = gridRound(q.y);
  }
  snapMark = null;
  guides = [];
  return q;
}

// ---------------------------------------------------------------- shape factories

function make(tool: Tool, a: Pt, b: Pt, shift = false): Shape | null {
  let { x, y, w, h: hh } = rectOf(a, b);
  if (shift && (tool === 'rect' || tool === 'ellipse')) {
    const m = Math.max(w, hh);
    x = b.x < a.x ? a.x - m : a.x; y = b.y < a.y ? a.y - m : a.y; w = hh = m;
  }
  switch (tool) {
    case 'line': case 'arrow':
      return { ...base(), type: 'line', x1: a.x, y1: a.y, x2: b.x, y2: b.y, label: '', labelAt: 'end', arrowStart: false, arrowEnd: tool === 'arrow' };
    case 'curve': {
      // a gentle bow towards the bottom-left, the shape of most demand-style curves
      const l = dist(a, b) || 1;
      let nx = -(b.y - a.y) / l, ny = (b.x - a.x) / l;
      if (-nx + ny < 0) { nx = -nx; ny = -ny; }
      const mid = { x: (a.x + b.x) / 2 + nx * l * 0.16, y: (a.y + b.y) / 2 + ny * l * 0.16 };
      return { ...base(), type: 'curve', pts: [a, mid, b], label: '', labelAt: 'end', arrowStart: false, arrowEnd: false };
    }
    case 'rect': case 'ellipse':
      return { ...base(), type: tool, x, y, w, h: hh, fill: 'none', fillOpacity: S.defaults.fillOpacity, label: '' };
    case 'axes':
      return { ...base(), stroke: INK, dash: 'solid', type: 'axes', x, y: y + hh, w, h: hh, xLabel: 'Quantity (Q)', yLabel: 'Price (P)', origin: '0', xTick: 'Q', yTick: 'P' };
    default:
      return null;
  }
}

function addPoint(p: Pt) {
  const ax = findAxes(S.doc, p);
  const n = S.doc.shapes.filter(s => s.type === 'point' && findAxes(S.doc, s) === ax).length + 1;
  addShapes([{
    ...base(), width: 1.25, dash: 'dashed', type: 'point', x: p.x, y: p.y, r: 3.5, label: '',
    dropX: !!ax, dropY: !!ax, xLabel: ax ? `${ax.xTick}_${n}` : '', yLabel: ax ? `${ax.yTick}_${n}` : '',
  }]);
}

function finishMulti() {
  if (!multi) return;
  const pts = multi.pts.filter((p, i, a) => !i || dist(p, a[i - 1]) > 2 / S.view.k);
  const m = multi;
  multi = null;
  snapMark = null;
  guides = [];
  if (m.tool === 'curve' && pts.length >= 2)
    addShapes([{ ...base(), type: 'curve', pts, label: '', labelAt: 'end', arrowStart: false, arrowEnd: false }]);
  else if (m.tool === 'area' && pts.length >= 3)
    addShapes([{ ...base(), stroke: INK, width: 0, dash: 'solid', type: 'area', pts, fill: nextFill(), fillOpacity: S.defaults.fillOpacity, label: '', pattern: 'solid' }]);
  else emit('draw');
}

function doFill(p: Pt) {
  const bb = shapesG.getBBox();
  if (!bb.width || !bb.height) return toast('Draw some lines first, then click inside a closed region');
  const res = bucket(S.doc, p, { x: bb.x - 30, y: bb.y - 30, w: bb.width + 60, h: bb.height + 60 });
  if (res === 'open') return toast("That region isn't fully enclosed — use Shaded area (G) and click its corners instead");
  if (!res) return;
  const s: Shape = { ...base(), stroke: INK, width: 0, dash: 'solid', type: 'area', pts: res, fill: nextFill(), fillOpacity: S.defaults.fillOpacity, label: '', pattern: 'solid', auto: true };
  S.doc.shapes.unshift(s);
  commit();
  setSel([s.id]);
}

function eraseAt(e: PointerEvent, d: { any: boolean }) {
  const g = document.elementFromPoint(e.clientX, e.clientY)?.closest('#shapes [data-id]');
  if (!g) return;
  const id = g.getAttribute('data-id')!;
  S.doc.shapes = S.doc.shapes.filter(s => s.id !== id);
  S.sel.delete(id);
  d.any = true;
  draw();
}

// ---------------------------------------------------------------- inline label editing

let editor: { done: (ok: boolean) => void } | null = null;
const defaultKey = (s: Shape) => (s.type === 'text' ? 'text' : 'label' in s || s.type === 'rect' || s.type === 'ellipse' ? 'label' : null);

function startEdit(s: Shape, key: string) {
  editor?.done(true);
  const pos = labelPos(s, key, S.doc);
  if (!pos) return;
  const k = S.view.k, f = s.fontSize * k;
  const input = h('input', { class: 'inline', type: 'text', value: (s as unknown as Record<string, string>)[key] ?? '', spellcheck: false, placeholder: s.type === 'text' ? 'Text' : 'Label' });
  const fit = () => { input.style.width = `${Math.max(3, input.value.length + 1.5)}ch`; };
  input.style.cssText = `left:${(pos.x - S.view.x) * k}px;top:${(pos.y - S.view.y) * k - f * 1.02 - 4}px;font:${s.italic ? 'italic ' : ''}${s.bold ? 700 : 400} ${f}px ${fontFamily(S.doc)};color:${s.stroke};` +
    `transform:translateX(${pos.anchor === 'middle' ? '-50%' : pos.anchor === 'end' ? '-100%' : '-5px'})`;
  fit();
  let finished = false;
  const done = (ok: boolean) => {
    if (finished) return;
    finished = true;
    editor = null;
    if (ok) (s as unknown as Record<string, string>)[key] = input.value;
    input.remove();
    if (s.type === 'text' && !s.text.trim()) { S.doc.shapes = S.doc.shapes.filter(q => q !== s); S.sel.delete(s.id); }
    commit();
    emit('panel'); emit('draw');
  };
  input.addEventListener('input', fit);
  input.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Enter') done(true);
    else if (e.key === 'Escape') done(false);
  });
  input.addEventListener('blur', () => done(true));
  stage.append(input);
  editor = { done };
  input.focus();
  input.select();
}

// ---------------------------------------------------------------- pointer handling

function downSelect(e: PointerEvent, t: Element, raw: Pt) {
  const g = t.closest('#shapes [data-id]');
  if (!g) {
    if (!e.shiftKey) setSel([]);
    drag = { kind: 'marquee', start: raw, cur: raw, add: e.shiftKey };
    return;
  }
  const id = g.getAttribute('data-id')!, s = find(id)!;
  if (e.shiftKey) {
    // (a group goes in or out of the selection whole)
    const n = new Set(S.sel), all = mates(id);
    if (n.has(id)) all.forEach(m => n.delete(m)); else all.forEach(m => n.add(m));
    return setSel(n);
  }
  if (!S.sel.has(id)) setSel([id]);
  if (e.altKey && S.sel.size === 1 && (s.type === 'curve' || (s.type === 'area' && !s.auto))) {
    // Alt-click a curve to add a point where you clicked
    let bi = 0, bd = Infinity;
    const last = s.type === 'area' ? s.pts.length : s.pts.length - 1;
    for (let i = 0; i < last; i++) {
      const n = nearestOnPolys(raw, [[s.pts[i], s.pts[(i + 1) % s.pts.length]]]);
      if (n && n.d < bd) { bd = n.d; bi = i; }
    }
    s.pts.splice(bi + 1, 0, raw);
    drag = { kind: 'handle', id, i: bi + 1, anchor: raw, moved: true };
    return;
  }
  const key = t.closest('[data-key]')?.getAttribute('data-key');
  if (key && S.sel.size === 1) drag = { kind: 'label', id, key, start: raw, orig: s.off?.[key] ?? { x: 0, y: 0 }, moved: false };
  else drag = { kind: 'move', start: raw, ref: refPt(s), orig: structuredClone(withRiders(selected())), moved: false };
}

// Two fingers pan and zoom the canvas, whichever tool is active.
const fingers = new Map<number, { x: number; y: number }>();
let pinch: { d: number; k: number; w: Pt } | null = null;
let touchVersion = 0;
function startPinch() {
  // the first finger may already have started drawing: take that back
  if (drag) { drag = null; svg.classList.remove('panning'); revert(); }
  if (multi) { multi.pts.pop(); if (!multi.pts.length) multi = null; }
  else if (S.version !== touchVersion) undo();
  snapMark = null;
  guides = [];
  const [a, b] = [...fingers.values()];
  pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, k: S.view.k, w: world({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 }) };
  emit('draw');
}
function movePinch() {
  if (!pinch || fingers.size < 2) return;
  const [a, b] = [...fingers.values()], r = svg.getBoundingClientRect();
  const k = clamp((pinch.k * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.d, 0.15, 8);
  S.view = { k, x: pinch.w.x - ((a.x + b.x) / 2 - r.left) / k, y: pinch.w.y - ((a.y + b.y) / 2 - r.top) / k };
  updateHud();
  emit('draw');
}

svg.addEventListener('pointerdown', e => {
  const t = e.target as Element, raw = world(e);
  // on a phone the panel drops down over the canvas: touching the canvas puts it away
  if (innerWidth <= 600) panelEl.classList.add('shut');
  if (e.pointerType === 'touch') {
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 2) return startPinch();
    if (fingers.size > 2) return;
    touchVersion = S.version;
  }
  if (e.button === 1 || (e.button === 0 && (S.tool === 'pan' || space))) {
    svg.setPointerCapture(e.pointerId);
    drag = { kind: 'pan', cx: e.clientX, cy: e.clientY, vx: S.view.x, vy: S.view.y };
    svg.classList.add('panning');
    return;
  }
  if (e.button !== 0) return;
  svg.setPointerCapture(e.pointerId);

  // handles of the selected shape can be dragged from any drawing tool
  const hEl = t.closest('[data-h]');
  if (hEl && S.sel.size === 1 && S.tool !== 'eraser' && !multi) {
    const s = selected()[0], i = +hEl.getAttribute('data-h')!;
    if (e.altKey && (s.type === 'curve' || s.type === 'area') && s.pts.length > (s.type === 'curve' ? 2 : 3)) {
      s.pts.splice(i, 1);
      commit();
      return emit('draw');
    }
    const hs = handles(s);
    drag = { kind: 'handle', id: s.id, i, anchor: hs[(i + 2) % 4] ?? hs[0], moved: false };
    return;
  }

  switch (S.tool) {
    case 'select': downSelect(e, t, raw); break;
    case 'point': addPoint(snap(raw, e.altKey)); snapMark = null; guides = []; break;
    case 'fill': doFill(raw); break;
    case 'eraser': drag = { kind: 'erase', any: false }; eraseAt(e, drag); break;
    case 'pen': drag = { kind: 'pen', pts: [raw] }; break;
    case 'text': drag = { kind: 'create', tool: 'text', start: gridSnap(raw, e.altKey), cur: raw, moved: false, shift: false }; break;
    case 'area': {
      const p = snap(raw, e.altKey);
      if (!multi) multi = { tool: 'area', pts: [p], cur: p };
      else if (multi.pts.length >= 3 && dist(p, multi.pts[0]) < (coarse ? 20 : 9) / S.view.k) finishMulti();
      else multi.pts.push(p);
      break;
    }
    default: {
      const p = snap(raw, e.altKey);
      if (multi) multi.pts.push(p);
      else drag = { kind: 'create', tool: S.tool, start: p, cur: p, moved: false, shift: e.shiftKey };
    }
  }
  emit('draw');
});

svg.addEventListener('pointermove', e => {
  if (fingers.has(e.pointerId)) {
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch) return movePinch();
  }
  const raw = world(e), d = drag;
  if (!d) {
    // hovering: show where the next click would snap
    if (multi) { multi.cur = snap(raw, e.altKey); emit('draw'); }
    else if (['axes', 'line', 'curve', 'arrow', 'point', 'area', 'rect', 'ellipse'].includes(S.tool)) {
      const before = JSON.stringify([snapMark, guides]);
      snap(raw, e.altKey);
      if (before !== JSON.stringify([snapMark, guides])) emit('draw');
    }
    return;
  }
  switch (d.kind) {
    case 'pan':
      S.view.x = d.vx - (e.clientX - d.cx) / S.view.k;
      S.view.y = d.vy - (e.clientY - d.cy) / S.view.k;
      break;
    case 'move': {
      let dx = raw.x - d.start.x, dy = raw.y - d.start.y;
      if (!d.moved && Math.hypot(dx, dy) * S.view.k < 3) return;
      d.moved = true;
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      const lonePoint = d.orig.length === 1 && d.orig[0].type === 'point';
      const q = lonePoint ? snap({ x: d.ref.x + dx, y: d.ref.y + dy }, e.altKey, new Set([d.orig[0].id])) : snapMove(d.orig, d.ref, dx, dy, e.altKey);
      for (const o of d.orig) {
        const s = find(o.id);
        if (!s) continue;
        Object.assign(s, structuredClone(o));
        translate(s, q.x - d.ref.x, q.y - d.ref.y);
      }
      break;
    }
    case 'handle': {
      const s = find(d.id);
      if (!s) break;
      d.moved = true;
      let p = e.shiftKey && s.type === 'line'
        ? constrain(d.i === 0 ? { x: s.x2, y: s.y2 } : { x: s.x1, y: s.y1 }, raw, e.altKey)
        : snap(raw, e.altKey, new Set([s.id]));
      // equal sides: a square or a circle, with Shift or when the figure is set to stay that way
      if ((s.type === 'rect' || s.type === 'ellipse') && (e.shiftKey || s.square)) {
        const dx = p.x - d.anchor.x, dy = p.y - d.anchor.y, m = Math.max(Math.abs(dx), Math.abs(dy));
        p = { x: d.anchor.x + (dx < 0 ? -m : m), y: d.anchor.y + (dy < 0 ? -m : m) };
      }
      // axes take what is drawn on them along: each time from how things stood when the drag began
      if (s.type === 'axes' && !s.loose) d.was ??= { axes: structuredClone(s), riders: structuredClone(riders(S.doc, s)) };
      setHandle(s, d.i, p, d.anchor);
      if (s.type === 'axes' && d.was)
        for (const o of d.was.riders) {
          const r = find(o.id);
          if (r) { Object.assign(r, structuredClone(o)); follow(r, d.was.axes, s); }
        }
      break;
    }
    case 'label': {
      const s = find(d.id);
      const dx = raw.x - d.start.x, dy = raw.y - d.start.y;
      if (!s || (!d.moved && Math.hypot(dx, dy) * S.view.k < 3)) return;
      d.moved = true;
      s.off = { ...s.off, [d.key]: { x: Math.round(d.orig.x + dx), y: Math.round(d.orig.y + dy) } };
      break;
    }
    case 'marquee': d.cur = raw; break;
    case 'create':
      d.shift = e.shiftKey;
      d.cur = e.shiftKey && (d.tool === 'line' || d.tool === 'arrow') ? constrain(d.start, raw, e.altKey) : snap(raw, e.altKey);
      if (dist(d.start, raw) * S.view.k > 4) d.moved = true;
      break;
    case 'pen':
      if (dist(raw, d.pts[d.pts.length - 1]) * S.view.k > 2) d.pts.push(raw);
      break;
    case 'erase': eraseAt(e, d); return;
  }
  emit('draw');
});

function release(cancelled: boolean) {
  const d = drag;
  drag = null;
  svg.classList.remove('panning');
  if (!d) return;
  snapMark = null;
  guides = [];
  if (cancelled) { revert(); return emit('draw'); }
  switch (d.kind) {
    case 'move': case 'handle': case 'label':
      if (d.moved) commit();
      break;
    case 'marquee': {
      const r = rectOf(d.start, d.cur), ids = d.add ? [...S.sel] : [];
      if (r.w * S.view.k > 3 || r.h * S.view.k > 3)
        for (const g of shapesG.children) {
          const b = (g as SVGGElement).getBBox(), id = g.getAttribute('data-id')!, s = find(id);
          if (!(b.x <= r.x + r.w && b.x + b.width >= r.x && b.y <= r.y + r.h && b.y + b.height >= r.y)) continue;
          // strokes must really cross the box: a diagonal line's bounding box alone is not enough
          const polys = s && s.type !== 'area' && s.type !== 'point' ? outline(s, S.doc) : [];
          const box = [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y }, { x: r.x + r.w, y: r.y + r.h }, { x: r.x, y: r.y + r.h }, { x: r.x, y: r.y }];
          const inside = (p: Pt) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
          if (!polys.length || polys.some(poly => poly.some(inside) || polyInts(poly, box).length > 0)) ids.push(id);
        }
      setSel(ids);
      break;
    }
    case 'pen':
      if (d.pts.length > 2) addShapes([{ ...base(), type: 'pen', pts: simplify(d.pts, 1.5 / S.view.k) }]);
      break;
    case 'erase':
      if (d.any) { commit(); emit('panel'); }
      break;
    case 'create':
      if (d.tool === 'text') {
        const s: Shape = { ...base(), type: 'text', x: d.start.x, y: d.start.y + S.defaults.fontSize * 0.35, text: '' };
        S.doc.shapes.push(s);
        setSel([s.id]);
        setTool('select');
        startEdit(s, 'text');
      } else if (d.moved) {
        const s = make(d.tool, d.start, d.cur, d.shift);
        if (s) { addShapes([s]); if (d.tool === 'axes') setTool('select'); }
      } else if (d.tool === 'curve') {
        multi = { tool: 'curve', pts: [d.start], cur: d.start };
      } else if (d.tool === 'axes') {
        const s = make('axes', { x: d.start.x, y: d.start.y - 300 }, { x: d.start.x + 360, y: d.start.y });
        if (s) { addShapes([s]); setTool('select'); }
      }
      break;
  }
  emit('draw');
}
// Two quick presses in one place are a double-click. They are counted here rather than left to the browser's own dblclick:
// touch screens have none, and Safari sends none when the first press redrew what was under the pointer (as selecting does).
let lastTap = { t: 0, x: 0, y: 0 }, tapped = 0;
function up(e: PointerEvent, cancelled = false) {
  if (fingers.delete(e.pointerId) && pinch) {
    if (!fingers.size) pinch = null;
    return;
  }
  release(cancelled);
  const mouse = e.pointerType === 'mouse';
  if (cancelled || (mouse && e.button !== 0)) return;
  const now = performance.now();
  if (now - lastTap.t < (mouse ? 450 : 350) && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < (mouse ? 6 : 30)) {
    lastTap.t = 0;
    tapped = now;
    // the second tap put down a corner of its own: it only meant "finish"
    if (multi && multi.pts.length > 1) multi.pts.pop();
    double(e);
  } else lastTap = { t: now, x: e.clientX, y: e.clientY };
}
svg.addEventListener('pointerup', e => up(e));
svg.addEventListener('pointercancel', e => up(e, true));

function double(e: { clientX: number; clientY: number; target: EventTarget | null }) {
  if (multi) return finishMulti();
  if (S.tool !== 'select') return;
  // the pointer is captured by the canvas while pressed, so look up what is actually under the cursor
  const t = document.elementFromPoint(e.clientX, e.clientY) ?? (e.target as Element), g = t.closest('#shapes [data-id]');
  let s = g && find(g.getAttribute('data-id')!);
  if (!s) {
    // an unfilled figure is only its outline to the pointer: a double-click anywhere inside it writes in it
    const p = world(e);
    s = [...S.doc.shapes].reverse().find(q => (q.type === 'rect' && p.x >= q.x && p.x <= q.x + q.w && p.y >= q.y && p.y <= q.y + q.h)
      || (q.type === 'ellipse' && q.w > 0 && q.h > 0 && ((p.x - q.x - q.w / 2) / (q.w / 2)) ** 2 + ((p.y - q.y - q.h / 2) / (q.h / 2)) ** 2 <= 1));
  }
  if (!s) return;
  const key = t.closest('[data-key]')?.getAttribute('data-key') ?? defaultKey(s);
  if (key) startEdit(s, key);
}
svg.addEventListener('dblclick', e => { if (performance.now() - tapped > 600) double(e); });
svg.addEventListener('contextmenu', e => e.preventDefault());

// ---------------------------------------------------------------- view: zoom, pan, fit

/** The part of the stage not covered by the floating panels, in stage pixels. */
function visible() {
  const r = stage.getBoundingClientRect(), W = r.width, H = r.height;
  const tb = toolBar.getBoundingClientRect(), pb = panelEl.getBoundingClientRect();
  let l = 0, rt = W, t = 0, b = H;
  // a tool rail down the side takes width; a tool bar along the bottom (phones) takes height, with the HUD above it
  if (tb.width < W / 2) l = tb.right - r.left;
  else b = hud.getBoundingClientRect().top - r.top;
  // the panel is a column on the right or, collapsed or on a phone, a bar across the top
  const shut = panelEl.classList.contains('shut');
  if (!shut && pb.height > 90 && pb.width < W * 0.6) rt = pb.left - r.left;
  else t = (shut ? pb.bottom : Math.min(pb.bottom, pb.top + 54)) - r.top;
  // a practice question sits beside the tools (or, on a phone, under the top bar)
  const card = document.querySelector<HTMLElement>('#learn-card.show');
  if (card) {
    const cb = card.getBoundingClientRect();
    if (cb.width < W * 0.6) l = Math.max(l, cb.right - r.left);
    // (across the top on a phone: the diagram goes below it unless it has grown too tall, when only its header counts)
    else t = Math.max(t, (cb.height < H * 0.45 ? cb.bottom : cb.top + 56) - r.top);
  }
  if (rt - l < 200) { l = 0; rt = W; }
  if (b - t < 200) { t = 0; b = H; }
  const w = rt - l, hh = b - t;
  return { r, cx: l + w / 2, cy: t + hh / 2, w, h: hh, mx: Math.min(110, w * 0.2), my: b < H ? 56 : Math.min(150, hh * 0.25) };
}

function zoomTo(k: number, cx?: number, cy?: number) {
  const v = visible(), r = v.r;
  cx ??= r.left + v.cx; cy ??= r.top + v.cy;
  k = clamp(k, 0.15, 8);
  const wx = S.view.x + (cx - r.left) / S.view.k, wy = S.view.y + (cy - r.top) / S.view.k;
  S.view = { k, x: wx - (cx - r.left) / k, y: wy - (cy - r.top) / k };
  updateHud();
  emit('draw');
}

function fit() {
  draw();
  const b = shapesG.getBBox(), v = visible();
  if (!b.width && !b.height) S.view = { x: -v.cx, y: -v.cy, k: 1 };
  else {
    const k = clamp(Math.min((v.w - v.mx) / b.width, (v.h - v.my) / b.height), 0.15, 1.4);
    S.view = { k, x: b.x + b.width / 2 - v.cx / k, y: b.y + b.height / 2 - v.cy / k };
  }
  updateHud();
  emit('draw');
}

stage.addEventListener('wheel', e => {
  e.preventDefault();
  editor?.done(true);
  if (e.ctrlKey || e.metaKey) zoomTo(S.view.k * Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY);
  else { S.view.x += e.deltaX / S.view.k; S.view.y += e.deltaY / S.view.k; emit('draw'); }
}, { passive: false });

// Safari reports trackpad pinches as gesture events rather than ctrl+wheel
let pinchK = 1;
stage.addEventListener('gesturestart', e => { e.preventDefault(); pinchK = S.view.k; });
stage.addEventListener('gesturechange', e => {
  e.preventDefault();
  const g = e as Event & { scale: number; clientX: number; clientY: number };
  zoomTo(pinchK * g.scale, g.clientX, g.clientY);
});

function insertTemplate(i: number, here = false) {
  const t = TEMPLATES[i];
  draw();
  if (pristine()) {
    // nothing drawn yet: the preset takes the place of the bare axes
    const lone = S.doc.shapes[0]?.type === 'axes' ? S.doc.shapes[0] : null;
    S.doc.shapes = [];
    if (S.doc.name === 'Untitled diagram') S.doc.name = t.name;
    addShapes(t.build(lone?.x ?? 0, lone?.y ?? 300), false);
  } else if (here) {
    const b = shapesG.getBBox();
    addShapes(t.build(gridRound(b.x + b.width + 120), gridRound(b.y + b.height - 40)), false);
  } else {
    // the diagram being worked on stays as it is: the preset opens beside it
    openDoc({ name: t.name, shapes: t.build(0, 300) });
    toast(`Opened as diagram ${docIndex() + 1} of ${docNames().length} — the arrows at the bottom take you back`);
  }
  setSel([]);
  setTool('select');
  fit();
}
const newDiagram = () => openDoc({ shapes: emptyAxes(0, 300) });

// ---------------------------------------------------------------- presets flyout

let presetsEl: HTMLElement | null = null;
let presetSearch: HTMLInputElement | null = null;
/** A small picture of a preset, framed on its lines (labels are left out: they are unreadable at this size). */
function thumb(t: Template) {
  const shapes = t.build(0, 300), doc = { ...S.doc, shapes };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const grow = (p: Pt) => { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); };
  for (const s of shapes) {
    if (s.type === 'area') s.pts.forEach(grow);
    else if (s.type === 'point' || s.type === 'text') grow(s);
    else outline(s, doc).forEach(poly => poly.forEach(grow));
  }
  // pad, then widen or heighten the frame to the card's proportions
  let w = x1 - x0 + 32, hh = y1 - y0 + 32;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  if (w / hh > 396 / 336) hh = (w * 336) / 396; else w = (hh * 396) / 336;
  const s = el('svg', { viewBox: `${cx - w / 2} ${cy - hh / 2} ${w} ${hh}`, class: 'thumb', 'aria-hidden': 'true' });
  for (const sh of shapes) s.append(renderShape(sh, doc, false));
  return s;
}
function buildPresets() {
  const body = h('div', { class: 'presets-body' });
  const none = h('p', { class: 'presets-none', hidden: true }, 'No diagram matches that.');
  // one section per syllabus unit; its cards are only built the first time it is opened
  const entries = TEMPLATES.map(t => entry(t, UNITS.find(u => u.n === t.unit)!.title));
  const units = UNITS.map(u => {
    const list = TEMPLATES.map((t, i) => ({ t, i })).filter(x => x.t.unit === u.n);
    const inner = h('div', { class: 'unit-in' });
    let built = false;
    const build = () => {
      if (built) return;
      built = true;
      let topic = '', grid: HTMLElement | null = null;
      for (const { t, i } of list) {
        if (t.topic !== topic) {
          topic = t.topic;
          grid = h('div', { class: 'preset-grid' });
          inner.append(h('h3', {}, topic), grid);
        }
        grid!.append(h('button', { type: 'button', class: 'preset', 'data-i': String(i), onclick: (e: MouseEvent) => { insertTemplate(i, e.shiftKey); togglePresets(false); } },
          thumb(t) as unknown as Node, h('span', {}, t.name, t.hl && h('b', { title: 'Higher level only' }, 'HL'))));
      }
    };
    const sec = h('div', { class: 'unit' });
    const head = h('button', {
      type: 'button', class: 'unit-head', 'aria-expanded': 'false',
      onclick: () => { build(); const open = sec.classList.toggle('open'); head.setAttribute('aria-expanded', String(open)); if (open) unfold(inner.parentElement!, inner); },
    }, h('span', { class: 'unit-n' }, String(u.n)), h('span', { class: 'unit-title' }, u.title), h('span', { class: 'unit-count' }, String(list.length)), h('span', { class: 'chev', html: icons.right }));
    sec.append(head, h('div', { class: 'unit-body' }, inner));
    body.append(sec);
    return { sec, inner, build };
  });
  body.append(none);
  const search = presetSearch = h('input', {
    type: 'search', class: 'presets-search', placeholder: 'Search all diagrams', spellcheck: false, 'aria-label': 'Search diagrams',
    oninput: () => {
      const hit = matcher(search.value);
      clear.hidden = !search.value;
      body.classList.toggle('searching', !!hit);
      let found = false;
      for (const u of units) {
        if (hit) u.build();
        let any = false;
        // hide what doesn't match, and any topic heading left with nothing under it
        u.inner.querySelectorAll<HTMLElement>('.preset-grid').forEach(grid => {
          let n = 0;
          grid.querySelectorAll<HTMLElement>('.preset').forEach(card => {
            card.hidden = !!hit && !hit(entries[+card.dataset.i!]);
            if (!card.hidden) n++;
          });
          grid.hidden = (grid.previousElementSibling as HTMLElement).hidden = !n;
          any ||= n > 0;
        });
        u.sec.hidden = !!hit && !any;
        found ||= !u.sec.hidden;
      }
      none.hidden = found;
    },
  });
  const clear = h('button', {
    type: 'button', class: 'presets-clear', html: icons.close, hidden: true, 'aria-label': 'Clear the search', title: 'Clear',
    onclick: (e: Event) => { e.preventDefault(); search.value = ''; search.dispatchEvent(new Event('input')); search.focus({ preventScroll: true }); },
  });
  return h('div', { id: 'presets', role: 'dialog', 'aria-label': 'Diagram presets' },
    h('div', { class: 'presets-head' }, h('h2', {}, 'IB diagrams', h('span', { class: 'info', tabIndex: 0, role: 'note', 'aria-label': 'More information' }, 'i', h('span', { class: 'note', html: 'Every diagram the IB Economics guide asks for, by syllabus unit. Click a unit to see its diagrams, then a diagram to open it. If you are already working on one, the new diagram opens beside it and the arrows at the bottom switch between them — <b>Shift-click</b> adds it to the current canvas instead. Every line, label and shaded area stays editable.' }))),
      h('button', { type: 'button', class: 'icon', html: icons.close, 'aria-label': 'Close', onclick: () => togglePresets(false) })),
    h('label', { class: 'presets-find', html: icons.search }, search, clear),
    body);
}
function togglePresets(show?: boolean) {
  presetsEl ??= document.getElementById('app')!.appendChild(buildPresets());
  const open = show ?? !presetsEl.classList.contains('show');
  // let the browser register the closed state first so the opening transition plays
  requestAnimationFrame(() => presetsEl!.classList.toggle('show', open));
  presetsBtn.classList.toggle('on', open);
  if (open && !coarse) presetSearch?.focus({ preventScroll: true });
}
window.addEventListener('pointerdown', e => {
  if (presetsEl?.classList.contains('show') && !presetsEl.contains(e.target as Node) && !presetsBtn.contains(e.target as Node)) togglePresets(false);
});

// ---------------------------------------------------------------- HUD (undo, zoom, help)

const hud = document.getElementById('hud')!;
const pct = h('button', { type: 'button', class: 'pct', 'data-tip': 'Reset zoom', onclick: () => zoomTo(1) });
const undoB = h('button', { type: 'button', html: icons.undo, 'data-tip': 'Undo  ⌘Z', onclick: undo });
const redoB = h('button', { type: 'button', html: icons.redo, 'data-tip': 'Redo  ⇧⌘Z', onclick: redo });
const magnetB = h('button', { type: 'button', class: 'magnet', html: icons.magnet, 'data-tip': 'Magnet (snapping)  M', onclick: () => toggleMagnet() });
function toggleMagnet() {
  S.doc.magnet = !S.doc.magnet;
  snapMark = null; guides = [];
  commit();
  emit('panel'); emit('draw');
  toast(S.doc.magnet ? 'Magnet on — shapes snap to points, lines and the grid' : 'Magnet off — press M to switch it back on');
}
const prevB = h('button', { type: 'button', html: icons.left, 'data-tip': 'Previous diagram  ,', 'aria-label': 'Previous diagram', onclick: () => switchDoc(docIndex() - 1) });
const nextB = h('button', { type: 'button', html: icons.right, 'data-tip': 'Next diagram  .', 'aria-label': 'Next diagram', onclick: () => switchDoc(docIndex() + 1) });
const docList = h('div', { class: 'pop doclist' });
const countB = h('button', { type: 'button', class: 'pct', 'data-tip': 'All diagrams', onclick: (e: Event) => { e.stopPropagation(); help.classList.remove('show'); buildDocList(); docList.classList.toggle('show'); } });
function buildDocList() {
  const names = docNames();
  docList.replaceChildren(h('h3', {}, 'Diagrams'),
    ...names.map((n, i) => h('div', { class: 'doc' + (i === docIndex() ? ' on' : '') },
      h('button', { type: 'button', class: 'doc-name', onclick: () => { docList.classList.remove('show'); switchDoc(i); } }, h('i', {}, String(i + 1)), h('span', {}, n || 'Untitled')),
      h('button', { type: 'button', class: 'icon', html: icons.trash, 'aria-label': `Delete ${n}`, onclick: () => { if (confirm(`Delete “${n || 'Untitled'}”? This can't be undone.`)) { closeDoc(i); buildDocList(); } } }))),
    h('button', { type: 'button', class: 'doc-new', onclick: () => { docList.classList.remove('show'); newDiagram(); } }, '+  New diagram'));
}
const help = h('div', { class: 'pop help' },
  h('h3', {}, 'Shortcuts'),
  ...([
    ['Tools', 'V H A L C W P T R O G F D E'], ['Edit a label', 'Double-click or Enter'], ['Subscript / superscript', 'P_1   x^2'],
    ['Presets', 'N'], ['Previous / next diagram', ',   .'], ['Straight angles / squares', 'Shift'], ['Magnet on / off', 'M'], ['Ignore snapping while dragging', 'Alt'], ['Add / remove a curve point', 'Alt-click'],
    ['Pan', 'Space-drag or scroll'], ['Zoom', 'Pinch or ⌘-scroll'], ['Duplicate', '⌘D'], ['Copy / paste', '⌘C  ⌘V'], ['Group / ungroup', '⌘G  ⇧⌘G'], ['Write in a figure', 'Double-click inside'],
    ['Undo / redo', '⌘Z  ⇧⌘Z'], ['Nudge', 'Arrow keys (Shift ×10)'], ['Export', '⌘E'], ['Delete', '⌫'],
  ] as const).map(([a, b]) => h('div', {}, h('span', {}, a), h('kbd', {}, b))));
hud.append(
  h('div', { class: 'group' }, undoB, redoB),
  h('div', { class: 'group' }, magnetB),
  h('div', { class: 'group docs' }, prevB, countB, nextB),
  h('div', { class: 'group' },
    h('button', { type: 'button', class: 'opt', html: icons.minus, 'data-tip': 'Zoom out', onclick: () => zoomTo(S.view.k / 1.25) }), pct,
    h('button', { type: 'button', class: 'opt', html: icons.plus, 'data-tip': 'Zoom in', onclick: () => zoomTo(S.view.k * 1.25) }),
    h('button', { type: 'button', html: icons.fit, 'data-tip': 'Fit diagram', onclick: fit })),
  h('div', { class: 'group opt' }, h('button', { type: 'button', html: icons.help, 'data-tip': 'Shortcuts', onclick: (e: Event) => { e.stopPropagation(); docList.classList.remove('show'); help.classList.toggle('show'); } })),
  help, docList);
window.addEventListener('pointerdown', e => {
  if (!help.contains(e.target as Node)) help.classList.remove('show');
  if (!docList.contains(e.target as Node)) docList.classList.remove('show');
});

function updateHud() {
  pct.textContent = `${Math.round(S.view.k * 100)}%`;
  undoB.disabled = !canUndo();
  redoB.disabled = !canRedo();
  magnetB.classList.toggle('on', S.doc.magnet);
  const i = docIndex(), n = docNames().length;
  countB.textContent = `${i + 1} / ${n}`;
  prevB.disabled = i === 0;
  nextB.disabled = i === n - 1;
}
on('docs', () => { editor?.done(true); multi = null; drag = null; fit(); });
on('history', updateHud);
// deleting everything on a diagram: say what happens to it, since the count below doesn't change yet
let blank = !S.doc.shapes.length, blankOf = S.doc;
on('history', () => {
  const now = !S.doc.shapes.length, same = blankOf.name === S.doc.name && docNames().length > 1;
  blankOf = S.doc;
  if (now && !blank && same) toast('This diagram is empty now — it leaves the list when you switch to another');
  blank = now;
});
on('panel', updateHud);

// ---------------------------------------------------------------- keyboard

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
const KEYS: Record<string, Tool> = { v: 'select', h: 'pan', a: 'axes', l: 'line', c: 'curve', w: 'arrow', p: 'point', t: 'text', r: 'rect', o: 'ellipse', g: 'area', f: 'fill', d: 'pen', e: 'eraser' };

window.addEventListener('keydown', e => {
  if (typing(e.target)) {
    if (e.key === 'Escape' || e.key === 'Enter') (e.target as HTMLElement).blur();
    return;
  }
  const mod = e.metaKey || e.ctrlKey, key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (mod) {
    const act: Record<string, () => void> = {
      z: () => (e.shiftKey ? redo() : undo()), y: redo, c: copySel, v: paste, d: duplicateSel, e: () => { if (S.mode === 'draw') openExport(); },
      x: () => { copySel(); removeSel(); }, a: () => setSel(S.doc.shapes.map(s => s.id)), g: () => (e.shiftKey ? ungroup() : group()),
      '0': () => zoomTo(1), '=': () => zoomTo(S.view.k * 1.25), '-': () => zoomTo(S.view.k / 1.25),
    };
    if (act[key]) { e.preventDefault(); act[key](); }
    return;
  }
  if (key === ' ') { space = true; svg.classList.add('grab'); e.preventDefault(); return; }
  if (key === 'Escape') {
    if (presetsEl?.classList.contains('show')) return togglePresets(false);
    if (multi || drag) { multi = null; drag = null; snapMark = null; guides = []; emit('draw'); }
    else if (S.tool !== 'select') setTool('select');
    else setSel([]);
    return;
  }
  if (key === 'Enter') {
    if (multi) return finishMulti();
    const s = S.sel.size === 1 ? selected()[0] : null, k = s && defaultKey(s);
    if (s && k) { e.preventDefault(); startEdit(s, k); }
    return;
  }
  if (key === 'Backspace' || key === 'Delete') return removeSel();
  if (key.startsWith('Arrow') && S.sel.size) {
    e.preventDefault();
    const n = e.shiftKey ? 10 : 1;
    return nudge(key === 'ArrowLeft' ? -n : key === 'ArrowRight' ? n : 0, key === 'ArrowUp' ? -n : key === 'ArrowDown' ? n : 0);
  }
  if (key === 'm' && !e.altKey) return toggleMagnet();
  // (the key press must not end up typed into the search box that opening the presets focuses)
  // presets and the diagram list belong to drawing; a practice question has neither
  if (S.mode === 'learn' && (key === 'n' || key === ',' || key === '.')) return;
  if (key === 'n' && !e.altKey) { e.preventDefault(); return togglePresets(); }
  if (key === ',' || key === '.') return switchDoc(docIndex() + (key === ',' ? -1 : 1));
  if (KEYS[key] && !e.altKey) setTool(KEYS[key]);
});
window.addEventListener('keyup', e => { if (e.key === ' ') { space = false; svg.classList.remove('grab'); } });

// ---------------------------------------------------------------- boot

if (!loadSaved()) {
  S.doc.shapes = emptyAxes(0, 300);
  commit();
}
initPanel(panelEl, { fit });
initLearn({ fit });
on('mode', () => { togglePresets(false); editor?.done(true); });
emit('tool');
updateHud();
fit();
// labels are measured for selection boxes and fitting, so lay out again once the web font is in
document.fonts?.ready.then(() => fit());

// ---------------------------------------------------------------- welcome (first visit)
{
  const el = document.getElementById('welcome');
  if (el) {
    const close = (browse: boolean) => {
      try { localStorage.setItem('econ.welcome', '1'); } catch { /* storage blocked: it shows again next time */ }
      el.classList.add('out');
      setTimeout(() => el.remove(), 220);
      if (browse) togglePresets(true);
    };
    if (document.documentElement.classList.contains('seen')) el.remove();
    else {
      // the repository's star count, when GitHub answers (it does not for a private repository)
      const stars = el.querySelector<HTMLElement>('.welcome-stars');
      fetch('https://api.github.com/repos/Artevil131/IB_econ_diagrams').then(r => (r.ok ? r.json() : null)).then(d => {
        if (stars && typeof d?.stargazers_count === 'number') { stars.textContent = `★ ${d.stargazers_count}`; stars.hidden = false; }
      }).catch(() => { /* offline or rate-limited: the link stands without a count */ });
      el.addEventListener('click', e => {
        const go = (e.target as HTMLElement).closest<HTMLElement>('[data-go]')?.dataset.go;
        if (go || e.target === el) close(go === 'browse');
      });
      addEventListener('keydown', e => { if (e.key === 'Escape' && el.isConnected) close(false); });
    }
  }
}
