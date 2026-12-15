/**
 * The scripted scenarios, examples and the release step of the milestone-2 HTTP UAT (see workflow-m2.cjs).
 *
 * A scenario handler is `{ prep?, run?, partial?, needsClock?, skipBlocks? }`:
 *   prep(ctx, s)    makes the records the scenario's text names (labels such as R-K, VV-T2) and returns { entry: {...}, ... }
 *   run(s, ctx, tc) the calls and the checks; `s.check(name, ok, detail)`; `s.adapter(why)` when a screen read was done by SQL
 *   partial         text: the scenario also has a screen half that only browser.cjs can show
 * The `access`, `db_assert` and `audit_assert` blocks of the scenario run after it (m2-lib.cjs).
 *
 * EVERY EXPECTED VALUE below is copied from the scenario text, the SPEC example table or `_bo-du-lieu-mau.md`.
 */
const fs = require('node:fs');
const path = require('node:path');
const L = require('./lib.cjs');
const M = require('./m2-lib.cjs');

const REASON = 'CHUA_CO_KET_QUA_GIAM_DINH';
const { ok2xx, said } = M;
const iso = (d) => new Date(d).toISOString();

/** Suspension body of SDC-03-01 (the data column of the scenario). */
const suspendBody = (over = {}) => ({
  status: 'TAM_DINH_CHI',
  decisionNumber: '145/QĐ-TĐC',
  decisionDate: '2026-12-10',
  lyDoTamDinhChiVuViec: [REASON],
  legalBasisClause: 'điểm a khoản 1 Điều 148 BLTTHS',
  legalBasisContent: 'chưa xác định được đối tượng',
  capDoToiPham: 'NGHIEM_TRONG',
  ngayXayRa: '2018-03-08',
  ...over,
});

// ── drivers shared by several scenarios ───────────────────────────────────────────────────────────────────────────
let TAG = null;
/** A short tag that is new on every run, so a second run on the same database never meets its own records. */
let SEQ = 0;
const uniq = () => tag() + (++SEQ).toString(36).toUpperCase();
const tag = () => (TAG ??= Date.now().toString(36).slice(-5).toUpperCase());

/** A fresh incident of T1 (officer cb1) with no register entry. */
async function newIncident(ctx, name, over = {}) {
  const code = `VV-${name}-${uniq()}`;
  const theft = (await ctx.q.one(`SELECT "id" FROM "crimes" WHERE "articleNo" = 173 LIMIT 1`)).id;
  await M.fixture(ctx.pg, (S) => S.incident(ctx.pg, code, { crimeId: theft, status: 'DANG_XAC_MINH', receivedOn: '2026-02-02', ...over }));
  return code;
}

/** `PATCH /incidents/:id/status` as `who`. */
async function setStatus(ctx, who, code, body) {
  const inc = await ctx.q.incident(code);
  return ctx.call(who, 'PATCH', `/incidents/${inc.id}/status`, body);
}

const stamp = async (ctx, entry) => iso((await ctx.q.entryById(entry.id)).updatedAt);

/** What an entry holds that the scenarios read, from the database (the oracle reads rows, never the product's answer). */
const entryRow = (ctx, id) => ctx.q.entryById(id);

// ── the named set and the extra labels that only scenarios name ───────────────────────────────────────────────────
/** Labels of the scenarios that `seed.cjs` does not write: R-K (never linked), R-E (merged), VV-T2 (incident of T2). Idempotent. */
async function prepareBase(ctx) {
  const { q, pg } = ctx;
  if (!(await q.entryById('uat-e-R-DO-1'))) throw new Error('the named set of _bo-du-lieu-mau.md is not on this database: run seed.cjs first');
  await M.fixture(pg, async (S) => {
    if (!(await q.entryById('uat-e-R-K'))) await S.entry(pg, 'R-K', { kind: 'INCIDENT', source: 'MANUAL', decisionNumber: '77/QĐ-K', decisionDate: '2026-03-03' });
    if (!(await q.one(`SELECT 1 AS n FROM "incidents" WHERE "code" = 'VV-T2'`))) await S.incident(pg, 'VV-T2', { team: 't2', officer: 'cb2' });
    if (!(await q.entryById('uat-e-R-E'))) await S.linked(pg, 'R-E', { status: 'MERGED', mergedInto: 'uat-e-R-DO-1' });
  });
  const made = await require('./m2-files.cjs').ensureFiles(pg, M.EXCEL_DIR);
  console.log(`Excel files of the sample set written to ${made.dir}: ${made.names.join(', ')}`);
}

let FAULT = null;
/**
 * A seeded fault: one fact of the named set is broken, so the invariants the blocks assert must go red. The scenarios
 * that run on the broken entry may write to it (a wrongly open door is exactly what they find), so the whole row, its
 * history rows and its audit rows are taken before and put back after.
 */
async function seedFault(ctx) {
  const id = 'uat-e-R-DO-1';
  const row = await ctx.pg.query(`SELECT * FROM "stay_entries" WHERE "id" = $1`, [id]);
  const changes = (await ctx.pg.query(`SELECT "id" FROM "stay_entry_changes" WHERE "entryId" = $1`, [id])).rows.map((r) => r.id);
  const audits = (await ctx.pg.query(`SELECT "id" FROM "audit_logs" WHERE "subjectId" = $1`, [id])).rows.map((r) => r.id);
  FAULT = { id, row: row.rows[0], changes, audits };
  await ctx.pg.query(`UPDATE "stay_entries" SET "status" = 'RESTORED' WHERE "id" = $1`, [id]);
  console.log('SEEDED FAULT: R-DO-1 set to RESTORED; the run must end red');
}
async function undoFault(ctx) {
  if (!FAULT) return;
  const { id, row, changes, audits } = FAULT;
  await ctx.pg.query(`DELETE FROM "stay_entry_changes" WHERE "entryId" = $1 AND NOT ("id" = ANY($2))`, [id, changes]);
  await ctx.pg.query(`DELETE FROM "audit_logs" WHERE "subjectId" = $1 AND NOT ("id" = ANY($2))`, [id, audits]);
  const cols = Object.keys(row).filter((c) => c !== 'id');
  // enum and array columns come back as strings: cast through text on the way in
  const sets = cols.map((c, i) => `"${c}" = $${i + 2}`).join(', ');
  await ctx.pg.query(`UPDATE "stay_entries" SET ${sets} WHERE "id" = $1`, [id, ...cols.map((c) => row[c])]);
  FAULT = null;
}


// ── small readers over the database ───────────────────────────────────────────────────────────────────────────────
const refused = (r) => r.status >= 400 && r.status < 500;
const arrows = (rows) => rows.map((r) => `${r.f}>${r.t}`);
const dayOf = async (ctx, table, column, id) => (await ctx.q.one(`SELECT to_char("${column}", 'YYYY-MM-DD') AS d FROM "${table}" WHERE "id" = $1`, [id]))?.d ?? null;
const statusOf = async (ctx, code) => (await ctx.q.incident(code)).status;
/** Status history of an incident, oldest first, with the instant in milliseconds. */
const historyMs = (ctx, incidentId) =>
  ctx.q.many(
    `SELECT "fromStatus"::text AS f, "toStatus"::text AS t, round(extract(epoch FROM "createdAt") * 1000)::bigint::text AS ms
       FROM "incident_status_history" WHERE "incidentId" = $1 ORDER BY "createdAt", "id"`,
    [incidentId],
  );
const messageOf = (r) => String(r.body?.error?.message ?? r.body?.message ?? '') + ' ' + String(r.body?.error?.code ?? '');
const codeOf = (r) => r.body?.error?.code ?? r.body?.code ?? '';

/**
 * The words a person reads for a refusal: the message of the answer when it is a sentence, else the sentence the
 * Vietnamese catalogue of the screen holds for its code (the register answers with codes).
 */
function wordsOf(r) {
  const code = codeOf(r);
  const message = String(r.body?.error?.message ?? r.body?.message ?? '');
  if (message && message !== code) return { code, text: message, fromCatalogue: false };
  const catalogue = fs.readFileSync(path.join(L.ROOT, 'frontend/src/locales/stayRegister.vi.ts'), 'utf8');
  const found = code ? new RegExp(`\\n\\s*${code}:\\s*(['"\`])([^\\n]*?)\\1,?\\r?\\n`).exec(catalogue) : null;
  return { code, text: found?.[2] ?? '', fromCatalogue: true };
}
/** Refused (4xx) AND the person reads what the scenario says they read. */
function says(s, name, r, pattern) {
  const words = wordsOf(r);
  if (words.fromCatalogue) s.adapter('refusal sentences are read from the Vietnamese catalogue of the code the server sends');
  return s.check(`${name}: refused, the words match ${pattern} (${words.code})`, refused(r) && pattern.test(words.text), [r.status, words.code, words.text]);
}

/** A suspended incident of T1 with its entry in force (the "có" rows of the sample file); both are this scenario's own. */
async function linked(ctx, label, entryOpts = {}, record = {}) {
  const code = `VV-${label}-${uniq()}`;
  const entryId = await M.fixture(ctx.pg, (S) => S.linked(ctx.pg, `${label}-${uniq()}`, { previous: 'DANG_XAC_MINH', D: '2030-01-01', ...entryOpts }, { code, history: entryOpts.previous ?? 'DANG_XAC_MINH', ...record }));
  const entry = await ctx.q.entryById(entryId);
  return { code, entry, incident: await ctx.q.incident(code) };
}

/** `POST /stay-register/entries/:id/restore` with the data of the scenario. */
async function restoreEntry(ctx, who, id, over = {}) {
  const e = await ctx.q.entryById(id);
  return ctx.call(who, 'POST', `/stay-register/entries/${id}/restore`, {
    expectedUpdatedAt: iso(e.updatedAt),
    restoreDecisionNumber: '12/QĐ-PH',
    restoreDecisionDate: '2026-12-10',
    restoreBasis: 'đã bắt được đối tượng',
    restoreResult: e.recordKind === 'CASE' ? 'DANG_DIEU_TRA_XAC_MINH' : 'DANG_XAC_MINH',
    ...over,
  });
}
const undo = async (ctx, who, id, kind, reason) => {
  const e = await ctx.q.entryById(id);
  return ctx.call(who, 'POST', `/stay-register/entries/${id}/${kind}`, { expectedUpdatedAt: iso(e.updatedAt), reason });
};

// ── flows used by a scenario AND by an example of SPEC section 11 ─────────────────────────────────────────────────────
/** SDC-03-01 / V-01: cb1 suspends an incident under verification. Returns { code, entry }. */
async function flowSuspend(s, ctx) {
  const code = await newIncident(ctx, 'M2-0301');
  const before = await ctx.q.incident(code);
  const res = await setStatus(ctx, 'cb1', code, suspendBody());
  s.check('the suspension command succeeds', ok2xx(res), said(res));
  s.check('the incident is "Tạm đình chỉ"', (await statusOf(ctx, code)) === 'TAM_DINH_CHI', await statusOf(ctx, code));
  const entries = await ctx.q.entriesOfIncident(code);
  const e = entries[0] ?? {};
  s.check('the register holds exactly one entry of the incident, in force', entries.length === 1 && e.status === 'ACTIVE', entries.map((x) => x.status));
  s.check('source "Từ Vụ việc", status before "Đang xác minh", "Lần thứ 1"', e.source === 'FROM_INCIDENT' && e.previousStatus === 'DANG_XAC_MINH' && Number(e.sequenceNo) === 1, [e.source, e.previousStatus, e.sequenceNo]);
  s.check('code TDC-2026-NNNNN', /^TDC-2026-\d{5}$/.test(e.code ?? ''), e.code);
  s.check('decision number "145/QĐ-TĐC", decision day 10/12/2026', e.decisionNumber === '145/QĐ-TĐC' && (await dayOf(ctx, 'stay_entries', 'decisionDate', e.id)) === '2026-12-10', [e.decisionNumber]);
  s.check('unit T1, officer cb1', e.assignedTeamId === L.TEAMS.t1.id && e.custodyOfficerId === L.userId('cb1'), [e.assignedTeamId, e.custodyOfficerId]);
  s.check('the reason, the basis and the classification typed are on the entry', JSON.stringify(e.reasonCodes) === JSON.stringify([REASON]) && e.legalBasisClause === 'điểm a khoản 1 Điều 148 BLTTHS' && e.legalBasisContent === 'chưa xác định được đối tượng' && e.severity === 'NGHIEM_TRONG', [e.reasonCodes, e.legalBasisClause, e.legalBasisContent, e.severity]);
  s.check('limitation day 08/03/2028 (Nghiêm trọng, occurred 08/03/2018)', e.d === '2028-03-08' || (await dayOf(ctx, 'stay_entries', 'limitationEndsOn', e.id)) === '2028-03-08', [e.d]);
  const history = await historyMs(ctx, before.id);
  s.check('the status history has "Đang xác minh" to "Tạm đình chỉ"', arrows(history).includes('DANG_XAC_MINH>TAM_DINH_CHI'), arrows(history));
  return { code, entry: e, incident: before };
}

