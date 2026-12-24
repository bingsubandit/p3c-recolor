"""Merge the 1D (TS) and 3D (MC) window predictions into predictions.json and predictions.md.
Usage: merge_predictions.py windows.json pred1d.json pred3d.json COMMIT OUTDIR"""

import sys, json, os, math
import numpy as np

win, p1, p3, commit, out = sys.argv[1:6]
W = json.load(open(win))
P1 = json.load(open(p1))
P3 = json.load(open(p3))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))


def hexof(lin):
    v = np.clip(np.asarray(lin, float), 0, 1)
    s = np.where(v <= 0.0031308, 12.92 * v, 1.055 * np.power(v, 1 / 2.4) - 0.055)
    return "#%02X%02X%02X" % tuple(int(round(x * 255)) for x in s)


def ref_id(w):  # the W block window of the same piece and height class
    h = w["h"]
    return f"{w['piece']}|W block|centre6|{h}"


rows = {}
for wid, w in W.items():
    l1 = np.array(P1["windows"][wid]["lin"])
    l3 = np.array(P3["windows"][wid]["lin"])
    r1 = np.array(P1["windows"][ref_id(w)]["lin"])
    r3 = np.array(P3["windows"][ref_id(w)]["lin"])
    s = np.array(P3["windows"][wid]["seeds"])
    rows[wid] = dict(
        piece=w["piece"],
        feature=w["feat"],
        span=w["span"],
        height=w["h"],
        x_rel_mm=[round(w["x0"], 2), round(w["x1"], 2)],
        model_1d=dict(
            lin=l1.round(5).tolist(),
            hex=hexof(l1),
            ratio_to_W_block=(l1 / r1).round(4).tolist(),
        ),
        model_3d=dict(
            lin=l3.round(5).tolist(),
            hex=hexof(l3),
            ratio_to_W_block=(l3 / r3).round(4).tolist(),
            seed_spread_rel_pct=(
                100 * np.abs(s[0] - s[1]) / np.maximum(l3, 1e-4)
            ).round(2).tolist(),
        ),
    )
key = lambda f, h: f"A|W pin {f} [C|C]|inset|{h}"
crit = {
    "primary_window": "W pin, inset window, wall (z 2-6); red channel; ratio = pin / W block of the same piece and height",
    "pins_beside_C": {},
}
for f in ("1.1", "3", "6", "12"):
    r = rows[key(f, "wall")]
    crit["pins_beside_C"][f] = dict(
        red_ratio_1d=r["model_1d"]["ratio_to_W_block"][0],
        red_ratio_3d=r["model_3d"]["ratio_to_W_block"][0],
        midpoint=round(
            (
                r["model_1d"]["ratio_to_W_block"][0]
                + r["model_3d"]["ratio_to_W_block"][0]
            )
            / 2,
            4,
        ),
    )
crit["rules"] = [
    "CONFIRMED if, for the W pins of 1.1 and 3 mm beside C, the measured pin/W-block red ratio is closer to the 3D prediction than to the 1D prediction (i.e. below the midpoint) AND the 1.1 mm ratio is below 0.85.",
    "REFUTED if the 1.1 mm pin red ratio is above 0.95.",
    "Anything else (between 0.85 and 0.95, or the 3 mm pin closer to 1D): inconclusive, report as measured.",
]
meta = dict(
    title="Lateral-leakage test print: pre-registered predictions",
    written="2026-12-03",
    commit=commit,
    statement="Written before any photo of this print exists (this version replaces predictions-superseded.md/json, made for the first geometry: v3 units with skin over K|W cores and a cavity, two pieces A1 A2 plus B, 10.5 mm units, 20 mm blocks; the geometry was changed to solid single-filament units, one smaller piece, 6 mm units, 15 mm blocks, 6 mm wall, with no photo existing). Nothing here may be edited after the first photo is seen.",
    model_1d="app model as in data/measurements/calv3_predict.ts (shipped app/src/assets/model_cone.json, reflectSlope), data/measurements/lateral_coupon_predict_1d.ts; "
    + f"{P1['meta']['photons']} photons, 1D MC noise max dE00 {P1['meta']['mc_noise_max_dE00_seed7_vs_13']}",
    model_3d=f"project/research/lateral-leakage-scripts/mc3d.py via scripts/predict_3d.py; same optics, 19.47 deg camera cone, Ri 0.6, paper 0.9; N={P3['meta']['N']} photons per window and channel, 2 seeds averaged",
    values="linear RGB, white-normalised as the app (W reference 0.85), sRGB hex; ratio_to_W_block = window / the 20 mm W block centre window of the same piece and height (cancels lighting and exposure). TK in piece C = SUNLU translucent black optics of the lateral-leakage study.",
    note="1D predicts ratio 1.000 for every W pin by construction (neighbours are invisible to it). Heights: wall = z 2-6 (6 mm vertical wall, 8 mm deep), top = flat top at z 7. Pin windows: inset 0.5 mm from each pin edge (0.15 mm for the 1.1 mm pin); pins >= 6 mm and blocks also have a centre window.",
)
json.dump(
    dict(meta=meta, criteria=crit, windows=rows),
    open(os.path.join(out, "predictions.json"), "w"),
    indent=1,
)

f3 = lambda a: " ".join("%.3f" % x for x in a)
md = f"# Lateral-leakage test print: pre-registered predictions\n\n- **Commit:** `{commit}` (predictions and coupon files are in the commit that adds this file; the model/scripts state they were computed from is this commit's parent tree plus the files listed here).\n- **Date:** 2026-12-03. **{meta['statement']}**\n- 1D: {meta['model_1d']}\n- 3D: {meta['model_3d']}\n- Values: {meta['values']}\n- {meta['note']}\n\n## Pass criteria\n\n"
md += (
    "\n".join(f"- {r}" for r in crit["rules"])
    + "\n\nPrimary window: "
    + crit["primary_window"]
    + ".\n\n| W pin beside C | 1D red ratio | 3D red ratio | midpoint |\n|---|---|---|---|\n"
)
for f, c in crit["pins_beside_C"].items():
    md += f"| {f} mm | {c['red_ratio_1d']:.3f} | {c['red_ratio_3d']:.3f} | {c['midpoint']:.3f} |\n"
md += "\nClaims also tested (no pass/fail threshold, scored as measured): W pins of 3 mm beside M and Y read less dark than beside C; 6 and 12 mm pins approach 1.0; K pins (opaque) read like the K block; M and Y units are solid single-filament blocks.\n"
for piece in ("A", "C"):
    md += f"\n## Piece {piece}\n\nEach cell: 1D hex (ratio r g b) | 3D hex (ratio r g b). Linear RGB in predictions.json.\n\n| Feature | Window | Height | x (mm) | 1D | 3D |\n|---|---|---|---|---|---|\n"
    for wid, r in rows.items():
        if r["piece"] != piece:
            continue
        a, b = r["model_1d"], r["model_3d"]
        md += f"| {r['feature']} | {r['span']} | {r['height']} | {r['x_rel_mm'][0]}-{r['x_rel_mm'][1]} | {a['hex']} ({f3(a['ratio_to_W_block'])}) | {b['hex']} ({f3(b['ratio_to_W_block'])}) |\n"
open(os.path.join(out, "predictions.md"), "w").write(md)
print(json.dumps(crit["pins_beside_C"], indent=1))
