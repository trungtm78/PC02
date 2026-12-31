/**
 * The one way the demo tools reach PostgreSQL: the DATABASE_URL of backend/.env, and only when it names the local
 * demo database. Never prints the address.
 */
const fs = require('node:fs');
const path = require('node:path');

const BACKEND = path.join(__dirname, '../../../backend');
const DEMO_DB = process.env.DEMO_DB_NAME || 'pc02_demo_clip';

function databaseUrl() {
  const line = fs.readFileSync(path.join(BACKEND, '.env'), 'utf8').split(/\r?\n/).find((l) => /^DATABASE_URL=/.test(l));
  if (!line) throw new Error('backend/.env has no DATABASE_URL');
  const url = new URL(line.replace(/^DATABASE_URL="?/, '').replace(/"$/, ''));
  const local = ['127.0.0.1', 'localhost'].includes(url.hostname) && url.port === '5433';
  if (!local || url.pathname !== `/${DEMO_DB}`) throw new Error('REFUSED: backend/.env does not point at the local demo database');
  return url;
}

async function connect(database) {
  const { Client } = require(path.join(BACKEND, 'node_modules/pg'));
  const url = databaseUrl();
  if (database) url.pathname = `/${database}`;
  const pg = new Client({ connectionString: url.toString() });
  await pg.connect();
  return pg;
}

module.exports = { connect, databaseUrl, BACKEND, DEMO_DB };
