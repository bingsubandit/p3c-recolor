#!/usr/bin/env python3
"""Scene files for two fit prints: the whole Dec 13 card (seen at its right end) and the T1 magenta cap's top.

python make_scene.py card PHOTO OUT.json CAP_F      PHOTO = prefix of the local decode (.f32 linear sRGB, .json)
python make_scene.py t1 PHOTO CLICKS.json OUT.json
The photos are private inputs; a scene file holds geometry, optics, the camera's pose and the fitted lights only."""

import json
import os
import sys

import numpy as np
from scipy.ndimage import median_filter
from scipy.optimize import least_squares
from scipy.spatial.transform import Rotation

import lightfit

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, os.path.join(HERE, "..", "cycles"))
import card  # noqa: E402
import exact  # noqa: E402

APERTURE = (
    1.86
)  # mm, radius: f/1.6 at about 6 mm focal length (the phone's published figures)
PHONE_ALBEDO = 0.05  # the phone's back, assumed
# where bare flat paper is in each picture, boxes [left, top, right, bottom] in 2016-grid pixels, marked by hand; the
# object itself is cut out by geometry. Only the place is chosen, never a value.
PAPER = {
    "APC_0048": [[360, 115, 1410, 1900]],
    "APC_0052": [[30, 1210, 1990, 1320]],
    "APC_0056": [
        [115, 950, 1900, 1440],
        [250, 495, 1650, 540],
        [1895, 640, 2010, 1000],
    ],
}
SLICED = os.path.join(
    HERE, "../../../project/test-prints/card-2026-12-13/sliced_cells.json"
)


def load(prefix):
    with open(prefix + ".json") as f:
        j = json.load(f)
    rgb = np.fromfile(prefix + ".f32", "f4").reshape(j["h"], j["w"], 3)
    return rgb, j


def project(pose, f, size, p):
    rot, eye = Rotation.from_rotvec(pose[:3]).as_matrix(), pose[3:6]
    q = (np.asarray(p, float) - eye) @ rot.T
    return f * q[..., :2] / q[..., 2:] + np.array(size) / 2, q[..., 2]


def pose_fit(world, pixels, size, guess_eye, target, focal=None):
    """Camera pose (rotation vector, eye) and, if not given, the focal length in pixels."""
    fwd = np.asarray(target, float) - guess_eye
    fwd /= np.linalg.norm(fwd)
    best = None
    for roll in range(4):  # any corner of the picture may be the start
        right = np.cross(fwd, [0, 0, 1] if abs(fwd[2]) < 0.95 else [0, 1, 0])
        right /= np.linalg.norm(right)
        down = np.cross(fwd, right)
        a = roll * np.pi / 2
        right, down = right * np.cos(a) + down * np.sin(a), down * np.cos(
            a
        ) - right * np.sin(a)
        x0 = np.r_[
            Rotation.from_matrix(np.stack([right, down, fwd])).as_rotvec(), guess_eye
        ]
        if focal is None:
            x0 = np.r_[x0, 1450.0]
        res = lambda x: (project(x[:6], focal or x[6], size, world)[0] - pixels).ravel()
        s = least_squares(res, x0, x_scale="jac")
        if best is None or s.cost < best.cost:
            best = s
    x = best.x
    f = focal or x[6]
    rms = float(np.sqrt(2 * best.cost / len(pixels)))
    return x[:6], f, rms


def paper_points(rgb, pose, f, region, floor, boxes, photo, spacing=2.0):
    """Paper inside `region` (x0, x1, y0, y1) that the camera sees past the blocks, with its reading."""
    x0, x1, y0, y1 = region
    gx, gy = np.meshgrid(np.arange(x0, x1, spacing), np.arange(y0, y1, spacing))
    p = np.stack([gx.ravel(), gy.ravel(), np.full(gx.size, floor)], 1)
    h, w = rgb.shape[:2]
    px, depth = project(pose, f, (w, h), p)
    inside = (depth > 0) & np.all((px > 4) & (px < np.array([w - 5, h - 5])), 1)
    for bx in boxes:
        a, b, c, d = bx[:4]
        inside &= ~(
            (p[:, 0] > a - 1.5)
            & (p[:, 0] < b + 1.5)
            & (p[:, 1] > c - 1.5)
            & (p[:, 1] < d + 1.5)
        )
    marked = np.zeros(len(p), bool)
    for a, b, c, d in PAPER[photo]:
        marked |= (px[:, 0] > a) & (px[:, 0] < c) & (px[:, 1] > b) & (px[:, 1] < d)
    inside &= marked
    eye = pose[3:6]
    seen = ~lightfit.blocked(p + [0, 0, 0.01], np.broadcast_to(eye, p.shape), boxes)
    inside &= seen
    p, px = p[inside], px[inside].astype(int)
    smooth = median_filter(rgb, (7, 7, 1))
    return p, smooth[px[:, 1], px[:, 0]].astype(float), px


