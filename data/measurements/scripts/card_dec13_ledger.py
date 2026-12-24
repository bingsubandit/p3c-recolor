"""Appends the Dec 13 card measurements (APC_0056, APC_0060) to data/measurements/measurements.json and README.md.
Deterministic; inputs: project/test-prints/card-2026-12-13/intake/{measured.json,measured-e2c-bases.json,intake-after-fix.json}.
Run once from the repo root: python3 data/measurements/scripts/card_dec13_ledger.py"""

import json

D = "project/test-prints/card-2026-12-13"
M = json.load(open(D + "/intake/measured.json"))
R = json.load(open(D + "/intake/measured-e2c-bases.json"))
plan = json.load(open(D + "/intake/intake-after-fix.json"))["plan"]


def lab(l):
    m = [
        [0.4124564, 0.3575761, 0.1804375],
        [0.2126729, 0.7151522, 0.0721750],
        [0.0193339, 0.1191920, 0.9503041],
    ]
    xyz = [sum(m[i][j] * l[j] for j in range(3)) for i in range(3)]
    w = [0.95047, 1, 1.08883]
    f = lambda t: t ** (1 / 3) if t > 216 / 24389 else (24389 / 27 * t + 16) / 116
    fx, fy, fz = [f(xyz[i] / w[i]) for i in range(3)]
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)]


ledger = []
for p, pr in zip(M, R):
    for n in p["nubs"]:
        i = n["index"]
        r = [x for x in pr["nubs"] if x["index"] == i][0]
        name = (
            ("cell %d" % (i + 1))
            if i < 16
            else ("K reference" if i == 16 else "W reference")
        )
        ledger.append(
            {
                "print": "P3C calibration card (Dec 13)",
                "date": "2026-12-13",
                "photo": p["photo"],
                "swatch": name,
                "recipe": plan[i],
                "measured": {
                    "raw_lin": n["raw"],
                    "lin": n["lin"],
                    "lab": [round(x, 2) for x in lab(n["lin"])],
                    "se": n.get("se"),
                    "lin_E2c_bases": r["lin"],
                    "lab_E2c_bases": [round(x, 2) for x in lab(r["lin"])],
                },
                "normalisation": {
                    "method": n["norm"],
                    "perNub": n["perNub"],
                    "whiteBase": n["whiteBase"],
                    "blackBase": n["blackBase"],
                    "E2c_whiteBase": [0.85] * 3,
                    "E2c_blackBase": [0.02] * 3,
                    "stripBandsK": n.get("bands", {}).get("k"),
                    "stripBandsW": n.get("bands", {}).get("w"),
                },
                "predicted": None,
                "dE": None,
                "source": [
                    D + "/intake/measured.json",
                    D + "/intake/measured-e2c-bases.json",
                    D + "/score/scores.json",
                ],
            }
        )
    for i in range(16):
        if not any(x["index"] == i for x in p["nubs"]):
            ledger.append(
                {
                    "print": "P3C calibration card (Dec 13)",
                    "date": "2026-12-13",
                    "photo": p["photo"],
                    "swatch": f"cell {i + 1}",
                    "recipe": plan[i],
                    "measured": "unreadable (the measuring spot straddles an edge of its own black or white strip)",
                    "predicted": None,
                    "dE": None,
                    "source": [D + "/intake/intake-after-fix.json"],
                }
            )
mj = json.load(open("data/measurements/measurements.json"))
mj += ledger
json.dump(
    mj, open("data/measurements/measurements.json", "w"), indent=1, ensure_ascii=False
)
f = lambda v: " ".join("%.4f" % x for x in v)
t = """
## 3. P3C calibration card, Dec 13 print (photos APC_0056, APC_0060). Measured 2026-12-15

- Files: `project/test-prints/card-2026-12-13/` (`layout.json`, `intake/measured.json`, `intake/measured-e2c-bases.json`, `score/`)
- Photos: APC_0056 (14 of 16 cells readable; cells 6 and 7 unreadable: the measuring spot straddles an edge of its own strip) and APC_0060 (16 of 16). APC_0057 and 0059 were refused by the detector and 0058 is off-angle: not measured.
- Normalization: shipped card pipeline (`measureCard`, method `kw`, per cell with its own black and white strips): lin = (raw - K)/(W - K) x (bW - bK) + bK. Intake bases: bW 0.85 0.85 0.85, bK 0.02213 0.02226 0.02546 (owner fit; used for arms E0, E2, H). Arms E2c and E2c-rb1 are scored on bW 0.85, bK 0.02 (own clean model). Both readings are stored per swatch in `measurements.json` (`lin`, `lin_E2c_bases`, each with Lab). A channel at the pipeline floor (1e-5) is stored as the floor (yellow cell, blue).
- Lab is derived from lin with the D65 project formula. se is the pipeline's standard error of lin per channel. The K and W reference nubs (plan indices 16 and 17) carry no se or bands, and their lin equals the black and white base by construction. The strip bands (K and W) of the cells are in `measurements.json`.
- Predictions, per-arm dE00 and signed deltas: `project/test-prints/card-2026-12-13/score/README.md` and `scores.json`.

| Photo | Cell | Recipe | lin (intake bases) | se | Lab (intake bases) | Lab (E2c bases) |
| --- | --- | --- | --- | --- | --- | --- |
"""
for e in ledger:
    m = e["measured"]
    if isinstance(m, str):
        t += (
            f"| {e['photo'][:8]} | {e['swatch']} | {e['recipe']} | unreadable | | | |\n"
        )
        continue
    t += f"| {e['photo'][:8]} | {e['swatch']} | {e['recipe']} | {f(m['lin'])} | {f(m['se']) if m['se'] else ''} | {' '.join('%.2f' % x for x in m['lab'])} | {' '.join('%.2f' % x for x in m['lab_E2c_bases'])} |\n"
open("data/measurements/README.md", "a").write(t)
print(len(ledger))
