#!/usr/bin/env python3
"""Render one scene file with Mitsuba 3: the printed block with its relief, the plastics' measured optics, rough
surfaces, area lights with a place and a size, and a thin-lens camera. One path tracer does reflection and the light
inside the plastic together. No noise is added or removed.

python render.py SCENE.json OUT [--minutes M] [--spp N]
Writes OUT/c<channel>_b<batch>.npy, skips batches already there (so a stopped run goes on), and OUT/linear.npy."""

import argparse
import json
import os
import sys
import tempfile
import time

import numpy as np

import geometry as g

N_REFR = 1.459
BATCH = 128
# the medium's grid: x along the face, z in height; the finer z only where a cell has a plastic per sub-layer
GRID_X, GRID_Z, GRID_Z_SUBLAYERS = 0.05, 0.05, 0.01


def variant(mi):
    mi.set_variant("llvm_ad_mono")


def surface(alpha):
    """The rough surface of printed plastic. Beckmann, not GGX: Mitsuba's GGX lost more (a white slab 0.63 for 0.70
    at alpha 0.2) and its visible-normal sampling gave outliers of 40 times the mean. Beckmann also reflects only once
    off the microfacets: light that meets the surface often from inside is lost in part (CYCLES.md, white furnace)."""
    return {
        "type": "roughdielectric",
        "distribution": "beckmann",
        "sample_visible": False,
        "alpha": alpha,
        "int_ior": N_REFR,
        "ext_ior": 1.0,
    }


def slab_reflectance(mi, sigma_t, albedo, alpha, spp=1024):
    """Radiance of a thick rough slab under uniform light of radiance 1, seen 10 degrees off its normal."""
    T = mi.ScalarTransform4f
    grey = lambda v: {"type": "spectrum", "value": float(v)}
    s = mi.load_dict(
        {
            "type": "scene",
            "integrator": {"type": "volpath", "max_depth": -1, "rr_depth": 16},
            "slab": {
                "type": "cube",
                "to_world": T().translate([0, 0, -3]).scale([60, 60, 3]),
                "bsdf": surface(alpha),
                "interior": {
                    "type": "homogeneous",
                    "sigma_t": grey(sigma_t),
                    "albedo": grey(albedo),
                    "phase": {"type": "isotropic"},
                },
            },
            "sky": {"type": "constant", "radiance": {"type": "uniform", "value": 1.0}},
            "sensor": {
                "type": "perspective",
                "fov": 1.0,
                "to_world": T().look_at(
                    origin=[0, -17.6, 100], target=[0, 0, 0], up=[0, 1, 0]
                ),
                "film": {
                    "type": "hdrfilm",
                    "width": 8,
                    "height": 8,
                    "rfilter": {"type": "box"},
                    "pixel_format": "luminance",
                },
                "sampler": {"type": "independent"},
            },
        }
    )
    return float(np.array(mi.render(s, spp=spp, seed=1)).mean())


def sublayer_rows(cells, z0, z1):
    """Heights of the mesh rows that a cell of several sub-layers needs within [z0, z1]: every sub-layer boundary
    and the middle of every bead."""
    rows = []
    for _, _, c, e, _, heights in cells:
        lo, hi, total = max(c, z0), min(e, z1), sum(heights)
        if len(heights) < 2 or hi <= lo:
            continue
        edges = np.r_[0, np.cumsum(heights)]
        phases = np.r_[edges[:-1], (edges[:-1] + edges[1:]) / 2]
        layers = np.arange(np.floor(lo / total), np.ceil(hi / total) + 1)
        v = (layers[:, None] * total + phases).ravel()
        rows.append(v[(v >= lo - 1e-9) & (v <= hi + 1e-9)])
    return np.round(np.concatenate(rows), 5) if rows else np.zeros(0)


