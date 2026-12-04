# P3C translucent black test v2: wedge photos. Sharp: IMG_2796/2797/2798 measured; blurry IMG_2794/2795 quantified only.
import sys, json, os, itertools

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image, ImageOps, ImageDraw
from colorlib import de00
from tk2_wgeom import WP, BLURRY, TILES, STRIPS, boxes
from tk2_measure_lib import stats, edge_width, r1, r4, lin3, lab_lin

OUT = sys.argv[1] if len(sys.argv) > 1 else "."


def load(f):
    return ImageOps.exif_transpose(Image.open(f)).convert("RGB")


res = {}
blur = {}
for p, g in WP.items():
    im = load(g["file"])
    A = np.asarray(im)
    s = im.width / 1400
    B = boxes(g)
    ov = im.copy()
    d = ImageDraw.Draw(ov)
    sc = lambda b: tuple(v * s for v in b)
    out = {}
    for (i, st), b in B.items():
        yb = B[(i, "Y")]
        pb = (
            b[0],
            yb[1] - 62,
            b[2],
            yb[3] - 62,
        )  # paper box 62 thumb units above the tile's yellow strip box
        pct, med, clip, crush = stats(A, sc(b))
        ppct, pmed, _, _ = stats(A, sc(pb))
        d.rectangle(sc(b), outline="red", width=3)
        d.rectangle(sc(pb), outline="magenta", width=2)
        e = {}
        for nm, raw, pr in (("p", pct, ppct), ("med", med, pmed)):
            v = lin3(raw)
            vn = v / lin3(pr) * 0.9
            e[nm] = dict(
                srgb=r1(raw),
                paper_srgb=r1(pr),
                lin_raw=r4(v),
                lin=r4(vn),
                lab=r1(lab_lin(vn)),
                lab_raw=r1(lab_lin(v)),
            )
        e["clip"] = round(clip, 3)
        e["crush"] = round(crush, 3)
        out[f"{TILES[i]}|{st}"] = e
    # noise floor: 4 sub-boxes per strip on the 4.8 mm tile
    nz = {}
    for st in STRIPS:
        b = B[(0, st)]
        cx = (b[0] + b[2]) / 2
        labs = []
        lins = []
        yb = B[(0, "Y")]
        pb = (b[0], yb[1] - 62, b[2], yb[3] - 62)
        pn = lin3(stats(A, sc(pb))[0])
        for dx in (-45, -15, 15, 45):
            sb = (cx + dx - 13, b[1], cx + dx + 13, b[3])
            ds = stats(A, sc(sb))
            v = lin3(ds[0]) / pn * 0.9
            lins.append(v)
            labs.append(lab_lin(v))
            d.rectangle(sc(sb), outline="yellow", width=1)
        lins = np.array(lins)
        de = [de00(a, b2) for a, b2 in itertools.combinations(labs, 2)]
        nz[st] = dict(
            lin_mean=r4(lins.mean(0)),
            lin_sd=r4(lins.std(0, ddof=1)),
            rel_sd=r4(lins.std(0, ddof=1) / lins.mean(0)),
            dE_pairs_mean=round(float(np.mean(de)), 2),
            dE_pairs_max=round(float(np.max(de)), 2),
            L=r1([l[0] for l in labs]),
        )
    ov.resize((int(ov.width * 0.7), int(ov.height * 0.7))).save(
        f"{OUT}/overlays/tk2_wedge_{g['img']}_{p}_overlay.png"
    )
    # blur on this photo, window per tile column
    pitch = g["pitch"][0] * s
    ew = []
    for i, x in enumerate(g["x"]):
        y0 = g["y0"][0] + (g["y0"][1] - g["y0"][0]) * i / 9
        w = edge_width(
            A,
            (x - 55) * s,
            (y0 - 30) * s,
            (x + 55) * s,
            (y0 + 4 * g["pitch"][0] + 10) * s,
        )
        ew.append(None if w is None else round(w, 1))
    res[p] = dict(
        img=g["img"],
        tiles=out,
        noise_4p8=nz,
        edge_px_per_tile=ew,
        strip_pitch_px=round(pitch, 1),
    )
for p, g in BLURRY.items():
    im = load(g["file"])
    A = np.asarray(im)
    s = im.width / 1400
    x0, x1 = g["x"]
    y0, y1 = g["y"]
    ew = []
    for xs in range(x0, x1 - 110, 110):
        w = edge_width(A, xs * s, y0 * s, (xs + 110) * s, y1 * s)
        ew.append(None if w is None else round(w, 1))
    blur[p] = dict(
        img=g["img_name"], edge_px_windows=ew, strip_pitch_px_est=round(40 * s, 1)
    )
json.dump(
    dict(sharp=res, blurry=blur), open(f"{OUT}/tk2_wedge_results.json", "w"), indent=1
)
for p, v in res.items():
    print(
        p, v["img"], "edge px/tile", v["edge_px_per_tile"], "pitch", v["strip_pitch_px"]
    )
for p, v in blur.items():
    print(p, v)
for p, v in res.items():
    print(
        p,
        "noise",
        {
            k: (x["rel_sd"], x["dE_pairs_mean"], x["dE_pairs_max"])
            for k, x in v["noise_4p8"].items()
        },
    )
