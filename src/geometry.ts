import type { AxesShape, CurveShape, Doc, LineShape, Pt, Shape } from './types';

export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const r2 = (n: number) => Math.round(n * 100) / 100;
export const norm = (x: number, y: number): Pt => {
  const l = Math.hypot(x, y) || 1;
  return { x: x / l, y: y / l };
};

/** The axes a point sits inside (the top-most one if several overlap). */
export function findAxes(doc: Doc, p: Pt): AxesShape | null {
  let best: AxesShape | null = null;
  for (const s of doc.shapes)
    if (s.type === 'axes' && p.x >= s.x - 1 && p.x <= s.x + s.w + 1 && p.y <= s.y + 1 && p.y >= s.y - s.h - 1) best = s;
  return best;
}

/** Where the numbers of a scaled axis go: distance from the origin in pixels, and the value shown. */
export function axisTicks(s: AxesShape): { x: { p: number; v: number }[]; y: { p: number; v: number }[] } {
  const run = (max: number | undefined, step: number | undefined, len: number) => {
    const out: { p: number; v: number }[] = [];
    if (!max || !step || max <= 0 || step <= 0 || max / step > 60) return out;
    // the last number stops short of the arrowhead
    for (let i = 1; i * step <= max * (1 + 1e-9); i++) out.push({ v: r2(i * step), p: (i * step * (len - 26)) / max });
    return out;
  };
  return { x: run(s.xMax, s.xStep, s.w), y: run(s.yMax, s.yStep, s.h) };
}

/** Area-weighted centre of a polygon (falls back to the vertex average for degenerate shapes). */
export function centroid(pts: Pt[]): Pt {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length], f = p.x * q.y - q.x * p.y;
    a += f; cx += (p.x + q.x) * f; cy += (p.y + q.y) * f;
  }
  if (Math.abs(a) < 1e-6) return { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length };
  return { x: cx / (3 * a), y: cy / (3 * a) };
}

