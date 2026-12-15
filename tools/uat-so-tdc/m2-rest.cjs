/**
 * The scenarios that need a second tool or a long chain: the register load command (SDC-07-02, 09-xx), the report
 * comparison (SDC-04-27), the direct door of a Vụ án (SDC-03-25), the refusals of a second suspension (SDC-03-08,
 * 03-22), the scope reads (SDC-08-06), the chain of the audit log (SDC-08-10) and the gate of the status writers on a
 * temporary copy of the sources (SDC-08-21). Loaded at the end of m2-handlers.cjs.
 *
 * EVERY EXPECTED VALUE below is copied from the scenario text or the SPEC.
 */
const fs = require('node:fs');
const path = require('node:path');
const L = require('./lib.cjs');
const M = require('./m2-lib.cjs');
const J = require('./m2-jobs.cjs');

const { ok2xx, said } = M;
const iso = (d) => new Date(d).toISOString();
const refused = (r) => r.status >= 400 && r.status < 500;
const data = (r) => r.body?.data ?? r.body ?? {};
const CLI_PORT = 3968;
const CLI_DB = 'pc02_uat_so_tdc_cli';

module.exports = (C, H) => {
  const SC = C.SCENARIOS;
  const { uniq, says, linked, manualEntry, dayOf, statusOf } = H;
  const stampOf = async (ctx, id) => iso((await ctx.q.entryById(id)).updatedAt);

  // ── SDC-03-25: out of Tạm đình chỉ through the direct door of a Vụ án ────────────────────────────────────────────
  SC['SDC-03-25'] = {
    partial: 'the register screens of steps 2-3',
    run: async (s, ctx) => {
      s.suspect('the body of the scenario holds no "căn cứ phục hồi", which BR-05 / AC-37 require for a restoration (only the old incident route may leave it empty, BR-31); the steps were run again with the basis added');
      s.adapter('VA-C is a fixture case of this runner, put into suspension first as SDC-03-24 leaves it; the registers were read by SQL');
      const caseId = await M.fixture(ctx.pg, (S) => S.legalCase(ctx.pg, `VA-C-0325-${uniq()}`, { status: 'DANG_DIEU_TRA', severity: 'NGHIEM_TRONG', occurredOn: '2020-05-05' }));
      const put = (body) => ctx.call('cb1', 'PUT', `/cases/${caseId}`, body);
      const status = async () => (await ctx.q.one(`SELECT "status"::text AS status FROM "cases" WHERE "id" = $1`, [caseId])).status;
      const entries = (register) => ctx.q.many(`SELECT "status"::text AS status FROM "stay_entries" WHERE "caseId" = $1 AND "register"::text = $2`, [caseId, register]);
      const first = await put({ status: 'TAM_DINH_CHI', ngayTamDinhChi: '2026-12-09', lyDoTamDinhChiVuAn: ['CHUA_CO_KET_QUA_GIAM_DINH'] });
      s.check('precondition: VA-C is suspended with one entry in force', ok2xx(first) && (await entries('SUSPENSION')).filter((e) => e.status === 'ACTIVE').length === 1, said(first));
      const asWritten = { status: 'DANG_DIEU_TRA', soQuyetDinhPhucHoi: '04/QĐ-PH', ngayPhucHoi: '2026-12-10' };
      const bare = await put(asWritten);
      s.check('the body as written (no basis) is refused and the answer names the basis (BR-05)', refused(bare) && /basis|canCu|căn cứ/i.test(JSON.stringify(bare.body?.error ?? bare.body)), String(bare.text).slice(0, 300));
      const back = await put({ ...asWritten, canCuPhucHoiVuAn: 'đã bắt được đối tượng' });
      s.check('with the basis the edit back to "Đang điều tra" succeeds', ok2xx(back), said(back));
      s.check('VA-C is "Đang điều tra"', (await status()) === 'DANG_DIEU_TRA', await status());
      const after = await entries('SUSPENSION');
      s.check('its register entry is "Đã phục hồi" and none of VA-C is in force', after.length === 1 && after[0].status === 'RESTORED', after);
      const end = await put({ status: 'DINH_CHI', ngayDinhChiVuAn: '2026-12-10', soQDDinhChiVuAn: '05/QĐ-ĐC' });
      s.check('the edit to "Đình chỉ" succeeds', ok2xx(end), said(end));
      const dc = await entries('DISCONTINUATION');
      s.check('the discontinuation register has exactly one entry in force of VA-C', dc.filter((e) => e.status === 'ACTIVE').length === 1 && dc.length === 1, dc);
    },
  };

  // ── SDC-03-08 / 03-22: a second suspension of a record that has an entry in force ────────────────────────────────
  SC['SDC-03-08'] = {
    partial: 'the missing "Tạm đình chỉ" button',
    run: async (s, ctx) => {
      s.adapter('step 2 is the command itself; the register was read by SQL');
      const entry = await ctx.q.entry('R-DO-1');
      const count = async () => Number((await ctx.q.incident('VV-DO-1')).soLanTamDinhChiVV);
      const entries = () => ctx.q.many(`SELECT "id", "status"::text AS status, "decisionNumber" FROM "stay_entries" e WHERE e."incidentId" = $1 AND e."register"::text = 'SUSPENSION' ORDER BY "createdAt"`, [entry.incidentId]);
      const before = { count: await count(), entries: JSON.stringify(await entries()) };
      const r = await ctx.call('cb1', 'PATCH', `/incidents/${entry.incidentId}/status`, C.suspendBody({ decisionNumber: '999/QĐ-TĐC', decisionDate: '2026-12-10' }));
      says(s, 'the direct suspension of VV-DO-1: it already has an entry in force', r, /đang hiệu lực|đang có hiệu lực|đã có bản ghi/i);
      s.check(`the refusal carries the code of R-DO-1 (${entry.code})`, String(r.text).includes(entry.code), String(r.text).slice(0, 300));
      s.check('the register still has R-DO-1 only in force, the same decision number', JSON.stringify(await entries()) === before.entries, await entries());
      s.check('the number of suspensions of the incident did not rise', (await count()) === before.count, [before.count, await count()]);
    },
  };
  SC['SDC-03-22'] = {
    partial: 'the actions offered on the case screen',
    run: async (s, ctx) => {
      s.adapter('the dialog was replaced by draft and submit over HTTP under the rule version of the release step');
      const entry = await ctx.q.entry('R-VA-2BC');
      const caseId = entry.caseId;
      await ctx.pg.query(`UPDATE "cases" SET "governanceRevision" = GREATEST("governanceRevision", 1) WHERE "id" = $1`, [caseId]);
      const pending = () => ctx.q.count(`SELECT count(*) n FROM "case_action_requests" WHERE "caseId" = $1 AND "status"::text = 'SUBMITTED'`, [caseId]);
      const n0 = await pending();
      await C.governance.governed(ctx, async () => {
        const out = await C.governance.act(ctx, caseId, 'SUSPEND_INITIAL', { number: '55/QĐ-TĐC', until: 'submitted' });
        const last = out.submit ?? out.draft;
        says(s, 'the suspension action of VA-2BC cannot be submitted: it has an entry in force', last, /đang hiệu lực|đang có hiệu lực|đã có bản ghi/i);
        s.check(`the refusal carries the code of R-VA-2BC (${entry.code})`, String(last.text).includes(entry.code), String(last.text).slice(0, 300));
        if (out.requestId) await ctx.pg.query(`DELETE FROM "case_action_requests" WHERE "id" = $1 AND "status"::text = 'DRAFT'`, [out.requestId]);
      });
      s.check('no new suspension action waits for approval', (await pending()) === n0, [n0, await pending()]);
      // AC-98 where the state of the case does not already forbid the action: under investigation, with an entry in force.
      const other = await M.fixture(ctx.pg, (S) => S.legalCase(ctx.pg, `VA-M2-0322-${uniq()}`, { status: 'DANG_DIEU_TRA', severity: 'IT_NGHIEM_TRONG', occurredOn: '2019-01-01' }));
      await ctx.pg.query(`UPDATE "cases" SET "governanceRevision" = 1 WHERE "id" = $1`, [other]);
      await M.fixture(ctx.pg, (S) => S.entry(ctx.pg, `M2-0322-${uniq()}`, { case: other, previous: 'DANG_DIEU_TRA', D: '2030-01-01' }));
      await C.governance.governed(ctx, async () => {
        const out = await C.governance.act(ctx, other, 'SUSPEND_INITIAL', { number: `55b-${uniq()}/QĐ-TĐC`, until: 'submitted' });
        const last = out.submit ?? out.draft;
        s.check('a case under investigation that already has an entry in force: the suspension action is refused at submission (AC-98)', refused(last), C.governance.answers(out));
        const held = (await ctx.q.one(`SELECT "code" FROM "stay_entries" WHERE "caseId" = $1`, [other])).code;
        s.check(`and that refusal carries the code of the entry in force (${held}) (AC-98)`, String(last.text).includes(held), String(last.text).slice(0, 400));
        if (out.requestId) await ctx.pg.query(`DELETE FROM "case_action_requests" WHERE "id" = $1`, [out.requestId]);
      });
      s.check('the register still holds R-VA-2BC only for this case', (await ctx.q.count(`SELECT count(*) n FROM "stay_entries" WHERE "caseId" = $1 AND "register"::text = 'SUSPENSION'`, [caseId])) === 1);
    },
  };

  // ── SDC-04-27: the reports before a restoration and after it was cancelled ───────────────────────────────────────
  async function reportTool(ctx, args) {
    const env = { CMP_BASE_URL: ctx.base, CMP_USER: L.username('qt2'), CMP_PASSWORD: ctx.accounts.password, CMP_FROM: '2026-01-01', CMP_TO: '2026-12-31', CMP_MONTH: '2026-12', CMP_TEAM_IDS: L.TEAMS.t1.id };
    return J.run({ db: ctx.db, args: [path.join(__dirname, 'so-sanh-bao-cao.cjs'), ...args], env, cwd: __dirname });
  }
  SC['SDC-04-27'] = {
    partial: 'the dialog and the two history tabs are screens',
    run: async (s, ctx) => {
      s.adapter('an own copy of R-DO-1 / VV-DO-1; the reports of step 4 were read by so-sanh-bao-cao.cjs as the second administrator (all reports, T1, 2026, monthly package 12/2026); history and audit were read by SQL');
      // The copy carries what R-DO-1 carries: a computed limitation day follows from the offence and the day it happened
      // (BR-34 takes them from the record again when the restoration is cancelled).
      const { entry, incident } = await linked(ctx, 'M2-0427', { severity: 'NGHIEM_TRONG', occurredOn: '2017-02-14', D: '2027-02-14' });
      const rows = () => ctx.q.count(`SELECT count(*) n FROM "incident_status_history" WHERE "incidentId" = $1`, [incident.id]);
      const n = await rows();
      const fileA = path.join(J.LOG_DIR, 'reports-0427-A.json');
      const a = await reportTool(ctx, ['snapshot', '--out', fileA]);
      s.check('snapshot A of the reports was read', a.code === 0 && fs.existsSync(fileA), a.out.slice(-600));
      const res = await C.restoreEntry(ctx, 'cb1', entry.id, { restoreDecisionNumber: '28/QĐ-PH', restoreBasis: 'đã bắt được đối tượng' });
      s.check(`after the restore the history has N + 2 rows (N = ${n})`, ok2xx(res) && (await rows()) === n + 2, [said(res), await rows()]);
      const during = await reportTool(ctx, ['compare', '--before', fileA]);
      s.check('control: while the entry is restored the same comparison sees a difference (it can go red)', during.code === 1, during.out.slice(0, 600));
      const un = await C.undo(ctx, 'cb1', entry.id, 'undo-restore', 'nhập nhầm quyết định của vụ khác');
      s.check('after the undo the history is back to exactly N rows', ok2xx(un) && (await rows()) === n, [said(un), await rows()]);
      const b = await reportTool(ctx, ['compare', '--before', fileA]);
      s.check('snapshot B equals snapshot A in every number (nothing differs, no allowed difference either)', b.code === 0 && /ALLOWED, by reason[^\n]*: 0/.test(b.out) && /OUTSIDE the by-reason group: 0/.test(b.out), b.out.slice(0, 900));
      s.check('the incident was not counted one more suspension', Number((await ctx.q.incident(incident.code)).soLanTamDinhChiVV) === Number(incident.soLanTamDinhChiVV));
      const changes = await ctx.q.many(`SELECT * FROM "stay_entry_changes" WHERE "entryId" = $1`, [entry.id]);
      const text = JSON.stringify(changes);
      s.check('the history of the entry has the restoration and its cancellation with the reason, cb1 and the time', changes.length >= 2 && text.includes('nhập nhầm quyết định của vụ khác') && text.includes(L.userId('cb1')), text.slice(0, 300));
      for (const action of ['STAY_ENTRY_RESTORED', 'STAY_ENTRY_RESTORE_UNDONE']) {
        const audit = await ctx.q.many(`SELECT "userId", "metadata"::text AS metadata FROM "audit_logs" WHERE "subjectId" = $1 AND "action" = $2`, [entry.id, action]);
        s.check(`the audit log has one ${action} row of cb1 without the content of the case`, audit.length === 1 && audit[0].userId === L.userId('cb1') && !/Vụ việc mẫu|Nội dung/.test(audit[0].metadata ?? ''), audit);
      }
    },
  };

  // ── SDC-07-02: a wrong attachment is closed by the administrator, then the register load fills the gap ───────────
  const loadArgs = (n) => ['--that', '--nguoi-thuc-hien', L.username('qt'), '--xac-nhan', String(n)];
  const toCreate = (out) => Number(/Bản ghi sẽ tạo: (\d+)/.exec(out)?.[1] ?? NaN);
  const createdBy = (out) => ({ n: Number(/Đã tạo (\d+) bản ghi/.exec(out)?.[1] ?? NaN), batch: /\(lượt ([^)]+)\)/.exec(out)?.[1] });
  /** Loads whatever the database still lacks, so that a later dry run shows only what the scenario made. */
  async function loadAll(db) {
    const dry = await J.napSo(db, []);
    const n = toCreate(dry.out);
    if (!Number.isFinite(n)) throw new Error(`the load tool did not say how many: ${dry.out.slice(-600)}`);
    if (n === 0) return { n: 0, out: dry.out, batch: null };
    const real = await J.napSo(db, loadArgs(n));
    if (real.code !== 0) throw new Error(`the load failed: ${real.out.slice(-900)}`);
    return { n, out: real.out, batch: createdBy(real.out).batch };
  }
  const reconciledCopy = SC['SDC-07-02'];
  SC['SDC-07-02'] = {
    partial: 'the form and the buttons of steps 1 and 3 are screens',
    skip: ['db_assert'],
    run: async (s, ctx, tc) => {
      await reconciledCopy.run(s, ctx);
      // Steps 4-6 as one chain on records of this scenario: the pre-condition of SDC-07-01 (a hand entry attached to a
      // suspended incident), the reconciliation, the load tool twice.
      s.adapter('steps 4-6 run on an own incident and hand entry (the named R-TAY-1 stays in force for the other scenarios); the load tool runs from source');
      await loadAll(ctx.db);
      const code = `VV-M2-0702L-${uniq()}`;
      const incidentId = await M.fixture(ctx.pg, (S) => S.incident(ctx.pg, code, { status: 'TAM_DINH_CHI', history: 'DANG_XAC_MINH', severity: 'NGHIEM_TRONG', occurredOn: '2020-10-10', decisionNumber: '702/QĐ', decisionDate: '2026-03-03' }));
      const tay = await manualEntry(ctx, 'M2-0702T');
      const attach = await ctx.call('cb1', 'POST', `/stay-register/entries/${tay.id}/attach`, { recordId: incidentId, expectedUpdatedAt: await stampOf(ctx, tay.id) });
      s.check('precondition: the hand entry is attached to the suspended incident', ok2xx(attach) && (await ctx.q.entryById(tay.id)).incidentId === incidentId, said(attach));
      const total = () => ctx.q.count(`SELECT count(*) n FROM "stay_entries" WHERE "register" = 'SUSPENSION'`);
      const n0 = await total();
      const close = await ctx.call('qt', 'POST', `/stay-register/entries/${tay.id}/reconcile`, { expectedUpdatedAt: await stampOf(ctx, tay.id), reason: 'gắn nhầm hồ sơ, bản ghi giấy này thuộc vụ khác' });
      s.check('qt closes it "Đóng do đối soát"; the incident stays "Tạm đình chỉ"', ok2xx(close) && (await ctx.q.entryById(tay.id)).status === 'RECONCILED' && (await statusOf(ctx, code)) === 'TAM_DINH_CHI', said(close));
      const run = await loadAll(ctx.db);
      s.check('the load tool creates exactly one entry', run.n === 1 && createdBy(run.out).n === 1, run.out.slice(-600));
      const active = await ctx.q.many(`SELECT "source"::text AS source, "previousStatus"::text AS "previousStatus" FROM "stay_entries" WHERE "incidentId" = $1 AND "register"::text = 'SUSPENSION' AND "status"::text = 'ACTIVE'`, [incidentId]);
      s.check('the incident has one new entry in force, source "Dữ liệu cũ", status before "Đang xác minh"', active.length === 1 && active[0].source === 'LEGACY' && active[0].previousStatus === 'DANG_XAC_MINH', active);
      s.check('the closed entry stays "Đóng do đối soát"', (await ctx.q.entryById(tay.id)).status === 'RECONCILED');
      const again = await J.napSo(ctx.db, []);
      s.check('a second run creates 0 entries', toCreate(again.out) === 0, again.out.slice(0, 400));
      s.check('the suspension register grew by exactly 1 over the start', (await total()) === n0 + 1, [n0, await total()]);
      ctx.labels.entry = { 'R-TAY-1': tay.id };
      await M.runDbAssert(s, ctx, tc.db_assert);
      // The access table of the scenario is about the named entry.
      ctx.labels = {};
    },
  };

  // ── SDC-09-xx: the load tool on a database that was never loaded ──────────────────────────────────────────────────
  let CLI = null;
  /** The named set plus records in TĐC / ĐC of its own, with every register entry removed: "chưa từng chạy công cụ nạp". */
  async function cliDb(ctx) {
    if (CLI) return CLI;
    const url = ctx.db.url.replace(/\/[^/?]+($|\?)/, `/${CLI_DB}$1`);
    const db = { url, name: CLI_DB };
    const seeded = await J.run({ db, args: [path.join(__dirname, 'seed.cjs'), '--recreate'], cwd: path.resolve(__dirname, '../..') });
    if (seeded.code !== 0) throw new Error(`seed.cjs on ${CLI_DB} failed: ${seeded.out.slice(-900)}`);
    const pg = await L.connect(url);
    ctx.cleanups.push(() => void pg.end().catch(() => {}));
    const tag = uniq();
    await M.fixture(pg, async (S) => {
      for (let i = 0; i < 22; i += 1) {
        await S.linked(pg, `M2-09I${i}-${tag}`, {}, { code: `VV-09I${i}-${tag}`, severity: i % 3 === 0 ? 'NGHIEM_TRONG' : null, occurredOn: '2020-05-05', ...(i % 4 === 0 && { decisionNumber: null }) });
      }
      for (let i = 0; i < 4; i += 1) {
        const id = await S.legalCase(pg, `VA-09S${i}-${tag}`, { status: 'TAM_DINH_CHI' });
        if (i % 2 === 0) await pg.query(`UPDATE "cases" SET "soQuyetDinhTamDinhChi" = $2, "ngayTamDinhChi" = '2025-04-04T00:00:00Z' WHERE "id" = $1`, [id, `9${i}/QĐ-TĐC`]);
      }
      for (let i = 0; i < 2; i += 1) {
        const id = await S.legalCase(pg, `VA-09D${i}-${tag}`, { status: 'DINH_CHI' });
        await pg.query(`UPDATE "cases" SET "soQDDinhChiVuAn" = $2, "ngayDinhChiVuAn" = '2025-07-07T00:00:00Z' WHERE "id" = $1`, [id, `9${i}/QĐ-ĐC`]);
      }
    });
    await pg.query(`TRUNCATE "stay_entries" CASCADE`);
    const q = {
      one: async (sql, params) => (await pg.query(sql, params)).rows[0] ?? null,
      many: async (sql, params) => (await pg.query(sql, params)).rows,
    };
    q.count = async (sql, params) => Number((await q.one(sql, params)).n);
    CLI = { db, pg, q, tag };
    return CLI;
  }
  const CLI_NOTE = 'run from source against a scratch database (the named set plus records of this runner, every register entry removed) instead of a copy of production; counts were read by SQL instead of the list screens';
  /** V, A, D and what the records lack, counted on the records themselves. */
  async function recordCounts(q) {
    const inc = await q.one(`SELECT count(*)::int AS n,
      count(*) FILTER (WHERE coalesce("soQuyetDinhTamDinhChiVV", '') = '')::int AS "noNumber",
      count(*) FILTER (WHERE "ngayTamDinhChiVV" IS NULL)::int AS "noDate",
      count(*) FILTER (WHERE "capDoToiPham" IS NULL)::int AS "noClass"
      FROM "incidents" WHERE "status"::text = 'TAM_DINH_CHI' AND "deletedAt" IS NULL`);
    const cases = async (status, number, date) => q.one(`SELECT count(*)::int AS n,
      count(*) FILTER (WHERE coalesce("${number}", '') = '')::int AS "noNumber",
      count(*) FILTER (WHERE "${date}" IS NULL)::int AS "noDate",
      count(*) FILTER (WHERE "capDoToiPham" IS NULL)::int AS "noClass"
      FROM "cases" WHERE "status"::text = '${status}' AND "deletedAt" IS NULL`);
    const sus = await cases('TAM_DINH_CHI', 'soQuyetDinhTamDinhChi', 'ngayTamDinhChi');
    const dis = await cases('DINH_CHI', 'soQDDinhChiVuAn', 'ngayDinhChiVuAn');
    return { V: inc.n, A: sus.n, D: dis.n, inc, sus, dis };
  }
  /** Every record cell the load must not touch, and the histories: compared before and after. */
  const recordsPrint = async (q) =>
    JSON.stringify(await q.one(`SELECT
      (SELECT md5(string_agg(concat_ws('|', "id", "status", "soQuyetDinhTamDinhChiVV", "ngayTamDinhChiVV", "ngayHetThoiHieuVV", "ngayRaSoatVV", "soLanTamDinhChiVV"), ',' ORDER BY "id")) FROM "incidents") AS incidents,
      (SELECT md5(string_agg(concat_ws('|', "id", "status", "soQuyetDinhTamDinhChi", "ngayTamDinhChi", "soQDDinhChiVuAn", "ngayDinhChiVuAn", "ngayHetThoiHieu", "ngayRaSoat", "soLanTamDinhChi"), ',' ORDER BY "id")) FROM "cases") AS cases,
      (SELECT count(*) FROM "incident_status_history") AS "incidentHistory",
      (SELECT count(*) FROM "case_status_history") AS "caseHistory"`));
  const entryCount = (q) => q.count(`SELECT count(*) n FROM "stay_entries"`);
  const memo = {};

  SC['SDC-09-01'] = {
    skipBlocks: true,
    run: async (s, ctx) => {
      s.adapter(CLI_NOTE);
      const cli = await cliDb(ctx);
      const want = await recordCounts(cli.q);
      const before = { entries: await entryCount(cli.q), print: await recordsPrint(cli.q) };
      const dry = await J.napSo(cli.db, []);
      s.check('the tool runs without any option and says it is a dry run', dry.code === 0 && /CHẠY THỬ/.test(dry.out), dry.out.slice(0, 300));
      s.check(`entries to create: ${want.V + want.A + want.D} = V ${want.V} + A ${want.A} + D ${want.D}`, toCreate(dry.out) === want.V + want.A + want.D, dry.out.slice(0, 500));
      const kindLine = (label) => Number(new RegExp(`${label}[^\\n:]*: (\\d+)`).exec(dry.out)?.[1] ?? NaN);
      s.check('by kind: Vụ việc TĐC = V, Vụ án TĐC = A, Vụ án ĐC = D', kindLine('Vụ việc Tạm đình chỉ') === want.V && kindLine('Vụ án Tạm đình chỉ') === want.A && kindLine('Vụ án Đình chỉ') === want.D, dry.out.slice(0, 500));
      const lacks = (label) => {
        const m = new RegExp(`${label}[^\\n]*thiếu số QĐ (\\d+), thiếu ngày QĐ (\\d+), thiếu phân loại (\\d+)`).exec(dry.out);
        return m ? m.slice(1).map(Number) : [];
      };
      for (const [label, k] of [['Vụ việc Tạm đình chỉ', want.inc], ['Vụ án Tạm đình chỉ', want.sus], ['Vụ án Đình chỉ', want.dis]]) {
        s.check(`${label}: lacking number ${k.noNumber}, date ${k.noDate}, classification ${k.noClass}, as counted by hand`, JSON.stringify(lacks(label)) === JSON.stringify([k.noNumber, k.noDate, k.noClass]), lacks(label));
      }
      const noLimit = /(\d+)\/(\d+) bản ghi nạp chưa có thời hiệu/.exec(dry.out);
      const noClass = want.inc.noClass + want.sus.noClass + want.dis.noClass;
      s.check(`one sentence says how many entries have no limitation until classified (${noClass})`, !!noLimit && Number(noLimit[1]) === noClass, noLimit?.[0] ?? dry.out.slice(0, 500));
      const sample = dry.out.split('\n').filter((l) => /^\s+\[(INCIDENT|CASE)_/.test(l));
      s.check('20 example rows', sample.length === 20 && /20 dòng mẫu/.test(dry.out), sample.length);
      s.check('nothing was written: entries, record cells and status histories unchanged', (await entryCount(cli.q)) === before.entries && (await recordsPrint(cli.q)) === before.print, [before.entries, await entryCount(cli.q)]);
    },
  };

  /** The real load, checked against the records (SDC-09-02); remembers the batch for the undo. */
  async function realLoad(s, cli) {
    const want = await recordCounts(cli.q);
    const total = want.V + want.A + want.D;
    const print = await recordsPrint(cli.q);
    const done = await J.napSo(cli.db, loadArgs(total));
    const made = createdBy(done.out);
    s.check(`the real run creates ${total} entries and prints its batch id`, done.code === 0 && made.n === total && !!made.batch, done.out.slice(-600));
    memo.load = { total, batch: made.batch, print };
    const legacy = await cli.q.many(`SELECT "register"::text || '/' || "recordKind"::text AS kind, count(*)::int AS n FROM "stay_entries" WHERE "source"::text = 'LEGACY' AND "status"::text = 'ACTIVE' GROUP BY 1`);
    const of = (kind) => legacy.find((x) => x.kind === kind)?.n ?? 0;
    s.check('source "Dữ liệu cũ": Vụ việc = V, Vụ án = A, discontinued = D', of('SUSPENSION/INCIDENT') === want.V && of('SUSPENSION/CASE') === want.A && of('DISCONTINUATION/CASE') === want.D, legacy);
    const wrong = await cli.q.one(`WITH rec AS (
        SELECT 'INCIDENT' AS kind, 'SUSPENSION' AS register, "id", "assignedTeamId" AS team, "investigatorId" AS officer, nullif("soQuyetDinhTamDinhChiVV", '') AS number, "ngayTamDinhChiVV" AS day FROM "incidents" WHERE "status"::text = 'TAM_DINH_CHI' AND "deletedAt" IS NULL
        UNION ALL SELECT 'CASE', 'SUSPENSION', "id", "assignedTeamId", "investigatorId", nullif("soQuyetDinhTamDinhChi", ''), "ngayTamDinhChi" FROM "cases" WHERE "status"::text = 'TAM_DINH_CHI' AND "deletedAt" IS NULL
        UNION ALL SELECT 'CASE', 'DISCONTINUATION', "id", "assignedTeamId", "investigatorId", nullif("soQDDinhChiVuAn", ''), "ngayDinhChiVuAn" FROM "cases" WHERE "status"::text = 'DINH_CHI' AND "deletedAt" IS NULL),
      joined AS (
        SELECT rec.*, e."code", e."assignedTeamId" AS eteam, e."custodyOfficerId" AS eofficer, e."decisionNumber" AS enumber, e."decisionDate" AS eday, e."createdAt" AS made,
          count(e."id") OVER (PARTITION BY rec.id, rec.register) AS n
        FROM rec LEFT JOIN "stay_entries" e ON e."register"::text = rec.register AND e."status"::text = 'ACTIVE' AND coalesce(e."incidentId", e."caseId") = rec.id)
      SELECT count(*) FILTER (WHERE n <> 1)::int AS "notOne",
        count(*) FILTER (WHERE eteam IS DISTINCT FROM team)::int AS team,
        count(*) FILTER (WHERE eofficer IS DISTINCT FROM officer)::int AS officer,
        count(*) FILTER (WHERE enumber IS DISTINCT FROM number)::int AS number,
        count(*) FILTER (WHERE to_char(eday, 'YYYY-MM-DD') IS DISTINCT FROM to_char(day + interval '7 hours', 'YYYY-MM-DD'))::int AS day,
        count(*) FILTER (WHERE split_part(code, '-', 2) <> to_char(coalesce(eday, made + interval '7 hours'), 'YYYY'))::int AS "codeYear",
        count(*)::int AS records
      FROM joined`);
    s.check(`each of the ${total} records has exactly one entry in force`, wrong.notOne === 0 && wrong.records === total, wrong);
    s.check('on every entry the unit, the officer, the decision number and day are those of the record', wrong.team === 0 && wrong.officer === 0 && wrong.number === 0 && wrong.day === 0, wrong);
    s.check('the code takes the year of the decision day, or of the creation when there is none', wrong.codeYear === 0, wrong);
    const noDecision = await cli.q.count(`SELECT count(*) n FROM "stay_entries" WHERE "recordKind"::text = 'INCIDENT' AND "source"::text = 'LEGACY' AND "missingDecision"`);
    s.check(`the filter "Thiếu QĐ" holds the ${want.inc.noNumber} incidents without a decision number`, noDecision === want.inc.noNumber && (await cli.q.count(`SELECT count(*) n FROM "stay_entries" WHERE "recordKind"::text = 'INCIDENT' AND "source"::text = 'LEGACY' AND "missingDecision" AND "decisionNumber" IS NOT NULL`)) === 0, [noDecision, want.inc.noNumber]);
    s.check('no status of any record changed, no new history row', (await recordsPrint(cli.q)) === print);
  }
  async function loaded(s, ctx) {
    const cli = await cliDb(ctx);
    if (!memo.load) await realLoad(s, cli);
    return cli;
  }
  SC['SDC-09-02'] = {
    skipBlocks: true,
    partial: 'the cards, the filtered lists and the strip on the case form are screens',
    run: async (s, ctx) => {
      s.adapter(CLI_NOTE);
      await realLoad(s, await cliDb(ctx));
    },
  };
  SC['SDC-09-03'] = {
    skipBlocks: true,
    run: async (s, ctx) => {
      s.adapter(CLI_NOTE);
      s.adapter('with nothing to load the tool says "Không có hồ sơ nào cần nạp" instead of printing "0 created"');
      const cli = await loaded(s, ctx);
      const n0 = await entryCount(cli.q);
      const dry = await J.napSo(cli.db, []);
      s.check('the dry run says 0 entries would be created', dry.code === 0 && toCreate(dry.out) === 0, dry.out.slice(0, 500));
      const real = await J.napSo(cli.db, loadArgs(0));
      s.check('the second real run creates nothing', real.code === 0 && /Không có hồ sơ nào cần nạp/.test(real.out) && (await entryCount(cli.q)) === n0, real.out.slice(-500));
      s.check('every record still has one entry in force only', (await cli.q.count(`SELECT count(*) n FROM (SELECT coalesce("incidentId", "caseId"), "register" FROM "stay_entries" WHERE "status"::text = 'ACTIVE' AND coalesce("incidentId", "caseId") IS NOT NULL GROUP BY 1, 2 HAVING count(*) > 1) x`)) === 0);
    },
  };
  SC['SDC-09-04'] = {
    skipBlocks: true,
    partial: 'the strip on the Vụ việc form',
    run: async (s, ctx) => {
      s.adapter(CLI_NOTE);
      const cli = await loaded(s, ctx);
      const newCode = `VV-09U-${uniq()}`;
      const newId = await M.fixture(cli.pg, (S) => S.incident(cli.pg, newCode, { severity: 'NGHIEM_TRONG', occurredOn: '2020-05-05' }));
      const server = await J.server({ db: cli.db, port: CLI_PORT, name: 'cli' });
      const others = [];
      try {
        await L.ensureAuthz(L.api(server.base), await server.token('qt'), await server.token('qt2'));
        const crime = (await cli.q.one(`SELECT "id" FROM "crimes" WHERE "articleNo" = 173 LIMIT 1`)).id;
        for (const number of ['904-1/QĐ', '904-2/QĐ']) {
          const r = await server.call('tt1', 'POST', '/stay-register/entries', { register: 'SUSPENSION', recordKind: 'INCIDENT', requestKey: `m2-0904-${uniq()}`, crimeId: crime, severity: 'NGHIEM_TRONG', occurredOn: '2020-10-10', content: 'Bản ghi nhập tay sau khi nạp', decisionNumber: number, decisionDate: '2026-12-01', assignedTeamId: L.TEAMS.t1.id });
          s.check(`tt1 types the hand entry ${number}`, ok2xx(r), said(r));
          others.push(data(r).entry?.id ?? data(r).id);
        }
        const r = await server.call('cb1', 'PATCH', `/incidents/${newId}/status`, C.suspendBody({ decisionNumber: '904-3/QĐ-TĐC' }));
        s.check('cb1 suspends one more incident', ok2xx(r), said(r));
        others.push((await cli.q.one(`SELECT "id" FROM "stay_entries" WHERE "incidentId" = $1`, [newId]))?.id);
      } finally {
        server.stop();
      }
      const codes = async () => (await cli.q.many(`SELECT "code" FROM "stay_entries" WHERE "id" = ANY($1) ORDER BY "code"`, [others])).map((x) => x.code);
      const kept = await codes();
      const n0 = await entryCount(cli.q);
      const none = await J.napSo(cli.db, ['--hoan-tac', 'LUOT-KHONG-CO', '--that', '--nguoi-thuc-hien', L.username('qt'), '--xac-nhan', '1']);
      s.check('an unknown batch id: the tool says it cannot be found and deletes nothing', none.code === 1 && /DỪNG/.test(none.out) && (await entryCount(cli.q)) === n0, none.out.slice(-400));
      const undo = await J.napSo(cli.db, ['--hoan-tac', memo.load.batch, ...loadArgs(memo.load.total)]);
      s.check(`the undo of the batch deletes V + A + D = ${memo.load.total} entries`, undo.code === 0 && new RegExp(`Đã xoá ${memo.load.total} bản ghi`).test(undo.out), undo.out.slice(-500));
      s.check('no "Dữ liệu cũ" entry of the batch is left', (await cli.q.count(`SELECT count(*) n FROM "stay_entries" WHERE "source"::text = 'LEGACY'`)) === 0);
      s.check('the three entries outside the batch are there with their codes', kept.length === 3 && JSON.stringify(await codes()) === JSON.stringify(kept), [kept, await codes()]);
      const still = await cli.q.count(`SELECT count(*) n FROM "incidents" WHERE "status"::text = 'TAM_DINH_CHI' AND "deletedAt" IS NULL`);
      s.check('the loaded records are still in Tạm đình chỉ with their cells', still > 0 && (await recordCounts(cli.q)).V === still);
      const dry = await J.napSo(cli.db, []);
      s.check(`the dry run shows V + A + D = ${memo.load.total} again`, toCreate(dry.out) === memo.load.total, dry.out.slice(0, 400));
      delete memo.load;
    },
  };
  SC['SDC-09-07'] = {
    skipBlocks: true,
    partial: 'the two forms and the two register screens',
    run: async (s, ctx) => {
      s.adapter(CLI_NOTE);
      const cli = await cliDb(ctx);
      const tag = uniq();
      const P = await M.fixture(cli.pg, (S) => S.incident(cli.pg, `VV-P-${tag}`, { status: 'TAM_DINH_CHI', times: 3, severity: 'NGHIEM_TRONG', occurredOn: '2020-05-05', decisionNumber: '907/QĐ', decisionDate: '2026-03-03', limitationEndsOn: '2030-01-01' }));
      await cli.pg.query(`UPDATE "incidents" SET "ngayRaSoatVV" = '2026-10-05T00:00:00Z' WHERE "id" = $1`, [P]);
      const Q = await M.fixture(cli.pg, (S) => S.legalCase(cli.pg, `VA-Q-${tag}`, { status: 'TAM_DINH_CHI' }));
      await cli.pg.query(`UPDATE "cases" SET "soLanTamDinhChi" = 0 WHERE "id" = $1`, [Q]);
      const cells = async () => [
        await cli.q.one(`SELECT to_char("ngayHetThoiHieuVV", 'YYYY-MM-DD') AS limit, to_char("ngayRaSoatVV", 'YYYY-MM-DD') AS review, "soLanTamDinhChiVV" AS times FROM "incidents" WHERE "id" = $1`, [P]),
        await cli.q.one(`SELECT to_char("ngayHetThoiHieu", 'YYYY-MM-DD') AS limit, to_char("ngayRaSoat", 'YYYY-MM-DD') AS review, "soLanTamDinhChi" AS times FROM "cases" WHERE "id" = $1`, [Q]),
      ];
      const before = await cells();
      const run = await loadAll(cli.db);
      s.check('the load ran in write mode', run.n > 0 && createdBy(run.out).n === run.n, run.out.slice(-400));
      memo.load = memo.load ?? null;
      const [p, q] = await cells();
      s.check('on P: limitation 01/01/2030, review 05/10/2026, 3 suspensions, as before', p.limit === '2030-01-01' && p.review === '2026-10-05' && Number(p.times) === 3, p);
      s.check('on Q: the three cells are still empty', q.limit === null && q.review === null && Number(q.times) === 0, [before[1], q]);
      const seq = async (id) => (await cli.q.one(`SELECT "sequenceNo" AS n FROM "stay_entries" WHERE coalesce("incidentId", "caseId") = $1 AND "status"::text = 'ACTIVE'`, [id]))?.n;
      s.check('the entry of P says "Lần thứ 3", that of Q "Lần thứ 1"', Number(await seq(P)) === 3 && Number(await seq(Q)) === 1, [await seq(P), await seq(Q)]);
    },
  };
  SC['SDC-09-08'] = {
    skipBlocks: true,
    partial: 'the flag on the register and the form of B',
    run: async (s, ctx) => {
      s.adapter(CLI_NOTE);
      s.adapter('the legacy migration command (it needs the old system) is stood in for by the same direct write of the two statuses (BR-28: it writes status as-is)');
      const cli = await cliDb(ctx);
      await loadAll(cli.db);
      const tag = uniq();
      const A = await M.fixture(cli.pg, (S) => S.incident(cli.pg, `VV-A-${tag}`, { severity: 'NGHIEM_TRONG', occurredOn: '2020-05-05' }));
      const B = (await cli.q.one(`SELECT "incidentId" AS id FROM "stay_entries" WHERE "register"::text = 'SUSPENSION' AND "status"::text = 'ACTIVE' AND "incidentId" IS NOT NULL ORDER BY "code" DESC LIMIT 1`)).id;
      const n0 = await entryCount(cli.q);
      await cli.pg.query(`UPDATE "incidents" SET "status" = 'TAM_DINH_CHI' WHERE "id" = $1`, [A]);
      await cli.pg.query(`UPDATE "incidents" SET "status" = 'DA_GIAI_QUYET' WHERE "id" = $1`, [B]);
      const of = (id) => cli.q.many(`SELECT "code", "status"::text AS status, "source"::text AS source FROM "stay_entries" WHERE "incidentId" = $1`, [id]);
      s.check('before the load: A has no entry, B\'s entry is still in force', (await of(A)).length === 0 && (await of(B)).filter((e) => e.status === 'ACTIVE').length === 1);
      const dry = await J.napSo(cli.db, []);
      s.check('the dry run says 1 entry and writes nothing', toCreate(dry.out) === 1 && (await entryCount(cli.q)) === n0, dry.out.slice(0, 500));
      const real = await J.napSo(cli.db, loadArgs(1));
      s.check('the real run creates it', real.code === 0 && createdBy(real.out).n === 1, real.out.slice(-500));
      const a = await of(A);
      s.check('A has exactly one entry in force, source "Dữ liệu cũ"', a.length === 1 && a[0].status === 'ACTIVE' && a[0].source === 'LEGACY', a);
      const b = (await of(B))[0];
      s.check(`the run lists the entry of B (${b.code}) under "Lệch với hồ sơ gốc"`, /Lệch với hồ sơ gốc: [1-9]/.test(real.out) && real.out.includes(b.code), real.out.slice(-700));
      // The flag is judged on the record when the register is read (nothing is stored): it is read as a screen reads it.
      const server = await J.server({ db: cli.db, port: CLI_PORT, name: 'cli' });
      try {
        await L.ensureAuthz(L.api(server.base), await server.token('qt'), await server.token('qt2'));
        const list = await server.call('qt', 'GET', `/stay-register/entries?register=SUSPENSION&recordKind=INCIDENT&tk=${encodeURIComponent(`ma~${b.code}`)}`);
        const row = (data(list).items ?? []).find((x) => x.code === b.code);
        s.check('the entry of B carries the flag "Lệch với hồ sơ gốc" in the register', row?.divergesFromRecord === true, row ? [row.code, row.status, row.divergesFromRecord] : said(list));
      } finally {
        server.stop();
      }
      s.check('B stays "Đã giải quyết"', (await cli.q.one(`SELECT "status"::text AS status FROM "incidents" WHERE "id" = $1`, [B])).status === 'DA_GIAI_QUYET');
      const again = await J.napSo(cli.db, []);
      s.check('the next run creates 0; the total rose by exactly 1', toCreate(again.out) === 0 && (await entryCount(cli.q)) === n0 + 1, [n0, await entryCount(cli.q)]);
      s.check('no record has two entries in force', (await cli.q.count(`SELECT count(*) n FROM (SELECT coalesce("incidentId", "caseId"), "register" FROM "stay_entries" WHERE "status"::text = 'ACTIVE' AND coalesce("incidentId", "caseId") IS NOT NULL GROUP BY 1, 2 HAVING count(*) > 1) x`)) === 0);
    },
  };

  // ── SDC-08-06: the other team sees nothing of T2 ──────────────────────────────────────────────────────────────────
  const scopeBase = SC['SDC-08-06'];
  SC['SDC-08-06'] = {
    partial: 'the filter boxes and the not-found page are screens',
    skipBlocks: false,
    run: async (s, ctx) => {
      await scopeBase.run(s, ctx);
      s.adapter('the export file was read with exceljs; the card of step 6 is compared with the count of T1 and T1N by SQL');
      const e = await ctx.q.entryById('uat-e-R-T2-1');
      const list = (tk) => ctx.call('cb1', 'GET', `/stay-register/entries?register=SUSPENSION&recordKind=INCIDENT${tk}`);
      const folded = await list(`&tk=${encodeURIComponent('*~kho hang binh tan')}`);
      s.check('the unaccented search "kho hang binh tan" does not show R-T2-1', ok2xx(folded) && !folded.text.includes(e.code), said(folded));
      const res = await fetch(`${ctx.base}/stay-register/export/list?register=SUSPENSION&recordKind=INCIDENT`, { headers: { Authorization: `Bearer ${ctx.tk.cb1}` } });
      const ExcelJS = L.fromBackend('exceljs');
      const book = new ExcelJS.Workbook();
      if (res.ok) await book.xlsx.load(Buffer.from(await res.arrayBuffer()));
      const cells = [];
      for (const ws of book.worksheets) ws.eachRow((row) => cells.push(JSON.stringify(row.values)));
      const text = cells.join('\n');
      const own = await ctx.q.entryById('uat-e-R-DO-1');
      s.check('the export "Danh sách" of cb1 has rows (control: R-DO-1 is in it) and none of T2', res.ok && text.includes(own.code) && !text.includes('88/QĐ-T2') && !text.includes(e.code), [res.status, cells.length]);
      const code = (await ctx.q.one(`SELECT "code" FROM "incidents" WHERE "id" = $1`, [e.incidentId]))?.code;
      const pick = await ctx.call('cb1', 'GET', `/stay-register/entries/uat-e-R-TAY-1/attachable-records?q=${encodeURIComponent(code ?? 'VV-T2')}`);
      s.check(`the box "Gắn hồ sơ gốc" of R-TAY-1 does not offer the incident of T2 (${code})`, ok2xx(pick) && !!code && !JSON.stringify(data(pick)).includes(e.incidentId), said(pick));
      const card = await ctx.call('cb1', 'GET', '/stay-register/entries/list-stats?register=SUSPENSION&recordKind=INCIDENT');
      const mine = await ctx.q.count(`SELECT count(*) n FROM "stay_entries" WHERE "register" = 'SUSPENSION' AND "recordKind" = 'INCIDENT' AND "status" = 'ACTIVE' AND "archivedAt" IS NULL AND "assignedTeamId" = ANY($1)`, [[L.TEAMS.t1.id, L.TEAMS.t1n.id]]);
      const cards = data(card).cards ?? data(card);
      const active = Array.isArray(cards) ? cards.find((c) => /ACTIVE|active/.test(String(c.key ?? c.status ?? c.id)))?.value ?? cards.find((c) => /ACTIVE|active/.test(String(c.key ?? c.status ?? c.id)))?.count : cards.active ?? cards.ACTIVE;
      s.check(`the card "Đang hiệu lực" of cb1 is ${mine}, the entries in force of T1 and T1N`, Number(active) === mine, JSON.stringify(data(card)).slice(0, 400));
    },
  };

  // ── SDC-08-10: every operation leaves one audit row, none holds content or names ─────────────────────────────────
  SC['SDC-08-10'] = {
    partial: 'the audit-log screen, its search box and export',
    skipBlocks: true,
    run: async (s, ctx, tc) => {
      s.adapter('the operations were sent as commands; the audit rows are read by SQL instead of the audit-log screen; attach, merge, restore and expiry use records of this runner');
      const crime = (await ctx.q.one(`SELECT "id" FROM "crimes" WHERE "articleNo" = 173 LIMIT 1`)).id;
      const marks = { content: 'ZXQ-NOIDUNG-KIEMTRA lừa đảo qua mạng', accused: 'ZXQ-BICAN Nguyễn Văn Kiểm' };
      const known = new Set((await ctx.q.many(`SELECT "id" FROM "audit_logs"`)).map((x) => x.id));
      const fresh = async () => (await ctx.q.many(`SELECT "id", "action", "subject", "subjectId", "userId", "createdAt", "metadata"::text AS metadata FROM "audit_logs" WHERE "action" LIKE 'STAY%' OR "subject" ILIKE '%stay%' OR "metadata"::text LIKE '%HAN_HUY_PHUC_HOI_NGAY%'`)).filter((x) => !known.has(x.id));
      const typed = (number) => ({ register: 'SUSPENSION', recordKind: 'CASE', requestKey: `m2-0810-${uniq()}`, crimeId: crime, severity: 'NGHIEM_TRONG', occurredOn: '2020-10-10', content: marks.content, decisionNumber: number, decisionDate: '2026-12-01', assignedTeamId: L.TEAMS.t1.id, accused: [{ fullName: marks.accused, birthYear: 1985 }] });
      const step = async (name, promise) => {
        const r = await promise;
        s.check(`${name}: done`, ok2xx(r), said(r));
        return r;
      };
      const create = async (name) => {
        const r = await step(name, ctx.call('tt1', 'POST', '/stay-register/entries', typed(`810-${uniq()}/QĐ`)));
        return data(r).entry?.id ?? data(r).id;
      };
      const post = async (who, id, url, body = {}) => ctx.call(who, 'POST', `/stay-register/entries/${id}/${url}`, { expectedUpdatedAt: await stampOf(ctx, id), ...body });
      const caseOf = (label) => M.fixture(ctx.pg, (S) => S.legalCase(ctx.pg, `VA-0810-${label}-${uniq()}`, { severity: 'NGHIEM_TRONG', occurredOn: '2020-10-10' }));

      const main = await create('create');
      if (!main) return;
      await step('edit', ctx.call('tt1', 'PATCH', `/stay-register/entries/${main}`, { expectedUpdatedAt: await stampOf(ctx, main), note: 'ghi chú kiểm toán' }));
      const conclusionId = (await ctx.q.one(`SELECT id FROM directories WHERE type = 'STAY_REVIEW_CONCLUSION' ORDER BY code LIMIT 1`)).id;
      await step('record a review', post('tt1', main, 'reviews', { reviewedOn: '2026-12-10', period: 'MONTH', conclusionId, content: 'Đã rà soát' }));
      await step('manual change of the limitation day', post('tt1', main, 'limitation/manual', { endsOn: '2031-01-01', reason: 'theo quyết định mới của cơ quan' }));
      await step('attach to a case', post('tt1', main, 'attach', { recordId: await caseOf('A') }));
      const targetCase = await caseOf('M');
      const target = await M.fixture(ctx.pg, (S) => S.entry(ctx.pg, `M2-0810T-${uniq()}`, { case: targetCase, previous: 'DANG_DIEU_TRA', severity: 'NGHIEM_TRONG', occurredOn: '2020-10-10', D: '2030-10-10' }));
      const merged = await create('create the entry to be merged');
      await step('merge', post('tt1', merged, 'merge', { recordId: targetCase, targetExpectedUpdatedAt: await stampOf(ctx, target) }));
      await step('un-merge', post('tt1', merged, 'unmerge', { reason: 'gộp nhầm' }));
      await step('restore', post('tt1', main, 'restore', { restoreDecisionNumber: '810/QĐ-PH', restoreDecisionDate: '2026-12-10', restoreBasis: 'đã bắt được đối tượng', restoreResult: 'DANG_DIEU_TRA_XAC_MINH' }));
      await step('archive', post('tt1', main, 'archive'));
      await step('take back from the archive', post('tt1', main, 'unarchive'));
      const expired = await linked(ctx, 'M2-0810E', { severity: 'IT_NGHIEM_TRONG', occurredOn: '2019-01-01', D: '2024-01-01' });
      await step('recognise the expiry of another entry', post('tt1', expired.entry.id, 'recognise-expiry', { decisionNumber: '810/QĐ-HTH', decisionDate: '2026-12-10', result: 'TDC_HET_THOI_HIEU' }));
      const pv = await C.moreShared.preview(ctx, 'tt1', await C.moreShared.workbook(`A${uniq()}-`, 1), 'm2-0810.xlsx');
      await step('import one Excel row', C.moreShared.confirm(ctx, 'tt1', pv.data?.previewId));
      const full = await fetch(`${ctx.base}/stay-register/export/full?register=SUSPENSION&recordKind=CASE`, { headers: { Authorization: `Bearer ${ctx.tk.tt1}` } });
      await full.arrayBuffer();
      s.check('export "Đầy đủ": done', full.ok, full.status);
      const current = data(await ctx.call('qt', 'GET', '/stay-register/settings'));
      const values = Object.fromEntries(Object.entries(current).map(([k, v]) => [k, String(v)]));
      const changed = String(Number(values.HAN_HUY_PHUC_HOI_NGAY) === 8 ? 9 : 8);
      try {
        await step('change one setting', ctx.call('qt', 'PUT', '/stay-register/settings', { values: { ...values, HAN_HUY_PHUC_HOI_NGAY: changed } }));
        const other = await manualEntry(ctx, 'M2-0810x');
        await step('delete another hand entry', ctx.call('tt1', 'DELETE', `/stay-register/entries/${other.id}?expectedUpdatedAt=${encodeURIComponent(iso(other.updatedAt))}`));
        const refusedCall = await post('kq', main, 'reviews', { reviewedOn: '2026-12-10', period: 'MONTH' });
        s.check('a call of a person without the right is refused', refused(refusedCall), said(refusedCall));

        const rows = await fresh();
        const of = (action, id) => rows.filter((r) => r.action === action && (!id || r.subjectId === id));
        const one = (name, list, who = 'tt1') =>
          s.check(`${name}: exactly one audit row with the person, the time and what it is about`, list.length === 1 && list[0].userId === L.userId(who) && !!list[0].createdAt && !!(list[0].subjectId || list[0].metadata), list.map((r) => [r.action, r.subjectId]));
        for (const action of ['STAY_ENTRY_CREATED', 'STAY_ENTRY_UPDATED', 'STAY_ENTRY_REVIEWED', 'STAY_ENTRY_LIMITATION_ADJUSTED', 'STAY_ENTRY_ATTACHED', 'STAY_ENTRY_RESTORED', 'STAY_ENTRY_ARCHIVED', 'STAY_ENTRY_UNARCHIVED']) one(action, of(action, main));
        one('STAY_ENTRY_MERGED', of('STAY_ENTRY_MERGED'));
        one('STAY_ENTRY_UNMERGED', of('STAY_ENTRY_UNMERGED'));
        one('STAY_ENTRY_EXPIRY_RECORDED', of('STAY_ENTRY_EXPIRY_RECORDED', expired.entry.id));
        one('STAY_IMPORT_CONFIRMED', of('STAY_IMPORT_CONFIRMED'));
        one('STAY_ENTRIES_EXPORTED', of('STAY_ENTRIES_EXPORTED'));
        one('STAY_ENTRY_DELETED', of('STAY_ENTRY_DELETED'));
        one('the change of the setting', rows.filter((r) => String(r.metadata).includes('HAN_HUY_PHUC_HOI_NGAY')), 'qt');
        s.check('the refused call left no "done" row', rows.filter((r) => r.userId === L.userId('kq')).length === 0, rows.filter((r) => r.userId === L.userId('kq')));
        // The two strings of the DATA column, in the whole log. Not the prefix alone: another scenario names a case
        // "ZXQ-THUONG-..." and the case log keeps names.
        s.check('no audit row holds either marker string', (await ctx.q.count(`SELECT count(*) n FROM "audit_logs" WHERE strpos("metadata"::text, 'ZXQ-NOIDUNG-KIEMTRA') > 0 OR strpos("metadata"::text, 'ZXQ-BICAN') > 0`)) === 0);
        ctx.labels.entry = { 'SDC-08-10': main };
        await M.runDbAssert(s, ctx, tc.db_assert);
        await M.runAuditAssert(s, ctx, tc.audit_assert);
      } finally {
        await ctx.call('qt', 'PUT', '/stay-register/settings', { values });
      }
    },
  };

  // ── SDC-08-21: the gate of the status writers, on a temporary copy ────────────────────────────────────────────────
  const COPY = 'C:/PC02/Refs/uat-so-tdc/gate-copy';
  const GATE = 'src/stay-register/stay-status-writers.gate.spec.ts';
  function makeCopy() {
    removeCopy();
    fs.mkdirSync(COPY, { recursive: true });
    for (const name of ['src', 'prisma', 'package.json', 'tsconfig.json', 'tsconfig.build.json']) {
      const from = path.join(L.BACKEND, name);
      if (fs.existsSync(from)) fs.cpSync(from, path.join(COPY, name), { recursive: true });
    }
    fs.symlinkSync(path.join(L.BACKEND, 'node_modules'), path.join(COPY, 'node_modules'), 'junction');
  }
  function removeCopy() {
    // The link first, so that the removal of the folder can never walk into the real node_modules.
    try { fs.unlinkSync(path.join(COPY, 'node_modules')); } catch { /* no link */ }
    if (!fs.existsSync(path.join(COPY, 'node_modules'))) fs.rmSync(COPY, { recursive: true, force: true });
  }
  SC['SDC-08-21'] = {
    skipBlocks: true,
    run: async (s, ctx) => {
      s.adapter('the temporary copy is a copy of backend/src and its configuration with a link to the installed packages; "an empty folder" is the gate\'s source root pointed at one');
      makeCopy();
      const jest = (extra = []) => J.run({ db: ctx.db, cwd: COPY, args: [path.join(COPY, 'node_modules/jest/bin/jest.js'), 'stay-status-writers.gate', '--no-coverage', ...extra], env: { UAT_FAKE_NOW: undefined, NODE_OPTIONS: '--max-old-space-size=8192', FORCE_COLOR: '0' } });
      const file = (rel) => path.join(COPY, rel);
      const seeded = async (rel, change) => {
        const before = fs.readFileSync(file(rel), 'utf8');
        const after = change(before);
        if (after === before) throw new Error(`the seed did not change ${rel}`);
        fs.writeFileSync(file(rel), after);
        try {
          return await jest();
        } finally {
          fs.writeFileSync(file(rel), before);
        }
      };
      const red = (run) => run.code !== 0 && /Tests:\s+\d+ failed/.test(run.out);
      const flat = (run) => run.out.replace(/\s+/g, ' ');
      try {
        const clean = await jest();
        s.check('on the untouched copy the gate is green', clean.code === 0 && /Tests:\s+(\d+ skipped, )?\d+ passed/.test(clean.out), clean.out.slice(-700));
        for (const [model, table] of [['incident', 'incidents'], ['case', 'cases']]) {
          const m = new RegExp(`status write sites of ${table}: (\\d+) found, (\\d+) pinned`).exec(clean.out);
          s.check(`it prints the number of status writes of ${model}s: above 0 and equal to the pinned number`, !!m && Number(m[1]) > 0 && m[1] === m[2], m?.[0] ?? 'no such line');
        }
        const rogue = 'src/teams/teams.service.ts';
        for (const model of ['incident', 'case']) {
          const run = await seeded(rogue, (t) => `${t}\nexport async function zzSeed(prisma: any) {\n  await prisma.${model}.update({ where: { id: '1' }, data: { status: 'DA_GIAI_QUYET' } });\n}\n`);
          s.check(`a status write of a ${model} added to a file outside the list: red, naming the file`, red(run) && flat(run).includes('teams/teams.service.ts') && /not on the allow-list/.test(flat(run)), run.out.slice(-700));
        }
        const bulk = 'src/incidents/bulk/incidents.bulk.service.ts';
        const fn = /file: 'incidents\/bulk\/incidents\.bulk\.service\.ts',\s*fn: '([^']+)'/.exec(fs.readFileSync(file('src/stay-register/stay-status-writers.allowlist.ts'), 'utf8'))?.[1];
        const method = fn?.split('.')[1];
        const run3 = await seeded(bulk, (t) => t.replace(new RegExp(`(\\n\\s*(?:private |public |protected )?(?:async )?${method}\\([\\s\\S]*?\\)\\s*(?::[^{;=]+(?:\\{[^}]*\\}[^{;=]*)?)?\\{\\n)`), `$1    await (this as any).prisma.incident.update({ where: { id: '1' }, data: { status: 'DA_GIAI_QUYET' } });\n`));
        s.check(`one more write inside the listed ${fn}: red, naming the file with the number found and the number pinned`, red(run3) && flat(run3).includes('incidents/bulk/incidents.bulk.service.ts') && /\d+ status write site\(s\) found[^"]*?\d+ pinned/.test(flat(run3)), run3.out.slice(-900));
        fs.mkdirSync(file('empty-src'), { recursive: true });
        const run4 = await seeded(GATE, (t) => t.replace("const SRC = path.resolve(__dirname, '..');", "const SRC = path.resolve(__dirname, '../../empty-src');"));
        s.check('pointed at an empty folder: red, saying that no writer at all was found', red(run4) && /found no writer at all/.test(flat(run4)), run4.out.slice(-900));
        const own = await jest(['-t', 'seeded faults']);
        s.check('the seeded-fault cases of the gate itself run and pass', own.code === 0 && /Tests:\s+\d+ skipped, [1-9]\d* passed/.test(own.out), own.out.slice(-500));
        const again = await jest();
        s.check('with every change dropped the gate is green again', again.code === 0, again.out.slice(-500));
      } finally {
        removeCopy();
      }
    },
  };

  // ── SDC-10-01 / 10-03: the two registers at 5,000 entries (the set of gieo-du-lieu.cjs --5000) ───────────────────
  const PERF = { url: 'postgresql://postgres:postgres@127.0.0.1:5433/pc02_uat_so_tdc_perf', name: 'pc02_uat_so_tdc_perf' };
  const PERF_PORT = 3104;
  async function perfSession(ctx, who) {
    const password = L.readAccounts(PERF.name).password;
    const client = L.api(ctx.perf.base);
    const res = await client.login(`m73_${who}`, password);
    if (!res.token) throw new Error(`m73_${who} cannot sign in on ${PERF.name} (HTTP ${res.status})`);
    return (url) => client.call(res.token, 'GET', url);
  }
  async function perfServer(ctx) {
    if (!ctx.perf) {
      ctx.perf = await J.server({ db: PERF, port: PERF_PORT, name: 'perf' });
      ctx.cleanups.push(() => ctx.perf.stop());
    }
    return ctx.perf;
  }
  const perfSql = async (sql) => {
    const pg = await L.connect(PERF.url);
    try {
      await pg.query(sql);
    } finally {
      await pg.end();
    }
  };
  const PERF_UNDO = `DELETE FROM "user_teams" WHERE "teamId" = 'm73-t2' AND "userId" = (SELECT "id" FROM "users" WHERE "username" = 'm73_tt1')`;
  const perfCount = async () => {
    const pg = await L.connect(PERF.url);
    try {
      return { n: (await pg.query(`SELECT count(*)::int AS n FROM "stay_entries"`)).rows[0].n, sample: (await pg.query(`SELECT "code", "recordKind"::text AS "recordKind", to_char("limitationEndsOn", 'YYYY-MM-DD') AS d FROM "stay_entries" WHERE "register" = 'SUSPENSION' AND "status" = 'ACTIVE' AND "archivedAt" IS NULL AND "limitationEndsOn" IS NOT NULL ORDER BY md5("id") LIMIT 50`)).rows };
    } finally {
      await pg.end();
    }
  };

  SC['SDC-10-01'] = {
    skipBlocks: true,
    runs: ['perf_budget'],
    run: async (s, ctx, tc) => {
      s.adapter('the set of 5,000 is the database of Task 104 (gieo-du-lieu.cjs --5000), its account m73_tt1 stands for tt1, the server runs from source instead of a build');
      await perfServer(ctx);
      // Precondition "tt1 sees at least 2,000 entries": the officer of that database leads one team, which holds 1,938.
      s.adapter('m73_tt1 leads one team of 1,938 entries there: it was added to the second team for the measure, so that the precondition of 2,000 visible entries holds');
      await perfSql(`INSERT INTO "user_teams" ("userId", "teamId", "isLeader") SELECT "id", 'm73-t2', true FROM "users" WHERE "username" = 'm73_tt1' ON CONFLICT DO NOTHING`);
      ctx.cleanups.push(() => void perfSql(PERF_UNDO).catch(() => {}));
      const get = await perfSession(ctx, 'tt1');
      const held = (await perfCount()).n;
      s.check('the database holds at least 5,000 entries', held >= 5000, held);
      const totals = [];
      for (const [register, recordKind] of [['SUSPENSION', 'INCIDENT'], ['SUSPENSION', 'CASE'], ['DISCONTINUATION', 'CASE']]) {
        const r = await get(`/stay-register/entries?register=${register}&recordKind=${recordKind}&page=1`);
        totals.push(Number(data(r).total ?? data(r).meta?.total ?? 0));
      }
      s.check('tt1 sees at least 2,000 entries', totals.reduce((a, b) => a + b, 0) >= 2000, totals);
      const os = require('node:os');
      const report = { at: new Date().toISOString(), machine: { cpu: os.cpus()[0].model, cores: os.cpus().length, ramGB: Math.round(os.totalmem() / 1e9), platform: os.release() }, entries: held, visible: totals, measures: [] };
      const budget = tc.perf_budget;
      for (const spec of [budget, ...(budget.also ?? [])]) {
        const url = spec.url.replace(/^\/api\/v1/, '');
        const list = !/list-stats/.test(url);
        for (let i = 0; i < spec.warmup; i += 1) await get(url);
        const ms = [];
        let failed = 0;
        let short = 0;
        for (let i = 0; i < spec.sample; i += 1) {
          const from = performance.now();
          const r = await get(url);
          ms.push(Math.round(performance.now() - from));
          if (!ok2xx(r)) failed += 1;
          else if (list && (data(r).items ?? []).length !== 20) short += 1;
        }
        const third = [...ms].sort((a, b) => b - a)[2];
        const name = list ? 'the list' : 'the cards';
        report.measures.push({ name, url, thirdSlowestMs: third, ms });
        console.log(`    ${name}: third slowest of ${spec.sample} = ${third} ms`);
        s.check(`${name}: the third slowest of ${spec.sample} calls is at most 1,000 ms`, third <= 1000, `${third} ms`);
        s.check(`${name}: every call answers${list ? ' 20 rows' : ''}`, failed === 0 && short === 0, { failed, short });
      }
      fs.mkdirSync(J.LOG_DIR, { recursive: true });
      fs.writeFileSync(path.join(J.LOG_DIR, 'perf-1001.json'), JSON.stringify(report, null, 1));
      await perfSql(PERF_UNDO);
    },
  };

  /** BR-10 with the default thresholds 12 / 6 / 3: the mark of X months is D taken back X calendar months, clamped. */
  function levelOn(D, today) {
    const [y, m, day] = D.split('-').map(Number);
    const mark = (n) => {
      const first = new Date(Date.UTC(y, m - 1 - n, 1));
      const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
      return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(day, last))).toISOString().slice(0, 10);
    };
    if (today > D) return 'EXPIRED';
    if (today >= mark(3)) return 'RED';
    if (today >= mark(6)) return 'YELLOW';
    return today >= mark(12) ? 'GREEN' : 'NONE';
  }
  SC['SDC-10-03'] = {
    skipBlocks: true,
    run: async (s, ctx) => {
      s.adapter('the run of the calculator over 5,000 entries and its time are the performance spec on PostgreSQL (stay-performance.database.spec.ts, "bell calculator"), since the job has no door; the levels and the cards are read over HTTP on the database of Task 104 as its administrator m73_qt (m73_ld leads one team only there, the leader of the scenario sees every unit)');
      const spec = await J.run({ db: PERF, cwd: L.BACKEND, args: [path.join(L.BACKEND, 'node_modules/jest/bin/jest.js'), 'stay-performance.database', '-t', 'bell calculator', '--no-coverage', '--runInBand'], env: { DYN_REPORTS_DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5433/pc02_dynamic_reports_test', UAT_FAKE_NOW: undefined, FORCE_COLOR: '0', NODE_OPTIONS: '--max-old-space-size=8192' }, timeoutMs: 900_000 });
      const passed = Number(/Tests:[^\n]*?(\d+) passed/.exec(spec.out)?.[1] ?? 0);
      s.check('one run over 5,000 entries ends within 60 s and tells each person once (the two cases of the spec)', spec.code === 0 && passed >= 2, spec.out.slice(-1200));
      await perfServer(ctx);
      const get = await perfSession(ctx, 'qt');
      const { sample } = await perfCount();
      const wrong = [];
      for (const e of sample) {
        const r = await get(`/stay-register/entries?register=SUSPENSION&recordKind=${e.recordKind}&tk=${encodeURIComponent(`ma~${e.code}`)}`);
        const row = (data(r).items ?? []).find((x) => x.code === e.code);
        const want = levelOn(e.d, '2026-12-11');
        const got = row?.alert?.level ?? 'NONE';
        if (!row || got !== want) wrong.push([e.code, e.d, want, row ? got : 'not listed']);
      }
      s.check('50 sampled entries show the level of BR-10 for their day of limitation', sample.length === 50 && wrong.length === 0, wrong.slice(0, 8));
      for (const recordKind of ['INCIDENT', 'CASE']) {
        const stats = data(await get(`/stay-register/entries/list-stats?register=SUSPENSION&recordKind=${recordKind}`));
        const levelCards = (stats.cards ?? []).filter((c) => c.filter?.alertLevel);
        s.check(`${recordKind}: there are cards by level`, levelCards.length > 0, (stats.cards ?? []).map((c) => c.key));
        for (const card of levelCards) {
          const query = new URLSearchParams({ register: 'SUSPENSION', recordKind });
          for (const [k, v] of Object.entries(card.filter)) for (const one of [v].flat()) query.append(k, String(one));
          const client = L.api(ctx.perf.base);
          const token = (await client.login('m73_qt', L.readAccounts(PERF.name).password)).token;
          const res = await fetch(`${ctx.perf.base}/stay-register/export/list?${query}`, { headers: { Authorization: `Bearer ${token}` } });
          const ExcelJS = L.fromBackend('exceljs');
          const book = new ExcelJS.Workbook();
          if (res.ok) await book.xlsx.load(Buffer.from(await res.arrayBuffer()));
          let rows = 0;
          book.worksheets[0]?.eachRow((row) => {
            if (/TDC-\d{4}-\d+/.test(JSON.stringify(row.values))) rows += 1;
          });
          s.check(`${recordKind}: the card "${card.key}" (${card.count}) equals the rows of the export under its filter`, res.ok && rows === card.count, [res.status, rows, card.count]);
        }
      }
    },
  };

};
