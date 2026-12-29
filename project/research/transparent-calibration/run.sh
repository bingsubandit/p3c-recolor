#!/usr/bin/env bash
# Everything behind transparent-calibration-design-2026-12.md: bash run.sh (about 20 minutes on 4 cores; needs numpy,
# scipy, numba and `npm ci` in app/). Text goes to results.txt. Synthetic optics only, no measured data.
set -euo pipefail
cd "$(dirname "$0")"
app=$(cd ../../../app && pwd)
sim() { (cd "$app" && npx vitest run -c sims/vitest.sims.config.ts "sims/$1.sim.ts" >/dev/null); }
{
  echo "== check_model.py"
  sim transcal_check
  python3 check_model.py
  echo
  echo "== lead_check.py"
  python3 lead_check.py
  echo
  echo "== leak.py"
  python3 leak.py
  echo
  echo "== frozen_truth.py and transcal_frozen.sim.ts"
  python3 frozen_truth.py
  sim transcal_frozen
  python3 -c "
import json
for r in json.load(open('frozen-size.json')):
    print(r['plantedScattering'], r['tile'], 'read', r['readMm'], 'mm: form', r['chosen'], 'absorption', r['absorption'], 'scattering ratio', r['scatteringRatio'], '| held out, boards', r['heldOutBoards'], 'behind', r['heldOutBehind'])"
  echo
  echo "== physics.py, design.py"
  python3 physics.py
  python3 design.py
  echo
  echo "== verify.py"
  python3 verify.py
  echo
  echo "== card_walls.py (its results are made by walls.sh on GitHub)"
  python3 card_walls.py check
} 2>&1 | tee results.txt
python3 draw.py
