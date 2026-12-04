import sys, time

sys.path.insert(0, ".")
from lib import *

mut = np.array(BASE["mut"])
alb = np.array(BASE["albedo"])
t = time.time()
p = predict(
    [([0, 4], [0.25, 0.75]), ([0, 1, 2], [0.15, 0.35, 0.5])],
    mut,
    alb,
    20000,
    dark=[3],
    white=[4],
)
print(p, time.time() - t)
t = time.time()
a = invert(mut, np.array(BASE["measuredBase"]), 20000)
print(a, time.time() - t)
