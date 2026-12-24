# Scores of the pre-registered predictions, Dec 13 card

Scored on Dec 15 2026 against the opened measurements of APC_0056 and APC_0060, by the rule in `../predictions/README.md` (section "Scoring"). Nothing was tuned after the scores were seen; no prediction, model, constant or detector code was changed.

The scores below were made with the card detector as it was before commit c8d0bf1 (the Gauss-Newton convergence fix); they are not re-scored with the current detector (ledger section 3c in `data/measurements/README.md` records the drift).

## Inputs (sha256)

- `../predictions/predictions.json` (arms E0, E2, H, committed e0c8b6b): `423a2086b40bd19d1d5bc1b3d400029e4d2c319d362a24fa7b57c33f8428ef61`
- `../predictions/predictions-clean.json` (arms E2c, E2c-rb1, committed 299d8f8): `c31ea2cf609077da12114a614cba92ac8d14ef783d27ddacaf7eb22d0b444077`
- Both were verified before the sealed file was opened and are checked again by the script. Both commits precede this one.
- `../intake/measured.json` (the sealed readings of the second intake run, `intake-after-fix.json`, no photo metadata): `87d4a6506a19f3925354ec35f5f26db28f5faca026d56f2324a6d6540ab35346`
- Note: `measured.json` holds the sealed file's values unchanged; sudsy re-indented it (the sealed file as produced had sha256 `14bd8456c045cf1fb19760c582204b3ef554a924fdfbf64345a61815060d3758`).
- `../intake/measured-e2c-bases.json` (measureCard re-run on the E2c bases): `6c1a6c2e474cb960f6ad4d5f4cc3212f6447338805c69c5c3cb49b3d3a9fd449`

## Method

- Scripts: `app/sims/card_score_renorm.sim.ts` (re-run of measureCard on the E2c bases, needs the DNGs in `data/photos/`), then `app/sims/card_score.sim.ts` (scoring, writes `scores.json` and `tables.md`). Commands are in the file headers. Deterministic.
- **Mapping:** `measureCard` index i (0-based; colour cells first, then the K and W reference nubs 16, 17) is layout cell i + 1 (`card.ts`: "colour cells first"; the plan labels in `intake-after-fix.json` match `layout.json`). Unreadable: APC_0056 cells 6 and 7 (indices 5, 6). Cells 6 and 7 are therefore scored from APC_0060 alone in the combined result.
- **Combining the photos:** the rule the pre-registration names is the pipeline's (`combine.ts`): linear light after normalisation, the mean of two photos (the median of three), a cell read in one photo only is taken from it, nothing dropped. This was used, not the inverse-variance mean in the task summary (the README rule wins). G6 (`disagree`) flags cells 1, 2, 5, 8, 9, 10, 11, 12, 14, 16 (photos differ beyond their standard errors); largest between-photo dE00 per cell is in `scores.json` (`photoAgreementG6`: up to 3.7 at cell 4, 3.4 at cell 16, 2.6 at cell 2). No photo was dropped.
- **Bases:** E0, E2, H use the sealed values (intake bases). E2c and E2c-rb1 use the bases in `scoringBases` (bW 0.85, bK 0.02): the sealed lin renormalised affinely, lin' = (lin - bK_old)/(bW_old - bK_old) x (bW_new - bK_new) + bK_new, floored at 1e-5 as `normalizeLin` does. A measureCard re-run on the new bases gives the same values: largest absolute difference 1.1e-16 over all nubs of both photos. Example, APC_0060 cell 1: sealed lin 0.52761 0.06733 0.23195; affine 0.52678 0.06520 0.22786; re-run 0.52678 0.06520 0.22786 (`renorm-check.json`). Without the floor the affine value differs in one channel only: the blue channel of the yellow cell (cell 2), where the sealed value sits at the floor; the unfloored affine value is -0.0056, the pipeline (and this scoring) uses 1e-5.
- **Metric:** dE00 (`deltaE00`, `linToLab` of `app/src/lib/color.ts`) between each arm's stored Lab and the measured Lab. Signed deltas are predicted minus measured, so a positive dL means the prediction is lighter than the print. p90 and median interpolate linearly between order statistics. Groups: solos 1, 2, 9; black mixes 3, 4, 6, 7, 8, 11; others 5, 10, 12, 13, 14, 15, 16. Unreadable cells are never substituted; n is shown as read/total.
- Status of the arms (pre-registration): these numbers test the estimates only. E2 carries disclosed owner-fit contamination (C, M, Y hexes and shared terms), H is the owner's historical table (a comparator). E2c is the primary clean arm; E2c-rb1 is a declared sensitivity arm, reported next to it with no choice made. Once the card is used to calibrate, its cells are fit data.