def camera(pose, f, size, crop_points, aperture=APERTURE):
    rot, eye = Rotation.from_rotvec(pose[:3]).as_matrix(), pose[3:6]
    px, depth = project(pose, f, size, crop_points)
    lo = np.maximum(np.floor(px.min(0)).astype(int) - 3, 0)
    hi = np.minimum(np.ceil(px.max(0)).astype(int) + 3, size)
    return dict(
        eye=eye.tolist(),
        rows=rot.tolist(),
        f=float(f),
        width=int(size[0]),
        height=int(size[1]),
        crop=[int(lo[0]), int(lo[1]), int(hi[0] - lo[0]), int(hi[1] - lo[1])],
        aperture_radius=aperture,
        focus=float(np.median(depth)),
    )


def phone(cam):
    right, down, fwd = (np.array(v) for v in cam["rows"])
    centre = np.array(cam["eye"]) - 5 * fwd
    return dict(
        centre=centre.tolist(),
        a=(37 * right).tolist(),
        b=(75 * down).tolist(),
        albedo=PHONE_ALBEDO,
    )


def paper_sheet(centre, floor):
    return dict(
        centre=[centre[0], centre[1], floor],
        a=[150, 0, 0],
        b=[0, 150, 0],
        albedo=lightfit.PAPER_ALBEDO,
    )


def optics():
    with open(card.OPTICS) as f:
        opt = json.load(f)
    mut, alb = np.array(opt["mut"]), np.array(opt["albedo"])
    return lambda slot: dict(
        sigma_t=mut[slot - 1].tolist(), albedo=alb[slot - 1].tolist()
    )


def white_reflectance():
    """What a flat white wall of the plastic's optics gives back of uniform light, per channel: the exact solution,
    which the renderer's energy-conserving rough surface matches (the light fit only)."""
    o = optics()(card.WHITE_SLOT)
    return [exact.radiance(o["sigma_t"][c], o["albedo"][c], 6.0) for c in range(3)]


def card_paper(rgb, j, focal):
    """The camera's pose from the card's marked corners, and the bare paper it sees."""
    lay = card.layout()
    W, H, D = lay["width"], lay["height"], lay["depth"]
    size = (rgb.shape[1], rgb.shape[0])
    world = np.array([[0, 0, H], [W, 0, H], [W, 0, 0], [0, 0, 0]], float)
    pixels = np.array([[c["x"], c["y"]] for c in j["corners"]])
    pose, f, rms = pose_fit(
        world, pixels, size, np.array([W / 2, -200.0, 50]), [W / 2, 0, H / 2], focal
    )
    solids = [[0, W, 0, D, 0, H], [-2, W + 2, -4, D + 4, -1.5, 0]]
    points, values, _ = paper_points(
        rgb, pose, f, (-80, 230, -120, 150), -1.5, solids, "APC_0056"
    )
    return pose, f, rms, solids, points, values


def card_scene(prefix, out, focal):
    lay = card.layout()
    W, H, D = lay["width"], lay["height"], lay["depth"]
    mats, boxes = card.materials()
    with open(SLICED) as f:
        sliced = json.load(f)
    heights = [[0.2]] * len(lay["strips"])
    for i, c in enumerate(lay["cells"]):
        front = sliced[f"cell{i + 1}"]["front"]
        assert front["comps"] == sorted(c["slots"]), (i, front["comps"], c["slots"])
        heights.append(front["meanSublayerMm"])
    cells = [[a, b, c, d, m, heights[i]] for i, (a, b, c, d, m) in enumerate(boxes)]
    materials = [dict(sigma_t=list(t), albedo=list(a)) for t, a in mats] + [
        optics()(card.BLACK_SLOT)
    ]
    black = len(materials) - 1
    rgb, j = load(prefix)
    size = (rgb.shape[1], rgb.shape[0])
    pose, f, rms, solids, points, values = card_paper(rgb, j, focal)
    centre = (W / 2, 0)
    # the card's four white strips, not compared in the proof: they say what light reaches an upright face
    mids = [(t["u0"] + t["u1"]) / 2 for t in lay["strips"] if t["kind"] == "white"]
    wp = np.array([[u, 0, z] for u in mids for z in (5.0, 15.0)])
    h, w = rgb.shape[:2]
    at = project(pose, f, (w, h), wp)[0].astype(int)
    wv = median_filter(rgb, (7, 7, 1))[at[:, 1], at[:, 0]].astype(float)
    lights, facts = lightfit.fit(
        points,
        values,
        centre,
        -1.5,
        solids,
        (
            lightfit.upright(
                wp + [0, -0.01, 0],
                lightfit.room(centre, -1.5)[0],
                solids,
                -1.5,
                centre,
                1.0,
            )[:, :, None]
            * white_reflectance(),
            wv,
        ),
    )
    crop = [[u, y, z] for u in (111, W + 2) for y, z in ((0, -1.5), (0, 9), (-4, -1.5))]
    cam = camera(pose, f, size, crop)
    spec = dict(
        name="card-right-end",
        materials=materials,
        blocks=[
            dict(
                box=[0, W, 0, D, 0, H],
                cells=cells,
                fine=0.01,
                # the relief is resolved at the right end only, where the fine pictures look
                window=[[100, W], [0, D], [0, H]],
                absorbing=["bottom"],
                top_angle=135,
            ),
            dict(
                box=[-2, W + 2, -4, D + 4, -1.5, -0.001],
                material=black,
                fine=0.02,
                window=[[108, W + 2], [-4, D + 4], [-1.5, 0]],
                top_angle=135,
            ),
        ],
        sheets=[paper_sheet(centre, -1.5)],
        lights=lights,
        camera=cam,
        alpha=0.2,
        spp=8192,
        facts=dict(pose_rms_px=round(rms, 2), focal_px=round(float(f), 1), light=facts),
    )
    spec["sheets"].append(phone(cam))
    with open(out, "w") as fh:
        json.dump(spec, fh)
    print(out, spec["facts"], cam["crop"])


