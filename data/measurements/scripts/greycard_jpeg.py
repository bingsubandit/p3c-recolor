"""Grey card (Datacolor SCK3-GC1) and calibration card in five iPhone JPEGs: readings, tone curves, ledger rows.

usage: python3 greycard_jpeg.py PHOTO_DIR [RAW_CELLS_JSON] [--ledger]
PHOTO_DIR holds greycard-jpeg/calibration/IMG_2935.jpg, IMG_2936.jpg and shirt-jpeg-calibration/16..18.jpg (private).
RAW_CELLS_JSON: {"d30"|"s1"|"s2": {cell: [r, g, b]}}, RAW readings of the same card, 0 = black strip, 1 = white strip.
Corners and patch outlines were placed by hand; the card's corners were then fitted to the cell edges.
Method and results: project/research/grey-card-2027-01-01.md. DEVELOPMENT data.
"""

import hashlib
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps
from scipy.ndimage import map_coordinates
from scipy.optimize import lsq_linear

ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
ROOT = Path(__file__).resolve().parents[3]
FILES = {
    n: Path(ARGS[0]) / f"greycard-jpeg/calibration/IMG_{n}.jpg"
    for n in ("2935", "2936")
}
FILES |= {
    n: Path(ARGS[0]) / f"shirt-jpeg-calibration/{n}.jpg" for n in ("16", "17", "18")
}
CORNERS = {
    "2935": [[452.1, 109.9], [1656.8, 318.4], [1581.5, 461.8], [490.1, 279.4]],
    "2936": [[370.8, 128.7], [1705.9, 247.9], [1620.0, 424.1], [413.0, 310.7]],
    "16": [[279.7, 678.2], [1604.6, 615.8], [1556.4, 792.5], [314.9, 841.2]],
    "17": [[332.7, 731.1], [1847.1, 816.7], [1764.3, 1016.2], [352.4, 919.3]],
    "18": [[322.0, 694.4], [1773.7, 683.0], [1704.4, 876.4], [352.9, 872.6]],
}


def arr(n):
    """Encoded 0-255 values in the file's own colour space (Display P3 for 2935/2936, sRGB for 16-18)."""
    return np.asarray(
        ImageOps.exif_transpose(Image.open(FILES[n])).convert("RGB"), float
    )


W, H = 119.0, 20.0
# columns: K3 C10 W6 C10 repeated, last K3
cols = []
u = 0
for k in range(4):
    cols += [
        ("K", u, u + 3),
        ("C", u + 3, u + 13),
        ("W", u + 13, u + 19),
        ("C", u + 19, u + 29),
    ]
    u += 29
cols.append(("K", u, u + 3))


def homog(src, dst):
    A = []
    b = []
    for (x, y), (X, Y) in zip(src, dst):
        A += [[x, y, 1, 0, 0, 0, -X * x, -X * y], [0, 0, 0, x, y, 1, -Y * x, -Y * y]]
        b += [X, Y]
    return np.append(
        np.linalg.solve(np.array(A, float), np.array(b, float)), 1
    ).reshape(3, 3)


def proj(M, u, v):
    p = M @ np.array([np.ravel(u), np.ravel(v), np.ones(np.size(u))])
    return p[0] / p[2], p[1] / p[2]


def grid(u0, u1, v0, v1, n, m):
    a = u0 + (np.arange(n) + 0.5) / n * (u1 - u0)
    b = v0 + (np.arange(m) + 0.5) / m * (v1 - v0)
    return [g.ravel() for g in np.meshgrid(a, b)]


def samp(A, x, y, o=1):
    return np.array(
        [map_coordinates(A[..., c], [y, x], order=o, mode="nearest") for c in range(3)]
    )


