import type { Doc } from './types';
import { el, fontFamily, renderShape } from './render';
import latin from '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?url';
import latinExt from '@fontsource-variable/inter/files/inter-latin-ext-wght-normal.woff2?url';
import greek from '@fontsource-variable/inter/files/inter-greek-wght-normal.woff2?url';
import cyrillic from '@fontsource-variable/inter/files/inter-cyrillic-wght-normal.woff2?url';

export type Format = 'png' | 'jpg' | 'webp' | 'svg' | 'pdf';
export interface ExportOpts { scale: number; transparent: boolean; grid: boolean; title: boolean; padding: number }

const MIME = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' } as const;

// An exported SVG/PNG cannot see the page's web fonts, so the font file is inlined as a data URL.
const SUBSETS: [string, string, RegExp | null][] = [
  [latin, 'U+0000-00FF,U+0131,U+0152-0153,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215', null],
  [latinExt, 'U+0100-02BA,U+1E00-1E9F,U+20A0-20AB,U+20AD-20C0,U+2113', /[\u0100-\u02ba\u1e00-\u1e9f]/],
  [greek, 'U+0370-03FF', /[\u0370-\u03ff]/],
  [cyrillic, 'U+0400-045F,U+0490-0491,U+2116', /[\u0400-\u04ff]/],
];
const fontData = new Map<string, Promise<string>>();
const asDataUrl = (blob: Blob) => new Promise<string>(res => { const r = new FileReader(); r.onload = () => res(r.result as string); r.readAsDataURL(blob); });
const loadFont = (url: string) => {
  if (!fontData.has(url)) fontData.set(url, fetch(url).then(r => r.blob()).then(asDataUrl));
  return fontData.get(url)!;
};
/** @font-face rules for the fonts this document needs embedded ('' when it uses a system font). */
export async function fontCss(doc: Doc): Promise<string> {
  if (doc.font !== 'inter') return '';
  const text = JSON.stringify(doc.shapes) + doc.name;
  const need = SUBSETS.filter(s => !s[2] || s[2].test(text));
  const urls = await Promise.all(need.map(s => loadFont(s[0])));
  return need.map((s, i) => `@font-face{font-family:'Inter Variable';font-style:normal;font-weight:100 900;src:url(${urls[i]}) format('woff2');unicode-range:${s[1]};}`).join('');
}

/** Renders the document into a standalone SVG cropped to its content. */
export function buildSvg(doc: Doc, o: ExportOpts, css = ''): { svg: SVGSVGElement; text: string; w: number; h: number; dispose: () => void } {
  const svg = el('svg', { xmlns: 'http://www.w3.org/2000/svg', 'font-family': fontFamily(doc) });
  const g = el('g');
  for (const s of doc.shapes) g.appendChild(renderShape(s, doc, false));
  svg.appendChild(g);
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:-99999px;top:0;visibility:hidden';
  host.appendChild(svg);
  document.body.appendChild(host);

  let b = g.getBBox();
  if (!b.width && !b.height) b = new DOMRect(0, 0, 360, 240);
  let x = Math.floor(b.x - o.padding), y = Math.floor(b.y - o.padding);
  let w = Math.ceil(b.width + o.padding * 2), h = Math.ceil(b.height + o.padding * 2);

  if (o.title && doc.name.trim()) {
    const t = el('text', { x: x + w / 2, y: y - 6, 'text-anchor': 'middle', 'font-size': 18, 'font-weight': 'bold', fill: '#0f172a' });
    t.textContent = doc.name.trim();
    svg.appendChild(t);
    const tw = t.getComputedTextLength() + o.padding * 2;
    if (tw > w) { x -= (tw - w) / 2; w = Math.ceil(tw); }
    y -= 34; h += 34;
    t.setAttribute('x', String(x + w / 2));
  }
  const back: SVGElement[] = [];
  if (!o.transparent) back.push(el('rect', { x, y, width: w, height: h, fill: '#ffffff' }));
  if (o.grid) {
    const G = doc.gridSize;
    let minor = '', major = '';
    for (let gx = Math.ceil(x / G) * G; gx <= x + w; gx += G) {
      const seg = `M${gx},${y}v${h}`;
      if (Math.round(gx / G) % 5 === 0) major += seg; else minor += seg;
    }
    for (let gy = Math.ceil(y / G) * G; gy <= y + h; gy += G) {
      const seg = `M${x},${gy}h${w}`;
      if (Math.round(gy / G) % 5 === 0) major += seg; else minor += seg;
    }
    back.push(el('path', { d: minor, stroke: '#e8eef7', 'stroke-width': 1, fill: 'none' }));
    back.push(el('path', { d: major, stroke: '#d3deee', 'stroke-width': 1, fill: 'none' }));
  }
  svg.prepend(...back);
  if (css) { const st = el('style'); st.textContent = css; svg.prepend(st); }
  svg.querySelectorAll('[data-id],[data-key]').forEach(n => { n.removeAttribute('data-id'); n.removeAttribute('data-key'); });
  svg.setAttribute('viewBox', `${x} ${y} ${w} ${h}`);
  svg.setAttribute('width', String(w));
  svg.setAttribute('height', String(h));
  const text = new XMLSerializer().serializeToString(svg);
  return { svg, text, w, h, dispose: () => host.remove() };
}

