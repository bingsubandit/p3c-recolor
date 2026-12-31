#!/usr/bin/env python3
"""The layer-line proof test of ../../../project/research/rendered-photos-plan-2026-12-30.md, part C (where its cells,
measure and limits are registered), and the timing of sub-layered against blended detection scenes.

python layers.py render ALPHA GROUP OUT        GROUP = k/n: every n-th of the ten cells; the black strips go with 0/n
python layers.py time OUT [--samples N]        one process per run: scene build, render and peak memory
python layers.py score RENDERS PHOTO           PHOTO = prefix of the local decode (.f32 linear sRGB, .json); private

`render` and `time` need bpy; `score` needs numpy and scipy."""

import argparse
import copy
import glob
import json
import os
import subprocess
import sys
import tempfile
import time

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
for folder in (".", "..", "../render", "../camera", "../detect"):
    sys.path.insert(0, os.path.join(HERE, folder))

import card  # noqa: E402

SCENE = os.path.join(HERE, "../render/scenes/card_0056_full.json")
MIXES = ["K15W85", "Y85K15", "M85K15", "C85K15", "C25M35W40", "M15Y15W70", "C35M35Y30"]
PURE = ["C100", "M100", "Y100"]
CELLS = MIXES + PURE
CHANNEL = dict(C100=0, Y100=2)  # red, blue; green (1) otherwise
STRIP_U = 117.5  # the middle of the right black end strip
ROWS = (5.0, 15.0)  # middle heights of the card's two rows of cells
SCALE, SAMPLES, MARGIN, CROP = 6, 64, 16, 40
HALF = 1.05  # half the side of the measured square, mm
SPREAD = 0.575  # the middle of the lens spread's range, share of its upper limit
SPREADS = (0.15, SPREAD, 1.0)
ALPHAS = (0.1, 0.4)


def name_of(cell):
    return "".join(
        "CMYKW"[s - 1] + str(round(100 * r))
        for s, r in zip(cell["slots"], cell["ratios"], strict=True)
    )


def place(name):
    """(layout cell, u of its middle, height of its row's middle)."""
    cell = next(c for c in card.layout()["cells"] if name_of(c) == name)
    return cell, (cell["u0"] + cell["u1"]) / 2, ROWS[1] if cell["v0"] < 5 else ROWS[0]


