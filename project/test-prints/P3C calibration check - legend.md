# P3C calibration check

13 roof-shaped nubs on one rounded base, left to right (lowest X first). None of these 11 mixes were printed before, so they test whether the color model predicts new colors, not whether it remembers old ones. Nubs 12 and 13 are pure black and white references for the photo.

Settings: your 0.20mm CMYK process, sublayer mixing on, flush into infill off, filament slots 1 C, 2 M, 3 Y, 4 K, 5 W.

Photos: Live Photo and filters off, daylight or the same lamp as before, white paper in frame. One shot straight on at nub height (vertical faces) and one from about 45 degrees above (roofs).

Predicted colors (CIELAB L, a, b; vertical face and 45 degree roof). Updated Dec 2 before printing: the main columns now use the camera-angle model, which scores only light leaving within about 30 degrees of straight out, to match how the photos are taken. The values moved by 0 to 4 dE from the first version.

| #   | Name        | Mix         | Predicted face | Predicted roof | Alt model face |
| --- | ----------- | ----------- | -------------- | -------------- | -------------- |
| 1   | Sky         | C25 W75     | 80, -15, -16   | 81, -13, -15   | 82, -5, -17    |
| 2   | Pink        | M20 W80     | 69, 38, -18    | 71, 30, -17    | 78, 23, -7     |
| 3   | Orange      | M30 Y70     | 59, 33, 40     | 61, 27, 44     | 63, 32, 42     |
| 4   | Leaf        | C35 Y65     | 68, -37, 48    | 71, -38, 54    | 68, -32, 43    |
| 5   | Purple      | C40 M60     | 39, 25, -37    | 38, 28, -40    | 42, 23, -28    |
| 6   | Brown       | C15 M35 Y50 | 50, 10, 27     | 52, 10, 32     | 54, 11, 23     |
| 7   | Olive       | C20 M10 Y70 | 58, -10, 36    | 62, -12, 43    | 62, -13, 39    |
| 8   | Navy        | C85 M10 K5  | 27, 3, -22     | 22, 6, -21     | 19, -6, -4     |
| 9   | Forest      | C55 Y40 K5  | 30, -3, -2     | 23, -2, -3     | 23, -7, 3      |
| 10  | Peach       | M10 Y30 W60 | 70, 20, 43     | 73, 12, 32     | 79, 11, 26     |
| 11  | Teal        | C80 Y20     | 60, -41, 30    | 60, -41, 38    | 57, -29, 6     |
| 12  | K reference | K100        |                |                |                |
| 13  | W reference | W100        |                |                |                |

"Alt model" is the same simulation with one light-density value per filament instead of one per red/green/blue channel (5 parameters instead of 15). Both columns were written before printing; whichever predicts the print better wins, which tests whether the per-channel values are real or overfitting. Biggest disagreement: Teal (green vs teal).

Pass mark: median color error (dE00) of 5 or less across the 11 mixes, which is where a preview starts to feel trustworthy.

## Results (Dec 2, side photo IMG_2774, whole strip in view)

Normalized to the paper below each nub (white = 0.9). The W nub was cut off at the frame edge, so it couldn't be used. Check: the K nub reads L 17.6 against a reference of 16.7. Median dE00 across the 11 mixes:

| Model                                  | Paper only | Paper + K anchor |
| -------------------------------------- | ---------- | ---------------- |
| Main (camera-angle, per channel)       | 3.6        | 3.3              |
| Previous (all-directions, per channel) | 4.4        | 4.2              |
| Alt (one value per filament)           | 6.1        | 5.4              |

The main model passes the pass mark of 5. Per channel wins; Teal settles it (dE 2.2 vs 13.0). Worst: Navy 11.6 and Forest 9.5, the two 5% black mixes. Both print as neutral dark, where the model predicts blue and slightly blue-green. Next worst: Pink 7.9 (less saturated than predicted) and Peach 6.2.

The close-up photo from slightly above (IMG_2775) can't be normalized: the faces sit in shadow compared with the paper, and the W nub is cut off.
