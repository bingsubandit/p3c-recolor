# Pixel-free robustness battery (stage S2)

Question: how much does each phone or lighting factor move the fitted optics and the predicted colours, when applied to the **stored** IMG_2751 patch medians and run through the app's own normalisation and in-browser fit? Code: `app/sims/robustness_pixelfree.sim.ts`, `app/sims/robustnessLib.ts`, `app/sims/p3_effect.sim.ts`. Data and the full printed tables: `project/research/robustness-pixelfree-data/` (`tables.md`, `gate.txt`, `p3_effect.txt`, per-job `*.json`/`*.txt`, `aggregate.py`). GitHub runs: gate 47256536709, battery 47263203698 (branch `sim/robustness-pixelfree`).

Honest-evaluation status: only IMG_2751 (the fit input) is used. No locked set (Prusa holdout, calibration check print IMG_2774/2775, TK2 IMG_2788-2798, model test print) is read, scored or used to choose a size. Predictions are compared perturbed-fit vs unperturbed-fit, no measured truth.

## Method

- Input: the 39 stored IMG_2751 rows (`data/measurements/measurements.json`, print "P3C model test print", photo "IMG_2751 (overhead)"). The 28 rows of single filaments and mixes (no pure W, no walls over cores) are the fit observations, as in `tools/bench.py` ledger-model-test (parser copied from `parse_mix`, `angle=90`). White refs: nub #5 of row 1, #13 of rows 2 and 3.
- Perturbation is applied to every stored sRGB triple (observations and reference nubs), then the app's `normalizeLin` (`app/src/lib/calibration/measure.ts`) maps to white-normalised linear. `NORM=white` = row white nub x0.85 (the stored convention and the only reference rows 2 and 3 have). `NORM=kw1` = row 1 uses its K nub (#4) and W nub (two-point `kw`), rows 2 and 3 still `white`.
- Fit: `fitAll` (`app/src/lib/lightmodel/calibrate.ts`), 4000 photons, 3 rounds, default steps, started from the shipped `model_cone.json`. Predictions: `predict` at 20000 photons, common random numbers (same seed per recipe for every model), 500 fixed recipes (mulberry32 seed 20261204, 2-4 of CMYKW, 5% steps), wall (angle 90) and top (angle 10, the flattest baked angle). Black patch on, as in the app.
- Paired design: each (factor, size, norm) case is fitted with seeds 11, 21 and 22; for each seed the reference fit (unperturbed, same norm, same seed) is the comparison. Tables give the median over the 3 seeds of the per-seed dE00 median and p90.
- "Median of mapped pixels = mapped median" is exact for per-channel monotone maps (gamma, S-curve, toe, exposure, WB). The P3 matrix mixes channels, so applying it to the medians is an approximation. No 8-bit re-quantisation of the perturbed values.
- "input dE00" is the dE00 between the normalised observations with and without the perturbation, before any fit. It is deterministic, so it is the cleanest measure of how much a factor survives the normalisation.

## Gate (run first)

Unperturbed refit of IMG_2751 vs the shipped `model_cone.json`, 500 recipes, dE00 (wall | top), from `gate.txt`:

```
refit(seed 11) vs shipped model_cone.json: pred dE00 (wall | top): med 3.38 p90 6.13 | med 3.57 p90 6.33
seed 21 vs ref seed: med 6.46 p90 9.74 | med 6.62 p90 13.64; vs shipped: med 3.31 p90 5.51 | med 3.98 p90 7.67
seed 22 vs ref seed: med 2.68 p90 5.57 | med 3.30 p90 7.85; vs shipped: med 4.08 p90 5.94 | med 4.33 p90 7.22
seed 23 vs ref seed: med 6.37 p90 10.24 | med 6.54 p90 11.60; vs shipped: med 4.18 p90 8.09 | med 4.20 p90 7.48
seed 24 vs ref seed: med 5.88 p90 9.56 | med 4.70 p90 9.48; vs shipped: med 2.78 p90 5.31 | med 3.73 p90 5.63
seed 25 vs ref seed: med 2.66 p90 6.06 | med 4.99 p90 10.85; vs shipped: med 3.57 p90 6.46 | med 4.78 p90 8.44
```

Refit optics vs shipped (dlog mut, d albedo, per filament C M Y K W, channels r g b) go up to |dlog mut| 0.69 (M blue), see `gate.txt`.

