## Held-out score (chosen start = lowest training objective), common scorer

| arm   | M    | P     | P1r1         | P1r2          | P1r3        | WDG          | V1           | V2           |
| ----- | ---- | ----- | ------------ | ------------- | ----------- | ------------ | ------------ | ------------ |
| R0    | 4.87 | 8.76  | 4.22 / 10.78 | 7.66 / 10.86  | 4.63 / 5.31 | 4.74 / 8.79  | 3.95 / 10.42 | 4.05 / 6.43  |
| J     | 5.44 | 9.19  | 3.01 / 9.01  | 10.70 / 13.45 | 3.98 / 5.80 | 4.34 / 9.30  | 4.27 / 7.84  | 6.31 / 9.76  |
| T-a   | 6.04 | 10.75 | 4.76 / 10.60 | 6.63 / 13.31  | 7.83 / 8.51 | 5.69 / 10.07 | 4.91 / 12.07 | 6.41 / 9.96  |
| T-c   | 5.27 | 10.17 | 4.21 / 10.92 | 8.04 / 10.65  | 3.46 / 7.15 | 5.00 / 10.01 | 4.08 / 12.03 | 6.86 / 10.24 |
| T-c+S | 4.71 | 9.73  | 4.46 / 10.91 | 6.97 / 12.57  | 3.89 / 7.08 | 5.02 / 9.91  | 4.04 / 12.05 | 3.90 / 5.83  |

Fold cells are median / p90 dE00.

## Rule (plan section 7), B against A

| B vs A       | M_A - M_B | 90% CI         | P_B - P_A | worst fold (B - A) | M<=-0.3 | CI>0  | P<=+0.5 | fold<=1.0 | B beats A |
| ------------ | --------- | -------------- | --------- | ------------------ | ------- | ----- | ------- | --------- | --------- |
| R0 vs T-c    | +0.40     | [-0.38, +1.17] | -1.40     | +1.17              | True    | False | True    | False     | **False** |
| J vs R0      | -0.56     | [-1.83, +0.49] | +0.43     | +3.04              | False   | False | True    | False     | **False** |
| J vs T-c     | -0.16     | [-1.28, +0.57] | -0.98     | +2.66              | False   | False | True    | False     | **False** |
| T-a vs R0    | -1.16     | [-2.12, -0.29] | +1.99     | +3.21              | False   | False | False   | False     | **False** |
| T-a vs T-c   | -0.77     | [-2.15, +0.23] | +0.59     | +4.37              | False   | False | False   | False     | **False** |
| T-c vs R0    | -0.40     | [-1.17, +0.38] | +1.40     | +2.80              | False   | False | False   | False     | **False** |
| T-c+S vs R0  | +0.16     | [-0.27, +0.54] | +0.96     | +0.28              | False   | False | False   | True      | **False** |
| T-c+S vs T-c | +0.56     | [-0.19, +1.28] | -0.44     | +0.43              | True    | False | True    | True      | **False** |

## Start spread per fold (held-out median per start 0 to 3, rback per start, training objective; * = chosen)

### R0

| fold | held-out median per start   | rback per start               | training objective            | stop                               | iterations       |
| ---- | --------------------------- | ----------------------------- | ----------------------------- | ---------------------------------- | ---------------- |
| P1r1 | 33.89 / 4.01 / 4.22* / 4.08 | 0.904 / 0.989 / 0.989 / 0.989 | 11.12 / 3.491 / 3.474 / 3.479 | rejects, rejects, rejects, rejects | 10, 40, 52, 72   |
| P1r2 | 51.46 / 5.97 / 7.67 / 7.66* | 0.900 / 0.987 / 0.987 / 0.987 | 15.76 / 3.333 / 3.29 / 3.288  | rejects, rejects, rejects, rejects | 0, 131, 140, 120 |
| P1r3 | 35.64 / 4.56 / 4.63* / 4.55 | 0.900 / 0.987 / 0.987 / 0.987 | 11.06 / 3.77 / 3.753 / 3.773  | rejects, rejects, rejects, rejects | 0, 35, 55, 44    |
| WDG  | 17.95 / 4.79 / 4.74* / 4.47 | 0.901 / 0.962 / 0.960 / 0.972 | 18.35 / 3.565 / 3.558 / 3.56  | rejects, rejects, rejects, rejects | 16, 57, 46, 62   |
| V1   | 29.77 / 4.00 / 4.16 / 3.95* | 0.910 / 0.988 / 0.988 / 0.988 | 18.7 / 3.459 / 3.451 / 3.441  | rejects, rejects, rejects, rejects | 11, 67, 42, 90   |
| V2   | 33.07 / 4.05* / 3.96 / 3.65 | 0.923 / 0.988 / 0.988 / 0.988 | 18.61 / 3.891 / 3.893 / 3.905 | rejects, rejects, rejects, rejects | 19, 33, 58, 48   |

