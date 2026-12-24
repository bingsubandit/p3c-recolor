# P3C test print T2: wall over a backing (hollow / W core / K core), mixed 50:50 walls, a deep hollow nub, top-view
# K-in-W tiles at 0.20 and 0.12 mm layers, K pins with a light trap, and a slot check of the six heads.
# Two pieces on one plate. Design: project/test-prints/T2/legend.md. No predictions yet (after T1 is scored).
# Run from the repo root (needs the LFS file project/test-prints/black-V/print/P3C black print V (app export).3mf, the
# 6-head template):
#   python3 project/test-prints/T2/t2_make.py [outdir]
import json
import math
import os
import re
import sys
import zipfile

import numpy as np

sys.path.insert(
    0,
    os.path.join(
        os.path.dirname(os.path.abspath(__file__)),
        "..",
        "..",
        "calibration",
        "generators",
    ),
)
import lateral_coupon_make as LM  # prism, box, weld, NS

OUTDIR = sys.argv[1] if len(sys.argv) > 1 else "project/test-prints/T2"
TPL = "project/test-prints/black-V/print/P3C black print V (app export).3mf"
OUT = "P3C test print T2 (wall over a backing).3mf"

# ---------------------------------------------------------------- slots
C, M, Y, K, W, PINK = 1, 2, 3, 4, 5, 6
YW50, CY50, CW50, K02, K05, K10 = 7, 8, 9, 10, 11, 12
PHYS_HEX = {
    C: "#0086D6",
    M: "#EC008C",
    Y: "#F4EE2A",
    K: "#000000",
    W: "#FFFFFF",
    PINK: "#F9B2DC",
}
MIXED = {  # slot -> (components, ratios in percent)
    YW50: ((Y, W), (50, 50)),
    CY50: ((C, Y), (50, 50)),
    CW50: ((C, W), (50, 50)),
    K02: ((K, W), (2, 98)),
    K05: ((K, W), (5, 95)),
    K10: ((K, W), (10, 90)),
}
N_PHYS, N_TOTAL = 6, 12

# ---------------------------------------------------------------- geometry (mm)
BASE_Z = 1.0
TOP_Z = 7.0  # every face: z 1 to 7
UW, UD = 12.0, 8.0  # unit footprint
WALL = 3 * 0.42  # three loops
FLOOR, CAP = 0.6, 1.0  # bottom shell (3 layers) and cap (5 layers) of a unit
NUB_D = 20.0
TILE_T = 1.0
CORNER_R = 4.0
MARGIN_X, MARGIN_Y = 5.0, 6.0
VOX = 0.2  # voxel of the light-trap pin = layer height
TRAP_D, TRAP_R = 2.5, 1.25
TRAP_DEPTH = 7.0  # from the pin top (z 7) to the cone tip at the bed plane (z 0)
TRAP_CONE = 1.2  # cone height
TRAP_X_TOP, TRAP_X_FRONT, TRAP_Z_FRONT = (
    3.0,
    9.0,
    4.0,
)  # hole centres in the pin (x from its left edge)
TOWER_XY = (20.0, 20.0)
SW_W, SW_D, SW_H = 15.0, 8.0, 1.0  # slot-check swatch
DIGIT_H = 0.6  # raised digit above the swatch
CELL = 1.0  # digit font cell (3 x 5 cells)

FONT = {
    1: ["010", "110", "010", "010", "111"],
    2: ["111", "001", "111", "100", "111"],
    3: ["111", "001", "111", "001", "111"],
    4: ["101", "101", "111", "001", "001"],
    5: ["111", "100", "111", "001", "111"],
    6: ["111", "100", "111", "101", "111"],
}


