#!/usr/bin/env python3
"""Blender Cycles against Mitsuba 3 and the exact slab solution (criteria and counts: ../CYCLES.md, its amendment).

python check.py mitsuba|cycles TEST OUT [--only NAME ...] [--shard I N] [--threads N]
python check.py report OUT
TEST: slabs (1), white and dark (2), rough (3); pilot for the sample counts of 3. Each engine runs in its own process.
Cycles needs `bpy`, and for its cap of 4000 bounces the limit raised in that copy's properties.py."""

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
CAP = 4000
# the deciding runs' seeds start here, the pilot's at PILOT (CYCLES.md)
FIRST, PILOT = 101, 1001
SEEDS = dict(slabs=64, white=96, dark=64, pilot=4)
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


# C, M, Y, K, W per channel (app/tests/fixtures/historical/model_cone.json)
INKS = dict(
    C=([1.8792, 1.50336, 2.16], [0.459844, 0.890178, 0.993945]),
    M=([1.35, 3.132, 2.25], [0.966207, 0.553677, 0.863317]),
    Y=([1.62, 2.25, 18.74502], [0.999999, 0.984153, 0.562342]),
    K=([21.29064, 24.472, 16.98144], [0.271136, 0.277003, 0.303358]),
    W=([7.5, 10.0, 16.0], [0.999282, 0.999361, 0.999365]),
)
# samples a pixel and seeds of test 3, fixed from the pilot before the deciding run (CYCLES.md)
with open(
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "rough_counts.json")
) as f:
    ROUGH = json.load(f)
# test 3: where the lights are (centre mm, size mm, up), and the camera's angle from the normal, degrees
LIGHTS = dict(
    lamp=((-57.36, 0.0, 81.92), (40.0, 40.0), (0, 1, 0)),
    window=((0.0, 259.81, 150.0), (400.0, 300.0), (0, 0, 1)),
)
TILT = 20.0


