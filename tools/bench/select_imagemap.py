#!/usr/bin/env python3
"""Choose the ImageMap layer mapping on Prusa's FITTING set only (never the holdout or the ledger).

Grid: order x layer height h x depth D x lightness definition. Criterion: median CIEDE2000 on the fitting-set
mixes. Cross-validation by filament: the 24 filaments go into 4 folds (seed 1); for each fold the grid is searched on
the mixes that contain none of its filaments and scored on the mixes that contain one (counted once, first fold).
Prints the CV score, the per-fold choices and the final choice (all fitting-set mixes).

    python3 tools/bench/select_imagemap.py
"""

import itertools
import json
import os
import random
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, ".."))

import baselines as B  # noqa: E402
from colorlib import de00, median  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(HERE))
GRID = list(itertools.product(
    ["listed", "listed_rev", "ratio_desc", "ratio_asc", "interleave"],
    [0.04, 0.08, 0.16, 0.2], [12, 24, 48], ["Y", "Lstar"]))  # fmt: skip


def load():
    import bench  # tools/bench.py shares the dataset reader

    return next(d for d in bench.prusa_datasets() if d["name"] == "prusa-fitting")


def score(rows, td, cfg):
    o, h, D, k = cfg
    return median(
        [de00(r["lab"], B.imagemap(r["parts"], td, o, h, D, k)) for r in rows]
    )


def best(rows, td):
    return min(GRID, key=lambda c: (score(rows, td, c), c))


def main():
    ds = load()
    rows, td = ds["rows"], ds["td"]
    fils = sorted({h for r in rows for h, _ in r["parts"]})
    random.seed(1)
    random.shuffle(fils)
    fold_of = {f: i % 4 for i, f in enumerate(fils)}
    errs, seen = [], set()
    for f in range(4):
        train = [r for r in rows if all(fold_of[h] != f for h, _ in r["parts"])]
        test = [
            r
            for j, r in enumerate(rows)
            if j not in seen and any(fold_of[h] == f for h, _ in r["parts"])
        ]
        seen |= {j for j, r in enumerate(rows) if r in test}
        c = best(train, td)
        e = [de00(r["lab"], B.imagemap(r["parts"], td, *c[:1], *c[1:])) for r in test]
        errs += e
        print(
            f"fold {f}: train n={len(train)} choice {c}; held-out n={len(test)} median {median(e):.2f}"
        )
    print(f"CV (by filament) median over {len(errs)} mixes: {median(errs):.2f}")
    c = best(rows, td)
    e = [de00(r["lab"], B.imagemap(r["parts"], td, *c)) for r in rows]
    print("final choice on all fitting mixes:", c, f"in-sample median {median(e):.2f}")
    print("top 8 configs:")
    for cc in sorted(GRID, key=lambda c: (score(rows, td, c), c))[:8]:
        print("  ", cc, f"{score(rows, td, cc):.2f}")


if __name__ == "__main__":
    main()
