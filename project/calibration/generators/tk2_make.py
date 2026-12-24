# TK test v2: one row of flat-topped nubs (each its own part and filament) + the top-down TK wedge.
import math, zipfile, re

SP = "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad"
SRC = SP + "/tkprint/final.3mf"
OUT = SP + "/tk2/tk2.3mf"
zin = zipfile.ZipFile(SRC)
keep = {
    n: zin.read(n)
    for n in zin.namelist()
    if n.startswith("Metadata/")
    and n != "Metadata/model_settings.config"
    or n in ("[Content_Types].xml", "_rels/.rels")
}


def box(x0, y0, z0, x1, y1, z1):
    V = [(x, y, z) for z in (z0, z1) for y in (y0, y1) for x in (x0, x1)]
    F = [
        (0, 2, 1),
        (1, 2, 3),
        (4, 5, 6),
        (5, 7, 6),
        (0, 1, 4),
        (1, 5, 4),
        (2, 6, 3),
        (3, 6, 7),
        (0, 4, 2),
        (2, 4, 6),
        (1, 3, 5),
        (3, 7, 5),
    ]
    return V, F


TILE, STRIPW, BASE = 10.0, 4.0, 1.2
STEPS = [0, 0.2, 0.4, 0.6, 0.8, 1.2, 1.6, 2.4, 3.2, 4.8]
BACK = [("Y", 3), ("M", 2), ("C", 1), ("W", 5)]  # front to back
L = TILE * len(STEPS)
DEPTH = STRIPW * len(BACK)
wparts = [
    (f"Base {nm}", sl, *box(0, k * STRIPW, 0, L, (k + 1) * STRIPW, BASE))
    for k, (nm, sl) in enumerate(BACK)
]
wparts += [
    (f"TK {t:.1f}mm", 4, *box(si * TILE, 0, BASE, (si + 1) * TILE, DEPTH, BASE + t))
    for si, t in enumerate(STEPS)
    if t
]
SH = '      <metadata key="top_shell_layers" value="20"/>\n      <metadata key="bottom_shell_layers" value="20"/>\n'
NS0 = 'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p"'
wedge_xml = f'<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" {NS0}>\n <metadata name="BambuStudio:3mfVersion">1</metadata>\n <resources>\n'
wpm = ""
for i, (nm, sl, V, F) in enumerate(wparts):
    pid = 101 + i
    wedge_xml += (
        f'  <object id="{pid}" type="model">\n   <mesh>\n    <vertices>\n'
        + "".join(f'     <vertex x="{x:g}" y="{y:g}" z="{z:g}"/>\n' for x, y, z in V)
        + "    </vertices>\n    <triangles>\n"
        + "".join(f'     <triangle v1="{a}" v2="{b}" v3="{c}"/>\n' for a, b, c in F)
        + "    </triangles>\n   </mesh>\n  </object>\n"
    )
    wpm += (
        f'    <part id="{pid}" subtype="normal_part">\n      <metadata key="name" value="{nm}"/>\n      <metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>\n      <metadata key="extruder" value="{sl}"/>\n'
        + SH
        + '      <mesh_stat face_count="12" edges_fixed="0" degenerate_facets="0" facets_removed="0" facets_reversed="0" backwards_edges="0"/>\n    </part>\n'
    )
wedge_xml += " </resources>\n <build/>\n</model>\n"
wedge_ms = (
    '  <object id="100">\n    <metadata key="name" value="TK top-down wedge"/>\n    <metadata key="extruder" value="5"/>\n    <metadata key="layer_height" value="0.2"/>\n'
    '    <metadata key="top_shell_layers" value="20"/>\n    <metadata key="bottom_shell_layers" value="20"/>\n    <metadata key="top_shell_thickness" value="0"/>\n    <metadata key="bottom_shell_thickness" value="0"/>\n'
    '    <metadata key="sparse_infill_density" value="100%"/>\n    <metadata key="sparse_infill_pattern" value="zig-zag"/>\n'
    + wpm + "  </object>\n"
)