def cases(test):
    """Each case: the name under which the engines are compared and what to render."""
    out = []
    if test == "slabs":
        for c in range(3):
            out.append(
                dict(
                    kind="slab",
                    depth=6.0,
                    mat=channel(WHITE, c),
                    name=f"white6mm-ch{c}",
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
    elif test in ("white", "dark"):
        for c in range(3):
            out.append(
                dict(
                    kind=test,
                    a=channel(WHITE, c),
                    b=channel(BLACK, c),
                    name=f"{test}-ch{c}",
                    spp=1024 if test == "white" else 16384,
                    geom="A",
                    gap=1e-3,
                )
            )
    else:
        for ink, (sigma, albedo) in INKS.items():
            for c in range(3):
                for surface in ("smooth", "rough"):
                    for light in LIGHTS:
                        name = f"rough-{ink}-ch{c}-{surface}-{light}"
                        spp, seeds = (4096, 4) if test == "pilot" else ROUGH[name]
                        mat = dict(sigma=sigma[c], albedo=albedo[c])
                        out.append(
                            dict(
                                kind="rough",
                                depth=6.0,
                                mat=mat,
                                surface=surface,
                                light=light,
                                name=name,
                                spp=spp,
                                seeds=seeds,
                            )
                        )
    for case in out:
        case.setdefault("seeds", SEEDS.get(test))
    return out


def corners(light):
    """The rectangle of a light of test 3, facing the measured point."""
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


def mitsuba_render(case, seed, threads):
    import drjit as dr
    import mitsuba as mi

    mi.set_variant("llvm_ad_mono")
    if threads:
        dr.set_thread_count(threads)
    T = mi.ScalarTransform4f
    grey = lambda v: {"type": "uniform", "value": float(v)}
    if case["kind"] in ("slab", "rough"):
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
    glass = {"type": "dielectric", "int_ior": IOR, "ext_ior": 1.0}
    if case.get("surface") == "rough":
        glass = {
            "type": "roughdielectric",
            "distribution": "beckmann",
            "alpha": 0.2,
            "sample_visible": False,
        }
        glass.update(int_ior=IOR, ext_ior=1.0)
    eye, aim = [*target, 10], [*target, 0]
    lights = {"sky": {"type": "constant", "radiance": grey(1)}}
    if case["kind"] == "rough":
        t = np.radians(TILT)
        eye = [float(200 * np.sin(t)), 0, float(200 * np.cos(t))]
        centre, (lw, lh), up = LIGHTS[case["light"]]
        lights = {
            "lamp": {
                "type": "rectangle",
                "to_world": T()
                .look_at(origin=list(centre), target=[0, 0, 0], up=list(up))
                .scale([lw / 2, lh / 2, 1]),
                "bsdf": {"type": "diffuse", "reflectance": grey(0)},
                "emitter": {"type": "area", "radiance": grey(1)},
            }
        }
    crop = {}
    if case["kind"] in CROP:
        x0, x1 = CROP[case["kind"]]
        crop = {
            "crop_offset_x": x0,
            "crop_offset_y": 0,
            "crop_width": x1 - x0,
            "crop_height": h,
        }
    film = {
        "type": "hdrfilm",
        "width": w,
        "height": h,
        "rfilter": {"type": "box"},
        "pixel_format": "luminance",
    }
    sensor = {
        "type": "orthographic",
        "to_world": T()
        .look_at(origin=eye, target=aim, up=[0, 1, 0])
        .scale([half[0], half[1], 1]),
        "film": {**film, **crop},
        "sampler": {"type": "independent"},
    }
    scene = mi.load_dict(
        {
            "type": "scene",
            "integrator": {"type": "volpath", "max_depth": -1, "rr_depth": 1000000},
            "body": {
                "type": "cube",
                "to_world": box,
                "bsdf": glass,
                "interior": interior,
            },
            "floor": {
                "type": "rectangle",
                "to_world": T()
                .translate([target[0], target[1], floor])
                .scale([1500, 1500, 1]),
                "bsdf": {"type": "diffuse", "reflectance": grey(0)},
            },
            "sensor": sensor,
            **lights,
        }
    )
    return np.array(mi.render(scene, spp=case["spp"], seed=seed)).reshape(h, -1)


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


def render(engine, test, out, only, threads, shard):
    os.makedirs(out, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        for case in cases(test):
            if only and not any(o in case["name"] + "-" for o in only):
                continue
            first = PILOT if test == "pilot" else FIRST
            seeds = range(first + shard[0], first + case["seeds"], shard[1])
            key = f"{engine}--{case['name']}--{shard[0]}"
            start = time.time()
            scene = cycles_scene(case, threads) if engine == "cycles" else None
            regions = REGIONS[case["kind"]]
            values = []
            for seed in seeds:
                im = (
                    cycles_render(scene, case, seed, tmp)
                    if engine == "cycles"
                    else mitsuba_render(case, seed, threads)
                )
                values.append([float(im[:, a:b].mean()) for a, b in regions.values()])
                with open(os.path.join(out, key + ".json"), "w") as f:
                    data = dict(
                        regions=list(regions),
                        values=values,
                        spp=case["spp"],
                        seconds=time.time() - start,
                    )
                    json.dump(data, f)
            print(
                key,
                len(values),
                "seeds",
                np.round(np.mean(values, 0), 6).tolist(),
                f"{time.time() - start:.0f} s",
                flush=True,
            )


def report(out):
    from scipy.stats import t

    import exact

    data = {}
    for name in sorted(os.listdir(out)):
        if name.endswith(".json") and "--" in name:
            engine, case, _ = name[:-5].split("--")
            with open(os.path.join(out, name)) as f:
                d = json.load(f)
            old = data.setdefault((case, engine), d)
            if old is not d:
                old["values"] += d["values"]

    def stats(d):
        v = np.array(d["values"])
        return v.mean(0), v.std(0, ddof=1) / np.sqrt(len(v)) / v.mean(0), len(v)

    truth = {
        name: exact.radiance(*args, 96, 32) for name, args in exact.slabs().items()
    }
    rows, verdict = [], {}

    def judge(group, label, value, ref, se, se_ref, n, other):
        diff = value / ref - 1
        half = t.ppf(0.975, n - 1) * np.hypot(se, se_ref) * (1 + diff)
        ok = abs(diff) + half <= 0.003 and max(se, se_ref) <= 0.001 and n >= 16
        verdict.setdefault(group, []).append(ok)
        rows.append(
            f"{label:42s} {value:.6f} {other} {ref:.6f} diff {100 * diff:+.3f} % +-{100 * half:.3f} "
            f"se {100 * se:.3f}/{100 * se_ref:.3f} % seeds {n} {'pass' if ok else 'FAIL'}"
        )

    for case in sorted({c for c, _ in data}):
        if case in truth:
            for engine in ("cycles", "mitsuba"):
                if (case, engine) in data:
                    mean, se, n = stats(data[case, engine])
                    judge(
                        f"test 1 {engine}",
                        f"{case} {engine}",
                        mean[0],
                        truth[case],
                        se[0],
                        0.0,
                        n,
                        "exact",
                    )
        elif (case, "cycles") in data and (case, "mitsuba") in data:
            a, sa, na = stats(data[case, "cycles"])
            b, sb, nb = stats(data[case, "mitsuba"])
            group = "test 3" if case.startswith("rough") else "test 2"
            for i, region in enumerate(data[case, "cycles"]["regions"]):
                judge(
                    group,
                    f"{case} {region} cycles",
                    a[i],
                    b[i],
                    sa[i],
                    sb[i],
                    min(na, nb),
                    "mitsuba",
                )
    print("\n".join(rows))
    for group, v in verdict.items():
        print(f"{group}: {sum(v)} of {len(v)} pass")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("engine", choices=["mitsuba", "cycles", "report"])
    ap.add_argument("test")
    ap.add_argument("out", nargs="?")
    ap.add_argument("--only", nargs="*")
    ap.add_argument("--threads", type=int, default=0)
    ap.add_argument("--shard", type=int, nargs=2, default=[0, 1])
    a = ap.parse_args()
    if a.engine == "report":
        return report(a.test)
    render(a.engine, a.test, a.out, a.only, a.threads, a.shard)


if __name__ == "__main__":
    sys.exit(main())
