/**
 * Baseline of the unit / result-history work: what the product does TODAY for AC-R01..AC-R10 (docs/spec/SPEC.md,
 * section 5) and for a few of the new criteria, which are expected to FAIL before the work.
 *
 *   node uat/run/don-vi-baseline/baseline.cjs
 *
 * E2E_DB        default postgresql://postgres:postgres@127.0.0.1:5433/pc02_uat_don_vi_base (local pc02_uat_* only)
 * UAT_API_PORT  default 3977. The script seeds, starts the backend from source, checks and stops it.
 *
 * Set-up by SQL (accounts, units, records, switches); the starter templates and ENFORCE through the API, because the
 * product computes the templates from the officer role. Passwords are generated per run, never written or printed.
 * ORACLE: SPEC.md and the values seeded here; nothing expected is read back from the product. r04-snapshot.json and
 * r06-slip.txt hold what the unchanged product answered on the first run; later runs are compared with them.
 */
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const ROOT = path.join(__dirname, '../../..');
const L = require(path.join(ROOT, 'tools/uat-so-tdc/lib.cjs'));
const S = require(path.join(ROOT, 'tools/uat-so-tdc/may-chu.cjs'));
const bcrypt = L.fromBackend('bcrypt');
const ExcelJS = L.fromBackend('exceljs');
const PizZip = L.fromBackend('pizzip');
const D = L.fromBackend('docx');
// `timestamp without time zone` holds UTC: without this pg writes a Date in local time, seven hours off.
L.fromBackend('pg').defaults.parseInputDatesAsUTC = true;

const db = L.database(process.env.E2E_DB || 'postgresql://postgres:postgres@127.0.0.1:5433/pc02_uat_don_vi_base');
const PORT = Number(process.env.UAT_API_PORT || 3977);
const BASE = `http://127.0.0.1:${PORT}/api/v1`;
const RUN = randomBytes(4).toString('hex');
const PASSWORD = `Uat-${randomBytes(18).toString('base64url')}!9a`;
const { call, login } = L.api(BASE);
const STARTED = new Date();
const YESTERDAY = new Date(STARTED.getTime() - 86400000).toISOString().slice(0, 10);
const WIDE = 'fromDate=1990-01-01&toDate=2100-12-31&limit=100';

// ── results ─────────────────────────────────────────────────────────────────────────────────────────────────────
const results = [];
/** One criterion: `parts` are [what, ok, seen]; PASS only when all are. */
function report(id, parts) {
  const bad = parts.filter((p) => !p[1]);
  const show = (p) => `${p[0]}${p[2] === undefined ? '' : `: ${(typeof p[2] === 'string' ? p[2] : JSON.stringify(p[2])).slice(0, 260)}`}`;
  results.push({ id, ok: bad.length === 0 });
  console.log(`${id.padEnd(7)} ${bad.length ? 'FAIL' : 'PASS'}  ${bad.length ? `${parts.length - bad.length}/${parts.length} met | NOT MET: ${bad.map(show).join(' | ')}` : parts.map(show).join(' | ')}`);
}
async function criterion(id, body) {
  const parts = [];
  try {
    await body((what, ok, seen) => parts.push([what, !!ok, seen]));
  } catch (err) {
    parts.push(['script error', false, String(err?.stack ?? err).split('\n').slice(0, 3).join(' ')]);
  }
  report(id, parts);
}
const brief = (r) => `${r.status} ${JSON.stringify(r.body?.message ?? r.body?.error?.message ?? r.body?.error ?? r.body?.code ?? '').slice(0, 140)}`;
const d = (r) => r.body?.data ?? r.body;

// ── people and units ────────────────────────────────────────────────────────────────────────────────────────────
const T = { root: 'dvb-pc02', d1: 'dvb-doi1', to2: 'dvb-doi1-to2', d4: 'dvb-doi4', t7: 'dvb-tct7', t8: 'dvb-tct8', ward: 'dvb-ward', rev: 'dvb-review' };
const TEAMS = [
  [T.root, 'PC02', null, null],
  [T.d1, 'Đội 1 (TT)', T.root, null],
  [T.to2, 'Tổ 2 – Đội 1', T.d1, null],
  [T.d4, 'Đội 4 (TT)', T.root, null],
  [T.t7, 'Tổ công tác Số 7', T.root, null],
  [T.t8, 'Tổ công tác Số 8', T.root, null],
  [T.rev, 'Tổ thẩm định (uat)', T.root, null],
  [T.ward, 'Công an phường Vườn Lài (uat)', null, 'dvb-dir-ward'],
];
const U = Object.fromEntries(['admin', 'admin2', 'd1', 'to2', 'd4', 't7', 't8', 'dispatch', 'ward', 'review'].map((k) => [k, `dvb-u-${k}`]));
const MEMBER = { d1: T.d1, to2: T.to2, d4: T.d4, t7: T.t7, t8: T.t8, dispatch: T.d4, ward: T.ward, review: T.rev };
const TEMPLATE = {
  [T.d1]: 'STARTER_AS_TODAY',
  [T.to2]: 'STARTER_TEAM_ONLY',
  [T.d4]: 'STARTER_TEAM_ONLY',
  [T.t7]: 'STARTER_TEAM_ONLY',
  [T.t8]: 'STARTER_TEAM_ONLY',
  [T.ward]: 'STARTER_WARD_SUBMIT',
  [T.rev]: 'STARTER_WARD_REVIEW',
};
const SWITCHES = ['processing_flow', 'processing_flow_records', 'ward-assignments', 'CASE_GOVERNANCE_V1'];

const insert = (pg, table, row, tail = '') => {
  const keys = Object.keys(row);
  return pg.query(`INSERT INTO "${table}" (${keys.map((k) => `"${k}"`).join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')}) ${tail}`, Object.values(row));
};
const P = {}; // petitions of this run, by label
const WARD = {};
let CRIME = null;
let sttNo = 0;
async function petition(pg, label, over = {}) {
  sttNo += 1;
  P[label] = `dvb-${RUN}-p-${label}`;
  await insert(pg, 'petitions', {
    id: P[label], stt: `1998-${parseInt(RUN.slice(0, 5), 16)}${sttNo}`, senderName: `Nguyễn ${RUN} ${label}`, receivedDate: STARTED, ngayDeXuat: STARTED,
    detailContent: `Nội dung ${label} ${RUN}`, enteredById: U.to2, crimeChinhId: CRIME, huongXuLy: 'GIAO_DON', updatedAt: STARTED, ...over,
  });
}

