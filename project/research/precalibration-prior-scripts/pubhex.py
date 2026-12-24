import sys

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/research/prior",
)
from lib import *
from data import *
import glob, re

OPT = {}
for f in glob.glob(
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/dl_opt/opt/data/materials/*/*.yaml"
):
    s = open(f).read()
    c = re.search(r"color_rgba:\s*'?(#[0-9a-fA-F]{6})", s)
    n = re.search(r"\nname:\s*(.+)", s)
    t = re.search(r"\ntype:\s*(\S+)", s)
    if c and n:
        OPT[
            (f.split("/")[-2], n.group(1).strip().strip("'\""), t.group(1) if t else "")
        ] = c.group(1).lower()


def pub(name):
    if name.startswith("Fiberlogy"):
        for (b, n, t), h in OPT.items():
            if (
                b == "fiberlogy"
                and "easy pla" in n.lower()
                and n.lower().endswith(name.split()[-1].lower())
            ):
                return h
        return None
    for (b, n, t), h in OPT.items():
        if (
            b == "prusament"
            and t == "PLA"
            and n.lower().replace("pla ", "").replace("blend ", "").strip()
            == name.lower().replace("blend ", "").strip()
        ):
            return h
    return None


rows = []
for F in (PF_FIL, PH_FIL):
    for f in F.values():
        p = pub(f["name"])
        if p:
            rows.append(
                (f["name"], f["hex"], p, de00(lab(hexlin(f["hex"])), lab(hexlin(p))))
            )
for r in rows:
    print("%-26s meas %s pub %s dE %.1f" % r)
print(
    "n", len(rows), "median dE meas vs published %.1f" % np.median([r[3] for r in rows])
)
json.dump({r[1]: r[2] for r in rows}, open("pubhex.json", "w"))
