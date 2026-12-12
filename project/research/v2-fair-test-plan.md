# v2 fitting setups: fair leave-one-out test, identifiability check, two-stage photometric calibration (plan, 2026-12-11)

Plan only. No fit has been run for it and no locked set was read. Maia agreed to all three parts. This file is the pre-registration: the folds, the scorer, the variants and the decision rule below are fixed before any result exists. A change after results must be dated, give its reason and leave the original text in place.

## 0. Summary

- The existing data support a leave-one-out test. There are 6 folds from 3 physical prints and 161 scored windows. The folds are good enough to SELECT between fitting setups. They are not a test score: every fold has already been seen in-sample in the diagnostics that motivated the variants (`v2-like-for-like`, `v2-bridge`, `v2-interior`, `v2-nuisance-fix`). The winner is confirmed only on the next print, with predictions pre-registered before its photos.
- "Print-1 walls" is the model test print: `project/prototypes/samples.json` holds the IMG_2751 medians (`data/measurements/README.md:12-17`, `app/sims/globalRefitLib.ts:733`). It is in the locked list (`docs/standing-rules.md:59`) but it is already fitting data for v1 and v2, as disclosed in `project/research/v2-takeover-results.md:34`. The plan uses it as fitting and fold data and asks Maia to retire it from the locked list (section 9).
- Common scorer: dE00 between reference-relative readings and predictions. A held-out photo is calibrated only through its own reference windows (W and K pins, bare halves), never through its sample windows, and the same rule applies to every variant. The absolute white level is not scored there. It is a separate test (question C, section 5).
- Variants: R0 (v1 style), J (current joint fit), and three two-stage variants. T-c has no flare, W reference only. T-a is a two-point K and W calibration with K optics free. T-b treats the black body as a perfect absorber and takes the K reference target from the kernel's surface term at n, so flare follows from the black reference. All variants use the mirror interior, free albedo, deposit >= 0, and ri derived from the PLA refractive index.
- Question C: the 0.85 is an assumption written into the data (`WHITE_LEVEL`, `app/src/lib/filaments.ts:83`; every row is scaled by 0.85 / its white wall). The fitted ri of 0.66 to 0.76 implies n of 1.63 to 1.86, which is not physical for PLA (n about 1.46 gives ri 0.571). This and rback 0.96 are what a too-high white anchor would produce. The two-stage ratio form needs no white anchor, so section 5 tests C three ways: the anchor as a factor, a profile of the white level, and a paper ratio on DNG frames.
- Compute: about 60 GitHub Actions jobs (one per variant and fold, 4 starts in parallel, about 1 h each, 2 to 4 h for profiles), run in 5 stages with stop rules.

## 1. Data inventory and folds (question A)

Unit of a fold: one physical piece, or one row of a piece when each row carries its own reference. All photos of a held-out unit are held out together. "Reference windows" are W and K pins, bare W and K halves, and the W nubs. They are never scored and are always available to the photometric step of the photo they are in. This is how the app uses a calibration photo.

| fold | unit                                 | photos (format)                              | references                                                    | scored windows                                                   | paper in frame                               |
| ---- | ------------------------------------ | -------------------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------- | -------------------------------------------- |
| P1r1 | model test print, row 1              | IMG_2751 (phone JPEG, stored medians only)   | W nub r1_5; K wall r1_4 (photo-wide K reference for T-a, T-b) | 11 (pure C, M, Y walls; 8 over-core walls)                       | not recorded (photo not in the repo)         |
| P1r2 | row 2                                | same photo                                   | W nub r2_13                                                   | 12 (Y+K 2 to 50 %, K+W 5 to 50 %, C+M+Y)                         | same                                         |
| P1r3 | row 3                                | same photo                                   | W nub r3_13                                                   | 12 (9 colour pairs, 3 colour+W)                                  | same                                         |
| WDG  | Dec 3 top-down wedge (C, M, Y, W, K) | p1, p2, p3 (phone JPEG; stored p30 readings) | bare K and W half per row (10 per photo)                      | 60 tiles x 3 photos, scored per tile as the mean over the photos | p1 only (5 cells stored in `wedge_lin.json`) |
| V1   | print V piece V1                     | primary frames F APC_0046, T APC_0043 (DNG)  | 10 pins (F), 8 bare halves (T)                                | 48 (24 skins, 24 tiles)                                          | in frame, no cells read                      |
| V2   | print V piece V2                     | T APC_0039 (DNG, not in git)                 | 6 bare halves                                                 | 18 tiles                                                         | in frame, not read                           |

