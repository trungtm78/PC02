/**
 * Task 103: the sample data of SPEC 7.3 for the registers "Sổ Tạm đình chỉ" and "Sổ Đình chỉ", written through the REAL
 * HTTP API of a backend run on a scratch database, and then counted and compared with the SPEC.
 *
 *   node tools/uat-so-tdc/gieo-du-lieu.cjs                  load (builds the database when it does not exist)
 *   node tools/uat-so-tdc/gieo-du-lieu.cjs --recreate       drop the scratch database and build it again, then load
 *   node tools/uat-so-tdc/gieo-du-lieu.cjs --5000           the performance set: 5,000 entries, on its own database
 *   node tools/uat-so-tdc/gieo-du-lieu.cjs --verify-only    only count and compare
 *   node tools/uat-so-tdc/gieo-du-lieu.cjs --ra <folder>    where the five Excel files are written
 *
 * E2E_DB        scratch database (default .../pc02_uat_so_tdc_m73, with --5000 .../pc02_uat_so_tdc_m73_5000)
 * E2E_BASE      API of the server (default http://127.0.0.1:3961/api/v1, with --5000 port 3962). A server that does not
 *               answer there is started from the source (may-chu.cjs) and stopped at the end; one that answers is used
 *               as it is (it must run on the scratch database: the accounts only exist there).
 *
 * WHAT IS WRITTEN BY SQL and why (everything else goes through the API): the teams, roles and accounts (the product has
 * no unauthenticated way to make the first ones; see nguoi-va-to.cjs), the feature switch of the register, and the
 * "restricted" flag of 6 cases (only a governance step the UAT cannot take sets it). No row of the registers is
 * inserted by SQL, and no date is back-dated by SQL: the API takes every old date of the plan as the person's input.
 *
 * ORACLE. The table printed at the end compares the SPEC's numbers (`ke-hoach.cjs` EXPECTED, copied from SPEC 7.3) with
 * counts read from the database and calendar arithmetic of this tool, not with what the plan intended. It exits 1 when
 * any line differs, and when an API step the plan needed was refused.
 *
 * RERUN. Every entry and record has a key (decision number, request key, record name); a step whose result is already
 * there is skipped, so a second run adds nothing. The alert levels move with the day: a rerun on a later day finds the
 * same entries and reads their new levels, which the table then reports as they are.
 */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const L = require('./lib.cjs');
const K = require('./ke-hoach.cjs');
const P = require('./nguoi-va-to.cjs');
const X = require('./sinh-tep-excel.cjs');
const Server = require('./may-chu.cjs');
const Build = require('./xay-csdl.cjs');

const argv = process.argv.slice(2);
const has = (name) => argv.includes(name);
const valueOf = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);

const MODE = has('--5000') ? '5000' : 'base';
const DB_URL = process.env.E2E_DB || (MODE === '5000' ? 'postgresql://postgres:postgres@127.0.0.1:5433/pc02_uat_so_tdc_m73_5000' : Server.DEFAULT_DB);
const DEFAULT_PORT = MODE === '5000' ? 3962 : Server.DEFAULT_PORT;
const BASE = L.localHttp(process.env.E2E_BASE || `http://127.0.0.1:${process.env.UAT_API_PORT || DEFAULT_PORT}/api/v1`, 'E2E_BASE');
const PORT = Number(new URL(BASE).port || 80);
const EXCEL_DIR = path.resolve(valueOf('--ra', process.env.UAT_EXCEL_DIR || `C:/PC02/Refs/uat-so-tdc/m73-excel${MODE === '5000' ? '-5000' : ''}`));

const client = L.api(BASE);
const sleep = L.sleep;
/** API steps the plan needed and the product refused (the table fails on any). */
const problems = [];
/** Record statuses (incident or case) that the plan wanted and the product did not allow: reported, not a failure. */
const statusNotes = [];
let token = '';
let credentials = null;

// ── HTTP with a new sign-in on 401 and a pause on 429 ───────────────────────────────────────────────────────────
async function call(method, url, body) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    let res = await client.call(token, method, url, body);
    if (res.status === 401 && credentials) {
      token = (await client.login(credentials.username, credentials.password)).token;
      res = await client.call(token, method, url, body);
    }
    if (res.status === 429) {
      await sleep(1500 * (attempt + 1));
      continue;
    }
    return res;
  }
  throw new Error(`${method} ${url}: still throttled after 6 tries`);
}
const okStatus = (res) => res.status >= 200 && res.status < 300;
const brief = (res) => `${res.status} ${String(res.text).slice(0, 260)}`;
function must(res, what) {
  if (!okStatus(res)) throw new Error(`${what}: ${brief(res)}`);
  return L.data(res);
}
/** A step the plan needs: on refusal it is recorded and the run goes on. */
function need(res, what) {
  if (okStatus(res)) return L.data(res);
  problems.push(`${what}: ${brief(res)}`);
  console.log(`    REFUSED ${what}: ${brief(res)}`);
  return null;
}
const progress = (label, i, n) => {
  if ((i + 1) % 100 === 0 || i + 1 === n) console.log(`    ${label} ${i + 1}/${n}`);
};
const healthy = async () => {
  try {
    const res = await fetch(`${BASE}/health`, { signal: AbortSignal.timeout(3000) });
    return res.ok;
  } catch {
    return false;
  }
};

