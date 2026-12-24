# Depth ladder: results (Dec 13 2026)

Photos: `data/photos/APC_0053.dng`, `APC_0054.dng`, `APC_0055.dng` (Maia, iPhone 16 ProRAW, three hand-held photos, each re-aimed). Slot 4 black: not stated (presumed Overture opaque, the default). Decoded with `readDngFile` (`data/measurements/scripts/bleed_decode.ts`, linear sRGB, as-shot white balance, half resolution 1512 x 2016 / 2016 x 1512). Measured by `app/sims/depth_ladder_measure.sim.ts`; report `data/measurements/scripts/depth_ladder_report.py` -> `results/report.txt`; per-window data `results/m_APC_005N.json`; ledger `data/measurements/README.md` (section "P3C depth ladder") and `measurements.json`; overlays `project/measurements/overlays/depth_ladder_APC_005N.png`.

## Decision: keep depth 10 (the rule is not met)

Rule (fixed before the print): depth 6 if |c(6) - c(20)| < 0.75 dE00 (mean of 3 photos) for both Y and W. Registered normalisation (cardMeasure.ts: 3 mm patch, K strip beside the cell, W flat-fielded by a straight-line fit through the unclipped W strips x W_BLEED, card-wide strips as the fallback of a flawed cell; see the ledger):

|             | Y 3   | Y 6   | Y 10  | Y 20  | W 3    | W 6   | W 10  | W 20  |
| ----------- | ----- | ----- | ----- | ----- | ------ | ----- | ----- | ----- |
| L* APC_0053 | 84.48 | 77.67 | 75.43 | 76.43 | 100.13 | 97.23 | 93.48 | 93.73 |
| L* APC_0054 | 83.43 | 78.40 | 73.98 | 75.72 | 100.34 | 97.73 | 93.06 | 93.38 |
| L* APC_0055 | 80.71 | 79.62 | 81.24 | 76.51 | 97.90  | 94.53 | 94.96 | 94.07 |
| L* mean     | 82.87 | 78.56 | 76.88 | 76.22 | 99.46  | 96.50 | 93.83 | 93.73 |

(a*, b* per photo in `results/report.txt`.) c(6) - c(20): Y 2.01 dE00 (dE00 of the mean colours; mean of the three per-photo values 2.17: 1.87, 2.37, 2.27), W 1.80 (mean of per-photo 2.18: 2.72, 2.69, 1.14). Both above 0.75 whichever way "mean of 3 photos" is read, so the result is 10. Sensitivity (not part of the rule, same photos): own strips only without fallback Y 0.90 / W 2.37; nearest W strip instead of the line Y 0.88 / W 1.22; row-median K Y 1.17 / W 2.17. W fails in every variant. Also c(10) - c(20): Y 0.91, W 0.61 dE00; c(3) - c(20): Y 4.68, W 4.21.

## Correction (Dec 13)

The registered rule's verdict stands: keep depth 10, the conservative default. But the claim "matches the box model" / "shallower cells are brighter" is withdrawn.

- In APC_0053 and APC_0054 the depth-3 and depth-6 cells sat in a specular hot spot, and 2 of the 4 W strips clipped. Those cells (Y3, W3, W6, Y6) were normalised with the card-wide fallback reference (`fb` in the ledger). That is a systematic error concentrated on exactly the shallow cells, not random noise, so the earlier statement "noise only inflates |c(6) - c(20)|" does not cover it.
- In APC_0055 (no clipping) the Y trend mostly vanishes: Y3 80.7, Y6 79.6, Y10 81.2, Y20 76.5 L*.
- Cross-check on the owner's phone JPEG (hand-held; not stored in the repo; sRGB to linear to Lab; per-channel linear fit across the four W strips x 0.9; central 60% of each cell), L*/a*/b*: Y3 87.4/-12.4/85.1, Y6 88.1/-15.1/80.8, Y10 87.9/-14.6/75.8, Y20 86.1/-12.5/85.2. W L*: W3 96.9, W6 96.0, W10 96.1, W20 95.9. Whites are within 1 L*. Yellows show no monotonic depth order; Y3 is about Y20, and the mid-row b* dip suggests position or lighting. The owner sees no visible difference between depths. Caveat: phone processing compresses highlights, so this cannot exclude small differences either.
- Conclusion: no detectable depth effect; the test is inconclusive between 6 and 10 mm. Resolving it needs a frontal, evenly lit, upright RAW reshoot (3 photos), re-scored under the same registered rule.

## Photo quality (card checks of cardMeasure.ts and photoQuality.ts thresholds)

The three photos are hand-held and oblique (the protocol asked for frontal), not clean:

