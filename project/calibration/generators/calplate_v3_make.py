# P3C calibration plate v3 (draft): three separate pieces on one bed, each photographed on its own
# (research/calibration-print-design.md section 4; pieces <= 130 mm so they can be photographed close up):
#   piece A: units 1-9, piece B: units 10-18 (the 18 recipes; no bare W or K unit: the pins are the references),
#   piece C: C/M/Y/W wedge strip.
# Every piece has its own 1 mm K base; pins (3.0 mm wide: a 1.1 mm white pin is translucent sideways, TD about 5 mm)
# between the units and at both ends alternate black (K, opaque) / white (W) and have the unit's outer profile (flush vertical wall, 45 deg roof, flat top).
# Generator: python3 calplate_v3_make.py [outdir]     (PIN_LAYOUT=pairs for the K+W pin pair comparison variant)
# Template: the P3C project of "P3C translucent black test v2.3mf" (Bambu Studio 2.9.2 metadata, slice_info,
# filament_settings_N.config).  One object (id 100, parts 101+) at 0.2 mm; all coordinates are bed coordinates.
import sys, json, zipfile, re, os

OUTDIR = sys.argv[1] if len(sys.argv) > 1 else "project/calibration"
TPL = "project/calibration/P3C translucent black test v2.3mf"
OUT = os.path.join(OUTDIR, "P3C calibration plate v3 (draft).3mf")

# ---------------------------------------------------------------- slots and recipes
C, M, Y, K, W = 1, 2, 3, 4, 5
PHYS_HEX = {C: "#0086D6", M: "#EC008C", Y: "#F4EE2A", K: "#000000", W: "#FFFFFF"}
NAME = {C: "C", M: "M", Y: "Y", K: "K", W: "W"}
# Units left to right, per piece: (label, {slot: percent}); one-component recipes are solos (physical slots).
# Geometry A' (Maia, Dec 4): 16 recipes in two pieces of 8 (design f of plate-v3-unit-design.md minus M95K5 and Y95K5);
# the references are the pins, so there are no bare W or K units. Mixed slots 6..18 follow this order.
PIECE_A = [
    ("C", {C: 100}),
    ("C95K5", {C: 95, K: 5}),
    ("M", {M: 100}),
    ("M80K20", {M: 80, K: 20}),
    ("Y", {Y: 100}),
    ("Y80K20", {Y: 80, K: 20}),
    ("K10W90", {K: 10, W: 90}),
    ("K40W60", {K: 40, W: 60}),
]
PIECE_B = [
    ("C40K10W50", {C: 40, K: 10, W: 50}),
    ("M40Y10W50", {M: 40, Y: 10, W: 50}),
    ("C25Y25W50", {C: 25, Y: 25, W: 50}),
    ("Y30W70", {Y: 30, W: 70}),
    ("M5W95", {M: 5, W: 95}),
    ("C25M25Y50", {C: 25, M: 25, Y: 50}),
    ("C20M60Y20", {C: 20, M: 60, Y: 20}),
    ("C25M75", {C: 25, M: 75}),
]
PIECES = [("A", PIECE_A), ("B", PIECE_B)]
UNITS = [u for _, us in PIECES for u in us]
slot_of, mixed = (
    {},
    [],
)  # unit label -> slot ; mixed slot list in slot order (slot = 5 + index + 1)
for lab, rec in UNITS:
    if len(rec) == 1:
        slot_of[lab] = next(iter(rec))
    else:
        mixed.append((lab, rec))
        slot_of[lab] = 5 + len(mixed)


