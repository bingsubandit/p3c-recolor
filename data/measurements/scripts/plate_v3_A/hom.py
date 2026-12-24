import numpy as np


def homog(world, px):
    A = []
    for (X, Y), (u, v) in zip(world, px):
        A.append([X, Y, 1, 0, 0, 0, -u * X, -u * Y, -u])
        A.append([0, 0, 0, X, Y, 1, -v * X, -v * Y, -v])
    _, _, vt = np.linalg.svd(np.array(A, float))
    return vt[-1].reshape(3, 3)


def proj(H, X, Y):
    p = H @ np.array([X, Y, 1.0])
    return p[:2] / p[2]
