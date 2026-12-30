# v2 takeover: results (scored once, 2026-12-11)

> Superseded by `lmmap`, the calibration method in use since Dec 28 to 29 ([decisions](../decisions.md)). The results below stand as scored.

Registration `v2-takeover-registration.md`. Predictions committed first (a989726, `v2-takeover-predictions/`, `SHA256SUMS`), then scored with `app/scripts/v2_takeover_score.ts` and `STAGE=score bench_v2_holdout.ts`. Per-swatch dE00 for v1 and v2: `v2-takeover-predictions/scores.json`. Nothing was tuned or rescored.

## Verdict, as it comes out: v2 does NOT replace v1 (rule fails)

| Set (n)                                  | v1 median | v1 p90 | v2 median | v2 p90 | median rule (v2 <= v1 + 0.3)    | p90 rule (v2 <= v1 + 1.0) |
| ---------------------------------------- | --------- | ------ | --------- | ------ | ------------------------------- | ------------------------- |
| Calibration check print, paper x0.9 (11) | 3.68      | 5.67   | 4.27      | 5.82   | fail (4.27 > 3.98)              | pass                      |
| Model test print, IMG_2751 (28)          | 3.37      | 6.99   | 5.54      | 11.74  | fail                            | fail (11.74 > 7.99)       |
| Prusa holdout (97)                       | 8.27      | 16.73  | 7.42      | 15.56  | pass                            | pass                      |
| Pooled, all 136 swatches                 | 5.51      | 16.26  | 6.32      | 14.65  | pooled median: v2 higher, fails | (p90 not in the rule)     |

Secondary, not in the rule: check print with paper+K normalisation v1 3.34 / 6.06, v2 4.35 / 6.35. Model test print with each model anchored to its own solo W wall (x0.85): v1 3.24 / 7.48, v2 5.84 / 11.76. Worst v2 swatches on the model test print: Y+K 33%K 15.1 and Y+K 50%K 14.8 (v1 6.2, 5.0), solo K 11.8 (v1 2.0); on the check print Navy 8.0 (v1 10.9).

## Definitions fixed before scoring

- v1 = shipped `model_cone.json` and `recipes.json`, patch-free (70c9a5e), the bench method (`benchLib.calibratedLin`; off-grid recipes by Monte Carlo at 20000 photons, seed 7), wall face 90 deg, absolute.
- v2 = frozen `v2-takeover-fit/parameters.json` (acceptance of the 1.2 confirmation gap recorded in its README), deterministic solvers, the geometry of the fitted print-1 walls (1.2 mm, cavity, 0.2 mm layers), absolute (no anchor correction), no per-photo nuisance terms.
- Prusa holdout: v2 = `ours_cal_v2` (fitted on the fitting set only, `fit.json`). v1 = the bench's "Ours, uncalibrated" (hex + published TD; reproduces the stored 8.27 / 16.73). The bench's v1 "calibrated" row (stored 5.33 / 12.64, from before the patch removal) is not like for like: it fits extinctions by 4-fold CV on the holdout mixes themselves, so it cannot be predicted before measurement. Against it v2 (7.42) would also fail.
- Pooled = all swatches of the three scored sets (n 136), medians of the pooled dE00 values.

## Band-aids

No remaining band-aid affects a swatch prediction in these sets: the patch is gone in v1, v2 runs with the dark role cleared and no patch, the black-in-colours optimiser rule and the opaque-dark role act in the optimiser and recipe choice, not in `calibratedLin` or the v2 predictions. The muPrior dark floor (L* < 25) is a prediction-side hand rule used by both models on the Prusa holdout only; it was not varied. So there are no with/without columns.

## Not scored

- Translucent black (TK) prints: the TK optics exist only in the TK prints, so neither model is calibrated for them. Not predicted, not scored.
- Plate A': report only; not run in this step (needs the 560-window photo pipeline and a 200000-photon Monte Carlo run; its controls failed, no verdict was ever possible).

## Disclosures

- The model test print is in-sample for both models: v1's shipped optics were fitted to it, and the v2 P3C fit used 32 of its walls (the Y+K and K+W series, CMY, the colour pairs and the W pairs; not the four singles C, M, Y, K). v2's loss there is a loss on data it was fitted on.
- The check print and the Prusa holdout are not clean for the muPrior rule (standing rules). The check print was held out from v1's shipped optics (fitted Dec 3 before, per the bench text) and from the v2 fit.
- The v2 fit was frozen with a confirmation gap of 1.2 (target 1.0), accepted by the lead.
- Geometry of the check print nubs (3 loops, cavity) is assumed equal to print 1, not verified against its 3MF.
- The anchored variants were reported after seeing the main scores only as secondary; they do not enter the rule and do not change its outcome.
