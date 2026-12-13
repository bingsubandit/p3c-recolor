"""Depth ladder report: decision rule, per-depth table, model comparison and edge-bleed summary from the three
per-photo JSONs written by app/sims/depth_ladder_measure.sim.ts (project/test-prints/depth-ladder/results/m_APC_005N.json).
Usage: python3 -I data/measurements/scripts/depth_ladder_report.py RESULTS_DIR PREDICTIONS_JSON
CIEDE2000 as in src/lib/color.ts (Sharma, Wu, Dalal 2005)."""

import json
import math
import sys

import numpy as np


def de00(l1, l2):
    L1, a1, b1 = l1
    L2, a2, b2 = l2
    C1 = math.hypot(a1, b1)
    C2 = math.hypot(a2, b2)
    Cb = (C1 + C2) / 2
    G = 0.5 * (1 - math.sqrt(Cb**7 / (Cb**7 + 25**7)))
    a1p = (1 + G) * a1
    a2p = (1 + G) * a2
    C1p = math.hypot(a1p, b1)
    C2p = math.hypot(a2p, b2)
    hp = lambda b, a: 0 if b == 0 and a == 0 else (math.degrees(math.atan2(b, a)) % 360)
    h1 = hp(b1, a1p)
    h2 = hp(b2, a2p)
    dL = L2 - L1
    dC = C2p - C1p
    if C1p * C2p == 0:
        dh = 0
    else:
        dh = h2 - h1
        if dh > 180:
            dh -= 360
        elif dh < -180:
            dh += 360
    dH = 2 * math.sqrt(C1p * C2p) * math.sin(math.radians(dh / 2))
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
        - 0.17 * math.cos(math.radians(hb - 30))
        + 0.24 * math.cos(math.radians(2 * hb))
        + 0.32 * math.cos(math.radians(3 * hb + 6))
        - 0.2 * math.cos(math.radians(4 * hb - 63))
    )
    dth = 30 * math.exp(-(((hb - 275) / 25) ** 2))
    Rc = 2 * math.sqrt(Cbp**7 / (Cbp**7 + 25**7))
    Sl = 1 + 0.015 * (Lb - 50) ** 2 / math.sqrt(20 + (Lb - 50) ** 2)
    Sc = 1 + 0.045 * Cbp
    Sh = 1 + 0.015 * Cbp * T
    Rt = -math.sin(math.radians(2 * dth)) * Rc
    return math.sqrt(
        (dL / Sl) ** 2 + (dC / Sc) ** 2 + (dH / Sh) ** 2 + Rt * (dC / Sc) * (dH / Sh)
    )


RES, PRED = sys.argv[1], sys.argv[2]
PH = ["APC_0053", "APC_0054", "APC_0055"]
M = {p: json.load(open(f"{RES}/m_{p}.json")) for p in PH}
P = json.load(open(PRED))["cells"]


def cell(p, f, d):
    return [x for x in M[p]["cells"] if x["filament"] == f and x["depth"] == d][0]


for key in ["lab", "labOwn", "labNearW", "labMedK"]:
    print("==", key, "(registered: lab; others are sensitivity)")
    for f in "YW":
        for d in (3, 6, 10, 20):
            v = np.array([cell(p, f, d)[key] for p in PH])
            print(
                f,
                d,
                " | ".join("%.2f/%.2f/%.2f" % tuple(x) for x in v),
                " mean %.2f/%.2f/%.2f sd(L*) %.2f" % (*v.mean(0), v[:, 0].std(ddof=1)),
            )
        m = {d: np.mean([cell(p, f, d)[key] for p in PH], 0) for d in (3, 6, 10, 20)}
        per = [de00(cell(p, f, 6)[key], cell(p, f, 20)[key]) for p in PH]
        print(
            f,
            "dE00(mean c6, mean c20)=%.2f  mean of per-photo dE00=%.2f"
            % (de00(m[6], m[20]), np.mean(per)),
            "per photo",
            [round(x, 2) for x in per],
            "dE(10,20)=%.2f dE(3,20)=%.2f" % (de00(m[10], m[20]), de00(m[3], m[20])),
        )
print("== backing models (report only)")
for f in "YW":
    meas = {d: np.mean([cell(p, f, d)["lab"] for p in PH], 0) for d in (3, 6, 10, 20)}
    print(
        f,
        "measured L*(d)-L*(20)",
        [round(meas[d][0] - meas[20][0], 2) for d in (3, 6, 10, 20)],
        "dE00(d,20)",
        [round(de00(meas[d], meas[20]), 2) for d in (3, 6, 10, 20)],
    )
    for m in ("cavity", "planar5", "box"):
        pd = {x["depth"]: x["lab"] for x in P[f"{f}_{m}"]["perDepth"]}
        print(
            " ",
            m,
            "pred L*(d)-L*(20)",
            [round(pd[d][0] - pd[20][0], 2) for d in (3, 6, 10, 20)],
            "dE00(d,20)",
            [round(de00(pd[d], pd[20]), 2) for d in (3, 6, 10, 20)],
            "absolute dE00 pred-meas",
            [round(de00(pd[d], meas[d]), 1) for d in (3, 6, 10, 20)],
        )
print(
    "== edge bleed: dE00 of a window vs the 3 mm centre patch, mean over photos and depths"
)
rows = []
for f in "YW":
    for d in (3, 6, 10, 20):
        for p in PH:
            c = cell(p, f, d)
            for k, v in c["bleed"].items():
                if k.startswith("sq"):
                    rows.append(
                        (
                            f,
                            "centre",
                            k,
                            de00(v["lab"], c["lab"]),
                            v["lab"][0] - c["lab"][0],
                        )
                    )
                else:
                    sd, w, i = k.split("_")
                    rows.append(
                        (
                            f,
                            c["left"] if sd == "L" else c["right"],
                            (w, i),
                            de00(v["lab"], c["lab"]),
                            v["lab"][0] - c["lab"][0],
                        )
                    )
for f, nb in (("Y", "K"), ("Y", "W"), ("W", "K")):
    for w in (1, 2, 3):
        print(
            f,
            "neighbour",
            nb,
            "width",
            w,
            " ".join(
                "inset%s: dE %.2f dL* %.2f"
                % (
                    i,
                    np.mean(
                        [
                            r[3]
                            for r in rows
                            if r[0] == f and r[1] == nb and r[2] == (f"w{w}", f"i{i}")
                        ]
                    ),
                    np.mean(
                        [
                            r[4]
                            for r in rows
                            if r[0] == f and r[1] == nb and r[2] == (f"w{w}", f"i{i}")
                        ]
                    ),
                )
                for i in (1.5, 2.5, 3.5)
            ),
        )
for f in "YW":
    print(
        f,
        "squares",
        " ".join(
            "%s: %.2f" % (s, np.mean([r[3] for r in rows if r[0] == f and r[2] == s]))
            for s in ("sq2", "sq3", "sq4")
        ),
    )
