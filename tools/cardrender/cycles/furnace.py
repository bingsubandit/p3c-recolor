#!/usr/bin/env python3
"""White furnace of a rough surface on the scattering plastic (CYCLES.md, "Rough surface"): a non-absorbing slab
under a uniform sky of radiance 1 must show 1 from outside and from inside, whatever the surface.

python furnace.py OUT.json [--distribution MULTI_GGX] [--threads N]"""

import argparse
import json
import os
import sys
import tempfile

import numpy as np
import check_scenes as check

ALPHAS, ANGLES, SEEDS, FIRST = (0.1, 0.2, 0.4), (0, 45, 70), 16, 201


def look(scene, where, angle, depth=0.6):
    """The camera, `angle` degrees off the normal: outside looking down, or `depth` mm inside looking up."""
    cam = scene.camera
    a = np.radians(angle)
    cam.data.clip_start = 1e-4
    if where == "out":
        cam.data.ortho_scale = 10.0
        cam.location = (20 * np.sin(a), 0, 20 * np.cos(a))
        cam.rotation_euler = (0, a, 0)
    else:
        cam.data.ortho_scale = 0.3
        cam.location = (-depth * np.tan(a), 0, -depth)
        cam.rotation_euler = (0, np.pi - a, 0)


def slab(alpha, distribution, spp, threads):
    """the test slab with albedo 1, no floor, and the surface asked for."""
    import bpy

    case = dict(kind="slab", depth=1.2, mat=dict(sigma=7.5, albedo=1.0), spp=spp)
    scene = check.cycles_scene(case, threads)
    scene.collection.objects.unlink(bpy.data.objects["floor"])
    glass = next(
        n for n in bpy.data.materials["m"].node_tree.nodes if n.type == "BSDF_GLASS"
    )
    glass.distribution = distribution
    glass.inputs["Roughness"].default_value = float(np.sqrt(alpha))
    return scene, case


def judge(values):
    from scipy.stats import t

    v = np.array(values)
    mean, half = v.mean(), t.ppf(0.975, len(v) - 1) * v.std(ddof=1) / np.sqrt(len(v))
    return float(mean), float(half), bool(abs(mean - 1) + half <= 0.003)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument("--distribution", default="MULTI_GGX")
    ap.add_argument("--threads", type=int, default=0)
    ap.add_argument("--spp", type=int, default=768)
    a = ap.parse_args()
    rows = []
    with tempfile.TemporaryDirectory() as tmp:
        for alpha in ALPHAS:
            scene, case = slab(alpha, a.distribution, a.spp, a.threads)
            for where in ("out", "in"):
                for angle in ANGLES:
                    look(scene, where, angle)
                    values = [
                        float(check.cycles_render(scene, case, FIRST + k, tmp).mean())
                        for k in range(SEEDS)
                    ]
                    mean, half, ok = judge(values)
                    rows.append(
                        dict(alpha=alpha, where=where, angle=angle, values=values)
                    )
                    print(
                        f"F alpha {alpha} {where:3s} {angle:2d} deg {mean:.5f} +-{half:.5f} {'pass' if ok else 'FAIL'}",
                        flush=True,
                    )
                    with open(a.out, "w") as f:
                        json.dump(
                            dict(distribution=a.distribution, spp=a.spp, rows=rows), f
                        )


if __name__ == "__main__":
    sys.exit(main())
