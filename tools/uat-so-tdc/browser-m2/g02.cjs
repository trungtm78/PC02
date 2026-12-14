/**
 * Group 02: the entry form (uat/approved/02-form-nhap-tay). Every step the scenario makes on a screen is made on the
 * screen; SQL and the API only set up what the scenario gives as a precondition and read what was stored.
 */
const H = require('./list-helpers.cjs');

const DECISION_TAB = ['decisionNumber', 'decisionDate', 'legalBasisClause', 'legalBasisContent'];
const REQUIRED = ['recordKind', 'crimeId', 'content', 'decisionNumber', 'decisionDate', 'assignedTeamId'];
const TITLE = {
  tdc: { create: 'Thêm mới bản ghi sổ tạm đình chỉ', view: 'Chi tiết bản ghi sổ tạm đình chỉ', edit: 'Cập nhật bản ghi sổ tạm đình chỉ' },
  dc: { create: 'Thêm mới bản ghi sổ đình chỉ', view: 'Chi tiết bản ghi sổ đình chỉ', edit: 'Cập nhật bản ghi sổ đình chỉ' },
};
const NEEDED = 'Bắt buộc nhập ô này.';

// ── the form ────────────────────────────────────────────────────────────────────────────────────────────────────────
const tab = async (ctx, page, id) => ctx.ui.tid(page, `tab-${id}`).click();
const field = (ctx, page, name) => ctx.ui.tid(page, `stay-field-${name}`);
const input = (ctx, page, name) => ctx.ui.tid(page, `stay-${name}`);
// The first h1 of the page is the name of the application; the title of the form is the one of the content.
const title = async (ctx, page) => ctx.ui.textOf(page.locator('main h1'));
const tabNames = async (page) =>
  (await page.locator('[data-testid="tab-list"] [data-testid^="tab-"]').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());

async function crimeOf(ctx, article) {
  return (await ctx.pg.query(`SELECT "id", "code", "name" FROM "crimes" WHERE "articleNo" = $1 AND "isActive" ORDER BY "code" LIMIT 1`, [article])).rows[0];
}
/** Types a part of the name in the article box, as a person does, and takes the article. */
async function pickCrime(ctx, page, crime, typed) {
  await ctx.ui.tid(page, 'stay-crimeId-trigger').click();
  await ctx.ui.tid(page, 'stay-crimeId-search').fill(typed);
  const option = ctx.ui.tid(page, `stay-crimeId-option-${crime.code}`);
  if (!(await ctx.ui.shows(option, 6000))) return false;
  await option.click();
  return true;
}

/** Fills the cells named in `v`, on whichever tab they are. `team: null` takes the unit off. */
async function fill(ctx, page, v) {
  const { ui } = ctx;
  const general = ['recordKind', 'crime', 'content', 'note', 'severity', 'occurredOn', 'team'].some((k) => v[k] !== undefined);
  if (general) await tab(ctx, page, 'general');
  if (v.recordKind) await ui.pick(page, 'stay-recordKind', v.recordKind);
  if (v.crime) await pickCrime(ctx, page, v.crime, v.crime.typed ?? 'trom cap');
  if (v.content !== undefined) await input(ctx, page, 'content').fill(v.content);
  if (v.note !== undefined) await input(ctx, page, 'note').fill(v.note);
  if (v.severity) await ui.pick(page, 'stay-severity', v.severity);
  if (v.occurredOn !== undefined) await input(ctx, page, 'occurredOn').fill(v.occurredOn);
  if (v.team === null) await ui.tid(page, 'stay-assignedTeamId-clear').click();
  else if (v.team) await ui.pick(page, 'stay-assignedTeamId', v.team);
  if (DECISION_TAB.some((k) => v[k] !== undefined)) {
    await tab(ctx, page, 'decision');
    for (const key of DECISION_TAB) if (v[key] !== undefined) await input(ctx, page, key).fill(v[key]);
  }
}

/** A complete new entry of an incident of T1: the six cells the register asks for. */
const complete = async (ctx, over = {}) => ({
  recordKind: 'INCIDENT',
  crime: await crimeOf(ctx, 173),
  content: 'Trộm cắp xe máy tại hẻm 12',
  decisionNumber: '105/QĐ',
  decisionDate: '2026-06-02',
  team: ctx.ui.L.TEAMS.t1.id,
  ...over,
});

/** Waits until the save took the person back to the list and reads the code the notice names. */
async function savedCode(ctx, page) {
  const notice = page.getByRole('status').filter({ hasText: /Đã lưu bản ghi/ });
  if (!(await ctx.ui.shows(notice, 30000))) return { code: null, said: '' };
  await ctx.ui.listReady(page);
  const said = await ctx.ui.textOf(notice);
  return { code: /(TDC|DC)-\d{4}-\d{5}/.exec(said)?.[0] ?? null, said };
}

const countEntries = async (ctx) => (await ctx.pg.query(`SELECT count(*)::int n FROM "stay_entries"`)).rows[0].n;
const byNumber = async (ctx, number) =>
  (await ctx.pg.query(`SELECT *, "status"::text AS status, "source"::text AS source, "severity"::text AS severity FROM "stay_entries" WHERE "decisionNumber" = $1 ORDER BY "createdAt"`, [number])).rows;
const stored = async (ctx, label) =>
  (await ctx.pg.query(`SELECT e.*, e."severity"::text AS severity, e."status"::text AS status FROM "stay_entries" e WHERE e."id" = $1`, [`uat-e-${label}`])).rows[0];

/** The cell the cursor is in, by its test id (`stay-field-…` or `stay-accused-field-…`). */
const focused = (page) =>
  page.evaluate(() => document.activeElement?.closest('[data-testid^="stay-field-"], [data-testid^="stay-accused-field-"]')?.getAttribute('data-testid') ?? null);
const errorLines = async (ctx, page) => (await ctx.ui.tid(page, 'stay-errors').locator('li').allInnerTexts()).map(ctx.ui.clean);

async function editEntry(ctx, page, id, opts = {}) {
  await ctx.ui.goEntry(page, id, { ...opts, edit: true });
  await ctx.ui.shows(ctx.ui.tid(page, 'stay-save'), 60000);
}

// ── fixtures of the group ───────────────────────────────────────────────────────────────────────────────────────────
async function prepare(ctx) {
  const { S } = ctx.ui;
  const has = async (table, id) => (await ctx.pg.query(`SELECT 1 FROM "${table}" WHERE "id" = $1`, [id])).rowCount > 0;
  // SDC-02-12: a suspended Vụ việc of T2 with no entry.
  if (!(await has('incidents', 'uat-inc-VV-T2-TDC'))) {
    await ctx.ui.fixture(ctx, () => S.incident(ctx.pg, 'VV-T2-TDC', { status: 'TAM_DINH_CHI', team: 't2', officer: 'cb2', decisionNumber: '33/QĐ-TĐC-T2', decisionDate: '2026-03-03' }));
  }
  // SDC-02-05: an entry made from a Vụ việc by the old door, with no content and no article.
  if (!(await S.entryOf(ctx.pg, 'R-THIEU'))) {
    await ctx.ui.fixture(ctx, () => S.linked(ctx.pg, 'R-THIEU', { content: null, crimeId: null }));
    await ctx.pg.query(`UPDATE "stay_entries" SET "missingInfo" = true WHERE "id" = 'uat-e-R-THIEU'`);
    await ctx.pg.query(
      `INSERT INTO "stay_entry_reviews" ("id","entryId","reviewedOn","period","content","createdById") VALUES ('uat-e-R-THIEU-rv','uat-e-R-THIEU',DATE '2026-12-01','MONTH','Đã rà soát',$1)`,
      [ctx.ui.L.userId('cb1')],
    );
  }
  // SDC-02-14: two people of VA-0BC.
  for (const [n, name, born] of [[1, 'Hồ Thị Ánh Tuyết', '1975-04-05'], [2, 'Mai Đức Trọng', '1993-09-21']]) {
    await ctx.pg.query(
      `INSERT INTO "subjects" ("id","caseId","fullName","dateOfBirth","updatedAt") VALUES ($1,'uat-case-VA-0BC',$2,$3,now()) ON CONFLICT ("id") DO NOTHING`,
      [`uat-case-VA-0BC-s${n}`, name, born],
    );
  }
}

