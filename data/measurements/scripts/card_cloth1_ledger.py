"""Ledger rows of the five photos of the Dec 13 card with a dark cloth (preregistration Amendment 3): one row per
photo and cell, from project/calibration/photo-session-2026-12/cloth1-readings.json (frozen intake, commit
5495f58a). The five photos show the card's other face (mirrored left to right), and the intake has no
mirror check, so its cell ids are positions as seen: the physical cell is 9 - i in the top row and 25 - i in the
bottom row. Rows carry the physical cell and the intake's id. Values are relative to the card's own black and white strips (0 = black strip, 1 = white strip).
Appends to measurements.json and prints the README table. Usage: python3 card_cloth1_ledger.py"""

import json
import os

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..")
LEDGER = os.path.join(ROOT, "data/measurements/measurements.json")
READINGS = "project/calibration/photo-session-2026-12/cloth1-readings.json"
PRINT = "P3C calibration card (Dec 13)"
DETECTOR = "cloth1: detector of 5495f58a with the registered half-turn correction"


def rows():
    with open(LEDGER) as f:
        ledger = json.load(f)
    recipes = {
        e["swatch"]: e["recipe"]
        for e in ledger
        if e.get("print") == PRINT and e.get("photo") == "APC_0056.dng"
    }
    if any(e.get("detectorVersion") == DETECTOR for e in ledger):
        raise SystemExit("already in the ledger")
    with open(os.path.join(ROOT, READINGS)) as f:
        photos = json.load(f)["photos"]
    for p in photos:
        read = {c["regionId"]: c for c in p["cells"]}
        why = {}
        for u in p["unreadable"]:
            why.setdefault(u["regionId"], u["reason"])
        for i in range(1, 17):
            cell = 9 - i if i <= 8 else 25 - i
            c = read.get(f"cell{i}")
            yield {
                "print": PRINT,
                "date": "2026-12-23",
                "photo": p["photo"],
                "photoSha256": p["sha256"],
                "detectorVersion": DETECTOR,
                "normalisation": "own black and white strips" if c else None,
                "face": "other face than Dec 13 (mirrored)",
                "swatch": f"cell {cell}",
                "intakeCell": f"cell{i}",
                "recipe": recipes[f"cell {cell}"],
                "measured": {"rel": c["rel"], "relSe": c["relSe"]}
                if c
                else f"unreadable ({why[f'cell{i}']})",
                "predicted": None,
                "dE": None,
                "source": [READINGS],
            }


def main():
    new = list(rows())
    with open(LEDGER) as f:
        text = f.read().rstrip()
    assert text.endswith("]")
    body = ",\n".join(json.dumps(e, indent=2, ensure_ascii=False) for e in new)
    with open(LEDGER, "w") as f:
        f.write(f"{text[:-1].rstrip()},\n{body}\n]\n")
    print("| Photo | Cell | Intake id | Recipe | rel | se |")
    print("| --- | --- | --- | --- | --- | --- |")
    for e in new:
        m = e["measured"]
        if isinstance(m, dict):
            cols = [" ".join(f"{v:.4f}" for v in m[k]) for k in ("rel", "relSe")]
        else:
            cols = [m, ""]
        print(
            f"| {e['photo'][:-4]} | {e['swatch']} | {e['intakeCell']} | {e['recipe']} | {cols[0]} | {cols[1]} |"
        )


if __name__ == "__main__":
    main()
