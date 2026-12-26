#!/usr/bin/env python3
"""Measure the prime tower footprint with bambu-studio-cli.

Usage: measure_tower.py BASE.3mf WORKDIR FILAMENTS:HEIGHT[:TOWER_X:TOWER_Y] ...

WORKDIR must be under /tmp or /root (the slicer wrapper sees only those). BASE.3mf is an app export; only its project settings are used (its head count must be at least FILAMENTS). Each case
slices one object of FILAMENTS box columns (one part per filament, so every layer uses all of them) of the given
height and prints one JSON line: the box of every "Prime tower" extrusion relative to wipe_tower_x/y, and the tool
changes per layer (the table's key). Slices run one at a time behind the lock in $SLICE_LOCK; the G-code is deleted once read.
"""

import collections, json, os, re, shutil, subprocess, sys, zipfile

NS = 'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p"'
LOCK = os.environ.get("SLICE_LOCK", "/tmp/measure_tower.lock")
FACES = "021 032 456 467 015 054 126 165 237 276 304 347".split()
WIDTH, DEPTH, X0, Y0 = 36.0, 20.0, 150.0, 150.0  # well away from the tower


def plate(base, out, slots, h, tower):
    meshes, comps, parts = "", "", ""
    w = WIDTH / len(slots)
    for k, slot in enumerate(slots):
        x, i = X0 + k * w, k + 1
        v = [
            (x + dx * w, Y0 + dy * DEPTH, dz * h)
            for dz in (0, 1)
            for dx, dy in ((0, 0), (1, 0), (1, 1), (0, 1))
        ]
        meshes += (
            f'<object id="{i}" type="model"><mesh><vertices>'
            + "".join(f'<vertex x="{a:g}" y="{b:g}" z="{c:g}"/>' for a, b, c in v)
            + "</vertices><triangles>"
            + "".join(f'<triangle v1="{f[0]}" v2="{f[1]}" v3="{f[2]}"/>' for f in FACES)
            + "</triangles></mesh></object>"
        )
        comps += f'<component p:path="/3D/Objects/o.model" objectid="{i}"/>'
        parts += f'<part id="{i}" subtype="normal_part"><metadata key="name" value="c{i}"/><metadata key="extruder" value="{slot}"/></part>'
    head = f'<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" {NS}>'
    main = (
        f'{head}<metadata name="Application">BambuStudio-02.09.02.62</metadata><resources>'
        f'<object id="100" type="model"><components>{comps}</components></object></resources>'
        '<build><item objectid="100" printable="1"/></build></model>'
    )
    ms = (
        f'<config><object id="100"><metadata key="name" value="columns"/><metadata key="extruder" value="1"/>{parts}</object>'
        '<plate><metadata key="plater_id" value="1"/><model_instance><metadata key="object_id" value="100"/>'
        '<metadata key="instance_id" value="0"/><metadata key="identify_id" value="100"/></model_instance></plate></config>'
    )
    src = zipfile.ZipFile(base)
    ps = json.loads(src.read("Metadata/project_settings.config"))
    if tower:
        ps["wipe_tower_x"], ps["wipe_tower_y"] = [str(tower[0])], [str(tower[1])]
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for name in src.namelist():
            if (
                name.startswith("3D/Objects/")
                or name in ("3D/3dmodel.model", "3D/_rels/3dmodel.model.rels")
                or name.startswith("Metadata/model_settings")
            ):
                continue
            z.writestr(
                name,
                json.dumps(ps, indent=4)
                if name == "Metadata/project_settings.config"
                else src.read(name),
            )
        z.writestr("3D/3dmodel.model", main)
        z.writestr(
            "3D/Objects/o.model",
            f"{head}<resources>{meshes}</resources><build/></model>",
        )
        z.writestr(
            "3D/_rels/3dmodel.model.rels",
            '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Target="/3D/Objects/o.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>',
        )
        z.writestr("Metadata/model_settings.config", ms)
    return float(ps["wipe_tower_x"][0]), float(ps["wipe_tower_y"][0])


def read_gcode(path, tx, ty):
    box = [1e9, 1e9, -1e9, -1e9]
    x = y = None
    feature, tool, layer = "", None, 0
    changes = collections.Counter()
    for line in open(path):
        if line.startswith("; CHANGE_LAYER"):
            layer += 1
        elif line.startswith("; FEATURE:"):
            feature = line[10:].strip()
        elif m := re.match(r"T(\d+)\b", line):
            t = int(m[1])
            if t < 1000:
                if layer and t != tool:
                    changes[layer] += 1
                tool = t
        elif line[:3] in ("G1 ", "G2 ", "G3 "):
            px, py = x, y
            mx, my = re.search(r" X([-\d.]+)", line), re.search(r" Y([-\d.]+)", line)
            me = re.search(r" E([\d.]+)", line)
            x, y = float(mx[1]) if mx else x, float(my[1]) if my else y
            if (
                "rime tower" in feature
                and me
                and float(me[1]) > 0
                and (mx or my)
                and px is not None
                and py is not None
            ):
                for a, b in ((px, py), (x, y)):
                    box = [
                        min(box[0], a),
                        min(box[1], b),
                        max(box[2], a),
                        max(box[3], b),
                    ]
    common = collections.Counter(changes.values()).most_common(1)
    offsets = [
        round(box[0] - tx, 2),
        round(box[1] - ty, 2),
        round(box[2] - tx, 2),
        round(box[3] - ty, 2),
    ]
    return offsets, common[0][0] if common else 0


def case(base, work, spec):
    n, h, *tower = spec.split(":")
    slots = [int(v) for v in n.split("+")] if "+" in n else list(range(1, int(n) + 1))
    h = float(h)
    out = os.path.join(work, "out")
    shutil.rmtree(out, ignore_errors=True)
    os.makedirs(out)
    f = os.path.join(work, "plate.3mf")
    tx, ty = plate(base, f, slots, h, [float(v) for v in tower])
    run = subprocess.run(
        [
            "flock",
            LOCK,
            "timeout",
            "600",
            "bambu-studio-cli",
            "--slice",
            "0",
            "--debug",
            "2",
            "--outputdir",
            out,
            f,
        ],
        cwd=work,  # the CLI wrapper can only enter /tmp and /root
        capture_output=True,
        text=True,
    )
    if not os.path.exists(os.path.join(out, "result.json")):
        sys.exit(
            f"{spec}: no result (exit {run.returncode})\n{(run.stdout + run.stderr)[-3000:]}"
        )
    result = json.load(open(os.path.join(out, "result.json")))
    r = {
        "slots": slots,
        "filaments": len(slots),
        "height": h,
        "tower_at": [tx, ty],
        "status": result.get("error_string"),
    }
    g = os.path.join(out, "plate_1.gcode")
    if os.path.exists(g):
        r["box"], r["changes_per_layer"] = read_gcode(g, tx, ty)
    shutil.rmtree(out)
    return r


if __name__ == "__main__":
    base, work, *specs = sys.argv[1:]
    os.makedirs(work, exist_ok=True)
    for spec in specs:
        if shutil.disk_usage(work).free < 2 * 2**30:
            sys.exit("stop: less than 2 GB free")
        print(
            json.dumps(case(os.path.abspath(base), os.path.abspath(work), spec)),
            flush=True,
        )