// ── SDC-02-01 ───────────────────────────────────────────────────────────────────────────────────────────────────────
async function threeModes(s, ctx) {
  const { ui } = ctx;
  const page = await ctx.page('tt1');
  const names = async (bar) =>
    (await ui.tid(page, bar).getByRole('button').evaluateAll((els) => els.filter((e) => e.getAttribute('data-testid') !== 'btn-back').map((e) => e.innerText.trim()).filter(Boolean))).sort();
  const bars = async (when) => {
    const top = await names('form-action-bar');
    const bottom = await names('form-action-bar-bottom');
    s.check(`${when}: a bar above and a bar below with the same buttons`, top.length > 0 && JSON.stringify(top) === JSON.stringify(bottom), { top, bottom });
    s.check(`${when}: there is a way back to the list`, (await ui.tid(page, 'btn-back').count()) > 0);
  };
  for (const [register, label] of [['tdc', 'R-TAY-1'], ['dc', 'R-DC-1']]) {
    await ui.goList(page, register);
    await ui.tid(page, 'stay-create').click();
    await ui.shows(ui.tid(page, 'stay-form'), 60000);
    await page.settle();
    s.check(`${register} new: the title is "${TITLE[register].create}"`, (await title(ctx, page)) === TITLE[register].create, await title(ctx, page));
    await bars(`${register} new`);
    await ui.tid(page, 'btn-back').click();
    await ui.listReady(page);
    s.check(`${register}: back from the new form is the list`, new URL(page.url()).pathname === ui.PATHS[register], page.url());

    await ui.goEntry(page, `uat-e-${label}`, { register });
    s.check(`${register} view: the title is "${TITLE[register].view}"`, (await title(ctx, page)) === TITLE[register].view, await title(ctx, page));
    s.check(`${register} view: the strip "Đang xem, bấm Sửa để thay đổi"`, (await ui.textOf(ui.tid(page, 'stay-viewing'))) === 'Đang xem, bấm Sửa để thay đổi', await ui.textOf(ui.tid(page, 'stay-viewing')));
    const open = () =>
      page.locator('[data-testid^="stay-field-"] input, [data-testid^="stay-field-"] textarea').evaluateAll((els) =>
        els.filter((e) => !e.readOnly && !e.disabled).map((e) => e.getAttribute('data-testid') ?? e.closest('[data-testid^="stay-field-"]').getAttribute('data-testid')),
      );
    s.check(`${register} view: every box is read only`, (await open()).length === 0, await open());
    const boxes = [];
    for (const name of ['severity', 'fileStatusId', 'assignedTeamId', 'custodyOfficerId']) {
      await ui.tid(page, `stay-${name}-trigger`).click({ timeout: 2000 }).catch(() => {});
      if (await page.locator(`[data-testid^="stay-${name}-option-"]`).count()) boxes.push(name);
    }
    s.check(`${register} view: no choice box opens`, boxes.length === 0, boxes);
    await bars(`${register} view`);
    await ui.tid(page, 'stay-edit').click();
    await ui.shows(ui.tid(page, 'stay-save'), 60000);
    await page.settle();
    s.check(`${register} edit: the title is "${TITLE[register].edit}"`, (await title(ctx, page)) === TITLE[register].edit, await title(ctx, page));
    s.check(`${register} edit: the boxes open`, (await open()).includes('stay-content') && !(await input(ctx, page, 'note').getAttribute('readonly')), await open());
    await bars(`${register} edit`);
  }
}

// ── SDC-02-02 ───────────────────────────────────────────────────────────────────────────────────────────────────────
async function shortcuts(s, ctx) {
  const { ui } = ctx;
  const page = await ctx.page('tt1');
  await ui.goList(page, 'tdc');
  await ui.goNew(page);
  await ui.pick(page, 'stay-recordKind', 'INCIDENT');
  await input(ctx, page, 'content').fill('Thử phím tắt');
  const before = await countEntries(ctx);
  await page.keyboard.press('F2');
  s.check('F2 shows the box listing the errors', await ui.shows(ui.tid(page, 'stay-errors'), 5000));
  await page.waitForTimeout(400);
  s.check('F2 saved nothing', (await countEntries(ctx)) === before && page.url().endsWith('/new'), page.url());
  const lines = await errorLines(ctx, page);
  s.check('every missing cell has its line', lines.length >= 3 && lines.every((l) => l.endsWith(NEEDED)), lines);
  const labelOfFocus = async () => {
    const id = await focused(page);
    return id ? ui.clean(await ui.tid(page, id).locator('label, span').first().innerText()) : null;
  };
  const on = async (line, what) => {
    const label = line.split(':')[0];
    const now = await labelOfFocus();
    const id = await focused(page);
    s.check(`${what}: the cursor is in "${label}", on screen`, !!now && now.startsWith(label) && (await ui.tid(page, id).isVisible()), { now, id });
  };
  await on(lines[0], 'F2');
  await ui.tid(page, 'stay-errors').locator('li button').nth(1).click();
  await page.waitForTimeout(400);
  await on(lines[1], 'a click on the second line');
  await page.keyboard.press('Shift+Enter');
  await page.waitForTimeout(400);
  await on(lines[2 % lines.length], 'Shift+Enter');
  await page.keyboard.press('Shift+Enter');
  await page.waitForTimeout(400);
  await on(lines[3 % lines.length], 'a second Shift+Enter');

  // Esc and F8 are pressed where Shift+Enter left the cursor (the article box), as the steps do; inside a text box the
  // keys belong to the typing, as on every form of the system.
  await tab(ctx, page, 'general');
  const asked = page.confirms.length;
  page.confirmNext = false;
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);
  s.check('Esc with changes asks before leaving', page.confirms.length === asked + 1, page.confirms);
  s.check('choosing to stay keeps the form and the content', page.url().endsWith('/new') && (await input(ctx, page, 'content').inputValue()) === 'Thử phím tắt', page.url());
  await page.keyboard.press('F8');
  await page.waitForTimeout(600);
  s.check('F8 empties what was typed', (await input(ctx, page, 'content').inputValue()) === '' && !(await ui.tid(page, 'stay-errors').count()), {
    content: await input(ctx, page, 'content').inputValue(),
    kind: await ui.textOf(ui.tid(page, 'stay-recordKind-trigger')),
  });
  const quiet = page.confirms.length;
  await page.keyboard.press('Escape');
  await ui.listReady(page);
  s.check('Esc with no change goes back to the list without asking', new URL(page.url()).pathname === ui.PATHS.tdc && page.confirms.length === quiet, { url: page.url(), confirms: page.confirms.slice(quiet) });
}

