/**
 * Collects the results of the ids of milestone 2 that the milestone-1 runner drives into ket-qua/external.json, so that
 * workflow-m2.cjs can count them.
 *
 *   node tools/uat-so-tdc/m2-external.cjs <folder with results-workflow.json and baseline-after/results/>
 *
 * The folder is a copy of the evidence of one run of workflow.cjs and after.cjs (.superpowers/sdd/PLAN/m1-uat/), made
 * on the commit that is HEAD when this script runs. An id of after.cjs counts only when it passed AND its snapshot is the
 * same as before the change.
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const L = require('./lib.cjs');

const FROM_WORKFLOW = ['SDC-03-03', 'SDC-04-26', 'SDC-08-13', 'SDC-08-20', 'SDC-10-09', 'SDC-11-03', 'SDC-11-04', 'SDC-11-05', 'SDC-11-06', 'SDC-11-17', 'SDC-11-18'];
const FROM_AFTER = ['SDC-11-12'];
const PRODUCT = ['backend/src', 'backend/prisma', 'frontend/src'];
const isTest = (file) => /\.(spec|test)\.[tj]sx?$|__tests__|__fixtures__/.test(file);

/** Product files (not tests) that differ between `sha` and the working tree. */
function productChangedSince(sha) {
  const git = (args) => execFileSync('git', args, { cwd: L.ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
  const changed = [...git(['diff', '--name-only', sha, '--', ...PRODUCT]), ...git(['ls-files', '--others', '--exclude-standard', '--', ...PRODUCT])];
  return changed.filter((f) => !isTest(f));
}

function collect(dir) {
  const workflow = JSON.parse(fs.readFileSync(path.join(dir, 'results-workflow.json'), 'utf8'));
  const results = {};
  for (const r of workflow.results) if (FROM_WORKFLOW.includes(r.id)) results[r.id] = { http: r.status, by: 'workflow.cjs', checks: r.checks };
  const afterDir = path.join(dir, 'baseline-after/results');
  const file = fs.readdirSync(afterDir).find((n) => /^results-11-.*\.json$/.test(n));
  const after = JSON.parse(fs.readFileSync(path.join(afterDir, file), 'utf8'));
  const compare = JSON.parse(fs.readFileSync(path.join(afterDir, 'compare.json'), 'utf8'));
  return { results, after, compare, database: workflow.database, at: workflow.at };
}

module.exports = { productChangedSince, FROM_WORKFLOW, FROM_AFTER, collect };

if (require.main === module) {
  const dir = path.resolve(process.argv[2] ?? '');
  const { results, after, compare, database, at } = collect(dir);
  for (const id of FROM_AFTER) {
    const row = after.results.find((x) => x.id === id);
    if (row?.status?.startsWith('PASS') && compare[id]?.same === true) results[id] = { http: 'PASS (adapter)', by: 'after.cjs, same snapshot as before the change', checks: row.checks ?? [] };
    else console.log(`${id}: not taken (status ${row?.status}, same ${compare[id]?.same})`);
  }
  const sha = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: L.ROOT, encoding: 'utf8' }).trim();
  const out = path.join(__dirname, 'ket-qua', 'external.json');
  fs.writeFileSync(out, JSON.stringify({ sha, database, at, results }, null, 1));
  console.log(`${out}: ${Object.keys(results).length} ids at ${sha} (${Object.entries(results).map(([k, v]) => `${k} ${v.http}`).join(', ')})`);
}