/** SDC-04-01 / V-02: restore the entry of a suspended incident. */
async function flowRestore(s, ctx) {
  const { code, entry, incident } = await linked(ctx, 'M2-0401', { severity: 'NGHIEM_TRONG', occurredOn: '2017-02-14', D: '2027-02-14' });
  const res = await restoreEntry(ctx, 'cb1', entry.id, { restoreDecisionNumber: '12/QĐ-PH', restoreDecisionDate: '2026-12-10', restoreResult: 'DANG_XAC_MINH' });
  s.check('the restore command succeeds', ok2xx(res), said(res));
  s.check('the incident is back to "Đang xác minh"', (await statusOf(ctx, code)) === 'DANG_XAC_MINH', await statusOf(ctx, code));
  const rows = (await historyMs(ctx, incident.id)).filter((r) => r.f === 'TAM_DINH_CHI' || r.f === 'PHUC_HOI_NGUON_TIN');
  const last = rows.slice(-2);
  s.check('two new history rows: "Tạm đình chỉ" to "Phục hồi nguồn tin", then to "Đang xác minh"', JSON.stringify(arrows(last)) === JSON.stringify(['TAM_DINH_CHI>PHUC_HOI_NGUON_TIN', 'PHUC_HOI_NGUON_TIN>DANG_XAC_MINH']), arrows(rows));
  s.check('exactly 1 millisecond apart', last.length === 2 && Number(last[1].ms) - Number(last[0].ms) === 1, last);
  const after = await ctx.q.entryById(entry.id);
  s.check('the entry is "Đã phục hồi" with the decision "12/QĐ-PH"', after.status === 'RESTORED' && after.restoreDecisionNumber === '12/QĐ-PH', [after.status, after.restoreDecisionNumber]);
  const inc = await ctx.q.incident(code);
  s.check('new deadline = restore decision day 10/12/2026 + 30 days = 09/01/2027 (rule THOI_HAN_PHUC_HOI)', (await dayOf(ctx, 'incidents', 'deadline', inc.id)) === '2027-01-09', await dayOf(ctx, 'incidents', 'deadline', inc.id));
  return { code, entry: after, incident: inc };
}

/** SDC-03-20 / V-03: a second suspension of an incident that was restored. */
async function flowSecond(s, ctx) {
  const code = await newIncident(ctx, 'M2-0320');
  const inc0 = await ctx.q.incident(code);
  const first = await setStatus(ctx, 'cb1', code, suspendBody());
  const e1 = (await ctx.q.entriesOfIncident(code))[0];
  const back = e1 ? await restoreEntry(ctx, 'cb1', e1.id, { restoreDecisionNumber: '02/QĐ-PH', restoreDecisionDate: '2026-12-10' }) : first;
  s.check('precondition: suspended, then restored with "02/QĐ-PH"', ok2xx(first) && ok2xx(back) && (await statusOf(ctx, code)) === 'DANG_XAC_MINH', [said(first), said(back)]);
  const frozen = await ctx.q.entryById(e1.id);
  const second = await setStatus(ctx, 'cb1', code, suspendBody({ decisionNumber: '201/QĐ-TĐC', decisionDate: '2026-12-11' }));
  s.check('the second suspension succeeds', ok2xx(second), said(second));
  const entries = await ctx.q.entriesOfIncident(code);
  s.check('two entries of the incident', entries.length === 2, entries.map((x) => x.status));
  const old = entries.find((x) => x.id === e1.id);
  const fresh = entries.find((x) => x.id !== e1.id);
  s.check('the old one is "Đã phục hồi", "Lần thứ 1"', old?.status === 'RESTORED' && Number(old.sequenceNo) === 1, old);
  const cells = (row) => JSON.stringify(Object.fromEntries(Object.entries(row ?? {}).filter(([k]) => k !== 'updatedAt')));
  const now = await ctx.q.entryById(e1.id);
  s.check('every cell of the old entry is as it was copied before the second suspension', cells(now) === cells(frozen), [cells(frozen).slice(0, 250), cells(now).slice(0, 250)]);
  s.check('the new one is "Đang hiệu lực", "Lần thứ 2", another code', fresh?.status === 'ACTIVE' && Number(fresh.sequenceNo) === 2 && fresh.code !== old.code, fresh);
  const inc = await ctx.q.incident(code);
  s.check('the suspension count of the incident is 2', Number(inc.soLanTamDinhChiVV) === 2, inc.soLanTamDinhChiVV);
  s.check('the decision number and day on the incident are those of the second time', inc.soQuyetDinhTamDinhChiVV === '201/QĐ-TĐC' && (await dayOf(ctx, 'incidents', 'ngayTamDinhChiVV', inc.id)) === '2026-12-11', [inc.soQuyetDinhTamDinhChiVV, await dayOf(ctx, 'incidents', 'ngayTamDinhChiVV', inc.id)]);
}

module.exports = {
  suspendBody, tag, newIncident, setStatus, stamp, entryRow, prepareBase, seedFault, undoFault, REASON, iso, ok2xx, said, L, M,
  refused, arrows, dayOf, statusOf, historyMs, messageOf, linked, restoreEntry, undo, flowSuspend, flowRestore, flowSecond,
  SCENARIOS: {},
  EXAMPLES: [],
  NOT_RUNNABLE: {},
  BLOCK_NOT_RUN: {
    idempotency: 'the block needs a preview id of the scenario; not built in this pass',
    perf_budget: 'the budget is measured at 5,000 entries by do-hieu-nang.cjs (Task 104); this database holds about 700',
  },
  releaseRule: (s, ctx) => releaseRule(s, ctx),
};

// ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// Scenarios and examples. Each block names the scenario; the expected values are its text.
// ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const X = module.exports;
const SC = X.SCENARIOS;
const SCREEN = 'the screen half (buttons, dialog sentences, toasts, cards) is for browser.cjs';

SC['SDC-03-01'] = { partial: SCREEN, run: async (s, ctx) => { s.adapter('the dialog was replaced by the same PATCH the dialog sends; the register and history were read by SQL'); await flowSuspend(s, ctx); } };
SC['SDC-04-01'] = { partial: SCREEN, run: async (s, ctx) => { s.adapter('the dialog was replaced by the restore command; history and entry were read by SQL'); await flowRestore(s, ctx); } };
SC['SDC-03-20'] = { partial: SCREEN, run: async (s, ctx) => { s.adapter('the two dialogs were replaced by commands; entries were read by SQL'); await flowSecond(s, ctx); } };

SC['SDC-03-18'] = {
  partial: 'the open form and the Báo cáo TĐC row are screens; the stored values are checked here',
  run: async (s, ctx) => {
    s.adapter('the form and the register entry were read by SQL instead of the screens');
    const { entry, code } = await flowSuspend(s, ctx);
    const inc = await ctx.q.incident(code);
    const day = (table, col, id) => dayOf(ctx, table, col, id);
    s.check('the incident holds "145/QĐ-TĐC", 10/12/2026, count 1, limitation 08/03/2028', inc.soQuyetDinhTamDinhChiVV === '145/QĐ-TĐC' && (await day('incidents', 'ngayTamDinhChiVV', inc.id)) === '2026-12-10' && Number(inc.soLanTamDinhChiVV) === 1 && (await day('incidents', 'ngayHetThoiHieuVV', inc.id)) === '2028-03-08', [inc.soQuyetDinhTamDinhChiVV, inc.soLanTamDinhChiVV]);
    s.check('reason and basis are the ones typed', String(inc.lyDoTamDinhChiVuViec ?? '').replace(/[{}]/g, '') === REASON && String(inc.canCuTamDinhChi ?? '').includes('điểm a khoản 1 Điều 148 BLTTHS'), [inc.lyDoTamDinhChiVuViec, inc.canCuTamDinhChi]);
    s.check('the six values equal those of the register entry', inc.soQuyetDinhTamDinhChiVV === entry.decisionNumber && (await day('incidents', 'ngayHetThoiHieuVV', inc.id)) === (await day('stay_entries', 'limitationEndsOn', entry.id)), [entry.decisionNumber]);
  },
};

SC['SDC-04-02'] = {
  partial: SCREEN,
  run: async (s, ctx) => {
    s.adapter('the dialog was replaced by the restore command; history read by SQL');
    const { code, entry, incident } = await linked(ctx, 'M2-0402', { severity: 'IT_NGHIEM_TRONG', occurredOn: '2022-01-20', D: '2027-01-20', previous: 'DA_PHAN_CONG' });
    const res = await restoreEntry(ctx, 'cb1', entry.id, { restoreDecisionNumber: '13/QĐ-PH' });
    s.check('the restore command succeeds', ok2xx(res), said(res));
    const inc = await ctx.q.incident(code);
    s.check('the incident is "Đã phân công", investigator still cb1', inc.status === 'DA_PHAN_CONG' && inc.investigatorId === L.userId('cb1'), [inc.status, inc.investigatorId]);
    const rows = (await historyMs(ctx, incident.id)).slice(-2);
    s.check('two history rows 1 ms apart: to "Phục hồi nguồn tin", then to "Đã phân công"', JSON.stringify(arrows(rows)) === JSON.stringify(['TAM_DINH_CHI>PHUC_HOI_NGUON_TIN', 'PHUC_HOI_NGUON_TIN>DA_PHAN_CONG']) && Number(rows[1].ms) - Number(rows[0].ms) === 1, rows);
    s.check('the entry is "Đã phục hồi"', (await ctx.q.entryById(entry.id)).status === 'RESTORED');
  },
};

SC['SDC-04-03'] = {
  partial: SCREEN,
  run: async (s, ctx) => {
    s.adapter('the four dialogs were replaced by restore commands by tt1; incident statuses read by SQL');
    const cases = [
      ['a', 'QUA_HAN', 'cb1', 'DA_PHAN_CONG'],
      ['b', 'QUA_HAN', null, 'DANG_XAC_MINH'],
      ['c', 'PHUC_HOI_NGUON_TIN', 'cb1', 'DA_PHAN_CONG'],
      ['d', 'PHUC_HOI_NGUON_TIN', null, 'DANG_XAC_MINH'],
    ];
    for (const [i, [name, previous, officer, want]] of cases.entries()) {
      const f = await linked(ctx, `M2-0403${name}`, { previous, officer }, { officer });
      const res = await restoreEntry(ctx, 'tt1', f.entry.id, { restoreDecisionNumber: `${14 + i}/QĐ-PH` });
      s.check(`(${name}) status before ${previous}, ${officer ? 'with' : 'without'} an investigator: restore succeeds and the incident is "${want}"`, ok2xx(res) && (await statusOf(ctx, f.code)) === want, [said(res), await statusOf(ctx, f.code)]);
    }
  },
};

SC['SDC-04-04'] = {
  partial: 'the Báo cáo TĐC rows (step 3) are a screen; the incident cells are checked here',
  run: async (s, ctx) => {
    s.adapter('the incident forms were read by SQL');
    const x = await linked(ctx, 'M2-0404X', { D: '2030-01-01', decisionDate: '2026-10-15' }, {});
    const y = await linked(ctx, 'M2-0404Y', { D: '2030-01-01', decisionDate: '2026-10-15' }, {});
    const rx = await restoreEntry(ctx, 'cb1', x.entry.id, { restoreDecisionNumber: '18/QĐ-PH', restoreDecisionDate: '2026-11-15', restoreResult: 'QUYET_DINH_KHOI_TO' });
    const ry = await restoreEntry(ctx, 'cb1', y.entry.id, { restoreDecisionNumber: '19/QĐ-PH', restoreDecisionDate: '2026-12-05', restoreResult: 'CHUYEN_CO_QUAN_KHAC' });
    s.check('both restores succeed', ok2xx(rx) && ok2xx(ry), [said(rx), said(ry)]);
    const ix = await ctx.q.incident(x.code);
    const iy = await ctx.q.incident(y.code);
    s.check('X: deadline 15/12/2026 (15/11/2026 + 30 days)', (await dayOf(ctx, 'incidents', 'deadline', ix.id)) === '2026-12-15', await dayOf(ctx, 'incidents', 'deadline', ix.id));
    s.check('Y: deadline 04/01/2027 (05/12/2026 + 30 days, across the year), not 05/01/2027', (await dayOf(ctx, 'incidents', 'deadline', iy.id)) === '2027-01-04', await dayOf(ctx, 'incidents', 'deadline', iy.id));
    s.check('X keeps the restore number, day and result typed', ix.soQuyetDinhPhucHoiVV === '18/QĐ-PH' && (await dayOf(ctx, 'incidents', 'ngayPhucHoiVV', ix.id)) === '2026-11-15' && ix.ketQuaPhucHoiVuViec === 'QUYET_DINH_KHOI_TO', [ix.soQuyetDinhPhucHoiVV, ix.ketQuaPhucHoiVuViec]);
    s.check('Y keeps the restore number, day and result typed', iy.soQuyetDinhPhucHoiVV === '19/QĐ-PH' && (await dayOf(ctx, 'incidents', 'ngayPhucHoiVV', iy.id)) === '2026-12-05' && iy.ketQuaPhucHoiVuViec === 'CHUYEN_CO_QUAN_KHAC', [iy.soQuyetDinhPhucHoiVV, iy.ketQuaPhucHoiVuViec]);
  },
};

SC['SDC-04-16'] = {
  partial: 'the buttons of the four entries are for browser.cjs',
  run: async (s, ctx) => {
    const e = await ctx.q.entryById('uat-e-R-DO-1');
    const r = await ctx.call('cb1', 'POST', `/stay-register/entries/${e.id}/recognise-expiry`, { expectedUpdatedAt: iso(e.updatedAt), decisionNumber: '30/QĐ', decisionDate: '2026-12-10', result: 'TDC_HET_THOI_HIEU' });
    says(s, 'the direct call for R-DO-1: the entry is still within its limitation', r, /còn thời hiệu/i);
    const after = await ctx.q.entryById(e.id);
    s.check('R-DO-1 is still "Đang hiệu lực" and VV-DO-1 still "Tạm đình chỉ"', after.status === 'ACTIVE' && (await statusOf(ctx, 'VV-DO-1')) === 'TAM_DINH_CHI', [after.status]);
  },
};

