#!/usr/bin/env python3
"""wide.txt (s3c_finite_check.sim.ts, STEP=wide) against the exact slab solution of ../transparent-calibration/optics.py."""

import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "transparent-calibration"))
import optics as o  # noqa: E402

ang = o.Angles(streams=24)
worst = 0
with open(os.path.join(HERE, "wide.txt")) as f:
    for line in f:
        bg, mua, mus, t, v, se = re.match(
            r"wide (.) mua (\S+) mus (\S+) t (\S+): traced (\S+) \+- (\S+),", line
        ).groups()
        lay = o.layer(ang, float(mua), float(mus), float(t))
        r = dict(W=0.85, K=0.022, T=0.8)[bg]
        x = (
            o.back(ang, lay, r)[0]
            if bg == "T"
            else o.front(ang, lay, o.air_board(ang, r))[0]
        )
        z = (float(v) - x) / float(se)
        worst = max(worst, abs(z))
        print(
            f"{bg} absorption {mua} scattering {mus} thickness {t}: traced {v} +- {se}, exact {x:.5f}, "
            f"difference {float(v) - x:+.5f} ({z:+.1f} standard errors)"
        )
print(f"largest difference {worst:.1f} standard errors")
