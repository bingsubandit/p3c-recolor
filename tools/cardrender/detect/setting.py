"""What stands around the card in a scene of scene_list.py (draw.listed): paper or the bare ground under it, a bundled
T-shirt behind it or the open table, and what shades it. Every surface's texture is relief in the mesh, lit by the
renderer. Dicts as stage.surroundings gives them. Units mm, z up, the card's face at y = 0.

The relief's sizes were chosen so that the made photos' noise and plainness fall in the range of the real development
photos (noise.py); they are not measurements of our paper or cloth."""

import numpy as np

import assets
import nocard
import stage

import lightfit  # stage sets the path to it

# yarn spacing and height of a plain weave
WEAVE = dict(pitch=0.8, depth=0.15)
# paper's fibres and a table's pores: rms height and correlation length
PAPER_GRAIN = dict(rms=0.008, length=0.4)
WOOD_GRAIN = dict(rms=0.008, length=0.6)
# The T-shirt mound: the shape the twins of the real photos were made with (an assumption set from those photos' outline
# of the cloth, not measured). The crest's height along the cloth, at these places between its ends:
CREST_AT = [-24, -12, 10, 45, 80, 120, 205]
CREST = [8, 26, 48, 56, 46, 36, 30]
# its mesh, its depth behind the card, the length over which it falls to the table at an end, its distance from the card
# when it touches
SHIRT_STEP, SHIRT_DEEP, SHIRT_END, CONTACT = 0.3, 125.0, 14.0, 0.3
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


def shirt(behind, plan, seed):
    """(verts, faces) of a bundled T-shirt resting `behind["gap"]` behind the card's back: a mound from x0 to x1 about
    `behind["height"]` high, its height over (x, y), with folds of two sizes and a fine weave."""
    x = np.arange(behind["x0"], behind["x1"], SHIRT_STEP)
    y = np.arange(0, SHIRT_DEEP, SHIRT_STEP)
    gx, gy = np.meshgrid(x, y)
    big = noise(gx, gy, seed, 28.0)
    small = noise(gx + 0.6 * gy, gy, seed + 1, 9.0)
    share = (np.array(CREST_AT) - CREST_AT[0]) / (CREST_AT[-1] - CREST_AT[0])
    at = behind["x0"] + share * (behind["x1"] - behind["x0"])
    crest = np.interp(x, at, CREST) * behind["height"] / max(CREST)
    # steep from the table to about the card's height, then back to the crest
    rise = 0.34 * (1 - np.exp(-y / 1.2))
    rise += 0.66 * np.sin(np.pi / 2 * np.clip(y / 60, 0, 1))
    fall = np.clip((SHIRT_DEEP - y) / 45, 0, 1) ** 0.5
    z = (rise * fall)[:, None] * crest[None]
    soft = np.clip(y / 10, 0, 1)[:, None]
    z = z + soft * (5.0 * big + 1.5 * small)
    edge = np.sqrt(np.clip((gx - behind["x0"]) / SHIRT_END, 0, 1))
    edge *= np.sqrt(np.clip((behind["x1"] - gx) / SHIRT_END, 0, 1))
    z = stage.FLOOR + 0.2 + np.maximum(z, 0.5) * np.maximum(edge, 0.02)
    # length along the cloth is more than y on the steep part: the yarns follow it
    z = z + 0.8 * weave(gx, gy + np.abs(z), seed + 2)
    size = plan["size"]
    front = size["depth"] + CONTACT + behind["gap"]
    # the foot and the tab under it stay free: the sheet starts on the foot's back part
    reach = size["depth"] + size["footBack"] + size["tabDeep"] + 0.5
    z = np.maximum(z, np.where(gy + front < reach, 0.3, stage.FLOOR + 0.2))
    verts = np.stack([gx, gy + front, z], -1).reshape(-1, 3)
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
        out.append(dict(verts=verts, faces=faces, colour=(lightfit.PAPER_ALBEDO,) * 3))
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
    plan = stage.card_of(draw)
    cx, behind = plan["width"] / 2, draw["behind"]
    rng = np.random.default_rng([draw["seed"], 21])
    out = under(draw, cam, plan)
    if behind["kind"] == "cloth":
        verts, faces = shirt(behind, plan, draw["seed"])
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
    if draw.get("cover"):
        out.append(nocard.cover(draw["cover"], cam, plan, draw["seed"]))
    if draw.get("what"):
        out += nocard.instead(draw["what"], plan, draw["seed"])
    skin, black = (0.45, 0.3, 0.22), (0.05, 0.05, 0.05)
    for verts, faces in stage.occluder(draw, plan):
        colour = skin if draw["occluder"]["kind"] == "hand" else black
        out.append(dict(verts=verts, faces=faces, colour=colour, hidden=True))
    return out
