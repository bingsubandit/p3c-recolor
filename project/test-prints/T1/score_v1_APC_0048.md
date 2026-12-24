# T1 frozen v1 check

Photo ../data/photos/APC_0048.dng (dng; sha256 367f3139cc06345539a7db7d8f85f18627ab69eb3bcae663e5399edf48bc198a); camera tilt 6.33 deg, fit rms 1.98 px.

Normalisation: per channel q = (raw - K pad) / (W pad - K pad) of the unit's own row, v = q (0.85 - Kbase) + Kbase with Kbase = (0.0221, 0.0223, 0.0255) (normalizeLin 'kw' of src/lib/calibration/measure.ts, gamma 1), then linear sRGB to hex (src/lib/color.ts) and dE00 (D65).
Prediction: calibratedLin(shippedModel(), recipe, angle 90, 4000 photons) of scripts/benchLib.ts (as tools/bench.py / scripts/bench_ours.ts: baked recipes.json table, else seed 7), no black patch.
Not scored (shadow flags): none.

| Unit              | recipe (as printed) | measured hex | predicted hex | dE00 |
| ----------------- | ------------------- | ------------ | ------------- | ---- |
| cap M             | M                   | #B5387F      | #CA4681       | 6.47 |
| cap C             | C                   | #1D95D1      | #4293DE       | 5.15 |
| cap Y30W70        | Y30W70              | #EDE897      | #EDE684       | 2.95 |
| cap M cavity 6    | M                   | #B35086      | #CA4681       | 4.96 |
| cap M cavity 18   | M                   | #C03F86      | #CA4681       | 4.10 |
| swap M cap over C | M                   | #A54F85      | #CA4681       | 8.17 |

Median dE00 over 6 units: **5.06**
