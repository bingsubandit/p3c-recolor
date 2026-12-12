# Match levels

Each colour layer shows how close the predicted print is to the wanted colour as a word, not a percentage. Code: `app/src/lib/matchLevel.ts` (`matchLevel`); tests: `app/src/lib/matchLevel.test.ts`. The number is CIEDE2000 (ΔE00) between the wanted colour and the predicted print colour; it stays in the tooltip.

## Levels

| Level                 | ΔE00             | Where the number comes from                                     |
| --------------------- | ---------------- | --------------------------------------------------------------- |
| Exact                 | below 0.8        | 50:50 perceptibility threshold, dE00 0.8 (Paravina et al. 2015) |
| Very close            | 0.8 to below 1.8 | up to the 50:50 acceptability threshold, dE00 1.8 (same study)  |
| Close                 | 1.8 to below 3.3 | up to the commercial print tolerance (below)                    |
| Noticeable difference | 3.3 to 6.7       | beyond tolerance, up to twice it                                |
| Different             | above 6.7        | more than twice the print tolerance (derived, below)            |

## Sources

- Paravina RD, Ghinea R, Herrera LJ, et al. Color difference thresholds in dentistry. J Esthet Restor Dent 2015;27(S1):S1-S9. doi 10.1111/jerd.12149. 175 observers compared surface colours in a viewing booth. 50:50 perceptibility threshold ΔEab 1.2 = ΔE00 0.8; 50:50 acceptability threshold ΔEab 2.7 = ΔE00 1.8. These values are carried by ISO/TR 28642:2016. They come from dental ceramics; they are the best published pair of perceptibility and acceptability thresholds for opaque surface colours in ΔE00 that we found, and they fit printed swatches (opaque, matt to semi-gloss, viewed side by side).
- Ghinea R, Pérez MM, Herrera LJ, et al. Color difference thresholds in dental ceramics. J Dent 2010;38:e57-e64. doi 10.1016/j.jdent.2010.07.008. 13 observers: perceptibility ΔE00 1.25 to 1.30, acceptability 2.23 to 2.25. A smaller panel; it bounds the Paravina values from above, so "Exact" and "Very close" are not generous.
- Mahy M, Van Eycken L, Oosterlinck A. Evaluation of uniform color spaces developed after the adoption of CIELAB and CIELUV. Color Res Appl 1994;19:105-121: one just noticeable difference is about ΔE*ab 2.3 (as quoted by Sharma, Digital Color Imaging Handbook, 2003). Consistent with the dEab 1.2 to 2.7 span above.
- Print tolerance: ISO 12647-2 (offset printing process control) allows ΔE*ab 5 on CMYK solids; X-Rite's tolerance guidance gives 2 to 5 as the usual printing limits (quoted in Wikipedia, "Color difference", Tolerance). The standard's text was not available to us; the figure is as quoted by those secondary sources.
- Sharma G, Wu W, Dalal EN. The CIEDE2000 color-difference formula: implementation notes, supplementary test data, and mathematical observations. Color Res Appl 2005;30:21-30. doi 10.1002/col.20070. The ΔE00 implementation we use is tested against its data.

## Derivation of the two computed boundaries

- **Print tolerance in ΔE00 (3.3).** ISO 12647-2 gives ΔE*ab 5. ΔE*ab is converted to ΔE00 with the ratio the Paravina study measured at its acceptability point, 1.8 / 2.7 = 2/3 (the perceptibility point gives the same ratio, 0.8 / 1.2): 5 × 2/3 = 3.33.
- **Different (6.7).** The one boundary that is a stated rule rather than a measurement: a mix that misses by more than twice the print tolerance (2 × 3.33 = 6.67) is out of tolerance by more than the tolerance itself, and is flagged as out of reach (the "far from the painted color" count and the export warning use the same number, `DIFFERENT_DE`). It replaces the old unexplained 6. If a better source for the gross-error boundary turns up, change `DIFFERENT_DE` and this table.

## Honesty cap

The ΔE00 shown is between the wanted colour and the app's prediction of the print, not of a measured print. The prediction itself is wrong by about 3 to 5 ΔE00:

- calibrated, unseen mixes: median 3.68, p90 5.67 on the held-out calibration check print (`data/benchmark/results.md`, "Calibration check print, paper normalisation"); 3.34 / 6.06 with paper+K normalisation; 3.37 median on the model test print (no longer a clean set);
- the goal in `docs/goals.md` is a median of 5 or less after calibration; before calibration the benchmark medians are 5.8 to 8.3.

Two prints whose predictions differ by less than the prediction error cannot be told apart by the app, so it does not claim to. Any ΔE00 below `PREDICTION_FLOOR_DE` = 3.7 (the held-out calibrated median, 3.68, rounded up) shows **"As close as we can predict"** instead of Exact, Very close or Close. With the floor at 3.7 the visible words are therefore: As close as we can predict (below 3.7), Noticeable difference (3.7 to 6.7), Different (above 6.7). The first three bands of the table appear only if the floor is lowered, which should happen when a new locked test set shows a lower median error (change the constant and the test, and say which set justified it). A floor that depends on the calibration state (uncalibrated is worse, 5.8 or more) is not done yet.

Honest evaluation: the floor uses only the held-out check print and the Prusa sets; no constant here was fitted or chosen on a set that is also used to score a model.
