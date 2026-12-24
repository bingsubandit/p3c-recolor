"""Lateral-bleed coupon A, photo analysis by the pre-registered protocol
(project/test-prints/lateral-leakage/predictions.md).  No prediction, threshold or window is changed here.

Input : decoded photos  DEC/APC_000N.f32 + .json   (from bleed_decode.ts; linear sRGB, upright)
Output: OUT.json (per-window readings, masks stats, checks) and overlay PNGs.
Usage : python3 -I bleed_analyze.py DEC_DIR OUT.json OVERLAY_DIR

Geometry: for each (photo, face) a homography from piece mm (u along the strip from the first feature, v across the
face) to image pixels.  Faces: top = flat top (v = y 0..8 mm from the front), front = vertical wall (v = z-1, 0..6 mm).
Control points: the four outer corners of the face rectangle [0, 115.1] x [0, V], initialised from hand-read left and
right face edge columns (FACES below, read off gridded crops) and refined (Levenberg-Marquardt, 8 parameters) so that
the colour boundaries between neighbouring parts (detected along the image rows at three depths across the face, half
crossing of the projection onto the colour difference of the two neighbours; boundaries next to a part < 3 mm are not
used) fall on their known mm positions (x = cumulative feature widths of lateral_coupon_layout.py)."""

import hashlib
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
LL = os.path.join(REPO, "project", "test-prints", "lateral-leakage")
sys.path.insert(0, os.path.join(REPO, "project", "calibration", "generators"))
import lateral_coupon_layout as LAY  # noqa: E402

MIN_EDGE_PX = (
    2.0
)  # a window pixel centre must be at least this far (px) from its own part's boundary
MIN_RUN = 8  # rows

# (photo, face, V mm, (row, Lcol, Rcol) near the top end, (row, Lcol, Rcol) near the bottom end); hand read from gridded crops
FACES = {
    "1top": ("1", "top", 8.0, (300, 790, 896), (1620, 775, 860)),
    "2top": ("2", "top", 8.0, (450, 800, 897), (1600, 790, 887)),
    "4front": ("4", "front", 6.0, (400, 572, 665), (1600, 572, 665)),
    "5front": ("5", "front", 6.0, (300, 527, 596), (1600, 503, 585)),
    "5top": ("5", "top", 8.0, (300, 596, 668), (1600, 585, 648)),
    "6front": ("6", "front", 6.0, (300, 500, 585), (1600, 545, 625)),
    "6top": ("6", "top", 8.0, (300, 585, 632), (1600, 625, 675)),
}
FEATS = LAY.features("A")
LM = FEATS[-1]["x1"]
MATS = [f["mat"] for f in FEATS]


def load(dec, n):
    m = json.load(open(os.path.join(dec, "APC_000%s.json" % n)))
    return np.fromfile(os.path.join(dec, "APC_000%s.f32" % n), dtype="<f4").reshape(
        m["height"], m["width"], 3
    )


def classify(p):
    r, g, b = [float(v) for v in p]
    lum = (r + g + b) / 3
    if lum < 0.04:
        return "K"
    if g / max(r, 1e-6) < 0.4:
        return "M"
    if b / max(r, 1e-6) < 0.25:
        return "Y"
    if r / max(b, 1e-6) < 0.4:
        return "C"
    return "W"


def homog(P):  # P: 8 params = pixel (col,row) of (0,0),(LM,0),(0,V),(LM,V) ; returns fn (u,v)->(col,row), V passed in
    return P


def make_map(P, V):
    c00, c10, c01, c11 = [np.array(P[2 * i : 2 * i + 2], float) for i in range(4)]
    src = np.array([[0, 0], [LM, 0], [0, V], [LM, V]], float)
    dst = np.array([c00, c10, c01, c11])
    A = []
    for (x, y), (X, Y) in zip(src, dst):
        A.append([x, y, 1, 0, 0, 0, -X * x, -X * y, -X])
        A.append([0, 0, 0, x, y, 1, -Y * x, -Y * y, -Y])
    _, _, vt = np.linalg.svd(np.array(A))
    H = vt[-1].reshape(3, 3)
    H = H / H[2, 2]

    def f(u, v):
        u = np.asarray(u, float)
        v = np.asarray(v, float)
        w = H[2, 0] * u + H[2, 1] * v + H[2, 2]
        return (H[0, 0] * u + H[0, 1] * v + H[0, 2]) / w, (
            H[1, 0] * u + H[1, 1] * v + H[1, 2]
        ) / w

    return f


