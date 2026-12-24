#!/usr/bin/env python3
"""Writes app/public/examples/lighthouse.3mf, the self-made painted example model (same bytes every run).

    pip install -r project/design/lighthouse/requirements.txt
    python3 project/design/lighthouse/make_lighthouse.py [OUT.3mf]

One watertight solid, printable on a 0.4 mm nozzle at 0.2 mm layers without supports: every face that looks
down is at 45 degrees or steeper (only the flat base at z = 0 is horizontal), nothing is thinner than 1.2 mm.
Colour is per triangle (paint_color), so every colour border runs along mesh edges. Units are mm, z is up,
the front (door) faces -y. Only manifold3d and numpy; all "random" shapes come from a fixed hash.
"""

import json
import math
import sys
import zipfile
from pathlib import Path

import numpy as np
from manifold3d import CrossSection, Manifold, Mesh

COLOURS = {
    "red": "#D9261C",
    "blue": "#1F6FD1",
    "green": "#3FA535",
    "brown": "#6B3A1F",
    "white": "#F5F4EF",
    "grey": "#8C8A87",
    "sand": "#EBC57C",
    "yellow": "#FFC21A",
}
STATE = {name: i + 1 for i, name in enumerate(COLOURS)}  # 3MF extruder number

# rise per run of every flare and arch top: 52 degrees from horizontal, so that a slicer with supports switched on at
# a threshold of 50 degrees (the app's export template) still finds nothing under them
STEEP = math.tan(math.radians(52))

parts: list[
    tuple[int, list[str], Manifold]
] = []  # (original id, colour per triangle, solid)


def noise(*key: float) -> float:
    """Deterministic value in [-1, 1)."""
    h = 2166136261
    for k in key:
        h = ((h ^ (int(round(k * 1000)) & 0xFFFFFFFF)) * 16777619) & 0xFFFFFFFF
    h ^= h >> 13
    h = (h * 0x5BD1E995) & 0xFFFFFFFF
    h ^= h >> 15
    return h / 2**31 - 1


def add(verts, tris, colour) -> None:
    """Add a closed solid. `colour` is a name, or a function of the triangle centroid, or a list per triangle."""
    verts = np.asarray(verts, dtype=np.float32)
    tris = np.asarray(tris, dtype=np.uint32)
    if isinstance(colour, str):
        names = [colour] * len(tris)
    elif callable(colour):
        names = [colour(verts[t].mean(axis=0)) for t in tris]
    else:
        names = list(colour)
    oid = Manifold.reserve_ids(1)
    mesh = Mesh(
        vert_properties=verts,
        tri_verts=tris,
        run_index=np.array([0, 3 * len(tris)], dtype=np.uint32),
        run_original_id=np.array([oid], dtype=np.uint32),
        face_id=np.arange(len(tris), dtype=np.uint32),
    )
    solid = Manifold(mesh)
    if solid.is_empty() or solid.volume() <= 0:
        raise SystemExit(f"part {len(parts)} is not a solid: {solid.status()}")
    parts.append((oid, names, solid))


def add_solid(solid: Manifold, colour) -> None:
    m = solid.to_mesh()
    add(np.asarray(m.vert_properties)[:, :3], np.asarray(m.tri_verts), colour)


# ---- builders -----------------------------------------------------------------------------------------------------


def lathe(profile, seg: int, colour, centre=(0.0, 0.0), phase=0.0) -> None:
    """Solid of revolution. profile: (r, z) from bottom to top; the ends are closed on the axis."""
    pts = list(profile)
    if pts[0][0] > 0:
        pts.insert(0, (0.0, pts[0][1]))
    if pts[-1][0] > 0:
        pts.append((0.0, pts[-1][1]))
    verts: list = []
    rings: list[list[int]] = []
    for r, z in pts:
        if r == 0:
            rings.append([len(verts)])
            verts.append((centre[0], centre[1], z))
            continue
        ring = []
        for i in range(seg):
            a = 2 * math.pi * (i + phase) / seg
            ring.append(len(verts))
            verts.append((centre[0] + r * math.cos(a), centre[1] + r * math.sin(a), z))
        rings.append(ring)
    tris = []
    for lo, hi in zip(rings, rings[1:]):
        for i in range(seg):
            j = (i + 1) % seg
            a, b = lo[i % len(lo)], lo[j % len(lo)]
            c, d = hi[j % len(hi)], hi[i % len(hi)]
            if a != b:
                tris.append((a, b, c))
            if c != d:
                tris.append((a, c, d))
    add(verts, tris, colour)


