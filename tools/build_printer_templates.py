#!/usr/bin/env python3
"""Generate the per-model project templates of the printer catalogue (stage 4).

Usage (needs bambu-studio-cli, see tools/install_bambu_studio.sh and docs/bambu-studio-headless.md):
  python3 tools/build_printer_templates.py --bs /path/to/BambuStudio [--only bambu-h2d] [--keep DIR]

For every model of app/src/lib/printers/catalogue.json it flattens the model's 0.4 machine preset and a
0.20mm process preset (tools/studio_cli_template.py), lets `bambu-studio-cli --load-settings ... --arrange 1
--export-3mf` write a project from a Studio-written carrier 3MF, and keeps the machine and process keys
that differ from the P3C template (app/src/assets/p3c_project_settings.json) as a small override file
  app/src/assets/templates/<modelId>/template.json   {meta, keys}
The exporter (app/src/lib/printers/templates.ts) lays `keys` over the P3C template, so the P3C-shaped
bookkeeping (29 filament slots, user process edits, inherits_group layout) and the filament config stay
exactly as before, and the P3C override is empty. Details: docs/printer-templates.md.

The BambuStudio checkout must be at the catalogue's pinned tag/commit (profiles are read from it).
"""

import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
import studio_cli_template as sct  # noqa: E402

CATALOGUE = ROOT / "app/src/lib/printers/catalogue.json"
P3C_SETTINGS = ROOT / "app/src/assets/p3c_project_settings.json"
OUT = ROOT / "app/src/assets/templates"
CARRIER = ROOT / "project/test-prints/P3C quick black with C and M.3mf"
N_SLOTS = 29  # filament slots of the P3C template

# Kept from the P3C template whatever the CLI wrote: the user's edits of '0.20mm CMYK', the bookkeeping
# the CLI cannot write without system presets, and what the CLI changes only because the carrier maps
# one filament (it switches the prime tower off).
KEEP_P3C = (
    sct.USER_PROCESS
    | sct.BOOKKEEPING
    | {
        "enable_prime_tower",
        "compatible_printers_condition",
        "filament_map_2",
        # the user's tower position (plate v3 sets it per bed through projectOverrides)
        "wipe_tower_x",
        "wipe_tower_y",
        # layer and shell structure the colour model is calibrated on ('0.20mm CMYK': 0.2 mm, top 5,
        # bottom 3), whatever the model's own process preset says
        "layer_height",
        "initial_layer_print_height",
        "top_shell_layers",
        "bottom_shell_layers",
        "top_shell_thickness",
        "bottom_shell_thickness",
        "sparse_infill_pattern",
    }
)
# Not in the machine/process preset files but shaped by the extruder count or the printer.
EXTRA_KEYS = {
    "flush_multiplier",
    "flush_multiplier_fast",
    "nozzle_volume_type",
    "flush_volumes_matrix",
    "print_compatible_printers",
}


def process_for(p_idx: dict, machine: dict) -> str:
    """'0.20mm High Quality @BBL X' when the model has it (the P3C template's base), else its default."""
    suffix = machine["default_print_profile"].split("@BBL ")[-1]
    hq = f"0.20mm High Quality @BBL {suffix}"
    return hq if hq in p_idx else machine["default_print_profile"]


def classify_and_pick(
    base: dict, got: dict, preset_keys: set, keep: set = KEEP_P3C
) -> tuple:
    """Return (keys to override, problems). A differing key is taken when the machine or process preset
    defines it or it is in EXTRA_KEYS; per-filament blocks (filament_*, length a multiple of 29) are the
    carrier's and stay the P3C's; anything else is a problem the maintainer must classify."""
    keys, problems = {}, []
    for k, v in got.items():
        if k in keep:
            continue
        if k in base and base[k] == v:
            continue
        slotty = k.startswith("filament_") or (
            isinstance(base.get(k), list)
            and len(base[k]) >= N_SLOTS
            and len(base[k]) % N_SLOTS == 0
        )
        if k in EXTRA_KEYS or (k in preset_keys and not slotty):
            keys[k] = v
        elif slotty or k not in base:
            continue
        else:
            problems.append(k)
    return keys, problems


