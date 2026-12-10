# P3C test print T1: how is the space under a top shell modelled (planar cavity, atomic mix or enclosure)?
# One piece, two short rows on one plain rounded-rectangle K base, K and W reference pads in every row.
# Design: project/test-prints/T1/legend.md; pre-registration: project/test-prints/T1/preregistration.md.
# Run from the repo root (needs the LFS file project/calibration/P3C translucent black test v2.3mf):
#   python3 project/test-prints/T1/t1_make.py [outdir]
# Same 3MF patterns as lateral_coupon_make.py (P3C template, one object with parts at 0.2 mm, flush off, 100%
# solid parts); the cap units keep the default "0.20mm CMYK" process (3 walls, 5% gyroid, top 5, bottom 3).
import json
import math
import os
import re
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
import lateral_coupon_make as LM  # prism, weld, resize_filaments, NS (its OUTDIR default is unused here)

OUTDIR = sys.argv[1] if len(sys.argv) > 1 else "project/test-prints/T1"
TPL = "project/calibration/P3C translucent black test v2.3mf"
OUT = "P3C test print T1 (space under a top shell).3mf"

# ---------------------------------------------------------------- slots and geometry (mm)
C, M, Y, K, W = 1, 2, 3, 4, 5
M30W70 = 6  # the one mixed slot: M 30 %, W 70 % (Bambu slot 6)
PHYS_HEX = {C: "#0086D6", M: "#EC008C", Y: "#F4EE2A", K: "#000000", W: "#FFFFFF"}
LAYER = 0.2
BASE_Z = 1.0  # K base
TOP_SHELL, BOTTOM_SHELL = 5, 3  # layers: cap 1.0 mm, bottom shell 0.6 mm
CAP_Z, BOTTOM_Z = TOP_SHELL * LAYER, BOTTOM_SHELL * LAYER
UW = UD = 14.0  # unit footprint
GAP = 2.0
ROW_GAP = 16.0  # a unit 20.6 mm tall must not shade the other row
TALL_GAP = 11.0  # extra space before the tall unit (13 mm clear of the W pad beside it)
MARGIN = 4.0
CAV_DEFAULT, CAV_LOW, CAV_HIGH = (
    10.0,
    6.0,
    18.0,
)  # cavity heights (shell underside to bottom shell top)
PAD_H = 5.0  # K and W pads: z 1 to 6 (a tile top is also z 6)
BLOCK_H = 4.0  # K|W blocks under a tile: z 1 to 5, tile z 5 to 6
TILE_W = 20.0  # two 10 mm halves
CORNER_R = 4.0
CENTRE = (128.0, 128.0)
TOWER_XY = (20.0, 20.0)  # prime tower corner, clear of the piece (piece y >= 106)


def cap_box_z1(cav):
    return BASE_Z + BOTTOM_Z + cav + CAP_Z


# Rows left to right. Each item: (kind, label, slot(s), width, cavity or None)
ROWS = [
    [
        ("pad", "K pad", K, UW, None),
        ("cap", "cap Y", Y, UW, CAV_DEFAULT),
        ("cap", "cap C", C, UW, CAV_DEFAULT),
        ("cap", "cap M30W70", M30W70, UW, CAV_DEFAULT),
        ("cap", "cap Y cavity 6", Y, UW, CAV_LOW),
        ("pad", "W pad", W, UW, None),
        ("cap", "cap Y cavity 18", Y, UW, CAV_HIGH),
    ],
    [
        ("pad", "K pad", K, UW, None),
        ("swap", "swap Y cap over C", (C, Y), UW, CAV_DEFAULT),
        ("tile", "tile Y over K|W", Y, TILE_W, None),
        ("tile", "tile C over K|W", C, TILE_W, None),
        ("tile", "tile M30W70 over K|W", M30W70, TILE_W, None),
        ("pad", "W pad", W, UW, None),
    ],
]


def row_width(row):
    return (
        sum(it[3] for it in row)
        + GAP * (len(row) - 1)
        + sum(TALL_GAP for it in row if it[4] == CAV_HIGH)
    )


