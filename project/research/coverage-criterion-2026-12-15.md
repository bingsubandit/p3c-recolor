# Card coverage criterion: when do accepted cells determine a filament? (researcher, Dec 15 2026)

Code read at origin/main 63ed8f9 (cardCoverage.ts unchanged since c240652; CalibrationDialog's coverage call is now at
CalibrationDialog.tsx:281-291). Read-only; experiments ran in a throwaway clone, harness kept at
/tmp/claude-0/s/258095967343/scratchpad/coverage-harness.test.ts.txt (vitest file; put under app/src/scratch/ to run),
analysis /tmp/claude-0/s/258095967343/scratchpad/info.py, raw results res_{cmykw,eight}_*.json in the same folder.
No real-card data was used. Dec 13 card not opened.

## 0. Lead decisions (Dec 15, applied in implementation steps 1 to 4)

- D-a: the comparator is a data-derived prior, option (a). Until its empirical-Bayes estimate exists (step 5, later, on
  Actions), sigma_p stays ln 2, labelled "assumption, pending step 5".
- D-b: no middle state. A (filament, channel) is either fitted or kept at the estimate.
- D-c: decisions are per (filament, channel). `FitOptions.free` will accept (filament, channel) pairs; that plumbing is
  step 6, `free` is unchanged by steps 1 to 4.
- D-d: the allowed flip probability is eps = 0.01 per decision, a requirement (a product spec), not derived.
- D-e: PHOTO_NOISE_DE00 = 1.3 is traced to its source (below) and converted to a per-photo sd.

### Finding for D-e: what PHOTO_NOISE_DE00 = 1.3 is

- `PHOTO_NOISE_DE00` (photonBudget.ts) equals `REPEAT_NOISE_DE00` (onestep/testset.ts, test-locked). Both entered with
  commit 34a49b1 (WIP engine fit and rebake) and 212d10b (one-step palette). The figure comes from the ledger of Print V
  piece V1, `data/measurements/README.md` ("Across-frame agreement of q ... in dE00 against the primary frame (24
  windows each): F 0037 median 1.30 p90 1.89 max 1.91; F 0045 1.43, 3.46, 3.72"), named "the frame-to-frame
  repeatability of V1, 1.3 dE00 median in the pair footing" in `project/research/v2-fair-test-plan.md` (loss factor),
  and "repeat photos agree to 1.3 to 1.9 dE00" in `docs/standing-rules.md` (commit c416bfa).
- So 1.3 is a MEDIAN OF TWO-PHOTO DIFFERENCES (one frame against the primary frame of the same view, per window), not a
  per-photo sd. The per-photo figure is the pair figure divided by sqrt 2 AND by the median-to-rms ratio of the pair
  difference: with isotropic Gaussian Lab differences the difference norm is Maxwell (chi, 3 degrees of freedom)
  distributed, whose median is 0.888 of its rms (`chi3MedianOverRms`, from the CDF of chi^2_3; rms / median = 1.126), so
  the per-photo rms is 1.3 / 0.888 / sqrt 2 = 1.035 dE00 (`PHOTO_SD_DE00` in cardCoverage.ts; corrected Dec 16, the first
  version used the median over sqrt 2 = 0.92 as if it were an rms). ASSUMPTION: isotropic, equal-variance Lab
  differences; the pair median comes from one frame pair of one print. `PHOTO_NOISE_DE00` itself and the
  photon budgets that use it (fitTarget, MC_TARGET_DE00, REPEAT_NOISE_DE00 as a reach radius) are unchanged: only the
  coverage noise model moves.

## 1. Conclusion

1. The noise is mostly the Jacobian estimator, not the rule. The kernel already has an unbiased, cheap derivative:
   its likelihood-ratio (score-function) gradients (kernel.ts header "Gradients (score function)", KernelGradFlags in
   v2/types.ts:204, baseline control variate on by default). One kernel run per recipe and channel gives the
   derivatives for all filaments of the recipe; the pure-wall albedo constraint du/dtheta comes exactly (no noise) from
   adding-doubling, which is exact for a single-filament wall (adIsExact true). At the current rule's own cost this
   cuts the seed-to-seed spread of the information ratio 3-10x and removes a 2-5x upward bias (section 3).
