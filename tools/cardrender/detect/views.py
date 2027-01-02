#!/usr/bin/env python3
"""One render of one scene: one picture per light group, at the sensor's own width and height (the app decodes it to
half, 2016 x 1512), for card DETECTION only.

run(SCENE, OUT) renders a drawn scene; SCENE: line (the easy scene), confirm, or STRATUM:INDEX of draw.py. OUT gets groups.npz (float16, one array per light
group, raw: no denoiser) and facts.json (the draw, camera, truth, seconds). Backgrounds are fetched (assets.py).
The folder for the owner's PC (cycles/pc/run.py) builds and shoots its scenes through the same functions, and the
listed scenes (render.py) too."""

import json
import os
import sys
import tempfile
import time

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import assets  # noqa: E402
import draw as draws  # noqa: E402
import stage  # noqa: E402

import lightfit  # noqa: E402
import scene as sc  # noqa: E402

LUMA = np.array([0.2126, 0.7152, 0.0722], "f4")


# raw, at the sensor's own width and height (twice the app's decoded picture): 6 samples there are as many paths as 24
# at half the size
SCALE, SAMPLES = 2, 6


def scene_of(name):
    if name == "line":
        return draws.line_scene()
    if name == "confirm":  # straight on as `line`, another draw of light and colours
        return draws.line_scene("d0-confirm", "confirm")
    stratum, index = name.split(":")
    return draws.scene(stratum, int(index))


def specification(name):
    """(draw, scene specification) of a named scene: what every renderer of these scenes builds."""
    draw = scene_of(name)
    return draw, stage.spec(draw)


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


def add_surroundings(blender, parts, folder):
    import bpy

    for i, part in enumerate(parts):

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


def prepare(draw, spec, tmp, folder=None, kind="CPU", parts=None):
    """The Blender scene of a draw: card, things around it, room picture, lamps, one light group each. `folder` holds
    the backgrounds (fetched if missing); `kind` is the device (scene.device); `parts` the things around the card
    (stage.surroundings of the draw)."""
    import bpy

    folder = folder or os.path.join(tmp, "assets")
    for q in spec["lights"]:
        q["radiance"] = [1.0] * 3
    blender = sc.build(spec, spec["alpha"], tmp)
    light = world(blender, assets.fetch(draw["hdri"], folder), draw["hdri_turn"])
    # each lamp alone is as bright on the card's face as the room picture
    for i, q in enumerate(spec["lights"]):
        shape = {k: np.array(q[k]) for k in ("centre", "a", "b")}
        # the face of a drawn scene; of a listed one a surface turned to the lamp, as a lamp behind the card or low
        # beside it gives the face next to no light and would be made endlessly bright
        onto = q.get("onto") or (0, -1, 0)
        per = lightfit.transfer(stage.TARGET[None], [shape], [], onto, 1.0)
        value = light / (np.pi * max(float(per[0, 0]), 1e-9))
        node = bpy.data.materials[f"light{i}"].node_tree.nodes["Emission"]
        node.inputs["Strength"].default_value = value
        bpy.data.objects[f"light{i}"].lightgroup = q["group"]
        bpy.data.objects[f"light{i}"].visible_camera = False
    add_surroundings(blender, parts or stage.surroundings(draw), folder)
    blender.cycles.use_light_tree = True
    blender.cycles.pixel_filter_type = "BOX"
    blender.cycles.filter_width = 1.0
    blender.cycles.use_adaptive_sampling = False
    layer = blender.view_layers[0]
    for group in stage.GROUPS:
        layer.lightgroups.add(name=group)
    image = blender.render.image_settings
    if hasattr(image, "media_type"):
        image.media_type = "MULTI_LAYER_IMAGE"
    image.file_format, image.color_depth = "OPEN_EXR_MULTILAYER", "32"
    sc.device(blender, kind)
    return blender


def aimed(region):
    """`region` (x0, y0, w, h in whole pixels, rows from the top) as scene.film has to get it for Blender to render just
    those pixels. Blender keeps each edge of a border as a single-precision fraction of the picture, multiplies it back
    and cuts off to whole pixels, so an edge given on a pixel boundary can land a pixel off. Given in the middle of the
    pixel that starts at it, an edge is cut back exactly: the rounding is far below half a pixel. At the picture's own
    far edges the middle lies outside, and the fraction is held to 0..1."""
    x0, y0, w, h = region
    return x0 + 0.5, y0 - 0.5, w, h


def shoot(blender, spec, tmp, samples, seed, scale=SCALE, region=None):
    """One render; returns get(pass name) -> (rows, columns, RGB). `region` = (x0, y0, w, h) renders only those pixels
    (rows from the top)."""
    import bpy

    cam = spec["camera"]
    width, height = int(cam["width"] * scale), int(cam["height"] * scale)
    sc.film(blender, spec, width, height, cam["f"] * scale, region and aimed(region))
    blender.cycles.seed, blender.cycles.samples = seed, samples
    blender.render.filepath = os.path.join(tmp, "shot.exr")
    bpy.ops.render.render(write_still=True)
    channels = read_exr(blender.render.filepath)
    if region:
        got, asked = next(iter(channels.values())).shape, (region[3], region[2])
        if got != asked:
            raise ValueError(f"Blender rendered {got} for a region of {asked}")

    def get(part):
        return np.stack([channels[f"ViewLayer.{part}.{c}"] for c in "RGB"], -1)

    return get


def facts_of(draw, spec, samples, seed, scale, seconds):
    """facts.json of a render, as every reader of one takes it."""
    return dict(
        draw=draw,
        samples=samples,
        seed=seed,
        scale=scale,
        camera=spec["camera"],
        truth=spec["truth"],
        seconds=seconds,
        source="rendered",
        use="card detection only; never read for colour",
    )


def run(name, out, samples=SAMPLES, seed=0, kind="CPU"):
    draw, spec = specification(name)
    os.makedirs(out, exist_ok=True)
    seconds = {}
    with tempfile.TemporaryDirectory() as tmp:
        start = time.time()
        blender = prepare(draw, spec, tmp, kind=kind)
        seconds["build"] = time.time() - start
        start = time.time()
        get = shoot(blender, spec, tmp, samples, draw["seed"] + seed)
        seconds["render"] = time.time() - start
        groups = {g: get(f"Combined_{g}") for g in stage.GROUPS}
    np.savez_compressed(
        os.path.join(out, "groups.npz"),
        **{g: v.astype("f2") for g, v in groups.items()},
    )
    with open(os.path.join(out, "facts.json"), "w") as f:
        facts = facts_of(draw, spec, samples, seed, SCALE, seconds)
        json.dump(facts, f, indent=1)
    print(json.dumps(seconds))
