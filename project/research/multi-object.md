# Several objects on one plate (U.11): design

## Summary

More models can be added to the plate, moved and copied, and exported as one 3MF. With one model the app looks as it does now. There is one palette for the whole plate. Left out on purpose: scaling, by-object printing, several plates in one export, moving the tower.

Joined self-made objects slice correctly in the Bambu Studio command-line slicer and share the filament changes of each layer (evidence in section 0). Not tested: the desktop app, a real print.

Decisions for the owner (recommendation in brackets while open):

1. Two files use exactly the same colour: one row that changes both? (yes, separable at any time)
2. How is an object moved? Decided by Maia, 2026-12-26: objects move only while a Move button is on; otherwise dragging turns the view.
3. When? (basic version before the sealed-test freeze, extras after 1.0; 1.0 does not wait)

Status: step 2 (the scene inside the app, session v4, nothing visible) is in: `app/src/lib/scene/`. Restoring, estimating and exporting take the first object until steps 3 and 4. Step 1 adds the checks to `tools/check_3mf.py` and the measured tower sizes (`app/src/lib/towerSizes.json`, `docs/bambu-studio-notes.md`). Section 0 describes the state before that. Correction to section 5: the tower footprint follows the tool changes per layer (not the filament count alone) and is not strictly monotone in them, so the app should read the table by that key.

---

## Technical part

All `path:line` refer to origin/main `46734543`, under `app/src/` unless stated. "~" marks a line I noted approximately.

### 0. Evidence: what was checked and what was not

Self-made boxes: A, a painted 20 mm cube turned 45 degrees; B, a 30x20x40 box. Joined with a prototype merger, sliced with `bambu-studio-cli`. "Alone" means the same object through the same merger.

**Two objects in one file**

| Plate                                                     | Changes                 | Time            | Grams |
| --------------------------------------------------------- | ----------------------- | --------------- | ----- |
| A alone                                                   | 488                     | 1 h 37 min 26 s | 16.18 |
| B alone                                                   | 799                     | 2 h 57 min 01 s | 33.64 |
| A+B, **shared** mixes                                     | 893                     | 3 h 30 min 36 s | 39.46 |
| A+B, **near-equal** mixes, same filaments                 | 893                     | 3 h 30 min 25 s | 39.46 |
| A+B, no filament in common (A: M+Y, B: C+K)               | 596 (alone 197 and 397) | 2 h 48 min 11 s | 33.11 |
| A+B, both only M+Y                                        | 397 (alone 197 and 397) | 2 h 18 min 27 s | 26.10 |
| Four copies of A                                          | 488                     | 2 h 48 min 11 s | 30.45 |
| B twice as instances of one object, one turned 90 degrees | 799                     | 3 h 56 min 18 s | 46.52 |
| B with 6 walls, A unchanged                               | 893                     | 3 h 51 min 44 s | 46.74 |

- **Each object keeps its own mixes and paint.** Extruded length per filament and per layer in the joined file against the object alone: largest difference 0.015 mm for A, 0.00001 mm for B.
- **Changes are shared per layer.** A layer costs about one change per _distinct filament_ on the whole plate. Examples: 99 layers with 5 filaments had 5 changes each; 98 layers with 4 had 4. Objects with the same filaments add none; objects with no filament in common add up (197 + 397 = 594, measured 596).
- **Shared mixes save slots only.** The project had 11 slots with shared mixes and 17 with near-equal ones. Changes and grams were equal; time differed by 11 s.
- The "no filament in common" and "both only M+Y" plates use other recipes. Compare them with their own "alone" numbers, not with the other rows.
- Per-object settings (6 walls) act on that object only.

**What the slicer does with a bad plate**

