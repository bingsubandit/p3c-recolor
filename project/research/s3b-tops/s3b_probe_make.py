# Stage 3B sliced-layer probe (no print): one ramp profile per unit with a vertical wall, a 20 degree slope,
# a flat top and a 45 degree slope, under the default "0.20mm CMYK" process (3 walls arachne, 5 % gyroid,
# top 5 / bottom 3, sub-layers on). Units compare how the current export expresses a mixed colour
# (whole volume in a mixed slot, painted surface over a body) with two slicer-native top constructions
# (a modifier slab under every up-facing face, with and without a white backer slab below it).
# Design and findings: project/research/s3b-tops-design-2026-12-17.md. Run from the repo root (needs the LFS file
# project/calibration/P3C translucent black test v2.3mf):  python3 project/research/s3b-tops/s3b_probe_make.py OUTDIR
import json
import math
import os
import sys
import zipfile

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
import lateral_coupon_make as LM  # prism, weld, resize_filaments, NS

OUTDIR = sys.argv[1] if len(sys.argv) > 1 else "/tmp/s3b"
TPL = "project/calibration/P3C translucent black test v2.3mf"
OUT = "s3b probe.3mf"
C, M, Y, K, W = 1, 2, 3, 4, 5
PHYS_HEX = {C: "#0086D6", M: "#EC008C", Y: "#F4EE2A", K: "#000000", W: "#FFFFFF"}
# mixed slots: (slot, components, ratios)
MIXED = [(6, (C, Y), (0.5, 0.5)), (7, (M, W), (0.3, 0.7)), (8, (C, K), (0.85, 0.15))]
# ramp profile (x, z) in mm: left wall 4 mm, 20 degree slope up to 10 mm, 12 mm flat top, 45 degree slope down
H0, H1, TOPW = 4.0, 10.0, 12.0
X1 = (H1 - H0) / math.tan(math.radians(20))
X2 = X1 + TOPW
L = X2 + (H1 - H0)  # 45 degrees
D = 14.0  # depth in y
GAP = 6.0
SLAB, BACKER = (
    1.0,
    2.0,
)  # modifier slab depth below the surface, white backer below it (vertical mm)
INSET = 1.26  # 3 loops of 0.42: keep the walls outside an inset modifier

PROFILE = [(0, 0), (L, 0), (L, H0), (X2, H1), (X1, H1), (0, H0)]
TOPLINE = [(0, H0), (X1, H1), (X2, H1), (L, H0)]


def ztop(x):
    for (xa, za), (xb, zb) in zip(TOPLINE, TOPLINE[1:]):
        if xa - 1e-9 <= x <= xb + 1e-9:
            return za + (zb - za) * (x - xa) / (xb - xa)
    raise ValueError(x)


def band(d0, d1, inset, xmax=None):
    """Polygon (x, z) between d0 and d1 below the top line (vertical distance), optionally clipped in x."""
    xa, xb = (inset, L - inset) if inset else (0.0, L)
    if xmax is not None:
        xb = min(xb, xmax)
    xs = [xa] + [x for x, _ in TOPLINE if xa < x < xb] + [xb]
    e = (
        0.15 if d0 == 0 else 0.0
    )  # a slab that starts at the surface pokes 0.15 mm out of it
    return [(x, ztop(x) + e - d0) for x in xs] + [
        (x, ztop(x) - d1) for x in reversed(xs)
    ]


def ramp(poly, x0, y0, y1):
    return LM.prism(poly, y0, y1, lambda u, v, w: (x0 + u, w, v))


# units: (label, body slot, paint (slot, max face angle to horizontal) or slot or None,
#         modifiers [(slot, d0, d1, inset[, xmax])]); a 'box' label suffix makes a hollow unit (closed void, 1.2 mm lid)
UNITS = [
    ("U1 volume C50Y50", 6, None, []),
    ("U2 volume M30W70", 7, None, []),
    ("U3 volume C85K15", 8, None, []),
    ("U4 W body painted C50Y50", W, 6, []),
    ("U5 C body painted M30W70", C, 7, []),
    (
        "U6 C50Y50 body, M30W70 slab, W backer",
        6,
        None,
        [(7, 0, SLAB, 0), (W, SLAB, SLAB + BACKER, 0)],
    ),
    (
        "U7 as U6, inset from walls",
        6,
        None,
        [(7, 0, SLAB, INSET), (W, SLAB, SLAB + BACKER, INSET)],
    ),
    ("U8 C50Y50 body, faces under 30 deg painted M30W70", 6, (7, 30), []),
    (
        "U9 as U7, faces under 30 deg only",
        6,
        None,
        [(7, 0, SLAB, INSET, X2), (W, SLAB, SLAB + BACKER, INSET, X2)],
    ),
    (
        "U10 as U9, hollow, lid 1.2 mm box",
        6,
        None,
        [(7, 0, SLAB, INSET, X2), (W, SLAB, SLAB + BACKER, INSET, X2)],
    ),
]
LID, SIDE = 1.2, 1.26  # hollow unit: lid thickness under the top line, side walls


