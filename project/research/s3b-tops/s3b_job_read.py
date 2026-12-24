# Read the sliced draft job (s3b_job_make.py): per unit and half (A = left, current; B = right, painted top recipe),
# the deposits in a column at the centre of the 20 degree slope, the flat top and the 45 degree face, and the outer
# wall loop of the front face. Usage: python3 s3b_job_read.py plate_1.gcode layout.json OUT.json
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


cols = []
for u in lay["units"]:
    f = u["faces"]
    for half, xc in (("A", (u["x0"] + u["xm"]) / 2), ("B", (u["xm"] + u["x1"]) / 2)):
        for face in ("slope20", "top", "slope45"):
            cols.append((u["label"], half, face, xc, sum(f[face]) / 2, False))
        cols.append((u["label"], half, "wall", xc, u["y0"] + 0.21, True))
hits = defaultdict(list)
tool, feat, x, y, z, ztop = None, "", 0.0, 0.0, 0.0, 0.0
for ln in open(g, encoding="utf-8", errors="replace"):
    m = re.match(r"^T(\d+)\b", ln)
    if m and int(m.group(1)) < 1000:
        tool = int(m.group(1))
    if ln.startswith("; FEATURE:"):
        feat = ln.split(":", 1)[1].strip()
    elif ln.startswith("; Z_HEIGHT:"):
        ztop = float(ln.split(":")[1])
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
        for i, c in enumerate(cols):
            if (not c[5] or feat == "Outer wall") and seg_dist(
                c[3], c[4], x, y, nx, ny
            ) < R:
                hits[i].append((round(ztop, 2), round(z, 3), tool + 1, feat))
    x, y = nx, ny
res = []
for i, (lab, half, face, px, py, _) in enumerate(cols):
    per = defaultdict(set)
    for zt, zm, s, fe in hits[i]:
        per[zt].add((s, zm, fe))
    layers = [
        {"z": zt, "deposits": [list(d) for d in sorted(per[zt], key=lambda d: d[1])]}
        for zt in sorted(per, reverse=True)
    ]
    res.append({"unit": lab, "half": half, "face": face, "layers": layers})
json.dump(res, open(out, "w"), indent=1)
short = {
    "Top surface": "TOP",
    "Internal solid infill": "solid",
    "Sparse infill": "sparse",
    "Outer wall": "outer",
    "Inner wall": "inner",
    "Bridge": "bridge",
    "Bottom surface": "bottom",
    "Floating vertical shell": "fvs",
    "Overhang wall": "overhang",
}
for r in res:
    top = r["layers"][:7]
    print(
        f"{r['unit']:<18} {r['half']} {r['face']:<8} "
        + " | ".join(
            f"{L['z']:.1f}:"
            + ",".join(f"{s}{short.get(fe, fe)[:5]}" for s, zm, fe in L["deposits"])
            for L in top
        )
    )
