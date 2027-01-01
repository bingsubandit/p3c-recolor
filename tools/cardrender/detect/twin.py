"""Twins of four real development photos for card DETECTION (scratch): the printed card, the photo's pose and lens, a
black T-shirt heap against the card's back, creased paper. Poses are fitted to corners; no colour is taken from a
photo. NAME[-CHANGE], with one thing changed: gap (cloth 70 mm further back), low (camera at 10 degrees), board (the
scene list's cloth), random (the scene list's random plastics)."""

import json
import os

import numpy as np

import draw as draws
import setting
import stage
import surface

HERE = os.path.dirname(os.path.abspath(__file__))
# hex of the two plastics without fitted optics, as the card's plan names them; extinctions per mm are assumed
HEX = {2: ("785135", 14.0), 3: ("f0ddc2", 12.0)}
LAMPS = dict(
    window=dict(side=1200.0, distance=1600.0, azimuth=25.0, elevation=30.0),
    lamp0=dict(side=500.0, distance=900.0, azimuth=-60.0, elevation=35.0),
    lamp1=dict(side=900.0, distance=1200.0, azimuth=180.0, elevation=75.0),
)


def albedo_for(target, sigma):
    lo, hi = 0.01, 0.99999
    for _ in range(40):
        mid = 1 - np.sqrt((1 - lo) * (1 - hi))
        if surface.base_colour(sigma, mid) < target:
            lo = mid
        else:
            hi = mid
    return float(lo)


def plastics():
    with open(stage.card_optics.OPTICS) as f:
        opt = json.load(f)
    out = [dict(sigma_t=s, albedo=a) for s, a in zip(opt["mut"], opt["albedo"])]
    for slot, (code, sigma) in HEX.items():
        v = np.array([int(code[i : i + 2], 16) for i in (0, 2, 4)]) / 255
        v = np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)
        out[slot - 1] = dict(
            sigma_t=[sigma] * 3, albedo=[albedo_for(x, sigma) for x in v]
        )
    return out


def camera(pose, plan):
    az, el, roll, d, yaw, pitch = pose["p"]
    view = dict(azimuth=az, elevation=el, roll=roll, distance=d * 100, f=pose["f"])
    cam = stage.camera(view, plan)
    right, down, ahead = np.array(cam["rows"])
    right, ahead = (
        np.cos(yaw) * right + np.sin(yaw) * ahead,
        np.cos(yaw) * ahead - np.sin(yaw) * right,
    )
    down, ahead = (
        np.cos(pitch) * down + np.sin(pitch) * ahead,
        np.cos(pitch) * ahead - np.sin(pitch) * down,
    )
    cam["rows"] = np.stack([right, down, ahead]).tolist()
    return cam, view


def shirt(gap, seed):
    """A bundled T-shirt: a mound resting against the card's back, its height over (x, y), with folds of two sizes and a
    fine weave. Left end near the card's left end, right end beyond the card, as in the photos."""
    step = 0.3
    x = np.arange(-24, 205, step)
    y = np.arange(0, 125, step)
    gx, gy = np.meshgrid(x, y)
    big = setting.noise(gx, gy, seed, 28.0)
    small = setting.noise(gx + 0.6 * gy, gy, seed + 1, 9.0)
    crest = np.interp(x, [-24, -12, 10, 45, 80, 120, 205], [8, 26, 48, 56, 46, 36, 30])
    # steep from the table to about the card's height, then back to the crest
    rise = 0.34 * (1 - np.exp(-y / 1.2)) + 0.66 * np.sin(np.pi / 2 * np.clip(y / 60, 0, 1))
    fall = np.clip((125 - y) / 45, 0, 1) ** 0.5
    z = (rise * fall)[:, None] * crest[None]
    soft = np.clip(y / 10, 0, 1)[:, None]
    z = z + soft * (5.0 * big + 1.5 * small)
    edge = np.sqrt(np.clip((gx + 24) / 14, 0, 1)) * np.sqrt(np.clip((205 - gx) / 14, 0, 1))
    z = stage.FLOOR + 0.2 + np.maximum(z, 0.5) * np.maximum(edge, 0.02)
    z = z + 0.8 * setting.weave(gx, gy + gz_of(z), seed + 2)
    front = stage.card()["size"]["depth"] + 0.3 + gap
    # the foot and the tab under it stay free: the sheet starts on the foot's back part
    floor = np.where(gy + front < 6 + 4 + 4.5, 0.3, stage.FLOOR + 0.2)
    z = np.maximum(z, floor)
    verts = np.stack([gx, gy + front, z], -1).reshape(-1, 3)
    rows, cols = gx.shape
    i = np.arange((rows - 1) * cols).reshape(rows - 1, cols)[:, :-1].ravel()
    return verts, np.stack([i, i + 1, i + cols + 1, i + cols], 1)


def gz_of(z):
    """Length along the cloth is more than y on the steep part: the yarns follow it."""
    return np.abs(z)


def blend(spec):
    """Mixed cells as one plastic (extinction and scattering blended by share): light crosses many layers, which a
    surface per layer does not know. A cell whose last layer is black keeps that black on its top face."""
    mats, out = spec["materials"], []
    for u0, u1, z0, z1, m, heights in spec["blocks"][0]["cells"]:
        if isinstance(m, list):
            share = np.array(heights) / sum(heights)
            t = np.array([mats[i]["sigma_t"] for i in m])
            s = t * np.array([mats[i]["albedo"] for i in m])
            t, s, top = share @ t, share @ s, m[-1]
            mats.append(dict(sigma_t=t.tolist(), albedo=(s / t).tolist()))
            m, black = len(mats) - 1, max(mats[top]["albedo"]) < 0.5
            if black and z1 == 20:
                out.append([u0, u1, 19.84, 20, top, [0.2]])
                z1 = 19.84
        out.append([u0, u1, z0, z1, m, [0.2]])
    spec["blocks"][0]["cells"] = out


def make(name):
    """(draw, specification, surroundings) of a twin."""
    number, _, change = name.partition("-")
    with open(os.path.join(HERE, "twins.json")) as f:
        pose = json.load(f)[number]
    if change == "low":
        pose = dict(pose, p=[pose["p"][0], 10.0, *pose["p"][2:]])
    plan = stage.card()
    cam, view = camera(pose, plan)
    rng = np.random.default_rng([2027, 1])
    offsets = draws.offsets_of(rng, plan)
    random = draws.plastics_of(np.random.default_rng([2027, 2]), plan)
    d = dict(
        name=name,
        stratum="ordinary",
        seed=2027,
        turned=number < "0115",
        view=view,
        folds=draws.folds_of(np.random.default_rng([2027, 3])),
        hdri="small_empty_room_1",
        hdri_turn=0.0,
        lamps=LAMPS,
        occluder=None,
        offsets=offsets,
        plastics=random if change == "random" else plastics(),
        alpha=0.14,
        paper=True,
        ground="oak_veneer_01",
        ground_tile=600.0,
        behind=dict(kind="cloth", x0=-41, x1=162, gap=0.0, height=99.0, colour=0.035),
    )
    original, stage.camera = stage.camera, lambda view, plan: cam
    try:
        spec = stage.spec(d)
    finally:
        stage.camera = original
    if change != "random":
        blend(spec)
    parts = setting.under(d, cam, plan)
    if change == "board":
        verts, faces = setting.heap(d["behind"], plan, 0.3, 2027)
    else:
        verts, faces = shirt(70.0 if change == "gap" else 0.0, 2027)
    parts.append(dict(verts=verts, faces=faces, colour=(0.03, 0.03, 0.034)))
    return d, spec, parts
