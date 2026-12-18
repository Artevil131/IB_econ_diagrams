import type { Dash, Doc, Shape } from './types';
import { riders, translate } from './geometry';

export type Tool =
  | 'select' | 'pan' | 'axes' | 'line' | 'curve' | 'arrow' | 'point' | 'text'
  | 'rect' | 'ellipse' | 'area' | 'fill' | 'pen' | 'eraser';

/** the single diagram saved before the app could hold several */
const OLD_KEY = 'econ-diagrams:doc:v1';
const KEY = 'econ-diagrams:library:v1';
export const INK = '#0f172a';

export const blankDoc = (): Doc => ({
  name: 'Untitled diagram', shapes: [], grid: true, gridSize: 20, magnet: true, snapGrid: true, snapObjects: true, font: 'serif',
});

export const S = {
  doc: blankDoc(),
  sel: new Set<string>(),
  tool: 'select' as Tool,
  view: { x: 0, y: 0, k: 1 },
  /** style used for the next shape drawn */
  defaults: { stroke: INK, width: 2, dash: 'solid' as Dash, fill: '#3b82f6', fillOpacity: 0.25, fontSize: 16 },
  /** bumped whenever committed geometry changes */
  version: 0,
  /** 'learn' while a practice question is on the canvas */
  mode: 'draw' as 'draw' | 'learn',
  /** a model answer shown faintly over the drawing, in the coordinates of standard axes (origin 0,300; 360 × 300) */
  ghost: null as Shape[] | null,
};

// ---- tiny event bus ----
type Ev = 'draw' | 'panel' | 'tool' | 'history' | 'docs' | 'mode';
const subs: Partial<Record<Ev, (() => void)[]>> = {};
export const on = (e: Ev, f: () => void) => { (subs[e] ??= []).push(f); };
export const emit = (e: Ev) => subs[e]?.forEach(f => f());

export const uid = () => Math.random().toString(36).slice(2, 10);
export const base = () => ({
  id: uid(), stroke: S.defaults.stroke, width: S.defaults.width, dash: S.defaults.dash, fontSize: S.defaults.fontSize,
});
const AREA_COLOURS = ['#3b82f6', '#ef4444', '#22c55e', '#f59e0b', '#8b5cf6', '#14b8a6', '#ec4899'];
/** Each new shaded area gets a colour no other area is using yet, so regions stay distinguishable. */
export function nextFill(): string {
  const used = new Set(S.doc.shapes.map(s => (s.type === 'area' ? s.fill : '')));
  return AREA_COLOURS.find(c => !used.has(c)) ?? AREA_COLOURS[S.doc.shapes.length % AREA_COLOURS.length];
}
export const find = (id: string) => S.doc.shapes.find(s => s.id === id);
export const selected = () => S.doc.shapes.filter(s => S.sel.has(s.id));

// ---- open diagrams, each with its own undo history; everything autosaves ----
interface Slot { doc: Doc; hist: string[]; hi: number }
const slotOf = (doc: Doc): Slot => ({ doc, hist: [JSON.stringify(doc)], hi: 0 });
let slots: Slot[] = [slotOf(S.doc)];
let cur = 0;

/** the user's own diagrams, set aside while a practice question has the canvas */
let home: { slots: Slot[]; cur: number } | null = null;

function save() {
  if (home) return;   // practice drawings are never saved over the user's diagrams
  try { localStorage.setItem(KEY, JSON.stringify({ cur, docs: slots.map(s => s.doc) })); } catch { /* storage full or blocked */ }
}

export function commit() {
  const s = slots[cur], j = JSON.stringify(S.doc);
  if (s.hist[s.hi] === j) return;
  s.hist = s.hist.slice(0, s.hi + 1);
  s.hist.push(j);
  if (s.hist.length > 300) s.hist.shift();
  s.hi = s.hist.length - 1;
  S.version++;
  save();
  emit('history');
}

function restore() {
  const s = slots[cur];
  S.doc = s.doc = JSON.parse(s.hist[s.hi]);
  S.sel = new Set([...S.sel].filter(id => find(id)));
  S.version++;
  save();
  emit('history'); emit('panel'); emit('draw');
}
export const canUndo = () => slots[cur].hi > 0;
export const canRedo = () => slots[cur].hi < slots[cur].hist.length - 1;
export function undo() { if (canUndo()) { slots[cur].hi--; restore(); } }
export function redo() { if (canRedo()) { slots[cur].hi++; restore(); } }
/** Throws away changes that were never committed, e.g. a drag that was interrupted. */
export function revert() {
  const s = slots[cur];
  if (JSON.stringify(S.doc) !== s.hist[s.hi]) restore();
}

/** Returns true when saved diagrams were restored. */
export function loadSaved(): boolean {
  let list: Doc[] = [], at = 0;
  try {
    const lib = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (lib && Array.isArray(lib.docs) && lib.docs.length) { list = lib.docs; at = lib.cur | 0; }
    else {
      const old = localStorage.getItem(OLD_KEY);
      if (old) list = [JSON.parse(old)];
    }
  } catch { /* ignore */ }
  // emptied diagrams don't come back (the one that was open stays, so there is always something to show)
  const kept = list.filter((d, i) => i === at || d?.shapes?.length);
  at = kept.indexOf(list[at]);
  list = kept;
  const ok = list.length > 0;
  slots = (ok ? list : [blankDoc()]).map(d => slotOf({ ...blankDoc(), ...d }));
  cur = Math.max(0, Math.min(slots.length - 1, at));
  S.doc = slots[cur].doc;
  return ok;
}

