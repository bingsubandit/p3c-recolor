# T1 frozen v1 check

Photo ../data/photos/APC_0052.dng (dng; sha256 cf7d515b321817b0b5bc12797a50c8e1e630977984639059c6a02fd7cdfc9c95); camera tilt 46.72 deg, fit rms 3.96 px.

Normalisation: per channel q = (raw - K pad) / (W pad - K pad) of the unit's own row, v = q (0.85 - Kbase) + Kbase with Kbase = (0.0221, 0.0223, 0.0255) (normalizeLin 'kw' of src/lib/calibration/measure.ts, gamma 1), then linear sRGB to hex (src/lib/color.ts) and dE00 (D65).
Prediction: calibratedLin(shippedModel(), recipe, angle 90, 4000 photons) of scripts/benchLib.ts (as tools/bench.py / scripts/bench_ours.ts: baked recipes.json table, else seed 7), no black patch.
Not scored (shadow flags): none.

| Unit              | recipe (as printed) | measured hex | predicted hex | dE00  |
| ----------------- | ------------------- | ------------ | ------------- | ----- |
| cap M             | M                   | #AF4D85      | #CA4681       | 6.00  |
| cap C             | C                   | #3290D1      | #4293DE       | 2.84  |
| cap Y30W70        | Y30W70              | #DFDE87      | #EDE684       | 3.12  |
| cap M cavity 6    | M                   | #A9407C      | #CA4681       | 7.90  |
| cap M cavity 18   | M                   | #B94184      | #CA4681       | 4.97  |
| swap M cap over C | M                   | #9A4680      | #CA4681       | 10.77 |

Median dE00 over 6 units: **5.49**
