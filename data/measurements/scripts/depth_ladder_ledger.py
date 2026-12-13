"""Append the depth-ladder measurements to data/measurements/measurements.json (one record per cell and photo, one per
reference strip and photo). Appends textually (existing records stay byte-identical); refuses to run twice. Usage (repo root):
python3 -I data/measurements/scripts/depth_ladder_ledger.py project/test-prints/depth-ladder/results"""

import json
import sys

RES = sys.argv[1]
LEDGER = "data/measurements/measurements.json"
PRINT = "P3C depth ladder (v2, K separators)"
PH = ["APC_0053", "APC_0054", "APC_0055"]
P = json.load(open("project/test-prints/depth-ladder/predictions.json"))["cells"]
NORM = (
    "cardMeasure.ts two-point 'kw' (normalizeLin): per channel q = (raw - K) / (W - K), v = q (0.85 - Kbase) + Kbase, Kbase = (0.0221, 0.0223, 0.0255); "
    "raw = median linear sRGB of the 3 x 3 mm patch at the cell centre, rows 3.5 to 6.5 mm of the 10 mm face; K = the K strip(s) beside the cell (1.2 mm window, mean of both for a W cell), "
    "W = straight-line fit (lineAt) through the unclipped 2 mm windows of the four W strips at the cell centre x W_BLEED 1.01; a cell whose own strips are flawed "
    "(diagnoseBands: clipped, glare, uneven) uses the card-wide medians of the full-height strips (fallback). Decoded by readDngFile (linear sRGB, as-shot white balance, bayer, half resolution)."
)
text = open(LEDGER).read()
if PRINT in text:
    raise SystemExit("already in the ledger")
rec = []
for p in PH:
    m = json.load(open(f"{RES}/m_{p}.json"))
    src = f'app/sims/depth_ladder_measure.sim.ts -> project/test-prints/depth-ladder/results/m_{p}.json (corners: detectCard of the K|W strip pattern, confidence {m["detection"]["confidence"]:.3f}, residual {m["detection"]["residualMm"]:.2f} mm)'
    for c in m["cells"]:
        pr = {}
        for mod in ("cavity", "planar5", "box"):
            e = [
                x
                for x in P[f'{c["filament"]}_{mod}']["perDepth"]
                if x["depth"] == c["depth"]
            ][0]
            pr[mod] = {"hex": e["hex"], "lab": e["lab"]}
        rec.append(
            {
                "print": PRINT,
                "date": "2026-12-13",
                "photo": p + ".dng",
                "photo_key": "DL_" + p,
                "swatch": f'{c["filament"]} depth {c["depth"]} ({c["name"]})',
                "recipe": c["filament"],
                "measured": {
                    "lin_raw": c["raw"],
                    "lin_norm": c["lin"],
                    "lab": c["lab"],
                    "lab_own_strips": c["labOwn"],
                    "lab_nearest_W_strip": c["labNearW"],
                    "lab_row_median_K": c["labMedK"],
                    "K": c["K"],
                    "W_at_cell": c["Wc"],
                    "fallback_to_card_wide_strips": c["fallback"],
                    "flaw": c["flaw"],
                    "neighbours": [c["left"], c["right"]],
                    "patch_px": c["patchPx"],
                    "edge_bleed_lab": {k: v["lab"] for k, v in c["bleed"].items()},
                    "normalisation": NORM,
                },
                "predicted": pr,
                "dE": None,
                "source": src,
            }
        )
    for s in m["strips"]:
        rec.append(
            {
                "print": PRINT,
                "date": "2026-12-13",
                "photo": p + ".dng",
                "photo_key": "DL_" + p,
                "swatch": s["name"],
                "recipe": None,
                "measured": {
                    "lin_raw": s["raw"],
                    "lin_raw_top_half": s["top"],
                    "lin_raw_bottom_half": s["bot"],
                    "normalisation": "none (raw linear sRGB median of the strip window, 1.2 mm K / 2 mm W wide, rows 3.5 to 6.5 mm)",
                },
                "predicted": None,
                "dE": None,
                "source": src,
            }
        )
body = ",\n".join("  " + json.dumps(r, indent=2).replace("\n", "\n  ") for r in rec)
head = text.rstrip()
assert head.endswith("]")
open(LEDGER, "w").write(head[:-1].rstrip() + ",\n" + body + "\n]\n")
json.load(open(LEDGER))
print(len(rec), "records appended")
