#!/usr/bin/env python3
"""The finite tiles of cases.json (s3c_finite_check.sim.ts, STEP=cases) rendered with Blender Cycles.

python cycles_check.py [SEEDS] [THREADS]   needs bpy 5.3.1 with the bounce limit raised as in
.github/workflows/cardrender-cycles.yml. Same scenes, no shared code: a glass box with a homogeneous volume, 0.05 mm
above an endless Lambert board under a uniform sky, or on a black mask 0.8 mm above a glowing Lambert screen seen
through a square window. Orthographic view from straight above, mean of the central 8 mm."""

import json
import os
import sys
import tempfile

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
IOR, GAP, HOLE, DEEP, READ = 1.459, 0.05, 12.0, 0.8, 8.0
WHITE, BLACK = 0.85, 0.022
R0 = ((IOR - 1) / (IOR + 1)) ** 2


def nodes(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.node_tree.nodes.clear()
    return m, m.node_tree.nodes.new, m.node_tree.links.new


def lambert(name, r, glow=0.0):
    m, new, link = nodes(name)
    out, d = new("ShaderNodeOutputMaterial"), new("ShaderNodeBsdfDiffuse")
    d.inputs["Color"].default_value = (r, r, r, 1)
    last = d
    if glow:
        e, add = new("ShaderNodeEmission"), new("ShaderNodeAddShader")
        e.inputs["Strength"].default_value = glow
        link(d.outputs[0], add.inputs[0])
        link(e.outputs[0], add.inputs[1])
        last = add
    link(last.outputs[0], out.inputs["Surface"])
    return m


def tile_material(mua, mus):
    m, new, link = nodes("tile")
    out, g, v = (
        new("ShaderNodeOutputMaterial"),
        new("ShaderNodeBsdfGlass"),
        new("ShaderNodeVolumeCoefficients"),
    )
    g.inputs["Roughness"].default_value = 0.0
    g.inputs["IOR"].default_value = IOR
    v.inputs["Anisotropy"].default_value = 0.0
    v.inputs["Absorption Coefficients"].default_value = (mua,) * 3
    v.inputs["Scatter Coefficients"].default_value = (mus,) * 3
    link(g.outputs[0], out.inputs["Surface"])
    link(v.outputs[0], out.inputs["Volume"])
    return m


def mesh(scene, name, verts, faces, mat):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.materials.append(mat)
    scene.collection.objects.link(bpy.data.objects.new(name, me))


def build(case, threads):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    h, t = case["w"] / 2, case["t"]
    v = [(x, y, z) for z in (0, t) for y in (-h, h) for x in (-h, h)]
    f = [
        (0, 2, 3, 1),
        (4, 5, 7, 6),
        (0, 1, 5, 4),
        (2, 6, 7, 3),
        (0, 4, 6, 2),
        (1, 3, 7, 5),
    ]
    mesh(s, "tile", v, f, tile_material(case["mua"], case["mus"]))
    square = lambda a, z: [(-a, -a, z), (a, -a, z), (a, a, z), (-a, a, z)]
    world = bpy.data.worlds.new("w")
    s.world = world
    world.use_nodes = True
    back = world.node_tree.nodes["Background"]
    back.inputs["Color"].default_value = (1, 1, 1, 1)
    back.inputs["Strength"].default_value = 0.0 if case["bg"] == "T" else 1.0
    if case["bg"] == "T":
        b = HOLE / 2
        ring = square(500, -GAP) + square(b, -GAP)
        faces = [(i, (i + 1) % 4, 4 + (i + 1) % 4, 4 + i) for i in range(4)]
        mesh(s, "mask", ring, faces, lambert("mask", 0.0))
        mesh(
            s,
            "screen",
            square(b, -GAP - DEEP),
            [(0, 1, 2, 3)],
            lambert("screen", case["rd"], 1.0),
        )
    else:
        r = WHITE if case["bg"] == "W" else BLACK
        mesh(s, "board", square(3000, -GAP), [(0, 1, 2, 3)], lambert("board", r))
    cam = bpy.data.cameras.new("c")
    cam.type, cam.ortho_scale, cam.clip_end = "ORTHO", READ, 1e4
    o = bpy.data.objects.new("c", cam)
    o.location = (0, 0, 50)
    s.collection.objects.link(o)
    s.camera = o
    r = s.render
    r.resolution_x = r.resolution_y = 64
    r.resolution_percentage = 100
    r.image_settings.file_format = "OPEN_EXR"
    r.image_settings.color_depth = "32"
    r.threads_mode, r.threads = "FIXED", threads
    c = s.cycles
    for name in (
        "max_bounces",
        "diffuse_bounces",
        "glossy_bounces",
        "transmission_bounces",
        "volume_bounces",
        "transparent_max_bounces",
    ):
        setattr(c, name, 4000)
        assert getattr(c, name) == 4000, name
    for name, value in dict(
        device="CPU",
        samples=128,
        use_adaptive_sampling=False,
        use_denoising=False,
        use_guiding=False,
        sample_clamp_direct=0.0,
        sample_clamp_indirect=0.0,
        blur_glossy=0.0,
        light_sampling_threshold=0.0,
        use_fast_gi=False,
        use_light_tree=False,
        volume_biased=False,
        pixel_filter_type="BOX",
        caustics_reflective=True,
        caustics_refractive=True,
    ).items():
        setattr(c, name, value)
    return s


def main():
    seeds = int(sys.argv[1]) if len(sys.argv) > 1 else 8
    threads = int(sys.argv[2]) if len(sys.argv) > 2 else 2
    lines = []
    with open(os.path.join(HERE, "cases.json")) as f:
        cases = json.load(f)
    for case in cases:
        s = build(case, threads)
        v = []
        for seed in range(1, seeds + 1):
            s.cycles.seed = seed
            with tempfile.TemporaryDirectory() as tmp:
                s.render.filepath = os.path.join(tmp, "r.exr")
                bpy.ops.render.render(write_still=True)
                img = bpy.data.images.load(s.render.filepath)
                v.append(float(np.array(img.pixels[:], "f8")[::4].mean()))
                bpy.data.images.remove(img)
        # the mirror image of the sky on the top face, which the tracer leaves out
        m = np.mean(v) - (0 if case["bg"] == "T" else R0)
        se = np.std(v, ddof=1) / np.sqrt(seeds)
        z = (case["value"] - m) / np.hypot(se, case["se"])
        lines.append(
            f"CASE {case['w']} mm wide, {case['t']} mm thick, absorption {case['mua']}, scattering {case['mus']}, "
            f"{case['bg']}: tracer {case['value']:.5f} +- {case['se']:.5f}, Cycles {m:.5f} +- {se:.5f}, "
            f"difference {case['value'] - m:+.5f} ({z:+.1f} standard errors)"
        )
    print("\n" + "\n".join(lines))


main()
