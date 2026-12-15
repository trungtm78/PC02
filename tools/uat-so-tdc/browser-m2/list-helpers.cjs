/**
 * The steps of group 01 (the register lists). Not a module of scenarios: the runner loads `gNN*.cjs` only.
 * The helpers at the top (menu, filter panel, search tags, cards, sheets of a file) may be used by other groups.
 */
const GROUP = 'Tạm đình chỉ – Đình chỉ';
const TITLES = { tdc: 'Sổ tạm đình chỉ', dc: 'Sổ đình chỉ' };
const NO_PERMISSION = /không có quyền xem/;

// ── menu, refusal ───────────────────────────────────────────────────────────────────────────────────────────────────
/** The menu as a person reads it: the lines of the sidebar. */
async function menuLines(page) {
  const text = await page.locator('aside, nav').first().innerText();
  return text.split('\n').map((l) => l.trim()).filter(Boolean);
}
const menuEntry = (page, name) => page.locator('aside, nav').first().getByText(name, { exact: true });

/** Opens the group of the two registers in the menu; false when this person has no such group. */
async function openMenuGroup(ctx, page) {
  await page.goto(`${ctx.ui.WEB}/dashboard`);
  await ctx.ui.shows(menuEntry(page, 'Bảng điều khiển'), 90000);
  await page.settle();
  const group = menuEntry(page, GROUP);
  if (!(await group.count())) return false;
  if (!(await menuEntry(page, TITLES.tdc).count()) && !(await menuEntry(page, TITLES.dc).count())) await group.first().click();
  return true;
}

/** A register the person may not read, opened by its address: words, a way home, no row (QR-26, QR-27). */
async function refusedScreen(s, ctx, page, register, who) {
  const { ui } = ctx;
  await page.goto(`${ui.WEB}${ui.PATHS[register]}`);
  const words = page.getByRole('alert').filter({ hasText: NO_PERMISSION });
  s.check(`${who}: told in Vietnamese that the right to view is missing`, await ui.shows(words, 90000), (await ui.bodyText(page)).slice(0, 500));
  const link = words.getByRole('link').first();
  s.check(`${who}: there is a way back to the home page`, (await ui.shows(link, 3000)) && (await link.getAttribute('href')) === '/dashboard', await ui.textOf(words));
  s.check(`${who}: not a single row of the register`, (await ui.rows(page).count()) === 0 && !/(TDC|DC)-\d{4}-\d/.test(await ui.bodyText(page)), (await ui.bodyText(page)).slice(0, 400));
}

// ── the filter panel, the tags, the cards ───────────────────────────────────────────────────────────────────────────
async function openFilters(ctx, page) {
  const { ui } = ctx;
  // The panel stays in the page while it is closed: the button says whether it is open.
  const toggle = ui.tid(page, 'list-page-shell-filter-toggle');
  await toggle.waitFor();
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await ui.tid(page, 'btn-apply-filters').waitFor();
}
async function apply(ctx, page) {
  const button = ctx.ui.tid(page, 'btn-apply-filters');
  const before = page.url();
  // Asked for before the click, so that the answer of the new filter cannot be missed.
  const answered = page.waitForResponse((r) => /\/stay-register\/entries\?/.test(r.url()), { timeout: 8000 }).catch(() => null);
  if (await button.isEnabled()) await button.click();
  // The address is written first and the list asks after it: a read before the answer would see the rows of the old
  // filter, and on a busy machine the question itself comes late.
  const changed = await page.waitForFunction((was) => location.href !== was, before, { timeout: 3000 }).then(() => true, () => false);
  if (changed) await answered;
  await page.waitForTimeout(150);
  await ctx.ui.listReady(page);
}
/** Closes an open choice box without choosing: Escape in the box. */
const closeBox = (page) => page.keyboard.press('Escape');

/** Chooses the options named by their exact words in a many-choice box of the panel, then applies. */
async function setMulti(ctx, page, testId, labels) {
  const { ui } = ctx;
  await openFilters(ctx, page);
  await ui.tid(page, `${testId}-trigger`).click();
  for (const label of labels) {
    await page.locator(`[data-testid^="${testId}-option-"]`).filter({ has: page.getByText(label, { exact: true }) }).first().click();
  }
  await closeBox(page);
  await apply(ctx, page);
}

/**
 * The next page of the list, read once its own rows are drawn: the pager names page 2 while the rows of page 1 are still
 * shown dimmed.
 */
async function nextPage(ctx, page) {
  const { ui } = ctx;
  const was = await ui.rows(page).first().getAttribute('data-testid');
  await ui.tid(page, 'list-page-shell-pagination').getByRole('button', { name: 'Sau' }).click();
  await page
    .waitForFunction(
      (before) => {
        const table = document.querySelector('[data-testid="stay-list-table"]');
        const first = table?.querySelector('[data-testid^="stay-row-"]')?.getAttribute('data-testid');
        return !!first && first !== before && table.getAttribute('aria-busy') !== 'true';
      },
      was,
      { timeout: 20000 },
    )
    .catch(() => {});
  await ui.listReady(page);
}

/** "Bộ lọc mọi trạng thái": every status of the box. */
async function allStatuses(ctx, page) {
  const { ui } = ctx;
  await openFilters(ctx, page);
  await ui.tid(page, 'filter-status-trigger').click();
  const options = page.locator('[data-testid^="filter-status-option-"]');
  await ui.shows(options);
  const ids = await options.evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
  for (const id of ids) await ui.tid(page, id).click();
  await closeBox(page);
  await apply(ctx, page);
}

const searchBox = (ctx, page) => ctx.ui.tid(page, 'stay-search').locator('input[role="combobox"]');
/** Types in the tag box as a person does and presses Enter. */
async function search(ctx, page, text) {
  await searchBox(ctx, page).fill(text);
  await page.waitForTimeout(150);
  await searchBox(ctx, page).press('Enter');
  await page.waitForTimeout(250);
  await ctx.ui.listReady(page);
}
/** Takes every search tag off, with the button of each tag. */
async function clearSearch(ctx, page) {
  const remove = page.getByRole('button', { name: /^Bỏ thẻ / });
  for (let i = 0; i < 8 && (await remove.count()); i += 1) {
    const before = await remove.count();
    // A tag already on its way out (the address is written, the box not yet redrawn) is not clicked a second time.
    const clicked = await remove.first().click({ timeout: 3000 }).then(() => true, () => false);
    for (let wait = 0; clicked && wait < 40 && (await remove.count()) >= before; wait += 1) await page.waitForTimeout(100);
  }
  await ctx.ui.listReady(page);
  if (await remove.count()) throw new Error('a search tag could not be taken off');
}

/** The number a card shows. */
async function cardNumber(ctx, page, key) {
  const card = ctx.ui.tid(page, `stay-card-${key}`);
  await ctx.ui.shows(card);
  await page.settle();
  const digits = /\d[\d.]*/.exec(await card.innerText());
  return digits ? Number(digits[0].replace(/\./g, '')) : null;
}
/** Chooses a card (a second click on the same card takes it off). */
async function cardClick(ctx, page, key) {
  await ctx.ui.tid(page, `stay-card-${key}`).click();
  await page.waitForTimeout(250);
  await ctx.ui.listReady(page);
}

async function columnShown(ctx, page, header) {
  return (await ctx.ui.table(page)).headers.some((h) => h.startsWith(header));
}

/** Chooses the compact row density, whatever control the toolbar draws it with. */
async function compactDensity(page, control) {
  if ((await control.evaluate((el) => el.tagName)) === 'SELECT') {
    const values = await control.locator('option').evaluateAll((els) => els.map((e) => [e.value, e.textContent]));
    await control.selectOption(values.find(([, t]) => /gọn|Thu/i.test(t))[0]);
    return;
  }
  const compact = control.getByRole('button', { name: /gọn/i });
  if (await compact.count()) return compact.first().click();
  await control.click();
  await page.getByRole('option', { name: /gọn/i }).or(page.getByRole('menuitem', { name: /gọn/i })).first().click();
}

/** The administrator's setting of what a click on a row of a list does, on the settings screen. */
async function setRowClick(ctx, page, key, value) {
  const { ui } = ctx;
  await page.goto(`${ui.WEB}/admin/settings`);
  const row = ui.tid(page, `setting-row-${key}`);
  if (!(await ui.shows(row, 60000))) return false;
  await ui.tid(page, `btn-edit-${key}`).click();
  await ui.tid(page, `edit-select-${key}`).selectOption(value);
  await ui.tid(page, `btn-save-${key}`).click();
  await page.settle();
  return (await ctx.pg.query(`SELECT "value" FROM "system_settings" WHERE "key" = $1`, [key])).rows[0]?.value === value;
}

/** The sheet of an exported file as header + data rows: the header is the row that names "Mã" or "Nội dung". */
function dataRows(sheet) {
  const at = sheet.rows.findIndex((r) => r.filter((c) => /Nội dung|^Mã|Đơn vị/.test(c)).length >= 1 && r.filter(Boolean).length > 3);
  const header = sheet.rows[at] ?? [];
  const codeColumn = header.findIndex((h) => /^Mã( bản ghi)?$/.test(String(h).trim()));
  // A data row carries a register code or a running number; the signature block under the table carries neither.
  const rows = sheet.rows
    .slice(at + 1)
    .filter((r) => r.some((c) => /^(TDC|DC)-\d{4}-\d+$/.test(String(c).trim())) || /^\d+$/.test(String(r[0]).trim()));
  return { header, rows, codeColumn };
}

// ── fixtures of the group (added on top of the named set, once per database) ────────────────────────────────────────
const LOCKED = 'uat-u-khoa';
const has = async (ctx, label) => !!(await ctx.ui.S.entryOf(ctx.pg, label));
const reviewed = (ctx, label) =>
  ctx.pg.query(
    `INSERT INTO "stay_entry_reviews" ("id","entryId","reviewedOn","period","content","createdById")
     SELECT $1, $2, DATE '2026-12-01','MONTH','Đã rà soát', $3 WHERE NOT EXISTS (SELECT 1 FROM "stay_entry_reviews" WHERE "entryId" = $2)`,
    [`uat-e-${label}-rv`, `uat-e-${label}`, ctx.ui.L.userId('cb1')],
  );