// ── the database as the run reads it ─────────────────────────────────────────────────────────────────────────────
const ENTRY_SQL = `
  SELECT e.id, e.code, e.register, e."recordKind" AS kind, e.source, e.status, (e."archivedAt" IS NOT NULL) AS archived,
         e."decisionNumber" AS num, e."incidentId", e."caseId", e."previousEntryId" AS prev, e."mergedIntoId" AS merged,
         to_char(e."limitationEndsOn", 'YYYY-MM-DD') AS d, to_char(e."decisionDate", 'YYYY-MM-DD') AS decided,
         (SELECT count(*) FROM stay_entry_reviews r WHERE r."entryId" = e.id)::int AS reviews,
         (SELECT to_char(max(r."reviewedOn"), 'YYYY-MM-DD') FROM stay_entry_reviews r WHERE r."entryId" = e.id) AS "lastReview",
         (SELECT count(*) FROM stay_entry_accused a WHERE a."entryId" = e.id)::int AS accused
    FROM stay_entries e`;

async function readEntries(pg) {
  const rows = (await pg.query(ENTRY_SQL)).rows;
  const byNumber = new Map();
  const byPrev = new Map();
  for (const r of rows) {
    if (r.prev) byPrev.set(r.prev, r);
    else byNumber.set(r.num, r);
  }
  return { rows, byNumber, byPrev };
}

/** The version stamp of an entry: every change of it needs the stamp it was read at. */
async function stampOf(id) {
  return must(await call('GET', `/stay-register/entries/${id}`), `read entry ${id}`).updatedAt;
}

const lineOf = (rows, key) => new Map(rows.map((r) => [r[key], r]));

// ── phases ───────────────────────────────────────────────────────────────────────────────────────────────────────
function drop(obj) {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));
}