def tube(ri: float, ro: float, zs, seg: int, colours) -> None:
    """A thick-walled ring as one solid, with a colour function per height step between the levels `zs`."""
    loop = [(ro, z) for z in zs] + [(ri, z) for z in reversed(zs)]
    verts = []
    for r, z in loop:
        for i in range(seg):
            a = 2 * math.pi * i / seg
            verts.append((r * math.cos(a), r * math.sin(a), z))
    tris, names = [], []
    for k in range(len(loop)):
        n = (k + 1) % len(loop)
        for i in range(seg):
            j = (i + 1) % seg
            a, b, c, d = k * seg + i, k * seg + j, n * seg + j, n * seg + i
            for t in ((a, b, c), (a, c, d)):
                tris.append(t)
                centre = np.mean([verts[v] for v in t], axis=0)
                step = sum(centre[2] > z for z in zs[1:-1])
                names.append(colours[step](centre))
    add(verts, tris, names)


def box(x0, x1, y0, y1, z0, z1) -> Manifold:
    return Manifold.cube((x1 - x0, y1 - y0, z1 - z0)).translate((x0, y0, z0))


def extrude_y(profile_xz, y0: float, y1: float) -> Manifold:
    """Extrude a profile given in the x-z plane along y from y0 to y1."""
    cs = CrossSection([[(x, z) for x, z in profile_xz]])
    return Manifold.extrude(cs, y1 - y0).rotate((90, 0, 0)).translate((0, y1, 0))


def arch(width: float, z0: float, z1: float, cx: float = 0.0):
    """Arched opening (x-z) whose top edges are STEEP or steeper, so a recess of this shape needs no support."""
    h = width / 2
    spring = z1 - (0.92 + 0.62 * STEEP) * h
    right = [(h, z0), (h, spring), (0.62 * h, spring + 0.92 * h)]
    return (
        [(cx + x, z) for x, z in right]
        + [(cx, z1)]
        + [(cx - x, z) for x, z in reversed(right)]
    )


# ---- terrain: one heightfield whose rings are the colour borders ----------------------------------------------------

SEG = 96
RIM = 39.0
SEA = 5.0


def shore(a: float) -> float:
    """Radius of the island's waterline: wider to the front left, where the house stands."""
    bulge = 3.5 * max(0.0, math.cos(a - math.radians(212))) ** 2
    return (
        27.5
        + bulge
        + 1.7 * math.sin(3 * a + 1.0)
        + 1.0 * math.sin(5 * a + 4.0)
        + 0.5 * math.sin(11 * a)
    )


def path_angle(i: int) -> bool:
    """The sand path from the steps down to the beach."""
    return i in (71, 72, 73)


