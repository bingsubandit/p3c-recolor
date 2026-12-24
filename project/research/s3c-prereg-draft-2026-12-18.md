# Stage 3C job 1 (plates A and B): pre-registration DRAFT

> **Replaced (Dec 24 2026):** this draft, its two plates and job 2 are not used. One plate and its frozen registration replace them: `s3c-prereg-2026-12-24.md`, `project/test-prints/s3c-seethrough/`. Kept as history.

**Status: DRAFT, NOT FROZEN.** Researcher draft, 2026-12-18, for the lead. Nothing here is hashed or binding until the lead freezes it in a dated commit before printing. It holds rules and formulas only. No colour value is in this file, no photo or sealed or locked file was opened, nothing was run or scored. Every quantity that only Job 1 can supply is a named placeholder with the exact formula that fills it (section 5), so that no choice is left once the data exist.

Sources: design note `project/research/s3c-transparency-design-2026-12-17.md` (§2 coupons, §3 protocol and frame 4 at :161-167, tolerances at :188-192, §5 pre-job record at :224-244), decisions `project/decisions.md:7-15` (G1) and `:341-347` (G3/G7, the six blockers), plan `project/release-plan-v2.md:332-341` (§3C) and `:223-231` (targets independent of the predictor), the 2 x 2 sim `app/sims/s3c_hypotheses.sim.ts`, the layout `project/test-prints/s3c-job1/assignment.json` and inputs `project/test-prints/s3c-job1/filament-provenance.json`, the selection logic of `project/research/s9-amend-lmmap-arm-2026-12-17.md` (A2.2-A2.4, A2.11).

This draft settles blockers (1) to (4) of `project/decisions.md:347`. Blockers (5) (arrival-side window factor) and (6) (PETG index) are addressed only as far as the lead's split needs: (6) is replaced by fitting n on the clear fit tiles (section 4.2); (5) is settled by the lead's Dec 18 decisions (section 4.2a, 5.4). Amended Dec 18 (Sonnet implementer, per the lead): joint clear-absorption fit in every cell, return-leg window factor, open list for Maia. Still DRAFT, nothing frozen.

## 1. Decisions served and the four cells

D1 of the design note (`:51`): which representation predicts pure parts. Two binary settings, chosen jointly:

| Cell | `transparentInit` (`app/src/lib/filaments.ts:492`, `:511-513`) | `surface` (`KernelInput.surface = {n}`)     | Today           |
| ---- | -------------------------------------------------------------- | ------------------------------------------- | --------------- |
| B0   | B (`muPrior` plus the albedo inversion)                        | off (bonded Lambert backing, constant `ri`) | shipped default |
| BF   | B                                                              | on, with the air-gap backing                |                 |
| A0   | A (`transparentOptics` from the hex, no inversion)             | off                                         |                 |
| AF   | A                                                              | on, with the air-gap backing                |                 |

"Surface on" means the whole H_F physical configuration of `project/decisions.md:343`: the refracting top and back faces with index n, and, in reflected mode, the backing `{kind:'air', then: lambert}` (the tile lies on the board with an air gap). "Off" is today's bonded backing. The backlit rig term (the `diffuser` terminal with the measured r_d and the view factor F, `app/src/lib/lightmodel/v2/viewFactor.ts:76`) is a property of the rig, not a hypothesis: it is applied identically in all four cells.

D2 (slab form across thickness) and D3 (estimate-only quality) are reported from the same data (section 4.5). D4 (repeatability floor) is section 5.

## 2. r_W: provenance and σ (blocker 1)

