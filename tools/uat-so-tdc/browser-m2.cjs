/**
 * Milestone 2 UAT of the suspension register, SCREEN half (Task 106): Chromium against a real local backend and the web
 * dev server. It runs the ids of `ket-qua/browser-todo.json` (written by the HTTP runner `workflow-m2.cjs`) with the
 * handlers of the modules in `browser-m2/`.
 *
 *   node tools/uat-so-tdc/browser-m2.cjs --recreate            build the run database, then run every written scenario
 *   node tools/uat-so-tdc/browser-m2.cjs --group 01,02         only the ids of these modules (g01, g02)
 *   node tools/uat-so-tdc/browser-m2.cjs --only SDC-01-04      only these ids
 *   node tools/uat-so-tdc/browser-m2.cjs --list                only say which id is run / not runnable / not written
 *   node tools/uat-so-tdc/browser-m2.cjs --seeded-fault        break one fact first (per module): the run MUST exit 1
 *   node tools/uat-so-tdc/browser-m2.cjs --merge-coverage      write UAT-COVERAGE.md from the saved results, run nothing
 *   node tools/uat-so-tdc/browser-m2.cjs serve                 keep the two servers up for later runs (Ctrl+C stops)
 *   --no-coverage   leave UAT-COVERAGE.md alone      --headed   show the browser
 *
 * PLUGIN CONTRACT — one module per scenario group, `browser-m2/gNN*.cjs`:
 *
 *   module.exports = {
 *     SCENARIOS: {
 *       'SDC-nn-nn': {
 *         run: async (s, ctx) => { ... },   // required
 *         qd: 'QĐ-12',                      // the decision of PROGRESS.md named in the matrix when the result is not PASS
 *         last: true,                       // runs after the others (it adds a lot of data)
 *         coversHttpGap: true,              // this run drives the step the HTTP run reported as not driven
 *       },
 *     },
 *     NOT_RUNNABLE: { 'SDC-nn-nn': 'why no screen run can say anything about it' },
 *     PREPARE: async (ctx) => {},           // optional, once before the module's first scenario; must be idempotent
 *     SEEDED_FAULT: { break: async (ctx) => {}, restore: async (ctx) => {} },  // optional
 *   };
 *
 *   s.check(name, ok, detail)   one claim of the scenario; detail is printed when it fails
 *   s.notRun(name, why)         a claim nobody looked at (never a pass)
 *   s.adapter(why)              a step the text makes on a screen was made another way
 *   s.suspect(name, why)        the scenario text looks wrong (NGHI SAI KỊCH BẢN); say why, record it in docs/decisions.md
 *   s.note(text)                what a real user would stumble over (goes to the report, changes no verdict)
 *
 *   ctx.page(label, opts)       a signed-in page of cb1, tt1, ...; closed by the runner, photographed when a check failed
 *   ctx.pg, ctx.q, ctx.call, ctx.tk, ctx.client, ctx.accounts, ctx.db   as m2-lib.cjs#open
 *   ctx.ui                      browser-m2-lib.cjs: goList, goEntry, goNew, table, total, allRows, pick, pickTyped,
 *                               download, readWorkbook, shows, textOf, tid, uniq, fixture(ctx, write), S (sample.cjs)
 *
 * A page error or a 5xx answer fails the scenario. Exit code: 1 on a FAIL or when no case ran; 2 on a refusal.
 */
const fs = require('node:fs');
const path = require('node:path');
const U = require('./browser-m2-lib.cjs');

const { L, M } = U;
const argv = process.argv.slice(2);
const has = (flag) => argv.includes(flag);
const listOf = (flag) => (argv.includes(flag) ? String(argv[argv.indexOf(flag) + 1] ?? '').split(',').map((x) => x.trim()).filter(Boolean) : []);

const OUT_DIR = path.join(__dirname, 'ket-qua');
const MODULES = path.join(__dirname, 'browser-m2');
const groupOf = (id) => `g${/^SDC-(\d\d)-/.exec(id)?.[1] ?? '00'}`;
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
const resultFile = (group) => path.join(OUT_DIR, `resultats-browser-${group}.json`);

function loadModules() {
  if (!fs.existsSync(MODULES)) return [];
  return fs
    .readdirSync(MODULES)
    .filter((f) => /^g\d\d.*\.cjs$/.test(f))
    .sort()
    .map((file) => ({ file, group: file.slice(0, 3), ...require(path.join(MODULES, file)) }));
}

