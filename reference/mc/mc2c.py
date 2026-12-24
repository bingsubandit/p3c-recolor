import numpy as np, numba, math

COSC = math.cos(math.radians(19.47))


@numba.njit(cache=True)
def reflect2c(fil, zend, P, D, core, mut, alb, Rback, N, seed, Ri):
    # fil[k], zend[k]: sublayer stack within one period P (bottom->top). Wall depth D.
    # core>=0: filament filling x>D; core<0: back reflector with prob Rback.
    np.random.seed(seed)
    mumax = 0.0
    for k in range(fil.shape[0]):
        if mut[fil[k]] > mumax:
            mumax = mut[fil[k]]
    if core >= 0 and mut[core] > mumax:
        mumax = mut[core]
    tot = 0.0
    cone = 0.0
    for n in range(N):
        x = 0.0
        z = np.random.random() * P
        u1 = np.random.random()
        u2 = np.random.random()
        ux = math.sqrt(u1)
        r = math.sqrt(1 - u1)
        uz = r * math.cos(2 * math.pi * u2)
        w = 1.0
        for step in range(30000):
            s = -math.log(1.0 - np.random.random()) / mumax
            x += ux * s
            z += uz * s
            if x < 0.0:
                if np.random.random() < Ri:
                    x = -x
                    ux = (
                        -ux
                    )  # fold the overshoot; the flight ends here, so test a collision below
                else:
                    tot += w
                    if -ux > COSC:
                        cone += w
                    break
            if x > D and core < 0:
                if np.random.random() < Rback:
                    x = 2 * D - x
                    ux = -ux  # fold; the flight ends here, so test a collision below
                else:
                    break
            if x > D:
                f = core
                if x > D + 6.0:
                    break
            else:
                zz = z % P
                f = fil[fil.shape[0] - 1]
                for k in range(fil.shape[0]):
                    if zz < zend[k]:
                        f = fil[k]
                        break
            if np.random.random() * mumax > mut[f]:
                continue
            w *= alb[f]
            if w < 1e-4:
                break
            cz = 2 * np.random.random() - 1
            ph = 2 * math.pi * np.random.random()
            sz = math.sqrt(1 - cz * cz)
            ux = cz
            uz = sz * math.cos(ph)
    return tot / N, cone / N / (1 - COSC * COSC)