# ---------------------------------------------------------------- geometry
def ear_clip(poly):
    idx = list(range(len(poly)))

    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

    def inside(p, a, b, c):
        return (
            cross(a, b, p) >= -1e-12
            and cross(b, c, p) >= -1e-12
            and cross(c, a, p) >= -1e-12
        )

    tris = []
    while len(idx) > 3:
        for k in range(len(idx)):
            i0, i1, i2 = idx[k - 1], idx[k], idx[(k + 1) % len(idx)]
            a, b, c = poly[i0], poly[i1], poly[i2]
            if cross(a, b, c) <= 1e-12:
                continue
            if any(inside(poly[j], a, b, c) for j in idx if j not in (i0, i1, i2)):
                continue
            tris.append((i0, i1, i2))
            idx.pop(k)
            break
        else:
            raise RuntimeError("ear clip failed")
    tris.append(tuple(idx))
    return tris


def prism(poly, w0, w1, mapper):
    """Extrude a simple 2D polygon between w0 and w1; mapper(u, v, w) -> (x, y, z). Outward normals."""
    area = sum(
        poly[i][0] * poly[(i + 1) % len(poly)][1]
        - poly[(i + 1) % len(poly)][0] * poly[i][1]
        for i in range(len(poly))
    )
    if area < 0:
        poly = poly[::-1]
    n = len(poly)
    V = [mapper(u, v, w0) for u, v in poly] + [mapper(u, v, w1) for u, v in poly]
    F = []
    for i in range(n):
        j = (i + 1) % n
        F += [(i, j, n + j), (i, n + j, n + i)]
    for a, b, c in ear_clip(poly):
        F.append((n + a, n + b, n + c))
        F.append((a, c, b))
    vol = 0
    for a, b, c in F:
        p, q, r = V[a], V[b], V[c]
        vol += (
            p[0] * (q[1] * r[2] - q[2] * r[1])
            - p[1] * (q[0] * r[2] - q[2] * r[0])
            + p[2] * (q[0] * r[1] - q[1] * r[0])
        )
    if vol < 0:
        F = [(a, c, b) for a, b, c in F]
    return V, F


def box(x0, y0, z0, x1, y1, z1):
    return prism(
        [(x0, y0), (x1, y0), (x1, y1), (x0, y1)], z0, z1, lambda u, v, w: (u, v, w)
    )


PARTS = []  # (name, slot, V, F, kind)   kind: 'solid' (20 shell layers) | 'tower' (3 walls, 0% infill, top/bottom 5)


def add(name, slot, mesh, kind="solid"):
    PARTS.append((name, slot, mesh[0], mesh[1], kind))


# plate layout (bed 256 x 256, origin front-left)
PIN_LAYOUT = os.environ.get(
    "PIN_LAYOUT", "alternate"
)  # 'alternate' (K W K W ...) | 'pairs' (K+W between every two units)
UW, UD = 10.5, 8.0
PINW = {
    "K": float(os.environ.get("PINW_K", "3.0")),
    "W": float(os.environ.get("PINW_W", "6.0")),
}  # black pins are opaque (narrow), white ones translucent sideways (wide)
PPG = 2 if PIN_LAYOUT == "pairs" else 1  # pins per gap
NPER = int(os.environ.get("UNITS_PER_PIECE", "8"))  # units per row piece
BASE_MARGIN = 0.6
PIECE_Y0, PIECE_DY, BASE_D = (
    8.0,
    28.0,
    22.0,
)  # piece base front edge, pitch, depth (units 6 mm behind the base front)
SKIN, HALF = 0.42, UW / 2
Z_K0, Z_K1, Z_W1, Z_T0, Z_RF, Z_TOP = (
    1.0,
    5.0,
    5.0,
    5.0,
    9.0,
    13.0,
)  # lower section z1-5 (K|W cores side by side), face z5-9, roof z9-13


def pin_colours(n_units):  # colour of every pin of a piece, left to right
    if PIN_LAYOUT == "pairs":
        return [c for _ in range(n_units + 1) for c in (K, W)]
    return [W if j % 2 == 0 else K for j in range(n_units + 1)]


