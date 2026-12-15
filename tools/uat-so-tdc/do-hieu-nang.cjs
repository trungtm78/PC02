/**
 * Task 104 (NF-02, AC-85, AC-86): what the two registers cost over the REAL HTTP API at 5,000 entries.
 *
 *   node tools/uat-so-tdc/gieo-du-lieu.cjs --5000 --recreate     (once: builds the set of 5,000, see its header)
 *   node tools/uat-so-tdc/do-hieu-nang.cjs [--lan 3] [--bo-nhap] [--gieo-loi <ms>]
 *
 * The measures and the ceilings (the SPEC's, not what the product happens to do):
 *   - 50 calls of the list (GET /stay-register/entries: page of 20, filtered and searched, rotated over ten shapes)
 *     for an administrator and for the leader of a team: the third slowest call (the p95 of 50) is at most 1,000 ms;
 *   - 50 calls of the cards (GET /stay-register/entries/list-stats), the same two people: the same ceiling;
 *   - the preview of a file of 2,000 rows is at most 20 s and its confirmation at most 30 s (POST import/preview and
 *     import/confirm), against the register that already holds the 5,000 entries.
 * The exit code is 0 only when every ceiling holds, every call answered 200 and every measure had something to measure
 * (a list that answers nothing, or a preview of 0 rows, is a measure of nothing and exits 1).
 *
 * NOT here: the bell calculator (5,000 entries within 60 s, two runs at once tell each person once). It has no HTTP door
 * (it runs from the 07:00 cron and after a command) and needs permissions by team ENFORCED; it is measured by
 * `backend/src/stay-register/stay-performance.database.spec.ts`, which also holds the same list/cards/import ceilings at
 * the service level.
 *
 *   --lan <k>        k rounds of the whole measure (default 1); each round is judged by itself, so a machine that is busy
 *                    for one round is told as red, never averaged away. The import is measured in the FIRST round only
 *                    (a second import of the same file is a file of duplicates, another measure).
 *   --bo-nhap        skip the import (list and cards only)
 *   --giu            keep the entries the import wrote (default: they are taken out again so that the set is the one
 *                    of 5,000 for the next run; only the rows of the batch this run made, by SQL on the scratch database)
 *   --gieo-loi <ms>  SEEDED FAULT: adds <ms> inside every timed call. With 1100 the script MUST exit 1 (the proof that the
 *                    ceilings can fail; the run is in the report of the task). It simulates a slow query by waiting: it
 *                    does not make the database slow.
 *   --tep <path>     the Excel file of the import (default <folder of the load>/m73-2000-dong.xlsx)
 *
 * E2E_DB   default postgresql://postgres:postgres@127.0.0.1:5433/pc02_uat_so_tdc_perf (127.0.0.1:5433, name pc02_uat_*)
 * UAT_API_PORT (default 3104) or E2E_BASE: the server; one that does not answer is started from the source (may-chu.cjs)
 *   and stopped at the end.
 * UAT_EXCEL_DIR  where the load wrote the five files (default C:/PC02/Refs/uat-so-tdc/perf-excel)
 *
 * LOCAL ONLY (lib.cjs refuses anything else). Passwords come from the accounts file outside the repository.
 */
const fs = require('node:fs');
const path = require('node:path');
const L = require('./lib.cjs');
const Server = require('./may-chu.cjs');

const argv = process.argv.slice(2);
const has = (name) => argv.includes(name);
const valueOf = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);