/** PASS only when something was checked, nothing failed, nothing was left unlooked at. */
function verdict(checks, adapter) {
  if (checks.some((c) => c.status === 'FAIL')) return 'FAIL';
  if (!checks.length || checks.some((c) => c.status === 'NOT RUN')) return 'NOT RUN';
  if (checks.some((c) => c.status === 'SUSPECT')) return 'NGHI SAI KỊCH BẢN';
  return adapter ? 'PASS (adapter)' : 'PASS';
}

// ── UAT-COVERAGE.md ─────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * The "Kết quả" cell of a row, from the HTTP result (resultats-http.json) and the screen result; the value of the
 * baseline run stays after " · cơ sở: ". A non-PASS row names its decision.
 */
function resultCell(previous, screen, http) {
  const at = previous.indexOf(' · cơ sở: ');
  const kept = at >= 0 ? previous.slice(at) : '';
  const qd = screen.qd ?? /QĐ-\d+/.exec(previous)?.[0] ?? 'QĐ-n';
  const short = (text) => String(text).replace(/\|/g, '/').replace(/\s+/g, ' ').slice(0, 110);
  const httpRan = http && http.http !== 'NOT RUN' ? http.http : null;
  let now;
  if (screen.status === 'FAIL' || http?.http === 'FAIL') now = `FAIL (${qd})`;
  else if (screen.status === 'NGHI SAI KỊCH BẢN') now = `NGHI SAI KỊCH BẢN (${qd})`;
  else if (screen.status === 'NOT RUN' || screen.status === 'NOT RUNNABLE') {
    const why = `màn hình chưa chạy (${qd}: ${short(screen.reason ?? 'xem resultats-browser')})`;
    now = httpRan ? `HTTP ${httpRan}; ${why}` : `chưa chạy; ${why}`;
  } else {
    const adapter = screen.status === 'PASS (adapter)' || httpRan === 'PASS (adapter)';
    now = adapter ? 'PASS (adapter)' : 'PASS';
    if (http?.http === 'NOT RUN') now = `màn hình ${screen.status}; HTTP không chạy (${qd})`;
    else if (http?.gap && !screen.coversHttpGap) now += `; bước chưa chạy (HTTP): ${short(http.gap)}`;
  }
  return `${now}${kept}`;
}

/** Writes the cells of the rows named in `screenResults` only; the rest of the file is kept byte for byte. */
async function writeCoverage(screenResults) {
  if (!screenResults.length) return;
  const file = path.join(L.ROOT, 'UAT-COVERAGE.md');
  const lock = `${file}.lock`;
  let handle = null;
  for (let i = 0; i < 100 && handle === null; i += 1) {
    try {
      handle = fs.openSync(lock, 'wx');
    } catch {
      await L.sleep(200);
    }
  }
  if (handle === null) throw new Error(`${lock} is held by another run; delete it if no run is writing`);
  try {
    const httpFile = path.join(OUT_DIR, 'resultats-http.json');
    // A case run again on its own replaces its entry of the full run: the partial runs are kept in their own file.
    const rerunFile = path.join(OUT_DIR, 'resultats-http-rerun.json');
    const http = new Map([httpFile, rerunFile].flatMap((source) => (fs.existsSync(source) ? readJson(source).results : [])).map((r) => [r.id, r]));
    const byId = new Map(screenResults.map((r) => [r.id, r]));
    const raw = fs.readFileSync(file, 'utf8');
    const eol = raw.includes('\r\n') ? '\r\n' : '\n';
    let touched = 0;
    const out = raw.split(/\r?\n/).map((line) => {
      const id = /^\| (SDC-\d\d-\d\d) \| /.exec(line)?.[1];
      if (!id || !byId.has(id)) return line;
      const cells = line.replace(/^\| /, '').replace(/ \|$/, '').split(' | ');
      if (cells.length !== 6) return line;
      const next = resultCell(cells[4], byId.get(id), http.get(id));
      if (next === cells[4]) return line;
      cells[4] = next;
      touched += 1;
      return `| ${cells.join(' | ')} |`;
    });
    fs.writeFileSync(file, out.join(eol));
    console.log(`UAT-COVERAGE.md: ${touched} result cells written`);
  } finally {
    fs.closeSync(handle);
    fs.unlinkSync(lock);
  }
}