SC['SDC-04-21'] = {
  partial: 'the missing button and its sentence are for browser.cjs',
  run: async (s, ctx) => {
    const actions = () => ctx.q.count(`SELECT count(*) n FROM "case_action_requests"`);
    const recordOf = (e) => ctx.q.one(e.incidentId ? `SELECT "status"::text AS status FROM "incidents" WHERE "id" = $1` : `SELECT "status"::text AS status FROM "cases" WHERE "id" = $1`, [e.incidentId ?? e.caseId]);
    for (const label of ['R-HET-1', 'R-DC-HET']) {
      const e = await ctx.q.entryById(`uat-e-${label}`);
      const [before, record] = [await actions(), await recordOf(e)];
      const r = await restoreEntry(ctx, 'tt1', e.id, { restoreDecisionNumber: '26/QĐ-PH' });
      says(s, `the direct restore of ${label}: it has expired`, r, /hết thời hiệu/i);
      const after = await ctx.q.entryById(e.id);
      s.check(`${label} is unchanged`, after.status === e.status && new Date(after.updatedAt).getTime() === new Date(e.updatedAt).getTime(), [after.status]);
      s.check(`the record of ${label} is unchanged and no legal action was opened`, (await recordOf(e))?.status === record?.status && (await actions()) === before, [record, await recordOf(e)]);
    }
  },
};

SC['SDC-04-23'] = {
  partial: 'the confirm box, the empty-reason block and the audit/history tabs are screens',
  run: async (s, ctx) => {
    s.adapter('the incident was read by SQL instead of the form');
    const { code, entry, incident } = await linked(ctx, 'M2-0423', { D: '2030-01-01' });
    const before = arrows(await historyMs(ctx, incident.id));
    const deadline = await dayOf(ctx, 'incidents', 'deadline', incident.id);
    const back = await restoreEntry(ctx, 'cb1', entry.id, { restoreDecisionNumber: '04/QĐ-PH', restoreDecisionDate: '2026-12-08' });
    s.check('precondition: restored on 08/12/2026', ok2xx(back) && (await statusOf(ctx, code)) === 'DANG_XAC_MINH', said(back));
    const empty = await undo(ctx, 'cb1', entry.id, 'undo-restore', '');
    s.check('without a reason the command is refused and nothing changes', refused(empty) && (await ctx.q.entryById(entry.id)).status === 'RESTORED', said(empty));
    const res = await undo(ctx, 'cb1', entry.id, 'undo-restore', 'nhập nhầm quyết định của vụ khác');
    s.check('the undo succeeds', ok2xx(res), said(res));
    const after = await ctx.q.incident(code);
    const e = await ctx.q.entryById(entry.id);
    s.check('the incident is back to "Tạm đình chỉ"; the entry "Đang hiệu lực" without a restore decision', after.status === 'TAM_DINH_CHI' && e.status === 'ACTIVE' && !e.restoreDecisionNumber, [after.status, e.status, e.restoreDecisionNumber]);
    s.check('the restore cells of the incident are empty again', !after.soQuyetDinhPhucHoiVV && !after.ketQuaPhucHoiVuViec, [after.soQuyetDinhPhucHoiVV, after.ketQuaPhucHoiVuViec]);
    const rows = await historyMs(ctx, incident.id);
    s.check('the two rows of the restore are gone and no reverse row was added (the history is exactly what it was before the restore)', JSON.stringify(arrows(rows)) === JSON.stringify(before), [before, arrows(rows)]);
    s.check('the restore cells of the incident: no restore day either', (await dayOf(ctx, 'incidents', 'ngayPhucHoiVV', incident.id)) === null);
    s.check(`the deadline of the incident is as before the restore (${deadline})`, (await dayOf(ctx, 'incidents', 'deadline', incident.id)) === deadline, await dayOf(ctx, 'incidents', 'deadline', incident.id));
    const changes = JSON.stringify(await ctx.q.many(`SELECT * FROM "stay_entry_changes" WHERE "entryId" = $1`, [entry.id]));
    s.check('the history of the entry keeps the undo with its reason and the person', changes.includes('nhập nhầm quyết định của vụ khác') && changes.includes(L.userId('cb1')), changes.slice(0, 250));
    s.check('exactly one "cancel restore" audit row for the entry', (await ctx.q.count(`SELECT count(*) n FROM "audit_logs" WHERE "subject" = 'SuspensionEntry' AND "subjectId" = $1 AND "action" ILIKE '%UNDO%'`, [entry.id])) === 1, 'audit rows with UNDO in their action');
  },
};

SC['SDC-04-27'] = {
  gap: "bước 4 (so báo cáo TĐC, phụ lục 1-6, gói tháng trước/sau)",
  partial: 'the report snapshots A and B (step 4) are for a later pass; history counts are checked here',
  run: async (s, ctx) => {
    s.adapter('history read by SQL');
    const { code, entry, incident } = await linked(ctx, 'M2-0427', { D: '2030-01-01' });
    const n = (await historyMs(ctx, incident.id)).length;
    const res = await restoreEntry(ctx, 'cb1', entry.id, { restoreDecisionNumber: '28/QĐ-PH', restoreBasis: 'đã bắt được đối tượng' });
    s.check(`after the restore the history has N + 2 rows (N = ${n})`, ok2xx(res) && (await historyMs(ctx, incident.id)).length === n + 2, said(res));
    const un = await undo(ctx, 'cb1', entry.id, 'undo-restore', 'nhập nhầm quyết định của vụ khác');
    s.check('after the undo the history is back to exactly N rows', ok2xx(un) && (await historyMs(ctx, incident.id)).length === n, [said(un), (await historyMs(ctx, incident.id)).length]);
    s.check('the incident was not counted one more suspension', Number((await ctx.q.incident(code)).soLanTamDinhChiVV) === Number(incident.soLanTamDinhChiVV), [(await ctx.q.incident(code)).soLanTamDinhChiVV, incident.soLanTamDinhChiVV]);
  },
};

SC['SDC-07-09'] = {
  partial: 'the missing button is for browser.cjs',
  run: async (s, ctx) => {
    const e = await ctx.q.entryById('uat-e-R-DO-1');
    const r = await ctx.call('cb1', 'POST', `/stay-register/entries/${e.id}/archive`, { expectedUpdatedAt: iso(e.updatedAt) });
    says(s, 'the direct archive of R-DO-1 (in force): an entry in force still has a term to watch', r, /đang hiệu lực.*phải theo dõi/i);
    s.check('R-DO-1 is not archived', (await ctx.q.entryById(e.id)).archivedAt === null);
    const listed = await ctx.call('cb1', 'GET', `/stay-register/entries?register=SUSPENSION&recordKind=${e.recordKind}&tk=${encodeURIComponent(`*~${e.decisionNumber}`)}`);
    s.check('R-DO-1 is still in the default list', ok2xx(listed) && listed.text.includes(e.code), said(listed));
    for (const label of ['R-HTH', 'R-CDC', 'R-GOP']) {
      const x = await ctx.q.entryById(`uat-e-${label}`);
      const a = await ctx.call('cb1', 'POST', `/stay-register/entries/${x.id}/archive`, { expectedUpdatedAt: iso(x.updatedAt) });
      s.check(`${label} (ended) can be archived`, ok2xx(a), said(a));
      const y = await ctx.q.entryById(x.id);
      if (y.archivedAt) await ctx.call('cb1', 'POST', `/stay-register/entries/${x.id}/unarchive`, { expectedUpdatedAt: iso(y.updatedAt) });
      s.check(`${label} is un-archived again (the named set is left as found)`, (await ctx.q.entryById(x.id)).archivedAt === null);
    }
  },
};

SC['SDC-07-11'] = {
  partial: 'the missing Xoá button and F3 are for browser.cjs',
  run: async (s, ctx) => {
    const del = async (label) => {
      const e = await ctx.q.entryById(`uat-e-${label}`);
      return { e, r: await ctx.call('tt1', 'DELETE', `/stay-register/entries/${e.id}?expectedUpdatedAt=${encodeURIComponent(iso(e.updatedAt))}`) };
    };
    const a = await del('R-DO-1');
    says(s, 'the direct delete of R-DO-1: the entry has been attached to its record', a.r, /gắn hồ sơ gốc/i);
    const b = await del('R-PH-CU');
    says(s, 'the direct delete of R-PH-CU: it invites to archive', b.r, /lưu trữ/i);
    s.check('both entries are intact', (await ctx.q.entryById(a.e.id)) && (await ctx.q.entryById(b.e.id)));
  },
};

SC['SDC-08-15'] = {
  partial: 'the form and the Excel dialog are for browser.cjs (the server takes the register from the sheet chosen, so no direct command can send a Vụ việc sheet to the discontinuation register)',
  run: async (s, ctx) => {
    const before = await ctx.q.count(`SELECT count(*) n FROM "stay_entries" WHERE "register" = 'DISCONTINUATION' AND "recordKind" = 'INCIDENT'`);
    const crime = (await ctx.q.one(`SELECT "id" FROM "crimes" WHERE "articleNo" = 173 LIMIT 1`)).id;
    const r = await ctx.call('tt1', 'POST', '/stay-register/entries', { register: 'DISCONTINUATION', recordKind: 'INCIDENT', requestKey: `m2-0815-${uniq()}`, crimeId: crime, content: 'Kiểm Sổ đình chỉ loại Vụ việc', decisionNumber: '9/QĐ-ĐC', decisionDate: '2026-12-09', assignedTeamId: L.TEAMS.t1.id });
    says(s, 'the direct create of a discontinuation entry of kind Vụ việc', r, /đình chỉ chỉ nhận.*Vụ án/i);
    s.check('no such entry exists', (await ctx.q.count(`SELECT count(*) n FROM "stay_entries" WHERE "register" = 'DISCONTINUATION' AND "recordKind" = 'INCIDENT'`)) === before && before === 0, before);
  },
};

// ── more scenarios: limitation, preview of the Excel file, scope ────────────────────────────────────────────────────
/** An entry typed by hand, in force, of T1, with its own limitation day (never linked to a record). */
async function manualEntry(ctx, label, over = {}) {
  const id = await M.fixture(ctx.pg, (S) => S.entry(ctx.pg, `${label}-${uniq()}`, { severity: 'NGHIEM_TRONG', occurredOn: '2020-10-10', D: '2030-10-10', decisionNumber: '22/QĐ', decisionDate: '2026-03-03', ...over }));
  return ctx.q.entryById(id);
}

async function flowManualLimitation(s, ctx) {
  const e = await manualEntry(ctx, 'M2-0505');
  const stamp0 = iso(e.updatedAt);
  const noReason = await ctx.call('tt1', 'POST', `/stay-register/entries/${e.id}/limitation/manual`, { endsOn: '2031-01-01', expectedUpdatedAt: stamp0 });
  s.check('a manual change of the limitation day without a reason is refused', refused(noReason), said(noReason));
  s.check('the day did not move', (await ctx.q.entryById(e.id)).d === '2030-10-10');
  const ok = await ctx.call('tt1', 'POST', `/stay-register/entries/${e.id}/limitation/manual`, { endsOn: '2031-01-01', reason: 'theo quyết định mới của cơ quan', expectedUpdatedAt: iso((await ctx.q.entryById(e.id)).updatedAt) });
  s.check('with a reason the change succeeds', ok2xx(ok), said(ok));
  const after = await ctx.q.entryById(e.id);
  s.check('the day is 01/01/2031, mode "manual"', after.d === '2031-01-01' && /MANUAL/i.test(String(after.limitationMode)), [after.d, after.limitationMode]);
  const rows = await ctx.q.many(`SELECT * FROM "stay_entry_changes" WHERE "entryId" = $1`, [e.id]);
  const text = JSON.stringify(rows);
  s.check('the history holds the old day, the new day and the person who changed it', text.includes('2030-10-10') && text.includes('2031-01-01') && text.includes(L.userId('tt1')), text.slice(0, 300));
}
SC['SDC-05-05'] = {
  partial: 'the dialog, the box "Tính lại theo quy tắc" and the history tab are screens',
  run: async (s, ctx) => {
    s.adapter('history read by SQL; the entry is an own copy of R-KHONG-MAU (same classification, days, link to a Vụ việc)');
    const made = await linked(ctx, 'M2-0505L', { severity: 'NGHIEM_TRONG', occurredOn: '2018-03-08', receivedOn: '2018-03-10', D: '2028-03-08' });
    const id = made.entry.id;
    const incidentDay = () => dayOf(ctx, 'incidents', 'ngayHetThoiHieuVV', made.incident.id);
    const same = async (step, day) => {
      const e = await ctx.q.entryById(id);
      s.check(`${step}: the entry and its Vụ việc both show ${day}`, e.d === day && (await incidentDay()) === day, [e.d, await incidentDay()]);
      return e;
    };
    const reason = 'cộng thời gian đối tượng trốn theo văn bản VKS số 12';
    const manual = async (body) => ctx.call('tt1', 'POST', `/stay-register/entries/${id}/limitation/manual`, { expectedUpdatedAt: await stamp(ctx, made.entry), ...body });
    const bare = await manual({ endsOn: '2030-03-08' });
    s.check('without a reason the manual day is refused and nothing moves', refused(bare) && (await ctx.q.entryById(id)).d === '2028-03-08', said(bare));
    const done = await manual({ endsOn: '2030-03-08', reason });
    s.check('with a reason the manual day is saved', ok2xx(done), said(done));
    const after = await same('after the manual day', '2030-03-08');
    s.check('the way of calculating is "manual"', after.limitationMode === 'MANUAL', after.limitationMode);
    const patch = await ctx.call('tt1', 'PATCH', `/stay-register/entries/${id}`, { expectedUpdatedAt: await stamp(ctx, made.entry), severity: 'RAT_NGHIEM_TRONG' });
    s.check('the classification is changed to "Rất nghiêm trọng"', ok2xx(patch) && (await ctx.q.entryById(id)).severity === 'RAT_NGHIEM_TRONG', said(patch));
    await same('after the change of classification (the manual day is kept)', '2030-03-08');
    const changes = async () => JSON.stringify(await ctx.q.many(`SELECT * FROM "stay_entry_changes" WHERE "entryId" = $1`, [id]));
    const text = await changes();
    s.check('the history holds old day, new day, the reason and tt1', ['2028-03-08', '2030-03-08', reason, L.userId('tt1')].every((x) => text.includes(x)), text.slice(0, 300));
    const rows0 = await ctx.q.count(`SELECT count(*) n FROM "stay_entry_changes" WHERE "entryId" = $1`, [id]);
    const again = await ctx.call('tt1', 'POST', `/stay-register/entries/${id}/limitation/recompute`, { expectedUpdatedAt: await stamp(ctx, made.entry) });
    s.check('"Tính lại theo quy tắc" succeeds', ok2xx(again), said(again));
    const end = await same('after the recalculation (15 years from 08/03/2018)', '2033-03-08');
    s.check('the way of calculating is no longer "manual"', end.limitationMode !== 'MANUAL', end.limitationMode);
    s.check('the history got a row for the recalculation', (await ctx.q.count(`SELECT count(*) n FROM "stay_entry_changes" WHERE "entryId" = $1`, [id])) > rows0, rows0);
  },
};

