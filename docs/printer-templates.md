# Per-model project templates (stage 4 of the printer catalogue)

The exporter builds `Metadata/project_settings.config` on the template of the active printer's catalogue model, so bed, exclude areas, printer ids, nozzle data, gcode and machine speeds follow the model. Spike and its findings: `docs/printer-templates-spike.md`.

## What is stored

`app/src/assets/templates/<modelId>/template.json` for each of the 16 models: `{meta, keys}`. `keys` holds only the machine and process keys that differ from the P3C template (`app/src/assets/p3c_project_settings.json`), taken from a project the Studio CLI wrote for that model (`tools/studio_cli_template.py` flow, `--load-settings`, `--arrange 1`, `--export-3mf` on a Studio-written carrier). `meta` records model, printer preset, process preset, Studio tag and commit. `app/src/lib/printers/templates.ts` loads them (Vite glob); `modelTemplate(modelId)` in `printers.ts` lays `keys` over the P3C template; `templateOf(profile)` is: the profile's uploaded template, else its catalogue model's, else the P3C's (unknown or missing `modelId`). The P3C override is empty, so the P3C export is the old one byte for byte (checked on every part of the painted and unpainted cube exports against main).

Kept from the P3C template for every model (never taken from the CLI): the 29 filament slots and all per-filament blocks, the user edits of "0.20mm CMYK" (`flush_into_infill`, infill densities, `support_threshold_angle`, `wall_generator`, `wall_loops`, `print_settings_id`), the prime tower switch (the CLI turns it off for one mapped filament), the user's tower position, and the layer and shell structure the colour model is calibrated on (`layer_height`, `initial_layer_print_height`, `top/bottom_shell_layers` and `_thickness`, `sparse_infill_pattern`). `inherits_group` and `filament_settings_id` are the P3C's with the process name and the 'Bambu PLA Basic' and 'Generic PLA' names moved to the model's own presets. `different_settings_to_system` stays the P3C's. `filament_settings_N.config`, `slice_info.config` and the Application version are the P3C's, as before.

Process preset per model: `0.20mm High Quality @BBL <family>` when it exists (the P3C template's base), else the machine's default (`0.20mm Standard @BBL ...`). The exporter writes one flush matrix block per extruder (dual-nozzle models have two).

## Regenerate

```
git -C <BambuStudio> checkout v02.09.02.62      # sparse checkout of resources/profiles/BBL is enough
python3 tools/build_printer_templates.py --bs <BambuStudio> [--only bambu-h2d] [--keep WORKDIR]
python3 -m unittest tools/tests/test_build_printer_templates.py
```

Needs `bambu-studio-cli` (`tools/install_bambu_studio.sh`). The script stops on a key it cannot classify as machine/process, per-slot or kept. Bump the tag with the catalogue.

## Not verified

- Whether Bambu Studio's GUI accepts these projects without the "custom project inside preset" notice (`inherits_group` and `different_settings_to_system` cannot be produced without system presets; headless Studio has none). Not marked verified or unverified in code or UI.
- Per-filament variant blocks keep the P3C's shape (2 variants per filament); dual-nozzle models list more variants. Headless Studio 02.09.02.62 slices the H2D export of a mixed-colour model (exit 0) but logs `could not found group_nozzle_info` many times (the CLI's own H2D project does the same with several filaments), and a single-colour H2D export with `wall_generator = arachne` crashed (exit 134, double free); the same file with `classic` slices. Not seen on P3C, A1 mini, X1 Carbon, H3C.
