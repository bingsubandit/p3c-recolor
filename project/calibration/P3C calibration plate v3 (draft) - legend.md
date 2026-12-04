> Superseded by the geometry A' legend (`P3C calibration plate v3 (draft, geometry A') - legend.md`): 16 units in two pieces of 8, 6 mm white and 3 mm black pins. The tables below describe the earlier 18-unit, 3 mm plate.

# P3C calibration plate v3 (draft): legend

Draft for Bambu Studio 2.9.2 on the P3C. File: `P3C calibration plate v3 (draft).3mf`. Generator: `generators/calplate_v3_make.py`. Preview (top and front): `P3C calibration plate v3 (draft) - preview.png`. Design: `research/calibration-print-design.md` section 4. Pin layout study: `research/pin-layout-comparison.md`. **Not yet sliced or printed.** Revised Dec 3 (Maia): 3.0 mm pins and no bare W/K units (see Pins).

The plate is **three separate pieces on one bed**, each photographed on its own (no piece is longer than 130 mm, so each can be shot close up). It replaces the earlier single 246 mm row.

## Layout (bed 256 x 256 mm, origin front-left)

- **Piece A** (units 1-9) and **piece B** (units 10-18): each on its own black base, 1.0 mm thick, 125.7 x 22 mm (x 65.15-190.85; A at y 8-30, B at y 36-58). Each has 9 probe units of 10.5 x 8 mm (pitch 13.5 mm), front face 6 mm behind the base front (A y = 14, B y = 42), and 10 pins of 3.0 mm in the gaps and at both ends. Row length 124.5 mm. The base is the K reference in the overhead photo of a row piece.
- **Piece C**: the wedge strip, 120 x 16 mm (x 68-188, y 64-80). Base 1.2 mm, front half K, back half W. Four groups left to right: C, M, Y, W, each with tiles bare, 0.2, 0.4, 0.8, 1.6 mm (6 mm each; they were 8 mm, to keep the strip under 130 mm).
- Reserved for the optional photometric ladder (and a second strip row): x 68-228, y 84-100 (nothing printed).
- Prime tower: x 98, y 120 (60 mm wide), clear of everything above (pieces end at y 80, the reserved area at y 100).
- Height 13 mm; 130 parts in one object at 0.2 mm.

### 18 units, no bare W and K

The 18 recipes are dealt 9 per piece. The earlier draft added a bare W unit and a bare K unit to each piece (22 units); they are gone, because the pins are the references (a unit's W and K references are the white and black pins beside it, of the same height and orientation) and a bare unit duplicated that. 9 x 10.5 mm of units and 10 pins of 3.0 mm make 124.5 mm, 125.7 mm with the base margins, under the 130 mm limit; 3.0 mm is the widest pin that keeps the 9 units. Without the bare units no recipe moved: the recipe order of each piece is as before, minus its W and K.

## Pins

Pins are thin slices of the unit's own outer profile: a vertical wall flush with the unit fronts, the 45 degree roof and the flat top, 8 mm deep, z 1-13, 3.0 mm wide (it was 1.1 mm: white is translucent sideways, TD about 5 mm, so a 1.1 mm white pin let the neighbouring colours show through), solid. They **alternate white (W) and black (K, the opaque slot 4)** along each piece, starting with a white pin at the left end (so a piece ends with a white pin on the left and a black pin on the right; every unit, the end units included, has one black and one white pin beside it). Every wall, roof, top and skin patch therefore has black and white references **of the same height and orientation** at the next pins; the references are read at the pins and interpolated in x between the nearest same-colour pins (two positions apart, 13.5 x 2 = 27 mm) to follow a horizontal light gradient. A variant with a black and a white pin in every gap ('pairs', `PIN_LAYOUT=pairs`) is in the generator for the comparison; with 3.0 mm pins it fits only 7 units a piece (6 mm gaps), so it is not used. The sample windows on a pin are inset 0.5 mm from each pin edge (2.0 mm of the 3.0 mm face). Every W pin and every K pin is also a reference pin for the app's photo quality checks (median of a colour's pins; a check fails only when most of them do).

## Probe unit (z from the bed)

| z (mm)  | Left half (x 0-5.25)                                                               | Right half (x 5.25-10.5) |
| ------- | ---------------------------------------------------------------------------------- | ------------------------ |
| 1.0-5.0 | the K or the W half, see below: a 0.42 mm recipe skin (y 0-0.42) over a solid core | the other half           |
| 5-9     | recipe tower, vertical face (3 walls over a cavity); wall box z 6-8, x 2-8.5       | same part                |
| 9-13    | 45 degree roof over the front 4 mm (y 0-4), recipe                                 | same part                |
| 13      | flat top over the back 4 mm (y 4-8), 1.0 mm shell over the cavity                  | same part                |

In the lower section the two halves sit side by side at the same height: one half is a 0.42 mm skin over a **K core**, the other a skin over a **W core**; the K half is the one next to the black pin (on the left for units whose left pin is black, on the right otherwise; in the 'pairs' layout always on the right). There is no bare reference column. The skin sample boxes are z 2-4 and stay 1 mm (kernel estimate: reading on either side of the K|W seam changes by under 0.3 dE00 beyond 0.5 mm from the seam) mm away from the K|W seam in the middle of the unit and 0.5 mm from the outer edge.

## Recipes, left to right

Slots: 1 C, 2 M, 3 Y, 4 K (Overture opaque black), 5 W; recipes are mixed slots 6-20 (ratios by slot order, as in `filament_mixed_*`; the slot numbers are the same as in the earlier draft). The x range is the unit's left and right edge.

| #   | Piece | Unit      | Recipe                | Slot         | x range (mm)  |
| --- | ----- | --------- | --------------------- | ------------ | ------------- |
| 1   | A     | C         | C 100%                | 1 (physical) | 68.75-79.25   |
| 2   | A     | C95K5     | C 95% · K 5%          | 6            | 82.25-92.75   |
| 3   | A     | C80K20    | C 80% · K 20%         | 7            | 95.75-106.25  |
| 4   | A     | M         | M 100%                | 2 (physical) | 109.25-119.75 |
| 5   | A     | M95K5     | M 95% · K 5%          | 8            | 122.75-133.25 |
| 6   | A     | M80K20    | M 80% · K 20%         | 9            | 136.25-146.75 |
| 7   | A     | Y         | Y 100%                | 3 (physical) | 149.75-160.25 |
| 8   | A     | Y95K5     | Y 95% · K 5%          | 10           | 163.25-173.75 |
| 9   | A     | Y80K20    | Y 80% · K 20%         | 11           | 176.75-187.25 |
| 10  | B     | K10W90    | K 10% · W 90%         | 12           | 68.75-79.25   |
| 11  | B     | K40W60    | K 40% · W 60%         | 13           | 82.25-92.75   |
| 12  | B     | C40K10W50 | C 40% · K 10% · W 50% | 14           | 95.75-106.25  |
| 13  | B     | M40Y10W50 | M 40% · Y 10% · W 50% | 15           | 109.25-119.75 |
| 14  | B     | C25Y25W50 | C 25% · Y 25% · W 50% | 16           | 122.75-133.25 |
| 15  | B     | M5W95     | M 5% · W 95%          | 17           | 136.25-146.75 |
| 16  | B     | C25M25Y50 | C 25% · M 25% · Y 50% | 18           | 149.75-160.25 |
| 17  | B     | C20M60Y20 | C 20% · M 60% · Y 20% | 19           | 163.25-173.75 |
| 18  | B     | C25M75    | C 25% · M 75%         | 20           | 176.75-187.25 |

Encoding: `filament_mixed_components` lists slot ids ascending, `filament_mixed_sublayer_ratios` the matching ratios (4 decimals), `filament_is_mixed` = 1, as in `export3mf.ts`. The 3mf has `enable_mixed_color_sublayer = 1`. **Leave sub-layer mode on.** With it off, Bambu snaps ratios to p/q with q <= 10, and 95/5 (C95K5, M95K5, Y95K5, M5W95) cannot be represented; the other recipes (80/20, 90/10, 60/40, 25/75, 1:3:1, 4:1:5, 1:1:2) can. The mixed-filament dialog allows at most 3 components of at least 10% each; the 5% components exist only in the 3mf (Bambu slices them, as in earlier tests). If Bambu Studio rewrites or rejects a recipe when you open the file, check `filament_mixed_*` in the slicer's mixed-filament dialog. The file has exactly 20 filament entries (5 physical, mixed slots 6-20), all used; the template's unused slots 21-24 are removed. There are no bare W and K units any more.

## Per-part settings to verify after slicing

Select a part in the object list and check its settings (they come from `model_settings.config`; the process preset may override the project):

- Object: layer height 0.2, top and bottom shell layers 20, sparse infill 100% zig-zag, top/bottom shell thickness 0.
- Cores, skins, pins, piece bases, strip bases and wedge tiles (everything except the towers): top and bottom shell layers = 20.
- Unit towers (`Uxx name tower`): wall loops 3, sparse infill 0%, top shell layers 5, bottom shell layers 5.
- Prime tower on, sub-layer mode on, one layer height (0.2) for the whole plate.
- In the slice preview: no black or white infill visible inside the cores, skins or pins; the towers are hollow behind a 3-loop face; the cavity floor is recipe colour (1.0 mm bottom shell); the skins are one continuous line per layer.
- Gcode check: `tools/gcode_check.py` on the exported `.gcode.3mf`. Estimate from the smaller volume (0.87 of the earlier draft's, units 4 mm lower; now 18 units and 3.0 mm pins): roughly 1.6 h and 44 g or a little less. Check by slicing.
- `tools/check_3mf.py` on the 3mf prints OK with no warnings (it now warns about any piece longer than 130 mm).

## Photos

One front (F) and one overhead (T) photo **per piece**, on white paper (5 photos: F and T of piece A, F and T of piece B, and T of piece C; a front photo of the wedge strip is taken if you like but not used). Each photo shows one piece only.

1. **Front (F)**, pieces A and B. About 15 degrees above, camera 0.8-1 m away with 2x zoom, the piece filling the frame width, yaw within 9 degrees. Light from above or behind the camera.
2. **Overhead (T)**, pieces A, B and C. Straight down. Tilt the light, not the camera, to keep glare off the flat tops and roofs. Piece C's wedge strip is read in its T photo (reference: W back half and K front half of its base).
3. Live Photo, HDR and all filters off. RAW or ProRAW if the phone offers it (the camera tone curve is the largest source of error). Lay each piece on plain white printer paper with some paper visible around it (the white half of the wedge strip is translucent, so whatever is under it changes the reading). Light every piece evenly; a light gradient along a piece is interpolated away from the pins up to a few percent per 10 mm, and the app flags more.
4. The photo-to-piece mapping is explicit in the app (each photo is assigned a piece), and the click scheme is per piece: 6 clicks per photo (F: the first and last unit's front corners and roof ridges; T of a row piece: its base corners and the end pins' top corners; T of the wedge piece: its base corners and the thickest tiles' corners).

## Known risks

- **0.42 mm skin.** A 0.42 x 5.25 mm skin must slice as one perimeter line with sub-layers. If it does not (gaps, doubled lines, no skin in the preview), fall back to a 0.84 mm skin (2 lines). The generator has `SKIN = 0.42`; change it to 0.84 and rerun. The cores step back by the same amount.
- **Pins of 3.0 mm** are about 7 line widths; they must slice solid. In the photo they are 3.0 mm wide with 2.0 mm of usable face (0.5 mm inset each side).
- Lateral bleed across the K|W seam in the skin (the sample inset covers it); time (assumes at most 5 tool changes per layer, check by slicing).
- Camera tone curve; glare on tops. The optional 0.08 mm band and the photometric ladder are not in this draft.
- Prime tower position and size are not checked by `check_3mf.py`; the app checks it against the parts.