def build():
    parts, layout = [], []
    per_row = 4
    for i, (label, body, paint, mods) in enumerate(UNITS):
        r, c = divmod(i, per_row)
        x0 = 70 + c * (L + GAP)
        y0 = 100 + r * (D + 16)
        V, F = ramp(PROFILE, x0, y0, y0 + D)
        if label.endswith("box"):
            # closed void: the profile shrunk by SIDE at the ends and LID under the top line, inner faces reversed
            inner = [(SIDE, 0.6), (L - SIDE, 0.6)] + [
                (x, ztop(x) - LID) for x in (L - SIDE, X2, X1, SIDE)
            ]
            iV, iF = ramp(inner, x0, y0 + SIDE, y0 + D - SIDE)
            n = len(V)
            V = V + iV
            F = F + [(n + a, n + c, n + b) for a, b, c in iF]
        parts.append((label, body, V, F, "unit", paint))
        for mod in mods:
            s, d0, d1, inset = mod[:4]
            xmax = mod[4] if len(mod) > 4 else None
            yi = inset if inset else 0.0
            mV, mF = ramp(
                band(d0, d1, inset, xmax), x0, y0 - 0.15 + yi, y0 + D + 0.15 - yi
            )
            parts.append(
                (f"{label} modifier slot {s} {d0}-{d1} mm", s, mV, mF, "modifier", None)
            )
        layout.append(
            dict(
                label=label,
                x0=x0,
                y0=y0,
                y1=y0 + D,
                body=body,
                paint=paint,
                mods=mods,
                faces=dict(
                    slope20=[x0, x0 + X1],
                    top=[x0 + X1, x0 + X2],
                    slope45=[x0 + X2, x0 + L],
                    front_wall_y=y0,
                    height=[H0, H1],
                ),
            )
        )
    return parts, layout


UNIT = (
    '      <metadata key="wall_loops" value="3"/>\n'
    '      <metadata key="top_shell_layers" value="5"/>\n      <metadata key="bottom_shell_layers" value="3"/>\n'
    '      <metadata key="sparse_infill_density" value="5%"/>\n      <metadata key="sparse_infill_pattern" value="gyroid"/>\n'
)


def paint_code(slot):
    # Bambu whole-triangle state (app/src/lib/threemf/paint.ts encodePaint): 1 -> "4", 2 -> "8", s >= 3 -> hex(s-3) "C"
    if slot == 1:
        return "4"
    if slot == 2:
        return "8"
    assert 3 <= slot <= 17
    return "0123456789ABCDEF"[slot - 3] + "C"


