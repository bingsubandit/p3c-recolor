#!/usr/bin/env python3
"""Build app/public/filamentcolors.json: TD values published by filamentcolors.xyz, matched to the OpenPrintTag
full list (app/public/openprinttag-full.json) and reduced to name, colour and TD. See docs/filamentcolors.md.

    python3 -I tools/build_filamentcolors.py fetch RAW.json     # one request at a time, ~8 requests
    python3 -I tools/build_filamentcolors.py build RAW.json     # deterministic: same RAW, same output

The raw reply stays out of the repo. It is untrusted: every field is type- and range-checked, and only
manufacturer, colour name, filament type, the swatch's own hex, TD and swatch id are read (no Pantone, PMS or
RAL codes, images, notes or links). Data: Creative Commons Attribution 4.0, filamentcolors.xyz, Joe Kaufeld.
"""

import argparse
import json
import math
import re
import statistics
import sys
import time
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
API = "https://filamentcolors.xyz/api/swatch/?td=0-100&page_size=100"
SOURCE = "https://filamentcolors.xyz/"
LICENCE = "CC BY 4.0"
LICENCE_URL = "https://creativecommons.org/licenses/by/4.0/"
AUTHOR = "filamentcolors.xyz, Joe Kaufeld"
CHANGES = (
    "Matched to our filament list and reduced to manufacturer, colour name, filament type, the swatch's own "
    "colour, TD and swatch id. TD 100 is the top of the site's 0-100 scale (at least 100, flagged)."
)
TD_TOP = 100.0
# The source has no tags: a swatch is see-through when its name says so. "clear" only as the last word ("Ice Clear",
# "Transparent/Clear"); before another word it names a colour ("Clear Sky Blue").
SEE_THROUGH = re.compile(r"transparen|translucen|\bclear$", re.I)


def see_through(name):
    return 1 if SEE_THROUGH.search(name) else 0


# Brand names that normalisation (lower case, letters and digits only) does not make equal. Reviewed by hand
# against the OpenPrintTag brand list; every other brand matches only if the normalised names are equal.
BRAND_ALIAS = {"ziro": "ZIRO 3D", "flashforge3d": "FLASHFORGE"}

# filamentcolors' product names to the base material of the OpenPrintTag list. A name not listed has no
# material (it can then only appear as its own entry). Reviewed by hand against the Dec 22 2026 reply.
MATERIAL = {}
for _mat, _names in {
    "PLA": "Build PLA|Carbon Fiber PLA|Chrominal PLA|EasyPrint PLA|EconoFil PLA|Frosty PLA|Glow PLA|HTPLA|"
    "High Speed PLA|High Speed PLA+|Hyper PLA|Hyper PLA-CF|Iron-Filled PLA|Matte PLA|PLA|PLA Basic|"
    "PLA Extrafill|PLA Galaxy|PLA Glow|PLA Matte|PLA Meta|PLA Metal|PLA NX2 Matte|PLA Plus|PLA Pro|PLA Wood|"
    "PLA+|Panchroma|Panchroma Celestial|Panchroma Galaxy|Panchroma Luminous|Panchroma Marble|Panchroma Matte|"
    "Panchroma Metallic|Panchroma Starlight|PolyLite PLA|PolyMax PLA|Premium PLA|Pro PLA+|Rapid PLA+|"
    "Silk PLA|Silk PLA+|Tough PLA|ePLA|ecoPLA|rPLA|PolyLite Pro",
    "PETG": "EasyPrint PETG|High Speed PETG+|Matte rPETG|PETG|PETG Carbon Fiber|PETG Pro|PETG+|PETG-CF|"
    "PETG-Eco|PETG-HF|PETG-HS|XPETG|ePETG|rPETG",
    "PCTG": "PCTG",
    "ABS": "ABS|ABS (Flame Retardant)|ABS Carbon Fiber|ABS+",
    "ASA": "ASA",
    "TPU": "FilaFlex40|FilaFlex55|PolyFlex TPU90|TPU / TPE",
}.items():
    for _n in _names.split("|"):
        MATERIAL[_n] = _mat

