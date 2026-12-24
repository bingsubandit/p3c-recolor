import json, re, shutil, os, sys, zipfile

sys.path.insert(
    0, "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad"
)
from bmm import blend_color_multi

SRC = "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/p3c"
OUT = "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/gen/build"
if os.path.exists(OUT):
    shutil.rmtree(OUT)
shutil.copytree(SRC, OUT)
os.remove(OUT + "/a.zip")
VARIANT = "normal"
if VARIANT == "swapped":
    K, Y, M, C, W = 1, 2, 3, 4, 5
    PERM = [3, 2, 1, 0, 4]
else:
    C, M, Y, K, W = 1, 2, 3, 4, 5
    PERM = [
        0,
        1,
        2,
        3,
        4,
    ]  # new slot i takes old filament PERM[i] (old order C,M,Y,K,W)
# ---- mixed slot recipes (slots 6..29) ----
mixes = []
mixes.append(((C, K), (0.95, 0.05), "C+K 5% K"))
mixes.append(((C, K), (0.8, 0.2), "C+K 20% K"))
mixes.append(((C, K), (0.5, 0.5), "C+K 50% K"))
mixes.append(((M, K), (0.95, 0.05), "M+K 5% K"))
mixes.append(((M, K), (0.8, 0.2), "M+K 20% K"))
mixes.append(((M, K), (0.5, 0.5), "M+K 50% K"))
while len(mixes) < 24:
    mixes.append(((W, Y), (0.5, 0.5), "unused"))
assert len(mixes) == 24
slot = {i + 6: m for i, m in enumerate(mixes)}
s = json.load(
    open(
        "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/v2/Metadata/project_settings.config"
    )
)
s["flush_into_infill"] = "0"
n = len(s["filament_colour"])
for k, v in list(s.items()):
    if not isinstance(v, list) or k == "filament_self_index":
        continue
    if k == "flush_volumes_matrix":
        M_ = [v[i * n : (i + 1) * n] for i in range(n)]
        idx = PERM + list(range(5, n))
        s[k] = [M_[idx[i]][idx[j]] for i in range(n) for j in range(n)]
        continue
    if k == "different_settings_to_system":
        f = v[1 : 1 + n]
        s[k] = [v[0]] + [f[i] for i in PERM] + f[5:] + v[1 + n :]
        continue
    if len(v) % n == 0 and len(v) >= n:
        b = len(v) // n
        s[k] = (
            sum([v[PERM[i] * b : (PERM[i] + 1) * b] for i in range(5)], []) + v[5 * b :]
        )
if VARIANT == "lowretract":
    s["filament_retraction_length"] = ["0.05"] * len(s["filament_retraction_length"])
    s["retraction_length"] = (
        ["0.05"] * len(s["retraction_length"])
        if isinstance(s.get("retraction_length"), list)
        else s.get("retraction_length")
    )
for i, (comp, rat, lab) in enumerate(mixes):
    j = i + 5
    comp, rat = zip(*sorted(zip(comp, rat)))
    s["filament_mixed_components"][j] = ",".join(map(str, comp))
    s["filament_mixed_sublayer_ratios"][j] = ",".join("%.4f" % r for r in rat)
    col = blend_color_multi(
        [s["filament_colour"][c - 1] for c in comp], [round(r * 100) for r in rat]
    )
    s["filament_colour"][j] = col
    s["filament_multi_colour"][j] = col
    s["filament_is_mixed"][j] = "1"
json.dump(s, open(OUT + "/Metadata/project_settings.config", "w"), indent=4)
# ---- rows: list of (extruder, extra part settings, label), left to right ----
core = lambda f, loops=3: {
    "wall_loops": str(loops),
    "sparse_infill_filament": str(f),
    "solid_infill_filament": str(f),
    "sparse_infill_density": "100%",
}
row1 = [
    (6, {}, "C+K 5% K"),
    (7, {}, "C+K 20% K"),
    (8, {}, "C+K 50% K"),
    (9, {}, "M+K 5% K"),
    (10, {}, "M+K 20% K"),
    (11, {}, "M+K 50% K"),
]
FIN_IDX = ()
print([r[2] for r in row1])
row2 = [(i, {}, slot[i][2]) for i in range(14, 26)] + [(W, {}, "W reference")]
row3 = [(i, {}, slot[i][2]) for i in range(26, 30)] + [
    (C, {}, "C"),
    (M, {}, "M"),
    (Y, {}, "Y"),
    (K, {}, "K"),
    (W, {}, "W"),
    (W, {}, "W"),
    (Y, {}, "Y"),
    (W, {}, "W"),
    (Y, {}, "Y"),
]
# x order of component object ids within a row (base offsets for object 17)
xs = {
    3: -22.2,
    4: -33.4,
    5: 0.1,
    6: -44.6,
    7: 22.4,
    8: -11.1,
    9: 33.6,
    10: -55.7,
    11: 55.9,
    12: -66.9,
    13: 67.1,
    14: 11.3,
    15: 44.8,
}
order = sorted(xs, key=xs.get)  # object ids left->right
# ---- new mesh file for row 3 ----
t = open(OUT + "/3D/Objects/object_197.model").read()
for oid in range(16, 2, -1):
    t = t.replace(f'<object id="{oid}"', f'<object id="{oid+30}"')
