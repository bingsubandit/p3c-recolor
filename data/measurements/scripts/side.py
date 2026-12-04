import sys

sys.path.insert(
    0, "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/w"
)
from mlib import *
import json

p = "6379c02e"
im = load(p)
A = np.asarray(im)
names = ["Y+K 2%", "Y+K 5%", "Y+K 10%", "Y+K 20%"]
dome = [(867, 293), (833, 571), (783, 843), (736, 1143)]
plate = [(807, 293), (763, 571), (720, 843), (671, 1143)]
db = [(x - 14, y - 40, x + 14, y + 40) for x, y in dome]
pb = [(x - 5, y - 30, x + 5, y + 30) for x, y in plate]
overlay(
    im,
    db + pb,
    "side_6379c02e_overlay.png",
    colors=["red"] * 4 + ["cyan"] * 4,
    labels=names + [""] * 4,
    scale=0.7,
)
res = {}
for n, b, q in zip(names, db, pb):
    raw = sample(A, b, "p")
    pr = sample(A, q, "p")
    v = lin3(raw)
    pl = lin3(pr)
    l = lab_lin(v / pl * 0.85)
    l0 = lab_lin(v)
    res[n] = dict(
        raw=list(map(float, raw)),
        plate_raw=list(map(float, pr)),
        lab_raw=list(map(float, l0)),
        lab_plate_norm=list(map(float, l)),
    )
    print(
        n,
        [round(float(t)) for t in raw],
        [round(float(t)) for t in pr],
        "raw-Lab",
        [round(t, 1) for t in l0],
        "plate-norm Lab",
        [round(t, 1) for t in l],
    )
json.dump(res, open("side_results.json", "w"))
