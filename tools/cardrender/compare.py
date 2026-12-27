#!/usr/bin/env python3
"""Draws against real photos' statistics. Run: python3 compare.py REAL.json NAME[,NAME] DRAWS.json ...
A real value passes when it lies in the central 95 % of the draws' values (criterion: README.md)."""

import json
import sys

import numpy as np
from scipy.stats import beta, binom

if __name__ == "__main__":
    with open(sys.argv[1]) as f:
        real = json.load(f)
    names = sys.argv[2].split(",")
    recs = []
    for p in sys.argv[3:]:
        with open(p) as f:
            recs += json.load(f)
    outside = total = 0
    print(
        f'{len(recs)} draws\n{"statistic":16s} {"2.5 %":>8s} {"median":>8s} {"97.5 %":>8s}  '
        + "  ".join(names)
    )
    for k in real[names[0]]:
        v = np.array([r["stats"][k] for r in recs], float)
        lo, med, hi = np.nanpercentile(v, [2.5, 50, 97.5])
        cells = []
        for n in names:
            x = real[n][k]
            ok = lo <= x <= hi
            outside += not ok
            total += 1
            cells.append(f'{x:8.3f}{" " if ok else "*"}')
        print(f"{k:16s} {lo:8.3f} {med:8.3f} {hi:8.3f}  " + " ".join(cells))
    limit = int(binom.ppf(0.95, total, 0.05))
    refused = sum(not r["found"] or bool(r["reasons"]) for r in recs)
    ci = lambda k, n: (
        0 if k == 0 else beta.ppf(0.025, k, n - k + 1),
        1 if k == n else beta.ppf(0.975, k + 1, n - k),
    )
    print(f"outside: {outside} of {total} (limit {limit})")
    print(
        f"refused: {refused} of {len(recs)} ({refused / len(recs):.0%}, 95 % {ci(refused, len(recs))[0]:.2f}..{ci(refused, len(recs))[1]:.2f});"
        f" real 0 of {len(names)} (0.00..{ci(0, len(names))[1]:.2f})"
    )
    print(
        "PASS"
        if outside <= limit and ci(refused, len(recs))[0] <= ci(0, len(names))[1]
        else "FAIL"
    )
