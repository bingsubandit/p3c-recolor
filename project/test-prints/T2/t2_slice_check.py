# Slice check of T2: per unit, which tool prints which feature (extrusion length in mm of path) and the layer count.
# Usage: python3 t2_slice_check.py plate_1.gcode layout.json   (tool numbers 0-based: T0 = slot 1).
import collections
import json
import re
import sys

gc, lay = sys.argv[1], json.load(open(sys.argv[2]))
units = lay["units"]
tool, feat, layer = None, "", -1
acc = collections.defaultdict(lambda: collections.defaultdict(float))
zs = {}
x = y = 0.0
for ln in open(gc, errors="replace"):
    if ln.startswith("; CHANGE_LAYER"):
        layer += 1
        continue
    m = re.match(r"^; Z_HEIGHT: ([\d.]+)", ln)
    if m:
        zs[layer] = float(m.group(1))
    m = re.match(r"^T(\d+)\b", ln)
    if m and int(m.group(1)) < 1000:
        tool = int(m.group(1))
        continue
    if ln.startswith("; FEATURE:"):
        feat = ln.split(":", 1)[1].strip()
        continue
    if not re.match(r"^G[01] ", ln):
        continue
    mx, my, me = (re.search(rf" {a}([-\d.]+)", ln) for a in "XYE")
    nx = float(mx.group(1)) if mx else x
    ny = float(my.group(1)) if my else y
    if me and (mx or my) and feat != "Prime tower" and float(me.group(1)) > 0:
        px, py = (x + nx) / 2, (y + ny) / 2
        for i, u in enumerate(units):
            if u["x0"] <= px <= u["x1"] and u["y0"] <= py <= u["y1"]:
                acc[i][(tool + 1, feat)] += ((nx - x) ** 2 + (ny - y) ** 2) ** 0.5
                break
    x, y = nx, ny
print("layers", layer + 1, "last z", max(zs.values()))
for i, u in enumerate(units):
    row = acc[i]
    print(
        f"{u['piece']} {u['label']:<22} slot {u['slot']:>2}: "
        + ", ".join(
            f"S{t}:{f.split()[0][:4]}{f.split()[-1][:3]}={v:.0f}"
            for (t, f), v in sorted(row.items())
        )
    )
