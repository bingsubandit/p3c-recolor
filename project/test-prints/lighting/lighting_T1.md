# T1 lighting robustness (K/W-normalised colour across photos)

Per unit: dE00 between each photo's K/W-normalised colour and the across-photo median (per-channel median of the linear value). Shadowed or excluded units are left out of the photo they are flagged in. Model-free.

Median over 12 units of the per-unit max: **6.22**; of the per-unit median: **3.00**.

| Photo       | lighting / angle                                                                                                                                                                                                                                                                                                                       | units | excluded | median dE00 | max dE00 |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | -------- | ----------- | -------- |
| T1_APC_0047 | Portrait photo taken obliquely from one side (oblique-overhead). The cap row with the tall column is the left column, the tall magenta column at the bottom. The photo may be rotated: go by the colours and the rows, not by the position on screen. (tilt 42.2 deg, fit 3.89 px)                                                     | 12    | 0        | 3.19        | 8.57     |
| T1_APC_0048 | Portrait photo taken from above on white paper. The cap row with the tall column is the left column, the tall magenta column at the bottom, so the black blocks are at the top. The photo may be rotated: go by the colours and the rows, not by the position on screen. (tilt 6.3 deg, fit 1.98 px)                                   | 12    | 0        | 3.31        | 6.85     |
| T1_APC_0049 | Landscape photo, low oblique view from the front: the cap row with the tall column is the front row (near the camera), the tall column at the right, black blocks at the left. Tops are seen at a grazing angle. The photo may be rotated: go by the colours and the rows, not by the position on screen. (tilt 49.6 deg, fit 4.17 px) | 12    | 0        | 1.55        | 2.81     |
| T1_APC_0050 | Landscape photo from above, slightly tilted, on white paper. The cap row with the tall column is the lower row, the tall column at the right, black blocks at the left. The photo may be rotated: go by the colours and the rows, not by the position on screen. (tilt 14.3 deg, fit 2.49 px)                                          | 12    | 0        | 4.12        | 9.83     |
| T1_APC_0051 | Landscape photo from above on white paper. The cap row with the tall column is the lower row, the tall column at the right, black blocks at the left. The photo may be rotated: go by the colours and the rows, not by the position on screen. (tilt 0.4 deg, fit 3.30 px)                                                             | 12    | 0        | 2.54        | 8.57     |
| T1_APC_0052 | Landscape photo, oblique view from the front above the table: the cap row with the tall column is the front row, the tall column at the right, black blocks at the left. The photo may be rotated: go by the colours and the rows, not by the position on screen. (tilt 46.7 deg, fit 3.96 px)                                         | 12    | 0        | 3.38        | 7.06     |

| Unit              | photos | max dE00 | median dE00 | per photo                                                                                                  |
| ----------------- | ------ | -------- | ----------- | ---------------------------------------------------------------------------------------------------------- |
| cap M             | 6      | 5.75     | 2.69        | T1_APC_0047 3.13, T1_APC_0048 3.97, T1_APC_0049 2.26, T1_APC_0050 5.75, T1_APC_0051 1.12, T1_APC_0052 1.71 |
| cap C             | 6      | 4.89     | 3.18        | T1_APC_0047 3.55, T1_APC_0048 2.65, T1_APC_0049 2.81, T1_APC_0050 4.89, T1_APC_0051 2.43, T1_APC_0052 3.99 |
| cap Y30W70        | 6      | 3.04     | 2.19        | T1_APC_0047 3.04, T1_APC_0048 0.33, T1_APC_0049 2.39, T1_APC_0050 1.31, T1_APC_0051 1.99, T1_APC_0052 2.72 |
| cap M cavity 6    | 6      | 9.83     | 2.56        | T1_APC_0047 6.22, T1_APC_0048 1.99, T1_APC_0049 0.62, T1_APC_0050 9.83, T1_APC_0051 0.71, T1_APC_0052 3.14 |
| cap M cavity 18   | 6      | 7.37     | 2.81        | T1_APC_0047 2.27, T1_APC_0048 4.05, T1_APC_0049 0.44, T1_APC_0050 2.13, T1_APC_0051 7.37, T1_APC_0052 3.36 |
| swap M cap over C | 6      | 8.96     | 3.54        | T1_APC_0047 2.94, T1_APC_0048 1.86, T1_APC_0049 1.64, T1_APC_0050 8.96, T1_APC_0051 8.57, T1_APC_0052 4.14 |
| tile M K          | 6      | 8.57     | 4.76        | T1_APC_0047 8.57, T1_APC_0048 5.35, T1_APC_0049 2.14, T1_APC_0050 3.48, T1_APC_0051 4.17, T1_APC_0052 6.55 |
| tile M W          | 6      | 7.18     | 4.60        | T1_APC_0047 7.18, T1_APC_0048 6.85, T1_APC_0049 0.43, T1_APC_0050 2.36, T1_APC_0051 0.36, T1_APC_0052 7.06 |
| tile C K          | 6      | 6.69     | 3.72        | T1_APC_0047 3.24, T1_APC_0048 5.70, T1_APC_0049 2.80, T1_APC_0050 6.69, T1_APC_0051 4.04, T1_APC_0052 3.40 |
| tile C W          | 6      | 4.76     | 3.99        | T1_APC_0047 3.83, T1_APC_0048 4.14, T1_APC_0049 1.45, T1_APC_0050 4.76, T1_APC_0051 1.99, T1_APC_0052 4.47 |
| tile Y30W70 K     | 6      | 3.25     | 2.22        | T1_APC_0047 2.39, T1_APC_0048 0.89, T1_APC_0049 0.85, T1_APC_0050 3.25, T1_APC_0051 2.64, T1_APC_0052 2.05 |
| tile Y30W70 W     | 6      | 3.51     | 1.40        | T1_APC_0047 2.05, T1_APC_0048 0.82, T1_APC_0049 0.76, T1_APC_0050 1.68, T1_APC_0051 3.51, T1_APC_0052 1.12 |
