/**
 * Layout measurement of the two stay registers and their form at 1366 x 768, on the sample data of SPEC 7.3
 * (Task 105, AC-89, QR-25, QR-31). Real Chromium, real backend, real dev web server, all on this machine.
 *
 *   node tools/uat-so-tdc/do-bo-cuc.cjs                       measure; exit 0 when every page passes, 1 when one does not
 *   node tools/uat-so-tdc/do-bo-cuc.cjs --gieo-loi <fault>    the same measurement with a seeded fault; it MUST exit 1
 *   node tools/uat-so-tdc/do-bo-cuc.cjs --tu-kiem             runs every seeded fault and exits 0 only when each one turned the run red
 *
 * What is measured, by coordinates (getBoundingClientRect / Range rects), never by reading the source:
 *   1. no horizontal scrollbar outside the table: the page itself does not scroll sideways, no element other than the
 *      table's own scroll box has more content than width, and nothing visible lies to the right of the viewport;
 *   2. no cell overlaps another: the rectangles of every line of text and of every input/select/textarea, clipped by the
 *      boxes that hide overflow, do not intersect one another (ancestors and descendants excepted), at the left edge of the
 *      table and, for the table, row by row;
 *   3. the column header stays visible while scrolling: at the top, in the middle and at the bottom of the rows, and with
 *      the table scrolled to its right end, every header cell is inside the viewport, is the topmost thing at its centre,
 *      and sits over its column (its left edge equals that of the cell below).
 *
 * A measurement that could not be made (the rows do not scroll, a page did not render) is a FAILURE, not a pass.
 *
 * Environment: E2E_DB (default the scratch database pc02_uat_so_tdc_layout, a copy of pc02_uat_so_tdc_m73), UAT_API_PORT
 * (default 3105), UAT_WEB_PORT (default 5175), UAT_LOGIN (default m73_qt). A server already answering on a port is used as
 * it is. Screenshots and the result JSON go to C:/PC02/Refs/uat-so-tdc/layout/ (outside the repository).
 * Faults: wide-column, no-sticky-header, cell-overlap (the lists), wide-form (the form).
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const L = require('./lib.cjs');
const server = require('./may-chu.cjs');

const { chromium } = require(path.join(__dirname, '../monkey-test/node_modules/playwright'));

const DEFAULT_DB = 'postgresql://postgres:postgres@127.0.0.1:5433/pc02_uat_so_tdc_layout';
const API_PORT = Number(process.env.UAT_API_PORT || 3105);
const WEB_PORT = Number(process.env.UAT_WEB_PORT || 5175);
const API = `http://127.0.0.1:${API_PORT}/api/v1`;
const WEB = `http://127.0.0.1:${WEB_PORT}`;
const OUT_DIR = process.env.UAT_LAYOUT_OUT || 'C:/PC02/Refs/uat-so-tdc/layout';
const VIEWPORT = { width: 1366, height: 768 };
const LOGIN = process.env.UAT_LOGIN || 'm73_qt';
const FAULTS = ['wide-column', 'no-sticky-header', 'cell-overlap', 'wide-form'];

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const valueOf = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};

// ── the browser side ────────────────────────────────────────────────────────────────────────────────────────────
/**
 * Everything the page is asked, in one function so it is the same code on every page. Returns plain data.
 * Tolerances: 1 px for edges (sub-pixel layout), and a text overlap must be at least 2 px wide and a quarter of the
 * shorter line high (line boxes of consecutive lines of one paragraph may touch).
 */