## Results

### combined

| arm     | group       | n     | median | p90   | worst | mean dL | mean da | mean db |
| ------- | ----------- | ----- | ------ | ----- | ----- | ------- | ------- | ------- |
| E0      | solos       | 3/3   | 10.60  | 10.87 | 10.94 | 2.47    | 9.67    | -4.37   |
| E0      | black mixes | 6/6   | 38.85  | 57.82 | 60.62 | 41.00   | 12.21   | 17.74   |
| E0      | others      | 7/7   | 22.78  | 32.05 | 32.25 | 19.57   | 11.76   | -7.09   |
| E0      | all         | 16/16 | 28.16  | 50.24 | 60.62 | 24.40   | 11.54   | 2.73    |
| E2      | solos       | 3/3   | 8.55   | 12.57 | 13.58 | -1.08   | 7.59    | -3.72   |
| E2      | black mixes | 6/6   | 15.03  | 20.82 | 22.41 | 6.21    | 5.67    | 9.21    |
| E2      | others      | 7/7   | 14.17  | 18.65 | 19.36 | -6.48   | 10.60   | -11.60  |
| E2      | all         | 16/16 | 13.36  | 19.29 | 22.41 | -0.71   | 8.19    | -2.32   |
| H       | solos       | 3/3   | 4.27   | 7.69  | 8.54  | 0.90    | 5.73    | -7.38   |
| H       | black mixes | 6/6   | 5.07   | 6.25  | 6.46  | 1.67    | 2.92    | -1.81   |
| H       | others      | 7/7   | 2.45   | 4.11  | 4.12  | -1.22   | 2.09    | 0.37    |
| H       | all         | 16/16 | 3.96   | 6.25  | 8.54  | 0.26    | 3.08    | -1.90   |
| E2c     | solos       | 3/3   | 5.55   | 7.02  | 7.39  | -1.83   | 4.79    | -1.80   |
| E2c     | black mixes | 6/6   | 15.71  | 21.41 | 23.71 | 7.64    | 4.90    | 9.63    |
| E2c     | others      | 7/7   | 9.17   | 10.70 | 10.99 | -4.07   | 4.60    | -7.04   |
| E2c     | all         | 16/16 | 9.10   | 17.74 | 23.71 | 0.74    | 4.75    | 0.20    |
| E2c-rb1 | solos       | 3/3   | 5.55   | 7.01  | 7.38  | -1.71   | 5.37    | -1.65   |
| E2c-rb1 | black mixes | 6/6   | 15.71  | 21.19 | 23.51 | 7.51    | 4.75    | 9.61    |
| E2c-rb1 | others      | 7/7   | 9.28   | 10.77 | 11.09 | -4.24   | 4.51    | -6.86   |
| E2c-rb1 | all         | 16/16 | 9.19   | 17.56 | 23.51 | 0.64    | 4.76    | 0.29    |

### APC_0056.dng

