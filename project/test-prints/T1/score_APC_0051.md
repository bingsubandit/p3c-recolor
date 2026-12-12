# T1 score

Photo ../data/photos/APC_0051.dng (dng; readDngFile maxDim 2400 (linear sRGB, upright by the Orientation tag)); camera tilt 0.38 deg, fit rms 3.30 px. Flagged as shadowed: none. Not scored because of the flags: none.

Primary: median absolute error of the terminal reflectance over 10 counted unit-channel pairs.

| Model     | median abs err (counted) | median abs err (all pairs, reported) | median dE00 (secondary) |
| --------- | ------------------------ | ------------------------------------ | ----------------------- |
| planar    | 0.2884                   | 0.7031                               | 7.11                    |
| atomic    | 0.7107                   | 2.3966                               | 7.91                    |
| enclosure | 0.4091                   | 0.6670                               | 8.07                    |

Chosen by the rule: **planar**.

| Unit              | x_eff (r g b)         | counted          | err planar           | err atomic           | err enclosure        |
| ----------------- | --------------------- | ---------------- | -------------------- | -------------------- | -------------------- |
| cap M             | 0.4121 0.7828 -3.1947 | true,false,true  | 0.2177 0.7202 3.3710 | 0.7826 2.7096 2.5076 | 0.3054 0.7684 3.2510 |
| cap C             | -8.0939 0.5668 0.5470 | false,true,true  | 8.1368 0.4056 0.2521 | 6.0510 1.2286 0.4906 | 8.1061 0.4991 0.3780 |
| cap Y30W70        | 0.7594 0.6685 NaN     | true,true,false  | 0.2453 0.0936 NaN    | 0.2084 0.0601 NaN    | 0.4402 0.3279 NaN    |
| cap M cavity 6    | 0.1684 0.3580 -4.2201 | true,false,false | 0.0260 0.2954 4.3964 | 0.6388 2.2857 3.5040 | 0.0315 0.3357 4.3000 |
| cap M cavity 18   | -0.4915 3.4777 7.5841 | true,false,false | 0.6860 3.4151 7.4078 | 0.2640 5.4041 8.2448 | 0.5657 3.4691 7.5484 |
| swap M cap over C | 0.3758 -5.4574 2.9373 | true,false,true  | 0.3247 5.5999 2.6546 | 1.6912 4.1292 2.9970 | 0.3637 5.5251 2.7683 |
