/**
 * Keeps and brings back states of the LOCAL demo database, so that one scene of a clip can be recorded again
 * without rebuilding everything before it.
 *
 *   node tools/guide-recorder/demo/snapshot.cjs save <label>      (the backend may keep running)
 *   node tools/guide-recorder/demo/snapshot.cjs restore <label>   (STOP the backend first, start it again after)
 *   node tools/guide-recorder/demo/snapshot.cjs list
 *
 * The files live in tools/guide-recorder/.work/snapshots (ignored by git). Uses pg_dump / pg_restore of
 * PostgreSQL 18 (PG_BIN, default C:\Program Files\PostgreSQL\18\bin).
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { databaseUrl, connect, DEMO_DB } = require('./db.cjs');

const DIR = path.join(__dirname, '../.work/snapshots');
const BIN = process.env.PG_BIN || 'C:/Program Files/PostgreSQL/18/bin';
const [action, label] = process.argv.slice(2);

function run(tool, args) {
  const url = databaseUrl();
  const res = spawnSync(path.join(BIN, tool), ['-h', url.hostname, '-p', url.port, '-U', decodeURIComponent(url.username), ...args], {
    env: { ...process.env, PGPASSWORD: decodeURIComponent(url.password) },
    encoding: 'utf8',
  });
  if (res.status !== 0) throw new Error(`${tool} failed: ${(res.stderr || res.error?.message || '').slice(0, 600)}`);
}

(async () => {
  fs.mkdirSync(DIR, { recursive: true });
  if (action === 'list') {
    console.log(fs.readdirSync(DIR).join('\n'));
    return;
  }
  if (!label) throw new Error('usage: snapshot.cjs save|restore <label>');
  const file = path.join(DIR, `${label}.dump`);
  if (action === 'save') {
    run('pg_dump', ['-Fc', '-f', file, DEMO_DB]);
    console.log(`saved ${label} (${Math.round(fs.statSync(file).size / 1024)} KB)`);
  } else if (action === 'restore') {
    if (!fs.existsSync(file)) throw new Error(`no snapshot named ${label}`);
    const pg = await connect('postgres');
    await pg.query(`DROP DATABASE IF EXISTS ${DEMO_DB} WITH (FORCE)`);
    await pg.query(`CREATE DATABASE ${DEMO_DB}`);
    await pg.end();
    run('pg_restore', ['-d', DEMO_DB, '--no-owner', file]);
    console.log(`restored ${label}`);
  } else throw new Error('usage: snapshot.cjs save|restore|list <label>');
})().catch((e) => { console.error(e.message); process.exit(1); });