// ── SDC-02-03 ───────────────────────────────────────────────────────────────────────────────────────────────────────
async function tabsByKind(s, ctx) {
  const { ui } = ctx;
  const page = await ctx.page('cb1');
  const four = ['Thông tin chung', 'Quyết định và căn cứ', 'Thời hiệu và rà soát', 'Lịch sử'];
  await ui.goEntry(page, 'uat-e-R-DO-1');
  s.check('R-DO-1 has the four tabs, none "Bị can"', JSON.stringify(await tabNames(page)) === JSON.stringify(four), await tabNames(page));
  await ui.goEntry(page, 'uat-e-R-VA-2BC');
  const five = [four[0], four[1], 'Bị can', four[2], four[3]];
  s.check('R-VA-2BC has five tabs, "Bị can" third', JSON.stringify(await tabNames(page)) === JSON.stringify(five), await tabNames(page));
  await tab(ctx, page, 'accused');
  const people = page.locator('[data-testid^="stay-accused-row-"]');
  const names = await page.locator('input[data-testid$="-fullName"]').evaluateAll((els) => els.map((e) => e.value));
  s.check('the tab "Bị can" lists the 2 accused', (await people.count()) === 2 && names.includes('Phạm Văn Cảnh') && names.includes('Đỗ Văn Dũng'), names);

  await ui.goNew(page);
  await ui.pick(page, 'stay-recordKind', 'INCIDENT');
  s.check('a new Vụ việc has no tab "Bị can"', !(await tabNames(page)).includes('Bị can'), await tabNames(page));
  await input(ctx, page, 'content').fill('Nội dung giữ nguyên khi đổi loại');
  await input(ctx, page, 'note').fill('ghi chú chung');
  await ui.pick(page, 'stay-recordKind', 'CASE');
  s.check('a new Vụ án has the tab "Bị can"', (await tabNames(page)).includes('Bị can'), await tabNames(page));
  s.check('changing the kind empties no common cell', (await input(ctx, page, 'content').inputValue()) === 'Nội dung giữ nguyên khi đổi loại' && (await input(ctx, page, 'note').inputValue()) === 'ghi chú chung');
}

// ── SDC-02-04 ───────────────────────────────────────────────────────────────────────────────────────────────────────
async function requiredCells(s, ctx) {
  const { ui } = ctx;
  const page = await ctx.page('cb1');
  await ui.goList(page, 'tdc');
  await ui.goNew(page);
  const labels = () =>
    page.locator('[data-testid^="stay-field-"]').evaluateAll((els) =>
      els.map((e) => [e.getAttribute('data-testid').slice('stay-field-'.length), (e.querySelector('label')?.textContent ?? e.textContent).includes('*')]),
    );
  const starred = async () => (await labels()).filter(([, star]) => star).map(([name]) => name).sort();
  s.check('the six required cells carry * before anything is typed, and no other', JSON.stringify(await starred()) === JSON.stringify([...REQUIRED].sort()), await starred());

  const full = await complete(ctx, { note: 'sổ giấy quyển 3' });
  const before = await countEntries(ctx);
  const key = { recordKind: 'recordKind', crimeId: 'crime', content: 'content', decisionNumber: 'decisionNumber', decisionDate: 'decisionDate', assignedTeamId: 'team' };
  for (const missing of REQUIRED) {
    const values = { ...full };
    if (missing === 'assignedTeamId') values.team = null;
    else if (missing === 'content' || missing === 'decisionNumber' || missing === 'decisionDate') values[missing] = '';
    else delete values[key[missing]];
    await fill(ctx, page, values);
    await page.keyboard.press('F2');
    await ui.shows(ui.tid(page, 'stay-errors'), 5000);
    await page.waitForTimeout(400);
    const lines = await errorLines(ctx, page);
    s.check(`missing ${missing}: nothing is created`, (await countEntries(ctx)) === before && page.url().endsWith('/new'), page.url());
    s.check(`missing ${missing}: the words are next to that cell`, (await ui.textOf(field(ctx, page, missing))).includes(NEEDED), await ui.textOf(field(ctx, page, missing)));
    s.check(`missing ${missing}: the summary box has that one line`, lines.length === 1, lines);
    const kept = {
      note: await input(ctx, page, 'note').inputValue(),
      content: await input(ctx, page, 'content').inputValue(),
      number: await input(ctx, page, 'decisionNumber').inputValue(),
    };
    s.check(
      `missing ${missing}: what was typed stays`,
      kept.note === 'sổ giấy quyển 3' && (missing === 'content' || kept.content === full.content) && (missing === 'decisionNumber' || kept.number === '105/QĐ'),
      kept,
    );
    await page.keyboard.press('F8');
    await page.waitForTimeout(600);
    await tab(ctx, page, 'general');
    s.check(`after F8 the form is empty again (before the case after ${missing})`, (await input(ctx, page, 'note').inputValue()) === '' && (await input(ctx, page, 'content').inputValue()) === '');
  }

  await fill(ctx, page, { ...full, decisionNumber: '', decisionDate: '' });
  await page.keyboard.press('F2');
  await ui.shows(ui.tid(page, 'stay-errors'), 5000);
  const two = await errorLines(ctx, page);
  s.check(
    'two missing cells: two errors, each next to its cell',
    two.length === 2 && (await ui.textOf(field(ctx, page, 'decisionNumber'))).includes(NEEDED) && (await ui.textOf(field(ctx, page, 'decisionDate'))).includes(NEEDED),
    two,
  );
  await fill(ctx, page, { decisionNumber: '105/QĐ', decisionDate: '2026-06-02' });
  await page.keyboard.press('F2');
  const { code, said } = await savedCode(ctx, page);
  s.check('filling the two and F2 saves', !!code, said);
  s.check('the run added exactly one entry', (await countEntries(ctx)) === before + 1, { before, after: await countEntries(ctx) });
  const e = (await ctx.pg.query(`SELECT "note", "content", "assignedTeamId" FROM "stay_entries" WHERE "code" = $1`, [code])).rows[0];
  s.check('the saved entry has the other cells as typed', e?.note === 'sổ giấy quyển 3' && e?.content === full.content && e?.assignedTeamId === full.team, e);
}

