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
C, M, Y, K, W = 1, 2, 3, 4, 5
VARIANT = sys.argv[1]
# ---- mixed slot recipes (slots 6..29) ----
mixes = []
for a, b, nm in (
    (Y, K, "Y+K"),
    (W, M, "W+M"),
    (W, K, "W+K"),
    (W, C, "W+C"),
    (Y, C, "Y+C"),
    (C, M, "C+M"),
):
    for p in (2, 5, 10, 20):
        mixes.append(((a, b), (1 - p / 100, p / 100), f'{nm} {p}% {"CMYKW"[b-1]}'))
assert len(mixes) == 24
slot = {i + 6: m for i, m in enumerate(mixes)}
s = json.load(
    open(
        "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/v2/Metadata/project_settings.config"
    )
)
s["flush_into_infill"] = "0"
if VARIANT == "lowretract":
    s["filament_retraction_length"] = ["0.05"] * len(s["filament_retraction_length"])
    s["retraction_length"] = (
        ["0.05"] * len(s["retraction_length"])
        if isinstance(s.get("retraction_length"), list)
        else s.get("retraction_length")
    )
for i, (comp, rat, lab) in enumerate(mixes):
    j = i + 5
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
row1 = [(i, {}, slot[i][2]) for i in range(6, 14)] + [
    (Y, {}, "Y"),
    (K, {}, "K"),
    (W, {}, "W"),
    (M, {}, "M"),
    (W, {}, "W"),
]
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


for off, row in ((0, row1), (15, row2), (30, row3)):
    for oid, (ext, extra, lab) in zip(order, row):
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
    if t[0] == "1":  # nub components (base bar has 0.8 scale)
        t[8] = "0.5"
        t[11] = str(float(t[11]) * 0.5 - 2)
    return 'transform="' + " ".join(t) + '"'


blk = re.search(r'<object id="17".*?</object>', m, re.S).group(0)
m = m.replace(blk, re.sub(r'transform="([^"]*)"', half, blk))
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
open(OUT + "/Metadata/model_settings.config", "w").write(ms)
# ---- zip ----
dst = f"project/test-prints/P3C quick low-dose test - {VARIANT}.3mf"
os.makedirs(os.path.dirname(dst), exist_ok=True)
with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as z:
    for root, _, files in os.walk(OUT):
        for fn in files:
            p = os.path.join(root, fn)
            z.write(p, os.path.relpath(p, OUT))
# legend
if VARIANT == "lowretract":
    with open("project/test-prints/P3C quick low-dose test - legend.md", "w") as L:
        L.write(
            "# P3C quick low-dose test\n\nOne row of half-height nubs, left to right (lowest X first). Retraction is 0.05 mm for every filament; compare with the Y+K nubs from the first test print, which used 0.4 mm.\n\n"
            + "\n".join(f"{i+1}. {lab}" for i, (e, x, lab) in enumerate(row1))
            + "\n"
        )
print("ok", VARIANT)