def rounded_rect(x0, y0, x1, y1, r, seg=8):
    pts = []
    for cx, cy, a0 in (
        (x1 - r, y0 + r, -90),
        (x1 - r, y1 - r, 0),
        (x0 + r, y1 - r, 90),
        (x0 + r, y0 + r, 180),
    ):
        for s in range(seg + 1):
            a = math.radians(a0 + 90.0 * s / seg)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def build():
    """PARTS [(name, slot, V, F, kind)], layout rows for the legend."""
    PARTS, layout = [], []
    content_w = max(row_width(r) for r in ROWS)
    content_d = len(ROWS) * UD + (len(ROWS) - 1) * ROW_GAP
    bw, bd = content_w + 2 * MARGIN, content_d + 2 * MARGIN
    bx0, by0 = CENTRE[0] - bw / 2, CENTRE[1] - bd / 2
    PARTS.append(
        (
            "base K",
            K,
            *LM.prism(
                rounded_rect(bx0, by0, bx0 + bw, by0 + bd, CORNER_R),
                0.0,
                BASE_Z,
                lambda u, v, w: (u, v, w),
            ),
            "solid",
        )
    )
    for ri, row in enumerate(ROWS):
        y0 = by0 + MARGIN + ri * (UD + ROW_GAP)
        x = CENTRE[0] - row_width(row) / 2
        for kind, label, slot, w, cav in row:
            x1 = x + w
            rec = {
                "row": ri,
                "label": label,
                "x0": x,
                "x1": x1,
                "y0": y0,
                "y1": y0 + UD,
            }
            if kind == "pad":
                PARTS.append(
                    (
                        label,
                        slot,
                        *LM.box(x, y0, BASE_Z, x1, y0 + UD, BASE_Z + PAD_H),
                        "solid",
                    )
                )
                rec.update(slot=slot, z1=BASE_Z + PAD_H)
            elif kind == "cap":
                z1 = cap_box_z1(cav)
                PARTS.append(
                    (label, slot, *LM.box(x, y0, BASE_Z, x1, y0 + UD, z1), "unit")
                )
                rec.update(slot=slot, cap=slot, cavity=cav, z1=z1)
            elif kind == "swap":
                # Y cap over C walls and infill: a C box up to the cap, and the 1 mm Y cap as its own part. A painted
                # top slices as a funnel (Y area 13, 27, 40, 57 % of the face in the four layers below the top one),
                # not as a 5-layer cap: see docs/bambu-studio-notes.md (Dec 10).
                z1 = cap_box_z1(cav)
                PARTS.append(
                    (
                        label + " body",
                        slot[0],
                        *LM.box(x, y0, BASE_Z, x1, y0 + UD, z1 - CAP_Z),
                        "unit",
                    )
                )
                PARTS.append(
                    (
                        label + " cap",
                        slot[1],
                        *LM.box(x, y0, z1 - CAP_Z, x1, y0 + UD, z1),
                        "solid",
                    )
                )
                rec.update(slot=slot[0], cap=slot[1], cavity=cav, z1=z1)
            else:  # tile over a K|W split block
                xm = x + w / 2
                zb = BASE_Z + BLOCK_H
                PARTS.append(
                    (
                        label + " block K",
                        K,
                        *LM.box(x, y0, BASE_Z, xm, y0 + UD, zb),
                        "solid",
                    )
                )
                PARTS.append(
                    (
                        label + " block W",
                        W,
                        *LM.box(xm, y0, BASE_Z, x1, y0 + UD, zb),
                        "solid",
                    )
                )
                PARTS.append(
                    (
                        label + " tile",
                        slot,
                        *LM.box(x, y0, zb, x1, y0 + UD, zb + CAP_Z),
                        "solid",
                    )
                )
                rec.update(slot=slot, xsplit=xm, z1=zb + CAP_Z)
            layout.append(rec)
            x = x1 + GAP
            if (
                kind == "pad"
                and row[-1][4] == CAV_HIGH
                and label == "W pad"
                and ri == 0
            ):
                x += TALL_GAP
    return PARTS, layout, (bx0, by0, bx0 + bw, by0 + bd)


