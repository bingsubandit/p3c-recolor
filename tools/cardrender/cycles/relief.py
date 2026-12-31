#!/usr/bin/env python3
"""Referee for the directions of the rough surface (CYCLES.md, "Rough surface"): the same block with its top cut
into real relief of smooth facets whose slopes are GGX distributed, against the flat top with a roughness number.

python relief.py ALPHA OUT.json [--threads N]     relief and flat, every case, and the relief's own furnace
python relief.py report OUT.json ...

GGX slopes are a mixture of Gaussian ones: a Gaussian surface of Beckmann roughness alpha / sqrt(E), E drawn from
Exp(1). So the relief is a Gaussian random field whose amplitude is constant in patches, E taking its quantiles."""

import json
import sys
import tempfile

import numpy as np
from scipy.ndimage import gaussian_filter

import check_scenes as check
import furnace

SIDE, DEPTH, STEP = 4.0, 1.2, 0.004  # block, mm, and grid spacing of the relief
CORRELATION, PATCH = 0.025, 0.25  # mm
VIEWS, LAMPS = (20, 35, 55), ("lamp", "window")
FILAMENTS = dict(
    white=check.channel(check.WHITE, 1), black=check.channel(check.BLACK, 1)
)
VIEW_MM, PIXELS, SPP, SE_AIM, MAX_SEEDS = 2.0, 16, 4096, 0.006, 64


def heights(alpha, seed=1):
    """Heights on the (n + 1) x (n + 1) grid: covariance sigma^2 exp(-r^2 / l^2) has Beckmann roughness 2 sigma / l."""
    rng = np.random.default_rng(seed)
    n = int(round(SIDE / STEP))
    k = np.fft.fftfreq(n, STEP)
    k2 = k[None, :] ** 2 + k[:, None] ** 2
    # amplitude spectrum of a Gaussian covariance
    field = np.fft.ifft2(
        np.fft.fft2(rng.standard_normal((n, n)))
        * np.exp(-(np.pi**2) * CORRELATION**2 * k2 / 2)
    )
    field = field.real / field.real.std()
    patches = int(round(SIDE / PATCH))
    e = -np.log(1 - (np.arange(patches**2) + 0.5) / patches**2)
    # placed along a low-discrepancy sequence, so that any part of the block the camera sees has every roughness in
    # its share (a random order left the rare steep patches, which make the far tail, to luck)
    i, j = np.mgrid[0:patches, 0:patches]
    order = np.argsort(
        np.argsort(np.mod(0.7548776662 * i + 0.5698402910 * j, 1.0).ravel())
    )
    rough = alpha / np.sqrt(e[order]).reshape(patches, patches)
    at = np.arange(n) * patches // n
    sigma = rough[np.ix_(at, at)] * CORRELATION / 2
    # joins narrow against the patches, so that the mixture keeps its shares (slopes within 3 % of GGX up to 99 %)
    sigma = gaussian_filter(sigma, 0.3 * CORRELATION / STEP, mode="wrap")
    return np.pad(field * sigma, ((0, 1), (0, 1)), mode="wrap")


def slope_quantiles(h, q=(0.5, 0.9, 0.99)):
    """|slope| of the triangles (equal projected areas), to compare with GGX: alpha sqrt(q / (1 - q))."""
    a = np.hypot((h[:-1, 1:] - h[:-1, :-1]) / STEP, (h[1:, 1:] - h[:-1, 1:]) / STEP)
    b = np.hypot((h[1:, 1:] - h[1:, :-1]) / STEP, (h[1:, :-1] - h[:-1, :-1]) / STEP)
    return np.quantile(np.concatenate([a.ravel(), b.ravel()]), q)


def block(h):
    """Closed mesh, outward faces: the top on h's grid (flat if h is 2 x 2), flat sides and bottom."""
    n = h.shape[0] - 1
    xs = np.linspace(-SIDE / 2, SIDE / 2, n + 1)
    x, y = np.meshgrid(xs, xs)
    top = np.stack([x, y, h], -1).reshape(-1, 3)
    i = np.arange((n + 1) ** 2).reshape(n + 1, n + 1)
    a, b, c, d = (v.ravel() for v in (i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]))
    faces = [np.stack([a, b, c], 1), np.stack([a, c, d], 1)]
    ring = np.concatenate([i[0, :-1], i[:-1, -1], i[-1, :0:-1], i[:0:-1, 0]])
    low = top[ring] * [1, 1, 0] - [0, 0, DEPTH]
    start, m = len(top), len(ring)
    u, v = ring, np.roll(ring, -1)
    lu, lv = start + np.arange(m), start + np.roll(np.arange(m), -1)
    faces += [np.stack([u, lu, lv], 1), np.stack([u, lv, v], 1)]
    centre = np.full(m, start + m)
    faces.append(np.stack([centre, lv, lu], 1))
    return (
        np.concatenate([top, low, [[0, 0, -DEPTH]]]),
        np.concatenate(faces),
        len(faces[0]) * 2,
    )


