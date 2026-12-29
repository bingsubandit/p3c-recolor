#!/usr/bin/env python3
"""The rehearsal results as tables (python summary.py): rehearsal/*.json, written by s3c_finite_rehearsal.sim.ts."""

import json
from pathlib import Path

rows = [
    json.loads(f.read_text())
    for f in (Path(__file__).parent / "rehearsal").glob("*.json")
]
rows.sort(
    key=lambda r: (r["what"] != "as assumed", r["what"], r["planted"]["musClear"])
)


def verdicts(runs, arm):
    v = [x[arm]["verdicts"] for x in runs]
    return " ".join(
        "/".join(
            str(sum(y[k] == "pass" for y in v)) for k in ("pure", "mixture-calibrated")
        )
        for _ in (0,)
    )


twice = 0
for r in rows:
    print(f"{r['what']}, scattering {r['planted']['musClear']}")
    for arm in ("finite", "frozen"):
        runs = r["report"]
        p = [x[arm]["params"] for x in runs]
        rng = lambda k: f"{min(q[k] for q in p):.4f}-{max(q[k] for q in p):.4f}"
        pure = [x[arm]["pure"] for x in runs]
        mix = [x[arm]["mixtures"] for x in runs]
        part = lambda v, back: max(
            e for run in v for i, e in enumerate(run) if (i % 3 == 2) == back
        )
        med = lambda v: max(sorted(run[2::3])[1] for run in v)
        print(
            f"  {arm}: absorption {rng('muaClear')} scattering {rng('musClear')} tint {rng('tint')} | worst pure: boards {part(pure, False):.2f} behind {part(pure, True):.2f} (median {med(pure):.2f}) | worst mixtures: boards {part(mix, False):.2f} behind {part(mix, True):.2f} (median {med(mix):.2f}) | passes of 3, pure/mixtures {verdicts(runs, arm)}"
        )
    if r["what"] == "as assumed":
        d = max(
            abs(a - b)
            for a, b in zip(r["boardsTwice"]["pure"], r["report"][0]["finite"]["pure"])
        )
        twice = max(twice, d)
print(f"board photos twice as often: errors change by at most {twice:.2f} dE00")
