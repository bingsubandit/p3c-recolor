#!/usr/bin/env python3
"""The settings of Bambu Studio's Generic filament presets, per printer model and filament type, for the exporter.

    python3 tools/build_filament_types.py --profiles <.../profiles/BBL> [--studio-version V]
    sudsy format app/src/assets/filament_types.json

The project template is PLA. A spool of another type is written with the values of the "Generic <type>" system preset
that lists the model's 0.4 nozzle machine preset as compatible (app/src/lib/threemf/filamentTypes.ts). Only values are
read from the installed profiles; BBL.json gives the bundle version written into the output.
"""

import argparse
import collections
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
import studio_preset_snapshot as snap  # noqa: E402

CATALOGUE = ROOT / "app/src/lib/printers/catalogue.json"
TEMPLATE = ROOT / "app/src/assets/p3c_project_settings.json"
OUT = ROOT / "app/src/assets/filament_types.json"
# the filament database's material types (assets/openprinttag.json) -> the preset family name
TYPES = {t: t for t in ("ABS", "ASA", "PC", "PETG", "PVA", "TPU")} | {"PA6": "PA"}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--profiles", required=True)
    ap.add_argument("--studio-version", default="")
    a = ap.parse_args()
    root = Path(a.profiles)
    idx = snap.index(root)
    bundle = json.loads((root.parent / "BBL.json").read_text()).get("version", "?")
    keys = set(json.loads(TEMPLATE.read_text()))
    presets, models, missing = {}, {}, []

    def compatible(name: str) -> list:
        cur = name
        while cur:
            d = idx[cur]
            if "compatible_printers" in d:
                return d["compatible_printers"]
            cur = d.get("inherits") or ""
        return []

    for m in json.loads(CATALOGUE.read_text())["models"]:
        machine = m["nozzles"]["0.4"]["preset"]
        models[m["name"]] = {}
        for t, family in TYPES.items():
            names = sorted(
                (
                    n
                    for n in idx
                    if (n == f"Generic {family}" or n.startswith(f"Generic {family} @"))
                    and machine in compatible(n)
                ),
                key=len,
            )
            if not names:
                missing.append(f"{m['name']}: {t}")
                continue
            name = names[0]
            models[m["name"]][t] = name
            flat = snap.flatten(idx, name)
            values = {
                k: v for k, v in flat.items() if k in keys and isinstance(v, list)
            }
            values["filament_ids"] = [flat["filament_id"]]
            presets[name] = values
    # most presets agree on most keys: the commonest value is stored once
    seen = collections.defaultdict(collections.Counter)
    for v in presets.values():
        for k, x in v.items():
            seen[k][json.dumps(x)] += 1
    common = {k: json.loads(c.most_common(1)[0][0]) for k, c in seen.items()}
    out = {
        "meta": {
            "source": "Bambu Studio system filament presets (profiles/BBL)",
            "bundleVersion": bundle,
            "studioVersion": a.studio_version,
            "generator": "tools/build_filament_types.py",
        },
        "models": models,
        "common": dict(sorted(common.items())),
        # a preset: what differs from common; null = the preset has no such key
        "presets": {
            n: {k: v.get(k) for k in sorted(common) if v.get(k) != common[k]}
            for n, v in sorted(presets.items())
        },
    }
    OUT.write_text(json.dumps(out, separators=(",", ":")) + "\n")
    print(f"{len(presets)} presets, bundle {bundle}, {OUT.stat().st_size} bytes")
    print("missing:", missing or "none")
    return 0


if __name__ == "__main__":
    sys.exit(main())
