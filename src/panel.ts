import type { AxesShape, Doc, Shape } from './types';
import { riders, rescale } from './geometry';
import { S, commit, duplicateSel, emit, group, isGroup, on, openDoc, pristine, removeSel, reorder, replaceDoc, selected, setMode, ungroup } from './state';
import { emptyAxes } from './templates';
import { FONTS, dashArray } from './render';
import { buildSvg, copyPng, download, fileBase, fontCss, pdfIsVector, render, svgDataUrl, type ExportOpts, type Format } from './exporter';
import { glide, h, icons, toast } from './ui';

const baseTitle = document.title;

const PALETTE = ['#0f172a', '#64748b', '#dc2626', '#ea580c', '#ca8a04', '#16a34a', '#0d9488', '#2563eb', '#7c3aed', '#db2777'];
const NAMES: Record<Shape['type'], string> = {
  axes: 'Axes', line: 'Line', curve: 'Curve', point: 'Point', text: 'Text', rect: 'Rectangle', ellipse: 'Ellipse', area: 'Shaded area', pen: 'Freehand',
};
type Rec = Record<string, any>;

// ---- controls ----

const row = (label: string, ctl: Node) => h('div', { class: 'row' }, h('span', { class: 'lab' }, label), ctl);
/** A small "i" that shows a note while hovered or focused. */
const info = (html: string) => h('span', { class: 'info', tabIndex: 0, role: 'note', 'aria-label': 'More information' }, 'i', h('span', { class: 'note', html }));
const section = (title: string, ...rows: (Node | null | false | undefined)[]) =>
  h('section', {}, h('h3', {}, title), ...rows);
/** A section whose title carries an info note. */
const noted = (title: string, note: string, ...rows: (Node | null | false | undefined)[]) =>
  h('section', {}, h('h3', {}, title, info(note)), ...rows);

/** Binds controls to a set of objects (selected shapes, the document, or the new-shape defaults). */
function binder(targets: Rec[], syncDefaults: boolean) {
  const has = (k: string) => targets.some(t => k in t);
  const get = (k: string) => targets.find(t => k in t)?.[k];
  const set = (k: string, v: unknown, done = true) => {
    for (const t of targets) if (k in t) t[k] = v;
    if (syncDefaults && k in S.defaults && v !== 'none') (S.defaults as Rec)[k] = v;
    emit('draw');
    if (done) commit();
  };
  return { has, get, set };
}
type B = ReturnType<typeof binder>;

const text = (b: B, k: string, placeholder = '') =>
  h('input', {
    type: 'text', value: b.get(k) ?? '', placeholder, spellcheck: false,
    oninput: (e: Event) => b.set(k, (e.target as HTMLInputElement).value, false),
    onchange: () => commit(),
  });

function seg(opts: [unknown, string][], get: () => unknown, set: (v: any) => void, html = false) {
  const wrap = h('div', { class: 'seg' });
  const sync = () => [...wrap.children].forEach((c, i) => c.classList.toggle('on', opts[i][0] === get()));
  for (const [v, label] of opts)
    wrap.append(h('button', { type: 'button', [html ? 'html' : 'textContent']: label, onclick: () => { set(v); sync(); } }));
  sync();
  return wrap;
}
const bseg = (b: B, k: string, opts: [unknown, string][], html = false) => seg(opts, () => b.get(k), v => b.set(k, v), html);

const toggle = (b: B, k: string) =>
  h('label', { class: 'switch' },
    h('input', { type: 'checkbox', checked: !!b.get(k), onchange: (e: Event) => b.set(k, (e.target as HTMLInputElement).checked) }),
    h('i', {}));

/** A row of on/off chips, e.g. Bold / Italic. */
function chips(b: B, items: [string, string, string?][]) {
  const wrap = h('div', { class: 'seg' });
  for (const [k, label, cls] of items) {
    const btn = h('button', { type: 'button', class: (b.get(k) ? 'on ' : '') + (cls ?? ''), textContent: label, onclick: () => { b.set(k, !b.get(k)); btn.classList.toggle('on', !!b.get(k)); } });
    wrap.append(btn);
  }
  return wrap;
}

