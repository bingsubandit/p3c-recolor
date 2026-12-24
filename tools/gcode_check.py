#!/usr/bin/env python3
"""Summarize a Bambu Studio sliced file (.gcode.3mf or plain .gcode) per layer.

Prints, for each layer: Z, layer height, and extrusion per (tool, Z, feature) with the XY
extent, excluding the prime tower. Use it to check sub-layer splits, which filament prints
which region, and merged infill across parts. See docs/bambu-studio-notes.md.

Usage: gcode_check.py FILE [--layers 0,5,12] [--settings key1,key2]
       gcode_check.py FILE --cells layout.json [--json OUT] [--x-offset 68.5] [--z-offset 1.5]
                       [--y-front YFACE]   (one card of a multi-card plate; see below)

--cells: the sliced composition of every cell and strip of a calibration card. It reads the outer-wall
loops of the front face (the lower-y face; the back face is measured too and reported when it differs)
inside each cell or strip window (layers selected by their mid height, not by the raised Z of a
sub-layer). Sub-layers of a mixed slot print the same path once per component, each at its own height
(`; LAYER_HEIGHT:`, resolution 0.01 mm = 5 % of a 0.2 mm layer). The fraction of a tool is its
length-weighted mean height over the sum of the means. The extrusion share E per tool is also
reported (`extrusionShare`) but is not a height measure: the area of a line is nonlinear in its height
and filaments have their own flow ratios. Layout x and z are card coordinates; the card starts
`x-offset` mm after the object origin on the bed and `z-offset` mm (the foot) above the bed.
"""

import argparse, collections, re, zipfile


def read_gcode(path):
    if path.endswith(".3mf"):
        with zipfile.ZipFile(path) as z:
            name = next(n for n in z.namelist() if n.endswith(".gcode"))
            return z.read(name).decode("utf-8", "replace").splitlines()
    return open(path, encoding="utf-8", errors="replace").read().splitlines()


def card_cells(lines, layout, x_off, z_off, y_front=None):
    """Per cell and strip and face: per-tool E, outer-wall length and sub-layer heights."""
    segs = []  # (face_y, x_mid, layer mid z, layer, tool, E, length, comment_height)
    tool, feat, x, y, z, lay, hc, ztop = None, "", 0.0, 0.0, 0.0, -1, None, 0.0
    for ln in lines:
        if ln.startswith("; CHANGE_LAYER"):
            lay += 1
            continue
        m = re.match(r"^T(\d+)\b", ln)
        if m and int(m.group(1)) < 1000:
            tool = int(m.group(1))
        if ln.startswith("; FEATURE:"):
            feat = ln.split(":", 1)[1].strip()
        elif ln.startswith("; LAYER_HEIGHT:"):
            hc = float(ln.split(":")[1])
        elif ln.startswith("; Z_HEIGHT:"):
            ztop = float(
                ln.split(":")[1]
            )  # top of the layer: every sub-layer of it shares this
        if not re.match(r"^G[0-3] ", ln):
            continue
        mx, my, mz, me = (re.search(rf" {c}([-\d.]+)", ln) for c in "XYZE")
        nx = float(mx.group(1)) if mx else x
        ny = float(my.group(1)) if my else y
        if mz:
            z = float(mz.group(1))
        if (
            me
            and (mx or my)
            and feat == "Outer wall"
            and abs(ny - y) < 0.01
            and abs(nx - x) > 0.05
        ):
            segs.append(
                (
                    round(y, 2),
                    (x + nx) / 2,
                    ztop - 0.1,
                    lay,
                    tool,
                    float(me.group(1)),
                    abs(nx - x),
                    hc,
                )
            )
        x, y = nx, ny
    ys = sorted({s[0] for s in segs if s[2] > z_off + 0.3})  # above the foot
    if y_front is None:
        faces = {"front": ys[0], "back": ys[-1]}
    else:
        # one card of a multi-card plate: its faces are the wall rows nearest the front y and
        # front y + the card depth (both in bed mm); a row farther than 0.5 mm is no face
        depth = layout["depth"]
        faces = {}
        for fname, want in (("front", y_front), ("back", y_front + depth)):
            fy = min(ys, key=lambda v: abs(v - want))
            if abs(fy - want) > 0.5:
                raise SystemExit(f"no outer-wall row within 0.5 mm of {fname} y={want}")
            faces[fname] = fy
    out = {}
    regions = [(f"cell{c['index']}", c) for c in layout["cells"]] + [
        (f"strip{i}", dict(s, z0=0, z1=layout.get("height", 20)))
        for i, s in enumerate(layout["strips"])
    ]
    for name, c in regions:
        marg = 0.5 if name.startswith("cell") else 0.4
        res = {}
        for fname, fy in faces.items():
            acc = {}
            for sy, sx, sz, sl, t, e, ln_, h in segs:
                if sy != fy or not (
                    c["x0"] + x_off + marg < sx < c["x1"] + x_off - marg
                ):
                    continue
                if not (c["z0"] + z_off + 0.1 < sz < c["z1"] + z_off - 0.1):
                    continue
                a = acc.setdefault(
                    t, {"e": 0.0, "layers": set(), "h": 0.0, "hl": 0.0, "hs": set()}
                )
                a["hs"].add(h)
                a["e"] += e
                a["layers"].add(sl)
                a["h"] += h * ln_
                a["hl"] += ln_
            res[fname] = acc
        out[name] = res
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument(
        "--cells",
        help="layout.json of a calibration card: print the sliced composition",
    )
    ap.add_argument("--json", help="with --cells: write the result here")
    ap.add_argument(
        "--y-front",
        type=float,
        help="with --cells: bed y of this card's front face (layout_X.json yFace) when "
        "the plate has several cards; the back face is y + the layout's depth. "
        "Default: the plate's lowest and highest y (single card)",
    )
    ap.add_argument("--x-offset", type=float, default=68.5)
    ap.add_argument("--z-offset", type=float, default=1.5)
    ap.add_argument("file")
    ap.add_argument("--layers", help="comma-separated layer indices (default: all)")
    ap.add_argument(
        "--settings",
        default="layer_height,top_shell_layers,bottom_shell_layers,"
        "sparse_infill_density,sparse_infill_pattern,enable_mixed_color_sublayer,enable_prime_tower",
    )
    a = ap.parse_args()
    lines = read_gcode(a.file)
    if a.cells:
        import json

        res = card_cells(
            lines, json.load(open(a.cells)), a.x_offset, a.z_offset, a.y_front
        )
        table = {}
        for name, faces in res.items():
            row = {}
            for fname, acc in faces.items():
                tot = sum(v["e"] for v in acc.values())
                ts = sorted(acc)
                mh = [acc[t]["h"] / acc[t]["hl"] for t in ts]
                row[fname] = (
                    {
                        "comps": [t + 1 for t in ts],
                        "fractions": [round(h / sum(mh), 4) for h in mh],
                        "meanSublayerMm": [round(h, 4) for h in mh],
                        "distinctSublayerMm": [sorted(acc[t]["hs"]) for t in ts],
                        "extrusionShare": [round(acc[t]["e"] / tot, 4) for t in ts],
                        "layers": [len(acc[t]["layers"]) for t in ts],
                    }
                    if tot
                    else None
                )
            table[name] = row
            f = row["front"]
            same = "back same" if row["back"] == f else f"back {row['back']}"
            print(
                name,
                f and (f["comps"], f["fractions"], f["meanSublayerMm"], f["layers"]),
                same,
            )
        if a.json:
            json.dump(table, open(a.json, "w"), indent=1)
        return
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
