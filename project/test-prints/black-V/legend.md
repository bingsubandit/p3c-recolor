# Print V (black physics plan, section 5.2): orientation pair

Filaments (P3C): slot 1 Cyan (Snapmaker CMYK PLA), slot 2 Magenta (not used), slot 3 Yellow, **slot 4 OPAQUE Overture black**, slot 5 Bambu White. Mixed slots 6 = K10W90, 7 = C90K10, 8 = Y90K10, 9 = C10W90 print from slots 1, 3, 4, 5 (no extra spools).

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
| 4   | V1    | K10W90 | 6    | fit     | K mix with a white partner (fixes d)                | 152 to 170  | 152 to 176   |
| 5   | V2    | C90K10 | 7    | heldout | K in a translucent coloured partner (the asymmetry) | 98 to 116   | 92 to 116    |
| 6   | V2    | Y90K10 | 8    | heldout | K in a second translucent partner                   | 119 to 137  | 116 to 140   |
| 7   | V2    | C10W90 | 9    | heldout | non-black minority, white partner                   | 143 to 161  | 140 to 164   |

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
