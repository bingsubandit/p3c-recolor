# Noise floor of the coord search on the Dec 13 card (descriptive)

Fit only, 5 seeds per capture set; predictions on the 80 recipes of recipes-v1 at 90 degrees.

## within-set seed spread (all seed pairs of one set)

| set | pairs | median | p90 | rms |
|---|---|---|---|---|
| pairA | 10 | 2.33 | 6.16 | 3.70 |
| pairB | 10 | 3.44 | 9.16 | 5.53 |
| s0056 | 10 | 2.77 | 8.18 | 4.78 |
| s0060 | 10 | 1.98 | 5.69 | 3.33 |
| s0057 | 10 | 2.40 | 8.83 | 4.87 |
| s0059 | 10 | 2.64 | 8.98 | 5.03 |

## between sets (all seed pairs across the two sets) and the split

| comparison | median cross | p90 cross | rms cross | rms seed (mean of the two sets) | seed share of d2 | between-set rms |
|---|---|---|---|---|---|---|
| pairA vs pairB | 3.48 | 8.17 | 4.96 | 4.70 | 0.90 | 1.57 |
| s0056 vs s0057 | 4.50 | 9.14 | 5.75 | 4.83 | 0.70 | 3.13 |
| s0056 vs s0059 | 3.09 | 8.65 | 5.15 | 4.91 | 0.91 | 1.57 |
| s0060 vs s0057 | 3.13 | 7.79 | 4.70 | 4.17 | 0.79 | 2.15 |
| s0060 vs s0059 | 2.77 | 7.98 | 4.65 | 4.27 | 0.84 | 1.84 |

Seed share of d2 = (mean squared seed-pair dE00) / (mean squared cross-set dE00); between-set rms = sqrt(cross d2 - seed d2).
The seed-pair d2 estimates 2w for each set, the cross-pair d2 estimates 2w + b, so the subtraction leaves b.

Source: Actions run 49703160383 (`app/sims/repeat_floor.sim.ts`, fit seeds 11, 112, 213, 314, 415; raw predictions in
`repeat-floor/`), table by `app/sims/repeat_floor_table.mjs`. Predictions are the fitted model on the engine at 20000
photons (not the baked table of step 9, so the cross-set median differs from step 9's 4.0). Reading: for pair A against
pair B the seed spread is about 90 % of the squared disagreement (rms 4.7 of 5.0); the between-set part is about 1.6 rms.
