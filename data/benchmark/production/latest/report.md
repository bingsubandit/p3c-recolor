# Production scorecard

Mode quick, commit 2badb2a. Photons: reference 4000 (the shipped slope photons of the estimate; calibrated arms: defaultPhotons of 3 workers), lower bound 2000.
Targets input: frozen targets-v2 data/benchmark/production/targets/dec13/targets-v2.json sha256 c540bba67fc298fb8cd6fd864775b311fc3a818639d2ac81f39bfa92b4196272 and mask-v2 data/benchmark/production/targets/dec13/mask-v2.json sha256 5d31ac82a6b36f4405a8a6aea8a1ac858bc4aed2877e0e9a5818ed7cd9908a86 (pinned by data/benchmark/production/targets/HASHES.md; 4 accepted photos, detector back-lit-dll-2026-12-15-gn-converged), no photo read.
Primary convention bW* 0.85, bK* 0.02 (continuity with the registered scores; not derived); sensitivity published colours of the assigned references: W #FFFFFF, K #0d110e.
Fit search of the app's calibration (library default in this build): coord.
Prediction configuration: prediction-config-v0, sha256 df3ca58ddf626532cd199828128b575543ce22d8a5d93488dabd38f169788656 (24 items, 11 open).

**The Dec 13 card is opened development data, not a held-out score.** card-2026-12-13: development. Every score below is development data: the card influenced the design of the estimate route and is fit data for the calibrated one, so none of it is a validation or held-out result.
Comparators (Bambu FilamentMixer, Prusa ColorMix as published and refit) are hex-only formulas scored on the same frozen targets and mask; the Prusa refit constants come from Prusa's own fitting set only.

## estimate: production estimate from hex + TD, 4000 photons

Route lib/filaments.buildSetTable (the shipped estimate path and constants), piece recipes only, then optimizer.predictedLin. Photons 4000, workers 3, seed 7, run on main-thread. Predictions sha256 b9efcd52725a368943d8a1cbb6dd4c14f0f08c12a4f81971e8e63b22458f6cee.
Status of the scored regions: development (opened data, never validation).

| stratum | n | median | p90 | worst | recipes | prints | photos | excluded | sensitivity median |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| all | 16 | 9.23 | 18.59 | 25.09 | 16 | 1 | 4 | 0 | 10.16 |
| ordinary-wall | 10 | 7.27 | 9.47 | 9.88 | 10 | 1 | 4 | 0 | 7.61 |
| dark | 6 | 16.50 | 22.62 (descriptive) | 25.09 | 6 | 1 | 4 | 0 | 18.20 |
| low-dose | unknown | - | - | - | - | - | - | 0 | - |
| slope | unknown | - | - | - | - | - | - | 0 | - |
| top | unknown | - | - | - | - | - | - | 0 | - |
| transparent | unknown | - | - | - | - | - | - | 0 | - |
| family:PLA | 16 | 9.23 | 18.59 | 25.09 | 16 | 1 | 4 | 0 | 10.16 |

- low-dose: unknown. no region of this stratum exists in the scored pieces (any component below minFractionAt(layer) = 0.024 mm / layer height (D5))
- slope: unknown. no region of this stratum exists in the scored pieces (surface slope in the registry)
- top: unknown. no region of this stratum exists in the scored pieces (surface top: faces flatter than 30 degrees (D5))
- transparent: unknown. no region of this stratum exists in the scored pieces (surface transparent in the registry)

## E0: linear mix of the filament hexes (quick preview)

Route lib/filaments.quickTable. Photons n/a, workers n/a, seed n/a, run on main-thread. Predictions sha256 9e9e95a5adb286f0c5b8ba51bd095e492cdb77e78bf1aef6cb2678c8b26899ba.
Status of the scored regions: development (opened data, never validation).

| stratum | n | median | p90 | worst | recipes | prints | photos | excluded | sensitivity median |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| all | 16 | 25.39 | 46.31 | 58.02 | 16 | 1 | 4 | 0 | 27.62 |
| ordinary-wall | 10 | 14.09 | 27.44 | 29.66 | 10 | 1 | 4 | 0 | 15.19 |
| dark | 6 | 37.28 | 52.88 (descriptive) | 58.02 | 6 | 1 | 4 | 0 | 42.16 |
| low-dose | unknown | - | - | - | - | - | - | 0 | - |
| slope | unknown | - | - | - | - | - | - | 0 | - |
| top | unknown | - | - | - | - | - | - | 0 | - |
| transparent | unknown | - | - | - | - | - | - | 0 | - |
| family:PLA | 16 | 25.39 | 46.31 | 58.02 | 16 | 1 | 4 | 0 | 27.62 |

