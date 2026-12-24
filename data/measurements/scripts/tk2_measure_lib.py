import numpy as np
from mlib import lum, lin3, lab_lin


def px(A, b):
    x0, y0, x1, y1 = [int(round(v)) for v in b]
    return A[y0:y1, x0:x1].reshape(-1, 3).astype(float)


def stats(A, b):
    p = px(A, b)
    k = np.argsort(lum(p))
    n = len(k)
    pct = p[k[int(n * 0.1) : max(int(n * 0.5), int(n * 0.1) + 1)]].mean(0)
    clip = float((p.max(1) >= 250).mean())
    crush = float((p.max(1) <= 2).mean())
    return pct, np.median(p, 0), clip, crush


def edge_width(A, x0, y0, x1, y1):  # port of photoQuality.ts edgeWidth (px)
    L = lum(A[int(y0) - 1 : int(y1) + 2, int(x0) - 1 : int(x1) + 2].astype(float))
    gx = (
        L[:-2, 2:]
        + 2 * L[1:-1, 2:]
        + L[2:, 2:]
        - L[:-2, :-2]
        - 2 * L[1:-1, :-2]
        - L[2:, :-2]
    ) / 8
    gy = (
        L[2:, :-2]
        + 2 * L[2:, 1:-1]
        + L[2:, 2:]
        - L[:-2, :-2]
        - 2 * L[:-2, 1:-1]
        - L[:-2, 2:]
    ) / 8
    g = np.hypot(gx, gy).ravel()
    c = np.percentile(L, 95) - np.percentile(L, 5)
    if c < 30:
        return None
    q = np.percentile(g, 98)
    return float(c / q) if q > 1e-6 else None


def r1(v):
    return [round(float(t), 1) for t in v]


def r4(v):
    return [round(float(t), 4) for t in v]
