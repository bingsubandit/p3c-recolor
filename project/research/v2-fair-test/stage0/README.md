# Stage 0 of the v2 fair test (2026-12-11)

Data preparation and checks of `project/research/v2-fair-test-plan.md`, section 6, stage 0. No fit. No locked set (Prusa holdout, calibration check print, translucent black prints including the TK wedge) and no plate A' set N frame was read. Only reference windows (K and W pins, bare halves, W nubs) and paper enter the T-b and paper checks; sample windows appear only in the manifest and the P3 effect. Script: `app/sims/fair_stage0.sim.ts` (about 10 s; `V2_DNG=<path of APC_0039.dng> npx vitest run -c sims/vitest.sims.config.ts sims/fair_stage0.sim.ts` in `app/`). Files here: `manifest.json` (every window of every fold, stored and P3-corrected linear values, per-fold hash), `sources_sha256.json`, `p3_effect.json`, `kernel_black_surface.json`, `tb_survival.json`, `paper.json`, `summary_counts.json`.

## Folds as assembled (scored windows, references)

| fold | scored                     | references               | photos                     |
| ---- | -------------------------- | ------------------------ | -------------------------- |
| P1r1 | 11                         | K wall r1_4, W nub r1_5  | IMG_2751                   |
| P1r2 | 12                         | W nub r2_13              | IMG_2751                   |
| P1r3 | 12                         | W nub r3_13              | IMG_2751                   |
| WDG  | 60 tiles (180 tile-photos) | 10 bare halves per photo | IMG_2785 to 2787           |
| V1   | 48 (24 skins, 24 tiles)    | 18 pin and bare windows  | APC_0046 (F), APC_0043 (T) |
| V2   | 18                         | 6 bare halves            | APC_0039 (T)               |

Total 161, as in the plan. Seven photos (the plan says 8; P1 one, wedge three, V1 two, V2 one). V1 and V2 are RAW readings from `measured-V1.json` and `measured-V2.json` (stored, not re-read; the RAW decode has no P3 step). The JPEG sets (IMG_2751, IMG_2785 to 2787) are not in the repo, so a pixel re-read is impossible; as the plan says, the correction is the P3-to-sRGB matrix on the stored linear medians (P1: `samples.json`; wedge: `wedge_lin.json`, p30 statistic).

## P3 effect (dE00 of stored versus corrected, sample windows)

| fold   | raw median / p90 | scored footing median / p90 |
| ------ | ---------------- | --------------------------- |
| P1r1   | 2.71 / 3.15      | 2.82 / 3.75                 |
| P1r2   | 0.51 / 1.58      | 0.93 / 1.82                 |
| P1r3   | 2.95 / 3.29      | **3.41** / 4.12             |
| WDG    | 1.50 / 2.86      | 1.48 / 2.89                 |
| V1, V2 | 0 (RAW)          | 0 (RAW)                     |