PQ = {
    "2935": {
        "1E": [(517, 528), (646, 541), (630, 634), (486, 624)],
        "2E": [(681, 545), (808, 558), (795, 650), (658, 638)],
        "3E": [(841, 563), (965, 575), (953, 667), (826, 655)],
        "4E": [(1000, 578), (1119, 590), (1115, 683), (991, 672)],
        "5E": [(1153, 596), (1271, 607), (1274, 700), (1152, 689)],
        "6E": [(1308, 611), (1424, 622), (1434, 717), (1307, 706)],
        "4D": [(467, 677), (1440, 770), (1489, 1176), (318, 1092)],
    },
    "2936": {
        "1E": [(470, 556), (608, 563), (588, 655), (439, 650)],
        "2E": [(643, 565), (783, 571), (773, 664), (627, 658)],
        "3E": [(820, 572), (960, 579), (960, 672), (812, 666)],
        "4E": [(998, 580), (1136, 587), (1142, 681), (997, 675)],
        "5E": [(1172, 588), (1308, 595), (1331, 691), (1178, 684)],
        "6E": [(1353, 596), (1488, 601), (1518, 698), (1362, 692)],
        "4D": [(419, 706), (1546, 758), (1707, 1225), (273, 1162)],
    },
}
LAB = {
    "1E": (93.1, 0.3, 1.9),
    "2E": (80, 0.3, 0.3),
    "3E": (66.8, 0.1, 0),
    "4E": (51.5, 0.8, -0.4),
    "5E": (36.9, 1.1, 0),
    "6E": (14.4, 0.5, 1.2),
    "4D": (59.8, 0.6, -0.6),
}


def eotf(x):
    x = np.asarray(x, float) / 255
    return np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)


def enc(y):
    y = np.clip(np.asarray(y, float), 0, None)
    return 255 * np.where(y <= 0.0031308, 12.92 * y, 1.055 * y ** (1 / 2.4) - 0.055)


P3 = np.array(
    [
        [0.4865709, 0.2656677, 0.1982173],
        [0.2289746, 0.6917385, 0.0792869],
        [0, 0.0451134, 1.0439444],
    ]
)
SR = np.array(
    [
        [0.4123908, 0.3575843, 0.1804808],
        [0.212639, 0.7151687, 0.0721923],
        [0.0193308, 0.1191948, 0.9505322],
    ]
)
P2S = np.linalg.inv(SR) @ P3


def lab2xyzrel(L, a, b):
    fy = (L + 16) / 116
    f = np.array([fy + a / 500, fy, fy - b / 200])
    d = 6 / 29
    return np.where(f > d, f**3, 3 * d * d * (f - 4 / 29))


WN = SR.sum(1)


def refl(k, prim):
    return np.linalg.inv(prim) @ (lab2xyzrel(*LAB[k]) * WN)


def readcard(n, A):
    c = CORNERS[n]
    M = homog([(0, 0), (W, 0), (W, H), (0, H)], c)
    S = []
    Ce = []
    j = 0
    for t, a, b in cols:
        for r in (0, 1):
            m = (a + b) / 2
            uw, vw = dict(K=(0.6, 1.5), W=(1, 1.5), C=(1.5, 1.5))[t]
            v = 5 + 10 * r
            q = samp(A, *proj(M, *grid(m - uw, m + uw, v - vw, v + vw, 20, 20)))
            e = dict(
                t=t,
                r=r,
                u=m,
                med=np.median(q, 1).tolist(),
                sd=q.std(1).tolist(),
                xy=[float(z[0]) for z in proj(M, m, v)],
            )
            (Ce if t == "C" else S).append(e)
    return S, Ce


ORD = ["1E", "2E", "3E", "4E", "5E", "6E", "4D"]


# coordinates on the grey card: homography from 4D's rectangle; unit = 4D width(1) x height(1)
def carddata(n):
    A = arr(n)
    M4 = homog([(0, 0), (1, 0), (1, 1), (0, 1)], PQ[n]["4D"])
    Mi = np.linalg.inv(M4)
    P = {}
    for k, q in PQ[n].items():
        M = homog([(0, 0), (1, 0), (1, 1), (0, 1)], q)
        if k != "4D":
            g = samp(A, *proj(M, *grid(0.25, 0.75, 0.25, 0.75, 25, 25)))
            x, y = proj(M, 0.5, 0.5)
            u, v = proj(Mi, x, y)
            P[k] = (float(u[0]), float(v[0]), np.median(g, 1), g.std(1))
    F = []
    for v in np.linspace(0.1, 0.9, 5):
        for u in np.linspace(0.07, 0.93, 9):
            g = samp(
                A, *proj(M4, *grid(u - 0.03, u + 0.03, v - 0.05, v + 0.05, 20, 20))
            )
            F.append((u, v, np.median(g, 1)))
    return P, F


MXYZ = np.array(
    [
        [0.4124564, 0.3575761, 0.1804375],
        [0.2126729, 0.7151522, 0.0721750],
        [0.0193339, 0.1191920, 0.9503041],
    ]
)


