from disc2 import *
from analyze import CUR, WEDGE, KL, MIXD22, REC_SOLO
from greedy import greedy_recipes, SOLO_SET
import json

SW = sel(
    [REC_SOLO[i] for i in (0, 1, 2, 4)],
    [f"slab{s}{t}" for s in "KW" for t in (0.2, 0.4, 0.8, 1.6)],
)
variants = {
    "A wall,08,sideKW1,roofF,roofT,slab0.4": [
        "wall",
        "wall08",
        "sideK1",
        "sideW1",
        "roofF",
        "roofT",
        "slabK0.4",
        "slabW0.4",
    ],
    "B A+top": [
        "wall",
        "wall08",
        "sideK1",
        "sideW1",
        "roofF",
        "roofT",
        "slabK0.4",
        "slabW0.4",
        "top",
    ],
    "C A-roofT": [
        "wall",
        "wall08",
        "sideK1",
        "sideW1",
        "roofF",
        "slabK0.4",
        "slabW0.4",
    ],
    "D A with slab0.8": [
        "wall",
        "wall08",
        "sideK1",
        "sideW1",
        "roofF",
        "roofT",
        "slabK0.8",
        "slabW0.8",
    ],
    "E A-08": ["wall", "sideK1", "sideW1", "roofF", "roofT", "slabK0.4", "slabW0.4"],
    "F A+loops1": [
        "wall",
        "wall08",
        "sideK1",
        "sideW1",
        "roofF",
        "roofT",
        "slabK0.4",
        "slabW0.4",
        "loops1",
    ],
    "G A+sideKW2": [
        "wall",
        "wall08",
        "sideK1",
        "sideW1",
        "sideK2",
        "sideW2",
        "roofF",
        "roofT",
        "slabK0.4",
        "slabW0.4",
    ],
}
for nm, geo in variants.items():
    for n in (16, 19):
        sg = [g for g in geo if g != "wall08"]
        base = (
            SOLO_SET(sg) + SW + sel(REC_SOLO, ["sideK2", "sideW2", "sideK3", "sideW3"])
        )
        ch, _ = greedy_recipes(geo, base, n)
        R = [r for r in FT.MIXES if FT.rk(r) in ch]
        print(f"{nm:40s} n={n}", json.dumps(full(base + sel(R, geo))), flush=True)
        if nm.startswith("A") and n == 16:
            json.dump(ch, open("mixA16.json", "w"))
        if nm.startswith("A") and n == 19:
            json.dump(ch, open("mixA19.json", "w"))