Total: 161 scored windows. Window counts come from `project/test-prints/black-V/post-V1/measured-V1.json`, `measured-V2.json`, `app/sims/globalRefitLib.ts:634-712` and `app/sims/bridgeLib.ts:97-226`.

The P1 rows are folds of their own, although they share one photo: each row has its own W nub and its own recipes, and the joint fit already treats them as separate photo groups (`photoKey F2.0, F3.0, F4.0`, `globalRefitLib.ts:765`). Without row folds, a P1-out fold would leave rback undetermined: the cavity walls of P1 are the only data the mirror interior enters. Leave-one-print-out is therefore not possible for rback, which is itself a finding: no other print can tell us whether a fitted rback transfers.

Excluded from every fit and score:

- The locked sets: the Prusa holdout, the calibration check print (IMG_2774, IMG_2775), and the translucent black prints (ledger sections 8 and 11, including the TK wedge IMG_2796 to 2798).
- IMG_2768: 4 windows, Lab only, no reference in the photo; its white wall is nominal (`globalRefitLib.ts:805`).
- Plate A' set D, which was scored once and has failed controls. It is optional fold 7 in stage 5, with disclosure.
- Plate A' set N (APC_0018 to 0034), which has never been read. It is kept unread as a possible confirmation set (section 9).

Data fix shared by all variants, made before any fit: decode the phone JPEG sets (P1 and the wedge) as Display P3, not sRGB. The stored ledger values were decoded as sRGB, which moves the fit observations by a median of 1.9 dE00 and p90 4.0 (`project/handoff-2026-12-04.md:90-96`). Only stored medians exist (IMG_2751 is not in the repo), so the correction is applied as the P3-to-sRGB primaries matrix on the linearised medians. `app/sims/p3_effect.sim.ts` has the conversion. This is a data correction, not a selection.

## 2. Common scorer

For held-out window i in photo p, with the optics fitted on the training folds only:

- Measured, reference-relative, per channel. Two-point where the unit has its own K and W references (WDG: the bare halves of the same row; V1 and V2: each window's own reference windows by the frozen rule of `scripts/black_v/combine.py`): q = (y - y_K) / (y_W - y_K). One-point for the P1 rows: q = y / y_W, using the W nub of the same row.
- Predicted, the same quantity from the model's own predictions of the sample and of the very same references: q_hat = (R - R_K) / (R_W - R_K), or R / R_W.
- Both mapped to one fixed footing, v = K0 + q (W0 - K0), with W0 = 0.85 and K0 = 0.0255 (0.03 W0, the registered K/W expectation of control 1). One-point uses v = W0 q. Both go to Lab with `linToLab` from `app/src/lib/color.ts`, and the error is dE00.
- Per fold: the median and p90 over its scored windows. WDG takes the mean dE00 of each tile over its photos first.
- Headline numbers: M = mean over the 6 folds of the fold medians, P = mean of the fold p90s. Every fold has equal weight, so the 60 wedge tiles do not drown the 12 P1 rows.
- Why no leak: the held-out sample windows enter no fit, nuisance or normalisation. The references only define the measurement, identically for every variant. A variant's own nuisance terms (J's fields, gains and flares; the stage-1 terms of the T variants) are never used to score held-out windows.
- What this scorer cannot see: the absolute white level, and flare in the P1 one-point rows. Both affect every variant equally. The absolute level is tested in section 5.

Sensitivity rows, reported but outside the decision: K0 of 0.01 and 0.05; the registered pair normalisation, v = R_K + q (R_W - R_K) with each model's own references.

## 3. Variants (question B)

Common to all, so that only the fitting setup differs:

