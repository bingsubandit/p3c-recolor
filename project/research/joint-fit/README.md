# Joint refit: walls + top-down translucency wedge (Dec 3 2026)

Research only. The app is unchanged. New optics: `model_joint.json`, in the same format as `app/src/assets/model_cone.json`. Scripts are in `scripts/` and raw outputs in `results/`. The scripts import `photofit_cone`, `mc2c` and `black_patch` from `reference/mc/`: run them at commit 68a8b26e, the last with those files.

## Verdict

- **The wedge breaks the μt/albedo degeneracy, and the joint model predicts held-out walls better.** Under 4-fold CV on the 32 wall swatches (same folds as before), the held-out median ΔE76 drops from 8.4 to 6.3 and the mean from 9.5 to 7.2. 25 of 32 items improve. Fold-to-fold spread of the fitted μt falls from sd(log μt) 0.36 to 0.14.
- **The wedge fit is much better** (photo 1, median tile ΔE00 4.7 → 3.1). Photos 2 and 3 were not fitted and also improve (5.4 → 3.7 and 8.0 → 6.5).
- **The check-print median does not move.** Shipped vs joint is 3.9 vs 3.9 (app kernel at 400k photons) and 4.0 vs 4.0 (exact kernel). The mean improves from 5.0 to 4.2, and the worst case from 12.4 to 8.1. The "3.6" on record was a lucky Monte Carlo draw: the bake used 20k photons, and the same model scores 3.6–4.1 depending on the seed.
- **Magenta and yellow:** yellow becomes much more translucent, as expected. Magenta is _not_ too translucent. That earlier conclusion came from comparing model ΔE76 against measured ΔE00 (details below).
- **Black in colours:** without the patch, black-in-CMY error falls a lot (K-in-colour median ΔE00 10.7 → 7.3), but the misfit remains. The patch is still needed for C+K and M+K. Neither forward scattering nor a sub-layer film geometry removes it (see the black-patch section below).
- **Ship?** It is worth shipping as a better-constrained model (CV, wedge, tops, mean and worst case on the check print). It does not beat the check-print median. See "What to ship" for the conditions.

## Method

- **Forward models** (`scripts/kern.py`):
  - **Wall kernel `wallp`:** same geometry as `mc2c/mc3c` (sub-layer stack, 1.2 mm wall, back mirror Rb, Ri 0.6, 19.47° camera cone, optional Henyey–Greenstein g). Boundaries are handled exactly: the photon moves to the surface, then reflects.
  - **Top-down tile kernel `top`:** slab t of filament F over a 1.2 mm base. The base is K for y<0 and W for y≥0, over paper (mirror, Rp 0.9). The sample boxes sit 1.7–4.0 mm from the K|W boundary, inside a 12 mm tile, so sideways light crossing between the halves is included.
  - **Estimator:** both kernels use the reciprocal estimator (enter inside the cone, count every escape). It has the same expectation and about 9× less noise.
  - **Lossless test** (albedo 1, Rb 1): `wallp` 1.000, `top` 1.000, forward `wallp` 0.994. The old reflect2c-style kernel (which the shipped μt were fitted with) gives **1.060**: it skips a collision after a reflection. The app kernel mc3c gives 1.019.
  - My fits use the exact kernels, so the bug does not affect any verdict below (patch on/off, g). Albedo in `model_joint.json` is inverted with the exact kernel. With the mc.ts fix it will reproduce the measured pure-filament walls. Under current mc.ts it reproduces them within 0.4–1.4 ΔE00.
- **Wedge data** (`scripts/extract.py`): m2.py boxes and the p30 statistic, converted to linear RGB. Each row is normalised in two points with its bare tile: v' = Kp + (v−vK)/(vW−vK)·(Wp−Kp). Wp and Kp are the model's own predictions for bare W-over-paper and bare K, which keeps the same white-normalised scale as the walls (pure W wall = 0.85).
- **Validation:** with the e4/mctop geometry (slab plus base to 1.2 mm total, mirror Rb) the kernel reproduces the earlier predictions: C 40/24/17/11, M 65/45/33/21, Y 54/34/23/13, W 31/19/13/8.
  - **Those predictions are ΔE76.** The wedge table is ΔE00, so they were never comparable.
- **Fit:** free μt (5×3) and Rb. Albedo is inverted so each pure-filament wall matches its measured colour, as before. The objective is mean wall ΔE76 + λ·mean wedge-tile ΔE76, with λ 1 and 72 tiles from photo 1 including the bare and K rows. The optimiser is the same coordinate search as photofit_cone with finer final steps, started cold from μ=10. Walls-only fits use the identical pipeline.

## Results

### Wall CV (held-out, ΔE76, same 4 folds, seed 3)

| Model                                       | held-out median | held-out mean | train median |
| ------------------------------------------- | --------------- | ------------- | ------------ |
| Earlier res_cone (3 of 4 folds, old kernel) | 7.9             | –             | –            |
| Walls only (this pipeline)                  | 8.4             | 9.5           | 4.7          |
| **Walls + wedge**                           | **6.3**         | **7.2**       | 4.8          |
| Walls + wedge + free g (warm, see below)    | 6.0             | 7.3           | –            |