D, H, PITCH, SEG = 9.0, 6.0, 11.0, 72
RT, HC = (
    1.5,
    3.0,
)  # 45 degree frustum on top: radius 4.5 -> 1.5 over 3 mm, small flat top
RECIPE = {
    6: "K 5% · W 95%",
    7: "K 10% · W 90%",
    8: "K 20% · W 80%",
    9: "K 35% · W 65%",
    10: "K 50% · W 50%",
    11: "C 85% · M 10% · K 5%",
    12: "C 55% · Y 40% · K 5%",
    13: "C 95% · K 5%",
    14: "C 90% · K 10%",
    15: "C 80% · K 20%",
    16: "C 65% · K 35%",
    17: "M 95% · K 5%",
    18: "M 90% · K 10%",
    19: "M 80% · K 20%",
    20: "M 65% · K 35%",
    21: "Y 95% · K 5%",
    22: "Y 90% · K 10%",
    23: "Y 80% · K 20%",
    24: "Y 65% · K 35%",
    4: "K 100% (translucent)",
    5: "W 100%",
}
BASE_H, MARGIN = 1.2, 4.0
SOLID = (
    '      <metadata key="wall_loops" value="12"/>\n'
)  # 12 x 0.4 mm > 4.5 mm radius: solid nub
ROWS = [
    (
        "TK nub row A",
        200,
        125.0,
        [("W", 5), ("K", 4), ("K solid", 4)]
        + [(f"K{k}+W", s) for k, s in zip((5, 10, 20, 35, 50), range(6, 11))]
        + [(f"C+K{k}", s) for k, s in zip((5, 10, 20, 35), range(13, 17))],
    ),
    (
        "TK nub row B",
        300,
        160.0,
        [(f"M+K{k}", s) for k, s in zip((5, 10, 20, 35), range(17, 21))]
        + [(f"Y+K{k}", s) for k, s in zip((5, 10, 20, 35), range(21, 25))]
        + [("Navy C85 M10 K5", 11), ("Forest C55 Y40 K5", 12), ("W", 5)],
    ),
]


def cyl(cx, cy, z0):
    R = D / 2
    rings = [(R, z0), (R, z0 + H), (RT, z0 + H + HC)]
    V = [
        (
            cx + r * math.cos(2 * math.pi * i / SEG),
            cy + r * math.sin(2 * math.pi * i / SEG),
            z,
        )
        for r, z in rings
        for i in range(SEG)
    ]
    V += [(cx, cy, z0), (cx, cy, z0 + H + HC)]
    b, t = len(V) - 2, len(V) - 1
    F = []
    for i in range(SEG):
        j = (i + 1) % SEG
        F.append((b, j, i))
        F.append((t, 2 * SEG + i, 2 * SEG + j))
        for k in range(2):
            a0, a1 = k * SEG, (k + 1) * SEG
            F += [(a0 + i, a0 + j, a1 + j), (a0 + i, a1 + j, a1 + i)]
    return V, F


NS = 'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p"'


def part_xml(pid, nm, slot, V, F, extra=""):
    mesh = (
        f'  <object id="{pid}" type="model">\n   <mesh>\n    <vertices>\n'
        + "".join(
            f'     <vertex x="{x:.5f}" y="{y:.5f}" z="{z:g}"/>\n' for x, y, z in V
        )
        + "    </vertices>\n    <triangles>\n"
        + "".join(f'     <triangle v1="{a}" v2="{b}" v3="{c}"/>\n' for a, b, c in F)
        + "    </triangles>\n   </mesh>\n  </object>\n"
    )
    ms = (
        f'    <part id="{pid}" subtype="normal_part">\n      <metadata key="name" value="{nm}"/>\n      <metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>\n      <metadata key="extruder" value="{slot}"/>\n'
        + extra
        + f'      <mesh_stat face_count="{len(F)}" edges_fixed="0" degenerate_facets="0" facets_removed="0" facets_reversed="0" backwards_edges="0"/>\n    </part>\n'
    )
    return mesh, ms


