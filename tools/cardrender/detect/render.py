#!/usr/bin/env python3
"""One scene of scene_list.py: the whole picture at the list's background samples and the card's region at its card
samples, in two independent halves, per light group, at the sensor's size. For card DETECTION only, never colour.

python render.py LIST.json SCENE OUT [--samples N] [--background N]

OUT gets groups.npz (the picture with the card's region put in), halves.npz (the two halves of the region, whose
difference is the render's noise) and facts.json. While fewer than shots.CLEAN of the scene's photos pass the render
noise limit, the card's region gets the samples that are missing (shots.more_samples), as long as there is time."""

import argparse
import contextlib
import json
import os
import tempfile
import time

import numpy as np

import draw as draws
import nocard
import noise
import setting
import shots
import snap
import stage
import surface
import twin
import views

# sensor px around the card's face kept at the card's samples, mm on the card: its foot, tab and shadow
AROUND = dict(left=14, top=16, right=14, bottom=14)


def region(spec):
    """[x0, y0, w, h] of the card and its surroundings in sensor px, even."""
    c = (np.array(spec["truth"]["corners"]) + 0.5) * views.SCALE
    px = np.linalg.norm(c[1] - c[0]) / stage.card_of(spec["draw"])["width"]
    size = np.array([stage.WIDTH, stage.HEIGHT]) * views.SCALE
    lo = np.clip(c.min(0) - px * np.array([AROUND["left"], AROUND["top"]]), 0, size)
    hi = np.clip(c.max(0) + px * np.array([AROUND["right"], AROUND["bottom"]]), 0, size)
    lo, hi = lo.astype(int) // 2 * 2, hi.astype(int) // 2 * 2
    return [int(v) for v in (*lo, *(hi - lo))]


# Seconds a scene may take here. The workflow's job ends at 340 min; what is left is for its setup and the upload.
LIMIT = 320 * 60


def finite(picture):
    """A render's light as stored: no inf or nan, nothing beyond float16's greatest (far past the sensor's full well at
    any exposure that shows the card)."""
    top = np.finfo("f2").max
    return np.nan_to_num(picture, nan=0, posinf=top).clip(0, top).astype("f2")


def merged(picture, halves, box):
    """The whole picture with the mean of the region's two halves put in."""
    x0, y0, w, h = box
    out = {g: picture[g].copy() for g in stage.GROUPS}
    for g in stage.GROUPS:
        out[g][y0 : y0 + h, x0 : x0 + w] = (
            halves[0][g].astype("f4") + halves[1][g]
        ) / 2
    return out


def stored(halves):
    """The halves as halves.npz holds them and shots.py reads them back."""
    return [{g: h[g].astype("f2").astype("f4") for g in stage.GROUPS} for h in halves]