UNIT = (
    '      <metadata key="wall_loops" value="3"/>\n'
    '      <metadata key="top_shell_layers" value="5"/>\n      <metadata key="bottom_shell_layers" value="3"/>\n'
    '      <metadata key="sparse_infill_density" value="5%"/>\n      <metadata key="sparse_infill_pattern" value="gyroid"/>\n'
)
UNIT_NOTOP = UNIT.replace(
    '"top_shell_layers" value="5"', '"top_shell_layers" value="0"'
)
SOLID = (
    '      <metadata key="top_shell_layers" value="20"/>\n      <metadata key="bottom_shell_layers" value="20"/>\n'
    '      <metadata key="sparse_infill_density" value="100%"/>\n      <metadata key="sparse_infill_pattern" value="zig-zag"/>\n'
)


def main():
    PARTS, layout, base = build()
    write(PARTS, layout, base, OUTDIR, OUT)


def write(PARTS, layout, base, OUTDIR, OUT):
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
    j = M30W70 - 1
    ps["filament_is_mixed"][j] = "1"
    ps["filament_mixed_components"][j] = f"{M},{W}"
    ps["filament_mixed_sublayer_ratios"][j] = "0.3000,0.7000"
    rgb = [
        round(
            (
                int(PHYS_HEX[M][1 + 2 * c : 3 + 2 * c], 16) * 30
                + int(PHYS_HEX[W][1 + 2 * c : 3 + 2 * c], 16) * 70
            )
            / 100
        )
        for c in range(3)
    ]
    hexmix = "#%02X%02X%02X" % tuple(rgb)
    ps["filament_colour"][j] = hexmix
    if "filament_multi_colour" in ps:
        ps["filament_multi_colour"][j] = hexmix
    ps["enable_mixed_color_sublayer"] = "1"
    ps = LM.resize_filaments(ps, n0, 6)
    assert len(ps["filament_colour"]) == 6
    ps["enable_prime_tower"] = "1"
    for k in ("flush_into_infill", "flush_into_objects", "flush_into_support"):
        ps[k] = "0"
    # default "0.20mm CMYK": 3 walls, 5% infill, top 5, bottom 3 (global); solid parts override per part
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
        tri = "".join(f'     <triangle v1="{a}" v2="{b}" v3="{c}"/>\n' for a, b, c in F)
        sub += (
            f'  <object id="{pid}" type="model">\n   <mesh>\n    <vertices>\n'
            + "".join(
                f'     <vertex x="{x:g}" y="{y:g}" z="{z:g}"/>\n' for x, y, z in V
            )
            + "    </vertices>\n    <triangles>\n"
            + tri
            + "    </triangles>\n   </mesh>\n  </object>\n"
        )
        pm += (
            f'    <part id="{pid}" subtype="normal_part">\n      <metadata key="name" value="{nm}"/>\n      <metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>\n'
            f'      <metadata key="extruder" value="{slot}"/>\n'
            + (UNIT if kind == "unit" else UNIT_NOTOP if kind == "unitnotop" else SOLID)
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
        '<?xml version="1.0" encoding="UTF-8"?>\n<config>\n  <object id="100">\n    <metadata key="name" value="P3C test print T1"/>\n    <metadata key="extruder" value="1"/>\n'
        '    <metadata key="layer_height" value="0.2"/>\n' + pm
        + "  </object>\n"
        '  <plate>\n    <metadata key="plater_id" value="1"/>\n    <metadata key="plater_name" value=""/>\n    <metadata key="locked" value="false"/>\n    <metadata key="filament_map_mode" value="Auto For Flush"/>\n'
        '    <model_instance>\n      <metadata key="object_id" value="100"/>\n      <metadata key="instance_id" value="0"/>\n      <metadata key="identify_id" value="900"/>\n    </model_instance>\n  </plate>\n'
        '  <assemble>\n   <assemble_item object_id="100" instance_id="0" transform="1 0 0 0 1 0 0 0 1 0 0 0" offset="0 0 0" />\n  </assemble>\n</config>\n'
    )
    os.makedirs(OUTDIR, exist_ok=True)
    out = os.path.join(OUTDIR, OUT)
    # fixed timestamps so the file is reproducible byte for byte
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:

        def put(name, data):
            zi = zipfile.ZipInfo(name, (2026, 12, 10, 0, 0, 0))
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
        {"base": base, "units": layout},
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
    print("  base %.1f x %.1f" % (base[2] - base[0], base[3] - base[1]))


if __name__ == "__main__":
    main()
