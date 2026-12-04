# P3C lateral-leakage test print (every unit, pin and block is one solid filament; no skin/core or cavity): piece A (file 1) and the optional translucent-black piece C
# (file 2, slot 4 = SUNLU Transparent Mist Black).  Layout and sample windows: lateral_coupon_layout.py.
# Research: project/research/lateral-leakage.md.  Run from the repo root:
#   python3 project/calibration/generators/lateral_coupon_make.py [outdir]
# Same patterns as calplate_v3_make.py (P3C template, one object with parts at 0.2 mm, 20 shell layers for solids, 3-wall
# towers), and the filament list cut to the 5 physical slots (no mixed slots here), so no unused filament entries.
import sys, json, zipfile, re, os

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lateral_coupon_layout as L

OUTDIR = sys.argv[1] if len(sys.argv) > 1 else "project/test-prints/lateral-leakage"
TPL = "project/calibration/P3C translucent black test v2.3mf"
FILES = {
    "ABC": ("P3C lateral leakage coupon A.3mf", ["A"]),
    "C": (
        "P3C lateral leakage coupon C (translucent black, slot 4 swapped).3mf",
        ["C"],
    ),
}
SLOT = L.SLOT
UW, UD = L.UW, L.UD
Z_K0, Z_TOP = L.Z_BASE, L.Z_TOP
PIECE_Y0, PIECE_DY = 8.0, 28.0
TOWER_XY = (98.0, 120.0)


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


def build(pieces):
    """Return PARTS [(name, slot, V, F, kind)] and the bases [(piece, x0, y0, x1, y1)] for the pieces on one bed."""
    PARTS, bases = [], []

    def add(name, slot, mesh, kind="solid"):
        PARTS.append((name, slot, mesh[0], mesh[1], kind))

    for pi, pid in enumerate(pieces):
        fe = L.features(pid)
        ln = L.length(pid)
        rx0 = (256 - ln) / 2
        by0 = PIECE_Y0 + pi * PIECE_DY
        uy0 = by0 + L.FRONT
        bases.append(
            (pid, rx0 - L.MARGIN_X, by0, rx0 + ln + L.MARGIN_X, by0 + L.BASE_D)
        )
        add(
            f"{pid} base K",
            SLOT["K"],
            box(rx0 - L.MARGIN_X, by0, 0, rx0 + ln + L.MARGIN_X, by0 + L.BASE_D, Z_K0),
        )
        for f in fe:
            x0, x1, y0 = rx0 + f["x0"], rx0 + f["x1"], uy0
            tag = f"{pid} {f['label']}"
            s = SLOT[f["mat"]]
            # unit, pin or block: one solid filament all the way through, the v3 outer profile, z1-13
            if True:
                prof = [(y0, Z_K0), (y0 + UD, Z_K0), (y0 + UD, Z_TOP), (y0, Z_TOP)]
                add(f"{tag}", s, prism(prof, x0, x1, lambda u, v, w: (w, u, v)))
    return PARTS, bases


# ---------------------------------------------------------------- 3mf writing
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


def write(fname, pieces, tk=False):
    PARTS, bases = build(pieces)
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
    ps["enable_mixed_color_sublayer"] = "1"
    ps = resize_filaments(
        ps, n0, 5
    )  # the 5 physical slots only: no mixed slots, no unused tail
    assert len(ps["filament_colour"]) == 5
    if tk:
        ps["filament_colour"][3] = (
            "#2B2B2B"
        )  # slot 4 = SUNLU Transparent Mist Black in this file
    ps["enable_prime_tower"] = "1"
    for k in ("flush_into_infill", "flush_into_objects", "flush_into_support"):
        ps[k] = "0"  # test prints never flush purge into infill, objects or support
    ps["sparse_infill_density"] = "100%"
    ps["wipe_tower_x"] = ["%g" % TOWER_XY[0]]
    ps["wipe_tower_y"] = ["%g" % TOWER_XY[1]]
    keep["Metadata/project_settings.config"] = json.dumps(ps, indent=4).encode()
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
        '<?xml version="1.0" encoding="UTF-8"?>\n<config>\n  <object id="100">\n    <metadata key="name" value="P3C lateral leakage coupon"/>\n    <metadata key="extruder" value="5"/>\n'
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
    out = os.path.join(OUTDIR, fname)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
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
    print("wrote", out, "parts", len(PARTS))
    print(
        "  extent x %.2f..%.2f y %.2f..%.2f z %.2f..%.2f"
        % (min(xs), max(xs), min(ys), max(ys), min(zs), max(zs))
    )
    print(
        "  piece bases (w x d)",
        [
            (
                b[0],
                round(b[3] - b[1], 2),
                round(b[4] - b[2], 2),
                "x0 %.2f y0 %.2f" % (b[1], b[2]),
            )
            for b in bases
        ],
    )
    return PARTS, bases


if __name__ == "__main__":
    for key, (fname, pieces) in FILES.items():
        write(fname, pieces, tk=(key == "C"))
