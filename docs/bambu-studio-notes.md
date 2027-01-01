# Bambu Studio and P3C: notes, quirks and mistakes

Lessons from P3C Recolor and its test prints. They apply to Bambu Studio 2.9.2 on the P3C unless a note says otherwise. Add to this file whenever something new turns up.

## How mixed filaments actually print

- **Sub-layer mode** (`enable_mixed_color_sublayer = 1`) splits every layer of a mixed slot (except layer 0) into one sub-layer per component. Each sub-layer is ratio × layer height thick and printed at a raised Z, with flow scaled by the ratio.
  - Verified in sliced G-code: 10% C + 90% W at 0.08 mm layers prints C at +0.008 mm, then W at the full layer height. The minority flow is 9.8% at every layer height from 0.08 to 0.28.
  - There is no minimum sub-layer thickness in the code. **Printed test:** 10% C+W and 10% K+W at 0.08–0.28 mm layers show no fading at thin sub-layers. 0.008 mm sub-layers deposit fine, and the 0.08 mm band is slightly _more_ saturated than 0.20 mm (about 3–4 ΔE). K+W shows visible horizontal striping from 0.20 mm up and is smooth at ≤0.16 mm.
- **Order within a layer:** components print in slot-ID order, so the higher slot ID is always on top. For example, white (slot 5) lands on top of cyan (slot 1) in every layer.
- **Layer 0 is not split.** The first layer of a mixed region prints as a single filament. It is the component with the larger share: a 20:80 and an 80:20 mix of slots 1 and 5 printed layer 1 in slot 5 and in slot 1 (`bambu-studio-cli` 02.09.02.62; equal shares not checked).
- **Sub-layer mode off:** ratios snap to p/q with q ≤ 10, and whole layers alternate by deficit round-robin (`ToolOrdering.cpp`).
- **Dialog limits:** at most 3 components per mix, each at least 10%. A 3mf can carry 5% steps (our exporter writes them) and Bambu slices them.
- **Mixed slots** are numbered after the physical slots (6, 7, … on a 5-slot P3C). App exports take up to 64 mixed slots (`MAX_MIXED_SLOTS`, `printers/slots.ts`), Studio's own limit; the exporter refuses more with a message. Calibration prints stay at 24 distinct mixes (`CALIBRATION_MAX_MIXED_SLOTS`). The old calibration plate drops the mixes beyond 24 distinct ones, last in its priority list first (a 7-filament set wants 39), and says so in the dialog. See "Mixed filament limits and gradients" below.
- **Painted top faces** carry their color down `top_color_penetration_layers` (5 in our template, about 1 mm at 0.2 mm). The cap is a single filament or mixed slot, repeated in every one of those layers. Painting gives no per-layer control.
  - **The painted cap tapers inward from the slice outline** (details under "Painted tops" below). Only the top layer of the cap is the full painted area. Each layer below it keeps the paint only inside a shrinking region, about 0.8 mm narrower per layer here; the band outside keeps the part's own filament (the wall recipe). Bambu source: `MultiMaterialSegmentation.cpp`, top projection loop, `offset -= extrusion_spacing + extrusion_width`. Seen in the slice of `project/test-prints/s3b-tops/`: every outline edge (a 45 degree face, a side face) has a band of the wall recipe on the 2nd to 5th layers; a split between paints is not an outline edge and has no band. Consequences: a painted top has the full 5-layer cap only more than about 3.2 mm (4 steps) from every outline edge, so a top narrower than about 6.4 mm never gets it; a photo window on a painted top needs an inset of at least (layers - 1) x 0.8 mm from the outline. The cap's floor layer is printed as its own perimeters and floating vertical shell, not as bridge. Whole-layer coverage figures overstate the problem; measure inside the window, per point, by sub-layer (tool, height) signature, since two recipes can share tools.

## Mixed filament limits and gradients (Studio 2.9.2)

Read from Bambu Studio's source at tag `v02.09.02.62` (facts only, no code copied; the source is AGPL). Paths are under `src/`.

- **Counts:** up to 32 physical plus 64 mixed filaments, 96 in total (`libslic3r/Model.hpp` 719-721). The GUI checks mixed <= 64 on every printer (`slic3r/GUI/Plater.cpp` 8607, 9740). Painted facets can carry states up to 96. Our exporter refuses more than 64 mixed (`MAX_STUDIO_MIXED`) or 96 in total (`MAX_STUDIO_TOTAL`); the texture palette slider goes to physical slots + 64, at most 96 minus the heads (`maxPaletteColors`). The paint encoder round-trips states 0..96 (`paint.test.ts`).
- **Dialog:** up to 3 components per mix, each at least 10%. The validator only needs each ratio > 0, so a 3mf may carry 5% steps.
- **Gradients (a mixed filament that changes ratio along Z):**
  - Z only, never along X or Y.
  - Exactly 2 components; the ratio runs over 10-90%.
  - A run restarts after a gap (layers where the mixed filament is not used).
  - Set per object or per part.
  - `_range` is "a,b" (start and end ratio); `_curve` is "x,y|x,y" control points, interpolated with PCHIP.
  - Ratio per layer: layer i of a run of N layers samples the range or the curve at t = (2i+1)/(2N), so the first layer is not exactly at the range start. The two sub-layers of a layer follow the usual rule, higher slot on top.
  - Top-layer quirk (`libslic3r/GCode/ToolOrdering.cpp` 3341-3353): on the last layer of a run, if the dominant component (ratio >= 50%, component 0 on a tie) has the lower slot, the layer is not split and prints entirely in the dominant filament; the split would put the minority colour on the visible top surface.
- **Test file:** a 64-tile plate with one mixed slot per tile (`app/tests/mixedTiles.ts`, `exportLimits.test.ts`) loads the exporter at the limit.

## 3mf structure that Bambu accepts