/** R04 set: fixed values, never changed by a check. */
const ORDER = ['MOI_TIEP_NHAN', 'DANG_XU_LY', 'CHO_PHE_DUYET', 'DA_LUU_DON', 'DA_GIAI_QUYET', 'DA_CHUYEN_VU_VIEC'];
// search key → column
const TEXT = {
  loaiThongTin: 'loaiThongTin', nguonDon: 'nguonDon', nguoiGui: 'senderName', tomTat: 'detailContent', donViGiaiQuyet: 'donViGiaiQuyet', ketQuaXuLyKhac: 'ketQuaXuLyKhac', doiTuong: 'suspectedPerson',
  soPhieuChuyen: 'soPhieuChuyen', nhanXet: 'nhanThay', deXuat: 'deXuat', ghiChuTrungDon: 'raSoatTrung', baoCaoBanGiamDoc: 'baoCaoBanGiamDocText', phuongThucThuDoan: 'phuongThucThuDoan', phanLoaiNguonTin: 'phanLoaiNguonTin',
  dieuTraVien: 'dieuTraVien', soDienThoai: 'senderPhone', namSinh: 'senderBirthYear', soCccd: 'senderIdNumber', noiCapCccd: 'senderIdIssuePlace', diaChi: 'senderAddress', soQDPhanCongNguonTin: 'soQDPhanCongNguonTin',
  soQDTamDinhChiNguonTin: 'soQDTamDinhChiNguonTin', canCuTamDinhChiNguonTin: 'canCuTamDinhChiNguonTin', soPhucHoiNguonTin: 'soPhucHoiNguonTin',
};
const DATE = {
  ngayDeXuat: 'ngayDeXuat', hanXuLy: 'deadline', ngayTao: 'createdAt', ngayTiepNhan: 'receivedDate', ngayTiepNhanNguonTin: 'ngayTiepNhanNguonTin', ngayVietDon: 'petitionDate', ngayGiaoDonViGiaiQuyet: 'ngayGiaoDonViGiaiQuyet',
  ngayPhieuChuyen: 'ngayPhieuChuyen', ngayCapCCCD: 'senderIdIssueDate', ngayQDPhanCongNguonTin: 'ngayQDPhanCongNguonTin', ngayQDTamDinhChiNguonTin: 'ngayQDTamDinhChiNguonTin', ngayPhucHoiNguonTin: 'ngayPhucHoiNguonTin', thoiHanUTDT: 'thoiHanUTDT',
};
const R04 = Array.from({ length: 6 }, (_, i) => {
  const n = i + 1;
  const row = {
    id: `dvb-r04-${n}`, stt: `1999-${[9, 10, 101, 11, 2, 30][i]}`, status: ORDER[(i * 5 + 1) % 6], huongXuLy: ['GIAO_DON', 'CHUYEN_DON', 'TRA_LUU_DON'][i % 3], ghiChuKhac: 'R04BASE',
    enteredById: i % 2 ? U.to2 : U.d4, assignedTeamId: [T.d4, T.to2, null][i % 3], soLuongBiHai: 40 + n, soTienBiThietHai: 1000000 + n,
  };
  Object.values(TEXT).forEach((col, c) => { row[col] = `R04c${c}v${n}z`; });
  row.senderPhone = `091000000${n}`;
  row.senderBirthYear = `196${n}`;
  row.senderIdNumber = `07900000000${n}`;
  Object.values(DATE).forEach((col, c) => { row[col] = new Date(Date.UTC(2010 + c, (n * 5) % 12, 10 + n, 5)); });
  row.updatedAt = new Date(Date.UTC(2025, 0, [4, 2, 6, 1, 5, 3][i], 5));
  return row;
});
R04[4].ngayDeXuat = R04[1].ngayDeXuat; // a tie: the second key is the number, in the same direction
R04[2].deadline = null;

