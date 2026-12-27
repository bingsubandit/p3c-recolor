#!/usr/bin/env python3
"""The tracer on a whole card (touching materials, card edges, black foot, white paper) against Mitsuba 3 volpath.
Both see the same scene: the card of layout.json with every boundary rounded to 0.25 mm, uniform sky (upper
hemisphere only), orthographic view 10 degrees from above, first reflection included. In Mitsuba the card is one
dielectric box with a nearest-neighbour grid medium, one channel at a time.
CRITERION (written before the first run): regions = each strip half, each cell, a 0.75 mm band on either side of
every boundary, and the bottom 1.5 mm and top 0.75 mm of every segment; each in three channels. 48 independent
seeds per code give each mean and its standard error. PASS: every |z| below the two-sided Bonferroni 1 % limit,
the sum of z^2 below the 1 % chi-square limit, the mean relative difference of every channel within 0.3 %, and the
median standard error at most 0.5 % of the value (so that the test can see a difference).
Run: python3 check_card.py --spp 8 --seeds 1-48 (needs numpy, scipy, mitsuba and libLLVM), or in parts with
--frames part.npz and then --merge DIR (the GitHub run: README.md)."""

import argparse
import glob
import json
import os
import sys
import tempfile

import numpy as np
from scipy.stats import chi2, norm

import card

T_MM, PITCH = 0.25, 10.0


def q(x):
    return round(x / T_MM) * T_MM


def scene():
    mats, boxes = card.materials()
    return mats, [[q(a), q(b), q(c), q(d), m] for a, b, c, d, m in boxes]


