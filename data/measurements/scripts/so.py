import sys

sys.path.insert(
    0, "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/w"
)
from mlib import *
import json

names = ["Y+K 2%", "Y+K 5%", "Y+K 10%", "Y+K 20%", "Y", "K", "W"]
# photo: list of (rowname, surface, [x centers], y, hw, hh)
P = {
    "29c02e6b": dict(
        rows=[
            (
                "A (top/back)",
                "top-down/roof view",
                [324, 537, 746, 959, 1172, 1389, 1600],
                672,
                45,
                28,
            ),
            (
                "B (bottom/front)",
                "top-down/roof view",
                [300, 520, 739, 961, 1183, 1403, 1622],
                900,
                45,
                28,
            ),
        ],
        crop=(0, 450, 2016, 1100),
    ),
    "2b87bc91": dict(
        rows=[
            (
                "A (top/back)",
                "roof band",
                [239, 472, 706, 944, 1189, 1439, 1678],
                642,
                45,
                16,
            ),
            (
                "A (top/back)",
                "vertical-face band",
                [239, 472, 706, 944, 1189, 1439, 1678],
                752,
                45,
                10,
            ),
            (
                "B (bottom/front)",
                "roof band",
                [144, 411, 678, 950, 1222, 1494, 1767],
                868,
                45,
                16,
            ),
            (
                "B (bottom/front)",
                "vertical-face band",
                [144, 411, 678, 950, 1222, 1494, 1767],
                950,
                45,
                10,
            ),
        ],
        crop=(0, 450, 2016, 1100),
    ),
    "79fadc46": dict(
        rows=[
            (
                "A (top/back)",
                "top-down/roof view",
                [337, 570, 800, 1033, 1261, 1483, 1706],
                506,
                45,
                26,
            ),
            (
                "B (bottom/front)",
                "top-down/roof view",
                [291, 539, 791, 1041, 1283, 1511, 1759],
                728,
                45,
                26,
            ),
        ],
        crop=(0, 400, 2016, 900),
    ),
    "6a598332": dict(
        rows=[
            (
                "strip (hand-held)",
                "side view",
                [215, 418, 614, 802, 988, 1175, 1357],
                None,
                40,
                22,
            )
        ],
        crop=(0, 900, 1512, 1400),
        ys=[1080, 1098, 1123, 1148, 1182, 1197, 1235],
    ),
    "2befdfac": dict(
        rows=[
            (
                "strip (hand-held)",
                "side view",
                [214, 408, 597, 783, 965, 1148, 1318],
                None,
                40,
                22,
            )
        ],
        crop=(0, 1100, 1512, 1500),
        ys=[1212, 1235, 1260, 1282, 1306, 1330, 1350],
    ),
}
out = {}
for p, c in P.items():
    im = load(p)
    A = np.asarray(im)
    boxes = []
    lab_ = []
    res = {}
    for rn, surf, xs, y, hw, hh in c["rows"]:
        ys = c.get("ys", [y] * 7)
        bx = [(x - hw, yy - hh, x + hw, yy + hh) for x, yy in zip(xs, ys)]
        raw = [sample(A, b, "p") for b in bx]
        v = [lin3(r) for r in raw]
        W = v[6]
        L = [lab_lin(t / W * 0.85) for t in v]
        res[rn + " | " + surf] = {
            n: dict(raw=list(map(float, r)), lab=list(map(float, l)))
            for n, r, l in zip(names, raw, L)
        }
        boxes += bx
        lab_ += [n for n in names]
        print(p, rn, surf)
        [
            print(
                f"   {n:7s} raw {[round(float(t)) for t in r]}  L{l[0]:5.1f} a{l[1]:6.1f} b{l[2]:6.1f}"
            )
            for n, r, l in zip(names, raw, L)
        ]
    cols = ["red"] * len(boxes)
    overlay(
        im,
        boxes,
        f"slotorder_{p}_overlay.png",
        colors=cols,
        labels=lab_,
        scale=0.8,
        crop=c["crop"],
    )
    out[p] = res
json.dump(out, open("slotorder_results.json", "w"))
