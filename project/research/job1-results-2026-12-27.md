# Job 1 results, Dec 27 2026: provisional, backing assumed dark

Scored once from `913a9bed` under Amendments 5 to 9 of the [preregistration](../calibration/photo-session-2026-12/preregistration.md), on photos APC_0075 to 0099. **No photo had the registered dark backing; that no light came from behind is assumed, not measured.** If photos in the registered setup are made, they are scored once with the same frozen predictions and rule, and they decide. Nothing in the app changes yet.

Data: [`score-backing-assumed/`](../../data/benchmark/production/eval-2b/score-backing-assumed/) (`job1_score.json`, SHA-256 `b6f00e612bad0d5483a6982b742c9ca65ff5701800e81cfbcd280cf1469352d8`, `analysis*.json`, `secondary.json`, `samecard.json`, `cells.json`, `readings.json`); swatches in the [ledger](../../data/measurements/README.md).

## Choice

**lmmap** is chosen by the registered rule (lowest E; it is the only member of set A). Because it is not `coord`, its benefit figure counts as "used for selection".

Per-recipe error (dE00, mean over the 30 calibrations' sets and seeds), the 24 seeded recipes (primary):

| Method or comparator      | Mean (E) | Median | Worst | Under 5 |
| ------------------------- | -------: | -----: | ----: | ------: |
| lmmap (calibrated)        |     4.73 |   3.77 | 13.09 |   19/24 |
| lmeb (calibrated)         |     6.61 |   4.83 | 19.77 |   13/24 |
| coord (calibrated)        |     7.61 |   6.53 | 22.82 |    7/24 |
| estimate (no calibration) |     7.19 |   6.24 | 20.43 |    5/24 |
| estimate-tdreg            |     7.64 |   6.35 | 18.36 |    4/24 |
| estimate-nofloor          |     8.28 |   6.32 | 29.93 |    4/24 |
| Prusa ColorMix, refitted  |     8.30 |   6.90 | 30.03 |    8/24 |
| Prusa ColorMix            |     8.35 |   6.41 | 29.77 |    7/24 |
| Bambu                     |    12.53 |  11.53 | 42.48 |    1/24 |

All 28 recipes (mean, median, worst, under 5): lmmap 5.07, 3.77, 17.98, 22/28; lmeb 7.12, 4.91, 24.81, 15/28; coord 8.33, 6.84, 27.98, 7/28; estimate 7.81, 6.31, 25.98, 6/28.

Pairwise differences on the 24 (bootstrap 95 %): lmmap minus coord -2.88 (-3.79 to -2.03), lmmap minus lmeb -1.89 (-2.80 to -1.01), lmeb minus coord -0.99 (-1.78 to -0.23). Selection optimism -0.005; lmmap is chosen in 99.99 % of resamples.

- **Benefit bar.** lmmap: B 2.73, lower limit 1.82, bar R 1.77: "earns its cost", **by 0.05**. coord (B -0.56) and lmeb (B 0.91): not shown. Under either older reader (sensitivities, deciding nothing) lmmap is chosen too but **its benefit is not shown** (B 2.72, lower 1.77, R 2.64; and B 2.51, lower 1.58, R 2.13).
- **Release gates** (median of the recipe errors as the gate computes it): lmmap median 3.77 (**median 5 target met**, provisionally), p90 9.29 (limit 8, not met), spread between calibrations 1.77 (limit 1.5, not met). lmeb 4.83, 11.92, 1.23. coord 6.53, 10.05, 1.99.
- **The four app-chosen recipes** (lmmap / estimate): 5.46 / 6.92, 8.30 / 3.84, 7.34 / 5.28, 8.03 / 16.81. The calibrated method is worse than the estimate on two.

## Where lmmap is wrong

Per cell (32 cells), mean dE00: card A 5.77 (median 4.06), card B 4.92 (3.99). It predicts **lighter** than measured in 28 of 32 cells (mean L* +2.7) and more saturated (mean C* +7).

| Cells                      |   n | lmmap | estimate |
| -------------------------- | --: | ----: | -------: |
| with black                 |   7 |  9.41 |    14.45 |
| without black              |  25 |  4.21 |     6.01 |
| with white                 |  17 |  4.37 |     6.12 |
| only cyan, magenta, yellow |  10 |  4.09 |     5.82 |
| two filaments              |  10 |  6.16 |     8.05 |
| three filaments            |  22 |  4.98 |     7.77 |

- Worst: **dark mixes with black**. Yellow 85 % + black 15 % (18.0): predicted a saturated dark yellow, the print is a near-neutral dark greenish (too light, far too saturated, hue towards yellow). Cyan/yellow/black 30/50/20 (13.1) and 35/30/35 (11.3): too light, too coloured; the large hue angles belong to near-neutral colours. Cyan/magenta/black (8.0): too light.
- Then **light greens**: cyan + yellow 35/65 (9.7) and cyan/yellow/white 25/45/30 (8.4) and 30/15/55 (8.3), predicted too light (L* +6 to +10) and too saturated (C* +18 to +19). Cyan/yellow/white 20/35/45 (7.3) the same way.

## Secondary sets

Order lmmap, lmeb, coord in **every** subset that has readings, over the same cells: **robust**. The six photos (five accepted): 4.96, 6.74, 7.64. Paper in daylight (11 accepted): 4.79, 6.66, 7.66. Lying flat (1): 4.95, 6.94, 7.82. Every accepted photo alone: the same order. Low light, stool, wooden floor and held by hand have **no accepted photo**, so they say nothing about the methods.

## Same card, different light

188 patch readings from the 12 accepted photos, each against the combination of the other photos of its card.

- Difference per reading: median 1.40, mean 2.10, largest 13.4 dE00. Per patch (median over its photos): 0.52 to 5.91, middle 1.21. The four worst patches are dark ones with black (5.9, 5.5, 5.2, 4.6).
- By setting: paper in daylight median 1.36 (172 readings; 12 off, 4 hits, 8 misses); lying flat 2.03 (16; 6 off, 0 hits, 6 misses).
- **Did the reader say so?** 18 readings off; **4 hits, 14 misses**. False alarms: none countable (no refused photo has a value). Warnings that cannot be judged: 4 unread cells in accepted photos and the 13 refused photos. Rank correlation of stated error with the difference: 0.18. **The stated errors do not warn of most bad readings.**
- **What goes with the misses** (12 photos, rank correlations, 16 looked at, so a lead and not a finding): share of misses against brightness -0.73 (dimmer photos miss more) and card width in pixels +0.65; median difference against view angle -0.60. Nothing clear for black strip levels, uneven white or sharpness.
- Limits: lamps of another spectrum change colours relative to white, and light from behind differs by setting; neither is a reading fault.

## Why 13 of 25 photos were refused

| Reason                                                                    | Photos                                         |
| ------------------------------------------------------------------------- | ---------------------------------------------- |
| Outline fit in the wrong place (strip edges not found, black/white order) | 0075, 0076, 0091, 0092, 0093, 0096, 0098, 0099 |
| Strips "change along their length" (ends not where the fit put them)      | 0090, 0095, 0097                               |
| No usable white reference                                                 | 0089 (held by hand), 0094 (low light)          |

**0075** is sharp, level and complete: the fault is the detector's, not the photo's. Its best fit sits **one black-to-black period to the left**: the right end lands on the fourth black strip instead of the fifth, the left end outside the picture. So 22 % of the expected edges are missing, the card "reaches past the edge", its ends are not there, and the strips are out of order; the acceptance checks rightly refuse that fit. The search locked onto a shifted copy of the repeating strip pattern. 0096 (a second card stands behind it) also has a fit shifted left; 0076, 0098 and 0099 have fits nowhere near the card's shape. The other causes (0090, 0095, 0097, 0089, 0094) were not traced further.

After this these photos are **opened development data** for the reader and the renderer.

## In the app (added Dec 28; not part of the registered report)

The owner chose lmmap for every set ("Use the new calibration method across the board", [decisions](../decisions.md)). **This report shows it better on one CMYKW print only.** Other sets and cards are not tested, and the form that also takes the black and white strips (used where the colour cells alone do not determine every filament) is unscored. Plan 3A.3 tests it.
