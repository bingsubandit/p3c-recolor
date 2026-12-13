# Step 2 on seed set A (development): gamut map candidates, p-median solver

Table sha256 3ac1e9acd9191efe468faeb769f936cca1c7484c83a23830a9b44ae2130bac11. 48 cases; each cell is the mean over the cases of a class; ΔE00 to the original colour, area-weighted. Solver: lazy greedy then FasterPAM swaps, lambda 0. "free" = pure filaments are always-open free facilities and N counts the free mixed recipes (the design); "all" = no free facilities, N counts every palette entry (comparable with B0's N). The error is mapping (ΔE00(t, Π(t))) plus quantisation (ΔE00(Π(t), print)); they are shown separately below.

## SMGBD segments K (candidates only, no target colours)

Held-out P95 boundary error (fixed 20% split) in ΔE00; the chosen K is the smallest with both at most 1.3: **8**.

| K   | CIELAB | CAM16-UCS |
| --- | ------ | --------- |
| 8   | 0.18   | 0.00      |
| 12  | 0.03   | 0.05      |
| 16  | 0.84   | 1.05      |
| 24  | 0.96   | 1.54      |
| 32  | 0.83   | 1.48      |

## Pre-declared order (lexicographic; a difference of 0.01 or less is a tie)

| candidate           | ramp jump of Π(t) (class 4) | mean ΔE00 all classes | class 2 hue error (deg) | neutral jump ΔE00   |
| ------------------- | --------------------------- | --------------------- | ----------------------- | ------------------- |
| hpminde-cam16-smgbd | 5.456                       | 8.409                 | 4.48                    | 6.00 (L 0 hue 295)  |
| hpminde-lab-smgbd   | 2.424                       | 8.561                 | 9.05                    | 6.85 (L 0 hue 250)  |
| sclip-smgbd         | 2.502                       | 8.790                 | 7.95                    | 0.00 (L 22 hue 250) |
| hpminde-cam16-hull  | 1.481                       | 8.499                 | 3.93                    | 5.67 (L 0 hue 290)  |
| hpminde-lab-hull    | 1.489                       | 8.468                 | 8.64                    | 3.91 (L 0 hue 265)  |
| sclip-hull          | 1.316                       | 8.849                 | 8.41                    | 0.00 (L 20 hue 0)   |

1. ramp continuity (class 4, largest ΔE00 jump of Π(t)): best 1.316; remaining sclip-hull
2. mean ΔE00 to the original over all classes (mean over N = 4, 8, 16, 24 of the class means): best 8.849; remaining sclip-hull
3. class 2 chroma-weighted CAM16 hue error (degrees, mean over N): best 8.406; remaining sclip-hull

**Chosen Π: sclip-hull**

## Mean ΔE00 to the original against N (free)

| class                  | N   | hpminde-cam16-smgbd | hpminde-lab-smgbd | sclip-smgbd | hpminde-cam16-hull | hpminde-lab-hull | sclip-hull | none (B1) | B0 pen 1 | B0 pen 0 |
| ---------------------- | --- | ------------------- | ----------------- | ----------- | ------------------ | ---------------- | ---------- | --------- | -------- | -------- |
| 1 reachable flats      | 4   | 1.47                | 1.47              | 1.47        | 1.47               | 1.47             | 1.47       | 1.47      | 1.59     | 1.56     |
| 1 reachable flats      | 8   | 0.58                | 0.58              | 0.58        | 0.58               | 0.58             | 0.58       | 0.58      | 0.67     | 0.59     |
| 1 reachable flats      | 16  | 0.52                | 0.52              | 0.52        | 0.52               | 0.52             | 0.52       | 0.52      | 0.63     | 0.57     |
| 1 reachable flats      | 24  | 0.52                | 0.52              | 0.52        | 0.52               | 0.52             | 0.52       | 0.52      | 0.63     | 0.57     |
| 2 out-of-gamut vivid   | 4   | 13.07               | 13.84             | 14.52       | 13.43              | 14.15            | 15.03      | 12.56     | 13.08    | 12.86    |
| 2 out-of-gamut vivid   | 8   | 12.84               | 13.70             | 14.28       | 13.30              | 14.04            | 15.01      | 12.38     | 12.57    | 12.39    |
| 2 out-of-gamut vivid   | 16  | 12.85               | 13.70             | 14.28       | 13.30              | 14.04            | 15.01      | 12.38     | 12.55    | 12.38    |
| 2 out-of-gamut vivid   | 24  | 12.85               | 13.70             | 14.28       | 13.30              | 14.04            | 15.01      | 12.38     | 12.55    | 12.38    |
| 3 neutrals and pastels | 4   | 9.21                | 9.35              | 9.35        | 9.11               | 8.33             | 8.35       | 7.83      | 8.44     | 8.62     |
| 3 neutrals and pastels | 8   | 9.15                | 9.29              | 9.29        | 9.12               | 8.27             | 8.29       | 7.79      | 7.97     | 7.97     |
| 3 neutrals and pastels | 16  | 9.15                | 9.29              | 9.29        | 9.12               | 8.27             | 8.29       | 7.79      | 7.85     | 7.79     |
| 3 neutrals and pastels | 24  | 9.15                | 9.29              | 9.29        | 9.12               | 8.27             | 8.29       | 7.79      | 7.85     | 7.79     |
| 4 Lambert ramps        | 4   | 9.84                | 9.88              | 10.27       | 9.99               | 9.93             | 10.30      | 9.76      | 9.94     | 9.91     |
| 4 Lambert ramps        | 8   | 9.77                | 9.79              | 10.17       | 9.92               | 9.84             | 10.27      | 9.69      | 9.79     | 9.76     |
| 4 Lambert ramps        | 16  | 9.77                | 9.80              | 10.17       | 9.92               | 9.84             | 10.27      | 9.69      | 9.84     | 9.79     |
| 4 Lambert ramps        | 24  | 9.77                | 9.80              | 10.17       | 9.92               | 9.84             | 10.27      | 9.69      | 9.80     | 9.75     |
| 5 edge blends          | 4   | 8.12                | 8.03              | 8.41        | 8.10               | 8.10             | 8.91       | 8.03      | 8.17     | 8.03     |
| 5 edge blends          | 8   | 8.11                | 8.02              | 8.41        | 8.09               | 8.09             | 8.90       | 8.02      | 8.16     | 8.02     |
| 5 edge blends          | 16  | 8.11                | 8.02              | 8.41        | 8.09               | 8.09             | 8.90       | 8.02      | 8.16     | 8.02     |
| 5 edge blends          | 24  | 8.11                | 8.02              | 8.41        | 8.09               | 8.09             | 8.90       | 8.02      | 8.16     | 8.02     |
| 6 noise textures       | 4   | 10.08               | 10.08             | 10.09       | 10.10              | 10.09            | 10.19      | 10.08     | 10.70    | 10.69    |
| 6 noise textures       | 8   | 9.72                | 9.72              | 9.73        | 9.75               | 9.74             | 9.83       | 9.72      | 10.39    | 10.37    |
| 6 noise textures       | 16  | 9.55                | 9.56              | 9.56        | 9.58               | 9.57             | 9.66       | 9.55      | 10.14    | 10.06    |
| 6 noise textures       | 24  | 9.51                | 9.51              | 9.52        | 9.54               | 9.53             | 9.61       | 9.51      | 10.05    | 9.95     |

## Mean ΔE00 to the original against N (all)

| class                  | N   | hpminde-cam16-smgbd | hpminde-lab-smgbd | sclip-smgbd | hpminde-cam16-hull | hpminde-lab-hull | sclip-hull | none (B1) | B0 pen 1 | B0 pen 0 |
| ---------------------- | --- | ------------------- | ----------------- | ----------- | ------------------ | ---------------- | ---------- | --------- | -------- | -------- |
| 1 reachable flats      | 4   | 1.55                | 1.55              | 1.55        | 1.55               | 1.55             | 1.55       | 1.55      | 1.59     | 1.56     |
| 1 reachable flats      | 8   | 0.58                | 0.58              | 0.58        | 0.58               | 0.58             | 0.58       | 0.58      | 0.67     | 0.59     |
| 1 reachable flats      | 16  | 0.52                | 0.52              | 0.52        | 0.52               | 0.52             | 0.52       | 0.52      | 0.63     | 0.57     |
| 1 reachable flats      | 24  | 0.52                | 0.52              | 0.52        | 0.52               | 0.52             | 0.52       | 0.52      | 0.63     | 0.57     |
| 2 out-of-gamut vivid   | 4   | 13.10               | 13.87             | 14.56       | 13.54              | 14.20            | 15.07      | 12.62     | 13.08    | 12.86    |
| 2 out-of-gamut vivid   | 8   | 12.84               | 13.70             | 14.28       | 13.30              | 14.04            | 15.01      | 12.38     | 12.57    | 12.39    |
| 2 out-of-gamut vivid   | 16  | 12.85               | 13.70             | 14.28       | 13.30              | 14.04            | 15.01      | 12.38     | 12.55    | 12.38    |
| 2 out-of-gamut vivid   | 24  | 12.85               | 13.70             | 14.28       | 13.30              | 14.04            | 15.01      | 12.38     | 12.55    | 12.38    |
| 3 neutrals and pastels | 4   | 9.43                | 9.57              | 9.57        | 9.38               | 8.58             | 8.60       | 8.14      | 8.44     | 8.62     |
| 3 neutrals and pastels | 8   | 9.14                | 9.29              | 9.29        | 9.12               | 8.27             | 8.29       | 7.79      | 7.97     | 7.97     |
| 3 neutrals and pastels | 16  | 9.15                | 9.29              | 9.29        | 9.12               | 8.27             | 8.29       | 7.79      | 7.85     | 7.79     |
| 3 neutrals and pastels | 24  | 9.15                | 9.29              | 9.29        | 9.12               | 8.27             | 8.29       | 7.79      | 7.85     | 7.79     |
| 4 Lambert ramps        | 4   | 9.88                | 9.92              | 10.31       | 10.03              | 9.96             | 10.33      | 9.80      | 9.94     | 9.91     |
| 4 Lambert ramps        | 8   | 9.77                | 9.80              | 10.17       | 9.92               | 9.84             | 10.27      | 9.69      | 9.79     | 9.76     |
| 4 Lambert ramps        | 16  | 9.77                | 9.80              | 10.17       | 9.92               | 9.84             | 10.27      | 9.69      | 9.84     | 9.79     |
| 4 Lambert ramps        | 24  | 9.77                | 9.80              | 10.17       | 9.92               | 9.84             | 10.27      | 9.69      | 9.80     | 9.75     |
| 5 edge blends          | 4   | 8.12                | 8.03              | 8.41        | 8.10               | 8.10             | 8.91       | 8.03      | 8.17     | 8.03     |
| 5 edge blends          | 8   | 8.11                | 8.02              | 8.41        | 8.09               | 8.09             | 8.90       | 8.02      | 8.16     | 8.02     |
| 5 edge blends          | 16  | 8.11                | 8.02              | 8.41        | 8.09               | 8.09             | 8.90       | 8.02      | 8.16     | 8.02     |
| 5 edge blends          | 24  | 8.11                | 8.02              | 8.41        | 8.09               | 8.09             | 8.90       | 8.02      | 8.16     | 8.02     |
| 6 noise textures       | 4   | 10.13               | 10.13             | 10.13       | 10.15              | 10.14            | 10.23      | 10.13     | 10.70    | 10.69    |
| 6 noise textures       | 8   | 9.74                | 9.74              | 9.74        | 9.76               | 9.75             | 9.84       | 9.74      | 10.39    | 10.37    |
| 6 noise textures       | 16  | 9.55                | 9.56              | 9.56        | 9.58               | 9.57             | 9.66       | 9.55      | 10.14    | 10.06    |
| 6 noise textures       | 24  | 9.51                | 9.51              | 9.52        | 9.54               | 9.53             | 9.61       | 9.51      | 10.05    | 9.95     |

## Mapping error and quantisation error (free, N = 16)

map = ΔE00(t, Π(t)); quant = ΔE00(Π(t), print); P95 of the total; ΔH = |ΔH'00| to the original; gap = (quant - online lower bound) / quant, mean over cases.

| class | candidate           | map   | quant | total | P95   | ΔH    | hue deg | gap    | used mixed |
| ----- | ------------------- | ----- | ----- | ----- | ----- | ----- | ------- | ------ | ---------- |
| 1     | hpminde-cam16-smgbd | 0.01  | 0.52  | 0.52  | 0.84  | 0.39  | 1.0     | 0.000  | 6.8        |
| 1     | hpminde-lab-smgbd   | 0.02  | 0.52  | 0.52  | 0.84  | 0.39  | 1.0     | 0.000  | 6.8        |
| 1     | sclip-smgbd         | 0.02  | 0.52  | 0.52  | 0.84  | 0.39  | 1.0     | 0.000  | 6.8        |
| 1     | hpminde-cam16-hull  | 0.01  | 0.52  | 0.52  | 0.84  | 0.39  | 1.0     | 0.000  | 6.8        |
| 1     | hpminde-lab-hull    | 0.01  | 0.52  | 0.52  | 0.84  | 0.39  | 1.0     | 0.000  | 6.8        |
| 1     | sclip-hull          | 0.01  | 0.51  | 0.52  | 0.84  | 0.39  | 1.0     | 0.000  | 6.8        |
| 1     | none                | 0.00  | 0.52  | 0.52  | 0.84  | 0.39  | 1.0     | 0.000  | 6.8        |
| 2     | hpminde-cam16-smgbd | 10.28 | 3.72  | 12.85 | 16.78 | 8.77  | 4.4     | 0.000  | 6.9        |
| 2     | hpminde-lab-smgbd   | 11.10 | 3.97  | 13.70 | 17.49 | 4.64  | 8.9     | 0.000  | 7.0        |
| 2     | sclip-smgbd         | 12.29 | 3.20  | 14.28 | 17.76 | 3.55  | 7.8     | -0.000 | 7.0        |
| 2     | hpminde-cam16-hull  | 12.94 | 1.93  | 13.30 | 17.14 | 7.01  | 3.7     | -0.000 | 6.8        |
| 2     | hpminde-lab-hull    | 13.32 | 2.21  | 14.04 | 17.68 | 3.52  | 8.5     | -0.000 | 7.0        |
| 2     | sclip-hull          | 14.38 | 2.28  | 15.01 | 18.30 | 3.15  | 8.3     | 0.000  | 6.6        |
| 2     | none                | 0.00  | 12.38 | 12.38 | 15.91 | 14.07 | 16.2    | 0.000  | 6.0        |
| 3     | hpminde-cam16-smgbd | 4.97  | 6.54  | 9.15  | 15.10 | 2.92  | 44.1    | 0.000  | 5.6        |
| 3     | hpminde-lab-smgbd   | 4.12  | 6.25  | 9.29  | 15.37 | 2.95  | 45.8    | -0.000 | 4.5        |
| 3     | sclip-smgbd         | 4.15  | 6.42  | 9.29  | 15.37 | 2.94  | 45.4    | -0.000 | 4.5        |
| 3     | hpminde-cam16-hull  | 4.12  | 6.29  | 9.12  | 15.02 | 3.05  | 47.5    | 0.000  | 5.3        |
| 3     | hpminde-lab-hull    | 3.28  | 6.17  | 8.27  | 12.53 | 3.22  | 50.2    | 0.000  | 4.5        |
| 3     | sclip-hull          | 3.31  | 6.28  | 8.29  | 12.53 | 3.20  | 49.7    | -0.000 | 4.5        |
| 3     | none                | 0.00  | 7.79  | 7.79  | 12.06 | 3.31  | 50.0    | -0.000 | 3.6        |
| 4     | hpminde-cam16-smgbd | 2.26  | 7.92  | 9.77  | 12.88 | 8.44  | 16.9    | 0.000  | 6.3        |
| 4     | hpminde-lab-smgbd   | 1.39  | 8.65  | 9.80  | 13.21 | 8.05  | 16.5    | 0.000  | 6.3        |
| 4     | sclip-smgbd         | 2.22  | 8.27  | 10.17 | 13.88 | 8.09  | 17.3    | 0.000  | 6.8        |
| 4     | hpminde-cam16-hull  | 5.17  | 6.35  | 9.92  | 13.35 | 7.60  | 15.5    | -0.000 | 6.9        |
| 4     | hpminde-lab-hull    | 3.90  | 7.05  | 9.84  | 13.08 | 7.67  | 15.8    | 0.000  | 6.8        |
| 4     | sclip-hull          | 4.71  | 6.51  | 10.27 | 14.20 | 6.84  | 15.2    | -0.000 | 5.1        |
| 4     | none                | 0.00  | 9.69  | 9.69  | 12.77 | 8.61  | 17.0    | 0.000  | 6.1        |
| 5     | hpminde-cam16-smgbd | 2.01  | 6.33  | 8.11  | 11.80 | 5.40  | 9.6     | 0.000  | 6.8        |
| 5     | hpminde-lab-smgbd   | 1.43  | 6.68  | 8.02  | 11.80 | 5.37  | 9.6     | 0.000  | 6.9        |
| 5     | sclip-smgbd         | 2.09  | 6.61  | 8.41  | 12.22 | 5.45  | 9.8     | 0.000  | 6.8        |
| 5     | hpminde-cam16-hull  | 3.05  | 5.93  | 8.09  | 11.88 | 4.99  | 9.1     | 0.000  | 7.0        |
| 5     | hpminde-lab-hull    | 2.37  | 6.42  | 8.09  | 11.88 | 5.00  | 9.1     | 0.000  | 7.0        |
| 5     | sclip-hull          | 3.01  | 6.57  | 8.90  | 12.84 | 4.64  | 9.4     | 0.000  | 6.5        |
| 5     | none                | 0.00  | 8.02  | 8.02  | 11.80 | 5.38  | 9.6     | 0.000  | 6.9        |
| 6     | hpminde-cam16-smgbd | 0.14  | 9.46  | 9.55  | 13.89 | 6.40  | 19.3    | 0.010  | 15.0       |
| 6     | hpminde-lab-smgbd   | 0.07  | 9.50  | 9.56  | 13.89 | 6.42  | 19.4    | 0.010  | 15.3       |
| 6     | sclip-smgbd         | 0.08  | 9.51  | 9.56  | 13.89 | 6.43  | 19.4    | 0.010  | 15.3       |
| 6     | hpminde-cam16-hull  | 0.65  | 9.18  | 9.58  | 13.92 | 6.22  | 19.2    | 0.010  | 15.5       |
| 6     | hpminde-lab-hull    | 0.55  | 9.16  | 9.57  | 13.91 | 6.36  | 19.4    | 0.010  | 15.4       |
| 6     | sclip-hull          | 0.68  | 9.17  | 9.66  | 13.95 | 6.21  | 19.3    | 0.010  | 15.3       |
| 6     | none                | 0.00  | 9.55  | 9.55  | 13.89 | 6.40  | 19.3    | 0.010  | 15.1       |

## Swaps against greedy alone (free; quantisation term, mean over all cases)

| candidate           | N   | greedy | greedy + swaps |
| ------------------- | --- | ------ | -------------- |
| hpminde-cam16-smgbd | 4   | 6.11   | 6.08           |
| hpminde-cam16-smgbd | 8   | 5.79   | 5.79           |
| hpminde-cam16-smgbd | 16  | 5.75   | 5.75           |
| hpminde-cam16-smgbd | 24  | 5.74   | 5.74           |
| hpminde-lab-smgbd   | 4   | 6.27   | 6.26           |
| hpminde-lab-smgbd   | 8   | 5.97   | 5.97           |
| hpminde-lab-smgbd   | 16  | 5.93   | 5.93           |
| hpminde-lab-smgbd   | 24  | 5.92   | 5.92           |
| sclip-smgbd         | 4   | 6.08   | 6.07           |
| sclip-smgbd         | 8   | 5.80   | 5.79           |
| sclip-smgbd         | 16  | 5.76   | 5.76           |
| sclip-smgbd         | 24  | 5.75   | 5.75           |
| hpminde-cam16-hull  | 4   | 5.42   | 5.39           |
| hpminde-cam16-hull  | 8   | 5.08   | 5.07           |
| hpminde-cam16-hull  | 16  | 5.03   | 5.03           |
| hpminde-cam16-hull  | 24  | 5.03   | 5.03           |
| hpminde-lab-hull    | 4   | 5.61   | 5.59           |
| hpminde-lab-hull    | 8   | 5.30   | 5.29           |
| hpminde-lab-hull    | 16  | 5.25   | 5.25           |
| hpminde-lab-hull    | 24  | 5.25   | 5.25           |
| sclip-hull          | 4   | 5.56   | 5.53           |
| sclip-hull          | 8   | 5.27   | 5.26           |
| sclip-hull          | 16  | 5.22   | 5.22           |
| sclip-hull          | 24  | 5.21   | 5.21           |

## Medoid targets (N = 8, free; mean over cases of a class)

toMedoid = area-weighted mean ΔE00 of the rows' members to their medoid; medoidToRecipe = ΔE00 from the medoid to the recipe's print.

| class | candidate           | toMedoid | medoidToRecipe |
| ----- | ------------------- | -------- | -------------- |
| 1     | hpminde-cam16-smgbd | 0.10     | 0.52           |
| 1     | hpminde-lab-smgbd   | 0.10     | 0.52           |
| 1     | sclip-smgbd         | 0.10     | 0.52           |
| 1     | hpminde-cam16-hull  | 0.10     | 0.52           |
| 1     | hpminde-lab-hull    | 0.10     | 0.52           |
| 1     | sclip-hull          | 0.10     | 0.52           |
| 2     | hpminde-cam16-smgbd | 0.34     | 12.77          |
| 2     | hpminde-lab-smgbd   | 0.08     | 13.71          |
| 2     | sclip-smgbd         | 0.40     | 14.23          |
| 2     | hpminde-cam16-hull  | 0.21     | 13.34          |
| 2     | hpminde-lab-hull    | 0.41     | 14.02          |
| 2     | sclip-hull          | 0.14     | 14.98          |
| 3     | hpminde-cam16-smgbd | 2.44     | 8.92           |
| 3     | hpminde-lab-smgbd   | 2.77     | 9.20           |
| 3     | sclip-smgbd         | 2.75     | 9.24           |
| 3     | hpminde-cam16-hull  | 2.50     | 8.78           |
| 3     | hpminde-lab-hull    | 2.69     | 8.08           |
| 3     | sclip-hull          | 2.67     | 8.14           |
| 4     | hpminde-cam16-smgbd | 1.62     | 9.60           |
| 4     | hpminde-lab-smgbd   | 1.63     | 9.63           |
| 4     | sclip-smgbd         | 1.56     | 10.03          |
| 4     | hpminde-cam16-hull  | 1.65     | 9.70           |
| 4     | hpminde-lab-hull    | 1.72     | 9.64           |
| 4     | sclip-hull          | 2.67     | 9.89           |
| 5     | hpminde-cam16-smgbd | 0.02     | 8.11           |
| 5     | hpminde-lab-smgbd   | 0.01     | 8.02           |
| 5     | sclip-smgbd         | 0.01     | 8.41           |
| 5     | hpminde-cam16-hull  | 0.01     | 8.09           |
| 5     | hpminde-lab-hull    | 0.01     | 8.09           |
| 5     | sclip-hull          | 0.02     | 8.91           |
| 6     | hpminde-cam16-smgbd | 3.81     | 9.06           |
| 6     | hpminde-lab-smgbd   | 3.79     | 9.06           |
| 6     | sclip-smgbd         | 3.78     | 9.06           |
| 6     | hpminde-cam16-hull  | 3.80     | 9.11           |
| 6     | hpminde-lab-hull    | 3.80     | 9.09           |
| 6     | sclip-hull          | 3.78     | 9.18           |

## Per-component cost lambda (information only; lambda is not chosen by the pre-declared order)

Cost lambda · components of a mixed recipe (in mean-ΔE00 units), N = 16, free; chosen Π candidates; mean over all cases.

| candidate           | lambda | mean ΔE00 | distinct mixed | mean components |
| ------------------- | ------ | --------- | -------------- | --------------- |
| hpminde-cam16-smgbd | 0.25   | 8.83      | 2.6            | 2.31            |
| hpminde-cam16-smgbd | 0.5    | 9.15      | 1.9            | 2.15            |
| hpminde-cam16-smgbd | 1      | 10.12     | 1.4            | 1.92            |
| hpminde-cam16-smgbd | 2      | 11.64     | 0.9            | 1.77            |
| hpminde-lab-smgbd   | 0.25   | 9.06      | 2.4            | 2.34            |
| hpminde-lab-smgbd   | 0.5    | 9.26      | 2.0            | 2.18            |
| hpminde-lab-smgbd   | 1      | 10.14     | 1.4            | 1.98            |
| hpminde-lab-smgbd   | 2      | 11.94     | 0.9            | 1.74            |
| sclip-smgbd         | 0.25   | 9.27      | 2.4            | 2.30            |
| sclip-smgbd         | 0.5    | 9.51      | 2.0            | 2.15            |
| sclip-smgbd         | 1      | 10.30     | 1.4            | 1.96            |
| sclip-smgbd         | 2      | 11.83     | 1.0            | 1.75            |
| hpminde-cam16-hull  | 0.25   | 8.91      | 2.5            | 2.32            |
| hpminde-cam16-hull  | 0.5    | 9.15      | 1.9            | 2.18            |
| hpminde-cam16-hull  | 1      | 10.05     | 1.4            | 1.98            |
| hpminde-cam16-hull  | 2      | 11.72     | 0.9            | 1.77            |
| hpminde-lab-hull    | 0.25   | 8.92      | 2.5            | 2.30            |
| hpminde-lab-hull    | 0.5    | 9.23      | 1.9            | 2.16            |
| hpminde-lab-hull    | 1      | 10.19     | 1.4            | 1.96            |
| hpminde-lab-hull    | 2      | 11.82     | 0.9            | 1.77            |
| sclip-hull          | 0.25   | 9.30      | 2.4            | 2.28            |
| sclip-hull          | 0.5    | 9.62      | 1.9            | 2.15            |
| sclip-hull          | 1      | 10.34     | 1.4            | 1.97            |
| sclip-hull          | 2      | 11.85     | 1.0            | 1.78            |

Runtimes (s, whole seed A, 48 cases, dev box or runner): hpminde-cam16-hull 105, hpminde-cam16-smgbd 141, hpminde-lab-hull 115, hpminde-lab-smgbd 138, none 146, sclip-hull 141, sclip-smgbd 110.
