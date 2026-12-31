#!/usr/bin/env python3
"""One render of one scene: one picture per light group of the whole photo as the app decodes it (2016 x 1512), for
card DETECTION only.

python views.py SCENE OUT [--samples N] [--seed K] [--keep | --denoised] [--scale S] [--device CPU|HIP]

SCENE: line (the easy scene), confirm, or STRATUM:INDEX of draw.py. OUT gets groups.npz (float16, one array per light group,
raw (with --keep also guides.npz: the render's own guides and those of an opaque-shell pass), or denoised with
--denoised, which erases the layer lines) and facts.json (the draw, camera, truth, seconds). Backgrounds are fetched (assets.py)."""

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
import render  # noqa: E402
import scene as sc  # noqa: E402

LUMA = np.array([0.2126, 0.7152, 0.0722], "f4")


def scene_of(name):
    if name == "line":
        return draws.line_scene()
    if name == "confirm":  # straight on as `line`, another draw of light and colours
        return draws.line_scene("d0-confirm", "confirm")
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


def read_exr(path):
    """{channel name: (rows, columns)} of every part. With the OpenEXR package, or with the OpenImageIO that a Blender
    copy carries."""
    try:
        import OpenEXR
    except ImportError:
        return read_exr_oiio(path)
    with OpenEXR.File(path, separate_channels=True) as f:
        return {
            k: v.pixels for i in range(len(f.parts)) for k, v in f.channels(i).items()
        }


def read_exr_oiio(path):
    import OpenImageIO as oiio

    source = oiio.ImageInput.open(path)
    if source is None:
        raise RuntimeError(oiio.geterror())
    out, part = {}, 0
    while source.seek_subimage(part, 0):
        names = source.spec().channelnames
        pixels = source.read_image(part, 0, 0, len(names), oiio.FLOAT)
        if pixels is None:
            raise RuntimeError(source.geterror())
        out.update({name: pixels[..., i] for i, name in enumerate(names)})
        part += 1
    source.close()
    return out


def prepare(draw, spec, tmp, folder=None, guiding=True, kind="CPU"):
    """The Blender scene of a draw: card, things around it, room picture, lamps, one light group each. `folder` holds
    the backgrounds (fetched if missing); `kind` is the device (scene.device)."""
    import bpy

    folder = folder or os.path.join(tmp, "assets")
    for q in spec["lights"]:
        q["radiance"] = [1.0] * 3
    blender = sc.build(spec, spec["alpha"], tmp)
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
    blender.cycles.use_guiding = guiding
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
    sc.device(blender, kind)
    return blender


def shoot(blender, spec, tmp, samples, seed, scale=1, region=None):
    """One render; returns get(pass name, channel letters) -> (rows, columns, 3)."""
    import bpy

    cam = spec["camera"]
    width, height = int(cam["width"] * scale), int(cam["height"] * scale)
    sc.film(blender, spec, width, height, cam["f"] * scale, region)
    blender.cycles.seed, blender.cycles.samples = seed, samples
    blender.render.filepath = os.path.join(tmp, "shot.exr")
    bpy.ops.render.render(write_still=True)
    channels = read_exr(blender.render.filepath)

    def get(part, names="RGB"):
        return np.stack([channels[f"ViewLayer.{part}.{c}"] for c in names], -1)

    return get


