"""Ledger rows of the job 1 cards, photos of Dec 27 (preregistration Amendment 9; backing assumed dark): one row per
accepted photo and cell, from eval-2b/score-backing-assumed/readings.json (app/sims/job1_samecard.sim.ts). Refused
photos have no values. Appends to measurements.json and prints the README table of the combined values.
Usage: python3 job1_backing_ledger.py"""

import json
import os

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..")
LEDGER = os.path.join(ROOT, "data/measurements/measurements.json")
DIR = "data/benchmark/production/eval-2b/score-backing-assumed"
PRINT = "P3C job 1 evaluation cards"


def load(name):
    with open(os.path.join(ROOT, DIR, name)) as f:
        return json.load(f)


def recipe(cell):
    names = {1: "Cyan", 2: "Magenta", 3: "Yellow", 4: "Black", 5: "White"}
    return " · ".join(
        f"{names[s]} {r * 100:.0f}%" for s, r in zip(cell["slots"], cell["ratios"])
    )


def main():
    with open(LEDGER) as f:
        text = f.read().rstrip()
    assert text.endswith("]")
    if any(e.get("print") == PRINT for e in json.loads(text)):
        raise SystemExit("already in the ledger")
    cells = {(c["card"], c["cell"]): c for c in load("cells.json")}
    readings = load("readings.json")
    rows = [
        {
            "print": PRINT,
            "date": "2026-12-27",
            "photo": p["photo"],
            "photoSha256": p["sha256"],
            "detectorVersion": "the scoring reader of 913a9bed",
            "measureVersion": "card-rel-v3",
            "normalisation": "own black and white strips (0 = black, 1 = white); backing assumed dark",
            "swatch": f"card {p['card']} {c['cell']}",
            "recipe": recipe(cells[(p["card"], c["cell"])]),
            "measured": {"rel": c["rel"], "relSe": c["relSe"]},
            "predicted": None,
            "dE": None,
            "source": [f"{DIR}/readings.json"],
        }
        for p in readings["photos"]
        for c in p["cells"]
    ]
    body = ",\n".join(json.dumps(e, indent=2, ensure_ascii=False) for e in rows)
    with open(LEDGER, "w") as f:
        f.write(f"{text[:-1].rstrip()},\n{body}\n]\n")
    print("| Card | Cell | Recipe | rel | se |")
    print("| --- | --- | --- | --- | --- |")
    for card, combined in readings["combined"].items():
        for c in combined:
            v = [" ".join(f"{x:.4f}" for x in c[k]) for k in ("rel", "se")]
            print(
                f"| {card} | {c['cell']} | {recipe(cells[(card, c['cell'])])} | {v[0]} | {v[1]} |"
            )


if __name__ == "__main__":
    main()
