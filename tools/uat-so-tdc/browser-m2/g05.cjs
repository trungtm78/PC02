/**
 * Group 05, the limitation day (uat/approved/05-thoi-hieu-canh-bao-ra-soat, SDC-05-01 to 05-07). Expected values come
 * from the scenario text and the SPEC; the database is read to know which record a screen element is and to prove what
 * was stored.
 */
const B = require('./lane-b2-lib.cjs');
const R = require('./lane-b2-restore.cjs');
const T = require('./lane-b2-limit.cjs');
const H = require('./list-helpers.cjs');

const DAY_WORDS = /\d{2}\/\d{2}\/\d{4}/;
const refused = (r) => r.status >= 400 && r.status < 500;

/** A hand-typed entry per row [name, severity, offence day, expected day, years]; the form, the list and the export. */
async function computed(s, ctx, rows, { received = false, exportFile }) {
  const page = await ctx.page('cb1');
  const tag = `ZQ${B.uniq()}`;
  const made = [];
  for (const [name, severity, occurredOn, expected, years] of rows) {
    const receivedOn = received ? monthAfter(occurredOn) : undefined;
    const entry = await T.typeEntry(ctx, page, { severity, occurredOn, receivedOn, content: `${tag} ${name}` });
    const want = expected.split('-').reverse().join('/');
    s.check(`${name} + ${occurredOn}: the form says ${want} before saving`, entry.form.includes(want), entry.form);
    if (years) s.check(`${name}: the explanation says "+ ${years} năm"`, new RegExp(`\\+ ?${years} năm`).test(entry.form), entry.form);
    s.check(`${name}: no "Tạm tính" on the form`, !/Tạm tính/.test(entry.form), entry.form);
    s.check(`${name}: stored ${expected}`, entry.d === expected, entry.d);
    made.push({ ...entry, want });
  }
  for (const entry of made) {
    const cell = await T.cellOf(ctx, page, entry);
    s.check(`the list shows ${entry.want}, not "Tạm tính"`, cell.text.includes(entry.want) && !cell.text.includes('Tạm tính'), cell.text || cell);
    s.check(`the list never shows 01/03 for ${entry.want}`, !/01\/03\//.test(cell.text), cell.text);
  }
  if (exportFile) {
    const file = await T.exportedLimitations(ctx, page, exportFile);
    for (const entry of made) s.check(`the exported "Danh sách" says ${entry.want} for ${entry.code}`, (file[entry.code] ?? '').includes(entry.want), file[entry.code] ?? 'not in the file');
  }
}

function monthAfter(day) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1);
  return d.toISOString().slice(0, 10);
}