# ---------------------------------------------------------------- meshes
def voxel_mesh(filled, x0, y0, z0, s):
    """Boundary quads of a boolean voxel array filled[i, j, k] (x, y, z), cell size s, origin (x0, y0, z0)."""
    nx, ny, nz = filled.shape
    pad = np.pad(filled, 1)
    V, F, idx = [], [], {}

    def vid(i, j, k):
        key = (i, j, k)
        if key not in idx:
            idx[key] = len(V)
            V.append((x0 + i * s, y0 + j * s, z0 + k * s))
        return idx[key]

    for a in range(3):
        u, v = (a + 1) % 3, (a + 2) % 3
        for sign in (1, -1):
            nb = np.roll(pad, -sign, axis=a)  # neighbour in direction sign
            face = pad & ~nb
            face = face[1:-1, 1:-1, 1:-1]
            for c in np.argwhere(face):
                base = [int(c[0]), int(c[1]), int(c[2])]
                base[a] += 1 if sign == 1 else 0
                quad = []
                for du, dv in ((0, 0), (1, 0), (1, 1), (0, 1)):
                    p = list(base)
                    p[u] += du
                    p[v] += dv
                    quad.append(vid(*p))
                if sign == -1:
                    quad = quad[::-1]
                F.append((quad[0], quad[1], quad[2]))
                F.append((quad[0], quad[2], quad[3]))
    return V, F


def trap_pin(x0, y0):
    """K pin z 0 to 7 (the base under it is cut out around it), unit outline, two 2.5 mm light traps: one from the
    top face (cylinder 5.8 mm, cone 1.2 mm to the bed plane) and one from the front face (same, along y)."""
    nx, ny, nz = round(UW / VOX), round(UD / VOX), round(TOP_Z / VOX)
    cx = (np.arange(nx) + 0.5) * VOX
    cy = (np.arange(ny) + 0.5) * VOX
    cz = (np.arange(nz) + 0.5) * VOX
    X, Yg, Z = np.meshgrid(cx, cy, cz, indexing="ij")
    cyl = TRAP_DEPTH - TRAP_CONE
    # top trap: axis along z at (TRAP_X_TOP, UD/2); radius grows from 0 at the tip (z 0) to 1.25 at z 1.2
    r_top = np.where(Z >= TRAP_CONE, TRAP_R, TRAP_R * Z / TRAP_CONE)
    top = (X - TRAP_X_TOP) ** 2 + (Yg - UD / 2) ** 2 < r_top**2
    # front trap: axis along y at (TRAP_X_FRONT, TRAP_Z_FRONT), open at y 0, cone tip at y 7
    r_fr = np.where(Yg <= cyl, TRAP_R, TRAP_R * (TRAP_DEPTH - Yg) / TRAP_CONE)
    front = (Yg < TRAP_DEPTH) & (
        (X - TRAP_X_FRONT) ** 2 + (Z - TRAP_Z_FRONT) ** 2 < r_fr**2
    )
    return voxel_mesh(~(top | front), x0, y0, 0.0, VOX)


def box_with_cavity(x0, y0, z0, x1, y1, z1, c):
    """Closed mesh of a box with a closed box void c = (cx0, cy0, cz0, cx1, cy1, cz1): outer faces out, inner faces in."""
    Vo, Fo = LM.box(x0, y0, z0, x1, y1, z1)
    Vi, Fi = LM.box(*c)
    n = len(Vo)
    return Vo + Vi, Fo + [(a + n, c_ + n, b + n) for a, b, c_ in Fi]


def rounded_poly(x0, y0, x1, y1, r, left=True, right=True, seg=8):
    """Rounded rectangle outline (counter-clockwise); the corners of a side without rounding are square."""
    pts = []
    for cx, cy, a0, on, ex, ey in (
        (x1 - r, y0 + r, -90, right, x1, y0),
        (x1 - r, y1 - r, 0, right, x1, y1),
        (x0 + r, y1 - r, 90, left, x0, y1),
        (x0 + r, y0 + r, 180, left, x0, y0),
    ):
        if on:
            for s in range(seg + 1):
                a = math.radians(a0 + 90.0 * s / seg)
                pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
        else:
            pts.append((ex, ey))
    return pts


def digit_mesh(d, x0, y0, z0, z1):
    """Raised digit d (3 x 5 cells of CELL mm, row 0 at the back) at x0, y0 (lower left, front), as one surface mesh."""
    rows = FONT[d][::-1]  # row 0 = front
    f = np.zeros((3, 5, 1), bool)
    for j, row in enumerate(rows):
        for i, ch in enumerate(row):
            f[i, j, 0] = ch == "1"
    V, F = voxel_mesh(f, x0, y0, z0, CELL)
    V = [(x, y, z0 + (z - z0) * (z1 - z0) / CELL) for x, y, z in V]
    return V, F


