/**
 * Migration and rollback trials of the stay registers on COPIES of the production data on this machine (Task 105,
 * AC-88, NF-05, review fix F13). Two cases, each on its own copy made with `CREATE DATABASE ... TEMPLATE <source>`:
 *
 *   (a) the register is unused (only entries made from the records / loaded from existing data):
 *       prisma migrate deploy -> load the registers from the records -> backend/scripts/rollback/stay-register-down.sql
 *       -> prisma migrate deploy again. Nothing may fail and the old suspension columns of cases and incidents must
 *       be byte-for-byte what they were.
 *   (b) the register is in use (one entry typed by hand, one Excel import, one review row): the rollback script must
 *       REFUSE and change nothing; the way back is the switch `stay-register` turned off (the data stays) after a full
 *       Excel export, and turned on again shows everything.
 *
 *   node tools/uat-so-tdc/thu-lui-tren-ban-sao.cjs [--only a|b|audit]
 *
 * The source (default `pc02_that`, env MIG_SOURCE) is only ever the TEMPLATE of a copy: it is never connected to for a
 * write. The copies are `pc02_uat_so_tdc_mig_a` and `pc02_uat_so_tdc_mig_b` (dropped and made again on every run) on
 * 127.0.0.1:5433. Nothing here reaches any other host. Logs of every step go to C:/PC02/Refs/uat-so-tdc/migration/.
 * Exit 0 when every check holds, 1 when one does not.
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const L = require('./lib.cjs');
const server = require('./may-chu.cjs');

const PG = 'postgresql://postgres:postgres@127.0.0.1:5433';
const SOURCE = process.env.MIG_SOURCE || 'pc02_that';
const COPIES = { a: 'pc02_uat_so_tdc_mig_a', b: 'pc02_uat_so_tdc_mig_b' };
const LOG_DIR = process.env.UAT_MIGRATION_OUT || 'C:/PC02/Refs/uat-so-tdc/migration';
const PSQL = 'C:/Program Files/PostgreSQL/18/bin/psql.exe';
const ROLLBACK = path.join(L.BACKEND, 'scripts/rollback/stay-register-down.sql');
const MIGRATIONS = path.join(L.BACKEND, 'prisma/migrations');
const API_PORT = Number(process.env.UAT_MIG_API_PORT || 3106);
const API = `http://127.0.0.1:${API_PORT}/api/v1`;
/** The five migrations of the epic, in order. The rollback script removes the records of the first and of the search one. */
const EPIC = [
  '20261211100000_stay_register',
  '20261213100000_stay_register_settings',
  '20261213110000_incident_offence_date_backfill',
  '20261213120000_stay_register_directories',
  '20261213130000_tim_kiem_stay_register',
  '20261214090000_bam_dong_so_tam_dinh_chi',
];
/** The columns that existed before the epic and hold the suspension data of a record (the schema's own names). */
const OLD_COLUMNS = {
  cases: ['soQDDinhChiVuAn', 'ngayDinhChiVuAn', 'canCuTamDinhChiVuAn', 'canCuPhucHoiVuAn', 'lyDoTamDinhChiText', 'lyDoTamDinhChiVuAn', 'soQuyetDinhTamDinhChi', 'ngayTamDinhChi', 'soLanTamDinhChi', 'soQuyetDinhPhucHoi', 'ngayPhucHoi', 'ketQuaPhucHoiVuAn', 'ngayHetThoiHieu', 'tdcKhacPhucLyDoBienPhap', 'tdcKhacPhucBienBan', 'status'],
  incidents: ['tinhTrangThoiHieu', 'canCuTamDinhChi', 'lyDoTamDinhChiText', 'lyDoTamDinhChiVuViec', 'soQuyetDinhTamDinhChiVV', 'ngayTamDinhChiVV', 'soLanTamDinhChiVV', 'soQuyetDinhPhucHoiVV', 'ngayPhucHoiVV', 'ketQuaPhucHoiVuViec', 'ngayHetThoiHieuVV', 'tdcKhacPhucLyDoBienPhap', 'tdcKhacPhucBienBan', 'tienDoKhacPhucTDC', 'fromDate', 'status'],
};
/** Added by the epic, so left out of the "whole row" fingerprint (the shadows of the search are rewritten by it as well). */
const EPIC_ADDED = ['capDoToiPham', 'ngayXayRa'];