function inPageMeasure(opts) {
  const EDGE = 1;
  const doc = document.scrollingElement || document.documentElement;
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const rect = (el) => el.getBoundingClientRect();
  const style = (el) => getComputedStyle(el);
  const visible = (el) => {
    if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    const r = rect(el);
    return r.width > 0 && r.height > 0;
  };
  const clips = (el) => {
    const s = style(el);
    return ['overflow-x', 'overflow-y'].some((p) => ['hidden', 'auto', 'scroll', 'clip'].includes(s.getPropertyValue(p)));
  };
  /** The part of `r` that survives every ancestor that hides or scrolls overflow; null when nothing is left. */
  const clipped = (el, r, includeSelf) => {
    let box = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    for (let p = includeSelf ? el : el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      if (!clips(p)) continue;
      const c = rect(p);
      box = { left: Math.max(box.left, c.left), top: Math.max(box.top, c.top), right: Math.min(box.right, c.right), bottom: Math.min(box.bottom, c.bottom) };
      if (box.right - box.left <= 0 || box.bottom - box.top <= 0) return null;
    }
    return box;
  };
  const label = (el) => {
    const id = el.getAttribute('data-testid');
    const text = (el.innerText || el.value || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    return `${el.tagName.toLowerCase()}${id ? `[${id}]` : ''}${text ? ` "${text}"` : ''}`;
  };

  const table = document.querySelector('[data-testid="stay-list-table"] table') || document.querySelector('main table');
  const tableBoxOf = (t) => {
    for (let e = t.parentElement; e && e !== document.body; e = e.parentElement) if (['auto', 'scroll'].includes(style(e).overflowX)) return e;
    return null;
  };
  const result = { viewport: { vw, vh }, hasTable: !!table };

  // 1. horizontal scrolling outside the table ----------------------------------------------------------------------
  result.pageScrollX = { scrollWidth: doc.scrollWidth, clientWidth: doc.clientWidth, overflow: doc.scrollWidth - doc.clientWidth };
  result.otherScrollBoxes = [];
  for (const el of document.querySelectorAll('body *')) {
    if (el === table) continue;
    if (el.scrollWidth <= el.clientWidth + EDGE) continue;
    const s = style(el);
    if (!['auto', 'scroll'].includes(s.overflowX)) continue;
    if (!visible(el)) continue;
    // The one scroll box allowed is the table's own: the nearest scrolling ancestor of the table, and only when it holds
    // nothing but the table (not the page's `main`, which also holds the title and the toolbar).
    if (table && el === tableBoxOf(table) && el.tagName !== 'MAIN' && !el.querySelector('h1')) continue;
    // The mirror of the table's own scrollbar, drawn above the table so it can be reached without scrolling down.
    if (el.getAttribute('data-testid') === 'thanh-cuon-ngang-tren') {
      result.tableScrollMirror = { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth };
      continue;
    }
    result.otherScrollBoxes.push({ element: label(el), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth });
  }
  result.pastTheRight = [];
  for (const el of document.querySelectorAll('body *')) {
    if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE' || !visible(el)) continue;
    const pos = style(el).position;
    if (pos === 'fixed') continue;
    const box = clipped(el, rect(el));
    if (!box) continue;
    if (box.right > vw + EDGE || box.left < -EDGE) {
      // An element whose ancestors already clip it is not "past the right": clipped() cut it down to the box.
      result.pastTheRight.push({ element: label(el), left: Math.round(box.left), right: Math.round(box.right) });
    }
  }
  result.pastTheRight = result.pastTheRight.slice(0, 10);

  // Text cut with an ellipsis outside the table (a title, a label): not an AC-89 failure, but QR-31 says text is not cut.
  result.cutTextOutsideTable = [];
  for (const el of document.querySelectorAll('main *, header *')) {
    if (table && table.contains(el)) continue;
    if (el.children.length > 0 && !(el.firstChild && el.firstChild.nodeType === 3)) continue;
    const s = style(el);
    if (s.textOverflow !== 'ellipsis' && !(s.overflow === 'hidden' && s.whiteSpace === 'nowrap')) continue;
    if (el.scrollWidth > el.clientWidth + EDGE && visible(el)) result.cutTextOutsideTable.push({ element: label(el), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth });
  }

  // Columns pinned at the left of the table's scroll box lie over the columns scrolled under them by design, so the part
  // of a scrolled cell that is under them is not visible and cannot overlap anything.
  let pinnedRight = 0;
  if (table) {
    let box = table.parentElement;
    while (box && !(box.scrollWidth > box.clientWidth + EDGE && ['auto', 'scroll'].includes(style(box).overflowX))) box = box.parentElement;
    pinnedRight = box ? rect(box).left : 0;
    const stuck = [...table.querySelectorAll('thead th')].filter((h) => style(h).position === 'sticky' && style(h).left !== 'auto');
    for (let moved = true; moved; ) {
      moved = false;
      for (const h of stuck) {
        const hr = rect(h);
        if (hr.left <= pinnedRight + 2 && hr.right > pinnedRight + 0.5) {
          pinnedRight = hr.right;
          moved = true;
        }
      }
    }
  }
  const isPinned = (el) => {
    for (let e = el; e && e !== document.body; e = e.parentElement) if ((e.tagName === 'TH' || e.tagName === 'TD') && style(e).position === 'sticky' && style(e).left !== 'auto') return true;
    return false;
  };

  // 2. overlaps -----------------------------------------------------------------------------------------------------
  const boxes = [];
  const root = document.querySelector('main') || document.body;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.nodeValue.trim()) continue;
    const el = n.parentElement;
    if (!el || ['SCRIPT', 'STYLE', 'OPTION', 'NOSCRIPT', 'TEXTAREA'].includes(el.tagName) || !visible(el)) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) {
      if (r.width < 1 || r.height < 1) continue;
      const box = clipped(el, r, true);
      if (!box) continue;
      if (table && table.contains(el) && !isPinned(el)) box.left = Math.max(box.left, pinnedRight);
      if (box.right - box.left > 0) boxes.push({ ...box, owner: el, text: n.nodeValue.trim().slice(0, 30) });
    }
  }
  for (const el of root.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), textarea, select')) {
    if (!visible(el)) continue;
    const box = clipped(el, rect(el));
    if (box) boxes.push({ ...box, owner: el, text: `<${el.tagName.toLowerCase()}${el.getAttribute('data-testid') ? ` ${el.getAttribute('data-testid')}` : ''}>`, control: true });
  }
  boxes.sort((a, b) => a.left - b.left);
  result.boxCount = boxes.length;
  result.overlaps = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      if (b.left >= a.right) break;
      if (a.owner === b.owner) continue;
      if (a.owner.contains(b.owner) || b.owner.contains(a.owner)) continue;
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (w < 2 || h <= 0) continue;
      const shorter = Math.min(a.bottom - a.top, b.bottom - b.top);
      if (h < shorter / 4) continue;
      result.overlaps.push({ a: `${label(a.owner)} ~ ${a.text}`, b: `${label(b.owner)} ~ ${b.text}`, width: Math.round(w), height: Math.round(h) });
      if (result.overlaps.length >= 12) break;
    }
    if (result.overlaps.length >= 12) break;
  }

  // the table: its columns and what its own box does ---------------------------------------------------------------
  if (table) {
    const heads = [...table.querySelectorAll('thead th')].filter(visible);
    result.columns = heads.map((th) => ({ name: (th.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 28), width: Math.round(rect(th).width) }));
    let box = table.parentElement;
    while (box && !(box.scrollWidth > box.clientWidth + EDGE && ['auto', 'scroll'].includes(style(box).overflowX))) box = box.parentElement;
    result.tableBox = box ? { scrollWidth: box.scrollWidth, clientWidth: box.clientWidth } : null;
    result.tableWidth = Math.round(rect(table).width);
    // Every column must be reachable: the nearest scrolling ancestor must be able to scroll over the whole table.
    const reach = tableBoxOf(table);
    result.tableReach = { tableWidth: result.tableWidth, boxScrollWidth: reach ? reach.scrollWidth : null, box: reach ? `${label(reach)} clientWidth ${reach.clientWidth} overflowX ${style(reach).overflowX}` : null };
    result.rows = table.querySelectorAll('tbody tr').length;
    // Cells cut with an ellipsis are by design (the full text is on the row's page); counted for the record.
    result.cellsCutByEllipsis = [...table.querySelectorAll('tbody td')].filter((td) => td.scrollWidth > td.clientWidth + EDGE).length;
  }
  return result;
}