export const svgDataUrl = (text: string) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text);

async function raster(doc: Doc, o: ExportOpts, fmt: 'png' | 'jpg' | 'webp'): Promise<Blob> {
  const css = await fontCss(doc);
  const b = buildSvg(doc, { ...o, transparent: fmt === 'jpg' ? false : o.transparent }, css);
  b.dispose();
  const load = () => new Promise<HTMLImageElement>((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => rej(new Error('Could not render the diagram'));
    im.src = svgDataUrl(b.text);
  });
  let img = await load();
  if (css && /^((?!chrome|android).)*safari/i.test(navigator.userAgent)) {
    // Safari decodes embedded fonts lazily: the first paint can miss them, so give it a moment and load again
    await new Promise(r => setTimeout(r, 250));
    img = await load();
  }
  const c = document.createElement('canvas');
  c.width = Math.round(b.w * o.scale);
  c.height = Math.round(b.h * o.scale);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob(bl => (bl ? res(bl) : rej(new Error('Export failed'))), MIME[fmt], 0.95));
}

/** jsPDF's built-in fonts only cover Latin-1 and three families; anything else is embedded as an image. */
export function pdfIsVector(doc: Doc): boolean {
  if (!['inter', 'sans', 'serif', 'mono'].includes(doc.font)) return false;
  return !/[^\u0000-\u00ff]/.test(JSON.stringify(doc.shapes) + doc.name);
}

async function pdf(doc: Doc, o: ExportOpts): Promise<Blob> {
  const [{ jsPDF }] = await Promise.all([import('jspdf'), import('svg2pdf.js')]);
  // Inter is not one of the PDF base fonts; Helvetica stands in so the text stays vector
  const b = buildSvg(doc.font === 'inter' ? { ...doc, font: 'sans' } : doc, o);
  try {
    const out = new jsPDF({ unit: 'pt', format: [b.w, b.h], orientation: b.w > b.h ? 'landscape' : 'portrait', compress: true });
    if (!pdfIsVector(doc)) {
      const png = await raster(doc, { ...o, scale: 4 }, 'png');
      const url = await new Promise<string>(res => { const r = new FileReader(); r.onload = () => res(r.result as string); r.readAsDataURL(png); });
      out.addImage(url, 'PNG', 0, 0, b.w, b.h);
    } else {
      await out.svg(b.svg, { x: 0, y: 0, width: b.w, height: b.h });
    }
    return out.output('blob');
  } finally {
    b.dispose();
  }
}

export async function render(doc: Doc, fmt: Format, o: ExportOpts): Promise<{ blob: Blob; ext: string }> {
  if (fmt === 'svg') {
    const b = buildSvg(doc, o, await fontCss(doc));
    b.dispose();
    return { blob: new Blob(['<?xml version="1.0" encoding="UTF-8"?>\n', b.text], { type: 'image/svg+xml' }), ext: 'svg' };
  }
  if (fmt === 'pdf') return { blob: await pdf(doc, o), ext: 'pdf' };
  const blob = await raster(doc, o, fmt);
  // browsers that cannot encode a format (e.g. WebP in Safari) silently return PNG
  return { blob, ext: blob.type === MIME[fmt] ? fmt : 'png' };
}

export const fileBase = (doc: Doc) => doc.name.trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase() || 'diagram';

export function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export async function copyPng(doc: Doc, o: ExportOpts) {
  // the promise form keeps Safari's user-gesture requirement satisfied
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': raster(doc, o, 'png') })]);
}
