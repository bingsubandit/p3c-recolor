# lmmap on the Dec 13 card, same design as the coord floor (descriptive, not selection)

Fit only, 5 seeds per capture set; predictions on the 80 recipes of recipes-v1 at 90 degrees.

## within-set seed spread (all seed pairs of one set)

| set | pairs | median | p90 | rms |
|---|---|---|---|---|
| pairA | 10 | 1.52 | 4.02 | 2.34 |
| pairB | 10 | 1.42 | 3.87 | 2.42 |
| s0056 | 10 | 1.79 | 4.64 | 2.82 |
| s0060 | 10 | 1.70 | 3.42 | 2.19 |
| s0057 | 10 | 1.64 | 3.79 | 2.31 |
| s0059 | 10 | 1.67 | 4.22 | 2.55 |

## between sets (all seed pairs across the two sets) and the split

| comparison | median cross | p90 cross | rms cross | rms seed (mean of the two sets) | seed share of d2 | between-set rms |
|---|---|---|---|---|---|---|
| pairA vs pairB | 1.96 | 3.95 | 2.63 | 2.38 | 0.82 | 1.12 |
| s0056 vs s0057 | 3.53 | 6.46 | 4.21 | 2.58 | 0.38 | 3.32 |
| s0056 vs s0059 | 2.69 | 5.63 | 3.71 | 2.69 | 0.53 | 2.55 |
| s0060 vs s0057 | 2.44 | 4.74 | 3.08 | 2.25 | 0.53 | 2.10 |
| s0060 vs s0059 | 1.80 | 3.82 | 2.46 | 2.38 | 0.94 | 0.61 |

Seed share of d2 = (mean squared seed-pair dE00) / (mean squared cross-set dE00); between-set rms = sqrt(cross d2 - seed d2).
The seed-pair d2 estimates 2w for each set, the cross-pair d2 estimates 2w + b, so the subtraction leaves b.

Source: Actions run 49707109633, same sim and seeds as the coord floor. Descriptive only: the Dec 13 card is opened
development data, `lmmap` was not selected (criteria failed, `project/research/lmmap-predeclaration-2026-12.md`).