Reading: the refit sits 3.4 (wall) / 3.6 (top) dE00 median from the shipped optics, which is inside the seed-to-seed spread of the same fit (2.7 to 6.5 median between seeds, 2.8 to 4.8 vs shipped). So the gate passes in the sense asked (within Monte Carlo noise). Two caveats, both important. (1) The shipped optics came from the joint wall + wedge fit (`project/research/joint-fit/README.md`, exact kernel, cold start from mu=10), not from IMG_2751 alone, so a refit from IMG_2751 cannot reproduce them exactly: it is a surrogate that lands in the same noise band. (2) The noise band itself is large: the unperturbed fit changes predictions by a median of about 2.7 to 6.5 dE00 between seeds. Any single perturbed-vs-reference number below that is not resolvable, and that is most of the table.

## Results (median over 3 paired seeds; dE00 on 500 recipes)

Full table as printed by `aggregate.py` (per-filament mut and albedo shifts are in `tables.md`):

| factor   | size                                       | norm  | seeds | input dE00 med/p90 | wall pred dE00 med / p90 | top pred dE00 med / p90 | max abs dlogMut | max abs dAlb |
| -------- | ------------------------------------------ | ----- | ----- | ------------------ | ------------------------ | ----------------------- | --------------- | ------------ |
| gamma    | 0.85                                       | white | 3     | 3.58 / 4.83        | 3.71 / 8.64              | 3.99 / 9.16             | 1.37            | 0.257        |
| gamma    | 0.92                                       | white | 3     | 1.81 / 2.44        | 2.14 / 4.64              | 2.82 / 7.44             | 0.98            | 0.182        |
| gamma    | 1.08                                       | white | 3     | 1.70 / 2.18        | 1.87 / 3.30              | 2.05 / 3.63             | 1.07            | 0.282        |
| gamma    | 1.15                                       | white | 3     | 3.05 / 3.91        | 2.84 / 5.40              | 3.31 / 6.16             | 1.16            | 0.334        |
| scurve   | -0.4                                       | white | 3     | 4.74 / 6.56        | 4.30 / 7.85              | 4.30 / 8.78             | 1.37            | 0.262        |
| scurve   | -0.2                                       | white | 3     | 2.30 / 3.14        | 2.55 / 6.87              | 2.62 / 8.90             | 1.04            | 0.184        |
| scurve   | 0.2                                        | white | 3     | 2.14 / 2.90        | 2.60 / 4.44              | 4.44 / 7.58             | 1.30            | 0.342        |
| scurve   | 0.4                                        | white | 3     | 4.20 / 5.59        | 4.06 / 6.93              | 4.39 / 8.58             | 1.92            | 0.415        |
| toe      | -10 DN                                     | kw1   | 3     | 2.61 / 3.44        | 1.29 / 3.14              | 1.13 / 4.73             | 0.67            | 0.160        |
| toe      | -5 DN                                      | kw1   | 3     | 1.28 / 1.68        | 0.90 / 1.77              | 1.19 / 2.76             | 1.46            | 0.121        |
| toe      | -2 DN                                      | kw1   | 3     | 0.50 / 0.66        | 0.92 / 2.35              | 0.99 / 3.25             | 0.51            | 0.115        |
| toe      | 2 DN                                       | kw1   | 3     | 0.50 / 0.66        | 0.43 / 1.01              | 0.37 / 1.03             | 0.40            | 0.115        |
| toe      | 5 DN                                       | kw1   | 3     | 1.24 / 1.64        | 1.21 / 2.87              | 2.18 / 4.89             | 0.79            | 0.146        |
| toe      | 10 DN                                      | kw1   | 3     | 2.47 / 3.26        | 2.11 / 5.38              | 2.96 / 7.85             | 1.11            | 0.248        |
| toe      | -10 DN                                     | white | 3     | 2.80 / 3.63        | 3.64 / 4.39              | 3.79 / 4.87             | 0.78            | 0.297        |
| toe      | -5 DN                                      | white | 3     | 1.37 / 1.77        | 2.10 / 3.39              | 3.20 / 6.04             | 0.61            | 0.120        |
| toe      | -2 DN                                      | white | 3     | 0.54 / 0.70        | 1.37 / 2.92              | 2.17 / 5.58             | 0.51            | 0.032        |
| toe      | 2 DN                                       | white | 3     | 0.54 / 0.69        | 1.34 / 4.76              | 1.91 / 4.99             | 1.04            | 0.213        |
| toe      | 5 DN                                       | white | 3     | 1.34 / 1.71        | 2.17 / 4.75              | 2.16 / 7.03             | 1.00            | 0.130        |
| toe      | 10 DN                                      | white | 3     | 2.68 / 3.41        | 3.62 / 6.78              | 3.55 / 6.40             | 1.01            | 0.212        |
| exposure | -1 EV                                      | kw1   | 3     | 0.00 / 0.00        | 0.00 / 0.00              | 0.00 / 0.00             | 0.00            | 0.000        |
| exposure | -0.5 EV                                    | kw1   | 3     | 0.00 / 0.00        | 0.00 / 0.00              | 0.00 / 0.00             | 0.00            | 0.000        |
| exposure | -0.25 EV                                   | kw1   | 3     | 0.00 / 0.00        | 0.00 / 0.00              | 0.00 / 0.00             | 0.00            | 0.000        |
| exposure | 0.25 EV                                    | kw1   | 3     | 0.00 / 0.00        | 0.00 / 0.00              | 0.00 / 0.00             | 0.00            | 0.000        |
| exposure | 0.5 EV                                     | kw1   | 3     | 0.00 / 0.00        | 0.00 / 0.00              | 0.00 / 0.00             | 0.00            | 0.000        |
| exposure | 1 EV                                       | kw1   | 3     | 0.00 / 0.00        | 0.00 / 0.00              | 0.00 / 0.00             | 0.00            | 0.000        |
| exposure | -1 EV                                      | white | 3     | 0.00 / 0.00        | 0.00 / 0.00              | 0.00 / 0.00             | 0.00            | 0.000        |
| exposure | -0.5 EV                                    | white | 3     | 0.00 / 0.00        | 0.00 / 0.00              | 0.00 / 0.00             | 0.00            | 0.000        |
| exposure | -0.25 EV                                   | white | 3     | 0.00 / 0.00        | 0.00 / 0.00              | 0.00 / 0.00             | 0.00            | 0.000        |
| exposure | 0.25 EV                                    | white | 3     | 0.00 / 0.00        | 0.00 / 0.00              | 0.00 / 0.00             | 0.00            | 0.000        |
| exposure | 0.5 EV                                     | white | 3     | 0.00 / 0.00        | 0.00 / 0.00              | 0.00 / 0.00             | 0.00            | 0.000        |
| exposure | 1 EV                                       | white | 3     | 0.00 / 0.00        | 0.00 / 0.00              | 0.00 / 0.00             | 0.00            | 0.000        |
| wb       | -10 deg                                    | white | 3     | 0.00 / 0.00        | 0.00 / 0.00              | 0.00 / 0.00             | 0.00            | 0.000        |
| wb       | -5 deg                                     | white | 3     | 0.00 / 0.00        | 0.00 / 0.00              | 0.00 / 0.00             | 0.00            | 0.000        |
| wb       | -1 deg                                     | white | 3     | 0.00 / 0.00        | 0.00 / 0.00              | 0.00 / 0.00             | 0.00            | 0.000        |
| wb       | 1 deg                                      | white | 3     | 0.00 / 0.00        | 0.00 / 0.00              | 0.00 / 0.00             | 0.00            | 0.000        |
| wb       | 5 deg                                      | white | 3     | 0.00 / 0.00        | 0.00 / 0.00              | 0.00 / 0.00             | 0.00            | 0.000        |
| wb       | 10 deg                                     | white | 3     | 0.00 / 0.00        | 0.00 / 0.00              | 0.00 / 0.00             | 0.00            | 0.000        |
| p3       | P3->sRGB matrix                            | white | 3     | 1.89 / 4.02        | 2.69 / 10.25             | 2.61 / 12.36            | 1.71            | 0.569        |
| badphone | wb 5 + 0.5 EV + S 0.3 + gamma 1.1 + lift 5 | kw1   | 3     | 3.56 / 4.97        | 2.85 / 5.62              | 2.75 / 6.50             | 1.16            | 0.332        |
| badphone | wb 5 + 0.5 EV + S 0.3 + gamma 1.1 + lift 5 | white | 3     | 3.68 / 4.97        | 3.30 / 6.39              | 3.33 / 8.07             | 1.16            | 0.352        |

