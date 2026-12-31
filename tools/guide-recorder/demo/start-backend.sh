#!/usr/bin/env bash
# Starts the demo backend in the foreground (run it in a background terminal). Port and database: backend/.env.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
cd "$ROOT/backend"
set -a && source ./.env && set +a
case "$DATABASE_URL" in
  *@127.0.0.1:5433/pc02_demo_clip*|*@localhost:5433/pc02_demo_clip*) ;;
  *) echo "REFUSED: DATABASE_URL is not the local demo database"; exit 2 ;;
esac
export FEATURE_FLAG_CACHE_TTL_MS=1000
exec npx nest start
