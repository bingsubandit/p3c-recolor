# User-calibration fit search: candidates and selection rule (pre-declared, Dec 13 2026)

Approved by Maia on Dec 13. Written and committed before any candidate is run.

## Problem

The user fit (`app/src/lib/lightmodel/calibrate.ts`, `fitCore`) starts from the hex+TD pre-calibration prior and searches
log mu_t per filament and channel (15 numbers for five filaments); the albedo is re-inverted from the solo wall by
Illinois root finding at every trial. The Q4 synthetic test (`app/sims/enginefit/e5.sim.ts`, report S4) shows the
present coordinate search (2 rounds of multiplicative steps) stops 2.5-6 dE00 from a 9-10 dE00 start; from a x1.25
start it reaches about 1 dE00. The error is the search, not noise.

## Candidates (option `search` of `FitOptions`)

- `coord`: the present search (control, unchanged).
- `lm`: Levenberg-Marquardt in log mu_t on the residual vector (dE00-weighted Lab differences, so that the squared
  norm is the sum of squared dE00), forward-difference Jacobian (step 0.1 in log mu_t) under common random numbers,
  Nielsen's damping update, box bounds mu_t0 x [1/32, 32] by projection with an active set, and sample size growth:
  3 rounds with photons planned for a target of 4, 2 and 1 times the leverage target; at most 6 iterations per round.
  References: Marquardt 1963; Nielsen 1999; Nocedal & Wright 2006 ch. 10; Kleywegt et al. 2002 (SAA); Pasupathy 2010.
- `multistart`: the coordinate search (2 rounds) from three starts, mu_t x {1, 2, 1/2} of the prior (a factor 2 is the
  spread of TD-based extinction estimates), then a confirmation: the three finalists are re-scored at 4x the planned
  photons with a new seed and the lowest objective is kept.
- `cmaes`: (mu/mu_w, lambda)-CMA-ES on log mu_t (Hansen 2016, arXiv:1604.00772), default strategy parameters,
  sigma0 = 0.5, same box bounds, 400 objective evaluations, photons planned at the middle target; then the usual
  final albedo polish.

No new model parameters. Search constants above are fixed here and not tuned on Q4. A correctness bug found while
running may be fixed and is then reported as such.

## Test and selection rule

Q4 only (`e5.sim.ts`): start = prior, photo noise 1.3 dE00, 5 fit seeds x 3 noise realisations; control: start x1.25,
no photo noise. Rule: choose the candidate with the lowest median fit-to-truth dE00 under prior start plus photo noise,
subject to a single-thread fit time of at most 90 s (the fit runs in one worker; GitHub runner time is scaled to the
4-core dev box by the baseline's own time). If no candidate beats `coord` on that median, nothing changes (stop). The
choice is also stopped if the time is above 3 min, or if a locked set gets worse (Prusa holdout 4-fold CV, check print
(paper), model test print (in-sample)), each scored once with old against new through the user-fit path
(`app/sims/enginefit/locked.sim.ts`).

## Addendum before the Q4 run (same day, after a no-photo-noise smoke run of `lm` and `cmaes` from the prior)

The smoke run (prior start, no photo noise, 1 seed; not part of the selection) showed `lm` at 3 x 6 iterations costing
about 3x the coordinate search's kernel steps, so a cheaper variant is declared now as a further candidate before the
Q4 run: `lmfast` = `lm` with 2 rounds (photon targets 2 and 1 x the leverage target) and at most 4 iterations per
round. `cmaes` ran far above the time limit in the smoke run; it stays a candidate and its time is reported as measured.
Q4 is run per realisation (3 jobs per candidate, 5 fit seeds each) and pooled afterwards.

## Results (Dec 13; Actions runs 49081732427 Q4, 49086080042 locked sets)

Q4, prior start + 1.3 dE00 photo noise, 5 fit seeds x 3 realisations (n = 15 fits), fit-to-truth dE00 median / p90,
fit-to-fit median, time per fit on the Actions runner (coord 63 s there against 54 s on the dev box, factor 0.86):

| search       | fit-to-truth                                                             | fit-to-fit | runner s (dev-box s) | x1.25 control, truth |
| ------------ | ------------------------------------------------------------------------ | ---------- | -------------------- | -------------------- |
| coord        | 4.47 / 9.55                                                              | 3.31       | 63 (54)              | 0.97                 |
| lm (3x6)     | 1.52 / 3.10                                                              | 1.44       | 121 (104)            | 0.82                 |
| lmfast (2x4) | 1.88 / 3.34                                                              | 1.24       | 81 (69)              | 0.74                 |
| multistart   | 2.50 / 5.12                                                              | 1.94       | 123 (106); x125 209  | 1.20                 |
| cmaes        | not finished: more than 50 min for 5 fits (over 10 min per fit); stopped |            |                      |                      |

Rule: lowest median within 90 s gives `lmfast` (lm is at 104 s, multistart at 106 s, cmaes far over).

Locked sets, user-fit path, engine prediction, old = coord, new = lmfast (each scored once):

| set                               | coord median / p90 | lmfast median / p90 |
| --------------------------------- | ------------------ | ------------------- |
| check print (11 mixes)            | 9.69 / 13.44       | 5.69 / 9.18         |
| check print, paper normalisation  | 10.25 / 12.86      | 5.51 / 10.39        |
| model test print (28, in-sample)  | 5.10 / 9.64        | 3.60 / 7.60         |
| quick-black (6, partly in-sample) | 12.48 / 18.74      | 11.92 / 17.11       |
| Prusa holdout, 4-fold CV (97)     | 4.12 / 8.81        | 5.40 / 10.15        |

The Prusa holdout got worse (mean 5.14 to 5.98), which is a stop condition of the step: the default stays `coord`.
Open question for the lead: the 15-filament Prusa fit has 121 x 3/4 observations over 45 parameters and a legacy start;
LM fits the training data more tightly there (fits also took 100-180 s). Not investigated further, no tuning on this set.