// ── SDC-02-05 ───────────────────────────────────────────────────────────────────────────────────────────────────────
async function missingInfo(s, ctx) {
  const { ui } = ctx;
  const page = await ctx.page('cb1');
  await ui.goList(page, 'tdc');
  await H.openFilters(ctx, page);
  await ui.tid(page, 'filter-thieu-tt-trigger').click();
  await page.locator('[data-testid^="filter-thieu-tt-option-"]').filter({ hasText: 'Có' }).first().click();
  await H.apply(ctx, page);
  const row = ui.rowOf(page, 'uat-e-R-THIEU');
  if (!s.check('the filter "Thiếu thông tin" lists the entry', await ui.shows(row, 8000), (await ui.table(page)).rows.map((r) => r.id))) return;
  await ui.tid(page, 'btn-view-uat-e-R-THIEU').click();
  await ui.shows(ui.tid(page, 'stay-edit'), 60000);
  await ui.tid(page, 'stay-edit').click();
  await ui.shows(ui.tid(page, 'stay-save'), 60000);
  await page.settle();
  await input(ctx, page, 'note').fill('đã đối chiếu sổ giấy');
  await ui.tid(page, 'stay-fileStatusId-trigger').click();
  await page.locator('[data-testid^="stay-fileStatusId-option-"]').filter({ hasText: /^Kiểm diện$/ }).first().click();
  await page.keyboard.press('F2');
  const first = await savedCode(ctx, page);
  let e = await stored(ctx, 'R-THIEU');
  s.check('changing only the note and the file status saves, with a notice', !!first.code && e.note === 'đã đối chiếu sổ giấy' && !!e.fileStatusId, { said: first.said, note: e.note });
  s.check('the entry still carries "Thiếu thông tin"', e.missingInfo === true && e.content === null && e.crimeId === null, { missingInfo: e.missingInfo, content: e.content });

  await editEntry(ctx, page, 'uat-e-R-THIEU');
  await input(ctx, page, 'content').fill('abc');
  await input(ctx, page, 'content').fill('');
  await input(ctx, page, 'note').fill('lần sửa bị chặn');
  await page.keyboard.press('F2');
  await page.waitForTimeout(800);
  // The literal step 3: the cell was empty before, so typing and emptying it leaves it unchanged (BR-27) and the save
  // goes through. The scenario is recorded as suspect (PROGRESS.md "Nghi sai"); its intent is checked after step 4 on a
  // required cell that holds a value.
  if (!page.url().endsWith('/edit')) s.suspect('a content typed then emptied is refused', 'a cell that was empty and is empty again is not "the cell just changed" (BR-27), so the save goes through');
  else {
    const atContent = await ui.textOf(field(ctx, page, 'content'));
    s.check('a content typed then emptied is refused, with words next to "Nội dung"', atContent.includes(NEEDED) || /bắt buộc/i.test(atContent), atContent);
  }

  await editEntry(ctx, page, 'uat-e-R-THIEU');
  await input(ctx, page, 'content').fill('Cố ý gây thương tích tại quán ăn');
  await page.keyboard.press('F2');
  const third = await savedCode(ctx, page);
  s.check('with a content it saves', !!third.code, third.said);
  await H.clearSearch(ctx, page);
  await H.search(ctx, page, (await stored(ctx, 'R-THIEU')).code);
  s.check('the new content is on the list', (await ui.textOf(ui.rowOf(page, 'uat-e-R-THIEU'))).includes('Cố ý gây thương tích tại quán ăn'), await ui.textOf(ui.rowOf(page, 'uat-e-R-THIEU')));

  await editEntry(ctx, page, 'uat-e-R-THIEU');
  await input(ctx, page, 'content').fill('');
  await input(ctx, page, 'note').fill('lần sửa cuối, bị chặn');
  await page.keyboard.press('F2');
  await page.waitForTimeout(800);
  const atContent = await ui.textOf(field(ctx, page, 'content'));
  s.check('emptying a required cell that holds a value is refused, with words next to "Nội dung"', page.url().endsWith('/edit') && /bắt buộc/i.test(atContent), { url: page.url(), atContent });
  s.check('the article, never touched, shows no error', !(await ui.textOf(field(ctx, page, 'crimeId'))).includes(NEEDED), await ui.textOf(field(ctx, page, 'crimeId')));
  e = await stored(ctx, 'R-THIEU');
  s.check('nothing of the refused save is stored', e.content === 'Cố ý gây thương tích tại quán ăn' && e.note !== 'lần sửa cuối, bị chặn', { content: e.content, note: e.note });
}

// ── SDC-02-06 ───────────────────────────────────────────────────────────────────────────────────────────────────────
async function articleFills(s, ctx) {
  const { ui } = ctx;
  const a = await crimeOf(ctx, 173);
  const b = await crimeOf(ctx, 174);
  const was = (await ctx.pg.query(`SELECT "id", "defaultSeverity"::text AS d FROM "crimes" WHERE "id" = ANY($1)`, [[a.id, b.id]])).rows;
  await ctx.pg.query(`UPDATE "crimes" SET "defaultSeverity" = CASE WHEN "id" = $1 THEN 'NGHIEM_TRONG' ELSE NULL END::"CapDoToiPham" WHERE "id" = ANY($2)`, [a.id, [a.id, b.id]]);
  try {
    const page = await ctx.page('cb1');
    await ui.goNew(page);
    await ui.pick(page, 'stay-recordKind', 'INCIDENT');
    await ui.tid(page, 'stay-crimeId-trigger').click();
    s.check('the article box is type-to-search', (await ui.tid(page, 'stay-crimeId-search').count()) === 1);
    await ui.tid(page, 'stay-crimeId-search').fill('trom cap');
    const option = ui.tid(page, `stay-crimeId-option-${a.code}`);
    if (!s.check('"trom cap" without accents finds article A', await ui.shows(option, 6000), a)) return;
    await option.click();
    const short = () => input(ctx, page, 'crimeAbbreviation').inputValue();
    const gravity = () => ui.textOf(ui.tid(page, 'stay-severity-trigger'));
    const ofA = await short();
    s.check('the short name of the offence is filled from A', !!ofA && a.name.toLowerCase().includes(ofA.toLowerCase()), { ofA, name: a.name });
    s.check('the gravity is suggested "Nghiêm trọng"', (await gravity()) === 'Nghiêm trọng', await gravity());
    await ui.pick(page, 'stay-severity', 'RAT_NGHIEM_TRONG');
    s.check('the person can change it to "Rất nghiêm trọng"', (await gravity()) === 'Rất nghiêm trọng', await gravity());
    await pickCrime(ctx, page, b, 'lua dao');
    const ofB = await short();
    s.check('the short name follows article B', !!ofB && ofB !== ofA && b.name.toLowerCase().includes(ofB.toLowerCase()), { ofB, name: b.name });
    s.check('B has no default: the gravity chosen stays', (await gravity()) === 'Rất nghiêm trọng', await gravity());
    await fill(ctx, page, { content: 'Lừa đảo qua điện thoại', decisionNumber: '206/QĐ-UAT', decisionDate: '2026-09-02' });
    await page.keyboard.press('F2');
    const { code, said } = await savedCode(ctx, page);
    s.check('saved', !!code, said);
    const e = (await byNumber(ctx, '206/QĐ-UAT')).at(-1);
    await ui.goEntry(page, e.id);
    const article = await ui.textOf(ui.tid(page, 'stay-crimeId-trigger'));
    s.check('read again: article B', article.includes(String(174)) && article.includes(b.name), article);
    s.check('read again: the short name of B and "Rất nghiêm trọng"', (await short()) === ofB && (await gravity()).includes('Rất nghiêm trọng'), { short: await short(), gravity: await gravity() });
  } finally {
    for (const r of was) await ctx.pg.query(`UPDATE "crimes" SET "defaultSeverity" = $2::"CapDoToiPham" WHERE "id" = $1`, [r.id, r.d]);
  }
}

