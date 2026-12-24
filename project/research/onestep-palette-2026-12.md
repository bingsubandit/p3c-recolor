# One-step palette: design and pre-registered evaluation (Dec 12 2026)

Status: design approved by the lead; decisions by Maia (Dec 12) are in `docs/standing-rules.md`. Step 1 (this commit) holds the design, the test-set generator, the baseline scorer B0 and diagnostics. No solver code exists yet; every choice below that the evaluation decides is pre-registered here before any solver runs.

## Formulation

A p-median problem (cardinality-constrained facility location).

- Clients: model colours t_i with area weights w_i, after the gamut map Π. Facilities: feasible recipes of the baked table, predicted at walls (`effLab90`, `optimizer.ts`).
- Objective: min Σ_i w_i · ΔE00(Π(t_i), p_a(i)) over at most N_free open free mixed recipes; a(i) is the open facility nearest to client i. Pure filaments and fixed rows are always open at zero cost.
- Fixed rows. Locked and custom rows keep their recipe and their members are pinned; other clients may use those recipes at no slot cost. Target-edited rows: members pinned, recipe = argmin_j ΔE00(Π(edit), p_j). Manual merges are one super-client with summed weighted distances (as `memberDe` does, `palette.ts:239`). Fixed recipes are removed from the free candidates, so no slot is wasted on a duplicate.
- Optional per-component cost: λ·c_j as an opening cost (an Everett Lagrange multiplier), solved by distorted greedy (Harshaw et al. 2019). `SLOT_TIEBREAK` 0.02 (`palette.ts:372`) is dropped.
- Solver: lazy greedy (Minoux) followed by FasterPAM-style eager swaps over a rectangular n×m distance matrix. F(S) is monotone submodular, so greedy has the (1−1/e) guarantee (Nemhauser, Wolsey, Fisher 1978). Greedy solutions are nested for every N, which gives an error-vs-N curve for free.
- Lower bounds: Σ_i w_i min_j d_ij online; a Lagrangian bound (Beasley 1993) or an exact MIP on small instances offline.
- Runtime measured on the dev box: matrix 5k×2k is 3.4 s naive and 1.0 s with an optimised kernel; greedy at N=64 0.39 s; swaps 0.37 s. Plan: split the matrix over 4 workers and/or WASM. Device budget n·m ≤ about 10M; above it colours are coarsened into histogram bins and the coarsening error is reported.

## Gamut map Π

Identity inside the convex hull of the candidate predictions. Outside, HPMINDE: the minimum-ΔE00 point in the constant-hue half-plane. Hue planes are drawn in CAM16-UCS (CIE 248, sRGB reference conditions: D65, Y_b 20, L_A = 64/π/5), because CIELAB hue drifts toward purple for blues (Hung and Berns 1995). The pre-registered alternative is CIELAB planes, chosen on the dev split (seed set A) only; revision 1 adds two more candidates (SMGBD boundary, SCLIP). Neutral targets map along the axis. The neutral jump bound is measured on the shipped table (below) and compared with the 1.3 ΔE00 repeat-photo figure.

Row "wanted colour": the weighted ΔE00 medoid of the members. The gamut-mapping error ΔE00(t, Π(t)) is shown separately from the quantisation error ΔE00(Π(t), p).

## Evaluation protocol (pre-registered)

Generator: `app/src/lib/onestep/testset.ts` (version 1). Six classes, weighted sRGB colour lists (a mesh enters the solvers only as its area-weighted colour histogram, so step 1 generates no triangles; plan steps 5 and 6 use real meshes):

1. reachable flats (revision 1; the original hull-based class was replaced, see below);
2. out-of-gamut vivid blues (CIELAB hue 250..310), purples (310..345), greens (125..165), chroma >= 55;
3. neutrals and pastels, always including sRGB black and white (darker than black, lighter than white filament);
4. Lambert-shaded ramps (48 steps, ambient 0.15, 0 to 85 degrees, linear light), ordered;
5. anti-aliased edge blends (2 to 4 regions plus 7 blends per adjacent pair at about 2% of the area);
6. noise textures (96×96 value noise in three colours plus Gaussian noise, thousands of unique colours).

Seed sets (constants in `testset.ts`): A = 1101..1108 (dev; used only for the pre-registered choices CAM16 vs CIELAB planes, convex hull vs SMGBD, λ), B = 2201..2208 (locked test, scored once; `app/sims/onestep_b0.sim.ts` refuses it without `LOCKED_RUN=1`). One case per class per seed: 48 cases per set. Hashes and per-case hashes are frozen in `project/research/onestep/manifest.json` and in `testset.test.ts`:

