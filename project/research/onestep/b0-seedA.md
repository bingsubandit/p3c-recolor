# B0 on seed set A (today's two-step: reducePalette + optimizeColor)

Table sha256 3ac1e9acd9191efe468faeb769f936cca1c7484c83a23830a9b44ae2130bac11; 48 cases; each cell is the mean over the cases of a class.
meanΔE / P95 = area-weighted ΔE00 of the printed prediction to the original colour; floor = N-free reach floor
(min ΔE00 to any candidate); ΔH = mean |ΔH'00|; hue = chroma-weighted CAM16 |Δh| in degrees; pal = palette size
returned; waste = N minus distinct recipes; ramp = largest output jump (input jump in brackets).

## simplicityPenalty 1

| class                  | N   | meanΔE | P95   | floor | ΔH    | hue  | pal  | waste | mixed | ramp         |
| ---------------------- | --- | ------ | ----- | ----- | ----- | ---- | ---- | ----- | ----- | ------------ |
| 1 reachable flats      | 4   | 1.59   | 6.47  | 0.52  | 1.11  | 3.0  | 3.9  | 0.1   | 3.9   |              |
| 1 reachable flats      | 8   | 0.67   | 1.28  | 0.52  | 0.45  | 1.1  | 5.9  | 2.1   | 5.9   |              |
| 1 reachable flats      | 16  | 0.63   | 1.16  | 0.52  | 0.46  | 1.1  | 6.0  | 10.0  | 6.0   |              |
| 1 reachable flats      | 24  | 0.63   | 1.16  | 0.52  | 0.46  | 1.1  | 6.0  | 18.0  | 6.0   |              |
| 2 out-of-gamut vivid   | 4   | 13.08  | 18.40 | 12.38 | 13.44 | 13.7 | 4.0  | 0.1   | 3.8   |              |
| 2 out-of-gamut vivid   | 8   | 12.57  | 16.22 | 12.38 | 13.37 | 12.2 | 7.1  | 1.6   | 6.3   |              |
| 2 out-of-gamut vivid   | 16  | 12.55  | 16.22 | 12.38 | 13.39 | 12.3 | 7.6  | 9.3   | 6.6   |              |
| 2 out-of-gamut vivid   | 24  | 12.55  | 16.22 | 12.38 | 13.39 | 12.3 | 7.6  | 17.3  | 6.6   |              |
| 3 neutrals and pastels | 4   | 8.44   | 14.04 | 7.79  | 3.45  | 56.4 | 4.0  | 0.6   | 1.6   |              |
| 3 neutrals and pastels | 8   | 7.97   | 12.15 | 7.79  | 3.19  | 51.4 | 7.6  | 3.5   | 2.5   |              |
| 3 neutrals and pastels | 16  | 7.85   | 12.06 | 7.79  | 3.08  | 49.2 | 9.5  | 10.8  | 3.3   |              |
| 3 neutrals and pastels | 24  | 7.85   | 12.06 | 7.79  | 3.08  | 49.2 | 9.5  | 18.8  | 3.3   |              |
| 4 Lambert ramps        | 4   | 9.94   | 13.23 | 9.69  | 8.90  | 17.0 | 4.0  | 0.6   | 3.1   | 14.14 (1.61) |
| 4 Lambert ramps        | 8   | 9.79   | 13.01 | 9.69  | 9.05  | 17.8 | 7.9  | 3.3   | 4.4   | 15.08 (1.61) |
| 4 Lambert ramps        | 16  | 9.84   | 13.19 | 9.69  | 9.22  | 17.5 | 7.8  | 10.9  | 4.8   | 17.56 (1.61) |
| 4 Lambert ramps        | 24  | 9.80   | 13.23 | 9.69  | 8.90  | 17.4 | 7.9  | 18.9  | 4.8   | 17.59 (1.61) |
| 5 edge blends          | 4   | 8.17   | 12.05 | 8.02  | 5.43  | 11.3 | 4.0  | 0.0   | 3.9   |              |
| 5 edge blends          | 8   | 8.16   | 12.05 | 8.02  | 5.42  | 11.3 | 7.0  | 2.3   | 5.6   |              |
| 5 edge blends          | 16  | 8.16   | 12.05 | 8.02  | 5.42  | 11.3 | 7.4  | 10.3  | 5.6   |              |
| 5 edge blends          | 24  | 8.16   | 12.05 | 8.02  | 5.42  | 11.3 | 7.4  | 18.3  | 5.6   |              |
| 6 noise textures       | 4   | 10.70  | 16.07 | 9.48  | 7.29  | 24.4 | 4.0  | 0.5   | 3.3   |              |
| 6 noise textures       | 8   | 10.39  | 15.48 | 9.48  | 7.19  | 23.8 | 8.0  | 2.5   | 5.3   |              |
| 6 noise textures       | 16  | 10.14  | 15.03 | 9.48  | 7.13  | 23.7 | 16.0 | 7.1   | 8.5   |              |
| 6 noise textures       | 24  | 10.05  | 14.96 | 9.48  | 6.89  | 23.0 | 24.0 | 12.0  | 11.4  |              |

