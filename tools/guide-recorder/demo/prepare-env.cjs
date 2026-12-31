/**
 * Points backend/.env of THIS worktree at the demo database and the demo port. Prints key names only, never values.
 *
 *   node tools/guide-recorder/demo/prepare-env.cjs
 */
const fs = require('node:fs');
const path = require('node:path');

const file = path.join(__dirname, '../../../backend/.env');
const DB = process.env.DEMO_DB_NAME || 'pc02_demo_clip';
const PORT = process.env.DEMO_API_PORT || '3936';

const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
const out = lines.map((line) => {
  if (/^DATABASE_URL=/.test(line)) {
    const quoted = /^DATABASE_URL="/.test(line);
    const raw = line.replace(/^DATABASE_URL="?/, '').replace(/"$/, '');
    const url = new URL(raw);
    if (!['127.0.0.1', 'localhost'].includes(url.hostname)) throw new Error('REFUSED: DATABASE_URL is not local');
    url.pathname = `/${DB}`;
    return `DATABASE_URL=${quoted ? '"' : ''}${url.toString()}${quoted ? '"' : ''}`;
  }
  if (/^PORT=/.test(line)) return `PORT=${PORT}`;
  return line;
});
if (!out.some((l) => /^PORT=/.test(l))) out.push(`PORT=${PORT}`);
fs.writeFileSync(file, out.join('\n'));
const check = new URL(out.find((l) => /^DATABASE_URL=/.test(l)).replace(/^DATABASE_URL="?/, '').replace(/"$/, ''));
console.log(`database: ${check.hostname}:${check.port}${check.pathname}  port: ${PORT}`);
console.log('keys:', out.map((l) => (l.match(/^([A-Z0-9_]+)=/) || [])[1]).filter(Boolean).join(' '));
