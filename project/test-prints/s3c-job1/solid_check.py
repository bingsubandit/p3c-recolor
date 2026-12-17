#!/usr/bin/env python3
"""Solid-volume check of a sliced s3c job-1 plate (python3 solid_check.py GCODE assignment.json A|B [bx by]).

Reads the G-code (relative extrusion, M83), assigns every extruding move to the object whose bed footprint contains its
end point (centre = bed centre + centre_from_bed_centre_mm, bed centre 128 128), and per object reports: tools used,
feature types, deposited filament volume as a share of the geometric volume, and the layers printed. A solid tile has
no sparse-infill feature, one tool only, and a volume share that does not fall with thickness (a 5 % sparse interior
would show a share well below the thin tiles'). Prime tower and flush moves lie outside every footprint and are skipped.
"""

import json, math, re, sys, collections

gcode, assign, plate = sys.argv[1:4]
bx, by = (
    (float(sys.argv[4]), float(sys.argv[5])) if len(sys.argv) > 5 else (128.0, 128.0)
)
items = next(p for p in json.load(open(assign))["plates"] if p["plate"] == plate)[
    "items"
]
boxes = []
for it in items:
    sx, sy, sz = it["size_mm"]
    cx, cy = it["centre_from_bed_centre_mm"]
    boxes.append(
        (
            it,
            bx + cx - sx / 2 - 0.6,
            bx + cx + sx / 2 + 0.6,
            by + cy - sy / 2 - 0.6,
            by + cy + sy / 2 + 0.6,
        )
    )
AREA = math.pi * 0.875**2
stat = {
    it["name"]: dict(
        tools=collections.Counter(), feat=collections.Counter(), vol=0.0, layers=set()
    )
    for it in items
}
tool, x, y, z, feat, line = 0, 0.0, 0.0, 0.0, "", None
nonshell = 0
for ln in open(gcode, errors="replace"):
    if ln.startswith("; FEATURE:"):
        feat = ln.split(":", 1)[1].strip()
        continue
    if re.match(r"T\d+\b", ln):
        tool = int(ln[1:].split()[0])
        continue
    if ln.startswith("; Z_HEIGHT:"):
        z = float(ln.split(":")[1])
        continue
    m = re.match(r"G[123]\s", ln)
    if not m:
        continue
    d = dict((w[0], w[1:]) for w in ln.split(";")[0].split()[1:] if len(w) > 1)
    if "X" in d:
        x = float(d["X"])
    if "Y" in d:
        y = float(d["Y"])
    e = float(d.get("E", 0) or 0)
    if e <= 0 or feat in ("Prime tower", "Custom", "Flush", "Wipe"):
        continue
    for it, x0, x1, y0, y1 in boxes:
        if x0 <= x <= x1 and y0 <= y <= y1:
            s = stat[it["name"]]
            s["tools"][tool] += 1
            s["feat"][feat] += e * AREA
            s["vol"] += e * AREA
            s["layers"].add(round(z, 2))
            break
for it in items:
    s = stat[it["name"]]
    sx, sy, sz = it["size_mm"]
    geo = sx * sy * sz if it["kind"] != "mask" else None
    if it["kind"] == "mask":
        geo = sx * sy * sz - 9 * 12 * 12 * sz
    share = s["vol"] / geo if geo else float("nan")
    print(
        f"{it['name'][:46]:46s} slot-tools {sorted(s['tools'])} layers {len(s['layers']):3d} filament/geometry {share:5.2f} "
        + ", ".join(
            f"{k} {v / s['vol'] * 100:.0f}%"
            for k, v in sorted(s["feat"].items(), key=lambda kv: -kv[1])
        )
    )
