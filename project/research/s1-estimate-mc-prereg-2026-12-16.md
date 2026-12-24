# S1 pre-declaration: Monte Carlo precision of the estimate route and the kernel switch (Dec 16 2026)

Declared before any run of `app/sims/s1_estimate_mc.sim.ts`. Plan: `stage2-plan-2026-12-16.md` section 3 item 1, row S1, L2 and L8. Synthetic fixtures only. Nothing here reads a measurement, a photo, the Dec 13 card, the holdout or any score. The Prusa fitting set is read only for its filament list (hex, published TD) and for which materials are mixed in which ratios (the `combinations` fields); the `lab` fields are never read.

## 1. What is measured

Pipeline P(kernel, N, s): invert the albedo of every filament of the fixture on `kernel` (per-channel bisection, 14 iterations, seed s + c), then bake each sampled recipe at 90 degrees on the same kernel with seed s (as `modelFromSet` and `bakeTable` do, seed 7 being the shipped one). An entry is the linear RGB of a recipe. Only the 90 degree column is measured (the slope columns are not touched by S1).

- `v1`: `invertChannel` and the v1 kernel at N photons.
- `engine`: per-channel bisection on `engineChannel` of the solo wall, then `engineRgb` of the recipe, both at N photons.
- `engine-planned`: the production pipeline after the switch (inversion planned per filament, bake planned per entry to BAKE_TARGET_DE00 = 1.1 from a 1000-photon pilot).

Fixtures (deterministic; every recipe sample uses a seeded generator, seed 20261216):

- `cmykw`: `BUILTIN_SET` (hex and TD as published).
- `eight`: CMYKW plus Orange #F2811D, Green #2E9E4F, Blue #1F4FBF (no TD).
- `dark`: Black #0D110E (TD 0.3), Charcoal #2B2B2B (TD 0.5), Navy #14213D (TD 1.0), Dark Red #5A0F14 (TD 0.8), White #FFFFFF (TD 5).
- `hightd`: Clear #F4F4F4 (TD 40), Tint Blue #9FC8F0 (TD 12), Tint Red #F0A0A0 (TD 9), Natural #E8E0D0 (TD 7), White #FFFFFF (TD 5).
- `prusa1` to `prusa4`: the four palettes of the Prusa fitting set (the number before " - " in the note), each with its own filaments and its published TD and all its mixes.

Entries per fixture: every solo, plus 40 recipes drawn by the seeded generator from the 5% recipe plan of up to 3 components (cmykw, eight, dark, hightd); all the palette's mixes (prusa1 to prusa4).

Seeds: 8 test seeds (1 to 8) at each of N = 2000, 3000, 4000, 6000 for `v1` and `engine`, and the same 8 for `engine-planned`. References: `v1` and `engine` at N = 200000 with 3 independent seeds (1001, 1002, 1003), disjoint from the test seeds.

Statistics (ΔE00 of linear RGB through `linToLab`, per entry r):

- sd_r: the root of the mean over the 8 seeds of ΔE00(E_s, Ē)^2, times sqrt(8/7), with Ē the mean of the 8 entries in linear RGB.
- bias_r (reported raw and noise-corrected): ΔE00(Ē, ref_r) with ref_r the mean of the 3 reference entries; corrected: sqrt(max(0, raw^2 - sd_r^2/8 - sd_ref,r^2/3)).
- Solo inversion bias, per filament: ΔE00 between the converged solo wall (200000 photons, seed 1001, on the same kernel) at the albedo averaged over the 8 test seeds and at the albedo averaged over the 3 reference seeds. One seed on both sides makes it a common-random-number difference of the albedo effect only.
- Kernel discrepancy D_r = ΔE00(ref_v1,r, ref_engine,r), each reference being the whole pipeline on its own kernel (inversion and bake).

## 2. Tolerance on the kernel discrepancy, declared

Statistic: the median of D_r over all entries pooled, and the median over the entries of each fixture. The statistic is the raw one (it includes the Monte Carlo noise of the two references, which only inflates it).

Tolerance: **1.1 dE00**, for the pooled median and for every fixture's median.

Derivation. After the switch every table entry carries a Monte Carlo noise of sd 1.1 (`BAKE_TARGET_DE00`, itself the cost-matched form of `MC_TARGET_DE00` = 1.3/3 = 0.43; `photonBudget.ts`). A change of the predicted entry that is no larger than the noise the entry is allowed anyway is a precision change in the sense of L2. It is also inside T/3 = 1.67, the MC_SHARE bound at the release target T = 5 (a nuisance of at most T/3 inflates an error of T by at most 5.4%), so 1.1 is the stricter of the two. A per-fixture condition stops a dark or translucent fixture from hiding behind the pooled median.

Decision rule:

- Both conditions met: the change is a precision change (N, L2). Proceed to the switch.
- Either exceeded: it is a model change (L2). STOP after measuring, report the table and D_r, do not switch.

## 3. Acceptance after the switch (S1 row)

- (a) Fixed-seed predictions are bit-identical for workers = 1, 3 and 7 (the photons of every entry depend on the entry only).
- (b) Median entry sd of `engine-planned` at most 1.1, pooled and per fixture, and the solo inversion bias at most 1.1 (pooled median; the maximum is reported).
- (c) The kernel discrepancy against the tolerance above.
- (d) Cold bake time of the built-in CMYKW table on 2 and 4 cores, in its two parts (the serial inversion and the parallel bake). The usability limit stated in the repo is the 90 s wall target of `DEFAULT_PHOTONS_RULE.targetWallSeconds` and `photonsForTime`. A bake above it on 2 cores is a stop condition for the lead.

Slope columns (60, 30, 10 degrees) stay on the v1 kernel. Their photons become a fixed 4000 (`PREBAKED_PHOTONS`, which the shipped table already used), so that no entry depends on the device.
