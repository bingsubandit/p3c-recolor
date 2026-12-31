#!/usr/bin/env bash
# CI's quick gates, in one command (run from anywhere; also the git pre-push hook).
# CI's `quick` job runs `npm run check -- --without-vitest`, so this cannot drift from CI. `--without-vitest`
# leaves out the last step only: CI's `unit` shards run the same test files (tools/tests/test_ci_gate.py), so
# running them in `quick` as well cost 8 to 14 minutes for nothing. Without the flag (the pre-push hook) all runs.
# Not included: e2e, slow tier, mc shards, bench, wasm (CI only).
set -euo pipefail
vitest=1
case "${1-}" in
  '') ;;
  --without-vitest) vitest=0 ;;
  *)
    echo "usage: check.sh [--without-vitest]" >&2
    exit 2
    ;;
esac
# a hook run from a linked worktree exports GIT_DIR: without this the git repositories the tests make would be
# this one, and their commits would land on the branch being pushed
unset $(git rev-parse --local-env-vars)
cd "$(dirname "$0")/../app"
# the tests' temporary folders (the Python ones too) go into one folder, removed when this script ends
tmp=$(mktemp -d "${TMPDIR:-/tmp}/p3c-check-XXXXXX")
trap 'rm -rf "$tmp"' EXIT
export TMPDIR="$tmp"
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
step "piece registry equals its generator (data/benchmark/production/test_pieces.py)"
python3 -m unittest discover -s ../data/benchmark/production
step "RELEASE_STATUS.md is up to date (tools/release_status.py --check)"
python3 ../tools/release_status.py --check
step "prediction config manifest equals the code (config/prediction-config-v2.json)"
npm run --silent config:check
step "sudsy check (repo root)"
npx --yes @sudsylint/sudsy@0.0.4 check ..
step "build and bundle check (npm run build: tsc -b, vite build, check_bundle)"
npm run --silent build
if [ "$vitest" = 1 ]; then
  step "fast vitest tier (no lightmodel, calibration, slow)"
  npm run --silent test:fast
fi
echo
echo "check OK in $((SECONDS - start)) s"
