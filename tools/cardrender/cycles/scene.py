#!/usr/bin/env python3
"""Render a scene file of render/scenes with Cycles: the same block, optics, lights and camera that render.py gives
Mitsuba. Runs with `bpy` or inside Blender's own Python.

python scene.py SCENE.json OUT [--scale 8] [--margin 64] [--alpha 0.2] [--samples N] [--batch B] [--device CPU|HIP]

OUT gets linear.npy (float32, linear sRGB, unclipped, no denoiser,
rows top down) over the region = the scene's crop plus `margin` sensor pixels, at `scale` samples per decoded pixel
(scale / 2 per sensor pixel), frame.npy (the whole picture at 8 sensor pixels per pixel, 8 such pixels of border,
lamps at their brightness) and facts.json (camera, focus, seeds, samples). The running sum lets a stopped run go on."""

import argparse
import json
import os
import sys
import tempfile
import time

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
for folder in (HERE, os.path.join(HERE, "..", "render")):
    sys.path.insert(0, folder)

import check  # noqa: E402
import render  # noqa: E402

SENSOR_MM = (
    36.0
)  # any width: the lens length is set to match the fitted focal length in pixels
FRAME_STEP, FRAME_BORDER = (
    8,
    8,
)  # sensor pixels per pixel of the coarse whole frame, and its border


def read_ply(path):
    """The files geometry.write_ply writes."""
    with open(path, "rb") as f:
        data = f.read()
    head = data[: data.index(b"end_header\n") + 11]
    words = head.split()
    nv = int(words[words.index(b"vertex") + 1])
    nf = int(words[words.index(b"face") + 1])
    verts = np.frombuffer(data, "<f4", nv * 3, len(head)).reshape(nv, 3)
    faces = np.frombuffer(data, [("n", "u1"), ("i", "<i4", 3)], nf, len(head) + nv * 12)
    return verts.astype(float), faces["i"].copy()


def device(scene, kind):
    """CPU, or the AMD card through HIP; raises if there is none Cycles can use."""
    import bpy

    if kind == "CPU":
        scene.cycles.device = "CPU"
        return ["CPU"]
    if "cycles" not in bpy.context.preferences.addons:
        import addon_utils

        addon_utils.enable("cycles")
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = kind
    prefs.get_devices()
    cards = [d for d in prefs.devices if d.type == kind]
    if not cards:
        raise RuntimeError(
            f"Blender finds no graphics card it can use through {kind} on this computer."
        )
    for d in prefs.devices:
        d.use = d.type == kind
    scene.cycles.device = "GPU"
    return [d.name for d in cards]


def add_mesh(scene, name, verts, faces, materials, index=None):
    import bpy

    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(np.asarray(verts).tolist(), [], np.asarray(faces).tolist())
    for m in materials:
        mesh.materials.append(m)
    if index is not None:
        mesh.polygons.foreach_set("material_index", np.asarray(index, "i4"))
    assert not mesh.validate(), f"{name}: the mesh had to be repaired"
    scene.collection.objects.link(bpy.data.objects.new(name, mesh))


def surface_material(name, shader):
    """A material with one surface shader; `shader(nodes)` makes it."""
    import bpy

    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes = m.node_tree.nodes
    nodes.clear()
    out = nodes.new("ShaderNodeOutputMaterial")
    m.node_tree.links.new(shader(nodes).outputs[0], out.inputs["Surface"])
    return m