def opaque_shell(blender, spec):
    """The card's blocks made opaque and matt for a second pass that renders only the denoiser's guides: the glass shell
    over the scattering plastic gives no albedo of the plastic behind it, so the guides of the light's render carry no
    edge between its colours. The colour of a cell is the diffuse reflectance of a thick layer of its single scattering
    albedo w, (1 - sqrt(1 - w)) / (1 + sqrt(1 - w)) (two-stream). Nothing of this pass enters a picture's light."""
    import bpy

    albedo = np.array([m["albedo"] for m in spec["materials"]])
    root = np.sqrt(1 - np.clip(albedo, 0, 1))
    reflectance = ((1 - root) / (1 + root)).astype("f4")
    for part in render.build(spec, tempfile.mkdtemp()):
        i, block = part["index"], part["block"]
        cells = part["grid"]
        x0, x1, _, _, z0, z1 = block["box"]
        nz, nx = cells.shape
        image = bpy.data.images.new(
            f"guide{i}", nx, nz, alpha=True, float_buffer=True, is_data=True
        )
        pixels = np.ones((nz, nx, 4), "f4")
        pixels[..., :3] = reflectance[cells]
        image.pixels.foreach_set(pixels.ravel())
        image.pack()
        for name in (f"glass{i}", f"dark{i}"):
            nodes = bpy.data.materials[name].node_tree.nodes
            links = bpy.data.materials[name].node_tree.links
            out = next(n for n in nodes if n.type == "OUTPUT_MATERIAL")
            for link in list(out.inputs["Volume"].links):
                links.remove(link)
            matt = nodes.new("ShaderNodeBsdfDiffuse")
            where = nodes.new("ShaderNodeTexCoord")
            split = nodes.new("ShaderNodeSeparateXYZ")
            join = nodes.new("ShaderNodeCombineXYZ")
            place = nodes.new("ShaderNodeVectorMath")
            place.operation = "MULTIPLY_ADD"
            place.inputs[1].default_value = (1 / (x1 - x0), 1 / (z1 - z0), 0)
            place.inputs[2].default_value = (-x0 / (x1 - x0), -z0 / (z1 - z0), 0)
            tex = nodes.new("ShaderNodeTexImage")
            tex.image, tex.interpolation, tex.extension = image, "Closest", "EXTEND"
            links.new(where.outputs["Object"], split.inputs[0])
            links.new(split.outputs["X"], join.inputs["X"])
            links.new(split.outputs["Z"], join.inputs["Y"])
            links.new(join.outputs[0], place.inputs[0])
            links.new(place.outputs[0], tex.inputs["Vector"])
            links.new(tex.outputs["Color"], matt.inputs["Color"])
            links.new(matt.outputs[0], out.inputs["Surface"])


# detection renders: raw, at the sensor's own width and height (--scale 2), a quarter of the 24 samples of a half-size
# render, so as many paths
SCALE, SAMPLES = 2, 6
GUIDE_SAMPLES = (
    64
)  # of the guide pass: antialiasing and the lens only, no light transport


def guides(get):
    return get("Denoising Albedo"), get("Denoising Normal", "XYZ")


def run(
    name,
    out,
    samples=SAMPLES,
    seed=0,
    keep=False,
    scale=SCALE,
    kind="CPU",
    denoised=False,
):
    draw = scene_of(name)
    spec = stage.spec(draw)
    os.makedirs(out, exist_ok=True)
    cam = spec["camera"]
    seconds = {}
    with tempfile.TemporaryDirectory() as tmp:
        start = time.time()
        blender = prepare(draw, spec, tmp, kind=kind)
        seconds["build"] = time.time() - start
        start = time.time()
        get = shoot(blender, spec, tmp, samples, draw["seed"] + seed, scale)
        seconds["render"] = time.time() - start
        groups = {g: get(f"Combined_{g}") for g in stage.GROUPS}
        shell = guides(get)
        if keep:
            start = time.time()
            opaque_shell(blender, spec)
            # twice, with other seeds: what differs between them is the guides' noise
            solid, again = (
                guides(shoot(blender, spec, tmp, GUIDE_SAMPLES, k, scale))
                for k in (draw["seed"], draw["seed"] + 1)
            )
            seconds["guides"] = time.time() - start
    if keep:  # the raw render and both guides, for denoise.py variants offline
        np.savez_compressed(
            os.path.join(out, "guides.npz"),
            albedo_shell=shell[0].astype("f2"),
            normal_shell=shell[1].astype("f2"),
            albedo=solid[0].astype("f2"),
            normal=solid[1].astype("f2"),
            albedo_again=again[0].astype("f2"),
            normal_again=again[1].astype("f2"),
        )
    elif denoised:
        denoiser = denoise.Denoiser()
        start = time.time()
        groups = {g: denoiser(v, *shell) for g, v in groups.items()}
        seconds["denoise"] = time.time() - start
    np.savez_compressed(
        os.path.join(out, "groups.npz"),
        **{g: v.astype("f2") for g, v in groups.items()},
    )
    facts = dict(
        draw=draw,
        samples=samples,
        seed=seed,
        denoised=denoised and not keep,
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
    ap.add_argument("--samples", type=int, default=SAMPLES)
    ap.add_argument("--seed", type=int, default=0)
    kept = ap.add_mutually_exclusive_group()
    kept.add_argument("--keep", action="store_true", help="also both guides")
    kept.add_argument("--denoised", action="store_true", help="erases the layer lines")
    ap.add_argument("--scale", type=float, default=SCALE)
    ap.add_argument("--device", default="CPU")
    a = ap.parse_args()
    run(a.scene, a.out, a.samples, a.seed, a.keep, a.scale, a.device, a.denoised)


if __name__ == "__main__":
    main()
