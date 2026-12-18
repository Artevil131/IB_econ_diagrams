import type { Dash, Doc, FontKey, Pt, Shape } from './types';
import { axisTicks, centroid, endDir, findAxes, inPoly, r2, splinePath } from './geometry';

const NS = 'http://www.w3.org/2000/svg';
type Attrs = Record<string, string | number | undefined | null | false>;

export function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: (Node | null | undefined)[]): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) {
    const v = attrs[k];
    if (v !== undefined && v !== null && v !== false) e.setAttribute(k, String(v));
  }
  for (const c of kids) if (c) e.appendChild(c);
  return e;
}

export const FONTS: Record<FontKey, { name: string; css: string }> = {
  inter: { name: 'Inter', css: "'Inter Variable', Inter, Helvetica, Arial, sans-serif" },
  sans: { name: 'Helvetica / Arial', css: 'Helvetica, Arial, sans-serif' },
  serif: { name: 'Times New Roman', css: "'Times New Roman', Times, serif" },
  georgia: { name: 'Georgia', css: "Georgia, 'Times New Roman', serif" },
  rounded: { name: 'Avenir / Verdana', css: "'Avenir Next', Avenir, Verdana, 'Segoe UI', sans-serif" },
  mono: { name: 'Courier', css: "'Courier New', Courier, monospace" },
  hand: { name: 'Handwritten', css: "'Bradley Hand', 'Segoe Print', 'Comic Sans MS', cursive" },
};
export const fontFamily = (doc: Doc) => (FONTS[doc.font] ?? FONTS.inter).css;

export function dashArray(dash: Dash, w: number): string | undefined {
  const u = Math.max(w, 1);
  switch (dash) {
    case 'dashed': return `${r2(4 + u * 2)} ${r2(3 + u * 1.5)}`;
    case 'dotted': return `0.01 ${r2(u * 2.4 + 1.5)}`;
    case 'dashdot': return `${r2(5 + u * 2.5)} ${r2(u * 2 + 2)} 0.01 ${r2(u * 2 + 2)}`;
    default: return undefined;
  }
}

// ---- text with _subscripts and ^superscripts ----