| arm     | group       | n     | median | p90   | worst | mean dL | mean da | mean db |
| ------- | ----------- | ----- | ------ | ----- | ----- | ------- | ------- | ------- |
| E0      | solos       | 3/3   | 10.42  | 11.52 | 11.80 | 3.41    | 10.17   | -4.10   |
| E0      | black mixes | 4/6   | 39.12  | 52.42 | 54.66 | 41.34   | 3.06    | 7.48    |
| E0      | others      | 7/7   | 23.27  | 32.55 | 33.60 | 19.84   | 12.09   | -7.18   |
| E0      | all         | 14/16 | 25.26  | 43.10 | 54.66 | 22.46   | 9.10    | -2.33   |
| E2      | solos       | 3/3   | 9.10   | 12.43 | 13.27 | -0.15   | 8.09    | -3.44   |
| E2      | black mixes | 4/6   | 11.06  | 17.98 | 20.14 | 5.13    | 1.66    | 7.37    |
| E2      | others      | 7/7   | 14.73  | 18.98 | 20.27 | -6.21   | 10.93   | -11.69  |
| E2      | all         | 14/16 | 12.68  | 19.53 | 20.27 | -1.67   | 7.67    | -4.48   |
| H       | solos       | 3/3   | 4.83   | 7.79  | 8.52  | 1.83    | 6.24    | -7.11   |
| H       | black mixes | 4/6   | 5.59   | 7.40  | 7.47  | 1.86    | 2.58    | -1.94   |
| H       | others      | 7/7   | 2.93   | 4.09  | 4.15  | -0.95   | 2.42    | 0.28    |
| H       | all         | 14/16 | 3.78   | 7.40  | 8.52  | 0.45    | 3.28    | -1.94   |
| E2c     | solos       | 3/3   | 5.75   | 6.90  | 7.19  | -0.89   | 5.30    | -1.53   |
| E2c     | black mixes | 4/6   | 11.87  | 18.23 | 19.67 | 6.82    | 0.82    | 7.70    |
| E2c     | others      | 7/7   | 9.15   | 11.42 | 11.91 | -3.79   | 4.94    | -7.15   |
| E2c     | all         | 14/16 | 8.70   | 13.98 | 19.67 | -0.14   | 3.84    | -1.70   |
| E2c-rb1 | solos       | 3/3   | 5.75   | 6.90  | 7.18  | -0.77   | 5.88    | -1.37   |
| E2c-rb1 | black mixes | 4/6   | 11.98  | 18.10 | 19.42 | 6.71    | 0.68    | 7.80    |
| E2c-rb1 | others      | 7/7   | 9.26   | 11.53 | 11.68 | -3.97   | 4.85    | -6.98   |
| E2c-rb1 | all         | 14/16 | 8.80   | 14.01 | 19.42 | -0.23   | 3.88    | -1.55   |

### APC_0060.dng