/** Even-odd test: is p inside the polygon? */
export function inPoly(p: Pt, pts: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

// ---- smooth curve through points (Catmull-Rom → cubic Béziers) ----

function bez(pts: Pt[], i: number): [Pt, Pt, Pt, Pt] {
  const p0 = pts[Math.max(i - 1, 0)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(i + 2, pts.length - 1)];
  return [
    p1,
    { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 },
    { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 },
    p2,
  ];
}

export function splinePath(pts: Pt[]): string {
  if (!pts.length) return '';
  let d = `M${r2(pts[0].x)},${r2(pts[0].y)}`;
  if (pts.length === 2) return d + `L${r2(pts[1].x)},${r2(pts[1].y)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const [, a, b, c] = bez(pts, i);
    d += `C${r2(a.x)},${r2(a.y)} ${r2(b.x)},${r2(b.y)} ${r2(c.x)},${r2(c.y)}`;
  }
  return d;
}

export function sampleSpline(pts: Pt[], per = 18): Pt[] {
  if (pts.length < 3) return pts.slice();
  const out: Pt[] = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, b, c, d] = bez(pts, i);
    for (let j = 1; j <= per; j++) {
      const t = j / per, u = 1 - t;
      out.push({
        x: u * u * u * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t * t * t * d.x,
        y: u * u * u * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t * t * t * d.y,
      });
    }
  }
  return out;
}

/** End point and outward direction of a line/curve at its start or end. */
export function endDir(s: LineShape | CurveShape, at: 'start' | 'end'): { p: Pt; d: Pt } {
  const poly = s.type === 'line' ? [{ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }] : sampleSpline(s.pts);
  if (poly.length < 2) return { p: poly[0] ?? { x: 0, y: 0 }, d: { x: 1, y: 0 } };
  const [p, q] = at === 'end' ? [poly[poly.length - 1], poly[poly.length - 2]] : [poly[0], poly[1]];
  return { p, d: norm(p.x - q.x, p.y - q.y) };
}

// ---- outlines: every stroke as polylines (used for snapping and bucket fill) ----

export function outline(s: Shape, doc: Doc): Pt[][] {
  switch (s.type) {
    case 'axes':
      return [[{ x: s.x, y: s.y - s.h }, { x: s.x, y: s.y }, { x: s.x + s.w, y: s.y }]];
    case 'line':
      return [[{ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }]];
    case 'curve':
    case 'pen':
      return [sampleSpline(s.pts)];
    case 'point': {
      const ax = findAxes(doc, s);
      if (!ax) return [];
      const o: Pt[][] = [];
      if (s.dropY) o.push([{ x: s.x, y: s.y }, { x: ax.x, y: s.y }]);
      if (s.dropX) o.push([{ x: s.x, y: s.y }, { x: s.x, y: ax.y }]);
      return o;
    }
    case 'rect':
      return [[
        { x: s.x, y: s.y }, { x: s.x + s.w, y: s.y }, { x: s.x + s.w, y: s.y + s.h }, { x: s.x, y: s.y + s.h }, { x: s.x, y: s.y },
      ]];
    case 'ellipse': {
      const o: Pt[] = [];
      for (let i = 0; i <= 64; i++) {
        const a = (i / 64) * Math.PI * 2;
        o.push({ x: s.x + s.w / 2 + (Math.cos(a) * s.w) / 2, y: s.y + s.h / 2 + (Math.sin(a) * s.h) / 2 });
      }
      return [o];
    }
    default:
      return [];
  }
}

export function keyPoints(s: Shape): Pt[] {
  switch (s.type) {
    case 'axes': {
      // the numbers of a scaled axis are snap points too, so plotted points line up with them
      const t = axisTicks(s);
      return [{ x: s.x, y: s.y }, { x: s.x, y: s.y - s.h }, { x: s.x + s.w, y: s.y }, ...t.x.map(k => ({ x: s.x + k.p, y: s.y })), ...t.y.map(k => ({ x: s.x, y: s.y - k.p }))];
    }
    case 'line': return [{ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }, { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 }];
    case 'curve': return s.pts;
    case 'point': return [{ x: s.x, y: s.y }];
    case 'rect': return outline(s, null as never)[0].slice(0, 4);
    case 'area': return s.auto ? [] : s.pts;
    default: return [];
  }
}

export function segInt(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const rx = b.x - a.x, ry = b.y - a.y, sx = d.x - c.x, sy = d.y - c.y;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / den;
  const u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / den;
  if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
  return { x: a.x + t * rx, y: a.y + t * ry };
}

export function polyInts(A: Pt[], B: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < A.length - 1; i++)
    for (let j = 0; j < B.length - 1; j++) {
      const p = segInt(A[i], A[i + 1], B[j], B[j + 1]);
      if (p) out.push(p);
    }
  return out;
}

const bbox = (p: Pt[]) => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const q of p) { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); }
  return { x0, y0, x1, y1 };
};

/** `strong` are the points worth lining up with first: plotted points and intersections. */
export interface SnapData { pts: Pt[]; polys: Pt[][]; strong: Pt[] }

/** Everything a new point can snap to: end points, intersections, and the strokes themselves. */
export function buildSnap(doc: Doc, exclude: Set<string>): SnapData {
  const per: { poly: Pt[]; b: ReturnType<typeof bbox> }[][] = [];
  const pts: Pt[] = [], strong: Pt[] = [];
  for (const s of doc.shapes) {
    if (exclude.has(s.id)) continue;
    if (s.type === 'point') strong.push({ x: s.x, y: s.y });
    per.push(outline(s, doc).map(poly => ({ poly, b: bbox(poly) })));
    pts.push(...keyPoints(s));
  }
  for (let i = 0; i < per.length; i++)
    for (let j = i + 1; j < per.length; j++)
      for (const A of per[i])
        for (const B of per[j]) {
          if (A.b.x1 < B.b.x0 || B.b.x1 < A.b.x0 || A.b.y1 < B.b.y0 || B.b.y1 < A.b.y0) continue;
          const hits = polyInts(A.poly, B.poly);
          pts.push(...hits);
          strong.push(...hits);
        }
  return { pts, polys: per.flat().map(p => p.poly), strong };
}

export function nearestOnPolys(p: Pt, polys: Pt[][]): { pt: Pt; d: number; a: Pt; b: Pt } | null {
  let best: { pt: Pt; d: number; a: Pt; b: Pt } | null = null;
  for (const poly of polys)
    for (let i = 0; i < poly.length - 1; i++) {
      const a = poly[i], b = poly[i + 1];
      const vx = b.x - a.x, vy = b.y - a.y;
      const t = clamp(((p.x - a.x) * vx + (p.y - a.y) * vy) / (vx * vx + vy * vy || 1), 0, 1);
      const pt = { x: a.x + t * vx, y: a.y + t * vy };
      const d = dist(p, pt);
      if (!best || d < best.d) best = { pt, d, a, b };
    }
  return best;
}

// ---- moving and reshaping ----

/** Roughly where a shape is, for deciding which axes it is drawn on. */
function middle(s: Shape): Pt {
  switch (s.type) {
    case 'line': return { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
    case 'curve': case 'area': case 'pen': return { x: s.pts.reduce((a, p) => a + p.x, 0) / s.pts.length, y: s.pts.reduce((a, p) => a + p.y, 0) / s.pts.length };
    case 'rect': case 'ellipse': return { x: s.x + s.w / 2, y: s.y + s.h / 2 };
    default: return { x: s.x, y: s.y };
  }
}

/** Everything drawn on these axes: inside them, or in the margin around them where labels and notes go (and not on other axes). */
export function riders(doc: Doc, ax: AxesShape): Shape[] {
  const all = doc.shapes.filter(s => s.type === 'axes') as AxesShape[];
  // how far outside an axes box a point is (0 inside)
  const out = (a: AxesShape, p: Pt) => Math.hypot(Math.max(a.x - p.x, 0, p.x - a.x - a.w), Math.max(a.y - a.h - p.y, 0, p.y - a.y));
  const near = (a: AxesShape, p: Pt) => p.x > a.x - 90 && p.x < a.x + a.w + 120 && p.y > a.y - a.h - 60 && p.y < a.y + 120;
  return doc.shapes.filter(s => {
    if (s.type === 'axes') return false;
    const m = middle(s);
    if (!near(ax, m)) return false;
    const d = out(ax, m);
    return all.every(a => a === ax || !near(a, m) || out(a, m) > d || (out(a, m) === d && all.indexOf(a) < all.indexOf(ax)));
  });
}

/** Moves every coordinate of a shape through fx and fy. */
function warp(s: Shape, fx: (x: number) => number, fy: (y: number) => number) {
  switch (s.type) {
    case 'axes': break;
    case 'line': s.x1 = fx(s.x1); s.y1 = fy(s.y1); s.x2 = fx(s.x2); s.y2 = fy(s.y2); break;
    case 'curve': case 'area': case 'pen': for (const p of s.pts) { p.x = fx(p.x); p.y = fy(p.y); } break;
    case 'rect': case 'ellipse': {
      const x2 = fx(s.x + s.w), y2 = fy(s.y + s.h);
      s.x = fx(s.x); s.y = fy(s.y); s.w = x2 - s.x; s.h = y2 - s.y;
      break;
    }
    default: s.x = fx(s.x); s.y = fy(s.y);
  }
}

/** Carries a shape drawn on axes `a` over to where the same axes are now, `b`: it stretches with them (staying on the same numbers,
 *  if the axis is numbered), while anything in the margins keeps its distance from the axis it is next to. */
export function follow(s: Shape, a: AxesShape, b: AxesShape) {
  // a numbered scale stops 26px short of the arrowhead (see axisTicks)
  const k = (on: unknown, la: number, lb: number) => (on && la > 26 && lb > 26 ? (lb - 26) / (la - 26) : lb / la);
  const kx = k(a.xMax && a.xStep, a.w, b.w), ky = k(a.yMax && a.yStep, a.h, b.h);
  const map = (d: number, len: number, kk: number) => (d < 0 ? d : d > len ? len * kk + d - len : d * kk);
  warp(s, x => b.x + map(x - a.x, a.w, kx), y => b.y - map(a.y - y, a.h, ky));
}

/** The numbers along an axis changed (its highest number went from `was` to `now`): what is plotted keeps its values. */
export function rescale(s: Shape, ax: AxesShape, axis: 'x' | 'y', was: number, now: number) {
  const k = was / now;
  if (axis === 'x') warp(s, x => (x > ax.x ? ax.x + (x - ax.x) * k : x), y => y);
  else warp(s, x => x, y => (y < ax.y ? ax.y - (ax.y - y) * k : y));
}

export function translate(s: Shape, dx: number, dy: number) {
  switch (s.type) {
    case 'line': s.x1 += dx; s.y1 += dy; s.x2 += dx; s.y2 += dy; break;
    case 'curve': case 'area': case 'pen': for (const p of s.pts) { p.x += dx; p.y += dy; } break;
    default: s.x += dx; s.y += dy;
  }
}

export function refPt(s: Shape): Pt {
  switch (s.type) {
    case 'line': return { x: s.x1, y: s.y1 };
    case 'curve': case 'area': case 'pen': return { ...s.pts[0] };
    default: return { x: s.x, y: s.y };
  }
}

export function handles(s: Shape): Pt[] {
  switch (s.type) {
    case 'line': return [{ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }];
    case 'curve': return s.pts;
    case 'area': return s.auto ? [] : s.pts;
    case 'rect': case 'ellipse':
      return [{ x: s.x, y: s.y }, { x: s.x + s.w, y: s.y }, { x: s.x + s.w, y: s.y + s.h }, { x: s.x, y: s.y + s.h }];
    case 'axes': return [{ x: s.x, y: s.y - s.h }, { x: s.x + s.w, y: s.y }, { x: s.x, y: s.y }];
    default: return [];
  }
}

/** `anchor` is the opposite corner captured when the drag began (rect/ellipse only). */
export function setHandle(s: Shape, i: number, p: Pt, anchor: Pt) {
  switch (s.type) {
    case 'line':
      if (i === 0) { s.x1 = p.x; s.y1 = p.y; } else { s.x2 = p.x; s.y2 = p.y; }
      break;
    case 'curve': case 'area':
      s.pts[i] = { x: p.x, y: p.y };
      break;
    case 'rect': case 'ellipse':
      s.x = Math.min(p.x, anchor.x); s.y = Math.min(p.y, anchor.y);
      s.w = Math.abs(p.x - anchor.x); s.h = Math.abs(p.y - anchor.y);
      break;
    case 'axes': {
      const top = s.y - s.h, right = s.x + s.w;
      if (i === 0) s.h = Math.max(20, s.y - p.y);
      else if (i === 1) s.w = Math.max(20, p.x - s.x);
      else {
        s.x = Math.min(p.x, right - 20); s.y = Math.max(p.y, top + 20);
        s.w = right - s.x; s.h = s.y - top;
      }
    }
  }
}

/** Ramer–Douglas–Peucker simplification of an open polyline. */
export function simplify(pts: Pt[], eps: number): Pt[] {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const A = pts[a], B = pts[b];
    const vx = B.x - A.x, vy = B.y - A.y, len = Math.hypot(vx, vy) || 1;
    let md = 0, mi = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((pts[i].x - A.x) * vy - (pts[i].y - A.y) * vx) / len;
      if (d > md) { md = d; mi = i; }
    }
    if (md > eps && mi > 0) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