**Finding: r_W is a convention, not a measurement.** `BACK_W = 0.85` (`app/src/lib/lightmodel/v2/opacity.ts:23-24`) is commented "measured black and white bases of the plate", but no measurement record exists. The same number is `WHITE_LEVEL` (`app/src/lib/filaments.ts:98`, "historical convention", `docs/generic-optics.md:22`), `BACKGROUND_R.white` (`app/src/lib/lightmodel/v2/transparent.ts:27`) and the benchmark's bW (`app/src/lib/benchmark/score.ts:28`, "NOT derived"). Its origin is circular: the print-1 photo rows were scaled to 0.85 divided by each row's white wall (`project/research/refit-2026-12/README.md:10`), so the "measured" white base is 0.85 by construction. r_K has the same status (a floored hex), and the code carries two values for it (`opacity.ts:23` and `transparent.ts:27` against `score.ts:32`). The W board is also a placeholder filament (`data/print-queue.json`, J3C-B: "Bambu PLA Basic Jade White (placeholder)").

**Rule (proposed).**

1. **Point value: the convention, locked.** Targets use r_W,c = `BACKGROUND_R.white` and r_K,c = `BACKGROUND_R.black` (`transparent.ts:27`), the same pair `predictPart` uses for its white and black backgrounds, so that a target table is fixed once and identical for every cell (`project/release-plan-v2.md:225`, items 1-2: "lock a common reference convention independent of candidate parameters"; changing a model's bases must not change the target table). Reflected targets are therefore "relative to the W board", never absolute (`:226`).
2. **σ(r_W): GUM Type B, rectangular** (JCGM 100:2008 §4.3.7), centred on the locked point. The only absolute reference in the owner's rig is the 18 % neutral field of the grey card that design §3 already puts in every reflected frame (`project/release-plan-v2.md:343-348`; design :234, "for drift only"). Per channel, from the same frame: r_W,c^gc = 0.18 × (S_W,c − D_c) / (S_gc,c − D_c). The half-width is a_c = |r_W,c^gc − r_W,c|, so u_c(r_W) = a_c / √3. This uses the grey card only to size an uncertainty: it never changes a target or a point value, which keeps the plan's rule "do not claim absolute colour accuracy from a neutral grey card". The card's own tolerance is not published (search below), so u is a lower bound of the true uncertainty; the report says so.
3. **Into r_d** (design :166, unchanged form): (σ(r_d)/r_d)² = (σ_ratio/ratio)² + (u(r_W)/r_W)², per channel, with σ_ratio from section 5.3.
4. **Into the reflected decision (sensitivity, not decisive):** recompute E for every cell with r_W,c ± u_c in BOTH the targets and the cell's backing (they move together, since the board is both the normaliser and the backing). Report whether the chosen cell changes.

Fallback if the lead rejects the grey-card anchor: no absolute σ exists; every r_d-dependent value (backlit T and its ΔE00) is reported as a band between r_W at the convention and the physical upper bound 1 − R(0, n_PLA) of a dielectric-surfaced diffuse reflector with the mirror direction dark, and the decision is computed at the point and marked "r_d unanchored".

## 3. The entry loss (1 − R) is NOT applied to the K/W normalisation (blocker 2)

Derivation. Linear RAW signal per channel: S = k ρ + D, where ρ is the reflectance factor of the surface element in the rig geometry (diffuse side light, mirror direction dark), k the exposure and illumination scale, D the dark level. A bare board gives S_W = k ρ_W^air + D, with ρ_W^air its reflectance factor **in air, including its own surface**: whatever the board's PLA surface does to light entering and leaving it is already inside the number, because that is how the number is defined and how it is read. The two-point normalisation of a tile reading, ρ_tile = r_K + (S − S_K)/(S_W − S_K) × (r_W − r_K) (the card convention, `project/test-prints/card-2026-12-13/predictions/README.md:68`), returns the tile's in-air reflectance factor ρ_tile^air with no other factor.

The kernel's top-mode value is the same quantity, ρ_tile^air: with the surface on, the entry transmission 1 − R(θ, n), the exit loss and the internal reflections are inside the photon loop (`project/decisions.md:343`), and the backing under the air gap is "a Lambert paper r_b measured in air", i.e. r_b = ρ_W^air (light leaving the tile's underside reaches the board from air, as it does when the board is bare). So target and prediction are both in-air reflectance factors, and the Fresnel loss belongs to the tile's prediction only.