def row_offsets(n_units):  # (pin [x, w, colour] list, unit left edges, row length), from the first pin's left edge
    pins, units, x = [], [], 0.0
    cols = pin_colours(n_units)
    for k, c in enumerate(cols):
        w = PINW["K" if c == K else "W"]
        pins.append((x, w, c))
        x += w
        if k % PPG == PPG - 1 and k < len(cols) - 1:
            units.append(x)
            x += UW
    return pins, units, x


ROWL = row_offsets(NPER)[
    2
]  # 127.2 - 1.2 = 126.0 (alternate, 8 units): 5 W pins x 6 + 4 K pins x 3 + 8 x 10.5
RX0 = (256 - ROWL) / 2
UNIT_X0, PIN_X0 = {}, {}  # unit number -> left edge ; (piece, pin) -> left edge
PIECE_BASES = []
uno = 0
for pi, (pid, units) in enumerate(PIECES):
    by0 = PIECE_Y0 + pi * PIECE_DY
    uy0 = by0 + 6.0
    OFF_PINS, OFF_UNITS, ROWL = row_offsets(len(units))
    RX0 = (256 - ROWL) / 2
    PIECE_BASES.append((RX0 - BASE_MARGIN, by0, RX0 + ROWL + BASE_MARGIN, by0 + BASE_D))
    add(
        f"Piece {pid} base K",
        K,
        box(RX0 - BASE_MARGIN, by0, 0, RX0 + ROWL + BASE_MARGIN, by0 + BASE_D, 1.0),
    )
    for i, (lab, rec) in enumerate(units):
        uno += 1
        x0 = RX0 + OFF_UNITS[i]
        s = slot_of[lab]
        tag = f"U{uno:02d} {lab}"
        y0 = uy0
        UNIT_X0[uno] = (x0, y0)
        # lower section z1-5: K core and W core side by side (the K half next to the black pin), each behind a 0.42 mm
        # recipe skin over its half of the unit front; no bare reference column
        pc = pin_colours(len(units))
        kleft = pc[i * PPG + PPG - 1] == K
        halves = {
            "K": (x0, x0 + HALF) if kleft else (x0 + HALF, x0 + UW),
            "W": (x0 + HALF, x0 + UW) if kleft else (x0, x0 + HALF),
        }
        for core, cs in (("K core", K), ("W core", W)):
            xa, xb = halves[core[0]]
            add(f"{tag} {core}", cs, box(xa, y0 + SKIN, Z_K0, xb, y0 + UD, Z_K1))
            add(f"{tag} skin/{core[0]}", s, box(xa, y0, Z_K0, xb, y0 + SKIN, Z_K1))
        # tower: profile in (y, z): vertical face z5-9, 45 deg front roof z9-13, flat top y4-8; extruded along x
        prof = [
            (y0, Z_T0),
            (y0 + UD, Z_T0),
            (y0 + UD, Z_TOP),
            (y0 + 4, Z_TOP),
            (y0, Z_RF),
        ]
        add(
            f"{tag} tower",
            s,
            prism(prof, x0, x0 + UW, lambda u, v, w: (w, u, v)),
            "tower",
        )
    # pins: the unit's outer profile (flush wall z1-9, 45 deg roof, flat top), solid K or W, 8 mm deep like the units
    prof = [
        (uy0, Z_K0),
        (uy0 + UD, Z_K0),
        (uy0 + UD, Z_TOP),
        (uy0 + 4, Z_TOP),
        (uy0, Z_RF),
    ]
    for j, (ox, pw, c) in enumerate(OFF_PINS):
        px = RX0 + ox
        PIN_X0[(pid, j)] = px
        add(
            f"Pin {pid}{j:02d} {NAME[c]}",
            c,
            prism(prof, px, px + pw, lambda u, v, w: (w, u, v)),
        )

