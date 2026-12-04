from px import *
import sys

s = sys.argv[1]
for P in [int(x) for x in sys.argv[2].split(",")]:
    for sd in (7, 11):
        e = evaluate(s=s, seed=sd, invseed=sd, evalP=P, invP=P, iters=14)
        print(f"{s:8s} CRN inv=eval={P} seed{sd} {stats(e)}", flush=True)