# Project rule: the sealed evaluation set (Bambu "PLA Palette") never enters this data.
SEALED = re.compile(r"palette", re.I)


def norm(s):
    return re.sub(r"[^a-z0-9]", "", s.lower())


def tokens(s):
    return tuple(sorted(t for t in re.split(r"[^a-z0-9+]+", s.lower()) if t))


def text(v, what, limit=120):
    if not isinstance(v, str) or not v.strip() or len(v) > limit:
        raise ValueError(f"bad {what}: {v!r}")
    return " ".join(v.split())


def clean(raw):
    """Validate the saved reply; returns (swatches, counts of what was skipped)."""
    out, skip, seen = [], Counter(), set()
    for page in raw["pages"]:
        if not isinstance(page.get("results"), list):
            raise ValueError("page without results")
        for r in page["results"]:
            i = r.get("id")
            if type(i) is not int or i <= 0 or i in seen:
                raise ValueError(f"bad or repeated swatch id {i!r}")
            seen.add(i)
            td = r.get("td")
            if td is None:
                skip["no TD"] += 1
                continue
            if (
                type(td) not in (int, float)
                or not math.isfinite(td)
                or not 0 < td <= TD_TOP
            ):
                raise ValueError(f"TD out of range in swatch {i}: {td!r}")
            hx = r.get("hex_color")
            if not isinstance(hx, str) or not re.fullmatch(r"[0-9a-fA-F]{6}", hx):
                skip["no colour"] += 1
                continue
            brand = text((r.get("manufacturer") or {}).get("name"), "manufacturer")
            ftype = text((r.get("filament_type") or {}).get("name"), "filament type")
            colour = text(r.get("color_name"), "colour name")
            if SEALED.search(f"{brand} {ftype} {colour}"):
                skip["sealed set"] += 1
                continue
            out.append(
                {"id": i, "brand": brand, "type": ftype, "colour": colour, "hex": hx.lower(),
                 "td": float(td), "material": MATERIAL.get(ftype)}
            )  # fmt: skip
    return out, skip


def build(raw, opt):
    sw, skip = clean(raw)
    ob = {norm(b): b for b in opt["brands"]}
    opt_rows = []
    for b, m, name, hx, td, _d, _mc in opt["entries"]:
        opt_rows.append(
            {"brand": opt["brands"][b], "material": opt["materials"][m] if m >= 0 else None,
             "name": name, "td": td}
        )  # fmt: skip
    oidx = defaultdict(list)
    for e in opt_rows:
        if e["material"]:
            oidx[(norm(e["brand"]), e["material"], tokens(e["name"]))].append(e)
    fidx = defaultdict(list)
    for s in sw:
        k = norm(s["brand"])
        s["optBrand"] = BRAND_ALIAS.get(k) or ob.get(k)
        s["key"] = (
            (norm(s["optBrand"]), s["material"], tokens(f"{s['type']} {s['colour']}"))
            if s["optBrand"] and s["material"]
            else None
        )
        if s["key"]:
            fidx[s["key"]].append(s)
    attach, own, ratios, ambiguous, both = [], [], [], Counter(), 0
    stat = defaultdict(Counter)
    for s in sw:
        brand = s["optBrand"] or s["brand"]
        cand = oidx.get(s["key"], []) if s["key"] else []
        if not cand:
            own.append(s)
            stat[brand]["own"] += 1
        elif len(cand) > 1 or len(fidx[s["key"]]) > 1:
            ambiguous[brand] += 1
            stat[brand]["ambiguous"] += 1
        else:
            o = cand[0]
            if o["td"] is None:
                attach.append((o, s))
                stat[brand]["attached"] += 1
            else:
                both += 1
                ratios.append(s["td"] / o["td"])
                stat[brand]["both"] += 1
    brands = sorted({s["optBrand"] or s["brand"] for s in own})
    mats = sorted({s["material"] for s in own if s["material"]})
    flag = lambda td: 1 if td >= TD_TOP else 0  # noqa: E731
    attach.sort(key=lambda p: (p[0]["brand"], p[0]["name"], p[0]["material"]))
    own.sort(
        key=lambda s: (
            norm(s["optBrand"] or s["brand"]),
            s["type"],
            s["colour"],
            s["id"],
        )
    )
    doc = {
        "meta": {
            "source": SOURCE, "licence": LICENCE, "licenceUrl": LICENCE_URL, "author": AUTHOR,
            "retrieved": raw["retrieved"], "changes": CHANGES, "schema": 1, "tdTop": TD_TOP,
            "attachColumns": ["brand", "material", "name", "td", "atLeast", "swatch"],
            "columns": ["brand", "material", "name", "hex", "td", "atLeast", "swatch", "seeThrough"],
        },
        "brands": brands,
        "materials": mats,
        "attach": [[o["brand"], o["material"], o["name"], s["td"], flag(s["td"]), s["id"]] for o, s in attach],
        "entries": [
            [brands.index(s["optBrand"] or s["brand"]), mats.index(s["material"]) if s["material"] else -1,
             f"{s['type']} {s['colour']}", s["hex"], s["td"], flag(s["td"]), s["id"],
             see_through(f"{s['type']} {s['colour']}")]
            for s in own
        ],
    }  # fmt: skip
    text_out = json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n"
    report = {
        "swatches": len(sw), "skipped": dict(skip), "attached": len(attach), "own": len(own),
        "ambiguous": sum(ambiguous.values()), "both": both, "atLeast": sum(flag(s["td"]) for s in sw),
        "ratios": ratios, "stat": stat,
    }  # fmt: skip
    return text_out, report


