#!/usr/bin/env python3
"""Ledger section 3e: the Dec 13 card's four photos read by card-rel-v2 (job 1 Amendment 5), from targets-v3.

Appends one row per photo and cell to measurements.json and prints the markdown table. Run once, from the repo root.
"""

import json

LEDGER = "data/measurements/measurements.json"
TARGETS = "data/benchmark/production/targets/dec13/targets-v3.json"
PRINT = "P3C calibration card (Dec 13)"

with open(TARGETS) as f:
    targets = json.load(f)
with open(LEDGER) as f:
    text = f.read().rstrip()
ledger = json.loads(text)
recipes = {
    e["swatch"]: e["recipe"]
    for e in ledger
    if e["print"] == PRINT and e.get("photo") == "APC_0056.dng"
}
cells = {
    r["regionId"]: {o["photo"]: o for o in r["perPhoto"]} for r in targets["regions"]
}
rows = []
for p in targets["header"]["photos"]:
    for i in range(1, 17):
        o = cells[f"cell{i}"].get(p["name"])
        rows.append(
            {
                "print": PRINT,
                "date": "2026-12-13",
                "photo": p["name"],
                "photoSha256": p["storedSha256"],
                "detectorVersion": targets["header"]["detectorVersion"],
                "measureVersion": targets["header"]["measureVersion"],
                "normalisation": "own black strip; white line through the row's usable white strips"
                if o
                else None,
                "swatch": f"cell {i}",
                "recipe": recipes[f"cell {i}"],
                "measured": {"rel": o["rel"], "relSe": o["relSe"]}
                if o
                else "unreadable (edge guard, G4)",
                "predicted": None,
                "dE": None,
                "source": [TARGETS],
            }
        )
assert text.endswith("]")
body = ",\n".join(json.dumps(e, indent=2, ensure_ascii=False) for e in rows)
with open(LEDGER, "w") as f:
    f.write(f"{text[:-1].rstrip()},\n{body}\n]\n")
print("| Photo | Cell | Recipe | rel | relSe |")
print("| --- | --- | --- | --- | --- |")
for e in rows:
    m = e["measured"]
    cols = (
        [" ".join(f"{v:.4f}" for v in m[k]) for k in ("rel", "relSe")]
        if isinstance(m, dict)
        else ["unreadable", ""]
    )
    print(
        f"| {e['photo'][:-4]} | {e['swatch']} | {e['recipe']} | {cols[0]} | {cols[1]} |"
    )
