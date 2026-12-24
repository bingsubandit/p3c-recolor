# DRAFT (not for printing yet) of the stage 3B matched top comparison job. Two pieces of four ramp units; every unit
# has a 5 mm front wall, a 20 degree slope, a 12 mm flat top and a 45 degree face, in the wall recipe R (a mixed slot).
# The unit is split in x: the left half is the current construction (R everywhere); on the right half the faces under
# 30 degrees (flat top, 20 degree slope) are painted with the dedicated top recipe S, which is what the app's exporter
# would write (paint state of a mixed slot on top-facing triangles; the slicer carries it down top_color_penetration_layers).
# Thin-roof units are hollow with a 3-layer (0.6 mm) lid, so the 1.0 mm requested top depth cannot fit.
# K (3 mm) and W (6 mm) reference pins with the unit's full profile sit 1 mm from every unit (no touching parts, so no
# merged infill); they keep the process walls and infill, as the card's strips do. Base: plain rounded rectangle, K,
# 1 mm, solid. Process: the default "0.20mm CMYK"; flush into infill/objects/support off.
# Usage (repo root, needs the LFS template project/calibration/P3C translucent black test v2.3mf):
#   python3 project/research/s3b-tops/s3b_job_make.py OUTDIR [targets.json]
# targets.json: [{"label", "R": [[slot, ratio], ...], "S": [[slot, ratio], ...], "thin": bool}, ...] (1-based slots).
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
import lateral_coupon_make as LM  # ear_clip, weld, resize_filaments, NS

OUTDIR = sys.argv[1] if len(sys.argv) > 1 else "/tmp/s3b-job"
TFILE = (
    sys.argv[2]
    if len(sys.argv) > 2
    else os.path.join(
        os.path.dirname(os.path.abspath(__file__)), "job_targets_draft.json"
    )
)
TPL = "project/calibration/P3C translucent black test v2.3mf"
OUT = "s3b tops job DRAFT.3mf"
C, M, Y, K, W = 1, 2, 3, 4, 5
PHYS_HEX = {C: "#0086D6", M: "#EC008C", Y: "#F4EE2A", K: "#000000", W: "#FFFFFF"}
BASE_Z = 1.0
H0, H1, HB = 4.0, 6.5, 1.5  # front wall, flat top, back wall heights above the base
YS = (H1 - H0) / math.tan(math.radians(20))  # 20 degree run
YT = 10.0  # flat top
Y45 = H1 - HB  # 45 degree run
DEPTH = YS + YT + Y45
UW, KW, WW, GAP, MARGIN = 18.0, 3.0, 6.0, 1.0, 4.0
LID = (
    0.7
)  # thin roof: the void top falls in layer z-0.6, so 3 layers (0.6 mm) stay, under the 1.0 mm top depth
SIDE = 1.26  # hollow unit side walls (3 loops)
PROFILE = [
    (0, 0),
    (DEPTH, 0),
    (DEPTH, HB),
    (YS + YT, H1),
    (YS, H1),
    (0, H0),
]  # (y, z) above the base


def ztop(y):
    pts = [(0, H0), (YS, H1), (YS + YT, H1), (DEPTH, HB)]
    for (ya, za), (yb, zb) in zip(pts, pts[1:]):
        if ya - 1e-9 <= y <= yb + 1e-9:
            return za + (zb - za) * (y - ya) / (yb - ya)
    raise ValueError(y)


def ramp_mesh(prof, xs, y0, z0, flip=False):
    """Closed prism of a (y, z) profile along x through the stations xs (a vertex line at every station)."""
    area = sum(
        prof[i][0] * prof[(i + 1) % len(prof)][1]
        - prof[(i + 1) % len(prof)][0] * prof[i][1]
        for i in range(len(prof))
    )
    if area < 0:
        prof = prof[::-1]
    n, V, F = len(prof), [], []
    for x in xs:
        V += [(x, y0 + y, z0 + z) for y, z in prof]
    for s in range(len(xs) - 1):
        a0, b0 = s * n, (s + 1) * n
        for i in range(n):
            j = (i + 1) % n
            # outward for a CCW (y, z) profile extruded along +x (x = y cross z)
            F += [(a0 + i, a0 + j, b0 + j), (a0 + i, b0 + j, b0 + i)]
    last = (len(xs) - 1) * n
    for a, b, c in LM.ear_clip(prof):
        F.append((a, c, b))  # x = xs[0] cap faces -x
        F.append((last + a, last + b, last + c))
    if flip:
        F = [(a, c, b) for a, b, c in F]
    return V, F


