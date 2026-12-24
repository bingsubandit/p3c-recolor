#!/usr/bin/env python3
"""Dump the parts of the v3 calibration plate (geometry section of calplate_v3_make.py) as JSON.

Usage: dump_calplate_v3.py [GENERATOR.py] > app/tests/fixtures/calplate_v3_parts.json
       then app/node_modules/.bin/sudsy format app/tests/fixtures/calplate_v3_parts.json
The generator's geometry and recipe section is executed as is (everything before its 3mf writing
section); the output is the parity reference for app/src/lib/calibration/v3/plate.test.ts.
"""

import json, sys

GEN = (
    sys.argv[1]
    if len(sys.argv) > 1
    else "project/calibration/generators/calplate_v3_make.py"
)
src = open(GEN).read()
head = src.split(
    "# ---------------------------------------------------------------- 3mf writing"
)[0]
head = head.replace(
    "OUTDIR = sys.argv[1] if len(sys.argv) > 1 else", "OUTDIR = None or"
)
ns = {}
# runs a patched head of our own generator source, not external input
# sudsy-disable-next-line no-eval
exec(compile(head, GEN, "exec"), ns)
parts = []
for name, slot, V, F, kind in ns["PARTS"]:
    lo = [min(v[k] for v in V) for k in range(3)]
    hi = [max(v[k] for v in V) for k in range(3)]
    parts.append(
        {
            "name": name,
            "slot": slot,
            "kind": kind,
            "min": lo,
            "max": hi,
            "faces": len(F),
        }
    )
mixed = []
for k, (lab, rec) in enumerate(ns["mixed"]):
    pairs = sorted(rec.items())
    mixed.append(
        {
            "slot": 6 + k,
            "label": lab,
            "components": ",".join(str(s) for s, _ in pairs),
            "ratios": ",".join("%.4f" % (p / 100) for _, p in pairs),
        }
    )
json.dump(
    {
        "generator": "calplate_v3_make.py",
        "towerXY": list(ns["TOWER_XY"]),
        "parts": parts,
        "mixed": mixed,
    },
    sys.stdout,
    indent=1,
)
print()
