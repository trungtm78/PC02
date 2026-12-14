/**
 * Group 10 — the screen half of the non-functional scenarios (uat/approved/10-phi-chuc-nang): the import of 2.000 rows
 * timed, the layout at 1366 px, and the codes issued to 20 commands at once. Numbers come from the scenario texts.
 */
const { randomUUID } = require('node:crypto');
const B = require('./lane-b3-lib.cjs');

const data = (res) => res.body?.data ?? res.body;
const has = async (page, testId) => (await page.getByTestId(testId).count()) > 0;
const crime = (ctx) => ctx.q.one(`SELECT "id" FROM "crimes" WHERE "articleNo" = 173 LIMIT 1`).then((r) => r.id);
const total = (ctx) => ctx.q.count(`SELECT count(*) n FROM "stay_entries"`);

/** Horizontal overflow of the page itself, and of what is drawn outside the window. */
const overflow = (page) =>
  page.evaluate(() => ({ page: document.documentElement.scrollWidth, window: document.documentElement.clientWidth }));
/** True when the box of the locator lies inside the window of 1366 × 768. */
async function inWindow(locator) {
  const box = await locator.first().boundingBox();
  return !!box && box.x >= 0 && box.y >= 0 && box.x + box.width <= 1367 && box.y + box.height <= 769;
}
/** Cells of the table whose text runs past the cell (drawn over the neighbour). */
const spilling = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="stay-list-table"] tbody td')]
      .filter((td) => {
        const right = td.getBoundingClientRect().right;
        return [...td.querySelectorAll('*')].some((el) => {
          const r = el.getBoundingClientRect();
          const clipped = getComputedStyle(td).overflow !== 'visible';
          return r.width > 0 && r.right > right + 2 && !clipped;
        });
      })
      .map((td) => td.innerText.slice(0, 80)),
  );

/** 300 rows of incidents of T1, as F-300 of the sample file. */
const rowsOfT1 = (ctx, tag, n) => Array.from({ length: n }, (_, i) => B.incidentRow(ctx, `${tag}-${i + 1}`));

