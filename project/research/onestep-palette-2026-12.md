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

Identity inside the convex hull of the candidate predictions. Outside, HPMINDE: the minimum-ΔE00 point in the constant-hue half-plane. Hue planes are drawn in CAM16-UCS (CIE 248, sRGB reference conditions: D65, Y_b 20, L_A = 64/π/5), because CIELAB hue drifts toward purple for blues (Hung and Berns 1995). The pre-registered alternative is CIELAB planes, chosen on the dev split (seed set A) only. Neutral targets map along the axis. The neutral jump bound is measured on the shipped table (below) and compared with the 1.3 ΔE00 repeat-photo figure.

Row "wanted colour": the weighted ΔE00 medoid of the members. The gamut-mapping error ΔE00(t, Π(t)) is shown separately from the quantisation error ΔE00(Π(t), p).

## Evaluation protocol (pre-registered)

Generator: `app/src/lib/onestep/testset.ts` (version 1). Six classes, weighted sRGB colour lists (a mesh enters the solvers only as its area-weighted colour histogram, so step 1 generates no triangles; plan steps 5 and 6 use real meshes):

1. in-gamut flats (3 to 12 colours, Lab L 30..80, chroma <= 30);
2. out-of-gamut vivid blues (CIELAB hue 250..310), purples (310..345), greens (125..165), chroma >= 55;
3. neutrals and pastels, always including sRGB black and white (darker than black, lighter than white filament);
4. Lambert-shaded ramps (48 steps, ambient 0.15, 0 to 85 degrees, linear light), ordered;
5. anti-aliased edge blends (2 to 4 regions plus 7 blends per adjacent pair at about 2% of the area);
6. noise textures (96×96 value noise in three colours plus Gaussian noise, thousands of unique colours).

Seed sets (constants in `testset.ts`): A = 1101..1108 (dev; used only for the pre-registered choices CAM16 vs CIELAB planes, convex hull vs SMGBD, λ), B = 2201..2208 (locked test, scored once; `app/sims/onestep_b0.sim.ts` refuses it without `LOCKED_RUN=1`). One case per class per seed: 48 cases per set. Hashes and per-case hashes are frozen in `project/research/onestep/manifest.json` and in `testset.test.ts`:

- seed set A: `ba39ef59a1f41c81f10b32b74e42df4ddd58904044341d595826abe1a2f31634`
- seed set B: `44f0c5846ff0a1e0731888e1e38722aa5568d3abacde29ca7a1b265391bc1fbd`
- shipped table `app/src/assets/recipes.json` sha256: `3ac1e9acd9191efe468faeb769f936cca1c7484c83a23830a9b44ae2130bac11` (version 2026-12-10).

N in {4, 8, 16, 24}. Tables: the shipped table plus one stored calibrated table (to be named and its hash frozen before step 3; none is committed as a table file today, so this is open).

Metrics: area-weighted mean and P95 ΔE00 to the original t, split into mapping and quantisation (B0 has no mapping term; its N-free reach floor is reported instead); ΔH'00 and chroma-weighted CAM16 |Δh| on the out-of-gamut classes; wasted slots; ramp continuity (largest ΔE00 jump of Π(t) per input step); optimality gap against the lower bounds; runtime median in the bench job, never pass/fail.

Baselines: B0 is today's two-step (`reducePalette` then `optimizeColor`, simplicityPenalty 1.0 and 0; `app/src/lib/onestep/b0.ts`); B1 is one-step without gamut mapping.

Declared trade: ΔE00 to the original may rise against B1 while the hue error falls; reported as it comes out.

Real models: only the bundled painted cube, scored once at the end. No local or third-party test sets (Maia's rule).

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

Hull excess (colours inside the hull, min ΔE00 to a candidate; area-weighted mean / P95 over cases): class 1 8.6 / 13.0 (93% of area inside), class 3 7.5 / 11.3 (41% inside), class 4 5.0 / 6.7 (28%), class 5 6.7 / 9.8 (47%), class 6 9.6 / 13.8 (86%). Class 2: 0% inside. The convex hull is far larger than the set of printable colours: "inside the hull" does not mean "reachable".

Neutral-jump bound (CIELAB hue planes, epsilon 0.001, L 0..100 step 1, hue step 5): 3.9 ΔE00 at L 0 to 5 (hue 265), 1.5 at L 15, 0.0 for L 19 to 92, 0.12 at L 93, 0.6 at L 95, 1.4 at L 100 (hue 135). Above the 1.3 figure only for neutral targets darker than about L 15 or lighter than the white filament. Inside the printable neutral range the map has no jump. Open for the lead: accept, smooth (blend the hue plane toward the axis below a chroma), or change the neutral rule. CAM16-UCS planes are not yet measured (step 2).

B0 on seed A (P95, ΔH'00, CAM16 hue error, wasted slots and ramp jumps are in `b0-seedA.md`). reducePalette returns fewer than N colours when the case has fewer (palette size column). Unique colours per noise texture: 5506 to 8615.

B0 (simplicityPenalty 1.0 / 0) mean ΔE00 to the original, per class and N (reach floor in the last column):

| class                | N=4           | N=8           | N=16          | N=24          | floor |
| -------------------- | ------------- | ------------- | ------------- | ------------- | ----- |
| 1 in-gamut flats     | 9.77 / 9.77   | 8.72 / 8.70   | 8.65 / 8.64   | 8.65 / 8.64   | 8.64  |
| 2 out-of-gamut vivid | 13.08 / 12.86 | 12.57 / 12.39 | 12.55 / 12.38 | 12.55 / 12.38 | 12.38 |
| 3 neutrals/pastels   | 8.44 / 8.62   | 7.97 / 7.97   | 7.85 / 7.79   | 7.85 / 7.79   | 7.79  |
| 4 Lambert ramps      | 9.94 / 9.91   | 9.79 / 9.76   | 9.84 / 9.79   | 9.80 / 9.75   | 9.69  |
| 5 edge blends        | 8.17 / 8.03   | 8.16 / 8.02   | 8.16 / 8.02   | 8.16 / 8.02   | 8.02  |
| 6 noise textures     | 10.70 / 10.69 | 10.39 / 10.37 | 10.14 / 10.06 | 10.05 / 9.95  | 9.48  |
