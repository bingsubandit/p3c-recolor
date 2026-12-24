#!/usr/bin/env bash
# Print V post-V1 fit and predict, local run (see RUN-LOCAL.md). Run from the repo's app/ directory:
#   OUT=$HOME/blackv-fit JOBS=10 bash ../project/test-prints/black-V/post-V1/run_local.sh
# One vitest process (one thread) per variant and fit seed; the noise rule of app/sims/black_v_fit_predict.sim.ts decides
# whether a variant is rerun at double PHOTONS_FIT. Every round is appended to $OUT/rounds.log. Portable to macOS bash 3.2.
set -u
V=../project/test-prints/black-V/post-V1
OUT=${OUT:-$HOME/blackv-fit}
JOBS=${JOBS:-10}
P0=${PHOTONS_FIT:-64000}
export MEASURED=$V/measured-V1.json PHOTONS_FINAL=${PHOTONS_FINAL:-1000000} APP_COMMIT=$(git rev-parse HEAD)
mkdir -p "$OUT"
queue="P0r $P0
G0 $P0
G1 $P0
G2 $P0"
round=0
while [ "$round" -lt 6 ]; do
  round=$((round + 1))
  echo "=== round $round $(date -u +%FT%TZ): $(echo "$queue" | tr '\n' ';')" | tee -a "$OUT/rounds.log"
  echo "$queue" | while read -r v p; do
    for s in 0 1; do
      [ -f "$OUT/fit-$v-s$s-p$p.json" ] || echo "$v $s $p"
    done
  done | xargs -P "$JOBS" -L 1 sh -c 'PMODE=fit VARIANT=$0 SEED=$1 PHOTONS_FIT=$2 OUT='"$OUT"' npx vitest run -c sims/vitest.sims.config.ts sims/black_v_fit_predict.sim.ts --silent=false > '"$OUT"'/log-$0-s$1-p$2.txt 2>&1'
  PMODE=merge SHARDS="$OUT" OUT="$OUT/final" npx vitest run -c sims/vitest.sims.config.ts sims/black_v_fit_predict.sim.ts --silent=false >"$OUT/merge-round$round.txt" 2>&1
  status=$?
  grep -E "NOISE|SELECT|NEXT|MISSING" "$OUT/merge-round$round.txt" | tee -a "$OUT/rounds.log"
  if [ "$status" -eq 0 ]; then
    echo "NOISE RULE PASSED for all variants; predictions in $OUT/final" | tee -a "$OUT/rounds.log"
    exit 0
  fi
  queue=$(grep '^NEXT ' "$OUT/merge-round$round.txt" | sed 's/^NEXT //' | sort -u)
  [ -n "$queue" ] || {
    echo "merge failed without a NEXT list: see $OUT/merge-round$round.txt"
    exit 2
  }
done
echo "noise rule not met after 6 rounds"
exit 1
