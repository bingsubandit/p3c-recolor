"""GitHub Actions entry point. Env: JOB=jac|sim, SET=S|TK|TT, TRUTHS=1,2, DESIGNS=V0,SK084 (codes), WT_LIGHT=1 (TT)."""

import os, sys, shutil, subprocess

OUT = os.environ.get("SIM_OUT", ".")
JOB = os.environ["JOB"]
SET = os.environ["SET"]
if JOB == "jac":
    subprocess.check_call([sys.executable, "jac2.py", SET])
    shutil.copy(f"jac_{SET}.pkl", OUT)
    sys.exit(0)
from designs import *
import sim3

CODES = {
    "V0": "V0 current",
    "SK084": "+2-loop skins K/W",
    "REP042": "control: repeat 0.42 skins",
    "C1": "+1-loop wall/cavity",
    "BOTH": "+both (2-loop skins, 1-loop wall)",
    "SK252SOL": "+2.5 mm skins +solid",
    "SK126": "+3-loop skins",
    "SOL": "+solid section",
    "ADDD": "D full add-on",
    "ADDE": "E add-on, no mixes series",
    "ADDC": "C clear mixes (V0 geometry)",
}
D = {}
for c in os.environ["DESIGNS"].split(","):
    w = CODES[c]
    D[w] = main(SET, VARS[w]) if w in VARS else addon(SET, w)
truths = [int(x) for x in os.environ["TRUTHS"].split(",")]
with open(os.path.join(OUT, f"sim3_{SET}.jsonl"), "a") as out:
    sim3.run_designs(SET, D, truths, out)
