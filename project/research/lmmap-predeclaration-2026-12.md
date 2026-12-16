# lm-map: pre-declaration (Dec 16 2026)

Written and committed before any selection run. It reopens the Dec 13 decision of `fit-search-selection-2026-12.md`
(which stopped at `lmfast` because the Prusa holdout got worse) under this new declaration, by lead decision of Dec 16.
Motivation and the ranked causes: `repeatability-diagnosis-2026-12.md`.

## Candidate

`search: 'lmmap'` in `app/src/lib/lightmodel/calibrate.ts`: the `lm` search as selected on Dec 13 (log mu_t, dE00-weighted
Lab residuals, forward differences 0.1 under common random numbers, Nielsen damping, box mu_t0 x [1/32, 32], 2 rounds of
at most 4 iterations, photons planned for 2x and 1x the leverage target) with prior rows `(theta - theta0) / sigma_p` on
every ln mu_t appended to the residual vector and the Jacobian (MAP, Tikhonov; Nocedal & Wright 2006 ch. 10). theta0 is
the starting estimate, fixed over the rounds. sigma_p = ln 2 (a factor 2, the spread of TD-based extinction estimates;
coverage write-up D-a), a stated assumption until an empirical-Bayes value exists. No constant is tuned. The data rows
are in dE00 units, so one dE00 of residual weighs as one sigma_p of parameter distance; this is the declared scaling.
The albedo is re-inverted from the pure observation exactly as in `lm`; no other change.

## Data allowed for selection

Synthetic data (the Q4 test of `app/sims/enginefit/e5.sim.ts`) and the Prusa fitting set (`locked.json`, `prusa-fitting`).
The Dec 13 card is opened development data and is never used for selection.

## Runs

- Synthetic (Q4): `SEARCH=lmmap START=prior PHOTO=1.3 PHOTO_REAL=1 SEEDS=5`, `REAL0` = 0, 1, 2 (3 noise realisations,
  fit seeds 11 + 101 s for s = 0..4; n = 15 fits), planned photons (no fixed photon count), `ENGINE=1`, evaluation at
  30000 photons on every 48th recipe of the historical table: exactly the setting that gave the Dec 13 table.
- Prusa fitting set: `ARM=new SET=prusa-fitting FOLD` = 0..3 (the benchmark's 4-fold CV by filament), `SEARCH=lmmap`, and
  for the paired reference the same with `SEARCH=coord`. Predictions at 20000 photons, seed 7.

## Acceptance criteria (all must pass)

1. Synthetic fit-to-truth median dE00 (prior start, 1.3 dE00 photo noise) at most 1.88 (the `lmfast` value, Dec 13).
2. Seed-to-seed spread, the fit-to-fit median dE00 of the same table, at most 1.0.
3. Prusa fitting set, 4-fold CV by filament, pooled median dE00 not worse than coord's 4.12 (the number given in the
   brief). `coord` is run on the same set as a paired reference and reported; if it differs from 4.12 the number is
   reported next to it (4.12 was measured on the holdout, not on the fitting set, and is kept as declared).

If all three pass: `lmmap` becomes the default, and the locked sets are scored once through the user-fit path
(`locked.sim.ts`, default search): Prusa holdout (4-fold CV), check print, model test print; reported as they come out.
The step 9 repeatability is rerun as a descriptive check (the diagnosis predicts about 1.4 median). If any criterion
fails, nothing is tuned and rerun: the failure is reported and the default stays `coord`.

## Also declared

Unit tests for `lmmap` (parameter recovery as for `lm`; a very tight prior keeps the start, the default prior does not).
