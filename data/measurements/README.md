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
- Sources: `/mnt/project-files/full-spectrum/P3C model test print - legend.md`; `/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/samples.json`; `/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/samples2.json`; `/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/photofit.py (norm, items)`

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
- Sources: `/mnt/project-files/full-spectrum/P3C low-dose test - legend.md`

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
- Sources: `/mnt/project-files/full-spectrum/P3C quick low-dose test - legend.md`; `/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/lamp/fitd2.py (script, output not stored)`; `notes: /tmp/claude/memory/team/silo/full-spectrum-project.md`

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
- Sources: `/mnt/project-files/full-spectrum/P3C quick slot-order test - legend.md`; `notes: /tmp/claude/memory/team/silo/full-spectrum-project.md`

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
- Sources: `/mnt/project-files/full-spectrum/P3C calibration check - legend.md (predictions, results section)`; `/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/val/results.json (measured Lab, dE arrays)`; `/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/val/measure.py (normalization, prev predictions)`; `/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/val_cone.json, /tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/val_single.json (copies of face and alt predictions)`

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
- Sources: `/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/joint/engine.py (BLK_LAB)`; `/mnt/project-files/full-spectrum/P3C quick black with C and M - legend.md`; `notes: /tmp/claude/memory/team/silo/calibration-photo-protocol.md`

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
- Sources: `/mnt/project-files/full-spectrum/P3C quick interior test - legend.md`; `notes: full-spectrum-project.md`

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

- Files: `P3C translucent black test.3mf`; `/mnt/project-files/full-spectrum/calibration/P3C translucent black test - legend.md`
- Photos: none recorded
- Normalization: n/a
- Sources: `/mnt/project-files/full-spectrum/calibration/P3C translucent black test - legend.md`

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

- Files: `/mnt/project-files/full-spectrum/calibration/P3C sublayer thickness test.3mf`; `/mnt/project-files/full-spectrum/calibration/P3C sublayer thickness test.md`
- Photos: IMG_2784 (per notes)
- Normalization: n/a
- Sources: `/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/sublayer/layout.json (nub names and positions)`; `/mnt/project-files/full-spectrum/calibration/P3C sublayer thickness test.md`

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

- Files: `/mnt/project-files/full-spectrum/calibration/P3C top-down translucency wedge.3mf`; `/mnt/project-files/full-spectrum/calibration/P3C top-down translucency wedge.md`
- Photos: 3 top-down photos: p1, p2, p3 in /tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/wedgephoto/ (presumed IMG_2785, IMG_2786, IMG_2787 in that order; notes list IMG_2785-2787, no mapping recorded)
- Normalization: linear RGB per half, median of 10th-50th luminance percentile pixels in each box (p30). No paper normalization. Quad run (median) is in p1-p3_res.json.
- Sources: `/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/joint/wedge_lin.json`; `/mnt/project-files/full-spectrum/calibration/wedge-results/res2_p30.json`; `/mnt/project-files/full-spectrum/calibration/wedge-results/p*_res.json, summary.json`; `/mnt/project-files/full-spectrum/calibration/wedge-results/README.md`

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

## Gaps

- Model test print: no stored model prediction per swatch. The per-row photos (IMG_2748/2744/2749) are the only second photo set and are not named in the notes; they are taken to be of this print from the scratchpad sample2.py.
- Low-dose full (default and lowretract), 39 nubs each: no stored or noted per-swatch numbers.
- Quick low-dose lamp values (IMG_2752/2753): the per-swatch L* was printed by /tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/lamp/fitd2.py and never saved. Only the notes ranges exist. The upload IDs c37f041d and ee7cc039 are presumed to be these photos.
- Slot-order (swapped and control, IMG_2759-2763): no per-swatch numbers stored or noted beyond "dE 3-10". The control strip has no separate numbers.
- Quick interior test: by eye only. No numbers.
- Quick black with C and M: 5% predictions were not recorded. The first filtered pass values are only in the notes (superseded).
- Calibration check: the stored per-nub Lab (val/results.json) uses W-nub normalization, and its medians (11.0 and 5.7 for W+K) do not match the paper-normalized figures in the legend (3.3 and 3.6). The per-nub paper-normalized values behind those figures are not saved. The upload IDs are not mapped to IMG names. K and W reference nubs are not stored.
- Sub-layer thickness: per-band numbers are not stored or in the notes. Only the summary (no fading; 0.08 band ~3-4 dE; K+W striping from 0.20 mm) is recorded. IMG_2784 is named only in the notes.
- Translucent black test: no photo result recorded (predictions only).
- Banded calibration plate (/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/calprint, /mnt/project-files/full-spectrum/calibration/P3C calibration plate (banded).3mf, Dec 3): designed, not yet printed or measured (site-roadmap notes say on hold).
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