const SCENARIOS = {
  'SDC-05-01': {
    run: async (s, ctx) => {
      await computed(
        s,
        ctx,
        [
          ['Ít nghiêm trọng', 'IT_NGHIEM_TRONG', '2022-10-10', '2027-10-10', 5],
          ['Nghiêm trọng', 'NGHIEM_TRONG', '2018-03-08', '2028-03-08', 10],
          ['Rất nghiêm trọng', 'RAT_NGHIEM_TRONG', '2015-06-15', '2030-06-15', 15],
          ['Đặc biệt nghiêm trọng', 'DAC_BIET_NGHIEM_TRONG', '2010-12-20', '2030-12-20', 20],
        ],
        { received: true, exportFile: 'SDC-05-01' },
      );
    },
  },

  'SDC-05-02': {
    run: async (s, ctx) => {
      await computed(
        s,
        ctx,
        [
          ['Đặc biệt nghiêm trọng', 'DAC_BIET_NGHIEM_TRONG', '2004-02-29', '2024-02-29'],
          ['Ít nghiêm trọng', 'IT_NGHIEM_TRONG', '2020-02-29', '2025-02-28'],
          ['Nghiêm trọng', 'NGHIEM_TRONG', '2016-02-29', '2026-02-28'],
        ],
        {},
      );
    },
  },

  'SDC-05-03': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const entry = await B.newEntry(ctx, '0503', { severity: 'NGHIEM_TRONG', receivedOn: '2019-05-20', decisionDate: '2019-07-01', D: '2029-05-20', mode: 'PROVISIONAL' });
      const page = await ctx.page('cb1');
      const first = await T.cellOf(ctx, page, entry);
      s.check('list: "20/05/2029" with "Tạm tính"', first.text.includes('20/05/2029') && first.text.includes('Tạm tính'), first.text);
      await R.open(ctx, page, entry.id);
      await B.entryTab(page, 'limitation');
      await ui.shows(ui.tid(page, 'limitation-explanation'));
      const section = await ui.textOf(ui.tid(page, 'limitation-section'));
      s.check('form: 20/05/2029 marked "Tạm tính"', section.includes('20/05/2029') && section.includes('Tạm tính'), section);
      const why = await ui.textOf(ui.tid(page, 'limitation-explanation'));
      s.check('the explanation names the day received, 20/05/2019, + 10 năm', /tiếp nhận/i.test(why) && why.includes('20/05/2019') && /\+ ?10 năm/.test(why), why);
      await ui.tid(page, 'stay-edit').click();
      await page.settle(500);
      await B.entryTab(page, 'general');
      await ui.tid(page, 'stay-occurredOn').fill('2018-03-08');
      await B.entryTab(page, 'limitation');
      await page.waitForTimeout(800);
      await page.settle(500);
      const preview = await ui.textOf(ui.tid(page, 'limitation-section'));
      s.check('before saving, the limitation area shows 08/03/2028 without "Tạm tính"', preview.includes('08/03/2028') && !/Tạm tính/.test(preview), preview);
      await ui.tid(page, 'stay-save').first().click();
      await ui.shows(page.getByRole('status').filter({ hasText: /Đã lưu bản ghi/ }), 30000);
      const after = await T.cellOf(ctx, page, entry);
      s.check('list: 08/03/2028, "Tạm tính" gone', after.text.includes('08/03/2028') && !after.text.includes('Tạm tính'), after.text);
      await R.open(ctx, page, entry.id);
      await B.entryTab(page, 'limitation');
      await ui.shows(ui.tid(page, 'limitation-date'));
      const saved = await ui.textOf(ui.tid(page, 'limitation-section'));
      s.check('form: 08/03/2028, "Tạm tính" gone', saved.includes('08/03/2028') && !/Tạm tính/.test(saved), saved);
      await ui.tid(page, 'stay-edit').click();
      await page.settle(500);
      await B.entryTab(page, 'general');
      await ui.tid(page, 'stay-occurredOn').fill('2019-05-21');
      await ui.tid(page, 'stay-save').first().click();
      await page.waitForTimeout(800);
      await page.settle();
      await B.entryTab(page, 'general');
      const cell = await ui.textOf(ui.tid(page, 'stay-field-occurredOn'));
      const stored = (await ctx.pg.query(`SELECT to_char("occurredOn",'YYYY-MM-DD') d FROM "stay_entries" WHERE "id" = $1`, [entry.id])).rows[0].d;
      s.check('a day of offence after the day received is stopped with the error by the cell', stored === '2018-03-08' && /tiếp nhận/i.test(cell), [stored, cell]);
    },
  },

  'SDC-05-04': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const tag = `ZQ0504${B.uniq()}`;
      const noClass = await B.newEntry(ctx, '0504A', { occurredOn: '2020-01-01', D: null, content: `${tag} a` });
      const noDays = await B.newEntry(ctx, '0504B', { severity: 'NGHIEM_TRONG', receivedOn: null, D: null, content: `${tag} b` });
      const control = await B.newEntry(ctx, '0504C', { severity: 'NGHIEM_TRONG', occurredOn: '2018-03-08', D: '2028-03-08', content: `${tag} c` });
      const page = await ctx.page('cb1');
      for (const [name, entry] of [['R-CDL', noClass], ['the entry with neither day', noDays]]) {
        await R.open(ctx, page, entry.id);
        await B.entryTab(page, 'limitation');
        await ui.shows(ui.tid(page, 'limitation-section'));
        await page.settle(600);
        const section = await ui.textOf(ui.tid(page, 'limitation-section'));
        s.check(`${name}: "Chưa đủ dữ liệu để tính" and no day`, /Chưa đủ dữ liệu để tính/.test(section) && !DAY_WORDS.test(section), section);
        const cell = await T.cellOf(ctx, page, entry);
        s.check(`${name} in the list: the same words, no day, no colour`, /Chưa đủ dữ liệu/.test(cell.text) && !DAY_WORDS.test(cell.text) && cell.level === null, cell);
      }
      await ui.goList(page, 'tdc');
      await H.setMulti(ctx, page, 'filter-chua-tinh', ['Có']);
      const listed = await ui.allRows(page);
      const ids = listed.map((r) => r.id);
      s.check('the filter "Chưa tính được thời hiệu" has both and not the control', ids.includes(noClass.id) && ids.includes(noDays.id) && !ids.includes(control.id), ids.length);
      s.check('its total line equals the number of rows listed', (await ui.total(page)) === ids.length || (await ui.pager(page)).total === ids.length, [await ui.pager(page), ids.length]);

      await ui.goList(page, 'tdc');
      const header = page.locator('[data-testid="stay-list-table"] thead th').filter({ hasText: 'Thời hiệu' });
      const sorter = (await header.locator('button').count()) ? header.locator('button').first() : header;
      await sorter.click();
      await ui.listReady(page);
      // The header takes the new order a moment after the click: read at once on a loaded machine it still says "none",
      // and a second click would then turn the first order into descending.
      await header.evaluate(
        (th) =>
          new Promise((done) => {
            const until = Date.now() + 8000;
            const look = () => (th.getAttribute('aria-sort') === 'ascending' || Date.now() > until ? done(null) : setTimeout(look, 100));
            look();
          }),
      );
      if ((await header.getAttribute('aria-sort')) !== 'ascending') {
        await sorter.click();
        await ui.listReady(page);
      }
      const all = await ui.allRows(page);
      const firstWithout = all.findIndex((r) => !DAY_WORDS.test(r.cells['Thời hiệu'] ?? ''));
      const datedAfter = firstWithout < 0 ? [] : all.slice(firstWithout).filter((r) => /còn|Đã hết/i.test(r.cells['Thời hiệu'] ?? ''));
      s.check('sorted by the limitation ascending, the two stand at the end, after every dated row', (await header.getAttribute('aria-sort')) === 'ascending' && [noClass.id, noDays.id].every((id) => all.findIndex((r) => r.id === id) >= firstWithout) && datedAfter.length === 0, { sort: await header.getAttribute('aria-sort'), firstWithout, total: all.length, datedAfter: datedAfter.slice(0, 3) });

      await ui.goEntry(page, noClass.id, { edit: true });
      await B.entryTab(page, 'general');
      await ui.pick(page, 'stay-severity', 'IT_NGHIEM_TRONG');
      await ui.tid(page, 'stay-save').first().click();
      await ui.shows(page.getByRole('status').filter({ hasText: /Đã lưu bản ghi/ }), 30000);
      const cell = await T.cellOf(ctx, page, noClass);
      s.check('after the classification is given, R-CDL has a day', cell.text.includes('01/01/2025'), cell.text);
      await ui.goList(page, 'tdc');
      await H.setMulti(ctx, page, 'filter-chua-tinh', ['Có']);
      s.check('and it left the filter', !(await ui.allRows(page)).some((r) => r.id === noClass.id));
    },
  },

  'SDC-05-05': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const rec = await B.linkedIncident(ctx, '0505', { severity: 'NGHIEM_TRONG', occurredOn: '2018-03-08', receivedOn: '2018-03-10', D: '2028-03-08' });
      const incidentDay = async () => (await ctx.q.one(`SELECT to_char("ngayHetThoiHieuVV",'YYYY-MM-DD') d FROM "incidents" WHERE "id" = $1`, [rec.id])).d;
      await ctx.pg.query(`UPDATE "incidents" SET "ngayHetThoiHieuVV" = '2028-03-08' WHERE "id" = $1`, [rec.id]);
      const page = await ctx.page('tt1');
      await R.open(ctx, page, rec.entry.id);
      const reason = 'cộng thời gian đối tượng trốn theo văn bản VKS số 12';
      const empty = await T.adjustLimitation(ctx, page, 'manual', { endsOn: '2030-03-08', reason: '' });
      const field = await ui.textOf(ui.tid(page, 'limitation-adjust-field-reason'));
      s.check('without a reason it is stopped, the error by the reason cell', !empty.done && /[Bb]ắt buộc|[Nn]hập lý do/.test(field), field);
      const saved = await T.adjustLimitation(ctx, page, 'manual', { reason });
      s.check('with the reason it is saved', saved.done, saved.words);
      const section = async () => ui.textOf(ui.tid(page, 'limitation-section'));
      s.check('the day is 08/03/2030, marked as set by hand', (await section()).includes('08/03/2030') && /sửa tay/i.test(await section()), await section());
      s.check('the incident holds the same day', (await incidentDay()) === '2030-03-08', await incidentDay());

      await ui.tid(page, 'stay-edit').click();
      await page.settle(500);
      await B.entryTab(page, 'general');
      await ui.pick(page, 'stay-severity', 'RAT_NGHIEM_TRONG');
      await ui.tid(page, 'stay-save').first().click();
      await ui.shows(page.getByRole('status').filter({ hasText: /Đã lưu bản ghi/ }), 30000);
      await R.open(ctx, page, rec.entry.id);
      await B.entryTab(page, 'limitation');
      await ui.shows(ui.tid(page, 'limitation-date'));
      s.check('changing the classification leaves the day at 08/03/2030', (await ui.textOf(ui.tid(page, 'limitation-date'))) === '08/03/2030' && (await incidentDay()) === '2030-03-08', [await section(), await incidentDay()]);

      const rows = await T.historyRows(ctx, page);
      const line = rows.find((r) => r.includes('08/03/2030') && r.includes(reason));
      s.check('the history has the line 08/03/2028 → 08/03/2030 with the reason, tt1 and the time', !!line && line.includes('08/03/2028') && /Phạm Quốc Tuấn/.test(line) && /\d{1,2}:\d{2}/.test(line), rows);

      const back = await T.adjustLimitation(ctx, page, 'recompute');
      s.check('"Tính lại theo quy tắc" is confirmed', back.done, back.words);
      // "Sửa tay" is also the name of the button of the tab: the way of counting is the badge beside the day.
      s.check('the day goes back to 08/03/2033, no longer set by hand', (await section()).includes('08/03/2033') && (await ui.tid(page, 'limitation-by-hand').count()) === 0, await section());
      s.check('the incident holds 08/03/2033', (await incidentDay()) === '2033-03-08', await incidentDay());
      const after = await T.historyRows(ctx, page);
      // The history tells a recomputation by the cells it changed: the day, the way of counting and the reason.
      s.check('the history has the lines of the recomputation', after.length > rows.length && after.some((r) => r.includes('08/03/2030 → 08/03/2033')) && after.some((r) => /Sửa tay → Tính/.test(r)), after);
    },
  },

  'SDC-05-06': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const rec = await B.linkedIncident(ctx, '0506', { severity: 'NGHIEM_TRONG', occurredOn: '2018-03-08', D: '2028-03-08' });
      const history = () => ctx.call('tt1', 'GET', `/stay-register/entries/${rec.entry.id}/history`).then((r) => JSON.stringify(r.body));
      const before = await history();
      const shown = async (page) => (await page.locator('[data-testid^="limitation-action-"]').count());
      const cb1 = await ctx.page('cb1');
      await R.open(ctx, cb1, rec.entry.id);
      await ui.tid(cb1, 'stay-edit').click();
      await cb1.settle(500);
      await B.entryTab(cb1, 'limitation');
      await ui.shows(ui.tid(cb1, 'limitation-date'));
      s.check('cb1 in "Sửa" sees no button of the limitation', (await shown(cb1)) === 0, await ui.textOf(ui.tid(cb1, 'limitation-section')));
      const typed = await ui.tid(cb1, 'limitation-section').locator('input:not([readonly]):not([disabled])').evaluateAll((els) => els.filter((e) => e.type === 'date').map((e) => e.getAttribute('data-testid')));
      s.check('and the day of the limitation is read only', !typed.some((t) => /limitation|EndsOn/i.test(t ?? '')), typed);
      for (const [what, path, body] of [['manual change', 'limitation/manual', { endsOn: '2030-03-08', reason: 'hợp lệ' }], ['"Không áp dụng"', 'limitation/not-applicable', { reason: 'hợp lệ' }]]) {
        const res = await T.command(ctx, 'cb1', rec.entry.id, path, body);
        s.check(`${what} sent by cb1 is refused (403)`, res.status === 403, T.said(res));
      }
      const ld = await ctx.page('ld');
      await R.open(ctx, ld, rec.entry.id);
      await B.entryTab(ld, 'limitation');
      await ui.shows(ui.tid(ld, 'limitation-date'));
      s.check('ld sees no button of the limitation either', (await shown(ld)) === 0, await ui.textOf(ui.tid(ld, 'limitation-section')));
      s.check('the day is still 08/03/2028', (await ctx.q.entryById(rec.entry.id)).limitationEndsOn && (await ui.textOf(ui.tid(ld, 'limitation-date'))) === '08/03/2028');
      s.check('the history has no new line', (await history()) === before);
    },
  },

  'SDC-05-07': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const rec = await B.linkedIncident(ctx, '0507', { severity: 'NGHIEM_TRONG', occurredOn: '2017-02-14', D: '2027-02-14' });
      const page = await ctx.page('tt1');
      await ui.goList(page, 'tdc');
      const card = await H.cardNumber(ctx, page, 'expiringSoon');
      const before = { tt1: await T.bellsAbout(ctx, 'tt1', rec.entry), cb1: await T.bellsAbout(ctx, 'cb1', rec.entry) };
      await R.open(ctx, page, rec.entry.id);
      const empty = await T.adjustLimitation(ctx, page, 'not-applicable', { reason: '' });
      s.check('without a reason it is stopped', !empty.done && (await ctx.q.entryById(rec.entry.id)).limitationMode !== 'NOT_APPLICABLE', empty.words);
      const reason = 'tội phạm thuộc trường hợp không áp dụng thời hiệu theo Điều 28 BLHS';
      const saved = await T.adjustLimitation(ctx, page, 'not-applicable', { reason });
      s.check('with the reason it is saved', saved.done, saved.words);
      const cell = await T.cellOf(ctx, page, rec.entry);
      s.check('the cell says "Không áp dụng", no colour', /Không áp dụng/.test(cell.text) && cell.level === null, cell);
      await ui.goList(page, 'tdc');
      s.check('the card "Sắp hết thời hiệu" is down 1', (await H.cardNumber(ctx, page, 'expiringSoon')) === card - 1, [card, await H.cardNumber(ctx, page, 'expiringSoon')]);
      await T.alertJob(ctx, '2026-12-11T07:00:00+07:00', [rec.entry.id]);
      await T.alertJob(ctx, '2027-02-15T07:00:00+07:00', [rec.entry.id]);
      const after = { tt1: await T.bellsAbout(ctx, 'tt1', rec.entry), cb1: await T.bellsAbout(ctx, 'cb1', rec.entry) };
      s.check('after two runs of the job (the second after the old day) neither cb1 nor tt1 has a bell about it', JSON.stringify(before) === JSON.stringify(after), [before, after]);
      await ui.goList(page, 'tdc');
      await H.cardClick(ctx, page, 'expired');
      await B.registerSearch(ctx, page, rec.entry.code);
      s.check('it is not in the card "Đã hết thời hiệu"', (await ui.table(page)).rows.length === 0, (await ui.table(page)).rows);
      await R.open(ctx, page, rec.entry.id);
      s.check('it has no "Ghi nhận hết thời hiệu"', (await ui.tid(page, 'stay-recognise-expiry').count()) === 0, await R.barOf(page));
      const rows = await T.historyRows(ctx, page);
      s.check('the history says it was marked, with the reason and the person', rows.some((r) => r.includes(reason) && /Phạm Quốc Tuấn/.test(r)), rows);
    },
  },
};

/** The seeded fault: the officer's name in the history lines is changed, so SDC-05-05 must go red. */
const SEEDED_FAULT = {
  break: async (ctx) => ctx.pg.query(`UPDATE "users" SET "firstName" = 'Tấn' WHERE "id" = 'uat-u-tt1'`),
  restore: async (ctx) => ctx.pg.query(`UPDATE "users" SET "firstName" = 'Tuấn' WHERE "id" = 'uat-u-tt1'`),
};

module.exports = { SCENARIOS, NOT_RUNNABLE: {}, SEEDED_FAULT };
