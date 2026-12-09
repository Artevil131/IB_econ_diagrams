import type { Doc, Pt } from './types';
import { outline, simplify } from './geometry';

/**
 * Paint-bucket: finds the closed region around `p` bounded by the strokes in the
 * document and returns it as a polygon. Returns 'open' when the region leaks out.
 */
export function bucket(doc: Doc, p: Pt, b: { x: number; y: number; w: number; h: number }): Pt[] | 'open' | null {
  const sc = Math.min(3, Math.sqrt(5e6 / Math.max(1, b.w * b.h)));
  const W = Math.ceil(b.w * sc), H = Math.ceil(b.h * sc);
  const sx = Math.floor((p.x - b.x) * sc), sy = Math.floor((p.y - b.y) * sc);
  if (sx < 1 || sy < 1 || sx >= W - 1 || sy >= H - 1) return 'open';

  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.setTransform(sc, 0, 0, sc, -b.x * sc, -b.y * sc);
  ctx.lineWidth = 1.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#000';
  for (const s of doc.shapes)
    for (const poly of outline(s, doc)) {
      ctx.beginPath();
      poly.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
      ctx.stroke();
    }
  const data = ctx.getImageData(0, 0, W, H).data;
  const wall = (i: number) => data[i * 4 + 3] > 90;

  const seed = sy * W + sx;
  if (wall(seed)) return null;
  let mask = new Uint8Array(W * H);
  mask[seed] = 1;
  const stack = [seed];
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % W, y = (i / W) | 0;
    if (x === 0 || y === 0 || x === W - 1 || y === H - 1) return 'open';
    for (const n of [i - 1, i + 1, i - W, i + W])
      if (!mask[n] && !wall(n)) { mask[n] = 1; stack.push(n); }
  }

  // grow slightly so the fill tucks under the strokes that bound it
  for (let pass = 0; pass < 2; pass++) {
    const m2 = mask.slice();
    for (let y = 1; y < H - 1; y++)
      for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        if (!mask[i] && (mask[i - 1] || mask[i + 1] || mask[i - W] || mask[i + W])) m2[i] = 1;
      }
    mask = m2;
  }

  // trace the boundary between filled and empty pixels into loops
  const V = W + 1;
  const edges = new Map<number, number[]>();
  const add = (x1: number, y1: number, x2: number, y2: number) => {
    const k = y1 * V + x1;
    const l = edges.get(k);
    if (l) l.push(y2 * V + x2); else edges.set(k, [y2 * V + x2]);
  };
  const m = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && mask[y * W + x];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (!mask[y * W + x]) continue;
      if (!m(x, y - 1)) add(x, y, x + 1, y);
      if (!m(x + 1, y)) add(x + 1, y, x + 1, y + 1);
      if (!m(x, y + 1)) add(x + 1, y + 1, x, y + 1);
      if (!m(x - 1, y)) add(x, y + 1, x, y);
    }
  let best: Pt[] = [], bestArea = 0;
  while (edges.size) {
    const start = edges.keys().next().value as number;
    const loop: Pt[] = [];
    let cur = start, guard = 0;
    do {
      const l = edges.get(cur);
      if (!l) break;
      const n = l.pop()!;
      if (!l.length) edges.delete(cur);
      loop.push({ x: cur % V, y: (cur / V) | 0 });
      cur = n;
    } while (cur !== start && ++guard < 4e6);
    let area = 0;
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i], q = loop[(i + 1) % loop.length];
      area += a.x * q.y - q.x * a.y;
    }
    if (Math.abs(area) > bestArea) { bestArea = Math.abs(area); best = loop; }
  }
  if (best.length < 3) return null;

  // simplify the closed loop: split at the vertex farthest from the first one
  let far = 0, fd = 0;
  best.forEach((q, i) => { const d = Math.hypot(q.x - best[0].x, q.y - best[0].y); if (d > fd) { fd = d; far = i; } });
  const A = simplify(best.slice(0, far + 1), 1.1), B = simplify([...best.slice(far), best[0]], 1.1);
  return [...A, ...B.slice(1, -1)].map(q => ({ x: Math.round((b.x + q.x / sc) * 10) / 10, y: Math.round((b.y + q.y / sc) * 10) / 10 }));
}
