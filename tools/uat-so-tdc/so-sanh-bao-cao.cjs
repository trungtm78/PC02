/**
 * Before / after of the report numbers on ONE copy of the data (Task 102, AC-R01, AC-R05).
 *
 *   node tools/uat-so-tdc/so-sanh-bao-cao.cjs snapshot --out before.json     (server of the base commit)
 *   node tools/uat-so-tdc/so-sanh-bao-cao.cjs compare  --before before.json  (server of this branch, after the migrate and the load)
 *   node tools/uat-so-tdc/so-sanh-bao-cao.cjs selftest                       (the comparison can go red: no server needed)
 *
 * What a snapshot reads, with the same account, period and units each time:
 *   - GET /reports/tdac/vu-an and /vu-viec: the rows of "Báo cáo TĐC";
 *   - GET /reports/phu-luc-1-6/preview for Phụ lục 1 to 6, and /export for each (the status; a workbook carries a clock);
 *   - POST /reports/monthly-packages for the period, then GET /reports/monthly-packages/:id: the package as it was built
 *     (every appendix of its snapshot). Each run builds its own package; none is submitted or approved;
 *   - GET /cases/stats and /incidents/stats: the TĐC / ĐC cards of the Vụ án and Vụ việc lists.
 * `compare` takes a fresh snapshot (the same reads) and prints what differs from the saved one. The only difference that
 * may stand is the rows of the TĐC report that are grouped by reason (rows 2.n and 5.6.n of vu-an and of vu-viec, Task 98:
 * a record with two reasons now counts in each). Anything else, or a read that failed on either side, exits 1.
 * The stay register's own cards (GET /stay-register/entries/list-stats) exist only after, and are printed for the record.
 *
 * LOCAL ONLY: the server must be on http://127.0.0.1. The account comes from the environment and is never printed.
 *   CMP_BASE_URL   default http://127.0.0.1:3000/api/v1
 *   CMP_USER, CMP_PASSWORD   an account that reads cases, reports and may write a report
 *   CMP_FROM, CMP_TO         the period, default the year of today
 *   CMP_TEAM_IDS             comma list of team ids the TĐC report and the monthly package are asked for (without it an
 *                            administrator is answered for no team at all: every number is 0)
 *   CMP_MONTH                YYYY-MM of the monthly package (it must lie in one month), default the month of CMP_TO
 *   CMP_UNIT_NAME            the unit named on the monthly package, default "So sanh bao cao"
 */
const fs = require('node:fs');
const path = require('node:path');
const L = require('./lib.cjs');

/** Keys that change with the run, not with the data: ids of the rows written, clocks, versions, hashes. */
const VOLATILE = /^(id|reportId|parentId|version|createdById|submittedById|approvedById|.*At|.*Hash|hash|checksum|fingerprint)$/i;
/** What names a row of a list, so that a row added or missing is told as such, not as every row after it moved. */
const IDENTITY = ['rowKey', 'code', 'key', 'appendix', 'teamId', 'targetKey'];
/** The rows of the TĐC report grouped by reason: 2.n (new in the period) and 5.6.n (carried at the end). */
const BY_REASON_ROW = /^(2\.\d+|5\.6\.\d+)$/;

/** Flatten a JSON value to `path -> leaf`; lists of objects are keyed by what names their rows. */
function flatten(value, prefix = '', out = {}) {
  if (Array.isArray(value)) {
    const seen = new Map();
    value.forEach((item, i) => {
      let name = `#${i}`;
      if (item && typeof item === 'object') {
        const id = IDENTITY.map((k) => item[k]).find((v) => typeof v === 'string' || typeof v === 'number');
        if (id !== undefined) name = String(id);
      }
      const n = seen.get(name) ?? 0;
      seen.set(name, n + 1);
      flatten(item, `${prefix}[${n === 0 ? name : `${name}~${n}`}]`, out);
    });
    if (value.length === 0) out[`${prefix}[]`] = 'empty list';
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (VOLATILE.test(k)) continue;
      flatten(v, prefix ? `${prefix}.${k}` : k, out);
    }
  } else {
    out[prefix] = value;
  }
  return out;
}

/** Whether a path is a row of the TĐC report grouped by reason (the one difference that may stand). */
function isByReason(p) {
  const m = /^tdac\.(vu-an|vu-viec)\.rows\[([^\]~]+)/.exec(p);
  return !!m && BY_REASON_ROW.test(m[2]);
}

/** The differences between two flattened snapshots, split into the allowed group and the rest. */
function diffSnapshots(before, after) {
  const a = flatten(before);
  const b = flatten(after);
  const paths = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
  const allowed = [];
  const outside = [];
  for (const p of paths) {
    const x = Object.prototype.hasOwnProperty.call(a, p) ? a[p] : '(absent)';
    const y = Object.prototype.hasOwnProperty.call(b, p) ? b[p] : '(absent)';
    if (JSON.stringify(x) === JSON.stringify(y)) continue;
    (isByReason(p) ? allowed : outside).push({ path: p, before: x, after: y });
  }
  return { allowed, outside, compared: paths.length };
}

