# Coverage gaps: untested user-facing behaviour (Dec 12 2026)

Guideline: `docs/testing.md`. Status: **T** tested at a suitable level, **P** partial (callback or presence only, or wrong level), **N** none. Test names are `file: "name"`. Levels: U unit, C component (`<App />` with real state unless noted), E e2e. Note: main has 19 component test files (144 tests), not 3; the gaps are in what they drive, not in the tooling (jsdom, testing-library, user-event are installed and work).

## Inventory

### A. Load (App.tsx drop zone, io, threemf/textured load)

| #   | Action                                                             | Current                                                          | Target | Idea                                                                                                         |
| --- | ------------------------------------------------------------------ | ---------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------ |
| A1  | Drop a painted .3mf                                                | E app.spec "painted cube"; C App.test "lists the 3 paint colors" | T      | none                                                                                                         |
| A2  | Drop .glb/.gltf/.obj/.ply                                          | C App.test "kind: shows clusters"; E app.spec "textured kind"    | P      | add a >=1M-triangle generated OBJ/PLY through `load` (U): loads, clusters and exports without stack overflow |
| A3  | Choose file via the button (file input)                            | E (setInputFiles)                                                | T      | none                                                                                                         |
| A4  | Load example                                                       | C App.test "Load example reports a missing example"; E app.spec  | T      | none                                                                                                         |
| A5  | Unsupported / corrupt file, sidecar-only drop                      | C App.test (3 tests), E app.spec                                 | T      | none                                                                                                         |
| A6  | Load a second model over the first                                 | C "loading a second model replaces the first"                    | T      | none                                                                                                         |
| A7  | PrusaSlicer/Orca 3MF variants (mmu_segmentation)                   | U prusa.test                                                     | T      | none                                                                                                         |
| A8  | Large painted 3MF (1M triangles) load                              | none                                                             | U      | generated painted 3MF, `load` and `export` under the time budget                                             |
| A9  | Recolour of a textured model at 1M triangles (palette size change) | none                                                             | U      | `textured` cluster+paint of a generated mesh                                                                 |

### B. Palette rows (PalettePanel, core recolour flow)

| #   | Action                                                                      | Current                                                                                                     | Target  | Idea                                                                                                                                       |
| --- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| B1  | Pick a target colour with the row colour input                              | P PalettePanel.test "target color picker calls onTarget"                                                    | C (App) | change the colour twice in `<App />`, assert the input and the row keep the new value and the recipe/preview change (snap-back regression) |
| B2  | Same, with a native colour input in a real browser                          | none                                                                                                        | E       | one e2e: set colour, wait for re-solve, value stays                                                                                        |
| B3  | Tick a row, Merge, Unmerge, Show all, Clear selection                       | C App.test "merge needs two", "three ticked layers merge"; PalettePanel.test                                | T       | none                                                                                                                                       |
| B4  | Alternatives list: pick another recipe                                      | P PalettePanel.test "lists alternatives and picking one calls onPick"                                       | C (App) | pick an alternative, assert recipe text, swatch and exported slots change                                                                  |
| B5  | Hand-edit a recipe (percent per filament)                                   | none (no control found; confirm with Maia whether one is planned)                                           | C       | if present: edit, assert normalised sum and re-solve                                                                                       |
| B6  | Lock/unlock a row, then slider keeps it                                     | C App.test "switch slider re-solves ... locked rows stay"                                                   | T       | none                                                                                                                                       |
| B7  | Eye: hide a row; hidden in viewer                                           | E state.spec "the eye hides it"; PalettePanel.test                                                          | T       | none                                                                                                                                       |
| B8  | Select/hover row highlights region; click region in viewer selects row      | E state.spec (row side only); viewer-click side none                                                        | E       | click the canvas at a known region, assert the row opens (WebGL picking)                                                                   |
| B9  | Order layers (size / worst match)                                           | C PalettePanel.test "orders the layers"                                                                     | T       | none                                                                                                                                       |
| B10 | Adjust to print: lighter, darker, warmer, cooler, saturation, picker, Reset | C PalettePanel.test "After printing", RowSections.test (real state: each section changes only what it says) | P       | in `<App />`: each nudge changes the preview colour in the expected direction                                                              |
| B11 | See-through: kind, tint, attenuation, thickness, background, slot           | C PalettePanel.test (5 tests), App.test "marking a part see-through"                                        | T       | none                                                                                                                                       |
| B12 | Colour-picker state after reload (persistence of targets)                   | E state.spec "state survives a reload" (not targets)                                                        | C       | edit a target, remount App on the same fake IDB, value restored                                                                            |

### C. Optimizer and options (App.tsx panel)

