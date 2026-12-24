import sys

sys.path.insert(
    0, "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/w"
)
from mlib import *
import json, re

S = 2016 / 2000
names = [
    "Sky",
    "Pink",
    "Orange",
    "Leaf",
    "Purple",
    "Brown",
    "Olive",
    "Navy",
    "Forest",
    "Peach",
    "Teal",
    "K ref",
    "W ref",
]
leg = open("project/test-prints/P3C calibration check - legend.md").read()
pred = {}
alt = {}
for l in leg.split("\n"):
    c = l.split("|")
    if l.startswith("| ") and c[1].strip().isdigit() and int(c[1]) <= 11:
        i = int(c[1]) - 1
        pred[i] = [float(x) for x in c[4].split(",")]
        alt[i] = [float(x) for x in c[6].split(",")]
# K base from model test overhead photo: K nub 26,25,24 normalised by W nub 169,164,150 x0.85
Kb = lin3([26, 25, 24]) / lin3([169, 164, 150]) * 0.85
cfg = {
    "c70d9b10": dict(
        alias="36f2a2e2",
        xs=[108, 268, 415, 565, 715, 860, 1012, 1160, 1310, 1465, 1615, 1765, 1915],
        y=1006,
        hw=30,
        hh=16,
        py=1148,
    ),
    "403c3c6f": dict(
        alias="72ee7a28",
        xs=[45, 175, 335, 490, 650, 808, 970, 1130, 1290, 1455, 1610, 1790, 1935],
        y=848,
        hw=26,
        hh=16,
        py=1040,
    ),
}
# paper y for 403: below plate
res = {}
for p, c in cfg.items():
    im = load(p)
    A = np.asarray(im)
    boxes = []
    pboxes = []
    for k, x in enumerate(c["xs"]):
        X = x * S
        hw = c["hw"]
        if p == "403c3c6f" and k == 0:
            X = 40
            hw = 22
        if p == "403c3c6f" and k == 12:
            X = 1975
            hw = 24
        if p == "c70d9b10" and k == 12:
            X = 1962
            hw = 26
        boxes.append((X - hw, c["y"] - c["hh"], X + hw, c["y"] + c["hh"]))
        pboxes.append(
            (
                X - 45 if k not in (0, 12) else X - 30,
                c["py"],
                X + 45 if k not in (0, 12) else X + 30,
                c["py"] + 40,
            )
        )
    json.dump({"face": boxes, "paper": pboxes}, open(f"cal_{p}_boxes.json", "w"))
    overlay(
        im,
        boxes + pboxes,
        f"cal_{p}_overlay.png",
        colors=["red"] * 13 + ["cyan"] * 13,
        scale=0.9,
        crop=(0, c["y"] - 170, 2016, c["y"] + 330),
    )
    for stat in ("p", "median"):
        v = [lin3(sample(A, b, stat)) for b in boxes]
        pw = [lin3(sample(A, b, stat)) for b in pboxes]
        raw = [sample(A, b, stat) for b in boxes]
        K, W = v[11], v[12]
        out = {
            "raw": [list(map(float, r)) for r in raw],
            "paper_lin": [list(map(float, x)) for x in pw],
        }
        modes = {}
        modes["paper"] = [v[i] / pw[i] * 0.9 for i in range(13)]
        Kn = modes["paper"][11]
        modes["paper+K"] = [
            (modes["paper"][i] - Kn) / (0.9 - Kn) * (0.9 - Kb) + Kb for i in range(13)
        ]
        modes["W only"] = [v[i] / W * 0.85 for i in range(13)]
        modes["W+K"] = [(v[i] - K) / (W - K) * (0.85 - Kb) + Kb for i in range(13)]
        for m, ls in modes.items():
            labs = [lab_lin(l) for l in ls]
            e = [de00(labs[i], pred[i]) for i in range(11)]
            ea = [de00(labs[i], alt[i]) for i in range(11)]
            out[m] = dict(
                lab=[list(map(float, l)) for l in labs],
                dE=e,
                dE_alt=ea,
                med=float(np.median(e)),
                med_alt=float(np.median(ea)),
            )
            print(
                p,
                cfg[p]["alias"],
                stat,
                m,
                "median main %.1f alt %.1f" % (np.median(e), np.median(ea)),
                "K L %.1f" % labs[11][0],
            )
        res[p + "|" + stat] = out
json.dump(res, open("cal_results_raw.json", "w"))
