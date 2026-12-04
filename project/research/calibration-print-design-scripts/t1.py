import sys, json, numpy as np
from cpk import run

sys.path.append("../joint")
import kern as JK

J = json.load(open("/home/claude/fs-app/app/src/assets/model_cone.json"))
mu = np.array(J["mut"])
al = np.array(J["albedo"])
g = np.zeros(5)
f = np.array([4])
z = np.array([0.2])
for ch in range(3):
    m = mu[:, ch].copy()
    a = al[:, ch].copy()
    print(
        ch,
        "mine",
        run(90.0, 0.2, 1.2, f, z, -1, 0.0, 0.896, m, a, g, 0.6, 0.0, 0, 40000, 3),
        "jwall",
        JK.wall(f, z, 0.2, 1.2, -1, m, a, g, 0.896, 40000, 3, 0.6),
        "jwallr",
        JK.wallr(f, z, 0.2, 1.2, m, a, g, 0.896, 40000, 3, 0.6),
    )
