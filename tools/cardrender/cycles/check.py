#!/usr/bin/env python3
"""Blender Cycles against Mitsuba 3 (criteria: ../CYCLES.md). Each engine runs in its own process.

python check.py mitsuba|cycles TEST OUT [--only NAME ...] [--threads N]    renders seeds until the standard error
python check.py report OUT                                                  of every region is small enough
TEST: caps, slabs, pair, pairdark. Cycles needs `bpy`; for caps above 1024 raise the limit in that copy's properties.py."""

import argparse
import json
import os
import sys
import tempfile
import time

import numpy as np

IOR = 1.459
# half-width of the test slabs, mm. 60 mm across: in a first setup of 2 m Mitsuba (single precision) lost 1 % of white
SLAB = 30.0
MIN_SEEDS, MAX_SEEDS, SE_AIM = 16, 64, 0.0008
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


def cases(test, engine, cap):
    """Each case: name (what is compared, the same for both engines), variant and what to render."""
    out = []
    if test == "caps":
        for c in range(3):
            base = dict(
                kind="slab",
                depth=6.0,
                mat=channel(WHITE, c),
                name=f"white6mm-ch{c}",
                spp=256,
            )
            if engine == "mitsuba":
                out.append(dict(base, variant="ref"))
            else:
                out += [
                    dict(base, variant=f"cap{n}", cap=n) for n in (256, 512, 1024, 4000)
                ]
    elif test == "slabs":
        for i, (s, a, d) in enumerate(SIX):
            base = dict(
                kind="slab",
                depth=d,
                mat=dict(sigma=s, albedo=a),
                name=f"slab{i}",
                spp=256 if a > 0.9 else 4096,
            )
            out.append(
                dict(base, variant="ref")
                if engine == "mitsuba"
                else dict(base, variant=f"cap{cap}", cap=cap)
            )
    elif test in ("pair", "pairdark"):
        for c in range(3):
            base = dict(
                kind="pair",
                a=channel(WHITE, c),
                b=channel(BLACK, c),
                name=f"pair-ch{c}",
                spp=256,
            )
            if test == "pairdark":
                base.update(kind="dark", spp=16384, name=f"dark-ch{c}")
            if engine == "mitsuba":
                out.append(dict(base, variant="ref"))
            else:
                out += [
                    dict(base, variant=f"A-{g}um", geom="A", gap=g * 1e-3, cap=cap)
                    for g in (0.5, 1, 2)
                ]
                out += [dict(base, variant="B", geom="B", cap=cap)]
                out += [dict(base, variant="coincident", geom="A", gap=0.0, cap=cap)]
    return out


REGIONS = dict(
    slab={"all": (0, 16)},
    pair={
        "white": (12, 24),
        "white-seam": (36, 40),
        "black-seam": (40, 44),
        "black": (56, 68),
    },
    # columns of the cropped image, which starts at column DARK[0] of the pair's
    dark={"black-seam": (0, 4), "black": (16, 28)},
)
SIZE = dict(slab=(16, 16), pair=(80, 8), dark=(80, 8))
DARK = (40, 68)


def mitsuba_render(case, seed, threads):
    import drjit as dr
    import mitsuba as mi

    mi.set_variant("llvm_ad_mono")
    if threads:
        dr.set_thread_count(threads)
    T = mi.ScalarTransform4f
    grey = lambda v: {"type": "uniform", "value": float(v)}
    if case["kind"] == "slab":
        d = case["depth"]
        box = T().translate([0, 0, -d / 2]).scale([SLAB, SLAB, d / 2])
        interior = {
            "type": "homogeneous",
            "sigma_t": grey(case["mat"]["sigma"]),
            "albedo": grey(case["mat"]["albedo"]),
            "phase": {"type": "isotropic"},
        }
        target, half, floor = [0, 0], (5, 5), -d - 1
    else:
        d = 6.0
        box = T().translate([10, 5, -3]).scale([10, 5, 3])
        grid = lambda k: {
            "type": "gridvolume",
            "grid": mi.VolumeGrid(
                np.where(np.arange(200) < 100, case["a"][k], case["b"][k]).astype("f4")[
                    None, None, :, None
                ]
            ),
            "filter_type": "nearest",
            "raw": True,
            "to_world": T().translate([0, 0, -6]).scale([20, 10, 6]),
        }
        interior = {
            "type": "heterogeneous",
            "sigma_t": grid("sigma"),
            "albedo": grid("albedo"),
            "phase": {"type": "isotropic"},
        }
        target, half, floor = [10, 5], (10, 1), -7
    w, h = SIZE[case["kind"]]
    scene = mi.load_dict(
        {
            "type": "scene",
            "integrator": {"type": "volpath", "max_depth": -1, "rr_depth": 1000000},
            "body": {
                "type": "cube",
                "to_world": box,
                "bsdf": {"type": "dielectric", "int_ior": IOR, "ext_ior": 1.0},
                "interior": interior,
            },
            "floor": {
                "type": "rectangle",
                "to_world": T()
                .translate([target[0], target[1], floor])
                .scale([1500, 1500, 1]),
                "bsdf": {"type": "diffuse", "reflectance": grey(0)},
            },
            "sky": {"type": "constant", "radiance": grey(1)},
            "sensor": {
                "type": "orthographic",
                "to_world": T()
                .look_at(origin=[*target, 10], target=[*target, 0], up=[0, 1, 0])
                .scale([half[0], half[1], 1]),
                "film": {
                    "type": "hdrfilm",
                    "width": w,
                    "height": h,
                    "rfilter": {"type": "box"},
                    "pixel_format": "luminance",
                    **(
                        {
                            "crop_offset_x": DARK[0],
                            "crop_offset_y": 0,
                            "crop_width": DARK[1] - DARK[0],
                            "crop_height": h,
                        }
                        if case["kind"] == "dark"
                        else {}
                    ),
                },
                "sampler": {"type": "independent"},
            },
        }
    )
    return np.array(mi.render(scene, spp=case["spp"], seed=seed)).reshape(h, -1)


