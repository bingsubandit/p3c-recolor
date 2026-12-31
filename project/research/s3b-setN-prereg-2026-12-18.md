# Set N for the stage 3B flat-top preview question: usability and pre-registration (Amendment 7)

_Researcher note, 2026-12-18. Written before any set N photo was opened, clicked, registered or measured in this work,
and before any set N window statistic exists. The photos and their dev-page JPEGs were not opened; the DNGs were not
pulled. No sealed or locked set was read. Nothing was scored. Colour values are only in
`project/research/s3b-setN/predictions.json` (sha256 in `project/research/s3b-setN/SHA256SUMS`)._

_2026-12-31: code removed from main Dec 31; run it from commit 6855e68f._

## 1. Verdict

**Usable for the flat-top preview question (D3: does `top_lin` beat the shipped 10° entry on flat tops), with three
conditions. The predictions and the rule below are frozen now.** Set N can answer D3 without a print. It cannot answer
D1 (the dedicated top recipe S), because no set N cell carries a top recipe. For roofs it gives a secondary answer for
D2 (the 30° rule against the engine at 45°).

Conditions. Each one is a stop point; if it fails, D3 goes to the approved tops print unchanged.

1. **Clicks.** The 13 owner click files are not in the repository or on this machine. They are not on any remote branch
   and not under the home directory. The minimum is one file, `N_B_T_APC_0023`, for the tops. Three files are needed for
   roofs (Amendment 3). Re-clicking needs the `?dev` page, which now runs only under `npm run dev`
   (`data/dev-marking/README.md:3-6`).
2. **Edge registration.** Amendment 6(b) specifies it, but no code exists (`project/decisions.md:254`,
   `project/handoff.md:61`). There is no `edgeRegister.ts` and no `robustCheckTargets`. Hand clicks alone failed G1-G3 on
   all 13 files (`project/decisions.md:252`).
3. **Photo controls, as registered.** These are the pins-and-paper controls of
   `project/test-prints/plate-A-prime/setN-predictions/README.md:48-64`. The same print under the registered diffuse
   light (set D) failed control 1: K/W was 0.085 and 0.094 against a limit of 0.08, even after the decoder fix
   (`project/test-prints/plate-v3-A/RESULTS.md:125`). Set N may fail it as well. A failed control drops the photo and
   is reported as failed. This note does not weaken the control (see section 6).

## 2. Evidence

**What set N is.**

- Set N is plate A' (16 hollow towers, CMYKW, opaque Overture black in slot 4), photographed in natural light that was
  deliberately non-optimal (`project/test-prints/plate-v3-A/RESULTS.md:25-40`).
- It is the same physical print as set D.
- APC_0023 is the only top-down photo of piece B, labelled "even shade, strong falloff on the left" (`RESULTS.md:32`).
  So set N scores the 8 tops `T:top:8..15`, the 8 roofs `T:roofT:8..15` and the 16 front roofs `F:roofF:0..15`
  (Amendments 2 and 3, `setN-predictions/README.md:122-163`).
- The recipes of tops 8 to 15 are C40K10W50, M40Y10W50, C25Y25W50, Y30W70, M5W95, C25M25Y50, C20M60Y20 and C25M75
  (`project/test-prints/plate-v3-A/legend.md`). All 16 plate recipes are rows of the shipped `generic_table.json`
  (checked by key).

**Why it was parked.** Six hand clicks give about 5 px of uncertainty against 6-7 px windows, so all 13 files fail
G1-G3. Edge registration was specified (Amendment 6, 8dddce3) but never coded. Plan v2 then closed the line of work.
It reopens under stage 3B "if this evidence is the cheapest route to a top decision" (`project/decisions.md:248-255`).

**Unspent.**

- No window colour of set N has ever been read (`project/decisions.md:253`; `data/measurements/README.md:851`;
  Amendment 4 disclosure, `setN-predictions/README.md:209-213`).
- `project/research/v2-fair-test-plan.md:36` kept set N unread as a confirmation set.
- No lighting output for set N exists: `project/test-prints/lighting/` holds only T1.
- `clicks.setn.test.ts` holds six corner positions of APC_0021, which place geometry only.
- The registration check (`app/sims/registration_check.sim.ts:1-2`) reads no image.