// ---- colour picker (the browser's own one looks out of place and differs everywhere) ----
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
function toHsv(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  const hue = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [hue * 60, max ? d / max : 0, max];
}
function toHex(hue: number, sat: number, val: number): string {
  const f = (n: number) => { const k = (n + hue / 60) % 6; return Math.round((val - val * sat * Math.max(0, Math.min(k, 4 - k, 1))) * 255).toString(16).padStart(2, '0'); };
  return `#${f(5)}${f(3)}${f(1)}`;
}
function openPicker(anchor: HTMLElement, start: string, pick: (c: string, done: boolean) => void) {
  document.querySelector('.picker')?.remove();
  let [hue, sat, val] = toHsv(/^#[0-9a-f]{6}$/i.test(start) ? start : '#2563eb');
  const knob = h('i', {}), sq = h('div', { class: 'pk-sv' }, knob);
  const slider = h('input', { type: 'range', class: 'pk-hue', min: 0, max: 359, 'aria-label': 'Hue' });
  const chip = h('i', { class: 'pk-chip' }), hex = h('input', { type: 'text', class: 'pk-hex', maxLength: 7, spellcheck: false, 'aria-label': 'Hex colour' });
  const take = (c: string) => { [hue, sat, val] = toHsv(c); paint(); pick(now(), true); };
  // the pipette: any pixel on screen where the browser can do that, otherwise a colour from the diagram
  const pipette = h('button', {
    type: 'button', class: 'icon pk-pip', html: icons.pipette, title: 'Pick a colour from the screen', 'aria-label': 'Pick a colour from the screen',
    onclick: async () => {
      const Dropper = (window as unknown as { EyeDropper?: new () => { open(): Promise<{ sRGBHex: string }> } }).EyeDropper;
      if (Dropper) {
        try { const c = (await new Dropper().open()).sRGBHex; if (/^#[0-9a-f]{6}$/i.test(c)) take(c); } catch { /* cancelled */ }
        return;
      }
      toast('Click a line or shaded area on your diagram to take its colour');
      pop.classList.add('picking');
      window.addEventListener('pointerdown', e => {
        pop.classList.remove('picking');
        const t = e.target as Element;
        if (pop.contains(t) || !t.closest?.('#shapes')) return;
        e.stopPropagation(); e.preventDefault();
        const g = t.closest('[data-id]'), src = g?.querySelector('[fill^="#"], [stroke^="#"]');
        const c = src?.getAttribute('fill')?.startsWith('#') ? src.getAttribute('fill')! : src?.getAttribute('stroke');
        if (c && /^#[0-9a-f]{6}$/i.test(c)) take(c);
      }, { capture: true, once: true });
    },
  });
  const pop = h('div', { class: 'picker', role: 'dialog', 'aria-label': 'Custom colour' }, sq, slider, h('div', { class: 'pk-row' }, pipette, chip, hex));
  const now = () => toHex(hue, sat, val);
  const paint = () => {
    sq.style.backgroundColor = `hsl(${hue} 100% 50%)`;
    knob.style.left = `${sat * 100}%`; knob.style.top = `${(1 - val) * 100}%`;
    knob.style.background = chip.style.background = now();
    slider.value = String(Math.round(hue));
    if (document.activeElement !== hex) hex.value = now().toUpperCase();
  };
  const onSv = (e: PointerEvent) => {
    const r = sq.getBoundingClientRect();
    sat = clamp01((e.clientX - r.left) / r.width); val = 1 - clamp01((e.clientY - r.top) / r.height);
    paint(); pick(now(), false);
  };
  sq.addEventListener('pointerdown', e => { e.preventDefault(); sq.setPointerCapture(e.pointerId); onSv(e); sq.onpointermove = onSv; });
  sq.addEventListener('pointerup', () => { sq.onpointermove = null; pick(now(), true); });
  slider.oninput = () => { hue = +slider.value; paint(); pick(now(), false); };
  slider.onchange = () => pick(now(), true);
  hex.oninput = () => {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex.value.trim());
    if (!m) return;
    [hue, sat, val] = toHsv(`#${m[1]}`); paint(); pick(now(), false);
  };
  hex.onchange = () => { pick(now(), true); paint(); };
  hex.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') close(); };
  const close = () => { pop.remove(); window.removeEventListener('pointerdown', away, true); window.removeEventListener('keydown', esc, true); };
  const away = (e: Event) => { if (!pop.classList.contains('picking') && !pop.contains(e.target as Node) && !anchor.contains(e.target as Node)) close(); };
  const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.body.append(pop);
  // open under the swatch, or above it when there is no room below
  const r = anchor.getBoundingClientRect(), w = pop.offsetWidth, ph = pop.offsetHeight;
  pop.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.right - w + 4))}px`;
  pop.style.top = `${r.bottom + 8 + ph > innerHeight - 8 ? Math.max(8, r.top - ph - 8) : r.bottom + 8}px`;
  paint();
  window.addEventListener('pointerdown', away, true);
  window.addEventListener('keydown', esc, true);
}

function color(b: B, k: string, none = false) {
  const wrap = h('div', { class: 'swatches' });
  const custom = h('button', {
    type: 'button', class: 'sw custom', title: 'Custom colour', 'aria-label': 'Custom colour',
    onclick: () => openPicker(custom, String(b.get(k)), (c, done) => { b.set(k, c, done); sync(); }),
  });
  const sync = () => {
    const cur = b.get(k);
    wrap.querySelectorAll<HTMLElement>('[data-c]').forEach(e => e.classList.toggle('on', e.dataset.c === cur));
    custom.classList.toggle('on', cur !== 'none' && !PALETTE.includes(cur));
  };
  const pick = (c: string) => { b.set(k, c); sync(); };
  if (none) wrap.append(h('button', { type: 'button', class: 'sw none', 'data-c': 'none', title: 'None', onclick: () => pick('none') }));
  for (const c of PALETTE) wrap.append(h('button', { type: 'button', class: 'sw', style: `background:${c}`, 'data-c': c, onclick: () => pick(c) }));
  wrap.append(custom);
  sync();
  return wrap;
}

const range = (b: B, k: string, min: number, max: number, step: number) =>
  h('input', {
    type: 'range', min, max, step, value: b.get(k),
    oninput: (e: Event) => b.set(k, +(e.target as HTMLInputElement).value, false),
    onchange: () => commit(),
  });

function stepper(b: B, k: string, min: number, max: number) {
  const out = h('span', { class: 'num' }, String(b.get(k)));
  const bump = (d: number) => { const v = Math.max(min, Math.min(max, (b.get(k) as number) + d)); b.set(k, v); out.textContent = String(v); };
  return h('div', { class: 'stepper' },
    h('button', { type: 'button', textContent: '−', onclick: () => bump(-1) }), out,
    h('button', { type: 'button', textContent: '+', onclick: () => bump(1) }));
}

const dashIcon = (d: Parameters<typeof dashArray>[0]) =>
  `<svg viewBox="0 0 30 8"><path d="M2 4h26" stroke-width="2" stroke-dasharray="${dashArray(d, 2) ?? ''}" stroke-linecap="${d === 'dotted' || d === 'dashdot' ? 'round' : 'butt'}"/></svg>`;

function styleRows(b: B, forDefaults = false, textOnly = false): (Node | false)[] {
  const fillable = b.has('fill');
  return [
    b.has('stroke') && row('Colour', color(b, 'stroke')),
    b.has('width') && !textOnly && row('Thickness', bseg(b, 'width', [...(fillable && !forDefaults ? [[0, '0'] as [number, string]] : []), [1, '1'], [1.25, '1¼'], [2, '2'], [3, '3'], [4, '4']])),
    b.has('dash') && !textOnly && row('Line style', bseg(b, 'dash', [['solid', dashIcon('solid')], ['dashed', dashIcon('dashed')], ['dotted', dashIcon('dotted')], ['dashdot', dashIcon('dashdot')]], true)),
    b.has('arrowStart') && row('Arrowheads', chips(b, [['arrowStart', 'Start'], ['arrowEnd', 'End']])),
    fillable && !forDefaults && row('Fill', color(b, 'fill', true)),
    fillable && row(forDefaults ? 'Fill opacity' : 'Opacity', range(b, 'fillOpacity', 0.05, 1, 0.05)),
    b.has('pattern') && row('Shading', bseg(b, 'pattern', [['solid', 'Solid'], ['lines', 'Lines'], ['cross', 'Cross']])),
    b.has('fontSize') && row('Text size', stepper(b, 'fontSize', 8, 48)),
    b.has('fontSize') && !forDefaults && row('Text style', chips(b, [['bold', 'B', 'bold'], ['italic', 'I', 'italic']])),
  ];
}

type Area = Extract<Shape, { type: 'area' }>;
/** Two pictured choices for an area's label: written on the diagram, or listed in a colour key. */
function labelChoice(areas: Area[]) {
  const c = areas[0].fill;
  const pics = {
    inside: `<svg viewBox="0 0 64 38"><path d="M8 33V5M8 33h50" class="ax"/><path d="M14 9l34 20M14 29l34-20" class="ln"/><path d="M8 19h23L14 9H8z" fill="${c}" fill-opacity=".3"/><text x="19" y="18">Abc</text></svg>`,
    legend: `<svg viewBox="0 0 64 38"><path d="M8 25V3M8 25h50" class="ax"/><path d="M14 6l30 16M14 22l30-16" class="ln"/><path d="M8 14h21L14 6H8z" fill="${c}" fill-opacity=".3"/><rect x="9" y="29.500" width="7" height="7" rx="1.500" fill="${c}" fill-opacity=".45" stroke="${c}"/><text x="20" y="36">Abc</text></svg>`,
  };
  const all = S.doc.shapes.filter((s): s is Area => s.type === 'area' && !!s.label);
  const apply = (list: Area[], v: 'inside' | 'legend') => {
    // a position dragged in one style makes no sense in the other
    for (const s of list) if ((s.labelMode === 'legend') !== (v === 'legend')) { s.labelMode = v; if (s.off) delete s.off.label; }
    emit('draw'); commit(); sync();
  };
  const now = () => (areas[0].labelMode === 'legend' ? 'legend' : 'inside');
  const btns = ([['inside', 'Text on the diagram'], ['legend', 'Colour key']] as const).map(([v, name]) =>
    h('button', { type: 'button', html: `${pics[v]}<span>${name}</span>`, onclick: () => apply(areas, v) }));
  const sync = () => btns.forEach((x, i) => x.classList.toggle('on', (i ? 'legend' : 'inside') === now()));
  sync();
  return h('div', { class: 'choice-wrap' },
    h('span', { class: 'lab' }, 'Show the label as'),
    h('div', { class: 'choice' }, ...btns),
    all.length > areas.length && h('button', { type: 'button', class: 'link', textContent: 'Use this for every shaded area', onclick: () => apply(all, now()) }));
}

/** "Highest number" and "step" for one axis; filling in the first suggests a tidy step. */
function scale(axis: 'x' | 'y') {
  const axes = selected().filter(s => s.type === 'axes') as Rec[];
  const field = (k: string, placeholder: string) => {
    const el = h('input', { type: 'text', inputMode: 'decimal', placeholder, value: axes[0][k] ?? '', 'aria-label': `${axis.toUpperCase()} axis ${placeholder}` });
    // what is plotted on the axes keeps its values while the highest number is retyped: each keystroke starts again from how things stood
    let was: { s: Rec; max: number; riders: Shape[] }[] | null = null;
    el.oninput = () => {
      const v = parseFloat(el.value.replace(',', '.'));
      if (k.endsWith('Max')) {
        was ??= axes.filter(s => !s.loose && s[k] > 0 && s[`${axis}Step`] > 0).map(s => ({ s, max: s[k], riders: structuredClone(riders(S.doc, s as AxesShape)) }));
        for (const w of was)
          for (const o of w.riders) {
            const r = S.doc.shapes.find(q => q.id === o.id);
            if (!r) continue;
            Object.assign(r, structuredClone(o));
            if (v > 0) rescale(r, w.s as AxesShape, axis, w.max, v);
          }
      }
      for (const s of axes) s[k] = v > 0 ? v : undefined;
      if (k.endsWith('Max') && v > 0 && !axes[0][`${axis}Step`]) {
        // 1, 2 or 5 times a power of ten, giving at most eight numbers
        const p = 10 ** Math.floor(Math.log10(v / 8)), step = [1, 2, 5, 10].map(m => m * p).find(t => v / t <= 8)!;
        for (const s of axes) s[`${axis}Step`] = step;
        stepEl.value = String(step);
      }
      emit('draw');
    };
    el.onchange = () => { was = null; commit(); };
    return el;
  };
  const stepEl = field(`${axis}Step`, 'step');
  return h('div', { class: 'pair' }, field(`${axis}Max`, 'up to'), stepEl);
}

/** Width × height of the selected figures. Typing a size keeps each figure centred where it is. */
function size(figs: Rec[]) {
  const field = (k: 'w' | 'h') => {
    const el = h('input', { type: 'text', inputMode: 'decimal', value: String(Math.round(figs[0][k])), 'aria-label': k === 'w' ? 'Width' : 'Height' });
    el.oninput = () => {
      const v = parseFloat(el.value.replace(',', '.'));
      if (!(v > 0)) return;
      for (const s of figs) {
        const cx = s.x + s.w / 2, cy = s.y + s.h / 2;
        s[k] = v;
        if (s.square) s.w = s.h = v;
        s.x = cx - s.w / 2; s.y = cy - s.h / 2;
      }
      const other = k === 'w' ? hEl : wEl;
      if (figs[0].square && other) other.value = String(Math.round(v));
      emit('draw');
    };
    el.onchange = () => commit();
    return el;
  };
  const wEl: HTMLInputElement = field('w'), hEl: HTMLInputElement = field('h');
  return h('div', { class: 'pair' }, wEl, hEl);
}
/** Equal sides: a square or a circle, and it stays one while it is resized. */
function equal(figs: Rec[]) {
  const box = h('input', {
    type: 'checkbox', checked: figs.every(s => s.square),
    onchange: () => {
      for (const s of figs) {
        s.square = box.checked || undefined;
        if (!box.checked) continue;
        const cx = s.x + s.w / 2, cy = s.y + s.h / 2, m = Math.max(s.w, s.h);
        s.w = s.h = m; s.x = cx - m / 2; s.y = cy - m / 2;
      }
      commit(); emit('draw'); emit('panel');
    },
  });
  return h('label', { class: 'switch' }, box, h('i', {}));
}

// ---- body: changes with the selection ----

function body(): Node[] {
  const shapes = selected();
  const out: Node[] = [];
  const LABELS = 'Type <code>P_1</code> for P<sub>1</sub>, <code>x^2</code> for x<sup>2</sup> and <code>Q_{d 1}</code> to group several characters. Double-click any label on the canvas to edit it, and drag it to move it.';

  if (!shapes.length) {
    const d = binder([S.doc as unknown as Rec], false);
    out.push(noted('Canvas', 'Scroll to move around and pinch or ⌘-scroll to zoom. The grid is only a drawing aid — it is left out of exports unless you ask for it.',
      row('Grid', toggle(d, 'grid')),
      row('Grid size', bseg(d, 'gridSize', [[10, '10'], [20, '20'], [40, '40']])),
      row('Font', h('select', { onchange: (e: Event) => d.set('font', (e.target as HTMLSelectElement).value) },
        ...Object.entries(FONTS).map(([k, f]) => h('option', { value: k, selected: S.doc.font === k }, f.name)))),
    ));
    const snapTo = row('Snap to', chips(d, [['snapGrid', 'Grid'], ['snapObjects', 'Shapes']]));
    snapTo.classList.toggle('off', !S.doc.magnet);
    out.push(noted('Magnet', 'Catches intersections, end points and midpoints, and lines new points up with the ones already there — same Q, same P. Hold <code>Alt</code> to pause it while dragging, or press <code>M</code> to switch it off.',
      row('Snapping', h('label', { class: 'switch' },
        h('input', { type: 'checkbox', checked: S.doc.magnet, onchange: (e: Event) => { d.set('magnet', (e.target as HTMLInputElement).checked); emit('panel'); } }), h('i', {}))),
      snapTo));
    out.push(noted('New shapes', 'The style the next shape you draw starts with. ' + LABELS, ...styleRows(binder([S.defaults as Rec], false), true)));
    return out;
  }

  // figures drawn before they could hold text get an empty one, so the controls below find it
  const figs = shapes.filter(s => s.type === 'rect' || s.type === 'ellipse') as unknown as Rec[], figure = figs.length === shapes.length;
  for (const s of figs) s.label ??= '';
  const b = binder(shapes as unknown as Rec[], true);
  const types = new Set(shapes.map(s => s.type));
  const only = types.size === 1 ? shapes[0].type : null;
  const title = isGroup() ? 'Group' : shapes.length > 1 ? `${shapes.length} ${only ? NAMES[only].toLowerCase() + 's' : 'shapes'}` : NAMES[shapes[0].type];

  if (only === 'axes')
    out.push(noted(title, 'New points on these axes are named from the markers: P<sub>1</sub>, Q<sub>1</sub>, P<sub>2</sub>… To number an axis, give it the highest number and the step between numbers — points you plot then line up with them.<br><br><b>Drawing</b> — <b>Follows axes</b>: move or stretch the axes, or change their numbers, and everything drawn on them goes along. <b>Stays put</b>: only the axes change. ' + LABELS,
      row('X-axis title', text(b, 'xLabel')), row('Y-axis title', text(b, 'yLabel')), row('Origin', text(b, 'origin', 'none')),
      row('X markers', text(b, 'xTick')), row('Y markers', text(b, 'yTick')),
      row('Numbers on X', scale('x')), row('Numbers on Y', scale('y')),
      row('Titles', seg([['ends', 'At the ends'], ['along', 'Along the axes']], () => (shapes[0] as Rec).titles ?? 'ends', v => {
        // a title dragged into place for one layout would be lost in the other
        for (const s of shapes as Rec[]) { s.titles = v; if (s.off) { delete s.off.xLabel; delete s.off.yLabel; } }
        emit('draw'); commit();
      })),
      row('Drawing', seg([[false, 'Follows axes'], [true, 'Stays put']], () => !!(shapes[0] as Rec).loose, v => { for (const s of shapes as Rec[]) s.loose = v || undefined; emit('draw'); commit(); }))));
  else if (only === 'point')
    out.push(noted(title, 'The dashed lines drop to the axes this point sits on, with a label at each end. Drag the point: it catches on intersections. ' + LABELS,
      row('Label', text(b, 'label', 'e.g. E')),
      row('Line to X axis', toggle(b, 'dropX')), row('X-axis label', text(b, 'xLabel', 'e.g. Q_1')),
      row('Line to Y axis', toggle(b, 'dropY')), row('Y-axis label', text(b, 'yLabel', 'e.g. P_1')),
      row('Dot', bseg(b, 'r', [[0, 'None'], [2.5, 'S'], [3.5, 'M'], [5, 'L']]))));
  else if (only === 'text')
    out.push(noted(title, LABELS, row('Text', text(b, 'text'))));
  else if (only && b.has('label') && !b.has('dropX'))
    out.push(noted(title, (only === 'curve' ? 'Drag the round handles to reshape the curve. Alt-click the curve to add a point, Alt-click a handle to remove it. ' : only === 'area' ? 'Name the area, then pick how the name is shown. <b>Text on the diagram</b> writes it on the area: drag the text wherever it reads best, and once it leaves the area a pointer line follows it. <b>Colour key</b> lists a square of the colour with the name under the axes. ' : figure ? 'Double-click inside the figure to write in it. <b>Equal sides</b> makes it a square or a circle and keeps it one; holding <code>Shift</code> while dragging does the same once. Typing a size keeps the figure centred. ' : '') + LABELS,
      row(figure ? 'Text' : 'Label', text(b, 'label', figure ? 'Text inside' : only === 'area' ? 'e.g. Welfare loss' : 'e.g. D_1')),
      figure && row('Size', size(figs)), figure && row('Equal sides', equal(figs)),
      only === 'area' && labelChoice(shapes.filter(s => s.type === 'area')),
      b.has('labelAt') && row('Label at', bseg(b, 'labelAt', [['start', 'Start'], ['end', 'End']]))));
  else out.push(h('section', {}, h('h3', {}, title)));

  out.push(section('Style', ...styleRows(b, false, only === 'text')));
  out.push(h('section', {},
    h('div', { class: 'actions' },
      isGroup() ? h('button', { type: 'button', html: icons.ungroup, 'data-tip': 'Ungroup  ⇧⌘G', onclick: ungroup })
        : shapes.length > 1 ? h('button', { type: 'button', html: icons.group, 'data-tip': 'Group  ⌘G', onclick: group }) : null,
      h('button', { type: 'button', html: icons.front, 'data-tip': 'Bring to front', onclick: () => reorder('front') }),
      h('button', { type: 'button', html: icons.back, 'data-tip': 'Send to back', onclick: () => reorder('back') }),
      h('button', { type: 'button', html: icons.copy, 'data-tip': 'Duplicate  ⌘D', onclick: duplicateSel }),
      h('button', { type: 'button', class: 'danger', html: icons.trash, 'data-tip': 'Delete  ⌫', onclick: removeSel }))));
  return out;
}

// ---- export dialog ----

const opts: ExportOpts = { scale: 2, transparent: false, grid: false, title: false, padding: 24 };
let fmt: Format = 'png';

export function openExport() {
  if (document.querySelector('.modal-bg')) return;
  const img = h('img', { alt: 'Export preview' });
  const preview = h('div', { class: 'preview' }, img);
  const dim = h('div', { class: 'dim' });
  const go = h('button', { type: 'button', class: 'primary big' });
  const scaleRow = row('Resolution', seg([[1, '1×'], [2, '2×'], [3, '3×'], [4, '4×']], () => opts.scale, v => { opts.scale = v; refresh(); }));
  const bgRow = row('Transparent background', sw('transparent'));

  function sw(k: 'transparent' | 'grid' | 'title') {
    return h('label', { class: 'switch' },
      h('input', { type: 'checkbox', checked: opts[k], onchange: (e: Event) => { opts[k] = (e.target as HTMLInputElement).checked; refresh(); } }), h('i', {}));
  }
  let css = '', size = [1, 1];
  // percentage max-heights are unreliable inside the dialog's grid, so the picture is sized to its box in code
  const fitPreview = () => {
    const r = preview.getBoundingClientRect(), k = Math.min((r.width - 48) / size[0], (r.height - 48) / size[1], 2);
    if (k > 0) { img.style.width = `${size[0] * k}px`; img.style.height = `${size[1] * k}px`; }
  };
  const watcher = new ResizeObserver(fitPreview);
  watcher.observe(preview);
  fontCss(S.doc).then(c => { css = c; if (c) refresh(); });
  function refresh() {
    const vector = fmt === 'svg' || (fmt === 'pdf' && pdfIsVector(S.doc));
    const b = buildSvg(S.doc, { ...opts, transparent: fmt === 'jpg' ? false : opts.transparent }, css);
    b.dispose();
    img.src = svgDataUrl(b.text);
    size = [b.w, b.h];
    fitPreview();
    preview.classList.toggle('checker', opts.transparent && fmt !== 'jpg');
    dim.textContent = vector ? `${b.w} × ${b.h} pt · vector, sharp at any size` : `${Math.round(b.w * opts.scale)} × ${Math.round(b.h * opts.scale)} px`;
    go.innerHTML = `${icons.download}<span>Download ${fmt.toUpperCase()}</span>`;
    scaleRow.classList.toggle('off', fmt === 'svg' || fmt === 'pdf');
    bgRow.classList.toggle('off', fmt === 'jpg');
  }
  const close = () => { watcher.disconnect(); bg.classList.remove('show'); window.removeEventListener('keydown', onKey, true); setTimeout(() => bg.remove(), 160); };
  const onKey = (e: KeyboardEvent) => { e.stopPropagation(); if (e.key === 'Escape') close(); if (e.key === 'Enter') go.click(); };

  go.onclick = async () => {
    go.disabled = true;
    try {
      const r = await render(S.doc, fmt, opts);
      download(r.blob, `${fileBase(S.doc)}.${r.ext}`);
      if (r.ext !== fmt) toast(`This browser can't write ${fmt.toUpperCase()} — saved as PNG instead`);
      close();
    } catch (err) { toast((err as Error).message || 'Export failed'); }
    go.disabled = false;
  };
  const copy = h('button', {
    type: 'button', class: 'ghost big', textContent: 'Copy image',
    onclick: async () => {
      try { await copyPng(S.doc, opts); toast('Copied — paste it into your document'); close(); }
      catch { toast('Copying images is blocked in this browser — download instead'); }
    },
  });

  const bg = h('div', { class: 'modal-bg', onpointerdown: (e: Event) => { if (e.target === bg) close(); } },
    h('div', { class: 'modal', role: 'dialog', 'aria-label': 'Export' },
      h('div', { class: 'modal-left' }, preview, dim),
      h('div', { class: 'modal-right' },
        h('div', { class: 'modal-head' }, h('h2', {}, 'Export'), h('button', { type: 'button', class: 'icon', html: icons.close, onclick: close, 'aria-label': 'Close' })),
        h('div', { class: 'lab' }, 'Format'),
        seg([['png', 'PNG'], ['jpg', 'JPG'], ['webp', 'WebP'], ['svg', 'SVG'], ['pdf', 'PDF']], () => fmt, v => { fmt = v; refresh(); }),
        scaleRow, bgRow, row('Include title', sw('title')), row('Include grid', sw('grid')),
        h('div', { class: 'grow' }), go, copy)));
  document.body.append(bg);
  window.addEventListener('keydown', onKey, true);
  refresh();
  requestAnimationFrame(() => bg.classList.add('show'));
}