Per filament (C M Y K W), median over seeds of dlogMut (r g b) | dAlb (r g b), only for the cases listed in the report.

gamma 0.85 white
C: dlogMut +0.33 +1.37 +1.01 | dAlb +0.165 +0.257 +0.007

P3 decode, direct effect with no fit (`p3_effect.txt`):

```
raw, all 39 swatches (no normalisation) dE00: n=39 median 1.86 p90 3.19 max 3.39
raw, swatches with chroma > 20 (stored): n=20 median 2.94 p90 3.29 max 3.39
median chroma stored 43.97 -> corrected 52.73 (chroma change > 0 = stored value undercounts chroma: 20/20 swatches)
after white normalisation, the 28 fit observations dE00: n=28 median 1.89 p90 4.02 max 4.45
normalised chroma median 39.87 -> 44.78; chroma up for 28/28
```

Sizes and their sources (none from locked data): gamma 0.85 to 1.15 and toe +-2/5/10 DN and exposure +-1 EV: ranges given in the task brief (research plan); intermediate steps mine. S-curve: blend (1-a)s + a smoothstep(s), a = -0.4 to +0.4, my choice from memory of phone "contrast" and HDR tone mapping, no source. WB: "1 degree" is defined here as 100 K of correlated colour temperature, about 1.25% R and -1.25% B linear gain (from memory of the daylight R/B ratio; no source); 10 degrees is therefore about 1000 K. Bad phone: WB 5 + 0.5 EV + S 0.3 + gamma 1.1 + lift 5 DN, my combination.

