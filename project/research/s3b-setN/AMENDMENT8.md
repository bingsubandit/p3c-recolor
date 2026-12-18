# Amendment 8 (2026-12-18, before any set N photo, click file, registration or window statistic): edge-fit error model, covariance, adequacy test and start

Status: registered by the lead (decisions (h) added), implemented in `edgeRegister.ts` and tested on synthetic renders only (section (i)). Drafted without opening any set N photo, click file, sealed file or set N
measurement; the only evidence used is the code at ea6db83 and its synthetic-render results as reported by the
implementer. Nothing in Amendments 1-7, `predictions.json`, the decision rules of D3 and D2, the photo controls, the
guard levels (G1 at 0.99, G2 at 0.05, G3's z and its 2 px term) or the readability thresholds is changed.

## Why (synthetic evidence only)

1. The registered covariance (6(b)6: cluster-robust, edges as clusters, G/(G-7)) covers 3/50 (T) and 15/50 (F) at 95 %
   in the estimator's own generative model, 34-38 % in a linear simulation where the true covariance covers 93-97 %.
   Known cause: with about 25 clusters, unequal leverage and a 7-parameter target, CR1 is biased low and its joint Wald
   test over-rejects badly (Cameron, Gelbach and Miller 2008; MacKinnon and Webb 2017; Pustejovsky and Tipton 2018).
   It also assumes independent clusters, which the print does not give: an edge is the meet of two printed faces, and a
   face's offset moves every edge it bounds. Clustering at the level that is independent (the solid) leaves too few
   clusters for 7 parameters.
2. G1 (6(b)7) passes 49/50 in the per-edge generative model but 43/50 (T) and 29/50 (F) on renders with a per-face print
   error of the same size (0.2 mm uniform). Its null model (independent per-edge error of variance sigma_g^2) is not the
   print's error structure, so the false rejection rate is 14 % and 42 % instead of 1 %.
3. 25-40 % of T starts with arbitrary roll converge to a wrong depth (the focal length / distance ridge of a near
   top-down view: the image scale is determined, f and Z separately only by the relief).
4. sigma_n (6(b)6: "step noise at 1 px / sqrt(2)") is taken from `stepNoise` of the BLURRED planes. For white noise
   the 5-tap binomial blur makes the 1 px difference sd 0.173 of the pixel sd (2D kernel autocorrelation: lag 0
   (70/256)^2, lag 1 (56/256)(70/256)), so sigma_loc is about 8 times too small against the Cramer-Rao derivation,
   whose sigma_n is the noise of the observed image.

Since every variance component is known in advance (sigma_loc from Cramer-Rao, sigma_g from the print tolerance), the
established estimator is generalised least squares with that covariance (Aitken), tested for adequacy by its own
residual chi-square and inflated by max(1, chi2/dof) in G3 as already registered. No component is estimated from set N.

## (a) Error model (replaces 6(b)6 and the per-edge model behind 6(b)7)

Probe residual at the true camera: e_i = sum_f Z_if g_f + beta_j(i) + eps_i, with

- g_f, one per plane of each convex solid of `plateSolids` (the faces the render `printed()` displaces), mean 0,
  variance sigma_g^2 = (0.2 mm)^2 / 12 (6(b)6, unchanged). Z_if = n_i^T J_proj(X_i) a_f (px per mm), where a_f is the
  dual vector of face f in the plane normal to the edge's direction: the edge line between faces f1, f2 moves by
  delta = g_f1 a_f1 + g_f2 a_f2 with n_f1 . delta = g_f1, n_f2 . delta = g_f2 (sloped faces: their displacement as
  printed, as in `printed()`).
- beta_j, one per model edge, variance b^2 / 3: the sub-pixel peak bias of the parabolic interpolation, bounded by
  b = max over sub-pixel phase of the peak error of the detector (baselines, blur, PEAK_SPAN_PX) on a noiseless ideal
  step blurred by sigma_t, computed in closed form or on a fine phase grid; uniform phase gives b^2 / 3. No data.
- eps_i independent (probes 3 px apart, 6(b)3), variance sigma_loc,i^2 with sigma_n taken from `stepNoise` at 1 px of
  the UNBLURRED planes, divided by sqrt(2) (the Cramer-Rao derivation's pixel noise).

V = diag(sigma_loc^2) + sigma_g^2 Z Z^T + (b^2/3) C C^T (C: probe-to-edge indicator), inverted by Woodbury (about
one random effect per face plus one per edge).

## (b) Estimate and covariance

Unchanged: model edges, visibility, probes, drop rules, response, gate, search window, Tukey biweight with MAD scale,
Levenberg damping and trust region. Tukey weights set the inliers (weight > 0) and down-weight them through the
diagonal part: D_ii = sigma_loc,i^2 / w_i. The step is the GLS step with V. Final covariance:
Sigma = (J^T V^-1 J)^-1 over the inliers at the final camera. It replaces the sandwich in G2 and G3 (6(b)8). With V
diagonal it is the card detector's covariance without s^2 (the scale enters through G1, as registered).

## (c) G1 (replaces 6(b)7, same level)

m = the G cluster means of the inlier residuals (clusters with at least 3 inlier probes). Their covariance after the
fit is C_m = S (I - H) V (I - H)^T S^T, H = J (J^T V^-1 J)^-1 J^T V^-1, S the cluster-averaging matrix.
chi2 = m^T C_m^+ m, dof r = numerical rank of C_m (eigenvalues above 1e-12 of the largest, the floor of `spdInverse`),
pass when G >= 8 and chi2 <= chi2_0.99(r). Under Gaussian errors chi2 ~ chi2(r) exactly; with independent per-edge errors
and a fit on the edge means it is the registered statistic with r = G - 7. G3's scale stays max(1, chi2 / r).

## (d) Start (adds to 6(b)5)

The fit is run from K = 7 starts: the hand-click camera, and the hand-click camera moved by k = -3..3 (k != 0) standard
deviations along the principal axis of its covariance in image units (the generalised eigenvector of Sigma_click with
the largest projected corner variance; 3 sigma = 99.7 %, the convention of 6(b)5). Each start runs the registered fit.
The chosen solution is the one with the lowest Tukey objective evaluated on the common set of all visible model sample
points of the final cameras (rho capped at (c s)^2 / 6 where no observation exists, as in the step acceptance), ties by
start order. G1-G3 are applied to the chosen solution only. All starts' objectives and cameras are reported.
Multi-start of a non-convex M-estimator with selection by its own objective is the standard remedy (S/MM-estimation).

## (e) Validation before use (synthetic renders only; stop conditions)

In `edgeRegister.test.ts`, 50 seeds per view, on image renders with per-face print error (`printed()`, 0.2 mm) and on
the generative model, with T roll uniform 0-360 degrees and tilt 0-15 degrees:

1. 95 % coverage of the 7-parameter Wald region and of the 2D corner containment at G3's z: in the binomial band.
2. G1 pass rate in the band of 0.99.
3. No accepted (G1-G3 pass) solution with a corner error above G3's need; wrong-depth solutions occur in 0/50 or are
   all rejected.

If any of 1-3 fails, nothing is tuned: the implementer stops and reports, and the lead decides before set N is run.
The `it.fails` test becomes a passing test only by meeting 1.

## (f) Unchanged item-5 choices, now registered

Parabola through the peak and +-1 px; nominal cameras aimed at the centre of the base top face, distances to the fit
corner centroid in 3D plate mm; visibility chord at most 0.1 mm (6(b)2); trust region over every visible sample of every
model edge; the full fitted camera stored in `accepted_photos.json`.

## (g) Scope

The same code registers the tops print's photos; this amendment applies to them. Its own pre-registration cites it.

## (h) Lead decisions added at registration (2026-12-18)

(a) G3 is applied per cell (per window), as prereg section 4 states, not per photo. Reason: G3 tests one window's
contamination (is this window inside its patch by more than the position error), so a failure removes that cell only and
the photo stays. G1 (the edge-fit adequacy of the whole photo) and G2 (the held-out corners) stay per photo. Code:
`checkRegistration` reports `registered` = G1 and G2 and each window's own `pass`; `setn_register.sim.ts` drops a photo
for G1 or G2, never for G3, and lists a window as readable only when its own G3, G4 and G5 pass; the scoring
(`setnScoreLib.ts`) reads each cell from the photos that list its window. (`accepted`, all windows, stays for the app.)

(b) T view: no fallback frame. The registered photo stays the only one for its piece and view; a failed registration
does not fall back to a second frame, a hand-click camera or another photo. Reason: a fallback is a second look at the
data with a different rule, which the pre-registration forbids ("all attempts are kept, nothing is redesigned").

(c) PSI_F and PSI_T: the score sim computes the angles deterministically from the camera stored in
`accepted_photos.json`, and `setn_s3b_predict.sim.ts` takes them through `ACCEPTED_PHOTOS=<accepted_photos.json>`
(`sims/setnPsiLib.ts`). Rule: for an accepted photo of piece p, e = atan2(C_z - T_z, T_y - C_y) in degrees, C the camera
centre and T the framed target of the piece (`pieceFrame`), measured in the cross-section plane (y, z), yaw ignored;
F: psi = e (elevation); T: psi = 90 - e (tilt from vertical toward the front); a view's psi is the median over its
accepted photos, rounded to 0.1 degree; no accepted photo of a view gives 0. Reason: the angle that decides the
prediction geometry must not be a free choice made after the photos are seen. The frozen `predictions.json` is the
nominal default (psi 0) and is not touched: an angle taken from the registration always writes the angle-named file.
`setnPredictPsi.slow.test.ts` still reproduces the frozen file at the default.

## (i) Implementation notes (choices the draft left open; synthetic renders only)

- Faces: every plane of every solid of `plateSolids` is one printed face; the edge between two planes moves with the
  face offsets g_f (along the normal; the sloped roof along y, as `printed()`), loading n_img . J_proj(X) . a_f px per mm
  (`faceModel`). The edge bias is one effect per model edge with variance b^2 / 3, b = `peakBiasBound()`: the worst peak
  error of the detector on a noiseless step blurred by sigma_t = 1.5 px over a 16 x 16 grid of the phases of the edge and
  of the probe point, both baselines.
- V in the step: the Tukey weight inflates a probe's own location variance (D_ii = sigma_loc^2 / w_i). V in the final
  covariance and in G1: D_ii = sigma_loc^2 (the error model as it is, no inflation), over the inliers.
- G1: m is the mean over each cluster of (I - H) e, the residual after the GLS fit of the inliers at the final camera (not
  of the Tukey fit's last step), because C_m is the covariance of exactly that vector. C_m = S V S^T - (S J) Sigma (S J)^T
  (an identity, no n x n matrix); chi2 uses the Moore-Penrose inverse (eigenvalues above 1e-12 of the largest), r = rank.
  With within-edge variation of J the rank is the number of clusters, not G - 7; with cluster-constant J it is G - 7 and the
  statistic equals the earlier one (unit test).
- The GLS system is solved by Householder QR of the whitened system with the effects first (`glsSystem`): the Woodbury
  form J^T D^-1 J - P^T K^-1 P cancels to noise in the directions the faces can absorb. The step is accepted when the
  weighted GLS objective e^T V_w^-1 e of the inliers (the IRLS majoriser of the Tukey objective) does not rise at the same
  points re-measured at the trial camera (an inlier without observation counts with its window half-width).
- Start selection: the common set is the union of the visible sample points of the seven final cameras; the objective is
  sum rho(e_i) in px^2 at a common scale (the median of the seven MAD scales, floor 0.5 px / sqrt(12)), rho capped where
  an observation is missing or its window leaves the image. The seven starts are k = 0, -1, 1, -2, 2, -3, 3 (the tie
  order). The main axis is the top eigenvector of Sigma^(1/2) Q Sigma^(1/2), Q = sum over the click targets of J^T J, mapped
  back by Sigma^(1/2) (Sigma = the hand-click covariance times max(1, chi2 / dof)).
- sigma_n is `stepNoise` at 1 px of the unblurred planes over sqrt(2); the gate keeps the noise of the blurred planes.
- Test canvas: the T view is rendered on a 1200 x 1200 canvas at 1.12 times the framing distance, so that the plate fits at
  any roll (on a 1200 x 900 canvas a rolled plate leaves the image and only parallel edges survive: the camera is then
  not determined, which is a property of the framing, not of the estimator).

## (j) Synthetic results (2026-12-18, stop condition met; nothing tuned, no test weakened)

50 seeds per view, T roll 0-360 and tilt 0-15 degrees, bands at 0.005 one-sided binomial. Wald = 7-parameter region at 95 %,
containment = 2D corner containment at 95 % family-wise, G1 band lower edge 47 of 50.

- Per-face generative model (print tolerance 0.2 mm per face): T coverage 47/50, containment 49/50, G1 pass 50/50, accepted
  wrong 0/50; F coverage 48/50, containment 50/50, G1 pass 50/50, wrong 0/50 (all inside the bands, band lower edge 43).
- Image renders with 0.2 mm per-face print error: T coverage 40/50 (below 43), containment 47/50, G1 49/50, wrong 0/50.
  F (first 31 seeds, run stopped): coverage 3/31, containment 4/31, G1 22/31, wrong 0/31: far outside the bands.
- Independent per-edge model (the superseded null): G1 passes 3/50 (T), 0/50 (F); coverage 9/50 (T), 4/50 (F).
- Wald statistic on the T renders is centred (median about 6.4 on 7 dof) with a heavy tail; the starts often end at
  different objectives although each "converged" (the registered convergence rule is relative to the standard deviation).
- Selecting the start by a variance-weighted objective instead of an unweighted one changed T coverage from 41/50 to 40/50.
