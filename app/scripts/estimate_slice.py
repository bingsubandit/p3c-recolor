#!/usr/bin/env python3
"""Slice every NAME.3mf in DIR with bambu-studio-cli (default process of the file) and write NAME.cli.json:
total and model time (s), grams per filament, layers, tool changes, the filament sequence per layer, and the time
of each feature. Usage: estimate_slice.py DIR [NAME ...]"""

import json, os, re, subprocess, sys, shutil

d = sys.argv[1]
names = sys.argv[2:] or sorted(f[:-4] for f in os.listdir(d) if f.endswith(".3mf"))
for n in names:
    sl = f"{d}/sl_{n}"
    shutil.rmtree(sl, ignore_errors=True)
    os.makedirs(sl)
    subprocess.run(
        ["bambu-studio-cli", "--slice", "0", "--outputdir", sl, f"{d}/{n}.3mf"],
        stdout=open(f"{sl}/log.txt", "w"),
        stderr=subprocess.STDOUT,
    )
    try:
        r = json.load(open(f"{sl}/result.json"))
        p = r["sliced_plates"][0]
    except Exception as e:
        print(n, "FAILED", e)
        continue
    g = open(f"{sl}/plate_1.gcode").read()
    head = g.split("; HEADER_BLOCK_END")[0]
    mt = re.search(r"model printing time: (?:(\d+)h )?(?:(\d+)m )?(\d+)s", head)
    model_s = (
        int(mt.group(1) or 0) * 3600 + int(mt.group(2) or 0) * 60 + int(mt.group(3))
    )
    body = g.split("; CONFIG_BLOCK_END")[-1]
    layers = re.split(r"^; CHANGE_LAYER", body, flags=re.M)[1:]
    seq = [[int(t) for t in re.findall(r"^T(\d+)\s*$", l, re.M)] for l in layers]
    # extruded filament volume (mm3) per feature, from the relative E moves of the G-code
    area = 3.14159265 * 1.75**2 / 4
    feat, tool, vol = None, 0, {}
    for line in body.split("\n"):
        if line.startswith("; FEATURE:"):
            feat = line[10:].strip()
        elif re.match(r"^T\d+\s*$", line):
            tool = int(line[1:])
        elif (
            line.startswith("G1 ")
            and " E" in line
            and (" X" in line or " Y" in line)
            and feat
        ):
            m = re.search(r" E(-?[\d.]+)", line)
            e = float(m.group(1)) if m else 0
            if e > 0:
                vol[feat] = vol.get(feat, 0) + e * area
    out = {
        "feature_mm3": vol,
        "name": n,
        "total_s": p["total_predication"],
        "model_s": model_s,
        "grams": [f["total_used_g"] for f in p["filaments"]],
        "filament_ids": [f.get("id") for f in p["filaments"]],
        "layers": len(layers),
        "toolchanges": sum(len(s) for s in seq),
        "tool_sequence": seq,
        "feature_s": p.get("feature_type_times", {}),
    }
    json.dump(out, open(f"{d}/{n}.cli.json", "w"))
    print(
        f"{n:16s} total {out['total_s']/60:7.1f} min  g {sum(out['grams']):7.2f}  layers {out['layers']:4d}  T {out['toolchanges']}"
    )
