# T1 score

Photo ../data/photos/APC_0052.dng (dng; readDngFile maxDim 2400 (linear sRGB, upright by the Orientation tag)); camera tilt 46.72 deg, fit rms 3.96 px. Flagged as shadowed: none. Not scored because of the flags: none.

Primary: median absolute error of the terminal reflectance over 12 counted unit-channel pairs.

| Model     | median abs err (counted) | median abs err (all pairs, reported) | median dE00 (secondary) |
| --------- | ------------------------ | ------------------------------------ | ----------------------- |
| planar    | 0.4368                   | 0.9768                               | 2.27                    |
| atomic    | 1.0683                   | 1.5942                               | 4.79                    |
| enclosure | 0.5436                   | 1.0818                               | 2.77                    |

Chosen by the rule: **planar**.

| Unit              | x_eff (r g b)         | counted         | err planar            | err atomic            | err enclosure         |
| ----------------- | --------------------- | --------------- | --------------------- | --------------------- | --------------------- |
| cap M             | 0.6328 13.6898 1.7439 | true,false,true | 0.4384 13.6271 1.5677 | 1.0033 15.6165 2.4311 | 0.5260 13.6753 1.6877 |
| cap C             | -2.1299 0.4058 0.7302 | false,true,true | 2.1728 0.2446 0.4352  | 0.0871 1.0677 0.6737  | 2.1421 0.3382 0.5612  |
| cap Y30W70        | 0.6669 0.7355 NaN     | true,true,false | 0.1528 0.1607 NaN     | 0.1159 0.1271 NaN     | 0.3477 0.3950 NaN     |
| cap M cavity 6    | 0.4790 15.8767 1.0253 | true,false,true | 0.2845 15.8141 0.8490 | 0.9493 17.8044 1.7414 | 0.3421 15.8544 0.9454 |
| cap M cavity 18   | 0.8415 15.4126 1.7084 | true,false,true | 0.6471 15.3500 1.5322 | 1.0690 17.3391 2.3692 | 0.7673 15.4041 1.6727 |
| swap M cap over C | 0.0770 14.2045 1.3873 | true,false,true | 0.0258 14.0620 1.1045 | 1.3923 15.5327 1.4470 | 0.0648 14.1369 1.2183 |
