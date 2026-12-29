#!/usr/bin/env bash
# Several truths of s3c_finite_rehearsal.sim.ts one after the other (sim.yml, run in app/): TRUTHS=MUS:WHAT,...
set -euo pipefail
for pair in ${TRUTHS//,/ }; do
  MUA=0.02 TINT=1.3 MUS=${pair%%:*} WHAT=${pair#*:} npx vitest run -c sims/vitest.sims.config.ts sims/s3c_finite_rehearsal.sim.ts
done