- low-dose: unknown. no region of this stratum exists in the scored pieces (any component below minFractionAt(layer) = 0.024 mm / layer height (D5))
- slope: unknown. no region of this stratum exists in the scored pieces (surface slope in the registry)
- top: unknown. no region of this stratum exists in the scored pieces (surface top: faces flatter than 30 degrees (D5))
- transparent: unknown. no region of this stratum exists in the scored pieces (surface transparent in the registry)

## bambu: Bambu Studio FilamentMixer (polynomial on hex, as published)

Route tools/bench/comparators.py (bambu; formula of tools/bench/bmm.py), then lib/optimizer.predictedLin on a table with one colour per recipe. Photons n/a, workers n/a, seed n/a, run on main-thread. Predictions sha256 f765ac6bbb64f2f9e8ad517e8ad898965405918c7f2c1de2b3cb844335642fd7.
Status of the scored regions: development (opened data, never validation).

| stratum | n | median | p90 | worst | recipes | prints | photos | excluded | sensitivity median |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| all | 16 | 14.94 | 29.89 | 48.01 | 16 | 1 | 4 | 0 | 16.21 |
| ordinary-wall | 10 | 8.45 | 16.74 | 17.84 | 10 | 1 | 4 | 0 | 8.91 |
| dark | 6 | 25.30 | 41.10 (descriptive) | 48.01 | 6 | 1 | 4 | 0 | 29.19 |
| low-dose | unknown | - | - | - | - | - | - | 0 | - |
| slope | unknown | - | - | - | - | - | - | 0 | - |
| top | unknown | - | - | - | - | - | - | 0 | - |
| transparent | unknown | - | - | - | - | - | - | 0 | - |
| family:PLA | 16 | 14.94 | 29.89 | 48.01 | 16 | 1 | 4 | 0 | 16.21 |

- low-dose: unknown. no region of this stratum exists in the scored pieces (any component below minFractionAt(layer) = 0.024 mm / layer height (D5))
- slope: unknown. no region of this stratum exists in the scored pieces (surface slope in the registry)
- top: unknown. no region of this stratum exists in the scored pieces (surface top: faces flatter than 30 degrees (D5))
- transparent: unknown. no region of this stratum exists in the scored pieces (surface transparent in the registry)

## prusa: Prusa ColorMix (Yule-Nielsen n=3 plus corrections, as published)

Route tools/bench/comparators.py (prusa; formula of tools/bench/prusa.py), then lib/optimizer.predictedLin on a table with one colour per recipe. Photons n/a, workers n/a, seed n/a, run on main-thread. Predictions sha256 3dedd33da2dcfe9a65b07d84816f621e775f6e1178ec9752cd216bb35cac2c19.
Status of the scored regions: development (opened data, never validation).

| stratum | n | median | p90 | worst | recipes | prints | photos | excluded | sensitivity median |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| all | 16 | 11.00 | 26.96 | 44.03 | 16 | 1 | 4 | 0 | 12.63 |
| ordinary-wall | 10 | 9.63 | 16.63 | 20.66 | 10 | 1 | 4 | 0 | 10.22 |
| dark | 6 | 22.44 | 37.36 (descriptive) | 44.03 | 6 | 1 | 4 | 0 | 24.96 |
| low-dose | unknown | - | - | - | - | - | - | 0 | - |
| slope | unknown | - | - | - | - | - | - | 0 | - |
| top | unknown | - | - | - | - | - | - | 0 | - |
| transparent | unknown | - | - | - | - | - | - | 0 | - |
| family:PLA | 16 | 11.00 | 26.96 | 44.03 | 16 | 1 | 4 | 0 | 12.63 |

- low-dose: unknown. no region of this stratum exists in the scored pieces (any component below minFractionAt(layer) = 0.024 mm / layer height (D5))
- slope: unknown. no region of this stratum exists in the scored pieces (surface slope in the registry)
- top: unknown. no region of this stratum exists in the scored pieces (surface top: faces flatter than 30 degrees (D5))
- transparent: unknown. no region of this stratum exists in the scored pieces (surface transparent in the registry)

## prusa-refit: Prusa ColorMix refit (eleven constants fitted on Prusa's fitting set only)