def scene_for(alpha, rough_model, mat, threads, seed=11):
    """The block in check_scenes.py's scene: flat with MULTI_GGX on top, or the relief; sides and bottom smooth in both."""
    import bpy

    case = dict(
        kind="rough", depth=DEPTH, mat=mat, surface="smooth", light="lamp", spp=SPP
    )
    scene = check.cycles_scene(case, threads)
    bpy.data.objects.remove(bpy.data.objects["body"])
    smooth = bpy.data.materials["m"]
    verts, tris, on_top = block(
        np.zeros((2, 2)) if rough_model else heights(alpha, seed)
    )
    mesh = bpy.data.meshes.new("body")
    mesh.from_pydata(verts.tolist(), [], tris.tolist())
    mesh.materials.append(smooth)
    if rough_model:
        rough = smooth.copy()
        glass = next(n for n in rough.node_tree.nodes if n.type == "BSDF_GLASS")
        glass.distribution = "MULTI_GGX"
        glass.inputs["Roughness"].default_value = float(np.sqrt(alpha))
        mesh.materials.append(rough)
        for k in range(on_top):
            mesh.polygons[k].material_index = 1
    assert not mesh.validate(), "the mesh had to be repaired"
    scene.collection.objects.link(bpy.data.objects.new("body", mesh))
    return scene, case


def lamp(scene, name):
    """Swap the light of the scene."""
    import bpy

    old = bpy.data.objects["lamp"]
    glow = old.data.materials[0]
    bpy.data.objects.remove(old)
    mesh = bpy.data.meshes.new("lamp")
    mesh.from_pydata(check.corners(name), [], [(0, 1, 2, 3)])
    mesh.materials.append(glow)
    scene.collection.objects.link(bpy.data.objects.new("lamp", mesh))


def view(scene, angle):
    a = np.radians(angle)
    cam = scene.camera
    cam.data.ortho_scale = VIEW_MM
    cam.location = (200 * np.sin(a), 0, 200 * np.cos(a))
    cam.rotation_euler = (0, a, 0)
    scene.render.resolution_x = scene.render.resolution_y = PIXELS


def sample(scene, case, tmp):
    values = []
    while len(values) < MAX_SEEDS:
        values.append(
            float(check.cycles_render(scene, case, 501 + len(values), tmp).mean())
        )
        v = np.array(values)
        if len(v) >= 8 and v.std(ddof=1) / np.sqrt(len(v)) <= SE_AIM * v.mean():
            break
    return values


def run(alpha, out, threads):
    result = dict(
        alpha=alpha,
        slopes=slope_quantiles(heights(alpha, 11)).tolist(),
        cases={},
        furnace={},
    )
    ggx = [alpha * np.sqrt(q / (1 - q)) for q in (0.5, 0.9, 0.99)]
    print(
        "slopes relief",
        np.round(result["slopes"], 4),
        "GGX",
        np.round(ggx, 4),
        flush=True,
    )

    def save():
        with open(out, "w") as f:
            json.dump(result, f)

    with tempfile.TemporaryDirectory() as tmp:
        for rough_model in (False, True):
            kind = "flat" if rough_model else "relief"
            for filament, mat in FILAMENTS.items():
                scene, case = scene_for(alpha, rough_model, mat, threads)
                for light in LAMPS:
                    lamp(scene, light)
                    for angle in VIEWS:
                        view(scene, angle)
                        key = f"{filament} {light} {angle}"
                        values = sample(scene, case, tmp)
                        result["cases"].setdefault(key, {})[kind] = values
                        print(
                            "R",
                            alpha,
                            kind,
                            key,
                            len(values),
                            round(float(np.mean(values)), 6),
                            flush=True,
                        )
                        save()
        import bpy

        scene, case = scene_for(alpha, False, dict(sigma=7.5, albedo=1.0), threads)
        for name in ("lamp", "floor"):
            bpy.data.objects.remove(bpy.data.objects[name])
        scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0
        for angle in (0, 45, 70):
            view(scene, angle)
            case["spp"] = 1024
            scene.cycles.samples = 1024
            values = [
                float(check.cycles_render(scene, case, 401 + k, tmp).mean())
                for k in range(8)
            ]
            result["furnace"][str(angle)] = values
            print(
                "R",
                alpha,
                "furnace",
                angle,
                round(float(np.mean(values)), 5),
                flush=True,
            )
            save()


def report(paths):
    diffs = []
    for path in paths:
        with open(path) as f:
            r = json.load(f)
        for key, d in r["cases"].items():
            a, b = np.array(d["flat"]), np.array(d["relief"])
            diff = a.mean() / b.mean() - 1
            se = np.hypot(
                a.std(ddof=1) / a.mean() / np.sqrt(len(a)),
                b.std(ddof=1) / b.mean() / np.sqrt(len(b)),
            )
            diffs.append((abs(diff), se))
            print(
                f"alpha {r['alpha']} {key:18s} flat/relief-1 {100 * diff:+6.2f} % se {100 * se:.2f}"
            )
        for angle, v in r["furnace"].items():
            print(f"alpha {r['alpha']} relief furnace {angle} deg {np.mean(v):.5f}")
    d = np.array(diffs)
    over = int(((d[:, 0] - 2 * d[:, 1]) > 0.05).sum())
    print(
        f"{len(d)} cases, median |diff| {100 * np.median(d[:, 0]):.2f} %, above 5 % by more than 2 se: {over}"
    )


if __name__ == "__main__":
    if sys.argv[1] == "report":
        report(sys.argv[2:])
    else:
        threads = (
            int(sys.argv[sys.argv.index("--threads") + 1])
            if "--threads" in sys.argv
            else 0
        )
        run(float(sys.argv[1]), sys.argv[2], threads)
