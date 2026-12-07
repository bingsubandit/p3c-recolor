#!/usr/bin/env python3
"""Structural check of a Bambu-style 3mf before handing it to Bambu Studio.

Usage: check_3mf.py FILE.3mf [FILE.3mf ...]    exit code 1 on any error.

Checks:
  * object ids are unique across ALL model files (Bambu resolves components
    by id, so a clash silently swaps meshes);
  * every component points at an existing mesh object in the named file;
  * every build item points at an existing object in 3D/3dmodel.model;
  * every mesh: indices in range, no degenerate or duplicate triangles,
    closed and consistently oriented (each directed edge used once, its
    reverse used once), positive signed volume (normals outward);
  * placed objects don't overlap on the bed (bounding boxes, translation only);
  * model_settings.config: each <object> and <part> id matches the 3mf,
    mesh_stat face_count matches the real triangle count;
  * zip has no duplicate entries.
Prints one summary line per object: id, name, parts, triangles, bbox.

Warnings (printed, exit code unchanged): an object whose x or y extent exceeds 130 mm is "too long to photograph
close up" (docs/bambu-studio-notes.md, test-print design checklist). The extent is taken per piece: the parts of an
object are grouped into pieces of parts whose footprints (x, y bounding boxes) overlap or touch, and each piece is
measured, so a plate of several separate pieces printed as one object is not flagged for the distance between its
pieces, while one long row on one base is.

Also a warning for every filament slot (physical or mixed) of Metadata/project_settings.config that no volume uses: a
slot is used when a volume's extruder (its part, else its object, else 1) or a painted triangle's state names it, or
when a used mixed slot lists it as a component. The slicer shows every entry, so unused ones only confuse.

Print heads (Metadata/project_settings.config): the extruder_nozzle_slot, extruder_nozzle_diameter and
extruder_nozzle_volume_type arrays and extruder_nozzle_count / extruder_nozzle_stats must all agree on one head count
(5 or 6 for a P3C; a mismatch makes Studio show a custom "project inside preset" printer); the project must have at
least that many filaments, every mixed filament must come after the physical heads and list only physical heads as
components; support_filament / support_interface_filament must be 0 or a physical slot, and a slot named there is not
reported as unused.

Calibration and test prints (file name or object name contains calibration, test, coupon, leakage, wedge or swatch):
ERROR on flush_into_infill = 1 or flush_into_objects = 1 in project_settings.config (purge of other colours would
mix into the solid interiors); WARNING on any part whose name says solid (core, pin, block, base, wedge) but whose
effective sparse infill density (part, else object, else project) is below 100%. Tower parts are exempt.
"""

import json

import re, sys, zipfile, collections
import xml.etree.ElementTree as ET

MAX_PHOTO_MM = 130.0  # longest piece that can be photographed close up
NS = {"m": "http://schemas.microsoft.com/3dmanufacturing/core/2015/02"}
P = "{http://schemas.microsoft.com/3dmanufacturing/production/2015/06}path"


def mesh_errors(verts, tris):
    errs = []
    n = len(verts)
    seen = set()
    directed = collections.Counter()
    vol = 0.0
    for t in tris:
        a, b, c = t
        if not all(0 <= i < n for i in t):
            errs.append(f"index out of range {t}")
            continue
        if len({a, b, c}) < 3:
            errs.append(f"degenerate triangle {t}")
            continue
        pa, pb, pc = verts[a], verts[b], verts[c]
        u = [pb[i] - pa[i] for i in range(3)]
        v = [pc[i] - pa[i] for i in range(3)]
        cr = (
            u[1] * v[2] - u[2] * v[1],
            u[2] * v[0] - u[0] * v[2],
            u[0] * v[1] - u[1] * v[0],
        )
        if sum(x * x for x in cr) < 1e-18:
            errs.append(f"zero-area triangle {t}")
        key = tuple(sorted(t))
        if key in seen:
            errs.append(f"duplicate triangle {t}")
        seen.add(key)
        for e in ((a, b), (b, c), (c, a)):
            directed[e] += 1
        vol += (
            pa[0] * (pb[1] * pc[2] - pb[2] * pc[1])
            - pa[1] * (pb[0] * pc[2] - pb[2] * pc[0])
            + pa[2] * (pb[0] * pc[1] - pb[1] * pc[0])
        ) / 6
    bad_open = bad_flip = 0
    for (a, b), k in directed.items():
        if k > 1:
            bad_flip += 1
        elif directed.get((b, a), 0) != 1:
            bad_open += 1
    if bad_flip:
        errs.append(
            f"{bad_flip} edges used twice in the same direction (flipped or non-manifold)"
        )
    if bad_open:
        errs.append(f"{bad_open} open edges (mesh not closed)")
    if vol <= 0:
        errs.append(f"signed volume {vol:.3f} <= 0 (normals inward)")
    return errs[:10], vol


