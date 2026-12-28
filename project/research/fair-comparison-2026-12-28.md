# Fair comparison with the other methods, Dec 28 2026

> **Changed Dec 28, after job 1 was scored, before any 3A.3 or sealed-set photo.** Fitted rival variants (b, c, c-mixes) were registered and scored on job 1, then removed by the owner's decision because entering a filament's colour is how those tools are used; the earlier version is commit a714f262. The [registration](fair-comparison-prereg-2026-12-28.md) is as it was.
>
> **Dec 28: Prusa refitted carries no verdict** (marked "not as shipped"): no user has those constants, and the owner's rule is the tool as shipped with a colour typed in. It was scored before this decision; both arms stay in the table, so nothing is hidden. Verdicts: Bambu, Prusa as published, PaintPort, ImageMap.
>
> **The "published" arm here is not the true user flow.** For cyan, magenta and yellow it typed in the FOGRA39 printing-ink stand-ins (`publishedFilaments.ts`), not the filaments' own hexes, because Snapmaker publishes none. Black and white used their published hexes. The measured colour is the closer one.

**On our own print we are ahead of every other method when all get the same calibration card, and tied with Prusa when nobody calibrates.** That is home ground: our prints influenced our model. It does not decide who is better; the neutral tests do (3A.3 and the sealed Bambu set, arms already fixed).

Variants, wording and seeds were [registered](fair-comparison-prereg-2026-12-28.md) and pushed (f4ccd6f8) before the scoring. Rerun: `python3 tools/bench/fair_comparison.py` (under a minute). All numbers: [`results.json`](../../data/benchmark/production/eval-2b/fair-comparison/results.json).

## Job 1, the 24 seeded recipes (dE00)

| Method                                                                            |  Mean | Median |   p90 | Worst | Under 5 | Ours minus it (95 %)     | Ours nearer |
| --------------------------------------------------------------------------------- | ----: | -----: | ----: | ----: | ------: | ------------------------ | ----------: |
| **Published hex typed in; CMY: no published colour; stand-in**                    |       |        |       |       |         |                          |             |
| **Ours (estimate)**                                                               |  7.19 |   6.24 |  8.55 | 20.43 |    5/24 |                          |             |
| Prusa published                                                                   |  8.35 |   6.41 | 12.43 | 29.77 |    7/24 | -1.16 (-2.46 to +0.08)   |       13/24 |
| Prusa refitted on its own set, not as shipped                                     |  8.30 |   6.90 | 11.48 | 30.03 |    8/24 | -1.11 (-2.35 to +0.07)   |       14/24 |
| Bambu                                                                             | 12.53 |  11.53 | 19.68 | 42.48 |    1/24 | -5.34 (-7.79 to -3.12)   |       20/24 |
| PaintPort (Yule-Nielsen 2)                                                        | 12.95 |   9.21 | 24.18 | 40.91 |    0/24 | -5.76 (-8.35 to -3.39)   |       21/24 |
| ImageMap (TD layers)                                                              | 15.38 |  14.28 | 25.43 | 33.56 |    0/24 | -8.19 (-10.81 to -5.73)  |       23/24 |
| **Measured colour of the pure filament typed in** (ours: lmmap, same Dec 13 card) |       |        |       |       |         |                          |             |
| **Ours (lmmap)**                                                                  |  4.73 |   3.77 |  9.29 | 13.09 |   19/24 |                          |             |
| Bambu (a) measured solids                                                         | 14.76 |  11.88 | 22.49 | 44.52 |    1/24 | -10.03 (-13.36 to -6.96) |       24/24 |
| Prusa (a) measured solids                                                         |  8.91 |   6.16 | 16.01 | 31.32 |   10/24 | -4.19 (-6.42 to -2.11)   |       18/24 |
| Prusa refitted (a), not as shipped                                                |  9.38 |   6.53 | 16.40 | 31.68 |    7/24 | -4.66 (-6.87 to -2.58)   |       20/24 |
| PaintPort (a) measured solids                                                     | 15.47 |  11.62 | 24.80 | 42.40 |       0 | all below -5.4           |          24 |
| ImageMap (a) measured solids                                                      | 15.95 |  15.35 | 26.63 | 35.23 |       0 | all below -6.7           |          24 |

Our other calibrated methods: lmeb 6.61, coord 7.61.

**All 28 recipes** (4 are card cells, seen by every calibrated method): the same words everywhere. Estimate 7.81, Prusa 9.34 (-1.54, -3.35 to +0.09), refitted 9.39 (-1.58, -3.37 to +0.01), Bambu 13.16; lmmap 5.07.

**The measured colours do not help them.** Swapping in measured cyan and magenta makes Prusa and Bambu predict mixes too light (job 1 recipes without black: mean dL -1.9 to +5.6 for Prusa, +3.5 to +10.7 for Bambu; the same within the Dec 13 card and its own photos), so the darker stand-in hexes partly cancel the formulas' error. Prusa's change is within noise (+0.57, -0.91 to +2.08), Bambu's is not (+2.23, +0.56 to +4.07). A diagnostic run after scoring.

So the hardest rival is Prusa without calibration; lmmap is ahead of that too (-3.62, -5.60 to -1.75; refitted -3.57, -5.54 to -1.75; added after scoring).

## Older data (from [`results.md`](../../data/benchmark/results.md), median dE00, not rerun)

| Set                         | Home ground of               | Seen before                                                                      | Calibration |     Ours |    Prusa | Prusa refitted | Bambu |
| --------------------------- | ---------------------------- | -------------------------------------------------------------------------------- | ----------- | -------: | -------: | -------------: | ----: |
| Dec 3 check print, 11 mixes | ours                         | influenced our estimate's rules; our calibrated optics were fitted before it     | without     |     7.94 |    11.29 |                | 13.26 |
|                             |                              | ours fitted on our earlier prints, Prusa on one print of ours: not the same data | with        |     3.68 |          |          10.93 |       |
| Prusa's holdout, 97 mixes   | Prusa: same lab, same method | influenced our estimate's rules; not used for Prusa's constants                  | without     | **8.27** | **7.81** |                |  8.49 |
|                             |                              | both by 4-fold cross-validation on the same mixes                                | with        |     5.33 |          |           7.36 |       |

**Where we lose or tie.** Prusa's holdout without calibration: we are behind on the median (8.27 against 7.81) and the mean (9.06 against 8.23). Job 1 without calibration: a tie with Prusa, which gets more recipes under 5 (7 and 8 against our 5).

## Limits

- One print, one filament set, one printer; the backing is assumed dark, so job 1 is provisional. The interval covers the choice of recipes only, not another print, set or photo session.
- lmmap was chosen on job 1 among three methods; the estimated selection optimism is -0.005 dE00, so negligible. The measured-colour arm is post hoc: job 1 was open when it was written.
- The card was designed for our model, not for these formulas. It gives no colour for black and white (they are its references), so all methods keep them fixed.
- Cyan, magenta and yellow have stand-in hexes and no TD; real published values could change every uncalibrated score.
- Walls only; tops are not covered.
- Bambu's mixer is publicly described as trained on Mixbox paint data; whether Bambu tuned it on its own filaments is unknown.