def generic_pla(f_idx: dict, preset: str):
    """Name of the 'Generic PLA @BBL ...' filament preset compatible with a machine preset, or None."""
    for n in sorted((n for n in f_idx if n.startswith("Generic PLA @BBL")), key=len):
        if preset in (sct.flatten(f_idx, n).get("compatible_printers") or []):
            return n
    return None


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--bs", required=True)
    ap.add_argument("--only")
    ap.add_argument("--keep", help="keep the CLI work files in this directory")
    a = ap.parse_args()
    bs = Path(a.bs)
    cat = json.loads(CATALOGUE.read_text())
    commit = subprocess.run(
        ["git", "-C", str(bs), "rev-parse", "HEAD"], capture_output=True, text=True
    ).stdout.strip()
    if commit != cat["source"]["commit"]:
        sys.exit(
            f"BambuStudio at {commit}, catalogue pinned to {cat['source']['commit']}"
        )
    base = json.loads(P3C_SETTINGS.read_text())
    bbl = bs / "resources/profiles/BBL"
    m_idx, p_idx, f_idx = (
        sct.index(bbl, k) for k in ("machine", "process", "filament")
    )
    work = Path(a.keep or tempfile.mkdtemp(prefix="ptemplates-")).resolve()
    rc = 0
    for m in cat["models"]:
        if a.only and a.only != m["id"]:
            continue
        machine = sct.flatten(m_idx, m["nozzles"]["0.4"]["preset"])
        process = process_for(p_idx, machine)
        d = work / m["id"]
        paths = sct.build(bs, m["name"], d, process)
        cmd = [
            "bambu-studio-cli",
            "--load-settings",
            f"{paths['machine']};{paths['process']}",
            "--load-filaments",
            str(paths["filament"]),
            "--arrange",
            "1",
            "--outputdir",
            str(d),
            "--export-3mf",
            "out.3mf",
            str(CARRIER),
        ]
        r = subprocess.run(cmd, capture_output=True, text=True)
        out3 = d / "out.3mf"
        if r.returncode != 0 or not out3.exists():
            print(f"{m['id']}: CLI exit {r.returncode}\n{r.stderr[-800:]}")
            rc = 1
            continue
        got = sct.project_settings(str(out3))
        preset_keys = set(json.loads(paths["machine"].read_text())) | set(
            json.loads(paths["process"].read_text())
        )
        keys, problems = classify_and_pick(base, got, preset_keys)
        # P3C-shaped bookkeeping and slot names, moved to the model's own preset family
        bambu = machine["default_filament_profile"][0]
        generic = generic_pla(f_idx, m["nozzles"]["0.4"]["preset"])
        names = {
            "Bambu PLA Basic @BBL P3C": bambu,
            "Generic PLA @BBL P3C": generic or bambu,
        }
        keys["inherits_group"] = [process] + [
            names.get(x, x) for x in base["inherits_group"][1:]
        ]
        keys["filament_settings_id"] = [
            names.get(x, x) for x in base["filament_settings_id"]
        ]
        for x in set(names.values()):
            if x not in f_idx:
                problems.append(f"filament preset {x!r} not in the profiles")
        # keys equal to the P3C template are not stored: the P3C override is empty
        keys = {k: v for k, v in keys.items() if base.get(k) != v}
        if problems:
            print(f"{m['id']}: UNCLASSIFIED {problems}")
            rc = 1
        meta = {
            "modelId": m["id"],
            "model": m["name"],
            "printerPreset": m["nozzles"]["0.4"]["preset"],
            "process": process,
            "studioTag": cat["source"]["tag"],
            "studioCommit": cat["source"]["commit"],
            "generator": "tools/build_printer_templates.py",
        }
        (OUT / m["id"]).mkdir(parents=True, exist_ok=True)
        (OUT / m["id"] / "template.json").write_text(
            json.dumps({"meta": meta, "keys": dict(sorted(keys.items()))}, indent=1)
            + "\n"
        )
        print(f"{m['id']}: process {process!r}, {len(keys)} keys")
    return rc


if __name__ == "__main__":
    sys.exit(main())
