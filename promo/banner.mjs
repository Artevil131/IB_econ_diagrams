// Photographs banner.html into the link-preview image of the site: `node banner.mjs` (the dev server has to be running).
// Writes ../public/og.png at 1200 × 630, which index.html names as its og:image.
import puppeteer from 'puppeteer-core';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const URL_ = process.env.APP_URL ?? 'http://localhost:5183/promo/banner.html';
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const dir = new URL('../public/', import.meta.url).pathname, big = new URL('./out/banner@2x.png', import.meta.url).pathname;
fs.mkdirSync(dir, { recursive: true });
fs.mkdirSync(new URL('./out/', import.meta.url).pathname, { recursive: true });

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, defaultViewport: { width: 1200, height: 630, deviceScaleFactor: 2 }, args: ['--hide-scrollbars', '--force-color-profile=srgb'] });
const page = await browser.newPage();
page.on('pageerror', e => console.log('page error:', e.message));
await page.goto(URL_, { waitUntil: 'load' });
await page.waitForFunction('window.ready === true');
await page.screenshot({ path: big });
await browser.close();
// drawn at twice the size and scaled down, so thin lines stay crisp
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', big, '-vf', 'scale=1200:630:flags=lanczos', `${dir}og.png`]);
console.log(`${dir}og.png  ${(fs.statSync(`${dir}og.png`).size / 1024).toFixed(0)} kB`);
