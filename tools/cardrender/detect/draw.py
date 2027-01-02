"""One scene of the detection sets, drawn from its seed. The ranges, their real-photo sources and the seeds rule are in
../cycles/STEPS.md, "Detection scenes". Units mm and degrees."""

import copy
import functools
import hashlib
import json

import numpy as np

import assets
import check
import nocard
import stage
import surface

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


# the brown/skin card's two plastics, which have no fitted optics: the hex the card's plan names them by
# (project/test-prints/s3a), with an extinction per mm that is assumed
BROWN = {2: ("785135", 14.0), 3: ("f0ddc2", 12.0)}


@functools.cache
def albedo_for(target, sigma):
    """The albedo whose exact slab reflects `target` of the light that enters it."""
    lo, hi = 0.01, 0.99999
    for _ in range(40):
        mid = 1 - np.sqrt((1 - lo) * (1 - hi))
        if surface.base_colour(sigma, mid) < target:
            lo = mid
        else:
            hi = mid
    return float(lo)


def card_plastics(brown):
    """One plastic per filament slot of the printed card: our filaments' fitted optics; on the brown card, brown and
    skin in the place of slots 2 and 3."""
    with open(stage.card_optics.OPTICS) as f:
        opt = json.load(f)
    out = [dict(sigma_t=s, albedo=a) for s, a in zip(opt["mut"], opt["albedo"])]
    for slot, (code, sigma) in BROWN.items() if brown else ():
        v = np.array([int(code[i : i + 2], 16) for i in (0, 2, 4)]) / 255
        v = np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)
        albedo = [albedo_for(x, sigma) for x in v]
        out[slot - 1] = dict(sigma_t=[sigma] * 3, albedo=albedo)
    return out


def offsets_of(rng, plan):
    """The print's irregularity: each inner edge's place off the plan, in the lower and upper row."""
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
    return offsets


def held(rng, kind=("hand", "phone")):
    """What is held between lamp1 and the card."""
    return dict(
        kind=kind[rng.integers(len(kind))],
        height=float(rng.uniform(40, 150)),  # above the card, towards the lamp
        at=float(rng.uniform(0.05, 0.95)),  # the place on the card it shades
        off=rng.uniform(-40, 40, 2).tolist(),
        turn=float(rng.uniform(0, 180)),
    )


def folds_of(rng):
    return [
        dict(
            x=float(rng.uniform(-150, 150)),
            y=float(rng.uniform(-105, 105)),
            angle=float(rng.uniform(0, 180)),
            width=float(rng.uniform(10, 40)),
            slope=float(rng.uniform(1, 6)),
        )
        for _ in range(int(rng.integers(0, 5)))
    ]


def plastics_of(rng, plan):
    return plastics(
        rng,
        max(s for c in plan["cells"] for s in c["slots"]),
        stage.filament_extinctions(),
    )


def scene(stratum, index, salt="d1-dev"):
    r, rng = STRATA[stratum], rng_of(salt, stratum, index)
    plan = stage.card()
    offsets = offsets_of(rng, plan)
    view = {k: float(rng.uniform(*r[k])) for k in ("azimuth", "elevation", "roll")}
    view["share"] = float(rng.uniform(*r["share"]))
    view["distance"] = stage.distance_of(view, plan)
    view["focus_error"] = float(rng.uniform(-1, 1) * r["focus_error"])
    occluder = held(rng) if rng.random() < r["occluder"] else None
    textures = assets.WOODS + assets.FABRICS
    folds = folds_of(rng)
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
        plastics=plastics_of(rng, plan),
        # the fine roughness is not measured: drawn from its range, never set by look
        alpha=float(rng.uniform(*ALPHA_RANGE)),
    )


# the filaments (cards.json) of the card with this many columns and rows
CARDS = {
    (8, 2): stage.FULL,
    (7, 2): "1245",
    (6, 2): "1235",
    (5, 2): "1234",
    (4, 2): "125",
    (3, 2): "123",
    (2, 2): "12",
    (2, 1): "1",
}


