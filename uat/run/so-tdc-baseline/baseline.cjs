/**
 * BASELINE of the specification run "Sổ Tạm đình chỉ / Đình chỉ" (docs/spec/SPEC.md), through the real HTTP API of
 * a LOCAL stack. Report only: nothing in the product is changed by this script.
 *
 *   E2E_DB=postgresql://postgres:postgres@127.0.0.1:5433/pc02_uat_so_tdc \
 *   E2E_BASE=http://127.0.0.1:3927/api/v1 node uat/run/so-tdc-baseline/baseline.cjs
 *
 * Part 1: the regression scenarios of uat/approved/11-hoi-quy/uat.json (`regression: true`). They pin what the system
 *         does TODAY and must pass today. Scenarios whose oracle is "the same as the control snapshot" are run for the
 *         first time here: the snapshot is written to results/snapshot.json, and the claims the scenario states
 *         outright are judged now.
 * Part 2: a sample of scenarios of the NEW feature. They must FAIL today (the feature does not exist yet).
 *
 * ORACLE: `expected` of each scenario, SPEC section 5.11 (AC-R01..AC-R11) and docs/spec/as-is.md (H1..H10). Nothing
 * expected is read back from the product; request shapes were found by reconnaissance only.
 * NEEDS A FRESH DATABASE (prepare-db.sh in this folder): SDC-11-12 must run before any default processing flow exists.
 * Every scenario prints PASS | FAIL | NOT RUN with its id. A NOT RUN is never a pass. Exit 0 = the script ran.
 */
const path = require('node:path');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const L = require('./lib.cjs');
const S = require('./setup.cjs');
const { call, scenario, data, idOf, rowsOf, sleep, RUN, TAG } = L;
const { T, U } = S;

const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const wanted = (id) => ONLY.length === 0 || ONLY.some((o) => id.endsWith(o));
const snapshot = {};
const today = L.todayVn();
const PERIOD = { from: '2026-01-01', to: '2026-11-30' }; // the scenario's reporting period
const YEAR = { from: '2026-01-01', to: '2026-12-31' };

let pg;
let tk;
let CRIME_ID = null;
let KKT_CODE = null;