| Case                                         | Slicer                                                     | Our `check_3mf.py` today |
| -------------------------------------------- | ---------------------------------------------------------- | ------------------------ |
| ids not remapped                             | refused (155, conflict)                                    | FAIL, correct            |
| two objects overlap                          | refused (155, conflict)                                    | FAIL, correct            |
| object on the tower                          | refused (155, "conflicts found between WipeTower and ...") | **says OK**              |
| unequal layer heights, tower on              | refused (205, "all objects have the same layer heights")   | **says OK**              |
| unequal layer heights, no tower              | slices: 1,690 changes, 4 h 11 min                          | says OK                  |
| object partly outside the bed                | refused (204)                                              | **says OK**              |
| object wholly outside the bed                | **"Success", and the object is silently missing**          | **says OK**              |
| two objects 0.3 mm apart                     | slices                                                     | says OK                  |
| by object, tower on, objects apart as in A+B | refused (193, too close)                                   | says OK                  |
| by object, no tower, further apart           | slices: 1,288 changes, 4 h 48 min                          | says OK                  |

**Tower footprint** (first layer, with its brim; P3C template)

| Print height | 5 filaments per layer | 2 filaments per layer |
| ------------ | --------------------- | --------------------- |
| 10 mm        | 33.4 x 30.6 mm        |                       |
| 40 mm        | 38.0 x 35.2 mm        | 22.8 x 19.3 mm        |
| 120 mm       | 48.6 x 45.8 mm        |                       |
| 200 mm       | 55.6 x 52.2 mm        | 56.3 x 46.9 mm        |
| 250 mm       | 62.6 x 58.5 mm        |                       |

- It depends on the plate's height and on the most filament changes in one layer. It does **not** depend on the number or size of objects: three 200 mm boxes gave exactly the same tower as one.
- For tall prints, height decides almost alone, because the tower widens its foot for stability.
- It grows from a fixed corner: from x 22.3, y 6.7 to at most x 85.0, y 65.2.
- The slicer refuses only real contact. An object starting at x 66 passed with the tower ending at 65.6; one starting at 64 was refused.

**Estimate.** Today's estimator was given the joined plate, with no constant changed. It was run after slicing, so this is a first look and not a pre-registered test.

| Plate            | Time, estimate against slice | Grams  | Changes   |
| ---------------- | ---------------------------- | ------ | --------- |
| A+B shared       | -0.2 %                       | +0.8 % | 905 / 893 |
| Four copies of A | -8.2 %                       | +5.2 % | 499 / 488 |
| B twice          | -7.5 %                       | -3.0 % | 809 / 799 |

The test files and scripts were scratch files and are not kept.

Other findings on the way:

- **The slot plan must be made once per plate.** My first merge failed because the painted and textured writers produced different project settings: only the painted one plans top slots.
- `planTopSlots` plans a top mix for colours that have no top face. The checker warns about unused slots (1 of 11 in AB_shared, 4 of 17 in AB_near). On a shared plate this wastes part of the 64.
- `prime_tower_width 60` in the template is not the footprint. Use the measured table.

### 1. Inventory: where one model is assumed