def smooth(a, s):
    k = np.exp(-0.5 * (np.arange(-3 * s, 3 * s + 1) / s) ** 2)
    k /= k.sum()
    return np.stack(
        [
            np.convolve(np.pad(a[:, c], (3 * s, 3 * s), mode="edge"), k, mode="valid")
            for c in range(3)
        ],
        1,
    )


def segment(im, line):
    """runs of materials along the mid-column of a face; returns list of (label, r0, r1) in the order top to bottom"""
    (ra, La, Ra), (rb, Lb, Rb) = line
    rows = np.arange(120, 1990)
    lab = []
    for r in rows:
        t = (r - ra) / (rb - ra)
        c = int((La + t * (Lb - La) + Ra + t * (Rb - Ra)) / 2)
        lab.append(
            classify(np.median(im[r - 2 : r + 3, c - 4 : c + 5].reshape(-1, 3), axis=0))
        )
    runs = []
    for i, l in enumerate(lab):
        if runs and runs[-1][0] == l:
            runs[-1][2] = rows[i]
        else:
            runs.append([l, rows[i], rows[i]])
    runs = [r for r in runs if r[2] - r[1] + 1 >= MIN_RUN]
    m = []
    for r in runs:  # merge neighbours of the same label after dropping short runs
        if m and m[-1][0] == r[0]:
            m[-1][2] = r[2]
        else:
            m.append(list(r))
    return m


def align(runs):
    """match the detected runs (top to bottom; first run may be paper = W) to FEATS; the 1.1 mm pin may be missing.
    returns list of (feature index of the run, run) with the K-block run last"""
    # the first W run includes paper above the strip, the K block run includes base and black band below
    out = []
    j = 0
    for i, f in enumerate(FEATS):
        if j >= len(runs):
            break
        if runs[j][0] == f["mat"]:
            out.append((i, runs[j]))
            j += 1
        elif f["kind"] == "pin" and f["x1"] - f["x0"] < 2:
            continue
        else:
            raise SystemExit(
                "alignment fails at feature %d %s vs run %s" % (i, f["label"], runs[j])
            )
    return out


def boundaries(al):
    """boundary list: (x mm, row0 (between runs), colour A, colour B) for runs both >= 3 mm"""
    out = []
    for (i, ra), (k, rb) in zip(al[:-1], al[1:]):
        if k != i + 1:
            continue  # a missing run between: skip
        fa, fb = FEATS[i], FEATS[k]
        if (fa["x1"] - fa["x0"] < 3) or (fb["x1"] - fb["x0"] < 3):
            continue
        out.append((fb["x0"], k))
    return out


def lm_fit(res, p0, iters=60):
    p = np.array(p0, float)
    lam = 1e-2
    r = res(p)
    cost = r @ r
    for _ in range(iters):
        J = np.zeros((len(r), len(p)))
        for j in range(len(p)):
            d = np.zeros(len(p))
            d[j] = 1e-3 * max(1.0, abs(p[j]))
            J[:, j] = (res(p + d) - r) / d[j]
        A = J.T @ J
        g = J.T @ r
        while True:
            try:
                step = np.linalg.solve(A + lam * np.diag(np.diag(A) + 1e-9), -g)
            except np.linalg.LinAlgError:
                lam *= 10
                continue
            r2 = res(p + step)
            c2 = r2 @ r2
            if c2 < cost:
                p = p + step
                r = r2
                cost = c2
                lam = max(lam / 3, 1e-9)
                break
            lam *= 4
            if lam > 1e8:
                return p, cost
        if np.abs(step).max() < 1e-4:
            break
    return p, cost


