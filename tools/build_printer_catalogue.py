#!/usr/bin/env python3
"""Build the Bambu printer catalogue from a BambuStudio checkout.

Usage:
  python3 tools/build_printer_catalogue.py --bs /path/to/BambuStudio [--tag v02.09.02.62]

Reads resources/profiles/BBL.json and BBL/{machine,filament}/*.json from the checkout (sparse is
enough), which must be at the pinned tag, and writes
  app/src/lib/printers/catalogue.json     the catalogue (tag and commit recorded)
  app/src/lib/printers/profile-pins.json  raw per-model ids read straight from the profile files,
                                          used by the unit tests as an independent cross-check
Paths are repo-relative (the script's own location). See docs/printer-catalogue.md.
"""

import argparse
import glob
import json
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "app", "src", "lib", "printers")
DEFAULT_TAG = "v02.09.02.62"
NOZZLES = ["0.2", "0.4", "0.6", "0.8"]

# Facts that are NOT in the Bambu Studio profiles (AMS, heads shipped). Source: standing rules and
# the researcher findings of Dec 4 2026. Anything not listed here is left null: do not invent.
AMS_PRO = {"kind": "AMS 2 Pro", "slotsPerUnit": 4, "maxUnits": 4}
AMS_HT = {"kind": "AMS HT", "slotsPerUnit": 1, "maxUnits": 8}
AMS_X1P1 = {"kind": "AMS", "slotsPerUnit": 4, "maxUnits": 4}
SWAP_FACTS = {
    "Bambu Lab X1 Carbon": [AMS_X1P1],
    "Bambu Lab X1": [AMS_X1P1],
    "Bambu Lab X1E": [AMS_X1P1],
    "Bambu Lab P1P": [AMS_X1P1],
    "Bambu Lab P1S": [AMS_X1P1],
    "Bambu Lab H2D": [AMS_PRO, AMS_HT],
}
HOT_SHIPPED = {"Bambu Lab P3C": 5}  # standing rules: 5 heads shipped, no 6th


def load_json_dir(d):
    by = {}
    for f in sorted(glob.glob(os.path.join(d, "**", "*.json"), recursive=True)):
        with open(f, encoding="utf-8") as fh:
            j = json.load(fh)
        by[j.get("name", os.path.basename(f)[:-5])] = j
    return by


def resolve(by, name):
    """Flatten inherits and include; the preset's own keys win."""
    j = by[name]
    out = {}
    if j.get("inherits"):
        out.update(resolve(by, j["inherits"]))
    for inc in j.get("include") or []:
        if inc in by:
            out.update(resolve(by, inc))
    out.update({k: v for k, v in j.items() if k not in ("inherits", "include")})
    return out


def points(strs):
    pts = []
    for s in strs:
        for p in s.split(","):
            x, y = p.strip().split("x")
            pts.append((float(x), float(y)))
    return pts


def bbox(pts):
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    return [num(min(xs)), num(min(ys)), num(max(xs)), num(max(ys))]


def area(b):
    return max(0.0, b[2] - b[0]) * max(0.0, b[3] - b[1])


def usable_box(bed, excludes, ext_areas):
    """Largest axis-aligned box inside the bed that avoids the exclusion rectangles (corner strips
    are cut on the side that keeps more area) and lies in every extruder's printable area."""
    b = list(bed)
    for e in ext_areas:
        b = [max(b[0], e[0]), max(b[1], e[1]), min(b[2], e[2]), min(b[3], e[3])]
    for e in excludes:
        if (
            area([max(b[0], e[0]), max(b[1], e[1]), min(b[2], e[2]), min(b[3], e[3])])
            == 0
        ):
            continue
        opts = []
        if e[0] <= b[0]:
            opts.append([e[2], b[1], b[2], b[3]])
        if e[2] >= b[2]:
            opts.append([b[0], b[1], e[0], b[3]])
        if e[1] <= b[1]:
            opts.append([b[0], e[3], b[2], b[3]])
        if e[3] >= b[3]:
            opts.append([b[0], b[1], b[2], e[1]])
        if not opts:
            sys.exit(
                f"exclude area {e} is not at an edge of {b}; needs a design decision"
            )
        b = max(opts, key=area)
    return [num(v) for v in b]


def num(v):
    f = float(v)
    return int(f) if f == int(f) else f