def tolab(l):
    x = MXYZ @ np.maximum(np.array(l), 0) / np.array([0.95047, 1, 1.08883])
    f = np.where(x > 216 / 24389, np.cbrt(x), (24389 / 27 * x + 16) / 116)
    return np.array([116 * f[1] - 16, 500 * (f[0] - f[1]), 200 * (f[1] - f[2])])


def de00(a, b):
    L1, a1, b1 = a
    L2, a2, b2 = b
    C = (np.hypot(a1, b1) + np.hypot(a2, b2)) / 2
    G = 0.5 * (1 - np.sqrt(C**7 / (C**7 + 25**7)))
    A1, A2 = a1 * (1 + G), a2 * (1 + G)
    C1, C2 = np.hypot(A1, b1), np.hypot(A2, b2)
    h = lambda b, a: np.degrees(np.arctan2(b, a)) % 360
    h1, h2 = h(b1, A1), h(b2, A2)
    dL = L2 - L1
    dC = C2 - C1
    dh = (h2 - h1 + 180) % 360 - 180
    dH = 2 * np.sqrt(C1 * C2) * np.sin(np.radians(dh / 2))
    L = (L1 + L2) / 2
    Cb = (C1 + C2) / 2
    hb = h1 + dh / 2
    T = (
        1
        - 0.17 * np.cos(np.radians(hb - 30))
        + 0.24 * np.cos(np.radians(2 * hb))
        + 0.32 * np.cos(np.radians(3 * hb + 6))
        - 0.2 * np.cos(np.radians(4 * hb - 63))
    )
    hb %= 360
    SL = 1 + 0.015 * (L - 50) ** 2 / np.sqrt(20 + (L - 50) ** 2)
    SC = 1 + 0.045 * Cb
    SH = 1 + 0.015 * Cb * T
    RT = (
        -2
        * np.sqrt(Cb**7 / (Cb**7 + 25**7))
        * np.sin(np.radians(60 * np.exp(-(((hb - 275) / 25) ** 2))))
    )
    return np.sqrt(
        (dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * dC / SC * dH / SH
    )


WB = 1.01
NM = [
    "Br",
    "Sk",
    "K15W85",
    "B35S50K",
    "B15S15W",
    "S85K15",
    "B85K15",
    "K45W55",
    "Cy",
    "C35B35S30",
    "C85K15",
    "C15B70S15",
    "C50B35S15",
    "C15B20S65",
    "C25B35W40",
    "C60B25S15",
]
L = lambda r: np.maximum(np.asarray(r) * 0.83 + 0.02, 1e-5)
YW = np.array([0.2126, 0.7152, 0.0722])


def dE(a, b):
    return float(de00(tolab(L(a)), tolab(L(b))))


def isP3(n):
    return n in ("2935", "2936")


CARD = {n: readcard(n, arr(n)) for n in ("2935", "2936", "16", "17", "18")}


def relread(n, tf, km="interp", wm="interpX"):
    S, Ce = CARD[n]
    T = (lambda v: P2S @ v) if isP3(n) else (lambda v: v)
    val = lambda e: T(np.array([tf(e["med"][c], c) for c in range(3)]))
    o = {}
    for r in (0, 1):
        w = sorted(
            [(s["u"], val(s)) for s in S if s["t"] == "W" and s["r"] == r],
            key=lambda z: z[0],
        )
        k = sorted(
            [(s["u"], val(s)) for s in S if s["t"] == "K" and s["r"] == r],
            key=lambda z: z[0],
        )
        x = np.array([a for a, _ in w])
        y = np.array([b for _, b in w])
        xk = np.array([a for a, _ in k])
        yk = np.maximum(np.array([b for _, b in k]), 1e-5)
        for i, e in enumerate([e for e in Ce if e["r"] == r]):
            u = e["u"]
            j = min(max(np.searchsorted(x, u), 1), 3)
            t = (u - x[j - 1]) / (x[j] - x[j - 1])
            Wh = ((1 - t) * y[j - 1] + t * y[j]) * WB
            K = (
                np.exp([np.interp(u, xk, np.log(yk[:, c])) for c in range(3)])
                if km == "interp"
                else yk.min(0)
            )
            o[i + 8 * r] = (val(e) - K) / (Wh - K)
    return o


def summ(a, ref):
    I = [i for i in a if i in ref]
    t = np.array([dE(a[i], ref[i]) for i in I])
    lr = lambda v: max(1e-3, float(YW @ v))
    br = np.array(
        [
            dE(L(ref[i]) * 1, ref[i]) * 0
            + float(tolab(L(a[i]))[0] - tolab(L(ref[i]))[0])
            for i in I
        ]
    )
    ab = np.array([np.hypot(*(tolab(L(a[i]))[1:] - tolab(L(ref[i]))[1:])) for i in I])
    return t, br, ab, I


ND = np.log(eotf(np.array([2, 12, 25, 45, 70, 100, 135, 170, 200, 225, 250.0])))
K = len(ND) - 1
T0 = float(np.log(eotf(135)))


def te(J):
    return np.log(np.maximum(eotf(np.asarray(J, float)), eotf(1.0)))


def basis(J):
    t = np.atleast_1d(te(J))
    B = np.zeros((len(t), K))
    for k in range(K):
        a, b = ND[k], ND[k + 1]
        a0 = -99 if k == 0 else a
        b1 = 99 if k == K - 1 else b
        B[:, k] = np.clip(t, a0, b1) - np.clip(T0, a0, b1)
    return B  # g(J)=B@slopes, g(135)=0


def solve(rows, lam=3.0):
    """rows: (light basis vec, J, log rho, weight)"""
    nl = len(rows[0][0])
    X = np.array([np.r_[-np.array(r[0]), basis(r[1])[0]] * r[3] for r in rows])
    y = np.array([r[2] * r[3] for r in rows])
    D = np.zeros((K - 1, nl + K))
    [
        D.__setitem__((k, nl + k), -lam) or D.__setitem__((k, nl + k + 1), lam)
        for k in range(K - 1)
    ]
    R = np.zeros((K, nl + K))
    R[np.arange(K), nl + np.arange(K)] = 0.02
    A = np.vstack([X / 0.03, D / 0.05 * 0.2, R])
    b = np.r_[y / 0.03, np.zeros(K - 1), 0.02 * np.ones(K)]
    s = lsq_linear(A, b, ([-np.inf] * nl + [0.2] * K, [np.inf] * nl + [2.5] * K)).x
    return s[:nl], s[nl:], (X @ s - y) / np.array([r[3] for r in rows])


gm = lambda J, sl: basis(J) @ sl


def cardfit(n, c=1, D=None, rf=None, lam=3.0, veil=0.0):
    P, F = D
    rows = []
    for k in ORD[:6]:
        u, v, J, _ = P[k]
        wt = 1.0 if J[c] > 20 else 0.1
        rows.append(
            (
                [1, u - 0.5, v - 0.5],
                J[c],
                np.log((rf or {}).get(k, refl(k, P3)[c]) + veil),
                wt,
            )
        )
    for u, v, J in F:
        rows.append(
            (
                [1, u - 0.5, v - 0.5],
                J[c],
                np.log((rf or {}).get("4D", refl("4D", P3)[c]) + veil),
                0.35,
            )
        )
    return solve(rows, lam)


def printfit(n, ref, chan=1, veil=0.01, lam=3.0, lo=0.03, extra=None):
    S, Ce = CARD[n]
    rows = []
    inv = np.linalg.inv(P2S) if isP3(n) else np.eye(3)
    for s in S:
        if s["t"] == "W":
            rows.append(
                (
                    [1, (s["u"] - 60) / 119, s["r"] - 0.5],
                    s["med"][chan],
                    np.log(1 + veil),
                    1,
                )
            )
    for i, e in enumerate(sorted(Ce, key=lambda e: (e["r"], e["u"]))):
        if i in ref:
            v = float((inv @ ref[i])[chan])
            if v > lo:
                rows.append(
                    (
                        [1, (e["u"] - 60) / 119, e["r"] - 0.5],
                        e["med"][chan],
                        np.log(v + veil),
                        1,
                    )
                )
    return solve(rows, lam)


mk = lambda sl: (
    lambda J, c: float(np.exp(gm(J, sl if not isinstance(sl, tuple) else sl[c])[0]))
)
Dd = {n: carddata(n) for n in PQ}


def raw_report(ref_all):
    srgb = lambda J, c: float(eotf(J))
    own = {n: mk(cardfit(n, 1, Dd[n])[1]) for n in PQ}

    def row(a, ref):
        t, br, ab, _ = summ(a, ref)
        return f"median {np.median(t):.1f} mean {t.mean():.1f} p90 {np.percentile(t,90):.1f} dL {br.mean():+.1f} dab {np.median(ab):.1f}"

    for rn, ref in ref_all.items():
        for n in FILES:
            o = {
                i: relread(
                    n, mk(printfit(n, {k: v for k, v in ref.items() if k != i})[1])
                )[i]
                for i in ref
            }
            print(rn, n, "plain sRGB:", row(relread(n, srgb), ref))
            print(
                "      best case, curve from the other cells' RAW values:", row(o, ref)
            )
            for m in PQ:
                print("      grey card curve of", m, ":", row(relread(n, own[m]), ref))
            l, sl, r = printfit(n, ref)
            print(
                "      exposure ratio J 120 to 215 on the print %.2f"
                % np.exp(gm(215, sl) - gm(120, sl))[0]
            )


def curves():
    for n in PQ:
        l, sl, r = cardfit(n, 1, Dd[n])
        print(
            n,
            "contrast against sRGB per node interval",
            np.round(1 / sl, 2),
            "light [level, x, y]",
            np.round(l, 2),
            "residual % 1E-6E",
            np.round(100 * r[:6], 1),
            "J 120 to 215: %.2f (sRGB %.2f)"
            % (np.exp(gm(215, sl) - gm(120, sl))[0], eotf(215) / eotf(120)),
        )


def ledger():
    path = ROOT / "data/measurements/measurements.json"
    src = ["data/measurements/scripts/greycard_jpeg.py"]
    rows = []
    labels = [
        c["label"]
        for r in json.loads(
            (ROOT / "project/test-prints/s3a/plan_calibration.json").read_text()
        )["rows"]
        for c in r
    ]
    f4 = lambda v: [round(float(x), 4) for x in v]
    f1 = lambda v: [round(float(x), 1) for x in v]

    def add(n, pr, swatch, recipe, measured, norm):
        date = "2026-12-30" if n in PQ else "received 2027-01-01, no time in the file"
        rows.append(
            {
                "print": pr,
                "date": date,
                "photo": FILES[n].name,
                "photoSha256": hashlib.sha256(FILES[n].read_bytes()).hexdigest(),
                "role": "development, phone JPEG",
                "swatch": swatch,
                "recipe": recipe,
                "normalisation": norm,
                "measured": measured,
                "predicted": None,
                "dE": None,
                "source": src,
            }
        )

    none = "none: encoded value in the file's colour space"
    for n in FILES:
        sp = "Display P3" if isP3(n) else "sRGB"
        if n in PQ:
            P, F = Dd[n]
            for k in ORD[:6]:
                add(
                    n,
                    "Datacolor SCK3-GC1 grey card",
                    "patch " + k,
                    None,
                    {"space": sp, "encoded": f1(P[k][2]), "publishedLab": list(LAB[k])},
                    none,
                )
            for u, v, g in F:
                add(
                    n,
                    "Datacolor SCK3-GC1 grey card",
                    f"50 % field (4D) at {u:.2f} across, {v:.2f} down",
                    None,
                    {"space": sp, "encoded": f1(g), "publishedLab": list(LAB["4D"])},
                    none,
                )
        S, Ce = CARD[n]
        rel = relread(n, lambda J, c: float(eotf(J)))
        for s in S:
            add(
                n,
                "P3C 3A calibration card",
                f"{'black' if s['t']=='K' else 'white'} strip at {s['u']:g} mm, row {s['r']+1}",
                None,
                {"space": sp, "encoded": f1(s["med"])},
                none,
            )
        for i, e in enumerate(sorted(Ce, key=lambda e: (e["r"], e["u"]))):
            add(
                n,
                "P3C 3A calibration card",
                f"cell{i+1}",
                labels[i],
                {"space": sp, "encoded": f1(e["med"]), "rel": f4(rel[i])},
                "rel: plain sRGB decoding, linear sRGB, 0 = black strips (log-interpolated), 1 = white strips (neighbours interpolated) x 1.01",
            )
    old = json.loads(path.read_text())
    keep = [r for r in old if r.get("source") != src]
    txt = path.read_text().rstrip()
    if len(keep) != len(old):
        sys.exit("rows of this script are already in the ledger")
    path.write_text(
        txt[:-1].rstrip()
        + ",\n"
        + json.dumps(rows, indent=2, ensure_ascii=False)[2:]
        + "\n"
    )
    print(len(rows), "rows added")


if __name__ == "__main__":
    curves()
    if len(ARGS) > 1:
        raw_report(
            {
                s: {int(i): np.array(v) for i, v in d.items()}
                for s, d in json.loads(Path(ARGS[1]).read_text()).items()
            }
        )
    if "--ledger" in sys.argv:
        ledger()
