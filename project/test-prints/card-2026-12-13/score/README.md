# Scores of the pre-registered predictions, Dec 13 card

Scored on Dec 15 2026 against the opened measurements of APC_0056 and APC_0060, by the rule in `../predictions/README.md` (section "Scoring"). Nothing was tuned after the scores were seen; no prediction, model, constant or detector code was changed.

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