def normal_angle(V, t):
    (ax, ay, az), (bx, by, bz), (cx, cy, cz) = V[t[0]], V[t[1]], V[t[2]]
    ux, uy, uz, vx, vy, vz = bx - ax, by - ay, bz - az, cx - ax, cy - ay, cz - az
    nx, ny, nz = uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx
    return math.degrees(
        math.acos(max(-1.0, min(1.0, nz / math.sqrt(nx * nx + ny * ny + nz * nz))))
    )


def paint_code(slot):
    if slot == 1:
        return "4"
    if slot == 2:
        return "8"
    s, out = slot - 3, "C"
    while s >= 15:
        out, s = "F" + out, s - 15
    return "0123456789ABCDEF"[s] + out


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


def build(targets):
    mixed = []  # (slot, comps, ratios)

    def slot_of(rec):
        comps = tuple(int(s) for s, _ in rec)
        ratios = tuple(round(float(r), 4) for _, r in rec)
        if len(comps) == 1:
            return comps[0]
        for s, c, r in mixed:
            if c == comps and r == ratios:
                return s
        mixed.append((6 + len(mixed), comps, ratios))
        return mixed[-1][0]

    parts, layout, pieces = [], [], []
    per_piece = 4
    seq = ["K", "U", "W", "U", "K", "U", "W", "U", "K"]
    for p0 in range(0, len(targets), per_piece):
        group = targets[p0 : p0 + per_piece]
        pi = p0 // per_piece
        seq = ["K", "U", "W", "U", "K", "U", "W", "U", "K"][
            : 2 * len(group) + 1
        ]  # a pin on both sides of every unit
        widths = [KW if s == "K" else WW if s == "W" else UW for s in seq]
        length = sum(widths) + GAP * (len(seq) - 1) + 2 * MARGIN
        bx0 = 128 - length / 2
        by0 = 60 + pi * (DEPTH + 2 * MARGIN + 20)
        parts.append(
            (
                f"P{pi + 1} base K",
                K,
                *LM.prism(
                    rounded_rect(bx0, by0, bx0 + length, by0 + DEPTH + 2 * MARGIN, 4),
                    0.0,
                    BASE_Z,
                    lambda u, v, w: (u, v, w),
                ),
                "solid",
                None,
            )
        )
        x, ui = bx0 + MARGIN, 0
        for s, w in zip(seq, widths):
            y0 = by0 + MARGIN
            if s in "KW":
                V, F = ramp_mesh(PROFILE, [x, x + w], y0, BASE_Z)
                # process walls and infill, like the card's K and W strips (the references see a model-like interior)
                parts.append(
                    (
                        f"P{pi + 1} {s} pin x{x:.1f}",
                        K if s == "K" else W,
                        V,
                        F,
                        "unit",
                        None,
                    )
                )
            elif ui < len(group):
                t = group[ui]
                R, S = slot_of(t["R"]), slot_of(t["S"])
                xm = x + w / 2
                V, F = ramp_mesh(PROFILE, [x, xm, x + w], y0, BASE_Z)
                if t.get("thin"):
                    inner = [
                        (SIDE, 0.6),
                        (DEPTH - SIDE, 0.6),
                        (DEPTH - SIDE, max(0.6 + 0.4, ztop(DEPTH - SIDE) - LID)),
                    ] + [(yy, ztop(yy) - LID) for yy in (YS + YT, YS, SIDE)]
                    iV, iF = ramp_mesh(
                        inner, [x + SIDE, x + w - SIDE], y0, BASE_Z, flip=True
                    )
                    nv = len(V)
                    V, F = V + iV, F + [(nv + a, nv + b, nv + c) for a, b, c in iF]
                # paint: right half, faces under 30 degrees from horizontal (the optimizer's wall rule)
                paint = [
                    paint_code(S)
                    if (
                        min(V[a][0], V[b][0], V[c][0]) >= xm - 1e-6
                        and normal_angle(V, (a, b, c)) < 30 - 1e-6
                    )
                    else ""
                    for a, b, c in F
                ]
                parts.append(
                    (f"P{pi + 1} U{ui + 1} {t['label']}", R, V, F, "unit", paint)
                )
                layout.append(
                    dict(
                        piece=pi + 1,
                        unit=ui + 1,
                        label=t["label"],
                        R=t["R"],
                        S=t["S"],
                        slotR=R,
                        slotS=S,
                        thin=bool(t.get("thin")),
                        x0=x,
                        xm=xm,
                        x1=x + w,
                        y0=y0,
                        faces=dict(
                            wall=[y0, H0],
                            slope20=[y0, y0 + YS],
                            top=[y0 + YS, y0 + YS + YT],
                            slope45=[y0 + YS + YT, y0 + DEPTH],
                        ),
                    )
                )
                ui += 1
            x += w + GAP
        pieces.append(
            dict(
                piece=pi + 1,
                x0=bx0,
                y0=by0,
                x1=bx0 + length,
                y1=by0 + DEPTH + 2 * MARGIN,
            )
        )
    return parts, layout, pieces, mixed


