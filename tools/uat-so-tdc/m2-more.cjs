/**
 * The scenarios and examples that need more than one request to the server: a clock the runner sets, the alert job,
 * a seeded database fault, Excel workbooks, a second server, and the legal actions of a Vụ án. Loaded at the end of
 * m2-handlers.cjs, which gives it the shared helpers.
 *
 * EVERY EXPECTED VALUE below is copied from the scenario text or the SPEC.
 */
const path = require('node:path');
const L = require('./lib.cjs');
const M = require('./m2-lib.cjs');
const J = require('./m2-jobs.cjs');
const X = require('./sinh-tep-excel.cjs');
const Files = require('./m2-files.cjs');

const { ok2xx, said } = M;
const iso = (d) => new Date(d).toISOString();
const refused = (r) => r.status >= 400 && r.status < 500;
const data = (r) => r.body?.data ?? r.body ?? {};
const CLOCK_PORT = 3966;
const RATE_PORT = 3967;
const RESTART_PORT = 3969;

module.exports = (C, H) => {
  const SC = C.SCENARIOS;
  const { uniq, says, linked, manualEntry, dayOf, statusOf } = H;

  // ── one server with a settable clock, started on first use, stopped by the runner ─────────────────────────────────
  async function clockServer(ctx) {
    if (!ctx.clockServer) {
      ctx.clockServer = await J.server({ db: ctx.db, port: CLOCK_PORT, name: 'clock', clock: true });
      ctx.cleanups.push(() => ctx.clockServer.stop());
    }
    return ctx.clockServer;
  }
  const at = (day, time = '12:00') => `${day.split('/').reverse().join('-')}T${time}:00+07:00`;

  /** An entry in force of T1 (officer cb1) with the limitation day of the scenario; `linkedTo` true: attached to a Vụ việc. */
  async function dated(ctx, label, D, occurredOn, severity = 'IT_NGHIEM_TRONG', linkedTo = false) {
    if (linkedTo) return linked(ctx, label, { severity, occurredOn, D });
    const entry = await manualEntry(ctx, label, { severity, occurredOn, D });
    return { entry };
  }
  /** The list row of an entry as `who` reads it on the server with the clock. */
  async function rowAt(server, who, entry) {
    const r = await server.call(who, 'GET', `/stay-register/entries?register=SUSPENSION&recordKind=${entry.recordKind}&tk=${encodeURIComponent(`*~${entry.decisionNumber}`)}`);
    const row = (data(r).items ?? []).find((x) => x.id === entry.id);
    return { r, row, level: row?.alert?.level ?? 'NONE', timeLeft: row?.alert?.timeLeft };
  }
  /** Reads the level of one entry at each instant of the list, with nothing run in between. */
  async function levels(s, ctx, entry, wanted) {
    const server = await clockServer(ctx);
    for (const [day, time, want, words] of wanted) {
      await server.setNow(at(day, time));
      const seen = await rowAt(server, 'cb1', entry);
      s.check(`${day} ${time}: the level is ${words}`, !!seen.row && seen.level === want, seen.row ? [seen.level, seen.timeLeft] : said(seen.r));
    }
  }
  const CLOCKED = 'a second server from source whose clock the runner sets (tools/uat-so-tdc/m2-clock.cjs); the level is read from the list answer, the colour and the cell words are screens';

  SC['SDC-05-08'] = {
    partial: 'the colour and the words of the Thời hiệu cell',
    run: async (s, ctx) => {
      s.adapter(CLOCKED);
      const { entry } = await dated(ctx, 'M2-0508', '2027-02-28', '2022-02-28');
      await levels(s, ctx, entry, [
        ['27/11/2026', '23:59', 'YELLOW', 'Vàng'], ['28/11/2026', '00:00', 'RED', 'Đỏ'],
        ['27/08/2026', '12:00', 'GREEN', 'Xanh'], ['28/08/2026', '12:00', 'YELLOW', 'Vàng'],
        ['27/02/2026', '12:00', 'NONE', 'không màu'], ['28/02/2026', '12:00', 'GREEN', 'Xanh'],
      ]);
    },
  };
  SC['SDC-05-09'] = {
    partial: 'the colour of the cell',
    run: async (s, ctx) => {
      s.adapter(CLOCKED);
      const { entry } = await dated(ctx, 'M2-0509', '2027-05-31', '2022-05-31');
      await levels(s, ctx, entry, [
        ['27/02/2027', '12:00', 'YELLOW', 'Vàng'], ['28/02/2027', '12:00', 'RED', 'Đỏ'],
        ['29/11/2026', '12:00', 'GREEN', 'Xanh'], ['30/11/2026', '12:00', 'YELLOW', 'Vàng'],
      ]);
    },
  };
  SC['SDC-05-10'] = {
    partial: 'the colour of the cell',
    run: async (s, ctx) => {
      s.adapter(`${CLOCKED}; R-XANH is an own entry with the same day D`);
      const { entry } = await dated(ctx, 'M2-0510', '2027-08-15', '2022-08-15');
      await levels(s, ctx, entry, [
        ['14/08/2026', '12:00', 'NONE', 'không màu'], ['15/08/2026', '12:00', 'GREEN', 'Xanh'],
        ['14/02/2027', '12:00', 'GREEN', 'Xanh'], ['15/02/2027', '12:00', 'YELLOW', 'Vàng'],
        ['14/05/2027', '12:00', 'YELLOW', 'Vàng'], ['15/05/2027', '12:00', 'RED', 'Đỏ'],
      ]);
    },
  };
  SC['SDC-05-11'] = {
    partial: 'the buttons "Phục hồi" / "Ghi nhận hết thời hiệu" and the sentences; their commands are called here',
    run: async (s, ctx) => {
      s.adapter(`${CLOCKED}; the presence of each button is checked by calling its command`);
      const made = await dated(ctx, 'M2-0511', '2027-02-28', '2022-02-28', 'IT_NGHIEM_TRONG', true);
      const server = await clockServer(ctx);
      const expired = async (day, time) => {
        const seen = await rowAt(server, 'cb1', made.entry);
        s.check(`${day} ${time}: "Đã hết thời hiệu", overdue by 1 day`, seen.level === 'EXPIRED' && seen.timeLeft?.kind === 'OVERDUE' && seen.timeLeft.days === 1, [seen.level, seen.timeLeft]);
        const e = await ctx.q.entryById(made.entry.id);
        const r = await server.call('cb1', 'POST', `/stay-register/entries/${e.id}/restore`, { expectedUpdatedAt: iso(e.updatedAt), restoreDecisionNumber: '511/QĐ-PH', restoreDecisionDate: '2027-03-01', restoreBasis: 'đã bắt được đối tượng', restoreResult: 'DANG_XAC_MINH' });
        says(s, `${day} ${time}: the restore is refused with words`, r, /hết thời hiệu/i);
      };
      await server.setNow(at('28/02/2027', '23:59'));
      const last = await rowAt(server, 'cb1', made.entry);
      s.check('28/02/2027 23:59: Đỏ', last.level === 'RED', [last.level, last.timeLeft]);
      const e = await ctx.q.entryById(made.entry.id);
      const early = await server.call('cb1', 'POST', `/stay-register/entries/${e.id}/recognise-expiry`, { expectedUpdatedAt: iso(e.updatedAt), decisionNumber: '511/QĐ', decisionDate: '2027-02-28', result: 'TDC_HET_THOI_HIEU' });
      says(s, '28/02/2027 23:59: the expiry cannot be recognised yet', early, /còn thời hiệu/i);
      await server.setNow(at('01/03/2027', '00:00'));
      await expired('01/03/2027', '00:00');
      await server.setNow(at('01/03/2027', '06:30'));
      await expired('01/03/2027', '06:30');
      s.check('the Vụ việc stays "Tạm đình chỉ" throughout', (await statusOf(ctx, made.code)) === 'TAM_DINH_CHI' && (await ctx.q.entryById(made.entry.id)).status === 'ACTIVE', await statusOf(ctx, made.code));
    },
  };

  // ── the alert job ────────────────────────────────────────────────────────────────────────────────────────────────
  const JOB = 'the daily job has no HTTP door: StayAlertDispatchService.run (what the 07:00 cron calls) is run in a process of its own at the instant of the scenario, limited to the entries of the scenario (tools/uat-so-tdc/m2-alert-job.cjs); bells are counted in the database instead of on the screen';
  const bells = async (ctx, who, entryId, level) =>
    ctx.q.count(`SELECT count(*) n FROM "notifications" WHERE "userId" = $1 AND "type" = 'STAY_ALERT_LEVEL' AND "metadata"->>'entryId' = $2 AND ($3::text IS NULL OR "metadata"->>'level' = $3)`, [L.userId(who), entryId, level ?? null]);
  async function job(s, ctx, now, ids, label) {
    const done = await J.alertJob(ctx.db, { now, entryIds: ids });
    s.check(`${label}: the alert job ran to its end`, done.code === 0 && !!done.result && done.result.skipped === false, done.out.slice(-600));
    return done;
  }

  async function threeMonthsLeft(s, ctx) {
    s.adapter(JOB);
    const { entry } = await dated(ctx, 'M2-V06', '2027-03-11', '2017-03-11', 'NGHIEM_TRONG');
    const listed = await rowAt({ call: ctx.call }, 'cb1', entry);
    s.check('exactly three months left on 11/12/2026: the row is red', listed.level === 'RED', [listed.level, listed.timeLeft]);
    await job(s, ctx, '2026-12-11T07:00:00+07:00', [entry.id], '11/12');
    const first = [await bells(ctx, 'cb1', entry.id, 'RED'), await bells(ctx, 'tt1', entry.id, 'RED')];
    s.check('one bell each for the officer cb1 and the leader tt1', first[0] === 1 && first[1] === 1, first);
    await job(s, ctx, '2026-12-12T07:00:00+07:00', [entry.id], '12/12');
    const again = [await bells(ctx, 'cb1', entry.id), await bells(ctx, 'tt1', entry.id)];
    s.check('never repeated: still one each the next day', again[0] === 1 && again[1] === 1, again);
  }

  SC['SDC-05-14'] = {
    run: async (s, ctx) => {
      s.adapter(`${JOB}; the recognition of 16/12 is sent to the server whose clock is set to that day`);
      const { entry } = await dated(ctx, 'M2-0514', '2026-11-30', '2021-11-30', 'IT_NGHIEM_TRONG', true);
      const count = async () => [await bells(ctx, 'cb1', entry.id, 'EXPIRED'), await bells(ctx, 'tt1', entry.id, 'EXPIRED')];
      for (const [day, want] of [['2026-12-01', 1], ['2026-12-02', 1], ['2026-12-07', 1], ['2026-12-08', 2], ['2026-12-15', 3]]) {
        await job(s, ctx, `${day}T07:00:00+07:00`, [entry.id], day);
        const n = await count();
        s.check(`${day}: cb1 has ${want} bell(s) "Đã hết thời hiệu" about the entry, tt1 the same`, n[0] === want && n[1] === want, n);
      }
      const server = await clockServer(ctx);
      await server.setNow('2026-12-16T09:00:00+07:00');
      const e = await ctx.q.entryById(entry.id);
      const r = await server.call('cb1', 'POST', `/stay-register/entries/${e.id}/recognise-expiry`, { expectedUpdatedAt: iso(e.updatedAt), decisionNumber: '514/QĐ', decisionDate: '2026-12-16', result: 'TDC_HET_THOI_HIEU' });
      s.check('16/12: cb1 records the expiry', ok2xx(r), said(r));
      await job(s, ctx, '2026-12-22T07:00:00+07:00', [entry.id], '2026-12-22');
      const n = await count();
      s.check('22/12: still 3, no more reminder', n[0] === 3 && n[1] === 3, n);
    },
  };

  SC['SDC-05-29'] = {
    run: async (s, ctx) => {
      s.adapter(`${JOB}; the injected fault is a deferred database trigger that fails the commit after the notices and the sent marks are written`);
      const { entry } = await dated(ctx, 'M2-0529', '2027-03-12', '2017-03-12', 'NGHIEM_TRONG');
      ctx.labels.entry = { 'SDC-05-29': entry.id };
      await job(s, ctx, '2026-12-11T07:00:00+07:00', [entry.id], 'set-up (the entry is yellow)');
      const count = async () => [await bells(ctx, 'cb1', entry.id, 'RED'), await bells(ctx, 'tt1', entry.id, 'RED'), await ctx.q.count(`SELECT count(*) n FROM "stay_alert_sent" WHERE "entryId" = $1 AND "level" = 'RED'`, [entry.id])];
      await ctx.pg.query(`CREATE OR REPLACE FUNCTION uat_fail_notice() RETURNS trigger AS $f$ BEGIN RAISE EXCEPTION 'UAT seeded fault after the notice'; END $f$ LANGUAGE plpgsql`);
      await ctx.pg.query(`CREATE CONSTRAINT TRIGGER uat_fail_notice AFTER INSERT ON "notifications" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW."type" = 'STAY_ALERT_LEVEL') EXECUTE FUNCTION uat_fail_notice()`);
      try {
        const failed = await J.alertJob(ctx.db, { now: '2026-12-12T07:00:00+07:00', entryIds: [entry.id] });
        s.check('the run with the fault ends in an error', failed.code !== 0 && /UAT seeded fault/.test(failed.out), [failed.code, failed.out.slice(-300)]);
      } finally {
        await ctx.pg.query(`DROP TRIGGER IF EXISTS uat_fail_notice ON "notifications"`);
        await ctx.pg.query(`DROP FUNCTION IF EXISTS uat_fail_notice()`);
      }
      const none = await count();
      s.check('nobody got a bell; no notice and no sent mark of this level is left', none.every((n) => n === 0), none);
      const server = await clockServer(ctx);
      await server.setNow('2026-12-12T07:05:00+07:00');
      const seen = await rowAt(server, 'cb1', entry);
      s.check('the list still shows Đỏ (the level is computed at read time)', seen.level === 'RED', [seen.level]);
      await job(s, ctx, '2026-12-12T07:10:00+07:00', [entry.id], 'fault off');
      const one = await count();
      s.check('cb1 and tt1 each get exactly one red bell', one[0] === 1 && one[1] === 1, one);
      await job(s, ctx, '2026-12-12T07:20:00+07:00', [entry.id], 'one more run');
      const still = await count();
      s.check('the extra run sends nothing', still[0] === 1 && still[1] === 1, still);
    },
  };

  SC['SDC-10-04'] = {
    run: async (s, ctx) => {
      s.adapter(JOB);
      const ids = [];
      for (let i = 1; i <= 4; i += 1) ids.push((await dated(ctx, `M2-1004${i}`, '2027-03-12', '2017-03-12', 'NGHIEM_TRONG')).entry.id);
      const startAt = Date.now() + 120_000;
      const both = await Promise.all([1, 2].map(() => J.alertJob(ctx.db, { now: '2026-12-12T07:00:00+07:00', entryIds: ids, startAt })));
      s.check('both processes end without an error', both.every((d) => d.code === 0 && d.result), both.map((d) => d.out.slice(-300)));
      for (const who of ['cb1', 'tt1']) {
        const n = [];
        for (const id of ids) n.push(await bells(ctx, who, id, 'RED'));
        s.check(`${who} has exactly 4 new bells, one per entry`, n.every((x) => x === 1), n);
      }
    },
  };

  // ── the Excel import: faults, one-use previews, the limit per minute, a restart ──────────────────────────────────
  const teamNames = { t1: L.TEAMS.t1.name };
  const officerNames = () => Object.fromEntries(['cb1', 'tt1', 'ht'].map((k) => [k, { lastName: L.PEOPLE[k][1], firstName: L.PEOPLE[k][2] }]));
  /** A clean workbook of `n` rows of T1 whose decision numbers begin with `prefix`. */
  const workbook = (prefix, n) => X.sheetFile(Files.rows(prefix, n), teamNames, officerNames());
  async function upload(base, token, buffer, name) {
    const form = new FormData();
    form.append('file', new Blob([buffer]), name);
    const res = await fetch(`${base}/stay-register/import/preview`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
    const text = await res.text();
    let body = null;
    try { body = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, body, text, data: body?.data ?? body };
  }
  const preview = (ctx, who, buffer, name) => upload(ctx.base, ctx.tk[who], buffer, name);
  const confirm = (ctx, who, previewId) => ctx.call(who, 'POST', '/stay-register/import/confirm', { previewId, choices: [] });
  const total = (ctx) => ctx.q.count(`SELECT count(*) n FROM "stay_entries"`);
  const batches = (ctx, like) => ctx.q.count(`SELECT count(*) n FROM "stay_import_batches" WHERE "fileName" LIKE $1`, [like]);
  const numbered = (ctx, prefix) => ctx.q.count(`SELECT count(*) n FROM "stay_entries" WHERE "decisionNumber" LIKE $1`, [`${prefix}%`]);

  SC['SDC-06-12'] = {
    run: async (s, ctx) => {
      s.adapter('the injected fault is a database trigger that refuses the insert of the 300th row; an own 300-row file (new numbers) stands for F-300, which an earlier run of the database may hold already');
      const prefix = `E${uniq()}-`;
      const file = await workbook(prefix, 300);
      const name = `m2-0612-${uniq()}.xlsx`;
      const pv = await preview(ctx, 'tt1', file, name);
      s.check('the preview of the 300 rows has no error', ok2xx(pv) && pv.data?.canConfirm === true && Number(pv.data?.totals?.rows) === 300, [said(pv), pv.data?.totals]);
      const n0 = await total(ctx);
      await ctx.pg.query(`CREATE OR REPLACE FUNCTION uat_fail_row() RETURNS trigger AS $f$ BEGIN RAISE EXCEPTION 'UAT seeded fault at the last row'; END $f$ LANGUAGE plpgsql`);
      await ctx.pg.query(`CREATE TRIGGER uat_fail_row BEFORE INSERT ON "stay_entries" FOR EACH ROW WHEN (NEW."decisionNumber" = '${prefix}300/QĐ-TĐC') EXECUTE FUNCTION uat_fail_row()`);
      try {
        const r = await confirm(ctx, 'tt1', pv.data.previewId);
        s.check('the confirm answers an error with words', r.status >= 400 && String(r.body?.error?.message ?? r.body?.message ?? '').length > 0, said(r));
      } finally {
        await ctx.pg.query(`DROP TRIGGER IF EXISTS uat_fail_row ON "stay_entries"`);
        await ctx.pg.query(`DROP FUNCTION IF EXISTS uat_fail_row()`);
      }
      s.check('the number of entries did not move: none of the first 299 rows was written', (await total(ctx)) === n0 && (await numbered(ctx, prefix)) === 0, [n0, await total(ctx)]);
      s.check('the import history holds no run of this file', (await batches(ctx, name)) === 0);
      const again = await preview(ctx, 'tt1', file, name);
      const done = await confirm(ctx, 'tt1', again.data?.previewId);
      s.check('with the fault off the file is previewed again and all 300 rows are written', ok2xx(done) && (await numbered(ctx, prefix)) === 300, [said(done), await numbered(ctx, prefix)]);
    },
  };

  SC['SDC-06-13'] = {
    runs: ['idempotency'],
    partial: 'the double click on "Xác nhận nhập" is sent as two requests at once',
    run: async (s, ctx) => {
      s.adapter('the double click of the screen was sent as two requests at once');
      const [a, b] = [`A${uniq()}-`, `B${uniq()}-`];
      const name = `m2-0613-${uniq()}`;
      const m1 = await preview(ctx, 'tt1', await workbook(a, 5), `${name}-1.xlsx`);
      const m2 = await preview(ctx, 'tt1', await workbook(b, 5), `${name}-2.xlsx`);
      s.check('tt1 gets the two preview codes', !!m1.data?.previewId && !!m2.data?.previewId, [said(m1), said(m2)]);
      const n0 = await total(ctx);
      const twice = await Promise.all([confirm(ctx, 'tt1', m1.data.previewId), confirm(ctx, 'tt1', m1.data.previewId)]);
      s.check('two confirmations of M1 at once: exactly one succeeds, the other is refused (no server error)', twice.filter(ok2xx).length === 1 && twice.filter(refused).length === 1, twice.map((r) => said(r)));
      const third = await confirm(ctx, 'tt1', m1.data.previewId);
      says(s, 'M1 once more: the code has been used', third, /đã (được )?(dùng|xác nhận)/i);
      const other = await confirm(ctx, 'tt2', m2.data.previewId);
      s.check('tt2 with M2 is refused and no row of the second file is written', refused(other) && (await numbered(ctx, b)) === 0, said(other));
      s.check('the total rose by exactly 5 and the history holds exactly one run', (await total(ctx)) === n0 + 5 && (await batches(ctx, `${name}%`)) === 1, [await total(ctx), n0, await batches(ctx, `${name}%`)]);
    },
  };

  SC['SDC-06-19'] = {
    run: async (s, ctx) => {
      s.adapter('a second server started with the request limits on (every other case runs with THROTTLE_DISABLE, as the harnesses of this repository do)');
      const server = await J.server({ db: ctx.db, port: RATE_PORT, name: 'limits', env: { THROTTLE_DISABLE: undefined } });
      try {
        const tt1 = await server.token('tt1');
        const tt2 = await server.token('tt2');
        const file = await workbook(`L${uniq()}-`, 5);
        const send = (token) => upload(server.base, token, file, 'm2-0619.xlsx');
        const started = Date.now();
        const answers = [];
        for (let i = 0; i < 11; i += 1) answers.push(await send(tt1));
        s.check('calls 1 to 10 are handled (within 60 seconds)', answers.slice(0, 10).every(ok2xx) && Date.now() - started < 60_000, answers.slice(0, 10).map((r) => r.status));
        says(s, 'call 11 is refused with the invitation to try later', answers[10], /chờ.*thử lại|thử lại sau/i);
        const other = await send(tt2);
        s.check('tt2 is not affected while tt1 is blocked', ok2xx(other), said(other));
        await L.sleep(61_000);
        const later = await send(tt1);
        s.check('after more than a minute tt1 is served again', ok2xx(later), said(later));
      } finally {
        server.stop();
      }
    },
  };

  SC['SDC-06-20'] = {
    runs: ['idempotency'],
    run: async (s, ctx) => {
      s.adapter('"restart of the server": M6 is previewed on a server process that is then stopped, and confirmed on a process started afterwards');
      const [a, b] = [`R${uniq()}-`, `S${uniq()}-`];
      const name = `m2-0620-${uniq()}`;
      const n0 = await total(ctx);
      const first = await J.server({ db: ctx.db, port: RESTART_PORT, name: 'restart-1' });
      let m5;
      let m6;
      try {
        const token = await first.token('tt1');
        m5 = await upload(first.base, token, await workbook(a, 5), `${name}-5.xlsx`);
        m6 = await upload(first.base, token, await workbook(b, 5), `${name}-6.xlsx`);
      } finally {
        first.stop();
      }
      s.check('tt1 gets M5 and M6', !!m5.data?.previewId && !!m6.data?.previewId, [said(m5), said(m6)]);
      const both = await Promise.all([confirm(ctx, 'tt1', m5.data.previewId), confirm(ctx, 'tt1', m5.data.previewId)]);
      const won = both.find(ok2xx);
      s.check('M5 sent twice at once: exactly one succeeds with "added 5, updated 0, skipped 0"', both.filter(ok2xx).length === 1 && Number(data(won).added) === 5 && Number(data(won).updated) === 0 && Number(data(won).skipped) === 0, both.map((r) => said(r)));
      s.check('the other is refused because the preview is used, not with a server error', both.filter(refused).length === 1, both.map((r) => r.status));
      s.check('5 entries more, one per decision number of the file, one run in the history', (await total(ctx)) === n0 + 5 && (await numbered(ctx, a)) === 5 && (await batches(ctx, `${name}%`)) === 1, [await total(ctx), n0]);
      const second = await J.server({ db: ctx.db, port: RESTART_PORT, name: 'restart-2' });
      try {
        const done = await second.call('tt1', 'POST', '/stay-register/import/confirm', { previewId: m6.data.previewId, choices: [] });
        s.check('M6 is confirmed by the process started afterwards: 5 more entries', ok2xx(done) && (await numbered(ctx, b)) === 5, said(done));
        const again = await second.call('tt1', 'POST', '/stay-register/import/confirm', { previewId: m6.data.previewId, choices: [] });
        says(s, 'M6 sent again is refused: used', again, /đã (được )?(dùng|xác nhận)/i);
      } finally {
        second.stop();
      }
      s.check('after the whole scenario: 10 entries more and two runs in the history', (await total(ctx)) === n0 + 10 && (await batches(ctx, `${name}%`)) === 2, [await total(ctx), n0, await batches(ctx, `${name}%`)]);
    },
  };

  // ── V-07 and V-16: workbooks typed on the case sheet of the template ─────────────────────────────────────────────
  /** A workbook of the sheet "Vụ án TĐC" of the product's own template with `rows` (column key -> cell text). */
  async function caseSheet(ctx, rows) {
    const { layout } = X.loadProduct();
    const sheet = layout.STAY_IMPORT_SHEETS.find((x) => x.register === 'SUSPENSION' && x.recordKind === 'CASE');
    const res = await fetch(`${ctx.base}/stay-register/import/template`, { headers: { Authorization: `Bearer ${ctx.tk.tt1}` } });
    if (!res.ok) throw new Error(`template: HTTP ${res.status}`);
    const ExcelJS = L.fromBackend('exceljs');
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(Buffer.from(await res.arrayBuffer()));
    const ws = book.getWorksheet(sheet.name);
    const column = Object.fromEntries(layout.columnsOf(sheet).map((c) => [c.key, c.index]));
    rows.forEach((row, i) => {
      for (const [key, value] of Object.entries(row)) {
        if (!column[key]) throw new Error(`the sheet has no column ${key}`);
        ws.getCell(layout.FIRST_DATA_ROW + i, column[key]).value = value;
      }
    });
    return Buffer.from(await book.xlsx.writeBuffer());
  }
  const caseRowBase = (number) => ({ crimeArticle: '173', content: `Vụ án của tệp ${number}`, prosecutionDecisionNumber: `KT-${number}`, prosecutionDecisionDate: '05/01/2026', decisionNumber: number, decisionDate: '10/02/2026', custodyTeam: L.TEAMS.t1.name });
  const accusedOf = (ctx, number) =>
    ctx.q.many(`SELECT a."fullName", a."prosecutionDecisionNumber" AS n, to_char(a."prosecutionDecisionDate", 'YYYY-MM-DD') AS d, e."id" AS "entryId" FROM "stay_entry_accused" a JOIN "stay_entries" e ON e."id" = a."entryId" WHERE e."decisionNumber" = $1 ORDER BY a."fullName"`, [number]);

  async function splitCell(s, ctx) {
    s.adapter('the preview was read from its answer and the accused from the database after the confirm; the cell is typed on the case sheet of the template');
    const number = `V07-${uniq()}/QĐ`;
    const file = await caseSheet(ctx, [{ ...caseRowBase(number), accusedName: 'Trần Văn Bảy', accusedProsecutionDecision: '47\n11/01/2000' }]);
    const pv = await preview(ctx, 'tt1', file, 'm2-v07.xlsx');
    s.check('the preview reads the row without an error', ok2xx(pv) && pv.data?.canConfirm === true, [said(pv), JSON.stringify(pv.data?.rows ?? []).slice(0, 300)]);
    const done = await confirm(ctx, 'tt1', pv.data?.previewId);
    s.check('the confirm writes it', ok2xx(done), said(done));
    const [accused] = await accusedOf(ctx, number);
    s.check('the cell "47 ↵ 11/01/2000" became number 47 and day 11/01/2000', accused?.n === '47' && accused?.d === '2000-01-11', accused);
  }
  async function threeAccused(s, ctx) {
    s.adapter('the entry and its accused were read from the database');
    const number = `V16-${uniq()}/QĐ`;
    const names = ['Lê Văn Một', 'Lê Văn Hai', 'Lê Văn Ba'];
    const file = await caseSheet(ctx, names.map((name, i) => ({ ...caseRowBase(number), accusedName: name, accusedBirthYear: 1980 + i })));
    const pv = await preview(ctx, 'tt1', file, 'm2-v16.xlsx');
    s.check('three rows of the same case are not reported as duplicates', ok2xx(pv) && pv.data?.canConfirm === true && Number(pv.data?.totals?.duplicates ?? 0) === 0, [said(pv), pv.data?.totals]);
    const done = await confirm(ctx, 'tt1', pv.data?.previewId);
    s.check('the confirm writes them', ok2xx(done), said(done));
    const rows = await accusedOf(ctx, number);
    s.check('one entry with the 3 accused', rows.length === 3 && new Set(rows.map((r) => r.entryId)).size === 1 && (await ctx.q.count(`SELECT count(*) n FROM "stay_entries" WHERE "decisionNumber" = $1`, [number])) === 1, rows);
  }

  Object.assign(C.examplesMore, { 'V-06': threeMonthsLeft, 'V-07': splitCell, 'V-16': threeAccused });
  C.moreShared = { preview, confirm, workbook, total, data, clockServer };
};