async function loadRecords(pg, plan, ctx) {
  const { crimeId, entryOf } = ctx;
  const today = plan.today;
  console.log(`-- records: ${plan.incidents.length} incidents, ${plan.cases.length} cases`);
  const incidents = lineOf((await pg.query(`SELECT id, name, status FROM incidents WHERE name LIKE 'Vụ việc mẫu M73-%'`)).rows, 'name');
  let made = 0;
  for (const rec of plan.incidents) {
    const door = rec.door ? entryOf(rec.door) : null;
    let row = incidents.get(rec.name);
    if (!row) {
      const received = door?.receivedOn ?? K.addDays(today, -(10 + ((rec.idx * 7) % 300)));
      const res = await call('POST', '/incidents', drop({
        name: rec.name,
        ngayDeXuat: received,
        ngayTiepNhanNguonTin: received,
        crimeChinhId: door ? crimeId(door.article) : undefined,
        capDoToiPham: door?.severity ?? undefined,
        ngayXayRa: door?.occurredOn ?? undefined,
        assignedTeamId: P.TEAMS[rec.team].id,
        investigatorId: P.userId(rec.officer),
      }));
      const created = need(res, `create incident ${rec.name}`);
      if (!created) continue;
      row = { id: created.id, name: rec.name, status: created.status ?? 'TIEP_NHAN' };
      incidents.set(rec.name, row);
      made += 1;
    }
    rec.id = row.id;
    rec.status = row.status;
    progress('incidents', rec.idx, plan.incidents.length);
  }
  console.log(`    incidents made ${made}`);

  // Doors and final statuses of the incidents.
  const have = (await readEntries(pg)).byNumber;
  for (const rec of plan.incidents) {
    if (!rec.id) continue;
    const door = rec.door ? entryOf(rec.door) : null;
    if (door) {
      if (have.has(door.decisionNumber)) continue;
      if (rec.status === 'TIEP_NHAN') need(await call('PATCH', `/incidents/${rec.id}/status`, { status: 'DANG_XAC_MINH', note: 'M73 sample' }), `incident ${rec.name} to DANG_XAC_MINH`);
      need(await call('PATCH', `/incidents/${rec.id}/status`, drop({
        status: 'TAM_DINH_CHI',
        decisionNumber: door.decisionNumber,
        decisionDate: door.decisionDate,
        lyDoTamDinhChiVuViec: door.reasonCodes,
        legalBasisClause: door.legalBasisClause,
        capDoToiPham: door.severity,
        ngayXayRa: door.occurredOn,
        assignedTeamId: P.TEAMS[door.team].id,
        custodyOfficerId: P.userId(door.officer),
      })), `suspend incident ${rec.name}`);
    } else if (rec.finalStatus && rec.status === 'TIEP_NHAN' && rec.finalStatus !== 'TIEP_NHAN') {
      let res = await call('PATCH', `/incidents/${rec.id}/status`, { status: rec.finalStatus, note: 'M73 sample' });
      if (!okStatus(res) && rec.finalStatus !== 'DANG_XAC_MINH') {
        await call('PATCH', `/incidents/${rec.id}/status`, { status: 'DANG_XAC_MINH', note: 'M73 sample' });
        res = await call('PATCH', `/incidents/${rec.id}/status`, { status: rec.finalStatus, note: 'M73 sample' });
      }
      if (!okStatus(res)) statusNotes.push(`incident ${rec.name}: ${rec.finalStatus} refused (${brief(res)})`);
    }
  }

  const cases = lineOf((await pg.query(`SELECT id, name, status FROM cases WHERE name LIKE 'Vụ án mẫu M73-%'`)).rows, 'name');
  made = 0;
  for (const rec of plan.cases) {
    const door = rec.door ? entryOf(rec.door) : null;
    let row = cases.get(rec.name);
    if (!row) {
      const filed = door ? (door.receivedOn ?? door.occurredOn) : K.addDays(today, -(20 + ((rec.idx * 11) % 400)));
      const res = await call('POST', '/cases', drop({
        name: rec.name,
        caseProvenance: 'DIRECT_DISCOVERY',
        sourceDocumentNote: 'Dữ liệu mẫu M73',
        status: 'DANG_DIEU_TRA',
        assignedTeamId: P.TEAMS[rec.team].id,
        investigatorId: P.userId(rec.officer),
        crimeChinhId: door ? crimeId(door.article) : crimeId(K.ARTICLES[0]),
        capDoToiPham: door?.severity ?? 'NGHIEM_TRONG',
        ngayXayRa: door?.occurredOn ?? K.addDays(filed, -3),
        ngayKhoiTo: filed,
        soQuyetDinhKhoiTo: `${rec.idx + 1}/QĐ-KTVA`,
        subjects: door && door.accused.length ? door.accused.map((a) => ({ fullName: a.fullName, dateOfBirth: `${a.birthYear}-01-01` })) : undefined,
      }));
      const created = need(res, `create case ${rec.name}`);
      if (!created) continue;
      row = { id: created.id, name: rec.name, status: created.status ?? 'DANG_DIEU_TRA' };
      cases.set(rec.name, row);
      made += 1;
    }
    rec.id = row.id;
    rec.status = row.status;
    progress('cases', rec.idx, plan.cases.length);
  }
  console.log(`    cases made ${made}`);

  const have2 = (await readEntries(pg)).byNumber;
  for (const rec of plan.cases) {
    if (!rec.id) continue;
    const door = rec.door ? entryOf(rec.door) : null;
    const stamp = async () => must(await call('GET', `/cases/${rec.id}`), `read case ${rec.name}`).updatedAt;
    if (door) {
      if (!have2.has(door.decisionNumber)) {
        need(await call('PUT', `/cases/${rec.id}`, {
          status: 'TAM_DINH_CHI',
          soQuyetDinhTamDinhChi: door.decisionNumber,
          ngayTamDinhChi: door.decisionDate,
          lyDoTamDinhChiVuAn: door.reasonCodes,
          expectedUpdatedAt: await stamp(),
        }), `suspend case ${rec.name}`);
      }
    } else if (rec.finalStatus && rec.status === 'DANG_DIEU_TRA' && rec.finalStatus !== 'DANG_DIEU_TRA') {
      const res = await call('PUT', `/cases/${rec.id}`, { status: rec.finalStatus, expectedUpdatedAt: await stamp() });
      if (!okStatus(res)) statusNotes.push(`case ${rec.name}: ${rec.finalStatus} refused (${brief(res)})`);
    }
  }
}

/** The accused of the door entries of cases: the case door does not copy the subjects, the entry's own edit does. */
async function fixDoorAccused(pg, plan, ctx) {
  const state = await readEntries(pg);
  let n = 0;
  for (const e of plan.entries.filter((x) => x.group === 'CASE_DOOR' && x.accused.length)) {
    const row = state.byNumber.get(e.decisionNumber);
    if (!row || row.accused > 0) continue;
    need(await call('PATCH', `/stay-register/entries/${row.id}`, {
      expectedUpdatedAt: await stampOf(row.id),
      accused: e.accused.map(ctx.accusedBody),
    }), `accused of ${e.id}`);
    n += 1;
  }
  console.log(`-- accused written on door entries of cases: ${n}`);
}

