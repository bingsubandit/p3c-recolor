# wall predictions of the mixes with the Python kernel (supports g); stack as model.ts (ascending slot)
import sys, json, numpy as np
from lib import *
from data import MIXES, group
from multiprocessing import Pool


def stack(comps, ratios):
    o = sorted(range(len(comps)), key=lambda i: comps[i])
    acc = 0
    fil = []
    z = []
    for i in o:
        acc += ratios[i] * 0.2
        fil.append(comps[i])
        z.append(acc)
    return fil, z


def one(a):
    mu, al, g, comps, ratios, ch = a
    fil, z = stack(comps, ratios)
    return wall1(np.array(mu), np.array(al), fil, z, 1.2, ch, N=30000, g=np.array(g))


def predict_all(mu, al, g, pool):
    jobs = [(mu, al, g, m["comps"], m["ratios"], ch) for m in MIXES for ch in range(3)]
    v = pool.map(one, jobs)
    return [np.array(v[3 * i : 3 * i + 3]) for i in range(len(MIXES))]
