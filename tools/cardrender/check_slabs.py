#!/usr/bin/env python3
"""Tracer check on six slabs against Mitsuba 3.10 volpath (values below: 256000 paths, llvm variant).
Cases (mu_t 1/mm, albedo, depth mm), index 1.459, isotropic, uniform front light, normal view, nothing behind.
PASS (written before the run): every |z| <= 3 and the sum of z^2 below the 1 % chi-square limit (6 dof: 16.81)."""

import os
import sys
import tempfile

import numpy as np

import card

CASES = [
    (7.5, 0.9993, 1.2),
    (16, 0.9994, 6),
    (1.62, 0.99999, 6),
    (18.7, 0.5624, 1.2),
    (1.88, 0.46, 1.2),
    (21.3, 0.271, 1.2),
]
MITSUBA = [
    (0.749973, 0.000804),
    (0.879590, 0.000489),
    (0.777264, 0.000835),
    (0.093327, 0.000438),
    (0.076077, 0.000407),
    (0.053882, 0.000377),
]
PATHS = 200000


def run(tmp):
    exe = card.build_tracer(os.path.join(tmp, "cardtrace"))
    z = []
    for i, ((mu, a, d), (ref, se_ref)) in enumerate(zip(CASES, MITSUBA)):
        scene = os.path.join(tmp, "slab.txt")
        mats = [(np.full(3, float(mu)), np.full(3, float(a)))]
        card.write_scene(scene, [[0, 4000, 0, 4000, 0]], mats, 4000, 4000, d, slab=True)
        v = np.array(
            card.trace(exe, scene, "-", 1, 1, PATHS, 0, 100 + i).split(), float
        )
        mean = v.mean()
        # binomial-like upper bound of the weighted estimator's standard error over 3 x PATHS paths
        se = np.sqrt(mean * (1 - mean) / (3 * PATHS))
        z.append((mean - ref) / np.hypot(se, se_ref))
        print(f"case {i}: tracer {mean:.6f} mitsuba {ref:.6f} z {z[-1]:+.2f}")
    z = np.array(z)
    ok = bool(np.all(np.abs(z) <= 3) and (z**2).sum() <= 16.81)
    print(
        f'max |z| {np.abs(z).max():.2f}, sum z^2 {(z**2).sum():.1f} (limit 16.81): {"PASS" if ok else "FAIL"}'
    )
    return ok


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as t:
        sys.exit(0 if run(t) else 1)
