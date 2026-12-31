#!/usr/bin/env bash
# Starts the Vite dev server of the clips (port 5203, API of the demo backend) in the foreground.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
cd "$ROOT/frontend"
cp "$ROOT/tools/guide-recorder/demo/vite.demo.config.ts" ./vite.demo.local.ts
exec npx vite --config vite.demo.local.ts
