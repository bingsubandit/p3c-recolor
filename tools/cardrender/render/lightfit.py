"""The light of one photo, estimated from its bare paper: a room of area lights of unknown, non-negative radiance.

The paper's radiance at a point is albedo / pi times what the lights give it, with the object's shadows (rays against
its blocks). That is linear in the radiances: non-negative least squares on relative errors, smoothed between
neighbouring lights, the weight of the smoothing chosen by leaving out one sector of the paper at a time. Paper shading
says little about lights low on the horizon or behind the object, so the estimate is weak there."""

import numpy as np
from scipy.optimize import nnls

PAPER_ALBEDO = 0.8
HALF, HEIGHT = (
    1500.0,
    1500.0,
)  # the room: an assumption (3 x 3 m, lights 1.5 m above the table)
SUB = 6  # points per light and direction for the form factor


def room(centre, floor):
    """The lights as {centre, a, b} with a x b into the room, and pairs of neighbours."""
    cx, cy = centre
    lights, pairs = [], []

    def face(origin, du, dv, nu, nv):
        start = len(lights)
        for j in range(nv):
            for i in range(nu):
                c = origin + du * (i + 0.5) / nu + dv * (j + 0.5) / nv
                a, b = du / nu / 2, dv / nv / 2
                if (
                    np.dot(np.cross(a, b), np.array([cx, cy, floor + HEIGHT / 2]) - c)
                    < 0
                ):
                    b = -b
                lights.append(dict(centre=c, a=a, b=b))
                k = start + j * nu + i
                if i:
                    pairs.append((k - 1, k))
                if j:
                    pairs.append((k - nu, k))

    x0, x1, y0, y1 = cx - HALF, cx + HALF, cy - HALF, cy + HALF
    top = floor + HEIGHT
    ex, ey, ez = np.eye(3)
    face(np.array([x0, y0, top]), ex * 2 * HALF, ey * 2 * HALF, 4, 4)
    for origin, along in (
        ([x0, y0, floor], ex),
        ([x0, y1, floor], ex),
        ([x0, y0, floor], ey),
        ([x1, y0, floor], ey),
    ):
        face(np.array(origin, float), along * 2 * HALF, ez * HEIGHT, 4, 2)
    return lights, pairs


def blocked(p, q, boxes):
    """Does the segment p -> q (n, 3) pass through any box [x0, x1, y0, y1, z0, z1]?"""
    d = q - p
    d = np.where(np.abs(d) < 1e-9, 1e-9, d)
    out = np.zeros(len(p), bool)
    for x0, x1, y0, y1, z0, z1 in boxes:
        a = (np.array([x0, y0, z0]) - p) / d
        b = (np.array([x1, y1, z1]) - p) / d
        enter, leave = np.minimum(a, b).max(1), np.maximum(a, b).min(1)
        out |= (leave > np.maximum(enter, 0)) & (enter < 1)
    return out


def transfer(points, lights, boxes, facing=(0, 0, 1), albedo=PAPER_ALBEDO):
    """Matrix (points, lights): radiance of a matt surface facing `facing` per unit light radiance."""
    off = (np.arange(SUB) + 0.5) / SUB * 2 - 1
    u, v = (w.ravel() for w in np.meshgrid(off, off))
    out = np.zeros((len(points), len(lights)))
    for j, light in enumerate(lights):
        q = light["centre"] + u[:, None] * light["a"] + v[:, None] * light["b"]
        normal = np.cross(light["a"], light["b"])
        area = 4 * np.linalg.norm(normal) / len(u)
        normal = normal / np.linalg.norm(normal)
        p = np.repeat(points, len(q), 0)
        t = np.tile(q, (len(points), 1))
        d = t - p
        r2 = (d * d).sum(1)
        cos_p = np.maximum(d @ np.array(facing, float) / np.sqrt(r2), 0)
        cos_l = np.maximum(-(d @ normal) / np.sqrt(r2), 0)
        g = cos_p * cos_l * area / r2 * ~blocked(p, t, boxes)
        out[:, j] = albedo / np.pi * g.reshape(len(points), len(q)).sum(1)
    return out


