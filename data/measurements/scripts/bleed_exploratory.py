"""Lateral-bleed coupon A: EXPLORATORY (post hoc, data already seen) analysis.  Cannot confirm or reject the pre-registration.
Same geometry/windows as bleed_analyze.py (no window moved).  Adds: (1) a lighting correction along the strip taken from the
white paper beside the strip (not from the pins), (2) corrected D1/D3 per window and photo, (3) channel-ratio evidence that does
not depend on the lighting level, (4) JPG obliques IMG_2800/2801 (Display P3 JPEG -> linear sRGB, rotated 90 deg clockwise so the
strip is vertical).
Usage (repo root): python3 -I data/measurements/scripts/bleed_exploratory.py DEC_DIR ANALYSIS.json OUT.json
(ANALYSIS.json = bleed_analyze.py output for the DNG faces; the JPG faces are fitted here with the same code.)"""

import importlib.util
import json
import os
import subprocess
import sys
import tempfile

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
spec = importlib.util.spec_from_file_location(
    "ba", os.path.join(HERE, "bleed_analyze.py")
)
ba = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ba)

P3_TO_SRGB = np.array(
    [
        [1.2249401, -0.2249404, 0.0],
        [-0.0420569, 1.0420571, 0.0],
        [-0.0196376, -0.0786361, 1.0982735],
    ]
)
# (photo, face, V, (row, Lcol, Rcol) near the top end, near the bottom end), hand read from gridded crops of the rotated JPG
JPG_FACES = {
    "7front": (
        "7",
        "front",
        6.0,
        (300, 582, 625),
        (1600, 532, 577),
        ((300, 625, 728), (1600, 577, 689)),
    ),
    "7top": ("7", "top", 8.0, (300, 625, 728), (1600, 577, 689)),
    "8front": (
        "8",
        "front",
        6.0,
        (300, 596, 645),
        (1600, 535, 580),
        ((300, 645, 735), (1600, 580, 693)),
    ),
    "8top": ("8", "top", 8.0, (300, 645, 735), (1600, 580, 693)),
}
JPG_SRC = {"7": "IMG_2800.jpg", "8": "IMG_2801.jpg"}
LABEL = {
    "1": "APC_0001 RAW overhead",
    "2": "APC_0002 RAW overhead",
    "4": "APC_0004 RAW wall",
    "5": "APC_0005 RAW oblique",
    "6": "APC_0006 RAW oblique",
    "7": "IMG_2800 JPG oblique",
    "8": "IMG_2801 JPG oblique",
}
CRIT = [
    "W pin 1.1 [C|C]|inset",
    "W pin 3 [C|C]|inset",
    "W pin 6 [C|C]|inset",
    "W pin 12 [C|C]|inset",
    "W pin 3 [M|M]|inset",
    "W pin 3 [Y|Y]|inset",
]
CTRL = ["W pin 12 [C|C]|centre3", "K pin 3 [C|M]|inset", "K block|centre6"]


def jpg_to_lin(path):
    im = Image.open(path).convert("RGB").rotate(-90, expand=True)
    a = np.asarray(im, dtype=np.float64) / 255
    lin = np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
    return np.clip(lin @ P3_TO_SRGB.T, 0, None).astype("<f4")


def window_rgb(im, mp, u0, u1, v0, v1):
    pw = ba.poly(mp, u0, u1, v0, v1)
    x0 = int(max(0, np.floor(pw[:, 0].min()) - 1))
    x1 = int(np.ceil(pw[:, 0].max()) + 2)
    y0 = int(max(0, np.floor(pw[:, 1].min()) - 1))
    y1 = int(np.ceil(pw[:, 1].max()) + 2)
    sy, sx = np.mgrid[y0:y1, x0:x1]
    m = ba.inside(pw, sx.astype(float), sy.astype(float))
    return np.median(im[sy[m], sx[m]], axis=0), int(m.sum())