Route tools/bench/comparators.py (prusa_refit; formula of tools/bench/prusa.py), then lib/optimizer.predictedLin on a table with one colour per recipe. Photons n/a, workers n/a, seed n/a, run on main-thread. Predictions sha256 8e732aeb6eedbff4acefd07425d79392b98d2d044daa27d00998436215a9b4f7.
Status of the scored regions: development (opened data, never validation).

| stratum | n | median | p90 | worst | recipes | prints | photos | excluded | sensitivity median |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| all | 16 | 11.40 | 26.81 | 44.16 | 16 | 1 | 4 | 0 | 13.19 |
| ordinary-wall | 10 | 9.57 | 15.45 | 19.53 | 10 | 1 | 4 | 0 | 10.18 |
| dark | 6 | 22.18 | 37.44 (descriptive) | 44.16 | 6 | 1 | 4 | 0 | 24.74 |
| low-dose | unknown | - | - | - | - | - | - | 0 | - |
| slope | unknown | - | - | - | - | - | - | 0 | - |
| top | unknown | - | - | - | - | - | - | 0 | - |
| transparent | unknown | - | - | - | - | - | - | 0 | - |
| family:PLA | 16 | 11.40 | 26.81 | 44.16 | 16 | 1 | 4 | 0 | 13.19 |

- low-dose: unknown. no region of this stratum exists in the scored pieces (any component below minFractionAt(layer) = 0.024 mm / layer height (D5))
- slope: unknown. no region of this stratum exists in the scored pieces (surface slope in the registry)
- top: unknown. no region of this stratum exists in the scored pieces (surface top: faces flatter than 30 degrees (D5))
- transparent: unknown. no region of this stratum exists in the scored pieces (surface transparent in the registry)

Ranking by median of all scored regions: primary estimate < prusa < prusa-refit < bambu < E0; sensitivity estimate < prusa < prusa-refit < bambu < E0; convention-sensitive: false.

## Metric slots

| slot | status | detail |
| --- | --- | --- |
| prediction-error | value | estimate: n 16, median 9.23, p90 18.59, worst 25.09; E0: n 16, median 25.39, p90 46.31, worst 58.02; bambu: n 16, median 14.94, p90 29.89, worst 48.01; prusa: n 16, median 11.00, p90 26.96, worst 44.03; prusa-refit: n 16, median 11.40, p90 26.81, worst 44.16 |
| individual-errors | value | 5 entries, in manifest.json |
| signed-residuals | value | 5 entries, in manifest.json |
| median | value | 5 entries, in manifest.json |
| p90 | value | 5 entries, in manifest.json |
| worst | value | 5 entries, in manifest.json |
| distinct-recipes | value | 5 entries, in manifest.json |
| independent-prints | value | 5 entries, in manifest.json |
| photons-and-photos | value | [{"arm":"estimate","photos":4},{"arm":"E0","photos":4},{"arm":"bambu","photos":4},{"arm":"prusa","photos":4},{"arm":"prusa-refit","photos":4}] |
| exclusions | value | {"count":0,"references":9,"byKind":{"reference":9}} |
| calibrated-prediction-error | unknown | the calibrated run data/benchmark/production/calibrated/run-2026-12-16b is merged (repeatability and fit time only): the card cells are fit data for it, so no card figure can be a prediction error, and no piece with unseen recipes exists yet |
| gamut-assignment-error | value | 5 fields, in manifest.json |
| target-to-print-error | unknown | no optimizer-chosen recipe was printed |
| repeatability-capture | value | {"regions":16,"median":2.7013563999234984,"worst":9.907958759806384} |
| repeatability-calibration | value | 3 fields, in manifest.json |
| repeatability-print-to-print | unknown | one print of each design |
| cost-grams | value | {"main":15.214,"total":26.087} |
| cost-purge | value | {"purge":10.873} |
| cost-machine-time | value | {"print":8385.9,"flush":1987} |
| cost-fit-time | value | 5 fields, in manifest.json |
| cost-manual-minutes | unknown | never recorded |
| reliability-rejected-captures | value | {"count":0,"photos":[]} |
| reliability-unreadable-regions | value | 3 fields, in manifest.json |
| reliability-failed-exports | value | 5 fields, in manifest.json |
| sliced-recipe-agreement | unknown | no headless Bambu slice of an exported file was parsed; check_3mf.py checks the structure only, not what the slicer prints |

## Calibrated run (merged, descriptive)