async function previewLimitation(ctx, body) {
  return ctx.call('cb1', 'POST', '/stay-register/limitation/preview', body);
}
async function flowLimitationDay(s, ctx) {
  const r = await previewLimitation(ctx, { severity: 'NGHIEM_TRONG', occurredOn: '2018-03-08' });
  s.check('the preview answers', ok2xx(r), said(r));
  s.check('Nghiêm trọng, occurred 08/03/2018: limitation day 08/03/2028', JSON.stringify(r.body).includes('2028-03-08'), String(r.text).slice(0, 300));
}
async function flowProvisional(s, ctx) {
  const r = await previewLimitation(ctx, { severity: 'NGHIEM_TRONG', receivedOn: '2019-05-20' });
  s.check('the preview answers', ok2xx(r), said(r));
  s.check('no day of occurrence: counted from the receipt day 20/05/2019 (limitation 20/05/2029)', JSON.stringify(r.body).includes('2029-05-20'), String(r.text).slice(0, 300));
  s.check('flagged "Tạm tính" (provisional)', /PROVISIONAL/i.test(String(r.text)), String(r.text).slice(0, 300));
}
/** An entry of T1 typed by tt1 through the product, so the limitation day is the one the product computes. */
async function typed(ctx, label, over) {
  const crime = (await ctx.q.one(`SELECT "id" FROM "crimes" WHERE "articleNo" = 173 LIMIT 1`)).id;
  const number = `${label}-${uniq()}/QĐ`;
  const r = await ctx.call('tt1', 'POST', '/stay-register/entries', { register: 'SUSPENSION', recordKind: 'INCIDENT', requestKey: `m2-${label}-${uniq()}`, crimeId: crime, content: `Bản ghi nhập tay ${label}`, decisionNumber: number, decisionDate: '2026-03-03', assignedTeamId: L.TEAMS.t1.id, ...over });
  const id = r.body?.data?.entry?.id ?? r.body?.entry?.id ?? r.body?.data?.id;
  return { r, id, number, entry: id ? await ctx.q.entryById(id) : null };
}
/** The list row of one entry, searched by its decision number. */
async function listRow(ctx, who, made, extra = '') {
  const r = await ctx.call(who, 'GET', `/stay-register/entries?register=SUSPENSION&recordKind=INCIDENT&tk=${encodeURIComponent(`*~${made.number ?? made.decisionNumber}`)}${extra}`);
  return { r, row: (r.body?.data?.items ?? r.body?.items ?? []).find((x) => x.id === made.id) };
}
SC['SDC-05-03'] = {
  partial: 'the labels, the explanation line and the field error beside the box are screens',
  run: async (s, ctx) => {
    s.adapter('an own copy of R-TAM was typed through the API; the list cell was read from the list answer');
    const made = await typed(ctx, 'M2-0503', { severity: 'NGHIEM_TRONG', receivedOn: '2019-05-20' });
    s.check('the entry without a day of occurrence is saved', ok2xx(made.r) && !!made.id, said(made.r));
    if (!made.id) return;
    s.check('limitation day 20/05/2029, "Tạm tính" (receipt day + 10 years)', made.entry.d === '2029-05-20' && made.entry.limitationMode === 'PROVISIONAL', [made.entry.d, made.entry.limitationMode]);
    const first = await listRow(ctx, 'cb1', made);
    s.check('the list row of cb1 carries 2029-05-20 and the provisional mode', String(first.row?.limitationEndsOn ?? '').startsWith('2029-05-20') && first.row?.limitationMode === 'PROVISIONAL', [first.row?.limitationEndsOn, first.row?.limitationMode]);
    const patch = async (body) => ctx.call('cb1', 'PATCH', `/stay-register/entries/${made.id}`, { expectedUpdatedAt: await stamp(ctx, made), ...body });
    const set = await patch({ occurredOn: '2018-03-08' });
    s.check('adding the day of occurrence 08/03/2018 is saved', ok2xx(set), said(set));
    const now = await ctx.q.entryById(made.id);
    s.check('the day becomes 08/03/2028 and "Tạm tính" is gone', now.d === '2028-03-08' && now.limitationMode === 'BY_OCCURRENCE', [now.d, now.limitationMode]);
    const second = await listRow(ctx, 'cb1', made);
    s.check('the list row follows', String(second.row?.limitationEndsOn ?? '').startsWith('2028-03-08') && second.row?.limitationMode === 'BY_OCCURRENCE', [second.row?.limitationEndsOn, second.row?.limitationMode]);
    const late = await patch({ occurredOn: '2019-05-21' });
    says(s, 'a day of occurrence after the receipt day', late, /không được sau ngày tiếp nhận/i);
    s.check('nothing moved', (await ctx.q.entryById(made.id)).d === '2028-03-08');
  },
};
SC['SDC-05-04'] = {
  partial: 'the sentence "Chưa đủ dữ liệu để tính" and the missing colour are screens',
  run: async (s, ctx) => {
    s.adapter('R-CDL is an own copy (an entry without classification, with a day of occurrence); the second record was typed through the API');
    const noClass = await typed(ctx, 'M2-0504a', { occurredOn: '2020-03-03' });
    const noDays = await typed(ctx, 'M2-0504b', { severity: 'NGHIEM_TRONG' });
    s.check('both entries are saved', ok2xx(noClass.r) && ok2xx(noDays.r) && !!noClass.id && !!noDays.id, [said(noClass.r), said(noDays.r)]);
    if (!noClass.id || !noDays.id) return;
    s.check('neither has a limitation day', !noClass.entry.d && !noDays.entry.d, [noClass.entry.d, noDays.entry.d]);
    const all = async (query) => {
      const items = [];
      let total = null;
      for (let page = 1; page <= 100; page += 1) {
        const r = await ctx.call('tt1', 'GET', `/stay-register/entries?register=SUSPENSION&recordKind=INCIDENT&page=${page}${query}`);
        const body = r.body?.data ?? r.body;
        if (!ok2xx(r) || !body?.items) throw new Error(`list: ${said(r)}`);
        total = body.total;
        items.push(...body.items);
        if (items.length >= total || body.items.length === 0) break;
      }
      return { items, total };
    };
    const filtered = await all('&limitationUncomputed=true');
    const ids = filtered.items.map((x) => x.id);
    const control = await ctx.q.entryById('uat-e-R-KHONG-MAU');
    s.check('the filter "Chưa tính được thời hiệu" holds both and not R-KHONG-MAU', ids.includes(noClass.id) && ids.includes(noDays.id) && !ids.includes(control.id), ids.length);
    s.check('its total equals the rows it lists, and no listed row has a day', filtered.total === filtered.items.length && filtered.items.every((x) => !x.limitationEndsOn), [filtered.total, filtered.items.length]);
    const sorted = await all('&sortBy=limitationEndsOn&sortOrder=asc');
    const firstNone = sorted.items.findIndex((x) => !x.limitationEndsOn);
    s.check('sorted by the limitation day, the entries without a day are at the end, both among them', firstNone >= 0 && sorted.items.slice(firstNone).every((x) => !x.limitationEndsOn) && [noClass.id, noDays.id].every((id) => sorted.items.findIndex((x) => x.id === id) >= firstNone), [firstNone, sorted.items.length]);
    const fill = await ctx.call('tt1', 'PATCH', `/stay-register/entries/${noClass.id}`, { expectedUpdatedAt: await stamp(ctx, noClass), severity: 'IT_NGHIEM_TRONG' });
    s.check('choosing "Ít nghiêm trọng" is saved and gives a day', ok2xx(fill) && !!(await ctx.q.entryById(noClass.id)).d, said(fill));
    s.check('the entry has left the filter', !(await all('&limitationUncomputed=true')).items.some((x) => x.id === noClass.id));
  },
};

/** V-09 / V-08: the file with 4 rows of a team that matches no team, and 6 rows that repeat an entry in force. */
async function previewOfFaultFile(ctx) {
  const before = await ctx.q.count(`SELECT count(*) n FROM "stay_entries"`);
  const pv = await M.uploadPreview(ctx, 'tt1', 'F-300-LOI');
  return { before, pv, d: pv.data ?? {} };
}
const totalsOf = (d) => d.totals ?? {};
async function flowImportTeamError(s, ctx) {
  const { before, pv, d } = await previewOfFaultFile(ctx);
  s.check('the preview answers', ok2xx(pv), said(pv));
  const text = JSON.stringify(d.rows ?? []);
  const bad = (d.rows ?? []).filter((r) => (r.errors ?? []).length > 0);
  const teamRows = bad.filter((r) => r.errors.some((e) => /TEAM/i.test(e.code ?? '')));
  s.check('exactly 4 rows are blocked, each by its team name', bad.length === 4 && teamRows.length === 4, [bad.length, teamRows.length, bad.slice(0, 6).map((r) => [r.rowNumber, (r.errors ?? []).map((e) => e.code)])]);
  s.check('the rows blocked are rows 17, 58, 120 and 233', JSON.stringify(bad.map((r) => r.rowNumber)) === JSON.stringify([17, 58, 120, 233]), bad.map((r) => r.rowNumber));
  s.check('the confirm is not offered (canConfirm false) and the preview counts 6 duplicates', d.canConfirm === false && Number(totalsOf(d).duplicates) === 6, [d.canConfirm, totalsOf(d)]);
  const confirm = await ctx.call('tt1', 'POST', '/stay-register/import/confirm', { previewId: d.previewId, choices: [] });
  s.check('a direct confirm is refused', refused(confirm), said(confirm));
  s.check('no row of the file was written', (await ctx.q.count(`SELECT count(*) n FROM "stay_entries"`)) === before, before);
  s.check('no batch of the file was recorded', (await ctx.q.count(`SELECT count(*) n FROM "stay_import_batches" WHERE "fileName" = $1`, [M.EXCEL_FILES['F-300-LOI']])) === 0);
}
async function flowImportDuplicates(s, ctx) {
  const { before, pv, d } = await previewOfFaultFile(ctx);
  s.check('the preview answers', ok2xx(pv), said(pv));
  s.check('the preview reports exactly 6 duplicate rows', Number(totalsOf(d).duplicates ?? totalsOf(d).duplicateRows ?? -1) === 6, totalsOf(d));
  s.check('nothing was written by the preview', (await ctx.q.count(`SELECT count(*) n FROM "stay_entries"`)) === before);
}
SC['SDC-06-07'] = { partial: 'the disabled Xác nhận button is a screen', run: async (s, ctx) => { await flowImportTeamError(s, ctx); } };

// ── scope ──────────────────────────────────────────────────────────────────────────────────────────────────────────
async function flowScope(s, ctx) {
  const e = await ctx.q.entryById('uat-e-R-T2-1');
  const detail = await ctx.call('cb1', 'GET', `/stay-register/entries/${e.id}`);
  s.check('cb1 (T1) reading an entry of T2 by its address is not given it (404)', detail.status === 404, said(detail));
  s.check('the answer holds nothing of the entry (decision number, content, code)', !/88\/QĐ-T2|kho hàng Bình Tân/.test(detail.text) && !detail.text.includes(e.code), detail.text.slice(0, 200));
  const found = await ctx.call('cb1', 'GET', `/stay-register/entries?register=SUSPENSION&recordKind=INCIDENT&tk=${encodeURIComponent('*~88/QĐ-T2')}`);
  s.check('the list searched for that decision number does not show it', ok2xx(found) && !found.text.includes(e.code) && !found.text.includes('88/QĐ-T2'), said(found));
  const mine = await ctx.call('tt2', 'GET', `/stay-register/entries/${e.id}`);
  s.check('control: tt2 (T2) reads it', ok2xx(mine), said(mine));
}
SC['SDC-08-06'] = { partial: 'the export file and the screens of the same entry are for browser.cjs', skipBlocks: false, run: async (s, ctx) => { await flowScope(s, ctx); } };

