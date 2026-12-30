#!/usr/bin/env python3
"""One picture per lamp of a scene, each per unit of that lamp's radiance (Cycles light groups). Any lamp brightness and colour is
then a weighted sum of them: light adds.

python basis.py SCENE.json OUT --alpha A [--samples N] [--frame-samples N] [--frame-step K]

OUT gets crop.npy (lamps, rows, columns, 3; the camera's crop), frame.npy (the whole picture at 1/K of its width,
no crop; no crop.npy with --samples 0) and facts.json (alpha, camera, step, the scene's own lamp radiances)."""

import argparse
import json
import os
import sys
import tempfile
import time

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, "..", "render")]
import scene as sc  # noqa: E402


def run(
    spec,
    out,
    alpha,
    samples=256,
    frame_samples=128,
    step=4,
    threads=4,
    unit=None,
    halves=False,
    tree=False,
    guiding=False,
    seed=2,
):
    import bpy
    import OpenEXR

    real = [q["radiance"] for q in spec["lights"]]
    # the radiance each lamp is rendered at, divided out again: the renderer spends its samples by the light a lamp
    # gives, so a lamp far weaker than the others comes out as noise
    unit = np.ones(len(real)) if unit is None else np.asarray(unit, float)
    for q, v in zip(spec["lights"], unit):
        q["radiance"] = [float(v)] * 3
    os.makedirs(out, exist_ok=True)
    cam = spec["camera"]
    with tempfile.TemporaryDirectory() as tmp:
        scene = sc.build(spec, alpha, tmp, threads)
        # both unbiased: which lamp a path asks, and where it goes next. The engine checks ran without them.
        scene.cycles.use_light_tree = tree
        scene.cycles.use_guiding = guiding
        layer = scene.view_layers[0]
        for i in range(len(real)):
            layer.lightgroups.add(name=f"L{i}")
            bpy.data.objects[f"light{i}"].lightgroup = f"L{i}"
        image = scene.render.image_settings
        if hasattr(image, "media_type"):
            image.media_type = "MULTI_LAYER_IMAGE"
        image.file_format, image.color_depth = "OPEN_EXR_MULTILAYER", "32"

        def shoot(name, count, seed):
            start = time.time()
            scene.cycles.seed, scene.cycles.samples = seed, count
            scene.render.filepath = os.path.join(tmp, name + ".exr")
            bpy.ops.render.render(write_still=True)
            with OpenEXR.File(scene.render.filepath, separate_channels=True) as f:
                channels = {
                    k: v.pixels
                    for i in range(len(f.parts))
                    for k, v in f.channels(i).items()
                }

            def get(part):
                return np.stack([channels[f"ViewLayer.{part}.{c}"] for c in "RGB"], -1)

            stack = np.stack([get(f"Combined_L{i}") for i in range(len(real))])
            share = float(stack.sum() / get("Combined").sum())
            print(
                name,
                stack.shape,
                f"sum of lamps / whole {share:.4f}, {time.time() - start:.0f} s",
                flush=True,
            )
            np.save(
                os.path.join(out, name + ".npy"),
                (stack / unit[:, None, None, None]).astype("f4"),
            )

        if samples:
            sc.film(
                scene, spec, cam["width"], cam["height"], cam["f"], tuple(cam["crop"])
            )
            shoot("crop", samples, 1)
        sc.film(
            scene, spec, cam["width"] // step, cam["height"] // step, cam["f"] / step
        )
        shoot("frame", frame_samples, seed)
        if halves:  # the same again with other samples, to tell the render's own noise
            shoot("frame2", frame_samples, seed + 1)
    facts = dict(alpha=alpha, camera=cam, step=step, radiance=real)
    with open(os.path.join(out, "facts.json"), "w") as f:
        json.dump(facts, f)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("scene")
    ap.add_argument("out")
    ap.add_argument("--alpha", type=float, required=True)
    ap.add_argument("--samples", type=int, default=256)
    ap.add_argument("--frame-samples", type=int, default=128)
    ap.add_argument("--frame-step", type=int, default=4)
    a = ap.parse_args()
    with open(a.scene) as f:
        spec = json.load(f)
    run(spec, a.out, a.alpha, a.samples, a.frame_samples, a.frame_step)


if __name__ == "__main__":
    main()
