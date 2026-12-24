#!/usr/bin/env python3
"""Spike: build Bambu Studio CLI inputs for a printer model from the BambuStudio source profiles.

  python3 tools/studio_cli_template.py --bs <BambuStudio checkout> --model "Bambu Lab P3C" --out DIR

Flattens the 'inherits' chain of the 0.4 machine preset, its default process and filament preset
(from resources/profiles/BBL/{machine,process,filament}) into DIR/{machine,process,filament}.json,
then runs `bambu-studio-cli --load-settings M;P --load-filaments F --export-3mf` on a model 3MF.
See docs/printer-templates-spike.md.
"""

import argparse
import json
import subprocess
import sys
from pathlib import Path


def index(bbl: Path, kind: str) -> dict:
    out = {}
    for p in (bbl / kind).rglob("*.json"):  # filament presets sit in per-family folders
        try:
            d = json.loads(p.read_text())
        except ValueError:
            continue
        if "name" in d:
            out[d["name"]] = d
    return out


def flatten(idx: dict, name: str) -> dict:
    """Merge the inherits chain, parent first. Keeps 'name'/'inherits' of the leaf."""
    chain = []
    cur = name
    while cur:
        d = idx[cur]
        chain.append(d)
        cur = d.get("inherits") or ""
    merged: dict = {}
    for d in reversed(chain):
        merged.update(d)
        for inc in d.get("include", []):  # 'template ... gcode' presets: gcode lives there
            merged.update(
                {
                    k: v
                    for k, v in idx[inc].items()
                    if k not in ("name", "instantiation")
                }
            )
    merged.pop("include", None)
    return merged


def build(
    bs: Path,
    model: str,
    out: Path,
    process: str = "",
    set_process=None,
    keep_inherits: bool = True,
) -> dict:
    bbl = bs / "resources/profiles/BBL"
    m_idx, p_idx, f_idx = (index(bbl, k) for k in ("machine", "process", "filament"))
    machine = flatten(m_idx, f"{model} 0.4 nozzle")
    proc = flatten(p_idx, process or machine["default_print_profile"])
    proc.update(set_process or {})
    filament = flatten(f_idx, machine["default_filament_profile"][0])
    out.mkdir(parents=True, exist_ok=True)
    paths = {}
    for kind, d in (("machine", machine), ("process", proc), ("filament", filament)):
        leaf = dict(d)
        if not keep_inherits:
            leaf["inherits"] = ""
        leaf["from"] = "system" if keep_inherits else "User"
        p = out / f"{kind}.json"
        p.write_text(json.dumps(leaf, indent=2))
        paths[kind] = p
    return paths


def run_cli(paths: dict, model_3mf: Path, out: Path, slice_: bool, extra=()):
    cmd = [
        "bambu-studio-cli",
        "--load-settings",
        f"{paths['machine']};{paths['process']}",
    ]
    cmd += ["--load-filaments", str(paths["filament"]), *extra]
    cmd += ["--outputdir", str(out)]
    cmd += ["--slice", "0"] if slice_ else ["--export-3mf", "out.3mf"]
    cmd.append(str(model_3mf))
    r = subprocess.run(cmd, capture_output=True, text=True)
    return cmd, r


USER_PROCESS = {
    "flush_into_infill",
    "skeleton_infill_density",
    "skin_infill_density",
    "sparse_infill_density",
    "support_threshold_angle",
    "wall_generator",
    "wall_loops",
    "print_settings_id",
}  # the P3C template's user edits ('0.20mm CMYK'), listed in its different_settings_to_system
BOOKKEEPING = {"inherits_group", "different_settings_to_system"}


def project_settings(path: str) -> dict:
    if path.endswith(".3mf"):
        import zipfile

        return json.loads(
            zipfile.ZipFile(path).read("Metadata/project_settings.config")
        )
    return json.loads(Path(path).read_text())


def diff_settings(truth: str, got: str) -> dict:
    """Key-by-key comparison of two project_settings; diffs are classified, not judged."""
    a, b = project_settings(truth), project_settings(got)
    out = {
        "equal": [],
        "user_process": [],
        "bookkeeping": [],
        "per_slot": [],
        "other": [],
    }
    for k in a:
        if k not in b:
            out.setdefault("missing", []).append(k)
        elif a[k] == b[k]:
            out["equal"].append(k)
        elif k in USER_PROCESS:
            out["user_process"].append(k)
        elif k in BOOKKEEPING:
            out["bookkeeping"].append(k)
        elif isinstance(a[k], list) and len(a[k]) > 5:
            out["per_slot"].append(k)
        else:
            out["other"].append(k)
    out["extra"] = [k for k in b if k not in a]
    return out


if __name__ == "__main__" and len(sys.argv) > 1 and sys.argv[1] == "diff":
    r = diff_settings(sys.argv[2], sys.argv[3])
    print({k: len(v) for k, v in r.items()})
    for k in ("other", "extra", "missing"):
        print(k, r.get(k))
    sys.exit(0)

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--bs", required=True)
    ap.add_argument("--model", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument(
        "--process",
        default="",
        help="process preset name (default: the machine default)",
    )
    ap.add_argument(
        "--set", action="append", default=[], help="process key=value override"
    )
    ap.add_argument("--input", help="model 3MF to load; if given the CLI is run")
    ap.add_argument("--slice", action="store_true")
    a = ap.parse_args()
    paths = build(
        Path(a.bs),
        a.model,
        Path(a.out),
        a.process,
        dict(x.split("=", 1) for x in a.set),
    )
    print({k: str(v) for k, v in paths.items()})
    if a.input:
        cmd, r = run_cli(paths, Path(a.input), Path(a.out), a.slice)
        print(" ".join(cmd))
        print(r.stdout[-2000:], r.stderr[-2000:])
        sys.exit(r.returncode)