def material_grid(cells, box):
    """Which material is where, on a grid along x and z (constant through the depth), rows bottom up. A cell is
    [x0, x1, z0, z1, material, sublayer heights bottom up]; its material is one index, or one per sub-layer, each
    then filling its own height of every layer (layers counted from z = 0, as the relief)."""
    x0, x1, _, _, z0, z1 = box
    dz = GRID_Z_SUBLAYERS if any(np.ndim(c[4]) for c in cells) else GRID_Z
    nx = max(int(round((x1 - x0) / GRID_X)), 1)
    nz = max(int(round((z1 - z0) / dz)), 1)
    xs = x0 + (np.arange(nx) + 0.5) * (x1 - x0) / nx
    zs = z0 + (np.arange(nz) + 0.5) * (z1 - z0) / nz
    mat = np.full((nz, nx), np.ravel(cells[-1][4])[0])
    for a, b, c, e, m, heights in cells:
        rows, cols = (zs >= c) & (zs < e), (xs >= a) & (xs < b)
        if not np.ndim(m):
            mat[np.ix_(rows, cols)] = m
            continue
        phase = np.mod(zs, sum(heights))
        edges = np.r_[0, np.cumsum(heights)]
        for one, lo, hi in zip(m, edges[:-1], edges[1:], strict=True):
            mat[np.ix_(rows & (phase >= lo) & (phase < hi), cols)] = one
    return mat


def build(spec, tmp):
    """Meshes and media volumes of the scene file, as files; returns the list of shapes and volumes."""
    parts = []
    for i, blk in enumerate(spec["blocks"]):
        box = blk["box"]
        x0, x1, y0, y1, z0, z1 = box
        cells = blk.get("cells") or [[x0, x1, z0, z1, blk.get("material", 0), [0.2]]]
        window = blk.get("window", [[x0, x1], [y0, y1], [z0, z1]])
        fine = blk.get("fine", 0.5)
        seams = (
            sorted({e for c in cells for e in c[:2]} | {x0, x1})
            if blk.get("relief", True)
            else []
        )
        kx = g.knots(
            x0,
            x1,
            min(fine * 3, 0.5),
            0.5,
            [window[0]] if blk.get("relief", True) else [],
        )
        kx = np.unique(
            np.r_[
                kx, seams, [e + d for e in seams for d in np.linspace(-0.21, 0.21, 17)]
            ]
        )
        kx = kx[(kx >= x0) & (kx <= x1)]
        ky = g.knots(
            y0, y1, fine * 3, 0.5, [window[1]] if blk.get("relief", True) else []
        )
        kz = g.knots(z0, z1, fine, 0.5, [window[2]] if blk.get("relief", True) else [])
        if blk.get("relief", True):
            kz = np.unique(np.r_[kz, sublayer_rows(cells, *window[2])])
            kz = kz[(kz >= z0) & (kz <= z1)]

        def front(x, z, cells=cells, seams=seams, on=blk.get("relief", True)):
            x, z = np.broadcast_arrays(x, z)
            d = np.zeros(x.shape)
            if not on:
                return d
            for a, b, c, e, _, heights in cells:
                k = (x >= a) & (x <= b) & (z >= c) & (z <= e)
                d = np.where(k, g.stack(z, heights), d)
            for s in seams:
                d = np.maximum(d, g.groove(np.abs(x - s), g.WIDTH / 2))
            return d

        def side(y, z, cells=cells, on=blk.get("relief", True)):
            return g.stack(z, cells[-1][5]) if on else np.zeros(np.shape(z))

        def top(
            x,
            y,
            box=(x0, x1, y0, y1),
            angle=blk.get("top_angle", 45),
            on=blk.get("relief", True),
        ):
            return g.top_grooves(x, y, box, angle, 0.1) if on else np.zeros(np.shape(x))

        faces = g.ridged_box(box, kx, ky, kz, front, side, top)
        dark = set(blk.get("absorbing", ["bottom"]))
        shell = g.join([v for k, v in faces.items() if k not in dark])
        g.write_ply(os.path.join(tmp, f"shell{i}.ply"), *shell)
        g.write_ply(
            os.path.join(tmp, f"dark{i}.ply"), *g.join([faces[k] for k in sorted(dark)])
        )
        if blk.get("cavity"):
            a, b, c, d, e, f = blk["cavity"]
            inner = g.ridged_box(
                blk["cavity"],
                np.array([a, b]),
                np.array([c, d]),
                np.array([e, f]),
                lambda x, z: np.zeros(np.broadcast(x, z).shape),
                lambda y, z: np.zeros(np.shape(z)),
                lambda x, y: np.zeros(np.shape(x)),
            )
            v, t = g.join(list(inner.values()))
            g.write_ply(os.path.join(tmp, f"cavity{i}.ply"), v, t[:, ::-1])
        parts.append(dict(index=i, block=blk, grid=material_grid(cells, box)))
    return parts