X.EXAMPLES.push(
  { id: 'V-01', title: 'TĐC a Vụ việc under verification: it becomes TĐC and the register has one row "Trạng thái trước: Đang xác minh" (AC-22)', covers: ['SDC-03-01'], screenHalf: true, run: (s, ctx) => flowSuspend(s, ctx) },
  { id: 'V-02', title: 'Restore that row: the Vụ việc is back, new deadline = decision day + 30 days, the row "Đã phục hồi" (AC-32, AC-34)', covers: ['SDC-04-01'], screenHalf: true, run: (s, ctx) => flowRestore(s, ctx) },
  { id: 'V-03', title: 'The same Vụ việc suspended a second time: new row "Lần thứ 2", the old one untouched (AC-31)', covers: ['SDC-03-20'], screenHalf: true, run: (s, ctx) => flowSecond(s, ctx) },
  { id: 'V-04', title: 'Nghiêm trọng, occurred 08/03/2018: limitation day 08/03/2028 at once (AC-15, AC-44)', covers: ['SDC-05-01'], screenHalf: true, run: (s, ctx) => flowLimitationDay(s, ctx) },
  { id: 'V-05', title: 'No day of occurrence, a receipt day: counted from the receipt, labelled "Tạm tính" (AC-45)', covers: ['SDC-05-03'], screenHalf: true, run: (s, ctx) => flowProvisional(s, ctx) },
  { id: 'V-08', title: 'An Excel row that repeats number, decision day and unit of an entry: reported as a duplicate, nothing written until Bỏ qua / Cập nhật (AC-61)', covers: ['SDC-06-08'], screenHalf: true, run: (s, ctx) => flowImportDuplicates(s, ctx) },
  { id: 'V-09', title: 'A team name in the file matches no team: that row is an error, no row of the file is written (AC-59, AC-60)', covers: ['SDC-06-07'], screenHalf: true, run: (s, ctx) => flowImportTeamError(s, ctx) },
  { id: 'V-11', title: 'An officer of team A does not see the rows of team B in the list, the cards, the search (AC-75)', covers: ['SDC-08-06'], screenHalf: true, run: (s, ctx) => flowScope(s, ctx) },
  { id: 'V-14', title: 'A manual change of the limitation day needs a reason; the history keeps old, new and the person (AC-47)', covers: ['SDC-05-05'], screenHalf: true, run: (s, ctx) => flowManualLimitation(s, ctx) },
);

// ── what this pass does not drive over HTTP, with the reason (printed for every id, never silent) ─────────────────────
const NR = X.NOT_RUNNABLE;
NR['SDC-11-11'] = 'needs a case with a flow step deadline under a clock moved between two commands; the property (the deadline moves by the paused time) was run at seconds scale by after.cjs (SDC-11-11 and 11-11-SO PASS), the figures of the scenario were not';
for (const id of ['SDC-10-05', 'SDC-10-06', 'SDC-10-08']) NR[id] = 'migration replay and rollback on copies of production data: thu-lui-tren-ban-sao.cjs (Task 105, evidence-report), re-run by the lane that owns it';
X.BLOCK_NOT_RUN.idempotency = 'the block needs fresh previews of the scenario; no handler of this id runs it';

// ── the remaining examples of SPEC section 11 ────────────────────────────────────────────────────────────────────────
async function flowRestore19(s, ctx) {
  const y = await linked(ctx, 'M2-V19', { D: '2030-01-01', decisionDate: '2026-10-15' });
  const r = await restoreEntry(ctx, 'cb1', y.entry.id, { restoreDecisionNumber: '19/QĐ-PH', restoreDecisionDate: '2026-12-05', restoreResult: 'CHUYEN_CO_QUAN_KHAC' });
  s.check('the restore with a decision of 05/12/2026 succeeds', ok2xx(r), said(r));
  const inc = await ctx.q.incident(y.code);
  s.check('the deadline is 04/01/2027 (05/12/2026 + 30 days), not 05/01/2027', (await dayOf(ctx, 'incidents', 'deadline', inc.id)) === '2027-01-04', await dayOf(ctx, 'incidents', 'deadline', inc.id));
}

async function flowRestoreUnattached(s, ctx) {
  const e = await manualEntry(ctx, 'M2-V10', { source: 'EXCEL', occurredOn: '2020-01-01', D: '2030-01-01' });
  const r = await restoreEntry(ctx, 'cb1', e.id, { restoreDecisionNumber: '31/QĐ-PH' });
  s.check('restoring an entry that has no record is refused (it must be attached or a record made first)', refused(r), said(r));
  s.check('the refusal names the missing record', /hồ sơ gốc|RECORD|UNATTACHED|NOT_LINKED|NO_RECORD|ATTACH/i.test(String(r.text)), String(r.text).slice(0, 300));
  s.check('the entry is still in force', (await ctx.q.entryById(e.id)).status === 'ACTIVE');
}

async function flowAssignSuspended(s, ctx) {
  s.adapter('tt1 was given the dispatch flag for the run (both routes are dispatcher-only), as milestone 1 did');
  const f = await linked(ctx, 'M2-V18', { D: '2030-01-01' }, { officer: null });
  const before = await historyMs(ctx, f.incident.id);
  await ctx.pg.query(`UPDATE "users" SET "canDispatch" = true WHERE "id" = $1`, [L.userId('tt1')]);
  try {
    await L.sleep(2500);
    const r = await ctx.call('tt1', 'PATCH', `/incidents/${f.incident.id}/assign`, { investigatorId: L.userId('ht'), deadline: '2026-12-30' });
    s.check('the assignment succeeds', ok2xx(r), said(r));
  } finally {
    await ctx.pg.query(`UPDATE "users" SET "canDispatch" = false WHERE "id" = $1`, [L.userId('tt1')]);
  }
  const inc = await ctx.q.incident(f.code);
  s.check('only the investigator changed: ht', inc.investigatorId === L.userId('ht'), inc.investigatorId);
  s.check('the incident is still "Tạm đình chỉ" with no new history row', inc.status === 'TAM_DINH_CHI' && (await historyMs(ctx, f.incident.id)).length === before.length, [inc.status]);
  const e = await ctx.q.entryById(f.entry.id);
  s.check('the register entry is still in force', e.status === 'ACTIVE', e.status);
}

X.EXAMPLES.push(
  { id: 'V-10', title: 'Restore an Excel row that has no record: choose a new record (data filled in) or attach an existing one (AC-39)', covers: ['SDC-04-12'], screenHalf: true, run: (s, ctx) => flowRestoreUnattached(s, ctx) },
  { id: 'V-13', title: 'Delete an entry already linked to a record: refused, with an invitation to archive (AC-71)', covers: ['SDC-07-11'], screenHalf: true, run: (s, ctx) => SC['SDC-07-11'].run(s, ctx) },
  { id: 'V-18', title: 'Assign a new investigator to a suspended Vụ việc: only the investigator changes, it stays suspended, the entry stays in force (AC-R12)', covers: ['SDC-11-18'], screenHalf: true, run: (s, ctx) => flowAssignSuspended(s, ctx) },
  { id: 'V-19', title: 'Restore with a decision of 05/12/2026: the deadline is 04/01/2027 (AC-34)', covers: ['SDC-04-04'], screenHalf: false, run: (s, ctx) => flowRestore19(s, ctx) },
  { id: 'V-06', title: 'Three months left: the row is red, one bell each for the officer and the leader, never repeated (AC-49, AC-50)', covers: ['SDC-05-13'], screenHalf: true, run: (s, ctx) => X.examplesMore['V-06'](s, ctx) },
  { id: 'V-07', title: 'A cell "47 ↵ 11/01/2000" is split into 47 and 11/01/2000 (AC-57)', covers: ['SDC-06-02'], screenHalf: true, run: (s, ctx) => X.examplesMore['V-07'](s, ctx) },
  { id: 'V-12', title: 'A suspended Vụ án past its limitation: REVIEW_EXPIRY then DISCONTINUE_EXPIRED (AC-43)', covers: ['SDC-04-18'], screenHalf: true, run: (s, ctx) => X.examplesMore['V-12'](s, ctx) },
  { id: 'V-15', title: 'A suspension legal action of a Vụ án is submitted, not approved: no row, no status change (AC-27)', covers: ['SDC-03-14'], screenHalf: true, run: (s, ctx) => X.examplesMore['V-15'](s, ctx) },
  { id: 'V-16', title: 'A Vụ án sheet with 3 rows of the same case, different accused: one entry with 3 accused (AC-66)', covers: ['SDC-06-17'], screenHalf: true, run: (s, ctx) => X.examplesMore['V-16'](s, ctx) },
  { id: 'V-17', title: 'DISCONTINUE_SUSPENDED executed: the case is discontinued, the suspension row closes, the discontinuation register gets a row (AC-92, AC-112)', covers: ['SDC-04-29'], screenHalf: true, run: (s, ctx) => X.examplesMore['V-17'](s, ctx) },
);

// ── scenarios whose state check (db_assert) comes after steps that this runner drives itself ───────────────────────────
const idOf = (label) => `uat-e-${label}`;

SC['SDC-07-19'] = {
  partial: 'the Đơn vị lưu giữ box listing (step 1) is a screen',
  skipBlocks: false,
  after: async (ctx) => {
    // R-TAY-1 is a named record other scenarios read: put its unit back where the sample set has it.
    await ctx.pg.query(`UPDATE "stay_entries" SET "assignedTeamId" = $2 WHERE "id" = $1`, [idOf('R-TAY-1'), ctx.keep.teamOfTay1]);
  },
  prep: async (ctx) => {
    ctx.keep = { teamOfTay1: (await ctx.q.entryById(idOf('R-TAY-1'))).assignedTeamId };
    return {};
  },
  run: async (s, ctx) => {
    const id = idOf('R-TAY-1');
    const patch = async (team) => ctx.call('cb1', 'PATCH', `/stay-register/entries/${id}`, { expectedUpdatedAt: iso((await ctx.q.entryById(id)).updatedAt), assignedTeamId: team });
    const into = await patch(L.TEAMS.t1n.id);
    s.check('changing the unit to T1N (inside cb1\'s write scope) is saved', ok2xx(into), said(into));
    s.check('the entry shows the unit T1N', (await ctx.q.entryById(id)).assignedTeamId === L.TEAMS.t1n.id);
    const out = await patch(L.TEAMS.t2.id);
    says(s, 'the direct change to T2 (outside the write scope)', out, /phạm vi/i);
    s.check('the unit is still T1N', (await ctx.q.entryById(id)).assignedTeamId === L.TEAMS.t1n.id);
  },
};

SC['SDC-07-02'] = {
  gap: "bước 5-6 (công cụ nạp sổ, dòng lệnh): trạng thái cuối RECONCILED:1 chưa kiểm",
  partial: 'steps 1, 3 (buttons) are screens; steps 5-6 (the register load tool, CLI) are not driven here, so the final-state db_assert is not run',
  skip: ['db_assert'],
  skipNote: 'the final state RECONCILED:1 needs the register load tool (CLI) of step 6; the CLI runs belong to the command-line pass',
  run: async (s, ctx) => {
    s.adapter('step 4 is driven on a copy entry (the named R-TAY-1 stays in force for the other scenarios); the copy has its own incident');
    // Step 2: two direct edits that try to drop or change the record the entry is attached to.
    const tay = await ctx.q.entryById(idOf('R-TAY-1'));
    const other = await ctx.q.incident('VV-TDC-CU-2');
    for (const [name, body] of [['an empty record', { incidentId: null }], ['another record (VV-TDC-CU-2)', { incidentId: other?.id ?? 'uat-inc-VV-TDC-CU-2' }]]) {
      const r = await ctx.call('cb1', 'PATCH', `/stay-register/entries/${tay.id}`, { expectedUpdatedAt: iso(tay.updatedAt), ...body });
      const after = await ctx.q.entryById(tay.id);
      s.check(`the direct edit with ${name} does not change the link (answered ${r.status})`, after.incidentId === tay.incidentId, [after.incidentId, tay.incidentId]);
    }
    // Step 4 on a copy.
    const { code, entry, incident } = await linked(ctx, 'M2-0702', { D: '2030-01-01' });
    const noReason = await ctx.call('qt', 'POST', `/stay-register/entries/${entry.id}/reconcile`, { expectedUpdatedAt: iso(entry.updatedAt) });
    s.check('qt: without a reason "Đóng do đối soát" is refused', refused(noReason), said(noReason));
    const done = await ctx.call('qt', 'POST', `/stay-register/entries/${entry.id}/reconcile`, { expectedUpdatedAt: iso(entry.updatedAt), reason: 'gắn nhầm hồ sơ, bản ghi giấy này thuộc vụ khác' });
    s.check('qt: with a reason the entry goes to "Đóng do đối soát"', ok2xx(done) && (await ctx.q.entryById(entry.id)).status === 'RECONCILED', said(done));
    s.check('the Vụ việc stays "Tạm đình chỉ"', (await statusOf(ctx, code)) === 'TAM_DINH_CHI', [await statusOf(ctx, code)]);
    const hist = JSON.stringify(await ctx.q.many(`SELECT * FROM "stay_entry_changes" WHERE "entryId" = $1`, [entry.id]));
    s.check('the reason is in the history of the entry', hist.includes('gắn nhầm hồ sơ'), hist.slice(0, 200));
    void incident;
  },
};

