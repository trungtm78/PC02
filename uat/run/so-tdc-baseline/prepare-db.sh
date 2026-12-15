#!/usr/bin/env bash
# Fresh scratch database for the baseline run. LOCAL ONLY. Drops and recreates exactly one database: pc02_uat_so_tdc.
# Run from the repository root (Git Bash):  bash uat/run/so-tdc-baseline/prepare-db.sh
set -euo pipefail
DB=pc02_uat_so_tdc
PGBIN="/c/Program Files/PostgreSQL/18/bin"
export PGPASSWORD="${PGPASSWORD:?set PGPASSWORD to the local PostgreSQL superuser password}"
export DATABASE_URL="postgresql://postgres:${PGPASSWORD}@127.0.0.1:5433/${DB}"
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"

"$PGBIN/psql" -h 127.0.0.1 -p 5433 -U postgres -d postgres -q -c "DROP DATABASE IF EXISTS ${DB}" -c "CREATE DATABASE ${DB}"
cd "$ROOT/backend"
# `prisma migrate deploy` cannot build an EMPTY database in this repository: the first migration
# (20260227000000_add_case_metadata) alters a table `cases` that no migration creates (P3009 / 42P01).
# The schema is therefore pushed and the trigger sections of the migrations installed, as tools/uat-quy-trinh does.
npx prisma db push
E2E_DB="$DATABASE_URL" node ../tools/uat-quy-trinh/install-triggers.cjs
# The seed wants a first administrator password; it is generated here, never printed and never used by the run.
SEED_ADMIN_PASSWORD="Seed-$(node -e 'console.log(require("crypto").randomUUID())')!" npm run db:seed
npm run db:seed:features
npm run db:seed:crimes
npm run db:seed:quyen
npx ts-node prisma/seed-document-numbers.ts
echo "READY ${DB}"