## Conclusions

1. **Exposure (gain) and white balance residual are fully cancelled** by the white normalisation: input dE00 0.00 and identical fits at every size (+-1 EV, +-10 deg), because a per-channel linear gain divides out of `raw / white` exactly (no clipping occurred at these values, the brightest white nub reads 181/255). Both `white` and `kw1`.
2. **Tone curves are not cancelled.** Gamma 0.85/0.92/1.08/1.15 moves the normalised observations by 3.6/1.8/1.7/3.1 dE00 (median); S-curve +-0.2 / +-0.4 by 2.1 to 2.3 / 4.2 to 4.7. Predictions move about as much (wall median 1.9 to 4.3, p90 3.3 to 8.6). Wide ranges of gamma (+-0.15) and S-curve (+-0.4) are the largest sources after P3 and are of the size of the fit's own seed noise, so they cannot be told apart from it with these 3 seeds.
3. **Toe lift or crush**: input moves 0.5 (2 DN), 1.3 (5 DN), 2.5 to 2.8 (10 DN) dE00. With the row-1 K reference (`kw1`) 5 and 10 DN are about half as large downstream (wall median 1.2 and 2.1 vs 2.2 and 3.6 with white only), but only row 1 has a K nub in IMG_2751, so this understates what a plate with K and W per row would do; a K/W two-point in linear light does not cancel a lift applied in encoded values exactly, and the input shift in the `kw1` rows is almost unchanged (2.5 vs 2.7). Below about 5 DN the effect is below the noise floor.
4. **Display P3 decode error**: stored values read as sRGB undercount chroma on all 20 swatches with chroma above 20 (median chroma 44.0 to 52.7 after correction). The correction moves raw values by a median of 2.9 dE00 on those 20 (p90 3.3, max 3.4), consistent with the research plan's 3.2 on 14 swatches (I did not have that list, so the subsets differ). The white normalisation removes only about a third (28 observations: median 1.9, p90 4.0, max 4.5). In the fit it gives the largest tail of any single factor: wall p90 10.3, top p90 12.4 (medians 2.7 and 2.6), with big optics moves (Y blue albedo -0.57, C red albedo -0.44, max |dlog mut| 1.7). The tail is at the top of the seed noise range (unpaired p90 5.6 to 10.2 wall, 7.8 to 13.6 top), so the direction is clear (P3 matters most, on saturated colours) but the size is only roughly known.
5. **Bad phone combination**: input 3.7, predictions wall 3.3 (white) or 2.9 (kw1) median, p90 6.4 / 5.6, top 3.3 / 2.8, p90 8.1 / 6.5. Not larger than its parts: the factors partly cancel through the normalisation.

Overall: apart from exposure and WB (zero), every remaining factor shifts the normalised input by 0.5 to 4.7 dE00 and the predictions by a similar amount (about 1:1, 0.4 to 4.4 median), while the fit's own seed noise is about 2.7 to 6.5 dE00. The input shift is the reliable number; the fitted-prediction columns mostly show fit noise.

## Limits

- Fit noise dominates: 3 paired seeds per case is not enough to resolve anything below about 3 dE00. A follow-up needs more seeds or more photons (fit and prediction cost on GitHub about 9 min per fit at 4000 photons). I did not run it.
- The reference fit is a surrogate for the shipped optics (see gate caveat 1). Results describe how this fit reacts, not how `model_cone.json` was derived.
- Only IMG_2751 rows (a lit overhead photo of one print); factors alone plus one combination; no per-pixel effects (blur, noise, shadow, glare, demosaicing, local tone mapping, JPEG), which need the pixel stage.
- The 3-seed medians of the per-filament shifts in `tables.md` are noisy and should not be read as per-filament sensitivities.
