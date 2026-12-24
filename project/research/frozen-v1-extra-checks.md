# Frozen v1: extra checks on values already in the ledger (Dec 12 2026)

**EXPLORATORY, NOT HELD OUT.** Every measured value below was in the ledger (`data/measurements/README.md`, sections B, C and "Sub-layer thickness test") before this check and had been seen. 0 clicks, no photo was re-read. Nothing here selected or changed anything: the model is frozen (`project/release-plan-v1.md`).

Predictions: the shipped model, no black patch involved, the same path as `tools/bench.py` (`app/scripts/benchLib.ts calibratedLin`: baked table `recipes.json` first, else simulated from `model_cone.json`, seed 7, 90 degrees). Script: `app/scripts/frozen_v1_extra.ts` (`cd app && npx tsx scripts/frozen_v1_extra.ts`). Metric dE00 against the stored Lab.

## Quick low-dose W + M ramp (default print), 4 mixes x 4 photos

Measured Lab per photo from the ledger (baseplate-gap illumination fit, W nubs = 0.85; lamp c872e4bc and ef9bcd10, top-down fd522a55 and e97deed5, default row). Predicted Lab: M2% 88.7 11.6 -8.4, M5% 86.2 13.7 -8.1, M10% 81.8 21.5 -9.7, M20% 76.0 27.6 -11.0.

| Photo             | W+M 2% | W+M 5% | W+M 10% | W+M 20% |
| ----------------- | ------ | ------ | ------- | ------- |
| lamp c872e4bc     | 3.96   | 2.79   | 4.57    | 5.14    |
| lamp ef9bcd10     | 5.59   | 4.03   | 4.90    | 4.25    |
| top-down fd522a55 | 3.75   | 1.58   | 2.78    | 2.61    |
| top-down e97deed5 | 1.31   | 1.41   | 2.74    | 2.98    |

All 16: median 3.36, mean 3.40, max 5.59. The prediction is lighter than the lamp photos at 2% (L 88.7 against 80.9 to 83.5) and more saturated at 10 to 20%; the photos differ from each other by up to about 4 in dE00 for the same swatch, so most of the spread is the photo normalisation (lamp falloff), not the model. The 2% and 5% swatches are the dose floor, where the ledger says the floor is a separate effect (retraction, minimum effective dose).

## Sub-layer C10 W90 at 0.20 mm (IMG_2784)

Predicted Lab 88.2 -10.2 -8.2. Measured, paper-normalised (lin 0.428, 0.600, 0.654 = Lab 80.0 -7.9 -7.2): dE00 5.80. Measured raw Lab 75.5 -8.5 -4.6: dE00 9.05. One swatch, and the normalisation is paper x 0.85 beside the band, not a W nub, so the 5.8 is not comparable with the benchmark's W-nub numbers; the model is about 8 L lighter-reading than the photo, in the same direction as the W+M ramp at low dose.

## Reading

Both checks land near the benchmark's calibrated medians (3 to 6), with a lighter-than-measured bias at low dose of coloured filament into white. Not evidence of generalisation (values seen); it only shows no gross failure on these two cases.
