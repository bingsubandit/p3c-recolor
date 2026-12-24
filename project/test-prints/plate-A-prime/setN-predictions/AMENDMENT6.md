# Amendment 6 (2026-12-13, before any registration code and before any set N run): guard deviations, edge registration

Nothing in `README.md` (Amendments 1 to 4), `AMENDMENT5.md`, `predictions.json` or `predictions_amendment4.json` is changed.
No set N window colour statistic was computed, no prediction was opened, and no set N photo was looked at for this amendment
(the method below is derived from the plate model, the card detector and the existing guards only). Registration may read image
gradients and edges; it reads no window colour statistic and compares nothing with the predictions. G4 and G5 stay blind
pass/fail.

## (a) Deviations of the coded G4 and G2 from Amendment 5 (coded in 4a120d5 and b5ab358, before any colour was read)

1. **Per-axis step detector next to ring-versus-core.** Amendment 5 tests the outer ring against the core. An edge that runs
   through the middle of a window puts the same mix of both sides into the ring and into the core, so that test is blind to it by
   symmetry. The window's pixels are cut into four equal strips along each of its two axes; with m1..m4 the strips' medians,
   D = (3 m3 - 3 m2 + m1 - m4) / 2 is zero for a linear ramp (a lighting gradient) and equals the step for [a, a, b, b]. Its
   standard error is sqrt(5) times that of one strip median (the coefficients square-sum to 5). Three comparisons per window
   (ring/core and the two axes), so the Bonferroni quantile is Phi^-1(1 - 0.05 / (2 N 3)) and G4 passes when all three pass.
   Code: `guards.ts` `homogeneity`.
2. **The 8-bit LSB / sqrt(12) term.** A median of quantised values is only known to one level over sqrt(12) (the standard
   deviation of a uniform rounding error, Sheppard), however many pixels agree. That term is added in quadrature to each median's
   standard error; without it a flat 8-bit window would call a one-level gradient an edge. Linear float data have no term.
   Code: `guards.ts` `straddleTest`, `homogeneity`.
3. **G2 fails when no check is clicked.** A photo without a held-out check has nothing its registration was tested against; a
   check that is hidden from the fitted camera is invalid and does not count. G2 needs at least one visible check and every
   visible check inside its Mahalanobis limit. Code: `v3/registration.ts` `checkRegistration`.

## (b) Model-based edge registration (defined here, in full, before it is run on set N)

Purpose: the hand clicks (sigma 1.5 px) give a corner position uncertainty u of about 5 px against a G3 need of about 20 px
(z u + 2 with z about 3.5). Edges of the plate supply hundreds of independent line measurements. Hand clicks only initialise the
camera; they are not observations in the edge fit. The checks are never used in the fit (they stay held out for G2).

The formulation is the card detector's (`cardDetect.ts` header and `alignStage`): model-based alignment (RAPiD), one 1D
edge probe along the model normal per sample point of a model edge, the sub-pixel peak of the edge response as the
observation, iteratively reweighted Gauss-Newton with Tukey's biweight (c = 4.685), robust scale from the MAD of the residuals
(floor 0.5 px / sqrt(12)), Levenberg damping and a trust region equal to the search window. The unknowns are the 7 parameters
of the pinhole camera of `camera.ts` (focal length, rotation vector, translation; principal point the image centre; the focal
length stays free per photo).

1. **Model edges.** The edges of the convex solids of `plateSolids` (base slab, units, pins, wedge tiles), found as the segments
   between the vertices that lie on two common bounding planes. Each model edge is one cluster. Plate mm.
2. **Visibility (ray test, plate model only).** A sample point of an edge is used only when the segment from the camera centre
   to it passes through no solid by more than 0.1 mm (half the default layer height; a chord shorter than that is inside the
   printed tolerance of the line of sight and is the point's own surface or a grazing silhouette). Silhouette edges count;
   edges behind a solid are excluded. Nothing is decided from the photo here.
3. **Probes.** Samples every 3 image pixels along the projected edge (3 = ceil(sqrt(PIX_CORR)), `guards.ts`: neighbouring pixels
   are correlated over about 6 px^2, so probes 3 px apart are treated as independent). The normal is the image normal of the
   projected edge. A probe is dropped when (i) another model edge's visible sample lies within the search window R of the probe
   (the strongest edge in the window could belong to it), (ii) its window leaves the image, (iii) the edge segment is shorter
   than one probe spacing.
4. **Edge response and observation.** As the card detector: edge difference of the blurred colour planes (binomial blur,
   sigma 1 px) at baselines of 1 and 3 px, best channel, in units of the photo-wide flat-region step noise (`stepNoise`, MAD),
   unsigned (the colours of the mixes are not used: the sign of the step is not known and no colour is read); the observation
   is the parabolic sub-pixel peak, taken at the strongest response in the window above 3 noise sigmas (the card gate). The
   residual e is the observed minus the projected position along the normal (px). A probe without a response above the gate is
   not an observation (a boundary between two like colours has none; "use mixed-colour boundaries with strong contrast" is
   exactly this gate).
5. **Search window.** R = ceil(3 u + r_b) px, with u the largest 1-sigma semi-axis of the projected camera covariance over the
   edge's samples (3 sigma = 99.7 %), scaled by sqrt(max(1, chi2/dof)) so that a bad initial click, which inflates the click
   fit's chi2, widens it; and r_b = 3 sigma_t the blur reach with sigma_t = 1.5 px (the detector's 1 px blur in quadrature with a
   defocus of about 1 px). The first u is the hand-click fit's. After each iteration u is the edge fit's own, so R shrinks
   to r_b plus 3 times the achieved precision. Iterations: at most 12, stop when no parameter moves by more than 0.01 of its
   own standard deviation.
