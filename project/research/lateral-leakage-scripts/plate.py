"""Plate v3 row geometry (alternate pins) and filament sets for the lateral-leakage study."""

import json, numpy as np
import os
from pathlib import Path

REPO_ROOT = Path(os.environ.get("REPO_ROOT") or Path(__file__).resolve().parents[3])
from mc3d import Geo

CONE = json.load(open(REPO_ROOT / "app/src/assets/model_cone.json"))
UW, UD, SKIN, WALL, SHELL = 10.5, 8.0, 0.42, 1.26, 1.0
AIR, GAP, KM, WM, RM = 0, 1, 2, 3, 4
IDX = {"C": 0, "M": 1, "Y": 2, "K": 3, "W": 4}


def filset(name):
    mut = np.array(CONE["mut"], float)
    alb = np.array(CONE["albedo"], float)
    if name in ("TK", "TT"):
        mut[3] = [0.434, 0.385, 0.434]
        alb[3] = [0.59, 0.58, 0.59]
    if name == "TT":
        mut[:3] *= 0.2
    return mut, alb


def recipe(rec, mut, alb):
    """Homogenised recipe: volume-weighted mu_t and mu_s (the kernel stacks sub-layers; lateral spread is the same)."""
    mt = np.zeros(3)
    ms = np.zeros(3)
    for k, f in rec.items():
        mt += f * mut[IDX[k]]
        ms += f * mut[IDX[k]] * alb[IDX[k]]
    return mt, ms / mt


def mats(setname, rec):
    mut, alb = filset(setname)
    rmt, ralb = recipe(rec, mut, alb)
    mu = np.zeros((3, 5))
    al = np.zeros((3, 5))
    for c in range(3):
        mu[c] = [0, 0, mut[3, c], mut[4, c], rmt[c]]
        al[c] = [0, 0, alb[3, c], alb[4, c], ralb[c]]
    return mu, al


def yfront(k):  # roof layer k (z 9+0.2k .. +0.2): front of the 45 deg staircase
    return 0.2 * k + 0.1


def profile_solid(g, x0, x1, m, z0=1.0):
    g.box(x0, x1, 0, UD, z0, 9, m)
    for k in range(20):
        g.box(x0, x1, yfront(k), UD, 9 + 0.2 * k, 9 + 0.2 * (k + 1), m)


def unit(g, x0, kleft):
    h = UW / 2
    g.box(x0, x0 + UW, 0, SKIN, 1, 5, RM)
    kx = (x0, x0 + h) if kleft else (x0 + h, x0 + UW)
    wx = (x0 + h, x0 + UW) if kleft else (x0, x0 + h)
    g.box(kx[0], kx[1], SKIN, UD, 1, 5, KM)
    g.box(wx[0], wx[1], SKIN, UD, 1, 5, WM)
    profile_solid(g, x0, x0 + UW, RM, z0=5)
    cx0, cx1, yb = x0 + WALL, x0 + UW - WALL, UD - WALL
    g.box(cx0, cx1, WALL, yb, 6, 9, GAP)
    for k in range(15):  # roof layers up to z 12
        g.box(cx0, cx1, yfront(k) + WALL, yb, 9 + 0.2 * k, 9 + 0.2 * (k + 1), GAP)


def row(P):
    """Periodic row: K pin | unit A (K half left) | W pin | unit B (W half left). Returns geo, x positions."""
    per = 2 * (P + UW)
    g = Geo((0, -7, 0), (per, 17, 14), (True, False, False))
    g.box(0, per, -6, 16, 0, 1, KM)
    profile_solid(g, 0, P, KM)
    unit(g, P, True)
    profile_solid(g, P + UW, 2 * P + UW, WM)
    unit(g, 2 * P + UW, False)
    return g, dict(
        per=per,
        pinK=(0, P),
        uA=(P, P + UW),
        pinW=(P + UW, 2 * P + UW),
        uB=(2 * P + UW, per),
    )


def slab(layers, axis, terminal_paper=False):
    """Laterally infinite stack (kernel equivalent): layers [(thickness, mat)] along +axis from 0; periodic in the
    other two axes."""
    tot = sum(t for t, _ in layers)
    lo = [0, 0, 0]
    hi = [1, 1, 1]
    perio = [True, True, True]
    lo[axis] = -1
    hi[axis] = tot + 1
    perio[axis] = False
    g = Geo(tuple(lo), tuple(hi), tuple(perio))
    pos = 0
    for t, m in layers:
        b = [0, 1, 0, 1, 0, 1]
        b[2 * axis] = pos
        b[2 * axis + 1] = pos + t
        g.box(*b, m)
        pos += t
    return g, tot
