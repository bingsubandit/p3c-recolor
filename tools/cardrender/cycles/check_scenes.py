"""Small Cycles test scenes of plastic whose value is known (CYCLES.md): the graphics card's check (pc/run.py),
the white furnace (furnace.py) and the relief referee (relief.py).

Needs `bpy`, and for its cap of 4000 bounces the limit raised in that copy's properties.py."""

import json
import os
import sys
import tempfile
import time

import numpy as np

IOR = 1.459
# half-width of the test slabs, mm
SLAB = 30.0
CAP = 4000
# the plastics' optics (app/tests/fixtures/historical/model_cone.json), per channel
WHITE = dict(sigma=[7.5, 10.0, 16.0], albedo=[0.99928, 0.99936, 0.99936])
BLACK = dict(sigma=[21.29, 24.47, 16.98], albedo=[0.271, 0.277, 0.303])
SIX = [
    (7.5, 0.9993, 1.2),
    (16, 0.9994, 6),
    (1.62, 0.99999, 6),
    (18.7, 0.5624, 1.2),
    (1.88, 0.46, 1.2),
    (21.3, 0.271, 1.2),
]


def channel(m, c):
    return dict(sigma=m["sigma"][c], albedo=m["albedo"][c])


# the rough scenes (relief.py): where the lights are (centre mm, size mm, up), and the camera's angle from the normal, degrees
LIGHTS = dict(
    lamp=((-57.36, 0.0, 81.92), (40.0, 40.0), (0, 1, 0)),
    window=((0.0, 259.81, 150.0), (400.0, 300.0), (0, 0, 1)),
)
TILT = 20.0


def cases(test):
    """The scenes of one test: slabs, or the seam of white and black seen on white or on dark."""
    out = []
    if test == "slabs":
        for k in range(3):
            out.append(
                dict(
                    kind="slab",
                    depth=6.0,
                    mat=channel(WHITE, k),
                    name=f"white6mm-ch{k}",
                    spp=256,
                )
            )
        for i, (s, a, d) in enumerate(SIX):
            mat = dict(sigma=s, albedo=a)
            out.append(
                dict(
                    kind="slab",
                    depth=d,
                    mat=mat,
                    name=f"slab{i}",
                    spp=256 if a > 0.9 else 4096,
                )
            )
    else:
        for k in range(3):
            out.append(
                dict(
                    kind=test,
                    a=channel(WHITE, k),
                    b=channel(BLACK, k),
                    name=f"{test}-ch{k}",
                    spp=1024 if test == "white" else 16384,
                    geom="A",
                    gap=1e-3,
                )
            )
    return out


def corners(light):
    """The rectangle of a light of a rough scene, facing the measured point."""
    centre, (w, h), up = LIGHTS[light]
    c = np.array(centre)
    ahead = -c / np.linalg.norm(c)
    right = np.cross(ahead, up)
    right /= np.linalg.norm(right)
    top = np.cross(right, ahead)
    return [
        tuple(c + i * w / 2 * right + j * h / 2 * top)
        for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))
    ]


# columns of the image; white and dark are crops of the 80 columns of the two filaments' block, seam at column 40
REGIONS = dict(
    slab={"all": (0, 16)},
    white={"white": (0, 12), "white-seam": (24, 28)},
    dark={"black-seam": (0, 4), "black": (16, 28)},
    rough={"all": (0, 8)},
)
SIZE = dict(slab=(16, 16), white=(80, 8), dark=(80, 8), rough=(8, 8))
CROP = dict(white=(12, 40), dark=(40, 68))


