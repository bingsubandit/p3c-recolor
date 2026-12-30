#!/usr/bin/env python3
"""One render of one scene: one picture per light group of the whole photo as the app decodes it (2016 x 1512), for
card DETECTION only.

python views.py SCENE OUT [--samples N] [--seed K] [--raw] [--scale S]

SCENE: line (the easy scene), or STRATUM:INDEX of draw.py. OUT gets groups.npz (float16, one array per light group,
denoised unless --raw) and facts.json (the draw, camera, truth, seconds). Backgrounds are fetched (assets.py)."""

import argparse
import json
import os
import sys
import tempfile
import time

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import assets  # noqa: E402
import denoise  # noqa: E402
import draw as draws  # noqa: E402
import stage  # noqa: E402

import lightfit  # noqa: E402
import scene as sc  # noqa: E402

LUMA = np.array([0.2126, 0.7152, 0.0722], "f4")


def scene_of(name):
    if name == "line":
        return draws.line_scene()
    stratum, index = name.split(":")
    return draws.scene(stratum, int(index))


def irradiance(picture, turn):
    """Light on the card's face (facing -y) from the upper half of an environment picture (rows from the bottom,
    Blender's equirectangular layout), turned by `turn` degrees about the vertical."""
    h, w = picture.shape[:2]
    up = ((np.arange(h) + 0.5) / h - 0.5) * np.pi
    round_ = (0.5 - (np.arange(w) + 0.5) / w) * 2 * np.pi - np.radians(turn)
    facing = np.maximum(-np.sin(round_)[None] * np.cos(up)[:, None], 0)
    solid = np.cos(up)[:, None] * (np.pi / h) * (2 * np.pi / w)
    return float((picture[..., :3] @ LUMA * facing * solid)[up > 0].sum())


def world(scene, path, turn):
    """The room picture as the world's light, in its own light group; returns its light on the card's face."""
    import bpy

    image = bpy.data.images.load(path)
    w, h = image.size
    pixels = np.empty(w * h * 4, "f4")
    image.pixels.foreach_get(pixels)
    nodes, links = scene.world.node_tree.nodes, scene.world.node_tree.links
    where = nodes.new("ShaderNodeTexCoord")
    turned = nodes.new("ShaderNodeMapping")
    turned.inputs["Rotation"].default_value = (0, 0, np.radians(turn))
    around = nodes.new("ShaderNodeTexEnvironment")
    around.image = image
    back = nodes["Background"]
    back.inputs["Strength"].default_value = 1.0
    links.new(where.outputs["Generated"], turned.inputs["Vector"])
    links.new(turned.outputs["Vector"], around.inputs["Vector"])
    links.new(around.outputs["Color"], back.inputs["Color"])
    scene.world.lightgroup = "world"
    return irradiance(pixels.reshape(h, w, 4), turn)


def add_surroundings(blender, draw, folder):
    import bpy

    for i, part in enumerate(stage.surroundings(draw)):

        def matt(nodes, part=part):
            d = nodes.new("ShaderNodeBsdfDiffuse")
            if "texture" in part:
                links = d.id_data.links
                where = nodes.new("ShaderNodeTexCoord")
                size = nodes.new("ShaderNodeMapping")
                size.inputs["Scale"].default_value = (1 / part["tile"],) * 3
                image = nodes.new("ShaderNodeTexImage")
                path = assets.fetch(part["texture"], folder)
                image.image = bpy.data.images.load(path, check_existing=True)
                image.projection = "BOX"
                links.new(where.outputs["Object"], size.inputs["Vector"])
                links.new(size.outputs["Vector"], image.inputs["Vector"])
                links.new(image.outputs["Color"], d.inputs["Color"])
            else:
                d.inputs["Color"].default_value = (*part["colour"], 1)
            return d

        name = f"around{i}"
        material = sc.surface_material(name, matt)
        sc.add_mesh(blender, name, part["verts"], part["faces"], [material])
        if part.get("hidden"):
            bpy.data.objects[name].visible_camera = False


