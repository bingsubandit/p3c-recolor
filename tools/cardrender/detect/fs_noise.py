#!/usr/bin/env python3
"""Scratch (branch fscenes-scratch, never main): one scene in independent batches of samples, then the same photos at
growing sample counts. python fs_noise.py render NAME SEED OUT MINUTES | photos OUT PHOTOS TAGS"""
import copy, json, os, sys, tempfile, time
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import draw as draws, stage, views  # noqa: E402

BASE = stage.surroundings


def cloth(gap, black=0.035, height=170.0):
    """A hanging black cloth behind the card: lying on the back foot, then up along the card's back at `gap` mm."""
    def add(draw):
        out = BASE(draw)
        out = [o for o in out if o["verts"][:, 1].min() < 100]  # nothing behind that the cloth would cut
        plan = stage.card(); s = plan["size"]; rng = np.random.default_rng(draw["seed"] + 9)
        w, h, d = plan["width"], plan["height"], s["depth"]
        prof = [(d + 90 + gap, -1.9), (d + s["footBack"] + 0.3 + gap, -1.6), (d + s["footBack"] + 0.3 + gap, 0.2),
                (d + 0.4 + gap, 2.0), (d + 0.3 + gap, h + 0.3), (d + 5 + gap, h + 30), (d + 12 + gap, height)]
        # the cloth's line from the table up, finely cut, with waves that vanish where it touches
        prof = np.array(prof[1:])
        seg = np.r_[0, np.cumsum(np.hypot(*np.diff(prof, axis=0).T))]
        t = np.linspace(0, seg[-1], 120); y, z = np.interp(t, seg, prof[:, 0]), np.interp(t, seg, prof[:, 1])
        x = np.arange(-160, w + 161, 3.0); wave = stage.ripples(rng, 6, 5.0)
        gx, gz = np.meshgrid(x, z); gy = np.tile(y[:, None], (1, len(x)))
        gy = gy + np.maximum(wave(gx, gz) + 2, 0) * np.clip((gz - h) / 25, 0, 1)
        v = np.stack([gx, gy, gz], -1).reshape(-1, 3); ny, nx = gx.shape
        i = np.arange((ny - 1) * nx).reshape(ny - 1, nx)[:, :-1].ravel()
        out.append(dict(verts=v, faces=np.stack([i, i + 1, i + nx + 1, i + nx], 1), colour=(black,) * 3))
        return out
    return add


def scene(name):
    if name == "line":
        return draws.line_scene()
    d = draws.scene("ordinary", 6, salt="fs-noise")
    v = dict(azimuth=6.0, elevation=27.0, roll=-2.0, share=0.5, focus_error=0.0)
    v["distance"] = stage.distance_of(v, stage.card())
    d = dict(d, name=name, view=v, paper=True, occluder=None)
    stage.surroundings = cloth(0.0 if name == "touch" else 40.0)
    return d


KIND = os.environ.get('KIND', 'walk')
DEN = KIND == 'den'
BG = [4, 4] if DEN else [8, 8, 16, 32]
CARD = [] if DEN else [64, 64, 128, 256]
SIZES = list(np.cumsum(CARD))


def box_of(spec):
    """Region of the card, its foot and a margin in sensor px: x0, y0, w, h (even)."""
    c = (np.array(spec["truth"]["corners"]) + 0.5) * 2
    lo, hi = c.min(0), c.max(0)
    px = np.linalg.norm(c[1] - c[0]) / 119
    x0, y0 = int(max(lo[0] - 14 * px, 0)) // 2 * 2, int(max(lo[1] - 16 * px, 0)) // 2 * 2
    x1, y1 = int(min(hi[0] + 14 * px, 4032)) // 2 * 2, int(min(hi[1] + 14 * px, 3024)) // 2 * 2
    return [x0, y0, x1 - x0, y1 - y0]


