/**
 * Milestone 2 UAT of the suspension register, HTTP half (Task 106). Runs, against a REAL local backend on a scratch
 * database that holds the sample data of SPEC 7.3 (Task 103) plus the named records of `_bo-du-lieu-mau.md`:
 *   - every scenario of uat/approved (and uat/added when present) that can be driven over HTTP,
 *   - the six journeys J-01..J-06 (SDC-12-01..06) where they are HTTP-testable,
 *   - the 19 examples V-01..V-19 of SPEC section 11,
 *   - the release preparation of the rule version that holds the two new actions (runbook so-tdc-phat-hanh-quy-tac.md).
 * The scenarios that need a real browser are listed in ket-qua/browser-todo.json for browser.cjs (another pass).
 *
 *   node tools/uat-so-tdc/workflow-m2.cjs                     run (starts the backend on port 3965 when none answers)
 *   node tools/uat-so-tdc/workflow-m2.cjs --list              only print the classification of every id
 *   node tools/uat-so-tdc/workflow-m2.cjs --only SDC-04-16,V-01
 *   node tools/uat-so-tdc/workflow-m2.cjs --seeded-fault      break one fact of the named set first: the run MUST exit 1
 *   node tools/uat-so-tdc/workflow-m2.cjs selftest            the verdict logic can go red (no database, no server)
 *
 * E2E_DB   default postgresql://postgres:postgres@127.0.0.1:5433/pc02_uat_so_tdc_run (host 127.0.0.1, pc02_uat_ name)
 * E2E_BASE default http://127.0.0.1:3965/api/v1; when nothing answers there the runner starts the backend from source
 *          with the clock on the standard date 11/12/2026 09:00 (UAT_FAKE_NOW), as `run.cjs` does for milestone 1.
 *
 * ORACLE. Expected results are those written in the scenarios and in the SPEC; nothing is read from the product's code.
 * Exit code: 0 only when at least one case ran and none failed; 1 on a FAIL or when 0 cases ran; 2 on a refusal.
 *
 * Result classes (AUTONOMOUS_EXECUTION_PROTOCOL section 9): PASS, PASS (adapter), NGHI SAI KỊCH BẢN, FAIL (QĐ-n). The
 * last two are decided by a person after the evidence is read; the runner itself prints PASS, PASS (adapter), FAIL and
 * NOT RUN. A scenario with a screen half is `partial`: its HTTP half ran, its screen half waits for browser.cjs.
 */
const fs = require('node:fs');
const path = require('node:path');
const L = require('./lib.cjs');
const M = require('./m2-lib.cjs');

const argv = process.argv.slice(2);
const has = (flag) => argv.includes(flag);
const valueOf = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined);
const OUT_DIR = path.join(__dirname, 'ket-qua');
const PORT = Number(process.env.UAT_API_PORT || 3965);
const BASE = L.localHttp(process.env.E2E_BASE || `http://127.0.0.1:${PORT}/api/v1`, 'E2E_BASE');
const DEFAULT_DB = 'postgresql://postgres:postgres@127.0.0.1:5433/pc02_uat_so_tdc_run';
process.env.E2E_DB = process.env.E2E_DB || DEFAULT_DB;

// ── the scenarios of the matrix ─────────────────────────────────────────────────────────────────────────────────────
function loadScenarios() {
  const out = [];
  for (const root of ['uat/approved', 'uat/added']) {
    const dir = path.join(L.ROOT, root);
    if (!fs.existsSync(dir)) continue;
    for (const folder of fs.readdirSync(dir).sort()) {
      const file = path.join(dir, folder, 'uat.json');
      if (!fs.existsSync(file)) continue;
      for (const tc of JSON.parse(fs.readFileSync(file, 'utf8')).test_cases) out.push({ ...tc, folder, source: root });
    }
  }
  return out;
}

/** Why a scenario cannot be driven over HTTP in this pass. A screen scenario is `browser`; anything else needs a reason. */
const BLOCK_KEYS = ['access', 'db_assert', 'audit_assert', 'idempotency', 'perf_budget'];
const blocksOf = (tc) => BLOCK_KEYS.filter((k) => tc[k]);

/** Pure verdict of one scenario from its checks; shared by the run and by `selftest`. */
function verdict(checks, adapter, suspect) {
  if (checks.some((c) => c.status === 'FAIL')) return 'FAIL';
  if (checks.length === 0 || checks.some((c) => c.status === 'NOT RUN')) return 'NOT RUN';
  // A wrong scenario is reported as such only when every check of what the SPEC demands passed.
  if (suspect) return 'NGHI SAI KỊCH BẢN';
  return adapter ? 'PASS (adapter)' : 'PASS';
}
/** Pure exit code of a whole run: 0 cases run is a failure, as is any FAIL. */
function exitCode(results) {
  const ran = results.filter((r) => r.http && r.http !== 'NOT RUN');
  if (ran.length === 0) return 1;
  return results.some((r) => r.http === 'FAIL') ? 1 : 0;
}