def covered(rng, levels, what, plan):
    """What is held over an end or the middle of the card (nocard.cover), or None: at an end of a readable card a finger
    14 to 20 mm wide, 3 to 8 mm onto the card; in the middle a fold of cloth; of the scenes without a readable card, a
    fold over a quarter or over half of the card's width (all sizes are assumptions; check.py holds them to their
    level)."""
    where = {"card-end-hidden": "end", "card-half-hidden": "half"}.get(what)
    where = where or levels["cover"]
    if where not in ("end", "middle", "half"):
        return None
    width = plan["width"]
    side = -1 if rng.random() < 0.5 else 1
    out = float(rng.uniform(10, 25))
    if where == "end" and not what:
        wide, over = rng.uniform(14, 20), rng.uniform(3, 8)
        # `at` is the finger's inner edge, `over` mm onto the card from its end
        at = over if side < 0 else width - over
        return dict(
            kind="finger",
            at=float(at),
            wide=float(wide),
            side=side,
            out=out,
            rise=float(rng.uniform(0.1, 0.6)),
        )
    if where == "middle":
        wide = rng.uniform(0.2, 0.45) * min(width, 70)
        at = rng.uniform(0.4, 0.6) * width
    else:
        wide = rng.uniform(0.25, 0.32) * width if where == "end" else 0.55 * width
        # from the end inward
        at = wide / 2 - rng.uniform(1, 4)
        at = at if side < 0 else width - at
    return dict(kind="cloth", at=float(at), wide=float(wide), out=out)


# the linear colour of a plain cloth by the list's backing level; "pattern" is a woven picture instead
CLOTH = dict(black=0.035, dark=0.1, light=0.6)
PATTERNS = ("gingham_check", "floral_jacquard")


def _backing(rng, level):
    if level == "pattern":
        return dict(texture=PATTERNS[rng.integers(len(PATTERNS))], tile=150.0)
    return dict(colour=CLOTH[level])


def _ground(rng, level):
    """Under and in front of the foot: white paper on a table, or the card on the table or cloth itself."""
    textures = assets.WOODS + assets.FABRICS
    out = dict(paper=level == "paper", ground_tile=_log(rng, 300, 900))
    if level == "paper":
        return out | dict(ground=textures[rng.integers(len(textures))])
    if level == "wood":
        return out | dict(ground=assets.WOODS[rng.integers(len(assets.WOODS))])
    if level == "dark":
        return out | dict(ground=None, ground_colour=0.05)
    return out | dict(ground=PATTERNS[rng.integers(len(PATTERNS))], ground_tile=150.0)


# draws of a listed scene's changeable parts before its check is given up
REDRAWS = 40


def listed(item, first=0):
    """The draw of a scene of scene_list.py that passes the geometry check (check.py). A draw that does not is drawn
    again (lamps, cover, the card's place), at most REDRAWS times; `redraws` counts them."""
    return copy.deepcopy(_listed(json.dumps(item, sort_keys=True), first))


@functools.cache
def _listed(text, first):
    item = json.loads(text)
    for k in range(first, first + REDRAWS):
        out = drawn(item, k)
        wrong = check.problems(out, item["levels"]["cover"])
        if not wrong:
            plan = stage.card_of(out)
            cam = stage.camera(out["view"], plan)
            out["white"] = check.white_strips(out, cam, plan)
            # no card, or one lying flat: no strip stands where the exposure would look for it
            if out["what"] and (
                out["what"] not in nocard.POSED or out["what"] == "card-lying"
            ):
                out["white"] = []
            return dict(out, redraws=k)
    raise ValueError(f"{item['scene']}: {', '.join(wrong)} in {REDRAWS} draws")


