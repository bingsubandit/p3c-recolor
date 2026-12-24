# T1 frozen v1 check

Photo ../data/photos/APC_0050.dng (dng; sha256 a5c6beef89a7179ef983b9f0d5ccf1439b48d8e93fb6a63802b9901c0f4d05a7); camera tilt 14.31 deg, fit rms 2.49 px.

Normalisation: per channel q = (raw - K pad) / (W pad - K pad) of the unit's own row, v = q (0.85 - Kbase) + Kbase with Kbase = (0.0221, 0.0223, 0.0255) (normalizeLin 'kw' of src/lib/calibration/measure.ts, gamma 1), then linear sRGB to hex (src/lib/color.ts) and dE00 (D65).
Prediction: calibratedLin(shippedModel(), recipe, angle 90, 4000 photons) of scripts/benchLib.ts (as tools/bench.py / scripts/bench_ours.ts: baked recipes.json table, else seed 7), no black patch.
Not scored (shadow flags): none.

| Unit              | recipe (as printed) | measured hex | predicted hex | dE00  |
| ----------------- | ------------------- | ------------ | ------------- | ----- |
| cap M             | M                   | #BA6194      | #CA4681       | 6.97  |
| cap C             | C                   | #60A5E1      | #4293DE       | 5.72  |
| cap Y30W70        | Y30W70              | #EBE59D      | #EDE684       | 4.33  |
| cap M cavity 6    | M                   | #B96C9D      | #CA4681       | 9.71  |
| cap M cavity 18   | M                   | #A93373      | #CA4681       | 9.01  |
| swap M cap over C | M                   | #BA66AD      | #CA4681       | 11.52 |

Median dE00 over 6 units: **7.99**