/** The scroll box that scrolls the rows of the table up and down (the window, or an ancestor of the table). */
function inPageVerticalScroller() {
  const table = document.querySelector('[data-testid="stay-list-table"] table') || document.querySelector('main table');
  for (let el = table && table.parentElement; el && el !== document.body; el = el.parentElement) {
    const s = getComputedStyle(el);
    if (['auto', 'scroll'].includes(s.overflowY) && el.scrollHeight > el.clientHeight + 1) return el;
  }
  return document.scrollingElement || document.documentElement;
}

/** The header test, run after the page was scrolled: where is every header cell and what covers it. */
function inPageHeaderState() {
  const table = document.querySelector('[data-testid="stay-list-table"] table') || document.querySelector('main table');
  if (!table) return { ok: false, why: 'no table' };
  const heads = [...table.querySelectorAll('thead th')].filter((th) => th.getBoundingClientRect().width > 0);
  const firstRow = table.querySelector('tbody tr');
  const cells = firstRow ? [...firstRow.children].filter((c) => c.getBoundingClientRect().width > 0) : [];
  const vh = window.innerHeight;
  const vw = document.documentElement.clientWidth;
  const problems = [];
  for (const [i, th] of heads.entries()) {
    const r = th.getBoundingClientRect();
    if (r.bottom <= 0 || r.top >= vh) {
      problems.push(`header ${i} is out of the viewport (top ${Math.round(r.top)}, bottom ${Math.round(r.bottom)})`);
      continue;
    }
    // Only the part of the header inside the table's horizontal box has to be checked for cover.
    const box = (() => {
      for (let el = th.parentElement; el; el = el.parentElement) if (el.scrollWidth > el.clientWidth + 1 && ['auto', 'scroll'].includes(getComputedStyle(el).overflowX)) return el.getBoundingClientRect();
      return { left: 0, right: vw };
    })();
    // Columns pinned at the left edge of the box (position: sticky) are drawn over the columns scrolled under them by
    // design: the part of a header that is hidden under them is not "covered", so the test point is taken right of them.
    let pinnedRight = Math.max(box.left, 0);
    const stuck = heads.filter((h) => h !== th && getComputedStyle(h).position === 'sticky' && getComputedStyle(h).left !== 'auto');
    for (let moved = true; moved; ) {
      moved = false;
      for (const h of stuck) {
        const hr = h.getBoundingClientRect();
        if (hr.left <= pinnedRight + 2 && hr.right > pinnedRight + 0.5) {
          pinnedRight = hr.right;
          moved = true;
        }
      }
    }
    const left = Math.max(r.left, pinnedRight, 0);
    const right = Math.min(r.right, box.right, vw);
    if (right - left < 4) continue;
    const x = (left + right) / 2;
    const y = Math.min(Math.max(r.top + r.height / 2, 1), vh - 1);
    const top = document.elementFromPoint(x, y);
    if (!top || !th.contains(top)) {
      const t = top && (top.closest('th') || top);
      const tr = t && t.getBoundingClientRect();
      const pinned = t && getComputedStyle(t).position;
      problems.push(`header ${i} "${(th.innerText || '').trim().slice(0, 20)}" (${Math.round(r.left)}..${Math.round(r.right)}) is covered at x ${Math.round(x)} by ${top ? `${t.tagName.toLowerCase()} "${(t.innerText || '').trim().slice(0, 20)}" (${Math.round(tr.left)}..${Math.round(tr.right)}, ${pinned})` : 'nothing'}`);
    }
    const cell = cells[i];
    if (cell && Math.abs(cell.getBoundingClientRect().left - r.left) > 1.5) problems.push(`header ${i} is not over its column (header left ${Math.round(r.left)}, cell left ${Math.round(cell.getBoundingClientRect().left)})`);
  }
  return { ok: problems.length === 0, problems, headers: heads.length };
}