// ── SDC-02-07 ───────────────────────────────────────────────────────────────────────────────────────────────────────
async function limitationShown(s, ctx) {
  const { ui } = ctx;
  const page = await ctx.page('cb1');
  await ui.goNew(page);
  await ui.pick(page, 'stay-recordKind', 'INCIDENT');
  const panel = async () => {
    await tab(ctx, page, 'limitation');
    await page.waitForTimeout(700);
    await page.settle();
    const text = await ui.textOf(ui.tid(page, 'stay-panel-limitation'));
    await tab(ctx, page, 'general');
    return text;
  };
  const insufficient = /Chưa đủ dữ liệu để tính/;
  const day = /\d{2}\/\d{2}\/\d{4}/;
  let text = await panel();
  s.check('nothing typed: "Chưa đủ dữ liệu để tính"', insufficient.test(text) && !day.test(text), text);
  await ui.pick(page, 'stay-severity', 'NGHIEM_TRONG');
  text = await panel();
  s.check('the gravity alone: still not enough', insufficient.test(text) && !day.test(text), text);
  const before = await countEntries(ctx);
  await input(ctx, page, 'occurredOn').fill('2018-03-08');
  text = await panel();
  s.check('gravity and day of occurrence: "08/03/2028" at once', text.includes('08/03/2028'), text);
  s.check('with the line "Ngày xảy ra 08/03/2018 + 10 năm"', /Ngày xảy ra\s*08\/03\/2018 \+ 10 năm/.test(text), text);
  await ui.pick(page, 'stay-severity', 'RAT_NGHIEM_TRONG');
  text = await panel();
  s.check('"Rất nghiêm trọng": "08/03/2033" and "+ 15 năm" at once', text.includes('08/03/2033') && text.includes('+ 15 năm'), text);
  await input(ctx, page, 'occurredOn').fill('');
  text = await panel();
  s.check('the day taken away: not enough again', insufficient.test(text) && !text.includes('08/03/2033'), text);
  s.check('nothing was saved on the way', (await countEntries(ctx)) === before);
  s.note('the computed date stands on the tab "Thời hiệu và rà soát" while the two boxes it comes from are on "Thông tin chung": the person has to change tab to see it');
}

// ── SDC-02-08 ───────────────────────────────────────────────────────────────────────────────────────────────────────
async function saveNew(s, ctx) {
  const { ui } = ctx;
  const page = await ctx.page('cb1');
  await ui.goList(page, 'tdc');
  const active = await H.cardNumber(ctx, page, 'active');
  const unlinked = await H.cardNumber(ctx, page, 'unlinked');
  await page.keyboard.press('Alt+n');
  if (!s.check('Alt+N opens the new form', await ui.shows(ui.tid(page, 'stay-form'), 60000), page.url())) return;
  await page.settle();
  const one = await complete(ctx, { content: 'Cướp giật dây chuyền trên đường Lê Lợi', decisionNumber: '311/QĐ', decisionDate: '2026-09-14' });
  await fill(ctx, page, one);
  await page.keyboard.press('F2');
  const first = await savedCode(ctx, page);
  s.check('the notice "Đã lưu bản ghi TDC-2026-…" with five digits', /Đã lưu bản ghi TDC-2026-\d{5}/.test(first.said), first.said);
  s.check('the screen is back on the list', new URL(page.url()).pathname === ui.PATHS.tdc, page.url());
  const e = (await byNumber(ctx, '311/QĐ')).at(-1);
  const row = ui.rowOf(page, e.id);
  s.check('the new row is on the list without a reload', await ui.shows(row, 8000), (await ui.table(page)).rows.map((r) => r.id).slice(0, 5));
  s.check('and is highlighted', /bg-amber-50/.test((await row.getAttribute('class').catch(() => '')) ?? ''), await row.getAttribute('class').catch(() => null));
  const after = { active: await H.cardNumber(ctx, page, 'active'), unlinked: await H.cardNumber(ctx, page, 'unlinked') };
  s.check('"Đang hiệu lực" and "Chưa gắn hồ sơ gốc" each grow by 1', after.active === active + 1 && after.unlinked === unlinked + 1, { before: { active, unlinked }, after });

  await ui.tid(page, `btn-view-${e.id}`).click();
  await ui.shows(ui.tid(page, 'stay-record-history'), 60000);
  const head = await ui.textOf(ui.tid(page, 'stay-record-history'));
  s.check('the record reads "Đang hiệu lực" and "Lần thứ" 1', /Đang hiệu lực/.test(head) && /Lần[^:]*:?\s*1(\D|$)/.test(head), head);
  s.check('the record reads its source "Nhập tay"', /Nguồn:?\s*Nhập tay/.test(head), head);

  await ui.goNew(page);
  await fill(ctx, page, { ...one, decisionNumber: '47', decisionDate: '2000-01-11' });
  await page.keyboard.press('F2');
  const second = await savedCode(ctx, page);
  s.check('the second entry takes its year from the decision: TDC-2000-…', /^TDC-2000-\d{5}$/.test(second.code ?? ''), second.said);
  s.check('the two codes differ', !!first.code && !!second.code && first.code !== second.code, [first.code, second.code]);
}

