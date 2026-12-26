# Several objects in one print (U.11): design

Scope set by Maia, 2026-12-26: this release only has to join several multi-colour models into one 3MF, because Bambu Studio overrides the colours when a model is imported into an open 3MF. Plate logic (several plates, auto-arrange, moving) is the next release. The longer first design, with a code inventory by line, is this file at commit `e1deed2f`.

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
| Position                 | Automatic, see below. The user arranges in Bambu Studio.                                                                                                                                                                           |
| Estimate                 | One, for everything on the plate.                                                                                                                                                                                                  |
| Undo, reload             | Add, remove and rotate are one undo step each, including any change of place. A reload restores all objects.                                                                                                                       |
| Several plates in a file | Opened alone: as now. It cannot be joined with other objects: "vase.3mf has 3 plates", and nothing changes.                                                                                                                        |

All new text: Add to plate, Open, Add model…, Objects, Remove, Not on plate, Some objects not on plate, "vase.3mf has 3 plates". The affected object is marked in the list, so no sentence has to name it.

### Position

One function, run when an object is added, removed, turned or resized and when the printer changes, with two or more objects. One object always keeps its place in the file, so its export does not change.

1. **Reserve the tower.** Take the union of all measured boxes in `app/src/lib/towerSizes.json` at the next larger measured height for the tallest object, at the template's tower position. This needs only the height, not the recipes or the places, so nothing is circular. For the lighthouse (89 mm) it is x 22.3 to 73.5, y 6.7 to 57.0.
2. **Keep** every object whose place is still free. Put each other one in the free place nearest the middle of the plate; on a tie, beside rather than behind.
3. **If something is left over, repack** everything, largest first, starting in the corner opposite the tower. Use the result only if it leaves fewer objects over.
4. **What is still left over** goes beside the plate, wholly outside it.

The footprint is the bounding rectangle after rotation. Objects are not turned. The candidate places are the usual ones for rectangle packing: against the plate's edge, the tower or another object, plus the middle. The gaps come from the template's 5 mm `brim_width`: 5 mm to the plate's edge and the tower, 10 mm between objects. `bed_exclude_area` of other printers is a second reserved rectangle.

Step 3 is needed because a model usually sits in the middle of the plate, where it blocks its neighbours. Synthetic check, 2,000 random sets of 2 to 5 rectangles of 30 to 120 mm: everything fits in 952 sets when nothing may move, in 1,929 with step 3. (The corner was chosen on other random sets.) Four 88 mm objects fit only with step 3.

### Not on plate

The object stays in the exported file, beside the plate, so it can be placed in Bambu Studio with its colours intact. It is left out of the estimate. The app says so three times, briefly: the list row (**Not on plate**), a message when it happens, and the export dialog (**Some objects not on plate**).

- The slicer refuses an object that is partly outside (204) or on the tower (155), so left-over objects must be wholly outside.
- The command-line slicer drops an object wholly outside without a word ("Success"). How the desktop app shows it must be checked in step 5.
- `tools/check_3mf.py` fails such a file, and should: a test for this case expects exactly that finding.

Rejected: leaving the object out of the file (it would be lost silently later on); refusing to add it (the user can place it in Studio).

### Export

- `exportP3C(model, ...)` keeps its signature and becomes a project of one, with identical bytes. Calibration, benchmark and sims call it.
- **Plan once** for all objects, then write each source with the existing painted or textured writer, then assemble: new ids, renamed model files, relations, parts, plate instances, placement. `layer_config_ranges.xml` refers to objects by order.
- **Limit of 64 mixed slots for the whole file.** Wall mixes first; the palette size is capped so that they fit. Top and middle mixes take what is left, by gain, as now. Preview and export read the same plan.
- **Layer height.** With the tower on, the slicer refuses unequal layer heights (205). Two or more objects use the template's 0.2 mm; a file's own heights are dropped, and the export dialog shows "Layer height 0.2 mm" when that changes something.
- Kept from each file: shapes, painting, parts, names, per-object settings. Dropped with two or more: thumbnails, plates, embedded presets, attachments.

### Estimate

Per layer: add the seconds, apply the minimum layer time once, take the union of the filaments, count changes from that. Summing single estimates would give 1,287 changes for A+B instead of the sliced 893. No constant is refitted.

## Steps

| #   | Step                                                                                                                                                                  | Size | Done when                                                                                                                                                       |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Checker and tower sizes                                                                                                                                               | S    | done                                                                                                                                                            |
| 2   | Scene inside, no visible change                                                                                                                                       | L    | exports byte-identical, old sessions restore                                                                                                                    |
| 3   | Export and estimate for several objects, not reachable from the UI                                                                                                    | L    | painted+painted, painted+textured, same file twice: checker OK, slices, filament per layer and object as when sliced alone; one-object bytes and estimate equal |
| 4   | Add, list, remove, select, shared palette, position, not on plate, Rotate and texture controls per object, phone                                                      | L    | e2e: drop, add, rotate, export, checker, undo, reload, phone; property test: no overlap, clear of the tower, on the plate or wholly outside                     |
| 5   | Check: Maia opens one joined file and one with an object beside the plate in Bambu Studio. Blind test of the estimate on new joined files, predictions recorded first | S    | colours intact in the desktop app; estimate scored once and reported                                                                                            |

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

## Next release

Nothing here is being worked on. Wanted: several plates, auto-arrange, Move tool, copies, tower outline, "only this object" for a shared colour, opening files with several plates.

- **Move:** objects move only while a Move button is on; otherwise dragging turns the view (Maia, 2026-12-26).
- **Several plates:** objects that do not fit should make a further plate instead of staying beside this one. Bambu lays plates out in a grid with a stride of 1.2 bed sizes (`docs/bambu-studio-notes.md`). **Not tested:** slicing a file with two plates and shared mixed slots, the tower's place per plate, and whether the 64-slot limit is per file or per plate.
- **Auto-arrange:** the position function above is the base; it would gain further plates and turning about the vertical axis.
- **Grouping by filament** pays: A+B with the same two filaments made 397 changes together against 594 apart; with none in common 596 against 594.
- **Copies:** several build items of one shape slice correctly, one turned by 90 degrees included.
- **By object** instead of by layer is slower here: 1,288 changes and 4 h 48 min against 893 and 3 h 31 min.
- **Tower outline:** the size is in `towerSizes.json`, by height and changes per layer. It does not depend on the number of objects.

## Not checked

Desktop Bambu Studio; a real print; painted objects joined with textured ones; real third-party files with odd extras (cut info, modifiers); more than 64 mixes; memory with several large models; tower size on printers and settings other than the measured P3C ones; heights above the measured 260 mm. The position rule was tried on random rectangles, not on real models or in the slicer.
