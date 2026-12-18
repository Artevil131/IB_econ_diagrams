// Photographs the app for the README: `node readme-shots.mjs` (the dev server has to be running). Writes ../docs/editor.png and ../docs/library.png.
import puppeteer from 'puppeteer-core';

const URL_ = process.env.APP_URL ?? 'http://localhost:5183/';
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const out = new URL('../docs/', import.meta.url).pathname;
const wait = ms => new Promise(r => setTimeout(r, ms));

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, defaultViewport: { width: 1280, height: 760, deviceScaleFactor: 2 }, args: ['--hide-scrollbars'] });
const page = await browser.newPage();
await page.evaluateOnNewDocument(() => localStorage.setItem('econ.welcome', '1'));
await page.goto(URL_, { waitUntil: 'networkidle0' });

const find = async q => {
  await page.click('#tools .presets');
  await wait(400);
  await page.type('.presets-search', q);
  await wait(500);
};
await find(process.env.DIAGRAM ?? 'negative externality');
await page.screenshot({ path: `${out}library.png` });
await page.evaluate(() => [...document.querySelectorAll('#presets .preset')].find(b => b.offsetParent && b.getBoundingClientRect().height > 0).click());
await wait(600);
await page.click('[data-tip="Fit diagram"]');
await wait(500);
await page.mouse.move(300, 60);
await page.screenshot({ path: `${out}editor.png` });
await browser.close();
console.log('wrote docs/editor.png and docs/library.png');
