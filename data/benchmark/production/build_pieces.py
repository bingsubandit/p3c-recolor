#!/usr/bin/env python3
"""Regenerate data/benchmark/production/pieces.json from files already in the repository.

    python3 data/benchmark/production/build_pieces.py          # write pieces.json
    python3 data/benchmark/production/build_pieces.py --check  # exit 1 when pieces.json differs

Nothing is invented: a value that no file records is null and listed in the piece's `missing` (path + reason).
Reads only plain files and `git lfs ls-files -l` (pointer oids; no LFS object is pulled). Never reads or lists
anything sealed (see project/research/stage1-plan-2026-12-15.md, section 3.7).
"""

import hashlib
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(
    os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
)
OUT = os.path.join(ROOT, "data/benchmark/production/pieces.json")
CARD = "project/test-prints/card-2026-12-13"


def load(rel):
    return json.load(open(os.path.join(ROOT, rel), encoding="utf-8"))


def sha(rel):
    return hashlib.sha256(open(os.path.join(ROOT, rel), "rb").read()).hexdigest()


def lfs_oids():
    out = subprocess.run(
        ["git", "lfs", "ls-files", "-l"],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    m = {}
    for line in out.splitlines():
        oid, _, path = line.split(" ", 2)
        m[path] = oid
    return m


OIDS = lfs_oids()
# filament identities confirmed by Maia, Dec 15 (the white's exact name is in predictions/README.md)
MATERIAL_ID = {
    "Cyan": "Snapmaker CMYK PLA Cyan",
    "Magenta": "Snapmaker CMYK PLA Magenta",
    "Yellow": "Snapmaker CMYK PLA Yellow",
    "Black": "Overture opaque black PLA",
    "White": "Bambu PLA Jade White",
}
SLOT = {"Cyan": 1, "Magenta": 2, "Yellow": 3, "Black": 4, "White": 5}
SLICED_SOURCE = "bambu-studio-cli 02.09.02.62 --slice 0 of the card 3MF (sha256 b24ae41f...); tools/gcode_check.py --cells layout.json: mean outer-wall sub-layer height per tool on the front face over the cell's layers, as a fraction of their sum (0.01 mm resolution); both faces agree"


def recipe(label):
    comps, ratios = [], []
    for part in label.split("·"):
        name, pct = part.split()
        comps.append(SLOT[name])
        ratios.append(round(int(pct.rstrip("%")) / 100, 4))
    return {"comps": comps, "ratios": ratios}


def sliced(cells, region):
    """recipeSliced and slicedSource of one region, from the parsed G-code of the card as printed."""
    front, back = cells[region]["front"], cells[region]["back"]
    assert (front["comps"], front["fractions"]) == (back["comps"], back["fractions"])
    return {
        "recipeSliced": {"comps": front["comps"], "ratios": front["fractions"]},
        "slicedSource": SLICED_SOURCE,
    }


def card_piece():
    layout = load(f"{CARD}/layout.json")
    preds = load(f"{CARD}/predictions/predictions-clean.json")
    sl = load(f"{CARD}/slice_result.json")
    cells = load(f"{CARD}/sliced_cells.json")
    intake = {i["photo"]: i for i in load(f"{CARD}/intake/intake-dll.json")["intake"]}
    assert sha(f"{CARD}/layout.json") == preds["layoutSha256"]
    plate = sl["sliced_plates"][0]
    flush = plate["feature_type_times"]["Flush"]
    strips = layout["strips"]
    regions = []
    for i, c in enumerate(layout["cells"]):
        col = next(j for j, s in enumerate(strips) if s["x1"] == c["x0"])
        pair = {strips[col]["kind"]: col, strips[col + 1]["kind"]: col + 1}
        regions.append(
            {
                "regionId": f"cell{c['index']}",
                "kind": "cell",
                "surface": "wall",
                "angleDeg": 90,
                "recipeIntended": recipe(c["label"]),
                **sliced(cells, f"cell{c['index']}"),
                "assignedRefs": {
                    "k": f"strip{pair['black']}",
                    "w": f"strip{pair['white']}",
                },
                "eligibility": {"estimate": "development", "calibrated": "fit"},
            }
        )
    for i, s in enumerate(strips):
        k = s["kind"] == "black"
        regions.append(
            {
                "regionId": f"strip{i}",
                "kind": "refK" if k else "refW",
                "surface": "wall",
                "angleDeg": 90,
                "recipeIntended": {"comps": [4 if k else 5], "ratios": [1]},
                **sliced(cells, f"strip{i}"),
                "assignedRefs": None,
                "eligibility": {"estimate": "reference", "calibrated": "reference"},
            }
        )
    originals = {
        "APC_0056": "ce889f26…0954",
        "APC_0057": "3bbcc8bf…5962",
        "APC_0058": "892abf5a…2e5c",
        "APC_0059": "647f96c1…ed53",
        "APC_0060": "62baf17f…c038",
    }
    photos = []
    for n in sorted(originals):
        if f"{n}.dng" not in intake:
            raise SystemExit(
                f"{n}.dng is missing from the intake file; cannot record its detection"
            )
        it = intake[f"{n}.dng"]
        refusal = it.get("refusal")
        reasons = it.get("reasons") or []
        acc = bool(it.get("confidence")) and not refusal and not reasons
        # `readable` in the intake counts something else (it exceeds the cell count); a cell is readable
        # unless the intake lists it under `unreadable`
        n_cells = len(layout["cells"])
        bad = {u[0] for u in it.get("unreadable", [])}
        photos.append(
            {
                "name": f"{n}.dng",
                "storedSha256": OIDS[f"data/photos/{n}.dng"],
                "originalSha256": None,
                "originalSha256Prefix": originals[n],
                "custody": "repo-lfs",
                "view": "oblique, about 60 deg" if n == "APC_0058" else None,
                "settings": "iPhone 16, DNG (GPS, ImageUniqueID, MakerNotes, XMP removed in the stored copy)",
                "detection": {
                    "status": "accepted" if acc else "refused",
                    "confidence": it.get("confidence"),
                    "readableCells": n_cells - len(bad) if acc else None,
                    "unreadable": [[u[0], u[1]] for u in it.get("unreadable", [])],
                    "reason": None
                    if acc
                    else "; ".join(reasons) or refusal or "refused",
                    "source": f"{CARD}/intake/intake-dll.json",
                },
            }
        )
    ref = lambda t: f"{t}"
    return {
        "pieceId": "card-2026-12-13",
        "route": "end-to-end",
        "design": {
            "file": f"{CARD}/p3c_calibration_card.3mf",
            "sha256": OIDS[f"{CARD}/p3c_calibration_card.3mf"],
            "layoutFile": f"{CARD}/layout.json",
            "layoutSha256": preds["layoutSha256"],
            "generatorCommit": "7457c7f",
        },
        "printer": {
            "model": "Bambu Lab P3C",
            "profile": None,
            "studioVersion": "2.9.2",
            "nozzleMm": None,
            "process": {
                "layerMm": round(sl["layer_height"], 4),
                "wallLoops": sl["wall_loops"],
                "lineWidthMm": None,
                "infillPercent": sl["sparse_infill_density"],
                "sublayerMixing": None,
            },
        },
        "materials": [
            {
                "slot": i + 1,
                "materialId": MATERIAL_ID[f["name"]],
                "brand": f["brand"],
                "sku": None,
                "hex": f["hex"],
                "td": f["td"],
                "tdSource": "predictions-clean.json filaments"
                if f["td"] is not None
                else None,
                "lot": None,
                "identitySource": "Maia, Dec 15",
            }
            for i, f in enumerate(preds["filaments"])
        ]
        + [
            {
                "slot": 6,
                "empty": True,
                "identitySource": "Maia, Dec 15",
            }
        ],
        "orientation": "upright, front face toward the camera",
        "backing": {
            "kind": "hollow",
            "depthMm": 6,
            "backSkin": False,
            "note": "cells hollow, no back skin: back-lit in photos",
        },
        "regions": regions,
        "photos": photos,
        "cost": {
            "gramsMain": round(sum(f["main_used_g"] for f in plate["filaments"]), 3),
            "gramsTotal": round(sum(f["total_used_g"] for f in plate["filaments"]), 3),
            "printS": round(plate["total_predication"], 1),
            "flushS": flush,
            "manualMin": None,
            "source": f"{CARD}/slice_result.json (headless slice; main_used_g and total_used_g summed over 5 slots)",
        },
        "honesty": {
            "status": "development",
            "usedFor": [
                "E2c pre-registered and scored once (52bcc57)",
                "back-lit detector selected on the geometry of these photos (colours sealed while it was built)",
                "cells become fit data once used to calibrate",
            ],
            "source": f"{CARD}/score/README.md",
        },
        "missing": [
            m(
                "printer.profile",
                "process preset name is inside the 3MF (LFS, not pulled)",
            ),
            m("printer.nozzleMm", "not recorded outside the 3MF"),
            m("printer.process.lineWidthMm", "inside the 3MF"),
            m("printer.process.sublayerMixing", "inside the 3MF"),
            m(
                "materials[*].sku",
                "SKU and colour code per slot are with the owner (the sliced 3MF uses the generic id GFL99)",
            ),
            m("materials[*].lot", "not recorded by owner"),
            m("materials[*].td", "no TD published or recorded for Snapmaker CMYK PLA"),
            m("materials[*].tdSource", "no TD, so no source"),
            m(
                "regions[*].assignedRefs",
                "reference strips have no references of their own",
            ),
            m(
                "photos[*].originalSha256",
                "full sha256 of the originals is with the owner; the 8+4 hex prefix is in originalSha256Prefix",
            ),
            m("photos[*].view", "per-photo view angle not recorded (APC_0058 only)"),
            m("photos[*].detection.reason", "only refused photos have a reason"),
            m("photos[*].detection.readableCells", "refused photo: no cells read"),
            m("cost.manualMin", "manual minutes never recorded"),
        ],
    }


def m(path, reason):
    return {"path": path, "reason": reason}


def photo_names(strings):
    names = set()
    for s in strings:
        names.update(re.findall(r"\b(?:APC|IMG)_\d{4}\b", s))
    return sorted(names)


STATUS = {
    "P3C flat tops print (stage 3B)": (
        "scored-once",
        "scored once on Dec 24 (project/decisions.md)",
    ),
    "P3C job 1 evaluation cards": (
        "scored-once",
        "job 1 scored once on Dec 27 (project/decisions.md)",
    ),
    "P3C calibration check": (
        "spent",
        "used for several model decisions (project/decisions.md; standing rules)",
    ),
    "P3C model test print": (
        "retired",
        "model test print retired (stage 1 plan, section 1)",
    ),
    "P3C translucent black test": (
        "spent",
        "translucent black prints influenced the black decisions (standing rules)",
    ),
    "P3C translucent black test v2": ("spent", "same"),
    "Plate v3 A' (geometry A', fresh test set, pre-registered)": (
        "scored-once",
        "pre-registered and scored (stage 1 plan, section 1)",
    ),
    "P3C 3A calibration card": (
        "spent",
        "development data, never part of a score (data/measurements/README.md)",
    ),
    "Datacolor SCK3-GC1 grey card": ("spent", "same"),
}


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:60]