def write(parts, layout):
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
    for j in range(5, n0):
        ps["filament_is_mixed"][j] = "0"
        ps["filament_mixed_components"][j] = ""
        ps["filament_mixed_sublayer_ratios"][j] = ""
    for slot, comps, ratios in MIXED:
        j = slot - 1
        ps["filament_is_mixed"][j] = "1"
        ps["filament_mixed_components"][j] = ",".join(str(c) for c in comps)
        ps["filament_mixed_sublayer_ratios"][j] = ",".join("%.4f" % r for r in ratios)
        rgb = [
            round(
                sum(
                    int(PHYS_HEX[c][1 + 2 * k : 3 + 2 * k], 16) * r
                    for c, r in zip(comps, ratios)
                )
            )
            for k in range(3)
        ]
        ps["filament_colour"][j] = "#%02X%02X%02X" % tuple(rgb)
        if "filament_multi_colour" in ps:
            ps["filament_multi_colour"][j] = ps["filament_colour"][j]
    ps["enable_mixed_color_sublayer"] = "1"
    ps = LM.resize_filaments(ps, n0, 5 + len(MIXED))
    ps["enable_prime_tower"] = "1"
    for k in ("flush_into_infill", "flush_into_objects", "flush_into_support"):
        ps[k] = "0"
    ps["wall_loops"], ps["sparse_infill_density"] = "3", "5%"
    ps["top_shell_layers"], ps["bottom_shell_layers"] = "5", "3"
    ps["wipe_tower_x"], ps["wipe_tower_y"] = ["20"], ["20"]
    keep["Metadata/project_settings.config"] = json.dumps(ps, indent=4).encode()

    objs, comps, cfg = "", "", ""
    for i, (nm, slot, V, F, kind, paint) in enumerate(parts):
        pid = 101 + i
        V, F = LM.weld(V, F)
        if isinstance(paint, tuple):
            ps_, amax = paint

            def pa_of(a, b, c):
                (ax, ay, az), (bx, by, bz), (cx, cy, cz) = V[a], V[b], V[c]
                ux, uy, uz, vx, vy, vz = (
                    bx - ax,
                    by - ay,
                    bz - az,
                    cx - ax,
                    cy - ay,
                    cz - az,
                )
                nx, ny, nz = uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx
                ang = math.degrees(
                    math.acos(
                        max(-1, min(1, nz / math.sqrt(nx * nx + ny * ny + nz * nz)))
                    )
                )
                return f' paint_color="{paint_code(ps_)}"' if ang < amax - 1e-6 else ""
        else:

            def pa_of(a, b, c, _p=paint):
                return f' paint_color="{paint_code(_p)}"' if _p else ""

        objs += (
            f'  <object id="{pid}" type="model">\n   <mesh>\n    <vertices>\n'
            + "".join(
                f'     <vertex x="{x:g}" y="{y:g}" z="{z:g}"/>\n' for x, y, z in V
            )
            + "    </vertices>\n    <triangles>\n"
            + "".join(
                f'     <triangle v1="{a}" v2="{b}" v3="{c}"{pa_of(a, b, c)}/>\n'
                for a, b, c in F
            )
            + "    </triangles>\n   </mesh>\n  </object>\n"
        )
        sub = "modifier_part" if kind == "modifier" else "normal_part"
        cfg += (
            f'    <part id="{pid}" subtype="{sub}">\n      <metadata key="name" value="{nm}"/>\n'
            '      <metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>\n'
            f'      <metadata key="extruder" value="{slot}"/>\n'
            + (UNIT if kind == "unit" else "")
            + f'      <mesh_stat face_count="{len(F)}" edges_fixed="0" degenerate_facets="0" facets_removed="0" facets_reversed="0" backwards_edges="0"/>\n    </part>\n'
        )
        comps += f'    <component p:path="/3D/Objects/object_100.model" objectid="{pid}" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>\n'
    sub = (
        f'<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" {LM.NS}>\n'
        ' <metadata name="BambuStudio:3mfVersion">1</metadata>\n <resources>\n' + objs
        + " </resources>\n <build/>\n</model>\n"
    )
    main_model = (
        f'<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" {LM.NS}>\n'
        ' <metadata name="Application">BambuStudio-02.09.02.62</metadata>\n <metadata name="BambuStudio:3mfVersion">1</metadata>\n <resources>\n'
        f'  <object id="100" type="model">\n   <components>\n{comps}   </components>\n  </object>\n </resources>\n'
        ' <build>\n  <item objectid="100" transform="1 0 0 0 1 0 0 0 1 0 0 0" printable="1"/>\n </build>\n</model>\n'
    )
    rels = (
        '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n'
        ' <Relationship Target="/3D/Objects/object_100.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>\n</Relationships>'
    )
    ms = (
        '<?xml version="1.0" encoding="UTF-8"?>\n<config>\n  <object id="100">\n    <metadata key="name" value="s3b probe"/>\n'
        '    <metadata key="extruder" value="1"/>\n    <metadata key="layer_height" value="0.2"/>\n'
        + cfg
        + "  </object>\n"
        '  <plate>\n    <metadata key="plater_id" value="1"/>\n    <metadata key="plater_name" value=""/>\n    <metadata key="locked" value="false"/>\n'
        '    <metadata key="filament_map_mode" value="Auto For Flush"/>\n    <model_instance>\n      <metadata key="object_id" value="100"/>\n'
        '      <metadata key="instance_id" value="0"/>\n      <metadata key="identify_id" value="900"/>\n    </model_instance>\n  </plate>\n'
        '  <assemble>\n   <assemble_item object_id="100" instance_id="0" transform="1 0 0 0 1 0 0 0 1 0 0 0" offset="0 0 0" />\n  </assemble>\n</config>\n'
    )
    os.makedirs(OUTDIR, exist_ok=True)
    out = os.path.join(OUTDIR, OUT)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:

        def put(name, data):
            zi = zipfile.ZipInfo(name, (2026, 12, 17, 0, 0, 0))
            zi.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(zi, data)

        put("[Content_Types].xml", keep.pop("[Content_Types].xml"))
        put("_rels/.rels", keep.pop("_rels/.rels"))
        put("3D/3dmodel.model", main_model)
        put("3D/_rels/3dmodel.model.rels", rels)
        put("3D/Objects/object_100.model", sub)
        put("Metadata/model_settings.config", ms)
        for k, v in sorted(keep.items()):
            put(k, v)
    json.dump(
        {"units": layout, "profile": PROFILE, "mixed": MIXED},
        open(os.path.join(OUTDIR, "layout.json"), "w"),
        indent=1,
    )
    print("wrote", out, "parts", len(parts), "unit length %.2f" % L)


if __name__ == "__main__":
    write(*build())
