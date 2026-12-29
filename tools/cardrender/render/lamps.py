#!/usr/bin/env python3
"""The lamps of the card photo APC_0056, fitted to its bare paper (matt, as modelled) and its white strips, whose
response to every lamp is rendered (cycles/basis.py) instead of modelled. Each white strip is left out in turn and
predicted.

python lamps.py PHOTO FOCAL BASIS_DIR [--out LAMPS.json]     PHOTO: prefix of the photo's local decode (.f32, .json)

Prints render / photo (green) per patch and the readings of the two right-end cells against the photo and against the
rendered plastic's true value. Numbers only."""

import argparse
import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
for folder in (HERE, os.path.join(HERE, ".."), os.path.join(HERE, "..", "cycles")):
    sys.path.insert(0, folder)

import card  # noqa: E402
import compare  # noqa: E402
import diag  # noqa: E402
import lightfit  # noqa: E402
import make_scene  # noqa: E402
import ridges  # noqa: E402
import truth  # noqa: E402

FLOOR = -1.5


def strips(kind):
    return [s for s in card.layout()["strips"] if s["kind"] == kind]


def patches():
    """ "fit": two windows per white strip (the fit's rows); "judged": every strip and the right end's patches."""
    fit, judged = {}, {}
    for i, s in enumerate(strips("white")):
        u0, width = s["u0"], s["u1"] - s["u0"]
        for name, z in (("low", 3), ("high", 11)):
            fit[i, name] = ridges.patch(
                [u0 + width / 4, 0, z], [width / 2, 0, 0], [0, 0, 6], 1
            )
        judged[f"white {i + 1}"] = ridges.patch(
            [u0 + 1.5, 0, 2], [width - 3, 0, 0], [0, 0, 16], 1
        )
    for i, s in enumerate(strips("black")):
        judged[f"black {i + 1}"] = ridges.patch(
            [s["u0"] + 0.4, 0, 2], [2.2, 0, 0], [0, 0, 16], 1
        )
    judged["base top"] = diag.PATCHES["card-right-end"]["base top"]
    return fit, judged


def responses(stack, cam, wanted):
    """{patch: (lamps, 3)} from one picture per lamp on the grid of `cam`."""
    each = [diag.patch_means(image, cam, wanted) for image in stack]
    return {k: np.stack([m[k] for m in each]) for k in wanted}


def seen(response, radiance):
    return (response * radiance).sum(0)


def shrink(photo, step):
    h, w = photo.shape[0] // step, photo.shape[1] // step
    return photo[: h * step, : w * step].reshape(h, step, w, step, 3).mean((1, 3))


def fit(paper, strip_response, strip_values):
    """paper: (points, values); strip_response (rows, lamps, 3), strip_values (rows, 3). (radiance, facts)"""
    centre = (card.layout()["width"] / 2, 0)
    lights, facts = lightfit.fit(
        *paper[:2], centre, FLOOR, paper[2], (strip_response, strip_values)
    )
    return np.array([q["radiance"] for q in lights]), facts


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("photo")
    ap.add_argument("focal", type=float)
    ap.add_argument("basis")
    ap.add_argument("--out")
    a = ap.parse_args()
    rgb, meta = make_scene.load(a.photo)
    _, _, _, solids, points, values = make_scene.card_paper(rgb, meta, a.focal)
    paper = (points, values, solids)
    with open(os.path.join(a.basis, "facts.json")) as f:
        facts = json.load(f)
    cam, step = facts["camera"], facts["step"]
    small = dict(
        cam, f=cam["f"] / step, width=cam["width"] // step, height=cam["height"] // step
    )
    frame = np.load(os.path.join(a.basis, "frame.npy"))
    reduced = shrink(rgb, step)
    rows, judged = patches()
    response = responses(frame, small, {**rows, **judged})
    real = diag.patch_means(reduced, small, {**rows, **judged})

    face = diag.PATCHES["card-right-end-face"]
    x, y, w, h = cam["crop"]
    crop = np.load(os.path.join(a.basis, "crop.npy"))
    full = np.zeros((len(crop), cam["height"], cam["width"], 3), "f4")
    full[:, y : y + h, x : x + w] = crop
    fine = responses(full, cam, face)
    fine_real = diag.patch_means(rgb, cam, face)

    cells = card.layout()["cells"]
    right = {"cell low": 16, "cell high": 8}
    assert cells[15]["u0"] == cells[7]["u0"] == 106
    true = truth.true_readings()

    def report(label, radiance, left):
        out = [f"{k} {seen(response[k], radiance)[1] / real[k][1]:.3f}" for k in judged]
        print(f"{label}: " + ", ".join(out))
        if left is not None:
            name = f"white {left + 1}"
            print(
                f"   left out: {name} {seen(response[name], radiance)[1] / real[name][1]:.3f}"
            )
        got = {k: seen(fine[k], radiance) for k in face}
        print(
            "   fine crop, right end: "
            + ", ".join(f"{k} {got[k][1] / fine_real[k][1]:.3f}" for k in face)
        )
        for name, number in right.items():
            r = truth.reading(got[name], got["black strip"], got["white strip"])
            p = truth.reading(
                fine_real[name], fine_real["black strip"], fine_real["white strip"]
            )
            print(
                f"   {name}: dE00 to photo {compare.de00(r, p):.2f}, to the rendered plastic {compare.de00(r, true[number - 1]):.2f}"
            )

    print(f"alpha {facts['alpha']}")
    report("scene's own lamps", np.array(facts["radiance"]), None)
    result = None
    for left in (None, *range(len(strips("white")))):
        use = [k for k in rows if k[0] != left]
        radiance, about = fit(
            paper,
            np.stack([response[k] for k in use]),
            np.stack([real[k] for k in use]),
        )
        label = "fit to all strips" if left is None else f"fit without white {left + 1}"
        report(label, radiance, left)
        print(
            f"   smoothing {about['smoothing']:g}, strip rows rms {about['wall_relative_rms'][1]:.3f}"
        )
        if left is None:
            result = radiance
    if a.out:
        with open(a.out, "w") as f:
            json.dump(dict(alpha=facts["alpha"], radiance=result.tolist()), f)


if __name__ == "__main__":
    main()