def historical_pieces():
    rows = load("data/measurements/measurements.json")
    g = {}
    for r in rows:
        x = g.setdefault(r["print"], {"dates": set(), "photos": [], "n": 0})
        x["dates"].add(r["date"])
        x["photos"].append(r["photo"])
        x["n"] += 1
    out = []
    for name in sorted(g, key=lambda n: (min(g[n]["dates"]), n)):
        if name.startswith("P3C calibration card"):
            continue
        x = g[name]
        status, why = STATUS.get(name, (None, None))
        names = photo_names(x["photos"])
        photos = []
        for n in names:
            p = f"data/photos/{n}.dng"
            photos.append(
                {
                    "name": n,
                    "storedSha256": OIDS.get(p),
                    "originalSha256": None,
                    "custody": "repo-lfs" if p in OIDS else "owner",
                }
            )
        d = min(x["dates"])
        out.append(
            {
                "pieceId": f"{d}-{slug(name)}",
                "route": "component",
                "title": name,
                "date": d,
                "ledgerRows": x["n"],
                "ledger": "data/measurements/measurements.json",
                "design": None,
                "printer": None,
                "materials": None,
                "orientation": None,
                "backing": None,
                "regions": None,
                "photos": photos,
                "cost": None,
                "honesty": {"status": status, "usedFor": [], "source": why},
                "missing": [
                    m("design", "no design file or hash recorded in the registry yet"),
                    m("printer", "not extracted into the registry"),
                    m("materials", "not extracted into the registry"),
                    m("orientation", "not recorded"),
                    m("backing", "not recorded"),
                    m(
                        "regions",
                        "regions are the ledger rows; not registered one by one",
                    ),
                    m("cost", "not extracted into the registry"),
                ]
                + (
                    [
                        m(
                            "photos[*].storedSha256",
                            "photo not in the repository (owner holds it)",
                        )
                    ]
                    if any(p["storedSha256"] is None for p in photos)
                    else []
                )
                + (
                    [
                        m(
                            "photos[*].originalSha256",
                            "full sha256 of the originals is with the owner",
                        )
                    ]
                    if photos
                    else []
                )
                + (
                    [m("honesty.status", "status not recorded for this print")]
                    if status is None
                    else []
                )
                + ([m("honesty.source", "same")] if status is None else []),
            }
        )
    return out


def build():
    return {
        "schema": "pieces-v1",
        "note": "Registry of physical pieces for the production scorecard (project/research/stage1-plan-2026-12-15.md). A value no file records is null and listed in that piece's `missing`; never defaulted. Entries with custody 'sealed' carry ids and hashes only, never a path.",
        "pieces": [card_piece()] + historical_pieces(),
    }


def main():
    text = json.dumps(build(), indent=2, ensure_ascii=False) + "\n"
    if "--check" in sys.argv:
        # compared as parsed JSON: sudsy re-indents the committed file
        same = json.load(open(OUT, encoding="utf-8")) == json.loads(text)
        sys.exit(0 if same else "pieces.json is out of date")
    open(OUT, "w", encoding="utf-8").write(text)


if __name__ == "__main__":
    main()
