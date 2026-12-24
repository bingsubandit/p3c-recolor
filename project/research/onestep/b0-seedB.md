# B0 on seed set B (today's two-step: reducePalette + optimizeColor)

Table sha256 3ac1e9acd9191efe468faeb769f936cca1c7484c83a23830a9b44ae2130bac11; 48 cases; each cell is the mean over the cases of a class.
meanΔE / P95 = area-weighted ΔE00 of the printed prediction to the original colour; floor = N-free reach floor
(min ΔE00 to any candidate); ΔH = mean |ΔH'00|; hue = chroma-weighted CAM16 |Δh| in degrees; pal = palette size
returned; waste = N minus distinct recipes; ramp = largest output jump (input jump in brackets).

## simplicityPenalty 1

| class                  | N   | meanΔE | P95   | floor | ΔH    | hue  | pal  | waste | mixed | ramp         |
| ---------------------- | --- | ------ | ----- | ----- | ----- | ---- | ---- | ----- | ----- | ------------ |
| 1 reachable flats      | 4   | 2.15   | 7.69  | 0.51  | 1.65  | 3.6  | 3.6  | 0.4   | 3.6   |              |
| 1 reachable flats      | 8   | 0.63   | 1.24  | 0.51  | 0.37  | 1.3  | 5.6  | 2.4   | 5.6   |              |
| 1 reachable flats      | 16  | 0.63   | 1.24  | 0.51  | 0.37  | 1.3  | 5.6  | 10.4  | 5.6   |              |
| 1 reachable flats      | 24  | 0.63   | 1.24  | 0.51  | 0.37  | 1.3  | 5.6  | 18.4  | 5.6   |              |
| 2 out-of-gamut vivid   | 4   | 11.68  | 17.07 | 10.97 | 11.29 | 10.2 | 4.0  | 0.0   | 3.9   |              |
| 2 out-of-gamut vivid   | 8   | 11.20  | 15.54 | 10.97 | 10.72 | 9.2  | 7.6  | 1.5   | 6.4   |              |
| 2 out-of-gamut vivid   | 16  | 11.09  | 15.54 | 10.97 | 10.92 | 9.3  | 8.5  | 9.0   | 6.8   |              |
| 2 out-of-gamut vivid   | 24  | 11.09  | 15.54 | 10.97 | 10.92 | 9.3  | 8.5  | 17.0  | 6.8   |              |
| 3 neutrals and pastels | 4   | 9.22   | 14.57 | 8.43  | 3.62  | 34.9 | 4.0  | 0.1   | 2.1   |              |
| 3 neutrals and pastels | 8   | 8.63   | 13.08 | 8.43  | 3.32  | 29.0 | 7.9  | 2.6   | 3.4   |              |
| 3 neutrals and pastels | 16  | 8.51   | 13.08 | 8.43  | 3.23  | 28.4 | 9.0  | 10.3  | 3.8   |              |
| 3 neutrals and pastels | 24  | 8.51   | 13.08 | 8.43  | 3.23  | 28.4 | 9.0  | 18.3  | 3.8   |              |
| 4 Lambert ramps        | 4   | 7.79   | 11.77 | 7.53  | 5.78  | 9.0  | 4.0  | 0.5   | 3.3   | 15.18 (1.63) |
| 4 Lambert ramps        | 8   | 7.68   | 11.74 | 7.53  | 6.48  | 9.7  | 8.0  | 2.8   | 4.9   | 12.60 (1.63) |
| 4 Lambert ramps        | 16  | 7.68   | 11.80 | 7.53  | 6.27  | 9.3  | 8.6  | 10.9  | 4.8   | 13.87 (1.63) |
| 4 Lambert ramps        | 24  | 7.70   | 11.79 | 7.53  | 6.28  | 9.5  | 8.5  | 18.4  | 5.3   | 14.65 (1.63) |
| 5 edge blends          | 4   | 9.06   | 12.65 | 8.99  | 5.60  | 10.6 | 4.0  | 0.4   | 3.5   |              |
| 5 edge blends          | 8   | 9.05   | 12.65 | 8.99  | 5.59  | 10.6 | 6.9  | 1.9   | 6.0   |              |
| 5 edge blends          | 16  | 9.05   | 12.65 | 8.99  | 5.59  | 10.6 | 8.9  | 9.0   | 6.9   |              |
| 5 edge blends          | 24  | 9.05   | 12.65 | 8.99  | 5.59  | 10.6 | 9.0  | 17.0  | 6.9   |              |
| 6 noise textures       | 4   | 8.61   | 14.19 | 7.81  | 6.79  | 19.4 | 4.0  | 1.3   | 2.6   |              |
| 6 noise textures       | 8   | 8.31   | 13.33 | 7.81  | 6.59  | 20.6 | 8.0  | 3.3   | 4.6   |              |
| 6 noise textures       | 16  | 8.14   | 13.07 | 7.81  | 6.24  | 18.8 | 16.0 | 9.6   | 6.3   |              |
| 6 noise textures       | 24  | 8.14   | 13.06 | 7.81  | 6.08  | 17.9 | 23.5 | 16.1  | 7.6   |              |