Applying 1 − R to the boards would (a) count the board's own surface twice, since it is already inside ρ_W^air; (b) apply the tile's interface (and its fitted n) to the normaliser, so the target table would differ between the F and non-F cells, which the plan forbids (`project/release-plan-v2.md:225`, item 2). Tiles and boards are therefore treated the same way: both are read in air, through the same normalisation, and every interface effect sits in the predictor. The same argument covers frame 4: r_d is an in-air reflectance factor (ratio to the W board), which is what the diffuser terminal takes across the gap.

Stated assumptions: the Lambert terminal's reflectance does not depend on the incidence angle (a real board's does, through its own Fresnel); in the non-F cells the bonded backing uses the in-air value as is, which is that hypothesis's own approximation, not a measurement correction.

## 4. Decision rules for the 2 x 2 (blocker 3)

### 4.1 Observations and the statistic

- Observation o = (tile, background) with background ∈ {over W, over K, backlit}. Reflected: the normalised in-air colour (section 3). Backlit: T_c (design :169), converted to colour with the open window as white (design :190). Each observation is the mean of its two placement repeats.
- Prediction of cell k for o: `predictPart` on the cell's model (frozen photons and seeds of `app/sims/s3c_hypotheses.sim.ts:53-54`, the mean over seeds), backlit with the diffuser terminal at the measured r_d.
- Error e_k(o) = ΔE00(prediction, observation), in the project's `linToLab`.
- **Statistic: E_k = mean over the reserved observations of e_k(o).** A mean, not a median (A2.2: under absolute-error loss the expected loss is a mean). ΔE00 puts reflected and transmitted observations on one perceptual scale, the scale of the proposed product tolerance (design :191), so no weight between observation types has to be chosen. Per-channel T, CR and the over-K/over-W ΔE00 errors are reported per cell and decide nothing.
- An observation whose T is "below floor" (design :180) is dropped for every cell (decided by the measurement, not by a prediction); the count is reported.

### 4.2 Fit and reserved split

Fixed by the layout (`assignment.json`): plate A fit = clear 1, 2, 4, 10 mm and Teal 1, 2, 4, 6 mm; reserved = clear 6 mm and Teal 3 mm; the clear 3 mm fin is a diagnostic and never scored. Plate B: section 6.

Fitted, per cell, on fit observations only:

1. **Clear filament, every cell (amended Dec 18, lead): n and an absorption scale s jointly, from ALL clear fit coupons (1, 2, 4, 10 mm), no plateau rule.** Two-parameter weighted least squares with the full forward model (`app/src/lib/lightmodel/v2/indexEstimator.ts` `estimateClear`): faces at n, the scattering floor `CLEAR_MUS`, absorption mu_a = s / `DEFAULT_ATTENUATION_MM`, the arrival and return window factors and the diffuser at the measured r_d. Weights 1/sd^2 with sd = the repeat scatter of section 5.1. Reported: the covariance of (n, s) (scaled by chi2/dof when above 1), the correlation, and a flag for a parameter that ends at a band end (n in [`PLA_INDEX`, 1.57], s in [0, 4]); a singular information matrix is reported as "not jointly identified". Reserved coupons are refused by the estimator. Synthetic check (noise sd 0.004 on T, truth n 1.52, s 0.15, one rig condition r_d 0.5): not singular, standard errors 0.027 (n) and 0.0068 (s), correlation -0.93, i.e. the pair is identified but n is only weakly separated from s by the four thicknesses; real standard errors come from Job 1. In the F cells the fitted n is used for every PETG tile of that cell (assumption, stated: Clear and Teal are one product line and share an index). In the non-F cells n has no role (bonded backing, constant `ri`) and only s is carried to the clear predictions; the fit still uses the full model of the cell, so the cell's own backing and init decide the fit residual.
2. **Teal absorption scale s (all four cells):** with n fixed from step 1 in the F cells. Parametrisation as the sim's band (`s3c_hypotheses.sim.ts:187-207`): init A divides the attenuation length by s, init B multiplies TD (`DEFAULT_TD`, `filaments.ts:70`, because Teal has none) by s.
3. **Loss of the fit = the decision loss** (mean ΔE00 over the fit observations of that material), so estimation and decision use one loss (minimum-risk estimation). One-dimensional search in ln(n − 1) and ln s, started at the shipped values (`PLA_INDEX`, `app/src/lib/genericOptics.ts:10`; s = 1), golden-section with bracket expansion and common random numbers (the same seeds for every evaluation, so the objective is deterministic); stop when the bracket's two inner losses differ by less than the Monte Carlo sd of the loss (finer steps are below the noise). A fit that ends at the edge of an expanding bracket is reported as unbounded.
4. **D3 first** (design :244): before step 2 uses them, the Teal fit tiles are scored once with s = 1 and n = `PLA_INDEX` in all four cells (the estimate a customer gets), recorded and hashed. After that they are development data.
5. **Hash points.** H1 (before printing): this file frozen, the fit and scoring script at a named commit, the estimate-only predictions for every tile. H2 (after the fit, before the reserved regions are extracted): fitted n and s per cell, the reserved predictions of all four cells. The intake extracts reserved regions only after H2 is committed (design :106).