- Mirror interior with rback free (Maia's default).
- Optics mut (5 x 3) and albedo (5 x 3) free. No albedo inversion: in fold P1r1 the inversion targets would be held out.
- Deposit d >= 0 shared, ri fixed from n.
- Deterministic route only: adding-doubling and the cell solver, with mirror walls through adding-doubling (`FORCE_AD`; M0ad matches A0 within 0.15 on the mixes, `v2-interior/README.md:30`).
- The same training windows in each fold (section 1), 4 starts (cold mut 10, v1 parameters, two seeded perturbations), and the start chosen by the lowest TRAINING objective.

ri from n: ri is Saunderson's diffuse internal reflectance (`ad.ts:852`; methods audit P2), r_i = 1 - (1 - r_e) / n^2 with r_e the hemispherical Fresnel average. Computed: n 1.46 gives ri 0.571, n 1.50 gives 0.596, n 1.60 gives 0.651, n 1.80 gives 0.733. PLA n = 1.46 (literature range 1.46 to 1.50) is the primary value; n = 1.50 is a sensitivity row.

| id  | photometric step                                                                                                                                                   | stage-2 objective                                                                           | K reference target                                                        | flare                                                                                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| R0  | v1: one-point W ratio x 0.85 (P1 rows), two-point with the model's own bare K and W (wedge, V); no field                                                           | mean dE00 per dataset, averaged over datasets (v1 B objective, `likeForLikeLib.ts` `score`) | K optics                                                                  | none                                                                                          |
| J   | joint: one grey field, gain and flare >= 0 per photo, fitted with the optics on all windows (`photometric.ts`, `joint.ts`, as now)                                 | joint Student-t likelihood, tau by EM                                                       | K optics                                                                  | fitted per photo                                                                              |
| T-c | stage 1 from references only: grey field shape from the W references (terms at most distinct W positions - 1; P1: one constant per row), gains cancel in the ratio | same as R0, on ratio data: prediction R / R_W(optics); no 0.85                              | K pins and bare K are ordinary data (K optics free)                       | 0                                                                                             |
| T-a | as T-c, plus the two-point affine map with the K reference                                                                                                         | same, prediction R_K + q (R_W - R_K) from the optics                                        | kernel prediction from K optics (K albedo free)                           | absorbed by the affine map, not separable from the K surface term                             |
| T-b | as T-a                                                                                                                                                             | same                                                                                        | kernel prediction with K albedo = 0 (perfect absorber), surface term at n | implied per photo: e_p = y_K / G - R_K; reported, must be >= 0 and within 0.2 to 3 % of white |

What stage 1 does:

- Field shape: from the W references only, grey, as in `photometric.ts`, with the constant pinned. V1 F: 3 W pins give 1, u, u^2. V1 T: 4 bare W halves give 1, u, u^2. V2 T: 3 bare W halves give 1, u, u^2. Wedge: 5 bare W halves per photo give 1, u, u^2. P1: one constant per row (3 W nubs).
- Scale and white balance: they cancel in the ratio to the W reference, so stage 1 estimates no gain. The absolute level of the W reference is the optics' own prediction R_W (T variants) or 0.85 (R0).
- Flare: T-b gets it from the K reference given the predicted K surface term. T-a absorbs it in the affine map. T-c sets it to 0. P1 has one K reference for the whole photo (r1_4, row 1). Flare is additive and grey, so it applies to all three rows.
- Photos without paper: all the stage-2 data. The paper is used only in the section-5 tests (anchor factor and ratio check), because only 1 of 8 photos has paper readings. Using it in the main variants would make the folds unequal.
- Without a K reference: none in the main set. P1 rows 2 and 3 use the photo-wide r1_4. A future photo without K references runs T-b as T-c and is reported as such.

T-b assumes something about the environment: the kernel's surface term is the reflection of a uniform environment (radiance in the mirror direction equal to the illumination). Under a lamp with a dark mirror direction the true surface term is smaller, and the difference shows up as negative implied flare. Stage 0 checks this before any fit. Implementation check: confirm that the kernel's prediction for a K reference with albedo 0 contains an external surface term at all. If it does not, T-b has R_K = 0 and implied flare equals the K reading. Report which case holds.

Loss factor (stage 4, winner only): the stage-2 objective as a Student-t likelihood with a FIXED scale (the frame-to-frame repeatability of V1, 1.3 dE00 median in the pair footing, ledger "Print V piece V1"), against the mean-dE00 loss. This tests whether the tau collapse of J (0.11 to 0.12, `v2-bridge/table.md`) is the loss.

## 4. Identifiability (question D)

Method: the deterministic route (no Monte Carlo noise in the Jacobians) at the full-data optimum of each variant (stage 1), plus the fold refits (stage 2 and 3).

1. Gauss-Newton Hessian H = J'WJ at the optimum, with W the IRLS weights of the loss (for the dE00-mean loss, the GN of its smooth Huber surrogate at the same scale), in log mut, logit albedo, logit rback, log(d + 1e-4).
2. Cluster-robust sandwich covariance H^-1 (sum over photos of g_p g_p') H^-1 (White 1982). The windows of one photo share errors, and the loss is not a calibrated likelihood (J's tau collapses), so the plain Laplace sd is over-confident (`v2-nuisance-fix/README.md:16`: rms z 1.8).
3. From these, report: the correlation matrix, the eigenvalues and eigenvectors of the scaled H (the sloppy directions), and the condition number.
4. Fold jackknife: the spread of every parameter across the 6 fold refits, SE_jk = sqrt((F - 1) / F x sum of (theta_f - mean)^2). This is free, and robust to misspecification.
5. Profile likelihood (Raue et al. 2009) for the worst-determined values: a common log-scale of K mut, d, ri (free for this purpose only), rback, the K albedo scale, and the global white level s (a multiplier on all readings, i.e. the data assumption of question C). Use 9 grid points over the physical range, re-optimise all other values (2 starts per point), and apply the cluster-adjusted chi-square threshold (Chandler and Bate 2007 adjustment by the sandwich and Hessian ratio).
6. Prediction profile (Kreutz et al. 2012): the change in the held-out fold medians along each profile. A parameter whose profile is flat but whose predictions also do not move is harmless; one that moves the predictions needs data.

Expected outcome, recorded now (to be checked, not assumed):

| value                     | current evidence                                                                | expected verdict                                                     | action                                                                                                                                     |
| ------------------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| ri                        | 0.6 to 0.76 by start; implies n 1.5 to 1.86                                     | confounded with rback and s                                          | derive from n (all variants); "free ri" only as a nested test that must win by the rule                                                    |
| rback                     | 0.92 to 0.98 (mirror), only P1 walls see it                                     | correlated with s and W albedo                                       | keep free; new print: hollow W nub vs solid W core vs solid K core in one frame (section 8)                                                |
| s (white level)           | fixed at 0.85 by construction                                                   | confounded with rback in ratio form                                  | section 5; a known-reflectance card or vertical paper in the wall plane                                                                    |
| K mut                     | 14 to 32 at equal cost; 0.2 mm K already opaque in the wedge (dE halves 1 to 4) | practically non-identifiable above about 15 /mm (only a lower bound) | fix by the profile's lower bound region or keep a bounded prior; needs thin K films: a top-down K+W one-layer dose ladder                  |
| d (deposit)               | 0 (bound) in 3 fits, 0.0084 +- 0.0024 in the frozen fit                         | depends on the prior and the data; confounded with K mut at low dose | one-sided profile interval; separable only by dose x layer height: r' = (rP + d)/(P + n d), so 2 layer heights at fixed r split d from mut |
| K albedo                  | 0.28 to 0.45 per channel, moves with the nuisance model                         | confounded with flare and the K surface term                         | T-b tests albedo 0; light traps separate flare from surface reflection                                                                     |
| C, M, Y, W mut and albedo | the wedge broke the degeneracy (`joint-fit/README.md`, CV sd(log mut) 0.14)     | identifiable                                                         | keep free                                                                                                                                  |

## 5. Question C: is the mirror's 0.96 compensating for a wrong absolute level?

Why it is suspected:

- Every reading is scaled so that the white wall is exactly 0.85.
- The pure W 1.2 mm wall then has to reach 0.85. The cavity (0.809) and the enclosure (0.767) cannot reach it, and the inversion pins albedos at 0.999999 (`v2-interior/README.md:36`).
- The only remaining sources of light are the interior (rback 0.96) and the boundary (ri toward 0.75, n about 1.85, nonphysical).
- A white level that is too high (including JPEG tone mapping, the sRGB/P3 decode and flare in the W reading) would produce exactly this.

Tests, all with no locked set:

1. Anchor factor (stage 1, full data, T-c and T-b): (a) ratio form with no anchor (the level comes out of the physics); (b) 0.85 fixed (current); (c) paper-anchored for wedge p1 only, with R_paper 0.9 (sensitivity 0.85 and 0.92). Report the predicted pure-W-wall reflectance, rback and the W albedo under each, plus the profile of s (section 4, item 5). If (a) puts the white wall well below 0.85 and rback drops toward a non-mirror value, C is confirmed. If the s profile is flat and s correlates with rback by more than 0.9, the current data cannot settle C, and the card in point 3 is needed.
2. Paper ratio, no fit, stage 0. The W top over paper on DNG frames: plate A' D10 to D12 (camera check: W pin top L* 93 to 94 at S 0.9, i.e. about 0.95 x R_paper) and the lateral-bleed coupon A frames (W block and paper, DNG). Wedge p1 is a JPEG and is only a secondary check. Compare with each optics set's prediction of the same W top. Report the R_paper each model implies; office paper is plausible at about 0.85 to 0.92 (luminous).
3. Only a known reference settles the absolute level, because paper reflectance is unknown: a grey card or a colour chart with known reflectances (white and 18 % grey), stood in the wall plane and in the top plane of the next print's photos. The same card gives the JPEG tone curve (several known greys) and the flare (its black patch against a light trap).

Photos with paper in frame:

- Readings stored: wedge p1 (5 cells), plate A' D (paper strips on pieces A and B), coupon A (APC_0001 to 0006).
- In frame, not read: V1 and V2 (V2's DNG is not in git), IMG_2784 (sub-layer).
- Locked, do not use: IMG_2774, the TK photos.
- IMG_2751: unknown (photo not in the repo).

## 6. Compute (question E)

Basis: like-for-like fits took 2 min (adding-doubling only, E0) to 26 min (cell route, C0r) per start at about 500 evaluations, and the bridge's full data with nuisance took 20 to 49 min (`v2-interior/README.md:50`, `v2-bridge/README.md:7`). Each job is one variant on one fold, with 4 starts in parallel on the 4 cores. The estimate is about 1 h per job (J up to 2 h), and up to 4 h for the profile jobs, all under the 6 h limit. The repo is public, so minutes are free, and 20 jobs run at a time.

| stage | content                                                                                                                                                                               | jobs           | stop rule                                                                                                                   |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------- |
| 0     | data prep (P3 decode, fold manifests with sha256), section-5 point 2, T-b implied flare from the reference windows of every photo (no fit, no sample window read)                     | 0 to 1 (local) | if implied flare is negative beyond noise in more than 1 photo, T-b is run but marked "assumption falsified" and cannot win |
| 1     | full-data fits of R0, J, T-a, T-b, T-c with identifiability (H, sandwich); anchor factor (a, b, c) for T-c and T-b                                                                    | 5 + 4          | none (diagnostic, in-sample)                                                                                                |
| 2     | LOO wave 1: folds P1r2, WDG, V1 x 5 variants                                                                                                                                          | 15             | a variant whose fold median is worse than the best variant by more than 1.0 dE00 on all 3 folds is dropped                  |
| 3     | LOO wave 2: P1r1, P1r3, V2 x surviving variants                                                                                                                                       | at most 15     | none                                                                                                                        |
| 4     | winner only: nested tests over 6 folds (d fixed 0 vs free; ri from n vs free; K mut fixed at the profile bound vs free; Student-t fixed-scale loss vs mean dE00); profiles (6 values) | 4 x 6 + 6 = 30 | a nested test is stopped after 3 folds if the more complex form is worse on all 3                                           |
| 5     | optional: plate A' set D as fold 7; cavity vs mirror for the winner over 6 folds                                                                                                      | 6 to 13        | only if stages 2 to 4 leave the winner within the margin of the runner-up                                                   |

Total: about 60 jobs, 60 to 100 runner-hours, 2 to 4 h wall clock per stage. Scripts go in `app/sims/fair_*.sim.ts` on a sim branch, with one variant and fold per job via env `VARIANT`, `FOLD` (`app/sims/README.md`). A Haiku runner dispatches and collects.

## 7. Pre-registered decision rule (question F)

Scores are M and P from section 2, from the start chosen by the training objective. Every per-start held-out score is also recorded, so the start noise is visible. The margin of 0.3 dE00 on M rests on the observed start spread: 0.2 to 0.3 on a single median (`v2-like-for-like/README.md:28`, `v2-bridge/README.md:24`). M averages 6 independently fitted folds, so its start noise is about 0.1, and 0.3 is about 3 sd.

Variant B beats variant A only if all of these hold:

1. M_B <= M_A - 0.3.
2. The 90 % interval of M_A - M_B excludes 0, from a two-level paired bootstrap (resample folds, then windows within a fold; 10 000 draws).
3. P_B <= P_A + 0.5.
4. On no single fold is B's median worse than A's by more than 1.0.

Otherwise A stands.

Order of comparisons, fixed now:

1. The two-stage base is T-c (Maia's decision: photo terms from the references first).
2. T-b replaces T-c if it is not worse by more than 0.3 on M, its p90 is within 0.5, and stage 0 did not falsify its assumption. T-b has fewer optics values (K albedo removed), makes the K reference physical and enables flare.
3. T-a replaces the result of step 2 only if it beats it by the rule. It frees K albedo, so it must prove the extra parameters.
4. R0 or J replaces the two-stage winner only if it beats it by the rule. Maia's default stands unless disproved.
5. Nested parameter tests (stage 4): the form with more free values must beat the fixed form by the rule ("no added parameters without proof on held-out data").

The result is reported as it comes out, with the per-fold table and every variant, also when the rule says "no difference". It is then frozen and confirmed once on the next print, with predictions committed before its photos.

## 8. Input to the next print (light traps, plate v3)

Each piece is at most 130 mm, with its own W and K references (`docs/bambu-studio-notes.md` checklist).

- Light traps: blind holes in opaque K, diameter at least 3 mm (at least 30 px in the readability gate), depth at least 4 x diameter, with a conical floor. Estimated effective reflectance: about 0.05 x aperture fraction 0.06 / (1 - 0.047), about 0.3 % of white, well below flare (0.2 to 3 %). Put one next to every K reference pin, at 3 positions along each piece, in faces of both views. "K pin minus trap" is then the K surface term, which tests the Fresnel assumption of T-b directly. Shoot front and 45 degree views. At n 1.46, the uniform-environment Fresnel term is 0.035 at normal view, 0.045 at 45 degrees and 0.083 at 60 degrees, which is 0.041, 0.053 and 0.098 of a 0.85 white. The A' diffuse-light K/W pin ratio (exploratory, seen data) is 0.085 on the front faces, which is in the oblique range, and 0.094 on the tops seen from above, which leaves about 0.05 unexplained (flare or roughness). That gap is exactly what the traps separate.
- Interior test without an absolute level: the 1.2 mm W wall as a hollow nub (default 5 % infill), the same wall over a solid W core, and the same over a solid K core, side by side; the same three for C. The hollow-to-solid-W ratio says directly whether the interior acts like a mirror (rback about 0.96) or is dark, independent of 0.85.
- K mut against d: a top-down K+W dose ladder (2, 5, 10, 20 % K, top skins over W) at two layer heights (0.12 and 0.20 mm, one multi-part object with `layer_config_ranges.xml`). The dose floor d is the intercept in r P + d and K mut is the slope.
- Photo protocol: DNG, at least 3 frames per view, paper in frame, and the known-reflectance card upright in the wall plane and flat in the top plane.
- Fold structure: 3 or more pieces, each with its own references, so the confirmation print is itself a 3-fold set.

## 9. Open questions for Maia

1. ANSWERED (Maia, Dec 11 2026): retired from the locked list; it is fitting data for the fair test. (Original question: the model test print (IMG_2751) is the main fit data for v1 and v2. Retire it from the locked list (it cannot be held out for any current model), or keep it locked and fit without it? Without it, the mirror's rback is undetermined and only 3 folds remain.)
2. A known-reflectance card (a grey card with white and 18 % grey, or a colour chart) for the next photos? It is the only way to settle the absolute white level and the JPEG tone curve.
3. Plate A' set N (never read): keep it unread as an extra confirmation set for the frozen winner (same print, other light), or include it as an optional fold?
4. The standing rule "fit black's optics excluding nubs at <= 10 % black". The variants keep them, with d modelling the floor. Should stage 4 add an exclusion arm?
5. n for PLA: 1.46 (literature) as the primary value, 1.50 as a sensitivity row. Is there a known index for the Snapmaker and Overture PLA?

## 10. Not checked

- Whether the kernel's K prediction at albedo 0 contains an external surface term (section 3).
- The exact runtimes of J with LM on fold data.
- Whether IMG_2751 shows paper.
- Whether the P3 correction of stored medians matches a pixel-level re-decode (the photos are not in the repo).
- The V2 paper (DNG not in git).
- The literature PLA index was not re-verified here. The methods audit gives 1.46 to 1.5.

## 11. Stage 0 result note (2026-12-11, added after the plan was frozen; the text above is unchanged)

Stage 0 was run: `project/research/v2-fair-test/stage0/README.md`. Findings that bear on the plan: the kernel has no external surface term (section 10, first item answered: R_K = 0 at albedo 0, so T-b needs an explicit additive Fresnel term on every window); the T-b survival test, by the rule as coded, is falsified in 2 of 7 photos (both phone JPEG sets; the RAW photos pass at normal view); the P3 correction of the stored medians moves P1r3 by 3.41 dE00 median in the scored footing (the others by at most 2.82); paper cells were read for V1 F, V1 T and V2 T (the V2 DNG exists only as a scratch copy); the fold list has 7 photos, not 8. Question 1 of section 9 is answered by Maia (Dec 11 2026): retired from the locked list.

## 12. Amendment of 2026-12-11 (lead decisions after Stage 0, made before any fit result; sections 0 to 11 are unchanged)

1. T-b is out of the winner race and is not fitted in Stage 1. Stage 0 falsified its assumption under the rule as pre-registered (section 6, stage 0: pair-spread noise; 2 phone JPEG photos negative beyond the noise). Redefining the noise after seeing the result would be post-hoc, so the rule is not changed. The question of the K surface term and flare is settled by the light traps of the next print (section 8). The comparison order of section 7 loses its step 2: the order is T-c (base), then T-a, then R0 and J.
2. New nested arm T-c+S: T-c plus the external surface reflection of the Saunderson correction, the Fresnel reflectance of a smooth dielectric at n = 1.46 with the angle dependence of the view angle (unpolarised Fresnel; 0.0350 at 0 and 20 degrees, 0.0447 at 45, 0.0825 at 60, Stage 0). It has no free parameter. Stage 0 found that the kernel has no external surface term (R_K = 0 at albedo 0; the comment at `photometric.ts` line 25, which said otherwise, is corrected). The term is applied additively to every window, the K and W references included: R_ext = R_int + s(view angle) (a window's total reflectance is the kernel's internal-reflectance part plus the surface part), with the surface part not entering the ratio form of the reference windows as a free quantity. Like any added term, T-c+S must beat T-c by the rule of section 7 in stages 2 and 3; the base stays T-c.
3. The P3 conversion of the stored medians is accepted as in Stage 0. P1r3's 3.41 dE00 (scored footing) is the known chroma effect, not an anomaly.
4. The V2 DNG (APC_0039) is preserved in the repository as `data/photos/APC_0039.dng` (Git LFS), with GPS, XMP and Apple maker note stripped. Maia agreed that these photos are public.
5. Stage 1 therefore fits R0, J, T-a, T-c and T-c+S (about 9 fits with the anchor-factor variants), in-sample on all 161 windows, as a diagnostic: nothing in Stage 1 is a selection result.

## 13. Stage 1 result note (2026-12-11, added after the plan was frozen; the text above is unchanged)

Stage 1 was run, in-sample only and not a selection result: `project/research/v2-fair-test/stage1/README.md`. Findings that bear on the plan: T-a read literally (two-point only) is degenerate (K = W optics give zero residual), so the T-a fit keeps the K windows as ordinary ratio data (section 3 table: "as T-c, plus the two-point map"); rback is not determined in the ratio forms (0.74 to 0.94 over the four starts of T-c at equal training objective); T-c without an anchor puts the pure W wall at luminance 0.843 and the paper anchor gives 0.846, so the 0.85 level is not contradicted in-sample, while the 0.85 anchor (b) pushes rback to 0.985; T-c+S moves the K albedo to 0.06 and fits 0.3 worse in-sample on M than T-c; 7 of the 32 non-J starts ended on the iteration cap of 120, and the cold start failed for R0 and T-a. Compute of stage 1: 12.5 runner-hours (3.5 of them for the degenerate literal T-a).

## 14. Stage 2 settings, fixed before held-out results (2026-12-11, lead decisions on in-sample Stage 1 results only; sections 0 to 13 are unchanged)

These settings were decided by the lead after seeing Stage 1, which is in-sample on all 161 windows (so they are informed by in-sample data, and that is disclosed). No held-out number exists yet. They are fixed before the first Stage 2 dispatch.

1. T-a is defined as "T-c plus the two-point map, K windows kept as ordinary ratio data" (the form fitted in Stage 1 as `Ta`). The literal two-point-only form is degenerate (K = W optics give zero residual) and stays on record as `Ta_literal` in `stage1/ta_literal/`; it is not refitted in Stage 2.
2. The Levenberg-Marquardt iteration cap is 200 for every LM arm (R0, T-a, T-c, T-c+S), raised from 120 (7 of 32 Stage 1 starts ended on the cap). J does not use this LM: it keeps its own coarse 30 + fine 60 iterations (its Stage 1 fits ended on their convergence test), disclosed here.
3. Start selection stays the plan's rule (section 3): the start with the lowest TRAINING objective of the fold. rback is weakly identified in the ratio forms (Stage 1: 0.74 to 0.94 at equal training objective), so every fold report also lists, per start, the held-out fold median and p90 and the fitted rback (the per-start held-out M spread). These are reported and are not used to choose.
4. The cold start (mut 10, albedo 0.5) stays in the start set of every arm. A cold start that fails (R0, T-a in Stage 1) is dropped by the lowest-objective rule and does not count as a fit failure.
5. Stage 2 arms: R0, J, T-a, T-c, T-c+S. The anchor variants b and c are not Stage 2 arms (they were Stage 1 sensitivity rows for question C).
6. Fold refit mechanics (not stated in sections 1 to 3, fixed here): for the held-out fold f the training objective contains no term of any window of fold f (its sample windows and its K windows, which are ordinary data in the T arms and in R0 on P1), and the fold weights are 1/5 of the five remaining folds (1/6 in Stage 1). The photometric fields of the photos are fitted from their own W references as in Stage 1 and affect only the photos' own windows. J gets the joint windows of the five remaining folds only. The held-out fold is scored by `commonScore` of Stage 1 unchanged (the same code and K0 = 0.0255), with the optics of the fit; per-window values are additionally written out (no change to the scored numbers) for the bootstrap. Runs are one job per (arm, fold), 4 starts in parallel (cold, v1 parameters, two seeded perturbations as in Stage 1).
7. Comparisons made from the Stage 2 numbers: every arm against R0 and against T-c by the section 7 rule (M_B <= M_A - 0.3; the 90 % interval of M_A - M_B from the two-level paired bootstrap of 10 000 draws excludes 0; P_B <= P_A + 0.5; no fold worse by more than 1.0), plus the verdict in the fixed order of section 12 (T-c base; T-a and T-c+S must each beat T-c; R0 and J replace the winner only if they beat it). The Stage 2 stop rule of section 6 (a variant worse than the best on all three of folds P1r2, WDG, V1 by more than 1.0 is dropped) is applied to the table but all six folds are run for every arm regardless, so that the table is complete (the budget allows it); this is stated, not a change of the rule.
8. Budget: at most 30 runner-hours. T-c is dispatched first (6 jobs) and its measured job time is used to project the rest; if the projection is over 30 h the run stops and is reported.

## 15. Stage 2 result note (2026-12-11, added after the plan was frozen; the text above is unchanged)

Stage 2 was run with the settings of section 14: `project/research/v2-fair-test/stage2/README.md`. Held-out M (P): R0 4.87 (8.76), J 5.44 (9.19), T-a 6.04 (10.75), T-c 5.27 (10.17), T-c+S 4.71 (9.73). By the section 7 rule no arm beats R0 and none beats T-c: the T-c base stands, R0 and J do not replace it, and T-a and T-c+S do not replace it. The start noise of the held-out M (0.2 to 0.8) is larger than the 0.1 assumed in section 7 and than the margin 0.3, and the lowest-training-objective start is often not the best held-out start. Stages 3 to 5 are not run.