def run(name, out, samples, seed=0, raw=False, scale=1):
    import bpy
    import OpenEXR

    draw = scene_of(name)
    spec = stage.spec(draw)
    os.makedirs(out, exist_ok=True)
    cam = spec["camera"]
    seconds = {}
    with tempfile.TemporaryDirectory() as tmp:
        start = time.time()
        folder = os.path.join(tmp, "assets")
        for q in spec["lights"]:
            q["radiance"] = [1.0] * 3
        blender = sc.build(spec, stage.ALPHA, tmp)
        light = world(blender, assets.fetch(draw["hdri"], folder), draw["hdri_turn"])
        # each lamp alone is as bright on the card's face as the room picture
        for i, q in enumerate(spec["lights"]):
            shape = {k: np.array(q[k]) for k in ("centre", "a", "b")}
            per = lightfit.transfer(stage.TARGET[None], [shape], [], (0, -1, 0), 1.0)
            value = light / (np.pi * max(float(per[0, 0]), 1e-9))
            node = bpy.data.materials[f"light{i}"].node_tree.nodes["Emission"]
            node.inputs["Strength"].default_value = value
            bpy.data.objects[f"light{i}"].lightgroup = q["group"]
            bpy.data.objects[f"light{i}"].visible_camera = False
        add_surroundings(blender, draw, folder)
        blender.cycles.use_light_tree = True
        blender.cycles.use_guiding = True
        blender.cycles.pixel_filter_type = "BOX"
        blender.cycles.filter_width = 1.0
        blender.cycles.use_adaptive_sampling = False
        layer = blender.view_layers[0]
        layer.cycles.denoising_store_passes = True
        for group in stage.GROUPS:
            layer.lightgroups.add(name=group)
        image = blender.render.image_settings
        if hasattr(image, "media_type"):
            image.media_type = "MULTI_LAYER_IMAGE"
        image.file_format, image.color_depth = "OPEN_EXR_MULTILAYER", "32"
        seconds["build"] = time.time() - start

        start = time.time()
        width, height = int(cam["width"] * scale), int(cam["height"] * scale)
        sc.film(blender, spec, width, height, cam["f"] * scale)
        blender.cycles.seed, blender.cycles.samples = draw["seed"] + seed, samples
        blender.render.filepath = os.path.join(tmp, "shot.exr")
        bpy.ops.render.render(write_still=True)
        with OpenEXR.File(blender.render.filepath, separate_channels=True) as f:
            channels = {
                k: v.pixels
                for i in range(len(f.parts))
                for k, v in f.channels(i).items()
            }
        seconds["render"] = time.time() - start

        def get(part, names="RGB"):
            return np.stack([channels[f"ViewLayer.{part}.{c}"] for c in names], -1)

        groups = {g: get(f"Combined_{g}") for g in stage.GROUPS}
        if not raw:
            albedo, normal = get("Denoising Albedo"), get("Denoising Normal", "XYZ")
            denoiser = denoise.Denoiser()
            start = time.time()
            groups = {g: denoiser(v, albedo, normal) for g, v in groups.items()}
            seconds["denoise"] = time.time() - start
        np.savez_compressed(
            os.path.join(out, "groups.npz"),
            **{g: v.astype("f2") for g, v in groups.items()},
        )
    facts = dict(
        draw=draw,
        samples=samples,
        seed=seed,
        denoised=not raw,
        scale=scale,
        camera=cam,
        truth=spec["truth"],
        seconds=seconds,
        source="rendered",
        use="card detection only; never read for colour",
    )
    with open(os.path.join(out, "facts.json"), "w") as f:
        json.dump(facts, f, indent=1)
    print(json.dumps(seconds))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("scene")
    ap.add_argument("out")
    ap.add_argument("--samples", type=int, default=24)
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--raw", action="store_true")
    ap.add_argument("--scale", type=float, default=1)
    a = ap.parse_args()
    run(a.scene, a.out, a.samples, a.seed, a.raw, a.scale)


if __name__ == "__main__":
    main()
