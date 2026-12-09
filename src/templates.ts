import type { Pt, Shape } from './types';
import { INK, uid } from './state';
import { polyInts, sampleSpline, segInt } from './geometry';

/**
 * Presets for the diagrams named in the IB Economics guide (first assessment 2022), grouped by syllabus unit.
 * Every preset is built from ordinary shapes, so each line, label and area stays editable after it is inserted.
 */

const RED = '#dc2626', BLUE = '#2563eb', GREEN = '#16a34a', PURPLE = '#7c3aed', GREY = '#64748b', ORANGE = '#ea580c';
/** Template coordinates: x to the right, y UP, measured from the axes origin. */
type XY = [number, number];
type Seg = [XY, XY];
type Line = Extract<Shape, { type: 'line' }>;
type Curve = Extract<Shape, { type: 'curve' }>;

/** visible characters of a label (subscript markers take up no room) */
const vis = (s: string) => s.replace(/[_^{}]/g, '').length;

function kit(ox: number, oy: number) {
  const b = (stroke = INK) => ({ id: uid(), stroke, width: 2, dash: 'solid' as const, fontSize: 16 });
  const P = ([x, y]: XY): Pt => ({ x: ox + x, y: oy - y });
  /** a long label is pushed along its line so it clears the tip instead of sitting on it */
  const push = (a: XY, c: XY, label: string) => {
    const o = ((c[0] - a[0]) / (Math.hypot(c[0] - a[0], c[1] - a[1]) || 1)) * Math.max(0, 0.27 * 16 * vis(label) - 9);
    return Math.abs(o) > 0.5 ? { off: { label: { x: Math.round(o), y: 0 } } } : {};
  };
  const line = ([a, c]: Seg, label = '', color = INK, extra: Partial<Line> = {}): Shape => {
    const p = P(a), q = P(c);
    return { ...b(color), type: 'line', x1: p.x, y1: p.y, x2: q.x, y2: q.y, label, labelAt: 'end', arrowStart: false, arrowEnd: false, ...push(a, c, label), ...extra };
  };
  const text = (p: XY, str: string, color = INK, size = 13): Shape => ({ ...b(color), fontSize: size, type: 'text', ...P(p), text: str });
  /** text centred on a point (its width is estimated, which is close enough for short captions) */
  const ctext = ([x, y]: XY, str: string, color = INK, size = 13): Shape => text([x - 0.275 * size * vis(str), y - size * 0.35], str, color, size);
  const arrow = (s: Seg, color = GREY, extra: Partial<Line> = {}): Shape => line(s, '', color, { arrowEnd: true, width: 1.5, ...extra });
  return {
    ox, oy, line, text, ctext, arrow,
    axes: (xLabel: string, yLabel: string, xTick: string, yTick: string, w = 360, h = 300): Shape =>
      ({ ...b(), type: 'axes', x: ox, y: oy, w, h, xLabel, yLabel, origin: '0', xTick, yTick }),
    curve: (c: XY[], label = '', color = INK, extra: Partial<Curve> = {}): Shape =>
      ({ ...b(color), type: 'curve', pts: c.map(P), label, labelAt: 'end', arrowStart: false, arrowEnd: false, ...push(c[c.length - 2], c[c.length - 1], label), ...extra }),
    point: (p: XY, xLabel = '', yLabel = '', dropX = true, dropY = true, label = ''): Shape =>
      ({ ...b(), width: 1.25, dash: 'dashed', type: 'point', ...P(p), r: 3.5, label, dropX, dropY, xLabel, yLabel }),
    /** shaded region; its label goes into the colour key under the axes unless `inside` is set */
    area: (a: XY[], color: string, label = '', inside = false): Shape =>
      ({ ...b(), fontSize: 13, width: 0, type: 'area', pts: a.map(P), fill: color, fillOpacity: 0.25, label, pattern: 'solid', labelMode: inside ? 'inside' : 'legend' }),
    /** markers under the x axis and beside the y axis, where point labels go */
    xmark: (x: number, str: string): Shape => ctext([x, -15], str, INK, 16),
    ymark: (y: number, str: string): Shape => text([-10 - 0.55 * 16 * vis(str), y - 5.5], str, INK, 16),
    rect: (x: number, top: number, w: number, h: number, color = INK, fill = 'none'): Shape =>
      ({ ...b(color), width: 1.5, type: 'rect', x: ox + x, y: oy - top, w, h, fill, fillOpacity: 0.12 }),
    /** a measured gap between two quantities, drawn under the axis (shortage, surplus, imports…) */
    gap: (x1: number, x2: number, str: string, nudge = 0): Shape[] => [
      line([[Math.min(x1, x2) + 3, -36], [Math.max(x1, x2) - 3, -36]], '', GREY, { arrowStart: true, arrowEnd: true, width: 1.25 }),
      ctext([(x1 + x2) / 2 + nudge, -52], str, GREY),
    ],
    /** a small arrow showing a curve shifting sideways by d */
    shift: (l: Seg, d: number, t = 0.24): Shape => {
      const m: XY = [l[0][0] + (l[1][0] - l[0][0]) * t, l[0][1] + (l[1][1] - l[0][1]) * t], g = Math.sign(d) * 9;
      return arrow([[m[0] + g, m[1]], [m[0] + d - g, m[1]]]);
    },
    h: (y: number, label = '', color = GREEN, x1 = 330, extra: Partial<Line> = {}): Shape => line([[0, y], [x1, y]], label, color, extra),
    v: (x: number, label = '', color = GREEN, y1 = 285): Shape => line([[x, 0], [x, y1]], label, color),
  };
}
type K = ReturnType<typeof kit>;

// ---- geometry helpers (template coordinates) ----
const ps = (a: XY[]) => a.map(([x, y]) => ({ x, y }));
const ix = (a: Seg, b: Seg): XY => {
  const p = segInt({ x: a[0][0], y: a[0][1] }, { x: a[1][0], y: a[1][1] }, { x: b[0][0], y: b[0][1] }, { x: b[1][0], y: b[1][1] });
  return p ? [p.x, p.y] : a[0];
};
const slope = (l: Seg) => (l[1][1] - l[0][1]) / (l[1][0] - l[0][0]);
/** y of a line at a given x, and x at a given y */
const at = (l: Seg, x: number): number => l[0][1] + slope(l) * (x - l[0][0]);
const xAt = (l: Seg, y: number): number => l[0][0] + (y - l[0][1]) / slope(l);
const up = (l: Seg, d: number): Seg => [[l[0][0], l[0][1] + d], [l[1][0], l[1][1] + d]];
const sx = (l: Seg, d: number): Seg => [[l[0][0] + d, l[0][1]], [l[1][0] + d, l[1][1]]];
/** trims a sloping line so it stays inside the drawing area */
function clip(l: Seg): Seg {
  const fix = ([x, y]: XY): XY => {
    if (x < 10) { y = at(l, 10); x = 10; } else if (x > 335) { y = at(l, 335); x = 335; }
    if (y < 24) { x = xAt(l, 24); y = 24; } else if (y > 290) { x = xAt(l, 290); y = 290; }
    return [x, y];
  };
  return [fix(l[0]), fix(l[1])];
}
/** where a curve meets a segment (the right-most meeting point) */
const meet = (c: XY[], s: Seg): XY => {
  const hit = polyInts(sampleSpline(ps(c), 40), ps(s)).sort((a, b) => b.x - a.x)[0];
  return hit ? [hit.x, hit.y] : s[0];
};
const yOn = (c: XY[], x: number) => meet(c, [[x, -80], [x, 420]])[1];
/** control points sampled from a function, kept inside the drawing area */
const fn = (f: (x: number) => number, x0: number, x1: number, n = 8): XY[] =>
  Array.from({ length: n }, (_, i): XY => { const x = x0 + ((x1 - x0) * i) / (n - 1); return [x, f(x)]; }).filter(p => p[1] >= 12 && p[1] <= 288);

