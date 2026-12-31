#!/usr/bin/env bash
# Builds the LOCAL demo database of the tutorial clips from nothing. Run from the repository root, after
# `node tools/guide-recorder/demo/prepare-env.cjs`. It DROPS and recreates the database `pc02_demo_clip`.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
cd "$ROOT/backend"
set -a && source ./.env && set +a
case "$DATABASE_URL" in
  *@127.0.0.1:5433/pc02_demo_clip*|*@localhost:5433/pc02_demo_clip*) ;;
  *) echo "REFUSED: DATABASE_URL is not the local demo database"; exit 2 ;;
esac
node -e "
const { Client } = require('./node_modules/pg');
(async () => {
  const u = new URL(process.env.DATABASE_URL); const name = u.pathname.slice(1); u.pathname = '/postgres';
  const pg = new Client({ connectionString: u.toString() }); await pg.connect();
  await pg.query('DROP DATABASE IF EXISTS ' + name + ' WITH (FORCE)');
  await pg.query('CREATE DATABASE ' + name);
  await pg.end(); console.log('database recreated: ' + name);
})().catch((e) => { console.error(e.message); process.exit(1); });
"
npx prisma db push --accept-data-loss
E2E_DB="$DATABASE_URL" node "$ROOT/tools/guide-recorder/demo/install-triggers.cjs"
npm run db:seed
npm run db:seed:features
npm run db:seed:quyen
npx ts-node prisma/seed-document-numbers.ts
echo "STACK-BUILT"
