import json, sys, time, numpy as np
import os
from pathlib import Path

REPO_ROOT = Path(os.environ.get("REPO_ROOT") or Path(__file__).resolve().parents[3])
sys.path.insert(0, str(Path(__file__).resolve().parent))
from mc3d import Geo, run

d = json.load(open(REPO_ROOT / "app/tests/fixtures/kernel_v2_ref.json"))["cases"]
cs = {c["name"]: c for c in d}
for name, core in (("skin_over_K", 1), ("skin_over_W", 0)):
    c = cs[name]
    m = c["materials"]
    mu = np.array([0, 0] + m["mut"])
    alb = np.array([0, 0] + m["alb"])
    g = Geo((0, -1, 0), (1, 11, 1), (True, False, True))
    g.box(0, 1, 0, 0.42, 0, 1, 2 + 3)
    g.box(0, 1, 0.42, 10.42, 0, 1, 2 + core)
    E, n, mat, per = g.build()
    rect = np.array([[1, 1, 0, 0, 0, 1, 2, 0, 1.0]])
    t = time.time()
    esc, cnt, lost = run(E, n, mat, per, mu, alb, c["ri"], 0.0, rect, 1, 400000, 1)
    print(
        name,
        "mine",
        esc.sum() / cnt.sum(),
        "kernel",
        c["ref"]["value"],
        "+-",
        c["ref"]["se"],
        "g",
        m["g"],
        "lost",
        lost,
        "%.1fs" % (time.time() - t),
    )