const CEILING = { listP95Ms: 1000, previewSeconds: 20, confirmSeconds: 30 };
const CALLS = 50;
const SHEET = 'Vụ việc TĐC';
const ROUNDS = Math.max(1, Number(valueOf('--lan', 1)));
const FAULT_MS = Number(valueOf('--gieo-loi', 0));
const DB = L.database(process.env.E2E_DB || 'postgresql://postgres:postgres@127.0.0.1:5433/pc02_uat_so_tdc_perf');
const PORT = Number(process.env.UAT_API_PORT || 3104);
const BASE = L.localHttp(process.env.E2E_BASE || `http://127.0.0.1:${PORT}/api/v1`, 'E2E_BASE');
const FILE = path.resolve(valueOf('--tep', path.join(process.env.UAT_EXCEL_DIR || 'C:/PC02/Refs/uat-so-tdc/perf-excel', 'm73-2000-dong.xlsx')));
const sleep = L.sleep;

/** The third slowest of the calls: the p95 of 50 (the SPEC's "lần chậm thứ ba"). Pure; `selftest` checks it. */
function thirdSlowest(durations) {
  if (durations.length < 3) throw new Error('need at least 3 calls');
  return [...durations].sort((a, b) => a - b)[durations.length - 3];
}

/** Whether a measured line is within its ceiling and measured something: the verdict the exit code is made of. */
function verdictOf(line) {
  const problems = [];
  if (line.failed > 0) problems.push(`${line.failed} calls did not answer 200`);
  if (line.rows === 0) problems.push('nothing was measured (no row came back)');
  if (line.p95Ms !== undefined && line.p95Ms > line.ceilingMs) problems.push(`p95 ${line.p95Ms} ms is over ${line.ceilingMs} ms`);
  if (line.seconds !== undefined && line.seconds > line.ceilingSeconds) problems.push(`${line.seconds} s is over ${line.ceilingSeconds} s`);
  return problems;
}

// ── the HTTP calls ─────────────────────────────────────────────────────────────────────────────────────────────────
const client = L.api(BASE);
const timed = async (fn) => {
  const started = performance.now();
  if (FAULT_MS) await sleep(FAULT_MS);
  const value = await fn();
  return { value, ms: performance.now() - started };
};
const queryString = (params) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    for (const one of Array.isArray(value) ? value : [value]) search.append(key, String(one));
  }
  return search.toString();
};

/** The ten shapes of the list and of the cards (AC-03, AC-04, AC-06), rotated over the 50 calls. */
function shapes(register, recordKind, ctx) {
  const base = { register, recordKind };
  const suspension = register === 'SUSPENSION';
  return [
    (k) => ({ ...base, page: 1 + k * 2 }),
    (k) => ({ ...base, status: ['ACTIVE'], ...(suspension ? { alertLevel: ['RED', 'EXPIRED'] } : { limitationState: ['EXPIRED'] }), page: 1 + (k % 5) }),
    (k) => ({ ...base, assignedTeamId: [ctx.teams[k % ctx.teams.length]], severity: ['NGHIEM_TRONG', 'RAT_NGHIEM_TRONG'], sortBy: 'decisionDate', sortOrder: 'desc' }),
    (k) => ({ ...base, tk: [`*~${ctx.word}`], page: 1 + (k % 3) }),
    (k) => ({ ...base, tk: [`noiDung~${ctx.word}`, 'ma~tdc'], page: 1 + (k % 4) }),
    (k) => ({ ...base, sortBy: 'limitationEndsOn', sortOrder: k % 2 ? 'asc' : 'desc', page: 3 + k }),
    () => ({ ...base, ...(suspension ? { reviewOverdue: true } : {}), linked: false }),
    (k) => ({ ...base, decisionDateFrom: '2020-01-01', decisionDateTo: '2026-12-31', limitationEndsFrom: '2026-12-01', page: 1 + (k % 6) }),
    (k) => ({ ...base, tk: ['*~nguyen van'], archived: k % 3 === 0 }),
    (k) => ({ ...base, ...(suspension ? { lastReviewPeriod: ['MONTH'] } : {}), missingInfo: false, page: 1 + (k % 3) }),
  ];
}

