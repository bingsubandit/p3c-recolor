"""Twins of seven real development photos for card DETECTION: the printed card, the photo's fitted pose and lens, the
T-shirt mound against the card's back, creased paper, and the photo's own light (twins.json: poses and light fitted to
the photos; numbers only, no colour of a photo but the cast of its white). NAME-gap: the cloth 70 mm further back.

The REGRESSION CHECK of the generator (summary.py): of the five twins whose photos today's finder reads upside down
(FAILING), at least three must show it, and the gap twin none, in PHOTOS x FRAMES tries each. The rule was chosen after
seeing such a run, so it shows that the scenes still hold the fault, not that they predict it."""

import json
import os

import numpy as np

import draw as draws
import setting
import stage

HERE = os.path.dirname(os.path.abspath(__file__))
FAILING = ["0110", "0112", "0121", "0124", "0125"]
GAP = "0124-gap"
NAMES = [*FAILING, "0113", "0123", GAP]
# tries of a twin: noise draws of its photo, each in this many frames (render_pilot.sim.ts, FRAMES)
PHOTOS, FRAMES = 3, 4
SEED, GAP_MM = 2027, 70.0
LAMPS = dict(
    window=dict(side=1200.0, distance=1600.0, azimuth=25.0, elevation=30.0),
    lamp0=dict(side=500.0, distance=900.0, azimuth=-60.0, elevation=35.0),
    lamp1=dict(side=900.0, distance=1200.0, azimuth=180.0, elevation=75.0),
)


def fitted(name):
    with open(os.path.join(HERE, "twins.json")) as f:
        return json.load(f)[name]


def camera(twin, plan):
    az, el, roll, d, yaw, pitch = twin["pose"]
    view = dict(azimuth=az, elevation=el, roll=roll, distance=d * 100, f=twin["f"])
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


def names():
    """The twins as the workflow's matrix takes them."""
    return json.dumps(NAMES)


def make(name):
    """(draw, specification, surroundings) of a twin."""
    number = name.partition("-")[0]
    plan = stage.card()
    cam, view = camera(fitted(name), plan)
    behind = dict(
        kind="cloth",
        x0=-24,
        x1=205,
        gap=GAP_MM if name == GAP else 0.0,
        height=max(setting.CREST),
    )
    d = dict(
        name=name,
        stratum="ordinary",
        seed=SEED,
        turned=number < "0115",
        view=view,
        folds=draws.folds_of(np.random.default_rng([SEED, 3])),
        hdri="small_empty_room_1",
        hdri_turn=0.0,
        lamps=LAMPS,
        occluder=None,
        offsets=draws.offsets_of(np.random.default_rng([SEED, 1]), plan),
        plastics=draws.card_plastics(brown=True),
        alpha=0.14,
        paper=True,
        ground="oak_veneer_01",
        ground_tile=600.0,
        behind=behind,
    )
    original, stage.camera = stage.camera, lambda view, plan: cam
    try:
        spec = stage.spec(d)
    finally:
        stage.camera = original
    parts = setting.under(d, cam, plan)
    verts, faces = setting.shirt(behind, plan, SEED)
    parts.append(dict(verts=verts, faces=faces, colour=(0.03, 0.03, 0.034)))
    return d, spec, parts