async function seed(pg) {
  const hash = await bcrypt.hash(PASSWORD, 10);
  const role = async (n) => (await pg.query('SELECT "id" FROM "roles" WHERE "name" = $1', [n])).rows[0].id;
  const admin = await role('ADMIN');
  const officer = await role('OFFICER');
  await pg.query('INSERT INTO "role_permissions" ("roleId","permissionId") SELECT $1, "id" FROM "permissions" ON CONFLICT DO NOTHING', [admin]);
  // The repository's officer seed holds no Document permission; the officers of production handle files (as-is.md, H7).
  await pg.query(`INSERT INTO "role_permissions" ("roleId","permissionId") SELECT $1, "id" FROM "permissions" WHERE "subject" = 'Document' ON CONFLICT DO NOTHING`, [officer]);
  await insert(pg, 'directories', { id: 'dvb-dir-ward', type: 'WARD', code: 'dvb-ward', name: 'Phường Vườn Lài (uat)', updatedAt: STARTED }, 'ON CONFLICT DO NOTHING');
  for (const [id, name, parentId, wardId] of TEAMS) {
    await insert(pg, 'teams', { id, name, code: id, parentId, wardId, level: id === T.to2 ? 2 : parentId ? 1 : 0, updatedAt: STARTED }, 'ON CONFLICT ("id") DO NOTHING');
  }
  for (const [k, id] of Object.entries(U)) {
    await insert(pg, 'users', {
      id, username: id, email: `${id}@uat.local`, passwordHash: hash, roleId: k.startsWith('admin') ? admin : officer, isActive: true, twoFaSetupRequired: false,
      canDispatch: k === 'dispatch', firstName: k, lastName: 'Uat', phone: '0900000000', updatedAt: STARTED,
    }, 'ON CONFLICT ("id") DO UPDATE SET "passwordHash" = EXCLUDED."passwordHash", "isActive" = true');
    if (MEMBER[k]) await insert(pg, 'user_teams', { userId: id, teamId: MEMBER[k] }, 'ON CONFLICT DO NOTHING');
  }
  await pg.query(`DELETE FROM "data_access_grants" WHERE "granteeId" LIKE 'dvb-u-%'`);
  await pg.query('INSERT INTO "feature_flags" ("key","label","enabled","updatedAt") SELECT k, k, true, now() FROM unnest($1::text[]) k ON CONFLICT ("key") DO UPDATE SET "enabled" = true', [SWITCHES]);
  CRIME = (await pg.query('SELECT "id" FROM "crimes" ORDER BY "code" LIMIT 1')).rows[0].id;
  for (const row of R04) await insert(pg, 'petitions', { crimeChinhId: CRIME, ...row }, 'ON CONFLICT ("id") DO NOTHING');

  await petition(pg, 'to2', { assignedTeamId: T.to2 });
  await petition(pg, 'print', { assignedTeamId: T.to2, donViGiaiQuyet: `Tổ công tác Số 7 ${RUN}`, ketQuaXuLyKhac: `KQ-CU-${RUN}` });
  await petition(pg, 'files', { assignedTeamId: T.to2 });
  await petition(pg, 'd4', { assignedTeamId: T.d4, enteredById: U.admin });
  await petition(pg, 't7', { assignedTeamId: T.t7, enteredById: U.admin });
  await petition(pg, 'step', { assignedTeamId: T.d4, enteredById: U.admin });
  await petition(pg, 'nounit', { assignedTeamId: null, donViGiaiQuyet: null, enteredById: U.admin });
  for (const k of ['put', 'delete', 'convert', 'assign', 'result']) await petition(pg, `given-${k}`, { assignedTeamId: T.t7, donViGiaiQuyet: 'Tổ công tác Số 7' });
  for (const [k, team] of [['d4', T.d4], ['t7', T.t7]]) {
    await insert(pg, 'incidents', { id: `dvb-${RUN}-i-${k}`, code: `VV-${RUN}-${k}`, name: `Vụ việc ${RUN} ${k}`, assignedTeamId: team, ngayDeXuat: STARTED, updatedAt: STARTED });
    await insert(pg, 'cases', { id: `dvb-${RUN}-c-${k}`, name: `Vụ án ${RUN} ${k}`, caseProvenance: 'DIRECT_DISCOVERY', assignedTeamId: team, ngayDeXuat: STARTED, updatedAt: STARTED });
  }
  // A step being worked on a petition of Đội 4 names Tổ công tác Số 7.
  const f = `dvb-${RUN}-f`;
  const at = { updatedAt: STARTED };
  await insert(pg, 'proc_flows', { id: f, recordKind: 'PETITION', name: `Quy trình ${RUN}`, createdById: U.admin, updatedById: U.admin, ...at });
  await insert(pg, 'proc_flow_versions', { id: `${f}-v`, flowId: f, versionNo: 1, status: 'PUBLISHED', createdById: U.admin, ...at });
  await insert(pg, 'proc_flow_steps', { id: `${f}-s`, versionId: `${f}-v`, stepKey: 's1', order: 1, name: 'Xác minh', durationValue: 5, durationUnit: 'DAY', anchor: 'RECEIVED', redDays: 1, yellowDays: 2, greenDays: 3 });
  await insert(pg, 'proc_record_flows', { id: `${f}-r`, recordKind: 'PETITION', recordId: P.step, petitionId: P.step, flowId: f, versionId: `${f}-v`, match: 'MANUAL', ...at });
  await insert(pg, 'proc_record_steps', { id: `${f}-rs`, recordFlowId: `${f}-r`, recordKind: 'PETITION', recordId: P.step, stepId: `${f}-s`, stepKey: 's1', order: 1, status: 'OPEN', startAt: STARTED, ...at });
  await insert(pg, 'proc_record_step_parties', { id: `${f}-p`, recordStepId: `${f}-rs`, partyKind: 'TEAM', teamId: T.t7, role: 'MAIN', order: 1 });
}

/** Templates of the units and ENFORCE, through the API. */
async function enforce(tk) {
  await call(tk.admin, 'POST', '/authz/templates/starters');
  const templates = L.rowsOf((await call(tk.admin, 'GET', '/authz/templates')).body);
  const teams = L.rowsOf((await call(tk.admin, 'GET', '/authz/teams')).body);
  for (const [team, code] of Object.entries(TEMPLATE)) {
    const now = teams.find((t) => (t.teamId ?? t.id) === team);
    if (now?.mode === 'EXPLICIT') continue;
    const r = await call(tk.admin, 'PUT', `/authz/teams/${team}`, { mode: 'EXPLICIT', memberTemplateId: templates.find((t) => t.code === code)?.id, expectedRevision: now?.revision ?? 0, reason: 'UAT baseline' });
    if (r.status !== 200) throw new Error(`template of ${team}: ${brief(r)}`);
  }
  if (d(await call(tk.admin, 'GET', '/authz/mode'))?.mode !== 'ENFORCE') {
    const fp = async (t) => d(await call(t, 'GET', '/authz/mode/comparison'))?.fingerprint;
    const asked = await call(tk.admin, 'POST', '/authz/mode/requests', { reason: 'UAT baseline', acknowledge: await fp(tk.admin) });
    await call(tk.admin2, 'POST', `/authz/mode/requests/${d(asked)?.id}/approve`, { acknowledge: await fp(tk.admin2) });
  }
  const mode = d(await call(tk.admin, 'GET', '/authz/mode'));
  if (mode?.mode !== 'ENFORCE' || mode?.enforcing !== true) throw new Error(`ENFORCE not reached: ${JSON.stringify(mode).slice(0, 300)}`);
}