const SCENARIOS = {
  'SDC-10-02': {
    last: true,
    run: async (s, ctx) => {
      const { ui } = ctx;
      const tag = `1002-${ui.uniq()}`;
      const have = await total(ctx);
      if (have < 5000) {
        // "Sổ đang có 5.000 bản ghi": filler rows of another team, written by SQL.
        await ctx.pg.query(
          `INSERT INTO "stay_entries" ("id","code","register","recordKind","source","status","sequenceNo","content","decisionNumber","decisionDate","assignedTeamId","createdById","updatedAt","requestKey")
           SELECT $1 || '-' || g, 'TDC-1998-' || lpad(g::text, 5, '0'), 'SUSPENSION', 'INCIDENT', 'MANUAL', 'ACTIVE', 1, 'bản ghi đệm', $1 || '-' || g, DATE '1998-01-01', 'uat-t2', $2, now(), $1 || '-' || g
             FROM generate_series(1, $3::int) g ON CONFLICT DO NOTHING`,
          [`fill-${tag}`, ui.L.userId('cb2'), 5000 - have],
        );
      }
      s.check('precondition: the register holds 5.000 entries', (await total(ctx)) >= 5000, await total(ctx));
      const file = await B.workbook(ctx, B.INC, rowsOfT1(ctx, tag, 2000));
      const page = await ctx.page('tt1');
      await B.openImport(ctx, page, 'tdc');
      await page.getByTestId('stay-import-file').setInputFiles({ name: `F-2000-${tag}.xlsx`, mimeType: B.XLSX_TYPE, buffer: file });
      const before = await total(ctx);
      let started = Date.now();
      await page.getByTestId('stay-import-preview').click();
      // The spinner is on the button in the dialog's foot, which is outside the body that carries the test id.
      const busy = await ui.shows(page.getByRole('dialog').locator('.animate-spin, [aria-busy="true"]'), 3000);
      await page.getByTestId('stay-import-step-preview').waitFor({ timeout: 120000 });
      const previewed = (Date.now() - started) / 1000;
      s.check(`the preview is complete within 20 seconds (took ${previewed.toFixed(1)} s)`, previewed <= 20, previewed);
      s.check('something shows that it is running while waiting', busy, busy);
      started = Date.now();
      const alive = await page.evaluate(() => 1 + 1);
      s.check('the browser still answers with 2.000 preview rows on screen', alive === 2 && Date.now() - started < 3000, Date.now() - started);
      started = Date.now();
      await page.getByTestId('stay-import-confirm').click();
      const disabled = await page.getByTestId('stay-import-confirm').isDisabled().catch(() => true);
      await page.locator('[data-testid="stay-import-done"], [data-testid="stay-import-error"]').first().waitFor({ timeout: 180000 });
      const confirmed = (Date.now() - started) / 1000;
      s.check(`the confirmation is complete within 30 seconds (took ${confirmed.toFixed(1)} s)`, confirmed <= 30, confirmed);
      s.check('the button is disabled while writing', disabled, disabled);
      const done = await ui.textOf(page.getByTestId('stay-import-done'));
      s.check('the answer says "Đã thêm 2.000, cập nhật 0, bỏ qua 0"', /Đã thêm 2[.]?000, cập nhật 0, bỏ qua 0/.test(done), done || (await ui.textOf(page.getByTestId('stay-import-error'))));
      s.check('the register grew by exactly 2.000', (await total(ctx)) - before === 2000, (await total(ctx)) - before);
    },
  },

  'SDC-10-07': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const tag = `1007-${ui.uniq()}`;
      const page = await ctx.page('tt1');
      const incidents = await ctx.q.count(`SELECT count(*) n FROM "stay_entries" WHERE "assignedTeamId" = 'uat-t1' AND "recordKind"::text = 'INCIDENT' AND "register"::text = 'SUSPENSION' AND "status"::text = 'ACTIVE' AND "archivedAt" IS NULL`);
      if (incidents < 300) {
        await B.openImport(ctx, page, 'tdc');
        const shown = await B.preview(ctx, page, { name: `F-300-${tag}.xlsx`, buffer: await B.workbook(ctx, B.INC, rowsOfT1(ctx, tag, 300)) });
        if (shown.previewed) await B.confirm(ctx, page);
      }
      await ui.goList(page, 'tdc');
      const wide = await overflow(page);
      s.check('the list page has no horizontal scroll bar at 1366 px', wide.page <= wide.window, wide);
      const table = page.locator('[data-testid="stay-list-table"]');
      const header = table.locator('thead th').first();
      const actions = table.locator('thead th').last();
      await table.evaluate((root) => {
        for (const el of [root, ...root.querySelectorAll('*')]) {
          el.scrollLeft = el.scrollWidth;
          el.scrollTop = el.scrollHeight;
        }
        window.scrollTo(0, document.body.scrollHeight);
        document.querySelectorAll('main').forEach((m) => (m.scrollTop = m.scrollHeight));
      });
      await page.waitForTimeout(300);
      s.check('the column headers are still seen after scrolling down', await inWindow(header), await header.boundingBox());
      s.check('the column "Thao tác" is still seen after scrolling right', await inWindow(actions), { box: await actions.boundingBox(), text: await actions.innerText() });
      // The list offers "Gọn | Đọc | Đầy đủ"; "Đầy đủ" (nothing clamped) is the wide density of the scenario.
      for (const name of [/^Gọn$/, /^Đầy đủ$/]) {
        const button = page.getByTestId('chon-mat-do').getByRole('button', { name });
        if (await button.count()) {
          await button.click();
          await page.waitForTimeout(300);
          const w = await overflow(page);
          s.check(`density ${name.source}: still no page scroll bar, no text over the neighbour cell`, w.page <= w.window && (await spilling(page)).length === 0, { w, spill: (await spilling(page)).slice(0, 5) });
        } else s.check(`the density ${name.source} can be chosen`, false, 'no such button on the list');
      }
      // Back to the density a person starts with: the choice is kept, and the row below is judged as they see it.
      await page.getByTestId('chon-mat-do').getByRole('button', { name: /^Đọc$/ }).click();
      await page.waitForTimeout(300);
      const dai = await ctx.q.one(`SELECT "id","code" FROM "stay_entries" WHERE "id" = 'uat-e-R-DAI'`);
      await ui.goList(page, 'tdc', `?stdc_loai=CASE&stdc_tk=${encodeURIComponent(`*~${dai.code}`)}`);
      const row = ui.rowOf(page, dai.id);
      const height = (await row.boundingBox())?.height;
      s.check('the row of R-DAI is not unusually tall', !!height && height < 200, height);
      const cut = await row.evaluate((tr) => [...tr.querySelectorAll('*')].some((el) => (el.scrollHeight > el.clientHeight + 2 || el.scrollWidth > el.clientWidth + 2) && /Đối tượng lợi dụng/.test(el.textContent ?? '')) || /…/.test(tr.textContent ?? ''));
      const full = await row.evaluate((tr) => [...tr.querySelectorAll('[title]')].some((el) => (el.getAttribute('title') ?? '').length > 1000));
      s.check('the 1.500 characters are cut with a sign that there is more', cut, await row.innerText().then((t) => t.slice(0, 200)));
      s.note(`the full content is ${full ? '' : 'not '}in a tooltip of the row; the form shows it whole`);
      s.check('no text of the row runs over the neighbour cell', (await spilling(page)).length === 0, await spilling(page));
      await ui.goEntry(page, dai.id);
      for (const tab of ['general', 'decision', 'accused', 'limitation', 'history']) {
        await page.getByTestId(`tab-${tab}`).click();
        await page.settle(500);
        const w = await overflow(page);
        s.check(`R-DAI, tab ${tab}: no horizontal scroll bar`, w.page <= w.window, w);
      }
      await page.getByTestId('tab-general').click();
      s.check('the content of R-DAI is seen whole on the form', (await page.getByTestId('stay-content').inputValue()).length >= 1400);
      await ui.goList(page, 'tdc');
      let pages = 1;
      const started = Date.now();
      while (pages < 15) {
        const next = page.getByTestId('list-page-shell-pagination').getByRole('button', { name: 'Sau' });
        if (!(await next.count()) || !(await next.isEnabled())) break;
        await next.click();
        await ui.listReady(page);
        pages += 1;
      }
      s.check(`15 pages are walked through without the browser hanging (${pages} pages, ${((Date.now() - started) / 1000).toFixed(0)} s)`, pages === 15, pages);

      await B.openImport(ctx, page, 'tdc');
      const shown = await B.preview(ctx, page, { name: `${tag}-view.xlsx`, buffer: await B.workbook(ctx, B.INC, rowsOfT1(ctx, `${tag}-v`, 300)) });
      s.check('F-300 is previewed', shown.previewed, shown.error);
      s.check('the import dialog lies within the window, its confirm button reachable', await inWindow(page.getByTestId('stay-import-confirm')), await page.getByTestId('stay-import-confirm').boundingBox());
      const dialogWide = await overflow(page);
      s.check('and makes no page scroll bar', dialogWide.page <= dialogWide.window, dialogWide);
      await page.getByTestId('stay-import-cancel').click();

      const code = `VV-${tag}-M`;
      await ui.fixture(ctx, (S) => S.linked(ctx.pg, `${tag}-t`, {}, { code }));
      const source = await ui.fixture(ctx, async (S) => S.entry(ctx.pg, `${tag}-s`, { crimeId: await crime(ctx), content: 'Đối tượng '.repeat(60) }));
      const incidentId = (await ctx.q.incident(code)).id;
      await ui.goEntry(page, source);
      await page.getByTestId('stay-attach').click();
      await page.getByTestId('attach-search').fill(code);
      await page.getByTestId(`attach-pick-${incidentId}`).click();
      await page.getByTestId('merge-compare').waitFor();
      await page.settle(500);
      const confirm = page.getByTestId('attach-confirm-merge');
      await confirm.scrollIntoViewIfNeeded();
      s.check('the comparison dialog lies within the window, its confirm button reachable', await inWindow(confirm), await confirm.boundingBox());
      const mergeWide = await overflow(page);
      s.check('and makes no page scroll bar', mergeWide.page <= mergeWide.window, mergeWide);
      await ui.goList(page, 'dc');
      const dc = await overflow(page);
      s.check('the discontinuation register has no page scroll bar', dc.page <= dc.window, dc);
    },
  },

  'SDC-10-09': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const crimeId = await crime(ctx);
      const tag = ui.uniq();
      const body = (number, over = {}) => ({
        register: 'SUSPENSION', recordKind: 'INCIDENT', crimeId, content: `10-09 ${number}`, severity: 'NGHIEM_TRONG', occurredOn: '2020-01-01', receivedOn: '2025-05-01',
        decisionNumber: number, decisionDate: '2025-05-15', assignedTeamId: ui.L.TEAMS.t1.id, custodyOfficerId: ui.L.userId('cb1'), requestKey: randomUUID(), ...over,
      });
      const numberOf = (code) => Number(String(code).split('-')[2]);
      const largest = await ctx.q.one(`SELECT "code" FROM "stay_entries" WHERE "code" LIKE 'TDC-2025-%' ORDER BY "code" DESC LIMIT 1`);
      const counters = () => ctx.q.many(`SELECT "templateId","periodKey","currentValue" FROM "document_number_counters" ORDER BY 1, 2`);
      const before = await counters();

      const answers = await Promise.all(Array.from({ length: 20 }, (_, i) => ctx.call('tt1', 'POST', '/stay-register/entries', body(`${501 + i}-${tag}/QĐ`))));
      const codes = answers.map((r) => (data(r)?.entry ?? data(r))?.code).filter(Boolean);
      s.check('all 20 commands sent at once succeed', answers.every((r) => r.status < 300) && codes.length === 20, answers.filter((r) => r.status >= 300).map((r) => [r.status, r.body]));
      s.check('20 codes TDC-2025-NNNNN, all different', new Set(codes).size === 20 && codes.every((c) => /^TDC-2025-\d{5}$/.test(c)), codes);
      s.check('all larger than the largest code noted', codes.every((c) => numberOf(c) > (largest ? numberOf(largest.code) : 0)), { largest: largest?.code, codes });
      const dc = data(await ctx.call('tt1', 'POST', '/stay-register/entries', body(`DC-${tag}`, { register: 'DISCONTINUATION', recordKind: 'CASE' })));
      const dcCode = (dc?.entry ?? dc)?.code;
      s.check('the discontinuation entry takes its own series DC-2025-…', /^DC-2025-\d{5}$/.test(dcCode ?? ''), dc);
      const y24 = data(await ctx.call('tt1', 'POST', '/stay-register/entries', body(`24-${tag}`, { decisionDate: '2024-05-15', receivedOn: '2024-05-01' })));
      s.check('the decision of 2024 takes the series of 2024', /^TDC-2024-\d{5}$/.test((y24?.entry ?? y24)?.code ?? ''), y24);
      const last = codes.slice().sort().pop();
      const top = await ctx.q.one(`SELECT "id","updatedAt" FROM "stay_entries" WHERE "code" = $1`, [last]);
      if (top) {
        const stamp = data(await ctx.call('tt1', 'GET', `/stay-register/entries/${top.id}`)).updatedAt;
        const gone = await ctx.call('tt1', 'DELETE', `/stay-register/entries/${top.id}?expectedUpdatedAt=${encodeURIComponent(stamp)}`);
        s.check('the entry with the largest code is deleted', gone.status < 300, gone.body);
        const next = data(await ctx.call('tt1', 'POST', '/stay-register/entries', body(`21-${tag}`, { decisionDate: '2025-05-20' })));
        const code = (next?.entry ?? next)?.code;
        s.check('the entry made after it takes a larger code: the deleted one is not issued again', !!code && numberOf(code) > numberOf(last), { deleted: last, next: code });
        s.check('the deleted code is on no entry', (await ctx.q.count(`SELECT count(*) n FROM "stay_entries" WHERE "code" = $1`, [last])) === 0);
      }
      s.check('the counters of every other kind of document are as noted', JSON.stringify(await counters()) === JSON.stringify(before), { before, after: await counters() });
      const petition = await ctx.call('qt', 'POST', '/petitions', { senderIsAnonymous: true, receivedDate: '2026-12-10', summary: `10-09 ${tag}` });
      const made = data(petition);
      const stt = made?.stt ?? made?.petition?.stt;
      s.check('a new petition takes a code of its own series', petition.status < 300 && !!stt && !/^(TDC|DC)-/.test(stt), petition.body);
      const after = await counters();
      const moved = after.filter((row) => !before.some((b) => JSON.stringify(b) === JSON.stringify(row)));
      s.check('it takes exactly the next number of the petition series', moved.length === 1 && String(stt ?? '').includes(String(moved[0].currentValue)), { stt, moved });
    },
  },
};

module.exports = {
  SCENARIOS,
  PREPARE: B.ownNamesUnique,
  SEEDED_FAULT: {
    // Every new code of the register is given back the same number: SDC-10-09 must see twenty commands fail or collide.
    break: (ctx) =>
      ctx.pg.query(`CREATE OR REPLACE FUNCTION uat_stuck_counter() RETURNS trigger AS $$ BEGIN NEW."lastNumber" := OLD."lastNumber"; RETURN NEW; END $$ LANGUAGE plpgsql;
        CREATE TRIGGER uat_stuck_counter BEFORE UPDATE ON "stay_code_counters" FOR EACH ROW EXECUTE FUNCTION uat_stuck_counter()`),
    restore: (ctx) => ctx.pg.query(`DROP TRIGGER IF EXISTS uat_stuck_counter ON "stay_code_counters"; DROP FUNCTION IF EXISTS uat_stuck_counter()`),
  },
};