/** Keeps one result per id in the file of its group: a run of a few ids does not forget the others. */
function saveResults(results, database) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const group of [...new Set(results.map((r) => groupOf(r.id)))]) {
    const file = resultFile(group);
    const before = fs.existsSync(file) ? readJson(file).results : [];
    const merged = new Map([...before, ...results.filter((r) => groupOf(r.id) === group)].map((r) => [r.id, r]));
    const list = [...merged.values()].sort((a, b) => a.id.localeCompare(b.id));
    const count = list.reduce((n, r) => ({ ...n, [r.status]: (n[r.status] ?? 0) + 1 }), {});
    fs.writeFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), group, database, count, results: list }, null, 1)}\n`);
    console.log(`written: ${file} ${JSON.stringify(count)}`);
  }
}

(async () => {
  const todoFile = path.join(OUT_DIR, 'browser-todo.json');
  if (!fs.existsSync(todoFile)) L.refuse('ket-qua/browser-todo.json is missing: run workflow-m2.cjs first');
  const todo = readJson(todoFile).ids;
  const modules = loadModules();
  const handlers = new Map();
  const notRunnable = new Map();
  for (const module of modules) {
    for (const [id, handler] of Object.entries(module.SCENARIOS ?? {})) handlers.set(id, { ...handler, module });
    for (const [id, why] of Object.entries(module.NOT_RUNNABLE ?? {})) notRunnable.set(id, { why, module });
  }

  const only = listOf('--only');
  const groups = listOf('--group').map((g) => `g${g.replace(/^g/, '').padStart(2, '0')}`);
  const selected = (id) => (!only.length || only.includes(id)) && (!groups.length || groups.includes(groupOf(id)));
  const kind = (id) => (notRunnable.has(id) ? 'not-runnable' : handlers.has(id) ? 'run' : 'not-yet-written');
  const plan = todo.map((t) => ({ ...t, kind: kind(t.id), selected: selected(t.id) }));
  const known = new Set(todo.map((t) => t.id));
  for (const id of [...handlers.keys(), ...notRunnable.keys()]) if (!known.has(id)) console.log(`WARNING: ${id} has a handler but is not in browser-todo.json`);

  const tally = plan.reduce((n, p) => ({ ...n, [p.kind]: (n[p.kind] ?? 0) + 1 }), {});
  console.log(`browser-todo: ${todo.length} ids ${JSON.stringify(tally)}; selected ${plan.filter((p) => p.selected).length}`);
  for (const k of ['run', 'not-runnable', 'not-yet-written']) {
    const ids = plan.filter((p) => p.kind === k).map((p) => p.id);
    console.log(`  ${k} (${ids.length}): ${ids.join(' ') || '-'}`);
  }
  if (has('--list')) return;

  if (has('--merge-coverage')) {
    const saved = fs.readdirSync(OUT_DIR).filter((f) => /^resultats-browser-g\d\d\.json$/.test(f)).flatMap((f) => readJson(path.join(OUT_DIR, f)).results);
    return writeCoverage(saved.filter((r) => selected(r.id)));
  }

  const db = L.database();
  if (has('--recreate')) {
    if (await M.healthy(U.BASE)) L.refuse(`a server answers on ${U.BASE}: stop it before --recreate`);
    await U.buildDatabase();
  } else if (!(await U.exists(db))) await U.buildDatabase();

  const servers = await U.ensureServers();
  if (argv[0] === 'serve') {
    console.log('servers are up; Ctrl+C stops them');
    process.on('SIGINT', () => servers.stop().then(() => process.exit(0)));
    return new Promise(() => {});
  }

  fs.mkdirSync(U.SHOTS, { recursive: true });
  const ctx = await M.open(U.BASE);
  ctx.ui = U;
  if (ctx.authz) console.log(`permissions: ${ctx.authz}`);
  const clockDay = ctx.now ? L.vnDay(ctx.now) : null;
  if (clockDay !== '2026-12-11') console.log(`WARNING: the server clock is on ${clockDay}, not on the standard date 2026-12-11`);
  const browser = await U.launch(has('--headed'));
  const results = [];
  const broken = [];
  const prepared = new Set();
  let code = 0;
  try {
    const chosen = plan.filter((p) => p.selected && p.kind !== 'not-yet-written');
    chosen.sort((a, b) => Number(!!handlers.get(a.id)?.last) - Number(!!handlers.get(b.id)?.last) || a.id.localeCompare(b.id));
    if (has('--seeded-fault')) {
      for (const module of new Set(chosen.map((p) => (handlers.get(p.id) ?? notRunnable.get(p.id)).module))) {
        if (!module.SEEDED_FAULT) continue;
        await module.SEEDED_FAULT.break(ctx);
        broken.push(module);
        console.log(`SEEDED FAULT of ${module.file} is in place; the run must end red`);
      }
      if (!broken.length) L.refuse('no selected module declares a seeded fault');
    }
    for (const item of chosen) {
      if (item.kind === 'not-runnable') {
        const { why } = notRunnable.get(item.id);
        results.push({ id: item.id, title: item.title, status: 'NOT RUNNABLE', reason: why, checks: [], notes: [], at: new Date().toISOString() });
        console.log(`NOT RUNNABLE   ${item.id}: ${why}`);
        continue;
      }
      const handler = handlers.get(item.id);
      console.log(`-- ${item.id} ${item.title.slice(0, 120)}`);
      const checks = [];
      const notes = [];
      let adapter = null;
      const short = (v) => String(typeof v === 'string' ? v : (JSON.stringify(v) ?? v)).slice(0, 700);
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
        suspect(name, why) {
          checks.push({ name, status: 'SUSPECT', detail: why });
          console.log(`    ???  ${name}\n         -> ${why}`);
        },
        adapter(why) {
          adapter = adapter ? `${adapter}; ${why}` : why;
        },
        note(text) {
          notes.push(text);
          console.log(`    note ${text}`);
        },
      };
      const opened = [];
      ctx.page = async (label, opts) => {
        const made = await U.signedInPage(ctx, browser, label, opts);
        await made.context.tracing.start({ screenshots: true, snapshots: true });
        opened.push(made);
        return made.page;
      };
      try {
        if (handler.module.PREPARE && !prepared.has(handler.module)) {
          await handler.module.PREPARE(ctx);
          prepared.add(handler.module);
        }
        await handler.run(s, ctx);
      } catch (err) {
        s.check('the script ran to its end', false, String(err?.stack ?? err).split('\n').slice(0, 4).join(' | '));
      }
      const problems = opened.flatMap((o) => o.page.problems);
      if (problems.length) s.check('no page error and no 5xx answer', false, problems);
      const status = verdict(checks, adapter);
      const bad = status !== 'PASS' && status !== 'PASS (adapter)';
      for (const [i, o] of opened.entries()) {
        const name = path.join(U.SHOTS, `${item.id}-${i}-${o.page.label}`);
        // The last screen of every scenario is its evidence; a scenario that is not PASS keeps the whole trace.
        await o.page.screenshot({ path: `${name}.png`, fullPage: bad }).catch(() => {});
        if (bad) {
          fs.writeFileSync(`${name}.calls.txt`, o.page.apiCalls.join('\n'));
          await o.context.tracing.stop({ path: `${name}.trace.zip` }).catch(() => {});
        } else await o.context.tracing.stop().catch(() => {});
        await o.context.close().catch(() => {});
      }
      results.push({
        id: item.id,
        title: item.title,
        status,
        adapter: adapter ?? undefined,
        qd: bad ? handler.qd : undefined,
        coversHttpGap: handler.coversHttpGap || undefined,
        reason: status === 'NOT RUN' ? checks.find((c) => c.status === 'NOT RUN')?.detail : undefined,
        checks,
        notes,
        at: new Date().toISOString(),
      });
      console.log(`${status.padEnd(14)} ${item.id}\n`);
    }
  } finally {
    for (const module of broken) await module.SEEDED_FAULT.restore(ctx).catch((e) => console.error(`restore of ${module.file} failed: ${e.message}`));
    await browser.close().catch(() => {});
    await ctx.pg.end().catch(() => {});
    await servers.stop();
  }

  const count = results.reduce((n, r) => ({ ...n, [r.status]: (n[r.status] ?? 0) + 1 }), {});
  const missing = plan.filter((p) => p.selected && p.kind === 'not-yet-written').length;
  const ran = results.filter((r) => r.status !== 'NOT RUNNABLE' && r.checks.some((c) => c.status === 'PASS' || c.status === 'FAIL')).length;
  console.log(`=== ${ran} cases ran; ${JSON.stringify(count)}; ${missing} selected ids not yet written ===`);
  if (results.some((r) => r.status === 'FAIL')) code = 1;
  if (ran === 0) {
    console.error('0 cases ran: exit 1');
    code = 1;
  }
  if (has('--seeded-fault')) {
    if (!results.some((r) => r.status === 'FAIL')) {
      console.error('THE SEEDED FAULT WAS NOT DETECTED');
      code = 3;
    }
  } else {
    saveResults(results, db.name);
    if (!has('--no-coverage')) await writeCoverage(results);
  }
  process.exitCode = code;
})().catch((err) => {
  console.error(`browser-m2 stopped: ${String(err?.stack ?? err).split('\n').slice(0, 8).join('\n')}`);
  process.exit(1);
});