def topped_up(halves, samples, levels, shoot, affordable):
    """The region's two halves after adding samples until shots.CLEAN photos pass or nothing more is affordable:
    (halves, samples, [{samples, noise of the CLEAN-th least noisy photo, clean photos} after every pass]).

    `levels(halves)`: every photo's noise; `shoot(count, k)`: a render of the region with `count` samples and the k-th
    seed after the scene's (1 and 2 made the halves given); `affordable()`: samples there is still time for. Every pass
    has seeds of its own, and each half is the mean of its renders weighted by their samples, so what was there stays."""
    passes, k = [], 2
    while True:
        found = levels(halves)
        passes.append(
            dict(
                samples=samples,
                noise=round(sorted(found)[shots.CLEAN - 1], 3),
                clean=sum(v <= noise.MAX_RENDER_NOISE for v in found),
            )
        )
        print(passes[-1], flush=True)
        add = min(
            shots.more_samples(samples, found),
            int(affordable()) // shots.STEP * shots.STEP,
        )
        if add <= 0:
            return halves, samples, passes
        more = [shoot(add // 2, k + j) for j in (1, 2)]
        halves = [
            {
                g: (a[g].astype("f4") * samples + b[g].astype("f4") * add)
                / (samples + add)
                for g in stage.GROUPS
            }
            for a, b in zip(halves, more)
        ]
        samples, k = samples + add, k + 2


def scene_of(path, name):
    """The scene `name` of the list file `path`; path "twin": the twin of that name."""
    if path == "twin":
        return dict(scene=name, twin=name, seed=twin.SEED, samples=256, background=48)
    with open(path) as f:
        return next(s for s in json.load(f)["scenes"] if s["scene"] == name)


# a scene whose photos cannot be exposed (the card's white out of the real range) is drawn again, at most this often;
# asked of a small render, and met when this share of the photos is
EXPOSE, PROBE, PROBE_SAMPLES, MET = 5, 0.25, 8, 0.75


def chosen(item, tmp):
    """prepared, of a listed scene the first draw whose photos can be exposed; draw["dim"] counts those that could
    not (EXPOSE: none could, and the last is kept)."""
    first = 0
    for dim in range(EXPOSE + 1):
        draw, spec, blender = prepared(item, tmp, first=first)
        if "twin" in item or dim == EXPOSE:
            break
        get = views.shoot(blender, spec, tmp, PROBE_SAMPLES, item["seed"], scale=PROBE)
        groups = {g: finite(get(f"Combined_{g}")) for g in stage.GROUPS}
        facts = dict(draw=draw, truth=spec["truth"])
        met = [
            snap.developed(groups, facts, shots.rng_of(facts, i))["met"]
            for i in range(shots.EACH)
        ]
        if np.mean(met) >= MET:
            break
        first = draw["redraws"] + 1
    return draw | dict(dim=dim), spec, blender


def prepared(item, tmp, walk=True, first=0):
    """(draw, specification, Blender scene) of a list item; without `walk` the plastic is the full volume."""
    if "twin" in item:
        draw, spec, parts = twin.make(item["twin"])
    else:
        draw = draws.listed(item, first)
        spec = stage.spec(draw)
        parts = setting.surroundings(draw, spec["camera"])
    plan = stage.card_of(draw)
    if walk:
        surface.blend(spec, plan["height"])
    with surface.random_walk() if walk else contextlib.nullcontext():
        blender = views.prepare(draw, spec, tmp, parts=parts)
    nocard.pose(blender, draw.get("what"), plan)
    blender.render.use_persistent_data = True
    if walk:
        blender.cycles.caustics_reflective = False
        blender.cycles.caustics_refractive = False
    return draw, spec, blender


def run(item, out, samples, background):
    os.makedirs(out, exist_ok=True)
    seconds, start = {}, time.time()
    begun = start

    def clock(name):
        nonlocal start
        seconds[name] = round(time.time() - start, 1)
        print(name, seconds[name], "s", flush=True)
        start = time.time()

    with tempfile.TemporaryDirectory() as tmp:
        draw, spec, blender = chosen(item, tmp)
        box = region(spec)
        clock("build")

        def shoot(count, seed, part=None):
            get = views.shoot(blender, spec, tmp, count, seed, region=part)
            return {g: finite(get(f"Combined_{g}")) for g in stage.GROUPS}

        picture = shoot(background, item["seed"])
        clock("picture")
        halves = [shoot(samples // 2, item["seed"] + k, box) for k in (1, 2)]
        clock("card")
        facts = views.facts_of(draw, spec, samples, item["seed"], views.SCALE, seconds)
        facts.update(
            box=box,
            scene=item,
            background=background,
            use="detection only, never colour",
        )
        if "twin" not in item:
            per_sample = seconds["card"] / samples
            halves, facts["samples"], facts["passes"] = topped_up(
                halves,
                samples,
                lambda h: shots.levels(
                    stored(h), merged(picture, stored(h), box), facts
                ),
                lambda count, k: shoot(count, item["seed"] + k, box),
                lambda: (LIMIT - (time.time() - begun)) / per_sample,
            )
            clock("top up")
    picture = merged(picture, halves, box)
    np.savez_compressed(os.path.join(out, "groups.npz"), **picture)
    np.savez_compressed(
        os.path.join(out, "halves.npz"),
        **{
            f"{g}{k}": h_[g].astype("f2")
            for k, h_ in enumerate(halves)
            for g in stage.GROUPS
        },
    )
    with open(os.path.join(out, "facts.json"), "w") as f:
        json.dump(facts, f, indent=1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("list")
    ap.add_argument("scene")
    ap.add_argument("out")
    ap.add_argument("--samples", type=int)
    ap.add_argument("--background", type=int)
    a = ap.parse_args()
    item = scene_of(a.list, a.scene)
    run(item, a.out, a.samples or item["samples"], a.background or item["background"])


if __name__ == "__main__":
    main()
