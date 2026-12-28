# Where Prusa's formula is nearer than our model, Dec 28 2026

**Both. How often Prusa is nearer is what chance gives. But cyan + yellow without magenta is a real weakness of ours.** It shows again, more strongly, in the estimate on Prusa's instrument-measured mixes. Prusa's own error there is really about 8, not the 4.9 of job 1: its stand-in hexes helped it. Nothing should be copied from Prusa and nothing changed now; one card question is worth a simulation.

**Diagnosis on opened data.** Job 1 can no longer test any change that comes out of this. No locked holdout, sealed file, set N or photo was opened. The older phone-photo prints were not rescored: their recorded rows in [`results.md`](../../data/benchmark/results.md) are cited. No product code changed. The groups were chosen after job 1 was seen; the fitting set is the independent check.

## 1. Pattern or chance?

Job 1, 24 recipes, mean dE00. "By chance": Prusa's errors dealt to random recipes, 95 % range. "Corrected": permutation p over all 12 groups looked at.

| Against Prusa as published | Prusa nearer | By chance      |
| -------------------------- | -----------: | -------------- |
| lmmap (calibrated)         |      6 of 24 | 5.8 (4 to 8)   |
| estimate                   |     11 of 24 | 10.9 (8 to 13) |

| Group (n)                       | lmmap | estimate | Prusa | lmmap minus Prusa (95 %) | Corrected p, lmmap / estimate |
| ------------------------------- | ----: | -------: | ----: | ------------------------ | ----------------------------- |
| cyan + yellow, also + white (2) |   9.0 |      7.5 |   4.9 | +4.1 (both worse)        | 0.18 / 0.60                   |
| yellow + white (2)              |   4.3 |      4.0 |   3.3 | +0.9 (both worse)        | 0.83 / 1.00                   |
| cyan + magenta + white (6)      |   3.0 |      6.6 |   6.4 | -3.4 (-5.7 to -1.0)      | 1.00 / 0.94                   |
| any white, no black (11)        |   3.8 |      6.2 |   5.3 | -1.5 (-3.5 to +0.6)      | 0.40 / 0.03                   |
| cyan + magenta + yellow (5)     |   3.3 |      5.3 |   8.0 | -4.7 (-6.9 to -2.6)      | 1.00 / 0.93                   |
| with black (4)                  |   8.6 |     12.9 |  17.2 | -8.6 (-14.4 to -2.0)     | 0.24 / 0.31                   |

- Corrected p asks whether a group differs from the other recipes, not whether Prusa is better in it. White mixes: the estimate's lead is smaller there than elsewhere (0.03), but Prusa is not shown to be better (+0.87, -0.39 to +2.02).
- Job 1 alone does not prove the cyan + yellow group (two recipes).
- **Signed errors** (lightness / chroma). Cyan + yellow: lmmap +9 / +18, estimate +7 / +10, Prusa +4 / +12. **Every** hex method is too light there (Bambu +14, PaintPort +12, ImageMap +12). In cyan or magenta with white, the estimate is 5 to 8 too dark and Prusa mostly 5 to 9, lmmap within 1.
- Layer sequence cannot be separated from the filaments: the slot order is fixed (the sublayer order is a closed question).

## 2. Does it repeat?

| Cyan + yellow, no magenta or black               | Quality                         | Estimate                | Calibrated, mix not fitted |        Prusa |
| ------------------------------------------------ | ------------------------------- | ----------------------- | -------------------------- | -----------: |
| Prusa's fitting set (4 mixes, one filament pair) | instrument; Prusa's home ground | **14.2**, all too light | 5.7                        |          7.7 |
| Plate v3 set D (1)                               | RAW, print failed its controls  | 5.2, too dark           | 2.4 (lmmap)                |          8.2 |
| Dec 2 check print (2)                            | phone-processed                 | 2.4 and 10.0, too dark  | 4.0 and 3.0 (older fit)    | 4.5 and 35.4 |
| Dec 1 model test (3)                             | phone-processed                 | 2.3 to 11.7, too dark   | (fitted on it)             |  4.3 to 31.3 |

- On the fitting set the cyan + yellow excess of the estimate over Prusa is +6.5 (0.0 to +12.5), corrected p below 0.001 over 8 groups; it is worse on 3 of 4. The 4 mixes share one cyan and one yellow, so this is one more filament pair, not four.
- Our own older prints do **not** repeat it. They are phone-processed or failed their controls: cyan 35 % + yellow 65 % reads 6.6 L\* lighter on the check print than on job 1, more than the 2.4 of cyan + magenta 40/60. So: confirmed by the instrument, contradicted by weaker readings.
- The **white-mix disadvantage does not repeat**: fitting set, 29 mixes with white and no black, estimate 5.5, Prusa 5.9 (-0.5, -1.9 to +0.9). Too dark in magenta or red with white does repeat there (about 6 L\*), for Prusa as well.
- Fitting set overall (121): estimate 6.2, calibrated 6.3 (4-fold), Prusa 7.6. Prusa is nearer than the estimate in 40, by chance 50 (43 to 56).

## 3. Cause of the cyan + yellow error

