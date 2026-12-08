# Joint photometric fit (plan items 2 and 3 of `methods-audit-2026-12.md`)

Opt-in: `fitV2Sync / runFitV2(model0, [], { ..., joint: { windows } })`. Without `joint` the ratio-form fit is unchanged.

## Model

Windows come from `buildJointWindows` (`v3/jointWindows.ts`) on the raw `measureV3` readings of every frame: the unit patches, the W and K pins and the wedge tiles, each with the recipe and geometry the optics predict for it. Nothing is normalised first. Per window i, channel c, photo p (a view of a piece in one frame):

    y_ic = F_pc(u, z, group) (R_ic(theta) + s_pc(u, z, group)) + b_pc + e_ic

- R from the kernel (the W and K pins are predicted like any other window); the W pins carry a bleed factor `1 - beta dark_ic` (`dark` from the neighbouring units' readings, `beta` one fitted coefficient with the `BLEED_PRIOR`).
- F: polynomial in u (along the piece) and z (F wall group), one coefficient set per field group (walls or tops; roofs). s: the sheen, carried with the same basis (F s is linear). b: black / flare offset.
- All of F, s, b are linear given R. At every LM step `vp.ts` eliminates them by ridge-regularised weighted least squares and returns the exact Golub-Pereyra projected Jacobian (no extra kernel run). `vp.test.ts` checks it against finite differences.
- The overall scale (gain x field x white) is fixed by the absolute-level anchor on a predicted W pin, as before.
- e is Student-t (nu 4, IRLS weights `(nu + 3) / (nu + m^2)` inside an inner loop, frozen in the Jacobian). The LM objective is the true robust cost (`LmEval.cost`); the IRLS-scaled `r` and `J` give the gradient and the Gauss-Newton matrix.
- sigma_ic^2 = stat_ic^2 + (tau_class max(y_ic, 0.1 scale))^2: pixel statistics and placement (`statRel`) plus one estimated model-error scale per class (wall, roof, top, wedge, pinW, pinK), updated by an EM step between two LM rounds (`rounds`, default 2).
- Laplace: the same rescore pair and sandwich as the ratio form, on the projected Jacobian, so the nuisance correlation is marginalised. The Monte Carlo row variance of the sandwich is the diagonal approximation (each window's own prediction variance, not the shared-prediction covariance).
- Hard exclusion only for lost data (clipped, crushed, unreadable, no reading) and the user's own list. Glare is a robust weight; the glare detector stays a UI hint (`JointWindow.glare`).

Retired on this path (kept for the sequential path until real photos have run on the joint path): `SIGMA_CALIBRATION`, the Birge ratio, the 1.0 / 2.5 cut-offs, the glare sigma and the fixed Lab sigmas.

## Identifiability

`diag.eig` (and `FitV2Result.joint.eig`) report, per photo, the eigenvalues of the unregularised Gram of the nuisance columns, with and without the sheen columns. Sheen is collinear with the black column and the field constant without its ridge, by design (it is identified by the prior only); the field and black columns alone are full rank on every photo of the v3 plate (rows, wedge strip). Design family: see the simulation below.

## Validation (synthetic photos with known optics)

`app/sims/jointFitLib.ts`, `joint_fit.sim.ts` (pre-registration in its header), `joint_fit_accept.mjs`. The scene is checked by `joint_oracle.sim.ts`: the joint model at the truth explains every window class at the noise level (median dE00 0.4 to 0.8, weights near 1.7). An earlier version of the harness fed sRGB-encoded frames as linear RAW, which made every fit and the oracle look bad; fixed before any scored run.

Numbers as printed by `joint_fit_accept.mjs` (GitHub runs 47901758698 and 47905287445 for the design family, 47914387491 for the fresh one; 4000 photons, three frames per view, 20 held-out recipes x wall, roof, top).

**Design family** (`FAMILY_DESIGN`, seeds 101 to 108; the joint fit's constants were fixed in advance and tuned on nothing, but one scene, 101, was looked at once to find the first run's errors, see below).

|                                                                  | joint                                            | sequential             |
| ---------------------------------------------------------------- | ------------------------------------------------ | ---------------------- |
| held-out dE00 vs truth, median of scene medians                  | 2.56                                             | 2.61                   |
| held-out dE00, mean of scene medians                             | 2.63                                             | 3.63                   |
| mut (ln): bias, sd, median abs error                             | -0.020, 0.079, 0.041                             | 0.022, 0.142, 0.079    |
| alb: bias, sd, median abs error                                  | -0.016, 0.055, 0.004                             | 0.033, 0.061, 0.011    |
| ri: bias, sd                                                     | -0.004, 0.031                                    | 0.009, 0.046           |
| Laplace: within 1 sd, within 1.96 sd, q68, q95 of abs error / sd | 0.75, 0.85, 0.71, 3.67                           | 0.61, 0.88, 1.19, 2.58 |
| paired by seed, joint minus sequential held-out median           | median -0.40, mean -1.00, joint better in 5 of 8 |                        |

The joint fit is not worse than the sequential one on the design family (the stop rule did not fire), so the fresh family was run.

**Fresh family** (`FAMILY_VALIDATION`, seeds 601 to 624, run once, nothing tuned on it).

|                                                        | joint                                              | sequential             |
| ------------------------------------------------------ | -------------------------------------------------- | ---------------------- |
| held-out dE00 vs truth, median of scene medians        | 3.17                                               | 3.48                   |
| held-out dE00, mean of scene medians                   | 4.16                                               | 4.07                   |
| mut (ln): bias, sd, median abs error                   | -0.032, 0.100, 0.059                               | 0.017, 0.113, 0.069    |
| alb: bias, sd, median abs error                        | -0.015, 0.051, 0.008                               | 0.030, 0.061, 0.007    |
| ri: bias, sd                                           | -0.023, 0.033                                      | -0.008, 0.041          |
| Laplace: within 1 sd, within 1.96 sd, q68, q95         | 0.41, 0.60, 2.42, 6.43                             | 0.72, 0.91, 0.91, 2.61 |
| paired by seed, joint minus sequential held-out median | median -1.05, mean +0.09, joint better in 14 of 24 |                        |

Recovery is a little better for the joint fit (mut and ri sd, mut error), the predictive dE00 is equal within the scene-to-scene spread. The Laplace intervals of the joint fit are NOT calibrated on this family: they are about 2.4 times too narrow (q68 of abs error / sd is 2.1 for mut, 2.8 for alb, 2.8 for ri; the sequential intervals are close to nominal). On the design family the same intervals were near nominal (q68 0.71), so the shortfall comes with the fresh family's stronger bleed (0.05 to 0.2), heavier veil and glare mix, which the joint model takes as noise (tau stays near its floor) and does not carry into the posterior. Do not quote the joint intervals as 68 % intervals until that is fixed.

## Open items

- Laplace calibration of the joint fit (above): candidates are the diagonal sandwich (shared predictions are common random numbers, so their errors are correlated across windows), tau at its floor of 0.003 for most classes, and the bleed term (a single coefficient; the 3D bleed kernel will replace it). Fix on the design family, then score a new fresh family.
- The first scored version of the harness had two defects found on seed 101 (an sRGB-encoded frame read as linear RAW; sheen added to R after the light field instead of inside it, i.e. not multiplied by the field). Both are in the model or scene, not tuned constants, but seed 101 is no longer untouched.
- Second LM round (after the tau update) usually accepts no step: one round is enough when tau is at its floor.
- Not done: the click UI wiring, removal of the sequential constants (kept for the sequential path), the real-photo run, multi-view (RAW) sheen separation.

## State at park (Dec 8)

Parked: the remaining blockers (LM stalling on the noisy 4000-photon objective, flat REML, fits stopping short of their own optimum) are what the deterministic solvers and the WASM kernel remove, and the kernel's roof cavity-gap physics is wrong (`kernel-roof-gap-defect.md`), which affects both the generator and the fit. All code is opt-in on branch `joint-diag` (tip 98b9ac3, based on 23ac976; kernel files untouched; `lightmodel/v2/kernel.ts` last changed in d4df4c1 for these runs). Nothing from it is on main. The 601-624 family is diagnosis-only (used); 701-724 is still unused.

### Tail diagnosis (truth vs fit cost per window class, evaluated at 20000 photons, rho; seeds 623 / 609 / 619 of 601-624, diagnosis only)

| variant         | 623                               | 609                                | 619                               |
| --------------- | --------------------------------- | ---------------------------------- | --------------------------------- |
| baseline        | pinW 571 vs 485, wedge 625 vs 435 | pinW 769 vs 570, wedge 983 vs 805  | pinW 506 vs 482, wedge 577 vs 449 |
| no PSF, no veil | pinW 610 vs 501, wedge 634 vs 424 | pinW 839 vs 555, wedge 997 vs 833  | pinW 540 vs 484, wedge 662 vs 542 |
| no bleed        | pinW 372 vs 441, wedge 613 vs 384 | pinW 443 vs 446, wedge 988 vs 806  | pinW 448 vs 509, wedge 603 vs 486 |
| no hot spot     | pinW 535 vs 366, wedge 307 vs 297 | pinW 762 vs 525, wedge 739 vs 610  | pinW 535 vs 421, wedge 669 vs 510 |
| all four off    | total 687 vs 698                  | total 961 vs 994, wedge 759 vs 618 | total 979 vs 1082                 |

(truth vs fit; a larger first number means the fit prefers wrong optics.) The classes pinW and wedge pull the optics; wall, roof and top prefer the truth. Bleed (single beta), the generator's Gaussian hot spot (5 to 60 mm; a quadratic field cannot follow it) and the lens each contribute; none is sufficient alone, so a lens model alone would not fix the tail. Monte Carlo noise at 4000 photons is a second source (the cost at the truth is 300 to 700 higher than at 20000 photons).

### Effects tested

Bleed, PSF, veil, hot spot, click jitter, stripe glare, baseline sheen, each switched off in the generator (`joint_diag.sim.ts`: NOPSF, NOVEIL, NOBLEED, NOHOT, NOJIT, NOGLARE, NOBASE). Jitter, glare and sheen, alone or together on top of the all-off scene, do not remove the wedge residual (609: wedge 762 vs 590 without jitter, 758 vs 612 without glare; 619: 694 vs 575 without sheen). Seed 623 with all three off stopped far from its optimum (total 749 vs truth 503), so it says nothing.

### Unresolved wedge residual

The wedge still prefers the fit with every effect above off (609: 759 vs 618). Open candidates: tile geometry and the wedge field basis (constant and linear only).

### Sandwich and discrepancy on design (8 scenes) and validation

q68 of |err|/sd, mut/alb/ri: diagonal MC 0.66/0.82/0.39 (design), 3.41/4.41/6.18 (6 validation scenes); full MC covariance 0.40/0.44/0.26 and 2.41/3.19/4.46; cluster-robust sandwiches 0.13 to 0.16 on design (double counts the MC displacement); per-class discrepancy 0.03 + cluster by view + MC: 0.71/0.89/1.30 design, 1.01/1.12/1.01 validation, held-out 2.56 to 2.71 (design), 8.06 to 5.48 (validation).

### Spline field and EM (step 1, fails on design)

Penalised-spline field per photo with EM variance components (`pspline.ts`, `joint.fieldSpline`, `joint.discrepancy`): held-out dE00 on design 3.13 against 2.56 baseline, q68 0.21/0.31/0.20 (converged EM) and 0.26/0.42/0.15 (not converged). The converged sds are about the same in every scene (spline 0.003 to 0.02, disc 0.002 to 0.01): REML does not see hot spots. With the unconverged start (0.1, 0.03) pinW and wedge prefer the truth on 619/623/609, but with the converged sds the gain is gone. Fits stop short of their own optimum after the variance update (design 107 at 20000 photons: truth 618 vs fit 963).

### Candidate next steps

1. Re-run LM to convergence after each EM update with a stop rule independent of the 4000-photon noise (deterministic solvers).
2. Choose the spline variance by marginal likelihood over a grid, profiled on the design family.
   Then neighbour-dependent bleed (physical lateral kernel) and only then a lens model (the p30 window statistic blocks a linear spill model; a robust M-estimate of the window mean would be needed).

### Runs

Diagnosis and variants: 47934170218 (failed, logging bug), 47936181603, 47942936388, 47947871219, 47953097618, 47958242112, 47958245457, 47964946506, 47969199861, 47973724217, 47973727154, 47978684134, 47978687547 (47953251222 cancelled). Branch `joint-diag`, tip 98b9ac3.
