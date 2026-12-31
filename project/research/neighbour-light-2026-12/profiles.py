"""Runs at commit b94b61d1 (it uses the tracer of tools/cardrender, deleted since).

Edge-to-middle profile of every colour cell of the three cards: a model's prediction and the photos.

python profiles.py model OUT.json                 the transport tracer of tools/cardrender on each card
python profiles.py layouts OUT.json               the same on layout changes around solid yellow
python profiles.py photos DECODES CORNERS OUT.json
    DECODES: folder of APC_NNNN.f32 (linear sRGB, 2016 x 1512); CORNERS: folder of opt-NNNN.json (card corners). Both
    are private inputs on the owner's side; only ratios leave this script.

The statistic per cell and channel: A = (n(white side) - n(black side)) / n(middle), where n = (c - k) / (w - k) with
the white w a straight line through the row's white strips and the black k interpolated (log) between its black ones,
the sides 1 to 2.5 mm inside each edge and the middle 4 to 6 mm. A positive A: brighter beside white than beside
black. The cells alternate which side is white, so what is left of the light's slope along the card changes sign."""

import json
import os
import sys
import tempfile

import numpy as np
from scipy.ndimage import map_coordinates

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "../../..")
sys.path.insert(0, os.path.join(ROOT, "tools/cardrender"))
import card  # noqa: E402

W, H = 119.0, 20.0
NAMES = dict(Cyan=0, Magenta=1, Yellow=2, Black=3, White=4)
SIDE, MIDDLE = (1.0, 2.5), (4.0, 6.0)  # mm from a cell's edge
PHOTOS = dict(
    D13=("0056", "0057", "0059", "0060"),
    B=("0077", "0078", "0079", "0081", "0082"),
    A=("0083", "0084", "0085", "0087", "0088"),
)


def cards():
    """{card: (strips [(kind, u0, u1)], cells [(u0, u1, top row?, slots, ratios)])}"""
    lay = card.layout()
    strips = [(s["kind"], s["u0"], s["u1"]) for s in lay["strips"]]
    out = dict(
        D13=(
            strips,
            [
                (
                    c["u0"],
                    c["u1"],
                    c["v0"] == 0,
                    [s - 1 for s in c["slots"]],
                    c["ratios"],
                )
                for c in lay["cells"]
            ],
        )
    )
    for name in "AB":
        with open(
            os.path.join(ROOT, f"project/test-prints/eval-2b-job1/layout_{name}.json")
        ) as f:
            lay = json.load(f)
        x, z = lay["strips"][0]["x0"], min(c["z0"] for c in lay["cells"])
        cells = []
        for c in lay["cells"]:
            parts = c["label"].split(": ")[-1].split(" · ")
            slots = [NAMES[p.split()[0]] for p in parts]
            ratios = [float(p.split()[1].rstrip("%")) / 100 for p in parts]
            cells.append((c["x0"] - x, c["x1"] - x, c["z0"] > z, slots, ratios))
        out[name] = (
            [(s["kind"], s["x0"] - x, s["x1"] - x) for s in lay["strips"]],
            cells,
        )
    return out


def statistic(strips, cells, column):
    """`column(u0, u1, top)`: mean linear RGB over u0..u1 mm of a row. -> per cell (side white, side black, middle)."""
    out = []
    for u0, u1, top, _, _ in cells:
        mid = lambda kind: [(a + b) / 2 for k, a, b in strips if k == kind]
        white = np.array(
            [column(a + 1, b - 1, top) for k, a, b in strips if k == "white"]
        )
        black = np.array(
            [column(a + 0.7, b - 0.7, top) for k, a, b in strips if k == "black"]
        )
        left_white = any(k == "white" and abs(b - u0) < 0.1 for k, a, b in strips)

        def n(a, b):
            u = (a + b) / 2
            w = np.array(
                [
                    np.polyval(np.polyfit(mid("white"), white[:, c], 1), u)
                    for c in range(3)
                ]
            )
            k = np.array(
                [
                    np.exp(
                        np.interp(
                            u, mid("black"), np.log(np.maximum(black[:, c], 1e-6))
                        )
                    )
                    for c in range(3)
                ]
            )
            return (column(a, b, top) - k) / (w - k)

        left, right = n(u0 + SIDE[0], u0 + SIDE[1]), n(u1 - SIDE[1], u1 - SIDE[0])
        middle = n(u0 + MIDDLE[0], u0 + MIDDLE[1])
        near_white, near_black = (left, right) if left_white else (right, left)
        out.append(
            dict(
                white=near_white.tolist(),
                black=near_black.tolist(),
                middle=middle.tolist(),
                left_white=left_white,
            )
        )
    return out