| arm     | group       | n     | median | p90   | worst | mean dL | mean da | mean db |
| ------- | ----------- | ----- | ------ | ----- | ----- | ------- | ------- | ------- |
| E0      | solos       | 3/3   | 10.22  | 10.70 | 10.82 | 1.56    | 9.18    | -4.64   |
| E0      | black mixes | 6/6   | 38.05  | 58.05 | 60.62 | 40.88   | 11.87   | 17.89   |
| E0      | others      | 7/7   | 22.31  | 31.35 | 32.01 | 19.30   | 11.45   | -7.02   |
| E0      | all         | 16/16 | 28.20  | 49.67 | 60.62 | 24.07   | 11.18   | 2.77    |
| E2      | solos       | 3/3   | 8.20   | 12.77 | 13.91 | -1.99   | 7.11    | -3.98   |
| E2      | black mixes | 6/6   | 15.14  | 20.38 | 22.41 | 6.08    | 5.34    | 9.36    |
| E2      | others      | 7/7   | 13.63  | 18.39 | 18.58 | -6.75   | 10.29   | -11.53  |
| E2      | all         | 16/16 | 13.50  | 18.46 | 22.41 | -1.05   | 7.84    | -2.28   |
| H       | solos       | 3/3   | 4.09   | 7.71  | 8.62  | -0.01   | 5.25    | -7.65   |
| H       | black mixes | 6/6   | 4.38   | 5.74  | 6.46  | 1.54    | 2.58    | -1.65   |
| H       | others      | 7/7   | 3.08   | 4.13  | 4.19  | -1.48   | 1.78    | 0.44    |
| H       | all         | 16/16 | 3.92   | 5.74  | 8.62  | -0.07   | 2.73    | -1.86   |
| E2c     | solos       | 3/3   | 5.42   | 7.19  | 7.63  | -2.75   | 4.30    | -2.06   |
| E2c     | black mixes | 6/6   | 15.82  | 21.16 | 23.71 | 7.52    | 4.55    | 9.80    |
| E2c     | others      | 7/7   | 9.36   | 10.19 | 10.34 | -4.34   | 4.29    | -6.96   |
| E2c     | all         | 16/16 | 9.28   | 17.49 | 23.71 | 0.41    | 4.39    | 0.24    |
| E2c-rb1 | solos       | 3/3   | 5.42   | 7.18  | 7.62  | -2.62   | 4.89    | -1.91   |
| E2c-rb1 | black mixes | 6/6   | 15.81  | 20.95 | 23.51 | 7.38    | 4.39    | 9.77    |
| E2c-rb1 | others      | 7/7   | 9.53   | 10.19 | 10.52 | -4.51   | 4.19    | -6.78   |
| E2c-rb1 | all         | 16/16 | 9.41   | 17.31 | 23.51 | 0.30    | 4.40    | 0.34    |

### Per cell, combined: dE00 per arm

| cell | recipe                               | E0 dE | E2 dE | H dE | E2c dE | E2c-rb1 dE |
| ---- | ------------------------------------ | ----- | ----- | ---- | ------ | ---------- |
| 1    | Magenta 100%                         | 7.93  | 5.72  | 2.94 | 5.55   | 5.55       |
| 2    | Yellow 100%                          | 10.94 | 8.55  | 4.27 | 4.92   | 4.14       |
| 3    | Black 15% · White 85%                | 31.17 | 9.31  | 3.83 | 9.03   | 9.10       |
| 4    | Magenta 35% · Yellow 50% · Black 15% | 55.02 | 19.22 | 5.94 | 19.12  | 18.88      |
| 5    | Magenta 15% · Yellow 15% · White 70% | 15.63 | 14.17 | 2.45 | 10.51  | 11.09      |
| 6    | Yellow 85% · Black 15%               | 60.62 | 22.41 | 6.46 | 23.71  | 23.51      |
| 7    | Magenta 85% · Black 15%              | 32.25 | 16.91 | 4.20 | 16.36  | 16.24      |
| 8    | Black 45% · White 55%                | 45.45 | 6.62  | 6.05 | 6.87   | 6.86       |
| 9    | Cyan 100%                            | 10.60 | 13.58 | 8.54 | 7.39   | 7.38       |
| 10   | Cyan 35% · Magenta 35% · Yellow 30%  | 28.72 | 18.18 | 4.10 | 6.94   | 6.89       |
| 11   | Cyan 85% · Black 15%                 | 27.60 | 13.15 | 3.14 | 15.06  | 15.19      |
| 12   | Cyan 15% · Magenta 70% · Yellow 15%  | 19.81 | 12.08 | 3.31 | 8.93   | 9.09       |
| 13   | Cyan 50% · Magenta 35% · Yellow 15%  | 31.93 | 15.54 | 1.69 | 9.97   | 9.68       |
| 14   | Cyan 15% · Magenta 20% · Yellow 65%  | 22.78 | 3.09  | 1.73 | 3.38   | 3.68       |
| 15   | Cyan 25% · Magenta 35% · White 40%   | 17.04 | 12.46 | 4.12 | 9.17   | 9.28       |
| 16   | Cyan 60% · Magenta 25% · Yellow 15%  | 32.25 | 19.36 | 1.69 | 10.99  | 10.56      |

