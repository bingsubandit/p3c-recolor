#!/usr/bin/env python3
"""The random-walk surface (surface.py) beside the full volume of the plastic on one scene's card region: the levels of
the strips and cells and how much a white strip darkens towards its edges, the top and the foot.

python compare.py render LIST.json SCENE walk|volume OUT [--samples N] [--minutes M]
python compare.py report WALK VOLUME

`render` adds batches of samples until N or M minutes are reached."""

import argparse
import json
import os
import tempfile
import time

import numpy as np

import noise
import render
import stage
import views

BATCH = 64
# mm from the edge at which the white strip is read
NEAR = (0.4, 1.0, 2.0, 4.0)


def run(item, kind, out, samples, minutes):
    os.makedirs(out, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        draw, spec, blender = render.prepared(item, tmp, walk=kind == "walk")
        box = render.region(spec)
        start, total, done = time.time(), 0.0, 0
        while done < samples and (
            not done or (time.time() - start) * (1 + BATCH / done) < minutes * 60
        ):
            get = views.shoot(
                blender, spec, tmp, BATCH, item["seed"] + 10 + done, region=box
            )
            part = sum(get(f"Combined_{g}") for g in stage.GROUPS)
            total, done = total + part * BATCH, done + BATCH
            np.savez_compressed(os.path.join(out, "card.npz"), card=total / done)
            with open(os.path.join(out, "facts.json"), "w") as f:
                json.dump(
                    dict(
                        box=box,
                        truth=spec["truth"],
                        turned=draw["turned"],
                        samples=done,
                        seconds=round(time.time() - start),
                        use="detection only, never colour",
                    ),
                    f,
                )
            print(done, "samples", round(time.time() - start), "s", flush=True)


def read(folder):
    """(facts, reader of the mean green of a rectangle [u0, u1] x [v0, v1] mm of the face)."""
    with open(os.path.join(folder, "facts.json")) as f:
        facts = json.load(f)
    card = np.load(os.path.join(folder, "card.npz"))["card"]
    plan = stage.card()
    x0, y0 = facts["box"][:2]
    corners = (np.array(facts["truth"]["corners"]) + 0.5) * views.SCALE - [x0, y0]
    H = noise._homography(plan["width"], plan["height"], corners)

    def mean(u0, u1, v0, v1):
        u, v = np.meshgrid(np.linspace(u0, u1, 40), np.linspace(v0, v1, 40))
        p = H @ np.stack([u.ravel(), v.ravel(), np.ones(u.size)])
        return float(noise._sample(card, p[0] / p[2], p[1] / p[2])[:, 1].mean())

    return facts, mean


def measures(folder):
    facts, mean = read(folder)
    plan = stage.card()
    width, height = plan["width"], plan["height"]
    turned = facts["turned"]

    def along(x):
        return (width - x["u1"], width - x["u0"]) if turned else (x["u0"], x["u1"])

    inner = lambda x, v0, v1: mean(along(x)[0] + 0.8, along(x)[1] - 0.8, v0, v1)
    whites = [s for s in plan["strips"] if s["kind"] == "white"]
    white = np.mean([inner(s, 4, height - 4) for s in whites])
    out = {}
    for i, s in enumerate(plan["strips"]):
        out[f"strip {i} ({s['kind']})"] = inner(s, 4, height - 4) / white
    for i, c in enumerate(plan["cells"]):
        out[f"cell {i}"] = inner(c, c["v0"] + 2, c["v1"] - 2) / white
    u0, u1 = along(whites[len(whites) // 2])
    middle = mean(u0 + 2, u1 - 2, 5, height - 5)
    for d in NEAR:
        out[f"white, {d} mm from its side"] = (
            mean(u0 + d - 0.15, u0 + d + 0.15, 5, 15) / middle
        )
    for d in NEAR:
        out[f"white, {d} mm below the top"] = (
            mean(u0 + 2, u1 - 2, d - 0.15, d + 0.15) / middle
        )
    for d in NEAR:
        v = height - d
        out[f"white, {d} mm above the foot"] = (
            mean(u0 + 2, u1 - 2, v - 0.15, v + 0.15) / middle
        )
    return facts, out


def report(walk, volume):
    (a, x), (b, y) = measures(walk), measures(volume)
    print(
        f"walk: {a['samples']} samples, {a['seconds']} s; volume: {b['samples']} samples, {b['seconds']} s\n"
    )
    print(
        "| green, relative (cells and strips: to the white strips; white: to its middle) | walk | volume |"
        " walk / volume |"
    )
    print("| --- | --- | --- | --- |")
    for key in x:
        print(f"| {key} | {x[key]:.3f} | {y[key]:.3f} | {x[key] / y[key]:.2f} |")


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="command", required=True)
    r = sub.add_parser("render")
    r.add_argument("list")
    r.add_argument("scene")
    r.add_argument("kind", choices=["walk", "volume"])
    r.add_argument("out")
    r.add_argument("--samples", type=int, default=256)
    r.add_argument("--minutes", type=float, default=120)
    p = sub.add_parser("report")
    p.add_argument("walk")
    p.add_argument("volume")
    a = ap.parse_args()
    if a.command == "render":
        run(render.scene_of(a.list, a.scene), a.kind, a.out, a.samples, a.minutes)
    else:
        report(a.walk, a.volume)


if __name__ == "__main__":
    main()
