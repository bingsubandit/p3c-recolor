# Fair comparison with the other methods, Dec 28 2026

**On our own print we are ahead of every other method when all get the same calibration card, and tied with Prusa when nobody calibrates.** That is home ground: our prints influenced our model. It does not decide who is better; the neutral tests do (3A.3 and the sealed Bambu set, arms already fixed).

Variants, wording and seeds were [registered](fair-comparison-prereg-2026-12-28.md) and pushed (f4ccd6f8) before the scoring. Rerun: `python3 tools/bench/fair_comparison.py` (under a minute). All numbers: [`results.json`](../../data/benchmark/production/eval-2b/fair-comparison/results.json).

## Job 1, the 24 seeded recipes (dE00)

| Method                                            |                Mean |              Median |                 p90 |               Worst | Under 5 | Ours minus it (95 %)     | Ours nearer |
| ------------------------------------------------- | ------------------: | ------------------: | ------------------: | ------------------: | ------: | ------------------------ | ----------: |
| **Without calibration**                           |                     |                     |                     |                     |         |                          |             |
| **Ours (estimate)**                               |                7.19 |                6.24 |                8.55 |               20.43 |    5/24 |                          |             |
| Prusa refitted on its own set                     |                8.30 |                6.90 |               11.48 |               30.03 |    8/24 | -1.11 (-2.35 to +0.07)   |       14/24 |
| Prusa published                                   |                8.35 |                6.41 |               12.43 |               29.77 |    7/24 | -1.16 (-2.46 to +0.08)   |       13/24 |
| Bambu                                             |               12.53 |               11.53 |               19.68 |               42.48 |    1/24 | -5.34 (-7.79 to -3.12)   |       20/24 |
| PaintPort (Yule-Nielsen 2)                        |               12.95 |                9.21 |               24.18 |               40.91 |    0/24 | -5.76 (-8.35 to -3.39)   |       21/24 |
| ImageMap (TD layers)                              |               15.38 |               14.28 |               25.43 |               33.56 |    0/24 | -8.19 (-10.81 to -5.73)  |       23/24 |
| **With the same Dec 13 card**                     |                     |                     |                     |                     |         |                          |             |
| **Ours (lmmap)**                                  |                4.73 |                3.77 |                9.29 |               13.09 |   19/24 |                          |             |
| Bambu (a) measured solids                         |               14.76 |               11.88 |               22.49 |               44.52 |    1/24 | -10.03 (-13.36 to -6.96) |       24/24 |
| Bambu (c) free colours                            |                8.63 |                6.31 |               17.29 |               26.90 |    5/24 | -3.90 (-5.96 to -2.03)   |       20/24 |
| Bambu (c-mixes)                                   |               11.75 |               10.57 |               18.27 |               22.58 |    1/24 | -7.03 (-8.59 to -5.66)   |       24/24 |
| Prusa (a) measured solids                         |                8.91 |                6.16 |               16.01 |               31.32 |   10/24 | -4.19 (-6.42 to -2.11)   |       18/24 |
| Prusa (b) and constants refitted, published start |               10.56 |                9.47 |               17.05 |               18.77 |    3/24 | -5.84 (-8.32 to -3.30)   |       18/24 |
| Prusa (b), fitting-set start                      |               10.49 |                9.54 |               16.99 |               18.70 |    3/24 | -5.76 (-8.24 to -3.20)   |       18/24 |
| Prusa (c) free colours                            |                9.14 |                7.91 |               16.34 |               21.69 |    2/24 | -4.41 (-5.86 to -3.06)   |       21/24 |
| Prusa (c-mixes)                                   |               12.16 |               10.63 |               20.65 |               23.42 |    1/24 | -7.43 (-9.51 to -5.52)   |       22/24 |
| Prusa refitted (a)                                |                9.38 |                6.53 |               16.40 |               31.68 |    7/24 | -4.66 (-6.87 to -2.58)   |       20/24 |
| Prusa refitted (c)                                |                9.19 |                8.28 |               15.90 |               22.05 |    2/24 | -4.46 (-5.89 to -3.09)   |       20/24 |
| Prusa refitted (c-mixes)                          |               12.05 |               10.93 |               20.53 |               23.53 |    1/24 | -7.32 (-9.43 to -5.39)   |       22/24 |
| PaintPort (a), (c), (c-mixes)                     | 15.47, 12.17, 14.81 | 11.62, 12.25, 14.92 | 24.80, 21.29, 21.20 | 42.40, 24.96, 25.82 | 0, 3, 0 | all below -5.4           |  24, 23, 24 |
| ImageMap (a), (c), (c-mixes)                      | 15.95, 13.10, 15.89 | 15.35, 14.10, 16.42 | 26.63, 17.57, 22.74 | 35.23, 23.23, 27.28 | 0, 0, 0 | all below -6.7           |  24, 24, 24 |

Leave-one-out on the card chose the published start for Prusa (b), in both pairs. Our other calibrated methods: lmeb 6.61, coord 7.61.

**All 28 recipes** (4 are card cells, seen by every calibrated method): the same words everywhere. Estimate 7.81, Prusa 9.34 (-1.54, -3.35 to +0.09), refitted 9.39 (-1.58, -3.37 to +0.01), Bambu 13.16; lmmap 5.07, the nearest calibrated rival Bambu (c) 9.01 (-3.94, -5.73 to -2.28).

**The card does not clearly help Prusa.** Its mean is higher in every variant than without the card, though for (a), (b) and (c) within the noise; with measured solids 10 instead of 7 recipes come under 5. Bambu gains clearly with free colours (-3.90, -6.00 to -1.78). A likely reason, not tested: 6 of the card's 13 mixes hold black, against 4 of the 24, and Prusa's error is largest there, so the fit bends the rest to black. Prusa (b) improves the four dark recipes from 17.2 to 7.9 and worsens the other 20 from 6.6 to 11.1. So the hardest rival is Prusa without calibration; lmmap is ahead of that too (-3.62, -5.60 to -1.75; refitted -3.57, -5.54 to -1.75). This paragraph's comparisons were added after the scoring.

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
- lmmap was chosen on job 1 among three methods; the estimated selection optimism is -0.005 dE00, so negligible. The other methods' variants are post hoc: job 1 was open when they were written.
- The card was designed for our model, not for these formulas. It gives no colour for black and white (they are its references), so all methods keep them fixed.
- Cyan, magenta and yellow have stand-in hexes and no TD; real published values could change every uncalibrated score.
- Walls only; tops are not covered.
- Bambu's mixer is publicly described as trained on Mixbox paint data; whether Bambu tuned it on its own filaments is unknown.