### 4.3 Choice

- **The cell with the lowest point E ships**: its init becomes the default `transparentInit`, and `surface` is on by default if and only if it is an F cell. The two settings are chosen jointly (one argmin over four cells) because they interact: the surface changes the thin-end level that the absorption must then explain.
- **Exact tie:** the order B0, BF, A0, AF. Derivation: keep today's default unless a change wins (lead); among changes, the one with fewer changed outputs first: the surface changes see-through parts only, while the init also changes every transparent filament used as a mix ingredient (G1 made it one representation, `project/decisions.md:9`).
- **No margin.** A2.11 applies: one cell must ship, the options cost the same to run (the init only changes the starting optics; the surface adds Fresnel work on see-through parts only), and nothing validated depends on today's default (the transparent path is unvalidated, and non-transparent sets are byte-equal by fixture, `project/decisions.md:9`). A margin in favour of B0 would ship a cell with a higher expected error whenever the observed difference falls inside it, which is the double-counting objection of A2.3/A2.11. Extra fitted parameters (n in the F cells) need no margin either: they are charged by scoring on reserved tiles they never saw.
- **Reported, deciding nothing:** the paired differences e_k(o) − e_best(o) per observation; "D1 inconclusive" when E_second − E_best < 2.486 × sd(paired differences)/√N_obs (the S9 factor, `project/decisions.md`, z(0.95) + z(0.80)), in which case the design's stop rule applies (no second thickness job, design :239); the r_W and r_d sensitivities (sections 2 and 5.4); per-material E.
- **Honest evaluation.** The reserved tiles select the cell, so after H2 they are spent for D1 and the shipped cell's E is reported as "used for selection", with the selection optimism by bootstrap over observations (as A2.4, a new fixed seed recorded at H1). The held-out accuracy claim of the 3C exit comes from Job 2's reserved regions, not from these tiles.

### 4.4 What the choice does not cover

Adopting init A also changes transparent filaments inside opaque wall mixes (G6), which Job 1 does not test; that is reported with the decision and tested in Job 2. Shipping the surface for PETG ships the fitted n of one Bambu product line as the PETG index; that generalisation is not tested here (open, section 8).

### 4.5 D2 and D3 rows (reported)

D2: the reserved thickness of each material against the cell's fitted prediction (the same e_k(o)), per material. D3: the estimate-only E of the Teal fit tiles from step 4, and the non-F cells' clear predictions (missing-TD route).

## 5. Quantities that wait for Job 1, with their formulas (blocker 4)