| Cause tested                                     | Effect                                                                                                                                                                                                                                                                                                        | Verdict                                      |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Where it sits                                    | lmmap's red is right within 3 to 13 %, green 42 to 52 % too bright; blue misses are mostly the clipped yellow                                                                                                                                                                                                 | the green channel makes the lightness error  |
| Clipped yellow                                   | not retested. Six refits (Dec 28, [evidence index](../evidence-index.md), line 8) with yellow's blue chosen on the card: greens 7.1 to 7.6, no better                                                                                                                                                         | no (it does explain yellow + black)          |
| Green readings out of range on job 1             | none: every channel of both recipes is above its own black in all 6 photos. Channels below black occur only in dark mixes with black, none at the 1e-5 floor                                                                                                                                                  | no                                           |
| Measurement noise                                | the two cells differ between photos by 0.6 and 1.0 (median)                                                                                                                                                                                                                                                   | no                                           |
| Print and photo session                          | the four repeated card cells read up to 17 % darker in green on job 1 than on the Dec 13 card (one pair 5 % lighter)                                                                                                                                                                                          | a part, size uncertain                       |
| Optics from the card                             | the card has no cyan + yellow, but also no cyan + magenta or magenta + yellow, and lmmap is good there (3.6, 3.8). Green channel, solids matched exactly, every strength of C, M, Y on a grid: all fits about as good as the best leave the green 40 to 60 % too bright; **no** setting gets below about 20 % | not only a choice of cells                   |
| Solid yellow read too bright (light from behind) | with the solid 20 % darker in green, yellow + white is nearly right, cyan + yellow still 30 to 43 % too bright                                                                                                                                                                                                | a possible part                              |
| Three channels instead of a spectrum             | closed; what is known: 12 simulated filament sets, greens +0.7 L\*, -3.5 C\* (cost 1.5, up to 5.2 in one set)                                                                                                                                                                                                 | direction of chroma is wrong, size too small |

**On the fitting set the cause is different and clear**: the strengths. With both solids and the six white mixes matched, the green of cyan + yellow can still come out anywhere from 21 % too dark to 32 % too bright. Adding the one 50/50 cyan + yellow cell fixes it: the other three come within 5 %, with cyan strong and yellow weak (two of the other cells, tried instead, leave up to 15 %). The estimate assumes a strongly scattering yellow, because its rule follows the brightest channel.

**Confidence.** That it is a systematic error of ours: high for the estimate, moderate for lmmap (one print, two cells, both in the 15th position of their cards). Wrong relative strengths in the estimate: high for that one pair. For lmmap no single cause was found: session, yellow solid and strengths each carry a part, and part stays unexplained.

## 4. What does Prusa's formula do?

One thing: a fixed lowering of lightness for every mix, larger when the filaments differ in lightness, fitted on its own set. Switched off on job 1:

|                            | Cyan + yellow | One or two of C, M + white | All 24 |
| -------------------------- | ------------: | -------------------------: | -----: |
| as published               |           4.9 |                        6.0 |    8.4 |
| without the lightness term |           8.9 |                        3.8 |    9.8 |

So it stands in for a real darkening, and pays for it where there is none. The hue term does nothing here. The rest is luck: with the **measured** colours of our solids Prusa has 8.2 on cyan + yellow, as on its own set (7.7), against lmmap's 9.0. The 4.9 needs the stand-in hexes.

## 5. Recommendation

1. **Change nothing in the model or the estimate now.** Do not add a darkening term: it is Prusa's trade, and it would be fitted to two cells.
2. **List cyan + yellow as a known limit** (already in step 2.5) and drop "white mixes" as a place where Prusa is better.
3. **Test the card, not the print**: does one cyan + yellow 50/50 cell in place of one of the card's five cyan + magenta + yellow cells help? For: the fitting set. Against: on our data the extra cell lowers the green error only from 43 to 46 % to 25 to 38 %, and makes magenta + yellow worse. So the answer is open. Plan:
   1. Register first: current card against the swap (the cell removed is chosen by the existing coverage criterion, not by job 1), simulated spectral filament sets with new seeds, `lmmap` as shipped, all unseen recipes.
   2. Run on GitHub (`sim.yml`), one job per group of sets, sized from the paired spread of a pilot with other seeds.
   3. Adopt only if the mean error over **all** unseen mixes falls (95 % interval below 0) and no filament class gets worse. Otherwise keep the card.
   4. A real test needs a fresh print. The sealed Bambu set is the only planned one with cyan and yellow: freeze the card before it, never tune on it.
4. **Strength rule of the estimate**: no refit now. The fitting set holds one such pair, and two earlier attempts could not tell better rules apart ([S3](s3-prior-results-v2-2026-12-16.md)). Reopen when a second measured cyan + yellow pair exists.

**3A.3 (Brown, Skin, Cyan) can show** whether mixes of two filaments that are on no card cell are worse than three-filament ones (it already reports "unfamiliar" apart), and how we compare with Prusa with real hexes. **It cannot show** anything about yellow, white mixes, or this fault: there is no yellow in it.

## Limits

One print and two cells for lmmap. The strength grids use the green channel only and, on our card, a fast solver that averages the layers (it repeats lmmap's green error within 9 points). Swatch geometry of the fitting set is assumed. Set D uses frames D14 and D17; D15 and D16 were dropped after a black pin in them read as bright as white. Repeated estimates differ from the frozen ones by simulation noise (up to 1.8 dE00 per recipe, 0.2 on the mean). Scripts: branch `where-prusa-wins`.