// ---- panel shell ----

export function initPanel(root: HTMLElement, api: { fit: () => void }) {
  const name = h('input', {
    class: 'name', type: 'text', value: S.doc.name, spellcheck: false, 'aria-label': 'Diagram name',
    oninput: () => { S.doc.name = name.value; document.title = `${name.value || 'Untitled'} · Econ Diagrams`; },
    onchange: () => commit(),
  });
  const bodyEl = h('div', { class: 'p-body' });
  const file = h('input', {
    type: 'file', accept: '.json,application/json', hidden: true,
    onchange: async () => {
      const f = file.files?.[0];
      file.value = '';
      if (!f) return;
      try {
        const d = JSON.parse(await f.text()) as Doc;
        if (!Array.isArray(d.shapes)) throw new Error();
        // an untouched canvas is simply filled in; anything else is kept and the file opens beside it
        if (pristine()) replaceDoc(d); else openDoc(d);
        api.fit();
      } catch { toast("That file isn't a saved diagram"); }
    },
  });
  // Draw is the editor; Learn sets questions and marks what is drawn
  const mode = seg([['draw', 'Draw'], ['learn', 'Learn']], () => S.mode, v => setMode(v as 'draw' | 'learn'));
  mode.classList.add('mode');
  on('mode', () => { mode.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', (i === 1) === (S.mode === 'learn'))); api.fit(); });
  root.append(
    h('div', { class: 'p-head' },
      mode,
      h('button', { type: 'button', class: 'icon p-toggle', html: icons.sliders, 'aria-label': 'Show or hide the settings', onclick: () => {
        // the card glides to its new size, and what it reveals fades in
        glide(root, () => { root.classList.toggle('shut'); api.fit(); });
        if (!root.classList.contains('shut')) for (const el of root.querySelectorAll('.p-body, .p-foot')) el.animate?.([{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1 }], { duration: 240 });
      } }),
      name,
      h('button', { type: 'button', class: 'primary', html: `${icons.download}<span>Export</span>`, 'data-tip': 'Export  ⌘E', onclick: openExport })),
    bodyEl,
    h('div', { class: 'p-foot' },
      h('div', { class: 'files' },
        h('button', { type: 'button', textContent: 'New', onclick: () => openDoc({ shapes: emptyAxes(0, 300) }) }),
        h('button', { type: 'button', textContent: 'Open', onclick: () => file.click() }),
        h('button', { type: 'button', textContent: 'Save', onclick: () => download(new Blob([JSON.stringify(S.doc)], { type: 'application/json' }), `${fileBase(S.doc)}.json`) })),
      file));

  const refresh = () => {
    bodyEl.replaceChildren(...body());
    if (document.activeElement !== name) name.value = S.doc.name;
    // a named diagram names the tab; otherwise the page keeps the title search engines index
    document.title = S.doc.name && S.doc.name !== 'Untitled diagram' ? `${S.doc.name} · Econ Diagrams` : baseTitle;
  };
  on('panel', refresh);
  on('docs', refresh);
  // on small screens the settings start folded away so the canvas gets the room
  if (innerWidth <= 900) root.classList.add('shut');
  refresh();
}