if (argv[0] === 'selftest') {
  const ok = (v, name) => {
    console.log(`${v ? 'ok  ' : 'FAIL'} ${name}`);
    if (!v) process.exitCode = 1;
  };
  const pass = { status: 'PASS' };
  const fail = { status: 'FAIL' };
  ok(verdict([pass, pass], null) === 'PASS', 'all checks pass -> PASS');
  ok(verdict([pass, pass], 'read from the database') === 'PASS (adapter)', 'adapter note -> PASS (adapter)');
  ok(verdict([pass, fail], null) === 'FAIL', 'one failed check -> FAIL');
  ok(verdict([pass, pass], null, 'contradicts the SPEC') === 'NGHI SAI KỊCH BẢN', 'a suspect scenario whose checks pass -> NGHI SAI KỊCH BẢN');
  ok(verdict([pass, fail], null, 'contradicts the SPEC') === 'FAIL', 'a suspect scenario still goes red');
  ok(verdict([pass, { status: 'NOT RUN' }], null) === 'NOT RUN', 'an unrun step is never a pass');
  ok(verdict([], null) === 'NOT RUN', 'no check -> NOT RUN');
  ok(exitCode([]) === 1, '0 cases run -> exit 1');
  ok(exitCode([{ http: 'NOT RUN' }]) === 1, 'only NOT RUN cases -> exit 1');
  ok(exitCode([{ http: 'PASS' }, { http: 'FAIL' }]) === 1, 'a FAIL -> exit 1');
  ok(exitCode([{ http: 'PASS' }, { http: 'PASS (adapter)' }]) === 0, 'PASS and PASS (adapter) -> exit 0');
  ok(exitCode([{ http: 'PASS' }, { http: null, deferred: 'browser' }]) === 0, 'a deferred case does not count as run nor as failed');
  process.exit(process.exitCode ?? 0);
}


/** The values the matrix held before this milestone (the baseline run of docs/spec/baseline.md), by id. */
const BASELINE_CELLS = JSON.parse(fs.readFileSync(path.join(__dirname, 'm2-baseline-cells.json'), 'utf8'));

/** The ids browser-m2.cjs has screen results for: their cells are composed by its `--merge-coverage`, not here. */
function screenResultIds() {
  if (!fs.existsSync(OUT_DIR)) return new Set();
  const files = fs.readdirSync(OUT_DIR).filter((name) => /^resultats-browser.*\.json$/.test(name));
  return new Set(files.flatMap((name) => JSON.parse(fs.readFileSync(path.join(OUT_DIR, name), 'utf8')).results.map((r) => r.id)));
}

/** The "Kết quả" cell of a row after this pass; the baseline value is kept after " · cơ sở: ". */
function resultCell(row, previous) {
  let now;
  if (row.class === 'run') {
    const partial = (row.partial ? '; màn hình chờ browser.cjs' : '') + (row.gap ? `; bước chưa chạy: ${row.gap}` : '');
    // The decision of a non-PASS row (PROGRESS.md "Quyết định thay blocker"), when one is recorded for it.
    const decision = row.decision ? ` (${row.decision})` : '';
    if (row.http === 'FAIL') now = `FAIL${decision || ' (QĐ-n)'}${partial}`;
    else if (row.http === 'NOT RUN') now = `KHÔNG CHẠY (HTTP${partial})${decision}`;
    else now = row.partial || row.gap ? `HTTP ${row.http}${decision}${partial}` : `${row.http}${decision}`;
  } else if (row.class === 'deferred-to-browser') now = 'chưa chạy (chờ browser.cjs)';
  else if (row.class === 'not-runnable') now = 'chưa chạy (không chạy được qua HTTP: xem ket-qua/classification.json)';
  else return previous;
  const base = BASELINE_CELLS[row.id];
  const kept = base ? ` · cơ sở: ${base}` : '';
  return `${now}${kept}`;
}

