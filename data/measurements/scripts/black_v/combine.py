"""Print V, one piece (V1 here; V2 later with the same code): reads the per-photo outputs of app/sims/black_v_measure.sim.ts
and writes the measured-V1.json of post-V1/README.md, the per-window records, the patch index and the across-frame agreement.
Run from the repo root:
  python3 -I data/measurements/scripts/black_v/combine.py OUT_JSON MEASURE_DIR KEY [KEY ...]
KEY = per-photo JSON name without .json, e.g. V1_F_APC_0037 (view F) or V1_T_APC_0043 (view T). OUT_JSON gets the readings
of the PRIMARY frame of each view (F: the face windows and pins, T: the tile windows and bare halves), all windows, nothing
excluded. Records go to MEASURE_DIR/V1_records.json.

Photo classification rule (frozen, no constants): the frames of one view are ranked by the lighting evenness along the row,
the largest relative range max/min - 1 over the three channels of the readings of the reference windows that are the same
material at the same height: F: the white pins' pinMid windows; T: the bare white halves' T:bareW windows (the same rule
carried over to the view without pins, fixed before any tile value was read). The frame with the smallest figure is the PRIMARY
frame; every other frame is "poorer light", used for the across-frame agreement only, never for the fit.

Normalisation (the app's pair path, gamma 1): v = RK + q (RW - RK) per channel with the K and W reference windows of
windows.json (each window's own `refs`: pins for faces, bare halves for tiles) of the same frame; the readings written are the
primary frame's raw linear values (references and windows), so the fit's pair normalisation is the app's. The agreement
compares q of each window between the primary frame and each other frame on a common nominal footing (K 0.02, W 0.8 linear),
mapped to dE00.

Patch index PI (reported for every window, NO exclusion; lead decision 2026-12-08, before any V2 window was measured: the patchy
thin-black skins are the effect print V measures): noise-normalised spread s* = spread x sqrt(L) (spread = half the 16-84
percentile range of the window's pixel luminance over the median, L the window's median luminance, linear; shot noise gives a
spread proportional to 1/sqrt(L)); PI = s* / median s* of the same-band uniform references of the frame (F: the five pinLow pins
for K-backed, the five pinMid pins for W-backed windows; T: the four bareK windows for K-backed, the four bareW windows for
W-backed tiles). PI > sqrt(2) would mean more than half of the window's variance is not explained by the noise of uniform solids.
"""

import json, math, os, sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from colorlib import lab, de00

RK, RW = 0.02, 0.8
WIN = {w["id"]: w for w in json.load(open("project/test-prints/black-V/windows.json"))}
out, d = sys.argv[1], sys.argv[2]
KEYS = sys.argv[3:]
P = {k: json.load(open(f"{d}/{k}.json")) for k in KEYS}


def L(r):
    return 0.2126 * r["lin"][0] + 0.7152 * r["lin"][1] + 0.0722 * r["lin"][2]


def sstar(r):
    return r["spread"] * math.sqrt(max(L(r), 1e-9))


def med(x):
    x = sorted(x)
    n = len(x)
    return x[n // 2] if n % 2 else (x[n // 2 - 1] + x[n // 2]) / 2


def evenness(k):
    R = P[k]["readings"]
    pre = "F:pinMid:" if P[k]["view"] == "F" else "T:bareW:"
    w = [R[i]["lin"] for i in R if i.startswith(pre) and WIN[i]["backing"] == "W"]
    return max(max(x[c] for x in w) / min(x[c] for x in w) - 1 for c in range(3))


def band(i):
    f = i.split(":")[1]
    if f in ("pinLow", "skinK"):
        return "F:pinLow:"
    if f in ("pinMid", "skinW"):
        return "F:pinMid:"
    return "T:bareK:" if f in ("tileK", "bareK") else "T:bareW:"


def nominal(q):
    return lab(
        [255 * min(1, max(0, RK + q[c] * (RW - RK))) ** (1 / 2.2) for c in range(3)]
    )


views = {}
for k in KEYS:
    views.setdefault(P[k]["view"], []).append(k)
even = {k: evenness(k) for k in KEYS}
readings, recs, summary = {}, [], {"views": {}}
for v, ks in views.items():
    ks = sorted(ks, key=lambda k: even[k])
    prim = ks[0]
    base, qs = {}, {}
    for k in ks:
        R = P[k]["readings"]
        for b in {band(i) for i in R}:
            base[(k, b)] = med(
                [
                    sstar(r)
                    for i, r in R.items()
                    if i.startswith(b) and WIN[i]["feature"] in ("pin", "bare")
                ]
            )
        for i, r in R.items():
            w = WIN[i]
            rec = {
                "id": i,
                "photo_key": k,
                "lin": r["lin"],
                "n": r["n"],
                "clipFrac": r["clipFrac"],
                "crushFrac": r["crushFrac"],
                "spread": r["spread"],
                "quadrant_median_lum": r["quad"],
                "gate": r["gate"],
                "minInsetPx": r["minInsetPx"],
                "PI": sstar(r) / base[(k, band(i))],
                "window_px": r["win"],
            }
            if w["feature"] in ("skin", "tile"):
                kk, ww = R[w["refs"]["k"]], R[w["refs"]["w"]]
                q = [
                    (r["lin"][c] - kk["lin"][c]) / (ww["lin"][c] - kk["lin"][c])
                    for c in range(3)
                ]
                rec["q_pair"] = q
                qs.setdefault(i, {})[k] = q
            recs.append(rec)
    for i, r in P[prim]["readings"].items():
        readings[i] = r["lin"]
    agree = {}
    for k in ks[1:]:
        a = []
        for i, byp in qs.items():
            a.append(
                {
                    "id": i,
                    "q_primary": byp[prim],
                    "q_other": byp[k],
                    "dq": [byp[prim][c] - byp[k][c] for c in range(3)],
                    "dE00_common_footing": de00(nominal(byp[prim]), nominal(byp[k])),
                }
            )
        agree[k] = a
    summary["views"][v] = {
        "frames_primary_first": ks,
        "evenness": {k: even[k] for k in ks},
        "n_windows_read": len(P[prim]["readings"]),
        "agreement_vs_primary": {
            k: {
                "median": med([x["dE00_common_footing"] for x in a]),
                "p90": sorted(x["dE00_common_footing"] for x in a)[int(0.9 * len(a))],
                "max": max(x["dE00_common_footing"] for x in a),
                "per_window": a,
            }
            for k, a in agree.items()
        },
        "baseline_sstar": {f"{k}:{b}": x for (k, b), x in base.items()},
    }
    print(v, "primary", prim, "evenness", {k: round(even[k], 3) for k in ks})
    for k, a in agree.items():
        de = sorted(x["dE00_common_footing"] for x in a)
        print(
            "  agreement",
            k,
            "vs primary: dE00 median %.2f p90 %.2f max %.2f (%d windows)"
            % (med(de), de[int(0.9 * len(de))], de[-1], len(de)),
        )
json.dump({"raw": True, "readings": readings}, open(out, "w"), indent=1)
json.dump(
    {"summary": summary, "records": recs},
    open(os.path.join(d, "V1_records.json"), "w"),
    indent=1,
)
print("measured file:", out, len(readings), "readings")
