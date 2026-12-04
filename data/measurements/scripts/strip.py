import sys

sys.path.insert(
    0, "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/w"
)
from mlib import *
import json


def strip(
    prefix,
    nubs,
    plates,
    white_idx,
    wscale=0.85,
    fit=2,
    stat="p",
    ov=None,
    ovcrop=None,
    labels=None,
    ovscale=0.8,
):
    """nubs: list of boxes; plates: list of boxes (illumination reference, same x as nub). returns dict"""
    im = load(prefix)
    A = np.asarray(im)
    raw = [sample(A, b, stat) for b in nubs]
    pr = [sample(A, b, stat) for b in plates]
    v = np.array([lin3(r) for r in raw])
    pl = np.array([lin3(r) for r in pr]).mean(1)
    xs = np.array([(b[0] + b[2]) / 2 for b in nubs])
    pxs = np.array([(b[0] + b[2]) / 2 for b in plates])
    cf = np.polyfit(pxs, pl, fit)
    ill = np.polyval(cf, xs)
    vn = v / ill[:, None]
    ref = np.mean([vn[i] for i in white_idx], 0)
    vn = vn / ref * wscale
    labs = [lab_lin(c) for c in vn]
    if ov:
        overlay(
            im,
            list(nubs) + list(plates),
            ov,
            colors=["red"] * len(nubs) + ["cyan"] * len(plates),
            labels=(labels or []) + [""] * len(plates),
            scale=ovscale,
            crop=ovcrop,
        )
    return dict(
        raw=[list(map(float, r)) for r in raw],
        plate_raw=[list(map(float, r)) for r in pr],
        illum=[float(x / ill.max()) for x in ill],
        lab=[list(map(float, l)) for l in labs],
    )
