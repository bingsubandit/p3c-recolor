# P3C test prints: measurements ledger

Collected from stored files only. No photo was re-measured and no value was invented. Machine-readable version: `measurements.json` in this folder.

Conventions:

- `srgb` = raw median sRGB (0-255) of a patch as stored.
- `lin` = linear RGB. `lab` = CIELAB (D65). Lab is derived from linear RGB with the project formula, except the calibration check and quick black rows, whose Lab is stored (val/results.json and joint/engine.py).
- ΔE is ΔE00. For the calibration check it is measured Lab vs the legend's face prediction. For the wedge it is the ΔE between the over-white and over-black halves of a tile (measured). Blank means no measured-vs-predicted pair is stored.
- "notes" = a number that appears only in the memory notes (`/tmp/claude/memory/team/silo/`), not in a data file.

## 1. P3C model test print. Date: 2026-12-01 (file 16:50)

- Files: `P3C model test print.3mf`; `P3C model test print - legend.md`
- Photos: IMG_2751 (overhead, the only photo used for normalized values); per-row close-ups IMG_2748 (row 1), IMG_2744 (row 2), IMG_2749 (row 3), raw sRGB only
- Normalization: IMG_2751: raw sRGB medians (samples.json); lin/Lab derived with photofit.py norm() (white nub x0.85 in the same row: r1_5, r2_13, r3_13). Per-row photos: raw sRGB only.
- Sources: `project/test-prints/P3C model test print - legend.md`; `/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/samples.json`; `/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/samples2.json`; `/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/photofit.py (norm, items)`

