#!/usr/bin/env bash
# CI's quick gates, in one command (run from anywhere; also the git pre-push hook).
# CI's `quick` job runs `npm run check`, so this cannot drift from CI.
# Not included: e2e, slow tier, mc shards, bench, wasm, build (CI only).
set -euo pipefail
cd "$(dirname "$0")/../app"
start=$SECONDS
step() {
  echo
  echo "== $*"
}
step "typecheck (tsc -b --noEmit)"
npm run --silent typecheck
step "no project/ imports under app/src"
bash ../tools/check_no_project_imports.sh
step "no sealed or Palette raw data tracked"
bash ../tools/check_no_sealed.sh
step "documentation links, handoff fields, machine paths (tools/check_docs.py)"
python3 ../tools/check_docs.py
step "tools python tests (json_equal, verify_live)"
python3 -m unittest discover -s ../tools/tests -p 'test_json_equal.py'
python3 -m unittest discover -s ../tools/tests -p 'test_verify_live.py'
step "RELEASE_STATUS.md is up to date (tools/release_status.py --check)"
python3 ../tools/release_status.py --check
step "sudsy check (repo root)"
npx --yes @sudsylint/sudsy@0.0.4 check ..
step "fast vitest tier (no lightmodel, calibration, slow)"
npm run --silent test:fast
echo
echo "check OK in $((SECONDS - start)) s"
