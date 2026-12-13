# Amendment 5 (2026-12-13, before any set N window is read): registration acceptance

Nothing in `README.md` (Amendments 1 to 4), `predictions.json` or `predictions_amendment4.json` is changed. No set N window
colour statistic was computed and no prediction was opened for this amendment.

**Registration acceptance.** A photo's registration is accepted only if G1-G3 pass for every scored and reference window.
Windows failing G4 or G5, computed blind before scoring, are unreadable. If a round-1 photo fails registration, the other frames
of the same view are tried in manifest order (B front: 0030, 0021, 0031; A front: 0033, 0034, 0025), chosen on geometry only.
The cell value stays the median over accepted photos, with the G6 flag reported. If no frame of a view passes, its cells are
unreadable and the family thresholds (7 of 8, 19 of 24) apply. Registration may use more corner clicks or model-based edge
refinement; no window statistic is used. Windows are not shrunk.

## Guard definitions

- **G1 (fit).** Weighted LM with sigma = 0.3 px for snapped clicks and 1.5 px for hand clicks (the existing `clicks.ts` values).
  Pass if chi2 <= chi2_0.99(dof).
- **G2 (held-out checks).** Mahalanobis z^2 = e^T (J Sigma_theta J^T + sigma_c^2 I)^-1 e <= the chi2_2 quantile at 0.05/2. Check
  corners must be visible from the fitted pose (a ray test against the plate model); hidden checks are invalid and must be
  replaced, not passed.
- **G3 (containment).** Every scored and reference window satisfies min inset >= z u + 2 px. u is the largest 1-sigma semi-axis of
  the propagated corner covariance, with Sigma_theta scaled by max(1, chi2/dof). z = Phi^-1(1 - 0.05/(4 N_windows)).
- **G4 (straddle / homogeneity).** Outer ring against core of the window, |median difference| / SE <= the Bonferroni z.
  SE = MAD/0.6745 with n corrected by the existing PIX_CORR.
- **G5 (clipping).** clipFrac <= 1 - q - z sqrt(q (1-q) / n_eff) for the statistic's quantile q.
- **G6 (cross-photo flag).** chi2 across frames > chi2_0.99(n-1) using per-frame SEs. The flag is reported; a frame is never
  dropped for it. Huber with MAD scale only for n >= 4.

Implementation: `app/src/lib/calibration/guards.ts` and its users (commit recorded in the report of the step that follows this
amendment). The amendment is committed before any guard code.
