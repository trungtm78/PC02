/**
 * Group 01 — the two register lists (uat/approved/01-danh-sach). Every expected value is the one the scenario text
 * states; the database is read only to know which record a row of the screen is (the facts behind a filter).
 */
const H = require('./list-helpers.cjs');

const { GROUP, TITLES, menuEntry, menuLines, openMenuGroup, refusedScreen, more } = H;

const SCENARIOS = {
  'SDC-01-01': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const page = await ctx.page('cb1');
      s.check('the menu has the group of the two registers', await openMenuGroup(ctx, page), await menuLines(page));
      s.check('the group offers the two register entries', (await ui.shows(menuEntry(page, TITLES.tdc))) && (await ui.shows(menuEntry(page, TITLES.dc))), await menuLines(page));
      const lines = await menuLines(page);
      const at = lines.findIndex((l) => l === GROUP);
      // The line after the two entries is the next group of the menu, not a third entry.
      s.check(`"${GROUP}" holds exactly the two entries`, at >= 0 && lines[at + 1] === TITLES.tdc && lines[at + 2] === TITLES.dc && lines[at + 3] === 'Vụ việc', lines.slice(Math.max(0, at), at + 5));
      const cases = lines.indexOf('Quản lý vụ án');
      // Directly below the cases: between the two group titles there are only the entries of the cases group itself.
      s.check('the group sits directly below the cases', cases >= 0 && at > cases && lines.slice(cases + 1, at).every((l) => /vụ án/i.test(l)), lines.slice(Math.max(0, cases), at + 1));
      for (const [register, title] of Object.entries(TITLES)) {
        await menuEntry(page, title).first().click();
        await ui.listReady(page);
        s.check(`"${title}" opens the list of that register, under that title`, new URL(page.url()).pathname === ui.PATHS[register] && (await ui.shows(page.getByRole('heading', { name: title, exact: true }))), page.url());
      }
      await page.goBack();
      await ui.listReady(page);
      s.check(
        'Back returns to the suspension register without an error',
        new URL(page.url()).pathname === ui.PATHS.tdc && (await ui.shows(page.getByRole('heading', { name: TITLES.tdc, exact: true }))) && (await page.getByRole('alert').count()) === 0,
        page.url(),
      );
    },
  },

  'SDC-01-02': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const { L } = ui;
      const kq = await ctx.page('kq');
      const hasGroup = await openMenuGroup(ctx, kq);
      s.check('kq does not see the group of the registers', !hasGroup, await menuLines(kq));
      await refusedScreen(s, ctx, kq, 'tdc', 'kq on the suspension register');

      // ht, for this scenario only, in a team whose template grants the view of the suspension register and nothing else.
      const code = 'UAT_CHI_XEM_TDC';
      const templates = async () => L.rowsOf((await ctx.call('qt', 'GET', '/authz/templates')).body);
      if (!(await templates()).some((t) => t.code === code)) {
        const made = await ctx.call('qt', 'POST', '/authz/templates', { name: code, code, entries: { 'read:SuspensionEntry': 'TEAM_TREE' }, reason: 'UAT chỉ xem Sổ TĐC' });
        if (made.status >= 300) return s.notRun('ht with the right to view only the suspension register', `creating the template answered ${made.status}`);
      }
      const memberTemplateId = (await templates()).find((t) => t.code === code)?.id;
      await ctx.pg.query(`INSERT INTO "teams" ("id","name","code","level","updatedAt") VALUES ('uat-tx','Tổ thử chỉ xem sổ','uat-tx',0,now()) ON CONFLICT ("id") DO NOTHING`);
      const current = L.rowsOf((await ctx.call('qt', 'GET', '/authz/teams')).body).find((t) => (t.teamId ?? t.id) === 'uat-tx');
      const set = await ctx.call('qt', 'PUT', '/authz/teams/uat-tx', { mode: 'EXPLICIT', memberTemplateId, overrides: [], expectedRevision: current?.revision ?? 0, reason: 'UAT chỉ xem Sổ TĐC' });
      if (set.status !== 200) return s.notRun('ht with the right to view only the suspension register', `configuring the test team answered ${set.status} ${L.short(set.body)}`);
      const before = (await ctx.pg.query(`SELECT "teamId","isLeader" FROM "user_teams" WHERE "userId" = $1`, [L.userId('ht')])).rows;
      try {
        await ctx.pg.query(`DELETE FROM "user_teams" WHERE "userId" = $1`, [L.userId('ht')]);
        await ctx.pg.query(`INSERT INTO "user_teams" ("userId","teamId","isLeader") VALUES ($1,'uat-tx',false)`, [L.userId('ht')]);
        const ht = await ctx.page('ht');
        await openMenuGroup(ctx, ht);
        const lines = await menuLines(ht);
        s.check('ht sees the group with exactly the entry "Sổ tạm đình chỉ"', lines.includes(GROUP) && lines.includes(TITLES.tdc) && !lines.includes(TITLES.dc), lines);
        await refusedScreen(s, ctx, ht, 'dc', 'ht on the discontinuation register');
      } finally {
        await ctx.pg.query(`DELETE FROM "user_teams" WHERE "userId" = $1`, [L.userId('ht')]);
        for (const m of before) await ctx.pg.query(`INSERT INTO "user_teams" ("userId","teamId","isLeader") VALUES ($1,$2,$3)`, [L.userId('ht'), m.teamId, m.isLeader]);
      }
    },
  },

  'SDC-01-03': { run: (s, ctx) => H.kindTabs(s, ctx) },
  'SDC-01-04': { run: (s, ctx) => H.defaultOrder(s, ctx) },
  'SDC-01-05': { run: (s, ctx) => H.shortcutsAndTools(s, ctx) },
  'SDC-01-06': { run: (s, ctx) => H.tagSearch(s, ctx) },
  'SDC-01-07': { run: (s, ctx) => H.bulkDialogs(s, ctx) },
  'SDC-01-08': { run: (s, ctx) => H.cardsMatchRows(s, ctx) },
  'SDC-01-09': { run: (s, ctx) => H.limitationColumn(s, ctx) },
  'SDC-01-10': { run: (s, ctx) => H.limitationRange(s, ctx) },
  'SDC-01-11': { last: true, run: (s, ctx) => H.filterCriteria(s, ctx) },
  'SDC-01-12': {
    last: true,
    run: async (s, ctx) => {
      await more(ctx, 'F12', 24, (i) => ({ severity: 'NGHIEM_TRONG', occurredOn: '2022-05-05', D: '2032-05-05', decisionDate: `2026-05-${String(i).padStart(2, '0')}` }));
      await H.stateKept(s, ctx);
    },
  },
  'SDC-01-13': { run: (s, ctx) => H.listExport(s, ctx) },
  'SDC-01-14': { run: (s, ctx) => H.fullExport(s, ctx) },
  'SDC-01-15': { run: (s, ctx) => H.layoutRoundTrip(s, ctx), qd: 'QĐ-14' },
  'SDC-01-16': { run: (s, ctx) => H.emptyStates(s, ctx) },
  'SDC-01-17': { run: (s, ctx) => H.discontinuationList(s, ctx) },
  'SDC-01-18': {
    last: true,
    run: async (s, ctx) => {
      await more(ctx, 'F18', 24, (i) => ({ register: 'DISCONTINUATION', severity: 'NGHIEM_TRONG', occurredOn: '2022-05-05', D: '2032-05-05', decisionDate: `2026-04-${String(i).padStart(2, '0')}` }));
      await H.discontinuationTools(s, ctx);
    },
  },
};

/** The seeded fault of the group: the limitation date of R-DO-1 is moved, so SDC-01-09 and SDC-01-10 must go red. */
const SEEDED_FAULT = {
  break: async (ctx) => ctx.pg.query(`UPDATE "stay_entries" SET "limitationEndsOn" = DATE '2027-03-14' WHERE "id" = 'uat-e-R-DO-1'`),
  restore: async (ctx) => ctx.pg.query(`UPDATE "stay_entries" SET "limitationEndsOn" = DATE '2027-02-14' WHERE "id" = 'uat-e-R-DO-1'`),
};

module.exports = { SCENARIOS, NOT_RUNNABLE: {}, PREPARE: H.prepare, SEEDED_FAULT };