def t1_scene(prefix, clicks, out):
    photo = os.path.basename(clicks).split(".")[0][3:]
    with open(clicks) as f:
        ck = json.load(f)
    rgb, j = load(prefix)
    size = (rgb.shape[1], rgb.shape[0])
    k = size[0] / ck["image"]["width"]
    world = np.array([p["world"] for p in ck["points"]], float)
    pixels = np.array([p["px"] for p in ck["points"]], float) * k
    x0, x1, y0, y1, zb, zt = 83.5, 97.5, 106.0, 120.0, 1.0, 12.6
    best = None
    for dx, dy in ((0, 0), (200, 0), (-200, 0), (0, 200), (0, -200)):
        eye = np.array([128 + dx, 128 + dy, 250.0])
        r = pose_fit(world, pixels, size, eye, [128, 128, 1])
        if r[0][5] > 0 and (best is None or r[2] < best[2]):
            best = r
    pose, f, rms = best
    with open(os.path.join(HERE, "../../../project/test-prints/T1/layout.json")) as f_:
        layout = json.load(f_)
    solids = [[63.5, 192.5, 102, 154, 0, 1]] + [
        [u["x0"], u["x1"], u["y0"], u["y1"], 1, u["z1"]] for u in layout["units"]
    ]
    points, values, _ = paper_points(
        rgb, pose, f, (20, 240, 40, 220), 0.0, solids, photo, spacing=3.0
    )
    centre = (128, 128)
    lights, facts = lightfit.fit(points, values, centre, 0.0, solids)
    pick = optics()
    materials = [pick(2), pick(1), pick(card.BLACK_SLOT)]  # magenta, cyan, black
    wall = 0.42 + 2 * 0.40
    crop = [[x, y, zt] for x in (x0 - 0.5, x0 + 8) for y in (y0 - 0.5, y0 + 8)] + [
        [x0, y0, zt - 3]
    ]
    cam = camera(pose, f, size, crop)
    spec = dict(
        name="t1-cap-magenta",
        materials=materials,
        blocks=[
            dict(
                box=[x0, x1, y0, y1, zb, zt],
                material=0,
                fine=0.012,
                window=[[x0, x0 + 9], [y0, y0 + 9], [zt - 3.5, zt]],
                cavity=[x0 + wall, x1 - wall, y0 + wall, y1 - wall, zb + 0.6, zt - 1.0],
                top_angle=45,
            ),
            dict(box=[99.5, 113.5, y0, y1, zb, zt], material=1, relief=False),
            dict(box=[67.5, 81.5, y0, y1, 1.0, 6.0], material=2, relief=False),
            dict(box=[63.5, 192.5, 102, 154, 0.001, 0.999], material=2, relief=False),
        ],
        sheets=[paper_sheet(centre, 0.0)],
        lights=lights,
        camera=cam,
        alpha=0.2,
        spp=8192,
        facts=dict(pose_rms_px=round(rms, 2), focal_px=round(float(f), 1), light=facts),
    )
    spec["sheets"].append(phone(cam))
    with open(out, "w") as fh:
        json.dump(spec, fh)
    print(out, spec["facts"], cam["crop"])


if __name__ == "__main__":
    if sys.argv[1] == "card":
        card_scene(sys.argv[2], sys.argv[3], float(sys.argv[4]))
    else:
        t1_scene(sys.argv[2], sys.argv[3], sys.argv[4])