/** SDC-01-06 (the content to find) and SDC-01-11 (a locked officer who still keeps two entries). */
async function prepare(ctx) {
  const { S, L } = ctx.ui;
  if (!(await has(ctx, 'R-TIM'))) await ctx.ui.fixture(ctx, () => S.linked(ctx.pg, 'R-TIM', { content: 'Đối tượng trộm cắp tài sản tại chợ Bến Thành' }));
  await reviewed(ctx, 'R-TIM');
  await ctx.pg.query(
    `INSERT INTO "users" ("id","username","email","passwordHash","roleId","isActive","twoFaSetupRequired","firstName","lastName","phone","updatedAt")
     SELECT $1,'uat_khoa','khoa@uat.local',"passwordHash","roleId",false,false,'Khoá','Lê Văn','0900000000',now() FROM "users" WHERE "id" = $2
     ON CONFLICT ("id") DO NOTHING`,
    [LOCKED, L.userId('cb1')],
  );
  await ctx.pg.query(`INSERT INTO "user_teams" ("userId","teamId","isLeader") VALUES ($1,$2,false) ON CONFLICT DO NOTHING`, [LOCKED, L.TEAMS.t1.id]);
  for (const label of ['R-KHOA-1', 'R-KHOA-2']) {
    if (!(await has(ctx, label))) {
      await ctx.ui.fixture(ctx, () => S.linked(ctx.pg, label));
      await ctx.pg.query(`UPDATE "stay_entries" SET "custodyOfficerId" = $2 WHERE "requestKey" = $1`, [`uat:${label}`, LOCKED]);
    }
    await reviewed(ctx, label);
  }
}

/** `count` more entries of T1, so that a criterion fills more than one page. Reviewed, so no extra one is overdue. */
async function more(ctx, prefix, count, over) {
  const { S } = ctx.ui;
  if (await has(ctx, `${prefix}-01`)) return;
  const labels = [];
  await ctx.ui.fixture(ctx, async () => {
    for (let i = 1; i <= count; i += 1) {
      const label = `${prefix}-${String(i).padStart(2, '0')}`;
      const o = over(i);
      if (o.register === 'DISCONTINUATION') {
        const caseId = await S.legalCase(ctx.pg, `VA-${label}`, { status: 'DINH_CHI', severity: o.severity, occurredOn: o.occurredOn });
        await S.entry(ctx.pg, label, { ...o, case: caseId });
      } else await S.linked(ctx.pg, label, o);
      labels.push(label);
    }
  });
  for (const label of labels) await reviewed(ctx, label);
}

// ── the steps ───────────────────────────────────────────────────────────────────────────────────────────────────────
/** SDC-01-03. */
async function kindTabs(s, ctx) {
  const { ui } = ctx;
  const page = await ctx.page('tt1');
  await ui.goList(page, 'tdc');
  const common = ['Mã', 'Điều luật', 'Tội danh', 'Nội dung', 'Ngày tiếp nhận', 'Ngày xảy ra', 'Phân loại'];
  const rest = ['QĐ TĐC', 'Căn cứ', 'Thời hiệu', 'Tình trạng hồ sơ', 'Kết quả giải quyết', 'Đơn vị lưu giữ', 'Cán bộ quản lý', 'Rà soát gần nhất', 'Trạng thái', 'Ghi chú'];
  const kinds = [
    { id: 'INCIDENT', name: 'Vụ việc', columns: [...common, 'QĐ phân công', ...rest] },
    { id: 'CASE', name: 'Vụ án', columns: [...common, 'QĐ khởi tố vụ án', 'Số bị can', ...rest] },
  ];
  for (const kind of kinds) {
    await ui.goList(page, 'tdc');
    const tab = ui.tid(page, `tab-${kind.id}`);
    const counted = Number(/\(([\d.]+)\)/.exec(await ui.textOf(tab))?.[1]?.replace(/\./g, ''));
    await tab.click();
    await ui.listReady(page);
    const listed = await ui.allRows(page);
    s.check(`${kind.name}: the number on the tab (${counted}) is the number of rows of its list (${listed.length})`, counted === listed.length && counted > 0, { counted, listed: listed.length });
    const { headers } = await ui.table(page);
    const named = headers.map((h) => h.replace(/[↑↓▲▼⇅]/g, '').trim()).filter((h) => h && h !== 'Thao tác');
    const missing = kind.columns.filter((c) => !named.includes(c));
    const extra = named.filter((h) => !kind.columns.includes(h));
    s.check(`${kind.name}: the columns are those of the kind`, !missing.length && !extra.length, { missing, extra, named });
    const cells = listed.flatMap((r) => Object.values(r.cells));
    const iso = cells.filter((c) => /\b\d{4}-\d{2}-\d{2}\b/.test(c));
    s.check(`${kind.name}: no date is shown in another form than dd/mm/yyyy`, !iso.length, iso.slice(0, 5));
    const statuses = [...new Set(listed.map((r) => r.cells['Trạng thái']))];
    s.check(`${kind.name}: the status is in Vietnamese words`, statuses.every((t) => t && !/^[A-Z_]+$/.test(t)), statuses);
  }
  // The case tab: the accused of R-VA-2BC open from its "Số bị can" cell.
  await ui.goList(page, 'tdc', '?stdc_loai=CASE');
  for (let p = 0; p < 5 && !(await ui.rowOf(page, 'uat-e-R-VA-2BC').count()); p += 1) {
    await ui.tid(page, 'list-page-shell-pagination').getByRole('button', { name: 'Sau' }).click();
    await ui.listReady(page);
  }
  const url = page.url();
  await ui.rowOf(page, 'uat-e-R-VA-2BC').getByTestId('stay-accused-count').click();
  const dialog = page.getByRole('dialog');
  await ui.shows(dialog.locator('li'));
  const people = (await dialog.locator('li').allInnerTexts()).map(ui.clean);
  s.check('"Số bị can" of R-VA-2BC opens exactly the 2 accused with name and year of birth', people.length === 2 && /Phạm Văn Cảnh.*1985/.test(people[0]) && /Đỗ Văn Dũng.*1992/.test(people[1]), people);
  s.check('the list stays where it is (the click does not open the record)', page.url() === url, page.url());
}

/** SDC-01-04. */
async function defaultOrder(s, ctx) {
  const { ui } = ctx;
  const page = await ctx.page('tt1');
  await openMenuGroup(ctx, page);
  await menuEntry(page, TITLES.tdc).first().click();
  // The route is drawn a moment after the click: before it is, no loading marker exists for `listReady` to wait on.
  await ui.shows(ui.tid(page, 'stay-search'), 90000);
  await ui.shows(ui.rows(page).first(), 30000);
  await ui.listReady(page);
  const first = (await ui.table(page)).rows;
  const all = await ui.allRows(page);
  s.check('every row shown is "Đang hiệu lực"', all.length > 0 && all.every((r) => r.cells['Trạng thái'].startsWith('Đang hiệu lực')), [...new Set(all.map((r) => r.cells['Trạng thái']))]);
  s.check('page 1 has exactly 20 rows', first.length === 20, first.length);
  const key = (r) => {
    const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(r.cells['Thời hiệu'] ?? '');
    return m ? `${m[3]}${m[2]}${m[1]}` : null;
  };
  const dated = first.map(key).filter(Boolean);
  s.check('the limitation dates of page 1 rise from top to bottom', dated.length > 1 && dated.every((d, i) => !i || dated[i - 1] <= d), dated);
  const order = all.map((r) => r.id);
  const places = ['R-1999', 'R-HET-1', 'R-DO-2', 'R-DO-1'].map((l) => order.indexOf(`uat-e-${l}`));
  s.check('R-1999, then R-HET-1, then R-DO-2, then R-DO-1', places.every((p, i) => p >= 0 && (!i || places[i - 1] < p)), places);
  const lastDated = all.reduce((n, r, i) => (key(r) ? i : n), -1);
  const firstUndated = all.findIndex((r) => !key(r));
  s.check('entries with no limitation date come after every entry with one', firstUndated === -1 || lastDated < firstUndated, { lastDated, firstUndated });
  s.check('R-CDL is among the entries at the end', firstUndated >= 0 && order.indexOf('uat-e-R-CDL') >= firstUndated, { firstUndated, at: order.indexOf('uat-e-R-CDL') });
  const code = (await ui.S.entryOf(ctx.pg, 'R-PH-1')).code;
  s.check('R-PH-1 is not listed under the default status filter', !order.includes('uat-e-R-PH-1'));
  await search(ctx, page, code);
  s.check(`searching "${code}" under the default filter does not show R-PH-1`, (await ui.rowOf(page, 'uat-e-R-PH-1').count()) === 0, (await ui.table(page)).rows.map((r) => r.id));
  await clearSearch(ctx, page);
  // The header stays in sight while the rows are scrolled (QR-25).
  await ui.goList(page, 'tdc');
  const header = page.locator('[data-testid="stay-list-table"] thead th').nth(2);
  await ui.rows(page).last().scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  const box = await header.boundingBox();
  s.check('the column headers are still in sight when the last row is scrolled to', !!box && box.y >= 0 && box.y < 500 && (await header.isVisible()), box);
}