- **Filament presets.** `project_settings.config` carries, per slot, the preset name (`filament_settings_id`, `inherits_group`, `different_settings_to_system`) and every value of it (temperatures, plate temperatures, flow ratio, volumetric speed, retraction, cooling, density, cost, `filament_ids`, start and end G-code). The command line slices the values; a name with another preset's values is wrong, so the exporter writes both together. On a bundled template each slot takes its filament's preset (`threemf/filamentTypes.ts`): Snapmaker PLA (the template's own, Generic PLA with flow 0.931), else the printer's system preset of the brand and product line, else "Generic <type>"; mixed and empty slots take Bambu PLA Basic when the set has one, else their first component's. Values: `assets/filament_types.json`, read from the installed profiles by `tools/build_filament_types.py`. An uploaded project keeps its own presets. Checked with `bambu-studio-cli --slice 0` for P3C, X1 Carbon and A1; the desktop app's preset list is not checked.
- **Purge volumes (`flush_volumes_matrix`).** Studio slices with the file's matrix; a project without one gets it computed from the colours by the command line, but desktop Studio (by its source, not run) fills flat defaults of 280 mm3, so the key must be written. On the P3C (a head per filament) the slice does not depend on it: with the matrix as it is, rows swapped, all 0 or all 900 the weight, tower and time are the same. On the X1C (one nozzle) it decides the purge (tens to hundreds of grams on the painted cube). So on every other printer the exporter writes colour-based volumes (`threemf/flushVolumes.ts`): command-line values for the app's preset colour pairs, else linear interpolation in a 4-level RGB grid (`tools/measure_flush.py`). Against 5,952 fresh random colour pairs the ratio to the command line's value was: X1C median 1.03, 1st percentile 0.94, lowest 0.86; H2D 1.02, 0.92, 0.80. No margin is added. An uploaded project's matrix is still resized by slot position. No print has checked any of these volumes.
- Keep the template's `slice_info.config`, its Application version (`BambuStudio-02.09.02.62`) and its `filament_settings_N.config` files in every export. Without them Bambu shows the printer as a custom "project inside preset".
- **Per-object and per-part settings** go in `Metadata/model_settings.config` as `<metadata key="..." value="..."/>` on the `<object>` or `<part>`. Bambu loads object metadata into the object config (`bbs_3mf.cpp`) and part metadata into the volume config. Examples are `layer_height`, `wall_loops`, `top_shell_layers` and `sparse_infill_density`.
- **Height-range settings** (a different layer height per Z band of one object) go in `Metadata/layer_config_ranges.xml`:
  ```xml
  <objects>
    <object id="1">
      <range min_z="0.6" max_z="4.6">
        <option opt_key="layer_height">0.08</option>
      </range>
    </object>
  </objects>
  ```
  The object id is the 1-based object order.
- **Multiple plates:** plate i sits at column `i % cols`, row `i / cols`, with `cols = ceil(sqrt(n))` (rounded as in `PartPlate.hpp`). The stride is the bed size × 1.2.

## Several objects on one plate (Studio 02.09.02.62 command line)

Self-made boxes, one joined 3MF, `bambu-studio-cli --slice 0`. Design: `project/research/multi-object.md`.

- **Tool changes are shared per layer.** A layer costs about one change per distinct filament on the whole plate, not per object or per mix. Each object keeps its own mixes and paint.
- **Error 155** ("G-code conflicts"): colliding object ids, two objects overlapping, or an object on the prime tower ("conflicts found between WipeTower and ..."). Only real contact is refused: 0.3 mm between objects slices.
- **Error 204:** an object partly outside the bed.
- **Error 205:** unequal layer heights across objects with the prime tower on.
- **Silent drop:** an object wholly outside the bed gives "Success" and is not in the G-code. `tools/check_3mf.py` reports it.
- **Several plates:** each plate slices as if it were alone, with the project's shared mixed slots. `wipe_tower_x/y` need one entry per plate: with a single entry the tower of plate 2 lands elsewhere, without an error. The export writes one entry per plate, for a joined file and for a file with several plates opened alone. Layer heights may differ between plates.
- **Height ranges at the object's own layer height** (`layer_config_ranges.xml`, with other options such as infill) slice with the prime tower next to objects without ranges. A range with another height is error 205 (above), so a joined file sets every range to 0.2.
- **Object labels:** a plate with one object gets no "model label id" comments in its G-code; a per-object comparison must treat an unlabelled plate as that object.
- **An object with a single part prints by the object's `extruder`** in `model_settings.config`, not by the part's (02.09.02.62, sliced with the two set differently). Bambu Studio and our export write them equal. A file that sets them differently prints otherwise than our preview, which reads the part's.
- **Flush into infill** moves purge into the sparse infill of any object on the plate: switch it off to compare filament per object.
- **Place on the bed** can change a layer of one object by about 0.1 mm of filament; at the same place the amounts are identical.
- **Reruns differ:** slicing the same file again moved up to 8 mm of filament between tools of one object in one layer (totals the same within 0.1 %). Compare per-layer amounts against a rerun, not against zero.
- **Ids must be unique across every model file**, for objects and components; joining two files means renumbering both.

### Prime tower footprint

The footprint (brim included) starts at the fixed `wipe_tower_x/y` position and depends on the print height and on the tool changes per layer, not on the number or size of objects or on the mix ratios. Plain filaments make one change fewer than there are filaments in a layer; mixed filaments printed as sub-layers make as many changes as filaments. It grows with height but is not strictly monotone in the changes (a few mm at tall heights). Measured values, settings and method: `app/src/lib/towerSizes.json` (made with `tools/measure_tower.py`). Between measured heights use the next larger one; no fitted formula. `prime_tower_width` (60) is not the footprint. Other printers, tower settings or filament prime volumes are not measured.

## Quirks that broke our test prints

1. **Prime tower vs. layer heights.** With the prime tower on, _separate objects_ must all share one layer height ("The prime tower requires that all objects have the same layer heights"). One object may still change layer height with Z. For a layer-height test, use one multi-part object plus `layer_config_ranges.xml`, not one object per height.
2. **Gyroid is invalid at 100% infill** ("gyroid doesn't work at 100% density"). Use `zig-zag` for solid swatches.
3. **Infill is merged across touching parts.** In a multi-part object, Bambu merges the sparse infill of touching parts and prints it with _one_ filament, alternating between the parts' filaments layer by layer. This still happens at 100% density, because 100% zig-zag is still "sparse infill". Walls and top/bottom shells keep each part's own filament.
   - Symptom: a black/white base where both halves alternate black and white by layer, and black or white infill inside colored tiles.
   - Fix: make everything shell. Set `top_shell_layers` and `bottom_shell_layers` high (e.g. 20) _on the object and on each part_.
   - See-through parts of a user model: the app cannot make everything shell. It writes `sparse_infill_density` 100%, zig-zag and top/bottom shell layers 999 on the see-through part only (`SEE_THROUGH_PART_SETTINGS`, `threemf/export.ts`). Headless slice of a clear cube touching a black cube: the clear part is then 100% solid in its own tool and the black part keeps its walls; the black part's sparse infill is still shared with the clear tool on alternate layers (about half of it). Per-part `sparse_infill_filament` did not change that. Also: a hand-built 3MF without `<metadata name="Application">BambuStudio-...` is read as "other vendor" and Studio ignores its project settings; and an object near x 30..40, y 15 collides with the default prime tower.
4. **Project settings can be overridden by the user's process preset.** A setting written only into `project_settings.config` (e.g. shell layers) may not reach the slicer if the active process preset (e.g. "0.20mm CMYK") replaces it. Anything a test print depends on belongs in the object and part metadata, which travels with the model.
5. **Object ids must be unique across every model file in the 3mf.** Bambu resolves a component by its object id, so two files that both define `object id="1"` make it pull the wrong mesh. Symptom: an added wedge object showed a second copy of the nub plate plus invalid triangles. Give added parts new ids (e.g. 101+) and their own `3D/Objects/object_<root>.model`.
6. **Write indexed meshes, not triangle soup.** Writing each triangle with its own three vertices leaves every edge open, and Bambu flags the object as broken and "repairs" it. Our exporter welds vertices that print to the same coordinates.
7. **A `.gcode.3mf` (exported sliced plate) has no model and no object settings.** To check what was sliced, read the G-code header (`; key = value` lines give the effective settings) and the moves.

## Checked against Bambu Studio 2.9.2 source

Source: github.com/bambulab/BambuStudio at tag `v02.09.02.62`, files named below. PaintPort's claims were made against 2.7.1.

- **Ratios need not sum to 1.0 or have 4 decimals (PaintPort claim contradicted for 2.9.2).** `parse_mixed_ratios` (`FilamentMixer.cpp` 397-424) normalises when the sum differs from 1 by more than 1e-6, and `ToolOrdering::resolve_mixed_filaments` (`GCode/ToolOrdering.cpp` ~3040-3060) normalises again. What does matter (`validate_mixed_filament_params`, `FilamentMixer.cpp` 749-840): every ratio is a number above 0, and there are exactly as many ratios as components. A ratio that our `toFixed(4)` would write as `0.0000` is dropped by `parse_mixed_ratios`, the count no longer matches and the mix silently becomes equal parts. Our smallest ratio is 5%, so this cannot happen today.
- **Array sizes (confirmed, same function).** As soon as one slot is mixed, `filament_mixed_components` and `filament_mixed_sublayer_ratios` must have one entry per filament slot (physical and mixed), or the config is invalid. A component must be a physical slot number (at most the count of non-mixed slots), not the slot itself, not a mixed slot; at least 2 components and no upper limit in the validator (the dialog's 3 is a UI limit; PaintPort's "3 components allowed" is consistent with this). Duplicates are allowed.
- **`BambuStudio:MmPaintingVersion` does not break import in 2.9.2 (claim contradicted).** `bbs_3mf.cpp` 4633-4644: the check sits inside a `/* ... */` comment ("currently use version 0, no need to load&&save this string"), so the key is read by nothing. Our exporter never writes it. Older builds (2.7.1) may differ, which we cannot check.
- **Negative and modifier parts must be components whose `<part id>` equals the component's object id, with `subtype` `negative_part` or `modifier_part` (claim confirmed).** `_generate_volumes_new` (`bbs_3mf.cpp` 5670-5705) looks the volume metadata up by `volumes[index].subobject_id == sub_object->id`; a part with no matching id gets default data, which is a normal part, so it prints solid. The subtype strings are in `ModelVolume::type_from_string` (`Model.cpp` 3680-3696): `normal_part`, `negative_part`, `modifier_part`, `support_enforcer`, `support_blocker`; any other string is a normal part. Our exporter writes no negative or modifier parts itself: the painted-3MF path passes the source's `model_settings.config` through, and the textured path writes `<part id=k+1 subtype="normal_part">` with the component `objectid=k+1` (`textured/export3mf.ts`), which `tools/check_3mf.py` checks. The loader (`threemf/load.ts`) reads the part subtypes (`parsePartSubtypes`) and skips negative, modifier and support parts: they are hidden in the preview, not in the colour clusters or palette, and pass through the export (see-through marking skips them too).
- **The cap of 16 slots plus blends is not true for 2.9.2 (claim contradicted).** `Model.hpp` 718-721: `MAX_PHYSICAL_FILAMENT_COUNT = 32`, `MAX_MIXED_FILAMENT_COUNT = 64`, filament ids stored in an `int8_t` (`EnforcerBlockerType`, static_assert at 766-767). `paint_color` state numbers up to 96 are valid. The app's own limits are under "How mixed filaments actually print".
- **Bambu reads only `paint_color`.** `bbs_3mf.cpp` 336 (`MMU_SEGMENTATION_ATTR = "paint_color"`), 4471. PrusaSlicer's `slic3rpe:mmu_segmentation` is ignored, so the exporter rewrites it (`threemf/export.ts`).

### To check in Studio by hand

1. **Prusa-sourced export opens correctly.** Load a PrusaSlicer painted 3MF in the app, export, open the result in Bambu Studio 2.9.2. Expected: the painted regions show the remapped slot colours, the printer is the P3C preset (not "project inside preset"), no repair prompt. The app writes no `model_settings.config` for such a file, so Studio treats the object as one part with extruder 1 unless a remap or see-through setting forces the explicit file.
2. **Negative part in a Bambu source.** Add a negative part or modifier in Studio, save, load in the app, export, reopen. Expected: the app's preview shows only the solid part (negative and modifier parts are hidden), the palette lists only colours of printed parts, and after export the part is still a negative part or modifier in Studio (the exporter passes the config through). Report what you see.
3. **A mix with a ratio like 0.3333,0.3333,0.3333** (3 components): slice it and check in the G-code that the three sub-layers are about equal. Predicted from the source: it is normalised and prints as thirds.

## Checking a 3mf before sending it

Run `python3 tools/check_3mf.py FILE.3mf` on every 3mf before it goes to Maia, including hand-edited ones. It fails on duplicate object ids, components that point at nothing, open or flipped meshes, degenerate triangles, inward normals, model_settings parts that don't match the components, wrong `mesh_stat` face counts and objects overlapping on the bed. `app/src/lib/textured/export3mf.test.ts` guards the app's exporter the same way.

## Checking a sliced file

Unzip the `.gcode.3mf` and read `Metadata/plate_1.gcode` and `Metadata/slice_info.config`.

- `slice_info.config` gives weight, time, filaments used and `layer_filament_lists` (which filaments are active in which layer ranges). That is a quick check of bands and dividers.
- In the G-code, `; CHANGE_LAYER`, `; Z_HEIGHT:`, `; LAYER_HEIGHT:`, `; FEATURE:` and `T<n>` (0-based slot) lines let a short script sum extrusion per tool, per Z and per feature. Count only moves with X/Y; de-retraction moves have E but no XY.
- Look for:
  - sub-layer Z offsets and flow ratios;
  - one tool's "Sparse infill" spanning other parts' areas (the merged-infill quirk);
  - the effective `top_shell_layers`, `sparse_infill_density` and similar lines in the header.
- **A `; FEATURE: Sparse infill` label says nothing about density.** Studio labels the interior of a part as "Sparse infill" even when the part's own `sparse_infill_density` is 100%, and the G-code header shows only the global value (5% on the P3C template), not per-part overrides. Never infer density from the label or the header: measure it. Sum the filament volume of the feature in one region of one layer (E x pi x 0.875^2 for 1.75 mm filament) and compare it with region area x layer height (about 100% = solid), or check the line pitch (solid: pitch about equal to line width, 0.45 mm lines about 0.5-0.6 mm apart; 5% gyroid: wavy lines many mm apart). Plotting the layer is the quickest check.

`tools/gcode_check.py` does this.

## Calibration plate v3 (wide pins)

- **Pins are 3.0 mm wide**, full unit profile (flush wall, 45° roof, flat top), alternating W/K between every unit and at both ends. A 1.1 mm white pin is translucent sideways (white TD about 5 mm), so neighbouring colours leaked through it.
- **No bare W and K units.** Each row piece has the 9 recipe units between 10 pins: 124.5 mm of row, 125.7 mm with the base margins (limit 130 mm; 3.0 mm is the widest pin that keeps 9 units, 2.5 mm the least we accept). The 18 recipes are dealt 9 per piece in the old order; no recipe moved. The wedge piece C is unchanged.
- **The pins are the references** for every feature (skin, wall, roofF, roofT, top), read at the pin of the same height and orientation and interpolated in x; the fit's white anchor (an 8 mm W face) is pin 0's wall. The sample windows on a pin are inset 0.5 mm from each pin edge. The photo quality checks use every pin as a reference pin: the median per colour, a check fails only when most pins on a piece fail, and fewer than 2 usable pins of a colour means no reference.
- `PIN_LAYOUT=pairs` (a K and a W pin in every gap) still works but fits only 7 units a piece with 3.0 mm pins; it is a comparison variant only.
- Generator `project/calibration/generators/calplate_v3_make.py` (env `PINW`, default 3.0), app plan `app/src/lib/calibration/v3/plate.ts` (the app does not build this 3mf; its export is in git at 6855e68). Run `tools/check_3mf.py` on the 3mf: it must print OK, no warnings.

- **No unused filament entries.** An empty slot of the template (is_mixed 0) is listed by Bambu as an extra base filament. `calplate_v3_make.py` cuts every per-filament setting (`filament_*`, fan/temperature arrays, `flush_volumes_matrix`, `filament_self_index`, ...) to 5 + the mixed slots its parts use, and `planSlots` in `export3mf` gets only the extruders the model uses. The 5 physical slots stay in app exports because they are the AMS loading map (slot 1-5 = the user's C, M, Y, K, W spools) and mixed components refer to them by number. `tools/check_3mf.py` warns on any slot that no volume, painted face or used mixed slot references; it must print no warnings.

## 6-head P3C

Source of truth: Maia's sliced `.gcode.3mf` (Bambu Studio 02.09.02.62, self-made painted cube, 3 mixed slots), compared key by key with the 5-head template `app/src/assets/p3c_project_settings.json` (646 keys in both).

- **Same printer, not a new preset.** `printer_settings_id` is `Bambu Lab P3C 0.4 nozzle` and `printer_model_id` is `N11` in both. Her printer is the P3C with a 6th head fitted. The app does not ask how many heads are fitted: the P3C declares max(5, filaments in the set) slots, like any catalogue model, and an uploaded project max(its own filaments, filaments in the set); set filament k prints in slot k. Mixed slots start after the declared slots; an export with more than 64 mixed slots (Studio's `MAX_MIXED_FILAMENT_COUNT`) or more than 32 slots is refused. A file declaring 5 heads has printed on Maia's 6-head printer, so the declared count need not equal the fitted heads. Not verified: whether Studio lets the user pick, when sending a print, which head each filament comes from; until it is, the app only says which spool is filament 1, 2, 3 ... in the file.
- **Scalar and head keys that differ** (all of them): `extruder_nozzle_count` `['5']` -> `['6']`; `extruder_nozzle_stats` and `extruder_nozzle_stats_new` `Standard#5` -> `Standard#6`; `extruder_nozzle_slot` (`0..4` -> `0..5`), `extruder_nozzle_diameter` and `extruder_nozzle_volume_type` get a 6th entry. The `machine_max_*` arrays have 6 entries in both files (not head-related). `slice_info.config` (the template's) and `filament_settings_1/2.config` are identical. Her `slice_info.config` is the sliced one (it adds `<filament>`, `<mixed_filament id="7" components="2,3">`, six `<nozzle>` rows): not template material. `model_settings.config` has only plate metadata, with `filament_maps` / `filament_volume_maps` of 9 entries (one per filament): the exporter does not write plate metadata.
- **Slot numbering.** `filament_colour` has 9 entries: slots 1-5 are C, M, Y, K, W; **slot 6 is the 6th physical head** (`#1598FA`, `Generic PLA @BBL P3C`, `filament_is_mixed` 0, `filament_is_support` 0, `filament_colour_type` 2 where the others have 1, meaning not known); slots 7-9 are mixed (`filament_is_mixed` 1, components `2,3`, `1,3`, `1,2`, ratios like `0.6500,0.3500`). So mixed slots start at physical + 1 = 7, as the exporter already does. Per-filament arrays are 9 long (`different_settings_to_system` and `inherits_group` 11 = process + 9 + printer, `flush_volumes_matrix` 81).
- **Supports are not the app's business.** Her slot 6 is not flagged as support in the project (`filament_is_support` 0, `support_filament` 0 = default). Which filament prints supports is chosen in Bambu Studio; the export never writes `enable_support`, `support_filament` or `support_interface_filament` (they stay as the template has them; a test guards this).
- **Export.** `applyHeadCount` (`export.ts`) rewrites the head keys to the declared slot count N for P3C profiles. `tools/check_3mf.py` checks that the head arrays and counts agree for any N, that the project has at least N filaments and that mixed slots come after the heads.
- **Check.** The bundled painted cube exported with 6 heads passes `check_3mf.py` (OK), and `bambu-studio-cli --slice 0` slices it (return code 0; G-code header has `extruder_nozzle_count = 6`). The same holds for N = 8 (`extruder_nozzle_count = 8`). The two log lines `Voronoi ... missing vertex` and `Invalid T command (T65535)` also appear for the 5-head export of the same cube, so they are not caused by the 6th head. Maia confirmed that the 6-head test exports open in Bambu Studio as the P3C preset, without the custom "project inside preset" printer.

## Our own mistakes worth remembering

- **Test prints too big.** Keep tests minimal: only what the measurement needs, normal infill unless the optics need solid, and no redundant references.
- **Calibration strips photographed oblique and unevenly lit.** Photograph calibration strips frontal and evenly lit: a hot spot that clips the W references forces a fallback normalisation and fakes a depth trend.
- **Layer height alone doesn't change a flush wall's color.** Don't add "layer height only" control columns.
- **Every test needs a way to tell bands apart** in the photo, such as divider stripes. Insets or size steps confuse more than they help.
- **Hand-merged 3mf files broke:** a splice reused object ids. Never merge 3mf files without running `tools/check_3mf.py` on the result.
- **The DNG decoder skipped a required vignette opcode.** OpcodeLists looked like they only shape the look; phone DNGs carry the lens vignetting solely as a required one ([raw photos](raw-photos.md)). DNG measurements made before the fix are flagged in `data/measurements/README.md`.
- **Test-print design checklist.** Before sending a redesign, check each item:
  - every surface type the question needs is there (vertical wall, 45° roof for banding, flat top);
  - anything printed in the filament under test has a reason to be there (no backdrop, base or nub interior in it by accident);
  - there's a base to handle the pieces by;
  - each row is short enough (about 130 mm or less) to photograph close up (a plate of several separate pieces is fine if each piece is; `tools/check_3mf.py` prints a WARNING for any piece longer than 130 mm in x or y);
  - there's a white reference in every photo;
  - removing a feature doesn't drop a measurement we still need;
  - tall units cast shadows. A unit more than about twice as tall as its neighbours shades them under typical lighting, and a shadow on a reference pad spoils the whole row. Place it at a row end, away from the reference pads, with a gap of at least its own height, or avoid it. Ask for a "which units are in shadow" answer with every photo of such a print.
- **Thin black sub-layers are patchy (print V piece V1).** A K10 W90 skin of 1 or 3 loops over a K core shows horizontal grey and black stripes with colour poking through in different places; the 2-loop column and the solid K pins and base are even. Likely a limit on how thin a layer of black Bambu deposits consistently (a 10% share of a 0.2 mm layer is 0.02 mm). Do not read a thin mixed skin with a small black share as one uniform patch: take the window statistic over the whole window, expect the within-window spread to be 2 to 3 times that of a solid, and give every such design a window-quality rule (V1 numbers: `data/measurements/README.md`, "Print V piece V1 (2026-12-08)"). Not a physics change; observation only.
- **Solid pins can be shallower (proposal only, not applied).** The 100% filled pins of print V (8 mm deep) are much deeper than needed: the white is only slightly translucent. The three W skins of 1, 2 and 3 loops (0.42, 0.84, 1.26 mm) over the K core of print V show a black share of 0.42, 0.22, 0.12 of the W-to-K range (primary frame, mean of the channels), an exponential decay of about 1.45 per mm. Extrapolated, a W pin of 3 mm leaves about 1.3% of the range and 4 mm about 0.3%. Proposal: W pins 4 mm deep (K pins 2 mm, opaque), kept to the unit's full face outline; check on a print before adopting, since the extrapolation is from a thin skin over black, not a pin over air.
- **Check the slice before printing.** Two of three first-draft test files had slicing problems that only showed in the G-code.
- **False "sparse core" alarm.** `; FEATURE: Sparse infill` plus the 5% header read as 5% gyroid cores in solid pins. See "Checking a sliced file": measure density, never read it from labels.
- **The phone pipeline matters.** Turn Live Photo and filters off. Shadows crushed by processing cost 8–11 L* on dark nubs.

- **Layer range in a multi-part object works headless (T2).** `Metadata/layer_config_ranges.xml` with `<object id="1">` (the 1-based order of the one object) and a `layer_height` 0.12 range z 7 to 8 slices as 0.12 mm layers after the 0.2 mm layers. A 2% sub-layer in such a layer is 0.0024 mm of extrusion height. See `project/test-prints/T2/legend.md`.

## Unverified assumptions

- **Infill of mixed slots (WS4, `lightmodel/v2/backing.ts`).** The v2 model assumes Bambu prints the infill and the far wall of a mixed-colour slot with the same sub-layer pattern as the walls, i.e. the surface's own recipe. Not yet checked on a print. The infill backing form stays experimental until the geometry-probe print (WS14) verifies it.

## Slicing findings: tops over a differently coloured interior

Headless slices of a 20 mm cube and of the T1 units (`project/test-prints/T1/`), default "0.20mm CMYK" process.

- **A painted top with its own mixed slot slices.** Its cap and the sparse infill below are split into sub-layers like any mixed region.
- **`top_shell_layers` 8 changes nothing else** in that slice (only the cap gets thicker).
- **Object extruder 5 (white) with `mmu_segmented_region_max_width` 1.3:** white entered the painted yellow side walls (inner walls on 93 layers, outer walls on 96). The cause was not isolated (the width, the white object extruder, or both); keep the width at 0 and do not use white as the object extruder under painted walls until it is.
- **`bambu-studio-cli` fails if it is run from `/home/user/p3c-recolor`** ("Can't chdir"; the wrapper binds `/tmp` and `/root` only). Run it from a scratch directory with absolute paths.
- **A painted top face is a funnel, not a 5-layer cap.** A small box with only its top face painted has a painted area that shrinks layer by layer, with the body's walls around it. For a cap of a defined 5-layer thickness over a different interior, make the cap its own 1 mm part (a 100 % solid part on top of the box): it slices as bridge, three internal solid layers and the top surface, 5 layers over the full face, over the box's own sparse infill. The body's `top_shell_layers` (0 or 5) makes no difference there: Bambu adds no shell between the two parts.
- **Plain caps (T1):** a single-filament box with `top_shell_layers` 5 prints an internal bridge over the 5 % gyroid, three internal solid layers and the top surface (5 layers); a mixed slot prints each layer once per component (sub-layers share the Z), infill included.
- **Top layer of a static mixed slot is split, whatever the dominant component.** The gradient top-layer rule above (`ToolOrdering.cpp`, dominant lower slot prints the last layer of a run unsplit) does not apply to a plain mixed slot. Checked on mixed caps of several ratios: every top surface and outer wall is printed twice in the last layer, lower slot first, higher slot on top, and the same holds in the shell and internal solid layers below. So the sub-layer heights are ratio x 0.2 mm with the higher slot on top, the pattern the model assumes for every layer; a dominant lower slot does not become the visible top.
- **Time:** the tool changes of the layers where many filaments and a mix are all present dominate print time, not the height.

## Tiles let flush into a plate

Headless slice of the flat top print (`project/test-prints/s3b-flat-tops/SLICE-CHECK-2026-12-23.md`): 21 tiles and 3 strips let into one black mesh with pockets and through-holes, everything touching, each part with 100 % zig-zag infill and 20 top and bottom shell layers. Every part keeps its own filaments in every layer; all infill is labelled internal solid and none is merged. With flat tiles the number of filaments per layer sets the time, not the number of tiles.

## Test prints never flush into infill, objects or support

The P3C template has `flush_into_infill = 1` and `flush_into_support = 1`, and a global `sparse_infill_density` of 5%. In a calibration or test print that dumps purge of other colours into the hollow 5% infill of the cores, pins and blocks (cyan and magenta showed in the nubs), while the optics assume solid material behind every skin and face. Rule for every test or calibration 3MF (generators in `project/calibration/generators/`, the app's strip and calibration exports): `flush_into_infill = flush_into_objects = flush_into_support = 0` in project_settings.config, and a per-part `sparse_infill_density` of 100% (with `sparse_infill_pattern` zig-zag) on every solid part (cores, pins, blocks, bases, wedge tiles); the part-level key is `<metadata key="sparse_infill_density" value="100%"/>` in model_settings.config. Only the 3-loop wall-over-cavity towers keep 0%. `tools/check_3mf.py` errors on flush_into_infill or flush_into_objects = 1 in a calibration or test print and warns on a solid-named part below 100% effective infill. The user's own model exports keep their own settings.

## Per-model templates

The exporter builds on `app/src/assets/templates/<modelId>/template.json` (see `docs/printer-templates.md`). Headless Studio on the H2D export: mixed-colour slice exit 0 with `group_nozzle_info` errors; single-colour with arachne walls crashed (exit 134) while `classic` sliced. Open until checked in the GUI.

## PrusaSlicer painted 3MF

PrusaSlicer stores the painting as `slic3rpe:mmu_segmentation` on each `<triangle>` (Bambu: `paint_color`). Same nibble stream (reversed string, same split nodes), different leaf states from 17 up. Source: github.com/prusa3d/PrusaSlicer `src/libslic3r/TriangleSelector.cpp` at tag `version_2.9.7` (`decode_leaf_state`, `serialize`), and `FacetsAnnotation::get_triangle_as_string` in `Model.cpp` (same tag). Versions 2.9.1 to 2.9.5 have a smaller form without the escape (states up to 16); 2.9.7 has it.

- States 0 to 2: one nibble (`state << 2`). States 3 to 16: nibble `0xC` then one nibble `state - 3` (0 to 13).
- States 17 to 255 + 17: nibble `0xC`, nibble `0xE` (14, the escape), then two nibbles `lo`, `hi` with `state = (lo | hi << 4) + 17`.
- Bambu instead writes `0xC` then one `0xF` per 15 and a final nibble 0 to 14 (`state = 3 + 15k + n`). So Bambu state 17 is `EC` and Prusa state 17 is `00EC`; the dialect is chosen by the attribute name, never guessed from the string.
- The app decodes both (`threemf/paint.ts`, `PaintDialect`), loads Prusa files into the same representation as Bambu ones and writes `paint_color` on export. The filament colours come from `Metadata/Slic3r_PE.config` (`; filament_colour = ...`).
- Not handled for Prusa files (open): per-object and per-volume extruders in `Metadata/Slic3r_PE_model.config` (all unpainted triangles become extruder 1), volumes with `firstid`/`lastid` ranges, modifiers and negative volumes, supports/seam paint, and Prusa's own per-object settings.

## Lens distortion in DNG photos

A DNG can carry a WarpRectilinear opcode (OpcodeList3, id 1), common in Android DNGs. The decoder does not resample; it returns the coefficients as `lens` (`app/src/lib/calibration/raw/lens.ts`, in the decode's pixel grid, after crop and downscale) and the camera model applies the DNG formula as a point mapping after the pinhole projection (`project`, `fitCamera(..., { lens })`), so clicks on the uncorrected pixels register correctly. iPhone ProRAW main-camera DNGs carry no distortion opcode (only the vignette gain), so they are unaffected. Not yet wired from the photo loader to `fitCamera` callers.

## User calibration card

`app/src/lib/calibration/card.ts` (plan, mesh, 3MF), `cardMeasure.ts` (photo), `CardMarker.tsx` (UI). The fit (`fitAndBake`) gets the 90 degree wall colour per recipe, K and W from their strips.

- **Layout:** ONE upright flat wall facing the camera: 2 rows x 8 cells (10 x 10 mm faces), 119 x 20 mm, depth 6 mm, on a plain black foot (123 x 14 mm, 1.5 mm; margin 2 mm per side, 4 mm in front and behind) for stability. Vertical strips alternate K (3 mm) | cell | W (6 mm) | cell | K ..., so every cell has a black strip on one side and a white one on the other at its own height. Measured patch 3 x 3 mm, 3.5 mm from the cell edge; black strip window 1.2 mm wide, white strip window 2 mm. No cones, roofs or bands.
- **Not solid:** each cell and strip is its own part with the process defaults (3 walls, 5 % gyroid, top 5 / bottom 3), so a face sees the same kind of interior as a model. Time and grams of the headless slice: [print queue](../project/print-queue.md). `project/test-prints/card/card_slice_check.py` reads the G-code: in all cells the outer-wall loops of the front face are printed only by the cell's own filaments (sub-layers of its components), K strips by T4 only, W strips by T5 only. The shared sparse infill behind the walls is merged across touching parts as usual; it is behind the 3 loops.
- **Cells (CMYKW):** the 3 solos C100, M100, Y100 plus 13 mixes: C35M35Y30, K15W85, M35Y50K15, C85K15, M15Y15W70, C15M70Y15, Y85K15, C50M35Y15, C15M20Y65, then M85K15, K45W55, C25M35W40, C60M25Y15. Every component >= 15 % (the minimum sub-layer rule, `MIN_SUBLAYER_MM` 0.024 mm = 12 % at 0.2 mm layers). Design: gamut-weighted A-optimal: from candidate mixes on a 5 % grid with every component >= 15 %, the set that minimises the A-optimal variance of the optics parameters, weighted by gamut and with per-class measurement noise. It is ONE constant (`CARD_MIXES`). Arrangement: row 1 has no cyan (M, Y, K, W only: exactly the 8 cells without cyan), row 2 all the cyan cells, because a layer passes through one row only (fewer tool changes). Other filament sets use `cardGenericCells` (a rule, not a precomputed design): references K and W, every coloured solo, K15W85, each colour with K 15 %, with W, pairs, cut at 16 cells; `arrangeRows` splits them by one slot. `genericInterior` and `newFilamentsInterior` now use black at 15/20/30/50 % (was 5/10 %).
- **Light trap:** skipped on the card (a hole in a box part needs a non-convex mesh; not worth it). The nub plate's trap stays on the legacy plate.
- **Measurement:** the user clicks the 4 outer corners (one photo); a homography maps card mm to pixels; each cell is two-point normalised (`normalizeLin` 'kw') with the K and W strips beside it over the same rows; W is the value at the cell's centre between the row's usable white strips around it (`whiteAt`: linear interpolation, the line of the two end strips beyond them; the strip beside the cell when fewer than two are usable), scaled by `W_BLEED`; the cell's own strip pair still decides the fallback. A cell whose strips are glared, clipped, uneven or not brighter than black falls back to the card-wide strips (median of the usable full-height strips) with a warning; no usable strips: paper (marked in frame) or the fit is blocked.

## Project swatch card

`app/src/lib/calibration/swatch.ts` plans it, `card.ts` (`planCardGrid`, `arrangeGrid`, `buildCardsPrint`) builds it, and the dialog photographs it with the same `CardMarker` and `measureCard` as the user card (four outer corners, per-cell K and W strips, card-wide and paper fallbacks, no change to the normalisation). `swatchMeasurements` then pairs cells with palette recipes and "Apply measured colors" calls `Corr.setFromMeasurement`. The nub plate code stays for old data and tests.

- **Cells:** one per distinct palette recipe, every recipe (solos of black and white too), colours with the same recipe share a cell.
- **Grid per card:** 1 row up to 3 cells, 2 rows up to 12, 3 rows up to 18; at most 6 columns (90 mm wide with the slim cells; the 8 columns of the user card are not used here). A 4th row is not used: a 40 mm wall on a 10 mm deep, 30 mm foot is 4:1 and adds layers for every card, while 3 rows (30 mm, 90 mm wide) still fill a 4:3 photo. Short last rows get blank cells printed in the base filament (not measured).
- **More than 18 mixes:** up to 3 cards on one plate (54 mixes; the rest are listed as left off), cells shared out evenly, one photo per card. 3 cards of 30 mm feet with 8 mm gaps are 106 mm deep, inside the 130 mm rule for `check_3mf.py`, which measures the whole object (a 4th card would make 144 mm).
- **Sharing filaments:** `arrangeGrid` splits the cells by one slot at a time (recursive bisection, top half without the slot) so a layer passes through rows with few tool changes; the same cut orders the cells over the cards.
- **Print time** is hours per card (default 0.20mm CMYK).

## Several photos of one card

Both the calibration card and the swatch cards take any number of photos of the same card, three recommended, with a soft memory warning beyond `PHOTO_WARN_AFTER` (`lib/calibration/photoBudget.ts`; `CardPhotos.tsx`, `lib/calibration/combine.ts`). Reason: the same unit's K/W-normalised colour varies between photos as much as the model error (`project/test-prints/lighting/lighting_T1.md`). Each photo is marked (four corners) and measured by `measureCard` on its own; the cells are combined per channel in natural-log linear light after normalisation, as Huber's M-estimator with the weights 1 / (se^2 + sigma_b^2) (sigma_b: the between-photo scatter, estimated from the cells with 3 or more photos, a prior of 0.13 from `lighting_T1` with 2; `scripts/sigma_b_prior.ts`). A nub with a warning is never used. Back light (a translucent cell lit from behind reads lighter by a term of its own colour) and glare (a colourless offset) are tested per cell and photo against the other photos (`guards.ts` `readingZ`, Bonferroni at 5 %); a reading that fails is set aside for that cell of that photo only, and the dialog says so in plain words. Guard G6 flags cells whose photos still disagree beyond se^2 + sigma_b^2. The results tables show the largest dE00 between two photos per cell, for information only (no threshold). The fit and the swatch corrections get the combined values. The instructions recommend 3 photos from slightly different positions.

## User calibration plate (legacy, not offered)

`USER_PLATE` in `app/src/lib/calibration/print.ts`. Same nubs and observations as the first-time plate (22 interior recipes plus a K and a W reference nub per piece); only the layout changed.

- **Layout:** pieces of at most 130 mm, ONE flat row each, on its own plain black rounded base; no plinths, no backdrop. A CMYKW set gives 4 pieces; sets with more recipes up to 6 pieces. Nubs are the same round 12 mm cylinders with per-nub K (3 mm) and W (7 mm) bands, 18 mm wall and a 45 degree cone: 25.5 mm tall with the base.
- **Measurement:** exactly the banded plate's path (`measureBanded`: each nub normalised by its own K and W band, row references as fallback). The fit reads only vertical wall faces at 90 degrees. The optional roof photo (debug only) reads the cone slopes. No flat top is measured; the top surface pattern is set to concentric with ironing off anyway.
- **Keep the bands.** Normalising a row by its two end nubs only is not enough: lighting gradients reach 26% along a row.
- **Light trap (not read by any fit):** every K reference nub has a 2.5 mm hole in the cone tip, 6.75 mm deep with a conical floor, on the axis. A side pyramid pit does not work (near-horizontal 3.5 mm overhang). Headless slice confirms the hole.
- **Print time** is dominated by tool changes (about 24 tools per layer: 5 filaments plus the mixed slots).

- **Sliced composition of the Dec 13 card equals the intended one.** Headless `bambu-studio-cli` 02.09.02.62 on the card as printed: in all 16 cells every layer is split into one sub-layer per component with height ratio x 0.2 mm exactly as designed (15 % black = 0.03 mm, no minimum applied, none merged), both faces alike; strips are slot 4 or 5 alone. Table: `project/test-prints/card-2026-12-13/sliced.md`, `recipeSliced` in `data/benchmark/production/pieces.json`, reader `python3 tools/gcode_check.py FILE --cells layout.json`. Quirks for anyone reading G-code: (1) sub-layers of one layer carry raised Z values, so select layers by their `; Z_HEIGHT:` (the layer top), not by the Z of a move, or the last component falls out of a window; (2) the extruded E per tool is NOT proportional to the sub-layer height (the line area is nonlinear in height and each filament has its own flow ratio: 0.931 for slots 1, 3, 5, 0.98 for slots 2, 4 in this set): a 15 % black sub-layer shows 15.7 % of E; measure heights, not E; (3) `; LAYER_HEIGHT:` and Z have only 0.01 mm resolution (5 % of a 0.2 mm layer); (4) the `bambu-studio-cli` wrapper binds only /tmp and /root: copy the 3MF there, a path under /home is "No such file". Whether the printer deposits the 0.03 mm sub-layers (patchy black, above) is not answered by the slice.

## Painted tops: how deep the colour goes, and where it is inset

Derived from the slicer's mechanics and confirmed by headless slicing (bambu-studio-cli 02.09.02.62, `0.20mm CMYK`, `top_color_penetration_layers` N = 5, outer wall width w_o = 0.42, layer height h = 0.2).

- **Quirk:** a painted top face colours the layers below it only inside a shrinking region. Layer j below the top layer (j = 1 .. N-1) is painted inside the intersection of the slices of the layers from the top down to layer j, shrunk by j * delta, then opened (erode and dilate) by r_o = w_o / 4. Here delta = w_o + s with s = w_o - h (1 - pi/4) (`Flow::rounded_rectangle_extrusion_spacing`), so delta is about 0.797 mm and r_o about 0.105 mm. Near an outline the cap is therefore a staircase of about 0.8 mm per layer, and the full N layers need a point at least (N-1) delta + r_o (about 3.29 mm) from every outline edge.
- **Strips (headless, top painted):** 6.0, 6.4, 6.6 and 7.0 mm wide strips inset about 0.8 mm per side per layer; the 4th layer below the top first appears between 6.4 and 6.6 mm (6.4 mm: 3 painted layers below the top, 6.6 mm: 4). Predicted full-cap width 2 ((N-1) delta + r_o) = 6.59 mm.
- **What is no edge:** only real outline edges of the union of everything printed in a layer count. A step up into a taller part (the neighbour is solid in the layer below) and a paint split between parts are no edges, so a ledge next to a taller part has no inset band on that side.
- **In the app:** `lib/threemf/capDepth.ts` computes this per point (information only: `TopFaceReport.capCounts`; it does not yet choose which tops get the recipe). The thin-roof rule (`lib/topFaceRule.ts`) needs N layer midplanes between a roof's underside and its top face. Both read N, h and w_o from the project settings.

## Filament types in an exported project

The template is PLA. A slot written as another type needs the whole preset (type, nozzle and plate temperatures, cooling, flow, `filament_settings_id`, `filament_ids`, empty `inherits_group` and `different_settings_to_system` entries): Studio slices a spool left at PLA values without any warning. Changing `filament_type` alone changes no temperature. See `app/src/lib/threemf/filamentTypes.ts`.