/** Writes the results into UAT-COVERAGE.md (column 5 of the rows SDC-nn-nn). Everything else of the file is kept. */
function writeCoverage(rows, stampText) {
  const file = path.join(L.ROOT, 'UAT-COVERAGE.md');
  const raw = fs.readFileSync(file, 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const byId = new Map(rows.map((r) => [r.id, r]));
  const onScreen = screenResultIds();
  let touched = 0;
  const out = raw.split(/\r?\n/).map((line) => {
    const m = /^\| (SDC-\d\d-\d\d) \| /.exec(line);
    if (!m || !byId.has(m[1]) || onScreen.has(m[1])) return line;
    const cells = line.replace(/^\| /, '').replace(/ \|$/, '').split(' | ');
    if (cells.length !== 6) return line;
    const row = byId.get(m[1]);
    const next = resultCell(row, cells[4]);
    if (next === cells[4]) return line;
    cells[4] = next;
    touched += 1;
    return `| ${cells.join(' | ')} |`;
  });
  fs.writeFileSync(file, out.join(eol));
  console.log(`UAT-COVERAGE.md: ${touched} result cells written (${stampText})`);
}

/**
 * Results of ids the milestone-1 runner drives (workflow.cjs / after.cjs), written by m2-external.cjs. They count only
 * while the product code is the one they ran on.
 */
function externalResults() {
  const file = path.join(OUT_DIR, 'external.json');
  if (!fs.existsSync(file)) return {};
  const external = JSON.parse(fs.readFileSync(file, 'utf8'));
  const changed = require('./m2-external.cjs').productChangedSince(external.sha);
  if (changed.length) {
    console.log(`external.json ran on ${external.sha}; product code changed since (${changed.slice(0, 3).join(', ')}): not counted, run it again`);
    return {};
  }
  return Object.fromEntries(Object.entries(external.results).map(([id, r]) => [id, { ...r, sha: external.sha, database: external.database }]));
}
/** id -> QĐ-n of PROGRESS.md for every result that is not a plain PASS; "adapter" is the one of the adapter practice. */
const DECISIONS = JSON.parse(fs.readFileSync(path.join(__dirname, 'm2-decisions.json'), 'utf8'));

const H = require('./m2-handlers.cjs');

(async () => {
  const scenarios = loadScenarios();
  const byId = new Map(scenarios.map((tc) => [tc.tc_id, tc]));
  const examples = H.EXAMPLES;
  /** The class of every id of the matrix BEFORE anything runs; nothing may disappear silently. */
  const plan = [];
  for (const tc of scenarios) {
    const handler = H.SCENARIOS[tc.tc_id];
    const blocks = blocksOf(tc);
    let mode;
    let reason = null;
    if (H.NOT_RUNNABLE[tc.tc_id]) {
      mode = 'not-runnable';
      reason = H.NOT_RUNNABLE[tc.tc_id];
    } else if (handler) mode = 'http';
    else if (blocks.length) mode = 'http';
    else if (tc.platform === 'web') {
      mode = 'browser';
      reason = 'the steps are made on screens (no HTTP-testable claim of its own)';
    } else {
      mode = 'not-runnable';
      reason = 'no HTTP driver written in this pass for this api / cli scenario';
    }
    plan.push({ id: tc.tc_id, kind: 'scenario', title: tc.title, platform: tc.platform, folder: tc.folder, mode, reason, blocks, screenHalf: tc.platform === 'web' });
  }
  for (const ex of examples) {
    plan.push({ id: ex.id, kind: 'example', title: ex.title, platform: 'api', folder: 'SPEC 11', mode: ex.notRunnable ? 'not-runnable' : 'http', reason: ex.notRunnable ?? null, blocks: [], screenHalf: !!ex.screenHalf, covers: ex.covers });
  }
  plan.push({ id: 'REL-RULE', kind: 'release', title: 'Release preparation of the rule version with the two new actions (runbook so-tdc-phat-hanh-quy-tac.md)', platform: 'api', folder: 'runbook', mode: 'http', reason: null, blocks: [], screenHalf: false });

  const only = (valueOf('--only') || '').split(',').map((x) => x.trim()).filter(Boolean);
  const counts = (list) => list.reduce((n, p) => ({ ...n, [p.mode]: (n[p.mode] ?? 0) + 1 }), {});
  console.log(`matrix: ${scenarios.length} scenarios + ${examples.length} examples + 1 release step = ${plan.length} ids; plan ${JSON.stringify(counts(plan))}`);
  if (has('--list')) {
    for (const p of plan) console.log(`${p.id.padEnd(10)} ${p.mode.padEnd(13)} ${(p.reason ?? '').slice(0, 100)}`);
    return;
  }

  // ── database, server, session ─────────────────────────────────────────────────────────────────────────────────
  const db = L.database();
  let server = null;
  if (!(await M.healthy(BASE))) {
    console.log(`no backend on ${BASE}: starting one on ${db.name} with the clock on ${M.STANDARD_NOW}`);
    server = await M.startServer(db, new URL(BASE).port, path.join(L.OUT, '../m2-http/server.log'));
  }
  const ctx = await M.open(BASE);
  ctx.labels = {};
  ctx.cleanups = [];
  ctx.res = M.makeResolver(ctx);
  const clockDay = ctx.now ? L.vnDay(ctx.now) : null;
  console.log(`database ${ctx.db.name}; server clock ${ctx.now ? new Date(ctx.now).toISOString() : 'unknown'} (Viet Nam day ${clockDay}); ${ctx.authz ? `permissions: ${ctx.authz}` : 'permissions: ENFORCE with the starter templates'}`);
  ctx.clockOk = clockDay === '2026-12-11';
  const results = [];
  try {
    await H.prepareBase(ctx);
    if (has('--seeded-fault')) await H.seedFault(ctx);

    const record = async (item, body) => {
      if (only.length && !only.includes(item.id)) return;
      console.log(`-- ${item.id} ${item.title.slice(0, 110)}`);
      const checks = [];
      const adapters = new Set();
      let partial = null;
      let gap = null;
      let suspect = null;
      const short = (v) => String(typeof v === 'string' ? v : (JSON.stringify(v) ?? v)).slice(0, 500);
      const s = {
        id: item.id,
        check(name, ok, detail) {
          checks.push({ name, status: ok ? 'PASS' : 'FAIL', detail: ok ? undefined : short(detail) });
          console.log(`    ${ok ? 'ok  ' : 'FAIL'} ${name}${ok || detail === undefined ? '' : `\n         -> ${short(detail)}`}`);
          return !!ok;
        },
        notRun(name, why) {
          checks.push({ name, status: 'NOT RUN', detail: why });
          console.log(`    n/r  ${name}\n         -> ${why}`);
        },
        adapter(why) {
          adapters.add(why);
        },
        /** The approved scenario itself contradicts the SPEC (protocol section 9); it still goes red on a failed check. */
        suspect(why) {
          suspect = why;
        },
        /** The scenario has a half that only a screen can show; the HTTP half is all this run can say. */
        partial(why) {
          partial = why;
        },
        /** A step that is NOT a screen and was not driven: the result of the scenario must say so. */
        gap(why) {
          gap = why;
        },
      };
      ctx.labels = {};
      try {
        await body(s);
      } catch (err) {
        if (err instanceof M.Unresolved) s.notRun('the fixture of the scenario', `cannot resolve ${err.message}`);
        else s.check('the script ran to its end', false, String(err?.stack ?? err).split('\n').slice(0, 3).join(' | '));
      }
      const adapter = adapters.size ? [...adapters].join('; ') : null;
      const status = verdict(checks, adapter, suspect);
      const entry = { id: item.id, kind: item.kind, title: item.title, http: status, adapter: adapter ?? undefined, suspect: suspect ?? undefined, gap: gap ?? undefined, partial: partial ?? (item.screenHalf ? 'the screen half is for browser.cjs' : undefined), checks };
      results.push(entry);
      console.log(`${status.padEnd(14)} ${item.id}${entry.partial ? '   (screen half pending)' : ''}\n`);
      // the access table must not fire the next call at a throttled server
      await L.sleep(40);
    };

    for (const item of plan) {
      if (item.mode !== 'http') continue;
      if (item.kind === 'scenario') {
        const tc = byId.get(item.id);
        await record(item, async (s) => {
          const handler = H.SCENARIOS[item.id];
          if (handler?.needsClock && !ctx.clockOk) return s.notRun('server clock', `the scenario needs the server on 2026-12-11; this server is on ${clockDay}`);
          if (handler?.prep) ctx.labels = (await handler.prep(ctx, s)) ?? {};
          if (handler?.run) await handler.run(s, ctx, tc);
          if (handler?.partial) s.partial(handler.partial);
          if (handler?.gap) s.gap(handler.gap);
          const withBlocks = !(handler && handler.skipBlocks);
          if (withBlocks) {
            if (tc.access) await M.runAccess(s, ctx, tc, tc.access);
            if (tc.db_assert && !(handler && handler.skip?.includes('db_assert'))) await M.runDbAssert(s, ctx, tc.db_assert);
            if (tc.audit_assert) await M.runAuditAssert(s, ctx, tc.audit_assert);
            for (const key of ['idempotency', 'perf_budget']) if (tc[key] && !(handler && handler.runs?.includes(key))) s.notRun(`${key} block`, H.BLOCK_NOT_RUN[key]);
          }
          if (!handler && !tc.access && !tc.db_assert && !tc.audit_assert) s.notRun('the scenario', 'nothing to run over HTTP');
          if (handler?.after) await handler.after(ctx);
        });
      } else if (item.kind === 'example') {
        const ex = examples.find((e) => e.id === item.id);
        await record(item, async (s) => {
          if (ex.needsClock && !ctx.clockOk) return s.notRun('server clock', `the example needs the server on 2026-12-11; this server is on ${clockDay}`);
          await ex.run(s, ctx);
        });
      } else {
        await record(item, (s) => H.releaseRule(s, ctx));
      }
    }
  } finally {
    for (const stop of ctx.cleanups) stop();
    await H.undoFault(ctx).catch(() => {});
    await ctx.pg.end().catch(() => {});
    if (server) server.stop();
  }

  if (!only.length && !has('--seeded-fault')) {
    for (const [id, e] of Object.entries(externalResults())) {
      const note = `run by the milestone-1 runner (${e.by}) on ${e.database} at ${e.sha}`;
      const own = results.find((r) => r.id === id);
      const item = plan.find((p) => p.id === id);
      if (own && own.gap && e.http.startsWith('PASS') && own.http.startsWith('PASS')) {
        own.adapter = [own.adapter, `the step this runner does not drive (${own.gap}) is ${note}`].filter(Boolean).join('; ');
        own.http = 'PASS (adapter)';
        delete own.gap;
      } else if (!own && item?.mode === 'not-runnable') {
        results.push({ id, kind: item.kind, title: item.title, http: e.http, adapter: note, checks: e.checks, partial: item.screenHalf ? 'the screen half is for browser.cjs' : undefined });
      }
    }
  }

  // ── every id of the matrix gets a class; nothing disappears silently ────────────────────────────────────────────────
  const ranIds = new Set(results.map((r) => r.id));
  const full = !only.length;
  const rows = plan.map((p) => {
    const r = results.find((x) => x.id === p.id);
    if (r) return { id: p.id, kind: p.kind, class: 'run', http: r.http, partial: r.partial, adapter: r.adapter, gap: r.gap, decision: DECISIONS[p.id] ?? (r.http === 'PASS (adapter)' ? DECISIONS.adapter : undefined), reason: null };
    if (!full) return { id: p.id, kind: p.kind, class: 'skipped-by-only', reason: '--only' };
    if (p.mode === 'browser') return { id: p.id, kind: p.kind, class: 'deferred-to-browser', reason: p.reason };
    return { id: p.id, kind: p.kind, class: 'not-runnable', reason: p.reason ?? 'a blocks-only scenario produced no result' };
  });
  const tally = {};
  for (const r of rows) {
    const k = r.class === 'run' ? `run: ${r.http}${r.partial ? ' (screen half pending)' : ''}` : r.class;
    tally[k] = (tally[k] ?? 0) + 1;
  }
  console.log('\n=== every id of the matrix ===');
  console.log(JSON.stringify(tally, null, 1));
  const code = exitCode(results);
  if (full && !has('--seeded-fault')) {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const stamp = new Date().toISOString();
    fs.writeFileSync(path.join(OUT_DIR, 'resultats-http.json'), JSON.stringify({ at: stamp, base: BASE, database: ctx.db.name, serverClock: ctx.now ? new Date(ctx.now).toISOString() : null, tally, results }, null, 1));
    fs.writeFileSync(path.join(OUT_DIR, 'classification.json'), JSON.stringify({ at: stamp, rows }, null, 1));
    const todo = plan.filter((p) => p.mode === 'browser' || (results.find((r) => r.id === p.id)?.partial));
    fs.writeFileSync(
      path.join(OUT_DIR, 'browser-todo.json'),
      JSON.stringify(
        {
          at: stamp,
          note: 'ids whose screen steps are for browser.cjs; "httpDone" ids already had their HTTP half run (resultats-http.json)',
          ids: todo.map((p) => ({ id: p.id, title: p.title, reason: p.reason ?? results.find((r) => r.id === p.id)?.partial, httpDone: ranIds.has(p.id) })),
        },
        null,
        1,
      ),
    );
    if (has('--write-coverage')) writeCoverage(rows, stamp);
    console.log(`written: ${path.join(OUT_DIR, 'resultats-http.json')}, classification.json, browser-todo.json (${todo.length} ids)`);
  }
  if (!results.length) console.error('0 cases ran: exit 1');
  process.exitCode = code;
})().catch((err) => {
  console.error(`workflow-m2 stopped: ${String(err?.stack ?? err).split('\n').slice(0, 6).join('\n')}`);
  process.exit(1);
});

module.exports = { verdict, exitCode };