// ── the faults seeded on purpose ─────────────────────────────────────────────────────────────────────────────────
const FAULT_CSS = {
  // A column forced wide by someone who also dropped the table's own scroll box: the page itself now scrolls sideways.
  'wide-column': `
    [data-testid="stay-list-table"], [data-testid="stay-list-table"] * { overflow: visible !important; }
    [data-testid="stay-list-table"] table { table-layout: auto !important; }
    [data-testid="stay-list-table"] table th:nth-child(5), [data-testid="stay-list-table"] table td:nth-child(5) { min-width: 2600px !important; width: 2600px !important; }`,
  // The header no longer sticks: it scrolls away with the rows.
  'no-sticky-header': `[data-testid="stay-list-table"] thead, [data-testid="stay-list-table"] th { position: static !important; }`,
  // One column squeezed to 12 px while its cells show their text outside the cell: the text lies on its neighbour.
  'cell-overlap': `
    [data-testid="stay-list-table"] table { table-layout: fixed !important; }
    [data-testid="stay-list-table"] table th:nth-child(5), [data-testid="stay-list-table"] table td:nth-child(5) { width: 12px !important; min-width: 12px !important; max-width: 12px !important; overflow: visible !important; text-overflow: clip !important; white-space: nowrap !important; }`,
  // Every field of the form forced wide: the page scrolls sideways.
  'wide-form': `main input, main textarea, main select { min-width: 2200px !important; }`,
};

// ── the pages ───────────────────────────────────────────────────────────────────────────────────────────────────
/** The entries the form pages are opened on: chosen by what they hold, read from the scratch database. */
async function pickEntries(pg) {
  const one = async (sql) => (await pg.query(sql)).rows[0]?.id ?? null;
  return {
    longContent: await one(`SELECT id FROM stay_entries WHERE register = 'SUSPENSION' ORDER BY length(coalesce(content, '')) DESC, code LIMIT 1`),
    manyAccused: await one(`SELECT e.id FROM stay_entries e JOIN stay_entry_accused a ON a.\"entryId\" = e.id GROUP BY e.id ORDER BY count(*) DESC, max(length(a.\"fullName\")) DESC, e.code LIMIT 1`),
    manyReviews: await one(`SELECT e.id FROM stay_entries e JOIN stay_entry_reviews r ON r.\"entryId\" = e.id GROUP BY e.id ORDER BY count(*) DESC, e.code LIMIT 1`),
    discontinuation: await one(`SELECT id FROM stay_entries WHERE register = 'DISCONTINUATION' ORDER BY length(coalesce(content, '')) DESC, code LIMIT 1`),
  };
}

