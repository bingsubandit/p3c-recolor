from px import *
import sys

s = sys.argv[1]
which = sys.argv[2]
MID = dict(evalP=20000, invP=8000, iters=22)
RES = dict(geom="stack", level=0.85, cap=1.0, order="singles")
C = {
    "base": {},
    "stack": dict(geom="stack"),
    "wl85": dict(level=0.85, cap=1.0),
    "tdnone": dict(tdmode="none"),
    "research": RES,
    "legacy": dict(rule="legacy", tdmode="none"),
    "legacy_research": dict(rule="legacy", tdmode="none", **RES),
    "stack_abs_singles": dict(geom="stack", order="singles"),
    "wl85_singles": dict(level=0.85, cap=1.0, order="singles"),
}
for w in which.split(","):
    for sd in (7, 11):
        e = evaluate(s=s, seed=sd, invseed=sd, **MID, **C[w])
        print(f"{s:8s} {w:18s} seed{sd} {stats(e)}", flush=True)