| #   | Action                                                | Current                                                           | Target | Idea                                                                        |
| --- | ----------------------------------------------------- | ----------------------------------------------------------------- | ------ | --------------------------------------------------------------------------- |
| C1  | Switch-count slider (drag, re-solve once, end values) | C "switch slider re-solves once after the drag stops"; E app.spec | T      | none                                                                        |
| C2  | Merge colours closer than dE (number input)           | P App.test "merge and cap controls sit in closed fold" (presence) | C      | set dE 10, assert row count drops                                           |
| C3  | Max mixed filaments cap, "No cap"                     | C "Advanced: max mixed filaments cap and No cap reset"            | T      | none                                                                        |
| C4  | Re-optimize all                                       | C "Re-optimize all keeps the palette"                             | T      | none                                                                        |
| C5  | Palette colours slider (textured)                     | C App.test (2), E (2)                                             | T      | none                                                                        |
| C6  | Transparency in the mix target checkbox               | C App.test "is off for the opaque set... on" and "defaults to on" | T      | none                                                                        |
| C7  | View toggle painted/predicted                         | C "view toggle switches the viewer mode"                          | P      | assert the mesh colours differ (unit on viewer colour buffer, or e2e pixel) |
| C8  | Layer order select (top/bottom)                       | P PalettePanel.test (rendering only)                              | C      | change order, assert the exported layer order                               |

### D. Filaments and printer (FilamentList, FilamentPicker, PrinterCard, PrinterSetup)

| #   | Action                                                                                                                 | Current                                                                 | Target | Idea                                                                                    |
| --- | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------- |
| D1  | Swap a filament in a slot via the picker (search, brand, material, TD filter, pick)                                    | C PrinterSetup.test "picking a database filament"; E printer.spec       | P      | in `<App />`: swap slot 2, assert recipes change and the rebake banner shows            |
| D2  | Picker filters: search text, Brand, Material, "has TD"                                                                 | none                                                                    | C      | each filter narrows the result list                                                     |
| D3  | Custom filament form (name, brand, material, colour picker + hex, TD, see-through, attenuation, validation, Use, Back) | C PrinterSetup.test "custom filament keeps see-through"; E printer.spec | P      | invalid hex/TD disables Use; colour picker and hex field stay in sync (snap-back class) |
| D4  | Edit details of current filament, Remove this slot                                                                     | none                                                                    | C      | remove slot, count drops, palette re-solves                                             |
| D5  | Filament count stepper (fewer/more)                                                                                    | C PrinterSetup.test "stepper is bounded"; E printer.spec                | T      | none                                                                                    |
| D6  | Filament sets menu: select, copy, delete                                                                               | C PrinterSetup.test (edit forks, select calibrated, delete)             | P      | copy set, select it, assert the slots; delete current set falls back                    |
| D7  | Rebake after swap: progress, Cancel (RebakeBanner), re-solve                                                           | E rebake.spec (4.4 min); C PrinterSetup.test "rebuilds with progress"   | P      | component test with a small fake bake (Cancel works, banner clears); keep e2e as @slow  |
| D8  | Printer model select, heads input, slot "use for colours"                                                              | C PrinterSetup.test; E printer.spec, heads6.spec                        | T      | none                                                                                    |
| D9  | Add printer from template 3MF, Remove printer                                                                          | C "adds a printer from an uploaded template"                            | P      | remove printer asserts fallback                                                         |
| D10 | Export/Import setup JSON                                                                                               | C PrinterSetup.test                                                     | T      | none                                                                                    |
| D11 | Rebuild table / Stop                                                                                                   | C PrinterSetup.test "rebuilds"                                          | P      | Stop mid-bake                                                                           |

### E. Export

| #   | Action                                                               | Current                                                                  | Target    | Idea                                                                                                |
| --- | -------------------------------------------------------------------- | ------------------------------------------------------------------------ | --------- | --------------------------------------------------------------------------------------------------- |
| E1  | Export opens checklist; Cancel exports nothing; Export downloads     | C App.test (2); E layers.spec "export checklist"                         | T         | none                                                                                                |
| E2  | Export content: slots, sub-layer settings, template files, check_3mf | C "exports a valid P3C 3mf download"; U export*.test; golden hash        | T         | none                                                                                                |
| E3  | Export of a 1.1M-triangle model                                      | none (escaped bug)                                                       | U + one E | generated mesh through `export`, assert size, objects, no overflow; E only for the browser download |
| E4  | Export of textured model after palette change                        | C App.test "kind: ... then exports"                                      | T         | none                                                                                                |
| E5  | ExportChecklist content (warnings: see-through, heads)               | U exportChecklist.test; C "without a clear filament ... checklist warns" | T         | none                                                                                                |
| E6  | Export with locked/hidden/merged rows                                | none                                                                     | C         | merge+lock then export; slot data match                                                             |

### F. Calibration and print check

