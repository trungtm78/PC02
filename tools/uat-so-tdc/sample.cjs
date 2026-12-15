/**
 * The named records of uat/approved/_bo-du-lieu-mau.md, written by SQL so that they do not depend on the code under
 * test. Every value that a scenario reads back (limitation date D above all) is the value the sample file states,
 * never one computed by the product.
 *
 * `loadSample(pg)` puts the set back as it was: the scenarios' note says "reload the sample data before each scenario".
 * Records are found by their label: incidents by `code`, cases by `caseCode`, register entries by `requestKey`
 * ("uat:<label>").
 *
 * NOT built: the bulk of SPEC 7.3 (420 + 180 + 60 entries), which no milestone-1 scenario in scope needs.
 */
const { randomUUID } = require('node:crypto');
const { TEAMS, PEOPLE, userId } = require('./lib.cjs');

const team = (key) => (key ? TEAMS[key].id : null);
const user = (label) => (label ? userId(label) : null);
const at = (day) => (day ? `${day} 00:00:00` : null);

async function insert(pg, table, row) {
  const keys = Object.keys(row);
  await pg.query(
    `INSERT INTO "${table}" (${keys.map((k) => `"${k}"`).join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')})`,
    keys.map((k) => row[k]),
  );
}

/** Teams and memberships as the sample file has them (a team merge or a template test may have moved them). */
async function resetPeople(pg) {
  for (const t of Object.values(TEAMS)) {
    await pg.query(
      `UPDATE "teams" SET "name" = $2, "parentId" = $3, "level" = $4, "isActive" = true, "status" = 'ACTIVE' WHERE "id" = $1`,
      [t.id, t.name, t.parent, t.parent ? 1 : 0],
    );
  }
  for (const [label, [, , , teams]] of Object.entries(PEOPLE)) {
    await pg.query(`DELETE FROM "user_teams" WHERE "userId" = $1`, [userId(label)]);
    for (const [key, isLeader] of teams) await insert(pg, 'user_teams', { userId: userId(label), teamId: team(key), isLeader });
    await pg.query(`UPDATE "users" SET "isActive" = true, "failedLoginAttempts" = 0, "lockedUntil" = NULL WHERE "id" = $1`, [userId(label)]);
  }
}

// ── records ────────────────────────────────────────────────────────────────────────────────────────────────────
async function incident(pg, code, o = {}) {
  const id = `uat-inc-${code}`;
  const officer = o.officer === undefined ? 'cb1' : o.officer;
  await insert(pg, 'incidents', {
    id,
    code,
    name: o.name ?? `Vụ việc mẫu ${code}`,
    description: o.description ?? `Nội dung vụ việc mẫu ${code}`,
    status: o.status ?? 'DANG_XAC_MINH',
    assignedTeamId: team(o.team === undefined ? 't1' : o.team),
    investigatorId: user(officer),
    createdById: user(officer ?? 'tt1'),
    crimeChinhId: o.crimeId ?? null,
    capDoToiPham: o.severity ?? null,
    ngayXayRa: at(o.occurredOn),
    ngayTiepNhanNguonTin: at(o.receivedOn ?? '2026-02-02'),
    // The column the incident list orders and filters its period by.
    ngayDeXuat: at(o.receivedOn ?? '2026-02-02'),
    soLanTamDinhChiVV: o.times ?? (o.status === 'TAM_DINH_CHI' ? 1 : 0),
    ...(o.decisionNumber && {
      soQuyetDinhTamDinhChiVV: o.decisionNumber,
      ngayTamDinhChiVV: at(o.decisionDate),
      lyDoTamDinhChiVuViec: '{CHUA_CO_KET_QUA_GIAM_DINH}',
      canCuTamDinhChi: 'điểm a khoản 1 Điều 148 BLTTHS: chưa có kết quả giám định',
      ngayHetThoiHieuVV: at(o.limitationEndsOn),
    }),
    ...(o.restoreNumber && { soQuyetDinhPhucHoiVV: o.restoreNumber, ngayPhucHoiVV: at(o.restoreDate), ketQuaPhucHoiVuViec: 'DANG_XAC_MINH' }),
    updatedAt: new Date().toISOString(),
  });
  if (o.history) {
    await insert(pg, 'incident_status_history', {
      id: randomUUID(), incidentId: id, fromStatus: o.history, toStatus: 'TAM_DINH_CHI', changedById: user('cb1'),
      createdAt: at(o.decisionDate ?? '2026-03-03'),
    });
  }
  return id;
}

