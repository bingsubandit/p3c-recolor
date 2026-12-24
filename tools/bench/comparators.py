#!/usr/bin/env python3
"""Hex-only comparators of the production scorecard: Bambu FilamentMixer, Prusa ColorMix (published) and
Prusa ColorMix (refit). Reuses the implementations of tools/bench.py (bmm.py, prusa.py); no formula is written here.

    python3 tools/bench/comparators.py fit [--out FILE]      # refit the eleven Prusa constants, fitting set only
    python3 tools/bench/comparators.py predict JOB.json OUT.json

`fit` reads data/benchmark/prusa/fitting-set.jsonl and nothing else (never the holdout set, never a measurement of
our own prints) and writes data/benchmark/production/comparators/prusa-refit-fitting-set.json: the constants, the
number of mixes, the objective on them and the sha256 of the fitting set. `predict` reads a job
{"hexes": ["#rrggbb", ...] (slot 1 first), "recipes": [{"c": [1-based slots], "r": [ratios]}]} and writes
{"methods": {"bambu"|"prusa"|"prusa_refit": [[L, a, b], ...]}, "refit": {...provenance}}. Ratios reach Bambu as
integer percents, as in tools/bench.py (bambu_predict). Deterministic.
"""

import hashlib
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)

import prusa as PR  # noqa: E402
from bmm import blend_color_multi  # noqa: E402
from colorlib import de00, lab_of_hex  # noqa: E402

FITTING_SET = "data/benchmark/prusa/fitting-set.jsonl"
REFIT_FILE = "data/benchmark/production/comparators/prusa-refit-fitting-set.json"
METHODS = ("bambu", "prusa", "prusa_refit")


def sha256_file(rel):
    return hashlib.sha256(open(os.path.join(ROOT, rel), "rb").read()).hexdigest()


def fitting_mixes():
    """(parts, measured Lab) of every mix of Prusa's fitting set (a mix has two or more components)."""
    rows = []
    with open(os.path.join(ROOT, FITTING_SET)) as f:
        for line in f:
            r = json.loads(line)
            if len(r["combinations"]) < 2:
                continue
            lab = [r["lab"]["L"], r["lab"]["a"], r["lab"]["b"]]
            rows.append(
                ([(c["hex"].lower(), c["ratio"]) for c in r["combinations"]], lab)
            )
    return rows


def fit(out):
    rows = fitting_mixes()
    P = PR.refit(rows)
    mean = lambda P_: sum(de00(lab, PR.predict(p, P_)) for p, lab in rows) / len(rows)
    doc = {
        "schema": "prusa-refit-v1",
        "method": "tools/bench/prusa.py refit (coordinate descent on the mean dE00), all mixes of the fitting set",
        "fittingSet": FITTING_SET,
        "fittingSetSha256": sha256_file(FITTING_SET),
        "mixes": len(rows),
        "constants": P,
        "published": PR.PUBLISHED,
        "meanDE00OnFittingSet": {"published": mean(PR.PUBLISHED), "refit": mean(P)},
        "note": "in-sample on the fitting set by construction; never fitted on the Dec 13 card or any print of ours",
    }
    with open(out, "w") as f:
        json.dump(doc, f, indent=2)
        f.write("\n")
    print(f"wrote {out}: {len(rows)} mixes, mean dE00 {doc['meanDE00OnFittingSet']}")


def load_refit():
    doc = json.load(open(os.path.join(ROOT, REFIT_FILE)))
    if doc["fittingSetSha256"] != sha256_file(FITTING_SET):
        sys.exit(
            f"{REFIT_FILE} was fitted on another fitting set: run `python3 tools/bench/comparators.py fit`"
        )
    return doc


def predict(job_path, out):
    job = json.load(open(job_path))
    hexes = job["hexes"]
    refit = load_refit()
    res = {m: [] for m in METHODS}
    for rec in job["recipes"]:
        parts = [(hexes[c - 1].lower(), q) for c, q in zip(rec["c"], rec["r"])]
        hx = blend_color_multi(
            [h for h, _ in parts], [round(q * 100) for _, q in parts]
        )
        res["bambu"].append(list(lab_of_hex(hx)))
        res["prusa"].append(list(PR.predict(parts)))
        res["prusa_refit"].append(list(PR.predict(parts, refit["constants"])))
    with open(out, "w") as f:
        json.dump(
            {
                "methods": res,
                "refit": {
                    k: refit[k]
                    for k in ("fittingSet", "fittingSetSha256", "mixes", "constants")
                },
            },
            f,
        )


if __name__ == "__main__":
    a = sys.argv[1:]
    if a[:1] == ["fit"]:
        o = a[a.index("--out") + 1] if "--out" in a else os.path.join(ROOT, REFIT_FILE)
        os.makedirs(os.path.dirname(o), exist_ok=True)
        fit(o)
    elif a[:1] == ["predict"] and len(a) == 3:
        predict(a[1], a[2])
    else:
        sys.exit(__doc__)
