# Plate v3, geometry A': print instructions

File: `P3C calibration plate v3 A' (app export).3mf` (in this folder; a byte-identical copy of `project/calibration/P3C calibration plate v3 (draft, geometry A') (app export).3mf`, sha256 `e8a1e04bbae51d0a512becdc379798a3848e07b71d7b31b59c6d25a7ede09793`). It is the app's own export (plate generator `planCalibrationV3`, CMYKW), one object of 118 parts, Bambu Studio 02.09.02.62 project, P3C, "0.20mm CMYK". Preview: `preview.png` (drawn from the Python generator's parity build; the geometry is the same).

`python3 tools/check_3mf.py` on this file: **OK** (object 119, 118 parts, 1552 triangles, bbox x 64.4..191.6, y 8..80, z 0..13; all pieces at most 127.2 mm). **Do not print the file until the Studio checks below are done.** No Bambu Studio on the dev box, so neither the headless slice nor the GUI preview has been seen for this export.

**Do not print plate v3 on any other geometry or recipe set; the predictions in `../predictions.md` are for exactly this file.**

## What it is

Three separate pieces on one bed, each on its own K base, each photographed on its own (no piece longer than 130 mm):

- Piece A, base 127.2 x 22 mm (x 64.4..191.6, y 8..30): units 1-8, 8 units of 10.5 mm, 9 reference pins (W 6 mm, K 3 mm, alternating W K W K W K W K W).
- Piece B, base 127.2 x 22 mm (y 36..58): units 9-16, same pins.
- Piece C, the wedge strip, 120 x 16 mm (y 64..80): groups Cyan, Magenta, Yellow, White; tiles bare, 0.2, 0.4, 0.8, 1.6 mm over a Black (front) and White (back) base.

Each unit (8 mm deep) has side by side a 0.42 mm skin of its recipe over a Black core and over a White core (z 1 to 5), and above it a 3-wall face tower (z 5 to 9, hollow), a 45 degree roof and a flat top. The pins have the same outline in solid K or W, so every patch has a black and a white reference of the same height and orientation beside it. Details and unit table: `project/calibration/P3C calibration plate v3 (draft, geometry A') - legend.md`.

## Filaments (P3C, Bambu Studio 2.9.2)

Slot 1 Cyan (Snapmaker CMYK PLA), 2 Magenta, 3 Yellow, **4 OPAQUE Overture black (not SUNLU Transparent Mist Black: there is no 6th head, so swap it back before this print)**, 5 Bambu White. Slots 6-18 are the 13 mixed filaments of the project (they print from slots 1-5; no extra spools):

| Mixed slot | Recipe      | Mixed slot | Recipe      |
| ---------- | ----------- | ---------- | ----------- |
| 6          | C95 K5      | 13         | C25 Y25 W50 |
| 7          | M80 K20     | 14         | Y30 W70     |
| 8          | Y80 K20     | 15         | M5 W95      |
| 9          | K10 W90     | 16         | C25 M25 Y50 |
| 10         | K40 W60     | 17         | C20 M60 Y20 |
| 11         | C40 K10 W50 | 18         | C25 M75     |
| 12         | M40 Y10 W50 |            |             |

C, M and Y alone are slots 1-3. Unit order is in the legend table. Write down which black was in slot 4 and which batch of each filament.

## Settings (already in the 3MF, check them after opening)

- Process: 0.20 mm layers, 3 walls (arachne), top 5 / bottom 3 shell layers at the project level, prime tower on (exported position), prime volume mode Saving, flush into infill off, `enable_mixed_color_sublayer` on, no supports, auto brim.
- Per-part overrides (do not change): the 102 solid parts (bases, cores, pins, wedge tiles) are 100% infill zig-zag with 20 top and 20 bottom shell layers; the 16 towers have 3 walls, 0% infill (hollow: the cavity is part of the model) and 5 top and bottom shell layers. (The gyroid-at-100% slice failure of the Python-built template path does not apply to this app export: its solid parts use zig-zag per part.)
- Some recipes have 5% components (C95 K5, M5 W95). Bambu Studio may rewrite mixed ratios when the project is loaded or edited: after opening, compare the mixed filament list with the table above, and do not edit the filaments.
- The `slice_info.config`, the Application version (02.09.02.62) and `filament_settings_*.config` are kept from the template: if Studio shows a custom "project inside preset" printer, stop and tell the lead.

