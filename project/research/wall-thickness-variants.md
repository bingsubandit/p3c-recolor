# Wall-thickness variants for the v3 calibration unit

_P3C Recolor research note, 2026-12-03. Synthetic data only. No real photo was used to choose or tune anything. No repo files changed. Scripts, Jacobians and logs are in `research/wall-thickness-variants-scripts/` (§9)._

Question (Maia): today each recipe is seen on its vertical faces only as a 0.42 mm skin over K and W cores (side by side), a 3-loop wall over the cavity, a 45° roof and a 1 mm flat top. Solo C, M, Y and W also get the top-down wedge (0.2–1.6 mm). Should the unit carry other wall thicknesses? The candidates are:

- thinner: 2-loop (0.84 mm) skins, a 1-loop wall over the cavity;
- thicker (added Dec 3): 3-loop (1.26 mm) and 2.5 mm skins, 4- and 6-loop walls, a solid section;
- a separate transparent add-on plate (added Dec 3).

---

## 0. Verdict

1. **Main plate: add no thickness variant.**
   - **Normal filaments (opaque, or translucent like today's C/M/Y):** every candidate section lowers the linearised prediction sd by 8–22%. Re-photographing the features already on the plate (same number of extra observations) lowers it by 7–14%. So almost all of the gain is just more data. The thickness itself adds 0–3 percentage points:
     - 2-loop skins: −16%, against −14% for repeating the 0.42 mm skins.
     - 1-loop wall: −8%, against −7% for repeating the 3-loop wall.
   - The nonlinear fits agree (GitHub reruns, 3 truths per set, §10): mean held-out median ΔE00 on S was 1.90 for the current unit, 1.81 with 2-loop skins, 1.80 for the repeat control and 1.78 with a 1-loop wall. All differences are inside the truth-to-truth spread (0.15–0.9 within a design).
   - Each 4 mm section costs about **+0.45–0.8 h and +6–14 g** on a 1.7 h, 42 g plate.
   - The only thickness-specific signal is for **black-in-colour dispersal**: 2-loop skins raise λ(hC) from 628 to 1180, against 772 for the repeat control. If a later fit leaves hC open, 2-loop skins are the variant to add (+0.47 h, +14 g).
2. **Very clear filaments (μt ≲ 1/mm, e.g. SUNLU translucent black at μt ≈ 0.43/mm): this is where thickness matters, and it belongs on an optional add-on plate.**
   - For a very clear, absorbing channel, a 0.42 mm skin alone cannot separate extinction from albedo:
     - very clear C, red channel: posterior correlation 0.98, sd(log μt) 0.51;
     - one side-on feature at ≥ 2.5 mm brings that to 0.06–0.07.
   - **Contrast saturation.** The K-vs-W hiding contrast reaches ΔE00 < 2 at:
     - 2.4–3.6 mm for normal C, M and W;
     - **6.0 mm for the translucent black**;
     - more than 10 mm for very clear C, M and Y.
   - What helps the clear black most is **mixes with it**, not a thickness series of the solo:
     - K+W targets: prediction sd 1.13 → 0.68 with clear mixes on the V0 geometry, and → 0.51 with the full add-on;
     - a solo thickness series alone gives −5%, and a thick wedge alone −2%.
   - **Recommended add-on.** The 6 clear mixes and the clear solo, each with:

     - the current unit's geometry;
     - a 2.5 mm skin pair;
     - a solid section;
     - plus a thick top-down wedge of the clear filament (0.4–10 mm).

     Size: 7 units, 21 mm tall, plus the wedge. Cost: about **1.6 h and 38 g**. Gain: **−23% predictive sd overall and −48% on K+W**, against −22% / −29% for putting 2.5 mm skins + solid on every main-plate unit. The main-plate route would cost every user +1.2 h and +27 g.
3. **Thickness series per mix vs a solo-only series plus mixing physics.** If the mixing physics is right, a solo-only series is enough: mixing physics carries thickness information from solos to mixes. Per extra observation, the per-mix series buys no more than repeats do. The case for a per-mix series is structural: it tests whether the mix model is right. The TK blind test says that is where the real errors are (lateral transport, blue "mist" scattering), so the per-mix series belongs on the add-on, for the clear filament only.
4. **Detection without the tick box.** The main plate pins μt of a clear filament well: sd(log μt) about 0.08 from the 0.42 mm skins plus the wedge. The fit can therefore flag it. Suggest the add-on when the fitted **μt < 1/mm in at least two channels** (TD > 14 mm), confirmed by the wedge's 1.6 mm tile still showing **K/W ΔE00 > 12**. Posterior sd is _not_ a usable trigger: a solid TK part predicts at sd 1.6 Lab, the same as C.
5. **Original vs reworked unit.** My model gives the reworked unit (commit 3261a49) the same information as the study's original unit, so it does not reproduce the app's 3.5× loss. That is by construction, see §6. The numbers in this note apply to both units.

---

## 1. Method

### Kernel

- `kern.py` is a copy of `tools/kernel_ref.py`, so it has the fixed reflection handling (restart from the exit facet, collision test kept after a fold). It has the backing chain wall → cavity → far wall → escape, homogenised infill, and lambert terminators.
- Two changes in my copy:
  - an exact fast path for 90° faces;
  - a **cavity transfer** parameter `cavT`, the chance of crossing the gap. It is the planar-cavity side loss. Base 0.9, prior sd 0.08. It takes the slot of the old Rb.
- The Woodcock majorant is 20/mm instead of 60. A check at 80k photons on five walls, roofs and tops agreed within 1% (`mutest.py`).

### Model

- `mdl_study.py` is the design study's 47-parameter layout: μt and albedo per filament and channel, _g_, Ri, cavT, dK, dC, hW, hC, and sheen per orientation.
- The camera tone curve is treated as known (RAW or the ladder). The study showed that a free γ dominates every design equally, so it is held out of this comparison.

### Filament sets

| Set    | What it is                                                                                                                                                                                                                     |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **S**  | The study base point (shipped joint fit, M μt ×1.6, Y ×0.7), with the opaque old black.                                                                                                                                        |
| **TK** | S with K replaced by the fitted translucent black: μt 0.434 / 0.385 / 0.434 per mm, albedo 0.59 / 0.58 / 0.59 (tk-blind-test). Pins, K cores and the K half of the wedge base are then this clear black, as on the real plate. |
| **TT** | TK plus C, M and Y μt ×0.2 ("very translucent CMY", μt about 0.3–0.6/mm except Y blue).                                                                                                                                        |

### Current unit (generator `calplate_v3_make.py`)

| Part                        | Geometry                                                                        |
| --------------------------- | ------------------------------------------------------------------------------- |
| Side-by-side K\|W cores     | z 1–5, with a 0.42 mm recipe skin each                                          |
| 3-loop face over the cavity | z 5–9                                                                           |
| 45° roof                    | z 9–13                                                                          |
| Flat top                    | 1.0 mm shell                                                                    |
| Pins                        | alternating K/W, with the unit's full profile; these are the F and T references |
| Units                       | 22 (20 recipes)                                                                 |
| Wedge strip                 | C, M, Y, W, plus K when K is the clear filament (plan §2.8)                     |

Forward models:

- skins: a face of depth t over a solid core, 8 − t mm deep, then air;
- walls: n × 0.42 mm, a cavity of 8 − 2d mm, a far wall of the recipe, then air;
- roof: θ 45° over the cavity, ψ 30° (F) and 45° (T);
- top: 1.0 mm over the cavity, then the cores.

### Candidate sections (each on all 20 recipes)

- skin pairs over K/W at 0.84, 1.26 and 2.52 mm;
- walls over the cavity at 1, 4 and 6 loops;
- a solid section (8 mm of recipe).

### Held-out targets

30 recipes, prints of 10 mm parts:

- 8 black-in-colour (K ≤ 20%);
- 3 K+W;
- 3 high-K colour mixes;
- 11 other mixes;
- the 5 solos.

Each recipe is evaluated as:

- walls of 1, 2, 3, 4 and 6 loops over the cavity;
- 2 and 3 loops over 15% infill (homogenised; the WS14 assumption);
- solid;
- thin fins of 0.84 and 1.26 mm;
- a flat top.

Targets are one-point (white) normalised.

### Linearised metric

- Central finite-difference Jacobians with common random numbers: 4000 photons for S, 2500 for TK.
- Posterior = prior + Σ JᵀJ/σ², with σ = 1.2 Lab on walls and 1.5 on roofs, tops and the wedge.
- Reported: RMS of the predictive sd (Lab), and λ, the noncentrality for structural shifts.

### Nonlinear

`sim3.py`, as in the study:

1. Draw a truth: log μt sd 0.35, logit albedo sd 0.3, the rest from the prior.
2. Simulate the photos: 16k photons plus noise.
3. Fit: Levenberg–Marquardt-damped Gauss–Newton with Broyden updates, 7 iterations, residuals re-evaluated by MC each step.
4. Score held-out ΔE00 against the truth with common random numbers, so this is parameter error only.

### Two-parameter thickness study

`sat.py` / `sat_an.py`:

- single-material skins over an opaque-black or white 8 mm core, t = 0.42–10 mm;
- 8–12k photons;
- the Fisher matrix for (log μt, logit albedo) for every single thickness and every pair.

---

## 2. Main-plate variants (linearised predictive sd, Lab)

The "repeat" rows are controls. They re-photograph features the unit already has, and add the same number of observations as one new section.

### Set S (opaque black, normal CMY)

| Variant                     | obs | all         | 1–2 loops | 4 loops | infill | solid | thin fin | black-in-colour | K+W  | λ cavT −0.05 | λ hC 0.3 |
| --------------------------- | --- | ----------- | --------- | ------- | ------ | ----- | -------- | --------------- | ---- | ------------ | -------- |
| **V0 current**              | 148 | **1.02**    | 1.02      | 1.04    | 1.00   | 1.08  | 0.99     | 1.06            | 1.14 | 35           | 628      |
| control: repeat 0.42 skins  | 184 | 0.88 (−14%) | 0.88      | 0.90    | 0.86   | 0.93  | 0.85     | 0.91            | 0.98 | 36           | 772      |
| control: repeat 3-loop wall | 168 | 0.95 (−7%)  | 0.96      | 0.98    | 0.94   | 1.01  | 0.93     | 0.99            | 1.07 | 42           | 774      |
| +2-loop skins K/W           | 184 | 0.86 (−16%) | 0.86      | 0.87    | 0.84   | 0.91  | 0.83     | 0.89            | 0.97 | 36           | **1180** |
| +1-loop wall / cavity       | 168 | 0.93 (−8%)  | 0.92      | 0.95    | 0.93   | 1.00  | 0.91     | 0.96            | 1.04 | 48           | 813      |
| +both                       | 204 | 0.80 (−21%) | 0.79      | 0.82    | 0.79   | 0.86  | 0.78     | 0.83            | 0.91 | 50           | 1339     |
| +3-loop skins               | 184 | 0.83 (−18%) | 0.83      | 0.84    | 0.82   | 0.87  | 0.81     | 0.86            | 0.93 | 36           | 961      |
| +2.5 mm skins               | 184 | 0.85 (−16%) | 0.87      | 0.87    | 0.84   | 0.89  | 0.83     | 0.89            | 0.97 | 37           | 920      |
| +4-loop wall                | 168 | 0.94 (−8%)  | 0.94      | 0.96    | 0.93   | 1.00  | 0.92     | 0.98            | 1.06 | 43           | 762      |
| +6-loop wall                | 168 | 0.93 (−8%)  | 0.93      | 0.95    | 0.92   | 0.98  | 0.91     | 0.98            | 1.05 | 47           | 729      |
| +solid section              | 168 | 0.92 (−10%) | 0.93      | 0.94    | 0.91   | 0.96  | 0.89     | 0.96            | 1.04 | 36           | 723      |
| +2.5 mm skins +solid        | 204 | 0.80 (−22%) | 0.81      | 0.81    | 0.78   | 0.83  | 0.77     | 0.83            | 0.92 | 38           | 1008     |

### Set TK (clear black)

| Variant                     | obs | all         | 1–2 loops | 4 loops | infill | solid | thin fin | black-in-colour | K+W  | λ cavT | λ hC |
| --------------------------- | --- | ----------- | --------- | ------- | ------ | ----- | -------- | --------------- | ---- | ------ | ---- |
| **V0 current**              | 160 | **1.11**    | 0.93      | 1.10    | 1.17   | 1.17  | 1.22     | 1.11            | 1.13 | 67     | 768  |
| control: repeat 0.42 skins  | 200 | 0.96 (−14%) | 0.80      | 0.95    | 1.01   | 1.02  | 1.04     | 0.97            | 0.96 | 70     | 1089 |
| control: repeat 3-loop wall | 180 | 1.04 (−6%)  | 0.88      | 1.03    | 1.10   | 1.11  | 1.15     | 1.05            | 1.05 | 84     | 818  |
| +2-loop skins               | 200 | 0.93 (−16%) | 0.80      | 0.93    | 0.98   | 0.98  | 1.01     | 0.94            | 0.96 | 70     | 1104 |
| +1-loop wall                | 180 | 1.04 (−6%)  | 0.86      | 1.03    | 1.10   | 1.11  | 1.15     | 1.04            | 1.06 | 95     | 916  |
| +both                       | 220 | 0.89 (−20%) | 0.75      | 0.88    | 0.94   | 0.94  | 0.96     | 0.89            | 0.92 | 99     | 1246 |
| +3-loop skins               | 200 | 0.91 (−18%) | 0.79      | 0.91    | 0.94   | 0.95  | 0.99     | 0.92            | 0.86 | 70     | 1034 |
| +2.5 mm skins               | 200 | 0.91 (−18%) | 0.79      | 0.90    | 0.95   | 0.94  | 0.99     | 0.92            | 0.89 | 71     | 1032 |
| +6-loop wall                | 180 | 1.00 (−10%) | 0.85      | 0.99    | 1.05   | 1.05  | 1.11     | 1.01            | 1.00 | 89     | 987  |
| +solid section              | 180 | 1.01 (−9%)  | 0.86      | 1.01    | 1.05   | 1.05  | 1.11     | 1.03            | 0.96 | 70     | 855  |
| +2.5 mm skins +solid        | 220 | 0.86 (−22%) | 0.75      | 0.86    | 0.89   | 0.89  | 0.94     | 0.88            | 0.80 | 73     | 1106 |

Reading:

- **The thickness is nearly fungible with more photos.** Under the model, the plate already sees each recipe at several effective depths: the 0.42 mm skin over K and over W, a 1.26 mm wall over a cavity, the roof, and the 1 mm top. The wedge adds 0.2–1.6 mm for the solos.
- **The 1-loop wall** is the best probe of the cavity / interior term (λ cavT 35 → 48 in S, 67 → 95 in TK). It is still only about 1.4× a repeat, and the interior shifts predictions by < 1 Lab for these sets.
- **Thick features (2.5 mm, solid)** help translucent-black K+W targets more than the thin ones: 1.13 → 0.89 / 0.96 against 0.96 for the repeat control. For S they add nothing specific.
- **Absolute level.** All predictive sds are about 1 Lab (about 0.6 ΔE00). With the tone curve known, the plate's statistical uncertainty is already below the structural and camera errors seen in real data (tk-blind-test: 4–10 ΔE00).

### Nonlinear check

**Update Dec 3: 3 truths per design were run on GitHub (§10).** The table below is the original single-truth local run (truth 1, with the category breakdown); the three-truth summary is in §10 and supersedes its "noisy" caveat. Held-out ΔE00 median / p90, truth 1, local:

| Set | Design                      | all             | 1–2 loops | 4–6 loops | infill | solid | thin fin | black-in-colour | K+W  |
| --- | --------------------------- | --------------- | --------- | --------- | ------ | ----- | -------- | --------------- | ---- |
| S   | uncalibrated                | 6.60 / 9.21     | 6.04      | 6.82      | 6.79   | 6.56  | 6.38     | 6.86            | 8.39 |
| S   | **V0**                      | **1.96 / 4.71** | 2.10      | 1.81      | 1.64   | 1.73  | 2.17     | 2.20            | 4.00 |
| S   | +2-loop skins               | 2.01 / 5.29     | 1.86      | 1.98      | 1.97   | 2.07  | 2.48     | 2.57            | 4.91 |
| TK  | uncalibrated                | 5.09 / 9.60     | 4.01      | 4.90      | 5.38   | 5.37  | 5.73     | 3.84            | 9.92 |
| TK  | **V0**                      | **1.74 / 3.52** | 1.58      | 1.52      | 1.86   | 1.83  | 2.26     | 1.48            | 2.11 |
| TK  | +2.5 mm skins +solid (main) | 3.06 / 5.57     | 2.57      | 2.93      | 3.52   | 3.34  | 3.69     | 2.81            | 3.60 |
| TK  | add-on D (full)             | 2.13 / 4.00     | 2.04      | 2.06      | 2.29   | 2.23  | 2.29     | 1.99            | 2.48 |

- With one truth, the medians are noisy by ±0.3–0.5 (study §3.4). The 3-truth reruns confirm it (§10): per-truth medians of one design range up to 1.9 ΔE00.
- None of the richer designs beat V0 here. The two thick-feature designs ended at the same χ²/obs as V0 (about 1.5, not fully converged), but with larger errors in _g_ (*g*_C −0.4 to −0.5, *g*_K −0.45).
- Thick, translucent features are the most nonlinear observations. With a 7-iteration Broyden fit started from the base-point Jacobian, they **add valleys faster than they add information**.
- Practical consequence: if thick or clear features are added anywhere, the app's fit (WS7) needs re-linearisation (fresh MC Jacobians) and more iterations for them. Otherwise they can hurt.
- This does not overturn the linear ranking. It does mean the linear gains of 15–25% are **not** realised by the current fit design.

---

## 3. Hiding contrast: when the backing stops showing

ΔE00 between a skin of thickness t over an opaque black core and over a white core. The core is 8 mm, then air. Face 90°, ψ 15°. The MC floor is about 0.5–1.

| Set | Filament                    | 0.42         | 0.84         | 1.26         | 1.68      | 2.52         | 3.36         | 5.0           | 7.0             | 10.0            | **t at ΔE < 2**     | t at ΔE < 1 |
| --- | --------------------------- | ------------ | ------------ | ------------ | --------- | ------------ | ------------ | ------------- | --------------- | --------------- | ------------------- | ----------- |
| S   | C                           | 36           | 21           | 12           | 7.5       | 3.8          | 2.2          | 1.2           | 0.6             | 0.3             | **3.6 mm**          | 5.5         |
| S   | M                           | 22           | 12           | 7.8          | 4.8       | 1.7          | 0.4          |               |                 |                 | **2.4**             | 2.8         |
| S   | W                           | 15           | 8.4          | 5.6          | 4.0       | 2.3          | 1.7          | 0.4           |                 |                 | **2.9**             | 4.0         |
| S   | Y                           | 48           | 35           | 27           | 23        | 17           | 15           | 12            | 9.6             | 7.4             | **> 10** (see note) | > 10        |
| S   | opaque K                    | 1.5          | 1.0          |              |           |              |              |               |                 |                 | **< 0.42**          |             |
| S   | K10W90 / C80K20             | 2.5 / 3.9    | 2.0 / 0.8    |              |           |              |              |               |                 |                 | 0.8 / 0.6           |             |
| S   | C25M25Y50 / M40Y10W50       | 29 / 19      | 15 / 9.9     | 8.2 / 5.6    | 5.3 / 3.2 | 1.8 / 0.9    |              |               |                 |                 | 2.4 / 2.0           |             |
| TK  | **clear K**                 | 57           | 42           | 32           | 23        | 15           | 8.0          | 3.2           | 1.2             | 0.6             | **6.0 mm**          | 7.8         |
| TK  | K10W90 / K50W50             | 15 / 22      | 8.5 / 11     | 4.6 / 5.7    | 2.8 / 1.8 | 1.0 / 1.3    |              |               |                 |                 | 2.0 / 1.6           |             |
| TK  | C80K20 / C50K50             | 40 / 45      | 24 / 29      | 14 / 19      | 8.2 / 12  | 2.9 / 3.9    | 1.1 / 2.0    |               |                 |                 | 2.8 / **5.6**       |             |
| TT  | C / M / Y                   | 61 / 49 / 69 | 53 / 36 / 61 | 46 / 29 / 55 |           | 32 / 19 / 44 | 27 / 15 / 39 | 16 / 10 / 32  | 10 / 6.0 / 25   | 5.3 / 2.7 / 20  | **> 10**            | > 10        |
| TT  | C80K20 / C50K50 / C25M25Y50 | 60 / 60 / 62 |              |              |           | 27 / 19 / 24 |              | 11 / 5.5 / 12 | 4.9 / 3.3 / 5.3 | 1.3 / 2.2 / 2.1 | 9 / > 10 / > 10     |             |

- **Note on S yellow.** In this base model, Y's red and green channels are almost lossless scatterers (albedo about 1, μt 1.6–2.3/mm), so the core never fully hides. That is a property of the base point (Y ×0.7 nudge). Whether real Y does this is exactly what the wedge measures.
- **The 3-loop wall (1.26 mm) hides the backing** (ΔE < 2) only for opaque black and black-heavy mixes. For C, M and W, the backing still shows at 1.26 mm (ΔE 6–12) and stops showing at 2.4–3.6 mm.
- **4–6-loop walls (1.7–2.5 mm)** are about where normal C, M and W saturate. Thicker real walls and solid parts of normal filaments are therefore predicted from features that already reach saturation or nearly do (the 1.6 mm wedge tile, the cavity wall).
- **The clear black** needs 6 mm to hide. At the thickest main-plate feature (the 1.6 mm wedge tile) it still shows K/W ΔE00 14.6 top-down. Very clear C, M and Y show 5–20 even at 10 mm. For these filaments, solid parts and 4+ loop walls are extrapolations from the main plate.

## 4. Which thickness, or pair, best separates extinction from scattering

This is the per-channel Fisher analysis for one material, with observations over a K and a W core at each thickness (σ 1.2 L-units, priors sd 0.7 on log μt and 1.5 on logit albedo). Entries are sd(log μt) / sd(logit albedo) / their correlation.

| Material (μt /mm, albedo)                      | 0.42 alone              | 0.42 twice (control) | Best single       | Best pair                                                          |
| ---------------------------------------------- | ----------------------- | -------------------- | ----------------- | ------------------------------------------------------------------ |
| Opaque black R (21, 0.27)                      | 0.51 / 0.35 / +0.95     | 0.43 / 0.29          | 0.84              | (0.84, 1.26): 0.34 / 0.26. Saturated: anything ≥ 0.84 is the same. |
| Normal C red (1.9, 0.46): near-opaque absorber | 0.09 / 0.19 / +0.83     | 0.06 / 0.14          | 0.84: 0.10 / 0.09 | **(0.42, ≥ 1.7)**: 0.05 / 0.06 / +0.2                              |
| Normal M green (5.0, 0.55)                     | 0.33 / 0.15 / +0.80     | 0.25 / 0.11          | 2.52: 0.20 / 0.05 | **(0.84, 2.52)**: 0.09 / 0.05                                      |
| Normal C blue (2.2, 0.994): scattering channel | 0.10 / 0.75             | 0.07 / 0.57          | 2.52: 0.07 / 0.16 | **(2.52, 3.36)**: 0.06 / 0.08                                      |
| **Clear black TK (0.43, 0.59)**                | 0.08 / 0.12 / +0.14     | 0.05 / 0.09          | 3.36: 0.07 / 0.05 | **(1.26, 3.36)**: 0.04 / 0.04. (0.42, 5.0): 0.07 / 0.05            |
| Very clear C red (0.38, 0.46)                  | **0.51 / 0.81 / +0.98** | 0.46 / 0.74          | 3.36: 0.07 / 0.08 | **(2.52, 10)**: 0.05 / 0.05. (0.42, 2.52): 0.06 / 0.11             |
| Very clear M green (1.0, 0.55)                 | 0.16 / 0.23 / +0.95     | 0.12 / 0.16          | 7.0: 0.11 / 0.06  | **(0.42, 3.36)**: 0.06 / 0.05                                      |
| Very clear C blue (0.43, 0.994)                | 0.08 / 1.42             | 0.06 / 1.34          | 10: 0.11 / 0.11   | **(5, 10)**: 0.05 / 0.11                                           |

Rule of thumb:

- One thin observation, about 0.4–0.8 mm, plus one where the K/W contrast has fallen to about 5–15 ΔE00, roughly 0.5–0.8 × the hiding thickness of §3.
- **Near-opaque filaments:** the second thickness is 1.7–2.5 mm. It adds little over the main plate's existing depths (1.26 mm wall, 1.6 mm wedge).
- **Clear black (TK):** 1.3 mm plus 3.4 mm. Even the 0.42 mm skin alone is fairly well conditioned for TK (correlation +0.14).
- **Very clear CMY:** about 2.5 mm plus 10 mm. 0.42 mm alone is degenerate there, and high-albedo channels need 5–10 mm.

## 5. Split design: main plate plus transparent add-on

| Option (set TK)                                                                     | obs | all             | K+W      | black-in-colour | solid | thin fin | Extra cost                                     |
| ----------------------------------------------------------------------------------- | --- | --------------- | -------- | --------------- | ----- | -------- | ---------------------------------------------- |
| V0 main plate                                                                       | 160 | 1.11            | 1.13     | 1.11            | 1.17  | 1.22     | –                                              |
| main +2.5 mm skins +solid (every unit)                                              | 220 | 0.86 (−22%)     | 0.80     | 0.88            | 0.89  | 0.94     | **+1.2 h, +27 g, units 21 mm, for every user** |
| add-on A: thick clear wedge only (3.2 / 6.4 / 10 mm over K/W)                       | 166 | 1.09 (−2%)      | 1.12     | 1.09            | 1.15  | 1.20     | about 0.3 h, 4 g                               |
| add-on B: clear solo thickness series + thick wedge                                 | 176 | 1.05 (−5%)      | 1.09     | 1.05            | 1.12  | 1.16     |                                                |
| add-on C: 6 clear mixes, V0 geometry                                                | 196 | 0.95 (−14%)     | **0.68** | 0.97            | 1.02  | 1.04     | about 1.0 h, 25 g                              |
| **add-on E: C + 2.5 mm skins + solid on the mixes, clear solo series, thick wedge** | 230 | **0.86 (−23%)** | **0.59** | 0.88            | 0.91  | 0.93     | **about 1.6 h, 38 g, units 21 mm**             |
| add-on D: E + full series (1.26 mm skins, 1/4/6-loop walls) on the mixes            | 272 | 0.78 (−30%)     | 0.51     | 0.80            | 0.84  | 0.84     | about 2.6 h, 56 g, units 33 mm                 |
| reference: full series on every main-plate unit                                     | 360 | 0.63 (−43%)     | 0.59     | 0.64            | 0.65  | 0.69     | about +3 h                                     |

**Recommended add-on (E).** One small piece, about 100 × 22 mm plus a 40 × 16 mm wedge.

- **Units (7):**

  - the clear solo;
  - K50W50, K70W30, C50K50, M50K50, Y50K50, C60K40.

  These are mixes the main plate lacks, at the high clear-black fractions where its effect is largest.

- **Sections per unit:**

  - 0.42 mm K|W skins (as now);
  - 2.5 mm K|W skins;
  - a solid section;
  - the 3-loop face;
  - roof and top.

  Height 21 mm.

- **Clear-filament wedge:** top-down tiles 0.4, 0.8, 1.6, 3.2, 6.4 and 10 mm, over a K|W base. It prints with no tool changes above the base, so it is nearly free.
- **K references:** if the set has any opaque dark filament, use it for the K cores and K pins; a clear-black core makes the K/W skin pair less informative. Without one, the add-on still works (all numbers above assume the clear-black cores of the real TK set).
- **Gain:**

  - against the main plate alone: −23% overall, −48% on K+W, −22% on solid parts;
  - against putting the same thick sections on the main plate: equal overall, much better on K+W (0.59 vs 0.80), at about the same time (1.6 h vs 1.2 h).

  The difference is who pays: the add-on is paid only by users with a clear filament. Nonlinearly (one truth), add-on D did better than the main-plate thick variant (2.13 vs 3.06) but not better than V0 (1.74), see §2.

- **What thickness on the main plate does not fix.** The TK blind test's dominant errors were structural:

  - lateral and in-plane transport in clear slabs (colour strips washing out under TK);
  - blue "mist" scattering seen in walls but not in transmission;
  - the interior for pure-TK parts.

  The add-on's wide clear tiles, solid sections and clear mixes are the observations that test those. A thickness series on the opaque main plate does not.

**Very translucent CMY (TT):** the full-plate Jacobian for this set is not analysed yet (§8, §10). From §3–4, the main plate's 0.42 mm skin and ≤ 1.6 mm wedge are **degenerate** for μt ≈ 0.4/mm absorbing channels (correlation 0.98). A user with such C, M or Y should get the same add-on, built around that filament: solo and 50% mixes, 2.5 mm skins, solid section, thick wedge to 10 mm.

**Detection on the main plate (no tick box needed).**

- After the main-plate fit, flag a filament when **fitted μt < 1/mm in at least two channels**. On the plate that shows as the solo's 1.6 mm wedge tile keeping **K/W ΔE00 > 12** (TK 14.6, very clear C/M/Y > 20).
- Normal C, M and W measure 3.9–7.5 at that tile. Normal Y measures 23, but it has μt ≥ 1.6, which is why the rule needs both conditions.
- The flag fires in this study on TK and TT C/M/Y, and on none of the S filaments.
- The fitted μt is well determined even from the main plate: sd(log μt) for TK about 0.08 from the 0.42 mm skin pair, and the wedge adds more. So the flag is reliable.
- Posterior predictive sd does **not** separate the cases (TK solid part 1.58 Lab against normal C 1.46), so do not key on it.

## 6. Original unit vs reworked unit (commit 3261a49)

Every change between the study's unit and the reworked one is lateral or a size change:

- K|W skins side by side instead of stacked;
- shorter sections (cores z 1–5, face 5–9, roof 9–13);
- K/W pins as references instead of bare core columns beside the skins;
- 6 mm instead of 8 mm wedge tiles.

In a 1D-depth forward model like this one (and `cpk.py` / `kernel_ref.py`):

- a skin over a core is the same spec whether its neighbour is above or beside it;
- a pin face and a bare core column are both "solid K/W, 8 mm deep";
- section height and tile width do not enter.

**My model therefore gives the two units identical information, and every number in this note applies to both.** It does not reproduce the app's 3.5× loss.

A loss of that size means roughly 12× less Fisher information. It cannot come from box sizes: the boxes shrink by well under 2× in area, and σ would at most scale with 1/√area. The cause must be something the app's v2 setup represents differently between the two geometries. Candidates for the agent isolating it:

1. Pins modelled as 1.1 mm deep (pin width) translucent references instead of 8 mm deep faces.
2. The T-photo references changing from W pins plus the K plate to profile pins with a translucent K.
3. The wedge's lateral K|W window, or paper term, changing with the tile size.
4. A section that lost its observation, e.g. the roof or top box falling below the minimum distance from a boundary on the shorter unit.

## 7. Cost

Rough model with `budget.py` constants (9 s and 35 mm³ purge per tool change, 4 changes per layer, ×2.3 sub-layer passes). It is applied to the generator geometry: 2 pieces × 11 units, 24 pins, z 1–13. **Check by slicing.** Each added section is 4 mm (20 layers), the minimum for a sample box ≥ 1.5 mm from the boundaries.

| Plate                                     | Unit height | Time            | Filament                    |
| ----------------------------------------- | ----------- | --------------- | --------------------------- |
| **current v3**                            | 13 mm       | **1.71 h**      | **42 g** (10 g purge)       |
| +2-loop skins                             | 17          | 2.18 h          | 56 g                        |
| +1-loop wall                              | 17          | 2.16 h          | 48 g                        |
| +2-loop skins +1-loop wall                | 21          | 2.63 h          | 62 g                        |
| +3-loop skins / +2.5 mm skins             | 17          | 2.20 / 2.24 h   | 56 g                        |
| +4-loop / +6-loop wall                    | 17          | 2.36 / 2.50 h   | 53 / 57 g                   |
| +solid section                            | 17          | 2.38 h          | 56 g                        |
| +2.5 mm skins +solid                      | 21          | 2.91 h          | 69 g                        |
| **transparent add-on E** (separate plate) | 21          | **about 1.6 h** | **about 38 g** (17 g purge) |
| add-on C (clear mixes, V0 geometry)       | 13          | about 1.0 h     | about 25 g                  |
| add-on D (full series)                    | 33          | about 2.6 h     | about 56 g                  |

A 1-loop wall could share height with the 3-loop wall as two half-width towers (no height cost). The cavities would then be about 2.7 mm wide and the planar-cavity approximation poorer. It is not worth it given §2.

## 8. Caveats and what was not done

- **One base point per set, and linearised.** Absolute numbers will move; the ranking against the repeat controls is the robust part.
- **Nonlinear runs.** Done on GitHub (workflow run 47163111824, branch `sim/thickness`): S and TK, designs V0, repeat control, 1-loop wall, and 2-loop skins (S) or 2.5 mm skins + solid and add-on D (TK), truths 1–3 (§10). Not run: S with 2.5 mm skins + solid or add-on D; TK with 2-loop skins; the 3-loop-skin, solid-only, BOTH and add-on C/E designs; any TT fit. The category breakdown (1–2 loops, K+W, ...) exists only for the local truth-1 runs, because the artifacts holding the per-case errors could not be downloaded (§10).
- **The TT (very clear CMY) full-plate Jacobian** was rerun on GitHub (job succeeded, 12 min) but its artifact `jac_TT.pkl` could not be downloaded in this session (proxy denies the artifact blob host), so the linear TT analysis is **still not done**. TT conclusions rest on the two-parameter thickness analysis (§4) and the contrast table (§3).
- The study's 1D geometry ignores lateral bleed in 5.25 mm columns and lateral transport in clear slabs. The latter is the TK blind test's main misfit and favours wide add-on tiles (≥ 10 mm backing patches) over narrow ones.
- Infill targets use the app's homogenised-infill assumption, which no v3 or variant feature tests (WS14).
- The camera tone curve is assumed known (RAW or ladder). With free γ, every design stalls at 1.6–2.5 ΔE00 (design study §3.4), and none of this matters.

## 9. Files

`research/wall-thickness-variants-scripts/`:

- **Model and data:**
  - `kern.py`: fixed kernel (from `tools/kernel_ref.py`) + cavT + 90° fast path;
  - `mdl_study.py`, `wm.py`: model and spec wrapper;
  - `feats2.py`: features and targets.
- **Jacobians:** `jac2.py` → `jac_S.pkl`, `jac_TK.pkl` (`jac_TT.pkl` not retrieved, §10).
- **GitHub reruns (§10):** `sim3_gh.log`, `sim3_merged_rows.json`, `gh_timing.md`, `gh_jobs.json`.
- **Linear analysis:** `fis2.py`, `designs.py`, `an2.py` → `an2_*.txt` / `.json`; `solosd.py`; `detect.py`.
- **Hiding contrast and thickness pairs:** `sat.py`, `sat_an.py` → `sat.pkl`, `sat_an.txt`.
- **Nonlinear fits:** `sim3.py`, `runsim3.py`, `gh_run.py` → `sim3_*.jsonl` / `.log`.
- **Cost:** `cost2.py`.
- **Majorant check:** `mutest.py`.

## 10. GitHub reruns (Dec 3)

Workflow `sim.yml`, label `thickness`, branch `sim/thickness`, run 47163111824, 11 jobs (10 nonlinear, 1 Jacobian), all succeeded, 17:30–17:52Z. Entry point `gh_run.py`. Truth-1 lines for TK V0, TK 2.5 mm skins + solid, TK add-on D and S 2-loop skins are the earlier local ones; S V0 truth 1 was rerun on GitHub (GitHub 1.85 / 4.68, local 1.96 / 4.71 for the same truth, so a rerun is not bit-identical; the GitHub value is used).

**Data caveat.** The artifact blob host is blocked in this session (403 from the agent proxy), so the per-case jsonl files were not available. Numbers below come from each job's console log (median and p90 to 2 decimals, seconds, no category breakdown). Files: `sim3_gh.log`, `sim3_merged_rows.json`.

### Held-out ΔE00, median / p90 per truth, then mean and range over truths 1–3

| Set | Design                      | obs | truth 1     | truth 2     | truth 3     | mean median (range)  | mean p90 (range)     | uncalibrated median |
| --- | --------------------------- | --- | ----------- | ----------- | ----------- | -------------------- | -------------------- | ------------------- |
| S   | V0                          | 148 | 1.85 / 4.68 | 1.85 / 4.60 | 2.00 / 6.33 | **1.90** (1.85–2.00) | **5.20** (4.60–6.33) | 6.90                |
| S   | repeat 0.42 skins (control) | 184 | 2.05 / 4.57 | 1.38 / 3.52 | 1.98 / 5.38 | 1.80 (1.38–2.05)     | 4.49 (3.52–5.38)     | 6.90                |
| S   | +2-loop skins               | 184 | 2.01 / 5.29 | 1.57 / 3.91 | 1.86 / 7.44 | 1.81 (1.57–2.01)     | 5.55 (3.91–7.44)     | 6.90                |
| S   | +1-loop wall                | 168 | 2.28 / 7.48 | 1.49 / 3.88 | 1.57 / 4.16 | 1.78 (1.49–2.28)     | 5.17 (3.88–7.48)     | 6.90                |
| TK  | V0                          | 160 | 1.74 / 3.52 | 1.13 / 2.50 | 1.79 / 3.53 | **1.55** (1.13–1.79) | **3.18** (2.50–3.53) | 6.30                |
| TK  | repeat 0.42 skins (control) | 200 | 1.47 / 3.85 | 1.58 / 2.93 | 2.31 / 5.34 | 1.79 (1.47–2.31)     | 4.04 (2.93–5.34)     | 6.30                |
| TK  | +1-loop wall                | 180 | 1.28 / 2.91 | 1.34 / 3.49 | 2.18 / 4.74 | 1.60 (1.28–2.18)     | 3.71 (2.91–4.74)     | 6.30                |
| TK  | +2.5 mm skins +solid        | 220 | 3.06 / 5.57 | 1.16 / 2.23 | 2.05 / 4.93 | 2.09 (1.16–3.06)     | 4.24 (2.23–5.57)     | 6.30                |
| TK  | add-on D (full)             | 272 | 2.13 / 4.00 | 1.14 / 2.38 | 2.20 / 5.53 | 1.82 (1.14–2.20)     | 3.97 (2.38–5.53)     | 6.30                |

Reading:

- **No thickness variant beats V0 by more than the truth-to-truth spread.** On S the four designs have mean medians 1.78–1.90 (spread within a design up to 0.9). On TK, V0 is the best (1.55), the 1-loop wall ties it (1.60), the repeat control is at 1.79, add-on D at 1.82 and the thick-on-every-unit design worst at 2.09. The p90 of 2.5 mm skins + solid and add-on D is worse than V0 on every truth except truth 2.
- **Repeats do as well as new thicknesses** (control 1.80 on S, 1.79 on TK), as the linear analysis said.
- **The linear gain of 15–25% is not realised by this fit**, as §2 suspected with one truth. This is a statement about the 7-iteration Broyden fit started from the base-point Jacobian, not about the information content.
- The nonlinear data do not test the K+W claim for add-on D (no category breakdown from the logs), so the add-on recommendation rests on the linear study and the TK blind-test structure argument, unchanged.

### TT (very clear CMY) Jacobian

The Jacobian job succeeded (732 specs, 44742 tasks, 709 s) but `jac_TT.pkl` is in the blocked artifact store. The linear TT analysis (`an2.py` on TT) and the check of the add-on recommendation for TT are **not done**. To finish: allow the host `productionresultssa1.blob.core.windows.net` for the session, or run the job again on the dev box.

### Timing: GitHub (hosted runner) vs local (4-core box at load about 15)

Seconds. Wall = jobs API `completed_at − started_at`. Setup = checkout, Python and pip install (before the run step). In-run overhead = run step minus design fits (import, JIT, un-fitted truth evaluation, about 60 s per truth). Tail = artifact upload and cleanup. Fits = sum of the in-script seconds per design.

| Job                   | Wall | Setup | In-run overhead | Fits | Tail | Fit seconds per design and truth | Local (truth 1) |
| --------------------- | ---- | ----- | --------------- | ---- | ---- | -------------------------------- | --------------- |
| jac SET=TT WT_LIGHT=1 | 730  | 17    | 709             | 0    | 4    |                                  | -               |

| sim SET=S DESIGNS=C1 TRUTHS=1,2,3 | 596 | 26 | 133 | 433 | 4 | +1-loop wall t1 134 s, +1-loop wall t2 129 s, +1-loop wall t3 170 s | - |

| sim SET=S DESIGNS=REP042 TRUTHS=1,2,3 | 806 | 21 | 186 | 595 | 4 | control: t1 186 s, control: t2 174 s, control: t3 235 s | - |

| sim SET=S DESIGNS=SK084 TRUTHS=2,3 | 656 | 20 | 130 | 503 | 3 | +2-loop skin t2 215 s, +2-loop skin t3 288 s | - |

| sim SET=S DESIGNS=V0 TRUTHS=1 | 284 | 20 | 63 | 197 | 4 | V0 t1 197 s | V0 current t1 476 s |

| sim SET=S DESIGNS=V0 TRUTHS=2,3 | 641 | 21 | 151 | 464 | 5 | V0 t2 204 s, V0 t3 260 s | - |

| sim SET=TK DESIGNS=ADDD TRUTHS=2,3 | 1304 | 22 | 211 | 1066 | 5 | D t2 529 s, D t3 537 s | - |

| sim SET=TK DESIGNS=C1 TRUTHS=1,2,3 | 789 | 17 | 183 | 584 | 5 | +1-loop wall t1 200 s, +1-loop wall t2 185 s, +1-loop wall t3 199 s | - |

| sim SET=TK DESIGNS=REP042 TRUTHS=1,2,3 | 1170 | 22 | 270 | 874 | 4 | control: t1 306 s, control: t2 279 s, control: t3 289 s | - |

| sim SET=TK DESIGNS=SK252SOL TRUTHS=2,3 | 987 | 20 | 180 | 783 | 4 | +2.5 mm skin t2 375 s, +2.5 mm skin t3 408 s | - |

| sim SET=TK DESIGNS=V0 TRUTHS=2,3 | 792 | 31 | 180 | 576 | 5 | V0 t2 287 s, V0 t3 289 s | - |

- Jacobian job: 730 s wall, of which 709 s in the run step (no sub-timings printed).
- Same design, GitHub against local (different truths, so indicative): S V0 197 / 204 / 260 vs local 476 (2.4×); S 2-loop skins 215 / 288 vs 654 (2.3–3.0×); TK V0 287 / 289 vs 1222 (4.2×); TK 2.5 mm skins + solid 375 / 408 vs 1228 (3.0–3.3×); TK add-on D 529 / 537 vs 1083 (2.0×). The local box was heavily loaded, so these are best cases for GitHub.
- Setup is 17–31 s per job and the tail 3–5 s, so overhead outside the fits is mainly the per-truth un-fitted evaluation, not the runner. The slowest job (TK add-on D, 2 truths) took 1304 s wall, i.e. all 11 jobs in parallel finished in 22 min, against 6075 s (1.7 h) of fit time alone if run one after another.