# wedge strip (piece C): C | M | Y | W, tiles bare/0.2/0.4/0.8/1.6, 6 x 16 mm, base 1.2 mm half W (back) / half K (front)
TILE, SD, SBASE = 6.0, 16.0, 1.2
STEPS = [0, 0.2, 0.4, 0.8, 1.6]
SW = 4 * 5 * TILE  # 120 mm
SX0, SY0 = (256 - SW) / 2, 64.0
add("Strip base K (front)", K, box(SX0, SY0, 0, SX0 + SW, SY0 + SD / 2, SBASE))
add("Strip base W (back)", W, box(SX0, SY0 + SD / 2, 0, SX0 + SW, SY0 + SD, SBASE))
for f, sl in enumerate((C, M, Y, W)):
    for t_i, t in enumerate(STEPS):
        if t:
            add(
                f"Wedge {NAME[sl]} {t:.1f}mm",
                sl,
                box(
                    SX0 + (f * 5 + t_i) * TILE,
                    SY0,
                    SBASE,
                    SX0 + (f * 5 + t_i + 1) * TILE,
                    SY0 + SD,
                    SBASE + t,
                ),
            )
LADDER_RESERVED = (
    SX0,
    84.0,
    SX0 + 160,
    100.0,
)  # free area for the optional photometric ladder (not printed; the strip's second row position)
TOWER_XY = (98.0, 120.0)  # prime tower corner (60 wide), clear of everything above

# ---------------------------------------------------------------- 3mf writing
zin = zipfile.ZipFile(TPL)
keep = {
    n: zin.read(n)
    for n in zin.namelist()
    if not n.endswith("/")
    and (n.startswith("Metadata/") or n in ("[Content_Types].xml", "_rels/.rels"))
}
for drop in ("Metadata/model_settings.config",):
    keep.pop(drop)
ps = json.loads(keep["Metadata/project_settings.config"])
N = len(ps["filament_colour"])


def hexmix(rec):
    t = sum(rec.values())
    rgb = [
        sum(int(PHYS_HEX[s][1 + 2 * c : 3 + 2 * c], 16) * p for s, p in rec.items()) / t
        for c in range(3)
    ]
    return "#%02X%02X%02X" % tuple(round(v) for v in rgb)


for j in range(5, N):  # clear the template's recipes, then write ours
    ps["filament_is_mixed"][j] = "0"
    ps["filament_mixed_components"][j] = ""
    ps["filament_mixed_sublayer_ratios"][j] = ""
for k, (lab, rec) in enumerate(mixed):
    j = 5 + k
    pairs = sorted(rec.items())
    ps["filament_is_mixed"][j] = "1"
    ps["filament_mixed_components"][j] = ",".join(str(s) for s, _ in pairs)
    ps["filament_mixed_sublayer_ratios"][j] = ",".join(
        "%.4f" % (p / 100) for _, p in pairs
    )
    ps["filament_colour"][j] = hexmix(rec)
    if "filament_multi_colour" in ps:
        ps["filament_multi_colour"][j] = hexmix(rec)
ps["enable_mixed_color_sublayer"] = "1"


def resize_filaments(ps, n, N):
    """Keep only the first N of the template's n filament slots in every per-filament setting (so a plate whose
    parts use 5 physical + M mixed slots has exactly 5 + M entries, never the template's unused tail).
    Mirrors buildProjectSettings in app/src/lib/threemf/export.ts for N <= n."""
    out = {}
    for k, v in ps.items():
        if not isinstance(v, list) or len(v) < n:
            out[k] = v
        elif k == "flush_volumes_matrix" and len(v) == n * n:
            out[k] = [v[i * n + j] for i in range(N) for j in range(N)]
        elif (
            k in ("different_settings_to_system", "inherits_group") and len(v) == n + 2
        ):
            out[k] = v[: 1 + N] + v[1 + n :]
        elif k == "filament_self_index":
            b = len(v) // n
            out[k] = [str(i + 1) for i in range(N) for _ in range(b)]
        elif (
            v
            and all(
                isinstance(x, str)
                and re.match(r"^[A-Za-z_]+:[-\d.,]+$", x)
                and len(x.split(":")[1].split(",")) == n
                for x in v
            )
            and k.startswith("filament_")
        ):
            out[k] = [
                x.split(":")[0] + ":" + ",".join(x.split(":")[1].split(",")[:N])
                for x in v
            ]
        elif len(v) % n == 0:
            b = len(v) // n
            out[k] = v[: N * b]
        else:
            out[k] = v
    return out