async function legalCase(pg, code, o = {}) {
  const id = `uat-case-${code}`;
  await insert(pg, 'cases', {
    id,
    caseCode: code,
    name: o.name ?? `Vụ án mẫu ${code}`,
    status: o.status ?? 'TAM_DINH_CHI',
    investigationPhase: o.phase ?? 'INITIAL',
    caseProvenance: 'DIRECT_DISCOVERY',
    assignedTeamId: team('t1'),
    investigatorId: user('cb1'),
    createdById: user('cb1'),
    capDoToiPham: o.severity ?? null,
    ngayXayRa: at(o.occurredOn),
    receiveDate: at('2026-02-02'),
    soQuyetDinhKhoiTo: `KT-${code}`,
    ngayKhoiTo: at('2026-02-10'),
    sensitivity: o.restricted ? 'RESTRICTED' : 'NORMAL',
    soLanTamDinhChi: o.status && o.status !== 'TAM_DINH_CHI' ? 0 : 1,
    updatedAt: new Date().toISOString(),
  });
  for (const [i, fullName] of (o.subjects ?? []).entries()) {
    await insert(pg, 'subjects', { id: `${id}-s${i + 1}`, caseId: id, fullName, updatedAt: new Date().toISOString() });
  }
  return id;
}

// ── register entries ───────────────────────────────────────────────────────────────────────────────────────────
const counters = new Map();

/** One register entry. `o.incident` / `o.case` are record ids; `o.D` is the limitation date of the sample file. */
async function entry(pg, label, o = {}) {
  const register = o.register ?? 'SUSPENSION';
  const decisionDate = o.decisionDate === undefined ? '2026-03-03' : o.decisionDate;
  const year = Number((decisionDate ?? '2026').slice(0, 4));
  const key = `${register}:${year}`;
  const number = (counters.get(key) ?? 0) + 1;
  counters.set(key, number);
  const code = `${register === 'SUSPENSION' ? 'TDC' : 'DC'}-${year}-${String(number).padStart(5, '0')}`;
  const id = `uat-e-${label}`;
  const linked = !!(o.incident || o.case);
  const officer = o.officer === undefined ? 'cb1' : o.officer;
  const decisionNumber = o.decisionNumber === undefined ? `QĐ-${label}` : o.decisionNumber;
  const status = o.status ?? 'ACTIVE';
  await insert(pg, 'stay_entries', {
    id,
    code,
    register,
    recordKind: o.kind ?? (o.case ? 'CASE' : 'INCIDENT'),
    incidentId: o.incident ?? null,
    caseId: o.case ?? null,
    source: o.source ?? (o.case ? 'FROM_CASE' : linked ? 'FROM_INCIDENT' : 'MANUAL'),
    status,
    sequenceNo: 1,
    previousStatus: o.previous ?? null,
    content: o.content === undefined ? `Nội dung bản ghi mẫu ${label}` : o.content,
    crimeId: o.crimeId ?? null,
    receivedOn: o.receivedOn === undefined ? '2026-02-02' : o.receivedOn,
    occurredOn: o.occurredOn ?? null,
    severity: o.severity ?? null,
    decisionNumber,
    decisionDate,
    reasonCodes: o.case ? '{CHUA_XAC_DINH_BI_CAN}' : '{CHUA_CO_KET_QUA_GIAM_DINH}',
    legalBasisClause: 'điểm a khoản 1 Điều 148 BLTTHS',
    legalBasisContent: 'chưa có kết quả giám định',
    limitationEndsOn: o.D ?? null,
    limitationMode: o.mode ?? 'BY_OCCURRENCE',
    assignedTeamId: team(o.team === undefined ? 't1' : o.team),
    custodyOfficerId: user(officer),
    custodyOfficerName: o.officerName ?? null,
    officerUnassigned: !officer,
    missingInfo: false,
    missingDecision: !decisionNumber,
    divergesFromRecord: !!o.diverges,
    everLinked: linked,
    note: o.note ?? null,
    restoreDecisionNumber: o.restore?.[0] ?? null,
    restoreDecisionDate: o.restore?.[1] ?? null,
    restoreBasis: o.restore ? 'căn cứ phục hồi của dữ liệu mẫu' : null,
    endedAt: status === 'ACTIVE' ? null : at(o.restore?.[1] ?? '2026-06-01'),
    archivedAt: o.archived ? at('2026-06-02') : null,
    archivedById: o.archived ? user('qt') : null,
    previousEntryId: o.previousEntry ?? null,
    mergedIntoId: o.mergedInto ?? null,
    requestKey: `uat:${label}`,
    createdById: user('cb1'),
    updatedAt: new Date().toISOString(),
  });
  for (const [i, [fullName, birthYear, subjectId]] of (o.accused ?? []).entries()) {
    await insert(pg, 'stay_entry_accused', { id: `${id}-a${i + 1}`, entryId: id, fullName, birthYear, subjectId: subjectId ?? null, position: i + 1, updatedAt: new Date().toISOString() });
  }
  for (const [i, reviewedOn] of (o.reviews ?? []).entries()) {
    await insert(pg, 'stay_entry_reviews', { id: `${id}-r${i + 1}`, entryId: id, reviewedOn, period: 'MONTH', content: 'Đã rà soát', createdById: user('cb1') });
  }
  return id;
}

