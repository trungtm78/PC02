/**
 * Screen half of SDC-03-08 and SDC-03-22 (their commands are run by the HTTP half): what the screens of a record that
 * already has an entry in force offer. Expected results from the scenario texts of uat/approved.
 */
const B = require('./lane-b2-lib.cjs');

const HTTP_HALF = 'the commands sent straight to the server are run by the HTTP half of this scenario';

const SCENARIOS = {
  'SDC-03-08': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const rec = await B.linkedIncident(ctx, '0308', { D: '2030-01-01' });
      const page = await ctx.page('cb1');
      await B.goIncident(ctx, page, rec.id);
      await ui.shows(ui.tid(page, 'register-link-banner'), 30000);
      s.check('the screen of an incident already suspended has no "Tạm đình chỉ" button', (await ui.tid(page, 'btn-suspend-incident').count()) === 0);
      const band = await ui.textOf(ui.tid(page, 'register-link-banner'));
      s.check('and its band names the entry in force', band.includes(rec.entry.code), band);
      await ui.goList(page, 'tdc');
      await ui.listReady(page);
      await B.registerSearch(ctx, page, rec.entry.code);
      await B.allStatuses(ctx, page);
      const rows = (await ui.table(page)).rows;
      const stored = await ctx.q.entriesOfIncident(rec.code);
      s.adapter(`${HTTP_HALF}; the register has no filter for the code of the source record: the entry is found by its own code and counted by SQL`);
      s.check('the register lists the entry, the only one of the incident', rows.length === 1 && rows[0].cells['Mã'] === rec.entry.code && stored.length === 1, [rows.map((r) => r.cells['Mã']), stored.length]);
    },
  },

  'SDC-03-22': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const va = await B.newCase(ctx, '0322', { status: 'TAM_DINH_CHI' });
      await ctx.pg.query(`UPDATE "cases" SET "governanceRevision" = 1, "investigationPhase" = NULL WHERE "id" = $1`, [va.id]);
      const entry = await B.newEntry(ctx, '0322', { case: va.id, previous: 'DANG_DIEU_TRA', D: '2030-01-01' });
      const page = await ctx.page('cb1');
      await B.governed(ctx, async () => {
        await B.goLegal(ctx, page, va.id);
        const offered = (await B.optionsOf(page, 'Thao tác nghiệp vụ')).map((o) => o.value);
        const suspensions = offered.filter((code) => code.startsWith('SUSPEND_'));
        const usable = [];
        for (const code of suspensions) {
          await B.chooseAction(page, code);
          if (await B.button(page, 'Lưu dự thảo quyết định').isEnabled()) usable.push(code);
        }
        s.check('the case screen lets no suspension be drafted', usable.length === 0, { offered: suspensions, usable });
        const link = page.getByRole('link').filter({ hasText: entry.code });
        s.check('and it leads to the entry in force', (await link.count()) >= 1, (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 300));
      });
      s.adapter(HTTP_HALF);
    },
  },
};

/** The seeded fault: the register is switched off, so the band and the list are gone and both scenarios must go red. */
const SEEDED_FAULT = {
  break: async (ctx) => ctx.pg.query(`UPDATE "feature_flags" SET "enabled" = false WHERE "key" = 'stay-register'`),
  restore: async (ctx) => ctx.pg.query(`UPDATE "feature_flags" SET "enabled" = true WHERE "key" = 'stay-register'`),
};

module.exports = { SCENARIOS, NOT_RUNNABLE: {}, SEEDED_FAULT };
