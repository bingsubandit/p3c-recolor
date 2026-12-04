from px import *
import sys

s = sys.argv[1]
which = sys.argv[2]
B = dict(invP=100000, iters=18, evalP=20000)
C = {
    "stack": dict(geom="stack"),
    "wl85": dict(level=0.85, cap=1.0),
    "singles": dict(order="singles"),
    "tdnone": dict(tdmode="none"),
    "stack_wl85": dict(geom="stack", level=0.85, cap=1.0),
    "legacy": dict(rule="legacy", tdmode="none"),
}
for w in which.split(","):
    for sd in (7,):
        e = evaluate(s=s, seed=sd, invseed=sd, **B, **C[w])
        print(f"{s:8s} bis100k+{w:12s} seed{sd} {stats(e)}", flush=True)