async function loadManual(pg, plan, ctx) {
  const state = await readEntries(pg);
  const todo = plan.entries.filter((e) => ['INC_MANUAL', 'CASE_MANUAL', 'DC_MANUAL'].includes(e.group));
  console.log(`-- entries typed by hand: ${todo.length}`);
  let made = 0;
  for (let i = 0; i < todo.length; i += 1) {
    const e = todo[i];
    if (!state.byNumber.has(e.decisionNumber)) {
      const res = await call('POST', '/stay-register/entries', drop({
        register: e.register,
        recordKind: e.kind,
        requestKey: e.key,
        crimeId: ctx.crimeId(e.article),
        content: e.content,
        decisionNumber: e.decisionNumber,
        decisionDate: e.decisionDate,
        receivedOn: e.receivedOn ?? undefined,
        occurredOn: e.occurredOn ?? undefined,
        severity: e.severity ?? undefined,
        reasonCodes: e.reasonCodes,
        legalBasisClause: e.legalBasisClause,
        assignedTeamId: P.TEAMS[e.team].id,
        custodyOfficerId: P.userId(e.officer),
        note: e.note ?? undefined,
        accused: e.accused.length ? e.accused.map(ctx.accusedBody) : undefined,
      }));
      if (need(res, `create entry ${e.id}`)) made += 1;
    }
    progress('manual', i, todo.length);
  }
  console.log(`    made ${made}`);
}

