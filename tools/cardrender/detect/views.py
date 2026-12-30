#!/usr/bin/env python3
"""One view of the detection pilot: one picture per light group of the whole photo at the sensor's 4032 x 3024, each
denoised, for card DETECTION only.

python views.py VIEW OUT [--samples N] [--scale S] [--reference-samples M]

OUT gets groups.npz (float16, one array per light group, denoised) and facts.json (camera, truth, seconds). With
--reference-samples also the test of denoising per group against denoising the sum, on a crop of the card: printed."""

import argparse
import json
import os
import sys
import tempfile
import time

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import denoise  # noqa: E402
import stage as scenes  # noqa: E402

import photos  # noqa: E402
import scene as sc  # noqa: E402

LUMA = np.array([0.2126, 0.7152, 0.0722], "f4")


def add_surroundings(blender, name):
    for i, (verts, faces, colour) in enumerate(scenes.surroundings(name)):

        def matt(nodes, colour=colour):
            d = nodes.new("ShaderNodeBsdfDiffuse")
            d.inputs["Color"].default_value = (*colour, 1)
            return d

        sc.add_mesh(
            blender,
            f"around{i}",
            verts,
            faces,
            [sc.surface_material(f"around{i}", matt)],
        )


def lamp_radiance(spec):
    """The room's lamps at 1, each small lamp as bright on the card as the whole room."""
    return photos.render_radiance(spec["lights"][:48])


def run(name, out, samples, scale=2, reference=0):
    import bpy
    import OpenEXR

    spec = scenes.spec(name)
    radiance = lamp_radiance(spec)
    for q, v in zip(spec["lights"], radiance):
        q["radiance"] = [float(v)] * 3
    os.makedirs(out, exist_ok=True)
    cam = spec["camera"]
    seconds = {}
    with tempfile.TemporaryDirectory() as tmp:
        start = time.time()
        blender = sc.build(spec, scenes.ALPHA, tmp)
        add_surroundings(blender, name)
        blender.cycles.use_light_tree = True
        blender.cycles.use_guiding = True
        blender.cycles.pixel_filter_type = "BOX"
        blender.cycles.filter_width = 1.0
        blender.cycles.use_adaptive_sampling = False
        layer = blender.view_layers[0]
        layer.cycles.denoising_store_passes = True
        for group in scenes.GROUPS:
            layer.lightgroups.add(name=group)
        for i in range(len(spec["lights"])):
            bpy.data.objects[f"light{i}"].lightgroup = scenes.group_of(i)
        image = blender.render.image_settings
        if hasattr(image, "media_type"):
            image.media_type = "MULTI_LAYER_IMAGE"
        image.file_format, image.color_depth = "OPEN_EXR_MULTILAYER", "32"
        width, height = int(cam["width"] * scale), int(cam["height"] * scale)
        seconds["build"] = time.time() - start

        def shoot(count, seed, region=None):
            start = time.time()
            sc.film(blender, spec, width, height, cam["f"] * scale, region)
            blender.cycles.seed, blender.cycles.samples = seed, count
            blender.render.filepath = os.path.join(tmp, "shot.exr")
            bpy.ops.render.render(write_still=True)
            with OpenEXR.File(blender.render.filepath, separate_channels=True) as f:
                channels = {
                    k: v.pixels
                    for i in range(len(f.parts))
                    for k, v in f.channels(i).items()
                }

            def get(part, names="RGB"):
                return np.stack([channels[f"ViewLayer.{part}.{c}"] for c in names], -1)

            groups = {g: get(f"Combined_{g}") for g in scenes.GROUPS}
            aux = get("Denoising Albedo"), get("Denoising Normal", "XYZ")
            return groups, aux, time.time() - start

        groups, (albedo, normal), seconds["render"] = shoot(samples, 1)
        denoiser = denoise.Denoiser()
        start = time.time()
        clean = {g: denoiser(v, albedo, normal) for g, v in groups.items()}
        seconds["denoise"] = time.time() - start
        np.savez_compressed(
            os.path.join(out, "groups.npz"),
            **{g: v.astype("f2") for g, v in clean.items()},
        )
        if reference:
            test_denoising(
                shoot,
                denoiser,
                groups,
                clean,
                (albedo, normal),
                spec,
                scale,
                samples,
                reference,
                seconds,
            )
    facts = dict(
        view=name,
        samples=samples,
        scale=scale,
        camera=cam,
        truth=spec["truth"],
        radiance=radiance.tolist(),
        seconds=seconds,
        use="card detection only; denoised, never read for colour",
    )
    with open(os.path.join(out, "facts.json"), "w") as f:
        json.dump(facts, f, indent=1)
    print(json.dumps(seconds))


def test_denoising(
    shoot, denoiser, noisy, clean, aux, spec, scale, samples, reference, seconds
):
    """On 192 x 96 decoded pixels at the card's left end: for 8 random lightings, the error of (a) each group denoised
    and then summed and (b) the sum denoised, both against a render of `reference` samples."""
    at = (np.array(spec["truth"]["corners"]) + 0.5).mean(0)
    left = (np.array(spec["truth"]["corners"]) + 0.5)[[0, 3]].mean(0)
    w, h = int(192 * scale), int(96 * scale)
    x0 = int(np.clip(left[0] * scale - w // 8, 0, noisy["window"].shape[1] - w))
    y0 = int(np.clip(at[1] * scale - h // 2, 0, noisy["window"].shape[0] - h))
    ref, _, seconds["reference"] = shoot(reference, 1001, (x0, y0, w, h))
    cut = (slice(y0, y0 + h), slice(x0, x0 + w))
    albedo, normal = (a[cut] for a in aux)
    rng = np.random.default_rng(1)
    rows = []
    for _ in range(8):
        weight = {
            g: float(np.exp(rng.uniform(np.log(0.3), np.log(3)))) for g in scenes.GROUPS
        }
        if rng.random() < 0.5:
            weight["window"] *= float(rng.uniform(5, 40))
        total = lambda d, k, weight=weight: sum(
            weight[g] * d[g][k] for g in scenes.GROUPS
        )
        truth = total(ref, ...) @ LUMA
        raw = total(noisy, cut)
        ways = dict(
            none=raw,
            per_group=total(clean, cut),
            after_sum=denoiser(raw, albedo, normal),
        )
        level = float(np.mean(truth))
        row = {}
        for key, value in ways.items():
            error = value @ LUMA - truth
            row[key] = [
                float(np.sqrt(np.mean(error**2)) / level),
                float(np.median(np.abs(error)) / level),
                float(np.mean(error) / level),
            ]
        rows.append(row)
    print(
        "denoising test on the card crop, over 8 lightings: relative rms, median and mean error"
    )
    for key in rows[0]:
        print(
            f"  {key:10s}", np.round(np.median([r[key] for r in rows], 0), 4).tolist()
        )
    print(f"  reference {reference} samples against {samples}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("view", choices=list(scenes.VIEWS))
    ap.add_argument("out")
    ap.add_argument("--samples", type=int, default=32)
    ap.add_argument("--scale", type=int, default=2)
    ap.add_argument("--reference-samples", type=int, default=0)
    a = ap.parse_args()
    run(a.view, a.out, a.samples, a.scale, a.reference_samples)


if __name__ == "__main__":
    main()