// ── reading the system ───────────────────────────────────────────────────────────────────────────────────────────
function settings() {
  const base = L.localHttp(process.env.CMP_BASE_URL || 'http://127.0.0.1:3000/api/v1', 'CMP_BASE_URL');
  const user = process.env.CMP_USER;
  const password = process.env.CMP_PASSWORD;
  if (!user || !password) L.refuse('CMP_USER and CMP_PASSWORD are needed (an account of the local copy)');
  const year = new Date().getFullYear();
  return {
    base,
    user,
    password,
    from: process.env.CMP_FROM || `${year}-01-01`,
    to: process.env.CMP_TO || `${year}-12-31`,
    month: process.env.CMP_MONTH || '',
    teamIds: (process.env.CMP_TEAM_IDS || '').split(',').map((x) => x.trim()).filter(Boolean),
    unit: process.env.CMP_UNIT_NAME || 'So sanh bao cao',
  };
}

/** The first and the last day of the month of the monthly package (a package lies in one month). */
function monthOf(cfg) {
  const month = cfg.month || cfg.to.slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) L.refuse('CMP_MONTH must be YYYY-MM');
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { periodStart: `${month}-01`, periodEnd: `${month}-${String(last).padStart(2, '0')}` };
}

/** One read: its status, and its body only when it answered 200 (an error body names nothing worth comparing). */
function reading(res) {
  return res.status === 200 ? L.data(res) : { unreadable: res.status };
}

async function take(cfg) {
  const client = L.api(cfg.base);
  const { token, status } = await client.login(cfg.user, cfg.password);
  if (!token) L.refuse(`the login answered ${status}; the account of the copy is not usable`);
  const get = (url) => client.call(token, 'GET', url);
  const period = `fromDate=${cfg.from}&toDate=${cfg.to}`;
  const teams = cfg.teamIds.length ? `&teamIds=${cfg.teamIds.join(',')}` : '';

  const out = { meta: { takenAt: new Date().toISOString(), base: cfg.base, from: cfg.from, to: cfg.to, month: monthOf(cfg).periodStart.slice(0, 7) }, tdac: {}, phuLuc: {}, cards: {} };
  for (const kind of ['vu-an', 'vu-viec']) out.tdac[kind] = reading(await get(`/reports/tdac/${kind}?${period}${teams}`));
  for (let loai = 1; loai <= 6; loai += 1) {
    out.phuLuc[`pl${loai}`] = {
      preview: reading(await get(`/reports/phu-luc-1-6/preview?loai=${loai}&${period}`)),
      exportStatus: (await get(`/reports/phu-luc-1-6/export?loai=${loai}&${period}`)).status,
    };
  }
  const made = await client.call(token, 'POST', '/reports/monthly-packages', {
    ...monthOf(cfg),
    unitName: cfg.unit,
    teamIds: cfg.teamIds,
  });
  const made_ = L.data(made);
  if (made.status >= 200 && made.status < 300 && made_?.id) out.monthly = reading(await get(`/reports/monthly-packages/${made_.id}`));
  else out.monthly = { unreadable: made.status, text: L.short(made.text) };
  out.cards.cases = reading(await get('/cases/stats'));
  out.cards.incidents = reading(await get('/incidents/stats'));

  // Only the new system has the registers: read for the record, outside the comparison.
  out.extra = {};
  for (const [register, recordKind] of [
    ['SUSPENSION', 'INCIDENT'],
    ['SUSPENSION', 'CASE'],
    ['DISCONTINUATION', 'CASE'],
  ]) {
    const res = await get(`/stay-register/entries/list-stats?register=${register}&recordKind=${recordKind}`);
    out.extra[`${register}/${recordKind}`] = res.status === 200 ? L.data(res)?.cards ?? L.data(res) : { status: res.status };
  }
  return out;
}

/** The reads that failed in a snapshot: a number that was not read is no evidence. */
function unreadable(snapshot) {
  const found = [];
  const walk = (v, p) => {
    if (v && typeof v === 'object') {
      if (!Array.isArray(v) && 'unreadable' in v) found.push(`${p} -> ${v.unreadable}`);
      else for (const [k, x] of Object.entries(v)) if (p !== 'extra' && p !== 'meta') walk(x, p ? `${p}.${k}` : k);
    }
  };
  walk({ tdac: snapshot.tdac, phuLuc: snapshot.phuLuc, monthly: snapshot.monthly, cards: snapshot.cards }, '');
  for (const [k, v] of Object.entries(snapshot.phuLuc ?? {})) if (v.exportStatus !== 200) found.push(`phuLuc.${k}.export -> ${v.exportStatus}`);
  return found;
}

const show = (v) => (typeof v === 'string' ? v : JSON.stringify(v));