6. **Covariance.** Cluster-robust (sandwich) covariance, Sigma = (J^T W J)^-1 B (J^T W J)^-1 with B = sum over clusters
   (sum_i w_i J_i e_i)(sum_i w_i J_i e_i)^T and a small-sample factor G / (G - 7) (G clusters with at least 3 probes), the
   known estimator for observations that are correlated within a cluster (a printed edge that is off by 0.05 mm is off for
   all its probes). With independent probes it reduces to the card detector's s^2 (J^T W J)^-1. The weights are the Tukey weights times
   1 / sigma_i^2, with sigma_i^2 = sigma_loc,i^2 + sigma_g^2. sigma_loc,i = sigma_n sqrt(2 sqrt(pi) sigma_t) / A_i is the
   Cramer-Rao location sd of a step of height A_i blurred by a Gaussian of sd sigma_t in pixel noise sigma_n (A_i = best channel
   |I(+3 px) - I(-3 px)| / 0.95, which holds 95 % of the step for sigma_t = 1.5; sigma_n = step noise at 1 px / sqrt(2)); sigma_g is
   the printed edge position tolerance: one default layer height of 0.2 mm as a uniform quantisation, 0.2 / sqrt(12) = 0.058 mm, in
   px at the edge's scale.
7. **G1 becomes the edge-fit adequacy test.** The cluster means of the inlier residuals: chi2 = sum_j (mean_j)^2 / (sigma_g^2 +
   mean of sigma_loc,i^2 / n_j) over the G clusters with at least 3 inlier probes, dof = G - 7, pass when chi2 <=
   chi2_0.99(dof) (Amendment 5's limit). G below 8 fails (too few edges to test). The same derivation as before: residuals of the
   fit divided by their noise, here the noise of an edge position (location noise and print tolerance), tested at 1 %.
8. **G2 and G3 as in Amendment 5, with the edge covariance.** G2: the clicked checks (held out; their sigma as before) against
   the edge-fit camera, with Sigma from item 6. G3: windows and parts projected through the edge-fit camera, u from Sigma
   scaled by max(1, chi2/dof) of item 7.
9. **Reporting.** Per file before (hand clicks, as in `registration_check.sim.ts`) and after the edge refinement; the
   standard deviation and correlation of the focal length and the distance (shared intrinsics are a question, not decided here).

## (c) Replacement check targets where the registered ones are hidden

The held-out check corners of the clicking scheme must be visible. The wedge's K-half back corner at x1 and the base back corners
in oblique top views are hidden by taller parts (G2 calls hidden checks invalid). The replacement is chosen by a rule that uses
the plate model alone and no photo: the candidate points are all vertices of the convex solids of `plateSolids` of the piece
(plate mm, in a fixed order: solid order, then plane triple order). A candidate is _robustly visible_ when the ray test of item
(b)2 shows it from every camera of the view's nominal pose set: F views, camera 400 mm away looking at the piece's centre, azimuth
-30 to +30 degrees in steps of 15, elevation 10 to 60 degrees in steps of 10 (the clicking guide's "low to medium angle" and about
50 degrees); T views, azimuth 0 to 330 degrees in steps of 30, elevation 60 to 90 degrees in steps of 10 (a top-down photo held
by hand). The checks are the two robustly visible candidates with the largest distance to the centroid of the fit corners, one
each side of that centroid along x (ties: candidate order). `v3/clicks.ts` `robustCheckTargets` implements it with a test; the
wedge and the T view of a row piece then get the tops of the tallest parts. Where a set N file's existing checks are hidden, its
G2 cannot be tested (no valid check) and it fails G2 under (a)3; this amendment does not substitute any other check for it.

## (d) Re-registration from the existing clicks

The 13 clicks files delivered by the owner are re-registered with the clicks as the initial camera only (item (b)). No new
clicks are requested by this amendment. The 13 files' results (G1 to G3, the blind G4 and G5 pass counts) are reported in a
table before and after.

Implementation: `app/src/lib/calibration/v3/edgeRegister.ts` and its users (commit recorded in the report of the step that
follows this amendment). The amendment is committed before any of that code.
