from px import *
import itertools

HI = dict(evalP=50000, invP=20000, iters=22)
RES = dict(geom="stack", level=0.85, cap=1.0, order="singles")
cfgs = [("bench@2k", {})]
for name, extra in [
    ("converged bench", {}),
    ("+order singles", dict(order="singles")),
    ("+stack geom", dict(geom="stack")),
    ("+wl85 norm", dict(level=0.85, cap=1.0)),
    ("+td none", dict(tdmode="none")),
    ("research geom (stack+wl85+singles)", RES),
    ("legacy rule, no TD (old bench)", dict(rule="legacy", tdmode="none")),
    ("legacy rule, research geom", dict(rule="legacy", tdmode="none", **RES)),
]:
    for sd in (7, 11):
        cfgs.append((f"{name} seed{sd}", dict(HI, seed=sd, invseed=sd, **extra)))
import sys

s = sys.argv[1] if len(sys.argv) > 1 else "holdout"
for n, c in cfgs:
    e = evaluate(s=s, **c)
    print(f"{s:8s} {n:45s} {stats(e)}", flush=True)
