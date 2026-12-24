# T1 score

Photo ../data/photos/APC_0049.dng (dng; readDngFile maxDim 2400 (linear sRGB, upright by the Orientation tag)); camera tilt 49.55 deg, fit rms 4.17 px. Flagged as shadowed: none. Not scored because of the flags: none.

Primary: median absolute error of the terminal reflectance over 11 counted unit-channel pairs.

| Model     | median abs err (counted) | median abs err (all pairs, reported) | median dE00 (secondary) |
| --------- | ------------------------ | ------------------------------------ | ----------------------- |
| planar    | 0.3939                   | 0.4909                               | 4.54                    |
| atomic    | 0.9463                   | 1.5633                               | 7.59                    |
| enclosure | 0.5460                   | 0.6460                               | 4.92                    |

Chosen by the rule: **planar**.

| Unit              | x_eff (r g b)         | counted          | err planar           | err atomic            | err enclosure        |
| ----------------- | --------------------- | ---------------- | -------------------- | --------------------- | -------------------- |
| cap M             | 0.5758 4.1156 0.9615  | true,false,true  | 0.3814 4.0530 0.7853 | 0.9463 6.0424 1.6487  | 0.4691 4.1012 0.9053 |
| cap C             | -0.1100 0.6051 0.8329 | false,true,true  | 0.1529 0.4439 0.5379 | 1.9329 1.2669 0.7764  | 0.1222 0.5374 0.6639 |
| cap Y30W70        | 0.8652 0.9688 NaN     | true,true,false  | 0.3511 0.3939 NaN    | 0.3143 0.3604 NaN     | 0.5460 0.6282 NaN    |
| cap M cavity 6    | 0.1822 6.5221 -1.6886 | true,false,true  | 0.0123 6.4594 1.8648 | 0.6525 8.4498 0.9725  | 0.0452 6.4998 1.7685 |
| cap M cavity 18   | 0.1561 9.3371 -7.2789 | true,false,false | 0.0384 9.2744 7.4552 | 0.3836 11.2635 6.6182 | 0.0819 9.3285 7.3147 |
| swap M cap over C | 0.0621 0.5489 1.4182  | true,false,true  | 0.0110 0.4063 1.1355 | 1.3774 1.8770 1.4780  | 0.0499 0.4812 1.2492 |
