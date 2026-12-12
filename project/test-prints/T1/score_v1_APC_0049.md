# T1 frozen v1 check

Photo ../data/photos/APC_0049.dng (dng; sha256 ce48cc44da67f35cdee195a7cfbb00dfad381781ce3ca3ba36adc12ec087de47); camera tilt 49.55 deg, fit rms 4.17 px.

Normalisation: per channel q = (raw - K pad) / (W pad - K pad) of the unit's own row, v = q (0.85 - Kbase) + Kbase with Kbase = (0.0221, 0.0223, 0.0255) (normalizeLin 'kw' of src/lib/calibration/measure.ts, gamma 1), then linear sRGB to hex (src/lib/color.ts) and dE00 (D65).
Prediction: calibratedLin(shippedModel(), recipe, angle 90, 4000 photons) of scripts/benchLib.ts (as tools/bench.py / scripts/bench_ours.ts: baked recipes.json table, else seed 7), no black patch.
Not scored (shadow flags): none.

| Unit              | recipe (as printed) | measured hex | predicted hex | dE00 |
| ----------------- | ------------------- | ------------ | ------------- | ---- |
| cap M             | M                   | #C3498F      | #CA4681       | 4.09 |
| cap C             | C                   | #31A2EC      | #4293DE       | 5.43 |
| cap Y30W70        | Y30W70              | #F3F19A      | #EDE684       | 3.28 |
| cap M cavity 6    | M                   | #B34582      | #CA4681       | 5.41 |
| cap M cavity 18   | M                   | #B23879      | #CA4681       | 6.64 |
| swap M cap over C | M                   | #AF4C93      | #CA4681       | 8.22 |

Median dE00 over 6 units: **5.42**