def scene(mi, spec, parts, tmp, channel, alpha, spp):
    T = mi.ScalarTransform4f
    mats = spec["materials"]
    grey = lambda v: {"type": "spectrum", "value": float(v)}
    glass = surface(alpha)
    out = {
        "type": "scene",
        "integrator": {"type": "volpath", "max_depth": -1, "rr_depth": 16},
    }
    for p in parts:
        i, blk = p["index"], p["block"]
        x0, x1, y0, y1, z0, z1 = blk["box"]
        mapping = T().translate([x0, y0, z0]).scale([x1 - x0, y1 - y0, z1 - z0])
        vol = lambda k: {
            "type": "gridvolume",
            "grid": mi.VolumeGrid(
                np.array([m[k][channel] for m in mats], "f4")[p["grid"]][
                    :, None, :, None
                ]
            ),
            "filter_type": "nearest",
            "raw": True,
            "to_world": mapping,
        }
        medium = mi.load_dict(
            {
                "type": "heterogeneous",
                "sigma_t": vol("sigma_t"),
                "albedo": vol("albedo"),
                "phase": {"type": "isotropic"},
            }
        )
        out[f"shell{i}"] = {
            "type": "ply",
            "filename": os.path.join(tmp, f"shell{i}.ply"),
            "face_normals": True,
            "bsdf": glass,
            "interior": medium,
        }
        if blk.get("cavity"):
            out[f"cavity{i}"] = dict(
                out[f"shell{i}"], filename=os.path.join(tmp, f"cavity{i}.ply")
            )
        # a face bonded to the black part below it: nothing comes back
        out[f"dark{i}"] = {
            "type": "ply",
            "filename": os.path.join(tmp, f"dark{i}.ply"),
            "face_normals": True,
            "bsdf": {"type": "diffuse", "reflectance": grey(0)},
        }

    def quad(q):
        centre, a, b = (np.array(q[k], float) for k in ("centre", "a", "b"))
        n = np.cross(a, b)
        n /= np.linalg.norm(n)
        m = np.eye(4)
        m[:3, 0], m[:3, 1], m[:3, 2], m[:3, 3] = a, b, n, centre
        return T(m.tolist())

    for i, q in enumerate(spec.get("sheets", [])):
        out[f"sheet{i}"] = {
            "type": "rectangle",
            "to_world": quad(q),
            "bsdf": {
                "type": "twosided",
                "material": {"type": "diffuse", "reflectance": grey(q["albedo"])},
            },
        }
    for i, q in enumerate(spec["lights"]):
        if q["radiance"][channel] > 0:
            out[f"light{i}"] = {
                "type": "rectangle",
                "to_world": quad(q),
                "emitter": {"type": "area", "radiance": grey(q["radiance"][channel])},
            }
    cam = spec["camera"]
    right, down, fwd = (np.array(v, float) for v in cam["rows"])
    m = np.eye(4)
    m[:3, 0], m[:3, 1], m[:3, 2], m[:3, 3] = -right, -down, fwd, cam["eye"]
    crop = cam["crop"]
    out["sensor"] = {
        "type": "thinlens",
        "aperture_radius": cam["aperture_radius"],
        "focus_distance": float(cam["focus"]),
        "fov": float(2 * np.degrees(np.arctan(cam["width"] / 2 / cam["f"]))),
        "fov_axis": "x",
        "near_clip": 1.0,
        "far_clip": 1e5,
        "to_world": T(m.tolist()),
        "film": {
            "type": "hdrfilm",
            "width": cam["width"],
            "height": cam["height"],
            "crop_offset_x": crop[0],
            "crop_offset_y": crop[1],
            "crop_width": crop[2],
            "crop_height": crop[3],
            "rfilter": {"type": "box"},
            "pixel_format": "luminance",
        },
        "sampler": {"type": "independent", "sample_count": spp},
    }
    return mi.load_dict(out)


