#!/usr/bin/env bash
# CI's quick gates, in one command (run from anywhere; also the git pre-push hook).
# CI's `quick` job runs `npm run check`, so this cannot drift from CI.
# Not included: e2e, slow tier, mc shards, bench, wasm (CI only).
set -euo pipefail
# a hook run from a linked worktree exports GIT_DIR: without this the git repositories the tests make would be
# this one, and their commits would land on the branch being pushed
unset $(git rev-parse --local-env-vars)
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
step "saved data of released builds is only added to (tools/check_frozen.py, needs the full history)"
python3 ../tools/check_frozen.py
step "tools python tests (every test in tools/tests)"
python3 -m unittest discover -s ../tools/tests
step "RELEASE_STATUS.md is up to date (tools/release_status.py --check)"
python3 ../tools/release_status.py --check
step "prediction config manifest equals the code (config/prediction-config-v1.json, stage 2 S8)"
npm run --silent config:check
step "sudsy check (repo root)"
npx --yes @sudsylint/sudsy@0.0.4 check ..
step "build and bundle check (npm run build: tsc -b, vite build, check_bundle)"
npm run --silent build
step "fast vitest tier (no lightmodel, calibration, slow)"
npm run --silent test:fast
echo
echo "check OK in $((SECONDS - start)) s"
