# Wall check of the calibration card slice: for every cell, which tools print the OUTER wall loops of its front face
# (y within 0.6 mm of the face, x inside the cell, z inside the cell's rows). A cell passes when those tools are exactly
# the tools of its own recipe (a mix is printed as sub-layers of its components). Also lists the strips.
# Usage: python3 card_slice_check.py plate_1.gcode layout.json   (layout.json from `CARD_OUT=dir npx vitest run card.test.ts`)
import collections
import json
import re
import sys

gc, lay = sys.argv[1], json.load(open(sys.argv[2]))
face = lay["yFace"]
tool, feat, z = None, "", 0.0
x = y = 0.0
seen = {c["index"]: collections.Counter() for c in lay["cells"]}
strip_seen = collections.defaultdict(collections.Counter)
for ln in open(gc, errors="replace"):
    m = re.match(r"^; Z_HEIGHT: ([\d.]+)", ln)
    if m:
        z = float(m.group(1))
    m = re.match(r"^T(\d+)\b", ln)
    if m and int(m.group(1)) < 1000:
        tool = int(m.group(1))
        continue
    if ln.startswith("; FEATURE:"):
        feat = ln.split(":", 1)[1].strip()
        continue
    m = re.match(r"^;Z:([\d.]+)", ln)
    if m:
        z = float(m.group(1))
    if not re.match(r"^G[01] ", ln):
        continue
    mx, my, me = (re.search(rf" {a}([-\d.]+)", ln) for a in "XYE")
    nx = float(mx.group(1)) if mx else x
    ny = float(my.group(1)) if my else y
    if me and (mx or my) and feat == "Outer wall" and float(me.group(1)) > 0:
        px, py = (x + nx) / 2, (y + ny) / 2
        if abs(py - face) < 0.6 and abs(ny - y) < 0.05:  # a segment along the face
            for c in lay["cells"]:
                if (
                    c["x0"] + 0.5 < px < c["x1"] - 0.5
                    and c["z0"] + 0.1 < z < c["z1"] - 0.1
                ):
                    seen[c["index"]][tool] += ((nx - x) ** 2 + (ny - y) ** 2) ** 0.5
            for i, s in enumerate(lay["strips"]):
                if s["x0"] + 0.4 < px < s["x1"] - 0.4:
                    strip_seen[i][tool] += ((nx - x) ** 2 + (ny - y) ** 2) ** 0.5
    x, y = nx, ny
bad = 0
for c in lay["cells"]:
    got = {t for t, v in seen[c["index"]].items() if v > 1.0}
    ok = got == set(c["tools"])
    bad += not ok
    print(
        f"cell {c['index']:>2} {c['label']:<14} want tools {sorted(c['tools'])} got {sorted(got)} {'OK' if ok else 'MISMATCH'}"
    )
for i, s in enumerate(lay["strips"]):
    print(
        f"strip {i + 1} {s['kind']:<5} tools {dict((t, round(v)) for t, v in strip_seen[i].items())}"
    )
print("ALL CELLS OK" if not bad else f"{bad} CELL(S) MISMATCH")
