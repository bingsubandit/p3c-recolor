"""Writes the per-window records of the Print V piece V2 (T frame only; the F frame was dropped, see post-V1/README.md) into data/measurements/measurements.json (idempotent: replaces its
own records). Run from the repo root after combine.py: python3 -I data/measurements/scripts/black_v/ledger_v2.py"""

import json

PRINTS = ["Print V piece V2 (black physics plan 5.2), held-out photos"]
PRINT = PRINTS[0]
R = json.load(open("data/measurements/black_v/V2_records.json"))
S = R["summary"]["views"]
prim = {v: S[v]["frames_primary_first"][0] for v in S}
agree = {}
for v in S:
    for k, a in S[v]["agreement_vs_primary"].items():
        for x in a["per_window"]:
            agree[(k, x["id"])] = x
led = [
    r
    for r in json.load(open("data/measurements/measurements.json"))
    if r.get("print") not in PRINTS
]
new = []
for r in R["records"]:
    k = r["photo_key"]
    v = k.split("_")[1]
    i = r["id"]
    apc = k.split("_")[-1]
    is_prim = prim[v] == k
    rec = {
        "print": PRINT,
        "date": "2026-12-10",
        "set": f"V2_{v} primary (most even light, in measured-V2.json)"
        if is_prim
        else f"V2_{v} poorer light (agreement only, not in the fit)",
        "photo": f"APC_{apc} ({v}, piece V2)",
        "photo_key": k,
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
            "in_measured_V2_json": True if is_prim else None,
            "normalisation": "none at the reading level (raw linear sRGB, median or p30 per the registered window); pair-normalised q = (v - RK) / (RW - RK) per channel with the window's own K and W reference windows of the same frame is in q_pair",
        },
    }
    if "q_pair" in r:
        rec["measured"]["q_pair"] = r["q_pair"]
        if not is_prim:
            a = agree[(k, i)]
            rec["measured"]["q_primary_frame"] = a["q_primary"]
            rec["measured"]["dE00_vs_primary_common_footing"] = a["dE00_common_footing"]
    new.append(rec)
json.dump(led + new, open("data/measurements/measurements.json", "w"), indent=1)
print(len(new), "records")
