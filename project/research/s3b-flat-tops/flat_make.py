# Flat top test print of stage 3B (research print): a grid of square tiles let into a black plate, top faces flush.
# Design, rules and predictions: project/test-prints/s3b-flat-tops/PREREGISTRATION-2026-12-23.md.
#   plate   black (slot 4), one closed mesh: 0.6 mm floor under the colour tiles and black lines between everything
#   white   three full-height strips (slot 5), from the bed to the top face, so the paper under the plate backs them
#   tiles   2.0 mm (10 layers) of one slot on the black floor: per target the wall recipe R and the top recipe S,
#           plus the single filaments C, M and Y; the free cells are black
# Every part is solid by shells and infill, so nothing is hollow and no sparse infill can merge across parts.
# Usage (repo root, needs the LFS template project/calibration/P3C translucent black test v2.3mf):
#   python3 project/research/s3b-flat-tops/flat_make.py OUTDIR [--user-sketch]
# --user-sketch: the three single-filament tiles and one white strip only (design sketch, for its slicing time).
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "s3b-tops"))
import s3b_job_make as J  # writer, paint and slot constants (reads OUTDIR from argv[1])

SKETCH = "--user-sketch" in sys.argv
TILE, WHITE, LINE, FRAME = 10.0, 10.0, 2.0, 3.0
FLOOR, THICK = 0.6, 2.0
TOP = FLOOR + THICK
CX, CY = 150.0, 128.0  # plate centre on the bed, clear of the prime tower at (20, 20)
C, M, Y, K, W = 1, 2, 3, 4, 5


def box(x0, x1, y0, y1, z0, z1):
    return J.LM.box(x0, y0, z0, x1, y1, z1)


def plate_mesh(xs, ys, kind):
    """Closed black plate over the cell grid xs by ys. kind(i, j): 'solid', 'tile' (floor only) or 'hole' (no black)."""
    nx, ny = len(xs) - 1, len(ys) - 1
    zs = [0.0, FLOOR, TOP]

    def full(i, j, k):
        if not (0 <= i < nx and 0 <= j < ny and 0 <= k < 2):
            return False
        t = kind(i, j)
        return t == "solid" or (t == "tile" and k == 0)

    index, V, F = {}, [], []

    def v(i, j, k):
        if (i, j, k) not in index:
            index[(i, j, k)] = len(V)
            V.append((xs[i], ys[j], zs[k]))
        return index[(i, j, k)]

    def quad(a, b, c, d):
        F.extend([(a, b, c), (a, c, d)])

    corners = {(0, 0), (nx - 1, 0), (0, ny - 1), (nx - 1, ny - 1)}
    for i in range(nx):
        for j in range(ny):
            for k in range(2):
                if not full(i, j, k) or (i, j) in corners:
                    continue
                p = lambda a, b, c: v(i + a, j + b, k + c)
                if not full(i, j, k - 1):
                    quad(p(0, 0, 0), p(0, 1, 0), p(1, 1, 0), p(1, 0, 0))
                if not full(i, j, k + 1):
                    quad(p(0, 0, 1), p(1, 0, 1), p(1, 1, 1), p(0, 1, 1))
                if not full(i, j - 1, k):
                    quad(p(0, 0, 0), p(1, 0, 0), p(1, 0, 1), p(0, 0, 1))
                if not full(i, j + 1, k):
                    quad(p(0, 1, 0), p(0, 1, 1), p(1, 1, 1), p(1, 1, 0))
                if not full(i - 1, j, k):
                    quad(p(0, 0, 0), p(0, 0, 1), p(0, 1, 1), p(0, 1, 0))
                if not full(i + 1, j, k):
                    quad(p(1, 0, 0), p(1, 1, 0), p(1, 1, 1), p(1, 0, 1))
    # rounded plate corners: a quarter disc of the frame's width about the corner cell's inner vertex
    seg = 8
    for i, j, a0 in (
        (0, 0, 180),
        (nx - 1, 0, 270),
        (nx - 1, ny - 1, 0),
        (0, ny - 1, 90),
    ):
        ci, cj = (1 if i == 0 else nx - 1), (1 if j == 0 else ny - 1)
        rings = []
        for k in range(3):
            ring = []
            for q in range(seg + 1):
                a = math.radians(a0 + 90.0 * q / seg)
                if q in (0, seg):  # the arc ends on grid vertices
                    dx, dy = round(math.cos(a)), round(math.sin(a))
                    ring.append(v(ci + dx, cj + dy, k))
                else:
                    V.append(
                        (
                            xs[ci] + FRAME * math.cos(a),
                            ys[cj] + FRAME * math.sin(a),
                            zs[k],
                        )
                    )
                    ring.append(len(V) - 1)
            rings.append(ring)
        for q in range(seg):
            F.append((v(ci, cj, 0), rings[0][q + 1], rings[0][q]))
            F.append((v(ci, cj, 2), rings[2][q], rings[2][q + 1]))
            for k in range(2):
                quad(rings[k][q], rings[k][q + 1], rings[k + 1][q + 1], rings[k + 1][q])
    return V, F


