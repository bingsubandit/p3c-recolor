#!/usr/bin/env python3
"""Summarize a Bambu Studio sliced file (.gcode.3mf or plain .gcode) per layer.

Prints, for each layer: Z, layer height, and extrusion per (tool, Z, feature) with the XY
extent, excluding the prime tower. Use it to check sub-layer splits, which filament prints
which region, and merged infill across parts. See docs/bambu-studio-notes.md.

Usage: gcode_check.py FILE [--layers 0,5,12] [--settings key1,key2]
"""

import argparse, collections, re, zipfile


def read_gcode(path):
    if path.endswith(".3mf"):
        with zipfile.ZipFile(path) as z:
            name = next(n for n in z.namelist() if n.endswith(".gcode"))
            return z.read(name).decode("utf-8", "replace").splitlines()
    return open(path, encoding="utf-8", errors="replace").read().splitlines()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("file")
    ap.add_argument("--layers", help="comma-separated layer indices (default: all)")
    ap.add_argument(
        "--settings",
        default="layer_height,top_shell_layers,bottom_shell_layers,"
        "sparse_infill_density,sparse_infill_pattern,enable_mixed_color_sublayer,enable_prime_tower",
    )
    a = ap.parse_args()
    lines = read_gcode(a.file)
    want = set(a.settings.split(","))
    for ln in lines:
        m = re.match(r"^; (\w+) = (.*)$", ln)
        if m and m.group(1) in want:
            print(f"{m.group(1)} = {m.group(2)[:120]}")
    layers, cur, tool, x, y, z, feat = [], None, None, 0.0, 0.0, 0.0, ""
    for ln in lines:
        if ln.startswith("; CHANGE_LAYER"):
            cur = {"z": None, "h": None, "agg": collections.OrderedDict()}
            layers.append(cur)
            continue
        m = re.match(r"^T(\d+)\b", ln)
        if m and int(m.group(1)) < 1000:
            tool = int(m.group(1))
        if ln.startswith("; FEATURE:"):
            feat = ln.split(":", 1)[1].strip()
        if cur is None:
            continue
        if ln.startswith("; Z_HEIGHT:"):
            cur["z"] = float(ln.split(":")[1])
        elif ln.startswith("; LAYER_HEIGHT:") and cur["h"] is None:
            cur["h"] = float(ln.split(":")[1])
        if re.match(r"^G[0-3] ", ln):
            mx, my, mz = (re.search(rf" {c}([-\d.]+)", ln) for c in "XYZ")
            if mx:
                x = float(mx.group(1))
            if my:
                y = float(my.group(1))
            if mz:
                z = float(mz.group(1))
            me = re.search(r" E([\d.]+)", ln)
            if me and (mx or my) and "Prime" not in feat:
                k = (tool, round(z, 3), feat)
                r = cur["agg"].setdefault(k, [0.0, 1e9, -1e9, 1e9, -1e9])
                r[0] += float(me.group(1))
                r[1] = min(r[1], x)
                r[2] = max(r[2], x)
                r[3] = min(r[3], y)
                r[4] = max(r[4], y)
    pick = range(len(layers)) if not a.layers else [int(i) for i in a.layers.split(",")]
    for i in pick:
        L = layers[i]
        print(f'layer {i}  z={L["z"]}  h={L["h"]}')
        for (t, zz, f), (e, x0, x1, y0, y1) in L["agg"].items():
            if e > 0.02:
                print(
                    f"   T{t} (slot {t + 1}) z={zz:<7} {f:<26} E={e:7.3f}  x {x0:.0f}-{x1:.0f}  y {y0:.0f}-{y1:.0f}"
                )


if __name__ == "__main__":
    main()
