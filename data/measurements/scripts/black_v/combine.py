"""Print V, one piece and view (V1 front here; V2 later with the same code): reads the per-photo outputs of
app/sims/black_v_measure.sim.ts and writes the window-quality flags, the measured-V1-F*.json (README post-V1 format),
the across-photo agreement and the per-window records for the ledger.
Run from the repo root: python3 -I data/measurements/scripts/black_v/combine.py OUT_JSON MEASURE_DIR KEY1 [KEY2 ...]
(KEYn = the per-photo JSON names without .json; the PRIMARY photo is chosen by the rule below, not by order.)

Photo classification rule (frozen, no constants): the frames of one view are ranked by the lighting evenness along the row,
the largest relative range max/min - 1 over the three white pins' pinMid readings (the same height, same material), taken
over the three channels and then the maximum; the frame with the smallest figure is the PRIMARY frame (V1_F), every other
frame is "poorer light" and is used for the across-photo agreement only, never for the fit.

Normalisation (the app's pair path, gamma 1): v = RK + q (RW - RK) per channel with the K and W reference windows of
windows.json (each window's own `refs`); the readings written are the primary frame's raw linear values (pins and skins),
so the fit's pair normalisation is the app's. The agreement figure compares q of each window between frames on a common
nominal footing (K 0.02, W 0.8 linear), mapped to dE00.

Window-quality rule (defined from the V1 photos only, frozen for V2; applies to K-backed skin windows, where the black
non-uniformity of Maia's observation is): noise-normalised spread s* = spread x sqrt(L) (spread = half the 16-84 percentile
range of the window's pixel luminance over the median, L the window's median luminance, linear: shot noise gives a spread
proportional to 1/sqrt(L)); patch index PI = s*(window) / median s* of the five pinLow pins (solid, uniform) of the same frame.
PI > sqrt(2) means more than half of the window's variance is not explained by the noise of uniform solids. A K-backed skin
window with PI > sqrt(2) in the primary frame is EXCLUDED from measured-V1-F.json (kept in measured-V1-F-all.json and in the
ledger). W-backed windows are not tested: coloured skins on the white core show a raised PI from their chroma and layer
lines (1.0 to 1.9 in V1), which says nothing about black.
"""

import json, math, os, sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from colorlib import lab, de00

RK, RW = (
    0.02,
    0.8,
)  # nominal common footing for dE00 of q (only for the agreement figure)
WIN = {w["id"]: w for w in json.load(open("project/test-prints/black-V/windows.json"))}
out, d = sys.argv[1], sys.argv[2]
KEYS = sys.argv[3:]
P = {k: json.load(open(f"{d}/{k}.json")) for k in KEYS}


def wrange(k):
    R = P[k]["readings"]
    w = [
        R[i]["lin"] for i in R if i.startswith("F:pinMid:") and WIN[i]["backing"] == "W"
    ]
    return max(max(x[c] for x in w) / min(x[c] for x in w) - 1 for c in range(3))


EVEN = {k: wrange(k) for k in KEYS}
PHOTOS = sorted(KEYS, key=lambda k: EVEN[k])  # primary first


def L(r):
    return 0.2126 * r["lin"][0] + 0.7152 * r["lin"][1] + 0.0722 * r["lin"][2]


def sstar(r):
    return r["spread"] * math.sqrt(max(L(r), 1e-9))


def med(x):
    x = sorted(x)
    n = len(x)
    return x[n // 2] if n % 2 else (x[n // 2 - 1] + x[n // 2]) / 2


base = {}
for k in PHOTOS:
    R = P[k]["readings"]
    for band in ("pinLow", "pinMid"):
        base[(k, band)] = med(
            [sstar(r) for i, r in R.items() if i.startswith(f"F:{band}:")]
        )
recs, qs = [], {}
for k in PHOTOS:
    R = P[k]["readings"]
    for i, r in R.items():
        w = WIN[i]
        band = "pinLow" if (i.split(":")[1] in ("pinLow", "skinK")) else "pinMid"
        pi = sstar(r) / base[(k, band)]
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
            "PI": pi,
            "window_px": r["win"],
        }
        if w["feature"] == "skin":
            kk, ww = R[w["refs"]["k"]], R[w["refs"]["w"]]
            q = [
                (r["lin"][c] - kk["lin"][c]) / (ww["lin"][c] - kk["lin"][c])
                for c in range(3)
            ]
            rec["q_pair"] = q
            qs.setdefault(i, {})[k] = q
        recs.append(rec)

# agreement, exclusion and combined readings
f0 = P[PHOTOS[0]]["readings"]
allr, kept, excluded = {i: r["lin"] for i, r in f0.items()}, {}, []
for i, r in f0.items():
    if i.startswith("F:pin"):
        kept[i] = r["lin"]
        continue
    pi0 = next(x["PI"] for x in recs if x["id"] == i and x["photo_key"] == PHOTOS[0])
    if WIN[i]["backing"] == "K" and (pi0 > math.sqrt(2) or r["gate"]):
        excluded.append(i)
    else:
        kept[i] = r["lin"]
agree = []
for i, byp in qs.items():
    a, b = byp[PHOTOS[0]], byp[PHOTOS[1]] if len(PHOTOS) > 1 else byp[PHOTOS[0]]
    g = lambda q: lab(
        [255 * min(1, max(0, RK + q[c] * (RW - RK))) ** (1 / 2.2) for c in range(3)]
    )
    agree.append(
        {
            "id": i,
            "q_primary": a,
            "q_other": b,
            "dq": [a[c] - b[c] for c in range(3)],
            "dE00_common_footing": de00(g(a), g(b)),
        }
    )
json.dump({"raw": True, "readings": kept}, open(out, "w"), indent=1)
json.dump(
    {"raw": True, "readings": allr},
    open(out.replace(".json", "-all.json"), "w"),
    indent=1,
)
summary = {
    "photos_primary_first": PHOTOS,
    "evenness_Wpin_range": EVEN,
    "n_skin_windows": len(qs),
    "excluded_by_patch_rule": excluded,
    "baseline_sstar": {f"{k}:{b}": v for (k, b), v in base.items()},
    "agreement": agree,
}
json.dump(
    {"summary": summary, "records": recs},
    open(os.path.join(d, "V1_F_records.json"), "w"),
    indent=1,
)
de = sorted(a["dE00_common_footing"] for a in agree)
print("primary", PHOTOS[0], "evenness", EVEN)
print("skin windows", len(qs), "excluded", excluded)
print(
    "agreement dE00 common footing: median %.2f p90 %.2f max %.2f"
    % (med(de), de[int(0.9 * len(de))], de[-1])
)
