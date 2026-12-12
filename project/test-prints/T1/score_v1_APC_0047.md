# T1 frozen v1 check

Photo ../data/photos/APC_0047.dng (dng; sha256 9bf82f38b0e520eb88889130a853074cec4e5cfa7d82937b649a775b83b6a9e9); camera tilt 42.15 deg, fit rms 3.89 px.

Normalisation: per channel q = (raw - K pad) / (W pad - K pad) of the unit's own row, v = q (0.85 - Kbase) + Kbase with Kbase = (0.0221, 0.0223, 0.0255) (normalizeLin 'kw' of src/lib/calibration/measure.ts, gamma 1), then linear sRGB to hex (src/lib/color.ts) and dE00 (D65).
Prediction: calibratedLin(shippedModel(), recipe, angle 90, 4000 photons) of scripts/benchLib.ts (as tools/bench.py / scripts/bench_ours.ts: baked recipes.json table, else seed 7), no black patch.
Not scored (shadow flags): none.

| Unit              | recipe (as printed) | measured hex | predicted hex | dE00 |
| ----------------- | ------------------- | ------------ | ------------- | ---- |
| cap M             | M                   | #B55888      | #CA4681       | 5.10 |
| cap C             | C                   | #3891C9      | #4293DE       | 4.01 |
| cap Y30W70        | Y30W70              | #DDDA8B      | #EDE684       | 4.31 |
| cap M cavity 6    | M                   | #A2356F      | #CA4681       | 9.94 |
| cap M cavity 18   | M                   | #B22777      | #CA4681       | 8.83 |
| swap M cap over C | M                   | #A04B81      | #CA4681       | 9.14 |

Median dE00 over 6 units: **6.96**
