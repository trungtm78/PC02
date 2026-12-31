#!/usr/bin/env bash
# Records scenes one after the other and keeps a database snapshot after each, so that a scene that fails can be
# recorded again from the state before it.
#   bash tools/guide-recorder/demo/record-seq.sh <clip slug> <snapshot prefix> <scene id> [<scene id> ...]
# Snapshots are named <prefix>-<scene id>. Stops at the first scene that fails.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
CLIP="$1"; PREFIX="$2"; shift 2
for SCENE in "$@"; do
  if ! bash "$ROOT/tools/guide-recorder/demo/record.sh" "$CLIP" --scene="$SCENE"; then
    echo "SEQ-STOPPED at $SCENE"
    exit 1
  fi
  node "$ROOT/tools/guide-recorder/demo/snapshot.cjs" save "$PREFIX-$SCENE" || exit 1
done
echo "SEQ-DONE"
