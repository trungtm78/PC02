/**
 * Runs one SQL statement against the LOCAL demo database of the tutorial clips and prints the rows as JSON lines.
 *
 *   node tools/guide-recorder/demo/sql.cjs "SELECT key, enabled FROM feature_flags"
 */
const { connect } = require('./db.cjs');

(async () => {
  const pg = await connect();
  try {
    const res = await pg.query(process.argv[2]);
    const sets = Array.isArray(res) ? res : [res];
    for (const set of sets) {
      if (set.rows?.length) for (const row of set.rows) console.log(JSON.stringify(row));
      else console.log(`(${set.command} ${set.rowCount ?? 0})`);
    }
  } finally {
    await pg.end();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
