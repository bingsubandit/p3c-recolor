"""Appends the Dec 13 card measurements of APC_0056 and APC_0060 re-read by the CURRENT detector (c8d0bf1 and later,
DETECTOR_VERSION back-lit-dll-2026-12-15-gn-converged) to data/measurements/measurements.json and README.md, labels the
earlier back-lit rows (card_dec13_ledger_dll.py) with their detector (c8d0bf1^, back-lit-dll-2026-12-15-pre-c8d0bf1),
and notes the drift between the two. The old rows stay. Deterministic; inputs: project/test-prints/card-2026-12-13/
intake/{measured-current.json, measured-e2c-bases-current.json, intake-current.json} (made by
app/sims/card_ledger_current.sim.ts). Run once from the repo root:
python3 data/measurements/scripts/card_dec13_ledger_current.py"""

import json

D = "project/test-prints/card-2026-12-13"
OLD = "back-lit-dll-2026-12-15-pre-c8d0bf1"
NEW = "back-lit-dll-2026-12-15-gn-converged"
M = json.load(open(D + "/intake/measured-current.json"))
R = json.load(open(D + "/intake/measured-e2c-bases-current.json"))
I = json.load(open(D + "/intake/intake-current.json"))
plan = I["plan"]
unread = {r["photo"]: {u[0]: u[1] for u in r["unreadable"]} for r in I["intake"]}
mj = json.load(open("data/measurements/measurements.json"))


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
                "detector": "back-lit (DLL), c8d0bf1 convergence fix",
                "detectorVersion": NEW,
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
                    D + "/intake/measured-current.json",
                    D + "/intake/measured-e2c-bases-current.json",
                    D + "/intake/intake-current.json",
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
                    "detector": "back-lit (DLL), c8d0bf1 convergence fix",
                    "detectorVersion": NEW,
                    "swatch": f"cell {i + 1}",
                    "recipe": plan[i],
                    "measured": "unreadable (" + unread[p["photo"]][i] + ")",
                    "predicted": None,
                    "dE": None,
                    "source": [D + "/intake/intake-current.json"],
                }
            )

# drift against the old rows of the same photo and cell
old = {
    (r["photo"], r["swatch"]): r
    for r in mj
    if r.get("detector") == "back-lit (DLL), Dec 15" and isinstance(r["measured"], dict)
}
dl = db = 0.0
for e in ledger:
    o = old.get((e["photo"], e["swatch"]))
    if not o or not isinstance(e["measured"], dict):
        continue
    for c in range(3):
        a, b = e["measured"]["lin"][c], o["measured"]["lin"][c]
        if min(a, b) > 2e-5:
            dl = max(dl, abs(a / b - 1))
    for k in ("stripBandsK", "stripBandsW"):
        if e["normalisation"].get(k) and o["normalisation"].get(k):
            for c in range(3):
                db = max(
                    db, abs(e["normalisation"][k][c] / o["normalisation"][k][c] - 1)
                )
for r in mj:
    if r.get("detector") == "back-lit (DLL), Dec 15":
        r["detectorVersion"] = OLD
mj += ledger
json.dump(
    mj, open("data/measurements/measurements.json", "w"), indent=1, ensure_ascii=False
)
f = lambda v: " ".join("%.4f" % x for x in v)
t = f"""
## 3c. P3C calibration card, Dec 13 print, APC_0056 and APC_0060 read by the current detector. Measured 2026-12-15

- Files: `project/test-prints/card-2026-12-13/intake/` (`measured-current.json`, `measured-e2c-bases-current.json`, `intake-current.json`; sim `app/sims/card_ledger_current.sim.ts`). Every row carries `detectorVersion` `{NEW}` in `measurements.json`.
- Detector labels: the section 3b rows (all four photos) carry `detectorVersion` `{OLD}` (the detector at commit c8d0bf1^). Nothing else about them changed.
- **Drift note.** Commit c8d0bf1 ("Card detector: Gauss-Newton runs to convergence", a convergence bug fix made for a CI failure, not after a score) moved every reading slightly: against the 3b rows of the same photos and cells, max |relative change of lin| {dl*100:.1f} % (channels above the 2e-5 floor), K and W strip bands up to {db*100:.1f} %. The registered scores (`score/README.md`) used the earlier detector and stay as registered. New work reads with the current detector; the intake test reproduces the 3b rows with the frozen c8d0bf1^ detector copy to 1e-9.
- Normalization and Lab: as in section 3b.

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
print(len(ledger), round(dl * 100, 2), round(db * 100, 2))
