#!/usr/bin/env bash
# Contact sheets for LOOKING at a clip before it is shown to anyone: one frame every N seconds, four per sheet.
#   bash tools/guide-recorder/demo/sheet.sh <video> <every seconds> <output prefix>
# Frame k (from 0, left to right, top to bottom, sheet after sheet) is near second N/2 + k*N.
set -euo pipefail
V="$1"; E="$2"; P="$3"
rm -f "$P"-*.jpg
ffmpeg -hide_banner -loglevel error -y -i "$V" -vf "fps=1/$E,scale=683:-1,tile=2x2" -q:v 3 "$P-%02d.jpg"
ls "$P"-*.jpg | wc -l
