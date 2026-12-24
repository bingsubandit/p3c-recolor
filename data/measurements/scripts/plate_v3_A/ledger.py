"""Appends the per-window values of plate v3 A' set D to data/measurements/measurements.json (idempotent: replaces its own records).
Run from the repo root: python3 -I data/measurements/scripts/plate_v3_A/ledger.py"""

import json, os

R = "data/measurements/plate_v3_A"
PRINT = "Plate v3 A' (geometry A', fresh test set, pre-registered)"
pred = json.load(open("project/test-prints/plate-v3-A/predictions.json"))
label = {o["id"]: o["label"] for o in pred["observations"]}
sets = json.load(open(f"{R}/sets_D.json"))
scores = {n: json.load(open(f"{R}/scores/score_{n}.json")) for n in sets}
by = {n: {s["id"]: s for s in scores[n]["scored"]} for n in sets}
byP = {n: {s["id"]: s for s in (scores[n]["scoredPaper"] or [])} for n in sets}
led = [
    r
    for r in json.load(open("data/measurements/measurements.json"))
    if r.get("print") != PRINT
]
new = []
for key in sorted(os.listdir(f"{R}/D_centre")):
    m = json.load(open(f"{R}/D_centre/{key}"))
    apc = os.path.basename(m["file"]).replace(".dng", "")
    for r in m["readings"]:
        rec = {
            "print": PRINT,
            "date": "2026-12-06",
            "set": "D (artificial white diffuse light, the registered conditions)",
            "photo": f"{apc} ({m['view']}, piece {'ABC'[m['piece']]})",
            "photo_key": m["key"],
            "face": r["id"],
            "swatch": r["id"],
            "recipe": label.get(r["id"]),
            "measured": {
                "lin_raw": [round(v, 6) for v in r["lin"]],
                "n_pixels": r.get("nRaw", r["n"]),
                "clipFrac": r["clipFrac"],
                "crushFrac": r["crushFrac"],
                "spread": r["spread"],
                "readable": r["n"] > 0,
                "normalisation": "none at the reading level (raw linear sRGB from the DNG, median or p30 per the registered window); pair-normalised value v is under 'scored'",
            },
            "scored": {},
            "source": [
                f"{R}/D_centre/{key}",
                f"{R}/scores/",
                "app/sims/plate_a_measure.sim.ts",
                "app/sims/plate_a_score_multi.sim.ts",
            ],
        }
        for n, st in sets.items():
            if m["key"] in st["F"] + st["T"] and r["id"] in by[n]:
                s = by[n][r["id"]]
                rec["scored"][n] = {
                    "v_pair_model_footing": [round(v, 6) for v in s["v"]],
                    "predicted": [round(v, 6) for v in s["Rx"]],
                    "dE00": round(s["dE00"], 3),
                    "psi": s.get("psi"),
                }
                if r["id"] in byP[n]:
                    rec["scored"][n]["paper_value"] = [
                        round(v, 6) for v in byP[n][r["id"]]["v"]
                    ]
                    rec["scored"][n]["paper_dE00"] = round(byP[n][r["id"]]["dE00"], 3)
        new.append(rec)
json.dump(led + new, open("data/measurements/measurements.json", "w"), indent=1)
print(len(new), "records added;", len(led) + len(new), "total")