def paper_rgb(im, mp, u, V, right_col_off):
    """median linear RGB of a small patch of white paper beside the strip at strip position u (mm): the mapped mid-face
    point shifted right by the strip's visible half-width plus an offset, in pixels (columns)."""
    c, r = mp(u, V / 2)
    c = int(round(float(c) + right_col_off))
    r = int(round(float(r)))
    return np.median(im[r - 6 : r + 7, c - 6 : c + 7].reshape(-1, 3), axis=0)


def de_pairs(pairs):
    with tempfile.TemporaryDirectory() as td:
        a = os.path.join(td, "in.json")
        b = os.path.join(td, "out.json")
        json.dump(pairs, open(a, "w"))
        subprocess.run(
            ["npx", "tsx", "../data/measurements/scripts/bleed_de.ts", a, b],
            cwd=os.path.join(REPO, "app"),
            check=True,
        )
        return json.load(open(b))


def main():
    dec, anap, outp = sys.argv[1:4]
    ana = json.load(open(anap))
    preds = json.load(open(os.path.join(ba.LL, "predictions.json")))["windows"]
    for n, f in JPG_SRC.items():
        lin = jpg_to_lin(os.path.join(REPO, "data", "photos", f))
        lin.tofile(os.path.join(dec, "APC_000%s.f32" % n))
        json.dump(
            dict(width=lin.shape[1], height=lin.shape[0]),
            open(os.path.join(dec, "APC_000%s.json" % n), "w"),
        )
    ba.FACES.update(JPG_FACES)
    faces = {
        k: dict(
            photo=v["photo"],
            face=v["face"],
            P=v["corners_px"],
            V=8.0 if v["face"] == "top" else 6.0,
        )
        for k, v in ana["faces"].items()
    }
    imgs = {}
    for key in JPG_FACES:
        n = JPG_FACES[key][0]
        im = imgs.setdefault(n, ba.load(dec, n))
        fit = ba.fit_face(im, key)
        faces[key] = dict(
            photo=n,
            face=JPG_FACES[key][1],
            P=[float(x) for x in fit["P"]],
            V=fit["V"],
            rms=fit["rms"],
            npts=fit["npts"],
        )
    rows = []
    for key, fc in faces.items():
        n = fc["photo"]
        im = imgs.setdefault(n, ba.load(dec, n))
        h = "top" if fc["face"] == "top" else "wall"
        mp = ba.make_map(fc["P"], fc["V"])
        # paper offset: columns from the face's mid line to the paper: strip visible right edge of this photo + 50 px
        cmid, _ = mp(ba.LM / 2, fc["V"] / 2)
        right = max(
            float(ba.make_map(f2["P"], f2["V"])(ba.LM / 2, f2["V"])[0])
            for f2 in faces.values()
            if f2["photo"] == n
        )
        off = right - float(cmid) + 70
        wins = [w for w in ba.windows_for(fc["face"])]
        wid_all = {w["id"]: w for w in wins}
        for w in wins:
            u0 = w["x0"]
            u1 = w["x1"]
            v0, v1 = (2.8, 5.2) if h == "top" else (1.0, 5.0)
            rgb, npx = window_rgb(im, mp, u0, u1, v0, v1)
            pap = paper_rgb(im, mp, (u0 + u1) / 2, fc["V"], off)
            rows.append(
                dict(
                    face=key,
                    photo=n,
                    label=LABEL[n],
                    height=h,
                    id=w["id"],
                    x_mid=(u0 + u1) / 2,
                    npx=npx,
                    paper_off=float(off),
                    raw=[float(x) for x in rgb],
                    paper=[float(x) for x in pap],
                )
            )
    # per face: lighting correction and D values
    out = []
    for key in faces:
        R = {r["id"]: r for r in rows if r["face"] == key}
        h = R[next(iter(R))]["height"]
        wb = R["A|W block|centre6|" + h]
        wlin = preds["A|W block|centre6|" + h]["model_1d"]["lin"]
        for r in R.values():
            p = preds[r["id"]]
            f_norm = [wlin[c] / wb["raw"][c] for c in range(3)]
            f_light = [wb["paper"][c] / r["paper"][c] for c in range(3)]
            r["norm"] = [r["raw"][c] * f_norm[c] for c in range(3)]
            r["corr"] = [r["norm"][c] * f_light[c] for c in range(3)]
            r["lin_1d"] = p["model_1d"]["lin"]
            r["lin_3d"] = p["model_3d"]["lin_on_1d_scale"]
            r["ratio_3d"] = p["model_3d"]["ratio_to_W_block"]
            r["ratio_raw"] = [r["raw"][c] / wb["raw"][c] for c in range(3)]
        out += list(R.values())
    pairs = []
    for r in out:
        pairs += [
            [r["norm"], r["lin_1d"]],
            [r["norm"], r["lin_3d"]],
            [r["corr"], r["lin_1d"]],
            [r["corr"], r["lin_3d"]],
        ]
    de = de_pairs(pairs)
    for i, r in enumerate(out):
        r["D1_norm"], r["D3_norm"], r["D1_corr"], r["D3_corr"] = [
            round(x, 3) for x in de[4 * i : 4 * i + 4]
        ]
    ovd = os.path.join(os.path.dirname(os.path.abspath(outp)), "overlays_expl")
    os.makedirs(ovd, exist_ok=True)
    for n in sorted({fc["photo"] for fc in faces.values()}):
        im = imgs[n]
        s = np.clip(im * (2.2 if n in "12456" else 1.0), 0, 1)
        s = np.where(s <= 0.0031308, 12.92 * s, 1.055 * np.power(s, 1 / 2.4) - 0.055)
        keys = [k for k in faces if faces[k]["photo"] == n]
        xs = []
        ys = []
        for k in keys:
            mp = ba.make_map(faces[k]["P"], faces[k]["V"])
            for u in (0, ba.LM):
                for v in (0, faces[k]["V"]):
                    c, r = mp(u, v)
                    xs.append(float(c))
                    ys.append(float(r))
        x0, x1, y0, y1 = (
            int(min(xs)) - 120,
            int(max(xs)) + 160,
            int(min(ys)) - 40,
            int(max(ys)) + 40,
        )
        x0 = max(x0, 0)
        y0 = max(y0, 0)
        from PIL import ImageDraw

        img = Image.fromarray((s[y0:y1, x0:x1] * 255 + 0.5).astype(np.uint8)).resize(
            ((x1 - x0) * 2, (y1 - y0) * 2)
        )
        d = ImageDraw.Draw(img)
        for k in keys:
            mp = ba.make_map(faces[k]["P"], faces[k]["V"])
            top = faces[k]["face"] == "top"
            for r in [r for r in out if r["face"] == k]:
                w = [w for w in ba.windows_for(faces[k]["face"]) if w["id"] == r["id"]][
                    0
                ]
                v0, v1 = (2.8, 5.2) if top else (1.0, 5.0)
                pw = ba.poly(mp, w["x0"], w["x1"], v0, v1)
                d.polygon(
                    [((x - x0) * 2, (y - y0) * 2) for x, y in pw],
                    outline=(255, 40, 40) if top else (255, 255, 0),
                )
                c, rr = mp(r["x_mid"], faces[k]["V"] / 2)
                if r["id"].endswith("centre6|" + r["height"]) or "inset" in r["id"]:
                    cp = (float(c) + r["paper_off"] - x0) * 2, (float(rr) - y0) * 2
                    d.rectangle(
                        [cp[0] - 12, cp[1] - 12, cp[0] + 12, cp[1] + 12],
                        outline=(0, 255, 255),
                    )
        img.save(os.path.join(ovd, "bleedA_exploratory_%s.png" % n))
    json.dump(
        dict(
            rows=out,
            faces={k: {kk: vv for kk, vv in v.items()} for k, v in faces.items()},
        ),
        open(outp, "w"),
        indent=1,
        sort_keys=True,
    )


if __name__ == "__main__":
    main()
