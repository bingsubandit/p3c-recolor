"""Prusa ColorMix (prusa3d/prusa-fdm-mixer, MIT): Yule-Nielsen n=3 plus lightness, chroma and hue corrections.

Constants are the published ones (as in the prior prusa_cmp.py / existing.py). `refit` re-fits the eleven
constants by coordinate descent (prior prusa_refit.py), which is the best a hex-only formula can do on a
given set of measured mixes.
"""

import math

from colorlib import de00, hex_lin, lab_of_lin

PUBLISHED = dict(
    YN=3.0, LS=-0.0477, LI=-2.112, LK=15, LKS=-0.06,
    CS=0.278, CI=-15.58, HC=210, HF=30, HP=10.38, PK=1.375,
)  # fmt: skip
KEYS = list(PUBLISHED)


def yn(parts, n):
    return [sum(q * hex_lin(h)[i] ** (1 / n) for h, q in parts) ** n for i in range(3)]


def predict(parts, P=PUBLISHED):
    """parts = [(hex, ratio)]; returns Lab. A single filament is returned as is."""
    if len(parts) == 1 or max(q for _, q in parts) >= 0.9999:
        return lab_of_lin(*hex_lin(max(parts, key=lambda p: p[1])[0]))
    L, a, b = lab_of_lin(*yn(parts, P["YN"]))
    Ls = [lab_of_lin(*hex_lin(h))[0] for h, _ in parts]
    gap = max(Ls) - min(Ls)
    N = len(parts)
    w = min(1, max(0, N**N * math.prod(q for _, q in parts))) * P["PK"]
    dL = P["LS"] * gap + P["LI"]
    if gap > P["LK"]:
        dL += P["LKS"] * (gap - P["LK"])
    L = L + dL * w
    C = math.hypot(a, b)
    if C >= 0.01:
        nc = max(0.0, C + (P["CS"] * L + P["CI"]) * w)
        a, b = a * nc / C, b * nc / C
    C = math.hypot(a, b)
    if C >= 1:
        h = math.degrees(math.atan2(b, a)) % 360
        d = abs(h - P["HC"])
        if d < P["HF"]:
            h2 = math.radians((h + P["HP"] * (1 - d / P["HF"]) * w) % 360)
            a, b = C * math.cos(h2), C * math.sin(h2)
    return (L, a, b)


def _descent(f, v):
    """Coordinate descent with shrinking steps (prusa_refit.py cd)."""
    v = list(v)
    best = f(v)
    step = [abs(x) * 0.3 if x else 1.0 for x in v]
    for _ in range(8):
        for i in range(len(v)):
            for d in (1, -1):
                while True:
                    w = list(v)
                    w[i] += d * step[i]
                    x = f(w)
                    if x < best - 1e-4:
                        best, v = x, w
                    else:
                        break
        step = [s * 0.5 for s in step]
    return v


def refit(rows):
    """rows = [(parts, measured_lab)]; returns a parameter dict minimising the mean dE00."""

    def obj(v):
        P = dict(zip(KEYS, v))
        return sum(de00(lab, predict(parts, P)) for parts, lab in rows) / len(rows)

    return dict(zip(KEYS, _descent(obj, [PUBLISHED[k] for k in KEYS])))
