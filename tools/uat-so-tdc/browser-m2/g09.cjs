/**
 * Group 09 — what the load of the old records makes, seen on screen (uat/approved/09-nap-du-lieu-cu). The load is the
 * command of the product; the records it loads are made for the scenario (same attributes as the named ones).
 */
const B = require('./lane-b3-lib.cjs');
const J = require('../m2-jobs.cjs');

const has = async (page, testId) => (await page.getByTestId(testId).count()) > 0;

/** Runs the register load as the administrator does: the run that only counts, then the run that writes. */
async function loadRegister(ctx) {
  const args = ['--that', '--nguoi-thuc-hien', ctx.ui.L.username('qt')];
  const dry = await J.napSo(ctx.db, args);
  const n = /--xac-nhan (\d+)/.exec(dry.out)?.[1];
  if (!n) return { code: dry.code, out: dry.out, wrote: 0 };
  const real = await J.napSo(ctx.db, [...args, '--xac-nhan', n]);
  return { code: real.code, out: real.out, wrote: Number(n) };
}

const entryOfRecord = (ctx, column, id) =>
  ctx.q.one(`SELECT "id","code","source"::text AS source,"previousStatus"::text AS previous,"assignedTeamId" FROM "stay_entries" WHERE "${column}" = $1`, [id]);

const record = async (ctx, code, o) => ({ code, id: await ctx.ui.fixture(ctx, (S) => S.incident(ctx.pg, code, o)) });

async function restoreWords(ctx, page) {
  await page.getByTestId('stay-restore').click();
  await page.getByTestId('restore-dialog').waitFor();
  await page.settle(800);
  const words = await ctx.ui.textOf(page.getByTestId('restore-dialog'));
  await page.getByTestId('btn-restore-cancel').click().catch(async () => page.getByTestId('btn-restore-x').click());
  return words;
}

// ── helpers of the whole-load scenarios (09-02, 09-04, 09-07, 09-08) ──────────────────────────────────────────────
const NOW_LISTED = '2026-12-01 00:00:00';
const count = (ctx, sql, p) => ctx.q.count(sql, p);
const entryCount = (ctx) => count(ctx, `SELECT count(*) n FROM "stay_entries"`);
const entryIds = async (ctx) => (await ctx.q.many(`SELECT "id" FROM "stay_entries"`)).map((r) => r.id);
const loadArgs = (ctx) => ['--that', '--nguoi-thuc-hien', ctx.ui.L.username('qt')];
const dryTotal = (out) => (/Không có hồ sơ nào cần nạp/.test(out) ? 0 : Number(/Bản ghi sẽ tạo: (\d+)/.exec(out)?.[1] ?? NaN));
const batchOf = (out) => /\(lượt ([^)]+)\)/.exec(out)?.[1] ?? null;

/** A suspended case of its own, with the decision written on it (the sample writer only takes its status). */
async function suspendedCase(ctx, code, { number, day } = {}) {
  const id = await ctx.ui.fixture(ctx, (S) => S.legalCase(ctx.pg, code, { severity: 'NGHIEM_TRONG', occurredOn: '2020-05-05' }));
  await ctx.pg.query(`UPDATE "cases" SET "ngayDeXuat" = $2, "soQuyetDinhTamDinhChi" = $3, "ngayTamDinhChi" = $4 WHERE "id" = $1`, [id, NOW_LISTED, number ?? null, day ? `${day} 00:00:00` : null]);
  return { id, code };
}
async function listedIncident(ctx, code, o) {
  const made = await record(ctx, code, o);
  await ctx.pg.query(`UPDATE "incidents" SET "ngayDeXuat" = $2 WHERE "id" = $1`, [made.id, NOW_LISTED]);
  return made;
}

/** The lines of the "Tạm đình chỉ" card of a record list, with the lines around them (the number of the card). */
async function suspendedCard(ctx, page, path) {
  await page.goto(`${ctx.ui.WEB}${path}`);
  await page.locator('[data-testid="list-page-shell"]').first().waitFor({ timeout: 90000 });
  await page.settle(2000);
  const lines = (await page.locator('body').innerText()).split('\n').map((l) => l.trim()).filter(Boolean);
  return lines.flatMap((l, i) => (/^tạm đình chỉ(?!\p{L})/iu.test(l) ? [[lines[i - 1], l, lines[i + 1]].join(' | ')] : []));
}

