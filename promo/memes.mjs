// Photographs the joke diagrams of memes.html into ../memes/*.png (1600 × 1200): `node memes.mjs` with the dev server running.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const URL_ = process.env.APP_URL ?? 'http://localhost:5183/promo/memes.html';
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const dir = new URL('../memes/', import.meta.url).pathname;
fs.mkdirSync(dir, { recursive: true });

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, defaultViewport: { width: 1200, height: 900, deviceScaleFactor: 4 / 3 }, args: ['--hide-scrollbars', '--force-color-profile=srgb'] });
const page = await browser.newPage();
page.on('pageerror', e => console.log('page error:', e.message));
for (let i = 0, n = 1; i < n; i++) {
  await page.goto(`${URL_}?m=${i}`, { waitUntil: 'load' });
  await page.waitForFunction('window.ready === true');
  const names = await page.evaluate(() => window.MEMES);
  n = names.length;
  await page.screenshot({ path: `${dir}${i + 1}-${names[i]}.png` });
  console.log(`${i + 1}-${names[i]}.png`);
}
await browser.close();