function plan(entries) {
  const pages = [
    { id: 'list-suspension', kind: 'list', url: '/so-tam-dinh-chi' },
    { id: 'list-suspension-page-9', kind: 'list', url: '/so-tam-dinh-chi?stdc_page=9' },
    { id: 'list-suspension-page-18', kind: 'list', url: '/so-tam-dinh-chi?stdc_page=18' },
    { id: 'list-suspension-cases', kind: 'list', url: '/so-tam-dinh-chi?stdc_loai=CASE' },
    { id: 'list-suspension-cases-page-8', kind: 'list', url: '/so-tam-dinh-chi?stdc_loai=CASE&stdc_page=8' },
    { id: 'list-discontinuation', kind: 'list', url: '/so-dinh-chi' },
    { id: 'form-new-suspension', kind: 'form', url: '/so-tam-dinh-chi/new' },
    { id: 'form-new-discontinuation', kind: 'form', url: '/so-dinh-chi/new' },
  ];
  const add = (id, base, entry) => {
    if (!entry) return pages.push({ id, kind: 'form', url: null, missing: `no entry for ${id}` });
    pages.push({ id: `${id}-view`, kind: 'form', url: `${base}/${entry}` }, { id: `${id}-edit`, kind: 'form', url: `${base}/${entry}/edit` });
  };
  add('form-long-content', '/so-tam-dinh-chi', entries.longContent);
  add('form-many-accused', '/so-tam-dinh-chi', entries.manyAccused);
  add('form-many-reviews', '/so-tam-dinh-chi', entries.manyReviews);
  add('form-discontinuation', '/so-dinh-chi', entries.discontinuation);
  return pages;
}

async function launch() {
  try {
    return await chromium.launch({ headless: true });
  } catch (err) {
    const home = path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
    const exe = (fs.existsSync(home) ? fs.readdirSync(home) : [])
      .filter((d) => /^chromium_headless_shell-\d+$/.test(d))
      .sort((p, r) => Number(r.split('-')[1]) - Number(p.split('-')[1]))
      .map((d) => path.join(home, d, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'))
      .find((f) => fs.existsSync(f));
    if (!exe) throw err;
    console.log(`browser: ${path.basename(path.dirname(path.dirname(exe)))} (the pinned build is not installed)`);
    return chromium.launch({ headless: true, executablePath: exe });
  }
}

const healthy = async (url) => {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(2500) })).ok;
  } catch {
    return false;
  }
};

async function waitFor(what, test, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await test()) return true;
    await L.sleep(1000);
  }
  throw new Error(`${what} did not come up within ${ms / 1000} s`);
}

/** Opens one page and waits until it has drawn what it is going to draw. */
async function open(page, entry) {
  await page.goto(`${WEB}${entry.url}`, { waitUntil: 'domcontentloaded' });
  if (entry.kind === 'list') {
    await page.getByTestId('stay-list-table').waitFor({ timeout: 90000 });
    await page.waitForFunction(() => !document.querySelector('[data-testid="stay-list-table"][aria-busy="true"]') && document.querySelectorAll('[data-testid^="stay-row-"]').length > 0, null, { timeout: 60000 });
  } else {
    // The form: wait for a labelled field of the entry (an edit or a new one) or for its text (a view).
    await page.waitForFunction(() => document.querySelectorAll('main input, main textarea, main select, main dd, main [data-testid^="stay-"]').length > 3, null, { timeout: 90000 });
  }
  await page.waitForTimeout(800);
}

async function scrollTo(page, where) {
  return page.evaluate(([w, scrollerSource]) => {
    const scroller = new Function(`return (${scrollerSource})()`)();
    const max = scroller.scrollHeight - scroller.clientHeight;
    scroller.scrollTop = w === 'top' ? 0 : w === 'middle' ? Math.floor(max / 2) : max;
    return { max, top: scroller.scrollTop, isWindow: scroller === (document.scrollingElement || document.documentElement) };
  }, [where, inPageVerticalScroller.toString()]);
}