SC['SDC-10-09'] = {
  gap: "bước 5 (số kế tiếp của loại văn bản khác, Đơn thư mới)",
  partial: 'step 5 (next numbers of the other document types, a new Đơn thư) is not driven here',
  skip: ['db_assert'],
  run: async (s, ctx, tc) => {
    const crime = (await ctx.q.one(`SELECT "id" FROM "crimes" WHERE "articleNo" = 173 LIMIT 1`)).id;
    // The entries of this scenario carry its own request keys: clear what an earlier run left, through the API.
    const leftover = await ctx.q.many(`SELECT "id", "updatedAt" FROM "stay_entries" WHERE "requestKey" LIKE 'm2-1009-%'`);
    for (const e of leftover) await ctx.call('tt1', 'DELETE', `/stay-register/entries/${e.id}?expectedUpdatedAt=${encodeURIComponent(iso(e.updatedAt))}`);
    const maxBefore = async (register, year) => (await ctx.q.one(`SELECT coalesce(max(substring(code from '[0-9]+$')::int), 0) AS m FROM "stay_entries" WHERE "register"::text = $1 AND code LIKE $2`, [register, `${register === 'SUSPENSION' ? 'TDC' : 'DC'}-${year}-%`])).m;
    const before2025 = Number(await maxBefore('SUSPENSION', 2025));
    const body = (register, number, date, recordKind = 'INCIDENT') => ({ register, recordKind, requestKey: `m2-1009-${uniq()}-${number}`, crimeId: crime, content: `Kiểm bộ đếm ${number}`, decisionNumber: number, decisionDate: date, assignedTeamId: L.TEAMS.t1.id, severity: 'NGHIEM_TRONG', occurredOn: '2020-10-10' });
    const numbers = Array.from({ length: 20 }, (_, i) => `${501 + i}/QĐ`);
    const answers = await Promise.all(numbers.map((n) => ctx.call('tt1', 'POST', '/stay-register/entries', body('SUSPENSION', n, '2025-05-15'))));
    const codes = answers.map((a) => a.body?.data?.entry?.code ?? a.body?.entry?.code ?? a.body?.data?.code ?? null);
    s.check('all 20 concurrent creates succeed (no counter conflict)', answers.every((a) => ok2xx(a)), answers.filter((a) => !ok2xx(a)).map((a) => said(a)).slice(0, 2));
    s.check('the 20 codes are TDC-2025-NNNNN, pairwise different, each greater than the largest before', codes.every((c) => /^TDC-2025-\d{5}$/.test(c ?? '')) && new Set(codes).size === 20 && codes.every((c) => Number(String(c).slice(-5)) > before2025), codes);
    // The db_assert of the scenario reads exactly this state; read it now, before step 4 removes the largest code.
    await M.runDbAssert(s, ctx, tc.db_assert);
    const dc = await ctx.call('tt1', 'POST', '/stay-register/entries', { register: 'DISCONTINUATION', recordKind: 'CASE', requestKey: `m2-1009-dc-${uniq()}`, crimeId: crime, severity: 'NGHIEM_TRONG', occurredOn: '2020-10-10', content: 'Kiểm bộ đếm Sổ đình chỉ', decisionNumber: '521/QĐ-ĐC', decisionDate: '2025-05-15', assignedTeamId: L.TEAMS.t1.id });
    const dcCode = dc.body?.data?.entry?.code ?? dc.body?.entry?.code ?? null;
    s.check('the discontinuation entry takes DC-2025-… from its own series', ok2xx(dc) && /^DC-2025-\d{5}$/.test(dcCode ?? ''), said(dc));
    const y24 = await ctx.call('tt1', 'POST', '/stay-register/entries', body('SUSPENSION', '522/QĐ', '2024-05-15'));
    const y24Code = y24.body?.data?.entry?.code ?? y24.body?.entry?.code ?? null;
    s.check('the entry of 15/05/2024 takes TDC-2024-… from the series of 2024', ok2xx(y24) && /^TDC-2024-\d{5}$/.test(y24Code ?? ''), said(y24));
    const biggest = [...codes].sort().at(-1);
    const victim = await ctx.q.one(`SELECT "id", "updatedAt" FROM "stay_entries" WHERE "code" = $1`, [biggest]);
    const gone = await ctx.call('tt1', 'DELETE', `/stay-register/entries/${victim.id}?expectedUpdatedAt=${encodeURIComponent(iso(victim.updatedAt))}`);
    s.check('the entry holding the largest code is deleted', ok2xx(gone), said(gone));
    const later = await ctx.call('tt1', 'POST', '/stay-register/entries', body('SUSPENSION', '523/QĐ', '2025-05-20'));
    const laterCode = later.body?.data?.entry?.code ?? later.body?.entry?.code ?? null;
    s.check('the next entry takes a code greater than the deleted one', ok2xx(later) && Number(String(laterCode).slice(-5)) > Number(biggest.slice(-5)), [laterCode, biggest]);
    s.check('the deleted code appears on no entry', (await ctx.q.count(`SELECT count(*) n FROM "stay_entries" WHERE "code" = $1`, [biggest])) === 0);
  },
};

SC['SDC-04-24'] = {
  partial: 'step 1 (the missing "Huỷ phục hồi" button of each row, and the button of (c)) is a screen',
  prep: async (ctx) => {
    ctx.fx24 = {};
    // The entries (b), (d) and (e) of the scenario are its own. The restorations are made through the product (so they
    // keep the snapshot an undo reads), then dated as the scenario says: ended on the given Viet Nam day at noon.
    const aged = async (name, restoredOn, endedIso) => {
      const made = await linked(ctx, `M2-0424${name}`, { D: '2030-01-01' });
      const back = await restoreEntry(ctx, 'cb1', made.entry.id, { restoreDecisionNumber: `24${name}/QĐ-PH`, restoreDecisionDate: restoredOn });
      if (!ok2xx(back)) throw new Error(`fixture (${name}) could not be restored: ${said(back)}`);
      await ctx.pg.query(`UPDATE "stay_entries" SET "endedAt" = $2 WHERE "id" = $1`, [made.entry.id, endedIso]);
      return made;
    };
    ctx.fx24.a = await aged('a', '2026-11-01', '2026-11-01T05:00:00Z');
    ctx.fx24.b = await aged('b', '2026-12-03', '2026-12-03T05:00:00Z');
    ctx.fx24.c = await aged('c', '2026-12-04', '2026-12-04T05:00:00Z');
    ctx.fx24.d = await aged('d', '2026-12-09', '2026-12-09T05:00:00Z');
    await ctx.pg.query(`UPDATE "incidents" SET "status" = 'DA_GIAI_QUYET' WHERE "id" = $1`, [ctx.fx24.d.incident.id]);
    const caseId = await M.fixture(ctx.pg, (S) => S.legalCase(ctx.pg, `VA-M2-0424-${uniq()}`, { status: 'DANG_DIEU_TRA' }));
    const eId = await M.fixture(ctx.pg, (S) => S.entry(ctx.pg, `M2-0424e-${uniq()}`, { case: caseId, status: 'RESTORED', restore: ['24e/QĐ-PH', '2026-12-09'], decisionDate: '2026-03-03', D: '2030-01-01' }));
    await ctx.pg.query(`UPDATE "stay_entries" SET "recordSnapshot" = '{"action":"RESTORE"}', "endedAt" = '2026-12-09T05:00:00Z' WHERE "id" = $1`, [eId]);
    ctx.fx24.e = { entry: { id: eId } };
    return { entry: { 'SDC-04-24(b)': ctx.fx24.b.entry.id, 'SDC-04-24(d)': ctx.fx24.d.entry.id, 'SDC-04-24(e)': eId } };
  },
  run: async (s, ctx) => {
    s.adapter('(a) is a restored entry of this runner dated 01/11/2026 (the named R-PH-CU keeps no restore snapshot); the others are fixtures dated as the scenario says');
    const cases = [
      ['(a) 40 days ago', ctx.fx24.a.entry.id, /quá thời hạn/i],
      ['(b) the 8th day', ctx.fx24.b.entry.id, /quá thời hạn/i],
      ['(d) the Vụ việc moved on', ctx.fx24.d.entry.id, /trạng thái khác/i],
      ['(e) a governed Vụ án', ctx.fx24.e.entry.id, /hành động pháp lý/i],
    ];
    for (const [name, id, words] of cases) {
      const was = await ctx.q.entryById(id);
      const r = await undo(ctx, 'cb1', id, 'undo-restore', 'nhập nhầm quyết định của vụ khác');
      says(s, `${name}: the direct undo`, r, words);
      const now = await ctx.q.entryById(id);
      s.check(`${name}: the entry is unchanged ("Đã phục hồi")`, now.status === 'RESTORED' && new Date(now.updatedAt).getTime() === new Date(was.updatedAt).getTime(), [now.status]);
    }
    const inc = await ctx.q.incident(ctx.fx24.d.code);
    s.check('the Vụ việc of (d) is still where it was moved to', inc.status === 'DA_GIAI_QUYET', inc.status);
  },
};

SC['SDC-08-10'] = {
  gap: "chuỗi chỉ gồm 7 trong 15 thao tác (thiếu gắn, gộp, bỏ gộp, phục hồi, lưu trữ, hết thời hiệu, nhập Excel, xuất đầy đủ)",
  partial: 'the chain is driven for create, edit, review, manual limitation, delete, settings change and list export; attach, merge, un-merge, restore, archive, recognise-expiry, Excel import and the full export are not chained here; the audit-log screen and its search box are screens',
  skipBlocks: true,
  run: async (s, ctx, tc) => {
    s.adapter('the chain is a subset of the 15 operations; the audit rows are read by SQL instead of the audit-log screen');
    const crime = (await ctx.q.one(`SELECT "id" FROM "crimes" WHERE "articleNo" = 173 LIMIT 1`)).id;
    const made = await ctx.call('tt1', 'POST', '/stay-register/entries', {
      register: 'SUSPENSION', recordKind: 'CASE', requestKey: `m2-0810-${uniq()}`, crimeId: crime, severity: 'NGHIEM_TRONG', occurredOn: '2020-10-10',
      content: 'ZXQ-NOIDUNG-KIEMTRA lừa đảo qua mạng', decisionNumber: `810-${uniq()}/QĐ`, decisionDate: '2026-12-01', assignedTeamId: L.TEAMS.t1.id,
      accused: [{ fullName: 'ZXQ-BICAN Nguyễn Văn Kiểm', birthYear: 1985 }],
    });
    const entry = made.body?.data?.entry ?? made.body?.entry;
    s.check('create: a hand-typed Vụ án entry carrying the two marker strings', ok2xx(made) && !!entry?.id, said(made));
    if (!entry?.id) return;
    ctx.labels.entry = { 'SDC-08-10': entry.id };
    const stamp = async (id = entry.id) => iso((await ctx.q.entryById(id)).updatedAt);
    const edit = await ctx.call('tt1', 'PATCH', `/stay-register/entries/${entry.id}`, { expectedUpdatedAt: await stamp(), note: 'ghi chú kiểm toán' });
    s.check('edit: done', ok2xx(edit), said(edit));
    const review = await ctx.call('tt1', 'POST', `/stay-register/entries/${entry.id}/reviews`, { expectedUpdatedAt: await stamp(), reviewedOn: '2026-12-10', period: 'MONTH', conclusionId: (await ctx.q.one(`SELECT id FROM directories WHERE type = 'STAY_REVIEW_CONCLUSION' ORDER BY code LIMIT 1`)).id, content: 'Đã rà soát' });
    s.check('record a review: done', ok2xx(review), said(review));
    const manual = await ctx.call('tt1', 'POST', `/stay-register/entries/${entry.id}/limitation/manual`, { expectedUpdatedAt: await stamp(), endsOn: '2031-01-01', reason: 'theo quyết định mới của cơ quan' });
    s.check('manual change of the limitation day: done', ok2xx(manual), said(manual));
    const other = await manualEntry(ctx, 'M2-0810x');
    const gone = await ctx.call('tt1', 'DELETE', `/stay-register/entries/${other.id}?expectedUpdatedAt=${encodeURIComponent(iso(other.updatedAt))}`);
    s.check('delete of another hand-typed entry: done', ok2xx(gone), said(gone));
    const current = (await ctx.call('qt', 'GET', '/stay-register/settings')).body;
    const changed = await ctx.call('qt', 'PUT', '/stay-register/settings', { values: { ...Object.fromEntries(Object.entries(current).map(([k, v]) => [k, String(v)])), HAN_HUY_PHUC_HOI_NGAY: '7' } });
    s.check('settings change by qt: answered without a server error', changed.status < 500, said(changed));
    const refusedCall = await ctx.call('kq', 'POST', `/stay-register/entries/${entry.id}/reviews`, { expectedUpdatedAt: await stamp(), reviewedOn: '2026-12-10', period: 'MONTH' });
    const before = await ctx.q.count(`SELECT count(*) n FROM "audit_logs" WHERE "subjectId" = $1 AND "action" = 'STAY_ENTRY_REVIEWED'`, [entry.id]);
    s.check('a refused call (kq has no right) leaves no "done" audit row: still exactly one review row', refusedCall.status >= 400 && before === 1, [refusedCall.status, before]);
    // the blocks of the scenario, now that its named entry exists
    for (const [action, n] of [['STAY_ENTRY_CREATED', 1], ['STAY_ENTRY_UPDATED', 1], ['STAY_ENTRY_REVIEWED', 1], ['STAY_ENTRY_LIMITATION_ADJUSTED', 1]]) {
      const rows = await ctx.q.many(`SELECT "userId", "createdAt", "subjectId", "action" FROM "audit_logs" WHERE "subject" = 'SuspensionEntry' AND "subjectId" = $1 AND "action" = $2`, [entry.id, action]);
      s.check(`exactly ${n} audit row ${action} with the person, the time and the entry`, rows.length === n && rows[0].userId === L.userId('tt1') && rows[0].createdAt && rows[0].subjectId === entry.id, rows.length);
    }
    await M.runDbAssert(s, ctx, tc.db_assert);
    s.check('the marker strings are in no audit row of the registers (content and accused names stay out)', (await ctx.q.count(`SELECT count(*) n FROM "audit_logs" WHERE strpos("metadata"::text, 'ZXQ-') > 0 AND "action" LIKE 'STAY_%'`)) === 0);
  },
};

