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
cfgs = {
    "c872e4bc": dict(
        xs=[151, 295, 441, 583, 724, 867, 1008, 1149, 1285, 1424, 1562, 1698, 1832],
        y=878,
        py=(931, 944),
        gy=(-6, 22),
        crop=(0, 740, 2016, 1040),
    ),
    "ef9bcd10": dict(
        xs=[212, 356, 497, 640, 784, 928, 1070, 1210, 1348, 1490, 1630, 1768, 1908],
        y=830,
        py=(884, 896),
        gy=(-6, 22),
        crop=(0, 700, 2016, 980),
    ),
}
out = {}
for p, c in cfgs.items():
    nubs = [(x - 24, c["y"] - 22, x + 24, c["y"] + 6) for x in c["xs"]]
    plates = [
        (
            (c["xs"][i] + c["xs"][i + 1]) / 2 - 9,
            c["y"] + c["gy"][0],
            (c["xs"][i] + c["xs"][i + 1]) / 2 + 9,
            c["y"] + c["gy"][1],
        )
        for i in range(12)
    ]
    r = strip(
        p,
        nubs,
        plates,
        [10, 12],
        ov=f"lamp_{p}_overlay.png",
        ovcrop=c["crop"],
        labels=names,
        ovscale=0.9,
    )
    out[p] = r
    print(p, [round(x, 2) for x in r["illum"]])
    for n, l, rw in zip(names, r["lab"], r["raw"]):
        print(
            f"  {n:8s} raw {[round(x) for x in rw]} L{l[0]:5.1f} a{l[1]:6.1f} b{l[2]:6.1f}"
        )
json.dump(out, open("lamp_results.json", "w"))
