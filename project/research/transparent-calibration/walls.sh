#!/usr/bin/env bash
# One job of card_walls.py on GitHub (sim.yml): walls.sh WALL|faces OUT
set -euo pipefail
cd "$(dirname "$0")"
if [ "$1" = faces ]; then
  python card_walls.py faces "$2"
else
  for w in 8 12 16 24; do python card_walls.py walls "$1" "$w" "$2"; done
fi