- seed set A (generator version 2): `744aa3b9fbb2a8c3cb61f5140397ae65cdcde902bde56ed23a9f71baacf972e8`
- seed set B (generator version 2): `e6b157544c918058b3c45204775eaf553f6622014a14e6889a0ffc83c2b6c68e`
- superseded version 1 hashes (A `ba39ef59...1f31634`, B `44f0c584...91bc1fbd`) were never scored on B; the version 1 A numbers are replaced below.
- shipped table `app/src/assets/recipes.json` sha256: `3ac1e9acd9191efe468faeb769f936cca1c7484c83a23830a9b44ae2130bac11` (version 2026-12-10).

N in {4, 8, 16, 24}. Tables: the shipped table only (see revision 1, item 3: no calibrated fit exists in the repo).

Metrics: area-weighted mean and P95 ΔE00 to the original t, split into mapping and quantisation (B0 has no mapping term; its N-free reach floor is reported instead); ΔH'00 and chroma-weighted CAM16 |Δh| on the out-of-gamut classes; wasted slots; ramp continuity (largest ΔE00 jump of Π(t) per input step); optimality gap against the lower bounds; runtime median in the bench job, never pass/fail.

Baselines: B0 is today's two-step (`reducePalette` then `optimizeColor`, simplicityPenalty 1.0 and 0; `app/src/lib/onestep/b0.ts`); B1 is one-step without gamut mapping.

Declared trade: ΔE00 to the original may rise against B1 while the hue error falls; reported as it comes out.

