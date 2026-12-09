import type { AxesShape, Shape } from '../types';
import { centroid, inPoly, polyInts, sampleSpline } from '../geometry';
import { textWidth } from '../render';

/**
 * Marks a drawn diagram against a model one.
 *
 * Nothing is compared by position on the page. Both diagrams are reduced to what an examiner looks for:
 * which axes are named, which curves exist and how they slope, which side of each other they lie on,
 * where the marked points sit (on which curves, level with which crossings) and which regions are shaded.
 * The drawn diagram passes a check when the same relationship holds in it, wherever and however large it was drawn.
 */

export type Group = 'Axes' | 'Curves' | 'Points' | 'Shading' | 'Labels';
export interface Check { ok: 0 | 0.5 | 1; w: number; group: Group; title: string; why?: string; key?: boolean }
/** `marks` follows how the exam marks a 2-mark diagram: 1 for the right model and change, 2 when it is also fully labelled and shows the outcome. */
export interface Result { score: number; got: number; max: number; checks: Check[]; marks: 0 | 1 | 2; verdict: string }

type V = { x: number; y: number };
type Cls = 'up' | 'down' | 'flat' | 'vertical' | 'u' | 'cap' | 'tick';
/** a marginal cost curve may be drawn as a tick, a U or simply rising */
const alike = (a: Cls, b: Cls) => a === b || (a === 'tick' && (b === 'up' || b === 'u')) || (b === 'tick' && (a === 'up' || a === 'u'));
interface Alias { stem: string; idx: number; mod: string }
interface Curve { raw: string; al: Alias[]; poly: V[]; cls: Cls; bend: number; straight: boolean; unlabelled?: boolean }
interface Point { x: number; y: number; label: string; xl: string; yl: string; dropX: boolean; dropY: boolean }
interface Area { raw: string; key: string; c: V; poly: V[] }
interface Model {
  axes: AxesShape | null; xTitle: string; yTitle: string;
  curves: Curve[]; points: Point[]; areas: Area[]; texts: string[]; arrows: V[];
  /** unlabelled straight lines running to an axis: hand-drawn dashed guides */
  guides: Curve[];
}

const TOL = 0.045;

// ---------------------------------------------------------------- labels

