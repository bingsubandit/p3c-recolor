"""The detection pilot's scenes: the card the app gives users today (card_today.json) on white paper, on a table or a
creased cloth, with things behind it, seen from three places. A scene file as render/ uses them (the plastics), plus
matt objects around. Units mm, z up, the card's face at y = 0, the camera at y < 0."""

import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
for folder in ("..", "../render", "../cycles"):
    sys.path.insert(0, os.path.join(HERE, folder))

import card as card_optics  # noqa: E402
import lightfit  # noqa: E402
import make_scene  # noqa: E402
import photos  # noqa: E402

# the phone photo: sensor 4032 x 3024, decoded by the app at half that; f fitted on the Dec 13 photos (decoded px)
WIDTH, HEIGHT, F = 2016, 1512, 1626.0
FLOOR = -1.5
ALPHA = 0.2  # the middle of the unmeasured fine roughness
VIEWS = dict(
    front=dict(azimuth=0, elevation=20, distance=125, roll=0, ground="wood"),
    tilted=dict(azimuth=-35, elevation=38, distance=140, roll=8, ground="cloth"),
    small=dict(azimuth=10, elevation=22, distance=240, roll=-3, ground="wood"),
)
GROUPS = [f"ceiling{i}" for i in range(4)] + [f"wall{i}" for i in range(4)]
GROUPS += ["window", "small0", "small1"]
# two neighbouring wall lamps of the wall the camera's right side faces
WINDOW_LAMPS = (33, 34)


def card():
    with open(os.path.join(HERE, "card_today.json")) as f:
        return json.load(f)


def materials_and_cells(plan):
    """Plastics of the strips and cells, homogenised per recipe, and the face's rectangles [x0, x1, z0, z1, material,
    sublayer heights]."""
    with open(card_optics.OPTICS) as f:
        opt = json.load(f)
    mut = np.array(opt["mut"])
    mus = mut * np.array(opt["albedo"])
    materials, cells = [], []

    def material(slots, ratios):
        t = sum(r * mut[s - 1] for s, r in zip(slots, ratios))
        q = sum(r * mus[s - 1] for s, r in zip(slots, ratios))
        materials.append(dict(sigma_t=t.tolist(), albedo=(q / t).tolist()))
        return len(materials) - 1

    black = material([card_optics.BLACK_SLOT], [1])
    white = material([card_optics.WHITE_SLOT], [1])
    height = plan["height"]
    for s in plan["strips"]:
        m = black if s["kind"] == "black" else white
        cells.append([s["u0"], s["u1"], 0, height, m, [0.2]])
    for c in plan["cells"]:
        # the higher slot on top, each with its share of the 0.2 mm layer
        heights = [0.2 * r for _, r in sorted(zip(c["slots"], c["ratios"]))]
        m = material(c["slots"], c["ratios"])
        cells.append([c["u0"], c["u1"], height - c["v1"], height - c["v0"], m, heights])
    return materials, cells, black


def camera(view, plan):
    w, h = plan["width"], plan["height"]
    target = np.array([w / 2, 0, h / 2])
    ahead = -photos.direction(view["azimuth"], view["elevation"])
    eye = target - view["distance"] * ahead
    right = np.cross(ahead, [0, 0, 1])
    right /= np.linalg.norm(right)
    down = np.cross(ahead, right)
    roll = np.radians(view["roll"])
    right, down = (
        np.cos(roll) * right - np.sin(roll) * down,
        np.sin(roll) * right + np.cos(roll) * down,
    )
    return dict(
        eye=eye.tolist(),
        rows=np.stack([right, down, ahead]).tolist(),
        f=F,
        width=WIDTH,
        height=HEIGHT,
        aperture_radius=make_scene.APERTURE,
        focus=float(view["distance"]),
    )


def project(cam, points):
    """Decoded pixels, pixel (i, j) covering [i, i + 1]."""
    p = (np.asarray(points, float) - cam["eye"]) @ np.array(cam["rows"]).T
    return cam["f"] * p[:, :2] / p[:, 2:] + [cam["width"] / 2, cam["height"] / 2]


def truth(cam, plan):
    """The card's face corners (top left first) and every strip's and cell's outline, in the app's pixel convention
    (pixel (i, j) has its centre at (i, j))."""
    height = plan["height"]

    def quad(u0, u1, v0, v1):
        z0, z1 = height - v1, height - v0
        points = [(u0, 0, z1), (u1, 0, z1), (u1, 0, z0), (u0, 0, z0)]
        return (project(cam, points) - 0.5).tolist()

    return dict(
        corners=quad(0, plan["width"], 0, height),
        strips=[quad(s["u0"], s["u1"], 0, height) for s in plan["strips"]],
        cells=[quad(c["u0"], c["u1"], c["v0"], c["v1"]) for c in plan["cells"]],
    )


