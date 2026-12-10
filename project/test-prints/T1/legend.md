# T1 test print: the space under a top shell

File: `P3C test print T1 (space under a top shell).3mf` (Bambu Studio 2.9.2, P3C, one piece, 120 x 42 mm base, tallest unit 20.6 mm). Rebuild: `python3 project/test-prints/T1/t1_make.py [outdir]` from the repo root (needs the LFS file `project/calibration/P3C translucent black test v2.3mf`). Pre-registration and predictions: `preregistration.md`, `predictions.md`.

**Slots: 1 Cyan, 2 Magenta, 3 Yellow, 4 Black (Overture opaque black), 5 White (Bambu), 6 mixed M30W70 (magenta 30 %, white 70 %, made by Studio from slots 2 and 5; nothing to load).** Process: the default "0.20mm CMYK" (0.2 mm layers, 3 walls arachne, 5 % infill, top 5, bottom 3, prime volume Saving), flush into infill, objects and support off. Print time about 1 h 30 (Studio estimate, 170 tool changes). Do not add a brim; do not change the process.

## Layout (bed mm; base x 68-188, y 107-149, K, 1 mm, corner radius 4)

Row 1 (y 111-125), 14 x 14 units, 2 mm apart:

| x       | Unit            | Filament | Top z | Why                                         |
| ------- | --------------- | -------- | ----- | ------------------------------------------- |
| 73-87   | K pad           | K        | 6     | reference, solid                            |
| 89-103  | cap Y           | Y        | 12.6  | default cavity 10 mm                        |
| 105-119 | cap C           | C        | 12.6  |                                             |
| 121-135 | cap M30W70      | slot 6   | 12.6  | mixed slot: sub-layer cap, walls and infill |
| 137-151 | cap Y cavity 6  | Y        | 8.6   | cavity height                               |
| 153-167 | cap Y cavity 18 | Y        | 20.6  | cavity height                               |
| 169-183 | W pad           | W        | 6     | reference, solid                            |

Row 2 (y 131-145):

| x       | Unit                  | Filament                             | Top z | Why                                                             |
| ------- | --------------------- | ------------------------------------ | ----- | --------------------------------------------------------------- |
| 72-86   | K pad                 | K                                    | 6     | reference, solid                                                |
| 88-102  | swap                  | C body, Y cap                        | 12.6  | Y cap (own 1 mm part) over C walls, bottom shell and 5 % infill |
| 104-124 | tile Y over K\|W      | Y on K (x 104-114) and W (x 114-124) | 6     | shell calibration: 1 mm tile over 4 mm blocks                   |
| 126-146 | tile C over K\|W      | C; K 126-136, W 136-146              | 6     |                                                                 |
| 148-168 | tile M30W70 over K\|W | slot 6; K 148-158, W 158-168         | 6     |                                                                 |
| 170-184 | W pad                 | W                                    | 6     | reference, solid                                                |

Cap units: box from z 1 (bottom shell 3 layers, 0.6 mm), free height = cavity (10, 6 or 18 mm), cap 1.0 mm (5 layers), 3 walls, 5 % gyroid infill, all in the unit's filament. Solid parts (base, pads, K|W blocks, tiles, the swap cap): 100 % zig-zag, 20 shell layers, per part. The prime tower stands at (20, 20), clear of the piece.

## Windows (for the measurement)

Cap, swap and pad units: centred 8 x 8 mm (3 mm inset from every edge). Tile halves: 5.5 x 8 mm (seam inset 3 mm, outer edge inset 1.5 mm, front and back inset 3 mm). Rows are normalised by their own K and W pads. Photograph overhead, white paper in frame, Live Photo and filters off. The 20.6 mm unit (row 1, x 153-167) stands 6 mm in front of the M30W70 tile: use diffuse light or two light directions so it does not shade the tile (note any shadow in the photo notes).

## Design checklist (`docs/bambu-studio-notes.md`, "Test-print design checklist")

- Every surface type the question needs: flat tops at five cavity-and-shell configurations, plus the tile pairs; no wall, roof or banding is asked, so none is printed.
- Anything printed in the filament under test has a reason: the cap unit boxes are the object of the test (walls, infill and bottom shell are the interior); the K and W blocks and pads are references; the base is K (opaque, the same under every unit, modelled as 1 mm K over paper).
- A base to handle the piece by: one plain rounded rectangle, 120 x 42 mm.
- Row length at most 130 mm: rows are 110 and 112 mm; the piece is 120 mm; the checker prints no warning.
- A white reference in every photo: a W pad (and a K pad) in each row.
- Nothing removed that a measurement still needs: each cap recipe has its tile pair (Y, C, M30W70; the swap shares Y); the cavity-height pair shares one shell.
- No black filament in any unit (K appears only in pads, base and the K half of the splits); no black or white in the recipe of a cap.
- Pieces at most 130 mm in x and y: 120 x 42.

## Checks run

`python3 tools/check_3mf.py`: OK, no warnings (21 parts). `bambu-studio-cli --slice 0` from a scratch directory, exit 0: 103 layers; the cap of every unit is five layers (internal bridge over the sparse infill, three internal solid layers, top surface) in the unit's own slot; the 5 % sparse infill is printed in the unit's own slot (swap: slot 1; M30W70: slots 2 and 5); K and W blocks and pads are solid in slots 4 and 5; the three tiles are five layers (z 5-6) on the blocks. Estimated time 1 h 30 m 22 s (model 1 h 23 m). Filament (including flush and tower): C 3.7 g, M 1.8 g, Y 4.9 g, K 11.5 g, W 7.0 g. The two log lines `Voronoi ... missing vertex` and `Invalid T command (T65535)` appear as for every file of this template.

A painted top over C walls was tried and rejected: it slices as a funnel, not as a 5-layer cap (`docs/bambu-studio-notes.md`, "Slicing findings", Dec 10).
