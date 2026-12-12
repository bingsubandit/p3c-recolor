# T1 score

Photo ../data/photos/APC_0048.dng (dng; readDngFile maxDim 2400 (linear sRGB, upright by the Orientation tag)); camera tilt 6.33 deg, fit rms 1.98 px. Flagged as shadowed: none. Not scored because of the flags: none.

Primary: median absolute error of the terminal reflectance over 14 counted unit-channel pairs.

| Model     | median abs err (counted) | median abs err (all pairs, reported) | median dE00 (secondary) |
| --------- | ------------------------ | ------------------------------------ | ----------------------- |
| planar    | 0.3225                   | 0.3465                               | 3.08                    |
| atomic    | 0.6671                   | 0.7203                               | 6.27                    |
| enclosure | 0.3571                   | 0.4849                               | 3.48                    |

Chosen by the rule: **planar**.

| Unit              | x_eff (r g b)           | counted         | err planar            | err atomic            | err enclosure         |
| ----------------- | ----------------------- | --------------- | --------------------- | --------------------- | --------------------- |
| cap M             | 0.2914 -8.4158 -0.5121  | true,false,true | 0.0969 8.4784 0.6884  | 0.6619 6.4890 0.1750  | 0.1846 8.4302 0.5684  |
| cap C             | -35.2314 -0.2723 0.5433 | false,true,true | 35.2744 0.4336 0.2483 | 33.1886 0.3895 0.4868 | 35.2436 0.3400 0.3742 |
| cap Y30W70        | 0.8334 0.9325 NaN       | true,true,false | 0.3193 0.3576 NaN     | 0.2824 0.3241 NaN     | 0.5142 0.5919 NaN     |
| cap M cavity 6    | 0.2397 -3.7957 0.0145   | true,true,true  | 0.0452 3.8584 0.1618  | 0.7100 1.8680 0.7305  | 0.1028 3.8180 0.0655  |
| cap M cavity 18   | 0.5298 -7.0389 0.0115   | true,false,true | 0.3353 7.1016 0.1647  | 0.7573 5.1125 0.6723  | 0.4556 7.0475 0.0242  |
| swap M cap over C | -0.1965 -3.9522 -0.0430 | true,true,true  | 0.2476 4.0947 0.3258  | 1.1188 2.6240 0.0167  | 0.2087 4.0199 0.2120  |