def model(out, paths=6000, texel=0.25):
    with open(card.OPTICS) as f:
        opt = json.load(f)
    mut = np.array(opt["mut"])
    mus = mut * np.array(opt["albedo"])
    result = {}
    with tempfile.TemporaryDirectory() as tmp:
        exe = card.build_tracer(os.path.join(tmp, "cardtrace"))
        for name, (strips, cells) in cards().items():
            mats, boxes = [], []

            def material(slots, ratios):
                t = sum(r * mut[s] for s, r in zip(slots, ratios))
                q = sum(r * mus[s] for s, r in zip(slots, ratios))
                mats.append((t, q / t))
                return len(mats) - 1

            black, white = material([3], [1]), material([4], [1])
            for kind, a, b in strips:
                boxes.append([a, b, 0, H, black if kind == "black" else white])
            for u0, u1, top, slots, ratios in cells:
                boxes.append(
                    [
                        u0,
                        u1,
                        H / 2 if top else 0,
                        H if top else H / 2,
                        material(slots, ratios),
                    ]
                )
            # "solid": the whole 6 mm in the recipe, as the renderer models it. "wall": only the 1.26 mm the three
            # wall loops give, nothing behind.
            for depth_name, depth in (("solid", 6.0), ("wall", 1.26)):
                scene, raw = os.path.join(tmp, "scene"), os.path.join(tmp, "raw")
                card.write_scene(scene, boxes, mats, W, H, depth)
                card.trace(exe, scene, raw, texel, 1.0, paths, 20, 1)
                o, _ = card.read_transport(raw)
                # the sky in front of the face only: azimuth bins within 90 degrees of the face's normal
                image = o[
                    ...,
                    [j for j in range(o.shape[-1]) if j % 12 in (0, 1, 2, 9, 10, 11)],
                ].sum(-1)

                def column(a, b, top, image=image):
                    z0, z1 = (12, 18) if top else (2, 8)
                    rows = slice(int(H - z1), int(H - z0))
                    return image[
                        rows, int(round(a / texel)) : int(round(b / texel))
                    ].mean((0, 1))

                result.setdefault(name, {})[depth_name] = statistic(
                    strips, cells, column
                )
                print(name, depth_name, "done", flush=True)
                with open(out, "w") as f:
                    json.dump(result, f)


def homography(corners):
    src = [(0, H), (W, H), (W, 0), (0, 0)]
    rows, rhs = [], []
    for (u, z), c in zip(src, corners):
        rows += [
            [u, z, 1, 0, 0, 0, -u * c["x"], -z * c["x"]],
            [0, 0, 0, u, z, 1, -u * c["y"], -z * c["y"]],
        ]
        rhs += [c["x"], c["y"]]
    return np.append(np.linalg.solve(rows, rhs), 1).reshape(3, 3)


