import sys, time, numpy as np

sys.path.insert(0, ".")
from mc3d import run
from plate import *

g, X = row(1.1)
E, n, mat, per = g.build()
print("cells", mat.shape)
mu, al = mats("normal", {"C": 1})
rect = np.array(
    [
        [1, 1, 0, 0, 0, X["per"], 2, 2, 4],
        [1, 1, 0, 0, 0, X["per"], 2, 6, 8],
        [2, -1, 13, 0, 0, X["per"], 1, 4.8, 7.2],
    ]
)
for c in range(3):
    t = time.time()
    esc, cnt, lost = run(
        E, n, mat, per, mu[c], al[c], 0.6, 0.9, rect, int(X["per"] / 0.05), 100000, 1
    )
    print(c, "%.1fs" % (time.time() - t), (esc.sum(1) / cnt.sum(1)).round(4), lost)
