#!/bin/sh
# Lateral-bleed coupon A photo analysis, from the committed DNGs (data/photos/APC_000N.dng) to the verdict JSON.
# Usage (repo root, after `cd app && npm ci`): sh data/measurements/scripts/bleed_run.sh WORKDIR
# Writes WORKDIR/dec/*, WORKDIR/analysis.json, WORKDIR/verdict.json and the overlays in WORKDIR/overlays/; prints sha256 of the two JSONs.
set -e
W=$1; ROOT=$(pwd)
mkdir -p "$W/dec" "$W/overlays"
for n in 1 2 4 5 6; do
  (cd app && npx tsx ../data/measurements/scripts/bleed_decode.ts "$ROOT/data/photos/APC_000$n.dng" "$W/dec/APC_000$n" >/dev/null)
done
python3 -I data/measurements/scripts/bleed_analyze.py "$W/dec" "$W/analysis.json" "$W/overlays" >/dev/null
python3 -I data/measurements/scripts/bleed_verdict.py "$W/analysis.json" "$W/verdict.json"
python3 -I data/measurements/scripts/bleed_exploratory.py "$W/dec" "$W/analysis.json" "$W/exploratory.json"
python3 -I data/measurements/scripts/bleed_expl_report.py "$W/exploratory.json" "$W/exploratory.md"
sha256sum "$W/analysis.json" "$W/verdict.json" "$W/exploratory.json" "$W/exploratory.md" "$W"/overlays/*.png "$W"/overlays_expl/*.png | sed "s#$W/##"
