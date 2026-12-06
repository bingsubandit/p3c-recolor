# Robust photo measurement for plate v3 (implementation notes)

Code: `app/src/lib/calibration/v3/` `field.ts`, `lightfield.ts`, `uncertainty.ts`, `robust.ts`; synthetic scenes in `synth.ts` (`sampleScene`, `renderRealistic`); coverage study `app/sims/robust_coverage.sim.ts`.

Ordinary careful photos are usable; a window that is doubtful gets a larger sigma, the photo is not failed.

1. **Field** (`field.ts`, `lightfield.ts`): Huber IRLS of log luminance on the central 50%-width windows of the W pins. T: quadratic in x, `pinTop` and `pinRoofT` share the shape and have their own scale. F: x-quadratic with a z-linear term on walls (`pinLow`/`pinMid` share a scale), `pinRoofF` its own scale. The order is chosen by leave-one-pin-out; the sigma used for a new window is the LOO RMS times sqrt(f/(1+f)), f = parameters per pin. With 3 W pins: linear, sigma at least 2%. Paper is not used.
2. **Glare** (`sample.ts glareStats`, `lightfield.ts`): p90/p30 excess (minus what pixel noise alone gives), periodic stripes, chromaticity shift, and a geometric prior (a face near the mirror direction of the light estimated from the W roof/top/wall ratios). K pins are tested by absolute excess; glared K pins are left out of the K level.
3. **Black**: no global offset. A robust level per pin family from glare-free K pins plus the black base cells in T (`layout.BASE_CELLS`), its spread is sigma_K.
4. **Bleed**: W_k = G(x_k)(1 - beta(1 - rho_nbr)), 3 iterations; beta pooled over all views of a print (`poolBleed`, Frisch-Waugh residuals so the part a smooth field absorbs does not count) with the prior of `lateral-leakage.md`.
5. **Placement** (`measure.ts placementSigma`): click noise (`ClickPoint.sigma`: 0.3 px snapped, 1.5 px hand) through a Monte Carlo of the camera fit, times the local reading gradient: sigma_geom, added to the statistical sigma.
6. **Frames** (`uncertainty.ts mergeEstimates`): each frame registered on its own; per window inverse-variance mean with chi-square rejection, median for 3; glare, field, black and bleed are shared (one lamp); disagreement beyond the statistical error becomes sigma_frames. F and T are never merged.
7. **Propagation** (`uncertainty.ts`): JCGM 101 Monte Carlo of the signed dE00 of the normalised colour (v - rho)/(1 - rho), times `SIGMA_CALIBRATION`. Full at sigma <= 1.0, weighted to 2.5, excluded above. Common error <= 0.5 dE00 at L* 50. A class is MEASURABLE with at least 2/3 windows kept and median sigma <= 1.0, else only it is INCONCLUSIVE.
8. **Gates** (`quality.ts`, `photoQuality.ts` option `robust`): retired the horizontal and F-vertical gradient checks and the shared uneven-light block; black-to-white, blur and glare only warn; the camera fit blocks when the fit residuals are improbable as a chi-square over the click sigmas (p < 0.01) or a check corner is over 1.5 px.

Honest evaluation: constants were tuned on the design scene family (seeds 1 to 16); the coverage numbers are on other seeds and on the wider held-out family (`robust_coverage.sim.ts`, results in the commit message and the report).