// ---- shared pieces ----
type Ax = readonly [string, string, string, string];
const PQ: Ax = ['Quantity (Q)', 'Price (P)', 'Q', 'P'];
const MAC: Ax = ['Real GDP (Y)', 'Price level (PL)', 'Y', 'PL'];
const GOODS: Ax = ['Good X', 'Good Y', 'X', 'Y'];
const FIRM: Ax = ['Quantity (Q)', 'Price, costs, revenue', 'Q', 'P'];
const SOC: Ax = ['Quantity (Q)', 'Price, costs, benefits', 'Q', 'P'];
const LAB: Ax = ['Labour (Q)', 'Wage rate (W)', 'Q', 'W'];
const FX: Ax = ['Quantity of €', 'Price of € in US$', 'Q', 'e'];
const MONEY: Ax = ['Quantity of money', 'Interest rate (i)', 'Q', 'i'];

/** the standard pair: they cross at (170, 155) */
const DD: Seg = [[50, 260], [290, 50]], SS: Seg = [[50, 50], [290, 260]];
const E0 = ix(DD, SS);
const PPC: XY[] = [[0, 250], [120, 228], [215, 160], [270, 0]];
const KAS: XY[] = [[10, 70], [150, 72], [225, 105], [262, 180], [270, 285]];

/** a market in which one curve shifts: two equilibria and an arrow */
function shifted(k: K, which: 'D' | 'S', d: number, ax: Ax = PQ, nD = 'D', nS = 'S'): Shape[] {
  const D2 = which === 'D' ? clip(sx(DD, d)) : DD, S2 = which === 'S' ? clip(sx(SS, d)) : SS;
  // a second curve with a long name stops a little short, so the two labels don't run into each other
  if (which === 'S' && d > 0 && nS.length > 2) S2[1] = [S2[0][0] + (S2[1][0] - S2[0][0]) * 0.82, S2[0][1] + (S2[1][1] - S2[0][1]) * 0.82];
  return [
    k.axes(...ax),
    ...(which === 'D'
      ? [k.line(DD, `${nD}_1`, BLUE), k.line(D2, `${nD}_2`, BLUE), k.line(SS, nS, RED)]
      : [k.line(DD, nD, BLUE), k.line(SS, `${nS}_1`, RED), k.line(S2, `${nS}_2`, RED)]),
    k.point(E0, `${ax[2]}_1`, `${ax[3]}_1`), k.point(ix(D2, S2), `${ax[2]}_2`, `${ax[3]}_2`),
    k.shift(which === 'D' ? DD : SS, d),
  ];
}
/** one curve drawn three times: the original, an increase and a decrease */
function family(k: K, l: Seg, name: string, color: string, ax: Ax): Shape[] {
  const d = name.length > 2 ? 70 : 50;
  return [k.axes(...ax), k.line(l, `${name}_1`, color), k.line(clip(sx(l, d)), `${name}_2`, color), k.line(clip(sx(l, -d)), `${name}_3`, color),
    k.shift(l, d, 0.25), k.shift(l, -d, 0.62)];
}
/** two points on one line, with an arrow beside it showing the movement */
function along(k: K, l: Seg, x1: number, x2: number, name: string, color: string): Shape[] {
  const len = Math.hypot(l[1][0] - l[0][0], l[1][1] - l[0][1]), dx = (l[1][0] - l[0][0]) / len, dy = (l[1][1] - l[0][1]) / len;
  const f = -dy < 0 ? -14 : 14, nx = -dy * f, ny = dx * f, g = Math.sign(x2 - x1) * 16;
  return [
    k.axes(...PQ), k.line(l, name, color),
    k.point([x1, at(l, x1)], 'Q_1', 'P_1', true, true, 'A'), k.point([x2, at(l, x2)], 'Q_2', 'P_2', true, true, 'B'),
    k.arrow([[x1 + nx + g * dx, at(l, x1) + ny + g * dy], [x2 + nx - g * dx, at(l, x2) + ny - g * dy]]),
  ];
}
/** a price held away from equilibrium, with the gap between quantity demanded and supplied marked */
function priceControl(k: K, p: number, name: string, gap: string, welfare = false): Shape[] {
  const qd = xAt(DD, p), qs = xAt(SS, p), lo = Math.min(qd, qs);
  return [
    ...(welfare ? [k.area([[lo, at(DD, lo)], E0, [lo, at(SS, lo)]], RED, 'Welfare loss')] : []),
    k.axes(...PQ), k.line(DD, 'D', BLUE), k.line(SS, 'S', RED), k.h(p, name),
    k.point(E0, 'Q_e', 'P_e'), k.point([qd, p], 'Q_d', name ? '' : 'P_1', true, false), k.point([qs, p], 'Q_s', '', true, false),
    ...k.gap(qd, qs, gap),
  ];
}
function surplus(k: K, d: string, s: string, ax: Ax): Shape[] {
  const D: Seg = [[0, 280], [282, 35.6]], S: Seg = [[0, 30], [300, 270]], e = ix(D, S);
  return [k.area([[0, e[1]], e, [0, 280]], BLUE, 'Consumer surplus'), k.area([[0, e[1]], e, [0, 30]], RED, 'Producer surplus'),
    k.axes(...ax), k.line(D, d, BLUE), k.line(S, s, RED), k.point(e, 'Q_e', 'P_e')];
}
function revenue(k: K, D: Seg, p1: number, p2: number, label: string): Shape[] {
  const q1 = xAt(D, p1), q2 = xAt(D, p2);
  return [k.area([[0, p2], [q1, p2], [q1, p1], [0, p1]], RED, 'Revenue lost'), k.area([[q1, 0], [q2, 0], [q2, p2], [q1, p2]], GREEN, 'Revenue gained'),
    k.axes(...PQ), k.line(D, label, BLUE), k.point([q1, p1], 'Q_1', 'P_1'), k.point([q2, p2], 'Q_2', 'P_2')];
}
/** supply moved up by a tax (d > 0) or down by a subsidy (d < 0), with what the government collects or spends */
function taxLike(k: K, S1: Seg, S2: Seg, s2: string, rect: string, color: string): Shape[] {
  const D: Seg = [[40, 260], [300, 60]], e1 = ix(D, S1), e2 = ix(D, S2), pp = at(S1, e2[0]);
  return [k.area([[0, pp], [e2[0], pp], e2, [0, e2[1]]], color, rect), k.area([e2, e1, [e2[0], pp]], RED, 'Welfare loss'),
    k.axes(...PQ), k.line(D, 'D', BLUE), k.line(S1, 'S_1', RED), k.line(S2, s2, RED),
    k.point(e1, 'Q_1', 'P_1'), k.point(e2, 'Q_2', 'P_c'), k.point([e2[0], pp], '', 'P_p', false, true)];
}

