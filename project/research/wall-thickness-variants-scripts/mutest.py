import time, numpy as np, wm
from wm import *

specs = [
    ((C, K), (0.8, 0.2), 0.2, "face", 90, 15, 1.26, ("cav", 5.48, 1.26)),
    ((C, M, Y), (0.25, 0.25, 0.5), 0.2, "face", 90, 15, 0.42, ("core", W, 7.58)),
    ((M, W), (0.4, 0.6), 0.2, "face", 45, 30, 1.2, ("cav", 4.0, 1.26)),
    ((C, K, W), (0.4, 0.1, 0.5), 0.2, "top", 0, 0, 1.0, ("cavL", 6.0, 1.0, 0.45)),
    ((Y, K), (0.8, 0.2), 0.2, "face", 90, 15, 0.42, ("core", K, 7.58)),
]
for s in ("S", "TT"):
    th = base(s)
    for mm in (60.0, 20.0):
        wm.MUMAX = mm
        t = time.time()
        v = np.array(
            [
                [
                    np.mean([raw(th, sp, c, 20000, 1000 + k) for k in range(4)])
                    for c in range(3)
                ]
                for sp in specs
            ]
        )
        print(s, mm, round(time.time() - t, 1))
        print(np.round(v, 4))