// ── helpers on the product's API ───────────────────────────────────────────────────────────────────────────────
const DECISION = { decisionNumber: `01/QĐ-PC-${RUN}`, decisionDate: '2026-12-10' };
const newIncident = (token, name, extra = {}) => call(token, 'POST', '/incidents', { name: `${TAG} ${name}`, ngayDeXuat: today, assignedTeamId: T.T1, investigatorId: U.cb1, ...extra });
const moveTo = (token, id, status, extra = {}) => call(token, 'PATCH', `/incidents/${id}/status`, { status, ...extra });
const incident = async (token, id) => data(await call(token, 'GET', `/incidents/${id}`));
const historyOf = (row) => (row?.statusHistory ?? []).map((h) => `${h.fromStatus}→${h.toStatus}`);
const TDC_BODY = (number) => ({ decisionNumber: number, decisionDate: '2026-12-10', canCu: 'Điều 148 BLTTHS 2015', lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'] });
async function incidentAt(token, name, status, extra = {}) {
  const id = idOf(await newIncident(token, name, extra));
  if (!id) return null;
  if (status === 'TIEP_NHAN') return id;
  if (status === 'DA_PHAN_CONG') { await moveTo(token, id, 'DA_PHAN_CONG', DECISION); return id; }
  await moveTo(token, id, 'DANG_XAC_MINH');
  if (status === 'TAM_DINH_CHI') await moveTo(token, id, 'TAM_DINH_CHI', TDC_BODY(`TDC-${RUN}-${name}`.slice(0, 90)));
  return id;
}
const newCase = (token, name, extra = {}) => call(token, 'POST', '/cases', { name: `${TAG} ${name}`, caseProvenance: 'DIRECT_DISCOVERY', assignedTeamId: T.T1, investigatorId: U.cb1, receiveDate: today, ngayDeXuat: today, ...extra });
const newPetition = (token, name, extra = {}) => call(token, 'POST', '/petitions', { receivedDate: today, gioTiepNhan: '09:30', senderName: `${TAG} ${name}`, assignedTeamId: T.T1, crimeChinhId: CRIME_ID, ngayDeXuat: today, ...extra });
const totalOf = (res) => res.body?.total ?? res.body?.meta?.total ?? res.body?.data?.total ?? null;
const iso = `to_char("updatedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
const stamp = async (table, id) => (await pg.query(`SELECT ${iso} AS at, * FROM "${table}" WHERE "id" = $1`, [id])).rows[0] ?? null;
const countOf = async (sql, args = []) => (await pg.query(sql, args)).rows[0].n;
const ok2xx = (res) => res.status >= 200 && res.status < 300;
const refusedWith = (res) => res.status >= 400 && res.status < 500;
const messageOf = (res) => `${res.status} ${res.body?.error?.code ?? ''} ${res.body?.error?.message ?? ''} ${JSON.stringify(res.body?.error?.details ?? [])}`.trim();

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// PART 1 — regression scenarios
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════

/** SDC-11-12 — runs first: no default processing flow exists yet, so the daily deadline reminder owns these records. */
async function sdc1112() {
  await scenario('SDC-11-12', 'Bộ nhắc hạn không nhắc hồ sơ đang tạm đình chỉ', async (s) => {
    const flows = await countOf(`SELECT count(*)::int AS n FROM "proc_record_flows"`);
    const m = await incidentAt(tk.cb1, 'M nhắc hạn', 'DANG_XAC_MINH', { deadline: '2026-12-12' });
    const n = await incidentAt(tk.cb1, 'N nhắc hạn', 'TAM_DINH_CHI', { deadline: '2026-12-12' });
    const rowM = await incident(tk.cb1, m);
    const rowN = await incident(tk.cb1, n);
    if (!s.check('chuẩn bị: M ở Đang xác minh, N ở Tạm đình chỉ, cùng hạn 12/12/2026, ĐTV cb1', rowM?.status === 'DANG_XAC_MINH' && rowN?.status === 'TAM_DINH_CHI' && String(rowM.deadline).startsWith('2026-12-12') && String(rowN.deadline).startsWith('2026-12-12'), [rowM?.status, rowM?.deadline, rowN?.status, rowN?.deadline])) return;
    const about = async (id) => rowsOf((await call(tk.cb1, 'GET', '/notifications?limit=100')).body).filter((x) => JSON.stringify(x).includes(id));
    const before = { m: (await about(m)).length, n: (await about(n)).length };
    // The reminder runs at 07:00 every day and offers no route: it is called once in process, at the real clock (11/12/2026).
    const run = spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['ts-node', '--transpile-only', path.join(__dirname, '../../../tools/uat-quy-trinh/reminder-tick.ts'), '--legacy'], { cwd: L.BACKEND, env: { ...process.env, DATABASE_URL: L.DB_URL, TS_NODE_PROJECT: path.join(L.BACKEND, 'tsconfig.json') }, encoding: 'utf8', shell: process.platform === 'win32', timeout: 240_000 });
    if (run.status !== 0 || !/LEGACY done/.test(run.stdout ?? '')) return s.notRun('chạy bộ nhắc hạn hằng ngày một lần', `NOT RUN: the reminder could not be driven in process (${L.short(`${run.stdout ?? ''}${run.stderr ?? ''}`.slice(-400))})`);
    const afterM = await about(m);
    const afterN = await about(n);
    snapshot['SDC-11-12'] = { flowsBefore: flows, before, after: { m: afterM.length, n: afterN.length }, typesM: afterM.map((x) => x.type), typesN: afterN.map((x) => x.type) };
    s.check('cb1 nhận nhắc hạn cho M (đang xác minh, hạn 12/12/2026)', afterM.length - before.m >= 1, { before: before.m, after: afterM.length, flowsInDatabase: flows });
    s.check('cb1 KHÔNG nhận nhắc hạn nào cho N (đang tạm đình chỉ)', afterN.length - before.n === 0, { before: before.n, after: afterN.length, types: afterN.map((x) => x.type) });
  });
}

async function sdc1103() {
  await scenario('SDC-11-03', 'Đổi trạng thái Vụ việc không liên quan TĐC hoạt động như trước', async (s) => {
    const seen = [];
    const step = async (id, to, body, label) => {
      const before = await incident(tk.cb1, id);
      const res = await moveTo(tk.cb1, id, to, body);
      const after = await incident(tk.cb1, id);
      const added = historyOf(after).length - historyOf(before).length;
      seen.push({ label, from: before.status, to, sent: Object.keys(body ?? {}), status: res.status, error: res.body?.error ?? null, after: after.status, historyAdded: added, lastHistory: historyOf(after)[0] ?? null });
      return { res, before, after, added };
    };
    // (1) tiếp nhận → phân công, (2) phân công → giải quyết
    const a = await incidentAt(tk.cb1, 'R02 chuỗi 1-2', 'TIEP_NHAN');
    const bare = await step(a, 'DA_PHAN_CONG', {}, '(1a) tiếp nhận → phân công, thân không có số/ngày QĐ');
    const pc = await step(a, 'DA_PHAN_CONG', DECISION, '(1) tiếp nhận → phân công');
    s.check('(1) Tiếp nhận → Đã phân công: thành công, trạng thái sau Đã phân công, thêm đúng một dòng lịch sử', pc.res.status === 200 && pc.after.status === 'DA_PHAN_CONG' && pc.added === 1 && historyOf(pc.after).includes('TIEP_NHAN→DA_PHAN_CONG'), [messageOf(pc.res), pc.after.status, historyOf(pc.after)]);
    s.note(`ô bắt buộc được đòi ở (1): thân không có số/ngày QĐ → ${messageOf(bare.res)}`);
    const gq = await step(a, 'DA_GIAI_QUYET', {}, '(2) phân công → giải quyết');
    s.check('(2) Đã phân công → Đã giải quyết: thành công, thêm đúng một dòng lịch sử', gq.res.status === 200 && gq.after.status === 'DA_GIAI_QUYET' && gq.added === 1 && historyOf(gq.after).includes('DA_PHAN_CONG→DA_GIAI_QUYET'), [messageOf(gq.res), gq.after.status, historyOf(gq.after)]);
    // (3) → không khởi tố
    const b = await incidentAt(tk.cb1, 'R02 chuỗi 3', 'DANG_XAC_MINH');
    const kktBare = await step(b, 'KHONG_KHOI_TO', {}, '(3a) → không khởi tố, không có lý do');
    const kkt = await step(b, 'KHONG_KHOI_TO', { lyDoKhongKhoiTo: KKT_CODE, decisionNumber: `02/QĐ-KKT-${RUN}`, decisionDate: '2026-12-10' }, '(3) → không khởi tố');
    s.check('(3) Đang xác minh → Không khởi tố: thành công, thêm đúng một dòng lịch sử', kkt.res.status === 200 && kkt.after.status === 'KHONG_KHOI_TO' && kkt.added === 1, [messageOf(kkt.res), kkt.after.status, historyOf(kkt.after)]);
    s.note(`ô bắt buộc được đòi ở (3): không có lý do → ${messageOf(kktBare.res)}`);
    // (4) → chuyển vụ án, by the route the scenario names
    const c = await incidentAt(tk.cb1, 'R02 chuỗi 4', 'DANG_XAC_MINH');
    const cva = await step(c, 'DA_CHUYEN_VU_AN', {}, '(4) → chuyển vụ án qua PATCH /incidents/:id/status');
    s.check('(4) Đang xác minh → Đã chuyển vụ án bằng PATCH /incidents/:id/status: được phép (kịch bản ghi allowed: true; H1: theo bảng chuyển)', cva.res.status === 200 && cva.after.status === 'DA_CHUYEN_VU_AN' && cva.added === 1, { observed: messageOf(cva.res), statusAfter: cva.after.status, historyAdded: cva.added });
    // the same destination through the dedicated business route (recorded for the control snapshot)
    const src = await incident(tk.cb1, c);
    const pro = await call(tk.cb1, 'POST', `/incidents/${c}/prosecute`, { requestKey: `${TAG}-r02`, caseName: `${TAG} án từ R02`, prosecutionDecision: `03/QĐ-KT-${RUN}`, prosecutionDate: '2026-12-10', expectedUpdatedAt: src.updatedAt });
    const afterPro = await incident(tk.cb1, c);
    seen.push({ label: '(4b) → chuyển vụ án qua POST /incidents/:id/prosecute', status: pro.status, error: pro.body?.error ?? null, after: afterPro.status, lastHistory: historyOf(afterPro)[0] ?? null });
    s.note(`(4b) cùng đích qua POST /incidents/:id/prosecute: ${messageOf(pro)}, trạng thái sau ${afterPro.status}, lịch sử ${historyOf(afterPro)[0] ?? '(không có)'}`);
    snapshot['SDC-11-03'] = seen;
    s.note('bước 1 của kịch bản (làm lại bốn chuỗi trên giao diện) không chạy ở lượt API này; bước 4 (mở Sổ) chỉ có sau triển khai');
  });
}

async function sdc1104() {
  await scenario('SDC-11-04', 'PATCH /incidents/:id/status sang Tạm đình chỉ với thân cũ vẫn thành công và vẫn đòi đủ ô', async (s) => {
    const full = { decisionNumber: '170/QĐ-TĐC', decisionDate: '2026-12-10', canCu: 'Điều 148 BLTTHS 2015', lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'] };
    const id = await incidentAt(tk.cb1, 'R03 đủ', 'DANG_XAC_MINH');
    const res = await moveTo(tk.cb1, id, 'TAM_DINH_CHI', full);
    const row = await incident(tk.cb1, id);
    snapshot['SDC-11-04'] = { full: { status: res.status, after: row.status, so: row.soQuyetDinhTamDinhChiVV, ngay: row.ngayTamDinhChiVV, canCu: row.canCuTamDinhChi, lyDo: row.lyDoTamDinhChiVuViec, history: historyOf(row) }, missing: [] };
    // oracle: SDC-11-04 · "Thân đủ: thành công; Vụ việc ở "Tạm đình chỉ"; số QĐ "170/QĐ-TĐC" và ngày 10/12/2026 nằm ở các ô TĐC của Vụ việc"
    s.check('thân đủ: thành công, Vụ việc ở Tạm đình chỉ', res.status === 200 && row.status === 'TAM_DINH_CHI', [messageOf(res), row.status]);
    s.check('số QĐ "170/QĐ-TĐC" và ngày 10/12/2026 nằm ở các ô TĐC của Vụ việc', row.soQuyetDinhTamDinhChiVV === '170/QĐ-TĐC' && String(row.ngayTamDinhChiVV).slice(0, 10) === '2026-12-10', [row.soQuyetDinhTamDinhChiVV, row.ngayTamDinhChiVV]);
    s.check('lịch sử có dòng Đang xác minh → Tạm đình chỉ', historyOf(row).includes('DANG_XAC_MINH→TAM_DINH_CHI'), historyOf(row));
    const cases = [
      ['thiếu số QĐ', { ...full, decisionNumber: undefined }],
      ['thiếu ngày QĐ', { ...full, decisionDate: undefined }],
      ['không có lý do nào', { ...full, lyDoTamDinhChiVuViec: [] }],
      ['thiếu căn cứ', { ...full, canCu: undefined }],
    ];
    for (const [label, body] of cases) {
      const x = await incidentAt(tk.cb1, `R03 ${label}`, 'DANG_XAC_MINH');
      const r = await moveTo(tk.cb1, x, 'TAM_DINH_CHI', body);
      const after = await incident(tk.cb1, x);
      snapshot['SDC-11-04'].missing.push({ label, status: r.status, error: r.body?.error ?? null, after: after.status });
      s.check(`thân ${label}: bị từ chối, có lời nêu lý do, Vụ việc vẫn ở Đang xác minh`, refusedWith(r) && !!r.body?.error?.message && after.status === 'DANG_XAC_MINH', [messageOf(r), after.status]);
    }
  });
}

async function sdc1105() {
  await scenario('SDC-11-05', 'Từ Tạm đình chỉ: sang "Phục hồi nguồn tin" với thân cũ thành công; đích ngoài ba đích bị từ chối', async (s) => {
    const one = await incidentAt(tk.cb1, 'R03 phục hồi 1', 'TAM_DINH_CHI');
    const two = await incidentAt(tk.cb1, 'R03 phục hồi 2', 'TAM_DINH_CHI');
    const start = [(await incident(tk.cb1, one)).status, (await incident(tk.cb1, two)).status];
    if (!s.check('chuẩn bị: hai Vụ việc đang Tạm đình chỉ (vào từ Đang xác minh qua API)', start.every((x) => x === 'TAM_DINH_CHI'), start)) return;
    const bare = await moveTo(tk.cb1, one, 'PHUC_HOI_NGUON_TIN', {});
    const afterBare = await incident(tk.cb1, one);
    s.check('thân thiếu số và ngày QĐ: bị từ chối, Vụ việc vẫn Tạm đình chỉ', refusedWith(bare) && afterBare.status === 'TAM_DINH_CHI', [messageOf(bare), afterBare.status]);
    const full = await moveTo(tk.cb1, one, 'PHUC_HOI_NGUON_TIN', { decisionNumber: '06/QĐ-PH', decisionDate: '2026-12-10' });
    const afterFull = await incident(tk.cb1, one);
    s.check('thân đủ (số "06/QĐ-PH", ngày 10/12/2026): lệnh thành công', full.status === 200, messageOf(full));
    s.check('lịch sử trạng thái có dòng Tạm đình chỉ → Phục hồi nguồn tin', historyOf(afterFull).includes('TAM_DINH_CHI→PHUC_HOI_NGUON_TIN'), historyOf(afterFull));
    const wrong = await moveTo(tk.cb1, two, 'DA_GIAI_QUYET', {});
    const afterWrong = await incident(tk.cb1, two);
    s.check('đích Đã giải quyết từ Tạm đình chỉ: bị từ chối, Vụ việc thứ hai vẫn Tạm đình chỉ', refusedWith(wrong) && afterWrong.status === 'TAM_DINH_CHI', [messageOf(wrong), afterWrong.status]);
    snapshot['SDC-11-05'] = { bare: messageOf(bare), full: full.status, statusAfterRestore: afterFull.status, soPhucHoi: afterFull.soQuyetDinhPhucHoiVV, ngayPhucHoi: afterFull.ngayPhucHoiVV, history: historyOf(afterFull), wrong: messageOf(wrong) };
    s.note(`trạng thái cuối sau lệnh phục hồi (để đối chứng, kiểm ở SDC-11-06): ${afterFull.status}`);
  });
}

/** One read of every count the two metamorphic scenarios compare. */
async function counts(token) {
  const inc = (await call(token, 'GET', '/incidents/stats')).body;
  const cs = (await call(token, 'GET', '/cases/stats')).body;
  const kpi = (await call(token, 'GET', '/kpi/summary?year=2026')).body;
  const dash = data(await call(token, 'GET', '/dashboard/stats'));
  return { incidents: { total: inc?.total, byStatus: inc?.byStatus, byGroup: inc?.byGroup }, cases: { total: cs?.total, byStatus: cs?.byStatus, byGroup: cs?.byGroup }, kpi: Object.fromEntries(['kpi1', 'kpi2', 'kpi3', 'kpi4'].map((k) => [k, { value: kpi?.[k]?.value, numerator: kpi?.[k]?.numerator, denominator: kpi?.[k]?.denominator }])), dashboard: dash };
}

async function sdc1113() {
  await scenario('SDC-11-13', 'Hồ sơ tạm đình chỉ không bị tính là đã kết thúc ở các màn đếm hồ sơ', async (s) => {
    const w = await incidentAt(tk.cb1, 'W', 'DANG_XAC_MINH');
    const before = await counts(tk.qt);
    const res = await moveTo(tk.cb1, w, 'TAM_DINH_CHI', TDC_BODY(`W-${RUN}`));
    if (!s.check('chuẩn bị: tạm đình chỉ W thành công', res.status === 200, messageOf(res))) return;
    const after = await counts(tk.qt);
    snapshot['SDC-11-13'] = { before, after };
    s.check('thẻ "Tạm đình chỉ" của danh sách Vụ việc tăng 1', after.incidents.byGroup?.['tam-dinh-chi'] - before.incidents.byGroup?.['tam-dinh-chi'] === 1, [before.incidents.byGroup, after.incidents.byGroup]);
    // AC-R08: a suspended record is not counted as resolved — list cards, home dashboard, /kpi
    s.check('danh sách Vụ việc: nhóm "Kết quả" và số "Đã giải quyết" không tăng', after.incidents.byGroup?.['ket-qua'] === before.incidents.byGroup?.['ket-qua'] && after.incidents.byStatus?.DA_GIAI_QUYET === before.incidents.byStatus?.DA_GIAI_QUYET, [before.incidents.byGroup, after.incidents.byGroup]);
    s.check('danh sách Vụ án: không thẻ nào đổi', JSON.stringify(after.cases) === JSON.stringify(before.cases), [before.cases.byGroup, after.cases.byGroup]);
    s.check('bảng điều khiển trang chủ: số hồ sơ đã xử lý không tăng', after.dashboard?.processedCases === before.dashboard?.processedCases, [before.dashboard, after.dashboard]);
    s.check('/kpi: tử số "tỷ lệ giải quyết" (chỉ tiêu 2) không tăng', after.kpi.kpi2.numerator === before.kpi.kpi2.numerator, [before.kpi.kpi2, after.kpi.kpi2]);
  });
}

async function sdc1108() {
  await scenario('SDC-11-08', 'Thẻ "Tạm đình chỉ" (Vụ việc) và "Tạm đình chỉ", "Đình chỉ" (Vụ án) không đổi số', async (s) => {
    // Set-up the API cannot do while case governance is on (H2: PUT /cases/:id is locked): one suspended and one discontinued case of T1.
    for (const [name, status] of [['R05 án TĐC', 'TAM_DINH_CHI'], ['R05 án ĐC', 'DINH_CHI']]) {
      const id = idOf(await newCase(tk.cb1, name));
      await pg.query(`UPDATE "cases" SET "status" = $2::"case_status" WHERE "id" = $1`, [id, status]);
    }
    await incidentAt(tk.cb1, 'R05 việc TĐC', 'TAM_DINH_CHI');
    const out = {};
    for (const who of ['qt', 'tt1']) {
      const c = await counts(tk[who]);
      const lists = {
        incTdc: totalOf(await call(tk[who], 'GET', '/incidents?limit=1&phase=tam-dinh-chi')),
        caseTdc: totalOf(await call(tk[who], 'GET', '/cases?limit=1&statusGroup=tam-dinh-chi')),
        caseDc: totalOf(await call(tk[who], 'GET', '/cases?limit=1&statusGroup=dinh-chi')),
      };
      out[who] = { cards: { incTdc: c.incidents.byGroup?.['tam-dinh-chi'], caseTdc: c.cases.byGroup?.['tam-dinh-chi'], caseDc: c.cases.byGroup?.['dinh-chi'] }, lists };
      s.check(`${who}: số trên thẻ "Tạm đình chỉ" (Vụ việc) bằng dòng tổng khi bấm thẻ, và lớn hơn 0`, out[who].cards.incTdc === lists.incTdc && lists.incTdc > 0, out[who]);
      s.check(`${who}: số trên thẻ "Tạm đình chỉ" (Vụ án) bằng dòng tổng khi bấm thẻ, và lớn hơn 0`, out[who].cards.caseTdc === lists.caseTdc && lists.caseTdc > 0, out[who]);
      s.check(`${who}: số trên thẻ "Đình chỉ" (Vụ án) bằng dòng tổng khi bấm thẻ, và lớn hơn 0`, out[who].cards.caseDc === lists.caseDc && lists.caseDc > 0, out[who]);
    }
    snapshot['SDC-11-08'] = out;
    s.note(`bản chụp đối chứng (thẻ / dòng tổng): ${JSON.stringify(out)}`);
    s.note('ba con số production 504 / 29 / 0 (đo 11/12/2026) KHÔNG được kiểm: lượt này chạy trên CSDL thử, không có bản sao production');
  });
}

async function sdc1101() {
  await scenario('SDC-11-01', 'Báo cáo TĐC và Phụ lục 1–6: bản chụp đối chứng trước triển khai', async (s) => {
    const out = {};
    for (const [label, p] of [['ky-kich-ban', PERIOD], ['ca-nam-2026', YEAR]]) {
      const q = `fromDate=${p.from}&toDate=${p.to}`;
      const reports = [['tdac-vu-an', `/reports/tdac/vu-an?${q}`], ['tdac-vu-viec', `/reports/tdac/vu-viec?${q}`], ...[1, 2, 3, 4, 5, 6].map((n) => [`phu-luc-${n}`, `/reports/phu-luc-1-6/preview?loai=${n}&${q}`])];
      out[label] = {};
      for (const [name, url] of reports) {
        const res = await call(tk.qt, 'GET', url);
        out[label][name] = { status: res.status, body: res.body };
        if (label === 'ky-kich-ban') s.check(`${name} mở được, không lỗi (kỳ 01/01/2026 – 30/11/2026)`, res.status === 200 && res.body !== null && !res.body?.error, messageOf(res));
      }
    }
    snapshot['SDC-11-01'] = out;
    const tdcInYear = (out['ca-nam-2026']['tdac-vu-viec'].body?.rows ?? []).find((r) => r.rowKey === '2')?.total;
    s.note(`bản chụp mọi con số nằm ở results/snapshot.json; "Số ra QĐ TĐC trong kỳ" (Vụ việc, cả năm 2026) = ${tdcInYear}`);
    s.note('so sánh trước/sau (bước 2–4) thuộc lượt chạy sau triển khai; lượt này dùng CSDL thử, không phải bản sao production (504 Vụ việc, 29 Vụ án)');
  });
}

async function sdc1114() {
  await scenario('SDC-11-14', 'Chuyển Vụ việc → Vụ án, Đơn thư → Vụ án, Đơn thư → Vụ việc; gửi trùng không tạo hai hồ sơ', async (s) => {
    const totals = async () => ({ cases: totalOf(await call(tk.qt, 'GET', '/cases?limit=1&thongKeTruongNgay=NGAY_TAO')), incidents: totalOf(await call(tk.qt, 'GET', '/incidents?limit=1&thongKeTruongNgay=NGAY_TAO')), casesDefault: totalOf(await call(tk.qt, 'GET', '/cases?limit=1')), incidentsDefault: totalOf(await call(tk.qt, 'GET', '/incidents?limit=1')), casesDb: await countOf(`SELECT count(*)::int AS n FROM "cases" WHERE "deletedAt" IS NULL`), incidentsDb: await countOf(`SELECT count(*)::int AS n FROM "incidents" WHERE "deletedAt" IS NULL`) });
    const inc = await incidentAt(tk.cb1, 'R09 khởi tố', 'DANG_XAC_MINH');
    const p1 = idOf(await newPetition(tk.cb1, 'R09 đơn → án'));
    const p2 = idOf(await newPetition(tk.cb1, 'R09 đơn → việc'));
    if (!s.check('chuẩn bị: một Vụ việc Đang xác minh và hai Đơn thư của T1 tạo được', !!inc && !!p1 && !!p2, [inc, p1, p2])) return;
    const before = await totals();
    const src = await incident(tk.cb1, inc);
    const body = { requestKey: `${TAG}-r09-fixed`, caseName: `${TAG} án từ vụ việc`, prosecutionDecision: `09/QĐ-KT-${RUN}`, prosecutionDate: '2026-12-10', expectedUpdatedAt: src.updatedAt };
    const first = await call(tk.cb1, 'POST', `/incidents/${inc}/prosecute`, body);
    const second = await call(tk.cb1, 'POST', `/incidents/${inc}/prosecute`, body);
    const made = (await pg.query(`SELECT "id" FROM "cases" WHERE "name" = $1`, [body.caseName])).rows.map((r) => r.id);
    const after1 = await incident(tk.cb1, inc);
    s.check('lệnh khởi tố lần một thành công', ok2xx(first), messageOf(first));
    s.check('hai lần gọi cùng requestKey chỉ tạo một Vụ án', made.length === 1, { cases: made.length, first: first.status, second: messageOf(second) });
    s.check('Vụ việc nguồn liên kết với đúng Vụ án đó', made.length === 1 && after1.linkedCaseId === made[0], [after1.linkedCaseId, made, after1.status]);
    const pet1 = data(await call(tk.cb1, 'GET', `/petitions/${p1}`));
    const c1 = await call(tk.cb1, 'POST', `/petitions/${p1}/convert-case`, { requestKey: `${TAG}-r09-p1`, caseName: `${TAG} án từ đơn`, crime: 'Trộm cắp tài sản', jurisdiction: 'PC02', expectedUpdatedAt: pet1?.updatedAt });
    const pet2 = data(await call(tk.cb1, 'GET', `/petitions/${p2}`));
    const c2 = await call(tk.cb1, 'POST', `/petitions/${p2}/convert-incident`, { incidentName: `${TAG} việc từ đơn`, incidentType: 'TO_GIAC', expectedUpdatedAt: pet2?.updatedAt });
    s.check('Đơn thư thứ nhất chuyển thành Vụ án: thành công', ok2xx(c1), messageOf(c1));
    s.check('Đơn thư thứ hai chuyển thành Vụ việc: thành công', ok2xx(c2), messageOf(c2));
    const after = await totals();
    s.check('tổng số Vụ án tăng 2, tổng số Vụ việc tăng 1 (đếm trong CSDL và trên dòng tổng của danh sách, kỳ tháng này tính theo ngày tạo)', after.casesDb - before.casesDb === 2 && after.incidentsDb - before.incidentsDb === 1 && after.cases - before.cases === 2 && after.incidents - before.incidents === 1, { before, after });
    const petAfter1 = data(await call(tk.cb1, 'GET', `/petitions/${p1}`));
    const petAfter2 = data(await call(tk.cb1, 'GET', `/petitions/${p2}`));
    snapshot['SDC-11-14'] = { prosecute: { first: first.status, second: messageOf(second), incidentAfter: after1.status, linkedCaseId: !!after1.linkedCaseId }, petitionToCase: { status: c1.status, petitionAfter: petAfter1?.status, caseStatus: data(c1)?.case?.status, caseIntakeStage: data(c1)?.case?.intakeStage }, petitionToIncident: { status: c2.status, petitionAfter: petAfter2?.status, answer: L.short(data(c2)).slice(0, 300) }, totals: { before, after } };
    s.note(`trạng thái hồ sơ nguồn sau chuyển (bản chụp đối chứng): Vụ việc ${after1.status}; Đơn thư 1 ${petAfter1?.status}; Đơn thư 2 ${petAfter2?.status}; lần gọi khởi tố thứ hai trả ${second.status}`);
    s.note(`dòng tổng của danh sách ở kỳ MẶC ĐỊNH (tháng này, tính theo ngày tiếp nhận): Vụ án ${before.casesDefault} → ${after.casesDefault}, Vụ việc ${before.incidentsDefault} → ${after.incidentsDefault}`);
    s.note('bước 2 trên giao diện Đơn thư được thay bằng hai lệnh API tương ứng; bước 4 (mở hai sổ) chỉ có sau triển khai');
  });
}

async function sdc1115() {
  await scenario('SDC-11-15', 'Nhập Excel phường/xã phụ trách của Tổ', async (s) => {
    const ExcelJS = require(path.join(L.BACKEND, 'node_modules/exceljs'));
    const tpl = await L.fetchFile(tk.qt, '/teams/ward-charges/import/template.xlsx');
    s.check('tệp mẫu tải được (.xlsx)', tpl.status === 200 && /spreadsheetml/.test(tpl.type) && tpl.bytes.subarray(0, 2).toString() === 'PK', [tpl.status, tpl.type, tpl.bytes.length]);
    if (tpl.status !== 200) return;
    // Three wards of the catalogue whose names are unique (set-up read; the file is filled the way the template's own header asks).
    const wards = (await pg.query(`SELECT w."id", w."name" FROM "directories" w JOIN "directories" p ON p."id" = w."parentId" WHERE w."type" = 'WARD' AND p."code" = 'HCM' AND w."isActive" AND w."abolishedAt" IS NULL AND (SELECT count(*) FROM "directories" x WHERE x."type" = 'WARD' AND x."name" = w."name") = 1 AND NOT EXISTS (SELECT 1 FROM "team_ward_charges" c WHERE c."wardDirectoryId" = w."id") ORDER BY w."code" LIMIT 3`)).rows;
    const teams = (await pg.query(`SELECT "id","name" FROM "teams" WHERE "id" = ANY($1) ORDER BY "id"`, [[T.T1, T.T2, T.T10]])).rows;
    if (wards.length < 3 || teams.length < 3) return s.notRun('điền tệp mẫu', `NOT RUN: the scratch catalogue has no three free wards of TP.HCM (${wards.length}) or the three teams (${teams.length})`);
    const fill = async (rows) => {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(tpl.bytes);
      const ws = wb.worksheets[0];
      rows.forEach((r, i) => ws.addRow([i + 1, r.team, r.wards, r.count]));
      return Buffer.from(await wb.xlsx.writeBuffer());
    };
    const charges = () => countOf(`SELECT count(*)::int AS n FROM "team_ward_charges"`);
    const good = teams.map((t, i) => ({ team: t.name, wards: wards[i].name, count: 1 }));
    const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    const before = await charges();
    const bad = await L.upload(tk.qt, '/teams/ward-charges/import/preview', 'co-loi.xlsx', XLSX, await fill([...good, { team: teams[0].name, wards: `Phường Không Có Trong Danh Mục ${RUN}`, count: 1 }]));
    const badRows = bad.body?.rows ?? [];
    const afterBad = await charges();
    s.check('tệp có lỗi: xem trước báo lỗi theo dòng (đúng một dòng có lỗi, ba dòng còn lại không)', bad.status === 200 && badRows.length === 4 && badRows.filter((r) => (r.errors ?? []).length > 0).length === 1 && bad.body?.canConfirm === false, [bad.status, bad.body?.totals, bad.body?.canConfirm, badRows.map((r) => [r.rowNumber, (r.errors ?? []).map((e) => e.code)]), bad.body?.error]);
    s.check('tệp có lỗi: không ghi gì', afterBad === before, [before, afterBad]);
    const clean = await L.upload(tk.qt, '/teams/ward-charges/import/preview', 'sach.xlsx', XLSX, await fill(good));
    s.check('tệp sạch: xem trước không lỗi, cho xác nhận', clean.status === 200 && clean.body?.totals?.errors === 0 && clean.body?.canConfirm === true && (clean.body?.rows ?? []).length === 3, [clean.status, clean.body?.totals, clean.body?.canConfirm, clean.body?.error, (clean.body?.rows ?? []).map((r) => [r.rowNumber, (r.errors ?? []).map((e) => e.code)])]);
    const beforeConfirm = await charges();
    const confirm = await call(tk.qt, 'POST', '/teams/ward-charges/import/confirm', { previewToken: clean.body?.previewToken });
    const afterConfirm = await charges();
    s.check('xác nhận ghi 3 dòng, có kết quả trả về', confirm.status === 200 && afterConfirm - beforeConfirm === 3 && confirm.body !== null, [messageOf(confirm), L.short(confirm.body), beforeConfirm, afterConfirm]);
    const again = await call(tk.qt, 'POST', '/teams/ward-charges/import/confirm', { previewToken: clean.body?.previewToken });
    const afterAgain = await charges();
    s.check('gửi lại cùng mã xem trước bị từ chối (mã dùng một lần), không ghi trùng', refusedWith(again) && afterAgain === afterConfirm, [messageOf(again), afterConfirm, afterAgain]);
    const listed = [];
    for (const t of teams) { const r = await call(tk.qt, 'GET', `/teams/${t.id}/ward-charges`); listed.push(Array.isArray(r.body) ? r.body.length : rowsOf(r.body).length); }
    s.check('danh sách phường/xã phụ trách của ba tổ: mỗi tổ có đúng một phường/xã vừa nhập', listed.every((n) => n === 1), listed);
    snapshot['SDC-11-15'] = { bad: { status: bad.status, totals: bad.body?.totals, canConfirm: bad.body?.canConfirm, issues: badRows.map((r) => [r.rowNumber, (r.errors ?? []).map((e) => e.code)]) }, clean: { totals: clean.body?.totals }, confirm: { status: confirm.status, body: confirm.body }, again: messageOf(again), listed };
    s.note(`bản chụp đối chứng: tệp lỗi ${JSON.stringify(bad.body?.totals)}; xác nhận ${L.short(confirm.body).slice(0, 200)}; gửi lại ${messageOf(again)}`);
  });
}

/** ENFORCE with the starter templates: "Cán bộ: chỉ tổ mình" for the four working teams, "Lãnh đạo" for the leadership team. */
async function enforce() {
  const steps = {};
  steps.starters = (await call(tk.qt, 'POST', '/authz/templates/starters')).status;
  const templates = rowsOf((await call(tk.qt, 'GET', '/authz/templates')).body);
  const member = templates.find((t) => t.name === 'Cán bộ: chỉ tổ mình');
  const leader = templates.find((t) => String(t.name).startsWith('Lãnh đạo'));
  if (!member || !leader) return { ok: false, steps: { ...steps, templates: templates.map((t) => t.name) } };
  steps.teams = [];
  for (const [team, tpl] of [[T.T1, member.id], [T.T1N, member.id], [T.T2, member.id], [T.T10, member.id], [T.TL, leader.id]]) steps.teams.push((await call(tk.qt, 'PUT', `/authz/teams/${team}`, { mode: 'EXPLICIT', memberTemplateId: tpl, expectedRevision: 0, reason: 'UAT đường cơ sở sổ TĐC' })).status);
  const fingerprint = async (token) => (await call(token, 'GET', '/authz/mode/comparison')).body?.fingerprint;
  const asked = await call(tk.qt, 'POST', '/authz/mode/requests', { reason: 'UAT đường cơ sở sổ TĐC', acknowledge: await fingerprint(tk.qt) });
  const approved = await call(tk.qt2, 'POST', `/authz/mode/requests/${asked.body?.id}/approve`, { acknowledge: await fingerprint(tk.qt2) });
  const mode = (await call(tk.qt, 'GET', '/authz/mode')).body;
  Object.assign(steps, { asked: asked.status, approved: messageOf(approved), mode: mode?.mode, enforcing: mode?.enforcing });
  return { ok: mode?.mode === 'ENFORCE' && mode?.enforcing === true, steps };
}

async function sdc1116() {
  await scenario('SDC-11-16', 'Phạm vi dữ liệu Đơn thư, Vụ việc, Vụ án, Hồ sơ phân công: bản chụp đối chứng', async (s) => {
    // Records of the other teams (T1 already holds the records of the scenarios above).
    const t2 = { incident: idOf(await newIncident(tk.cb2, 'R11 việc T2', { assignedTeamId: T.T2, investigatorId: U.cb2 })), case: idOf(await newCase(tk.cb2, 'R11 án T2', { assignedTeamId: T.T2, investigatorId: U.cb2 })), petition: idOf(await newPetition(tk.cb2, 'R11 đơn T2', { assignedTeamId: T.T2 })) };
    const t1 = { incident: idOf(await newIncident(tk.cb1, 'R11 việc T1')), case: idOf(await newCase(tk.cb1, 'R11 án T1')), petition: idOf(await newPetition(tk.cb1, 'R11 đơn T1')) };
    const t10 = idOf(await newIncident(tk.qt, 'R11 việc T10', { assignedTeamId: T.T10, investigatorId: undefined }));
    if (!s.check('chuẩn bị: hồ sơ của T1, T2 và một Vụ việc của T10 tạo được', Object.values(t1).every(Boolean) && Object.values(t2).every(Boolean) && !!t10, { t1, t2, t10 })) return;
    const people = ['cb1', 'cb2', 'tt1', 'tt2', 'ld', 'qt', 'kq', 'ht'];
    const lists = [['Đơn thư', '/petitions?limit=1'], ['Vụ việc', '/incidents?limit=1'], ['Vụ án', '/cases?limit=1'], ['Hồ sơ phân công', '/ward-assignments']];
    const read = async () => {
    const out = { totals: {}, direct: {}, answered: 0 };
    for (const who of people) {
      out.totals[who] = {};
      for (const [name, url] of lists) {
        const res = await call(tk[who], 'GET', url);
        out.totals[who][name] = res.status === 200 ? totalOf(res) : `HTTP ${res.status}`;
        if (res.status === 200 || res.status === 403) out.answered += 1;
      }
      // a record of ANOTHER team, opened by its address
      const other = ['cb2', 'tt2'].includes(who) ? t1 : t2;
      out.direct[who] = {};
      for (const [kind, url] of [['Vụ việc', `/incidents/${other.incident}`], ['Vụ án', `/cases/${other.case}`], ['Đơn thư', `/petitions/${other.petition}`]]) out.direct[who][kind] = (await call(tk[who], 'GET', url)).status;
    }
    return out;
    };
    // (a) the permission mode of a new database (OFF: role permissions + the team scope)
    const off = await read();
    // (b) ENFORCE with the starter templates, as production runs (as-is.md): asked by one administrator, approved by another
    const enforced = await enforce();
    let out = off;
    try {
      if (enforced.ok) out = await read();
      snapshot['SDC-11-16'] = { off, enforce: enforced.ok ? out : null, enforceSteps: enforced.steps };
      if (!enforced.ok) s.notRun('bật chế độ quyền theo tổ ENFORCE như production', `NOT RUN: ${L.short(enforced.steps)}`);
      s.check('chế độ ENFORCE (như production): 8 tài khoản × 4 danh sách = 32 con số đều đọc được (200 hoặc bị từ chối 403, không lỗi máy chủ)', enforced.ok && out.answered === 32, out.totals);
      // Production runs ENFORCE (as-is.md), so the regression is pinned there; what the default mode of a new database does is recorded as an observation.
      if (off.answered !== 32) s.note(`QUAN SÁT ở chế độ OFF (không phải chế độ của production): ${32 - off.answered}/32 lượt đọc danh sách trả lỗi máy chủ, xem dòng "OFF — 32 dòng tổng"`);
      const kqList = rowsOf((await call(tk.kq, 'GET', '/incidents?limit=50')).body).map((r) => r.id);
      const kqOpen = await call(tk.kq, 'GET', `/incidents/${t10}`);
      s.check('tài khoản kq (không có quyền của sổ) thấy Vụ việc của tổ mình (T10): trong danh sách và mở được', kqList.includes(t10) && kqOpen.status === 200, [kqList.length, kqOpen.status]);
      s.note(`ENFORCE — 32 dòng tổng: ${JSON.stringify(out.totals)}`);
      s.note(`ENFORCE — mở thẳng hồ sơ của tổ khác (mã HTTP): ${JSON.stringify(out.direct)}`);
      s.note(`OFF — 32 dòng tổng: ${JSON.stringify(off.totals)}`);
      s.note(`OFF — mở thẳng hồ sơ của tổ khác (mã HTTP): ${JSON.stringify(off.direct)}`);
      s.note('CSDL thử chưa có Hồ sơ phân công nào: phần mở thẳng Hồ sơ phân công không có dữ liệu để thử');
    } finally {
      if (enforced.ok) { const back = await call(tk.qt, 'POST', '/authz/mode', { mode: 'OFF', reason: 'UAT đường cơ sở xong' }); s.note(`chế độ quyền trả về OFF: ${back.status} ${back.body?.mode ?? ''}`); }
    }
  });
}

async function sdc1111() {
  await scenario('SDC-11-11', 'Hồ sơ tạm đình chỉ dừng đồng hồ quy trình; phục hồi thì hạn bước dời đúng thời gian dừng', async (s) => {
    // A default flow for incidents, one step that sets the record deadline (set-up through the product's own API).
    const made = await call(tk.qt, 'POST', '/processing-flows', { name: `${TAG} vụ việc mặc định`, recordKind: 'INCIDENT', isDefault: true });
    const flowId = made.body?.id ?? made.body?.flow?.id ?? rowsOf((await call(tk.qt, 'GET', '/processing-flows?recordKind=INCIDENT')).body).find((x) => x.isDefault)?.id;
    const g = flowId ? (await call(tk.qt, 'GET', `/processing-flows/${flowId}`)).body : null;
    if (flowId && !g?.published) {
      const d = g?.draft;
      await call(tk.qt, 'PUT', `/processing-flows/${flowId}/versions/${d?.id}/steps`, { steps: [{ name: 'Giải quyết tin báo', durationValue: 20, durationUnit: 'DAY', anchor: 'PROPOSED', redDays: 1, yellowDays: 3, greenDays: 5, setsRecordDeadline: true, parties: [{ partyKind: 'RECORD_TEAM', role: 'MAIN' }] }], expectedRevision: d?.revision });
      const g2 = (await call(tk.qt, 'GET', `/processing-flows/${flowId}`)).body;
      await call(tk.qt, 'POST', `/processing-flows/${flowId}/versions/${d?.id}/publish`, { expectedRevision: g2?.draft?.revision });
    }
    const published = flowId ? (await call(tk.qt, 'GET', `/processing-flows/${flowId}`)).body?.published : null;
    if (!published) return s.notRun('chuẩn bị quy trình mặc định cho Vụ việc', `NOT RUN: no published default flow for incidents (${made.status} ${L.short(made.body)})`);
    const id = idOf(await newIncident(tk.cb1, 'R07 đồng hồ'));
    const rec = async () => { const r = await call(tk.qt, 'GET', `/processing/records/INCIDENT/${id}`); return r.status === 200 ? r.body : null; };
    const poll = async (want, tries = 60) => { for (let i = 0; i < tries; i++) { const now = await rec(); if (want(now)) return now; await sleep(2000); } return null; };
    const flow = await poll((x) => !!x, 20);
    if (!flow) return s.notRun('Vụ việc có quy trình', 'NOT RUN: the new incident got no processing flow within 40 s');
    if (flow.confirmed === false) await call(tk.qt, 'POST', `/processing/records/INCIDENT/${id}/confirm`, {});
    await moveTo(tk.cb1, id, 'DANG_XAC_MINH');
    const started = await rec();
    const step0 = started?.steps?.[0];
    const dueBefore = Date.parse(step0?.regulatoryDueAt);
    const sent = Date.now();
    const sus = await moveTo(tk.cb1, id, 'TAM_DINH_CHI', TDC_BODY(`R07-${RUN}`));
    if (sus.status !== 200 || !Number.isFinite(dueBefore)) return s.notRun('tạm đình chỉ Vụ việc đang có hạn bước', `NOT RUN: ${messageOf(sus)}; due ${step0?.regulatoryDueAt}; confirmed ${started?.confirmed}; match ${started?.match}`);
    const paused = await poll((x) => !!x?.pausedSince);
    s.check('trong lúc tạm đình chỉ, đồng hồ quy trình ở trạng thái dừng (trong 120 giây sau lệnh)', !!paused && Date.parse(paused.pausedSince) >= sent - 5000, paused?.pausedSince ?? 'pausedSince never appeared');
    if (!paused) return;
    s.check('bước không bị tính quá hạn trong lúc dừng', paused.steps.every((x) => x.band !== 'OVERDUE'), paused.steps.map((x) => [x.name, x.band]));
    await sleep(20_000); // a pause long enough to measure
    const resumeSent = Date.now();
    const res = await moveTo(tk.cb1, id, 'PHUC_HOI_NGUON_TIN', { decisionNumber: `R07-PH-${RUN}`, decisionDate: today });
    if (res.status !== 200) return s.notRun('phục hồi qua PATCH /incidents/:id/status', `NOT RUN: ${messageOf(res)}`);
    const resumed = await poll((x) => x && !x.pausedSince);
    const seen = Date.now();
    const shift = resumed ? Date.parse(resumed.steps[0].regulatoryDueAt) - dueBefore : null;
    const from = Date.parse(paused.pausedSince);
    snapshot['SDC-11-11'] = { dueBefore: step0?.regulatoryDueAt, pausedSince: paused.pausedSince, dueAfter: resumed?.steps?.[0]?.regulatoryDueAt ?? null, shiftMs: shift, lower: resumeSent - from, upper: seen - from };
    s.check('sau phục hồi, hạn bước dời đúng bằng thời gian đã dừng (đo bằng đồng hồ thật: từ mốc dừng máy chủ báo tới lúc đồng hồ chạy lại)', resumed !== null && shift >= resumeSent - from && shift <= seen - from, snapshot['SDC-11-11']);
    s.notRun('con số của kịch bản: TĐC 01/12/2026, phục hồi 11/12/2026, hạn bước 20/12/2026 → 30/12/2026 (dời 10 ngày)', 'NOT RUN: máy chủ không có đường đặt đồng hồ giả qua HTTP; lượt này chỉ đo được tính chất "dời đúng thời gian dừng" ở thang giây');
  });
}

async function sdc1107() {
  await scenario('SDC-11-07', 'Hành động pháp lý Vụ án ngoài nhóm TĐC/ĐC/phục hồi: trình, duyệt, thực thi, từ chối', async (s) => {
    const ACTION = 'CONCLUDE_INITIAL'; // "Kết luận điều tra đề nghị truy tố": outside SUSPEND_*, DISCONTINUE_*, RESTORE_*, REVIEW_EXPIRY
    const sources = [{ instrument: 'BLTTHS 2015 (UAT)', provision: 'Điều 232', url: 'https://example.test/law', authority: 'Quốc hội', effectiveFrom: '2026-01-01' }];
    const ruleVersion = async (id) => { const r = await stamp('case_rule_versions', id); return { expectedUpdatedAt: r.at, expectedRevision: r.revision }; };
    const created = await call(tk.cb1, 'POST', '/cases/governance/rules', { code: `${TAG}-rule`, requestKey: `${TAG}-rule-draft`, effectiveFrom: '2026-01-01', definition: { actions: [{ code: ACTION, legalSources: sources }] } });
    const ruleId = idOf(created);
    const steps = { create: messageOf(created) };
    if (ruleId) {
      steps.validate = messageOf(await call(tk.cb1, 'POST', `/cases/governance/rules/${ruleId}/validate`, await ruleVersion(ruleId)));
      steps.review = messageOf(await call(tk.tt1, 'POST', `/cases/governance/rules/${ruleId}/review`, await ruleVersion(ruleId)));
      steps.publish = messageOf(await call(tk.pub, 'POST', `/cases/governance/rules/${ruleId}/publish`, await ruleVersion(ruleId)));
    }
    if (!ruleId || !/^2/.test(steps.publish)) return s.notRun('chuẩn bị: một bộ quy tắc pháp lý đã xuất bản cho hành động', `NOT RUN: the rule could not be drafted, reviewed and published over HTTP (${L.short(steps)})`);
    const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
    const run = async (label, approve) => {
      const caseId = idOf(await newCase(tk.cb1, `R04 ${label}`));
      // Set-up the API cannot do while case governance is on: an investigation in its initial phase.
      await pg.query(`UPDATE "cases" SET "status" = 'DANG_DIEU_TRA', "investigationPhase" = 'INITIAL', "ngayKhoiTo" = '2026-01-01' WHERE "id" = $1`, [caseId]);
      const doc = await L.upload(tk.cb1, '/documents', 'quyet-dinh.pdf', 'application/pdf', PDF, { title: `${TAG} QĐ ${label}`, caseId });
      const docId = idOf(doc);
      const before = await stamp('cases', caseId);
      const version = async (requestId) => { const c = await stamp('cases', caseId); const r = requestId ? await stamp('case_action_requests', requestId) : null; return { requestKey: `${TAG}-${label}-${Math.random().toString(36).slice(2)}`, expectedUpdatedAt: c.at, ...(r ? { expectedAggregateUpdatedAt: r.at, expectedRevision: r.revision } : {}) }; };
      const payload = { decision: { type: 'CONCLUSION', number: `KL-${RUN}-${label}`, date: '2026-12-01', effectiveDate: '2026-12-02', issuer: 'Cơ quan CSĐT (UAT)', signatory: 'Thủ trưởng (UAT)', legalBasis: 'Điều 232 BLTTHS 2015', sourceDocumentId: docId } };
      const out = { doc: messageOf(doc) };
      const draft = await call(tk.cb1, 'POST', `/cases/${caseId}/actions`, { ...(await version()), actionCode: ACTION, ruleVersionId: ruleId, payload });
      const requestId = idOf(draft);
      out.create = messageOf(draft);
      if (!requestId) return { out, caseId, before, after: await stamp('cases', caseId) };
      const submit = await call(tk.cb1, 'POST', `/cases/${caseId}/actions/${requestId}/submit`, { ...(await version(requestId)), reviewerId: U.tt1 });
      out.submit = messageOf(submit);
      out.afterSubmit = (await stamp('case_action_requests', requestId))?.status;
      const review = await call(tk.tt1, 'POST', `/cases/${caseId}/actions/${requestId}/review`, { ...(await version(requestId)), approve, note: approve ? 'Đã đối chiếu hồ sơ' : 'Chưa đủ căn cứ, trả lại' });
      out.review = messageOf(review);
      out.afterReview = (await stamp('case_action_requests', requestId))?.status;
      if (approve) {
        const exec = await call(tk.tt1, 'POST', `/cases/${caseId}/actions/${requestId}/execute`, await version(requestId));
        out.execute = messageOf(exec);
        out.afterExecute = (await stamp('case_action_requests', requestId))?.status;
      }
      const after = await stamp('cases', caseId);
      out.caseBefore = [before.status, before.investigationPhase];
      out.caseAfter = [after.status, after.investigationPhase];
      out.decisions = await countOf(`SELECT count(*)::int AS n FROM "case_decisions" WHERE "caseId" = $1`, [caseId]);
      out.history = (await pg.query(`SELECT "fromStatus"::text || '→' || "toStatus"::text AS h FROM "case_status_history" WHERE "caseId" = $1`, [caseId])).rows.map((r) => r.h);
      return { out, caseId, before, after };
    };
    const one = await run('an-1', true);
    const two = await run('an-2', false);
    snapshot['SDC-11-07'] = { rule: steps, action: ACTION, case1: one.out, case2: two.out };
    const good = (m) => /^2\d\d/.test(String(m));
    s.check('Vụ án 1: tạo và trình hành động thành công (cb1)', good(one.out.create) && good(one.out.submit), one.out);
    s.check('Vụ án 1: tt1 duyệt thành công', good(one.out.review), one.out);
    s.check('Vụ án 1: thực thi thành công, sinh đúng một quyết định và một dòng lịch sử trạng thái', good(one.out.execute) && one.out.decisions === 1 && (one.out.history ?? []).length === 1, one.out);
    s.check('Vụ án 2: tạo và trình thành công, tt1 từ chối với lý do thành công', good(two.out.create) && good(two.out.submit) && good(two.out.review), two.out);
    s.check('hành động bị từ chối không đổi gì trên Vụ án 2 (trạng thái, giai đoạn, không quyết định, không lịch sử)', !!two.after && good(two.out.review) && two.after.status === two.before.status && two.after.investigationPhase === two.before.investigationPhase && two.out.decisions === 0 && (two.out.history ?? []).length === 0, two.out);
    s.note(`bản chụp đối chứng: Vụ án 1 ${JSON.stringify(one.out.caseBefore)} → ${JSON.stringify(one.out.caseAfter)}, hành động ${one.out.afterSubmit} → ${one.out.afterReview} → ${one.out.afterExecute}; Vụ án 2 hành động ${two.out.afterSubmit} → ${two.out.afterReview}`);
    s.note('ý "form của hành động không có nhóm ô của sổ" là ý trên màn hình, không kiểm ở lượt API; "hai sổ không có bản ghi" chỉ có sau triển khai');
  });
}

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// PART 2 — a sample of the new feature (expected to FAIL today)
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function newFeature() {
  const tables = (await pg.query(`SELECT "table_name" FROM information_schema.tables WHERE "table_schema" = 'public' AND ("table_name" LIKE 'stay%' OR "table_name" LIKE '%suspension_entr%' OR "table_name" LIKE '%register%')`)).rows.map((r) => r.table_name);
  await scenario('SDC-01-01', '[mới] Menu và danh sách Sổ tạm đình chỉ, Sổ đình chỉ mở được', async (s) => {
    const a = await call(tk.qt, 'GET', '/stay-register?register=SUSPENSION');
    const b = await call(tk.qt, 'GET', '/stay-register?register=DISCONTINUATION');
    s.check('lệnh lấy danh sách của hai sổ trả lời 200 (route theo PLAN.md: /stay-register)', a.status === 200 && b.status === 200, [messageOf(a), messageOf(b)]);
  });
  await scenario('SDC-02-08', '[mới] Lưu bản ghi nhập tay: có mã TDC-2026-NNNNN', async (s) => {
    const r = await call(tk.qt, 'POST', '/stay-register', { register: 'SUSPENSION', recordKind: 'INCIDENT', decisionNumber: '22/QĐ', decisionDate: '2026-03-03', custodyTeamId: T.T1 });
    s.check('tạo bản ghi nhập tay thành công và trả mã "TDC-2026-" + 5 chữ số', ok2xx(r) && /TDC-2026-\d{5}/.test(JSON.stringify(r.body)), messageOf(r));
  });
  await scenario('SDC-03-01', '[mới] Tạm đình chỉ một Vụ việc đang xác minh: sổ có đúng một bản ghi', async (s) => {
    const id = await incidentAt(tk.cb1, 'mới 03-01', 'DANG_XAC_MINH');
    const r = await moveTo(tk.cb1, id, 'TAM_DINH_CHI', TDC_BODY(`160/QĐ-TĐC-${RUN}`));
    const list = await call(tk.qt, 'GET', `/stay-register?register=SUSPENSION&recordId=${id}`);
    s.check('sau khi Vụ việc sang Tạm đình chỉ, sổ có đúng một bản ghi "Đang hiệu lực" gắn Vụ việc đó, thông báo có mã sổ TDC-2026-…', r.status === 200 && list.status === 200 && rowsOf(list.body).length === 1 && /TDC-2026-/.test(JSON.stringify(r.body)), { suspend: r.status, registerList: messageOf(list), registerTablesInDatabase: tables, codeInAnswer: /TDC-2026-/.test(JSON.stringify(r.body)) });
  });
  await scenario('SDC-03-10', '[mới] Vụ việc có ô Phân loại tội phạm: lưu và hiện lại', async (s) => {
    const id = await incidentAt(tk.cb1, 'mới 03-10', 'DANG_XAC_MINH');
    const row = await incident(tk.cb1, id);
    const put = await call(tk.cb1, 'PUT', `/incidents/${id}`, { capDoToiPham: 'DAC_BIET_NGHIEM_TRONG', expectedUpdatedAt: row.updatedAt });
    const again = await incident(tk.cb1, id);
    s.check('lưu "Đặc biệt nghiêm trọng" vào Phân loại tội phạm của Vụ việc rồi mở lại thấy đúng giá trị', ok2xx(put) && again.capDoToiPham === 'DAC_BIET_NGHIEM_TRONG', { put: messageOf(put), fieldInRecord: 'capDoToiPham' in again, value: again.capDoToiPham ?? null });
  });
  await scenario('SDC-04-01', '[mới] Phục hồi bản ghi sổ gắn Vụ việc', async (s) => {
    const r = await call(tk.qt, 'POST', `/stay-register/${TAG}-khong-co/restore`, { decisionNumber: '05/QĐ-PH', decisionDate: '2026-12-10' });
    const list = await call(tk.qt, 'GET', '/stay-register?register=SUSPENSION&status=ACTIVE');
    s.check('có danh sách bản ghi sổ "Đang hiệu lực" để phục hồi và lệnh phục hồi của sổ tồn tại', list.status === 200 && r.status !== 404, [messageOf(list), messageOf(r)]);
  });
  await scenario('SDC-06-01', '[mới] "Tải tệp mẫu" của sổ trả tệp ba sheet', async (s) => {
    const f = await L.fetchFile(tk.qt, '/stay-register/import/template.xlsx');
    s.check('tệp mẫu .xlsx của sổ tải được', f.status === 200 && f.bytes.subarray(0, 2).toString() === 'PK', [f.status, f.type]);
  });
  await scenario('SDC-06-13', '[mới] Xem trước nhập Excel của sổ: mã xem trước dùng một lần', async (s) => {
    const up = await L.upload(tk.qt, '/stay-register/import/preview', 'so.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', Buffer.from('PK'));
    s.check('lệnh xem trước nhập của sổ tồn tại (trả lời khác 404)', up.status !== 404, messageOf(up));
  });
  await scenario('SDC-08-08', '[mới] Hai tài nguyên quyền và ba mẫu quyền dựng sẵn của sổ', async (s) => {
    await call(tk.qt, 'POST', '/authz/templates/starters');
    const names = rowsOf((await call(tk.qt, 'GET', '/authz/templates')).body).map((t) => t.name);
    const subjects = [...new Set(rowsOf((await call(tk.qt, 'GET', '/admin/permissions')).body).map((p) => p.subject))];
    s.check('danh sách quyền có hai tài nguyên của sổ (SuspensionEntry, DiscontinuationEntry)', subjects.includes('SuspensionEntry') && subjects.includes('DiscontinuationEntry'), subjects);
    s.check('các mẫu quyền dựng sẵn có "Sổ: cán bộ" và "Sổ: tổ trưởng"', names.includes('Sổ: cán bộ') && names.includes('Sổ: tổ trưởng'), names);
  });
  await scenario('SDC-08-14', '[mới] Công tắc `stay-register` của sổ', async (s) => {
    const flags = rowsOf((await call(tk.qt, 'GET', '/feature-flags')).body).map((f) => f.key);
    s.check('công tắc `stay-register` có trong danh sách công tắc', flags.includes('stay-register'), { total: flags.length, alike: flags.filter((k) => /stay|suspen|so-/.test(k)) });
  });
  await scenario('SDC-09-01', '[mới] Chạy thử công cụ nạp dữ liệu cũ vào sổ', async (s) => {
    const cli = path.join(L.BACKEND, 'src/stay-register/cli/nap-so-tu-ho-so.ts');
    const scripts = Object.keys(JSON.parse(fs.readFileSync(path.join(L.BACKEND, 'package.json'), 'utf8').replace(/^﻿/, '')).scripts).filter((k) => /stay|nap-so/.test(k));
    s.check('công cụ nạp (PLAN.md: backend/src/stay-register/cli/nap-so-tu-ho-so.ts) có để chạy thử', fs.existsSync(cli) && scripts.length > 0, { cliFileExists: fs.existsSync(cli), npmScripts: scripts });
  });
  await scenario('SDC-11-06', '[mới] API cũ sang Phục hồi nguồn tin đưa Vụ việc về trạng thái trước (Đã phân công)', async (s) => {
    const id = await incidentAt(tk.cb1, 'mới 11-06', 'DA_PHAN_CONG');
    const sus = await moveTo(tk.cb1, id, 'TAM_DINH_CHI', { decisionNumber: '171/QĐ-TĐC', decisionDate: '2026-12-09', canCu: 'Điều 148 BLTTHS 2015', lyDoTamDinhChiVuViec: ['CAN_CU_KHAC'] });
    const res = await moveTo(tk.cb1, id, 'PHUC_HOI_NGUON_TIN', { decisionNumber: '07/QĐ-PH', decisionDate: '2026-12-10' });
    const row = await incident(tk.cb1, id);
    // oracle: SDC-11-06 · "Sau lệnh thứ hai: VV-PC-1 ở "Đã phân công"; lịch sử có hai dòng → Phục hồi nguồn tin → Đã phân công."
    s.check('sau lệnh phục hồi, Vụ việc ở "Đã phân công"; lịch sử có hai dòng → Phục hồi nguồn tin → Đã phân công', sus.status === 200 && res.status === 200 && row.status === 'DA_PHAN_CONG' && historyOf(row).includes('PHUC_HOI_NGUON_TIN→DA_PHAN_CONG'), { suspend: sus.status, restore: res.status, statusAfter: row.status, history: historyOf(row) });
  });
}

// ── negative controls: the ruler must be able to go red ────────────────────────────────────────────────────────
async function canaries() {
  const before = L.results.length;
  await scenario('CANARY-1', '[chứng âm] một Vụ việc mới tiếp nhận đã ở Tạm đình chỉ (mệnh đề sai)', async (s) => {
    const id = await incidentAt(tk.cb1, 'chứng âm', 'TIEP_NHAN');
    s.check('trạng thái là TAM_DINH_CHI', (await incident(tk.cb1, id)).status === 'TAM_DINH_CHI', 'as it should: red');
  });
  await scenario('CANARY-2', '[chứng âm] route không tồn tại trả 200 (mệnh đề sai)', async (s) => {
    s.check('GET /khong-co-route trả 200', (await call(tk.qt, 'GET', `/khong-co-route-${RUN}`)).status === 200, 'as it should: red');
  });
  const mine = L.results.splice(before);
  const allRed = mine.length === 2 && mine.every((r) => r.status === 'FAIL');
  console.log(`${allRed ? 'CANARIES OK' : 'CANARIES BROKEN'}: ${mine.map((r) => `${r.id}=${r.status}`).join(', ')}\n`);
  return { allRed, canaries: mine.map((r) => ({ id: r.id, status: r.status })) };
}

async function main() {
  pg = new L.Client({ connectionString: L.DB_URL });
  await pg.connect();
  const health = await fetch(`${L.BASE}/health`).then((r) => r.json()).catch(() => null);
  if (health?.status !== 'ok') { console.error('NO-RUN: the local server does not answer /health'); process.exit(3); }
  tk = await S.seed(pg);
  if (!Object.values(tk).every(Boolean)) { console.error(`NO-RUN: not every throw-away account could log in: ${JSON.stringify(Object.fromEntries(Object.entries(tk).map(([k, v]) => [k, !!v])))}`); process.exit(3); }
  CRIME_ID = (await pg.query(`SELECT "id" FROM "crimes" ORDER BY "id" LIMIT 1`)).rows[0]?.id ?? null;
  KKT_CODE = 'KHONG_CO_SU_VIEC'; // a value of the catalogue of reasons (Điều 157 BLTTHS)
  console.log(`run ${RUN} · server ${health.version} · database pc02_uat_so_tdc · ${new Date().toISOString()}\n`);
  let canary = null;
  try {
    console.log('═══ PART 1 — regression (must pass today) ═══\n');
    const part1 = [['12', sdc1112], ['03', sdc1103], ['04', sdc1104], ['05', sdc1105], ['13', sdc1113], ['08', sdc1108], ['01', sdc1101], ['14', sdc1114], ['15', sdc1115], ['07', sdc1107], ['11', sdc1111], ['16', sdc1116]];
    for (const [key, fn] of part1) if (wanted(`11-${key}`)) await fn();
    if (ONLY.length === 0 || ONLY.includes('new')) { console.log('═══ PART 2 — new feature sample (expected to fail today) ═══\n'); await newFeature(); }
    canary = await canaries();
  } finally {
    await S.switchOffAccounts(pg).catch(() => undefined);
    await pg.end();
  }
  const suffix = ONLY.length ? `-${ONLY.join('_')}` : '';
  fs.writeFileSync(path.join(__dirname, 'results', `snapshot${suffix}.json`), JSON.stringify(snapshot, null, 1));
  L.saveArtifacts({ suffix, more: { canary } });
  const tally = (list) => ['PASS', 'FAIL', 'NOT RUN'].map((k) => `${k} ${list.filter((r) => r.status === k).length}`).join(' · ');
  const isRegression = (r) => /^SDC-11-/.test(r.id) && r.id !== 'SDC-11-06';
  const reg = L.results.filter(isRegression);
  const fresh = L.results.filter((r) => !isRegression(r));
  console.log(`REGRESSION (${reg.length} run by this script; SDC-11-09 is checked on screen, see web/): ${tally(reg)}`);
  console.log(`NEW FEATURE SAMPLE (${fresh.length}): ${tally(fresh)}`);
  console.log(`NEGATIVE CONTROLS: ${canary?.allRed ? 'all red (the ruler can fail)' : 'BROKEN — this report is void'}`);
}
main().catch((err) => { console.error(err); process.exit(1); });