def upright(points, lights, boxes, floor, centre, albedo, cell=10.0, half=150.0):
    """Radiance of a matt upright surface facing -y: the lights it sees, and the paper that sends their light up."""
    off = np.arange(-half + cell / 2, half, cell)
    gx, gy = np.meshgrid(centre[0] + off, centre[1] + off)
    paper = np.stack([gx.ravel(), gy.ravel(), np.full(gx.size, floor)], 1)
    lit = transfer(paper, lights, boxes)
    out = transfer(points, lights, boxes, (0, -1, 0), albedo)
    for i, p in enumerate(points):
        d = paper - p
        r2 = (d * d).sum(1)
        form = np.maximum(-d[:, 1], 0) * np.maximum(-d[:, 2], 0) / r2**2 * cell**2
        form *= ~blocked(
            np.repeat(p[None] + [0, -0.05, 0], len(paper), 0),
            paper + [0, 0, 0.01],
            boxes,
        )
        out[i] += albedo / np.pi * (form @ lit)
    return out


def solve(a, b, smooth, weight, extra=None, target=()):
    """Non-negative radiances; `a` on relative errors, `extra` rows are already relative with value `target`."""
    aw = a / b[:, None]
    big = np.vstack(
        [aw, np.sqrt(weight) * smooth] + ([extra] if extra is not None else [])
    )
    return nnls(
        big, np.r_[np.ones(len(b)), np.zeros(len(smooth)), target], maxiter=20000
    )[0]


def fit(points, values, centre, floor, boxes, walls=None):
    """values: (points, 3) linear paper readings; walls: (unit, readings) of surfaces other than the paper, unit
    (rows, lights, 3) being what each light of radiance 1 makes of each row (`upright` for a matt wall, or renders),
    readings (rows, 3); the rows are weighted together as much as all the paper. Returns (lights with radiance, facts)."""
    lights, pairs = room(centre, floor)
    a = transfer(points, lights, boxes)
    smooth = np.zeros((len(pairs), len(lights)))
    for k, (i, j) in enumerate(pairs):
        smooth[k, i], smooth[k, j] = 1, -1
    angle = np.arctan2(points[:, 1] - centre[1], points[:, 0] - centre[0])
    fold = (np.argsort(np.argsort(angle)) * 5) // len(angle)
    green = np.maximum(values[:, 1], 1e-4)
    # in units of the rows' own size, so the weights mean the same for every photo
    scale = (np.linalg.norm(a / green[:, None]) / np.linalg.norm(smooth)) ** 2
    extra, rows = [], []
    if walls:
        unit, w_values = walls
        share = np.sqrt(len(points) / len(w_values))
        for c in range(3):
            extra.append(unit[..., c] / w_values[:, c : c + 1] * share)
        rows = np.full(len(w_values), share)
    errors = {}
    for w in 10.0 ** np.arange(-7, 1):
        e = []
        for f in range(5):
            x = solve(
                a[fold != f],
                green[fold != f],
                smooth,
                w * scale,
                *((extra[1], rows) if walls else ()),
            )
            e.append(a[fold == f] @ x / green[fold == f] - 1)
        errors[w] = float(np.sqrt(np.mean(np.concatenate(e) ** 2)))
    best = min(errors, key=errors.get)
    radiance = np.stack(
        [
            solve(
                a,
                np.maximum(values[:, c], 1e-4),
                smooth,
                best * scale,
                *((extra[c], rows) if walls else ()),
            )
            for c in range(3)
        ],
        1,
    )
    residual = a @ radiance / np.maximum(values, 1e-4) - 1
    facts = dict(
        points=len(points),
        smoothing=float(best),
        held_out_relative_rms=errors[best],
        fit_relative_rms=np.sqrt((residual**2).mean(0)).round(4).tolist(),
    )
    if walls:
        facts["wall_relative_rms"] = [
            float(np.sqrt(np.mean((extra[c] @ radiance[:, c] / rows - 1) ** 2)))
            for c in range(3)
        ]
    out = [
        dict(
            centre=l["centre"].tolist(),
            a=l["a"].tolist(),
            b=l["b"].tolist(),
            radiance=radiance[j].tolist(),
        )
        for j, l in enumerate(lights)
    ]
    return out, facts
