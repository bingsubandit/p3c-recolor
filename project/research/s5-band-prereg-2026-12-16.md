# S5 pre-declaration: coverage step 6, the band and the 20-seed check (Dec 16 2026)

Declared before the 20-seed run, in the commit that adds `app/sims/s5_band.sim.ts`. Implementation: `app/src/lib/calibration/coverageDecision.ts`, `cardCoverage.ts` (`coverageOf`, `refineCoverage`). Context: `stage2-plan-2026-12-16.md` S5, `coverage-criterion-2026-12-15.md` 4.4, 4.5 and 5.6, `decisions.md` ("S3 closed without adoption", "S1 done: open for S5"). Synthetic data only; no photo, no held-out set, not the Dec 13 card. sigma_p = ln 2 (the incumbent placeholder, not changed here). No colour values appear here.

## 1. The decision (what the code does)

Per (filament, channel) parameter theta_p = ln mu_t, with the information A, the albedo coupling B and the pure readings' covariance S of steps 1 to 4:

- Candidate: the filament has an accepted pure observation (its albedo is fixed). A non-candidate keeps the estimate.
- V_p(F) = [Q + Q A_FX diag(sigma_p^2) A_XF Q + T S T']_pp, Q = A_FF^-1, T = Q B_F, F the free set, X its complement (kept at the estimate, error variance sigma_p^2 each). D_p = ln(V_p / sigma_p^2); fit iff D_p < 0 (the fit has variance below the estimate's).
- Backward elimination from all candidates: drop the largest D > 0, recompute, until all free D < 0. A parameter outside F is judged as if it joined F.
- This is not the regularised marginal of steps 1 to 4. That one divides the data information by the prior information on every parameter at once and is kept only as display (`dataInfo`, `sd`, `ratio`). On the CMYKW card it calls all five filaments calibrated; the unregularised Schur complement with the albedo term gives D > 0 for Black and a band-limited result for several others (section 5).
- Numerical ridge: RIDGE = 1e-6 times the prior information on the diagonal of A_FF before inversion. ASSUMPTION (numerical): a direction with less than a millionth of the prior's information is unidentified; its V saturates at 1e6 sigma_p^2 (D about 13.8), far from every band.

## 2. The band (derivation)

D_p is a noisy number. Its root mean square error is the combination of a Monte Carlo part and a systematic part, which is what "root-MSE" means for D:

