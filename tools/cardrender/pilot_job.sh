#!/bin/sh
# One job of the pilot on GitHub (sim.yml): PART of 4 draws 50 normal photos and a few of every other family.
# Env: PART (0..3), SIM_IN (the transport blocks), SIM_OUT. Run from app/.
set -e
T=$(ls "$SIM_IN"/transport_*.npz | tr '\n' ',' | sed 's/,$//')
R=../tools/cardrender
python3 "$R/pilot.py" "$T" "$SIM_OUT/normal_$PART.json" $((PART * 50 + 1)) $((PART * 50 + 50))
for family in coloured mixed sheen glare shadow overexposed blurred cut back noisefree; do
  python3 "$R/pilot.py" "$T" "$SIM_OUT/${family}_$PART.json" $((PART * 3 + 1)) $((PART * 3 + 3)) --family "$family"
done
for factor in sheen blur glare shadow level noise gradient; do
  if [ $((PART % 4)) -eq 0 ]; then
    python3 "$R/pilot.py" "$T" "$SIM_OUT/series-${factor}.json" 0 7 --family "series-$factor"
  fi
done
