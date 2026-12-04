"""Write predictions.json / predictions.md for the CURRENT lateral-leakage coupons (piece A, optional piece C) from
the 1D predictions (data/measurements/lateral_coupon_predict_1d.ts) and the 3D predictions (predict_3d.py).
Usage: write_predictions_A.py windows.json pred1d.json pred3d.json MODEL_COMMIT OUTDIR
Normalisation (the one a photo reading must use): per channel, linear RGB of a window x (1D value of the W block of the
same piece and height class / reading of that W block), i.e. everything is expressed on the 1D-model scale in which the
W block is exactly the 1D prediction.  3D numbers use the same rule: 3D window / 3D W block x 1D W block."""

import sys, json, os, math
import numpy as np

win, p1, p3, commit, out = sys.argv[1:6]
W = json.load(open(win))
P1 = json.load(open(p1))
P3 = json.load(open(p3))

# ---- colour (same as app/src/lib/color.ts: sRGB primaries, D65, Lab, CIEDE2000)
M = np.array(
    [
        [0.4124564, 0.3575761, 0.1804375],
        [0.2126729, 0.7151522, 0.072175],
        [0.0193339, 0.119192, 0.9503041],
    ]
)
WP = np.array([0.95047, 1.0, 1.08883])
EPS = 216 / 24389
KAP = 24389 / 27


def lab(lin):
    xyz = M @ np.clip(np.asarray(lin, float), 0, None) / WP
    f = np.where(xyz > EPS, np.cbrt(xyz), (KAP * xyz + 16) / 116)
    return np.array([116 * f[1] - 16, 500 * (f[0] - f[1]), 200 * (f[1] - f[2])])


def de00(l1, l2):
    L1, a1, b1 = l1
    L2, a2, b2 = l2
    C1, C2 = math.hypot(a1, b1), math.hypot(a2, b2)
    Cb = (C1 + C2) / 2
    G = 0.5 * (1 - math.sqrt(Cb**7 / (Cb**7 + 25**7)))
    ap1, ap2 = (1 + G) * a1, (1 + G) * a2
    Cp1, Cp2 = math.hypot(ap1, b1), math.hypot(ap2, b2)
    hp = lambda b, a: 0.0 if a == 0 and b == 0 else math.degrees(math.atan2(b, a)) % 360
    h1, h2 = hp(b1, ap1), hp(b2, ap2)
    dL, dC = L2 - L1, Cp2 - Cp1
    if Cp1 * Cp2 == 0:
        dh = 0
    else:
        dh = h2 - h1
        if dh > 180:
            dh -= 360
        elif dh < -180:
            dh += 360
    dH = 2 * math.sqrt(Cp1 * Cp2) * math.sin(math.radians(dh / 2))
    Lb, Cpb = (L1 + L2) / 2, (Cp1 + Cp2) / 2
    if Cp1 * Cp2 == 0:
        hb = h1 + h2
    elif abs(h1 - h2) <= 180:
        hb = (h1 + h2) / 2
    else:
        hb = (h1 + h2 + 360) / 2 if h1 + h2 < 360 else (h1 + h2 - 360) / 2
    T = (
        1
        - 0.17 * math.cos(math.radians(hb - 30))
        + 0.24 * math.cos(math.radians(2 * hb))
        + 0.32 * math.cos(math.radians(3 * hb + 6))
        - 0.2 * math.cos(math.radians(4 * hb - 63))
    )
    dth = 30 * math.exp(-(((hb - 275) / 25) ** 2))
    RC = 2 * math.sqrt(Cpb**7 / (Cpb**7 + 25**7))
    SL = 1 + 0.015 * (Lb - 50) ** 2 / math.sqrt(20 + (Lb - 50) ** 2)
    SC, SH = 1 + 0.045 * Cpb, 1 + 0.015 * Cpb * T
    RT = -math.sin(math.radians(2 * dth)) * RC
    return math.sqrt(
        (dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH)
    )


def hexof(lin):
    v = np.clip(np.asarray(lin, float), 0, 1)
    s = np.where(v <= 0.0031308, 12.92 * v, 1.055 * np.power(v, 1 / 2.4) - 0.055)
    return "#%02X%02X%02X" % tuple(int(round(x * 255)) for x in s)