// ── helpers of the checks ───────────────────────────────────────────────────────────────────────────────────────
const get = (t, id) => call(t, 'GET', `/petitions/${id}`);
/** The ids of this run's records a person sees in a list. */
async function seen(t, kind = 'petitions') {
  // The incident list names its period parameters differently (query-incidents.dto.ts:168).
  const period = kind === 'incidents' ? WIDE.replace('fromDate', 'fromDateRange').replace('toDate', 'toDateRange') : WIDE;
  const r = await call(t, 'GET', `/${kind}?${period}&search=${RUN}`);
  if (r.status !== 200) throw new Error(`list ${kind}: ${brief(r)}`);
  return L.rowsOf(r.body).map((x) => x.id);
}
async function bytes(t, method, url, body) {
  const res = await fetch(`${BASE}${url}`, { method, headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: res.status, buf: Buffer.from(await res.arrayBuffer()) };
}
async function upload(t, url, fields, name, type, buf) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append('file', new Blob([buf], { type }), name);
  const res = await fetch(`${BASE}${url}`, { method: 'POST', headers: { Authorization: `Bearer ${t}` }, body: form });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const docxText = (buf) => new PizZip(buf).file('word/document.xml').asText().replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** First run writes the file; later runs compare. Only what the first run had is compared (a new column is no change). */
function snapshot(file, value) {
  const f = path.join(__dirname, file);
  if (!fs.existsSync(f)) {
    fs.writeFileSync(f, typeof value === 'string' ? value : JSON.stringify(value, null, 1));
    return [true, 'snapshot written (first run)'];
  }
  const old = fs.readFileSync(f, 'utf8');
  if (typeof value === 'string') return [old === value, old === value ? 'equal to the snapshot' : 'differs from the snapshot'];
  const diff = [];
  const walk = (a, b, at) => {
    if (a && typeof a === 'object') for (const k of Object.keys(a)) walk(a[k], b?.[k], `${at}/${k}`);
    else if (a !== b) diff.push(at);
  };
  walk(JSON.parse(old), JSON.parse(JSON.stringify(value)), '');
  return [diff.length === 0, diff.length ? `differs at ${diff.slice(0, 5).join(', ')}` : 'equal to the snapshot'];
}

// ── the checks ──────────────────────────────────────────────────────────────────────────────────────────────────
async function regression(tk) {
  await criterion('AC-R01', async (ok) => {
    const n = RUN.replace(/\D/g, '').padEnd(8, '7').slice(0, 8);
    const made = await call(tk.to2, 'POST', '/petitions', { receivedDate: YESTERDAY, senderName: `Tạo mới ${RUN}`, crimeChinhId: CRIME, assignedTeamId: T.to2, huongXuLy: 'GIAO_DON', donViGiaiQuyet: 'Đội 4 (TT)' });
    const id = d(made)?.id;
    ok('Tổ 2 tạo đơn', made.status === 201 && id, brief(made));
    if (!id) return;
    const text = ['senderName', 'unit', 'senderAddress', 'suspectedPerson', 'suspectedAddress', 'summary', 'detailContent', 'attachmentsNote', 'notes', 'nhanThay', 'deXuat', 'raSoatTrung', 'nguonDon', 'lyDoChuyen', 'canCuPhapLy', 'huongDanKhoiKien', 'lyDoTraDon', 'senderIdIssuePlace', 'soPhieuChuyen', 'toiDanhBanDau', 'noiXayRa', 'noiXayRaPhuongXa', 'loaiToiPham', 'phuongThucThuDoan', 'lanhDaoToTung', 'ketQuaXuLyKhac', 'dieuTraVien', 'donViGiaiQuyet', 'ghiChuKhac', 'yeuCauBoSung', 'baoCaoBanGiamDocText', 'tinhTrang', 'soQDPhanCongNguonTin', 'soQDTamDinhChiNguonTin', 'canCuTamDinhChiNguonTin', 'soPhucHoiNguonTin', 'sttCu'];
    const dates = ['receivedDate', 'ngayDeXuat', 'ngayPhieuChuyen', 'ngayTiepNhanNguonTin', 'ngayXayRa', 'ngayGiaoDonViGiaiQuyet', 'thoiHanUTDT', 'senderIdIssueDate', 'deadline', 'ngayQDPhanCongNguonTin', 'ngayQDTamDinhChiNguonTin', 'ngayPhucHoiNguonTin'];
    const change = {
      ...Object.fromEntries(text.map((k) => [k, `Sửa ${k} ${RUN}`])), ...Object.fromEntries(dates.map((k, i) => [k, `2026-0${(i % 9) + 1}-15`])),
      senderBirthYear: '1980', senderPhone: `09${n}`, senderEmail: `a${RUN}@uat.local`, senderIdNumber: `0790${n}`, soTienBiThietHai: 5000, soLuongBiHai: 3, laCongNgheCao: true, baoCaoBanGiamDoc: true, huongXuLy: 'CHUYEN_DON', gioTiepNhan: '09:30',
    };
    for (const [who, name] of [['to2', 'Tổ 2'], ['d1', 'Đội 1']]) {
      const body = who === 'd1' ? { ...change, ...Object.fromEntries(text.map((k) => [k, `${change[k]} (Đội 1)`])) } : change;
      const put = await call(tk[who], 'PUT', `/petitions/${id}`, { ...body, expectedUpdatedAt: d(await get(tk[who], id))?.updatedAt });
      const now = d(await get(tk.admin, id)) ?? {};
      const kept = (k) => (dates.includes(k) ? L.ymd(now[k]) === body[k] : typeof body[k] === 'number' ? Number(now[k]) === body[k] : now[k] === body[k]);
      const lost = Object.keys(body).filter((k) => !kept(k));
      ok(`${name} sửa ${Object.keys(body).length} ô, đọc lại đúng`, put.status === 200 && lost.length === 0, `${brief(put)}${lost.length ? ` ô sai: ${lost.join(',')}` : ''}`);
    }
  });

  await criterion('AC-R02', async (ok) => {
    const mine = Object.values(P);
    const list = await seen(tk.admin);
    ok('ADMIN thấy mọi đơn của lượt chạy', mine.every((id) => list.includes(id)), `${mine.filter((id) => list.includes(id)).length}/${mine.length}`);
    for (const k of ['t7', 'd4', 'nounit']) {
      const r = await call(tk.admin, 'PUT', `/petitions/${P[k]}`, { notes: `ADMIN ${RUN}` });
      ok(`ADMIN sửa đơn ${k}`, r.status === 200 && d(await get(tk.admin, P[k]))?.notes === `ADMIN ${RUN}`, r.status);
    }
  });

  await criterion('AC-R03', async (ok) => {
    for (const [kind, c, field] of [['incidents', 'i', 'description'], ['cases', 'c', 'name']]) {
      const own = `dvb-${RUN}-${c}-d4`;
      const other = `dvb-${RUN}-${c}-t7`;
      const list = await seen(tk.d4, kind);
      ok(`${kind}: Đội 4 thấy hồ sơ mình, không thấy của Tổ 7`, list.includes(own) && !list.includes(other), list.map((x) => x.slice(-4)));
      const before = d(await call(tk.d4, 'GET', `/${kind}/${own}`));
      const put = await call(tk.d4, 'PUT', `/${kind}/${own}`, { [field]: `Đã sửa ${RUN}`, expectedUpdatedAt: before?.updatedAt });
      ok(`${kind}: sửa hồ sơ của mình`, put.status === 200 && d(await call(tk.d4, 'GET', `/${kind}/${own}`))?.[field] === `Đã sửa ${RUN}`, brief(put));
      const no = await call(tk.d4, 'PUT', `/${kind}/${other}`, { [field]: `Lạ ${RUN}` });
      ok(`${kind}: không sửa được của Tổ 7`, [403, 404].includes(no.status), no.status);
    }
  });

  await criterion('AC-R04', async (ok) => {
    const mark = 'tk=ghiChuKhac~R04BASE';
    const q = async (more) => {
      const r = await call(tk.admin, 'GET', `/petitions?${WIDE}&${mark}&${more}`);
      return r.status === 200 ? L.rowsOf(r.body).map((x) => x.id) : [brief(r)];
    };
    const tag = (k, v) => `tk=${k}~${encodeURIComponent(v)}`;
    const wrong = [];
    const jobs = [];
    const expect = (name, query, rows) => jobs.push(q(query).then((got) => { if (!same(got.sort(), rows.map((r) => r.id).sort())) wrong.push(`${name}=${got.join('/')}`); }));
    for (const [k, col] of Object.entries(TEXT)) expect(k, tag(k, R04[2][col]), [R04[2]]);
    for (const [k, col] of Object.entries(DATE)) {
      const day = R04[3][col];
      expect(k, tag(k, day.toISOString().slice(0, 10).split('-').reverse().join('/')), R04.filter((r) => +r[col] === +day));
    }
    expect('stt', tag('stt', '1999-101'), [R04[2]]);
    expect('trangThai', tag('trangThai', 'DANG_XU_LY'), R04.filter((r) => r.status === 'DANG_XU_LY'));
    expect('huongXuLy', tag('huongXuLy', 'CHUYEN_DON'), R04.filter((r) => r.huongXuLy === 'CHUYEN_DON'));
    expect('soLuongBiHai', tag('soLuongBiHai', '43'), [R04[2]]);
    expect('soTienBiThietHai', tag('soTienBiThietHai', '1000003'), [R04[2]]);
    // Long free text (nhanThay, deXuat…) is left out of this one on purpose (don-thu.khai.ts:163).
    expect('tất cả các cột', tag('*', R04[2].ketQuaXuLyKhac), [R04[2]]);
    expect('status=', 'status=DANG_XU_LY', R04.filter((r) => r.status === 'DANG_XU_LY'));
    expect('enteredById=', `enteredById=${U.d4}`, R04.filter((r) => r.enteredById === U.d4));
    await Promise.all(jobs);
    ok(`${jobs.length} phép tìm/lọc đúng dòng`, wrong.length === 0, wrong.length ? wrong.join('; ') : undefined);

    const num = (r) => Number(r.stt.split('-')[1]);
    const val = { stt: num, status: (r) => ORDER.indexOf(r.status), senderName: (r) => r.senderName };
    for (const c of ['createdAt', 'updatedAt', 'receivedDate', 'ngayDeXuat', 'deadline']) val[c] = (r) => (r[c] ? +r[c] : null);
    const badSort = [];
    for (const [k, f] of Object.entries(val)) {
      for (const dir of ['asc', 'desc']) {
        const s = dir === 'asc' ? 1 : -1;
        const cmp = (a, b) => (f(a) === null ? 1 : f(b) === null ? -1 : f(a) < f(b) ? -s : f(a) > f(b) ? s : s * (num(a) - num(b)));
        const got = await q(`sortBy=${k}&sortOrder=${dir}`);
        if (!same(got, [...R04].sort(cmp).map((r) => r.id))) badSort.push(`${k} ${dir}: ${got.join('/')}`);
      }
    }
    ok('8 cột sắp × 2 chiều đúng thứ tự', badSort.length === 0, badSort.length ? badSort.join('; ') : undefined);

    const rows = L.rowsOf((await call(tk.admin, 'GET', `/petitions?${WIDE}&${mark}&sortBy=stt&sortOrder=asc`)).body);
    const x = await bytes(tk.admin, 'GET', `/petitions/export/danh-sach?fromDate=1990-01-01&toDate=2100-12-31&${mark}&sortBy=stt&sortOrder=asc`);
    const cells = [];
    if (x.status === 200) {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(x.buf);
      wb.worksheets[0].eachRow((r) => cells.push(Array.from(r.values).slice(1).map((v) => (v === null || v === undefined ? '' : String(v)))));
    }
    const head = cells.findIndex((r) => r.includes('Kết quả xử lý, giải quyết khác'));
    const table = head < 0 ? [] : cells.slice(head + 1, head + 1 + R04.length);
    const column = (title) => table.map((r) => r[cells[head].indexOf(title)]);
    const byStt = [...R04].sort((a, b) => num(a) - num(b));
    ok('Excel: đủ 6 dòng, đúng thứ tự, đơn vị và kết quả trùng dữ liệu', x.status === 200 && head >= 0 && same(column('Kết quả xử lý, giải quyết khác'), byStt.map((r) => r.ketQuaXuLyKhac)) && same(column('Đơn vị giải quyết'), byStt.map((r) => r.donViGiaiQuyet)), `${x.status}, ${cells[head]?.length ?? 0} cột`);
    ok('màn hình + Excel so với ảnh chụp', ...snapshot('r04-snapshot.json', { list: rows, excel: Object.fromEntries((cells[head] ?? []).map((t) => [t, column(t)])) }));
  });

  await criterion('AC-R05', async (ok) => {
    const id = `dvb-${RUN}-i-d4`;
    const read = async () => d(await call(tk.d4, 'GET', `/incidents/${id}`));
    const save = (t, ketQuaXuLy, expectedUpdatedAt) => call(t, 'PATCH', `/incidents/${id}/result`, { ketQuaXuLy, expectedUpdatedAt });
    const first = (await read())?.updatedAt;
    const a = await save(tk.d4, 'Lần 1', first);
    const b = await save(tk.d4, 'Lần 2', d(a)?.updatedAt);
    ok('hai lần lưu: chỉ còn chữ lần 2 (ghi đè)', a.status === 200 && b.status === 200 && (await read())?.ketQuaXuLy === 'Lần 2', [a.status, b.status]);
    const stale = await save(tk.d4, 'cũ', first);
    ok('bản cũ → 409, không đè', stale.status === 409 && (await read())?.ketQuaXuLy === 'Lần 2', stale.status);
    const clear = await save(tk.d4, '', d(b)?.updatedAt);
    ok('xoá trắng được', clear.status === 200 && (await read())?.ketQuaXuLy === null, clear.status);
    const no = await save(tk.t7, 'x', d(clear)?.updatedAt);
    ok('Tổ 7 → 403', no.status === 403, no.status);
  });

  await criterion('AC-R06', async (ok) => {
    const inv = await call(tk.ward, 'POST', '/ward-investigators', { teamId: T.ward, fullName: `Lê Văn Cường ${RUN}`, rank: 'Thượng úy', position: 'Phó Trưởng Công an phường', grade: 'Điều tra viên sơ cấp' });
    const made = await call(tk.ward, 'POST', '/ward-assignments', {
      caseType: 'CASE', kind: 'NEW', crimeId: CRIME, summary: `Đánh bạc ${RUN}`, content: 'Phát hiện nhóm đánh bạc.', discoveredOn: '2026-11-10', place: 'Hẻm 12',
      subjectsUnknown: true, subjects: [], proposedInvestigatorId: d(inv)?.id, entryOfficerName: 'Phạm Thị Hoa', entryOfficerPhone: '0901234567',
    });
    WARD.id = d(made)?.id;
    ok('lưu nháp', made.status === 201 && d(made)?.status === 'DRAFT', brief(made));
    const sub = await call(tk.ward, 'POST', `/ward-assignments/${WARD.id}/submit`, { expectedUpdatedAt: d(made)?.updatedAt });
    ok('trình', sub.status === 200 && d(sub)?.status === 'SUBMITTED', brief(sub));
    const yes = await call(tk.review, 'POST', `/ward-assignments/${WARD.id}/approve`, { expectedUpdatedAt: d(sub)?.updatedAt, assignedInvestigatorId: d(inv)?.id, requirements: ['Báo kết quả trước hạn'] });
    ok('duyệt', yes.status === 200 && d(yes)?.status === 'APPROVED', brief(yes));
    const full = d(await call(tk.review, 'GET', `/ward-assignments/${WARD.id}`));
    const decision = (full?.rounds ?? []).flatMap((r) => r.decisions ?? []).find((x) => x.kind === 'APPROVE');
    const slip = await call(tk.review, 'POST', `/ward-assignments/${WARD.id}/decisions/${decision?.id}/slip`, {});
    const file = await bytes(tk.ward, 'GET', `/ward-assignments/${WARD.id}/decisions/${decision?.id}/slip`);
    const text = file.status === 200 ? docxText(file.buf) : '';
    ok('phát hành và tải phiếu có nội dung', slip.status === 200 && text.includes('Báo kết quả trước hạn') && text.includes(RUN), [brief(slip), file.status, text.length]);
    // The number and the day of issue change with the run, nothing else.
    if (text) ok('nội dung phiếu so với ảnh chụp', ...snapshot('r06-slip.txt', text.replaceAll(RUN, '<RUN>').replace(/\d+/g, '<n>')));
  });

  await criterion('AC-R07', async (ok) => {
    const code = 'UAT_DVB_KET_QUA';
    const unitPrinted = `Đơn vị: Tổ công tác Số 7 ${RUN}`;
    const templates = async () => L.rowsOf((await call(tk.to2, 'GET', '/petitions/export-templates')).body);
    let list = await templates();
    if (!list.some((t) => t.code === code)) {
      // No built-in petition template prints the result: an administrator's template with that field.
      const file = await D.Packer.toBuffer(new D.Document({ sections: [{ children: [new D.Paragraph('Đơn vị: {don_vi_giai_quyet}'), new D.Paragraph('Kết quả: {ket_qua_xu_ly_giai_quyet_khac}')] }] }));
      const up = await upload(tk.admin, '/document-templates', { code, name: 'UAT kết quả', entityType: 'DON_THU', category: 'Khác' }, 'uat.docx', DOCX, file);
      const on = await call(tk.admin, 'PATCH', `/document-templates/${d(up)?.id}/trang-thai`, { status: 'active' });
      if (on.status !== 200) ok('bật mẫu thử', false, [brief(up), brief(on)]);
      list = await templates();
    }
    const of = (c) => list.find((t) => t.code === c)?.id;
    const ready = await call(tk.to2, 'GET', `/petitions/${P.print}/export-readiness`);
    ok('export-readiness trả lời', ready.status === 200, ready.status);
    const print = async (id) => {
      const r = await bytes(tk.to2, 'POST', `/petitions/${P.print}/export-documents`, { templateIds: [id], mode: 'merged' });
      return r.status < 300 ? docxText(r.buf) : `${r.status} ${r.buf.toString().slice(0, 200)}`;
    };
    const built = await print(of('PHIEU_CHUYEN_DON'));
    ok('Phiếu chuyển đơn in chữ Đơn vị xử lý', built.includes(`Tổ công tác Số 7 ${RUN}`), built.length > 300 ? undefined : built);
    const one = await print(of(code));
    const put = await call(tk.to2, 'PUT', `/petitions/${P.print}`, { ketQuaXuLyKhac: `KQ-MOI-${RUN}` });
    const two = await print(of(code));
    ok('mẫu có trường kết quả: in kết quả cũ rồi kết quả mới nhất', put.status === 200 && two.includes(unitPrinted) && one.includes(`KQ-CU-${RUN}`) && two.includes(`KQ-MOI-${RUN}`) && !two.includes(`KQ-CU-${RUN}`), [one.slice(0, 120), brief(put), two.slice(0, 120)]);
  });

  await criterion('AC-R08', async (ok) => {
    const before = (await seen(tk.to2)).includes(P.d4);
    const made = await call(tk.admin, 'POST', '/admin/data-grants', { granteeId: U.to2, teamId: T.d4, accessLevel: 'READ' });
    const id = d(made)?.id;
    ok('tạo dòng quyền', made.status === 201 && id, brief(made));
    ok('danh sách có dòng đó', L.rowsOf((await call(tk.admin, 'GET', '/admin/data-grants')).body).some((g) => g.id === id));
    const waitFor = async (want) => {
      const t0 = Date.now();
      while (Date.now() - t0 < 6000) {
        if ((await seen(tk.to2)).includes(P.d4) === want) return Date.now() - t0;
        await L.sleep(200);
      }
      return null;
    };
    const on = await waitFor(true);
    ok('người nhận thấy đơn Đội 4 (trước đó không)', !before && on !== null, `${on} ms`);
    const put = await call(tk.to2, 'PUT', `/petitions/${P.d4}`, { notes: 'x' });
    ok('mức Xem không sửa được', put.status === 403, put.status);
    const gone = await call(tk.admin, 'DELETE', `/admin/data-grants/${id}`);
    const off = await waitFor(false);
    ok('gỡ: hết thấy', gone.status === 200 && off !== null, `${gone.status}, ${off} ms`);
  });

  await criterion('AC-R09', async (ok) => {
    const r = await get(tk.t7, P.step);
    ok('Tổ 7 (nêu ở bước) mở đơn của Đội 4, quyenGhi=false', r.status === 200 && d(r)?.quyenGhi === false, [r.status, d(r)?.quyenGhi]);
    const put = await call(tk.t7, 'PUT', `/petitions/${P.step}`, { notes: 'x' });
    ok('sửa → 403', put.status === 403, put.status);
    const other = await get(tk.t8, P.step);
    ok('Tổ 8 (không nêu) → 403', other.status === 403, other.status);
  });

  await criterion('AC-R10', async (ok) => {
    for (const type of ['', 'KET_QUA_DON_VI_XU_LY']) {
      const up = await upload(tk.to2, '/documents', { title: `Tệp ${RUN}`, petitionId: P.files, ...(type && { documentType: type }) }, 'Biên bản.pdf', 'application/pdf', PDF);
      const id = d(up)?.id;
      ok(`tải lên ${type || '(không loại)'}`, up.status === 201 && id, brief(up));
      const has = async () => L.rowsOf((await call(tk.to2, 'GET', `/documents?petitionId=${P.files}`)).body).some((x) => x.id === id);
      const down = await bytes(tk.to2, 'GET', `/documents/${id}/download`);
      ok('xem trong danh sách, tải về đúng nội dung', (await has()) && down.status === 200 && down.buf.equals(PDF), down.status);
      const other = await call(tk.t8, 'DELETE', `/documents/${id}`);
      const del = await call(tk.to2, 'DELETE', `/documents/${id}`);
      ok('Tổ 8 không xoá được; người sửa được đơn xoá được', other.status === 403 && del.status === 200 && !(await has()), [other.status, del.status]);
    }
  });
}

/** New behaviour: expected to FAIL before the work. */
async function probes(tk, pg) {
  await criterion('AC-01', async (ok) => {
    const made = await call(tk.to2, 'POST', '/petitions', { receivedDate: YESTERDAY, senderName: `Giao Tổ 7 ${RUN}`, crimeChinhId: CRIME, assignedTeamId: T.to2, huongXuLy: 'GIAO_DON', donViGiaiQuyet: 'Tổ công tác Số 7' });
    if (made.status !== 201) throw new Error(`set-up: ${brief(made)}`);
    const { id } = d(made);
    const inList = (await seen(tk.t7)).includes(id);
    ok('Tổ 7 thấy đơn trong danh sách', inList, inList ? 'có' : 'không có');
    const r = await get(tk.t7, id);
    ok('Tổ 7 mở chi tiết', r.status === 200, brief(r));
  });
  await criterion('AC-05', async (ok) => {
    for (const [k, name] of [['dispatch', 'người điều phối (Đội 4)'], ['d1', 'cán bộ Đội 1']]) {
      const inList = (await seen(tk[k])).includes(P.nounit);
      const r = await get(tk[k], P.nounit);
      ok(`${name} không thấy đơn không đơn vị`, !inList && r.status === 403, `danh sách ${inList ? 'có' : 'không có'}, chi tiết ${r.status}`);
    }
    const r = await get(tk.t8, P.nounit);
    ok('đơn vị khác (Tổ 8) không thấy', r.status === 403, r.status);
  });
  await criterion('AC-07', async (ok) => {
    const row = async (k) => (await pg.query('SELECT * FROM "petitions" WHERE "id" = $1', [P[`given-${k}`]])).rows[0];
    const links = async (id) => (await pg.query('SELECT count(*)::int AS n FROM "petition_assignments" WHERE "petitionId" = $1', [id])).rows[0].n;
    const acts = [
      ['put', 'sửa tên người gửi', (id) => call(tk.t7, 'PUT', `/petitions/${id}`, { senderName: `Tổ 7 sửa ${RUN}` })],
      ['delete', 'xoá', (id) => call(tk.t7, 'DELETE', `/petitions/${id}`)],
      ['convert', 'chuyển thành vụ việc', async (id) => call(tk.t7, 'POST', `/petitions/${id}/convert-incident`, { incidentName: `Từ đơn ${RUN}`, incidentType: 'Khác', expectedUpdatedAt: d(await get(tk.t7, id))?.updatedAt })],
      ['assign', 'phân công cán bộ', (id) => call(tk.t7, 'POST', `/petitions/${id}/assignments`, { userId: U.t7 })],
    ];
    for (const [k, name, act] of acts) {
      const id = P[`given-${k}`];
      const before = [await row(k), await links(id)];
      const r = await act(id);
      const kept = same(before, [await row(k), await links(id)]);
      ok(name, r.status === 403 && kept, `${brief(r)}, dữ liệu ${kept ? 'không đổi' : 'ĐÃ đổi'}`);
    }
  });
  await criterion('AC-12', async (ok) => {
    const url = `/petitions/${P['given-result']}/results`;
    const a = await call(tk.t7, 'POST', url, { content: `Đợt 1 ${RUN}` });
    const b = await call(tk.t7, 'POST', url, { content: `Đợt 2 ${RUN}` });
    ok('POST hai lần', a.status === 201 && b.status === 201, [brief(a), brief(b)]);
    const g = await call(tk.t7, 'GET', url);
    ok('GET 2 dòng, mới nhất trước', g.status === 200 && L.rowsOf(g.body).length === 2 && JSON.stringify(L.rowsOf(g.body)[0]).includes('Đợt 2'), brief(g));
  });
  await criterion('AC-24', async (ok) => {
    const row = L.rowsOf((await call(tk.admin, 'GET', `/petitions?${WIDE}&search=${RUN}`)).body)[0];
    ok('dòng danh sách mang ketQuaBaoCaoLuc', !!row && 'ketQuaBaoCaoLuc' in row, row ? `dòng có ${Object.keys(row).length} khoá` : 'không có dòng');
  });
  await criterion('AC-31', async (ok) => {
    const r = await call(tk.admin, 'GET', `/admin/users/${U.t7}/data-access`);
    ok('GET data-access', r.status === 200, brief(r));
  });
  const contacts = { wardChiefName: 'Trần Văn Trưởng', wardChiefPhone: '0903.123.456', wardOfficerName: 'Ngô Thị Dung', wardOfficerPhone: '028 3838 1234' };
  await criterion('AC-46', async (ok) => {
    const draft = { caseType: 'CASE', kind: 'NEW', summary: `Liên hệ ${RUN}`, content: 'x', subjectsUnknown: true, subjects: [], entryOfficerName: 'Phạm Thị Hoa' };
    const plain = await call(tk.ward, 'POST', '/ward-assignments', draft);
    ok('cùng nội dung, không liên hệ: lưu được', plain.status === 201, brief(plain));
    const r = await call(tk.ward, 'POST', '/ward-assignments', { ...draft, ...contacts });
    ok('lưu nháp kèm 4 ô liên hệ', r.status === 201 && d(r)?.wardChiefName === contacts.wardChiefName, brief(r));
  });
  await criterion('AC-48', async (ok) => {
    const now = d(await call(tk.ward, 'GET', `/ward-assignments/${WARD.id}`));
    ok('hồ sơ thử đang Đã duyệt', now?.status === 'APPROVED', now?.status);
    const r = await call(tk.ward, 'PATCH', `/ward-assignments/${WARD.id}/contacts`, { ...contacts, expectedUpdatedAt: now?.updatedAt });
    ok('PATCH contacts', r.status === 200, brief(r));
  });
}

(async () => {
  if (!(await S.free(PORT))) L.refuse(`port ${PORT} is in use (set UAT_API_PORT)`);
  const pg = await L.connect(db.url);
  let server = null;
  let code = 1;
  try {
    await seed(pg);
    const log = fs.openSync(path.join(__dirname, 'server.log'), 'w');
    const t0 = Date.now();
    server = S.start(db, PORT, ['ignore', log, log]);
    for (;;) {
      if (server.exitCode !== null) throw new Error('the backend stopped: see server.log');
      if (await fetch(`${BASE}/health`).then((r) => r.ok, () => false)) break;
      if (Date.now() - t0 > 180000) throw new Error('the backend did not answer in 3 minutes');
      await L.sleep(500);
    }
    const t1 = Date.now();
    const tk = {};
    for (const [k, id] of Object.entries(U)) {
      tk[k] = (await login(id, PASSWORD)).token;
      if (!tk[k]) throw new Error(`no login for ${k}`);
    }
    await enforce(tk);
    console.log(`run ${RUN}, ${db.name}, backend ready in ${Math.round((t1 - t0) / 1000)} s, mode ENFORCE`);
    await regression(tk);
    console.log('-- new behaviour: FAIL is expected before the work');
    await probes(tk, pg);
    const failed = results.filter((r) => !r.ok).map((r) => r.id);
    const back = failed.filter((id) => id.startsWith('AC-R'));
    console.log(`PASS ${results.length - failed.length} | FAIL ${failed.length} (regression: ${back.join(', ') || 'none'}) | checks took ${Math.round((Date.now() - t1) / 1000)} s`);
    code = back.length ? 1 : 0;
  } catch (err) {
    console.error(`STOPPED: ${String(err?.stack ?? err).split('\n').slice(0, 4).join('\n')}`);
  } finally {
    S.stop(server);
    // The accounts do not outlive the run, nor do the files it put in backend/uploads.
    await pg.query(`UPDATE "users" SET "isActive" = false WHERE "id" LIKE 'dvb-u-%'`).catch(() => {});
    const files = await pg.query(`SELECT "filePath" FROM "documents" WHERE "createdAt" >= $1 AND "uploadedById" LIKE 'dvb-u-%'`, [STARTED]).catch((e) => ({ rows: [], error: e.message }));
    if (files.error) console.error(`uploaded files not listed: ${files.error}`);
    const root = path.join(L.BACKEND, 'uploads') + path.sep;
    for (const { filePath } of files.rows) {
      const f = path.resolve(L.BACKEND, filePath ?? '');
      if (f.startsWith(root)) fs.rmSync(f, { force: true });
    }
    await pg.end();
  }
  process.exit(code);
})();