def render(name, seed, out, minutes):
    import bpy, scene as sc
    os.makedirs(out, exist_ok=True)
    if not DEN:
        import fs_surface; fs_surface.use(KIND)
    draw = scene(name); spec = stage.spec(draw); start = time.time(); rows = []; cam = spec["camera"]
    box = box_of(spec)
    with tempfile.TemporaryDirectory() as tmp:
        b = views.prepare(draw, spec, tmp)
        b.render.use_persistent_data = True
        if DEN:
            b.view_layers[0].cycles.denoising_store_passes = True
        else:
            b.cycles.caustics_reflective = b.cycles.caustics_refractive = False
        rows.append(("build", 0, time.time() - start))

        def one(path, n, sd, region):
            t = time.time()
            sc.film(b, spec, 4032, 3024, cam["f"] * 2, region)
            b.cycles.seed, b.cycles.samples = sd, n
            b.render.filepath = os.path.join(tmp, "shot.exr")
            bpy.ops.render.render(write_still=True)
            ch = views.read_exr(b.render.filepath)
            guides = {"albedo": np.stack([ch[f"ViewLayer.Denoising Albedo.{c}"] for c in "RGB"], -1), "normal": np.stack([ch[f"ViewLayer.Denoising Normal.{c}"] for c in "XYZ"], -1)} if DEN else {}
            np.savez(path, **guides, **{g: np.stack([ch[f"ViewLayer.Combined_{g}.{c}"] for c in "RGB"], -1).astype("f2") for g in stage.GROUPS})
            rows.append((os.path.basename(path), n, (time.time() - t) / n)); print("TIMES", rows[-1], flush=True)
            return rows[-1][2]
        for k, n in enumerate(BG):
            one(os.path.join(out, f"g{k}.npz"), n, 1000 * (seed + 1) + k, None)
        each = 0
        for k, n in enumerate(CARD):
            if k and time.time() - start + n * each * 1.05 > minutes * 60:
                break
            each = one(os.path.join(out, f"c{k}.npz"), n, 1000 * (seed + 1) + 100 + k, box)
    json.dump(dict(times=rows, box=box, facts=views.facts_of(draw, spec, 0, seed, views.SCALE, {})), open(os.path.join(out, "facts.json"), "w"))


def photos(src, out, tagdir):
    import glob
    import snap, dng
    os.makedirs(out, exist_ok=True)
    full = json.load(open(os.path.join(src, "facts.json"))); facts = full["facts"]; x0, y0, w, h = full["box"]
    tags = dict(json.load(open(sorted(glob.glob(tagdir + "/*.json"))[0])), Orientation=1)

    def means(prefix, sizes):
        total, n = None, 0
        for k, size in enumerate(sizes):
            p = os.path.join(src, f"{prefix}{k}.npz")
            if not os.path.exists(p):
                return
            z = np.load(p); part = {g: z[g].astype("f4") * size for g in z.files}
            total = part if total is None else {g: total[g] + part[g] for g in part}; n += size
            mean = {g: v / n for g, v in total.items()}
            if DEN:
                import denoise
                d = denoise.Denoiser(); mean = {g: d(mean[g], mean["albedo"], mean["normal"]) for g in stage.GROUPS}
            yield n, mean, not os.path.exists(os.path.join(src, f"{prefix}{k + 1}.npz"))

    def shots(mean, tag, kinds):
        for i in range(16):
            for kind in kinds:
                if kind == "z" and i > 3:
                    continue
                rng = np.random.default_rng([77, i, facts["draw"]["seed"]])
                raw, drawn = snap.make(mean, facts, tags, rng, 5000 + i + (100 if kind == "s" else 0), kind != "z")
                name = f"{facts['draw']['name']}-{tag}{kind}-{i:02d}"
                dng.write(os.path.join(out, name + ".detect-only.dng"), raw, tags)
                json.dump(dict(facts["truth"], drawn=drawn, source="rendered"), open(os.path.join(out, name + ".truth.json"), "w"))
                print(name, flush=True)
    for n, ground, last in means("g", BG):
        if DEN:
            shots(ground, f"{KIND}{os.environ.get('SEED', '0')}c{n:04d}", "ns" if last else "n")
    for n, card, last in means("c", CARD):
        whole = {g: v.copy() for g, v in ground.items()}
        for g in whole:
            whole[g][y0:y0 + h, x0:x0 + w] = card[g]
        shots(whole, f"{KIND}{os.environ.get('SEED', '0')}c{n:04d}", "ns" if last else "n")


if __name__ == "__main__":
    if sys.argv[1] == "render":
        render(sys.argv[2], int(sys.argv[3]), sys.argv[4], float(sys.argv[5]))
    else:
        photos(*sys.argv[2:5])
