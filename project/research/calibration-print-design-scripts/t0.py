import sys, time, json, numpy as np

sys.path.insert(0, ".")
from cpk import run

sys.path.append(
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/joint"
)
from kern import wall as jwall

J = json.load(open("/home/claude/fs-app/app/src/assets/model_cone.json"))
mu = np.array(J["mut"])
al = np.array(J["albedo"])
g = np.zeros(5)
f = np.array([4])
z = np.array([0.2])
for ch in range(3):
    t = time.time()
    a = run(
        90.0,
        0.2,
        1.2,
        f,
        z,
        -1,
        0.0,
        0.896,
        mu[:, ch].copy(),
        al[:, ch].copy(),
        g,
        0.6,
        0.0,
        0,
        20000,
        1,
    )
    t1 = time.time() - t
    b = jwall(
        f, z, 0.2, 1.2, -1, mu[:, ch].copy(), al[:, ch].copy(), g, 0.896, 40000, 1, 0.6
    )
    c = run(
        0.0,
        0.2,
        1.2,
        f,
        z,
        -1,
        0.0,
        0.896,
        mu[:, ch].copy(),
        al[:, ch].copy(),
        g,
        0.6,
        0.0,
        0,
        20000,
        1,
    )
    d = run(
        45.0,
        0.2,
        1.2,
        f,
        z,
        -1,
        0.0,
        0.896,
        mu[:, ch].copy(),
        al[:, ch].copy(),
        g,
        0.6,
        0.0,
        0,
        20000,
        1,
    )
    print(ch, a, b, c, d, J["measuredBase"][4][ch], t1)
# Y+K 20% wall
fil = np.array([2, 3])
zz = np.array([0.16, 0.2])
for ch in range(3):
    t = time.time()
    a = run(
        90.0,
        0.2,
        1.2,
        fil,
        zz,
        -1,
        0.0,
        0.896,
        mu[:, ch].copy(),
        al[:, ch].copy(),
        g,
        0.6,
        0.0,
        0,
        20000,
        1,
    )
    t1 = time.time() - t
    b = jwall(
        fil,
        zz,
        0.2,
        1.2,
        -1,
        mu[:, ch].copy(),
        al[:, ch].copy(),
        g,
        0.896,
        40000,
        1,
        0.6,
    )
    print("YK", a, b, t1)