| #   | Action                                                           | Current                                                                       | Target | Idea                                                                  |
| --- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------ | --------------------------------------------------------------------- |
| F1  | Calibration dialog: open, notes, card download, legend           | C CalibrationDialog.test (8) + src/components (5); E calibrate.spec           | T      | none                                                                  |
| F2  | Card photo: corners, fit, apply, second photo                    | C PhotoMarker/V3PhotoMarker/CardPhotos/SwatchPhotoFlow; E calibrate, v3clicks | T      | none                                                                  |
| F3  | Print check swatch: download, photograph, apply measured colours | C SwatchPrint.test, SwatchPhotoFlow.test; E app.spec                          | T      | none                                                                  |
| F4  | Export/Import corrections, Reset all                             | none                                                                          | C      | export, reset, import, assert the preview and corrected badges return |
| F5  | Loupe, PhotoIssues, PlatePhotos, CornerDiagram                   | partly via marker tests; no direct                                            | C      | low value; add only when changed                                      |
| F6  | Calibration status and TrustChip text                            | C CalibrationStatus.test, TrustChip.test; E printer.spec                      | T      | none                                                                  |

### G. Shell, viewer, persistence

| #   | Action                                                    | Current                                      | Target | Idea                                                         |
| --- | --------------------------------------------------------- | -------------------------------------------- | ------ | ------------------------------------------------------------ |
| G1  | Tabs Colors/Start vs Setup                                | E layout.spec                                | T      | none                                                         |
| G2  | Clear model (two clicks)                                  | C App.test; E app.spec, state.spec           | T      | none                                                         |
| G3  | Splitter drag, keys, reset                                | C Splitter.test; E state.spec                | T      | none                                                         |
| G4  | Viewer: orbit/zoom, Reset view, fit large model           | E heads6.spec "fit to view"                  | P      | orbit changes the camera, Reset view restores it             |
| G5  | Viewer on a 1M-triangle model: renders, stays interactive | none                                         | E      | generated mesh in a PLY, canvas non-blank, frame time budget |
| G6  | State survives reload; corrupt state starts clean         | E state.spec; U state.test, persistence.test | T      | none                                                         |
| G7  | Credits, Section, TrustChip popovers                      | C (3 files), E printer.spec                  | T      | none                                                         |
| G8  | Layout on phone width, trust popover                      | E layout.spec                                | T      | none                                                         |
| G9  | Other browsers (WebKit)                                   | none                                         | E      | see WebKit note                                              |
| G10 | ?dev page tasks                                           | C DevPage.test; E dev.spec                   | T      | none                                                         |

## Counts

62 user actions inventoried (A 9, B 12, C 8, D 11, E 6, F 6, G 10). T 34, P 17, N 11. Not fully tested: 28 (B5 is a control that may not exist; confirm with Maia).

## Batches (about 1-2 h of agent work each, by user impact)

1. **Colour picker and palette editing in `<App />`** (B1, B4, B10, B12, C2, C8): real-state component tests that would have caught the snap-back. Needs the picker fix to land first. 1.5 h.
2. **Big-model load, recolour, export** (A2, A8, A9, E3, plus a shared generated-mesh helper in `tests/helpers`): unit tests with 1M triangles, budgeted. Needs the stack-overflow fix first. 2 h.
3. **Filament swap and picker** (D1, D2, D3, D4, D6, D9): component tests for FilamentPicker, FilamentList, PrinterCard in `<App />`. 2 h.
4. **Export variants** (E6, F4): merged, locked, hidden rows; corrections export/import. 1 h.
5. **Rebake without the 4-minute e2e** (D7, D11): component test with a small bake; tag `rebake.spec` `@slow`. 1.5 h.
6. **Viewer in a real browser** (B2, B8, G4, G5): colour picker e2e, click-to-select region, orbit/reset, big-mesh canvas. 1.5 h.
7. **WebKit project in CI** (G9): see below. 1 h.
8. **View toggle and remaining partials** (C7, D3 sync, D10 edge cases, F5 as touched). 1 h.
9. **Speed clean-up**: shrink or move `synthV3` (79 s), `sets` (48 s), `persistence` (41 s), `pinLayoutComparison`, `devTasks`, `setMessages`, the 13 s CalibrationDialog test, so the unit tier fits its 90 s budget (times measured under 4 parallel workers; re-measure alone first). 2 h.

## WebKit note

Cheap, about 1 h. Add a `webkit` project (`devices['Desktop Safari']`) to `app/playwright.config.ts` and move the chromium-only `launchOptions` (`--use-gl=angle`, swiftshader, `executablePath`) into the chromium project. In `ci.yml` change the install step to `npx playwright install --with-deps chromium webkit` and run `--project=chromium --project=webkit` (or a matrix job so the two run in parallel; keep `rebake.spec` and `@slow` on chromium only). Not tried here: this box has no WebKit browser (`/opt/pw-browsers` has only Chromium), so the first CI run may show WebGL or file-input differences to fix. Expect the WebGL tests to need a software-GL check on the WebKit runner.