// ── release preparation of the rule version with the two new actions (runbook so-tdc-phat-hanh-quy-tac.md) ───────────
const NEW_ACTIONS = ['RESTORE_DISCONTINUED', 'DISCONTINUE_SUSPENDED'];
const OLD_ACTIONS = ['SUSPEND_INITIAL', 'DISCONTINUE_INITIAL', 'REVIEW_EXPIRY', 'DISCONTINUE_EXPIRED', 'RESTORE_SUSPENDED', 'CONCLUDE_INITIAL', 'SUSPEND_RESTORED'];
// The legal source of a TEST database. The runbook forbids a test source on production; this database is a scratch one.
const TEST_SOURCES = [{ id: 'synthetic-deadline-law', instrument: 'SYNTHETIC TEST ONLY - no statutory certification', provision: 'TEST-1', url: 'https://example.test/synthetic-provision', authority: 'Synthetic competent test authority', effectiveFrom: '2026-01-01', effectiveTo: '2030-01-01' }];
const effectOf = (code) => (code !== 'RESTORE_SUSPENDED' && code !== 'RESTORE_DISCONTINUED' ? { mode: 'PRESERVE' } : {
  mode: 'CALCULATE', algorithm: 'CIVIL_PERIOD', version: 1, phase: 'RESTORED', anchors: { restoration: 'payload.deadlineFacts.restoration' }, gravityPath: 'payload.deadlineFacts.gravity',
  // One period per gravity the scenarios restore a case with (SDC-12-05 restores a case "Nghiêm trọng").
  durations: [{ gravity: 'IT_NGHIEM_TRONG', value: 1, unit: 'MONTHS' }, { gravity: 'NGHIEM_TRONG', value: 2, unit: 'MONTHS' }],
  calendar: { id: 'synthetic-calendar', version: '1', effectiveFrom: '2026-01-01', effectiveTo: '2030-01-01', weekendDays: [0, 6], nonworkingDates: [], workingOverrides: [], sourceReferenceIds: ['synthetic-deadline-law'] },
  sourceReferenceIds: ['synthetic-deadline-law'],
});
const definitionOf = (codes) => ({ actions: codes.map((code) => ({ code, legalSources: TEST_SOURCES, deadlineEffect: effectOf(code) })) });

/** One step of the publication of a rule version, on the version as it is stored now. */
async function ruleStep(ctx, who, id, step) {
  const row = await ctx.q.one(`SELECT "revision", "updatedAt" FROM "case_rule_versions" WHERE "id" = $1`, [id]);
  return ctx.call(who, 'POST', `/cases/governance/rules/${id}/${step}`, { expectedUpdatedAt: iso(row.updatedAt), expectedRevision: row.revision });
}
const ruleDraft = (ctx, who, code, actions) => ctx.call(who, 'POST', '/cases/governance/rules', { code, requestKey: `m2-rule-${uniq()}`, effectiveFrom: '2026-01-01', effectiveTo: '2030-01-01', definition: definitionOf(actions) });

/** What an earlier run of this runner left: the versions holding the two new actions, with what hangs on them. */
async function resetRelease(ctx) {
  const ids = (await ctx.q.many(`SELECT "id" FROM "case_rule_versions" WHERE position('DISCONTINUE_SUSPENDED' in "definition"::text) > 0`)).map((r) => r.id);
  if (!ids.length) return 0;
  const requests = (await ctx.q.many(`SELECT "id" FROM "case_action_requests" WHERE "ruleVersionId" = ANY($1)`, [ids])).map((r) => r.id);
  const decisions = requests.length ? (await ctx.q.many(`SELECT "id" FROM "case_decisions" WHERE "requestId" = ANY($1)`, [requests])).map((r) => r.id) : [];
  if (decisions.length) await ctx.pg.query(`DELETE FROM "case_relations" WHERE "decisionId" = ANY($1)`, [decisions]);
  if (decisions.length) await ctx.pg.query(`DELETE FROM "case_decisions" WHERE "id" = ANY($1)`, [decisions]);
  if (requests.length) await ctx.pg.query(`DELETE FROM "case_action_requests" WHERE "id" = ANY($1)`, [requests]);
  await ctx.pg.query(`UPDATE "cases" SET "governanceRuleVersionId" = NULL WHERE "governanceRuleVersionId" = ANY($1)`, [ids]);
  await ctx.pg.query(`DELETE FROM "case_rule_versions" WHERE "id" = ANY($1)`, [ids]);
  return ids.length;
}

const capsOf = async (ctx, caseId) => (await ctx.call('cb1', 'GET', `/cases/${caseId}/actions/capabilities`)).body?.data?.actions ?? [];
const bodyCode = (r) => r.body?.error?.code ?? r.body?.code ?? null;

/** The whole release, once per run; both REL-RULE and SDC-03-28 read what it found. */
async function release(ctx) {
  if (ctx.release) return ctx.release;
  try {
    return await releaseInner(ctx);
  } finally {
    // The governance switch goes back to what it was: the other scenarios run with it as the sample set has it.
    await restoreFlag(ctx);
  }
}
async function releaseInner(ctx) {
  const memo = { checks: [], notes: [] };
  ctx.release = memo;
  const check = (name, ok, detail) => memo.checks.push({ name, ok: !!ok, detail });
  const flag = await ctx.q.one(`SELECT "enabled" FROM "feature_flags" WHERE "key" = 'CASE_GOVERNANCE_V1'`);
  memo.flagBefore = flag?.enabled;
  await ctx.pg.query(`UPDATE "feature_flags" SET "enabled" = true WHERE "key" = 'CASE_GOVERNANCE_V1'`);
  await L.sleep(1500); // the server caches the flags for a second
  const reset = await resetRelease(ctx);
  if (reset) memo.notes.push(`an earlier release of this runner was cleared first (${reset} version(s))`);
  // The state "right after the deployment": a published version that has the old actions and not the two new ones.
  let base = await ctx.q.one(`SELECT "id", "code" FROM "case_rule_versions" WHERE "status" = 'PUBLISHED' ORDER BY "publishedAt" DESC LIMIT 1`);
  if (!base) {
    const d = await ruleDraft(ctx, 'qt', 'UATSDC-BASE', OLD_ACTIONS);
    const id = d.body?.data?.id;
    const done = [await ruleStep(ctx, 'qt', id, 'validate'), await ruleStep(ctx, 'qt2', id, 'review'), await ruleStep(ctx, 'qt2', id, 'publish')];
    check('environment: the version of the state after deployment (7 old actions) is published by two different people', ok2xx(d) && done.every(ok2xx), [d.status, done.map((x) => x.status)]);
    memo.notes.push('the database held no published rule version: the version of the state "right after deployment" (the 7 old actions) was published first, by qt and qt2');
    base = await ctx.q.one(`SELECT "id", "code" FROM "case_rule_versions" WHERE "status" = 'PUBLISHED' ORDER BY "publishedAt" DESC LIMIT 1`);
  }
  memo.base = base;
  const va = (await ctx.q.caseOf('VA-2BC')).id;
  const dc = (await ctx.q.caseOf('VA-DC-1')).id;
  memo.cases = { va, dc };
  // Before the release.
  const before = { va: await capsOf(ctx, va), dc: await capsOf(ctx, dc) };
  for (const [key, code] of [['va', 'DISCONTINUE_SUSPENDED'], ['dc', 'RESTORE_DISCONTINUED']]) {
    const a = before[key].find((x) => x.code === code);
    check(`before: the capabilities of ${key === 'va' ? 'VA-2BC' : 'VA-DC-1'} give ${code} the reason ACTION_NOT_IN_PUBLISHED_RULE and no rule version`, !!a && a.reasons.includes('ACTION_NOT_IN_PUBLISHED_RULE') && (a.ruleVersionIds ?? []).length === 0 && a.allowed === false, a);
  }
  const requestsBefore = await ctx.q.count(`SELECT count(*) n FROM "case_action_requests" WHERE "caseId" = ANY($1)`, [[va, dc]]);
  for (const [caseId, code] of [[va, 'DISCONTINUE_SUSPENDED'], [dc, 'RESTORE_DISCONTINUED']]) {
    const c = await ctx.q.one(`SELECT "updatedAt" FROM "cases" WHERE "id" = $1`, [caseId]);
    const r = await ctx.call('cb1', 'POST', `/cases/${caseId}/actions`, { requestKey: `m2-0328-${uniq()}`, expectedUpdatedAt: iso(c.updatedAt), actionCode: code, ruleVersionId: base.id, payload: {} });
    check(`before: the direct create of ${code} is refused with the code ACTION_NOT_IN_PUBLISHED_RULE (HTTP 400, not 5xx)`, r.status === 400 && bodyCode(r) === 'ACTION_NOT_IN_PUBLISHED_RULE', [r.status, bodyCode(r)]);
  }
  check('before: no request was created and the two cases did not change', (await ctx.q.count(`SELECT count(*) n FROM "case_action_requests" WHERE "caseId" = ANY($1)`, [[va, dc]])) === requestsBefore);
  // qt drafts the replacement version (the same code: a replacement), holding the 7 old and the 2 new actions.
  const draft = await ruleDraft(ctx, 'qt', base.code, [...OLD_ACTIONS, ...NEW_ACTIONS]);
  const id = draft.body?.data?.id;
  memo.versionId = id;
  check('qt drafts the replacement version holding both new actions', ok2xx(draft) && !!id, said(draft));
  if (!id) return memo;
  check('qt validates the draft ("Kiểm tra cấu hình")', ok2xx(await ruleStep(ctx, 'qt', id, 'validate')));
  const self = await ruleStep(ctx, 'qt', id, 'review');
  check('qt reviewing the version qt drafted is refused (a second person is needed) and the version is not published', refused(self) && (await ctx.q.one(`SELECT "status" FROM "case_rule_versions" WHERE "id" = $1`, [id])).status === 'VALIDATED', said(self));
  const selfPublish = await ruleStep(ctx, 'qt', id, 'publish');
  check('qt publishing it is refused too', refused(selfPublish), said(selfPublish));
  check('qt2 reviews the version independently', ok2xx(await ruleStep(ctx, 'qt2', id, 'review')));
  check('qt2 publishes it', ok2xx(await ruleStep(ctx, 'qt2', id, 'publish')));
  await L.sleep(300);
  // After the release (runbook section 4, step 2).
  const after = { va: await capsOf(ctx, va), dc: await capsOf(ctx, dc) };
  for (const [key, code] of [['va', 'DISCONTINUE_SUSPENDED'], ['dc', 'RESTORE_DISCONTINUED']]) {
    const a = after[key].find((x) => x.code === code);
    check(`after: ${code} no longer has ACTION_NOT_IN_PUBLISHED_RULE and its ruleVersionIds hold the new version`, !!a && !a.reasons.includes('ACTION_NOT_IN_PUBLISHED_RULE') && (a.ruleVersionIds ?? []).includes(id), a);
  }
  const published = await ctx.q.many(`SELECT "id" FROM "case_rule_versions" WHERE "status" = 'PUBLISHED' AND position('RESTORE_DISCONTINUED' in "definition"::text) > 0 AND position('DISCONTINUE_SUSPENDED' in "definition"::text) > 0`);
  check('the database holds a PUBLISHED version with both codes', published.length >= 1, published.length);
  // A request can now be drafted for each action (the submit needs the whole decision facts: not driven here).
  for (const [caseId, code] of [[va, 'DISCONTINUE_SUSPENDED'], [dc, 'RESTORE_DISCONTINUED']]) {
    const c = await ctx.q.one(`SELECT "updatedAt" FROM "cases" WHERE "id" = $1`, [caseId]);
    const r = await ctx.call('cb1', 'POST', `/cases/${caseId}/actions`, { requestKey: `m2-0328b-${uniq()}`, expectedUpdatedAt: iso(c.updatedAt), actionCode: code, ruleVersionId: id, payload: { decision: { number: code === 'DISCONTINUE_SUSPENDED' ? '13/QĐ-ĐC' : '11/QĐ-PH', date: '2026-12-10', legalBasis: code === 'DISCONTINUE_SUSPENDED' ? 'hành vi không cấu thành tội phạm' : 'có căn cứ mới' } } });
    memo.draft = memo.draft ?? {};
    memo.draft[code] = { status: r.status, code: bodyCode(r), message: r.body?.error?.message };
    check(`after: the direct create of ${code} is no longer refused for the rule version (it answered ${r.status} ${bodyCode(r) ?? ''})`, bodyCode(r) !== 'ACTION_NOT_IN_PUBLISHED_RULE' && r.status < 500, [r.status, bodyCode(r)]);
  }
  // The two drafts only proved that the door is open; they are taken away so that no case carries a request of this run.
  await ctx.pg.query(`DELETE FROM "case_action_requests" WHERE "caseId" = ANY($1) AND "ruleVersionId" = $2 AND "status" = 'DRAFT'`, [[va, dc], id]);
  return memo;
}

