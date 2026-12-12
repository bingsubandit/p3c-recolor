# T1 frozen v1 check

Photo ../data/photos/APC_0051.dng (dng; sha256 c5b67a775a6ae392cba3fa94c27d65f88923b923be99846ce4db53668e8e9579); camera tilt 0.38 deg, fit rms 3.30 px.

Normalisation: per channel q = (raw - K pad) / (W pad - K pad) of the unit's own row, v = q (0.85 - Kbase) + Kbase with Kbase = (0.0221, 0.0223, 0.0255) (normalizeLin 'kw' of src/lib/calibration/measure.ts, gamma 1), then linear sRGB to hex (src/lib/color.ts) and dE00 (D65).
Prediction: calibratedLin(shippedModel(), recipe, angle 90, 4000 photons) of scripts/benchLib.ts (as tools/bench.py / scripts/bench_ours.ts: baked recipes.json table, else seed 7), no black patch.
Not scored (shadow flags): none.

| Unit              | recipe (as printed) | measured hex | predicted hex | dE00  |
| ----------------- | ------------------- | ------------ | ------------- | ----- |
| cap M             | M                   | #BD4687      | #CA4681       | 4.08  |
| cap C             | C                   | #43A3E1      | #4293DE       | 5.82  |
| cap Y30W70        | Y30W70              | #F5EE97      | #EDE684       | 2.52  |
| cap M cavity 6    | M                   | #B44A86      | #CA4681       | 5.39  |
| cap M cavity 18   | M                   | #A2006A      | #CA4681       | 14.08 |
| swap M cap over C | M                   | #BB67A7      | #CA4681       | 10.42 |

Median dE00 over 6 units: **5.60**