/** `CALLS` sequential calls of `path`, each timed; `rowsOf` says how many rows an answer carried. */
async function measure(label, token, route, make, rowsOf) {
  const durations = [];
  let failed = 0;
  let rows = 0;
  let firstFailure = null;
  for (let k = 0; k < CALLS; k += 1) {
    const { value, ms } = await timed(() => client.call(token, 'GET', `${route}?${queryString(make(k))}`));
    durations.push(ms);
    if (value.status !== 200) {
      failed += 1;
      firstFailure ??= `${value.status} ${String(value.text).slice(0, 200)}`;
    } else rows += rowsOf(L.data(value));
  }
  const sorted = [...durations].sort((a, b) => a - b);
  return {
    label,
    calls: CALLS,
    p50Ms: Math.round(sorted[Math.floor(CALLS / 2)]),
    p95Ms: Math.round(thirdSlowest(durations)),
    maxMs: Math.round(sorted[CALLS - 1]),
    ceilingMs: CEILING.listP95Ms,
    rows,
    failed,
    ...(firstFailure ? { firstFailure } : {}),
  };
}

const listRows = (body) => (body?.items ?? []).length;
const cardRows = (body) => (body?.cards ?? []).reduce((sum, card) => sum + (card.count ?? 0), 0) + (body?.recordKinds?.INCIDENT ?? 0) + (body?.recordKinds?.CASE ?? 0);

