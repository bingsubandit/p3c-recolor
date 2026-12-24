from disc2 import *
from analyze import CUR, WEDGE, KL, MIXD22, REC_SOLO
from greedy import greedy_recipes, SOLO_SET
import json

SW = sel(
    [REC_SOLO[i] for i in (0, 1, 2, 4)],
    [f"slab{s}{t}" for s in "KW" for t in (0.2, 0.4, 0.8, 1.6)],
)
KREF = sel([REC_SOLO[3]], ["wall", "roofF", "roofT", "top"])
G = ["wall", "roofF", "roofT", "sideK1", "sideW1", "slabW0.4"]
CSOLO = [REC_SOLO[i] for i in (0, 1, 2, 4)]
for extra, lab_ in [
    ([], "FINAL"),
    (["slabK0.4"], "FINAL+slabK"),
    (["top"], "FINAL+top"),
    (["wall08"], "FINAL+08"),
    (["loops1"], "FINAL+loops1"),
]:
    for n in (10, 12, 14, 16, 20):
        geo = G + extra
        base = sel(CSOLO, [g for g in geo if g != "wall08"]) + SW + KREF
        ch, _ = greedy_recipes(geo, base, n)
        R = [r for r in FT.MIXES if FT.rk(r) in ch]
        ix = base + sel(R, geo)
        print(f"{lab_:14s} n={n}", len(ix), json.dumps(full(ix)), flush=True)
        if lab_ == "FINAL":
            json.dump(ch, open(f"final_mix{n}.json", "w"))
