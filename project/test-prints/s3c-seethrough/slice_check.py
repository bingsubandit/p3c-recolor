#!/usr/bin/env python3
"""Slice check of the see-through plate: python3 slice_check.py GCODE layout.json [out.json]

Reads the G-code (relative extrusion). Every extruding move (prime tower and flush excluded) is assigned to the piece
whose bed footprint holds its end point. Per piece and layer it records which filament prints, in which order and with
which sub-layer height; per piece the laid plastic as a share of the geometric volume and the feature types. Exit 1 if a
tile holds a filament it should not, has sparse infill, misses a layer, or a mixed layer has the wrong order or dose.
Heights are read to the G-code's two decimals. Tile n of layout.json; bed centre 128, 128.
"""

import collections
import json
import math
import re
import sys

gcode, layout_file = sys.argv[1:3]
layout = json.load(open(layout_file))
AREA = math.pi * 0.875**2
LAYER = 0.2
BASE = 0.2
slots = layout["slots"]  # 1-based; the G-code tool is slot - 1


def box(cx, cy, w, h, grow=0.3):
    return (
        128 + cx - w / 2 - grow,
        128 + cx + w / 2 + grow,
        128 + cy - h / 2 - grow,
        128 + cy + h / 2 + grow,
    )


pieces = {}
for p in layout["pieces"]:
    standing = p.get("standing", False)
    w, h = (p["size"][0], p["t"]) if standing else p["size"]
    height = p["size"][1] if standing else p["t"]
    pieces[f"{p['n']} {p['id']}"] = dict(
        box=box(*p["bed_from_centre"], w, h),
        vol=w * h * height,
        height=height,
        mat=p["mat"],
    )
bw, bh = layout["boards"]["size"]
mw, mh = layout["mask"]["size"]
windows = [
    (17 + i * 26, 16 + j * 26) for j in (2, 1, 0) for i in range(4)
]  # s3cPlate.WINDOWS
for name, at, w, h, t, cut in (
    ("black board", "black", bw, bh, layout["boards"]["black_t"], 0),
    ("white board", "white", bw, bh, layout["boards"]["white_t"], 0),
    ("mask", "mask", mw, mh, layout["mask"]["t"], 12 * 12 * 12),
):
    pieces[name] = dict(
        box=box(*layout["bed"][at], w, h),
        vol=(w * h - cut) * t,
        height=t,
        mat=name,
    )

data = {
    k: dict(layers=collections.OrderedDict(), feat=collections.Counter())
    for k in pieces
}
tool, x, y, z, lh, feat = None, 0.0, 0.0, 0.0, LAYER, ""
window_hits = 0
for line in open(gcode, errors="replace"):
    if line.startswith(";"):
        if line.startswith("; FEATURE:"):
            feat = line.split(":", 1)[1].strip()
        elif line.startswith("; Z_HEIGHT:"):
            z = round(float(line.split(":")[1]), 3)
        elif line.startswith("; LAYER_HEIGHT:"):
            lh = float(line.split(":")[1])
        continue
    m = re.match(r"T(\d+)\b", line)
    if m and int(m.group(1)) < 255:
        tool = int(m.group(1))
        continue
    if not re.match(r"G[0-3]\s", line):
        continue
    words = dict((w[0], w[1:]) for w in line.split(";")[0].split()[1:] if len(w) > 1)
    nx, ny = float(words.get("X", x)), float(words.get("Y", y))
    moved = "X" in words or "Y" in words
    e = float(words.get("E", 0) or 0)
    px, py = (x + nx) / 2, (y + ny) / 2
    x, y = nx, ny
    if e <= 0 or not moved or feat in ("Prime tower", "Custom", "Flush", "Wipe", ""):
        continue
    for name, p in pieces.items():
        x0, x1, y0, y1 = p["box"]
        if x0 <= px <= x1 and y0 <= py <= y1:
            d = data[name]
            lay = d["layers"].setdefault(z, [])
            if not lay or lay[-1][0] != tool or lay[-1][1] != lh:
                lay.append([tool, lh, 0.0])
            lay[-1][2] += e * AREA
            d["feat"][feat] += e * AREA
            break

problems = []
report = {}
for name, p in pieces.items():
    d = data[name]
    n_layers = round(p["height"] / LAYER)
    if len(d["layers"]) != n_layers:
        problems.append(f"{name}: {len(d['layers'])} layers, expected {n_layers}")
    total = sum(s[2] for lay in d["layers"].values() for s in lay)
    share = total / p["vol"]
    seqs = collections.Counter()
    for zz, lay in sorted(d["layers"].items()):
        seq = tuple((t + 1, round(h, 3)) for t, h, _ in lay)
        seqs[seq] += 1
        mat = p["mat"]
        if mat in layout["mixes"]:
            mix = layout["mixes"][mat]
            if zz <= BASE + 1e-6:
                want = [(slots["clear"], LAYER)]
            else:
                c = slots[mix["colour"]]
                want = [
                    (c, mix["share"] * LAYER),
                    (slots["clear"], (1 - mix["share"]) * LAYER),
                ]
            ok = len(seq) == len(want) and all(
                a[0] == b[0] and abs(a[1] - b[1]) <= 0.0101 for a, b in zip(seq, want)
            )
        elif mat in slots:
            ok = {s for s, _ in seq} == {slots[mat]}
        else:
            ok = True
        if not ok:
            problems.append(f"{name}: layer z {zz} is {seq}")
    feats = (
        {k: round(v / total, 3) for k, v in d["feat"].most_common()} if total else {}
    )
    if any("Sparse" in f or "Support" in f or "Bridge" in f for f in feats):
        problems.append(f"{name}: features {feats}")
    report[name] = dict(
        layers=len(d["layers"]),
        laid_over_geometry=round(share, 3),
        layer_sequences=[dict(slot_height=list(k), layers=v) for k, v in seqs.items()],
        features=feats,
    )
    print(
        f"{name:22s} layers {len(d['layers']):3d} laid/geometry {share:5.2f}  "
        + "; ".join(
            f"{v}x " + "+".join(f"s{s}:{h:g}" for s, h in k) for k, v in seqs.items()
        )[:110]
    )
if len(sys.argv) > 3:
    json.dump(dict(problems=problems, pieces=report), open(sys.argv[3], "w"), indent=1)
    open(sys.argv[3], "a").write("\n")
print("PROBLEMS:" if problems else "OK", *problems[:30], sep="\n")
sys.exit(1 if problems else 0)
