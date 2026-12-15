/**
 * Screen half of SDC-05-08 to 05-11: the colour, the words and the buttons of an entry read at set clocks. The screen of
 * the run is served by a backend whose clock stands still, so the calls of the page are passed to a second backend
 * whose clock is set for each reading. Expected results from the scenario texts and BR-10.
 */
const B = require('./lane-b2-lib.cjs');
const R = require('./lane-b2-restore.cjs');
const T = require('./lane-b2-limit.cjs');
const J = require('../m2-jobs.cjs');
const L = require('../lib.cjs');

const PORT = 3977;
const WORD = { RED: /Đỏ/, YELLOW: /Vàng/, GREEN: /Xanh/ };
const ROUTED = 'the page was served by a second backend with its clock set (the calls of the screen passed to it)';

/** Runs `body(at)` with a second backend; `at(vnTime)` moves its clock and returns a page of cb1 served by it. */
async function atClocks(ctx, body) {
  const second = await J.server({ db: ctx.db, port: PORT, name: 'b2-0508', clock: true });
  const routed = [];
  try {
    await body(async (vnTime) => {
      await second.setNow(`${vnTime}+07:00`);
      // After a jump of the clock the server answers 503 until it has confirmed its permission configuration again.
      await second.call('cb1', 'GET', '/auth/me');
      const signedIn = await L.api(second.base).login(L.username('cb1'), L.readAccounts(ctx.db.name).password);
      const token = signedIn.token;
      if (!token) throw new Error(`precondition: cb1 cannot sign in on the second server (HTTP ${signedIn.status})`);
      const page = await ctx.page('cb1');
      await page.route(/\/api\/v1\//, async (route) => {
        const request = route.request();
        if (/notifications\/stream/.test(request.url())) return route.abort();
        const url = request.url().replace(ctx.ui.WEB, `http://127.0.0.1:${PORT}`);
        try {
          let response = await route.fetch({ url, headers: { ...request.headers(), authorization: `Bearer ${token}` } });
          // 503 while the server confirms its permission configuration again after the jump.
          for (let i = 0; i < 10 && response.status() === 503; i += 1) {
            await L.sleep(1000);
            response = await route.fetch({ url, headers: { ...request.headers(), authorization: `Bearer ${token}` } });
          }
          return await route.fulfill({ response });
        } catch {
          // A call still on its way when the page or the second server is closed.
          return route.abort().catch(() => {});
        }
      });
      routed.push(page);
      return page;
    });
  } finally {
    for (const page of routed) await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
    second.stop();
  }
}

/** One scenario of boundaries: each reading is [time in Việt Nam, level or null for no colour]. */
const boundaries = (tag, entry, readings) => ({
  run: async (s, ctx) => {
    const made = await B.newEntry(ctx, tag, { severity: 'IT_NGHIEM_TRONG', ...entry });
    await atClocks(ctx, async (at) => {
      for (const [time, level] of readings) {
        const page = await at(time);
        const cell = await T.cellOf(ctx, page, made);
        const words = level ? WORD[level].test(cell.text) : !/Đỏ|Vàng|Xanh|Đã hết/.test(cell.text);
        s.check(`${time.replace('T', ' ')} reads ${level ?? 'no colour'}, the words with the colour`, cell.found && cell.level === level && words, [cell.level, cell.text]);
      }
    });
    s.adapter(ROUTED);
  },
});

const SCENARIOS = {
  'SDC-05-08': boundaries('0508', { occurredOn: '2022-02-28', D: '2027-02-28' }, [
    ['2026-11-27T23:59:00', 'YELLOW'],
    ['2026-11-28T00:00:00', 'RED'],
    ['2026-08-27T12:00:00', 'GREEN'],
    ['2026-08-28T12:00:00', 'YELLOW'],
    ['2026-02-27T12:00:00', null],
    ['2026-02-28T12:00:00', 'GREEN'],
  ]),
  'SDC-05-09': boundaries('0509', { occurredOn: '2022-05-31', D: '2027-05-31' }, [
    ['2027-02-27T12:00:00', 'YELLOW'],
    ['2027-02-28T12:00:00', 'RED'],
    ['2026-11-29T12:00:00', 'GREEN'],
    ['2026-11-30T12:00:00', 'YELLOW'],
  ]),
  'SDC-05-10': boundaries('0510', { occurredOn: '2022-08-15', D: '2027-08-15' }, [
    ['2026-08-14T12:00:00', null],
    ['2026-08-15T12:00:00', 'GREEN'],
    ['2027-02-14T12:00:00', 'GREEN'],
    ['2027-02-15T12:00:00', 'YELLOW'],
    ['2027-05-14T12:00:00', 'YELLOW'],
    ['2027-05-15T12:00:00', 'RED'],
  ]),

  'SDC-05-11': {
    run: async (s, ctx) => {
      const rec = await B.linkedIncident(ctx, '0511', { severity: 'IT_NGHIEM_TRONG', occurredOn: '2022-02-28', D: '2027-02-28' });
      await atClocks(ctx, async (at) => {
        for (const [time, ended] of [['2027-02-28T23:59:00', false], ['2027-03-01T00:00:00', true], ['2027-03-01T06:30:00', true]]) {
          const page = await at(time);
          const cell = await T.cellOf(ctx, page, rec.entry);
          await R.open(ctx, page, rec.entry.id);
          const bar = await R.barOf(page);
          const clock = time.replace('T', ' ');
          if (!ended) {
            s.check(`${clock}: red, "Phục hồi" offered, no "Ghi nhận hết thời hiệu"`, cell.level === 'RED' && bar.includes('stay-restore') && !bar.includes('stay-recognise-expiry'), [cell.level, cell.text, bar]);
          } else {
            const words = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
            s.check(`${clock}: "Đã hết thời hiệu" ("Đã hết 1 ngày")`, /Đã hết 1 ngày/.test(cell.text), cell.text);
            s.check(`${clock}: "Ghi nhận hết thời hiệu" offered, "Phục hồi" replaced by the explanation`, bar.includes('stay-recognise-expiry') && !bar.includes('stay-restore') && /Đã hết thời hiệu; muốn phục hồi|hết thời hiệu nên không phục hồi/.test(words), [bar, (await page.getByTestId('stay-restore-blocked').count())]);
          }
        }
      });
      s.check('the incident stays "Tạm đình chỉ": running out changes no status', (await B.statusOf(ctx, rec.code)) === 'TAM_DINH_CHI', await B.statusOf(ctx, rec.code));
      s.adapter(ROUTED);
    },
  },
};

/** The seeded fault: the red threshold is widened to 4 months, so SDC-05-08 must go red. */
const SEEDED_FAULT = {
  break: async (ctx) => ctx.call('qt', 'PUT', '/stay-register/settings', { values: { CANH_BAO_THOI_HIEU_DO_THANG: '4' } }),
  restore: async (ctx) => ctx.call('qt', 'PUT', '/stay-register/settings', { values: { CANH_BAO_THOI_HIEU_DO_THANG: '3' } }),
};

module.exports = { SCENARIOS, NOT_RUNNABLE: {}, SEEDED_FAULT };