def slug(model):
    return "bambu-" + model.removeprefix("Bambu Lab ").lower().replace(" ", "-")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument(
        "--bs", required=True, help="BambuStudio checkout (sparse is enough)"
    )
    ap.add_argument("--tag", default=DEFAULT_TAG)
    a = ap.parse_args()
    bs = os.path.abspath(a.bs)
    git = lambda *c: subprocess.check_output(["git", "-C", bs, *c], text=True).strip()
    commit = git("rev-parse", "HEAD")
    tagcommit = git("rev-parse", a.tag + "^{commit}")
    if commit != tagcommit:
        sys.exit(
            f"checkout is at {commit}, tag {a.tag} is {tagcommit}; check out the tag"
        )
    prof = os.path.join(bs, "resources", "profiles")
    with open(os.path.join(prof, "BBL.json"), encoding="utf-8") as fh:
        bbl = json.load(fh)
    machines = load_json_dir(os.path.join(prof, "BBL", "machine"))
    filaments = load_json_dir(os.path.join(prof, "BBL", "filament"))

    def fget(name, key):
        j = filaments.get(name)
        while j is not None:
            if key in j:
                return j[key]
            j = filaments.get(j.get("inherits"))
        return None

    fil_types = {}  # printer preset name -> set of filament types
    fil_presets = {}  # printer preset name -> set of filament preset names
    for n, j in filaments.items():
        if j.get("instantiation") != "true":
            continue
        t = (fget(n, "filament_type") or ["?"])[0]
        for p in fget(n, "compatible_printers") or []:
            fil_types.setdefault(p, set()).add(t)
            fil_presets.setdefault(p, set()).add(n)

    models, pins = [], []
    for entry in bbl["machine_model_list"]:
        name = entry["name"]
        mm = machines[name]
        p04 = f"{name} 0.4 nozzle"
        r = resolve(machines, p04)
        nozzles = {}
        for nd in NOZZLES:
            pn = f"{name} {nd} nozzle"
            if pn not in machines:
                sys.exit(f"{pn} missing")
            rr = resolve(machines, pn)
            nozzles[nd] = {"preset": pn, "settingId": rr["setting_id"]}
        bed = bbox(points(r["printable_area"]))
        excl = (
            [bbox(points(r["bed_exclude_area"]))] if r.get("bed_exclude_area") else []
        )
        ext = [bbox(points([s])) for s in r.get("extruder_printable_area") or []]
        counts = [int(c) for c in r["extruder_max_nozzle_count"]]
        handle = r.get("handle_hotend_as_extruder") == "1"
        if handle:
            arch = "tool-changer"
        elif len(counts) >= 2 and max(counts) > 1:
            arch = "nozzle-rack"
        elif len(counts) >= 2:
            arch = "dual-nozzle"
        else:
            arch = "single-nozzle"
        default_fil = r["default_filament_profile"][0]
        if default_fil not in fil_presets.get(p04, set()):
            sys.exit(
                f"{name}: default filament {default_fil} not compatible with {p04}"
            )
        ub = usable_box(bed, excl, ext)
        # shipped: hot slots (tools or nozzles) in the box, null when unknown; max: from the profile
        # (extruder_max_nozzle_count, summed over extruders)
        if arch == "single-nozzle":
            hot = {"shipped": 1, "max": 1}
        elif arch == "dual-nozzle":
            hot = {"shipped": 2, "max": 2}
        else:
            hot = {"shipped": HOT_SHIPPED.get(name), "max": sum(counts)}
        swap_units = SWAP_FACTS.get(name)
        models.append(
            {
                "id": slug(name),
                "name": name,
                "modelId": mm["model_id"],
                "family": mm.get("family"),
                "architecture": arch,
                "nozzleDiameters": NOZZLES,
                "nozzles": nozzles,
                "bed": {
                    "bbox": bed,
                    "size": [num(bed[2] - bed[0]), num(bed[3] - bed[1])],
                    "excludeAreas": excl,
                    "extruderPrintableAreas": ext,
                    "usableBox": ub,
                    "printableHeight": num(r["printable_height"]),
                },
                "extruderMaxNozzleCount": counts,
                "handleHotendAsExtruder": handle,
                "hotSlots": hot,
                # AMS units feeding the hot slots; null when not known
                "swapSlots": swap_units,
                "defaultFilamentPreset": default_fil,
                "filamentTypes": sorted(fil_types.get(p04, set())),
            }
        )
        pins.append(
            {
                "name": name,
                "modelId": mm["model_id"],
                "settingId": r["setting_id"],
                "defaultFilamentPreset": default_fil,
                "printableArea": r["printable_area"],
                "printableHeight": r["printable_height"],
            }
        )

    # the profile text is the source of truth; BBL.json lists the models, so the count must match
    assert len(models) == len(bbl["machine_model_list"])
    head = {
        "source": {
            "repo": "https://github.com/bambulab/BambuStudio",
            "tag": a.tag,
            "commit": commit,
        },
        "generator": "tools/build_printer_catalogue.py",
    }
    os.makedirs(OUT_DIR, exist_ok=True)
    for fname, body in (
        ("catalogue.json", {**head, "models": models}),
        ("profile-pins.json", {**head, "models": pins}),
    ):
        with open(os.path.join(OUT_DIR, fname), "w", encoding="utf-8") as fh:
            json.dump(body, fh, indent=2)
            fh.write("\n")
    print(f"{len(models)} models, tag {a.tag}, commit {commit}")


if __name__ == "__main__":
    main()