ref_id = lambda w: f"{w['piece']}|W block|centre6|{w['h']}"
rows = {}
for wid, w in W.items():
    l1 = np.array(P1["windows"][wid]["lin"])
    l3 = np.array(P3["windows"][wid]["lin"])
    r1 = np.array(P1["windows"][ref_id(w)]["lin"])
    r3 = np.array(P3["windows"][ref_id(w)]["lin"])
    s = np.array(P3["windows"][wid]["seeds"])
    n3 = l3 / r3 * r1  # 3D on the 1D scale (W block = 1D W block)
    ratio3 = l3 / r3
    rows[wid] = dict(
        piece=w["piece"],
        feature=w["feat"],
        kind=w["kind"],
        material=w["mat"],
        span=w["span"],
        height=w["h"],
        x_rel_mm=[round(w["x0"], 2), round(w["x1"], 2)],
        model_1d=dict(lin=l1.round(5).tolist(), hex=hexof(l1)),
        model_3d=dict(
            lin_raw=l3.round(5).tolist(),
            lin_on_1d_scale=n3.round(5).tolist(),
            hex=hexof(n3),
            ratio_to_W_block=ratio3.round(4).tolist(),
            seed_spread_rel_pct=(
                100 * np.abs(s[0] - s[1]) / np.maximum(l3, 1e-4)
            ).round(2).tolist(),
        ),
        pred_bleed_dE00=round(de00(lab(l1), lab(n3)), 2),
    )


def row(fe, h, piece="A"):
    return rows[f"{piece}|{fe}|{h}"]