async function upload(token, route, buffer, name) {
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name);
  form.append('sheet', SHEET);
  const res = await fetch(`${BASE}${route}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  const text = await res.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, body, text };
}

/** The preview and the confirmation of the 2,000-row file, timed apart. Returns the lines and the batch it wrote. */
async function measureImport(token) {
  if (!fs.existsSync(FILE)) throw new Error(`the Excel file ${FILE} is not there: run gieo-du-lieu.cjs --5000 first (or give --tep)`);
  const buffer = fs.readFileSync(FILE);
  const name = path.basename(FILE);
  const preview = await timed(() => upload(token, '/stay-register/import/preview', buffer, name));
  const shown = L.data(preview.value) ?? {};
  const previewLine = {
    label: 'import preview',
    seconds: Number((preview.ms / 1000).toFixed(1)),
    ceilingSeconds: CEILING.previewSeconds,
    rows: shown.totals?.rows ?? 0,
    failed: preview.value.status === 200 ? 0 : 1,
    blockedRows: shown.totals?.blockedRows,
    duplicates: shown.totals?.duplicates,
    ...(preview.value.status === 200 ? {} : { firstFailure: `${preview.value.status} ${String(preview.value.text).slice(0, 200)}` }),
  };
  if (preview.value.status !== 200) return { lines: [previewLine], batchId: null };
  // The rows that repeat a decision of the register are left out ("Bỏ qua"); the others are written.
  const choices = (shown.rows ?? []).filter((row) => row.duplicate).map((row) => ({ rowNumber: row.rowNumber, choice: 'SKIP' }));
  if (shown.totals?.blockedRows > 0) {
    previewLine.failed += 1;
    previewLine.firstFailure = `${shown.totals.blockedRows} rows are blocked: the file cannot be confirmed`;
    return { lines: [previewLine], batchId: null };
  }
  const confirm = await timed(() => client.call(token, 'POST', '/stay-register/import/confirm', { previewId: shown.previewId, choices }));
  const done = L.data(confirm.value) ?? {};
  const confirmLine = {
    label: 'import confirm',
    seconds: Number((confirm.ms / 1000).toFixed(1)),
    ceilingSeconds: CEILING.confirmSeconds,
    rows: (done.added ?? 0) + (done.updated ?? 0),
    failed: confirm.value.status === 200 ? 0 : 1,
    added: done.added,
    skipped: done.skipped,
    ...(confirm.value.status === 200 ? {} : { firstFailure: `${confirm.value.status} ${String(confirm.value.text).slice(0, 200)}` }),
  };
  return { lines: [previewLine, confirmLine], batchId: done.batchId ?? null };
}

/** Takes the entries of one import batch out again (the scratch database only), so that the set stays the 5,000. */
async function undoImport(pg, batchId) {
  await pg.query('BEGIN');
  try {
    const ids = (await pg.query('SELECT id FROM stay_entries WHERE "importBatchId" = $1', [batchId])).rows.map((r) => r.id);
    await pg.query('DELETE FROM stay_import_batch_rows WHERE "batchId" = $1 OR "entryId" = ANY($2::text[])', [batchId, ids]);
    await pg.query('DELETE FROM stay_entries WHERE id = ANY($1::text[])', [ids]);
    await pg.query('DELETE FROM stay_import_batches WHERE id = $1', [batchId]);
    await pg.query('COMMIT');
    return ids.length;
  } catch (error) {
    await pg.query('ROLLBACK');
    throw error;
  }
}

/** A word of the data (without accents), so the searched calls look for something that is there. */
function wordOf(content) {
  const words = String(content)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length >= 5);
  return words[Math.floor(words.length / 2)] ?? 'tai';
}

async function main() {
  const pg = await L.connect(DB.url);
  let child = null;
  let batchId = null;
  try {
    const count = Number((await pg.query('SELECT count(*) FROM stay_entries')).rows[0].count);
    if (count < 5000) L.refuse(`${DB.name} holds ${count} entries, not 5,000: run gieo-du-lieu.cjs --5000 first`);
    const healthy = await fetch(`${BASE}/health`, { signal: AbortSignal.timeout(3000) }).then((r) => r.ok, () => false);
    if (!healthy) {
      if (!(await Server.free(PORT))) L.refuse(`port ${PORT} is in use but does not answer /health`);
      child = Server.start(DB, PORT, 'ignore');
      for (let waited = 0; waited < 180; waited += 2) {
        await sleep(2000);
        if (await fetch(`${BASE}/health`, { signal: AbortSignal.timeout(3000) }).then((r) => r.ok, () => false)) break;
        if (child.exitCode !== null) throw new Error('the server stopped while starting');
      }
    }
    const accounts = L.readAccounts(DB.name);
    const signIn = async (label) => {
      const session = await client.login(accounts.accounts[label], accounts.password);
      if (!session.token) throw new Error(`sign-in of ${label} answered ${session.status}`);
      return session.token;
    };
    const admin = await signIn('qt');
    const leader = await signIn('tt1');
    const teams = (await pg.query(`SELECT id FROM teams WHERE id IN (SELECT DISTINCT "assignedTeamId" FROM stay_entries WHERE "assignedTeamId" IS NOT NULL) ORDER BY id`)).rows.map((r) => r.id);
    const sample = (await pg.query(`SELECT content FROM stay_entries WHERE content IS NOT NULL AND length(content) > 40 ORDER BY id LIMIT 1`)).rows[0];
    const ctx = { teams: teams.length ? teams : ['none'], word: wordOf(sample?.content ?? '') };
    console.log(`${DB.name}: ${count} entries; server ${BASE}; ${ROUNDS} round(s); search word "${ctx.word}"${FAULT_MS ? `; SEEDED FAULT +${FAULT_MS} ms per call` : ''}`);

    const all = [];
    for (let round = 1; round <= ROUNDS; round += 1) {
      console.log(`-- round ${round}`);
      const lines = [];
      for (const [who, token] of [['admin', admin], ['leader tt1', leader]]) {
        lines.push(await measure(`list SUSPENSION INCIDENT as ${who}`, token, '/stay-register/entries', (k) => shapes('SUSPENSION', 'INCIDENT', ctx)[k % 10](k), listRows));
        lines.push(await measure(`cards SUSPENSION INCIDENT as ${who}`, token, '/stay-register/entries/list-stats', (k) => {
          const { page, sortBy, sortOrder, ...rest } = shapes('SUSPENSION', 'INCIDENT', ctx)[k % 10](k);
          return rest;
        }, cardRows));
      }
      lines.push(await measure('list DISCONTINUATION CASE as admin', admin, '/stay-register/entries', (k) => shapes('DISCONTINUATION', 'CASE', ctx)[k % 10](k), listRows));
      lines.push(await measure('cards DISCONTINUATION CASE as admin', admin, '/stay-register/entries/list-stats', (k) => {
        const { page, sortBy, sortOrder, ...rest } = shapes('DISCONTINUATION', 'CASE', ctx)[k % 10](k);
        return rest;
      }, cardRows));
      if (round === 1 && !has('--bo-nhap')) {
        const imported = await measureImport(admin);
        lines.push(...imported.lines);
        batchId = imported.batchId;
      }
      for (const line of lines) {
        line.round = round;
        line.problems = verdictOf(line);
        const figure = line.p95Ms !== undefined ? `p50 ${line.p50Ms} / p95 ${line.p95Ms} / max ${line.maxMs} ms (ceiling ${line.ceilingMs})` : `${line.seconds} s (ceiling ${line.ceilingSeconds})`;
        console.log(`   ${line.problems.length ? 'FAIL' : 'ok  '} ${line.label.padEnd(44)} ${figure}, rows ${line.rows}${line.problems.length ? `\n         -> ${line.problems.join('; ')}${line.firstFailure ? ` | ${line.firstFailure}` : ''}` : ''}`);
      }
      all.push(...lines);
    }

    fs.mkdirSync(L.OUT, { recursive: true });
    const file = path.join(L.OUT, `perf-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    fs.writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), database: DB.name, entries: count, seededFaultMs: FAULT_MS, lines: all }, null, 1));
    const failed = all.filter((line) => line.problems.length > 0);
    console.log(`${all.length} measures, ${failed.length} over a ceiling or empty; results: ${file}`);
    return failed.length === 0 && all.length > 0 ? 0 : 1;
  } finally {
    if (batchId && !has('--giu')) {
      const removed = await undoImport(pg, batchId).catch((error) => `NOT removed: ${error.message}`);
      console.log(`the import's own rows taken out again: ${removed}`);
    }
    await pg.end();
    Server.stop(child);
  }
}