t = t.replace('p:UUID="00c5', 'p:UUID="00c7')
open(OUT + "/3D/Objects/object_199.model", "w").write(t)
os.remove(OUT + "/3D/Objects/object_10.model")
m = open(OUT + "/3D/3dmodel.model").read()
m = re.sub(r'\s*<object id="2".*?</object>', "", m, flags=re.S)
m = re.sub(r'\s*<item objectid="2"[^>]*/>', "", m)
blk = re.search(r'(\s*<object id="17".*?</object>)', m, re.S).group(1)
nb = (
    blk.replace('<object id="17"', '<object id="47"')
    .replace("000000c5-", "000000c7-")
    .replace("object_197.model", "object_199.model")
    .replace('p:UUID="00c5', 'p:UUID="00c7')
)
nb = re.sub(r'objectid="(\d+)"', lambda q: 'objectid="%d"' % (int(q.group(1)) + 30), nb)
m = m.replace(blk, blk + nb)
m = m.replace(
    " </build>",
    '  <item objectid="47" p:UUID="0000002f-b1ec-4553-aec9-835e5b724bb4" transform="1 0 0 0 1 0 0 0 1 166.920958 106.0 4" printable="1"/>\n </build>',
)
open(OUT + "/3D/3dmodel.model", "w").write(m)
r = (
    open(OUT + "/3D/_rels/3dmodel.model.rels")
    .read()
    .replace("object_10.model", "object_199.model")
)
open(OUT + "/3D/_rels/3dmodel.model.rels", "w").write(r)
# ---- model_settings ----
ms = open(OUT + "/Metadata/model_settings.config").read()
ms = re.sub(r'\s*<object id="2">.*?</object>', "", ms, flags=re.S)
ms = re.sub(
    r'\s*<model_instance>\s*<metadata key="object_id" value="2"/>.*?</model_instance>',
    "",
    ms,
    flags=re.S,
)
ms = re.sub(r'\s*<assemble_item object_id="2"[^>]*/>', "", ms)
ob17 = re.search(r'(\s*<object id="17">.*?</object>)', ms, re.S).group(1)
ob47 = ob17.replace('<object id="17">', '<object id="47">').replace(
    'value="Assembly"', 'value="Calibration row 3"', 1
)
ob47 = re.sub(
    r'<part id="(\d+)"', lambda q: '<part id="%d"' % (int(q.group(1)) + 30), ob47
)
ob47 = re.sub(r'uuid="[^"]*"', "", ob47)
ms = ms.replace(ob17, ob17 + ob47)
ms = ms.replace(
    "  </plate>",
    '    <model_instance>\n      <metadata key="object_id" value="47"/>\n      <metadata key="instance_id" value="0"/>\n      <metadata key="identify_id" value="634"/>\n    </model_instance>\n  </plate>',
)


def set_part(ms, pid, ext, extra, label):
    def f(q):
        b = q.group(0)
        b = re.sub(r'(<metadata key="extruder" value=")\d+(")', r"\g<1>%d\2" % ext, b)
        b = re.sub(
            r'(<metadata key="name" value=")[^"]*(")', r"\g<1>%s\2" % label, b, count=1
        )
        add = "".join(
            f'\n      <metadata key="{k}" value="{v}"/>' for k, v in extra.items()
        )
        return b.replace("\n      <mesh_stat", add + "\n      <mesh_stat")

    n = len(re.findall(r'<part id="%d" .*?</part>' % pid, ms, re.S))
    assert n == 1, (pid, n)
    return re.sub(r'<part id="%d" .*?</part>' % pid, f, ms, flags=re.S)


USED = order[3:9]
UNUSED = [o for o in order if o not in USED]
for off, row in ((0, row1), (15, row2), (30, row3)):
    for oid, (ext, extra, lab) in zip(USED if off == 0 else order, row):
        ms = set_part(ms, oid + off, ext, extra, lab)