ps = resize_filaments(ps, N, 5 + len(mixed))
assert len(ps["filament_colour"]) == 5 + len(mixed)
ps["enable_prime_tower"] = "1"
for k in ("flush_into_infill", "flush_into_objects", "flush_into_support"):
    ps[k] = "0"  # test prints never flush purge into infill, objects or support
ps["sparse_infill_density"] = "100%"
ps["wipe_tower_x"] = ["%g" % TOWER_XY[0]]
ps["wipe_tower_y"] = ["%g" % TOWER_XY[1]]
keep["Metadata/project_settings.config"] = json.dumps(ps, indent=4).encode()

NS = 'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p"'


def weld(V, F):
    m, nv, nf = {}, [], []
    for a, b, c in F:
        t = []
        for i in (a, b, c):
            key = tuple(round(x, 4) for x in V[i])
            if key not in m:
                m[key] = len(nv)
                nv.append(key)
            t.append(m[key])
        nf.append(tuple(t))
    return nv, nf


sub = f'<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" {NS}>\n <metadata name="BambuStudio:3mfVersion">1</metadata>\n <resources>\n'
pm, comps = "", ""
SH = (
    '      <metadata key="top_shell_layers" value="20"/>\n      <metadata key="bottom_shell_layers" value="20"/>\n' '      <metadata key="sparse_infill_density" value="100%"/>\n      <metadata key="sparse_infill_pattern" value="zig-zag"/>\n'
)  # solid parts: 100% infill, set per part
TW = (
    '      <metadata key="wall_loops" value="3"/>\n      <metadata key="sparse_infill_density" value="0%"/>\n'
    '      <metadata key="top_shell_layers" value="5"/>\n      <metadata key="bottom_shell_layers" value="5"/>\n'
)
for i, (nm, slot, V, F, kind) in enumerate(PARTS):
    pid = 101 + i
    V, F = weld(V, F)
    sub += (
        f'  <object id="{pid}" type="model">\n   <mesh>\n    <vertices>\n'
        + "".join(f'     <vertex x="{x:g}" y="{y:g}" z="{z:g}"/>\n' for x, y, z in V)
        + "    </vertices>\n    <triangles>\n"
        + "".join(f'     <triangle v1="{a}" v2="{b}" v3="{c}"/>\n' for a, b, c in F)
        + "    </triangles>\n   </mesh>\n  </object>\n"
    )
    pm += (
        f'    <part id="{pid}" subtype="normal_part">\n      <metadata key="name" value="{nm}"/>\n      <metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>\n'
        f'      <metadata key="extruder" value="{slot}"/>\n'
        + (TW if kind == "tower" else SH)
        + f'      <mesh_stat face_count="{len(F)}" edges_fixed="0" degenerate_facets="0" facets_removed="0" facets_reversed="0" backwards_edges="0"/>\n    </part>\n'
    )
    comps += f'    <component p:path="/3D/Objects/object_100.model" objectid="{pid}" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>\n'