/** SDC-01-05. */
async function shortcutsAndTools(s, ctx) {
  const { ui } = ctx;
  // The column picker and the density are remembered per person: the step starts from a person who has set neither.
  await ctx.pg.query(`DELETE FROM "user_table_layouts" WHERE "userId" = $1`, [ui.L.userId('tt1')]);
  const page = await ctx.page('tt1');
  await ui.goList(page, 'tdc');
  s.check('"Tạo mới" carries the hint Alt+N', /Alt\s*\+\s*N/i.test(await ui.textOf(ui.tid(page, 'stay-create'))), await ui.textOf(ui.tid(page, 'stay-create')));
  await page.keyboard.press('Alt+n');
  s.check('Alt+N opens the form for a new entry', (await ui.shows(ui.tid(page, 'stay-form'), 60000)) && new URL(page.url()).pathname === `${ui.PATHS.tdc}/new`, page.url());
  await page.settle();
  await page.keyboard.press('Escape');
  await ui.listReady(page);
  s.check('Esc goes back to the list', new URL(page.url()).pathname === ui.PATHS.tdc, page.url());
  await page.keyboard.press('Control+k');
  await page.waitForTimeout(300);
  const focused = await page.evaluate(() => `${document.activeElement?.getAttribute('role')}|${!!document.activeElement?.closest('[data-testid="stay-search"]')}`);
  s.check('Ctrl+K puts the cursor in the search box of the list', focused === 'combobox|true', focused);
  await page.keyboard.press('Escape');

  await setMulti(ctx, page, 'filter-phan-loai', ['Nghiêm trọng']);
  const narrowed = await ui.total(page);
  const url = page.url();
  const reads = () => page.apiCalls.filter((c) => c.includes('/stay-register/entries?')).length;
  const before = reads();
  await page.locator('h1').first().click();
  await page.keyboard.press('Alt+r');
  await page.waitForTimeout(600);
  await ui.listReady(page);
  s.check('Alt+R reads the list again', reads() > before, page.apiCalls.slice(-5));
  s.check('Alt+R keeps the filter', page.url() === url && (await ui.total(page)) === narrowed, { url: page.url(), was: url });
  await ui.goList(page, 'tdc');

  const noteHeaders = async () => (await ui.table(page)).headers.filter((h) => h.startsWith('Ghi chú')).length;
  const rowHeight = async () => Math.round((await ui.rows(page).first().boundingBox()).height);
  const tall = await rowHeight();
  await ui.tid(page, 'btn-column-picker').click();
  await ui.tid(page, 'column-toggle-note').click();
  await page.locator('h1').first().click();
  await compactDensity(page, ui.tid(page, 'chon-mat-do'));
  await page.waitForTimeout(500);
  const low = await rowHeight();
  s.check('the column "Ghi chú" is gone', (await noteHeaders()) === 0, (await ui.table(page)).headers);
  s.check('the row spacing changes with the compact density', low < tall, { before: tall, after: low });
  await page.reload();
  await ui.listReady(page);
  s.check('after a reload "Ghi chú" is still hidden', (await noteHeaders()) === 0, (await ui.table(page)).headers);
  s.check('after a reload the rows are still compact', (await rowHeight()) === low, { compact: low, now: await rowHeight() });

  const th = page.locator('[data-testid="stay-list-table"] thead th').filter({ hasText: 'QĐ TĐC' });
  const dates = async () => (await ui.table(page)).rows.map((r) => /(\d{2})\/(\d{2})\/(\d{4})/.exec(r.cells['QĐ TĐC'] ?? '')).filter(Boolean).map((m) => `${m[3]}${m[2]}${m[1]}`);
  // The rows of the old order stay until the answer of the new one is in: wait for that answer, not for a quiet moment.
  const sorted = async (order) => {
    const answer = page.waitForResponse((r) => r.url().includes('sortBy=decisionDate') && r.url().includes(`sortOrder=${order}`), { timeout: 20000 });
    await ui.tid(page, 'sort-decisionDate').click();
    await answer;
    await ui.listReady(page);
  };
  await sorted('asc');
  const up = await dates();
  const upMark = await th.getAttribute('aria-sort');
  await sorted('desc');
  const down = await dates();
  const downMark = await th.getAttribute('aria-sort');
  s.check('first click on "QĐ TĐC" sorts rising', upMark === 'ascending' && up.every((d, i) => !i || up[i - 1] <= d), { upMark, up });
  s.check('second click sorts falling', downMark === 'descending' && down.every((d, i) => !i || down[i - 1] >= d), { downMark, down });
  s.check('an arrow shows the direction', (await th.locator('svg').count()) > 0);

  const actions = ui.rows(page).first().locator('td').filter({ has: page.getByTestId(/^btn-view-/) });
  const leftBefore = (await actions.boundingBox()).x;
  const scrolled = await ui.rows(page).first().evaluate((row) => {
    let box = row.parentElement;
    while (box && box.scrollWidth <= box.clientWidth + 1) box = box.parentElement;
    if (!box) return 0;
    box.scrollLeft = box.scrollWidth;
    return box.scrollLeft;
  });
  await page.waitForTimeout(300);
  const leftAfter = (await actions.boundingBox()).x;
  s.check('"Thao tác" stays at the left edge when the table is scrolled sideways', scrolled > 0 && Math.abs(leftAfter - leftBefore) < 2, { scrolled, leftBefore, leftAfter });

  await ui.goList(page, 'tdc');
  // A plain cell of the third row: "Ngày tiếp nhận" is text, not a link or a button.
  const plainCell = async (p) => {
    const at = (await ui.table(p)).headers.findIndex((h) => h.startsWith('Ngày tiếp nhận'));
    const row = ui.rows(p).nth(2);
    const id = (await row.getAttribute('data-testid')).slice('stay-row-'.length);
    await row.locator('td').nth(at).click();
    await ui.shows(ui.tid(p, 'stay-form'), 60000);
    return id;
  };
  const id = await plainCell(page);
  s.check('a click on a row opens that record to read', new URL(page.url()).pathname === `${ui.PATHS.tdc}/${id}`, { url: page.url(), id });

  // The setting of the click is the administrator's: qt changes it on its screen, and puts it back after.
  const qt = await ctx.page('qt');
  const changed = await setRowClick(ctx, qt, 'BAM_DONG_SO_TAM_DINH_CHI', 'SUA');
  s.check('the administrator sets the row click of the register to "Sửa" on the settings screen', changed, await ui.textOf(ui.tid(qt, 'setting-row-BAM_DONG_SO_TAM_DINH_CHI')));
  try {
    const again = await ctx.page('tt1');
    await ui.goList(again, 'tdc');
    const second = await plainCell(again);
    s.check('after the change a click on a row opens it to edit', new URL(again.url()).pathname === `${ui.PATHS.tdc}/${second}/edit`, again.url());
  } finally {
    await setRowClick(ctx, qt, 'BAM_DONG_SO_TAM_DINH_CHI', 'XEM');
  }
}

/** SDC-01-06. */
async function tagSearch(s, ctx) {
  const { ui } = ctx;
  const page = await ctx.page('tt1');
  await ui.goList(page, 'tdc');
  await allStatuses(ctx, page);
  const ids = async () => (await ui.allRows(page)).map((r) => r.id);
  const find = async (text, label, name) => {
    await search(ctx, page, text);
    const found = await ids();
    s.check(name, found.includes(`uat-e-${label}`), { found: found.slice(0, 10), n: found.length });
    return found;
  };
  await find('1949a/qd-dtth', 'R-1999', '"1949a/qd-dtth" (no accents, lower case) finds R-1999');
  await clearSearch(ctx, page);
  await find('tran van cu', 'R-1999', '"tran van cu" finds R-1999 by the officer column');
  await clearSearch(ctx, page);
  const market = await find('cho ben thanh', 'R-TIM', '"cho ben thanh" finds the entry by a part of its content');
  // Two values of one column widen the result ("a hoặc b", one chip); a tag of another column narrows it. The second
  // tag of the step is therefore put on the column "Nội dung", from the list of suggestions.
  await searchBox(ctx, page).fill('trom cap');
  await page.getByRole('option', { name: 'Tìm Nội dung: "trom cap"', exact: true }).click();
  await page.waitForTimeout(250);
  await ui.listReady(page);
  s.note('typing a second word and pressing Enter adds it to the "Tất cả các cột" tag as "a hoặc b" (wider list); narrowing needs the second tag on another column, which nothing on screen says');
  const both = await ids();
  const chips = await page.getByTestId('the-tim-kiem').count();
  s.check('two tags at once keep only the rows that meet both', chips === 2 && both.includes('uat-e-R-TIM') && both.every((id) => market.includes(id)), { chips, both, market });
  s.check('the total follows', (await ui.total(page)) === both.length, { total: await ui.total(page), rows: both.length });
  await clearSearch(ctx, page);
  await search(ctx, page, 'zzqq-khong-co');
  const empty = ui.tid(page, 'list-page-shell-table-empty-filtered');
  s.check('a string that is not there says "no result under the filters"', (await ui.shows(empty)) && /không có kết quả/i.test(await ui.textOf(empty)), await ui.textOf(ui.tid(page, 'stay-list-table')));
  s.check('with a button that clears the filters, not a blank page', (await empty.getByRole('button', { name: /Xo[áa] (bộ )?lọc|Xóa (bộ )?lọc/ }).count()) === 1, await ui.textOf(empty));
}

/** SDC-01-07. */
async function bulkDialogs(s, ctx) {
  const { ui } = ctx;
  const page = await ctx.page('tt1');
  await ui.goList(page, 'tdc');
  await allStatuses(ctx, page);
  await ui.tid(page, 'sort-code').click();
  await ui.listReady(page);
  const labels = ['R-TAY-1', 'R-DO-1', 'R-PH-CU'];
  const codes = {};
  for (const l of labels) {
    codes[l] = (await ui.S.entryOf(ctx.pg, l)).code;
    const box = ui.rowOf(page, `uat-e-${l}`).getByRole('checkbox');
    if (!(await box.count())) return s.notRun(`tick ${l}`, `${l} is not on the first page sorted by code`);
    await box.check();
  }
  const bar = ui.tid(page, 'stay-bulk-bar');
  s.check('the bar says 3 are chosen', /Đã chọn 3/.test(await ui.textOf(ui.tid(page, 'stay-bulk-count'))), await ui.textOf(bar));
  for (const [id, name] of [['stay-bulk-review', 'Ghi nhận rà soát'], ['stay-bulk-export', 'Xuất Excel'], ['stay-bulk-archive', 'Lưu trữ'], ['stay-bulk-delete', 'Xoá']]) {
    s.check(`the bar offers "${name}"`, await ui.shows(ui.tid(page, id), 3000), await ui.textOf(bar));
  }
  const dialog = page.getByRole('dialog');
  const line = async (code) => ui.textOf(dialog.locator('li').filter({ hasText: code }));

  await ui.tid(page, 'stay-bulk-delete').click();
  await ui.shows(dialog);
  const [tay, linked, restored] = [await line(codes['R-TAY-1']), await line(codes['R-DO-1']), await line(codes['R-PH-CU'])];
  const all = await ui.textOf(dialog);
  s.check('Delete box: R-TAY-1 is listed as deletable', !!tay && !/không xo[áa] được/i.test(tay), all);
  s.check('Delete box: R-DO-1 is listed as not deletable because it is linked to its record', /gắn.*hồ sơ|hồ sơ gốc/i.test(linked), all);
  s.check('Delete box: R-PH-CU is listed as not deletable because it is restored', /phục hồi/i.test(restored), all);
  const confirm = ui.tid(page, 'stay-bulk-delete-confirm');
  s.check('the confirm button says that 1 record will be deleted', /(^|\D)1(\D|$)/.test(await ui.textOf(confirm)), await ui.textOf(confirm));
  await dialog.getByRole('button', { name: /Không xoá|Đóng|Không|Huỷ|Hủy/ }).first().click();
  await ui.hides(dialog);

  await ui.tid(page, 'stay-bulk-archive').click();
  await ui.shows(dialog);
  const [tayA, linkedA, restoredA] = [await line(codes['R-TAY-1']), await line(codes['R-DO-1']), await line(codes['R-PH-CU'])];
  const archive = await ui.textOf(dialog);
  s.check('Archive box: R-PH-CU is listed as archivable', !!restoredA && !/không lưu trữ được/i.test(restoredA), archive);
  s.check('Archive box: R-TAY-1 and R-DO-1 are listed as not archivable because they are in force', /hiệu lực/i.test(tayA) && /hiệu lực/i.test(linkedA), archive);
  await dialog.getByRole('button', { name: /Không|Đóng|Huỷ|Hủy/ }).first().click();
  await ui.hides(dialog);

  const file = await ui.download(page, () => ui.tid(page, 'stay-bulk-export').click(), 'SDC-01-07');
  const [sheet] = await ui.readWorkbook(file.path);
  const data = dataRows(sheet);
  s.check('the Excel file has exactly the 3 chosen entries', data.rows.length === 3 && Object.values(codes).every((c) => data.rows.some((r) => r.includes(c))), { rows: data.rows.length, first: data.rows.map((r) => r.slice(0, 3)) });
  const after = (await ctx.pg.query(`SELECT count(*)::int n FROM "stay_entries" WHERE "requestKey" = ANY($1) AND "archivedAt" IS NULL`, [labels.map((l) => `uat:${l}`)])).rows[0].n;
  s.check('closing the boxes changed nothing', after === 3, after);
}

