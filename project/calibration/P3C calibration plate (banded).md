# P3C first-time calibration print

Filaments: Cyan, Magenta, Yellow, Black, White. 26 round nubs (12 mm cylinders with a 18 mm vertical wall and a 45 degree cone on top; every nub has its own Black band at the bottom (3 mm) and White band above it (7 mm), then the color wall (8 mm) and the cone in the nub's color) in 2 rows on a 193 x 35 mm plate. Row 1 is the back, raised row; the last row is the front row; a black backdrop stands behind row 1. Each row starts with a Black reference on the LEFT and ends with a White reference on the right (when those filaments are available; otherwise a small black post marks the left end); numbers below are left to right, row 1 first.

Print with 3+ walls and the same filaments as your models. Then take ONE photo of the whole plate: straight on from the front, with the camera slightly above the plate (about 10-20 degrees), both rows fully visible. Live Photo and filters off, even light, no direct sun glare on the nubs. Put the light above the camera (not low in front, or the front cones shadow the back row) and shoot straight on. A sheet of white paper in frame is optional (only used if a reference nub is unusable).

The black and white bands on every nub let the app correct lighting nub by nub (gradients, soft shadows, glare), so a slightly uneven light is fine; a hard shadow edge across a nub is flagged and that nub falls back to the row references. Photos of the old plate design (one solid color per nub, no bands) still work: choose "old plate design" in the dialog.

The plate is printed as one object of separate parts with 20 top and bottom shell layers (object and part settings), so the bands print solid in their own filament. Do not change those settings.

In the app click the first and last nub of row 1 (#1 and #13), then of row 2 (#14 and #26); the others are interpolated. Click the middle of the COLOR wall: above the white band and below the cone (the app then places the black, white and color sample boxes itself; drag a marker if a box is off).

Optional roof photo: take a second photo of the whole plate from about 45 degrees above the front (same lighting, both rows in frame) and click the first and last nub of each row again, this time on the camera-facing slope of the cone. It lets the app learn how sloped surfaces (roofs) really print compared with walls. Without it roofs are treated like walls.

| #   | Row, col | Recipe                | Filament slot  | Predicted hex |
| --- | -------- | --------------------- | -------------- | ------------- |
| 1   | 1, 1     | K 100%                | 4              | #252B30       |
| 2   | 1, 2     | C 100%                | 1              | #3E92DF       |
| 3   | 1, 3     | M 100%                | 2              | #B64B86       |
| 4   | 1, 4     | Y 100%                | 3              | #E8D14C       |
| 5   | 1, 5     | K 15% · W 85%         | 6 (mix K+W)    | #5F677F       |
| 6   | 1, 6     | K 10% · W 90%         | 7 (mix K+W)    | #64728B       |
| 7   | 1, 7     | K 5% · W 95%          | 8 (mix K+W)    | #7777A3       |
| 8   | 1, 8     | K 50% · W 50%         | 9 (mix K+W)    | #3C4558       |
| 9   | 1, 9     | C 25% · Y 25% · W 50% | 10 (mix C+Y+W) | #90C85F       |
| 10  | 1, 10    | C 25% · M 75%         | 11 (mix C+M)   | #6D4B90       |
| 11  | 1, 11    | M 60% · W 40%         | 12 (mix M+W)   | #CC659E       |
| 12  | 1, 12    | M 40% · Y 10% · W 50% | 13 (mix M+Y+W) | #D97769       |
| 13  | 1, 13    | W 100%                | 5              | #ECE8ED       |
| 14  | 2, 1     | K 100%                | 4              | #252B30       |
| 15  | 2, 2     | C 60% · W 40%         | 14 (mix C+W)   | #68B5E4       |
| 16  | 2, 3     | Y 80% · W 20%         | 15 (mix Y+W)   | #E7D250       |
| 17  | 2, 4     | C 25% · M 25% · Y 50% | 16 (mix C+M+Y) | #7D7549       |
| 18  | 2, 5     | C 20% · M 60% · Y 20% | 17 (mix C+M+Y) | #7D574D       |
| 19  | 2, 6     | C 50% · M 25% · Y 25% | 18 (mix C+M+Y) | #646955       |
| 20  | 2, 7     | C 20% · W 80%         | 19 (mix C+W)   | #96D3E4       |
| 21  | 2, 8     | M 90% · Y 10%         | 20 (mix M+Y)   | #BD504F       |
| 22  | 2, 9     | Y 70% · W 30%         | 21 (mix Y+W)   | #E7D854       |
| 23  | 2, 10    | M 40% · Y 40% · W 20% | 22 (mix M+Y+W) | #D46D4F       |
| 24  | 2, 11    | C 90% · Y 10%         | 23 (mix C+Y)   | #459D64       |
| 25  | 2, 12    | M 70% · W 30%         | 24 (mix M+W)   | #C55F9C       |
| 26  | 2, 13    | W 100%                | 5              | #ECE8ED       |

Plate: 193 x 35 mm, 26 nubs.