- Monte Carlo part s_p: delete-one jackknife over the B = 8 independent batches of the rows (Quenouille 1949, Tukey 1958): s_p^2 = (B - 1)/B sum_b (D_(b) - mean D)^2, each replicate rebuilding A, B, S from the other 7 batches of every row (the cross-batch U-statistic, the albedo follow-up of the batch's own pure run) at the same free set. The metric Jacobian and the noise model are held at the full-data values.
- Systematic part Delta_p (item (a)): the follow-up du/dtheta of the albedo that the rows use is a Wiener (MMSE) shrunk estimate and biased. For the ratio rho = -dT/dU with raw means mT, mU and the variance v of mU behind the shrinkage, the estimate -mT mU/(mU^2 + v) has expectation kappa rho, kappa = mU^2/(mU^2 + v), so the bias is -rho v/(mU^2 + v) (`duBiasOf`; the rows use the mean of single-batch estimates, v = B se^2). Delta_p = |D_p(g shifted by the removal of that bias) - D_p|, one extra assembly. The band is sqrt(s_p^2 + Delta_p^2): the shrinkage bias plus se, as root-MSE.
- Item (b), Fieller: the question "is the follow-up of the albedo determined at all" is decided by the Fieller set of the raw ratio at the nominal level 0.0027 (`fiellerRatio` with t(B-1)), not by the delta-method `duSe`: if the set is not a bounded interval (rays, half line, whole line) the parameter's own band is infinite and it can only be borderline. The empirical se of the single-batch estimates (not the delta se) is the se of `duRmse`. `duSe` is no longer used downstream.
- Decision with t = Student quantile, df = B - 1 = 7, one-sided level alpha = eps / (2 m): fit if in F and D < -t band; keep if D > t band; borderline otherwise. m = number of candidate parameters (15 on CMYKW, 24 on EIGHT: t = 5.80 and 6.27). eps = 0.01 is the lead's requirement (D-d, allowed probability that a recompute with fresh seeds on the same cells changes any decision); the factor 2 is two runs and the division by m is Bonferroni (coverage criterion 4.5).
- Borderline keeps the estimate. The free set is NOT closed under the band by default (`closure` option): the elimination's set stands and undecided members are kept at the estimate and labelled. Reason: the plan says "keep the estimate and mark borderline", and the closed version is fragile: on CMYKW (seed 11, no growth) the 13 free parameters sit 0.25 to 0.6 from D = 0 and fall together once the band reaches about 0.3. Reported as an open design question; the closed variant is not scored here.
- Sequential growth: a parameter with |D| <= t s_p (the Monte Carlo alone leaves it undecided) makes the rows of every recipe that carries its filament redraw at twice the photons with their own seeds (the pure walls of that recipe's filaments too); at most MAX_GROWTH = 1 doubling. ASSUMPTION from cost: cap 2 took the CMYKW coverage from 18 s to 224 s, the EIGHT one from 16 s to 176 s (4-core box, one seed); cap 1 is at most 3 times the rows' cost. A parameter undecided only because of the bias part or an unbounded Fieller set does not trigger growth.
- Reference role (L3): the K or W filament's pure reading is the normalisation, so its albedo is fixed by the convention: its pure covariance is 0 in S (no reading error reaches the mixtures through it) and its mu_t is decided like any other filament's. The bases' common-mode error stays unpropagated (open since step 4). Finding: the previous code already counted the K strip as an accepted pure observation, so black could be calibrated; what changes is S = 0.
- Item (c), weighted against unweighted sigma_p: coverage uses neither, sigma_p = ln 2 as a constant (S3 closed without adoption; decisions.md Dec 16). When an estimate replaces it, coverage uses the DerSimonian-Laird (precision-weighted) between-material variance tau^2 of ln(mu_fit/mu_est): the comparator is the error variance of the estimate on a NEW material, which is exactly tau^2 of the hierarchical model, and DL is the method of moments that stays consistent when the sampling variances of the per-material fits differ by an order of magnitude (they do: dark and saturated materials). The unweighted estimate subtracts the mean sampling variance and is less efficient there; it is reported beside it as a check, as S3 v2 did. A bias b_c of the estimate would enter as sigma_p^2 + b_c^2 (root-MSE of the estimate); b_c = 0 now (E3 is dropped).

## 3. Rows and their cost

Rows are those of step 1 to 4 (96k photons per mixture and channel, 32k per pure wall, 8 batches), now also keeping per-batch values. Growth level L multiplies the photons by 2^L and changes the seed string by `|L`; level 0 seeds are unchanged. Sequential growth applies to the stages 'limited' and 'accepted', not 'filtered'.

## 4. The 20-seed acceptance (declared)

- Fixtures: the CMYKW default card and the EIGHT card of `cardCoverage.slow.test.ts` (same filaments), every cell accepted, stage 'accepted', the shipped options (MAX_GROWTH = 1).
- Seeds: seed0 = 7001 + 1009 k, k = 0..19 (none is 11 + 1009 s, the development seeds, nor 11).
- Decision of a (material, channel) in a seed set: fit, keep or borderline (non-candidates are always keep and do not count).
- A flip is a parameter for which both 'fit' and 'keep' occur among the 20 seed sets. A change between 'fit' (or 'keep') and 'borderline' is allowed by the plan ("no decision change outside borderline") and is counted and reported, not a failure.
- Pass: 0 flips on each fixture. Report also the number of fit/borderline and keep/borderline mixtures, the distinct sets of calibrated materials (the material-level state), and the mean seconds per seed.
- Stop: any flip stops step S5 and is reported; no constant is tuned afterwards, no rerun. A pass is a smoke test of the eps = 0.01 requirement, not a validation of it: 20 seeds without a flip bound the per-pair flip rate by about 3/20 = 0.15 at 95% (rule of three). The validation is S6.
- Run: `.github/workflows/sim.yml` from the branch `s5-band`, one job per fixture and block of 4 seeds (10 jobs), merge job `sims/s5_band_merge.mjs`.

## 5. Findings recorded before the run (development seed 11, not a score)

CMYKW all candidates free: the old rule called every parameter constrained (ratio 2 to 18); the new D at the elimination's set is below 0 for 13 of 15 (Black R and B dropped), with the band 0.05 to 0.5, so several are borderline. EIGHT: Red B, Orange B, Green R, Blue R are keep (the saturated channels), as before. These numbers chose nothing: sigma_p, eps, RIDGE and the cap were fixed from their derivations, not from them. Existing tests whose expected values changed (CMYKW "all five calibrated", EIGHT "Jet Black calibrated") are updated with the reason in the commit.

## 6. Not done here (out of scope or open)

- S6 (synthetic validation of the decision), a change of sigma_p, any estimate or table code.
- The x16 AD-slab against MC-wall geometry pairs (filament 1 channel 0, filament 3 channel 1): open, not examined.
- Wiring per-(filament, channel) free into the dialog and the fit (`FitOptions.free` pairs): `CardCoverage.free` carries the pairs; the dialog still frees whole filaments (`calibrated`, all three channels fit). A partly calibrated filament needs a UI wording and a record in the filament library (Maia's call).