const ED: Seg = [[40, 215], [300, 45]], ES: Seg = [[40, 55], [300, 225]];
/** the four externality diagrams: the marginal social curve sits a fixed distance from the private one */
function externality(k: K, side: 'production' | 'consumption', sign: 1 | -1): Shape[] {
  // negative production and positive consumption externalities put the social curve ABOVE the private one
  const prod = side === 'production', d = 55 * (prod ? -sign : sign);
  const soc = clip(up(prod ? ES : ED, d)), m = ix(ED, ES), o = prod ? ix(ED, soc) : ix(soc, ES);
  return [
    k.area([m, o, [m[0], at(soc, m[0])]], PURPLE, 'Welfare loss'), k.axes(...SOC),
    k.line(ED, prod ? 'D = MPB = MSB' : 'D = MPB', BLUE), k.line(ES, prod ? 'S = MPC' : 'S = MPC = MSC', RED),
    k.line(soc, prod ? 'MSC' : 'MSB', GREEN),
    k.point(m, 'Q_m', 'P_m'), k.point(o, 'Q_opt', 'P_opt'),
  ];
}
/** a tax that lifts private cost up to social cost */
function correctiveTax(k: K, ax: Ax, s2: string, shade: boolean): Shape[] {
  const S2 = up(ES, 55), m = ix(ED, ES), o = ix(ED, S2);
  return [
    ...(shade ? [k.area([m, o, [m[0], at(S2, m[0])]], PURPLE, 'Welfare loss the tax removes')] : []),
    k.axes(...ax), k.line(ED, 'D = MSB', BLUE), k.line(ES, 'S = MPC', RED), k.line(S2, s2, GREEN),
    k.point(m, `${ax[2]}_m`, `${ax[3]}_m`), k.point(o, `${ax[2]}_opt`, `${ax[3]}_opt`), k.arrow([[92, 97], [92, 136]]),
  ];
}

/** U-shaped AC with its minimum at (xm, cm), and the MC "tick" that passes through that minimum */
function costs(xm: number, cm: number) {
  return {
    AC: fn(x => cm + 0.004 * (x - xm) ** 2, 50, 330),
    MC: fn(x => cm + 0.0028 * ((x - xm) ** 2 + 200 * (x - xm)), 40, 330),
  };
}
/** Cost curves for a firm facing a downward-sloping demand curve: at q, AC is `gap` above price and parallel to demand, and MC = MR. */
function power(D: Seg, q: number, gap: number, a = 0.006) {
  const s = slope(D), MR: Seg = [D[0], [D[0][0] + (25 - D[0][1]) / (2 * s), 25]];
  const p = at(D, q), m = at(MR, q), L = -s / (2 * a), xm = q + L, cmin = p + gap - (s * s) / (4 * a);
  const dd = (cmin - m) / (L * (100 + L));
  return {
    MR,
    AC: fn(x => cmin + a * (x - xm) ** 2, 30, 335, 10),
    MC: fn(x => m + dd * ((x - q) ** 2 + 100 * (x - q)), 25, 335, 10),
  };
}
interface FirmOpts { AR: Seg; MR?: Seg; MC: XY[]; AC?: XY[]; ar: string; q?: number; names?: [string, string]; profit?: string }
/** A firm's cost and revenue diagram; the profit or loss rectangle is shaded when price and average cost differ. */
function firm(k: K, o: FirmOpts): Shape[] {
  const q = o.q ?? meet(o.MC, o.MR ?? o.AR)[0], p = at(o.AR, q), c = o.AC ? yOn(o.AC, q) : p;
  const gap = Math.abs(p - c) > 4, [qn, pn] = o.names ?? ['Q', 'P'];
  return [
    ...(gap ? [k.area([[0, c], [q, c], [q, p], [0, p]], p > c ? GREEN : RED, p > c ? o.profit ?? 'Abnormal profit' : 'Loss')] : []),
    k.axes(...FIRM), k.line(o.AR, o.ar, BLUE), ...(o.MR ? [k.line(o.MR, 'MR', BLUE)] : []),
    k.curve(o.MC, 'MC', RED), ...(o.AC ? [k.curve(o.AC, 'AC', PURPLE)] : []),
    k.point([q, p], qn, pn), ...(gap ? [k.point([q, c], '', 'AC', false, true)] : []),
  ];
}
const MONO: Seg = [[15, 275], [315, 35]], MCOMP: Seg = [[15, 215], [330, 105]];
function monopoly(k: K, gap: number, D = MONO, q = 140, ar = 'D = AR', names: [string, string] = ['Q_m', 'P_m'], profit?: string): Shape[] {
  const c = power(D, q, gap);
  return firm(k, { AR: D, MR: c.MR, MC: c.MC, AC: c.AC, ar, q, names, profit });
}
function competitive(k: K, price: number): Shape[] {
  const c = costs(180, 130);
  return firm(k, { AR: [[0, price], [290, price]], MC: c.MC, AC: c.AC, ar: 'D = AR = MR' });
}

// ---- macro pieces ----
/** new classical model with the economy away from full employment (Yf) */
const outputGap = (k: K, yf: number): Shape[] => [
  k.axes(...MAC), k.line(DD, 'AD', BLUE), k.line(SS, 'SRAS', RED), k.v(yf, 'LRAS'), k.xmark(yf, 'Y_f'), k.point(E0, 'Y_e', 'PL_e'),
  ...k.gap(E0[0], yf, yf > E0[0] ? 'Deflationary gap' : 'Inflationary gap', yf > E0[0] ? -14 : 0),
];
/** demand-side policy in the new classical model: AD moves from `from` back to full employment */
function policy(k: K, from: number): Shape[] {
  const A1 = clip(sx(DD, from));
  return [
    k.axes(...MAC), k.line(A1, 'AD_1', BLUE), k.line(DD, 'AD_2', BLUE), k.line(SS, 'SRAS', RED), k.v(E0[0], 'LRAS'),
    k.point(ix(A1, SS), 'Y_1', 'PL_1'), k.point(E0, 'Y_f', 'PL_2'), k.shift(sx(DD, from), -from),
  ];
}
function keynesian(k: K, ads: [Seg, string, string, string][], arrow?: Seg): Shape[] {
  return [
    k.axes(...MAC), k.curve(KAS, 'AS', RED), ...ads.map(([l, n]) => k.line(l, n, BLUE)),
    k.line([[270, 0], [270, 62]], '', GREY, { dash: 'dashed', width: 1.25 }), k.xmark(276, 'Y_f'),
    ...ads.map(([l, , x, y]) => k.point(meet(KAS, l), x, y)), ...(arrow ? [k.arrow(arrow)] : []),
  ];
}
const KAD1: Seg = [[70, 215], [240, 45]], KAD2: Seg = [[120, 245], [310, 55]], KAD3: Seg = [[190, 290], [330, 150]];
const lrasShift = (k: K, withAd: boolean): Shape[] => {
  const AD = sx(DD, 15);
  return [k.axes(...MAC), ...(withAd ? [k.line(AD, 'AD', BLUE)] : []), k.v(150, 'LRAS_1'), k.v(225, 'LRAS_2'), k.arrow([[159, 245], [216, 245]]),
    ...(withAd ? [k.point([150, at(AD, 150)], 'Y_1', 'PL_1', false), k.point([225, at(AD, 225)], 'Y_2', 'PL_2', false)] : [k.xmark(150, 'Y_1'), k.xmark(225, 'Y_2')])];
};
const ppcActual = (k: K): Shape[] => [k.axes(...GOODS), k.curve(PPC, '', BLUE), k.text([266, 62], 'PPC', BLUE, 16),
  k.point([105, 105], '', '', false, false, 'A'), k.point([215, 160], '', '', false, false, 'B'), k.arrow([[116, 111], [204, 154]]),
  k.point([262, 232], '', '', false, false, 'C'), k.text([92, 82], 'A: unemployed resources', GREY, 12), k.text([232, 252], 'C: unattainable', GREY, 12)];