def fit_face(im, key):
    n, face, V, a, b = FACES[key][:5]
    sa, sb = (
        FACES[key][5] if len(FACES[key]) > 5 else (a, b)
    )  # optional other line for the colour segmentation (exploratory JPG fronts)
    line = (a, b)
    runs = segment(im, (sa, sb))
    al = align(runs)
    bds = boundaries(al)

    # colours of runs (core 40%) at the mid column
    def mid_col(r):
        t = (r - a[0]) / (b[0] - a[0])
        return (a[1] + t * (b[1] - a[1]) + a[2] + t * (b[2] - a[2])) / 2

    def core(run):
        r0, r1 = run[1], run[2]
        q = (r1 - r0) // 5
        rr = (
            np.arange(r0 + 2 * q, r1 - 2 * q + 1)
            if r1 - r0 > 20
            else np.array([(r0 + r1) // 2])
        )
        return np.median(
            np.array(
                [
                    im[r, int(mid_col(r)) - 3 : int(mid_col(r)) + 4]
                    .reshape(-1, 3)
                    .mean(0)
                    for r in rr
                ]
            ),
            axis=0,
        )

    cols = {i: core(r) for i, r in al}
    runrow = {i: r for i, r in al}
    # initial map: rows along the mid line from first and last boundaries, columns from the edge lines
    x1_, i1 = bds[0]
    x2_, i2 = bds[-1]
    rA = runrow[i1][1]
    rB = runrow[i2][1]
    m = (rB - rA) / (x2_ - x1_)
    f0 = rA - x1_ * m
    fL = rA + (LM - x1_) * m

    def lc(r):
        t = (r - a[0]) / (b[0] - a[0])
        return a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])

    P0 = [*lc(f0)[:1], f0, *lc(fL)[:1], fL, *lc(f0)[1:], f0, *lc(fL)[1:], fL]
    P = np.array(P0, float)
    ts = (0.25, 0.5, 0.75)
    cost = None
    for it in range(4):
        mp = make_map(P, V)
        pts = []  # (x, v, row detected)
        for x, k in bds:
            ra_, rb_ = runrow[k - 1] if (k - 1) in runrow else None, runrow[k]
            if ra_ is None:
                continue
            cA, cB = cols[k - 1], cols[k]
            d = cB - cA
            dd = d @ d
            for t in ts:
                c, r = mp(x, t * V)
                c = int(round(float(c)))
                if it == 0:  # first pass: centre on the boundary row seen on the mid column (segmentation)
                    r0 = int(runrow[k][1])
                    hw = 22
                else:
                    r0 = int(round(float(r)))
                    hw = 14
                win = np.arange(r0 - hw, r0 + hw + 1)
                prof = np.array(
                    [im[w, c - 3 : c + 4].reshape(-1, 3).mean(0) for w in win]
                )
                prof = smooth(prof, 2)
                s = ((prof - cA) @ d) / dd
                # half crossing nearest to the centre
                idx = [
                    q
                    for q in range(len(win) - 1)
                    if (s[q] - 0.5) * (s[q + 1] - 0.5) <= 0 and s[q] != s[q + 1]
                ]
                if not idx:
                    continue
                q = min(idx, key=lambda q: abs(win[q] - r0))
                row = win[q] + (0.5 - s[q]) / (s[q + 1] - s[q])
                pts.append((x, t * V, float(row), float(c)))
        pts_a = np.array(pts)
        Pcur = P.copy()

        def res(p):
            mpp = make_map(p, V)
            c, r = mpp(pts_a[:, 0], pts_a[:, 1])
            out = list((r - pts_a[:, 2]) / 1.0)
            # cross prior: corner columns on the hand-read edge lines
            for u, v, side in ((0, 0, 0), (LM, 0, 0), (0, V, 1), (LM, V, 1)):
                cc, rr = mpp(u, v)
                out.append((float(cc) - lc(float(rr))[side]) / 4.0)
            return np.array(out)

        P, cost = lm_fit(res, Pcur)
        r_ = res(P)[: len(pts_a)]
        keep = np.abs(r_) < 8.0
        if not keep.all():  # drop outlier detections (> 8 px) and refit
            pts_a = pts_a[keep]
            P, cost = lm_fit(res, P)
    mp = make_map(P, V)
    c, r = mp(pts_a[:, 0], pts_a[:, 1])
    rms = float(np.sqrt(np.mean((r - pts_a[:, 2]) ** 2)))
    return dict(
        P=P,
        V=V,
        face=face,
        bd=pts_a,
        rms=rms,
        nbd=len(bds),
        npts=len(pts_a),
        runs=[(FEATS[i]["label"], int(r[1]), int(r[2])) for i, r in al],
    )