## Estimates (from the generator agent's slice, not re-checked here)

About 2 h 31 min and 39.7 g in total: K 16.3 g, W 14.7 g, C 2.9 g, M 3.1 g, Y 2.8 g. Do not start with less than about 20 g of Black and 17 g of White on the spools. If a fresh slice differs from these by more than 10%, open the file and look before printing.

## Checks before printing

1. Headless Studio slice of this exact file (as for the bleed coupon): it must slice without errors; compare time and grams with the estimates above and note the number of mixed filaments (13) and no warning about the project preset.
2. For Maia, in the Studio GUI: open the 3MF, slice, and look at the preview. (a) Solid parts show 100% infill per part and the towers are hollow with 3 walls; (b) the first layers show the Black bases, then the Black and White cores and pins, each unit's skin in its own mixed filament, and no merged infill between touching parts (Studio merges infill of touching parts of one object into one filament: if you see it, stop); (c) the 13 mixed filaments list the recipes above; (d) prime tower on, flush into infill off, volume Saving; (e) slot 4 is the opaque black.

## Photos (calibration photo protocol)

Live Photo and all filters off, **RAW (DNG) preferred** (tell the app it is RAW: the tone curve is then known), no HDR, fixed exposure and white balance if the phone allows it, same settings for all photos. Put **white paper** under the pieces and in frame, and a **strip of white paper beside each piece on the bed plane** (flat, same height as the bed, 130 mm long, along the piece; it gives the lighting along the piece for the secondary normalisation).

Light: even and diffuse. Put the lamp high, far away and diffused (a bounce off a white wall or ceiling, or two lamps at both ends); the bleed photos showed a lighting gradient of up to 1.8x along 120 mm with the lamp near one end, which is too much. No glare on the roofs and the tops (move the lamp, do not use flash). The same light for all five photos; do not move the plate between them.

Per row piece (A and B), two photos:

- **T**: one straight-down overhead shot, camera level and square above the piece (square to the piece edges), close enough that the piece with its pins and its paper strip fills the frame, sharp on the top face (tap to focus on the top face of a unit, not the paper).
- **F**: one straight-on front shot of the wall: the camera at wall height (about 1 cm above the bed), level, pointing at the middle of the piece, square to the front edge, the piece filling the frame width; sharp on the unit walls.

For the wedge piece C: one **T** shot only (no front shot is used).

| File name | Piece     | Photo    |
| --------- | --------- | -------- |
| `A_T`     | A         | overhead |
| `A_F`     | A         | front    |
| `B_T`     | B         | overhead |
| `B_F`     | B         | front    |
| `C_T`     | C (wedge) | overhead |

Photograph the plate on the bed or on a flat table (moving it between the two pieces' shots is fine, but not between T and F of the same piece). Take 2-3 frames of each (same framing) so a blurred one can be dropped, and keep the originals (DNG).

## What to send back

- The DNG (or HEIC/JPEG if no RAW) originals of all five photos, unedited and not re-exported by a photo app; the names above (one best frame per name, the others as `A_T_2` ...).
- Which black was in slot 4, filament batches, slice time and grams of the actual slice, and anything unusual in the print (stringing, blobs, a layer shift, a unit that looks wrong, warping of the pins).
- Where the lamp stood and its height, the phone and camera app, the zoom and the distance.
- Nothing else is needed: the app measures the photos (clicks at the corners as in the app) and the score is `project/test-prints/plate-v3-A/predictions.md`. Do not look at or edit the predictions after the photos are taken.