- **Biggest gains:** M over white core 15.9 → 2.5, C over white core 12.1 → 5.4, C+W 18 → 9.4, M over black core 16.7 → 8.5, W over black core 7.1 → 2.0, K+W 5% 11.3 → 4.9.
- **Biggest loss:** Y 2 walls over black core 15 → 27. Wedge yellow is so translucent that 0.84 mm of wall should show the black core, but on the print it does not. Possible causes: direction-dependent scattering (light crossing layer interfaces vs perimeter interfaces), or the core nub's geometry. Worth one test.

### Wedge (median tile error; photo 1 fitted, photos 2–3 not)

| Model            | p1 ΔE76 / ΔE00 | p2 ΔE00 | p3 ΔE00 |
| ---------------- | -------------- | ------- | ------- |
| Shipped          | 8.9 / 4.7      | 5.4     | 8.0     |
| Walls-only refit | 8.9 / 4.5      | 5.1     | 7.0     |
| **Joint**        | **5.1 / 3.1**  | **3.7** | **6.5** |

Over-black vs over-white contrast (ΔE00) for 0.2/0.4/0.6/0.8/1.2/1.6 mm, photo 1, real geometry:

|     | measured          | shipped         | joint            |
| --- | ----------------- | --------------- | ---------------- |
| C   | 52/36/24/19/5/4   | 36/21/13/8/4/2  | 48/35/26/19/10/6 |
| M   | 42/22/17/12/7/6   | 31/22/17/12/8/4 | 39/26/19/16/11/7 |
| Y   | 55/39/31/23/16/10 | 30/18/12/9/6/3  | 48/34/26/20/14/9 |
| W   | 31/19/12/10/6/4   | 22/14/11/8/5/4  | 22/13/9/7/4/2    |
| K   | 1/4/1/1/1/1       | ≈0              | ≈0               |

- **Magenta** was already right in ΔE00; the "2× too translucent" claim was the ΔE76/ΔE00 mismatch. The joint fit still lowers μt for M (G 9.6 → 3.1), and it now slightly _over_-shoots magenta's contrast at depth.
- **Yellow** moves as expected: μt R/G/B 4.8/6.0/86 → 1.6/2.2/19, so it is far more translucent.
- **Cyan** also had to become about 2× more translucent.
- **White** stays a little too opaque at depth.

μt (1/mm, R/G/B):

|     | shipped      | joint        |
| --- | ------------ | ------------ |
| C   | 2.9/3.0/4.6  | 1.9/1.5/2.2  |
| M   | 1.8/9.6/3.0  | 1.3/3.1/2.2  |
| Y   | 4.8/6.0/86.4 | 1.6/2.2/18.7 |
| K   | 41/77/16     | 21/24/17     |
| W   | 6/10/10      | 7.5/10/16    |
| Rb  | 0.896        | 0.935        |

### μt/albedo degeneracy

| Measure                                                                                            | walls only                                   | walls + wedge                              |
| -------------------------------------------------------------------------------------------------- | -------------------------------------------- | ------------------------------------------ |
| Fold-to-fold sd(log μt), median over 15                                                            | 0.36 (max/min ratio up to 14×, Rb 0.60–0.98) | **0.14** (C, M within ±20 %, Rb 0.95–0.98) |
| Local posterior sd(log μt), albedo re-inverted, 3 Lab-unit noise, at joint optimum: median / worst | 0.14 / 0.26 (Y-blue, K-blue)                 | 0.07 / 0.18                                |
| Same at shipped optimum                                                                            | 0.14 / 0.63 (Y-blue)                         | 0.09 / 0.56                                |

- Locally (Jacobian, `jac2.py`), walls alone are not badly conditioned.
- The degeneracy is global: different subsets of the walls pick very different μt and Rb with similar error. The wedge pins μt directly, which halves the local uncertainty and cuts the fold-to-fold spread about 2.5×.
- In the free-albedo Jacobian (`jac.py`), the near-zero singular values are albedos close to 1 (Y-red, W-red). They are unconstrained by any data and harmless.

### Check print (11 mixes, ΔE00, straight-on photo, paper ×0.9)

| Model            | app kernel, 400k photons, patch on        | patch off                          | exact kernel, patch on |
| ---------------- | ----------------------------------------- | ---------------------------------- | ---------------------- |
| Shipped          | 3.95 / 3.82 (2 seeds), mean 5.0, max 12.4 | median same, Navy 16.0, Forest 5.9 | 3.98                   |
| Walls-only refit | 5.7 (100k)                                | 5.7                                | 5.4                    |
| **Joint**        | **3.93**, mean 4.2, max 8.1               | median same, Navy 11.6, Forest 5.6 | 4.03                   |