All per channel c where the metric has channels. Fit tiles only (reserved regions are not extracted before H2); pooled over both plates, per-plate values reported.

1. **σ_rep (D4).** Each (tile, background) is captured twice with re-placement (design :130, :160). For N such pairs and a scalar x (T_c, CR, normalised ρ_c): σ_rep,x² = (1/(2N)) Σ_i (x_i1 − x_i2)² (pooled within-pair variance of duplicates). For colour: σ_rep,ΔE² = (1/(2N)) Σ_i ΔE00(x_i1, x_i2)² (locally Euclidean ΔE00, as A2.3). Pairs with either reading below floor are excluded.
2. **σ_pred** per tile, background and cell: over the S frozen seeds, σ_pred,x² = (1/(S(S − 1))) Σ_s (x_s − x̄)², and for colour the same with ΔE00(p_s, p̄)².
3. **MDE** (design :228, the S9 factor): MDE_x(tile) = 2.486 × √(σ_rep,x² + max_k σ_pred,x,k²). The max over cells because the requirement below must hold whichever cell is evaluated.
4. **r_d and its requirement** (design :161-167). ratio_c = (S_win,c − D4_c)/(S_W,c − D4_c); r_d,c = ratio_c × r_W,c. σ_ratio,c/ratio_c = √2 × σ_rel,c, where σ_rel,c = σ_rep of the normalised reflected reading divided by its mean, pooled (two independent readings with the same relative sd, delta method). Requirement per tile and channel: max_k |dT/dr_d|_k × σ(r_d,c) ≤ MDE_T,c / 2, with dT/dr_d = F T_s R_s / (1 − F r_d R_s)² from each cell's (T_s, R_s). A tile that fails has its backlit T reported as the band T(r_d ± 1.96 σ(r_d)); its backlit observation still enters E at the point r_d, and the decision is marked "r_d-sensitive" if the chosen cell changes at either end of that band.
   - Amendment Dec 21 2026 (DRAFT, not frozen; lead-accepted): the K-board stray-light check of frame 4 now uses the derived per-channel limit e_max(r_d,c) = 4 b_max (1 − ρ_K)(1 − r_d,c)/|r_W − r_d,c| in place of the underived 0.5 %, from the additive-glare (ISO 18844) bias d_rd = e (r_W − r_d)/(1 − ρ_K) and dT/dr_d ≤ 1/(4(1 − r_d)), with b_max = Δ_T − MDE_T. Δ_T = 0.067 and MDE_T = 0.025 are provisional until the freeze replaces Δ_T with the H2 reserved-tile prediction separation (predictions only). Assumptions: window glare = K-board glare (mask solid patch checks it), true r_K ≥ 0.022, interpolation inside fit ranges. Both the one-point and the two-point r_d are recorded, and a decision whose chosen cell changes between them is marked "r_d-sensitive" (as for σ(r_d) above); full text in the design, frame 4.
5. **u(r_W)**: section 2, from the grey-card field of each reflected frame (mean over frames).
6. **n and s per cell**: section 4.2.

The capture checks of design :171-182 stay as written; a failed check is a reshoot, never a reprint (:238).

## 6. Plate B (SUNLU Mist Black PLA)

- All four cells apply, under the same rules. Fit: Mist Black 0.4, 1, 2, 4 mm; reserved: 3 mm; the 1 mm fin is a diagnostic.
- **n is not fitted on plate B.** The F cells use the cited PLA index (`PLA_INDEX`, Hutchinson et al. 2006, `project/decisions.md:344`). There is no clear PLA to fit it on, and fitting n on a strongly absorbing tint would trade it against s. So plate B tests the surface physics with no extra parameter. s is fitted per cell on the Mist Black fit tiles (section 4.2, step 2).
- **Input:** Mist Black has no published hex or TD (`filament-provenance.json`, `published: null`). Both inits need a hex, so the hex the owner enters for it in the app is the customer input; it is recorded before H1 (also listed as blocking in `data/print-queue.json`, J3C-B). Without it, plate B serves D2 and D4 only and the pooled decision uses plate A alone. D3 (estimate-only) for Mist Black is scored once, before its s fit, only if that hex exists.
- **Pooled decision:** `transparentInit` and `surface` are one setting for all transparent filaments, so E_k is the mean over all reserved observations of both plates (clear 6, Teal 3, Mist Black 3; three observations each, so each reserved tile carries equal weight without a chosen weight). Per-plate E is reported. A disagreement between plates (A and B would choose different cells) is reported as a finding for G1, not resolved here.
- The TK prints stay locked for this question (design :303).