files_out = {}
objects_main = ""
build = ""
ms_objs = wedge_ms
insts = ""
asm = ""
rels = ["/3D/Objects/object_100.model"]
objects_main += (
    '  <object id="100" type="model">\n   <components>\n'
    + "".join(
        f'    <component p:path="/3D/Objects/object_100.model" objectid="{101 + k}" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>\n'
        for k in range(len(wparts))
    )
    + "   </components>\n  </object>\n"
)
placements = [(100, 120.0, 40.0)]
leg = []
num = 0
for name, oid, y, nubs in ROWS:
    L = (len(nubs) - 1) * PITCH + D + 2 * MARGIN
    W_ = D + 2 * MARGIN
    sub = f'<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" {NS}>\n <metadata name="BambuStudio:3mfVersion">1</metadata>\n <resources>\n'
    pm = ""
    comps = ""
    V, F = box(0, 0, 0, L, W_, BASE_H)
    m, p = part_xml(oid + 1, "Base W", 5, V, F)
    sub += m
    pm += p
    comps += f'    <component p:path="/3D/Objects/object_{oid}.model" objectid="{oid + 1}" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>\n'
    leg.append(
        f'\n### {name.replace("TK nub ", "").capitalize()} (left to right)\n\n| # | Nub | Recipe | Slot |\n|---|---|---|---|'
    )
    for i, (nm, slot) in enumerate(nubs):
        num += 1
        pid = oid + 2 + i
        V, F = cyl(MARGIN + D / 2 + i * PITCH, W_ / 2, BASE_H)
        m, p = part_xml(
            pid, f"{num:02d} {nm}", slot, V, F, SOLID if nm.endswith("solid") else ""
        )
        sub += m
        pm += p
        comps += f'    <component p:path="/3D/Objects/object_{oid}.model" objectid="{pid}" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>\n'
        leg.append(
            f'| {num} | {nm} | {RECIPE[slot]}{" (12 walls, solid)" if nm.endswith("solid") else ""} | {slot} |'
        )
    sub += " </resources>\n <build/>\n</model>\n"
    files_out[f"3D/Objects/object_{oid}.model"] = sub
    rels.append(f"/3D/Objects/object_{oid}.model")
    objects_main += f'  <object id="{oid}" type="model">\n   <components>\n{comps}   </components>\n  </object>\n'
    ms_objs += (
        f'  <object id="{oid}">\n    <metadata key="name" value="{name}"/>\n    <metadata key="extruder" value="5"/>\n'
        + pm
        + "  </object>\n"
    )
    placements.append((oid, (256 - L) / 2, y))
    print(name, "base", round(L, 1), "x", W_, "at y", y)

for k, (oid, x, y) in enumerate(placements):
    build += f'  <item objectid="{oid}" transform="1 0 0 0 1 0 0 0 1 {x:g} {y:g} 0" printable="1"/>\n'
    insts += f'    <model_instance>\n      <metadata key="object_id" value="{oid}"/>\n      <metadata key="instance_id" value="0"/>\n      <metadata key="identify_id" value="{900 + k}"/>\n    </model_instance>\n'
    asm += f'   <assemble_item object_id="{oid}" instance_id="0" transform="1 0 0 0 1 0 0 0 1 {x:g} {y:g} 0" offset="0 0 0" />\n'

main = (
    f'<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" {NS}>\n <metadata name="Application">BambuStudio-02.09.02.62</metadata>\n <metadata name="BambuStudio:3mfVersion">1</metadata>\n <resources>\n'
    + objects_main
    + " </resources>\n <build>\n"
    + build
    + " </build>\n</model>\n"
)
relx = (
    '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n'
    + "".join(
        f' <Relationship Target="{t}" Id="rel-{i + 1}" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>\n'
        for i, t in enumerate(rels)
    )
    + "</Relationships>"
)
ms = (
    '<?xml version="1.0" encoding="UTF-8"?>\n<config>\n'
    + ms_objs
    + '  <plate>\n    <metadata key="plater_id" value="1"/>\n    <metadata key="plater_name" value=""/>\n    <metadata key="locked" value="false"/>\n    <metadata key="filament_map_mode" value="Auto For Flush"/>\n'
    + insts
    + "  </plate>\n  <assemble>\n"
    + asm
    + "  </assemble>\n</config>\n"
)
with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("[Content_Types].xml", keep["[Content_Types].xml"])
    z.writestr("_rels/.rels", keep["_rels/.rels"])
    z.writestr("3D/3dmodel.model", main)
    z.writestr("3D/_rels/3dmodel.model.rels", relx)
    z.writestr("3D/Objects/object_100.model", wedge_xml)
    for k, v in files_out.items():
        z.writestr(k, v)
    z.writestr("Metadata/model_settings.config", ms)
    for k, v in keep.items():
        if k.startswith("Metadata/"):
            z.writestr(k, v)
open(SP + "/tk2/legend_table.md", "w").write("\n".join(leg) + "\n")
