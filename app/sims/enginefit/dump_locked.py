"""Dump the locked-set rows of tools/bench.py (check print, model test print, Prusa holdout and fitting set with the
benchmark's CV folds) as JSON for locked.sim.ts: python3 sims/enginefit/dump_locked.py OUT.json"""

import json
import os
import random
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "tools"))
sys.path.insert(0, os.path.join(ROOT, "tools", "bench"))
import bench  # noqa: E402

led = bench.ledger_datasets()
prs = bench.prusa_datasets()
out = {}
for ds in led:
    out[ds["name"]] = dict(
        rows=[
            dict(
                id=it["id"],
                comps=[bench.SLOT[k] for k, _ in it["mix"]],
                ratios=[q for _, q in it["mix"]],
                lab=it["lab"],
            )
            for it in ds["rows"]
        ]
    )
for ds in prs:
    idx = list(range(len(ds["rows"])))
    random.seed(bench.CV_SEED)
    random.shuffle(idx)
    folds = [sorted(idx[f :: bench.CV_FOLDS]) for f in range(bench.CV_FOLDS)]
    out[ds["name"]] = dict(
        folds=folds,
        td=ds["td"],
        rows=[
            dict(
                id=it["id"],
                hex=[h for h, _ in it["parts"]],
                ratios=[q for _, q in it["parts"]],
                lab=it["lab"],
            )
            for it in ds["rows"]
        ],
    )
json.dump(out, open(sys.argv[1], "w"))
print({k: len(v["rows"]) for k, v in out.items()})