Run data/benchmark/production/calibrated/run-2026-12-16b (commit 415e137, manifest sha256 09f8833a0cad613ed9407060c099ad7e9d8093cdfd4ee88792406824fa08af86): 12 of 12 fits ok, photon levels 2800, 2000, fit search coord, predict route predict-v1. descriptive repeatability, n = 2 independent capture sets; no prediction-error claim (the card is fit data).

| comparison group | pair | n | median | p90 | max |
| --- | --- | --- | --- | --- | --- |
| independent pairs, 2000 photons | pairA vs pairB | 80 | 4.01 | 7.16 | 8.63 |
| independent pairs, 2800 photons | pairA vs pairB | 80 | 4.01 | 7.16 | 8.63 |
| independent single photos, 2000 photons | s0056 vs s0057 | 80 | 3.40 | 7.71 | 10.33 |
| independent single photos, 2000 photons | s0056 vs s0059 | 80 | 3.14 | 5.87 | 13.09 |
| independent single photos, 2000 photons | s0057 vs s0060 | 80 | 2.17 | 5.09 | 10.98 |
| independent single photos, 2000 photons | s0059 vs s0060 | 80 | 2.31 | 5.37 | 11.08 |
| independent single photos, 2800 photons | s0056 vs s0057 | 80 | 3.40 | 7.71 | 10.33 |
| independent single photos, 2800 photons | s0056 vs s0059 | 80 | 3.14 | 5.87 | 13.09 |
| independent single photos, 2800 photons | s0057 vs s0060 | 80 | 2.17 | 5.09 | 10.98 |
| independent single photos, 2800 photons | s0059 vs s0060 | 80 | 2.31 | 5.37 | 11.08 |

## Gamut and assignment error (dE00)

Fixed target list data/benchmark/production/assign/targets-v1.json (sha256 dc5f8ea27927cdbc6c699c961364cdbffd6bdd0f12a62e41acafe2888b7bfe9e); the production one-step solve per arm table. Errors of the tables' own predictions: nothing was printed, so this is not a target-to-print error.

| arm | targets | outside gamut | recipes | gamut median / p90 / worst | assignment median / p90 / worst | total median / p90 / worst |
| --- | --- | --- | --- | --- | --- | --- |
| estimate | 125 | 110 (> 1.3) | 95 | 9.03 / 16.95 / 20.14 | 2.37 / 7.70 / 12.11 | 10.29 / 17.55 / 21.49 |
| E0 | 125 | 113 (> 1.3) | 85 | 11.99 / 21.57 / 25.80 | 2.36 / 6.97 / 15.81 | 13.75 / 23.06 / 27.33 |
| bambu | 125 | 90 (> 1.3) | 112 | 3.56 / 10.96 / 14.80 | 1.66 / 6.15 / 9.99 | 5.44 / 11.60 / 15.04 |
| prusa | 125 | 97 (> 1.3) | 108 | 6.18 / 15.05 / 17.00 | 1.87 / 4.95 / 9.65 | 7.00 / 15.83 / 17.44 |
| prusa-refit | 125 | 97 (> 1.3) | 108 | 6.09 / 14.87 / 16.39 | 1.82 / 4.95 / 9.73 | 7.20 / 15.61 / 17.68 |

## Exports

Bundled painted cube app/tests/fixtures/files/painted_cube.3mf: 5 exports (one per arm table), 5 failed. A failure is a thrown export, a check_3mf.py that does not print OK, or an export guard that sees a changed colour.

| arm | result | check_3mf | warnings | guard: colours changed | recipes hash | sha256 |
| --- | --- | --- | --- | --- | --- | --- |
| estimate | FAILED: Can't find end of central directory : is this a zip file ? If it is, see https://stuk.github.io/jszip/documentation/howto/read_zip.html | - | 0 | - | - | - |
| E0 | FAILED: Can't find end of central directory : is this a zip file ? If it is, see https://stuk.github.io/jszip/documentation/howto/read_zip.html | - | 0 | - | - | - |
| bambu | FAILED: Can't find end of central directory : is this a zip file ? If it is, see https://stuk.github.io/jszip/documentation/howto/read_zip.html | - | 0 | - | - | - |
| prusa | FAILED: Can't find end of central directory : is this a zip file ? If it is, see https://stuk.github.io/jszip/documentation/howto/read_zip.html | - | 0 | - | - | - |
| prusa-refit | FAILED: Can't find end of central directory : is this a zip file ? If it is, see https://stuk.github.io/jszip/documentation/howto/read_zip.html | - | 0 | - | - | - |