2. The threshold "ratio >= 1" is right, but its derivation in the comment is wrong. The fit has no prior, so the
   app does not combine data and prior; it CHOOSES between two estimators: the unpenalised fit (variance
   1/dataInfo) and the estimate (error variance sigma_p^2). Under squared loss the fit is better iff
   1/dataInfo <= sigma_p^2, i.e. dataInfo >= 1/sigma_p^2: exactly ratio >= 1. It is not "the break-even of a Bayesian
   update" (a Bayesian update always helps). What is not derived is sigma_p = ln 2 (START_SCALES are multistart
   points, calibrate.ts:89) and sigma (photo noise only).
3. Recommended criterion: option (a), a real, empirically derived prior on ln mu_t (hierarchical / empirical Bayes,
   fitted on Prusa's fitting set with material-disjoint folds, the same data and folds as stage 2A's estimator), used
   now as the comparator of the choose-one rule above, per (filament, channel) parameter, with
   sigma_tot^2 = sigma_photo^2 + sigma_mc,fit^2 + sigma_model^2, the pure-cell noise propagated by the delta method,
   J evaluated at the clean estimate modelFromSet(set), and a sequential Monte Carlo decision with bounded
   resampling risk (Gandy 2009) instead of hysteresis. Later (lead decision, it changes the fit objective) the same
   prior can enter the fit as a MAP penalty; then nothing is gated, the shrinkage is continuous and the label is only
   a report.