## Added photos 0057 and 0059 (back-lit detector)

Scored on Dec 15 2026 after the back-lit detector (`intake/README.md`, "Back-lit detector (DLL)") made APC_0057 and APC_0059 readable. Same rule, same pre-registered predictions (`../predictions/predictions.json` and `predictions-clean.json`, the same sha256 as above, committed e0c8b6b and 299d8f8 before any colour of these photos was opened), same arms E0, E2, H, E2c, E2c-rb1. No prediction, model, constant or scoring rule was changed.

- **Disclosure:** the detector was selected on these photos' geometry (the outlines of 0057 and 0059 were the failing case; the colours were sealed while it was built and were opened only after it was fixed and pushed). The predictions were committed before and are unchanged; the detector choice cannot have used the colours. The readings of 0056 and 0060 come from the same new detector, so their corners differ slightly from the first scored set (the earlier set is kept: `measured.json`, `scores.json`, the tables above).
- **Inputs:** `../intake/measured-dll.json` (the readings of 0056, 0057, 0059 and 0060 by the new detector, intake bases) and `../intake/measured-e2c-bases-dll.json` (`measureCard` re-run on the E2c bases, `score/renorm-check-dll.json`: largest absolute difference to the affine route 1.1e-16). Scripts: `app/sims/card_score_renorm.sim.ts` and `app/sims/card_score.sim.ts` with the optional variables `MEASURED`, `OUTFILE`, `CHECKFILE`, `RERUN`, `NAME`, `COMBOS` (documented in the file headers; their defaults reproduce the tables above exactly). Output: `scores-dll.json`, `scores-dll.md` (also the per-photo and per-cell tables not repeated here).
- **Mapping and combination:** as above. "combined" is all four accepted photos by the pipeline rule (`combine.ts`: the median of the accepted photos of a cell, the mean of two, Huber's estimator from four); cells 6 and 7 come from 0057, 0059 and 0060 (0056 did not read them). Also in `scores-dll.json`: `combined(APC_0056.dng+APC_0060.dng)` (the old pair read by the new detector) and `combined(APC_0057.dng+APC_0059.dng)`.
- **G6** flags all 16 cells of the four-photo combination (photos disagree beyond their standard errors). Largest between-photo dE00: cell 9 (cyan) 9.8, cell 2 (yellow) 7.4, cell 8 6.5, cell 1 6.3, cell 16 5.7. APC_0057 is the odd photo: its solos read lighter than the others (E0 mean dL on solos -5.2 against +1.6 to +3.4 in the other three). No photo was dropped.

### combined: all four photos (0056, 0057, 0059, 0060)

| arm     | group       | n     | median | p90   | worst | mean dL | mean da | mean db |
| ------- | ----------- | ----- | ------ | ----- | ----- | ------- | ------- | ------- |
| E0      | solos       | 3/3   | 10.27  | 11.22 | 11.46 | 1.57    | 8.06    | -3.83   |
| E0      | black mixes | 6/6   | 40.00  | 59.25 | 62.77 | 41.74   | 12.31   | 17.81   |
| E0      | others      | 7/7   | 23.36  | 32.20 | 33.72 | 19.79   | 11.56   | -7.10   |
| E0      | all         | 16/16 | 27.42  | 51.71 | 62.77 | 24.61   | 11.19   | 2.86    |
| E2      | solos       | 3/3   | 9.37   | 12.69 | 13.52 | -1.98   | 5.98    | -3.17   |
| E2      | black mixes | 6/6   | 14.87  | 21.72 | 22.36 | 6.95    | 5.78    | 9.28    |
| E2      | others      | 7/7   | 14.44  | 18.26 | 19.76 | -6.26   | 10.41   | -11.61  |
| E2      | all         | 16/16 | 13.26  | 20.42 | 22.36 | -0.51   | 7.84    | -2.19   |
| H       | solos       | 3/3   | 4.71   | 7.13  | 7.73  | -0.00   | 4.13    | -6.84   |
| H       | black mixes | 6/6   | 5.53   | 7.33  | 7.83  | 2.41    | 3.02    | -1.73   |
| H       | others      | 7/7   | 2.68   | 3.68  | 3.77  | -1.00   | 1.89    | 0.36    |
| H       | all         | 16/16 | 3.69   | 7.28  | 7.83  | 0.47    | 2.73    | -1.77   |
| E2c     | solos       | 3/3   | 5.88   | 6.96  | 7.23  | -2.74   | 3.18    | -1.24   |
| E2c     | black mixes | 6/6   | 15.55  | 22.19 | 23.62 | 8.41    | 5.03    | 9.64    |
| E2c     | others      | 7/7   | 9.16   | 11.08 | 11.49 | -3.85   | 4.41    | -7.07   |
| E2c     | all         | 16/16 | 9.16   | 18.47 | 23.62 | 0.96    | 4.41    | 0.29    |
| E2c-rb1 | solos       | 3/3   | 5.88   | 6.95  | 7.22  | -2.62   | 3.76    | -1.09   |
| E2c-rb1 | black mixes | 6/6   | 15.55  | 21.96 | 23.40 | 8.27    | 4.88    | 9.62    |
| E2c-rb1 | others      | 7/7   | 9.29   | 11.16 | 11.38 | -4.02   | 4.31    | -6.89   |
| E2c-rb1 | all         | 16/16 | 9.25   | 18.28 | 23.40 | 0.85    | 4.42    | 0.39    |

### APC_0057.dng

| arm     | group       | n     | median | p90   | worst | mean dL | mean da | mean db |
| ------- | ----------- | ----- | ------ | ----- | ----- | ------- | ------- | ------- |
| E0      | solos       | 3/3   | 8.13   | 13.22 | 14.50 | -5.18   | 4.66    | -0.41   |
| E0      | black mixes | 6/6   | 39.16  | 58.76 | 61.58 | 41.12   | 11.44   | 18.33   |
| E0      | others      | 7/7   | 23.00  | 31.17 | 31.37 | 18.68   | 10.55   | -6.77   |
| E0      | all         | 16/16 | 26.40  | 51.13 | 61.58 | 22.62   | 9.78    | 3.83    |
| E2      | solos       | 3/3   | 8.06   | 16.14 | 18.15 | -8.73   | 2.59    | 0.25    |
| E2      | black mixes | 6/6   | 14.86  | 21.59 | 22.53 | 6.33    | 4.90    | 9.79    |
| E2      | others      | 7/7   | 13.55  | 18.43 | 18.77 | -7.37   | 9.39    | -11.28  |
| E2      | all         | 16/16 | 13.32  | 19.72 | 22.53 | -2.49   | 6.43    | -1.22   |
| H       | solos       | 3/3   | 6.20   | 9.59  | 10.43 | -6.75   | 0.73    | -3.42   |
| H       | black mixes | 6/6   | 5.07   | 7.09  | 7.75  | 1.79    | 2.14    | -1.22   |
| H       | others      | 7/7   | 2.60   | 4.39  | 5.21  | -2.11   | 0.88    | 0.69    |
| H       | all         | 16/16 | 4.45   | 7.09  | 10.43 | -1.52   | 1.33    | -0.80   |
| E2c     | solos       | 3/3   | 9.39   | 11.88 | 12.51 | -9.53   | -0.25   | 2.24    |
| E2c     | black mixes | 6/6   | 15.53  | 22.02 | 23.72 | 7.78    | 4.11    | 10.20   |
| E2c     | others      | 7/7   | 9.30   | 10.25 | 10.58 | -4.97   | 3.38    | -6.68   |
| E2c     | all         | 16/16 | 9.80   | 18.19 | 23.72 | -1.04   | 2.97    | 1.32    |
| E2c-rb1 | solos       | 3/3   | 9.39   | 11.88 | 12.50 | -9.40   | 0.34    | 2.39    |
| E2c-rb1 | black mixes | 6/6   | 15.54  | 21.79 | 23.51 | 7.64    | 3.96    | 10.17   |
| E2c-rb1 | others      | 7/7   | 9.31   | 10.31 | 10.51 | -5.14   | 3.28    | -6.51   |
| E2c-rb1 | all         | 16/16 | 9.81   | 18.00 | 23.51 | -1.15   | 2.98    | 1.42    |

### APC_0059.dng

| arm     | group       | n     | median | p90   | worst | mean dL | mean da | mean db |
| ------- | ----------- | ----- | ------ | ----- | ----- | ------- | ------- | ------- |
| E0      | solos       | 3/3   | 10.36  | 11.24 | 11.46 | 1.59    | 8.16    | -3.80   |
| E0      | black mixes | 6/6   | 44.25  | 59.90 | 64.07 | 43.39   | 12.01   | 17.97   |
| E0      | others      | 7/7   | 24.35  | 32.73 | 35.96 | 20.46   | 11.39   | -7.48   |
| E0      | all         | 16/16 | 27.67  | 55.49 | 64.07 | 25.52   | 11.02   | 2.76    |
| E2      | solos       | 3/3   | 9.37   | 12.76 | 13.60 | -1.96   | 6.08    | -3.14   |
| E2      | black mixes | 6/6   | 15.24  | 21.65 | 22.22 | 8.59    | 5.48    | 9.44    |
| E2      | others      | 7/7   | 14.03  | 18.48 | 21.20 | -5.59   | 10.23   | -11.99  |
| E2      | all         | 16/16 | 13.60  | 21.14 | 22.22 | 0.41    | 7.67    | -2.29   |
| H       | solos       | 3/3   | 4.71   | 7.25  | 7.88  | 0.02    | 4.22    | -6.81   |
| H       | black mixes | 6/6   | 6.18   | 8.75  | 8.77  | 4.06    | 2.72    | -1.58   |
| H       | others      | 7/7   | 2.87   | 3.50  | 3.79  | -0.33   | 1.72    | -0.02   |
| H       | all         | 16/16 | 3.62   | 8.30  | 8.77  | 1.38    | 2.56    | -1.88   |
| E2c     | solos       | 3/3   | 5.88   | 7.01  | 7.29  | -2.72   | 3.27    | -1.21   |
| E2c     | black mixes | 6/6   | 15.92  | 22.15 | 23.54 | 10.11   | 4.75    | 9.70    |
| E2c     | others      | 7/7   | 9.17   | 11.54 | 13.27 | -3.17   | 4.24    | -7.49   |
| E2c     | all         | 16/16 | 9.94   | 18.54 | 23.54 | 1.90    | 4.25    | 0.13    |
| E2c-rb1 | solos       | 3/3   | 5.88   | 7.00  | 7.28  | -2.60   | 3.86    | -1.06   |
| E2c-rb1 | black mixes | 6/6   | 15.91  | 21.92 | 23.32 | 9.97    | 4.60    | 9.68    |
| E2c-rb1 | others      | 7/7   | 9.31   | 11.68 | 12.75 | -3.34   | 4.15    | -7.32   |
| E2c-rb1 | all         | 16/16 | 9.83   | 18.35 | 23.32 | 1.79    | 4.26    | 0.23    |

### combined: 0056 and 0060 only, read by the new detector (to compare with the first scored set above)

| arm     | group       | n     | median | p90   | worst | mean dL | mean da | mean db |
| ------- | ----------- | ----- | ------ | ----- | ----- | ------- | ------- | ------- |
| E0      | solos       | 3/3   | 10.55  | 10.76 | 10.81 | 2.47    | 9.73    | -4.43   |
| E0      | black mixes | 6/6   | 38.93  | 57.60 | 60.24 | 41.02   | 12.38   | 17.53   |
| E0      | others      | 7/7   | 22.91  | 32.09 | 32.36 | 19.61   | 11.71   | -6.99   |
| E0      | all         | 16/16 | 27.98  | 50.42 | 60.24 | 24.42   | 11.59   | 2.68    |
| E2      | solos       | 3/3   | 8.39   | 12.50 | 13.53 | -1.09   | 7.65    | -3.78   |
| E2      | black mixes | 6/6   | 14.88  | 20.88 | 21.85 | 6.23    | 5.85    | 9.00    |
| E2      | others      | 7/7   | 14.21  | 18.52 | 19.28 | -6.45   | 10.55   | -11.51  |
| E2      | all         | 16/16 | 13.26  | 19.60 | 21.85 | -0.69   | 8.24    | -2.37   |
| H       | solos       | 3/3   | 4.19   | 7.57  | 8.41  | 0.89    | 5.79    | -7.44   |
| H       | black mixes | 6/6   | 4.98   | 6.79  | 6.92  | 1.69    | 3.09    | -2.02   |
| H       | others      | 7/7   | 2.52   | 4.06  | 4.12  | -1.18   | 2.03    | 0.47    |
| H       | all         | 16/16 | 4.02   | 6.79  | 8.41  | 0.28    | 3.13    | -1.95   |
| E2c     | solos       | 3/3   | 5.54   | 7.00  | 7.36  | -1.84   | 4.85    | -1.86   |
| E2c     | black mixes | 6/6   | 15.57  | 21.39 | 23.16 | 7.67    | 5.08    | 9.40    |
| E2c     | others      | 7/7   | 9.16   | 10.67 | 10.86 | -4.03   | 4.55    | -6.94   |
| E2c     | all         | 16/16 | 9.20   | 17.92 | 23.16 | 0.77    | 4.80    | 0.14    |
| E2c-rb1 | solos       | 3/3   | 5.54   | 6.99  | 7.35  | -1.72   | 5.43    | -1.71   |
| E2c-rb1 | black mixes | 6/6   | 15.58  | 21.16 | 22.95 | 7.53    | 4.92    | 9.38    |
| E2c-rb1 | others      | 7/7   | 9.26   | 10.71 | 11.13 | -4.20   | 4.45    | -6.77   |
| E2c-rb1 | all         | 16/16 | 9.28   | 17.74 | 22.95 | 0.66    | 4.81    | 0.24    |

### Reading

- Overall dE00 (all 16 cells), median / p90 / worst, combined of four: E0 27.42 / 51.71 / 62.77, E2 13.26 / 20.42 / 22.36, H 3.69 / 7.28 / 7.83, E2c 9.16 / 18.47 / 23.62, E2c-rb1 9.25 / 18.28 / 23.40. The first scored set (0056 + 0060): E2c 9.10 / 17.74 / 23.71, E2c-rb1 9.19 / 17.56 / 23.51; the same two photos by the new detector: E2c 9.20 / 17.92 / 23.16.
- The ranking of the arms and the failures are unchanged by the two added photos: black mixes (cells 4, 6, 7, 11) stay at 15 to 24 dE00 for E2 and E2c; H is the owner's history and is best, as before; E0 is far off on black mixes (prior with no black measured).
- Per photo, E2c median / p90 / worst: 0057 9.80 / 18.19 / 23.72, 0059 9.94 / 18.54 / 23.54 (0060 9.34 / 17.63 / 23.16, 0056 8.75 / 13.35 / 20.19 with 14 cells). 0057's solos are the worst of the four photos for E2c (median 9.39, mean dL -9.5): that photo reads the solos lighter; the cause (its lighting) is not investigated here.
- The card's cells are fit data once the card is used to calibrate; these are the numbers for the estimates only.