def poly(mp, u0, u1, v0, v1):
    cs, rs = mp(np.array([u0, u1, u1, u0]), np.array([v0, v0, v1, v1]))
    return np.stack([cs, rs], 1)


def inside(poly_, X, Y):
    s = None
    ok = np.ones(X.shape, bool)
    for i in range(4):
        a = poly_[i]
        b = poly_[(i + 1) % 4]
        cr = (b[0] - a[0]) * (Y - a[1]) - (b[1] - a[1]) * (X - a[0])
        s = cr if s is None else s
        ok &= (
            cr >= 0
            if np.sign(
                (
                    (poly_[1] - poly_[0])[0] * (poly_[2] - poly_[0])[1]
                    - (poly_[1] - poly_[0])[1] * (poly_[2] - poly_[0])[0]
                )
            )
            > 0
            else cr <= 0
        )
    return ok


def seg_dist(poly_, X, Y):
    d = np.full(X.shape, 1e9)
    for i in range(4):
        a = poly_[i]
        b = poly_[(i + 1) % 4]
        e = b - a
        L2 = e @ e
        t = np.clip(((X - a[0]) * e[0] + (Y - a[1]) * e[1]) / L2, 0, 1)
        d = np.minimum(d, np.hypot(X - (a[0] + t * e[0]), Y - (a[1] + t * e[1])))
    return d


def windows_for(face):
    w = json.load(open(os.path.join(LL, "scripts", "windows.json")))
    h = "top" if face == "top" else "wall"
    return [v for v in w.values() if v["piece"] == "A" and v["h"] == h]


