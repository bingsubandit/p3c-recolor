"""Appends the Dec 13 card measurements re-read by the back-lit detector (APC_0056, 0057, 0059, 0060) to
data/measurements/measurements.json and README.md. The first ledger entry (card_dec13_ledger.py) holds the earlier
detector's readings of 0056 and 0060; those stay. Deterministic; inputs: project/test-prints/card-2026-12-13/intake/
{measured-dll.json, measured-e2c-bases-dll.json, intake-dll.json}.
Run once from the repo root: python3 data/measurements/scripts/card_dec13_ledger_dll.py"""

import json

D = "project/test-prints/card-2026-12-13"
M = json.load(open(D + "/intake/measured-dll.json"))
R = json.load(open(D + "/intake/measured-e2c-bases-dll.json"))
I = json.load(open(D + "/intake/intake-dll.json"))
plan = I["plan"]
unread = {
    r["photo"]: {u[0]: u[1] for u in r.get("unreadable", [])}
    for r in I["intake"]
    if r.get("corners")
}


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


PRINT = "P3C calibration card (Dec 13)"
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
                "print": PRINT,
                "date": "2026-12-13",
                "photo": p["photo"],
                "detector": "back-lit (DLL), Dec 15",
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
                    D + "/intake/measured-dll.json",
                    D + "/intake/measured-e2c-bases-dll.json",
                    D + "/score/scores-dll.json",
                ],
            }
        )
    for i in range(16):
        if not any(x["index"] == i for x in p["nubs"]):
            ledger.append(
                {
                    "print": PRINT,
                    "date": "2026-12-13",
                    "photo": p["photo"],
                    "detector": "back-lit (DLL), Dec 15",
                    "swatch": f"cell {i + 1}",
                    "recipe": plan[i],
                    "measured": "unreadable (" + unread[p["photo"]][i] + ")",
                    "predicted": None,
                    "dE": None,
                    "source": [D + "/intake/intake-dll.json"],
                }
            )
mj = json.load(open("data/measurements/measurements.json"))
mj += ledger
json.dump(
    mj, open("data/measurements/measurements.json", "w"), indent=1, ensure_ascii=False
)
f = lambda v: " ".join("%.4f" % x for x in v)
t = """
## 3b. P3C calibration card, Dec 13 print, read by the back-lit detector (photos APC_0056, 0057, 0059, 0060). Measured 2026-12-15

- Files: `project/test-prints/card-2026-12-13/` (`intake/intake-dll.json`, `intake/measured-dll.json`, `intake/measured-e2c-bases-dll.json`, `score/scores-dll.json`). Every row carries `"detector": "back-lit (DLL), Dec 15"` in `measurements.json`.
- Photos: APC_0057, 0059 (new) and APC_0056, 0060 (the section 3 photos read again by the new detector, so the corners and the strip windows differ slightly from section 3). APC_0056: 14 of 16 cells readable (cells 6 and 7: G4); 0057, 0059 and 0060: 16 of 16. APC_0058 is refused (80 % of its strip edges found).
- Normalization and Lab: as in section 3 (`measureCard`, method `kw`, per cell with its own black and white strips; intake bases and E2c bases; se is the pipeline's standard error of lin).
- Per-cell dE00 against the pre-registered predictions: `score/README.md` ("Added photos 0057 and 0059") and `scores-dll.json`.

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