| Area               | Where                                                                                                                                                       | Assumption                                                                                               | Change                                                                 |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Model type         | `lib/types.ts:8-44`, `:86`                                                                                                                                  | positions in world mm; `states` are the file's own extruders; `raw` is one zip; ExportFn takes one model | Type unchanged; a scene holds several                                  |
| Start palette      | `App.tsx:208-219`                                                                                                                                           | palette from one `sourcePalette`                                                                         | add colours per object                                                 |
| Document           | `App.tsx:246-283`, `lib/undo/store.ts:19-39`, `:60`                                                                                                         | `model`, `name`, `rot` at top level; equality by model identity                                          | `objects[]`                                                            |
| History memory     | `lib/undo/modelRef.ts:24-92`                                                                                                                                | keeps one model besides the current one                                                                  | limit by bytes                                                         |
| Files              | `App.tsx:285-294`, `lib/state/persist.ts`                                                                                                                   | one files array                                                                                          | one record per source                                                  |
| Conversion         | `App.tsx:473-513`, `:610-663`, `:753-775`                                                                                                                   | one `tex`, one sequence number, one `converting`                                                         | keyed by source                                                        |
| Opening            | `App.tsx:525-606`, `:665-750`                                                                                                                               | first 3MF wins, other files ignored                                                                      | every model file is one object                                         |
| Restore, autosave  | `App.tsx:777-862`, `lib/state/session.ts`                                                                                                                   | session v3, one model                                                                                    | v4                                                                     |
| Areas, targets     | `App.tsx:941-954`, `lib/palette.ts:25`                                                                                                                      | shares normalised over one model                                                                         | absolute areas, summed                                                 |
| Match mode         | `App.tsx:1006-1050`                                                                                                                                         | reconverts one texture; "has edits" is asked of the whole palette                                        | per textured object                                                    |
| See-through        | `App.tsx:1434-1443`, `:1516`, `:1537`, `:1685-1696`                                                                                                         | one `groupKinds`, one thickness                                                                          | per object; a row is 'part' only if it is in every object that uses it |
| Rotate, clear      | `App.tsx:1604-1624`, `lib/orientation.ts:118-170`                                                                                                           | whole model                                                                                              | selected object                                                        |
| Export             | `App.tsx:1656-1669`, `:1754`                                                                                                                                | one model, one name                                                                                      | the plate                                                              |
| Tops, estimate     | `App.tsx:1720-1740`                                                                                                                                         | one model                                                                                                | per object, then plate                                                 |
| Menus, panel       | `App.tsx:1815-1990`, `:2110-2360`                                                                                                                           | one texture slider and size                                                                              | in the selected object's row                                           |
| Drop               | `App.tsx:2360-2480`, `EmptyState.tsx`                                                                                                                       | only on the empty state                                                                                  | also on a loaded plate                                                 |
| Viewer             | `Viewer.tsx:58-97`, ~`:699-742`, `:296-330`, ~`:470`                                                                                                        | one mesh, one bounding sphere, one gizmo; picking and hiding by local state                              | one mesh per object; hit gives object and colour                       |
| Top faces          | `lib/topFaceRule.ts:73-90`, `lib/threemf/topFaces.ts:60-250`                                                                                                | depth test over the whole triangle soup; whole zip parsed                                                | per object, which is also correct: a neighbour is not material below   |
| Repeats            | `lib/threemf/load.ts`                                                                                                                                       | placements turned about z count as "turned" and keep the wall mix                                        | allow equal tilt; helps copies                                         |
| Plates in a file   | `lib/threemf/load.ts`                                                                                                                                       | every item of every plate is loaded                                                                      | step 7                                                                 |
| Slot plan          | `lib/threemf/export.ts:128-165`, ~`:420-505`                                                                                                                | from one model                                                                                           | from the plate                                                         |
| Writers            | `lib/threemf/export.ts` ~`:680-843`, `lib/textured/export3mf.ts`                                                                                            | copies one zip; fixed ids 1 and 2, `identify_id` 118                                                     | write objects, then assemble                                           |
| Textured placement | `lib/textured/index.ts`, `paintMesh.ts:123-165`                                                                                                             | centred on the bed                                                                                       | keep; placement comes on top                                           |
| Estimate           | `lib/printEstimate.ts` ~`:150-255`, ~`:535-745`                                                                                                             | one stack; non-linear in total area                                                                      | works on a joined plate already; section 5                             |
| Checker            | `tools/check_3mf.py`                                                                                                                                        | "rotations are not used by our exports" is out of date                                                   | step 1                                                                 |
| Not affected       | swatch print (`calibration/swatch.ts`) and setup files                                                                                                      | work on recipes and hold no project                                                                      | none                                                                   |
| Must keep working  | `lib/benchmark/exportRun.ts:119`, `lib/strip.ts:769`, `lib/calibration/card.ts:754`, `calibration/v3/plate.ts:653`, `calibration/blackV/build.ts:223`, sims | call `exportP3C(model, assignments, ctx)`                                                                | the signature stays, as a plate of one                                 |

### 2. How others do it

Public pages and forums only; no code was read. The Bambu wiki could not be opened (HTTP 402), so those points come from search summaries.

- **Open or add.** PrusaSlicer separates Open (with settings) from Add (objects only) [1]. Bambu users report that importing a 3MF replaces the plate or loses colours [2].
- **Several files at once.** Bambu asks whether they are parts of one assembly or separate objects, and drops each to the bed [3].
- **Copies.** Prusa instances share shape, tilt and scale, and differ in turn and place. A copy can be separated [4].
- **Arrange.** Bambu arranges one plate or all plates, skips locked ones, and adds or removes plates [5].
- **Tower.** It is an object on the plate. Users do end up with it off the plate [6]. Orca had to fix objects being arranged against it [7]. It is not available when printing by object [8].

