# Repeatability of independent calibrations: diagnosis and plan (Dec 16 2026)

Source: stage 1 step 9 (`data/benchmark/production/calibrated/run-2026-12-16/`), researcher diagnosis of Dec 16. The
Dec 13 card is opened development data here: every number below is descriptive and nothing is selected on it. No colour
values appear in this file.

## What was seen

Two independent calibrations of the Dec 13 card (capture pair A against pair B, each from its own photos) give table
predictions that differ by a median of about 4.0 dE00 over the step 9 recipe list (80 recipes). A calibration should
reproduce itself, so this is the quantity to explain.

## Decomposition of the 4.0

- About 75 to 85 % comes from the default `coord` search. It does not converge and its result depends on the Monte Carlo
  seed: the same data fitted with seed 7 and seed 8 differ by up to 3.7 dE00 in predictions.
- About 1.4 dE00 is real disagreement between the photos (the two captures read slightly different cells), carried
  through the fit. This part is not a search artefact. The fit is well conditioned in the noise-weighted metric
  (condition number 8.5), so the photo disagreement is not amplified by ill-conditioning.
- `lm` reaches a lower objective than `coord` (Dec 13, `fit-search-selection-2026-12.md`) but was rejected because the
  Prusa holdout got worse. The reading now: an unregularised fit of 45 parameters (15 filaments x 3 channels) to 121
  mixes over-fits, so the search was not the culprit there; the objective needs a prior.

The two pieces do not add linearly (the 1.4 enters through a nonlinear fit and the search noise is a second, independent
spread), which is why the shares are given as ranges.

## Causes, ranked

1. **The search.** `coord` takes 2 rounds of multiplicative steps and stops short of the optimum; the stopping point
   moves with the seed. Method: a second-order least-squares method with damping, Levenberg-Marquardt (Marquardt 1963;
   Nocedal & Wright 2006, ch. 10), on a fixed-sample (common random numbers) objective with growing sample size
   (Kleywegt, Shapiro & Homem-de-Mello 2002), already in the code as `lm`. Measure the noise floor of `coord` first
   (step B below): the share of the pair disagreement that is within-set seed variance.
2. **Top and back light through translucent cells.** The wall model does not see light that enters from the top or the
   back of a thin translucent cell and leaves through the front. White and black reference normalisation (K/W) does not
   cancel it, because the references are opaque or differently translucent. Pure CMY cells are the most affected. Method:
   a light-transport term for the extra path, built on the radiative-transfer / BSSRDF formulation (Marschner et al.
   1998 for the measured-reflectance view; Ramamoorthi & Hanrahan 2001 for the signal-processing view of how lighting
   and material combine), or a per-cell nuisance term with a prior; first test the size of the effect on a synthetic
   truth with a known leak, before any change to the model. Not tackled before the search is fixed.
3. **Pure cells as noiseless hard constraints.** The albedo of each filament is inverted exactly from its pure cell, so
   one photo's noise on that cell is copied into every mix of the filament. Method: treat the pure reading as one noisy
   observation among the others (errors-in-variables, Carroll, Ruppert, Stefanski & Crainiceanu 2006), or fit the albedo
   jointly with a prior from the previous estimate.
4. **Model misfit on the card's own cells.** If the residuals at the optimum are far above the measurement noise, the
   model is wrong in some cells and different photos weigh the wrong cells differently. Method: examine residuals by cell
   class on development data; where they exceed noise, estimate a model-discrepancy variance and add it to the noise
   (Gelman & Hill 2007 for the multilevel formulation; DerSimonian & Laird 1986 for the between-set variance estimator
   in a random-effects combination of sets).
5. **A noise model that is too confident.** The reading standard errors per cell are about 0.0017 (relative), but the
   spread between photos of one capture corresponds to tau of about 0.011, six times larger. The fit then trusts
   single cells too much. Method: inflate the standard error to the empirical between-photo scale (random-effects
   weights, DerSimonian & Laird 1986), with the between-photo variance estimated by the pooled method of moments.

Additional regularisation and uncertainty tools used in the plan: a Gaussian (Tikhonov) prior on log mu_t and the
maximum a posteriori fit it gives (Gelman & Hill 2007; Nocedal & Wright 2006 ch. 10 for the augmented residual form);
empirical-Bayes choice of its width (Efron 2010); elementary-effects screening of which parameters matter (Morris 1983),
for checking that the prior rows act on weakly determined parameters only.

## The 6-step plan

1. **Write-up** (this file), committed before any run.
2. **Noise floor of `coord`** on GitHub Actions: all six capture sets of step 9 x 5 seeds, fit only, same frozen
   targets-v2 input as step 9. Output: pair disagreement split into within-set seed variance and between-set variance.
3. **`lm-map`**: `lm` with Gaussian prior rows (theta - theta0) / sigma_p on ln mu_t, sigma_p = ln 2 until an
   empirical-Bayes value exists. Pre-declared (candidate, seeds, photon budget, acceptance criteria) before any selection
   run; selection on synthetic data and the Prusa fitting set only. If all criteria pass it becomes the default, and the
   locked sets (Prusa holdout, check print, model test print) are scored once. The step 9 repeatability is rerun as a
   descriptive check (prediction: about 1.4 median).
4. **Noise model** (causes 3 and 5): empirical between-photo variance in the weights, pure cells as noisy observations.
   Evaluated on synthetic data with a known truth first.
5. **Leak term** (cause 2): quantify on a synthetic truth with a known top/back leak; add a physical term only if the
   effect exceeds the noise floor of step 2.
6. **Misfit audit** (cause 4): residuals by cell class on development data, then a discrepancy variance if justified;
   final descriptive repeatability and one scoring of the locked sets per change.

## References

- Carroll, Ruppert, Stefanski, Crainiceanu (2006). Measurement Error in Nonlinear Models, 2nd ed. Chapman & Hall.
- DerSimonian, Laird (1986). Meta-analysis in clinical trials. Controlled Clinical Trials 7, 177-188.
- Efron (2010). Large-Scale Inference: Empirical Bayes Methods for Estimation, Testing, and Prediction. Cambridge.
- Gelman, Hill (2007). Data Analysis Using Regression and Multilevel/Hierarchical Models. Cambridge.
- Kleywegt, Shapiro, Homem-de-Mello (2002). The sample average approximation method for stochastic discrete
  optimization. SIAM J. Optim. 12, 479-502.
- Marquardt (1963). An algorithm for least-squares estimation of nonlinear parameters. SIAM J. Appl. Math. 11, 431-441.
- Marschner, Westin, Lafortune, Torrance, Greenberg (1998/1999). Image-based BRDF measurement including human skin.
  Eurographics Rendering Workshop 1999 (measured-reflectance fitting of translucent materials).
- Morris (1983). Parametric empirical Bayes inference: theory and applications. JASA 78, 47-55.
- Nocedal, Wright (2006). Numerical Optimization, 2nd ed., ch. 10 (least-squares problems). Springer.
- Ramamoorthi, Hanrahan (2001). A signal-processing framework for inverse rendering. SIGGRAPH 2001.