UNIT = (
    '      <metadata key="wall_loops" value="3"/>\n'
    '      <metadata key="top_shell_layers" value="5"/>\n      <metadata key="bottom_shell_layers" value="3"/>\n'
    '      <metadata key="sparse_infill_density" value="5%"/>\n      <metadata key="sparse_infill_pattern" value="gyroid"/>\n'
)
SOLID = (
    '      <metadata key="top_shell_layers" value="20"/>\n      <metadata key="bottom_shell_layers" value="20"/>\n'
    '      <metadata key="sparse_infill_density" value="100%"/>\n      <metadata key="sparse_infill_pattern" value="zig-zag"/>\n'
)


def write(parts, layout, pieces, mixed, title="s3b tops job DRAFT"):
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
    assert 5 + len(mixed) <= n0, "more mixed slots than the template carries"
    for j in range(5, n0):
        ps["filament_is_mixed"][j] = "0"
        ps["filament_mixed_components"][j] = ""
        ps["filament_mixed_sublayer_ratios"][j] = ""
    for slot, comps, ratios in mixed:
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
    ps = LM.resize_filaments(ps, n0, 5 + len(mixed))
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
        if paint is None:
            V, F = LM.weld(V, F)
            paint = [""] * len(F)
        objs += (
            f'  <object id="{pid}" type="model">\n   <mesh>\n    <vertices>\n'
            + "".join(
                f'     <vertex x="{x:g}" y="{y:g}" z="{z:g}"/>\n' for x, y, z in V
            )
            + "    </vertices>\n    <triangles>\n"
            + "".join(
                f'     <triangle v1="{a}" v2="{b}" v3="{c}"'
                + (f' paint_color="{p}"' if p else "")
                + "/>\n"
                for (a, b, c), p in zip(F, paint)
            )
            + "    </triangles>\n   </mesh>\n  </object>\n"
        )
        cfg += (
            f'    <part id="{pid}" subtype="normal_part">\n      <metadata key="name" value="{nm}"/>\n'
            '      <metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>\n'
            f'      <metadata key="extruder" value="{slot}"/>\n'
            + (UNIT if kind == "unit" else SOLID)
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
        f'<?xml version="1.0" encoding="UTF-8"?>\n<config>\n  <object id="100">\n    <metadata key="name" value="{title}"/>\n'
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
        {"units": layout, "pieces": pieces, "mixed": mixed, "profile": PROFILE},
        open(os.path.join(OUTDIR, "layout.json"), "w"),
        indent=1,
    )
    print(
        "wrote",
        out,
        "parts",
        len(parts),
        "mixed slots",
        len(mixed),
        "pieces",
        ["%.1f x %.1f" % (p["x1"] - p["x0"], p["y1"] - p["y0"]) for p in pieces],
    )


if __name__ == "__main__":
    write(*build(json.load(open(TFILE))))
