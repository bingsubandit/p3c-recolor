# Read the sliced probe (s3b_probe_make.py): for sample columns on each face of every unit, every extrusion that
# passes within R mm of the column, top down: layer top (Z_HEIGHT), move Z (sub-layer top), tool (slot = T + 1),
# feature. Writes a compact JSON summary. Usage: python3 s3b_probe_read.py plate_1.gcode layout.json OUT.json
import json
import math
import re
import sys
from collections import defaultdict

R = 0.25
g, lay, out = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3]


def seg_dist(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    L2 = dx * dx + dy * dy
    t = 0 if L2 == 0 else max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / L2))
    return math.hypot(ax + t * dx - px, ay + t * dy - py)


cols = []  # (unit, face, px, py, zmin, zmax)
for u in lay["units"]:
    f = u["faces"]
    yc = (u["y0"] + u["y1"]) / 2
    cols += [
        (u["label"], "slope20", (f["slope20"][0] + f["slope20"][1]) / 2, yc, None),
        (u["label"], "top", (f["top"][0] + f["top"][1]) / 2, yc, None),
        (u["label"], "slope45", (f["slope45"][0] + f["slope45"][1]) / 2, yc, None),
        # front wall: the outer loop on the face y = y0, under the flat top; read at two heights
        (u["label"], "wall", (f["top"][0] + f["top"][1]) / 2, u["y0"] + 0.21, "outer"),
    ]

hits = defaultdict(list)
tool, feat, x, y, z, ztop, lh, layer = None, "", 0.0, 0.0, 0.0, 0.0, None, -1
for ln in open(g, encoding="utf-8", errors="replace"):
    if ln.startswith("; CHANGE_LAYER"):
        layer += 1
        continue
    m = re.match(r"^T(\d+)\b", ln)
    if m and int(m.group(1)) < 1000:
        tool = int(m.group(1))
    if ln.startswith("; FEATURE:"):
        feat = ln.split(":", 1)[1].strip()
    elif ln.startswith("; Z_HEIGHT:"):
        ztop = float(ln.split(":")[1])
    elif ln.startswith("; LAYER_HEIGHT:"):
        lh = float(ln.split(":")[1])
    if not re.match(r"^G[0-3] ", ln):
        continue
    mx, my, mz, me = (re.search(rf" {c}([-\d.]+)", ln) for c in "XYZE")
    nx = float(mx.group(1)) if mx else x
    ny = float(my.group(1)) if my else y
    if mz:
        z = float(mz.group(1))
    if (
        me
        and float(me.group(1)) > 0
        and (mx or my)
        and feat not in ("Prime tower", "Flush")
    ):
        for i, (lab, face, px, py, kind) in enumerate(cols):
            if seg_dist(px, py, x, y, nx, ny) < R:
                hits[i].append((round(ztop, 2), round(z, 3), tool + 1, feat, lh))
    x, y = nx, ny

res = []
for i, (lab, face, px, py, kind) in enumerate(cols):
    h = sorted(set(hits[i]), key=lambda t: (-t[0], -t[1]))
    if kind == "outer":
        h = [t for t in h if t[3] == "Outer wall"]
    # per layer top: ordered list of (slot, move z, feature), lowest sub-layer first (deposit order)
    per = defaultdict(list)
    for zt, zm, s, fe, lh in h:
        per[zt].append((s, zm, fe))
    layers = [
        {
            "z": zt,
            "deposits": [list(d) for d in sorted(set(per[zt]), key=lambda d: d[1])],
        }
        for zt in sorted(per, reverse=True)
    ]
    res.append(
        {
            "unit": lab,
            "face": face,
            "x": round(px, 2),
            "y": round(py, 2),
            "layers": layers,
        }
    )
json.dump(res, open(out, "w"), indent=1)


def short(fe):
    return {
        "Top surface": "TOP",
        "Internal solid infill": "solid",
        "Sparse infill": "sparse",
        "Outer wall": "outer",
        "Inner wall": "inner",
        "Bridge": "bridge",
        "Bottom surface": "bottom",
    }.get(fe, fe)


for r in res:
    print(f"== {r['unit']} | {r['face']} @({r['x']},{r['y']})")
    for L in r["layers"][: (12 if r["face"] != "wall" else 50)]:
        d = " ".join(f"{s}:{zm:.3f}:{short(fe)}" for s, zm, fe in L["deposits"])
        print(f"   z {L['z']:.2f}  {d}")