const ppcGrowth = (k: K): Shape[] => [k.axes(...GOODS), k.curve(PPC, '', BLUE), k.curve(PPC.map(([x, y]): XY => [x * 1.18, y * 1.14]), '', BLUE),
  k.text([160, 150], 'PPC_1', BLUE, 16), k.text([296, 150], 'PPC_2', BLUE, 16), k.arrow([[222, 166], [246, 186]])];
function minWage(k: K): Shape[] {
  const w = 205, qd = xAt(DD, w), qs = xAt(SS, w);
  return [k.axes(...LAB), k.line(DD, 'D_L', BLUE), k.line(SS, 'S_L', RED), k.h(w, 'W_min'),
    k.point(E0, 'Q_e', 'W_e'), k.point([qd, w], 'Q_d', '', true, false), k.point([qs, w], 'Q_s', '', true, false), ...k.gap(qd, qs, 'Unemployment')];
}
const SRPC: XY[] = [[45, 265], [85, 150], [170, 78], [320, 42]];
const PHIL: Ax = ['Unemployment rate (%)', 'Inflation rate (%)', 'U', 'π'];
const lorenz = (k: K, two: boolean): Shape[] => [k.axes('Cumulative % of population', 'Cumulative % of income', '', '', 300, 300),
  k.line([[0, 0], [270, 270]], '', INK), k.curve([[0, 0], [90, 28], [185, 100], [270, 270]], '', BLUE),
  ...(two ? [k.curve([[0, 0], [100, 12], [205, 62], [270, 270]], '', RED), k.text([138, 84], 'L_1', BLUE, 16), k.text([232, 56], 'L_2', RED, 16)]
    : [k.text([165, 44], 'Lorenz curve', BLUE)]),
  k.text([22, 150], 'Line of equality'), k.xmark(270, '100'), k.ymark(270, '100')];

// ---- trade pieces ----
const TD: Seg = [[30, 270], [300, 30]], TS: Seg = [[30, 30], [300, 270]];
const PW = 80;
function protection(k: K, kind: 'tariff' | 'quota'): Shape[] {
  const q1 = xAt(TS, PW), q4 = xAt(TD, PW), quota = 60;
  /** domestic supply plus the quota: the domestic supply curve moved right, starting at the world price */
  const SQ: Seg = [[q1 + quota, PW], [250 + quota, at(TS, 250)]];
  const p2 = kind === 'tariff' ? 115 : ix(TD, SQ)[1], q2 = xAt(TS, p2), q3 = xAt(TD, p2);
  return [
    k.area([[q2, PW], [q3, PW], [q3, p2], [q2, p2]], BLUE, kind === 'tariff' ? 'Tariff revenue' : 'Quota revenue (rents)'),
    k.area([[q1, PW], [q2, PW], [q2, p2]], RED, 'Welfare loss'), k.area([[q3, PW], [q4, PW], [q3, p2]], RED),
    k.axes(...PQ), k.line(TD, 'D_d', BLUE), k.line(TS, 'S_d', RED), k.h(PW, 'S_w'),
    kind === 'tariff' ? k.h(p2, 'S_w + tariff', ORANGE) : k.line(SQ, 'S_d + quota', ORANGE),
    k.point([q1, PW], 'Q_1', 'P_w'), k.point([q2, p2], 'Q_2', kind === 'tariff' ? 'P_w + t' : 'P_q'),
    k.point([q3, p2], 'Q_3', '', true, false), k.point([q4, PW], 'Q_4', '', true, false),
  ];
}
const currency = (k: K, extra: Shape[] = []): Shape[] => [k.axes(...FX), k.line(DD, 'D', BLUE), k.line(SS, 'S', RED), k.point(E0, 'Q_e', 'e_1'), ...extra];

function circularFlow(k: K): Shape[] {
  const arc = (c: XY[]) => k.curve(c, '', GREY, { arrowEnd: true, width: 1.5 });
  const mids: [number, string, string, string][] = [[182, 'Financial sector', 'S', 'I'], [150, 'Government', 'T', 'G'], [118, 'Foreign sector', 'M', 'X']];
  return [
    k.rect(0, 205, 110, 110, BLUE, BLUE), k.ctext([55, 150], 'Households', BLUE, 15),
    k.rect(330, 205, 110, 110, RED, RED), k.ctext([385, 150], 'Firms', RED, 15),
    arc([[55, 208], [220, 285], [385, 208]]), k.ctext([220, 297], 'Factors of production'),
    arc([[345, 208], [220, 243], [95, 208]]), k.ctext([220, 263], 'Income'),
    arc([[95, 92], [220, 57], [345, 92]]), k.ctext([220, 37], 'Expenditure'),
    arc([[385, 92], [220, 15], [55, 92]]), k.ctext([220, 1], 'Goods and services'),
    ...mids.flatMap(([y, name, leak, inj]) => [
      k.rect(162, y + 12, 116, 24, GREY), k.ctext([220, y], name, INK, 12),
      k.arrow([[112, y], [160, y]], ORANGE), k.ctext([136, y + 9], leak, ORANGE, 12),
      k.arrow([[280, y], [328, y]], GREEN), k.ctext([304, y + 9], inj, GREEN, 12),
    ]),
    k.ctext([136, 205], 'Leakages', ORANGE, 11), k.ctext([304, 205], 'Injections', GREEN, 11),
  ];
}

// ---------------------------------------------------------------- the library

export interface Template { name: string; unit: number; topic: string; hl: boolean; build: (ox: number, oy: number) => Shape[] }
export const UNITS = [
  { n: 1, title: 'Introduction to economics' },
  { n: 2, title: 'Microeconomics' },
  { n: 3, title: 'Macroeconomics' },
  { n: 4, title: 'The global economy' },
];
export const TEMPLATES: Template[] = [];
let unit = 0, topic = '';
const section = (u: number, t: string) => { unit = u; topic = t; };
const add = (name: string, build: (k: K) => Shape[], hl = false) => {
  TEMPLATES.push({ name, unit, topic, hl, build: (ox, oy) => build(kit(ox, oy)) });
};
/** the blank starting point of a new diagram */
export const emptyAxes = (ox: number, oy: number): Shape[] => [kit(ox, oy).axes(...PQ)];

// ===== Unit 1 =====
section(1, '1.1 What is economics?');
add('PPC — choice and opportunity cost', k => [k.axes(...GOODS), k.curve(PPC, '', BLUE), k.text([266, 62], 'PPC', BLUE, 16),
  k.point([120, 228], 'X_1', 'Y_1', true, true, 'A'), k.point([215, 160], 'X_2', 'Y_2', true, true, 'B')]);
