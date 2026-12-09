// Films the feature video: drives director.html in headless Chrome with a real pointer and keyboard,
// captures each scene, and writes one clip per scene to out/. `node record.mjs` films everything,
// `node record.mjs 3 4` only those scenes, `node record.mjs shot 3` saves stills instead of a clip.
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { SCENES, BAR, SEED, prepare } from './scenes.mjs';

const URL_ = process.env.APP_URL ?? 'http://localhost:5183/promo/director.html';
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const FPS = 60, OUT = new URL('./out/', import.meta.url).pathname;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const args = process.argv.slice(2), stills = args[0] === 'shot';
const only = (stills ? args.slice(1) : args).map(Number);

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: true,
  defaultViewport: { width: 1920, height: 1080, deviceScaleFactor: 1 },
  args: ['--hide-scrollbars', '--force-color-profile=srgb', '--window-size=1920,1080', '--use-angle=metal', '--enable-gpu-rasterization', '--ignore-gpu-blocklist', '--disable-smooth-scrolling'],   // (the wheel is turned in small steps instead, so the film knows where things are)
});
const page = await browser.newPage();
page.on('pageerror', e => console.log('  page error:', e.message));
page.on('console', m => { if (m.type() === 'error') console.log('  console:', m.text().slice(0, 200)); });
// the Learn section opens with some progress already made, as it would for someone who has used it
await page.evaluateOnNewDocument((k, v) => { try { localStorage.setItem(k, v); } catch { /* no storage */ } }, 'econ-diagrams:learn:v1', JSON.stringify(SEED));
await page.goto(URL_, { waitUntil: 'load' });
await page.evaluate(() => D.init());
const cdp = await page.createCDPSession();

// ---- capture: every frame Chrome paints, with the moment it was painted ----
let frames = null;
cdp.on('Page.screencastFrame', f => {
  cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  if (frames) frames.push({ t: f.metadata.timestamp * 1000, data: Buffer.from(f.data, 'base64') });
});

// ---- what a scene can do ----
let mouse = [1919, 1079], t0 = 0;
const D = (fn, ...a) => page.evaluate(fn, ...a);
const api = {
  get api() { return api; },
  page, D, sleep, BAR, BEAT: BAR / 4,
  /** wait until this many ms into the scene */
  at: ms => sleep(Math.max(0, t0 + ms - Date.now())),
  now: () => Date.now() - t0,
  async move(p, ms = 280) {
    if (!p) throw new Error('nothing to point at');
    const [x0, y0] = mouse, [x, y] = p, start = Date.now();
    for (;;) {
      const k = Math.min(1, (Date.now() - start) / ms), e = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2;
      await page.mouse.move(x0 + (x - x0) * e, y0 + (y - y0) * e);
      if (k >= 1) break;
      await sleep(7);
    }
    mouse = [x, y];
  },
  async click(p, ms = 280, hold = 40) { await api.move(p, ms); await page.mouse.down(); await sleep(hold); await page.mouse.up(); },
  async drag(a, b, ms = 420, approach = 240) { await api.move(a, approach); await page.mouse.down(); await sleep(30); await api.move(b, ms); await sleep(30); await page.mouse.up(); },
  async dbl(p, ms = 280) { await api.move(p, ms); await page.mouse.click(p[0], p[1], { clickCount: 2, delay: 30 }); },
  key: k => page.keyboard.press(k),
  /** turn the wheel (the pointer has to be over what should scroll) until an element sits at this height of the film */
  async wheelTo(sel, o, y) {
    for (let i = 0, stuck = 0, last = null; i < 60 && stuck < 6; i++) {
      const p = await api.el(sel, { ...o, ay: 0 });
      if (!p || Math.abs(p[1] - y) < 8) break;
      stuck = last !== null && Math.abs(p[1] - last) < 0.5 ? stuck + 1 : 0;   // the page has no further to go
      last = p[1];
      await page.mouse.wheel({ deltaY: Math.sign(p[1] - y) * Math.min(Math.abs(p[1] - y) / 1.5, 34) });
      await sleep(14);
    }
    // let it come to rest before anything is aimed at
    for (let i = 0, last = null; i < 20; i++) { const p = await api.el(sel, { ...o, ay: 0 }); if (!p || (last !== null && Math.abs(p[1] - last) < 0.5)) break; last = p[1]; await sleep(25); }
  },
  async type(text, per = 70) { for (const ch of text) { await page.keyboard.type(ch); await sleep(per); } },
  /** where things are on the page */
  el: (sel, o) => D((s, o) => window.D.pt(s, o), sel, o ?? {}),
  doc: (x, y) => D((x, y) => window.D.doc(x, y), x, y),
  park: () => { mouse = [1919, 1079]; return page.mouse.move(1919, 1079); },
  shot: name => page.screenshot({ path: `${OUT}shot-${name}.png` }),
};

function encode(file, list, start, dur) {
  return new Promise((res, rej) => {
    const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '15', '-pix_fmt', 'yuv420p', '-r', String(FPS), file], { stdio: ['pipe', 'inherit', 'inherit'] });
    ff.on('close', c => c ? rej(new Error('ffmpeg ' + c)) : res());
    const n = Math.round(dur / 1000 * FPS);
    let j = 0;
    (async () => {
      for (let i = 0; i < n; i++) {
        const t = start + i * 1000 / FPS;
        while (j + 1 < list.length && list[j + 1].t <= t) j++;
        if (!ff.stdin.write(list[j].data)) await new Promise(r => ff.stdin.once('drain', r));
      }
      ff.stdin.end();
    })();
  });
}

await prepare(api);
for (const [i, sc] of SCENES.entries()) {
  if (only.length && !only.includes(i)) continue;
  const dur = sc.bars * BAR * 1000;
  await api.park();
  if (sc.setup) await sc.setup(api);
  await sleep(250);
  if (stills) {
    t0 = Date.now();
    const marks = sc.stills ?? [0.5, 0.98];
    const run = sc.run(api);
    for (const [n, k] of marks.entries()) { await api.at(dur * k); await api.shot(`${i}-${n}`); }
    await run; continue;
  }
  frames = [];
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 93, everyNthFrame: 1 });
  await sleep(350);                       // lead-in so the first frame of the scene is already there
  t0 = Date.now();
  await sc.run(api);
  await api.at(dur + 120);
  await cdp.send('Page.stopScreencast');
  const list = frames; frames = null;
  const inScene = list.filter(f => f.t >= t0 && f.t <= t0 + dur).length;
  await encode(`${OUT}scene-${String(i).padStart(2, '0')}.mp4`, list, t0, dur);
  console.log(`scene ${i} "${sc.name}": ${(dur / 1000).toFixed(2)}s, ${inScene} painted frames (${(inScene / dur * 1000).toFixed(0)} fps)`);
}
await browser.close();
