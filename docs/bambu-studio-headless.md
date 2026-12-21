# Bambu Studio headless in the cloud container

Tested 2026-12-04, Ubuntu 24.04 x86_64 container, root, no GPU. Flathub build is
**2.9.2 Public Release**, CLI reports `BambuStudio-02.09.02.62`: the same as Maia's version.

## Install (about 2.5 min, 3.4 GB under /var/lib/flatpak, runs as root)

    tools/install_bambu_studio.sh

It installs `flatpak` from apt, adds Flathub (`dl.flathub.org` is reachable; github.com/bambulab and
bambulab.com are blocked by the proxy), installs `com.bambulab.BambuStudio`, and writes the wrapper
`/usr/local/bin/bambu-studio-cli`. Idempotent. `flatpak run` itself does NOT work here
(`error: Could not connect: No such file or directory`, also under dbus-run-session), so the wrapper
runs `/app/bin/bambu-studio` with `bwrap` against the app tree and the GNOME runtime, under `xvfb-run`.

## Slice

    python3 tools/check_3mf.py FILE.3mf            # first, always
    bambu-studio-cli --slice 0 --outputdir OUT FILE.3mf   # 0 = all plates; exit 0 on success
    # OUT/plate_1.gcode, OUT/result.json  (add --debug 3 for the log on stdout)

Slicing the 20 mm painted cube export (100 layers) takes under 1 s. Paths must live under /tmp or /root
(bound into the sandbox). `--allow-newer-file` was not needed.

## Reading results

- `result.json`: `return_code`, `error_string`, print time (`Slicer_Info_Report ... pring_time_s` in the log),
  `sliced_plates[].filaments[]` with `main_used_g` and `total_used_g` (incl. prime tower/flush) per slot,
  `feature_type_times`.
- G-code header comments: `; total layer number`, `; enable_mixed_color_sublayer`, `; filament_colour`,
  `; printer_model`. Count `^T[0-9]+` lines per layer for filament changes; with the sub-layer option on, a
  mixed colour appears as several T changes inside one layer (higher slot on top). The cube test showed
  T0/T1/T2 changes.
- `Metadata/slice_info.config` in the INPUT 3MF is just client version 02.09.02.62; the CLI does not write a
  sliced 3MF unless asked (`--export-3mf`, untested).

## Findings and limits

- No 'custom project inside preset' text appears: that warning is GUI-only. The log shows the template's
  `filament_settings_*.config` loaded as project embedded presets, "printer_model_string: Bambu Lab P3C,
  is_bbl_vendor_preset 1", printer `Bambu Lab P3C 0.4 nozzle` from the 3MF.
- The headless run has no user datadir presets and does not download them. (Correction Dec 21: the Flathub app files DO carry
  the system profiles, read-only, under
  `/var/lib/flatpak/app/com.bambulab.BambuStudio/x86_64/stable/active/files/share/BambuStudio/profiles/BBL`, bundle 02.09.00.89;
  `tools/studio_preset_snapshot.py` flattens one of them, as done for "Bambu PETG Translucent @BBL P3C" in
  `project/test-prints/s3c-job1/`. The bwrap sandbox of `bambu-studio-cli` binds only `/tmp` and `/root`, so slice a COPY of a
  3MF under `/tmp`.) Earlier note: the build ships no `profiles/BBL` in the datadir (the GUI downloads them from
  bambulab.com, blocked): log warns `can not find system preset file: .../machine_full/Bambu Lab P3C 0.4 nozzle.json`.
  Slicing uses the settings embedded in the 3MF, which is what we want, but `--load-settings` with a system
  profile name will not resolve. The preset-warning check itself still needs Maia's GUI.
- `[error] Invalid T command (T65535)` comes from the P3C end gcode (`T65535` = unload); harmless, exit 0.
- The template lists 6 filament slots (`filament_map = 1,1,1,1,1,1`); the 5-head limit is not enforced here.
- No GPU: PNG/plate rendering (`--camera-view`, thumbnails) is untested and probably fails; the GUI is not used.
- Runtime state: `--datadir` defaults to `/tmp/bambu-datadir` (`BAMBU_DATADIR` to change).
- Installs are lost with the container; see the setup-script proposal in the report of this step.