def pieces_of(boxes, touch=0.01):
    """Group footprints [(x0, x1, y0, y1)] into pieces of overlapping or touching ones; returns the union boxes."""
    parent = list(range(len(boxes)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for i in range(len(boxes)):
        for j in range(i + 1, len(boxes)):
            a, b = boxes[i], boxes[j]
            if (
                a[0] <= b[1] + touch
                and b[0] <= a[1] + touch
                and a[2] <= b[3] + touch
                and b[2] <= a[3] + touch
            ):
                parent[find(i)] = find(j)
    groups = {}
    for i, b in enumerate(boxes):
        r = find(i)
        g = groups.get(r)
        groups[r] = (
            b
            if g is None
            else (min(g[0], b[0]), max(g[1], b[1]), min(g[2], b[2]), max(g[3], b[3]))
        )
    return list(groups.values())


def length_warnings(oid, footprints):
    out = []
    for x0, x1, y0, y1 in pieces_of(footprints):
        for axis, lo, hi in (("x", x0, x1), ("y", y0, y1)):
            if hi - lo > MAX_PHOTO_MM:
                out.append(
                    f"object {oid}: piece at x {x0:g}..{x1:g} y {y0:g}..{y1:g} has {axis} extent {hi - lo:g} mm"
                    f" > {MAX_PHOTO_MM:g} mm: too long to photograph close up"
                )
    return out


def paint_states(code):
    """Leaf states (> 0) of a Bambu paint_color string (nibbles stored reversed; see app/src/lib/threemf/paint.ts)."""
    pos = len(code) - 1
    states = set()

    def nib():
        nonlocal pos
        v = int(code[pos], 16)
        pos -= 1
        return v

    def node():
        c = nib()
        sides = c & 3
        if sides == 0:
            if (c & 12) == 12:
                n, k = nib(), 0
                while n == 15:
                    k += 1
                    n = nib()
                states.add(n + 15 * k + 3)
            elif c >> 2:
                states.add(c >> 2)
        else:
            for _ in range(sides + 1):
                node()

    try:
        node()
    except (ValueError, IndexError):
        pass
    return states


def head_findings(z, names):
    """Errors for an inconsistent print-head count, mixed numbering or support slot."""
    if "Metadata/project_settings.config" not in names:
        return []
    try:
        ps = json.loads(z.read("Metadata/project_settings.config"))
    except ValueError:
        return []
    errs = []
    slot = ps.get("extruder_nozzle_slot")
    if not isinstance(slot, list):
        return errs
    heads = len(slot)
    for k in ("extruder_nozzle_diameter", "extruder_nozzle_volume_type"):
        if len(ps.get(k, slot)) != heads:
            errs.append(
                f"{k} has {len(ps[k])} entries, extruder_nozzle_slot has {heads} heads"
            )
    cnt = ps.get("extruder_nozzle_count")
    if isinstance(cnt, list) and cnt and str(cnt[0]) != str(heads):
        errs.append(f"extruder_nozzle_count {cnt[0]} != {heads} heads")
    for k in ("extruder_nozzle_stats", "extruder_nozzle_stats_new"):
        st = ps.get(k)
        if isinstance(st, list) and st and not str(st[0]).endswith(f"#{heads}"):
            errs.append(f"{k} {st[0]} does not end in #{heads}")
    n = len(ps.get("filament_colour", []))
    if n < heads:
        errs.append(f"{n} filaments but {heads} heads (every head has a filament slot)")
    mixed = ps.get("filament_is_mixed") or []
    comps = ps.get("filament_mixed_components") or []
    for j, m in enumerate(mixed):
        if m == "1" and j < heads:
            errs.append(
                f"filament {j + 1} is mixed but is a physical head (mixed slots start at {heads + 1})"
            )
        if m == "0" and j >= heads:
            errs.append(f"filament {j + 1} is after the {heads} heads but is not mixed")
        if m == "1" and j < len(comps):
            for c in comps[j].split(","):
                if c.strip() and not 1 <= int(c) <= heads:
                    errs.append(
                        f"mixed filament {j + 1} uses component {c}, not a physical head"
                    )
    for k in ("support_filament", "support_interface_filament"):
        try:
            v = int(ps.get(k, 0))
        except (TypeError, ValueError):
            continue
        if not 0 <= v <= heads:
            errs.append(f"{k} {v} is not a physical head (0..{heads})")
    return errs


def filament_warnings(z, names, models, main, meshes_of):
    """Warn about filament slots in project_settings.config that no volume references."""
    if "Metadata/project_settings.config" not in names:
        return []
    try:
        ps = json.loads(z.read("Metadata/project_settings.config"))
        n = len(ps["filament_colour"])
    except (ValueError, KeyError, TypeError):
        return []
    mixed = ps.get("filament_is_mixed") or ["0"] * n
    comps = ps.get("filament_mixed_components") or [""] * n
    ms_obj = {}  # object id -> (object extruder or None, {part id: extruder})
    if "Metadata/model_settings.config" in names:
        ms = ET.fromstring(z.read("Metadata/model_settings.config"))
        for o in ms.iterfind("object"):
            ext = None
            for m in o.iterfind("metadata"):
                if m.get("key") == "extruder":
                    ext = int(m.get("value"))
            parts = {}
            for p in o.iterfind("part"):
                for m in p.iterfind("metadata"):
                    if m.get("key") == "extruder":
                        parts[p.get("id")] = int(m.get("value"))
            ms_obj[o.get("id")] = (ext, parts)
    used = set()
    for o in main.iterfind("m:resources/m:object", NS):
        oid = o.get("id")
        oext, pext = ms_obj.get(oid, (None, {}))
        cs = o.findall("m:components/m:component", NS)
        vols = [(c.get(P) or "/3D/3dmodel.model", c.get("objectid")) for c in cs] or [
            ("/3D/3dmodel.model", oid)
        ]
        for f, cid in vols:
            used.add(pext.get(cid, oext if oext is not None else 1))
            used |= meshes_of.get((f, cid), set())
    for _ in range(n):  # a used mixed slot uses its components
        for j in sorted(used):
            if 1 <= j <= n and j - 1 < len(mixed) and mixed[j - 1] == "1":
                used |= {int(x) for x in comps[j - 1].split(",") if x.strip()}
    for k in ("support_filament", "support_interface_filament"):
        try:
            used.add(int(ps.get(k, 0)))
        except (TypeError, ValueError):
            pass
    out = []
    for j in range(1, n + 1):
        if j not in used:
            kind = (
                "mixed" if j - 1 < len(mixed) and mixed[j - 1] == "1" else "non-mixed"
            )
            out.append(
                f"{kind} filament slot {j} (of {n}) is not used by any part or painted face"
                f" (project_settings.config lists it)"
            )
    return out


TEST_PRINT_RE = re.compile(r"calibration|test|coupon|leakage|wedge|swatch", re.I)
SOLID_PART_RE = re.compile(r"\b(core|pin|block|base|wedge)\b", re.I)


def density(v):
    try:
        return float(str(v).strip().rstrip("%"))
    except ValueError:
        return None


def test_print_findings(path, z, names, ms):
    """(errors, warnings) about purge flushing and solid parts, for calibration and test prints only."""
    errs, warns = [], []
    objnames = [
        m.get("value")
        for o in (ms.iterfind("object") if ms is not None else [])
        for m in o.iterfind("metadata")
        if m.get("key") == "name"
    ]
    label = " ".join([path.rsplit("/", 1)[-1]] + [n or "" for n in objnames])
    if not TEST_PRINT_RE.search(label):
        return errs, warns
    ps = {}
    if "Metadata/project_settings.config" in names:
        ps = json.loads(z.read("Metadata/project_settings.config"))
    for k in ("flush_into_infill", "flush_into_objects"):
        if str(ps.get(k, "0")) == "1":
            errs.append(
                f"{k} = 1 in a calibration/test print (purge would mix other colours into the infill)"
            )
    proj = density(ps.get("sparse_infill_density", "0"))
    for o in ms.iterfind("object") if ms is not None else []:
        om = {m.get("key"): m.get("value") for m in o.iterfind("metadata")}
        for p in o.iterfind("part"):
            pm = {m.get("key"): m.get("value") for m in p.iterfind("metadata")}
            nm = pm.get("name", "")
            if not SOLID_PART_RE.search(nm) or re.search(r"tower", nm, re.I):
                continue
            d = density(
                pm.get("sparse_infill_density", om.get("sparse_infill_density", ""))
            )
            if d is None:
                d = proj
            if d is None or d < 100:
                warns.append(
                    f"part {p.get('id')} '{nm}' is meant solid but its infill density is {d}% (< 100%)"
                )
    return errs, warns


def check(path):
    errs = []
    warnings = []
    z = zipfile.ZipFile(path)
    names = [i.filename for i in z.infolist()]
    for n, k in collections.Counter(names).items():
        if k > 1:
            errs.append(f"zip entry {n} appears {k} times")
    models = {"/" + n: ET.fromstring(z.read(n)) for n in names if n.endswith(".model")}
    objs = {}  # (file, id) -> element
    ids = collections.defaultdict(list)
    for f, root in models.items():
        for o in root.iterfind("m:resources/m:object", NS):
            objs[(f, o.get("id"))] = o
            ids[o.get("id")].append(f)
    for i, fs in ids.items():
        if len(fs) > 1:
            errs.append(
                f"object id {i} defined in several files {fs} (Bambu will mix them up)"
            )
    meshes = {}
    painted = {}  # (file, object id) -> paint states used by its triangles
    for (f, i), o in objs.items():
        m = o.find("m:mesh", NS)
        if m is None:
            continue
        V = [
            tuple(float(v.get(k)) for k in "xyz")
            for v in m.iterfind("m:vertices/m:vertex", NS)
        ]
        T = [
            tuple(int(t.get(k)) for k in ("v1", "v2", "v3"))
            for t in m.iterfind("m:triangles/m:triangle", NS)
        ]
        st = set()
        for t in m.iterfind("m:triangles/m:triangle", NS):
            if t.get("paint_color"):
                st |= paint_states(t.get("paint_color"))
        painted[(f, i)] = st
        e, vol = mesh_errors(V, T)
        errs += [f"{f} object {i}: {x}" for x in e]
        meshes[(f, i)] = (V, T)
    main = models.get("/3D/3dmodel.model")
    if main is None:
        return ["no 3D/3dmodel.model"], [], []
    tri_count = {}
    obj_bb = {}
    report = []
    for o in main.iterfind("m:resources/m:object", NS):
        oid = o.get("id")
        comps = o.findall("m:components/m:component", NS)
        parts = []
        foot = []  # (x0, x1, y0, y1) of every part, component translation applied
        for c in comps:
            f = c.get(P) or "/3D/3dmodel.model"
            key = (f, c.get("objectid"))
            if key not in meshes:
                errs.append(f"object {oid}: component {key} is not a mesh object")
                continue
            parts.append(key)
            ctr = [
                float(x)
                for x in (c.get("transform") or "1 0 0 0 1 0 0 0 1 0 0 0").split()
            ]
            pv = meshes[key][0]
            if pv:
                foot.append(
                    (
                        min(v[0] for v in pv) + ctr[9],
                        max(v[0] for v in pv) + ctr[9],
                        min(v[1] for v in pv) + ctr[10],
                        max(v[1] for v in pv) + ctr[10],
                    )
                )
        if o.find("m:mesh", NS) is not None:
            parts.append(("/3D/3dmodel.model", oid))
            pv = meshes[("/3D/3dmodel.model", oid)][0]
            if pv:
                foot.append(
                    (
                        min(v[0] for v in pv),
                        max(v[0] for v in pv),
                        min(v[1] for v in pv),
                        max(v[1] for v in pv),
                    )
                )
        warnings += length_warnings(oid, foot)
        V = [v for k in parts for v in meshes[k][0]]
        tri_count[oid] = {k[1]: len(meshes[k][1]) for k in parts}
        obj_bb[oid] = (
            [(min(v[i] for v in V), max(v[i] for v in V)) for i in range(3)]
            if V
            else None
        )
        bb = (
            [(min(v[i] for v in V), max(v[i] for v in V)) for i in range(3)]
            if V
            else []
        )
        report.append(
            f"  object {oid}: {len(parts)} parts, {sum(tri_count[oid].values())} triangles, bbox "
            + " ".join(f"{a:g}..{b:g}" for a, b in bb)
        )
    main_ids = {o.get("id") for o in main.iterfind("m:resources/m:object", NS)}
    placed = []
    for it in main.iterfind("m:build/m:item", NS):
        oid = it.get("objectid")
        if oid not in main_ids:
            errs.append(f"build item -> missing object {oid}")
            continue
        tr = [
            float(x) for x in (it.get("transform") or "1 0 0 0 1 0 0 0 1 0 0 0").split()
        ]
        bb = obj_bb.get(oid)
        if bb:  # translation only; rotations are not used by our exports
            placed.append(
                (oid, [(bb[i][0] + tr[9 + i], bb[i][1] + tr[9 + i]) for i in range(3)])
            )
    for i in range(len(placed)):
        for j in range(i + 1, len(placed)):
            a, b = placed[i][1], placed[j][1]
            if all(a[k][0] < b[k][1] and b[k][0] < a[k][1] for k in range(2)):
                errs.append(
                    f"objects {placed[i][0]} and {placed[j][0]} overlap on the bed"
                )
    for oid, bb in placed:
        report.append(
            f"  on bed {oid}: x {bb[0][0]:g}..{bb[0][1]:g}  y {bb[1][0]:g}..{bb[1][1]:g}  z {bb[2][0]:g}..{bb[2][1]:g}"
        )
    if "Metadata/model_settings.config" in names:
        ms = ET.fromstring(z.read("Metadata/model_settings.config"))
        for o in ms.iterfind("object"):
            oid = o.get("id")
            if oid not in tri_count:
                errs.append(f"model_settings object {oid} not in 3dmodel")
                continue
            for p in o.iterfind("part"):
                pid = p.get("id")
                if pid not in tri_count[oid]:
                    errs.append(
                        f"model_settings object {oid} part {pid} is not one of its components {list(tri_count[oid])}"
                    )
                    continue
                st = p.find("mesh_stat")
                if (
                    st is not None
                    and st.get("face_count")
                    and int(st.get("face_count")) != tri_count[oid][pid]
                ):
                    errs.append(
                        f"object {oid} part {pid}: mesh_stat face_count {st.get('face_count')} != {tri_count[oid][pid]}"
                    )
        e2, w2 = test_print_findings(path, z, names, ms)
        errs += e2
        warnings += w2
        for mi in ms.iterfind("plate/model_instance"):
            v = {m.get("key"): m.get("value") for m in mi.iterfind("metadata")}
            if v.get("object_id") not in main_ids:
                errs.append(f"plate instance -> missing object {v.get('object_id')}")
    errs += head_findings(z, names)
    warnings += filament_warnings(z, names, models, main, painted)
    return errs, report, warnings


rc = 0
for f in sys.argv[1:]:
    errs, report, warnings = check(f)
    print(("FAIL " if errs else "OK   ") + f)
    print("\n".join(report))
    for e in errs:
        print("  ERROR", e)
    for w in warnings:
        print("  WARNING", w)
    rc |= bool(errs)
sys.exit(rc)
