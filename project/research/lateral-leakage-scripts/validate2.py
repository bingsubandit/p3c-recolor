import json, sys, copy, numpy as np
import os
from pathlib import Path

REPO_ROOT = Path(os.environ.get("REPO_ROOT") or Path(__file__).resolve().parents[3])
sys.path.insert(0, str(REPO_ROOT / "tools"))
import kernel_ref as K

d = json.load(open(REPO_ROOT / "app/tests/fixtures/kernel_v2_ref.json"))["cases"]
cs = {c["name"]: c for c in d}
for name in ("skin_over_K", "skin_over_W", "top_cavity_1mm", "wall90_cavity"):
    c = copy.deepcopy(cs[name])
    c["materials"]["g"] = [0, 0, 0, 0]
    vals = [K.call(c, 100000, s) for s in range(4)]
    print(name, vals)