Scored footing = the section-2 normalisation (one-point 0.85 y / y_W for P1, two-point with the row's bare K and W for the wedge, then dE00). P1r3 exceeds the 3 dE00 stop level in the scored footing. It is the known effect, not an anomaly: row 3 is all chromatic mixes, and `robustness-pixelfree-data/p3_effect.txt` gives 2.94 median raw for chroma above 20. Reported to the lead as a stop-condition hit.

## Kernel black prediction at albedo 0

The kernel has no external surface term. K albedo 0 gives 9e-25, 4e-28, 4e-20 (R, G, B) for the bare K half, and exactly 0 for a 1.2 mm K slab (adding-doubling and 200k-photon Monte Carlo), at n = 1.46 (ri 0.5711, as the plan) and n = 1.50 (ri 0.5963). Reason: photons start inside the face with no entry loss and only the internal reflectance ri acts (`ad.ts` header). The shipped K albedo gives 0.023, 0.024, 0.027 for the bare half. Surface Fresnel term of the plan, computed here: n 1.46: 0.0350 at 0 and 20 degrees, 0.0447 at 45, 0.0825 at 60 (n 1.50: 0.0400, 0.0403, 0.0502, 0.0892); hemispherical average 0.0859. So the case "R_K = 0, implied flare = the K reading" of plan section 3 holds, and `photometric.ts` line 25 ("the kernel already contains the surface reflection") is wrong. T-b as planned needs the Fresnel term added by hand, and because the kernel has no entry loss it is additive on every window, not on K only.

## T-b stage-0 survival test (reference windows only)

Implied flare e = (rho R_W - s) / (1 - rho), rho = K/W ratio (luminance), R_W = 0.85, s = Fresnel at the view angle; in percent of white, median over the photo's K/W pairs, range in brackets. Rule as coded before the run: "negative beyond noise" = the largest pair value is below 0; noise = the pair spread within the photo; band 0.2 to 3 %.

| photo                                   | pairs | rho   | e at s 0.035 (normal view) | verdict                | e at 45 degrees |
| --------------------------------------- | ----- | ----- | -------------------------- | ---------------------- | --------------- |
| IMG_2751 (P1, JPEG; K is a cavity wall) | 3     | 0.024 | -1.73 [-1.95, -1.51]       | negative beyond noise  | -2.90           |
| IMG_2785 (WDG p1, JPEG)                 | 5     | 0.039 | -0.26 [-0.80, 0.35]        | negative within spread | -1.45           |
| IMG_2786 (WDG p2, JPEG)                 | 5     | 0.020 | -2.16 [-2.29, 1.06]        | negative within spread | -3.32           |
| IMG_2787 (WDG p3, JPEG)                 | 5     | 0.023 | -1.84 [-2.91, -1.47]       | negative beyond noise  | -3.01           |
| APC_0046 (V1 F, RAW)                    | 8     | 0.050 | +0.89 [0.11, 1.70]         | in band                | -0.31           |
| APC_0043 (V1 T, RAW)                    | 4     | 0.041 | +0.03 [-0.43, 1.18]        | below 0.2 %            | -1.17           |
| APC_0039 (V2 T, RAW)                    | 3     | 0.047 | +0.59 [-0.18, 2.23]        | in band                | -0.61           |

Verdict: by the rule as coded, T-b's assumption is FALSIFIED (negative beyond noise in 2 photos, P1 and WDG p3, more than the allowed 1). Caveats the lead should weigh: (1) both are phone JPEG sets (tone curve, shadow crush, p30 statistic); all three RAW photos pass at normal view (0.03 to 0.89 %) and all fail or barely pass at 45 degrees. (2) The pair spread understates the noise. The K/W ratio of the second V1 frames differs from the primary frames (F: 0.0288 for APC_0045 against 0.0496 for APC_0046; T: 0.0486 for APC_0044 against 0.0414 for APC_0043; median pair difference 0.020 and 0.013), which is 1.5 to 2.4 % of white in e. With that noise no photo is negative beyond noise, and no photo can confirm the Fresnel term either. (3) The test is a lenient one: normal view is the smallest s.

## Paper

Usable paper: V1 F APC_0046 (table plane in front of the piece), V1 T APC_0043, V2 T APC_0039: 8 of 8 cells each, no clipping, within-strip max/min 1.04 to 1.13 (new readings, ledger section "Stage 0 of the v2 fair test"). Wedge p1: 5 JPEG cells stored (spread 0.62 to 0.76 in R, secondary only). Not available: IMG_2751 (photo not in repo), wedge p2 and p3 (no cells stored, photos not in repo). The paper is on the table plane; the V1 F wall ratio to paper is not a W-top ratio. APC_0039 exists only in a scratch copy of this session (sha256 in the ledger); it is not in git.

W top over paper (luminance, RAW unless marked), 18 RAW values: median 0.950, range 0.914 to 1.007. By source: plate A' D10 to D12 W pin tops 0.914 to 0.991 (median 0.939); coupon A W block overhead 0.967, 0.982; V1 T bare W halves over the below strip 0.942 to 1.007, V2 T 0.939 to 0.968 (the above strips give 0.78 to 0.86: the paper gradient across a frame is 8 to 18 %). Wedge p1 (JPEG p30): 0.789 to 1.047 (median 0.917). Shipped optics predict a bare W half of luminance 0.837 (RGB 0.827, 0.839, 0.852 at n 1.46), so R_paper implied = 0.837 / 0.950 = 0.88 (0.83 to 0.92 over the range): inside the plausible 0.85 to 0.92 for office paper. This does not contradict the 0.85 anchor and does not test it (the shipped W top is pinned near 0.85 by construction).

## What changes Stage 1

1. T-b needs an explicit additive Fresnel term (the kernel has none); implement it on every window, not only the K reference, or run T-b as "K albedo 0, R_K = 0" and report that case.
2. T-b is marked "assumption falsified" under the plan's rule; the lead should decide whether the noise model (frame-to-frame ratio noise) changes that.
3. P1r3's P3 effect (3.41) is the expected size; the corrected values are in the manifest.
4. Paper is available for 3 RAW photos for the section-5 tests, not for any JPEG fold except wedge p1 (5 cells).
