#!/usr/bin/env bash
# Guard: live code under app/src must not import from, or read files of, project/ (research, prints, notes).
# Comments may mention project/ paths; only import specifiers and file reads count.
set -euo pipefail
cd "$(dirname "$0")/.."
pat="(from|import|require|readFileSync|readFile|resolve|join|URL)[^;]*['\"\`][^'\"\`]*(\.\./)*project/"
if hits=$(grep -rnE "$pat" app/src --include='*.ts' --include='*.tsx' --include='*.mjs' --include='*.js' | grep -vE '^\S+:[0-9]+:\s*(//|\*|/\*)'); [ -n "$hits" ]; then
  echo "app/src must not import from or read project/:" >&2
  echo "$hits" >&2
  exit 1
fi
echo "no project/ imports under app/src"