def volume(material, box, cells, mats):
    """The plastic inside: homogeneous, or read by place (x, z) from two images of absorption and scattering."""
    import bpy

    nodes, links = material.node_tree.nodes, material.node_tree.links
    out = next(n for n in nodes if n.type == "OUTPUT_MATERIAL")
    v = nodes.new("ShaderNodeVolumeCoefficients")
    v.inputs["Anisotropy"].default_value = 0.0
    sigma = np.array([m["sigma_t"] for m in mats], "f4")
    albedo = np.array([m["albedo"] for m in mats], "f4")
    parts = dict(absorb=sigma * (1 - albedo), scatter=sigma * albedo)
    sockets = dict(absorb="Absorption Coefficients", scatter="Scatter Coefficients")
    used = np.unique(cells)
    if len(used) == 1:
        for key, value in parts.items():
            v.inputs[sockets[key]].default_value = tuple(
                float(x) for x in value[used[0]]
            )
    else:
        x0, x1, _, _, z0, z1 = box
        coord = nodes.new("ShaderNodeTexCoord")
        place = nodes.new("ShaderNodeVectorMath")
        place.operation = "MULTIPLY_ADD"
        split = nodes.new("ShaderNodeSeparateXYZ")
        links.new(coord.outputs["Object"], split.inputs[0])
        join = nodes.new("ShaderNodeCombineXYZ")
        links.new(split.outputs["X"], join.inputs["X"])
        links.new(split.outputs["Z"], join.inputs["Y"])
        links.new(join.outputs[0], place.inputs[0])
        place.inputs[1].default_value = (1 / (x1 - x0), 1 / (z1 - z0), 0)
        place.inputs[2].default_value = (-x0 / (x1 - x0), -z0 / (z1 - z0), 0)
        nz, nx = cells.shape
        for key, value in parts.items():
            image = bpy.data.images.new(
                key, nx, nz, alpha=True, float_buffer=True, is_data=True
            )
            pixels = np.ones((nz, nx, 4), "f4")
            pixels[..., :3] = value[cells]
            image.pixels.foreach_set(pixels.ravel())
            image.pack()
            tex = nodes.new("ShaderNodeTexImage")
            tex.image, tex.interpolation, tex.extension = image, "Closest", "EXTEND"
            links.new(place.outputs[0], tex.inputs["Vector"])
            links.new(tex.outputs["Color"], v.inputs[sockets[key]])
    links.new(v.outputs[0], out.inputs["Volume"])


def build(spec, alpha, tmp, threads=0):
    """The Blender scene, without the film."""
    import bpy

    base = dict(kind="slab", depth=1.0, mat=dict(sigma=1.0, albedo=0.5), spp=1)
    scene = check.cycles_scene(base, threads)
    for ob in list(scene.collection.objects):
        if ob.type != "CAMERA":
            bpy.data.objects.remove(ob)
    scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.0

    def glass(nodes):
        g = nodes.new("ShaderNodeBsdfGlass")
        g.distribution = "MULTI_GGX"
        g.inputs["Roughness"].default_value = float(np.sqrt(alpha))
        g.inputs["IOR"].default_value = render.N_REFR
        return g

    def matt(value):
        def make(nodes):
            d = nodes.new("ShaderNodeBsdfDiffuse")
            d.inputs["Color"].default_value = (value, value, value, 1)
            return d

        return make

    for part in render.build(spec, tmp):
        i, block = part["index"], part["block"]
        shell, dark = surface_material(f"glass{i}", glass), surface_material(
            f"dark{i}", matt(0.0)
        )
        for m in (shell, dark):
            volume(m, block["box"], part["grid"], spec["materials"])
        verts, faces, index, n = [], [], [], 0
        for name, slot, flip in (
            ("shell", 0, False),
            ("dark", 1, False),
            ("cavity", 0, False),
        ):
            path = os.path.join(tmp, f"{name}{i}.ply")
            if not os.path.exists(path):
                continue
            v, f = read_ply(path)
            verts.append(v)
            faces.append((f[:, ::-1] if flip else f) + n)
            index.append(np.full(len(f), slot))
            n += len(v)
        add_mesh(
            scene,
            f"block{i}",
            np.concatenate(verts),
            np.concatenate(faces),
            [shell, dark],
            np.concatenate(index),
        )

    def quad(q):
        c, a, b = (np.array(q[k], float) for k in ("centre", "a", "b"))
        return [c - a - b, c + a - b, c + a + b, c - a + b], [[0, 1, 2, 3]]

    for i, q in enumerate(spec.get("sheets", [])):
        v, f = quad(q)
        # just under the block that stands on it, so that the two faces are not one
        v = [p - np.array([0, 0, 0.002]) if i == 0 else p for p in v]
        add_mesh(
            scene, f"sheet{i}", v, f, [surface_material(f"sheet{i}", matt(q["albedo"]))]
        )
    for i, q in enumerate(spec["lights"]):
        if not any(q["radiance"]):
            continue

        def glow(nodes, colour=q["radiance"]):
            e = nodes.new("ShaderNodeEmission")
            e.inputs["Color"].default_value = (*colour, 1)
            e.inputs["Strength"].default_value = 1.0
            return e

        add_mesh(scene, f"light{i}", *quad(q), [surface_material(f"light{i}", glow)])
    scene.cycles.filter_width = 1.0
    scene.view_settings.view_transform = "Raw"
    return scene