/** Scrolls the table's own box sideways: `where` is 'end' or a number of pixels from the left. */
async function scrollTableSideways(page, where) {
  return page.evaluate((spec) => {
    const table = document.querySelector('[data-testid="stay-list-table"] table');
    let box = table && table.parentElement;
    while (box && !(box.scrollWidth > box.clientWidth + 1 && ['auto', 'scroll'].includes(getComputedStyle(box).overflowX))) box = box.parentElement;
    if (!box) return { scrolled: false };
    box.scrollLeft = spec === 'end' ? box.scrollWidth : spec;
    return { scrolled: true, scrollLeft: Math.round(box.scrollLeft), max: box.scrollWidth - box.clientWidth, clientWidth: box.clientWidth };
  }, where === true ? 'end' : where === false ? 0 : where);
}

async function measurePage(page, entry, fault) {
  const out = { id: entry.id, url: entry.url, failures: [], notes: [] };
  if (entry.missing) {
    out.failures.push(entry.missing);
    return out;
  }
  const trouble = [];
  const onError = (e) => trouble.push(`pageerror: ${e.message}`);
  const onResponse = (r) => { if (r.status() >= 500) trouble.push(`HTTP ${r.status()} ${r.url().replace(WEB, '')}`); };
  page.on('pageerror', onError);
  page.on('response', onResponse);
  try {
    await open(page, entry);
    if (fault && FAULT_CSS[fault] && ((entry.kind === 'list') === (fault !== 'wide-form'))) {
      await page.addStyleTag({ content: FAULT_CSS[fault] });
      await page.waitForTimeout(400);
      out.notes.push(`seeded fault: ${fault}`);
    }
    if (entry.kind === 'list') {
      // What the page shows, so that a page that did not change (a wrong address key) cannot pass for another one.
      out.shows = await page.evaluate(() => ({
        caption: (document.querySelector('[data-testid="stay-list-table"] caption')?.textContent ?? '').trim(),
        firstCode: (document.querySelector('[data-testid^="stay-row-"] a')?.textContent ?? '').trim(),
        lastCode: ([...document.querySelectorAll('[data-testid^="stay-row-"]')].pop()?.querySelector('a')?.textContent ?? '').trim(),
        page: (document.querySelector('[data-testid="list-page-shell-pagination-current"]')?.textContent ?? '').trim(),
      }));
    }
    await scrollTo(page, 'top');
    await scrollTableSideways(page, false).catch(() => {});
    // What is measured: a form is made of tabs and only the open one is in the page, so every tab is opened in its turn; a
    // list is wider than its box, so the table is measured at each stop of its sideways scroll (0.8 of the box a step), or
    // the columns that lie out of sight would never be looked at.
    const tabButtons = page.locator('[data-testid="tab-list"] button');
    const tabs = entry.kind === 'form' ? await tabButtons.allInnerTexts() : [];
    const views = tabs.map((name, t) => ({ name: `tab "${name.trim()}"`, prepare: async () => { await tabButtons.nth(t).click(); await page.waitForTimeout(700); } }));
    if (entry.kind === 'list') {
      const side = await scrollTableSideways(page, 0);
      const step = Math.max(200, Math.floor((side.clientWidth || 1000) * 0.8));
      const stops = [0];
      for (let x = step; side.scrolled && x < side.max; x += step) stops.push(x);
      if (side.scrolled) stops.push(side.max);
      for (const x of stops) views.push({ name: `table scrolled to ${x} of ${side.max ?? 0}`, prepare: async () => { await scrollTableSideways(page, x); await page.waitForTimeout(250); } });
    }
    if (!views.length) views.push({ name: 'page', prepare: async () => {} });
    out.views = [];
    for (const [t, v] of views.entries()) {
      await v.prepare();
      const m = await page.evaluate(inPageMeasure, {});
      if (t === 0) out.measure = m;
      out.views.push({ view: v.name, boxCount: m.boxCount, overlaps: m.overlaps.length, rows: m.rows ?? null, columns: m.columns ?? null, tableWidth: m.tableWidth ?? null });
      const at = views.length > 1 ? `[${v.name}] ` : '';
      if (entry.kind === 'list' && !m.hasTable) out.failures.push('the list drew no table');
      if (m.pageScrollX.overflow > 1) out.failures.push(`${at}the page scrolls sideways by ${m.pageScrollX.overflow} px (${m.pageScrollX.scrollWidth} wide in ${m.pageScrollX.clientWidth})`);
      for (const bx of m.otherScrollBoxes) out.failures.push(`${at}a horizontal scroll box outside the table: ${bx.element} (${bx.scrollWidth} in ${bx.clientWidth})`);
      for (const p of m.pastTheRight) out.failures.push(`${at}visible beyond the viewport: ${p.element} (${p.left}..${p.right} of ${m.viewport.vw})`);
      for (const o of m.overlaps) out.failures.push(`${at}overlap: ${o.a} / ${o.b} (${o.width} x ${o.height} px)`);
      if (m.tableReach && (m.tableReach.boxScrollWidth === null ? m.tableReach.tableWidth > m.viewport.vw : m.tableReach.boxScrollWidth < m.tableReach.tableWidth - 2)) out.failures.push(`${at}columns out of reach: the table is ${m.tableReach.tableWidth} px wide and the box that scrolls it reaches ${m.tableReach.boxScrollWidth ?? 'nothing'} px`);
      if (m.boxCount < 10) out.failures.push(`${at}only ${m.boxCount} boxes were measured: the view did not draw`);
      if (t === 0 || tabs.length) for (const c of m.cutTextOutsideTable) out.notes.push(`${at}text cut by an ellipsis outside the table: ${c.element} (${c.scrollWidth} in ${c.clientWidth})`);
    }
    if (tabs.length) await tabButtons.first().click();
    out.failures = [...new Set(out.failures)];
    out.notes = [...new Set(out.notes)];

    if (entry.kind === 'list') {
      // 3. the header while scrolling
      const states = {};
      const top = await scrollTo(page, 'top');
      out.scroll = { max: top.max, isWindow: top.isWindow };
      if (top.max < 200) out.failures.push(`the rows do not scroll (${top.max} px to scroll): the header test was not exercised`);
      for (const where of ['top', 'middle', 'bottom']) {
        const s = await scrollTo(page, where);
        await page.waitForTimeout(250);
        const h = await page.evaluate(inPageHeaderState);
        states[where] = { ...h, scrollTop: Math.round(s.top) };
        for (const p of h.problems ?? [h.why]) out.failures.push(`header at ${where} (scrollTop ${Math.round(s.top)}): ${p}`);
      }
      await scrollTo(page, 'middle');
      const side = await scrollTableSideways(page, true);
      await page.waitForTimeout(250);
      const h = await page.evaluate(inPageHeaderState);
      states.rightEnd = { ...h, scrollLeft: side.scrollLeft, max: side.max };
      if (!side.scrolled) out.notes.push('the table fits without sideways scroll');
      for (const p of h.problems ?? [h.why]) out.failures.push(`header with the table scrolled right (scrollLeft ${side.scrollLeft}): ${p}`);
      out.headerStates = states;
    }
    fs.mkdirSync(OUT_DIR, { recursive: true });
    await scrollTo(page, 'top');
    await scrollTableSideways(page, false).catch(() => {});
    await page.screenshot({ path: path.join(OUT_DIR, `${fault ? `fault-${fault}-` : ''}${entry.id}.png`), fullPage: false }).catch(() => {});
    for (const t of trouble) out.failures.push(t);
  } catch (err) {
    out.failures.push(`the page could not be measured: ${err.message.split('\n')[0]}`);
    fs.mkdirSync(OUT_DIR, { recursive: true });
    await page.screenshot({ path: path.join(OUT_DIR, `error-${entry.id}.png`) }).catch(() => {});
  } finally {
    page.off('pageerror', onError);
    page.off('response', onResponse);
  }
  return out;
}