4. Option (b) (posterior sd of the set's mixture colours below a tolerance) answers a different question ("good
   enough to show as calibrated"), not "is fitting this parameter better than keeping the estimate". With the card
   mixtures as targets and one parameter the sensitivity cancels and (b) reduces to an absolute information
   threshold whose level (1.3 dE00) is a requirement, not a derivation. Keep it as a display figure, not the gate.
   Option (c) (profile likelihood, Raue et al. 2009) is the right check of the Gaussian approximation (one-sided
   identifiability of saturated channels), but each profile point is a constrained Monte Carlo refit: hours per card,
   impossible in the browser. Use it offline in the synthetic validation only.

## 2. Why the current numbers swing (mechanism, with code references)

- cardCoverage.ts:159 seed = seed0 + i*7 by recipe POSITION: a reordered plan redraws every row (measured below).
- cardCoverage.ts:164-175 forward difference, step 0.3 (FD_STEP:43; calibrate.ts:87 is 0.1, the comment's claim
  "calibrate.ts FD_STEP" is false). "Same seed" is not common random numbers here: the kernel's Woodcock accept /
  reject draw compares rng * mumax with the TRUE mu_t (wasm/kernel.rs:1437), so changing mu_t flips decisions and the
  paths diverge after the first flip; and mumax = max(20, 1.25 mu_t) (v2/predict.ts:35-36,149) moves with the
  perturbed filament when it is the strongest absorber, which decorrelates the two runs completely. Anchored
  sampling (KernelInput.anchor, v2/types.ts) is the kernel's real CRN mode, unused here.
- Information is a sum of squared noisy derivatives: E[g_hat^2] = g^2 + Var(g_hat), so noise biases the information
  UP (more filaments look calibrated than are). Measured: the current rows overstate the ratio 2-5x (CMYKW).
- The du/dtheta of the pure wall (cardCoverage.ts:136-144) is a ratio of two noisy differences with Wiener
  shrinkage; adding-doubling gives it exactly.
- The decision takes min over three channels of a noisy ratio: the minimum of noisy quantities is the most noisy.

## 3. Measured seed spread (synthetic: no photos, all cells accepted, model = the set's clean estimate)

Per-channel ratio dataInfo/priorInfo exactly as coverageOf computes it (sigma 1.3, prior ln 2), so only the row
estimator changes. "Truth" = ratio from the mean derivative of the 128k-photon LR runs (6 seeds, 768k photons),
checked against an independent estimator: LR and anchored central FD agree within their standard errors on every
recipe of the CMYKW card. Cost = wall seconds per full coverage on the 4-core box at load 13-18 (relative only).

| Set, estimator                       | cost s | median sd ln ratio | worst max/min ratio | median ratio / truth | decision sets seen |
| ------------------------------------ | ------ | ------------------ | ------------------- | -------------------- | ------------------ |
| CMYKW current (FD 0.3, 8k, 10 seeds) | 16.5   | 0.39               | 8.1                 | 1.9-4.7 (biased up)  | 1                  |
| CMYKW current, plan reordered        | 19.1   | 0.43               | 6.9                 | 1.6-5.3              | 1                  |
| CMYKW anchored central FD 8k         | 22.7   | 0.28               | -                   | 1.1-2.2              | 1                  |
| CMYKW LR 8k                          | 1.9    | 0.25               | -                   | 1.0-1.6              | 1                  |
| CMYKW LR 32k                         | 6.8    | 0.20               | 3.3                 | 1.0-1.2              | 1                  |
| CMYKW LR 2x32k, cross-product        | 13.6   | 0.14               | -                   | 0.9-1.0              | 1                  |
| CMYKW LR 128k                        | 25.4   | 0.14               | 1.8                 | ~1                   | 1                  |
| CMYKW LR 2x128k, cross-product       | 51     | 0.06               | -                   | ~1                   | 1                  |
| EIGHT current (8k, 10 seeds)         | 25.0   | 0.48               | 143.8               | up to 2.2            | 2 (Red flips 1/10) |
| EIGHT current, plan reordered (6)    | 22.5   | 0.43               | 34.0                | up to 2.7            | 2 (Red 3/6)        |
| EIGHT LR 8k                          | 1.1    | 0.22               | -                   | ~1.0-1.2             | 2                  |
| EIGHT LR 32k                         | 5.2    | 0.12               | 2.3                 | ~1                   | 2 (Red 1/10)       |
| EIGHT LR 2x32k, cross-product        | 10.4   | 0.07               | -                   | ~1                   | 1                  |
| EIGHT LR 128k (6 seeds)              | 23.2   | 0.06               | 1.4                 | ~1                   | 1                  |
| EIGHT LR 2x128k, cross-product (3)   | 46     | 0.03               | -                   | ~1                   | 1                  |

- The flipping parameter is Red's blue channel: true ratio 0.68 (just below 1). Current estimator: 0.03 to 4.19
  across 10 seeds (sd ln 1.25). LR 128k: 0.59 to 0.75 (sd ln 0.08), every seed says "not constrained".
- True ratios below 1 in EIGHT: Red B 0.68, Orange B 0.17, Green R 0.25, Blue R 0.23 (strongly absorbed channels:
  the wall is saturated there, so the card barely sees mu_t). CMYKW: lowest is Black R 3.1, everything well above 1.
- "Cross-product" = information from the product of two independent half-runs, sum_o g_1 g_2^T (U-statistic,
  Hoeffding 1948): unbiased for J^T J, removes the noise bias; mild downward bias of the ratio (0.9-1.0) from the
  matrix inverse.
- Options asked about: CRN with same seed (the current code already uses the same seed; without anchoring it is not
  CRN, see section 2); the reciprocal kernel's differentiable path = its LR gradient (best: 8-15x cheaper per sample
  than the FD rows and unbiased); larger step (bias O(h) for forward, O(h^2) central; the anchored central FD at
  h = 0.1 matched LR in mean but had more variance and cost 12x); averaging (works, = more photons). The
  deterministic 2D cell solver with adjoint gradients (v2/cell2d.ts) would give zero spread, but cellSupports()
  rejects the mirror backing the engine uses for 90-degree walls (hybrid.ts cellBacking); adding a reflective
  boundary to cell2d is a solver change (out of scope here, worth a separate step: it would make the whole coverage
  deterministic).

## 4. The criterion, derived

Parameters per filament f and channel c: theta_fc = ln mu_t, u_fc = -ln(1 - albedo).

4.1 Observation model. Each accepted mixture cell o gives a 3-vector residual in the fit's own metric (Lab difference
scaled so that its norm is dE00, calibrate.ts:384-395). Noise: r_o ~ N(0, (sigma_o^2 / 3) I_3), split isotropically
over the three coordinates, with sigma_o^2 = sigma_photo,o^2 + sigma_mc,fit^2 + sigma_model^2:

- sigma_photo,o: the cell's own measurement error (measureCard emits relSe, cardMeasure.ts:654) in quadrature with the
  capture-to-capture term; until wired, PHOTO_NOISE_DE00 = 1.3. Open item: 1.3 is "repeat-photo agreement"; if that
  is the rms difference of two photos, the per-photo sd is 1.3/sqrt 2. Settle from the ledger before use.