Real models: only the bundled painted cube, scored once at the end. No local or third-party test sets (Maia's rule).

## Pre-registration revision 1 (before any solver result), Dec 12 2026

Made after the step-1 findings and before any solver exists or seed set B is scored; the lead decided, the version 1 hashes are retired and the new ones above are frozen.

1. The convex hull is not the gamut. Step 1 measured hull excess of 8.6 ΔE00 for "in-gamut" flats with 93% of the area inside the hull: the printable set is strongly concave inside its hull.
   - Class 1 is now reachable by construction: each colour is the effLab90 prediction of a random feasible recipe of the frozen shipped table plus a Gaussian Lab offset of at most the repeat-photo noise (`REPEAT_NOISE_DE00` = 1.3 ΔE00, optimizer.ts), kept only when the sRGB byte colour is within 1.3 ΔE00 of that candidate (checked after byte rounding, tested). Class membership depends on no gamut model.
   - Class 2 ("out-of-gamut") means farther than X = 1.3 ΔE00 from every candidate (checked per colour, tested), plus the hue-family and chroma >= 55 rules. X is the same noise figure, not a hull property. Classes 3 to 6 make no gamut claim; the diagnostics report the share of their area within X of a candidate (class 3 3%, 4 2%, 5 3%, 6 1%, seed A).
   - Primary gamut boundary of Π: a segment-maxima gamut boundary descriptor (SMGBD, Morovič and Luo 2000) built from the candidate predictions; the convex hull is the alternative. SMGBD parameters: Lab is converted to spherical coordinates about the gamut centre (the neutral-axis point at the mean candidate L), the sphere is divided into K×K equal-angle segments (K in lightness angle and hue angle), and each segment stores its maximum-radius candidate. Pre-declared K in {8, 12, 16, 24, 32}; K is the smallest value whose held-out boundary error is at most 1.3 ΔE00, where held-out error is the P95 over a random 20% of the candidates (split fixed by a constant seed, not the test seeds) of the ΔE00 by which a held-out candidate lies beyond the boundary built from the other 80%. Decided on seed set A's table and candidates only (no target colours enter), recorded in step 2. SMGBD and hull are both chosen on seed A only.
2. Neutral jump. The step-1 bound for HPMINDE is 3.9 ΔE00 (below L 15) and 1.4 (L 100), above the 1.3 figure, because hue planes are discontinuous at the neutral axis. A third pre-registered Π candidate is added: SCLIP-style clipping (CIE 156 SCLIP/SGCK), mapping toward a focal point on the neutral axis along constant-hue lines; it is continuous at the axis by construction. Π candidates: HPMINDE in CAM16 planes, HPMINDE in CIELAB planes, SCLIP; each with the SMGBD or convex-hull boundary. Selection on seed A by this pre-declared order (lexicographic, on the printed values; a difference of 0.01 or less counts as a tie and passes to the next criterion):
   1. ramp continuity (class 4: largest ΔE00 jump of Π(t) per input step; lower is better);
   2. mean ΔE00 to the original t over all classes;
   3. chroma-weighted CAM16 hue error on class 2.
3. Calibrated table. The only fitted parameters in the repo are `data/benchmark/ours_cal_v2/fit.json` (variant d0, s = 1.4, d = 0): shared terms fitted on the Prusa fitting set from published hex and TD, not a calibration of Maia's P3C from photos. Her photo-fitted parameters live in the browser's local store and are not in the repo (`lib/calibration/store.ts`; no stored fit under `data/` or `project/calibration/`). The shipped `recipes.json` is already the baked fit result. So no calibrated table is baked: evaluation uses the shipped table only (sha256 above). A calibrated table can be added later by exporting a store entry; it would be a new pre-registration.
4. B0 re-run on seed A with the revised classes (table above, `b0-seedA.md`). Class 1 now has a reach floor of 0.52 and B0 shows what the two-step loses on colours that are printable: 1.59 ΔE00 at N = 4 and 0.63 at N = 24 (penalty 1). Classes 2 to 6 are unchanged (their generators are unchanged; only the class 2 rejection filter was added and did not change the draws).

## Plan

1. Generator, scorer B0, diagnostics, design (done: this commit).
2. `lib/gamut.ts` (CAM16-UCS and CIELAB hue planes, HPMINDE, hull).
3. `lib/onestep/pmedian.ts` (greedy, swaps, distorted greedy, bounds).
4. Medoid row colour.
5. Textured path (replaces `reducePalette` use in `paintMesh.ts`).
6. Painted path (`palette.ts` solve with fixed points; remove auto-merge and `simplicityPenalty`).
7. Dev decisions on seed set A, then one locked scoring run on seed set B via `sim.yml`.
8. UI: error-vs-N curve and an out-of-gamut marker.

Keep the 24-slot exports until the 64-slot Studio test passes. The cap is now 64 in code (`MAX_MIXED_SLOTS`); pending Maia's Studio check.

## Step 1 results (seed set A only; nothing was run on B)

Raw files: `project/research/onestep/b0-seedA.md|json`, `diag-seedA.json`. Rerun: `ONESTEP_MODE=b0|diag SET=A npx vitest run -c sims/vitest.sims.config.ts sims/onestep_b0.sim.ts` in `app/` (about 30 s each).

Candidates: 935 feasible recipes (of 1905) in the shipped table. The neutral axis lies in the hull for L 19.0 to 92.5 only; the darkest candidates are L 15.7 (bluish) and the lightest L 94.1.

Hull excess (version 1 classes; class 1 was hull-based then and is replaced by revision 1; colours inside the hull, min ΔE00 to a candidate; area-weighted mean / P95 over cases): class 1 8.6 / 13.0 (93% of area inside), class 3 7.5 / 11.3 (41% inside), class 4 5.0 / 6.7 (28%), class 5 6.7 / 9.8 (47%), class 6 9.6 / 13.8 (86%). Class 2: 0% inside. The convex hull is far larger than the set of printable colours: "inside the hull" does not mean "reachable".

Neutral-jump bound (CIELAB hue planes, epsilon 0.001, L 0..100 step 1, hue step 5): 3.9 ΔE00 at L 0 to 5 (hue 265), 1.5 at L 15, 0.0 for L 19 to 92, 0.12 at L 93, 0.6 at L 95, 1.4 at L 100 (hue 135). Above the 1.3 figure only for neutral targets darker than about L 15 or lighter than the white filament. Inside the printable neutral range the map has no jump. Open for the lead: accept, smooth (blend the hue plane toward the axis below a chroma), or change the neutral rule. CAM16-UCS planes are not yet measured (step 2).

B0 on seed A (P95, ΔH'00, CAM16 hue error, wasted slots and ramp jumps are in `b0-seedA.md`). reducePalette returns fewer than N colours when the case has fewer (palette size column). Unique colours per noise texture: 5506 to 8615.

B0 (simplicityPenalty 1.0 / 0) mean ΔE00 to the original, per class and N (reach floor in the last column; revision 1 classes):

| class                | N=4           | N=8           | N=16          | N=24          | floor |
| -------------------- | ------------- | ------------- | ------------- | ------------- | ----- |
| 1 reachable flats    | 1.59 / 1.56   | 0.67 / 0.59   | 0.63 / 0.57   | 0.63 / 0.57   | 0.52  |
| 2 out-of-gamut vivid | 13.08 / 12.86 | 12.57 / 12.39 | 12.55 / 12.38 | 12.55 / 12.38 | 12.38 |
| 3 neutrals/pastels   | 8.44 / 8.62   | 7.97 / 7.97   | 7.85 / 7.79   | 7.85 / 7.79   | 7.79  |
| 4 Lambert ramps      | 9.94 / 9.91   | 9.79 / 9.76   | 9.84 / 9.79   | 9.80 / 9.75   | 9.69  |
| 5 edge blends        | 8.17 / 8.03   | 8.16 / 8.02   | 8.16 / 8.02   | 8.16 / 8.02   | 8.02  |
| 6 noise textures     | 10.70 / 10.69 | 10.39 / 10.37 | 10.14 / 10.06 | 10.05 / 9.95  | 9.48  |
