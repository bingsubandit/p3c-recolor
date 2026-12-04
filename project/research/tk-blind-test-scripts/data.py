import re, numpy as np
from lib import R, lab


# wall Lab per nub: mean of the side and 45 deg photo (W-nub normalised, 10-50 pct) -> as ledger 'mean Lab'
def nub_walls():
    d = {}
    for r in R:
        if r["print"] == "P3C translucent black test v2" and r.get("region") == "wall":
            d.setdefault(r["swatch"], []).append(
                (
                    r["recipe"],
                    np.array(r["measured"]["lab"]),
                    np.array(r["measured"]["lin"]),
                    r["photo"][:8],
                )
            )
    return d


def parse(rec):
    S = {"C": 0, "M": 1, "Y": 2, "K": 3, "W": 4}
    toks = re.findall(r"([CMYKW]) (\d+)%", rec)
    return [S[k] for k, _ in toks], [int(v) / 100 for _, v in toks]


MIXES = []
for sw, v in nub_walls().items():
    rec = v[0][0]
    if "K" not in rec or "translucent" in rec:
        continue
    c, r = parse(rec)
    if len(c) < 2:
        continue
    MIXES.append(
        dict(
            name=sw.replace("Row A ", "").replace("Row B ", ""),
            comps=c,
            ratios=r,
            lab=np.mean([x[1] for x in v], 0),
            labs=[x[1] for x in v],
            lin=np.mean([x[2] for x in v], 0),
        )
    )


def group(n):
    if n.startswith("K"):
        return "K+W"
    if n.startswith("Navy") or n.startswith("Forest"):
        return "Navy/Forest"
    return n[0] + "+K"
