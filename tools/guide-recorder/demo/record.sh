#!/usr/bin/env bash
# Records the clips of docs/user-manual/video on the local demo stack.
#   bash tools/guide-recorder/demo/record.sh 01-to-nhom-quyen-va-bao-cao-dong [--scene=03] [--assemble]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
CLIP="$1"; shift
cd "$ROOT"
exec node tools/guide-recorder/run-all.mjs --only="$CLIP" \
  --out="$ROOT/docs/user-manual/video" \
  --base-url="http://127.0.0.1:${DEMO_WEB_PORT:-5203}" \
  --api-url="http://127.0.0.1:${DEMO_API_PORT:-3936}/api/v1" \
  --viewport=1366x768 --sub-band=84 "$@"