module.exports = { thirdSlowest, verdictOf, wordOf, queryString };

if (require.main === module) {
  if (has('selftest')) {
    // The verdict can go red: a series with three slow calls, an empty measure, a failed call, a slow import.
    const assert = require('node:assert');
    assert.strictEqual(thirdSlowest(Array.from({ length: 50 }, (_, i) => i + 1)), 48);
    assert.strictEqual(thirdSlowest([...Array.from({ length: 47 }, () => 100), 5000, 6000, 7000]), 5000);
    assert.strictEqual(thirdSlowest([...Array.from({ length: 48 }, () => 100), 5000, 6000]), 100);
    assert.deepStrictEqual(verdictOf({ failed: 0, rows: 5, p95Ms: 900, ceilingMs: 1000 }), []);
    assert.strictEqual(verdictOf({ failed: 0, rows: 5, p95Ms: 1001, ceilingMs: 1000 }).length, 1);
    assert.strictEqual(verdictOf({ failed: 0, rows: 0, p95Ms: 10, ceilingMs: 1000 }).length, 1);
    assert.strictEqual(verdictOf({ failed: 2, rows: 5, p95Ms: 10, ceilingMs: 1000 }).length, 1);
    assert.strictEqual(verdictOf({ failed: 0, rows: 2000, seconds: 20.1, ceilingSeconds: 20 }).length, 1);
    assert.deepStrictEqual(verdictOf({ failed: 0, rows: 2000, seconds: 7.8, ceilingSeconds: 30 }), []);
    console.log('selftest: ok');
  } else {
    main().then(
      (code) => process.exit(code),
      (error) => {
        console.error(error);
        process.exit(1);
      },
    );
  }
}
