from disc2 import *
from analyze import CUR, WEDGE, KL, MIXD22, REC_SOLO
from greedy import greedy_recipes, SOLO_SET
import json

NUB = ["wall", "roofF", "roofT", "top"]
SOLOSIDE = sel(REC_SOLO, ["sideK1", "sideW1", "sideK2", "sideW2", "sideK3", "sideW3"])
R22 = MIXD22
print("CUR geometry, greedy recipes vs D22:")
for nm, geo in [
    ("wall+roofF", ["wall", "roofF"]),
    ("N4", NUB),
    ("N4+side1", NUB + ["sideK1", "sideW1"]),
    ("N4+side1+08", NUB + ["sideK1", "sideW1", "wall08"]),
    ("wall+roofF+side1+08", ["wall", "roofF", "sideK1", "sideW1", "wall08"]),
    ("N4+slabtop+08", NUB + ["slabK0.4", "slabW0.4", "wall08"]),
    (
        "wall+roofT+slab+side1+08",
        ["wall", "roofT", "slabK0.4", "slabW0.4", "sideK1", "sideW1", "wall08"],
    ),
]:
    for n in (12, 16, 20, 24):
        base = SOLO_SET([g for g in geo if g != "wall08"]) + WEDGE + SOLOSIDE
        ch, _ = greedy_recipes(geo, base, n)
        R = [r for r in FT.MIXES if FT.rk(r) in ch]
        ix = base + sel(R, geo)
        print(f"{nm:28s} n={n}", json.dumps(full(ix)), flush=True)
    if nm == "wall+roofF":
        print("D22 recipes wall+roofF", json.dumps(full(CUR)))