/** SDC-01-08. */
async function cardsMatchRows(s, ctx) {
  const { ui } = ctx;
  const page = await ctx.page('tt1');
  const keys = ['active', 'expiringSoon', 'expired', 'reviewOverdue', 'unlinked', 'restored', 'archived'];
  await ui.goList(page, 'tdc');
  const run = async (title) => {
    const numbers = {};
    for (const key of keys) {
      numbers[key] = await cardNumber(ctx, page, key);
      await cardClick(ctx, page, key);
      const listed = await ui.total(page);
      s.check(`${title}: card ${key} says ${numbers[key]} and its list has ${listed}`, numbers[key] === listed, { card: numbers[key], listed });
      if (key === 'expiringSoon') {
        const cells = (await ui.allRows(page)).map((r) => r.cells['Thời hiệu']);
        s.check(`${title}: "Sắp hết thời hiệu" holds only rows marked Xanh, Vàng or Đỏ`, cells.every((c) => /(Xanh|Vàng|Đỏ)/.test(c) && !/Đã hết/.test(c)), cells);
      }
      await cardClick(ctx, page, key);
    }
    return numbers;
  };
  const plain = await run('no filter');
  s.check('"Quá kỳ rà soát" of tt1 is 12', plain.reviewOverdue === 12, plain.reviewOverdue);
  await setMulti(ctx, page, 'filter-phan-loai', ['Nghiêm trọng']);
  const narrowed = await run('severity "Nghiêm trọng"');
  s.check('with the filter no card is larger than without it', keys.every((k) => narrowed[k] <= plain[k]) && keys.some((k) => narrowed[k] < plain[k]), { plain, narrowed });

  const other = await ctx.page('cb2');
  await ui.goList(other, 'tdc');
  const theirs = {};
  const units = new Set();
  for (const key of keys) {
    theirs[key] = await cardNumber(ctx, other, key);
    await cardClick(ctx, other, key);
    for (const r of await ui.allRows(other)) units.add(r.cells['Đơn vị lưu giữ']);
    await cardClick(ctx, other, key);
  }
  s.check('cb2 sees other numbers than tt1', keys.some((k) => theirs[k] !== plain[k]), { tt1: plain, cb2: theirs });
  s.check('no card of cb2 counts an entry of T1', [...units].every((u) => u === 'Tổ công tác Số 2'), [...units]);
}

/** SDC-01-09. */
async function limitationColumn(s, ctx) {
  const { ui } = ctx;
  const page = await ctx.page('tt1');
  await ui.goList(page, 'tdc');
  await allStatuses(ctx, page);
  const found = {};
  for (const label of ['R-DO-1', 'R-HET-1', 'R-VANG', 'R-XANH', 'R-KHONG-MAU', 'R-TAM', 'R-KAD', 'R-CDL', 'R-1999']) {
    const e = await ui.S.entryOf(ctx.pg, label);
    await search(ctx, page, e.code);
    const row = ui.rowOf(page, e.id);
    if (await ui.shows(row, 5000)) {
      const cells = (await ui.table(page)).rows.find((r) => r.id === e.id).cells;
      const badge = row.locator('[data-level]');
      const coloured = (await badge.count()) > 0;
      found[label] = {
        code: cells['Mã'],
        text: cells['Thời hiệu'],
        level: coloured ? await badge.first().getAttribute('data-level') : null,
        colour: coloured ? await badge.first().evaluate((el) => getComputedStyle(el).backgroundColor) : null,
      };
    } else s.check(`${label} is found by its code ${e.code}`, false, (await ui.table(page)).rows.map((r) => r.id));
    await clearSearch(ctx, page);
  }
  const t = (l) => found[l]?.text ?? '';
  const level = (l) => found[l]?.level;
  s.check('R-DO-1: "14/02/2027", red, "Đỏ · còn 2 tháng 3 ngày"', t('R-DO-1').includes('14/02/2027') && t('R-DO-1').includes('Đỏ · còn 2 tháng 3 ngày') && level('R-DO-1') === 'RED', found['R-DO-1']);
  s.check('R-HET-1: "29/11/2026", "Đã hết 12 ngày"', t('R-HET-1').includes('29/11/2026') && t('R-HET-1').includes('Đã hết 12 ngày'), found['R-HET-1']);
  s.check('R-VANG: yellow with the word "Vàng"', t('R-VANG').includes('Vàng') && level('R-VANG') === 'YELLOW', found['R-VANG']);
  s.check('R-XANH: green with the word "Xanh"', t('R-XANH').includes('Xanh') && level('R-XANH') === 'GREEN', found['R-XANH']);
  const colours = ['R-DO-1', 'R-VANG', 'R-XANH'].map((l) => found[l]?.colour);
  s.check('the three colours differ', new Set(colours).size === 3, colours);
  s.check('R-KHONG-MAU: the date 08/03/2028 and no colour', t('R-KHONG-MAU').includes('08/03/2028') && level('R-KHONG-MAU') === null, found['R-KHONG-MAU']);
  s.check('R-TAM: 20/05/2029 marked "Tạm tính"', t('R-TAM').includes('20/05/2029') && t('R-TAM').includes('Tạm tính') && level('R-TAM') === null, found['R-TAM']);
  s.check('R-KAD: "Không áp dụng", no colour', t('R-KAD').includes('Không áp dụng') && level('R-KAD') === null && !/\d{2}\/\d{2}\/\d{4}/.test(t('R-KAD')), found['R-KAD']);
  s.check('R-CDL: "Chưa đủ dữ liệu", no date', t('R-CDL').includes('Chưa đủ dữ liệu') && !/\d{2}\/\d{2}\/\d{4}/.test(t('R-CDL')), found['R-CDL']);
  s.check('R-1999: "01/03/2004", "Đã hết" with the number of days, a code TDC-1999-…', t('R-1999').includes('01/03/2004') && /Đã hết [\d.]+ ngày/.test(t('R-1999')) && /^TDC-1999-/.test(found['R-1999']?.code ?? ''), found['R-1999']);
  s.check('a level is never a colour alone', Object.values(found).every((r) => !r.level || /Xanh|Vàng|Đỏ|Đã hết/.test(r.text)), found);
  for (const [label, date] of [['R-DO-1', '14/02/2027'], ['R-HET-1', '29/11/2026']]) {
    await ui.goEntry(page, `uat-e-${label}`);
    await ui.tid(page, 'tab-limitation').click();
    const panel = ui.tid(page, 'stay-panel-limitation');
    await page.settle();
    const said = `${await ui.textOf(panel)} ${(await panel.locator('input').evaluateAll((els) => els.map((e) => e.value))).join(' ')}`;
    s.check(`the form of ${label} shows the same date as the list on the tab "Thời hiệu và rà soát"`, said.includes(date) || said.includes(date.split('/').reverse().join('-')), said.slice(0, 500));
  }
}

/** SDC-01-10. */
async function limitationRange(s, ctx) {
  const { ui } = ctx;
  const page = await ctx.page('tt1');
  await ui.goList(page, 'tdc');
  await openFilters(ctx, page);
  await ui.tid(page, 'filter-het-han-tu').fill('2027-01-20');
  await ui.tid(page, 'filter-het-han-den').fill('2027-02-14');
  await apply(ctx, page);
  const listed = await ui.allRows(page);
  const ids = listed.map((r) => r.id);
  s.check('the range 20/01/2027 to 14/02/2027 has R-DO-2 and R-DO-1 (both ends count)', ids.includes('uat-e-R-DO-2') && ids.includes('uat-e-R-DO-1'), ids);
  s.check('and not R-HET-1', !ids.includes('uat-e-R-HET-1'), ids);
  const days = listed.map((r) => /(\d{2})\/(\d{2})\/(\d{4})/.exec(r.cells['Thời hiệu'])).map((m) => (m ? `${m[3]}-${m[2]}-${m[1]}` : ''));
  s.check('every row has its limitation date inside the range', days.every((d) => d >= '2027-01-20' && d <= '2027-02-14'), days);
  s.check('the total is the number of rows listed', (await ui.total(page)) === listed.length, { total: await ui.total(page), rows: listed.length });
  // The register opens sorted by this date already: click the header until it says descending.
  const th = page.locator('[data-testid="stay-list-table"] thead th').filter({ hasText: 'Thời hiệu' });
  for (let i = 0; i < 3 && (await th.getAttribute('aria-sort')) !== 'descending'; i += 1) {
    await ui.tid(page, 'sort-limitationEndsOn').click();
    await ui.listReady(page);
  }
  const down = (await ui.table(page)).rows.map((r) => r.id);
  s.check('sorted falling, R-DO-1 stands before R-DO-2', down.indexOf('uat-e-R-DO-1') >= 0 && down.indexOf('uat-e-R-DO-1') < down.indexOf('uat-e-R-DO-2'), down);
  await openFilters(ctx, page);
  await ui.tid(page, 'filter-het-han-tu').fill('2027-02-14');
  await ui.tid(page, 'filter-het-han-den').fill('2027-01-20');
  const alert = page.getByRole('alert').filter({ hasText: /đang sau ngày|từ.*sau/i });
  s.check('a reversed range is said in words at the boxes', await ui.shows(alert, 4000), (await page.getByRole('alert').allInnerTexts()).map(ui.clean));
  const calls = page.apiCalls.length;
  await apply(ctx, page);
  const sent = page.apiCalls.slice(calls).filter((c) => c.includes('limitationEndsFrom=2027-02-14') && c.includes('limitationEndsTo=2027-01-20'));
  s.check('the reversed range is not asked of the server', !sent.length, sent);
  s.check('the words stay, so the list shown is not read as the answer to the reversed range', await ui.shows(alert, 2000), (await ui.table(page)).rows.map((r) => r.id));
}

