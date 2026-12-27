#!/usr/bin/env python3
"""Filament per object, slot and layer of a split export against each object exported alone (U.19 step 5).

Usage: compare.py DIR, where DIR/out/<fixture>.split/ and DIR/out/<fixture>.alone<item>/ hold the plate_*.gcode of
`bambu-studio-cli --slice 0` on the files of app/sims/split_slice.sim.ts. Objects are told apart by their model labels
(118 + build item); a plate with one printed object has none.
"""

import re, sys, collections, glob, os


def read(path):
    """(label, tool, layer z) -> mm of filament; label None: outside every object (tower excluded)"""
    out = collections.defaultdict(float)
    tool = label = None
    z = None
    feat = ""
    started = False
    for ln in open(path, errors="replace"):
        m = re.match(r"T(\d+)\b", ln)
        if m and int(m[1]) < 16:
            tool = int(m[1])
            continue
        if ln.startswith("; CHANGE_LAYER"):
            started = True
        elif ln.startswith("; Z_HEIGHT:"):
            z = round(float(ln.split(":")[1]), 3)
        elif ln.startswith("; FEATURE:"):
            feat = ln.split(":", 1)[1].strip()
        elif ln.startswith("; start printing object"):
            label = int(ln.rsplit(":", 1)[1])
        elif ln.startswith("; stop printing object"):
            label = None
        elif ln.startswith("; EXECUTABLE_BLOCK_END") or ln.startswith("; MACHINE_END"):
            started = False
        elif (
            started
            and re.match(r"G[123] ", ln)
            and (label is not None or feat not in ("Prime tower", "Custom"))
        ):
            e = re.search(r" E(-?[\d.]+)", ln)
            if e and float(e[1]) > 0 and re.search(r" [XY]-?[\d.]", ln):
                out[label, tool, z] += float(e[1])
    return out


def files(name):
    return sorted(glob.glob(f"{name}/plate_*.gcode"))


def load(name):
    total = collections.defaultdict(float)
    for f in files(name):
        for k, v in read(f).items():
            total[k] += v
    return total


fx = sys.argv[1]
for split in sorted(glob.glob(fx + "/out/*.split")):
    name = os.path.basename(split)[:-6]
    s = load(split)
    alones = {
        int(a.rsplit("alone", 1)[1]): load(a)
        for a in glob.glob(f"{fx}/out/{name}.alone*")
    }
    labels = sorted({k[0] for k in s if k[0] is not None})
    outside = sum(v for k, v in s.items() if k[0] is None)
    for i, a in sorted(alones.items()):
        alab = {k[0] for k in a if k[0] is not None}
        assert len(alab) <= 1
        mine = {
            (t, z): v
            for (l, t, z), v in s.items()
            if (l == 118 + i if labels else True)
        }
        ref = collections.defaultdict(float)
        for (l, t, z), v in a.items():
            if l is not None or not alab:
                ref[t, z] += v
        d = {k: mine.get(k, 0) - ref.get(k, 0) for k in set(mine) | set(ref)}
        worst = max(d, key=lambda k: abs(d[k]))
        tools = sorted({t for t, _ in ref})
        print(
            f"{name:11s} item {i}: layers {len({z for _,z in ref}):3d} tools {tools} split {sum(mine.values()):9.3f} alone {sum(ref.values()):9.3f} mm; max |diff| {abs(d[worst]):.3f} mm (T{worst[0]} z {worst[1]}); cells over 0.015: {sum(abs(v) > 0.015 for v in d.values())}/{len(d)}"
        )
    extra = [l for l in labels if l - 118 not in alones]
    print(
        f"{name:11s} labels {labels} unexpected {extra} outside objects {outside:.3f} mm"
    )
