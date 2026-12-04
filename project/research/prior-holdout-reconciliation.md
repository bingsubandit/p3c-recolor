# Why the prior scored 8.57 on the Prusa holdout instead of 6.8–7.1

_P3C Recolor research note, 2026-12-03. Scripts and raw logs: `research/prior-holdout-reconciliation-scripts/`. The harness `px.py` (C port of the app's forward model, `mcc.c`) reproduces the bench's holdout uncal row exactly (8.57 / 18.60 / 10.04) before any factor is changed. The app code was not changed. Fix: commit `6e32af6` (bench only)._

## 1. Short answer

The research's 6.8–7.1 and the bench's 8.57 differ in three ways. The missing TDs are not one of them. In order of size:

1. **Albedo inversion noise (bench side, about 0.7–1.0).** The bench inverted albedo at 1000 photons and predicted at 2000. Every call reuses seed 7 + c, so the Monte Carlo error is the _same_ for every filament and every row. The 1000-photon inversion leaves solo walls about 11 % too bright (solo ΔE00 3.3 against an independent 400 000-photon check). That error does not average out of the median. The research used a precomputed table at 8000 photons, which is far less biased.
2. **Prusa geometry and normalisation (research side, about 0.8–1.1).** The research scored Prusa's swatches with a model that the app and the bench do not use: whole-layer stacks with period = (ratio denominator) × 0.15 mm, targets at 0.85 × lin(hex), and predictions divided by 0.85. With accurate inversion, the 0.85 scaling alone is −0.6, the stack alone is −0.2, and together they are −0.9. Filament order adds nothing. **The research's figure came from a model the app does not use for these swatches.**
3. **Seed luck (about ±1).** At 2000 photons the holdout median is a single draw: 8.46 to 11.13 across prediction seeds 3/5/7/11/13. The legacy 14/TD rule's 7.93 was a lucky draw too. With accurate inversion, legacy scores 9.34 and the prior scores 7.55 (same seed).

The missing TDs (6 of 15 holdout filaments) contribute **0** to the gap, because the research used the same TD table. Removing all TDs costs only +0.1 on the median, but +1.5 on p90 and +0.7 on the mean.

## 2. Per-factor breakdown (Prusa holdout, 97 mixes, prior rule, median / p90 / mean ΔE00)

"Accurate inversion" means bisection at 100 000 photons with 18 iterations. Predictions use 20 000 photons unless stated. Diagnosis only: none of these numbers were used to choose the fix.

| #     | Configuration                                                   | seed 7                                                              | seed 11                 |
| ----- | --------------------------------------------------------------- | ------------------------------------------------------------------- | ----------------------- |
| A     | Bench as shipped (2000 eval / 1000 inv, app geometry, absolute) | **8.57** / 18.60 / 10.04                                            | 9.73 / 16.27 / 10.17    |
| A′    | A, other prediction seeds 3 / 5 / 13                            | 11.13 / 9.34 / 8.46                                                 |                         |
| B     | A + 20 000 eval photons                                         | 8.41 / 16.60 / 9.27                                                 |                         |
| C     | 20 000 eval / 8000 inv                                          | 8.21 / 16.98 / 9.42                                                 | 8.93 / 16.98 / 9.33     |
| D     | 20 000 eval / accurate inversion                                | **7.55** / 16.68 / 8.78                                             | **8.23** / 15.83 / 8.70 |
| D+tab | 20 000 eval / research's table inversion, bench geometry        | 7.64 / 16.56 / 8.83                                                 | 8.13 / 16.13 / 8.74     |
| E     | D + layer-stack geometry (period = denom × 0.15 mm)             | 7.33 / 15.71 / 8.38                                                 |                         |
| F     | D + 0.85 white scaling (target × 0.85, prediction / 0.85)       | 6.95 / 16.31 / 8.48                                                 |                         |
| G     | D + filament order as in research (singles first)               | 7.71 / 16.23 / 8.66 (+0.16: noise level)                            |                         |
| H     | D + stack + 0.85                                                | 6.66 / 15.84 / 8.20 (the whole geometry effect; order adds nothing) |                         |
| I     | D + research geometry (stack + 0.85 + order)                    | **6.66** / 15.92 / 8.32                                             | **6.80** / 15.69 / 8.20 |
| I+tab | research geometry + table inversion (the research's own path)   | 6.87 / 15.29 / 8.31                                                 | 7.10 / 15.38 / 8.16     |
| J     | D with no TDs at all                                            | 7.65 / 18.14 / 9.52                                                 |                         |
| K     | Legacy 14/TD (no TD), accurate inversion, bench geometry        | 9.34 / 18.14 / 9.78                                                 |                         |
| K′    | Legacy, 20 000 / 8000, bench geometry                           | 8.86 / 19.54 / 10.47                                                | 9.17 / 18.96 / 10.32    |

- **I+tab reproduces the research's 6.84 / 7.12** (`sd_A.log`). I uses an accurate bisection instead of the table and gives the same answer. So the research's number is right for the research's model.
- **Order** (A at 50k/20k: 8.59 → 8.42 for seed 7; 7.91 → 7.91 for seed 11) is about −0.1. Filament order sets the stacking order, because the lowest slot goes at the bottom.
- **Angle 90.** Both sides use 90, so it contributes nothing to the gap. Prusa measured flat-printed swatches with a colorimeter, and 90° (a wall face) is the bench's assumption. It was not varied here.

## 3. The fix (decided on Prusa's fitting set only)

Every decision below used only Prusa's fitting set (121 mixes, 24 filament prints): the filaments for the inversion check, and its mixes for the photon spread. No holdout or ledger number was looked at to choose.

- **Inversion photons.** I measured solo-wall reproduction error on the fitting-set filaments. Each filament was inverted at N photons, seed 7 + c, 14 iterations, then checked at 400 000 photons with an independent seed.

  | Inversion photons | Solo ΔE00, median | Solo ΔE00, max | Reflectance bias |
  | ----------------- | ----------------- | -------------- | ---------------- |
  | 1000              | 3.25              | 8.86           | +11.3 %          |
  | 8000              | 2.04              | 4.01           | +2.6 %           |
  | 30 000            | 0.83              | 2.38           | +2.1 %           |
  | 100 000           | 0.85              | 2.32           | +0.6 %           |

  The error reaches its floor at 30 000, so the bench now uses **`uncalInvPhotons = 30000`**.

- **Prediction photons.** Fitting-set median, prior rule, bench geometry:

  - 2000 / 1000, seeds 3 / 5 / 7 / 11 / 13: 7.19 / 7.68 / 6.38 / 7.03 / 7.01. Spread 1.3, mean 7.06.
  - 20 000 / 8000, seeds 3 / 5 / 7 / 11: 5.75 / 5.84 / 6.39 / 6.27. Spread 0.6.
  - 20 000 / accurate inversion, seeds 7 / 11: 5.77 / 5.40.

  The bench now uses **`uncalPhotons = 20000`**. Matching inversion and prediction photons, as the app's `modelSteps` does, also helps (2000 matched: 5.95 / 6.42; 8000: 6.29 / 5.77; 20 000: 5.75). But accurate inversion is the more physical estimator.

- **Not adopted: the 0.85 scaling and the layer stack.** On the fitting set, the 0.85 scaling gives 5.94 / 6.21 at 20 000 / 8000, against 5.75–6.39 without it. The stack gives 5.59 / 6.07. Research geometry gives 5.52 / 5.40, and the prior's constants were fitted in that geometry, so it is in-sample there. None of these is a clear gain on the fitting set. Physically:
  - Prusa's hexes are its _measured_ absolute colours, so inverting to 0.85 × hex makes every filament darker than it was measured. That is not principled.
  - Prusa's real layer height is not published, so the stack period would be a tuned constant.
  - Only the holdout favours the 0.85 scaling and the stack, and it cannot be used to choose.
- **TD.** No change. The missing TDs are genuinely unpublished.

The bench change is in `app/scripts/bench_ours.ts` and `tools/bench.py`, as separate `uncalPhotons` and `uncalInvPhotons` settings. The calibrated rows and the ledger rows are untouched and come out identical. The predict task also skips the duplicate no-patch simulation when a recipe has no dark filament, which gives identical output. The fast bench took 567 s on a heavily loaded machine (load around 12), against 286 s before.

## 4. Final bench (test sets, scored once, as they came out)

| Set                                   | Uncalibrated, before | **Uncalibrated, after**                  | Prusa ColorMix           | Calibrated (unchanged) |
| ------------------------------------- | -------------------- | ---------------------------------------- | ------------------------ | ---------------------- |
| Prusa holdout (97)                    | 8.57 / 18.60         | **8.03 / 16.62** (mean 9.07)             | 7.81 / 15.35             | 5.91 / 15.13           |
| Prusa fitting set (121, decision set) | 6.38 / 15.19         | **6.25 / 14.04** (no patch 5.78 / 13.38) | 6.75 / 13.91 (in-sample) | 6.68 / 12.90           |

The ledger rows are unchanged: check print 5.71 / 8.66, model test print 7.43 / 10.10. **On the holdout, the uncalibrated prior still loses to Prusa ColorMix (8.03 vs 7.81).** Seed spread on the fitting set at these settings is about ±0.3.

## 5. Which of the original research's choices used the test sets

By the honest-evaluation rule (docs/goals.md), the Prusa holdout, the check print and the model test print can no longer be called held out _for the prior_:

- **Dark floor (L* < 25 → μ ≥ 14/TD).** This was added after the winning rule failed on the **model test print** (Y+K median 15.4) and was then validated there. It was chosen on a test set.
- **Rejecting the hex→TD regression.** It improved the fitting set and the holdout, but it was rejected because the **check print** went to 18.4. That was chosen on a test set.
- **Choosing the rule family.** Section 4 of the research shows every candidate's holdout and check-print scores next to its fitting-set score. The verdicts cite them: γ-per-channel "worse" on the check print at 12–15, TD-diffusion "unstable", and the log-linear (L*, C*) form rejected for "no transfer" (holdout 8.8). The family's _constants_ were fitted on the fitting set only. The _choice of family_ among the candidates used the holdout and the check print.
- **Also influenced by test sets.**
  - Default-TD comparisons (1.0 / 4.0) were judged by check-print sensitivity.
  - A reverse fit was done _on_ the holdout as a sanity check.
  - Per-filament oracles were fitted on the holdout.
  - The PFclean variant was motivated by which names overlap with the holdout.
  - The 0.15 mm layer height was "not tuned", but its sensitivity was checked on the test sets.
- **Not test-chosen.** The fitted constants (3.06, −0.4, −0.375, TD_ref 2.5) came from the fitting set. The clear guard (TD > 10) is unvalidated.

## 6. What remains

- Choosing the Prusa geometry properly (layer stack with a known layer height, how the swatch is viewed, angle) would need Prusa's print settings. Any refit of the prior's constants in the bench's geometry should use filament-level CV inside the fitting set.
- The app's own `modelSteps` inverts at 3000 photons, with prediction at the bake's photons and the same seed. Matching them cancels part of the bias, but solo-wall bias at 3000 is still several percent. A higher-photon inversion in the app is cheap: it runs once per set. It was not changed here, because it would move the ledger rows. It should be decided on the fitting set in its own change.
