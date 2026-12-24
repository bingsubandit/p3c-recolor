from px import *
import sys

s = sys.argv[1]
which = sys.argv[2]
RES = dict(geom="stack", level=0.85, cap=1.0, order="singles")
C = {
    "res_table": dict(RES, invmode="table", invP=10, iters=1),
    "res_bis100k": dict(RES, invP=100000, iters=18),
    "bench_table": dict(invmode="table", invP=10, iters=1),
    "bench_bis100k": dict(invP=100000, iters=18),
}
for w in which.split(","):
    for sd in (7, 11):
        e = evaluate(s=s, seed=sd, invseed=sd, evalP=20000, **C[w])
        print(f"{s:8s} {w:14s} seed{sd} {stats(e)}", flush=True)