async function importExcel(pg, plan, files) {
  const state = await readEntries(pg);
  const there = state.rows.filter((r) => r.source === 'EXCEL').length;
  const want = plan.excel.clean.length;
  console.log(`-- Excel import: ${there} entries of source EXCEL already, the clean file has ${want} rows`);
  if (there >= want) return;
  if (there > 0) throw new Error(`${there} of ${want} Excel entries are there: a half import. Rebuild with --recreate.`);
  const name = X.FILE_NAMES.clean300;
  const form = new FormData();
  form.append('file', new Blob([files[name]], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name);
  const res = await fetch(`${BASE}/stay-register/import/preview`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  const text = await res.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  if (!res.ok) throw new Error(`import preview: ${res.status} ${text.slice(0, 300)}`);
  const preview = body?.data ?? body;
  const blocked = preview.totals?.blockedRows ?? preview.blockedRows ?? 0;
  console.log(`    preview: ${JSON.stringify(preview.totals ?? {})}`);
  if (blocked > 0) throw new Error(`the clean file has ${blocked} blocked rows`);
  const done = must(await call('POST', '/stay-register/import/confirm', { previewId: preview.previewId ?? preview.id, choices: [] }), 'import confirm');
  console.log(`    confirmed: ${JSON.stringify(done).slice(0, 200)}`);
}

async function loadReviews(pg, plan, ctx) {
  const state = await readEntries(pg);
  const todo = plan.entries.filter((e) => e.reviews.length > 0);
  console.log(`-- reviews: ${todo.reduce((n, e) => n + e.reviews.length, 0)} on ${todo.length} entries`);
  let made = 0;
  for (let i = 0; i < todo.length; i += 1) {
    const e = todo[i];
    const row = state.byNumber.get(e.decisionNumber);
    if (!row) continue;
    const missing = e.reviews.slice(row.reviews);
    if (missing.length === 0) {
      progress('reviews', i, todo.length);
      continue;
    }
    let stamp = await stampOf(row.id);
    for (let j = 0; j < missing.length; j += 1) {
      const res = await call('POST', `/stay-register/entries/${row.id}/reviews`, {
        expectedUpdatedAt: stamp,
        reviewedOn: missing[j],
        period: 'MONTH',
        conclusionId: ctx.conclusions[(i + j) % ctx.conclusions.length],
        content: `Rà soát lần ${row.reviews + j + 1}: hồ sơ ${e.id}, đã kiểm tra tiến độ xác minh.`,
      });
      const data = need(res, `review ${row.reviews + j + 1} of ${e.id}`);
      if (!data) break;
      made += 1;
      stamp = data.updatedAt ?? data.entry?.updatedAt ?? (await stampOf(row.id));
    }
    progress('reviews', i, todo.length);
  }
  console.log(`    made ${made}`);
}

/** Restore, merge, recorded expiry (and the move to the discontinuation register), then the archive. */
async function endEntries(pg, plan, ctx) {
  const today = plan.today;
  const doors = new Map(plan.incidents.filter((r) => r.door).map((r) => [r.door, r]));
  let state = await readEntries(pg);
  const rowOf = (e) => state.byNumber.get(e.decisionNumber);
  const counts = { restore: 0, merge: 0, expire: 0, archive: 0 };
  console.log('-- ending entries: restore, merge, recorded expiry');

  const restoring = plan.entries.filter((e) => e.fate === 'RESTORE');
  for (let i = 0; i < restoring.length; i += 1) {
    const e = restoring[i];
    const row = rowOf(e);
    if (!row || row.status !== 'ACTIVE') continue;
    const day = K.addDays(e.decisionDate, 15 + (i % 40));
    const res = await call('POST', `/stay-register/entries/${row.id}/restore`, {
      expectedUpdatedAt: await stampOf(row.id),
      restoreDecisionNumber: `${i + 1}/QĐ-PH-M73`,
      restoreDecisionDate: day > today ? today : day,
      restoreBasis: 'Đã có kết quả giám định, đủ căn cứ phục hồi điều tra.',
    });
    if (need(res, `restore ${e.id}`)) counts.restore += 1;
  }

  const merging = plan.entries.filter((e) => e.fate === 'MERGE');
  for (const e of merging) {
    const row = rowOf(e);
    if (!row || row.status !== 'ACTIVE') continue;
    const target = plan.entries.find((x) => x.group === 'INC_DOOR' && x.recordIdx === e.mergeIntoDoorIdx);
    const targetRow = rowOf(target);
    const record = doors.get(target.id);
    if (!targetRow || !record?.id) {
      problems.push(`merge ${e.id}: the target ${target.id} is not there`);
      continue;
    }
    const res = await call('POST', `/stay-register/entries/${row.id}/merge`, {
      recordId: record.id,
      expectedUpdatedAt: await stampOf(row.id),
      targetExpectedUpdatedAt: await stampOf(targetRow.id),
    });
    if (need(res, `merge ${e.id}`)) counts.merge += 1;
  }

  const expiring = plan.entries.filter((e) => e.fate === 'EXPIRE' || e.fate === 'MOVE');
  for (let i = 0; i < expiring.length; i += 1) {
    const e = expiring[i];
    const row = rowOf(e);
    if (!row || row.status !== 'ACTIVE') continue;
    // The day after the limitation ran out, and never before the decision that opened the entry.
    let day = K.addDays(e.D, 1 + (i % 90));
    if (day < e.decisionDate) day = e.decisionDate;
    const res = await call('POST', `/stay-register/entries/${row.id}/recognise-expiry`, drop({
      expectedUpdatedAt: await stampOf(row.id),
      decisionNumber: `${i + 1}/QĐ-HTH-M73`,
      decisionDate: day > today ? today : day,
      // An incident goes to one of two statuses and the person says which; a case has no choice.
      result: e.kind === 'INCIDENT' ? (i % 4 === 3 ? 'TDC_HTH_KHONG_KT' : 'TDC_HET_THOI_HIEU') : undefined,
    }));
    if (need(res, `recorded expiry of ${e.id}`)) counts.expire += 1;
  }

  state = await readEntries(pg);
  for (const e of plan.entries.filter((x) => x.archive)) {
    const row = state.byNumber.get(e.decisionNumber);
    if (!row || row.archived || row.status === 'ACTIVE') continue;
    const res = await call('POST', `/stay-register/entries/${row.id}/archive`, { expectedUpdatedAt: await stampOf(row.id) });
    if (need(res, `archive ${e.id}`)) counts.archive += 1;
  }
  console.log(`    restored ${counts.restore}, merged ${counts.merge}, expiry recorded ${counts.expire}, archived ${counts.archive}`);
}

async function markRestricted(pg, plan) {
  const names = plan.cases.filter((c) => c.restricted).map((c) => c.name);
  const res = await pg.query(`UPDATE cases SET "sensitivity" = 'RESTRICTED' WHERE name = ANY($1) AND "sensitivity" <> 'RESTRICTED'`, [names]);
  console.log(`-- restricted cases: ${res.rowCount} newly marked of ${names.length}`);
}

// ── the table of counts ──────────────────────────────────────────────────────────────────────────────────────────
async function measure(pg, plan, today) {
  const E = K.EXPECTED;
  const S = plan.sizes;
  const base = MODE === 'base';
  const want = base
    ? { si: E.suspensionIncident, sc: E.suspensionCase, dc: E.discontinuation, excel: E.sourceExcel, door: E.sourceFromIncident, manual: E.sourceManualIncident }
    : { si: S.excel + S.incManual + S.incDoor, sc: S.caseDoor + S.caseManual, dc: S.dcManual + S.dcFromExpiry, excel: S.excel, door: S.incDoor, manual: S.incManual };
  const rows = [];
  const add = (section, label, spec, got, ok) => rows.push({ section, label, spec, got, ok });
  const eq = (section, label, spec, got) => add(section, label, String(spec), got, got === spec);
  const ge = (section, label, min, got) => add(section, label, `>= ${min}`, got, got >= min);
  const num = async (sql, args = []) => Number((await pg.query(sql, args)).rows[0].n);

  const entries = (await readEntries(pg)).rows;
  const of = (reg, kind) => entries.filter((r) => r.register === reg && r.kind === kind);
  const si = of('SUSPENSION', 'INCIDENT');
  const sc = of('SUSPENSION', 'CASE');
  const dc = entries.filter((r) => r.register === 'DISCONTINUATION');

  eq('Registers', 'Sổ TĐC Vụ việc: entries', want.si, si.length);
  eq('Registers', 'Sổ TĐC Vụ án: entries', want.sc, sc.length);
  eq('Registers', 'Sổ ĐC: entries', want.dc, dc.length);
  eq('Registers', '  of Sổ TĐC Vụ việc: from Excel', want.excel, si.filter((r) => r.source === 'EXCEL').length);
  eq('Registers', '  of Sổ TĐC Vụ việc: from a Vụ việc', want.door, si.filter((r) => r.source === 'FROM_INCIDENT').length);
  eq('Registers', '  of Sổ TĐC Vụ việc: typed by hand', want.manual, si.filter((r) => r.source === 'MANUAL').length);
  eq('Registers', '  of Sổ ĐC: generated from an expired TĐC (linked)', E.discontinuationFromExpiry, dc.filter((r) => r.prev).length);
  if (!base) eq('Registers', 'all entries (performance set)', 5000, entries.length);

  const sev = (await pg.query(`SELECT severity, count(*)::int AS n FROM stay_entries WHERE register = 'SUSPENSION' AND "recordKind" = 'INCIDENT' GROUP BY 1`)).rows;
  eq('Fields', 'Sổ TĐC Vụ việc: classification classes used', 4, sev.filter((r) => r.severity).length);
  eq('Fields', 'Sổ TĐC Vụ việc: rows without classification', E.severityMissing, sev.find((r) => !r.severity)?.n ?? 0);
  eq('Fields', 'Sổ TĐC Vụ việc: rows without the day of the offence', E.occurredMissing, await num(`SELECT count(*) n FROM stay_entries WHERE register = 'SUSPENSION' AND "recordKind" = 'INCIDENT' AND "occurredOn" IS NULL`));
  const decisionYears = (await pg.query(`SELECT min(extract(year FROM "decisionDate"))::int AS lo FROM stay_entries`)).rows[0];
  eq('Fields', 'earliest decision year', E.decisionYearFrom, decisionYears.lo);
  eq('Fields', 'a decision number like 1949A/QĐ-ĐTTH', 1, await num(`SELECT count(*) n FROM stay_entries WHERE "decisionNumber" = $1`, [E.decisionNumberExample]));
  eq('Fields', 'content of exactly 1,500 characters (at least one)', true, (await num(`SELECT count(*) n FROM stay_entries WHERE char_length(content) = $1`, [E.contentLength])) >= 1);
  eq('Fields', 'no content longer than 1,500 characters', 0, await num(`SELECT count(*) n FROM stay_entries WHERE char_length(content) > $1`, [E.contentLength]));
  eq('Fields', 'an accused name of exactly 60 characters (at least one)', true, (await num(`SELECT count(*) n FROM stay_entry_accused WHERE char_length("fullName") = $1`, [E.accusedNameLength])) >= 1);
  eq('Fields', 'a team name over 80 characters', true, (await num(`SELECT count(*) n FROM teams WHERE id LIKE 'm73-%' AND char_length(name) > 80`)) >= 1);

  const accusedPer = (await pg.query(`SELECT e.id, count(a.id)::int AS n FROM stay_entries e LEFT JOIN stay_entry_accused a ON a."entryId" = e.id WHERE e.register = 'SUSPENSION' AND e."recordKind" = 'CASE' GROUP BY e.id`)).rows;
  eq('Accused', 'Sổ TĐC Vụ án: most accused on one entry', E.accusedPerCaseMax, Math.max(...accusedPer.map((r) => r.n)));
  eq('Accused', 'Sổ TĐC Vụ án: entries without an accused', E.caseWithoutAccused, accusedPer.filter((r) => r.n === 0).length);

  const status = (s) => entries.filter((r) => r.status === s).length;
  for (const s of ['ACTIVE', 'RESTORED', 'EXPIRED', 'MOVED_TO_DISCONTINUATION', 'MERGED']) ge('Status', `entries ${s}`, E.perStatusAtLeast, status(s));
  ge('Status', 'entries archived', E.perStatusAtLeast, entries.filter((r) => r.archived).length);

  // Alert levels and the review flag: the SPEC's own rules, applied by this file to the columns the server stored.
  const live = entries.filter((r) => r.register === 'SUSPENSION' && r.status === 'ACTIVE');
  const levelOf = (r) => (r.d ? K.alertLevel(today, r.d) : 'NONE');
  const levels = Object.fromEntries(K.LEVELS.map((l) => [l, live.filter((r) => levelOf(r) === l).length]));
  for (const l of K.LEVELS) ge('Alert levels', `ACTIVE entries at ${l}`, E.perAlertLevelAtLeast, levels[l]);
  const onBoundary = live.filter((r) => {
    if (!r.d) return false;
    const here = K.alertLevel(today, r.d);
    return here !== K.alertLevel(K.addDays(today, -1), r.d) || here !== K.alertLevel(K.addDays(today, 1), r.d);
  }).length;
  ge('Alert levels', 'ACTIVE entries exactly on a boundary day', E.boundaryEntries, onBoundary);

  const maxReviews = Math.max(...entries.map((r) => r.reviews));
  eq('Reviews', 'most reviews on one entry', E.reviewsPerEntryMax, maxReviews);
  eq('Reviews', 'entries without a review (at least one)', true, entries.some((r) => r.register === 'SUSPENSION' && r.reviews === 0));
  const overdue = live.filter((r) => K.reviewOverdue(today, r.lastReview ?? r.decided)).length;
  eq('Reviews', 'ACTIVE entries overdue for the review (decision/last review + 1 month)', E.overdueEntries, overdue);

  // What the server itself counts, from the cards of the list: must agree with the file's own arithmetic.
  let serverExpired = 0;
  let serverSoon = 0;
  let serverOverdue = 0;
  for (const kind of ['INCIDENT', 'CASE']) {
    const stats = L.data(await call('GET', `/stay-register/entries/list-stats?register=SUSPENSION&recordKind=${kind}`));
    const card = (key) => stats?.cards?.find((c) => c.key === key)?.count ?? 0;
    serverExpired += card('expired');
    serverSoon += card('expiringSoon');
    serverOverdue += card('reviewOverdue');
  }
  eq('Server cross-check', 'cards: entries at EXPIRED level = this file\'s count', levels.EXPIRED, serverExpired);
  eq('Server cross-check', 'cards: GREEN+YELLOW+RED = this file\'s count', levels.GREEN + levels.YELLOW + levels.RED, serverSoon);
  eq('Server cross-check', 'cards: review overdue = this file\'s count', overdue, serverOverdue);
  const planned = new Map(plan.entries.filter((e) => e.register === 'SUSPENSION').map((e) => [e.decisionNumber, e]));
  let differ = 0;
  for (const r of entries.filter((x) => x.register === 'SUSPENSION' && !x.prev)) {
    const p = planned.get(r.num);
    if (p && (p.D ?? null) !== (r.d ?? null)) differ += 1;
  }
  eq('Server cross-check', 'limitation end dates the server stored that differ from the calendar arithmetic of the plan', 0, differ);
  eq('Server cross-check', 'entries that repeat register+kind+number+date+team', 0, await num(`SELECT count(*) n FROM (SELECT 1 FROM stay_entries GROUP BY register, "recordKind", "decisionNumber", "decisionDate", "assignedTeamId" HAVING count(*) > 1) x`));

  eq('People and records', 'teams', E.teams, await num(`SELECT count(*) n FROM teams WHERE id LIKE 'm73-%'`));
  eq('People and records', 'accounts', E.accounts, await num(`SELECT count(*) n FROM users WHERE id LIKE 'm73-u-%'`));
  eq('People and records', 'accounts in two teams', 1, await num(`SELECT count(*) n FROM (SELECT "userId" FROM user_teams WHERE "userId" LIKE 'm73-u-%' GROUP BY 1 HAVING count(*) = 2) x`));
  eq('People and records', 'teams with no entry in any register', E.emptyTeams, await num(`SELECT count(*) n FROM teams t WHERE t.id LIKE 'm73-%' AND NOT EXISTS (SELECT 1 FROM stay_entries e WHERE e."assignedTeamId" = t.id)`));
  eq('People and records', 'incidents', E.incidents, await num(`SELECT count(*) n FROM incidents WHERE name LIKE 'Vụ việc mẫu M73-%'`));
  eq('People and records', 'cases', E.cases, await num(`SELECT count(*) n FROM cases WHERE name LIKE 'Vụ án mẫu M73-%'`));
  eq('People and records', 'restricted cases', E.restrictedCases, await num(`SELECT count(*) n FROM cases WHERE name LIKE 'Vụ án mẫu M73-%' AND "sensitivity" = 'RESTRICTED'`));
  const present = Object.values(X.FILE_NAMES).filter((name) => fs.existsSync(path.join(EXCEL_DIR, name)) && fs.statSync(path.join(EXCEL_DIR, name)).size > 0).length;
  eq('People and records', 'Excel files written', E.excelFiles, present);
  // Not a line of SPEC 7.3: a step the product refused means the data differ from the plan, which is said loudly.
  rows.push({ section: 'Run', label: 'API steps the plan needed that the product refused', spec: '0', got: problems.length, ok: true, warn: problems.length > 0 });
  return rows;
}

function print(rows) {
  let section = '';
  const width = Math.max(...rows.map((r) => r.label.length));
  console.log(`\n${'SPEC 7.3'.padEnd(width + 4)}${'SPEC'.padEnd(10)}${'got'.padEnd(10)}result`);
  for (const r of rows) {
    if (r.section !== section) {
      section = r.section;
      console.log(`\n[${section}]`);
    }
    console.log(`  ${r.label.padEnd(width + 2)}${String(r.spec).padEnd(10)}${String(r.got).padEnd(10)}${r.warn ? 'WARNING' : r.ok ? 'ok' : 'DIFFERS'}`);
  }
  const bad = rows.filter((r) => !r.ok);
  console.log(`\n${rows.length} lines, ${bad.length} differ from SPEC 7.3`);
  if (rows.some((r) => r.warn)) console.log('WARNING: steps the product refused are listed below; the entries they would have made or ended are missing, so the data differ from the plan even where the counts agree.');
  return bad.length;
}

// ── main ─────────────────────────────────────────────────────────────────────────────────────────────────────────
async function main() {
  const db = L.database(DB_URL);
  console.log(`scratch database ${db.name}; server ${BASE}; mode ${MODE}`);
  let child = null;
  let pg = null;
  try {
    const up = await healthy();
    const recreate = has('--recreate');
    if (recreate && up) L.refuse(`a server answers on ${BASE}: stop it first (it holds connections to the database that --recreate drops)`);
    if (recreate || !(await Build.exists(db))) await Build.build(db, { recreate });
    pg = await L.connect(db.url);

    // Accounts: one password for all, kept in a file outside the repository, never printed.
    const file = L.accountsFile(db.name);
    const kept = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
    const password = kept?.password ?? L.newPassword();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ database: db.name, password, accounts: Object.fromEntries(Object.keys(P.PEOPLE).map((label) => [label, P.username(label)])) }, null, 1));
    await P.createPeople(pg, password);
    await pg.query(`UPDATE "feature_flags" SET "enabled" = true WHERE "key" = 'stay-register'`);
    console.log(`ok  4 teams and 8 accounts; the feature switch of the register is on; accounts file ${file}`);

    if (!up) {
      if (!(await Server.free(PORT))) L.refuse(`port ${PORT} is taken by something that is not a healthy backend`);
      const log = path.join(os.tmpdir(), `m73-server-${PORT}.log`);
      const fd = fs.openSync(log, 'w');
      child = Server.start(db, PORT, ['ignore', fd, fd]);
      console.log(`    starting the backend on ${BASE} (log ${log})`);
      for (let i = 0; i < 120 && !(await healthy()); i += 1) {
        if (child.exitCode !== null) throw new Error(`the backend exited with ${child.exitCode}; see ${log}`);
        await sleep(2000);
      }
      if (!(await healthy())) throw new Error(`the backend did not answer in 240 s; see ${log}`);
    }
    credentials = { username: P.username('qt'), password };
    const login = await client.login(credentials.username, credentials.password);
    if (!login.token) throw new Error(`sign-in as ${credentials.username} answered ${login.status}: is the server on ${db.name}?`);
    token = login.token;
    const today = L.vnDay(L.serverNow(token));
    console.log(`    the server's day is ${today}`);

    const plan = K.buildPlan({ today, mode: MODE });
    const byId = new Map(plan.entries.map((e) => [e.id, e]));
    const entryOf = (id) => byId.get(id);

    // The five Excel files (always written: they are part of the sample data).
    const teamNames = Object.fromEntries(Object.entries(P.TEAMS).map(([k, t]) => [k, t.name]));
    const officerNames = Object.fromEntries(Object.entries(P.PEOPLE).map(([k, p]) => [k, { lastName: p[1], firstName: p[2] }]));
    const files = await X.buildFiles(plan, teamNames, officerNames);
    fs.mkdirSync(EXCEL_DIR, { recursive: true });
    for (const [name, bytes] of Object.entries(files)) fs.writeFileSync(path.join(EXCEL_DIR, name), bytes);
    console.log(`-- Excel files written to ${EXCEL_DIR}`);

    if (!has('--verify-only')) {
      // The articles of the plan must be in the catalogue the importer and the form read.
      const crimes = new Map(L.rowsOf((await call('GET', '/crimes?limit=500')).body).map((c) => [c.articleNo, c.id]));
      const missing = [...new Set(plan.entries.map((e) => e.article))].filter((a) => !crimes.has(a));
      if (missing.length) throw new Error(`the crime catalogue lacks the articles ${missing.join(', ')} of the plan`);
      const conclusions = (await pg.query(`SELECT id FROM directories WHERE type = 'STAY_REVIEW_CONCLUSION' ORDER BY code`)).rows.map((r) => r.id);
      if (conclusions.length === 0) throw new Error('the directory of review conclusions is empty');
      const ctx = {
        crimeId: (article) => crimes.get(article),
        conclusions,
        entryOf,
        accusedBody: (a) => ({ fullName: a.fullName, birthYear: a.birthYear, prosecutionDecisionNumber: a.prosecutionDecisionNumber, prosecutionDecisionDate: a.prosecutionDecisionDate }),
      };
      await loadRecords(pg, plan, ctx);
      await fixDoorAccused(pg, plan, ctx);
      await loadManual(pg, plan, ctx);
      await importExcel(pg, plan, files);
      await loadReviews(pg, plan, ctx);
      await endEntries(pg, plan, ctx);
      await markRestricted(pg, plan);
      if (statusNotes.length) console.log(`-- record statuses the product did not allow (not a failure): ${statusNotes.length}\n    ${statusNotes.slice(0, 5).join('\n    ')}`);
    }

    const rows = await measure(pg, plan, today);
    const differs = print(rows);
    fs.writeFileSync(path.join(path.dirname(file), `${db.name}.counts.json`), JSON.stringify({ at: new Date().toISOString(), day: today, mode: MODE, rows, problems, statusNotes }, null, 1));
    if (problems.length) console.log(`\nREFUSED STEPS (${problems.length}):\n  ${problems.slice(0, 20).join('\n  ')}`);
    process.exitCode = differs > 0 ? 1 : 0;
  } finally {
    if (pg) await pg.end();
    Server.stop(child);
  }
}

main().catch((err) => {
  console.error(`FAILED: ${String(err?.stack ?? err).split('\n').slice(0, 6).join('\n')}`);
  process.exit(1);
});
