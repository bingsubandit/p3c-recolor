# v2 joint likelihood: physical nuisance model (2026-12-11)

In-sample diagnostics on the fit data only. NOT a score: no locked set was touched, no takeover verdict.

## Model (app/src/lib/calibration/fitv2/photometric.ts, joint.ts)

`y_ic = scale_c G_c [ F_i (R_ic + s_g) + e ]`: ONE grey light field F per photo (1, u, u^2, z, uz; first group's constant 1), a white-balance gain G per channel and photo, a grey flare e >= 0 (half-normal prior sd 0.01 in reflectance units, from veiling glare of 0.5 to 3 % of the mean scene), a grey sheen s >= 0 per roof group only (half-normal sd 0.02, half the Fresnel 3.5 to 4 % of PLA; flat-on faces have none). Each term's derivation is in the file header. The old model stays behind `joint: { nuisance: 'legacy' }`. Projected Jacobian is Gauss-Newton (dr/dtheta = (I - Jn (Jn'Jn)^-1 Jn') Jtheta), checked against finite differences in `photometric.test.ts`.

## Synthetic recovery (`recovery-new.json`, `recovery-legacy.json`; 5 noise seeds, truth K x1.6 mut, x0.6 alb, d 0.008, 2 % noise)

| nuisance model    | rms z (31 optics x 5 seeds) | mean z | rms rel error mut/d | rms abs error alb |
| ----------------- | --------------------------- | ------ | ------------------- | ----------------- |
| photometric (new) | 1.82 (per seed 1.1 to 2.2)  | -0.34  | 0.081               | 0.070             |
| legacy            | 1.32 (0.94 to 1.85)         | -0.07  | 0.096               | 0.218             |

The new model recovers the truth with smaller and unbiased errors (mean relative error -0.8 %), but its Laplace sds are too small (rms z 1.8, not 1): the estimated model-error scales collapse to TAU_MIN (wedge 0.003, pinK 0.003) although the noise is 2 %, so the posterior is over-confident. Noise-free data: both models return the truth (K mut 33.99/39.09/27.17, d 0.00814). Nuisances recovered: field u 0.14 to 0.16 (truth 0.15), gains within 1 %, flare 0.005 to 0.006 (truth 0.008, prior shrinkage).

## Misspecification (PMODE=misspec; truth model with K extinction x0.3, no optics refit, nuisances adjust)

Median dE00 of samples with K: absolute 5.43 (control with the true K 3.84); in-fit residual new 3.46 (control 2.10), legacy 2.40 (control 1.94). Share of the excess error still visible in the fit residual: new 0.86, legacy 0.29. Wrong shipped K instead of the truth (weaker): new keeps 0.81 of abs on K samples, legacy 0.48. The synthetic absolute error has a floor of 2 to 4 dE00 even for the true model (2 % noise, flare 0.008, one noisy W reference).

## Real fit (data as in v2-takeover-registration.md: print-1 walls, wedge, V1+V2; 335 windows; `parameters-new.json`)

Five starts end at cost 2083.2 (lhs0), 2089.3, 2092.9, 2095.0, 2095.7; restart from the best: 2083.2 (same); restart from the frozen parameters: 2087.5. Costs are not comparable to the frozen fit's 1907.6 (different priors and rows). Optics (new vs frozen, per channel R/G/B, sd): K mut 31.9/33.8/26.3 (2.2 to 2.4) vs 28.1/26.0/19.6; K alb 0.296/0.280/0.289 vs 0.454/0.274/0.195; Y mut 1.54/1.86/5.99 vs 1.65/2.04/6.27; Y alb 1.0/0.977/0.282 vs 1.0/0.976/0.209; C mut 1.97/1.35/1.76 vs 2.42/1.35/1.73; C alb 0.533/0.886/0.985 vs 0.599/0.879/0.985. Deposit d = 0 (at its lower bound) vs 0.0084 +- 0.0024; ri 0.664 vs 0.583. tau: 0.037 to 0.047 (all classes). Fitted flares 0 to 0.030 (prior sd 0.01): three photos exceed 2 sd.

## Absolute in-sample diagnostics (white-normalised ledger convention, per window: `absolute-per-window.json`; print-1 units: `absolute-per-unit-print1.md`)

Median / p90 dE00, prediction of the model with no nuisance terms against raw x 0.85 / (median W pin of the photo):

| group (n)                                        | frozen v2          | new fit                          |
| ------------------------------------------------ | ------------------ | -------------------------------- |
| all windows (335)                                | 5.25 / 12.31       | 4.81 / 9.01                      |
| K pins (26)                                      | 12.30 / 13.63      | 6.02 / 8.33                      |
| samples with K (71)                              | 10.96 / 13.86      | 5.37 / 10.16                     |
| W pins (31)                                      | 2.79 / 4.93        | 3.18 / 6.61                      |
| wedge (210)                                      | 5.24 / 12.24       | 4.41 / 9.03                      |
| V1 front (34) / V1 top (32) / V2 top (24)        | 5.34 / 3.99 / 9.23 | 6.28 / 3.67 / 4.75               |
| print-1 rows 1, 2, 3 (9, 13, 13)                 | 4.88 / 6.21 / 5.17 | 5.77 / 5.38 / 5.35               |
| print-1 mixes of rows 2 and 3 (24 units)         | 5.54 / 11.44       | 5.50 / 9.60 (in-fit 3.16 / 6.86) |
| same 24 units, v1 (shipped, absolute, in-sample) | 3.65 / 7.15        |                                  |

## Stop conditions reached

1. Recovery: rms z 1.82, not about 1 (legacy 1.32 on the same data); errors are small and unbiased, the posterior sd is optimistic (tau estimates at TAU_MIN).
2. Absolute errors on the print-1 fit units are not below v1's: median 5.50 vs 3.65 (p90 9.60 vs 7.15). The improvement is on K windows (11 to 5.4) and p90; the in-fit residual (3.16) still sits well under the absolute error (5.50), so the per-photo gains, fields and flare of the 9 to 13-window print-1 rows (one W reference, no K reference) still absorb about 2 dE00.

Runs: 48682930340 (starts, recovery, misspec, frozen), 48686028619 (legacy recovery, noise-free), 48686779886 (restarts). Misspec runs and `absolute` tables are local sims (`PMODE=misspec`, `black_v_joint_refit.sim.ts`).
