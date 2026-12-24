# Print V (black physics plan, section 5.2): orientation pair

Filaments (P3C): slot 1 Cyan (Snapmaker CMYK PLA), slot 2 Magenta (not used), slot 3 Yellow, **slot 4 OPAQUE Overture black**, slot 5 Bambu White, slot 6 empty (not used). Mixed slots 7 = K10W90, 8 = C90K10, 9 = Y90K10, 10 = C10W90 print from slots 1, 3, 4, 5 (no extra spools).

Two pieces on one bed, each on its own plain K base with its own K and W reference pins, each photographed on its own (V1: 97.2 x 25 mm, V2: 73.2 x 25 mm; longest 97.2 mm, limit 130). Plate coordinates in mm (x along the row, y backwards from the front, z up; the bed origin offset is 0, 0).

## One unit

A unit is one recipe, 18 mm wide. **Front (photo F):** three vertical skin columns of 6 mm with 1, 2 and 3 loops (0.42, 0.84, 1.26 mm of the recipe, the outer loops of the wall), each over a solid core 6.74 to 7.58 mm deep that is K from z 1 to 6 and W from z 6 to 11 (one face shows both backings). Windows: 3 mm wide, z 2.5 to 4.5 over K and z 7.5 to 9.5 over W (1.5 mm from the K|W split and from the ends). **Behind (photo T):** a flat strip 24 mm wide, 12 mm deep, of a K half (front) and a W half (back), each 1.2 mm thick on the bed, with a bare column and tiles of 0.4, 0.8, 1.2 mm of the recipe over both halves (plate v3 wedge geometry; windows 2 mm wide, 1.7 to 4.0 mm either side of the K|W edge, statistic p30). The bare column is the K and W reference of the tiles (same orientation and height).

References: pins stand between and beside the units (alternating W 6 mm, K 3 mm, W at the left end), with the unit's face outline (flush front, z 1 to 11), solid W or K; each has a window at each band. Every unit has a K pin and a W pin next to it. The pins are the K and W references of the face windows; the bare strip column is the reference of the tile windows.

## Fit and held-out (rule fixed before printing, plan 5.0)

Single-filament units and white-partner mixes of the one reference minority (K10 W90) are **fit** (piece V1); mixes with a translucent or coloured partner and every other minority are **held out** (piece V2). The rule does not depend on any measured value. V1 may be photographed and measured first; the V2 windows are measured only after the V1-fitted predictions are committed (`post-V1/README.md`). The shipped-model predictions (P0, `predictions-P0.json`) are written for all windows before any photo.

## Units

| #   | Piece | Recipe | Slot | Split   | Why                                                 | Face x (mm) | Strip x (mm) |
| --- | ----- | ------ | ---- | ------- | --------------------------------------------------- | ----------- | ------------ |
| 1   | V1    | C      | 1    | fit     | single-filament unit (C optics)                     | 86 to 104   | 80 to 104    |
| 2   | V1    | Y      | 3    | fit     | single-filament unit (Y optics)                     | 107 to 125  | 104 to 128   |
| 3   | V1    | W      | 5    | fit     | single-filament unit (W optics)                     | 131 to 149  | 128 to 152   |
| 4   | V1    | K10W90 | 7    | fit     | K mix with a white partner (fixes d)                | 152 to 170  | 152 to 176   |
| 5   | V2    | C90K10 | 8    | heldout | K in a translucent coloured partner (the asymmetry) | 98 to 116   | 92 to 116    |
| 6   | V2    | Y90K10 | 9    | heldout | K in a second translucent partner                   | 119 to 137  | 116 to 140   |
| 7   | V2    | C10W90 | 10   | heldout | non-black minority, white partner                   | 143 to 161  | 140 to 164   |

Front face y 11, 42 mm per piece; strip front y 21, 52 mm per piece.

## Pins

| Pin | Piece | Colour | x (mm) | Width (mm) |
| --- | ----- | ------ | ------ | ---------- |
| 0   | V1    | W      | 80     | 6          |
| 1   | V1    | K      | 104    | 3          |
| 2   | V1    | W      | 125    | 6          |
| 3   | V1    | K      | 149    | 3          |
| 4   | V1    | W      | 170    | 6          |
| 5   | V2    | W      | 92     | 6          |
| 6   | V2    | K      | 116    | 3          |
| 7   | V2    | W      | 137    | 6          |
| 8   | V2    | K      | 161    | 3          |

## Windows

116 readout windows in `windows.json` (42 skin, 42 tile, 18 pin and 14 bare-half references). Ids: `F:skinK|skinW:<unit>:<loops>`, `T:tileK|tileW:<unit>:<tile index>`, `F:pinLow|pinMid:<pin>`, `T:bareK|bareW:<unit>`.

## Click corners for the photo marker (app "Plate photos", slots V1_T, V1_F, V2_T, V2_F)

Six fit corners and two held-out check corners per view, in code in `app/src/lib/calibration/v3/clicks.ts` (`vTargets`, `vChecks`). Rule: well-defined, high-contrast corners spread over the piece and not coplanar. The F photo is taken about 1 cm above the bed, so only silhouettes and front faces are visible (no tops), and the pins and units are all flush at y = 11 (V1) or 42 (V2); the depth the fit needs comes from the base front, 3 mm in front of the faces.

| View | Fit corners (order of clicking)                                                                                                                                                                          | Check corners (held out)                                                                                                                                                                   |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| F    | base front-left bottom (x0, 8, 0), base front-left top (x0, 8, 1), base front-right bottom (x1, 8, 0), base front-right top (x1, 8, 1), first black pin top-left (z 11), last black pin top-right (z 11) | first black pin top-right and last black pin top-left (z 11)                                                                                                                               |
| T    | the four outline corners of the base (front at z 1, back at z 1.2), first white pin top back-right and last white pin top back-left (y = unit front + 8, z 11)                                           | the K half's back corners of the strip base: (x0, 27, 1.2) and (x1, 27, 1.2) for V1 (V2: y 58): where the K\|W split meets the outline; dark against paper, 97 mm (V1) or 73 mm (V2) apart |

x0, x1 and y of the base are in the plan (V1: 79.4 to 176.6, y 8 to 33; V2: 91.4 to 164.6, y 39 to 64; V2 F uses y 39 for the base front). First and last black pin: V1 104 and 149, V2 116 and 161; first and last white pin: V1 80 and 170, V2 92 and 137.

Checked by simulation (`clicks.test.ts`, lookAt camera, f 4000 px, 2400 x 1800, 0.4 px click noise): the F camera at 10, 30 and 60 mm above the bed all fit and predict the check corners under 1.5 px; no minimum elevation was found. A set with only two base corners (z 1) and four pin tops is degenerate (fit error of hundreds of px), so all four base corners are used. With 0.7 px noise the F windows land 2.4 px RMS off (2.7 and 2.1 at 30 and 60 mm): a near fronto-parallel F view amplifies click noise by about 3, so click the F corners with the snap and check the two check errors. Not yet confirmed on a V photo: whether the pin top corners and the K|W corners snap (the app falls back to a hand click, shown as "unsnapped").