add('PPC — increasing opportunity cost', k => {
  const c: XY[] = [[0, 250], [90, 236], [180, 190], [240, 110], [270, 0]];
  return [k.axes(...GOODS), k.curve(c, '', BLUE), k.text([274, 40], 'PPC', BLUE, 16),
    k.point(c[1], 'X_1', 'Y_1', true, true, 'A'), k.point(c[2], 'X_2', 'Y_2', true, true, 'B'), k.point(c[3], 'X_3', 'Y_3', true, true, 'C')];
});
add('PPC — constant opportunity cost', k => {
  const l: Seg = [[0, 250], [270, 0]];
  return [k.axes(...GOODS), k.line(l, '', BLUE), k.text([150, 132], 'PPC', BLUE, 16),
    k.point([90, at(l, 90)], 'X_1', 'Y_1', true, true, 'A'), k.point([180, at(l, 180)], 'X_2', 'Y_2', true, true, 'B')];
});
add('PPC — unemployment and actual growth', ppcActual);
add('PPC — growth in production possibilities', ppcGrowth);
add('Circular flow — leakages and injections', circularFlow);

// ===== Unit 2 =====
section(2, '2.1 Demand');
add('Demand curve', k => [k.axes(...PQ), k.line(DD, 'D', BLUE), k.point(E0, 'Q_1', 'P_1')]);
add('Movement along the demand curve', k => along(k, DD, 110, 230, 'D', BLUE));
add('Shifts of the demand curve', k => family(k, DD, 'D', BLUE, PQ));

section(2, '2.2 Supply');
add('Supply curve', k => [k.axes(...PQ), k.line(SS, 'S', RED), k.point(E0, 'Q_1', 'P_1')]);
add('Movement along the supply curve', k => along(k, SS, 110, 230, 'S', RED));
add('Shifts of the supply curve', k => family(k, SS, 'S', RED, PQ));

section(2, '2.3 Competitive market equilibrium');
add('Market equilibrium', k => [k.axes(...PQ), k.line(DD, 'D', BLUE), k.line(SS, 'S', RED), k.point(E0, 'Q_e', 'P_e')]);
add('Excess supply (surplus)', k => priceControl(k, 205, '', 'Surplus'));
add('Excess demand (shortage)', k => priceControl(k, 105, '', 'Shortage'));
add('Market equilibrium with numbers — surplus and shortage', k => {
  // the same scale the numbered axes use (see axisTicks): the highest number sits 26 px short of the arrowhead
  const X = (q: number) => (q * 334) / 14, Y = (p: number) => (p * 274) / 6, at2 = (q: number, p: number): XY => [X(q), Y(p)];
  const dot = (q: number, p: number, drop = false): Shape => Object.assign(k.point(at2(q, p), '', '', drop, drop), { r: 3, stroke: BLUE });
  const dash = (p: number, q1: number, q2: number) => k.line([at2(q1, p), at2(q2, p)], '', INK, { dash: 'dashed', width: 1.25 });
  return [
    Object.assign(k.axes('quantity of chocolate bars (thousands per week)', 'price of chocolate bars ($)', 'Q', 'P'), { xMax: 14, xStep: 2, yMax: 6, yStep: 1, titles: 'along' }),
    k.line([at2(3.5, 5.25), at2(12.5, 0.75)], 'D', BLUE), k.line([at2(3.5, 0.75), at2(12.5, 5.25)], 'S', BLUE),
    dash(5, 4, 12), dash(4, 6, 10), dash(2, 6, 10), dash(1, 4, 12),
    ...[[4, 5], [12, 5], [6, 4], [10, 4], [6, 2], [10, 2], [4, 1], [12, 1]].map(([q, p]) => dot(q, p)),
    dot(8, 3, true),
    k.ctext([X(8), Y(4.55)], 'surplus'), k.ctext([X(8), Y(1.45)], 'shortage'),
    k.arrow([[X(8) + 46, Y(3)], [X(8) + 8, Y(3)]]), k.text([X(8) + 50, Y(3) - 4], 'market equilibrium'),
    k.text([8, Y(3) + 8], 'equilibrium price'),
    k.arrow([[X(8) + 40, 11], [X(8) + 6, 11]]), k.text([X(8) + 44, 7], 'equilibrium quantity'),
  ];
});
add('Increase in demand', k => shifted(k, 'D', 60));
add('Decrease in demand', k => shifted(k, 'D', -60));
add('Increase in supply', k => shifted(k, 'S', 60));
add('Decrease in supply', k => shifted(k, 'S', -60));
add('Consumer and producer surplus', k => surplus(k, 'D', 'S', PQ));

section(2, '2.5 Elasticities of demand');
add('Relatively elastic and inelastic demand', k => [k.axes(...PQ),
  k.line([[40, 185], [280, 125]], 'D (elastic)', BLUE), k.line([[130, 280], [210, 30]], 'D (inelastic)', PURPLE)]);
add('Constant PED — perfectly elastic, perfectly inelastic, unitary', k => [k.axes(...PQ),
  k.line([[45, 0], [45, 275]], 'PED = 0', PURPLE), k.h(215, 'PED = ∞', BLUE, 280),
  k.curve([[82, 275], [100, 225], [150, 150], [225, 100], [320, 70]], 'PED = 1', RED)]);
add('PED along a straight-line demand curve', k => {
  const D: Seg = [[0, 270], [300, 0]];
  return [k.axes(...PQ), k.line(D, '', BLUE), k.point([150, 135], '', '', true, true, 'PED = 1'),
    k.text([86, 212], 'PED > 1 (elastic)', GREY), k.text([236, 74], 'PED < 1 (inelastic)', GREY),
    k.text([10, 280], 'PED = ∞', GREY), k.text([296, 16], 'PED = 0', GREY)];
}, true);
add('PED and total revenue — elastic demand', k => revenue(k, [[20, 200], [330, 90]], 160, 125, 'D'));
add('PED and total revenue — inelastic demand', k => revenue(k, [[110, 290], [230, 20]], 200, 110, 'D'));
add('Engel curve — income elastic, income inelastic, inferior', k => [k.axes('Quantity demanded (Q)', 'Income (Y)', 'Q', 'Y'),
  k.line([[0, 70], [240, 142]], 'YED > 1', BLUE), k.line([[60, 0], [130, 270]], '0 < YED < 1', GREEN),
  k.line([[310, 185], [255, 280]], 'YED < 0', RED)]);

section(2, '2.6 Elasticity of supply');
add('Relatively elastic and inelastic supply', k => [k.axes(...PQ),
  k.line([[40, 125], [280, 185]], 'S (elastic)', RED), k.line([[130, 30], [210, 280]], 'S (inelastic)', ORANGE)]);
add('Constant PES — perfectly elastic, perfectly inelastic, unitary', k => [k.axes(...PQ),
  k.line([[290, 0], [290, 275]], 'PES = 0', ORANGE), k.h(60, 'PES = ∞', RED, 240), k.line([[0, 0], [185, 272]], 'PES = 1', PURPLE)]);

