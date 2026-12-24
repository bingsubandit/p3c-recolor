"""Exploratory camera check: plate v3 A' set D (DNG, vignette-fixed) readings of solid single-filament
tops (C, M, Y units 100%) and W/K pins of piece A, against the published hex, normalised by the white
paper strip in the same frame. No model fit or selection depends on this. Run: python3 camera_check.py

Method: lin / paper(x) per channel, paper(x) = linear interpolation (clamped) of the 8 paper cells of
the frame at the window's x along the piece; then x S (S = 1.0: paper counted as a perfect white;
S = 0.9: repo convention for office paper). Lab = app's linToLab (sRGB D65, same constants as
app/src/lib/color.ts); dE00 = CIEDE2000. Pair-normalised row (C, M, Y only): q = (v-RK)/(RW-RK) with
the unit's own K/W pins (refs of windows.json), v = 0.85 q (app WHITE_LEVEL footing), against the hex
scaled by 0.85 in linear light.
"""

import json, math, os, statistics as st, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", "..", "..", ".."))
D = os.path.join(ROOT, "data", "measurements", "plate_v3_A", "D_vigfix")
sys.path.insert(0, os.path.join(HERE, ".."))
from colorlib import de00  # CIEDE2000 (Sharma et al.)

M = np.array(
    [
        [0.4124564, 0.3575761, 0.1804375],
        [0.2126729, 0.7151522, 0.072175],
        [0.0193339, 0.119192, 0.9503041],
    ]
)
WP = np.array([0.95047, 1.0, 1.08883])
EPS, KAPPA = 216 / 24389, 24389 / 27


def lin_to_lab(lin):
    t = (M @ np.clip(np.asarray(lin, float), 0, None)) / WP
    f = np.where(t > EPS, np.cbrt(t), (KAPPA * t + 16) / 116)
    return (116 * f[1] - 16, 500 * (f[0] - f[1]), 200 * (f[1] - f[2]))


def hex_lin(h):
    n = [int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return np.array(
        [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in n]
    )


# hex: Snapmaker CMY have no published hex, the app uses the nominal process colours of the baked
# table (app/src/assets/recipes.json); K Overture and W Bambu are published (publishedFilaments.ts).
HEX = {"C": "#0086D6", "M": "#EC008C", "Y": "#F4EE2A", "K": "#0d110e", "W": "#ffffff"}
# window ids on piece A, T view (x: centre along the piece, mm; windows.json)
WIN = {
    "C": ("T:top:0", 76.25),
    "M": ("T:top:2", 106.25),
    "Y": ("T:top:4", 136.25),
    "W": ("T:pinTop:0", 68.0),
    "W2": ("T:pinTop:2", 98.0),
    "W3": ("T:pinTop:4", 128.0),
    "K": ("T:pinTop:1", 83.0),
    "K2": ("T:pinTop:3", 113.0),
    "K3": ("T:pinTop:5", 143.0),
}
PAIR = {
    "C": ("T:pinTop:1", "T:pinTop:0"),
    "M": ("T:pinTop:3", "T:pinTop:2"),
    "Y": ("T:pinTop:5", "T:pinTop:4"),
}
FRAMES = ["D10_T_A", "D11_T_A", "D12_T_A"]
out = {"rows": []}


def lab_l_matched(lab, ref):
    return (ref[0], lab[1], lab[2])


for fr in FRAMES:
    d = json.load(open(os.path.join(D, fr + ".json")))
    rd = {r["id"]: np.array(r["lin"]) for r in d["readings"]}
    px = np.array([p["x"] for p in d["paperRule"] if p["reading"]])
    pl = np.array([p["reading"]["lin"] for p in d["paperRule"] if p["reading"]])
    paper_mean = pl.mean(axis=0)
    paper_cv = float((pl[:, 1].max() - pl[:, 1].min()) / pl[:, 1].mean())
    for key, (wid, x) in WIN.items():
        pap = np.array([np.interp(x, px, pl[:, c]) for c in range(3)])
        ratio = rd[wid] / pap
        sp = float(np.mean([r["spread"] for r in d["readings"] if r["id"] == wid]))
        for S in (1.0, 0.9):
            lab = lin_to_lab(ratio * S)
            hx = lin_to_lab(hex_lin(HEX[key[0]]))
            out["rows"].append(
                dict(
                    frame=fr,
                    f=key[0],
                    key=key,
                    S=S,
                    lab=lab,
                    hexlab=hx,
                    de=de00(lab, hx),
                    de_Lmatch=de00(lab_l_matched(lab, hx), hx),
                    raw=rd[wid].tolist(),
                    paper=pap.tolist(),
                    paper_range=paper_cv,
                    paper_mean=paper_mean.tolist(),
                    spread=sp,
                )
            )
    for f in "CMY":
        k, w = PAIR[f]
        wid = WIN[f][0]
        q = (rd[wid] - rd[k]) / (rd[w] - rd[k])
        lab = lin_to_lab(0.85 * q)
        hx = lin_to_lab(0.85 * hex_lin(HEX[f]))
        out["rows"].append(
            dict(
                frame=fr,
                f=f,
                key=f,
                S="pair",
                lab=lab,
                hexlab=hx,
                de=de00(lab, hx),
                de_Lmatch=de00((hx[0], lab[1], lab[2]), hx),
                q=q.tolist(),
            )
        )
json.dump(
    out,
    open(os.path.join(HERE, "camera_check_results.json"), "w"),
    indent=1,
    default=float,
)


def fmt(l):
    return " ".join(f"{v:6.1f}" for v in l)


for S in (0.9, 1.0, "pair"):
    print(f"\n== normalisation S={S}")
    for key in list(WIN) if S != "pair" else "CMY":
        rs = [r for r in out["rows"] if r["key"] == key and r["S"] == S]
        labs = np.array([r["lab"] for r in rs])
        med = np.median(labs, axis=0)
        des = [r["de"] for r in rs]
        dl = [r["de_Lmatch"] for r in rs]
        sd = [de00(tuple(a), tuple(med)) for a in labs]
        print(
            f"{key:3s} Lab {fmt(med)} | hex {fmt(rs[0]['hexlab'])} | dE00 per frame {[round(x,1) for x in des]} med {st.median(des):.1f}"
            f" | L-matched med {st.median(dl):.1f} | frame spread (dE00 to median, max) {max(sd):.2f}"
        )
print(
    "paper range along strip (green, max-min over mean) per frame:",
    {
        r["frame"]: round(r["paper_range"], 3)
        for r in out["rows"]
        if r["key"] == "W" and r["S"] == 1.0
    },
)
print(
    "paper mean lin per frame:",
    {
        r["frame"]: [round(v, 3) for v in r["paper_mean"]]
        for r in out["rows"]
        if r["key"] == "W" and r["S"] == 1.0
    },
)

# Secondary row, phone-processed JPG (IMG_2796/2797 mean, bare end of the wedge strips, paper-normalised
# x0.9, 10-50 pct; values copied from README.md section 11, "Wedge"); the K strip does not exist there.
JPG = {
    "C": (57.8, -3.0, -42.6),
    "M": (47.7, 54.0, -1.6),
    "Y": (80.6, -4.5, 78.3),
    "W": (90.7, -1.8, 0.8),
}
print("\n== secondary: phone-processed JPG, wedge bare strips, paper x0.9")
for k, lab in JPG.items():
    hx = lin_to_lab(hex_lin(HEX[k]))
    print(
        f"{k}  Lab {fmt(lab)} | hex {fmt(hx)} | dE00 {de00(lab, hx):.1f} | L-matched {de00((hx[0], lab[1], lab[2]), hx):.1f}"
    )