Spread of held-out M over starts (all folds on start k = 0..3): 33.63, 4.56, 4.90, 4.73. Starts with training objective > 1.5 x the fold's best: 6 of 24.

### J

| fold | held-out median per start      | rback per start               | training objective        | stop                                       | iterations |
| ---- | ------------------------------ | ----------------------------- | ------------------------- | ------------------------------------------ | ---------- |
| P1r1 | 3.01* / 2.67 / 2.82 / 2.90     | 0.928 / 0.908 / 0.904 / 0.889 | 2168 / 2172 / 2171 / 2168 | converged, converged, converged, converged | 0, 1, 1, 1 |
| P1r2 | 10.70* / 10.07 / 10.66 / 10.54 | 0.955 / 0.968 / 0.967 / 0.966 | 2155 / 2185 / 2178 / 2176 | converged, converged, converged, converged | 0, 1, 1, 1 |
| P1r3 | 3.98* / 3.82 / 3.40 / 3.67     | 0.960 / 0.964 / 0.956 / 0.967 | 2180 / 2187 / 2187 / 2187 | converged, converged, converged, converged | 2, 1, 1, 1 |
| WDG  | 4.34* / 4.41 / 4.42 / 4.41     | 0.990 / 0.990 / 0.990 / 0.990 | 674 / 675 / 675.4 / 675.1 | converged, converged, converged, converged | 0, 1, 1, 1 |
| V1   | 4.27* / 4.15 / 4.39 / 4.31     | 0.929 / 0.911 / 0.906 / 0.929 | 1840 / 1842 / 1846 / 1843 | converged, converged, converged, converged | 3, 1, 1, 0 |
| V2   | 6.31* / 7.45 / 7.65 / 7.43     | 0.934 / 0.956 / 0.951 / 0.949 | 2138 / 2163 / 2152 / 2152 | converged, converged, converged, converged | 1, 1, 1, 2 |

Spread of held-out M over starts (all folds on start k = 0..3): 5.44, 5.43, 5.56, 5.54. Starts with training objective > 1.5 x the fold's best: 0 of 24.

### T-a

| fold | held-out median per start   | rback per start               | training objective            | stop                               | iterations       |
| ---- | --------------------------- | ----------------------------- | ----------------------------- | ---------------------------------- | ---------------- |
| P1r1 | 33.62 / 4.76* / 5.28 / 4.62 | 0.900 / 0.919 / 0.856 / 0.954 | 4.695 / 3.102 / 3.188 / 3.208 | rejects, maxIter, rejects, rejects | 0, 200, 106, 83  |
| P1r2 | 51.46 / 6.81 / 6.63* / 6.56 | 0.900 / 0.705 / 0.708 / 0.733 | 5.907 / 2.9 / 2.868 / 2.946   | rejects, maxIter, maxIter, maxIter | 0, 200, 200, 200 |
| P1r3 | 35.64 / 5.34 / 7.83* / 5.48 | 0.900 / 0.789 / 0.697 / 0.868 | 5.907 / 3.49 / 3.45 / 3.541   | rejects, rejects, rejects, rejects | 0, 86, 53, 54    |
| WDG  | 41.86 / 5.69* / 5.77 / 5.55 | 0.900 / 0.727 / 0.728 / 0.823 | 4.797 / 3.13 / 3.171 / 3.266  | rejects, rejects, rejects, rejects | 0, 171, 137, 70  |
| V1   | 38.84 / 4.91* / 5.72 / 4.65 | 0.900 / 0.803 / 0.882 / 0.858 | 4.103 / 3.226 / 3.313 / 3.23  | rejects, rejects, rejects, rejects | 0, 101, 150, 77  |
| V2   | 16.37 / 4.78 / 6.41* / 3.65 | 0.900 / 0.876 / 0.798 / 0.898 | 4.127 / 3.678 / 3.513 / 3.727 | rejects, rejects, rejects, rejects | 0, 95, 87, 84    |