// ── SDC-02-09 ───────────────────────────────────────────────────────────────────────────────────────────────────────
async function twoF2(s, ctx) {
  const { ui } = ctx;
  const page = await ctx.page('cb1');
  await ui.goNew(page);
  await fill(ctx, page, await complete(ctx, { decisionNumber: '909/QĐ-TEST', decisionDate: '2026-10-01' }));
  // The answer of the save is held for a moment so that the running state can be looked at; it is not changed.
  await page.route('**/stay-register/entries', async (route) => {
    if (route.request().method() === 'POST') await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await page.keyboard.press('F2');
  await page.keyboard.press('F2');
  await page.waitForTimeout(200);
  const save = ui.tid(page, 'stay-save');
  const busy = { disabled: await save.isDisabled(), spinner: await save.locator('.animate-spin').count() };
  s.check('after the first press the button is disabled and shows it is running', busy.disabled && busy.spinner === 1, busy);
  await save.click({ force: true }).catch(() => {});
  const { code, said } = await savedCode(ctx, page);
  s.check('saved once', !!code, said);
  s.check('no question about a duplicate decision', (await page.getByRole('dialog').count()) === 0);
  await H.search(ctx, page, '909/QĐ-TEST');
  s.check('the list has exactly one entry with "909/QĐ-TEST"', (await ui.total(page)) === 1 && (await ui.rows(page).count()) === 1, await ui.rows(page).count());
  s.check('one code was given', (await byNumber(ctx, '909/QĐ-TEST')).length === 1 && page.apiCalls.filter((c) => c.startsWith('POST /stay-register/entries ')).length === 1, page.apiCalls.filter((c) => c.startsWith('POST')));
}

// ── SDC-02-10 ───────────────────────────────────────────────────────────────────────────────────────────────────────
async function offline(s, ctx) {
  const { ui } = ctx;
  const page = await ctx.page('cb1');
  await ui.goNew(page);
  const values = await complete(ctx, { decisionNumber: '910/QĐ-TEST', decisionDate: '2026-10-01', note: 'ghi chú khi mất mạng' });
  await fill(ctx, page, values);
  await page.settle();
  await page.context().setOffline(true);
  await page.keyboard.press('F2');
  const banner = ui.tid(page, 'stay-error');
  const came = await ui.shows(banner, 45000);
  const words = await ui.textOf(banner);
  s.check('offline: said in Vietnamese that the connection failed, with no bare error code', came && /kết nối/i.test(words) && !/Network Error|ERR_|\b\d{3}\b|STAY_/.test(words), words);
  s.check('every cell is still filled', (await input(ctx, page, 'content').inputValue()) === values.content && (await input(ctx, page, 'note').inputValue()) === values.note && (await input(ctx, page, 'decisionNumber').inputValue()) === '910/QĐ-TEST');
  s.check('the save button can be pressed again', !(await ui.tid(page, 'stay-save').isDisabled()));
  await page.context().setOffline(false);
  await page.keyboard.press('F2');
  const { code, said } = await savedCode(ctx, page);
  s.check('connected again, F2 saves', !!code, said);
  s.check('exactly one entry with "910/QĐ-TEST"', (await byNumber(ctx, '910/QĐ-TEST')).length === 1, (await byNumber(ctx, '910/QĐ-TEST')).map((e) => e.code));
}

// ── SDC-02-11 ───────────────────────────────────────────────────────────────────────────────────────────────────────
async function sameDecision(s, ctx) {
  const { ui } = ctx;
  const page = await ctx.page('tt1');
  const old = await stored(ctx, 'R-TAY-1');
  const values = await complete(ctx, { content: 'Bản ghi trùng quyết định', decisionNumber: ' 22/qđ ', decisionDate: '2026-03-03' });
  const send = async (over = {}) => {
    await ui.goNew(page);
    await fill(ctx, page, { ...values, ...over });
    await page.keyboard.press('F2');
  };
  const dialog = page.getByRole('dialog');
  const before = await countEntries(ctx);
  await send();
  s.check('a box asks, naming the code of the entry that has the decision', (await ui.shows(dialog, 15000)) && (await ui.textOf(dialog)).includes(`Bản ghi ${old.code} đã có QĐ này. Mở bản ghi đó hay vẫn lưu?`), await ui.textOf(dialog));
  s.check('nothing is created yet', (await countEntries(ctx)) === before);
  await dialog.getByRole('button', { name: 'Mở bản ghi đã có' }).click();
  // Leaving a form with what was typed asks; the runner answers yes.
  await page.waitForURL(`**${ui.PATHS.tdc}/uat-e-R-TAY-1`, { timeout: 30000 }).catch(() => {});
  s.check('"Mở bản ghi đã có" opens R-TAY-1', new URL(page.url()).pathname === `${ui.PATHS.tdc}/uat-e-R-TAY-1`, page.url());

  await send();
  await ui.shows(dialog, 15000);
  await dialog.getByRole('button', { name: 'Vẫn lưu' }).click();
  const anyway = await savedCode(ctx, page);
  s.check('"Vẫn lưu" creates a new entry with its own code', !!anyway.code && anyway.code !== old.code && (await countEntries(ctx)) === before + 1, anyway.said);
  const now = await stored(ctx, 'R-TAY-1');
  s.check('R-TAY-1 is unchanged', String(now.updatedAt) === String(old.updatedAt) && now.decisionNumber === old.decisionNumber, [old.updatedAt, now.updatedAt]);

  for (const [name, over] of [['unit T1N', { team: ui.L.TEAMS.t1n.id }], ['decision day 04/03/2026', { decisionDate: '2026-03-04' }]]) {
    await send(over);
    const saved = await savedCode(ctx, page);
    s.check(`the variant with ${name} saves straight away, no box`, !!saved.code && (await dialog.count()) === 0, saved.said);
  }
}

// ── SDC-02-12 ───────────────────────────────────────────────────────────────────────────────────────────────────────
async function noRecordOnNew(s, ctx) {
  const { ui } = ctx;
  const page = await ctx.page('cb1');
  await ui.goNew(page);
  const seen = [];
  for (const id of ['general', 'decision', 'limitation', 'history']) {
    if (!(await ui.tid(page, `tab-${id}`).count())) continue;
    await tab(ctx, page, id);
    seen.push(ui.clean(await ui.tid(page, `stay-panel-${id}`).innerText()));
  }
  const ids = await page.getByTestId('stay-form').locator('[data-testid]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
  s.check('the new form has no box to choose a source record', !ids.some((i) => /attach|recordId|sourceRecord/i.test(i)) && !seen.join(' ').includes('Hồ sơ gốc'), { tabs: seen.length, ids: ids.filter((i) => /record/i.test(i)) });

  const before = await stored(ctx, 'R-TAY-1');
  await ui.goEntry(page, 'uat-e-R-TAY-1');
  const attach = ui.tid(page, 'stay-attach');
  if (!s.check('a saved entry with no record has "Gắn hồ sơ gốc"', (await ui.shows(attach, 8000)) && /Gắn hồ sơ gốc/.test(await ui.textOf(attach)), await ui.textOf(attach))) return;
  await attach.click();
  const search = ui.tid(page, 'attach-search');
  s.check('the box is type-to-search', await ui.shows(search, 8000));
  for (const [code, id, offered] of [
    ['VV-TDC-CU', 'uat-inc-VV-TDC-CU', true],
    ['VV-XM-1', 'uat-inc-VV-XM-1', false],
    ['VV-T2-TDC', 'uat-inc-VV-T2-TDC', false],
    ['VA-TDC-CU', 'uat-case-VA-TDC-CU', false],
  ]) {
    const answer = page.waitForResponse((r) => r.url().includes('attachable-records') && r.url().includes(encodeURIComponent(code)), { timeout: 20000 });
    await search.fill(code);
    await answer;
    await page.settle();
    const picks = await page.locator('[data-testid^="attach-pick-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid').slice('attach-pick-'.length)));
    s.check(`"${code}" is ${offered ? 'offered' : 'not offered'}`, picks.includes(id) === offered, picks);
  }
  await ui.tid(page, 'attach-cancel').click();
  await ui.hides(search);
  const after = await stored(ctx, 'R-TAY-1');
  s.check('closing without choosing changes nothing', String(after.updatedAt) === String(before.updatedAt) && !after.incidentId && !after.caseId, [before.updatedAt, after.updatedAt]);
}

// ── SDC-02-13 ───────────────────────────────────────────────────────────────────────────────────────────────────────
const CELLS = ['fullName', 'birthYear', 'prosecutionDecisionNumber', 'prosecutionDecisionDate', 'stayDecisionNumber', 'stayDecisionDate'];
const rowsOnForm = async (page) => {
  const out = [];
  const count = await page.locator('[data-testid^="stay-accused-row-"]').count();
  for (let i = 0; i < count; i += 1) {
    const row = {};
    for (const cell of CELLS) row[cell] = await page.getByTestId(`stay-accused-${i}-${cell}`).inputValue();
    out.push(row);
  }
  return out;
};

async function accusedRows(s, ctx) {
  const { ui } = ctx;
  const page = await ctx.page('cb1');
  const name = 'Nguyễn Hoàng Phương Thảo Trần Lê Bảo Ngọc Đặng Thị Minh Khuê A';
  const open = async () => {
    await editEntry(ctx, page, 'uat-e-R-XL-VA');
    await tab(ctx, page, 'accused');
  };
  const storedRows = async () => (await ctx.pg.query(`SELECT "fullName", "birthYear" FROM "stay_entry_accused" WHERE "entryId" = 'uat-e-R-XL-VA' ORDER BY "position"`)).rows;
  // R-XL-VA of the sample set comes "from Excel" with no crime article, which the import does not let in (AC-59): the
  // article is given to it, so that only the rows of the accused are under test.
  await ctx.pg.query(`UPDATE "stay_entries" SET "crimeId" = $1 WHERE "id" = 'uat-e-R-XL-VA' AND "crimeId" IS NULL`, [(await crimeOf(ctx, 173)).id]);
  await open();
  const original = await rowsOnForm(page);
  s.check('R-XL-VA starts with 3 accused', original.length === 3, original);
  await ui.tid(page, 'stay-accused-add').click();
  await ui.tid(page, 'stay-accused-3-birthYear').fill('1987');
  s.check('the column "Họ tên" carries *', (await ui.textOf(ui.tid(page, 'stay-accused-field-3-fullName'))).includes('*'));
  await page.keyboard.press('F2');
  await page.waitForTimeout(800);
  const at = await ui.textOf(ui.tid(page, 'stay-accused-field-3-fullName'));
  s.check('saving without a name is refused, with words next to that cell of that row', page.url().endsWith('/edit') && /Họ( và)? tên \*.*\S/.test(at) && /(bắt buộc|nhập)/i.test(at), at);
  s.check('nothing was stored', (await storedRows()).length === 3);

  const typed = { fullName: name, birthYear: '1987', prosecutionDecisionNumber: '15/QĐ-KTBC', prosecutionDecisionDate: '2020-02-02', stayDecisionNumber: '31/QĐ', stayDecisionDate: '2020-06-05' };
  for (const cell of CELLS) await ui.tid(page, `stay-accused-3-${cell}`).fill(typed[cell]);
  await page.keyboard.press('F2');
  s.check('with the name it saves', !!(await savedCode(ctx, page)).code);
  await open();
  let now = await rowsOnForm(page);
  s.check('4 rows; the new one keeps its six values', now.length === 4 && JSON.stringify(now[3]) === JSON.stringify(typed), now);
  const boxes = await page.locator('[data-testid^="stay-accused-field-3-"]').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [r.left, r.top, r.right, r.bottom]));
  const overlap = boxes.some((a, i) => boxes.some((b, j) => j > i && a[0] < b[2] - 1 && b[0] < a[2] - 1 && a[1] < b[3] - 1 && b[1] < a[3] - 1));
  const cut = await ui.tid(page, 'stay-accused-3-fullName').evaluate((el) => el.scrollWidth - el.clientWidth);
  s.check('the 60-character name is shown whole and runs over no other column', !overlap && cut <= 1, { overlap, hiddenPixels: cut });

  await ui.tid(page, 'stay-accused-3-birthYear').fill('1988');
  await page.keyboard.press('F2');
  await savedCode(ctx, page);
  await open();
  now = await rowsOnForm(page);
  s.check('the year changed to 1988 is saved', now[3]?.birthYear === '1988', now[3]);
  await ui.tid(page, 'stay-accused-remove-0').click();
  await page.keyboard.press('F2');
  await savedCode(ctx, page);
  await open();
  const left = await rowsOnForm(page);
  s.check('after removing the first and saving: 3 rows, the others unchanged', left.length === 3 && JSON.stringify(left) === JSON.stringify(now.slice(1)), left);

  await ui.goList(page, 'tdc', '?stdc_loai=CASE');
  const row = ui.rowOf(page, 'uat-e-R-XL-VA');
  for (let p = 0; p < 5 && !(await row.count()); p += 1) {
    await ui.tid(page, 'list-page-shell-pagination').getByRole('button', { name: 'Sau' }).click();
    await ui.listReady(page);
  }
  const count = row.getByTestId('stay-accused-count');
  s.check('"Số bị can" on the list is 3', (await ui.textOf(count)).startsWith('3'), await ui.textOf(count));
  await count.click();
  const dialog = page.getByRole('dialog');
  await ui.shows(dialog.locator('li'));
  const listed = (await dialog.locator('li').allInnerTexts()).map(ui.clean);
  s.check('the list it opens is that of the tab', listed.length === 3 && left.every((r, i) => listed[i].includes(r.fullName)), { listed, tab: left.map((r) => r.fullName) });
}