def spec(name):
    view, plan = VIEWS[name], card()
    w, h, size = plan["width"], plan["height"], plan["size"]
    depth, thick = size["depth"], size["footThickness"]
    materials, cells, black = materials_and_cells(plan)
    cam = camera(view, plan)
    foot = [-size["footSide"], w + size["footSide"], -size["footFront"]]
    foot += [depth + size["footBack"], -thick, -0.001]
    tab = [w / 2 - size["tabWide"] / 2, w / 2 + size["tabWide"] / 2]
    tab += [-size["footFront"] - size["tabDeep"], -size["footFront"], -thick, -0.001]
    every = [[0, w], [0, depth], [0, h]]
    blocks = [
        dict(
            box=[0, w, 0, depth, 0, h],
            cells=cells,
            fine=0.04,
            window=every,
            top_angle=135,
        ),
        dict(
            box=foot,
            material=black,
            fine=0.15,
            window=[foot[0:2], foot[2:4], foot[4:6]],
            top_angle=135,
        ),
        dict(box=tab, material=black, relief=False),
    ]
    lights, _ = lightfit.room((w / 2, 0), FLOOR)
    lamps = [dict(q) for q in lights] + photos.small_lamps()
    lamps = [
        {k: np.asarray(q[k], float).tolist() for k in ("centre", "a", "b")}
        for q in lamps
    ]
    return dict(
        name=f"detect-{name}",
        materials=materials,
        blocks=blocks,
        sheets=[make_scene.phone(cam)],
        lights=[dict(q, radiance=[1, 1, 1]) for q in lamps],
        camera=cam,
        view=view,
        truth=truth(cam, plan),
    )


def group_of(i):
    """The light group of lamp i (48 of the room, then the two small ones)."""
    if i >= 48:
        return f"small{i - 48}"
    if i in WINDOW_LAMPS:
        return "window"
    if i < 16:  # ceiling, 4 x 4, by quarter
        return f"ceiling{(i // 4 // 2) * 2 + (i % 4) // 2}"
    return f"wall{(i - 16) // 8}"


def heightfield(rng, x0, x1, y0, y1, step, z, waves, amplitude):
    """A crumpled sheet: a grid at height z plus `waves` random ripples (length 30 to 150 mm) of total height
    `amplitude` mm, nowhere above z + amplitude."""
    x, y = np.arange(x0, x1 + step, step), np.arange(y0, y1 + step, step)
    gx, gy = np.meshgrid(x, y)
    out = np.zeros(gx.shape)
    for _ in range(waves):
        length, angle = rng.uniform(30, 150), rng.uniform(0, np.pi)
        along = gx * np.cos(angle) + gy * np.sin(angle)
        out += np.sin(2 * np.pi * along / length + rng.uniform(0, 2 * np.pi))
    out *= amplitude / max(np.abs(out).max(), 1e-9)
    verts = np.stack([gx, gy, z + out], -1).reshape(-1, 3)
    ny, nx = gx.shape
    i = np.arange((ny - 1) * nx).reshape(ny - 1, nx)[:, :-1].ravel()
    faces = np.stack([i, i + 1, i + nx + 1, i + nx], 1)
    return verts, faces


def box_mesh(centre, half, turn):
    c, s = np.cos(turn), np.sin(turn)
    corners = (
        np.array([[x, y, z] for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]) * half
    )
    verts = corners @ np.array([[c, s, 0], [-s, c, 0], [0, 0, 1]]) + centre
    faces = [
        [0, 1, 3, 2],
        [4, 6, 7, 5],
        [0, 4, 5, 1],
        [2, 3, 7, 6],
        [0, 2, 6, 4],
        [1, 5, 7, 3],
    ]
    return verts, np.array(faces)


def surroundings(name):
    """[(verts, faces, linear colour)] of the matt things around the card."""
    view, plan = VIEWS[name], card()
    rng = np.random.default_rng(list(name.encode()))
    cx = plan["width"] / 2
    out = []
    # the white paper, A4 lying across, a little crumpled, its highest point under the foot
    paper = heightfield(rng, cx - 150, cx + 150, -105, 105, 2.0, FLOOR - 0.65, 4, 0.6)
    out.append((*paper, (lightfit.PAPER_ALBEDO,) * 3))
    if view["ground"] == "cloth":
        ground = heightfield(
            rng, cx - 600, cx + 600, -450, 700, 4.0, FLOOR - 8, 14, 6.0
        )
        out.append((*ground, (0.55, 0.53, 0.5)))
    else:
        ground = heightfield(
            rng, cx - 600, cx + 600, -450, 700, 300.0, FLOOR - 1.5, 1, 0.0
        )
        out.append((*ground, (0.36, 0.22, 0.11)))
    # things behind, further back than the paper
    for _ in range(28):
        half = rng.uniform([8, 8, 8], [70, 40, 90])
        centre = [
            cx + rng.uniform(-420, 420),
            rng.uniform(170, 600),
            FLOOR + half[2] - 2,
        ]
        colour = np.clip(rng.uniform(0.02, 0.6) * rng.uniform(0.5, 1.5, 3), 0.01, 0.85)
        out.append((*box_mesh(centre, half, rng.uniform(0, np.pi)), tuple(colour)))
    return out