def regions(nx, nz):
    lay = card.layout()
    height = lay["height"]
    px = lambda u: int(round(q(u) / T_MM))
    seg = sorted(
        {(px(s["u0"]), px(s["u1"])) for s in lay["strips"]}
        | {(px(c["u0"]), px(c["u1"])) for c in lay["cells"]}
    )
    out = []
    for a, b in ((px(s["u0"]), px(s["u1"])) for s in lay["strips"]):
        out += [(6, nz // 2 - 6, a + 4, b - 4), (nz // 2 + 6, nz - 6, a + 4, b - 4)]
    for c in lay["cells"]:
        out.append((px(c["v0"]) + 6, px(c["v1"]) - 6, px(c["u0"]) + 6, px(c["u1"]) - 6))
    assert height / T_MM == nz
    for u in sorted({e for s in seg for e in s if 0 < e < nx}):
        out += [(6, nz - 6, u - 3, u), (6, nz - 6, u, u + 3)]
    for a, b in seg:
        out += [(nz - 6, nz, a, b), (0, 3, a, b)]
    return [r for r in out if r[1] > r[0] and r[3] > r[2]]


def ours(tmp, spp, seeds):
    mats, boxes = scene()
    lay = card.layout()
    exe = card.build_tracer(os.path.join(tmp, "cardtrace"))
    sc, out = os.path.join(tmp, "card.txt"), os.path.join(tmp, "t.bin")
    card.write_scene(sc, boxes, mats, lay["width"], lay["height"], lay["depth"])
    for seed in seeds:
        card.trace(exe, sc, out, T_MM, T_MM, spp, PITCH, seed)
        o, sp = card.read_transport(out)
        yield o.sum(-1) + sp.sum(-1, keepdims=True)


def theirs(spp, seeds):
    import mitsuba as mi

    mi.set_variant(os.environ.get("MI_VARIANT", "llvm_ad_rgb"))
    T = mi.ScalarTransform4f
    mats, boxes = scene()
    lay = card.layout()
    W, H, D = lay["width"], lay["height"], lay["depth"]
    sunk = (
        0.5
    )  # the box reaches this far under the foot plane; a black sheet at z = 0 inside it absorbs
    nx, ny = int(round(W / T_MM)), int(round((H + sunk) / T_MM))
    mid = np.zeros((ny, nx), int) - 1
    for j in range(ny):
        z = max((j + 0.5) * T_MM - sunk, T_MM / 2)
        for a, b, c, d, m in reversed(boxes):
            mid[j, int(round(a / T_MM)) : int(round(b / T_MM))] = np.where(
                c <= z < d, m, mid[j, int(round(a / T_MM)) : int(round(b / T_MM))]
            )
    assert mid.min() >= 0
    env = np.zeros((256, 512, 3), "f4")
    env[:128] = 1
    p = np.radians(PITCH)
    target = np.array([W / 2, H / 2, 0])
    direction = np.array([0, -np.sin(p), -np.cos(p)])
    sheet = lambda x0, x1, y0, y1, z, rho: {  # card coordinates: x along, y into the card, z up
        "type": "rectangle",
        "to_world": T()
        .translate([(x0 + x1) / 2, z, -(y0 + y1) / 2])
        .rotate([1, 0, 0], -90)
        .scale([(x1 - x0) / 2, (y1 - y0) / 2, 1]),
        "bsdf": {"type": "diffuse", "reflectance": {"type": "rgb", "value": rho}},
    }

    def wall(at, half, turn):
        """A vertical sheet from the paper to the foot's top, centred at card (x, y) `at`."""
        x, y = at
        if turn[1]:  # facing along the card
            t = (
                T()
                .translate([x, -0.75, -y])
                .rotate([0, 1, 0], turn[0])
                .scale([half[1], 0.75, 1])
            )
        else:  # facing the front (+Z) or the back
            t = (
                T()
                .translate([x, -0.75, -y])
                .rotate([0, 1, 0], 0 if turn[0] > 0 else 180)
                .scale([half[0], 0.75, 1])
            )
        return {
            "type": "rectangle",
            "to_world": t,
            "bsdf": {"type": "diffuse", "reflectance": {"type": "rgb", "value": 0}},
        }

    vol = lambda a: {
        "type": "gridvolume",
        "grid": mi.VolumeGrid(a[None].astype("f4")),
        "filter_type": "nearest",
        "to_world": T().translate([0, -sunk, -D]).scale([W, H + sunk, D]),
    }
    chans = []
    for c in range(3):
        sig = np.array([m[0][c] for m in mats])[mid]
        alb = np.array([m[1][c] for m in mats])[mid]
        chans.append(
            mi.load_dict(
                {
                    "type": "scene",
                    "integrator": {
                        "type": "volpath",
                        "max_depth": -1,
                        "rr_depth": 1000000,
                    },
                    "card": {
                        "type": "cube",
                        "to_world": T()
                        .translate([W / 2, (H - sunk) / 2, -D / 2])
                        .scale([W / 2, (H + sunk) / 2, D / 2]),
                        "bsdf": {
                            "type": "dielectric",
                            "int_ior": 1.459,
                            "ext_ior": 1.0,
                        },
                        "interior": {
                            "type": "heterogeneous",
                            "sigma_t": vol(sig),
                            "albedo": vol(alb),
                            "phase": {"type": "isotropic"},
                        },
                    },
                    "under": sheet(0, W, 0, D, 0, 0),
                    "front": sheet(-2, W + 2, -4, 0, 0, 0.03),
                    "back": sheet(-2, W + 2, D, D + 4, 0, 0.03),
                    "left": sheet(-2, 0, 0, D, 0, 0.03),
                    "right": sheet(W, W + 2, 0, D, 0, 0.03),
                    # the sides of the foot block, black, facing outward
                    "side_f": wall([W / 2, -4], [W / 2 + 2, 0], [90, 0]),
                    "side_b": wall([W / 2, D + 4], [W / 2 + 2, 0], [-90, 0]),
                    "side_l": wall([-2, D / 2], [0, D / 2 + 4], [-90, 1]),
                    "side_r": wall([W + 2, D / 2], [0, D / 2 + 4], [90, 1]),
                    "paper": sheet(-600, 700, -600, 600, -1.5, 0.8),
                    "sky": {"type": "envmap", "bitmap": mi.Bitmap(env)},
                    "sensor": {
                        "type": "orthographic",
                        "to_world": T()
                        .look_at(
                            origin=list(target - 50 * direction),
                            target=list(target),
                            up=[0, np.cos(p), -np.sin(p)],
                        )
                        .scale([W / 2, W / 2 * np.cos(p), 1]),
                        "film": {
                            "type": "hdrfilm",
                            "width": nx,
                            "height": int(round(H / T_MM)),
                            "rfilter": {"type": "box"},
                            "pixel_format": "rgb",
                        },
                        "sampler": {"type": "independent"},
                    },
                }
            )
        )
    for seed in seeds:
        yield np.stack(
            [
                np.array(mi.render(s, spp=spp, seed=seed * 3 + c)).mean(-1)
                for c, s in enumerate(chans)
            ],
            -1,
        )


def reduce(frames, regs):
    return np.array(
        [
            [[f[a:b, c:d, k].mean() for k in range(3)] for a, b, c, d in regs]
            for f in frames
        ]
    )


def compare(v1, v2, regs, out):
    m1, m2 = v1.mean(0), v2.mean(0)
    s1, s2 = (v.std(0, ddof=1) / np.sqrt(len(v)) for v in (v1, v2))
    z = (m1 - m2) / np.hypot(s1, s2)
    rel = (m1 / m2 - 1).mean(0)
    res = dict(
        n=z.size,
        seeds=len(v1),
        max_z=float(np.abs(z).max()),
        z_limit=float(norm.isf(0.005 / z.size)),
        sum_z2=float((z**2).sum()),
        chi2_limit=float(chi2.isf(0.01, z.size)),
        mean_rel=rel.tolist(),
        median_rel_se=[float(np.median(s1 / m1)), float(np.median(s2 / m2))],
    )
    res["pass"] = bool(
        res["max_z"] < res["z_limit"]
        and res["sum_z2"] < res["chi2_limit"]
        and np.abs(rel).max() <= 0.003
        and max(res["median_rel_se"]) <= 0.005
    )
    worst = np.argsort(-np.abs(z).max(1))[:8]
    res["worst"] = [
        dict(
            region=regs[i],
            ours=np.round(m1[i], 5).tolist(),
            mitsuba=np.round(m2[i], 5).tolist(),
            z=np.round(z[i], 1).tolist(),
        )
        for i in worst
    ]
    print(json.dumps(res, indent=1))
    with open(out, "w") as f:
        json.dump(
            dict(
                res,
                regions=regs,
                ours=m1.tolist(),
                ours_se=s1.tolist(),
                mitsuba=m2.tolist(),
                mitsuba_se=s2.tolist(),
            ),
            f,
        )
    return 0 if res["pass"] else 1


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--spp", type=int, default=8)
    ap.add_argument("--seeds", default="1-48", help="range of seeds, both codes")
    ap.add_argument(
        "--frames",
        help="only render and save the per-region values of these seeds here (.npz)",
    )
    ap.add_argument("--merge", help="compare the .npz files of this folder")
    ap.add_argument("--out", default="card_check.json")
    a = ap.parse_args()
    lay = card.layout()
    regs = regions(int(round(lay["width"] / T_MM)), int(round(lay["height"] / T_MM)))
    if a.merge:
        parts = [np.load(p) for p in sorted(glob.glob(os.path.join(a.merge, "*.npz")))]
        return compare(
            np.concatenate([p["ours"] for p in parts]),
            np.concatenate([p["mitsuba"] for p in parts]),
            regs,
            a.out,
        )
    lo, hi = map(int, a.seeds.split("-"))
    seeds = range(lo, hi + 1)
    with tempfile.TemporaryDirectory() as tmp:
        v1 = reduce(ours(tmp, a.spp, seeds), regs)
    v2 = reduce(theirs(a.spp, seeds), regs)
    if a.frames:
        np.savez(a.frames, ours=v1, mitsuba=v2)
        return 0
    return compare(v1, v2, regs, a.out)


if __name__ == "__main__":
    sys.exit(main())