PRIMARY = [
    ("W pin 1.1 [C|C]|inset", "wall"),
    ("W pin 3 [C|C]|inset", "wall"),
    ("W pin 3 [M|M]|inset", "wall"),
    ("W pin 6 [C|C]|inset", "wall"),
    ("W pin 3 [Y|Y]|inset", "wall"),
    ("W pin 12 [C|C]|inset", "wall"),
]
CONTROL = [
    ("W pin 12 [C|C]|centre3", "wall"),
    ("K pin 3 [C|M]|inset", "wall"),
    ("K block|centre6", "wall"),
]
crit = dict(
    reading="Photo reading = median linear RGB of the window (x range on the 3MF/legend, wall: z 2-6 on the straight-on photo; top: y 2.8-5.2 of the flat top on the overhead photo), per channel multiplied by (1D value of the W block / reading of the W block of the same piece, same photo, same height class).  D1 = dE00(reading, 1D value), D3 = dE00(reading, 3D value on the 1D scale); Lab as app/src/lib/color.ts.",
    proposal="THRESHOLDS ARE A PROPOSAL BY THE IMPLEMENTING AGENT, FOR REVIEW BY THE LEAD BEFORE ANY PHOTO IS LOOKED AT.",
    reasoning=[
        "1.0 dE00 is the photo noise floor assumed after W-block normalisation (3D seed noise 0.1-0.3 for W windows, up to 1.0 for black; the 1D MC noise is up to 1.4; earlier paper-normalised check prints varied by several dE00 between normalisations, so 1.0 is optimistic and the controls below guard it).",
        "2.3 dE00 is the usual just-noticeable difference and about 2x the noise floor: a pin that differs from 1D by less than this is not a significant bleed.",
        'The 3D model predicts 13.8 (1.1 mm), 6.2 (3 mm beside C), 7.1 (3 mm beside M), 3.1 (6 mm); "needs the box kernel" is required at about half the predicted size (so a model that is 2x too strong still passes) and in the predicted direction and rank order, not just any difference.',
    ],
    controls="Controls must hold or the print is judged unusable (not a verdict): D1 of the three control windows <= 1.5 (W 12 mm pin centre3 wall predicted 0.14, K pin predicted 0.33, K block predicted 0.39).",
    rules=[
        "NO SIGNIFICANT BLEED (the 1D kernel stands): controls hold AND D1 <= 1.5 for W pin 3 [C|C], W pin 3 [M|M] and W pin 6 [C|C] (wall) AND D1 <= 2.3 for W pin 1.1 [C|C] (wall).",
        "BLEED NEEDS THE BOX KERNEL: controls hold AND D1 >= 6.0 for W pin 1.1 [C|C] (wall) AND D1 >= 3.0 for both W pin 3 [C|C] and W pin 3 [M|M] (wall) AND D3 < D1 for each of these three AND the measured red ratio of the 1.1 and 3 mm pins beside C is below 1 (pin darker than block) AND D1 falls with width for the C pins (1.1 > 3 > 6 > 12 inset, each step by at least 1.0).",
        "INCONCLUSIVE: anything else (including controls failing); report the table as measured, with D1 and D3 for every window, and do not tune.",
        "Same rules on the top (overhead) windows, reported separately; the lead decides if top and wall disagree.",
    ],
    scope="This coupon tests lateral bleed only; the K block, K pin and unit rows are reported as measured, with no threshold.",
    predicted_D1_primary={f"{a}|{h}": row(a, h)["pred_bleed_dE00"] for a, h in PRIMARY},
    predicted_D1_controls={
        f"{a}|{h}": row(a, h)["pred_bleed_dE00"] for a, h in CONTROL
    },
)
meta = dict(
    title="Lateral-leakage coupon A (and optional piece C): pre-registered predictions",
    written="2026-12-04",
    geometry="CURRENT coupon A: base 116.3 x 20 mm, 7 mm high, 19 parts (K base, W block 15, C units 6 mm with W pins 1.1/3/6/12, K pin 3, M and Y units 6 mm with W pin 3, K block 15); all features solid single filament, 8 mm deep, 6 mm vertical wall z 1-7, flat top.  Piece C (translucent black, optional separate print) is the 13 feature layout of lateral_coupon_layout.py.",
    statement="Written before any photo of this print exists (no photo of it is in the repo).  Fresh test set: nothing may be tuned to a photo.  Replaces predictions-superseded.md/json (old geometry).  Nothing here may be edited after the first photo is seen.",
    repo_commit=commit,
    model_file="app/src/assets/model_cone.json (sha256 prefix %s, last changed in 6709bebc7ae6)"
    % os.environ.get("CONE_SHA", "?"),
    model_1d=f"data/measurements/lateral_coupon_predict_1d.ts, {P1['meta']['photons']} photons, seed {P1['meta']['seed']}, 1D MC noise max dE00 {P1['meta']['mc_noise_max_dE00_seed7_vs_13']} (seed 7 vs 13)",
    model_3d=f"project/research/lateral-leakage-scripts/mc3d.py via scripts/predict_3d.py (unchanged, builds the current layout from lateral_coupon_layout.py, which is the generator's layout): N={P3['meta']['N']} photons per window and channel, seeds {P3['meta']['seeds']} averaged, Ri {P3['meta']['ri']}, paper {P3['meta']['paper']}, cone {P3['meta']['cone_deg']} deg; piece C slot 4 = TK optics (mut 0.434 0.385 0.434, albedo 0.59 0.58 0.59)",
    normalisation=crit["reading"],
    ran="locally (4 cores): predict_3d.py about 50 CPU-minutes at 1e6 photons; 1D ts about the same scale; not run on GitHub Actions",
    counts="%d windows: %d on piece A, %d on piece C (windows.json has 68 entries: 40 A + 28 C, not 68 A)"
    % (
        len(rows),
        sum(r["piece"] == "A" for r in rows.values()),
        sum(r["piece"] == "C" for r in rows.values()),
    ),
)
json.dump(
    dict(meta=meta, criteria=crit, windows=rows),
    open(os.path.join(out, "predictions.json"), "w"),
    indent=1,
)
f3 = lambda a: " ".join("%.3f" % x for x in a)
md = f"# Lateral-leakage coupon A: pre-registered predictions (current geometry)\n\n- **Written:** 2026-12-04, before any photo of this print exists. **{meta['statement']}**\n- **Repo commit of the code and model:** `{commit}` (branch feat/bleed-coupon-print); model file {meta['model_file']}\n- **Geometry:** {meta['geometry']}\n- **1D:** {meta['model_1d']}\n- **3D:** {meta['model_3d']}\n- **Run:** {meta['ran']}\n- **Windows:** {meta['counts']}\n- **Normalisation:** {crit['reading']}\n\n## Pass / fail table\n\n**{crit['proposal']}**\n\n"
md += (
    "\n".join(f"- {r}" for r in crit["reasoning"]) + "\n\n" + crit["controls"] + "\n\n"
)
md += "| Verdict | Condition |\n|---|---|\n" + "".join(
    f"| {r.split(':')[0]} | {r.split(':', 1)[1].strip()} |\n" for r in crit["rules"][:3]
)
md += (
    "\n"
    + crit["rules"][3]
    + " "
    + crit["scope"]
    + "\n\n### Predicted D1 (3D vs 1D, dE00) of the criterion windows\n\n| Window | Predicted D1 | 3D ratio to W block (r g b) |\n|---|---|---|\n"
)
for a, h in PRIMARY + CONTROL:
    r = row(a, h)
    md += f"| {a.replace('|', ' ')} {h} | {r['pred_bleed_dE00']:.2f} | {f3(r['model_3d']['ratio_to_W_block'])} |\n"
for piece in ("A", "C"):
    md += f"\n## Piece {piece}\n\nCells: hex on the 1D scale; ratio = 3D window / 3D W block; D1p = predicted dE00 between 1D and 3D. Linear RGB in predictions.json.\n\n| Feature | Window | Height | x (mm) | 1D | 3D | 3D ratio r g b | D1p |\n|---|---|---|---|---|---|---|---|\n"
    for wid, r in rows.items():
        if r["piece"] != piece:
            continue
        md += f"| {r['feature']} | {r['span']} | {r['height']} | {r['x_rel_mm'][0]}-{r['x_rel_mm'][1]} | {r['model_1d']['hex']} | {r['model_3d']['hex']} | {f3(r['model_3d']['ratio_to_W_block'])} | {r['pred_bleed_dE00']:.2f} |\n"
import re

md = re.sub(
    r"\[(\w)\|(\w)\]", lambda m: "[" + m.group(1) + "\\|" + m.group(2) + "]", md
)  # escape the | of neighbour labels in tables
open(os.path.join(out, "predictions.md"), "w").write(md)
print("wrote", len(rows))
