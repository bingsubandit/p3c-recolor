"""The detection scenes: the card the app gives users today (card.json), with the print's irregularity and cell
colours of one draw (draw.py), on creased paper on a textured table, in a photographed room (assets.py), with lamps of a
size and place and sometimes a hand or phone between them and the card. A scene file as render/ uses them (the
plastics), plus matt objects around. Units mm, z up, the card's face at y = 0, the camera at y < 0."""

import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
for folder in ("..", "../render", "../cycles"):
    sys.path.insert(0, os.path.join(HERE, folder))

import assets  # noqa: E402
import card as card_optics  # noqa: E402
import lightfit  # noqa: E402
import make_scene  # noqa: E402
import photos  # noqa: E402

# the phone photo: sensor 4032 x 3024, decoded by the app at half that; f fitted on the Dec 13 photos (decoded px)
WIDTH, HEIGHT, F = 2016, 1512, 1626.0
FLOOR = -1.5
# the light groups of a render: the room picture, the window and two lamps
GROUPS = ["world", "window", "lamp0", "lamp1"]
# the middle of the card's face
TARGET = photos.TARGET


# between the two cards of the scene "two-cards"
GAP_TWO = 14.0
# the card the app gives today: the default set's
FULL = "12345"


def card(key=FULL):
    """The card planned from the filaments `key` (cards.json; card_plan_dump.sim.ts), with its number of rows."""
    if key == FULL:
        plan = card_optics.layout()
    else:
        with open(os.path.join(HERE, "cards.json")) as f:
            plan = json.load(f)[key]
    return dict(plan, key=key, rows=round(plan["height"] / 10))


def card_of(draw):
    """The card of a draw; today's full card where the draw does not say."""
    return card((draw or {}).get("card", FULL))


def filament_extinctions():
    with open(card_optics.OPTICS) as f:
        return np.array(json.load(f)["mut"])


