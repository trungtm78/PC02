/** Opens the finished file by its file:// address, offline, on a desktop and a phone size; plays every clip. node check-page.mjs <file.html> <folder for pictures> */
import { chromium } from 'playwright';
import { pathToFileURL } from 'url';
const [file, out] = process.argv.slice(2);
// Google Chrome: the bundled Chromium has no H.264.
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
for (const [name, viewport] of [['may', { width: 1366, height: 768 }], ['dt', { width: 390, height: 844 }]]) {
  const context = await browser.newContext({ viewport, offline: true, isMobile: name === 'dt', hasTouch: name === 'dt' });
  const page = await context.newPage();
  const bad = [];
  page.on('pageerror', (e) => bad.push(e.message));
  page.on('request', (r) => { if (/^https?:/.test(r.url())) bad.push(`network: ${r.url()}`); });
  await page.goto(pathToFileURL(file).href);
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${out}/page-${name}-1.png` });
  const ids = await page.locator('.section').evaluateAll((n) => n.map((x) => x.id));
  for (const id of ids) { await page.evaluate((x) => document.getElementById(x).scrollIntoView(), id); await page.waitForTimeout(500); await page.screenshot({ path: `${out}/page-${name}-${id}.png` }); }
  console.log(name, 'wide by', await page.evaluate(() => document.documentElement.scrollWidth - innerWidth));
  let n = await page.locator('.play').count();
  while (n--) {
    await page.locator('.play').first().click();
    const v = page.locator('video').nth(await page.locator('video').count() - 1);
    await page.waitForTimeout(1200);
    const r = await v.evaluate(async (x) => { x.currentTime = x.duration - 6; await new Promise((k) => x.addEventListener('seeked', k, { once: true })); return [x.duration.toFixed(1), x.videoWidth, x.error?.message ?? 'ok', x.currentTime.toFixed(1), x.paused]; });
    console.log(name, r.join(' '));
  }
  console.log(name, 'problems', bad);
  await context.close();
}
await browser.close();