def cycles_scene(case, threads):
    import bpy

    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"

    def material(name, glass, medium=None, rough=False):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nodes, links = m.node_tree.nodes, m.node_tree.links
        nodes.clear()
        out = nodes.new("ShaderNodeOutputMaterial")
        if glass:
            g = nodes.new("ShaderNodeBsdfGlass")
            g.distribution = "BECKMANN"
            g.inputs["Roughness"].default_value = np.sqrt(0.2) if rough else 0.0
            g.inputs["IOR"].default_value = IOR
            links.new(g.outputs[0], out.inputs["Surface"])
        if medium:
            v = nodes.new("ShaderNodeVolumeCoefficients")
            v.inputs["Anisotropy"].default_value = 0.0
            coeff = lambda x: (x["sigma"] * (1 - x["albedo"]), x["sigma"] * x["albedo"])
            if len(medium) == 1:
                a, s = coeff(medium[0])
                v.inputs["Absorption Coefficients"].default_value = (a, a, a)
                v.inputs["Scatter Coefficients"].default_value = (s, s, s)
            else:  # a hard step on position at x = 10
                pos = nodes.new("ShaderNodeTexCoord")
                sep = nodes.new("ShaderNodeSeparateXYZ")
                links.new(pos.outputs["Object"], sep.inputs[0])
                step = nodes.new("ShaderNodeMath")
                step.operation = "GREATER_THAN"
                step.inputs[1].default_value = 10.0
                links.new(sep.outputs["X"], step.inputs[0])
                for socket, first, second in zip(
                    ("Absorption Coefficients", "Scatter Coefficients"),
                    coeff(medium[0]),
                    coeff(medium[1]),
                ):
                    mix = nodes.new("ShaderNodeMapRange")
                    mix.inputs["To Min"].default_value = first
                    mix.inputs["To Max"].default_value = second
                    links.new(step.outputs[0], mix.inputs["Value"])
                    comb = nodes.new("ShaderNodeCombineXYZ")
                    for k in range(3):
                        links.new(mix.outputs[0], comb.inputs[k])
                    links.new(comb.outputs[0], v.inputs[socket])
            links.new(v.outputs[0], out.inputs["Volume"])
        return m

    def box(name, x0, x1, y0, y1, z0, z1, mat):
        v = [(x, y, z) for z in (z0, z1) for y in (y0, y1) for x in (x0, x1)]
        f = [
            (0, 2, 3, 1),
            (4, 5, 7, 6),
            (0, 1, 5, 4),
            (2, 6, 7, 3),
            (0, 4, 6, 2),
            (1, 3, 7, 5),
        ]
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(v, [], f)
        mesh.materials.append(mat)
        scene.collection.objects.link(bpy.data.objects.new(name, mesh))

    black = bpy.data.materials.new("floor")
    black.use_nodes = True
    black.node_tree.nodes.clear()
    d = black.node_tree.nodes.new("ShaderNodeBsdfDiffuse")
    d.inputs["Color"].default_value = (0, 0, 0, 1)
    o = black.node_tree.nodes.new("ShaderNodeOutputMaterial")
    black.node_tree.links.new(d.outputs[0], o.inputs["Surface"])
    if case["kind"] in ("slab", "rough"):
        depth = case["depth"]
        box(
            "body",
            -SLAB,
            SLAB,
            -SLAB,
            SLAB,
            -depth,
            0,
            material("m", True, [case["mat"]], case.get("surface") == "rough"),
        )
        target, width, floor = (0, 0), 10.0, -depth - 1
    else:
        target, width, floor = (10, 5), 20.0, -7.0
        if case["geom"] == "B":
            box(
                "body", 0, 20, 0, 10, -6, 0, material("m", True, [case["a"], case["b"]])
            )
        else:
            box("shell", 0, 20, 0, 10, -6, 0, material("shell", True))
            g = case["gap"]
            box(
                "wa",
                g,
                10 - g,
                g,
                10 - g,
                -6 + g,
                -g,
                material("a", False, [case["a"]]),
            )
            box(
                "wb",
                10 + g,
                20 - g,
                g,
                10 - g,
                -6 + g,
                -g,
                material("b", False, [case["b"]]),
            )
    x, y = target
    mesh = bpy.data.meshes.new("floor")
    mesh.from_pydata(
        [
            (x - 1500, y - 1500, floor),
            (x + 1500, y - 1500, floor),
            (x + 1500, y + 1500, floor),
            (x - 1500, y + 1500, floor),
        ],
        [],
        [(0, 1, 2, 3)],
    )
    mesh.materials.append(black)
    scene.collection.objects.link(bpy.data.objects.new("floor", mesh))
    world = bpy.data.worlds.new("w")
    scene.world = world
    world.use_nodes = True
    back = world.node_tree.nodes["Background"]
    back.inputs["Color"].default_value = (1, 1, 1, 1)
    back.inputs["Strength"].default_value = 0.0 if case["kind"] == "rough" else 1.0
    cam = bpy.data.cameras.new("c")
    cam.type, cam.ortho_scale, cam.clip_end = "ORTHO", width, 1e5
    obj = bpy.data.objects.new("c", cam)
    obj.location = (x, y, 10)
    if case["kind"] == "rough":
        t = np.radians(TILT)
        obj.location = (200 * np.sin(t), 0, 200 * np.cos(t))
        obj.rotation_euler = (0, t, 0)
        glow = bpy.data.materials.new("glow")
        glow.use_nodes = True
        glow.node_tree.nodes.clear()
        e = glow.node_tree.nodes.new("ShaderNodeEmission")
        e.inputs["Strength"].default_value = 1.0
        eo = glow.node_tree.nodes.new("ShaderNodeOutputMaterial")
        glow.node_tree.links.new(e.outputs[0], eo.inputs["Surface"])
        lamp = bpy.data.meshes.new("lamp")
        lamp.from_pydata(corners(case["light"]), [], [(0, 1, 2, 3)])
        lamp.materials.append(glow)
        scene.collection.objects.link(bpy.data.objects.new("lamp", lamp))
    scene.collection.objects.link(obj)
    scene.camera = obj
    w, h = SIZE[case["kind"]]
    r = scene.render
    r.resolution_x, r.resolution_y, r.resolution_percentage = w, h, 100
    r.image_settings.file_format = "OPEN_EXR"
    r.image_settings.color_depth = "32"
    if threads:
        r.threads_mode, r.threads = "FIXED", threads
    if case["kind"] in CROP:
        x0, x1 = CROP[case["kind"]]
        r.use_border, r.use_crop_to_border = True, True
        r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = (
            x0 / w,
            x1 / w,
            0.0,
            1.0,
        )
    c = scene.cycles
    cap = CAP
    for name in (
        "max_bounces",
        "diffuse_bounces",
        "glossy_bounces",
        "transmission_bounces",
        "volume_bounces",
        "transparent_max_bounces",
    ):
        setattr(c, name, cap)
        assert getattr(c, name) == cap, f"{name} stayed at {getattr(c, name)}"
    for name, value in (
        ("device", "CPU"),
        ("samples", case["spp"]),
        ("use_adaptive_sampling", False),
        ("use_denoising", False),
        ("use_guiding", False),
        ("sample_clamp_direct", 0.0),
        ("sample_clamp_indirect", 0.0),
        ("blur_glossy", 0.0),
        ("light_sampling_threshold", 0.0),
        ("use_fast_gi", False),
        ("use_light_tree", False),
        ("volume_biased", False),
        ("use_animated_seed", False),
        ("pixel_filter_type", "BOX"),
    ):
        setattr(c, name, value)
    return scene


def cycles_render(scene, case, seed, tmp):
    import bpy

    scene.cycles.seed = seed
    scene.render.filepath = os.path.join(tmp, "r.exr")
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(scene.render.filepath)
    w, h = img.size
    a = np.array(img.pixels[:], "f4").reshape(h, w, 4)[::-1, :, 0]
    bpy.data.images.remove(img)
    return a