section(2, '2.7 Role of government in microeconomics');
add('Price ceiling (maximum price)', k => priceControl(k, 110, 'P_max', 'Shortage', true));
add('Price floor (minimum price)', k => priceControl(k, 200, 'P_min', 'Surplus', true));
add('Indirect tax (specific)', k => taxLike(k, [[40, 40], [300, 200]], [[40, 100], [300, 260]], 'S_1 + tax', 'Tax revenue', BLUE));
add('Indirect tax (ad valorem)', k => taxLike(k, [[40, 40], [300, 180]], [[40, 52], [300, 270]], 'S_1 + tax', 'Tax revenue', BLUE));
add('Subsidy', k => taxLike(k, [[40, 100], [300, 260]], [[40, 40], [300, 200]], 'S_1 + subsidy', 'Government spending on the subsidy', GREEN));

section(2, '2.8 Market failure — externalities');
add('Allocative efficiency (MSB = MSC)', k => surplus(k, 'D = MSB', 'S = MSC', SOC));
add('Negative externality of production', k => externality(k, 'production', -1));
add('Negative externality of consumption', k => externality(k, 'consumption', -1));
add('Positive externality of production', k => externality(k, 'production', 1));
add('Positive externality of consumption', k => externality(k, 'consumption', 1));
add('Pigouvian tax', k => correctiveTax(k, SOC, 'MSC = MPC + tax', true));
add('Carbon tax on a polluting industry', k => correctiveTax(k, ['Quantity of fossil fuels', 'Price, costs, benefits', 'Q', 'P'], 'MPC + carbon tax', false));
add('Subsidy for a positive consumption externality', k => {
  const S2 = clip(up(ES, -55));
  return [k.axes(...SOC), k.line(ED, 'D = MPB', BLUE), k.line(up(ED, 55), 'MSB', GREEN), k.line(ES, 'S = MPC', RED), k.line(S2, 'MPC − subsidy', RED),
    k.point(ix(ED, ES), 'Q_m', 'P_m'), k.point(ix(ED, S2), 'Q_opt', 'P_c'), k.arrow([[250, 184], [250, 146]])];
});
add('Legislation and regulation', k => [k.axes(...SOC),
  k.line(ED, 'D = MSB', BLUE), k.line(ES, 'S_1 = MPC', RED), k.line(up(ES, 40), 'S_2', RED), k.line(up(ES, 55), 'MSC', GREEN, { dash: 'dashed' }),
  k.point(ix(ED, ES), 'Q_m', 'P_m'), k.point(ix(ED, up(ES, 40)), 'Q_2', 'P_2'), k.arrow([[92, 97], [92, 122]])]);
add('Education and awareness (demerit good)', k => {
  const D2 = clip(up(ED, -55));
  return [k.axes(...SOC), k.line(ED, 'D_1 = MPB', BLUE), k.line(D2, 'D_2 = MSB', BLUE), k.line(ES, 'S = MPC = MSC', RED),
    k.point(ix(ED, ES), 'Q_m', 'P_m'), k.point(ix(D2, ES), 'Q_opt', 'P_opt'), k.arrow([[92, 174], [92, 136]])];
});
add('Tradable permits', k => {
  const D1 = sx(DD, -30), D2 = sx(DD, 30);
  return [k.axes('Quantity of permits', 'Price of permits', 'Q', 'P'), k.v(170, 'S', RED), k.line(D1, 'D_1', BLUE), k.line(D2, 'D_2', BLUE),
    k.point([170, at(D1, 170)], 'Q', 'P_1', false), k.point([170, at(D2, 170)], '', 'P_2', false), k.shift(D1, 60, 0.75)];
});

section(2, '2.11 Market failure — market power');
add('Perfect competition — the firm as a price taker', k => {
  const D: Seg = [[30, 230], [220, 50]], S: Seg = [[30, 50], [220, 230]], e = ix(D, S), f = kit(k.ox + 340, k.oy);
  return [k.axes('Quantity (Q)', 'Price (P)', 'Q', 'P', 250, 260), k.line(D, 'D', BLUE), k.line(S, 'S', RED), k.point(e, 'Q', 'P'),
    k.line([e, [340, e[1]]], '', GREY, { dash: 'dashed', width: 1.25 }), k.ctext([150, 268], 'Market', GREY),
    f.axes('Quantity (q)', 'Price (P)', 'q', 'P', 250, 260), f.line([[0, e[1]], [200, e[1]]], 'D = AR = MR', BLUE), f.ctext([150, 268], 'Firm', GREY)];
}, true);
add('Perfect competition — abnormal profit (short run)', k => competitive(k, 175), true);
add('Perfect competition — normal profit (long run)', k => competitive(k, 130), true);
add('Perfect competition — losses (short run)', k => competitive(k, 108), true);
add('Perfect competition — allocative efficiency (P = MC)', k => surplus(k, 'D = MB', 'S = MC', FIRM), true);
add('Monopoly — market power (P > MC)', k => {
  const c = power(MONO, 140, 0);
  return [...firm(k, { AR: MONO, MR: c.MR, MC: c.MC, ar: 'D = AR', q: 140, names: ['Q_m', 'P_m'] }), k.point([140, at(c.MR, 140)], '', 'MC', false, true)];
}, true);
add('Monopoly — abnormal profit', k => monopoly(k, -38), true);
add('Monopoly — normal profit', k => monopoly(k, 0), true);
add('Monopoly — losses', k => monopoly(k, 32), true);
add('Monopoly compared with perfect competition', k => {
  const MR: Seg = [MONO[0], [171.25, 25]], MC: Seg = [[30, 50], [300, 230]], m = ix(MR, MC), pm = at(MONO, m[0]), pc = ix(MONO, MC);
  return [k.area([[m[0], pm], pc, m], RED, 'Welfare loss'), k.axes(...FIRM), k.line(MONO, 'D = AR', BLUE), k.line(MR, 'MR', BLUE),
    k.line(MC, 'MC', RED), k.point([m[0], pm], 'Q_m', 'P_m'), k.point(pc, 'Q_pc', 'P_pc')];
}, true);
add('Natural monopoly', k => {
  const D: Seg = [[20, 270], [330, 30]], MR: Seg = [D[0], [178.2, 25]];
  const AC: XY[] = [[40, 268], [100, 190], [180, 140], [300, 110]], MC: XY[] = [[40, 200], [100, 130], [180, 90], [300, 70]];
  const q = meet(MC, MR)[0];
  return [k.axes(...FIRM), k.line(D, 'D = AR', BLUE), k.line(MR, 'MR', BLUE), k.curve(AC, 'LRAC', PURPLE), k.curve(MC, 'LRMC', RED),
    k.point([q, at(D, q)], 'Q_m', 'P_m')];
}, true);
add('Collusive oligopoly acting as a monopoly', k => monopoly(k, -38, MONO, 140, 'D = AR (industry)', ['Q', 'P'], 'Joint abnormal profit'), true);
add('Game theory payoff matrix', k => [
  ...([[110, 140], [220, 140], [110, 70], [220, 70]] as XY[]).map(([x, t]) => k.rect(x, t, 110, 70, GREY)),
  k.ctext([220, 186], 'Firm B', RED, 15), k.ctext([165, 158], 'High price', RED), k.ctext([275, 158], 'Low price', RED),
  k.ctext([-22, 70], 'Firm A', BLUE, 15), k.ctext([60, 105], 'High price', BLUE), k.ctext([60, 35], 'Low price', BLUE),
  k.ctext([165, 105], 'A: 50   B: 50'), k.ctext([275, 105], 'A: 10   B: 80'), k.ctext([165, 35], 'A: 80   B: 10'), k.ctext([275, 35], 'A: 20   B: 20'),
  k.ctext([220, -18], 'Profits in $ million', GREY, 12)], true);