**Seen, disclosed.**

- The photos were viewed by eye to label the light (Dec 6) and by the owner to click corners. Neither is a window
  statistic.
- Set D, the same cells under other light, was read and scored on Dec 6. That was under the old v1 table only (verdict
  PRINT UNUSABLE). This note did not open set D's values.

**Clean for this question.** Neither competing arm was fitted or selected on plate A' data:

- The generic optics are derived, not fitted to the owner's prints (`app/src/lib/genericOptics.ts:1-5`).
- The shipped table is the hex + TD generic estimate (`generic_table.json` `version`).
- `top_lin` is adding-doubling (AD) in the printed sub-layer order (`app/src/lib/topColumnBake.ts:1-4`,
  `bakeCoreV2.ts` `topLinV2`). Its planar interior was chosen on T1, not on plate A'
  (`project/research/s3b-tops-design-2026-12-17.md:100-101`).
- I found no record in which set D's top readings chose either arm. I did not audit every commit.

**Why new arms.** The Dec 13 registration (arms A, B, C', b, d) predicts with `model_cone.json` and `recipes.json`.
Those now live in `app/tests/fixtures/historical/` and are no longer production. Production shows a flat face as the
shipped generic table's 10° entry (`app/src/lib/optimizer.ts:346-352, 394-403`, `effectiveAngle` `:527-530`, roof
weight 0). `top_lin` exists only as the pre-baked column behind `?toprecipe` (`app/src/lib/topRecipe.ts:27-39`).
Amendment 7 therefore scores the production pair. **The Dec 13 arms decide nothing from now on.** They are reported
only, which avoids a second test of the same hypothesis on the same cells.

## 3. Frozen predictions

Code: `app/sims/setn_s3b_predict.sim.ts` at commit **9f6e215761104007d85cc23a2a7d2fcb457b0cf1** (pushed to main before
the run). Run from `app/`: `npx vitest run -c sims/vitest.sims.config.ts sims/setn_s3b_predict.sim.ts` (416 s,
200000 photons, seeds 7 and 13). The input hashes of both assets are in the file.