# ---------------------------------------------------------------- plan
def unit_rec(piece, label, x0, y0, x1, y1, slot, **kw):
    rec = dict(
        piece=piece, label=label, x0=x0, y0=y0, x1=x1, y1=y1, slot=slot, z1=TOP_Z
    )
    rec.update(kw)
    return rec


def build():
    """PARTS [(name, slot, V, F, kind)], layout, pieces; kind 'solid' (100 %, 20 shells) or 'hollow' (3 walls, 0 %)."""
    PARTS, layout, pieces = [], [], {}

    def add(name, slot, mesh, kind="solid"):
        PARTS.append((name, slot, mesh[0], mesh[1], kind))

    def base(piece, bx0, by0, bx1, by1, pin):
        px0, px1, py0, py1 = pin
        add(
            f"{piece} base K left",
            K,
            (
                *LM.prism(
                    rounded_poly(bx0, by0, px0, by1, CORNER_R, True, False),
                    0,
                    BASE_Z,
                    lambda u, v, w: (u, v, w),
                ),
            ),
        )
        add(
            f"{piece} base K right",
            K,
            (
                *LM.prism(
                    rounded_poly(px1, by0, bx1, by1, CORNER_R, False, True),
                    0,
                    BASE_Z,
                    lambda u, v, w: (u, v, w),
                ),
            ),
        )
        add(f"{piece} base K front of pin", K, LM.box(px0, by0, 0, px1, py0, BASE_Z))
        add(f"{piece} base K behind pin", K, LM.box(px0, py1, 0, px1, by1, BASE_Z))

    def wall_trio(piece, tag, x, y0, slot, label):
        """Y (or C) wall of 3 loops: one mesh with a void (walls 3 loops, floor 0.6, cap 1.0) shared by the three
        variants; the void is air (hollow), a W core or a K core."""
        z0 = BASE_Z
        void = (
            x + WALL,
            y0 + WALL,
            z0 + FLOOR,
            x + UW - WALL,
            y0 + UD - WALL,
            TOP_Z - CAP,
        )
        add(
            f"{piece} {tag} {label} shell",
            slot,
            box_with_cavity(x, y0, z0, x + UW, y0 + UD, TOP_Z, void),
        )
        return void

    for piece in ("A", "B"):
        pass

    # ---- piece A
    gap = 2.0
    A_units = [
        "W pin",
        "Y hollow",
        "Y over W",
        "Y over K",
        "YW50",
        "CY50",
        "Y nub 20",
        "K pin",
    ]
    widths = [UW] * 8
    ax0 = 128.0 - 60.0
    ay0 = 100.0
    aw = 2 * MARGIN_X + sum(widths) + gap * 7
    ad = 2 * MARGIN_Y + NUB_D
    abase = (ax0, ay0, ax0 + aw, ay0 + ad)
    ux = ax0 + MARGIN_X
    uy = ay0 + MARGIN_Y
    xs = [ux + i * (UW + gap) for i in range(8)]
    kpin = (xs[7], xs[7] + UW, uy, uy + UD)
    base("A", *abase, kpin)
    pieces["A"] = abase
    for i, lab in enumerate(A_units):
        x = xs[i]
        rec = dict(x0=x, y0=uy, x1=x + UW, y1=uy + UD)
        if lab == "W pin":
            add("A W pin", W, LM.box(x, uy, BASE_Z, x + UW, uy + UD, TOP_Z))
            rec.update(slot=W, role="W pin")
        elif lab == "K pin":
            add("A K pin (light trap)", K, trap_pin(x, uy))
            rec.update(
                slot=K,
                role="K pin",
                traps=dict(
                    top=[x + TRAP_X_TOP, uy + UD / 2],
                    front=[x + TRAP_X_FRONT, TRAP_Z_FRONT],
                ),
            )
        elif lab.startswith("Y ") and "nub" not in lab:
            tag = lab
            void = wall_trio("A", tag, x, uy, Y, "Y")
            core = lab.split()[-1]
            if core in ("W", "K"):
                add(f"A {tag} {core} core", W if core == "W" else K, LM.box(*void))
            rec.update(
                slot=Y,
                role="Y trio",
                core={"hollow": "air", "W": "W", "K": "K"}.get(core, "air"),
                wall_loops=3,
            )
            rec["z1"] = TOP_Z
        elif lab == "Y nub 20":
            add(
                "A Y hollow nub 20",
                Y,
                LM.box(x, uy, BASE_Z, x + UW, uy + NUB_D, TOP_Z),
                "hollow",
            )
            rec.update(
                slot=Y,
                role="Y hollow nub",
                depth=NUB_D,
                y1=uy + NUB_D,
                core="air",
                wall_loops=3,
            )
        else:
            s = YW50 if lab == "YW50" else CY50
            add(
                f"A {lab} hollow",
                s,
                LM.box(x, uy, BASE_Z, x + UW, uy + UD, TOP_Z),
                "hollow",
            )
            rec.update(slot=s, role="mixed 50:50 hollow", core="air", wall_loops=3)
        rec.update(piece="A", label=lab)
        layout.append(rec)

    # ---- piece B
    bw = 2 * MARGIN_X + 100.0
    bd = 2 * MARGIN_Y + 3 * UD + 2 * 4.5
    bx0 = 128.0 - bw / 2
    by0 = ay0 + ad + 12.0
    bbase = (bx0, by0, bx0 + bw, by0 + bd)
    gapB = (100.0 - 6 * UW) / 5
    xs = [bx0 + MARGIN_X + i * (UW + gapB) for i in range(6)]
    row_y = [by0 + MARGIN_Y + r * (UD + 4.5) for r in range(3)]
    kpinB = (xs[5], xs[5] + UW, row_y[0], row_y[0] + UD)
    base("B", *bbase, kpinB)
    pieces["B"] = bbase
    B_units = ["W pin", "C hollow", "C over W", "C over K", "CW50", "K pin"]
    for i, lab in enumerate(B_units):
        x, y0 = xs[i], row_y[0]
        rec = dict(x0=x, y0=y0, x1=x + UW, y1=y0 + UD)
        if lab == "W pin":
            add("B W pin", W, LM.box(x, y0, BASE_Z, x + UW, y0 + UD, TOP_Z))
            rec.update(slot=W, role="W pin")
        elif lab == "K pin":
            add("B K pin (light trap)", K, trap_pin(x, y0))
            rec.update(
                slot=K,
                role="K pin",
                traps=dict(
                    top=[x + TRAP_X_TOP, y0 + UD / 2],
                    front=[x + TRAP_X_FRONT, TRAP_Z_FRONT],
                ),
            )
        elif lab == "CW50":
            add(
                "B CW50 hollow",
                CW50,
                LM.box(x, y0, BASE_Z, x + UW, y0 + UD, TOP_Z),
                "hollow",
            )
            rec.update(slot=CW50, role="mixed 50:50 hollow", core="air", wall_loops=3)
        else:
            void = wall_trio("B", lab, x, y0, C, "C")
            core = lab.split()[-1]
            if core in ("W", "K"):
                add(f"B {lab} {core} core", W if core == "W" else K, LM.box(*void))
            rec.update(
                slot=C,
                role="C trio",
                core={"W": "W", "K": "K"}.get(core, "air"),
                wall_loops=3,
            )
        rec.update(piece="B", label=lab)
        layout.append(rec)
    # tiles: K-in-W mixes over W blocks, top view. 0.20 mm: block z 1-6, tile z 6-7. 0.12 mm: block z 1-7, tile z 7-8.
    tiles = [(K02, "KW 2%"), (K05, "KW 5%"), (K10, "KW 10%")]
    for ti, (slot, nm) in enumerate(tiles * 2):
        fine = ti >= 3
        x, y0 = xs[ti], row_y[1]
        zb = TOP_Z if fine else TOP_Z - TILE_T
        add(
            f"B tile {nm} {'0.12' if fine else '0.20'} block W",
            W,
            LM.box(x, y0, BASE_Z, x + UW, y0 + UD, zb),
        )
        add(
            f"B tile {nm} {'0.12' if fine else '0.20'}",
            slot,
            LM.box(x, y0, zb, x + UW, y0 + UD, zb + TILE_T),
        )
        layout.append(
            dict(
                piece="B",
                label=f"tile {nm} {'0.12' if fine else '0.20'} mm",
                role="top-view tile",
                x0=x,
                y0=y0,
                x1=x + UW,
                y1=y0 + UD,
                slot=slot,
                backing="W",
                layer_height=0.12 if fine else 0.2,
                z1=zb + TILE_T,
                z_block=zb,
            )
        )
    # slot check swatches 1-6, 1 mm tall with a raised digit
    for s in range(1, 7):
        x = bx0 + MARGIN_X + (s - 1) * (SW_W + 2.0)
        y0 = row_y[2]
        add(
            f"B slot check {s}",
            s,
            LM.box(x, y0, BASE_Z, x + SW_W, y0 + SW_D, BASE_Z + SW_H),
        )
        # digit at the right end of the swatch, its own part in the same slot
        dx, dy = x + SW_W - 3 * CELL - 1.5, y0 + (SW_D - 5 * CELL) / 2
        add(
            f"B slot check {s} digit",
            s,
            digit_mesh(s, dx, dy, BASE_Z + SW_H, BASE_Z + SW_H + DIGIT_H),
        )
        layout.append(
            dict(
                piece="B",
                label=f"slot check {s}",
                role="slot check",
                x0=x,
                y0=y0,
                x1=x + SW_W,
                y1=y0 + SW_D,
                slot=s,
                z1=BASE_Z + SW_H,
                digit_z1=BASE_Z + SW_H + DIGIT_H,
                window=[x + 1.0, y0 + 1.5, x + SW_W - 3 * CELL - 2.5, y0 + SW_D - 1.5],
            )
        )
    return PARTS, layout, pieces


