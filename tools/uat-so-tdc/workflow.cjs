/**
 * Milestone 1 UAT of the suspension register: the API and command-line scenarios of uat/approved, through the real
 * HTTP API on a LOCAL stack, permissions in ENFORCE mode. The screen scenarios are in browser.cjs; the before/after
 * regression scenarios are in uat/run/so-tdc-baseline. Scope: .superpowers/sdd/PLAN/m1-uat-scope.md.
 *
 *   node tools/uat-so-tdc/seed.cjs && node tools/uat-so-tdc/run.cjs          (run.cjs starts the server)
 *   UAT_ONLY=SDC-03-03,SDC-04-26 node tools/uat-so-tdc/run.cjs
 *
 * ORACLE: the expected results written in the scenarios. Nothing expected is read from the product. Rows are read by
 * SQL where the scenario reads "the record" or "the history"; a scenario whose screen step was replaced that way is
 * reported as PASS (adapter), and a part that is not driven at all makes it NOT RUN.
 *
 * E2E_DB (seed.cjs), E2E_BASE default http://127.0.0.1:3947/api/v1.
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const L = require('./lib.cjs');
const session = require('./session.cjs');

const BASE = L.localHttp(process.env.E2E_BASE || 'http://127.0.0.1:3947/api/v1', 'E2E_BASE');
const ok2xx = (r) => r.status >= 200 && r.status < 300;
const refusedByRule = (r) => r.status >= 400 && r.status < 500;
const said = (r) => [r.status, r.body?.error?.code, r.body?.error?.message ?? r.body?.message].join(' ');
const REASON = 'CHUA_CO_KET_QUA_GIAM_DINH';

/** Suspension body of SDC-03-01. */
const suspension = (over = {}) => ({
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

(async () => {
  const x = await session.open(BASE);
  const { call, q, pg, scenario, sample } = x;
  const status = (who, code, body) => q.incident(code).then((i) => call(who, 'PATCH', `/incidents/${i.id}/status`, body));
  const statusOf = async (code) => (await q.incident(code))?.status;
  /** The rows the history gained since `before`, as "FROM>TO". */
  const gained = async (code, before) => (await q.history(code)).slice(before.length);
  const arrows = (rows) => rows.map((r) => `${r.from}>${r.to}`);

  await scenario('SDC-03-03', 'a failure while the register entry is written leaves the incident unchanged', { clock: true }, async (s) => {
    const before = await q.incident('VV-XM-1');
    const history = await q.history('VV-XM-1');
    const counters = await q.many(`SELECT "register"::text, "year", "lastNumber" FROM "stay_code_counters" ORDER BY 1, 2`);
    // The fault of the precondition: creating a register entry always fails (scratch database only, dropped below).
    await pg.query(`CREATE OR REPLACE FUNCTION uat_fail_stay_insert() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'UAT injected fault'; END $$`);
    await pg.query(`CREATE TRIGGER uat_fail_stay_insert BEFORE INSERT ON "stay_entries" FOR EACH ROW EXECUTE FUNCTION uat_fail_stay_insert()`);
    try {
      const failed = await status('cb1', 'VV-XM-1', suspension());
      s.check('the command answers an error with a message', failed.status >= 400 && !!(failed.body?.error?.message ?? failed.body?.message), said(failed));
      const after = await q.incident('VV-XM-1');
      s.check('the incident stays "Đang xác minh"', after.status === 'DANG_XAC_MINH', after.status);
      s.check('no new history row', (await gained('VV-XM-1', history)).length === 0);
      s.check('the decision cells stay empty and the count does not move', !after.soQuyetDinhTamDinhChiVV && !after.ngayTamDinhChiVV && after.soLanTamDinhChiVV === before.soLanTamDinhChiVV, after);
      s.check('no register entry of the incident', (await q.entriesOf('VV-XM-1')).length === 0);
      const now = await q.many(`SELECT "register"::text, "year", "lastNumber" FROM "stay_code_counters" ORDER BY 1, 2`);
      s.check('no register code was consumed', JSON.stringify(now) === JSON.stringify(counters), [counters, now]);
    } finally {
      await pg.query(`DROP TRIGGER IF EXISTS uat_fail_stay_insert ON "stay_entries"`);
      await pg.query(`DROP FUNCTION IF EXISTS uat_fail_stay_insert()`);
    }
    const again = await status('cb1', 'VV-XM-1', suspension());
    s.check('with the fault off the command succeeds', ok2xx(again), said(again));
    s.check('and makes exactly one entry', (await q.entriesOf('VV-XM-1')).length === 1);
  });

  await scenario('SDC-04-26', 'old route: an incident already suspended without an entry is moved to "Phục hồi nguồn tin"', async (s) => {
    s.adapter('history and register read from the database instead of the screens (steps 2 and 3)');
    const history = await q.history('VV-TDC-CU');
    const res = await status('cb1', 'VV-TDC-CU', { status: 'PHUC_HOI_NGUON_TIN', decisionNumber: '05/QĐ-PH', decisionDate: '2026-12-10' });
    s.check('the command succeeds without a basis', ok2xx(res), said(res));
    s.check('the incident is "Đang xác minh" (the status before, from the history)', (await statusOf('VV-TDC-CU')) === 'DANG_XAC_MINH', await statusOf('VV-TDC-CU'));
    const rows = await gained('VV-TDC-CU', history);
    s.check('two history rows: restore first, then the status before', JSON.stringify(arrows(rows)) === JSON.stringify(['TAM_DINH_CHI>PHUC_HOI_NGUON_TIN', 'PHUC_HOI_NGUON_TIN>DANG_XAC_MINH']), arrows(rows));
    s.check('exactly 1 millisecond apart', rows.length === 2 && Number(rows[1].ms) - Number(rows[0].ms) === 1, rows);
    const entries = await q.entriesOf('VV-TDC-CU');
    s.check('exactly one entry: source "Dữ liệu cũ", "Đã phục hồi"', entries.length === 1 && entries[0].source === 'LEGACY' && entries[0].status === 'RESTORED', entries);
    s.check('restore decision "05/QĐ-PH" of 10/12/2026, restore basis empty', entries[0]?.restoreDecisionNumber === '05/QĐ-PH' && entries[0]?.restored === '2026-12-10' && !entries[0]?.restoreBasis, entries[0]);
    s.check('no entry in force', !entries.some((e) => e.status === 'ACTIVE'));
  });

  await scenario('SDC-08-13', 'the gate turns red on a native select in the register folder', async (s) => {
    // Not under the user's temp folder: Vite cannot load a setup file below a path that holds spaces.
    fs.mkdirSync(L.OUT, { recursive: true });
    const work = fs.mkdtempSync(path.join(L.OUT, 'gate-copy-'));
    const front = path.join(work, 'frontend');
    const link = path.join(front, 'node_modules');
    try {
      const from = path.join(L.ROOT, 'frontend');
      fs.cpSync(path.join(from, 'src'), path.join(front, 'src'), { recursive: true });
      for (const f of fs.readdirSync(from).filter((n) => /\.(json|ts|js|mjs|cjs|html)$/.test(n))) fs.copyFileSync(path.join(from, f), path.join(front, f));
      fs.copyFileSync(path.join(L.ROOT, 'VERSION'), path.join(work, 'VERSION'));
      fs.symlinkSync(path.join(from, 'node_modules'), link, 'junction');
      const gate = () =>
        spawnSync(process.execPath, [path.join(link, 'vitest/vitest.mjs'), 'run', 'src/pages/__tests__/soKhongDungSelectThuong.gate.test.ts', '--no-coverage'], { cwd: front, encoding: 'utf8', timeout: 300_000 });
      const first = gate();
      s.check('run 1: the gate is green', first.status === 0, `${first.stdout}\n${first.stderr}`.slice(-600));
      const target = path.join(front, 'src/features/stay-register/components/StayRegisterGate.tsx');
      const original = fs.readFileSync(target, 'utf8');
      fs.writeFileSync(target, `${original}\nexport const UatSeeded = () => <select><option>x</option></select>;\n`);
      const second = gate();
      s.check('run 2: the gate is red and names the file', second.status !== 0 && `${second.stdout}${second.stderr}`.includes('StayRegisterGate.tsx'), `${second.stdout}\n${second.stderr}`.slice(-600));
      fs.writeFileSync(target, original);
      const third = gate();
      s.check('run 3: the gate is green again', third.status === 0, `${third.stdout}\n${third.stderr}`.slice(-600));
    } finally {
      // The link first, so that removing the copy never walks into the real node_modules.
      if (fs.existsSync(link)) fs.rmdirSync(link);
      fs.rmSync(work, { recursive: true, force: true });
    }
  });

  await scenario('SDC-08-20', 'PUT /incidents/:id with register columns keeps what the register wrote', { clock: true }, async (s) => {
    s.adapter('forms and the history tab read from the database (steps 3 and 4); the list cell is SDC-01/04 screen ground');
    const cells = (i) => JSON.stringify([i.soQuyetDinhTamDinhChiVV, i.ngayTamDinhChiVV, i.lyDoTamDinhChiVuViec, i.canCuTamDinhChi, i.ngayHetThoiHieuVV, i.daRaSoatVV]);
    const restored = (i) => JSON.stringify([i.soQuyetDinhPhucHoiVV, i.ngayPhucHoiVV, i.ketQuaPhucHoiVuViec]);
    const one = await q.incident('VV-DO-1');
    const p = await q.incident('VV-R-PH-1');
    const entry1 = await q.entry('R-DO-1');
    const entryP = await q.entry('R-PH-1');
    const changes = () => q.count(`SELECT count(*) n FROM "stay_entry_changes" WHERE "entryId" = ANY($1)`, [[entry1.id, entryP.id]]);
    const changesBefore = await changes();
    const a = await call('cb1', 'PUT', `/incidents/${one.id}`, {
      ghiChuKhac: 'bổ sung biên bản ngày 10/12', soQuyetDinhTamDinhChiVV: '999/QĐ', ngayTamDinhChiVV: '2020-01-01',
      lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'], canCuTamDinhChi: 'sửa thử', ngayHetThoiHieuVV: '2040-01-01', daRaSoatVV: true,
    });
    const b = await call('cb1', 'PUT', `/incidents/${p.id}`, {
      ghiChuKhac: 'bổ sung lời khai', soQuyetDinhPhucHoiVV: '999/QĐ-PH', ngayPhucHoiVV: '2020-01-01', ketQuaPhucHoiVuViec: 'CHUYEN_CO_QUAN_KHAC',
    });
    s.check('both commands succeed', ok2xx(a) && ok2xx(b), [said(a), said(b)]);
    const one2 = await q.incident('VV-DO-1');
    const p2 = await q.incident('VV-R-PH-1');
    s.check('both new notes are stored', one2.ghiChuKhac === 'bổ sung biên bản ngày 10/12' && p2.ghiChuKhac === 'bổ sung lời khai', [one2.ghiChuKhac, p2.ghiChuKhac]);
    s.check('VV-DO-1: suspension decision, reasons, basis, limitation date and review mark unchanged', cells(one2) === cells(one), [cells(one), cells(one2)]);
    s.check('VV-P: restoration number, date and result unchanged', restored(p2) === restored(p), [restored(p), restored(p2)]);
    const entry1b = await q.entry('R-DO-1');
    s.check('both entries unchanged, limitation date of R-DO-1 still 14/02/2027', entry1b.updatedAt.getTime() === entry1.updatedAt.getTime() && (await q.day('stay_entries', 'limitationEndsOn', entry1.id)) === '2027-02-14' && (await q.entry('R-PH-1')).updatedAt.getTime() === entryP.updatedAt.getTime());
    s.check('no new history row on either entry', (await changes()) === changesBefore);
  });

  await scenario('SDC-08-22', 'the database refuses a second entry in force, a kind that does not match, a repeated request key', { clock: true }, async (s) => {
    s.adapter('entries counted in the database instead of on the list');
    const total = () => q.count(`SELECT count(*) n FROM "stay_entries"`);
    const before = await total();
    const inc = await q.incident('VV-DO-1');
    const va = await q.one(`SELECT "id" FROM "cases" WHERE "caseCode" = 'VA-2BC'`);
    const insert = async (row) => {
      try {
        await sample.insert(pg, 'stay_entries', { id: `uat-x-${randomUUID()}`, code: `TDC-2026-9${String(Math.floor(Math.random() * 1e4)).padStart(4, '0')}`, register: 'SUSPENSION', source: 'MANUAL', status: 'ACTIVE', reasonCodes: '{}', updatedAt: new Date().toISOString(), ...row });
        return { refused: false };
      } catch (err) {
        return { refused: true, code: err.code, constraint: err.constraint, message: err.message };
      }
    };
    const r1 = await insert({ recordKind: 'INCIDENT', incidentId: inc.id });
    const r2 = await insert({ recordKind: 'CASE', caseId: va.id });
    s.check('turns 1 and 2: unique index violations', r1.code === '23505' && r2.code === '23505', [r1, r2]);
    s.check('by two different indexes', !!r1.constraint && !!r2.constraint && r1.constraint !== r2.constraint, [r1.constraint, r2.constraint]);
    const r3 = await insert({ recordKind: 'INCIDENT', caseId: va.id });
    const r4 = await insert({ recordKind: 'CASE', incidentId: inc.id });
    s.check('turns 3 and 4: check constraint violations (kind against record key)', r3.code === '23514' && r4.code === '23514', [r3, r4]);
    await pg.query('BEGIN');
    const control = await insert({ recordKind: 'INCIDENT', incidentId: inc.id, status: 'RESTORED' });
    await pg.query('ROLLBACK');
    s.check('control: an ended entry of VV-DO-1 can be inserted', !control.refused, control);
    const crime = (await q.one(`SELECT "id" FROM "crimes" WHERE "articleNo" = 173 LIMIT 1`)).id;
    const key = randomUUID();
    const body = { register: 'SUSPENSION', recordKind: 'INCIDENT', requestKey: key, crimeId: crime, content: 'Kiểm khoá yêu cầu', decisionNumber: '411/QĐ', decisionDate: '2026-12-09', assignedTeamId: L.TEAMS.t1.id };
    const first = await call('cb1', 'POST', '/stay-register/entries', body);
    const second = await call('cb1', 'POST', '/stay-register/entries', body);
    s.check('both sends are answered without error', ok2xx(first) && ok2xx(second), [said(first), said(second)]);
    s.check('the register holds exactly one "411/QĐ"', (await q.count(`SELECT count(*) n FROM "stay_entries" WHERE "decisionNumber" = '411/QĐ'`)) === 1);
    const r5 = await insert({ recordKind: 'INCIDENT', requestKey: key });
    s.check('a second row with the same request key is refused by the database', r5.code === '23505', r5);
    s.check('the register grew by exactly 1', (await total()) === before + 1, [before, await total()]);
    const active = async (column, id) => q.count(`SELECT count(*) n FROM "stay_entries" WHERE "${column}" = $1 AND "status" = 'ACTIVE' AND "register" = 'SUSPENSION'`, [id]);
    s.check('VV-DO-1 and VA-2BC still have one entry in force each', (await active('incidentId', inc.id)) === 1 && (await active('caseId', va.id)) === 1);
  });

  await scenario('SDC-10-09', 'codes come from a counter per register and year, 20 at once, never reused', { clock: true }, async (s) => {
    const crime = (await q.one(`SELECT "id" FROM "crimes" WHERE "articleNo" = 173 LIMIT 1`)).id;
    const body = (number, date, over = {}) => ({ register: 'SUSPENSION', recordKind: 'INCIDENT', requestKey: randomUUID(), crimeId: crime, content: `Mã đồng thời ${number}`, decisionNumber: number, decisionDate: date, assignedTeamId: L.TEAMS.t1.id, ...over });
    const maxOf = async (prefix) => (await q.one(`SELECT max("code") AS m FROM "stay_entries" WHERE "code" LIKE $1`, [`${prefix}-%`]))?.m ?? `${prefix}-00000`;
    // Precondition of the scenario: the code of the newest petition is written down before anything else.
    const newPetition = () => call('tt1', 'POST', '/petitions', { receivedDate: '2026-12-11', senderIsAnonymous: true, petitionType: 'TO_CAO', crimeChinhId: crime, summary: 'UAT dãy số đơn thư' });
    const sttOf = (r) => String(L.data(r)?.stt ?? '');
    const firstPetition = await newPetition();
    const start = await maxOf('TDC-2025');
    const others = () => q.many(`SELECT * FROM "document_number_counters" ORDER BY "id"`);
    const countersBefore = JSON.stringify(await others());
    const sent = await Promise.all(Array.from({ length: 20 }, (_, i) => call('tt1', 'POST', '/stay-register/entries', body(`${501 + i}/QĐ`, '2025-05-15'))));
    s.check('all 20 succeed', sent.every(ok2xx), sent.filter((r) => !ok2xx(r)).map(said));
    const created = sent.map((r) => L.data(r)?.entry ?? L.data(r)).filter((e) => e?.code);
    const codes = created.map((e) => e.code);
    s.check('20 different TDC-2025-NNNNN codes, all above the largest before', new Set(codes).size === 20 && codes.every((c) => /^TDC-2025-\d{5}$/.test(c) && c > start), [start, codes]);
    const dc = await call('tt1', 'POST', '/stay-register/entries', body('601/QĐ', '2025-05-15', { register: 'DISCONTINUATION', recordKind: 'CASE' }));
    const y2024 = await call('tt1', 'POST', '/stay-register/entries', body('602/QĐ', '2024-05-15'));
    s.check('the discontinuation register has its own DC-2025 series', /^DC-2025-\d{5}$/.test((L.data(dc)?.entry ?? L.data(dc))?.code ?? ''), said(dc));
    s.check('2024 has its own TDC-2024 series', /^TDC-2024-\d{5}$/.test((L.data(y2024)?.entry ?? L.data(y2024))?.code ?? ''), said(y2024));
    const top = created.slice().sort((a, b) => (a.code < b.code ? 1 : -1))[0];
    if (top) {
      const read = L.data(await call('tt1', 'GET', `/stay-register/entries/${top.id}`));
      const gone = await call('tt1', 'DELETE', `/stay-register/entries/${top.id}?expectedUpdatedAt=${encodeURIComponent(read?.updatedAt)}`);
      s.check('the entry with the largest code is deleted', ok2xx(gone), said(gone));
      const next = await call('tt1', 'POST', '/stay-register/entries', body('603/QĐ', '2025-05-20'));
      const code = (L.data(next)?.entry ?? L.data(next))?.code ?? '';
      s.check('the next code is above the deleted one', code > top.code, [top.code, code, said(next)]);
    }
    s.check('no other document number counter moved', JSON.stringify(await others()) === countersBefore);
    const petition = await newPetition();
    if (!ok2xx(firstPetition) || !ok2xx(petition)) s.notRun('a new petition takes the next number of the petition series', `POST /petitions answered ${said(firstPetition)} and ${said(petition)}`);
    else {
      const [year, number] = sttOf(firstPetition).split('-');
      const next = sttOf(petition).split('-');
      s.check('the new petition takes exactly the next number of the petition series', next[0] === year && Number(next[1]) === Number(number) + 1, [sttOf(firstPetition), sttOf(petition)]);
    }
  });

  // ── folder 11: the post-deploy halves whose expected results are absolute (the "before" halves ran already) ──
  const fresh = async (code, over = {}) => {
    await sample.incident(pg, code, { status: 'TIEP_NHAN', ...over });
    return code;
  };
  const step = async (who, code, body) => {
    const before = await q.history(code);
    const res = await status(who, code, body);
    return { res, after: await statusOf(code), rows: await gained(code, before) };
  };
  const passed = (s, name, r, from, to) => s.check(name, ok2xx(r.res) && r.after === to && r.rows.length === 1 && arrows(r.rows)[0] === `${from}>${to}`, [said(r.res), r.after, arrows(r.rows)]);

  await scenario('SDC-11-03', 'status changes unrelated to suspension work as before', { clock: true }, async (s) => {
    s.adapter('the four chains of the screen were sent as the same requests by direct call (step 1)');
    const codes = [];
    for (let i = 1; i <= 9; i += 1) codes.push(await fresh(`VV-1103-${i}`));
    const decision = (n) => ({ decisionNumber: `${n}/QĐ-HQ`, decisionDate: '2026-12-10' });
    for (const [i, offset] of [[0, 0], [1, 4]]) {
      const [a, b, c, d] = codes.slice(offset, offset + 4);
      passed(s, `set ${i + 1} (1) received to assigned`, await step('cb1', a, { status: 'DA_PHAN_CONG', ...decision(1) }), 'TIEP_NHAN', 'DA_PHAN_CONG');
      passed(s, `set ${i + 1} (2) assigned to resolved`, await step('cb1', a, { status: 'DA_GIAI_QUYET' }), 'DA_PHAN_CONG', 'DA_GIAI_QUYET');
      await step('cb1', b, { status: 'DANG_XAC_MINH' });
      passed(s, `set ${i + 1} (3) to "không khởi tố"`, await step('cb1', b, { status: 'KHONG_KHOI_TO', lyDoKhongKhoiTo: 'KHONG_CO_SU_VIEC', ...decision(2) }), 'DANG_XAC_MINH', 'KHONG_KHOI_TO');
      void c;
      await step('cb1', d, { status: 'DANG_XAC_MINH' });
      const inc = await q.incident(d);
      const res = await call('cb1', 'POST', `/incidents/${inc.id}/prosecute`, { caseName: `Vụ án từ ${d}`, prosecutionDecision: `QĐ-KT-${d}`, prosecutionDate: '2026-12-10' });
      s.check(`set ${i + 1} (4) prosecute answers 201, the incident is "đã chuyển vụ án", a case exists`, res.status === 201 && (await statusOf(d)) === 'DA_CHUYEN_VU_AN' && (await q.count(`SELECT count(*) n FROM "cases" WHERE "name" = $1`, [`Vụ án từ ${d}`])) === 1, [said(res), await statusOf(d)]);
    }
    const ninth = codes[8];
    await step('cb1', ninth, { status: 'DANG_XAC_MINH' });
    const r = await step('cb1', ninth, { status: 'DA_CHUYEN_VU_AN' });
    s.check('PATCH to "đã chuyển vụ án": 400 BUSINESS_ACTION_REQUIRED, no change, no history row', r.res.status === 400 && JSON.stringify(r.res.body).includes('BUSINESS_ACTION_REQUIRED') && r.after === 'DANG_XAC_MINH' && r.rows.length === 0, [said(r.res), r.after]);
    s.check('none of the nine incidents has a register entry', (await q.count(`SELECT count(*) n FROM "stay_entries" e JOIN "incidents" i ON i."id" = e."incidentId" WHERE i."code" LIKE 'VV-1103-%'`)) === 0);
  });

  await scenario('SDC-11-04', 'PATCH to "Tạm đình chỉ" with the old body still works, with or without a basis', { clock: true }, async (s) => {
    s.adapter('the five incidents read from the database instead of the form (step 4)');
    const codes = [];
    for (let i = 1; i <= 5; i += 1) codes.push(await fresh(`VV-1104-${i}`, { status: 'DANG_XAC_MINH' }));
    const withBasis = { status: 'TAM_DINH_CHI', decisionNumber: '170/QĐ-TĐC', decisionDate: '2026-12-10', lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'], canCu: 'Điều 148 BLTTHS 2015' };
    const without = { status: 'TAM_DINH_CHI', decisionNumber: '172/QĐ-TĐC', decisionDate: '2026-12-10', lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'] };
    const a = await step('cb1', codes[0], withBasis);
    const one = await q.incident(codes[0]);
    passed(s, 'body with a basis: succeeds, one history row', a, 'DANG_XAC_MINH', 'TAM_DINH_CHI');
    s.check('"170/QĐ-TĐC" of 10/12/2026 in the suspension cells', one.soQuyetDinhTamDinhChiVV === '170/QĐ-TĐC' && (await q.day('incidents', 'ngayTamDinhChiVV', one.id)) === '2026-12-10', one.soQuyetDinhTamDinhChiVV);
    const b = await step('cb1', codes[1], without);
    const two = await q.incident(codes[1]);
    s.check('body without a basis: 200, suspended, "172/QĐ-TĐC", canCuTamDinhChi is null', b.res.status === 200 && b.after === 'TAM_DINH_CHI' && two.soQuyetDinhTamDinhChiVV === '172/QĐ-TĐC' && two.canCuTamDinhChi === null, [said(b.res), b.after, two.canCuTamDinhChi]);
    for (const [i, name, body] of [[2, 'without a number', { ...withBasis, decisionNumber: undefined }], [3, 'without a date', { ...withBasis, decisionDate: undefined }], [4, 'without a reason', { ...withBasis, lyDoTamDinhChiVuViec: [] }]]) {
      const r = await step('cb1', codes[i], body);
      s.check(`body ${name}: refused with a message, still "Đang xác minh"`, r.res.status === 400 && !!(r.res.body?.error?.message ?? r.res.body?.message) && r.after === 'DANG_XAC_MINH', [said(r.res), r.after]);
    }
    for (const [i, basisEmpty] of [[0, false], [1, true]]) {
      const entries = await q.entriesOf(codes[i]);
      s.check(`suspended incident ${i + 1}: exactly one entry in force flagged "Thiếu thông tin"`, entries.length === 1 && entries[0].status === 'ACTIVE' && entries[0].missingInfo === true, entries);
      if (basisEmpty) s.check('the entry of the body without a basis has an empty basis', entries.length === 1 && !entries[0].legalBasisClause && !entries[0].legalBasisContent, entries[0]);
    }
  });

  await scenario('SDC-11-05', 'from "Tạm đình chỉ" the old restore body still works; other targets are refused', { clock: true }, async (s) => {
    const one = await fresh('VV-1105-1', { status: 'DANG_XAC_MINH' });
    const two = await fresh('VV-1105-2', { status: 'DANG_XAC_MINH' });
    await fresh('VV-1105-3', { status: 'DANG_XAC_MINH' });
    for (const code of [one, two, 'VV-1105-3']) await step('cb1', code, suspension());
    const bare = await step('cb1', one, { status: 'PHUC_HOI_NGUON_TIN' });
    s.check('without number and date: refused, still suspended', refusedByRule(bare.res) && bare.after === 'TAM_DINH_CHI', [said(bare.res), bare.after]);
    const full = await step('cb1', one, { status: 'PHUC_HOI_NGUON_TIN', decisionNumber: '06/QĐ-PH', decisionDate: '2026-12-10' });
    s.check('with "06/QĐ-PH": succeeds, history has "Tạm đình chỉ" to "Phục hồi nguồn tin"', ok2xx(full.res) && arrows(full.rows).includes('TAM_DINH_CHI>PHUC_HOI_NGUON_TIN'), [said(full.res), arrows(full.rows)]);
    const wrong = await step('cb1', two, { status: 'DA_GIAI_QUYET' });
    s.check('to "Đã giải quyết": refused, still suspended', refusedByRule(wrong.res) && wrong.after === 'TAM_DINH_CHI', [said(wrong.res), wrong.after]);
  });

  await scenario('SDC-11-06', 'after the deploy the old API writes and closes the register entry', { clock: true }, async (s) => {
    s.adapter('register and history read from the database instead of the screens (steps 2 and 4)');
    const sent = await step('cb1', 'VV-PC-1', { status: 'TAM_DINH_CHI', decisionNumber: '171/QĐ-TĐC', decisionDate: '2026-12-09', lyDoTamDinhChiVuViec: [REASON], canCu: 'điểm a khoản 1 Điều 148 BLTTHS' });
    s.check('the old suspension body succeeds', ok2xx(sent.res), said(sent.res));
    let entries = await q.entriesOf('VV-PC-1');
    const e = entries[0] ?? {};
    s.check('one entry in force flagged "Thiếu thông tin"', entries.length === 1 && e.status === 'ACTIVE' && e.missingInfo === true, entries);
    s.check('unit T1, officer cb1, "171/QĐ-TĐC", status before "Đã phân công"', e.assignedTeamId === L.TEAMS.t1.id && e.custodyOfficerId === L.userId('cb1') && e.decisionNumber === '171/QĐ-TĐC' && e.previousStatus === 'DA_PHAN_CONG', e);
    const back = await step('cb1', 'VV-PC-1', { status: 'PHUC_HOI_NGUON_TIN', decisionNumber: '07/QĐ-PH', decisionDate: '2026-12-10' });
    s.check('the incident is back to "Đã phân công"', ok2xx(back.res) && back.after === 'DA_PHAN_CONG', [said(back.res), back.after]);
    s.check('history: to "Phục hồi nguồn tin", then to "Đã phân công"', JSON.stringify(arrows(back.rows)) === JSON.stringify(['TAM_DINH_CHI>PHUC_HOI_NGUON_TIN', 'PHUC_HOI_NGUON_TIN>DA_PHAN_CONG']), arrows(back.rows));
    entries = await q.entriesOf('VV-PC-1');
    s.check('the entry is "Đã phục hồi" with "07/QĐ-PH", restore basis empty', entries.length === 1 && entries[0].status === 'RESTORED' && entries[0].restoreDecisionNumber === '07/QĐ-PH' && !entries[0].restoreBasis, entries[0]);
  });

  const investigator = async (code) => (await q.incident(code))?.investigatorId;
  const bulk = async (codes, who) => call('tt1', 'POST', '/incidents/bulk-assign', { ids: await Promise.all(codes.map(async (c) => (await q.incident(c)).id)), investigatorId: L.userId(who), reason: 'UAT phân công hàng loạt', idempotencyKey: randomUUID() });

  /** Assigning is a dispatcher's action: the scenarios name tt1, so tt1 holds that flag while they run. */
  const asDispatcher = async (s, work) => {
    s.adapter('tt1, who the scenario names as the one assigning, was given the dispatch flag for the run: both routes are dispatcher only');
    await pg.query(`UPDATE "users" SET "canDispatch" = true WHERE "id" = $1`, [L.userId('tt1')]);
    try {
      await x.settle();
      await work();
    } finally {
      await pg.query(`UPDATE "users" SET "canDispatch" = false WHERE "id" = $1`, [L.userId('tt1')]);
    }
  };

  await scenario('SDC-11-17', 'assigning an investigator (one and many) to an incident that is not suspended', { clock: true }, async (s) => {
    await asDispatcher(s, async () => {
      for (const code of ['VV-1117-1', 'VV-1117-2', 'VV-1117-3']) await fresh(code, { officer: null });
      const p1 = await q.incident('VV-1117-1');
      const a = await call('tt1', 'PATCH', `/incidents/${p1.id}/assign`, { investigatorId: L.userId('cb1'), deadline: '2026-12-30' });
      const b = await bulk(['VV-1117-2', 'VV-1117-3'], 'cb1');
      s.check('both commands succeed', ok2xx(a) && ok2xx(b), [said(a), said(b)]);
      for (const code of ['VV-1117-1', 'VV-1117-2', 'VV-1117-3']) {
        s.check(`${code}: investigator cb1, "Đang xác minh"`, (await investigator(code)) === L.userId('cb1') && (await statusOf(code)) === 'DANG_XAC_MINH', [await statusOf(code), arrows(await q.history(code))]);
      }
      const name = 'result and status history rows are the same as in the control snapshot of the system before the feature';
      const file = path.join(L.OUT, 'control-1117.json');
      const seen = {};
      for (const c of ['VV-1117-1', 'VV-1117-2', 'VV-1117-3']) seen[c] = { status: await statusOf(c), investigator: await investigator(c), history: arrows(await q.history(c)) };
      if (!fs.existsSync(file)) s.notRun(name, `run control.cjs first; rows seen now: ${JSON.stringify(seen)}`);
      else {
        const control = JSON.parse(fs.readFileSync(file, 'utf8'));
        s.check(name, JSON.stringify([control.answers, control.rows]) === JSON.stringify([[a.status, b.status], seen]), { control: [control.answers, control.rows], now: [[a.status, b.status], seen] });
      }
    s.check('none of the three has a register entry', (await q.count(`SELECT count(*) n FROM "stay_entries" e JOIN "incidents" i ON i."id" = e."incidentId" WHERE i."code" LIKE 'VV-1117-%'`)) === 0);
    });
  });

  await scenario('SDC-11-18', 'assigning an investigator to a suspended incident only changes the investigator', { clock: true }, async (s) => {
    await asDispatcher(s, async () => {
      s.adapter('the register and the list cards read from the database instead of the screens (step 4)');
      await fresh('VV-1118-P4', { officer: null });
      const counts = async () => [await q.count(`SELECT count(*) n FROM "stay_entries" WHERE "status" = 'ACTIVE'`), await q.count(`SELECT count(*) n FROM "incidents" WHERE "status" = 'TAM_DINH_CHI' AND "deletedAt" IS NULL`)];
      const before = await counts();
      const history = [(await q.history('VV-DO-1')).length, (await q.history('VV-DO-2')).length];
      const entries = [await q.entry('R-DO-1'), await q.entry('R-DO-2')];
      const one = await q.incident('VV-DO-1');
      const a = await call('tt1', 'PATCH', `/incidents/${one.id}/assign`, { investigatorId: L.userId('ht'), deadline: '2026-12-30' });
      const b = await bulk(['VV-DO-2', 'VV-1118-P4'], 'ht');
      s.check('both commands succeed', ok2xx(a) && ok2xx(b), [said(a), said(b)]);
      for (const [i, code] of ['VV-DO-1', 'VV-DO-2'].entries()) {
        s.check(`${code}: investigator ht, still suspended, no new history row`, (await investigator(code)) === L.userId('ht') && (await statusOf(code)) === 'TAM_DINH_CHI' && (await q.history(code)).length === history[i], [await statusOf(code), (await q.history(code)).length, history[i]]);
      }
      s.check('P4: investigator ht, "Đang xác minh"', (await investigator('VV-1118-P4')) === L.userId('ht') && (await statusOf('VV-1118-P4')) === 'DANG_XAC_MINH', await statusOf('VV-1118-P4'));
      for (const [i, label] of ['R-DO-1', 'R-DO-2'].entries()) {
        const e = await q.entry(label);
        s.check(`${label}: still in force, status before and decision unchanged`, e.status === 'ACTIVE' && e.previousStatus === entries[i].previousStatus && e.decisionNumber === entries[i].decisionNumber, e);
      }
      s.check('the two counts do not change', JSON.stringify(await counts()) === JSON.stringify(before), [before, await counts()]);
    });
  });

  await pg.end();
  process.exitCode = L.finish('workflow', { base: BASE, database: x.db.name });
})().catch((err) => {
  console.error(`workflow stopped: ${String(err?.stack ?? err).split('\n').slice(0, 5).join('\n')}`);
  process.exit(1);
});