/** What the entry on screen holds, over all its tabs: its words and the values of its boxes. */
async function entryWords(ctx, page, id) {
  await ctx.ui.goEntry(page, id);
  const read = () =>
    page.evaluate(() => {
      const form = document.querySelector('[data-testid="stay-form"]');
      // A day box holds "yyyy-mm-dd"; a person reads it "dd/mm/yyyy".
      const shown = (i) => (i.type === 'date' && i.value ? i.value.split('-').reverse().join('/') : i.value);
      return `${form?.innerText ?? ''} ${[...(form?.querySelectorAll('input, textarea') ?? [])].map(shown).join(' | ')}`;
    });
  const seen = [await read()];
  for (const testId of await page.locator('button[data-testid^="tab-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))) {
    await page.getByTestId(testId).first().click();
    await page.settle(300);
    seen.push(await read());
  }
  return seen.join(' ').replace(/\s+/g, ' ');
}

/** The cells of a record form by field name, looked for on every tab; null = no such cell on any tab. */
async function formCells(page, names) {
  const out = Object.fromEntries(names.map((n) => [n, null]));
  const read = async () => {
    for (const name of names) {
      const cell = page.locator(`[data-testid="field-${name}"]`).first();
      if (out[name] === null && (await cell.count())) {
        out[name] = await cell.evaluate((el) => {
          const input = el.matches('input, textarea') ? el : el.querySelector('input, textarea');
          return input ? input.value : String(el.textContent ?? '').trim();
        });
      }
    }
  };
  await read();
  for (const testId of await page.locator('button[data-testid^="tab-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))) {
    await page.getByTestId(testId).first().click();
    await page.settle(300);
    await read();
  }
  return out;
}

async function recordForm(ctx, page, kind, id) {
  await page.goto(`${ctx.ui.WEB}/${kind === 'incident' ? 'vu-viec' : 'cases'}/${id}/edit`);
  await page.settle(1500);
  if (kind === 'incident') await ctx.ui.shows(page.getByTestId('incident-form-page'), 90000);
  else await page.locator('button[data-testid^="tab-"]').first().waitFor({ timeout: 90000 }).catch(() => {});
  await page.settle();
}

/** Whether the form of a record leads to the entry `entry` ({ id, code }). */
async function bandTo(ctx, page, kind, id, entry) {
  await page.goto(`${ctx.ui.WEB}/${kind === 'incident' ? 'vu-viec' : 'cases'}/${id}`);
  const band = page.getByTestId(kind === 'incident' ? 'register-link-banner' : `case-register-link-${entry.id}`);
  const shown = await band.waitFor({ timeout: 45000 }).then(() => true, () => false);
  return shown && (kind === 'case' || (await ctx.ui.textOf(band)).includes(entry.code));
}

const SCENARIOS = {
  'SDC-09-02': {
    last: true,
    run: async (s, ctx) => {
      const { ui } = ctx;
      s.adapter('the load is the command of the product run from source; "V + A + D equals the numbers of the dry run" on a clean database is checked by the command half');
      s.adapter('the register has no filter by source record: the entry of each record is found in the database and reached through the band of the record');
      const tag = ui.uniq();
      const incidents = [];
      for (let i = 1; i <= 20; i += 1) {
        const lacking = i > 16;
        incidents.push(await listedIncident(ctx, `VV-N2-${tag}-${i}`, { status: 'TAM_DINH_CHI', severity: 'NGHIEM_TRONG', occurredOn: '2020-05-05', ...(!lacking && { decisionNumber: `N2-${i}-${tag}/QĐ`, decisionDate: '2025-03-03' }) }));
      }
      const cases = [];
      for (let i = 1; i <= 10; i += 1) cases.push(await suspendedCase(ctx, `VA-N2-${tag}-${i}`, { number: `A2-${i}-${tag}/QĐ`, day: '2025-04-04' }));
      const page = await ctx.page('qt');
      const statuses = () => ctx.q.one(`SELECT (SELECT md5(string_agg("id" || ':' || "status"::text, ',' ORDER BY "id")) FROM "incidents") AS i, (SELECT md5(string_agg("id" || ':' || "status"::text, ',' ORDER BY "id")) FROM "cases") AS c`);
      const before = { statuses: await statuses(), incidents: await suspendedCard(ctx, page, '/vu-viec'), cases: await suspendedCard(ctx, page, '/cases') };

      const run = await loadRegister(ctx);
      if (!s.check('step 1: the real run writes entries and prints its batch', run.code === 0 && run.wrote >= 30 && !!batchOf(run.out), [run.code, run.wrote, run.out.slice(-600)])) return;
      s.note(`the run wrote ${run.wrote} entries (batch ${batchOf(run.out)})`);

      for (const [kind, query] of [['INCIDENT', '?stdc_nguon=LEGACY'], ['CASE', '?stdc_loai=CASE&stdc_nguon=LEGACY']]) {
        await ui.goList(page, 'tdc', query);
        const held = await count(ctx, `SELECT count(*) n FROM "stay_entries" WHERE "register"::text = 'SUSPENSION' AND "recordKind"::text = $1 AND "source"::text = 'LEGACY' AND "status"::text = 'ACTIVE'`, [kind]);
        const shown = await ui.total(page);
        s.check(`step 2: with "Nguồn = Dữ liệu cũ" the ${kind} tab counts the ${held} loaded entries`, shown === held && held > 0, { shown, held });
      }

      const wrong = await ctx.q.one(`WITH rec AS (
          SELECT "id" FROM "incidents" WHERE "status"::text = 'TAM_DINH_CHI' AND "deletedAt" IS NULL
          UNION ALL SELECT "id" FROM "cases" WHERE "status"::text = 'TAM_DINH_CHI' AND "deletedAt" IS NULL)
        SELECT count(*) FILTER (WHERE n <> 1)::int AS "notOne", count(*)::int AS records FROM (
          SELECT rec."id", count(e."id") AS n FROM rec LEFT JOIN "stay_entries" e ON e."register"::text = 'SUSPENSION' AND e."status"::text = 'ACTIVE' AND coalesce(e."incidentId", e."caseId") = rec."id" GROUP BY rec."id") x`);
      s.check(`step 3: each of the ${wrong.records} suspended records has exactly one entry in force`, wrong.notOne === 0, wrong);

      const linked = async (column, r) => ({ ...r, entry: await entryOfRecord(ctx, column, r.id) });
      const pairs = [...(await Promise.all(incidents.map((r) => linked('incidentId', r)))).map((r) => ({ ...r, kind: 'incident' })), ...(await Promise.all(cases.map((r) => linked('caseId', r)))).map((r) => ({ ...r, kind: 'case' }))];
      const without = [];
      for (const r of pairs) if (!r.entry || !(await bandTo(ctx, page, r.kind, r.id, r.entry))) without.push(r.code);
      s.check('step 3: the form of each of 20 Vụ việc and 10 Vụ án has the band to its entry', pairs.length === 30 && without.length === 0, without);

      const officer = B.fullName(ctx, 'cb1');
      const unit = B.t1(ctx);
      const year = (r) => r.entry.code.split('-')[1];
      for (const [r, number, day, wantYear] of [
        [pairs[0], `N2-1-${tag}/QĐ`, '03/03/2025', '2025'],
        [pairs[1], `N2-2-${tag}/QĐ`, '03/03/2025', '2025'],
        [pairs[16], null, null, '2026'],
        [pairs[20], `A2-1-${tag}/QĐ`, '04/04/2025', '2025'],
        [pairs[21], `A2-2-${tag}/QĐ`, '04/04/2025', '2025'],
      ]) {
        const words = await entryWords(ctx, page, r.entry.id);
        const missing = [r.entry.code, unit, officer, ...(number ? [number, day] : [])].filter((p) => !words.includes(p));
        s.check(`step 4: the entry of ${r.code} shows its code, unit, officer${number ? ', decision number and day' : ''} as on the record`, missing.length === 0, { missing, words: words.slice(0, 500) });
        s.check(`step 4: the code of ${r.code} takes the year ${wantYear} ${number ? 'of the decision day' : 'of the creation of the entry'}`, year(r) === wantYear, r.entry.code);
      }

      await ui.goList(page, 'tdc', '?stdc_thieu_qd=true');
      const lack = await ui.table(page);
      const held = await count(ctx, `SELECT count(*) n FROM "stay_entries" WHERE "register"::text = 'SUSPENSION' AND "recordKind"::text = 'INCIDENT' AND "status"::text = 'ACTIVE' AND "missingDecision"`);
      const column = lack.headers.find((h) => /^QĐ TĐC/.test(h));
      s.check(`step 5: "Thiếu QĐ" lists the ${held} Vụ việc entries without a decision, the four of this run among them`, (await ui.total(page)) === held && held >= 4, [await ui.total(page), held]);
      const bare = [];
      for (const r of pairs.slice(16, 20)) {
        await ui.goList(page, 'tdc', `?stdc_thieu_qd=true&stdc_tk=${encodeURIComponent(`*~${r.entry.code}`)}`);
        const row = (await ui.table(page)).rows.find((x) => x.id === r.entry.id);
        bare.push(row ? row.cells[column] : 'absent');
      }
      s.check('step 5: their QĐ cell is empty', !!column && bare.every((c) => /^(—|-)?$/.test(c)), { column, bare });

      const after = { statuses: await statuses(), incidents: await suspendedCard(ctx, page, '/vu-viec'), cases: await suspendedCard(ctx, page, '/cases') };
      s.check('no record changed status', JSON.stringify(after.statuses) === JSON.stringify(before.statuses), [before.statuses, after.statuses]);
      for (const kind of ['incidents', 'cases']) {
        s.check(`the "Tạm đình chỉ" card of the ${kind} list shows the same number as before the load`, before[kind].some((l) => /\d/.test(l)) && JSON.stringify(after[kind]) === JSON.stringify(before[kind]), [before[kind], after[kind]]);
      }
    },
  },

  'SDC-09-04': {
    last: true,
    run: async (s, ctx) => {
      const { ui } = ctx;
      s.adapter('the load and its undo are the commands of the product run from source; the two hand entries and the suspension of the third record are sent through the API, as the dialogs send them');
      const tag = ui.uniq();
      const mine = [];
      for (let i = 1; i <= 2; i += 1) mine.push(await listedIncident(ctx, `VV-N4-${tag}-${i}`, { status: 'TAM_DINH_CHI', severity: 'NGHIEM_TRONG', occurredOn: '2020-05-05', decisionNumber: `N4-${i}-${tag}/QĐ`, decisionDate: '2025-03-03' }));
      const had = new Set(await entryIds(ctx));
      const run = await loadRegister(ctx);
      const batch = batchOf(run.out);
      const loaded = (await entryIds(ctx)).filter((id) => !had.has(id));
      if (!s.check('precondition: a load with its batch id', run.code === 0 && !!batch && loaded.length === run.wrote && loaded.length >= 2, [run.code, run.wrote, loaded.length, run.out.slice(-600)])) return;

      const crimeId = (await ctx.q.one(`SELECT "id" FROM "crimes" WHERE "articleNo" = 173 LIMIT 1`)).id;
      for (const n of [1, 2]) {
        const r = await ctx.call('tt1', 'POST', '/stay-register/entries', { register: 'SUSPENSION', recordKind: 'INCIDENT', requestKey: `b3-0904-${tag}-${n}`, crimeId, severity: 'NGHIEM_TRONG', occurredOn: '2020-10-10', content: `Bản ghi nhập tay sau khi nạp ${tag}`, decisionNumber: `H4-${n}-${tag}/QĐ`, decisionDate: '2026-12-01', assignedTeamId: ui.L.TEAMS.t1.id });
        s.check(`precondition: tt1 adds hand entry ${n}`, r.status < 300, [r.status, JSON.stringify(r.body).slice(0, 300)]);
      }
      const third = await listedIncident(ctx, `VV-N4-${tag}-3`, { severity: 'NGHIEM_TRONG', occurredOn: '2020-05-05' });
      const sent = await ctx.call('cb1', 'PATCH', `/incidents/${third.id}/status`, { status: 'TAM_DINH_CHI', decisionNumber: `H4-3-${tag}/QĐ-TĐC`, decisionDate: '2026-12-10', lyDoTamDinhChiVuViec: ['CHUA_CO_KET_QUA_GIAM_DINH'], legalBasisClause: 'điểm a khoản 1 Điều 148 BLTTHS', legalBasisContent: 'chưa xác định được đối tượng' });
      s.check('precondition: cb1 suspends one more incident', sent.status < 300, [sent.status, JSON.stringify(sent.body).slice(0, 300)]);
      const outside = async () => (await ctx.q.many(`SELECT "code" FROM "stay_entries" WHERE "decisionNumber" LIKE $1 ORDER BY "code"`, [`H4-%-${tag}/%`])).map((r) => r.code);
      const kept = await outside();
      if (!s.check('precondition: three entries outside the batch, their codes noted', kept.length === 3, kept)) return;
      const cells = () => ctx.q.many(`SELECT "code", "status"::text AS status, "soQuyetDinhTamDinhChiVV" AS number, "ngayTamDinhChiVV" AS day, "soLanTamDinhChiVV" AS times FROM "incidents" WHERE "id" = ANY($1) ORDER BY "code"`, [mine.map((m) => m.id)]);
      const cellsBefore = JSON.stringify(await cells());

      const n0 = await entryCount(ctx);
      const unknown = await J.napSo(ctx.db, ['--hoan-tac', 'LUOT-KHONG-CO', ...loadArgs(ctx), '--xac-nhan', '1']);
      s.check('step 1: an unknown batch id is said not to be found and nothing is deleted', unknown.code !== 0 && /DỪNG/.test(unknown.out) && (await entryCount(ctx)) === n0, unknown.out.slice(-400));
      const undo = await J.napSo(ctx.db, ['--hoan-tac', batch, ...loadArgs(ctx), '--xac-nhan', String(run.wrote)]);
      s.check(`step 2: the undo says it deleted the ${run.wrote} entries of the batch`, undo.code === 0 && new RegExp(`Đã xoá ${run.wrote} bản ghi`).test(undo.out), undo.out.slice(-600));
      s.check('step 2: no entry of the batch is left', (await count(ctx, `SELECT count(*) n FROM "stay_entries" WHERE "id" = ANY($1)`, [loaded])) === 0);

      const page = await ctx.page('qt');
      for (const code of kept) {
        await ui.goList(page, 'tdc', `?stdc_tk=${encodeURIComponent(`*~${code}`)}`);
        s.check(`step 3: the entry ${code} outside the batch is still listed`, (await ui.textOf(page.getByTestId('stay-list-table'))).includes(code), await ui.total(page));
      }
      for (const m of mine) {
        await ui.goList(page, 'tdc', `?stdc_nguon=LEGACY&stdc_tk=${encodeURIComponent(`*~${m.code}`)}`);
        s.check(`step 3: nothing of ${m.code} is left under "Dữ liệu cũ"`, (await ui.total(page)) === 0, await ui.total(page));
      }
      await page.goto(`${ui.WEB}/vu-viec/${mine[0].id}`);
      await ui.shows(page.getByTestId('incident-form-page'), 90000);
      await page.settle(2500);
      s.check('step 4: the Vụ việc of the batch has no band to the register any more', (await page.getByTestId('register-link-banner').count()) === 0);
      s.check('step 4: it is still "Tạm đình chỉ" with the same cells', JSON.stringify(await cells()) === cellsBefore && (await cells())[0].status === 'TAM_DINH_CHI', [cellsBefore, await cells()]);
      const dry = await J.napSo(ctx.db, []);
      s.check(`step 5: the dry run says ${run.wrote} entries again`, dryTotal(dry.out) === run.wrote, [dryTotal(dry.out), dry.out.slice(0, 400)]);
    },
  },

  'SDC-09-07': {
    last: true,
    run: async (s, ctx) => {
      const { ui } = ctx;
      s.adapter('the load is the command of the product run from source; the two record forms have no cell for the review day and for the number of suspensions, which are read in the database');
      const tag = ui.uniq();
      const P = await listedIncident(ctx, `VV-P-${tag}`, { status: 'TAM_DINH_CHI', times: 3, severity: 'NGHIEM_TRONG', occurredOn: '2020-05-05', decisionNumber: `907-${tag}/QĐ`, decisionDate: '2026-03-03', limitationEndsOn: '2030-01-01' });
      await ctx.pg.query(`UPDATE "incidents" SET "ngayRaSoatVV" = '2026-10-05 00:00:00' WHERE "id" = $1`, [P.id]);
      const Q = await suspendedCase(ctx, `VA-Q-${tag}`);
      await ctx.pg.query(`UPDATE "cases" SET "soLanTamDinhChi" = 0 WHERE "id" = $1`, [Q.id]);
      const stored = async () => [
        await ctx.q.one(`SELECT to_char("ngayHetThoiHieuVV", 'YYYY-MM-DD') AS "limit", to_char("ngayRaSoatVV", 'YYYY-MM-DD') AS review, "soLanTamDinhChiVV" AS times FROM "incidents" WHERE "id" = $1`, [P.id]),
        await ctx.q.one(`SELECT to_char("ngayHetThoiHieu", 'YYYY-MM-DD') AS "limit", to_char("ngayRaSoat", 'YYYY-MM-DD') AS review, "soLanTamDinhChi" AS times FROM "cases" WHERE "id" = $1`, [Q.id]),
      ];
      const before = await stored();

      const run = await loadRegister(ctx);
      const entries = [await entryOfRecord(ctx, 'incidentId', P.id), await entryOfRecord(ctx, 'caseId', Q.id)];
      if (!s.check('step 1: the load made the entries of P and Q', run.code === 0 && entries.every(Boolean), [run.code, run.out.slice(-600)])) return;
      const [p, q] = await stored();
      s.check('on P the limitation 01/01/2030, the review 05/10/2026 and 3 suspensions are as before', p.limit === '2030-01-01' && p.review === '2026-10-05' && Number(p.times) === 3, [before[0], p]);
      s.check('on Q the three cells are still empty', q.limit === null && q.review === null && Number(q.times) === 0, [before[1], q]);

      const page = await ctx.page('qt');
      await recordForm(ctx, page, 'incident', P.id);
      const ofP = await formCells(page, ['ngayHetThoiHieuVV']);
      s.check('step 2: the form of P shows the limitation 01/01/2030', /01\/01\/2030|2030-01-01/.test(ofP.ngayHetThoiHieuVV ?? ''), ofP);
      await recordForm(ctx, page, 'case', Q.id);
      const ofQ = await formCells(page, ['ngayHetThoiHieu']);
      s.check('step 2: the form of Q has its limitation cell empty', ofQ.ngayHetThoiHieu !== null && !/\d/.test(ofQ.ngayHetThoiHieu), ofQ);
      for (const [entry, times, name] of [[entries[0], 3, 'P'], [entries[1], 1, 'Q']]) {
        await ui.goEntry(page, entry.id);
        const head = await ui.textOf(page.getByTestId('stay-record-history'));
        s.check(`step 3: the entry of ${name} says "Lần thứ ${times}"`, new RegExp(`Lần\\D{0,12}\\b${times}\\b`).test(head), head);
      }
    },
  },

  'SDC-09-08': {
    last: true,
    run: async (s, ctx) => {
      const { ui } = ctx;
      s.adapter('the legacy migration command needs the old system: its write of the two statuses is made directly (BR-28: it writes the status as it is)');
      s.adapter('the register has no filter by source record: the entries are searched by the code of the record that their content carries');
      const tag = ui.uniq();
      const B1 = await listedIncident(ctx, `VV-N8B-${tag}`, { status: 'TAM_DINH_CHI', severity: 'NGHIEM_TRONG', occurredOn: '2020-05-05', decisionNumber: `N8-${tag}/QĐ`, decisionDate: '2025-03-03' });
      const first = await loadRegister(ctx);
      const entryB = await entryOfRecord(ctx, 'incidentId', B1.id);
      if (!s.check('precondition: every suspended record has its entry, B among them', first.code === 0 && !!entryB, [first.code, first.out.slice(-600)])) return;
      const A = await listedIncident(ctx, `VV-N8A-${tag}`, { severity: 'NGHIEM_TRONG', occurredOn: '2020-05-05' });
      const n0 = await entryCount(ctx);
      await ctx.pg.query(`UPDATE "incidents" SET "status" = 'TAM_DINH_CHI' WHERE "id" = $1`, [A.id]);
      await ctx.pg.query(`UPDATE "incidents" SET "status" = 'DA_GIAI_QUYET' WHERE "id" = $1`, [B1.id]);

      const page = await ctx.page('qt');
      const statuses = ['ACTIVE', 'RESTORED', 'EXPIRED', 'MOVED_TO_DISCONTINUATION', 'MERGED', 'RECONCILED'].map((x) => `stdc_status=${x}`).join('&');
      const rowsOf = async (code) => {
        await ui.goList(page, 'tdc', `?${statuses}&stdc_tk=${encodeURIComponent(`*~${code}`)}`);
        return (await ui.table(page)).rows;
      };
      const [a0, b0] = [await rowsOf(A.code), await rowsOf(B1.code)];
      s.check('step 2: right after the migration A has no entry and the entry of B is still "Đang hiệu lực"', a0.length === 0 && b0.length === 1 && Object.values(b0[0].cells).some((c) => /Đang hiệu lực/.test(c)), { a: a0.length, b: b0.map((r) => r.cells) });

      const dry = await J.napSo(ctx.db, []);
      s.check('step 3: the dry run says 1 entry and writes nothing', dryTotal(dry.out) === 1 && (await entryCount(ctx)) === n0, [dryTotal(dry.out), dry.out.slice(0, 500)]);
      const real = await loadRegister(ctx);
      s.check('step 3: the real run creates it', real.code === 0 && real.wrote === 1 && (await entryCount(ctx)) === n0 + 1, [real.code, real.wrote, real.out.slice(-600)]);

      const a = await rowsOf(A.code);
      const words = a.length === 1 ? await entryWords(ctx, page, a[0].id) : '';
      s.check('step 4: A has exactly one entry, "Đang hiệu lực", of source "Dữ liệu cũ"', a.length === 1 && /Đang hiệu lực/.test(words) && /Dữ liệu cũ/.test(words), words.slice(0, 500));
      await ui.goEntry(page, entryB.id);
      const flag = await ui.textOf(page.getByTestId('stay-diverges'));
      s.check('step 4: the entry of B carries the flag "Lệch với hồ sơ gốc"', /Lệch với hồ sơ gốc/.test(flag), flag);
      await recordForm(ctx, page, 'incident', B1.id);
      const form = await ui.textOf(page.getByTestId('incident-form-page'));
      s.check('step 4: the form of B says "Đã giải quyết"', /Đã giải quyết/.test(form), form.slice(0, 500));
      s.check('step 4: B stays "Đã giải quyết"', (await ctx.q.one(`SELECT "status"::text AS status FROM "incidents" WHERE "id" = $1`, [B1.id])).status === 'DA_GIAI_QUYET');

      const again = await J.napSo(ctx.db, []);
      s.check('step 5: the next run creates 0 and the total rose by exactly 1', again.code === 0 && dryTotal(again.out) === 0 && (await entryCount(ctx)) === n0 + 1, [dryTotal(again.out), n0, await entryCount(ctx)]);
      s.check('no record has two entries in force', (await count(ctx, `SELECT count(*) n FROM (SELECT coalesce("incidentId", "caseId"), "register" FROM "stay_entries" WHERE "status"::text = 'ACTIVE' AND coalesce("incidentId", "caseId") IS NOT NULL GROUP BY 1, 2 HAVING count(*) > 1) x`)) === 0);
    },
  },

  'SDC-09-05': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const tag = ui.uniq();
      const base = { status: 'TAM_DINH_CHI', decisionDate: '2026-03-03' };
      const old = await record(ctx, `VV-TDC-CU-${tag}`, { ...base, decisionNumber: `31-${tag}/QĐ-TĐC-CU`, history: 'DANG_XAC_MINH' });
      const bare = await record(ctx, `VV-TDC-CU-2-${tag}`, { ...base, decisionNumber: `32-${tag}/QĐ-TĐC-CU` });
      const caseCode = `VA-TDC-CU-${tag}`;
      const caseId = await ui.fixture(ctx, (S) => S.legalCase(ctx.pg, caseCode, {}));
      const run = await loadRegister(ctx);
      const entries = [await entryOfRecord(ctx, 'incidentId', old.id), await entryOfRecord(ctx, 'incidentId', bare.id), await entryOfRecord(ctx, 'caseId', caseId)];
      if (!s.check('precondition: the load made the three entries', entries.every(Boolean), [run.code, run.out.slice(-600)])) return;
      const [withHistory, without] = entries;
      const page = await ctx.page('cb1');
      await ui.goEntry(page, withHistory.id);
      const head = await ui.textOf(page.getByTestId('stay-record-history'));
      const form = await ui.textOf(page.getByTestId('stay-form'));
      const source = (await page.getByTestId('stay-field-source').count()) ? await ui.textOf(page.getByTestId('stay-field-source')) : form;
      s.check('the entry of VV-TDC-CU says its source "Dữ liệu cũ"', /Dữ liệu cũ/.test(source), source.slice(0, 500));
      s.check('and "Trạng thái trước: Đang xác minh"', /Trạng thái trước: Đang xác minh/.test(head), head);
      const first = await restoreWords(ctx, page);
      s.check('its restore box says "sẽ trở về trạng thái Đang xác minh"', /trở về trạng thái[^.]*Đang xác minh/i.test(first), first.slice(0, 500));
      await ui.goEntry(page, without.id);
      const bareHead = await ui.textOf(page.getByTestId('stay-record-history'));
      s.check('the entry of VV-TDC-CU-2 leaves "Trạng thái trước" empty', !/Trạng thái trước: (Đang xác minh|Đã phân công)/.test(bareHead), bareHead);
      await page.getByTestId('stay-restore').click();
      await page.getByTestId('restore-dialog').waitFor();
      await page.settle(800);
      const dialog = await ui.textOf(page.getByTestId('restore-dialog'));
      const trigger = page.getByTestId('restore-target-trigger');
      let offered = [];
      if (await trigger.count()) {
        await trigger.click();
        offered = (await page.locator('[data-testid^="restore-target-option-"]').allInnerTexts()).map(ui.clean);
        await page.keyboard.press('Escape');
      }
      s.check('its restore box asks to choose "Đang xác minh" or "Đã phân công"', offered.length === 2 && offered.includes('Đang xác minh') && offered.includes('Đã phân công'), { offered, dialog: dialog.slice(0, 400) });
      if (offered.length) {
        // Confirmed without the choice: the box must ask for it, and nothing is restored.
        await page.getByTestId('restore-decision-number').fill(`PH-${tag}`);
        await page.getByTestId('restore-decision-date').fill('2026-12-10');
        await page.getByTestId('restore-basis').fill('căn cứ phục hồi');
        if (await has(page, 'restore-result-trigger')) {
          await page.getByTestId('restore-result-trigger').click();
          await page.locator('[data-testid^="restore-result-option-"]').first().click();
        }
        await page.getByTestId('btn-restore-confirm').click();
        await page.settle(800);
        const still = await ctx.q.one(`SELECT "status"::text AS status FROM "stay_entries" WHERE "id" = $1`, [without.id]);
        s.check('and does not restore without it', still.status === 'ACTIVE', still);
      }
    },
  },

  'SDC-09-06': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const tag = ui.uniq();
      const records = [];
      for (let i = 1; i <= 3; i += 1) records.push(await record(ctx, `VV-KT-${tag}-${i}`, { status: 'TAM_DINH_CHI', team: null, officer: null, decisionNumber: `KT${i}-${tag}/QĐ`, decisionDate: '2026-03-03' }));
      const run = await loadRegister(ctx);
      const entries = [];
      for (const r of records) entries.push(await entryOfRecord(ctx, 'incidentId', r.id));
      if (!s.check('precondition: the load made the three entries, with no holding unit', entries.every((e) => e && !e.assignedTeamId), [run.code, entries, run.out.slice(-600)])) return;
      // "Exactly three": the other entries with no unit (R-KHONG-TO, old volume data) are held by T2 for this scenario.
      const others = (await ctx.q.many(`SELECT "id" FROM "stay_entries" WHERE "assignedTeamId" IS NULL AND NOT ("id" = ANY($1))`, [entries.map((e) => e.id)])).map((r) => r.id);
      await ctx.pg.query(`UPDATE "stay_entries" SET "assignedTeamId" = 'uat-t2' WHERE "id" = ANY($1)`, [others]);
      try {
        const filter = '?stdc_chua_co_don_vi=true';
        const ld = await ctx.page('ld');
        await ui.goList(ld, 'tdc', filter);
        const rows = (await ui.table(ld)).rows;
        const unitColumn = Object.keys(rows[0]?.cells ?? {}).find((h) => /Đơn vị/i.test(h));
        s.check('ld sees exactly the three entries under "Chưa có đơn vị lưu giữ"', rows.length === 3 && entries.every((e) => rows.some((r) => r.id === e.id)), rows.map((r) => r.id));
        s.check('their cell "Đơn vị lưu giữ" is empty', !!unitColumn && rows.every((r) => /^(—|-)?$/.test(r.cells[unitColumn])), { unitColumn, cells: rows.map((r) => r.cells[unitColumn]) });
        const tt1 = await ctx.page('tt1');
        await ui.goList(tt1, 'tdc', filter);
        const theirs = await ui.textOf(tt1.locator('[data-testid="stay-list-table"]'));
        s.check('tt1 sees none of them, and the list says there is no result for the filter', (await ui.total(tt1)) === 0 && /Không có kết quả phù hợp bộ lọc/i.test(theirs), theirs.slice(0, 300));
        for (const e of entries) {
          await ui.goList(tt1, 'tdc', `?stdc_tk=${encodeURIComponent(`*~${e.code}`)}`);
          s.check(`tt1 does not find ${e.code} by its code`, (await ui.total(tt1)) === 0);
        }
        const qt = await ctx.page('qt');
        await ui.goEntry(qt, entries[0].id);
        await qt.getByTestId('stay-edit').click();
        await qt.getByTestId('stay-save').waitFor();
        await qt.settle();
        await ui.pick(qt, 'stay-assignedTeamId', ui.L.TEAMS.t1.id);
        await qt.getByTestId('stay-save').click();
        await qt.settle(1500);
        const after = await entryOfRecord(ctx, 'incidentId', records[0].id);
        s.check('qt gives the first one to T1 and saves', after.assignedTeamId === ui.L.TEAMS.t1.id, await ui.textOf(qt.getByTestId('stay-errors')));
        await ui.goList(ld, 'tdc', filter);
        const left = (await ui.table(ld)).rows.map((r) => r.id);
        s.check('it leaves the filter, which shows two rows', left.length === 2 && !left.includes(entries[0].id), left);
        await ui.goList(tt1, 'tdc', `?stdc_tk=${encodeURIComponent(`*~${entries[0].code}`)}`);
        s.check('tt1 now sees that entry', (await ui.rowOf(tt1, entries[0].id).count()) === 1, await ui.total(tt1));
      } finally {
        await ctx.pg.query(`UPDATE "stay_entries" SET "assignedTeamId" = NULL WHERE "id" = ANY($1)`, [others]);
      }
    },
  },
};

module.exports = {
  SCENARIOS,
  PREPARE: B.ownNamesUnique,
  SEEDED_FAULT: {
    // The history line that says where VV-TDC-CU came from is read by the load of SDC-09-05: an entry written after the
    // load without it would leave "Trạng thái trước" empty. Here the fault is on the screen side: the loaded value is
    // removed from every loaded entry after the load, through a trigger.
    break: (ctx) =>
      ctx.pg.query(`CREATE OR REPLACE FUNCTION uat_drop_previous() RETURNS trigger AS $$ BEGIN NEW."previousStatus" := NULL; RETURN NEW; END $$ LANGUAGE plpgsql;
        CREATE TRIGGER uat_drop_previous BEFORE INSERT ON "stay_entries" FOR EACH ROW EXECUTE FUNCTION uat_drop_previous()`),
    restore: (ctx) => ctx.pg.query(`DROP TRIGGER IF EXISTS uat_drop_previous ON "stay_entries"; DROP FUNCTION IF EXISTS uat_drop_previous()`),
  },
};