def crop_spec(um, zm, name=None, layered=False):
    """The full card scene of photo 0056, cut to CROP decoded pixels about (um, zm), with the detection scenes' mesh
    there; with `layered`, the cell `name` has one plastic per sub-layer instead of the scene file's blend."""
    with open(SCENE) as f:
        spec = json.load(f)
    body, foot = spec["blocks"][0], spec["blocks"][1]
    body.update(fine=0.04, window=[[um - 2.6, um + 2.6], [0, 6], [zm - 2.6, zm + 2.6]])
    foot["fine"] = 0.5
    if layered:
        cell = place(name)[0]
        with open(card.OPTICS) as f:
            opt = json.load(f)
        [entry] = [
            c
            for c in body["cells"]
            if c[0] == cell["u0"] and c[1] == cell["u1"] and c[2] == zm - 5
        ]
        parts = sorted(zip(cell["slots"], cell["ratios"], strict=True))
        assert np.allclose(entry[5], [0.2 * r for _, r in parts])
        entry[4] = []
        for slot, _ in parts:
            entry[4].append(len(spec["materials"]))
            spec["materials"].append(
                dict(sigma_t=opt["mut"][slot - 1], albedo=opt["albedo"][slot - 1])
            )
    cam = spec["camera"]
    q = (np.array([um, 0, zm]) - cam["eye"]) @ np.array(cam["rows"]).T
    x, y = cam["f"] * q[:2] / q[2] + [cam["width"] / 2, cam["height"] / 2]
    cam["crop"] = [int(x) - CROP // 2, int(y) - CROP // 2, CROP, CROP]
    return spec


def jobs(part, parts):
    """(file name, cell or None for the strip, um, zm, layered) of one group; a mix's two variants stay together."""
    out = []
    if part == 0:
        out += [(f"strip-{z:.0f}", None, STRIP_U, z, False) for z in ROWS]
    for name in CELLS[part::parts]:
        _, um, zm = place(name)
        if name in MIXES:
            out.append((f"{name}-blended", name, um, zm, False))
            out.append((f"{name}-layered", name, um, zm, True))
        else:
            out.append((f"{name}-pure", name, um, zm, False))
    return out


def render(alpha, group, out):
    import scene as sc

    part, parts = (int(v) for v in group.split("/"))
    for label, name, um, zm, layered in jobs(part, parts):
        folder = os.path.join(out, f"{label}-a{alpha}")
        os.makedirs(folder, exist_ok=True)
        spec = crop_spec(um, zm, name, layered)
        cam = spec["camera"]
        region = sc.region_of(cam, SCALE, MARGIN)
        with tempfile.TemporaryDirectory() as tmp:
            start = time.time()
            scene = sc.build(spec, alpha, tmp)
            built = time.time() - start
            size = (cam["width"] * SCALE, cam["height"] * SCALE, cam["f"] * SCALE)
            sc.film(scene, spec, *size, region)
            start = time.time()
            picture = sc.shot(scene, 1, SAMPLES, tmp)
            taken = time.time() - start
        sc.save(os.path.join(folder, "linear.npy"), picture)
        facts = dict(
            label=label,
            alpha=alpha,
            um=um,
            zm=zm,
            scale=SCALE,
            samples=SAMPLES,
            region_decoded=[v / SCALE for v in region],
            camera=cam,
            seconds=dict(build=built, render=taken),
        )
        with open(os.path.join(folder, "facts.json"), "w") as f:
            json.dump(facts, f, indent=1)
        print(
            f"{label} a{alpha}: build {built:.1f} s, render {taken:.1f} s", flush=True
        )


def blended_detection(spec, rows):
    """The detection scene with one averaged plastic per cell (extinction and scattering by share); without `rows`
    also without the sub-layer rows of the mesh, as before sub-layers."""
    import render

    spec = copy.deepcopy(spec)
    for cell in spec["blocks"][0]["cells"]:
        if not np.ndim(cell[4]):
            continue
        shares = np.array(cell[5]) / sum(cell[5])
        ext = np.array([spec["materials"][m]["sigma_t"] for m in cell[4]])
        albedo = np.array([spec["materials"][m]["albedo"] for m in cell[4]])
        total = shares @ ext
        cell[4] = len(spec["materials"])
        spec["materials"].append(
            dict(
                sigma_t=total.tolist(),
                albedo=(shares @ (ext * albedo) / total).tolist(),
            )
        )
    if not rows:
        render.sublayer_rows = lambda *a: np.zeros(0)
    return spec


def time_one(variant, out, samples):
    """One whole detection line scene, raw, scale 2: seconds to build and to render, and the process's peak memory."""
    import resource

    import draw
    import stage
    import views

    d = draw.line_scene()
    spec = stage.spec(d)
    if variant != "layered":
        spec = blended_detection(spec, rows=variant == "blended")
    with tempfile.TemporaryDirectory() as tmp:
        start = time.time()
        blender = views.prepare(d, spec, tmp, folder=os.path.dirname(out) + "-assets")
        built = time.time() - start
        meshes = __import__("bpy").data.meshes
        triangles = sum(len(m.polygons) for m in meshes)
        start = time.time()
        views.shoot(blender, spec, tmp, samples, d["seed"], views.SCALE)
        taken = time.time() - start
    facts = dict(
        variant=variant,
        samples=samples,
        build_s=round(built, 1),
        render_s=round(taken, 1),
        peak_mb=round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024),
        faces=triangles,
    )
    with open(out, "w") as f:
        json.dump(facts, f)
    print(json.dumps(facts), flush=True)