|                                      | APC_0053                                 | APC_0054           | APC_0055                                |
| ------------------------------------ | ---------------------------------------- | ------------------ | --------------------------------------- |
| ladder found (detectCard)            | yes, conf 0.77, resid 0.11 mm            | yes, 0.73, 0.09 mm | yes, 0.64, 0.09 mm                      |
| patch / narrowest strip window       | 29 / 11 px                               | 27 / 11 px         | 27 / 11 px                              |
| W strips clipped (>= 0.955 lin)      | 2 of 4 (strips 3, 9: left half hot spot) | 2 of 4             | none (dark exposure, W strips 0.17 lin) |
| K strip mean lin (limit 0.10, glare) | 0.115                                    | 0.134              | 0.024                                   |
| K/W (warn 0.12)                      | 0.135                                    | 0.166              | 0.138                                   |
| W tint, gradient (warn 1.5, 2.0)     | 1.16, 1.14                               | 1.14, 1.14         | 1.11, 1.04                              |
| cells on the card-wide fallback      | Y3 W3 W6 Y6                              | Y3 W3 W6 Y6        | Y3 W3 (4% uneven: hand shadow)          |

So in two photos the depth-6 cells (and the depth-3 ones) had flawed own strips and used the card-wide references; depth 10 and 20 were clean in all three. K/W exceeds its warn level in all three (not covered by the card's fallback). The measurement noise is large: the L* spread between photos for one cell is up to 3.8 (Y10) and c(10) vs c(20), cells whose models agree within 0.7 dE00, already differ 0.6 to 0.9. Noise only inflates |c(6) - c(20)|, so a depth-6 verdict can not come from these photos; a "keep 10" from them is the conservative default and the photos can not exclude a true difference below about 1 dE00. The rule was applied as registered; nothing was improvised. A frontal, even-light re-shoot would be needed to settle a small effect.

Orientation: the ladder is mirror-symmetric in its strips (the detector can not tell the ends apart); the black foot fixed it (below the wall in 0053, left in 0054, above it in 0055, the card held upside down). Depth is confounded with position along the row (depth increases with u); photo 0055 is turned 180 degrees relative to 0053 and shows the same ordering of Y20 b* (lowest) and W3 > W6 > W20 in L*, so a lighting gradient along the row alone does not explain it.

## Backing models (report only, not a model score)

Measured mean L*(d) - L*(20) (registered): Y 6.65 / 2.34 / 0.66 / 0 (d = 3 / 6 / 10 / 20), W 5.73 / 2.77 / 0.11 / 0. Predicted: cavity 0 everywhere; planar 5 %: Y -2.04 / -1.58 / -1.04, W -0.71 / -0.54 / -0.35; box: Y +3.11 / +1.54 / +0.71, W +2.08 / +1.07 / +0.51. Both fail the rule as the box model predicts (planar: Y fails, W passes; cavity: both pass). The measured shallower cells were brighter, the sign of the enclosure box, but this agreement is not supported once the hot-spot cells (Y3, W3, W6, Y6 in APC_0053 and APC_0054, normalised with the fallback reference) are discounted; see "Correction (Dec 13)". The size at 3 and 6 mm (W 6: 2.8 against 1.1) is therefore not evidence for the box model. Absolute colours are not comparable (predicted hex is a generic Y and W; measured Y b* about 75 against 60): absolute dE00 predicted vs measured Y 3.6 to 6.0 (cavity), 4.1 to 9.1 (planar), 5.1 to 6.0 (box); W 1.9 to 4.8 (cavity), 1.9 to 5.1 (planar), 2.4 to 4.9 (box).

## Edge bleed (secondary readout, no prediction)

dE00 of a window against the registered 3 mm patch, mean over depths and photos (full table `results/report.txt`, every window in the ledger):

- Squares 2 / 3 / 4 mm at the cell centre: Y 0.2 / 0 / 0.15, W 0.4 / 0 / 0.3 dE00 (patch size does not matter at 2 to 4 mm).
- Strips by distance of the strip centre from the cell edge (width 1 to 3 mm changes little): next to a K strip: Y 4.7-5.0 (1.5 mm), 2.3-2.5 (2.5 mm), 1.2 (3.5 mm), L* -6.1, -3.1, -1.6 against the centre; W cell (K both sides) 2.3-2.6, 1.1-1.2, 0.6-1.0, L* -2.1, -0.6, -0.2; next to a W strip (Y cell): 1.2-1.4, 0.9-1.0, 0.7-0.8, L* +1.0 to +1.1.
- Read: a K neighbour darkens the cell edge strongly within 2.5 mm; a W neighbour brightens it a little. The registered 3 mm patch spans 3.5 to 6.5 mm from the cell edge; squares of 2 to 4 mm centred on it agree with it to under 0.5 dE00, so the patch size is not critical in that range (not tested wider).

## Card

Depth stays 10 (`CARD.depth`); no code change. Export of the default-set slim 16-cell card by the same code path as Calibrate -> Download card (`app/sims/card_final_export.sim.ts`): `check_3mf.py` OK; headless slice 2 h 40 m, 33.96 g, 108 layers, 453 tool changes.
