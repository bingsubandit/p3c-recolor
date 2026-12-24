import sys
from designs import *
import sim3

SET = sys.argv[1]
which = sys.argv[2].split(",")
truths = [int(x) for x in sys.argv[3].split(",")]
D = {}
for w in which:
    if w in VARS:
        D[w] = main(SET, VARS[w])
    elif w in ADDONS:
        D[w] = addon(SET, w)
    elif w in Q3:
        D[w] = Q3[w](SET)
with open(f"sim3_{SET}.jsonl", "a") as out:
    sim3.run_designs(SET, D, truths, out)