for obj, name in (("17", "Row 1"), ("32", "Row 2"), ("47", "Row 3")):
    ms = re.sub(
        r'(<object id="%s">\s*<metadata key="name" value=")[^"]*' % obj,
        r"\g<1>" + name,
        ms,
    )
open(OUT + "/Metadata/model_settings.config", "w").write(ms)
for f in ("plate_1.json",):
    os.remove(OUT + "/Metadata/" + f)
# ---- quick version: one row, half-height nubs ----
m = open(OUT + "/3D/3dmodel.model").read()
for oid in ("32", "47"):
    m = re.sub(r'\s*<object id="%s".*?</object>' % oid, "", m, flags=re.S)
    m = re.sub(r'\s*<item objectid="%s"[^>]*/>' % oid, "", m)


def half(q):
    t = q.group(1).split()
    if t[0] == "1":
        t[8] = "1"
        t[11] = "0"  # prism nubs: unscaled, mesh itself spans z -4..3
    elif t[0] == "0.8":
        t[0] = "0.43"  # shorten base bar to about 86 mm for the 7 centered nubs
    return 'transform="' + " ".join(t) + '"'


# ---- replace dome mesh with a roof prism: vertical faces front/back (3 mm above bar), 45 deg roof ----
import numpy as np

prof = [(-3, -4), (3, -4), (3, 0), (0, 3), (-3, 0)]
V = [(x, y, z) for x in (-4, 4) for (y, z) in prof]
T = []
T += [(0, 2, 1), (0, 3, 2), (0, 4, 3)]  # x=-4 cap
T += [(5, 6, 7), (5, 7, 8), (5, 8, 9)]  # x=+4 cap
for i in range(5):
    j = (i + 1) % 5
    T += [(i, i + 1 + 5 - 1 + 1 - 1 if False else i, 0)] if False else []
    T += [(i, j, j + 5), (i, j + 5, i + 5)]
V = np.array(V, float)
vol = sum(np.dot(V[a], np.cross(V[b], V[c])) for a, b, c in T) / 6
if vol < 0:
    T = [(a, c, b) for a, b, c in T]
print("prism volume", abs(vol))
mesh = (
    "<mesh><vertices>"
    + "".join(f'<vertex x="{x:g}" y="{y:g}" z="{z:g}"/>' for x, y, z in V)
    + "</vertices><triangles>"
    + "".join(f'<triangle v1="{a}" v2="{b}" v3="{c}"/>' for a, b, c in T)
    + "</triangles></mesh>"
)
ob = open(OUT + "/3D/Objects/object_197.model").read()
for oid in range(3, 16):
    ob = re.sub(
        r'(<object id="%d"[^>]*>\s*)<mesh>.*?</mesh>' % oid,
        lambda q: q.group(1) + mesh,
        ob,
        flags=re.S,
    )
open(OUT + "/3D/Objects/object_197.model", "w").write(ob)
blk = re.search(r'<object id="17".*?</object>', m, re.S).group(0)
m = m.replace(blk, re.sub(r'transform="([^"]*)"', half, blk))
for i in FIN_IDX:
    oid = USED[i]
    m = re.sub(
        r'(<component [^>]*objectid="%d"[^>]*transform=")([^"]*)"' % oid,
        lambda q: q.group(1)
        + " ".join([v if k != 4 else "0.2" for k, v in enumerate(q.group(2).split())])
        + '"',
        m,
    )
open(OUT + "/3D/3dmodel.model", "w").write(m)
for f in ("object_198.model", "object_199.model"):
    os.remove(OUT + "/3D/Objects/" + f)
r = open(OUT + "/3D/_rels/3dmodel.model.rels").read()
r = re.sub(r'\s*<Relationship Target="/3D/Objects/object_19[89].model"[^>]*/>', "", r)
open(OUT + "/3D/_rels/3dmodel.model.rels", "w").write(r)
ms = open(OUT + "/Metadata/model_settings.config").read()
for oid in ("32", "47"):
    ms = re.sub(r'\s*<object id="%s">.*?</object>' % oid, "", ms, flags=re.S)
    ms = re.sub(
        r'\s*<model_instance>\s*<metadata key="object_id" value="%s"/>.*?</model_instance>'
        % oid,
        "",
        ms,
        flags=re.S,
    )
    ms = re.sub(r'\s*<assemble_item object_id="%s"[^>]*/>' % oid, "", ms)
blk = re.search(r"<assemble>.*?</assemble>", ms, re.S)
ms = ms.replace('face_count="6984"', 'face_count="16"')
for oid in UNUSED:
    ms = re.sub(r'\s*<part id="%d" .*?</part>' % oid, "", ms, flags=re.S)