def layouts(out, paths=6000, texel=0.25):
    """The solid yellow cell of the Dec 13 card (10 mm, white strip on its left, black on its right) on a cut of the
    card, its middle's transport against that of an all-yellow card: {depth: {variant: ratio per channel}}."""
    with open(card.OPTICS) as f:
        opt = json.load(f)
    mut = np.array(opt["mut"])
    mus = mut * np.array(opt["albedo"])
    strips, cells = cards()["D13"]
    u0, u1, top, _, _ = cells[1]
    left, width = u0 - 16, u1 - u0 + 32
    black_side = (u1, u1 + 3)
    result = {}
    with tempfile.TemporaryDirectory() as tmp:
        exe = card.build_tracer(os.path.join(tmp, "cardtrace"))
        mats = [(mut[s], mus[s] / mut[s]) for s in range(5)]

        def box(a, b, high, s):
            return [a - left, b - left, H / 2 if high else 0, H if high else H / 2, s]

        base = [
            box(a, b, high, NAMES["Black" if k == "black" else "White"])
            for k, a, b in strips
            for high in (0, 1)
        ]
        for c0, c1, high, slots, ratios in cells:
            mats.append(
                (
                    sum(r * mut[s] for s, r in zip(slots, ratios)),
                    sum(r * mus[s] for s, r in zip(slots, ratios)),
                )
            )
            mats[-1] = (mats[-1][0], mats[-1][1] / mats[-1][0])
            base.append(box(c0, c1, high, len(mats) - 1))
        base = [
            [max(a, 0), min(b, width), *rest]
            for a, b, *rest in base
            if b > 0 and a < width
        ]
        yellow = NAMES["Yellow"]
        variants = {
            "as printed": base,
            "white for the black beside it": [
                box(*black_side, top, NAMES["White"]),
                *base,
            ],
            "cell 3 mm wider on both sides": [
                box(u0 - 3, u0, top, yellow),
                box(u1, u1 + 3, top, yellow),
                *base,
            ],
            "all yellow": [[0, width, 0, H, yellow]],
            "all white": [[0, width, 0, H, NAMES["White"]]],
            "all black": [[0, width, 0, H, NAMES["Black"]]],
        }
        for depth_name, depth in (("solid", 6.0), ("wall", 1.26)):
            seen = {}
            for name, boxes in variants.items():
                scene, raw = os.path.join(tmp, "scene"), os.path.join(tmp, "raw")
                card.write_scene(scene, boxes, mats, width, H, depth)
                card.trace(exe, scene, raw, texel, 1.0, paths, 20, 1)
                o, _ = card.read_transport(raw)
                image = o[
                    ...,
                    [j for j in range(o.shape[-1]) if j % 12 in (0, 1, 2, 9, 10, 11)],
                ].sum(-1)
                rows = (
                    slice(int(H - 18), int(H - 12))
                    if top
                    else slice(int(H - 8), int(H - 2))
                )
                columns = slice(
                    int(round((u0 + MIDDLE[0] - left) / texel)),
                    int(round((u0 + MIDDLE[1] - left) / texel)),
                )
                seen[name] = image[rows, columns].mean((0, 1))
                print(depth_name, name, "done", flush=True)
            white, black = seen.pop("all white"), seen.pop("all black")
            result[depth_name] = {
                name: (v / seen["all yellow"]).tolist() for name, v in seen.items()
            }
            # the card's reading of a yellow that had no neighbours, against references that had none
            result[depth_name]["n without neighbours"] = (
                (seen["all yellow"] - black) / (white - black)
            ).tolist()
            with open(out, "w") as f:
                json.dump(result, f, indent=1)


def marked(decodes, corners, photo):
    """The card's four corners in the decode: the Dec 13 intake's, else the job 1 reader's files."""
    here = os.path.dirname(os.path.abspath(__file__))
    with open(
        os.path.join(here, "../../test-prints/card-2026-12-13/intake/intake-dll.json")
    ) as f:
        for entry in json.load(f)["intake"]:
            if entry["photo"] == f"APC_{photo}.dng" and "corners" in entry:
                return entry["corners"]
    path = os.path.join(corners, f"opt-{photo}.json")
    if not os.path.exists(path):
        path = os.path.join(decodes, f"APC_{photo}.json")
    with open(path) as f:
        return json.load(f)["corners"]


def photos(decodes, corners, out):
    result = {}
    for name, (strips, cells) in cards().items():
        for photo in PHOTOS[name]:
            image = np.fromfile(
                os.path.join(decodes, f"APC_{photo}.f32"), "f4"
            ).reshape(1512, 2016, -1)[..., :3]
            h = homography(marked(decodes, corners, photo))

            def column(a, b, top, image=image, h=h):
                z0, z1 = (12, 18) if top else (2, 8)
                u, z = np.meshgrid(np.linspace(a, b, 24), np.linspace(z0, z1, 40))
                q = np.stack([u, z, np.ones_like(u)], -1) @ h.T
                x, y = q[..., 0] / q[..., 2], q[..., 1] / q[..., 2]
                return np.array(
                    [
                        np.median(
                            map_coordinates(image[..., c], [y - 0.5, x - 0.5], order=1)
                        )
                        for c in range(3)
                    ]
                )

            # only the ratio A leaves: the readings themselves are the owner's photos
            result.setdefault(name, {})[photo] = [
                dict(A=((np.array(c["white"]) - c["black"]) / c["middle"]).tolist())
                for c in statistic(strips, cells, column)
            ]
    with open(out, "w") as f:
        json.dump(result, f)


if __name__ == "__main__":
    if sys.argv[1] == "model":
        model(sys.argv[2])
    elif sys.argv[1] == "layouts":
        layouts(sys.argv[2])
    else:
        photos(*sys.argv[2:5])