const argv = process.argv.slice(2);
const only = argv.includes('--only') ? argv[argv.indexOf('--only') + 1] : null;
const checks = [];
const note = [];
const say = (line) => console.log(line);
const check = (name, ok, detail) => {
  checks.push({ name, ok: !!ok, detail });
  say(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  return !!ok;
};

fs.mkdirSync(LOG_DIR, { recursive: true });
const logFile = (name) => path.join(LOG_DIR, name);

/** Runs a program, keeps its whole output in a log file, returns { status, out, seconds }. */
function run(label, cmd, args, options = {}) {
  const started = Date.now();
  const res = spawnSync(cmd, args, { cwd: options.cwd, env: { ...process.env, ...(options.env || {}) }, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const out = `${res.stdout || ''}${res.stderr ? `\n[stderr]\n${res.stderr}` : ''}`;
  fs.writeFileSync(logFile(`${label}.log`), out);
  return { status: res.status, out, seconds: Math.round((Date.now() - started) / 1000) };
}

const prismaCli = path.join(L.BACKEND, 'node_modules/prisma/build/index.js');
const migrateDeploy = (label, db) => run(label, process.execPath, [prismaCli, 'migrate', 'deploy'], { cwd: L.BACKEND, env: { DATABASE_URL: `${PG}/${db}` } });
const psqlFile = (label, db, file) =>
  run(label, PSQL, ['-h', '127.0.0.1', '-p', '5433', '-U', 'postgres', '-d', db, '-v', 'ON_ERROR_STOP=1', '-f', file], { env: { PGPASSWORD: 'postgres' } });

async function admin() {
  return L.connect(`${PG}/postgres`);
}

/** Drops the copy (if any) and makes it again from the source. The source is a template, nothing more. */
async function makeCopy(name) {
  if (!/^pc02_uat_so_tdc_mig_[ab]$/.test(name)) L.refuse(`the copy name ${name} is not one this script owns`);
  const pg = await admin();
  try {
    const busy = (await pg.query(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`, [SOURCE])).rows[0].n;
    if (busy) throw new Error(`${busy} connections are open on ${SOURCE}: a template cannot be copied while it is in use`);
    await pg.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    const started = Date.now();
    await pg.query(`CREATE DATABASE "${name}" TEMPLATE "${SOURCE}"`);
    say(`copy ${SOURCE} -> ${name} in ${Math.round((Date.now() - started) / 1000)} s`);
  } finally {
    await pg.end();
  }
}

const open = (name) => L.connect(`${PG}/${name}`);

/**
 * Row counts and hashes of the cases and incidents. `base` is the column list of each table taken before any migration:
 * the "whole row" hash covers exactly those columns (less the accent-free search shadows `*_bd`), so a column that another
 * migration adds, or one the epic adds, never makes two states look different; the "old columns" hash covers the
 * suspension columns by name.
 */
async function fingerprint(pg, base) {
  const out = { columns: {} };
  for (const table of ['cases', 'incidents']) {
    const cols = (await pg.query(`SELECT column_name AS c FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`, [table])).rows.map((r) => r.c);
    out.columns[table] = cols;
    const baseCols = base ? base[table] : cols;
    const left = cols.filter((c) => !baseCols.includes(c) || EPIC_ADDED.includes(c) || /_bd$/.test(c));
    const oldCols = OLD_COLUMNS[table].filter((c) => cols.includes(c));
    const missing = OLD_COLUMNS[table].filter((c) => !cols.includes(c));
    const whole = (await pg.query(`SELECT count(*)::int AS n, md5(coalesce(string_agg(md5((to_jsonb(t) - $1::text[])::text), '' ORDER BY t."id"), '')) AS h FROM "${table}" t`, [left])).rows[0];
    const old = (await pg.query(`SELECT md5(coalesce(string_agg(md5(jsonb_build_object(${oldCols.map((c) => `'${c}', t."${c}"`).join(', ')})::text), '' ORDER BY t."id"), '')) AS h FROM "${table}" t`)).rows[0];
    out[table] = { rows: whole.n, wholeRowHash: whole.h, oldColumnsHash: old.h, oldColumnsChecked: oldCols.length, oldColumnsMissing: missing, columnsCompared: baseCols.filter((c) => !EPIC_ADDED.includes(c) && !/_bd$/.test(c)).length };
  }
  return out;
}

/** What the epic added to the database, counted from the catalogue. */
async function objects(pg) {
  const one = async (sql) => Number((await pg.query(sql)).rows[0].n);
  const hasOffenceDay = (await one(`SELECT count(*) AS n FROM information_schema.columns WHERE table_name = 'incidents' AND column_name = 'ngayXayRa'`)) > 0;
  return {
    stayTables: await one(`SELECT count(*) AS n FROM pg_tables WHERE schemaname = 'public' AND tablename LIKE 'stay\\_%'`),
    incidentColumns: await one(`SELECT count(*) AS n FROM information_schema.columns WHERE table_name = 'incidents' AND column_name IN ('capDoToiPham','ngayXayRa')`),
    crimeColumn: await one(`SELECT count(*) AS n FROM information_schema.columns WHERE table_name = 'crimes' AND column_name = 'defaultSeverity'`),
    teamShadows: await one(`SELECT count(*) AS n FROM information_schema.columns WHERE table_name = 'teams' AND column_name IN ('name_bd','tim_kiem_bd')`),
    flag: await one(`SELECT count(*) AS n FROM feature_flags WHERE key = 'stay-register'`),
    migrationRows: await one(`SELECT count(*) AS n FROM _prisma_migrations WHERE migration_name = ANY (ARRAY['${EPIC.join("','")}']) AND finished_at IS NOT NULL`),
    ngayXayRaFilled: hasOffenceDay ? await one(`SELECT count(*) AS n FROM incidents WHERE "ngayXayRa" IS NOT NULL`) : 0,
    incidentsWithFromDate: await one(`SELECT count(*) AS n FROM incidents WHERE "fromDate" IS NOT NULL`),
    settings: await one(`SELECT count(*) AS n FROM system_settings WHERE key IN ('NAM_THOI_HIEU_IT_NGHIEM_TRONG','BAM_DONG_SO_TAM_DINH_CHI')`),
  };
}

const sameFingerprint = (a, b) => ['cases', 'incidents'].every((t) => a[t].rows === b[t].rows && a[t].wholeRowHash === b[t].wholeRowHash && a[t].oldColumnsHash === b[t].oldColumnsHash);
const lastLines = (text, n) => text.trim().split(/\r?\n/).slice(-n).join(' | ').slice(0, 300);

// ── the audit: does the epic's SQL only create and add? ─────────────────────────────────────────────────────────────
function auditMigrations() {
  say('\n== audit: what the statements of the epic migrations do ==');
  const classes = {};
  let all = 0;
  for (const name of EPIC) {
    const sql = fs.readFileSync(path.join(MIGRATIONS, name, 'migration.sql'), 'utf8');
    // Strip comments, then split on ';' outside dollar-quoted bodies and string literals (the files have no other quoting).
    const text = sql.replace(/--[^\n]*/g, '');
    const statements = [];
    let tag = null; // the dollar-quote tag of the body we are in ($$ or $f$ ...)
    let current = '';
    let inString = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (!tag && ch === "'") inString = !inString;
      const quote = !inString && ch === '$' ? /^\$[A-Za-z_]*\$/.exec(text.slice(i)) : null;
      if (quote && (!tag || quote[0] === tag)) {
        tag = tag ? null : quote[0];
        current += quote[0];
        i += quote[0].length - 1;
        continue;
      }
      if (ch === ';' && !tag && !inString) {
        if (current.trim()) statements.push(current.trim());
        current = '';
      } else current += ch;
    }
    if (current.trim()) statements.push(current.trim());
    const own = {};
    for (const s of statements) {
      const flat = s.replace(/\s+/g, ' ');
      let kind;
      if (/^CREATE (UNIQUE )?INDEX/i.test(flat)) kind = 'CREATE INDEX';
      else if (/^CREATE OR REPLACE FUNCTION/i.test(flat)) kind = 'CREATE OR REPLACE FUNCTION';
      else if (/^CREATE (TABLE|TYPE|TRIGGER|FUNCTION|EXTENSION)/i.test(flat)) kind = `CREATE ${flat.split(' ')[1].toUpperCase()}`;
      else if (/^ALTER TYPE .* ADD VALUE/i.test(flat)) kind = 'ALTER TYPE ADD VALUE';
      else if (/^ALTER TABLE/i.test(flat)) {
        const parts = flat.replace(/^ALTER TABLE ("[^"]+"|\S+) /i, '').split(/,(?![^()]*\))/).map((x) => x.trim());
        const verbs = new Set(parts.map((p) => (/^ADD /i.test(p) ? 'ADD' : /^DROP CONSTRAINT IF EXISTS/i.test(p) ? 'DROP CONSTRAINT IF EXISTS' : /^DROP /i.test(p) ? 'DROP' : p.split(' ').slice(0, 2).join(' ').toUpperCase())));
        kind = `ALTER TABLE ${[...verbs].join('+')}`;
      } else if (/^DROP TRIGGER IF EXISTS/i.test(flat)) kind = 'DROP TRIGGER IF EXISTS';
      else if (/^DROP /i.test(flat)) kind = 'DROP (other)';
      else if (/^INSERT INTO/i.test(flat)) kind = 'INSERT';
      else if (/^UPDATE/i.test(flat)) kind = 'UPDATE';
      else if (/^DELETE/i.test(flat)) kind = 'DELETE';
      else if (/^COMMENT ON/i.test(flat)) kind = 'COMMENT';
      else if (/^(BEGIN|COMMIT)$/i.test(flat)) kind = 'BEGIN/COMMIT';
      else if (/^(DO|SELECT)/i.test(flat)) kind = flat.split(' ')[0].toUpperCase();
      else kind = `OTHER: ${flat.slice(0, 40)}`;
      own[kind] = (own[kind] || 0) + 1;
      classes[kind] = (classes[kind] || 0) + 1;
      all += 1;
    }
    say(`  ${name}: ${statements.length} statements  ${Object.entries(own).map(([k, v]) => `${k} x${v}`).join(', ')}`);
  }
  say(`  total ${all} statements:`);
  for (const [k, v] of Object.entries(classes).sort((x, y) => y[1] - x[1])) say(`    ${String(v).padStart(4)}  ${k}`);
  const destructive = Object.keys(classes).filter((k) => /^(DELETE|DROP \(other\)|OTHER)/.test(k) || /ALTER TABLE.*(DROP\b(?! CONSTRAINT IF EXISTS)|ALTER COLUMN|RENAME)/.test(k) || k === 'TRUNCATE');
  check('no migration of the epic deletes, truncates, renames, alters or drops a column/table/type of the old schema', destructive.length === 0, destructive.join(', ') || 'only CREATE/ADD/INSERT/UPDATE and the redefinitions listed above');
  return classes;
}

// ── case (a) ────────────────────────────────────────────────────────────────────────────────────────────────────────
async function caseA() {
  say('\n== case (a): the register is unused: migrate -> load -> rollback -> migrate again ==');
  const name = COPIES.a;
  await makeCopy(name);
  let pg = await open(name);
  const before = await fingerprint(pg);
  const base = before.columns;
  const objBefore = await objects(pg);
  const pending = fs.readdirSync(MIGRATIONS).filter((d) => fs.existsSync(path.join(MIGRATIONS, d, 'migration.sql')));
  const applied = new Set((await pg.query(`SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL`)).rows.map((r) => r.migration_name));
  const unapplied = pending.filter((m) => !applied.has(m));
  say(`copy: ${before.cases.rows} cases, ${before.incidents.rows} incidents; ${applied.size} migrations applied, ${unapplied.length} to apply (${unapplied.filter((m) => EPIC.includes(m)).length} of them of the epic); stay tables ${objBefore.stayTables}`);
  check('(a) the copy starts without any object of the epic', objBefore.stayTables === 0 && objBefore.incidentColumns === 0 && objBefore.flag === 0, JSON.stringify(objBefore));
  check('(a) the old suspension columns are there to compare (none missing)', before.cases.oldColumnsMissing.length === 0 && before.incidents.oldColumnsMissing.length === 0, `${before.cases.oldColumnsChecked} + ${before.incidents.oldColumnsChecked} columns`);
  const withData = (await pg.query(`SELECT (SELECT count(*) FROM cases WHERE "soQuyetDinhTamDinhChi" IS NOT NULL OR "ngayTamDinhChi" IS NOT NULL OR "soLanTamDinhChi" > 0)::int AS c, (SELECT count(*) FROM incidents WHERE "soQuyetDinhTamDinhChiVV" IS NOT NULL OR "ngayTamDinhChiVV" IS NOT NULL OR "soLanTamDinhChiVV" > 0)::int AS i`)).rows[0];
  say(`records with a suspension number/date/count in the old columns: cases ${withData.c}, incidents ${withData.i}`);
  await pg.end();

  const m1 = migrateDeploy('a-1-migrate-deploy', name);
  say(`migrate deploy #1: exit ${m1.status} in ${m1.seconds} s :: ${lastLines(m1.out, 2)}`);
  check('(a) prisma migrate deploy on the copy: no error', m1.status === 0, `exit ${m1.status}, ${m1.seconds} s`);
  pg = await open(name);
  const afterDeploy = await objects(pg);
  const fpAfterDeploy = await fingerprint(pg, base);
  check('(a) after the deploy the registers exist (9 tables, 2+1 columns, the switch, the records of the 6 migrations)', afterDeploy.stayTables === 9 && afterDeploy.incidentColumns === 2 && afterDeploy.crimeColumn === 1 && afterDeploy.flag === 1 && afterDeploy.migrationRows === EPIC.length, JSON.stringify(afterDeploy));
  check('(a) after the deploy the old suspension columns of cases and incidents are unchanged', fpAfterDeploy.cases.oldColumnsHash === before.cases.oldColumnsHash && fpAfterDeploy.incidents.oldColumnsHash === before.incidents.oldColumnsHash);
  check(`(a) after the deploy no other column of a case or an incident changed (all ${before.cases.columnsCompared} + ${before.incidents.columnsCompared} columns that existed before, search shadows left out)`, sameFingerprint(before, fpAfterDeploy), `cases ${fpAfterDeploy.cases.rows}, incidents ${fpAfterDeploy.incidents.rows}`);
  const durations = (await pg.query(`SELECT migration_name AS n, round(extract(epoch FROM (finished_at - started_at))::numeric, 1)::float AS s FROM _prisma_migrations WHERE migration_name = ANY($1::text[]) ORDER BY migration_name`, [EPIC])).rows;
  say(`seconds each migration of the epic took on this copy (47k petitions, 3.7k cases, 4.8k incidents; other lanes were using the machine): ${durations.map((d) => `${d.n.slice(0, 14)} ${d.s}`).join(', ')}`);
  note.push({ case: 'a', epicMigrationSeconds: durations, migrationsAppliedByTheFirstDeploy: unapplied.length, firstDeploySeconds: m1.seconds });
  say(`offence day after the deploy: ${afterDeploy.ngayXayRaFilled} incidents have ngayXayRa, ${afterDeploy.incidentsWithFromDate} have fromDate`);
  const admins = (await pg.query(`SELECT u.username FROM users u JOIN roles r ON r.id = u."roleId" WHERE r.name = 'ADMIN' AND u."isActive" ORDER BY u.username LIMIT 1`)).rows;
  await pg.end();

  // load the registers from the records (the real command, dry run first, then the number it showed)
  const cliArgs = ['--transpile-only', '-r', 'tsconfig-paths/register', 'src/stay-register/cli/nap-so-tu-ho-so.ts'];
  const ts = path.join(L.BACKEND, 'node_modules/ts-node/dist/bin.js');
  const env = { DATABASE_URL: `${PG}/${name}` };
  const dry = run('a-2-load-dry-run', process.execPath, [ts, ...cliArgs], { cwd: L.BACKEND, env });
  const n = Number((dry.out.match(/Bản ghi sẽ tạo:\s*(\d+)/) || [])[1]);
  say(`load, dry run: exit ${dry.status}, entries to create: ${Number.isFinite(n) ? n : 'unreadable'}`);
  let loaded = null;
  if (dry.status === 0 && Number.isFinite(n) && admins[0]) {
    loaded = run('a-3-load-real', process.execPath, [ts, ...cliArgs, '--that', '--nguoi-thuc-hien', admins[0].username, '--xac-nhan', String(n)], { cwd: L.BACKEND, env });
    say(`load, real: exit ${loaded.status} :: ${lastLines(loaded.out, 3)}`);
  }
  pg = await open(name);
  const bySource = (await pg.query(`SELECT source::text AS s, count(*)::int AS n FROM stay_entries GROUP BY 1 ORDER BY 1`)).rows;
  const reviews = Number((await pg.query(`SELECT count(*) AS n FROM stay_entry_reviews`)).rows[0].n);
  say(`register after the load: ${bySource.map((r) => `${r.s} ${r.n}`).join(', ') || 'empty'}; review rows ${reviews}`);
  note.push({ case: 'a', stayEntriesBySource: bySource, reviewRows: reviews, entriesToCreateByTheDryRun: n });
  check('(a) the load ran (dry run, then the number it showed) and the register holds only entries from the records or the legacy data', dry.status === 0 && (!loaded || loaded.status === 0) && bySource.every((r) => !['MANUAL', 'EXCEL'].includes(r.s)) && reviews === 0, `${bySource.map((r) => `${r.s} ${r.n}`).join(', ') || 'no entry (no record in TĐC/ĐC on this copy)'}`);
    const objBeforeRollback = await objects(pg);
  await pg.end();

  const down = psqlFile('a-4-rollback', name, ROLLBACK);
  say(`rollback script: exit ${down.status} :: ${lastLines(down.out, 3)}`);
  check('(a) the rollback script ran without error', down.status === 0, `exit ${down.status}`);
  pg = await open(name);
  const afterDown = await objects(pg);
  const fpDown = await fingerprint(pg, base);
  check('(a) after the rollback no table, column, switch or migration record of the registers is left', afterDown.stayTables === 0 && afterDown.incidentColumns === 0 && afterDown.crimeColumn === 0 && afterDown.teamShadows === 0 && afterDown.flag === 0, JSON.stringify(afterDown));
  check('(a) after the rollback the old suspension columns of cases and incidents are intact (hash equal to the copy before any migration)', fpDown.cases.oldColumnsHash === before.cases.oldColumnsHash && fpDown.incidents.oldColumnsHash === before.incidents.oldColumnsHash, `${fpDown.cases.rows} cases, ${fpDown.incidents.rows} incidents`);
  check('(a) after the rollback no other column of a case or an incident changed', sameFingerprint(before, fpDown));
  check('(a) the migration records that the script must remove are gone (stay_register, the search migrations)', (await pg.query(`SELECT count(*)::int AS n FROM _prisma_migrations WHERE migration_name = '20261211100000_stay_register' OR migration_name LIKE '%\\_tim\\_kiem\\_stay\\_register'`)).rows[0].n === 0);
  const leftRecords = (await pg.query(`SELECT migration_name FROM _prisma_migrations WHERE migration_name = ANY($1::text[]) ORDER BY 1`, [EPIC])).rows.map((r) => r.migration_name);
  say(`records of the epic still kept by the rollback: ${leftRecords.join(', ') || 'none'}`);
  await pg.end();

  const m2 = migrateDeploy('a-5-migrate-deploy-again', name);
  say(`migrate deploy #2: exit ${m2.status} in ${m2.seconds} s :: ${lastLines(m2.out, 2)}`);
  check('(a) prisma migrate deploy again after the rollback: no error', m2.status === 0, `exit ${m2.status}, ${m2.seconds} s`);
  pg = await open(name);
  const again = await objects(pg);
  const fpAgain = await fingerprint(pg, base);
  check('(a) after the second deploy the registers exist again', again.stayTables === 9 && again.incidentColumns === 2 && again.crimeColumn === 1 && again.flag === 1 && again.teamShadows === 2, JSON.stringify(again));
  check('(a) after the second deploy the old suspension columns are still what they were', fpAgain.cases.oldColumnsHash === before.cases.oldColumnsHash && fpAgain.incidents.oldColumnsHash === before.incidents.oldColumnsHash);
  check('(a) after the second deploy no other column of a case or an incident changed', sameFingerprint(before, fpAgain));
  const lost = afterDeploy.ngayXayRaFilled - again.ngayXayRaFilled;
  check('(a) after the second deploy the offence day of the incidents is filled as after the first deploy', again.ngayXayRaFilled === afterDeploy.ngayXayRaFilled, `first deploy ${afterDeploy.ngayXayRaFilled}, after rollback + deploy ${again.ngayXayRaFilled}${lost ? ` (${lost} incidents lose a day that fromDate still holds)` : ''}`);
  const entriesAgain = Number((await pg.query(`SELECT count(*) AS n FROM stay_entries`)).rows[0].n);
  say(`entries after the second deploy: ${entriesAgain} (the registers are empty again; the load can be run again: it is idempotent)`);
  await pg.end();
}

// ── case (b) ────────────────────────────────────────────────────────────────────────────────────────────────────────
async function caseB() {
  say('\n== case (b): the register is in use: the rollback script refuses; the way back is the switch ==');
  const name = COPIES.b;
  // `--reuse-b` keeps the copy of an earlier run (a copy of the production data that was migrated before) instead of
  // making it again: the deploy of 88 pending migrations takes over half an hour, and a copy whose registers were removed by
  // the rollback script goes through the very same deploy of the epic's migrations again.
  if (argv.includes('--reuse-b')) say(`copy ${name} kept from the earlier run (--reuse-b)`);
  else await makeCopy(name);
  const m1 = migrateDeploy('b-1-migrate-deploy', name);
  say(`migrate deploy: exit ${m1.status} in ${m1.seconds} s`);
  check('(b) prisma migrate deploy on the copy: no error', m1.status === 0, `exit ${m1.status}, ${m1.seconds} s`);
  if (m1.status !== 0) return;
  {
    const q = await open(name);
    const durations = (await q.query(`SELECT migration_name AS n, round(extract(epoch FROM (finished_at - started_at))::numeric, 1)::float AS s FROM _prisma_migrations WHERE migration_name = ANY($1::text[]) ORDER BY migration_name`, [EPIC])).rows;
    say(`seconds each migration of the epic took on this copy: ${durations.map((d) => `${d.n.slice(0, 14)} ${d.s}`).join(', ')}`);
    note.push({ case: 'b', epicMigrationSeconds: durations, firstDeploySeconds: m1.seconds });
    await q.end();
  }

  // An administrator of the copy only, with a password of this run; the permission rows of the registers for the role.
  const pg = await open(name);
  const password = `Mig-${require('node:crypto').randomBytes(12).toString('base64url')}!9a`;
  const hash = await L.fromBackend('bcrypt').hash(password, 10);
  const adminRole = (await pg.query(`SELECT id FROM roles WHERE name = 'ADMIN'`)).rows[0].id;
  // The deploy runs the seed (`ts-node prisma/seed.ts`), which writes the permissions of the registry; the trial copy has
  // had no seed, so the rows of the two registers are written here from the same registry, then given to ADMIN as the seed does.
  L.fromBackend('ts-node').register({ transpileOnly: true, project: path.join(L.BACKEND, 'tsconfig.json') });
  const registry = require(path.join(L.BACKEND, 'prisma/seed-permissions.ts')).SEED_PERMISSIONS.filter((x) => ['SuspensionEntry', 'DiscontinuationEntry'].includes(x.subject));
  for (const x of registry)
    await pg.query(`INSERT INTO permissions (id, action, subject, description) VALUES (gen_random_uuid()::text, $1, $2, $3) ON CONFLICT (action, subject) DO NOTHING`, [x.action, x.subject, x.description ?? null]);
  await pg.query(`INSERT INTO role_permissions ("roleId","permissionId") SELECT $1, id FROM permissions ON CONFLICT DO NOTHING`, [adminRole]);
  say(`permissions of the registers written from the seed registry: ${registry.length}`);
  await pg.query(
    `INSERT INTO users (id, username, email, "passwordHash", "roleId", "isActive", "twoFaSetupRequired", "firstName", "lastName", phone, "updatedAt")
     VALUES ('mig-u-qt', 'mig_qt', 'mig_qt@mig.local', $1, $2, true, false, 'Mig', 'QT', '0900000000', now()) ON CONFLICT (id) DO UPDATE SET "passwordHash" = EXCLUDED."passwordHash"`,
    [hash, adminRole],
  );
  await pg.query(`UPDATE feature_flags SET enabled = true WHERE key = 'stay-register'`);
  // A copy kept from an earlier run starts with empty registers (the copy only: the same two statements as the schema spec).
  await pg.query(`DELETE FROM stay_entries`);
  await pg.query(`DELETE FROM stay_import_batches`);
  const team = (await pg.query(`SELECT id, name FROM teams WHERE status::text = 'ACTIVE' ORDER BY name LIMIT 1`)).rows[0]; // a stopped team cannot be chosen (E-05)
  const crime = (await pg.query(`SELECT id, "articleNo" FROM crimes WHERE "articleNo" = '173' LIMIT 1`)).rows[0] ?? (await pg.query(`SELECT id, "articleNo" FROM crimes ORDER BY "articleNo" LIMIT 1`)).rows[0];
  const keep = await fingerprint(pg);
  const keepBase = keep.columns;

  // the backend of the copy, on its own port
  const db = L.database(`${PG}/${name}`);
  const backend = server.start(db, API_PORT, 'ignore');
  try {
    const up = async () => { try { return (await fetch(`${API}/health`, { signal: AbortSignal.timeout(2500) })).ok; } catch { return false; } };
    const end = Date.now() + 240000;
    while (!(await up()) && Date.now() < end) await L.sleep(1500);
    if (!(await up())) throw new Error('the backend of the copy did not come up');
    const client = L.api(API);
    const who = await client.login('mig_qt', password);
    if (!who.token) throw new Error(`cannot sign in (HTTP ${who.status})`);
    const call = (m, u, b) => client.call(who.token, m, u, b);
    const ok = (r) => r.status >= 200 && r.status < 300;

    // (1) one entry typed by hand
    const manual = await call('POST', '/stay-register/entries', {
      register: 'SUSPENSION', recordKind: 'INCIDENT', requestKey: 'mig:manual-1', crimeId: crime?.id, content: 'Mig trial: entry typed by hand', decisionNumber: 'MIG-1/QĐ-TĐC',
      decisionDate: '2026-11-02', occurredOn: '2020-05-01', receivedOn: '2020-05-02', severity: 'NGHIEM_TRONG', reasonCodes: ['CHUA_CO_KET_QUA_GIAM_DINH'], legalBasisClause: 'điểm a khoản 1 Điều 148 BLTTHS', assignedTeamId: team.id,
    });
    check('(b) one entry typed by hand is accepted by the product', ok(manual), `HTTP ${manual.status} ${ok(manual) ? '' : String(manual.text).slice(0, 200)}`);
    const entryId = L.data(manual)?.entry?.id ?? L.data(manual)?.id;

    // (2) one Excel import (preview, then confirm)
    const X = require('./sinh-tep-excel.cjs');
    const row = { id: 'MIG-X1', article: crime?.articleNo ?? '173', content: 'Mig trial: row of an Excel file', occurredOn: '2019-03-01', severity: 'NGHIEM_TRONG', decisionNumber: 'MIG-X1/QĐ-TĐC', decisionDate: '2026-10-05', team: 'x', officer: null, D: '2029-03-01', note: null, legalBasisClause: 'điểm a khoản 1 Điều 148 BLTTHS' };
    const file = await X.sheetFile([row], { x: team.name }, {});
    const form = new FormData();
    form.append('file', new Blob([file], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'mig-1-dong.xlsx');
    const pre = await fetch(`${API}/stay-register/import/preview`, { method: 'POST', headers: { Authorization: `Bearer ${who.token}` }, body: form });
    const preText = await pre.text();
    const preview = (() => { try { const j = JSON.parse(preText); return j.data ?? j; } catch { return null; } })();
    const confirm = pre.ok && preview ? await call('POST', '/stay-register/import/confirm', { previewId: preview.previewId ?? preview.id, choices: [] }) : null;
    check('(b) one Excel import (preview, then confirm) is accepted by the product', !!confirm && ok(confirm), pre.ok ? `confirm HTTP ${confirm?.status} ${confirm && !ok(confirm) ? String(confirm.text).slice(0, 200) : ''}` : `preview HTTP ${pre.status} ${preText.slice(0, 200)}`);

    // (3) one review row on the entry typed by hand
    let reviewOk = false;
    if (entryId) {
      const stamp = L.data(await call('GET', `/stay-register/entries/${entryId}`))?.updatedAt;
      const conclusion = (await pg.query(`SELECT id FROM directories WHERE type = 'STAY_REVIEW_CONCLUSION' ORDER BY "order" LIMIT 1`)).rows[0]?.id;
      const rev = await call('POST', `/stay-register/entries/${entryId}/reviews`, { expectedUpdatedAt: stamp, reviewedOn: '2026-12-10', period: 'MONTH', conclusionId: conclusion, content: 'Mig trial: review row' });
      reviewOk = ok(rev);
      check('(b) one review row is accepted by the product', reviewOk, `HTTP ${rev.status} ${reviewOk ? '' : String(rev.text).slice(0, 200)}`);
    }
    const counts = async () => (await pg.query(`SELECT (SELECT count(*) FROM stay_entries WHERE source = 'MANUAL')::int AS manual, (SELECT count(*) FROM stay_entries WHERE source = 'EXCEL')::int AS excel, (SELECT count(*) FROM stay_import_batches)::int AS batches, (SELECT count(*) FROM stay_entry_reviews)::int AS reviews, (SELECT count(*) FROM stay_entries)::int AS entries`)).rows[0];
    const before = await counts();
    say(`register before the rollback attempt: ${JSON.stringify(before)}`);
    const inUse = before.manual >= 1 && before.excel >= 1 && before.batches >= 1 && before.reviews >= 1;
    check('(b) the register holds one entry typed by hand, one Excel import and one review row', inUse, JSON.stringify(before));
    // Without the data the refusal cannot be tried: running the script now would be a trial of the wrong thing.
    if (!inUse) throw new Error('the set-up of case (b) failed: the rollback was NOT attempted');

    // the rollback script must refuse
    const objBefore = await objects(pg);
    const down = psqlFile('b-2-rollback-refused', name, ROLLBACK);
    const refused = down.status !== 0 && /STAY_REGISTER_IN_USE/.test(down.out);
    say(`rollback script: exit ${down.status} :: ${lastLines(down.out, 3)}`);
    check('(b) the rollback script REFUSES to run (STAY_REGISTER_IN_USE) and exits with an error', refused, `exit ${down.status}`);
    const objAfter = await objects(pg);
    const after = await counts();
    check('(b) the refusal changed nothing: same objects, same entries, imports and reviews', JSON.stringify(objBefore) === JSON.stringify(objAfter) && JSON.stringify(before) === JSON.stringify(after), `tables ${objAfter.stayTables}, ${JSON.stringify(after)}`);

    // the way back: a full export, then the switch off
    const combos = [['SUSPENSION', 'INCIDENT'], ['SUSPENSION', 'CASE'], ['DISCONTINUATION', 'CASE']];
    const exported = [];
    for (const [register, recordKind] of combos) {
      const res = await fetch(`${API}/stay-register/export/full?register=${register}&recordKind=${recordKind}`, { headers: { Authorization: `Bearer ${who.token}` } });
      const bytes = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(logFile(`b-3-export-full-${register}-${recordKind}.xlsx`), bytes);
      // A combination with no entry has nothing to export: the product says so (400), it does not send an empty file.
      const held = Number((await pg.query(`SELECT count(*) AS n FROM stay_entries WHERE register = $1::"StayRegisterKind" AND "recordKind" = $2::"StayRecordKind"`, [register, recordKind])).rows[0].n);
      exported.push({ register, recordKind, held, status: res.status, bytes: bytes.length, zip: bytes.slice(0, 2).toString() === 'PK' });
    }
    // The workbook of SUSPENSION / INCIDENT must hold the entries that were typed in and imported.
    const ExcelJS = L.fromBackend('exceljs');
    const book = new ExcelJS.Workbook();
    await book.xlsx.readFile(logFile('b-3-export-full-SUSPENSION-INCIDENT.xlsx')).catch(() => {});
    const text = book.worksheets.map((w) => { const cells = []; w.eachRow((r) => r.eachCell((c) => cells.push(String(c.value?.text ?? c.value ?? '')))); return cells.join('\n'); }).join('\n');
    const holdsBoth = text.includes('MIG-1/QĐ-TĐC') && text.includes('MIG-X1/QĐ-TĐC') && text.includes('Mig trial: review row');
    say(`full export: ${exported.map((e) => `${e.register}/${e.recordKind} HTTP ${e.status} ${e.bytes} bytes`).join('; ')}; workbook holds the typed entry, the imported row and the review: ${holdsBoth}`);
    check('(b) the full Excel export of the register is produced before the switch is turned off, and holds the typed entry, the imported row and the review row', exported.every((e) => (e.held > 0 ? e.status === 200 && e.zip && e.bytes > 4000 : e.status === 400)) && exported.some((e) => e.held > 0) && holdsBoth, exported.map((e) => `${e.register}/${e.recordKind}: ${e.held} entries, HTTP ${e.status}, ${e.bytes} B`).join('; '));
    await pg.query(`UPDATE feature_flags SET enabled = false WHERE key = 'stay-register'`);
    await L.sleep(2500); // the server caches the switches for a second
    const off = await call('GET', '/stay-register/entries?register=SUSPENSION&recordKind=INCIDENT');
    check('(b) with the switch off the register is out of reach (the product answers an error, not data)', !ok(off), `HTTP ${off.status}`);
    const stillThere = await counts();
    check('(b) with the switch off every entry, import and review is still in the database', JSON.stringify(stillThere) === JSON.stringify(before), JSON.stringify(stillThere));
    const fpOff = await fingerprint(pg, keepBase);
    check('(b) the old suspension columns of cases and incidents are unchanged by all of it', fpOff.cases.oldColumnsHash === keep.cases.oldColumnsHash && fpOff.incidents.oldColumnsHash === keep.incidents.oldColumnsHash);
    await pg.query(`UPDATE feature_flags SET enabled = true WHERE key = 'stay-register'`);
    await L.sleep(2500);
    const on = await call('GET', '/stay-register/entries?register=SUSPENSION&recordKind=INCIDENT');
    const body = L.data(on) ?? {};
    const total = body.total ?? body.meta?.total ?? body.pagination?.total ?? (Array.isArray(body.items) ? body.items.length : Array.isArray(body) ? body.length : null);
    check('(b) with the switch on again the register shows the two entries (typed and imported)', ok(on) && typeof total === 'number' && total >= before.entries, `HTTP ${on.status}, total ${total}, keys ${Object.keys(body).join(',')}`);
    note.push({ case: 'b', before, exported });
  } finally {
    server.stop(backend);
    await pg.end().catch(() => {});
  }
}

(async () => {
  say(`source (template only, never written): ${SOURCE}; copies: ${Object.values(COPIES).join(', ')}; host 127.0.0.1:5433`);
  if (!only || only === 'audit') auditMigrations();
  if (!only || only === 'a') await caseA();
  if (!only || only === 'b') await caseB();
  const failed = checks.filter((c) => !c.ok);
  say(`\n${checks.length - failed.length} of ${checks.length} checks pass${failed.length ? `; FAILED: ${failed.map((c) => c.name).join(' / ')}` : ''}`);
  fs.writeFileSync(logFile(`result-${only || 'all'}.json`), JSON.stringify({ day: new Date().toISOString(), source: SOURCE, checks, note }, null, 2));
  process.exitCode = failed.length ? 1 : 0;
})().catch((err) => {
  console.error(err.stack || err.message);
  process.exitCode = 2;
});
