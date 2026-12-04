# Printer catalogue (stage 1: data only)

`app/src/lib/printers/catalogue.json` lists the 16 Bambu models of Bambu Studio's `BBL.json` (X1 Carbon, X1, X1E, P1P, P1S, A1 mini, A1, H2D, H2D Pro, H2S, P2S, H2C, X2D, A2L, H3C, P3C). Typed loader: `app/src/lib/printers/catalogue.ts`. Not wired into the UI or `printers.ts` yet.

## Regenerate

```
git -C <BambuStudio> checkout v02.09.02.62      # sparse checkout of resources/profiles/BBL* is enough
python3 tools/build_printer_catalogue.py --bs <BambuStudio>
```

The script refuses a checkout that is not at the tag. It writes `catalogue.json` (tag and commit under `source`) and `profile-pins.json` (model_id, setting_id, printable area, default filament preset read straight from the 0.4 preset, used by the tests as a cross-check). Pinned: tag `v02.09.02.62`, commit `23a33758933e712c6041e1f8f135f7d6b50004aa`. Bump the tag deliberately and review the diff. To also check the raw machine files, run the tests with `BAMBUSTUDIO_DIR=<checkout>` (skipped otherwise).

## Fields

- From the profiles (machine presets, inheritance resolved; filament presets by `compatible_printers`): `modelId`, `nozzles[d].preset/settingId` (0.2/0.4/0.6/0.8), bed bbox and size, `excludeAreas`, `extruderPrintableAreas`, `printableHeight`, `extruderMaxNozzleCount`, `handleHotendAsExtruder`, `defaultFilamentPreset` (the printer's PLA Basic; names are irregular, so taken from the data), `filamentTypes` (types with a preset compatible with the 0.4 nozzle).
- `architecture`, derived: `handle_hotend_as_extruder` = tool-changer (P3C, H3C); two extruders with more than one nozzle on one = nozzle-rack (H2C); two extruders = dual-nozzle (H2D, H2D Pro, X2D); else single-nozzle.
- `bed.usableBox`: largest axis-aligned box inside the bed that avoids the exclude areas (the X1/P1 strip 18 x 28 mm at the origin) and lies in every extruder's printable area (dual-nozzle: the shared region). Tests require a 130 mm piece to fit every model with margin.

## Slots

AMS data is not in the profiles, so it is hand-kept in the script (`SWAP_FACTS`, `HOT_SHIPPED`). Hot slots are tools or nozzles that stay in the machine (`shipped` may be null, `max` is from the profile); `swapSlots` lists filament units (AMS) feeding them, or is null when not known. Nothing is invented and there are no confidence labels.

- Known: X1, X1 Carbon, X1E, P1P, P1S take up to 4 AMS (4 slots each); H2D takes 4 AMS 2 Pro and 8 AMS HT; P3C ships 5 heads (standing rules; the profile allows 7).
- Null: all other AMS data, and heads shipped for H2C (max 7 = 1 + 6 rack) and H3C (max 9).

## Findings checked against the profiles

All agreed with the researcher's summary: 16 models, beds, PPS on H2x/H3C/X1E only, no ABS/ASA/PA/PC on A1 mini and A2L, architectures. Details to know: X2D's `printable_area` has a trailing space in the profile (stripped); H3C allows 9 nozzles, H2C `[1, 6]`.