Spread of held-out M over starts (all folds on start k = 0..3): 36.30, 5.38, 6.27, 5.08. Starts with training objective > 1.5 x the fold's best: 4 of 24.

### T-c

| fold | held-out median per start  | rback per start               | training objective            | stop                               | iterations         |
| ---- | -------------------------- | ----------------------------- | ----------------------------- | ---------------------------------- | ------------------ |
| P1r1 | 5.65 / 4.27 / 4.51 / 4.21* | 0.625 / 0.988 / 0.989 / 0.989 | 3.947 / 3.832 / 3.859 / 3.813 | rejects, rejects, rejects, rejects | 76, 87, 102, 67    |
| P1r2 | 8.04* / 7.29 / 7.31 / 7.08 | 0.528 / 0.856 / 0.860 / 0.862 | 3.47 / 3.538 / 3.559 / 3.568  | rejects, rejects, maxIter, rejects | 113, 183, 200, 154 |
| P1r3 | 5.78 / 3.94 / 3.84 / 3.46* | 0.502 / 0.885 / 0.885 / 0.913 | 4.876 / 4.102 / 4.144 / 4.097 | rejects, rejects, rejects, rejects | 108, 49, 48, 39    |
| WDG  | 4.71 / 5.00* / 5.14 / 5.06 | 0.502 / 0.908 / 0.915 / 0.935 | 3.676 / 3.529 / 3.546 / 3.537 | rejects, rejects, rejects, rejects | 105, 102, 131, 58  |
| V1   | 6.19 / 4.31 / 4.45 / 4.08* | 0.502 / 0.906 / 0.906 / 0.930 | 4.154 / 3.885 / 3.905 / 3.856 | rejects, rejects, rejects, rejects | 138, 41, 49, 66    |
| V2   | 6.86* / 4.40 / 5.91 / 3.36 | 0.835 / 0.900 / 0.876 / 0.938 | 4.025 / 4.093 / 4.049 / 4.235 | rejects, rejects, rejects, rejects | 146, 44, 58, 58    |

Spread of held-out M over starts (all folds on start k = 0..3): 6.20, 4.87, 5.19, 4.54. Starts with training objective > 1.5 x the fold's best: 0 of 24.

### T-c+S

| fold | held-out median per start  | rback per start               | training objective            | stop                               | iterations         |
| ---- | -------------------------- | ----------------------------- | ----------------------------- | ---------------------------------- | ------------------ |
| P1r1 | 4.46* / 4.26 / 4.50 / 4.33 | 0.987 / 0.975 / 0.985 / 0.988 | 3.949 / 3.979 / 3.96 / 3.976  | rejects, rejects, rejects, rejects | 86, 48, 62, 97     |
| P1r2 | 6.97* / 6.91 / 6.86 / 6.88 | 0.849 / 0.867 / 0.865 / 0.870 | 3.658 / 3.662 / 3.662 / 3.666 | rejects, rejects, rejects, rejects | 58, 124, 161, 133  |
| P1r3 | 3.59 / 3.95 / 3.89* / 3.87 | 0.934 / 0.909 / 0.916 / 0.917 | 4.219 / 4.192 / 4.186 / 4.206 | rejects, rejects, rejects, rejects | 40, 65, 66, 80     |
| WDG  | 4.94 / 5.15 / 5.02* / 5.16 | 0.876 / 0.932 / 0.937 / 0.942 | 3.692 / 3.636 / 3.622 / 3.659 | rejects, rejects, rejects, rejects | 121, 74, 84, 74    |
| V1   | 3.67 / 4.04* / 4.32 / 4.34 | 0.930 / 0.938 / 0.939 / 0.944 | 3.962 / 3.923 / 3.935 / 3.938 | rejects, rejects, rejects, rejects | 199, 106, 106, 107 |
| V2   | 7.80 / 3.90* / 5.12 / 3.62 | 0.908 / 0.910 / 0.888 / 0.942 | 4.537 / 4.342 / 4.363 / 4.346 | rejects, rejects, rejects, rejects | 78, 70, 42, 78     |

