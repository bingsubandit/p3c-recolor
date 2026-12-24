import sys

sys.path.insert(
    0, "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/w"
)
from mlib import *
import json

SO = json.load(open("slotorder_results.json"))
for p, rows in SO.items():
    ks = list(rows)
    if len(ks) >= 2:
        for a, b in (
            ((ks[0], ks[1]),) if p != "2b87bc91" else ((ks[0], ks[2]), (ks[1], ks[3]))
        ):
            print(
                p,
                a,
                "vs",
                b,
                [round(de00(rows[a][n]["lab"], rows[b][n]["lab"]), 1) for n in rows[a]],
            )
L = json.load(open("lamp_results.json"))
for p, d in L.items():
    l = d["lab"]
    print(
        p,
        "YK 2-5 %.1f 5-10 %.1f 10-20 %.1f | WM 2-5 %.1f 5-10 %.1f 10-20 %.1f"
        % tuple(
            de00(l[i], l[j])
            for i, j in ((0, 1), (1, 2), (2, 3), (4, 5), (5, 6), (6, 7))
        ),
    )
T = json.load(open("topdown_results.json"))
for p in T:
    for rn in T[p]:
        d = T[p][rn]
        print(
            p,
            rn,
            "YK2-5-10-20 L",
            [
                round(d[n]["lab"][0], 1)
                for n in ("Y+K 2%", "Y+K 5%", "Y+K 10%", "Y+K 20%")
                if n in d
            ],
        )
