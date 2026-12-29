#!/usr/bin/env python3
"""Diagnosis renders: one part of a scene switched at a time (CYCLES.md, "Roughness in a reading" and "Levels").
Nothing here is a setting of the renderer.

python diag.py render SCENE.json VARIANT OUT [--samples N] [--alpha A] [--scale S] [--threads N]
python diag.py measure SCENE.json PHOTO DIR...      PHOTO: prefix of the photo's local decode (.f32, .json)

VARIANT: ref, face (the card's end with both strips and both colour cells), black-volume (the black plastic returns
nothing from inside), no-surface (no surface reflection or refraction), white-dim (white's albedo times 0.9),
light-uniform (the fitted lamps all equally bright), no-phone, groove-overlap (top lines' grooves as deep as two
overlapping half-round ends leave), groove-none."""

import argparse
import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "../render"))
sys.path.insert(0, HERE)

import geometry  # noqa: E402
import ridges  # noqa: E402
import to_chain  # noqa: E402

BLACK_ALBEDO = (
    0.5
)  # materials below this albedo in every channel and above this sigma are the black plastic
BLACK_SIGMA = 16.0
# depth of the valley between two half-round ends of radius 0.1 that overlap by WIDTH - SPACING, mm
OVERLAP_DEPTH = 0.1 - np.sqrt(
    0.1**2 - (0.1 - (geometry.WIDTH - geometry.SPACING) / 2) ** 2
)
# the card's end face: white strip u 100..106, two colour cells 106..116, black strip 116..119
FACE_CROP, FACE_WINDOW = [1588, 566, 306, 272], [[100, 119], [0, 6], [0, 20]]


def change(spec, variant):
    """The scene with one part switched; module-level switches for what is not in the file."""
    black = [
        m
        for m in spec["materials"]
        if min(m["sigma_t"]) > BLACK_SIGMA and max(m["albedo"]) < BLACK_ALBEDO
    ]
    white = [m for m in spec["materials"] if min(m["albedo"]) > 0.99]
    if variant == "face":
        spec["camera"]["crop"] = FACE_CROP
        spec["blocks"][0]["window"] = FACE_WINDOW
        spec["name"] += "-face"
    elif variant == "black-volume":
        assert black
        for m in black:
            m["albedo"] = [0.0, 0.0, 0.0]
    elif variant == "no-surface":
        import render

        render.N_REFR = 1.0
    elif variant == "white-dim":
        assert white
        for m in white:
            m["albedo"] = [0.9 * a for a in m["albedo"]]
    elif variant == "light-uniform":
        lit = np.array([q["radiance"] for q in spec["lights"]])
        for q in spec["lights"]:
            q["radiance"] = lit.mean(0).tolist()
    elif variant == "no-phone":
        spec["sheets"] = spec["sheets"][:-1]
    elif variant in ("groove-overlap", "groove-none"):
        deep = geometry.top_grooves
        k = OVERLAP_DEPTH / 0.1 if variant == "groove-overlap" else 0.0
        geometry.top_grooves = lambda *a: k * deep(*a)
    else:
        assert variant == "ref", variant
    return spec


PATCHES = {
    "card-right-end": {
        "black strip": ridges.patch([116.4, 0, 2], [2.2, 0, 0], [0, 0, 6], 1),
        "cell low": ridges.patch([111.5, 0, 2], [4, 0, 0], [0, 0, 6], 1),
        "base top": ridges.lines(135, -0.001, (118.5, -3.3), 2.5, 2.5),
        "paper": ridges.patch([123.5, -1, -1.5], [2, 0, 0], [0, 4, 0], 1),
    },
    "card-right-end-face": {
        "white strip": ridges.patch([101.5, 0, 2], [3, 0, 0], [0, 0, 16], 1),
        "cell low": ridges.patch([108, 0, 2], [6, 0, 0], [0, 0, 6], 1),
        "cell high": ridges.patch([108, 0, 12], [6, 0, 0], [0, 0, 6], 1),
        "black strip": ridges.patch([116.4, 0, 2], [2.2, 0, 0], [0, 0, 16], 1),
    },
}


def patch_means(image, cam, patches):
    """Mean linear RGB of each patch."""
    out = {}
    s, t = np.meshgrid((np.arange(80) + 0.5) / 80, (np.arange(200) + 0.5) / 200)
    for name, p in patches.items():
        at = ridges.project(
            cam, p["origin"] + s[..., None] * p["along"] + t[..., None] * p["across"]
        )
        out[name] = np.array(
            [
                ridges.map_coordinates(
                    image[..., c], [at[..., 1] - 0.5, at[..., 0] - 0.5], order=1
                ).mean()
                for c in range(3)
            ]
        )
    return out


def on_grid(folder):
    """A render's region, a mean per decoded pixel, placed on the photo's grid."""
    facts, fine, *_ = to_chain.load([folder])
    cam, k = facts["camera"], facts["scale"]
    x, y, w, h = (int(round(v)) for v in facts["region_decoded"])
    full = np.zeros((cam["height"], cam["width"], 3), "f4")
    full[y : y + h, x : x + w] = fine.reshape(h, k, w, k, 3).mean((1, 3))
    return full, facts


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("what", choices=("render", "measure"))
    ap.add_argument("scene")
    ap.add_argument("rest", nargs="+")
    ap.add_argument("--samples", type=int, default=48)
    ap.add_argument("--alpha", type=float)
    ap.add_argument("--scale", type=int, default=8)
    ap.add_argument("--threads", type=int, default=4)
    a = ap.parse_args()
    with open(a.scene) as f:
        spec = json.load(f)
    if a.what == "render":
        import scene as sc

        variant, out = a.rest
        alpha = a.alpha or sc.draw_alpha(list(spec["name"].encode()))
        sc.run(
            change(spec, variant),
            out,
            scale=a.scale,
            alpha=alpha,
            samples=a.samples,
            batch=16,
            threads=a.threads,
            log=lambda s: print(s, flush=True),
        )
        return
    photo = ridges.load(a.rest[0])
    for folder in a.rest[1:]:
        image, facts = on_grid(folder)
        name = spec["name"] + ("-face" if facts["camera"]["crop"] == FACE_CROP else "")
        if name not in PATCHES:
            continue
        real = patch_means(photo, facts["camera"], PATCHES[name])
        got = patch_means(image, facts["camera"], PATCHES[name])
        print(os.path.basename(folder.rstrip("/")))
        for k in got:
            print(
                f"   {k:12s} render {got[k].round(4)}  render / photo {(got[k] / real[k]).round(3)}"
            )


if __name__ == "__main__":
    main()
