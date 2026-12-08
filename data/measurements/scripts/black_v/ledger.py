"""Writes the per-window records of the Print V photos into data/measurements/measurements.json (idempotent: replaces its
own records). Run from the repo root after combine.py: python3 -I data/measurements/scripts/black_v/ledger.py"""

import json

PRINT = "Print V piece V1 (black physics plan 5.2), front photos"
R = json.load(open("data/measurements/black_v/V1_F_records.json"))
S = R["summary"]
kept = set(
    json.load(open("project/test-prints/black-V/post-V1/measured-V1-F.json"))[
        "readings"
    ]
)
agree = {a["id"]: a for a in S["agreement"]}
led = [
    r
    for r in json.load(open("data/measurements/measurements.json"))
    if r.get("print") != PRINT
]
prim = S["photos_primary_first"][0]
new = []
for r in R["records"]:
    apc = r["photo_key"].split("_")[-1]
    i = r["id"]
    rec = {
        "print": PRINT,
        "date": "2026-12-08",
        "set": "V1_F primary (even light)"
        if r["photo_key"] == prim
        else "V1_F poorer light (agreement only, not in the fit)",
        "photo": f"APC_{apc} (F, piece V1)",
        "photo_key": r["photo_key"],
        "face": i,
        "swatch": i,
        "decoder_vignette": "corrected (app decoder with FixVignetteRadial, readDngFile at 2400 px)",
        "measured": {
            "lin_raw": r["lin"],
            "n_pixels": r["n"],
            "clipFrac": r["clipFrac"],
            "crushFrac": r["crushFrac"],
            "spread": r["spread"],
            "quadrant_median_luminance": r["quadrant_median_lum"],
            "patch_index_PI": r["PI"],
            "gate": r["gate"] or None,
            "minInsetPx": r["minInsetPx"],
            "window_px": r["window_px"],
            "in_measured_V1_F_json": (i in kept) if r["photo_key"] == prim else None,
            "normalisation": "none at the reading level (raw linear sRGB, median per the registered window); pair-normalised q = (v - RK) / (RW - RK) per channel with the window's own K and W pin windows of the same frame is in q_pair",
        },
    }
    if "q_pair" in r:
        rec["measured"]["q_pair"] = r["q_pair"]
        rec["measured"]["q_other_frame"] = agree[i][
            "q_other" if r["photo_key"] == prim else "q_primary"
        ]
        rec["measured"]["dE00_between_frames_common_footing"] = agree[i][
            "dE00_common_footing"
        ]
    new.append(rec)
json.dump(led + new, open("data/measurements/measurements.json", "w"), indent=1)
print(len(new), "records")