def run(spec, out, minutes=0.0, spp=0, log=print, threads=0):
    """Batches of samples, channel by channel, until spp or the time is used. Returns (linear image, facts)."""
    import drjit as dr
    import mitsuba as mi

    variant(mi)
    if threads:
        dr.set_thread_count(threads)
    os.makedirs(out, exist_ok=True)
    spp = spp or spec["spp"]
    start = time.time()
    times = []
    with tempfile.TemporaryDirectory() as tmp:
        parts = build(spec, tmp)
        scenes = [
            scene(mi, spec, parts, tmp, c, spec["alpha"], BATCH) for c in range(3)
        ]
        for b in range((spp + BATCH - 1) // BATCH):
            if minutes and b and time.time() - start > 60 * minutes:
                break
            for c in range(3):
                path = os.path.join(out, f"c{c}_b{b}.npy")
                if os.path.exists(path):
                    continue
                t = time.time()
                im = np.array(mi.render(scenes[c], spp=BATCH, seed=1 + 3 * b + c))
                dr.sync_thread()
                times.append(time.time() - t)
                np.save(
                    path + ".part.npy",
                    im.reshape(im.shape[0], im.shape[1]).astype("f4"),
                )
                os.replace(path + ".part.npy", path)
            log(f"batch {b + 1}: {time.time() - start:.0f} s")
    done = [
        [
            np.load(os.path.join(out, n))
            for n in sorted(os.listdir(out))
            if n.startswith(f"c{c}_b") and "part" not in n
        ]
        for c in range(3)
    ]
    image = np.stack([np.mean(d, 0) for d in done], -1)
    np.save(os.path.join(out, "linear.npy"), image.astype("f4"))
    crop = spec["camera"]["crop"]
    facts = dict(
        spp=BATCH * min(len(d) for d in done),
        pixels=crop[2] * crop[3],
        batch_seconds=[round(t, 3) for t in times],
        samples_per_second=round(
            BATCH * crop[2] * crop[3] / float(np.median(times[1:] or times)), 0
        )
        if times
        else None,
    )
    if len(done[1]) > 3:
        half = [np.mean(done[1][k::2], 0) for k in (0, 1)]
        level = np.maximum((half[0] + half[1]) / 2, 1e-6)
        facts["noise_green_median_relative"] = float(
            np.median(np.abs(half[0] - half[1]) / 2 / level)
        )
    return image, facts


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("scene")
    ap.add_argument("out")
    ap.add_argument("--minutes", type=float, default=0)
    ap.add_argument("--spp", type=int, default=0)
    ap.add_argument("--alpha", type=float, help="roughness instead of the scene file's")
    ap.add_argument("--threads", type=int, default=0)
    ap.add_argument(
        "--scale",
        type=int,
        default=1,
        help="render this many times finer, for sensor.py",
    )
    a = ap.parse_args()
    with open(a.scene) as f:
        spec = json.load(f)
    spec["alpha"] = a.alpha or spec["alpha"]
    if a.scale > 1:
        cam = spec["camera"]
        for k in ("f", "width", "height"):
            cam[k] *= a.scale
        cam["crop"] = [v * a.scale for v in cam["crop"]]
        a.spp = a.spp or spec["spp"] // a.scale**2
    _, facts = run(
        spec, a.out, a.minutes, a.spp, lambda s: print(s, flush=True), a.threads
    )
    # what a camera model needs to go on from linear.npy (float, linear sRGB, unclipped, no denoiser)
    batches = facts["spp"] // BATCH
    facts.update(scale=a.scale, camera=spec["camera"], alpha=spec["alpha"])
    facts["seeds"] = [[1 + 3 * b + c for c in range(3)] for b in range(batches)]
    with open(os.path.join(a.out, "facts.json"), "w") as f:
        json.dump(facts, f, indent=1)
    print(json.dumps({k: v for k, v in facts.items() if k != "batch_seconds"}))


if __name__ == "__main__":
    sys.exit(main())