/** "P_1" → P₁, "x^2" → x², "Q_{d 1}" for groups, "\_" for a literal underscore. */
export function parseRich(s: string): { t: string; m: 0 | 1 | -1 }[] {
  const out: { t: string; m: 0 | 1 | -1 }[] = [];
  let buf = '';
  const flush = () => { if (buf) { out.push({ t: buf, m: 0 }); buf = ''; } };
  for (let i = 0; i < s.length;) {
    const c = s[i];
    if (c === '\\' && (s[i + 1] === '_' || s[i + 1] === '^')) { buf += s[i + 1]; i += 2; continue; }
    if ((c === '_' || c === '^') && i + 1 < s.length) {
      let j = i + 1, t = '';
      if (s[j] === '{') {
        const e = s.indexOf('}', j);
        if (e > 0) { t = s.slice(j + 1, e); j = e + 1; }
      } else {
        const m = /^[\p{L}\p{N}*′']+/u.exec(s.slice(j));
        if (m) { t = m[0]; j += t.length; }
      }
      if (t) { flush(); out.push({ t, m: c === '_' ? -1 : 1 }); i = j; continue; }
    }
    buf += c;
    i++;
  }
  flush();
  return out;
}

export function richText(str: string, attrs: Attrs, size: number): SVGTextElement {
  const t = el('text', attrs);
  let cur = 0;
  for (const seg of parseRich(str)) {
    const want = seg.m === -1 ? size * 0.28 : seg.m === 1 ? -size * 0.4 : 0;
    const ts = el('tspan', { dy: want !== cur ? r2(want - cur) : undefined, 'font-size': seg.m ? r2(size * 0.7) : undefined });
    ts.textContent = seg.t;
    t.appendChild(ts);
    cur = want;
  }
  return t;
}

/** Rough width of a label, for layout that must not depend on measuring the DOM. */
export const textWidth = (str: string, size: number) => parseRich(str).reduce((w, t) => w + t.t.length * size * (t.m ? 0.4 : 0.56), 0);

/** Where a shape's label is drawn (baseline position), including any user offset. */
export function labelPos(s: Shape, key: string, doc: Doc): { x: number; y: number; anchor: 'start' | 'middle' | 'end'; rot?: number } | null {
  const o = s.off?.[key] ?? { x: 0, y: 0 };
  const f = s.fontSize;
  let x = 0, y = 0, anchor: 'start' | 'middle' | 'end' = 'middle', rot: number | undefined;
  switch (s.type) {
    case 'axes':
      if (key === 'origin') { x = s.x - 8; y = s.y + f * 1.05; anchor = 'end'; }
      else if (s.titles === 'along') {
        // titles centred on their axis, clear of any numbers; the y title reads upwards
        const t = axisTicks(s);
        if (key === 'yLabel') { x = s.x - f * (t.y.length ? 2.7 : 1.5); y = s.y - s.h / 2; rot = -90; }
        else { x = s.x + s.w / 2; y = s.y + f * (t.x.length ? 3 : 2.2); }
      } else if (key === 'yLabel') { x = s.x; y = s.y - s.h - 14; }
      else { x = s.x + s.w; y = s.y + f * 2.7; anchor = 'end'; }
      break;
    case 'line':
    case 'curve': {
      const { p, d } = endDir(s, s.labelAt);
      x = p.x + d.x * f * 0.9; y = p.y + d.y * f * 0.9 + f * 0.35;
      break;
    }
    case 'point':
      if (key === 'label') { x = s.x + s.r + 5; y = s.y - s.r - 5; anchor = 'start'; }
      else {
        const ax = findAxes(doc, s);
        if (!ax) return null;
        // (on a numbered axis the markers go outside the numbers, not on top of them)
        const t = axisTicks(ax), nf = ax.fontSize * 0.8;
        if (key === 'yLabel') { x = ax.x - 8 - (t.y.length ? Math.max(...t.y.map(k => textWidth(String(k.v), nf))) + 7 : 0); y = s.y + f * 0.35; anchor = 'end'; }
        else { x = s.x; y = ax.y + f * 1.3 + (t.x.length ? nf + 5 : 0); }
      }
      break;
    case 'text':
      x = s.x; y = s.y; anchor = 'start';
      break;
    case 'area': {
      const c = centroid(s.pts);
      if (s.labelMode === 'legend') {
        // colour key: entries stack under the bottom-left corner of the axes the area sits on
        const ax = findAxes(doc, c);
        const mates = doc.shapes.filter(q => q.type === 'area' && q.labelMode === 'legend' && !!q.label && findAxes(doc, centroid(q.pts)) === ax);
        const i = Math.max(0, mates.indexOf(s)), step = Math.max(...mates.map(q => q.fontSize), f) + 9;
        if (ax) { x = ax.x + 22; y = ax.y + ax.fontSize * 2.7 + 22 + i * step; }
        else { x = Math.min(...s.pts.map(p => p.x)) + 22; y = Math.max(...s.pts.map(p => p.y)) + 26 + i * step; }
        y += f * 0.35; anchor = 'start';
      } else if (s.labelMode === 'pointer') {
        x = Math.max(...s.pts.map(p => p.x)) + 30; y = c.y + f * 0.35;
        // the text grows away from the area, whichever side it has been dragged to
        anchor = x + o.x < c.x ? 'end' : 'start';
      } else { x = c.x; y = c.y + f * 0.35; }
      break;
    }
    case 'rect': case 'ellipse':
      x = s.x + s.w / 2; y = s.y + s.h / 2 + f * 0.35;
      break;
    default:
      return null;
  }
  return { x: x + o.x, y: y + o.y, anchor, rot };
}

function arrowHead(tip: Pt, d: Pt, size: number, color: string) {
  const bx = tip.x - d.x * size, by = tip.y - d.y * size, w = size * 0.42;
  return el('polygon', {
    points: `${r2(tip.x)},${r2(tip.y)} ${r2(bx - d.y * w)},${r2(by + d.x * w)} ${r2(bx + d.y * w)},${r2(by - d.x * w)}`,
    fill: color,
  });
}

/** `editor` adds invisible, fat hit targets so thin strokes are easy to grab. */
export function renderShape(s: Shape, doc: Doc, editor: boolean): SVGGElement {
  const g = el('g', { 'data-id': s.id });
  const stroke = {
    fill: 'none', stroke: s.stroke, 'stroke-width': s.width,
    'stroke-dasharray': dashArray(s.dash, s.width),
    'stroke-linecap': s.dash === 'dotted' || s.dash === 'dashdot' ? 'round' : 'butt',
    'stroke-linejoin': 'round',
  };
  const hit = (d: string) => { if (editor) g.appendChild(el('path', { d, class: 'hit' })); };
  const label = (key: string, text: string, parent: SVGElement = g) => {
    if (!text) return;
    const p = labelPos(s, key, doc);
    if (!p) return;
    parent.appendChild(richText(text, {
      x: r2(p.x), y: r2(p.y), 'text-anchor': p.anchor, fill: s.stroke, 'font-size': s.fontSize,
      transform: p.rot ? `rotate(${p.rot} ${r2(p.x)} ${r2(p.y)})` : undefined,
      'font-weight': s.bold ? 'bold' : undefined, 'font-style': s.italic ? 'italic' : undefined,
      'data-key': s.type === 'text' ? undefined : key,
    }, s.fontSize));
  };
  const ah = 5 + s.width * 2.6;

  switch (s.type) {
    case 'axes': {
      const d = `M${s.x},${r2(s.y - s.h + ah * 0.7)}L${s.x},${s.y}L${r2(s.x + s.w - ah * 0.7)},${s.y}`;
      g.appendChild(el('path', { d, ...stroke, 'stroke-linejoin': 'miter' }));
      g.appendChild(arrowHead({ x: s.x, y: s.y - s.h }, { x: 0, y: -1 }, ah, s.stroke));
      g.appendChild(arrowHead({ x: s.x + s.w, y: s.y }, { x: 1, y: 0 }, ah, s.stroke));
      hit(d);
      const t = axisTicks(s), nf = r2(s.fontSize * 0.8);
      if (t.x.length || t.y.length) {
        g.appendChild(el('path', { d: t.x.map(k => `M${r2(s.x + k.p)},${s.y}v5`).join('') + t.y.map(k => `M${s.x},${r2(s.y - k.p)}h-5`).join(''), fill: 'none', stroke: s.stroke, 'stroke-width': Math.min(s.width, 1.5) }));
        for (const k of t.x) g.appendChild(el('text', { x: r2(s.x + k.p), y: r2(s.y + 8 + nf), 'text-anchor': 'middle', 'font-size': nf, fill: s.stroke })).textContent = String(k.v);
        for (const k of t.y) g.appendChild(el('text', { x: s.x - 9, y: r2(s.y - k.p + nf * 0.35), 'text-anchor': 'end', 'font-size': nf, fill: s.stroke })).textContent = String(k.v);
      }
      label('xLabel', s.xLabel); label('yLabel', s.yLabel); label('origin', s.origin);
      break;
    }
    case 'line': {
      const a = { x: s.x1, y: s.y1 }, b = { x: s.x2, y: s.y2 };
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const d = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
      const t = Math.min(ah * 0.7, len / 2);
      const a2 = s.arrowStart ? { x: a.x + d.x * t, y: a.y + d.y * t } : a;
      const b2 = s.arrowEnd ? { x: b.x - d.x * t, y: b.y - d.y * t } : b;
      g.appendChild(el('path', { d: `M${r2(a2.x)},${r2(a2.y)}L${r2(b2.x)},${r2(b2.y)}`, ...stroke }));
      if (s.arrowStart) g.appendChild(arrowHead(a, { x: -d.x, y: -d.y }, ah, s.stroke));
      if (s.arrowEnd) g.appendChild(arrowHead(b, d, ah, s.stroke));
      hit(`M${a.x},${a.y}L${b.x},${b.y}`);
      label('label', s.label);
      break;
    }
    case 'curve': {
      const d = splinePath(s.pts);
      g.appendChild(el('path', { d, ...stroke }));
      for (const at of ['start', 'end'] as const)
        if (at === 'start' ? s.arrowStart : s.arrowEnd) {
          const e = endDir(s, at);
          g.appendChild(arrowHead({ x: e.p.x + e.d.x * ah * 0.5, y: e.p.y + e.d.y * ah * 0.5 }, e.d, ah, s.stroke));
        }
      hit(d);
      label('label', s.label);
      break;
    }
    case 'pen': {
      const d = splinePath(s.pts);
      g.appendChild(el('path', { d, ...stroke, 'stroke-linecap': 'round' }));
      hit(d);
      break;
    }
    case 'point': {
      const ax = findAxes(doc, s);
      if (ax) {
        if (s.dropY) g.appendChild(el('path', { d: `M${r2(s.x)},${r2(s.y)}L${ax.x},${r2(s.y)}`, ...stroke }));
        if (s.dropX) g.appendChild(el('path', { d: `M${r2(s.x)},${r2(s.y)}L${r2(s.x)},${ax.y}`, ...stroke }));
      }
      if (s.r > 0) g.appendChild(el('circle', { cx: r2(s.x), cy: r2(s.y), r: s.r, fill: s.stroke }));
      if (editor) g.appendChild(el('circle', { cx: s.x, cy: s.y, r: Math.max(s.r, 3) + 7, class: 'hit-fill' }));
      label('label', s.label); label('xLabel', s.xLabel); label('yLabel', s.yLabel);
      break;
    }
    case 'text':
      label('text', s.text);
      break;
    case 'rect':
    case 'ellipse': {
      const paint = { ...stroke, stroke: s.width > 0 ? s.stroke : 'none', fill: s.fill, 'fill-opacity': s.fill === 'none' ? undefined : s.fillOpacity };
      if (s.type === 'rect') {
        g.appendChild(el('rect', { x: r2(s.x), y: r2(s.y), width: r2(s.w), height: r2(s.h), ...paint }));
        hit(`M${s.x},${s.y}h${s.w}v${s.h}h${-s.w}z`);
      } else {
        const a = { cx: r2(s.x + s.w / 2), cy: r2(s.y + s.h / 2), rx: r2(s.w / 2), ry: r2(s.h / 2) };
        g.appendChild(el('ellipse', { ...a, ...paint }));
        if (editor) g.appendChild(el('ellipse', { ...a, class: 'hit' }));
      }
      label('label', s.label ?? '');
      break;
    }
    case 'area': {
      const points = s.pts.map(p => `${r2(p.x)},${r2(p.y)}`).join(' ');
      const edge = { ...stroke, stroke: s.width > 0 ? s.stroke : 'none' };
      if (s.pattern === 'lines' || s.pattern === 'cross') {
        // hatching: a faint wash plus diagonal lines clipped to the region
        const xs = s.pts.map(p => p.x), ys = s.pts.map(p => p.y);
        const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), hgt = y1 - y0, gap = 7;
        let d = '';
        // each stroke is trimmed to the region's bounding box so it never inflates the shape's bounds
        for (let c = Math.floor((x0 - hgt) / gap) * gap; c <= x1; c += gap) {
          const a = Math.max(c, x0), b = Math.min(c + hgt, x1);
          if (b <= a) continue;
          d += `M${r2(a)},${r2(y1 - (a - c))}L${r2(b)},${r2(y1 - (b - c))}`;
          if (s.pattern === 'cross') d += `M${r2(a)},${r2(y0 + (a - c))}L${r2(b)},${r2(y0 + (b - c))}`;
        }
        const cid = `clip-${s.id}`;
        g.appendChild(el('clipPath', { id: cid }, el('polygon', { points })));
        g.appendChild(el('polygon', { points, ...edge, fill: s.fill, 'fill-opacity': r2(s.fillOpacity * 0.3) }));
        g.appendChild(el('path', { d, fill: 'none', stroke: s.fill, 'stroke-width': 1.2, 'stroke-opacity': r2(Math.min(1, s.fillOpacity * 2 + 0.3)), 'clip-path': `url(#${cid})` }));
      } else {
        g.appendChild(el('polygon', { points, ...edge, fill: s.fill, 'fill-opacity': s.fillOpacity }));
      }
      const p = s.label ? labelPos(s, 'label', doc) : null;
      if (!p) break;
      // the swatch or pointer line belongs to the label: dragging either moves the label
      const lg = el('g', { 'data-key': 'label' });
      const my = p.y - s.fontSize * 0.35;
      if (s.labelMode === 'legend') {
        const z = Math.round(s.fontSize * 0.85), x = p.x - z - 8, y = my - z / 2, hatch = s.pattern === 'lines' || s.pattern === 'cross';
        lg.appendChild(el('rect', { x: r2(x), y: r2(y), width: z, height: z, rx: 2, fill: s.fill, 'fill-opacity': r2(hatch ? s.fillOpacity * 0.3 : s.fillOpacity), stroke: s.fill, 'stroke-opacity': 0.75, 'stroke-width': 1 }));
        if (hatch) {
          let d = '';
          for (let c = -z + 4; c < z; c += 4) {
            const a = Math.max(c, 0), b = Math.min(c + z, z);
            d += `M${r2(x + a)},${r2(y + z - (a - c))}L${r2(x + b)},${r2(y + z - (b - c))}`;
            if (s.pattern === 'cross') d += `M${r2(x + a)},${r2(y + (a - c))}L${r2(x + b)},${r2(y + (b - c))}`;
          }
          lg.appendChild(el('path', { d, fill: 'none', stroke: s.fill, 'stroke-width': 1, 'stroke-opacity': r2(Math.min(1, s.fillOpacity * 2 + 0.3)) }));
        }
      } else {
        // text on the diagram: once it has been moved off its area, a pointer line leads back to it
        const w = textWidth(s.label, s.fontSize), x0 = p.anchor === 'start' ? p.x : p.anchor === 'end' ? p.x - w : p.x - w / 2;
        const moved = s.labelMode === 'pointer' || !!(s.off?.label && (s.off.label.x || s.off.label.y));
        if (moved && !inPoly({ x: x0 + w / 2, y: my }, s.pts)) {
          const c = centroid(s.pts), side = c.x < x0 - 4 || c.x > x0 + w + 4;
          const tx = c.x < x0 - 4 ? x0 - 5 : c.x > x0 + w + 4 ? x0 + w + 5 : x0 + w / 2;
          const ty = side ? my : c.y < my ? my - s.fontSize * 0.75 : my + s.fontSize * 0.65;
          lg.appendChild(el('path', { d: `M${r2(tx)},${r2(ty)}L${r2(c.x)},${r2(c.y)}`, fill: 'none', stroke: s.stroke, 'stroke-width': 1 }));
          lg.appendChild(el('circle', { cx: r2(c.x), cy: r2(c.y), r: 2, fill: s.stroke }));
          if (editor) lg.appendChild(el('path', { d: `M${tx},${ty}L${c.x},${c.y}`, class: 'hit' }));
        }
      }
      label('label', s.label, lg);
      g.appendChild(lg);
      break;
    }
  }
  return g;
}
