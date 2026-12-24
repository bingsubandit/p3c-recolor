# P3C translucent black test v2

Replaces "P3C translucent black test (with wedge)". Generator: generators/tk2_make.py. Checked with tools/check_3mf.py.

**Setup:** translucent black in slot 4 instead of the opaque black. Slots 1 C, 2 M, 3 Y and 5 W are as usual. Use your 0.20mm CMYK process with sub-layer mixing on and flush into infill off.

## What's on the plate

**Two nub rows (A at the front, Y 125–142 mm; B at the back, Y 160–177 mm).** Each row is its own object, so you can handle and photograph it on its own.

- Each row sits on a 1.2 mm white base, 17 mm deep: row A has 12 nubs on a 138 mm base, and row B has 11 nubs on a 127 mm base.
- Each nub is a 9 mm cylinder: a 6 mm vertical wall, then a 45° slope (15 layers) up to a 3 mm flat top.
- Each nub is its own part, so its walls and infill are all the same mix. Nothing prints in slot 4 except the nubs that contain K.
- Nub 3 is translucent black printed solid (12 walls). Comparing it with nub 2 (3 walls, like the other nubs) shows how much of a 3-wall nub's colour comes from light reaching the inside.
- Each row has a white reference nub: A at its left end, B at its right end. The white base is also a large white reference in every photo.

**The wedge (front, X 120–220, Y 40–56 mm):**

- Translucent black tiles 0, 0.2, 0.4, 0.6, 0.8, 1.2, 1.6, 2.4, 3.2 and 4.8 mm thick. The thick end is there because this black may still show its backing well past 1.6 mm.
- The tiles cross a 1.2 mm base of four 4 mm strips. From front to back: yellow, magenta, cyan, white.
- Each colour strip is dark in one channel: cyan in red, magenta in green, yellow in blue. With white as the bright backing, every RGB channel gets a dark-versus-light contrast.
- The 0 mm tiles measure each backing in the same photo.
- Every part has 20 top and bottom shell layers, so the solid areas print in their own filament.

## Photos

Live Photo and filters off. Include a sheet of white paper in each shot if you can.

1. **Side, each row on its own and close up:** straight on, about 10–20° above, with the whole row and its base in frame.
2. **Slopes and tops, each row:** about 45° above the front. Avoid glare on the flat tops.
3. **Wedge:** from straight above or slightly in front, with all four strips in frame.

### Row a (left to right)

| #   | Nub     | Recipe                                 | Slot |
| --- | ------- | -------------------------------------- | ---- |
| 1   | W       | W 100%                                 | 5    |
| 2   | K       | K 100% (translucent)                   | 4    |
| 3   | K solid | K 100% (translucent) (12 walls, solid) | 4    |
| 4   | K5+W    | K 5% · W 95%                           | 6    |
| 5   | K10+W   | K 10% · W 90%                          | 7    |
| 6   | K20+W   | K 20% · W 80%                          | 8    |
| 7   | K35+W   | K 35% · W 65%                          | 9    |
| 8   | K50+W   | K 50% · W 50%                          | 10   |
| 9   | C+K5    | C 95% · K 5%                           | 13   |
| 10  | C+K10   | C 90% · K 10%                          | 14   |
| 11  | C+K20   | C 80% · K 20%                          | 15   |
| 12  | C+K35   | C 65% · K 35%                          | 16   |

### Row b (left to right)

| #   | Nub               | Recipe               | Slot |
| --- | ----------------- | -------------------- | ---- |
| 13  | M+K5              | M 95% · K 5%         | 17   |
| 14  | M+K10             | M 90% · K 10%        | 18   |
| 15  | M+K20             | M 80% · K 20%        | 19   |
| 16  | M+K35             | M 65% · K 35%        | 20   |
| 17  | Y+K5              | Y 95% · K 5%         | 21   |
| 18  | Y+K10             | Y 90% · K 10%        | 22   |
| 19  | Y+K20             | Y 80% · K 20%        | 23   |
| 20  | Y+K35             | Y 65% · K 35%        | 24   |
| 21  | Navy C85 M10 K5   | C 85% · M 10% · K 5% | 11   |
| 22  | Forest C55 Y40 K5 | C 55% · Y 40% · K 5% | 12   |
| 23  | W                 | W 100%               | 5    |