def fetch(dest):
    pages, url = [], API
    while url:
        req = urllib.request.Request(url, headers={"User-Agent": "td-fetch/1.0"})
        with urllib.request.urlopen(req, timeout=60) as res:
            page = json.load(res)
        pages.append(page)
        url = page.get("next")
        if url and not url.startswith("https://filamentcolors.xyz/api/swatch/"):
            sys.exit(f"unexpected next link: {url}")
        time.sleep(2)
    dest.write_text(
        json.dumps({"retrieved": time.strftime("%Y-%m-%d"), "pages": pages})
    )
    print(
        f"wrote {dest}: {len(pages)} pages, {sum(len(p['results']) for p in pages)} swatches"
    )


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("mode", choices=["fetch", "build"])
    ap.add_argument("raw", type=Path)
    ap.add_argument(
        "--opt", type=Path, default=ROOT / "app/public/openprinttag-full.json"
    )
    ap.add_argument("--out", type=Path, default=ROOT / "app/public/filamentcolors.json")
    a = ap.parse_args()
    if a.mode == "fetch":
        return fetch(a.raw)
    raw = json.loads(a.raw.read_text())
    text_out, r = build(raw, json.loads(a.opt.read_text()))
    a.out.write_text(text_out)
    print(f"wrote {a.out} ({len(text_out.encode())} bytes)")
    print(
        f"swatches kept {r['swatches']}, skipped {r['skipped']}, at 100: {r['atLeast']}"
    )
    print(f"attached to an OpenPrintTag entry without TD: {r['attached']}; own entries: {r['own']}; "
          f"left out as ambiguous: {r['ambiguous']}; matched to an entry that has its own TD: {r['both']}")  # fmt: skip
    q = r["ratios"]
    if q:
        qs = statistics.quantiles(q, n=4) if len(q) > 1 else [q[0]] * 3
        worst = max(q, key=lambda x: abs(math.log(x)))
        print(f"ratio filamentcolors/OpenPrintTag over {len(q)}: median {statistics.median(q):.2f}, "
              f"quartiles {qs[0]:.2f} / {qs[2]:.2f}, min {min(q):.2f}, max {max(q):.2f}, worst {worst:.2f}")  # fmt: skip
    for b, c in sorted(r["stat"].items(), key=lambda kv: -sum(kv[1].values()))[:12]:
        print(f"  {b}: {dict(c)}")


if __name__ == "__main__":
    main()