- **Joint vs shipped, per item:** Pink 7.6 → 3.9, Navy 12.4 → 6.5, Peach 5.5 → 3.7, Purple 4.0 → 2.3. Orange 4.3 → 5.0, Olive 2.9 → 4.5 and Brown 1.3 → 2.2 get worse.
- **CV fold models on the check print:** joint 3.5–4.4 vs walls-only 4.0–9.3. The joint model is more stable.

### Black patch, forward scattering, film geometry

Patch = k_eff = min(1, max(k, 5%)·3) for K in coloured mixes.

**Raw physics (no patch), ΔE00:**

|               | Y+K 20/33/50  | C+K 20/50 | M+K 20/50 | C+K 5 / M+K 5 | Navy / Forest |
| ------------- | ------------- | --------- | --------- | ------------- | ------------- |
| Shipped       | 10.7/10.8/8.6 | 14.5/11.9 | 8.8/10.5  | 19.1/11.4     | 16.0/5.9      |
| Joint         | 6.5/5.8/3.9   | 8.1/7.3   | 7.7/9.6   | 14.4/11.1     | 11.6/5.6      |
| Joint + patch | 11.1/1.3/2.3  | 2.7/2.7   | 3.4/5.5   | 7.9/4.6       | 6.5/8.1       |

**Remaining misfit without the patch:** predictions are 4–10 L* too light and too chromatic, especially blue for C+K and M+K (C+K 20%: predicted b −12, measured −3). Measured K-in-colour mixes are near-neutral and dark. K+W fits (median ΔE00 2.7), so the extra darkening is specific to K with C, M or Y.

**Physical changes tested:**

- **Wedge-constrained μt/albedo:** about halves the error. Does not remove it.
- **Forward scattering g:** warm-started from the joint optimum, every fold picks g ≈ 0 (≤0.08). Free g is no longer needed once the wedge constrains μt. CV 6.0 vs 6.3 is within optimiser noise (the extra fine iterations, not g). Not selected.
- **Sub-layer film geometry** (the top sub-layer smears over the outer face as a skin, `film.py`):
  - With the highest-slot filament as the skin, K-in-colour drops 6.5 → 4.0, but K+W goes 2.7 → 15–28 (the W skin hides the K) and other mixes 2.7 → 3.7–8.
  - With a K-only skin, K+W goes to 7–16.
  - Rejected: it cannot darken K+C/M/Y without wrecking K+W.
- **Interior/far-wall light:** not re-run. The earlier self-consistent cavity fit and the interior print both rejected it. With the joint μt, 1.2 mm walls of every mix containing K are optically thick, so the interior cannot matter.

**Patch on/off, chosen by CV on the training walls only** (`cvpatch.py`; the patch is applied on top of fold models fitted without it):

- Joint, held-out Y+K: median ΔE76 9.3 without vs 12.6 with the patch.
- Joint, all held-out walls: median 6.3 → 5.5, mean 7.2 → 7.4.
- **By the training-CV rule, the patch is not supported for black-in-yellow.**
- The only evidence for it with C and M comes from the C+K/M+K photo (IMG_2768) and Navy. The patch was originally fitted on that photo (so it is not held-out for this question), and Navy is on the check print, which I have looked at many times.

**What would identify the cause:**

1. **One controlled photo** (RAW or a grey card) with K+W, Y+K, C+K and M+K 5/20/50 % side by side. The C+K/M+K values come from a different photo, flagged "absolute L biased low", so part of the gap may be photo processing.
2. **A top-down wedge of K-in-colour slabs** (e.g. Y+K and C+K 20 % at 0.2–0.8 mm over black/white). It separates bulk absorption of the mix from a surface film.
3. **A microscope or cross-section** of a C+K wall, to see whether K sub-layers spread across the face.
4. **C+K/M+K in the training set**, so patch on/off and BOOST can be chosen by CV instead of on these photos.

## Held-out hygiene (Maia's rule)

- **Joint vs walls-only** was decided by wall CV only.
- **λ = 1** was the pre-set protocol. I also ran λ = 0.5 (`results/eval_joint_lam05.json`) and looked at its check-print score (4.25 app kernel, 100k photons; 3.76 exact kernel) before writing the JSON.
- **So the check print is not clean held-out** for the λ choice or for the decision to write `model_joint.json`. I scored it repeatedly while working, including the fold models, the patch boost scan (`boost.py`) and the film tests.
- **C+K/M+K** were used to fit the original patch, so they are not held-out for patch questions.
- **The wedge photos 2–3** were never fitted and are clean.
- **The Prusa holdout and the TK print** were not used or scored.

## What to ship

`model_joint.json` (λ 1, g 0, patch unchanged) is ready to bake. Ship it if a better-constrained model with clearly better tops and translucency, the same check-print median and a better mean and worst case is wanted. Bake it after the mc.ts collision fix, since its albedo assumes exact boundaries.

Keep the existing patch behaviour (blackInColors off by default) until item 1 or 2 above decides it; the training-CV answer is "patch off" for Y+K. If the requirement is strictly "beat 3.6 on the check print", it does not: neither model reliably beats 3.8–3.9 once Monte Carlo noise is removed.
