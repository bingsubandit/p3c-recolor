"""One scene of the detection sets, drawn from its seed. The ranges, their real-photo sources and the seeds rule are in
../cycles/STEPS.md, "Detection scenes". Units mm and degrees."""

import hashlib

import numpy as np

import assets
import stage

from scene import ALPHA_RANGE

STRATA = dict(
    ordinary=dict(
        azimuth=(-40.0, 40.0),
        elevation=(4.0, 45.0),
        share=(0.5, 0.93),
        roll=(-10.0, 10.0),
        focus_error=0.02,
        lamp_distance=(120.0, 1200.0),
        lamp_share=(0.5, 30.0),
        lamp_on=0.8,
        occluder=0.0,
        no_paper=0.0,
    ),
    hard=dict(
        azimuth=(-55.0, 55.0),
        elevation=(2.0, 55.0),
        share=(0.3, 0.95),
        roll=(-20.0, 20.0),
        focus_error=0.08,
        lamp_distance=(60.0, 200.0),
        lamp_share=(5.0, 100.0),
        lamp_on=1.0,
        occluder=0.7,
        no_paper=0.3,
    ),
)
# print irregularity, measured on the three opened cards (APC_0056 to 0098): a strip edge's place is off the plan by this
# rms, the same in every photo of a card; the two rows of one edge differ by this much
EDGE_RMS, ROW_RMS = 0.25, 0.07
LAMP_SIDE, WINDOW_SIDE = (30.0, 300.0), (500.0, 1200.0)


def rng_of(salt, stratum, index):
    """The seeds rule: a scene's whole draw follows from (salt, stratum, index)."""
    digest = hashlib.sha256(f"{salt}/{stratum}/{index}".encode()).digest()
    return np.random.default_rng(int.from_bytes(digest[:8], "big"))


def _log(rng, lo, hi):
    return float(np.exp(rng.uniform(np.log(lo), np.log(hi))))


def lamp(rng, side, distance):
    """A square lamp in front of the card, facing its middle."""
    return dict(
        side=_log(rng, *side),
        distance=_log(rng, *distance),
        azimuth=float(rng.uniform(-85, 85)),
        elevation=float(rng.uniform(10, 75)),
    )


def plastics(rng, count, mut):
    """One plastic per filament slot, colours at random, not our filaments: extinction log-uniform from half to twice our filaments' range,
    albedo uniform per channel."""
    lo, hi = 0.5 * np.min(mut), 2 * np.max(mut)
    return [
        dict(
            sigma_t=np.exp(rng.uniform(np.log(lo), np.log(hi), 3)).tolist(),
            albedo=rng.uniform(0.05, 0.98, 3).tolist(),
        )
        for _ in range(count)
    ]


def scene(stratum, index, salt="d1-dev"):
    r, rng = STRATA[stratum], rng_of(salt, stratum, index)
    plan = stage.card()
    edges = sorted(
        {round(u, 3) for c in plan["cells"] for u in (c["u0"], c["u1"])}
        | {round(u, 3) for s in plan["strips"] for u in (s["u0"], s["u1"])}
    )
    offsets = {}
    for u in edges:
        if 0.5 < u < plan["width"] - 0.5:
            both = rng.normal(0, EDGE_RMS)
            offsets[str(u)] = np.clip(both + rng.normal(0, ROW_RMS, 2), -0.6, 0.6)
            offsets[str(u)] = offsets[str(u)].tolist()
    view = {k: float(rng.uniform(*r[k])) for k in ("azimuth", "elevation", "roll")}
    view["share"] = float(rng.uniform(*r["share"]))
    view["distance"] = stage.distance_of(view, plan)
    view["focus_error"] = float(rng.uniform(-1, 1) * r["focus_error"])
    occluder = None
    if rng.random() < r["occluder"]:
        occluder = dict(
            kind=["hand", "phone"][rng.integers(2)],
            height=float(rng.uniform(40, 150)),  # above the card, towards the lamp
            at=float(rng.uniform(0.05, 0.95)),  # the place on the card it shades
            off=rng.uniform(-40, 40, 2).tolist(),
            turn=float(rng.uniform(0, 180)),
        )
    textures = assets.WOODS + assets.FABRICS
    folds = [
        dict(
            x=float(rng.uniform(-150, 150)),
            y=float(rng.uniform(-105, 105)),
            angle=float(rng.uniform(0, 180)),
            width=float(rng.uniform(10, 40)),
            slope=float(rng.uniform(1, 6)),
        )
        for _ in range(int(rng.integers(0, 5)))
    ]
    return dict(
        name=f"{stratum}-{index:03d}",
        stratum=stratum,
        seed=int(rng.integers(2**31)),
        view=view,
        paper=bool(rng.random() >= r["no_paper"]),
        folds=folds,
        ground=textures[rng.integers(len(textures))],
        ground_tile=_log(rng, 300, 900),
        hdri=assets.HDRIS[rng.integers(len(assets.HDRIS))],
        hdri_turn=float(rng.uniform(0, 360)),
        lamps=dict(
            window=lamp(rng, WINDOW_SIDE, (800.0, 2000.0)),
            lamp0=lamp(
                rng,
                LAMP_SIDE,
                r["lamp_distance"] if stratum == "ordinary" else (500.0, 2000.0),
            ),
            lamp1=lamp(rng, LAMP_SIDE, r["lamp_distance"]),
        ),
        occluder=occluder,
        offsets=offsets,
        plastics=plastics(
            rng,
            max(s for c in plan["cells"] for s in c["slots"]),
            stage.filament_extinctions(),
        ),
        # the fine roughness is not measured: drawn from its range, never set by look
        alpha=float(rng.uniform(*ALPHA_RANGE)),
    )


def line_scene(salt="d0-line", name="line"):
    """The easy scene: straight on, the card filling three quarters of the width, no lamp nearer than 500 mm and
    nothing casting a shadow. It carries the denoising line and the check of the corners."""
    out = scene("ordinary", 0, salt=salt)
    view = dict(azimuth=0.0, elevation=15.0, roll=0.0, share=0.75, focus_error=0.0)
    view["distance"] = stage.distance_of(view, stage.card())
    for q in out["lamps"].values():
        q["distance"] = max(q["distance"], 500.0)
    return dict(out, name=name, view=view, paper=True, occluder=None)