## simplicityPenalty 0

| class                  | N   | meanΔE | P95   | floor | ΔH    | hue  | pal  | waste | mixed | ramp         |
| ---------------------- | --- | ------ | ----- | ----- | ----- | ---- | ---- | ----- | ----- | ------------ |
| 1 reachable flats      | 4   | 2.15   | 7.69  | 0.51  | 1.65  | 3.6  | 3.6  | 0.4   | 3.6   |              |
| 1 reachable flats      | 8   | 0.63   | 1.24  | 0.51  | 0.37  | 1.3  | 5.6  | 2.4   | 5.6   |              |
| 1 reachable flats      | 16  | 0.63   | 1.24  | 0.51  | 0.37  | 1.3  | 5.6  | 10.4  | 5.6   |              |
| 1 reachable flats      | 24  | 0.63   | 1.24  | 0.51  | 0.37  | 1.3  | 5.6  | 18.4  | 5.6   |              |
| 2 out-of-gamut vivid   | 4   | 11.56  | 16.87 | 10.97 | 11.53 | 12.9 | 4.0  | 0.0   | 4.0   |              |
| 2 out-of-gamut vivid   | 8   | 11.09  | 15.49 | 10.97 | 10.91 | 11.8 | 7.6  | 1.3   | 6.8   |              |
| 2 out-of-gamut vivid   | 16  | 10.97  | 15.41 | 10.97 | 11.00 | 11.6 | 8.5  | 8.9   | 7.0   |              |
| 2 out-of-gamut vivid   | 24  | 10.97  | 15.41 | 10.97 | 11.00 | 11.6 | 8.5  | 16.9  | 7.0   |              |
| 3 neutrals and pastels | 4   | 9.15   | 14.36 | 8.43  | 3.62  | 35.2 | 4.0  | 0.0   | 2.3   |              |
| 3 neutrals and pastels | 8   | 8.55   | 12.79 | 8.43  | 3.32  | 29.4 | 7.9  | 2.3   | 3.8   |              |
| 3 neutrals and pastels | 16  | 8.43   | 12.69 | 8.43  | 3.21  | 28.6 | 9.0  | 9.8   | 4.3   |              |
| 3 neutrals and pastels | 24  | 8.43   | 12.69 | 8.43  | 3.21  | 28.6 | 9.0  | 17.8  | 4.3   |              |
| 4 Lambert ramps        | 4   | 7.79   | 11.77 | 7.53  | 5.80  | 9.0  | 4.0  | 0.4   | 3.4   | 15.18 (1.63) |
| 4 Lambert ramps        | 8   | 7.63   | 11.73 | 7.53  | 6.33  | 9.5  | 8.0  | 2.5   | 5.3   | 13.15 (1.63) |
| 4 Lambert ramps        | 16  | 7.61   | 11.62 | 7.53  | 6.19  | 9.2  | 8.6  | 10.5  | 5.3   | 13.51 (1.63) |
| 4 Lambert ramps        | 24  | 7.64   | 11.60 | 7.53  | 6.45  | 9.8  | 8.5  | 18.3  | 5.5   | 14.71 (1.63) |
| 5 edge blends          | 4   | 9.01   | 12.61 | 8.99  | 6.13  | 11.2 | 4.0  | 0.3   | 3.8   |              |
| 5 edge blends          | 8   | 9.00   | 12.61 | 8.99  | 6.12  | 11.2 | 6.9  | 1.8   | 6.3   |              |
| 5 edge blends          | 16  | 9.00   | 12.61 | 8.99  | 6.12  | 11.2 | 8.9  | 8.8   | 7.3   |              |
| 5 edge blends          | 24  | 9.00   | 12.61 | 8.99  | 6.12  | 11.2 | 9.0  | 16.5  | 7.5   |              |
| 6 noise textures       | 4   | 8.55   | 13.97 | 7.81  | 6.38  | 19.0 | 4.0  | 1.0   | 3.0   |              |
| 6 noise textures       | 8   | 8.28   | 13.31 | 7.81  | 6.30  | 17.7 | 8.0  | 3.0   | 5.0   |              |
| 6 noise textures       | 16  | 8.12   | 12.92 | 7.81  | 6.26  | 18.8 | 16.0 | 9.4   | 6.6   |              |
| 6 noise textures       | 24  | 8.08   | 12.88 | 7.81  | 6.03  | 17.6 | 23.5 | 16.1  | 7.8   |              |
