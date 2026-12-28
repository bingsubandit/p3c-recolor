"""The lead's question: what does a photo against a screen add to the two boards? Pieces clear 1 and 6 mm, tinted 1 and
4 mm (one shared absorption, scattering and tint strength), endless slabs with an air gap, one reading each, 1.12 Lab
units of noise, white board known to 3 %, screen reflectance to 10 %. One-sigma relative uncertainty."""

import numpy as np

import optics as o

ang = o.Angles()
TINT = np.array([0.5, 0.2, 0.05])  # 1/mm, a made-up tint of middle strength


def predict(p, modes):
    ma, ms, s, w, r = np.exp(p)
    out = []
    for tinted, t in ((0, 1), (0, 6), (1, 1), (1, 4)):
        lay = o.layer(ang, ma + tinted * s * TINT, ms, t)
        one = np.ones(3)
        for m in modes:
            v = {
                "w": lambda: o.front(ang, lay, o.air_board(ang, 0.85 * w * one)),
                "k": lambda: o.front(ang, lay, o.air_board(ang, o.BACK_K * one)),
                "t": lambda: o.back(ang, lay, 0.8 * r * one),
            }[m]()
            out.append(o.lab(v))
    return np.concatenate(out)


print("scattering 1/mm | readings               | absorption 1/mm | scattering | tint")
for ms in (0.03, 0.14, 0.5, 0.86):
    p = np.array([np.log(0.01), np.log(ms), 0, 0, 0])
    for name, modes in (
        ("boards", "wk"),
        ("boards and screen", "wkt"),
        ("screen", "t"),
        ("boards twice", "wkwk"),
    ):
        J = np.array(
            [
                (predict(p + h, modes) - predict(p - h, modes)) / 0.02
                for h in np.eye(5) * 0.01
            ]
        ).T
        F = J.T @ J / 1.12**2 + np.diag([1 / 9, 1 / 9, 1 / 9, 1 / 0.03**2, 1 / 0.1**2])
        c = np.sqrt(np.diag(np.linalg.inv(F)))
        print(
            f"{ms:15.2f} | {name:22s} | {0.01 * c[0]:.4f}          | {100 * c[1]:5.1f} %    | {100 * c[2]:4.1f} %"
        )