add('Monopolistic competition — abnormal profit (short run)', k => monopoly(k, -30, MCOMP, 150, 'D = AR', ['Q', 'P']), true);
add('Monopolistic competition — normal profit (long run)', k => monopoly(k, 0, MCOMP, 150, 'D = AR', ['Q', 'P']), true);
add('Monopolistic competition — losses (short run)', k => monopoly(k, 28, MCOMP, 150, 'D = AR', ['Q', 'P']), true);

// ===== Unit 3 =====
section(3, '3.1 Measuring economic activity');
add('Circular flow of income', circularFlow);
add('Business cycle', k => {
  const trend: Seg = [[20, 62], [330, 232]];
  return [k.axes('Time', 'Real GDP', '', ''), k.line(trend, 'Trend', GREEN, { dash: 'dashed' }),
    k.curve(Array.from({ length: 14 }, (_, i): XY => { const x = 20 + i * 23; return [x, at(trend, x) + 32 * Math.sin((2 * Math.PI * (x - 20)) / 150)]; }), '', BLUE),
    k.ctext([58, 132], 'Peak', GREY, 12), k.ctext([92, 74], 'Recession', GREY, 12), k.ctext([283, 157], 'Trough', GREY, 12), k.ctext([146, 174], 'Expansion', GREY, 12)];
});

section(3, '3.2 Variations in economic activity — AD and AS');
add('AD curve', k => [k.axes(...MAC), k.line(DD, 'AD', BLUE)]);
add('Shifts of the AD curve', k => family(k, DD, 'AD', BLUE, MAC));
add('SRAS curve', k => [k.axes(...MAC), k.line(SS, 'SRAS', RED)]);
add('Shifts of the SRAS curve', k => family(k, SS, 'SRAS', RED, MAC));
add('LRAS — monetarist / new classical', k => [k.axes(...MAC), k.v(190, 'LRAS'), k.xmark(190, 'Y_f')]);
add('AS — Keynesian', k => keynesian(k, []));
add('Shift of the LRAS', k => lrasShift(k, false));
add('Shift of the Keynesian AS', k => [k.axes(...MAC), k.curve(KAS, 'AS_1', RED), k.curve(KAS.map(([x, y]): XY => [x + 50, y]), 'AS_2', RED),
  k.xmark(270, 'Y_1'), k.xmark(322, 'Y_2'), k.arrow([[270, 150], [300, 150]])]);
add('Short-run equilibrium', k => [k.axes(...MAC), k.line(DD, 'AD', BLUE), k.line(SS, 'SRAS', RED), k.point(E0, 'Y_e', 'PL_e')]);
add('Long-run equilibrium (new classical)', k => [k.axes(...MAC), k.line(DD, 'AD', BLUE), k.line(SS, 'SRAS', RED), k.v(E0[0], 'LRAS'), k.point(E0, 'Y_f', 'PL_e', false)]);
add('Deflationary (recessionary) gap', k => outputGap(k, 215));
add('Inflationary gap', k => outputGap(k, 125));
add('Keynesian equilibrium — deflationary gap', k => keynesian(k, [[KAD1, 'AD', 'Y_e', 'PL_e']]));
add('Keynesian equilibrium — inflationary gap', k => keynesian(k, [[KAD3, 'AD', '', 'PL_e']]));

section(3, '3.3 Macroeconomic objectives');
add('Growth — PPC: actual growth', ppcActual);
add('Growth — PPC: more production possibilities', ppcGrowth);
add('Growth — AD increases, real output rises', k => shifted(k, 'D', 60, MAC, 'AD', 'SRAS'));
add('Growth — LRAS increases', k => lrasShift(k, true));
add('Minimum wage and unemployment', minWage);
add('Structural unemployment — fall in the demand for labour', k => {
  const D2 = clip(sx(DD, -60)), q2 = xAt(sx(DD, -60), E0[1]);
  return [k.axes(...LAB), k.line(DD, 'D_L1', BLUE), k.line(D2, 'D_L2', BLUE), k.line(SS, 'S_L', RED),
    k.point(E0, 'Q_1', 'W_1'), k.point([q2, E0[1]], 'Q_2', '', true, false), k.shift(DD, -60), ...k.gap(q2, E0[0], 'Unemployment')];
});
add('Cyclical unemployment — deflationary gap', k => outputGap(k, 215));
add('Demand-pull inflation', k => shifted(k, 'D', 60, MAC, 'AD', 'SRAS'));
add('Cost-push inflation', k => shifted(k, 'S', -60, MAC, 'AD', 'SRAS'));
add('Deflation — fall in AD', k => shifted(k, 'D', -60, MAC, 'AD', 'SRAS'));
add('Deflation — increase in SRAS', k => shifted(k, 'S', 60, MAC, 'AD', 'SRAS'));
add('Low unemployment versus low inflation (AD/AS)', k => keynesian(k, [[KAD1, 'AD_1', 'Y_1', 'PL_1'], [KAD2, 'AD_2', 'Y_2', 'PL_2']], [[156, 140], [214, 140]]), true);
add('Short-run Phillips curve', k => [k.axes(...PHIL), k.curve(SRPC, 'SRPC', BLUE),
  k.point(SRPC[1], 'U_1', 'π_1', true, true, 'A'), k.point(SRPC[2], 'U_2', 'π_2', true, true, 'B')], true);
add('Short-run and long-run Phillips curve', k => {
  const x = 150, c2 = SRPC.map(([a, b]): XY => [a + 28, b + 42]).filter(p => p[1] < 288);
  return [k.axes(...PHIL), k.curve(SRPC, 'SRPC_1', BLUE), k.curve(c2, 'SRPC_2', BLUE), k.v(x, 'LRPC'),
    k.point([x, yOn(SRPC, x)], 'NRU', 'π_1', false), k.point([x, yOn(c2, x)], '', 'π_2', false)];
}, true);

section(3, '3.4 Economics of inequality and poverty');
add('Lorenz curve', k => lorenz(k, false));
add('Lorenz curve — change in the distribution of income', k => lorenz(k, true));

section(3, '3.5 Demand management — monetary policy');
add('Money market — equilibrium interest rate', k => [k.axes(...MONEY), k.line(DD, 'D_m', BLUE), k.v(170, 'S_m', RED), k.point(E0, 'Q_e', 'i_e', false)], true);
add('Money market — increase in the money supply', k => [k.axes(...MONEY), k.line(DD, 'D_m', BLUE), k.v(150, 'S_m1', RED), k.v(215, 'S_m2', RED),
  k.point([150, at(DD, 150)], 'Q_1', 'i_1', false), k.point([215, at(DD, 215)], 'Q_2', 'i_2', false), k.arrow([[159, 245], [206, 245]])], true);
add('Expansionary monetary policy (AD/AS)', k => policy(k, -60));
add('Contractionary monetary policy (AD/AS)', k => policy(k, 60));