def timing(out, samples):
    import assets
    import draw
    import stage

    os.makedirs(out, exist_ok=True)
    # fetched before, so that no build time holds a download
    d = draw.line_scene()
    wanted = [d["hdri"]] + [
        p["texture"] for p in stage.surroundings(d) if "texture" in p
    ]
    for one in wanted:
        assets.fetch(one, out + "-assets")
    for i, variant in enumerate(("before", "layered", "blended", "before", "layered")):
        path = os.path.join(out, f"time{i}-{variant}.json")
        args = [sys.executable, __file__, "time-one", variant, path]
        subprocess.run(args + ["--samples", str(samples)], check=True)


def camera(picture, scale, share, channel):
    """A render at `scale` samples per decoded pixel brought to decoded pixels without noise: lens spread, sensor
    pixels, the green filter's pattern, 2 x 2."""
    import params as p
    from scipy.ndimage import convolve, gaussian_filter

    s = scale // 2
    h, w = picture.shape[0] // s * s, picture.shape[1] // s * s
    sigma = max(p.SPREAD_SIGMA[channel] * share, 0.2) * s
    b = gaussian_filter(picture[:h, :w, channel], sigma)
    b = b.reshape(h // s, s, w // s, s).mean((1, 3))
    if channel == 1:
        b = convolve(b, p.GREEN_KERNEL)
    h, w = b.shape[0] // 2 * 2, b.shape[1] // 2 * 2
    return b[:h, :w].reshape(h // 2, 2, w // 2, 2).mean((1, 3))


def lines(picture, facts, um, zm):
    """(line amplitude, off-band median), each over the mean, on the square of HALF about (um, zm). `picture` is one
    channel in decoded pixels of the region in `facts`, placed by its camera."""
    from scipy.ndimage import map_coordinates

    x0, y0 = facts["region_decoded"][:2]
    cam = facts["camera"]
    u, z = np.linspace(-HALF, HALF, 60), np.linspace(-HALF, HALF, 160)
    U, Z = np.meshgrid(u + um, z + zm)
    q = (np.stack([U, 0 * U, Z], -1) - cam["eye"]) @ np.array(cam["rows"]).T
    x = cam["f"] * q[..., 0] / q[..., 2] + cam["width"] / 2 - x0 - 0.5
    y = cam["f"] * q[..., 1] / q[..., 2] + cam["height"] / 2 - y0 - 0.5
    v = map_coordinates(picture, [y, x], order=3).ravel()
    s, t = ((U - um) / HALF).ravel(), ((Z - zm) / HALF).ravel()
    basis = np.stack([np.ones(v.size), s, t, s * t, s * s, t * t], 1)
    rest = v - basis @ np.linalg.lstsq(basis, v, rcond=None)[0]
    rest = rest.reshape(U.shape) / v.mean()
    window = np.hanning(len(z))
    window /= window.sum()
    fr = np.arange(3.0, 7.01, 0.05)
    spectrum = (np.exp(-2j * np.pi * np.outer(fr, z)) * window) @ rest
    # the lines may be tilted a little: cycles per mm along u
    amplitude = np.max(
        [
            2 * np.abs((spectrum * np.exp(-2j * np.pi * g * u)).mean(1))
            for g in np.linspace(-0.12, 0.12, 13)
        ],
        0,
    )
    near = (fr > 4.7) & (fr < 5.3)
    off = ((fr > 3.0) & (fr < 4.1)) | ((fr > 5.9) & (fr < 7.0))
    return float(amplitude[near].max()), float(np.median(amplitude[off]))


def misfit(a, b):
    return max(a / b, b / a)


def verdict(found):
    """found[alpha] = {cell: (misfit layered, misfit blended)}: the registered rule."""
    passed, stopped = [], []
    for alpha, cells in found.items():
        layered = np.array([cells[n][0] for n in CELLS])
        mixes = np.array([cells[n] for n in MIXES])
        rules = (
            np.median(layered) <= 1.5,
            (layered <= 2).sum() >= 8,
            np.median(mixes[:, 0]) < np.median(mixes[:, 1]),
            cells["C100"][0] <= 2,
        )
        if all(rules):
            passed.append(alpha)
        stopped.append(cells["C100"][0] > 2)
    if passed:
        return "PASS"
    return "STOP" if all(stopped) else "FAIL"


def score(renders, photo):
    with open(photo + ".json") as f:
        meta = json.load(f)
    rgb = np.fromfile(photo + ".f32", "<f4").reshape(meta["h"], meta["w"], -1)
    with open(SCENE) as f:
        whole = dict(region_decoded=[0, 0, 0, 0], camera=json.load(f)["camera"])
    got = {}
    for folder in glob.glob(os.path.join(renders, "**", "facts.json"), recursive=True):
        with open(folder) as f:
            facts = json.load(f)
        picture = np.load(os.path.join(os.path.dirname(folder), "linear.npy"))
        got[facts["label"], facts["alpha"]] = picture, facts

    def rendered(label, alpha, um, zm, ch, share):
        picture, facts = got[label, alpha]
        return lines(camera(picture, facts["scale"], share, ch), facts, um, zm)[0]

    photo_ratio, floors = {}, {}
    for name in CELLS:
        _, um, zm = place(name)
        ch = CHANNEL.get(name, 1)
        cell, strip = (lines(rgb[..., ch], whole, u, zm) for u in (um, STRIP_U))
        photo_ratio[name] = cell[0] / strip[0]
        floors[name] = (cell[1] / cell[0], strip[1] / strip[0])
    out = {}
    for share in SPREADS:
        found = {}
        for alpha in ALPHAS:
            found[alpha] = {}
            print(f"\nspread {share}, roughness {alpha}")
            print(
                "cell        photo  layered  blended  misfit L  misfit B  floor cell, strip"
            )
            for name in CELLS:
                _, um, zm = place(name)
                ch = CHANNEL.get(name, 1)
                strip = rendered(f"strip-{zm:.0f}", alpha, STRIP_U, zm, ch, share)
                variants = ("layered", "blended") if name in MIXES else ("pure",) * 2
                ratio = [
                    rendered(f"{name}-{v}", alpha, um, zm, ch, share) / strip
                    for v in variants
                ]
                off = [misfit(r, photo_ratio[name]) for r in ratio]
                found[alpha][name] = tuple(off)
                print(
                    f"{name:11s}{photo_ratio[name]:6.2f}{ratio[0]:9.2f}{ratio[1]:9.2f}"
                    f"{off[0]:10.2f}{off[1]:10.2f}   {floors[name][0]:.2f}, {floors[name][1]:.2f}"
                )
            layered = [found[alpha][n][0] for n in CELLS]
            mixes = np.array([found[alpha][n] for n in MIXES])
            print(
                f"median misfit layered {np.median(layered):.2f}, within 2: "
                f"{sum(v <= 2 for v in layered)} of 10; mixes layered "
                f"{np.median(mixes[:, 0]):.2f} blended {np.median(mixes[:, 1]):.2f}; "
                f"C100 {found[alpha]['C100'][0]:.2f}"
            )
        out[share] = verdict(found)
    print(f"\nRESULT (spread {SPREAD}): {out[SPREAD]}")
    print(
        "beside it, not judged: "
        + ", ".join(f"spread {s} {out[s]}" for s in out if s != SPREAD)
    )


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="what", required=True)
    r = sub.add_parser("render")
    r.add_argument("alpha", type=float)
    r.add_argument("group")
    r.add_argument("out")
    t = sub.add_parser("time")
    t.add_argument("out")
    o = sub.add_parser("time-one")
    o.add_argument("variant", choices=["before", "blended", "layered"])
    o.add_argument("out")
    for q in (t, o):
        q.add_argument("--samples", type=int, default=2)
    s = sub.add_parser("score")
    s.add_argument("renders")
    s.add_argument("photo")
    a = ap.parse_args()
    if a.what == "render":
        render(a.alpha, a.group, a.out)
    elif a.what == "time":
        timing(a.out, a.samples)
    elif a.what == "time-one":
        time_one(a.variant, a.out, a.samples)
    else:
        score(a.renders, a.photo)


if __name__ == "__main__":
    main()