def stations(kinds, size):
    """Cell borders along one axis: a frame, then the cells with a black line between them, then a frame."""
    s = [0.0, FRAME]
    for n, k in enumerate(kinds):
        s.append(s[-1] + size[k])
        s.append(s[-1] + (LINE if n < len(kinds) - 1 else FRAME))
    return s


def build(targets):
    mixed = []

    def slot_of(rec):
        comps = tuple(int(s) for s, _ in rec)
        ratios = tuple(round(float(r), 4) for _, r in rec)
        if len(comps) == 1:
            return comps[0]
        for s, c, r in mixed:
            if (c, r) == (comps, ratios):
                return s
        mixed.append((6 + len(mixed), comps, ratios))
        return mixed[-1][0]

    solo = [
        dict(label=n, half="solo", recipe=[[s, 1.0]])
        for n, s in (("C100", C), ("M100", M), ("Y100", Y))
    ]
    if SKETCH:
        cols, rows = "TTWT", 1
        cells = solo
    else:
        cols, rows = "WTTWTTW", 6
        cells = [
            dict(label=t["label"], half=h, recipe=t[h])
            for t in targets
            for h in ("R", "S")
        ] + solo
    xs = stations(cols, {"W": WHITE, "T": TILE})
    ys = stations("T" * rows, {"T": TILE})
    x0, y0 = CX - xs[-1] / 2, CY - ys[-1] / 2
    tcols = [2 * n + 1 for n, c in enumerate(cols) if c == "T"]
    wcols = [2 * n + 1 for n, c in enumerate(cols) if c == "W"]
    where = {}  # grid cell -> tile, row 1 at the back (top of the overhead photo), left to right
    for n, cell in enumerate(cells):
        r, c = divmod(n, len(tcols))
        where[(tcols[c], 2 * (rows - 1 - r) + 1)] = (r + 1, c + 1, cell)
    ny = len(ys) - 1

    def kind(i, j):
        if i in wcols and 0 < j < ny - 1:
            return "hole"
        return "tile" if (i, j) in where else "solid"

    X, Yy = [x0 + v for v in xs], [y0 + v for v in ys]
    parts = [("black base", K, *plate_mesh(X, Yy, kind), "solid", None)]
    white = []
    for n, i in enumerate(wcols):
        a, b = X[i], X[i + 1]
        parts.append(
            (
                f"white strip {n + 1}",
                W,
                *box(a, b, Yy[1], Yy[-2], 0.0, TOP),
                "solid",
                None,
            )
        )
        white.append(dict(id=f"W{n + 1}", x0=a - x0, x1=b - x0, y0=ys[1], y1=ys[-2]))
    tiles = []
    for (i, j), (r, c, cell) in sorted(where.items(), key=lambda q: q[1][:2]):
        slot = slot_of(cell["recipe"])
        parts.append(
            (
                f"r{r}c{c} {cell['label']} {cell['half']}",
                slot,
                *box(X[i], X[i + 1], Yy[j], Yy[j + 1], FLOOR, TOP),
                "solid",
                None,
            )
        )
        # the white strip next to the tile, and the black line between the two
        near = min(wcols, key=lambda w: abs(w - i))
        side = i - 1 if near < i else i + 1
        tiles.append(
            dict(
                id=f"r{r}c{c}",
                row=r,
                col=c,
                label=cell["label"],
                half=cell["half"],
                recipe=cell["recipe"],
                slot=slot,
                x0=xs[i],
                x1=xs[i + 1],
                y0=ys[j],
                y1=ys[j + 1],
                white=f"W{wcols.index(near) + 1}",
                black=dict(x0=xs[side], x1=xs[side + 1], y0=ys[j], y1=ys[j + 1]),
            )
        )
    layout = dict(
        format="p3c-s3b-flat-tops-layout-1",
        size=[xs[-1], ys[-1]],
        bed_origin=[x0, y0],
        floor=FLOOR,
        thickness=THICK,
        top=TOP,
        clicks=[
            [xs[1], ys[-2]],
            [xs[-2], ys[-2]],
            [xs[-2], ys[1]],
            [xs[1], ys[1]],
        ],
        tiles=tiles,
        white=white,
        mixed=mixed,
    )
    return parts, layout, mixed


if __name__ == "__main__":
    targets = json.load(open(os.path.join(HERE, "flat_targets.json")))
    parts, layout, mixed = build(targets)
    J.OUT = "user tops SKETCH.3mf" if SKETCH else "P3C test print flat tops.3mf"
    size = layout["size"]
    J.write(
        parts,
        [],
        [dict(x0=0, y0=0, x1=size[0], y1=size[1])],
        mixed,
        "flat tops test print",
    )
    with open(os.path.join(J.OUTDIR, "layout.json"), "w") as f:
        json.dump(layout, f, indent=1)
