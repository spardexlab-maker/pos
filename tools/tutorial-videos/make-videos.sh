#!/usr/bin/env bash
# Records the Arabic tutorial videos from the real app (see README.md in this folder).
# Needs: Node 22+, Playwright with Chromium, ffmpeg, and the license PRIVATE key:
#   SPARDEX_PRIVATE_KEY=/path/spardex-license-PRIVATE.pem bash tools/tutorial-videos/make-videos.sh [01 02 ...]
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
export TUT_WORK="${TUT_WORK:-${TMPDIR:-/tmp}/spardex-tutorials}"
[ -f "${SPARDEX_PRIVATE_KEY:-}" ] || { echo "Set SPARDEX_PRIVATE_KEY to the license private key file"; exit 1; }
mkdir -p "$TUT_WORK/out"
DEMO="$TUT_WORK/demo-clean"
if [ ! -f "$DEMO/data/super_pos.db" ]; then
  echo "== building the demo shop (3,000 products, 30 days of sales)"
  rm -rf "$DEMO"; mkdir -p "$DEMO"
  SUPER_POS_DATA_DIR="$DEMO" node "$ROOT/scripts/seed-iraq-catalog.js" --count 3000 >/dev/null
  SPARDEX_TRIAL_MARKER="$DEMO/mk.dat" SUPER_POS_DATA_DIR="$DEMO" PORT=3990 node "$ROOT/server.js" >/dev/null 2>&1 & SRV=$!
  sleep 3
  node "$HERE/seed-demo.js" "$TUT_WORK/plan.json"
  kill $SRV; sleep 1
  node "$HERE/backdate.js" "$DEMO/data/super_pos.db" "$TUT_WORK/plan.json"
fi
echo "== recording"
node "$HERE/scenes.js" "$@"
echo "== full video"
cd "$TUT_WORK/out"
ls [0-9][0-9]-*.mp4 | sort | sed "s/.*/file '&'/" > list.txt
ffmpeg -y -loglevel error -f concat -safe 0 -i list.txt -c copy "00-الشرح-الكامل.mp4"
echo "Videos in: $TUT_WORK/out"
