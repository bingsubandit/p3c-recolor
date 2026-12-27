"""The card as a tracer scene: materials from the shipped optics fixture, geometry from layout.json."""

import json
import os
import subprocess

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OPTICS = os.path.join(HERE, "../../app/tests/fixtures/historical/model_cone.json")
EL, AZ = 5, 12
BLACK_SLOT, WHITE_SLOT = 4, 5


def layout():
    with open(os.path.join(HERE, "layout.json")) as f:
        return json.load(f)


def materials():
    """(mu_t, albedo) per material and the box list [u0, u1, z0, z1, material] of the face (z up from the foot)."""
    lay = layout()
    with open(OPTICS) as f:
        opt = json.load(f)
    mut = np.array(opt["mut"])
    mus = mut * np.array(opt["albedo"])
    mats = []

    def mat(slots, ratios):
        t = sum(r * mut[s - 1] for s, r in zip(slots, ratios))
        q = sum(r * mus[s - 1] for s, r in zip(slots, ratios))
        mats.append((t, q / t))
        return len(mats) - 1

    black, white = mat([BLACK_SLOT], [1]), mat([WHITE_SLOT], [1])
    h = lay["height"]
    boxes = [
        [s["u0"], s["u1"], 0, h, black if s["kind"] == "black" else white]
        for s in lay["strips"]
    ]
    for c in lay["cells"]:
        boxes.append(
            [c["u0"], c["u1"], h - c["v1"], h - c["v0"], mat(c["slots"], c["ratios"])]
        )
    return mats, boxes


def write_scene(path, boxes, mats, width, height, depth, slab=False):
    lines = [f"{width} {height} {depth} {int(slab)} {len(boxes)} {len(mats)}"]
    lines += [f"{a:.5f} {b:.5f} {c:.5f} {d:.5f} {m}" for a, b, c, d, m in boxes]
    lines += [" ".join(f"{v:.6f}" for v in np.r_[t, a]) for t, a in mats]
    with open(path, "w") as f:
        f.write("\n".join(lines) + "\n")


def build_tracer(out):
    subprocess.run(
        [
            "gcc",
            "-O3",
            "-march=native",
            "-fopenmp",
            os.path.join(HERE, "cardtrace.c"),
            "-o",
            out,
            "-lm",
        ],
        check=True,
    )
    return out


def trace(exe, scene, out, tu, tv, paths, pitch, seed, mode="face", seam=0):
    r = subprocess.run(
        [
            exe,
            scene,
            str(tu),
            str(tv),
            str(paths),
            str(pitch),
            "0",
            "0",
            str(seed),
            out,
            mode,
            str(seam),
        ],
        check=True,
        capture_output=True,
        text=True,
    )
    return r.stdout


def read_transport(path):
    """(o[nz, nx, 3, bins], sp[nz, nx, bins])"""
    with open(path, "rb") as f:
        nz, nx, el, az = np.frombuffer(f.read(16), "i4")
        k = el * az
        o = np.frombuffer(f.read(int(4 * nz * nx * 3 * k)), "f4").reshape(nz, nx, 3, k)
        sp = np.frombuffer(f.read(int(4 * nz * nx * k)), "f4").reshape(nz, nx, k)
    return o, sp
