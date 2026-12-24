import sys, os, json

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from colorlib import de00
from tk2_wgeom import TILES

D = json.load(open(sys.argv[1] + "/tk2_wedge_results.json"))["sharp"]
P = ["d7e798f4", "ce9baf49", "7a0200aa"]
nm = {p: D[p]["img"] for p in P}


def lab(p, t, s, stat="p"):
    return D[p]["tiles"][f"{t}|{s}"][stat]["lab"]


def lin(p, t, s, stat="p"):
    return np.array(D[p]["tiles"][f"{t}|{s}"][stat]["lin"])


agg = {"dE": {}, "ratio": {}}
for t in TILES:
    for s in "YMC":
        v = {p: de00(lab(p, t, s), lab(p, t, "W")) for p in P}
        vm = {p: de00(lab(p, t, s, "med"), lab(p, t, "W", "med")) for p in P}
        a2 = [v["d7e798f4"], v["ce9baf49"]]
        a3 = list(v.values())
        agg["dE"][f"{t}|{s}"] = dict(
            per_photo={nm[p]: round(v[p], 1) for p in P},
            per_photo_median_stat={nm[p]: round(vm[p], 1) for p in P},
            mean2=round(np.mean(a2), 1),
            spread2=round(abs(a2[0] - a2[1]), 1),
            mean3=round(np.mean(a3), 1),
            range3=round(max(a3) - min(a3), 1),
        )
        if t != "bare":
            r = {p: (lin(p, t, s) / lin(p, "bare", s)) for p in P}
            agg["ratio"][f"{t}|{s}"] = {
                nm[p]: r4
                for p, r4 in ((p, [round(float(x), 3) for x in r[p]]) for p in P)
            }
    for s in "W":
        if t != "bare":
            agg["ratio"][f"{t}|W"] = {
                nm[p]: [
                    round(float(x), 3) for x in lin(p, t, "W") / lin(p, "bare", "W")
                ]
                for p in P
            }
json.dump(agg, open(sys.argv[1] + "/tk2_wedge_agg.json", "w"), indent=1)
if len(sys.argv) > 2:
    print("dE strip vs W: tile  strip  mean2±spread | 2796 2797 2798")
    for t in TILES[:-1]:
        print(
            t,
            " ".join(
                f"{s}:{agg['dE'][f'{t}|{s}']['mean2']}±{agg['dE'][f'{t}|{s}']['spread2']}({'/'.join(str(agg['dE'][f'{t}|{s}']['per_photo'][nm[p]]) for p in P)})"
                for s in "YMC"
            ),
        )
    print(
        "bare (reference) dE", {s: agg["dE"][f"bare|{s}"]["per_photo"] for s in "YMC"}
    )
    print("Lab of 4.8 and 3.2 and 2.4 tiles per strip, per photo")
    for t in ["4.8", "3.2", "2.4", "1.6", "bare"]:
        for s in "YMCW":
            print(t, s, {nm[p]: lab(p, t, s) for p in P})
    print("ratios 3.2")
    for t in ["3.2", "1.2", "0.4"]:
        for s in "YMCW":
            print(t, s, agg["ratio"][f"{t}|{s}"])
