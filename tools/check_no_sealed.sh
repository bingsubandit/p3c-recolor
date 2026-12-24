#!/usr/bin/env bash
# Guard: no sealed data is tracked (project/research/stage1-plan-2026-12-15.md, section 3.7).
# Sealed measurement files (sealed*.json, sealed/ directories) and the Palette raw set (data/palette*) stay
# outside git (.gitignore). Fails on any tracked path that matches. Lists paths only, never opens a file.
set -euo pipefail
cd "$(dirname "$0")/.."
if hits=$(git ls-files | grep -iE '(^|/)sealed|^data/palette'); [ -n "$hits" ]; then
  echo "sealed or Palette raw data is tracked:" >&2
  echo "$hits" >&2
  exit 1
fi
echo "no sealed or Palette raw paths tracked"