| Arm          | Cells | Value                                                                                                                                                                                                                              |
| ------------ | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T10          | tops  | shipped table, 10° entry (`basePredictedLin(R, 0)`); pins: the 10° entries of K and W                                                                                                                                              |
| TL           | tops  | shipped `generic_top_lin.json` of R; pins: `top_lin` of K and W                                                                                                                                                                    |
| TLg (descr.) | tops  | AD of the same model over the as-printed chain: 5 shell layers, 6 mm cavity, 1 mm far wall, then the mean of the 4 mm K-core and W-core chains, 1 mm K, paper (Amendment 1 geometry)                                               |
| R90          | roofs | shipped table, 90° entry (today's 30° rule)                                                                                                                                                                                        |
| E45          | roofs | engine Monte Carlo of the same model on the 45° roof geometry, geometric mirror, nominal camera; recomputed at the registered camera psi at scoring time (Amendment 1 method) with this sim at this commit, same photons and seeds |

Model: `modelFromSet(BUILTIN_SET, engine, mcTarget BAKE_TARGET_DE00, seed ESTIMATE_SEED)` → `v1ToV2`, physical black,
`NO_BLACK`, deposit 0 (the model of the shipped column).

**Predicted disagreement** (computed from the predictions only, ΔE00 between the arms' cells):

- Scorable tops (n 8), T10 vs TL: median 7.2, range 1.3-15.9. Five of the 8 exceed the tops MDE below.
- TLg vs TL: median 0.02, max 0.34. The as-printed geometry does not change `top_lin`, so the shipped column is the
  right arm and TLg is reported only.
- Roofs, R90 vs E45: roofT (n 8) median 6.6; roofF (n 16) median 3.5.

## 4. Statistic and decision rule (score once)

**Measurement.**

- The cell window, the window statistic and the per-cell value over passing photos are as registered
  (`setN-predictions/README.md:57-64`, Amendment 3 photo order, Amendment 5 frame fallbacks).
- **Per-region normalisation from that photo's own references only.**
  - For each cell, q_c = (raw_c − rawK_c) / (rawW_c − rawK_c) per channel, from the cell's assigned K and W pins
    (`ref.k`, `ref.w` of the observation builder) in the same photo.
  - The primary footing is the arm's own: m = RK + q (RW − RK), as registered.
  - The sensitivity footing is the project's fixed footing (`DEFAULT_WHITE_BASE`, `DEFAULT_BLACK_BASE`;
    `project/decisions.md`, stage 1 D1).
  - Paper, other pins, card-wide or fallback references are never substituted.
- **Failed, not repaired.** A failure makes the cell FAILED (unreadable) and it is reported as failed
  (`docs/standing-rules.md`, "Decisions only from correct data"). Failures are:

  - an assigned pin that fails `refProblem`, G4 or G5;
  - a cell window that fails G3, G4 or G5;
  - a photo that fails control 1, 2 or 3.

  The light was non-standard on purpose. Correctness comes from the assigned same-geometry pins and these guards; no
  lighting correction is added.

- Order:

  1. registration;
  2. G1-G3, then blind G4/G5;
  3. controls 1-4;
  4. the list of accepted photos and readable cells is committed;
  5. only then is any cell value computed.

  All attempts are kept. Nothing is redesigned after a value is read.

**Tops family (decides D3).** For each readable top i: e_X,i = ΔE00(X.Rx_i, m_i) (D65, Lab from linear sRGB, floor
1e-4), and d_i = e_T10,i − e_TL,i.

1. Readability: at least 7 of 8 tops (Amendment 3). Otherwise INCONCLUSIVE, and D3 goes to the tops print.
2. **D3: if the Hodges-Lehmann estimate of d (median of the Walsh averages) is above 0, TL becomes the flat-face preview
   of the shipped table. Otherwise T10 stays.**
   - No margin is needed. For the shipped table both arms cost nothing (the column is pre-baked), so the decision is the
     one with the lower expected error, as the owner asked ("proceed with the best result", Dec 18).
   - Derivation of the risk: the capture noise is σ₁ = 1.95 ΔE00 per axis per photo (T1, as in the tops design §5), and
     here k = 1. The paired difference has s_d ≤ 2σ₁ = 3.90, and SE(HL) = s_d / √(0.955 n) = 1.41 (n 8).
   - The worst case of P(wrong pick) × loss is max_δ δ Φ(−δ/SE) = 0.170 SE = **0.24 ΔE00** (n 7: 0.26), at a true gain
     of 1.06.
   - A wrong pick at a true gain of 2 has probability 0.08; at a true gain of 3, 0.017.
3. Claim "beyond capture noise": the one-sided exact Wilcoxon signed-rank test on d_i (zeros dropped, mid-ranks), with
   Holm over the two families at α 0.05.
   - The pooled MDE at power 0.8 is (1.645 + 0.842) s_d / √(0.955 n) = **3.5** (n 8) and 3.75 (n 7).
   - This is reported and does not change D3.
4. Reported only:

   - the own-footing and fixed-footing results side by side, flagged if the sign of HL differs;
   - TLg against TL;
   - the Dec 13 arms;
   - per-cell values (ledger rule).

   The winner's median e is selection-affected (best of two). It is not the top accuracy gate (≤ 5, plan `:418`); that
   gate stays with the tops print.

**Roofs family (input to D2).** The unit of analysis is the unit, not the cell: roofT and roofF of one face share its
true colour, so the two views are averaged. That gives d over 16 units, with at least 13 readable (100/128 scaled).
The statistic is d = e_R90 − e_E45.

- The production change for roofs costs a re-bake of the slope columns, and the tops print measures D2 again. So E45
  replaces the rule only if HL(d) > 0 **and** the Holm-adjusted Wilcoxon p ≤ α.
- Otherwise the 30° rule stays and D2 waits for the tops print.
- MDE: 2.5 (n 16) and 2.75 (n 13).

**Set N after scoring.** It is spent for D3 and D2. A later refit that uses it makes it development data.

## 5. Code to build (implementer, one step), with tests

1. `app/src/lib/calibration/v3/edgeRegister.ts`, exactly as Amendment 6(b). It is model-based edge alignment (RAPiD)
   on the 7-parameter pinhole of `camera.ts`:

   - visibility by `hidden()` of `v3/registration.ts`;
   - probes every 3 px;
   - unsigned edge response reusing the `cardDetect.ts` step-noise and edge-probe code;
   - Tukey IRLS with the search window R = ⌈3u + 4.5⌉;
   - cluster-robust sandwich covariance;
   - G1 as the edge adequacy test.

   Tests:

   1. Synthetic plate render (flat grey per solid face, blur 1 px, noise) from a known camera, started from a camera
      perturbed by 5 px corners. Corners must be recovered within 3σ of the reported covariance, and the 95 % coverage
      over 50 seeds must lie in the binomial band.
   2. A hidden edge yields no probes.
   3. The probe drop rules (i)-(iii).
   4. The G1 pass rate on noise-only synthetics is 0.99 ± binomial.
   5. The sandwich covariance reduces to s²(JᵀWJ)⁻¹ with one probe per cluster.
   6. The result is invariant to permuting face grey levels, so no colour is used.

2. `robustCheckTargets` in `v3/clicks.ts` (Amendment 6(c)). A deterministic test for the F and T views, and a test that a
   hidden check fails G2.
3. A `PSI_F`/`PSI_T` environment option in `setn_s3b_predict.sim.ts`. A test that psi 0 reproduces the frozen E45 items
   exactly on 2 items at 200000 photons.
4. `app/sims/setn_register.sim.ts`: the Amendment 6(d) before/after table (G1-G3, blind G4/G5 counts), then controls
   1-4 per photo, all pins and paper only. It writes the accepted-photo list, which is committed before scoring.
5. `app/sims/setn_s3b_score.sim.ts`: checks the sha256 of `predictions.json` and aborts on a mismatch, then applies
   section 4. Tests on synthetic photos rendered from arm X must select X and must give FAILED for a broken pin, never
   a substitute.

## 6. Open items for the lead (escalated, not decided here)

- **Obtaining the clicks.** Ask Maia whether she still has the exported `N_*_APC_00xx.clicks.json` files (13, or at
  least `N_B_T_APC_0023`, `N_B_F_APC_0024`, `N_A_F_APC_0032`). Otherwise a re-click is about 5 minutes per photo,
  needs no print and no photo, but does need a way to open `?dev` (local dev server, or re-publishing the 3 JPEGs:
  consent).
- **Controls 1 and 3 may drop APC_0023.** Control 1 (K/W ≤ 0.08) failed on the same print in diffuse light. Under
  pin-pair normalisation a uniform flare offset cancels.
  - Whether to re-derive the limit before any set N value is read is a threshold change, so it is the lead's call.
  - If it is left as is, a failure means D3 goes to the tops print.
  - Control 3 needs a paper strip beside piece B in APC_0023. Whether one is in frame is unknown without looking. Not
    evaluable is treated as a fail.
- **Cost against the tops print.** The tops print (approved, 1 h 50 m) answers D1-D3 anyway. Set N buys an early D3 and
  a second light condition. Edge registration is shared infrastructure: the tops print's ramp photos need the same 3D
  pose registration.

## 7. Not checked

- The click files' content and whether G4/G5 were ever computed on them (the files are absent).
- Whether APC_0023 shows paper or all K and W pins of piece B (photo not opened).
- The capture noise under natural light (σ₁ is from T1's lab light; set N has k = 1 for tops, so it cannot estimate
  its own).
- A full audit that no commit used set D tops to choose the generic estimate pipeline.
- AD-vs-MC parity for these 8 recipes (all AD solves were exact).

> Note (Dec 18, added later; the text above is frozen): the 13 owner click files were uploaded by Maia on Dec 13 and are now in `data/dev-marking/clicks/setN/`. The statements above that they are missing are out of date. No photo was opened and no sim run.