/** A label as shown, for messages: P_1 → P<sub>1</sub>. */
export function pretty(s: string): string {
  const esc = (t: string) => t.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!));
  return esc(s).replace(/([_^])(?:\{([^}]*)\}|([\p{L}\p{N}*′']+))/gu, (_, k, a, b) => `<${k === '_' ? 'sub' : 'sup'}>${a ?? b}</${k === '_' ? 'sub' : 'sup'}>`);
}
const clean = (s: string) => s.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[_^{}]/g, '').replace(/[′’]/g, "'").replace(/\s+/g, ' ').trim();

/** other things people write for the same curve */
const SAME: [RegExp, string][] = [
  [/^demand( curve)?$/, 'd'], [/^supply( curve)?$/, 's'], [/^aggregate demand$/, 'ad'],
  [/^(sas|short[- ]run (aggregate supply|as))$/, 'sras'], [/^(las|long[- ]run (aggregate supply|as))$/, 'lras'], [/^aggregate supply$/, 'as'],
  [/^(atc|average (total )?costs?)$/, 'ac'], [/^marginal costs?$/, 'mc'], [/^marginal revenue$/, 'mr'], [/^average revenue$/, 'ar'],
  [/^(price ceiling|max(imum)? ?price|ceiling|pc|p ?max)$/, 'pmax'], [/^(price floor|min(imum)? ?price|floor|pf|p ?min)$/, 'pmin'],
  [/^(min(imum)? ?wage|nmw|mw|w ?min)$/, 'wmin'], [/^(world (price|supply)|p ?w|s ?w|p ?world|s ?world|wp)$/, 'sw'],
  [/^(s ?d|domestic supply|s ?dom(estic)?)$/, 'sd'], [/^(d ?d|domestic demand|d ?dom(estic)?)$/, 'dd'],
  [/^(d ?l|demand for labour|labour demand|adl)$/, 'dl'], [/^(s ?l|supply of labour|labour supply|asl)$/, 'sl'],
  [/^(s ?m|ms|money supply)$/, 'sm'], [/^(d ?m|md|money demand|demand for money)$/, 'dm'],
  [/^(lorenz( curve)?|l)$/, 'lorenz'], [/^(line of (perfect |absolute )?equality|perfect equality|equality|45.*)$/, 'equality'],
  [/^(ppc|ppf)$/, 'ppc'], [/^(srpc|short[- ]run phillips curve|pc|spc)$/, 'srpc'], [/^(lrpc|long[- ]run phillips curve)$/, 'lrpc'],
  [/^(msb|marginal social benefits?)$/, 'msb'], [/^(msc|marginal social costs?)$/, 'msc'],
  [/^(mpb|marginal private benefits?)$/, 'mpb'], [/^(mpc|marginal private costs?)$/, 'mpc'],
];
function alias(part: string): Alias {
  let s = part.trim();
  const m = /^(.*?)\s*([+\-−])\s*(.+)$/.exec(s);
  let mod = '';
  if (m && m[1]) { s = m[1].trim(); mod = m[3].replace(/\s/g, ''); }
  let idx = 0;
  const n = /^(.*?[a-zπ€$])\s*(\d+|\*|')$/.exec(s);
  if (n) { s = n[1].trim(); idx = n[2] === "'" ? 1 : n[2] === '*' ? 0 : +n[2]; }
  for (const [re, to] of SAME) if (re.test(s)) { s = to; break; }
  return { stem: s.replace(/\s/g, ''), idx, mod };
}
const aliases = (raw: string): Alias[] => clean(raw).split('=').map(alias).filter(a => a.stem);
const rank = (a: Alias) => (a.mod ? 100 : 0) + a.idx;
function labelScore(r: Alias[], u: Alias[]): number {
  let best = 0;
  for (const a of r) for (const b of u) {
    let s = 0;
    if (a.stem === b.stem) s = a.idx === b.idx && !a.mod === !b.mod ? 1 : 0.7;
    else if (a.stem[0] === b.stem[0] && (a.stem.startsWith(b.stem) || b.stem.startsWith(a.stem))) s = 0.45;
    best = Math.max(best, s);
  }
  return best;
}

/** What an axis title has to say. The first row whose `is` fits the model's title decides what is accepted. */
const AXIS: { is: RegExp; ok: RegExp; say: string; trap?: [RegExp, string] }[] = [
  { is: /price level/, ok: /price level|^a?pl$|^gpl$|deflator|inflation/, say: 'Price level', trap: [/^(price|p)$/, 'On an AD/AS diagram “Price” alone is marked wrong: it is the average price level of the whole economy.'] },
  { is: /real gdp/, ok: /real (gdp|output|income|national)|national (output|income)|^y$|^gdp$|^rgdp$|^real y$/, say: 'Real GDP', trap: [/^(quantity|q|output)$/, 'On an AD/AS diagram “Quantity” is marked wrong: the horizontal axis is the real output of the whole economy.'] },
  { is: /wage/, ok: /wage|^w$|price of labou?r/, say: 'Wage rate' },
  { is: /labou?r/, ok: /labou?r|worker|employ|^q$|^l$|^ql$|^n$/, say: 'Quantity of labour' },
  { is: /interest/, ok: /interest|^i$|^r$/, say: 'Interest rate' },
  { is: /money|loanable/, ok: /money|loanable|funds|^q$|quantity/, say: 'Quantity of money' },
  { is: /price of .* in /, ok: /price of|exchange rate|value of|per|\/|in (us)?\$|^e$|^er$/, say: 'Price of the currency in another currency (the exchange rate)', trap: [/^(price|p)$/, 'Say what the price is measured in: the price of this currency in another currency.'] },
  { is: /quantity of [€$£¥]/, ok: /quantity|^q$/, say: 'Quantity of the currency' },
  { is: /inflation/, ok: /inflation|^π$|price level/, say: 'Inflation rate' },
  { is: /unemployment/, ok: /unemployment|^u$/, say: 'Unemployment rate' },
  { is: /income/, ok: /income|^y$|gdp|gni/, say: 'Income (cumulative %)' },
  { is: /population/, ok: /population|household|people/, say: 'Cumulative % of population' },
  { is: /time/, ok: /time|^t$|year/, say: 'Time' },
  { is: /balance/, ok: /balance|current account|surplus|deficit|trade/, say: 'Current account balance' },
  { is: /good/, ok: /^(?!(p|q|x|y|pl|price|quantity|price level|real gdp)$).+/, say: 'a good or group of goods', trap: [/^(p|q|x|y|pl|price|quantity|price level|real gdp)$/, 'A PPC shows quantities of two goods: name them (for example “Capital goods” and “Consumer goods”). Price and quantity, or bare X and Y, lose the marks.'] },
  { is: /price, costs?, revenue/, ok: /price|cost|revenue|^p$|^\$$|^c$|^r$/, say: 'Price, costs, revenue' },
  { is: /price, costs?, benefits?/, ok: /price|cost|benefit|^p$|^\$$/, say: 'Price, costs, benefits' },
  { is: /price/, ok: /price|^p$|^\$$/, say: 'Price' },
  { is: /quantity/, ok: /quantity|^q$|output|^qty$/, say: 'Quantity' },
];
const SHADE: [RegExp, string][] = [
  [/welfare loss|dead ?weight|dwl|welfare (cost|lost)|allocative/, 'dwl'], [/consumer surplus|^cs$/, 'cs'], [/producer surplus|^ps$/, 'ps'],
  [/tariff/, 'tariff'], [/quota/, 'quota'], [/subsid|government (spending|cost|expenditure)/, 'subsidy'], [/tax|government revenue/, 'tax'],
  [/gained|gain/, 'gain'], [/lost/, 'lost'], [/loss/, 'loss'], [/profit/, 'profit'], [/welfare gain/, 'wgain'],
];
const shadeKey = (raw: string) => { const c = clean(raw); return SHADE.find(([re]) => re.test(c))?.[1] ?? c; };
/** captions the model writes next to a gap or region, and what counts as the same thing */
const NOTES: [RegExp, RegExp, string][] = [
  [/shortage/, /shortage|excess demand/, 'the shortage (excess demand)'],
  [/surplus/, /surplus|excess supply/, 'the surplus (excess supply)'],
  [/deflationary gap/, /deflationary|recessionary|negative output|output gap/, 'the deflationary (recessionary) gap'],
  [/inflationary gap/, /inflationary|positive output|output gap/, 'the inflationary gap'],
  [/unemployment/, /unemploy|surplus|excess supply/, 'the unemployment (excess supply of labour)'],
  [/imports/, /import/, 'the quantity of imports'],
  [/exports/, /export/, 'the quantity of exports'],
];

// ---------------------------------------------------------------- geometry (axis lengths, y up)

const d2 = (a: V, b: V) => Math.hypot(a.x - b.x, a.y - b.y);
function distTo(p: V, poly: V[]): number {
  let best = Infinity;
  for (let i = 0; i < poly.length - 1; i++) {
    const a = poly[i], b = poly[i + 1], dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
    best = Math.min(best, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy));
  }
  return poly.length === 1 ? d2(p, poly[0]) : best;
}
/** the curve's other coordinate at a given x (k = 'x') or y (k = 'y'); null outside its span */
function at(poly: V[], v: number, k: 'x' | 'y'): number | null {
  const o = k === 'x' ? 'y' : 'x';
  for (let i = 0; i < poly.length - 1; i++) {
    const a = poly[i], b = poly[i + 1], lo = Math.min(a[k], b[k]), hi = Math.max(a[k], b[k]);
    if (v < lo - 1e-9 || v > hi + 1e-9) continue;
    if (hi - lo < 1e-9) return (a[o] + b[o]) / 2;
    return a[o] + ((v - a[k]) / (b[k] - a[k])) * (b[o] - a[o]);
  }
  return null;
}
const span = (poly: V[], k: 'x' | 'y'): [number, number] => [Math.min(...poly.map(p => p[k])), Math.max(...poly.map(p => p[k]))];

function shapeOf(poly: V[]): { cls: Cls; bend: number } {
  const a = poly[0].x <= poly[poly.length - 1].x ? poly[0] : poly[poly.length - 1];
  const b = a === poly[0] ? poly[poly.length - 1] : poly[0];
  const [x0, x1] = span(poly, 'x'), [y0, y1] = span(poly, 'y');
  if (x1 - x0 < 0.05 && y1 - y0 > 0.1) return { cls: 'vertical', bend: 0 };
  if (y1 - y0 < 0.05) return { cls: 'flat', bend: 0 };
  const lo = Math.min(a.y, b.y), hi = Math.max(a.y, b.y);
  if (lo - y0 > 0.06 && y1 - hi < lo - y0) return { cls: hi - lo > 2.5 * (lo - y0) ? 'tick' : 'u', bend: 0 };
  if (y1 - hi > 0.06) return { cls: 'cap', bend: 0 };
  // how far the curve bows away from the straight line between its ends (positive = above it)
  let bend = 0;
  for (const p of poly) {
    const t = (p.x - a.x) / (b.x - a.x || 1e-9), dev = p.y - (a.y + t * (b.y - a.y));
    if (Math.abs(dev) > Math.abs(bend)) bend = dev;
  }
  return { cls: b.y > a.y ? 'up' : 'down', bend };
}

/** How far curve A sits from curve B across the stretch they share: measured up (k = 'x') or to the right (k = 'y'). */
function gap(A: Curve, B: Curve): { min: number; max: number; mean: number; k: 'x' | 'y' } | null {
  const first: 'x' | 'y' = A.cls === 'vertical' || B.cls === 'vertical' ? 'y' : 'x';
  for (const k of [first, first === 'x' ? 'y' : 'x'] as const) {
    const ra = span(A.poly, k), rb = span(B.poly, k), lo = Math.max(ra[0], rb[0]), hi = Math.min(ra[1], rb[1]);
    if (hi - lo < 0.08) continue;
    let min = Infinity, max = -Infinity, sum = 0, n = 0;
    for (let i = 0; i <= 20; i++) {
      const t = lo + (hi - lo) * (0.06 + 0.88 * (i / 20)), ya = at(A.poly, t, k), yb = at(B.poly, t, k);
      if (ya === null || yb === null) continue;
      const g = ya - yb;
      min = Math.min(min, g); max = Math.max(max, g); sum += g; n++;
    }
    if (n > 4) return { min, max, mean: sum / n, k };
  }
  return null;
}
type Rel = 'cross' | 'over' | 'under';
const relOf = (g: { min: number; max: number; mean: number }): Rel => (g.min < -0.025 && g.max > 0.025 ? 'cross' : g.mean > 0 ? 'over' : 'under');
/** crossings of two curves; curves that only come close (a tangency) count as meeting at their nearest point */
function meets(A: Curve, B: Curve): V[] {
  const hits = polyInts(A.poly, B.poly);
  const dense = (poly: V[]) => (poly.length > 2 ? poly : Array.from({ length: 41 }, (_, i) => ({ x: poly[0].x + ((poly[1].x - poly[0].x) * i) / 40, y: poly[0].y + ((poly[1].y - poly[0].y) * i) / 40 })));
  let best: V | null = null, bd = 0.05;
  for (const p of dense(A.poly)) { const d = distTo(p, B.poly); if (d < bd) { bd = d; best = p; } }
  return best && !hits.some(h => d2(h, best!) < 0.03) ? [...hits, best] : hits;
}

// ---------------------------------------------------------------- reading a diagram

function read(shapes: Shape[]): Model {
  const axesAll = shapes.filter((s): s is AxesShape => s.type === 'axes').sort((a, b) => b.w * b.h - a.w * a.h);
  const ax = axesAll[0] ?? null;
  // without axes the drawing's own extent stands in, so the rest can still be compared
  let fx = 0, fy = 300, fw = 360, fh = 300;
  if (ax) { fx = ax.x; fy = ax.y; fw = ax.w; fh = ax.h; }
  const N = (p: V): V => ({ x: (p.x - fx) / fw, y: (fy - p.y) / fh });
  const m: Model = { axes: ax, xTitle: '', yTitle: '', curves: [], points: [], areas: [], texts: [], arrows: [], guides: [] };
  const filled = (t: string) => (t && t.trim() !== '?' ? t.trim() : '');
  if (ax) { m.xTitle = filled(ax.xLabel); m.yTitle = filled(ax.yLabel); }

  const texts: { s: string; c: V; used?: boolean }[] = [];
  const curve = (raw: string, pts: V[]): Curve => {
    const poly = pts.map(N), sh = shapeOf(poly);
    return { raw, al: aliases(raw), poly, cls: sh.cls, bend: sh.bend, straight: pts.length === 2 };
  };
  for (const s of shapes) {
    if (s.type === 'line' || s.type === 'curve' || s.type === 'pen') {
      const pts = s.type === 'line' ? [{ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }] : s.type === 'curve' ? sampleSpline(s.pts, 10) : s.pts;
      if (pts.length < 2) continue;
      const label = s.type === 'pen' ? '' : s.label.trim();
      if (s.type !== 'pen' && (s.arrowStart || s.arrowEnd) && !label) {
        const a = N(pts[0]), b = N(pts[pts.length - 1]);
        if (s.arrowStart !== s.arrowEnd) m.arrows.push(s.arrowEnd ? { x: b.x - a.x, y: b.y - a.y } : { x: a.x - b.x, y: a.y - b.y });
        continue;
      }
      const c = curve(label, pts);
      const [x0] = span(c.poly, 'x'), [y0] = span(c.poly, 'y');
      // an unlabelled straight line that runs into an axis is a guide line, not a curve
      if (!label && c.straight && ((c.cls === 'vertical' && y0 < 0.05) || (c.cls === 'flat' && x0 < 0.05)) && s.type === 'line' && s.dash !== 'solid') m.guides.push(c);
      else m.curves.push(c);
    } else if (s.type === 'point') {
      const p = N(s);
      m.points.push({ ...p, label: s.label.trim(), xl: s.dropX ? s.xLabel.trim() : '', yl: s.dropY ? s.yLabel.trim() : '', dropX: s.dropX, dropY: s.dropY });
    } else if (s.type === 'text') {
      if (!s.text.trim()) continue;
      texts.push({ s: s.text.trim(), c: N({ x: s.x + textWidth(s.text, s.fontSize) / 2, y: s.y - s.fontSize * 0.35 }) });
    } else if (s.type === 'area') {
      const poly = s.pts.map(N);
      if (poly.length > 2) m.areas.push({ raw: s.label.trim(), key: '', c: N(centroid(s.pts)), poly });
    } else if (s.type === 'rect' && s.fill !== 'none' && s.fillOpacity > 0.04) {
      const poly = [{ x: s.x, y: s.y }, { x: s.x + s.w, y: s.y }, { x: s.x + s.w, y: s.y + s.h }, { x: s.x, y: s.y + s.h }];
      m.areas.push({ raw: '', key: '', c: N(centroid(poly)), poly: poly.map(N) });
    }
  }
  // typed text can stand in for an axis title…
  const take = (ok: (c: V) => boolean, near: V) => {
    const t = texts.filter(t => !t.used && ok(t.c)).sort((a, b) => d2(a.c, near) - d2(b.c, near))[0];
    if (t) t.used = true;
    return t?.s ?? '';
  };
  if (!m.xTitle) m.xTitle = take(c => c.y < -0.04 && c.x > 0.45, { x: 1, y: -0.14 });
  if (!m.yTitle) m.yTitle = take(c => (c.y > 0.92 && c.x < 0.5) || (c.x < -0.12 && c.y > 0.4), { x: 0, y: 1.08 });
  // …for the label of a shaded area it sits on…
  for (const a of m.areas) if (!a.raw) { const t = texts.find(t => !t.used && inPoly(t.c, a.poly)); if (t) { t.used = true; a.raw = t.s; } }
  // …and for the name of a curve it is written beside
  const near = m.curves.filter(c => !c.raw).flatMap(c => texts.filter(t => !t.used && t.c.y > -0.02 && t.c.x > -0.02).map(t => ({ c, t, d: distTo(t.c, c.poly) })));
  for (const o of near.sort((a, b) => a.d - b.d)) if (!o.c.raw && !o.t.used && o.d < 0.3) { o.c.raw = o.t.s; o.c.al = aliases(o.t.s); o.t.used = true; }
  // an area without a name of its own belongs with the one before it (the second welfare triangle of a tariff)
  let last = '';
  for (const a of m.areas) { if (a.raw) last = a.raw; else a.raw = last; a.key = shadeKey(a.raw); }
  // labels written by hand under or beside the axes
  const marks = texts.filter(t => !t.used && (t.c.y < 0 || t.c.x < 0));
  const markAt = (x: number, y: number) => marks.find(t => (y < 0 ? Math.abs(t.c.x - x) < 0.06 && t.c.y > -0.2 : Math.abs(t.c.y - y) < 0.06 && t.c.x > -0.35))?.s ?? '';
  // hand-drawn guides become points with lines to the axes
  for (const g of m.guides) {
    const tip: V = g.cls === 'vertical' ? { x: g.poly[0].x, y: span(g.poly, 'y')[1] } : { x: span(g.poly, 'x')[1], y: g.poly[0].y };
    let p = m.points.find(p => d2(p, tip) < TOL);
    if (!p) m.points.push(p = { ...tip, label: '', xl: '', yl: '', dropX: false, dropY: false });
    if (g.cls === 'vertical') { p.dropX = true; p.xl ||= markAt(tip.x, -1) || '·'; } else { p.dropY = true; p.yl ||= markAt(-1, tip.y) || '·'; }
  }
  for (const p of m.points) { if (p.dropX && !p.xl) p.xl = markAt(p.x, -1); if (p.dropY && !p.yl) p.yl = markAt(-1, p.y); }
  m.texts = [...texts.map(t => t.s), ...m.areas.map(a => a.raw), ...m.curves.map(c => c.raw), ...m.points.flatMap(p => [p.label, p.xl, p.yl])].map(clean).filter(Boolean);
  return m;
}

// ---------------------------------------------------------------- matching the drawn curves to the model's

function match(ref: Model, usr: Model): Map<Curve, Curve> {
  const map = new Map<Curve, Curve>(), used = new Set<Curve>();
  const pair = (r: Curve, u: Curve) => { map.set(r, u); used.add(u); };
  // curves that come in numbered sets (S₁, S₂ …): the lowest number is the original; the rest are told apart by where they lie
  const fams = new Map<string, Curve[]>();
  for (const r of ref.curves) if (r.al[0]) fams.set(r.al[0].stem, [...(fams.get(r.al[0].stem) ?? []), r]);
  for (const [stem, rs] of fams) {
    if (rs.length < 2) continue;
    const of = (c: Curve) => c.al.find(a => a.stem === stem);
    const us = usr.curves.filter(u => !used.has(u) && of(u)).sort((a, b) => rank(of(a)!) - rank(of(b)!));
    rs.sort((a, b) => rank(of(a)!) - rank(of(b)!));
    if (!us.length) continue;
    pair(rs[0], us[0]);
    const rest = rs.slice(1), cand = us.slice(1);
    const side = (a: Curve, b: Curve) => { const g = gap(a, b); return g ? relOf(g) : null; };
    // every way of handing the remaining drawn curves to the remaining model curves; the one that agrees best wins
    let best: Curve[] = [], bs = -1;
    const go = (i: number, pick: Curve[]) => {
      if (i === rest.length || pick.length === cand.length) {
        let s = 0;
        pick.forEach((u, j) => { if (side(rest[j], rs[0]) === side(u, us[0])) s += 2; if (alike(rest[j].cls, u.cls)) s++; s += labelScore(rest[j].al, u.al) * 0.1; });
        if (s > bs) { bs = s; best = pick.slice(); }
        return;
      }
      for (const u of cand) if (!pick.includes(u)) go(i + 1, [...pick, u]);
    };
    go(0, []);
    best.forEach((u, j) => pair(rest[j], u));
  }
  // everything else by name, best matches first
  const opts: { r: Curve; u: Curve; s: number }[] = [];
  for (const r of ref.curves) if (!map.has(r) && r.al.length)
    for (const u of usr.curves) if (!used.has(u) && u.al.length) {
      const s = labelScore(r.al, u.al);
      if (s >= 0.45) opts.push({ r, u, s: s + (alike(r.cls, u.cls) ? 0.2 : 0) });
    }
  for (const o of opts.sort((a, b) => b.s - a.s)) if (!map.has(o.r) && !used.has(o.u)) pair(o.r, o.u);
  // a model curve nobody named: the nearest unnamed curve of the right kind stands in, and loses the labelling mark
  const mid = (c: Curve) => c.poly[Math.floor(c.poly.length / 2)];
  for (const r of ref.curves) if (!map.has(r)) {
    const u = [...usr.curves, ...usr.guides].filter(u => !used.has(u) && !u.raw && alike(u.cls, r.cls)).sort((a, b) => d2(mid(a), mid(r)) - d2(mid(b), mid(r)))[0];
    if (u && (d2(mid(u), mid(r)) < 0.4 || !r.raw)) { pair(r, u); if (r.raw) u.unlabelled = true; }
  }
  return map;
}

// ---------------------------------------------------------------- marking

const SLOPE: Record<Cls, string> = { tick: 'dips and then rises', up: 'slopes upward', down: 'slopes downward', flat: 'is horizontal', vertical: 'is vertical', u: 'is U-shaped', cap: 'rises and then falls' };
const name = (c: Curve) => (c.raw ? `<b>${pretty(c.raw)}</b>` : 'the curve');

export function grade(model: Shape[], drawn: Shape[]): Result {
  const ref = read(model), usr = read(drawn), checks: Check[] = [];
  const add = (group: Group, w: number, ok: number, title: string, why?: string, key = false) => checks.push({ group, w, ok: (ok >= 1 ? 1 : ok > 0 ? 0.5 : 0) as 0 | 0.5 | 1, title, why: ok >= 1 ? undefined : why, key });

  // ---- axes
  for (const [side, want, got] of [['vertical', ref.yTitle, usr.yTitle], ['horizontal', ref.xTitle, usr.xTitle]] as const) {
    if (!want) continue;
    const rule = AXIS.find(a => a.is.test(clean(want))), g = clean(got);
    const ok = !!g && (rule ? rule.ok.test(g) : g.includes(clean(want)) || clean(want).includes(g));
    const trap = rule?.trap && rule.trap[0].test(g) ? rule.trap[1] : '';
    add('Axes', 1, ok ? 1 : 0, `The ${side} axis is labelled ${rule?.say ?? want}`,
      !usr.axes ? 'Draw a pair of axes first.' : !g ? `The ${side} axis has no title yet. Double-click its “?” and type one — here it is “${want.replace(/[_^{}]/g, '')}”.` : trap || `“${got}” is not what this axis measures: it should be ${rule?.say ?? want}.`);
  }

  // ---- curves
  const map = match(ref, usr);
  for (const r of ref.curves) {
    const u = map.get(r), what = name(r);
    if (!u) { add('Curves', 1.5, 0, `${what} is drawn and labelled`, `There is no curve labelled ${what}. It ${SLOPE[r.cls]}.`); continue; }
    // (the 45° line of a Lorenz diagram is accepted without a label)
    add('Curves', 1, u.unlabelled && r.al[0]?.stem !== 'equality' ? 0.5 : 1, `${what} is drawn and labelled`, `A curve is where ${what} should be, but it has no label. Select it and type the label.`);
    const bent = !r.straight && Math.abs(r.bend) > 0.07 && (r.cls === 'up' || r.cls === 'down');
    const kind = alike(u.cls, r.cls);
    const bendOk = !bent || Math.sign(u.bend) === Math.sign(r.bend) && Math.abs(u.bend) > 0.03;
    add('Curves', 0.5, !kind ? 0 : bendOk ? 1 : 0.5, `${what} ${SLOPE[r.cls]}${bent ? (r.bend > 0 ? ', bowed outward' : ', bowed inward') : ''}`,
      !kind ? `Yours ${SLOPE[u.cls]}; ${what} ${SLOPE[r.cls]}.` : `The slope is right, but it should be a curve that bows ${r.bend > 0 ? 'outward (away from the origin)' : 'inward'}, not a straight line.`);
  }
  // which side of each other the curves lie on (shifts, and curves that never cross)
  for (let i = 0; i < ref.curves.length; i++) for (let j = i + 1; j < ref.curves.length; j++) {
    const a = ref.curves[i], b = ref.curves[j], g = gap(b, a);
    if (!g || relOf(g) === 'cross' || Math.abs(g.mean) < 0.03) continue;
    const ua = map.get(a), ub = map.get(b);
    if (!ua || !ub) continue;
    const fam = a.al[0]?.stem === b.al[0]?.stem, sloped = a.cls === 'up' || a.cls === 'down';
    // a shift is described sideways (S₂ to the left of S₁); other pairs as above or below
    const k: 'x' | 'y' = g.k === 'y' || (fam && sloped) ? 'y' : 'x';
    const dir = (c: Curve, d: Curve) => {
      const lo = Math.max(span(c.poly, k)[0], span(d.poly, k)[0]), hi = Math.min(span(c.poly, k)[1], span(d.poly, k)[1]);
      if (hi - lo < 0.06) { const gg = gap(c, d); return gg ? Math.sign(gg.mean) * (gg.k === k ? 1 : (c.cls === 'up' ? -1 : 1)) : 0; }
      let s = 0;
      for (let t = 0.1; t < 1; t += 0.1) { const p = at(c.poly, lo + (hi - lo) * t, k), q = at(d.poly, lo + (hi - lo) * t, k); if (p !== null && q !== null) s += p - q; }
      return Math.abs(s) < 0.09 ? 0 : Math.sign(s);
    };
    const want = dir(b, a), have = dir(ub, ua);
    if (!want) continue;
    const word = (s: number) => (k === 'y' ? (s > 0 ? 'to the right of' : 'to the left of') : s > 0 ? 'above' : 'below');
    add('Curves', 2, have === want ? 1 : 0, `${name(b)} lies ${word(want)} ${name(a)}`, have ? `Yours is ${word(have)} it.` : 'In yours the two are on top of each other or cross.', true);
  }

  // ---- points
  const taken = new Set<Point>();
  const on = (m: Model, p: V, tol: number) => m.curves.filter(c => distTo(p, c.poly) < tol);
  const sideOf = (p: V, c: Curve): number => {
    const k: 'x' | 'y' = c.cls === 'vertical' ? 'y' : 'x', v = at(c.poly, p[k], k);
    return v === null ? 0 : Math.abs(p[k === 'x' ? 'y' : 'x'] - v) < 0.035 ? 0 : Math.sign(p[k === 'x' ? 'y' : 'x'] - v);
  };
  const ptMap = new Map<Point, Point>();
  for (const rp of ref.points) {
    const cs = on(ref, rp, 0.022);
    let title = '', why = '', target: V[] | null = null, cand: Point | undefined;
    const need = cs.filter(c => !map.get(c));
    if (cs.length >= 2) {
      const [a, b] = cs;
      title = `The point where ${name(a)} meets ${name(b)} is marked`;
      if (need.length) why = `Draw and label ${need.map(name).join(' and ')} first.`;
      else {
        const hits = meets(map.get(a)!, map.get(b)!);
        if (!hits.length) why = `In your diagram ${name(a)} and ${name(b)} do not meet.`;
        else { target = hits; why = `Mark the point where ${name(a)} meets ${name(b)}: the Point tool snaps to the crossing and adds the dashed lines.`; }
      }
    } else if (cs.length === 1) {
      const c = cs[0];
      // is it level with, or directly above or below, a crossing of two other curves?
      let link: { a: Curve; b: Curve; k: 'x' | 'y' } | null = null;
      outer: for (let i = 0; i < ref.curves.length; i++) for (let j = i + 1; j < ref.curves.length; j++) {
        const a = ref.curves[i], b = ref.curves[j];
        if (a === c && b === c) continue;
        for (const h of polyInts(a.poly, b.poly)) {
          if (d2(h, rp) < 0.03) continue;
          if (Math.abs(h.x - rp.x) < 0.012) { link = { a, b, k: 'x' }; break outer; }
          if (Math.abs(h.y - rp.y) < 0.012) { link = { a, b, k: 'y' }; break outer; }
        }
      }
      const uc = map.get(c);
      if (link) {
        title = `A point on ${name(c)} ${link.k === 'x' ? 'directly above or below' : 'level with'} where ${name(link.a)} meets ${name(link.b)}`;
        const ua = map.get(link.a), ub = map.get(link.b);
        if (!uc || !ua || !ub) why = `Draw and label ${[c, link.a, link.b].filter(x => !map.get(x)).map(name).join(' and ')} first.`;
        else {
          const hit = polyInts(ua.poly, ub.poly).sort((p, q) => d2(p, rp) - d2(q, rp))[0];
          const v = hit && at(uc.poly, hit[link.k], link.k);
          if (!hit || v === null || v === undefined) why = `In your diagram ${name(link.a)} and ${name(link.b)} do not meet where they should.`;
          else { target = [link.k === 'x' ? { x: hit.x, y: v } : { x: v, y: hit.y }]; why = `Mark the point on ${name(c)} ${link.k === 'x' ? 'at the quantity' : 'at the level'} where ${name(link.a)} meets ${name(link.b)}.`; }
        }
      } else {
        title = `A point is marked on ${name(c)}`;
        if (!uc) why = `Draw and label ${name(c)} first.`;
        else {
          cand = usr.points.filter(p => !taken.has(p) && distTo(p, uc.poly) < TOL).sort((p, q) => d2(p, rp) - d2(q, rp))[0];
          why = `Mark a point on ${name(c)} with the Point tool.`;
        }
      }
    } else {
      // a point on no curve: what matters is which side of each curve it is on
      const sig = ref.curves.map(c => [c, sideOf(rp, c)] as const).filter(([, s]) => s);
      if (!sig.length) continue;
      const say = sig.map(([c, s]) => `${c.cls === 'vertical' ? (s > 0 ? 'to the right of' : 'to the left of') : s > 0 ? 'above' : 'below'} ${name(c)}`).join(' and ');
      title = `A point ${say}${rp.label ? ` (${pretty(rp.label)})` : ''}`;
      cand = usr.points.filter(p => !taken.has(p) && sig.every(([c, s]) => { const u = map.get(c); return u && sideOf(p, u) === s; })).sort((p, q) => d2(p, rp) - d2(q, rp))[0];
      why = `Mark a point ${say}.`;
    }
    const near = (p: V) => Math.min(...target!.map(t => d2(p, t)));
    if (target) cand = usr.points.filter(p => !taken.has(p) && near(p) < 0.055).sort((p, q) => near(p) - near(q))[0];
    if (cand) { taken.add(cand); ptMap.set(rp, cand); }
    add('Points', 1, cand ? 1 : 0, title, why);
    const wx = rp.dropX && !!rp.xl, wy = rp.dropY && !!rp.yl;
    if (wx || wy) {
      const gx = !wx || (!!cand && cand.dropX && !!cand.xl), gy = !wy || (!!cand && cand.dropY && !!cand.yl);
      const lab = [wx && pretty(rp.xl), wy && pretty(rp.yl)].filter(Boolean).join(' and ');
      add('Labels', 0.5, gx && gy ? 1 : (wx && wy && (gx || gy)) && cand ? 0.5 : 0, `…with a dashed line to ${wx && wy ? 'each axis' : wx ? 'the horizontal axis' : 'the vertical axis'}, labelled (${lab})`,
        !cand ? 'Mark the point first.' : `Show the value on ${!gx && !gy ? 'both axes' : !gx ? 'the horizontal axis' : 'the vertical axis'}: a dashed line from the point to the axis, with a label such as ${pretty(!gx ? rp.xl : rp.yl)}.`);
    }
  }

  // ---- shading
  const where = (m: Model, c: V, cmap: (c: Curve) => Curve | undefined, pmap: (p: Point) => Point | undefined, base: Model) => {
    // the same questions are asked of both diagrams: which side of each curve, and of each marked point, is the middle of the area on?
    const out: number[] = [];
    for (const rc of base.curves) { const u = cmap(rc); out.push(u ? sideOf(c, u) : 9); }
    for (const rp of base.points) { const u = pmap(rp); out.push(u ? (Math.abs(c.x - u.x) < 0.03 ? 0 : Math.sign(c.x - u.x)) : 9, u ? (Math.abs(c.y - u.y) < 0.03 ? 0 : Math.sign(c.y - u.y)) : 9); }
    void m;
    return out;
  };
  const usedArea = new Set<Area>();
  for (const ra of ref.areas) {
    const want = where(ref, ra.c, c => c, p => p, ref);
    const fit = (ua: Area) => {
      const have = where(usr, ua.c, c => map.get(c), p => ptMap.get(p), ref);
      let same = 0, n = 0;
      want.forEach((w, i) => { if (w === 0 || have[i] === 9) return; n++; if (have[i] === w) same++; });
      return n ? same / n : 0;
    };
    const say: string[] = [];
    ref.curves.forEach((c, i) => { if (want[i]) say.push(`${c.cls === 'vertical' ? (want[i] > 0 ? 'right of' : 'left of') : want[i] > 0 ? 'above' : 'below'} ${name(c)}`); });
    const place = say.slice(0, 4).join(', ');
    const label = ra.raw ? `<b>${ra.raw}</b>` : 'The area';
    const named = usr.areas.filter(a => !usedArea.has(a) && ra.raw && a.key === ra.key).map(a => ({ a, f: fit(a) })).sort((x, y) => y.f - x.f)[0];
    const any = usr.areas.filter(a => !usedArea.has(a)).map(a => ({ a, f: fit(a) })).sort((x, y) => y.f - x.f)[0];
    if (named && named.f >= 0.8) { usedArea.add(named.a); add('Shading', 1.5, 1, `${label} is shaded in the right place`); }
    else if (any && any.f >= 0.8) { usedArea.add(any.a); add('Shading', 1.5, ra.raw ? 0.5 : 1, `${label} is shaded in the right place`, `The right region is shaded, but it is not labelled. Select the area and name it “${ra.raw}”.`); }
    else if (named) { usedArea.add(named.a); add('Shading', 1.5, 0.5, `${label} is shaded in the right place`, `You shaded an area with this name, but not the right region. It lies ${place}.`); }
    else add('Shading', 1.5, 0, `${label} is shaded in the right place`, `Shade the region that lies ${place}${ra.raw ? `, and label it “${ra.raw}”` : ''}. The Fill tool shades a closed region in one click.`);
  }

  // ---- captions and arrows
  const refTexts = model.filter(s => s.type === 'text').map(s => clean((s as { text: string }).text));
  for (const [is, ok, say] of NOTES)
    if (refTexts.some(t => is.test(t))) add('Labels', 1, usr.texts.some(t => ok.test(t)) ? 1 : 0, `The diagram shows ${say}`, `Label ${say}: type it next to the gap between the two quantities.`);
  if (ref.arrows.length) {
    const one = ref.arrows.every(a => Math.sign(a.x) === Math.sign(ref.arrows[0].x));
    const ok = usr.arrows.some(u => !one || (Math.abs(ref.arrows[0].x) > Math.abs(ref.arrows[0].y) ? Math.sign(u.x) === Math.sign(ref.arrows[0].x) : Math.sign(u.y) === Math.sign(ref.arrows[0].y)));
    add('Labels', 0.5, ok ? 1 : 0, 'An arrow shows the direction of the change', usr.arrows.length ? 'Your arrow points the other way.' : 'Add a small arrow between the old and the new curve (Arrow tool) so the direction of the shift is unmistakable.');
  }

  const max = checks.reduce((s, c) => s + c.w, 0), got = checks.reduce((s, c) => s + c.w * c.ok, 0), score = max ? got / max : 0;
  const part = (gs: Group[]) => { const cs = checks.filter(c => gs.includes(c.group)), m = cs.reduce((s, c) => s + c.w, 0); return m ? cs.reduce((s, c) => s + c.w * c.ok, 0) / m : 1; };
  const curves = checks.filter(c => c.group === 'Curves');
  const wrongWay = curves.some(c => c.key && !c.ok), right = !wrongWay && curves.every(c => c.ok > 0);
  const outcome = part(['Points', 'Shading']) >= 0.7, labelled = part(['Axes']) === 1 && part(['Labels']) >= 0.6 && curves.every(c => c.ok === 1);
  const marks = right && outcome && labelled ? 2 : right || (!wrongWay && score >= 0.6) ? 1 : 0;
  const verdict = marks === 2 ? 'Full marks for the diagram.'
    : wrongWay ? 'This shows the wrong change: check which way the curve moves.'
    : !right ? (marks ? 'Most of it is there, but part of the model is missing.' : 'Not yet the diagram the question asks for.')
    : !outcome ? 'Right curves. Now show the outcome: mark the points and areas the question is about.'
    : 'Right diagram, but a labelling slip costs a mark.';
  return { score, got, max, checks, marks, verdict };
}