function show(i: number) {
  cur = i;
  S.doc = slots[i].doc;
  S.sel.clear();
  S.version++;
  save();
  emit('history'); emit('panel'); emit('docs'); emit('draw');
}
/** Puts a practice canvas in place of the user's diagrams (which wait untouched), or with null brings them back. */
export function practice(doc: Doc | null) {
  if (doc) {
    home ??= { slots, cur };
    slots = [slotOf(doc)];
    cur = 0;
  } else if (home) {
    ({ slots, cur } = home);
    home = null;
  } else return;
  S.doc = slots[cur].doc;
  S.sel.clear();
  S.ghost = null;
  S.version++;
  emit('history'); emit('panel'); emit('docs'); emit('draw');
}
export function setMode(m: 'draw' | 'learn') {
  if (S.mode === m) return;
  S.mode = m;
  document.body.classList.toggle('learn', m === 'learn');
  emit('mode');
}
export const docNames = () => slots.map(s => s.doc.name);
export const docIndex = () => cur;
/** A diagram with everything deleted from it is dropped once you leave it, so it doesn't linger in the list. */
export function switchDoc(i: number) {
  if (i < 0 || i >= slots.length || i === cur) return;
  if (!S.doc.shapes.length) { slots.splice(cur, 1); if (i > cur) i--; }
  show(i);
}
/** A diagram with nothing drawn on it yet (bare axes count as nothing). */
export const pristine = () => !S.doc.shapes.length || (S.doc.shapes.length === 1 && S.doc.shapes[0].type === 'axes');
/** Opens another diagram next to the current one; it starts with the same canvas settings. */
export function openDoc(d: Partial<Doc>) {
  const { grid, gridSize, magnet, snapGrid, snapObjects, font } = S.doc;
  const empty = !S.doc.shapes.length;   // an emptied diagram is replaced rather than left behind
  slots.splice(empty ? cur : cur + 1, empty ? 1 : 0, slotOf({ ...blankDoc(), grid, gridSize, magnet, snapGrid, snapObjects, font, ...d }));
  show(empty ? cur : cur + 1);
}
export function closeDoc(i: number) {
  if (slots.length === 1) slots = [slotOf({ ...blankDoc(), ...S.doc, name: 'Untitled diagram', shapes: [] })];
  else slots.splice(i, 1);
  show(Math.min(i < cur ? cur - 1 : cur, slots.length - 1));
}

export function replaceDoc(d: Doc) {
  S.doc = slots[cur].doc = { ...blankDoc(), ...d };
  S.sel.clear();
  commit();
  emit('panel'); emit('docs'); emit('draw');
}

// ---- selection actions ----
/** A shape's id together with the ids of everything grouped with it. */
export function mates(id: string): string[] {
  const g = find(id)?.group;
  return g ? S.doc.shapes.filter(s => s.group === g).map(s => s.id) : [id];
}

/** Grouped shapes are selected together: picking one picks them all. */
export function setSel(ids: Iterable<string>) {
  S.sel = new Set([...ids].flatMap(mates));
  emit('panel'); emit('draw');
}

export function removeSel() {
  if (!S.sel.size) return;
  S.doc.shapes = S.doc.shapes.filter(s => !S.sel.has(s.id));
  S.sel.clear();
  commit();
  emit('panel'); emit('draw');
}

export function addShapes(shapes: Shape[], select = true) {
  S.doc.shapes.push(...shapes);
  commit();
  if (select) setSel(shapes.map(s => s.id));
  else emit('draw');
}

function cloneShifted(src: Shape[], d: number): Shape[] {
  // copies of a group form a group of their own
  const groups = new Map<string, string>();
  return src.map(s => {
    const n = structuredClone(s);
    n.id = uid();
    if (n.group) n.group = groups.get(n.group) ?? (groups.set(n.group, uid()), groups.get(n.group)!);
    translate(n, d, d);
    return n;
  });
}
export function duplicateSel() {
  const c = cloneShifted(selected(), 20);
  if (c.length) addShapes(c);
}

let clip: Shape[] = [];
export function copySel() { if (S.sel.size) clip = structuredClone(selected()); }
export function paste() {
  if (!clip.length) return;
  clip = cloneShifted(clip, 20);
  addShapes(structuredClone(clip));
}

/** Whether the selection is exactly one group. */
export const isGroup = () => { const l = selected(); return l.length > 1 && !!l[0].group && l.every(s => s.group === l[0].group); };
export function group() {
  const l = selected();
  if (l.length < 2 || isGroup()) return;
  const g = uid();
  for (const s of l) s.group = g;
  commit(); emit('panel'); emit('draw');
}
export function ungroup() {
  const l = selected().filter(s => s.group);
  if (!l.length) return;
  for (const s of l) delete s.group;
  commit(); emit('panel'); emit('draw');
}

export function reorder(dir: 'front' | 'back') {
  const a = S.doc.shapes.filter(s => S.sel.has(s.id)), b = S.doc.shapes.filter(s => !S.sel.has(s.id));
  S.doc.shapes = dir === 'front' ? [...b, ...a] : [...a, ...b];
  commit();
  emit('draw');
}

/** The shapes given, plus whatever is drawn on any axes among them (unless those axes are set to change alone). */
export function withRiders(list: Shape[]): Shape[] {
  const all = new Set(list);
  for (const s of list) if (s.type === 'axes' && !s.loose) for (const r of riders(S.doc, s)) all.add(r);
  return [...all];
}

export function nudge(dx: number, dy: number) {
  for (const s of withRiders(selected())) translate(s, dx, dy);
  commit();
  emit('draw');
}

export function setTool(t: Tool) {
  S.tool = t;
  emit('tool'); emit('draw');
}
