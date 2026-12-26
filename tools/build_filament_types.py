#!/usr/bin/env python3
"""The values of the Bambu Studio system filament presets the exporter can name, per printer model.

    python3 tools/build_filament_types.py --profiles <.../profiles/BBL> [--studio-version V]
    sudsy format app/src/assets/filament_types.json

A slot of the export takes the preset of its filament (app/src/lib/threemf/filamentTypes.ts): the model's system preset
of the filament's brand and product line, else "Generic <type>". A name and its values travel together, so the file
holds, for every such preset that lists the model's 0.4 nozzle machine preset as compatible, its value of each key the
project carries per filament. Only values are read from the installed profiles; BBL.json gives the bundle version
written into the output.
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
# the "Generic <family>" presets: one per material type of the filament database (assets/openprinttag.json)
FAMILIES = ("ABS", "ASA", "PA", "PC", "PETG", "PLA", "PVA", "TPU")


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
        products = {}
        # shortest name first: a preset for the model's family before one for a nozzle of it
        for n in sorted(idx, key=lambda n: (len(n), n)):
            base = n.split(" @")[0]
            if (
                idx[n].get("instantiation") != "true"
                or (base.startswith("Generic ") and base[8:] not in FAMILIES)
                or "Support" in base
                or base in products
                or machine not in compatible(n)
            ):
                continue
            products[base] = n
            flat = snap.flatten(idx, n)
            values = {
                k: v for k, v in flat.items() if k in keys and isinstance(v, list)
            }
            values["filament_ids"] = [flat["filament_id"]]
            values.pop("filament_settings_id", None)
            presets[n] = values
        missing += [
            f"{m['name']}: {f}" for f in FAMILIES if f"Generic {f}" not in products
        ]
        models[m["name"]] = dict(sorted(products.items()))
    # presets share most values: each distinct value of a key is stored once, the commonest first
    names = sorted({k for v in presets.values() for k in v})
    table = []
    for k in names:
        seen = collections.Counter(json.dumps(v.get(k)) for v in presets.values())
        table.append([x for x, _ in seen.most_common()])
    out = {
        "meta": {
            "source": "Bambu Studio system filament presets (profiles/BBL)",
            "bundleVersion": bundle,
            "studioVersion": a.studio_version,
            "generator": "tools/build_filament_types.py",
        },
        "models": models,
        "keys": names,
        # by key: its distinct values; null = the preset has no such key
        "values": [[json.loads(x) for x in col] for col in table],
        # a preset: for each key, the index of its value (one string, so that the formatted file keeps a line each)
        "presets": {
            n: " ".join(
                str(col.index(json.dumps(v.get(k)))) for k, col in zip(names, table)
            )
            for n, v in sorted(presets.items())
        },
    }
    OUT.write_text(json.dumps(out, separators=(",", ":")) + "\n")
    print(f"{len(presets)} presets, bundle {bundle}, {OUT.stat().st_size} bytes")
    print("missing:", missing or "none")
    return 0


if __name__ == "__main__":
    sys.exit(main())