What we do better, and why:

- Adding keeps the colours of both files, which is the point of this app.
- Equal colours share a mix.
- The exported plate is valid by construction: on the bed, off the tower, within the mix limit. An object that is left out is always named; the slicer drops it silently.

[1] forum.prusa3d.com/forum/prusaslicer/load-multiple-3mf-like-i-did-with-stl
[2] forum.bambulab.com/t/3mf-import-behavior-changed-in-recent-bambu-studio-versions/264024
[3] forum.bambulab.com/t/importing-multiple-objects-from-fusion-360-to-bambu-studio/62826, /t/merge-items-bambu-studio-automatically-drops-to-bed/139831
[4] help.prusa3d.com/en/article/copy-paste-instances_1769
[5] wiki.bambulab.com/en/software/bambu-studio/auto-arranging, /plates_management
[6] forum.bambulab.com/t/prime-tower-off-plate/250881
[7] orcaslicer.com/wiki/releases/release_2_5_3.html
[8] wiki.bambulab.com/en/software/bambu-studio/parameter/prime-tower

### 3. Data model

```ts
interface PlacedObject {
  id: number; // never reused
  name: string;
  source: ModelRef; // immutable; copies share it
  colours: Record<number, number>; // the file's extruder -> palette colour id
  rot: Rotation;
  at: [number, number] | null; // footprint centre on the bed; null = as in the file
  tex?: TexSettings; // size and palette colours, textured only
}
// ProjectDoc: model, name, rot  ->  objects: PlacedObject[]
```

- **`LoadedModel` stays as it is**, in the file's own numbers. Existing per-model functions get a _local view_: the plate palette looked up through `colours`. One object and many objects take the same path.
- **One palette per plate**, keyed by colour id. The first object maps each number to itself, so old sessions and golden files do not change.
- **Equal colours** join when hex and kind (part or painted) are identical and neither has a see-through setting. They join through the existing `links` merge, so Unmerge already separates them.
- **Near-equal colours are not joined.** That would need an invented threshold. Palette size, Merge and shared recipes already cover it. Texture colours are sampled per file and will rarely be identical.
- **"Only this object":** the inspector of a shared colour offers All objects / Only the vase. The second gives that object a new colour id.
- **Undo.** An object record is around 100 bytes and shapes are shared. Sources held only by history may total at most the bytes of the largest state in the timeline. For one model that equals today's rule.
- **Sessions.** v3 becomes v4 with one object, `at: null`, reading the existing `project-files` record. New sources get their own IndexedDB record, so adding a file does not rewrite the others. An older build that meets v4 starts empty. Setup files need no migration.

Rejected:

- _One joined LoadedModel._ Every move rebuilds everything, and copies multiply memory.
- _One palette per object._ More rows, and no sharing of the limited slots.
- _A separate multi-object mode._ Two paths to test forever.

### 4. Interaction

| Action                     | Behaviour                                                                                                                                                                                                                                                                                          |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Add                        | Drop on the plate, or File > Add model. The + is in the object list, so it appears with the second object. On a phone: Menu > Add model. Several files give one object each; textures go with their model.                                                                                         |
| Replace                    | "Open instead" when dropping, or File > Open. Undo brings the old plate back.                                                                                                                                                                                                                      |
| Select                     | Click selects the colour, as today, and marks its object. Clicking a list row selects the object and filters the palette; the x clears the filter. The small object pictures in the colour rows stay visible while filtered: they show that a colour is also used elsewhere, before you change it. |
| Move                       | Move tool on: drag an object, arrow keys to nudge. Dragging empty space still turns the view. Release on another object or the tower returns it to the last free place.                                                                                                                            |
| Rotate, lay on a face      | Existing tool, on the selected object.                                                                                                                                                                                                                                                             |
| Copies                     | Stepper in the row. Copies with the same source, colours and tilt share a row (x8). Minus removes the selected copy; the bin removes the row.                                                                                                                                                      |
| Arrange                    | One button, one undo step. Turns are kept.                                                                                                                                                                                                                                                         |
| No room                    | The object stays beside the plate, marked in amber, and is left out of estimate and export. The export dialog repeats this in one line. A single model is never blocked, as today.                                                                                                                 |
| Several plates in one file | First version: refuse with "This file has 3 plates" rather than stack them. Later: choose one by picture.                                                                                                                                                                                          |
| Several parts              | A file moves as one object. Later: split into its build items; items whose footprints overlap stay together.                                                                                                                                                                                       |
| Very different sizes       | Fit view frames the selected object, or the plate if nothing is selected.                                                                                                                                                                                                                          |
| Tower                      | A flat footprint on the plate. A faint outline of its height only while an object is being dragged.                                                                                                                                                                                                |
| One object                 | Looks as now: no list, no pictures in the colour rows, no Move or Arrange button, no tower footprint.                                                                                                                                                                                              |
| Phone                      | The sheet gets Colours / Objects. Same Move tool. The list is not shown for one object.                                                                                                                                                                                                            |

