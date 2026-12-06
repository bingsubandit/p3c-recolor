"""Post-processing of the score_*.json files of plate_a_score_multi.sim.ts (plate v3 A'). Python 3, numpy.
usage: analyse.py DIR_WITH_score_json OUT.json   (files score_P.json, score_S1..S3.json, optional score_P_active.json)"""

import json, sys, numpy as np, os

d = sys.argv[1]


def lab(lin):
    lin = np.maximum(np.array(lin, float), 1e-4)
    M = np.array(
        [
            [0.4124564, 0.3575761, 0.1804375],
            [0.2126729, 0.7151522, 0.0721750],
            [0.0193339, 0.1191920, 0.9503041],
        ]
    )
    xyz = M @ lin / np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > 216 / 24389, np.cbrt(xyz), (24389 / 27 * xyz + 16) / 116)
    return np.array([116 * f[1] - 16, 500 * (f[0] - f[1]), 200 * (f[1] - f[2])])


def de00(a, b):
    L1, a1, b1 = a
    L2, a2, b2 = b
    C1 = np.hypot(a1, b1)
    C2 = np.hypot(a2, b2)
    Cb = (C1 + C2) / 2
    G = 0.5 * (1 - np.sqrt(Cb**7 / (Cb**7 + 25**7)))
    a1p = (1 + G) * a1
    a2p = (1 + G) * a2
    C1p = np.hypot(a1p, b1)
    C2p = np.hypot(a2p, b2)
    h1 = np.degrees(np.arctan2(b1, a1p)) % 360
    h2 = np.degrees(np.arctan2(b2, a2p)) % 360
    dL = L2 - L1
    dC = C2p - C1p
    dh = h2 - h1
    if C1p * C2p == 0:
        dh = 0
    elif dh > 180:
        dh -= 360
    elif dh < -180:
        dh += 360
    dH = 2 * np.sqrt(C1p * C2p) * np.sin(np.radians(dh / 2))
    Lb = (L1 + L2) / 2
    Cbp = (C1p + C2p) / 2
    if C1p * C2p == 0:
        hb = h1 + h2
    elif abs(h1 - h2) <= 180:
        hb = (h1 + h2) / 2
    elif h1 + h2 < 360:
        hb = (h1 + h2 + 360) / 2
    else:
        hb = (h1 + h2 - 360) / 2
    T = (
        1
        - 0.17 * np.cos(np.radians(hb - 30))
        + 0.24 * np.cos(np.radians(2 * hb))
        + 0.32 * np.cos(np.radians(3 * hb + 6))
        - 0.20 * np.cos(np.radians(4 * hb - 63))
    )
    dth = 30 * np.exp(-(((hb - 275) / 25) ** 2))
    Rc = 2 * np.sqrt(Cbp**7 / (Cbp**7 + 25**7))
    Sl = 1 + 0.015 * (Lb - 50) ** 2 / np.sqrt(20 + (Lb - 50) ** 2)
    Sc = 1 + 0.045 * Cbp
    Sh = 1 + 0.015 * Cbp * T
    Rt = -np.sin(np.radians(2 * dth)) * Rc
    return float(
        np.sqrt(
            (dL / Sl) ** 2
            + (dC / Sc) ** 2
            + (dH / Sh) ** 2
            + Rt * (dC / Sc) * (dH / Sh)
        )
    )


CL = ["wall", "roof", "top", "skin over K", "skin over W", "wedge"]


def st(v):
    v = np.array(v, float)
    return (
        dict(
            n=len(v),
            median=float(np.median(v)),
            p90=float(np.percentile(v, 90)),
            mean=float(v.mean()),
        )
        if len(v)
        else dict(n=0)
    )


S = {
    n: json.load(open(os.path.join(d, "score_%s.json" % n)))
    for n in ["P", "S1", "S2", "S3"]
    if os.path.exists(os.path.join(d, "score_%s.json" % n))
}
out = {}
# check my dE00 against the sim's
P = S["P"]
chk = max(abs(de00(lab(s["Rx"]), lab(s["v"])) - s["dE00"]) for s in P["scored"])
out["dE00_check_max_abs_diff_vs_sim"] = chk
fr = [n for n in ["S1", "S2", "S3"] if n in S]
byid = {n: {s["id"]: s for s in S[n]["scored"]} for n in fr}
out["frames"] = {
    n: {c: st([s["dE00"] for s in S[n]["scored"] if s["cls"] == c]) for c in CL}
    for n in fr
}
for n in fr:
    out["frames"][n]["overall"] = st([s["dE00"] for s in S[n]["scored"]])
out["frame_spread"] = {}
for c in CL + ["overall"]:
    meds = [out["frames"][n][c]["median"] for n in fr]
    out["frame_spread"][c] = dict(
        medians=meds, range=max(meds) - min(meds), sd=float(np.std(meds, ddof=1))
    )
# per-observation frame-to-frame dE00 spread of the measured value v (same window across frames, pairwise)
ids = sorted(set.intersection(*[set(byid[n]) for n in fr]))
pair = []
cls_of = {i: byid[fr[0]][i]["cls"] for i in ids}
for i in ids:
    vs = [byid[n][i]["v"] for n in fr]
    ds = [
        de00(lab(vs[a]), lab(vs[b]))
        for a in range(len(vs))
        for b in range(a + 1, len(vs))
    ]
    pair.append((i, cls_of[i], float(np.mean(ds))))
out["v_pairwise_dE00_median_by_class"] = {
    c: float(np.median([p[2] for p in pair if p[1] == c])) for c in CL
}
# frame average: per window average of v (linear) and Rx over the frames, then dE00
avg = []
for i in ids:
    v = np.mean([byid[n][i]["v"] for n in fr], 0)
    R = np.mean([byid[n][i]["Rx"] for n in fr], 0)
    avg.append(
        dict(
            id=i, cls=cls_of[i], v=v.tolist(), Rx=R.tolist(), dE00=de00(lab(R), lab(v))
        )
    )
out["frame_avg"] = {c: st([a["dE00"] for a in avg if a["cls"] == c]) for c in CL}
out["frame_avg"]["overall"] = st([a["dE00"] for a in avg])
out["frame_avg_obs"] = avg
json.dump(out, open(sys.argv[2], "w"))
print(
    json.dumps({k: v for k, v in out.items() if k != "frame_avg_obs"}, indent=1)[:6000]
)
