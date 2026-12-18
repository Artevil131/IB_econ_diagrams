/** Small DOM helpers shared by the panels. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string | null | false | undefined)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const k in props) {
    const v = props[k];
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') e.className = v as string;
    else if (k === 'html') e.innerHTML = v as string;
    else if (k in e) (e as unknown as Record<string, unknown>)[k] = v;
    else e.setAttribute(k, String(v));
  }
  for (const c of kids) if (c) e.append(c);
  return e;
}

let toastEl: HTMLElement | null = null;
let toastTimer = 0;
export function toast(msg: string) {
  toastEl ??= document.body.appendChild(h('div', { class: 'toast' }));
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl!.classList.remove('show'), 2600);
}

const I = (d: string, extra = '') => `<svg viewBox="0 0 24 24">${extra}<path d="${d}"/></svg>`;
export const icons: Record<string, string> = {
  select: I('M5 3.5l13.5 7.2-5.9 1.8-2.2 5.9z'),
  pan: I('M12 3v18M3 12h18M12 3l-2.6 2.6M12 3l2.6 2.6M12 21l-2.6-2.6M12 21l2.6-2.6M3 12l2.6-2.6M3 12l2.6 2.6M21 12l-2.6-2.6M21 12l-2.6 2.6'),
  axes: I('M5 3.5V19h15.5M5 3.5L3 6.2M5 3.5l2 2.7M20.5 19l-2.7-2M20.5 19l-2.7 2'),
  line: I('M5 19L19 5'),
  curve: I('M4 4.5c1.5 9.5 6.5 14 16 15'),
  arrow: I('M5 19L19 5M19 5h-7M19 5v7'),
  point: I('M12 11H4.5M12 11v8.5', '<circle cx="12" cy="11" r="3" fill="currentColor" stroke="none"/>').replace('<path', '<path stroke-dasharray="2.2 2.4"'),
  text: I('M5.5 7V5h13v2M12 5v14M9.5 19h5'),
  rect: I('M4.5 6.5h15v11h-15z'),
  ellipse: I('M12 5.5c4.4 0 8 2.9 8 6.5s-3.6 6.5-8 6.5-8-2.9-8-6.5 3.600-6.500 8-6.500z'),
  area: I('M4 18.500L9.500 6l10.500 3.500-3.500 9.500z').replace('<path', '<path fill="currentColor" fill-opacity=".22"'),
  fill: I('M12 3.500s6 6.200 6 10.500a6 6 0 0 1-12 0c0-4.300 6-10.500 6-10.500z').replace('<path', '<path fill="currentColor" fill-opacity=".22"'),
  pen: I('M4 20l1.200-4.200L16.500 4.500l3 3L8.200 18.800zM14.500 6.500l3 3'),
  eraser: I('M9 19.500h11M4.500 14.500l8.500-8.500 6 6-7.500 7.500H8z'),
  undo: I('M9 14L4 9l5-5M4 9h10.500a5.500 5.500 0 0 1 0 11H11'),
  redo: I('M15 14l5-5-5-5M20 9H9.500a5.500 5.500 0 0 0 0 11H13'),
  minus: I('M6 12h12'),
  plus: I('M6 12h12M12 6v12'),
  fit: I('M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'),
  help: I('M9.500 9.200a2.600 2.600 0 1 1 3.700 2.400c-.800.400-1.200 1-1.200 1.900M12 17.200v.1'),
  download: I('M12 4v11M7.500 11l4.500 4.500 4.500-4.500M5 19.500h14'),
  front: I('M4 15l8 4.500 8-4.500M12 4.500L4 9l8 4.500L20 9z'),
  back: I('M4 9l8-4.500L20 9M12 19.500L4 15l8-4.500 8 4.500z'),
  copy: I('M9 9h10.500v10.500H9zM5 15H4.500V4.500H15V5'),
  group: I('M4.500 4.500h9v9h-9zM10.500 10.500h9v9h-9z'),
  ungroup: I('M4 4h7v7H4zM13 13h7v7h-7z'),
  trash: I('M5 7h14M10 7V4.500h4V7M7 7l.800 12.500h8.400L17 7'),
  close: I('M6 6l12 12M18 6L6 18'),
  magnet: I('M6 4v8a6 6 0 0 0 12 0V4h-4v8a2 2 0 0 1-4 0V4zM6 8h4M14 8h4'),
  pipette: I('M13 7.500l3.500 3.500M11.500 9l-6 6L4.500 19.500 9 18.500l6-6M12 6l1.800-1.800a2.500 2.500 0 0 1 3.500 0l.500.500a2.500 2.500 0 0 1 0 3.500L16 10z'),
  left: I('M14.500 6l-6 6 6 6'),
  right: I('M9.500 6l6 6-6 6'),
  sliders: I('M4 7h8M16 7h4M4 17h3M11 17h9', '<circle cx="14" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'),
  search: I('M16 16l4 4', '<circle cx="10.500" cy="10.500" r="6"/>'),
  presets: I('M4 4.500h6.500v6.500H4zM13.500 4.500H20v6.500h-6.500zM4 14h6.500v6.500H4zM13.500 14H20v6.500h-6.500z'),
};

// ---- motion ----
const EASE = 'cubic-bezier(0.2, 0.7, 0.2, 1)';
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A block that has just been shown opens out from nothing. It grows only as far as the window is tall: a long list
 *  that grew to its full height in the same time would be past the eye in a frame or two, and look like a jump. */
export function unfold(el: HTMLElement, content: HTMLElement = el, ms = 260) {
  if (calm() || !el.animate) return;
  const to = Math.min(content.scrollHeight, innerHeight);
  el.animate([{ height: '0px', opacity: 0, overflow: 'hidden' }, { opacity: 1, offset: 0.5 }, { height: `${to}px`, opacity: 1, overflow: 'hidden' }], { duration: ms, easing: EASE });
}

/** Makes a change that resizes a box, and glides the box from its old size to the new one. */
export function glide(el: HTMLElement, change: () => void, ms = 220) {
  const a = el.getBoundingClientRect();
  change();
  if (calm() || !el.animate) return;
  const b = el.getBoundingClientRect();
  const frame = (r: DOMRect) => ({ width: `${r.width}px`, height: `${r.height}px`, overflow: 'hidden' });
  el.animate([frame(a), frame(b)], { duration: ms, easing: EASE });
}