def film(scene, spec, width, height, f, region=None):
    """Camera of the scene file on a picture of width x height pixels and focal length f pixels; `region` = (x0, y0,
    w, h) renders only that part (rows from the top)."""
    import mathutils

    cam = spec["camera"]
    right, down, ahead = (np.array(v, float) for v in cam["rows"])
    obj = scene.camera
    data = obj.data
    data.type = "PERSP"
    m = np.eye(4)
    m[:3, 0], m[:3, 1], m[:3, 2], m[:3, 3] = right, -down, -ahead, cam["eye"]
    obj.matrix_world = mathutils.Matrix(m.tolist())
    data.sensor_width, data.sensor_fit = SENSOR_MM, "HORIZONTAL"
    data.lens = f * SENSOR_MM / width
    data.clip_start, data.clip_end = 1.0, 1e5
    data.dof.use_dof = True
    data.dof.focus_distance = float(cam["focus"])
    # Cycles: aperture radius = lens / 1000 / (2 f-stop), in scene units (1 unit = 1 mm here)
    data.dof.aperture_fstop = data.lens * 1e-3 / (2 * cam["aperture_radius"])
    r = scene.render
    r.resolution_x, r.resolution_y, r.resolution_percentage = width, height, 100
    r.use_border = r.use_crop_to_border = region is not None
    if region is not None:
        x0, y0, w, h = region
        r.border_min_x, r.border_max_x = x0 / width, (x0 + w) / width
        r.border_min_y, r.border_max_y = 1 - (y0 + h) / height, 1 - y0 / height


def shot(scene, seed, samples, tmp):
    """One render as (rows from the top, columns, 3)."""
    import bpy

    scene.cycles.seed, scene.cycles.samples = seed, samples
    scene.render.filepath = os.path.join(tmp, "r.exr")
    scene.render.image_settings.color_mode = "RGB"
    bpy.ops.render.render(write_still=True)
    image = bpy.data.images.load(scene.render.filepath)
    w, h = image.size
    pixels = np.empty(w * h * image.channels, "f4")
    image.pixels.foreach_get(pixels)
    out = pixels.reshape(h, w, image.channels)[::-1, :, :3].copy()
    bpy.data.images.remove(image)
    return out


def region_of(cam, scale, margin):
    """The crop plus `margin` sensor pixels, on the grid of `scale` samples per decoded pixel (2 sensor pixels)."""
    x, y, w, h = cam["crop"]
    m = margin // 2
    x0, y0 = max(x - m, 0), max(y - m, 0)
    x1, y1 = min(x + w + m, cam["width"]), min(y + h + m, cam["height"])
    return (x0 * scale, y0 * scale, (x1 - x0) * scale, (y1 - y0) * scale)


# The fine roughness of the printed surface is not measured: an input with this range (GGX alpha), never one value.
# The layer lines and top lines are geometry; only what is finer than them is this number. Never set it by look.
ALPHA_RANGE = (0.1, 0.4)


def draw_alpha(seed):
    """The roughness of the scene drawn with `seed`."""
    return float(np.random.default_rng(seed).uniform(*ALPHA_RANGE))


def save(path, array):
    np.save(path + ".part.npy", array.astype("f4"))
    os.replace(path + ".part.npy", path)


