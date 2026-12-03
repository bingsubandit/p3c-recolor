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

The per-row photo reads 0,0,0 for the K nub (row 1 #4), so that value is clipped and unusable. No predictions are stored per swatch for this print. Fit residuals in /tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/models/res2/*.json (train field) are in-sample refits and are not copied. Notes: model test 2, CV median dE on mixes sim per-channel 6.5; Y+K 2/5/10% L* 34/36/31 (notes).

| # | Row | Recipe | IMG_2751 sRGB | IMG_2751 Lab (derived) | Per-row photo sRGB (IMG_2748/2744/2749) | Predicted | ΔE |
|---|---|---|---|---|---|---|---|
| 1 | Row 1 (back) | C | 43,102,142 | 60.2 -1.1 -45.6 | 29,118,183 |  |  |
| 2 | Row 1 (back) | M | 142,47,79 | 50.2 55.9 -4.4 | 117,34,96 |  |  |
| 3 | Row 1 (back) | Y | 170,143,42 | 83.8 -3.4 68.2 | 163,144,4 |  |  |
| 4 | Row 1 (back) | K | 26,25,24 | 16.7 0.7 -2.1 | 0,0,0 |  |  |
| 5 | Row 1 (back) | W | 169,164,150 | 93.9 0.0 -0.0 | 144,157,171 |  |  |
| 6 | Row 1 (back) | C wall over white core | 70,132,154 | 74.2 -12.5 -33.6 | 35,107,145 |  |  |
| 7 | Row 1 (back) | C wall over black core | 46,68,81 | 41.8 -3.3 -20.3 | 7,39,62 |  |  |
| 8 | Row 1 (back) | M wall over white core | 155,62,103 | 57.6 56.6 -14.6 | 99,28,79 |  |  |
| 9 | Row 1 (back) | M wall over black core | 80,48,69 | 37.3 24.6 -15.6 | 38,17,48 |  |  |
| 10 | Row 1 (back) | Y wall over white core | 173,158,46 | 89.7 -12.0 71.8 | 123,122,16 |  |  |
| 11 | Row 1 (back) | Y wall over black core | 83.5,87,36 | 51.8 -13.6 34.4 | 90,101,96.5 |  |  |
| 12 | Row 1 (back) | W wall over black core | 132,135,135 | 79.1 0.2 -10.1 | 110,129.5,152 |  |  |
| 13 | Row 1 (back) | Y 2 walls over black core | 131,128,35 | 73.6 -15.9 60.5 | 127,146,167 |  |  |
| 14 | Row 2 (middle) | Y+K 2%K | 60,59,30 | 33.8 -5.4 18.6 | 162,178,190.5 |  |  |
| 15 | Row 2 (middle) | Y+K 5%K | 67,63,31 | 36.2 -4.2 21.1 | 137,148,149 |  |  |
| 16 | Row 2 (middle) | Y+K 10%K | 56,54,30 | 31.2 -3.9 15.2 | 116,126,100 |  |  |
| 17 | Row 2 (middle) | Y+K 20%K | 36,37,26 | 21.5 -2.8 5.2 | 52.5,62,57 |  |  |
| 18 | Row 2 (middle) | Y+K 33%K | 28,30,27 | 17.4 -0.9 -1.7 | 40,49,50 |  |  |
| 19 | Row 2 (middle) | Y+K 50%K | 27.5,27.5,27 | 16.3 1.1 -3.5 | 27,35,41 |  |  |
| 20 | Row 2 (middle) | K+W 5%K | 108,111,116 | 62.0 3.3 -13.7 | 141,163,194 |  |  |
| 21 | Row 2 (middle) | K+W 10%K | 102,106,109 | 59.3 2.2 -12.1 | 133,155,188 |  |  |
| 22 | Row 2 (middle) | K+W 20%K | 75,77,81 | 44.5 2.8 -10.9 | 92,111,141 |  |  |
| 23 | Row 2 (middle) | K+W 33%K | 62,65,68 | 37.9 1.7 -9.6 | 62,79,105 |  |  |
| 24 | Row 2 (middle) | K+W 50%K | 50,51,55 | 30.3 2.8 -9.2 | 33,47,70 |  |  |
| 25 | Row 2 (middle) | C+M+Y equal | 86,76,49 | 44.1 0.3 16.5 | 56.5,57,35 |  |  |
| 26 | Row 2 (middle) | W reference | 181,179,160 | 93.9 0.0 -0.0 | 183,198,213 |  |  |
| 27 | Row 3 (front) | C+Y 25/75 | 98,131,35 | 69.0 -34.9 54.2 | 83,124,8 |  |  |
| 28 | Row 3 (front) | C+Y 50/50 | 80,126,39 | 65.7 -40.0 47.6 | 57,113,22 |  |  |
| 29 | Row 3 (front) | C+Y 75/25 | 64,119,52 | 62.0 -40.3 33.1 | 28,97,35 |  |  |
| 30 | Row 3 (front) | C+M 25/75 | 86,53,90 | 40.1 31.2 -32.2 | 43,23,80 |  |  |
| 31 | Row 3 (front) | C+M 50/50 | 69,59,102 | 40.8 25.0 -42.3 | 23,28,82 |  |  |
| 32 | Row 3 (front) | C+M 75/25 | 54,66,113 | 42.9 19.9 -49.1 | 2,32.5,87 |  |  |
| 33 | Row 3 (front) | M+Y 25/75 | 161.5,86,37 | 61.0 32.9 46.5 | 106,43,1 |  |  |
| 34 | Row 3 (front) | M+Y 50/50 | 153,65,37 | 53.5 43.1 37.7 | 98,23,2 |  |  |
| 35 | Row 3 (front) | M+Y 75/25 | 146,56,45 | 50.0 46.3 25.9 | 87,13,7 |  |  |
| 36 | Row 3 (front) | C+W 50/50 | 87,130,149 | 71.9 -4.4 -34.7 | 29,92,124 |  |  |
| 37 | Row 3 (front) | M+W 50/50 | 150,82,111.5 | 60.4 42.8 -19.4 | 93,48,87 |  |  |
| 38 | Row 3 (front) | Y+W 50/50 | 174,153,53 | 84.9 -6.7 61.8 | 121,123,69 |  |  |
| 39 | Row 3 (front) | W reference | 176,171,148 | 93.9 0.0 -0.0 | 132,149,160 |  |  |

Row numbers follow the legend (nub order left to right). Row 1 is the back, row 3 the front. Predictions and ΔE are not stored for this print.

## 2. P3C low-dose test (full, default and lowretract). Date: 2026-12-01 (file 21:00)

- Files: `P3C low-dose test - default.3mf`; `P3C low-dose test - lowretract.3mf`; `P3C low-dose test - legend.md`
- Photos: none recorded in stored data or notes
- Normalization: n/a
- Sources: `/mnt/project-files/full-spectrum/P3C low-dose test - legend.md`

Both files: 39 nubs (3 rows x 13). Nothing stored per swatch, and the notes do not record a photo result for these full files.

| # | Row | Recipe | Measured (default) | Measured (lowretract) | Notes |
|---|---|---|---|---|---|
| 1 | Row 1 (back) | Y+K 2%K | not stored | not stored | none |
| 2 | Row 1 (back) | Y+K 5%K | not stored | not stored | none |
| 3 | Row 1 (back) | Y+K 10%K | not stored | not stored | none |
| 4 | Row 1 (back) | Y+K 20%K | not stored | not stored | none |
| 5 | Row 1 (back) | W+K 2%K | not stored | not stored | none |
| 6 | Row 1 (back) | W+K 5%K | not stored | not stored | none |
| 7 | Row 1 (back) | W+K 10%K | not stored | not stored | none |
| 8 | Row 1 (back) | W+K 20%K | not stored | not stored | none |
| 9 | Row 1 (back) | C | not stored | not stored | none |
| 10 | Row 1 (back) | M | not stored | not stored | none |
| 11 | Row 1 (back) | Y | not stored | not stored | none |
| 12 | Row 1 (back) | K | not stored | not stored | none |
| 13 | Row 1 (back) | W | not stored | not stored | none |
| 14 | Row 2 (middle) | W+M 2%M | not stored | not stored | none |
| 15 | Row 2 (middle) | W+M 5%M | not stored | not stored | none |
| 16 | Row 2 (middle) | W+M 10%M | not stored | not stored | none |
| 17 | Row 2 (middle) | W+M 20%M | not stored | not stored | none |
| 18 | Row 2 (middle) | W+C 2%C | not stored | not stored | none |
| 19 | Row 2 (middle) | W+C 5%C | not stored | not stored | none |
| 20 | Row 2 (middle) | W+C 10%C | not stored | not stored | none |
| 21 | Row 2 (middle) | W+C 20%C | not stored | not stored | none |
| 22 | Row 2 (middle) | Y+C 2%C | not stored | not stored | none |
| 23 | Row 2 (middle) | Y+C 5%C | not stored | not stored | none |
| 24 | Row 2 (middle) | Y+C 10%C | not stored | not stored | none |
| 25 | Row 2 (middle) | Y+C 20%C | not stored | not stored | none |
| 26 | Row 2 (middle) | W reference | not stored | not stored | none |
| 27 | Row 3 (front) | C+M 2%M | not stored | not stored | none |
| 28 | Row 3 (front) | C+M 5%M | not stored | not stored | none |
| 29 | Row 3 (front) | C+M 10%M | not stored | not stored | none |
| 30 | Row 3 (front) | C+M 20%M | not stored | not stored | none |
| 31 | Row 3 (front) | C | not stored | not stored | none |
| 32 | Row 3 (front) | M | not stored | not stored | none |
| 33 | Row 3 (front) | Y | not stored | not stored | none |
| 34 | Row 3 (front) | K | not stored | not stored | none |
| 35 | Row 3 (front) | W | not stored | not stored | none |
| 36 | Row 3 (front) | W | not stored | not stored | none |
| 37 | Row 3 (front) | Y | not stored | not stored | none |
| 38 | Row 3 (front) | W | not stored | not stored | none |
| 39 | Row 3 (front) | Y | not stored | not stored | none |

## 3. P3C quick low-dose test (default and lowretract). Date: 2026-12-01 (files 21:04 / 21:07)

- Files: `P3C quick low-dose test - default.3mf`; `P3C quick low-dose test - lowretract.3mf`; `P3C quick low-dose test - legend.md`
- Photos: default: IMG_2752/IMG_2753 lamp photos (per notes). lowretract: IMG_2758 top-down (per notes)
- Normalization: lamp: normalized to the baseplate per nub (/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/lamp/fitd2.py). Printed values were not saved to a file.
- Sources: `/mnt/project-files/full-spectrum/P3C quick low-dose test - legend.md`; `/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/lamp/fitd2.py (script, output not stored)`; `notes: /tmp/claude/memory/team/silo/full-spectrum-project.md`

Per-swatch L* values exist only as stdout of lamp/fitd2.py (not saved) and as ranges in the notes.

| # | Recipe | Measured | lowretract note | default note |
|---|---|---|---|---|
| 1 | Y+K 2%K | stored: no; notes | top-down IMG_2758 (notes): Y+K 2%/5% dE 10/6.5 vs default, 10/20% little change | lamp photo IMG_2752 (presumed c37f041d upload): L* about 9-14 across Y+K 2/5/10%, 2% slightly darker than 5% (notes) |
| 2 | Y+K 5%K | stored: no; notes | top-down IMG_2758 (notes): Y+K 2%/5% dE 10/6.5 vs default, 10/20% little change | lamp photo: 5 vs 10% dE 1.5-2.5 (notes) |
| 3 | Y+K 10%K | stored: no; notes | top-down IMG_2758 (notes): Y+K 2%/5% dE 10/6.5 vs default, 10/20% little change | lamp photo: 5 vs 10% dE 1.5-2.5 (notes) |
| 4 | Y+K 20%K | stored: no; notes | top-down IMG_2758 (notes): Y+K 2%/5% dE 10/6.5 vs default, 10/20% little change | no per-swatch note |
| 5 | W+M 2%M | stored: no; notes | top-down IMG_2758 (notes): W+M control dE<=3 | lamp photo: 2 vs 5% dE 1-2, looked identical by eye (notes) |
| 6 | W+M 5%M | stored: no; notes | top-down IMG_2758 (notes): W+M control dE<=3 | lamp photo: 5/10/20% clearly distinct, dE 6-8.5 (notes) |
| 7 | W+M 10%M | stored: no; notes | top-down IMG_2758 (notes): W+M control dE<=3 | lamp photo: 5/10/20% clearly distinct, dE 6-8.5 (notes) |
| 8 | W+M 20%M | stored: no; notes | top-down IMG_2758 (notes): W+M control dE<=3 | lamp photo: 5/10/20% clearly distinct, dE 6-8.5 (notes) |
| 9 | Y | stored: no; notes | no per-swatch note | no per-swatch note |
| 10 | K | stored: no; notes | no per-swatch note | no per-swatch note |
| 11 | W | stored: no; notes | no per-swatch note | no per-swatch note |
| 12 | M | stored: no; notes | no per-swatch note | no per-swatch note |
| 13 | W | stored: no; notes | no per-swatch note | no per-swatch note |

## 4. P3C quick slot-order tests (swapped and normal-order control). Date: 2026-12-01 (files 22:45)

- Files: `P3C quick slot-order test.3mf (slots K,Y,M,C,W)`; `P3C quick slot-order control (normal order).3mf`; `P3C quick slot-order test - legend.md`
- Photos: IMG_2759-IMG_2763 (per notes; no photo IDs in the upload manifest)
- Normalization: n/a
- Sources: `/mnt/project-files/full-spectrum/P3C quick slot-order test - legend.md`; `notes: /tmp/claude/memory/team/silo/full-spectrum-project.md`

The control file is presumed to have the same nub list as the swapped file (the legend describes the swapped file; the interior legend uses the control strip as its hollow references). No per-swatch numbers are stored. The notes give only the dE 3-10 range.

| # | Recipe | Measured | Swapped (note) | Control (note) |
|---|---|---|---|---|
| 1 | Y+K 2%K | not stored | swapped vs control (notes): Y+K slightly lighter and yellower, dE 3-10, mostly on roofs and top-down; ~none on vertical faces | control strip: the hollow reference for interior test (notes) |
| 2 | Y+K 5%K | not stored | swapped vs control (notes): Y+K slightly lighter and yellower, dE 3-10, mostly on roofs and top-down; ~none on vertical faces | control strip: the hollow reference for interior test (notes) |
| 3 | Y+K 10%K | not stored | swapped vs control (notes): Y+K slightly lighter and yellower, dE 3-10, mostly on roofs and top-down; ~none on vertical faces | control strip: the hollow reference for interior test (notes) |
| 4 | Y+K 20%K | not stored | swapped vs control (notes): Y+K slightly lighter and yellower, dE 3-10, mostly on roofs and top-down; ~none on vertical faces | control strip: the hollow reference for interior test (notes) |
| 5 | Y | not stored | no per-swatch numbers | control strip: the hollow reference for interior test (notes) |
| 6 | K | not stored | no per-swatch numbers | control strip: the hollow reference for interior test (notes) |
| 7 | W | not stored | no per-swatch numbers | control strip: the hollow reference for interior test (notes) |

## 5. P3C calibration check (11 unseen mixes plus K and W references). Date: 2026-12-02 (file 05:49; legend 17:55)

- Files: `P3C calibration check.3mf`; `P3C calibration check - legend.md`
- Photos: two uploads, hash IDs 36f2a2e2 and 72ee7a28; the legend results cite IMG_2774 (whole strip, side photo) and IMG_2775 (close-up). The upload manifest does not give the mapping.
- Normalization: val/measure.py, linear RGB: W only = divide by the W nub x0.9; W+K = linear map that sends the K nub to the K base and the W nub to the W base. Paper-normalized medians behind the legend pass figures (paper only 3.6, paper+K 3.3) are not stored per nub.
- Sources: `/mnt/project-files/full-spectrum/P3C calibration check - legend.md (predictions, results section)`; `/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/val/results.json (measured Lab, dE arrays)`; `/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/val/measure.py (normalization, prev predictions)`; `/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/val_cone.json, /tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/val_single.json (copies of face and alt predictions)`

Stored dE medians (vs legend face prediction): 36f2a2e2|W only 11.38, 36f2a2e2|W+K 11.01, 72ee7a28|W only 6.24, 72ee7a28|W+K 5.71. These do not match the legend pass figures (3.3 to 3.6). The per-nub values in val/results.json use the W-nub normalization, which is a different method from the paper normalization in the legend. The per-nub paper-normalized values (neutralK.py) are not saved. K reference L 17.6 vs 16.7 (legend). W nub unusable (cut off at frame edge, legend).

| # | Mix | Pred face L a b | Pred roof | Pred alt face | Meas Lab, upload 36f2a2e2 (W+K) | ΔE face | Meas Lab, upload 72ee7a28 (W+K) | ΔE face |
|---|---|---|---|---|---|---|---|---|
| 1 | Sky C25 W75 | 80, -15, -16 | 81, -13, -15 | 82, -5, -17 | 98.2 -9.1 -29.3 | 14.15 | 74.1 -9.2 -16.5 | 6.19 |
| 2 | Pink M20 W80 | 69, 38, -18 | 71, 30, -17 | 78, 23, -7 | 90.2 35.6 -20.6 | 14.84 | 65.1 32.8 -8.8 | 5.71 |
| 3 | Orange M30 Y70 | 59, 33, 40 | 61, 27, 44 | 63, 32, 42 | 71.4 42.5 61.0 | 12.12 | 59.0 46.4 48.4 | 4.97 |
| 4 | Leaf C35 Y65 | 68, -37, 48 | 71, -38, 54 | 68, -32, 43 | 81.4 -44.1 66.1 | 11.01 | 63.8 -36.0 52.6 | 3.92 |
| 5 | Purple C40 M60 | 39, 25, -37 | 38, 28, -40 | 42, 23, -28 | 48.9 35.0 -47.9 | 10.13 | 34.6 21.9 -27.9 | 5.61 |
| 6 | Brown C15 M35 Y50 | 50, 10, 27 | 52, 10, 32 | 54, 11, 23 | 61.1 14.1 30.7 | 10.84 | 42.2 15.9 24.5 | 9.23 |
| 7 | Olive C20 M10 Y70 | 58, -10, 36 | 62, -12, 43 | 62, -13, 39 | 72.9 -9.1 47.9 | 13.02 | 52.4 -5.4 40.2 | 6.56 |
| 8 | Navy C85 M10 K5 | 27, 3, -22 | 22, 6, -21 | 19, -6, -4 | 31.2 0.3 -13.2 | 5.92 | 22.9 0.0 -7.0 | 9.72 |
| 9 | Forest C55 Y40 K5 | 30, -3, -2 | 23, -2, -3 | 23, -7, 3 | 35.9 -9.1 3.8 | 9.42 | 25.6 -5.1 3.7 | 6.58 |
| 10 | Peach M10 Y30 W60 | 70, 20, 43 | 73, 12, 32 | 79, 11, 26 | 89.8 14.1 45.2 | 14.42 | 72.4 19.9 38.9 | 2.5 |
| 11 | Teal C80 Y20 | 60, -41, 30 | 60, -41, 38 | 57, -29, 6 | 69.2 -46.8 34.2 | 7.89 | 61.4 -42.4 33.3 | 1.73 |
| 12 | K reference K100 | - | - | - | not stored (K ref L 17.6 in notes) |  |  |  |
| 13 | W reference W100 | - | - | - | not usable (W cut off) |  |  |  |

Stored ΔE00 vs the alt-model and previous-model predictions, and the W-only normalization, are in `measurements.json`.

## 6. P3C quick black with C and M. Date: 2026-12-02 (file 01:23)

- Files: `P3C quick black with C and M.3mf`; `P3C quick black with C and M - legend.md`
- Photos: IMG_2768 front view (corrected unfiltered re-export); the first filtered export is superseded
- Normalization: paper-normalized Lab (per joint/engine.py comment)
- Sources: `/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/joint/engine.py (BLK_LAB)`; `/mnt/project-files/full-spectrum/P3C quick black with C and M - legend.md`; `notes: /tmp/claude/memory/team/silo/calibration-photo-protocol.md`

Predictions exist only for 20% and 50% (L* only). Notes: Y+K 20/50% predicted 36/28, measured about 21/16 (print-1 Y+K, not in this print).

| # | Recipe | Measured Lab (corrected re-export) | Predicted L* (legend) | Notes |
|---|---|---|---|---|
| 1 | C+K 5%K | 19.0 -3.0 -5.2 | none recorded | first filtered pass L* 8.9 (notes, superseded) |
| 2 | C+K 20%K | 18.6 -1.3 -2.7 | 26 | first filtered pass L* 7.4 (notes, superseded) |
| 3 | C+K 50%K | 13.3 -1.0 -0.5 | 19 | first filtered pass L* 3.3 (notes, superseded) |
| 4 | M+K 5%K | 23.5 7.3 -4.1 | none recorded | first filtered pass L* 12.5 (notes, superseded) |
| 5 | M+K 20%K | 19.6 3.1 -1.1 | 25 | first filtered pass L* 7.8 (notes, superseded) |
| 6 | M+K 50%K | 8.8 -0.3 1.1 | 21 | first filtered pass L* 0.6 (notes, superseded) |

## 7. P3C quick interior test. Date: 2026-12-02 (file 00:37)

- Files: `P3C quick interior test.3mf`; `P3C quick interior test - legend.md`
- Photos: visual assessment only (Maia, notes)
- Normalization: n/a
- Sources: `/mnt/project-files/full-spectrum/P3C quick interior test - legend.md`; `notes: full-spectrum-project.md`

Result by eye: the interior prediction failed. No numbers are stored for this print.

| # | Recipe | Measured | Outcome (notes) |
|---|---|---|---|
| 1 | Y+K 5%K, solid (100% infill in same mix) | by eye only | looks the same as white interior and fin front-lit (Maia, by eye); pred: nub 1 same or slightly darker than Y+K 5% hollow (control strip) |
| 2 | Y+K 5%K, white interior (3 walls, 100% white infill) | by eye only | same as solid front-lit (by eye); differs only when backlit; pred: nub 2 clearly lighter and yellower than Y+K 5% hollow (failed) |
| 3 | Y+K 5%K, thin fin 1.2 mm solid mix | by eye only | same as solid front-lit (by eye); no prediction recorded for nub 3 |
| 4 | W+K 10%K, hollow | by eye only | same as fin (by eye); pred: nubs 4 and 5 look almost the same |
| 5 | W+K 10%K, thin fin | by eye only | same as hollow (by eye); pred: nubs 4 and 5 look almost the same |
| 6 | Y, white interior | by eye only | same as plain Y hollow (by eye, notes); pred: nub 6 brighter yellow than Y hollow (failed) |

## 8. P3C translucent black test. Date: 2026-12-02 (file 23:05)

- Files: `P3C translucent black test.3mf`; `/mnt/project-files/full-spectrum/calibration/P3C translucent black test - legend.md`
- Photos: none recorded
- Normalization: n/a
- Sources: `/mnt/project-files/full-spectrum/calibration/P3C translucent black test - legend.md`

No photo result is recorded for this print. The "predicted hex" column is the prediction for OPAQUE black, per the legend.

| # | Row, col | Recipe | Filament slot | Predicted hex (opaque black) | Measured |
|---|---|---|---|---|---|
| 1 | Row 1 col 1 | K 100% | 4 | #252B30 | not recorded |
| 2 | Row 1 col 2 | K 5% · W 95% | 6 (mix K+W) | #7777A3 | not recorded |
| 3 | Row 1 col 3 | K 10% · W 90% | 7 (mix K+W) | #64728B | not recorded |
| 4 | Row 1 col 4 | K 20% · W 80% | 8 (mix K+W) | #586378 | not recorded |
| 5 | Row 1 col 5 | K 35% · W 65% | 9 (mix K+W) | #4C5E65 | not recorded |
| 6 | Row 1 col 6 | K 50% · W 50% | 10 (mix K+W) | #3C4558 | not recorded |
| 7 | Row 1 col 7 | C 85% · M 10% · K 5% | 11 (mix C+M+K) | #2E4163 | not recorded |
| 8 | Row 1 col 8 | C 55% · Y 40% · K 5% | 12 (mix C+Y+K) | #41494B | not recorded |
| 9 | Row 1 col 9 | C 100% | 1 | #3E92DF | not recorded |
| 10 | Row 1 col 10 | M 100% | 2 | #B64B86 | not recorded |
| 11 | Row 1 col 11 | Y 100% | 3 | #E8D14C | not recorded |
| 12 | Row 1 col 12 | C 95% · K 5% | 13 (mix C+K) | #2D4769 | not recorded |
| 13 | Row 1 col 13 | W 100% | 5 | #ECE8ED | not recorded |
| 14 | Row 2 col 1 | C 90% · K 10% | 14 (mix C+K) | #2D3C59 | not recorded |
| 15 | Row 2 col 2 | C 80% · K 20% | 15 (mix C+K) | #26353C | not recorded |
| 16 | Row 2 col 3 | C 65% · K 35% | 16 (mix C+K) | #252B30 | not recorded |
| 17 | Row 2 col 4 | M 95% · K 5% | 17 (mix M+K) | #3D4052 | not recorded |
| 18 | Row 2 col 5 | M 90% · K 10% | 18 (mix M+K) | #343C46 | not recorded |
| 19 | Row 2 col 6 | M 80% · K 20% | 19 (mix M+K) | #2A313A | not recorded |
| 20 | Row 2 col 7 | M 65% · K 35% | 20 (mix M+K) | #252B30 | not recorded |
| 21 | Row 2 col 8 | Y 95% · K 5% | 21 (mix Y+K) | #565A49 | not recorded |
| 22 | Row 2 col 9 | Y 90% · K 10% | 22 (mix Y+K) | #444944 | not recorded |
| 23 | Row 2 col 10 | Y 80% · K 20% | 23 (mix Y+K) | #3A3C3E | not recorded |
| 24 | Row 2 col 11 | Y 65% · K 35% | 24 (mix Y+K) | #252B30 | not recorded |
| 25 | Row 2 col 12 | W 100% | 5 | #ECE8ED | not recorded |

## 9. P3C sub-layer thickness test. Date: 2026-12-02 (file 23:58)

- Files: `/mnt/project-files/full-spectrum/calibration/P3C sublayer thickness test.3mf`; `/mnt/project-files/full-spectrum/calibration/P3C sublayer thickness test.md`
- Photos: IMG_2784 (per notes)
- Normalization: n/a
- Sources: `/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/sublayer/layout.json (nub names and positions)`; `/mnt/project-files/full-spectrum/calibration/P3C sublayer thickness test.md`

Per-band numbers are not stored. The memory notes give only the summary: no fading to 0.008 mm, 0.08 band ~3-4 dE more saturated than 0.20, K+W striping from 0.20 mm up.

| # | Recipe | Slot | Measured | Notes |
|---|---|---|---|---|
| 1 | Solo Cyan 0.20 | slot 1 | not stored | reference |
| 2 | C10+W90 0.08 | slot 6 | not stored | 0.08 band ~3-4 dE more saturated than 0.20 (notes); no fading down to 0.008 mm sub-layers (notes) |
| 3 | C10+W90 0.12 | slot 6 | not stored | no fading (notes) |
| 4 | C10+W90 0.16 | slot 6 | not stored | no fading (notes) |
| 5 | C10+W90 0.20 | slot 6 | not stored | no fading (notes) |
| 6 | C10+W90 0.24 | slot 6 | not stored | no fading (notes) |
| 7 | C10+W90 0.28 | slot 6 | not stored | no fading (notes) |
| 8 | Solo White 0.20 | slot 5 | not stored | reference |
| 9 | Solo Black 0.20 | slot 4 | not stored | reference |
| 10 | K10+W90 0.08 | slot 7 | not stored | smooth at 0.08-0.16 mm, horizontal striping at 0.20 mm and up (notes) |
| 11 | K10+W90 0.12 | slot 7 | not stored | smooth at 0.08-0.16 mm, horizontal striping at 0.20 mm and up (notes) |
| 12 | K10+W90 0.16 | slot 7 | not stored | smooth at 0.08-0.16 mm, horizontal striping at 0.20 mm and up (notes) |
| 13 | K10+W90 0.20 | slot 7 | not stored | smooth at 0.08-0.16 mm, horizontal striping at 0.20 mm and up (notes) |
| 14 | K10+W90 0.24 | slot 7 | not stored | smooth at 0.08-0.16 mm, horizontal striping at 0.20 mm and up (notes) |
| 15 | K10+W90 0.28 | slot 7 | not stored | smooth at 0.08-0.16 mm, horizontal striping at 0.20 mm and up (notes) |
| 16 | Solo White 0.20 | slot 5 | not stored | reference |

## 10. P3C top-down translucency wedge. Date: 2026-12-03 (file 01:00)

- Files: `/mnt/project-files/full-spectrum/calibration/P3C top-down translucency wedge.3mf`; `/mnt/project-files/full-spectrum/calibration/P3C top-down translucency wedge.md`
- Photos: 3 top-down photos: p1, p2, p3 in /tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/wedgephoto/ (presumed IMG_2785, IMG_2786, IMG_2787 in that order; notes list IMG_2785-2787, no mapping recorded)
- Normalization: linear RGB per half, median of 10th-50th luminance percentile pixels in each box (p30). No paper normalization. Quad run (median) is in p1-p3_res.json.
- Sources: `/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/joint/wedge_lin.json`; `/mnt/project-files/full-spectrum/calibration/wedge-results/res2_p30.json`; `/mnt/project-files/full-spectrum/calibration/wedge-results/p*_res.json, summary.json`; `/mnt/project-files/full-spectrum/calibration/wedge-results/README.md`

The dE column is the ΔE00 between over-white and over-black halves (measured). The model predicted the same quantity at 0.2/0.4/0.6 mm (and 1.0 mm, which is not a tile). Black hides at 0.2 mm; magnitude of model error reported in the wedge README.

| Filament | Tile | ΔE halves, p30 mean ± sd (p1/p2/p3) | per photo p1 / p2 / p3 | ΔE halves, quad median (mean) | Model ΔE (pre-registered) |
|---|---|---|---|---|---|
| Cyan | bare base (reference) | 68.6 ± 6.5 | 61.2 / 73.6 / 71 | - |  |
| Cyan | 0.2 mm | 48.8 ± 6.1 | 43.3 / 55.3 / 47.9 | 46.4 | 40 |
| Cyan | 0.4 mm | 33.2 ± 1.7 | 31.9 / 35.1 / 32.6 | 33.1 | 25 |
| Cyan | 0.6 mm | 23.3 ± 4 | 18.9 / 26.5 / 24.6 | 24 | 16 |
| Cyan | 0.8 mm | 17.4 ± 1.2 | 17.9 / 18.2 / 16 | 16.3 |  |
| Cyan | 1.2 mm | 7.1 ± 1.8 | 5 / 8.3 / 7.9 | 7.9 |  |
| Cyan | 1.6 mm | 5.3 ± 2.2 | 3.5 / 4.6 / 7.8 | 5.3 |  |
| Magenta | bare base (reference) | 71.6 ± 6.6 | 64.3 / 73.2 / 77.2 | - |  |
| Magenta | 0.2 mm | 38.9 ± 0.3 | 38.6 / 38.9 / 39.1 | 36.3 | 62 |
| Magenta | 0.4 mm | 21.9 ± 2.6 | 21.3 / 19.7 / 24.8 | 22.7 | 46 |
| Magenta | 0.6 mm | 17.5 ± 0.9 | 16.5 / 17.8 / 18.1 | 16.5 | 35 |
| Magenta | 0.8 mm | 11.6 ± 0.6 | 11.4 / 11.1 / 12.3 | 12.1 |  |
| Magenta | 1.2 mm | 7 ± 0.4 | 6.7 / 6.8 / 7.4 | 7.1 |  |
| Magenta | 1.6 mm | 4.6 ± 0.5 | 5.1 / 4.4 / 4.2 | 4.3 |  |
| Yellow | bare base (reference) | 69.9 ± 1.9 | 67.8 / 70.8 / 71.2 | - |  |
| Yellow | 0.2 mm | 58.2 ± 3.7 | 54.2 / 61.5 / 58.8 | 46.7 | 54 |
| Yellow | 0.4 mm | 40.8 ± 3.5 | 37.8 / 40 / 44.6 | 36.9 | 34 |
| Yellow | 0.6 mm | 32.8 ± 1.7 | 31 / 33.3 / 34.2 | 28.6 | 25 |
| Yellow | 0.8 mm | 24.4 ± 3.1 | 22.1 / 23.1 / 27.9 | 23.9 |  |
| Yellow | 1.2 mm | 18.2 ± 3.2 | 16.1 / 16.6 / 21.9 | 16 |  |
| Yellow | 1.6 mm | 11.7 ± 2.1 | 9.4 / 12.5 / 13.3 | 10.7 |  |
| White | bare base (reference) | 67.3 ± 5.7 | 67.7 / 61.4 / 72.7 | - |  |
| White | 0.2 mm | 30.8 ± 2 | 31 / 28.8 / 32.7 | 26.1 | 31 |
| White | 0.4 mm | 17 ± 2.9 | 19 / 13.7 / 18.4 | 16.7 | 20 |
| White | 0.6 mm | 11.5 ± 0.8 | 11.3 / 10.8 / 12.3 | 11 | 15 |
| White | 0.8 mm | 9.4 ± 1 | 9.2 / 8.5 / 10.5 | 9.1 |  |
| White | 1.2 mm | 6.1 ± 0.8 | 6 / 5.4 / 7 | 5.9 |  |
| White | 1.6 mm | 4.2 ± 0.4 | 3.9 / 4.1 / 4.7 | 4.1 |  |
| Black | bare base (reference) | 75.3 ± 7.9 | 66.7 / 77.1 / 82.1 | - |  |
| Black | 0.2 mm | 0.4 ± 0.3 | 0.8 / 0.3 / 0.2 | 0.9 | 0.4 |
| Black | 0.4 mm | 2.1 ± 0.7 | 2.8 / 1.4 / 2.1 | 2.7 |  |
| Black | 0.6 mm | 0.8 ± 0.7 | 0.6 / 1.6 / 0.3 | 0.8 |  |
| Black | 0.8 mm | 1.2 ± 0.7 | 1 / 0.6 / 2 | 1.5 |  |
| Black | 1.2 mm | 0.7 ± 0.4 | 0.7 / 0.4 / 1.1 | 1 |  |
| Black | 1.6 mm | 1 ± 0.5 | 0.4 / 1.3 / 1.3 | 1.7 |  |

Model predicted 0.2/0.4/0.6 mm only; the 1.0 mm column in the legend has no matching tile. Full linear RGB per half per photo is in `measurements.json`.

## 11. P3C translucent black test v2 (SUNLU Transparent Mist Black in slot 4). Date: 2026-12-03

- Files: `/mnt/project-files/full-spectrum/calibration/P3C translucent black test v2 - legend.md` (generator `calibration/generators/tk2_make.py`)
- Photos (originals with EXIF, byte-identical to the display copies): row B top-down IMG_2793 (0ee92a49), row B ~45 deg IMG_2792 (584a6502), row B side IMG_2791 (33414bf0), row A top-down IMG_2790 (e593bd78), row A ~45 deg IMG_2789 (733404fe), row A side IMG_2788 (c387d498); sharp wedge IMG_2796 (bd07b46f), IMG_2797 (1d759c05), IMG_2798 (54aebdd8). Blurry wedge IMG_2794 (cf7c8e04) and IMG_2795 (af99363e): unusable, not measured. Hearth ids in `scripts/tk2_measure.py` / `tk2_wedge.py`.
- Row A is rotated 180 deg in every photo. Photo order left to right (verified from the image content): C+K35, C+K20, C+K10, C+K5 (4 blue nubs), K50+W, K35+W, K20+W, K10+W, K5+W (5 greys, darkest to lightest), then two dark nubs, then W. The left dark nub is opaque and dark: K solid (12 walls); the right one is see-through and silvery: K 3 walls. Row B is in legend order (M+K5..35, Y+K5..35, Navy, Forest, W). Verified by colour: 4 magentas getting more purple/darker to the right, 4 yellows getting more olive, blue, green, white.
- Method: EXIF-transposed full-resolution photos, hand-placed boxes (overlays in `overlays/tk2_*_overlay.png`; geometry in `scripts/tk2_geom.py`, `tk2_wgeom.py`). Each stat is the mean of the 10th-50th luminance percentile pixels (glare-resistant, because this filament is glossy) and also the median; reported Lab uses the percentile stat unless a column says median. sRGB stat -> linear -> normalization -> Lab (colorlib/mlib formulas, D65).
- Regions: wall = mid-wall box on side and 45 deg photos (both averaged below); slope = cone box on 45 deg photos; flat top = top box on the top-down photos (row B top-down is actually about 35 deg oblique, row A about 25 deg).
- Normalization (primary): lin / lin(white-reference nub, same region type, same photo, same stat) x 0.85, as in the slot-order tests. Alternatives stored in measurements.json for every nub: local white base box x0.85 (box on the base in front of the nub) and local white paper box x0.9. The white nub is far from some nubs, so the lighting gradient across a row is absorbed only by the local base/paper variants; the base and paper are horizontal surfaces and the wall is vertical, so on the wall their absolute level differs (W-nub wall / base: 0.5-0.9, see photo quality). Wedge: paper only (box above the wedge at the same x) x0.9, no W-nub exists there.

### Wall Lab per nub (W-nub normalized, 10-50 pct), average of side and 45 deg photos

| # | Row | Nub | Recipe | side Lab | 45 deg Lab | mean Lab | dE side vs 45 | median-stat mean Lab | mean linear RGB |
|---|---|---|---|---|---|---|---|---|---|
| 1 | B | M+K5 | M 95% K 5% | 53.9 61.6 -10.1 | 51.6 57.7 -9.8 | 52.8 59.7 -9.9 | 2.5 | 53.4 59.4 -10.4 | 0.649, 0.070, 0.282 |
| 2 | B | M+K10 | M 90% K 10% | 53.0 60.5 -10.3 | 50.8 55.5 -10.3 | 51.9 58.0 -10.3 | 2.6 | 52.5 57.6 -11.0 | 0.615, 0.070, 0.275 |
| 3 | B | M+K20 | M 80% K 20% | 51.9 55.6 -11.4 | 50.5 50.5 -11.7 | 51.2 53.0 -11.6 | 2.1 | 52.0 53.0 -12.4 | 0.553, 0.080, 0.275 |
| 4 | B | M+K35 | M 65% K 35% | 48.9 47.9 -11.3 | 47.3 45.6 -11.9 | 48.1 46.8 -11.6 | 1.8 | 49.0 47.6 -11.9 | 0.448, 0.078, 0.242 |
| 5 | B | Y+K5 | Y 95% K 5% | 82.2 -4.7 76.9 | 79.8 -6.1 77.3 | 81.0 -5.4 77.1 | 1.8 | 81.8 -5.2 77.9 | 0.784, 0.583, 0.016 |
| 6 | B | Y+K10 | Y 90% K 10% | 82.6 -5.7 77.9 | 79.9 -6.9 77.4 | 81.2 -6.3 77.7 | 2.0 | 82.3 -6.2 78.5 | 0.779, 0.590, 0.015 |
| 7 | B | Y+K20 | Y 80% K 20% | 79.0 -7.4 70.8 | 76.4 -9.3 72.0 | 77.7 -8.4 71.4 | 2.1 | 78.8 -8.3 72.1 | 0.666, 0.538, 0.025 |
| 8 | B | Y+K35 | Y 65% K 35% | 74.9 -8.8 64.3 | 72.7 -10.7 65.6 | 73.8 -9.8 64.9 | 2.0 | 75.3 -9.5 65.9 | 0.562, 0.479, 0.033 |
| 9 | B | Navy C85M10K5 | C 85% M 10% K 5% | 53.2 12.6 -53.4 | 51.7 11.5 -49.5 | 52.5 12.1 -51.5 | 1.8 | 53.4 12.3 -52.0 | 0.067, 0.200, 0.672 |
| 10 | B | Forest C55Y40K5 | C 55% Y 40% K 5% | 69.5 -42.9 41.9 | 65.2 -39.2 39.6 | 67.3 -41.0 40.8 | 3.7 | 68.2 -41.0 41.4 | 0.150, 0.465, 0.095 |
| 11 | B | W | W 100% | 93.9 -0.0 0.0 | 93.9 -0.0 0.0 | 93.9 -0.0 0.0 | 0.0 | 93.9 -0.0 0.0 | 0.850, 0.850, 0.850 |
| 12 | A (rot. 180) | C+K35 | C 65% K 35% | 69.2 -5.4 -41.1 | 71.3 -5.5 -40.5 | 70.2 -5.5 -40.8 | 1.6 | 70.9 -5.2 -41.0 | 0.117, 0.448, 0.916 |
| 13 | A (rot. 180) | C+K20 | C 80% K 20% | 67.6 -0.7 -51.0 | 70.2 -2.0 -49.4 | 68.9 -1.4 -50.2 | 2.1 | 70.5 -1.6 -50.0 | 0.076, 0.421, 1.033 |
| 14 | A (rot. 180) | C+K10 | C 90% K 10% | 67.9 3.6 -58.2 | 70.5 -0.2 -53.7 | 69.2 1.7 -56.0 | 2.5 | 70.8 0.9 -55.5 | 0.061, 0.421, 1.142 |
| 15 | A (rot. 180) | C+K5 | C 95% K 5% | 68.0 2.7 -57.7 | 70.1 0.7 -55.1 | 69.0 1.7 -56.4 | 1.8 | 71.1 0.9 -56.3 | 0.057, 0.418, 1.143 |
| 16 | A (rot. 180) | K50+W | K 50% W 50% | 76.8 2.1 -10.2 | 80.5 1.6 -11.2 | 78.7 1.9 -10.7 | 2.8 | 81.1 1.9 -11.4 | 0.505, 0.543, 0.677 |
| 17 | A (rot. 180) | K35+W | K 35% W 65% | 81.5 2.0 -8.2 | 83.1 1.7 -8.7 | 82.3 1.9 -8.4 | 1.2 | 84.2 1.8 -8.9 | 0.581, 0.605, 0.718 |
| 18 | A (rot. 180) | K20+W | K 20% W 80% | 86.9 1.2 -5.4 | 88.0 1.4 -6.4 | 87.5 1.3 -5.9 | 1.1 | 89.4 1.5 -7.1 | 0.688, 0.707, 0.793 |
| 19 | A (rot. 180) | K10+W | K 10% W 90% | 90.5 0.2 -2.3 | 91.8 1.3 -3.5 | 91.2 0.8 -2.9 | 2.0 | 91.9 1.2 -3.6 | 0.780, 0.787, 0.832 |
| 20 | A (rot. 180) | K5+W | K 5% W 95% | 90.6 1.0 -3.9 | 91.0 1.3 -3.7 | 90.8 1.1 -3.8 | 0.5 | 91.3 1.2 -4.2 | 0.771, 0.777, 0.838 |
| 21 | A (rot. 180) | K solid (12 walls) | K 100% translucent, 12 walls (legend nub 3) | 50.5 2.0 -9.1 | 35.8 1.7 -6.8 | 43.1 1.9 -7.9 | 13.6 | 49.5 2.0 -9.1 | 0.129, 0.138, 0.180 |
| 22 | A (rot. 180) | K (3 walls) | K 100% translucent, 3 walls (legend nub 2) | 72.1 2.7 -10.8 | 58.2 1.7 -7.9 | 65.2 2.2 -9.4 | 11.6 | 70.2 2.8 -10.2 | 0.330, 0.347, 0.437 |
| 23 | A (rot. 180) | W | W 100% | 93.9 -0.0 0.0 | 93.9 -0.0 0.0 | 93.9 -0.0 0.0 | 0.0 | 93.9 -0.0 0.0 | 0.850, 0.850, 0.850 |

W rows are the reference (L 93.9 by construction). Row A nub order here is the photo order (rotated), not legend order.

### Slope (45 deg photos) and flat top (top-down photos), W-nub normalized, 10-50 pct

| Row | Nub | slope Lab | slope lin RGB | flat-top Lab | flat-top lin RGB |
|---|---|---|---|---|---|
| B | M+K5 | 47.1 53.9 -11.7 | 0.486, 0.057, 0.233 | 42.7 52.6 -11.9 | 0.406, 0.041, 0.193 |
| B | M+K10 | 47.5 55.9 -12.5 | 0.507, 0.054, 0.242 | 45.1 54.1 -10.8 | 0.458, 0.047, 0.209 |
| B | M+K20 | 47.7 51.4 -12.8 | 0.474, 0.066, 0.246 | 40.9 48.1 -10.5 | 0.354, 0.043, 0.171 |
| B | M+K35 | 45.9 43.0 -13.9 | 0.379, 0.076, 0.234 | 40.0 39.8 -11.7 | 0.289, 0.054, 0.169 |
| B | Y+K5 | 76.3 -10.7 74.7 | 0.616, 0.521, 0.009 | 73.4 -9.6 69.6 | 0.563, 0.471, 0.016 |
| B | Y+K10 | 76.9 -10.5 76.3 | 0.632, 0.531, 0.005 | 73.2 -9.7 72.2 | 0.563, 0.469, 0.008 |
| B | Y+K20 | 71.2 -12.3 68.7 | 0.494, 0.446, 0.012 | 65.4 -10.6 62.5 | 0.407, 0.360, 0.014 |
| B | Y+K35 | 67.9 -12.9 61.5 | 0.424, 0.401, 0.024 | 56.6 -10.9 52.2 | 0.277, 0.259, 0.018 |
| B | Navy C85M10K5 | 43.6 13.8 -47.8 | 0.048, 0.128, 0.472 | 40.7 10.6 -43.0 | 0.040, 0.113, 0.385 |
| B | Forest C55Y40K5 | 60.0 -39.4 43.5 | 0.112, 0.355, 0.049 | 53.9 -36.1 39.2 | 0.087, 0.277, 0.041 |
| A | C+K35 | 58.4 -5.0 -33.6 | 0.081, 0.287, 0.570 | 57.6 -4.5 -32.1 | 0.089, 0.277, 0.539 |
| A | C+K20 | 62.7 -3.3 -39.2 | 0.091, 0.337, 0.721 | 59.6 -2.9 -38.4 | 0.078, 0.298, 0.648 |
| A | C+K10 | 61.3 -2.7 -43.6 | 0.059, 0.320, 0.752 | 59.7 -1.1 -41.9 | 0.073, 0.297, 0.697 |
| A | C+K5 | 60.8 -1.9 -45.3 | 0.052, 0.314, 0.765 | 61.3 -2.2 -40.5 | 0.083, 0.318, 0.710 |
| A | K50+W | 84.2 1.0 -8.8 | 0.602, 0.645, 0.765 | 85.1 1.1 -9.4 | 0.617, 0.663, 0.792 |
| A | K35+W | 89.5 1.3 -7.5 | 0.719, 0.751, 0.865 | 88.6 1.1 -7.5 | 0.698, 0.732, 0.843 |
| A | K20+W | 92.5 0.6 -4.9 | 0.792, 0.818, 0.893 | 92.9 0.8 -5.6 | 0.800, 0.828, 0.917 |
| A | K10+W | 93.4 0.8 -2.8 | 0.832, 0.837, 0.883 | 94.7 0.7 -3.0 | 0.858, 0.867, 0.916 |
| A | K5+W | 92.2 0.6 -3.0 | 0.798, 0.810, 0.858 | 91.0 0.3 -2.3 | 0.774, 0.785, 0.819 |
| A | K solid (12 walls) | 37.0 2.7 -5.7 | 0.095, 0.093, 0.117 | 33.4 2.2 -4.9 | 0.077, 0.075, 0.093 |
| A | K (3 walls) | 37.8 2.7 -3.4 | 0.104, 0.097, 0.113 | 45.7 2.5 -4.1 | 0.153, 0.147, 0.171 |

Per-photo values (and the median stat, base- and paper-normalized variants) are in `measurements.json`.

### Findings (computed from the tables above)

- Darkening of the colours by 35% translucent black (wall, mean of 2 photos, K5 -> K35): M: L 52.8 -> 48.1, dE00 (K5 to K35) 6.2; Y: L 81.0 -> 73.8, dE00 (K5 to K35) 6.7; C: L 69.0 -> 70.2, dE00 (K5 to K35) 3.2. Cyan barely changes in L but loses chroma (C* falls); magenta and yellow darken by only 5-7 L.
- Grey ramp K50+W..K5+W wall L: K50 78.7, K35 82.3, K20 87.5, K10 91.2, K5 90.8. Translucent black is a much weaker darkener than the opaque black of the model test (K50+W there read L about 30); on a 3-wall nub the white infill shows through.
- K solid (12 walls) vs K (3 walls), wall L 10-50 pct: side 50.5 vs 72.1, 45 deg 35.8 vs 58.2; flat top 33.4 vs 45.7; slope (45 deg) 37.0 vs 37.8. The 3-wall nub is lighter by about 12-22 L on walls and top, i.e. light reaching the white infill is a large share of its colour; on the slope they agree. Both nubs are mirror-like and reflect the white paper, so wall values change a lot with view (dE side vs 45: 13.6 and 11.6) and the percentile stat is a lower bound (median-stat is higher, see table).
- Navy (C85 M10 K5) wall Lab 52.5 12.1 -51.5 (flat top darker: 40.7 10.6 -43.0); Forest (C55 Y40 K5) wall Lab 67.3 -41.0 40.8 (flat top 53.9 -36.1 39.2). Navy is a mid blue-violet rather than a dark navy (L above 50), so the 5% translucent K does not make it dark.
- Region types are not interchangeable: for the colour nubs (M, Y, Navy, Forest) the flat top and slope read darker than the wall (e.g. Y+K35 L 56.6 top / 67.9 slope / 73.8 wall), for the grey ramp the top and slope read slightly lighter than the wall, and for K the top and wall differ by 12-22 L between the solid and 3-wall nubs. Compare surfaces only within the same region type and view.

### Wedge (IMG_2796, IMG_2797, IMG_2798; sharp)

Layout verified: tiles left to right 4.8, 3.2, 2.4, 1.6, 1.2, 0.8, 0.6, 0.4, 0.2 mm, then the bare (0 mm) end; backing strips far to near are Y, M, C, W (rotated relative to the legend order front-to-back Y, M, C, W). Method: box 60x16 thumb px per tile x strip (several zig-zag infill periods), 10th-50th percentile mean and median, normalized to white paper above the wedge x0.9. Lab (mean of IMG_2796 and IMG_2797; IMG_2798 listed in measurements.json and in the dE table):

| Tile mm | Y strip Lab | M strip Lab | C strip Lab | W strip Lab |
|---|---|---|---|---|
| 4.8 | 26.4 0.1 1.3 | 21.2 0.8 -1.2 | 20.5 0.5 -1.4 | 21.5 0.5 -1.9 |
| 3.2 | 33.4 -0.3 5.0 | 24.9 1.5 -1.3 | 26.9 0.5 -2.4 | 30.9 0.2 -1.8 |
| 2.4 | 41.5 -1.2 9.1 | 30.3 2.9 -0.9 | 34.4 0.1 -3.5 | 40.3 -0.2 -1.6 |
| 1.6 | 51.9 -2.0 19.0 | 38.3 7.4 -0.5 | 44.4 -0.8 -7.0 | 52.3 -0.4 -1.8 |
| 1.2 | 53.2 -2.8 29.0 | 39.5 13.3 -1.1 | 46.2 -1.6 -11.3 | 56.9 -0.3 -2.5 |
| 0.8 | 59.3 -3.6 42.5 | 40.6 24.4 -2.1 | 49.0 -2.8 -19.0 | 65.1 -0.9 -1.8 |
| 0.6 | 65.2 -4.1 48.0 | 48.0 27.0 -1.4 | 52.2 -4.2 -19.2 | 69.8 -1.2 -0.6 |
| 0.4 | 68.0 -3.8 55.4 | 44.4 34.9 -2.2 | 52.5 -3.8 -28.0 | 75.0 -1.3 -1.0 |
| 0.2 | 71.8 -3.1 68.5 | 42.8 46.1 -1.5 | 52.0 -3.3 -34.6 | 79.7 -1.4 -0.0 |
| bare | 80.6 -4.5 78.3 | 47.7 54.0 -1.6 | 57.8 -3.0 -42.6 | 90.7 -1.8 0.8 |

dE00 between each colour strip and the white strip on the same tile (paper-normalized Lab, 10-50 pct). mean of IMG_2796/2797 +- photo-to-photo spread (their difference), IMG_2798 separately (it has some glare and a different angle), mean of all 3:

| Tile mm | Y-W mean2 +- spread | Y-W IMG_2798 | Y-W mean3 | M-W mean2 +- spread | M-W IMG_2798 | M-W mean3 | C-W mean2 +- spread | C-W IMG_2798 | C-W mean3 |
|---|---|---|---|---|---|---|---|---|---|
| 4.8 | 4.7 +- 3.0 | 5.1 | 4.9 | 1.7 +- 0.3 | 1.2 | 1.5 | 1.2 +- 0.5 | 0.7 | 1.0 |
| 3.2 | 6.8 +- 0.6 | 9.5 | 7.7 | 4.9 +- 1.2 | 3.4 | 4.4 | 3.1 +- 0.5 | 2.0 | 2.7 |
| 2.4 | 9.5 +- 0.0 | 15.0 | 11.3 | 9.4 +- 0.1 | 9.3 | 9.4 | 5.4 +- 0.5 | 4.3 | 5.0 |
| 1.6 | 15.4 +- 0.3 | 23.3 | 18.1 | 16.6 +- 1.1 | 17.8 | 17.0 | 9.1 +- 2.8 | 8.8 | 9.0 |
| 1.2 | 21.1 +- 0.5 | 27.0 | 23.1 | 22.8 +- 4.5 | 26.6 | 24.1 | 12.7 +- 4.5 | 12.7 | 12.7 |
| 0.8 | 24.6 +- 2.8 | 31.5 | 26.9 | 31.3 +- 0.6 | 34.9 | 32.5 | 18.9 +- 4.3 | 18.3 | 18.7 |
| 0.6 | 24.1 +- 0.3 | 30.2 | 26.1 | 27.7 +- 1.8 | 35.5 | 30.3 | 20.1 +- 2.9 | 23.8 | 21.3 |
| 0.4 | 26.5 +- 1.2 | 29.7 | 27.6 | 35.9 +- 5.5 | 36.1 | 36.0 | 24.9 +- 3.7 | 25.4 | 25.1 |
| 0.2 | 28.1 +- 1.3 | 30.1 | 28.8 | 39.9 +- 6.4 | 37.7 | 39.2 | 30.1 +- 2.0 | 30.8 | 30.3 |
| bare (reference) | 29.1 +- 1.2 | 29.7 | 29.3 | 41.0 +- 8.0 | 46.1 | 42.7 | 33.4 +- 1.3 | 33.2 | 33.3 |

Per-channel linear reflectance ratio tile / bare strip (R, G, B; paper-normalized lin, mean of IMG_2796 and IMG_2797). Where the bare strip is dark in a channel (Y in B, M in G, C in R) the denominator is tiny and the ratio exceeds 1 because the translucent black scatters light into that channel; read those cells as "tile adds light":

| Tile mm | Y strip | M strip | C strip | W strip |
|---|---|---|---|---|
| 4.8 | 0.06, 0.08, 4.84 | 0.06, 0.57, 0.20 | 0.77, 0.11, 0.05 | 0.04, 0.04, 0.05 |
| 3.2 | 0.11, 0.14, 6.61 | 0.09, 0.76, 0.26 | 1.24, 0.18, 0.08 | 0.08, 0.08, 0.09 |
| 2.4 | 0.17, 0.21, 9.17 | 0.14, 1.08, 0.37 | 1.92, 0.29, 0.14 | 0.15, 0.15, 0.16 |
| 1.6 | 0.30, 0.35, 11.27 | 0.25, 1.64, 0.58 | 2.96, 0.51, 0.26 | 0.26, 0.26, 0.28 |
| 1.2 | 0.33, 0.37, 7.75 | 0.32, 1.62, 0.64 | 2.82, 0.57, 0.32 | 0.31, 0.32, 0.35 |
| 0.8 | 0.44, 0.48, 5.66 | 0.44, 1.43, 0.70 | 2.50, 0.66, 0.45 | 0.43, 0.44, 0.47 |
| 0.6 | 0.56, 0.60, 5.95 | 0.63, 2.08, 0.99 | 2.74, 0.77, 0.51 | 0.51, 0.52, 0.53 |
| 0.4 | 0.64, 0.66, 4.48 | 0.64, 1.44, 0.86 | 1.96, 0.79, 0.63 | 0.61, 0.62, 0.64 |
| 0.2 | 0.76, 0.75, 1.38 | 0.74, 0.91, 0.78 | 1.22, 0.78, 0.71 | 0.72, 0.72, 0.73 |

In-person observation (Maia, Dec 3): backing colour is not visible at 4.8 mm, very faintly visible at 3.2 mm, clearly visible at 2.4 mm.
Noise floor (4 non-overlapping 26 px sub-boxes on the 4.8 mm tile, per strip, paper-normalized): sub-box dE00 pairs mean/max, IMG_2796: Y 5.15/9.79, M 2.5/4.77, C 1.87/2.74, W 1.26/1.82; IMG_2797: Y 8.03/15.34, M 4.67/8.45, C 1.81/2.65, W 1.85/3.03; IMG_2798: Y 3.42/6.1, M 1.27/2.29, C 1.54/2.79, W 1.8/3.03. The M and Y numbers are inflated by a position gradient across the tile (the yellow-row left box reads L 35-44 vs 25 elsewhere), not by random noise; the quiet C and W rows give a floor of about dE 1.3-1.9 (relative sd of linear RGB 9-15%, L sd about 1.5). Sensor range is not the limit: 4.8 mm tile sRGB is 44-60, no crushed or clipped pixels.

### Photo quality (photoQuality.ts logic ported to Python, same thresholds)

| Photo | nub px (warn <50) | blur (edge width / nub dia; warn >0.09) | white tint max/min (warn >1.5) | base lum spread (warn >2) | W nub (wall or top) / base lum | max clipped fraction in any box | notes |
|---|---|---|---|---|---|---|---|
| IMG_2793 (0ee92a49) | 193 | 0.049 (ok) | 1.18 | 1.15 | 0.89 | 0.0 |  |
| IMG_2792 (584a6502) | 193 | 0.043 (ok) | 1.36 | 1.21 | 0.66 | 0.002 |  |
| IMG_2791 (33414bf0) | 193 | 0.053 (ok) | 1.38 | 1.21 | 0.74 | 0.315 | boxes with more than 5% clipped pixels: {"base": [[11, 0.25]], "paper": [[10, 0.15], [11, 0.32]]} |
| IMG_2790 (e593bd78) | 151 | 0.026 (ok) | 1.26 | 1.68 | 1.34 | 0.009 |  |
| IMG_2789 (733404fe) | 151 | 0.02 (ok) | 1.47 | 1.15 | 0.53 | 0.052 | boxes with more than 5% clipped pixels: {"slope": [[10, 0.05]]} |
| IMG_2788 (c387d498) | 151 | 0.029 (ok) | 1.51 | 1.2 | 0.78 | 0.023 | white tint at warn level (warm light) |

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
- Banded calibration plate (/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/calprint, /mnt/project-files/full-spectrum/calibration/P3C calibration plate (banded).3mf, Dec 3): designed, not yet printed or measured (site-roadmap notes say on hold).
- Top-down wedge: the photo-to-p1/p2/p3 mapping (IMG_2785-2787) is presumed. Two ΔE methods are stored (p30 and quad median); the legend predictions cover 0.2/0.4/0.6 mm only.
- Photos with no numbers anywhere: IMG_2743, IMG_2745, IMG_2747 (uploaded Dec 1, not referenced by any stored script or note), IMG_2754 (side photo of Y+K domes, notes only; print not named), IMG_2758 (top-down, notes only).
- Excluded on purpose: the Prusa dataset (third-party); the Bambu Lithophane CMYKW chart photo (not one of the P3C test prints; notes list L* at 25% black, e.g. K+W 58/86, Y+K 45/72); the sea-slug H2C print (no measurements).


## Sub-layer thickness test (Dec 3) — per-band values
Photo IMG_2784 (straight on, columns upright). Median of each band's centre; linear RGB normalised to the paper beside each band × 0.85 (light brightened toward the bottom of the frame). Band 6 (0.28 mm) excluded: the paper beside it is in shadow. Source: this thread's measurement (script inline, values copied here).

| Column | Layer height | 10% sub-layer | norm lin R, G, B | raw Lab | within-band RGB std |
|---|---|---|---|---|---|
| C10+W90 | 0.08 | 0.008 | 0.371, 0.567, 0.660 | 69.9, -8.4, -7.5 | ~10 |
| C10+W90 | 0.12 | 0.012 | 0.392, 0.566, 0.649 | 71.9, -7.7, -6.6 | ~10 |
| C10+W90 | 0.16 | 0.016 | 0.419, 0.597, 0.659 | 74.4, -8.3, -5.1 | ~7 |
| C10+W90 | 0.20 | 0.020 | 0.428, 0.600, 0.654 | 75.5, -8.5, -4.6 | ~8 |
| C10+W90 | 0.24 | 0.024 | 0.440, 0.598, 0.643 | 77.0, -8.0, -3.9 | ~7 |
| K10+W90 | 0.08 | 0.008 | 0.168, 0.188, 0.215 | 44.5, -1.0, -2.9 | ~8 |
| K10+W90 | 0.12 | 0.012 | 0.155, 0.173, 0.197 | 44.1, -1.1, -2.9 | ~8 |
| K10+W90 | 0.16 | 0.016 | 0.173, 0.192, 0.218 | 46.9, -1.0, -2.9 | ~8 |
| K10+W90 | 0.20 | 0.020 | 0.176, 0.187, 0.212 | 47.1, -0.3, -2.6 | ~21 (striped) |
| K10+W90 | 0.24 | 0.024 | 0.198, 0.213, 0.236 | 51.0, -0.9, -2.2 | ~26 (striped) |


## Re-measurement of gaps (Dec 3, from the original photos)

Method: photos from `/mnt/project-files/uploads/hearth/` (EXIF-transposed). Box sampling and ΔE00 reuse `wedge-results/colorlib.py` (10th-50th luminance percentile, mean) unless a row says "median". Overlay PNGs with every box are in `overlays/`; scripts are in `scripts/`. New rows are in `measurements.json` (entries with date 2026-12-03 and a `variant` naming the normalization). "raw srgb" = sampled value before normalization.

Photo ids: the hearth files are byte-identical to the earlier uploads, so the IMG and hash names map exactly: IMG_2743=d69d1a23, 2744=80e3c392, 2745=1e8c8429, 2747=a57b1564, 2748=e63f6860, 2749=cf0c0913, 2751=faec69a5; upload 36f2a2e2=c70d9b10 (IMG_2774), 72ee7a28=403c3c6f (IMG_2775); c37f041d=c872e4bc, ee7cc039=ef9bcd10 (lamp photos); c2374ae4=6379c02e; 2d61f6ea=d04834f3, 8d086149=e97deed5, b771a72f=fd522a55; e9044453=29c02e6b, a4d29fa4=2b87bc91, 4adfe8a8=79fadc46, 3539c7d8=6a598332, c20cb57e=2befdfac. IMG numbers for the quick low-dose and slot-order photos are NOT recorded anywhere (only the hash names survive), so those IMG numbers are presumed from the notes.

### A. Calibration check: reproduced

Photo c70d9b10 (= IMG_2774, whole strip). Face box 44x24 px at y=1008 (original geometry), paper box 100x40 px below the base plate, plain median, linear RGB, face/paper x0.9. Median ΔE00 vs the legend face predictions:

| Normalization | Main model | Alt model | Legend figure |
|---|---|---|---|
| paper only | 3.55 | 6.05 | 3.6 / 6.1 |
| paper + K anchor (K nub mapped to K base 16.7) | 3.27 | 5.36 | 3.3 / 5.4 |
| W nub only (stored method) | 11.38 | 11.37 | stored 11.38 |
| W nub + K | 10.95 | 10.42 | stored 11.01 |

K nub L under paper normalization: 17.6 (legend: 17.6). So the 3.6/3.3 pass is reproduced, and the stored W-nub values are reproduced too (the W nub is cut off at the frame edge, so W-nub normalization is invalid for this photo, which explains 11.0). With the 10th-50th percentile sampler instead of the median the result is 3.9 / 3.05 but K reads L 10.9 (percentile biases dark nubs low), so the median is the right statistic for this check. Sensitivity: moving the paper box between 100 and 200 px below the plate gives 3.7-4.1 / 3.4-3.8.

Photo 403c3c6f (= IMG_2775, close-up): paper normalization fails as the legend said (median 20.6 / 18.2, K reads L 2.4 because the faces are in shadow). W nub (also cut off): 9.3 / 7.9 with re-placed face boxes; with the original box geometry it gives 5.66 / 5.57 (stored 6.24 / 5.71). Treat this photo as not normalizable.

Per-nub values (Lab, ΔE per nub, for paper, paper+K, W-nub, W+K) are in `measurements.json` (print "P3C calibration check", date 2026-12-03). Paper-normalized Lab per nub, photo c70d9b10, paper only / paper+K:

| # | Mix | paper only Lab | ΔE face | paper+K Lab | ΔE face |
|---|---|---|---|---|---|
| 1 | Sky | 81.0 -12.7 -13.2 | 2.1 | 81.0 -12.7 -13.4 | 2.06 |
| 2 | Pink | 73.4 26.8 -6.0 | 7.87 | 73.4 27.0 -6.3 | 7.68 |
| 3 | Orange | 57.9 35.8 51.8 | 4.54 | 57.8 36.3 49.7 | 3.65 |
| 4 | Leaf | 65.4 -36.1 55.5 | 3.49 | 65.3 -35.9 53.8 | 3.15 |
| 5 | Purple | 38.2 24.2 -30.8 | 3.27 | 37.9 25.0 -31.8 | 3.03 |
| 6 | Brown | 48.6 11.4 28.8 | 1.74 | 48.5 12.0 26.9 | 2.22 |
| 7 | Olive | 58.6 -7.1 42.4 | 3.55 | 58.5 -6.8 40.7 | 3.27 |
| 8 | Navy | 25.6 -2.1 -5.2 | 11.59 | 25.0 -0.8 -7.9 | 8.98 |
| 9 | Forest | 29.8 -8.5 7.2 | 9.49 | 29.4 -7.5 4.4 | 7.41 |
| 10 | Peach | 74.4 12.3 43.4 | 6.22 | 74.4 12.6 42.5 | 5.91 |
| 11 | Teal | 58.0 -40.6 32.8 | 2.19 | 57.9 -40.4 31.4 | 2.04 |
| 12 | K ref | 17.6 -1.5 2.9 |  | 16.7 0.7 -2.1 |  |
| 13 | W ref | 82.2 -1.5 9.1 |  | 82.2 -1.4 8.8 |  |

Row 13 (W ref) is the cut-off W nub and is not a valid reference (its Lab is not meaningful). Per-nub ΔE matches the legend's worst cases (Navy 11.6, Forest 9.5, Pink 7.9, Peach 6.2, Teal 2.2). Overlays: `overlays/cal_c70d9b10_overlay_origgeom.png` (the boxes used), `overlays/cal_403c3c6f_overlay_final.png`.

### B. Quick low-dose, lamp photos (default print): filled

Photos c872e4bc and ef9bcd10, 48x28 px box on each dome top, illumination from the baseplate gaps between domes (quadratic fit), then normalized so the mean of the two W nubs = 0.85 linear (the fitd2.py method, reconstructed). Lab per nub is in the JSON; L* of the series:

| Nub | lamp 1 (c872e4bc) L* | lamp 2 (ef9bcd10) L* |
|---|---|---|
| Y+K 2% | 13.7 | 6.3 |
| Y+K 5% | 13.9 | 10.3 |
| Y+K 10% | 11.6 | 10.1 |
| Y+K 20% | 5.4 | 5.8 |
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
