# Spike: can Bambu Studio's CLI write project templates for other printers?

Date 2026-12-04. Studio 02.09.02.62 (Flathub, headless, `docs/bambu-studio-headless.md`), profiles from the BambuStudio source at tag `v02.09.02.62` (sparse clone of `resources/profiles`, github.com reachable via the proxy; bambulab.com stays blocked). Script: `tools/studio_cli_template.py`. Ground truth is the P3C template only; nothing below says another model's output is correct, only that it came out of the same flow.

## Flow

1. `python3 tools/studio_cli_template.py --bs <BambuStudio> --model "Bambu Lab P3C" --process "0.20mm High Quality @BBL P3C" --out DIR` flattens the `inherits` chain of the 0.4 machine, process and default filament preset into `DIR/{machine,process,filament}.json`. Machine gcode lives in `include`d "template ... gcode" presets: the script merges those too (without them start/end/layer gcode and the machine speeds are the generic ones).
2. `bambu-studio-cli --load-settings "M;P" --load-filaments "F[;F...]" [--arrange 1] --outputdir DIR --export-3mf out.3mf CARRIER.3mf` (use absolute paths under /tmp).
3. `bambu-studio-cli --slice 0 --outputdir DIR/sl out.3mf`.

## Results

- The CLI needs a carrier 3MF written by Studio. A bare model 3MF (no `Metadata/project_settings.config`, the repo's `unpainted_cube.3mf`) crashes with exit 139 right after reading it, with or without `--load-settings`. The carrier used was `project/test-prints/P3C quick black with C and M.3mf`.
- First run (no `include` merge, process `0.20mm Standard`) produced a 3MF with generic gcode and speeds: 89 keys differed from the template; with the merge and the template's `High Quality` process, 34.
- Export runs (exit 0) for P3C, A1 mini and H2D. Written: `Metadata/project_settings.config`, `slice_info.config` (client version 02.09.02.62, identical text to the template's), `filament_settings_1/2.config`, `model_settings.config`, `filament_sequence.json`, `cut_information.xml`, model `Application` metadata `BambuStudio-02.09.02.62`. Plate PNGs are carried over from the carrier (stale).
- `printer_settings_id`, `print_settings_id`, `printer_model`, `printable_area`, `printable_height`, `nozzle_diameter`, `print_compatible_printers` follow the loaded machine and process (P3C 256x256x260, A1 mini 180x180x180, H2D 350x320x325 with 2 extruders). Per-extruder arrays take the machine's length.
- `filament_settings_N.config` are NOT regenerated: they are the carrier's (they say `@BBL H2D - Copy(...)`).
- `inherits_group` is partly empty (process and slots 1-2 are `''`, the template has the system names) and `different_settings_to_system` is filled by the CLI with its own values. Setting `inherits` of the JSONs to their own names changed nothing. Studio writes these from resolved system presets, which the Flathub build does not have (`can not find system preset file .../machine_full/...`). Whether the GUI then shows 'custom project inside preset' cannot be tested here.
- Mixed colour: `enable_mixed_color_sublayer` follows the process JSON (set 0 gives 0; wall_loops 4 gives 4). The mixed-slot definitions (`filament_mixed_components`, `filament_mixed_sublayer_ratios`, colours) are carried from the carrier, not written by the CLI: the app has to write them (it already does).
- Filament slots: one `--load-filaments` file fills only slot 1; slots 2-29 keep the carrier's (P3C) entries. Passing 5 files fills slots 1-5. Slots 6+ stay P3C entries (`Bambu PLA Basic @BBL P3C`) on other models.
- Slice (`--slice 0`): P3C exit 0 (34 layers, `printer_model = Bambu Lab P3C`), H2D exit 0 (`printer_model = Bambu Lab H2D`, 350 mm bed, more flush used). A1 mini exit 206 "Nothing to be sliced ... no object is fully inside the print volume" because the carrier object sits for a 256 mm bed; export with `--arrange 1` then slices with exit 0. Studio also logs `old printable size ... larger than new printable size ... object size should be limited` for the A1 mini. `Invalid T command` errors are harmless (as in the headless doc).
- `tools/check_3mf.py` on the outputs: only warnings that mixed slots 27-29 are unused (they are the carrier's).

## P3C: flow output versus the template (project_settings, 646 template keys)

`python3 tools/studio_cli_template.py diff app/src/assets/p3c_project_settings.json out.3mf` gives
`equal 612, user_process 8, bookkeeping 2, per_slot 23, other 1, missing 0, extra 2`.

- equal 612: all machine keys (gcode, speeds, accelerations, printable area) and all process keys except the user edits.
- user_process 8: the template's own edits of '0.20mm CMYK' (flush_into_infill, skeleton/skin/sparse infill density, support_threshold_angle, wall_generator, wall_loops) and `print_settings_id`. Expected: the flow loaded the unedited `0.20mm High Quality @BBL P3C`.
- bookkeeping 2: `inherits_group`, `different_settings_to_system` (see above).
- per_slot 23: per-filament arrays that differ in slots 1-5 only (the user's Snapmaker/Generic choices vs the loaded Bambu PLA Basic), plus colours and mixed definitions from the carrier.
- other 1: `enable_prime_tower` (template 1, output 0; the CLI log says it disables the tower when only one filament is mapped).
- extra 2: `compatible_printers_condition`, `filament_map_2`.

## Recommendation

The CLI path works for machine and process settings (equal to the P3C template for every non-user key) and for filament presets per slot, but only with a Studio-written carrier 3MF, and it cannot produce correct `inherits_group` / `different_settings_to_system` / `filament_settings_N.config` without system presets. Use it as a generator of machine and process key sets, merged by the app into the P3C-shaped template (keep the P3C's bookkeeping logic), or have Maia export one empty project per model from the GUI. Whether Studio accepts such files without the 'custom project inside preset' notice needs her GUI. Not tested: other models' GUI behaviour, 6+ filament slots on single-extruder machines, filament-specific per-extruder variants.