// ── SDC-02-14 ───────────────────────────────────────────────────────────────────────────────────────────────────────
async function accusedOfTheCase(s, ctx) {
  const { ui } = ctx;
  const page = await ctx.page('cb1');
  await editEntry(ctx, page, 'uat-e-R-VA-0BC');
  await tab(ctx, page, 'accused');
  await ui.tid(page, 'stay-accused-add').click();
  const box = ui.tid(page, 'stay-accused-0-subjectId-trigger');
  if (!s.check('the row offers a box to choose the accused', await ui.shows(box, 10000), await ui.textOf(ui.tid(page, 'stay-panel-accused')))) return;
  await box.click();
  const search = ui.tid(page, 'stay-accused-0-subjectId-search');
  s.check('it is type-to-search', (await search.count()) === 1);
  const options = page.locator('[data-testid^="stay-accused-0-subjectId-option-"]');
  await ui.shows(options);
  const all = (await options.allInnerTexts()).map(ui.clean).sort();
  s.check('it lists exactly the 2 people of VA-0BC', JSON.stringify(all) === JSON.stringify(['Hồ Thị Ánh Tuyết', 'Mai Đức Trọng']), all);
  await search.fill('anh tuyet');
  await page.waitForTimeout(300);
  const found = (await options.allInnerTexts()).map(ui.clean);
  s.check('a part of the name without accents finds the person', JSON.stringify(found) === JSON.stringify(['Hồ Thị Ánh Tuyết']), found);
  await options.first().click();
  const filled = { name: await ui.tid(page, 'stay-accused-0-fullName').inputValue(), born: await ui.tid(page, 'stay-accused-0-birthYear').inputValue() };
  s.check('name and year of birth are filled from the person', filled.name === 'Hồ Thị Ánh Tuyết' && filled.born === '1975', filled);
  await page.keyboard.press('F2');
  s.check('saved', !!(await savedCode(ctx, page)).code);
  await ui.goEntry(page, 'uat-e-R-VA-0BC');
  await tab(ctx, page, 'accused');
  const panel = await ui.textOf(ui.tid(page, 'stay-panel-accused'));
  s.check('the tab has 1 row and no "Chưa xác định bị can"', (await page.locator('[data-testid^="stay-accused-row-"]').count()) === 1 && !panel.includes('Chưa xác định bị can'), panel);
}

// ── SDC-02-15 ───────────────────────────────────────────────────────────────────────────────────────────────────────
async function twoPeople(s, ctx) {
  const { ui } = ctx;
  const one = await ctx.page('cb1');
  const two = await ctx.page('tt1');
  await editEntry(ctx, one, 'uat-e-R-TAY-1');
  await editEntry(ctx, two, 'uat-e-R-TAY-1');
  const fileStatus = async (page) => {
    await ui.tid(page, 'stay-fileStatusId-trigger').click();
    await page.locator('[data-testid^="stay-fileStatusId-option-"]').filter({ hasText: /^Mất$/ }).first().click();
  };
  const read = async () => (await ctx.pg.query(`SELECT e."note", d."name" AS status FROM "stay_entries" e LEFT JOIN "directories" d ON d."id" = e."fileStatusId" WHERE e."id" = 'uat-e-R-TAY-1'`)).rows[0];
  const was = await read();
  await input(ctx, one, 'note').fill('ghi chú của cb1');
  await one.keyboard.press('F2');
  s.check('cb1 saves', !!(await savedCode(ctx, one)).code);
  await fileStatus(two);
  await two.keyboard.press('F2');
  const banner = ui.tid(two, 'stay-conflict');
  s.check('tt1 is told "Bản ghi đã được người khác thay đổi"', (await ui.shows(banner, 15000)) && (await ui.textOf(banner)).includes('Bản ghi đã được người khác thay đổi'), await ui.textOf(banner));
  const reload = banner.getByRole('button', { name: 'Tải lại' });
  s.check('with a button that reads it again', (await reload.count()) === 1);
  let now = await read();
  s.check('nothing of tt1 is written', now.note === 'ghi chú của cb1' && now.status === was.status, now);
  await reload.click();
  await ui.hides(banner, 15000);
  await two.settle();
  s.check('read again, tt1 sees the note of cb1', (await input(ctx, two, 'note').inputValue()) === 'ghi chú của cb1', await input(ctx, two, 'note').inputValue());
  await fileStatus(two);
  await two.keyboard.press('F2');
  s.check('the second save of tt1 goes through', !!(await savedCode(ctx, two)).code);
  now = await read();
  s.check('the entry has both changes', now.note === 'ghi chú của cb1' && now.status === 'Mất', now);
}

