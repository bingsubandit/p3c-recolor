# OpenPrintTag filament data

Data for the filament picker (stage 4 of `docs/ui-redesign.md`). The picker (`components/FilamentPicker.tsx`) shows the bundled short list at once and fetches the full list when it opens.

Starting TDs from a second source (filamentcolors.xyz, CC BY 4.0) are added to this list by the picker; see `docs/filamentcolors.md`. They never replace a TD from here.

## Source and pin

- Database: https://github.com/OpenPrintTag/openprinttag-database, pinned at commit `040fd69b35960650f5004ace0f711bfcea6bc29b` (Dec 2 2026). The commit is also in `meta.commit` of the output.
- Licence: MIT, Copyright 2025 PRUSA RESEARCH A.S. (see the `LICENSE` of the database). Bundling and redistributing is permitted. Required: keep the copyright notice and the permission text with copies or substantial portions. The snapshot carries the copyright and licence in `meta`; the app's credits page (`components/Credits.tsx`, text in `lib/credits.ts`, tested in `Credits.test.tsx`) carries the full MIT text and the line "Filament data from the OpenPrintTag database, Copyright 2025 PRUSA RESEARCH A.S., MIT licence". The data is provided "as is" without warranty, so no value in it is verified by us.

## Files

- `tools/build_openprinttag.py` builds `app/src/assets/openprinttag.json` (the short list, inlined in the bundle) and `app/public/openprinttag-full.json` (every FFF entry with a colour or a TD, served beside `index.html`, never inlined; `scripts/check_bundle.mjs` fails the build if it is) in the same compact column rows: brand and material indexes, name, hex without `#`, TD, density, flags: 1 more than one colour, plus 2 transparent or 4 translucent from the database's tags of those names).
- `app/src/lib/filaments/openprinttag.ts`: `loadOpenPrintTag()` (short list), `loadFullOpenPrintTag()` (one same-origin fetch of `openprinttag-full.json`, resolved against the page URL so it works under `/p3c-recolor/`; cached in memory, a failure is not cached so the picker's retry fetches again), `searchFilaments(query, {material?, limit?})`, `toFilamentDraft(entry)` (brand, name, hex, TD; unknown fields stay undefined).
- Tests: `app/src/lib/filaments/openprinttag.test.ts` (incl. the < 150 KB size test), `openprinttagFull.test.ts` (full file and loader), `app/tests/component/FilamentPickerFull.test.tsx`, `app/e2e/filamentFull.spec.ts`.

## Regenerate

```
git clone https://github.com/OpenPrintTag/openprinttag-database.git /tmp/opt
git -C /tmp/opt checkout 040fd69b35960650f5004ace0f711bfcea6bc29b
python3 -I tools/build_openprinttag.py /tmp/opt        # needs PyYAML
```

To move the pin, check out a newer commit, run with `--allow-other-commit`, then update `PIN` in the script and this page. The script is deterministic.

## What is kept

The full database holds 16,748 materials (16,547 FFF, 201 SLA resins, several MB). A 150 KB cap on the inlined bundle makes a subset necessary there, so the short list keeps FFF only: first every entry with a TD (125), then whole brands in priority order while the cap allows (Prusament, Polymaker, BambuLab, Overture, SUNLU, ELEGOO, eSUN, Hatchbox, PrintedSolid, Creality, ERYONE, Anycubic fit; ColorFabb, Fiberlogy, Extrudr, 3DJake, Amolen did not), common materials with a hex only (PLA, PETG, ABS, ASA, TPU, PCTG, PC, PA6, HIPS, PVA). Dropped fields: photos, URLs, tags other than `transparent` and `translucent` (picking such an entry makes a clear or a tinted filament, by its colour as for one typed by hand, `seeThroughKind`: the database tags colourless products translucent too; nothing is guessed from the name), certifications, temperatures, hardness, drying data (temperatures are available upstream; not needed for colour). There is no separate colour-name field upstream: the colour is part of the product name, which is what search matches. Multi-colour entries keep the first colour and have `multiColor: true`; the alpha byte of the colour is dropped.

The full file keeps every FFF entry that has a colour or a TD (the same rule: a TD entry needs no colour, anything else does): 16,344 of 16,547 entries (203 dropped: no colour and no TD), 135 brands, 125 with TD, 1,087,192 bytes raw, 166,809 bytes gzip (level 6) (GitHub Pages serves it compressed). SLA resins stay out.

Short-list counts (printed by the script): 2,703 entries, 125 with TD, 2,703 with hex, about 139 KB.
By material (TD in brackets): PLA 1835 (89), PETG 379 (24), TPU 165 (0), ABS 157 (0), ASA 109 (7), PC 37 (5), PA6 18 (0), PVA 3 (0).

## Known gaps

- TD exists upstream for only 125 of 16,748 entries (Prusament 67, Polymaker 50, PrintedSolid 8; the full list adds none). BambuLab, Overture and SUNLU entries have a hex but no TD. The HueForge-derived TDs in `publishedFilaments.ts` (Overture black 0.7, Bambu white 5) are not in this data.
- SUNLU Transparent Mist Black is absent.
- Hexes are the vendors' nominal colours, not measured; a TD from here is a starting guess only.