The per-row photo reads 0,0,0 for the K nub (row 1 #4), so that value is clipped and unusable. No predictions are stored per swatch for this print. Fit residuals in /tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/models/res2/_.json (train field) are in-sample refits and are not copied. Notes: model test 2, CV median dE on mixes sim per-channel 6.5; Y+K 2/5/10% L_ 34/36/31 (notes).

| #   | Row            | Recipe                    | IMG_2751 sRGB | IMG_2751 Lab (derived) | Per-row photo sRGB (IMG_2748/2744/2749) | Predicted | ΔE  |
| --- | -------------- | ------------------------- | ------------- | ---------------------- | --------------------------------------- | --------- | --- |
| 1   | Row 1 (back)   | C                         | 43,102,142    | 60.2 -1.1 -45.6        | 29,118,183                              |           |     |
| 2   | Row 1 (back)   | M                         | 142,47,79     | 50.2 55.9 -4.4         | 117,34,96                               |           |     |
| 3   | Row 1 (back)   | Y                         | 170,143,42    | 83.8 -3.4 68.2         | 163,144,4                               |           |     |
| 4   | Row 1 (back)   | K                         | 26,25,24      | 16.7 0.7 -2.1          | 0,0,0                                   |           |     |
| 5   | Row 1 (back)   | W                         | 169,164,150   | 93.9 0.0 -0.0          | 144,157,171                             |           |     |
| 6   | Row 1 (back)   | C wall over white core    | 70,132,154    | 74.2 -12.5 -33.6       | 35,107,145                              |           |     |
| 7   | Row 1 (back)   | C wall over black core    | 46,68,81      | 41.8 -3.3 -20.3        | 7,39,62                                 |           |     |
| 8   | Row 1 (back)   | M wall over white core    | 155,62,103    | 57.6 56.6 -14.6        | 99,28,79                                |           |     |
| 9   | Row 1 (back)   | M wall over black core    | 80,48,69      | 37.3 24.6 -15.6        | 38,17,48                                |           |     |
| 10  | Row 1 (back)   | Y wall over white core    | 173,158,46    | 89.7 -12.0 71.8        | 123,122,16                              |           |     |
| 11  | Row 1 (back)   | Y wall over black core    | 83.5,87,36    | 51.8 -13.6 34.4        | 90,101,96.5                             |           |     |
| 12  | Row 1 (back)   | W wall over black core    | 132,135,135   | 79.1 0.2 -10.1         | 110,129.5,152                           |           |     |
| 13  | Row 1 (back)   | Y 2 walls over black core | 131,128,35    | 73.6 -15.9 60.5        | 127,146,167                             |           |     |
| 14  | Row 2 (middle) | Y+K 2%K                   | 60,59,30      | 33.8 -5.4 18.6         | 162,178,190.5                           |           |     |
| 15  | Row 2 (middle) | Y+K 5%K                   | 67,63,31      | 36.2 -4.2 21.1         | 137,148,149                             |           |     |
| 16  | Row 2 (middle) | Y+K 10%K                  | 56,54,30      | 31.2 -3.9 15.2         | 116,126,100                             |           |     |
| 17  | Row 2 (middle) | Y+K 20%K                  | 36,37,26      | 21.5 -2.8 5.2          | 52.5,62,57                              |           |     |
| 18  | Row 2 (middle) | Y+K 33%K                  | 28,30,27      | 17.4 -0.9 -1.7         | 40,49,50                                |           |     |
| 19  | Row 2 (middle) | Y+K 50%K                  | 27.5,27.5,27  | 16.3 1.1 -3.5          | 27,35,41                                |           |     |
| 20  | Row 2 (middle) | K+W 5%K                   | 108,111,116   | 62.0 3.3 -13.7         | 141,163,194                             |           |     |
| 21  | Row 2 (middle) | K+W 10%K                  | 102,106,109   | 59.3 2.2 -12.1         | 133,155,188                             |           |     |
| 22  | Row 2 (middle) | K+W 20%K                  | 75,77,81      | 44.5 2.8 -10.9         | 92,111,141                              |           |     |
| 23  | Row 2 (middle) | K+W 33%K                  | 62,65,68      | 37.9 1.7 -9.6          | 62,79,105                               |           |     |
| 24  | Row 2 (middle) | K+W 50%K                  | 50,51,55      | 30.3 2.8 -9.2          | 33,47,70                                |           |     |
| 25  | Row 2 (middle) | C+M+Y equal               | 86,76,49      | 44.1 0.3 16.5          | 56.5,57,35                              |           |     |
| 26  | Row 2 (middle) | W reference               | 181,179,160   | 93.9 0.0 -0.0          | 183,198,213                             |           |     |
| 27  | Row 3 (front)  | C+Y 25/75                 | 98,131,35     | 69.0 -34.9 54.2        | 83,124,8                                |           |     |
| 28  | Row 3 (front)  | C+Y 50/50                 | 80,126,39     | 65.7 -40.0 47.6        | 57,113,22                               |           |     |
| 29  | Row 3 (front)  | C+Y 75/25                 | 64,119,52     | 62.0 -40.3 33.1        | 28,97,35                                |           |     |
| 30  | Row 3 (front)  | C+M 25/75                 | 86,53,90      | 40.1 31.2 -32.2        | 43,23,80                                |           |     |
| 31  | Row 3 (front)  | C+M 50/50                 | 69,59,102     | 40.8 25.0 -42.3        | 23,28,82                                |           |     |
| 32  | Row 3 (front)  | C+M 75/25                 | 54,66,113     | 42.9 19.9 -49.1        | 2,32.5,87                               |           |     |
| 33  | Row 3 (front)  | M+Y 25/75                 | 161.5,86,37   | 61.0 32.9 46.5         | 106,43,1                                |           |     |
| 34  | Row 3 (front)  | M+Y 50/50                 | 153,65,37     | 53.5 43.1 37.7         | 98,23,2                                 |           |     |
| 35  | Row 3 (front)  | M+Y 75/25                 | 146,56,45     | 50.0 46.3 25.9         | 87,13,7                                 |           |     |
| 36  | Row 3 (front)  | C+W 50/50                 | 87,130,149    | 71.9 -4.4 -34.7        | 29,92,124                               |           |     |
| 37  | Row 3 (front)  | M+W 50/50                 | 150,82,111.5  | 60.4 42.8 -19.4        | 93,48,87                                |           |     |
| 38  | Row 3 (front)  | Y+W 50/50                 | 174,153,53    | 84.9 -6.7 61.8         | 121,123,69                              |           |     |
| 39  | Row 3 (front)  | W reference               | 176,171,148   | 93.9 0.0 -0.0          | 132,149,160                             |           |     |

Row numbers follow the legend (nub order left to right). Row 1 is the back, row 3 the front. Predictions and ΔE are not stored for this print.

## 2. P3C low-dose test (full, default and lowretract). Date: 2026-12-01 (file 21:00)

- Files: `P3C low-dose test - default.3mf`; `P3C low-dose test - lowretract.3mf`; `P3C low-dose test - legend.md`
- Photos: none recorded in stored data or notes
- Normalization: n/a
- Sources: `project/test-prints/P3C low-dose test - legend.md`

Both files: 39 nubs (3 rows x 13). Nothing stored per swatch, and the notes do not record a photo result for these full files.

| #   | Row            | Recipe      | Measured (default) | Measured (lowretract) | Notes |
| --- | -------------- | ----------- | ------------------ | --------------------- | ----- |
| 1   | Row 1 (back)   | Y+K 2%K     | not stored         | not stored            | none  |
| 2   | Row 1 (back)   | Y+K 5%K     | not stored         | not stored            | none  |
| 3   | Row 1 (back)   | Y+K 10%K    | not stored         | not stored            | none  |
| 4   | Row 1 (back)   | Y+K 20%K    | not stored         | not stored            | none  |
| 5   | Row 1 (back)   | W+K 2%K     | not stored         | not stored            | none  |
| 6   | Row 1 (back)   | W+K 5%K     | not stored         | not stored            | none  |
| 7   | Row 1 (back)   | W+K 10%K    | not stored         | not stored            | none  |
| 8   | Row 1 (back)   | W+K 20%K    | not stored         | not stored            | none  |
| 9   | Row 1 (back)   | C           | not stored         | not stored            | none  |
| 10  | Row 1 (back)   | M           | not stored         | not stored            | none  |
| 11  | Row 1 (back)   | Y           | not stored         | not stored            | none  |
| 12  | Row 1 (back)   | K           | not stored         | not stored            | none  |
| 13  | Row 1 (back)   | W           | not stored         | not stored            | none  |
| 14  | Row 2 (middle) | W+M 2%M     | not stored         | not stored            | none  |
| 15  | Row 2 (middle) | W+M 5%M     | not stored         | not stored            | none  |
| 16  | Row 2 (middle) | W+M 10%M    | not stored         | not stored            | none  |
| 17  | Row 2 (middle) | W+M 20%M    | not stored         | not stored            | none  |
| 18  | Row 2 (middle) | W+C 2%C     | not stored         | not stored            | none  |
| 19  | Row 2 (middle) | W+C 5%C     | not stored         | not stored            | none  |
| 20  | Row 2 (middle) | W+C 10%C    | not stored         | not stored            | none  |
| 21  | Row 2 (middle) | W+C 20%C    | not stored         | not stored            | none  |
| 22  | Row 2 (middle) | Y+C 2%C     | not stored         | not stored            | none  |
| 23  | Row 2 (middle) | Y+C 5%C     | not stored         | not stored            | none  |
| 24  | Row 2 (middle) | Y+C 10%C    | not stored         | not stored            | none  |
| 25  | Row 2 (middle) | Y+C 20%C    | not stored         | not stored            | none  |
| 26  | Row 2 (middle) | W reference | not stored         | not stored            | none  |
| 27  | Row 3 (front)  | C+M 2%M     | not stored         | not stored            | none  |
| 28  | Row 3 (front)  | C+M 5%M     | not stored         | not stored            | none  |
| 29  | Row 3 (front)  | C+M 10%M    | not stored         | not stored            | none  |
| 30  | Row 3 (front)  | C+M 20%M    | not stored         | not stored            | none  |
| 31  | Row 3 (front)  | C           | not stored         | not stored            | none  |
| 32  | Row 3 (front)  | M           | not stored         | not stored            | none  |
| 33  | Row 3 (front)  | Y           | not stored         | not stored            | none  |
| 34  | Row 3 (front)  | K           | not stored         | not stored            | none  |
| 35  | Row 3 (front)  | W           | not stored         | not stored            | none  |
| 36  | Row 3 (front)  | W           | not stored         | not stored            | none  |
| 37  | Row 3 (front)  | Y           | not stored         | not stored            | none  |
| 38  | Row 3 (front)  | W           | not stored         | not stored            | none  |
| 39  | Row 3 (front)  | Y           | not stored         | not stored            | none  |

## 3. P3C quick low-dose test (default and lowretract). Date: 2026-12-01 (files 21:04 / 21:07)

- Files: `P3C quick low-dose test - default.3mf`; `P3C quick low-dose test - lowretract.3mf`; `P3C quick low-dose test - legend.md`
- Photos: default: IMG_2752/IMG_2753 lamp photos (per notes). lowretract: IMG_2758 top-down (per notes)
- Normalization: lamp: normalized to the baseplate per nub (/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/lamp/fitd2.py). Printed values were not saved to a file.
- Sources: `project/test-prints/P3C quick low-dose test - legend.md`; `/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/lamp/fitd2.py (script, output not stored)`; `notes: /tmp/claude/memory/team/silo/full-spectrum-project.md`

Per-swatch L* values exist only as stdout of lamp/fitd2.py (not saved) and as ranges in the notes.

| #   | Recipe   | Measured          | lowretract note                                                                 | default note                                                                                                         |
| --- | -------- | ----------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| 1   | Y+K 2%K  | stored: no; notes | top-down IMG_2758 (notes): Y+K 2%/5% dE 10/6.5 vs default, 10/20% little change | lamp photo IMG_2752 (presumed c37f041d upload): L* about 9-14 across Y+K 2/5/10%, 2% slightly darker than 5% (notes) |
| 2   | Y+K 5%K  | stored: no; notes | top-down IMG_2758 (notes): Y+K 2%/5% dE 10/6.5 vs default, 10/20% little change | lamp photo: 5 vs 10% dE 1.5-2.5 (notes)                                                                              |
| 3   | Y+K 10%K | stored: no; notes | top-down IMG_2758 (notes): Y+K 2%/5% dE 10/6.5 vs default, 10/20% little change | lamp photo: 5 vs 10% dE 1.5-2.5 (notes)                                                                              |
| 4   | Y+K 20%K | stored: no; notes | top-down IMG_2758 (notes): Y+K 2%/5% dE 10/6.5 vs default, 10/20% little change | no per-swatch note                                                                                                   |
| 5   | W+M 2%M  | stored: no; notes | top-down IMG_2758 (notes): W+M control dE<=3                                    | lamp photo: 2 vs 5% dE 1-2, looked identical by eye (notes)                                                          |
| 6   | W+M 5%M  | stored: no; notes | top-down IMG_2758 (notes): W+M control dE<=3                                    | lamp photo: 5/10/20% clearly distinct, dE 6-8.5 (notes)                                                              |
| 7   | W+M 10%M | stored: no; notes | top-down IMG_2758 (notes): W+M control dE<=3                                    | lamp photo: 5/10/20% clearly distinct, dE 6-8.5 (notes)                                                              |
| 8   | W+M 20%M | stored: no; notes | top-down IMG_2758 (notes): W+M control dE<=3                                    | lamp photo: 5/10/20% clearly distinct, dE 6-8.5 (notes)                                                              |
| 9   | Y        | stored: no; notes | no per-swatch note                                                              | no per-swatch note                                                                                                   |
| 10  | K        | stored: no; notes | no per-swatch note                                                              | no per-swatch note                                                                                                   |
| 11  | W        | stored: no; notes | no per-swatch note                                                              | no per-swatch note                                                                                                   |
| 12  | M        | stored: no; notes | no per-swatch note                                                              | no per-swatch note                                                                                                   |
| 13  | W        | stored: no; notes | no per-swatch note                                                              | no per-swatch note                                                                                                   |

## 4. P3C quick slot-order tests (swapped and normal-order control). Date: 2026-12-01 (files 22:45)

- Files: `P3C quick slot-order test.3mf (slots K,Y,M,C,W)`; `P3C quick slot-order control (normal order).3mf`; `P3C quick slot-order test - legend.md`
- Photos: IMG_2759-IMG_2763 (per notes; no photo IDs in the upload manifest)
- Normalization: n/a
- Sources: `project/test-prints/P3C quick slot-order test - legend.md`; `notes: /tmp/claude/memory/team/silo/full-spectrum-project.md`

The control file is presumed to have the same nub list as the swapped file (the legend describes the swapped file; the interior legend uses the control strip as its hollow references). No per-swatch numbers are stored. The notes give only the dE 3-10 range.

| #   | Recipe   | Measured   | Swapped (note)                                                                                                                | Control (note)                                                |
| --- | -------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| 1   | Y+K 2%K  | not stored | swapped vs control (notes): Y+K slightly lighter and yellower, dE 3-10, mostly on roofs and top-down; ~none on vertical faces | control strip: the hollow reference for interior test (notes) |
| 2   | Y+K 5%K  | not stored | swapped vs control (notes): Y+K slightly lighter and yellower, dE 3-10, mostly on roofs and top-down; ~none on vertical faces | control strip: the hollow reference for interior test (notes) |
| 3   | Y+K 10%K | not stored | swapped vs control (notes): Y+K slightly lighter and yellower, dE 3-10, mostly on roofs and top-down; ~none on vertical faces | control strip: the hollow reference for interior test (notes) |
| 4   | Y+K 20%K | not stored | swapped vs control (notes): Y+K slightly lighter and yellower, dE 3-10, mostly on roofs and top-down; ~none on vertical faces | control strip: the hollow reference for interior test (notes) |
| 5   | Y        | not stored | no per-swatch numbers                                                                                                         | control strip: the hollow reference for interior test (notes) |
| 6   | K        | not stored | no per-swatch numbers                                                                                                         | control strip: the hollow reference for interior test (notes) |
| 7   | W        | not stored | no per-swatch numbers                                                                                                         | control strip: the hollow reference for interior test (notes) |

## 5. P3C calibration check (11 unseen mixes plus K and W references). Date: 2026-12-02 (file 05:49; legend 17:55)

- Files: `P3C calibration check.3mf`; `P3C calibration check - legend.md`
- Photos: two uploads, hash IDs 36f2a2e2 and 72ee7a28; the legend results cite IMG_2774 (whole strip, side photo) and IMG_2775 (close-up). The upload manifest does not give the mapping.
- Normalization: val/measure.py, linear RGB: W only = divide by the W nub x0.9; W+K = linear map that sends the K nub to the K base and the W nub to the W base. Paper-normalized medians behind the legend pass figures (paper only 3.6, paper+K 3.3) are not stored per nub.
- Sources: `project/test-prints/P3C calibration check - legend.md (predictions, results section)`; `/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/val/results.json (measured Lab, dE arrays)`; `/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/val/measure.py (normalization, prev predictions)`; `/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/val_cone.json, /tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/val_single.json (copies of face and alt predictions)`

Stored dE medians (vs legend face prediction): 36f2a2e2|W only 11.38, 36f2a2e2|W+K 11.01, 72ee7a28|W only 6.24, 72ee7a28|W+K 5.71. These do not match the legend pass figures (3.3 to 3.6). The per-nub values in val/results.json use the W-nub normalization, which is a different method from the paper normalization in the legend. The per-nub paper-normalized values (neutralK.py) are not saved. K reference L 17.6 vs 16.7 (legend). W nub unusable (cut off at frame edge, legend).

| #   | Mix               | Pred face L a b | Pred roof    | Pred alt face | Meas Lab, upload 36f2a2e2 (W+K)    | ΔE face | Meas Lab, upload 72ee7a28 (W+K) | ΔE face |
| --- | ----------------- | --------------- | ------------ | ------------- | ---------------------------------- | ------- | ------------------------------- | ------- |
| 1   | Sky C25 W75       | 80, -15, -16    | 81, -13, -15 | 82, -5, -17   | 98.2 -9.1 -29.3                    | 14.15   | 74.1 -9.2 -16.5                 | 6.19    |
| 2   | Pink M20 W80      | 69, 38, -18     | 71, 30, -17  | 78, 23, -7    | 90.2 35.6 -20.6                    | 14.84   | 65.1 32.8 -8.8                  | 5.71    |
| 3   | Orange M30 Y70    | 59, 33, 40      | 61, 27, 44   | 63, 32, 42    | 71.4 42.5 61.0                     | 12.12   | 59.0 46.4 48.4                  | 4.97    |
| 4   | Leaf C35 Y65      | 68, -37, 48     | 71, -38, 54  | 68, -32, 43   | 81.4 -44.1 66.1                    | 11.01   | 63.8 -36.0 52.6                 | 3.92    |
| 5   | Purple C40 M60    | 39, 25, -37     | 38, 28, -40  | 42, 23, -28   | 48.9 35.0 -47.9                    | 10.13   | 34.6 21.9 -27.9                 | 5.61    |
| 6   | Brown C15 M35 Y50 | 50, 10, 27      | 52, 10, 32   | 54, 11, 23    | 61.1 14.1 30.7                     | 10.84   | 42.2 15.9 24.5                  | 9.23    |
| 7   | Olive C20 M10 Y70 | 58, -10, 36     | 62, -12, 43  | 62, -13, 39   | 72.9 -9.1 47.9                     | 13.02   | 52.4 -5.4 40.2                  | 6.56    |
| 8   | Navy C85 M10 K5   | 27, 3, -22      | 22, 6, -21   | 19, -6, -4    | 31.2 0.3 -13.2                     | 5.92    | 22.9 0.0 -7.0                   | 9.72    |
| 9   | Forest C55 Y40 K5 | 30, -3, -2      | 23, -2, -3   | 23, -7, 3     | 35.9 -9.1 3.8                      | 9.42    | 25.6 -5.1 3.7                   | 6.58    |
| 10  | Peach M10 Y30 W60 | 70, 20, 43      | 73, 12, 32   | 79, 11, 26    | 89.8 14.1 45.2                     | 14.42   | 72.4 19.9 38.9                  | 2.5     |
| 11  | Teal C80 Y20      | 60, -41, 30     | 60, -41, 38  | 57, -29, 6    | 69.2 -46.8 34.2                    | 7.89    | 61.4 -42.4 33.3                 | 1.73    |
| 12  | K reference K100  | -               | -            | -             | not stored (K ref L 17.6 in notes) |         |                                 |         |
| 13  | W reference W100  | -               | -            | -             | not usable (W cut off)             |         |                                 |         |

Stored ΔE00 vs the alt-model and previous-model predictions, and the W-only normalization, are in `measurements.json`.

## 6. P3C quick black with C and M. Date: 2026-12-02 (file 01:23)

- Files: `P3C quick black with C and M.3mf`; `P3C quick black with C and M - legend.md`
- Photos: IMG_2768 front view (corrected unfiltered re-export); the first filtered export is superseded
- Normalization: paper-normalized Lab (per joint/engine.py comment)
- Sources: `/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/joint/engine.py (BLK_LAB)`; `project/test-prints/P3C quick black with C and M - legend.md`; `notes: /tmp/claude/memory/team/silo/calibration-photo-protocol.md`

Predictions exist only for 20% and 50% (L* only). Notes: Y+K 20/50% predicted 36/28, measured about 21/16 (print-1 Y+K, not in this print).

| #   | Recipe   | Measured Lab (corrected re-export) | Predicted L* (legend) | Notes                                           |
| --- | -------- | ---------------------------------- | --------------------- | ----------------------------------------------- |
| 1   | C+K 5%K  | 19.0 -3.0 -5.2                     | none recorded         | first filtered pass L* 8.9 (notes, superseded)  |
| 2   | C+K 20%K | 18.6 -1.3 -2.7                     | 26                    | first filtered pass L* 7.4 (notes, superseded)  |
| 3   | C+K 50%K | 13.3 -1.0 -0.5                     | 19                    | first filtered pass L* 3.3 (notes, superseded)  |
| 4   | M+K 5%K  | 23.5 7.3 -4.1                      | none recorded         | first filtered pass L* 12.5 (notes, superseded) |
| 5   | M+K 20%K | 19.6 3.1 -1.1                      | 25                    | first filtered pass L* 7.8 (notes, superseded)  |
| 6   | M+K 50%K | 8.8 -0.3 1.1                       | 21                    | first filtered pass L* 0.6 (notes, superseded)  |

## 7. P3C quick interior test. Date: 2026-12-02 (file 00:37)

- Files: `P3C quick interior test.3mf`; `P3C quick interior test - legend.md`
- Photos: visual assessment only (Maia, notes)
- Normalization: n/a
- Sources: `project/test-prints/P3C quick interior test - legend.md`; `notes: full-spectrum-project.md`

Result by eye: the interior prediction failed. No numbers are stored for this print.

| #   | Recipe                                               | Measured    | Outcome (notes)                                                                                                                           |
| --- | ---------------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Y+K 5%K, solid (100% infill in same mix)             | by eye only | looks the same as white interior and fin front-lit (Maia, by eye); pred: nub 1 same or slightly darker than Y+K 5% hollow (control strip) |
| 2   | Y+K 5%K, white interior (3 walls, 100% white infill) | by eye only | same as solid front-lit (by eye); differs only when backlit; pred: nub 2 clearly lighter and yellower than Y+K 5% hollow (failed)         |
| 3   | Y+K 5%K, thin fin 1.2 mm solid mix                   | by eye only | same as solid front-lit (by eye); no prediction recorded for nub 3                                                                        |
| 4   | W+K 10%K, hollow                                     | by eye only | same as fin (by eye); pred: nubs 4 and 5 look almost the same                                                                             |
| 5   | W+K 10%K, thin fin                                   | by eye only | same as hollow (by eye); pred: nubs 4 and 5 look almost the same                                                                          |
| 6   | Y, white interior                                    | by eye only | same as plain Y hollow (by eye, notes); pred: nub 6 brighter yellow than Y hollow (failed)                                                |

## 8. P3C translucent black test. Date: 2026-12-02 (file 23:05)

- Files: `P3C translucent black test.3mf`; `project/calibration/P3C translucent black test - legend.md`
- Photos: none recorded
- Normalization: n/a
- Sources: `project/calibration/P3C translucent black test - legend.md`

No photo result is recorded for this print. The "predicted hex" column is the prediction for OPAQUE black, per the legend.

| #   | Row, col     | Recipe               | Filament slot  | Predicted hex (opaque black) | Measured     |
| --- | ------------ | -------------------- | -------------- | ---------------------------- | ------------ |
| 1   | Row 1 col 1  | K 100%               | 4              | #252B30                      | not recorded |
| 2   | Row 1 col 2  | K 5% · W 95%         | 6 (mix K+W)    | #7777A3                      | not recorded |
| 3   | Row 1 col 3  | K 10% · W 90%        | 7 (mix K+W)    | #64728B                      | not recorded |
| 4   | Row 1 col 4  | K 20% · W 80%        | 8 (mix K+W)    | #586378                      | not recorded |
| 5   | Row 1 col 5  | K 35% · W 65%        | 9 (mix K+W)    | #4C5E65                      | not recorded |
| 6   | Row 1 col 6  | K 50% · W 50%        | 10 (mix K+W)   | #3C4558                      | not recorded |
| 7   | Row 1 col 7  | C 85% · M 10% · K 5% | 11 (mix C+M+K) | #2E4163                      | not recorded |
| 8   | Row 1 col 8  | C 55% · Y 40% · K 5% | 12 (mix C+Y+K) | #41494B                      | not recorded |
| 9   | Row 1 col 9  | C 100%               | 1              | #3E92DF                      | not recorded |
| 10  | Row 1 col 10 | M 100%               | 2              | #B64B86                      | not recorded |
| 11  | Row 1 col 11 | Y 100%               | 3              | #E8D14C                      | not recorded |
| 12  | Row 1 col 12 | C 95% · K 5%         | 13 (mix C+K)   | #2D4769                      | not recorded |
| 13  | Row 1 col 13 | W 100%               | 5              | #ECE8ED                      | not recorded |
| 14  | Row 2 col 1  | C 90% · K 10%        | 14 (mix C+K)   | #2D3C59                      | not recorded |
| 15  | Row 2 col 2  | C 80% · K 20%        | 15 (mix C+K)   | #26353C                      | not recorded |
| 16  | Row 2 col 3  | C 65% · K 35%        | 16 (mix C+K)   | #252B30                      | not recorded |
| 17  | Row 2 col 4  | M 95% · K 5%         | 17 (mix M+K)   | #3D4052                      | not recorded |
| 18  | Row 2 col 5  | M 90% · K 10%        | 18 (mix M+K)   | #343C46                      | not recorded |
| 19  | Row 2 col 6  | M 80% · K 20%        | 19 (mix M+K)   | #2A313A                      | not recorded |
| 20  | Row 2 col 7  | M 65% · K 35%        | 20 (mix M+K)   | #252B30                      | not recorded |
| 21  | Row 2 col 8  | Y 95% · K 5%         | 21 (mix Y+K)   | #565A49                      | not recorded |
| 22  | Row 2 col 9  | Y 90% · K 10%        | 22 (mix Y+K)   | #444944                      | not recorded |
| 23  | Row 2 col 10 | Y 80% · K 20%        | 23 (mix Y+K)   | #3A3C3E                      | not recorded |
| 24  | Row 2 col 11 | Y 65% · K 35%        | 24 (mix Y+K)   | #252B30                      | not recorded |
| 25  | Row 2 col 12 | W 100%               | 5              | #ECE8ED                      | not recorded |

## 9. P3C sub-layer thickness test. Date: 2026-12-02 (file 23:58)

- Files: `project/calibration/P3C sublayer thickness test.3mf`; `project/calibration/P3C sublayer thickness test.md`
- Photos: IMG_2784 (per notes)
- Normalization: n/a
- Sources: `/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/sublayer/layout.json (nub names and positions)`; `project/calibration/P3C sublayer thickness test.md`

Per-band numbers are not stored. The memory notes give only the summary: no fading to 0.008 mm, 0.08 band ~3-4 dE more saturated than 0.20, K+W striping from 0.20 mm up.

| #   | Recipe          | Slot   | Measured   | Notes                                                                                             |
| --- | --------------- | ------ | ---------- | ------------------------------------------------------------------------------------------------- |
| 1   | Solo Cyan 0.20  | slot 1 | not stored | reference                                                                                         |
| 2   | C10+W90 0.08    | slot 6 | not stored | 0.08 band ~3-4 dE more saturated than 0.20 (notes); no fading down to 0.008 mm sub-layers (notes) |
| 3   | C10+W90 0.12    | slot 6 | not stored | no fading (notes)                                                                                 |
| 4   | C10+W90 0.16    | slot 6 | not stored | no fading (notes)                                                                                 |
| 5   | C10+W90 0.20    | slot 6 | not stored | no fading (notes)                                                                                 |
| 6   | C10+W90 0.24    | slot 6 | not stored | no fading (notes)                                                                                 |
| 7   | C10+W90 0.28    | slot 6 | not stored | no fading (notes)                                                                                 |
| 8   | Solo White 0.20 | slot 5 | not stored | reference                                                                                         |
| 9   | Solo Black 0.20 | slot 4 | not stored | reference                                                                                         |
| 10  | K10+W90 0.08    | slot 7 | not stored | smooth at 0.08-0.16 mm, horizontal striping at 0.20 mm and up (notes)                             |
| 11  | K10+W90 0.12    | slot 7 | not stored | smooth at 0.08-0.16 mm, horizontal striping at 0.20 mm and up (notes)                             |
| 12  | K10+W90 0.16    | slot 7 | not stored | smooth at 0.08-0.16 mm, horizontal striping at 0.20 mm and up (notes)                             |
| 13  | K10+W90 0.20    | slot 7 | not stored | smooth at 0.08-0.16 mm, horizontal striping at 0.20 mm and up (notes)                             |
| 14  | K10+W90 0.24    | slot 7 | not stored | smooth at 0.08-0.16 mm, horizontal striping at 0.20 mm and up (notes)                             |
| 15  | K10+W90 0.28    | slot 7 | not stored | smooth at 0.08-0.16 mm, horizontal striping at 0.20 mm and up (notes)                             |
| 16  | Solo White 0.20 | slot 5 | not stored | reference                                                                                         |

## 10. P3C top-down translucency wedge. Date: 2026-12-03 (file 01:00)

- Files: `project/calibration/P3C top-down translucency wedge.3mf`; `project/calibration/P3C top-down translucency wedge.md`
- Photos: 3 top-down photos: p1, p2, p3 in /tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/wedgephoto/ (presumed IMG_2785, IMG_2786, IMG_2787 in that order; notes list IMG_2785-2787, no mapping recorded)
- Normalization: linear RGB per half, median of 10th-50th luminance percentile pixels in each box (p30). No paper normalization. Quad run (median) is in p1-p3_res.json.
- Sources: `/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/joint/wedge_lin.json`; `project/calibration/wedge-results/res2_p30.json`; `project/calibration/wedge-results/p*_res.json, summary.json`; `project/calibration/wedge-results/README.md`

The dE column is the ΔE00 between over-white and over-black halves (measured). The model predicted the same quantity at 0.2/0.4/0.6 mm (and 1.0 mm, which is not a tile). Black hides at 0.2 mm; magnitude of model error reported in the wedge README.

| Filament | Tile                  | ΔE halves, p30 mean ± sd (p1/p2/p3) | per photo p1 / p2 / p3 | ΔE halves, quad median (mean) | Model ΔE (pre-registered) |
| -------- | --------------------- | ----------------------------------- | ---------------------- | ----------------------------- | ------------------------- |
| Cyan     | bare base (reference) | 68.6 ± 6.5                          | 61.2 / 73.6 / 71       | -                             |                           |
| Cyan     | 0.2 mm                | 48.8 ± 6.1                          | 43.3 / 55.3 / 47.9     | 46.4                          | 40                        |
| Cyan     | 0.4 mm                | 33.2 ± 1.7                          | 31.9 / 35.1 / 32.6     | 33.1                          | 25                        |
| Cyan     | 0.6 mm                | 23.3 ± 4                            | 18.9 / 26.5 / 24.6     | 24                            | 16                        |
| Cyan     | 0.8 mm                | 17.4 ± 1.2                          | 17.9 / 18.2 / 16       | 16.3                          |                           |
| Cyan     | 1.2 mm                | 7.1 ± 1.8                           | 5 / 8.3 / 7.9          | 7.9                           |                           |
| Cyan     | 1.6 mm                | 5.3 ± 2.2                           | 3.5 / 4.6 / 7.8        | 5.3                           |                           |
| Magenta  | bare base (reference) | 71.6 ± 6.6                          | 64.3 / 73.2 / 77.2     | -                             |                           |
| Magenta  | 0.2 mm                | 38.9 ± 0.3                          | 38.6 / 38.9 / 39.1     | 36.3                          | 62                        |
| Magenta  | 0.4 mm                | 21.9 ± 2.6                          | 21.3 / 19.7 / 24.8     | 22.7                          | 46                        |
| Magenta  | 0.6 mm                | 17.5 ± 0.9                          | 16.5 / 17.8 / 18.1     | 16.5                          | 35                        |
| Magenta  | 0.8 mm                | 11.6 ± 0.6                          | 11.4 / 11.1 / 12.3     | 12.1                          |                           |
| Magenta  | 1.2 mm                | 7 ± 0.4                             | 6.7 / 6.8 / 7.4        | 7.1                           |                           |
| Magenta  | 1.6 mm                | 4.6 ± 0.5                           | 5.1 / 4.4 / 4.2        | 4.3                           |                           |
| Yellow   | bare base (reference) | 69.9 ± 1.9                          | 67.8 / 70.8 / 71.2     | -                             |                           |
| Yellow   | 0.2 mm                | 58.2 ± 3.7                          | 54.2 / 61.5 / 58.8     | 46.7                          | 54                        |
| Yellow   | 0.4 mm                | 40.8 ± 3.5                          | 37.8 / 40 / 44.6       | 36.9                          | 34                        |
| Yellow   | 0.6 mm                | 32.8 ± 1.7                          | 31 / 33.3 / 34.2       | 28.6                          | 25                        |
| Yellow   | 0.8 mm                | 24.4 ± 3.1                          | 22.1 / 23.1 / 27.9     | 23.9                          |                           |
| Yellow   | 1.2 mm                | 18.2 ± 3.2                          | 16.1 / 16.6 / 21.9     | 16                            |                           |
| Yellow   | 1.6 mm                | 11.7 ± 2.1                          | 9.4 / 12.5 / 13.3      | 10.7                          |                           |
| White    | bare base (reference) | 67.3 ± 5.7                          | 67.7 / 61.4 / 72.7     | -                             |                           |
| White    | 0.2 mm                | 30.8 ± 2                            | 31 / 28.8 / 32.7       | 26.1                          | 31                        |
| White    | 0.4 mm                | 17 ± 2.9                            | 19 / 13.7 / 18.4       | 16.7                          | 20                        |
| White    | 0.6 mm                | 11.5 ± 0.8                          | 11.3 / 10.8 / 12.3     | 11                            | 15                        |
| White    | 0.8 mm                | 9.4 ± 1                             | 9.2 / 8.5 / 10.5       | 9.1                           |                           |
| White    | 1.2 mm                | 6.1 ± 0.8                           | 6 / 5.4 / 7            | 5.9                           |                           |
| White    | 1.6 mm                | 4.2 ± 0.4                           | 3.9 / 4.1 / 4.7        | 4.1                           |                           |
| Black    | bare base (reference) | 75.3 ± 7.9                          | 66.7 / 77.1 / 82.1     | -                             |                           |
| Black    | 0.2 mm                | 0.4 ± 0.3                           | 0.8 / 0.3 / 0.2        | 0.9                           | 0.4                       |
| Black    | 0.4 mm                | 2.1 ± 0.7                           | 2.8 / 1.4 / 2.1        | 2.7                           |                           |
| Black    | 0.6 mm                | 0.8 ± 0.7                           | 0.6 / 1.6 / 0.3        | 0.8                           |                           |
| Black    | 0.8 mm                | 1.2 ± 0.7                           | 1 / 0.6 / 2            | 1.5                           |                           |
| Black    | 1.2 mm                | 0.7 ± 0.4                           | 0.7 / 0.4 / 1.1        | 1                             |                           |
| Black    | 1.6 mm                | 1 ± 0.5                             | 0.4 / 1.3 / 1.3        | 1.7                           |                           |

Model predicted 0.2/0.4/0.6 mm only; the 1.0 mm column in the legend has no matching tile. Full linear RGB per half per photo is in `measurements.json`.

## 11. P3C translucent black test v2 (SUNLU Transparent Mist Black in slot 4). Date: 2026-12-03

- Files: `project/calibration/P3C translucent black test v2 - legend.md` (generator `calibration/generators/tk2_make.py`)
- Photos (originals with EXIF, byte-identical to the display copies): row B top-down IMG_2793 (0ee92a49), row B ~45 deg IMG_2792 (584a6502), row B side IMG_2791 (33414bf0), row A top-down IMG_2790 (e593bd78), row A ~45 deg IMG_2789 (733404fe), row A side IMG_2788 (c387d498); sharp wedge IMG_2796 (bd07b46f), IMG_2797 (1d759c05), IMG_2798 (54aebdd8). Blurry wedge IMG_2794 (cf7c8e04) and IMG_2795 (af99363e): unusable, not measured. Hearth ids in `scripts/tk2_measure.py` / `tk2_wedge.py`.
- Row A is rotated 180 deg in every photo. Photo order left to right (verified from the image content): C+K35, C+K20, C+K10, C+K5 (4 blue nubs), K50+W, K35+W, K20+W, K10+W, K5+W (5 greys, darkest to lightest), then two dark nubs, then W. The left dark nub is opaque and dark: K solid (12 walls); the right one is see-through and silvery: K 3 walls. Row B is in legend order (M+K5..35, Y+K5..35, Navy, Forest, W). Verified by colour: 4 magentas getting more purple/darker to the right, 4 yellows getting more olive, blue, green, white.
- Method: EXIF-transposed full-resolution photos, hand-placed boxes (overlays in `overlays/tk2_*_overlay.png`; geometry in `scripts/tk2_geom.py`, `tk2_wgeom.py`). Each stat is the mean of the 10th-50th luminance percentile pixels (glare-resistant, because this filament is glossy) and also the median; reported Lab uses the percentile stat unless a column says median. sRGB stat -> linear -> normalization -> Lab (colorlib/mlib formulas, D65).
- Regions: wall = mid-wall box on side and 45 deg photos (both averaged below); slope = cone box on 45 deg photos; flat top = top box on the top-down photos (row B top-down is actually about 35 deg oblique, row A about 25 deg).
- Normalization (primary): lin / lin(white-reference nub, same region type, same photo, same stat) x 0.85, as in the slot-order tests. Alternatives stored in measurements.json for every nub: local white base box x0.85 (box on the base in front of the nub) and local white paper box x0.9. The white nub is far from some nubs, so the lighting gradient across a row is absorbed only by the local base/paper variants; the base and paper are horizontal surfaces and the wall is vertical, so on the wall their absolute level differs (W-nub wall / base: 0.5-0.9, see photo quality). Wedge: paper only (box above the wedge at the same x) x0.9, no W-nub exists there.

### Wall Lab per nub (W-nub normalized, 10-50 pct), average of side and 45 deg photos

| #   | Row          | Nub                | Recipe                                      | side Lab        | 45 deg Lab      | mean Lab        | dE side vs 45 | median-stat mean Lab | mean linear RGB     |
| --- | ------------ | ------------------ | ------------------------------------------- | --------------- | --------------- | --------------- | ------------- | -------------------- | ------------------- |
| 1   | B            | M+K5               | M 95% K 5%                                  | 53.9 61.6 -10.1 | 51.6 57.7 -9.8  | 52.8 59.7 -9.9  | 2.5           | 53.4 59.4 -10.4      | 0.649, 0.070, 0.282 |
| 2   | B            | M+K10              | M 90% K 10%                                 | 53.0 60.5 -10.3 | 50.8 55.5 -10.3 | 51.9 58.0 -10.3 | 2.6           | 52.5 57.6 -11.0      | 0.615, 0.070, 0.275 |
| 3   | B            | M+K20              | M 80% K 20%                                 | 51.9 55.6 -11.4 | 50.5 50.5 -11.7 | 51.2 53.0 -11.6 | 2.1           | 52.0 53.0 -12.4      | 0.553, 0.080, 0.275 |
| 4   | B            | M+K35              | M 65% K 35%                                 | 48.9 47.9 -11.3 | 47.3 45.6 -11.9 | 48.1 46.8 -11.6 | 1.8           | 49.0 47.6 -11.9      | 0.448, 0.078, 0.242 |
| 5   | B            | Y+K5               | Y 95% K 5%                                  | 82.2 -4.7 76.9  | 79.8 -6.1 77.3  | 81.0 -5.4 77.1  | 1.8           | 81.8 -5.2 77.9       | 0.784, 0.583, 0.016 |
| 6   | B            | Y+K10              | Y 90% K 10%                                 | 82.6 -5.7 77.9  | 79.9 -6.9 77.4  | 81.2 -6.3 77.7  | 2.0           | 82.3 -6.2 78.5       | 0.779, 0.590, 0.015 |
| 7   | B            | Y+K20              | Y 80% K 20%                                 | 79.0 -7.4 70.8  | 76.4 -9.3 72.0  | 77.7 -8.4 71.4  | 2.1           | 78.8 -8.3 72.1       | 0.666, 0.538, 0.025 |
| 8   | B            | Y+K35              | Y 65% K 35%                                 | 74.9 -8.8 64.3  | 72.7 -10.7 65.6 | 73.8 -9.8 64.9  | 2.0           | 75.3 -9.5 65.9       | 0.562, 0.479, 0.033 |
| 9   | B            | Navy C85M10K5      | C 85% M 10% K 5%                            | 53.2 12.6 -53.4 | 51.7 11.5 -49.5 | 52.5 12.1 -51.5 | 1.8           | 53.4 12.3 -52.0      | 0.067, 0.200, 0.672 |
| 10  | B            | Forest C55Y40K5    | C 55% Y 40% K 5%                            | 69.5 -42.9 41.9 | 65.2 -39.2 39.6 | 67.3 -41.0 40.8 | 3.7           | 68.2 -41.0 41.4      | 0.150, 0.465, 0.095 |
| 11  | B            | W                  | W 100%                                      | 93.9 -0.0 0.0   | 93.9 -0.0 0.0   | 93.9 -0.0 0.0   | 0.0           | 93.9 -0.0 0.0        | 0.850, 0.850, 0.850 |
| 12  | A (rot. 180) | C+K35              | C 65% K 35%                                 | 69.2 -5.4 -41.1 | 71.3 -5.5 -40.5 | 70.2 -5.5 -40.8 | 1.6           | 70.9 -5.2 -41.0      | 0.117, 0.448, 0.916 |
| 13  | A (rot. 180) | C+K20              | C 80% K 20%                                 | 67.6 -0.7 -51.0 | 70.2 -2.0 -49.4 | 68.9 -1.4 -50.2 | 2.1           | 70.5 -1.6 -50.0      | 0.076, 0.421, 1.033 |
| 14  | A (rot. 180) | C+K10              | C 90% K 10%                                 | 67.9 3.6 -58.2  | 70.5 -0.2 -53.7 | 69.2 1.7 -56.0  | 2.5           | 70.8 0.9 -55.5       | 0.061, 0.421, 1.142 |
| 15  | A (rot. 180) | C+K5               | C 95% K 5%                                  | 68.0 2.7 -57.7  | 70.1 0.7 -55.1  | 69.0 1.7 -56.4  | 1.8           | 71.1 0.9 -56.3       | 0.057, 0.418, 1.143 |
| 16  | A (rot. 180) | K50+W              | K 50% W 50%                                 | 76.8 2.1 -10.2  | 80.5 1.6 -11.2  | 78.7 1.9 -10.7  | 2.8           | 81.1 1.9 -11.4       | 0.505, 0.543, 0.677 |
| 17  | A (rot. 180) | K35+W              | K 35% W 65%                                 | 81.5 2.0 -8.2   | 83.1 1.7 -8.7   | 82.3 1.9 -8.4   | 1.2           | 84.2 1.8 -8.9        | 0.581, 0.605, 0.718 |
| 18  | A (rot. 180) | K20+W              | K 20% W 80%                                 | 86.9 1.2 -5.4   | 88.0 1.4 -6.4   | 87.5 1.3 -5.9   | 1.1           | 89.4 1.5 -7.1        | 0.688, 0.707, 0.793 |
| 19  | A (rot. 180) | K10+W              | K 10% W 90%                                 | 90.5 0.2 -2.3   | 91.8 1.3 -3.5   | 91.2 0.8 -2.9   | 2.0           | 91.9 1.2 -3.6        | 0.780, 0.787, 0.832 |
| 20  | A (rot. 180) | K5+W               | K 5% W 95%                                  | 90.6 1.0 -3.9   | 91.0 1.3 -3.7   | 90.8 1.1 -3.8   | 0.5           | 91.3 1.2 -4.2        | 0.771, 0.777, 0.838 |
| 21  | A (rot. 180) | K solid (12 walls) | K 100% translucent, 12 walls (legend nub 3) | 50.5 2.0 -9.1   | 35.8 1.7 -6.8   | 43.1 1.9 -7.9   | 13.6          | 49.5 2.0 -9.1        | 0.129, 0.138, 0.180 |
| 22  | A (rot. 180) | K (3 walls)        | K 100% translucent, 3 walls (legend nub 2)  | 72.1 2.7 -10.8  | 58.2 1.7 -7.9   | 65.2 2.2 -9.4   | 11.6          | 70.2 2.8 -10.2       | 0.330, 0.347, 0.437 |
| 23  | A (rot. 180) | W                  | W 100%                                      | 93.9 -0.0 0.0   | 93.9 -0.0 0.0   | 93.9 -0.0 0.0   | 0.0           | 93.9 -0.0 0.0        | 0.850, 0.850, 0.850 |

W rows are the reference (L 93.9 by construction). Row A nub order here is the photo order (rotated), not legend order.

### Slope (45 deg photos) and flat top (top-down photos), W-nub normalized, 10-50 pct

| Row | Nub                | slope Lab       | slope lin RGB       | flat-top Lab    | flat-top lin RGB    |
| --- | ------------------ | --------------- | ------------------- | --------------- | ------------------- |
| B   | M+K5               | 47.1 53.9 -11.7 | 0.486, 0.057, 0.233 | 42.7 52.6 -11.9 | 0.406, 0.041, 0.193 |
| B   | M+K10              | 47.5 55.9 -12.5 | 0.507, 0.054, 0.242 | 45.1 54.1 -10.8 | 0.458, 0.047, 0.209 |
| B   | M+K20              | 47.7 51.4 -12.8 | 0.474, 0.066, 0.246 | 40.9 48.1 -10.5 | 0.354, 0.043, 0.171 |
| B   | M+K35              | 45.9 43.0 -13.9 | 0.379, 0.076, 0.234 | 40.0 39.8 -11.7 | 0.289, 0.054, 0.169 |
| B   | Y+K5               | 76.3 -10.7 74.7 | 0.616, 0.521, 0.009 | 73.4 -9.6 69.6  | 0.563, 0.471, 0.016 |
| B   | Y+K10              | 76.9 -10.5 76.3 | 0.632, 0.531, 0.005 | 73.2 -9.7 72.2  | 0.563, 0.469, 0.008 |
| B   | Y+K20              | 71.2 -12.3 68.7 | 0.494, 0.446, 0.012 | 65.4 -10.6 62.5 | 0.407, 0.360, 0.014 |
| B   | Y+K35              | 67.9 -12.9 61.5 | 0.424, 0.401, 0.024 | 56.6 -10.9 52.2 | 0.277, 0.259, 0.018 |
| B   | Navy C85M10K5      | 43.6 13.8 -47.8 | 0.048, 0.128, 0.472 | 40.7 10.6 -43.0 | 0.040, 0.113, 0.385 |
| B   | Forest C55Y40K5    | 60.0 -39.4 43.5 | 0.112, 0.355, 0.049 | 53.9 -36.1 39.2 | 0.087, 0.277, 0.041 |
| A   | C+K35              | 58.4 -5.0 -33.6 | 0.081, 0.287, 0.570 | 57.6 -4.5 -32.1 | 0.089, 0.277, 0.539 |
| A   | C+K20              | 62.7 -3.3 -39.2 | 0.091, 0.337, 0.721 | 59.6 -2.9 -38.4 | 0.078, 0.298, 0.648 |
| A   | C+K10              | 61.3 -2.7 -43.6 | 0.059, 0.320, 0.752 | 59.7 -1.1 -41.9 | 0.073, 0.297, 0.697 |
| A   | C+K5               | 60.8 -1.9 -45.3 | 0.052, 0.314, 0.765 | 61.3 -2.2 -40.5 | 0.083, 0.318, 0.710 |
| A   | K50+W              | 84.2 1.0 -8.8   | 0.602, 0.645, 0.765 | 85.1 1.1 -9.4   | 0.617, 0.663, 0.792 |
| A   | K35+W              | 89.5 1.3 -7.5   | 0.719, 0.751, 0.865 | 88.6 1.1 -7.5   | 0.698, 0.732, 0.843 |
| A   | K20+W              | 92.5 0.6 -4.9   | 0.792, 0.818, 0.893 | 92.9 0.8 -5.6   | 0.800, 0.828, 0.917 |
| A   | K10+W              | 93.4 0.8 -2.8   | 0.832, 0.837, 0.883 | 94.7 0.7 -3.0   | 0.858, 0.867, 0.916 |
| A   | K5+W               | 92.2 0.6 -3.0   | 0.798, 0.810, 0.858 | 91.0 0.3 -2.3   | 0.774, 0.785, 0.819 |
| A   | K solid (12 walls) | 37.0 2.7 -5.7   | 0.095, 0.093, 0.117 | 33.4 2.2 -4.9   | 0.077, 0.075, 0.093 |
| A   | K (3 walls)        | 37.8 2.7 -3.4   | 0.104, 0.097, 0.113 | 45.7 2.5 -4.1   | 0.153, 0.147, 0.171 |

Per-photo values (and the median stat, base- and paper-normalized variants) are in `measurements.json`.

### Findings (computed from the tables above)

- Darkening of the colours by 35% translucent black (wall, mean of 2 photos, K5 -> K35): M: L 52.8 -> 48.1, dE00 (K5 to K35) 6.2; Y: L 81.0 -> 73.8, dE00 (K5 to K35) 6.7; C: L 69.0 -> 70.2, dE00 (K5 to K35) 3.2. Cyan barely changes in L but loses chroma (C* falls); magenta and yellow darken by only 5-7 L.
- Grey ramp K50+W..K5+W wall L: K50 78.7, K35 82.3, K20 87.5, K10 91.2, K5 90.8. Translucent black is a much weaker darkener than the opaque black of the model test (K50+W there read L about 30); on a 3-wall nub the white infill shows through.
- K solid (12 walls) vs K (3 walls), wall L 10-50 pct: side 50.5 vs 72.1, 45 deg 35.8 vs 58.2; flat top 33.4 vs 45.7; slope (45 deg) 37.0 vs 37.8. The 3-wall nub is lighter by about 12-22 L on walls and top, i.e. light reaching the white infill is a large share of its colour; on the slope they agree. Both nubs are mirror-like and reflect the white paper, so wall values change a lot with view (dE side vs 45: 13.6 and 11.6) and the percentile stat is a lower bound (median-stat is higher, see table).
- Navy (C85 M10 K5) wall Lab 52.5 12.1 -51.5 (flat top darker: 40.7 10.6 -43.0); Forest (C55 Y40 K5) wall Lab 67.3 -41.0 40.8 (flat top 53.9 -36.1 39.2). Navy is a mid blue-violet rather than a dark navy (L above 50), so the 5% translucent K does not make it dark.
- Region types are not interchangeable: for the colour nubs (M, Y, Navy, Forest) the flat top and slope read darker than the wall (e.g. Y+K35 L 56.6 top / 67.9 slope / 73.8 wall), for the grey ramp the top and slope read slightly lighter than the wall, and for K the top and wall differ by 12-22 L between the solid and 3-wall nubs. Compare surfaces only within the same region type and view.

### Wedge (IMG_2796, IMG_2797, IMG_2798; sharp)

Layout verified: tiles left to right 4.8, 3.2, 2.4, 1.6, 1.2, 0.8, 0.6, 0.4, 0.2 mm, then the bare (0 mm) end; backing strips far to near are Y, M, C, W (rotated relative to the legend order front-to-back Y, M, C, W). Method: box 60x16 thumb px per tile x strip (several zig-zag infill periods), 10th-50th percentile mean and median, normalized to white paper above the wedge x0.9. Lab (mean of IMG_2796 and IMG_2797; IMG_2798 listed in measurements.json and in the dE table):

| Tile mm | Y strip Lab    | M strip Lab    | C strip Lab     | W strip Lab    |
| ------- | -------------- | -------------- | --------------- | -------------- |
| 4.8     | 26.4 0.1 1.3   | 21.2 0.8 -1.2  | 20.5 0.5 -1.4   | 21.5 0.5 -1.9  |
| 3.2     | 33.4 -0.3 5.0  | 24.9 1.5 -1.3  | 26.9 0.5 -2.4   | 30.9 0.2 -1.8  |
| 2.4     | 41.5 -1.2 9.1  | 30.3 2.9 -0.9  | 34.4 0.1 -3.5   | 40.3 -0.2 -1.6 |
| 1.6     | 51.9 -2.0 19.0 | 38.3 7.4 -0.5  | 44.4 -0.8 -7.0  | 52.3 -0.4 -1.8 |
| 1.2     | 53.2 -2.8 29.0 | 39.5 13.3 -1.1 | 46.2 -1.6 -11.3 | 56.9 -0.3 -2.5 |
| 0.8     | 59.3 -3.6 42.5 | 40.6 24.4 -2.1 | 49.0 -2.8 -19.0 | 65.1 -0.9 -1.8 |
| 0.6     | 65.2 -4.1 48.0 | 48.0 27.0 -1.4 | 52.2 -4.2 -19.2 | 69.8 -1.2 -0.6 |
| 0.4     | 68.0 -3.8 55.4 | 44.4 34.9 -2.2 | 52.5 -3.8 -28.0 | 75.0 -1.3 -1.0 |
| 0.2     | 71.8 -3.1 68.5 | 42.8 46.1 -1.5 | 52.0 -3.3 -34.6 | 79.7 -1.4 -0.0 |
| bare    | 80.6 -4.5 78.3 | 47.7 54.0 -1.6 | 57.8 -3.0 -42.6 | 90.7 -1.8 0.8  |

dE00 between each colour strip and the white strip on the same tile (paper-normalized Lab, 10-50 pct). mean of IMG_2796/2797 +- photo-to-photo spread (their difference), IMG_2798 separately (it has some glare and a different angle), mean of all 3:

| Tile mm          | Y-W mean2 +- spread | Y-W IMG_2798 | Y-W mean3 | M-W mean2 +- spread | M-W IMG_2798 | M-W mean3 | C-W mean2 +- spread | C-W IMG_2798 | C-W mean3 |
| ---------------- | ------------------- | ------------ | --------- | ------------------- | ------------ | --------- | ------------------- | ------------ | --------- |
| 4.8              | 4.7 +- 3.0          | 5.1          | 4.9       | 1.7 +- 0.3          | 1.2          | 1.5       | 1.2 +- 0.5          | 0.7          | 1.0       |
| 3.2              | 6.8 +- 0.6          | 9.5          | 7.7       | 4.9 +- 1.2          | 3.4          | 4.4       | 3.1 +- 0.5          | 2.0          | 2.7       |
| 2.4              | 9.5 +- 0.0          | 15.0         | 11.3      | 9.4 +- 0.1          | 9.3          | 9.4       | 5.4 +- 0.5          | 4.3          | 5.0       |
| 1.6              | 15.4 +- 0.3         | 23.3         | 18.1      | 16.6 +- 1.1         | 17.8         | 17.0      | 9.1 +- 2.8          | 8.8          | 9.0       |
| 1.2              | 21.1 +- 0.5         | 27.0         | 23.1      | 22.8 +- 4.5         | 26.6         | 24.1      | 12.7 +- 4.5         | 12.7         | 12.7      |
| 0.8              | 24.6 +- 2.8         | 31.5         | 26.9      | 31.3 +- 0.6         | 34.9         | 32.5      | 18.9 +- 4.3         | 18.3         | 18.7      |
| 0.6              | 24.1 +- 0.3         | 30.2         | 26.1      | 27.7 +- 1.8         | 35.5         | 30.3      | 20.1 +- 2.9         | 23.8         | 21.3      |
| 0.4              | 26.5 +- 1.2         | 29.7         | 27.6      | 35.9 +- 5.5         | 36.1         | 36.0      | 24.9 +- 3.7         | 25.4         | 25.1      |
| 0.2              | 28.1 +- 1.3         | 30.1         | 28.8      | 39.9 +- 6.4         | 37.7         | 39.2      | 30.1 +- 2.0         | 30.8         | 30.3      |
| bare (reference) | 29.1 +- 1.2         | 29.7         | 29.3      | 41.0 +- 8.0         | 46.1         | 42.7      | 33.4 +- 1.3         | 33.2         | 33.3      |

Per-channel linear reflectance ratio tile / bare strip (R, G, B; paper-normalized lin, mean of IMG_2796 and IMG_2797). Where the bare strip is dark in a channel (Y in B, M in G, C in R) the denominator is tiny and the ratio exceeds 1 because the translucent black scatters light into that channel; read those cells as "tile adds light":

| Tile mm | Y strip           | M strip          | C strip          | W strip          |
| ------- | ----------------- | ---------------- | ---------------- | ---------------- |
| 4.8     | 0.06, 0.08, 4.84  | 0.06, 0.57, 0.20 | 0.77, 0.11, 0.05 | 0.04, 0.04, 0.05 |
| 3.2     | 0.11, 0.14, 6.61  | 0.09, 0.76, 0.26 | 1.24, 0.18, 0.08 | 0.08, 0.08, 0.09 |
| 2.4     | 0.17, 0.21, 9.17  | 0.14, 1.08, 0.37 | 1.92, 0.29, 0.14 | 0.15, 0.15, 0.16 |
| 1.6     | 0.30, 0.35, 11.27 | 0.25, 1.64, 0.58 | 2.96, 0.51, 0.26 | 0.26, 0.26, 0.28 |
| 1.2     | 0.33, 0.37, 7.75  | 0.32, 1.62, 0.64 | 2.82, 0.57, 0.32 | 0.31, 0.32, 0.35 |
| 0.8     | 0.44, 0.48, 5.66  | 0.44, 1.43, 0.70 | 2.50, 0.66, 0.45 | 0.43, 0.44, 0.47 |
| 0.6     | 0.56, 0.60, 5.95  | 0.63, 2.08, 0.99 | 2.74, 0.77, 0.51 | 0.51, 0.52, 0.53 |
| 0.4     | 0.64, 0.66, 4.48  | 0.64, 1.44, 0.86 | 1.96, 0.79, 0.63 | 0.61, 0.62, 0.64 |
| 0.2     | 0.76, 0.75, 1.38  | 0.74, 0.91, 0.78 | 1.22, 0.78, 0.71 | 0.72, 0.72, 0.73 |

In-person observation (Maia, Dec 3): backing colour is not visible at 4.8 mm, very faintly visible at 3.2 mm, clearly visible at 2.4 mm.
Noise floor (4 non-overlapping 26 px sub-boxes on the 4.8 mm tile, per strip, paper-normalized): sub-box dE00 pairs mean/max, IMG_2796: Y 5.15/9.79, M 2.5/4.77, C 1.87/2.74, W 1.26/1.82; IMG_2797: Y 8.03/15.34, M 4.67/8.45, C 1.81/2.65, W 1.85/3.03; IMG_2798: Y 3.42/6.1, M 1.27/2.29, C 1.54/2.79, W 1.8/3.03. The M and Y numbers are inflated by a position gradient across the tile (the yellow-row left box reads L 35-44 vs 25 elsewhere), not by random noise; the quiet C and W rows give a floor of about dE 1.3-1.9 (relative sd of linear RGB 9-15%, L sd about 1.5). Sensor range is not the limit: 4.8 mm tile sRGB is 44-60, no crushed or clipped pixels.

### Photo quality (photoQuality.ts logic ported to Python, same thresholds)

| Photo               | nub px (warn <50) | blur (edge width / nub dia; warn >0.09) | white tint max/min (warn >1.5) | base lum spread (warn >2) | W nub (wall or top) / base lum | max clipped fraction in any box | notes                                                                                             |
| ------------------- | ----------------- | --------------------------------------- | ------------------------------ | ------------------------- | ------------------------------ | ------------------------------- | ------------------------------------------------------------------------------------------------- |
| IMG_2793 (0ee92a49) | 193               | 0.049 (ok)                              | 1.18                           | 1.15                      | 0.89                           | 0.0                             |                                                                                                   |
| IMG_2792 (584a6502) | 193               | 0.043 (ok)                              | 1.36                           | 1.21                      | 0.66                           | 0.002                           |                                                                                                   |
| IMG_2791 (33414bf0) | 193               | 0.053 (ok)                              | 1.38                           | 1.21                      | 0.74                           | 0.315                           | boxes with more than 5% clipped pixels: {"base": [[11, 0.25]], "paper": [[10, 0.15], [11, 0.32]]} |
| IMG_2790 (e593bd78) | 151               | 0.026 (ok)                              | 1.26                           | 1.68                      | 1.34                           | 0.009                           |                                                                                                   |
| IMG_2789 (733404fe) | 151               | 0.02 (ok)                               | 1.47                           | 1.15                      | 0.53                           | 0.052                           | boxes with more than 5% clipped pixels: {"slope": [[10, 0.05]]}                                   |
| IMG_2788 (c387d498) | 151               | 0.029 (ok)                              | 1.51                           | 1.2                       | 0.78                           | 0.023                           | white tint at warn level (warm light)                                                             |

### Does the wedge resolve the 3.2 mm tile?

Colour-strip vs white-strip dE00 on the 3.2 mm tile is Y 6.8, M 4.9, C 3.1 (IMG_2796/2797 mean; spread 0.6/1.2/0.5), versus 4.7/1.7/1.2 on the 4.8 mm tile (the Y value at 4.8 is raised by the gradient noted above), and a floor of about 1.3-1.9 dE from repeated sub-boxes on the quiet 4.8 mm strips. So the photos do resolve the faint colour at 3.2 mm for Y (about 4x the floor) and M (about 3x), but only marginally for C (about 1.5-2x the floor, spread between photos comparable to the signal). At 2.4 mm every strip is 5-15 dE, clearly above the floor. This matches Maia's observation (invisible at 4.8, very faint at 3.2, clear at 2.4): the faint 3.2 mm colour is a signal of a few dE00 in dark tones (L 25-33), which the camera does capture (no crushed or clipped pixels, sRGB 44-85) but at the noise level of the infill-line texture, so a single 3.2 mm number should not be used alone. IMG_2798 (different angle, some glare) gives Y 9.5, M 3.4, C 2.0 at 3.2 mm and 4.8 mm values 5.1/1.2/0.7: it does not resolve the thick tiles better than the other two on this measure (Y higher, M and C lower).

No blocking issues on the six nub photos. Warnings: warm white tint of 1.5 (IMG_2788) and 1.47 (IMG_2789) at the limit; paper/base boxes beside the white nub of IMG_2791 are partly clipped (that photo is over-bright at the right end, so the paper-normalized variant there is not reliable; the W-nub variant is unaffected); the K nubs (glossy) pick up reflections of the white paper and base, visible as the large side-vs-45 deg differences. Row B top-down and row A top-down photos are not truly top-down (25-35 deg tilt), so flat-top values include some wall/slope foreshortening.

Blurry wedge photos: IMG_2795 (af99363e) edge width 24.3-34.5 px and IMG_2794 (cf7c8e04) 19.9-27.9 px (10-90% rise estimate per 110 thumb px window over the wedge), against a strip pitch of about 74 px (4 mm): 0.27-0.47 of a strip, where the sharp wedge photos IMG_2796/2797/2798 give 3-7 px (0.05-0.12 of a strip). The focus is on the paper edge and background. UNUSABLE for measurement; not measured, no region usable (even the least blurred, leftmost windows, smear the strips by a quarter of their width and the tile steps are unreadable). Recorded as unusable in measurements.json.

## Gaps

- Model test print: no stored model prediction per swatch. The per-row photos (IMG_2748/2744/2749) are the only second photo set and are not named in the notes; they are taken to be of this print from the scratchpad sample2.py.
- Low-dose full (default and lowretract), 39 nubs each: no stored or noted per-swatch numbers.
- Quick low-dose lamp values (IMG_2752/2753): the per-swatch L* was printed by /tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/lamp/fitd2.py and never saved. Only the notes ranges exist. The upload IDs c37f041d and ee7cc039 are presumed to be these photos.
- Slot-order (swapped and control, IMG_2759-2763): no per-swatch numbers stored or noted beyond "dE 3-10". The control strip has no separate numbers.
- Quick interior test: by eye only. No numbers.
- Quick black with C and M: 5% predictions were not recorded. The first filtered pass values are only in the notes (superseded).
- Calibration check: the stored per-nub Lab (val/results.json) uses W-nub normalization, and its medians (11.0 and 5.7 for W+K) do not match the paper-normalized figures in the legend (3.3 and 3.6). The per-nub paper-normalized values behind those figures are not saved. The upload IDs are not mapped to IMG names. K and W reference nubs are not stored.
- Sub-layer thickness: per-band numbers are not stored or in the notes. Only the summary (no fading; 0.08 band ~3-4 dE; K+W striping from 0.20 mm) is recorded. IMG_2784 is named only in the notes.
- Translucent black test (the earlier "with wedge" version): no photo result recorded (predictions only). The v2 print is measured in section 11.
- Banded calibration plate (/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/calprint, project/calibration/P3C calibration plate (banded).3mf, Dec 3): designed, not yet printed or measured (site-roadmap notes say on hold).
- Top-down wedge: the photo-to-p1/p2/p3 mapping (IMG_2785-2787) is presumed. Two ΔE methods are stored (p30 and quad median); the legend predictions cover 0.2/0.4/0.6 mm only.
- Photos with no numbers anywhere: IMG_2743, IMG_2745, IMG_2747 (uploaded Dec 1, not referenced by any stored script or note), IMG_2754 (side photo of Y+K domes, notes only; print not named), IMG_2758 (top-down, notes only).
- Excluded on purpose: the Prusa dataset (third-party); the Bambu Lithophane CMYKW chart photo (not one of the P3C test prints; notes list L* at 25% black, e.g. K+W 58/86, Y+K 45/72); the sea-slug H2C print (no measurements).

## Sub-layer thickness test (Dec 3) — per-band values

Photo IMG_2784 (straight on, columns upright). Median of each band's centre; linear RGB normalised to the paper beside each band × 0.85 (light brightened toward the bottom of the frame). Band 6 (0.28 mm) excluded: the paper beside it is in shadow. Source: this thread's measurement (script inline, values copied here).

| Column  | Layer height | 10% sub-layer | norm lin R, G, B    | raw Lab          | within-band RGB std |
| ------- | ------------ | ------------- | ------------------- | ---------------- | ------------------- |
| C10+W90 | 0.08         | 0.008         | 0.371, 0.567, 0.660 | 69.9, -8.4, -7.5 | ~10                 |
| C10+W90 | 0.12         | 0.012         | 0.392, 0.566, 0.649 | 71.9, -7.7, -6.6 | ~10                 |
| C10+W90 | 0.16         | 0.016         | 0.419, 0.597, 0.659 | 74.4, -8.3, -5.1 | ~7                  |
| C10+W90 | 0.20         | 0.020         | 0.428, 0.600, 0.654 | 75.5, -8.5, -4.6 | ~8                  |
| C10+W90 | 0.24         | 0.024         | 0.440, 0.598, 0.643 | 77.0, -8.0, -3.9 | ~7                  |
| K10+W90 | 0.08         | 0.008         | 0.168, 0.188, 0.215 | 44.5, -1.0, -2.9 | ~8                  |
| K10+W90 | 0.12         | 0.012         | 0.155, 0.173, 0.197 | 44.1, -1.1, -2.9 | ~8                  |
| K10+W90 | 0.16         | 0.016         | 0.173, 0.192, 0.218 | 46.9, -1.0, -2.9 | ~8                  |
| K10+W90 | 0.20         | 0.020         | 0.176, 0.187, 0.212 | 47.1, -0.3, -2.6 | ~21 (striped)       |
| K10+W90 | 0.24         | 0.024         | 0.198, 0.213, 0.236 | 51.0, -0.9, -2.2 | ~26 (striped)       |

## Re-measurement of gaps (Dec 3, from the original photos)

Method: photos from `/mnt/project-files/uploads/hearth/` (EXIF-transposed). Box sampling and ΔE00 reuse `wedge-results/colorlib.py` (10th-50th luminance percentile, mean) unless a row says "median". Overlay PNGs with every box are in `overlays/`; scripts are in `scripts/`. New rows are in `measurements.json` (entries with date 2026-12-03 and a `variant` naming the normalization). "raw srgb" = sampled value before normalization.

Photo ids: the hearth files are byte-identical to the earlier uploads, so the IMG and hash names map exactly: IMG_2743=d69d1a23, 2744=80e3c392, 2745=1e8c8429, 2747=a57b1564, 2748=e63f6860, 2749=cf0c0913, 2751=faec69a5; upload 36f2a2e2=c70d9b10 (IMG_2774), 72ee7a28=403c3c6f (IMG_2775); c37f041d=c872e4bc, ee7cc039=ef9bcd10 (lamp photos); c2374ae4=6379c02e; 2d61f6ea=d04834f3, 8d086149=e97deed5, b771a72f=fd522a55; e9044453=29c02e6b, a4d29fa4=2b87bc91, 4adfe8a8=79fadc46, 3539c7d8=6a598332, c20cb57e=2befdfac. IMG numbers for the quick low-dose and slot-order photos are NOT recorded anywhere (only the hash names survive), so those IMG numbers are presumed from the notes.

### A. Calibration check: reproduced

Photo c70d9b10 (= IMG_2774, whole strip). Face box 44x24 px at y=1008 (original geometry), paper box 100x40 px below the base plate, plain median, linear RGB, face/paper x0.9. Median ΔE00 vs the legend face predictions:

| Normalization                                  | Main model | Alt model | Legend figure |
| ---------------------------------------------- | ---------- | --------- | ------------- |
| paper only                                     | 3.55       | 6.05      | 3.6 / 6.1     |
| paper + K anchor (K nub mapped to K base 16.7) | 3.27       | 5.36      | 3.3 / 5.4     |
| W nub only (stored method)                     | 11.38      | 11.37     | stored 11.38  |
| W nub + K                                      | 10.95      | 10.42     | stored 11.01  |

K nub L under paper normalization: 17.6 (legend: 17.6). So the 3.6/3.3 pass is reproduced, and the stored W-nub values are reproduced too (the W nub is cut off at the frame edge, so W-nub normalization is invalid for this photo, which explains 11.0). With the 10th-50th percentile sampler instead of the median the result is 3.9 / 3.05 but K reads L 10.9 (percentile biases dark nubs low), so the median is the right statistic for this check. Sensitivity: moving the paper box between 100 and 200 px below the plate gives 3.7-4.1 / 3.4-3.8.

Photo 403c3c6f (= IMG_2775, close-up): paper normalization fails as the legend said (median 20.6 / 18.2, K reads L 2.4 because the faces are in shadow). W nub (also cut off): 9.3 / 7.9 with re-placed face boxes; with the original box geometry it gives 5.66 / 5.57 (stored 6.24 / 5.71). Treat this photo as not normalizable.

Per-nub values (Lab, ΔE per nub, for paper, paper+K, W-nub, W+K) are in `measurements.json` (print "P3C calibration check", date 2026-12-03). Paper-normalized Lab per nub, photo c70d9b10, paper only / paper+K:

| #   | Mix    | paper only Lab   | ΔE face | paper+K Lab      | ΔE face |
| --- | ------ | ---------------- | ------- | ---------------- | ------- |
| 1   | Sky    | 81.0 -12.7 -13.2 | 2.1     | 81.0 -12.7 -13.4 | 2.06    |
| 2   | Pink   | 73.4 26.8 -6.0   | 7.87    | 73.4 27.0 -6.3   | 7.68    |
| 3   | Orange | 57.9 35.8 51.8   | 4.54    | 57.8 36.3 49.7   | 3.65    |
| 4   | Leaf   | 65.4 -36.1 55.5  | 3.49    | 65.3 -35.9 53.8  | 3.15    |
| 5   | Purple | 38.2 24.2 -30.8  | 3.27    | 37.9 25.0 -31.8  | 3.03    |
| 6   | Brown  | 48.6 11.4 28.8   | 1.74    | 48.5 12.0 26.9   | 2.22    |
| 7   | Olive  | 58.6 -7.1 42.4   | 3.55    | 58.5 -6.8 40.7   | 3.27    |
| 8   | Navy   | 25.6 -2.1 -5.2   | 11.59   | 25.0 -0.8 -7.9   | 8.98    |
| 9   | Forest | 29.8 -8.5 7.2    | 9.49    | 29.4 -7.5 4.4    | 7.41    |
| 10  | Peach  | 74.4 12.3 43.4   | 6.22    | 74.4 12.6 42.5   | 5.91    |
| 11  | Teal   | 58.0 -40.6 32.8  | 2.19    | 57.9 -40.4 31.4  | 2.04    |
| 12  | K ref  | 17.6 -1.5 2.9    |         | 16.7 0.7 -2.1    |         |
| 13  | W ref  | 82.2 -1.5 9.1    |         | 82.2 -1.4 8.8    |         |

Row 13 (W ref) is the cut-off W nub and is not a valid reference (its Lab is not meaningful). Per-nub ΔE matches the legend's worst cases (Navy 11.6, Forest 9.5, Pink 7.9, Peach 6.2, Teal 2.2). Overlays: `overlays/cal_c70d9b10_overlay_origgeom.png` (the boxes used), `overlays/cal_403c3c6f_overlay_final.png`.

### B. Quick low-dose, lamp photos (default print): filled

Photos c872e4bc and ef9bcd10, 48x28 px box on each dome top, illumination from the baseplate gaps between domes (quadratic fit), then normalized so the mean of the two W nubs = 0.85 linear (the fitd2.py method, reconstructed). Lab per nub is in the JSON; L* of the series:

| Nub                     | lamp 1 (c872e4bc) L*      | lamp 2 (ef9bcd10) L*      |
| ----------------------- | ------------------------- | ------------------------- |
| Y+K 2%                  | 13.7                      | 6.3                       |
| Y+K 5%                  | 13.9                      | 10.3                      |
| Y+K 10%                 | 11.6                      | 10.1                      |
| Y+K 20%                 | 5.4                       | 5.8                       |
| W+M 2% / 5% / 10% / 20% | 83.5 / 82.0 / 75.4 / 69.5 | 80.9 / 80.3 / 75.0 / 70.8 |

Consistent with the notes: Y+K 2/5/10% L* about 6-14, 5% not darker than 2% in lamp 1 (lamp 2 shows 2% darker), dE 5 vs 10% 2.8 / 1.4 (notes 1.5-2.5); W+M 2 vs 5% dE 1.2 / 0.6, then 6.3 / 5.0 and 5.0 / 3.9 (notes 6-8.5). Lamp 2 is darker overall (its falloff fit is worse), so use lamp 1 as primary. Which of the two photos is IMG_2752 vs IMG_2753 is unknown. Overlays: `overlays/lamp_*_overlay.png`.

### C. Quick low-dose, top-down photos (default top row, lowretract bottom row): filled, IMG_2758 not identifiable

Photos fd522a55 (all 13 nubs, both rows) and e97deed5 (nub 1 cut off at the left edge, nubs 2-13). Three candidates exist for IMG_2758 (fd522a55, e97deed5 and d04834f3); none is labelled, so none can be named IMG_2758. d04834f3 is a close-up with rows cut off and was not measured. The default/lowretract row assignment is inferred, not recorded: the bottom row has black stringing (0.05 retraction), and its Y+K is lighter, matching the notes. Normalization: baseplate-gap illumination fit, W nubs = 0.85.

fd522a55, L* default (top) / lowretract (bottom): Y+K 2% 21.6 / 29.3, 5% 25.5 / 29.4, 10% 25.8 / 27.1, 20% 21.2 / 22.2; W+M 2/5/10/20% top 83.9 / 83.8 / 78.0 / 72.9, bottom 84.7 / 82.2 / 76.7 / 70.8. ΔE00 lowretract vs default: Y+K 6.2 / 3.1 / 1.1 / 1.9, W+M 1.3 / 1.3 / 1.9 / 1.9, Y 4.2, K 0.6, W 1.0, M 1.0. The notes said 10 / 6.5 for Y+K 2/5% and W+M <= 3: the direction (Y+K lighter at low dose, W+M unchanged) is reproduced, the Y+K magnitude is smaller here. Overlays: `overlays/topdown_*_overlay.png`.

### D. IMG_2754 (presumed c2374ae4/6379c02e, side photo of Y+K domes): filled, low confidence

Four Y+K domes on an edge-on plate, no paper in frame. Box on each dome side, normalized to the plate edge beside it x0.85. Lab (plate-normalized): Y+K 2% 21.9 -6.3 26.1; 5% 17.5 -3.5 21.9; 10% 6.2 -1.2 7.4; 20% 0.5 -0.3 0.5 (raw Lab 15.1 / 11.9 / 3.7 / 0.3). Notes say 2% L* about 20 and b* 21-28: reproduced. Unlike the notes' "5% reads lighter than 2%", here 5% is darker. The file identity as IMG_2754 is inferred (the only side photo of domes). Overlay: `overlays/side_6379c02e_overlay.png`.

### E. Slot-order photos (IMG_2759-2763): numbers filled, which strip is swapped vs control NOT recoverable

Five photos: 29c02e6b, 2b87bc91, 79fadc46 (two strips each, 7 nubs per strip) and 6a598332, 2befdfac (one hand-held strip each). Nothing in the files says which strip is the swapped one and which is the control, so rows are labelled A (top/back) and B (bottom/front), and the hand-held photos are unassigned. Normalization: the W nub of the same strip and same surface = 0.85 linear. In 2b87bc91 the roof band and the vertical-face band are measured separately. ΔE00 between strip A and strip B per nub (Y+K 2/5/10/20%, Y, K, W): 29c02e6b roofs 5.2 / 3.8 / 7.3 / 6.0 / 2.6 / 5.2 / 0; 79fadc46 roofs 4.8 / 2.8 / 5.6 / 6.8 / 1.2 / 0.3 / 0; 2b87bc91 roof band 4.7 / 3.7 / 6.9 / 8.5 / 4.0 / 1.1 / 0; vertical-face band 5.3 / 6.5 / 4.8 / 3.5 / 3.0 / 1.3 / 0. Range matches the notes' dE 3-10 on roofs; the vertical-face band is not near zero here (3.5-6.5), contrary to the notes. Strip A is the yellower and lighter one on roofs in 29c02e6b and 79fadc46 (b* Y+K 2%: 17.5 vs 11.8 and 19.2 vs 16.0), which would be the swapped strip if the notes' direction holds, but that is an inference and is not recorded as a fact. The K nub is unreliable (L 0-17 across strips, clipped dark). Overlays: `overlays/slotorder_*_overlay.png`.

### F. Photos IMG_2743, IMG_2745, IMG_2747 (model test print): filled

IMG_2743 (d69d1a23) and IMG_2747 (a57b1564) are row 3 photographed from the other end (nub order reversed, W reference first); IMG_2745 (1e8c8429) is row 1. They are more photos of the model test print (previous ledger said they were unreferenced). Box 44x36 px on each nub, normalized to the W nub of the same row = 0.85 (the photofit.py convention). The photos have a strong blue cast and low angle, so dark nubs in IMG_2747 (C+M 50/50 L 5.8, C+M 25/75 L 4.8) read far below IMG_2751 (L 40.8, 40.1); do not use IMG_2747 for dark nubs. IMG_2743 vs IMG_2751 L* examples: C+Y 50/50 50.1 vs 65.7, M+Y 50/50 51.5 vs 53.5. Values per nub are in the JSON. Overlays: `overlays/modeltest_*_overlay.png`.

### G. Not filled

- Full low-dose prints (default and lowretract, 39 nubs each): no photo of them exists in the uploads folder (43 files: 3mf files and photos of other prints). Per-swatch numbers cannot be produced. A JSON entry records this.
- Quick low-dose lowretract IMG_2758: the file cannot be identified (see C).
- Slot-order swapped/control assignment (see E).
- Calibration check IMG_2775 W-nub values differ from the earlier stored 6.2 / 5.7 depending on box placement; neither is a valid normalization.

## Lateral-bleed coupon A (photos, 2026-12-04)

- Print: `project/test-prints/lateral-leakage/print-A/P3C lateral leakage coupon A.3mf`, slot 4 = Overture opaque black (Maia). Pre-registered protocol: `project/test-prints/lateral-leakage/predictions.md`.
- Photos (iPhone 16 main camera, Lightroom DNG, GPS stripped with `scripts/strip_gps_dng.py`): `data/photos/APC_0001.dng`, `APC_0002.dng` (overhead; top face), `APC_0004.dng` (side, wall), `APC_0005.dng` and `APC_0006.dng` (oblique, wall and top). Decode: app reader (`bleed_decode.ts`), Bayer 2x2 binned, BlackLevel 528, WhiteLevel 4095, AsShotNeutral about (0.45, 1, 0.545), ColorMatrix1/2 interpolated, Bradford to D65, linear sRGB, Orientation 6 (rotate 90 deg), whole sensor kept (bottom 96 rows of the decoded image are the black margin outside the 4032 px active area); no tone curve or BaselineExposure.
- Method: `scripts/bleed_run.sh` (decode, `bleed_analyze.py`, `bleed_verdict.py`, dE00 from `app/src/lib/color.ts`). Face homographies from the four outer corners (hand-read edge columns, refined by LM on detected unit boundaries); window pixel centres inside the mapped window; median linear RGB. Normalisation: per channel x (1D value of the W block window / reading of the W block window of the same photo and face). D1 = dE00(normalised, 1D), D3 = dE00(normalised, 3D on the 1D scale). `readable` = at least 30 px and every pixel centre at least 2 px inside its own part. Unit windows (centre6 = the whole 6 mm unit) touch the part edge, so they are not readable and are listed as measured only.
- Machine-readable: `measurements.json` (print "Lateral-bleed coupon A", one entry per window and face), `data/measurements/bleedA_verdict.json`, `bleedA_analysis.json`; overlays `project/measurements/overlays/bleedA_APC_000N_windows.png`.

### 1top (APC_0001 (overhead), top face; px/mm along 15.2, across 11.8; boundary fit rms 2.3 px)

| Window                   | px   | min edge px | readable | raw lin RGB          | normalised lin RGB   | D1    | D3    | predicted D1 |
| ------------------------ | ---- | ----------- | -------- | -------------------- | -------------------- | ----- | ----- | ------------ |
| C unit 1\|centre6        | 2626 | 0.02        | no       | 0.0386 0.1321 0.2373 | 0.0959 0.3556 0.7379 | 10.86 | 8.79  | 2.60         |
| C unit 2\|centre6        | 2619 | 0.00        | no       | 0.0428 0.1416 0.2554 | 0.1063 0.3811 0.7941 | 12.41 | 10.36 | 2.56         |
| C unit 3\|centre6        | 2606 | 0.01        | no       | 0.0499 0.1585 0.2781 | 0.1238 0.4268 0.8649 | 14.90 | 12.62 | 2.69         |
| C unit 4\|centre6        | 2596 | 0.02        | no       | 0.0485 0.1611 0.2835 | 0.1204 0.4337 0.8817 | 15.26 | 12.89 | 2.75         |
| C unit 5\|centre6        | 2569 | 0.02        | no       | 0.0289 0.1163 0.2134 | 0.0717 0.3130 0.6635 | 8.05  | 8.40  | 0.51         |
| K block\|centre6         | 2540 | 32.46       | yes      | 0.0044 0.0037 0.0040 | 0.0109 0.0100 0.0126 | 5.08  | 4.86  | 0.85         |
| K pin 3 [C\|M]\|inset    | 855  | 7.56        | yes      | 0.0117 0.0111 0.0125 | 0.0291 0.0299 0.0387 | 4.42  | 3.75  | 0.87         |
| M unit 1\|centre6        | 2575 | 0.02        | no       | 0.1584 0.0300 0.0743 | 0.3932 0.0808 0.2310 | 3.67  | 3.67  | 0.47         |
| M unit 2\|centre6        | 2562 | 0.00        | no       | 0.1469 0.0258 0.0649 | 0.3646 0.0696 0.2019 | 1.61  | 3.06  | 4.15         |
| W block\|centre6         | 2637 | 32.84       | yes      | 0.3210 0.3091 0.2719 | 0.7970 0.8320 0.8454 | 0.00  | 0.00  | 0.00         |
| W pin 1.1 [C\|C]\|inset  | 346  | 2.30        | yes      | 0.2085 0.2677 0.3073 | 0.5177 0.7206 0.9556 | 12.12 | 3.22  | 13.25        |
| W pin 12 [C\|C]\|centre3 | 1301 | 32.66       | yes      | 0.4175 0.4111 0.3499 | 1.0365 1.1068 1.0880 | 6.68  | 6.77  | 0.19         |
| W pin 12 [C\|C]\|inset   | 4751 | 7.58        | yes      | 0.4026 0.4054 0.3488 | 0.9996 1.0914 1.0846 | 6.48  | 7.04  | 1.49         |
| W pin 3 [C\|C]\|inset    | 877  | 7.65        | yes      | 0.3423 0.3696 0.3536 | 0.8499 0.9951 1.0995 | 6.60  | 6.31  | 6.12         |
| W pin 3 [M\|M]\|inset    | 862  | 7.54        | yes      | 0.2680 0.2426 0.2303 | 0.6653 0.6532 0.7161 | 7.28  | 2.49  | 7.43         |
| W pin 3 [Y\|Y]\|inset    | 850  | 7.48        | yes      | 0.2244 0.2116 0.1709 | 0.5571 0.5698 0.5314 | 9.31  | 7.98  | 2.66         |
| W pin 6 [C\|C]\|centre3  | 1304 | 22.83       | yes      | 0.4182 0.4254 0.3738 | 1.0382 1.1451 1.1624 | 7.41  | 7.89  | 1.91         |
| W pin 6 [C\|C]\|inset    | 2155 | 7.63        | yes      | 0.4043 0.4194 0.3745 | 1.0038 1.1291 1.1645 | 7.37  | 8.11  | 3.14         |
| Y unit 1\|centre6        | 2547 | 0.01        | no       | 0.1803 0.1425 0.0000 | 0.4477 0.3837 0.0000 | 5.73  | 7.37  | 5.79         |
| Y unit 2\|centre6        | 2552 | 0.01        | no       | 0.1446 0.1219 0.0000 | 0.3589 0.3283 0.0000 | 8.34  | 8.57  | 2.06         |

### 2top (APC_0002 (overhead), top face; px/mm along 13.2, across 12.1; boundary fit rms 2.2 px)

| Window                   | px   | min edge px | readable | raw lin RGB          | normalised lin RGB   | D1    | D3    | predicted D1 |
| ------------------------ | ---- | ----------- | -------- | -------------------- | -------------------- | ----- | ----- | ------------ |
| C unit 1\|centre6        | 2386 | 0.02        | no       | 0.0496 0.1495 0.2601 | 0.1087 0.3520 0.7117 | 10.65 | 8.56  | 2.60         |
| C unit 2\|centre6        | 2370 | 0.00        | no       | 0.0541 0.1594 0.2767 | 0.1186 0.3751 0.7572 | 12.07 | 10.02 | 2.56         |
| C unit 3\|centre6        | 2357 | 0.02        | no       | 0.0576 0.1672 0.2868 | 0.1263 0.3936 0.7850 | 13.12 | 10.84 | 2.69         |
| C unit 4\|centre6        | 2298 | 0.00        | no       | 0.0445 0.1517 0.2681 | 0.0976 0.3572 0.7338 | 10.95 | 8.64  | 2.75         |
| C unit 5\|centre6        | 2276 | 0.00        | no       | 0.0291 0.1088 0.1970 | 0.0638 0.2561 0.5391 | 3.67  | 4.07  | 0.51         |
| K block\|centre6         | 2210 | 33.12       | yes      | 0.0044 0.0036 0.0040 | 0.0096 0.0086 0.0110 | 5.84  | 5.64  | 0.85         |
| K pin 3 [C\|M]\|inset    | 758  | 6.52        | yes      | 0.0119 0.0111 0.0122 | 0.0260 0.0261 0.0335 | 3.65  | 2.92  | 0.87         |
| M unit 1\|centre6        | 2266 | 0.00        | no       | 0.1453 0.0282 0.0690 | 0.3186 0.0663 0.1888 | 1.18  | 1.38  | 0.47         |
| M unit 2\|centre6        | 2255 | 0.01        | no       | 0.1397 0.0251 0.0627 | 0.3064 0.0590 0.1717 | 1.87  | 5.40  | 4.15         |
| W block\|centre6         | 2412 | 33.96       | yes      | 0.3633 0.3535 0.3089 | 0.7970 0.8320 0.8454 | 0.00  | 0.00  | 0.00         |
| W pin 1.1 [C\|C]\|inset  | 313  | 2.03        | yes      | 0.2284 0.2915 0.3359 | 0.5010 0.6861 0.9194 | 12.46 | 2.21  | 13.25        |
| W pin 12 [C\|C]\|centre3 | 1149 | 33.92       | yes      | 0.3774 0.3708 0.3140 | 0.8280 0.8729 0.8594 | 2.17  | 2.29  | 0.19         |
| W pin 12 [C\|C]\|inset   | 4219 | 6.57        | yes      | 0.3655 0.3667 0.3158 | 0.8017 0.8631 0.8642 | 1.96  | 2.50  | 1.49         |
| W pin 3 [C\|C]\|inset    | 777  | 6.69        | yes      | 0.3568 0.3890 0.3718 | 0.7826 0.9156 1.0175 | 5.76  | 4.46  | 6.12         |
| W pin 3 [M\|M]\|inset    | 746  | 6.47        | yes      | 0.2492 0.2242 0.2126 | 0.5468 0.5279 0.5818 | 11.18 | 6.75  | 7.43         |
| W pin 3 [Y\|Y]\|inset    | 746  | 6.39        | yes      | 0.2163 0.2042 0.1636 | 0.4744 0.4806 0.4477 | 12.73 | 11.49 | 2.66         |
| W pin 6 [C\|C]\|centre3  | 1162 | 19.97       | yes      | 0.4084 0.4183 0.3642 | 0.8959 0.9846 0.9967 | 4.34  | 4.78  | 1.91         |
| W pin 6 [C\|C]\|inset    | 1943 | 6.67        | yes      | 0.3959 0.4106 0.3649 | 0.8685 0.9666 0.9988 | 4.21  | 4.77  | 3.14         |
| Y unit 1\|centre6        | 2232 | 0.00        | no       | 0.1754 0.1381 0.0000 | 0.3847 0.3252 0.0000 | 8.43  | 9.91  | 5.79         |
| Y unit 2\|centre6        | 2211 | 0.04        | no       | 0.1424 0.1191 0.0000 | 0.3123 0.2805 0.0000 | 11.48 | 11.59 | 2.06         |

### 4front (APC_0004 (side, wall view), front face; px/mm along 15.1, across 15.5; boundary fit rms 3.7 px)

| Window                   | px    | min edge px | readable | raw lin RGB          | normalised lin RGB   | D1    | D3    | predicted D1 |
| ------------------------ | ----- | ----------- | -------- | -------------------- | -------------------- | ----- | ----- | ------------ |
| C unit 1\|centre6        | 5347  | 0.01        | no       | 0.0128 0.0648 0.1271 | 0.0660 0.3565 0.7885 | 10.52 | 7.17  | 3.47         |
| C unit 2\|centre6        | 5381  | 0.00        | no       | 0.0154 0.0716 0.1404 | 0.0793 0.3943 0.8709 | 12.62 | 9.40  | 3.45         |
| C unit 3\|centre6        | 5423  | 0.01        | no       | 0.0215 0.0847 0.1591 | 0.1106 0.4659 0.9870 | 16.19 | 12.88 | 3.65         |
| C unit 4\|centre6        | 5570  | 0.00        | no       | 0.0247 0.0952 0.1764 | 0.1268 0.5240 1.0947 | 18.76 | 15.42 | 3.73         |
| C unit 5\|centre6        | 5659  | 0.00        | no       | 0.0282 0.0867 0.1560 | 0.1448 0.4773 0.9678 | 16.57 | 15.96 | 2.53         |
| K block\|centre6         | 5976  | 16.14       | yes      | 0.0043 0.0035 0.0040 | 0.0219 0.0192 0.0250 | 4.06  | 3.74  | 0.39         |
| K pin 3 [C\|M]\|inset    | 1892  | 7.64        | yes      | 0.0198 0.0203 0.0231 | 0.1020 0.1118 0.1431 | 18.17 | 18.29 | 0.33         |
| M unit 1\|centre6        | 5701  | 0.01        | no       | 0.1163 0.0263 0.0560 | 0.5979 0.1450 0.3475 | 13.22 | 13.22 | 0.39         |
| M unit 2\|centre6        | 5841  | 0.00        | no       | 0.1167 0.0223 0.0491 | 0.6000 0.1225 0.3046 | 11.41 | 8.74  | 3.61         |
| W block\|centre6         | 5300  | 15.10       | yes      | 0.1654 0.1568 0.1369 | 0.8504 0.8630 0.8493 | 0.00  | 0.00  | 0.00         |
| W pin 1.1 [C\|C]\|inset  | 716   | 2.20        | yes      | 0.1000 0.1362 0.1669 | 0.5145 0.7494 1.0356 | 15.42 | 4.21  | 13.82        |
| W pin 12 [C\|C]\|centre3 | 2806  | 15.66       | yes      | 0.2738 0.2705 0.2264 | 1.4080 1.4886 1.4043 | 12.45 | 12.48 | 0.14         |
| W pin 12 [C\|C]\|inset   | 10288 | 7.53        | yes      | 0.2575 0.2618 0.2264 | 1.3242 1.4410 1.4043 | 11.75 | 12.10 | 1.43         |
| W pin 3 [C\|C]\|inset    | 1803  | 7.37        | yes      | 0.1768 0.1956 0.1918 | 0.9092 1.0765 1.1897 | 9.05  | 7.21  | 6.20         |
| W pin 3 [M\|M]\|inset    | 1916  | 7.71        | yes      | 0.1988 0.1756 0.1702 | 1.0223 0.9665 1.0562 | 7.95  | 5.82  | 7.12         |
| W pin 3 [Y\|Y]\|inset    | 1966  | 7.79        | yes      | 0.1694 0.1594 0.1272 | 0.8713 0.8770 0.7894 | 4.30  | 3.11  | 2.47         |
| W pin 6 [C\|C]\|centre3  | 2727  | 15.77       | yes      | 0.2347 0.2410 0.2131 | 1.2071 1.3264 1.3221 | 10.07 | 10.25 | 1.77         |
| W pin 6 [C\|C]\|inset    | 4558  | 7.41        | yes      | 0.2244 0.2359 0.2135 | 1.1538 1.2982 1.3245 | 10.07 | 10.25 | 3.10         |
| Y unit 1\|centre6        | 5871  | 0.01        | no       | 0.1558 0.1098 0.0018 | 0.8014 0.6045 0.0114 | 8.40  | 6.52  | 6.15         |
| Y unit 2\|centre6        | 5921  | 0.02        | no       | 0.1100 0.0901 0.0031 | 0.5656 0.4957 0.0195 | 11.02 | 3.27  | 9.71         |

### 5front (APC_0005 (side, oblique wall + top), front face; px/mm along 16.1, across 12.8; boundary fit rms 4.0 px)

| Window                   | px   | min edge px | readable | raw lin RGB          | normalised lin RGB   | D1    | D3    | predicted D1 |
| ------------------------ | ---- | ----------- | -------- | -------------------- | -------------------- | ----- | ----- | ------------ |
| C unit 1\|centre6        | 4859 | 0.01        | no       | 0.0118 0.0570 0.1135 | 0.0699 0.3670 0.8188 | 11.10 | 7.80  | 3.47         |
| C unit 2\|centre6        | 4870 | 0.02        | no       | 0.0137 0.0631 0.1255 | 0.0808 0.4060 0.9059 | 13.26 | 10.07 | 3.45         |
| C unit 3\|centre6        | 4883 | 0.01        | no       | 0.0197 0.0747 0.1427 | 0.1162 0.4809 1.0295 | 16.86 | 13.59 | 3.65         |
| C unit 4\|centre6        | 4910 | 0.01        | no       | 0.0208 0.0819 0.1544 | 0.1226 0.5268 1.1143 | 18.91 | 15.56 | 3.73         |
| C unit 5\|centre6        | 4939 | 0.01        | no       | 0.0301 0.0810 0.1438 | 0.1778 0.5211 1.0379 | 18.45 | 17.94 | 2.53         |
| K block\|centre6         | 5035 | 12.62       | yes      | 0.0041 0.0033 0.0040 | 0.0245 0.0213 0.0292 | 4.79  | 4.51  | 0.39         |
| K pin 3 [C\|M]\|inset    | 1654 | 8.06        | yes      | 0.0157 0.0163 0.0185 | 0.0929 0.1046 0.1338 | 17.05 | 17.18 | 0.33         |
| M unit 1\|centre6        | 4978 | 0.00        | no       | 0.1006 0.0225 0.0493 | 0.5937 0.1445 0.3557 | 13.20 | 13.21 | 0.39         |
| M unit 2\|centre6        | 4984 | 0.00        | no       | 0.1071 0.0204 0.0452 | 0.6326 0.1314 0.3260 | 12.85 | 10.13 | 3.61         |
| W block\|centre6         | 4844 | 12.47       | yes      | 0.1440 0.1341 0.1177 | 0.8504 0.8630 0.8493 | 0.00  | 0.00  | 0.00         |
| W pin 1.1 [C\|C]\|inset  | 641  | 2.36        | yes      | 0.0871 0.1195 0.1510 | 0.5141 0.7690 1.0896 | 16.07 | 5.19  | 13.82        |
| W pin 12 [C\|C]\|centre3 | 2460 | 12.55       | yes      | 0.2482 0.2440 0.2052 | 1.4655 1.5703 1.4806 | 13.71 | 13.74 | 0.14         |
| W pin 12 [C\|C]\|inset   | 9027 | 8.02        | yes      | 0.2322 0.2351 0.2046 | 1.3707 1.5128 1.4766 | 12.95 | 13.25 | 1.43         |
| W pin 3 [C\|C]\|inset    | 1629 | 7.90        | yes      | 0.1546 0.1740 0.1726 | 0.9128 1.1196 1.2454 | 10.31 | 8.36  | 6.20         |
| W pin 3 [M\|M]\|inset    | 1633 | 8.56        | yes      | 0.1799 0.1554 0.1513 | 1.0620 1.0001 1.0915 | 8.39  | 6.59  | 7.12         |
| W pin 3 [Y\|Y]\|inset    | 1663 | 8.14        | yes      | 0.1542 0.1407 0.1113 | 0.9107 0.9058 0.8034 | 5.03  | 3.72  | 2.47         |
| W pin 6 [C\|C]\|centre3  | 2443 | 12.52       | yes      | 0.2113 0.2143 0.1902 | 1.2474 1.3788 1.3720 | 10.97 | 11.15 | 1.77         |
| W pin 6 [C\|C]\|inset    | 4081 | 7.94        | yes      | 0.2011 0.2093 0.1914 | 1.1870 1.3467 1.3811 | 10.97 | 11.09 | 3.10         |
| Y unit 1\|centre6        | 4988 | 0.00        | no       | 0.1475 0.1004 0.0032 | 0.8706 0.6458 0.0234 | 8.43  | 7.46  | 6.15         |
| Y unit 2\|centre6        | 5002 | 0.00        | no       | 0.0936 0.0766 0.0028 | 0.5529 0.4930 0.0204 | 11.41 | 3.27  | 9.71         |

### 5top (APC_0005 (side, oblique wall + top), top face; px/mm along 15.9, across 8.2; boundary fit rms 2.6 px)

| Window                   | px   | min edge px | readable | raw lin RGB          | normalised lin RGB   | D1    | D3    | predicted D1 |
| ------------------------ | ---- | ----------- | -------- | -------------------- | -------------------- | ----- | ----- | ------------ |
| C unit 1\|centre6        | 1860 | 0.01        | no       | 0.0399 0.1260 0.2285 | 0.1138 0.3933 0.8176 | 13.12 | 10.96 | 2.60         |
| C unit 2\|centre6        | 1873 | 0.01        | no       | 0.0420 0.1381 0.2482 | 0.1200 0.4311 0.8882 | 15.14 | 13.09 | 2.56         |
| C unit 3\|centre6        | 1869 | 0.03        | no       | 0.0463 0.1562 0.2802 | 0.1321 0.4878 1.0025 | 17.88 | 15.60 | 2.69         |
| C unit 4\|centre6        | 1889 | 0.00        | no       | 0.0498 0.1754 0.3131 | 0.1420 0.5476 1.1202 | 20.43 | 18.07 | 2.75         |
| C unit 5\|centre6        | 1897 | 0.01        | no       | 0.0480 0.1597 0.2853 | 0.1369 0.4987 1.0210 | 18.36 | 18.67 | 0.51         |
| K block\|centre6         | 1927 | 22.30       | yes      | 0.0181 0.0179 0.0187 | 0.0517 0.0558 0.0669 | 9.04  | 8.80  | 0.85         |
| K pin 3 [C\|M]\|inset    | 628  | 7.82        | yes      | 0.0292 0.0285 0.0301 | 0.0832 0.0891 0.1077 | 14.98 | 14.77 | 0.87         |
| M unit 1\|centre6        | 1902 | 0.04        | no       | 0.2258 0.0517 0.1104 | 0.6442 0.1613 0.3949 | 17.05 | 16.99 | 0.47         |
| M unit 2\|centre6        | 1910 | 0.01        | no       | 0.2144 0.0469 0.0998 | 0.6117 0.1466 0.3571 | 15.27 | 12.51 | 4.15         |
| W block\|centre6         | 1855 | 22.05       | yes      | 0.2793 0.2665 0.2363 | 0.7970 0.8320 0.8454 | 0.00  | 0.00  | 0.00         |
| W pin 1.1 [C\|C]\|inset  | 245  | 2.09        | yes      | 0.2014 0.2573 0.2987 | 0.5746 0.8034 1.0689 | 12.04 | 5.65  | 13.25        |
| W pin 12 [C\|C]\|centre3 | 951  | 22.36       | yes      | 0.4719 0.4691 0.3941 | 1.3466 1.4645 1.4101 | 13.04 | 13.12 | 0.19         |
| W pin 12 [C\|C]\|inset   | 3468 | 7.90        | yes      | 0.4576 0.4610 0.3936 | 1.3058 1.4395 1.4084 | 12.57 | 13.16 | 1.49         |
| W pin 3 [C\|C]\|inset    | 634  | 7.18        | yes      | 0.3180 0.3446 0.3360 | 0.9075 1.0759 1.2022 | 8.19  | 8.00  | 6.12         |
| W pin 3 [M\|M]\|inset    | 637  | 7.56        | yes      | 0.3562 0.3180 0.3005 | 1.0163 0.9927 1.0754 | 7.10  | 7.35  | 7.43         |
| W pin 3 [Y\|Y]\|inset    | 637  | 6.96        | yes      | 0.2980 0.2800 0.2232 | 0.8503 0.8742 0.7985 | 5.49  | 4.37  | 2.66         |
| W pin 6 [C\|C]\|centre3  | 950  | 22.14       | yes      | 0.4136 0.4226 0.3682 | 1.1801 1.3194 1.3174 | 10.67 | 11.23 | 1.91         |
| W pin 6 [C\|C]\|inset    | 1568 | 7.67        | yes      | 0.4011 0.4165 0.3705 | 1.1445 1.3003 1.3257 | 10.44 | 11.34 | 3.14         |
| Y unit 1\|centre6        | 1914 | 0.01        | no       | 0.2657 0.2052 0.0041 | 0.7582 0.6407 0.0148 | 9.45  | 8.91  | 5.79         |
| Y unit 2\|centre6        | 1916 | 0.06        | no       | 0.2080 0.1733 0.0049 | 0.5935 0.5409 0.0176 | 5.21  | 5.57  | 2.06         |

### 6front (APC_0006 (oblique, wall + top), front face; px/mm along 15.1, across 13.8; boundary fit rms 3.7 px)

| Window                   | px   | min edge px | readable | raw lin RGB          | normalised lin RGB   | D1    | D3    | predicted D1 |
| ------------------------ | ---- | ----------- | -------- | -------------------- | -------------------- | ----- | ----- | ------------ |
| C unit 1\|centre6        | 4869 | 0.01        | no       | 0.0113 0.0554 0.1082 | 0.0718 0.3775 0.8120 | 11.79 | 8.45  | 3.47         |
| C unit 2\|centre6        | 4884 | 0.01        | no       | 0.0143 0.0619 0.1222 | 0.0912 0.4215 0.9165 | 14.04 | 10.86 | 3.45         |
| C unit 3\|centre6        | 4902 | 0.00        | no       | 0.0176 0.0703 0.1356 | 0.1121 0.4792 1.0171 | 16.81 | 13.51 | 3.65         |
| C unit 4\|centre6        | 4925 | 0.01        | no       | 0.0178 0.0764 0.1481 | 0.1135 0.5202 1.1109 | 18.67 | 15.30 | 3.73         |
| C unit 5\|centre6        | 4961 | 0.01        | no       | 0.0242 0.0761 0.1401 | 0.1541 0.5183 1.0513 | 18.39 | 17.78 | 2.53         |
| K block\|centre6         | 5050 | 13.59       | yes      | 0.0043 0.0038 0.0044 | 0.0274 0.0259 0.0331 | 3.54  | 3.38  | 0.39         |
| K pin 3 [C\|M]\|inset    | 1650 | 7.50        | yes      | 0.0145 0.0147 0.0162 | 0.0925 0.1002 0.1215 | 16.14 | 16.26 | 0.33         |
| M unit 1\|centre6        | 4984 | 0.01        | no       | 0.1005 0.0212 0.0484 | 0.6398 0.1442 0.3630 | 14.06 | 14.09 | 0.39         |
| M unit 2\|centre6        | 5002 | 0.00        | no       | 0.1106 0.0212 0.0465 | 0.7040 0.1445 0.3489 | 15.19 | 12.25 | 3.61         |
| W block\|centre6         | 4849 | 13.40       | yes      | 0.1336 0.1267 0.1132 | 0.8504 0.8630 0.8493 | 0.00  | 0.00  | 0.00         |
| W pin 1.1 [C\|C]\|inset  | 647  | 2.23        | yes      | 0.0810 0.1098 0.1429 | 0.5155 0.7481 1.0723 | 16.18 | 5.03  | 13.82        |
| W pin 12 [C\|C]\|centre3 | 2471 | 13.48       | yes      | 0.2358 0.2309 0.1978 | 1.5013 1.5727 1.4837 | 13.56 | 13.60 | 0.14         |
| W pin 12 [C\|C]\|inset   | 9069 | 7.48        | yes      | 0.2214 0.2239 0.1978 | 1.4099 1.5252 1.4842 | 12.89 | 13.28 | 1.43         |
| W pin 3 [C\|C]\|inset    | 1630 | 7.42        | yes      | 0.1451 0.1600 0.1608 | 0.9238 1.0902 1.2065 | 9.19  | 7.47  | 6.20         |
| W pin 3 [M\|M]\|inset    | 1666 | 7.52        | yes      | 0.1830 0.1602 0.1584 | 1.1650 1.0912 1.1887 | 9.63  | 8.54  | 7.12         |
| W pin 3 [Y\|Y]\|inset    | 1673 | 7.52        | yes      | 0.1620 0.1494 0.1198 | 1.0312 1.0175 0.8987 | 6.42  | 5.59  | 2.47         |
| W pin 6 [C\|C]\|centre3  | 2462 | 13.44       | yes      | 0.1959 0.1987 0.1795 | 1.2473 1.3538 1.3466 | 10.33 | 10.59 | 1.77         |
| W pin 6 [C\|C]\|inset    | 4089 | 7.47        | yes      | 0.1869 0.1944 0.1806 | 1.1899 1.3246 1.3547 | 10.32 | 10.58 | 3.10         |
| Y unit 1\|centre6        | 5009 | 0.00        | no       | 0.1519 0.1061 0.0019 | 0.9671 0.7231 0.0142 | 10.48 | 10.16 | 6.15         |
| Y unit 2\|centre6        | 5031 | 0.01        | no       | 0.1008 0.0826 0.0019 | 0.6419 0.5627 0.0143 | 10.95 | 5.33  | 9.71         |

### 6top (APC_0006 (oblique, wall + top), top face; px/mm along 14.7, across 6.0; boundary fit rms 1.7 px)

| Window                   | px   | min edge px | readable | raw lin RGB          | normalised lin RGB   | D1    | D3    | predicted D1 |
| ------------------------ | ---- | ----------- | -------- | -------------------- | -------------------- | ----- | ----- | ------------ |
| C unit 1\|centre6        | 1264 | 0.02        | no       | 0.0332 0.0993 0.1790 | 0.1252 0.4079 0.8346 | 13.93 | 11.76 | 2.60         |
| C unit 2\|centre6        | 1264 | 0.03        | no       | 0.0348 0.1084 0.1956 | 0.1311 0.4452 0.9119 | 15.86 | 13.78 | 2.56         |
| C unit 3\|centre6        | 1269 | 0.01        | no       | 0.0385 0.1226 0.2186 | 0.1452 0.5036 1.0193 | 18.56 | 16.28 | 2.69         |
| C unit 4\|centre6        | 1277 | 0.04        | no       | 0.0436 0.1393 0.2471 | 0.1645 0.5722 1.1524 | 21.37 | 18.99 | 2.75         |
| C unit 5\|centre6        | 1278 | 0.02        | no       | 0.0437 0.1368 0.2390 | 0.1647 0.5619 1.1145 | 20.95 | 21.25 | 0.51         |
| K block\|centre6         | 1308 | 16.47       | yes      | 0.0219 0.0206 0.0224 | 0.0826 0.0845 0.1046 | 14.59 | 14.32 | 0.85         |
| K pin 3 [C\|M]\|inset    | 429  | 7.37        | yes      | 0.0283 0.0282 0.0297 | 0.1067 0.1160 0.1387 | 18.87 | 18.69 | 0.87         |
| M unit 1\|centre6        | 1294 | 0.01        | no       | 0.1934 0.0481 0.0976 | 0.7289 0.1975 0.4550 | 20.61 | 20.55 | 0.47         |
| M unit 2\|centre6        | 1299 | 0.02        | no       | 0.1919 0.0448 0.0897 | 0.7231 0.1841 0.4181 | 19.71 | 16.64 | 4.15         |
| W block\|centre6         | 1254 | 16.24       | yes      | 0.2115 0.2026 0.1813 | 0.7970 0.8320 0.8454 | 0.00  | 0.00  | 0.00         |
| W pin 1.1 [C\|C]\|inset  | 169  | 1.83        | no       | 0.1569 0.1963 0.2301 | 0.5914 0.8061 1.0730 | 11.85 | 5.77  | 13.25        |
| W pin 12 [C\|C]\|centre3 | 644  | 16.34       | yes      | 0.3680 0.3649 0.3100 | 1.3871 1.4989 1.4458 | 13.46 | 13.54 | 0.19         |
| W pin 12 [C\|C]\|inset   | 2346 | 7.20        | yes      | 0.3555 0.3591 0.3122 | 1.3399 1.4750 1.4559 | 12.98 | 13.54 | 1.49         |
| W pin 3 [C\|C]\|inset    | 426  | 6.32        | yes      | 0.2364 0.2608 0.2561 | 0.8910 1.0711 1.1943 | 8.28  | 7.97  | 6.12         |
| W pin 3 [M\|M]\|inset    | 431  | 7.17        | yes      | 0.3060 0.2742 0.2623 | 1.1531 1.1261 1.2233 | 9.26  | 10.07 | 7.43         |
| W pin 3 [Y\|Y]\|inset    | 434  | 6.52        | yes      | 0.2622 0.2480 0.2012 | 0.9881 1.0184 0.9385 | 6.81  | 6.49  | 2.66         |
| W pin 6 [C\|C]\|centre3  | 641  | 16.30       | yes      | 0.3127 0.3176 0.2833 | 1.1784 1.3046 1.3210 | 10.22 | 10.74 | 1.91         |
| W pin 6 [C\|C]\|inset    | 1058 | 6.86        | yes      | 0.3016 0.3138 0.2843 | 1.1368 1.2886 1.3257 | 10.20 | 11.01 | 3.14         |
| Y unit 1\|centre6        | 1300 | 0.01        | no       | 0.2383 0.1846 0.0071 | 0.8979 0.7582 0.0329 | 12.68 | 11.91 | 5.79         |
| Y unit 2\|centre6        | 1306 | 0.01        | no       | 0.1914 0.1583 0.0088 | 0.7213 0.6503 0.0411 | 8.44  | 8.60  | 2.06         |

## Lateral-bleed coupon A: EXPLORATORY (post hoc, data already seen, cannot confirm or reject the pre-registration)

Made after the pre-registered result (INCONCLUSIVE, controls fail). Same windows and masks, nothing moved or tuned; tables are exploratory, there is no verdict here. Lighting correction: per channel, divide the reading by the white paper beside the strip at the same position along the strip (patch 26 px wide, shifted right of the strip), relative to the paper beside the W block; the W block is then set to its 1D value. The paper is a different plane from the pins, so this is an approximation. The correction uses no pin reading. Black is a separate model issue (K controls are not expected to pass from lighting alone). JPG faces (IMG_2800, IMG_2801) are Display P3 JPEG converted to linear sRGB, tone-mapped by the phone, so they are less trustworthy than RAW.

### Lighting flatness: W 12 mm centre3 control (D1 vs 1D) and K readings, before (norm) and after (corr) the paper correction

| Face   | W12c3 / W block (r g b) | paper(55 mm)/paper(7.5 mm) (r g b) | W12c3 D1 norm -> corr | K pin D1 norm -> corr | K block D1 norm -> corr |
| ------ | ----------------------- | ---------------------------------- | --------------------- | --------------------- | ----------------------- |
| 1top   | 1.302 1.330 1.287       | 1.198 1.211 1.158                  | 6.7 -> 2.2            | 4.3 -> 5.3            | 5.1 -> 3.9              |
| 2top   | 1.039 1.049 1.017       | 0.961 0.979 0.940                  | 2.2 -> 1.7            | 3.8 -> 5.7            | 5.8 -> 3.3              |
| 4front | 1.655 1.726 1.653       | 1.425 1.500 1.517                  | 12.5 -> 4.2           | 18.3 -> 14.4          | 4.1 -> 4.9              |
| 5front | 1.723 1.820 1.743       | 1.509 1.620 1.604                  | 13.7 -> 3.2           | 17.1 -> 12.8          | 4.8 -> 5.9              |
| 5top   | 1.689 1.760 1.668       | 1.505 1.588 1.576                  | 13.0 -> 3.4           | 15.0 -> 11.2          | 9.0 -> 13.3             |
| 6front | 1.766 1.822 1.747       | 1.776 1.815 1.785                  | 13.6 -> 1.5           | 16.1 -> 9.5           | 3.5 -> 2.9              |
| 6top   | 1.739 1.802 1.711       | 1.734 1.796 1.740                  | 13.5 -> 1.1           | 18.9 -> 12.0          | 14.6 -> 12.9            |
| 7front | 1.044 1.001 1.011       | 1.078 1.078 1.080                  | 2.5 -> 2.8            | 7.8 -> 8.0            | 9.1 -> 9.0              |
| 7top   | 1.043 1.052 1.059       | 1.078 1.078 1.080                  | 1.2 -> 0.7            | 2.3 -> 2.5            | 9.2 -> 9.2              |
| 8front | 0.767 0.761 0.769       | 1.078 1.078 1.068                  | 6.0 -> 7.7            | 8.5 -> 8.6            | 9.9 -> 9.9              |
| 8top   | 1.041 1.051 1.044       | 1.066 1.066 1.068                  | 1.3 -> 0.8            | 3.4 -> 3.5            | 9.2 -> 9.2              |

### Corrected D1 / D3 of the W pins per face (D1 vs 1D, D3 vs 3D), mean and sd over the 7 RAW faces, and over the 4 JPG faces

| Window | pre-registered predicted D1 | 1top | 2top | 4front | 5front | 5top | 6front | 6top | 7front | 7top | 8front | 8top | RAW mean D1 +- sd | RAW mean D3 +- sd | JPG mean D1 / D3 | closer to |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| W pin 1.1 [C|C] inset | 13.82 | 13.5 / 0.6 | 13.2 / 1.0 | 13.7 / 1.1 | 14.6 / 1.7 | 10.0 / 4.2 | 14.6 / 2.3 | 9.9 / 4.9 | 24.0 / 9.9 | 16.1 / 3.4 | 23.7 / 10.2 | 15.7 / 3.0 | 12.8 +- 2.0 | 2.3 +- 1.7 | 19.9 / 6.6 | 3D |
| W pin 3 [C|C] inset | 6.2 | 5.6 / 1.3 | 6.1 / 1.4 | 4.3 / 3.2 | 4.7 / 2.5 | 2.5 / 4.2 | 5.3 / 1.9 | 3.8 / 2.4 | 13.1 / 7.2 | 7.7 / 1.6 | 13.9 / 8.3 | 7.7 / 1.8 | 4.6 +- 1.2 | 2.4 +- 1.0 | 10.6 / 4.7 | 3D |
| W pin 6 [C|C] inset | 3.1 | 3.3 / 1.6 | 3.0 / 1.4 | 2.3 / 3.9 | 1.5 / 2.9 | 2.5 / 5.0 | 2.8 / 2.4 | 1.0 / 2.6 | 8.9 / 6.1 | 3.6 / 0.6 | 10.4 / 7.8 | 3.5 / 0.5 | 2.4 +- 0.8 | 2.8 +- 1.2 | 6.6 / 3.8 | 1D |
| W pin 12 [C|C] inset | 1.43 | 2.4 / 2.3 | 1.9 / 1.9 | 2.9 / 3.6 | 1.8 / 2.4 | 2.5 / 3.7 | 2.1 / 1.5 | 0.9 / 1.1 | 4.2 / 3.4 | 1.8 / 0.5 | 8.8 / 8.0 | 1.3 / 0.5 | 2.1 +- 0.6 | 2.4 +- 1.0 | 4.0 / 3.1 | 1D |
| W pin 3 [M|M] inset | 7.12 | 6.8 / 2.6 | 7.4 / 1.8 | 6.8 / 3.1 | 6.8 / 3.8 | 4.1 / 5.8 | 8.2 / 2.8 | 6.8 / 1.7 | 18.2 / 11.1 | 10.0 / 2.7 | 22.8 / 17.6 | 10.2 / 2.8 | 6.7 +- 1.3 | 3.1 +- 1.4 | 15.3 / 8.6 | 3D |
| W pin 3 [Y|Y] inset | 2.47 | 3.7 / 2.4 | 3.9 / 2.7 | 2.2 / 3.2 | 1.9 / 3.2 | 2.2 / 4.0 | 5.5 / 4.0 | 4.8 / 3.6 | 10.0 / 7.6 | 5.6 / 4.1 | 16.8 / 15.2 | 5.6 / 3.5 | 3.5 +- 1.4 | 3.3 +- 0.6 | 9.5 / 7.6 | 3D |
| W pin 6 [C|C] centre3 | 3.1 | 2.5 / 1.5 | 2.2 / 1.4 | 2.7 / 4.0 | 2.0 / 3.4 | 3.4 / 5.0 | 2.2 / 2.6 | 0.8 / 2.5 | 6.5 / 5.0 | 2.7 / 0.9 | 8.3 / 7.0 | 2.7 / 1.3 | 2.3 +- 0.8 | 2.9 +- 1.3 | 5.1 / 3.6 | 1D |
| W pin 12 [C|C] centre3 | 1.43 | 2.2 / 2.2 | 1.7 / 1.8 | 4.2 / 4.3 | 3.2 / 3.3 | 3.4 / 3.5 | 1.5 / 1.5 | 1.1 / 1.2 | 2.8 / 2.8 | 0.7 / 0.5 | 7.7 / 7.7 | 0.8 / 0.8 | 2.5 +- 1.1 | 2.6 +- 1.1 | 3.0 / 3.0 | 1D |

### Channel ratios inside the pins (raw reading, relative to the W block of the same photo: independent of the overall light level, sensitive only to colour casts of the lighting)

rho_rg = (r/g)_pin / (r/g)_Wblock, rho_gb likewise. 1D value is 1.00 for all pins (plain white); 3D is from the 3D model. Mean +- sd over the 7 RAW faces; the 4 JPG faces in the last column.

| Pin | rho_rg measured RAW | rho_rg 3D | rho_gb measured RAW | rho_gb 3D | JPG rho_rg / rho_gb |
|---|---|---|---|---|---|
| W pin 1.1 [C|C] inset | 0.729 +- 0.035 | 0.752 | 0.735 +- 0.036 | 0.759 | 0.554 / 0.630 |
| W pin 3 [C|C] inset | 0.869 +- 0.022 | 0.895 | 0.903 +- 0.014 | 0.897 | 0.822 / 0.823 |
| W pin 6 [C|C] inset | 0.916 +- 0.015 | 0.949 | 0.977 +- 0.014 | 0.950 | 0.910 / 0.903 |
| W pin 12 [C|C] inset | 0.944 +- 0.016 | 0.976 | 1.019 +- 0.011 | 0.977 | 0.978 / 0.964 |
| W pin 3 [M|M] inset | 1.074 +- 0.008 | 1.081 | 0.918 +- 0.017 | 0.906 | 1.209 / 0.829 |
| W pin 3 [Y|Y] inset | 1.019 +- 0.008 | 1.043 | 1.103 +- 0.010 | 1.038 | 1.093 / 1.195 |
| W pin 6 [C|C] centre3 | 0.936 +- 0.012 | 0.968 | 0.999 +- 0.011 | 0.971 | 0.935 / 0.931 |
| W pin 12 [C|C] centre3 | 0.967 +- 0.014 | 0.997 | 1.044 +- 0.009 | 0.997 | 1.008 / 0.995 |

### W pin 3 mm [Y|Y] (pre-registered cell: much darker than both models on the overhead photos)

| Face   | raw pin / W block (r g b) | paper at the pin / paper at the W block (r g b) | corrected D1 / D3 | 3D ratio (r g b)  |
| ------ | ------------------------- | ----------------------------------------------- | ----------------- | ----------------- |
| 1top   | 0.699 0.685 0.628         | 0.649 0.659 0.645                               | 3.7 / 2.4         | 0.999 0.958 0.923 |
| 2top   | 0.595 0.577 0.528         | 0.589 0.580 0.572                               | 3.9 / 2.7         | 0.999 0.958 0.923 |
| 4front | 1.026 1.018 0.929         | 0.945 0.935 0.873                               | 2.2 / 3.2         | 0.996 0.963 0.924 |
| 5front | 1.071 1.051 0.945         | 0.980 0.966 0.876                               | 1.9 / 3.2         | 0.996 0.963 0.924 |
| 5top   | 1.067 1.051 0.945         | 0.983 0.955 0.866                               | 2.2 / 4.0         | 0.999 0.958 0.923 |
| 6front | 1.213 1.179 1.058         | 1.433 1.415 1.380                               | 5.5 / 4.0         | 0.996 0.963 0.924 |
| 6top   | 1.240 1.224 1.110         | 1.420 1.409 1.373                               | 4.8 / 3.6         | 0.999 0.958 0.923 |
| 7front | 0.942 0.803 0.640         | 1.049 1.021 0.997                               | 10.0 / 7.6        | 0.996 0.963 0.924 |
| 7top   | 0.981 0.950 0.834         | 1.049 1.021 0.997                               | 5.6 / 4.1         | 0.999 0.958 0.923 |
| 8front | 0.588 0.516 0.418         | 1.030 1.045 1.008                               | 16.8 / 15.2       | 0.996 0.963 0.924 |
| 8top   | 0.974 0.949 0.822         | 1.019 1.033 0.997                               | 5.6 / 3.5         | 0.999 0.958 0.923 |

## Plate v3 A' (geometry A'), real print, photos of 2026-12-06 (set D diffuse light; set N natural light, not measured)

Fresh pre-registered test set (`project/test-prints/plate-v3-A/predictions.md`). Set D: 8 DNG (APC_0010 to 0017, GPS removed, `data/photos/`), measured with `app/sims/plate_a_measure.sim.ts` from the clicks in `data/measurements/plate_v3_A/clicks_D.json`. Per-window records (560: every window of the 13 photo-pieces, raw linear reading, pixel count, clip and crush fractions, readability, pair-normalised value on the model footing, prediction, dE00 and paper value per frame set) are in `measurements.json` under print "Plate v3 A' (geometry A', fresh test set, pre-registered)", written by `scripts/plate_v3_A/ledger.py`. Normalisation: the raw readings carry none; the primary normalisation is the pin pair of the app (`v = RK + q (RW - RK)`, gamma 1), the secondary the paper strip (A and B only). Results and verdict: `project/test-prints/plate-v3-A/RESULTS.md` (print unusable: controls 1, 3, 4 fail; primary overall median 6.11 dE00). Set N (APC_0018 to 0034) is in `data/photos/` but no window was read.

## DNG decoder vignette flag (2026-12-06) and set D re-processed (controls only)

The app's DNG decoder skipped the required lens-vignetting opcode (OpcodeList3, FixVignetteRadial: gain 1.66 at r = 0.5, 3.98 at the corners) and kept 192 zero padding columns (see `docs/raw-photos.md`, `docs/bambu-studio-notes.md` "Our own mistakes"). Every ledger entry whose pixels came through that decoder carries `"decoder_vignette": "uncorrected (...)"` in `measurements.json` (840 entries; values not changed):

- "Lateral-bleed coupon A": APC_0001, 0002, 0004, 0005, 0006 (140 entries, decoded with `bleed_decode.ts`, the app reader);
- "Lateral-bleed coupon A (exploratory)": the APC_0001 to 0006 RAW faces (140 entries); its JPG faces (IMG_2800, IMG_2801, 80 entries) are not affected;
- "Plate v3 A'" set D: APC_0010 to 0012 and 0014 to 0017 (560 entries).

Not affected (no DNG): prints 1 to 11 above (photos IMG_xxxx, JPG/HEIC), and the set N photos (APC_0018 to 0034 were not measured). No fitted model used DNG-decoded data: `app/src/assets/model_cone.json` was fitted on 2026-12-03 (joint wall and wedge fit on the IMG photos), a day before the first DNG decoder commit (2026-12-04, 8963a8d) and the first APC photo; nothing since was refitted on the bleed coupon or set D (they were scored, not fitted). Nothing is refitted by this change.

Set D re-processed after the decoder fix (post hoc, not a fresh test set, exploratory; the registered outcome PRINT UNUSABLE stands): per-window readings (raw linear sRGB, pixel count, clip and crush fractions, readability, projected windows, paper cells with their drop reasons) of the 13 photo-pieces are in `plate_v3_A/D_vigfix/*.json`; normalisation: none at the reading level (as in `D_centre`, whose entries above are flagged); paper strips by the rule of `project/test-prints/plate-v3-A/predictions.md` (erratum of 2026-12-06). Controls 1 to 4 only, in `plate_v3_A/controls_D_vigfix.json`; no dE00 was computed. Scripts: `app/sims/plate_a_measure.sim.ts` (`PAPER_RULE=1`), `app/sims/plate_a_controls.sim.ts`. Primary set: K/W pinMid 0.085, pinTop 0.094 (before 0.097, 0.100); paper strips F A 33.2%, F B 84.7%, T A 4.3%, T B not evaluable (0 of 8 cells), T C 1.7% (before 22.1, 21.8, 12.8, 27.2, 11.0%); control 4 median 5.4%, max 9.0% (before 4.5%, 31.1%).

## Print V piece V1 (2026-12-08): front photos APC_0036, 0037, 0045, 0046 and overhead photos APC_0035, 0043, 0044

Print V (`project/test-prints/black-V/`, plan 5.2). Seven DNG frames of piece V1 (GPS removed, `data/photos/`): four front (F) and three overhead (T). All 66 V1 windows are measured (34 face windows: 10 pins and 24 skins; 32 tile windows: 8 bare halves and 24 tiles), nothing excluded.

**Disclosure.** (1) Three photos (APC_0039, 0041, 0042) were received early and turned out to show piece V2; they were viewed whole at preview size, qualitatively only (colour impression: dark navy, dark olive, pale blue). No V2 window was read or measured, the DNGs are not in git. (2) Five later photos (APC_0035, 0043 to 0046) came from a plate on which both pieces were printed; I looked at a 380 px thumbnail montage of the five to find the piece, and at magnified crops of V1 only. V2 does not appear in any of the five frames (one piece, units C, Y, W and K10W90 in each). The fit and its selection are automatic with pre-registered rules, so the predictions cannot be steered by this. Recorded as a disclosure.

**Procedure (frozen before any V2 photo is measured):** `app/sims/black_v_measure.sim.ts` (app RAW decoder at 2400 px with the vignette opcode, pinhole camera fitted from corner clicks with the principal point at the image centre, window statistic per `windows.json`, readability gate of plate A': fewer than 30 px or a pixel less than 2 px inside its own part; no window was gated), then `scripts/black_v/combine.py` (its docstring is the rule text: primary frame per view by the evenness rule, pair normalisation, patch index, no exclusion) and `scripts/black_v/ledger.py`. Clicks: `data/measurements/black_v/clicks_V1_*.json`. Per-frame readings and `V1_records.json` are in `data/measurements/black_v/`, the fit input is `project/test-prints/black-V/post-V1/measured-V1.json` (66 raw linear readings of the primary frame of each view), overlays are in `project/measurements/overlays/black_v/`. Ledger: 232 records in `measurements.json` under print "Print V piece V1 (black physics plan 5.2), photos" (it replaces the 68 records of the first front-only entry).

**Clicks.** F frames: the six corners of `vTargets` (base front corners at z 0 and 1, front-top corners of the first and last black pin), checks the other two corners of those pins; clicked by eye on 8 times magnified crops. T frames: the white pin tops merge with the white unit tops and the base back corners are white on white paper, so the T frames use the corners of the white unit tops at the two black pins, which are crisp (`worlds` in the clicks file: (152|149, 11|19, 11) and (107|104, 11|19, 11)), plus the base front corners (176.6, 8, 1), (79.4, 8, 1) and the K|W split corner at the right end (79.4, 27, 1.2); 9 fit points, checks (149, 11, 11) and (107, 19, 11). The same corner set is to be used for V2 (positions shifted by the piece offset). Camera fit rms and held-out check errors (px): F 0036 0.82 (2.8, 0.5), 0037 2.32 (0.8, 1.3), 0045 1.98 (4.7, 2.2), 0046 2.38 (3.2, 2.1); T 0043 2.21 (4.6, 6.8), 0044 1.92 (4.1, 0.5), 0035 1.58 (2.2, 1.5). One pixel is about 0.07 mm; windows are 2 to 3 mm.

**Classification** (rule in `combine.py`, no constants): the frame with the most even light along the row is primary. F (relative range of the three white pins' pinMid readings): 0046 0.126 (primary), 0045 0.127, 0037 0.166, 0036 0.835 (strong gradient). T (the same rule on the four bare white halves, fixed before any tile value was read): 0043 0.062 (primary), 0044 0.758, 0035 1.077. The primary front frame therefore changed from 0037 (first commit) to 0046 once the new frames arrived (0046 and 0045 are tied within 0.001; the rule picks 0046).

**Normalisation:** none at the reading level (raw linear sRGB; median per window, p30 for tile and bare windows as `windows.json` says); the fit sees the pair-normalised q = (v - RK) / (RW - RK) per channel with each window's own K and W reference windows of the same frame (pins for faces, bare halves for tiles), gamma 1. Across-frame agreement of q on a common nominal footing (K 0.02, W 0.8) in dE00 against the primary frame (24 windows each): F 0037 median 1.30 p90 1.89 max 1.91; F 0045 1.43, 3.46, 3.72; F 0036 3.50, 6.87, 9.82 (poorer light); T 0044 5.05, 6.52, 6.62; T 0035 4.64, 6.83, 7.77 (their bare-W readings differ by 76% and 108% along the row, so these are strong-gradient frames, a poorer-light test, not repeatability figures).

**Patch index** (reported for every window, nothing excluded; decision of 2026-12-08, made before any V2 window was measured: the patchy thin-black skins are the effect print V measures, so dropping them would remove the black-mix data and bias the deposit fit): s* = spread x sqrt(L), PI = s* / median s* of the same-band uniform references (F: pinLow or pinMid pins; T: bareK or bareW windows) of the same frame. Primary frames: windows with PI > sqrt 2: F:skinK:3:1 1.94 and F:skinK:3:3 1.72 (K10W90 skins over the K core, 1 and 3 loops; spread 0.155 and 0.103 against 0.03 to 0.08 for the other K-backed skins), F:skinW:0:3 1.68, F:skinW:1:1 1.53, F:pinLow:4 1.50 (a W pin, gradient across it), T:bareK:3 1.56, T:tileK:1:3 1.52, T:tileK:2:1 to 2:3 1.68 to 1.74 (W unit tiles over K), T:tileK:3:2 1.79, T:tileW:3:1 to 3:3 1.44 to 1.66; the K10W90 2-loop skin is even (0.71, spread 0.042). The 1- and 3-loop K10W90 face columns show horizontal grey and black stripes (crop `V1_F_APC_0046_K10W90_crop.png`); the K pins read PI 0.72 and 0.78, the base looks even.

Per-window values of the two primary frames (the fit input):

| window      | frame | raw linear (r g b)   | n px | spread | PI   | q (r g b)          |
| ----------- | ----- | -------------------- | ---- | ------ | ---- | ------------------ |
| F:pinLow:0  | 0046  | 0.2483 0.2363 0.2141 | 861  | 0.041  | 1.30 | reference          |
| F:pinMid:0  | 0046  | 0.3169 0.2952 0.2523 | 929  | 0.021  | 1.00 | reference          |
| F:pinLow:1  | 0046  | 0.0114 0.0112 0.0122 | 576  | 0.104  | 0.72 | reference          |
| F:pinMid:1  | 0046  | 0.0136 0.0122 0.0127 | 618  | 0.100  | 0.99 | reference          |
| F:pinLow:2  | 0046  | 0.2175 0.2159 0.1909 | 868  | 0.033  | 1.00 | reference          |
| F:pinMid:2  | 0046  | 0.2939 0.2734 0.2240 | 928  | 0.017  | 0.80 | reference          |
| F:pinLow:3  | 0046  | 0.0119 0.0123 0.0129 | 576  | 0.109  | 0.78 | reference          |
| F:pinMid:3  | 0046  | 0.0140 0.0135 0.0147 | 624  | 0.099  | 1.02 | reference          |
| F:pinLow:4  | 0046  | 0.2226 0.2158 0.1980 | 866  | 0.050  | 1.50 | reference          |
| F:pinMid:4  | 0046  | 0.2949 0.2762 0.2412 | 935  | 0.023  | 1.08 | reference          |
| F:skinK:0:1 | 0046  | 0.0187 0.0312 0.0442 | 861  | 0.077  | 0.85 | 0.031 0.089 0.158  |
| F:skinW:0:1 | 0046  | 0.0569 0.1725 0.2315 | 929  | 0.036  | 1.23 | 0.143 0.567 0.913  |
| F:skinK:0:2 | 0046  | 0.0204 0.0517 0.0800 | 862  | 0.048  | 0.68 | 0.038 0.180 0.336  |
| F:skinW:0:2 | 0046  | 0.0314 0.1437 0.2194 | 931  | 0.040  | 1.24 | 0.059 0.465 0.863  |
| F:skinK:0:3 | 0046  | 0.0190 0.0584 0.0924 | 861  | 0.059  | 0.87 | 0.032 0.209 0.397  |
| F:skinW:0:3 | 0046  | 0.0249 0.1178 0.1899 | 931  | 0.060  | 1.68 | 0.037 0.373 0.740  |
| F:skinK:1:1 | 0046  | 0.0293 0.0357 0.0151 | 863  | 0.051  | 0.60 | 0.087 0.120 0.016  |
| F:skinW:1:1 | 0046  | 0.2535 0.1997 0.0000 | 930  | 0.039  | 1.53 | 0.856 0.718 -0.060 |
| F:skinK:1:2 | 0046  | 0.0668 0.0704 0.0103 | 865  | 0.049  | 0.81 | 0.269 0.289 -0.010 |
| F:skinW:1:2 | 0046  | 0.2758 0.2033 0.0000 | 929  | 0.032  | 1.29 | 0.936 0.732 -0.060 |
| F:skinK:1:3 | 0046  | 0.1120 0.1016 0.0060 | 861  | 0.067  | 1.35 | 0.488 0.442 -0.035 |
| F:skinW:1:3 | 0046  | 0.2738 0.2001 0.0000 | 934  | 0.034  | 1.33 | 0.928 0.719 -0.060 |
| F:skinK:2:1 | 0046  | 0.1134 0.1269 0.1361 | 863  | 0.030  | 0.68 | 0.494 0.563 0.692  |
| F:skinW:2:1 | 0046  | 0.2837 0.2699 0.2274 | 931  | 0.022  | 1.00 | 0.964 0.986 1.016  |
| F:skinK:2:2 | 0046  | 0.1621 0.1682 0.1701 | 865  | 0.031  | 0.83 | 0.730 0.766 0.883  |
| F:skinW:2:2 | 0046  | 0.2839 0.2678 0.2280 | 933  | 0.020  | 0.93 | 0.964 0.978 1.019  |
| F:skinK:2:3 | 0046  | 0.1770 0.1859 0.1824 | 866  | 0.030  | 0.82 | 0.803 0.853 0.952  |
| F:skinW:2:3 | 0046  | 0.2694 0.2578 0.2228 | 934  | 0.021  | 0.92 | 0.913 0.940 0.994  |
| F:skinK:3:1 | 0046  | 0.0339 0.0373 0.0457 | 865  | 0.155  | 1.94 | 0.104 0.123 0.177  |
| F:skinW:3:1 | 0046  | 0.0905 0.1017 0.1153 | 934  | 0.033  | 0.92 | 0.272 0.336 0.444  |
| F:skinK:3:2 | 0046  | 0.0598 0.0677 0.0799 | 864  | 0.042  | 0.71 | 0.227 0.272 0.362  |
| F:skinW:3:2 | 0046  | 0.0727 0.0829 0.0975 | 935  | 0.031  | 0.77 | 0.209 0.264 0.366  |
| F:skinK:3:3 | 0046  | 0.0592 0.0679 0.0805 | 865  | 0.103  | 1.72 | 0.224 0.273 0.365  |
| F:skinW:3:3 | 0046  | 0.0471 0.0521 0.0624 | 935  | 0.065  | 1.30 | 0.118 0.147 0.211  |
| T:bareK:0   | 0043  | 0.0109 0.0108 0.0133 | 777  | 0.105  | 0.96 | reference          |
| T:bareW:0   | 0043  | 0.2918 0.2988 0.3003 | 778  | 0.017  | 1.02 | reference          |
| T:tileK:0:1 | 0043  | 0.0160 0.0281 0.0463 | 786  | 0.068  | 0.96 | 0.018 0.060 0.115  |
| T:tileW:0:1 | 0043  | 0.0487 0.1815 0.2750 | 784  | 0.023  | 1.03 | 0.134 0.593 0.912  |
| T:tileK:0:2 | 0043  | 0.0177 0.0481 0.0894 | 795  | 0.046  | 0.84 | 0.024 0.129 0.265  |
| T:tileW:0:2 | 0043  | 0.0204 0.1383 0.2470 | 796  | 0.029  | 1.15 | 0.034 0.443 0.814  |
| T:tileK:0:3 | 0043  | 0.0174 0.0604 0.1121 | 804  | 0.056  | 1.14 | 0.023 0.172 0.344  |
| T:tileW:0:3 | 0043  | 0.0185 0.1311 0.2450 | 806  | 0.031  | 1.21 | 0.027 0.418 0.807  |
| T:bareK:1   | 0043  | 0.0101 0.0112 0.0131 | 792  | 0.102  | 0.93 | reference          |
| T:bareW:1   | 0043  | 0.2748 0.2900 0.2923 | 793  | 0.017  | 1.02 | reference          |
| T:tileK:1:1 | 0043  | 0.0317 0.0424 0.0164 | 810  | 0.058  | 0.98 | 0.082 0.112 0.012  |
| T:tileW:1:1 | 0043  | 0.2719 0.2290 0.0010 | 798  | 0.021  | 1.13 | 0.989 0.781 -0.043 |
| T:tileK:1:2 | 0043  | 0.0607 0.0710 0.0121 | 808  | 0.050  | 1.10 | 0.191 0.214 -0.003 |
| T:tileW:1:2 | 0043  | 0.2654 0.2084 0.0005 | 809  | 0.019  | 1.00 | 0.964 0.707 -0.045 |
| T:tileK:1:3 | 0043  | 0.0881 0.0948 0.0111 | 820  | 0.060  | 1.52 | 0.295 0.300 -0.007 |
| T:tileW:1:3 | 0043  | 0.2663 0.2092 0.0005 | 825  | 0.018  | 0.94 | 0.968 0.710 -0.045 |
| T:bareK:2   | 0043  | 0.0123 0.0130 0.0159 | 808  | 0.106  | 1.04 | reference          |
| T:bareW:2   | 0043  | 0.2850 0.3003 0.2950 | 805  | 0.015  | 0.95 | reference          |
| T:tileK:2:1 | 0043  | 0.0976 0.1271 0.1677 | 822  | 0.055  | 1.68 | 0.313 0.397 0.544  |
| T:tileW:2:1 | 0043  | 0.2831 0.3019 0.2989 | 816  | 0.013  | 0.79 | 0.993 1.005 1.014  |
| T:tileK:2:2 | 0043  | 0.1462 0.1822 0.2196 | 831  | 0.048  | 1.74 | 0.491 0.589 0.730  |
| T:tileW:2:2 | 0043  | 0.2821 0.3033 0.3005 | 829  | 0.012  | 0.74 | 0.989 1.010 1.020  |
| T:tileK:2:3 | 0043  | 0.1738 0.2103 0.2433 | 840  | 0.043  | 1.70 | 0.592 0.687 0.815  |
| T:tileW:2:3 | 0043  | 0.2910 0.3068 0.3041 | 838  | 0.012  | 0.75 | 1.022 1.022 1.033  |
| T:bareK:3   | 0043  | 0.0149 0.0150 0.0201 | 830  | 0.145  | 1.56 | reference          |
| T:bareW:3   | 0043  | 0.2790 0.2969 0.3070 | 827  | 0.016  | 0.98 | reference          |
| T:tileK:3:1 | 0043  | 0.0615 0.0802 0.1161 | 837  | 0.058  | 1.40 | 0.176 0.231 0.335  |
| T:tileW:3:1 | 0043  | 0.0757 0.0934 0.1271 | 836  | 0.047  | 1.62 | 0.230 0.278 0.373  |
| T:tileK:3:2 | 0043  | 0.0658 0.0856 0.1216 | 849  | 0.071  | 1.79 | 0.193 0.250 0.354  |
| T:tileW:3:2 | 0043  | 0.0768 0.0940 0.1288 | 849  | 0.048  | 1.66 | 0.234 0.280 0.379  |
| T:tileK:3:3 | 0043  | 0.0736 0.0938 0.1320 | 859  | 0.049  | 1.29 | 0.222 0.280 0.390  |
| T:tileW:3:3 | 0043  | 0.0852 0.1034 0.1387 | 854  | 0.040  | 1.44 | 0.266 0.313 0.414  |

## Print V piece V2 (2026-12-10): overhead photo APC_0039 (front photo APC_0042 dropped, APC_0041 unused)

Held-out piece V2 of Print V, measured with the frozen procedure of the V1 entry (`app/sims/black_v_measure.sim.ts`, `scripts/black_v/combine.py`, ledger `scripts/black_v/ledger_v2.py`). Photos APC_0039 (T), APC_0042 (F), APC_0041 (oblique, about 35 degrees elevation: not a registered view, not measured). DNGs not in git.

**T frame APC_0039** (hand-held, soft, a finger and paper in frame): the V1 T corner set shifted by (+12, +31) mm; clicks `data/measurements/black_v/clicks_V2.json`; camera rms 3.76 px, check errors 7.2 and 1.4 px (V1 T: 1.6 to 2.2 rms, checks up to 6.8). Only frame of its view, so it is primary (evenness 0.070 against 0.062 for V1 T). 24 windows (6 bare halves, 18 tiles), none gated; clipFrac and crushFrac 0 everywhere; fewest pixels 878. Normalisation: raw linear readings (median or p30 per `windows.json`); q = (v - RK) / (RW - RK) per channel with the window's own bare K and W halves, gamma 1. Overlay `project/measurements/overlays/black_v/V2_T_APC_0039.png`.

**F frame APC_0042 dropped** (lead rule, see `project/test-prints/black-V/post-V1/README.md`): neither click set put every reference window inside its pin (check errors 2.9 and 3.9 px but the K pin windows sit beside the pins; set B check errors 27.3 and 31.5 px). The per-window readings of both attempts are kept in `V2_F_APC_0042.json` and `V2_F_APC_0042_B.json` and were not used. Not in `measurements.json`.

Windows, with the registered per-window dE00 of each variant (V2 held-out score, `post-V1/scores-V2.json`):

| window      | raw linear (r g b)   | n px | spread | PI   | q (r g b)          | dE00 P0r | G0    | G1   | G2    |
| ----------- | -------------------- | ---- | ------ | ---- | ------------------ | -------- | ----- | ---- | ----- |
| T:bareK:4   | 0.0107 0.0124 0.0158 | 943  | 0.139  | 1.74 | reference          |          |       |      |       |
| T:bareW:4   | 0.2858 0.3165 0.3436 | 920  | 0.015  | 1.00 | reference          |          |       |      |       |
| T:tileK:4:1 | 0.0121 0.0143 0.0205 | 923  | 0.102  | 1.38 | 0.005 0.006 0.014  | 0.66     | 1.94  | 1.63 | 2.14  |
| T:tileW:4:1 | 0.0162 0.0223 0.0305 | 924  | 0.174  | 2.99 | 0.020 0.032 0.045  | 3.02     | 7.43  | 6.67 | 8.53  |
| T:tileK:4:2 | 0.0125 0.0154 0.0216 | 947  | 0.075  | 1.05 | 0.007 0.010 0.018  | 0.82     | 2.41  | 2.05 | 2.70  |
| T:tileW:4:2 | 0.0129 0.0153 0.0218 | 924  | 0.083  | 1.19 | 0.008 0.009 0.018  | 0.98     | 4.02  | 3.18 | 4.52  |
| T:tileK:4:3 | 0.0132 0.0163 0.0233 | 933  | 0.119  | 1.71 | 0.009 0.013 0.023  | 1.15     | 2.30  | 1.91 | 2.52  |
| T:tileW:4:3 | 0.0147 0.0191 0.0261 | 948  | 0.122  | 1.94 | 0.014 0.022 0.031  | 1.92     | 3.04  | 2.56 | 3.47  |
| T:bareK:5   | 0.0138 0.0142 0.0171 | 896  | 0.074  | 1.00 | reference          |          |       |      |       |
| T:bareW:5   | 0.2797 0.3109 0.3318 | 912  | 0.015  | 0.97 | reference          |          |       |      |       |
| T:tileK:5:1 | 0.0176 0.0183 0.0166 | 901  | 0.093  | 1.42 | 0.015 0.014 -0.002 | 2.73     | 1.83  | 0.96 | 1.69  |
| T:tileW:5:1 | 0.0221 0.0212 0.0151 | 930  | 0.164  | 2.77 | 0.031 0.024 -0.006 | 5.18     | 10.61 | 7.67 | 10.40 |
| T:tileK:5:2 | 0.0171 0.0186 0.0181 | 905  | 0.065  | 0.99 | 0.013 0.015 0.003  | 2.26     | 2.76  | 1.85 | 2.54  |
| T:tileW:5:2 | 0.0161 0.0172 0.0170 | 912  | 0.073  | 1.11 | 0.009 0.010 -0.000 | 1.74     | 5.03  | 3.44 | 4.58  |
| T:tileK:5:3 | 0.0195 0.0205 0.0192 | 917  | 0.069  | 1.10 | 0.021 0.021 0.007  | 3.25     | 1.88  | 1.06 | 2.03  |
| T:tileW:5:3 | 0.0179 0.0186 0.0181 | 898  | 0.082  | 1.30 | 0.015 0.015 0.003  | 2.36     | 2.81  | 1.73 | 2.73  |
| T:bareK:6   | 0.0198 0.0200 0.0225 | 891  | 0.058  | 0.94 | reference          |          |       |      |       |
| T:bareW:6   | 0.2991 0.3297 0.3448 | 891  | 0.017  | 1.10 | reference          |          |       |      |       |
| T:tileK:6:1 | 0.1430 0.1840 0.2355 | 890  | 0.026  | 1.25 | 0.441 0.530 0.661  | 6.53     | 6.47  | 5.79 | 7.14  |
| T:tileW:6:1 | 0.2494 0.3197 0.3513 | 896  | 0.017  | 1.10 | 0.822 0.968 1.020  | 1.83     | 1.83  | 1.71 | 1.61  |
| T:tileK:6:2 | 0.1863 0.2465 0.3025 | 879  | 0.013  | 0.70 | 0.596 0.732 0.869  | 5.28     | 5.23  | 4.89 | 5.88  |
| T:tileW:6:2 | 0.2241 0.3127 0.3540 | 887  | 0.015  | 0.98 | 0.731 0.945 1.029  | 2.64     | 2.64  | 2.51 | 2.32  |
| T:tileK:6:3 | 0.2034 0.2736 0.3228 | 878  | 0.015  | 0.89 | 0.657 0.819 0.932  | 4.60     | 4.56  | 4.53 | 5.16  |
| T:tileW:6:3 | 0.2269 0.3093 0.3496 | 881  | 0.012  | 0.78 | 0.741 0.934 1.015  | 3.44     | 3.43  | 3.95 | 3.88  |

## Camera check: RAW readings of plain single-filament surfaces against the published hex (2026-12-10; exploratory, not a test set, no model decision depends on it)

Question: how close are our processed RAW readings to the expected colours of plain filament surfaces and the paper. Script `scripts/camera_check/camera_check.py`, per-frame values in `scripts/camera_check/camera_check_results.json`. Nothing was fitted or selected. No V2 photo was read.

**Data.** Plate v3 A' set D, vignette-fixed DNG readings (`plate_v3_A/D_vigfix/D10_T_A, D11_T_A, D12_T_A`: three overhead frames of piece A; piece B has no paper cells, F frames are flagged uneven light and the paper is a different plane than a wall). Solid single-filament windows on piece A: the 100% C, M, Y unit tops (`T:top:0, 2, 4`, 20 shell layers, over the black base) and the white and black reference pin tops (`T:pinTop:0, 2, 4` W; `1, 3, 5` K). Print V piece V1 (APC_0035/0036/0037/0043 to 0046) is not usable here: its readings carry no paper cells, its C, Y, W skins are 1 to 3 layers thick and translucent (the skin over K and over W differ a lot), and it has no solid M; only its W and K pins are solid (no paper, so no check).

**Normalisation.** Primary, paper: each channel divided by the paper strip of the same frame at the window's x (linear interpolation of the 8 cells), then times S. S = 0.9 is the repo convention for office paper (S = 1.0 treats the paper as a perfect white); the true paper colour is unknown, so the paper is a reference, not a known target. Lab: sRGB D65 as `app/src/lib/color.ts` (same constants), CIEDE2000. Secondary, pair (C, M, Y only): q = (v - RK) / (RW - RK) with the unit's own pins, v = 0.85 q (app WHITE_LEVEL footing), against the hex scaled by 0.85 in linear light. Hex: K `#0d110e` (Overture, published) and W `#ffffff` (Bambu) are published; Snapmaker C, M, Y have no published hex, the app uses the nominal process colours of its baked table (`#0086D6`, `#EC008C`, `#F4EE2A`), so for C, M, Y the hex is not a measurement of the filament. "L-matched" = dE00 after setting the reading's L* to the hex L*, i.e. the hue and chroma part only.

Paper normalisation, S = 0.9, median over 3 frames (Lab = measured L* a* b*; spread = max dE00 of a frame to the median, i.e. frame to frame repeatability):

| Filament (window) | Measured Lab                 | Hex Lab         | dE00 per frame (D10 / D11 / D12) | median dE00 | L-matched | spread   |
| ----------------- | ---------------------------- | --------------- | -------------------------------- | ----------- | --------- | -------- |
| C (unit top)      | 59.1 -8.6 -32.1              | 53.9 -0.8 -49.3 | 6.8 / 6.6 / 6.4                  | 6.6         | 4.5       | 0.3      |
| M (unit top)      | 49.6 44.2 -10.3              | 51.5 81.5 -8.5  | 10.1 / 10.4 / 9.9                | 10.1        | 10.0      | 0.4      |
| Y (unit top)      | 77.4 -11.6 73.3              | 91.9 -17.4 84.8 | 10.2 / 10.2 / 10.1               | 10.2        | 3.3       | 0.3      |
| W (pin 0)         | 94.1 -1.3 0.9                | 100.0 0.0 0.0   | 4.0 / 4.3 / 3.6                  | 4.0         | 2.1       | 1.3      |
| W (pin 2, pin 4)  | 93.0 0.0 1.5; 94.2 -1.0 1.4  | 100.0 0.0 0.0   | 4.4; 4.3 (medians)               | 4.4; 4.3    | 1.4; 1.9  | 1.3; 2.5 |
| K (pin 1)         | 24.8 -0.1 -3.5               | 4.7 -1.9 1.0    | 13.9 / 14.5 / 15.6               | 14.5        | 4.8       | 4.5      |
| K (pin 3, pin 5)  | 26.5 0.8 -3.2; 28.8 0.7 -1.0 | 4.7 -1.9 1.0    | 15.8; 17.0 (medians)             | 15.8; 17.0  | 5.5; 4.1  | 1.6; 2.4 |

With S = 1.0 the L* of every row rises by 2 to 3 (W 98.0, C 61.8, Y 80.7): dE00 W 2.4, C 8.4, M 9.5, Y 7.9, K 15.6. Pair normalisation (S = pair, vs hex x 0.85): C 56.0 -9.1 -35.7 vs 50.2 -0.7 -46.7 dE00 7.1; M 44.6 52.8 -12.9 vs 48.0 77.2 -8.1 dE00 7.8; Y 76.0 -10.9 77.2 vs 86.2 -16.5 80.3 dE00 7.6 (spread 0.6, 1.0, 1.4). Paper strip variation along the piece: 10 to 13% (green), paper level differs 13% between frames, paper is warm (R > G > B by 4 to 8%) so the per-channel division also removes a colour cast of the light.

Secondary, phone-processed JPG (IMG_2796/2797 mean, wedge bare strips, paper x0.9, section 11 above; not DNG, tone-mapped by the phone): C 57.8 -3.0 -42.6 dE00 3.8; M 47.7 54.0 -1.6 dE00 8.1; Y 80.6 -4.5 78.3 dE00 9.9; W 90.7 -1.8 0.8 dE00 6.1.

**Reading.** (1) Repeatability is good: C, M, Y 0.3 to 0.4 dE00 frame to frame (3 frames of one print under one setup; the K pin 4.5 is the near-black noise floor). The paper normalisation gives hue-consistent colours; the large paper variation along the strip (10 to 13%) is what limits it, and it is a different plane height than the tops. (2) W: L* 93 to 94 under S = 0.9 (98 under S = 1.0) with a* b* near zero: only the tone is off, with the hex white at 100 and an unknown paper reflectance, W and paper are about equal, so the tone offset cannot be told from the paper's own reflectance. (3) K: L* 25 to 29 against the hex 4.7, an L* offset of 20 with hue within 5: the K pin reading already flagged by control 1 (K/W pin ratio 0.085 to 0.094 instead of the expected about 0.03; cause not settled here), probably not the camera alone; with that offset removed the dE00 is 4 to 6. K is therefore not a usable camera reference here. (4) C, M, Y: the hue and chroma gaps (M a* 44 against 82, C b* -32 against -49) are large and the same in the JPG (M a* 54, C b* -43) and in pair normalisation, so they look like properties of the print against the nominal process hex, not of the camera (the hex is a nominal value that a PLA surface may not reach; see `project/research/precalibration-prior.md` line 125). The RAW surfaces are less saturated than the phone JPG (M a* 44 against 54, C b* -32 against -43), partly the phone's own saturation boost, partly S. Y and W are tone offsets mainly (Y L-matched 3.3). (5) Cannot be separated: whether the remaining C, M and Y offset is the hex or the camera; only W and K are known targets, and they carry the pin and paper caveats above.

**Caveats.** One print, one piece, three frames of one setup (frame spread is repeatability, not accuracy under other lighting); the window reading is the app's p30 statistic (10 to 50 percentile for tops), which biases glossy tops; top-glare warnings on D10 to D12 (units 1, 3, 5); D10 to D12 were scored in the pre-registered set D evaluation, this check reuses them and picks nothing from them.

## v2 takeover scoring (2026-12-11)

No new measurement. The existing ledger values of the calibration check print (IMG_2774 face boxes, paper x0.9 primary and paper+K secondary) and the model test print (IMG_2751, W nub x0.85) were scored against the committed v1 and v2 predictions; per-swatch dE00 of both models: `project/research/v2-takeover-predictions/scores.json`; results: `project/research/v2-takeover-results.md`.

## Stage 0 of the v2 fair test: paper cells of the fold photos (2026-12-11)

Plan: `project/research/v2-fair-test-plan.md`; outputs and checks: `project/research/v2-fair-test/stage0/`. Script `app/sims/fair_stage0.sim.ts`, per-cell records in `measurements.json` under print "Stage 0 of the v2 fair test: paper cells of fold photos" (40 entries) and in `stage0/paper.json`. Exploratory; no fit, no locked set, no sample window read, no model decision depends on it.

New measurement: three strips of 8 paper cells on RAW frames of print V, read from the DNG files (APC_0043 and APC_0046 from `data/photos/`; APC_0039 from a copy outside git, sha256 `e6429fda27f4866662bb242ef8ecf58ee3faee30aedd865fb66ddf0389cba56b`). Pixel boxes placed by eye on the decoded upright image (readDngFile at 2400 px, vignette fix); overlays `project/measurements/overlays/v2_fair_stage0/paper_*.png`. Normalisation: none at the reading level (per-channel median of linear sRGB); the paper is a reference, not a known target. Usable = clip fraction at most 0.05 (`PAPER_CLIP_MAX`).

| photo           | strip    | cells usable | paper luminance min to max | max / min |
| --------------- | -------- | ------------ | -------------------------- | --------- |
| APC_0043 (V1 T) | above    | 8 of 8       | 0.360 to 0.373             | 1.04      |
| APC_0043 (V1 T) | below    | 8 of 8       | 0.295 to 0.316             | 1.07      |
| APC_0046 (V1 F) | in front | 8 of 8       | 0.335 to 0.350             | 1.04      |
| APC_0039 (V2 T) | above    | 8 of 8       | 0.365 to 0.388             | 1.06      |
| APC_0039 (V2 T) | below    | 8 of 8       | 0.320 to 0.363             | 1.13      |

Derived (reading / paper, luminance, stored readings of the bare W halves over the nearest cell in x): V1 T below strip 0.942, 0.968, 1.007, 0.975 (above strip 0.78 to 0.82); V2 T below strip 0.968, 0.939, 0.939 (above strip 0.83 to 0.86). The two strips of one frame differ by 8 to 18 % (light gradient), so the ratio depends on which strip is used. Other W-top over paper ratios, from readings already in the ledger (same formula): plate A' D10 to D12 W pin tops 0.914 to 0.991 (median 0.939, 9 values); coupon A W block on the overhead frames 0.967 and 0.982; wedge photo 1 (JPEG p30, secondary) 0.789 to 1.047. All RAW top values together: median 0.950, range 0.914 to 1.007 (18 values). Per-value tables: `stage0/paper.json`, `stage0/README.md`.

The P3-corrected values of the JPEG sets (IMG_2751 stored medians, wedge photos 1 to 3) are a derived matrix correction, not a new measurement; they are in `stage0/manifest.json` (stored and corrected linear values of every window, with the source file hashes).

<!-- T1_APC_0048 -->

### T1 (as printed), frozen v1 check (release plan R7): APC_0048.dng

16 windows read from APC_0048.dng (sha256 367f3139cc06345539a7db7d8f85f18627ab69eb3bcae663e5399edf48bc198a) with the clicks of the dev page, by `app/sims/t1_score.sim.ts` (windows of `src/lib/devT1.ts`; mean of the linear sRGB of the pixels in the projected quad). Normalisation: none at the reading level (`lin_raw`); `lin_norm` = per channel q = (raw - K pad) / (W pad - K pad) of the unit's own row, v = q (0.85 - Kbase) + Kbase with Kbase = (0.0221, 0.0223, 0.0255) (normalizeLin 'kw' of src/lib/calibration/measure.ts, gamma 1), then linear sRGB to hex (src/lib/color.ts) and dE00 (D65). Prediction: calibratedLin(shippedModel(), recipe, angle 90, 4000 photons) of scripts/benchLib.ts (as tools/bench.py / scripts/bench_ours.ts: baked recipes.json table, else seed 7), no black patch. Per-unit records are in `measurements.json` under print "T1 (as printed), frozen v1 check (release plan R7)", photo_key T1_APC_0048. Median dE00 over 6 cap units: 5.06; flagged as shadowed: none.

| Unit              | raw lin RGB          | normalised lin RGB   | predicted hex | dE00 |
| ----------------- | -------------------- | -------------------- | ------------- | ---- |
| K pad row 1       | 0.0296 0.0280 0.0283 | 0.0221 0.0223 0.0255 |               |      |
| cap M             | 0.1643 0.0330 0.0771 | 0.4647 0.0392 0.2110 | #CA4681       | 6.47 |
| cap C             | 0.0267 0.1107 0.1899 | 0.0126 0.2984 0.6400 | #4293DE       | 5.15 |
| cap Y30W70        | 0.2815 0.2632 0.1032 | 0.8500 0.8078 0.3105 | #EDE684       | 2.95 |
| cap M cavity 6    | 0.1608 0.0453 0.0841 | 0.4533 0.0801 0.2378 | #CA4681       | 4.96 |
| W pad row 1       | 0.2815 0.2759 0.2451 | 0.8500 0.8500 0.8500 |               |      |
| cap M cavity 18   | 0.1829 0.0361 0.0841 | 0.5259 0.0494 0.2376 | #CA4681       | 4.10 |
| K pad row 2       | 0.0300 0.0295 0.0311 | 0.0221 0.0223 0.0255 |               |      |
| swap M cap over C | 0.1546 0.0488 0.0947 | 0.3745 0.0783 0.2345 | #CA4681       | 8.17 |
| tile M K          | 0.1090 0.0563 0.0760 | 0.2456 0.1004 0.1729 |               |      |
| tile M W          | 0.2430 0.0705 0.1126 | 0.6248 0.1416 0.2932 |               |      |
| tile C K          | 0.0584 0.0919 0.1274 | 0.1023 0.2041 0.3416 |               |      |
| tile C W          | 0.0657 0.1756 0.2648 | 0.1232 0.4480 0.7928 |               |      |
| tile Y30W70 K     | 0.2284 0.2314 0.1168 | 0.5834 0.6109 0.3069 |               |      |
| tile Y30W70 W     | 0.3223 0.2872 0.1024 | 0.8490 0.7735 0.2597 |               |      |
| W pad row 2       | 0.3226 0.3135 0.2823 | 0.8500 0.8500 0.8500 |               |      |

<!-- T1_APC_0047 -->

### T1 (as printed), frozen v1 check (release plan R7): APC_0047.dng

16 windows read from APC_0047.dng (sha256 9bf82f38b0e520eb88889130a853074cec4e5cfa7d82937b649a775b83b6a9e9) with the clicks of the dev page, by `app/sims/t1_score.sim.ts` (windows of `src/lib/devT1.ts`; mean of the linear sRGB of the pixels in the projected quad). Normalisation: none at the reading level (`lin_raw`); `lin_norm` = per channel q = (raw - K pad) / (W pad - K pad) of the unit's own row, v = q (0.85 - Kbase) + Kbase with Kbase = (0.0221, 0.0223, 0.0255) (normalizeLin 'kw' of src/lib/calibration/measure.ts, gamma 1), then linear sRGB to hex (src/lib/color.ts) and dE00 (D65). Prediction: calibratedLin(shippedModel(), recipe, angle 90, 4000 photons) of scripts/benchLib.ts (as tools/bench.py / scripts/bench_ours.ts: baked recipes.json table, else seed 7), no black patch. Per-unit records are in `measurements.json` under print "T1 (as printed), frozen v1 check (release plan R7)", photo_key T1_APC_0047. Median dE00 over 6 cap units: 6.96; flagged as shadowed: none.

| Unit              | raw lin RGB          | normalised lin RGB   | predicted hex | dE00 |
| ----------------- | -------------------- | -------------------- | ------------- | ---- |
| K pad row 1       | 0.0259 0.0272 0.0311 | 0.0221 0.0223 0.0255 |               |      |
| cap M             | 0.2015 0.0556 0.1049 | 0.4622 0.0968 0.2472 | #CA4681       | 5.10 |
| cap C             | 0.0331 0.1266 0.2171 | 0.0400 0.2828 0.5843 | #4293DE       | 4.01 |
| cap Y30W70        | 0.3062 0.2855 0.1085 | 0.7248 0.6988 0.2583 | #EDE684       | 4.31 |
| cap M cavity 6    | 0.1618 0.0321 0.0751 | 0.3629 0.0351 0.1578 | #CA4681       | 9.94 |
| W pad row 1       | 0.3561 0.3433 0.3055 | 0.8500 0.8500 0.8500 |               |      |
| cap M cavity 18   | 0.1947 0.0263 0.0836 | 0.4453 0.0199 0.1833 | #CA4681       | 8.83 |
| K pad row 2       | 0.0231 0.0242 0.0260 | 0.0221 0.0223 0.0255 |               |      |
| swap M cap over C | 0.1539 0.0430 0.0927 | 0.3493 0.0707 0.2178 | #CA4681       | 9.14 |
| tile M K          | 0.0848 0.0294 0.0552 | 0.1763 0.0356 0.1097 |               |      |
| tile M W          | 0.2070 0.0318 0.0821 | 0.4821 0.0417 0.1873 |               |      |
| tile C K          | 0.0287 0.0735 0.1167 | 0.0361 0.1492 0.2869 |               |      |
| tile C W          | 0.0259 0.1485 0.2507 | 0.0292 0.3421 0.6730 |               |      |
| tile Y30W70 K     | 0.2309 0.2364 0.1165 | 0.5418 0.5685 0.2865 |               |      |
| tile Y30W70 W     | 0.3373 0.3034 0.1103 | 0.8078 0.7408 0.2684 |               |      |
| W pad row 2       | 0.3542 0.3459 0.3121 | 0.8500 0.8500 0.8500 |               |      |

<!-- T1_APC_0049 -->

### T1 (as printed), frozen v1 check (release plan R7): APC_0049.dng

16 windows read from APC_0049.dng (sha256 ce48cc44da67f35cdee195a7cfbb00dfad381781ce3ca3ba36adc12ec087de47) with the clicks of the dev page, by `app/sims/t1_score.sim.ts` (windows of `src/lib/devT1.ts`; mean of the linear sRGB of the pixels in the projected quad). Normalisation: none at the reading level (`lin_raw`); `lin_norm` = per channel q = (raw - K pad) / (W pad - K pad) of the unit's own row, v = q (0.85 - Kbase) + Kbase with Kbase = (0.0221, 0.0223, 0.0255) (normalizeLin 'kw' of src/lib/calibration/measure.ts, gamma 1), then linear sRGB to hex (src/lib/color.ts) and dE00 (D65). Prediction: calibratedLin(shippedModel(), recipe, angle 90, 4000 photons) of scripts/benchLib.ts (as tools/bench.py / scripts/bench_ours.ts: baked recipes.json table, else seed 7), no black patch. Per-unit records are in `measurements.json` under print "T1 (as printed), frozen v1 check (release plan R7)", photo_key T1_APC_0049. Median dE00 over 6 cap units: 5.42; flagged as shadowed: none.

| Unit              | raw lin RGB          | normalised lin RGB   | predicted hex | dE00 |
| ----------------- | -------------------- | -------------------- | ------------- | ---- |
| K pad row 1       | 0.0191 0.0181 0.0210 | 0.0221 0.0223 0.0255 |               |      |
| cap M             | 0.2402 0.0353 0.1017 | 0.5451 0.0661 0.2733 | #CA4681       | 4.09 |
| cap C             | 0.0227 0.1513 0.2871 | 0.0305 0.3613 0.8418 | #4293DE       | 5.43 |
| cap Y30W70        | 0.3876 0.3542 0.1176 | 0.8938 0.8780 0.3220 | #EDE684       | 3.28 |
| cap M cavity 6    | 0.2011 0.0326 0.0850 | 0.4527 0.0592 0.2218 | #CA4681       | 5.41 |
| W pad row 1       | 0.3691 0.3432 0.2898 | 0.8500 0.8500 0.8500 |               |      |
| cap M cavity 18   | 0.1990 0.0249 0.0749 | 0.4477 0.0395 0.1908 | #CA4681       | 6.64 |
| K pad row 2       | 0.0202 0.0212 0.0244 | 0.0221 0.0223 0.0255 |               |      |
| swap M cap over C | 0.1779 0.0387 0.1016 | 0.4307 0.0715 0.2918 | #CA4681       | 8.22 |
| tile M K          | 0.1155 0.0395 0.0818 | 0.2690 0.0738 0.2236 |               |      |
| tile M W          | 0.2531 0.0388 0.0947 | 0.6253 0.0717 0.2680 |               |      |
| tile C K          | 0.0302 0.0829 0.1346 | 0.0481 0.1958 0.4054 |               |      |
| tile C W          | 0.0222 0.1520 0.2651 | 0.0272 0.3904 0.8556 |               |      |
| tile Y30W70 K     | 0.2432 0.2455 0.1110 | 0.5997 0.6535 0.3242 |               |      |
| tile Y30W70 W     | 0.3489 0.3056 0.0957 | 0.8736 0.8227 0.2714 |               |      |
| W pad row 2       | 0.3398 0.3153 0.2635 | 0.8500 0.8500 0.8500 |               |      |

<!-- T1_APC_0050 -->

### T1 (as printed), frozen v1 check (release plan R7): APC_0050.dng

16 windows read from APC_0050.dng (sha256 a5c6beef89a7179ef983b9f0d5ccf1439b48d8e93fb6a63802b9901c0f4d05a7) with the clicks of the dev page, by `app/sims/t1_score.sim.ts` (windows of `src/lib/devT1.ts`; mean of the linear sRGB of the pixels in the projected quad). Normalisation: none at the reading level (`lin_raw`); `lin_norm` = per channel q = (raw - K pad) / (W pad - K pad) of the unit's own row, v = q (0.85 - Kbase) + Kbase with Kbase = (0.0221, 0.0223, 0.0255) (normalizeLin 'kw' of src/lib/calibration/measure.ts, gamma 1), then linear sRGB to hex (src/lib/color.ts) and dE00 (D65). Prediction: calibratedLin(shippedModel(), recipe, angle 90, 4000 photons) of scripts/benchLib.ts (as tools/bench.py / scripts/bench_ours.ts: baked recipes.json table, else seed 7), no black patch. Per-unit records are in `measurements.json` under print "T1 (as printed), frozen v1 check (release plan R7)", photo_key T1_APC_0050. Median dE00 over 6 cap units: 7.99; flagged as shadowed: none.

| Unit              | raw lin RGB          | normalised lin RGB   | predicted hex | dE00  |
| ----------------- | -------------------- | -------------------- | ------------- | ----- |
| K pad row 1       | 0.0236 0.0205 0.0197 | 0.0221 0.0223 0.0255 |               |       |
| cap M             | 0.2409 0.0619 0.1122 | 0.4926 0.1204 0.2970 | #CA4681       | 6.97  |
| cap C             | 0.0669 0.1698 0.2682 | 0.1157 0.3757 0.7545 | #4293DE       | 5.72  |
| cap Y30W70        | 0.3953 0.3435 0.1256 | 0.8268 0.7869 0.3361 | #EDE684       | 4.33  |
| cap M cavity 6    | 0.2387 0.0739 0.1255 | 0.4878 0.1488 0.3360 | #CA4681       | 9.71  |
| W pad row 1       | 0.4061 0.3701 0.3007 | 0.8500 0.8500 0.8500 |               |       |
| cap M cavity 18   | 0.1960 0.0251 0.0699 | 0.3953 0.0332 0.1726 | #CA4681       | 9.01  |
| K pad row 2       | 0.0172 0.0154 0.0159 | 0.0221 0.0223 0.0255 |               |       |
| swap M cap over C | 0.1822 0.0499 0.1076 | 0.4925 0.1327 0.4193 | #CA4681       | 11.52 |
| tile M K          | 0.0997 0.0341 0.0680 | 0.2574 0.0821 0.2493 |               |       |
| tile M W          | 0.2372 0.0349 0.0840 | 0.6492 0.0845 0.3180 |               |       |
| tile C K          | 0.0389 0.0787 0.1163 | 0.0840 0.2245 0.4565 |               |       |
| tile C W          | 0.0355 0.1588 0.2518 | 0.0744 0.4805 1.0381 |               |       |
| tile Y30W70 K     | 0.2447 0.2373 0.0991 | 0.6708 0.7312 0.3828 |               |       |
| tile Y30W70 W     | 0.3304 0.2680 0.0673 | 0.9150 0.8294 0.2461 |               |       |
| W pad row 2       | 0.3076 0.2745 0.2080 | 0.8500 0.8500 0.8500 |               |       |

<!-- T1_APC_0051 -->

### T1 (as printed), frozen v1 check (release plan R7): APC_0051.dng

16 windows read from APC_0051.dng (sha256 c5b67a775a6ae392cba3fa94c27d65f88923b923be99846ce4db53668e8e9579) with the clicks of the dev page, by `app/sims/t1_score.sim.ts` (windows of `src/lib/devT1.ts`; mean of the linear sRGB of the pixels in the projected quad). Normalisation: none at the reading level (`lin_raw`); `lin_norm` = per channel q = (raw - K pad) / (W pad - K pad) of the unit's own row, v = q (0.85 - Kbase) + Kbase with Kbase = (0.0221, 0.0223, 0.0255) (normalizeLin 'kw' of src/lib/calibration/measure.ts, gamma 1), then linear sRGB to hex (src/lib/color.ts) and dE00 (D65). Prediction: calibratedLin(shippedModel(), recipe, angle 90, 4000 photons) of scripts/benchLib.ts (as tools/bench.py / scripts/bench_ours.ts: baked recipes.json table, else seed 7), no black patch. Per-unit records are in `measurements.json` under print "T1 (as printed), frozen v1 check (release plan R7)", photo_key T1_APC_0051. Median dE00 over 6 cap units: 5.60; flagged as shadowed: none.

| Unit              | raw lin RGB          | normalised lin RGB   | predicted hex | dE00  |
| ----------------- | -------------------- | -------------------- | ------------- | ----- |
| K pad row 1       | 0.0362 0.0314 0.0307 | 0.0221 0.0223 0.0255 |               |       |
| cap M             | 0.2288 0.0460 0.1036 | 0.5071 0.0606 0.2440 | #CA4681       | 4.08  |
| cap C             | 0.0496 0.1620 0.2737 | 0.0559 0.3657 0.7533 | #4293DE       | 5.82  |
| cap Y30W70        | 0.3893 0.3474 0.1249 | 0.9112 0.8532 0.3075 | #EDE684       | 2.52  |
| cap M cavity 6    | 0.2083 0.0488 0.1024 | 0.4556 0.0680 0.2403 | #CA4681       | 5.39  |
| W pad row 1       | 0.3650 0.3461 0.3060 | 0.8500 0.8500 0.8500 |               |       |
| cap M cavity 18   | 0.1702 0.0224 0.0703 | 0.3594 0.0000 0.1441 | #CA4681       | 14.08 |
| K pad row 2       | 0.0484 0.0420 0.0398 | 0.0221 0.0223 0.0255 |               |       |
| swap M cap over C | 0.2213 0.0788 0.1373 | 0.4986 0.1346 0.3866 | #CA4681       | 10.42 |
| tile M K          | 0.1409 0.0686 0.1012 | 0.2770 0.1033 0.2528 |               |       |
| tile M W          | 0.2684 0.0572 0.1084 | 0.6284 0.0687 0.2796 |               |       |
| tile C K          | 0.0411 0.0838 0.1300 | 0.0021 0.1497 0.3598 |               |       |
| tile C W          | 0.0291 0.1698 0.2899 | 0.0000 0.4117 0.9520 |               |       |
| tile Y30W70 K     | 0.2614 0.2626 0.1209 | 0.6093 0.6943 0.3261 |               |       |
| tile Y30W70 W     | 0.3880 0.3370 0.1075 | 0.9581 0.9212 0.2764 |               |       |
| W pad row 2       | 0.3488 0.3137 0.2623 | 0.8500 0.8500 0.8500 |               |       |

<!-- T1_APC_0052 -->

### T1 (as printed), frozen v1 check (release plan R7): APC_0052.dng

16 windows read from APC_0052.dng (sha256 cf7d515b321817b0b5bc12797a50c8e1e630977984639059c6a02fd7cdfc9c95) with the clicks of the dev page, by `app/sims/t1_score.sim.ts` (windows of `src/lib/devT1.ts`; mean of the linear sRGB of the pixels in the projected quad). Normalisation: none at the reading level (`lin_raw`); `lin_norm` = per channel q = (raw - K pad) / (W pad - K pad) of the unit's own row, v = q (0.85 - Kbase) + Kbase with Kbase = (0.0221, 0.0223, 0.0255) (normalizeLin 'kw' of src/lib/calibration/measure.ts, gamma 1), then linear sRGB to hex (src/lib/color.ts) and dE00 (D65). Prediction: calibratedLin(shippedModel(), recipe, angle 90, 4000 photons) of scripts/benchLib.ts (as tools/bench.py / scripts/bench_ours.ts: baked recipes.json table, else seed 7), no black patch. Per-unit records are in `measurements.json` under print "T1 (as printed), frozen v1 check (release plan R7)", photo_key T1_APC_0052. Median dE00 over 6 cap units: 5.49; flagged as shadowed: none.

| Unit              | raw lin RGB          | normalised lin RGB   | predicted hex | dE00  |
| ----------------- | -------------------- | -------------------- | ------------- | ----- |
| K pad row 1       | 0.0207 0.0195 0.0200 | 0.0221 0.0223 0.0255 |               |       |
| cap M             | 0.2211 0.0416 0.0878 | 0.4292 0.0733 0.2346 | #CA4681       | 6.00  |
| cap C             | 0.0258 0.1306 0.2194 | 0.0324 0.2780 0.6401 | #4293DE       | 2.84  |
| cap Y30W70        | 0.3742 0.3259 0.0900 | 0.7404 0.7272 0.2412 | #EDE684       | 3.12  |
| cap M cavity 6    | 0.2038 0.0320 0.0768 | 0.3942 0.0510 0.2008 | #CA4681       | 7.90  |
| W pad row 1       | 0.4281 0.3793 0.2875 | 0.8500 0.8500 0.8500 |               |       |
| cap M cavity 18   | 0.2499 0.0326 0.0871 | 0.4877 0.0524 0.2325 | #CA4681       | 4.97  |
| K pad row 2       | 0.0260 0.0250 0.0265 | 0.0221 0.0223 0.0255 |               |       |
| swap M cap over C | 0.1741 0.0418 0.0888 | 0.3244 0.0609 0.2157 | #CA4681       | 10.77 |
| tile M K          | 0.1085 0.0338 0.0668 | 0.1906 0.0424 0.1484 |               |       |
| tile M W          | 0.2508 0.0337 0.0814 | 0.4809 0.0421 0.1931 |               |       |
| tile C K          | 0.0310 0.0787 0.1150 | 0.0325 0.1456 0.2956 |               |       |
| tile C W          | 0.0276 0.1583 0.2490 | 0.0255 0.3289 0.7046 |               |       |
| tile Y30W70 K     | 0.2793 0.2667 0.1086 | 0.5391 0.5783 0.2760 |               |       |
| tile Y30W70 W     | 0.4145 0.3484 0.1024 | 0.8149 0.7660 0.2573 |               |       |
| W pad row 2       | 0.4317 0.3849 0.2966 | 0.8500 0.8500 0.8500 |               |       |

<!-- DEPTH_LADDER -->

## P3C depth ladder (v2, K separators). Date: 2026-12-13

- Files: `project/test-prints/depth-ladder/` (3MF, layout.json, legend.md, predictions.json); results `project/test-prints/depth-ladder/results/` (per-photo JSON with every window, `report.txt`, `RESULTS.md`); overlays `project/measurements/overlays/depth_ladder_APC_005{3,4,5}.png`.
- Photos: `data/photos/APC_0053.dng`, `APC_0054.dng`, `APC_0055.dng` (Maia, iPhone 16 ProRAW, hand-held, oblique, not frontal; GPS, ImageUniqueID and Photo Identifier stripped). Original sha256: 2c13e45f6b60dd5af39c31da3003eb9e05e4ef9ba3ecfcf19350a17c66c6f02d, 691710782cb0e989184c6e9cc555df20e3cfa651992e0205969cf4070fee1c38, 4e4c5dbea410456d8e34cfe4e33f49c53cde83ed2bbd57b63f4f401fe67420e7. Stripped sha256: 2b0a0fe8ba36ed89d31d523ceeb770254755042814815fdce7ace5346bf2ee7f, 2d60d2567b11cc5c17440327792169dc08d8b2f63d3b7e2198059981f2efc68c, 3b9e09738a387bcc2ef6d7be2b8f4f8dc9ddedfa44a3dbec2fea2e398280471c.
- Slot 4 black: not stated (presumed Overture opaque, the default).
- Decode: `data/measurements/scripts/bleed_decode.ts` (readDngFile, linear sRGB, as-shot white balance). Measure: `app/sims/depth_ladder_measure.sim.ts`. Report: `data/measurements/scripts/depth_ladder_report.py`. Ledger: `data/measurements/scripts/depth_ladder_ledger.py` (63 records in `measurements.json`: 24 cells and 39 strips, with the 33 edge-bleed windows per cell).
- Normalization ("lab" below = the registered one): cardMeasure.ts two-point 'kw' per cell: raw = median linear sRGB of the 3 x 3 mm patch at the cell centre (rows 3.5 to 6.5 of the 10 mm face), K = K strip(s) beside the cell (1.2 mm window; mean of the two for a W cell), W = straight-line fit (lineAt) through the unclipped 2 mm windows of the four W strips at the cell centre, x W_BLEED 1.01; v = q (0.85 - Kbase) + Kbase. A cell whose own strips are flawed (diagnoseBands) falls back to the card-wide medians of the full-height strips (fb). Per-swatch values: Lab (registered), Lab own strips only (no fallback), raw and normalised linear RGB are in `measurements.json`.

| Photo    | Cell | fb  | raw lin RGB          | normalised lin RGB   | Lab (registered)   | Lab own strips     |
| -------- | ---- | --- | -------------------- | -------------------- | ------------------ | ------------------ |
| APC_0053 | Y3   | yes | 0.7612 0.7214 0.0450 | 0.7943 0.6679 0.0449 | 84.48 -10.32 72.86 | 79.68 -9.20 80.49  |
| APC_0053 | W3   | yes | 0.9747 1.0801 0.9984 | 1.0179 1.0004 0.9887 | 100.13 0.41 0.86   | 96.88 3.41 -4.29   |
| APC_0053 | W6   | yes | 0.8789 1.0064 0.9545 | 0.9176 0.9322 0.9451 | 97.23 -0.30 -0.92  | 94.43 2.02 -5.07   |
| APC_0053 | Y6   | yes | 0.6004 0.5942 0.0000 | 0.6259 0.5500 0.0004 | 77.67 -12.63 78.43 | 75.79 -11.90 77.01 |
| APC_0053 | Y10  |     | 0.5904 0.5751 0.0000 | 0.5922 0.5085 0.0000 | 75.43 -11.41 76.73 | 75.43 -11.41 76.73 |
| APC_0053 | W10  |     | 0.8125 0.9230 0.8909 | 0.8320 0.8388 0.8832 | 93.48 0.69 -2.72   | 93.48 0.69 -2.72   |
| APC_0053 | W20  |     | 0.8110 0.9116 0.8849 | 0.8419 0.8445 0.8788 | 93.73 0.65 -2.06   | 93.73 0.65 -2.06   |
| APC_0053 | Y20  |     | 0.5877 0.5445 0.0000 | 0.6227 0.5208 0.0144 | 76.43 -9.97 72.96  | 76.43 -9.97 72.96  |
| APC_0054 | Y3   | yes | 0.7098 0.6819 0.0247 | 0.7608 0.6523 0.0193 | 83.43 -11.78 78.06 | 76.86 -8.82 78.12  |
| APC_0054 | W3   | yes | 0.9554 1.0471 0.9567 | 1.0265 1.0044 1.0003 | 100.34 0.73 0.51   | 95.01 4.10 -2.91   |
| APC_0054 | W6   | yes | 0.8794 0.9805 0.9191 | 0.9443 0.9402 0.9607 | 97.73 0.57 -1.08   | 93.23 3.21 -3.97   |
| APC_0054 | Y6   | yes | 0.5986 0.5893 0.0000 | 0.6404 0.5630 0.0000 | 78.40 -12.76 79.16 | 75.21 -11.18 76.56 |
| APC_0054 | Y10  |     | 0.5585 0.5540 0.0000 | 0.5592 0.4863 0.0000 | 73.98 -11.73 75.48 | 73.98 -11.73 75.48 |
| APC_0054 | W10  |     | 0.7879 0.8896 0.8584 | 0.8210 0.8287 0.8835 | 93.06 0.89 -3.36   | 93.06 0.89 -3.36   |
| APC_0054 | W20  |     | 0.7818 0.8728 0.8232 | 0.8305 0.8384 0.8612 | 93.38 0.17 -1.47   | 93.38 0.17 -1.47   |
| APC_0054 | Y20  |     | 0.5394 0.5108 0.0000 | 0.5896 0.5146 0.0118 | 75.72 -11.69 73.00 | 75.72 -11.69 73.00 |
| APC_0055 | Y3   | yes | 0.1626 0.1281 0.0000 | 0.7552 0.5857 0.0000 | 80.71 -7.67 81.46  | 80.20 -8.44 80.97  |
| APC_0055 | W3   | yes | 0.2075 0.2021 0.1770 | 0.9729 0.9424 0.9130 | 97.90 0.57 2.06    | 97.22 0.03 2.39    |
| APC_0055 | W6   |     | 0.1886 0.1880 0.1751 | 0.8644 0.8632 0.8842 | 94.53 0.50 -1.21   | 94.53 0.50 -1.21   |
| APC_0055 | Y6   |     | 0.1579 0.1302 0.0030 | 0.7142 0.5707 0.0000 | 79.62 -8.87 80.45  | 79.62 -8.87 80.45  |
| APC_0055 | Y10  |     | 0.1639 0.1359 0.0136 | 0.7490 0.6009 0.0000 | 81.24 -9.20 81.80  | 81.24 -9.20 81.80  |
| APC_0055 | W10  |     | 0.1878 0.1889 0.1717 | 0.8779 0.8741 0.8783 | 94.96 0.24 -0.19   | 94.96 0.24 -0.19   |
| APC_0055 | W20  |     | 0.1852 0.1835 0.1694 | 0.8686 0.8488 0.8675 | 94.07 1.22 -0.82   | 94.07 1.22 -0.82   |
| APC_0055 | Y20  |     | 0.1369 0.1127 0.0000 | 0.6431 0.5180 0.0000 | 76.51 -8.92 77.82  | 76.51 -8.92 77.82  |

Correction (Dec 13): the shallow-cell brightening in the table above is not reliable. In APC_0053 and APC_0054 the depth-3 and depth-6 cells (Y3, W3, W6, Y6, the `fb` rows) sat in a specular hot spot, 2 of the 4 W strips clipped, and those cells were normalised with the card-wide fallback reference (a systematic error). In APC_0055 (no clipping) Y is 80.7 / 79.6 / 81.2 / 76.5 L* for depth 3 / 6 / 10 / 20. Cross-check (not stored, owner's phone JPEG, hand-held; linear sRGB, per-channel linear fit across the four W strips x 0.9, central 60% of each cell), L*/a*/b*: Y3 87.4/-12.4/85.1, Y6 88.1/-15.1/80.8, Y10 87.9/-14.6/75.8, Y20 86.1/-12.5/85.2; W L* 96.9 / 96.0 / 96.1 / 95.9. Whites within 1 L*, no monotonic yellow order; highlight compression by the phone means this cannot exclude small differences. Conclusion: no detectable depth effect, inconclusive between 6 and 10 mm; needs a frontal, evenly lit, upright RAW reshoot. See `project/test-prints/depth-ladder/RESULTS.md`.

Reference strips (raw linear sRGB, window rows 3.5 to 6.5 mm) are in `measurements.json` (print "P3C depth ladder (v2, K separators)", swatch "K strip N" / "W strip N").

## 3. P3C calibration card, Dec 13 print (photos APC_0056, APC_0060). Measured 2026-12-15

- Files: `project/test-prints/card-2026-12-13/` (`layout.json`, `intake/measured.json`, `intake/measured-e2c-bases.json`, `score/`)
- Photos: APC_0056 (14 of 16 cells readable; cells 6 and 7 unreadable: the measuring spot straddles an edge of its own strip) and APC_0060 (16 of 16). APC_0057 and 0059 were refused by the detector and 0058 is off-angle: not measured.
- Normalization: shipped card pipeline (`measureCard`, method `kw`, per cell with its own black and white strips): lin = (raw - K)/(W - K) x (bW - bK) + bK. Intake bases: bW 0.85 0.85 0.85, bK 0.02213 0.02226 0.02546 (owner fit; used for arms E0, E2, H). Arms E2c and E2c-rb1 are scored on bW 0.85, bK 0.02 (own clean model). Both readings are stored per swatch in `measurements.json` (`lin`, `lin_E2c_bases`, each with Lab). A channel at the pipeline floor (1e-5) is stored as the floor (yellow cell, blue).
- Lab is derived from lin with the D65 project formula. se is the pipeline's standard error of lin per channel. The K and W reference nubs (plan indices 16 and 17) carry no se or bands, and their lin equals the black and white base by construction. The strip bands (K and W) of the cells are in `measurements.json`.
- Predictions, per-arm dE00 and signed deltas: `project/test-prints/card-2026-12-13/score/README.md` and `scores.json`.

| Photo    | Cell        | Recipe                               | lin (intake bases)   | se                   | Lab (intake bases)  | Lab (E2c bases)     |
| -------- | ----------- | ------------------------------------ | -------------------- | -------------------- | ------------------- | ------------------- |
| APC_0056 | cell 1      | Magenta 100%                         | 0.4912 0.0697 0.2275 | 0.0015 0.0002 0.0007 | 48.35 50.73 -8.85   | 48.09 51.06 -8.57   |
| APC_0056 | cell 2      | Yellow 100%                          | 0.7448 0.5226 0.0000 | 0.0020 0.0014 0.0000 | 78.00 -3.15 79.47   | 77.96 -3.09 79.44   |
| APC_0056 | cell 3      | Black 15% · White 85%                | 0.1821 0.2195 0.2927 | 0.0010 0.0012 0.0016 | 53.69 0.15 -11.11   | 53.49 0.05 -10.92   |
| APC_0056 | cell 4      | Magenta 35% · Yellow 50% · Black 15% | 0.0398 0.0473 0.0423 | 0.0002 0.0003 0.0002 | 25.36 -3.00 1.36    | 24.62 -3.61 2.88    |
| APC_0056 | cell 5      | Magenta 15% · Yellow 15% · White 70% | 0.7605 0.4572 0.3145 | 0.0017 0.0010 0.0007 | 76.77 12.70 20.62   | 76.70 12.69 20.95   |
| APC_0056 | cell 8      | Black 45% · White 55%                | 0.0511 0.0640 0.0837 | 0.0010 0.0011 0.0014 | 30.08 -0.57 -7.07   | 29.50 -0.94 -6.36   |
| APC_0056 | cell 9      | Cyan 100%                            | 0.0357 0.3361 0.5864 | 0.0002 0.0013 0.0022 | 60.81 -14.73 -31.36 | 60.67 -14.86 -31.43 |
| APC_0056 | cell 10     | Cyan 35% · Magenta 35% · Yellow 30%  | 0.1743 0.1517 0.0884 | 0.0008 0.0007 0.0004 | 45.90 -1.44 14.87   | 45.61 -1.65 15.87   |
| APC_0056 | cell 11     | Cyan 85% · Black 15%                 | 0.0255 0.0404 0.0627 | 0.0003 0.0003 0.0005 | 23.28 -0.98 -10.40  | 22.45 -1.53 -9.67   |
| APC_0056 | cell 12     | Cyan 15% · Magenta 70% · Yellow 15%  | 0.2553 0.0991 0.1178 | 0.0011 0.0004 0.0005 | 43.31 21.57 4.10    | 42.99 21.65 4.81    |
| APC_0056 | cell 13     | Cyan 50% · Magenta 35% · Yellow 15%  | 0.1263 0.1381 0.1240 | 0.0007 0.0007 0.0006 | 43.44 -2.74 2.33    | 43.12 -2.98 2.98    |
| APC_0056 | cell 14     | Cyan 15% · Magenta 20% · Yellow 65%  | 0.3089 0.2000 0.0435 | 0.0013 0.0009 0.0003 | 53.15 2.64 38.69    | 52.94 2.50 40.38    |
| APC_0056 | cell 15     | Cyan 25% · Magenta 35% · White 40%   | 0.2911 0.2465 0.4580 | 0.0016 0.0013 0.0024 | 59.09 13.27 -21.71  | 58.94 13.30 -21.69  |
| APC_0056 | cell 16     | Cyan 60% · Magenta 25% · Yellow 15%  | 0.0905 0.1692 0.1101 | 0.0009 0.0013 0.0011 | 45.39 -15.37 8.25   | 45.09 -15.79 9.03   |
| APC_0056 | K reference | Black 100%                           | 0.0221 0.0223 0.0255 |                      | 16.73 0.73 -2.09    | 15.49 -0.00 0.00    |
| APC_0056 | W reference | White 100%                           | 0.8500 0.8500 0.8500 |                      | 93.88 -0.00 0.00    | 93.88 -0.00 0.00    |
| APC_0056 | cell 6      | Yellow 85% · Black 15%               | unreadable           |                      |                     |                     |
| APC_0056 | cell 7      | Magenta 85% · Black 15%              | unreadable           |                      |                     |                     |
| APC_0060 | cell 1      | Magenta 100%                         | 0.5276 0.0673 0.2320 | 0.0027 0.0004 0.0012 | 49.14 53.30 -8.27   | 48.90 53.64 -7.99   |
| APC_0060 | cell 2      | Yellow 100%                          | 0.8436 0.5835 0.0000 | 0.0028 0.0020 0.0000 | 81.66 -2.63 82.61   | 81.63 -2.57 82.59   |
| APC_0060 | cell 3      | Black 15% · White 85%                | 0.1825 0.2184 0.2987 | 0.0012 0.0014 0.0019 | 53.66 0.69 -11.95   | 53.46 0.59 -11.77   |
| APC_0060 | cell 4      | Magenta 35% · Yellow 50% · Black 15% | 0.0405 0.0435 0.0446 | 0.0004 0.0004 0.0005 | 24.62 -0.72 -0.77   | 23.85 -1.24 0.62    |
| APC_0060 | cell 5      | Magenta 15% · Yellow 15% · White 70% | 0.7720 0.4428 0.3040 | 0.0019 0.0011 0.0008 | 76.24 14.37 21.17   | 76.17 14.37 21.52   |
| APC_0060 | cell 6      | Yellow 85% · Black 15%               | 0.0371 0.0574 0.0407 | 0.0004 0.0005 0.0004 | 27.26 -8.07 4.80    | 26.59 -8.83 6.47    |
| APC_0060 | cell 7      | Magenta 85% · Black 15%              | 0.0501 0.0429 0.0667 | 0.0005 0.0004 0.0006 | 25.60 5.53 -8.18    | 24.87 5.31 -7.39    |
| APC_0060 | cell 8      | Black 45% · White 55%                | 0.0640 0.0745 0.0983 | 0.0009 0.0010 0.0012 | 32.70 0.45 -7.34    | 32.19 0.16 -6.72    |
| APC_0060 | cell 9      | Cyan 100%                            | 0.0284 0.3511 0.6313 | 0.0003 0.0017 0.0030 | 61.88 -14.86 -33.45 | 61.75 -14.99 -33.54 |
| APC_0060 | cell 10     | Cyan 35% · Magenta 35% · Yellow 30%  | 0.1815 0.1556 0.0901 | 0.0013 0.0011 0.0007 | 46.50 -1.14 15.27   | 46.22 -1.35 16.26   |
| APC_0060 | cell 11     | Cyan 85% · Black 15%                 | 0.0271 0.0394 0.0582 | 0.0005 0.0006 0.0008 | 23.04 -0.71 -9.03   | 22.20 -1.27 -8.19   |
| APC_0060 | cell 12     | Cyan 15% · Magenta 70% · Yellow 15%  | 0.2657 0.1021 0.1165 | 0.0016 0.0006 0.0008 | 43.94 21.77 5.36    | 43.63 21.86 6.09    |
| APC_0060 | cell 13     | Cyan 50% · Magenta 35% · Yellow 15%  | 0.1257 0.1365 0.1215 | 0.0009 0.0009 0.0008 | 43.23 -2.68 2.61    | 42.91 -2.92 3.28    |
| APC_0060 | cell 14     | Cyan 15% · Magenta 20% · Yellow 65%  | 0.3159 0.2108 0.0515 | 0.0014 0.0010 0.0003 | 54.20 2.05 37.20    | 54.00 1.91 38.72    |
| APC_0060 | cell 15     | Cyan 25% · Magenta 35% · White 40%   | 0.2903 0.2466 0.4539 | 0.0015 0.0013 0.0023 | 59.06 13.02 -21.36  | 58.90 13.05 -21.33  |
| APC_0060 | cell 16     | Cyan 60% · Magenta 25% · Yellow 15%  | 0.1133 0.1835 0.1354 | 0.0008 0.0012 0.0009 | 47.64 -12.27 5.79   | 47.37 -12.61 6.43   |
| APC_0060 | K reference | Black 100%                           | 0.0221 0.0223 0.0255 |                      | 16.73 0.73 -2.09    | 15.49 -0.00 0.00    |
| APC_0060 | W reference | White 100%                           | 0.8500 0.8500 0.8500 |                      | 93.88 -0.00 0.00    | 93.88 -0.00 0.00    |

## 3b. P3C calibration card, Dec 13 print, read by the back-lit detector (photos APC_0056, 0057, 0059, 0060). Measured 2026-12-15

- Files: `project/test-prints/card-2026-12-13/` (`intake/intake-dll.json`, `intake/measured-dll.json`, `intake/measured-e2c-bases-dll.json`, `score/scores-dll.json`). Every row carries `"detector": "back-lit (DLL), Dec 15"` in `measurements.json`.
- Photos: APC_0057, 0059 (new) and APC_0056, 0060 (the section 3 photos read again by the new detector, so the corners and the strip windows differ slightly from section 3). APC_0056: 14 of 16 cells readable (cells 6 and 7: G4); 0057, 0059 and 0060: 16 of 16. APC_0058 is refused (80 % of its strip edges found).
- Normalization and Lab: as in section 3 (`measureCard`, method `kw`, per cell with its own black and white strips; intake bases and E2c bases; se is the pipeline's standard error of lin).
- Per-cell dE00 against the pre-registered predictions: `score/README.md` ("Added photos 0057 and 0059") and `scores-dll.json`.

| Photo    | Cell        | Recipe                               | lin (intake bases)   | se                   | Lab (intake bases)  | Lab (E2c bases)     |
| -------- | ----------- | ------------------------------------ | -------------------- | -------------------- | ------------------- | ------------------- |
| APC_0056 | cell 1      | Magenta 100%                         | 0.4920 0.0696 0.2264 | 0.0014 0.0002 0.0007 | 48.35 50.75 -8.67   | 48.10 51.08 -8.39   |
| APC_0056 | cell 2      | Yellow 100%                          | 0.7470 0.5230 0.0000 | 0.0019 0.0013 0.0000 | 78.04 -3.05 79.51   | 78.00 -2.99 79.48   |
| APC_0056 | cell 3      | Black 15% · White 85%                | 0.1811 0.2189 0.2920 | 0.0010 0.0012 0.0016 | 53.61 0.11 -11.13   | 53.41 0.01 -10.94   |
| APC_0056 | cell 4      | Magenta 35% · Yellow 50% · Black 15% | 0.0386 0.0476 0.0421 | 0.0002 0.0003 0.0003 | 25.36 -3.53 1.43    | 24.62 -4.16 2.96    |
| APC_0056 | cell 5      | Magenta 15% · Yellow 15% · White 70% | 0.7600 0.4573 0.3151 | 0.0017 0.0010 0.0007 | 76.76 12.69 20.54   | 76.70 12.68 20.87   |
| APC_0056 | cell 8      | Black 45% · White 55%                | 0.0495 0.0624 0.0848 | 0.0010 0.0011 0.0014 | 29.74 -0.24 -7.94   | 29.15 -0.60 -7.26   |
| APC_0056 | cell 9      | Cyan 100%                            | 0.0342 0.3372 0.5837 | 0.0002 0.0012 0.0021 | 60.83 -15.13 -31.10 | 60.69 -15.27 -31.16 |
| APC_0056 | cell 10     | Cyan 35% · Magenta 35% · Yellow 30%  | 0.1745 0.1525 0.0884 | 0.0008 0.0007 0.0004 | 45.98 -1.56 14.99   | 45.70 -1.77 15.98   |
| APC_0056 | cell 11     | Cyan 85% · Black 15%                 | 0.0247 0.0412 0.0622 | 0.0003 0.0003 0.0005 | 23.41 -1.71 -10.03  | 22.58 -2.30 -9.27   |
| APC_0056 | cell 12     | Cyan 15% · Magenta 70% · Yellow 15%  | 0.2549 0.0994 0.1177 | 0.0012 0.0005 0.0005 | 43.33 21.44 4.17    | 43.01 21.53 4.88    |
| APC_0056 | cell 13     | Cyan 50% · Magenta 35% · Yellow 15%  | 0.1254 0.1385 0.1234 | 0.0007 0.0007 0.0007 | 43.45 -3.01 2.49    | 43.14 -3.25 3.14    |
| APC_0056 | cell 14     | Cyan 15% · Magenta 20% · Yellow 65%  | 0.3083 0.1991 0.0436 | 0.0013 0.0009 0.0003 | 53.07 2.73 38.54    | 52.86 2.59 40.22    |
| APC_0056 | cell 15     | Cyan 25% · Magenta 35% · White 40%   | 0.2949 0.2469 0.4565 | 0.0015 0.0013 0.0024 | 59.18 13.44 -21.42  | 59.02 13.47 -21.39  |
| APC_0056 | cell 16     | Cyan 60% · Magenta 25% · Yellow 15%  | 0.0876 0.1643 0.1088 | 0.0009 0.0013 0.0011 | 44.80 -15.13 7.71   | 44.50 -15.55 8.49   |
| APC_0056 | K reference | Black 100%                           | 0.0221 0.0223 0.0255 |                      | 16.73 0.73 -2.09    | 15.49 -0.00 0.00    |
| APC_0056 | W reference | White 100%                           | 0.8500 0.8500 0.8500 |                      | 93.88 -0.00 0.00    | 93.88 -0.00 0.00    |
| APC_0056 | cell 6      | Yellow 85% · Black 15%               | unreadable           |                      |                     |                     |
| APC_0056 | cell 7      | Magenta 85% · Black 15%              | unreadable           |                      |                     |                     |
| APC_0057 | cell 1      | Magenta 100%                         | 0.6670 0.0764 0.3165 | 0.0031 0.0005 0.0017 | 53.96 60.07 -12.74  | 53.76 60.39 -12.58  |
| APC_0057 | cell 2      | Yellow 100%                          | 1.0426 0.7209 0.0000 | 0.0038 0.0027 0.0000 | 88.79 -2.80 88.65   | 88.79 -2.75 88.65   |
| APC_0057 | cell 3      | Black 15% · White 85%                | 0.1771 0.2355 0.3388 | 0.0013 0.0017 0.0024 | 55.13 -0.34 -14.82  | 54.94 -0.44 -14.69  |
| APC_0057 | cell 4      | Magenta 35% · Yellow 50% · Black 15% | 0.0353 0.0426 0.0386 | 0.0005 0.0005 0.0006 | 23.93 -3.01 1.04    | 23.12 -3.67 2.67    |
| APC_0057 | cell 5      | Magenta 15% · Yellow 15% · White 70% | 0.8277 0.4647 0.3217 | 0.0024 0.0014 0.0010 | 77.97 15.52 21.57   | 77.91 15.52 21.89   |
| APC_0057 | cell 6      | Yellow 85% · Black 15%               | 0.0410 0.0520 0.0382 | 0.0005 0.0007 0.0006 | 26.34 -5.22 4.75    | 25.64 -5.90 6.50    |
| APC_0057 | cell 7      | Magenta 85% · Black 15%              | 0.0518 0.0440 0.0696 | 0.0007 0.0007 0.0010 | 26.01 5.83 -8.57    | 25.30 5.64 -7.81    |
| APC_0057 | cell 8      | Black 45% · White 55%                | 0.0662 0.0637 0.0876 | 0.0012 0.0013 0.0017 | 30.86 3.39 -7.00    | 30.30 3.15 -6.31    |
| APC_0057 | cell 9      | Cyan 100%                            | 0.0404 0.4575 1.0244 | 0.0003 0.0024 0.0053 | 70.16 -7.90 -47.71  | 70.08 -7.90 -47.90  |
| APC_0057 | cell 10     | Cyan 35% · Magenta 35% · Yellow 30%  | 0.2101 0.1726 0.1050 | 0.0014 0.0012 0.0009 | 48.97 0.19 14.96    | 48.72 0.02 15.83    |
| APC_0057 | cell 11     | Cyan 85% · Black 15%                 | 0.0253 0.0399 0.0623 | 0.0005 0.0006 0.0010 | 23.14 -0.89 -10.47  | 22.30 -1.45 -9.73   |
| APC_0057 | cell 12     | Cyan 15% · Magenta 70% · Yellow 15%  | 0.2683 0.0997 0.1198 | 0.0018 0.0008 0.0010 | 43.80 22.80 4.40    | 43.49 22.90 5.10    |
| APC_0057 | cell 13     | Cyan 50% · Magenta 35% · Yellow 15%  | 0.1308 0.1429 0.1306 | 0.0009 0.0010 0.0010 | 44.16 -2.60 1.91    | 43.85 -2.83 2.52    |
| APC_0057 | cell 14     | Cyan 15% · Magenta 20% · Yellow 65%  | 0.3230 0.2025 0.0480 | 0.0017 0.0011 0.0004 | 53.71 3.86 37.85    | 53.50 3.74 39.45    |
| APC_0057 | cell 15     | Cyan 25% · Magenta 35% · White 40%   | 0.2971 0.2491 0.4750 | 0.0019 0.0016 0.0030 | 59.49 14.03 -22.78  | 59.34 14.07 -22.77  |
| APC_0057 | cell 16     | Cyan 60% · Magenta 25% · Yellow 15%  | 0.1105 0.1789 0.1291 | 0.0011 0.0016 0.0013 | 47.08 -12.40 6.36   | 46.81 -12.74 7.03   |
| APC_0057 | K reference | Black 100%                           | 0.0221 0.0223 0.0255 |                      | 16.73 0.73 -2.09    | 15.49 -0.00 0.00    |
| APC_0057 | W reference | White 100%                           | 0.8500 0.8500 0.8500 |                      | 93.88 -0.00 0.00    | 93.88 -0.00 0.00    |
| APC_0059 | cell 1      | Magenta 100%                         | 0.5398 0.0706 0.2399 | 0.0022 0.0003 0.0010 | 49.81 53.39 -8.48   | 49.57 53.71 -8.21   |
| APC_0059 | cell 2      | Yellow 100%                          | 0.8369 0.5572 0.0000 | 0.0028 0.0019 0.0000 | 80.54 -0.89 81.79   | 80.51 -0.82 81.76   |
| APC_0059 | cell 3      | Black 15% · White 85%                | 0.1538 0.2014 0.2746 | 0.0011 0.0014 0.0019 | 51.44 -0.95 -12.10  | 51.22 -1.07 -11.90  |
| APC_0059 | cell 4      | Magenta 35% · Yellow 50% · Black 15% | 0.0355 0.0448 0.0420 | 0.0005 0.0005 0.0005 | 24.53 -3.31 0.23    | 23.75 -3.97 1.72    |
| APC_0059 | cell 5      | Magenta 15% · Yellow 15% · White 70% | 0.7709 0.4521 0.3131 | 0.0031 0.0018 0.0013 | 76.67 13.68 20.67   | 76.61 13.68 21.00   |
| APC_0059 | cell 6      | Yellow 85% · Black 15%               | 0.0315 0.0445 0.0248 | 0.0006 0.0007 0.0005 | 23.77 -7.71 8.50    | 22.96 -8.65 11.09   |
| APC_0059 | cell 7      | Magenta 85% · Black 15%              | 0.0478 0.0421 0.0688 | 0.0010 0.0009 0.0012 | 25.34 5.58 -9.35    | 24.60 5.37 -8.61    |
| APC_0059 | cell 8      | Black 45% · White 55%                | 0.0376 0.0404 0.0668 | 0.0015 0.0016 0.0020 | 24.22 3.37 -10.39   | 23.43 3.06 -9.68    |
| APC_0059 | cell 9      | Cyan 100%                            | 0.0312 0.3536 0.6569 | 0.0003 0.0017 0.0029 | 62.25 -13.61 -34.94 | 62.12 -13.72 -35.04 |
| APC_0059 | cell 10     | Cyan 35% · Magenta 35% · Yellow 30%  | 0.1868 0.1501 0.0893 | 0.0011 0.0009 0.0006 | 46.12 0.56 14.99    | 45.83 0.38 15.98    |
| APC_0059 | cell 11     | Cyan 85% · Black 15%                 | 0.0250 0.0378 0.0581 | 0.0005 0.0005 0.0007 | 22.49 -0.67 -9.83   | 21.62 -1.24 -9.02   |
| APC_0059 | cell 12     | Cyan 15% · Magenta 70% · Yellow 15%  | 0.2507 0.0924 0.1078 | 0.0014 0.0006 0.0006 | 42.33 22.25 5.15    | 42.00 22.36 5.92    |
| APC_0059 | cell 13     | Cyan 50% · Magenta 35% · Yellow 15%  | 0.1321 0.1370 0.1229 | 0.0009 0.0009 0.0008 | 43.50 -1.75 2.70    | 43.19 -1.98 3.36    |
| APC_0059 | cell 14     | Cyan 15% · Magenta 20% · Yellow 65%  | 0.3038 0.1893 0.0409 | 0.0015 0.0009 0.0003 | 52.17 3.75 38.47    | 51.95 3.62 40.23    |
| APC_0059 | cell 15     | Cyan 25% · Magenta 35% · White 40%   | 0.2991 0.2471 0.4711 | 0.0019 0.0016 0.0029 | 59.37 14.32 -22.58  | 59.22 14.35 -22.56  |
| APC_0059 | cell 16     | Cyan 60% · Magenta 25% · Yellow 15%  | 0.0712 0.1497 0.0881 | 0.0010 0.0015 0.0012 | 42.55 -17.26 9.84   | 42.22 -17.78 10.79  |
| APC_0059 | K reference | Black 100%                           | 0.0221 0.0223 0.0255 |                      | 16.73 0.73 -2.09    | 15.49 -0.00 0.00    |
| APC_0059 | W reference | White 100%                           | 0.8500 0.8500 0.8500 |                      | 93.88 -0.00 0.00    | 93.88 -0.00 0.00    |
| APC_0060 | cell 1      | Magenta 100%                         | 0.5225 0.0672 0.2317 | 0.0026 0.0004 0.0012 | 49.00 53.07 -8.47   | 48.75 53.40 -8.19   |
| APC_0060 | cell 2      | Yellow 100%                          | 0.8314 0.5851 0.0000 | 0.0030 0.0021 0.0000 | 81.58 -3.40 82.49   | 81.55 -3.35 82.47   |
| APC_0060 | cell 3      | Black 15% · White 85%                | 0.1755 0.2193 0.2981 | 0.0011 0.0013 0.0017 | 53.57 -0.20 -12.02  | 53.37 -0.31 -11.84  |
| APC_0060 | cell 4      | Magenta 35% · Yellow 50% · Black 15% | 0.0399 0.0447 0.0433 | 0.0004 0.0004 0.0004 | 24.83 -1.65 0.10    | 24.06 -2.21 1.55    |
| APC_0060 | cell 5      | Magenta 15% · Yellow 15% · White 70% | 0.7661 0.4419 0.3034 | 0.0020 0.0012 0.0008 | 76.12 14.14 21.07   | 76.05 14.14 21.42   |
| APC_0060 | cell 6      | Yellow 85% · Black 15%               | 0.0383 0.0579 0.0391 | 0.0004 0.0005 0.0004 | 27.39 -8.14 5.76    | 26.72 -8.90 7.50    |
| APC_0060 | cell 7      | Magenta 85% · Black 15%              | 0.0513 0.0427 0.0649 | 0.0005 0.0004 0.0006 | 25.60 5.70 -7.53    | 24.87 5.49 -6.69    |
| APC_0060 | cell 8      | Black 45% · White 55%                | 0.0626 0.0735 0.0986 | 0.0009 0.0010 0.0012 | 32.48 0.52 -7.75    | 31.96 0.23 -7.14    |
| APC_0060 | cell 9      | Cyan 100%                            | 0.0378 0.3513 0.6325 | 0.0003 0.0019 0.0033 | 62.07 -13.91 -33.24 | 61.94 -14.03 -33.33 |
| APC_0060 | cell 10     | Cyan 35% · Magenta 35% · Yellow 30%  | 0.1838 0.1556 0.0921 | 0.0011 0.0010 0.0006 | 46.58 -0.70 14.84   | 46.30 -0.90 15.81   |
| APC_0060 | cell 11     | Cyan 85% · Black 15%                 | 0.0270 0.0388 0.0596 | 0.0005 0.0006 0.0009 | 22.94 -0.26 -9.70   | 22.10 -0.79 -8.90   |
| APC_0060 | cell 12     | Cyan 15% · Magenta 70% · Yellow 15%  | 0.2660 0.1002 0.1170 | 0.0016 0.0007 0.0008 | 43.76 22.29 4.98    | 43.44 22.39 5.70    |
| APC_0060 | cell 13     | Cyan 50% · Magenta 35% · Yellow 15%  | 0.1271 0.1360 0.1218 | 0.0008 0.0009 0.0008 | 43.22 -2.36 2.53    | 42.90 -2.59 3.19    |
| APC_0060 | cell 14     | Cyan 15% · Magenta 20% · Yellow 65%  | 0.3176 0.2088 0.0516 | 0.0014 0.0009 0.0003 | 54.09 2.52 37.07    | 53.89 2.39 38.60    |
| APC_0060 | cell 15     | Cyan 25% · Magenta 35% · White 40%   | 0.2900 0.2456 0.4542 | 0.0016 0.0013 0.0024 | 58.98 13.18 -21.50  | 58.83 13.20 -21.48  |
| APC_0060 | cell 16     | Cyan 60% · Magenta 25% · Yellow 15%  | 0.1108 0.1874 0.1371 | 0.0009 0.0012 0.0010 | 47.94 -13.16 5.87   | 47.68 -13.50 6.50   |
| APC_0060 | K reference | Black 100%                           | 0.0221 0.0223 0.0255 |                      | 16.73 0.73 -2.09    | 15.49 -0.00 0.00    |
| APC_0060 | W reference | White 100%                           | 0.8500 0.8500 0.8500 |                      | 93.88 -0.00 0.00    | 93.88 -0.00 0.00    |

## 3c. P3C calibration card, Dec 13 print, APC_0056 and APC_0060 read by the current detector. Measured 2026-12-15

- Files: `project/test-prints/card-2026-12-13/intake/` (`measured-current.json`, `measured-e2c-bases-current.json`, `intake-current.json`; sim `app/sims/card_ledger_current.sim.ts`). Every row carries `detectorVersion` `back-lit-dll-2026-12-15-gn-converged` in `measurements.json`.
- Detector labels: the section 3b rows (all four photos) carry `detectorVersion` `back-lit-dll-2026-12-15-pre-c8d0bf1` (the detector at commit c8d0bf1^). Nothing else about them changed.
- **Drift note.** Commit c8d0bf1 ("Card detector: Gauss-Newton runs to convergence", a convergence bug fix made for a CI failure, not after a score) moved every reading slightly: against the 3b rows of the same photos and cells, max |relative change of lin| 2.6 % (channels above the 2e-5 floor), K and W strip bands up to 1.3 %. The registered scores (`score/README.md`) used the earlier detector and stay as registered. New work reads with the current detector; the intake test reproduces the 3b rows with the frozen c8d0bf1^ detector copy to 1e-9.
- Normalization and Lab: as in section 3b.

| Photo    | Cell        | Recipe                               | lin (intake bases)   | se                   | Lab (intake bases)  | Lab (E2c bases)     |
| -------- | ----------- | ------------------------------------ | -------------------- | -------------------- | ------------------- | ------------------- |
| APC_0056 | cell 1      | Magenta 100%                         | 0.4921 0.0696 0.2263 | 0.0014 0.0002 0.0007 | 48.36 50.75 -8.64   | 48.11 51.07 -8.36   |
| APC_0056 | cell 2      | Yellow 100%                          | 0.7470 0.5229 0.0000 | 0.0019 0.0013 0.0000 | 78.04 -3.05 79.51   | 78.00 -2.99 79.48   |
| APC_0056 | cell 3      | Black 15% · White 85%                | 0.1810 0.2189 0.2920 | 0.0010 0.0012 0.0016 | 53.62 0.09 -11.14   | 53.42 -0.02 -10.95  |
| APC_0056 | cell 4      | Magenta 35% · Yellow 50% · Black 15% | 0.0387 0.0476 0.0422 | 0.0002 0.0003 0.0003 | 25.35 -3.48 1.37    | 24.60 -4.11 2.90    |
| APC_0056 | cell 5      | Magenta 15% · Yellow 15% · White 70% | 0.7602 0.4574 0.3150 | 0.0016 0.0010 0.0007 | 76.77 12.69 20.57   | 76.71 12.68 20.90   |
| APC_0056 | cell 8      | Black 45% · White 55%                | 0.0495 0.0630 0.0852 | 0.0010 0.0011 0.0014 | 29.83 -0.39 -7.92   | 29.25 -0.76 -7.24   |
| APC_0056 | cell 9      | Cyan 100%                            | 0.0342 0.3372 0.5843 | 0.0002 0.0013 0.0022 | 60.83 -15.10 -31.15 | 60.69 -15.24 -31.21 |
| APC_0056 | cell 10     | Cyan 35% · Magenta 35% · Yellow 30%  | 0.1744 0.1525 0.0883 | 0.0008 0.0007 0.0004 | 45.98 -1.59 15.01   | 45.69 -1.80 16.00   |
| APC_0056 | cell 11     | Cyan 85% · Black 15%                 | 0.0247 0.0411 0.0624 | 0.0003 0.0003 0.0005 | 23.38 -1.64 -10.13  | 22.56 -2.23 -9.38   |
| APC_0056 | cell 12     | Cyan 15% · Magenta 70% · Yellow 15%  | 0.2547 0.0995 0.1176 | 0.0011 0.0005 0.0005 | 43.33 21.40 4.17    | 43.01 21.49 4.88    |
| APC_0056 | cell 13     | Cyan 50% · Magenta 35% · Yellow 15%  | 0.1254 0.1386 0.1233 | 0.0007 0.0007 0.0007 | 43.46 -3.03 2.50    | 43.14 -3.27 3.15    |
| APC_0056 | cell 14     | Cyan 15% · Magenta 20% · Yellow 65%  | 0.3084 0.1991 0.0436 | 0.0013 0.0009 0.0003 | 53.07 2.74 38.53    | 52.86 2.60 40.22    |
| APC_0056 | cell 15     | Cyan 25% · Magenta 35% · White 40%   | 0.2950 0.2466 0.4570 | 0.0015 0.0013 0.0024 | 59.17 13.50 -21.49  | 59.01 13.53 -21.46  |
| APC_0056 | cell 16     | Cyan 60% · Magenta 25% · Yellow 15%  | 0.0885 0.1654 0.1095 | 0.0009 0.0013 0.0011 | 44.94 -15.09 7.75   | 44.64 -15.51 8.53   |
| APC_0056 | K reference | Black 100%                           | 0.0221 0.0223 0.0255 |                      | 16.73 0.73 -2.09    | 15.49 -0.00 0.00    |
| APC_0056 | W reference | White 100%                           | 0.8500 0.8500 0.8500 |                      | 93.88 -0.00 0.00    | 93.88 -0.00 0.00    |
| APC_0056 | cell 6      | Yellow 85% · Black 15%               | unreadable           |                      |                     |                     |
| APC_0056 | cell 7      | Magenta 85% · Black 15%              | unreadable           |                      |                     |                     |
| APC_0060 | cell 1      | Magenta 100%                         | 0.5222 0.0672 0.2317 | 0.0026 0.0004 0.0012 | 48.98 53.07 -8.48   | 48.74 53.40 -8.20   |
| APC_0060 | cell 2      | Yellow 100%                          | 0.8302 0.5852 0.0000 | 0.0029 0.0021 0.0000 | 81.57 -3.48 82.48   | 81.54 -3.43 82.46   |
| APC_0060 | cell 3      | Black 15% · White 85%                | 0.1757 0.2191 0.2980 | 0.0011 0.0013 0.0017 | 53.56 -0.15 -12.03  | 53.35 -0.26 -11.85  |
| APC_0060 | cell 4      | Magenta 35% · Yellow 50% · Black 15% | 0.0400 0.0446 0.0435 | 0.0004 0.0004 0.0004 | 24.82 -1.58 0.01    | 24.05 -2.14 1.46    |
| APC_0060 | cell 5      | Magenta 15% · Yellow 15% · White 70% | 0.7660 0.4418 0.3033 | 0.0020 0.0012 0.0008 | 76.12 14.14 21.07   | 76.05 14.14 21.42   |
| APC_0060 | cell 6      | Yellow 85% · Black 15%               | 0.0383 0.0579 0.0391 | 0.0004 0.0005 0.0004 | 27.39 -8.14 5.76    | 26.72 -8.90 7.50    |
| APC_0060 | cell 7      | Magenta 85% · Black 15%              | 0.0513 0.0427 0.0649 | 0.0005 0.0004 0.0006 | 25.61 5.67 -7.51    | 24.88 5.46 -6.68    |
| APC_0060 | cell 8      | Black 45% · White 55%                | 0.0625 0.0735 0.0989 | 0.0009 0.0010 0.0012 | 32.48 0.53 -7.82    | 31.97 0.24 -7.21    |
| APC_0060 | cell 9      | Cyan 100%                            | 0.0368 0.3515 0.6322 | 0.0003 0.0018 0.0032 | 62.07 -14.05 -33.23 | 61.94 -14.17 -33.32 |
| APC_0060 | cell 10     | Cyan 35% · Magenta 35% · Yellow 30%  | 0.1842 0.1557 0.0919 | 0.0011 0.0010 0.0006 | 46.60 -0.68 14.95   | 46.32 -0.88 15.91   |
| APC_0060 | cell 11     | Cyan 85% · Black 15%                 | 0.0276 0.0392 0.0594 | 0.0005 0.0006 0.0009 | 23.05 -0.27 -9.46   | 22.21 -0.80 -8.65   |
| APC_0060 | cell 12     | Cyan 15% · Magenta 70% · Yellow 15%  | 0.2661 0.1003 0.1170 | 0.0016 0.0007 0.0008 | 43.77 22.27 5.01    | 43.46 22.37 5.73    |
| APC_0060 | cell 13     | Cyan 50% · Magenta 35% · Yellow 15%  | 0.1271 0.1360 0.1219 | 0.0008 0.0009 0.0008 | 43.23 -2.35 2.50    | 42.91 -2.58 3.17    |
| APC_0060 | cell 14     | Cyan 15% · Magenta 20% · Yellow 65%  | 0.3179 0.2088 0.0516 | 0.0014 0.0009 0.0003 | 54.10 2.55 37.08    | 53.89 2.41 38.60    |
| APC_0060 | cell 15     | Cyan 25% · Magenta 35% · White 40%   | 0.2893 0.2454 0.4543 | 0.0016 0.0013 0.0024 | 58.96 13.15 -21.55  | 58.80 13.18 -21.53  |
| APC_0060 | cell 16     | Cyan 60% · Magenta 25% · Yellow 15%  | 0.1106 0.1874 0.1370 | 0.0009 0.0012 0.0010 | 47.93 -13.20 5.89   | 47.67 -13.53 6.52   |
| APC_0060 | K reference | Black 100%                           | 0.0221 0.0223 0.0255 |                      | 16.73 0.73 -2.09    | 15.49 -0.00 0.00    |
| APC_0060 | W reference | White 100%                           | 0.8500 0.8500 0.8500 |                      | 93.88 -0.00 0.00    | 93.88 -0.00 0.00    |

## 3d. P3C calibration card, Dec 13 print, five photos with a black cloth behind it (APC_0061 to 0065, taken 2026-12-23). Read once 2026-12-24

- Registration: `project/calibration/photo-session-2026-12/preregistration.md`, Amendment 3 (committed and pushed before the reading). Set `cloth1`.
- Result: **`cloth1` does not count** (11 of 16 cells; the rule asks for 16). Job 1 runs with pairs A and B (k = 2, 30 calibrations).
- **All five show the card's other face** (mirrored left to right: the Dec 13 photos have Magenta top left, these have it top right). The frozen detector cannot see this (the strips are the same from both sides), so its cell ids are positions as seen: physical cell = 9 - i (top row), 25 - i (bottom row). The rows below carry the physical cell. A 16-cell result would have been silently wrong. The result does not change: 11 cells either way.
- APC_0061, 0062, 0063: the measurement found no usable white reference and fell back to a black-only scale, so no cell is normalised by its own strips (invalid by the registered rule; no values kept). The frozen intake stops on such a photo with `measurement carries no rel` instead of listing the cells; their rows come from the same measurement code, status only.
- APC_0064, 0065: read by the frozen intake; both outlines lie on the card in the grey preview. Intake ids 6, 7, 8, 14, 15 are unreadable in both (black band too bright, white band clipped or edge).
- Normalisation: relative to each cell's own black and white strips (0 = black strip, 1 = white strip), linear R G B. No bases, no Lab (the frozen intake of job 1 compares on this scale).
- Code: intake of commit 5495f58a with `cloth1.ts` (half-turn correction) on top. Files: `project/calibration/photo-session-2026-12/cloth1.json` (combined, APC_0064 and 0065) and `cloth1-readings.json` (per photo). Script: `scripts/card_cloth1_ledger.py`. No overlay images: the photos are not committed.
- Photo hashes (sha256, first 16 digits), original upload and working copy with GPS removed (`scripts/strip_gps_dng.py`, pixel data byte-identical):

| Photo    | Original         | Copy without GPS |
| -------- | ---------------- | ---------------- |
| APC_0061 | d3f34035d1574f6b | c29749187b1a5fe1 |
| APC_0062 | 6fd74745c9f64e84 | 94534f3fdb39034d |
| APC_0063 | e55d0ac644486760 | 6f9c14f6549b56f0 |
| APC_0064 | 3165ae07e538c9a4 | be2bd89304c47816 |
| APC_0065 | c5b5efe04ccb3add | 7ddb00722502ba47 |

| Photo    | Cell    | Intake id | Recipe                               | rel                                                                              | se                   |
| -------- | ------- | --------- | ------------------------------------ | -------------------------------------------------------------------------------- | -------------------- |
| APC_0061 | cell 8  | cell1     | Black 45% · White 55%                | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0061 | cell 7  | cell2     | Magenta 85% · Black 15%              | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0061 | cell 6  | cell3     | Yellow 85% · Black 15%               | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0061 | cell 5  | cell4     | Magenta 15% · Yellow 15% · White 70% | unreadable (the measuring spot is over-exposed)                                  |                      |
| APC_0061 | cell 4  | cell5     | Magenta 35% · Yellow 50% · Black 15% | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0061 | cell 3  | cell6     | Black 15% · White 85%                | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0061 | cell 2  | cell7     | Yellow 100%                          | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0061 | cell 1  | cell8     | Magenta 100%                         | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0061 | cell 16 | cell9     | Cyan 60% · Magenta 25% · Yellow 15%  | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0061 | cell 15 | cell10    | Cyan 25% · Magenta 35% · White 40%   | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0061 | cell 14 | cell11    | Cyan 15% · Magenta 20% · Yellow 65%  | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0061 | cell 13 | cell12    | Cyan 50% · Magenta 35% · Yellow 15%  | unreadable (the measuring spot straddles an edge)                                |                      |
| APC_0061 | cell 12 | cell13    | Cyan 15% · Magenta 70% · Yellow 15%  | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0061 | cell 11 | cell14    | Cyan 85% · Black 15%                 | unreadable (the measuring spot straddles an edge)                                |                      |
| APC_0061 | cell 10 | cell15    | Cyan 35% · Magenta 35% · Yellow 30%  | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0061 | cell 9  | cell16    | Cyan 100%                            | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0062 | cell 8  | cell1     | Black 45% · White 55%                | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0062 | cell 7  | cell2     | Magenta 85% · Black 15%              | unreadable (the measuring spot straddles an edge)                                |                      |
| APC_0062 | cell 6  | cell3     | Yellow 85% · Black 15%               | unreadable (the measuring spot straddles an edge)                                |                      |
| APC_0062 | cell 5  | cell4     | Magenta 15% · Yellow 15% · White 70% | unreadable (the measuring spot straddles an edge)                                |                      |
| APC_0062 | cell 4  | cell5     | Magenta 35% · Yellow 50% · Black 15% | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0062 | cell 3  | cell6     | Black 15% · White 85%                | unreadable (the measuring spot straddles an edge)                                |                      |
| APC_0062 | cell 2  | cell7     | Yellow 100%                          | unreadable (the measuring spot straddles an edge)                                |                      |
| APC_0062 | cell 1  | cell8     | Magenta 100%                         | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0062 | cell 16 | cell9     | Cyan 60% · Magenta 25% · Yellow 15%  | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0062 | cell 15 | cell10    | Cyan 25% · Magenta 35% · White 40%   | unreadable (the measuring spot straddles an edge)                                |                      |
| APC_0062 | cell 14 | cell11    | Cyan 15% · Magenta 20% · Yellow 65%  | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0062 | cell 13 | cell12    | Cyan 50% · Magenta 35% · Yellow 15%  | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0062 | cell 12 | cell13    | Cyan 15% · Magenta 70% · Yellow 15%  | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0062 | cell 11 | cell14    | Cyan 85% · Black 15%                 | unreadable (the measuring spot straddles an edge)                                |                      |
| APC_0062 | cell 10 | cell15    | Cyan 35% · Magenta 35% · Yellow 30%  | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0062 | cell 9  | cell16    | Cyan 100%                            | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0063 | cell 8  | cell1     | Black 45% · White 55%                | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0063 | cell 7  | cell2     | Magenta 85% · Black 15%              | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0063 | cell 6  | cell3     | Yellow 85% · Black 15%               | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0063 | cell 5  | cell4     | Magenta 15% · Yellow 15% · White 70% | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0063 | cell 4  | cell5     | Magenta 35% · Yellow 50% · Black 15% | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0063 | cell 3  | cell6     | Black 15% · White 85%                | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0063 | cell 2  | cell7     | Yellow 100%                          | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0063 | cell 1  | cell8     | Magenta 100%                         | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0063 | cell 16 | cell9     | Cyan 60% · Magenta 25% · Yellow 15%  | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0063 | cell 15 | cell10    | Cyan 25% · Magenta 35% · White 40%   | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0063 | cell 14 | cell11    | Cyan 15% · Magenta 20% · Yellow 65%  | unreadable (the measuring spot straddles an edge)                                |                      |
| APC_0063 | cell 13 | cell12    | Cyan 50% · Magenta 35% · Yellow 15%  | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0063 | cell 12 | cell13    | Cyan 15% · Magenta 70% · Yellow 15%  | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0063 | cell 11 | cell14    | Cyan 85% · Black 15%                 | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0063 | cell 10 | cell15    | Cyan 35% · Magenta 35% · Yellow 30%  | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0063 | cell 9  | cell16    | Cyan 100%                            | unreadable (not normalised by its own strips (black; no white reference nub))    |                      |
| APC_0064 | cell 8  | cell1     | Black 45% · White 55%                | 0.0419 0.0532 0.0755                                                             | 0.0005 0.0006 0.0008 |
| APC_0064 | cell 7  | cell2     | Magenta 85% · Black 15%              | 0.0270 0.0178 0.0445                                                             | 0.0005 0.0004 0.0006 |
| APC_0064 | cell 6  | cell3     | Yellow 85% · Black 15%               | 0.0270 0.0432 0.0143                                                             | 0.0004 0.0005 0.0003 |
| APC_0064 | cell 5  | cell4     | Magenta 15% · Yellow 15% · White 70% | 0.8388 0.4722 0.2701                                                             | 0.0027 0.0016 0.0010 |
| APC_0064 | cell 4  | cell5     | Magenta 35% · Yellow 50% · Black 15% | 0.0275 0.0298 0.0169                                                             | 0.0007 0.0007 0.0006 |
| APC_0064 | cell 3  | cell6     | Black 15% · White 85%                | unreadable (black band reads too bright: glare?)                                 |                      |
| APC_0064 | cell 2  | cell7     | Yellow 100%                          | unreadable (black band reads too bright: glare?)                                 |                      |
| APC_0064 | cell 1  | cell8     | Magenta 100%                         | unreadable (the measuring spot straddles an edge (its own black or white strip)) |                      |
| APC_0064 | cell 16 | cell9     | Cyan 60% · Magenta 25% · Yellow 15%  | 0.0924 0.1544 0.1181                                                             | 0.0006 0.0009 0.0007 |
| APC_0064 | cell 15 | cell10    | Cyan 25% · Magenta 35% · White 40%   | 0.2783 0.2116 0.5100                                                             | 0.0013 0.0010 0.0022 |
| APC_0064 | cell 14 | cell11    | Cyan 15% · Magenta 20% · Yellow 65%  | 0.2744 0.1942 0.0057                                                             | 0.0014 0.0010 0.0002 |
| APC_0064 | cell 13 | cell12    | Cyan 50% · Magenta 35% · Yellow 15%  | 0.0896 0.0930 0.0797                                                             | 0.0008 0.0008 0.0008 |
| APC_0064 | cell 12 | cell13    | Cyan 15% · Magenta 70% · Yellow 15%  | 0.2559 0.0765 0.1033                                                             | 0.0018 0.0007 0.0009 |
| APC_0064 | cell 11 | cell14    | Cyan 85% · Black 15%                 | unreadable (black band reads too bright: glare?)                                 |                      |
| APC_0064 | cell 10 | cell15    | Cyan 35% · Magenta 35% · Yellow 30%  | unreadable (black band reads too bright: glare?)                                 |                      |
| APC_0064 | cell 9  | cell16    | Cyan 100%                            | unreadable (the measuring spot straddles an edge (its own black or white strip)) |                      |
| APC_0065 | cell 8  | cell1     | Black 45% · White 55%                | 0.0467 0.0533 0.0748                                                             | 0.0006 0.0007 0.0009 |
| APC_0065 | cell 7  | cell2     | Magenta 85% · Black 15%              | 0.0277 0.0180 0.0429                                                             | 0.0005 0.0004 0.0007 |
| APC_0065 | cell 6  | cell3     | Yellow 85% · Black 15%               | 0.0272 0.0454 0.0138                                                             | 0.0004 0.0005 0.0003 |
| APC_0065 | cell 5  | cell4     | Magenta 15% · Yellow 15% · White 70% | 0.8486 0.4667 0.2576                                                             | 0.0029 0.0017 0.0011 |
| APC_0065 | cell 4  | cell5     | Magenta 35% · Yellow 50% · Black 15% | 0.0231 0.0232 0.0121                                                             | 0.0014 0.0013 0.0012 |
| APC_0065 | cell 3  | cell6     | Black 15% · White 85%                | unreadable (black band reads too bright: glare?)                                 |                      |
| APC_0065 | cell 2  | cell7     | Yellow 100%                          | unreadable (black band reads too bright: glare?)                                 |                      |
| APC_0065 | cell 1  | cell8     | Magenta 100%                         | unreadable (white band is clipped)                                               |                      |
| APC_0065 | cell 16 | cell9     | Cyan 60% · Magenta 25% · Yellow 15%  | 0.0946 0.1516 0.1175                                                             | 0.0006 0.0008 0.0007 |
| APC_0065 | cell 15 | cell10    | Cyan 25% · Magenta 35% · White 40%   | 0.2811 0.2134 0.5138                                                             | 0.0012 0.0009 0.0021 |
| APC_0065 | cell 14 | cell11    | Cyan 15% · Magenta 20% · Yellow 65%  | 0.2816 0.1966 0.0064                                                             | 0.0015 0.0011 0.0002 |
| APC_0065 | cell 13 | cell12    | Cyan 50% · Magenta 35% · Yellow 15%  | 0.0770 0.0827 0.0640                                                             | 0.0009 0.0009 0.0008 |
| APC_0065 | cell 12 | cell13    | Cyan 15% · Magenta 70% · Yellow 15%  | 0.2647 0.0834 0.1078                                                             | 0.0023 0.0010 0.0013 |
| APC_0065 | cell 11 | cell14    | Cyan 85% · Black 15%                 | unreadable (black band reads too bright: glare?)                                 |                      |
| APC_0065 | cell 10 | cell15    | Cyan 35% · Magenta 35% · Yellow 30%  | unreadable (black band reads too bright: glare?)                                 |                      |
| APC_0065 | cell 9  | cell16    | Cyan 100%                            | 0.0226 0.2675 0.6359                                                             | 0.0004 0.0014 0.0030 |

## 3e. P3C calibration card, Dec 13 print, APC_0056, 0057, 0059, 0060 read by card-rel-v2. Measured 2026-12-27

- Why: the reader dropped a white strip for a shadow outside the windows it reads; job 1 Amendment 5 (`project/calibration/photo-session-2026-12/preregistration.md`). Opened development data.
- Same stored photos, detector and decoder as 3b and targets-v2. Files: `data/benchmark/production/targets/dec13/targets-v3.json` (per photo and combined). Script: `scripts/card_reread_v2_ledger.py`.
- Normalisation: `rel = (patch - K) / (W - K)` per channel, K the cell's own black strip over the cell's rows, W the straight line through the row's usable white strips at the cell. `relSe` holds the line's variance. No overlay images (same windows as 3b).

| Photo    | Cell    | Recipe                               | rel                   | relSe                |
| -------- | ------- | ------------------------------------ | --------------------- | -------------------- |
| APC_0056 | cell 1  | Magenta 100%                         | 0.5905 0.0586 0.2509  | 0.0203 0.0010 0.0074 |
| APC_0056 | cell 2  | Yellow 100%                          | 0.8997 0.6026 -0.0379 | 0.0244 0.0079 0.0009 |
| APC_0056 | cell 3  | Black 15% · White 85%                | 0.1838 0.2383 0.3262  | 0.0043 0.0029 0.0065 |
| APC_0056 | cell 4  | Magenta 35% · Yellow 50% · Black 15% | 0.0189 0.0299 0.0198  | 0.0005 0.0004 0.0004 |
| APC_0056 | cell 5  | Magenta 15% · Yellow 15% · White 70% | 0.8939 0.5281 0.3499  | 0.0169 0.0048 0.0057 |
| APC_0056 | cell 6  | Yellow 85% · Black 15%               | unreadable            |                      |
| APC_0056 | cell 7  | Magenta 85% · Black 15%              | unreadable            |                      |
| APC_0056 | cell 8  | Black 45% · White 55%                | 0.0334 0.0490 0.0724  | 0.0017 0.0016 0.0029 |
| APC_0056 | cell 9  | Cyan 100%                            | 0.0151 0.3945 0.7143  | 0.0006 0.0066 0.0211 |
| APC_0056 | cell 10 | Cyan 35% · Magenta 35% · Yellow 30%  | 0.1858 0.1572 0.0772  | 0.0051 0.0022 0.0018 |
| APC_0056 | cell 11 | Cyan 85% · Black 15%                 | 0.0030 0.0227 0.0441  | 0.0003 0.0005 0.0010 |
| APC_0056 | cell 12 | Cyan 15% · Magenta 70% · Yellow 15%  | 0.2680 0.0898 0.1061  | 0.0052 0.0010 0.0018 |
| APC_0056 | cell 13 | Cyan 50% · Magenta 35% · Yellow 15%  | 0.1257 0.1418 0.1180  | 0.0025 0.0016 0.0021 |
| APC_0056 | cell 14 | Cyan 15% · Magenta 20% · Yellow 65%  | 0.3392 0.2086 0.0211  | 0.0078 0.0025 0.0005 |
| APC_0056 | cell 15 | Cyan 25% · Magenta 35% · White 40%   | 0.3384 0.2784 0.5457  | 0.0094 0.0040 0.0132 |
| APC_0056 | cell 16 | Cyan 60% · Magenta 25% · Yellow 15%  | 0.0803 0.1720 0.1028  | 0.0032 0.0035 0.0036 |
| APC_0057 | cell 1  | Magenta 100%                         | 0.6863 0.0568 0.2771  | 0.0311 0.0018 0.0119 |
| APC_0057 | cell 2  | Yellow 100%                          | 1.1186 0.7531 -0.0737 | 0.0403 0.0186 0.0025 |
| APC_0057 | cell 3  | Black 15% · White 85%                | 0.1733 0.2357 0.3309  | 0.0053 0.0051 0.0095 |
| APC_0057 | cell 4  | Magenta 35% · Yellow 50% · Black 15% | 0.0154 0.0232 0.0143  | 0.0006 0.0007 0.0007 |
| APC_0057 | cell 5  | Magenta 15% · Yellow 15% · White 70% | 0.9465 0.5163 0.3392  | 0.0236 0.0089 0.0080 |
| APC_0057 | cell 6  | Yellow 85% · Black 15%               | 0.0228 0.0354 0.0157  | 0.0009 0.0011 0.0009 |
| APC_0057 | cell 7  | Magenta 85% · Black 15%              | 0.0366 0.0265 0.0540  | 0.0015 0.0010 0.0022 |
| APC_0057 | cell 8  | Black 45% · White 55%                | 0.0557 0.0519 0.0787  | 0.0030 0.0023 0.0040 |
| APC_0057 | cell 9  | Cyan 100%                            | 0.0196 0.4636 0.9148  | 0.0010 0.0146 0.0396 |
| APC_0057 | cell 10 | Cyan 35% · Magenta 35% · Yellow 30%  | 0.2081 0.1652 0.0785  | 0.0076 0.0042 0.0028 |
| APC_0057 | cell 11 | Cyan 85% · Black 15%                 | 0.0035 0.0198 0.0382  | 0.0006 0.0008 0.0015 |
| APC_0057 | cell 12 | Cyan 15% · Magenta 70% · Yellow 15%  | 0.2845 0.0891 0.1031  | 0.0074 0.0017 0.0026 |
| APC_0057 | cell 13 | Cyan 50% · Magenta 35% · Yellow 15%  | 0.1278 0.1415 0.1197  | 0.0034 0.0027 0.0030 |
| APC_0057 | cell 14 | Cyan 15% · Magenta 20% · Yellow 65%  | 0.3615 0.2159 0.0272  | 0.0108 0.0046 0.0009 |
| APC_0057 | cell 15 | Cyan 25% · Magenta 35% · White 40%   | 0.3354 0.2762 0.5545  | 0.0122 0.0070 0.0190 |
| APC_0057 | cell 16 | Cyan 60% · Magenta 25% · Yellow 15%  | 0.1098 0.1948 0.1328  | 0.0052 0.0065 0.0061 |
| APC_0059 | cell 1  | Magenta 100%                         | 0.6584 0.0604 0.2682  | 0.0405 0.0029 0.0153 |
| APC_0059 | cell 2  | Yellow 100%                          | 1.0285 0.6641 -0.0442 | 0.0503 0.0250 0.0020 |
| APC_0059 | cell 3  | Black 15% · White 85%                | 0.1652 0.2215 0.3087  | 0.0068 0.0071 0.0117 |
| APC_0059 | cell 4  | Magenta 35% · Yellow 50% · Black 15% | 0.0167 0.0278 0.0205  | 0.0008 0.0009 0.0008 |
| APC_0059 | cell 5  | Magenta 15% · Yellow 15% · White 70% | 0.9285 0.5274 0.3537  | 0.0318 0.0139 0.0111 |
| APC_0059 | cell 6  | Yellow 85% · Black 15%               | 0.0115 0.0272 -0.0008 | 0.0008 0.0012 0.0007 |
| APC_0059 | cell 7  | Magenta 85% · Black 15%              | 0.0315 0.0242 0.0530  | 0.0020 0.0014 0.0029 |
| APC_0059 | cell 8  | Black 45% · White 55%                | 0.0188 0.0220 0.0503  | 0.0022 0.0022 0.0040 |
| APC_0059 | cell 9  | Cyan 100%                            | 0.0114 0.4158 0.8043  | 0.0008 0.0201 0.0462 |
| APC_0059 | cell 10 | Cyan 35% · Magenta 35% · Yellow 30%  | 0.2054 0.1593 0.0805  | 0.0101 0.0061 0.0037 |
| APC_0059 | cell 11 | Cyan 85% · Black 15%                 | 0.0035 0.0192 0.0409  | 0.0006 0.0009 0.0018 |
| APC_0059 | cell 12 | Cyan 15% · Magenta 70% · Yellow 15%  | 0.2823 0.0865 0.1025  | 0.0098 0.0024 0.0033 |
| APC_0059 | cell 13 | Cyan 50% · Magenta 35% · Yellow 15%  | 0.1353 0.1410 0.1207  | 0.0047 0.0038 0.0039 |
| APC_0059 | cell 14 | Cyan 15% · Magenta 20% · Yellow 65%  | 0.3449 0.2043 0.0190  | 0.0142 0.0065 0.0008 |
| APC_0059 | cell 15 | Cyan 25% · Magenta 35% · White 40%   | 0.3379 0.2740 0.5465  | 0.0168 0.0106 0.0252 |
| APC_0059 | cell 16 | Cyan 60% · Magenta 25% · Yellow 15%  | 0.0597 0.1548 0.0765  | 0.0042 0.0082 0.0050 |
| APC_0060 | cell 1  | Magenta 100%                         | 0.6718 0.0603 0.2823  | 0.0495 0.0035 0.0184 |
| APC_0060 | cell 2  | Yellow 100%                          | 1.0282 0.6921 -0.0560 | 0.0599 0.0317 0.0029 |
| APC_0060 | cell 3  | Black 15% · White 85%                | 0.1713 0.2303 0.3229  | 0.0083 0.0088 0.0137 |
| APC_0060 | cell 4  | Magenta 35% · Yellow 50% · Black 15% | 0.0190 0.0243 0.0195  | 0.0009 0.0009 0.0008 |
| APC_0060 | cell 5  | Magenta 15% · Yellow 15% · White 70% | 0.8978 0.5130 0.3411  | 0.0361 0.0163 0.0121 |
| APC_0060 | cell 6  | Yellow 85% · Black 15%               | 0.0186 0.0407 0.0155  | 0.0010 0.0016 0.0008 |
| APC_0060 | cell 7  | Magenta 85% · Black 15%              | 0.0375 0.0263 0.0512  | 0.0023 0.0013 0.0027 |
| APC_0060 | cell 8  | Black 45% · White 55%                | 0.0499 0.0620 0.0889  | 0.0038 0.0038 0.0060 |
| APC_0060 | cell 9  | Cyan 100%                            | 0.0194 0.4393 0.8302  | 0.0015 0.0257 0.0543 |
| APC_0060 | cell 10 | Cyan 35% · Magenta 35% · Yellow 30%  | 0.1999 0.1619 0.0812  | 0.0116 0.0075 0.0042 |
| APC_0060 | cell 11 | Cyan 85% · Black 15%                 | 0.0063 0.0200 0.0401  | 0.0007 0.0010 0.0020 |
| APC_0060 | cell 12 | Cyan 15% · Magenta 70% · Yellow 15%  | 0.2663 0.0854 0.0986  | 0.0109 0.0028 0.0036 |
| APC_0060 | cell 13 | Cyan 50% · Magenta 35% · Yellow 15%  | 0.1285 0.1405 0.1198  | 0.0053 0.0046 0.0043 |
| APC_0060 | cell 14 | Cyan 15% · Magenta 20% · Yellow 65%  | 0.3422 0.2148 0.0300  | 0.0165 0.0082 0.0013 |
| APC_0060 | cell 15 | Cyan 25% · Magenta 35% · White 40%   | 0.3405 0.2846 0.5535  | 0.0197 0.0130 0.0282 |
| APC_0060 | cell 16 | Cyan 60% · Magenta 25% · Yellow 15%  | 0.1071 0.1979 0.1342  | 0.0080 0.0116 0.0088 |

## P3C flat tops print (stage 3B). Printed for the registration of Dec 23, nine photos Dec 24, scored once Dec 24

_2026-12-31: code removed from main Dec 31; run it from commit 6855e68f._

- Files: `project/test-prints/s3b-flat-tops/` (registration, predictions, `READOUT-FREEZE.md`, `scores.json`); every window of every photo (tiles, white strips, black lines): `flat_tops/windows.json`.
- Photos: nine RAW (APC_0066 to 0074, iPhone 16, daylight, white paper, the print turned between shots). Not in the repo; their SHA-256 are in the rows. Corners marked from the images (`READOUT-FREEZE.md`, AMENDMENT2 and 3). Cropped overlays without metadata: `project/measurements/overlays/flat_tops/`.
- Normalisation: each window by its own black line and white strip only, on the bases of the prediction arm (`estimate`, `card`). Combined value per tile: mean of the passing photos (guards G3 to G5, reference tests, glare and back light across photos); set-aside photos and reasons are in the `combined` rows.
- Rows in `measurements.json`: print `P3C flat tops print (stage 3B)`, one per photo and tile, plus one combined row per tile with the scored dE00. Written by `app/sims/s3b_flat_tops_ledger.sim.ts`, which checks that its combined values give the scored dE00.

| Tile | Role | Recipe                               | Photos used (card) | lin, estimate bases  | lin, card bases      |
| ---- | ---- | ------------------------------------ | ------------------ | -------------------- | -------------------- |
| r1c1 | R    | Cyan 40% · Magenta 25% · Black 35%   | 7                  | 0.0234 0.0236 0.0261 | 0.0221 0.0220 0.0216 |
| r1c2 | S    | Cyan 70% · Magenta 15% · Black 15%   | 8                  | 0.0274 0.0295 0.0366 | 0.0253 0.0273 0.0312 |
| r1c3 | R    | Cyan 20% · Magenta 60% · Black 20%   | 8                  | 0.0271 0.0268 0.0330 | 0.0250 0.0245 0.0275 |
| r1c4 | S    | Magenta 85% · Black 15%              | 9                  | 0.0291 0.0265 0.0339 | 0.0270 0.0243 0.0285 |
| r2c1 | R    | Magenta 20% · Yellow 65% · Black 15% | 7                  | 0.0356 0.0359 0.0340 | 0.0335 0.0336 0.0285 |
| r2c2 | S    | Yellow 85% · Black 15%               | 8                  | 0.0343 0.0356 0.0327 | 0.0322 0.0333 0.0272 |
| r2c3 | R    | Cyan 20% · Magenta 15% · White 65%   | 9                  | 0.4390 0.4514 0.6778 | 0.4380 0.4503 0.6766 |
| r2c4 | S    | Cyan 40% · Magenta 20% · White 40%   | 9                  | 0.2692 0.3247 0.5637 | 0.2677 0.3233 0.5618 |
| r3c1 | R    | Cyan 15% · Magenta 50% · White 35%   | 9                  | 0.4116 0.2579 0.4699 | 0.4105 0.2563 0.4674 |
| r3c2 | S    | Cyan 25% · Magenta 60% · White 15%   | 9                  | 0.2954 0.1803 0.3757 | 0.2940 0.1784 0.3725 |
| r3c3 | R    | Cyan 15% · Yellow 15% · White 70%    | 9                  | 0.5152 0.6551 0.4150 | 0.5144 0.6546 0.4121 |
| r3c4 | S    | Cyan 25% · Yellow 20% · White 55%    | 9                  | 0.4080 0.5823 0.3231 | 0.4069 0.5816 0.3195 |
| r4c1 | R    | Cyan 35% · Magenta 35% · Yellow 30%  | 9                  | 0.1914 0.1578 0.0836 | 0.1897 0.1559 0.0785 |
| r4c2 | S    | Cyan 55% · Magenta 30% · Yellow 15%  | 9                  | 0.1905 0.2109 0.1596 | 0.1888 0.2092 0.1550 |
| r4c3 | R    | Cyan 20% · Magenta 80%               | 9                  | 0.2609 0.0959 0.2469 | 0.2594 0.0938 0.2429 |
| r4c4 | S    | Cyan 30% · Magenta 70%               | 9                  | 0.1974 0.0926 0.2424 | 0.1958 0.0905 0.2384 |
| r5c1 | R    | Cyan 20% · Yellow 80%                | 9                  | 0.2944 0.3734 0.0188 | 0.2930 0.3721 0.0133 |
| r5c2 | S    | Cyan 35% · Yellow 65%                | 8                  | 0.1782 0.3067 0.0284 | 0.1765 0.3052 0.0229 |
| r5c3 | solo | Cyan 100%                            | 8                  | 0.0462 0.2534 0.5009 | 0.0441 0.2518 0.4986 |
| r5c4 | solo | Magenta 100%                         | 8                  | 0.3503 0.0661 0.2008 | 0.3490 0.0640 0.1964 |
| r6c1 | solo | Yellow 100%                          | 7                  | 0.4612 0.4014 0.0015 | 0.4602 0.4001 0.0005 |

## Job 1 evaluation cards, photos of Dec 27 (backing assumed dark, provisional)

Photos APC_0075 to 0099; 12 accepted (card A: 0083 to 0088; card B: 0077 to 0082), 13 refused by the reader (no values). Normalisation: each cell between its own black (0) and white (1) strips, linear light, reader card-rel-v3 (commit 913a9bed). One row per accepted photo and cell is in `measurements.json`; the combined values (targets-v2, the values scored) are below. Files: `data/benchmark/production/eval-2b/score-backing-assumed/`.

| Card | Cell   | Recipe                               | rel                     | se                   |
| ---- | ------ | ------------------------------------ | ----------------------- | -------------------- |
| A    | cell1  | Cyan 30% · Black 70%                 | -0.0045 -0.0017 -0.0021 | 0.0068 0.0066 0.0074 |
| A    | cell2  | Cyan 20% · Yellow 35% · White 45%    | 0.4205 0.6017 0.1727    | 0.0047 0.0053 0.0055 |
| A    | cell3  | Cyan 20% · Magenta 55% · White 25%   | 0.3110 0.1664 0.4241    | 0.0040 0.0041 0.0045 |
| A    | cell4  | Cyan 20% · Magenta 30% · White 50%   | 0.4019 0.3196 0.6074    | 0.0033 0.0034 0.0043 |
| A    | cell5  | Cyan 30% · Magenta 70%               | 0.1845 0.0831 0.2807    | 0.0032 0.0032 0.0035 |
| A    | cell6  | Magenta 30% · White 70%              | 0.8168 0.3918 0.6632    | 0.0042 0.0034 0.0045 |
| A    | cell7  | Cyan 30% · Magenta 25% · White 45%   | 0.2992 0.3083 0.6023    | 0.0034 0.0034 0.0051 |
| A    | cell8  | Black 85% · White 15%                | -0.0034 -0.0018 -0.0034 | 0.0035 0.0033 0.0039 |
| A    | cell9  | Yellow 30% · White 70%               | 0.8890 0.7945 0.2361    | 0.0071 0.0077 0.0059 |
| A    | cell10 | Yellow 85% · Black 15%               | 0.0224 0.0390 0.0260    | 0.0052 0.0052 0.0058 |
| A    | cell11 | Cyan 25% · Magenta 20% · Yellow 55%  | 0.2307 0.1902 0.0450    | 0.0038 0.0040 0.0049 |
| A    | cell12 | Magenta 40% · Yellow 35% · White 25% | 0.6694 0.2108 0.1204    | 0.0034 0.0030 0.0035 |
| A    | cell13 | Cyan 30% · Yellow 50% · Black 20%    | 0.0102 0.0203 0.0186    | 0.0028 0.0029 0.0034 |
| A    | cell14 | Cyan 25% · Magenta 50% · Yellow 25%  | 0.2163 0.1132 0.0867    | 0.0028 0.0029 0.0033 |
| A    | cell15 | Cyan 35% · Yellow 65%                | 0.1825 0.3612 0.0214    | 0.0029 0.0035 0.0034 |
| A    | cell16 | Cyan 25% · Magenta 30% · Yellow 45%  | 0.2149 0.1422 0.0546    | 0.0031 0.0029 0.0031 |
| B    | cell1  | Cyan 40% · Magenta 60%               | 0.1531 0.0844 0.2967    | 0.0060 0.0057 0.0071 |
| B    | cell2  | Cyan 25% · Magenta 35% · White 40%   | 0.3124 0.2456 0.5307    | 0.0066 0.0058 0.0072 |
| B    | cell3  | Cyan 25% · Magenta 25% · White 50%   | 0.3401 0.3176 0.6082    | 0.0063 0.0057 0.0068 |
| B    | cell4  | Cyan 30% · Yellow 15% · White 55%    | 0.3326 0.6031 0.2954    | 0.0060 0.0059 0.0063 |
| B    | cell5  | Cyan 40% · Magenta 30% · White 30%   | 0.1986 0.2263 0.5101    | 0.0062 0.0060 0.0066 |
| B    | cell6  | Cyan 15% · Magenta 20% · White 65%   | 0.4826 0.4220 0.6957    | 0.0083 0.0070 0.0081 |
| B    | cell7  | Magenta 15% · Black 40% · White 45%  | 0.0506 0.0629 0.0899    | 0.0090 0.0088 0.0097 |
| B    | cell8  | Cyan 55% · Yellow 15% · Black 30%    | -0.0010 0.0111 0.0242   | 0.0080 0.0076 0.0080 |
| B    | cell9  | Yellow 45% · White 55%               | 0.9241 0.7655 0.1288    | 0.0164 0.0110 0.0063 |
| B    | cell10 | Cyan 35% · Yellow 30% · Black 35%    | -0.0013 0.0034 0.0076   | 0.0064 0.0064 0.0069 |
| B    | cell11 | Cyan 35% · Magenta 35% · Yellow 30%  | 0.1651 0.1272 0.0677    | 0.0060 0.0059 0.0068 |
| B    | cell12 | Magenta 25% · Yellow 75%             | 0.5880 0.1811 0.0236    | 0.0070 0.0056 0.0068 |
| B    | cell13 | Cyan 25% · Magenta 40% · Yellow 35%  | 0.2080 0.1212 0.0563    | 0.0061 0.0060 0.0069 |
| B    | cell14 | Cyan 30% · Magenta 45% · Yellow 25%  | 0.1731 0.1048 0.0719    | 0.0073 0.0075 0.0086 |
| B    | cell15 | Cyan 25% · Yellow 45% · White 30%    | 0.2877 0.4859 0.0888    | 0.0080 0.0078 0.0090 |
| B    | cell16 | Magenta 15% · Yellow 15% · White 70% | 0.8723 0.5192 0.3748    | 0.0159 0.0097 0.0096 |

## Grey card and 3A calibration card, five phone JPEGs (taken Dec 30 2026 and received Jan 1 2027). Measured 2027-01-01

DEVELOPMENT data, phone JPEG: never part of a score. Results: [`project/research/grey-card-2027-01-01.md`](../../project/research/grey-card-2027-01-01.md). Script: `scripts/greycard_jpeg.py`.

- Photos (private, not in the repository): `IMG_2935`, `IMG_2936` (grey card flat, calibration card standing, no cloth, Display P3); `16`, `17`, `18` (calibration card with dark cloth, no grey card, sRGB, no time in the file). About 2000 px wide.
- Grey card: Datacolor SCK3-GC1. Published Lab of patches 1E to 6E and of the 50 % field (4D). The maker names no light; for these greys the choice between D50 and D65 changes the reflectance by about 1 % or less.
- Normalisation, grey card and strips: none; encoded medians (0 to 255) in the file's own colour space.
- Normalisation, cells: encoded medians, and `rel` = plain sRGB decoding, linear sRGB, 0 = black strips (interpolated in the logarithm between the neighbours), 1 = white strips (straight line between the neighbours, times 1.01). No reflection or edge guards were applied.
- Outlines placed by hand, then the card's corners fitted to the cell edges; windows checked on an overlay (not stored, it shows the photo).
- 272 rows in `measurements.json` with the role "development, phone JPEG": 102 for the grey card (6 patches and 45 points of the 50 % field per photo), 90 strip windows, 80 cells.
- The RAW readings they are compared with (`APC_0106` to `0114`, `0121` to `0125`) come from the warm-light study. The ledger has the same photos as read by the app's card reader after the 3A.3 reader changes (section "3A calibration card, development DNG photos" below).

## 3A calibration card, development DNG photos, app card reader. Measured 2027-01-01

DEVELOPMENT data: never part of a score. Script: `app/sims/s3a_dev_readings.sim.ts`.

- Photos (private, not in the repository): `APC_0106` to `0109` (Dec 30, no cloth), `0110` to `0114` (Dec 31, back face, mirrored), `0121` to `0125` (received Jan 1, warm LED lamp).
- Reader: the app's card reader with the own-black-strip rule, after the 3A.3 reader changes (local white, every black strip in the error). Per cell `rel` (0 = black strips, 1 = white strips), `relSe` and the card outline used.
- Card found by the app's finder, else by a hand outline (`0110`, `0112`, `0114`, `0121`, `0124`, `0125`); with a hand outline the guards pass few cells. Cells the reader left unread have no row.
