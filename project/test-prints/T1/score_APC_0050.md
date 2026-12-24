# T1 score

Photo ../data/photos/APC_0050.dng (dng; readDngFile maxDim 2400 (linear sRGB, upright by the Orientation tag)); camera tilt 14.31 deg, fit rms 2.49 px. Flagged as shadowed: none. Not scored because of the flags: none.

Primary: median absolute error of the terminal reflectance over 11 counted unit-channel pairs.

| Model     | median abs err (counted) | median abs err (all pairs, reported) | median dE00 (secondary) |
| --------- | ------------------------ | ------------------------------------ | ----------------------- |
| planar    | 0.1335                   | 0.6587                               | 7.96                    |
| atomic    | 0.7785                   | 1.7462                               | 11.57                   |
| enclosure | 0.2405                   | 0.6844                               | 8.53                    |

Chosen by the rule: **planar**.

| Unit              | x_eff (r g b)            | counted          | err planar             | err atomic             | err enclosure          |
| ----------------- | ------------------------ | ---------------- | ---------------------- | ---------------------- | ---------------------- |
| cap M             | 0.3280 9.2472 0.3157     | true,false,true  | 0.1335 9.1845 0.1394   | 0.6985 11.1740 1.0028  | 0.2212 9.2327 0.2594   |
| cap C             | -20.0019 0.1702 0.3371   | false,true,true  | 20.0448 0.0089 0.0422  | 17.9590 0.8320 0.2807  | 20.0140 0.1025 0.1681  |
| cap Y30W70        | 0.5892 0.5465 NaN        | true,true,false  | 0.0751 0.0284 NaN      | 0.0383 0.0619 NaN      | 0.2700 0.2059 NaN      |
| cap M cavity 6    | 0.3081 10.5849 1.1330    | true,false,true  | 0.1137 10.5223 0.9567  | 0.7785 12.5126 1.8491  | 0.1712 10.5626 1.0531  |
| cap M cavity 18   | -0.1663 18.1890 -19.2505 | true,false,false | 0.3607 18.1263 19.4268 | 0.0612 20.1154 18.5898 | 0.2405 18.1804 19.2863 |
| swap M cap over C | 0.3279 9.9749 2.0922     | true,false,true  | 0.2768 9.8324 1.8094   | 1.6432 11.3031 2.1519  | 0.3157 9.9073 1.9231   |