function report(before, after) {
  const failed = [...unreadable(before).map((x) => `before: ${x}`), ...unreadable(after).map((x) => `after: ${x}`)];
  const { allowed, outside, compared } = diffSnapshots(stripExtra(before), stripExtra(after));
  console.log(`compared ${compared} values (period ${after.meta.from} .. ${after.meta.to}, monthly package ${after.meta.month})`);
  console.log(`\nALLOWED, by reason (rows 2.n and 5.6.n of the TĐC report, Task 98): ${allowed.length}`);
  for (const d of allowed) console.log(`  ${d.path}: ${show(d.before)} -> ${show(d.after)}`);
  console.log(`\nOUTSIDE the by-reason group: ${outside.length}`);
  for (const d of outside) console.log(`  ${d.path}: ${show(d.before)} -> ${show(d.after)}`);
  console.log(`\nREADS THAT FAILED: ${failed.length}`);
  for (const f of failed) console.log(`  ${f}`);
  console.log('\nThe registers\' own cards (after only, for the record):');
  for (const [k, v] of Object.entries(after.extra ?? {})) console.log(`  ${k}: ${show(v)}`);
  return outside.length === 0 && failed.length === 0 ? 0 : 1;
}

const stripExtra = ({ extra, meta, ...rest }) => rest;

// ── the comparison can go red ─────────────────────────────────────────────────────────────────────────────────
function selftest() {
  const row = (rowKey, total) => ({ rowKey, total, byTeam: [{ teamId: 't1', value: total }] });
  const snap = (rows, cards = { total: 5 }, at = 'x') => ({
    tdac: { 'vu-an': { rows, generatedAt: at, fromDate: '2026-01-01' }, 'vu-viec': { rows: [row('1', 1)] } },
    phuLuc: {},
    cards: { cases: cards },
  });
  const base = snap([row('1', 10), row('2.1', 3), row('5.6.2', 4)]);
  const same = diffSnapshots(base, snap([row('1', 10), row('2.1', 3), row('5.6.2', 4)], { total: 5 }, 'later'));
  const reason = diffSnapshots(base, snap([row('1', 10), row('2.1', 4), row('5.6.2', 5)]));
  const parent = diffSnapshots(base, snap([row('1', 11), row('2.1', 3), row('5.6.2', 4)]));
  const card = diffSnapshots(base, snap([row('1', 10), row('2.1', 3), row('5.6.2', 4)], { total: 6 }));
  const missing = diffSnapshots(base, snap([row('1', 10), row('2.1', 3)]));
  const checks = [
    ['an unchanged snapshot (a clock moved) has no difference', same.allowed.length + same.outside.length === 0],
    ['a changed by-reason row is allowed', reason.allowed.length === 4 && reason.outside.length === 0],
    ['a changed parent row 1 is outside', parent.outside.length > 0 && parent.outside.some((d) => d.path.includes('[1]'))],
    ['a changed card is outside', card.outside.length === 1],
    ['a row that went missing is told as absent', missing.allowed.some((d) => d.after === '(absent)')],
    ['the unreadable reads are found', unreadable({ tdac: { 'vu-an': { unreadable: 500 } }, phuLuc: {}, cards: {} }).length === 1],
  ];
  let red = 0;
  for (const [name, ok] of checks) {
    console.log(`${ok ? 'ok ' : 'RED'} ${name}`);
    if (!ok) red += 1;
  }
  return red === 0 ? 0 : 1;
}

function option(name) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
}

(async () => {
  const command = process.argv[2];
  if (command === 'selftest') process.exit(selftest());
  if (command === 'snapshot') {
    const file = path.resolve(option('--out') || L.refuse('--out <file> is needed'));
    const snap = await take(settings());
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(snap, null, 1));
    const failed = unreadable(snap);
    console.log(`snapshot written: ${file}`);
    for (const f of failed) console.log(`  UNREADABLE ${f}`);
    process.exit(failed.length === 0 ? 0 : 1);
  }
  if (command === 'compare') {
    const file = path.resolve(option('--before') || L.refuse('--before <file> is needed'));
    const before = JSON.parse(fs.readFileSync(file, 'utf8'));
    const cfg = settings();
    cfg.from = process.env.CMP_FROM || before.meta.from;
    cfg.to = process.env.CMP_TO || before.meta.to;
    cfg.month = process.env.CMP_MONTH || before.meta.month;
    const after = await take(cfg);
    const out = option('--out');
    if (out) fs.writeFileSync(path.resolve(out), JSON.stringify(after, null, 1));
    process.exit(report(before, after));
  }
  console.error('usage: so-sanh-bao-cao.cjs snapshot --out <file> | compare --before <file> [--out <file>] | selftest');
  process.exit(2);
})().catch((err) => {
  console.error(`COMPARE FAILED: ${String(err?.stack ?? err).split('\n').slice(0, 5).join('\n')}`);
  process.exit(1);
});