m = open(OUT + "/3D/3dmodel.model").read()
for oid in UNUSED:
    m = re.sub(r'\s*<component [^>]*objectid="%d"[^>]*/>' % oid, "", m)
open(OUT + "/3D/3dmodel.model", "w").write(m)
ob = open(OUT + "/3D/Objects/object_197.model").read()
for oid in UNUSED:
    ob = re.sub(r'\s*<object id="%d"[^>]*>.*?</object>' % oid, "", ob, flags=re.S)
open(OUT + "/3D/Objects/object_197.model", "w").write(ob)
# ---- replace the long notched bar with a rounded rectangle fitted to the used nubs ----
import math

cx = [xs[o] for o in USED]
x0, x1 = min(cx) - 4 - 3, max(cx) + 4 - 3 + 3 + 3
y0, y1 = -0.938 - 3 - 3, -0.938 + 3 + 3
x1 = max(cx) + 4 + 3
rad = 3.0
pts = []
for ccx, ccy, a0 in (
    (x1 - rad, y1 - rad, 0),
    (x0 + rad, y1 - rad, 90),
    (x0 + rad, y0 + rad, 180),
    (x1 - rad, y0 + rad, 270),
):
    for k in range(9):
        a = math.radians(a0 + k * 90 / 8)
        pts.append((ccx + rad * math.cos(a), ccy + rad * math.sin(a)))
n = len(pts)
V = (
    [(x, y, -4.0) for x, y in pts]
    + [(x, y, -3.0) for x, y in pts]
    + [((x0 + x1) / 2, (y0 + y1) / 2, -4.0), ((x0 + x1) / 2, (y0 + y1) / 2, -3.0)]
)
cb, ct = 2 * n, 2 * n + 1
T = []
for k in range(n):
    j = (k + 1) % n
    T += [(cb, j, k), (ct, n + k, n + j), (k, j, n + j), (k, n + j, n + k)]
mesh = (
    "<mesh><vertices>"
    + "".join(f'<vertex x="{x:.4f}" y="{y:.4f}" z="{z:g}"/>' for x, y, z in V)
    + "</vertices><triangles>"
    + "".join(f'<triangle v1="{a}" v2="{b}" v3="{c}"/>' for a, b, c in T)
    + "</triangles></mesh>"
)
ob = open(OUT + "/3D/Objects/object_197.model").read()
ob = re.sub(
    r'(<object id="16"[^>]*>\s*)<mesh>.*?</mesh>',
    lambda q: q.group(1) + mesh,
    ob,
    flags=re.S,
)
open(OUT + "/3D/Objects/object_197.model", "w").write(ob)
m = open(OUT + "/3D/3dmodel.model").read()
m = re.sub(
    r'(<component [^>]*objectid="16"[^>]*transform=")[^"]*"',
    r'\g<1>1 0 0 0 1 0 0 0 1 0 0 0"',
    m,
)
open(OUT + "/3D/3dmodel.model", "w").write(m)
ms = re.sub(
    r'(<part id="16" .*?face_count=")\d+',
    lambda q: q.group(1) + str(len(T)),
    ms,
    flags=re.S,
)
open(OUT + "/Metadata/model_settings.config", "w").write(ms)
print("base", round(x0, 1), round(x1, 1), round(y0, 1), round(y1, 1), "tris", len(T))
open(OUT + "/Metadata/model_settings.config", "w").write(ms)
# ---- zip ----
dst = "project/test-prints/P3C quick black with C and M.3mf"
os.makedirs(os.path.dirname(dst), exist_ok=True)
with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as z:
    for root, _, files in os.walk(OUT):
        for fn in files:
            p = os.path.join(root, fn)
            z.write(p, os.path.relpath(p, OUT))
# legend
if VARIANT == "swapped":
    with open("project/test-prints/P3C quick slot-order test - legend.md", "w") as L:
        L.write(
            "# P3C quick slot-order test\n\nFilament slots are reordered: 1 black, 2 yellow, 3 magenta, 4 cyan, 5 white. In sublayer mode the higher slot prints on top, so black now prints under yellow, and yellow under magenta. Map each slot to the nozzle holding that filament when you send the print. Default retraction. Nubs are roof prisms: a vertical face front and back (3 mm tall) under a 45 degree roof, so vertical and sloped surfaces can be measured separately. Photograph straight on at nub height for the vertical faces, and from about 45 degrees above for the roofs. Seven nubs (Y+K series plus pure Y, K, W; magenta dropped so only 3 filaments print). Left to right, left to right:\n\n"
            + "\n".join(f"{i+1}. {lab}" for i, (e, x, lab) in enumerate(row1))
            + "\n"
        )
print("ok", VARIANT)
