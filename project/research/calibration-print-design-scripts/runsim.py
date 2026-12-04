import sys, json, numpy as np, time
from multiprocessing import Pool
import sim
from fisher import Jac
from mdl import *
import feats as FT

sim.JB = Jac("jac_v1.pkl")


def F(rec, geoms):
    out = []
    for g in geoms:
        k = (FT.rk(rec), g)
        for f in FT.FEATS:
            if (FT.rk(f["rec"]), f["geom"]) == k:
                out.append(f)
    return out


SOLO = FT.SOLO
CMYW = [SOLO[i] for i in (0, 1, 2, 4)]
WEDGE = [
    f
    for r in CMYW
    for f in F(r, [f"slab{s}{t}" for s in "KW" for t in (0.2, 0.4, 0.8, 1.6)])
]
CUR = [
    f for r in [SOLO[0], SOLO[1], SOLO[2]] + FT.MIX_D22 for f in F(r, ["wall", "roofF"])
]
G = ["wall", "roofF", "roofT", "sideK1", "sideW1", "slabW0.4"]
m16 = json.load(open("final_mix16.json"))
R16 = [r for r in FT.MIXES if FT.rk(r) in m16]
FINAL = (
    [f for r in CMYW + R16 for f in F(r, G)]
    + WEDGE
    + F(SOLO[3], ["wall", "roofF", "roofT", "top"])
)
CURGEO_NEWREC = [
    f for r in [SOLO[0], SOLO[1], SOLO[2]] + R16 for f in F(r, ["wall", "roofF"])
]


def parse(k):
    s, rr = k.split(":")
    return (tuple(int(x) for x in s.split(",")), tuple(float(x) for x in rr.split(",")))


RH = [parse(k) for k in json.load(open("phys_hand15.json"))]
GP = ["wall", "roofF", "roofT", "top", "sideK1", "sideW1"]
PHYS = (
    [f for r in CMYW + RH for f in F(r, GP)]
    + WEDGE
    + F(SOLO[3], ["wall", "roofF", "roofT", "top"])
)
DES = {
    "PHYS": PHYS,
    "CUR": CUR,
    "CUR+wedge": CUR + WEDGE,
    "FINAL16": FINAL,
    "CURgeo+FINALrec": CURGEO_NEWREC,
}
ALL = list(range(NP))
RESTR = list(range(30)) + [IX["Ri"], IX["Rb"]] + NUIS
if __name__ == "__main__":
    FS = {
        k: {
            "full": ALL,
            "restricted": RESTR,
            "full_gknown": ALL,
            "restricted_gknown": RESTR,
        }[k]
        for k in sys.argv[3].split(",")
    }
    names = sys.argv[1].split(",")
    truths = [int(x) for x in sys.argv[2].split(",")]
    sim.POOL = Pool(4)
    for t in truths:
        for nm in names:
            t0 = time.time()
            r = sim.evaluate(nm, DES[nm], t, FS, noise=1.0)
            r["design"] = nm
            r["truth"] = t
            r["nfeat"] = len(DES[nm])
            r["secs"] = time.time() - t0
            open("sim.jsonl", "a").write(json.dumps(r) + "\n")
            print(
                nm,
                t,
                {
                    k: (round(v["med"], 2), round(v["p90"], 2))
                    for k, v in r.items()
                    if isinstance(v, dict) and "med" in v
                },
                round(r["secs"]),
                flush=True,
            )
