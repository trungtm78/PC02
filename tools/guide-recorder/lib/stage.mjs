/**
 * What a storyboard does with its hands: move the pointer the way a person does, click, type at a human pace,
 * frame the part of the screen the sentence is about. A target is a `data-testid` (string) or a Playwright locator.
 * Nothing here swallows an error: a control that is not there must stop the recording.
 */

export const el = (page, target) => (typeof target === 'string' ? page.getByTestId(target) : target).first();

/** Brings the target near the middle of the screen (smoothly) when it is not comfortably in view. */
export async function bring(page, target) {
  const l = el(page, target);
  await l.waitFor({ state: 'visible' });
  // A wide table may hold the target outside its visible part: bring it in sideways first.
  await l.evaluate((node) => node.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  const moved = await l.evaluate((node) => {
    const r = node.getBoundingClientRect();
    const comfortable = r.top >= 90 && r.bottom <= window.innerHeight - 70;
    if (!comfortable) node.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return !comfortable;
  });
  if (moved) await page.waitForTimeout(550);
  return l;
}

/** Glides the pointer to the middle of the target. */
export async function glide(page, target) {
  const l = await bring(page, target);
  const box = await l.boundingBox();
  if (!box) throw new Error('the target has no box on screen');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 24 });
  await page.waitForTimeout(160);
  return l;
}

export async function click(page, target, { after = 400, pause } = {}) {
  const l = await glide(page, target);
  // The pointer rests on the control before the click, so the viewer sees WHAT is about to be clicked.
  await page.waitForTimeout(pause ?? Number(process.env.GUIDE_CLICK_PAUSE_MS ?? 800));
  await l.click();
  await page.waitForTimeout(after);
}

export async function type(page, target, text, { delay = 55, clear = true } = {}) {
  const l = await glide(page, target);
  await l.click();
  if (clear) await l.fill('');
  await l.pressSequentially(text, { delay });
  await page.waitForTimeout(220);
}

/** A native <select>: by value (string) or by visible label ({ label }). */
export async function choose(page, target, option) {
  const l = await glide(page, target);
  await l.selectOption(option);
  await page.waitForTimeout(380);
}

export async function tick(page, target, on = true) {
  const l = await glide(page, target);
  if (on) await l.check(); else await l.uncheck();
  await page.waitForTimeout(280);
}

/** Draws a frame around the target for `ms`, then removes it. Resolves when the frame is gone. */
export async function frame(page, target, ms = 1800) {
  const l = await bring(page, target);
  const box = await l.boundingBox();
  if (!box) throw new Error('the target has no box on screen');
  await page.evaluate(({ x, y, w, h, ms: life }) => {
    const f = document.createElement('div');
    f.className = '__guide_frame';
    // A zoomed page lays fixed boxes out in zoomed units: the box measured on screen is brought back to them.
    const z = parseFloat(document.documentElement.style.zoom) || 1;
    f.style.left = `${(x - 5) / z}px`; f.style.top = `${(y - 5) / z}px`; f.style.width = `${(w + 10) / z}px`; f.style.height = `${(h + 10) / z}px`;
    document.documentElement.appendChild(f);
    setTimeout(() => { f.style.opacity = '0'; setTimeout(() => f.remove(), 250); }, life);
  }, { x: box.x, y: box.y, w: box.width, h: box.height, ms });
  await page.mouse.move(box.x + Math.min(box.width - 4, 40), box.y + box.height / 2, { steps: 20 });
  await page.waitForTimeout(ms + 250);
}

/** The next native confirm box is accepted (a headless browser shows none; the narration says what it asked). */
export function acceptNextDialog(page) {
  page.once('dialog', (dialog) => dialog.accept());
}

export async function open(page, url, ready) {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  if (ready) await el(page, ready).waitFor({ state: 'visible', timeout: 30000 });
  await page.waitForTimeout(500);
}

export async function scrollTop(page) {
  await page.evaluate(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    document.querySelectorAll('main, [data-scroll-root]').forEach((n) => n.scrollTo?.({ top: 0, behavior: 'smooth' }));
  });
  await page.waitForTimeout(500);
}