def drawn(item, k):
    """Draw k of a listed scene. Each part has its own stream of the scene's seed, so that two scenes of one seed differ
    in their named levels only."""
    levels, d, what = item["levels"], item["draw"], item.get("what")
    part = lambda j: np.random.default_rng([item["seed"], j])
    again = lambda j: np.random.default_rng(
        [item["seed"], j, k] if k else [item["seed"], j]
    )
    plan = stage.card(CARDS[d["cols"], d["rows"]])
    view = {n: d[n] for n in ("azimuth", "elevation", "roll", "focus_error")}
    view["place"] = [x * 0.85**k for x in d["place"]]
    view["f"] = d["focal"] * stage.WIDTH
    view["distance"] = view["f"] / d["px_per_mm"]
    # seen close and from the side, the nearer end is larger than the list's size: back until the face is inside
    seen = plan
    if what == "two-cards":
        view["span"] = 2 * plan["width"] + stage.GAP_TWO
        seen = dict(plan, width=view["span"])
    while not stage.inside(view, seen):
        view["distance"] *= 1.03
    rng = again(1)
    lamps = dict(
        window=lamp(rng, WINDOW_SIDE, (800.0, 2000.0)) | d["window"],
        lamp0=lamp(rng, LAMP_SIDE, STRATA["ordinary"]["lamp_distance"]),
        lamp1=lamp(rng, LAMP_SIDE, STRATA["ordinary"]["lamp_distance"]),
    )
    az, el = view["azimuth"], view["elevation"]
    if levels["lamp"] == "glare":
        # mirrored at the face, the camera's direction goes below the table: the lamp stands as low as the table lets it
        lamps["lamp0"] = dict(lamps["lamp0"], azimuth=-az, elevation=2.0)
    elif levels["lamp"] == "behind":
        # mirrored at the card's top face, the camera's direction: a low lamp behind; near enough to stand before the
        # far background of the open table
        rng_l = again(11)
        lamps["lamp1"] = dict(
            side=_log(rng_l, 30.0, 150.0),
            distance=_log(rng_l, 150.0, 250.0),
            azimuth=az + 180,
            elevation=el,
        )
    for q in lamps.values():
        # each lamp is as bright as the room on a surface turned to it (views.prepare)
        q["onto"] = stage.photos.direction(q["azimuth"], q["elevation"]).tolist()
    rng = part(2)
    ends = lambda lo, hi: float(rng.uniform(lo, hi))
    # the cloth's ends along the card: beyond both of the card's ends, or each just inside one end strip (on a card
    # shorter than the full one, that much less)
    short = plan["width"] / 119
    lo, hi = (-60, -20) if levels["extent"] == "beyond" else (2 * short, 25 * short)
    behind = dict(
        x0=ends(lo, hi),
        x1=plan["width"] - ends(lo, hi),
        gap=d["gap"],
        height=d["cloth_height"],
        **_backing(part(3), levels["backing"]),
    )
    behind_kind = (
        "open" if levels["behind"] == "none" or what == "card-lying" else "cloth"
    )
    behind["kind"] = behind_kind
    return dict(
        name=item["scene"],
        card=plan["key"],
        what=what,
        cover=covered(again(12), levels, what, plan),
        stratum="ordinary",
        seed=item["seed"],
        turned=levels["face"] == "back",
        view=view,
        folds=folds_of(part(4)),
        hdri=assets.HDRIS[part(5).integers(len(assets.HDRIS))],
        hdri_turn=float(part(6).uniform(0, 360)),
        lamps=lamps,
        occluder=held(part(7)) if levels["cover"] == "shadow" else None,
        offsets=offsets_of(part(8), plan),
        plastics=card_plastics(levels["card"] == "brown"),
        alpha=d["alpha"],
        behind=behind,
        **_ground(part(10), levels["ground"]),
    )


def line_scene(salt="d0-line", name="line"):
    """The easy scene: straight on, the card filling three quarters of the width, no lamp nearer than 500 mm and
    nothing casting a shadow. The PC folder times it."""
    out = scene("ordinary", 0, salt=salt)
    view = dict(azimuth=0.0, elevation=15.0, roll=0.0, share=0.75, focus_error=0.0)
    view["distance"] = stage.distance_of(view, stage.card())
    for q in out["lamps"].values():
        q["distance"] = max(q["distance"], 500.0)
    return dict(out, name=name, view=view, paper=True, occluder=None)