/** SDC-01-13. */
async function listExport(s, ctx) {
  const { ui } = ctx;
  const page = await ctx.page('cb1');
  await ui.goList(page, 'tdc');
  await setMulti(ctx, page, 'filter-canh-bao', ['Đỏ']);
  if (await columnShown(ctx, page, 'Ghi chú')) {
    await ui.tid(page, 'btn-column-picker').click();
    await ui.tid(page, 'column-toggle-note').click();
    await page.locator('h1').first().click();
  }
  const total = await ui.total(page);
  const shown = (await ui.table(page)).headers.map((h) => h.replace(/[↑↓▲▼⇅]/g, '').trim()).filter((h) => h && h !== 'Thao tác');
  await openFilters(ctx, page);
  const button = ui.tid(page, 'stay-export-list');
  // The answer is held for a moment so the running state can be looked at; it is not changed.
  await page.route('**/stay-register/export/list*', async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  let busy = null;
  const file = await ui.download(
    page,
    async () => {
      await button.click();
      await page.waitForTimeout(300);
      busy = { disabled: await button.isDisabled(), spinner: await button.locator('.animate-spin').count() };
    },
    'SDC-01-13',
  );
  s.check('while the file is made the button is disabled and shows it is running', busy.disabled && busy.spinner > 0, busy);
  const said = page.getByRole('status').filter({ hasText: /xuất|tải/i });
  s.check('when it is done a message in words says so', await ui.shows(said, 5000), (await page.getByRole('status').allInnerTexts()).map(ui.clean));
  const [sheet] = await ui.readWorkbook(file.path);
  const data = dataRows(sheet);
  s.check(`the file has ${total} data rows (the total of the screen)`, data.rows.length === total && total > 0, { file: data.rows.length, screen: total });
  const headers = data.header.map(ui.clean).filter(Boolean);
  const missing = shown.filter((h) => !headers.some((x) => x.startsWith(h)));
  s.check('the file has the columns that are shown', !missing.length, { missing, headers, shown });
  s.check('and not "Ghi chú"', !headers.some((h) => /Ghi chú/.test(h)), headers);
  const at = data.header.findIndex((h) => /Thời hiệu/.test(h));
  const levels = data.rows.map((r) => r.slice(at, at + 3).join(' '));
  s.check('every row of the file is at level "Đỏ"', at >= 0 && levels.every((c) => /Đỏ/.test(c)), levels);
  const cells = data.rows.flat();
  s.check('dates in the file are dd/mm/yyyy', !cells.some((c) => /\b\d{4}-\d{2}-\d{2}\b/.test(c)) && cells.some((c) => /\b\d{2}\/\d{2}\/\d{4}\b/.test(c)), cells.filter((c) => /\d{4}-\d{2}/.test(c)).slice(0, 5));
  const unit = data.header.findIndex((h) => /Đơn vị lưu giữ/.test(h));
  const units = [...new Set(data.rows.map((r) => r[unit]))];
  s.check('no entry of another team', unit >= 0 && units.every((u) => /^(Tổ công tác Số 1|Nhóm 1 thuộc Tổ công tác Số 1)$/.test(u)), units);
}

/** SDC-01-14. */
async function fullExport(s, ctx) {
  const { ui } = ctx;
  const { L } = ui;
  const count = async () => Object.fromEntries((await ctx.pg.query(`SELECT "userId", count(*)::int n FROM "audit_logs" WHERE "action" = 'STAY_ENTRIES_EXPORTED' AND "metadata"->>'kind' = 'full' GROUP BY "userId"`)).rows.map((r) => [r.userId, r.n]));
  const before = await count();
  for (const who of ['tt1', 'ld']) {
    const page = await ctx.page(who);
    await ui.goList(page, 'tdc');
    const total = await ui.total(page);
    const columns = (await ui.table(page)).headers.filter(Boolean).length;
    await openFilters(ctx, page);
    const file = await ui.download(page, () => ui.tid(page, 'stay-export-full').click(), `SDC-01-14-${who}`);
    const [sheet] = await ui.readWorkbook(file.path);
    const data = dataRows(sheet);
    const entries = data.codeColumn >= 0 ? new Set(data.rows.map((r) => r[data.codeColumn]).filter(Boolean)).size : data.rows.length;
    s.check(`${who}: the full file has as many entries as the total (${total})`, entries === total, { entries, total, rows: data.rows.length });
    const headers = data.header.map(ui.clean).filter(Boolean);
    s.check(`${who}: the full file has more fields than the screen shows, "Ghi chú" among them`, headers.length > columns && headers.some((h) => /Ghi chú/.test(h)), { file: headers.length, screen: columns, headers });
  }
  const cb1 = await ctx.page('cb1');
  await ui.goList(cb1, 'tdc');
  await openFilters(ctx, cb1);
  s.check('cb1 is offered "đang xem" and "theo mẫu sổ"', (await ui.tid(cb1, 'stay-export-list').count()) === 1 && (await ui.tid(cb1, 'stay-export-layout').count()) === 1);
  s.check('cb1 is not offered the full export', (await ui.tid(cb1, 'stay-export-full').count()) === 0);
  const direct = await fetch(`${ui.BASE}/stay-register/export/full?register=SUSPENSION&recordKind=INCIDENT`, { headers: { Authorization: `Bearer ${cb1.token}` } });
  const type = direct.headers.get('content-type') ?? '';
  s.check('the direct call with the session of cb1 is refused with 403 and no file', direct.status === 403 && !/spreadsheet|octet/.test(type), { status: direct.status, type });

  const after = await count();
  const added = (who) => (after[L.userId(who)] ?? 0) - (before[L.userId(who)] ?? 0);
  s.check('the audit trail has the full export of tt1 and of ld, none of cb1', added('tt1') === 1 && added('ld') === 1 && !after[L.userId('cb1')], { tt1: added('tt1'), ld: added('ld'), cb1: after[L.userId('cb1')] ?? 0 });
  const qt = await ctx.page('qt');
  await qt.goto(`${ui.WEB}/activity-log`);
  await ui.shows(qt.locator('table tbody tr'), 60000);
  await qt.settle();
  const lines = qt.locator('table tbody tr').filter({ hasText: /Xuất Excel sổ/ });
  await ui.shows(lines.first(), 30000);
  const exports = [];
  for (let i = 0; i < Math.min(await lines.count(), 8); i += 1) {
    const line = ui.clean(await lines.nth(i).innerText());
    await lines.nth(i).getByRole('button', { name: /Chi tiết/ }).click();
    const extra = qt.locator('pre').filter({ hasText: '"kind"' });
    await ui.shows(extra, 10000);
    const detail = JSON.parse((await extra.innerText().catch(() => '{}')) || '{}');
    exports.push({ line, kind: detail.kind });
    await qt.mouse.click(10, 300);
    await ui.hides(extra, 10000);
  }
  const of = (who) => exports.filter((e) => e.line.includes(L.PEOPLE[who][2]) && e.line.includes(L.PEOPLE[who][1]));
  const full = (who) => of(who).filter((e) => e.kind === 'full').length;
  s.check('the activity log screen of qt shows a full export of tt1 and one of ld', full('tt1') >= 1 && full('ld') >= 1, exports);
  s.check('and no full export of cb1', full('cb1') === 0, of('cb1'));
}

/** SDC-01-15. */
async function layoutRoundTrip(s, ctx) {
  const { ui } = ctx;
  const { L, S } = ui;
  // The set of the scenario is 40 entries of T1 typed by hand: typed through the product here, once per database.
  const typed = (await ctx.pg.query(`SELECT count(*)::int n FROM "stay_entries" WHERE "decisionNumber" LIKE 'MAU-%/QĐ'`)).rows[0].n;
  const crime = (await ctx.pg.query(`SELECT "id" FROM "crimes" WHERE "articleNo" = 173 LIMIT 1`)).rows[0].id;
  for (let i = typed + 1; i <= 40; i += 1) {
    const r = await ctx.call('tt1', 'POST', '/stay-register/entries', {
      register: 'SUSPENSION', recordKind: 'INCIDENT', requestKey: `ui-0115-${ui.uniq()}`, crimeId: crime,
      content: `Bản ghi nhập tay số ${i} của bộ mẫu`, decisionNumber: `MAU-${i}/QĐ`, decisionDate: '2026-11-25',
      occurredOn: '2022-03-03', receivedOn: '2022-03-05', severity: 'NGHIEM_TRONG', legalBasisClause: 'điểm a khoản 1 Điều 148 BLTTHS', assignedTeamId: L.TEAMS.t1.id,
    });
    if (r.status >= 300) return s.notRun('the 40 typed entries of the set', `POST entry answered ${r.status} ${String(r.text).slice(0, 200)}`);
  }
  // R-TAM of the sample set is "typed by hand" and has no crime article, which the form does not allow (AC-13): the
  // article is given to it for this round trip and taken off again.
  const incomplete = await S.entryOf(ctx.pg, 'R-TAM');
  await ctx.pg.query(`UPDATE "stay_entries" SET "crimeId" = $2 WHERE "id" = $1 AND "crimeId" IS NULL`, [incomplete.id, crime]);
  try {
    await roundTrip(s, ctx);
  } finally {
    await ctx.pg.query(`UPDATE "stay_entries" SET "crimeId" = $2 WHERE "id" = $1`, [incomplete.id, incomplete.crimeId ?? null]);
  }
}

async function roundTrip(s, ctx) {
  const { ui } = ctx;
  const page = await ctx.page('tt1');
  await ui.goList(page, 'tdc');
  await setMulti(ctx, page, 'filter-don-vi', ['Tổ công tác Số 1']);
  await setMulti(ctx, page, 'filter-nguon', ['Nhập tay']);
  const total = await ui.total(page);
  s.check('the filter unit T1 + source "Nhập tay" lists the typed entries', total >= 40, total);
  await openFilters(ctx, page);
  const file = await ui.download(page, () => ui.tid(page, 'stay-export-layout').click(), 'SDC-01-15');
  const [sheet] = await ui.readWorkbook(file.path);
  await ui.tid(page, 'stay-import').click();
  await ui.shows(ui.tid(page, 'stay-import-dialog'));
  const blank = await ui.download(page, () => ui.tid(page, 'stay-import-template').click(), 'SDC-01-15-mau');
  const template = (await ui.readWorkbook(blank.path)).find((w) => w.name === sheet.name);
  s.check('the sheet has the name of a sheet of the template', !!template, { sheet: sheet.name });
  const FIRST_DATA = 4;
  const head = (w) => w.rows.slice(0, FIRST_DATA).map((r) => r.filter(Boolean).join('|'));
  const mergesOfHead = (w) => [...w.merges].filter((m) => Number(/\d+/.exec(m)[0]) <= FIRST_DATA).sort();
  s.check('the two header rows and the merged cells are those of the template', !!template && JSON.stringify(head(sheet)) === JSON.stringify(head(template)) && JSON.stringify(mergesOfHead(sheet)) === JSON.stringify(mergesOfHead(template)), { file: head(sheet), template: template && head(template), merges: [mergesOfHead(sheet), template && mergesOfHead(template)] });
  const data = sheet.rows.slice(FIRST_DATA).filter((r) => r.filter(Boolean).length > 1);
  s.check(`the file has ${total} data rows`, data.length === total, { rows: data.length, total });
  // The two columns of the suspension decision, as the header rows of the template have them.
  const decision = (template?.rows[2] ?? []).map((c, i) => (/Quyết định\s+Tạm đình chỉ/.test(c) ? i : -1)).filter((i) => i >= 0);
  const split = decision.length === 2 && template.rows[3][decision[0]] === 'Số' && template.rows[3][decision[1]] === 'Ngày';
  s.check('the decision is written as the template lays it out (number and date in its two columns)', split && data.every((r) => r[decision[0]] && !r[decision[0]].includes('\n') && /^\d{2}\/\d{2}\/\d{4}$/.test(r[decision[1]])), { decision, header: decision.map((i) => template?.rows[3][i]), first: data[0] });
  s.suspect('the decision cell is "number, new line, date"', 'the sheet "Vụ việc TĐC" of the template splits the suspension decision into the columns "Số" and "Ngày", and AC-08 asks for the layout of the template: the file follows the template');

  await ui.tid(page, 'stay-import-file').setInputFiles(file.path);
  await page.waitForTimeout(500);
  await ui.tid(page, 'stay-import-preview').click();
  if (!(await ui.shows(ui.tid(page, 'stay-import-step-preview'), 60000))) return s.check('the preview of the exported file opens', false, await ui.textOf(ui.tid(page, 'stay-import-dialog')));
  await page.settle();
  const read = page.locator('[data-testid^="stay-import-row-"]');
  const shownRows = await read.count();
  const summary = await ui.textOf(ui.tid(page, 'stay-import-summary'));
  s.check('the preview reads every row', shownRows === total, { shownRows, total, summary });
  s.check('no blocking error', (await page.getByTestId('stay-import-issue-error').count()) === 0, (await page.getByTestId('stay-import-issue-error').allInnerTexts()).slice(0, 5));
  const duplicates = await read.filter({ has: page.getByTestId('stay-import-issue-duplicate') }).count();
  s.check('every row is told to repeat an entry that is already there (none counts as new)', duplicates === total, { duplicates, total, summary });
  const first = await ui.textOf(page.getByTestId('stay-import-issue-duplicate'));
  s.check('the duplicate names the code of the entry', /TDC-\d{4}-\d{5}/.test(first), first);
  await ui.tid(page, 'stay-import-cancel').click();
}

/** SDC-01-16. */
async function emptyStates(s, ctx) {
  const { ui } = ctx;
  const { L } = ui;
  // For this scenario the administrator gives the team of kq the leader template of the register, on the server.
  const templates = L.rowsOf((await ctx.call('qt', 'GET', '/authz/templates')).body);
  const leader = templates.find((t) => t.code === 'STARTER_STAY_LEADER')?.id;
  const teams = async () => L.rowsOf((await ctx.call('qt', 'GET', '/authz/teams')).body).find((t) => (t.teamId ?? t.id) === L.TEAMS.t10.id);
  const reason = 'UAT: gán mẫu Sổ: tổ trưởng cho T10';
  const overrides = L.LEADER_KEYS.map((permission) => ({ permission, effect: 'GRANT', reach: 'TEAM_TREE', audience: 'MEMBER', reason }));
  const save = async () => ctx.call('qt', 'PUT', `/authz/teams/${L.TEAMS.t10.id}`, { mode: 'EXPLICIT', memberTemplateId: leader, overrides, expectedRevision: (await teams())?.revision ?? 0, reason });
  let set = await save();
  const fixed = (set.body?.error?.details ?? []).filter((d) => d.code === 'REACH_NOT_ALLOWED').map((d) => d.permission);
  if (fixed.length) {
    for (const o of overrides) if (fixed.includes(o.permission)) o.reach = 'ALL';
    set = await save();
  }
  if (set.status !== 200) return s.notRun('the empty register of T10', `configuring T10 answered ${set.status} ${L.short(set.body)}`);
  try {
    const kq = await ctx.page('kq');
    await ui.goList(kq, 'tdc');
    const empty = ui.tid(kq, 'list-page-shell-table-empty');
    const first = await ui.textOf(empty);
    s.check('kq is told there is no entry yet', (await ui.shows(empty)) && /chưa có bản ghi/i.test(first), first);
    s.check('the empty area offers "Tạo mới"', (await empty.getByRole('button', { name: /Tạo mới/ }).count()) === 1, first);
    s.check('the empty area offers "Nhập từ Excel"', (await empty.getByRole('button', { name: /Nhập từ Excel/ }).count()) === 1, first);
    if (await empty.getByRole('button', { name: /Tạo mới/ }).count()) {
      await empty.getByRole('button', { name: /Tạo mới/ }).click();
      s.check('"Tạo mới" of the empty area opens the new-entry form', (await ui.shows(ui.tid(kq, 'stay-form'), 60000)) && new URL(kq.url()).pathname.endsWith('/new'), kq.url());
    }

    const page = await ctx.page('tt1');
    await ui.goList(page, 'tdc');
    await search(ctx, page, 'zzqq-khong-co');
    const filtered = ui.tid(page, 'list-page-shell-table-empty-filtered');
    const second = await ui.textOf(filtered);
    s.check('with a search that finds nothing: "no result under the filters", another message', (await ui.shows(filtered)) && /không có kết quả/i.test(second) && second !== first, { first, second });
    await filtered.getByRole('button', { name: /lọc/ }).click();
    await ui.shows(ui.rows(page).first());
    await ui.listReady(page);
    s.check('"Xoá lọc" brings the full list back', (await ui.rows(page).count()) > 1, await ui.rows(page).count());

    await setMulti(ctx, page, 'filter-phan-loai', ['Nghiêm trọng']);
    await page.settle();
    await ui.listReady(page);
    const address = page.url();
    const wanted = await ui.total(page);
    // The browser cannot reach the server: every call of the register is cut off.
    await page.route('**/api/v1/stay-register/**', (route) => route.abort('connectionrefused'));
    await page.locator('h1').first().click();
    await page.keyboard.press('Alt+r');
    const failed = page.getByRole('alert').filter({ hasText: /Không tải được danh sách\./ });
    s.check('a failed load is said in Vietnamese', await ui.shows(failed, 20000), (await ui.bodyText(page)).slice(0, 600));
    s.check('with a "Thử lại" button', (await failed.getByRole('button', { name: 'Thử lại' }).count()) === 1, await ui.textOf(failed));
    s.check('it does not say there is no entry', (await ui.tid(page, 'list-page-shell-table-empty').count()) === 0);
    const cards = (await page.locator('[data-testid^="stay-card-"]').allInnerTexts()).map(ui.clean).filter((t) => !t.startsWith('Không'));
    s.check('no card shows 0', !cards.some((t) => /(^|\s)0(\s|$)/.test(t)), cards);
    await page.unroute('**/api/v1/stay-register/**');
    await failed.getByRole('button', { name: 'Thử lại' }).click();
    await ui.shows(ui.rows(page).first());
    await ui.listReady(page);
    const again = await ui.total(page);
    s.check('"Thử lại" loads the list, with the filter as it was', (await ui.rows(page).count()) > 0 && page.url() === address && again === wanted, { url: page.url(), was: address, rows: await ui.rows(page).count(), total: again, before: wanted });
  } finally {
    const revision = (await teams())?.revision ?? 0;
    const cleared = await ctx.call('qt', 'DELETE', `/authz/teams/${L.TEAMS.t10.id}?expectedRevision=${revision}`);
    if (cleared.status >= 300) console.log(`    WARNING: the permissions of T10 were not removed (HTTP ${cleared.status}); SDC-01-02 expects kq to have none`);
  }
}

/** SDC-01-17. */
async function discontinuationList(s, ctx) {
  const { ui } = ctx;
  const page = await ctx.page('tt1');
  await ui.goList(page, 'dc');
  s.check('no tab for Vụ việc / Vụ án', (await page.locator('[data-testid^="tab-INCIDENT"], [data-testid^="tab-CASE"]').count()) === 0);
  const headers = (await ui.table(page)).headers.map((h) => h.replace(/[↑↓▲▼⇅]/g, '').trim()).filter(Boolean);
  s.check('the columns are those of a discontinued case', ['QĐ khởi tố vụ án', 'QĐ đình chỉ', 'Số bị can'].every((h) => headers.includes(h)) && !headers.includes('QĐ phân công') && !headers.includes('QĐ TĐC'), headers);
  const cards = page.locator('[data-testid^="stay-card-"]');
  await page.settle();
  const list = await cards.evaluateAll((els) => els.map((e) => ({ key: e.getAttribute('data-testid').slice('stay-card-'.length), text: e.innerText.replace(/\s+/g, ' ') })));
  const wanted = ['Đang hiệu lực', 'Còn thời hiệu', 'Đã hết thời hiệu', 'Chưa gắn hồ sơ gốc', 'Đã phục hồi', 'Đã lưu trữ'];
  s.check('exactly the six cards', list.length === 6 && wanted.every((w) => list.some((c) => c.text.includes(w))), list.map((c) => c.text));
  s.check('no "Sắp hết thời hiệu" and no "Quá kỳ rà soát" card', !list.some((c) => /Sắp hết|Quá kỳ/.test(c.text)), list.map((c) => c.text));
  for (const { key } of list) {
    const number = await cardNumber(ctx, page, key);
    await cardClick(ctx, page, key);
    const listed = await ui.total(page);
    s.check(`card ${key} says ${number} and its list has ${listed}`, number === listed, { number, listed });
    await cardClick(ctx, page, key);
  }
  for (const [label, words] of [['R-DC-1', 'Còn thời hiệu tới 05/05/2030'], ['R-DC-HET', 'Đã hết thời hiệu']]) {
    const e = await ui.S.entryOf(ctx.pg, label);
    await search(ctx, page, e.code);
    const row = ui.rowOf(page, e.id);
    const cells = (await ui.table(page)).rows.find((r) => r.id === e.id)?.cells;
    s.check(`${label} shows "${words}"`, !!cells && cells['Thời hiệu'].includes(words), cells ?? 'not found');
    s.check(`${label} has no warning colour`, (await row.locator('[data-level]').count()) === 0);
    await clearSearch(ctx, page);
  }
}

/** SDC-01-18. */
async function discontinuationTools(s, ctx) {
  const { ui } = ctx;
  const page = await ctx.page('tt1');
  await openMenuGroup(ctx, page);
  await menuEntry(page, TITLES.dc).first().click();
  await ui.shows(ui.tid(page, 'stay-search'), 90000);
  await ui.shows(ui.rows(page).first(), 30000);
  await ui.listReady(page);
  const first = (await ui.table(page)).rows;
  s.check('by default only "Đang hiệu lực", 20 rows a page', first.length === 20 && first.every((r) => r.cells['Trạng thái'].startsWith('Đang hiệu lực')), { rows: first.length, statuses: [...new Set(first.map((r) => r.cells['Trạng thái']))] });
  await page.keyboard.press('Alt+n');
  await ui.shows(ui.tid(page, 'stay-form'), 60000);
  s.check('Alt+N opens "Thêm mới bản ghi sổ đình chỉ"', await ui.shows(page.getByText('Thêm mới bản ghi sổ đình chỉ').first(), 5000), (await ui.bodyText(page)).slice(0, 300));
  await page.settle();
  await page.keyboard.press('Escape');
  await page.waitForURL((url) => !url.pathname.endsWith('/new'), { timeout: 10000 }).catch(() => {});
  await ui.shows(ui.tid(page, 'stay-search'), 30000);
  await ui.shows(ui.rows(page).first(), 30000);
  await ui.listReady(page);
  await page.keyboard.press('Control+k');
  await page.waitForTimeout(300);
  const focused = await page.evaluate(() => `${document.activeElement?.getAttribute('role')}|${!!document.activeElement?.closest('[data-testid="stay-search"]')}`);
  s.check('Ctrl+K goes to the search box', focused === 'combobox|true', focused);
  await page.keyboard.press('Escape');
  const target = await ui.S.entryOf(ctx.pg, 'R-DC-1');
  // Words of its content, typed without accents and in lower case.
  const plain = target.content.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
  await search(ctx, page, plain);
  s.check(`"${plain}" finds R-DC-1`, (await ui.rowOf(page, target.id).count()) === 1, (await ui.table(page)).rows.map((r) => r.id));
  await clearSearch(ctx, page);
  await openFilters(ctx, page);
  await ui.tid(page, 'filter-don-vi-trigger').click();
  await ui.tid(page, 'filter-don-vi-search').fill('so 1');
  const option = page.locator('[data-testid^="filter-don-vi-option-"]').filter({ has: page.getByText('Tổ công tác Số 1', { exact: true }) });
  s.check('"so 1" offers "Tổ công tác Số 1" in the unit box', await ui.shows(option, 5000), await page.locator('[data-testid^="filter-don-vi-option-"]').allInnerTexts());
  await option.first().click();
  await closeBox(page);
  await apply(ctx, page);
  const th = page.locator('[data-testid="stay-list-table"] thead th').filter({ hasText: 'QĐ đình chỉ' });
  for (let i = 0; i < 3 && (await th.getAttribute('aria-sort')) !== 'descending'; i += 1) {
    await ui.tid(page, 'sort-decisionDate').click();
    await ui.listReady(page);
  }
  await nextPage(ctx, page);
  const wanted = { ids: (await ui.table(page)).rows.map((r) => r.id), url: page.url() };
  await ui.rows(page).first().getByTestId(/^btn-view-/).click();
  await ui.shows(ui.tid(page, 'stay-form'), 60000);
  await page.settle();
  await page.goBack();
  await ui.shows(ui.rows(page).first(), 30000);
  await ui.listReady(page);
  const back = { ids: (await ui.table(page)).rows.map((r) => r.id), url: page.url(), pager: await ui.pager(page), sort: await th.getAttribute('aria-sort') };
  s.check('Back returns to page 2 with the filter and the order', back.pager.page === 2 && back.sort === 'descending' && JSON.stringify(back.ids) === JSON.stringify(wanted.ids) && back.url === wanted.url, { back, wanted });
  s.check('the address carries the choices', /don_vi=/.test(back.url) && /page=2/.test(back.url) && /sort|order/i.test(back.url), back.url);
  const total = back.pager.total;
  const shown = (await ui.table(page)).headers.map((h) => h.replace(/[↑↓▲▼⇅]/g, '').trim()).filter((h) => h && h !== 'Thao tác');
  await openFilters(ctx, page);
  const file = await ui.download(page, () => ui.tid(page, 'stay-export-list').click(), 'SDC-01-18');
  const [sheet] = await ui.readWorkbook(file.path);
  const data = dataRows(sheet);
  const headers = data.header.map(ui.clean).filter(Boolean);
  s.check('the exported file has the total of rows', data.rows.length === total, { file: data.rows.length, total });
  s.check('and the columns shown', shown.every((h) => headers.some((x) => x.startsWith(h))), { shown, headers });
  await search(ctx, page, 'zzqq-khong-co');
  const empty = ui.tid(page, 'list-page-shell-table-empty-filtered');
  s.check('a string that is not there: "no result under the filters" with a clear button', (await ui.shows(empty)) && /không có kết quả/i.test(await ui.textOf(empty)) && (await empty.getByRole('button', { name: /lọc/ }).count()) === 1, await ui.textOf(empty));
  await clearSearch(ctx, page);
  await ui.rows(page).nth(0).getByRole('checkbox').check();
  await ui.rows(page).nth(1).getByRole('checkbox').check();
  s.check('the bulk bar says 2 are chosen', /Đã chọn 2/.test(await ui.textOf(ui.tid(page, 'stay-bulk-count'))), await ui.textOf(ui.tid(page, 'stay-bulk-bar')));
}

/** SDC-01-12. */
async function stateKept(s, ctx) {
  const { ui } = ctx;
  const page = await ctx.page('tt1');
  await ui.goList(page, 'tdc');
  await setMulti(ctx, page, 'filter-phan-loai', ['Nghiêm trọng']);
  const thOf = (p) => p.locator('[data-testid="stay-list-table"] thead th').filter({ hasText: 'QĐ TĐC' });
  for (let i = 0; i < 3 && (await thOf(page).getAttribute('aria-sort')) !== 'descending'; i += 1) {
    await ui.tid(page, 'sort-decisionDate').click();
    await ui.listReady(page);
  }
  await nextPage(ctx, page);
  const state = async (p) => ({ ids: (await ui.table(p)).rows.map((r) => r.id), pager: await ui.pager(p), sort: await thOf(p).getAttribute('aria-sort') });
  const wanted = await state(page);
  s.check('on page 2, severity "Nghiêm trọng", "QĐ TĐC" falling', wanted.pager.page === 2 && wanted.sort === 'descending' && wanted.ids.length > 2, wanted);
  const address = page.url();
  s.check('the choices are on the address', /phan_loai=NGHIEM_TRONG/.test(address) && /page=2/.test(address) && /sort|order/i.test(address), address);
  const same = async (p, name) => {
    await ui.listReady(p);
    const now = await state(p);
    s.check(name, now.pager.page === 2 && now.sort === 'descending' && JSON.stringify(now.ids) === JSON.stringify(wanted.ids) && now.pager.total === wanted.pager.total && /phan_loai=NGHIEM_TRONG/.test(p.url()), { url: p.url(), now, wanted });
  };
  const open = async () => {
    await ui.rows(page).nth(2).getByTestId(/^btn-view-/).click();
    await ui.shows(ui.tid(page, 'stay-form'), 60000);
    await page.settle();
  };
  await open();
  s.check('the third row opens its record', new URL(page.url()).pathname === `${ui.PATHS.tdc}/${wanted.ids[2]}`, page.url());
  await page.getByTestId('form-action-bar').getByRole('button', { name: /Quay lại|Về danh sách/ }).first().click();
  await same(page, 'the back button of the form returns to the same page, filter and order');
  await open();
  await page.goBack();
  await same(page, 'Back of the browser returns to the same page, filter and order');
  await page.reload();
  await same(page, 'F5 keeps the three');
  // A second tab of the same session, opened on the copied address.
  const fresh = await ctx.page('tt1');
  await fresh.goto(address);
  await ui.shows(ui.rows(fresh), 90000);
  await same(fresh, 'a new tab with the copied address shows the same page, filter, order and total');
}

/** SDC-01-11. */
async function filterCriteria(s, ctx) {
  const { ui } = ctx;
  const { L, S } = ui;
  const imported = await ensureImportBatch(ctx);
  if (imported.problem) s.notRun('a confirmed import batch of 300 rows', imported.problem);
  const page = await ctx.page('ld');
  await ui.goList(page, 'tdc');
  await openFilters(ctx, page);
  const reset = async () => {
    await ui.goList(page, 'tdc');
    await openFilters(ctx, page);
  };
  /** The rows of the result: all of them when they are few, else the first and the last page. */
  const sample = async () => {
    const p = await ui.pager(page);
    if (p.pages <= 6) {
      const list = await ui.allRows(page);
      return { rows: list, listed: list.length, total: p.total ?? list.length };
    }
    const head = (await ui.table(page)).rows;
    await nextPage(ctx, page);
    const second = (await ui.table(page)).rows;
    const url = new URL(page.url());
    url.searchParams.set('stdc_page', String(p.pages));
    await page.goto(url.href);
    await ui.shows(ui.rows(page).first(), 30000);
    await ui.listReady(page);
    const tail = (await ui.table(page)).rows;
    return { rows: [...head, ...second, ...tail], listed: (p.pages - 1) * 20 + tail.length, total: p.total };
  };
  const facts = async (rowsOfList) =>
    (await ctx.pg.query(
      `SELECT e."id", e."incidentId", e."caseId", e."limitationEndsOn", e."limitationMode", e."missingDecision", e."missingInfo", e."officerUnassigned", u."isActive" AS "officerActive", e."assignedTeamId"
         FROM "stay_entries" e LEFT JOIN "users" u ON u."id" = e."custodyOfficerId" WHERE e."id" = ANY($1)`,
      [rowsOfList.map((r) => r.id)],
    )).rows;

  // ── criteria with a value chosen in a type-to-search box ──
  const value = async (name, testId, typed, label, column, matches) => {
    await reset();
    const trigger = ui.tid(page, `${testId}-trigger`);
    if (!(await trigger.count())) return s.check(`${name}: the box is offered`, false, 'no such box in the panel');
    await trigger.click();
    const box = ui.tid(page, `${testId}-search`);
    const searchable = (await box.count()) > 0;
    s.check(`${name}: the box is type-to-search, not a plain drop-down`, searchable);
    if (searchable && typed) await box.fill(typed);
    await page.waitForTimeout(300);
    const options = page.locator(`[data-testid^="${testId}-option-"]`);
    const offered = (await options.allInnerTexts()).map(ui.clean);
    const wanted = label ? options.filter({ has: page.getByText(label, { exact: true }) }) : options;
    if (!(await wanted.count())) return s.check(`${name}: typing "${typed}" offers ${label ?? 'a choice'}`, false, offered.slice(0, 8));
    const chosen = label ?? offered[0];
    s.check(`${name}: typing "${typed}" offers "${chosen}"`, true);
    await wanted.first().click();
    await closeBox(page);
    await apply(ctx, page);
    const got = await sample();
    s.check(`${name} = "${chosen}": the total is the number of rows listed`, got.total === got.listed, got.total === got.listed ? undefined : { total: got.total, listed: got.listed });
    if (!got.rows.length) {
      s.note(`${name} = "${chosen}" lists nothing in the sample data: the column check had no row to look at`);
      return null;
    }
    const wrong = column ? got.rows.filter((r) => !(matches ?? ((cell) => cell.includes(chosen)))(r.cells[column] ?? '')) : [];
    if (column) s.check(`${name} = "${chosen}": every row shown meets it (column "${column}")`, !wrong.length, wrong.slice(0, 3).map((r) => r.cells[column]));
    return { chosen, ...got };
  };

  const statusGot = await value('trạng thái bản ghi', 'filter-status', 'da phuc', 'Đã phục hồi', 'Trạng thái');
  void statusGot;
  await value('mức cảnh báo', 'filter-canh-bao', 'do', 'Đỏ', 'Thời hiệu', (c) => /Đỏ/.test(c));
  await value('phân loại tội phạm', 'filter-phan-loai', 'nghiem', 'Nghiêm trọng', 'Phân loại', (c) => c === 'Nghiêm trọng');
  const crime = await value('điều luật', 'filter-dieu-luat', 'trom', null, null);
  if (crime) {
    const bad = crime.rows.filter((r) => !/173/.test(r.cells['Điều luật'] ?? ''));
    s.check('điều luật: every row shown is of article 173', !bad.length, bad.slice(0, 3).map((r) => r.cells['Điều luật']));
  }
  await value('đơn vị lưu giữ', 'filter-don-vi', 'so 1', 'Tổ công tác Số 1', 'Đơn vị lưu giữ', (c) => c === 'Tổ công tác Số 1');
  const officer = L.PEOPLE.cb1;
  const officerName = `${officer[1]} ${officer[2]}`;
  const plain = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
  await value('cán bộ quản lý', 'filter-can-bo', plain(officer[2]), null, null).then(async (got) => {
    if (got) s.check(`cán bộ quản lý: every row shown has the chosen officer`, new Set(got.rows.map((r) => r.cells['Cán bộ quản lý'])).size === 1, [...new Set(got.rows.map((r) => r.cells['Cán bộ quản lý']))].concat(officerName));
  });
  for (const [name, testId, column] of [['tình trạng hồ sơ', 'filter-tinh-trang', 'Tình trạng hồ sơ'], ['kết quả giải quyết', 'filter-ket-qua', 'Kết quả giải quyết']]) {
    await value(name, testId, '', null, column);
  }
  await value('nguồn', 'filter-nguon', 'tu vu viec', 'Từ Vụ việc', null);
  await value('kỳ của lần rà soát gần nhất', 'filter-ky-ra-soat', 'thang', 'Tháng', null);

  // ── date ranges ──
  for (const [name, from, to, column, day] of [
    ['ngày QĐ', 'filter-qd-tu', 'filter-qd-den', 'QĐ TĐC', '2026-04-01'],
    ['ngày hết thời hiệu', 'filter-het-han-tu', 'filter-het-han-den', 'Thời hiệu', '2027-02-14'],
  ]) {
    await reset();
    await ui.tid(page, from).fill(day);
    await ui.tid(page, to).fill(day);
    await apply(ctx, page);
    const got = await sample();
    const shownDay = day.split('-').reverse().join('/');
    s.check(`${name} = ${shownDay} (both ends): rows are listed and each carries that day`, got.rows.length > 0 && got.rows.every((r) => (r.cells[column] ?? '').includes(shownDay)), got.rows.slice(0, 3).map((r) => r.cells[column]));
    s.check(`${name}: the total is the number of rows listed`, got.total === got.listed, { total: got.total, listed: got.listed });
  }

  // ── yes / no criteria: each on, its rows read, then off ──
  const yesNo = async (name, testId, choice, meets, must = []) => {
    await reset();
    if (!(await ui.tid(page, `${testId}-trigger`).count())) return s.check(`${name}: the box is offered`, false, 'no such box');
    await ui.tid(page, `${testId}-trigger`).click();
    s.check(`${name}: the box is type-to-search`, (await ui.tid(page, `${testId}-search`).count()) > 0);
    await page.locator(`[data-testid^="${testId}-option-"]`).filter({ hasText: choice }).first().click();
    await apply(ctx, page);
    const got = await sample();
    const db = await facts(got.rows);
    const wrong = db.filter((row) => !meets(row));
    s.check(`${name}: every row shown meets it`, got.rows.length > 0 && !wrong.length, { rows: got.rows.length, wrong: wrong.slice(0, 3) });
    s.check(`${name}: the total is the number of rows listed`, got.total === got.listed, { total: got.total, listed: got.listed });
    if (must.length) {
      const list = await ui.goList(page, 'tdc', new URL(page.url()).search.replace(/&?stdc_page=\d+/, '')).then(() => ui.allRows(page));
      const ids = list.map((r) => r.id);
      for (const label of must) s.check(`${name}: has ${label}`, ids.includes(`uat-e-${label}`), ids.length);
    }
  };
  await yesNo('chưa gắn hồ sơ gốc', 'filter-gan-ho-so', 'Chưa gắn', (r) => !r.incidentId && !r.caseId);
  await yesNo('đã gắn hồ sơ gốc', 'filter-gan-ho-so', 'Đã gắn', (r) => r.incidentId || r.caseId);
  await yesNo('chưa tính được thời hiệu', 'filter-chua-tinh', 'Có', (r) => !r.limitationEndsOn, ['R-CDL']);
  await yesNo('thiếu quyết định', 'filter-thieu-qd', 'Không', (r) => !r.missingDecision);
  await yesNo('thiếu thông tin', 'filter-thieu-tt', 'Không', (r) => !r.missingInfo);
  await yesNo('chưa gán cán bộ hoặc cán bộ đã ngừng', 'filter-thieu-can-bo', 'Có', (r) => r.officerUnassigned || r.officerActive === false, ['R-1999', 'R-KHOA-1', 'R-KHOA-2']);
  await yesNo('chưa có đơn vị lưu giữ', 'filter-chua-co-don-vi', 'Có', (r) => !r.assignedTeamId, ['R-KHONG-TO']);

  await reset();
  await ui.tid(page, 'filter-qua-ky-ra-soat-trigger').click();
  await page.locator('[data-testid^="filter-qua-ky-ra-soat-option-"]').filter({ hasText: 'Có' }).first().click();
  await apply(ctx, page);
  await setMulti(ctx, page, 'filter-don-vi', ['Tổ công tác Số 1']);
  const overdue = await ui.allRows(page);
  s.check('"Quá kỳ rà soát" + unit T1 lists exactly 12 rows (R-QH-01..12)', overdue.length === 12 && overdue.every((r) => /^uat-e-R-QH-\d\d$/.test(r.id)), overdue.map((r) => r.id));

  // ── the import batch: the box "Lượt nhập" of the panel (ld only reads, so the history of imports is not his) ──
  if (!imported.problem) {
    await reset();
    const trigger = ui.tid(page, 'filter-luot-nhap-trigger');
    if (s.check('lượt nhập: the box is offered', (await trigger.count()) > 0)) {
      await trigger.click();
      s.check('lượt nhập: the box is type-to-search', (await ui.tid(page, 'filter-luot-nhap-search').count()) > 0);
      const option = ui.tid(page, `filter-luot-nhap-option-${imported.id}`);
      if (s.check('lượt nhập: the batch is offered', await ui.shows(option, 8000))) {
        await option.click();
        await closeBox(page);
        await apply(ctx, page);
        const total = await ui.total(page);
        s.check(`lượt nhập: the list of the batch has the ${imported.rows} rows of the F-300 import`, total === imported.rows && /luot_nhap=/.test(page.url()), { total, rows: imported.rows, url: page.url() });
      }
    }
  }

  // ── three at once, then clear ──
  await ui.goList(page, 'tdc');
  await setMulti(ctx, page, 'filter-don-vi', ['Tổ công tác Số 1']);
  await setMulti(ctx, page, 'filter-canh-bao', ['Đỏ']);
  await setMulti(ctx, page, 'filter-nguon', ['Từ Vụ việc']);
  const three = await ui.allRows(page);
  const ids = three.map((r) => r.id);
  s.check('unit T1 + level "Đỏ" + source "Từ Vụ việc": R-DO-1 and R-DO-2 are there', ids.includes('uat-e-R-DO-1') && ids.includes('uat-e-R-DO-2'), ids);
  s.check('and every row meets all three', three.every((r) => r.cells['Đơn vị lưu giữ'] === 'Tổ công tác Số 1' && /Đỏ/.test(r.cells['Thời hiệu'])), three.slice(0, 5).map((r) => r.cells));
  await ui.tid(page, 'list-page-shell-reset-filters').click();
  await ui.listReady(page);
  const cleared = (await ui.table(page)).rows;
  s.check('"Xoá lọc" brings back the default list (only "Đang hiệu lực")', !/stdc_(don_vi|canh_bao|nguon|status)=/.test(page.url()) && cleared.length === 20 && cleared.every((r) => r.cells['Trạng thái'].startsWith('Đang hiệu lực')), { url: page.url(), rows: cleared.length });
  void S;
}

/** A confirmed F-300 import of 300 sound rows of T1 with recent decisions (so none is overdue), once per database. */
async function ensureImportBatch(ctx) {
  // A batch of this scenario's own file (`UI…/QĐ-TĐC`): the 300 rows of the volume data have been worked on since they
  // were imported (merged, expired, archived), so the list of that batch no longer holds 300 entries in force.
  const own = `SELECT "importBatchId" AS id, count(*)::int n FROM "stay_entries" WHERE "decisionNumber" LIKE 'UI%/QĐ-TĐC' AND "importBatchId" IS NOT NULL GROUP BY 1`;
  const done = (await ctx.pg.query(own)).rows[0];
  if (done?.n === 300) return { rows: done.n, id: done.id };
  const { L } = ctx.ui;
  const X = require('../sinh-tep-excel.cjs');
  const day = (i) => `2026-${i % 40 < 15 ? '11' : '12'}-${String(i % 40 < 15 ? 15 + (i % 40) : 1 + (i % 10)).padStart(2, '0')}`;
  const rows = Array.from({ length: 300 }, (_, i) => ({
    id: `UI${i + 1}`, article: 173, content: `UI${i + 1}: Vụ việc mẫu của tệp Excel`, occurredOn: '2024-03-03', severity: 'NGHIEM_TRONG',
    decisionNumber: `UI${i + 1}/QĐ-TĐC`, decisionDate: day(i), team: 't1', officer: 'cb1', D: '2034-03-03', note: null, legalBasisClause: 'điểm a khoản 1 Điều 148 BLTTHS',
  }));
  const names = { cb1: { lastName: L.PEOPLE.cb1[1], firstName: L.PEOPLE.cb1[2] } };
  const bytes = await X.sheetFile(rows, { t1: L.TEAMS.t1.name }, names);
  const form = new FormData();
  form.append('file', new Blob([bytes]), 'ui-300.xlsx');
  form.append('recordKind', 'INCIDENT');
  const res = await fetch(`${ctx.ui.BASE}/stay-register/import/preview`, { method: 'POST', headers: { Authorization: `Bearer ${ctx.tk.tt1}` }, body: form });
  const body = await res.json().catch(() => null);
  const preview = body?.data ?? body;
  if (!res.ok || !preview?.previewId) return { problem: `the preview answered ${res.status}` };
  const confirm = await ctx.call('tt1', 'POST', '/stay-register/import/confirm', { previewId: preview.previewId, choices: [] });
  if (confirm.status >= 300) return { problem: `the confirm answered ${confirm.status} ${String(confirm.text).slice(0, 200)}` };
  const made = (await ctx.pg.query(own)).rows[0];
  return made?.n === 300 ? { rows: made.n, id: made.id } : { problem: `${made?.n ?? 0} of 300 rows were written` };
}

module.exports = {
  GROUP, TITLES, menuEntry, menuLines, openMenuGroup, refusedScreen,
  openFilters, apply, setMulti, allStatuses, search, clearSearch, cardNumber, cardClick, columnShown, setRowClick, dataRows,
  prepare, more,
  kindTabs, defaultOrder, shortcutsAndTools, tagSearch, bulkDialogs, cardsMatchRows, limitationColumn, limitationRange,
  filterCriteria, stateKept, listExport, fullExport, layoutRoundTrip, emptyStates, discontinuationList, discontinuationTools,
};
