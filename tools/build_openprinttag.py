#!/usr/bin/env python3
"""Build app/src/assets/openprinttag.json (bundled subset) and app/public/openprinttag-full.json (every
FFF entry that has a colour or a TD, fetched by the filament picker when it opens) from a checkout of the
OpenPrintTag database.

    git clone https://github.com/OpenPrintTag/openprinttag-database.git /tmp/opt
    git -C /tmp/opt checkout 040fd69b35960650f5004ace0f711bfcea6bc29b
    python3 tools/build_openprinttag.py /tmp/opt

The full database has ~16.7k materials (several MB); the bundled snapshot is capped (default 140 KB).
Selection, in this order, until the cap is reached (deterministic):
  1. every FFF entry that has a transmission distance (TD), regardless of brand or size;
  2. FFF entries with a colour, brand by brand in PRIORITY_BRANDS order (then name), common
     materials only (PLA, PETG, ABS, ASA, TPU, PCTG, PC, PA6, HIPS, PVA).
A brand is added whole or not at all, so a brand never appears half cut.
Only FFF filaments are kept (SLA resins are dropped). Needs PyYAML.
The full file has the same columns and format; it drops the FFF entries with neither a colour nor a TD
(the subset rule: a TD entry is kept without a colour, everything else needs a colour).
"""

import argparse
import gzip
import json
import re
import subprocess
import sys
from pathlib import Path

import yaml

PIN = "040fd69b35960650f5004ace0f711bfcea6bc29b"
SOURCE = "https://github.com/OpenPrintTag/openprinttag-database"
LICENCE = "MIT"
COPYRIGHT = "Copyright 2025 PRUSA RESEARCH A.S."
# Brands a P3C / Bambu Studio user is likely to own, then the large general brands.
PRIORITY_BRANDS = [
    "prusament", "polymaker", "bambulab", "overture", "sunlu", "elegoo", "esun",
    "hatchbox", "printedsolid", "creality", "eryone", "anycubic", "colorfabb",
    "fiberlogy", "extrudr", "3djake", "amolen",
]  # fmt: skip
# the database's see-through tags (data/tags in the checkout); a material with both counts as transparent
SEE_THROUGH_TAGS = {"transparent": 1, "translucent": 2}
MATERIALS = {"PLA", "PETG", "ABS", "ASA", "TPU", "PCTG", "PC", "PA6", "HIPS", "PVA"}
ROOT = Path(__file__).resolve().parent.parent


def hex6(rgba):
    m = re.fullmatch(r"#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?", str(rgba or ""))
    return "#" + m.group(1).lower() if m else None


def load(db: Path):
    brands = {}
    for f in sorted((db / "data/brands").glob("*.yaml")):
        d = yaml.safe_load(f.read_text())
        brands[d["slug"]] = d.get("name", d["slug"])
    out = []
    for f in sorted((db / "data/materials").glob("*/*.yaml")):
        d = yaml.safe_load(f.read_text())
        if d.get("class") != "FFF":
            continue
        slug = d["brand"]["slug"]
        pc = (d.get("primary_color") or {}).get("color_rgba")
        sec = [hex6(c.get("color_rgba")) for c in d.get("secondary_colors") or []]
        sec = [h for h in sec if h]
        hx = hex6(pc) or (sec[0] if sec else None)
        out.append(
            {
                "slug": slug,
                "brand": brands.get(slug, slug),
                "name": str(d["name"]).strip(),
                "material": d.get("type") or None,
                "hex": hx,
                "multi": bool(sec),
                "see": next(
                    (
                        v
                        for t, v in SEE_THROUGH_TAGS.items()
                        if t in (d.get("tags") or [])
                    ),
                    0,
                ),
                "td": d.get("transmission_distance"),
                "density": (d.get("properties") or {}).get("density"),
            }
        )
    return out