def run(
    spec,
    out,
    scale=8,
    margin=64,
    alpha=None,
    samples=128,
    batch=16,
    kind="CPU",
    threads=0,
    log=print,
    work=None,
    first=0,
):
    """Region in batches, then the coarse frame. The running sum is kept in `work` (default `out`). Without `alpha`
    the roughness is drawn from its range with the scene's name as seed. Returns the facts."""
    if alpha is None:
        alpha = draw_alpha(list(spec["name"].encode()))
    work = work or out
    os.makedirs(out, exist_ok=True)
    os.makedirs(work, exist_ok=True)
    cam = spec["camera"]
    region = region_of(cam, scale, margin)
    batches = -(-samples // batch)
    with tempfile.TemporaryDirectory() as tmp:
        scene = build(spec, alpha, tmp, threads)
        cards = device(scene, kind)
        film(
            scene,
            spec,
            cam["width"] * scale,
            cam["height"] * scale,
            cam["f"] * scale,
            region,
        )
        kept = sorted(
            int(n[3:-4])
            for n in os.listdir(work)
            if n.startswith("sum") and n.endswith(".npy") and "part" not in n
        )
        done = kept[-1] if kept else 0
        total = np.load(os.path.join(work, f"sum{done}.npy")) if done else 0.0
        start = time.time()
        for b in range(done, batches):
            total = total + shot(scene, 1 + first + b, batch, tmp).astype(float)
            path = os.path.join(work, f"sum{b + 1}.npy")
            np.save(path + ".part.npy", total)
            os.replace(path + ".part.npy", path)
            if b + 1 == batches // 2:  # to tell the render's own noise (render/to_chain.py)
                save(os.path.join(out, "half.npy"), total / (b + 1))
            if b:
                old = os.path.join(work, f"sum{b}.npy")
                if os.path.exists(old):
                    os.remove(old)
            left = (time.time() - start) / (b + 1 - done) * (batches - b - 1)
            log(f"part {b + 1} of {batches}, about {left / 60:.0f} minutes left")
        save(os.path.join(out, "linear.npy"), total / max(batches, done))
        # the whole picture, coarse, for the glare: 8 sensor pixels = 4 decoded pixels
        k = FRAME_STEP // 2
        fw, fh = (
            cam["width"] // k + 2 * FRAME_BORDER,
            cam["height"] // k + 2 * FRAME_BORDER,
        )
        film(scene, spec, fw, fh, cam["f"] / k)
        save(os.path.join(out, "frame.npy"), shot(scene, 1, 256, tmp))
    facts = dict(
        scale=scale,
        region_decoded=[v / scale for v in region],
        margin_sensor_px=margin,
        samples_per_pixel=max(batches, done) * batch,
        half_samples=batches // 2 * batch,
        seeds=list(range(1 + first, first + max(batches, done) + 1)),
        alpha=alpha,
        alpha_range=list(ALPHA_RANGE),
        camera=cam,
        device=cards,
    )
    with open(os.path.join(out, "facts.json"), "w") as f:
        json.dump(facts, f, indent=1)
    return facts


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("scene")
    ap.add_argument("out")
    ap.add_argument("--scale", type=int, default=8)
    ap.add_argument("--margin", type=int, default=64)
    ap.add_argument("--alpha", type=float)
    ap.add_argument("--samples", type=int, default=128)
    ap.add_argument("--batch", type=int, default=16)
    ap.add_argument("--device", default="CPU")
    ap.add_argument("--threads", type=int, default=0)
    ap.add_argument("--first", type=int, default=0, help="batches rendered elsewhere")
    a = ap.parse_args()
    with open(a.scene) as f:
        spec = json.load(f)
    run(
        spec,
        a.out,
        a.scale,
        a.margin,
        a.alpha,
        a.samples,
        a.batch,
        a.device,
        a.threads,
        lambda s: print(s, flush=True),
        first=a.first,
    )


if __name__ == "__main__":
    sys.exit(main())