async function restoreFlag(ctx) {
  if (ctx.release && ctx.release.flagBefore !== undefined && ctx.release.flagBefore !== null && !ctx.release.flagRestored) {
    ctx.release.flagRestored = true;
    await ctx.pg.query(`UPDATE "feature_flags" SET "enabled" = $1 WHERE "key" = 'CASE_GOVERNANCE_V1'`, [ctx.release.flagBefore]);
  }
}

async function releaseRule(s, ctx) {
  const memo = await release(ctx);
  for (const c of memo.checks) s.check(c.name, c.ok, c.detail);
  for (const n of memo.notes) s.adapter(n);
  s.partial('the screens of the runbook (sections 2 and 3: "Tạo bản thay thế", the buttons) are for browser.cjs');
}
SC['SDC-03-28'] = {
  partial: 'the disabled buttons with their sentence and the "Đang chờ duyệt" label of the rows are screens',
  skipBlocks: false,
  run: async (s, ctx) => {
    s.adapter('the environment holds no published rule version: the state right after deployment was made through the product (see REL-RULE)');
    const memo = await release(ctx);
    for (const c of memo.checks) s.check(c.name, c.ok, c.detail);
    await X.submitAfterRelease(s, ctx);
  },
};

SC['SDC-10-02'] = {
  partial: 'the spinner, the disabled button while writing and the browser staying responsive with 2,000 preview rows are screens',
  runs: ['perf_budget'],
  skipBlocks: true,
  run: async (s, ctx) => {
    s.adapter('the register holds about 700 entries here, not 5,000 (the budgets are absolute, so they apply as written)');
    const before = await ctx.q.count(`SELECT count(*) n FROM "stay_entries"`);
    const t0 = Date.now();
    const pv = await M.uploadPreview(ctx, 'tt1', 'F-2000');
    const previewMs = Date.now() - t0;
    const d = pv.data ?? {};
    s.check(`the preview of F-2000 is complete in at most 20 s (took ${previewMs} ms)`, ok2xx(pv) && previewMs <= 20000, said(pv));
    s.check('the preview reads 2,000 rows and offers the confirm', Number(totalsOf(d).rows) === 2000 && d.canConfirm === true, [totalsOf(d), d.canConfirm]);
    const t1 = Date.now();
    const confirm = await ctx.call('tt1', 'POST', '/stay-register/import/confirm', { previewId: d.previewId, choices: [] });
    const confirmMs = Date.now() - t1;
    const result = confirm.body?.data ?? confirm.body ?? {};
    s.check(`the confirm is done in at most 30 s (took ${confirmMs} ms)`, ok2xx(confirm) && confirmMs <= 30000, said(confirm));
    s.check('the result is "added 2,000, updated 0, skipped 0"', Number(result.added) === 2000 && Number(result.updated) === 0 && Number(result.skipped) === 0, result);
    s.check('the total number of entries rose by exactly 2,000', (await ctx.q.count(`SELECT count(*) n FROM "stay_entries"`)) === before + 2000);
  },
};

// ── the direct door of a Vụ án (PUT /cases/:id, POST /cases) ─────────────────────────────────────────────────────────
const SUSPEND_CASE = { status: 'TAM_DINH_CHI', ngayTamDinhChi: '2026-12-09', lyDoTamDinhChiVuAn: ['CHUA_CO_KET_QUA_GIAM_DINH'] };
const putCase = (ctx, who, caseId, body) => ctx.call(who, 'PUT', `/cases/${caseId}`, body);
const entriesOfCaseId = (ctx, caseId, register) =>
  ctx.q.many(`SELECT "id", "status"::text AS status, "previousStatus"::text AS "previousStatus", "missingInfo" FROM "stay_entries" WHERE "caseId" = $1 AND "register"::text = $2 ORDER BY "createdAt"`, [caseId, register]);
const caseRow = (ctx, id) => ctx.q.one(`SELECT "status"::text AS status, "soLanTamDinhChi" FROM "cases" WHERE "id" = $1`, [id]);

async function ungovernedCase(ctx, label) {
  return M.fixture(ctx.pg, (S) => S.legalCase(ctx.pg, `VA-C-${label}-${uniq()}`, { status: 'DANG_DIEU_TRA', severity: 'NGHIEM_TRONG', occurredOn: '2020-05-05' }));
}
let VA_C = null;
SC['SDC-03-24'] = {
  partial: 'step 2-3 (the register screen filtered by VA-C, the case form) are screens',
  run: async (s, ctx) => {
    s.adapter('VA-C is a fixture case of this runner (not yet taken over by governance)');
    VA_C = await ungovernedCase(ctx, '0324');
    const r = await putCase(ctx, 'cb1', VA_C, SUSPEND_CASE);
    s.check('the direct edit succeeds', ok2xx(r), said(r));
    s.check('VA-C is "Tạm đình chỉ"', (await caseRow(ctx, VA_C)).status === 'TAM_DINH_CHI');
    const entries = await entriesOfCaseId(ctx, VA_C, 'SUSPENSION');
    s.check('the register holds exactly one entry of VA-C, in force, status before "Đang điều tra", flagged "Thiếu thông tin"', entries.length === 1 && entries[0].status === 'ACTIVE' && entries[0].previousStatus === 'DANG_DIEU_TRA' && entries[0].missingInfo === true, entries);
    s.check('the number of suspensions of the case is 1', Number((await caseRow(ctx, VA_C)).soLanTamDinhChi) === 1, await caseRow(ctx, VA_C));
  },
};
SC['SDC-03-25'] = {
  partial: 'the register screens of steps 2-3 are screens',
  gap: 'bước 3 (đưa VA-C sang Đình chỉ và đọc Sổ đình chỉ): thân lệnh Đình chỉ của Vụ án chưa dựng',
  run: async (s, ctx) => {
    s.adapter('VA-C is a fixture case of this runner; it is put into suspension first, as SDC-03-24 leaves it');
    const caseId = await ungovernedCase(ctx, '0325');
    const first = await putCase(ctx, 'cb1', caseId, SUSPEND_CASE);
    s.check('precondition: VA-C is suspended with one entry in force', ok2xx(first) && (await entriesOfCaseId(ctx, caseId, 'SUSPENSION')).filter((e) => e.status === 'ACTIVE').length === 1, said(first));
    const back = await putCase(ctx, 'cb1', caseId, { status: 'DANG_DIEU_TRA', soQuyetDinhPhucHoi: '04/QĐ-PH', ngayPhucHoi: '2026-12-10' });
    s.check('the edit back to "Đang điều tra" succeeds', ok2xx(back), said(back));
    s.check('VA-C is "Đang điều tra"', (await caseRow(ctx, caseId)).status === 'DANG_DIEU_TRA');
    const entries = await entriesOfCaseId(ctx, caseId, 'SUSPENSION');
    s.check('its register entry is "Đã phục hồi" and none of VA-C is in force', entries.length === 1 && entries[0].status === 'RESTORED' && !entries.some((e) => e.status === 'ACTIVE'), entries);
  },
};
SC['SDC-03-26'] = {
  partial: 'the two registers and the status history screens of step 4 are screens',
  run: async (s, ctx) => {
    s.adapter('VA-DT-2 is given the governance mark (governanceRevision 1) the scenario assumes; VA-2BC already carries it');
    const dt2 = (await ctx.q.caseOf('VA-DT-2')).id;
    const bc = (await ctx.q.caseOf('VA-2BC')).id;
    await ctx.pg.query(`UPDATE "cases" SET "governanceRevision" = GREATEST("governanceRevision", 1) WHERE "id" = ANY($1)`, [[dt2, bc]]);
    const before = { dt2: await caseRow(ctx, dt2), bc: await caseRow(ctx, bc), dt2Entries: await ctx.q.count(`SELECT count(*) n FROM "stay_entries" WHERE "caseId" = $1`, [dt2]), bcEntry: (await ctx.q.entryById(idOf('R-VA-2BC'))).status };
    const bodies = [
      ['VA-DT-2 to Tạm đình chỉ', dt2, SUSPEND_CASE],
      ['VA-DT-2 to Đình chỉ', dt2, { status: 'DINH_CHI' }],
      ['VA-2BC to Đang điều tra', bc, { status: 'DANG_DIEU_TRA', soQuyetDinhPhucHoi: '04/QĐ-PH', ngayPhucHoi: '2026-12-10' }],
    ];
    const historyRows = () => ctx.q.count(`SELECT count(*) n FROM "case_status_history" WHERE "caseId" = ANY($1)`, [[dt2, bc]]);
    const history0 = await historyRows();
    const round = async (label) => {
      for (const [name, id, body] of bodies) {
        const r = await putCase(ctx, 'cb1', id, body);
        says(s, `${label}: ${name}: it must be done by a legal action`, r, /hành động pháp lý/i);
      }
    };
    await round('switch as found');
    const flag = (await ctx.q.one(`SELECT "enabled" FROM "feature_flags" WHERE "key" = 'CASE_GOVERNANCE_V1'`)).enabled;
    try {
      await ctx.pg.query(`UPDATE "feature_flags" SET "enabled" = $1 WHERE "key" = 'CASE_GOVERNANCE_V1'`, [!flag]);
      await L.sleep(1500);
      await round('switch flipped');
    } finally {
      await ctx.pg.query(`UPDATE "feature_flags" SET "enabled" = $1 WHERE "key" = 'CASE_GOVERNANCE_V1'`, [flag]);
      await L.sleep(1200);
    }
    const after = { dt2: await caseRow(ctx, dt2), bc: await caseRow(ctx, bc), dt2Entries: await ctx.q.count(`SELECT count(*) n FROM "stay_entries" WHERE "caseId" = $1`, [dt2]), bcEntry: (await ctx.q.entryById(idOf('R-VA-2BC'))).status };
    s.check('no new row in the status history of the two cases', (await historyRows()) === history0, [history0, await historyRows()]);
    s.check('nothing moved: VA-DT-2 still "Đang điều tra" with no entry, VA-2BC still "Tạm đình chỉ" with R-VA-2BC in force', JSON.stringify(before) === JSON.stringify(after) && after.dt2.status === 'DANG_DIEU_TRA' && after.bc.status === 'TAM_DINH_CHI' && after.bcEntry === 'ACTIVE' && after.dt2Entries === 0, [before, after]);
  },
};
SC['SDC-03-29'] = {
  partial: 'the screens of step 4 (search by the three names) are screens',
  run: async (s, ctx) => {
    const cases = () => ctx.q.count(`SELECT count(*) n FROM "cases"`);
    const stays = () => ctx.q.count(`SELECT count(*) n FROM "stay_entries"`);
    const n0 = await cases();
    const e0 = await stays();
    const body = (name, extra = {}) => ({ name, caseProvenance: 'DIRECT_DISCOVERY', assignedTeamId: L.TEAMS.t1.id, investigatorId: L.userId('cb1'), receiveDate: '2026-12-10', soQuyetDinhKhoiTo: `KT-${name}-${uniq()}`, ngayKhoiTo: '2026-12-09', ...extra });
    const tag0 = uniq();
    const a = await ctx.call('cb1', 'POST', '/cases', body(`ZXQ-TDC-${tag0}`, SUSPEND_CASE));
    s.check('the create with status Tạm đình chỉ is refused with a code (not 5xx)', refused(a), said(a));
    const b = await ctx.call('cb1', 'POST', '/cases', body(`ZXQ-DC-${tag0}`, { status: 'DINH_CHI' }));
    s.check('the create with status Đình chỉ is refused with a code (not 5xx)', refused(b), said(b));
    const c = await ctx.call('cb1', 'POST', '/cases', body(`ZXQ-THUONG-${tag0}`));
    s.check('the create without status makes the case, in "Tiếp nhận"', ok2xx(c) && (await ctx.q.one(`SELECT "status"::text AS status FROM "cases" WHERE "name" = $1`, [`ZXQ-THUONG-${tag0}`]))?.status === 'TIEP_NHAN', said(c));
    s.check('the number of cases rose by exactly 1', (await cases()) === n0 + 1, [n0, await cases()]);
    s.check('no case is named ZXQ-TDC or ZXQ-DC', (await ctx.q.count(`SELECT count(*) n FROM "cases" WHERE "name" IN ($1, $2)`, [`ZXQ-TDC-${tag0}`, `ZXQ-DC-${tag0}`])) === 0);
    s.check('the number of entries of the two registers is unchanged', (await stays()) === e0, [e0, await stays()]);
  },
};

// ── scenarios with a settable clock, the alert job, seeded faults and workbooks (m2-more.cjs) ─────────────────────────
X.examplesMore = {};
require('./m2-more.cjs')(X, { uniq, says, linked, manualEntry, dayOf, statusOf });
require('./m2-governance.cjs')(X, { uniq });
X.releaseNow = (ctx) => release(ctx);
// The pieces of the release a screen scenario drives apart: the state before the two new actions, and the old version.
X.ruleTools = { resetRelease, ruleDraft, ruleStep, OLD_ACTIONS };
require('./m2-rest.cjs')(X, { uniq, says, linked, manualEntry, dayOf, statusOf });
