/**
 * What the two clips recorded on the DEMO database share: the fictional people and units (demo/cast.json), a few
 * API reads for ids the screens are addressed by, and the walk through the side menu.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import { APP } from '../guide.config.mjs';
import { glide, click, type, el } from '../lib/stage.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const cast = JSON.parse(fs.readFileSync(path.join(here, '../demo/cast.json'), 'utf8'));
export const WORK = path.join(here, '../.work');
export const nameOf = (key) => `${cast.people[key].lastName} ${cast.people[key].firstName}`;
export const userOf = (key) => cast.people[key].username;

function password() {
  if (process.env.GUIDE_DEMO_PASS) return process.env.GUIDE_DEMO_PASS;
  return fs.readFileSync(path.join(WORK, 'demo.env'), 'utf8').match(/^GUIDE_DEMO_PASS=(.+)$/m)[1].trim();
}

const { session } = createRequire(import.meta.url)('../demo/tokens.cjs');

async function signIn(username) {
  const r = await fetch(`${APP.apiURL}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password: password() }) });
  const d = await r.json();
  if (!d.accessToken) throw new Error(`sign-in of ${username} failed: HTTP ${r.status}`);
  return { accessToken: d.accessToken, refreshToken: d.refreshToken || d.accessToken };
}

/** The session of a demo person: shared with the recorder so that nobody signs in twice in a few minutes. */
export const sessionOf = (username) => session(APP.apiURL, username, signIn);
const token = async (username) => (await sessionOf(username)).accessToken;

/** One API call as one of the demo people (by cast key). Throws unless 2xx; returns the parsed body. */
export async function api(who, method, url, body) {
  const headers = { Authorization: `Bearer ${await token(userOf(who))}` };
  let payload;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const r = await fetch(`${APP.apiURL}${url}`, { method, headers, body: payload });
  const text = await r.text();
  let parsed = text;
  try { parsed = JSON.parse(text); } catch { /* not JSON */ }
  if (!r.ok) throw new Error(`${method} ${url} as ${who}: HTTP ${r.status} ${text.slice(0, 400)}`);
  return parsed;
}

const list = (body) => (Array.isArray(body) ? body : body?.data ?? body?.items ?? []);

export async function teamIdByCode(code) {
  const teams = list(await api('admin', 'GET', '/teams?status=ALL'));
  const found = teams.find((t) => t.code === code);
  if (!found) throw new Error(`no unit with the code ${code}`);
  return found.id;
}

export async function userIdOf(key) {
  const me = await api(key, 'GET', '/auth/me');
  return me.id;
}

/** Signs in on the real sign-in screen. The password box stays masked; nothing of it is ever on screen. */
export async function signInOnScreen(page, key) {
  await type(page, page.locator('input[autocomplete="username"], input[name="username"], input[type="text"]').first(), userOf(key), { delay: 70 });
  const box = page.locator('input[type="password"]').first();
  await glide(page, box);
  await box.click();
  await box.pressSequentially(password(), { delay: 45 });
  await click(page, page.getByRole('button', { name: 'Đăng nhập' }), { after: 200 });
}

/** Opens a section of the side menu when it is closed, then clicks the item. */
export async function menu(page, sectionId, itemId, { parentId } = {}) {
  const item = page.getByTestId(`sidebar-item-${itemId}`).first();
  if (!(await item.isVisible().catch(() => false))) {
    await click(page, `sidebar-section-${sectionId}`, { after: 450 });
  }
  if (parentId && !(await item.isVisible().catch(() => false))) {
    await click(page, `sidebar-item-${parentId}`, { after: 450 });
  }
  await click(page, item, { after: 600 });
}

/** The application's own searchable picker (a trigger, a search box, options): open, type, choose. */
export async function pickOption(page, id, search, optionText = search) {
  await click(page, `${id}-trigger`, { after: 350, pause: 450 });
  const box = page.getByTestId(`${id}-search`);
  if (await box.count()) {
    await box.pressSequentially(search, { delay: 55 });
    await page.waitForTimeout(650);
  }
  await click(page, page.locator(`[data-testid^="${id}-option-"]`).filter({ hasText: optionText }), { after: 350, pause: 450 });
}

/** Drags the pointer from one target to another with the button held (picking a block of cells). */
export async function drag(page, from, to) {
  const a = await el(page, from).boundingBox();
  const b = await el(page, to).boundingBox();
  if (!a || !b) throw new Error('drag: a target is not on screen');
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2, { steps: 20 });
  await page.waitForTimeout(200);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 35 });
  await page.waitForTimeout(250);
  await page.mouse.up();
  await page.waitForTimeout(350);
}

export { el };
