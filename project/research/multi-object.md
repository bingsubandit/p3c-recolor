# Several objects in one print (U.11): design

Scope set by Maia, 2026-12-26: this release only has to join several multi-colour models into one 3MF, because Bambu Studio overrides the colours when a model is imported into an open 3MF. Objects that do not fit "should just overflow into a second plate". Managing plates (tabs, choosing, moving, arranging) is the next release. The longer first design, with a code inventory by line, is this file at commit `e1deed2f`.

Not tested: the Bambu Studio desktop app and a real print.

## This release

| Topic                    | Behaviour                                                                                                                                                                                                                          |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Add                      | Drop a file on the open model: two zones, **Add to plate** and **Open**. Or File > **Add model…** (phone: Menu). Several files at once give one object each; a texture goes with its model. The new object is selected.            |
| Objects list             | From two objects on: picture, name, **+**. The selected row has a bin. On a phone the sheet gets the tabs **Palette** and **Objects**. With one object the app looks as it does now.                                               |
| Palette                  | One for the project. Colours with exactly the same hex and kind (part or painted), neither see-through, share a row; Unmerge separates them. Near-equal colours stay apart. Small object pictures in a row show who uses it.       |
| Select                   | Clicking a colour on a model selects that colour as now and marks its object; the palette is not filtered. A list row selects the object and filters the palette; the x on its chip clears that. Clicking empty space clears both. |
| Rotate                   | Rings and lay on face act on the selected object. With none selected, the last one added. With Rotate on, clicking another object selects it; the next click picks its face. Tilt is set here because it changes the colours.      |
| Texture                  | Size and palette-colour controls act on the selected textured object.                                                                                                                                                              |
| Position                 | Automatic, over as many plates as needed, see below. The user arranges in Bambu Studio.                                                                                                                                            |
| Plates                   | Shown side by side as in Bambu Studio, without tabs or names. Fit view frames the plate of the selected object, or all plates when none is selected. The phone shows the same scene.                                               |
| Estimate                 | One figure: the sum over the plates.                                                                                                                                                                                               |
| Undo, reload             | Add, remove and rotate are one undo step each, including any change of place. A reload restores all objects.                                                                                                                       |
| Several plates in a file | Opened alone: as now. Joining it with other objects is refused in both directions: "vase.3mf has 3 plates", and nothing changes.                                                                                                   |

All new text: Add to plate, Open, Add model…, Objects, Remove, "vase.3mf has 3 plates".

### Position

One pure function of the objects in list order (their boxes after rotation) and the printer. **Neither the plate nor the place is stored**: `at` stays null in this release. With one object it is not used, so that object keeps its place in the file and its export does not change.

For each object, in list order:

1. Go through the plates from the first. Reserve the tower: the union of all measured boxes in `app/src/lib/towerSizes.json` at the next larger measured height for the tallest object on that plate, this one included (never less than for a lower height), at the template's tower position. If the larger tower would reach an object already there, go to the next plate.
2. Take the free place closest to the back edge, then to the right one: the corner opposite the tower. Candidate places are the usual ones for rectangle packing, against the plate's edge, the tower or another object.
3. No free place on any plate: start a new one.

The reserve needs only heights, not recipes or places, so nothing is circular. Objects are not turned. The gaps come from the template's 5 mm `brim_width`: 5 mm to the plate's edge and the tower, 10 mm between objects. `bed_exclude_area` of other printers is a second reserved rectangle.

**Stable.** An object depends only on those before it in the list. Adding one never moves another; removing or turning one can only move later ones. The one visible jump is the first object, which leaves the middle of the plate when a second is added.

Synthetic check, 2,000 random sets of 2 to 8 boxes (30 to 120 mm wide, 10 to 200 mm tall):

| Rule                           | Plates used | Adding one moves others |
| ------------------------------ | ----------- | ----------------------- |
| **List order, corner**         | 2,745       | never                   |
| List order, nearest the middle | 4,345       | not checked             |
| Largest first, corner          | 2,612       | can happen              |

