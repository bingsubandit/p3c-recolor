# OpenPrintTag filament data

Data for the filament picker (stage 4 of `docs/ui-redesign.md`). No UI uses it yet.

## Source and pin

- Database: https://github.com/OpenPrintTag/openprinttag-database, pinned at commit `040fd69b35960650f5004ace0f711bfcea6bc29b` (Dec 2 2026). The commit is also in `meta.commit` of the output.
- Licence: MIT, Copyright 2025 PRUSA RESEARCH A.S. (see the `LICENSE` of the database). Bundling and redistributing is permitted. Required: keep the copyright notice and the permission text with copies or substantial portions. The snapshot carries the copyright and licence in `meta`; the app's NOTICE / credits page (UI stage) must include the full MIT text and the line "Filament data from the OpenPrintTag database, Copyright 2025 PRUSA RESEARCH A.S., MIT licence". The data is provided "as is" without warranty, so no value in it is verified by us.

## Files

- `tools/build_openprinttag.py` builds `app/src/assets/openprinttag.json` (compact column rows: brand and material indexes, name, hex without `#`, TD, density, multi-colour flag).
- `app/src/lib/filaments/openprinttag.ts`: `loadOpenPrintTag()`, `searchFilaments(query, {material?, limit?})`, `toFilamentDraft(entry)` (brand, name, hex, TD; unknown fields stay undefined).
- Tests: `app/src/lib/filaments/openprinttag.test.ts` (incl. the < 150 KB size test).

## Regenerate

```
git clone https://github.com/OpenPrintTag/openprinttag-database.git /tmp/opt
git -C /tmp/opt checkout 040fd69b35960650f5004ace0f711bfcea6bc29b
python3 -I tools/build_openprinttag.py /tmp/opt        # needs PyYAML
```

To move the pin, check out a newer commit, run with `--allow-other-commit`, then update `PIN` in the script and this page. The script is deterministic.

## What is kept

The full database holds 16,748 materials (16,547 FFF, 201 SLA resins, several MB). A 150 KB cap makes a subset necessary, so the script keeps FFF only: first every entry with a TD (125), then whole brands in priority order while the cap allows (Prusament, Polymaker, BambuLab, Overture, SUNLU, ELEGOO, eSUN, Hatchbox, PrintedSolid, Creality, ERYONE, Anycubic fit; ColorFabb, Fiberlogy, Extrudr, 3DJake, Amolen did not), common materials with a hex only (PLA, PETG, ABS, ASA, TPU, PCTG, PC, PA6, HIPS, PVA). Dropped fields: photos, URLs, tags, certifications, temperatures, hardness, drying data (temperatures are available upstream; not needed for colour). There is no separate colour-name field upstream: the colour is part of the product name, which is what search matches. Multi-colour entries keep the first colour and have `multiColor: true`; the alpha byte of the colour is dropped.

Snapshot counts (printed by the script): 2,703 entries, 125 with TD, 2,703 with hex, about 139 KB.
By material (TD in brackets): PLA 1835 (89), PETG 379 (24), TPU 165 (0), ABS 157 (0), ASA 109 (7), PC 37 (5), PA6 18 (0), PVA 3 (0).

## Known gaps

- TD exists upstream for only 125 of 16,748 entries (Prusament 67, Polymaker 50, PrintedSolid 8). BambuLab, Overture and SUNLU entries have a hex but no TD. The HueForge-derived TDs in `publishedFilaments.ts` (Overture black 0.7, Bambu white 5) are not in this data.
- SUNLU Transparent Mist Black is absent.
- Hexes are the vendors' nominal colours, not measured; a TD from here is a starting guess only.
