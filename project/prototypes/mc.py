import numpy as np, numba, math


@numba.njit(cache=True)
def reflect(pattern, lh, mut, alb, N, seed, Ri, maxd):
    np.random.seed(seed)
    P = pattern.shape[0] * lh
    mumax = 0.0
    for k in range(pattern.shape[0]):
        if mut[pattern[k]] > mumax:
            mumax = mut[pattern[k]]
    tot = 0.0
    for n in range(N):
        x = 0.0
        z = np.random.random() * P
        # cosine-weighted inward direction
        u1 = np.random.random()
        u2 = np.random.random()
        ux = math.sqrt(u1)
        r = math.sqrt(1 - u1)
        uz = r * math.cos(2 * math.pi * u2)
        w = 1.0
        for step in range(20000):
            s = -math.log(1.0 - np.random.random()) / mumax
            x += ux * s
            z += uz * s
            if x < 0.0:
                if np.random.random() < Ri:
                    x = -x
                    ux = -ux
                    continue
                tot += w
                break
            if x > maxd:
                break
            zz = z % P
            li = int(zz / lh)
            if li >= pattern.shape[0]:
                li = pattern.shape[0] - 1
            f = pattern[li]
            if np.random.random() * mumax > mut[f]:
                continue  # null collision
            w *= alb[f]
            if w < 1e-4:
                break
            cz = 2 * np.random.random() - 1
            ph = 2 * math.pi * np.random.random()
            sz = math.sqrt(1 - cz * cz)
            ux = cz
            uz = sz * math.cos(ph)
    return tot / N