Rejected: largest first (5 % fewer plates, but objects change plates when one is added); storing the plate (nothing to store while the user cannot choose it; the next release's Move will need it).

**Too big for an empty plate with its tower** (for a square about 188 mm at 89 mm height, 179 mm at 250 mm): the object gets a plate of its own, in the middle, without a message. That is what the app does today with one oversized model; Bambu Studio then refuses to slice it (155 on the tower, 204 partly off the bed), so nothing is lost silently.

**A file with several plates** could be joined by the same rule, one object per plate of the file. That needs a plate filter in the loader and the writer, a stored plate number per source, and splitting a model that is already open. Refusing it is one check, so that is this release.

### Export

- `exportP3C(model, ...)` keeps its signature and becomes a project of one, with identical bytes. Calibration, benchmark and sims call it.
- **Plan once** for all objects, then write each source with the existing painted or textured writer, then assemble: new ids, renamed model files, relations, parts, plate instances, placement. `layer_config_ranges.xml` refers to objects by order.
- **Plates.** Plate i of n is at column `i % cols`, row `i / cols` downwards, `cols = ceil(sqrt(n))`, stride 1.2 bed sizes; each build item is moved by that and listed in its plate's `model_instance`. `wipe_tower_x/y` **must** get one entry per plate, all the template's: with a single entry Bambu puts the tower of plate 2 in another corner (see the gate).
- **Limit of 64 mixed slots for the whole file**, over all plates: the slot list is part of the project settings. Wall mixes first; the palette size is capped so that they fit. Top and middle mixes take what is left, by gain, as now. Preview and export read the same plan.
- **Layer height.** With the tower on, the slicer refuses unequal layer heights (205). Two or more objects use the template's 0.2 mm on every plate; a file's own heights are dropped, and the export dialog shows "Layer height 0.2 mm" when that changes something.
- Kept from each file: shapes, painting, parts, names, per-object settings. Dropped with two or more: thumbnails, plates, embedded presets, attachments.

### Estimate

Per plate and layer: add the seconds, apply the minimum layer time once, take the union of the filaments, count changes from that. Then add up the plates, each with its own tower. Summing single estimates would give 1,287 changes for A+B instead of the sliced 893. No constant is refitted.

## Steps

| #   | Step                                                                                                                                        | Size | Done when                                                                                                                                                                   |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Checker and tower sizes                                                                                                                     | S    | done                                                                                                                                                                        |
| 2   | Scene inside, no visible change                                                                                                             | L    | exports byte-identical, old sessions restore                                                                                                                                |
| 3   | Export and estimate for several objects and plates, not reachable from the UI                                                               | L    | painted+painted, painted+textured, same file twice, two plates: checker OK, slices, filament per layer and object as when sliced alone; one-object bytes and estimate equal |
| 4   | Add, list, remove, select, shared palette, position over several plates, plates side by side, Rotate and texture controls per object, phone | L    | e2e: drop, add, rotate, export, checker, undo, reload, phone; property test: no overlap, clear of each plate's tower, on its plate, adding never moves another              |
| 5   | Check: Maia opens a joined file with two plates in Bambu Studio. Blind test of the estimate on new joined files, predictions recorded first | S    | colours, plates and towers right in the desktop app; estimate scored once and reported                                                                                      |

`tools/check_3mf.py` already reads the plate grid and checks bed, overlap and tower per plate. Step 3 adds one rule: an error when `wipe_tower_x/y` have fewer entries than there are plates (it now assumes the last entry holds, which is wrong).

Steps 3 and 4 can overlap: the position function and the list do not need the exporter. The exporter must not change between the freeze (5.1) and scoring (5.2), so step 3 lands and is stable before 5.1, or waits until after 5.2. 1.0 does not wait for U.11.

## Evidence

Self-made boxes A (20 mm painted cube) and B (30 x 20 x 40 mm), joined by a prototype, `bambu-studio-cli` 02.09.02.62.

| Print                      | Changes | Time            | Grams |
| -------------------------- | ------- | --------------- | ----- |
| A alone                    | 488     | 1 h 37 min 26 s | 16.18 |
| B alone                    | 799     | 2 h 57 min 01 s | 33.64 |
| A+B, shared mixes          | 893     | 3 h 30 min 36 s | 39.46 |
| A+B, near-equal mixes      | 893     | 3 h 30 min 25 s | 39.46 |
| A+B, no filament in common | 596     | 2 h 48 min 11 s | 33.11 |
| Four copies of A           | 488     | 2 h 48 min 11 s | 30.45 |

- Each object keeps its mixes and paint: extruded length per filament and layer differs from the object alone by at most 0.015 mm.
- A layer costs about one change per distinct filament on the plate, not per object. Sharing a mix saves slots (11 against 17), not time.
- Estimate against slice, looked at afterwards: A+B time -0.2 %, four copies -8.2 %, B twice -7.5 %.
- Slicer errors and tower behaviour: `docs/bambu-studio-notes.md`.

### Gate: several plates in one file (passed, command line only)

Same boxes, `tools/check_3mf.py` OK, then `bambu-studio-cli --slice 0` and each plate alone (`--slice 1`, `--slice 2`). Eleven slots, six of them mixed and shared by both plates. Reference: the same objects in a file with one plate.

| File, plate                            | Changes | Time            | Grams | Reference             |
| -------------------------------------- | ------- | --------------- | ----- | --------------------- |
| Two plates: 1 = A                      | 488     | 1 h 37 min 24 s | 16.18 | 488, 1:37:26, 16.18 g |
| Two plates: 2 = B                      | 799     | 2 h 57 min 04 s | 33.64 | 799, 2:57:14, 33.64 g |
| Two plates: 1 = A+B                    | 893     | 3 h 30 min 30 s | 39.46 | 893, 3:30:35, 39.46 g |
| Two plates: 2 = B and two A            | 893     | 3 h 53 min 30 s | 44.22 | 893, 3:53:32, 44.22 g |
| Three plates: 3 (second row) = B, A, A | 893     | 3 h 53 min 36 s | 44.22 | 893, 3:53:32, 44.22 g |

- **Objects and mixes:** each plate holds exactly its own objects, in the right place (0.001 mm). Filament per object, slot and layer differs by at most 0.015 mm; the tool order is the same in every layer.
- **Tower:** with one entry per plate it stands where the entry says, also when the two differ (x 57.0 to 94.9 for an entry of 60). **With a single entry the tower of plate 2 went to x 12.0 to 49.9, y 217.0 to 252.1**, without an error and unseen by the checker.
- **Layer heights** may differ between plates: 0.2 mm on one and 0.12 mm on the other sliced.
- The sum over plates is therefore the right total: each plate slices as if it were alone.

Not tested: more than 64 mixed slots (the list belongs to the project, so the limit should be per file), painted with textured objects, the desktop app.

## Split files sliced (U.19 step 5, Dec 27)

Every fixture of `app/tests/helpers/multi3mf.ts` was split, exported and sliced (`bambu-studio-cli` 02.09.02.62), and each printed object was also exported and sliced alone: `app/sims/split_slice.sim.ts`, then [split-slice/compare.py](split-slice/compare.py). Flush into infill off, single-part objects written with the object's extruder equal to the part's.

Filament per object, slot and layer, largest difference in mm:

| Fixture                          | Objects | Largest difference |
| -------------------------------- | ------- | ------------------ |
| painted                          | 2       | 0.012              |
| copies, one turned               | 2       | 0.000              |
| inlay                            | 2       | 0.094, see below   |
| stacked pair                     | 2       | 0.000              |
| three plates (one after a split) | 3       | 0.012              |
| height ranges (both 0.2 mm)      | 2       | 0.012              |
| see-through part in two objects  | 2       | 0.000              |
| modifier, one object unprintable | 1       | 0.000              |

The inlay figure is one layer of the body (floating vertical shell) and comes from its place on the bed: the object alone, moved to the same place, differs by 0.000. All exports passed `tools/check_3mf.py`, all slices succeeded; no exporter fault was found.

With the template's flush into infill on, the slicer purges into the sparse infill of whatever is on the plate, so an object's infill can print in another object's filament (up to the whole of a plain box's sparse infill). Not tested: the desktop app, third-party files.

## Next release

Nothing here is being worked on. Wanted: plate management (tabs, names, choosing a plate), Arrange, Move tool, copies, tower outline, "only this object" for a shared colour, opening files with several plates.

- **Move:** objects move only while a Move button is on; otherwise dragging turns the view (Maia, 2026-12-26).
- **Arrange:** the position function is the base; turning about the vertical axis and largest-first order are left.
- **Files with several plates:** one object per plate, by the same rule.
- **Grouping by filament** pays: A+B with the same two filaments made 397 changes together against 594 apart; with none in common 596 against 594.
- **Copies:** several build items of one shape slice correctly, one turned by 90 degrees included.
- **By object** instead of by layer is slower here: 1,288 changes and 4 h 48 min against 893 and 3 h 31 min.
- **Tower outline:** the size is in `towerSizes.json`, by height and changes per layer. It does not depend on the number of objects.

## Not checked

Desktop Bambu Studio; a real print; painted objects joined with textured ones; real third-party files with odd extras (cut info, modifiers); more than 64 mixes; memory with several large models; tower size on printers and settings other than the measured P3C ones; heights above the measured 260 mm. The position rule was tried on random boxes, not on real models or in the slicer.