sub += " </resources>\n <build/>\n</model>\n"
main = (
    f'<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" {NS}>\n <metadata name="Application">BambuStudio-02.09.02.62</metadata>\n <metadata name="BambuStudio:3mfVersion">1</metadata>\n <resources>\n'
    f'  <object id="100" type="model">\n   <components>\n{comps}   </components>\n  </object>\n </resources>\n <build>\n  <item objectid="100" transform="1 0 0 0 1 0 0 0 1 0 0 0" printable="1"/>\n </build>\n</model>\n'
)
rels = (
    '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n'
    ' <Relationship Target="/3D/Objects/object_100.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>\n</Relationships>'
)
ms = (
    '<?xml version="1.0" encoding="UTF-8"?>\n<config>\n  <object id="100">\n    <metadata key="name" value="P3C calibration plate v3"/>\n    <metadata key="extruder" value="5"/>\n'
    '    <metadata key="layer_height" value="0.2"/>\n    <metadata key="top_shell_layers" value="20"/>\n    <metadata key="bottom_shell_layers" value="20"/>\n'
    '    <metadata key="top_shell_thickness" value="0"/>\n    <metadata key="bottom_shell_thickness" value="0"/>\n'
    '    <metadata key="sparse_infill_density" value="100%"/>\n    <metadata key="sparse_infill_pattern" value="zig-zag"/>\n'
    + pm
    + "  </object>\n"
    '  <plate>\n    <metadata key="plater_id" value="1"/>\n    <metadata key="plater_name" value=""/>\n    <metadata key="locked" value="false"/>\n    <metadata key="filament_map_mode" value="Auto For Flush"/>\n'
    '    <model_instance>\n      <metadata key="object_id" value="100"/>\n      <metadata key="instance_id" value="0"/>\n      <metadata key="identify_id" value="900"/>\n    </model_instance>\n  </plate>\n'
    '  <assemble>\n   <assemble_item object_id="100" instance_id="0" transform="1 0 0 0 1 0 0 0 1 0 0 0" offset="0 0 0" />\n  </assemble>\n</config>\n'
)
os.makedirs(OUTDIR, exist_ok=True)
with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("[Content_Types].xml", keep.pop("[Content_Types].xml"))
    z.writestr("_rels/.rels", keep.pop("_rels/.rels"))
    z.writestr("3D/3dmodel.model", main)
    z.writestr("3D/_rels/3dmodel.model.rels", rels)
    z.writestr("3D/Objects/object_100.model", sub)
    z.writestr("Metadata/model_settings.config", ms)
    for k, v in keep.items():
        z.writestr(k, v)
xs = [v[0] for p in PARTS for v in p[2]]
ys = [v[1] for p in PARTS for v in p[2]]
zs = [v[2] for p in PARTS for v in p[2]]
print("wrote", OUT, "parts", len(PARTS), "mixed slots", len(mixed))
print(
    "extent x %.2f..%.2f y %.2f..%.2f z %.2f..%.2f"
    % (min(xs), max(xs), min(ys), max(ys), min(zs), max(zs))
)
print(
    "piece bases",
    [(round(b[2] - b[0], 2), round(b[3] - b[1], 2)) for b in PIECE_BASES],
    "; strip",
    SW,
    "x",
    SD,
    "at",
    (SX0, SY0),
    "; ladder area",
    LADDER_RESERVED,
    "; tower corner",
    TOWER_XY,
)

if os.environ.get("FIXTURE_JSON"):  # parity fixture for app/tests/fixtures/calplate_v3_parts.json

    def bb(V):
        return [
            [round(min(v[k] for v in V), 4) for k in range(3)],
            [round(max(v[k] for v in V), 4) for k in range(3)],
        ]

    json.dump(
        {
            "generator": "calplate_v3_make.py",
            "towerXY": list(TOWER_XY),
            "parts": [
                {
                    "name": nm,
                    "slot": slot,
                    "kind": kind,
                    "min": bb(V)[0],
                    "max": bb(V)[1],
                    "faces": len(F),
                }
                for nm, slot, V, F, kind in PARTS
            ],
            "mixed": [
                {
                    "slot": 6 + k,
                    "label": lab,
                    "components": ",".join(str(x) for x, _ in sorted(rec.items())),
                    "ratios": ",".join(
                        "%.4f" % (p / 100) for _, p in sorted(rec.items())
                    ),
                }
                for k, (lab, rec) in enumerate(mixed)
            ],
        },
        open(os.environ["FIXTURE_JSON"], "w"),
        indent=2,
    )