Left out: scaling a 3MF (it changes wall counts and so colours), by-object printing, several plates in one export, moving the tower, groups, cost per object.

### 5. Print truth

- **Layer height.** With the tower on, all objects need the same layer height; the slicer refuses otherwise (`docs/bambu-studio-notes.md:53`, confirmed by `t_layer`). A plate of several objects uses our template's 0.2 mm. A file's own layer height, height ranges and variable profile are dropped, and the export dialog says so once. One object keeps them, as today.
- **Colour does not depend on place** or on turning about the vertical axis in our model. Tilt matters, and is already per object. Moving therefore never needs a new solve.
- **Tower footprint.** Reserve the rectangle from the measured table, taking the next larger measured height and the full number of filaments. No formula of ours. This is safe as long as the footprint only grows with height and filaments, which all measurements show. Step 1 adds the missing points: 80 and 160 mm, 260 mm (the printer's limit) and six filaments. Placing a taller object can enlarge the tower; an object it then touches gets the amber mark, and nothing is moved silently.
- **Spacing.** The slicer needs none (0.3 mm passed), so spacing is about brims and getting parts off the plate. Arrange uses 10 mm: twice the template's 5 mm `brim_width`. The automatic brim was absent on boxes up to 200 mm tall and about 7 mm on a 250 mm one, so two very tall thin objects can have touching brims. Dragging by hand allows any gap without overlap.
- **64 mixed slots for the whole plate.** Wall mixes come first, so the palette is capped at 64 wall mixes. Top mixes take what is left, by gain, and only for colours that have a top face in an object that uses tops. A colour without a top slot keeps its wall mix. The preview must read the same plan as the exporter; that is the test. If the parked middle mix returns, it goes last in the same queue. Textured objects keep wall mixes (owner decision, 25 Dec).
- **Estimate.** Per object: volumes and seconds per layer. Per plate and layer: add the seconds, apply the minimum layer time once, take the _union_ of filaments, count changes and waste from that. Summing single estimates is wrong: for A+B it would say 1,287 changes instead of 893. The existing `switchesOf` already gives the right count for a joined plate (905 against 893), so no new model is needed; the per-object version must equal the joined one. One object must give exactly today's numbers.
- **Honest evaluation of the estimate.** Do not refit any constant. Slice two-object plates that were never used for the fit, record the predictions first, score once and report. The single-object reference is median 2.5 %, worst 16 % (`docs/print-estimates.md`).
- **By layer only.** By object, A+B took 1,288 changes and 4 h 48 min instead of 893 and 3 h 31 min, and the objects had to stand further apart.

### 6. Export

`exportP3C(model, ...)` becomes a plate of one. Inside:

1. **Plan** slots and recipes once for the plate.
2. **Write** each source with that plan, using the existing painted or textured writer.
3. **Assemble**, skipped for one object so its bytes stay identical:
   - new ids across the whole project, keyed by (file, old id), for objects, components and colour resources;
   - renamed `3D/Objects/*.model`, relations and UUIDs;
   - parts, plate instances and `identify_id` in `model_settings.config`;
   - placement multiplied into the build items;
   - files that refer to objects by _order_ (`layer_config_ranges.xml`, `docs/bambu-studio-notes.md:60`).

| From the sources                  |                                                                                 |
| --------------------------------- | ------------------------------------------------------------------------------- |
| Kept                              | shapes, painting, parts and names, per-object settings such as infill and walls |
| Replaced by our template          | printer, process, filaments, tower (already so today)                           |
| Dropped with more than one object | layer heights, thumbnails, other plates, embedded presets, attachments          |

Copies: write the shape once with several build items. `t_inst` slices correctly, also with one copy turned by 90 degrees. Not yet checked: turned instances of a painted object with top mixes (`topFaces.ts` leaves these alone today).

Rejected: _let the user import our single files into Bambu Studio._ That is the case where colours are reported lost [2], and each file carries its own slot list.

### 7. Plan

| #   | Step                                                                                                                                                                                                           | Size | Goes live? | Tests                                                                                                             |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ---------- | ----------------------------------------------------------------------------------------------------------------- |
| 1   | **Gate: slicing part passed.** Left: teach `check_3mf.py` bed limits, tower rectangle, rotated footprints and unequal layer heights; measure the missing tower sizes; open one joined file in the desktop app. | S    | tool only  | the `t_*` files must fail for the right reason; every existing 3MF still passes                                   |
| 2   | **Scene inside, no visible change.** `objects[]`, local view, session v4, history by bytes, viewer draws a list.                                                                                               | L    | yes        | byte-identical exports (`p3cExport.hash`, `topRecipeExport`, `topFaceRule`); estimates equal; v3 session restores |
| 3   | **Plate export and estimate.** One plan, assembler, combined estimate. Not reachable from the UI.                                                                                                              | L    | yes        | painted+painted, painted+textured, same file twice; preview plan = export plan; checker; slice                    |
| 4   | **Smallest useful version.** Add, automatic free place, list, remove, tower outline, "no room".                                                                                                                | M    | yes        | e2e: drop, add, export, checker, undo, reload; phone                                                              |
| 5   | **Move, Arrange, copies**, rotate per object.                                                                                                                                                                  | M    | yes        | nothing ends on the tower or outside the bed; copies add little file size; e2e with touch                         |
| 6   | **Only this object**, texture size and colours per object.                                                                                                                                                     | M    | yes        | shared colour split, undo                                                                                         |
| 7   | Choose a plate from a multi-plate file; split a file into its items.                                                                                                                                           | M    | yes        | self-made two-plate file                                                                                          |

The stop condition (a two-object file does not slice, or the tower cannot be bounded) did not occur. The order of the steps and the three decisions stay the same. Step 3 gets smaller, because the estimate already works on a joined plate.

**When.** Steps 1-5 before the freeze (5.1), steps 6-7 after 1.0. The exporter makes the sealed-set prints, so it must not change between the freeze and scoring (5.2). If steps 2-3 are not finished and stable by then, hold all of them until after 5.2. Release (6) does not depend on U.11. Steps 2 and 3 touch the viewer and worker code being changed now for the build plate and smooth rotation, so start step 2 after those land.

**Must stay untouched:** `config/prediction-config-v1.json`, `lib/calibration/`, benchmark scorers (`job1Score.ts`, `job1Side.ts`, `calibration/cardSide.ts`, `sims/job1_score.sim.ts`), locked and sealed data, estimate constants, bytes of one-object exports.

| Risk                                            | Answer                                                                                              |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Bambu Studio rejects or repairs the merged file | shown not to happen in the command-line slicer; open one in the desktop app before step 4 goes live |
| Two sources clash in a file we did not think of | the assembler copies only known files; anything else is dropped and logged                          |
| Preview and export differ when slots run out    | both read one plan; test with more than 64 mixes                                                    |
| Memory on phones                                | shared sources, history limit by bytes; measure with three large models                             |
| Large refactor in `App.tsx`                     | step 2 changes no behaviour and lands alone                                                         |

### 8. Not checked

- The desktop Bambu Studio app and a real print.
- Tower size with six filaments, above 250 mm, and on other printers or purge settings.
- More than two different sources on one plate; painted objects joined with textured ones that bring their own slot plan.
- Real third-party files with odd extras (cut info, brim ears, modifiers).
- Speed and memory with several large models.
- The estimate on combined plates as a proper blind test; three plates were only looked at afterwards.
- Printers other than the P3C: bed size and tower position must come from the printer definition.
- Bambu wiki pages directly.