## simplicityPenalty 0

| class                  | N   | meanΔE | P95   | floor | ΔH    | hue  | pal  | waste | mixed | ramp         |
| ---------------------- | --- | ------ | ----- | ----- | ----- | ---- | ---- | ----- | ----- | ------------ |
| 1 reachable flats      | 4   | 1.56   | 6.43  | 0.52  | 1.08  | 3.0  | 3.9  | 0.1   | 3.9   |              |
| 1 reachable flats      | 8   | 0.59   | 1.25  | 0.52  | 0.43  | 1.0  | 5.9  | 2.1   | 5.9   |              |
| 1 reachable flats      | 16  | 0.57   | 1.20  | 0.52  | 0.43  | 1.1  | 6.0  | 10.0  | 6.0   |              |
| 1 reachable flats      | 24  | 0.57   | 1.20  | 0.52  | 0.43  | 1.1  | 6.0  | 18.0  | 6.0   |              |
| 2 out-of-gamut vivid   | 4   | 12.86  | 17.84 | 12.38 | 13.47 | 16.5 | 4.0  | 0.1   | 3.8   |              |
| 2 out-of-gamut vivid   | 8   | 12.39  | 15.91 | 12.38 | 14.12 | 16.3 | 7.1  | 2.0   | 5.9   |              |
| 2 out-of-gamut vivid   | 16  | 12.38  | 15.91 | 12.38 | 14.07 | 16.2 | 7.6  | 9.9   | 6.0   |              |
| 2 out-of-gamut vivid   | 24  | 12.38  | 15.91 | 12.38 | 14.07 | 16.2 | 7.6  | 17.9  | 6.0   |              |
| 3 neutrals and pastels | 4   | 8.62   | 15.95 | 7.79  | 3.76  | 57.2 | 4.0  | 0.6   | 1.8   |              |
| 3 neutrals and pastels | 8   | 7.97   | 13.17 | 7.79  | 3.41  | 52.3 | 7.6  | 3.3   | 2.8   |              |
| 3 neutrals and pastels | 16  | 7.79   | 12.06 | 7.79  | 3.31  | 50.0 | 9.5  | 10.4  | 3.6   |              |
| 3 neutrals and pastels | 24  | 7.79   | 12.06 | 7.79  | 3.31  | 50.0 | 9.5  | 18.4  | 3.6   |              |
| 4 Lambert ramps        | 4   | 9.91   | 13.25 | 9.69  | 8.50  | 17.2 | 4.0  | 0.8   | 3.1   | 13.24 (1.61) |
| 4 Lambert ramps        | 8   | 9.76   | 12.83 | 9.69  | 8.73  | 17.2 | 7.9  | 3.3   | 4.6   | 14.37 (1.61) |
| 4 Lambert ramps        | 16  | 9.79   | 13.02 | 9.69  | 8.92  | 17.4 | 7.8  | 11.1  | 4.8   | 16.84 (1.61) |
| 4 Lambert ramps        | 24  | 9.75   | 13.01 | 9.69  | 8.49  | 17.0 | 7.9  | 19.0  | 4.9   | 16.88 (1.61) |
| 5 edge blends          | 4   | 8.03   | 11.80 | 8.02  | 5.39  | 9.6  | 4.0  | 0.0   | 4.0   |              |
| 5 edge blends          | 8   | 8.02   | 11.80 | 8.02  | 5.38  | 9.6  | 7.0  | 2.3   | 5.8   |              |
| 5 edge blends          | 16  | 8.02   | 11.80 | 8.02  | 5.38  | 9.6  | 7.4  | 10.3  | 5.8   |              |
| 5 edge blends          | 24  | 8.02   | 11.80 | 8.02  | 5.38  | 9.6  | 7.4  | 18.3  | 5.8   |              |
| 6 noise textures       | 4   | 10.69  | 16.07 | 9.48  | 7.30  | 24.4 | 4.0  | 0.5   | 3.4   |              |
| 6 noise textures       | 8   | 10.37  | 15.53 | 9.48  | 7.47  | 23.8 | 8.0  | 2.3   | 5.6   |              |
| 6 noise textures       | 16  | 10.06  | 14.94 | 9.48  | 7.15  | 22.0 | 16.0 | 6.5   | 9.3   |              |
| 6 noise textures       | 24  | 9.95   | 14.74 | 9.48  | 6.91  | 21.7 | 24.0 | 11.4  | 12.3  |              |