## 7. Alternatives rejected

- Applying 1 − R to the board readings: section 3 (double counting, cell-dependent targets).
- Taking r_W = 0.85 as measured with σ = 0: no record supports it (section 2).
- Anchoring r_W's point value to the grey card: would change the project-wide convention and put the grey card into targets, against `project/release-plan-v2.md:226`.
- Separate decisions for init and surface: they interact (section 4.3).
- A margin or a "significant improvement" requirement before changing the default: A2.11 (section 4.3).
- A loss on T and CR instead of ΔE00: needs a weight between them, i.e. a free choice; T and CR stay the gate quantities and are reported.
- Fitting by least squares on linear T with 1/σ_rep weights: a second loss next to the decision loss; rejected for one loss throughout.
- A median over observations: A2.2.

## 8. Open

For the lead:

1. Accept the grey-card Type B anchor for u(r_W) (section 2), or the fallback band.
2. (Closed Dec 18, lead) a clear absorption scale is fitted in every cell, jointly with n in the F cells (section 4.2).
3. (Closed Dec 18, lead) Window factors: arrival Phi on T_s and return Phi_R on R_s, both from the adding-doubling exit distributions and the same mask aperture; T = Phi T_s / (1 - r_d F Phi_R R_s), derivation in `app/src/lib/lightmodel/v2/viewFactor.ts` (`returnWindowFactor`). The specular share of the return is already windowed by the kernel's `specular` and counts as reach 1. Not corrected: both factors take the tile's underside point at the window centre (as the view factor F does for the camera's point).
4. (Closed Dec 18) r_K: `BACK_K` 0.022 is one shared constant of `opacity.ts` used by `transparent.ts`; the benchmark's `score.ts` keeps its registered bK 0.02 (frozen with the registered E2c scores, `score.test.ts`, `predictionConfig.ts`), a separate convention. The draft locks `BACKGROUND_R` (0.022) for targets and predictions.
5. (Closed Dec 18) the `opacity.ts` comment now says the white board value 0.85 is a convention.

For Maia (open; none is answered here):

6. The hex she would enter for SUNLU Transparent Mist Black PLA, and whether she has none (SUNLU publishes none). Without it plate B serves D2 and D4 only (section 6).
7. Which filament the W board is printed in (it is a placeholder on plate B, `data/print-queue.json` J3C-B).
8. Whether she has a grey card (18 % neutral). If yes, the Type B anchor of section 2 applies. If she has none, the fallback band of section 2 applies: every r_d-dependent value is a band between r_W at the convention and the physical upper bound 1 - R(0, n_PLA), the decision is computed at the point and marked "r_d unanchored".

## 9. Not checked

- The Datacolor SCK3-GC1 tolerance on its 18 % field: not published that I could find (retail pages only say "precision 18 % neutral grey", e.g. https://www.adorama.com/datacolor-spyder-checkr-photo-balance-card/p/icsck3gc1).
- No sim was run; whether the four cells separate by more than the MDE with fitted n and s is unknown until H2 (the pre-print cancel rule of design :236 uses the design's prior MDE).
- The Lambert-terminal angle assumption for the boards (section 3) is not quantified.
- Whether `linToLab` and the open-window white give a ΔE00 comparable between transmitted and reflected observations beyond the shared formula.
- The kernel's surface and air-gap code was read only through the decision record, not line by line.