/** A suspended incident of its own plus its register entry in force, as "có" in the sample file's record column. */
async function linked(pg, label, o = {}, record = {}) {
  const code = record.code ?? `VV-${label}`;
  const restored = o.status === 'RESTORED';
  const incidentId = await incident(pg, code, {
    status: restored ? 'DANG_XAC_MINH' : 'TAM_DINH_CHI',
    team: o.team,
    officer: o.officer,
    severity: o.severity,
    occurredOn: o.occurredOn,
    receivedOn: o.receivedOn,
    decisionNumber: o.decisionNumber ?? `QĐ-${label}`,
    decisionDate: o.decisionDate ?? '2026-03-03',
    limitationEndsOn: o.D,
    ...(o.restore && { restoreNumber: o.restore[0], restoreDate: o.restore[1] }),
    ...record,
  });
  return entry(pg, label, { previous: 'DANG_XAC_MINH', ...o, incident: incidentId });
}

async function setCounters(pg) {
  for (const [key, last] of counters) {
    const [register, year] = key.split(':');
    await insert(pg, 'stay_code_counters', { id: randomUUID(), register, year: Number(year), lastNumber: last, updatedAt: new Date().toISOString() });
  }
}

/** Empties the record and register tables of a scratch database and writes the named sample set again. */
async function loadSample(pg) {
  await resetPeople(pg);
  // The cascade reaches "documents" and through it the seeded deadline rule versions: keep them across the truncate.
  await pg.query(`CREATE TEMP TABLE uat_keep_rules AS SELECT * FROM "deadline_rule_versions"`);
  await pg.query(`TRUNCATE "stay_entries", "stay_code_counters", "stay_import_batches", "incidents", "cases" CASCADE`);
  await pg.query(`INSERT INTO "deadline_rule_versions" SELECT * FROM uat_keep_rules`);
  await pg.query(`DROP TABLE uat_keep_rules`);
  // The seed dates its versions "now" of the machine, which is after the standard date of the sample set.
  await pg.query(`UPDATE "deadline_rule_versions" SET "effectiveFrom" = '2026-01-01' WHERE "effectiveFrom" > '2026-01-01'`);
  const rules = (await pg.query(`SELECT count(*)::int AS n FROM "deadline_rule_versions" WHERE "status"::text = 'active'`)).rows[0].n;
  if (!rules) throw new Error('No active deadline rule version: rebuild the database with seed.cjs --recreate');
  await pg.query(`UPDATE "feature_flags" SET "enabled" = true WHERE "key" = 'stay-register'`);
  counters.clear();
  const crime = async (n) => (await pg.query(`SELECT "id" FROM "crimes" WHERE "articleNo" = $1 LIMIT 1`, [n])).rows[0]?.id;
  const theft = await crime(173);
  if (!theft) throw new Error('No article 173 in the crime catalogue: run the repository seeds first');

  // Source records without a register entry.
  await incident(pg, 'VV-XM-1', { crimeId: theft, receivedOn: '2026-02-02' });
  await incident(pg, 'VV-PC-1', { status: 'DA_PHAN_CONG' });
  await incident(pg, 'VV-QH-1', { status: 'QUA_HAN' });
  await incident(pg, 'VV-QH-2', { status: 'QUA_HAN', officer: null });
  await incident(pg, 'VV-GQ-1', { status: 'DA_GIAI_QUYET' });
  await incident(pg, 'VV-TDC-CU', { status: 'TAM_DINH_CHI', history: 'DANG_XAC_MINH', decisionNumber: '31/QĐ-TĐC-CU', decisionDate: '2026-03-03' });
  await incident(pg, 'VV-TDC-CU-2', { status: 'TAM_DINH_CHI', decisionNumber: '32/QĐ-TĐC-CU', decisionDate: '2026-03-03' });
  await incident(pg, 'VV-T10-1', { team: 't10', officer: 'kq' });
  const threeTimes = await incident(pg, 'VV-3-LAN', { times: 3 });
  await legalCase(pg, 'VA-DT-1', { status: 'DANG_DIEU_TRA', subjects: ['Lê Văn An', 'Trần Văn Bảo'] });
  await legalCase(pg, 'VA-DT-2', { status: 'DANG_DIEU_TRA' });
  await legalCase(pg, 'VA-TDC-CU');

  const nt = 'NGHIEM_TRONG';
  const int = 'IT_NGHIEM_TRONG';
  const va = {
    het: await legalCase(pg, 'VA-HET', { severity: int, occurredOn: '2021-06-01' }),
    hc: await legalCase(pg, 'VA-HC', { severity: int, occurredOn: '2022-03-12', restricted: true }),
    hc2: await legalCase(pg, 'VA-HC-2', { restricted: true }),
    two: await legalCase(pg, 'VA-2BC', { severity: nt, occurredOn: '2020-05-05', subjects: ['Phạm Văn Cảnh', 'Đỗ Văn Dũng'] }),
    zero: await legalCase(pg, 'VA-0BC', { severity: nt }),
    dc1: await legalCase(pg, 'VA-DC-1', { status: 'DINH_CHI', severity: nt, occurredOn: '2020-05-05' }),
    dcHet: await legalCase(pg, 'VA-DC-HET', { status: 'DINH_CHI' }),
    moved: await legalCase(pg, 'VA-CDC', { status: 'DINH_CHI' }),
  };
  // tt1 may read VA-HC by an explicit grant; cb1 has none; nobody of T1 reads VA-HC-2.
  await insert(pg, 'case_governance_grants', {
    id: 'uat-grant-hc', caseId: va.hc, granteeId: userId('tt1'), capabilities: JSON.stringify(['read_sensitive']),
    startsAt: at('2026-01-01'), createdById: userId('qt'),
  });

  // Named entries, in the order of the sample file.
  await linked(pg, 'R-DO-1', { severity: nt, occurredOn: '2017-02-14', D: '2027-02-14' }, { code: 'VV-DO-1', history: 'DANG_XAC_MINH' });
  await linked(pg, 'R-DO-2', { severity: int, occurredOn: '2022-01-20', D: '2027-01-20', previous: 'DA_PHAN_CONG' }, { code: 'VV-DO-2', history: 'DA_PHAN_CONG' });
  await linked(pg, 'R-VANG', { severity: int, occurredOn: '2022-04-20', D: '2027-04-20' });
  await linked(pg, 'R-XANH', { severity: int, occurredOn: '2022-08-15', D: '2027-08-15' });
  await linked(pg, 'R-KHONG-MAU', { severity: nt, occurredOn: '2018-03-08', receivedOn: '2018-03-10', D: '2028-03-08' });
  await linked(pg, 'R-HET-1', { severity: int, occurredOn: '2021-11-29', receivedOn: '2021-12-01', D: '2026-11-29' }, { code: 'VV-HET-1' });
  await entry(pg, 'R-HET-VA', { case: va.het, severity: int, occurredOn: '2021-06-01', D: '2026-06-01', accused: [['Ngô Văn Hết', 1990]] });
  await entry(pg, 'R-1999', { source: 'EXCEL', officer: null, officerName: 'Trần Văn Cũ', severity: int, occurredOn: '1999-03-01', receivedOn: '1999-03-05', D: '2004-03-01', decisionNumber: '1949A/QĐ-ĐTTH', decisionDate: '1999-07-26' });
  await entry(pg, 'R-TAM', { severity: nt, receivedOn: '2019-05-20', decisionDate: '2019-07-01', D: '2029-05-20', mode: 'PROVISIONAL' });
  await linked(pg, 'R-KAD', { severity: nt, occurredOn: '2020-01-01', mode: 'NOT_APPLICABLE' });
  await linked(pg, 'R-CDL', {}, { code: 'VV-CDL' });
  await entry(pg, 'R-TAY-1', { severity: nt, occurredOn: '2020-10-10', receivedOn: '2020-10-12', D: '2030-10-10', decisionNumber: '22/QĐ', decisionDate: '2026-03-03', crimeId: theft, reviews: ['2026-04-03', '2026-05-04'] });
  await entry(pg, 'R-XL-VA', { source: 'EXCEL', kind: 'CASE', severity: 'RAT_NGHIEM_TRONG', occurredOn: '2015-06-15', receivedOn: '2015-06-20', D: '2030-06-15', accused: [['Vũ Văn Một', 1980], ['Vũ Văn Hai', 1981], ['Vũ Văn Ba', 1982]], reviews: ['2026-05-04'] });
  await entry(pg, 'R-VA-2BC', { case: va.two, severity: nt, occurredOn: '2020-05-05', D: '2030-05-05', previous: 'DANG_DIEU_TRA', accused: [['Phạm Văn Cảnh', 1985, `${va.two}-s1`], ['Đỗ Văn Dũng', 1992, `${va.two}-s2`]] });
  await entry(pg, 'R-VA-0BC', { case: va.zero, severity: nt });
  await linked(pg, 'R-KHONG-RO', { source: 'LEGACY', previous: null }, { code: 'VV-KHONG-RO' });
  await linked(pg, 'R-PH-1', { status: 'RESTORED', restore: ['05/QĐ-PH-MAU', '2026-12-08'] });
  await linked(pg, 'R-PH-CU', { status: 'RESTORED', restore: ['04/QĐ-PH-MAU', '2026-11-01'] });
  await linked(pg, 'R-HTH', { status: 'EXPIRED', severity: int, occurredOn: '2020-01-01', D: '2025-01-01' });
  await entry(pg, 'R-CDC', { case: va.moved, status: 'MOVED_TO_DISCONTINUATION' });
  await linked(pg, 'R-GOP', { status: 'MERGED', mergedInto: 'uat-e-R-VANG' });
  await linked(pg, 'R-LT', { status: 'RESTORED', restore: ['03/QĐ-PH-MAU', '2026-05-01'], archived: true });
  for (let i = 1; i <= 12; i += 1) await linked(pg, `R-QH-${String(i).padStart(2, '0')}`, { decisionDate: '2026-04-01' });
  await linked(pg, 'R-T1N', { team: 't1n', officer: 'cbn' });
  for (let i = 2; i <= 5; i += 1) await linked(pg, `R-T1N-${i}`, { team: 't1n', officer: 'cbn' });
  await linked(pg, 'R-T2-1', { team: 't2', officer: 'cb2', decisionNumber: '88/QĐ-T2', decisionDate: '2026-05-05', content: 'Mất trộm tài sản tại kho hàng Bình Tân' });
  await entry(pg, 'R-HC', { case: va.hc, severity: int, occurredOn: '2022-03-12', D: '2027-03-12' });
  await entry(pg, 'R-HC-2', { case: va.hc2, decisionNumber: '70/QĐ-TĐC', decisionDate: '2026-04-04' });
  await linked(pg, 'R-LECH', { diverges: true }, { status: 'DA_GIAI_QUYET' });
  await linked(pg, 'R-KHONG-TO', { team: null, officer: null, source: 'LEGACY' });
  await entry(pg, 'R-DC-1', { register: 'DISCONTINUATION', case: va.dc1, severity: nt, occurredOn: '2020-05-05', D: '2030-05-05', accused: [['Hà Văn Đình', 1979]] });
  await entry(pg, 'R-DC-HET', { register: 'DISCONTINUATION', case: va.dcHet, D: '2026-06-01' });
  await entry(pg, 'R-DC-TU-TDC', { register: 'DISCONTINUATION', case: va.moved, previousEntry: 'uat-e-R-CDC' });
  await entry(pg, 'R-DAI', { kind: 'CASE', content: 'Đối tượng lợi dụng đêm khuya đột nhập kho. '.repeat(40).slice(0, 1500), accused: [['Nguyễn Hoàng Phương Uyên Thảo Nguyên Minh Châu Ngọc Bảo An Nhi', 1988]] });
  // The one register entry (restored) of VV-3-LAN: its suspension count column says 3.
  await entry(pg, 'R-3LAN', { incident: threeTimes, status: 'RESTORED', previous: 'DANG_XAC_MINH', restore: ['02/QĐ-PH-MAU', '2026-06-01'] });
  // ht is the custody officer of three entries of T1 (R-HT, SDC-08-09).
  for (let i = 1; i <= 3; i += 1) await linked(pg, `R-HT-${i}`, { officer: 'ht' });
  await setCounters(pg);
}

/** The entry of a label, as stored: { id, code, incidentId, caseId, ... }. */
async function entryOf(pg, label) {
  return (await pg.query(`SELECT * FROM "stay_entries" WHERE "requestKey" = $1`, [`uat:${label}`])).rows[0] ?? null;
}

module.exports = { loadSample, resetPeople, incident, legalCase, entry, linked, setCounters, entryOf, insert, counters };
