#!/usr/bin/env python3
"""Snapshot one Bambu Studio SYSTEM filament preset, flattened, as JSON (stage 3C job 1, Dec 21 2026).

    python3 tools/studio_preset_snapshot.py --profiles <.../profiles/BBL> \
        --preset "Bambu PETG Translucent @BBL P3C" --out project/test-prints/s3c-job1/petg-translucent-p3c-preset.json

Flattening follows Studio's order: the `inherits` chain parent first; within one level the `include` templates first and the
level's own keys on top (a preset overrides its templates; the template value "nil" means "no override" and is dropped).
The snapshot records the preset name, the installed profile bundle version (BBL.json) and the Studio version, so a generator
can apply real Studio values without the install being present (the Flathub install lives on one dev box only).
"""

import argparse
import json
import sys
from pathlib import Path


def index(root: Path) -> dict:
    out = {}
    for p in (root / "filament").rglob("*.json"):
        try:
            d = json.loads(p.read_text())
        except ValueError:
            continue
        if isinstance(d, dict) and "name" in d:
            out[d["name"]] = d
    return out


def flatten(idx: dict, name: str) -> dict:
    chain, cur = [], name
    while cur:
        chain.append(idx[cur])
        cur = idx[cur].get("inherits") or ""
    merged: dict = {}
    for d in reversed(chain):
        for inc in d.get("include", []):
            merged.update({k: v for k, v in idx[inc].items() if k not in IDENTITY})
        merged.update({k: v for k, v in d.items() if k not in IDENTITY})
    return {k: v for k, v in merged.items() if not is_nil(v)}


IDENTITY = {
    "name",
    "inherits",
    "from",
    "instantiation",
    "include",
    "type",
    "compatible_printers",
}


def is_nil(v) -> bool:
    return isinstance(v, list) and len(v) > 0 and all(x == "nil" for x in v)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--profiles", required=True)
    ap.add_argument("--preset", required=True)
    ap.add_argument("--studio-version", default="")
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    root = Path(a.profiles)
    bundle = (
        json.loads((root.parent / "BBL.json").read_text())
        if (root.parent / "BBL.json").exists()
        else {}
    )
    flat = flatten(index(root), a.preset)
    snap = {
        "preset": a.preset,
        "bundleVersion": bundle.get("version", "unknown"),
        "studioVersion": a.studio_version,
        "origin": "Bambu Studio system profile, flattened by tools/studio_preset_snapshot.py",
        "settings": dict(sorted(flat.items())),
    }
    Path(a.out).write_text(json.dumps(snap, indent=2) + "\n")
    print(
        f"{a.preset}: {len(flat)} keys, bundle {snap['bundleVersion']}", file=sys.stderr
    )


if __name__ == "__main__":
    main()
