import json, numpy as np, sys

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/models",
)
from mc import reflect

P = "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/src/pm/data/"


def load(f):
    return [json.loads(l) for l in open(P + f)]


def h2r(h):
    h = h.lstrip("#")
    return [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]


def lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def gam(c):
    c = max(0, min(1, c))
    return 12.92 * c if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055


def lab_lin(r, g, b):
    X = 0.4124 * r + 0.3576 * g + 0.1805 * b
    Y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    Z = 0.0193 * r + 0.1192 * g + 0.9505 * b
    f = lambda t: t ** (1 / 3) if t > 0.008856 else 7.787 * t + 16 / 116
    fx, fy, fz = f(X / 0.95047), f(Y), f(Z / 1.08883)
    return (116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz))


def lab_hex(h):
    return lab_lin(*[lin(c) for c in h2r(h)])


def de(a, b):
    return sum((x - y) ** 2 for x, y in zip(a, b)) ** 0.5


Ri = 0.6
# albedo table for homogeneous medium
import os

_T = "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/models/albtab.npy"
if os.path.exists(_T):
    _a, _R = np.load(_T)
else:
    _a = np.clip(1 - np.logspace(-5, 0, 60)[::-1], 0, 0.99999)
    _R = np.array(
        [
            reflect(
                np.array([0]), 0.2, np.array([10.0]), np.array([a]), 20000, 1, Ri, 50.0
            )
            for a in _a
        ]
    )
    np.save(_T, np.array([_a, _R]))


def albedo_for(R):
    R = min(max(R, _R.min() + 1e-6), _R.max() - 1e-6)
    return float(np.interp(R, _R, _a))


def pattern(ratios):
    # ratios -> repeating integer layer cadence (smallest denominators like Prusa's 1:1,1:3,1:1:1)
    from fractions import Fraction

    fr = [Fraction(r).limit_denominator(12) for r in ratios]
    import math

    d = 1
    for f in fr:
        d = d * f.denominator // math.gcd(d, f.denominator)
    counts = [int(f * d) for f in fr]
    seq = []
    rem = counts[:]
    # interleave evenly
    tot = sum(counts)
    acc = [0] * len(counts)
    for _ in range(tot):
        for i in range(len(counts)):
            acc[i] += counts[i]
        k = max(range(len(counts)), key=lambda i: acc[i])
        acc[k] -= tot
        seq.append(k)
    return seq
