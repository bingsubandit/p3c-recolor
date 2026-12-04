from disc2 import *
from analyze import CUR, WEDGE, KL, MIXD22, REC_SOLO
from greedy import greedy_recipes, SOLO_SET
import json

NUB = ["wall", "roofF", "roofT", "top"]
soloN = SOLO_SET(NUB)
mix24, _ = greedy_recipes(NUB + ["sideK1", "sideW1"], soloN)
R24 = [r for r in FT.MIXES if FT.rk(r) in mix24]
json.dump(mix24, open("mix24.json", "w"))
SOLOSIDE = sel(REC_SOLO, ["sideK1", "sideW1", "sideK2", "sideW2", "sideK3", "sideW3"])
BACK = sel(REC_SOLO, ["back0.4", "back0.8", "back1.6"])
D = {
    "CUR": CUR,
    "CUR+wedge": CUR + WEDGE,
    "N4": soloN + sel(R24, NUB),
    "N4+wedge": soloN + WEDGE + sel(R24, NUB),
    "N4+wedge+soloside": soloN + WEDGE + SOLOSIDE + sel(R24, NUB),
    "N4+wedge+mixside1": soloN + WEDGE + sel(R24, NUB + ["sideK1", "sideW1"]),
    "N4+wedge+mixside1+soloside": soloN
    + WEDGE
    + SOLOSIDE
    + sel(R24, NUB + ["sideK1", "sideW1"]),
    "N4+wedge+mixslab": soloN + WEDGE + sel(R24, NUB + ["slabK0.4", "slabW0.4"]),
    "N4+wedge+wall08": soloN + WEDGE + sel(R24, NUB + ["wall08"]),
    "N4+wedge+top08": soloN + WEDGE + sel(R24, NUB + ["top08"]),
    "N4+wedge+mixside1+wall08": soloN
    + WEDGE
    + sel(R24, NUB + ["sideK1", "sideW1", "wall08"]),
    "N4+wedge+mixside1+back": soloN
    + WEDGE
    + BACK
    + sel(R24, NUB + ["sideK1", "sideW1"]),
    "N4+wedge+mixside1+loops1": soloN
    + WEDGE
    + sel(R24, NUB + ["sideK1", "sideW1", "loops1"]),
    "N4+wedge+mixside1+soloside+wall08": soloN
    + WEDGE
    + SOLOSIDE
    + sel(R24, NUB + ["sideK1", "sideW1", "wall08"]),
}
for n, ix in D.items():
    print(f"{n:40s}", len(ix), json.dumps(full(ix)), flush=True)
