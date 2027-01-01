"""What stands around the card in a scene of scene_list.py (draw.listed): paper or the bare ground under it, a heap of
cloth behind it or the open table, and what shades it. Every surface's texture is relief in the mesh, lit by the
renderer. Dicts as stage.surroundings gives them. Units mm, z up, the card's face at y = 0.

The relief's sizes were chosen so that the made photos' noise and plainness fall in the range of the real development
photos (noise.py); they are not measurements of our paper or cloth."""

import numpy as np

import assets
import stage

import lightfit  # stage sets the path to it

# yarn spacing and height of a plain weave
WEAVE = dict(pitch=0.8, depth=0.15)
# paper's fibres and a table's pores: rms height and correlation length
PAPER_GRAIN = dict(rms=0.008, length=0.4)
WOOD_GRAIN = dict(rms=0.008, length=0.6)
# the cloth rises from its ends over this length
END_RISE = 15.0
# least distance between the cloth and what it touches
CONTACT = 0.05
WALL_Y = 260.0


def noise(x, y, seed, length):
    """Smooth random relief of unit rms with correlation length about `length`."""
    n = 512
    nodes = np.random.default_rng(seed).standard_normal((n, n))
    u, v = np.asarray(x) / length, np.asarray(y) / length
    i, j = np.floor(u).astype(int), np.floor(v).astype(int)
    a, b = u - i, v - j
    a, b = a * a * (3 - 2 * a), b * b * (3 - 2 * b)
    at = lambda p, q: nodes[p % n, q % n]
    out = (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b)
    out += (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b
    # the rms of this interpolation of unit normals
    return out / 0.743


def weave(s, t, seed):
    """Height in [0, depth] of a plain weave at (s along one yarn, t along the other), yarns not quite straight."""
    p = WEAVE["pitch"]
    s = s + 0.25 * p * noise(s, t, seed, 5.0)
    t = t + 0.25 * p * noise(s, t, seed + 1, 5.0)
    return WEAVE["depth"] / 2 * (1 + np.sin(np.pi * s / p) * np.sin(np.pi * t / p))


def grain(x, y, seed, kind):
    return kind["rms"] * noise(x, y, seed, kind["length"])


def step_of(view):
    """Mesh step of a textured surface: finer when the camera is near."""
    return 0.25 if view["f"] / view["distance"] >= 7 else 0.35


def footprint(cam, z, bounds):
    """The rectangle [x0, x1, y0, y1] of the plane at height `z` that the camera sees, within `bounds`."""
    rows, eye = np.array(cam["rows"]), np.array(cam["eye"])
    w, h, f = cam["width"], cam["height"], cam["f"]
    seen = []
    for px in np.linspace(0, w, 9):
        for py in np.linspace(0, h, 9):
            ray = rows.T @ [(px - w / 2) / f, (py - h / 2) / f, 1.0]
            if ray[2] < -1e-6:
                seen.append(eye + ray * (z - eye[2]) / ray[2])
            else:  # above the horizon: as far as the bounds go
                seen.append(eye + ray * 1e5)
    p = np.array(seen)[:, :2]
    x0, y0 = np.clip(p.min(0) - 20, bounds[0::2], bounds[1::2])
    x1, y1 = np.clip(p.max(0) + 20, bounds[0::2], bounds[1::2])
    return [float(x0), float(x1), float(y0), float(y1)]


def colouring(q):
    """{colour} or {texture, tile} of a surface as draw.listed names it."""
    if "texture" in q:
        return dict(texture=q["texture"], tile=q["tile"])
    return dict(colour=(q["colour"],) * 3)


def profile(behind, depth, height, size):
    """The cloth's cross-section behind the card as (y, z) points, from its foot in front to its foot at the back: up
    the card's back at `gap` mm from it, over a heap `behind["height"]` high and down to the table."""
    front = depth + behind["gap"] + WEAVE["depth"] + CONTACT
    # near the card it rests on the back of the foot (or the turned card's tab), else on the table
    reach = depth + size["footBack"] + size["tabDeep"]
    low = stage.FLOOR + 0.1 if front - WEAVE["depth"] > reach else 0.2
    top = behind["height"]
    return np.array(
        [
            (front, low),
            (front, height + 0.5),
            (front + 0.15 * top, max(top, height + 2)),
            (front + 0.55 * top, 0.85 * top),
            (front + 1.2 * top, stage.FLOOR + 0.1),
        ]
    )


def heap(behind, plan, step, seed):
    """(verts, faces) of the cloth. Its ends are open and fall to the table; folds grow above the card; the weave
    stands out of the sheet."""
    line = profile(behind, plan["size"]["depth"], plan["height"], plan["size"])
    along = np.r_[0, np.cumsum(np.hypot(*np.diff(line, axis=0).T))]
    t = np.arange(0, along[-1] + step, step).clip(max=along[-1])
    y, z = (np.interp(t, along, line[:, k]) for k in (0, 1))
    # the sheet's outward normal, towards the card on the front
    dy, dz = np.gradient(y), np.gradient(z)
    ny, nz = -dz, dy
    norm = np.maximum(np.hypot(ny, nz), 1e-9)
    ny, nz = ny / norm, nz / norm
    x = np.arange(behind["x0"], behind["x1"] + step, step)
    gx, gt = np.meshgrid(x, t)
    gy, gz = (np.tile(v[:, None], (1, len(x))) for v in (y, z))
    end = np.minimum(gx - behind["x0"], behind["x1"] - gx)
    rise = np.maximum(np.sqrt(np.clip(end / END_RISE, 0, 1)), 0.02)
    gz = stage.FLOOR + 0.1 + (gz - stage.FLOOR - 0.1) * rise
    rng = np.random.default_rng(seed)
    folds = stage.ripples(rng, 6, 5.0)
    free = np.clip((gz - plan["height"]) / 25, 0, 1)
    gy = gy + np.maximum(folds(gx, gz) + 2, 0) * free
    bump = weave(gx, gt, seed)
    gy = gy + bump * ny[:, None]
    gz = gz + bump * nz[:, None]
    verts = np.stack([gx, gy, gz], -1).reshape(-1, 3)
    rows, cols = gx.shape
    i = np.arange((rows - 1) * cols).reshape(rows - 1, cols)[:, :-1].ravel()
    return verts, np.stack([i, i + 1, i + cols + 1, i + cols], 1)


def under(draw, cam, plan):
    """Paper on a table, or the table or ground cloth itself."""
    cx, step, seed = plan["width"] / 2, step_of(draw["view"]), draw["seed"]
    out = []
    rng = np.random.default_rng([seed, 20])
    ground = (
        dict(texture=draw["ground"], tile=draw["ground_tile"])
        if draw["ground"]
        else dict(colour=draw["ground_colour"])
    )
    fabric = draw["ground"] is None or draw["ground"] in assets.FABRICS
    if draw["paper"]:
        # A4 lying across, crumpled and folded, nowhere above the foot's underside
        wave = stage.ripples(rng, 4, 0.3)
        verts, faces = stage.heightfield(
            cx - 150,
            cx + 150,
            -105,
            105,
            step,
            lambda x, y: (
                stage.FLOOR
                - 0.35
                + wave(x, y)
                - stage.creases(draw["folds"], x - cx, y)
                + grain(x, y, seed, PAPER_GRAIN)
            ),
        )
        out.append(
            dict(verts=verts, faces=faces, colour=(lightfit.PAPER_ALBEDO,) * 3)
        )
        deep = max(
            (f["width"] * np.tan(np.radians(f["slope"])) for f in draw["folds"]),
            default=0,
        )
        level = stage.FLOOR - 0.7 - deep
    else:
        if fabric:
            height = stage.FLOOR - WEAVE["depth"] - 0.02
            relief = lambda x, y: height + weave(x, y, seed)
        else:
            height = stage.FLOOR - 4 * WOOD_GRAIN["rms"]
            relief = lambda x, y: height + grain(x, y, seed, WOOD_GRAIN)
        seen = footprint(cam, stage.FLOOR, [cx - 250, cx + 250, -200, 150])
        verts, faces = stage.heightfield(*seen, step, relief)
        out.append(dict(verts=verts, faces=faces, **colouring(ground)))
        level = stage.FLOOR - 1.0
    verts, faces = stage.heightfield(
        cx - 600, cx + 600, -450, 700, 50.0, lambda x, y: np.full(x.shape, level)
    )
    out.append(dict(verts=verts, faces=faces, **colouring(ground)))
    return out


def surroundings(draw, cam):
    plan = stage.card()
    cx, behind = plan["width"] / 2, draw["behind"]
    rng = np.random.default_rng([draw["seed"], 21])
    out = under(draw, cam, plan)
    if behind["kind"] == "cloth":
        verts, faces = heap(behind, plan, step_of(draw["view"]), draw["seed"])
        out.append(dict(verts=verts, faces=faces, **colouring(behind)))
        # things further back
        for _ in range(int(rng.integers(0, 16))):
            half = rng.uniform([8, 8, 8], [70, 40, 90])
            centre = [
                cx + rng.uniform(-420, 420),
                rng.uniform(280, 600),
                stage.FLOOR - 1 + half[2],
            ]
            verts, faces = stage.box_mesh(centre, half, rng.uniform(0, np.pi))
            colour = tuple(rng.uniform(0.02, 0.8, 3))
            out.append(dict(verts=verts, faces=faces, colour=colour))
    else:  # the open table: only the far background
        wall = np.array(
            [(x, WALL_Y, z) for z in (stage.FLOOR - 2, 500) for x in (-600, 600)]
        ) + [cx, 0, 0]
        faces = np.array([[0, 1, 3, 2]])
        out.append(dict(verts=wall, faces=faces, **colouring(behind)))
    skin, black = (0.45, 0.3, 0.22), (0.05, 0.05, 0.05)
    for verts, faces in stage.occluder(draw, plan):
        colour = skin if draw["occluder"]["kind"] == "hand" else black
        out.append(dict(verts=verts, faces=faces, colour=colour, hidden=True))
    return out