def main():
    dec, outp, ovd = sys.argv[1:4]
    os.makedirs(ovd, exist_ok=True)
    preds = json.load(open(os.path.join(LL, "predictions.json")))["windows"]
    result = {"faces": {}, "checks": {}}
    imgs = {}
    allmasks = {}
    for key in FACES:
        n, face = FACES[key][0], FACES[key][1]
        im = imgs.setdefault(n, load(dec, n))
        fit = fit_face(im, key)
        mp = make_map(fit["P"], fit["V"])
        H_, W_ = im.shape[:2]
        yy, xx = np.mgrid[0:H_, 0:W_]
        wins = {}
        for w in windows_for(face):
            fe = [f for f in FEATS if f["label"] == w["feat"]][0]
            if face == "top":
                v0, v1 = 2.8, 5.2
            else:
                v0, v1 = 1.0, 5.0  # z 2-6 -> v = z-1
            pw = poly(mp, w["x0"] + FEATS[0]["x0"], w["x1"], v0, v1)
            pp = poly(mp, fe["x0"], fe["x1"], 0.0, fit["V"])
            x0 = int(max(0, np.floor(pw[:, 0].min()) - 1))
            x1 = int(np.ceil(pw[:, 0].max()) + 2)
            y0 = int(max(0, np.floor(pw[:, 1].min()) - 1))
            y1 = int(np.ceil(pw[:, 1].max()) + 2)
            sy, sx = np.mgrid[y0:y1, x0:x1]
            m = inside(pw, sx.astype(float), sy.astype(float))
            ys, xs = sy[m], sx[m]
            dmin = (
                float(seg_dist(pp, xs.astype(float), ys.astype(float)).min())
                if len(xs)
                else 0.0
            )
            vals = im[ys, xs]
            wins[w["id"]] = dict(
                npx=int(len(xs)),
                min_edge_px=round(dmin, 2),
                rgb=[float(v) for v in np.median(vals, axis=0)] if len(xs) else None,
                poly=pw.round(2).tolist(),
                part=pp.round(2).tolist(),
                pix=(ys * W_ + xs).tolist(),
            )
        allmasks[key] = wins
        # scale
        c0, r0 = mp(LM / 2, fit["V"] / 2)
        c1, r1 = mp(LM / 2 + 1, fit["V"] / 2)
        c2, r2 = mp(LM / 2, fit["V"] / 2 + 1)
        result["faces"][key] = dict(
            photo=n,
            face=face,
            rms_boundary_px=round(fit["rms"], 2),
            n_boundaries=fit["nbd"],
            n_points=fit["npts"],
            runs=fit["runs"],
            corners_px=[round(float(v), 1) for v in fit["P"]],
            px_per_mm_along=round(float(np.hypot(c1 - c0, r1 - r0)), 2),
            px_per_mm_across=round(float(np.hypot(c2 - c0, r2 - r0)), 2),
            windows={
                k: {kk: vv for kk, vv in v.items() if kk not in ("pix", "poly", "part")}
                for k, v in wins.items()
            },
        )
        for k, v in wins.items():
            result["faces"][key]["windows"][k]["poly"] = v["poly"]
    # checks: pairwise disjoint within a photo (all faces of the photo), edge distance
    for n in sorted({FACES[k][0] for k in FACES}):
        keys = [k for k in FACES if FACES[k][0] == n]
        owner = {}
        pairs = {}
        for k in keys:
            for wid, v in allmasks[k].items():
                for p in v["pix"]:
                    owner.setdefault(p, []).append((k, wid))
        tot = 0
        for p, lst in owner.items():
            if len(lst) > 1:
                for i in range(len(lst)):
                    for j in range(i + 1, len(lst)):
                        pr = (lst[i], lst[j])
                        pairs[pr] = pairs.get(pr, 0) + 1
                        tot += 1
        nwin = sum(len(allmasks[k]) for k in keys)
        result["checks"][n] = dict(
            windows=nwin,
            pairs_checked=nwin * (nwin - 1) // 2,
            overlapping_pairs=len(pairs),
            overlap_pixels=tot,
            overlaps=[[list(a), list(b), c] for (a, b), c in pairs.items()],
        )
    result["min_edge_px_rule"] = MIN_EDGE_PX
    json.dump(result, open(outp, "w"), indent=1, sort_keys=True)
    # overlays
    for n in sorted({FACES[k][0] for k in FACES}):
        im = imgs[n]
        s = np.clip(im * 2.2, 0, 1)
        s = np.where(s <= 0.0031308, 12.92 * s, 1.055 * np.power(s, 1 / 2.4) - 0.055)
        keys = [k for k in FACES if FACES[k][0] == n]
        allx = [p[0] for k in keys for v in allmasks[k].values() for p in v["part"]]
        ally = [p[1] for k in keys for v in allmasks[k].values() for p in v["part"]]
        x0, x1 = int(min(allx)) - 40, int(max(allx)) + 40
        y0, y1 = int(min(ally)) - 40, int(max(ally)) + 40
        S = 2
        img = Image.fromarray((s[y0:y1, x0:x1] * 255 + 0.5).astype(np.uint8)).resize(
            ((x1 - x0) * S, (y1 - y0) * S), Image.LANCZOS
        )
        d = ImageDraw.Draw(img)
        for k in keys:
            col = (255, 40, 40) if FACES[k][1] == "top" else (255, 255, 0)
            for i, (wid, v) in enumerate(
                sorted(allmasks[k].items(), key=lambda kv: kv[1]["poly"][0][1])
            ):
                pp = [((x - x0) * S, (y - y0) * S) for x, y in v["part"]]
                d.polygon(pp, outline=(0, 255, 0))
                pw = [((x - x0) * S, (y - y0) * S) for x, y in v["poly"]]
                d.polygon(pw, outline=col)
                lab = (
                    wid.rsplit("|", 2)[0]
                    .split("|", 1)[1]
                    .replace("W block", "Wb")
                    .replace("K block", "Kb")
                    .replace(" unit ", "")
                    .replace(" pin ", "p")
                    .replace("[", "")
                    .replace("]", "")
                    .replace("|", "")
                )
                lab += {"centre6": "", "inset": "", "centre3": "c3"}[
                    wid.rsplit("|", 2)[1]
                ]
                tx = (
                    max(p[0] for p in pw) + 4
                    if FACES[k][1] == "top"
                    else min(p[0] for p in pw) - 4 - 6 * len(lab)
                )
                d.text((tx, (pw[0][1] + pw[3][1]) / 2 - 5), lab, fill=col)
        img.save(os.path.join(ovd, "bleedA_APC_000%s_windows.png" % n))
    print(hashlib.sha256(open(outp, "rb").read()).hexdigest())


if __name__ == "__main__":
    main()