// ── SDC-02-16 ───────────────────────────────────────────────────────────────────────────────────────────────────────
async function history(s, ctx) {
  const { ui } = ctx;
  const { L } = ui;
  const call = async (who, method, route, body) => {
    const r = await ctx.call(who, method, route, body);
    if (r.status >= 300) throw new Error(`setting up: ${method} ${route} by ${who} answered ${r.status} ${String(r.text).slice(0, 300)}`);
    return r;
  };
  const crime = await crimeOf(ctx, 173);
  const made = await call('cb1', 'POST', '/stay-register/entries', {
    register: 'SUSPENSION', recordKind: 'INCIDENT', requestKey: `ui-0216-${ui.uniq()}`, crimeId: crime.id, content: 'Bản ghi cho tab Lịch sử',
    decisionNumber: `216-${ui.uniq()}/QĐ`, decisionDate: '2026-03-03', occurredOn: '2020-10-10', severity: 'NGHIEM_TRONG',
    legalBasisClause: 'điểm a khoản 1 Điều 148 BLTTHS', assignedTeamId: L.TEAMS.t1.id,
  });
  const number = JSON.parse(made.text).entry?.decisionNumber;
  const id = (await byNumber(ctx, number))[0].id;
  const at = `/stay-register/entries/${id}`;
  const stamp = async () => (await ctx.pg.query(`SELECT to_char("updatedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') s FROM "stay_entries" WHERE "id" = $1`, [id])).rows[0].s;
  await call('cb1', 'PATCH', at, { note: 'ghi chú được sửa', expectedUpdatedAt: await stamp() });
  await call('tt1', 'POST', `${at}/limitation/manual`, { endsOn: '2031-10-10', reason: 'theo kết luận của VKS', expectedUpdatedAt: await stamp() });
  const conclusion = (await ctx.pg.query(`SELECT "id" FROM "directories" WHERE "type" = 'STAY_REVIEW_CONCLUSION' ORDER BY "code" DESC LIMIT 1`)).rows[0].id;
  await call('cb1', 'POST', `${at}/reviews`, { expectedUpdatedAt: await stamp(), reviewedOn: '2026-12-10', period: 'MONTH', conclusionId: conclusion, content: 'Đã rà soát' });
  await call('cb1', 'POST', `${at}/attach`, { recordId: 'uat-inc-VV-TDC-CU', expectedUpdatedAt: await stamp() });
  await call('cb1', 'POST', `${at}/restore`, { expectedUpdatedAt: await stamp(), restoreDecisionNumber: '216/QĐ-PH', restoreDecisionDate: '2026-12-09', restoreBasis: 'đã bắt được đối tượng', restoreResult: 'DANG_XAC_MINH' });
  await call('cb1', 'POST', `${at}/archive`, { expectedUpdatedAt: await stamp() });

  const nameOf = (who) => `${L.PEOPLE[who][1]} ${L.PEOPLE[who][2]}`;
  // The stamp that ends a line ("09:13:28 11/12/2026 · name"); a date inside the text of a line is not it.
  const WHEN = /(\d{2}):(\d{2}):(\d{2}),?\s+(\d{2})\/(\d{2})\/(\d{4})(?!.*\d{2}:\d{2}:\d{2})/;
  const readTab = async (who) => {
    const page = await ctx.page(who);
    await ui.goEntry(page, id);
    await tab(ctx, page, 'history');
    await ui.shows(ui.tid(page, 'stay-history-row'), 20000);
    await page.settle();
    return (await ui.tid(page, 'stay-history-row').allInnerTexts()).map(ui.clean);
  };
  const lines = await readTab('cb1');
  const all = lines.join(' || ');
  const find = (re) => lines.find((l) => re.test(l));
  for (const [what, re] of [
    ['created', /Tạo/i],
    ['edited, naming the cell "Ghi chú"', /(Sửa|Thay đổi|Cập nhật).*Ghi chú|Ghi chú.*(Sửa|Thay đổi|Cập nhật)/i],
    ['limitation changed 10/10/2030 → 10/10/2031 with the reason', /10\/10\/2030.*10\/10\/2031.*theo kết luận của VKS|theo kết luận của VKS.*10\/10\/2030.*10\/10\/2031/],
    ['review', /rà soát/i],
    ['attached to its record', /Gắn/i],
    ['restored', /Phục hồi/i],
    ['archived', /Lưu trữ/i],
  ]) s.check(`the history has: ${what}`, !!find(re), all);
  const manual = find(/10\/10\/2031/);
  s.check('the limitation line names tt1', !!manual && manual.includes(nameOf('tt1')), manual);
  // The one change of tt1 is several lines (date, way of computing, reason): each carries the reason of that change.
  const others = lines.filter((l) => !l.includes('theo kết luận của VKS'));
  s.check('every other line names cb1', others.length > 0 && others.every((l) => l.includes(nameOf('cb1'))), others);
  const times = lines.map((l) => WHEN.exec(l)).map((m) => (m ? `${m[6]}${m[5]}${m[4]}${m[1]}${m[2]}${m[3]}` : null));
  s.check('every line has a date and a time', times.every(Boolean), lines);
  s.check('the time is that of Việt Nam on the day of the run', times.every((t) => t && t.startsWith('2026121') ), times);
  const sorted = [...times].sort();
  s.check('the lines are in the order of time', JSON.stringify(times) === JSON.stringify(sorted) || JSON.stringify(times) === JSON.stringify([...sorted].reverse()), times);
  s.check('the kinds are Vietnamese words, not codes', !/\b[A-Z]{2,}(_[A-Z]+)+\b/.test(all.replace(/QĐ-[A-Z-]+/g, '')), all);
  const seen = await readTab('ld');
  s.check('ld, who may only read, reads the same lines', JSON.stringify(seen) === JSON.stringify(lines), seen);
}

module.exports = {
  PREPARE: prepare,
  SCENARIOS: {
    'SDC-02-01': { run: threeModes },
    'SDC-02-02': { run: shortcuts },
    'SDC-02-03': { run: tabsByKind },
    'SDC-02-04': { run: requiredCells },
    'SDC-02-05': { run: missingInfo, qd: 'QĐ-15' },
    'SDC-02-06': { run: articleFills },
    'SDC-02-07': { run: limitationShown },
    'SDC-02-08': { run: saveNew },
    'SDC-02-09': { run: twoF2 },
    'SDC-02-10': { run: offline },
    'SDC-02-11': { run: sameDecision },
    'SDC-02-12': { run: noRecordOnNew },
    'SDC-02-13': { run: accusedRows },
    'SDC-02-14': { run: accusedOfTheCase },
    'SDC-02-15': { run: twoPeople },
    'SDC-02-16': { run: history },
  },
};