def cycles_scene(case, threads):
    import bpy

    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"

    def material(name, glass, medium=None):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nodes, links = m.node_tree.nodes, m.node_tree.links
        nodes.clear()
        out = nodes.new("ShaderNodeOutputMaterial")
        if glass:
            g = nodes.new("ShaderNodeBsdfGlass")
            g.distribution = "BECKMANN"
            g.inputs["Roughness"].default_value = 0.0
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
    if case["kind"] == "slab":
        depth = case["depth"]
        box(
            "body",
            -SLAB,
            SLAB,
            -SLAB,
            SLAB,
            -depth,
            0,
            material("m", True, [case["mat"]]),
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
    back.inputs["Strength"].default_value = 1.0
    cam = bpy.data.cameras.new("c")
    cam.type, cam.ortho_scale, cam.clip_end = "ORTHO", width, 1e5
    obj = bpy.data.objects.new("c", cam)
    obj.location = (x, y, 10)
    scene.collection.objects.link(obj)
    scene.camera = obj
    w, h = SIZE[case["kind"]]
    r = scene.render
    r.resolution_x, r.resolution_y, r.resolution_percentage = w, h, 100
    r.image_settings.file_format = "OPEN_EXR"
    r.image_settings.color_depth = "32"
    if threads:
        r.threads_mode, r.threads = "FIXED", threads
    if case["kind"] == "dark":
        r.use_border, r.use_crop_to_border = True, True
        r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = (
            DARK[0] / w,
            DARK[1] / w,
            0.0,
            1.0,
        )
    c = scene.cycles
    cap = case["cap"]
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


def render(engine, test, out, only, threads, cap):
    os.makedirs(out, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        for case in cases(test, engine, cap):
            key = f"{engine}--{case['name']}--{case['variant']}"
            if only and not any(o in key for o in only):
                continue
            path = os.path.join(out, key + ".json")
            values = []
            if os.path.exists(path):
                with open(path) as f:
                    values = json.load(f)["values"]
            start = time.time()
            scene = cycles_scene(case, threads) if engine == "cycles" else None
            regions = REGIONS[case["kind"]]
            while True:
                v = np.array(values)
                if len(v) >= MIN_SEEDS:
                    se = v.std(0, ddof=1) / np.sqrt(len(v)) / v.mean(0)
                    if se.max() <= SE_AIM or len(v) >= MAX_SEEDS:
                        break
                seed = len(values) + 1
                im = (
                    cycles_render(scene, case, seed, tmp)
                    if engine == "cycles"
                    else mitsuba_render(case, seed, threads)
                )
                values.append([float(im[:, a:b].mean()) for a, b in regions.values()])
                with open(path, "w") as f:
                    json.dump(
                        dict(regions=list(regions), values=values, spp=case["spp"]), f
                    )
            print(
                key,
                len(values),
                "seeds",
                np.round(np.mean(values, 0), 5).tolist(),
                f"{time.time() - start:.0f} s",
                flush=True,
            )


def report(out):
    from scipy.stats import t

    data = {}
    for name in sorted(os.listdir(out)):
        if name.endswith(".json") and "--" in name:
            with open(os.path.join(out, name)) as f:
                data[tuple(name[:-5].split("--"))] = json.load(f)
    rows, verdict = [], {}
    for (engine, case, variant), d in data.items():
        if engine != "cycles" or ("mitsuba", case, "ref") not in data:
            continue
        ref = data[("mitsuba", case, "ref")]
        a, b = np.array(d["values"]), np.array(ref["values"])
        sa, sb = (v.std(0, ddof=1) / np.sqrt(len(v)) / v.mean(0) for v in (a, b))
        diff = a.mean(0) / b.mean(0) - 1
        half = t.ppf(0.975, min(len(a), len(b)) - 1) * np.hypot(sa, sb) * (1 + diff)
        for i, region in enumerate(d["regions"]):
            ok = abs(diff[i]) + half[i] <= 0.003 and max(sa[i], sb[i]) <= 0.001
            verdict.setdefault(variant, []).append(ok)
            rows.append(
                f"{case:14s} {variant:11s} {region:11s} cycles {a.mean(0)[i]:.5f} mitsuba {b.mean(0)[i]:.5f} "
                f"diff {100 * diff[i]:+.2f} % +-{100 * half[i]:.2f}  se {100 * sa[i]:.2f}/{100 * sb[i]:.2f} % "
                f"seeds {len(a)}/{len(b)} {'pass' if ok else 'FAIL'}"
            )
    print("\n".join(rows))
    for variant, v in verdict.items():
        print(f"{variant}: {sum(v)} of {len(v)} pass")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("engine", choices=["mitsuba", "cycles", "report"])
    ap.add_argument("test")
    ap.add_argument("out", nargs="?")
    ap.add_argument("--only", nargs="*")
    ap.add_argument("--threads", type=int, default=0)
    ap.add_argument("--cap", type=int, default=4000)
    a = ap.parse_args()
    if a.engine == "report":
        return report(a.test)
    render(a.engine, a.test, a.out, a.only, a.threads, a.cap)


if __name__ == "__main__":
    sys.exit(main())
