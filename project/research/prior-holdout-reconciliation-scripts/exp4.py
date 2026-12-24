from px import *
import sys

s = sys.argv[1]
P, I = int(sys.argv[2]), int(sys.argv[3])
for sd in (3, 5, 7, 11):
    e = evaluate(s=s, evalP=P, invP=I, iters=14, seed=sd, invseed=sd)
    print(f"{s} P{P}/{I} seed{sd} {stats(e)}", flush=True)