- sigma_mc,fit: the fit's own Monte Carlo noise per observation, fitTarget(n) (photonBudget.ts) - known.
- sigma_model: model discrepancy. Treat as iid across distinct recipes (Kennedy and O'Hagan 2001; Brynjarsdottir and
  O'Hagan 2014 for why ignoring it gives over-confident parameters). Prior value sigma_0 with nu_0 degrees of freedom
  from development residuals (Prusa fitting set, 4-fold CV on row-disjoint folds, not by filament: every filament of a test row also occurs in training; material-disjoint folds of that set do not exist, corrected Dec 16). After the fit, the card's own residuals update it:
  sigma_post^2 = (nu_0 sigma_0^2 + RSS) / (nu_0 + nu), nu = 3 n_mix - p_free (pure cells are reproduced exactly by
  the albedo inversion: they carry 0 residual and 0 dof, exclude them from both). This is the scaled-inverse-chi^2
  posterior (Gelman et al., BDA3 ch. 3); with nu_0 = 0 it is Seber and Wild's RSS/(n - p). It is the misfit-as-noise
  (Birge) approximation; the sandwich covariance (White 1982) is the robust alternative if the residuals are very
  unequal. Misfit that is common to both arms (the estimate also has it) cancels in the comparison below; only its
  effect on the variance of theta_hat counts, which is what sigma_o carries.
  Current code: whole sigma to each channel separately (conservative by up to 3x in variance) and no misfit or MC term.

4.2 Albedo jointly (yes). The fit re-inverts u so that the pure wall equals the measured pure cell (calibrate.ts
247-268), so u_hat = u(theta_hat, y_pure). By the implicit function theorem du/dy_pure = 1 / (dR_pure/du) and
du/dtheta = -(dR_pure/dtheta)/(dR_pure/du) (both exact from adding-doubling). The delta method then gives the
covariance of the estimator the fit actually uses: with G the effective Jacobian (along the constraint, as now) and
H = dh_mix/du (dR_pure/du)^-1 the sensitivity of the mixtures to the pure-cell reading,
Cov(theta_hat) = A^-1 [G^T W G + G^T W H S_pure H^T W G] A^-1, A = G^T W G, W = diag(3 / sigma_o^2),
with S_pure the pure cells' noise covariance. When S_pure -> 0 it reduces to today's A^-1. Treating the pure cell as
exact understates the variance most for mixtures dominated by one filament. Shared K and W reference strips enter
the same way.

4.3 Comparator (option a). The estimate's error is described by an empirical-Bayes population prior:
theta_fc - theta_est,fc ~ N(b_c, sigma_p,c^2) across materials, estimated on Prusa's fitting set by material-disjoint
folds (method of moments: observed variance of ln(mu_fit / mu_est) minus the mean sampling variance of mu_fit;
Morris 1983, DerSimonian and Laird 1986), with the 2A estimator as theta_est. This is the "TD as a population prior"
form the methods audit asks for (methods-audit-2026-12.md item 4) and it is what 2A's E3 arm (shrink toward E2)
needs anyway. Until it exists, ln 2 stays as a declared, unvalidated assumption (and the START_SCALES attribution is
removed).

4.4 Decision (per parameter, then per material).

- Statistic for parameter (f, c): D_fc = ln( V_fc / sigma_p,c^2 ), V_fc = the marginal variance of theta_hat_fc from
  4.1-4.2 with every other candidate parameter free (Schur complement; zero-information directions give V = inf).
  Fit theta_fc iff D_fc < 0. This is the squared-error comparison of two estimators (Lehmann and Casella, ch. 4/5);
  no constant of its own. Equivalent to today's ratio >= 1 when sigma_p = ln 2 and sigma = 1.3.
- Joint: backward elimination. Start with all parameters of filaments with an accepted pure cell free; drop the
  parameter with the largest D > 0; recompute with dropped parameters fixed at the estimate, whose prior error now
  propagates into the free ones (omitted-variable term A^-1 G_free^T W G_fix S_p G_fix^T W G_free A^-1 added to V);
  repeat until all free parameters have D < 0. Deterministic, n <= 24 parameters: trivial cost.
- Per channel, not per material. The fit's keys are (f, c) pairs already (calibrate.ts keys); passing the free set as
  pairs lets Red fit R and G and keep the estimate's B, instead of throwing away two determined channels. This is
  a change to which parameters are free, not to the search (lead decision: it touches FitOptions.free).
- Label: material "calibrated" when all three channels are fitted and the albedo is measured; "partly calibrated"
  when some are (UI wording is the lead's / Maia's call); always show the predicted-colour sd on the set's
  candidate mixtures as the (b) figure.
- Also a finding: a filament with a measured solo cell and an undetermined mu_t can still take its albedo from the
  measured solo at the estimate's mu_t (re-inversion only). Today such a filament keeps the published-colour albedo.
  Lead decision whether that middle state is wanted.

4.5 Stability without magic constants: sequential decision with bounded resampling risk.

- Determinism first: seeds from hash(recipeKey) and batch index, never plan position or a global seed0, so the same
  accepted cells give a bit-identical result, and a reordered plan gives the same result.
- Requirement (to be fixed by the lead/Maia, it is a product spec, not a fitted constant): probability eps that a
  recompute with fresh Monte Carlo seeds on the same cells changes any decision. With m decisions (3 per filament),
  each run's per-decision wrong-side probability alpha = eps / (2 m) (Bonferroni; two runs).
- Compute rows in B = 8 independent batches (seeds by key and batch), the U-statistic information, and the jackknife
  sd s_fc of D_fc. Decide when |D_fc| > t_{B-1, 1-alpha} s_fc. Otherwise double the photons of only the rows that
  carry f (Pasupathy 2010 style sample-size growth) and repeat, up to a cap. At the cap, still ambiguous -> keep the
  estimate and mark "borderline" (a reshoot or more photons could change it). This is Gandy's (2009) "Monte Carlo
  decision with uniformly bounded resampling risk" in its simplest form; Besag and Clifford (1991) for the
  sequential idea. The flip guarantee holds except for parameters whose true |D| < 2 t s(cap), which are reported.
- Hysteresis relative to the previous calibration is rejected: it makes the decision depend on history, the same
  path dependence as R1.

4.6 Where to evaluate J: modelFromSet(active set) (the clean estimate), as in a locally optimal design
(Chaloner and Verdinelli 1995). Not currentModel() (CalibrationDialog.tsx:283): that makes the gate depend on the
previous fit (R1). The label after the fit may be re-evaluated at theta_hat (Laplace at the mode). Robustness check
offline: average the information over prior draws (pseudo-Bayesian design) and see whether decisions change.

## 5. Implementation plan (Sonnet implementer, one step each; fresh clone; honest-evaluation rule applies)

1. Rows by LR gradients (no rule change yet). In cardCoverage.ts replace the forward-difference rows by one kernel run
   per recipe and channel with grad {mut, alb} (buildKernelInput + runKernel + chainToBase, as hybrid.ts
   cellPredictGrad does for the cell), g_f = mut_f dR/dmut_f + (1 - alb_f) du_f/dtheta_f dR/dalb_f; du/dtheta from
   adValue central differences on the pure wall (fallback: LR on the pure wall if !adIsExact). Seeds from
   hash(recipeKey) + batch; B = 8 batches; information by the cross-batch U-statistic, PSD-projected. Delete
   FD_STEP and the false comment. Photons: 128k per recipe in total (16k per batch) to start, about the current cost.
   Acceptance: (a) unit: on 3 fixture recipes the LR row equals a 512k-photon anchored central FD within 3 standard
   errors; (b) determinism: two calls, identical output; plan reordering, identical output; (c) slow tier or
   sim.yml: 10 seed sets on CMYKW and EIGHT give one decision set and worst max/min ratio <= 1.5 (measured 1.8 / 1.4
   for a single 128k run; the 8-batch U-statistic should be lower; report as printed); (d) existing
   cardCoverage tests still pass (Green, Blue estimated; Jet Black calibrated hold at the truth values above; Red is
   not asserted today - add "Red B not constrained").
2. Evaluate at the clean estimate: CalibrationDialog passes modelFromSet(active set) (or the stage-1 clean-estimate
   helper) to runCoverage, not currentModel(). Acceptance: component test spies the model passed; a second
   calibration with a different current model gives the same coverage.
3. Noise model (4.1): per-cell sigma from relSe where present, sigma_mc,fit from fitTarget, sigma_model from a
   declared constant file (0 until step 5) with nu_0; full Lab 3-vector Jacobian with sigma^2/3 per coordinate;
   post-fit sigma_post and label re-evaluation (no refit). First settle whether 1.3 is per-photo or pair-difference
   (ledger). Acceptance: rows given (no Monte Carlo): information scales as 1/sigma^2; pure cells excluded from nu;
   a synthetic RSS far above expectation turns a borderline parameter to estimated.
4. Albedo by the delta method (4.2). Acceptance: given rows: S_pure = 0 reproduces step 3 exactly; a closed-form
   two-filament case matches.
5. Empirical-Bayes sigma_p (4.3), on GitHub Actions (sim.yml, branch): per Prusa fitting-set filament,
   material-disjoint folds, fit mu_t from its mixtures, ln(mu_fit/mu_est) with the 2A estimator, method of moments
   per channel with a bootstrap CI; also the development residual sd for sigma_0, nu_0. Fitting set only: never the
   Prusa holdout, the check print, the model test print, TK prints or the Dec 13 card. Acceptance: reproducible with
   fixed seeds; JSON with provenance committed; MU_PRIOR_SD replaced with a reference to it.
6. Decision (4.4-4.5): per-parameter D, backward elimination with omitted-variable propagation, sequential band,
   "borderline" state, per-(f, c) free list (needs lead sign-off: FitOptions.free accepts pairs; fitCore keys
   filter), reshoot message per parameter. Acceptance: given-row unit tests (identifiable / unidentifiable /
   collinear / omitted-variable case); stability test: 20 seed sets, EIGHT and CMYKW, zero decision changes outside
   "borderline"; the eps requirement documented with its owner.
7. Synthetic validation (Actions; pre-register seeds, the list of unprinted target mixtures and the pass criteria
   before running): draw truths from the empirical prior around modelFromSet for CMYKW, EIGHT and dev-set filaments;
   simulate cards with sigma_tot noise (incl. a discrepancy term); run gate + fit; score prediction dE00 on the
   unprinted mixtures. Pass: (i) freed parameters lower the error vs the estimate at the predicted rate; (ii) Wald
   interval coverage q68/q95 within binomial bounds; (iii) profile likelihood (Raue et al. 2009) on 3 borderline
   parameters agrees with the Wald verdict, else document one-sided identifiability.

## 6. Risks

- LR variance has heavy tails where mu_t is near the majorant (score -scale/(mumax - mue)); the 1.25 margin bounds it,
  but check dark mixtures with K at high fraction (the EIGHT runs include Jet Black and looked fine).
- Linearisation at the estimate can mislead when the truth is far (saturated channels are one-sided identifiable).
  Step 7's profile check is the guard.
- Until step 5 sigma_p = ln 2 is still an assumption; parameters near D = 0 (Red B) depend on it.
- Per-channel freeing changes FitOptions.free; if the lead keeps per-material freeing, use "all three channels
  D < 0" (today's rule) with the new estimator, which is stable but wastes determined channels.
- Treating discrepancy as iid across recipes over-credits many near-duplicate cells; the card's distinct recipes keep
  this small.

## 7. Not checked

- No fit was run; the synthetic validation (step 7), profile likelihoods and prior-averaged designs were not run.
- sigma_p and sigma_model were not estimated (need the Actions run of step 5).
- Open (S5, Dec 16): 4.3 describes the unweighted moment estimate of sigma_p; S3 v2 declares DerSimonian-Laird (precision-weighted) primary and reports the unweighted one beside it. Reconcile the two texts when S5 adopts a sigma_p. S3 v2 does not inflate sigma_p for the over-confidence of its leave-one-out check; any calibration factor is S5's.
- Whether 1.3 dE00 is a per-photo sd or a pair difference.
- Rows only for 90-degree walls on the mirror interior (the card); other geometries not tried.
- The clean model was currentModel() in a fresh store (the set default), assumed equal to modelFromSet; not compared
  bit for bit. Timings were taken at load 13-18 on the shared 4-core box: relative only.
- Monte Carlo spread from 6-10 seeds per arm: the sd figures themselves carry about +-25 % sampling error.

## References

Raue et al. 2009, Bioinformatics 25:1923 (doi 10.1093/bioinformatics/btp358). Glasserman 2004, Monte Carlo Methods
in Financial Engineering, ch. 7. L'Ecuyer 1990, Management Science 36:1364 (IPA, SF, LR). L'Ecuyer and Perron 1994,
Operations Research 42:643 (FD with CRN rates). Mohamed et al. 2020, JMLR 21(132). Hayakawa et al. 2001, Opt. Lett.
26:1335 (perturbation Monte Carlo in photon migration). Hoeffding 1948, Ann. Math. Stat. 19:293. Seber and Wild 1989,
Nonlinear Regression. White 1982, Econometrica 50:1. Kennedy and O'Hagan 2001, JRSS B 63:425. Brynjarsdottir and
O'Hagan 2014, Inverse Problems 30:114007. Gelman et al. 2013, BDA3. Morris 1983, JASA 78:47. DerSimonian and Laird
1986, Control Clin. Trials 7:177. Lehmann and Casella 1998, Theory of Point Estimation. Chaloner and Verdinelli 1995,
Stat. Sci. 10:273. Gandy 2009, JASA 104:1504. Besag and Clifford 1991, Biometrika 78:301. Pasupathy 2010, Oper. Res.
58:889.

## 8. Implementation status, steps 1 to 4 (Sonnet implementer, Dec 15)

Done in `app/src/lib/calibration/cardCoverage.ts` (rows and noise model), `cardCoverageRun.ts` and `coverage.worker.ts`
(clean estimate, reading errors), `CalibrationDialog.tsx` (passes `cleanEstimate(Sets.activeSet())`, not `currentModel()`).
Judged on synthetic identifiability and seed stability only; no photo, the Dec 13 card was not opened. The 1A predict
interface (`predictApi.ts`) has no gradients, so the rows use the engine directly (`buildKernelInput`, `runKernel`,
`chainToBase`), as `hybrid.ts` does.

- Rows: one kernel run per recipe, channel and batch with score-function gradients (`mut`, `alb`) and `chainToBase`.
  8 batches; mixtures 96k photons per channel in total (12k per batch), pure walls 32k. Seeds
  `fnv1a("seed0|recipeKey|batch")`, so a row does not depend on its position in the plan or on the other recipes. The
  information comes from the cross-batch (U-statistic) products, projected to the PSD cone. `FD_STEP` and its false comment
  are gone.
- Deviation from the plan, forced: `du/dtheta` of the pure wall is NOT from adding-doubling. `ad.ts` must not ship
  (`scripts/check_bundle.mjs` fails the build: it was removed from the bundle for size, commit 9e38cf2), so it comes from
  the same score-function runs on the pure wall (the plan's fallback), `du = -mT mU / (mU^2 + se^2)` (Wiener shrinkage:
  -dT/dU where the wall responds to the albedo by more than its standard error, 0 where not). Against adding-doubling at
  the clean estimate the unsaturated channels agree to a few percent (du about -0.7 to -1.5, error up to 0.08 at 128k, more at
  32k); the saturated channels (dU of order 1e-4) give du of order -1000 in both. Adding-doubling is used in the slow tests
  as the exact reference. Cost: the pure walls of a translucent filament with the mirror interior are the expensive runs
  (128k each took the CMYKW coverage from 19.5 s to 30 s; 32k costs about 3 s).
- Noise (section 4.1): `sigma_o^2 = PHOTO_SD_DE00^2 + relSe through the Lab Jacobian + fitTarget(median n)^2 + sigma_model^2`,
  `sigma_model` = 1 dE00 with nu0 = 3 (ASSUMPTION, placeholder pending step 5), `sigmaModelPosterior` implements
  `(nu0 s0^2 + nu max(0, 3 RSS / nu - noise)) / (nu0 + nu)`, nu = 3 n_mix - p, on the norm scale of `coverageOf` (corrected Dec 16: the
  first version returned the per-coordinate sd and left the photo and Monte Carlo noise in the residual); it is not wired to a fit result (the fit returns no RSS today). The residual of
  an observation is split over the three metric coordinates (variance `sigma^2 / 3` each) and the three channels are coupled
  through `M = 3 J'J / sigma^2` (full 3 x 3 Jacobian); the old code gave the whole sigma to each channel.
- Albedo (4.2): delta method with `B S B'`, S from the pure cells' reading error and the fit's inversion noise (no model
  discrepancy). Shared K and W strips are not propagated (open).
- Rule: unchanged, per (filament, channel) ratio >= 1, `sigma_p` = ln 2 (assumption, pending step 5), a material is
  "calibrated" when all three channels pass and the albedo is measured. Per-pair `free` and the sequential band are step 6.
- Known property of the rule, not changed here: two collinear filaments (`A` of rank 1) have a ratio that tends to 1 from
  below (the marginal of the regularised inverse), never above it. Step 6's Schur complement removes it.

Measured (4-core box at load about 1, 10 seed sets `11 + 1009 s`, plan order as planned; "sd" is the median over parameters of
the sd of ln ratio, "max/min" the largest max/min of one parameter's ratio over the seed sets):

| set   | version              | s per coverage | median sd ln ratio | worst max/min | decision sets                          |
| ----- | -------------------- | -------------- | ------------------ | ------------- | -------------------------------------- |
| CMYKW | before (FD 0.3, 8k)  | 13.5           | 0.407              | 8.08          | 1                                      |
| CMYKW | after (LR 8 batches) | 16.9           | 0.177              | 2.54          | 1                                      |
| EIGHT | before               | 13.8           | 0.506              | 143.85        | 2 (Red B flips 1 of 10)                |
| EIGHT | after                | 12.6           | 0.066              | 2.33          | 1 (Red, Orange, Green, Blue estimated) |

The "after" ratios are on the new noise scale (sigma_photo 0.92, plus the fit's Monte Carlo and discrepancy terms, with the
Jacobian coupling), so before and after ratios are not comparable in size, only in spread. Red B stays below 1 (about 0.5);
Orange B 0.18, Green R 0.01 and Blue R 0.0 are saturated channels. The "LR 128k both" variant had sd 0.147 / 0.056 but
30 s / 27 s (2.2x, over the stop limit), the (64k, 32k) variant sd 0.278 / 0.094 at 12.5 s / 9.9 s. Slow-tier checks
(`cardCoverage.slow.test.ts`): LR rows against a 512k-photon anchored central FD with the exact du, worst |LR - FD| / se
2.60 (CMYKW) and 2.42 (EIGHT) over 3 recipes per set; ten seed sets give one decision set on both. Fast tier
(`cardCoverage.test.ts`): order independence, determinism, noise scaling, the closed form of the albedo term.

### Dec 16 corrections (review of main 686feda to df1677c)

- Photo noise: `PHOTO_SD_DE00` 0.92 -> 1.035 (median-to-rms of the chi distribution with 3 degrees of freedom, section 0, "Finding for
  D-e"). `sigmaModelPosterior` now works on the norm scale of `coverageOf` and removes the photo and Monte Carlo noise from
  the residual (`3 RSS / nu - noise`), see its header; still not wired to a fit result.
- Seed stability (slow test, 10 seed sets, synthetic, no photo; the Dec 13 card not used), before -> after the photo noise change:

| set   | median sd ln ratio | worst max/min | decision sets | calibrated slots (0-based)                               |
| ----- | ------------------ | ------------- | ------------- | -------------------------------------------------------- |
| CMYKW | 0.177 -> 0.171     | 2.54 -> 2.47  | 1 -> 1        | 0 1 2 3 4 -> 0 1 2 3 4 (unchanged)                       |
| EIGHT | 0.066 -> 0.065     | 2.33 -> 2.50  | 1 -> 1        | 2 5 6 7 -> 2 5 6 7 (unchanged), same constrained pattern |

- Cross-batch bias (review): every mixture batch used the same pooled pure-wall estimate of du/dtheta, so its error was common
  to all batches and the cross-batch product `gg` kept a bias sU^2 Var(du/dtheta), which the header said was removed. Now batch
  b uses du/dtheta from its own pure-wall run alone (Wiener shrinkage with the single-batch variance of dU), independent of
  the other batches and of the mixtures' runs, at the same total pure-wall photons. Cost, CMYKW plan, all cells, 96k/32k
  photons: 14.9 s before, 15.1 s after (1.0x). The alternative of a full-photon pure estimate per batch (8 x 32k) took 31.5 s
  (2.1x, over the 1.3x limit) and was not taken. Per-batch estimates of a noisy dU are shrunk harder, so the mean over the
  batches of du/dtheta is slightly nearer 0 than the pooled one; the effect on the slow tests: anchored FD worst |LR - FD| / se
  2.60 -> 1.97 (CMYKW), 2.42 -> 1.24 (EIGHT); seed stability sd 0.171 -> 0.161 (CMYKW), 0.065 -> 0.067 (EIGHT); decision sets
  unchanged (1 each, same calibrated slots).
