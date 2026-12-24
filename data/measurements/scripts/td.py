import sys

sys.path.insert(
    0, "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/w"
)
from strip import *

names = [
    "Y+K 2%",
    "Y+K 5%",
    "Y+K 10%",
    "Y+K 20%",
    "W+M 2%",
    "W+M 5%",
    "W+M 10%",
    "W+M 20%",
    "Y",
    "K",
    "W",
    "M",
    "W",
]
cfg = {
    "fd522a55": dict(
        rows={
            "top": (
                [
                    131,
                    280,
                    431,
                    580,
                    728,
                    872,
                    1017,
                    1158,
                    1298,
                    1439,
                    1576,
                    1711,
                    1847,
                ],
                676,
            ),
            "bottom": (
                [98, 250, 406, 569, 728, 878, 1031, 1180, 1328, 1478, 1624, 1769, 1917],
                797,
            ),
        },
        crop=(0, 560, 2016, 900),
    ),
    "e97deed5": dict(
        rows={
            "top": (
                [
                    None,
                    172,
                    331,
                    489,
                    650,
                    808,
                    970,
                    1128,
                    1289,
                    1444,
                    1606,
                    1767,
                    1933,
                ],
                737,
            ),
            "bottom": (
                [
                    None,
                    156,
                    320,
                    483,
                    644,
                    808,
                    967,
                    1131,
                    1292,
                    1456,
                    1611,
                    1783,
                    1950,
                ],
                902,
            ),
        },
        crop=(0, 560, 2016, 1060),
    ),
}
out = {}
for p, c in cfg.items():
    for rn, (xs, y) in c["rows"].items():
        pass
    allnubs = []
    allplates = []
    lab = []
    res = {}
    # process each row separately for illum; overlay of both
    im = load(p)
    A = np.asarray(im)
    boxes_all = []
    cols = []
    labs = []
    for rn, (xs, y) in c["rows"].items():
        idx = [i for i, x in enumerate(xs) if x is not None]
        nubs = [(xs[i] - 22, y - 14, xs[i] + 22, y + 14) for i in idx]
        plates = [
            (
                (xs[idx[k]] + xs[idx[k + 1]]) / 2 - 8,
                y - 8,
                (xs[idx[k]] + xs[idx[k + 1]]) / 2 + 8,
                y + 20,
            )
            for k in range(len(idx) - 1)
            if idx[k + 1] == idx[k] + 1
        ]
        raw = [sample(A, b, "p") for b in nubs]
        pr = [sample(A, b, "p") for b in plates]
        v = np.array([lin3(r) for r in raw])
        pl = np.array([lin3(r) for r in pr]).mean(1)
        pxs = np.array([(b[0] + b[2]) / 2 for b in plates])
        xx = np.array([(b[0] + b[2]) / 2 for b in nubs])
        ill = np.polyval(np.polyfit(pxs, pl, 2), xx)
        vn = v / ill[:, None]
        wi = [idx.index(i) for i in (10, 12)]
        ref = np.mean([vn[i] for i in wi], 0)
        vn = vn / ref * 0.85
        L = [lab_lin(c_) for c_ in vn]
        res[rn] = {
            names[i]: dict(raw=[float(t) for t in raw[k]], lab=[float(t) for t in L[k]])
            for k, i in enumerate(idx)
        }
        res[rn]["_illum"] = [float(t / ill.max()) for t in ill]
        boxes_all += nubs + plates
        cols += ["red"] * len(nubs) + ["cyan"] * len(plates)
        labs += [names[i] for i in idx] + [""] * len(plates)
        print(p, rn, "illum", [round(float(t), 2) for t in res[rn]["_illum"]])
        for k, i in enumerate(idx):
            print(
                f"  {names[i]:8s} raw {[round(float(t)) for t in raw[k]]} L{L[k][0]:5.1f} a{L[k][1]:6.1f} b{L[k][2]:6.1f}"
            )
    overlay(
        im,
        boxes_all,
        f"topdown_{p}_overlay.png",
        colors=cols,
        labels=labs,
        scale=0.9,
        crop=c["crop"],
    )
    out[p] = res
json.dump(out, open("topdown_results.json", "w"))
