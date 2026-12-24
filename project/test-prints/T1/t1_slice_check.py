# Slice check of the T1 test print: per unit, which tool prints which feature in which layers (cap = 5 layers, infill
# tool, wall tool). Usage: python3 t1_slice_check.py plate_1.gcode layout.json   (tool numbers 0-based: T0 = slot 1).
import collections
import json
import re
import sys

gc, lay = sys.argv[1], json.load(open(sys.argv[2]))
units = lay["units"]
tool, feat, layer = None, "", -1
acc = collections.defaultdict(
    lambda: collections.defaultdict(lambda: collections.defaultdict(float))
)  # unit -> layer -> (tool, feature) -> length
x = y = 0.0
for ln in open(gc, errors="replace"):
    if ln.startswith("; CHANGE_LAYER"):
        layer += 1
        continue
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
                acc[i][layer][(tool, feat)] += ((nx - x) ** 2 + (ny - y) ** 2) ** 0.5
                break
    x, y = nx, ny
for i, u in enumerate(units):
    L = acc[i]
    top = [l for l in L if any(f == "Top surface" for _, f in L[l])]
    zt = max(top) if top else None
    row = f"{u['row']}:{u['label']:<22}"
    if u.get("cavity") is not None:
        # layers: cap = top layer and the 4 below; report features and tools of the 7 layers around the cap
        zt = max(top)
        row += f" top layer {zt}"
        for l in range(zt - 6, zt + 1):
            s = sorted({(t, f) for t, f in L[l]})
            row += f"\n    L{l}: " + ", ".join(
                f"T{t}:{f.split()[0][:3]}{f.split()[-1][:3]}={L[l][(t, f)]:.0f}"
                for t, f in s
            )
        sp = sorted({t for l in L for t, f in L[l] if f == "Sparse infill"})
        wl = sorted(
            {(t, f) for l in range(zt - 4, zt + 1) for t, f in L[l] if "wall" in f}
        )
        row += f"\n    sparse infill tools {sp}; wall tools in the cap layers {wl}"
    print(row)
