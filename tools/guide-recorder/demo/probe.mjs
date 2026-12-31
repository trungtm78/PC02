/**
 * Looks at one screen of the local demo stack as one of the demo people, without recording: a screenshot, and
 * optionally a list of the data-testid on it. For writing storyboards.
 *
 *   node tools/guide-recorder/demo/probe.mjs <username|-> <path> <out.png> [--ids] [--script=file.mjs] [--full]
 *
 * `--script` names a module whose default export `async (page) => {}` runs before the screenshot.
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const [username, route, out, ...rest] = process.argv.slice(2);
const BASE = process.env.GUIDE_BASE_URL || 'http://127.0.0.1:5203';
const API = process.env.GUIDE_API_URL || 'http://127.0.0.1:3936/api/v1';
const pass = process.env.GUIDE_DEMO_PASS || fs.readFileSync(path.join(here, '../.work/demo.env'), 'utf8').match(/^GUIDE_DEMO_PASS=(.+)$/m)[1].trim();

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh', baseURL: BASE });
if (username !== '-') {
  const r = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password: pass }) });
  const d = await r.json();
  if (!d.accessToken) throw new Error(`sign-in failed: HTTP ${r.status}`);
  await context.addInitScript((t) => { sessionStorage.setItem('accessToken', t.accessToken); localStorage.setItem('refreshToken', t.refreshToken || t.accessToken); }, d);
}
if (process.env.GUIDE_ZOOM) await context.addInitScript((value) => {
      const apply = () => {
        document.documentElement.style.zoom = String(value);
        // Full-height boxes are sized in viewport units, which the zoom does not shrink: bring them back to the screen.
        if (!document.getElementById('__guide_zoom')) {
          const style = document.createElement('style');
          style.id = '__guide_zoom';
          const vh = (100 / value).toFixed(3) + 'vh';
          style.textContent = '.h-screen{height:' + vh + '!important}.min-h-screen{min-height:' + vh + '!important}.max-h-screen{max-height:' + vh + '!important}'
            // ...and the document itself must not be taller than the screen, or bringing a control into view moves the whole page.
            + 'html,body,#root{height:' + vh + '!important;min-height:0!important;max-height:' + vh + '!important;overflow:hidden!important}';
          document.documentElement.appendChild(style);
        }
      };
      if (document.documentElement) apply();
      document.addEventListener('DOMContentLoaded', apply);
    }, Number(process.env.GUIDE_ZOOM));
const page = await context.newPage();
page.on('pageerror', (e) => console.log('pageerror:', e.message));
page.on('dialog', (d) => { console.log('dialog:', d.message()); d.accept(); });
await page.goto(`/${route.replace(/^[/]+/, '')}`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2500);
const script = rest.find((a) => a.startsWith('--script='));
try {
  if (script) await (await import(pathToFileURL(path.resolve(script.split('=')[1])).href)).default(page, { pass });
} catch (e) {
  console.log('SCRIPT FAILED:', e.message.split('\n').slice(0, 6).join('\n'));
}
await page.screenshot({ path: out, fullPage: rest.includes('--full') });
if (rest.includes('--ids')) {
  const ids = await page.evaluate(() => [...document.querySelectorAll('[data-testid]')].filter((n) => n.offsetParent !== null).map((n) => {
    const text = (n.innerText || n.value || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    return `${n.getAttribute('data-testid')}${n.tagName === 'DIV' || n.tagName === 'SECTION' ? '' : ` <${n.tagName.toLowerCase()}> ${text}`}`;
  }));
  console.log(ids.join('\n'));
}
console.log('url:', page.url());
await browser.close();