Spread of held-out M over starts (all folds on start k = 0..3): 5.24, 4.70, 4.95, 4.70. Starts with training objective > 1.5 x the fold's best: 0 of 24.

## Per-photo K/W reference ratio, held out (measured y_K / y_W vs predicted R_K / R_W of the chosen start, mean over r, g, b)

| arm   | fold | photo  | measured | predicted |
| ----- | ---- | ------ | -------- | --------- |
| R0    | P1r1 | P1r1   | 0.0276   | 0.0466    |
| R0    | P1r2 | P1r2   | 0.0236   | 0.0443    |
| R0    | P1r3 | P1r3   | 0.0266   | 0.0379    |
| R0    | WDG  | WDG:p1 | 0.0434   | 0.0327    |
| R0    | WDG  | WDG:p2 | 0.0204   | 0.0327    |
| R0    | WDG  | WDG:p3 | 0.0234   | 0.0327    |
| R0    | V1   | V1:F   | 0.0502   | 0.0341    |
| R0    | V1   | V1:T   | 0.0393   | 0.0360    |
| R0    | V2   | V2:T   | 0.0409   | 0.0340    |
| J     | P1r1 | P1r1   | 0.0276   | 0.0171    |
| J     | P1r2 | P1r2   | 0.0236   | 0.0167    |
| J     | P1r3 | P1r3   | 0.0266   | 0.0177    |
| J     | WDG  | WDG:p1 | 0.0434   | 0.0302    |
| J     | WDG  | WDG:p2 | 0.0204   | 0.0302    |
| J     | WDG  | WDG:p3 | 0.0234   | 0.0302    |
| J     | V1   | V1:F   | 0.0502   | 0.0205    |
| J     | V1   | V1:T   | 0.0393   | 0.0210    |
| J     | V2   | V2:T   | 0.0409   | 0.0171    |
| T-a   | P1r1 | P1r1   | 0.0276   | 0.0671    |
| T-a   | P1r2 | P1r2   | 0.0236   | 0.0561    |
| T-a   | P1r3 | P1r3   | 0.0266   | 0.0850    |
| T-a   | WDG  | WDG:p1 | 0.0434   | 0.0585    |
| T-a   | WDG  | WDG:p2 | 0.0204   | 0.0585    |
| T-a   | WDG  | WDG:p3 | 0.0234   | 0.0585    |
| T-a   | V1   | V1:F   | 0.0502   | 0.0560    |
| T-a   | V1   | V1:T   | 0.0393   | 0.0556    |
| T-a   | V2   | V2:T   | 0.0409   | 0.0767    |
| T-c   | P1r1 | P1r1   | 0.0276   | 0.0434    |
| T-c   | P1r2 | P1r2   | 0.0236   | 0.0509    |
| T-c   | P1r3 | P1r3   | 0.0266   | 0.0453    |
| T-c   | WDG  | WDG:p1 | 0.0434   | 0.0437    |
| T-c   | WDG  | WDG:p2 | 0.0204   | 0.0437    |
| T-c   | WDG  | WDG:p3 | 0.0234   | 0.0437    |
| T-c   | V1   | V1:F   | 0.0502   | 0.0431    |
| T-c   | V1   | V1:T   | 0.0393   | 0.0435    |
| T-c   | V2   | V2:T   | 0.0409   | 0.0282    |
| T-c+S | P1r1 | P1r1   | 0.0276   | 0.0437    |
| T-c+S | P1r2 | P1r2   | 0.0236   | 0.0487    |
| T-c+S | P1r3 | P1r3   | 0.0266   | 0.0474    |
| T-c+S | WDG  | WDG:p1 | 0.0434   | 0.0498    |
| T-c+S | WDG  | WDG:p2 | 0.0204   | 0.0498    |
| T-c+S | WDG  | WDG:p3 | 0.0234   | 0.0498    |
| T-c+S | V1   | V1:F   | 0.0502   | 0.0439    |
| T-c+S | V1   | V1:T   | 0.0393   | 0.0458    |
| T-c+S | V2   | V2:T   | 0.0409   | 0.0433    |
