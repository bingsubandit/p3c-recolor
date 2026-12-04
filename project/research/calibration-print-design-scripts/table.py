from disc2 import *
from analyze import CUR, WEDGE, REC_SOLO
import json

SW = WEDGE
KREF = sel([REC_SOLO[3]], ["wall", "roofF", "roofT", "top"])
G = ["wall", "roofF", "roofT", "top", "sideK1", "sideW1"]
CSOLO = [REC_SOLO[i] for i in (0, 1, 2, 4)]


def parse(k):
    s, r = k.split(":")
    return (tuple(int(x) for x in s.split(",")), tuple(float(x) for x in r.split(",")))


RH = [parse(k) for k in json.load(open("phys_hand15.json"))]
PH = sel(CSOLO, G) + SW + KREF + sel(RH, G)
D = {
    "(a) current banded plate (22 walls + cones)": CUR,
    "(b) current + top-down wedge": CUR + SW,
    "(c) current geometry, new 15 recipes": sel(REC_SOLO[:3], ["wall", "roofF"])
    + sel(RH, ["wall", "roofF"])
    + KREF,
    "(d) RECOMMENDED: 20 probe units + wedge strip": PH,
    "(d) + 0.08 mm layer band": PH + sel(RH, ["wall08"]),
    "(d) + mix slab over K/W": PH + sel(RH, ["slabK0.4", "slabW0.4"]),
    "(d) + backlit windows (3rd photo)": PH
    + sel(CSOLO, ["back0.4", "back0.8", "back1.6"]),
    "(d) + solo 2/3-loop skins": PH
    + sel(CSOLO, ["sideK2", "sideW2", "sideK3", "sideW3"]),
    "(d) without skins (sideK1/W1)": [
        i for i in PH if FT.FEATS[i]["geom"] not in ("sideK1", "sideW1")
    ],
    "(d) without wedge strip": [i for i in PH if i not in SW],
}
rows = []
for n, ix in D.items():
    S = post(ix)
    r = dict(design=n, nobs=len(ix))
    for k in ["wall", "wallK", "roof", "top", "wall12", "thin"]:
        r[k] = round(predrms(S, [k]), 2)
    r["all"] = round(predrms(S), 2)
    r.update(full(ix))
    sd = np.sqrt(np.diag(S))
    r["sd_lmu_med"] = round(float(np.median(sd[:15])), 3)
    for p in ["g_Y", "g_K", "hC", "hW", "dK", "dC", "Ri", "Rb"]:
        r["sd_" + p] = round(float(sd[IX[p]]), 4)
    # correlation dK-hC
    r["corr_dK_hC"] = round(
        float(
            S[IX["dK"], IX["hC"]]
            / np.sqrt(S[IX["dK"], IX["dK"]] * S[IX["hC"], IX["hC"]])
        ),
        2,
    )
    r["corr_gY_lmuYb"] = round(
        float(
            S[IX["g_Y"], IX["lmu_Yb"]]
            / np.sqrt(S[IX["g_Y"], IX["g_Y"]] * S[IX["lmu_Yb"], IX["lmu_Yb"]])
        ),
        2,
    )
    rows.append(r)
    print(json.dumps(r))
json.dump(rows, open("table.json", "w"), indent=1)
