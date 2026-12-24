# T1 score

Photo ../data/photos/APC_0047.dng (dng; readDngFile maxDim 2400 (linear sRGB, upright by the Orientation tag)); camera tilt 42.15 deg, fit rms 3.89 px. Flagged as shadowed: none. Not scored because of the flags: none.

Primary: median absolute error of the terminal reflectance over 15 counted unit-channel pairs.

| Model     | median abs err (counted) | median abs err (all pairs, reported) | median dE00 (secondary) |
| --------- | ------------------------ | ------------------------------------ | ----------------------- |
| planar    | 0.5036                   | 0.5578                               | 4.90                    |
| atomic    | 1.0169                   | 1.2315                               | 5.79                    |
| enclosure | 0.6239                   | 0.6719                               | 5.00                    |

Chosen by the rule: **planar**.

| Unit              | x_eff (r g b)          | counted         | err planar            | err atomic            | err enclosure         |
| ----------------- | ---------------------- | --------------- | --------------------- | --------------------- | --------------------- |
| cap M             | 0.7563 7.8622 1.6248   | true,true,true  | 0.5619 7.7995 1.4486  | 1.1268 9.7890 2.3120  | 0.6495 7.8477 1.5686  |
| cap C             | -3.9531 0.3551 0.6625  | false,true,true | 3.9961 0.1938 0.3676  | 1.9103 1.0169 0.6061  | 3.9653 0.2874 0.4935  |
| cap Y30W70        | 0.6329 0.7102 NaN      | true,true,false | 0.1188 0.1354 NaN     | 0.0820 0.1018 NaN     | 0.3137 0.3697 NaN     |
| cap M cavity 6    | 0.3439 -2.4022 0.1778  | true,true,true  | 0.1494 2.4648 0.0015  | 0.8142 0.4745 0.8938  | 0.2070 2.4245 0.0978  |
| cap M cavity 18   | 0.6981 -17.4690 0.7300 | true,false,true | 0.5036 17.5316 0.5537 | 0.9256 15.5426 1.3907 | 0.6239 17.4776 0.6942 |
| swap M cap over C | 0.2710 5.8420 1.2764   | true,true,true  | 0.2198 5.6995 0.9937  | 1.5863 7.1702 1.3361  | 0.2588 5.7743 1.1074  |
