#!/usr/bin/env python3
"""Step 1: the card under even light, with one part switched off at a time (STEPS.md).

python even.py card SCENE.json OUT --surface rough|flat [--alpha A] [--step K] [--samples N]
    the whole card on its foot under a uniform sky of radiance 1, with no lamps, paper or phone; `flat` is flat smooth
    faces in place of the ridged rough ones. OUT/frame.npy is the picture at 1/K of the camera's width.
python even.py slabs SCENE.json OUT [--samples N]
    each of the card's plastics alone, an endless smooth flat slab under the same sky, seen along the normal and at
    the angle the camera sees its patch at. OUT/slabs.json."""

import argparse
import json
import os
import sys
import tempfile
import time

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
for folder in (HERE, os.path.join(HERE, "..", "render"), os.path.join(HERE, "..")):
    sys.path.insert(0, folder)

import card  # noqa: E402
import check  # noqa: E402
import reader  # noqa: E402
import scene as sc  # noqa: E402


def card_render(spec, out, surface, alpha, step, samples, threads):
    spec = dict(spec, lights=[], sheets=[])
    if surface == "flat":
        spec["blocks"] = [dict(b, relief=False) for b in spec["blocks"]]
        alpha = 0.0
    cam = spec["camera"]
    with tempfile.TemporaryDirectory() as tmp:
        scene = sc.build(spec, alpha, tmp, threads)
        scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0
        # the slab has nothing behind it: a black sheet keeps the sky off the card's back
        lay = card.layout()
        black = sc.surface_material("behind", dark)
        y = lay["depth"] + 1
        sc.add_mesh(
            scene,
            "behind",
            [(-500, y, -1.5), (600, y, -1.5), (600, y, 500), (-500, y, 500)],
            [[0, 1, 2, 3]],
            [black],
        )
        sc.film(
            scene, spec, cam["width"] // step, cam["height"] // step, cam["f"] / step
        )
        np.save(os.path.join(out, "frame.npy"), sc.shot(scene, 1, samples, tmp))
    return dict(surface=surface, alpha=alpha, step=step, samples=samples, camera=cam)


def dark(nodes):
    d = nodes.new("ShaderNodeBsdfDiffuse")
    d.inputs["Color"].default_value = (0, 0, 0, 1)
    return d


def views(cam):
    """Angle from the face's normal (radians) under which the camera sees each cell, the white and the black strips."""
    cells, white, black = reader.layout_windows()

    def angle(u, z):
        ray = np.array(cam["eye"]) - [u, 0, z]
        return float(np.arccos(-ray[1] / np.linalg.norm(ray)))

    at = [angle((u0 + u1) / 2, (z0 + z1) / 2) for u0, u1, z0, z1, _ in cells]
    for centres in (white, black):
        at.append(float(np.mean([angle(u, 10) for u in centres])))
    return at


def slab_radiance(mat, depth, theta, samples, threads):
    """One channel of a slab of one plastic, `theta` off its normal."""
    scene = check.cycles_scene(dict(kind="slab", depth=depth, mat=mat, spp=1), threads)
    cam = scene.camera
    cam.location = (0, -200 * np.sin(theta), 200 * np.cos(theta))
    cam.rotation_euler = (theta, 0, 0)
    scene.render.resolution_x = scene.render.resolution_y = 16
    with tempfile.TemporaryDirectory() as tmp:
        return float(sc.shot(scene, 1, samples, tmp).mean())


def slabs(spec, out, samples, threads):
    mats, boxes = card.materials()
    cells = boxes[len(card.layout()["strips"]) :]
    # order: the 16 cells, then the white and the black plastic
    plastics = [mats[b[4]] for b in cells] + [mats[1], mats[0]]
    depth = card.layout()["depth"]
    result = dict(angle=views(spec["camera"]), normal=[], camera=[])
    for i, (sigma, albedo) in enumerate(plastics):
        for key, theta in (("normal", 0.0), ("camera", result["angle"][i])):
            result[key].append(
                [
                    slab_radiance(
                        dict(sigma=float(sigma[c]), albedo=float(albedo[c])),
                        depth,
                        theta,
                        samples,
                        threads,
                    )
                    for c in range(3)
                ]
            )
        print(f"plastic {i + 1} of {len(plastics)}", flush=True)
        with open(os.path.join(out, "slabs.json"), "w") as f:
            json.dump(result, f)
    return dict(samples=samples)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("what", choices=("card", "slabs"))
    ap.add_argument("scene")
    ap.add_argument("out")
    ap.add_argument("--surface", choices=("rough", "flat"), default="rough")
    ap.add_argument("--alpha", type=float, default=0.1)
    ap.add_argument("--step", type=int, default=4)
    ap.add_argument("--samples", type=int, default=512)
    ap.add_argument("--threads", type=int, default=0)
    a = ap.parse_args()
    with open(a.scene) as f:
        spec = json.load(f)
    os.makedirs(a.out, exist_ok=True)
    start = time.time()
    if a.what == "card":
        facts = card_render(
            spec, a.out, a.surface, a.alpha, a.step, a.samples, a.threads
        )
    else:
        facts = slabs(spec, a.out, a.samples, a.threads)
    with open(os.path.join(a.out, "facts.json"), "w") as f:
        json.dump(facts, f)
    print(f"done in {time.time() - start:.0f} s")


if __name__ == "__main__":
    main()
