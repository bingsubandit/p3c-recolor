from disc2 import *
from analyze import CUR, WEDGE, KL, MIXD22, REC_SOLO
from greedy import greedy_recipes, SOLO_SET
import json

SW = sel(
    [REC_SOLO[i] for i in (0, 1, 2, 4)],
    [f"slab{s}{t}" for s in "KW" for t in (0.2, 0.4, 0.8, 1.6)],
)
KREF = sel([REC_SOLO[3]], ["wall", "roofF", "roofT", "top"])
G = ["wall", "roofF", "roofT", "top", "sideK1", "sideW1"]
CSOLO = [REC_SOLO[i] for i in (0, 1, 2, 4)]
base = sel(CSOLO, G) + SW + KREF
ch, _ = greedy_recipes(G, base, 15)
json.dump(ch, open("phys_mix15.json", "w"))
R = [r for r in FT.MIXES if FT.rk(r) in ch]
print("PHYS greedy15", ch)
print(json.dumps(full(base + sel(R, G))))
HAND = [
    "0,3,4:0.40,0.10,0.50",
    "1,2,4:0.40,0.10,0.50",
    "0,2,4:0.25,0.25,0.50",
    "1,4:0.05,0.95",
    "3,4:0.10,0.90",
    "3,4:0.40,0.60",
    "0,3:0.95,0.05",
    "0,3:0.80,0.20",
    "1,3:0.95,0.05",
    "1,3:0.80,0.20",
    "2,3:0.95,0.05",
    "2,3:0.80,0.20",
    "0,1,2:0.25,0.25,0.50",
    "0,1,2:0.20,0.60,0.20",
    "0,1:0.25,0.75",
]


def parse(k):
    s, r = k.split(":")
    return (tuple(int(x) for x in s.split(",")), tuple(float(x) for x in r.split(",")))


RH = [parse(k) for k in HAND]
missing = [k for k in HAND if k not in [FT.rk(r) for r in FT.MIXES]]
print("missing from pool", missing)
RH = [r for r in RH if FT.rk(r) in [FT.rk(x) for x in FT.MIXES]]
print("PHYS hand15", len(RH), json.dumps(full(base + sel(RH, G))))
json.dump(HAND, open("phys_hand15.json", "w"))