# ---------------------------------------------------------------- 3mf
HOLLOW = (
    '      <metadata key="wall_loops" value="3"/>\n'
    '      <metadata key="top_shell_layers" value="5"/>\n      <metadata key="bottom_shell_layers" value="3"/>\n'
    '      <metadata key="sparse_infill_density" value="0%"/>\n      <metadata key="sparse_infill_pattern" value="gyroid"/>\n'
)
SOLID = (
    '      <metadata key="top_shell_layers" value="60"/>\n      <metadata key="bottom_shell_layers" value="60"/>\n'
    '      <metadata key="sparse_infill_density" value="100%"/>\n      <metadata key="sparse_infill_pattern" value="zig-zag"/>\n'
)


def remap_settings(ps, n, N, P, t_phys):
    """Port of buildProjectSettings (app/src/lib/threemf/export.ts) for the template with n filaments (t_phys physical,
    the rest mixed) to N slots: physical slot i copies template slot i (i < P), every other copies the first mixed one."""

    def tidx(i):
        return i if i < P else t_phys

    out = {}
    for k, v in ps.items():
        if not isinstance(v, list):
            out[k] = v
        elif k == "flush_volumes_matrix" and len(v) % (n * n) == 0:
            m = []
            for b in range(len(v) // (n * n)):
                for i in range(N):
                    for j in range(N):
                        ti, tj = tidx(i), tidx(j)
                        if i != j and ti == tj:
                            tj = (ti + 1) % n
                        m.append(v[b * n * n + ti * n + tj])
            out[k] = m
        elif (
            k in ("different_settings_to_system", "inherits_group") and len(v) == n + 2
        ):
            out[k] = [v[0]] + [v[1 + tidx(i)] for i in range(N)] + v[1 + n :]
        elif k == "filament_self_index":
            b = len(v) // n
            out[k] = [str(i + 1) for i in range(N) for _ in range(b)]
        elif (
            v
            and k.startswith("filament_")
            and all(
                isinstance(x, str)
                and re.match(r"^[A-Za-z_]+:[-\d.,]+$", x)
                and len(x.split(":")[1].split(",")) == n
                for x in v
            )
        ):
            out[k] = [
                x.split(":")[0]
                + ":"
                + ",".join(x.split(":")[1].split(",")[tidx(i)] for i in range(N))
                for x in v
            ]
        elif len(v) >= n and len(v) % n == 0 and k.startswith("filament_"):
            b = len(v) // n
            o = []
            for i in range(N):
                o += v[tidx(i) * b : (tidx(i) + 1) * b]
            out[k] = o
        else:
            out[k] = v
    return out


def avg_hex(comps, ratios):
    rgb = [
        round(
            sum(
                int(PHYS_HEX[c][1 + 2 * ch : 3 + 2 * ch], 16) * r
                for c, r in zip(comps, ratios)
            )
            / sum(ratios)
        )
        for ch in range(3)
    ]
    return "#%02X%02X%02X" % tuple(rgb)


def write(PARTS, layout, pieces):
    zin = zipfile.ZipFile(TPL)
    keep = {
        n: zin.read(n)
        for n in zin.namelist()
        if not n.endswith("/")
        and (n.startswith("Metadata/") or n in ("[Content_Types].xml", "_rels/.rels"))
    }
    keep.pop("Metadata/model_settings.config")
    ps = json.loads(keep["Metadata/project_settings.config"])
    n0 = len(ps["filament_colour"])
    t_phys = ps["filament_is_mixed"].index("1")
    assert t_phys == N_PHYS and ps["extruder_nozzle_count"] == ["6"], (
        "template must have 6 heads"
    )
    ps = remap_settings(ps, n0, N_TOTAL, N_PHYS, t_phys)
    for j in range(N_TOTAL):
        ps["filament_is_mixed"][j] = "0"
        ps["filament_mixed_components"][j] = ""
        ps["filament_mixed_sublayer_ratios"][j] = ""
    for slot, hexv in PHYS_HEX.items():
        ps["filament_colour"][slot - 1] = hexv
        if "filament_multi_colour" in ps:
            ps["filament_multi_colour"][slot - 1] = hexv
    for slot, (comps, ratios) in MIXED.items():
        j = slot - 1
        ps["filament_is_mixed"][j] = "1"
        ps["filament_mixed_components"][j] = ",".join(map(str, comps))
        ps["filament_mixed_sublayer_ratios"][j] = ",".join(
            "%.4f" % (r / 100) for r in ratios
        )
        h = avg_hex(comps, ratios)
        ps["filament_colour"][j] = h
        if "filament_multi_colour" in ps:
            ps["filament_multi_colour"][j] = h
    ps["enable_mixed_color_sublayer"] = "1"
    assert len(ps["filament_colour"]) == N_TOTAL
    ps["enable_prime_tower"] = "1"
    for k in ("flush_into_infill", "flush_into_objects", "flush_into_support"):
        ps[k] = "0"
    ps["wall_loops"] = "3"
    ps["sparse_infill_density"] = "5%"
    ps["top_shell_layers"] = "5"
    ps["bottom_shell_layers"] = "3"
    ps["wipe_tower_x"] = ["%g" % TOWER_XY[0]]
    ps["wipe_tower_y"] = ["%g" % TOWER_XY[1]]
    keep["Metadata/project_settings.config"] = json.dumps(ps, indent=4).encode()

    sub = f'<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" {LM.NS}>\n <metadata name="BambuStudio:3mfVersion">1</metadata>\n <resources>\n'
    pm, comps = "", ""
    for i, (nm, slot, V, F, kind) in enumerate(PARTS):
        pid = 101 + i
        V, F = LM.weld(V, F)
        sub += (
            f'  <object id="{pid}" type="model">\n   <mesh>\n    <vertices>\n'
            + "".join(
                f'     <vertex x="{x:g}" y="{y:g}" z="{z:g}"/>\n' for x, y, z in V
            )
            + "    </vertices>\n    <triangles>\n"
            + "".join(f'     <triangle v1="{a}" v2="{b}" v3="{c}"/>\n' for a, b, c in F)
            + "    </triangles>\n   </mesh>\n  </object>\n"
        )
        pm += (
            f'    <part id="{pid}" subtype="normal_part">\n      <metadata key="name" value="{nm}"/>\n      <metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>\n'
            f'      <metadata key="extruder" value="{slot}"/>\n'
            + (HOLLOW if kind == "hollow" else SOLID)
            + f'      <mesh_stat face_count="{len(F)}" edges_fixed="0" degenerate_facets="0" facets_removed="0" facets_reversed="0" backwards_edges="0"/>\n    </part>\n'
        )
        comps += f'    <component p:path="/3D/Objects/object_100.model" objectid="{pid}" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>\n'
    sub += " </resources>\n <build/>\n</model>\n"
    main_model = (
        f'<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" {LM.NS}>\n <metadata name="Application">BambuStudio-02.09.02.62</metadata>\n <metadata name="BambuStudio:3mfVersion">1</metadata>\n <resources>\n'
        f'  <object id="100" type="model">\n   <components>\n{comps}   </components>\n  </object>\n </resources>\n <build>\n  <item objectid="100" transform="1 0 0 0 1 0 0 0 1 0 0 0" printable="1"/>\n </build>\n</model>\n'
    )
    rels = (
        '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n'
        ' <Relationship Target="/3D/Objects/object_100.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>\n</Relationships>'
    )
    ms = (
        '<?xml version="1.0" encoding="UTF-8"?>\n<config>\n  <object id="100">\n    <metadata key="name" value="P3C test print T2"/>\n    <metadata key="extruder" value="1"/>\n'
        '    <metadata key="layer_height" value="0.2"/>\n' + pm
        + "  </object>\n"
        '  <plate>\n    <metadata key="plater_id" value="1"/>\n    <metadata key="plater_name" value=""/>\n    <metadata key="locked" value="false"/>\n    <metadata key="filament_map_mode" value="Auto For Flush"/>\n'
        '    <model_instance>\n      <metadata key="object_id" value="100"/>\n      <metadata key="instance_id" value="0"/>\n      <metadata key="identify_id" value="900"/>\n    </model_instance>\n  </plate>\n'
        '  <assemble>\n   <assemble_item object_id="100" instance_id="0" transform="1 0 0 0 1 0 0 0 1 0 0 0" offset="0 0 0" />\n  </assemble>\n</config>\n'
    )
    ranges = (
        '<?xml version="1.0" encoding="UTF-8"?>\n<objects>\n <object id="1">\n'
        '  <range min_z="7" max_z="8">\n   <option opt_key="layer_height">0.12</option>\n  </range>\n </object>\n</objects>\n'
    )
    os.makedirs(OUTDIR, exist_ok=True)
    out = os.path.join(OUTDIR, OUT)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:

        def put(name, data):
            zi = zipfile.ZipInfo(name, (2026, 12, 12, 0, 0, 0))
            zi.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(zi, data)

        put("[Content_Types].xml", keep.pop("[Content_Types].xml"))
        put("_rels/.rels", keep.pop("_rels/.rels"))
        put("3D/3dmodel.model", main_model)
        put("3D/_rels/3dmodel.model.rels", rels)
        put("3D/Objects/object_100.model", sub)
        put("Metadata/model_settings.config", ms)
        put("Metadata/layer_config_ranges.xml", ranges)
        for k, v in sorted(keep.items()):
            put(k, v)
    json.dump(
        {
            "pieces": {k: list(v) for k, v in pieces.items()},
            "slots": {str(k): v for k, v in PHYS_HEX.items()},
            "mixed": {
                str(k): {"components": list(c), "percent": list(r)}
                for k, (c, r) in MIXED.items()
            },
            "units": layout,
        },
        open(os.path.join(OUTDIR, "layout.json"), "w"),
        indent=1,
    )
    xs = [v[0] for p in PARTS for v in p[2]]
    ys = [v[1] for p in PARTS for v in p[2]]
    zs = [v[2] for p in PARTS for v in p[2]]
    print("wrote", out, "parts", len(PARTS))
    print(
        "  extent x %.2f..%.2f y %.2f..%.2f z %.2f..%.2f"
        % (min(xs), max(xs), min(ys), max(ys), min(zs), max(zs))
    )
    for k, b in pieces.items():
        print("  piece %s %.1f x %.1f" % (k, b[2] - b[0], b[3] - b[1]))


def main():
    PARTS, layout, pieces = build()
    for u in layout:
        if u["role"] in ("slot check", "top-view tile"):
            continue
        # suggested windows for the measurement: front face 6 mm wide, z 2.5 to 4.5 (clear of the trap holes of the
        # K pin, which are at 1.75 to 4.25 and 7.75 to 10.25 mm from its left edge: use the middle 4.25 to 7.75);
        # top face: middle 6 x 4 mm of the 12 x 8 footprint (a K pin: between the two traps is only 3.5 mm wide)
        xm = (u["x0"] + u["x1"]) / 2
        hw = 1.75 if u["role"] == "K pin" else 3.0
        u["front_window"] = [xm - hw, xm + hw, 2.5, 4.5]
        if u["role"] != "Y hollow nub":
            u["top_window"] = [xm - hw, xm + hw, u["y0"] + 2.0, u["y0"] + 6.0]
    write(PARTS, layout, pieces)


if __name__ == "__main__":
    main()