section(3, '3.6 Demand management — fiscal policy');
add('Expansionary fiscal policy — new classical', k => policy(k, -60));
add('Contractionary fiscal policy — new classical', k => policy(k, 60));
add('Expansionary fiscal policy — Keynesian', k => keynesian(k, [[KAD1, 'AD_1', 'Y_1', 'PL_1'], [KAD2, 'AD_2', 'Y_2', 'PL_2']], [[156, 140], [214, 140]]));
add('Contractionary fiscal policy — Keynesian', k => keynesian(k, [[KAD3, 'AD_1', '', 'PL_1'], [KAD2, 'AD_2', 'Y_2', 'PL_2']], [[230, 240], [136, 240]]));
add('Crowding out (loanable funds)', k => shifted(k, 'D', 60, ['Quantity of loanable funds', 'Real interest rate (r)', 'Q', 'r']), true);

section(3, '3.7 Supply-side policies');
add('Supply-side policies — LRAS shifts right', k => lrasShift(k, true));
add('Minimum wage in the labour market', minWage);

// ===== Unit 4 =====
section(4, '4.1 Benefits of international trade');
add('Free trade — imports (world price below domestic)', k => {
  const q1 = xAt(TS, PW), q2 = xAt(TD, PW);
  return [k.axes(...PQ), k.line(TD, 'D_d', BLUE), k.line(TS, 'S_d', RED), k.h(PW, 'S_w'), k.point(ix(TD, TS), '', 'P_d', false),
    k.point([q1, PW], 'Q_1', 'P_w'), k.point([q2, PW], 'Q_2', '', true, false), ...k.gap(q1, q2, 'Imports')];
});
add('Free trade — exports (world price above domestic)', k => {
  const p = 215, q1 = xAt(TD, p), q2 = xAt(TS, p);
  return [k.axes(...PQ), k.line(TD, 'D_d', BLUE), k.line(TS, 'S_d', RED), k.h(p, 'S_w'), k.point(ix(TD, TS), '', 'P_d', false),
    k.point([q1, p], 'Q_1', 'P_w'), k.point([q2, p], 'Q_2', '', true, false), ...k.gap(q1, q2, 'Exports')];
});
add('Comparative advantage — linear PPCs', k => [k.axes('Good X (cloth)', 'Good Y (wheat)', '', ''),
  k.line([[0, 250], [130, 0]], '', BLUE), k.line([[0, 125], [270, 0]], '', RED),
  k.text([48, 196], 'Country A', BLUE), k.text([186, 60], 'Country B', RED), k.ymark(250, '20'), k.ymark(125, '10'), k.xmark(130, '10'), k.xmark(270, '20')], true);

section(4, '4.2 Types of trade protection');
add('Tariff', k => protection(k, 'tariff'));
add('Quota', k => protection(k, 'quota'));
add('Production subsidy', k => {
  const S2 = clip(up(TS, -40)), q1 = xAt(TS, PW), q2 = xAt(S2, PW), q3 = xAt(TD, PW);
  return [k.area([[0, PW], [q2, PW], [q2, PW + 40], [0, PW + 40]], GREEN, 'Government spending on the subsidy'), k.area([[q1, PW], [q2, PW], [q2, PW + 40]], RED, 'Welfare loss'),
    k.axes(...PQ), k.line(TD, 'D_d', BLUE), k.line(TS, 'S_d', RED), k.line(S2, 'S_d + subsidy', ORANGE), k.h(PW, 'S_w'),
    k.point([q1, PW], 'Q_1', 'P_w'), k.point([q2, PW], 'Q_2', '', true, false), k.point([q3, PW], 'Q_3', '', true, false),
    k.point([q2, PW + 40], '', 'P_w + s', false, true)];
});
add('Export subsidy', k => {
  const p = 195, s = 35, d1 = xAt(TD, p), d2 = xAt(TD, p + s), s1 = xAt(TS, p), s2 = xAt(TS, p + s);
  return [k.area([[d2, p], [s2, p], [s2, p + s], [d2, p + s]], GREEN, 'Government spending on the subsidy'),
    k.area([[d2, p], [d1, p], [d2, p + s]], RED, 'Welfare loss'), k.area([[s1, p], [s2, p], [s2, p + s]], RED),
    k.axes(...PQ), k.line(TD, 'D_d', BLUE), k.line(TS, 'S_d', RED), k.h(p, 'S_w'), k.h(p + s, 'S_w + subsidy', ORANGE),
    k.point([d2, p + s], 'Q_1', 'P_w + s'), k.point([d1, p], 'Q_2', 'P_w'),
    k.point([s1, p], 'Q_3', '', true, false), k.point([s2, p + s], 'Q_4', '', true, false)];
});

section(4, '4.5 Exchange rates');
add('Floating exchange rate — equilibrium', k => currency(k));
add('Appreciation — demand for the currency rises', k => shifted(k, 'D', 60, FX));
add('Depreciation — supply of the currency rises', k => shifted(k, 'S', 60, FX));
add('Depreciation and the economy (AD/AS)', k => shifted(k, 'D', 60, MAC, 'AD', 'SRAS'));
add('Fixed exchange rate — central bank intervention', k => {
  const S2 = clip(sx(SS, 60)), D2 = clip(sx(DD, 60));
  return [k.axes(...FX), k.line(DD, 'D_1', BLUE), k.line(D2, 'D_2', BLUE), k.line(SS, 'S_1', RED), k.line(S2, 'S_2', RED),
    k.point(E0, 'Q_1', 'e (fixed)'), k.point(ix(D2, S2), 'Q_2', '', true, false), k.point(ix(DD, S2), '', 'e_2', false, true), k.shift(SS, 60, 0.85), k.shift(DD, 60, 0.1)];
});
add('Managed exchange rate (managed float)', k => currency(k, [
  k.h(200, 'Upper limit', GREEN, 290, { dash: 'dashed' }), k.h(110, 'Lower limit', GREEN, 290, { dash: 'dashed' })]));

section(4, '4.6 Balance of payments');
add('Current account deficit and depreciation', k => shifted(k, 'S', 60, FX), true);
add('J-curve', k => [
  k.line([[40, 20], [40, 285]], '', INK, { arrowEnd: true }), k.line([[40, 150], [345, 150]], '', INK, { arrowEnd: true }),
  k.text([4, 296], 'Current account balance', INK, 16), k.text([322, 126], 'Time', INK, 16),
  k.text([48, 262], 'Surplus (+)', GREY), k.text([48, 30], 'Deficit (−)', GREY),
  k.curve([[70, 122], [110, 88], [150, 76], [200, 102], [250, 172], [305, 250]], '', BLUE),
  k.line([[70, 150], [70, 122]], '', GREY, { dash: 'dashed', width: 1.25 }), k.text([52, 160], 'Depreciation', GREY, 12)], true);

section(4, '4.9 Barriers to economic growth and development');
add('Poverty cycle', k => {
  const arc = (c: XY[]) => k.curve(c, '', GREY, { arrowEnd: true, width: 1.5 });
  return [k.ctext([200, 272], 'Low income', INK, 15), k.ctext([335, 150], 'Low savings', INK, 15),
    k.ctext([200, 28], 'Low investment', INK, 15), k.ctext([65, 150], 'Low productivity', INK, 15),
    arc([[254, 266], [308, 232], [334, 172]]), arc([[334, 128], [308, 66], [270, 34]]),
    arc([[130, 34], [92, 66], [66, 128]]), arc([[66, 172], [92, 232], [146, 266]])];
});
