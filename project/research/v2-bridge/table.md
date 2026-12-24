| fit                                 | mixes (24)   | singles (8)  | wedge (60)  | cost | tau wall / wedge | rback | ri  |
| ----------------------------------- | ------------ | ------------ | ----------- | ---- | ---------------- | ----- | --- |
| A0 (v2-like-for-like)               | 2.49 / 6.16  | 3.58 / 5.61  | 3.23 / 7.81 | -    | -                | 0.959 | 0.6 |
| L1 (A0 + joint likelihood), start 0 | 2.48 / 10.21 | 5.31 / 10.83 | 2.79 / 6.73 | 500  | 0.110 / 0.120    | 0.966 | 0.6 |
| L1, start 2 (perturbed)             | 2.28 / 9.42  | 6.31 / 10.65 | 2.89 / 6.82 | 496  | 0.104 / 0.122    | 0.953 | 0.6 |
| L2 (L1 + photometric nuisance)      | 2.63 / 9.57  | 3.22 / 9.57  | 3.62 / 6.52 | 517  | 0.087 / 0.102    | 0.949 | 0.6 |
| L3 (L1 + extra datasets)            | 2.55 / 11.62 | 6.39 / 13.01 | 3.21 / 7.01 | 1692 | 0.130 / 0.150    | 0.943 | 0.6 |
| L4 (L2 + L3)                        | 2.94 / 9.41  | 4.20 / 11.85 | 3.22 / 6.62 | 1821 | 0.094 / 0.091    | 0.967 | 0.6 |
| L5 (L4, cavity, ri free)            | 4.25 / 8.37  | 4.28 / 8.89  | 4.08 / 9.15 | 1813 | 0.106 / 0.101    | 0.935 | 0.6 |

In-sample dE00 median per data set (absolute = prediction vs identity-normalised reading, no nuisance; in-fit = after the photo's nuisance, photometric levels only):

| fit                                     | wall | wedge1 | V1   | V2   | wedge23 | p2768 |
| --------------------------------------- | ---- | ------ | ---- | ---- | ------- | ----- |
| L1 (A0 + joint likelihood), start 0 abs | 2.77 | 2.79   | -    | -    | -       | -     |
| L1, start 2 (perturbed) abs             | 2.65 | 2.89   | -    | -    | -       | -     |
| L2 (L1 + photometric nuisance) abs      | 2.88 | 3.62   | -    | -    | -       | -     |
| L2 (L1 + photometric nuisance) in-fit   | 2.41 | 2.67   | -    | -    | -       | -     |
| L3 (L1 + extra datasets) abs            | 2.71 | 3.21   | 3.70 | 5.45 | 4.26    | 3.88  |
| L4 (L2 + L3) abs                        | 3.12 | 3.22   | 3.94 | 5.98 | 4.78    | 3.84  |
| L4 (L2 + L3) in-fit                     | 2.59 | 2.81   | 3.02 | 2.92 | 2.78    | 2.91  |
| L5 (L4, cavity, ri free) abs            | 4.25 | 4.08   | 5.87 | 4.41 | 4.95    | 3.83  |
| L5 (L4, cavity, ri free) in-fit         | 3.14 | 3.07   | 2.78 | 2.68 | 3.19    | 3.44  |