def terrain() -> None:
    rings = []  # (radius per angle, z per angle, colour of the band outside this ring)

    def ring(radius, z, colour):
        rs, zs = [], []
        for i in range(SEG):
            a = 2 * math.pi * i / SEG
            rs.append(radius(i, a))
            zs.append(z(i, a))
        rings.append((rs, zs, colour))

    def jit(k, amp):
        return lambda i, a: amp * noise(k, i)

    # grass dome, flat in the middle under the tower
    ring(lambda i, a: 9.0, lambda i, a: 10.8, "green")
    ring(lambda i, a: 16.0, lambda i, a: 10.8, "green")
    ring(
        lambda i, a: 0.5 * (16 + shore(a) * 0.73) + 0.4 * noise(2, i),
        lambda i, a: 9.5 + 0.35 * noise(3, i),
        "green",
    )
    ring(
        lambda i, a: shore(a) * 0.73 + 0.8 * noise(4, i),
        lambda i, a: 8.0 + 0.2 * noise(5, i),
        "sand",
    )
    ring(
        lambda i, a: shore(a) * 0.87 + 0.5 * noise(6, i),
        lambda i, a: 6.8 + 0.2 * noise(7, i),
        "sand",
    )
    ring(lambda i, a: shore(a), lambda i, a: 5.8, "white")  # foam
    ring(lambda i, a: shore(a) + 1.1 + 0.5 * noise(8, i // 2), lambda i, a: 5.0, "blue")
    # two swells and a lip at the rim
    first = [r + 1.1 for r in (shore(2 * math.pi * i / SEG) for i in range(SEG))]
    for k, (t, z) in enumerate([(0.3, 4.3), (0.55, 5.2), (0.75, 4.4)]):
        ring(
            lambda i, a: first[i] + t * (37.4 - first[i]),
            lambda i, a, z=z, k=k: z
            + 0.22 * math.sin(5 * a + 2 * k)
            + 0.12 * noise(20 + k, i),
            "blue",
        )
    ring(lambda i, a: 37.4, lambda i, a: 5.3 + 0.2 * noise(30, i), "blue")
    ring(lambda i, a: 38.4, lambda i, a: 5.3, "blue")
    ring(lambda i, a: RIM, lambda i, a: 4.7, "blue")
    ring(lambda i, a: RIM, lambda i, a: 0.6, "blue")
    ring(lambda i, a: RIM - 0.6, lambda i, a: 0.0, "blue")

    verts = [(0.0, 0.0, 10.8)]
    for rs, zs, _ in rings:
        for i in range(SEG):
            a = 2 * math.pi * i / SEG
            verts.append((rs[i] * math.cos(a), rs[i] * math.sin(a), zs[i]))
    bottom = len(verts)
    verts.append((0.0, 0.0, 0.0))

    tris, names = [], []
    idx = lambda k, i: 1 + k * SEG + i % SEG
    for i in range(SEG):
        tris.append((0, idx(0, i), idx(0, i + 1)))
        names.append("green")
    for k in range(len(rings) - 1):
        for i in range(SEG):
            colour = rings[k][2]
            if path_angle(i) and colour == "green":
                colour = "sand"
            a, b, c, d = idx(k, i), idx(k + 1, i), idx(k + 1, i + 1), idx(k, i + 1)
            # alternate the diagonal for a less regular low-poly look
            pair = [(a, b, c), (a, c, d)] if (i + k) % 2 else [(a, b, d), (b, c, d)]
            tris += pair
            colours = [colour, colour]
            # white crests on the swells: short arcs with pointed ends
            if k in (7, 8) and noise(40 + k, i // 5) > 0.55:
                colours = ["white", "white"]
                if i % 5 in (0, 4):
                    colours[0 if i % 5 == 0 else 1] = (
                        colour
                    )  # the tip triangle is the one touching the crest
            names += colours
    last = len(rings) - 1
    for i in range(SEG):
        tris.append((idx(last, i + 1), idx(last, i), bottom))
        names.append("blue")
    add(verts, tris, names)


# ---- rocks, bushes, trees -------------------------------------------------------------------------------------------


def icosphere(level: int):
    t = (1 + 5**0.5) / 2
    v = [
        (-1, t, 0),
        (1, t, 0),
        (-1, -t, 0),
        (1, -t, 0),
        (0, -1, t),
        (0, 1, t),
        (0, -1, -t),
        (0, 1, -t),
        (t, 0, -1),
        (t, 0, 1),
        (-t, 0, -1),
        (-t, 0, 1),
    ]
    v = [np.array(p, float) / np.linalg.norm(p) for p in v]
    f = [
        (0, 11, 5),
        (0, 5, 1),
        (0, 1, 7),
        (0, 7, 10),
        (0, 10, 11),
        (1, 5, 9),
        (5, 11, 4),
        (11, 10, 2),
        (10, 7, 6),
        (7, 1, 8),
        (3, 9, 4),
        (3, 4, 2),
        (3, 2, 6),
        (3, 6, 8),
        (3, 8, 9),
        (4, 9, 5),
        (2, 4, 11),
        (6, 2, 10),
        (8, 6, 7),
        (9, 8, 1),
    ]
    for _ in range(level):
        mid: dict = {}

        def m(a, b):
            key = (min(a, b), max(a, b))
            if key not in mid:
                p = v[a] + v[b]
                mid[key] = len(v)
                v.append(p / np.linalg.norm(p))
            return mid[key]

        nf = []
        for a, b, c in f:
            ab, bc, ca = m(a, b), m(b, c), m(c, a)
            nf += [(a, ab, ca), (b, bc, ab), (c, ca, bc), (ab, bc, ca)]
        f = nf
    return v, f


def blob(x, y, z, rx, ry, rz, colour, seed, rough=0.16) -> None:
    """A lumpy stone or bush. z is the ground; the centre sits just below it, so no side hangs over."""
    v, f = icosphere(1)
    out = []
    for n, p in enumerate(v):
        s = 1 + rough * noise(seed, n)
        out.append(
            (x + rx * p[0] * s, y + ry * p[1] * s, z - 0.12 * rz + rz * p[2] * s)
        )
    add(out, f, colour)


def polar(r, deg):
    a = math.radians(deg)
    return r * math.cos(a), r * math.sin(a)


def scenery() -> None:
    # rocks on the beach and in the sea
    for n, (r, deg, z, s) in enumerate(
        [
            (22.5, 322, 7.3, 3.6),
            (25.5, 333, 6.5, 2.2),
            (21.0, 311, 7.3, 1.9),
            (21.5, 25, 7.5, 3.0),
            (24.5, 36, 6.6, 1.9),
            (23.0, 140, 7.0, 3.3),
            (25.0, 128, 6.4, 2.0),
            (25.5, 188, 6.8, 2.1),
            (33.5, 62, 4.7, 2.7),
            (34.0, 70, 4.6, 1.6),
            (33.0, 160, 4.7, 2.3),
        ]
    ):
        x, y = polar(r, deg)
        blob(x, y, z, s, s * 0.85, s * 0.8, "grey", 100 + n)
    for n, (r, deg, s) in enumerate(
        [
            (17.5, 190, 2.1),
            (19.0, 183, 1.5),
            (18.0, 58, 2.2),
            (17.0, 70, 1.6),
            (18.5, 345, 1.7),
        ]
    ):
        x, y = polar(r, deg)
        blob(x, y, 8.9, s, s, s * 1.05, "green", 200 + n, 0.1)
    # little pines: every tier flares out from the one below at the STEEP angle
    for r, deg, h in [
        (18.5, 105, 1.15),
        (19.5, 82, 0.9),
        (20.5, 124, 0.8),
        (17.5, 40, 0.85),
    ]:
        x, y = polar(r, deg)
        z = 8.4
        lathe([(1.1 * h, z - 3), (1.1 * h, z + 2.6 * h)], 10, "brown", (x, y))
        base = z + 2.0 * h
        for k, rad in enumerate([3.7, 3.0, 2.3]):
            zk = base + 2.5 * h * k
            top = [(0.9 * h, zk + 4.0 * h)] if k < 2 else [(0.0, zk + 4.8 * h)]
            lathe(
                [
                    (0.9 * h, zk - (rad - 0.9) * h * STEEP),
                    (rad * h, zk),
                    (rad * h, zk + 0.5),
                ]
                + top,
                10,
                "green",
                (x, y),
                0.5 * k,
            )


# ---- the lighthouse -------------------------------------------------------------------------------------------------

PLINTH_TOP = 13.6
TOWER_TOP = 55.0
R0, R1 = 11.6, 8.2


def tower_r(z: float) -> float:
    return R0 + (R1 - R0) * (z - PLINTH_TOP) / (TOWER_TOP - PLINTH_TOP)


def recess(
    deg: float, width: float, z0: float, z1: float, depth: float = 0.9
) -> Manifold:
    """Cutter for a door or window in the tower or plinth: an arched prism that stops `depth` under the wall."""
    prism = extrude_y(arch(width, z0, z1), -20.0, 0.0)
    lo, hi = z0 - 1, z1 + 1
    core = Manifold.cylinder(
        hi - lo, tower_r(lo) - depth, tower_r(hi) - depth, 64
    ).translate((0, 0, lo))
    return (prism - core).rotate((0, 0, deg))


def lighthouse() -> list[Manifold]:
    # stone plinth and steps
    lathe([(15.0, 9.6), (15.0, 12.2), (13.6, PLINTH_TOP)], 24, "grey")
    for n, (y, top) in enumerate([(-17.6, 11.4), (-16.3, 12.5), (-15.0, PLINTH_TOP)]):
        add_solid(box(-3.6, 3.6, y, -11.0, 8.0, top), "grey")
    # tower: five painted bands on one straight taper
    cuts = [PLINTH_TOP, 25.0, 32.6, 40.2, 47.6, TOWER_TOP]
    for k, (za, zb) in enumerate(zip(cuts, cuts[1:])):
        lathe(
            [(tower_r(za), za), (tower_r(zb), zb)], 64, "red" if k % 2 == 0 else "white"
        )

    # gallery: a corbel, a deck, and a solid parapet painted as a railing
    lathe(
        [(R1, TOWER_TOP - 0.2), (R1, TOWER_TOP), (R1 + 4.2, TOWER_TOP + 4.2 * STEEP)],
        64,
        "grey",
    )
    deck = TOWER_TOP + 4.2 * STEEP + 1.2
    lathe([(R1 + 4.2, TOWER_TOP + 4.2 * STEEP), (R1 + 4.2, deck)], 64, "white")

    def posts(c):
        i = int((math.atan2(c[1], c[0]) % (2 * math.pi)) / (2 * math.pi / 64))
        return "red" if i % 4 == 0 else "white"

    ro = R1 + 4.2
    tube(
        ro - 1.5, ro, [deck - 0.2, deck + 2.2, deck + 3.2], 64, [posts, lambda c: "red"]
    )

    # lamp room: yellow panes between white mullions
    lr, seg = 6.6, 32

    def panes(c):
        i = int((math.atan2(c[1], c[0]) % (2 * math.pi)) / (2 * math.pi / seg))
        return "white" if i % 4 == 0 else "yellow"

    top = deck + 11.0
    lathe([(lr, deck), (lr, deck + 1.0)], seg, "white")
    lathe([(lr, deck + 1.0), (lr, top - 1.0)], seg, panes)
    lathe([(lr, top - 1.0), (lr, top)], seg, "white")
    # roof: flaring eaves, a bell-shaped cap, a ball on top
    lathe(
        [
            (lr, top),
            (lr + 2.6, top + 2.6 * STEEP),
            (lr + 2.6, top + 4.2),
            (6.6, top + 7.0),
            (4.2, top + 9.8),
            (1.8, top + 12.0),
        ],
        32,
        "red",
    )
    zc = top + 14.3
    r = 2.1
    ball = [
        (1.1, top + 11.6),
        (
            1.1,
            zc
            - r * math.sin(math.radians(35))
            - (r * math.cos(math.radians(35)) - 1.1) * STEEP,
        ),
    ]
    ball += [
        (r * math.cos(math.radians(d)), zc + r * math.sin(math.radians(d)))
        for d in (-35, -10, 15, 40, 65)
    ]
    ball += [(0.0, zc + r)]
    lathe(ball, 16, "white")

    cutters = [
        recess(0, 6.8, PLINTH_TOP, 23.2),
        recess(14, 3.8, 29.4, 36.0),
        recess(-26, 3.8, 42.6, 49.2),
    ]
    cutters += [recess(150, 3.8, 35.0, 41.6), recess(225, 3.8, 24.0, 30.6)]
    return cutters


# ---- keeper's house and boat ----------------------------------------------------------------------------------------


def house() -> list[Manifold]:
    """Gable house, built at the origin facing -y, then turned and put on the front left of the island."""
    w, d, h, z0 = 6.0, 4.2, 14.6, 4.2  # half length, half depth, wall top
    turn, pos = -24.0, (*polar(20.5, 221), 0.0)

    def place(m: Manifold) -> Manifold:
        return m.rotate((0, 0, turn)).translate(pos)

    def extrude_x(profile_yz, x0, x1):
        cs = CrossSection([[(y, z) for y, z in profile_yz]])
        return Manifold.extrude(cs, x1 - x0).rotate((90, 0, 90)).translate((x0, 0, 0))

    add_solid(
        place(extrude_x([(-d, z0), (d, z0), (d, h), (0, h + d), (-d, h)], -w, w)),
        "white",
    )
    e, t = 1.2, 1.7  # eaves overhang, roof thickness (vertical)
    # the underside of each eave rises inwards to the wall at the STEEP angle
    roof = [
        (-d - e, h + e * STEEP),
        (-d, h),
        (0, h + d),
        (d, h),
        (d + e, h + e * STEEP),
        (d + e, h + e * STEEP + t),
        (0, h + d + e + t),
        (-d - e, h + e * STEEP + t),
    ]
    add_solid(place(extrude_x(roof, -w, w)), "red")
    add_solid(place(box(2.2, 4.6, 0.3, 2.7, h + 1.0, h + d + e + t + 1.6)), "grey")
    door = place(extrude_y(arch(3.6, 8.2, 14.0, -2.2), -d - 2, -d + 0.9))
    window = place(extrude_y(arch(2.8, 10.4, 13.9, 2.7), -d - 2, -d + 0.9))
    gable = place(
        extrude_x(
            [(-1.3, 14.2), (1.3, 14.2), (1.3, 15.4), (0, 17.1), (-1.3, 15.4)],
            -w - 2,
            -w + 0.9,
        )
    )
    return [("brown", door), ("yellow", window), ("yellow", gable)]


def boat() -> None:
    """A little sailing boat on the swell, front right."""
    turn, pos = 62.0, (*polar(33.0, 343), 0.0)

    def place(m: Manifold) -> Manifold:
        return m.rotate((0, 0, turn)).translate(pos)

    def outline(length, half, z):
        xy = [
            (-length, -half * 0.75),
            (length * 0.35, -half),
            (length, 0),
            (length * 0.35, half),
            (-length, half * 0.75),
        ]
        return [(x, y, z) for x, y in xy]

    add_solid(
        place(Manifold.hull_points(outline(3.8, 1.3, 3.6) + outline(5.6, 2.9, 6.4))),
        "red",
    )
    add_solid(
        place(Manifold.hull_points(outline(5.6, 2.9, 6.4) + outline(5.6, 2.9, 7.4))),
        "brown",
    )
    add_solid(place(box(-0.3, 1.3, -0.8, 0.8, 7.0, 19.0)), "brown")
    add_solid(
        place(extrude_y([(-4.8, 7.2), (-0.1, 7.2), (-0.1, 17.6)], -0.7, 0.7)), "white"
    )
    add_solid(
        place(extrude_y([(1.1, 7.2), (4.2, 7.2), (1.1, 15.0)], -0.7, 0.7)), "white"
    )


# ---- assembly and 3MF -----------------------------------------------------------------------------------------------


def build():
    """(vertices, triangles, colour name per triangle) of the one solid."""
    terrain()
    scenery()
    tower_cuts = lighthouse()
    house_cuts = house()
    boat()
    # doors and windows: the faces a cutter leaves behind take the cutter's colour
    cuts = []
    for colour, solid in [("brown", c) for c in tower_cuts] + house_cuts:
        add_solid(solid, colour)
        cuts.append(parts.pop())
    solid = parts[0][2]
    for _, _, p in parts[1:]:
        solid += p
    for _, _, c in cuts:
        solid -= c
    solid = solid.simplify(0.01)
    pieces = solid.decompose()
    if len(pieces) != 1:
        raise SystemExit(
            f"{len(pieces)} solids: " + ", ".join(f"{p.bounding_box()}" for p in pieces)
        )
    table = {oid: names for oid, names, _ in parts + cuts}
    m = solid.to_mesh()
    verts = np.round(np.asarray(m.vert_properties)[:, :3].astype(float), 4) + 0.0
    tris = np.asarray(m.tri_verts)
    faces = np.asarray(m.face_id)
    names = [None] * len(tris)
    starts = list(m.run_index)
    for k, oid in enumerate(m.run_original_id):
        for t in range(starts[k] // 3, starts[k + 1] // 3):
            names[t] = table[oid][faces[t]]
    return verts, tris, names


def paint(state: int) -> str:
    """Bambu paint_color of a whole triangle in filament `state` (app/src/lib/threemf/paint.ts)."""
    return "4" if state == 1 else "8" if state == 2 else f"{state - 3:X}C"


NS = 'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021"'
HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n'


def num(x: float) -> str:
    return f"{x:.4f}".rstrip("0").rstrip(".")


def write(out: Path, verts, tris, names) -> None:
    v = "\n".join(
        f'<vertex x="{num(x)}" y="{num(y)}" z="{num(z)}"/>' for x, y, z in verts
    )
    t = "\n".join(
        f'<triangle v1="{a}" v2="{b}" v3="{c}" paint_color="{paint(STATE[n])}"/>'
        for (a, b, c), n in zip(tris, names)
    )
    model = (
        f'{HEAD}<model unit="millimeter" xml:lang="en-US" {NS}>\n<metadata name="Application">BambuStudio-02.00.00.00</metadata>\n'
        f'<resources>\n<object id="1" type="model">\n<mesh>\n<vertices>\n{v}\n</vertices>\n<triangles>\n{t}\n</triangles>\n'
        '</mesh>\n</object>\n</resources>\n<build>\n<item objectid="1" transform="1 0 0 0 1 0 0 0 1 128 128 0" printable="1"/>\n</build>\n</model>\n'
    )
    files = {
        "[Content_Types].xml": f'{HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n'
        ' <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n'
        ' <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>\n</Types>\n',
        "_rels/.rels": f'{HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n'
        ' <Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>\n</Relationships>\n',
        "3D/3dmodel.model": model,
        "Metadata/project_settings.config": json.dumps(
            {"filament_colour": list(COLOURS.values())}
        ),
        "Metadata/model_settings.config": f'{HEAD}<config>\n  <object id="1">\n    <metadata key="name" value="lighthouse"/>\n'
        '    <metadata key="extruder" value="1"/>\n  </object>\n</config>\n',
    }
    with zipfile.ZipFile(out, "w") as z:
        for name, text in files.items():
            info = zipfile.ZipInfo(name, (2024, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            info.create_system = 3
            z.writestr(info, text.encode(), compresslevel=9)


def main() -> None:
    root = Path(__file__).resolve().parents[3]
    out = (
        Path(sys.argv[1])
        if len(sys.argv) > 1
        else root / "app/public/examples/lighthouse.3mf"
    )
    verts, tris, names = build()
    write(out, verts, tris, names)
    size = verts.max(axis=0) - verts.min(axis=0)
    print(
        f"{out}: {len(tris)} triangles, {out.stat().st_size} bytes, {size[0]:.1f} x {size[1]:.1f} x {size[2]:.1f} mm"
    )


if __name__ == "__main__":
    main()
