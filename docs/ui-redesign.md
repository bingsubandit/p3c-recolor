Superseded on Dec 23 2026 by docs/design-principles.md; kept as history.

# UI redesign plan (approved by Maia, Dec 4 2026)

Screenshots of the UI before the redesign: `project/site/ui-redesign-2026-12-04/` (empty `01-empty.png`, `01b-empty-full.png`; setup `02-setup-builtin.png`, `02b-setup-cmy.png`; loaded `03-loaded.png`; palette `04-palette.png`, `04b-hover.png`, `04c-row-open.png`; `05-painted-mode.png`; `06-aside-all.png`; dialogs `07-swatch-dialog.png`, `08-cal-dialog.png`; `09-after-export.png`; phone `10-mobile.png`).

## Layout

Three persistent columns, modelled on Bambu Studio's Prepare tab.

- **Left**: Printer card and a numbered filament slot list (colour chip, name, brand, calibrated check or estimate marker). Clicking a slot opens a picker with search, filters (brand, material, translucent, has TD) and "Custom filament...".
- **Centre**: 3D viewer with a Painted | Split | Predicted slider.
- **Right**: "Colour layers", in the style of Photoshop/Figma layers: thumbnails, eye, lock, hover outlines the region, selection syncs both ways, transparency per solid part, alternatives folded, three sections per expanded row (Wanted colour, How it's printed, After printing), match shown as a word level (`docs/match-levels.md`), a "!" marker for an unreachable colour with the closest mix shown.
- **Top bar**: trust chip and the main Export button, always visible.
- **Calibration** is its own full-screen mode with steps (1 Check set, 2 Print, 3 Photos, 4 Fit, 5 Result), keyed to (printer, filament set).
- **Narrow screens (< 900 px)**: viewer on top at 50vh, sidebar and layers become tabs, Export a sticky bottom bar.

## Trust chip

Words only, no accuracy numbers until the plate v3 results are in. A popover explains each state.

| State      | Text                                                              | Colour |
| ---------- | ----------------------------------------------------------------- | ------ |
| Estimate   | Estimate only (published colour + TD)                             | amber  |
| Calibrated | Calibrated for this printer and these filaments, `<date>`         | green  |
| Partial    | Partly calibrated: N filaments estimated (also marks those slots) | amber  |
| Stale      | Stale: filaments changed since calibration                        | red    |

## Hidden or removed

Rule (Maia): no roles, no band-aid controls in the UI. The code stays until the black-model decision; roles stay an internal derived detail.

- The "dark" checkbox (`PrinterSetup.tsx`), the per-filament role text, "Allow black in colored mixes" and "Max black in colors", and the footer text about the black patch and the kernel.
- Roof-fit controls ("Fit roof weight", the 45 degree roof photo; `CalibrationDialog.tsx`) go behind a `?debug` URL flag.
- Merge dE and the mixed-filament cap move into an Advanced fold under one switch-count slider. "Rebuild color table" runs automatically.
- The legacy 193 mm plate and the "old plate design" checkbox are removed once plate v3 lands.
- Facts appear in words at the moment they matter, not as labels. Example at calibration: "No opaque black in this set: the black reference will be the darkest filament, which is translucent, so calibration will be less accurate."

## Filament source

Bundled OpenPrintTag snapshot (MIT, (c) 2025 Prusa Research): 16,748 materials, 15,092 with a colour, only 125 with a TD (Prusament 67, Polymaker 50, PrintedSolid 8); Bambu, Overture and SUNLU entries have none.

- Ship all FFF materials with a colour (about 16k, 179 KB gzipped), with a "has TD" filter and a "TD unknown (estimated)" state with a typed TD field (for example from a TD-1 tester).
- Custom editor: name, brand, material, colour, TD, translucency (follows TD). The material selects the Bambu filament preset in the export.

## Decisions taken by approval

- Three columns. One switch-count slider, with merge and cap under Advanced.
- Trust chip in words only. All 16k materials with a "has TD" filter.
- The built-in P3C set is locked and forks a copy automatically when edited.
- Calibration is stale when a slot's filament changes (not the name alone).
- OPEN: which other Bambu printers go first. Ask Maia which she owns; keep the template upload for the rest.

## Stages

Each stage is one implementer brief and ships something usable. UI stages must not change predictions; the golden test stays byte-identical.

1. Quick fixes: `[hidden]` CSS bug, Export and trust chip in a top bar, hidden band-aid controls (`?debug`), "Match: close / fair / far" badge. Done on `feat/ui-stage1`.
2. Three-column layout and narrow screens.
3. Printer card and slot list replacing the set/preset dropdowns (add `material` per filament, session migration test).
4. OpenPrintTag snapshot and picker (build script in `tools/`, JSON in `app/public` lazy-loaded, MIT NOTICE, pinned to the data hash).
5. Custom filament editor.
6. Colour layers v2 (transparency per solid part, UI-only "preview only" until the optimiser supports it).
7. Calibrate mode with steps (the plate step depends on the paused plate v3, the 3D box kernel and the bleed coupon: ship first with swatch and quick plate).
8. Export checklist dialog (slot loading list, opaque black reminder, profile name, `check_3mf` result).
9. Remove the hidden band-aids after the black-model decision and a benchmark without them.

## Problems found in the UI of Dec 3

- `.actions{display:flex}` (`App.css`) overrode the `hidden` attribute (`CalibrationDialog.tsx`), so the "Full plate 26 nubs / Quick start" radios showed inside the swatch dialog. Fixed in stage 1.
- Export sat about 1,200 px down the panel. Fixed in stage 1.
- The "DeltaE x" badge read like accuracy but is target-vs-predicted. Reworded in stage 1.
- No signal whether the preview is calibrated. Trust chip in stage 1.
- Three overlapping simplicity controls (Merge dE, Max mixed filaments, switches slider). Stage 2/3.
- The phone-width viewer collapses to a thin strip. Stage 2.
- No transparency UI (stored in state only). Stage 6.