def materials_and_cells(plan, draw=None):
    """Plastics of the strips and cells and the face's rectangles [x0, x1, z0, z1, material, sublayer heights]. A cell
    has one plastic per component, the higher slot on top, each with its share of the 0.2 mm layer (material: a list,
    bottom up; one index for a pure cell). With a draw: its plastics for the cells' components and its print's edge
    places, each of the two rows by itself; without: the filaments' own optics. A turned card (draw["turned"]) shows
    its back: the same block turned by 180 degrees about the vertical, so the face is mirrored along u."""
    with open(card_optics.OPTICS) as f:
        opt = json.load(f)
    mut = np.array(opt["mut"])
    albedo = np.array(opt["albedo"])

    def filament(slot):
        return dict(sigma_t=mut[slot - 1].tolist(), albedo=albedo[slot - 1].tolist())

    materials = [filament(card_optics.BLACK_SLOT), filament(card_optics.WHITE_SLOT)]
    black, white = 0, 1
    cells = []
    component = (
        {} if draw else {card_optics.BLACK_SLOT: black, card_optics.WHITE_SLOT: white}
    )
    height, rows = plan["height"], plan["rows"]
    tall = height / rows

    def plastic(slot):
        if slot not in component:
            materials.append(draw["plastics"][slot - 1] if draw else filament(slot))
            component[slot] = len(materials) - 1
        return component[slot]

    turned = bool(draw and draw.get("turned"))

    def rectangle(u0, u1, row, m, heights):
        if draw:
            u0, u1 = (
                u + draw["offsets"].get(str(round(u, 3)), [0, 0])[row] for u in (u0, u1)
            )
        z0 = tall * (rows - 1 - row)
        if turned:
            u0, u1 = plan["width"] - u1, plan["width"] - u0
        cells.append([u0, u1, z0, z0 + tall, m, heights])

    for s in plan["strips"]:
        m = black if s["kind"] == "black" else white
        for row in range(rows):
            rectangle(s["u0"], s["u1"], row, m, [0.2])
    for c in plan["cells"]:
        row = int((c["v0"] + c["v1"]) / 2 // tall)
        parts = sorted(zip(c["slots"], c["ratios"]))
        heights = [0.2 * r for _, r in parts]
        m = [plastic(s) for s, _ in parts]
        rectangle(c["u0"], c["u1"], row, m if len(m) > 1 else m[0], heights)
    return materials, cells, black


def camera(view, plan):
    w, h = plan["width"], plan["height"]
    # a scene of two cards looks at the middle of both
    target = np.array([view.get("span", w) / 2, 0, h / 2])
    ahead = -photos.direction(view["azimuth"], view["elevation"])
    eye = target - view["distance"] * ahead
    right = np.cross(ahead, [0, 0, 1])
    right /= np.linalg.norm(right)
    down = np.cross(ahead, right)
    f = view.get("f", F)
    roll = np.radians(view["roll"])
    right, down = (
        np.cos(roll) * right - np.sin(roll) * down,
        np.sin(roll) * right + np.cos(roll) * down,
    )
    rows = np.stack([right, down, ahead])
    if "place" in view:
        rows = panned(rows, eye, f, view["place"], plan)
    return dict(
        eye=eye.tolist(),
        rows=rows.tolist(),
        f=f,
        width=WIDTH,
        height=HEIGHT,
        aperture_radius=make_scene.APERTURE,
        focus=float(view["distance"] * (1 + view.get("focus_error", 0))),
    )


# the least distance of the card's face from the picture's edge, decoded px
MARGIN = 40


def outline(plan):
    """The corners of the card with its foot, as printed."""
    w, h, size = plan["width"], plan["height"], plan["size"]
    points = [(u, y, h) for u in (0, w) for y in (0, size["depth"])]
    points += [
        (u, y, z)
        for u in (-size["footSide"], w + size["footSide"])
        for y in (-size["footFront"], size["depth"] + size["footBack"])
        for z in (-size["footThickness"], 0)
    ]
    return np.array(points, float)


def panned(rows, eye, f, place, plan):
    """The camera turned about its own position so that the card stands off the picture's middle: `place` in
    [-1, 1] x [-1, 1] of the room the card and its foot leave to the edges."""
    face = outline(plan)
    middle = np.array([WIDTH, HEIGHT]) / 2

    def seen(rows):
        p = (face - eye) @ rows.T
        return np.abs(f * p[:, :2] / p[:, 2:])

    def turned(yaw, pitch):
        right, down, ahead = rows
        right, ahead = (
            np.cos(yaw) * right + np.sin(yaw) * ahead,
            np.cos(yaw) * ahead - np.sin(yaw) * right,
        )
        down, ahead = (
            np.cos(pitch) * down + np.sin(pitch) * ahead,
            np.cos(pitch) * ahead - np.sin(pitch) * down,
        )
        return np.stack([right, down, ahead])

    room = np.maximum(middle - seen(rows).max(0) - MARGIN, 0)
    angle = np.arctan(np.asarray(place) * room / f)
    # a turned camera stretches what is away from the middle: less, until the face is inside
    while np.any(seen(turned(*angle)) > middle - MARGIN) and np.abs(angle).max() > 1e-3:
        angle = angle * 0.9
    return turned(*angle)


def project(cam, points):
    """Decoded pixels, pixel (i, j) covering [i, i + 1]."""
    p = (np.asarray(points, float) - cam["eye"]) @ np.array(cam["rows"]).T
    return cam["f"] * p[:, :2] / p[:, 2:] + [cam["width"] / 2, cam["height"] / 2]


def truth(cam, plan, turned=False):
    """The card's face corners (top left first) and every strip's and cell's outline, in the app's pixel convention
    (pixel (i, j) has its centre at (i, j)). The corners are those of the face seen; on a turned card the strips and
    cells are where the mirrored face has them."""
    height = plan["height"]

    def quad(u0, u1, v0, v1):
        z0, z1 = height - v1, height - v0
        points = [(u0, 0, z1), (u1, 0, z1), (u1, 0, z0), (u0, 0, z0)]
        return (project(cam, points) - 0.5).tolist()

    def along(x):
        if turned:
            return plan["width"] - x["u1"], plan["width"] - x["u0"]
        return x["u0"], x["u1"]

    return dict(
        corners=quad(0, plan["width"], 0, height),
        strips=[quad(*along(s), 0, height) for s in plan["strips"]],
        cells=[quad(*along(c), c["v0"], c["v1"]) for c in plan["cells"]],
    )


def inside(view, plan):
    """Whether the card with its foot is MARGIN / 2 inside the picture."""
    c = project(camera(view, plan), outline(plan))
    return bool(
        c.min() > MARGIN / 2
        and (c.max(0) < [WIDTH - MARGIN / 2, HEIGHT - MARGIN / 2]).all()
    )


def distance_of(view, plan):
    """The camera's distance at which the corner furthest to a side is view["share"] / 2 of the picture's width from
    its middle: the card fills about that share and stays in the frame."""
    d = F * plan["width"] / (view["share"] * WIDTH)
    for _ in range(20):
        cam = camera(dict(view, distance=d, focus_error=0), plan)
        x = np.array(truth(cam, plan)["corners"])[:, 0]
        d *= 2 * np.abs(x - WIDTH / 2).max() / (view["share"] * WIDTH)
    return float(d)


def lamp_quad(q):
    """{centre, a, b} of a lamp of draw.lamp, facing the middle of the card's face."""
    out = photos.direction(q["azimuth"], q["elevation"])
    a = np.cross(out, [0.0, 0.0, 1.0])
    a *= q["side"] / 2 / np.linalg.norm(a)
    b = np.cross(a, out)
    b *= q["side"] / 2 / np.linalg.norm(b)
    centre = TARGET + q["distance"] * out
    if np.cross(a, b) @ out > 0:
        b = -b
    return dict(centre=centre.tolist(), a=a.tolist(), b=b.tolist())


def spec(draw):
    plan = card_of(draw)
    w, h, size = plan["width"], plan["height"], plan["size"]
    depth, thick = size["depth"], size["footThickness"]
    materials, cells, black = materials_and_cells(plan, draw)
    cam = camera(draw["view"], plan)
    foot = [-size["footSide"], w + size["footSide"], -size["footFront"]]
    foot += [depth + size["footBack"], -thick, -0.001]
    tab = [w / 2 - size["tabWide"] / 2, w / 2 + size["tabWide"] / 2]
    ends = [-size["footFront"] - size["tabDeep"], -size["footFront"]]
    if draw.get("turned"):
        ends = [depth - y for y in reversed(ends)]
    tab += [*ends, -thick, -0.001]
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
    return dict(
        name=f"detect-{draw['name']}",
        materials=materials,
        blocks=blocks,
        sheets=[make_scene.phone(cam)],
        lights=[
            dict(
                lamp_quad(draw["lamps"][g]),
                group=g,
                radiance=[1, 1, 1],
                onto=draw["lamps"][g].get("onto"),
            )
            for g in GROUPS[1:]
        ],
        camera=cam,
        alpha=draw["alpha"],
        draw=draw,
        truth=truth_of(draw, cam, plan),
    )


def truth_of(draw, cam, plan):
    """The truth of a scene: the card's; of a listed one also the white strips the camera sees, why a scene without a
    readable card has none, and the corners of a second card."""
    turned = draw.get("turned", False)
    out = dict(truth(cam, plan, turned), card=plan["key"])
    if "white" in draw:
        out["white"] = draw["white"]
    what = draw.get("what")
    if what:
        out["unreadable"] = what
    if what == "two-cards":
        points = np.array(
            [(u, 0, z) for u, z in ((0, 1), (1, 1), (1, 0), (0, 0))], float
        ) * [plan["width"], 0, plan["height"]]
        points += [plan["width"] + GAP_TWO, -8, 0]
        out["second"] = (project(cam, points) - 0.5).tolist()
    return out


def heightfield(x0, x1, y0, y1, step, height):
    """A grid sheet: vertices at height(x, y)."""
    x, y = np.arange(x0, x1 + step, step), np.arange(y0, y1 + step, step)
    gx, gy = np.meshgrid(x, y)
    verts = np.stack([gx, gy, height(gx, gy)], -1).reshape(-1, 3)
    ny, nx = gx.shape
    i = np.arange((ny - 1) * nx).reshape(ny - 1, nx)[:, :-1].ravel()
    faces = np.stack([i, i + 1, i + nx + 1, i + nx], 1)
    return verts, faces


def ripples(rng, waves, amplitude):
    """A function of (x, y) in [-amplitude, amplitude]: `waves` random ripples of length 30 to 150 mm."""
    k = [
        (rng.uniform(30, 150), rng.uniform(0, np.pi), rng.uniform(0, 7))
        for _ in range(waves)
    ]

    def at(x, y):
        out = sum(
            np.sin(2 * np.pi * (x * np.cos(a) + y * np.sin(a)) / length + p)
            for length, a, p in k
        )
        return out * amplitude / max(waves, 1)

    return at


def creases(folds, x, y):
    """Depth of straight folds below a flat sheet: a V of the fold's width and slope."""
    out = np.zeros(x.shape)
    for f in folds:
        a = np.radians(f["angle"])
        d = np.abs((x - f["x"]) * np.sin(a) - (y - f["y"]) * np.cos(a))
        deep = f["width"] * np.tan(np.radians(f["slope"]))
        out = np.maximum(out, deep * np.maximum(1 - d / f["width"], 0))
    return out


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


def hand(at, along, across, up, turn):
    """A palm and four fingers as boxes, about 85 x 180 mm, in the plane of `along` and `across`, turned by `turn`."""
    c, s = np.cos(turn), np.sin(turn)
    u, v = c * along + s * across, -s * along + c * across
    parts = [(0.0, -35.0, 42.0, 50.0)]
    parts += [(x, 52.0, 9.0, 37.0) for x in (-33.0, -11.0, 11.0, 33.0)]
    out = []
    for x, y, wide, long in parts:
        verts, faces = box_mesh((0, 0, 0), (wide, long, 12.0), 0.0)
        verts = at + verts @ np.stack([u, v, up]) + x * u + y * v
        out.append((verts, faces))
    return out


def occluder(draw, plan):
    """The meshes of what is held between lamp1 and the card."""
    q = draw["occluder"]
    if q is None:
        return []
    out = photos.direction(
        draw["lamps"]["lamp1"]["azimuth"], draw["lamps"]["lamp1"]["elevation"]
    )
    along = np.cross(out, [0.0, 0.0, 1.0])
    along /= np.linalg.norm(along)
    across = np.cross(out, along)
    at = np.array([q["at"] * plan["width"], 0.0, plan["height"] / 2])
    at = at + q["height"] * out + q["off"][0] * along + q["off"][1] * across
    if q["kind"] == "hand":
        return hand(at, along, across, out, np.radians(q["turn"]))
    turn = np.radians(q["turn"])
    u = np.cos(turn) * along + np.sin(turn) * across
    v = -np.sin(turn) * along + np.cos(turn) * across
    verts, faces = box_mesh((0, 0, 0), (36.0, 73.0, 4.0), 0.0)
    return [(at + verts @ np.stack([u, v, out]), faces)]


def surroundings(draw):
    """The matt things around the card: dicts of verts, faces and either a linear `colour` or a `texture` (asset id)
    with its `tile` in mm; `hidden` ones cast shadows but the camera does not see them."""
    plan = card()
    rng = np.random.default_rng(draw["seed"])
    cx = plan["width"] / 2
    out = []

    def add(mesh, **kw):
        out.append(dict(verts=mesh[0], faces=mesh[1], **kw))

    drop = max(
        (f["width"] * np.tan(np.radians(f["slope"])) for f in draw["folds"]), default=0
    )
    if draw["paper"]:
        # the white paper, A4 lying across, crumpled and folded, nowhere above the foot's underside
        wave = ripples(rng, 4, 0.3)
        paper = heightfield(
            cx - 150,
            cx + 150,
            -105,
            105,
            2.0,
            lambda x, y: FLOOR - 0.35 + wave(x, y) - creases(draw["folds"], x - cx, y),
        )
        add(paper, colour=(lightfit.PAPER_ALBEDO,) * 3)
    else:
        drop = -0.5  # the card stands on the table itself
    wave = ripples(rng, 14, 6.0 if draw["ground"] in assets.FABRICS else 0.0)
    top = (
        FLOOR
        - 0.7
        - drop
        - np.abs(wave(*np.meshgrid(*2 * [np.arange(-200, 201, 4.0)]))).max()
    )
    ground = heightfield(
        cx - 600, cx + 600, -450, 700, 4.0, lambda x, y: top + wave(x, y)
    )
    add(ground, texture=draw["ground"], tile=draw["ground_tile"])
    # things behind, further back than the paper
    for _ in range(int(rng.integers(0, 16))):
        half = rng.uniform([8, 8, 8], [70, 40, 90])
        centre = [cx + rng.uniform(-420, 420), rng.uniform(170, 600), top + half[2]]
        mesh = box_mesh(centre, half, rng.uniform(0, np.pi))
        if rng.random() < 0.5:
            textures = assets.WOODS + assets.FABRICS
            add(mesh, texture=textures[rng.integers(len(textures))], tile=300.0)
        else:
            add(mesh, colour=tuple(np.clip(rng.uniform(0.02, 0.8, 3), 0.01, 0.85)))
    skin, black = (0.45, 0.3, 0.22), (0.05, 0.05, 0.05)
    for mesh in occluder(draw, plan):
        add(
            mesh,
            colour=skin if draw["occluder"]["kind"] == "hand" else black,
            hidden=True,
        )
    return out