def encode(entries):
    brands = sorted({e["brand"] for e in entries})
    mats = sorted({e["material"] for e in entries if e["material"]})
    rows = []
    for e in entries:
        rows.append(
            [
                brands.index(e["brand"]),
                mats.index(e["material"]) if e["material"] else -1,
                e["name"],
                e["hex"][1:] if e["hex"] else "",
                e["td"],
                e["density"],
                (1 if e["multi"] else 0) + 2 * e["see"],
            ]
        )
    return brands, mats, rows


def build(sel, head, total):
    sel = sorted(sel, key=lambda e: (e["brand"].lower(), e["name"].lower(), e["slug"]))
    brands, mats, rows = encode(sel)
    doc = {
        "meta": {
            "source": SOURCE, "commit": head, "licence": LICENCE, "copyright": COPYRIGHT,
            "sourceTotalFff": total, "schema": 1,
            "columns": ["brand", "material", "name", "hex", "td", "density", "flags"],
        },
        "brands": brands, "materials": mats, "entries": rows,
    }  # fmt: skip
    return json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("checkout", type=Path, help="openprinttag-database checkout")
    ap.add_argument(
        "--out", type=Path, default=ROOT / "app/src/assets/openprinttag.json"
    )
    ap.add_argument(
        "--full-out", type=Path, default=ROOT / "app/public/openprinttag-full.json"
    )
    ap.add_argument("--max-bytes", type=int, default=140_000)
    ap.add_argument("--allow-other-commit", action="store_true")
    a = ap.parse_args()
    head = subprocess.run(
        ["git", "-C", str(a.checkout), "rev-parse", "HEAD"],
        capture_output=True,
        text=True,
    ).stdout.strip()
    if head != PIN and not a.allow_other_commit:
        sys.exit(
            f"checkout is at {head or 'unknown'}, pinned {PIN} (--allow-other-commit to override)"
        )
    allf = load(a.checkout)
    total = len(allf)
    chosen = {id(e): e for e in allf if e["td"] is not None}
    rank = {b: i for i, b in enumerate(PRIORITY_BRANDS)}

    text = build(chosen.values(), head, total)
    for slug in PRIORITY_BRANDS:
        add = [
            e for e in allf
            if e["slug"] == slug and id(e) not in chosen and e["hex"] and e["material"] in MATERIALS
        ]  # fmt: skip
        if not add:
            continue
        trial = {**chosen, **{id(e): e for e in add}}
        t = build(trial.values(), head, total)
        if len(t.encode()) > a.max_bytes:
            continue
        chosen, text = trial, t
    a.out.parent.mkdir(parents=True, exist_ok=True)
    a.out.write_text(text)
    full = [e for e in allf if e["hex"] or e["td"] is not None]
    full_text = build(full, head, total)
    a.full_out.parent.mkdir(parents=True, exist_ok=True)
    a.full_out.write_text(full_text)
    raw = full_text.encode()
    print(
        f"wrote {a.full_out} ({len(raw)} bytes, {len(gzip.compress(raw, 9, mtime=0))} gzip): "
        f"{len(full)} of {total} FFF entries ({total - len(full)} dropped: no colour and no TD), "
        f"{len({e['brand'] for e in full})} brands, with TD {sum(e['td'] is not None for e in full)}"
    )
    sel = list(chosen.values())
    print(
        f"wrote {a.out} ({len(text.encode())} bytes): {len(sel)} of {total} FFF entries"
    )
    for label, es in (("full", full), ("bundled", sel)):
        print(
            f"  {label}: transparent {sum(e['see'] == 1 for e in es)}, translucent {sum(e['see'] == 2 for e in es)}"
        )
    print(
        f"  with TD {sum(e['td'] is not None for e in sel)}, with hex {sum(bool(e['hex']) for e in sel)}"
    )
    by = {}
    for e in sel:
        by.setdefault(e["material"] or "?", []).append(e)
    for m, es in sorted(by.items(), key=lambda kv: -len(kv[1])):
        print(f"  {m}: {len(es)} (TD {sum(e['td'] is not None for e in es)})")


if __name__ == "__main__":
    main()
