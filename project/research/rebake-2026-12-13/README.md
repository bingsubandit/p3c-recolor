# Engine 90-degree column of the built-in table (Dec 13): NOT switched

`recipes.engine90.json` is `app/src/assets/recipes.json` (sha256 3ac1e9acd9191efe468faeb769f936cca1c7484c83a23830a9b44ae2130bac11) with the 90-degree column re-baked on the engine at 0.43 dE00 (sims/rebake/table90.sim.ts, GitHub run 49077678709, 24 shards, 92.9 M photons, 734 cpu-s on the runners). Slope columns unchanged.

Locked sets, old table against new (sims/rebake/locked_table.sim.ts; `locked_table_*.json` hold the per-row dE00), median / p90:

| set                                                                                       | old          | new           |
| ----------------------------------------------------------------------------------------- | ------------ | ------------- |
| check print, paper norm. (11)                                                             | 3.68 / 5.67  | 4.12 / 5.90   |
| check print, paper K (11)                                                                 | 3.34 / 6.06  | 3.76 / 6.63   |
| model test print (28, in-sample for the shipped optics)                                   | 3.43 / 7.28  | 2.97 / 7.17   |
| quick black (6, partly in-sample)                                                         | 8.09 / 14.36 | 10.32 / 14.59 |
| Prusa holdout, uncalibrated (97), v1 kernel / engine (the table is not read on this path) | 8.27 / 16.74 | 8.25 / 17.12  |

The check print gets worse (7 of 11 swatches), so the table was not switched. The shipped optics (model_cone.json) were fitted through the v1 kernel; the engine on the same optics shifts white-heavy mixes bluer (b* about -1.6), which is a systematic difference, not Monte Carlo noise.
