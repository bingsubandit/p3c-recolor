#!/usr/bin/env python3
"""Bambu Studio's purge volumes by colour, per printer model, measured with its command line.

    (cd app && FLUSH_IN=/tmp/flush npx vitest run -c sims/vitest.sims.config.ts sims/flush_inputs.sim.ts)
    python3 tools/measure_flush.py --inputs /tmp/flush
    sudsy format app/src/assets/flush_volumes.json

A project without `flush_volumes_matrix` gets the matrix computed by the command line from its filament colours; no
slicing. Only those values are recorded (app/src/lib/threemf/flushVolumes.ts reads them): for every pair of a colour
grid (LEVELS per channel) and every pair of the app's preset colours, per model. The grid is stored once (the X1
Carbon's) with each model's difference: a constant and the pairs that do not follow it.
"""

import argparse
import collections
import itertools
import json
import os
import shutil
import subprocess
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CATALOGUE = ROOT / "app/src/lib/printers/catalogue.json"
OUT = ROOT / "app/src/assets/flush_volumes.json"
LEVELS = (0, 85, 170, 255)
SLOTS = 32
BASE = "bambu-x1-carbon"
SETTINGS = "Metadata/project_settings.config"


def run(project: Path, colours: list, work: Path) -> list:
    """The computed matrix over at most SLOTS colours; every nozzle's block must be the same."""
    d = work / "run"
    shutil.rmtree(d, ignore_errors=True)
    (d / "out").mkdir(parents=True)
    with zipfile.ZipFile(project) as z, zipfile.ZipFile(d / "in.3mf", "w") as o:
        for name in z.namelist():
            data = z.read(name)
            if name == SETTINGS:
                s = json.loads(data)
                del s["flush_volumes_matrix"]
                all_ = colours + colours[:1] * (SLOTS - len(colours))
                s["filament_colour"] = s["filament_multi_colour"] = all_
                data = json.dumps(s).encode()
            o.writestr(name, data)
    cmd = ["bambu-studio-cli", "--outputdir", d / "out", "--export-3mf", "out.3mf"]
    env = dict(os.environ, BAMBU_DATADIR=str(work / "data"))
    subprocess.run(
        cmd + [d / "in.3mf"], cwd=d, env=env, capture_output=True, check=True
    )
    with zipfile.ZipFile(d / "out/out.3mf") as z:
        v = [
            int(float(x)) for x in json.loads(z.read(SETTINGS))["flush_volumes_matrix"]
        ]
    n = SLOTS * SLOTS
    blocks = [v[i : i + n] for i in range(0, len(v), n)]
    if any(b != blocks[0] for b in blocks):
        raise SystemExit(f"{project.stem}: the nozzles' matrices differ")
    k = len(colours)
    return [[blocks[0][i * SLOTS + j] for j in range(k)] for i in range(k)]


def grid(project: Path, work: Path) -> list:
    """The values of every pair of grid colours, flat; a colour to itself takes the smallest (another slot)."""
    colours = ["#%02X%02X%02X" % c for c in itertools.product(LEVELS, repeat=3)]
    n, half = len(colours), SLOTS // 2
    chunks = [list(range(i, i + half)) for i in range(0, n, half)]
    t = [[None] * n for _ in range(n)]
    for a, b in itertools.combinations(chunks, 2):
        ids = a + b
        m = run(project, [colours[i] for i in ids], work)
        for x, i in enumerate(ids):
            for y, j in enumerate(ids):
                if i != j:
                    t[i][j] = m[x][y]
    floor = min(v for row in t for v in row if v is not None)
    return [floor if v is None else v for row in t for v in row]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--inputs", required=True, type=Path)
    a = ap.parse_args()
    anchors = json.loads((a.inputs / "anchors.json").read_text())
    work = Path(tempfile.mkdtemp(prefix="flush-"))
    base = grid(a.inputs / f"{BASE}.3mf", work)
    models = {}
    for m in json.loads(CATALOGUE.read_text())["models"]:
        if m["id"] == "bambu-p3c":  # its matrix stays the template's
            continue
        project = a.inputs / f"{m['id']}.3mf"
        t = base if m["id"] == BASE else grid(project, work)
        add = collections.Counter(x - y for x, y in zip(t, base)).most_common(1)[0][0]
        pairs = run(project, anchors, work)
        models[m["name"]] = {
            "add": add,
            "except": {i: x for i, (x, y) in enumerate(zip(t, base)) if x != y + add},
            "anchors": [v for row in pairs for v in row],
        }
        print(m["id"], add, len(models[m["name"]]["except"]))
    out = {
        "meta": {
            "source": "Bambu Studio command line: flush_volumes_matrix of a project saved without one",
            "studioVersion": "02.09.02.62",
            "generator": "tools/measure_flush.py",
        },
        "levels": LEVELS,
        "anchors": anchors,
        # by from-colour, then to-colour (red, green, blue levels, red slowest); one string, a line when formatted
        "grid": " ".join(map(str, base)),
        "models": models,
    }
    OUT.write_text(json.dumps(out, separators=(",", ":")) + "\n")
    shutil.rmtree(work)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
