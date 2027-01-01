# Bambu Studio headless in the cloud container

Ubuntu 24.04 x86_64 container, root, no GPU. The Flathub build is Studio 2.9.2 (CLI reports
`BambuStudio-02.09.02.62`), the owner's version.

## Install (a few minutes, several GB under /var/lib/flatpak, runs as root)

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

Paths must be under /tmp or /root (bound into the sandbox): slice a COPY of a 3MF under `/tmp`.

## Reading results

- `result.json`: `return_code`, `error_string`, print time (`Slicer_Info_Report ... pring_time_s` in the log),
  `sliced_plates[].filaments[]` with `main_used_g` and `total_used_g` (incl. prime tower/flush) per slot,
  `feature_type_times`.
- G-code header comments: `; total layer number`, `; enable_mixed_color_sublayer`, `; filament_colour`,
  `; printer_model`. Count `^T[0-9]+` lines per layer for filament changes; with the sub-layer option on, a
  mixed colour appears as several T changes inside one layer (higher slot on top).
- `Metadata/slice_info.config` in the INPUT 3MF is just client version 02.09.02.62; the CLI does not write a
  sliced 3MF unless asked (`--export-3mf`, untested).

## Findings and limits

- No 'custom project inside preset' text appears: that warning is GUI-only. The log shows the template's
  `filament_settings_*.config` loaded as project embedded presets, "printer_model_string: Bambu Lab P3C,
  is_bbl_vendor_preset 1", printer `Bambu Lab P3C 0.4 nozzle` from the 3MF.
- The headless run has no user datadir presets and does not download them (bambulab.com is blocked), so the log warns
  `can not find system preset file ...` and `--load-settings` with a system profile name does not resolve. Slicing uses the
  settings embedded in the 3MF, which is what we want. The Flathub app files carry the system profiles, read-only, under
  `/var/lib/flatpak/app/com.bambulab.BambuStudio/x86_64/stable/active/files/share/BambuStudio/profiles/BBL`;
  `tools/studio_preset_snapshot.py` flattens one of them. The preset warning itself can only be checked in the GUI.
- `[error] Invalid T command (T65535)` comes from the P3C end gcode (`T65535` = unload); harmless, exit 0.
- No GPU: PNG/plate rendering (`--camera-view`, thumbnails) is untested and probably fails; the GUI is not used.
- Runtime state: `--datadir` defaults to `/tmp/bambu-datadir` (`BAMBU_DATADIR` to change).
- Installs are lost with the container.