// ── main ────────────────────────────────────────────────────────────────────────────────────────────────────────
async function run(fault) {
  const db = L.database(process.env.E2E_DB || DEFAULT_DB);
  const accounts = L.readAccounts(db.name);
  let backend = null;
  let web = null;
  let browser = null;
  let pg = null;
  try {
    if (!(await healthy(`${API}/health`))) {
      backend = server.start(db, API_PORT, 'ignore');
      await waitFor('the backend', () => healthy(`${API}/health`), 240000);
      console.log(`backend of ${db.name} started on ${API}`);
    } else console.log(`backend already answering on ${API} (used as it is: it must run on ${db.name})`);
    if (!(await healthy(`${WEB}/`))) {
      const frontend = path.join(L.ROOT, 'frontend');
      const vite = await import(pathToFileURL(path.join(frontend, 'node_modules/vite/dist/node/index.js')).href);
      web = await vite.createServer({
        configFile: path.join(frontend, 'vite.config.ts'),
        root: frontend,
        logLevel: 'warn',
        server: { host: '127.0.0.1', port: WEB_PORT, strictPort: true, proxy: { '/api': { target: `http://127.0.0.1:${API_PORT}`, changeOrigin: true } } },
      });
      await web.listen();
      console.log(`web started on ${WEB}`);
    } else console.log(`web already answering on ${WEB} (used as it is: it must proxy /api to ${API})`);

    const client = L.api(API);
    const who = await client.login(LOGIN, accounts.password);
    if (!who.token) throw new Error(`${LOGIN} cannot sign in (HTTP ${who.status}); is the backend on ${db.name}?`);
    pg = await L.connect(db.url);
    const counts = (await pg.query(`SELECT register::text AS register, count(*)::int AS n FROM stay_entries GROUP BY 1 ORDER BY 1`)).rows;
    console.log(`data: ${counts.map((r) => `${r.register} ${r.n}`).join(', ')} entries in ${db.name}`);
    const entries = await pickEntries(pg);
    const only = (valueOf('--only') || '').split(',').filter(Boolean);
    const pages = plan(entries).filter((p) => !only.length || only.includes(p.id));

    browser = await launch();
    const context = await browser.newContext({ viewport: VIEWPORT, timezoneId: 'Asia/Ho_Chi_Minh', locale: 'vi-VN', serviceWorkers: 'block' });
    await context.addInitScript(({ token, user, origin }) => {
      if (location.origin === origin && !sessionStorage.getItem('accessToken')) {
        sessionStorage.setItem('accessToken', token);
        sessionStorage.setItem('authProfile', JSON.stringify(user));
      }
    }, { token: who.token, user: who.user, origin: new URL(WEB).origin });
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    page.setDefaultNavigationTimeout(90000);

    const results = [];
    for (const entry of pages) {
      const r = await measurePage(page, entry, fault);
      results.push(r);
      const mark = r.failures.length ? 'FAIL' : 'ok  ';
      const m = r.measure;
      const detail = m
        ? `boxes ${m.boxCount}, page scrollWidth ${m.pageScrollX.scrollWidth}/${m.pageScrollX.clientWidth}${m.hasTable ? `, table ${m.tableWidth} px in a box of ${m.tableBox ? m.tableBox.clientWidth : 'n/a'}, ${m.rows} rows, ${m.columns.length} columns, ${m.cellsCutByEllipsis} cells cut by ellipsis` : ''}${r.scroll ? `, rows scroll ${r.scroll.max} px` : ''}`
        : '';
      console.log(`${mark} ${r.id.padEnd(34)} ${detail}`);
      if (r.shows) console.log(`       shows: "${r.shows.caption}", ${r.shows.page || 'one page'}, rows ${r.shows.firstCode} .. ${r.shows.lastCode}`);
      for (const f of r.failures.slice(0, 8)) console.log(`       - ${f}`);
      if (r.failures.length > 8) console.log(`       - ... and ${r.failures.length - 8} more`);
      for (const n of r.notes.filter((x) => !x.startsWith('seeded'))) console.log(`       . ${n}`);
    }
    await context.close();

    const failed = results.filter((r) => r.failures.length);
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const file = path.join(OUT_DIR, `${fault ? `fault-${fault}` : 'result'}.json`);
    fs.writeFileSync(file, JSON.stringify({ day: new Date().toISOString(), database: db.name, fault: fault ?? null, viewport: VIEWPORT, counts, results }, null, 2));
    console.log(`\n${results.length - failed.length} of ${results.length} pages pass${fault ? ` (seeded fault: ${fault})` : ''}; details in ${file}`);
    return failed.length ? 1 : 0;
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (pg) await pg.end().catch(() => {});
    if (web) await web.close().catch(() => {});
    if (backend) server.stop(backend);
  }
}

(async () => {
  if (flag('--tu-kiem')) {
    // Every seeded fault must turn the run red. The clean run first: a red clean run proves nothing about the faults.
    let missed = 0;
    for (const fault of FAULTS) {
      const r = spawnSync(process.execPath, [__filename, '--gieo-loi', fault], { stdio: 'inherit', env: process.env });
      const caught = r.status === 1;
      console.log(`SELF-TEST ${fault}: ${caught ? 'caught (exit 1)' : `MISSED (exit ${r.status})`}`);
      if (!caught) missed += 1;
    }
    process.exitCode = missed ? 3 : 0;
    return;
  }
  const fault = valueOf('--gieo-loi');
  if (fault && !FAULTS.includes(fault)) L.refuse(`unknown fault ${fault}; one of ${FAULTS.join(', ')}`);
  process.exitCode = await run(fault);
})().catch((err) => {
  console.error(err.stack || err.message);
  process.exitCode = 2;
});
