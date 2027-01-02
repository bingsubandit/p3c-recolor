"""What is held over the card (draw.listed, cover "end" and "middle") and the scenes without a readable card
(scene_list.NO_CARD): the things that look most like a card, at the card's place. Each is plain geometry in matt
colours; every size and colour here is an assumption. Units mm, z up, the card's face at y = 0, the camera at y < 0."""

import numpy as np

import setting
import stage

# skin: linear reflectance of a medium skin tone (assumption)
SKIN, DARK, WHITE = (0.45, 0.3, 0.22), (0.03, 0.03, 0.034), (0.75, 0.75, 0.75)
BOARD_Y, BOARD = 0.6, (0.035,) * 3
# the scenes that still show a card, and what is done to it
POSED = {
    "two-cards": "two",
    "card-lying": "lying",
    "foot-up": "foot-up",
    "card-end-hidden": "shown",
    "card-half-hidden": "shown",
}


def part(mesh, colour):
    return dict(verts=mesh[0], faces=mesh[1], colour=colour)


def box(x0, x1, y0, y1, z0, z1, colour):
    centre = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2]
    half = [(x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2]
    return part(stage.box_mesh(centre, half, 0.0), colour)


def finger(tip, axis, radius, long):
    """A round finger: a rod with a domed end at `tip`, running `long` mm along `axis`."""
    axis = axis / np.linalg.norm(axis)
    u = np.cross(axis, [0.0, 0.0, 1.0])
    u /= np.linalg.norm(u)
    v = np.cross(axis, u)
    around = np.linspace(0, 2 * np.pi, 48, endpoint=False)
    circle = np.cos(around)[:, None] * u + np.sin(around)[:, None] * v
    dome = np.linspace(-np.pi / 2, 0, 9)
    rings = [
        tip + radius * (1 + np.sin(a)) * axis + radius * np.cos(a) * circle
        for a in dome
    ]
    rings.append(tip + long * axis + radius * circle)
    verts = np.concatenate(rings)
    n = len(around)
    faces = [
        [k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i]
        for k in range(len(rings) - 1)
        for i in range(n)
    ]
    return verts, np.array(faces)


def fold(at, towards, wide, tall, seed):
    """A fold of cloth: an upright creased sheet facing the camera."""
    right = np.cross(towards, [0.0, 0.0, 1.0])
    right /= np.linalg.norm(right)
    s, t = np.meshgrid(
        np.arange(-wide / 2, wide / 2 + 0.35, 0.35),
        np.arange(-tall / 2, tall / 2 + 0.35, 0.35),
    )
    bulge = 3 * setting.noise(s, t, seed, 9.0) + setting.weave(s, t, seed + 1)
    verts = at + s[..., None] * right + t[..., None] * np.array([0, 0, 1.0])
    verts = (verts + bulge[..., None] * towards).reshape(-1, 3)
    rows, cols = s.shape
    i = np.arange((rows - 1) * cols).reshape(rows - 1, cols)[:, :-1].ravel()
    return verts, np.stack([i, i + 1, i + cols + 1, i + cols], 1)


def cover(q, cam, plan, seed):
    """The thing of draw["cover"] in front of the face: on the line from the camera to the point `at` of the face's
    middle height, `out` mm before it. A finger ends there and comes from beside the card, from outside the picture."""
    target = np.array([q["at"], 0.0, plan["height"] / 2])
    towards = np.array(cam["eye"]) - target
    towards /= np.linalg.norm(towards)
    at = target + q["out"] * towards
    if q["kind"] == "finger":
        # across the picture, towards that end's side and upwards
        right, down = np.array(cam["rows"])[:2]
        axis = q["side"] * right - q["rise"] * down
        return part(finger(at, axis, q["wide"] / 2, 500.0), SKIN)
    return part(fold(at, towards, q["wide"], plan["height"] + 24, seed), DARK)


def stripes(rng, plan):
    """White stripes of irregular widths and spacing on black cloth."""
    width, height = plan["width"], plan["height"]
    out = [box(-6, width + 6, BOARD_Y, 4, stage.FLOOR, height + 4, BOARD)]
    x = float(rng.uniform(0, 5))
    while x < width - 8:
        wide = float(rng.uniform(3, 8))
        out.append(box(x, x + wide, 0, BOARD_Y, stage.FLOOR, height, WHITE))
        x += wide + float(rng.uniform(6, 20))
    return out


def swatch_print(rng, plan):
    """Our palette print: a white plate with a grid of coloured squares."""
    width, height = plan["width"], plan["height"]
    out = [box(0, width, BOARD_Y, 4, stage.FLOOR, height + 4, WHITE)]
    columns = int(width // 14)
    for i in range(columns):
        for j in range(2):
            x, z = 3 + 14 * i, 1 + 11 * j
            colour = tuple(rng.uniform(0.02, 0.8, 3))
            out.append(box(x, x + 10, 0, BOARD_Y, z, z + 9, colour))
    return out


def barcode_ruler(rng, plan):
    """A label with bars of random width, and a ruler's ticks on the paper in front of it."""
    width, height = plan["width"], plan["height"]
    out = [box(0, width, BOARD_Y, 2, stage.FLOOR, height + 3, WHITE)]
    x = 4.0
    while x < width - 7:
        wide = float(rng.uniform(0.5, 3))
        out.append(box(x, x + wide, 0, BOARD_Y, 2, height, DARK))
        x += wide + float(rng.uniform(0.7, 3))
    z = stage.FLOOR - 0.3
    out.append(box(0, width, -20, -8, z, z + 0.2, (0.7, 0.6, 0.3)))
    for i in range(int(width)):
        deep = 6 if i % 10 == 0 else 3
        out.append(box(i, i + 0.25, -8 - deep, -8, z, z + 0.25, DARK))
    return out


def keyboard(rng, plan):
    """A dark board with three rows of keys at 19 mm, lying on the paper."""
    width = plan["width"]
    z = stage.FLOOR - 0.3
    out = [box(-20, width + 20, -20, 42, z, z + 3, (0.25,) * 3)]
    for row in range(3):
        for i in range(int(width // 19) + 2):
            x = -18 + 19 * i + 5 * row
            y = -17 + 19 * row
            out.append(box(x, x + 16, y, y + 16, z + 3, z + 7, DARK))
    return out


def checker(rng, plan):
    width, height = plan["width"], plan["height"]
    out = []
    size = height / 2
    for i in range(int(width // size)):
        for j in range(2):
            colour = DARK if (i + j) % 2 else WHITE
            x, z = i * size, j * size
            out.append(box(x, x + size, 0, 3, z, z + size, colour))
    return out


def striped_cloth(rng, plan):
    """The bundled cloth itself with white stripes, where the card would stand."""
    behind = dict(
        x0=-30, x1=plan["width"] + 60, height=45.0, gap=-plan["size"]["depth"]
    )
    verts, faces = setting.shirt(behind, plan, int(rng.integers(2**31)))
    period = float(rng.uniform(8, 16))
    light = verts[faces[:, 0], 0] % period < period * float(rng.uniform(0.25, 0.5))
    return [part((verts, faces[light]), WHITE), part((verts, faces[~light]), DARK)]


MADE = {
    "stripes-dark-cloth": stripes,
    "swatch-print": swatch_print,
    "barcode-ruler": barcode_ruler,
    "keyboard": keyboard,
    "striped-cloth": striped_cloth,
    "checker-tiles": checker,
    "empty-cloth-paper": lambda rng, plan: [],
}


def instead(what, plan, seed):
    """The parts of a scene without a card that stand where it would."""
    return MADE[what](np.random.default_rng([seed, 30]), plan) if what in MADE else []


def pose(blender, what, plan):
    """The card's objects (block0: face, block1: foot, block2: tab) as the scene `what` has them."""
    import bpy
    from mathutils import Matrix

    blocks = [o for o in bpy.data.objects if o.name.startswith("block")]
    kind = POSED.get(what, "gone" if what else "shown")
    width, height = plan["width"], plan["height"]
    if kind == "gone":
        for o in blocks:
            bpy.data.objects.remove(o)
    elif kind == "two":
        for o in blocks:
            other = o.copy()
            blender.collection.objects.link(other)
            other.matrix_world = Matrix.Translation((width + stage.GAP_TWO, -8, 0))
    elif kind == "lying":
        # face up, the foot's front edge highest, resting on the paper
        turn = Matrix.Rotation(-np.pi / 2, 4, "X")
        lift = plan["size"]["depth"] + plan["size"]["footBack"] + stage.FLOOR
        for o in blocks:
            o.matrix_world = Matrix.Translation((0, 0, lift)) @ turn
    elif kind == "foot-up":
        flip = Matrix.Translation((width, 0, height + stage.FLOOR))
        for o in blocks:
            o.matrix_world = flip @ Matrix.Rotation(np.pi, 4, "Y")
